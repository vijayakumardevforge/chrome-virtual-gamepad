const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Defaults = require('../src/shared/defaults.js');
const Storage = require('../src/shared/storage.js');
const MathCore = require('../src/content/gamepad-math.js');

test('manifest.json is valid Manifest V3 with required scripts and icons', () => {
  const root = path.resolve(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.content_scripts.length, 2);
  assert.ok(manifest.commands && manifest.commands._execute_action);
  assert.equal(manifest.commands._execute_action.suggested_key.default, 'Ctrl+Shift+X');
  assert.match(manifest.commands._execute_action.suggested_key.default, /^(Ctrl|Alt)(\+Shift)?\+([A-Z0-9]|Comma|Period|Home|End|PageUp|PageDown|Space|Insert|Delete|Up|Down|Left|Right)$/);

  for (const cs of manifest.content_scripts) {
    for (const file of cs.js) {
      assert.ok(fs.existsSync(path.join(root, file)), `Missing content script: ${file}`);
    }
  }

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(root, iconPath)), `Missing icon: ${iconPath}`);
  }
});

test('computeDigitalStick handles single axes, opposition cancellation, and unit-circle diagonals', () => {
  assert.deepEqual(MathCore.computeDigitalStick(true, false, false, false), { x: 0, y: -1 });
  assert.deepEqual(MathCore.computeDigitalStick(true, true, true, true), { x: 0, y: 0 });

  const diag = MathCore.computeDigitalStick(true, false, false, true);
  assert.ok(Math.abs(diag.x - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(diag.y + Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 1.0) < 1e-9);
});

test('createMouseStickMapper applies deadzone compensation, invertY, circular clamping, and idle snap-to-zero', () => {
  const mapper = MathCore.createMouseStickMapper();
  const cfg = {
    enabled: true,
    sensitivityX: 1.5,
    sensitivityY: 1.5,
    deadzone: 0.15,
    curve: 0.85,
    smoothing: 0.0,
    invertY: true,
    maxDeltaPx: 80
  };

  // Tiny mouse delta should overcome inner deadzone (>= 0.15)
  mapper.addDelta(2, 0);
  const tiny = mapper.step(cfg, 16.67);
  assert.ok(tiny.x >= 0.15 && tiny.x <= 1.0, `Expected deadzone-compensated x >= 0.15, got ${tiny.x}`);
  assert.equal(tiny.y, 0);

  // Huge diagonal delta should stay inside unit circle and invert Y
  mapper.addDelta(500, 500);
  const huge = mapper.step(cfg, 16.67);
  assert.ok(Math.hypot(huge.x, huge.y) <= 1.0001);
  assert.ok(huge.x > 0 && huge.y < 0);

  // Idle frames snap cleanly back to zero
  const idle = mapper.step(cfg, 16.67);
  assert.deepEqual(idle, { x: 0, y: 0 });

  // ADS sensitivity scaling reduces deflection when adsActive=true and adsScale=0.5
  const adsCfg = Object.assign({}, cfg, { deadzone: 0.0, curve: 1.0, adsScale: 0.5 });
  mapper.addDelta(20, 0);
  const normalX = mapper.step(adsCfg, 16.67, false).x;
  mapper.addDelta(20, 0);
  const adsX = mapper.step(adsCfg, 16.67, true).x;
  assert.ok(adsX < normalX && Math.abs(adsX - normalX * 0.5) < 1e-6);
});

test('buildGamepadSnapshot produces standard 17-button / 4-axis gamepad snapshot', () => {
  const preset = Defaults.BUILTIN_PRESETS[0];
  const pressedSet = new Set(['KeyW', 'KeyD', 'Space', 'Mouse0']);
  const snap = MathCore.buildGamepadSnapshot({
    pressedSet,
    bindings: preset.bindings,
    mouseStick: { x: 0.25, y: -0.5 },
    timestamp: 1234.5
  });

  assert.equal(snap.mapping, 'standard');
  assert.equal(snap.connected, true);
  assert.equal(snap.buttons.length, 17);
  assert.equal(snap.axes.length, 4);

  // Button 0 (A) bound to Space, Button 7 (RT) bound to Mouse0
  assert.equal(snap.buttons[0].pressed, true);
  assert.equal(snap.buttons[7].pressed, true);
  assert.equal(snap.buttons[1].pressed, false);

  // Left stick W+D normalized diagonal
  assert.ok(Math.abs(snap.axes[0] - 0.7071) < 1e-3);
  assert.ok(Math.abs(snap.axes[1] + 0.7071) < 1e-3);

  // Right stick from mouse
  assert.equal(snap.axes[2], 0.25);
  assert.equal(snap.axes[3], -0.5);
  assert.equal(Object.isFrozen(snap.axes), true);
  assert.equal(Object.isFrozen(snap.buttons), true);

  const disconnectedSnap = MathCore.buildGamepadSnapshot({
    pressedSet,
    bindings: preset.bindings,
    mouseStick: { x: 0, y: 0 },
    timestamp: 1235,
    connected: false
  });
  assert.equal(disconnectedSnap.connected, false);
});

test('PlayStation DualSense and DualShock 4 modes expose Sony Gamepad IDs, 18 buttons, and PlayStation labels', () => {
  const ps5Preset = Defaults.BUILTIN_PRESETS.find((p) => p.id === 'preset-ps5-fps');
  assert.ok(ps5Preset);
  assert.equal(ps5Preset.controllerType, 'dualsense');

  const ps5Snap = MathCore.buildGamepadSnapshot({
    pressedSet: new Set(['Space', 'Tab']),
    bindings: ps5Preset.bindings,
    controllerType: ps5Preset.controllerType,
    mouseStick: { x: 0, y: 0 },
    timestamp: 500
  });
  assert.equal(ps5Snap.id, 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
  assert.equal(ps5Snap.buttons.length, 18);
  assert.equal(ps5Snap.buttons[0].pressed, true); // Cross (Space)
  assert.equal(ps5Snap.buttons[17].pressed, true); // Touchpad (Tab)

  const ps4Snap = MathCore.buildGamepadSnapshot({
    pressedSet: new Set(['KeyQ']),
    bindings: Defaults.BUILTIN_PRESETS.find((p) => p.id === 'preset-ps4-adventure').bindings,
    controllerType: 'dualshock4',
    mouseStick: { x: 0, y: 0 },
    timestamp: 600
  });
  assert.equal(ps4Snap.id, 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)');
  assert.equal(ps4Snap.buttons.length, 18);
  assert.equal(ps4Snap.buttons[4].pressed, true); // L1 (KeyQ)

  assert.equal(Defaults.getButtonLabel(Defaults.BUTTON_DEFS[0], 'dualsense'), 'Cross (✕)');
  assert.equal(Defaults.getButtonLabel(Defaults.BUTTON_DEFS[0], 'xbox360'), 'A');
  assert.equal(Defaults.getButtonLabel(Defaults.BUTTON_DEFS[17], 'dualshock4'), 'Touchpad Click');
});

test('storage auto-switch matching, upgrade merging, and JSON preset import validation work properly', () => {
  const state = Storage.normalizeState(null);
  const matchedForza = Storage.matchPresetForPage(
    state,
    'https://www.xbox.com/en-US/play/games/forza-horizon-5/9NNX1VVR3KNQ',
    'Play Forza Horizon 5'
  );
  assert.ok(matchedForza);
  assert.equal(matchedForza.id, 'preset-racing');

  // Legacy saved state missing PlayStation built-ins should receive them on normalizeState
  const legacyState = Storage.normalizeState({
    enabled: true,
    activePresetId: 'preset-fps',
    presets: [Defaults.BUILTIN_PRESETS[0]]
  });
  assert.ok(legacyState.presets.some((p) => p.id === 'preset-ps5-fps'));
  assert.ok(legacyState.presets.some((p) => p.id === 'preset-ps4-adventure'));

  // Mutating the object returned by getActivePreset must update state in-place for saveState
  const active = Storage.getActivePreset(legacyState);
  active.controllerType = 'dualshock4';
  active.mouse.sensitivityX = 2.5;
  const resaved = Storage.normalizeState(legacyState);
  assert.equal(Storage.getActivePreset(resaved).controllerType, 'dualshock4');
  assert.equal(Storage.getActivePreset(resaved).mouse.sensitivityX, 2.5);

  const imported = Storage.parseImportedPresets(JSON.stringify({
    name: 'My PS5 Shooter',
    controllerType: 'dualsense',
    mouse: { sensitivityX: 2.2, invertY: true },
    bindings: { A: ['Space', 'KeyF'], Touchpad: ['Tab'] }
  }));
  assert.equal(imported.length, 1);
  assert.equal(imported[0].name, 'My PS5 Shooter');
  assert.equal(imported[0].controllerType, 'dualsense');
  assert.equal(imported[0].builtIn, false);
  assert.equal(imported[0].mouse.sensitivityX, 2.2);
  assert.deepEqual(imported[0].bindings.A, ['Space', 'KeyF']);
  assert.deepEqual(imported[0].bindings.Touchpad, ['Tab']);

  assert.throws(() => Storage.parseImportedPresets('not valid json'));
});
