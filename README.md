# SmartGym V1.9.6 — Phone Edition

A static, mobile-first workout assistant using on-device MediaPipe Pose Landmarker.

## V1.7 updates
- More permissive exercise-specific rep thresholds (still requires a detected movement cycle).
- Hold duration is tracked during the exercise's detected hold position for curls, shoulder press, squat and chest press variations.
- Every counted rep receives an estimated movement-quality score and hold duration.
- Completed sets save per-rep details and a set average score in local browser storage.
- Workout history expands to show each rep's hold duration and estimated score.
- Service worker cache version updated to v1.6.

## Important limitations
- Rep detection and scores are heuristic estimates based on 2D pose landmarks. They are not a certified assessment of exercise technique, joint loading, muscle activation or safety.
- The score is based on detected movement range relative to the current heuristic thresholds. Camera angle, body visibility, lighting, equipment occlusion and individual proportions can affect results.
- Hold duration is an estimate of time spent in the detected target position. It is not a measure of muscular tension or actual load.
- Video processing runs in the browser on the device. The app does not upload or save camera video.
- Workout history and settings are stored locally in the browser on that device. They do not automatically sync between devices.

## Deploy
This is a static site. Put `index.html`, `app.js`, `styles.css`, `manifest.webmanifest`, `service-worker.js` and the `assets` folder in the repository root. For Cloudflare Pages, use:
- Framework preset: None
- Build command: blank
- Build output directory: `.`

The app requires HTTPS for camera access and an internet connection to load MediaPipe assets from the CDN on first use.


## V1.7 Rest and ready activation
- Rep detection is paused throughout the rest period and the 3-second start countdown.
- An open-palm Give Me Five gesture can end the rest period early.
- If no gesture is detected, the app waits for the rest timer to finish, then starts the 3-second countdown automatically.
- Rep detection resumes only after the countdown reaches zero.
- Hand gesture recognition uses the MediaPipe Hand Landmarker model and requires a clear, visible open palm.


## V1.8 updates
- Completed workout can be restarted with Give Me Five; the new round resets the live set/rep counters while preserving completed-set history.
- Camera overlay now displays live Hold Duration and clear rest/completion instructions.
- Bicep Curl selects the clearer visible arm and displays LEFT ARM or RIGHT ARM, supporting single-arm curls.
- Service worker cache version updated to v1.8.

Note: single-arm selection is based on pose landmark visibility. It is an estimate and should be tested with the phone framing the working arm clearly.


## V1.9.6 UI startup fix
- MediaPipe is now loaded only after the user presses Start Camera.
- A MediaPipe CDN/import failure will no longer prevent exercise selection, customization, settings, and history controls from initializing.
- Service worker cache version updated to v1.9.4.


## V1.9.6 changes
- After the final set and rest period, Give Me Five opens next-exercise selection while keeping the camera running.
- Selecting the next exercise loads its saved preset and starts a 3-second countdown without restarting the camera.
- Rest and completed states pause pose inference; hand detection remains active for the Give Me Five gesture.
- Curl hold timing begins only after reaching the more contracted top position.
- Shoulder Press and Shoulder Fly are combined into one Shoulder Press / Fly movement option using a shared shoulder-raise detector. The detector accepts shoulder-level and overhead raises and does not distinguish the exercise subtype.


## V1.9.6 updates
- Final set completes immediately without starting a final rest timer.
- During an active set, one Give Me Five asks for confirmation; a second Give Me Five within 8 seconds confirms and opens exercise selection. If not confirmed, the prompt cancels and the set resumes.
- After selecting a new exercise, the camera remains active and the new exercise starts after the existing 3-second countdown. Stop Camera remains available to exit.
- Customize controls use native select pickers (iPhone-style scrolling selection) for reps, sets, and rest seconds.


## V1.9.6 changes
- The final set completes immediately; no final rest countdown is started.
- During an active exercise, the first open-palm Give Me Five asks for exit confirmation. A second open-palm gesture within 8 seconds confirms and opens exercise selection; otherwise the prompt cancels and the workout resumes.
- The camera stays on while choosing the next exercise. Stop Camera remains available to exit.
- Reps, sets, and rest duration are native select controls designed to use the iPhone picker interaction. Rest duration is adjustable from 0 to 300 seconds in 5-second increments.


