# XPad — Chrome Virtual Gamepad Extension

A clean-room Manifest V3 Chrome extension that maps keyboard and mouse inputs into a virtual Xbox 360, PlayStation 5 DualSense, or PlayStation 4 DualShock 4 gamepad (`navigator.getGamepads()`) for Xbox Cloud Gaming (`xbox.com/play`) and local HTML5 gamepad testing.

## Architecture

```
chrome-virtual-gamepad/
├── manifest.json                 # Manifest V3 config (MAIN + ISOLATED content scripts)
├── icons/                        # Extension icons (16, 48, 128 px)
├── src/
│   ├── shared/
│   │   ├── defaults.js           # Standard Xbox/PS layouts, built-in presets, helpers
│   │   ├── storage.js            # Chrome storage persistence + JSON import/export validation
│   │   └── calibrator.js         # Mouse speed, polling rate & right-stick auto-calibration math
│   ├── background/
│   │   └── service-worker.js     # Defaults setup, badge status, popup & tab-injection handlers
│   ├── content/
│   │   ├── gamepad-math.js       # Input-to-gamepad math (deadzone, curve, smoothing, ADS, WASD norm)
│   │   ├── main-hook.js          # MAIN-world Gamepad API shim + Pointer Lock + input mapper
│   │   └── isolated-bridge.js    # ISOLATED-world settings bridge, auto-switch, floating HUD
│   ├── popup/
│   │   ├── popup.html            # Compact gaming popup UI
│   │   ├── popup.css             # Dark/light adaptive styles
│   │   └── popup.js              # Presets, sliders, keybind capture, import/export
│   └── tester/
│       ├── tester.html           # Built-in interactive virtual controller tester & visualizer
│       ├── tester.css
│       └── tester.js
└── tests/
    ├── gamepad-math.test.js      # Node.js unit tests (math, presets, calibrator, manifest)
    ├── e2e-chrome.test.js        # Automated Google Chrome extension, popup & calibrator E2E tests
    └── gameplay-e2e.test.js      # Automated real Chrome Pointer Lock FPS gameplay E2E test
```

## Features

- **Xbox & PlayStation Controller Emulation**:
  - Switch per-preset between **Xbox 360 (XInput — 17 buttons)**, **PlayStation 5 DualSense (18 buttons + Touchpad)**, and **PlayStation 4 DualShock 4 (18 buttons + Touchpad)**.
  - Displays matching Xbox (`A/B/X/Y`, `LB/RB/LT/RT`) or PlayStation (`✕/◯/□/△`, `L1/R1/L2/R2`, `L3/R3`, `Create/Share`, `Options`, `PS`, `Touchpad`) labels across the popup editor and tester.
- **Keyboard & Mouse Input Mapping**:
  - Multi-key bindings per button and directional stick axis (`KeyW`, `Space`, `Mouse0`, `Mouse2`, `WheelUp`, etc.).
  - Pointer Lock mouse-to-right-stick emulation with configurable **X/Y sensitivity**, **LT/L2 ADS sensitivity scale**, **deadzone compensation**, **response curve**, **smoothing**, **frame-drop persistence**, **Y-axis inversion**, and initial cursor-warp spike suppression.
  - Diagonal circular normalization for WASD left-stick movement.
- **Presets & Auto-Switch**:
  - Built-in presets for Xbox and PlayStation: *FPS / Action (Xbox)*, *PS5 DualSense — FPS / Action*, *PS4 DualShock 4 — Action / Adventure*, *Third-Person / Adventure (Xbox)*, *Racing / Driving*, and *Keyboard-Only RPG / Platformer*.
  - Create, duplicate, edit, delete, export, and import presets via JSON.
  - Auto-switch presets automatically when matching an Xbox Cloud Gaming URL slug or page title.
- **Built-in Controller Tester & Guided Arrow Calibrator**: Open **Test** or click **Calibrate** in **Mouse & Aim** to run a 4-step guided arrow calibration (Horizontal, Vertical, Quick Flick, Slow Precision) that measures your mouse speed & polling rate (`Hz`) and auto-tunes Right Stick sensitivity.
- **Live Tab Status & One-Click Activation**: The popup shows whether the active tab (`*.xbox.com`, `*.xboxlive.com`, `localhost`, `127.0.0.1`, or Chrome PWA app window) is hooked, auto-injects into open Xbox tabs on reload, and warns if your Quick Toggle Hotkey conflicts with a bound button.
- **Shortcuts**:
  - **Open Popup**: Press `Ctrl + Shift + X` (`Command + Shift + X` on Mac) anywhere in Chrome, or `Shift + F9` on supported/activated pages.
  - **Quick Toggle / Mouse Lock**: Press `F8` (customizable per preset) on supported pages to toggle the virtual controller and pointer lock on/off.

## Installation (Load Unpacked in Chrome)

1. Clone this repository:
   ```bash
   git clone https://github.com/vijayakumardevforge/chrome-virtual-gamepad.git
   ```
2. Open `chrome://extensions` in Google Chrome or Microsoft Edge.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the cloned `chrome-virtual-gamepad` folder.
5. Pin **XPad** to the toolbar, click **Test** to verify locally, or open `https://www.xbox.com/play`.

## Running Tests

Requires Node.js (v20+):

```bash
node --test tests/gamepad-math.test.js tests/e2e-chrome.test.js tests/gameplay-e2e.test.js
```

## Disclaimer & Important Notice

- **No Affiliation**: This project is an independent open-source accessibility and developer testing tool and is **not affiliated with, endorsed by, or sponsored by Microsoft Corporation, Sony Interactive Entertainment, or Epic Games, Inc.** All product names and trademarks belong to their respective owners.
- **Competitive Multiplayer Terms of Service**: This extension uses only standard browser Gamepad APIs and includes no anti-cheat bypass or evasion mechanisms. Using mouse-to-controller emulation in competitive multiplayer games (such as Fortnite) may violate those games' Terms of Service and risk account penalties.
