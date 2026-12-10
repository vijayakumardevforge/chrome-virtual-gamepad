/* global importScripts, chrome, XPadDefaults, XPadStorage */
importScripts('../shared/defaults.js', '../shared/storage.js');

let fallbackPopupWindowId = null;

function isInjectableHttpUrl(url) {
  if (typeof url !== 'string') return false;
  return url.startsWith('https://') || url.startsWith('http://');
}

async function injectScriptsIntoTab(tabId) {
  if (!chrome.scripting || !tabId) return false;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: [
        'src/shared/defaults.js',
        'src/content/gamepad-math.js',
        'src/content/main-hook.js'
      ],
      world: 'MAIN',
      injectImmediately: true
    });
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: [
        'src/shared/defaults.js',
        'src/shared/storage.js',
        'src/content/isolated-bridge.js'
      ],
      world: 'ISOLATED',
      injectImmediately: true
    });
    return true;
  } catch (_err) {
    return false;
  }
}

async function injectIntoOpenSupportedTabs() {
  try {
    const tabs = await chrome.tabs.query({
      url: [
        'https://*.xbox.com/*',
        'https://*.xboxlive.com/*',
        'http://localhost/*',
        'http://127.0.0.1/*'
      ]
    });
    for (const tab of tabs) {
      if (tab.id) {
        await injectScriptsIntoTab(tab.id);
      }
    }
  } catch (_err) {
    // Ignore tab query errors
  }
}

async function openExtensionPopup(windowId) {
  if (chrome.action && typeof chrome.action.openPopup === 'function') {
    try {
      await chrome.action.openPopup(windowId ? { windowId } : undefined);
      return true;
    } catch (_err) {
      // Fallback below if Chrome requires a direct toolbar gesture or window is app/fullscreen
    }
  }

  if (fallbackPopupWindowId !== null) {
    try {
      const existing = await chrome.windows.get(fallbackPopupWindowId);
      if (existing) {
        await chrome.windows.update(fallbackPopupWindowId, { focused: true });
        return true;
      }
    } catch (_err) {
      fallbackPopupWindowId = null;
    }
  }

  const win = await chrome.windows.create({
    url: chrome.runtime.getURL('src/popup/popup.html'),
    type: 'popup',
    width: 424,
    height: 608,
    focused: true
  });
  fallbackPopupWindowId = win && win.id ? win.id : null;
  return true;
}

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === fallbackPopupWindowId) {
    fallbackPopupWindowId = null;
  }
});

async function updateBadge(enabled) {
  try {
    await chrome.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
    await chrome.action.setBadgeBackgroundColor({
      color: enabled ? '#107c10' : '#64748b'
    });
  } catch (_err) {
    // Ignore badge errors if browser action is unavailable
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await XPadStorage.loadState();
  await XPadStorage.saveState(existing);
  await updateBadge(existing.enabled);
  await injectIntoOpenSupportedTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  const state = await XPadStorage.loadState();
  await updateBadge(state.enabled);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' && areaName !== 'sync') return;
  const change = changes[XPadStorage.STORAGE_KEY];
  if (change && change.newValue) {
    updateBadge(Boolean(change.newValue.enabled));
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'XPAD_OPEN_POPUP') {
    const windowId = sender && sender.tab ? sender.tab.windowId : undefined;
    openExtensionPopup(windowId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err && err.message }));
    return true;
  }

  if (message.type === 'XPAD_ENSURE_TAB_INJECTED') {
    const tabId = message.tabId;
    const url = message.url || '';
    if (!tabId || !isInjectableHttpUrl(url)) {
      sendResponse({ ok: false, reason: 'unsupported' });
      return false;
    }
    injectScriptsIntoTab(tabId).then((ok) => sendResponse({ ok }));
    return true;
  }

  if (message.type === 'XPAD_GET_STATE') {
    XPadStorage.loadState().then((state) => {
      updateBadge(state.enabled);
      sendResponse({ ok: true, state });
    });
    return true;
  }

  if (message.type === 'XPAD_SAVE_STATE') {
    XPadStorage.saveState(message.state).then((state) => {
      updateBadge(state.enabled);
      sendResponse({ ok: true, state });
    });
    return true;
  }

  return false;
});
