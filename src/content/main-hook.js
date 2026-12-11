(function (root) {
  'use strict';

  const Defaults = root.XPadDefaults;
  const MathCore = root.XPadMath;
  if (!Defaults || !MathCore) return;

  if (root.__xpadMainHookInstalled) return;
  root.__xpadMainHookInstalled = true;

  const injectedAtStart = document.readyState === 'loading';
  const CHANNEL = 'xpad-virtual-gamepad';
  const nativeGetGamepads = typeof navigator.getGamepads === 'function'
    ? navigator.getGamepads.bind(navigator)
    : function () { return [null, null, null, null]; };
  const nativeWindowAddEventListener = window.addEventListener.bind(window);

  let enabled = false;
  let activePreset = Defaults.clonePreset(Defaults.BUILTIN_PRESETS[0]);
  let boundCodesSet = new Set();
  const pressedSet = new Set();
  const wheelTimers = new Map();
  const mouseMapper = MathCore.createMouseStickMapper();

  let currentTimestamp = performance.now();
  let lastStateSignature = '';
  let lastButtonMask = 0;
  let lastMouseStick = { x: 0, y: 0 };
  let currentSnapshot = MathCore.buildGamepadSnapshot({
    pressedSet,
    bindings: activePreset.bindings,
    controllerType: activePreset.controllerType,
    mouseStick: lastMouseStick,
    timestamp: currentTimestamp
  });

  let wasConnectedEmitted = false;
  let pendingConnectNotify = false;
  let rafId = null;
  let lastTickTime = performance.now();
  let pointerLockedAt = 0;
  let lockInitiatedOnResumePrompt = false;
  let mouseDeltaListener = null;

  let lastStatusBroadcast = 0;
  let lastStatusSig = '';

  let cachedMedia = null;
  let lastMediaScan = 0;
  let lastStreamCheckAt = 0;
  let cachedLargeStream = false;

  function rebuildBoundCodesCache() {
    const next = new Set();
    const bindings = activePreset && activePreset.bindings ? activePreset.bindings : {};
    for (const key of Object.keys(bindings)) {
      const list = bindings[key];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        next.add(list[i]);
      }
    }
    boundCodesSet = next;
  }

  rebuildBoundCodesCache();

  function countBits(n) {
    let count = 0;
    let v = n;
    while (v) {
      v &= (v - 1);
      count++;
    }
    return count;
  }

  function isAdsActive() {
    const ltCodes = activePreset && activePreset.bindings && activePreset.bindings.LT;
    if (!Array.isArray(ltCodes)) return false;
    for (let i = 0; i < ltCodes.length; i++) {
      if (pressedSet.has(ltCodes[i])) return true;
    }
    return false;
  }

  function findStreamMedia(rootNode) {
    if (!rootNode || !rootNode.querySelector) return null;
    const direct = rootNode.querySelector('video, canvas');
    if (direct) return direct;
    const all = rootNode.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      if (all[i].shadowRoot) {
        const nested = findStreamMedia(all[i].shadowRoot);
        if (nested) return nested;
      }
    }
    return null;
  }

  function getActiveMediaElement() {
    if (cachedMedia && cachedMedia.isConnected) return cachedMedia;
    const direct = document.querySelector('video, canvas');
    if (direct) {
      cachedMedia = direct;
      return cachedMedia;
    }
    const now = performance.now();
    if (now - lastMediaScan < 400) return null;
    lastMediaScan = now;
    cachedMedia = findStreamMedia(document);
    return cachedMedia;
  }

  function hasLargeMediaStream() {
    const now = performance.now();
    if (now - lastStreamCheckAt < 250 && cachedMedia && cachedMedia.isConnected) {
      return cachedLargeStream;
    }
    lastStreamCheckAt = now;
    const media = getActiveMediaElement();
    if (!media) {
      cachedLargeStream = false;
      return false;
    }
    const rect = media.getBoundingClientRect();
    cachedLargeStream = (
      rect.width >= Math.max(320, window.innerWidth * 0.45) &&
      rect.height >= Math.max(240, window.innerHeight * 0.45)
    );
    return cachedLargeStream;
  }

  function isXboxPlayUrl() {
    const host = (location.hostname || '').toLowerCase();
    if (host === 'play.xbox.com' || host.endsWith('.xboxlive.com')) return true;
    if (host === 'xbox.com' || host.endsWith('.xbox.com')) {
      return location.pathname.toLowerCase().includes('/play');
    }
    return false;
  }

  function isPlayRoute() {
    const host = (location.hostname || '').toLowerCase();
    if (location.protocol === 'chrome-extension:' || host === 'localhost' || host === '127.0.0.1') {
      return true;
    }
    if (isXboxPlayUrl()) return true;
    if (host === 'xbox.com' || host.endsWith('.xbox.com')) {
      return hasLargeMediaStream();
    }
    return true;
  }

  function isEffectivelyActive() {
    return enabled && isPlayRoute();
  }

  function isEditableElement(el) {
    if (!el || typeof el !== 'object') return false;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(el.isContentEditable);
  }

  function isPointerLocked() {
    return Boolean(document.pointerLockElement);
  }

  function isResumePrompt(el) {
    if (!el || typeof el.closest !== 'function') return false;
    const ctrl = el.closest('button, [role="button"], div');
    if (!ctrl) return false;
    const text = (ctrl.textContent || '').toLowerCase();
    return text.includes('continue playing') || text.includes('click or tap');
  }

  function isInteractiveControl(el) {
    if (!el || typeof el.closest !== 'function') return false;
    const ctrl = el.closest('button, a, input, select, textarea, [role="button"], [role="menuitem"], #xpad-hud-root');
    if (!ctrl) return false;
    if (ctrl.id === 'xpad-hud-root') return true;
    if (isResumePrompt(ctrl)) return false;
    const rect = ctrl.getBoundingClientRect();
    if (rect.width >= window.innerWidth * 0.45 && rect.height >= window.innerHeight * 0.45) {
      return false;
    }
    return true;
  }

  function isActiveGameSurface(target) {
    if (!target || isInteractiveControl(target) || isEditableElement(target)) return false;
    if (target.tagName === 'VIDEO' || target.tagName === 'CANVAS') return true;
    return hasLargeMediaStream();
  }

  function emitGamepadEvent(eventName, snapshot) {
    try {
      const evt = new GamepadEvent(eventName, { gamepad: snapshot });
      window.dispatchEvent(evt);
      return;
    } catch (_err) {
      // Chromium rejects non-native Gamepad objects in GamepadEvent constructor
    }
    try {
      const fallbackEvt = new Event(eventName);
      Object.defineProperty(fallbackEvt, 'gamepad', {
        value: snapshot,
        enumerable: true
      });
      window.dispatchEvent(fallbackEvt);
    } catch (_err2) {
      // Ignore if window is tearing down
    }
  }

  function scheduleConnectNotification() {
    if (pendingConnectNotify) return;
    pendingConnectNotify = true;
    setTimeout(() => {
      pendingConnectNotify = false;
      if (isEffectivelyActive()) {
        currentTimestamp = performance.now();
        commitSnapshot(currentTimestamp, true);
        emitGamepadEvent('gamepadconnected', currentSnapshot);
      }
    }, 0);
  }

  function clearInputs() {
    pressedSet.clear();
    mouseMapper.reset();
    lastMouseStick = { x: 0, y: 0 };
    for (const timer of wheelTimers.values()) {
      clearTimeout(timer);
    }
    wheelTimers.clear();
  }

  function commitSnapshot(now, forceTimestamp) {
    const computed = MathCore.computeGamepadState({
      pressedSet,
      bindings: activePreset.bindings,
      controllerType: activePreset.controllerType,
      mouseStick: lastMouseStick
    });

    lastButtonMask = computed.buttonMask;
    if (forceTimestamp || computed.signature !== lastStateSignature) {
      lastStateSignature = computed.signature;
      currentTimestamp = now;
      currentSnapshot = MathCore.buildGamepadSnapshotFromState(computed, currentTimestamp);
    }
  }

  function stepFrame(now) {
    const dt = now - lastTickTime;
    lastTickTime = now;
    if (isPointerLocked()) {
      lastMouseStick = mouseMapper.step(activePreset.mouse, dt, isAdsActive());
    } else {
      lastMouseStick.x = 0;
      lastMouseStick.y = 0;
    }
    commitSnapshot(now, false);
  }

  function broadcastStatus(force) {
    if (window !== window.top) return;
    const now = performance.now();
    const active = isEffectivelyActive();
    const route = isPlayRoute();
    const stream = hasLargeMediaStream();
    const locked = isPointerLocked();
    const pressedCount = countBits(lastButtonMask);
    const sig = `${enabled ? 1 : 0}|${active ? 1 : 0}|${route ? 1 : 0}|${stream ? 1 : 0}|${locked ? 1 : 0}|${activePreset.id}|${activePreset.controllerType}|${pressedCount}`;

    if (!force && sig === lastStatusSig && now - lastStatusBroadcast < 500) return;
    if (!force && now - lastStatusBroadcast < 120) return;

    lastStatusBroadcast = now;
    lastStatusSig = sig;

    window.postMessage({
      channel: CHANNEL,
      source: 'main',
      type: 'XPAD_STATUS',
      payload: {
        enabled,
        effectivelyActive: active,
        routeActive: route,
        streamDetected: stream,
        injectedAtStart,
        pointerLocked: locked,
        presetId: activePreset.id,
        presetName: activePreset.name,
        gamepadId: currentSnapshot.id,
        axes: currentSnapshot.axes,
        pressedCount
      }
    }, '*');
  }

  function tick(now) {
    if (!isEffectivelyActive()) {
      rafId = null;
      return;
    }
    stepFrame(now);
    broadcastStatus(false);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId === null) {
      lastTickTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function syncActiveLifecycle() {
    const active = isEffectivelyActive();
    if (active) {
      commitSnapshot(performance.now(), true);
      startLoop();
      if (!wasConnectedEmitted) {
        wasConnectedEmitted = true;
        emitGamepadEvent('gamepadconnected', currentSnapshot);
      }
    } else {
      clearInputs();
      stopLoop();
      if (isPointerLocked() && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (_err) {}
      }
      if (wasConnectedEmitted) {
        wasConnectedEmitted = false;
        const disconnectedSnapshot = MathCore.buildGamepadSnapshot({
          pressedSet: new Set(),
          bindings: activePreset.bindings,
          controllerType: activePreset.controllerType,
          mouseStick: { x: 0, y: 0 },
          timestamp: performance.now(),
          connected: false
        });
        emitGamepadEvent('gamepaddisconnected', disconnectedSnapshot);
      }
    }
    broadcastStatus(true);
  }

  function setEnabled(nextEnabled) {
    const target = Boolean(nextEnabled);
    if (target === enabled) {
      syncActiveLifecycle();
      return;
    }
    enabled = target;
    syncActiveLifecycle();
  }

  function applyConfig(payload) {
    if (!payload || typeof payload !== 'object') return;
    const prevType = activePreset ? activePreset.controllerType : 'xbox360';
    if (payload.preset) {
      activePreset = payload.preset;
      rebuildBoundCodesCache();
    }
    const nextType = activePreset ? activePreset.controllerType : 'xbox360';

    if (typeof payload.enabled === 'boolean') {
      setEnabled(payload.enabled);
    } else {
      syncActiveLifecycle();
    }

    if (isEffectivelyActive() && wasConnectedEmitted && prevType !== nextType) {
      const oldSnapshot = MathCore.buildGamepadSnapshot({
        pressedSet: new Set(),
        bindings: activePreset.bindings,
        controllerType: prevType,
        mouseStick: { x: 0, y: 0 },
        timestamp: performance.now(),
        connected: false
      });
      emitGamepadEvent('gamepaddisconnected', oldSnapshot);
      commitSnapshot(performance.now(), true);
      emitGamepadEvent('gamepadconnected', currentSnapshot);
    } else if (isEffectivelyActive()) {
      commitSnapshot(performance.now(), true);
    }

    broadcastStatus(true);
  }

  function requestStreamPointerLock(targetEl) {
    if (!isEffectivelyActive() || !activePreset.mouse || !activePreset.mouse.enabled) return;
    if (isPointerLocked()) return;

    const candidate = (targetEl && typeof targetEl.requestPointerLock === 'function')
      ? targetEl
      : (document.fullscreenElement || getActiveMediaElement() || document.body || document.documentElement);

    if (candidate && typeof candidate.requestPointerLock === 'function') {
      try {
        if (typeof candidate.focus === 'function') {
          candidate.focus({ preventScroll: true });
        }
        const res = candidate.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch (_err) {}
    }
  }

  function togglePointerLockOrEnabled() {
    if (!isPlayRoute()) return;

    if (!enabled) {
      window.postMessage({
        channel: CHANNEL,
        source: 'main',
        type: 'XPAD_TOGGLE_ENABLED',
        payload: { enabled: true }
      }, '*');
      setEnabled(true);
      requestStreamPointerLock(null);
      return;
    }

    if (activePreset.mouse && activePreset.mouse.enabled) {
      if (isPointerLocked()) {
        try { document.exitPointerLock(); } catch (_err) {}
      } else {
        requestStreamPointerLock(null);
      }
    } else {
      window.postMessage({
        channel: CHANNEL,
        source: 'main',
        type: 'XPAD_TOGGLE_ENABLED',
        payload: { enabled: false }
      }, '*');
      setEnabled(false);
    }
  }

  function hookedGetGamepads() {
    const realPads = Array.from(nativeGetGamepads() || []);
    if (!isEffectivelyActive()) return realPads;

    const merged = [currentSnapshot, null, null, null];
    for (let i = 0; i < realPads.length && i < 3; i++) {
      if (realPads[i]) {
        merged[i + 1] = realPads[i];
      }
    }
    return merged;
  }

  try {
    Object.defineProperty(Navigator.prototype, 'getGamepads', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: hookedGetGamepads
    });
    if ('webkitGetGamepads' in Navigator.prototype) {
      Object.defineProperty(Navigator.prototype, 'webkitGetGamepads', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: hookedGetGamepads
      });
    }
  } catch (_err) {
    try {
      navigator.getGamepads = hookedGetGamepads;
    } catch (_err2) {}
  }

  try {
    window.addEventListener = function (type, listener, options) {
      const res = nativeWindowAddEventListener(type, listener, options);
      if (type === 'gamepadconnected' && isEffectivelyActive() && typeof listener === 'function') {
        scheduleConnectNotification();
      }
      return res;
    };
  } catch (_err) {}

  try {
    const origPushState = history.pushState.bind(history);
    const origReplaceState = history.replaceState.bind(history);
    history.pushState = function () {
      const res = origPushState.apply(this, arguments);
      setTimeout(syncActiveLifecycle, 50);
      return res;
    };
    history.replaceState = function () {
      const res = origReplaceState.apply(this, arguments);
      setTimeout(syncActiveLifecycle, 50);
      return res;
    };
    nativeWindowAddEventListener('popstate', () => setTimeout(syncActiveLifecycle, 50));
  } catch (_err) {}

  function isSystemShortcutKey(e) {
    if (e.code === 'F11' || e.code === 'F12' || e.code === 'Escape') return true;
    if (e.shiftKey && (e.code === 'F9' || e.key === 'F9')) return true;
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyX') return true;
    return false;
  }

  function blockNativeEvent(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  nativeWindowAddEventListener('keydown', (e) => {
    if (e.shiftKey && (e.code === 'F9' || e.key === 'F9') && !e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat) {
      e.preventDefault();
      clearInputs();
      commitSnapshot(performance.now(), false);
      if (isPointerLocked() && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (_err) {}
      }
      return;
    }

    const toggleKey = (activePreset && activePreset.toggleKey) || 'F8';
    if (isPlayRoute() && e.code === toggleKey && !e.repeat) {
      blockNativeEvent(e);
      togglePointerLockOrEnabled();
      return;
    }

    if (!isEffectivelyActive() || isSystemShortcutKey(e)) return;
    if (!isPointerLocked() && isEditableElement(e.target)) return;

    const shouldSuppressStream = isPointerLocked() || hasLargeMediaStream() || isXboxPlayUrl();

    if (boundCodesSet.has(e.code)) {
      if (!pressedSet.has(e.code)) {
        pressedSet.add(e.code);
        commitSnapshot(performance.now(), false);
      }
      if (shouldSuppressStream || e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) {
        blockNativeEvent(e);
      }
    } else if (isPointerLocked() && !e.ctrlKey && !e.altKey && !e.metaKey) {
      blockNativeEvent(e);
    }
  }, true);

  nativeWindowAddEventListener('keyup', (e) => {
    if (!isEffectivelyActive() || isSystemShortcutKey(e)) return;
    const wasPressed = pressedSet.delete(e.code);
    if (wasPressed) commitSnapshot(performance.now(), false);
    const shouldSuppressStream = isPointerLocked() || hasLargeMediaStream() || isXboxPlayUrl();
    if (wasPressed && shouldSuppressStream) {
      blockNativeEvent(e);
    } else if (isPointerLocked() && !e.ctrlKey && !e.altKey && !e.metaKey) {
      blockNativeEvent(e);
    }
  }, true);

  nativeWindowAddEventListener('keypress', (e) => {
    if (!isEffectivelyActive() || isSystemShortcutKey(e)) return;
    if (!isPointerLocked() && isEditableElement(e.target)) return;
    const shouldSuppressStream = isPointerLocked() || hasLargeMediaStream() || isXboxPlayUrl();
    if (isPointerLocked() || (shouldSuppressStream && boundCodesSet.has(e.code))) {
      blockNativeEvent(e);
    }
  }, true);

  nativeWindowAddEventListener('mousedown', (e) => {
    if (!isEffectivelyActive()) return;
    if (e.target && e.target.closest && e.target.closest('#xpad-hud-root')) return;

    const mouseEnabled = activePreset.mouse && activePreset.mouse.enabled;
    const locked = isPointerLocked();
    const gameSurface = locked ? true : isActiveGameSurface(e.target);

    if (mouseEnabled && !locked && gameSurface && e.button === 0) {
      if (isResumePrompt(e.target)) {
        lockInitiatedOnResumePrompt = true;
        setTimeout(() => { lockInitiatedOnResumePrompt = false; }, 350);
      }
      requestStreamPointerLock(e.target);
      blockNativeEvent(e);
      return;
    }

    if (!locked && !gameSurface) return;

    const code = MathCore.normalizeMouseButtonCode(e.button);
    if (code && boundCodesSet.has(code)) {
      pressedSet.add(code);
      commitSnapshot(performance.now(), false);
    }

    blockNativeEvent(e);
  }, true);

  nativeWindowAddEventListener('mouseup', (e) => {
    if (!isEffectivelyActive()) return;
    const code = MathCore.normalizeMouseButtonCode(e.button);
    if (code && pressedSet.delete(code)) {
      commitSnapshot(performance.now(), false);
    }
    if (isPointerLocked() || isActiveGameSurface(e.target)) {
      blockNativeEvent(e);
    }
  }, true);

  for (const ptrEvt of ['pointerdown', 'pointerup', 'click', 'auxclick', 'contextmenu']) {
    nativeWindowAddEventListener(ptrEvt, (e) => {
      if (!isEffectivelyActive()) return;
      if (e.target && e.target.closest && e.target.closest('#xpad-hud-root')) return;
      if (ptrEvt === 'click' && (lockInitiatedOnResumePrompt || (!isPointerLocked() && isResumePrompt(e.target)))) {
        lockInitiatedOnResumePrompt = false;
        return;
      }
      if (isPointerLocked() || isActiveGameSurface(e.target)) {
        if (ptrEvt === 'pointerdown') {
          // Stop page pointerdown without calling preventDefault(), which would suppress mousedown/click
          e.stopImmediatePropagation();
        } else {
          blockNativeEvent(e);
        }
      }
    }, true);
  }

  nativeWindowAddEventListener('mousemove', (e) => {
    if (!isEffectivelyActive()) return;
    if (isPointerLocked()) {
      if (activePreset.mouse && activePreset.mouse.enabled) {
        const dx = e.movementX || 0;
        const dy = e.movementY || 0;
        // Guard against Chrome's initial cursor-warp spike right after pointer lock engages
        if (performance.now() - pointerLockedAt < 75 && (Math.abs(dx) > 250 || Math.abs(dy) > 250)) {
          blockNativeEvent(e);
          return;
        }
        if (typeof mouseDeltaListener === 'function') {
          mouseDeltaListener(dx, dy, e.timeStamp || performance.now());
        }
        mouseMapper.addDelta(dx, dy);
      }
      blockNativeEvent(e);
    } else if (isActiveGameSurface(e.target)) {
      blockNativeEvent(e);
    }
  }, true);

  for (const moveEvt of ['pointermove', 'pointerrawupdate']) {
    nativeWindowAddEventListener(moveEvt, (e) => {
      if (!isEffectivelyActive()) return;
      if (isPointerLocked() || isActiveGameSurface(e.target)) {
        e.stopImmediatePropagation();
      }
    }, true);
  }

  nativeWindowAddEventListener('wheel', (e) => {
    if (!isEffectivelyActive()) return;
    if (!isPointerLocked() && !isActiveGameSurface(e.target)) return;
    const code = e.deltaY < 0 ? 'WheelUp' : (e.deltaY > 0 ? 'WheelDown' : null);
    if (code && boundCodesSet.has(code)) {
      pressedSet.add(code);
      commitSnapshot(performance.now(), false);
      if (wheelTimers.has(code)) clearTimeout(wheelTimers.get(code));
      wheelTimers.set(code, setTimeout(() => {
        pressedSet.delete(code);
        commitSnapshot(performance.now(), false);
        wheelTimers.delete(code);
      }, 85));
    }
    blockNativeEvent(e);
  }, { capture: true, passive: false });

  document.addEventListener('pointerlockchange', () => {
    if (isPointerLocked()) {
      pointerLockedAt = performance.now();
      mouseMapper.reset();
    } else {
      clearInputs();
      commitSnapshot(performance.now(), false);
    }
    broadcastStatus(true);
  });

  nativeWindowAddEventListener('blur', () => {
    clearInputs();
    commitSnapshot(performance.now(), false);
    broadcastStatus(true);
  });

  nativeWindowAddEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.channel !== CHANNEL) return;
    if (event.data.source !== 'isolated') return;

    if (event.data.type === 'XPAD_CONFIG') {
      applyConfig(event.data.payload);
    } else if (event.data.type === 'XPAD_REQUEST_LOCK') {
      requestStreamPointerLock(null);
    } else if (event.data.type === 'XPAD_TOGGLE_FROM_HUD') {
      setEnabled(!enabled);
    } else if (event.data.type === 'XPAD_PING') {
      broadcastStatus(true);
    }
  });

  // Expose lightweight controller API for the bundled tester page
  root.__xpadTesterApi = {
    applyConfig,
    setEnabled,
    requestStreamPointerLock,
    onMouseDelta: (fn) => { mouseDeltaListener = typeof fn === 'function' ? fn : null; },
    getSnapshot: () => currentSnapshot
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
