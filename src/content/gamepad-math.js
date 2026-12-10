(function (root) {
  'use strict';

  const Defaults = typeof require === 'function'
    ? require('../shared/defaults.js')
    : root.XPadDefaults;

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function computeDigitalStick(up, down, left, right) {
    let x = (right ? 1 : 0) - (left ? 1 : 0);
    let y = (down ? 1 : 0) - (up ? 1 : 0);
    if (x !== 0 && y !== 0) {
      x *= Math.SQRT1_2;
      y *= Math.SQRT1_2;
    }
    return { x, y };
  }

  function createMouseStickMapper() {
    let pendingDx = 0;
    let pendingDy = 0;
    let smoothX = 0;
    let smoothY = 0;
    const out = { x: 0, y: 0 };

    return {
      addDelta(dx, dy) {
        if (Number.isFinite(dx)) pendingDx += dx;
        if (Number.isFinite(dy)) pendingDy += dy;
      },

      reset() {
        pendingDx = 0;
        pendingDy = 0;
        smoothX = 0;
        smoothY = 0;
        out.x = 0;
        out.y = 0;
      },

      step(mouseConfig, dtMs, adsActive) {
        const cfg = mouseConfig || Defaults.DEFAULT_MOUSE_SETTINGS;
        const enabled = cfg.enabled !== undefined ? cfg.enabled : Defaults.DEFAULT_MOUSE_SETTINGS.enabled;

        const dx = pendingDx;
        const dy = pendingDy;
        pendingDx = 0;
        pendingDy = 0;

        if (!enabled) {
          smoothX = 0;
          smoothY = 0;
          out.x = 0;
          out.y = 0;
          return out;
        }

        const dtFactor = clamp((Number.isFinite(dtMs) ? dtMs : 16.67) / 16.67, 0.25, 3.0);
        const maxDelta = Math.max(10, Number(cfg.maxDeltaPx) || 80);
        const adsMul = adsActive ? clamp(cfg.adsScale !== undefined ? cfg.adsScale : 1.0, 0.25, 2.0) : 1.0;
        const sensX = (cfg.sensitivityX !== undefined ? cfg.sensitivityX : Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityX) * adsMul;
        const sensY = (cfg.sensitivityY !== undefined ? cfg.sensitivityY : Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityY) * adsMul;

        const vx = (dx / dtFactor) * sensX / maxDelta;
        const vy = (dy / dtFactor) * sensY / maxDelta;

        const mag = Math.hypot(vx, vy);
        let targetX = 0;
        let targetY = 0;

        if (mag > 1e-4) {
          const clampedMag = Math.min(1.0, mag);
          const curve = cfg.curve !== undefined ? cfg.curve : Defaults.DEFAULT_MOUSE_SETTINGS.curve;
          const deadzone = cfg.deadzone !== undefined ? cfg.deadzone : Defaults.DEFAULT_MOUSE_SETTINGS.deadzone;
          const curved = Math.pow(clampedMag, curve);
          const dz = clamp(deadzone, 0, 0.45);
          const outMag = dz + (1.0 - dz) * curved;
          targetX = (vx / mag) * outMag;
          targetY = (vy / mag) * outMag * (cfg.invertY ? -1 : 1);
        }

        const rawSmooth = cfg.smoothing !== undefined ? cfg.smoothing : Defaults.DEFAULT_MOUSE_SETTINGS.smoothing;
        const smoothing = clamp(rawSmooth, 0, 0.85);
        const alpha = 1.0 - Math.pow(smoothing, dtFactor);

        smoothX += (targetX - smoothX) * alpha;
        smoothY += (targetY - smoothY) * alpha;

        if (targetX === 0 && targetY === 0 && Math.hypot(smoothX, smoothY) < 0.008) {
          smoothX = 0;
          smoothY = 0;
        }

        const outNorm = Math.hypot(smoothX, smoothY);
        if (outNorm > 1.0) {
          smoothX /= outNorm;
          smoothY /= outNorm;
        }

        out.x = clamp(smoothX, -1, 1);
        out.y = clamp(smoothY, -1, 1);
        return out;
      }
    };
  }

  function createButtonObject(active) {
    const val = active ? 1.0 : 0.0;
    if (typeof GamepadButton === 'function' && GamepadButton.prototype) {
      const btn = Object.create(GamepadButton.prototype);
      Object.defineProperties(btn, {
        pressed: { value: active, enumerable: true, configurable: true },
        touched: { value: active, enumerable: true, configurable: true },
        value: { value: val, enumerable: true, configurable: true }
      });
      return btn;
    }
    return { pressed: active, touched: active, value: val };
  }

  function isAnyBoundPressed(pressedSet, bindings, bindingId) {
    const codes = bindings[bindingId];
    if (!Array.isArray(codes)) return false;
    for (let i = 0; i < codes.length; i++) {
      if (pressedSet.has(codes[i])) return true;
    }
    return false;
  }

  function computeGamepadState(stateInput) {
    const pressedSet = stateInput.pressedSet || new Set();
    const bindings = stateInput.bindings || {};
    const mouseStick = stateInput.mouseStick || { x: 0, y: 0 };
    const connected = typeof stateInput.connected === 'boolean' ? stateInput.connected : true;
    const controllerMeta = Defaults.getControllerMeta(stateInput.controllerType);

    const leftStick = computeDigitalStick(
      isAnyBoundPressed(pressedSet, bindings, 'LeftStickUp'),
      isAnyBoundPressed(pressedSet, bindings, 'LeftStickDown'),
      isAnyBoundPressed(pressedSet, bindings, 'LeftStickLeft'),
      isAnyBoundPressed(pressedSet, bindings, 'LeftStickRight')
    );

    const rightKeyStick = computeDigitalStick(
      isAnyBoundPressed(pressedSet, bindings, 'RightStickUp'),
      isAnyBoundPressed(pressedSet, bindings, 'RightStickDown'),
      isAnyBoundPressed(pressedSet, bindings, 'RightStickLeft'),
      isAnyBoundPressed(pressedSet, bindings, 'RightStickRight')
    );

    let rx = rightKeyStick.x + mouseStick.x;
    let ry = rightKeyStick.y + mouseStick.y;
    const rMag = Math.hypot(rx, ry);
    if (rMag > 1.0) {
      rx /= rMag;
      ry /= rMag;
    }

    const lx = roundAxis(leftStick.x);
    const ly = roundAxis(leftStick.y);
    const rxRounded = roundAxis(rx);
    const ryRounded = roundAxis(ry);

    let buttonMask = 0;
    const buttonCount = controllerMeta.buttonCount;
    for (let i = 0; i < buttonCount; i++) {
      if (isAnyBoundPressed(pressedSet, bindings, Defaults.BUTTON_DEFS[i].id)) {
        buttonMask |= (1 << i);
      }
    }

    const signature = `${controllerMeta.id}|${connected ? 1 : 0}|${lx},${ly},${rxRounded},${ryRounded}|${buttonMask}`;

    return {
      controllerMeta,
      connected,
      axes: [lx, ly, rxRounded, ryRounded],
      buttonCount,
      buttonMask,
      signature
    };
  }

  function buildGamepadSnapshotFromState(computed, timestamp) {
    const buttonsList = new Array(computed.buttonCount);
    for (let i = 0; i < computed.buttonCount; i++) {
      buttonsList[i] = createButtonObject(Boolean(computed.buttonMask & (1 << i)));
    }
    const buttons = Object.freeze(buttonsList);
    const axes = Object.freeze(computed.axes);
    const actuator = {
      type: 'dual-rumble',
      playEffect: function () { return Promise.resolve('complete'); },
      reset: function () { return Promise.resolve('complete'); }
    };

    if (typeof Gamepad === 'function' && Gamepad.prototype) {
      const gp = Object.create(Gamepad.prototype);
      Object.defineProperties(gp, {
        id: { value: computed.controllerMeta.gamepadId, enumerable: true, configurable: true },
        index: { value: 0, enumerable: true, configurable: true },
        connected: { value: computed.connected, enumerable: true, configurable: true },
        mapping: { value: 'standard', enumerable: true, configurable: true },
        timestamp: { value: timestamp, enumerable: true, configurable: true },
        axes: { value: axes, enumerable: true, configurable: true },
        buttons: { value: buttons, enumerable: true, configurable: true },
        vibrationActuator: { value: actuator, enumerable: true, configurable: true }
      });
      return gp;
    }

    return {
      id: computed.controllerMeta.gamepadId,
      index: 0,
      connected: computed.connected,
      mapping: 'standard',
      timestamp,
      axes,
      buttons,
      vibrationActuator: actuator
    };
  }

  function buildGamepadSnapshot(stateInput) {
    const computed = computeGamepadState(stateInput);
    const timestamp = typeof stateInput.timestamp === 'number' ? stateInput.timestamp : 0;
    return buildGamepadSnapshotFromState(computed, timestamp);
  }

  function roundAxis(v) {
    const c = clamp(v, -1, 1);
    return Math.abs(c) < 1e-4 ? 0 : Math.round(c * 10000) / 10000;
  }

  function normalizeMouseButtonCode(button) {
    if (typeof button !== 'number' || button < 0 || button > 4) return null;
    return 'Mouse' + button;
  }

  const exportsObj = {
    clamp,
    computeDigitalStick,
    createMouseStickMapper,
    computeGamepadState,
    buildGamepadSnapshotFromState,
    buildGamepadSnapshot,
    normalizeMouseButtonCode
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XPadMath = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
