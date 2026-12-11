const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    this.ws.close();
  }
}

async function waitFor(fn, timeoutMs = 6000, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for condition');
}

test('Real Chrome E2E: extension loads, spoofs Gamepad, blocks native KBM, switches PS4/PS5/Xbox, and handles Shift+F9', { skip: !fs.existsSync(CHROME_PATH) }, async () => {
  const rootDir = path.resolve(__dirname, '..');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'xpad-e2e-'));

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html>
<html>
<head><title>Fortnite | Xbox Cloud Gaming</title></head>
<body style="margin:0;background:#111;color:#fff;">
  <video id="stream-video" style="position:fixed;inset:0;width:100vw;height:100vh;" muted></video>
  <button id="continue-overlay" style="position:fixed;inset:0;width:100vw;height:100vh;background:transparent;color:#fff;">
    Click or tap here to continue playing
  </button>
  <script>
    window.__testTelemetry = {
      connectedEvents: [],
      disconnectedEvents: [],
      leakedKeydowns: [],
      leakedMousedowns: [],
      leakedPointerdowns: []
    };
    window.addEventListener('gamepadconnected', (e) => {
      window.__testTelemetry.connectedEvents.push({
        id: e.gamepad && e.gamepad.id,
        isGamepadProto: e.gamepad instanceof Gamepad
      });
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      window.__testTelemetry.disconnectedEvents.push({ id: e.gamepad && e.gamepad.id });
    });
    window.addEventListener('keydown', (e) => {
      window.__testTelemetry.leakedKeydowns.push(e.code);
    });
    window.addEventListener('mousedown', (e) => {
      window.__testTelemetry.leakedMousedowns.push(e.button);
    });
    window.addEventListener('pointerdown', (e) => {
      window.__testTelemetry.leakedPointerdowns.push(e.button);
    });
  </script>
