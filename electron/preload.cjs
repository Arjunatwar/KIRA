/* ===========================================================================
 * MYRAA — Electron preload
 * ---------------------------------------------------------------------------
 * Runs in an isolated context and exposes a minimal, explicit API surface to
 * the renderer via contextBridge. Only serializable metadata may cross this
 * boundary. Live MediaStream objects stay in the renderer and are supplied by
 * Electron's main-process display-media request handler.
 * ========================================================================= */

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Inlined from companion-render-budget.cjs to avoid Electron sandbox require issues.
const _COMPANION_PROFILES = Object.freeze({
  low:      Object.freeze({ profile: 'low',      fps: 30, maxPixelRatio: 0.72 }),
  balanced: Object.freeze({ profile: 'balanced', fps: 45, maxPixelRatio: 0.9  }),
  high:     Object.freeze({ profile: 'high',     fps: 60, maxPixelRatio: 1    }),
});
function getCompanionRenderBudget(quality, recommendedProfile) {
  quality = quality || 'auto';
  recommendedProfile = recommendedProfile || 'low';
  const selected = ['low', 'balanced', 'high'].includes(quality)
    ? quality
    : ['low', 'balanced'].includes(recommendedProfile) ? recommendedProfile : 'low';
  return Object.assign({}, _COMPANION_PROFILES[selected]);
}

/**
 * Get the list of capturable desktop sources (entire screen + individual
 * windows) from the main process. Returns an array of
 * `{ id, name, thumbnail, display_id, appIcon }` where `thumbnail` is a
 * data-URL string suitable for a preview UI.
 */
async function getDesktopCaptureSources() {
  try {
    const sources = await ipcRenderer.invoke('screen:get-sources');
    return Array.isArray(sources) ? sources : [];
  } catch (err) {
    console.error('[MYRAA preload] getDesktopCaptureSources failed:', err);
    return [];
  }
}

/* MYRAA keeps voice running while minimised to the tray (see main.cjs
 * backgroundThrottling). Chromium would then keep decoding the idle
 * character videos for a window nobody can see, so pause them while hidden
 * and resume exactly those that were playing. */
function syncBackgroundVideo() {
  const hidden = document.visibilityState === 'hidden';
  for (const video of document.querySelectorAll('video')) {
    if (hidden) {
      if (!video.paused) {
        video.dataset.myraaWasPlaying = '1';
        video.pause();
      }
    } else if (video.dataset.myraaWasPlaying) {
      delete video.dataset.myraaWasPlaying;
      video.play().catch(() => {});
    }
  }
}
document.addEventListener('visibilitychange', syncBackgroundVideo);
window.addEventListener('DOMContentLoaded', syncBackgroundVideo);

contextBridge.exposeInMainWorld('myraa', {
  isDesktop: true,
  platform: process.platform,
  version: process.versions.electron,
  /** True when the main process runs the offline Windows wake listener. */
  nativeWake: process.argv.includes('--myraa-native-wake'),
  // Serializable source metadata only; MediaStreams cannot cross this bridge.
  getDesktopCaptureSources,
  /** Detected GPU and laptop capability summary for the performance profile UI. */
  getGraphicsHardware: () => ipcRenderer.invoke('graphics:get-hardware'),
  /** Apply the selected/automatically detected budget to the separate avatar window. */
  getCompanionRenderBudget,
  /** Native file picker for character import; returns an absolute path or null. */
  pickCharacterSource: () => ipcRenderer.invoke('dialog:pick-character'),
  /** Native project picker used by the local Graphify integration. */
  pickProjectFolder: () => ipcRenderer.invoke('dialog:pick-project'),
  signInWithGoogle: () => ipcRenderer.invoke('google:unified-signin'),
  /** Main window: open the Character Studio when asked from the tray/companion. */
  onOpenStudio: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:open-studio', listener);
    return () => ipcRenderer.removeListener('app:open-studio', listener);
  },
  /** Desktop companion window bridge (only meaningful in that window). */
  companion: {
    setInteractive: (value) => ipcRenderer.send('companion:interactive', Boolean(value)),
    dragStart: () => ipcRenderer.send('companion:drag-start'),
    dragEnd: () => ipcRenderer.send('companion:drag-end'),
    poke: (kind) => ipcRenderer.send('companion:poke', kind === 'head_pat' ? 'head_pat' : 'poke'),
    seat: (offsetPx) => ipcRenderer.send('companion:seat', Number(offsetPx) || 0),
    /** Canvas row she rests on (floor or seat line) and how long to ease there. */
    contact: (y, durationMs) => ipcRenderer.send('companion:contact', Number(y) || 0, Number(durationMs) || 0),
    metrics: (metrics) => ipcRenderer.send('companion:metrics', {
      walkSpeed: Number(metrics?.walkSpeed) || 0,
      heightPx: Number(metrics?.heightPx) || 0,
      halfWidthPx: Number(metrics?.halfWidthPx) || 0,
      floorY: Number(metrics?.floorY) || 0,
      handX: Number.isFinite(Number(metrics?.handX)) ? Number(metrics.handX) : null,
      handY: Number.isFinite(Number(metrics?.handY)) ? Number(metrics.handY) : null,
      headX: Number.isFinite(Number(metrics?.headX)) ? Number(metrics.headX) : null,
    }),
    done: (act) => ipcRenderer.send('companion:done', String(act || '')),
    /** She was spoken to: come out if hiding. */
    summon: () => ipcRenderer.send('companion:summon'),
    contextMenu: () => ipcRenderer.send('companion:context-menu'),
    on: (channel, callback) => {
      const allowed = ['companion:moved', 'companion:cursor', 'companion:command', 'companion:state'];
      if (!allowed.includes(channel)) return () => undefined;
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on(channel, listener);
      return () => ipcRenderer.removeListener(channel, listener);
    },
  },
});
