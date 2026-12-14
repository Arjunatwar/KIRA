/**
 * Protocol 1 — Local Camera Presence & Face Recognition
 * Adds:
 *  1) Explicit camera toggle, Privacy switch, and collapsible local preview HUD.
 *  2) On-device face enrollment and recognition; images stay in memory and never trigger greetings or gestures.
 *  3) A procedural 3D pose layer for conversational emotion events.
 */
(function () {
  'use strict';

  const CAMERA_POLL_MS = 350;
  const CAMERA_HEARTBEAT_MS = 4200;
  const CAMERA_MIN_UPLOAD_GAP_MS = 1800;

  const CAMERA_DEVICE_STORAGE_KEY = 'p1.camera.deviceId';
  const VIRTUAL_CAM_RE = /phone\s*link|link\s*to\s*windows|cross[- ]?device|windows\s*virtual|virtual\s*camera|obs\b|snap\s*camera|droidcam|iriun|epoccam|ivcam|manycam|youcam|camo\b|continuity|galaxy|phone\s*cam|f23\b|anshu.?s|android\b|iphone\b/i;
  const PHYSICAL_CAM_RE = /integrated|built[- ]?in|webcam|hd\s*camera|rgb\s*camera|front|usb\s*video|chicony|realtek|logitech|bison|sunplus|liteon|azurewave|04f2/i;

  const state = {
    enabled: false,
    starting: false,
    stream: null,
    videoEl: null,
    canvasEl: null,
    prevLuma: null,
    lastUploadAt: 0,
    lastFrameAt: 0,
    collapsedPreview: false,
    deviceId: (() => { try { return localStorage.getItem(CAMERA_DEVICE_STORAGE_KEY) || ''; } catch { return ''; } })(),
    deviceLabel: '',
    videoDevices: [],
    deviceListFetchedAt: 0,
    userMood: 'neutral',
    myraaEmotion: 'idle',
    sceneSummary: '',
    knownFaces: [],
    identifiedPerson: '',
    faceMessage: '',
    lastFaceMatchAt: 0,
    error: ''
  };

  let hudRoot = null;
  let previewVideo = null;
  let headerBtn = null;
  let emotionBlend = { name: 'idle', since: performance.now(), until: 0, weights: {} };
  const attachedSystems = new WeakSet();

  const EMOTION_BADGE = {
    idle: 'Calm',
    happy: 'Happy',
    excited: 'Excited',
    confused: 'Confused',
    curious: 'Curious',
    surprised: 'Surprised',
    sad: 'Empathetic',
    thinking: 'Thinking',
    proud: 'Proud',
    playful: 'Playful',
    embarrassed: 'Shy',
    listening: 'Listening'
  };

  // Camera observations control facial affect only; automatic pose and gesture reactions are disabled.
  function attachPoseEnhancer() {}

  function applyEmotionDetail(detail) {
    if (!detail) return;
    const durMs = Math.max(1500, Number(detail.durationMs) || 5500);
    if (detail.emotion) {
      emotionBlend = {
        name: detail.emotion,
        since: performance.now(),
        until: performance.now() + durMs,
        weights: emotionBlend.weights
      };
      state.myraaEmotion = detail.emotion;
    }
    if (detail.userExpression || detail.userMood) {
      state.userMood = detail.userExpression || detail.userMood;
    }
    if (typeof detail.sceneSummary === 'string') {
      state.sceneSummary = detail.sceneSummary;
    }
    const sys = window.__myraaMainCharacterSystem;
    if (sys) {
      attachPoseEnhancer(sys);
      if (detail.emotion && typeof sys.setFrameInput === 'function') {
        try { sys.setFrameInput({ emotion: detail.emotion }); } catch {}
      }
    }
    refreshHud();
  }

  window.protocol1TriggerEmotion = function (emotion, gesture = 'none', reason = '', durationMs = 5500) {
    const detail = { emotion, gesture, reason, durationMs, source: 'manual' };
    window.dispatchEvent(new CustomEvent('myraa:emotion', { detail }));
    return detail;
  };

  window.addEventListener('myraa:character-ready', (ev) => {
    const sys = ev && ev.detail && ev.detail.system;
    if (sys) attachPoseEnhancer(sys);
  });

  window.addEventListener('myraa:emotion', (ev) => {
    applyEmotionDetail((ev && ev.detail) || {});
  });

  window.addEventListener('myraa:camera-state', (ev) => {
    const d = (ev && ev.detail) || {};
    if (typeof d.enabled === 'boolean' && d.enabled !== state.enabled) {
      if (d.enabled) startCameraCapture(false);
      else stopCameraCapture(false);
    }
    if (d.userMood) state.userMood = d.userMood;
    if (d.sceneSummary) state.sceneSummary = d.sceneSummary;
    refreshHud();
  });

  window.addEventListener('myraa:camera-request', () => {
    if (state.enabled && state.videoEl && state.videoEl.readyState >= 2) {
      void captureAndSendFrame({ force: true, motionScore: 25, topMotion: 0 });
    }
  });

  // ---------- 2. On-Device Pixel Motion Cue + Local Frame Upload ----------

  function computeLocalVisualCue(ctx, w, h) {
    const sw = 64, sh = 48;
    const data = ctx.getImageData(0, 0, w, h).data;
    const stepX = Math.max(1, Math.floor(w / sw));
    const stepY = Math.max(1, Math.floor(h / sh));
    const grid = new Float32Array(sw * sh);
    let sumLuma = 0;
    let centerLuma = 0;
    let centerCount = 0;
    let skinPixels = 0;
    let totalSampled = 0;

    let idx = 0;
    for (let gy = 0; gy < sh; gy++) {
      const py = Math.min(h - 1, gy * stepY);
      for (let gx = 0; gx < sw; gx++) {
        const px = Math.min(w - 1, gx * stepX);
        const off = (py * w + px) * 4;
        const r = data[off], g = data[off + 1], b = data[off + 2];
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        grid[idx++] = y;
        sumLuma += y;
        totalSampled++;
        if (gx > sw * 0.25 && gx < sw * 0.75 && gy > sh * 0.15 && gy < sh * 0.78) {
          centerLuma += y;
          centerCount++;
          if (r > 70 && g > 45 && b > 30 && r > g && r > b && Math.abs(r - g) > 12) {
            skinPixels++;
          }
        }
      }
    }

    let motion = 0;
    let upperMotion = 0;
    if (state.prevLuma && state.prevLuma.length === grid.length) {
      let diffAll = 0;
      let diffUpper = 0;
      const upperCutoff = Math.floor(sh * 0.55) * sw;
      for (let i = 0; i < grid.length; i++) {
        const d = Math.abs(grid[i] - state.prevLuma[i]);
        diffAll += d;
        if (i < upperCutoff) diffUpper += d;
      }
      motion = Math.min(100, Math.round((diffAll / grid.length) * 1.4));
      upperMotion = Math.min(100, Math.round((diffUpper / Math.max(1, upperCutoff)) * 1.6));
    }
    state.prevLuma = grid;

    return {
      motionScore: motion,
      upperMotion,
      avgBrightness: Math.round(sumLuma / Math.max(1, totalSampled)),
      centerPresence: skinPixels / Math.max(1, centerCount) > 0.08 || (centerLuma / Math.max(1, centerCount)) > 30,
      capturedAt: Date.now()
    };
  }

  function faceFrameSize() {
    const video = state.videoEl;
    const videoWidth = Number(video?.videoWidth) || 480;
    const videoHeight = Number(video?.videoHeight) || 360;
    const scale = Math.min(256 / videoWidth, 480 / videoHeight);
    return {
      width: Math.max(48, Math.round(videoWidth * scale)),
      height: Math.max(48, Math.round(videoHeight * scale))
    };
  }

  function base64FromBytes(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }

  function captureFaceSample() {
    if (!state.enabled || !state.videoEl || state.videoEl.readyState < 2) return null;
    const { width, height } = faceFrameSize();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(state.videoEl, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    return { width, height, pixels: base64FromBytes(pixels) };
  }

  async function refreshFaceProfiles() {
    try {
      const response = await fetch('/api/camera/face/profiles');
      if (!response.ok) return;
      const result = await response.json();
      state.knownFaces = Array.isArray(result.profiles) ? result.profiles : [];
      state.identifiedPerson = result.identifiedPerson || '';
      refreshHud();
    } catch {}
  }

  async function recognizeCurrentFace() {
    const sample = captureFaceSample();
    if (!sample || !state.knownFaces.length) return;
    try {
      const response = await fetch('/api/camera/face/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sample)
      });
      if (!response.ok) return;
      const result = await response.json();
      state.identifiedPerson = result.name || '';
      state.faceMessage = result.name
        ? `Recognized locally: ${result.name}`
        : Number(result.faceCount) > 1 ? 'More than one face; not identifying anyone.'
          : Number(result.faceCount) === 1 ? 'Unknown face' : 'No enrolled face in view';
      refreshHud();
    } catch {}
  }

  async function enrollVisibleFace() {
    const input = hudRoot && hudRoot.querySelector('[data-hud-face-name]');
    const button = hudRoot && hudRoot.querySelector('[data-hud-face-enroll]');
    const name = String(input?.value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!name || !state.enabled || !button) {
      state.faceMessage = name ? 'Turn on the camera first.' : 'Type a name first.';
      refreshHud();
      return;
    }
    button.disabled = true;
    state.faceMessage = 'Capturing three frames on this PC…';
    refreshHud();
    try {
      const samples = [];
      for (let index = 0; index < 3; index++) {
        const sample = captureFaceSample();
        if (!sample) throw new Error('Camera frame is not ready.');
        samples.push(sample);
        if (index < 2) await new Promise((resolve) => setTimeout(resolve, 220));
      }
      const response = await fetch('/api/camera/face/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, samples })
      });
      const result = await response.json();
      if (!response.ok || result.ok === false) throw new Error(result.error || 'Face enrollment failed.');
      state.knownFaces = Array.isArray(result.profiles) ? result.profiles : state.knownFaces;
      state.identifiedPerson = '';
      state.faceMessage = `Saved an encrypted local face template for ${result.name}.`;
      if (input) input.value = '';
    } catch (error) {
      state.faceMessage = error?.message || 'Face enrollment failed.';
    } finally {
      if (button.isConnected) button.disabled = false;
      refreshHud();
    }
  }

  async function forgetFaceProfile(profile) {
    if (!profile?.id) return;
    try {
      const response = await fetch(`/api/camera/face/profiles/${encodeURIComponent(profile.id)}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || result.ok === false) throw new Error(result.error || 'Could not remove face.');
      state.knownFaces = Array.isArray(result.profiles) ? result.profiles : [];
      state.identifiedPerson = '';
      state.faceMessage = `Removed ${profile.name} from local recognition.`;
      refreshHud();
    } catch (error) {
      state.faceMessage = error?.message || 'Could not remove face.';
      refreshHud();
    }
  }

  async function captureAndSendFrame(opts = {}) {
    if (!state.enabled || !state.videoEl || state.videoEl.readyState < 2) return;
    const now = Date.now();
    if (!opts.force && now - state.lastUploadAt < CAMERA_MIN_UPLOAD_GAP_MS) return;

    try {
      if (!state.canvasEl) state.canvasEl = document.createElement('canvas');
      const vw = state.videoEl.videoWidth || 480;
      const vh = state.videoEl.videoHeight || 360;
      const targetW = 384;
      const targetH = Math.max(160, Math.round((vh / Math.max(1, vw)) * targetW));
      state.canvasEl.width = targetW;
      state.canvasEl.height = targetH;
      const ctx = state.canvasEl.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(state.videoEl, 0, 0, targetW, targetH);
      const localCue = computeLocalVisualCue(ctx, targetW, targetH);

      if (state.knownFaces.length && now - state.lastFaceMatchAt >= 3500) {
        state.lastFaceMatchAt = now;
        void recognizeCurrentFace();
      }

      const isMotionSpike = localCue.motionScore >= 11 || localCue.upperMotion >= 15;
      const isHeartbeat = now - state.lastUploadAt >= CAMERA_HEARTBEAT_MS;
      if (!opts.force && !isMotionSpike && !isHeartbeat) return;

      state.lastUploadAt = now;
      const dataUrl = state.canvasEl.toDataURL('image/jpeg', 0.62);
      const base64 = dataUrl.split(',')[1] || '';
      if (!base64) return;

      const resp = await fetch('/api/camera/frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: base64,
          mimeType: 'image/jpeg',
          width: targetW,
          height: targetH,
          localCue,
          force: opts.force === true,
          react: false
        })
      });
      if (!resp.ok) {
        if (resp.status === 403) {
          state.error = 'Camera blocked in Privacy settings';
          stopCameraCapture(false);
        }
        return;
      }
      const result = await resp.json();
      if (result && result.ok) {
        state.error = '';
        if (result.userExpression) state.userMood = result.userExpression;
        if (result.sceneSummary) state.sceneSummary = result.sceneSummary;
        if (result.reacted === true && result.emotion) applyEmotionDetail(result);
        else refreshHud();
      }
    } catch (err) {
      // Quietly handle transient network interruption while app restarts
    }
  }

  let pollTimer = null;

  function scoreVideoDevice(dev, savedId) {
    const lbl = (dev && dev.label) || '';
    if (!lbl) return 0;
    if (VIRTUAL_CAM_RE.test(lbl)) return -500;
    let s = 10;
    if (PHYSICAL_CAM_RE.test(lbl)) s += 200;
    if (savedId && dev.deviceId === savedId) s += 100;
    return s;
  }

  async function listRankedVideoDevices(preferredId = '', forceRefresh = false) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const now = Date.now();
    if (!forceRefresh && state.videoDevices.length && now - state.deviceListFetchedAt < 5000) {
      const savedId = preferredId || state.deviceId || '';
      return [...state.videoDevices].sort((a, b) => scoreVideoDevice(b, savedId) - scoreVideoDevice(a, savedId));
    }
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      const vids = devs.filter((d) => d && d.kind === 'videoinput');
      const savedId = preferredId || state.deviceId || '';
      vids.sort((a, b) => scoreVideoDevice(b, savedId) - scoreVideoDevice(a, savedId));
      state.videoDevices = vids;
      state.deviceListFetchedAt = Date.now();
      return vids;
    } catch {
      return [];
    }
  }

  async function openStreamForDevice(deviceId) {
    const videoConstraint = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }
      : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } };
    return navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
  }

  async function switchToCameraDevice(deviceId) {
    if (!deviceId) return;
    state.deviceId = deviceId;
    try { localStorage.setItem(CAMERA_DEVICE_STORAGE_KEY, deviceId); } catch {}
    if (state.enabled) {
      await stopCameraCapture(false);
      await startCameraCapture(false, deviceId);
    } else {
      refreshCameraDeviceSelect();
    }
  }

  async function startCameraCapture(notifyServer = true, explicitDeviceId = '') {
    if (state.starting || state.enabled) return;
    state.starting = true;
    state.error = '';
    refreshButtons();
    const withTimeout = (promise, ms, label) => Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms))
    ]);
    try {
      if (notifyServer) {
        await withTimeout(fetch('/api/camera/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true })
        }), 5000, 'Camera toggle request');
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam API not supported in this window.');
      }

      const ranked = await listRankedVideoDevices(explicitDeviceId, true);
      // Never probe known virtual / Phone Link devices automatically unless explicitly chosen by user
      const preferredOrder = [];
      if (explicitDeviceId) {
        preferredOrder.push(explicitDeviceId);
      } else {
        const hasLabels = ranked.some((d) => Boolean(d.label && d.label.trim()));
        const physicalOnly = ranked.filter((d) => !VIRTUAL_CAM_RE.test(d.label || ''));
        if (hasLabels) {
          if (physicalOnly.length === 0) {
            throw new Error('Only virtual/Phone Link camera detected. Select it manually in Settings -> Privacy if intended.');
          }
          for (const d of physicalOnly) {
            if (d.deviceId) preferredOrder.push(d.deviceId);
          }
        }
        // When labels are empty before permission, leave preferredOrder empty so we call default getUserMedia ONCE rather than exact-probing a Phone Link device.
      }

      let stream = null;
      let lastCamErr = null;
      if (preferredOrder.length > 0) {
        for (const devId of preferredOrder) {
          try {
            stream = await withTimeout(openStreamForDevice(devId), 8000, 'Webcam access');
            break;
          } catch (e) {
            lastCamErr = e;
          }
        }
      }
      if (!stream) {
        try {
          stream = await withTimeout(openStreamForDevice(''), 8000, 'Webcam access');
        } catch (e) {
          throw lastCamErr || e;
        }
      }

      // If Chromium still handed us a Virtual / Phone Link camera when user didn't choose it, switch to physical or close immediately!
      let track = stream.getVideoTracks()[0];
      const openedLabel = (track && track.label) || '';
      const freshRanked = await listRankedVideoDevices('', true);
      if (!explicitDeviceId && VIRTUAL_CAM_RE.test(openedLabel)) {
        const physicalFallback = freshRanked.find((d) => d.deviceId && !VIRTUAL_CAM_RE.test(d.label || ''));
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        if (physicalFallback && physicalFallback.deviceId !== track?.getSettings?.()?.deviceId) {
          stream = await withTimeout(openStreamForDevice(physicalFallback.deviceId), 8000, 'Physical webcam');
          track = stream.getVideoTracks()[0];
        } else {
          throw new Error('Virtual/Phone Link camera skipped unless selected manually in Settings -> Privacy.');
        }
      }

      state.stream = stream;
      state.enabled = true;
      state.prevLuma = null;
      state.lastUploadAt = 0;
      state.lastFaceMatchAt = 0;
      state.identifiedPerson = '';
      state.faceMessage = '';
      void refreshFaceProfiles();
      state.deviceLabel = (track && track.label) || '';
      const activeSettingsId = track?.getSettings?.()?.deviceId;
      if (activeSettingsId && !VIRTUAL_CAM_RE.test(state.deviceLabel)) {
        state.deviceId = activeSettingsId;
        try { localStorage.setItem(CAMERA_DEVICE_STORAGE_KEY, activeSettingsId); } catch {}
      }

      // Render HUD immediately so previewVideo is attached in the live DOM before calling play()
      refreshHud();
      const video = previewVideo || document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      state.videoEl = video;
      video.addEventListener('loadeddata', () => {
        if (state.enabled && !state.lastUploadAt) {
          void captureAndSendFrame({ force: true });
        }
      }, { once: true });
      void video.play().catch(() => {});

      if (track) {
        track.onended = () => { void stopCameraCapture(true); };
      }

      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        void captureAndSendFrame();
      }, CAMERA_POLL_MS);

      setTimeout(() => { void captureAndSendFrame({ force: true }); }, 1000);
      refreshCameraDeviceSelect();
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      state.error = /NotFound|DeviceNotFound|Requested device not found/i.test(msg)
        ? 'No webcam detected'
        : /NotAllowed|Permission/i.test(msg)
          ? 'Camera permission denied'
          : msg;
      state.enabled = false;
      if (notifyServer) {
        void fetch('/api/camera/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: false })
        }).catch(() => {});
      }
    } finally {
      state.starting = false;
      refreshButtons();
      refreshHud();
    }
  }

  async function stopCameraCapture(notifyServer = true) {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (state.stream) {
      try { state.stream.getTracks().forEach((t) => t.stop()); } catch {}
      state.stream = null;
    }
    if (state.videoEl) {
      try { state.videoEl.pause(); state.videoEl.srcObject = null; } catch {}
      state.videoEl = null;
    }
    if (previewVideo) {
      try { previewVideo.pause(); previewVideo.srcObject = null; } catch {}
    }
    state.enabled = false;
    state.prevLuma = null;
    state.identifiedPerson = '';
    state.faceMessage = '';
    if (notifyServer) {
      void fetch('/api/camera/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false })
      }).catch(() => {});
    }
    refreshButtons();
    refreshHud();
  }

  // ---------- 3. UI Integration (Header Button, Privacy Toggle, Bottom-Left Corner HUD) ----------

  function refreshButtons() {
    if (headerBtn) {
      const on = state.enabled;
      const inDash = Boolean(headerBtn.closest('.p1-dashboard-status'));
      if (inDash) {
        const cls = 'p1-dashboard-settings p1-dashboard-camera';
        if (headerBtn.className !== cls) headerBtn.className = cls;
        const bc = on ? 'rgba(34,211,238,0.62)' : 'rgba(117,184,216,0.22)';
        const bg = on
          ? 'linear-gradient(110deg, rgba(23,177,207,0.24), rgba(14,116,144,0.22))'
          : 'rgba(255,255,255,0.035)';
        const col = on ? '#9bf2fb' : '#b6c7dd';
        if (headerBtn.style.borderColor !== bc) headerBtn.style.borderColor = bc;
        if (headerBtn.style.background !== bg) headerBtn.style.background = bg;
        if (headerBtn.style.color !== col) headerBtn.style.color = col;
      } else {
        const cls = `flex items-center gap-1.5 transition text-xs font-mono tracking-widest cursor-pointer ${
          on ? 'text-cyan-400 opacity-100 font-semibold' : 'opacity-30 hover:opacity-100 text-white'
        }`;
        if (headerBtn.className !== cls) headerBtn.className = cls;
      }
      const nextTitle = on ? 'Astra sees you via Camera — click to turn off' : 'Let Astra see you via webcam and react';
      if (headerBtn.title !== nextTitle) headerBtn.title = nextTitle;
      const dot = headerBtn.querySelector('[data-cam-dot]');
      if (dot) {
        const dotColor = state.starting ? '#fbbf24' : on ? '#34d399' : state.error ? '#fb7185' : 'rgba(148,163,184,0.45)';
        if (dot.style.backgroundColor !== dotColor) {
          dot.style.cssText = `display:inline-block;width:6px;height:6px;border-radius:9999px;margin-left:2px;background:${dotColor};`;
        }
      }
      const lbl = headerBtn.querySelector('[data-cam-label]');
      const nextLabel = state.starting ? 'Starting...' : on ? 'Seeing You' : 'Camera';
      if (lbl && lbl.textContent !== nextLabel) lbl.textContent = nextLabel;
    }
    const privacyToggle = document.getElementById('p1-privacy-camera-switch');
    if (privacyToggle) {
      const ariaVal = String(state.enabled);
      if (privacyToggle.getAttribute('aria-checked') !== ariaVal) privacyToggle.setAttribute('aria-checked', ariaVal);
      const checkedStr = state.enabled ? '1' : '0';
      if (privacyToggle.dataset.checked !== checkedStr) privacyToggle.dataset.checked = checkedStr;
      const pCls = `relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition cursor-pointer ${
        state.enabled ? 'border-cyan-400/60 bg-cyan-500/35' : 'border-white/15 bg-white/10'
      }`;
      if (privacyToggle.className !== pCls) privacyToggle.className = pCls;
      const knob = privacyToggle.querySelector('span');
      const nextTr = state.enabled ? 'translateX(16px)' : 'translateX(2px)';
      if (knob && knob.style.transform !== nextTr) {
        knob.style.transform = nextTr;
      }
    }
    const faceSummary = document.getElementById('p1-privacy-face-status');
    if (faceSummary) {
      const nextFaceText = state.error
        ? `Status: ${state.error}`
        : state.knownFaces.length
          ? `Local recognition ready (${state.knownFaces.length} enrolled ${state.knownFaces.length === 1 ? 'person' : 'people'}). Consent required to enroll; face photos are never saved.`
          : 'No enrolled faces. Enable camera to recognize objects or enroll a face with your consent.';
      if (faceSummary.textContent !== nextFaceText) faceSummary.textContent = nextFaceText;
    }
  }

  function ensureHeaderButton() {
    const dashBar = document.querySelector('.p1-dashboard-status');
    const existing = document.getElementById('p1-camera-toggle-btn');

    if (dashBar) {
      if (existing && existing.closest('.p1-dashboard-status') === dashBar) {
        headerBtn = existing;
        return;
      }
      if (existing) existing.remove();
      const settingsBtn = dashBar.querySelector('[data-open-settings]');
      const btn = document.createElement('button');
      btn.id = 'p1-camera-toggle-btn';
      btn.type = 'button';
      btn.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
          <circle cx="12" cy="13" r="4"></circle>
        </svg>
        <span data-cam-label>Camera</span>
        <span data-cam-dot></span>
      `;
      btn.addEventListener('click', () => {
        if (state.enabled) void stopCameraCapture(true);
        else void startCameraCapture(true);
      });
      if (settingsBtn && settingsBtn.parentElement === dashBar) {
        dashBar.insertBefore(btn, settingsBtn.nextSibling);
      } else {
        const conn = dashBar.querySelector('.p1-dashboard-connectivity');
        if (conn) dashBar.insertBefore(btn, conn);
        else dashBar.appendChild(btn);
      }
      headerBtn = btn;
      refreshButtons();
      return;
    }

    if (existing && document.body.contains(existing)) {
      headerBtn = existing;
      return;
    }
    const shareBtn = [...document.querySelectorAll('header button')].find((b) =>
      /SHARE SCREEN|SHARING/i.test(b.textContent || '')
    );
    if (!shareBtn || !shareBtn.parentElement) return;

    const btn = document.createElement('button');
    btn.id = 'p1-camera-toggle-btn';
    btn.type = 'button';
    btn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
        <circle cx="12" cy="13" r="4"></circle>
      </svg>
      <span data-cam-label class="hidden sm:inline">CAMERA</span>
      <span data-cam-dot class="ml-0.5 inline-block w-1.5 h-1.5 rounded-full bg-white/25"></span>
    `;
    btn.addEventListener('click', () => {
      if (state.enabled) void stopCameraCapture(true);
      else void startCameraCapture(true);
    });
    shareBtn.parentElement.insertBefore(btn, shareBtn.nextSibling);
    headerBtn = btn;
    refreshButtons();
  }

  function refreshCameraDeviceSelect(forceRefresh = false) {
    const sel = document.getElementById('p1-privacy-camera-device');
    if (!sel) return;
    void listRankedVideoDevices('', forceRefresh).then((vids) => {
      const el = document.getElementById('p1-privacy-camera-device');
      if (!el) return;
      const prev = el.dataset.sig || '';
      const sig = vids.map((d) => `${d.deviceId}:${d.label || ''}`).join('|') + '|' + state.deviceId;
      if (prev === sig) return;
      el.dataset.sig = sig;
      el.innerHTML = '';
      if (!vids.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Default webcam';
        el.appendChild(opt);
        return;
      }
      const firstPhysicalIdx = vids.findIndex((d) => !VIRTUAL_CAM_RE.test(d.label || ''));
      if (!state.deviceId && firstPhysicalIdx < 0) {
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'No physical webcam (virtual skipped)';
        placeholder.selected = true;
        el.appendChild(placeholder);
      }
      vids.forEach((d, idx) => {
        const opt = document.createElement('option');
        opt.value = d.deviceId;
        const rawLabel = d.label || `Camera ${idx + 1}`;
        opt.textContent = VIRTUAL_CAM_RE.test(rawLabel) ? `${rawLabel} [Virtual]` : rawLabel;
        if ((state.deviceId && d.deviceId === state.deviceId) || (!state.deviceId && idx === firstPhysicalIdx)) {
          opt.selected = true;
        }
        el.appendChild(opt);
      });
    });
  }

  function ensurePrivacyToggle() {
    const dialog = document.querySelector('[role="dialog"][aria-label="Settings"]');
    if (!dialog) return;
    const isPrivacyActive = dialog.textContent && (dialog.textContent.includes('What KIRA can sense') || dialog.textContent.includes('What Protocol 1 can sense'));
    if (!isPrivacyActive) return;
    const existingCard = document.getElementById('p1-privacy-camera-card');
    if (existingCard && dialog.contains(existingCard)) {
      return;
    }
    if (existingCard) existingCard.remove();

    const mount = dialog.querySelector('#p1-privacy-camera-mount');
    const heading = mount ? null : [...dialog.querySelectorAll('h4, h3')].find(
      (el) => el.textContent && ['What KIRA can sense', 'What Protocol 1 can sense'].includes(el.textContent.trim())
    );
    const section = heading ? (heading.closest('section') || heading.parentElement) : null;
    if (!mount && (!section || !section.parentElement)) return;

    const card = document.createElement('div');
    card.id = 'p1-privacy-camera-card';
    card.className = 'rounded-xl border border-cyan-400/20 bg-cyan-500/[0.06] px-4 py-3 space-y-2.5';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-4">
        <div class="min-w-0">
          <div class="text-xs font-medium text-slate-100">Local camera presence &amp; face memory</div>
          <div class="mt-0.5 text-[11px] text-slate-400">Camera observations never trigger unsolicited greetings or gestures. Virtual/Phone Link cameras are skipped unless selected below.</div>
        </div>
        <button id="p1-privacy-camera-switch" type="button" role="switch" aria-checked="false" class="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-white/15 bg-white/10 transition cursor-pointer">
          <span class="inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-150" style="transform: translateX(2px)"></span>
        </button>
      </div>
      <div id="p1-privacy-face-status" class="text-[11px] text-cyan-200/80">Checking local face memory...</div>
      <div class="flex items-center justify-between gap-3 pt-1 border-t border-white/10">
        <span class="text-[11px] text-slate-400">Camera device</span>
        <select id="p1-privacy-camera-device" class="max-w-[230px] rounded-lg border border-white/15 bg-black/50 px-2 py-1 text-[11px] text-slate-100 outline-none cursor-pointer">
          <option value="">Detecting cameras...</option>
        </select>
      </div>
    `;
    card.querySelector('#p1-privacy-camera-switch').addEventListener('click', () => {
      if (state.enabled) void stopCameraCapture(true);
      else void startCameraCapture(true);
    });
    card.querySelector('#p1-privacy-camera-device').addEventListener('change', (ev) => {
      void switchToCameraDevice(ev.target.value);
    });
    if (mount) {
      mount.appendChild(card);
    } else {
      section.parentElement.insertBefore(card, section.nextSibling);
    }
    refreshButtons();
    void refreshFaceProfiles();
    setTimeout(() => {
      if (document.getElementById('p1-privacy-camera-device')) {
        refreshCameraDeviceSelect(false);
      }
    }, 80);
  }

  function refreshHud() {
    if (!state.enabled && !state.error) {
      if (hudRoot) hudRoot.style.display = 'none';
      return;
    }
    if (!hudRoot) {
      hudRoot = document.createElement('div');
      hudRoot.id = 'p1-camera-hud';
      hudRoot.style.cssText = 'position:fixed;left:22px;bottom:86px;z-index:26;pointer-events:auto;border-radius:14px;border:1px solid rgba(34,211,238,0.28);background:rgba(7,10,18,0.78);backdrop-filter:blur(12px);padding:8px;box-shadow:0 12px 32px rgba(0,0,0,0.45);min-width:146px;max-width:210px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;';
      hudRoot.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <div style="display:flex;align-items:center;gap:6px;font-size:10px;letter-spacing:0.1em;color:#67e8f9;text-transform:uppercase;">
            <span data-hud-dot style="width:6px;height:6px;border-radius:9999px;background:#34d399;"></span>
            <span>ASTRA VISION</span>
          </div>
          <div style="display:flex;gap:4px;">
            <button type="button" data-hud-cam title="Switch camera" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;border-radius:6px;font-size:10px;padding:1px 5px;cursor:pointer;">cam</button>
            <button type="button" data-hud-min title="Collapse preview" style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;border-radius:6px;font-size:10px;padding:1px 6px;cursor:pointer;">-</button>
            <button type="button" data-hud-off title="Turn camera off" style="background:rgba(244,63,94,0.16);border:1px solid rgba(244,63,94,0.3);color:#fda4af;border-radius:6px;font-size:10px;padding:1px 6px;cursor:pointer;">x</button>
          </div>
        </div>
        <div data-hud-vidwrap style="overflow:hidden;border-radius:9px;background:#020617;margin-bottom:6px;">
          <video data-hud-video autoplay muted playsinline style="display:block;width:132px;height:88px;object-fit:cover;transform:scaleX(-1);"></video>
        </div>
        <div data-hud-status style="font-size:10px;line-height:1.35;color:#e2e8f0;"></div>
        <div style="display:flex;gap:4px;margin-top:7px;">
          <input data-hud-face-name type="text" maxlength="40" aria-label="Name to remember" placeholder="Name to remember" style="min-width:0;flex:1;border:1px solid rgba(255,255,255,.14);border-radius:6px;background:rgba(0,0,0,.45);color:#f8fafc;padding:4px 6px;font-size:10px;outline:none;">
          <button type="button" data-hud-face-enroll style="border:1px solid rgba(34,211,238,.3);border-radius:6px;background:rgba(34,211,238,.12);color:#a5f3fc;padding:3px 6px;font-size:10px;cursor:pointer;">Enroll</button>
        </div>
        <div data-hud-identity style="margin-top:5px;font-size:9px;line-height:1.35;color:#94a3b8;"></div>
        <div data-hud-faces style="margin-top:3px;display:grid;gap:3px;"></div>
        <div style="margin-top:4px;font-size:8px;line-height:1.3;color:#64748b;">Only enrolled templates are matched. Images stay in memory. No auto-greeting or gestures. Enroll with consent.</div>
      `;
      hudRoot.querySelector('[data-hud-cam]').addEventListener('click', () => {
        void listRankedVideoDevices('').then((vids) => {
          if (vids.length < 2) return;
          const idx = vids.findIndex((d) => d.deviceId === state.deviceId);
          const next = vids[(idx + 1) % vids.length];
          if (next) void switchToCameraDevice(next.deviceId);
        });
      });
      hudRoot.querySelector('[data-hud-min]').addEventListener('click', () => {
        state.collapsedPreview = !state.collapsedPreview;
        refreshHud();
      });
      hudRoot.querySelector('[data-hud-off]').addEventListener('click', () => {
        state.error = '';
        void stopCameraCapture(true);
      });
      hudRoot.querySelector('[data-hud-face-enroll]').addEventListener('click', () => void enrollVisibleFace());
      hudRoot.querySelector('[data-hud-face-name]').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') void enrollVisibleFace();
      });
      document.body.appendChild(hudRoot);
      previewVideo = hudRoot.querySelector('[data-hud-video]');
    }

    hudRoot.style.display = 'block';
    const wrap = hudRoot.querySelector('[data-hud-vidwrap]');
    if (previewVideo && state.stream && previewVideo.srcObject !== state.stream) {
      previewVideo.srcObject = state.stream;
      previewVideo.play().catch(() => {});
    }
    if (wrap) wrap.style.display = state.enabled && !state.collapsedPreview ? 'block' : 'none';
    const minBtn = hudRoot.querySelector('[data-hud-min]');
    if (minBtn) minBtn.textContent = state.collapsedPreview ? '+' : '-';

    const statusEl = hudRoot.querySelector('[data-hud-status]');
    const dotEl = hudRoot.querySelector('[data-hud-dot]');
    if (state.error) {
      if (dotEl) dotEl.style.background = '#fb7185';
      statusEl.innerHTML = `<span style="color:#fda4af;">${state.error}</span>`;
    } else {
      if (dotEl) dotEl.style.background = '#34d399';
      const emoLabel = EMOTION_BADGE[state.myraaEmotion] || state.myraaEmotion || 'Calm';
      const userLabel = state.userMood && state.userMood !== 'neutral' ? `You: ${state.userMood}` : 'Watching gently';
      statusEl.innerHTML = `<div style="color:#a5f3fc;">${userLabel}</div><div style="color:#94a3b8;">Mood: <b style="color:#fff;">${emoLabel}</b></div>`;
    }
    const faceStatus = hudRoot.querySelector('[data-hud-identity]');
    if (faceStatus) {
      faceStatus.textContent = state.faceMessage || (state.identifiedPerson
        ? `Recognized: ${state.identifiedPerson}`
        : state.knownFaces.length ? 'Local recognition is active; unknown faces stay unnamed.' : 'No enrolled faces. Local recognition is off.');
    }
    const profilesEl = hudRoot.querySelector('[data-hud-faces]');
    if (profilesEl) {
      profilesEl.replaceChildren();
      for (const profile of state.knownFaces) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;border-top:1px solid rgba(255,255,255,.07);padding-top:3px;color:#cbd5e1;font-size:9px;';
        const label = document.createElement('span');
        label.textContent = profile.name;
        label.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'forget';
        remove.title = `Forget ${profile.name}`;
        remove.style.cssText = 'flex:none;border:0;background:transparent;color:#fda4af;font-size:9px;cursor:pointer;';
        remove.addEventListener('click', () => void forgetFaceProfile(profile));
        row.append(label, remove);
        profilesEl.appendChild(row);
      }
    }
  }

  function boot() {
    ensureHeaderButton();
    if (window.__myraaMainCharacterSystem) attachPoseEnhancer(window.__myraaMainCharacterSystem);

    let syncQueued = false;
    const scheduleDomSync = () => {
      if (syncQueued) return;
      syncQueued = true;
      setTimeout(() => {
        syncQueued = false;
        ensureHeaderButton();
        ensurePrivacyToggle();
        if (window.__myraaMainCharacterSystem) attachPoseEnhancer(window.__myraaMainCharacterSystem);
      }, 60);
    };

    const observer = new MutationObserver((mutations) => {
      if (mutations.every((m) => m.target?.closest?.('#p1-camera-toggle-btn, #p1-privacy-camera-mount, #p1-privacy-camera-card, #p1-camera-hud, #p1-connections-host, #p1-setup-google-card'))) {
        return;
      }
      scheduleDomSync();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Sync initial privacy setting & resume camera only if user had explicitly left it enabled
    fetch('/api/camera/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info) return;
        if (info.userMood) state.userMood = info.userMood;
        if (info.myraaEmotion) state.myraaEmotion = info.myraaEmotion;
        if (info.enabled) {
          void startCameraCapture(false);
        } else {
          refreshButtons();
        }
      })
      .catch(() => {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
