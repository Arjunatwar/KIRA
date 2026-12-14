(() => {
  'use strict';
  const endpoint = '/api/local-models';
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  let overlay = null;
  let poll = null;
  let busy = false;
  let switchingModelId = null;

  async function request(path = '', method = 'GET', body) {
    const response = await fetch(`${endpoint}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.message || `Request failed (${response.status}).`);
    return data;
  }

  function bytes(value) {
    if (!Number(value)) return '—';
    return `${(Number(value) / 1e9).toFixed(1)} GB`;
  }

  function createOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'p1-model-overlay';
    overlay.innerHTML = `<section class="p1-model-dialog" role="dialog" aria-modal="true" aria-labelledby="p1-model-title">
      <header class="p1-model-head"><div><div class="p1-model-kicker">KIRA · LOCAL AI</div><h2 id="p1-model-title">Model library</h2><p>Download an option once. KIRA stores it locally, loads it, and switches the conversation to Local mode.</p></div><button class="p1-model-close" type="button" aria-label="Close">×</button></header>
      <div class="p1-model-notice"><span class="p1-model-pulse"></span><span>Models stay on this PC. A larger model can take longer and use more memory.</span></div>
      <div class="p1-model-list" aria-live="polite"></div>
      <div class="p1-model-error" role="status" hidden></div>
      <footer class="p1-model-foot"><span>Downloads are saved in KIRA’s own model folder.</span><button class="p1-model-refresh" type="button">Refresh</button></footer>
    </section>`;
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay || event.target.closest('.p1-model-close')) closeOverlay();
      const action = event.target.closest('[data-action]');
      if (action) void handleAction(action.dataset.action, action.dataset.model);
    });
    document.addEventListener('keydown', onKeyDown);
    overlay.querySelector('.p1-model-refresh').addEventListener('click', () => { showError(''); void refresh(); });
    document.body.appendChild(overlay);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && overlay) closeOverlay();
  }

  function closeOverlay() {
    if (!overlay) return;
    clearInterval(poll);
    poll = null;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKeyDown);
  }

  function showError(message) {
    if (!overlay) return;
    const box = overlay.querySelector('.p1-model-error');
    box.textContent = message;
    box.hidden = !message;
  }

  function render(data) {
    if (!overlay) return;
    const models = data.models || [];
    const download = data.download || {};
    const container = overlay.querySelector('.p1-model-list');
    container.innerHTML = models.map((model) => {
      const currentDownload = download.modelId === model.id;
      const downloading = currentDownload && download.status === 'downloading';
      const failed = currentDownload && ['failed', 'cancelled'].includes(download.status);
      const switching = switchingModelId === model.id;
      const progress = downloading && download.totalBytes ? Math.min(100, Math.floor(download.downloadedBytes * 100 / download.totalBytes)) : 0;
      let status = model.bundled ? 'Included' : model.installed ? `Downloaded · ${bytes(model.sizeBytes)}` : `About ${bytes(model.approximateBytes)}`;
      if (model.selected) status = 'In use';
      if (switching) status = 'Loading into KIRA…';
      const button = switching
        ? '<button class="p1-model-action" type="button" disabled>Starting…</button>'
        : model.selected
        ? '<button class="p1-model-action is-current" type="button" disabled>In use</button>'
        : model.installed
          ? `<button class="p1-model-action" type="button" data-action="select" data-model="${esc(model.id)}">Use this model</button>`
          : downloading
            ? `<button class="p1-model-action is-cancel" type="button" data-action="cancel" data-model="${esc(model.id)}">Cancel</button>`
            : `<button class="p1-model-action" type="button" data-action="download" data-model="${esc(model.id)}">${failed ? 'Retry download' : 'Download'}</button>`;
      return `<article class="p1-model-card ${model.selected ? 'is-selected' : ''}">
        <div class="p1-model-icon">${model.bundled ? 'K' : '◈'}</div>
        <div class="p1-model-copy"><div class="p1-model-name">${esc(model.name)} ${model.id === 'qwen35-4b-q3ks' ? '<span class="p1-model-recommended">RECOMMENDED</span>' : ''}</div>
        <div class="p1-model-description">${esc(model.description)}</div><div class="p1-model-meta">${esc(status)}</div>
        ${downloading ? `<div class="p1-model-progress"><span style="width:${progress}%"></span></div><div class="p1-model-progress-label">${progress}% · ${bytes(download.downloadedBytes)} of ${bytes(download.totalBytes)}</div>` : ''}
        ${failed ? `<div class="p1-model-failure">${esc(download.error || 'Download stopped.')}</div>` : ''}</div><div class="p1-model-actions">${button}</div>
      </article>`;
    }).join('');
  }

  async function refresh() {
    if (!overlay) return;
    try { render(await request()); }
    catch (error) { showError(error.message || 'Could not load the local model list.'); }
  }

  async function handleAction(action, modelId) {
    if (!overlay || busy) return;
    busy = true;
    showError('');
    try {
      if (action === 'download') {
        await request('/download', 'POST', { modelId });
        if (!poll) poll = setInterval(() => void refresh(), 1000);
      } else if (action === 'cancel') {
        await request('/download/cancel', 'POST', {});
      } else if (action === 'select') {
        switchingModelId = modelId;
        await request('/select', 'POST', { modelId });
        switchConversationToLocal();
      }
    } catch (error) { showError(error.message || 'The request could not be completed.'); }
    finally { switchingModelId = null; busy = false; await refresh(); }
  }

  function switchConversationToLocal() {
    const settingLabel = [...document.querySelectorAll('label')].find((element) => element.textContent.includes('Conversation model'));
    const select = settingLabel?.querySelector('select');
    if (!select || select.value === 'local') return;
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    if (nativeSetter) nativeSetter.call(select, 'local');
    else select.value = 'local';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function openOverlay() {
    createOverlay();
    void refresh();
    poll = setInterval(() => void refresh(), 1500);
    overlay.querySelector('.p1-model-close').focus();
  }

  function addTrigger() {
    const heading = [...document.querySelectorAll('span')].find((element) => element.textContent.trim() === 'Conversation model');
    const row = heading?.closest('label');
    const parent = row?.parentElement;
    if (!parent || parent.querySelector('.p1-model-manager-trigger')) return;
    const button = document.createElement('button');
    button.className = 'p1-model-manager-trigger';
    button.type = 'button';
    button.innerHTML = '<span>◈</span> Manage local models <span class="p1-model-chevron">↗</span>';
    button.addEventListener('click', openOverlay);
    row.insertAdjacentElement('afterend', button);
  }

  const observer = new MutationObserver(addTrigger);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  addTrigger();
  window.setTimeout(addTrigger, 500);
})();
