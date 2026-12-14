# Local regression checks

From the app folder, run:

```powershell
npm test
```

This uses Node's built-in test runner; it adds no test dependencies and does not need a GPU. The checks cover the Electron entry/renderer wiring, the hardware-detection bridge and profile controls, the separate desktop companion's profile-aware frame and pixel budgets, and Auto recommendations for software rendering, missing or integrated graphics, dedicated GPUs, limited RAM/CPU, and disabled acceleration.

Run only the hardware recommendation cases with `npm run test:performance`.

These are quick regression checks for changes to the app. They do not imitate real Spotify, Steam, browser, installer, microphone, or desktop-window interactions; those still need a hands-on check on the target laptop. Companion render budgets are selected as follows: Auto uses the detected profile, Low caps the companion at 30 FPS and 0.72 pixel ratio, Balanced uses 45 FPS and 0.9 pixel ratio, and High uses 60 FPS and the display's available pixel ratio.
