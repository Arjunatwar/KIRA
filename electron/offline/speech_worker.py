"""Persistent, fully local speech worker used by MYRAA on Windows."""

from __future__ import annotations

import array
import base64
import ctypes
import io
import gc
import json
import math
import os
import re
import sys
import tempfile
import wave


# Windows otherwise may use a legacy console code page for a child process.
# Whisper can return non-ASCII text, so keep the worker protocol UTF-8 end to end.
for _stream in (sys.stdin, sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")


def emit(message: dict) -> None:
    sys.stdout.write(json.dumps(message, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def analyze_pcm_audio(wav_bytes: bytes) -> tuple[float, int, float, int]:
    """Return (rms, peak, duration_seconds, active_speech_ms) for 16-bit PCM WAV."""
    if len(wav_bytes) <= 44:
        return 0.0, 0, 0.0, 0
    pcm_data = wav_bytes[44:]
    usable = len(pcm_data) - (len(pcm_data) % 2)
    if usable <= 0:
        return 0.0, 0, 0.0, 0
    samples = array.array("h")
    samples.frombytes(pcm_data[:usable])
    if sys.byteorder != "little":
        samples.byteswap()
    total = len(samples)
    if total == 0:
        return 0.0, 0, 0.0, 0
    sum_sq = 0
    peak = 0
    chunk_size = 320  # 20ms at 16kHz
    active_chunks = 0
    for i in range(0, total, chunk_size):
        chunk = samples[i:i + chunk_size]
        c_sq = 0
        for s in chunk:
            abs_s = -s if s < 0 else s
            if abs_s > peak:
                peak = abs_s
            c_sq += s * s
        sum_sq += c_sq
        c_rms = math.sqrt(c_sq / len(chunk))
        if c_rms >= 260.0:
            active_chunks += 1
    rms = math.sqrt(sum_sq / total)
    duration_seconds = total / 16000.0
    return rms, peak, duration_seconds, active_chunks * 20


HALLUCINATION_PHRASES = {
    "thank you for watching",
    "thanks for watching",
    "thanks for listening",
    "thank you for listening",
    "please subscribe",
    "like and subscribe",
    "see you next time",
    "bye bye",
    "subtitles by",
    "transcribed by",
    "captioning by",
    "captions by",
    "amara.org",
    "mbc",
    "copyright",
    "all rights reserved",
    "you",
    "music",
    "applause",
    "silence",
}

AMBIGUOUS_FILLERS = {
    "thank you",
    "thanks",
    "bye",
    "okay",
    "ok",
    "yes",
    "no",
    "yeah",
    "oh",
    "hmm",
    "hm",
    "um",
    "uh",
    "mhm",
    "huh",
    "so",
    "the",
    "a",
    "i",
}

UNEXPECTED_SCRIPT_RE = re.compile(
    r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0590-\u05ff\u0e00-\u0e7f]"
)
DEVANAGARI_RE = re.compile(r"[\u0900-\u097f]")


def is_implausible_transcript(
    text: str,
    audio_bytes: int,
    *,
    score: float = 0.0,
    no_speech: float = 0.0,
    pcm_rms: float = 1000.0,
    lang: str = "en",
    lang_prob: float = 1.0,
) -> bool:
    clean = str(text or "").strip()
    if not clean:
        return True
    # Bracketed non-speech Whisper artifacts like [Music], (sighs), *cough*
    if re.fullmatch(r"[\[\(\*].*?[\]\)\*]", clean):
        return True
    # Repeated character loops like "अे बरचचचच पाच पेचचचचचच..." or "aaaaaa"
    if re.search(r"(.)\1{4,}", clean):
        return True
    # Unexpected non-Latin script hallucinations on an English/Hinglish desktop companion
    if UNEXPECTED_SCRIPT_RE.search(clean):
        return True
    # Low-confidence or noisy Devanagari hallucinations
    if DEVANAGARI_RE.search(clean):
        if lang not in ("hi", "en", "mr", "ne", "ur") or score < -0.82:
            return True

    words = re.findall(r"[\w']+", clean.casefold())
    if not words:
        return True

    # Strip the 4800-byte (0.15s) trailing silence pad when sizing spoken window
    effective_bytes = max(3200, audio_bytes - 4800)
    duration_seconds = effective_bytes / 32000.0
    # Whisper can hallucinate full paragraphs from a short noise burst.
    if len(clean) > max(56, int(duration_seconds * 42)):
        return True

    # Reject repeated single-word loops ("you you you", "bye bye bye")
    if re.search(r"\b(\w+)(?:\s+\1){2,}\b", " ".join(words)):
        return True
    # Reject repeated multi-word or phrase loops
    if len(words) >= 4 and len(set(words)) / len(words) < 0.5:
        return True
    if len(words) >= 12 and len(set(words)) / len(words) < 0.6:
        return True

    normalized = " ".join(words)
    if (
        len(normalized) <= 1 and normalized not in {"i", "a"}
    ):
        return True
    if normalized in HALLUCINATION_PHRASES or any(
        phrase in normalized for phrase in (
            "thank you for watching",
            "thanks for watching",
            "subtitles by",
            "transcribed by",
            "captioning by",
            "amara org",
            "like and subscribe",
            "hinglish desktop",
            "desktop voice commands",
            "english and casual",
        )
    ):
        return True

    # Single quiet/low-confidence filler phrases often fire on ambient breaths or clicks
    if normalized in AMBIGUOUS_FILLERS and (score < -0.85 or no_speech > 0.58 or pcm_rms < 220.0):
        return True

    return False


def main() -> int:
    root = os.path.dirname(os.path.abspath(__file__))
    # The phonemizer backend copies espeak-ng.dll to the process temp folder.
    # Some Windows packaged/sandbox launch contexts point TMP at a protected
    # location, which makes Kokoro fail although its weights are installed.
    # Keep its short-lived native files in the app's writable offline runtime.
    runtime_temp = os.path.join(root, ".runtime-temp")
    os.makedirs(runtime_temp, exist_ok=True)
    for variable in ("TMP", "TEMP", "TMPDIR"):
        os.environ[variable] = runtime_temp
    tempfile.tempdir = runtime_temp
    models_root = os.path.join(root, "models")
    model_paths = {
        name: os.path.join(models_root, f"faster-whisper-{name}")
        for name in ("tiny", "base", "small")
    }
    available_models = {
        name: path for name, path in model_paths.items()
        if os.path.isfile(os.path.join(path, "model.bin"))
    }
    configured_model = os.environ.get("P1_WHISPER_MODEL", "").strip().lower()
    if configured_model not in available_models:
        try:
            settings_path = os.path.join(os.environ.get("APPDATA", ""), "MYRAA", "app-settings.v3.json")
            if os.path.isfile(settings_path):
                with open(settings_path, "r", encoding="utf-8") as settings_file:
                    configured_model = str(json.load(settings_file).get("voice", {}).get("transcriber", "")).strip().lower()
        except Exception:
            configured_model = ""
    default_model = (
        configured_model
        if configured_model in available_models
        else next((name for name in ("base", "tiny", "small") if name in available_models), None)
    )
    if default_model is None:
        raise RuntimeError("No bundled Faster Whisper model is available.")
    original_voice_path = os.path.join(
        models_root, "piper", "en", "en_US", "amy", "medium", "en_US-amy-medium.onnx"
    )
    ljspeech_voice_path = os.path.join(
        models_root, "piper", "en", "en_US", "ljspeech", "high", "en_US-ljspeech-high.onnx"
    )
    # Prefer the bundled Amy voice for conversational replies. LJSpeech is an
    # audiobook voice and tends to sound overly even for short assistant turns.
    voice_path = original_voice_path if os.path.isfile(original_voice_path) else ljspeech_voice_path
    kokoro_model_path = os.path.join(models_root, "kokoro", "kokoro-v1.0.onnx")
    kokoro_voices_path = os.path.join(models_root, "kokoro", "voices-v1.0.bin")

    try:
        # CTranslate2 looks up CUDA DLLs through the Windows DLL search path.
        # Keep these handles alive for the lifetime of the worker, and add the
        # runtime directories before importing faster-whisper/CTranslate2.
        dll_directories = [
            os.path.join(root, "python_modules", "nvidia", "cublas", "bin"),
            os.path.join(root, "cuda_runtime", "nvidia", "cuda_nvrtc", "bin"),
            os.path.join(root, "python_modules", "nvidia", "cudnn", "bin"),
            os.path.join(root, "python_modules", "ctranslate2"),
        ]
        dll_directory_handles = []
        cuda_library_handles = []
        if hasattr(os, "add_dll_directory"):
            for directory in dll_directories:
                if os.path.isdir(directory):
                    dll_directory_handles.append(os.add_dll_directory(directory))
            runtime_paths = [directory for directory in dll_directories if os.path.isdir(directory)]
            if runtime_paths:
                os.environ["PATH"] = os.pathsep.join(runtime_paths + [os.environ.get("PATH", "")])
            cublas_path = os.path.join(dll_directories[0], "cublas64_12.dll")
            if os.path.isfile(cublas_path):
                try:
                    cuda_library_handles.append(ctypes.WinDLL(cublas_path))
                except OSError as error:
                    print(f"[local voice] cuBLAS preload failed: {str(error)[:300]}", file=sys.stderr, flush=True)

        from faster_whisper import WhisperModel
        from piper import PiperVoice
        import ctranslate2

        def load_recognizer(model_name: str, allow_cuda: bool = True):
            model_path = available_models.get(model_name, available_models[default_model])
            if allow_cuda and ctranslate2.get_cuda_device_count() > 0:
                try:
                    model = WhisperModel(
                        model_path,
                        device="cuda",
                        compute_type="int8_float16",
                        num_workers=1,
                    )
                    print(f"[local voice] faster-whisper {model_name} running on CUDA", file=sys.stderr, flush=True)
                    return model, "cuda"
                except Exception as error:
                    print(f"[local voice] CUDA unavailable for {model_name}, using CPU fallback: {str(error)[:300]}", file=sys.stderr, flush=True)
            model = WhisperModel(
                model_path,
                device="cpu",
                compute_type="int8",
                cpu_threads=4,
                num_workers=1,
            )
            print(f"[local voice] faster-whisper {model_name} running on CPU", file=sys.stderr, flush=True)
            return model, "cpu"

        recognizer_name = default_model
        recognizer, recognizer_device = load_recognizer(recognizer_name)
        piper_voice = None
        def get_piper_voice():
            nonlocal piper_voice
            if piper_voice is None:
                piper_voice = PiperVoice.load(voice_path)
                for _ in piper_voice.synthesize("Ready."):
                    pass
                print(f"[local voice] loaded {os.path.basename(voice_path)} on demand", file=sys.stderr, flush=True)
            return piper_voice

        # Lazy Kokoro loader: only load weights into ONNX session when actually requested,
        # saving ~350 MB of system RAM on startup.
        kokoro = None
        def get_kokoro():
            nonlocal kokoro
            if kokoro is not None:
                return kokoro
            if (os.environ.get("P1_ENABLE_KOKORO", "1").strip() != "0") and os.path.isfile(kokoro_model_path) and os.path.isfile(kokoro_voices_path):
                try:
                    from kokoro_onnx import Kokoro
                    import onnxruntime as ort
                    session_options = ort.SessionOptions()
                    session_options.intra_op_num_threads = max(2, min(4, os.cpu_count() or 4))
                    session_options.inter_op_num_threads = 1
                    session_options.execution_mode = ort.ORT_SEQUENTIAL if hasattr(ort, "ORT_SEQUENTIAL") else ort.ExecutionMode.ORT_SEQUENTIAL
                    session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
                    available = ort.get_available_providers()
                    providers = ["DmlExecutionProvider", "CUDAExecutionProvider", "CPUExecutionProvider"]
                    active_providers = [p for p in providers if p in available] or ["CPUExecutionProvider"]
                    session = ort.InferenceSession(
                        kokoro_model_path,
                        sess_options=session_options,
                        providers=active_providers,
                    )
                    kokoro = Kokoro.from_session(session, kokoro_voices_path)
                    print(f"[local voice] kokoro neural voice loaded on demand ({active_providers[0]})", file=sys.stderr, flush=True)
                except Exception as error:
                    kokoro = None
                    print(f"[local voice] kokoro load error: {str(error)[:300]}", file=sys.stderr, flush=True)
            return kokoro

        emit({"type": "ready"})
    except Exception as error:
        emit({"type": "startup_error", "message": str(error)[:500]})
        return 2

    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            request_id = request.get("id")
            operation = request.get("type")

            if operation == "transcribe":
                requested_model = str(request.get("model") or default_model).strip().lower()
                if requested_model not in available_models:
                    requested_model = default_model
                if requested_model != recognizer_name:
                    previous_model = recognizer_name
                    previous_device = recognizer_device
                    recognizer = None
                    gc.collect()
                    try:
                        recognizer, recognizer_device = load_recognizer(
                            requested_model, allow_cuda=previous_device == "cuda"
                        )
                        recognizer_name = requested_model
                    except Exception as error:
                        recognizer, recognizer_device = load_recognizer(
                            previous_model, allow_cuda=previous_device == "cuda"
                        )
                        raise RuntimeError(f"Could not switch to the {requested_model} transcription model: {error}") from error
                wav_bytes = base64.b64decode(request.get("audio", ""), validate=True)
                pcm_rms, pcm_peak, pcm_duration, active_ms = analyze_pcm_audio(wav_bytes)
                if pcm_rms < 220.0 or pcm_peak < 800 or active_ms < 120 or pcm_duration < 0.25:
                    emit({
                        "id": request_id,
                        "type": "transcription",
                        "text": "",
                        "language": "en",
                        "avgLogProb": -10.0,
                        "languageProbability": 0.0,
                        "noSpeechProbability": 1.0,
                        "speechDetected": False,
                        "rejectedHallucination": False,
                    })
                    continue

                def decode_audio(use_vad=True):
                    kwargs = {
                        "language": None,
                        "beam_size": 1,
                        "best_of": 1,
                        "condition_on_previous_text": False,
                        "vad_filter": use_vad,
                        "no_speech_threshold": 0.58,
                        "log_prob_threshold": -0.95,
                        "compression_ratio_threshold": 2.2,
                        "temperature": 0.0,
                    }
                    if use_vad:
                        kwargs["vad_parameters"] = {
                            "threshold": 0.36,
                            "min_silence_duration_ms": 360,
                            "min_speech_duration_ms": 100,
                            "speech_pad_ms": 180,
                        }
                    decoded, detected_info = recognizer.transcribe(io.BytesIO(wav_bytes), **kwargs)
                    return list(decoded), detected_info

                used_vad = True
                try:
                    segments, info = decode_audio(use_vad=True)
                except Exception as error:
                    if recognizer_device != "cuda":
                        raise
                    print(f"[local voice] CUDA decode failed, switching to CPU: {str(error)[:300]}", file=sys.stderr, flush=True)
                    recognizer = None
                    gc.collect()
                    recognizer, _ = load_recognizer(requested_model, allow_cuda=False)
                    recognizer_device = "cpu"
                    segments, info = decode_audio(use_vad=True)

                def compute_vad_duration(seg_list, detected_info, with_vad):
                    raw_dur = getattr(detected_info, "duration_after_vad", None)
                    if raw_dur is not None:
                        try:
                            val = float(raw_dur)
                            if val > 0.0:
                                return val
                        except (TypeError, ValueError):
                            pass
                    if not with_vad and seg_list:
                        return sum(
                            max(0.0, float(getattr(s, "end", 0.0) or 0.0) - float(getattr(s, "start", 0.0) or 0.0))
                            for s in seg_list
                        )
                    return 0.0

                dur_after_vad = compute_vad_duration(segments, info, used_vad)
                if (not segments or dur_after_vad < 0.14) and pcm_rms >= 1100.0 and pcm_peak >= 3000 and active_ms >= 180 and 0.30 <= pcm_duration <= 6.0:
                    used_vad = False
                    segments, info = decode_audio(use_vad=False)
                    dur_after_vad = compute_vad_duration(segments, info, used_vad)
                text = " ".join(segment.text.strip() for segment in segments).strip()
                score = (sum(segment.avg_logprob for segment in segments) / len(segments)) if segments else -10.0
                no_speech = (
                    sum(segment.no_speech_prob for segment in segments) / len(segments)
                    if segments else 1.0
                )
                max_compression = max((float(getattr(segment, "compression_ratio", 1.0) or 1.0) for segment in segments), default=1.0)
                lang = str(getattr(info, "language", "") or "")
                lang_prob = float(getattr(info, "language_probability", 0.0) or 0.0)
                fallback_confident = used_vad or (score >= -0.60 and no_speech <= 0.35 and lang_prob >= 0.60)
                speech_detected = bool(segments) and dur_after_vad >= 0.14 and no_speech <= 0.58 and fallback_confident
                word_count = len(re.findall(r"[\w']+", text))
                unsupported_lang = bool(text) and lang not in ("en", "hi", "ur", "mr", "pa", "bn", "ne") and lang_prob < 0.85
                low_confidence = bool(text) and (
                    dur_after_vad < 0.14
                    or not fallback_confident
                    or score < -0.95
                    or no_speech > 0.58
                    or max_compression > 2.2
                    or unsupported_lang
                    or (word_count < 4 and score < -0.85 and no_speech > 0.45)
                )
                rejected_hallucination = bool(text) and (
                    low_confidence
                    or is_implausible_transcript(
                        text,
                        len(wav_bytes) - 44,
                        score=score,
                        no_speech=no_speech,
                        pcm_rms=pcm_rms,
                        lang=lang,
                        lang_prob=lang_prob,
                    )
                )
                if rejected_hallucination:
                    text = ""
                emit({
                    "id": request_id,
                    "type": "transcription",
                    "text": text,
                    "language": lang,
                    "avgLogProb": score,
                    "languageProbability": lang_prob,
                    "noSpeechProbability": no_speech,
                    "activeMs": active_ms,
                    "durationAfterVad": dur_after_vad,
                    "speechDetected": speech_detected,
                    "rejectedHallucination": rejected_hallucination,
                })

            elif operation == "synthesize":
                text = str(request.get("text", ""))
                text = re.sub(r"```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)```", r" \1 ", text)
                text = re.sub(r"`+([^`]*)`+", r"\1", text).replace("`", "")
                text = re.sub(r"\[([^\]]+)\]\((?:https?://|mailto:|/)[^)]+\)", r"\1", text)
                text = re.sub(r"https?://(?:www\.)?([a-zA-Z0-9.-]+)(?:/\S*)?", r"\1", text)
                text = re.sub(r"[\U00010000-\U0010ffff\u2600-\u27bf]+", " ", text)
                text = re.sub(r"[*~#^|<>{}\[\]\\•●◆▪◦‣→←★☆✓✔✕✖✗]+", " ", text)
                text = re.sub(r"(^|\s)#{1,6}\s+", r"\1", text)
                text = re.sub(r"[-_=]{2,}", " ", text)
                text = re.sub(r"_+", " ", text)
                text = re.sub(r"\s+([.,!?;:])", r"\1", text)
                text = re.sub(r"\s+", " ", text).strip()
                if not text:
                    emit({"id": request_id, "type": "audio", "audio": "", "sampleRate": 22050})
                    continue

                engine = str(request.get("engine") or "piper").strip().lower()
                active_kokoro = get_kokoro() if engine in ("auto", "kokoro") else None
                use_kokoro = active_kokoro is not None and engine in ("auto", "kokoro")

                if use_kokoro and active_kokoro is not None:
                    voice_name = str(request.get("voice") or "af_heart").strip() or "af_heart"
                    try:
                        speed = float(request.get("speed") or 1.0)
                    except (TypeError, ValueError):
                        speed = 1.0
                    try:
                        samples, sample_rate = active_kokoro.create(
                            text, voice=voice_name, speed=max(0.5, min(1.6, speed)), lang="en-us"
                        )
                        pcm = (samples * 32767.0).astype("int16").tobytes()
                        emit({
                            "id": request_id,
                            "type": "audio",
                            "audio": base64.b64encode(pcm).decode("ascii"),
                            "sampleRate": int(sample_rate),
                            "engine": "kokoro",
                        })
                        continue
                    except Exception as error:
                        print(f"[local voice] kokoro synthesis failed, using piper: {str(error)[:300]}", file=sys.stderr, flush=True)

                output = io.BytesIO()
                try:
                    speed = float(request.get("speed") or 1.0)
                except (TypeError, ValueError):
                    speed = 1.0
                speed = max(0.5, min(2.0, speed))
                syn_config = None
                if abs(speed - 1.0) > 0.02:
                    try:
                        from piper.config import SynthesisConfig
                        syn_config = SynthesisConfig(length_scale=1.0 / speed)
                    except Exception:
                        syn_config = None

                with wave.open(output, "wb") as wav:
                    params_set = False
                    for chunk in get_piper_voice().synthesize(text, syn_config=syn_config):
                        if not params_set:
                            wav.setnchannels(chunk.sample_channels)
                            wav.setsampwidth(chunk.sample_width)
                            wav.setframerate(chunk.sample_rate)
                            params_set = True
                        wav.writeframes(chunk.audio_int16_bytes)

                if not params_set:
                    emit({"id": request_id, "type": "audio", "audio": "", "sampleRate": 22050})
                    continue

                with wave.open(io.BytesIO(output.getvalue()), "rb") as wav:
                    pcm = wav.readframes(wav.getnframes())
                    sample_rate = wav.getframerate()
                emit({
                    "id": request_id,
                    "type": "audio",
                    "audio": base64.b64encode(pcm).decode("ascii"),
                    "sampleRate": sample_rate,
                    "engine": "piper",
                })
            else:
                emit({"id": request_id, "type": "error", "message": "Unknown speech operation."})
        except Exception as error:
            emit({"id": request.get("id") if isinstance(request, dict) else None,
                  "type": "error", "message": str(error)[:500]})

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
