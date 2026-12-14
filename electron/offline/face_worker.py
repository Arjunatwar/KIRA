"""Private, local-only face enrollment and matching worker for MYRAA.

Camera pixels arrive over the local app pipe as RGBA bytes. They are used in
memory for YuNet detection and SFace embeddings, then discarded. Only normalized
128-value embeddings are returned to the Node process for DPAPI-protected storage.
"""

import base64
import json
import math
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort


MODEL_DIR = Path(__file__).resolve().parent / "models" / "face"
DETECTOR_PATH = MODEL_DIR / "face_detection_yunet_2023mar.onnx"
RECOGNIZER_PATH = MODEL_DIR / "face_recognition_sface_2021dec_int8.onnx"
NETWORK_SIZE = 640
DETECTION_THRESHOLD = 0.72
MATCH_THRESHOLD = 0.45
STRIDES = (8, 16, 32)


def emit(packet):
    sys.stdout.write(json.dumps(packet, separators=(",", ":"), ensure_ascii=True) + "\n")
    sys.stdout.flush()


def create_session(model_path):
    if not model_path.is_file():
        raise RuntimeError(f"Local face model is missing: {model_path.name}")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    options.log_severity_level = 3
    return ort.InferenceSession(str(model_path), sess_options=options, providers=["CPUExecutionProvider"])


def resize_bilinear(image, out_width, out_height):
    in_height, in_width = image.shape[:2]
    ys = np.clip((np.arange(out_height, dtype=np.float32) + 0.5) * in_height / out_height - 0.5, 0, in_height - 1)
    xs = np.clip((np.arange(out_width, dtype=np.float32) + 0.5) * in_width / out_width - 0.5, 0, in_width - 1)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, in_height - 1)
    x1 = np.minimum(x0 + 1, in_width - 1)
    wy = (ys - y0).reshape(-1, 1, 1)
    wx = (xs - x0).reshape(1, -1, 1)
    top = image[y0[:, None], x0[None, :]].astype(np.float32) * (1 - wx) + image[y0[:, None], x1[None, :]].astype(np.float32) * wx
    bottom = image[y1[:, None], x0[None, :]].astype(np.float32) * (1 - wx) + image[y1[:, None], x1[None, :]].astype(np.float32) * wx
    return np.clip(top * (1 - wy) + bottom * wy, 0, 255).astype(np.uint8)


def read_frame(sample):
    width = int(sample.get("width", 0))
    height = int(sample.get("height", 0))
    if width < 48 or height < 48 or width > 640 or height > 480:
        raise ValueError("Camera frame dimensions are outside the supported range.")
    encoded = sample.get("pixels")
    if not isinstance(encoded, str) or len(encoded) > 2_000_000:
        raise ValueError("Camera pixel data is missing or too large.")
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) != width * height * 4:
        raise ValueError("Camera pixel data length does not match its dimensions.")
    rgba = np.frombuffer(raw, dtype=np.uint8).reshape((height, width, 4))
    # Face models use BGR pixels. This working array remains in RAM only.
    return rgba[:, :, 2::-1].copy()


def intersection_over_union(a, b):
    x0 = max(a[0], b[0])
    y0 = max(a[1], b[1])
    x1 = min(a[0] + a[2], b[0] + b[2])
    y1 = min(a[1] + a[3], b[1] + b[3])
    intersection = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    area_a = max(0.0, a[2]) * max(0.0, a[3])
    area_b = max(0.0, b[2]) * max(0.0, b[3])
    return intersection / max(1e-6, area_a + area_b - intersection)


