# SmartGym Web — Phone Edition V1.4

V1.4 adds best-effort front-camera selection and audio/voice workout cues on top of the V1.3 exercise presets and in-camera workout HUD.

## Update your existing GitHub Pages site
1. Download and unzip this package.
2. Open your existing `SMART-GYM` GitHub repository.
3. Upload the contents of the `SmartGym-Web` folder to the repository root, replacing the existing files when prompted. Keep the `assets` folder.
4. Wait for GitHub Pages to finish deploying, then open the site in Safari. If the old version remains, close the PWA/Safari tab and reopen; the service-worker cache has been bumped to V1.4.

## Camera wide-angle behavior
- The app first requests the front-facing camera so Safari can grant permission and reveal available camera labels.
- If Safari exposes a separately labelled front ultra-wide camera, Auto attempts to select it. The camera selector also lists labelled front-camera inputs when available.
- iOS Safari does not guarantee that every physical lens or Photo-app framing option is exposed to web pages. If no ultra-wide input is exposed, the app falls back to the default front camera. Software cannot create a wider optical field of view from a standard lens.
- Stop the camera before changing the camera selector, then start it again.

## Audio feedback
- Voice + sound: a soft cue for each counted rep, a two-tone set-complete cue, spoken 3-2-1 near the end of rest, then a start cue.
- Sound effects only: same timing with tones but no speech.
- Off: disables audio cues.
- Tap Start Camera once to initialize audio. iOS may require the page to remain open and audible; silent mode, volume, Bluetooth routing, and browser policies can affect playback.

## Existing features retained
- Bicep Curl, Shoulder Press, Squat, and three Chest Press variations.
- Muscle-growth presets and per-exercise customization.
- Target reps complete a set and start rest automatically.
- On-device pose inference; no video recording or upload.

## Important limitations
- Wide-angle availability must be confirmed on the actual iPhone 18 Pro in Safari. A Photo app zoom/framing option does not guarantee Safari exposes the same lens.
- Pose counting remains a prototype using heuristic movement thresholds. Test with slow controlled reps and verify counts.


Copyright © 2026 YYDS3310.
All Rights Reserved.

SmartGym is a proprietary software project.
No permission is granted to copy, modify,
distribute, or commercially use this software
without prior written permission.
- Keep Safari/PWA in the foreground; iOS can suspend camera processing when backgrounded or locked.
- MediaPipe assets are downloaded from their public CDN/model host when needed.

## Local testing on Windows
Run `py -m http.server 8000` in this folder and open `http://localhost:8000`. Camera access on iPhone requires HTTPS.
