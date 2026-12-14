(() => {
  'use strict';

  // Electron can re-evaluate the injected dashboard after a settings or
  // character view transition. Keep one controller, poller, and observer.
  if (window.__protocol1DashboardControllerInstalled) return;
  window.__protocol1DashboardControllerInstalled = true;

  const rootSelector = '#myraa-holographic-desktop';
  const storageKey = 'p1-dashboard-mode';
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let mode = ['quantum', 'neural', 'stealth'].includes(localStorage.getItem(storageKey)) ? localStorage.getItem(storageKey) : 'quantum';
  let lastTasks = [];
  let pollTimer = null;
  let layoutSyncQueued = false;
  let refreshInFlight = false;
  let developerInstallTimer = null;
  let viewObserver = null;
  let viewSyncTimer = null;

  const EXPERIENCE_PROFILES = [
    {
      id: 'balanced_local',
      category: 'local',
      name: 'Balanced Local',
      tag: 'Recommended',
      tagClass: 'pill-recommended',
      summary: 'Optimal blend of fast local reasoning, natural sub-30ms voice, and local vision verification.',
      brain: 'Local Qwen 3B + SmolVLM Vision',
      voice: 'Piper Amy (<30ms, Natural)',
      bg: 'Quantum Cyan',
      bgMode: 'quantum',
      settingsPatch: { conversationMode: 'local' },
      appSettingsPatch: { voice: { localEngine: 'piper', localVoiceName: 'amy', localSpeed: 1.0 } }
    },
    {
      id: 'natural_local',
      category: 'local',
      name: 'Natural Local (Offline)',
      tag: 'Studio Local',
      tagClass: 'pill-studio',
      summary: 'Expressive offline neural speech synthesis with on-device reasoning and vision perception.',
      brain: 'Local Qwen 3B + SmolVLM Vision',
      voice: 'Piper Studio Neural (<30ms, Local)',
      bg: 'Neural Emerald',
      bgMode: 'neural',
      settingsPatch: { conversationMode: 'local' },
      appSettingsPatch: { voice: { localEngine: 'piper', localVoiceName: 'amy', localSpeed: 1.0, naturalVoice: true } }
    },
    {
      id: 'stealth_local',
      category: 'local',
      name: 'Stealth Performance',
      tag: 'High Speed',
      tagClass: 'pill-speed',
      summary: 'Streamlined minimal interface, accelerated speech, ultra-light CPU & memory footprint.',
      brain: 'Local Qwen Fast + SmolVLM Vision',
      voice: 'Piper Rapid (amy 1.15x speed)',
      bg: 'Stealth Minimalist',
      bgMode: 'stealth',
      settingsPatch: { conversationMode: 'local' },
      appSettingsPatch: { voice: { localEngine: 'piper', localVoiceName: 'amy', localSpeed: 1.15 } }
    },
    {
      id: 'hybrid_gemini',
      category: 'gemini',
      name: 'Hybrid (Local + Gemini Voice)',
      tag: 'Best Voice + Local Brain',
      tagClass: 'pill-cloud',
      summary: 'Fast on-device Qwen reasoning & local privacy paired with warm, low-latency Gemini Live streaming voice.',
      brain: 'Local Qwen 3.5 + SmolVLM Vision',
      voice: 'Achernar (Gemini Live)',
      bg: 'Neural Emerald',
      bgMode: 'neural',
      settingsPatch: { conversationMode: 'hybrid' },
      appSettingsPatch: { voice: { voiceName: 'Achernar' } }
    },
    {
      id: 'gemini_live',
      category: 'gemini',
      name: 'Gemini Live Multimodal',
      tag: 'Cloud Live',
      tagClass: 'pill-cloud',
      summary: 'End-to-end Google Gemini Live bidirectional voice streaming with sub-second response & barge-in.',
      brain: 'Gemini 4 Live / 3.8 Live',
      voice: 'Achernar / Aoede (Gemini Live)',
      bg: 'Quantum Cyan',
      bgMode: 'quantum',
      settingsPatch: { conversationMode: 'gemini' },
      appSettingsPatch: { voice: { voiceName: 'Achernar' } }
    },
    {
      id: 'gemini_pro',
      category: 'gemini',
      name: 'Gemini Deep Reasoning',
      tag: 'Deep Intel',
      tagClass: 'pill-cloud',
      summary: 'High-capability Gemini voice & reasoning with expanded context window.',
      brain: 'Gemini 4 Hydrogen / 3.8 Live',
      voice: 'Laomedeia (Gemini Live)',
      bg: 'Neural Emerald',
      bgMode: 'neural',
      settingsPatch: { conversationMode: 'gemini' },
      appSettingsPatch: { voice: { voiceName: 'Laomedeia' } }
    }
  ];

  function renderProfileCard(p) {
    return '<button type="button" class="p1-profile-button" data-experience-profile="' + esc(p.id) + '">' +
      '<div class="p1-profile-topline">' +
        '<b class="p1-profile-name">' + esc(p.name) + '</b>' +
        (p.tag ? '<span class="p1-profile-pill ' + esc(p.tagClass) + '">' + esc(p.tag) + '</span>' : '') +
        '<span class="p1-profile-active-indicator" aria-hidden="true">✓ Active</span>' +
      '</div>' +
      '<p class="p1-profile-summary">' + esc(p.summary) + '</p>' +
      '<div class="p1-profile-badges">' +
        '<span class="p1-badge badge-brain">🧠 ' + esc(p.brain) + '</span>' +
        '<span class="p1-badge badge-voice">🎙️ ' + esc(p.voice) + '</span>' +
        '<span class="p1-badge badge-bg">🌌 ' + esc(p.bg) + '</span>' +
      '</div>' +
    '</button>';
  }

  function updateTopBarProfileLabel(name) {
    const label = document.querySelector('.p1-dashboard-profile .p1-active-profile-name');
    if (label) label.textContent = name;
  }

  function detectActiveProfile(settings, appSettings, currentBgMode) {
    const modeName = settings && settings.conversationMode;
    if (modeName === 'hybrid') return 'hybrid_gemini';
    if (modeName === 'gemini') {
      const voiceName = appSettings && appSettings.voice && appSettings.voice.voiceName;
      if (voiceName === 'Laomedeia') return 'gemini_pro';
      return 'gemini_live';
    }
    const localSpeed = Number((appSettings && appSettings.voice && appSettings.voice.localSpeed) || 1);
    if (currentBgMode === 'stealth' || localSpeed > 1.05) return 'stealth_local';
    if (currentBgMode === 'neural' || (appSettings && appSettings.voice && appSettings.voice.naturalVoice === true)) return 'natural_local';
    return 'balanced_local';
  }

  function switchProfileTab(tabName) {
    const panel = document.querySelector('.p1-profile-overlay');
    if (!panel) return;
    const isGemini = tabName === 'gemini';
    panel.querySelectorAll('.p1-profile-tab').forEach((tab) => {
      const active = (tab.dataset.profileTab === 'gemini') === isGemini;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    const localGroup = panel.querySelector('.p1-profile-group[data-group="local"]');
    const geminiGroup = panel.querySelector('.p1-profile-group[data-group="gemini"]');
    if (localGroup) localGroup.hidden = isGemini;
    if (geminiGroup) geminiGroup.hidden = !isGemini;
  }

  async function initActiveProfile() {
    try {
      const [settings, appSettings] = await Promise.all([
        getJson('/api/settings').catch(() => ({})),
        getJson('/api/app-settings').catch(() => ({}))
      ]);
      const activeProfileId = detectActiveProfile(settings, appSettings, mode);
      const active = EXPERIENCE_PROFILES.find((p) => p.id === activeProfileId) || EXPERIENCE_PROFILES[0];
      updateTopBarProfileLabel(active.name);
    } catch {}
  }


  async function getJson(path) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(path, { cache: 'no-store', signal: controller.signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load this information.');
      return data;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function postJson(path, body = {}) {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The action could not be completed.');
    return data;
  }

  function createInterface() {
    if (document.querySelector('.p1-dashboard-status')) return;
    const status = document.createElement('section');
    status.className = 'p1-dashboard-status';
    status.setAttribute('aria-label', 'KIRA workspace');
    status.innerHTML = '<div class="p1-dashboard-brand"><span class="p1-dashboard-mark">K</span><span><b>KIRA</b><small>DESKTOP COMPANION</small></span></div>' +
      '<button type="button" class="p1-dashboard-profile" data-open-profile aria-label="Choose performance profile" title="Choose performance profile"><span aria-hidden="true">◈</span><span class="p1-active-profile-name">Profiles</span></button>' +
      '<button type="button" class="p1-dashboard-settings" data-open-settings aria-label="Open Settings" title="Open Settings"><span aria-hidden="true">⚙</span><span>Settings</span></button>' +
      '<div class="p1-dashboard-connectivity"><i></i><span>Checking desktop agent…</span></div>';

    const panels = document.createElement('div');
    panels.className = 'p1-dashboard-panels';
    panels.innerHTML = '<section class="p1-dashboard-panel p1-dashboard-task" aria-label="Current task" aria-live="polite"><header><div><span class="p1-panel-kicker">CURRENT TASK</span><h2>Task activity</h2></div><span class="p1-task-live">IN PROGRESS</span></header><div class="p1-dashboard-task-content"></div></section>';

    const localProfilesHtml = EXPERIENCE_PROFILES.filter((p) => p.category === 'local').map(renderProfileCard).join('');
    const geminiProfilesHtml = EXPERIENCE_PROFILES.filter((p) => p.category === 'gemini').map(renderProfileCard).join('');

    const profilePanel = document.createElement('section');
    profilePanel.className = 'p1-profile-overlay';
    profilePanel.hidden = true;
    profilePanel.setAttribute('role', 'dialog');
    profilePanel.setAttribute('aria-modal', 'true');
    profilePanel.setAttribute('aria-labelledby', 'p1-profile-title');
    profilePanel.innerHTML = '<div class="p1-profile-card">' +
      '<header>' +
        '<div>' +
          '<span>EXPERIENCE & AI PROFILES</span>' +
          '<h2 id="p1-profile-title">Performance & System Profiles</h2>' +
          '<p>1-Click unified profiles uniting Brain, Voice, and Holographic Environment.</p>' +
        '</div>' +
        '<button type="button" class="p1-profile-close" data-close-profile aria-label="Close profile">×</button>' +
      '</header>' +
      '<div class="p1-profile-tabs" role="tablist" aria-label="Profile Category">' +
        '<button type="button" class="p1-profile-tab is-active" data-profile-tab="local" role="tab" aria-selected="true">' +
          '<span class="tab-icon">⚡</span>' +
          '<span>Local Mode</span>' +
          '<span class="tab-tag tag-local">100% Private</span>' +
        '</button>' +
        '<button type="button" class="p1-profile-tab" data-profile-tab="gemini" role="tab" aria-selected="false">' +
          '<span class="tab-icon">✨</span>' +
          '<span>Gemini Only Mode</span>' +
          '<span class="tab-tag tag-cloud">Cloud</span>' +
        '</button>' +
      '</div>' +
      '<div class="p1-profile-group" data-group="local">' +
        '<div class="p1-profile-banner p1-banner-local">' +
          '<i>🔒</i>' +
          '<div><b>100% On-Device Autonomy</b><small>Zero data leaves your laptop. Local Qwen 3B reasoning, SmolVLM vision, and instant sub-30ms offline voice.</small></div>' +
        '</div>' +
        '<div class="p1-profile-options">' + localProfilesHtml + '</div>' +
      '</div>' +
      '<div class="p1-profile-group" data-group="gemini" hidden>' +
        '<div class="p1-profile-banner p1-banner-cloud">' +
          '<i>☁</i>' +
          '<div><b>Gemini Only Cloud Streaming</b><small>Streams audio, screen, and prompts to Google Gemini cloud. Completely isolated from local offline mode.</small></div>' +
        '</div>' +
        '<div class="p1-profile-options">' + geminiProfilesHtml + '</div>' +
      '</div>' +
      '<div class="p1-profile-feedback" role="status"></div>' +
      '<details class="p1-profile-hardware-details">' +
        '<summary><span>Display & Hardware Performance Profile</span><small>Graphics render budget</small></summary>' +
        '<div class="p1-profile-hardware-body">' +
          '<div class="p1-profile-detection" aria-live="polite"><i></i><div><b>Checking this laptop…</b><small>Reading graphics and system capacity</small></div></div>' +
          '<div class="p1-graphics-options" role="group" aria-label="Graphics quality">' +
            '<button type="button" data-profile="auto"><span><b>Auto</b><small>Adapt to laptop</small></span></button>' +
            '<button type="button" data-profile="low"><span><b>Low load</b><small>Battery saver</small></span></button>' +
            '<button type="button" data-profile="balanced"><span><b>Balanced</b><small>Smooth visuals</small></span></button>' +
            '<button type="button" data-profile="high"><span><b>High quality</b><small>Full effects</small></span></button>' +
          '</div>' +
        '</div>' +
      '</details>' +
    '</div>';

    document.body.append(status, panels, profilePanel);
    const root = document.querySelector(rootSelector);
    if (root) { root.dataset.p1Mode = mode; root.classList.add('p1-dashboard-active'); }
    document.body.dataset.p1DashboardMode = mode;

    installRootDecorations();
    setMode(mode);
    installDeveloperMetricsObserver();
    void initActiveProfile();
    void refreshWorkspace();
    pollTimer = window.setInterval(() => { void refreshWorkspace(); }, 1800);
    viewObserver = new MutationObserver((records) => {
      const appChanged = records.some((record) => {
        const target = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
        return !target?.closest('.p1-dashboard-status,.p1-dashboard-panels,.p1-dashboard-rail,.p1-dashboard-quickbar');
      });
      if (!appChanged) return;
      window.clearTimeout(viewSyncTimer);
      viewSyncTimer = window.setTimeout(() => scheduleLayoutSync(), 120);
    });
    // Page switches can update visibility or selection attributes without
    // changing text or children, so observe those changes as well.
    viewObserver.observe(document.body, {
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'aria-hidden', 'aria-selected', 'data-state', 'data-active', 'data-view'],
      subtree: true
    });
  }

  function installRootDecorations() {
    const root = document.querySelector(rootSelector);
    if (!root) return;
    root.dataset.p1Mode = mode;
    root.classList.add('p1-dashboard-active');
    scheduleLayoutSync(root);
  }

  function scheduleLayoutSync(root = document.querySelector(rootSelector)) {
    if (layoutSyncQueued) return;
    layoutSyncQueued = true;
    requestAnimationFrame(() => {
      layoutSyncQueued = false;
      if (!root?.isConnected) return;
      const main = root.querySelector(':scope > main');
      const pageText = String(main?.innerText || main?.textContent || '');
      // Character Studio and other full-page panels are mounted outside the
      // hologram's <main>. Include visible app text, excluding our overlay.
      const appText = [...document.body.querySelectorAll('body *')]
        .filter((node) => node.children.length === 0
          && !node.closest('.p1-dashboard-status,.p1-dashboard-panels,.p1-dashboard-rail,.p1-dashboard-quickbar')
          && node.getClientRects().length > 0)
        .map((node) => node.innerText || node.textContent || '')
        .join(' ');
      // innerText follows browser visibility rules and sees content in nested
      // app views. The leaf scan above also catches briefly hidden content.
      const bodyText = String(document.body?.innerText || '');
      const visibleText = `${pageText} ${bodyText} ${appText}`;
      const studioSignals = (visibleText.match(/\blocal import\s*[·-]/gi) || []).length;
      const secondary = /\b(?:direct posing|precise tools|import local model|pose presets|reset\s*&\s*mirror|character studio)\b/i.test(visibleText)
        || studioSignals >= 2;
      document.body.classList.toggle('p1-dashboard-secondary-view', secondary);
      root.classList.toggle('p1-dashboard-secondary-view', secondary);
      const emergencyStop = [...document.querySelectorAll('button')].find((node) => {
        const label = `${node.getAttribute('aria-label') || ''} ${node.getAttribute('title') || ''} ${node.textContent || ''}`;
        return /emergency stop/i.test(label);
      });
      const nativeTaskOpen = !!emergencyStop && emergencyStop.getClientRects().length > 0 && getComputedStyle(emergencyStop).visibility !== 'hidden';
      document.body.classList.toggle('p1-native-task-visible', nativeTaskOpen);
    });
  }

  function setMode(next) {
    if (!['quantum', 'neural', 'stealth'].includes(next)) return;
    mode = next;
    localStorage.setItem(storageKey, next);
    document.body.dataset.p1DashboardMode = next;
    const root = document.querySelector(rootSelector);
    if (root) { root.dataset.p1Mode = next; root.classList.add('p1-dashboard-active'); }
    document.querySelectorAll('.p1-dashboard-modes [data-mode]').forEach((item) => {
      item.setAttribute('aria-selected', String(item.dataset.mode === next));
    });
    window.setTimeout(() => { scheduleLayoutSync(); installDeveloperMetricsObserver(); }, 250);
  }

  function setComposer(value, submit = false) {
    const input = document.querySelector(rootSelector + ' > footer input[aria-label="Message KIRA"]')
      || document.querySelector(rootSelector + ' > footer input[aria-label="Message Protocol 1"]');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
    if (submit) {
      const form = input.closest('form');
      if (form?.requestSubmit) form.requestSubmit();
      else form?.querySelector('button[type="submit"]')?.click();
    }
  }

  function whenText(value) {
    if (!value) return 'Just now';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Recent';
    const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
    if (seconds < 60) return seconds + 's ago';
    if (seconds < 3600) return Math.floor(seconds / 60) + 'm ago';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function stateLabel(task) {
    const state = String(task.state || 'unknown').toLowerCase();
    if (['running', 'working', 'planning', 'recovering', 'waiting'].includes(state)) return 'IN PROGRESS';
    if (['completed', 'done', 'succeeded'].includes(state)) return 'DONE';
    if (['failed', 'error'].includes(state)) return 'NEEDS ATTENTION';
    if (['paused'].includes(state)) return 'PAUSED';
    if (['user_takeover'].includes(state)) return 'YOU HAVE CONTROL';
    if (['awaiting_confirmation', 'waiting_for_confirmation', 'waiting_for_user_input', 'awaiting_user_input', 'question'].includes(state)) return 'WAITING FOR YOU';
    return state.replaceAll('_', ' ').toUpperCase();
  }

  async function refreshWorkspace() {
    if (refreshInFlight) return;
    refreshInFlight = true;
    try {
      const tasks = await getJson('/api/tasks?limit=12').catch(() => null);
      if (Array.isArray(tasks)) {
        lastTasks = tasks;
        const activeStates = new Set(['queued', 'running', 'working', 'planning', 'recovering', 'waiting', 'waiting_for_user_input', 'awaiting_user_input', 'paused', 'user_takeover', 'awaiting_confirmation', 'waiting_for_confirmation', 'question']);
        const currentTask = tasks
          .filter((task) => activeStates.has(String(task.state || '').toLowerCase()))
          .sort((a, b) => new Date(b.updatedAt || b.startedAt || b.createdAt || 0) - new Date(a.updatedAt || a.startedAt || a.createdAt || 0))[0];
        renderTask(currentTask || null);
      }
      const health = await getJson('/api/agent-health').catch(() => null);
      const status = document.querySelector('.p1-dashboard-connectivity');
      if (status && health) {
        const online = !!health.online;
        status.classList.toggle('is-online', online);
        status.classList.toggle('is-offline', !online);
        status.querySelector('span').textContent = online ? 'Desktop agent ready' : 'Desktop agent offline';
      }
    } finally {
      refreshInFlight = false;
    }
  }

  function renderTask(task) {
    const target = document.querySelector('.p1-dashboard-task-content');
    const live = document.querySelector('.p1-task-live');
    if (!target || !live) return;
    if (!task) {
      document.body.classList.remove('p1-current-task-visible');
      live.textContent = 'IN PROGRESS';
      target.replaceChildren();
      return;
    }
    document.body.classList.add('p1-current-task-visible');
    const status = stateLabel(task);
    live.textContent = status;
    const recentActions = (task.actions || []).slice(-4).reverse();
    const list = recentActions.length ? recentActions.map((action) => '<li class="p1-task-step ' + (action.status === 'failed' ? 'is-failed' : action.verified === true ? 'is-done' : '') + '"><span>' + (action.verified === true ? '✓' : action.status === 'failed' ? '!' : '·') + '</span><div><b>' + esc(action.summary || action.step || action.tool || 'Task step') + '</b><small>' + esc(action.status || 'reported') + (action.durationMs ? ' · ' + (action.durationMs / 1000).toFixed(1) + 's' : '') + '</small></div></li>').join('') : '<li class="p1-task-step"><span>·</span><div><b>' + esc(task.currentStatus || 'Preparing task') + '</b><small>Waiting for the next observed step</small></div></li>';
    const state = String(task.state || '').toLowerCase();
    let controls = '';
    if (state === 'queued') controls = '<button type="button" class="p1-task-control is-stop" data-task-action="stop" data-task-id="' + esc(task.id) + '">Cancel</button>';
    else if (state !== 'paused') controls = '<button type="button" class="p1-task-control" data-task-action="pause" data-task-id="' + esc(task.id) + '">Pause</button><button type="button" class="p1-task-control is-stop" data-task-action="stop" data-task-id="' + esc(task.id) + '">Stop</button>';
    else if (state === 'paused') controls = '<button type="button" class="p1-task-control" data-task-action="resume" data-task-id="' + esc(task.id) + '">Resume</button><button type="button" class="p1-task-control is-stop" data-task-action="stop" data-task-id="' + esc(task.id) + '">Stop</button>';
    target.innerHTML = '<div class="p1-task-goal"><span>' + esc(status) + ' · ' + esc(whenText(task.updatedAt || task.startedAt)) + '</span><h3>' + esc(task.goal || 'Desktop task') + '</h3><p>' + esc(task.currentStatus || task.result || task.error || 'Working through the current step…') + '</p></div><div class="p1-task-pipeline"><h4>RECENT STEPS</h4><ul>' + list + '</ul></div>' + (controls ? '<div class="p1-task-actions">' + controls + '</div>' : '');
  }

  async function handleTaskAction(action, taskId) {
    const task = lastTasks.find((item) => String(item.id) === String(taskId));
    if (!task) return;
    const buttonNode = document.querySelector('[data-task-action="' + action + '"][data-task-id="' + CSS.escape(String(taskId)) + '"]');
    if (buttonNode) buttonNode.disabled = true;
    try { await postJson('/api/tasks/' + encodeURIComponent(taskId) + '/' + action); await refreshWorkspace(); }
    catch (error) { const target = document.querySelector('.p1-dashboard-task-content'); if (target) target.insertAdjacentHTML('afterbegin', '<div class="p1-dashboard-action-error">' + esc(error.message) + '</div>'); }
    finally { if (buttonNode) buttonNode.disabled = false; }
  }

  function installDeveloperMetricsObserver() {
    const add = () => {
      const heading = [...document.querySelectorAll('h4')].find((item) => item.textContent.trim() === 'Developer')
        || [...document.querySelectorAll('h4')].find((item) => item.textContent.trim() === 'Desktop control agent');
      const section = heading?.closest('section');
      const existing = [...document.querySelectorAll('.p1-developer-metrics')];
      if (!section) {
        existing.slice(1).forEach((card) => card.remove());
        return false;
      }
      if (existing.length) {
        const card = existing.find((item) => item.parentElement === section.parentElement) || existing[0];
        existing.filter((item) => item !== card).forEach((item) => item.remove());
        card.id = 'p1-developer-metrics';
        if (card.parentElement !== section.parentElement || card.previousElementSibling !== section) {
          section.insertAdjacentElement('afterend', card);
        }
        return true;
      }
      const card = document.createElement('details');
      card.id = 'p1-developer-metrics';
      card.className = 'p1-developer-metrics';
      card.innerHTML = '<summary><span>DEVELOPER</span><b>Runtime diagnostics</b><i aria-hidden="true">⌄</i></summary><div class="p1-developer-metrics-body"><div class="p1-developer-metrics-head"><span>Current runtime</span><button type="button" data-refresh-metrics>Refresh</button></div><div class="p1-developer-metrics-grid" aria-live="polite"><span>Loading live system information…</span></div><small>Values come from the local runtime and operating system. Temperature and GPU readings are not reported when unavailable.</small></div>';
      section.insertAdjacentElement('afterend', card);
      void refreshDeveloperMetrics(card);
      return true;
    };
    if (add() || developerInstallTimer) return;
    let attempts = 0;
    developerInstallTimer = window.setInterval(() => {
      attempts += 1;
      if (add() || attempts >= 12) {
        window.clearInterval(developerInstallTimer);
        developerInstallTimer = null;
      }
    }, 350);
  }

  async function refreshDeveloperMetrics(card) {
    const grid = card?.querySelector('.p1-developer-metrics-grid');
    if (!grid) return;
    grid.textContent = 'Loading live system information…';
    const start = performance.now();
    const data = await getJson('/api/developer/metrics').catch(() => null);
    const ping = Math.round(performance.now() - start);
    if (!data) { grid.innerHTML = '<span class="p1-metric-unavailable">Runtime diagnostics are unavailable.</span>'; return; }
    const gb = (value) => (Number(value) / 1e9).toFixed(1) + ' GB';
    const minutes = Math.floor(Number(data.application?.uptimeSeconds || 0) / 60);
    const values = [
      ['System memory free', gb(data.memory?.freeBytes)],
      ['System memory total', gb(data.memory?.totalBytes)],
      ['Logical CPU cores', String(data.logicalCpuCores ?? '—')],
      ['KIRA memory', gb(data.application?.residentBytes)],
      ['Runtime uptime', minutes + ' min'],
      ['Local response time', ping + ' ms']
    ];
    grid.innerHTML = values.map(([label, value]) => '<div><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>').join('');
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest(rootSelector + ' button')) {
      window.setTimeout(() => { scheduleLayoutSync(); installDeveloperMetricsObserver(); }, 250);
    }
    const modeButton = event.target.closest('.p1-dashboard-modes [data-mode]');
    if (modeButton) { setMode(modeButton.dataset.mode); return; }
    const settingsButton = event.target.closest('[data-open-settings]');
    if (settingsButton) {
      const nativeSettings = document.querySelector(rootSelector + ' button[aria-label="KIRA Configuration"]')
        || document.querySelector(rootSelector + ' button[title="KIRA Configuration"]')
        || document.querySelector(rootSelector + ' button[aria-label="Protocol 1 Configuration"]')
        || document.querySelector(rootSelector + ' button[title="Protocol 1 Configuration"]');
      if (nativeSettings) nativeSettings.click();
      else console.warn('[KIRA] Settings control was not found in the native header.');
      return;
    }
    const profileTabButton = event.target.closest('[data-profile-tab]');
    if (profileTabButton) {
      switchProfileTab(profileTabButton.dataset.profileTab);
      return;
    }
    const profileButton = event.target.closest('[data-open-profile]');
    if (profileButton) { void openProfilePanel(); return; }
    if (event.target.closest('[data-close-profile]') || event.target.classList?.contains('p1-profile-overlay')) {
      closeProfilePanel();
      return;
    }
    const expChoice = event.target.closest('[data-experience-profile]');
    if (expChoice) { void applyExperienceProfile(expChoice.dataset.experienceProfile); return; }
    const profileChoice = event.target.closest('[data-profile]');
    if (profileChoice) { void applyPerformanceProfile(profileChoice.dataset.profile); return; }
    const actionButton = event.target.closest('[data-task-action]');
    if (actionButton) { void handleTaskAction(actionButton.dataset.taskAction, actionButton.dataset.taskId); return; }
    const refreshMetrics = event.target.closest('[data-refresh-metrics]');
    if (refreshMetrics) { void refreshDeveloperMetrics(refreshMetrics.closest('.p1-developer-metrics')); return; }
  });

  async function openProfilePanel() {
    const panel = document.querySelector('.p1-profile-overlay');
    if (!panel) return;
    panel.hidden = false;
    document.body.classList.add('p1-profile-open');
    panel.querySelector('[data-close-profile]')?.focus();
    const detection = panel.querySelector('.p1-profile-detection');
    const feedback = panel.querySelector('.p1-profile-feedback');
    try {
      const [metrics, appSettings, settings] = await Promise.all([
        getJson('/api/developer/metrics').catch(() => null),
        getJson('/api/app-settings'),
        getJson('/api/settings').catch(() => ({}))
      ]);

      let detectedGpu = '';
      try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) {
          detectedGpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
            .replace(/^ANGLE\s*\([^,]+,\s*/i, '')
            .replace(/\s*Direct3D.*$/i, '')
            .trim();
        }
      } catch {}

      const activeProfileId = detectActiveProfile(settings, appSettings, mode);
      const activeProfile = EXPERIENCE_PROFILES.find((p) => p.id === activeProfileId) || EXPERIENCE_PROFILES[0];

      switchProfileTab(activeProfile.category);

      panel.querySelectorAll('[data-experience-profile]').forEach((btn) => {
        const isCurrent = btn.dataset.experienceProfile === activeProfileId;
        btn.setAttribute('aria-pressed', String(isCurrent));
      });

      const quality = ['auto', 'low', 'balanced', 'high'].includes(appSettings?.graphics?.quality) ? appSettings.graphics.quality : 'auto';
      panel.querySelectorAll('.p1-graphics-options [data-profile]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.profile === quality));
      });

      updateTopBarProfileLabel(activeProfile.name);

      const memoryGB = metrics?.memory?.totalBytes ? Math.round(metrics.memory.totalBytes / (1024 ** 3)) : 0;
      const logicalCores = metrics?.logicalCpuCores || navigator.hardwareConcurrency || 0;
      const gpu = detectedGpu || 'Hardware WebGL Graphics';
      const recommendation = memoryGB && memoryGB <= 8 ? 'Low load recommended' : 'Balanced recommended';
      const specs = [memoryGB ? `${memoryGB} GB RAM` : '', logicalCores ? `${logicalCores} CPU threads` : ''].filter(Boolean).join(' · ');
      if (detection) {
        detection.innerHTML = '<i></i><div><b>' + esc(recommendation) + '</b><small>' + esc(gpu + (specs ? ' · ' + specs : '')) + '</small></div>';
      }
      if (feedback) {
        feedback.textContent = activeProfile.name + ' is active (' + (activeProfile.id === 'hybrid_gemini' ? 'Local Brain + Gemini Voice' : activeProfile.category === 'gemini' ? 'Gemini Cloud Mode' : '100% Local Private') + '). Click any profile to activate.';
      }
    } catch (error) {
      if (detection) detection.innerHTML = '<i></i><div><b>Automatic detection is unavailable</b><small>' + esc(error.message || 'Choose a profile manually.') + '</small></div>';
      if (feedback) feedback.textContent = 'You can select any profile above.';
    }
  }

  function closeProfilePanel() {
    const panel = document.querySelector('.p1-profile-overlay');
    if (panel) panel.hidden = true;
    document.body.classList.remove('p1-profile-open');
    document.querySelector('[data-open-profile]')?.focus();
  }

  async function applyExperienceProfile(profileId) {
    const profile = EXPERIENCE_PROFILES.find((p) => p.id === profileId);
    if (!profile) return;
    const panel = document.querySelector('.p1-profile-overlay');
    const feedback = panel?.querySelector('.p1-profile-feedback');
    const buttons = [...(panel?.querySelectorAll('[data-experience-profile]') || [])];
    buttons.forEach((btn) => { btn.disabled = true; });
    if (feedback) feedback.textContent = 'Activating ' + profile.name + ' profile…';

    try {
      await Promise.all([
        postJson('/api/settings', profile.settingsPatch),
        postJson('/api/app-settings', profile.appSettingsPatch)
      ]);
      setMode(profile.bgMode);

      buttons.forEach((btn) => {
        const isCurrent = btn.dataset.experienceProfile === profileId;
        btn.setAttribute('aria-pressed', String(isCurrent));
      });

      updateTopBarProfileLabel(profile.name);

      if (feedback) {
        feedback.textContent = '✓ ' + profile.name + ' active · Brain: ' + profile.brain + ' · Voice: ' + profile.voice + ' · Theme: ' + profile.bg;
      }
    } catch (error) {
      if (feedback) feedback.textContent = 'Could not switch profile: ' + (error.message || 'Please try again.');
    } finally {
      buttons.forEach((btn) => { btn.disabled = false; });
    }
  }

  async function applyPerformanceProfile(quality) {
    if (!['auto', 'low', 'balanced', 'high'].includes(quality)) return;
    const panel = document.querySelector('.p1-profile-overlay');
    const feedback = panel?.querySelector('.p1-profile-feedback');
    const buttons = [...(panel?.querySelectorAll('.p1-graphics-options [data-profile]') || [])];
    buttons.forEach((button) => { button.disabled = true; });
    if (feedback) feedback.textContent = 'Saving graphics profile…';
    try {
      await postJson('/api/app-settings', { graphics: { quality, autoStep: 0 } });
      buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.profile === quality)));
      if (feedback) feedback.textContent = 'Saved graphics profile (' + quality + ').';
    } catch (error) {
      if (feedback) feedback.textContent = 'Could not save graphics profile: ' + (error.message || 'Please try again.');
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !document.querySelector('.p1-profile-overlay')?.hidden) closeProfilePanel();
  });

  const mountObserver = new MutationObserver(() => {
    if (!document.querySelector(rootSelector)) return;
    mountObserver.disconnect();
    createInterface();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (document.querySelector(rootSelector)) createInterface();
      else mountObserver.observe(document.documentElement, { childList: true, subtree: true });
    }, { once: true });
  } else if (document.querySelector(rootSelector)) createInterface();
  else mountObserver.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('beforeunload', () => {
    clearInterval(pollTimer);
    clearInterval(developerInstallTimer);
    clearTimeout(viewSyncTimer);
    viewObserver?.disconnect();
    mountObserver.disconnect();
  }, { once: true });
})();