def detect_faces(frame_bgr, detector, detector_input):
    height, width = frame_bgr.shape[:2]
    scale = min(NETWORK_SIZE / width, NETWORK_SIZE / height)
    resized_width = max(1, int(round(width * scale)))
    resized_height = max(1, int(round(height * scale)))
    resized = resize_bilinear(frame_bgr, resized_width, resized_height)
    pad_left = (NETWORK_SIZE - resized_width) // 2
    pad_top = (NETWORK_SIZE - resized_height) // 2
    padded = np.zeros((NETWORK_SIZE, NETWORK_SIZE, 3), dtype=np.uint8)
    padded[pad_top:pad_top + resized_height, pad_left:pad_left + resized_width] = resized
    blob = np.transpose(padded.astype(np.float32) - np.array([104.0, 117.0, 123.0], dtype=np.float32), (2, 0, 1))[None, ...]
    output_values = detector.run(None, {detector_input: blob})
    outputs = {meta.name: value for meta, value in zip(detector.get_outputs(), output_values)}

    candidates = []
    for stride in STRIDES:
        grid_width = NETWORK_SIZE // stride
        class_scores = outputs[f"cls_{stride}"].reshape(-1)
        object_scores = outputs[f"obj_{stride}"].reshape(-1)
        scores = np.sqrt(np.clip(class_scores, 0, 1) * np.clip(object_scores, 0, 1))
        indexes = np.flatnonzero(scores >= DETECTION_THRESHOLD)
        if indexes.size == 0:
            continue
        rows = indexes // grid_width
        cols = indexes % grid_width
        boxes = outputs[f"bbox_{stride}"].reshape(-1, 4)[indexes]
        centers_x = (cols + boxes[:, 0]) * stride
        centers_y = (rows + boxes[:, 1]) * stride
        widths = np.exp(np.clip(boxes[:, 2], -4.0, 4.0)) * stride
        heights = np.exp(np.clip(boxes[:, 3], -4.0, 4.0)) * stride
        landmarks = outputs[f"kps_{stride}"].reshape(-1, 5, 2)[indexes]
        points = np.empty_like(landmarks)
        points[:, :, 0] = (landmarks[:, :, 0] + cols[:, None]) * stride
        points[:, :, 1] = (landmarks[:, :, 1] + rows[:, None]) * stride
        for offset in range(indexes.size):
            box = np.array([
                centers_x[offset] - widths[offset] / 2,
                centers_y[offset] - heights[offset] / 2,
                widths[offset], heights[offset]
            ], dtype=np.float32)
            candidates.append((float(scores[indexes[offset]]), box, points[offset]))

    candidates.sort(key=lambda item: item[0], reverse=True)
    kept = []
    for score, box, points in candidates[:200]:
        if any(intersection_over_union(box, prior[1]) > 0.30 for prior in kept):
            continue
        x, y, box_width, box_height = [float(v) for v in box]
        x = (x - pad_left) / scale
        y = (y - pad_top) / scale
        box_width /= scale
        box_height /= scale
        if x + box_width <= 0 or y + box_height <= 0 or x >= width or y >= height:
            continue
        mapped_points = points.astype(np.float32)
        mapped_points[:, 0] = np.clip((mapped_points[:, 0] - pad_left) / scale, 0, width - 1)
        mapped_points[:, 1] = np.clip((mapped_points[:, 1] - pad_top) / scale, 0, height - 1)
        x = max(0.0, x)
        y = max(0.0, y)
        box_width = min(float(width) - x, box_width)
        box_height = min(float(height) - y, box_height)
        if box_width < 40 or box_height < 40:
            continue
        kept.append((score, np.array([x, y, box_width, box_height], dtype=np.float32), mapped_points))
        if len(kept) >= 5:
            break
    return kept


def align_face(frame_bgr, landmarks):
    # YuNet points are ordered: subject's right eye, left eye, nose, right mouth, left mouth.
    target = np.array([
        [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366],
        [41.5493, 92.3655], [70.7299, 92.2041]
    ], dtype=np.float32)
    source = landmarks.astype(np.float32)
    matrix = np.zeros((10, 4), dtype=np.float32)
    desired = target.reshape(-1)
    for index, (x, y) in enumerate(source):
        matrix[2 * index] = [x, -y, 1, 0]
        matrix[2 * index + 1] = [y, x, 0, 1]
    a, b, tx, ty = np.linalg.lstsq(matrix, desired, rcond=None)[0]
    denominator = max(1e-6, float(a * a + b * b))
    grid_y, grid_x = np.mgrid[0:112, 0:112].astype(np.float32)
    shifted_x = grid_x - tx
    shifted_y = grid_y - ty
    source_x = (a * shifted_x + b * shifted_y) / denominator
    source_y = (-b * shifted_x + a * shifted_y) / denominator

    height, width = frame_bgr.shape[:2]
    source_x = np.clip(source_x, 0, width - 1)
    source_y = np.clip(source_y, 0, height - 1)
    x0 = np.floor(source_x).astype(np.int32)
    y0 = np.floor(source_y).astype(np.int32)
    x1 = np.minimum(x0 + 1, width - 1)
    y1 = np.minimum(y0 + 1, height - 1)
    wx = (source_x - x0)[..., None]
    wy = (source_y - y0)[..., None]
    top = frame_bgr[y0, x0].astype(np.float32) * (1 - wx) + frame_bgr[y0, x1].astype(np.float32) * wx
    bottom = frame_bgr[y1, x0].astype(np.float32) * (1 - wx) + frame_bgr[y1, x1].astype(np.float32) * wx
    return np.clip(top * (1 - wy) + bottom * wy, 0, 255).astype(np.uint8)


