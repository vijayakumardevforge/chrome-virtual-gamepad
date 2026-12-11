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

async function waitFor(fn, timeoutMs = 6000, intervalMs = 80) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Timed out waiting for condition');
}

test('Real Chrome Gameplay E2E: Pointer Lock, smooth circular Right Stick, ADS + Fire target hit, WASD + Jump, F8 unlock', { skip: !fs.existsSync(CHROME_PATH) }, async () => {
  const rootDir = path.resolve(__dirname, '..');
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'xpad-play-'));

  const server = http.createServer((req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Permissions-Policy': 'unload=()'
    });
    res.end(`<!DOCTYPE html>
<html>
<head><title>FPS Target Range | play</title></head>
<body style="margin:0;overflow:hidden;background:#090d14;">
  <canvas id="game-canvas" tabindex="0" width="900" height="600" style="width:100vw;height:100vh;display:block;"></canvas>
  <script>
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const state = {
      px: 450,
      py: 300,
      ax: 450,
      ay: 300,
      target: { x: 640, y: 240, r: 34 },
      hits: 0,
      shots: 0,
      jumps: 0,
      adsUsed: false,
      prevRt: false,
      prevA: false,
      trail: [],
      stickSamples: [],
      leakedInputs: []
    };
    window.__gameState = state;

    for (const evtName of ['keydown', 'mousedown', 'mousemove', 'pointerdown']) {
      window.addEventListener(evtName, (e) => {
        if (evtName === 'keydown' && (e.code === 'F8' || (e.shiftKey && e.code === 'F9'))) return;
        state.leakedInputs.push(evtName + ':' + (e.code || e.button || 'move'));
      });
    }

    function loop() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads && pads[0];
      if (pad && pad.connected) {
        const lx = pad.axes[0] || 0;
        const ly = pad.axes[1] || 0;
        const rx = pad.axes[2] || 0;
        const ry = pad.axes[3] || 0;

        state.px = Math.max(20, Math.min(880, state.px + lx * 4));
        state.py = Math.max(20, Math.min(580, state.py + ly * 4));

        const ads = Boolean(pad.buttons[6] && pad.buttons[6].pressed);
        if (ads) state.adsUsed = true;
        const aimSpeed = ads ? 5.5 : 11;
        state.ax = Math.max(0, Math.min(900, state.ax + rx * aimSpeed));
        state.ay = Math.max(0, Math.min(600, state.ay + ry * aimSpeed));

        if (document.pointerLockElement) {
          state.stickSamples.push({ rx, ry, r: Math.hypot(rx, ry) });
        }
        state.trail.push({ x: state.ax, y: state.ay });
        if (state.trail.length > 240) state.trail.shift();

        const rt = Boolean(pad.buttons[7] && pad.buttons[7].pressed);
        if (rt && !state.prevRt) {
          state.shots++;
          const d = Math.hypot(state.ax - state.target.x, state.ay - state.target.y);
          if (d <= state.target.r + 12) {
            state.hits++;
          }
        }
        state.prevRt = rt;

        const aBtn = Boolean(pad.buttons[0] && pad.buttons[0].pressed);
        if (aBtn && !state.prevA) {
          state.jumps++;
        }
        state.prevA = aBtn;
      }

      ctx.fillStyle = '#090d14';
      ctx.fillRect(0, 0, 900, 600);

      // Target
      ctx.beginPath();
      ctx.arc(state.target.x, state.target.y, state.target.r, 0, Math.PI * 2);
      ctx.fillStyle = state.hits > 0 ? '#22c55e' : '#ef4444';
      ctx.fill();

      // Player dot
      ctx.beginPath();
      ctx.arc(state.px, state.py, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#3b82f6';
      ctx.fill();

      // Crosshair trail
      if (state.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(state.trail[0].x, state.trail[0].y);
        for (let i = 1; i < state.trail.length; i++) ctx.lineTo(state.trail[i].x, state.trail[i].y);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Crosshair
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(state.ax - 12, state.ay);
      ctx.lineTo(state.ax + 12, state.ay);
      ctx.moveTo(state.ax, state.ay - 12);
      ctx.lineTo(state.ax, state.ay + 12);
      ctx.stroke();

      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  </script>
</body>
</html>`);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const arenaUrl = `http://127.0.0.1:${port}/play/fps-arena`;

  const cdpPort = 9555 + Math.floor(Math.random() * 200);
  const chromeProc = spawn(CHROME_PATH, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${tmpProfile}`,
    '--enable-unsafe-extension-debugging',
    '--window-size=900,600',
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

    const { id: extId } = await cdp.send('Extensions.loadUnpacked', { path: rootDir });
    const { targetId } = await cdp.send('Target.createTarget', { url: arenaUrl });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);

    const errors = [];
    cdp.ws.addEventListener('message', (evt) => {
      const m = JSON.parse(evt.data);
      if (m.sessionId === sessionId && m.method === 'Runtime.exceptionThrown') {
        errors.push(m.params.exceptionDetails.text);
      }
      if (m.sessionId === sessionId && m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        errors.push(m.params.entry.text);
      }
    });

    // Wait for XPad hook to initialize
    await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const p = navigator.getGamepads && navigator.getGamepads()[0];
          return p && p.connected ? true : false;
        })()`,
        returnByValue: true
      }, sessionId);
      return r.result && r.result.value;
    }, 5000);

    // Click center of canvas to trigger real Pointer Lock
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 450, y: 300, button: 'left', clickCount: 1 }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 450, y: 300, button: 'left', clickCount: 1 }, sessionId);

    const locked = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(document.pointerLockElement && document.pointerLockElement.id === 'game-canvas')`,
        returnByValue: true
      }, sessionId);
      return r.result && r.result.value;
    }, 4000);
    assert.equal(locked, true, 'Clicking canvas must lock Pointer Lock onto game-canvas');

    // Wait past 75ms warp-spike guard
    await new Promise((r) => setTimeout(r, 100));

    // Play 1: Sweep smooth mouse circle under real Pointer Lock (skipping every 5th tick to test persistence!)
    let curX = 450;
    let curY = 300;
    for (let i = 0; i < 40; i++) {
      const angle = (i / 40) * Math.PI * 2;
      if (i % 5 !== 2) {
        curX += Math.round(Math.cos(angle) * 18);
        curY += Math.round(Math.sin(angle) * 18);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: curX, y: curY }, sessionId);
      }
      await new Promise((r) => setTimeout(r, 16));
    }

    // Wait briefly for stick to settle, then verify circular samples had zero sudden drops to 0
    await new Promise((r) => setTimeout(r, 140));

    const circleStats = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const s = window.__gameState.stickSamples;
        const active = s.filter(pt => pt.r > 0.05);
        const xs = active.map(pt => pt.rx);
        const ys = active.map(pt => pt.ry);
        return {
          total: s.length,
          activeCount: active.length,
          maxX: Math.max(...xs),
          minX: Math.min(...xs),
          maxY: Math.max(...ys),
          minY: Math.min(...ys),
          settledR: Math.hypot(navigator.getGamepads()[0].axes[2], navigator.getGamepads()[0].axes[3])
        };
      })()`,
      returnByValue: true
    }, sessionId);
    const cs = circleStats.result.value;
    assert.ok(cs.activeCount >= 25, `Expected continuous active stick samples, got ${cs.activeCount}`);
    assert.ok(cs.maxX > 0.25 && cs.minX < -0.25, `Expected full +/- X range, got ${cs.minX}..${cs.maxX}`);
    assert.ok(cs.maxY > 0.25 && cs.minY < -0.25, `Expected full +/- Y range, got ${cs.minY}..${cs.maxY}`);
    assert.ok(cs.settledR < 0.02, `Expected stick to recenter cleanly after stopping, got ${cs.settledR}`);

    // Play 2: Aim onto red target (640, 240), hold LT (Mouse2) + Fire RT (Mouse0), Strafe W+D, Jump (Space)
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 }, sessionId);

    // Hold Mouse2 (LT ADS)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: curX, y: curY, button: 'right', clickCount: 1 }, sessionId);

    // Closed-loop aim steering toward target (640, 240)
    for (let step = 0; step < 30; step++) {
      const aimState = await cdp.send('Runtime.evaluate', {
        expression: `({ ax: window.__gameState.ax, ay: window.__gameState.ay, tx: window.__gameState.target.x, ty: window.__gameState.target.y })`,
        returnByValue: true
      }, sessionId);
      const { ax, ay, tx, ty } = aimState.result.value;
      const dx = tx - ax;
      const dy = ty - ay;
      if (Math.hypot(dx, dy) <= 18) break;
      curX += Math.round(Math.max(-24, Math.min(24, dx * 0.25)));
      curY += Math.round(Math.max(-24, Math.min(24, dy * 0.25)));
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: curX, y: curY }, sessionId);
      await new Promise((r) => setTimeout(r, 18));
    }

    // Fire Mouse0 (RT) while aiming
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: curX, y: curY, button: 'left', clickCount: 1 }, sessionId);
    await new Promise((r) => setTimeout(r, 60));
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: curX, y: curY, button: 'left', clickCount: 1 }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: curX, y: curY, button: 'right', clickCount: 1 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyD', key: 'd', windowsVirtualKeyCode: 68 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ', windowsVirtualKeyCode: 32 }, sessionId);

    await new Promise((r) => setTimeout(r, 80));

    const playResult = await cdp.send('Runtime.evaluate', {
      expression: `(() => ({
        px: window.__gameState.px,
        py: window.__gameState.py,
        ax: window.__gameState.ax,
        ay: window.__gameState.ay,
        hits: window.__gameState.hits,
        shots: window.__gameState.shots,
        jumps: window.__gameState.jumps,
        adsUsed: window.__gameState.adsUsed,
        leakedInputs: window.__gameState.leakedInputs
      }))()`,
      returnByValue: true
    }, sessionId);
    const pr = playResult.result.value;

    assert.ok(pr.px > 460 && pr.py < 290, `Player should have strafed up-right with W+D, got (${pr.px}, ${pr.py})`);
    assert.ok(pr.jumps >= 1, `Space should trigger A jump, got jumps=${pr.jumps}`);
    assert.equal(pr.adsUsed, true, 'Right-click should trigger LT ADS');
    assert.ok(pr.shots >= 1 && pr.hits >= 1, `Left-click RT should fire and hit target, got shots=${pr.shots}, hits=${pr.hits}`);
    assert.deepEqual(pr.leakedInputs, [], `Zero native KBM events should leak to game, leaked: ${pr.leakedInputs.join(', ')}`);

    // Press F8 to unlock Pointer Lock
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'F8', key: 'F8', windowsVirtualKeyCode: 119 }, sessionId);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'F8', key: 'F8', windowsVirtualKeyCode: 119 }, sessionId);

    const unlocked = await waitFor(async () => {
      const r = await cdp.send('Runtime.evaluate', { expression: `document.pointerLockElement === null`, returnByValue: true }, sessionId);
      return r.result && r.result.value;
    }, 3000);
    assert.equal(unlocked, true, 'F8 should unlock Pointer Lock');
    assert.deepEqual(errors, [], `Should have zero runtime/policy errors, got: ${errors.join('; ')}`);
  } finally {
    if (cdp) cdp.close();
    chromeProc.kill();
    server.close();
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpProfile, { recursive: true, force: true });
  }
});
