/* global chrome, XPadDefaults, XPadStorage */
(function () {
  'use strict';

  const Defaults = window.XPadDefaults;
  const Storage = window.XPadStorage;
  const api = window.__xpadTesterApi;

  const badgeEl = document.getElementById('tester-preset-badge');
  const controllerSelect = document.getElementById('tester-controller-select');
  const buttonsHeading = document.getElementById('buttons-heading');
  const toggleBtn = document.getElementById('btn-toggle-active');
  const lockBtn = document.getElementById('btn-lock-arena');
  const arena = document.getElementById('pointer-arena');
  const arenaStatus = document.getElementById('arena-status');
  const dotLeft = document.getElementById('dot-left');
  const dotRight = document.getElementById('dot-right');
  const readoutLeft = document.getElementById('readout-left');
  const readoutRight = document.getElementById('readout-right');
  const buttonsGrid = document.getElementById('buttons-grid');
  const rawJson = document.getElementById('raw-json');

  let state = null;
  const buttonCells = [];

  for (const ct of Object.values(Defaults.CONTROLLER_TYPES)) {
    const opt = document.createElement('option');
    opt.value = ct.id;
    opt.textContent = ct.label;
    controllerSelect.appendChild(opt);
  }

  for (const def of Defaults.BUTTON_DEFS) {
    const cell = document.createElement('div');
    cell.className = 'btn-cell';
    cell.innerHTML = `<span class="btn-label">${def.id}</span><span>#${def.index}</span>`;
    buttonsGrid.appendChild(cell);
    buttonCells.push(cell);
  }

  function applyState(next) {
    state = next;
    const preset = Storage.getActivePreset(state);
    const cType = preset.controllerType || 'xbox360';
    const meta = Defaults.getControllerMeta(cType);
    const isPS = Defaults.isPlayStationType(cType);

    badgeEl.textContent = `Preset: ${preset.name}`;
    controllerSelect.value = cType;
    buttonsHeading.textContent = isPS
      ? `${meta.label} — 18-Button State`
      : `${meta.label} — 17-Button State`;

    Defaults.BUTTON_DEFS.forEach((def, idx) => {
      const cell = buttonCells[idx];
      if (!cell) return;
      cell.style.display = (def.psOnly && !isPS) ? 'none' : 'flex';
      const labelSpan = cell.querySelector('.btn-label');
      if (labelSpan) {
        labelSpan.textContent = Defaults.getButtonLabel(def, cType);
      }
    });

    toggleBtn.textContent = state.enabled ? 'Disable Virtual Gamepad' : 'Enable Virtual Gamepad';
    toggleBtn.classList.toggle('primary', state.enabled);

    const mouseOn = Boolean(preset.mouse && preset.mouse.enabled);
    lockBtn.disabled = !state.enabled || !mouseOn;
    lockBtn.textContent = mouseOn
      ? `Lock Mouse (${Defaults.formatKeyCode(preset.toggleKey || 'F8')})`
      : 'Mouse Aim Off in Preset';

    if (api) {
      api.applyConfig({
        enabled: state.enabled,
        preset
      });
    }
  }

  async function init() {
    const loaded = await Storage.loadState();
    applyState(loaded);

    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' && areaName !== 'sync') return;
        if (changes[Storage.STORAGE_KEY] && changes[Storage.STORAGE_KEY].newValue) {
          applyState(Storage.normalizeState(changes[Storage.STORAGE_KEY].newValue));
        }
      });
    }
  }

  toggleBtn.addEventListener('click', async () => {
    if (!state) return;
    state.enabled = !state.enabled;
    state = await Storage.saveState(state);
    applyState(state);
  });

  controllerSelect.addEventListener('change', async () => {
    if (!state) return;
    const preset = Storage.getActivePreset(state);
    preset.controllerType = controllerSelect.value;
    state = await Storage.saveState(state);
    applyState(state);
  });

  function requestArenaLock() {
    if (api) api.requestStreamPointerLock(arena);
  }

  lockBtn.addEventListener('click', requestArenaLock);
  arena.addEventListener('click', requestArenaLock);

  document.addEventListener('pointerlockchange', () => {
    const locked = Boolean(document.pointerLockElement);
    arena.classList.toggle('locked', locked);
    arenaStatus.innerHTML = locked
      ? '<strong>Mouse Locked!</strong> Move mouse to steer Right Stick. Press <strong>Esc</strong> to unlock.'
      : 'Click here (or press <strong>F8</strong>) to lock mouse and test Right Stick aiming.<br />Press <strong>Esc</strong> anytime to unlock cursor.';
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.channel !== 'xpad-virtual-gamepad') return;
    if (event.data.source === 'main' && event.data.type === 'XPAD_TOGGLE_ENABLED' && state) {
      state.enabled = Boolean(event.data.payload && event.data.payload.enabled);
      Storage.saveState(state).then(applyState);
    }
  });

  function renderFrame() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[0] ? pads[0] : null;

    if (!pad) {
      rawJson.textContent = 'Virtual gamepad is currently OFF (navigator.getGamepads()[0] === null).';
      buttonCells.forEach((c) => c.classList.remove('active'));
      dotLeft.style.left = '50%';
      dotLeft.style.top = '50%';
      dotRight.style.left = '50%';
      dotRight.style.top = '50%';
    } else {
      const lx = pad.axes[0] || 0;
      const ly = pad.axes[1] || 0;
      const rx = pad.axes[2] || 0;
      const ry = pad.axes[3] || 0;

      dotLeft.style.left = `${50 + lx * 42}%`;
      dotLeft.style.top = `${50 + ly * 42}%`;
      dotRight.style.left = `${50 + rx * 42}%`;
      dotRight.style.top = `${50 + ry * 42}%`;

      readoutLeft.textContent = `X: ${lx.toFixed(3)}  Y: ${ly.toFixed(3)}`;
      readoutRight.textContent = `X: ${rx.toFixed(3)}  Y: ${ry.toFixed(3)}`;

      const activeNames = [];
      const activePreset = state ? Storage.getActivePreset(state) : null;
      const cType = activePreset ? activePreset.controllerType : 'xbox360';
      pad.buttons.forEach((btn, idx) => {
        const isDown = Boolean(btn && btn.pressed);
        if (buttonCells[idx]) buttonCells[idx].classList.toggle('active', isDown);
        if (isDown && Defaults.BUTTON_DEFS[idx]) {
          activeNames.push(Defaults.getButtonLabel(Defaults.BUTTON_DEFS[idx], cType));
        }
      });

      rawJson.textContent = JSON.stringify({
        id: pad.id,
        index: pad.index,
        connected: pad.connected,
        mapping: pad.mapping,
        axes: pad.axes,
        pressedButtons: activeNames
      }, null, 2);
    }

    requestAnimationFrame(renderFrame);
  }

  window.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.code === 'F9' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      if (typeof chrome !== 'undefined' && chrome.runtime) {
        chrome.runtime.sendMessage({ type: 'XPAD_OPEN_POPUP' }).catch(() => {});
      }
    }
  }, true);

  init();
  requestAnimationFrame(renderFrame);
})();
