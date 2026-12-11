(function (root) {
  'use strict';

  const Defaults = root.XPadDefaults;
  const Storage = root.XPadStorage;
  if (!Defaults || !Storage) return;

  if (root.__xpadIsolatedInstalled) return;
  root.__xpadIsolatedInstalled = true;

  const CHANNEL = 'xpad-virtual-gamepad';
  const isTopFrame = window === window.top;
  let currentState = null;
  let lastStatus = null;
  let hudElements = null;
  let lastMatchedSlug = '';
  let lastHudKey = '';

  function isPlayRoute() {
    const host = (location.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (host === 'play.xbox.com' || host.endsWith('.xboxlive.com')) return true;
    if (host === 'xbox.com' || host.endsWith('.xbox.com')) {
      return (
        location.pathname.toLowerCase().includes('/play') ||
        Boolean(lastStatus && lastStatus.streamDetected)
      );
    }
    return true;
  }

  function sendConfigToMain(state) {
    const preset = Storage.getActivePreset(state);
    window.postMessage({
      channel: CHANNEL,
      source: 'isolated',
      type: 'XPAD_CONFIG',
      payload: {
        enabled: state.enabled,
        preset
      }
    }, '*');
  }

  function getHudParent() {
    return document.fullscreenElement || document.body || document.documentElement;
  }

  function ensureHud() {
    const parent = getHudParent();
    if (!parent) return null;
    if (hudElements) {
      if (hudElements.host.parentElement !== parent) {
        parent.appendChild(hudElements.host);
      }
      return hudElements;
    }

    const host = document.createElement('div');
    host.id = 'xpad-hud-root';
    host.style.cssText = [
      'position: fixed',
      'top: 12px',
      'right: 12px',
      'z-index: 2147483647',
      'font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
      'user-select: none',
      'pointer-events: none'
    ].join(';');

    const pill = document.createElement('div');
    pill.style.cssText = [
      'display: flex',
      'align-items: center',
      'gap: 8px',
      'padding: 6px 10px',
      'border-radius: 999px',
      'background: rgba(15, 23, 42, 0.88)',
      'color: #f8fafc',
      'border: 1px solid rgba(255, 255, 255, 0.16)',
      'box-shadow: 0 4px 16px rgba(0,0,0,0.4)',
      'backdrop-filter: blur(8px)',
      'font-size: 12px',
      'line-height: 1.2',
      'pointer-events: auto'
    ].join(';');

    const dot = document.createElement('span');
    dot.style.cssText = 'width: 8px; height: 8px; border-radius: 50%; background: #22c55e; flex-shrink: 0;';

    const text = document.createElement('span');
    text.style.cssText = 'font-weight: 600; white-space: nowrap; cursor: pointer;';
    text.title = 'Click to toggle XPad ON/OFF';
    text.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentState) return;
      currentState.enabled = !currentState.enabled;
      Storage.saveState(currentState).then((saved) => {
        currentState = saved;
        sendConfigToMain(currentState);
        updateHud();
      });
    });

    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.textContent = 'Lock Mouse';
    lockBtn.style.cssText = [
      'border: 0',
      'border-radius: 999px',
      'padding: 3px 8px',
      'font-size: 11px',
      'font-weight: 600',
      'background: #16a34a',
      'color: #fff',
      'cursor: pointer'
    ].join(';');

    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.postMessage({
        channel: CHANNEL,
        source: 'isolated',
        type: 'XPAD_REQUEST_LOCK'
      }, '*');
    });

    pill.appendChild(dot);
    pill.appendChild(text);
    pill.appendChild(lockBtn);
    host.appendChild(pill);
    parent.appendChild(host);

    hudElements = { host, pill, dot, text, lockBtn };
    return hudElements;
  }

  function updateHud() {
    if (!isTopFrame || !currentState) return;
    const playRoute = isPlayRoute();
    if (!currentState.showHud || !playRoute) {
      if (hudElements) {
        if (lastHudKey !== 'hidden') {
          hudElements.host.style.display = 'none';
          lastHudKey = 'hidden';
        }
      }
      return;
    }
    const ui = ensureHud();
    if (!ui) return;

    const preset = Storage.getActivePreset(currentState);
    const meta = Defaults.getControllerMeta(preset.controllerType);
    const isPS = Defaults.isPlayStationType(preset.controllerType);
    const locked = Boolean(lastStatus && lastStatus.pointerLocked);
    const hotkey = preset.toggleKey || 'F8';
    const mouseOn = Boolean(currentState.enabled && preset.mouse && preset.mouse.enabled);

    const hudKey = `${locked ? 1 : 0}|${currentState.enabled ? 1 : 0}|${isPS ? 1 : 0}|${meta.shortLabel}|${preset.name}|${hotkey}|${mouseOn ? 1 : 0}`;
    if (hudKey === lastHudKey) return;
    lastHudKey = hudKey;

    ui.host.style.display = locked ? 'none' : 'block';
    ui.dot.style.background = currentState.enabled ? (isPS ? '#3b82f6' : '#22c55e') : '#94a3b8';
    ui.lockBtn.style.background = isPS ? '#2563eb' : '#16a34a';
    ui.text.textContent = currentState.enabled
      ? `XPad [${meta.shortLabel}]: ${preset.name} (${hotkey})`
      : `XPad: OFF (${hotkey})`;
    ui.lockBtn.style.display = mouseOn ? 'inline-block' : 'none';
  }

  async function tryAutoSwitch() {
    if (!isTopFrame || !currentState || !currentState.autoSwitch || !isPlayRoute()) return;
    const key = location.href + '|' + document.title;
    if (key === lastMatchedSlug) return;
    lastMatchedSlug = key;

    const matched = Storage.matchPresetForPage(currentState, location.href, document.title);
    if (matched && matched.id !== currentState.activePresetId) {
      currentState.activePresetId = matched.id;
      await Storage.saveState(currentState);
      sendConfigToMain(currentState);
      updateHud();
    }
  }

  async function init() {
    currentState = await Storage.loadState();
    sendConfigToMain(currentState);
    await tryAutoSwitch();
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', updateHud, { once: true });
    } else {
      updateHud();
    }
  }

  chrome.storage.onChanged.addListener(async (changes, areaName) => {
    if (areaName !== 'local' && areaName !== 'sync') return;
    if (!changes[Storage.STORAGE_KEY]) return;
    currentState = Storage.normalizeState(changes[Storage.STORAGE_KEY].newValue);
    sendConfigToMain(currentState);
    updateHud();
  });

  if (isTopFrame) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object') return false;
      if (message.type === 'XPAD_TAB_STATUS') {
        window.postMessage({ channel: CHANNEL, source: 'isolated', type: 'XPAD_PING' }, '*');
        setTimeout(() => {
          sendResponse({
            ok: true,
            routeActive: isPlayRoute(),
            status: lastStatus
          });
        }, 40);
        return true;
      }
      return false;
    });
  }

  window.addEventListener('message', async (event) => {
    if (event.source !== window || !event.data || event.data.channel !== CHANNEL) return;
    if (event.data.source !== 'main') return;

    if (event.data.type === 'XPAD_STATUS') {
      lastStatus = event.data.payload;
      updateHud();
    } else if (isTopFrame && event.data.type === 'XPAD_TOGGLE_ENABLED' && currentState) {
      currentState.enabled = Boolean(event.data.payload && event.data.payload.enabled);
      await Storage.saveState(currentState);
      updateHud();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.shiftKey && (e.code === 'F9' || e.key === 'F9') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      try {
        const res = chrome.runtime.sendMessage({ type: 'XPAD_OPEN_POPUP' });
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch (_err) {}
    }
  }, true);

  if (isTopFrame) {
    let lastHref = location.href;
    let navTimer = null;

    function startNavTimer() {
      if (navTimer !== null) return;
      navTimer = setInterval(() => {
        if (location.href !== lastHref) {
          lastHref = location.href;
          tryAutoSwitch();
          updateHud();
        }
      }, 800);
    }

    startNavTimer();
    window.addEventListener('pagehide', () => {
      if (navTimer !== null) {
        clearInterval(navTimer);
        navTimer = null;
      }
    });
    window.addEventListener('pageshow', () => {
      startNavTimer();
      tryAutoSwitch();
      updateHud();
    });
    window.addEventListener('popstate', () => {
      tryAutoSwitch();
      updateHud();
    });
    document.addEventListener('fullscreenchange', updateHud);
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
