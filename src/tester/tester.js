/* global chrome, XPadDefaults, XPadStorage, XPadCalibrator */
(function () {
  'use strict';

  const Defaults = window.XPadDefaults;
  const Storage = window.XPadStorage;
  const Calibrator = window.XPadCalibrator;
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
  const trailLeft = document.getElementById('trail-left');
  const trailRight = document.getElementById('trail-right');
  const btnClearTrail = document.getElementById('btn-clear-trail');
  const readoutLeft = document.getElementById('readout-left');
  const readoutRight = document.getElementById('readout-right');
  const buttonsGrid = document.getElementById('buttons-grid');
  const rawJson = document.getElementById('raw-json');

  // Calibration elements
  const calPanel = document.getElementById('cal-panel');
  const btnCalStart = document.getElementById('btn-cal-start');
  const btnCalCancel = document.getElementById('btn-cal-cancel');
  const btnCalUndo = document.getElementById('btn-cal-undo');
  const calStage = document.getElementById('cal-stage');
  const calArrowBadge = document.getElementById('cal-arrow-badge');
  const calInstruction = document.getElementById('cal-instruction');
  const calSubtext = document.getElementById('cal-subtext');
  const calProgressBar = document.getElementById('cal-progress-bar');
  const calStepLabel = document.getElementById('cal-step-label');
  const calLiveHz = document.getElementById('cal-live-hz');
  const calLiveSpeed = document.getElementById('cal-live-speed');
  const calResults = document.getElementById('cal-results');
  const calResSummary = document.getElementById('cal-res-summary');
  const calResApplied = document.getElementById('cal-res-applied');

  const CAL_PHASES = [
    {
      id: 'horizontal',
      title: 'Step 1/4: Swipe Left & Right Steadily',
      sub: 'Move your mouse smoothly back and forth horizontally like looking left and right.',
      arrow: '← →',
      modeClass: 'mode-horizontal',
      durationMs: 3000
    },
    {
      id: 'vertical',
      title: 'Step 2/4: Move Up & Down Smoothly',
      sub: 'Move your mouse vertically up and down to calibrate pitch sensitivity.',
      arrow: '↑ ↓',
      modeClass: 'mode-vertical',
      durationMs: 2800
    },
    {
      id: 'flick',
      title: 'Step 3/4: Do 2–3 Quick Turn Flicks!',
      sub: 'Swipe fast horizontally like a quick 180° turn so peak speed maps cleanly to 100% stick.',
      arrow: '⚡ →',
      modeClass: 'mode-flick',
      durationMs: 2800
    },
    {
      id: 'precision',
      title: 'Step 4/4: Slow Precision Tracking',
      sub: 'Move slowly in small circles as if tracking a distant target.',
      arrow: '◎',
      modeClass: 'mode-precision',
      durationMs: 2600
    }
  ];

  let state = null;
  const buttonCells = [];

  let calRunning = false;
  let calPhaseIdx = 0;
  let calPhaseStart = 0;
  let calSamples = [];
  let calTimerId = null;
  let prevMouseBackup = null;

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

  function renderKvGrid(container, items) {
    container.innerHTML = '';
    for (const [k, v] of items) {
      const el = document.createElement('div');
      el.className = 'cal-kv';
      const span = document.createElement('span');
      span.textContent = k;
      const strong = document.createElement('strong');
      strong.textContent = v;
      el.appendChild(span);
      el.appendChild(strong);
      container.appendChild(el);
    }
  }

  function setCalibrationVisual(phase, progressPct) {
    calArrowBadge.className = 'cal-arrow-badge ' + (phase ? phase.modeClass : '');
    if (phase) {
      calArrowBadge.textContent = phase.arrow;
      calInstruction.textContent = phase.title;
      calSubtext.textContent = phase.sub;
      calStepLabel.textContent = `Step ${calPhaseIdx + 1} / ${CAL_PHASES.length}`;
    }
    calProgressBar.style.width = `${Math.min(100, Math.max(0, progressPct))}%`;
  }

  function stopCalibrationUi(unlockPointer) {
    calRunning = false;
    if (calTimerId) {
      clearInterval(calTimerId);
      calTimerId = null;
    }
    if (api && typeof api.onMouseDelta === 'function') {
      api.onMouseDelta(null);
    }
    calStage.classList.remove('active');
    btnCalStart.classList.remove('hidden');
    btnCalCancel.classList.add('hidden');
    if (unlockPointer && document.pointerLockElement && document.exitPointerLock) {
      try { document.exitPointerLock(); } catch (_err) {}
    }
  }

  async function finishCalibration(samplesToAnalyze) {
    stopCalibrationUi(true);
    try {
      const result = Calibrator.analyzeCalibration(samplesToAnalyze);
      const preset = Storage.getActivePreset(state);
      prevMouseBackup = JSON.parse(JSON.stringify(preset.mouse));

      Object.assign(preset.mouse, result.recommendedMouse);
      state.lastCalibration = {
        estimatedHz: result.metrics.estimatedHz,
        p95FramePx: result.metrics.p95FramePx,
        speedTier: result.metrics.speedTier
      };
      state = await Storage.saveState(state);
      applyState(state);

      calArrowBadge.className = 'cal-arrow-badge';
      calArrowBadge.textContent = '✓';
      calInstruction.textContent = `Calibrated & Applied to "${preset.name}"!`;
      calSubtext.textContent = 'Your Right Stick sensitivity has been tuned and saved automatically. Test it in the arena below or click Undo to revert.';
      calStepLabel.textContent = 'Complete';
      calProgressBar.style.width = '100%';
      calLiveHz.textContent = `Polling: ${result.metrics.estimatedHz} Hz`;
      calLiveSpeed.textContent = `Peak: ${result.metrics.p95FramePx} px/frame`;

      renderKvGrid(calResSummary, [
        ['Speed Class', result.metrics.speedTier.split('/')[0].trim()],
        ['Polling Rate', `${result.metrics.estimatedHz} Hz`],
        ['Peak (P95)', `${result.metrics.p95FramePx} px/f`],
        ['Avg Speed', `${result.metrics.avgSpeedPxSec} px/s`]
      ]);

      renderKvGrid(calResApplied, [
        ['Sens X', result.recommendedMouse.sensitivityX.toFixed(2)],
        ['Sens Y', result.recommendedMouse.sensitivityY.toFixed(2)],
        ['ADS Scale', `${result.recommendedMouse.adsScale.toFixed(2)}x`],
        ['Deadzone', result.recommendedMouse.deadzone.toFixed(2)],
        ['Curve', result.recommendedMouse.curve.toFixed(2)],
        ['Smoothing', result.recommendedMouse.smoothing.toFixed(2)],
        ['Persistence', result.recommendedMouse.persistence.toFixed(2)]
      ]);

      calResults.classList.remove('hidden');
      btnCalUndo.classList.remove('hidden');
      return result;
    } catch (err) {
      calArrowBadge.className = 'cal-arrow-badge';
      calArrowBadge.textContent = '!';
      calInstruction.textContent = 'Calibration Needs More Movement';
      calSubtext.textContent = err.message;
      calStepLabel.textContent = 'Incomplete';
      calProgressBar.style.width = '0%';
      return null;
    }
  }

  async function startCalibration() {
    if (!state || calRunning) return;
    if (!state.enabled) {
      state.enabled = true;
    }
    const preset = Storage.getActivePreset(state);
    if (!preset.mouse.enabled) {
      preset.mouse.enabled = true;
    }
    state = await Storage.saveState(state);
    applyState(state);

    calRunning = true;
    calPhaseIdx = 0;
    calSamples = [];
    calResults.classList.add('hidden');
    btnCalStart.classList.add('hidden');
    btnCalCancel.classList.remove('hidden');
    calStage.classList.add('active');

    const totalDuration = CAL_PHASES.reduce((sum, p) => sum + p.durationMs, 0);
    let elapsedTotal = 0;
    calPhaseStart = performance.now();
    setCalibrationVisual(CAL_PHASES[0], 0);

    if (api && typeof api.onMouseDelta === 'function') {
      api.onMouseDelta((dx, dy, tMs) => {
        if (!calRunning) return;
        const phase = CAL_PHASES[calPhaseIdx];
        calSamples.push({ dx, dy, tMs, phase: phase.id });

        // Visual directional feedback nudge on the arrow badge
        const nudgeX = Math.max(-18, Math.min(18, dx * 0.45));
        const nudgeY = Math.max(-10, Math.min(10, dy * 0.45));
        calArrowBadge.style.transform = `translate(${nudgeX}px, ${nudgeY}px)`;
      });
    }

    if (api) {
      api.requestStreamPointerLock(calStage);
    }

    calTimerId = setInterval(() => {
      if (!calRunning) return;
      const now = performance.now();
      const phase = CAL_PHASES[calPhaseIdx];
      const phaseElapsed = now - calPhaseStart;

      // Update live telemetry pills from recent samples
      const recent = calSamples.slice(-40);
      if (recent.length >= 6) {
        const hz = Calibrator.estimatePollingRateHz(recent);
        const spanSec = Math.max(0.05, (recent[recent.length - 1].tMs - recent[0].tMs) / 1000);
        const dist = recent.reduce((acc, s) => acc + Math.hypot(s.dx, s.dy), 0);
        calLiveHz.textContent = `Polling: ~${hz} Hz`;
        calLiveSpeed.textContent = `Speed: ${Math.round(dist / spanSec)} px/s`;
      }

      if (phaseElapsed >= phase.durationMs) {
        elapsedTotal += phase.durationMs;
        calPhaseIdx++;
        if (calPhaseIdx >= CAL_PHASES.length) {
          finishCalibration(calSamples);
          return;
        }
        calPhaseStart = now;
      }

      const overallPct = ((elapsedTotal + (now - calPhaseStart)) / totalDuration) * 100;
      setCalibrationVisual(CAL_PHASES[calPhaseIdx], overallPct);
    }, 60);
  }

  btnCalStart.addEventListener('click', startCalibration);

  btnCalCancel.addEventListener('click', () => {
    stopCalibrationUi(true);
    calArrowBadge.className = 'cal-arrow-badge';
    calArrowBadge.textContent = '↔';
    calInstruction.textContent = 'Calibration Cancelled';
    calSubtext.textContent = 'Click Start Arrow Calibration whenever you are ready.';
    calStepLabel.textContent = 'Cancelled';
    calProgressBar.style.width = '0%';
  });

  btnCalUndo.addEventListener('click', async () => {
    if (!state || !prevMouseBackup) return;
    const preset = Storage.getActivePreset(state);
    Object.assign(preset.mouse, prevMouseBackup);
    prevMouseBackup = null;
    state = await Storage.saveState(state);
    applyState(state);
    btnCalUndo.classList.add('hidden');
    calInstruction.textContent = 'Restored Previous Mouse Settings';
  });

  async function init() {
    const loaded = await Storage.loadState();
    applyState(loaded);

    if (location.search.includes('calibrate=1')) {
      calPanel.classList.add('highlight');
    }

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
    arena.classList.toggle('locked', locked && !calRunning);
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

  const ctxLeft = trailLeft.getContext('2d');
  const ctxRight = trailRight.getContext('2d');
  let prevL = null;
  let prevR = null;

  function clearTrails() {
    ctxLeft.clearRect(0, 0, trailLeft.width, trailLeft.height);
    ctxRight.clearRect(0, 0, trailRight.width, trailRight.height);
    prevL = null;
    prevR = null;
  }

  btnClearTrail.addEventListener('click', clearTrails);

  function drawTrailStep(ctx, prevPt, xNorm, yNorm, color) {
    const cx = 68 + xNorm * 57;
    const cy = 68 + yNorm * 57;
    if (prevPt && (Math.abs(cx - prevPt.x) > 0.25 || Math.abs(cy - prevPt.y) > 0.25)) {
      ctx.beginPath();
      ctx.moveTo(prevPt.x, prevPt.y);
      ctx.lineTo(cx, cy);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    return { x: cx, y: cy };
  }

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
      prevL = null;
      prevR = null;
    } else {
      const lx = pad.axes[0] || 0;
      const ly = pad.axes[1] || 0;
      const rx = pad.axes[2] || 0;
      const ry = pad.axes[3] || 0;

      dotLeft.style.left = `${50 + lx * 42}%`;
      dotLeft.style.top = `${50 + ly * 42}%`;
      dotRight.style.left = `${50 + rx * 42}%`;
      dotRight.style.top = `${50 + ry * 42}%`;

      prevL = drawTrailStep(ctxLeft, prevL, lx, ly, 'rgba(245, 158, 11, 0.85)');
      prevR = drawTrailStep(ctxRight, prevR, rx, ry, 'rgba(245, 158, 11, 0.85)');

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
    if (e.shiftKey && (e.code === 'F9' || e.key === 'F9') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      if (typeof chrome !== 'undefined' && chrome.runtime) {
        chrome.runtime.sendMessage({ type: 'XPAD_OPEN_POPUP' }).catch(() => {});
      }
    }
  }, true);

  // Expose helper for automated E2E calibration verification
  window.__xpadCalibrateTest = {
    analyzeAndApply: (samples) => finishCalibration(samples)
  };

  init();
  requestAnimationFrame(renderFrame);
})();
