(function (root) {
  'use strict';

  const Defaults = typeof require === 'function'
    ? require('./defaults.js')
    : root.XPadDefaults;

  const STORAGE_KEY = 'xpad_state_v1';

  function sanitizePreset(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const id = typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 64)
      : 'preset-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);

    const name = typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 48)
      : 'Custom Preset';

    const rawMouse = raw.mouse && typeof raw.mouse === 'object' ? raw.mouse : {};
    const mouse = {
      enabled: typeof rawMouse.enabled === 'boolean' ? rawMouse.enabled : Defaults.DEFAULT_MOUSE_SETTINGS.enabled,
      sensitivityX: clampNum(rawMouse.sensitivityX, 0.1, 6.0, Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityX),
      sensitivityY: clampNum(rawMouse.sensitivityY, 0.1, 6.0, Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityY),
      adsScale: clampNum(rawMouse.adsScale, 0.25, 2.0, Defaults.DEFAULT_MOUSE_SETTINGS.adsScale),
      deadzone: clampNum(rawMouse.deadzone, 0.0, 0.45, Defaults.DEFAULT_MOUSE_SETTINGS.deadzone),
      curve: clampNum(rawMouse.curve, 0.3, 2.5, Defaults.DEFAULT_MOUSE_SETTINGS.curve),
      smoothing: clampNum(rawMouse.smoothing, 0.0, 0.85, Defaults.DEFAULT_MOUSE_SETTINGS.smoothing),
      persistence: clampNum(rawMouse.persistence, 0.0, 0.85, Defaults.DEFAULT_MOUSE_SETTINGS.persistence),
      invertY: Boolean(rawMouse.invertY),
      maxDeltaPx: clampNum(rawMouse.maxDeltaPx, 20, 250, Defaults.DEFAULT_MOUSE_SETTINGS.maxDeltaPx)
    };

    const rawBindings = raw.bindings && typeof raw.bindings === 'object' ? raw.bindings : {};
    const bindings = {};
    const validBindingIds = [
      ...Defaults.AXIS_BINDING_DEFS.map((d) => d.id),
      ...Defaults.BUTTON_DEFS.map((d) => d.id)
    ];
    for (const bid of validBindingIds) {
      const list = Array.isArray(rawBindings[bid]) ? rawBindings[bid] : [];
      bindings[bid] = Array.from(
        new Set(list.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim().slice(0, 32)))
      ).slice(0, 6);
    }

    const patterns = Array.isArray(raw.autoMatchPatterns)
      ? raw.autoMatchPatterns
          .filter((p) => typeof p === 'string' && p.trim())
          .map((p) => p.trim().toLowerCase().slice(0, 64))
      : [];

    const controllerType = Defaults.CONTROLLER_TYPES[raw.controllerType]
      ? raw.controllerType
      : 'xbox360';

    return {
      id,
      name,
      builtIn: Boolean(raw.builtIn),
      controllerType,
      autoMatchPatterns: Array.from(new Set(patterns)),
      toggleKey: typeof raw.toggleKey === 'string' && raw.toggleKey.trim() ? raw.toggleKey.trim() : 'F8',
      mouse,
      bindings
    };
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeState(raw) {
    const base = Defaults.clonePreset(Defaults.DEFAULT_STATE);
    if (!raw || typeof raw !== 'object') return base;

    const presets = Array.isArray(raw.presets)
      ? raw.presets.map(sanitizePreset).filter(Boolean)
      : [];

    // Ensure newly introduced built-in presets appear after an extension upgrade
    const existingIds = new Set(presets.map((p) => p.id));
    for (const builtIn of base.presets) {
      if (!existingIds.has(builtIn.id)) {
        presets.push(builtIn);
      }
    }

    const finalPresets = presets.length > 0 ? presets : base.presets;
    const activeExists = finalPresets.some((p) => p.id === raw.activePresetId);

    const lastCalibration = (raw.lastCalibration && typeof raw.lastCalibration === 'object')
      ? {
          estimatedHz: clampNum(raw.lastCalibration.estimatedHz, 60, 8000, 125),
          p95FramePx: clampNum(raw.lastCalibration.p95FramePx, 1, 2000, 60),
          speedTier: typeof raw.lastCalibration.speedTier === 'string'
            ? raw.lastCalibration.speedTier.slice(0, 48)
            : ''
        }
      : null;

    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      showHud: typeof raw.showHud === 'boolean' ? raw.showHud : base.showHud,
      autoSwitch: typeof raw.autoSwitch === 'boolean' ? raw.autoSwitch : base.autoSwitch,
      theme: ['system', 'dark', 'light'].includes(raw.theme) ? raw.theme : 'system',
      activePresetId: activeExists ? raw.activePresetId : finalPresets[0].id,
      lastCalibration,
      presets: finalPresets
    };
  }

  function matchPresetForPage(state, urlString, pageTitle) {
    if (!state || !state.autoSwitch || !Array.isArray(state.presets)) return null;
    const haystack = ((urlString || '') + ' ' + (pageTitle || '')).toLowerCase();
    if (!haystack.trim()) return null;

    for (const preset of state.presets) {
      if (!Array.isArray(preset.autoMatchPatterns)) continue;
      for (const pattern of preset.autoMatchPatterns) {
        if (pattern && haystack.includes(pattern.toLowerCase())) {
          return preset;
        }
      }
    }
    return null;
  }

  function getActivePreset(state) {
    if (state && Array.isArray(state.presets) && state.presets.length > 0) {
      return state.presets.find((p) => p.id === state.activePresetId) || state.presets[0];
    }
    const normalized = normalizeState(state);
    return normalized.presets.find((p) => p.id === normalized.activePresetId) || normalized.presets[0];
  }

  function parseImportedPresets(jsonText) {
    const parsed = JSON.parse(jsonText);
    const items = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.presets) ? parsed.presets : [parsed]);

    const imported = [];
    for (const item of items) {
      const clean = sanitizePreset(item);
      if (clean) {
        clean.builtIn = false;
        clean.id = 'preset-import-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
        imported.push(clean);
      }
    }
    if (imported.length === 0) {
      throw new Error('No valid presets found in JSON.');
    }
    return imported;
  }

  async function loadState() {
    if (typeof chrome === 'undefined' || !chrome.storage) {
      return normalizeState(null);
    }

    const fromLocal = await chrome.storage.local.get(STORAGE_KEY).catch(() => ({}));
    if (fromLocal && fromLocal[STORAGE_KEY]) {
      return normalizeState(fromLocal[STORAGE_KEY]);
    }

    const fromSync = await chrome.storage.sync.get(STORAGE_KEY).catch(() => ({}));
    if (fromSync && fromSync[STORAGE_KEY]) {
      return normalizeState(fromSync[STORAGE_KEY]);
    }

    return normalizeState(null);
  }

  async function saveState(nextState) {
    const clean = normalizeState(nextState);
    if (typeof chrome === 'undefined' || !chrome.storage) {
      return clean;
    }

    await chrome.storage.local.set({ [STORAGE_KEY]: clean });
    // Mirror to chrome.storage.sync when within per-item quota
    try {
      const encoded = JSON.stringify(clean);
      if (encoded.length < 7500) {
        await chrome.storage.sync.set({ [STORAGE_KEY]: clean });
      }
    } catch (_err) {
      // Ignore sync quota failures; local storage remains authoritative
    }
    return clean;
  }

  const exportsObj = {
    STORAGE_KEY,
    sanitizePreset,
    normalizeState,
    matchPresetForPage,
    getActivePreset,
    parseImportedPresets,
    loadState,
    saveState
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XPadStorage = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