def make_embedding(frame_bgr, detector, detector_input, recognizer, recognizer_input, recognizer_output):
    faces = detect_faces(frame_bgr, detector, detector_input)
    if len(faces) != 1:
        return None, len(faces)
    score, _box, landmarks = faces[0]
    aligned_bgr = align_face(frame_bgr, landmarks)
    aligned_rgb = aligned_bgr[:, :, ::-1].astype(np.float32)
    # FaceRecognizerSF uses raw 0..255 RGB pixels after swapping OpenCV's BGR input.
    tensor = np.transpose(aligned_rgb, (2, 0, 1))[None, ...].astype(np.float32)
    vector = recognizer.run([recognizer_output], {recognizer_input: tensor})[0].reshape(-1).astype(np.float32)
    norm = float(np.linalg.norm(vector))
    if not math.isfinite(norm) or norm < 1e-6:
        return None, len(faces)
    return (vector / norm).astype(np.float32), len(faces)


def normalized_profile(profile):
    name = str(profile.get("name", "")).strip()[:40]
    raw = profile.get("embedding")
    if not name or not isinstance(raw, list) or len(raw) != 128:
        return None
    vector = np.asarray(raw, dtype=np.float32)
    if not np.all(np.isfinite(vector)):
        return None
    norm = float(np.linalg.norm(vector))
    if norm < 1e-6:
        return None
    return name, vector / norm


def main():
    detector = create_session(DETECTOR_PATH)
    recognizer = create_session(RECOGNIZER_PATH)
    detector_input = detector.get_inputs()[0].name
    recognizer_input = recognizer.get_inputs()[0].name
    recognizer_output = recognizer.get_outputs()[0].name
    emit({"type": "ready"})

    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            request_id = str(request.get("id", ""))[:80]
            action = request.get("action")
            if action == "enroll":
                samples = request.get("samples")
                if not isinstance(samples, list) or not 1 <= len(samples) <= 3:
                    raise ValueError("Enrollment needs one to three camera frames.")
                embeddings = []
                for sample in samples:
                    frame = read_frame(sample)
                    vector, face_count = make_embedding(frame, detector, detector_input, recognizer, recognizer_input, recognizer_output)
                    del frame
                    if vector is None:
                        raise ValueError("Keep one face centered and well lit, then try again.")
                    embeddings.append(vector)
                average = np.mean(np.stack(embeddings), axis=0)
                average /= max(1e-6, float(np.linalg.norm(average)))
                emit({"id": request_id, "type": "result", "embedding": [round(float(value), 7) for value in average], "sampleCount": len(embeddings)})
            elif action == "match":
                frame = read_frame(request)
                vector, face_count = make_embedding(frame, detector, detector_input, recognizer, recognizer_input, recognizer_output)
                del frame
                profiles = []
                for profile in request.get("profiles", []):
                    normalized = normalized_profile(profile)
                    if normalized:
                        profiles.append(normalized)
                if vector is None or not profiles:
                    emit({"id": request_id, "type": "result", "name": None, "score": None, "faceCount": face_count})
                    continue
                scores = [(name, float(np.dot(vector, saved))) for name, saved in profiles]
                scores.sort(key=lambda item: item[1], reverse=True)
                best_name, best_score = scores[0]
                runner_up = scores[1][1] if len(scores) > 1 else -1.0
                matched = best_name if best_score >= MATCH_THRESHOLD and best_score - runner_up >= 0.07 else None
                emit({"id": request_id, "type": "result", "name": matched, "score": round(best_score, 4), "faceCount": face_count})
            else:
                raise ValueError("Unknown local face operation.")
        except Exception as error:
            emit({"id": str(request.get("id", ""))[:80], "type": "error", "message": str(error)[:240]})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        emit({"type": "startup_error", "message": str(error)[:240]})
        sys.exit(1)
