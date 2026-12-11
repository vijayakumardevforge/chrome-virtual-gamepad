/* global chrome, XPadDefaults, XPadStorage */
(function () {
  'use strict';

  const Defaults = window.XPadDefaults;
  const Storage = window.XPadStorage;

  let state = null;
  let activeCaptureTarget = null; // { kind: 'binding' | 'toggleKey', id: string }
  let localSaveDepth = 0;

  const els = {
    toggleEnabled: document.getElementById('toggle-enabled'),
    toggleHud: document.getElementById('toggle-hud'),
    toggleAutoSwitch: document.getElementById('toggle-autoswitch'),
    btnTheme: document.getElementById('btn-theme'),
    btnOpenTester: document.getElementById('btn-open-tester'),
    selectPreset: document.getElementById('select-preset'),
    selectControllerType: document.getElementById('select-controller-type'),
    btnNewPreset: document.getElementById('btn-new-preset'),
    btnDupPreset: document.getElementById('btn-dup-preset'),
    btnDelPreset: document.getElementById('btn-del-preset'),
    mouseEnabled: document.getElementById('mouse-enabled'),
    mouseCalHint: document.getElementById('mouse-cal-hint'),
    btnAutoCalibrate: document.getElementById('btn-auto-calibrate'),
    mouseSensX: document.getElementById('mouse-sens-x'),
    mouseSensY: document.getElementById('mouse-sens-y'),
    mouseAdsScale: document.getElementById('mouse-ads-scale'),
    mouseDeadzone: document.getElementById('mouse-deadzone'),
    mouseCurve: document.getElementById('mouse-curve'),
    mouseSmoothing: document.getElementById('mouse-smoothing'),
    mousePersistence: document.getElementById('mouse-persistence'),
    mouseInvertY: document.getElementById('mouse-invert-y'),
    valSensX: document.getElementById('val-sens-x'),
    valSensY: document.getElementById('val-sens-y'),
    valAdsScale: document.getElementById('val-ads-scale'),
    valDeadzone: document.getElementById('val-deadzone'),
    valCurve: document.getElementById('val-curve'),
    valSmoothing: document.getElementById('val-smoothing'),
    valPersistence: document.getElementById('val-persistence'),
    btnToggleKey: document.getElementById('btn-toggle-key'),
    hotkeyWarning: document.getElementById('hotkey-warning'),
    hotkeyWarningText: document.getElementById('hotkey-warning-text'),
    btnResetToggleKey: document.getElementById('btn-reset-toggle-key'),
    tabBannerDot: document.getElementById('tab-banner-dot'),
    tabBannerText: document.getElementById('tab-banner-text'),
    btnTabAction: document.getElementById('btn-tab-action'),
    bindingSearch: document.getElementById('binding-search'),
    bindingsList: document.getElementById('bindings-list'),
    presetName: document.getElementById('preset-name'),
    presetPatterns: document.getElementById('preset-patterns'),
    btnSaveProfileMeta: document.getElementById('btn-save-profile-meta'),
    btnExportPreset: document.getElementById('btn-export-preset'),
    btnExportAll: document.getElementById('btn-export-all'),
    fileImport: document.getElementById('file-import'),
    jsonIo: document.getElementById('json-io'),
    btnImportJson: document.getElementById('btn-import-json'),
    btnResetDefaults: document.getElementById('btn-reset-defaults'),
    statusBar: document.getElementById('status-bar'),
    captureModal: document.getElementById('capture-modal'),
    captureTitle: document.getElementById('capture-title')
  };

  function setStatus(msg) {
    els.statusBar.textContent = msg;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme || 'system');
    const labels = { system: 'Auto', dark: 'Dark', light: 'Light' };
    els.btnTheme.textContent = labels[theme] || 'Auto';
  }

  function getPreset() {
    return Storage.getActivePreset(state);
  }

  async function persist(msg) {
    localSaveDepth++;
    try {
      state = await Storage.saveState(state);
    } finally {
      setTimeout(() => { localSaveDepth = Math.max(0, localSaveDepth - 1); }, 80);
    }
    if (msg) setStatus(msg);
  }

  function renderAll() {
    const preset = getPreset();
    const isPS = Defaults.isPlayStationType(preset.controllerType);
    applyTheme(state.theme);
    document.documentElement.setAttribute('data-controller', isPS ? 'ps' : 'xbox');

    els.toggleEnabled.checked = state.enabled;
    els.toggleHud.checked = state.showHud;
    els.toggleAutoSwitch.checked = state.autoSwitch;

    els.selectPreset.innerHTML = '';
    for (const p of state.presets) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.builtIn ? p.name : `${p.name} (Custom)`;
      els.selectPreset.appendChild(opt);
    }
    els.selectPreset.value = preset.id;
    els.btnDelPreset.disabled = preset.builtIn || state.presets.length <= 1;

    els.selectControllerType.innerHTML = '';
    for (const ct of Object.values(Defaults.CONTROLLER_TYPES)) {
      const opt = document.createElement('option');
      opt.value = ct.id;
      opt.textContent = ct.label;
      els.selectControllerType.appendChild(opt);
    }
    els.selectControllerType.value = preset.controllerType || 'xbox360';

    // Mouse settings
    els.mouseEnabled.checked = Boolean(preset.mouse.enabled);
    if (state.lastCalibration && state.lastCalibration.speedTier) {
      const shortTier = state.lastCalibration.speedTier.split('/')[0].trim();
      els.mouseCalHint.textContent = `Tuned: ${state.lastCalibration.estimatedHz} Hz • ${shortTier}`;
    } else {
      els.mouseCalHint.textContent = 'Pointer Lock camera steering on stream';
    }
    els.mouseSensX.value = preset.mouse.sensitivityX;
    els.mouseSensY.value = preset.mouse.sensitivityY;
    els.mouseAdsScale.value = preset.mouse.adsScale !== undefined ? preset.mouse.adsScale : 1.0;
    els.mouseDeadzone.value = preset.mouse.deadzone;
    els.mouseCurve.value = preset.mouse.curve;
    els.mouseSmoothing.value = preset.mouse.smoothing;
    els.mousePersistence.value = preset.mouse.persistence !== undefined ? preset.mouse.persistence : 0.40;
    els.mouseInvertY.checked = Boolean(preset.mouse.invertY);

    els.valSensX.textContent = Number(preset.mouse.sensitivityX).toFixed(2);
    els.valSensY.textContent = Number(preset.mouse.sensitivityY).toFixed(2);
    els.valAdsScale.textContent = Number(els.mouseAdsScale.value).toFixed(2) + 'x';
    els.valDeadzone.textContent = Number(preset.mouse.deadzone).toFixed(2);
    els.valCurve.textContent = Number(preset.mouse.curve).toFixed(2);
    els.valSmoothing.textContent = Number(preset.mouse.smoothing).toFixed(2);
    els.valPersistence.textContent = Number(els.mousePersistence.value).toFixed(2);
    const toggleKey = preset.toggleKey || 'F8';
    els.btnToggleKey.textContent = Defaults.formatKeyCode(toggleKey);

    const conflictAction = findBindingConflict(preset, toggleKey);
    if (conflictAction) {
      els.hotkeyWarningText.textContent = `"${Defaults.formatKeyCode(toggleKey)}" conflicts with "${conflictAction}".`;
      els.hotkeyWarning.classList.remove('hidden');
    } else {
      els.hotkeyWarning.classList.add('hidden');
    }

    // Profile metadata
    els.presetName.value = preset.name;
    els.presetPatterns.value = (preset.autoMatchPatterns || []).join(', ');

    renderBindings();
  }

  function findBindingConflict(preset, keyCode) {
    if (!preset || !preset.bindings || !keyCode) return null;
    for (const def of Defaults.AXIS_BINDING_DEFS) {
      if (Array.isArray(preset.bindings[def.id]) && preset.bindings[def.id].includes(keyCode)) {
        return def.label;
      }
    }
    for (const def of Defaults.BUTTON_DEFS) {
      if (Array.isArray(preset.bindings[def.id]) && preset.bindings[def.id].includes(keyCode)) {
        return Defaults.getButtonLabel(def, preset.controllerType);
      }
    }
    return null;
  }

  async function queryTabStatus(tabId) {
    try {
      return await chrome.tabs.sendMessage(tabId, { type: 'XPAD_TAB_STATUS' });
    } catch (_err) {
      return null;
    }
  }

  function renderTabBanner(dotClass, text, actionLabel, onAction) {
    els.tabBannerDot.className = 'banner-dot' + (dotClass ? ' ' + dotClass : '');
    els.tabBannerText.textContent = text;
    if (actionLabel && typeof onAction === 'function') {
      els.btnTabAction.textContent = actionLabel;
      els.btnTabAction.classList.remove('hidden');
      els.btnTabAction.onclick = onAction;
    } else {
      els.btnTabAction.classList.add('hidden');
      els.btnTabAction.onclick = null;
    }
  }

  async function checkAndSyncActiveTab() {
    if (!chrome.tabs) return;
    try {
      let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      let tab = tabs && tabs[0];
      if (!tab || (tab.url && tab.url.startsWith('chrome-extension://'))) {
        const allActive = await chrome.tabs.query({ active: true });
        tab = allActive.find(
          (t) => t.url && !t.url.startsWith('chrome-extension://') && !t.url.startsWith('chrome://')
        ) || tab;
      }

      if (!tab || !tab.id) {
        renderTabBanner('', 'Open xbox.com/play or click Test');
        return;
      }

      const url = tab.url || '';
      let hostname = '';
      try {
        hostname = new URL(url).hostname.toLowerCase();
      } catch (_err) {}

      const isHttp = url.startsWith('https://') || url.startsWith('http://');
      const isAutoHost = (
        hostname === 'xbox.com' ||
        hostname.endsWith('.xbox.com') ||
        hostname.endsWith('.xboxlive.com') ||
        hostname === 'localhost' ||
        hostname === '127.0.0.1'
      );

      let resp = await queryTabStatus(tab.id);
      if (!resp && isAutoHost) {
        renderTabBanner('warn', `Activating on ${hostname}...`);
        await chrome.runtime.sendMessage({
          type: 'XPAD_ENSURE_TAB_INJECTED',
          tabId: tab.id,
          url
        }).catch(() => {});
        await new Promise((r) => setTimeout(r, 140));
        resp = await queryTabStatus(tab.id);
      }

      if (!resp) {
        if (url.startsWith('chrome-extension://')) {
          renderTabBanner('ok', 'Built-in Controller Tester active');
        } else if (isHttp) {
          renderTabBanner('warn', `Not active on ${hostname || 'this tab'}`, 'Activate Tab', async () => {
            await chrome.runtime.sendMessage({
              type: 'XPAD_ENSURE_TAB_INJECTED',
              tabId: tab.id,
              url
            }).catch(() => {});
            await new Promise((r) => setTimeout(r, 140));
            checkAndSyncActiveTab();
          });
        } else {
          renderTabBanner('', 'Open xbox.com/play or click Test');
        }
        return;
      }

      const st = resp.status;
      if (!resp.routeActive) {
        renderTabBanner('', `${hostname || 'Xbox'} — launch a game (/play) to activate`);
      } else if (st && st.injectedAtStart === false) {
        renderTabBanner('warn', `Injected late on ${hostname} — press F5 if game ignores pad`, 'Reload Tab', () => {
          chrome.tabs.reload(tab.id);
          window.close();
        });
      } else if (st && st.effectivelyActive) {
        const streamMsg = st.streamDetected ? 'Stream active' : 'Waiting for stream';
        renderTabBanner('ok', `Hooked on ${hostname || 'tab'} • ${streamMsg}`);
      } else {
        renderTabBanner('', `Hooked on ${hostname || 'tab'} (Virtual controller is OFF)`);
      }
    } catch (_err) {
      renderTabBanner('', 'Open xbox.com/play or click Test');
    }
  }

  function getActionBadge(id, isPS) {
    if (id.startsWith('LeftStick')) return { glyph: 'L', cls: '' };
    if (id.startsWith('RightStick')) return { glyph: 'R', cls: '' };
    const xboxMap = {
      A: { glyph: 'A', cls: 'c-green' },
      B: { glyph: 'B', cls: 'c-red' },
      X: { glyph: 'X', cls: 'c-blue' },
      Y: { glyph: 'Y', cls: 'c-amber' },
      LB: { glyph: 'LB', cls: '' },
      RB: { glyph: 'RB', cls: '' },
      LT: { glyph: 'LT', cls: '' },
      RT: { glyph: 'RT', cls: '' },
      LS: { glyph: 'L3', cls: '' },
      RS: { glyph: 'R3', cls: '' },
      View: { glyph: '≡', cls: '' },
      Menu: { glyph: '☰', cls: '' },
      Xbox: { glyph: 'X', cls: 'c-green' }
    };
    const psMap = {
      A: { glyph: '✕', cls: 'c-blue' },
      B: { glyph: '◯', cls: 'c-red' },
      X: { glyph: '□', cls: 'c-pink' },
      Y: { glyph: '△', cls: 'c-green' },
      LB: { glyph: 'L1', cls: '' },
      RB: { glyph: 'R1', cls: '' },
      LT: { glyph: 'L2', cls: '' },
      RT: { glyph: 'R2', cls: '' },
      LS: { glyph: 'L3', cls: '' },
      RS: { glyph: 'R3', cls: '' },
      View: { glyph: '⧉', cls: '' },
      Menu: { glyph: '☰', cls: '' },
      Xbox: { glyph: 'PS', cls: 'c-blue' },
      Touchpad: { glyph: 'TP', cls: '' }
    };
    if (id.startsWith('DPad')) return { glyph: '✚', cls: '' };
    return (isPS ? psMap[id] : xboxMap[id]) || { glyph: '•', cls: '' };
  }

  function renderBindings() {
    const preset = getPreset();
    const isPS = Defaults.isPlayStationType(preset.controllerType);
    const query = (els.bindingSearch.value || '').trim().toLowerCase();
    const visibleButtons = Defaults.BUTTON_DEFS.filter((b) => !b.psOnly || isPS);

    const groups = [
      {
        title: 'Analog Sticks',
        items: Defaults.AXIS_BINDING_DEFS.map((a) => ({ id: a.id, label: a.label }))
      },
      {
        title: 'Face & Triggers',
        items: visibleButtons
          .filter((b) => b.group === 'face' || b.group === 'shoulder' || b.group === 'stick')
          .map((b) => ({ id: b.id, label: Defaults.getButtonLabel(b, preset.controllerType) }))
      },
      {
        title: 'D-Pad & System',
        items: visibleButtons
          .filter((b) => b.group === 'dpad' || b.group === 'system')
          .map((b) => ({ id: b.id, label: Defaults.getButtonLabel(b, preset.controllerType) }))
      }
    ];

    els.bindingsList.innerHTML = '';

    for (const group of groups) {
      const matched = [];
      for (const action of group.items) {
        const codes = Array.isArray(preset.bindings[action.id]) ? preset.bindings[action.id] : [];
        const searchable = (action.label + ' ' + codes.map(Defaults.formatKeyCode).join(' ')).toLowerCase();
        if (!query || searchable.includes(query)) {
          matched.push({ action, codes });
        }
      }
      if (matched.length === 0) continue;

      if (!query) {
        const header = document.createElement('div');
        header.className = 'binding-group-title';
        header.textContent = group.title;
        els.bindingsList.appendChild(header);
      }

      for (const { action, codes } of matched) {
        const row = document.createElement('div');
        row.className = 'binding-row';

        const nameWrap = document.createElement('div');
        nameWrap.className = 'binding-name-wrap';

        const badge = getActionBadge(action.id, isPS);
        const badgeEl = document.createElement('span');
        badgeEl.className = 'btn-badge' + (badge.cls ? ' ' + badge.cls : '');
        badgeEl.textContent = badge.glyph;

        const nameEl = document.createElement('span');
        nameEl.className = 'binding-name';
        nameEl.textContent = action.label;

        nameWrap.appendChild(badgeEl);
        nameWrap.appendChild(nameEl);

        const chipsEl = document.createElement('div');
        chipsEl.className = 'binding-chips';

        for (const code of codes) {
          const chip = document.createElement('span');
          chip.className = 'chip';
          chip.textContent = Defaults.formatKeyCode(code);

          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'chip-remove';
          removeBtn.textContent = '×';
          removeBtn.title = `Remove ${code}`;
          removeBtn.addEventListener('click', async () => {
            preset.bindings[action.id] = preset.bindings[action.id].filter((c) => c !== code);
            await persist(`Unbound ${Defaults.formatKeyCode(code)} from ${action.label}`);
            renderBindings();
          });

          chip.appendChild(removeBtn);
          chipsEl.appendChild(chip);
        }

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'bind-btn';
        addBtn.textContent = '+ Bind';
        addBtn.addEventListener('click', () => {
          openCapture({ kind: 'binding', id: action.id, label: action.label });
        });

        chipsEl.appendChild(addBtn);
        row.appendChild(nameWrap);
        row.appendChild(chipsEl);
        els.bindingsList.appendChild(row);
      }
    }
  }

  function openCapture(target) {
    activeCaptureTarget = target;
    els.captureTitle.textContent = target.kind === 'toggleKey'
      ? 'Press a key for Toggle Hotkey...'
      : `Press key or mouse button for "${target.label}"`;
    els.captureModal.classList.remove('hidden');
  }

  function closeCapture() {
    activeCaptureTarget = null;
    els.captureModal.classList.add('hidden');
  }

  async function commitCapturedCode(code) {
    if (!activeCaptureTarget || !code) return;
    const target = activeCaptureTarget;
    closeCapture();

    const preset = getPreset();
    if (target.kind === 'toggleKey') {
      if (code.startsWith('Mouse') || code.startsWith('Wheel')) {
        setStatus('Toggle hotkey must be a keyboard key.');
        return;
      }
      preset.toggleKey = code;
      await persist(`Toggle hotkey set to ${Defaults.formatKeyCode(code)}`);
      renderAll();
      return;
    }

    const existing = preset.bindings[target.id] || [];
    if (!existing.includes(code)) {
      preset.bindings[target.id] = [...existing, code];
      await persist(`Bound ${Defaults.formatKeyCode(code)} to ${target.label}`);
      renderBindings();
    }
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
        tabBtn.classList.add('active');
        document.getElementById('tab-' + tabBtn.dataset.tab).classList.add('active');
      });
    });

    els.toggleEnabled.addEventListener('change', async () => {
      state.enabled = els.toggleEnabled.checked;
      await persist(state.enabled ? 'Virtual controller enabled' : 'Virtual controller disabled');
    });

    els.toggleHud.addEventListener('change', async () => {
      state.showHud = els.toggleHud.checked;
      await persist('Updated HUD visibility');
    });

    els.toggleAutoSwitch.addEventListener('change', async () => {
      state.autoSwitch = els.toggleAutoSwitch.checked;
      await persist('Updated Auto-Switch setting');
    });

    els.btnTheme.addEventListener('click', async () => {
      const order = ['system', 'dark', 'light'];
      const next = order[(order.indexOf(state.theme) + 1) % order.length];
      state.theme = next;
      applyTheme(next);
      await persist(`Theme set to ${next}`);
    });

    els.btnOpenTester.addEventListener('click', () => {
      const url = chrome.runtime.getURL('src/tester/tester.html');
      chrome.tabs.create({ url });
    });

    els.btnAutoCalibrate.addEventListener('click', () => {
      const url = chrome.runtime.getURL('src/tester/tester.html?calibrate=1');
      chrome.tabs.create({ url });
    });

    els.selectPreset.addEventListener('change', async () => {
      state.activePresetId = els.selectPreset.value;
      await persist(`Switched to "${getPreset().name}"`);
      renderAll();
    });

    els.selectControllerType.addEventListener('change', async () => {
      const preset = getPreset();
      preset.controllerType = els.selectControllerType.value;
      const meta = Defaults.getControllerMeta(preset.controllerType);
      await persist(`Controller set to ${meta.label}`);
      renderAll();
    });

    els.btnNewPreset.addEventListener('click', async () => {
      const blank = Defaults.clonePreset(Defaults.BUILTIN_PRESETS[0]);
      blank.id = 'preset-custom-' + Date.now();
      blank.name = 'Custom Preset ' + (state.presets.length + 1);
      blank.builtIn = false;
      blank.autoMatchPatterns = [];
      state.presets.push(blank);
      state.activePresetId = blank.id;
      await persist(`Created "${blank.name}"`);
      renderAll();
    });

    els.btnDupPreset.addEventListener('click', async () => {
      const copy = Defaults.clonePreset(getPreset());
      copy.id = 'preset-custom-' + Date.now();
      copy.name = `${copy.name} (Copy)`;
      copy.builtIn = false;
      state.presets.push(copy);
      state.activePresetId = copy.id;
      await persist(`Duplicated preset as "${copy.name}"`);
      renderAll();
    });

    els.btnDelPreset.addEventListener('click', async () => {
      const current = getPreset();
      if (current.builtIn || state.presets.length <= 1) return;
      state.presets = state.presets.filter((p) => p.id !== current.id);
      state.activePresetId = state.presets[0].id;
      await persist(`Deleted "${current.name}"`);
      renderAll();
    });

    // Mouse controls (debounced live save during drag + immediate save on commit)
    const sliderTimers = new Map();
    const bindSlider = (inputEl, valEl, key, suffix = '') => {
      inputEl.addEventListener('input', () => {
        const v = Number(inputEl.value);
        valEl.textContent = v.toFixed(2) + suffix;
        getPreset().mouse[key] = v;
        if (sliderTimers.has(key)) clearTimeout(sliderTimers.get(key));
        sliderTimers.set(key, setTimeout(() => {
          sliderTimers.delete(key);
          persist(`Updated ${key} to ${v.toFixed(2)}${suffix}`);
        }, 90));
      });
      inputEl.addEventListener('change', async () => {
        if (sliderTimers.has(key)) {
          clearTimeout(sliderTimers.get(key));
          sliderTimers.delete(key);
        }
        const v = Number(inputEl.value);
        getPreset().mouse[key] = v;
        await persist(`Updated ${key} to ${v.toFixed(2)}${suffix}`);
      });
    };

    bindSlider(els.mouseSensX, els.valSensX, 'sensitivityX');
    bindSlider(els.mouseSensY, els.valSensY, 'sensitivityY');
    bindSlider(els.mouseAdsScale, els.valAdsScale, 'adsScale', 'x');
    bindSlider(els.mouseDeadzone, els.valDeadzone, 'deadzone');
    bindSlider(els.mouseCurve, els.valCurve, 'curve');
    bindSlider(els.mouseSmoothing, els.valSmoothing, 'smoothing');
    bindSlider(els.mousePersistence, els.valPersistence, 'persistence');

    els.mouseEnabled.addEventListener('change', async () => {
      getPreset().mouse.enabled = els.mouseEnabled.checked;
      await persist(els.mouseEnabled.checked ? 'Mouse aim enabled' : 'Mouse aim disabled');
    });

    els.mouseInvertY.addEventListener('change', async () => {
      getPreset().mouse.invertY = els.mouseInvertY.checked;
      await persist('Updated Y-axis inversion');
    });

    els.btnToggleKey.addEventListener('click', () => {
      openCapture({ kind: 'toggleKey', id: 'toggleKey' });
    });

    els.btnResetToggleKey.addEventListener('click', async () => {
      getPreset().toggleKey = 'F8';
      await persist('Quick Toggle Hotkey reset to F8');
      renderAll();
    });

    els.bindingSearch.addEventListener('input', renderBindings);

    // Profile metadata & JSON I/O
    els.btnSaveProfileMeta.addEventListener('click', async () => {
      const preset = getPreset();
      const nextName = els.presetName.value.trim();
      if (nextName) preset.name = nextName.slice(0, 48);
      preset.autoMatchPatterns = els.presetPatterns.value
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      await persist(`Saved profile "${preset.name}"`);
      renderAll();
    });

    els.btnExportPreset.addEventListener('click', async () => {
      const text = JSON.stringify(getPreset(), null, 2);
      els.jsonIo.value = text;
      try {
        await navigator.clipboard.writeText(text);
        setStatus('Current preset JSON copied to clipboard.');
      } catch (_err) {
        setStatus('Exported current preset JSON below.');
      }
    });

    els.btnExportAll.addEventListener('click', () => {
      const text = JSON.stringify({ presets: state.presets }, null, 2);
      els.jsonIo.value = text;
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'xpad-presets.json';
      a.click();
      URL.revokeObjectURL(url);
      setStatus('Downloaded xpad-presets.json.');
    });

    els.fileImport.addEventListener('change', async () => {
      const file = els.fileImport.files && els.fileImport.files[0];
      if (!file) return;
      els.jsonIo.value = await file.text();
      els.fileImport.value = '';
      setStatus('Loaded JSON file — click "Import Pasted JSON" to apply.');
    });

    els.btnImportJson.addEventListener('click', async () => {
      try {
        const imported = Storage.parseImportedPresets(els.jsonIo.value);
        state.presets.push(...imported);
        state.activePresetId = imported[0].id;
        await persist(`Imported ${imported.length} preset(s).`);
        renderAll();
      } catch (err) {
        setStatus('Import error: ' + err.message);
      }
    });

    els.btnResetDefaults.addEventListener('click', async () => {
      state = Defaults.clonePreset(Defaults.DEFAULT_STATE);
      await persist('Reset all presets to factory defaults.');
      renderAll();
    });

    // Global capture listener inside popup modal
    window.addEventListener('keydown', (e) => {
      if (!activeCaptureTarget) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        closeCapture();
        setStatus('Key capture cancelled.');
        return;
      }
      commitCapturedCode(e.code);
    }, true);

    els.captureModal.addEventListener('mousedown', (e) => {
      if (!activeCaptureTarget) return;
      e.preventDefault();
      e.stopPropagation();
      commitCapturedCode('Mouse' + e.button);
    });

    els.captureModal.addEventListener('contextmenu', (e) => {
      if (activeCaptureTarget) e.preventDefault();
    });

    els.captureModal.addEventListener('wheel', (e) => {
      if (!activeCaptureTarget) return;
      e.preventDefault();
      commitCapturedCode(e.deltaY < 0 ? 'WheelUp' : 'WheelDown');
    }, { passive: false });
  }

  async function init() {
    state = await Storage.loadState();
    bindEvents();
    renderAll();
    setStatus(`Active: ${getPreset().name}`);
    checkAndSyncActiveTab();

    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (localSaveDepth > 0) return;
        if (areaName !== 'local' && areaName !== 'sync') return;
        const ch = changes[Storage.STORAGE_KEY];
        if (ch && ch.newValue) {
          state = Storage.normalizeState(ch.newValue);
          renderAll();
          checkAndSyncActiveTab();
        }
      });
    }
  }

  init();
})();
