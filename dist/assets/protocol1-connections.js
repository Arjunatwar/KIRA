(() => {
  if (window.__p1ConnectionsLoaded) return;
  window.__p1ConnectionsLoaded = true;

  const STYLE_ID = "p1-connections-style";
  const ROOT_ID = "p1-connections-host";
  const NAV_ATTR = "data-p1-tab";

  const state = {
    activeTab: null, // "connections" | "powers" | "skills" | null
    data: null,
    skills: [],
    loading: false,
    busyAction: "",
    statusMsg: "",
    statusKind: "info", // "info" | "ok" | "err"
    digestPreview: null,
    ytPreview: null,
    setupMsg: "",
    setupKind: "info",
    setupShowOauthFields: false,
    googleRequestedServices: null
  };

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .p1-conn-wrap { color: #e2e8f0; display: flex; flex-direction: column; gap: 16px; padding-bottom: 24px; }
      .p1-conn-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; border-bottom: 1px solid rgba(148,163,184,0.16); padding-bottom: 14px; }
      .p1-conn-title { font-size: 18px; font-weight: 600; color: #f8fafc; margin: 0; }
      .p1-conn-sub { font-size: 12.5px; color: #94a3b8; margin: 4px 0 0 0; line-height: 1.45; }
      .p1-conn-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; }
      .p1-conn-card { background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(148, 163, 184, 0.16); border-radius: 14px; padding: 15px; display: flex; flex-direction: column; gap: 11px; backdrop-filter: blur(12px); }
      .p1-conn-card-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .p1-conn-card-title { font-size: 14.5px; font-weight: 600; color: #f1f5f9; display: flex; align-items: center; gap: 8px; }
      .p1-badge { font-size: 11px; font-weight: 600; padding: 3px 9px; border-radius: 999px; border: 1px solid transparent; white-space: nowrap; }
      .p1-badge-ok { background: rgba(16, 185, 129, 0.14); color: #6ee7b7; border-color: rgba(16, 185, 129, 0.35); }
      .p1-badge-warn { background: rgba(245, 158, 11, 0.14); color: #fcd34d; border-color: rgba(245, 158, 11, 0.35); }
      .p1-badge-off { background: rgba(244, 63, 94, 0.12); color: #fda4af; border-color: rgba(244, 63, 94, 0.32); }
      .p1-badge-lock { background: rgba(56, 189, 248, 0.14); color: #7dd3fc; border-color: rgba(56, 189, 248, 0.35); }
      .p1-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; color: #cbd5e1; }
      .p1-field { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: #94a3b8; }
      .p1-input, .p1-select { width: 100%; box-sizing: border-box; background: rgba(2, 6, 23, 0.78); color: #f8fafc; border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 9px; padding: 7px 10px; font-size: 12.5px; outline: none; }
      .p1-input:focus, .p1-select:focus { border-color: rgba(56, 189, 248, 0.65); }
      .p1-btn-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .p1-btn { background: rgba(56, 189, 248, 0.14); color: #bae6fd; border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 9px; padding: 6px 12px; font-size: 12px; font-weight: 500; cursor: pointer; transition: background 0.15s ease; }
      .p1-btn:hover { background: rgba(56, 189, 248, 0.24); }
      .p1-btn-primary { background: rgba(99, 102, 241, 0.28); color: #e0e7ff; border-color: rgba(129, 140, 248, 0.55); }
      .p1-btn-primary:hover { background: rgba(99, 102, 241, 0.42); }
      .p1-btn-danger { background: rgba(244, 63, 94, 0.14); color: #fecdd3; border-color: rgba(244, 63, 94, 0.32); }
      .p1-chip-wrap { display: flex; flex-wrap: wrap; gap: 6px; }
      .p1-chip { font-size: 11.5px; padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(148,163,184,0.25); background: rgba(15,23,42,0.8); color: #cbd5e1; cursor: pointer; }
      .p1-chip[data-active="true"] { background: rgba(56,189,248,0.2); border-color: rgba(56,189,248,0.55); color: #e0f2fe; }
      .p1-toggle { width: 38px; height: 21px; border-radius: 999px; border: 1px solid rgba(148,163,184,0.3); background: rgba(30,41,59,0.9); position: relative; cursor: pointer; flex-shrink: 0; transition: background 0.16s ease; }
      .p1-toggle::after { content: ""; position: absolute; top: 2px; left: 2px; width: 15px; height: 15px; border-radius: 50%; background: #cbd5e1; transition: transform 0.16s ease; }
      .p1-toggle[data-on="true"] { background: rgba(16,185,129,0.55); border-color: rgba(52,211,153,0.7); }
      .p1-toggle[data-on="true"]::after { transform: translateX(17px); background: #ffffff; }
      .p1-power-list { display: flex; flex-direction: column; gap: 10px; }
      .p1-power-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(148, 163, 184, 0.16); border-radius: 12px; padding: 12px 14px; }
      .p1-power-info { flex: 1 1 250px; min-width: 210px; }
      .p1-power-name { font-size: 13.5px; font-weight: 600; color: #f1f5f9; display: flex; align-items: center; gap: 8px; }
      .p1-power-desc { font-size: 12px; color: #94a3b8; margin-top: 3px; line-height: 1.4; }
      .p1-banner { border-radius: 10px; padding: 9px 12px; font-size: 12.5px; border: 1px solid rgba(56,189,248,0.3); background: rgba(56,189,248,0.1); color: #e0f2fe; }
      .p1-banner-ok { border-color: rgba(16,185,129,0.4); background: rgba(16,185,129,0.12); color: #d1fae5; }
      .p1-banner-err { border-color: rgba(244,63,94,0.4); background: rgba(244,63,94,0.12); color: #ffe4e6; }
      .p1-preview-box { background: rgba(2,6,23,0.72); border: 1px dashed rgba(148,163,184,0.28); border-radius: 10px; padding: 9px 11px; font-size: 12px; color: #cbd5e1; white-space: pre-wrap; max-height: 150px; overflow-y: auto; }
      .p1-nav-btn-custom { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 8px 12px; border-radius: 10px; font-size: 13px; font-weight: 500; color: #cbd5e1; background: transparent; border: 1px solid transparent; cursor: pointer; transition: all 0.15s ease; }
      .p1-nav-btn-custom:hover { background: rgba(148, 163, 184, 0.1); color: #f8fafc; }
      .p1-nav-btn-custom[data-p1-active="true"] { background: rgba(56, 189, 248, 0.15); border-color: rgba(56, 189, 248, 0.38); color: #f0f9ff; }
    `;
    document.head.appendChild(style);
  }

  async function apiGet(path) {
    const res = await fetch(path);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
    return json;
  }

  async function apiPost(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
    return json;
  }

  function setStatus(msg, kind = "info") {
    state.statusMsg = msg;
    state.statusKind = kind;
    renderHost();
  }

  let loadingPromise = null;
  let oauthPollTimer = null;
  function stopOauthPoll() {
    if (oauthPollTimer) { clearInterval(oauthPollTimer); oauthPollTimer = null; }
  }
  function startOauthPoll() {
    stopOauthPoll();
    let ticks = 0;
    oauthPollTimer = setInterval(async () => {
      ticks += 1;
      if (ticks > 40) { stopOauthPoll(); return; }
      try {
        const snap = await apiGet("/api/connections");
        state.data = snap;
        if (snap?.secrets?.googleConnected && !snap?.oauthPending) {
          stopOauthPoll();
          state.setupMsg = `Signed in with Google (${snap.connections?.google?.email || "Unified Account"}). Gmail, YouTube, Studio, Calendar & Drive are ready!`;
          state.setupKind = "ok";
          state.statusMsg = state.setupMsg;
          state.statusKind = "ok";
          renderHost();
          renderSetupGoogleCard();
        }
      } catch {}
    }, 1500);
  }
  async function loadConnections(silent = false) {
    if (loadingPromise) return loadingPromise;
    if (!silent || !state.data) state.loading = true;
    loadingPromise = (async () => {
      try {
        const [connRes, skillsRes] = await Promise.all([
          apiGet("/api/connections"),
          apiGet("/api/skills").catch(() => [])
        ]);
        state.data = connRes;
        state.skills = Array.isArray(skillsRes) ? skillsRes : [];
      } catch (e) {
        if (!silent) setStatus(String(e?.message || e), "err");
      } finally {
        state.loading = false;
        loadingPromise = null;
        renderHost();
        renderSetupGoogleCard();
      }
    })();
    return loadingPromise;
  }

  async function savePatch(patch, feedback) {
    try {
      state.data = await apiPost("/api/connections", patch);
      setStatus(feedback || "Saved changes.", "ok");
    } catch (e) {
      setStatus(String(e?.message || e), "err");
    }
  }

  async function saveSecret(provider, key, value, clear = false) {
    try {
      state.data = await apiPost(`/api/connections/${encodeURIComponent(provider)}/secret`, { key, value, clear });
      setStatus(clear ? `Cleared ${key} from encrypted Windows storage.` : `Saved ${key} securely in Windows DPAPI.`, "ok");
    } catch (e) {
      setStatus(String(e?.message || e), "err");
    }
  }

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = String(v);
      else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, String(v));
    }
    for (const ch of children) {
      if (ch === undefined || ch === null || ch === false) continue;
      node.appendChild(typeof ch === "string" ? document.createTextNode(ch) : ch);
    }
    return node;
  }

  function makeToggle(on, onToggle, labelText) {
    return el("button", {
      type: "button",
      class: "p1-toggle",
      "data-on": on ? "true" : "false",
      "aria-pressed": on ? "true" : "false",
      "aria-label": labelText || "Toggle",
      onClick: () => onToggle(!on)
    });
  }

  function findContentHost(nav) {
    let cur = nav;
    for (let i = 0; i < 4 && cur; i += 1) {
      const parent = cur.parentElement;
      if (!parent) break;
      const children = [...parent.children].filter((c) => c !== cur && !c.hasAttribute("aria-hidden"));
      if (children.length) {
        const scrollable = children.find((c) => /overflow-y|scroll|auto/i.test(c.className || "") || c.scrollHeight > 120) || children[0];
        if (scrollable) return scrollable;
      }
      cur = parent;
    }
    return null;
  }

  function hideNativeChildren(contentHost, hide) {
    if (!contentHost) return;
    for (const child of [...contentHost.children]) {
      if (child.id === ROOT_ID) continue;
      if (hide) {
        if (!child.dataset.p1PrevDisplay) child.dataset.p1PrevDisplay = child.style.display || "";
        child.style.display = "none";
        child.dataset.p1Hidden = "1";
      } else if (child.dataset.p1Hidden === "1") {
        child.style.display = child.dataset.p1PrevDisplay || "";
        delete child.dataset.p1Hidden;
      }
    }
  }

  function updateNavVisuals(nav) {
    if (!nav) return;
    for (const btn of nav.querySelectorAll(`[${NAV_ATTR}]`)) {
      const tab = btn.getAttribute(NAV_ATTR);
      btn.setAttribute("data-p1-active", state.activeTab === tab ? "true" : "false");
    }
  }

  function renderConnectionsTab(wrap, cfg, secrets) {
    const sp = cfg.spotify || {};
    const gg = cfg.google || {};
    const wa = cfg.whatsapp || {};
    const yt = cfg.youtube || {};
    const sh = cfg.shopping || {};

    wrap.appendChild(el("div", { class: "p1-conn-head" },
      el("div", {},
        el("h3", { class: "p1-conn-title", text: "App Connections" }),
        el("p", { class: "p1-conn-sub", text: "One unified Google sign-in covers Gmail, Notifications, YouTube, Studio, Calendar & Drive; configure Spotify, WhatsApp (PC Permission), and Shopping too." })
      ),
      el("div", { class: "p1-btn-row" },
        el("button", { type: "button", class: "p1-btn", onClick: async () => {
          try {
            await apiPost("/api/onboarding/reopen", {});
            window.location.reload();
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Open Setup Wizard"),
        el("button", { type: "button", class: "p1-btn", onClick: () => loadConnections(false) }, "Refresh Status")
      )
    ));

    if (state.statusMsg) {
      const cls = state.statusKind === "ok" ? "p1-banner p1-banner-ok" : state.statusKind === "err" ? "p1-banner p1-banner-err" : "p1-banner";
      wrap.appendChild(el("div", { class: cls, text: state.statusMsg }));
    }

    const grid = el("div", { class: "p1-conn-grid" });

    // 1. Spotify Card (Least-Privilege OAuth PKCE — never ask for passwords or raw tokens)
    const spClientInput = el("input", { class: "p1-input", type: "text", value: sp.clientId || "", placeholder: "Optional Spotify App Client ID (for Web API PKCE)" });
    const spConnected = Boolean(secrets.spotifyConnected || secrets.spotifyAccessToken);
    grid.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-top" },
        el("div", { class: "p1-conn-card-title", text: "Spotify Music" }),
        el("span", {
          class: `p1-badge ${!sp.enabled ? "p1-badge-off" : spConnected ? "p1-badge-ok" : "p1-badge-warn"}`,
          text: !sp.enabled ? "Disabled" : spConnected ? "OAuth PKCE Connected" : "Desktop Fast Ready"
        })
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Enable fast Spotify playback & URI search" }),
        makeToggle(sp.enabled !== false, (v) => savePatch({ connections: { spotify: { enabled: v } } }, `Spotify connection ${v ? "enabled" : "disabled"}.`), "Enable Spotify")
      ),
      el("label", { class: "p1-field" }, "Connection Mode",
        (() => {
          const sel = el("select", { class: "p1-select", onChange: (e) => savePatch({ connections: { spotify: { mode: e.target.value } } }, "Updated Spotify mode.") },
            el("option", { value: "desktop_fast", text: "Desktop App + Instant URI Search (No Sign-In Needed)" }),
            el("option", { value: "web_api", text: "Spotify Web API (OAuth PKCE) + Desktop Fallback" })
          );
          sel.value = sp.mode || "desktop_fast";
          return sel;
        })()
      ),
      el("div", { class: "p1-power-desc", text: "Scopes requested for OAuth PKCE: playback state & control only. KIRA never asks for passwords or pasted tokens." }),
      el("label", { class: "p1-field" }, "Spotify OAuth Client ID (Optional for Web API)", spClientInput),
      el("div", { class: "p1-btn-row" },
        el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: async () => {
          try {
            const r = await apiPost("/api/connections/spotify/oauth/start", { clientId: spClientInput.value.trim() });
            setStatus(`Opened Spotify OAuth PKCE consent (callback ${r.redirectUri}; scopes: ${(r.requestedScopes || []).join(", ")}).`, "ok");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, spConnected ? "Reconnect Spotify OAuth" : "Connect Spotify (OAuth PKCE)"),
        el("button", { type: "button", class: "p1-btn", onClick: () => savePatch({ connections: { spotify: { clientId: spClientInput.value.trim() } } }, "Saved Spotify OAuth Client ID.") }, "Save Client ID"),
        spConnected ? el("button", { type: "button", class: "p1-btn p1-btn-danger", onClick: async () => {
          try {
            state.data = await apiPost("/api/connections/spotify/disconnect", {});
            setStatus("Disconnected Spotify OAuth tokens.", "ok");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Disconnect") : null,
        el("button", { type: "button", class: "p1-btn", onClick: async () => {
          try {
            const r = await apiPost("/api/connections/spotify/test", {});
            setStatus(r.ok ? `Spotify ready (${r.api?.ok ? "Web API active" : "Desktop app detected"}).` : "Spotify app/OAuth not detected yet.", r.ok ? "ok" : "err");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Test Spotify")
      )
    ));

    // 2. Google Account (Least-Privilege OAuth Scopes per Selected Tool)
    const GOOGLE_TOOL_CHOICES = [
      { id: "gmail_read", label: "Gmail Read", scope: "gmail.readonly" },
      { id: "gmail_send", label: "Gmail Send", scope: "gmail.send" },
      { id: "youtube_read", label: "YouTube Read", scope: "youtube.readonly" },
      { id: "youtube_manage", label: "YouTube Manage", scope: "youtube.force-ssl" },
      { id: "calendar_read", label: "Calendar Read", scope: "calendar.readonly" },
      { id: "drive_read", label: "Drive Read", scope: "drive.readonly" }
    ];
    const selectedGoogleServices = Array.isArray(state.googleRequestedServices)
      ? state.googleRequestedServices
      : Array.isArray(gg.requestedServices) && gg.requestedServices.length
        ? gg.requestedServices
        : ["gmail_read", "youtube_read"];
    const ggEmailInput = el("input", { class: "p1-input", type: "email", value: gg.email || "", placeholder: "Auto-fetched after Google OAuth sign-in" });
    const ggClientInput = el("input", { class: "p1-input", type: "text", value: gg.clientId || "", placeholder: "Google OAuth Desktop Client ID (PKCE)" });
    const ggSecretInput = el("input", { class: "p1-input", type: "password", placeholder: secrets.googleClientSecret ? "Client Secret saved in DPAPI" : "Optional Web Client Secret (not needed for Desktop PKCE)" });
    const isUnifiedReady = Boolean(secrets.googleConnected || gg.unifiedSignIn);
    const ytSnap = cfg.youtube || {};
    const grantedList = Array.isArray(gg.grantedServices) ? gg.grantedServices : [];
    const autoSummaryParts = [
      gg.displayName ? `Name: ${gg.displayName}` : "",
      gg.email ? `Email: ${gg.email}` : "",
      grantedList.length ? `Granted tools: ${grantedList.join(", ")}` : "",
      ytSnap.channelHandle || ytSnap.channelTitle ? `YouTube: ${[ytSnap.channelTitle, ytSnap.channelHandle].filter(Boolean).join(" ")}` : "",
      ytSnap.subscriberCount ? `Subscribers: ${ytSnap.subscriberCount}` : "",
      typeof gg.gmailUnreadCount === "number" ? `Gmail Unread: ${gg.gmailUnreadCount}` : ""
    ].filter(Boolean);

    const scopeChips = el("div", { class: "p1-chip-wrap" },
      ...GOOGLE_TOOL_CHOICES.map((tool) => {
        const active = selectedGoogleServices.includes(tool.id);
        return el("button", {
          type: "button",
          class: "p1-chip",
          "data-active": active ? "true" : "false",
          title: `OAuth scope: ${tool.scope}`,
          text: tool.label,
          onClick: () => {
            const cur = new Set(selectedGoogleServices);
            if (cur.has(tool.id)) cur.delete(tool.id);
            else cur.add(tool.id);
            state.googleRequestedServices = [...cur];
            renderHost();
          }
        });
      })
    );

    grid.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-top" },
        el("div", { class: "p1-conn-card-title", text: "Google Connectors (Gmail & YouTube)" }),
        el("span", {
          class: `p1-badge ${!gg.enabled ? "p1-badge-off" : secrets.googleConnected ? "p1-badge-ok" : isUnifiedReady ? "p1-badge-lock" : "p1-badge-warn"}`,
          text: !gg.enabled ? "Disabled" : secrets.googleConnected ? (gg.email || "OAuth Connected") : gg.unifiedSignIn ? (gg.email || "Browser Linked") : "Not Signed In"
        })
      ),
      el("div", { class: "p1-power-desc", text: "Select only the tools KIRA needs. Google OAuth PKCE requests least-privilege scopes for your checked tools — never your password or raw tokens." }),
      el("div", { class: "p1-field" }, "Requested Tool Permissions (Least-Privilege Scopes)", scopeChips),
      el("div", { class: "p1-power-desc", text: `OAuth scopes: profile + ${selectedGoogleServices.map((id) => GOOGLE_TOOL_CHOICES.find((t) => t.id === id)?.scope || id).join(", ") || "none (sign-in identity only)"}` }),
      autoSummaryParts.length
        ? el("div", { class: "p1-preview-box", text: autoSummaryParts.join("\n") })
        : null,
      el("div", { class: "p1-row" },
        el("span", { text: "Enable Google & YouTube tools" }),
        makeToggle(gg.enabled !== false, (v) => savePatch({ connections: { google: { enabled: v }, youtube: { enabled: v } } }, `Google services ${v ? "enabled" : "disabled"}.`), "Enable Google")
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Read Windows Action Center notifications" }),
        makeToggle(gg.notificationsEnabled !== false, (v) => savePatch({ connections: { google: { notificationsEnabled: v } } }, "Updated notification reading setting."), "Enable Notifications")
      ),
      el("label", { class: "p1-field" }, "Google OAuth Desktop Client ID (PKCE)", ggClientInput),
      el("div", { class: "p1-btn-row" },
        el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: async () => {
          try {
            const clientIdVal = ggClientInput.value.trim();
            if (clientIdVal) {
              const r = await apiPost("/api/connections/google/oauth/start", {
                clientId: clientIdVal,
                clientSecret: ggSecretInput.value.trim(),
                services: selectedGoogleServices
              });
              startOauthPoll();
              setStatus(`Opened Google OAuth consent (${r.redirectUri}; scopes: ${(r.requestedServices || []).join(", ") || "profile"}).`, "ok");
              return;
            }
            if (window.myraa?.signInWithGoogle) {
              setStatus("Opening Sign in with Google window...", "info");
              const res = await window.myraa.signInWithGoogle();
              if (res?.ok) {
                await loadConnections(true);
                setStatus(`Signed in as ${res.details?.displayName || res.details?.email || "Google User"}.`, "ok");
              } else {
                setStatus(res?.error || "Google sign-in was cancelled.", res?.cancelled ? "info" : "err");
              }
              return;
            }
            setStatus("Enter your Google OAuth Desktop Client ID above to connect selected Gmail/YouTube scopes via PKCE.", "err");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, secrets.googleConnected ? "Update Scopes / Re-auth" : "Connect with Google OAuth"),
        secrets.googleConnected ? el("button", { type: "button", class: "p1-btn p1-btn-danger", onClick: async () => {
          try {
            state.data = await apiPost("/api/connections/google/disconnect", {});
            setStatus("Disconnected Google OAuth tokens.", "ok");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Disconnect") : null,
        el("button", { type: "button", class: "p1-btn", onClick: async () => {
          try {
            state.digestPreview = await apiGet("/api/notifications/digest");
            setStatus("Fetched notifications & unread Gmail summary.", "ok");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Check Alerts"),
        el("button", { type: "button", class: "p1-btn", onClick: () => {
          state.setupShowOauthFields = !state.setupShowOauthFields;
          renderHost();
        } }, state.setupShowOauthFields ? "Hide Advanced" : "Advanced")
      ),
      state.setupShowOauthFields ? el("div", { style: "display:flex; flex-direction:column; gap:7px; padding-top:4px;" },
        el("label", { class: "p1-field" }, "Access Mode",
          (() => {
            const sel = el("select", { class: "p1-select", onChange: (e) => savePatch({ connections: { google: { accessMode: e.target.value } } }, "Updated Google access mode.") },
              el("option", { value: "oauth_or_browser", text: "Google OAuth PKCE (Recommended)" }),
              el("option", { value: "oauth_only", text: "Google OAuth API Only" }),
              el("option", { value: "browser_pc_permission", text: "Browser Session + Windows Alerts (No API Tokens)" })
            );
            sel.value = gg.accessMode || "oauth_or_browser";
            return sel;
          })()
        ),
        el("label", { class: "p1-field" }, "Account Email Display", ggEmailInput),
        el("label", { class: "p1-field" }, "Optional Client Secret (DPAPI, leave empty for Desktop PKCE)", ggSecretInput),
        el("div", { class: "p1-btn-row" },
          el("button", { type: "button", class: "p1-btn", onClick: async () => {
            await savePatch({ connections: { google: { email: ggEmailInput.value.trim(), clientId: ggClientInput.value.trim(), requestedServices: selectedGoogleServices } } }, "Saved Google connector settings.");
            if (ggSecretInput.value.trim()) await saveSecret("google", "google_client_secret", ggSecretInput.value.trim());
          } }, "Save Settings")
        )
      ) : null,
      state.digestPreview ? el("div", { class: "p1-preview-box", text: `Windows Alerts: ${(state.digestPreview.windowsNotifications || []).length} | Unread Gmail: ${(state.digestPreview.gmailUnread || []).length}${state.digestPreview.gmailError ? ` (${state.digestPreview.gmailError})` : ""}` }) : null
    ));

    // 3. WhatsApp Card
    grid.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-top" },
        el("div", { class: "p1-conn-card-title", text: "WhatsApp (PC Permission)" }),
        el("span", {
          class: `p1-badge ${!wa.enabled ? "p1-badge-off" : "p1-badge-ok"}`,
          text: !wa.enabled ? "Disabled" : wa.mode === "web_pc_permission" ? "Web PC Mode" : "Desktop PC Mode"
        })
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Enable WhatsApp chat automation via PC permission" }),
        makeToggle(wa.enabled !== false, (v) => savePatch({ connections: { whatsapp: { enabled: v } } }, `WhatsApp connection ${v ? "enabled" : "disabled"}.`), "Enable WhatsApp")
      ),
      el("label", { class: "p1-field" }, "WhatsApp Mode",
        (() => {
          const sel = el("select", { class: "p1-select", onChange: (e) => savePatch({ connections: { whatsapp: { mode: e.target.value } } }, "Updated WhatsApp mode.") },
            el("option", { value: "desktop_pc_permission", text: "WhatsApp Desktop App via PC Permission" }),
            el("option", { value: "web_pc_permission", text: "WhatsApp Web via Browser PC Permission" })
          );
          sel.value = wa.mode || "desktop_pc_permission";
          return sel;
        })()
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Allow desktop keyboard/UIA compose control" }),
        makeToggle(wa.allowPcInput !== false, (v) => savePatch({ connections: { whatsapp: { allowPcInput: v } } }, "Updated WhatsApp PC input permission."), "Allow WhatsApp PC Input")
      )
    ));

    // 4. YouTube & YouTube Studio Card
    const ytHandleInput = el("input", { class: "p1-input", type: "text", value: yt.channelHandle || "", placeholder: "@YourChannelHandle" });
    grid.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-top" },
        el("div", { class: "p1-conn-card-title", text: "YouTube & YouTube Studio" }),
        el("span", {
          class: `p1-badge ${!yt.enabled ? "p1-badge-off" : secrets.googleConnected ? "p1-badge-ok" : "p1-badge-warn"}`,
          text: !yt.enabled ? "Disabled" : secrets.googleConnected ? "API + Studio Coach" : "Studio Web + Coach"
        })
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Enable YouTube Studio insights & live stream setup" }),
        makeToggle(yt.enabled !== false, (v) => savePatch({ connections: { youtube: { enabled: v } } }, `YouTube & Studio ${v ? "enabled" : "disabled"}.`), "Enable YouTube")
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Proactive video & reach growth coaching" }),
        makeToggle(yt.studioCoachEnabled !== false, (v) => savePatch({ connections: { youtube: { studioCoachEnabled: v } } }, "Updated Studio coach toggle."), "Studio Coach")
      ),
      el("label", { class: "p1-field" }, "Channel Handle / Name", ytHandleInput),
      el("label", { class: "p1-field" }, "Default Stream Privacy",
        (() => {
          const sel = el("select", { class: "p1-select", onChange: (e) => savePatch({ connections: { youtube: { defaultPrivacy: e.target.value } } }, "Updated default stream privacy.") },
            el("option", { value: "unlisted", text: "Unlisted (Recommended)" }),
            el("option", { value: "public", text: "Public" }),
            el("option", { value: "private", text: "Private" })
          );
          sel.value = yt.defaultPrivacy || "unlisted";
          return sel;
        })()
      ),
      el("div", { class: "p1-btn-row" },
        el("button", { type: "button", class: "p1-btn", onClick: () => savePatch({ connections: { youtube: { channelHandle: ytHandleInput.value.trim() } } }, "Saved YouTube channel settings.") }, "Save Channel"),
        el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: async () => {
          try {
            state.ytPreview = await apiPost("/api/connections/youtube/insights", {});
            setStatus(state.ytPreview.ok ? `Loaded YouTube Studio stats for ${state.ytPreview.channelTitle}.` : "OAuth not linked yet — ask KIRA to check Studio Web directly in chat/voice.", state.ytPreview.ok ? "ok" : "info");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Fetch Studio Stats")
      ),
      state.ytPreview?.ok ? el("div", { class: "p1-preview-box", text: `${state.ytPreview.channelTitle}: ${state.ytPreview.subscriberCount} subs · ${state.ytPreview.totalViews} views\nTop Tip: ${(state.ytPreview.suggestions || [])[0] || ""}` }) : null
    ));

    // 5. Online Shopping Card (Amazon, Flipkart & Other Stores)
    const ALL_STORES = ["amazon", "flipkart", "myntra", "meesho", "blinkit", "croma"];
    const addrInput = el("input", { class: "p1-input", type: "text", value: sh.savedAddressLabel || "", placeholder: "Optional display label e.g. Home - Jaipur (verified before order)" });
    const payInput = el("input", { class: "p1-input", type: "text", value: sh.savedPaymentLabel || "ask", placeholder: "ask / Cash on Delivery / UPI (verified at checkout)" });
    const storeChips = el("div", { class: "p1-chip-wrap" },
      ...ALL_STORES.map((storeKey) => {
        const active = Array.isArray(sh.stores) && sh.stores.includes(storeKey);
        return el("button", {
          type: "button",
          class: "p1-chip",
          "data-active": active ? "true" : "false",
          text: storeKey.charAt(0).toUpperCase() + storeKey.slice(1),
          onClick: () => {
            const cur = new Set(Array.isArray(sh.stores) ? sh.stores : ["amazon", "flipkart"]);
            if (cur.has(storeKey)) { if (cur.size > 1) cur.delete(storeKey); } else cur.add(storeKey);
            savePatch({ connections: { shopping: { stores: [...cur] } } }, "Updated enabled shopping stores.");
          }
        });
      })
    );
    grid.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-top" },
        el("div", { class: "p1-conn-card-title", text: "Shopping (Amazon, Flipkart & More)" }),
        el("span", { class: `p1-badge ${!sh.enabled ? "p1-badge-off" : "p1-badge-ok"}`, text: !sh.enabled ? "Disabled" : `Preferred: ${sh.preferredStore || "ask"}` })
      ),
      el("div", { class: "p1-row" },
        el("span", { text: "Enable Add-to-Cart & Confirmed Checkout" }),
        makeToggle(sh.enabled !== false, (v) => savePatch({ connections: { shopping: { enabled: v } } }, `Shopping connection ${v ? "enabled" : "disabled"}.`), "Enable Shopping")
      ),
      el("label", { class: "p1-field" }, "Default Store",
        (() => {
          const sel = el("select", { class: "p1-select", onChange: (e) => savePatch({ connections: { shopping: { preferredStore: e.target.value } } }, "Updated preferred store.") },
            el("option", { value: "ask", text: "Ask Which Store Each Time" }),
            el("option", { value: "amazon", text: "Amazon India (amazon.in)" }),
            el("option", { value: "flipkart", text: "Flipkart (flipkart.com)" }),
            el("option", { value: "myntra", text: "Myntra" }),
            el("option", { value: "meesho", text: "Meesho" }),
            el("option", { value: "blinkit", text: "Blinkit" }),
            el("option", { value: "croma", text: "Croma" })
          );
          sel.value = sh.preferredStore || "ask";
          return sel;
        })()
      ),
      el("div", { class: "p1-field" }, "Connected Stores", storeChips),
      el("label", { class: "p1-field" }, "Saved Delivery Address Hint (Never stores PIN/OTP)", addrInput),
      el("label", { class: "p1-field" }, "Preferred Payment Label", payInput),
      el("div", { class: "p1-btn-row" },
        el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: () => savePatch({ connections: { shopping: { savedAddressLabel: addrInput.value.trim(), savedPaymentLabel: payInput.value.trim() || "ask" } } }, "Saved shopping address & payment preferences.") }, "Save Shopping Info")
      )
    ));

    wrap.appendChild(grid);
  }

  function renderPowersTab(wrap, powers) {
    wrap.appendChild(el("div", { class: "p1-conn-head" },
      el("div", {},
        el("h3", { class: "p1-conn-title", text: "Controlling Powers" }),
        el("p", { class: "p1-conn-sub", text: "Decide what KIRA can run immediately, what must preview & ask Yes/No first, and what is blocked." })
      ),
      el("button", { type: "button", class: "p1-btn", onClick: () => loadConnections(false) }, "Refresh Powers")
    ));

    if (state.statusMsg) {
      const cls = state.statusKind === "ok" ? "p1-banner p1-banner-ok" : state.statusKind === "err" ? "p1-banner p1-banner-err" : "p1-banner";
      wrap.appendChild(el("div", { class: cls, text: state.statusMsg }));
    }

    const ITEMS = [
      { key: "spotifyPlayback", name: "Spotify Music Control", desc: "Play songs, skip tracks, pause, or inspect now playing on Spotify.", options: [["allow", "Allow Immediately"], ["ask", "Ask Yes / No"], ["block", "Block"]] },
      { key: "emailReadAndNotify", name: "Read Gmail & Unread Alerts", desc: "Inspect unread inbox summaries via OAuth or Gmail Web.", options: [["allow", "Allow"], ["ask", "Ask Yes / No"], ["block", "Block"]] },
      { key: "emailSend", name: "Send Emails (Gmail Preview Gate)", desc: "Mandatory full preview showing To, Subject, and Message before Yes / No confirmation.", locked: true, options: [["ask", "Always Preview + Ask Yes / No (Locked)"], ["block", "Block Sending Emails"]] },
      { key: "notificationsAccess", name: "Windows Notification Control", desc: "Read and dismiss Windows Action Center alerts using agent-desktop.", options: [["allow", "Allow"], ["ask", "Ask Yes / No"], ["block", "Block"]] },
      { key: "whatsappMessaging", name: "WhatsApp Messaging (PC Permission)", desc: "Synced directly with KIRA's message confirmation policy.", options: [["always_confirm", "Always Confirm Yes / No"], ["confirm_new", "Confirm New Recipients"], ["trusted_without_confirmation", "Allow Trusted Contacts"], ["blocked", "Block WhatsApp Sending"]] },
      { key: "youtubeStudioInsights", name: "YouTube Studio Insights & Reach Coach", desc: "Read channel/video analytics and recommend reach growth improvements.", options: [["allow", "Allow"], ["ask", "Ask Yes / No"], ["block", "Block"]] },
      { key: "youtubeStreamSetup", name: "YouTube Live Stream Setup", desc: "Ask stream details, thumbnail (local or AI web fetch), location, and confirm before setup.", options: [["ask", "Ask Details + Confirm Yes / No"], ["allow", "Allow Staging Quickly"], ["block", "Block Stream Setup"]] },
      { key: "shoppingAddToCart", name: "Shopping — Add to Cart", desc: "Search Amazon, Flipkart, and other stores and add products to cart.", options: [["allow", "Allow"], ["ask", "Ask Yes / No"], ["block", "Block"]] },
      { key: "shoppingPlaceOrder", name: "Shopping — Place Order & Checkout", desc: "Strictly locked to require Item, Quantity, Total Price, Delivery Address & Payment Method Yes / No confirmation first.", locked: true, options: [["ask", "Always Confirm All Details (Yes / No Locked)"], ["block", "Block Ordering"]] },
      { key: "selfSkillForge", name: "Self-Skill Creation & Execution", desc: "When KIRA doesn't know how to do something, allow her to create, implement, validate, and run new reusable skills.", options: [["allow", "Auto-Create, Implement & Use Safe Skills"], ["ask", "Ask Yes / No Before Creating New Skills"], ["block", "Block Self-Skill Creation"]] }
    ];

    const list = el("div", { class: "p1-power-list" });
    for (const item of ITEMS) {
      const sel = el("select", {
        class: "p1-select",
        style: "width: 240px; flex-shrink: 0;",
        onChange: (e) => savePatch({ controllingPowers: { [item.key]: e.target.value } }, `Updated "${item.name}" controlling power.`)
      }, ...item.options.map(([val, label]) => el("option", { value: val, text: label })));
      sel.value = powers[item.key] || item.options[0][0];

      list.appendChild(el("div", { class: "p1-power-row" },
        el("div", { class: "p1-power-info" },
          el("div", { class: "p1-power-name" },
            el("span", { text: item.name }),
            item.locked ? el("span", { class: "p1-badge p1-badge-lock", text: "Safety Gate Locked" }) : null
          ),
          el("div", { class: "p1-power-desc", text: item.desc })
        ),
        sel
      ));
    }
    wrap.appendChild(list);
  }

  function renderSkillsTab(wrap) {
    wrap.appendChild(el("div", { class: "p1-conn-head" },
      el("div", {},
        el("h3", { class: "p1-conn-title", text: "Self-Forged & Learned Skills" }),
        el("p", { class: "p1-conn-sub", text: "Local-first runtime skill authoring (Gemini is the only permitted cloud AI). Scripts pass static safety & syntax checks, run inside a restricted sandbox, and support one-click rollback." })
      ),
      el("button", { type: "button", class: "p1-btn", onClick: () => loadConnections(false) }, "Refresh Skills")
    ));

    if (state.statusMsg) {
      const cls = state.statusKind === "ok" ? "p1-banner p1-banner-ok" : state.statusKind === "err" ? "p1-banner p1-banner-err" : "p1-banner";
      wrap.appendChild(el("div", { class: cls, text: state.statusMsg }));
    }

    const goalInput = el("input", { class: "p1-input", type: "text", placeholder: "Describe a skill to create & implement (e.g. 'Check top 5 largest files in Downloads')" });
    wrap.appendChild(el("div", { class: "p1-conn-card" },
      el("div", { class: "p1-conn-card-title", text: "Forge & Implement New Skill" }),
      el("div", { class: "p1-btn-row" },
        el("div", { style: "flex:1 1 260px;" }, goalInput),
        el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: async () => {
          const g = goalInput.value.trim();
          if (!g) { setStatus("Enter what capability/skill KIRA should create first.", "err"); return; }
          try {
            setStatus(`Forging & implementing skill for "${g}"…`, "info");
            const r = await apiPost("/api/skills/forge", { goal: g, execute: true });
            await loadConnections(true);
            setStatus(`Skill "${r.skill?.name}" created & executed (${r.execution?.ok ? "Success" : "Failed"}).`, r.execution?.ok ? "ok" : "err");
          } catch (e) { setStatus(String(e?.message || e), "err"); }
        } }, "Create, Implement & Run")
      )
    ));

    const skills = Array.isArray(state.skills) ? state.skills : [];
    if (!skills.length) {
      wrap.appendChild(el("div", { class: "p1-preview-box", text: "No custom or learned skills stored yet. Ask MYRAA to 'learn how to ...' or give her any novel task and she will forge and save a skill here." }));
      return;
    }

    const list = el("div", { class: "p1-power-list" });
    for (const sk of skills) {
      const rate = sk.uses ? `${Math.round((sk.successRate || 0) * 100)}% (${sk.uses} runs)` : "New";
      const revCount = Array.isArray(sk.history) ? sk.history.length : 0;
      const providerText = sk.llmProvider === "gemini" ? "Gemini" : sk.llmProvider === "local" ? "Local AI" : "Local Rule";
      list.appendChild(el("div", { class: "p1-conn-card" },
        el("div", { class: "p1-conn-card-top" },
          el("div", { class: "p1-conn-card-title", text: `${sk.name.replace(/_/g, " ")} (v${sk.version || 1})` }),
          el("div", { class: "p1-btn-row" },
            el("span", { class: "p1-badge p1-badge-lock", text: `${sk.kind === "script" ? `Sandbox ${sk.scriptLang || "ps1"}` : "Restricted Steps"} · ${providerText}` }),
            el("span", { class: `p1-badge ${sk.enabled !== false ? "p1-badge-ok" : "p1-badge-off"}`, text: `${sk.origin || "learned"} · ${rate}` })
          )
        ),
        el("div", { class: "p1-power-desc", text: sk.description }),
        sk.triggers?.length ? el("div", { class: "p1-power-desc", text: `Triggers: ${sk.triggers.slice(0, 4).join(" · ")}` }) : null,
        el("div", { class: "p1-btn-row" },
          el("button", { type: "button", class: "p1-btn p1-btn-primary", onClick: async () => {
            try {
              const r = await apiPost(`/api/skills/${encodeURIComponent(sk.id)}/run`, { goal: sk.description });
              await loadConnections(true);
              setStatus(r.ok ? `Ran "${sk.name}": ${String(r.execution?.output || "Done").slice(0, 180)}` : `Skill "${sk.name}" error: ${r.execution?.stderr || r.execution?.error || "Failed"}`, r.ok ? "ok" : "err");
            } catch (e) { setStatus(String(e?.message || e), "err"); }
          } }, "Run Skill"),
          revCount > 0 ? el("button", { type: "button", class: "p1-btn", onClick: async () => {
            try {
              const r = await apiPost(`/api/skills/${encodeURIComponent(sk.id)}/rollback`, {});
              await loadConnections(true);
              setStatus(`Rolled back "${sk.name}" to v${r.skill?.version || 1}.`, "ok");
            } catch (e) { setStatus(String(e?.message || e), "err"); }
          } }, `Rollback (${revCount})`) : null,
          el("button", { type: "button", class: "p1-btn", onClick: async () => {
            try {
              await fetch(`/api/skills/${encodeURIComponent(sk.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: sk.enabled === false }) });
              await loadConnections(true);
              setStatus(`${sk.enabled === false ? "Enabled" : "Disabled"} skill "${sk.name}".`, "ok");
            } catch (e) { setStatus(String(e?.message || e), "err"); }
          } }, sk.enabled === false ? "Enable" : "Disable"),
          el("button", { type: "button", class: "p1-btn p1-btn-danger", onClick: async () => {
            try {
              await fetch(`/api/skills/${encodeURIComponent(sk.id)}`, { method: "DELETE" });
              await loadConnections(true);
              setStatus(`Deleted skill "${sk.name}".`, "ok");
            } catch (e) { setStatus(String(e?.message || e), "err"); }
          } }, "Delete")
        )
      ));
    }
    wrap.appendChild(list);
  }

  function renderSetupGoogleCard() {
    const dialog = document.querySelector('[role="dialog"][aria-labelledby="onboarding-title"]');
    if (!dialog) return;
    const modalBox = dialog.firstElementChild;
    if (!modalBox || !modalBox.lastElementChild) return;

    if (!state.data && !state.loading) {
      loadConnections(true);
    }
    const cfg = state.data?.connections?.google || {};
    const ytCfg = state.data?.connections?.youtube || {};
    const secrets = state.data?.secrets || {};
    const isConnected = Boolean(secrets.googleConnected || cfg.unifiedSignIn);
    const detailsText = [
      cfg.displayName ? `Name: ${cfg.displayName}` : "",
      cfg.email ? `Email: ${cfg.email}` : "",
      ytCfg.channelHandle || ytCfg.channelTitle ? `YouTube: ${[ytCfg.channelTitle, ytCfg.channelHandle].filter(Boolean).join(" ")}` : "",
      typeof cfg.gmailUnreadCount === "number" ? `Gmail Unread: ${cfg.gmailUnreadCount}` : ""
    ].filter(Boolean).join(" · ");

    const setupServices = Array.isArray(state.googleRequestedServices)
      ? state.googleRequestedServices
      : Array.isArray(cfg.requestedServices) && cfg.requestedServices.length
        ? cfg.requestedServices
        : ["gmail_read", "youtube_read"];
    const setupClientInput = el("input", { class: "p1-input", type: "text", value: cfg.clientId || "", placeholder: "Google OAuth Desktop Client ID (PKCE)" });

    const renderKey = `${isConnected}|${cfg.displayName || ""}|${cfg.email || ""}|${ytCfg.channelHandle || ""}|${cfg.gmailUnreadCount ?? ""}|${cfg.clientId || ""}|${setupServices.join(",")}|${state.setupMsg}|${state.setupKind}|${state.busyAction}|${Boolean(state.data)}`;
    let card = document.getElementById("p1-setup-google-card");
    if (card && card.dataset.renderKey === renderKey && card.parentElement === modalBox) return;

    if (!card) {
      card = el("div", { id: "p1-setup-google-card", class: "p1-conn-card", style: "margin-top: 16px;" });
    }
    if (card.parentElement !== modalBox) {
      modalBox.insertBefore(card, modalBox.lastElementChild);
    }
    card.dataset.renderKey = renderKey;
    card.textContent = "";

    card.appendChild(el("div", { class: "p1-conn-card-top" },
      el("div", { class: "p1-conn-card-title", text: "Google OAuth Connectors (Gmail & YouTube)" }),
      el("span", {
        class: `p1-badge ${isConnected ? "p1-badge-ok" : "p1-badge-warn"}`,
        text: isConnected ? (cfg.email || "Google Connected") : "Least-Privilege OAuth"
      })
    ));
    card.appendChild(el("div", { class: "p1-power-desc", text: "Select only the tools you want to authorize (least-privilege OAuth scopes). KIRA never asks for passwords or pasted tokens." }));

    card.appendChild(el("div", { class: "p1-chip-wrap" },
      ...[
        { id: "gmail_read", label: "Gmail (read-only)" },
        { id: "youtube_read", label: "YouTube (read-only)" },
        { id: "gmail_send", label: "Gmail Send" },
        { id: "youtube_manage", label: "YouTube Studio Manage" }
      ].map((t) => el("button", {
        type: "button",
        class: "p1-chip",
        "data-active": setupServices.includes(t.id) ? "true" : "false",
        text: t.label,
        onClick: () => {
          const cur = new Set(setupServices);
          if (cur.has(t.id)) cur.delete(t.id); else cur.add(t.id);
          state.googleRequestedServices = [...cur];
          renderSetupGoogleCard();
        }
      }))
    ));
    card.appendChild(el("label", { class: "p1-field" }, "Google OAuth Desktop Client ID (Optional during setup)", setupClientInput));

    if (detailsText) {
      card.appendChild(el("div", { class: "p1-preview-box", text: detailsText }));
    }
    if (state.setupMsg) {
      const cls = state.setupKind === "ok" ? "p1-banner p1-banner-ok" : state.setupKind === "err" ? "p1-banner p1-banner-err" : "p1-banner";
      card.appendChild(el("div", { class: cls, text: state.setupMsg }));
    }

    card.appendChild(el("div", { class: "p1-btn-row" },
      el("button", {
        type: "button",
        class: "p1-btn p1-btn-primary",
        onClick: async () => {
          if (state.busyAction === "setup_google") return;
          state.busyAction = "setup_google";
          state.setupMsg = "Starting least-privilege Google OAuth PKCE flow...";
          state.setupKind = "info";
          renderSetupGoogleCard();
          try {
            const clientIdVal = setupClientInput.value.trim() || cfg.clientId;
            if (clientIdVal) {
              const r = await apiPost("/api/connections/google/oauth/start", { clientId: clientIdVal, services: setupServices });
              startOauthPoll();
              state.setupMsg = `Opened Google OAuth window (scopes: ${(r.requestedServices || []).join(", ") || "profile"}; callback ${r.redirectUri}).`;
              state.setupKind = "ok";
            } else if (window.myraa?.signInWithGoogle) {
              const res = await window.myraa.signInWithGoogle();
              if (res?.ok) {
                await loadConnections(true);
                const d = res.details || {};
                state.setupMsg = `Signed in! Auto-fetched ${[d.displayName || d.email, d.channelHandle ? `YouTube ${d.channelHandle}` : ""].filter(Boolean).join(" · ") || "Google account"}.`;
                state.setupKind = "ok";
              } else {
                state.setupMsg = res?.error || "Google sign-in was cancelled.";
                state.setupKind = res?.cancelled ? "info" : "err";
              }
            } else {
              state.setupMsg = "Add your Google OAuth Desktop Client ID above to connect selected Gmail/YouTube tools via PKCE (or skip for now and configure later in Settings -> Connections).";
              state.setupKind = "info";
            }
          } catch (e) {
            state.setupMsg = String(e?.message || e);
            state.setupKind = "err";
          } finally {
            state.busyAction = "";
            renderSetupGoogleCard();
          }
        }
      }, state.busyAction === "setup_google" ? "Starting Google OAuth..." : isConnected ? "Connected — Update Scopes" : "Connect with Google OAuth")
    ));
  }

  function renderHost() {
    const nav = document.querySelector('nav[aria-label="Settings sections"]');
    if (!nav) return;
    const contentHost = findContentHost(nav);
    if (!contentHost) return;

    updateNavVisuals(nav);
    let host = document.getElementById(ROOT_ID);
    if (!state.activeTab) {
      if (host) host.style.display = "none";
      hideNativeChildren(contentHost, false);
      return;
    }

    hideNativeChildren(contentHost, true);
    if (!host) {
      host = el("div", { id: ROOT_ID, class: "p1-conn-wrap" });
      contentHost.appendChild(host);
    }
    host.style.display = "flex";
    host.textContent = "";

    if (!state.data && !state.loading) {
      loadConnections(false);
    }
    if (!state.data) {
      host.appendChild(el("div", { class: "p1-banner", text: "Loading Connections & Controlling Powers…" }));
      return;
    }

    const cfg = state.data.connections || {};
    const secrets = state.data.secrets || {};
    const powers = state.data.controllingPowers || {};

    if (state.activeTab === "connections") renderConnectionsTab(host, cfg, secrets);
    else if (state.activeTab === "skills") renderSkillsTab(host);
    else renderPowersTab(host, powers);
  }

  function ensureNavInjected() {
    renderSetupGoogleCard();
    const nav = document.querySelector('nav[aria-label="Settings sections"]');
    if (!nav) {
      state.activeTab = null;
      return;
    }
    injectStyles();

    if (!nav.dataset.p1Bound) {
      nav.dataset.p1Bound = "1";
      nav.addEventListener("click", (ev) => {
        const custom = ev.target?.closest?.(`[${NAV_ATTR}]`);
        if (custom) return;
        const nativeBtn = ev.target?.closest?.("button");
        if (nativeBtn && state.activeTab) {
          state.activeTab = null;
          state.statusMsg = "";
          renderHost();
        }
      });
    }

    if (!nav.querySelector(`[${NAV_ATTR}="connections"]`)) {
      const btnConn = el("button", {
        type: "button",
        class: "p1-nav-btn-custom",
        [NAV_ATTR]: "connections",
        onClick: () => {
          state.activeTab = "connections";
          state.statusMsg = "";
          loadConnections(true);
          renderHost();
        }
      }, "Connections");

      const btnPowers = el("button", {
        type: "button",
        class: "p1-nav-btn-custom",
        [NAV_ATTR]: "powers",
        onClick: () => {
          state.activeTab = "powers";
          state.statusMsg = "";
          loadConnections(true);
          renderHost();
        }
      }, "Controlling Powers");

      const btnSkills = el("button", {
        type: "button",
        class: "p1-nav-btn-custom",
        [NAV_ATTR]: "skills",
        onClick: () => {
          state.activeTab = "skills";
          state.statusMsg = "";
          loadConnections(true);
          renderHost();
        }
      }, "Self Skills");

      nav.appendChild(btnConn);
      nav.appendChild(btnPowers);
      nav.appendChild(btnSkills);
      updateNavVisuals(nav);
      if (!state.data && !state.loading) loadConnections(true);
    }
  }

  const observer = new MutationObserver((mutations) => {
    if (mutations.every((m) => m.target?.closest?.("#p1-connections-host, #p1-setup-google-card"))) return;
    ensureNavInjected();
  });
  const startObserver = () => {
    ensureNavInjected();
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startObserver);
  else startObserver();
})();
