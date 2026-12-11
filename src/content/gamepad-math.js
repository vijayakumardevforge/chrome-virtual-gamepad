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
    let clockMs = 0;
    const windowSamples = [];
    let velX = 0;
    let velY = 0;
    let smoothX = 0;
    let smoothY = 0;
    let idleMs = 0;
    const out = { x: 0, y: 0 };

    return {
      addDelta(dx, dy) {
        if (Number.isFinite(dx)) pendingDx += dx;
        if (Number.isFinite(dy)) pendingDy += dy;
      },

      reset() {
        pendingDx = 0;
        pendingDy = 0;
        clockMs = 0;
        windowSamples.length = 0;
        velX = 0;
        velY = 0;
        smoothX = 0;
        smoothY = 0;
        idleMs = 0;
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
          windowSamples.length = 0;
          velX = 0;
          velY = 0;
          smoothX = 0;
          smoothY = 0;
          idleMs = 0;
          out.x = 0;
          out.y = 0;
          return out;
        }

        const clampedDt = clamp(Number.isFinite(dtMs) ? dtMs : 16.67, 2.0, 50.0);
        const dtFactor = clampedDt / 16.67;
        clockMs += clampedDt;

        const maxDelta = Math.max(10, Number(cfg.maxDeltaPx) || 80);
        const adsMul = adsActive ? clamp(cfg.adsScale !== undefined ? cfg.adsScale : 1.0, 0.25, 2.0) : 1.0;
        const sensX = (cfg.sensitivityX !== undefined ? cfg.sensitivityX : Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityX) * adsMul;
        const sensY = (cfg.sensitivityY !== undefined ? cfg.sensitivityY : Defaults.DEFAULT_MOUSE_SETTINGS.sensitivityY) * adsMul;

        const rawSmooth = cfg.smoothing !== undefined ? cfg.smoothing : Defaults.DEFAULT_MOUSE_SETTINGS.smoothing;
        const smoothing = clamp(rawSmooth, 0, 0.85);
        const rawPersist = cfg.persistence !== undefined
          ? cfg.persistence
          : (cfg.smoothing === 0 ? 0 : Defaults.DEFAULT_MOUSE_SETTINGS.persistence);
        const persistence = clamp(rawPersist, 0, 0.85);

        const holdMs = persistence * 85;
        const windowMs = (persistence <= 0.01 && smoothing <= 0.01) ? 0 : (18 + persistence * 55);

        const instVx = (dx / dtFactor) * sensX / maxDelta;
        const instVy = (dy / dtFactor) * sensY / maxDelta;
        const hasInput = Math.hypot(dx, dy) > 1e-3;

        if (windowMs > 0) {
          if (hasInput) {
            windowSamples.push({ vx: instVx, vy: instVy, dt: clampedDt, t: clockMs });
          }
          while (windowSamples.length > 0 && (clockMs - windowSamples[0].t > windowMs || windowSamples.length > 32)) {
            windowSamples.shift();
          }
        } else {
          windowSamples.length = 0;
        }

        if (hasInput) {
          idleMs = 0;
          if (windowSamples.length <= 1 || windowMs <= 0) {
            velX = instVx;
            velY = instVy;
          } else {
            let sumVx = 0;
            let sumVy = 0;
            let sumW = 0;
            for (let i = 0; i < windowSamples.length; i++) {
              const s = windowSamples[i];
              const age = clockMs - s.t;
              const w = (1.0 - 0.55 * clamp(age / windowMs, 0, 1)) * (s.dt / 16.67);
              sumVx += s.vx * w;
              sumVy += s.vy * w;
              sumW += w;
            }
            const winVx = sumW > 0 ? (sumVx / sumW) : instVx;
            const winVy = sumW > 0 ? (sumVy / sumW) : instVy;
            const instMag = Math.hypot(instVx, instVy);
            const winMag = Math.hypot(winVx, winVy);

            // Fast attack on sudden flicks, smooth sliding average during steady aim/circles
            if (instMag > winMag * 1.25) {
              const attack = clamp(0.75 - smoothing * 0.35, 0.35, 0.85);
              velX = winVx + (instVx - winVx) * attack;
              velY = winVy + (instVy - winVy) * attack;
            } else {
              velX = winVx;
              velY = winVy;
            }
          }
        } else {
          idleMs += clampedDt;
          if (persistence <= 0.01 && smoothing <= 0.01) {
            velX = 0;
            velY = 0;
          } else if (idleMs <= holdMs) {
            const holdDecay = Math.pow(0.93, dtFactor);
            velX *= holdDecay;
            velY *= holdDecay;
          } else {
            windowSamples.length = 0;
            const releaseFactor = Math.pow(Math.max(0.22, smoothing * 0.80), dtFactor);
            velX *= releaseFactor;
            velY *= releaseFactor;
          }
        }

        const mag = Math.hypot(velX, velY);
        let targetX = 0;
        let targetY = 0;

        if (mag > 1e-4) {
          const clampedMag = Math.min(1.0, mag);
          const curve = cfg.curve !== undefined ? cfg.curve : Defaults.DEFAULT_MOUSE_SETTINGS.curve;
          const deadzone = cfg.deadzone !== undefined ? cfg.deadzone : Defaults.DEFAULT_MOUSE_SETTINGS.deadzone;
          const curved = Math.pow(clampedMag, curve);
          const dz = clamp(deadzone, 0, 0.45);
          const dzRamp = Math.min(1.0, mag / 0.025);
          const outMag = dz * dzRamp + (1.0 - dz) * curved;
          targetX = (velX / mag) * outMag;
          targetY = (velY / mag) * outMag * (cfg.invertY ? -1 : 1);
        }

        const outAlpha = (smoothing <= 0.01 && persistence <= 0.01)
          ? 1.0
          : clamp(1.0 - Math.pow(smoothing * 0.65, dtFactor), 0.28, 1.0);

        smoothX += (targetX - smoothX) * outAlpha;
        smoothY += (targetY - smoothY) * outAlpha;

        if (!hasInput && idleMs > holdMs && Math.hypot(smoothX, smoothY) < 0.006) {
          velX = 0;
          velY = 0;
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
