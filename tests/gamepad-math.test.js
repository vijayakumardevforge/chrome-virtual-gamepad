const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Defaults = require('../src/shared/defaults.js');
const Storage = require('../src/shared/storage.js');
const Calibrator = require('../src/shared/calibrator.js');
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

  // Ensure no deprecated 'unload' listener triggers Permissions-Policy errors on play.xbox.com
  const bridgeSrc = fs.readFileSync(path.join(root, 'src/content/isolated-bridge.js'), 'utf8');
  assert.equal(/addEventListener\(\s*['"]unload['"]/.test(bridgeSrc), false);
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
  const adsCfg = Object.assign({}, cfg, { deadzone: 0.0, curve: 1.0, adsScale: 0.5, persistence: 0.0 });
  mapper.reset();
  mapper.addDelta(20, 0);
  const normalX = mapper.step(adsCfg, 16.67, false).x;
  mapper.reset();
  mapper.addDelta(20, 0);
  const adsX = mapper.step(adsCfg, 16.67, true).x;
  assert.ok(adsX < normalX && Math.abs(adsX - normalX * 0.5) < 1e-6);
});

test('createMouseStickMapper persistence prevents jagged drop-to-zero spikes and traces smooth circles', () => {
  const mapper = MathCore.createMouseStickMapper();
  const cfg = {
    enabled: true,
    sensitivityX: 1.4,
    sensitivityY: 1.4,
    deadzone: 0.12,
    curve: 0.85,
    smoothing: 0.25,
    persistence: 0.45,
    invertY: false,
    maxDeltaPx: 80
  };

  // Feed steady motion, then simulate a 16.67ms dropped polling frame (dx=0, dy=0)
  for (let i = 0; i < 4; i++) {
    mapper.addDelta(24, 0);
    mapper.step(cfg, 16.67);
  }
  const beforeDrop = mapper.step(cfg, 16.67).x;
  // Missed polling tick: stick must persist smoothly (>= 75% of previous position) rather than snapping to 0
  const duringDrop = mapper.step(cfg, 16.67).x;
  assert.ok(duringDrop >= beforeDrop * 0.75, `Expected persistent hold >= 75% (${beforeDrop}), got ${duringDrop}`);

  // Once hand truly stops for ~160ms, stick must settle cleanly back to (0, 0)
  let stopped = { x: duringDrop, y: 0 };
  for (let i = 0; i < 12; i++) {
    stopped = mapper.step(cfg, 16.67);
  }
  assert.deepEqual(stopped, { x: 0, y: 0 });

  // Simulate circular sweep with every 4th frame missing a mouse poll -> radius stays smooth without spikes to 0
  mapper.reset();
  const radii = [];
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    if (i % 4 !== 2) {
      mapper.addDelta(Math.cos(angle) * 26, Math.sin(angle) * 26);
    }
    const pt = mapper.step(cfg, 16.67);
    if (i >= 8) {
      radii.push(Math.hypot(pt.x, pt.y));
    }
  }
  const minR = Math.min(...radii);
  const maxR = Math.max(...radii);
  assert.ok(minR > 0.35 && minR / maxR > 0.70, `Circular path had drop-out spike: minR=${minR}, maxR=${maxR}`);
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

test('Calibrator analyzes 1000Hz high-speed vs 125Hz low-speed mouse streams into balanced right-stick settings', () => {
  // Simulate 1000Hz high-DPI mouse (1ms samples, ~110 px per 16.67ms flick frame)
  const fastSamples = [];
  for (let i = 0; i < 60; i++) {
    fastSamples.push({ dx: 6.5, dy: 0, tMs: 100 + i * 1, phase: 'flick' });
  }
  for (let i = 0; i < 40; i++) {
    fastSamples.push({ dx: 3.0, dy: 0, tMs: 300 + i * 1, phase: 'horizontal' });
    fastSamples.push({ dx: 0, dy: 2.5, tMs: 400 + i * 1, phase: 'vertical' });
  }
  for (let i = 0; i < 30; i++) {
    fastSamples.push({ dx: 0.4, dy: 0.3, tMs: 500 + i * 1, phase: 'precision' });
  }
  const fastResult = Calibrator.analyzeCalibration(fastSamples);
  assert.equal(fastResult.metrics.estimatedHz, 1000);
  assert.equal(fastResult.recommendedMouse.smoothing, 0.10);
  assert.ok(fastResult.recommendedMouse.sensitivityX < 1.0, `High-DPI mouse should yield SensX < 1.0, got ${fastResult.recommendedMouse.sensitivityX}`);
  assert.match(fastResult.metrics.speedTier, /High Speed/);

  // Simulate 125Hz low-DPI mouse (8ms samples, ~1000 px/s -> ~17-24 px/frame)
  const slowSamples = [];
  for (let i = 0; i < 30; i++) {
    slowSamples.push({ dx: 8, dy: 0, tMs: 1000 + i * 8, phase: 'flick' });
  }
  const slowResult = Calibrator.analyzeCalibration(slowSamples);
  assert.equal(slowResult.metrics.estimatedHz, 125);
  assert.equal(slowResult.recommendedMouse.smoothing, 0.25);
  assert.ok(slowResult.recommendedMouse.sensitivityX > 1.8, `Low-DPI mouse should yield SensX > 1.8, got ${slowResult.recommendedMouse.sensitivityX}`);

  assert.throws(() => Calibrator.analyzeCalibration([{ dx: 1, dy: 0, tMs: 10, phase: 'flick' }]));
});
