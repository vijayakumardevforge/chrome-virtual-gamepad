(function (root) {
  'use strict';

  const CONTROLLER_TYPES = {
    xbox360: {
      id: 'xbox360',
      label: 'Xbox 360 (XInput)',
      shortLabel: 'Xbox',
      gamepadId: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)',
      buttonCount: 17
    },
    dualsense: {
      id: 'dualsense',
      label: 'PlayStation 5 (DualSense)',
      shortLabel: 'PS5',
      gamepadId: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      buttonCount: 18
    },
    dualshock4: {
      id: 'dualshock4',
      label: 'PlayStation 4 (DualShock 4)',
      shortLabel: 'PS4',
      gamepadId: 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)',
      buttonCount: 18
    }
  };

  const BUTTON_DEFS = [
    { index: 0, id: 'A', label: 'A', psLabel: 'Cross (✕)', group: 'face' },
    { index: 1, id: 'B', label: 'B', psLabel: 'Circle (◯)', group: 'face' },
    { index: 2, id: 'X', label: 'X', psLabel: 'Square (□)', group: 'face' },
    { index: 3, id: 'Y', label: 'Y', psLabel: 'Triangle (△)', group: 'face' },
    { index: 4, id: 'LB', label: 'LB', psLabel: 'L1', group: 'shoulder' },
    { index: 5, id: 'RB', label: 'RB', psLabel: 'R1', group: 'shoulder' },
    { index: 6, id: 'LT', label: 'LT (Trigger)', psLabel: 'L2 (Trigger)', group: 'shoulder' },
    { index: 7, id: 'RT', label: 'RT (Trigger)', psLabel: 'R2 (Trigger)', group: 'shoulder' },
    { index: 8, id: 'View', label: 'View / Back', psLabel: 'Create / Share', group: 'system' },
    { index: 9, id: 'Menu', label: 'Menu / Start', psLabel: 'Options', group: 'system' },
    { index: 10, id: 'LS', label: 'LS (L3 Click)', psLabel: 'L3 (Stick Click)', group: 'stick' },
    { index: 11, id: 'RS', label: 'RS (R3 Click)', psLabel: 'R3 (Stick Click)', group: 'stick' },
    { index: 12, id: 'DPadUp', label: 'D-Pad Up', psLabel: 'D-Pad Up', group: 'dpad' },
    { index: 13, id: 'DPadDown', label: 'D-Pad Down', psLabel: 'D-Pad Down', group: 'dpad' },
    { index: 14, id: 'DPadLeft', label: 'D-Pad Left', psLabel: 'D-Pad Left', group: 'dpad' },
    { index: 15, id: 'DPadRight', label: 'D-Pad Right', psLabel: 'D-Pad Right', group: 'dpad' },
    { index: 16, id: 'Xbox', label: 'Xbox Guide', psLabel: 'PS Button', group: 'system' },
    { index: 17, id: 'Touchpad', label: 'Touchpad (PS)', psLabel: 'Touchpad Click', group: 'system', psOnly: true }
  ];

  const AXIS_BINDING_DEFS = [
    { id: 'LeftStickUp', label: 'Left Stick Up' },
    { id: 'LeftStickDown', label: 'Left Stick Down' },
    { id: 'LeftStickLeft', label: 'Left Stick Left' },
    { id: 'LeftStickRight', label: 'Left Stick Right' },
    { id: 'RightStickUp', label: 'Right Stick Up (Key)' },
    { id: 'RightStickDown', label: 'Right Stick Down (Key)' },
    { id: 'RightStickLeft', label: 'Right Stick Left (Key)' },
    { id: 'RightStickRight', label: 'Right Stick Right (Key)' }
  ];

  const DEFAULT_MOUSE_SETTINGS = {
    enabled: true,
    sensitivityX: 1.4,
    sensitivityY: 1.4,
    adsScale: 1.0,
    deadzone: 0.12,
    curve: 0.85,
    smoothing: 0.25,
    persistence: 0.40,
    invertY: false,
    maxDeltaPx: 80
  };

  const BUILTIN_PRESETS = [
    {
      id: 'preset-fps',
      name: 'FPS / Action (Xbox)',
      builtIn: true,
      controllerType: 'xbox360',
      autoMatchPatterns: ['halo', 'doom', 'call-of-duty', 'battlefield', 'apex', 'fortnite'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: true,
        sensitivityX: 1.5,
        sensitivityY: 1.35,
        deadzone: 0.12,
        curve: 0.85,
        smoothing: 0.2
      }),
      bindings: {
        LeftStickUp: ['KeyW'],
        LeftStickDown: ['KeyS'],
        LeftStickLeft: ['KeyA'],
        LeftStickRight: ['KeyD'],
        RightStickUp: [],
        RightStickDown: [],
        RightStickLeft: [],
        RightStickRight: [],
        A: ['Space'],
        B: ['KeyC', 'ControlLeft'],
        X: ['KeyR'],
        Y: ['KeyE', 'Digit1'],
        LB: ['KeyQ'],
        RB: ['KeyG', 'KeyF'],
        LT: ['Mouse2'],
        RT: ['Mouse0'],
        LS: ['ShiftLeft'],
        RS: ['KeyV', 'Mouse1'],
        View: ['Tab'],
        Menu: ['KeyM', 'Escape'],
        DPadUp: ['ArrowUp'],
        DPadDown: ['ArrowDown'],
        DPadLeft: ['ArrowLeft'],
        DPadRight: ['ArrowRight'],
        Xbox: ['Backquote'],
        Touchpad: ['KeyT']
      }
    },
    {
      id: 'preset-ps5-fps',
      name: 'PS5 DualSense — FPS / Action',
      builtIn: true,
      controllerType: 'dualsense',
      autoMatchPatterns: ['dualsense', 'ps5'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: true,
        sensitivityX: 1.5,
        sensitivityY: 1.35,
        deadzone: 0.12,
        curve: 0.85,
        smoothing: 0.2
      }),
      bindings: {
        LeftStickUp: ['KeyW'],
        LeftStickDown: ['KeyS'],
        LeftStickLeft: ['KeyA'],
        LeftStickRight: ['KeyD'],
        RightStickUp: [],
        RightStickDown: [],
        RightStickLeft: [],
        RightStickRight: [],
        A: ['Space'],
        B: ['KeyC', 'ControlLeft'],
        X: ['KeyR'],
        Y: ['KeyE', 'Digit1'],
        LB: ['KeyQ'],
        RB: ['KeyG', 'KeyF'],
        LT: ['Mouse2'],
        RT: ['Mouse0'],
        LS: ['ShiftLeft'],
        RS: ['KeyV', 'Mouse1'],
        View: ['KeyP'],
        Menu: ['KeyM', 'Escape'],
        DPadUp: ['ArrowUp'],
        DPadDown: ['ArrowDown'],
        DPadLeft: ['ArrowLeft'],
        DPadRight: ['ArrowRight'],
        Xbox: ['Backquote'],
        Touchpad: ['Tab', 'KeyT']
      }
    },
    {
      id: 'preset-ps4-adventure',
      name: 'PS4 DualShock 4 — Action / Adventure',
      builtIn: true,
      controllerType: 'dualshock4',
      autoMatchPatterns: ['dualshock', 'ps4'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: true,
        sensitivityX: 1.25,
        sensitivityY: 1.15,
        deadzone: 0.14,
        curve: 0.9,
        smoothing: 0.3
      }),
      bindings: {
        LeftStickUp: ['KeyW'],
        LeftStickDown: ['KeyS'],
        LeftStickLeft: ['KeyA'],
        LeftStickRight: ['KeyD'],
        RightStickUp: [],
        RightStickDown: [],
        RightStickLeft: [],
        RightStickRight: [],
        A: ['Space'],
        B: ['ShiftLeft', 'AltLeft'],
        X: ['KeyE'],
        Y: ['KeyF'],
        LB: ['KeyQ'],
        RB: ['Mouse0'],
        LT: ['Mouse2'],
        RT: ['KeyR'],
        LS: ['KeyC'],
        RS: ['Mouse1'],
        View: ['KeyP'],
        Menu: ['KeyM'],
        DPadUp: ['ArrowUp', 'Digit1'],
        DPadDown: ['ArrowDown', 'Digit2'],
        DPadLeft: ['ArrowLeft', 'Digit3'],
        DPadRight: ['ArrowRight', 'Digit4'],
        Xbox: ['Backquote'],
        Touchpad: ['Tab']
      }
    },
    {
      id: 'preset-third-person',
      name: 'Third-Person / Adventure (Xbox)',
      builtIn: true,
      controllerType: 'xbox360',
      autoMatchPatterns: ['starfield', 'skyrim', 'fallout', 'gta', 'tomb-raider', 'gears'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: true,
        sensitivityX: 1.25,
        sensitivityY: 1.15,
        deadzone: 0.14,
        curve: 0.9,
        smoothing: 0.3
      }),
      bindings: {
        LeftStickUp: ['KeyW'],
        LeftStickDown: ['KeyS'],
        LeftStickLeft: ['KeyA'],
        LeftStickRight: ['KeyD'],
        RightStickUp: [],
        RightStickDown: [],
        RightStickLeft: [],
        RightStickRight: [],
        A: ['Space'],
        B: ['ShiftLeft', 'AltLeft'],
        X: ['KeyE'],
        Y: ['KeyF'],
        LB: ['KeyQ'],
        RB: ['Mouse0'],
        LT: ['Mouse2'],
        RT: ['KeyR'],
        LS: ['KeyC'],
        RS: ['Mouse1'],
        View: ['Tab'],
        Menu: ['KeyM'],
        DPadUp: ['ArrowUp', 'Digit1'],
        DPadDown: ['ArrowDown', 'Digit2'],
        DPadLeft: ['ArrowLeft', 'Digit3'],
        DPadRight: ['ArrowRight', 'Digit4'],
        Xbox: ['Backquote'],
        Touchpad: ['KeyT']
      }
    },
    {
      id: 'preset-racing',
      name: 'Racing / Driving',
      builtIn: true,
      controllerType: 'xbox360',
      autoMatchPatterns: ['forza', 'need-for-speed', 'dirt', 'f1'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: false,
        sensitivityX: 1.0,
        sensitivityY: 1.0,
        deadzone: 0.08,
        curve: 1.0,
        smoothing: 0.25
      }),
      bindings: {
        LeftStickUp: ['ArrowUp'],
        LeftStickDown: ['ArrowDown'],
        LeftStickLeft: ['KeyA', 'ArrowLeft'],
        LeftStickRight: ['KeyD', 'ArrowRight'],
        RightStickUp: ['KeyI'],
        RightStickDown: ['KeyK'],
        RightStickLeft: ['KeyJ'],
        RightStickRight: ['KeyL'],
        A: ['Space'],
        B: ['KeyC'],
        X: ['KeyX'],
        Y: ['KeyR'],
        LB: ['KeyQ'],
        RB: ['KeyE'],
        LT: ['KeyS'],
        RT: ['KeyW'],
        LS: ['ShiftLeft'],
        RS: ['KeyV'],
        View: ['Tab'],
        Menu: ['KeyM'],
        DPadUp: ['Digit1'],
        DPadDown: ['Digit2'],
        DPadLeft: ['Digit3'],
        DPadRight: ['Digit4'],
        Xbox: ['Backquote'],
        Touchpad: ['KeyT']
      }
    },
    {
      id: 'preset-keyboard-only',
      name: 'Keyboard-Only RPG / Platformer',
      builtIn: true,
      controllerType: 'xbox360',
      autoMatchPatterns: ['persona', 'celeste', 'hollow-knight', 'sea-of-stars'],
      toggleKey: 'F8',
      mouse: Object.assign({}, DEFAULT_MOUSE_SETTINGS, {
        enabled: false,
        sensitivityX: 1.0,
        sensitivityY: 1.0,
        deadzone: 0.1,
        curve: 1.0,
        smoothing: 0.2
      }),
      bindings: {
        LeftStickUp: ['KeyW'],
        LeftStickDown: ['KeyS'],
        LeftStickLeft: ['KeyA'],
        LeftStickRight: ['KeyD'],
        RightStickUp: ['KeyI'],
        RightStickDown: ['KeyK'],
        RightStickLeft: ['KeyJ'],
        RightStickRight: ['KeyL'],
        A: ['Space', 'KeyZ'],
        B: ['KeyX', 'ShiftLeft'],
        X: ['KeyC', 'KeyQ'],
        Y: ['KeyV', 'KeyE'],
        LB: ['KeyU', 'Digit1'],
        RB: ['KeyO', 'Digit2'],
        LT: ['Digit3'],
        RT: ['Digit4'],
        LS: ['ControlLeft'],
        RS: ['KeyN'],
        View: ['Tab'],
        Menu: ['Enter', 'KeyM'],
        DPadUp: ['ArrowUp'],
        DPadDown: ['ArrowDown'],
        DPadLeft: ['ArrowLeft'],
        DPadRight: ['ArrowRight'],
        Xbox: ['Backquote'],
        Touchpad: ['KeyT']
      }
    }
  ];

  const DEFAULT_STATE = {
    enabled: true,
    showHud: true,
    autoSwitch: true,
    theme: 'system',
    activePresetId: 'preset-fps',
    presets: BUILTIN_PRESETS.map(clonePreset)
  };

  function clonePreset(preset) {
    return JSON.parse(JSON.stringify(preset));
  }

  function isPlayStationType(controllerType) {
    return controllerType === 'dualsense' || controllerType === 'dualshock4';
  }

  function getControllerMeta(controllerType) {
    return CONTROLLER_TYPES[controllerType] || CONTROLLER_TYPES.xbox360;
  }

  function getButtonLabel(def, controllerType) {
    if (!def) return '';
    return isPlayStationType(controllerType) && def.psLabel ? def.psLabel : def.label;
  }

  function formatKeyCode(code) {
    if (!code) return 'Unbound';
    const map = {
      Mouse0: 'Left Click',
      Mouse1: 'Middle Click',
      Mouse2: 'Right Click',
      Mouse3: 'Mouse Back',
      Mouse4: 'Mouse Forward',
      WheelUp: 'Wheel Up',
      WheelDown: 'Wheel Down',
      Space: 'Space',
      ShiftLeft: 'L-Shift',
      ShiftRight: 'R-Shift',
      ControlLeft: 'L-Ctrl',
      ControlRight: 'R-Ctrl',
      AltLeft: 'L-Alt',
      AltRight: 'R-Alt',
      Backquote: '` (Tilde)',
      Escape: 'Esc',
      Tab: 'Tab',
      Enter: 'Enter',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      ArrowLeft: 'Left',
      ArrowRight: 'Right'
    };
    if (map[code]) return map[code];
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    return code;
  }

  const exportsObj = {
    CONTROLLER_TYPES,
    BUTTON_DEFS,
    AXIS_BINDING_DEFS,
    DEFAULT_MOUSE_SETTINGS,
    BUILTIN_PRESETS,
    DEFAULT_STATE,
    clonePreset,
    isPlayStationType,
    getControllerMeta,
    getButtonLabel,
    formatKeyCode
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XPadDefaults = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