</body>
</html>`);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/play/fortnite`;

  const cdpPort = 9335 + Math.floor(Math.random() * 200);
  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpProfile}`,
    '--enable-unsafe-extension-debugging',
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  try {
    const versionInfo = await waitFor(async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    }, 8000);

    cdp = new CdpClient(versionInfo.webSocketDebuggerUrl);
    await cdp.connect();

    const loadRes = await cdp.send('Extensions.loadUnpacked', { path: rootDir });
    const extId = loadRes.id;
    assert.ok(extId, 'Extension ID should be returned by Extensions.loadUnpacked');

    // Wait for service worker to boot
    const swTarget = await waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extId));
    }, 5000);
    assert.ok(swTarget, 'Service worker should be active');

    // Open mock xCloud Fortnite tab
    const { targetId: pageTargetId } = await cdp.send('Target.createTarget', { url: baseUrl });
    const { sessionId: pageSession } = await cdp.send('Target.attachToTarget', {
      targetId: pageTargetId,
      flatten: true
    });
    await cdp.send('Runtime.enable', {}, pageSession);

    const pageErrors = [];
    cdp.ws.addEventListener('message', (evt) => {
      const m = JSON.parse(evt.data);
      if (m.sessionId === pageSession && m.method === 'Runtime.exceptionThrown') {
        pageErrors.push(m.params.exceptionDetails.text);
      }
    });

    // Wait for virtual gamepad hook + HUD pill
    const hookState = await waitFor(async () => {
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const pads = navigator.getGamepads ? navigator.getGamepads() : [];
          const pad = pads && pads[0];
          const hud = document.getElementById('xpad-hud-root');
          if (!pad || !hud) return null;
          return {
            id: pad.id,
            mapping: pad.mapping,
            connected: pad.connected,
            isGamepadProto: pad instanceof Gamepad,
            isBtnProto: pad.buttons[0] instanceof GamepadButton,
            buttonCount: pad.buttons.length,
            hudText: hud.textContent,
            connectedEvents: window.__testTelemetry.connectedEvents.length
          };
        })()`,
        returnByValue: true
      }, pageSession);
      return evalRes.result && evalRes.result.value ? evalRes.result.value : null;
    }, 6000);

    assert.equal(hookState.isGamepadProto, true, 'Virtual pad should inherit from Gamepad.prototype');
    assert.equal(hookState.isBtnProto, true, 'Virtual buttons should inherit from GamepadButton.prototype');
    assert.equal(hookState.mapping, 'standard');
    assert.equal(hookState.connected, true);
    assert.ok(hookState.connectedEvents >= 1, 'gamepadconnected should have fired');
    assert.ok(hookState.hudText.includes('XPad'), 'HUD pill should be visible');

    // Simulate pressing W and Space via CDP Input.dispatchKeyEvent
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      code: 'KeyW',
      key: 'w',
      windowsVirtualKeyCode: 87
    }, pageSession);
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      code: 'Space',
      key: ' ',
      windowsVirtualKeyCode: 32
    }, pageSession);

    const pressedCheck = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const p = navigator.getGamepads()[0];
        return {
          ly: p.axes[1],
          aPressed: p.buttons[0].pressed,
          leakedKeys: window.__testTelemetry.leakedKeydowns
        };
      })()`,
      returnByValue: true
    }, pageSession);

    assert.equal(pressedCheck.result.value.ly, -1, 'KeyW should push Left Stick Y to -1');
    assert.equal(pressedCheck.result.value.aPressed, true, 'Space should press A button');
    assert.deepEqual(pressedCheck.result.value.leakedKeys, [], 'Native KeyW and Space must NOT leak to page');

    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code: 'KeyW',
      key: 'w',
      windowsVirtualKeyCode: 87
    }, pageSession);
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code: 'Space',
      key: ' ',
      windowsVirtualKeyCode: 32
    }, pageSession);

    // Simulate clicking the stream overlay — must NOT leak mousedown/pointerdown to page
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: 300,
      y: 300,
      button: 'left',
      clickCount: 1
    }, pageSession);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: 300,
      y: 300,
      button: 'left',
      clickCount: 1
    }, pageSession);

    const mouseLeakCheck = await cdp.send('Runtime.evaluate', {
      expression: `({
        mousedowns: window.__testTelemetry.leakedMousedowns,
        pointerdowns: window.__testTelemetry.leakedPointerdowns
      })`,
      returnByValue: true
    }, pageSession);
    assert.deepEqual(mouseLeakCheck.result.value.mousedowns, [], 'Overlay click must not leak mousedown to page');
    assert.deepEqual(mouseLeakCheck.result.value.pointerdowns, [], 'Overlay click must not leak pointerdown to page');

    // Test Shift + F9 opens the popup (either action popup or fallback popup window)
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      modifiers: 8, // Shift
      code: 'F9',
      key: 'F9',
      windowsVirtualKeyCode: 120
    }, pageSession);
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      modifiers: 8,
      code: 'F9',
      key: 'F9',
      windowsVirtualKeyCode: 120
    }, pageSession);

    const popupTarget = await waitFor(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.find((t) => t.url.includes(`chrome-extension://${extId}/src/popup/popup.html`));
    }, 4000);
    assert.ok(popupTarget, 'Shift+F9 should open popup.html');

    // Attach to popup target and verify Controller switching persists & updates live tab!
    const { sessionId: popupSession } = await cdp.send('Target.attachToTarget', {
      targetId: popupTarget.targetId,
      flatten: true
    });
    await cdp.send('Runtime.enable', {}, popupSession);

    const popupStatusText = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const el = document.getElementById('tab-banner-text');
          return el && !el.textContent.includes('Checking') ? el.textContent : null;
        })()`,
        returnByValue: true
      }, popupSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.ok(popupStatusText.includes('Hooked on'), `Expected Hooked banner, got: ${popupStatusText}`);

    // Switch controller dropdown in popup to PS5 DualSense and verify live gamepad switches to 18 buttons!
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const sel = document.getElementById('select-controller-type');
        sel.value = 'dualsense';
        sel.dispatchEvent(new Event('change'));
      })()`
    }, popupSession);

    const ps5Live = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const p = navigator.getGamepads()[0];
          return p && p.buttons.length === 18 ? { id: p.id, len: p.buttons.length } : null;
        })()`,
        returnByValue: true
      }, pageSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.match(ps5Live.id, /DualSense/);
    assert.equal(ps5Live.len, 18);

    // Switch to PS4 DualShock 4 and verify Sony PS4 ID + 18 buttons
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const sel = document.getElementById('select-controller-type');
        sel.value = 'dualshock4';
        sel.dispatchEvent(new Event('change'));
      })()`
    }, popupSession);

    const ps4Live = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const p = navigator.getGamepads()[0];
          return p && p.id.includes('09cc') ? { id: p.id, len: p.buttons.length } : null;
        })()`,
        returnByValue: true
      }, pageSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.match(ps4Live.id, /09cc/);
    assert.equal(ps4Live.len, 18);

    // Switch back to Xbox 360 (XInput)
    await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const sel = document.getElementById('select-controller-type');
        sel.value = 'xbox360';
        sel.dispatchEvent(new Event('change'));
      })()`
    }, popupSession);

    const xboxLive = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const p = navigator.getGamepads()[0];
          return p && p.buttons.length === 17 ? { id: p.id, len: p.buttons.length } : null;
        })()`,
        returnByValue: true
      }, pageSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.match(xboxLive.id, /Xbox 360/);
    assert.equal(xboxLive.len, 17);

    // Open built-in tester.html and verify zero runtime errors
    const { targetId: testerTargetId } = await cdp.send('Target.createTarget', {
      url: `chrome-extension://${extId}/src/tester/tester.html`
    });
    const { sessionId: testerSession } = await cdp.send('Target.attachToTarget', {
      targetId: testerTargetId,
      flatten: true
    });
    await cdp.send('Runtime.enable', {}, testerSession);

    const testerPad = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const p = navigator.getGamepads()[0];
          return p ? { id: p.id, btns: p.buttons.length } : null;
        })()`,
        returnByValue: true
      }, testerSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.equal(testerPad.btns, 17);

    // Disable virtual gamepad in tester and verify navigator.getGamepads()[0] clears
    await cdp.send('Runtime.evaluate', {
      expression: `document.getElementById('btn-toggle-active').click()`
    }, testerSession);

    const disabledCheck = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const pads = navigator.getGamepads();
          return !pads[0] ? true : null;
        })()`,
        returnByValue: true
      }, testerSession);
      return r.result ? r.result.value : null;
    }, 4000);
    assert.equal(disabledCheck, true);

    // Verify guided calibration wizard in ?calibrate=1 mode saves tuned sensitivity & Undo restores
    const { targetId: calTargetId } = await cdp.send('Target.createTarget', {
      url: `chrome-extension://${extId}/src/tester/tester.html?calibrate=1`
    });
    const { sessionId: calSession } = await cdp.send('Target.attachToTarget', {
      targetId: calTargetId,
      flatten: true
    });
    await cdp.send('Runtime.enable', {}, calSession);

    const calLoaded = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.__xpadCalibrateTest && document.getElementById('cal-panel').classList.contains('highlight'))`,
        returnByValue: true
      }, calSession);
      return r.result ? r.result.value : false;
    }, 4000);
    assert.equal(calLoaded, true);

    const calApplyRes = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const samples = [];
        for (let i = 0; i < 50; i++) samples.push({ dx: 6, dy: 0, tMs: 100 + i, phase: 'flick' });
        for (let i = 0; i < 30; i++) samples.push({ dx: 2, dy: 0, tMs: 250 + i, phase: 'horizontal' });
        for (let i = 0; i < 30; i++) samples.push({ dx: 0, dy: 2, tMs: 350 + i, phase: 'vertical' });
        const out = await window.__xpadCalibrateTest.analyzeAndApply(samples);
        return {
          sensX: out && out.recommendedMouse && out.recommendedMouse.sensitivityX,
          resultsVisible: !document.getElementById('cal-results').classList.contains('hidden'),
          undoVisible: !document.getElementById('btn-cal-undo').classList.contains('hidden')
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    }, calSession);
    assert.equal(calApplyRes.result.value.resultsVisible, true);
    assert.equal(calApplyRes.result.value.undoVisible, true);
    assert.ok(calApplyRes.result.value.sensX < 1.1);

    assert.deepEqual(pageErrors, [], 'Page should have zero JS exceptions');
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill();
    server.close();
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
});
