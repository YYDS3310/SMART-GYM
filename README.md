# SmartGym Web — Phone Edition V1.3

A mobile-first PWA prototype for camera-based rep counting and automatic rest timing. Pose inference runs in the browser on the device. Camera frames are not recorded or uploaded by this app. The MediaPipe library and model are downloaded from their public hosting URLs when the app first loads.

## Run locally on Windows

1. Install Python 3 (or use an existing Python installation).
2. Open PowerShell in this folder.
3. Run `py -m http.server 8000`.
4. On the same PC, open `http://localhost:8000`.

Camera access on an iPhone requires HTTPS. To test on a phone, deploy this folder to a static HTTPS host (for example GitHub Pages) or use a secure tunnel. Do not use an ordinary `http://192.168...` address for iPhone camera access.

## Add to iPhone Home Screen

1. Open the HTTPS site in Safari.
2. Tap Share.
3. Choose Add to Home Screen.
4. Launch SmartGym from the Home Screen.

## Notes and limitations

- V1.3 requests a portrait-oriented camera stream and displays workout metrics as an overlay inside the camera preview.
- Ultra-wide lens selection is browser/device-dependent. The app requests portrait capture, but iPhone Safari does not reliably expose a manual front-camera lens selector.
- Built-in muscle-growth presets (3 sets each): Bicep Curl 12 reps/60 sec; Shoulder Press 10 reps/90 sec; Squat 12 reps/90 sec; Machine Chest Press 12 reps/90 sec; Dumbbell Bench Press 10 reps/120 sec; Barbell Bench Press 8 reps/120 sec.
- Reaching the target rep count completes the set and starts the rest timer automatically. Custom reps, sets and rest duration are saved separately for each exercise.
- Choose the exercise before starting the camera.
- Keep the full body visible and well lit.
- Exercise detectors use heuristic pose geometry and need real-world calibration. They are not a validated fitness measurement system.
- Chest Press has three user-selected variations: Machine Chest Press, Dumbbell Bench Press, and Barbell Bench Press. The browser does not identify the equipment automatically; choose the variation before starting.
- For machine chest press, use a front-side camera angle (about 30–45 degrees). For dumbbell and barbell bench press, use a side view around bench/chest height. Keep the near-side shoulder, elbow and wrist visible.
- Chest press counting currently uses the visible arm's shoulder-elbow-wrist angle. Bar/handle occlusion, body position, camera angle and range of motion can reduce accuracy; validate with slow controlled reps before relying on the count.
- iOS Safari may pause camera processing when the app is backgrounded or the screen locks. Keep SmartGym open during a set.
- Browser vibration support varies; iOS Safari may not support the Vibration API. A short audio alert is also attempted after user interaction.
- No video is stored or uploaded. Workout set summaries are stored in browser localStorage.