## V1.9.6 updates
- Give Me Five exit confirmation window is now 3 seconds. If no second open-palm gesture is detected before the deadline, the confirmation is cancelled and the previous workout phase resumes.
- A large hand icon and centered in-camera alert show when Give Me Five is detected; the exit-confirmation prompt remains visible during the 3-second window.
- Shoulder Press / Fly mode now estimates the movement subtype from elbow-angle pattern: more-flexed reps are labelled Shoulder Press; consistently open-elbow reps are labelled Shoulder Fly. This is a heuristic estimate, not a guaranteed exercise classifier, and needs real-world testing.


## V1.9.7 — Non-blocking Give Me Five confirmation

- The first open-palm gesture during an active exercise now starts a 3-second confirmation window without changing the workout phase or pausing pose detection.
- Rep counting and normal exercise tracking continue during this window.
- A second distinct open-palm gesture (hand must close and reopen) within 3 seconds confirms exit and opens exercise selection.
- If no second gesture is detected before the 3-second deadline, the pending exit request is cancelled automatically and the workout continues.
- The service-worker cache name is bumped to v1-9-7.


## V1.9.8 — Optional Body Tracking Lock
- Added an optional Body Tracking Lock setting in Camera Options. It is off by default to preserve the existing single-pose behavior.
- When enabled, MediaPipe Pose Landmarker requests up to three poses and selects an initial visible body, then attempts to keep tracking the same torso location and scale.
- If the selected target cannot be matched nearby, rep counting is paused rather than automatically switching to a distant person. The camera status asks the user to return to the original position.
- This is an experimental heuristic tracker, not a persistent identity tracker or face recognition. It can still lose the target or confuse people who overlap or cross very close together.
- Change the setting while the camera is stopped; restart the camera to apply it. Video remains processed locally on the device.


## V1.9.11 — Simplified Pose Detection & Recovery
- Removed the experimental Body Tracking Lock option and all multi-person tracking heuristics. The app returns to one-person Pose Landmarker mode.
- Mobile inference is throttled to approximately 15 FPS to reduce sustained GPU/thermal load.
- Pose detection confidence thresholds were modestly relaxed to help reacquire a visible body.
- If the body disappears, the UI now shows a clear recovery prompt, clears incomplete movement/hold state to prevent false reps, and keeps the camera loop alive.
- If the body has been missing for more than 4.5 seconds after previously being detected, the Pose Landmarker is recreated to reset its internal tracking state.
- Repeated inference errors trigger a model restart; after GPU errors, the restart uses CPU delegate as a stability fallback. Rep totals and completed-set history are retained.
- This recovery can address lost tracking and recoverable inference errors. It cannot recover from a browser tab or main thread that is completely frozen by the browser/OS.


## V1.9.11 Rep-state recovery update
- Removed optional Body Tracking Lock (single-person pose mode remains).
- Bicep Curl no longer requires reaching the strict hold zone to complete a valid rep; hold timing still starts only at the stable top position.
- Brief low-confidence landmark gaps no longer immediately interrupt the curl state; sustained gaps reset only the incomplete movement state, preserving completed reps.
- Other exercise state machines release stale half-rep state after sustained invalid metrics.


## V1.9.11 – Layout stability update
- Removed the optional Body Tracking Lock (single-person pose detection remains).
- Prevented workout-history refreshes from shifting the document scroll position.
- Reserved a fixed history panel height so new local-history entries do not expand the page.
- Disabled browser scroll anchoring around the live app and history panel.
- Added layout containment to the camera frame so surrounding content updates do not resize/reflow the camera region.
- Bumped the service-worker cache version.


## V1.9.12 – Bicep Curl Exit Button
- Active Bicep Curl no longer listens for Give Me Five exit gestures, preventing an open palm during curls from stopping the workout.
- A dedicated Exit Bicep Curl button appears while a curl workout is active.
- The exit button uses a two-press confirmation within 3 seconds. Reps continue counting while confirmation is pending.
- Give Me Five remains available during Rest to start early and after Workout Completed to choose another exercise.


## V1.9.13 – Squat Detection and Framing
- Replaced the previous shoulder-to-ankle hip-drop estimate with a lower-body knee-angle cycle using hip, knee and ankle landmarks.
- A squat rep now requires reaching a moderate knee bend (about 140° or less) and returning to a standing knee angle (about 153° or more). The user does not need to squat to the floor.
- Squat detection no longer requires visible shoulders or head; hips, knees and ankles are the key landmarks.
- Squat camera guidance now asks the user to frame from waist/hips to feet. The pose overlay focuses on lower-body landmarks.
- A side or 30–45° front-side camera angle is recommended for more reliable knee-angle tracking.
- Thresholds are heuristic and may need adjustment for camera angle, body proportions and visibility; validate on-device before relying on rep counts.


## V1.9.14 – Squat Hip-Depth Detection
- Squat rep detection now combines knee flexion with downward hip travel relative to the upright starting position.
- The upright hip position is calibrated and gradually refreshed while standing.
- A rep begins only after knee flexion (about 158° or less) AND hip descent of about 10% of hip-to-ankle length.
- A rep completes when the user returns near upright (knee angle about 148° or more and hip position close to the standing baseline).
- The user does not need to squat to the floor. Hip descent is measured relative to the user's own standing position, not proximity to the ground.
- Squat detection uses the clearest visible side's hip, knee and ankle landmarks; side or 30–45° front-side camera placement is recommended.
- These are heuristic starting thresholds. Validate with the actual camera angle and adjust if needed.


## V1.9.15 – Multi-Person Skeleton Lock
- PoseLandmarker now detects up to four people in the camera frame.
- All detected skeletons are drawn grey until the user taps the intended skeleton.
- The tapped skeleton is highlighted cyan and is the only person used for rep and hold-time calculations.
- Other detected people remain grey and do not contribute to exercise metrics.
- The locked person is followed using the hip/shoulder center. If the person is lost, rep counting pauses rather than switching automatically to another person. Tap the intended skeleton again to re-lock.
- Lock is reset when the camera session is stopped/restarted.
- Multi-person tracking is based on MediaPipe pose landmark proximity, not a permanent biometric identity; crossing or very close subjects may require re-locking.


## V1.10.0 – Tabata, Planner and Training Journal
- Added five app sections: AI Workout, Tabata, Planner, Journal and Progress.
- Existing AI Workout and pose-tracking flow retained as the AI Workout page.
- Added configurable Tabata work seconds, rest seconds and rounds, with start, pause/resume and reset controls.
- Added a local Training Planner. Planned items remain outside the Journal until the user marks them complete.
- Completing a planned item asks for actual reps, weight and sets, then moves it into the Journal.
- Added manual completed-workout entry for workouts not performed with AI.
- Completed AI Workout sessions are added to the Journal after all target sets are completed; per-set reps and hold duration are retained.
- Added per-set weight editing in Journal for AI workout set records.
- Planner, Journal and Tabata settings are stored in browser localStorage on the device. Clearing Safari website data or using private browsing can remove or prevent persistence; data does not automatically sync between devices.
- Tabata timing uses wall-clock timestamps to reduce drift while the page is active. iOS Safari may suspend timers or audio when the app is backgrounded or the phone is locked; reliable lock-screen reminders are not included in this version.


## V1.10.1 updates
- Renamed the Tabata section to HIIT.
- Replaced numeric interval fields with scroll-wheel controls for work duration, rest duration and rounds; wheel changes play a soft tick using Web Audio after user interaction.
- Added BMI Calculator using height and weight.
- Added TDEE Calculator using the Mifflin-St Jeor equation and selectable activity multipliers.
- Calculator inputs are processed locally in the browser.
- Service worker cache updated to v1.10.1.

Limitations: BMI is a screening measure and does not measure body-fat percentage. TDEE is an estimate; actual energy needs vary and should be calibrated against weight trends. iOS Safari may restrict timer operation when the page is backgrounded or the phone is locked.
