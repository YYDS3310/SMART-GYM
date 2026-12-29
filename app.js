let FilesetResolver, PoseLandmarker, HandLandmarker;

const $ = (id) => document.getElementById(id);
const video = $("camera");
const canvas = $("overlay");
const ctx = canvas.getContext("2d");
const STORAGE_KEY = "smartgym-workout-history-v1";
const SETTINGS_KEY = "smartgym-exercise-settings-v1";
const PLANNER_KEY = "smartgym-planner-v1";
const JOURNAL_KEY = "smartgym-journal-v1";
const TABATA_KEY = "smartgym-tabata-settings-v1";
let plannerItems = loadLocalArray(PLANNER_KEY);
let journalEntries = loadLocalArray(JOURNAL_KEY);
let aiWorkoutSets = [];
let tabataTimerId = null;
let tabataRemaining = 60;
let tabataRoundNow = 0;
let tabataPhaseNow = "ready";
let tabataEndAt = 0;
let tabataPaused = false;
let tabataPausedPhase = "work";


const exerciseConfig = {
  curl: { name: "Bicep Curl", guide: "Face the camera with shoulders, elbows and wrists visible. SmartGym tracks left and right arms independently; curl one arm or alternate arms through a comfortable range.", metric: "elbow", top: 78, bottom: 142, start: "extended" },
  press: { name: "Shoulder Press / Fly", guide: "Face the camera with your upper body and both arms visible. Start with hands lowered, raise your arms outward and/or overhead to a comfortable shoulder-level or higher position, then lower them under control. This shared mode is a broad movement detector, not a classifier that distinguishes the two exercises.", metric: "shoulderRaise", top: 0.02, bottom: -0.08, start: "down" },
  squat: { name: "Squat", guide: "Frame from your waist/hips to your feet; your head and upper body do not need to be visible. Keep both hips, knees and ankles in frame. A side or 30–45° front-side camera angle helps knee-angle tracking. Lower to a comfortable squat, then stand tall.", metric: "kneeAngle", top: 140, bottom: 155, start: "standing" },
  chest: { name: "Chest Press", guide: "Choose your chest press variation and follow its camera-position guide.", metric: "chestElbow", top: 138, bottom: 112, start: "bent" }
};

const exercisePresets = {
  curl: { reps: 12, sets: 3, rest: 60 },
  press: { reps: 10, sets: 3, rest: 90 },
  squat: { reps: 12, sets: 3, rest: 90 },
  "chest-machine": { reps: 12, sets: 3, rest: 90 },
  "chest-dumbbell": { reps: 10, sets: 3, rest: 120 },
  "chest-barbell": { reps: 8, sets: 3, rest: 120 }
};
let savedSettings = loadSettings();
let targetReps = 12;
let targetSets = 3;

const chestVariants = {
  machine: {
    name: "Machine Chest Press",
    guide: "Sit in the machine as you normally train. Place the phone 30–45° to your front-side, around chest height. Keep the near-side shoulder, elbow and wrist visible. Start with elbows bent, press forward, then return under control.",
    top: 138, bottom: 112,
    camera: "Camera: front-side 30–45° · chest height · show shoulder, elbow and wrist."
  },
  dumbbell: {
    name: "Dumbbell Bench Press",
    guide: "Lie on the bench with dumbbells. Place the phone beside the bench at about chest height, showing your near-side shoulder, elbow and wrist. Keep the near arm visible as you lower the dumbbells and press them up.",
    top: 140, bottom: 110,
    camera: "Camera: side view · about bench/chest height · keep the near arm visible."
  },
  barbell: {
    name: "Barbell Bench Press",
    guide: "Lie on the bench with the barbell. Place the phone beside the bench, slightly toward the foot end if needed, at about chest height. Keep your near-side shoulder, elbow and wrist visible; the bar may hide the wrist, so adjust the angle until the arm landmarks are clear.",
    top: 140, bottom: 110,
    camera: "Camera: side view · chest height · avoid the bar blocking the near elbow or wrist."
  }
};

let selectedExercise = "curl";
let selectedChestVariant = "machine";
let landmarker = null;
let handLandmarker = null;
let visionTaskRunner = null;
let poseDelegate = "GPU";
let poseRecoveryInProgress = false;
let poseInferenceErrors = 0;
let lastPoseSeenAt = 0;
let lastPoseRecoveryAt = 0;
let lastPoseInferenceAt = 0;
let lastValidMetricAt = 0;
let cameraStream = null;
let availableFrontCameras = [];
let audioContext = null;
let audioUnlocked = false;
let lastSpokenCountdown = null;
let selectedCameraId = "auto";
let audioMode = localStorage.getItem("smartgym-audio-mode-v1") || "voice";
let running = false;
let rafId = null;
let lastVideoTime = -1;
let lastFrameAt = 0;
let frameCounter = 0;
let fpsStarted = performance.now();
let repCount = 0;
let setCount = 0;
let phase = "ready"; // ready | moving | rest
let movementPhase = "idle"; // idle | down | up
let lastRepAt = 0;
let restDeadline = 0;
let restStartedAt = 0;
let restDuration = 60;
let startDeadline = 0;
let lastReadyGestureAt = 0;
let readyGestureLatched = false;
let exitConfirmDeadline = 0;
let exitConfirmPending = false;
let lastPoseAt = 0;
let poseVisible = false;
let lastMetric = null;
let repDetails = [];
let curlArmState = { left: { phase: "idle", holdStartedAt: 0, holdCandidateAt: 0, peak: null, reps: 0, lastHoldSeconds: 0, lastSeenAt: 0 }, right: { phase: "idle", holdStartedAt: 0, holdCandidateAt: 0, peak: null, reps: 0, lastHoldSeconds: 0, lastSeenAt: 0 } };
let holdStartedAt = 0;
let currentHoldSeconds = 0;
let repStartMetric = null;
let repPeakMetric = null;
let squatStandingHipY = null;
let squatHipDropRatio = 0;
let toastTimeout = null;
let history = loadHistory();
// Multi-person selection: only the explicitly locked skeleton can drive workout counting.
let poseLocked = false;
let lockedPoseCenter = null;
let latestPoseSet = [];
let poseLockLost = false;

function showToast(message) {
  const toast = $("toast"); toast.textContent = message; toast.classList.add("show");
  clearTimeout(toastTimeout); toastTimeout = setTimeout(() => toast.classList.remove("show"), 2600);
}
function loadHistory() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); } catch { return []; } }
function loadSettings() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"); } catch { return {}; } }
function settingsKey() { return selectedExercise === "chest" ? `chest-${selectedChestVariant}` : selectedExercise; }
function activePreset() { return exercisePresets[settingsKey()]; }
function applyExerciseSettings() { const preset=activePreset(); const saved=savedSettings[settingsKey()] || preset; targetReps=Number.isFinite(Number(saved.reps)) ? Number(saved.reps) : preset.reps; targetSets=Number.isFinite(Number(saved.sets)) ? Number(saved.sets) : preset.sets; restDuration=Number.isFinite(Number(saved.rest)) ? Number(saved.rest) : preset.rest; $("targetReps").value=String(targetReps); $("targetSets").value=String(targetSets); $("restDuration").value=String(restDuration); updatePresetSummary(); }
function saveExerciseSettings() { savedSettings[settingsKey()]={reps:targetReps,sets:targetSets,rest:restDuration}; localStorage.setItem(SETTINGS_KEY,JSON.stringify(savedSettings)); updatePresetSummary(); }
function updatePresetSummary() { $("presetSummary").textContent=`${targetReps} reps · ${targetSets} sets · ${restDuration} sec rest`; }
function loadLocalArray(key) {
  try { const value = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function savePlanner() { localStorage.setItem(PLANNER_KEY, JSON.stringify(plannerItems)); renderPlanner(); renderProgress(); }
function saveJournal() { localStorage.setItem(JOURNAL_KEY, JSON.stringify(journalEntries)); renderJournal(); renderProgress(); }
function localDateValue(date = new Date()) {
  const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,"0"),d=String(date.getDate()).padStart(2,"0");
  return `${y}-${m}-${d}`;
}
function renderPlanner() {
  const root=$("plannerList"); if(!root)return;
  if(!plannerItems.length){root.innerHTML='<p class="empty">No planned workouts yet. Add your next training above.</p>';return;}
  root.innerHTML=plannerItems.slice().sort((a,b)=>(a.date||"").localeCompare(b.date||"")).map(item=>`
    <article class="module-item">
      <div class="module-item-main"><strong>${escapeHtml(item.workoutName)}</strong><small>${escapeHtml(item.exercise)} · ${escapeHtml(item.date||"No date")}</small>
      <small>${item.sets} sets · ${item.reps} reps${item.weight!==null&&item.weight!==undefined?` · ${item.weight} kg`:" · Weight not set"}</small></div>
      <div class="module-item-actions"><button class="button primary small-button" data-complete-plan="${item.id}">Complete</button><button class="text-button" data-delete-plan="${item.id}">Delete</button></div>
    </article>`).join("");
}
function renderJournal() {
  const root=$("journalList"); if(!root)return;
  if(!journalEntries.length){root.innerHTML='<p class="empty">No completed workouts yet. Complete a planned workout or finish an AI workout.</p>';return;}
  root.innerHTML=journalEntries.slice().sort((a,b)=>(b.completedAt||"").localeCompare(a.completedAt||"")).map(entry=>`
    <article class="module-item journal-entry"><div class="module-item-main"><strong>${escapeHtml(entry.name||"Workout")}</strong><small>${new Date(entry.completedAt||Date.now()).toLocaleString()} · ${escapeHtml(entry.source||"Manual")}</small>
    ${(entry.exercises||[]).map((ex,exIndex)=>`<small>• ${escapeHtml(ex.name)}${ex.equipment?` · ${escapeHtml(ex.equipment)}`:""} — ${ex.sets||1} sets × ${ex.reps||0} reps${ex.weight!==null&&ex.weight!==undefined?` · ${ex.weight} kg`:""}${ex.duration?` · ${ex.duration}s`:""}</small>${(ex.setDetails||[]).map((set,setIndex)=>`<small class="set-detail-line">Set ${set.set||setIndex+1}: ${set.reps||0} reps · ${set.weight===null||set.weight===undefined?"Weight not set":`${set.weight} kg`}${set.holdSeconds?` · ${Number(set.holdSeconds).toFixed(1)}s hold`:""} <button class="text-button inline-edit" data-edit-set-weight="${entry.id}" data-ex-index="${exIndex}" data-set-index="${setIndex}">Edit</button></small>`).join("")}`).join("")}</div>
    <div class="module-item-actions"><button class="text-button" data-edit-weight="${entry.id}">Edit Weight</button><button class="text-button" data-delete-journal="${entry.id}">Delete</button></div></article>`).join("");
}
function renderProgress() {
  const root=$("progressSummary"); if(!root)return;
  const ai=journalEntries.filter(x=>x.source==="AI Workout").length;
  const manual=journalEntries.length-ai;
  const exercises=journalEntries.reduce((n,x)=>n+(x.exercises||[]).length,0);
  const totalSets=journalEntries.reduce((n,x)=>(x.exercises||[]).reduce((s,e)=>s+(Number(e.sets)||0),n),0);
  root.innerHTML=`<div class="progress-card"><small>Completed Workouts</small><strong>${journalEntries.length}</strong></div><div class="progress-card"><small>AI Workouts</small><strong>${ai}</strong></div><div class="progress-card"><small>Manual / Planned</small><strong>${manual}</strong></div><div class="progress-card"><small>Total Sets</small><strong>${totalSets}</strong></div><div class="progress-card"><small>Exercises Logged</small><strong>${exercises}</strong></div><div class="progress-card"><small>Upcoming Plans</small><strong>${plannerItems.length}</strong></div>`;
}
function completePlannerItem(id) {
  const index=plannerItems.findIndex(x=>x.id===id); if(index<0)return;
  const item=plannerItems[index];
  const actualReps=prompt(`Actual reps completed for ${item.exercise}:`,String(item.reps));
  if(actualReps===null)return;
  const actualWeight=prompt("Actual weight in kg (leave blank if not used):",item.weight??"");
  if(actualWeight===null)return;
  const actualSets=prompt("Actual number of sets completed:",String(item.sets));
  if(actualSets===null)return;
  plannerItems.splice(index,1);
  journalEntries.unshift({id:`journal-${Date.now()}`,name:item.workoutName,source:"Manual / Planner",completedAt:new Date().toISOString(),exercises:[{name:item.exercise,equipment:item.equipment||"",sets:Math.max(1,Number(actualSets)||item.sets),reps:Math.max(0,Number(actualReps)||0),weight:actualWeight.trim()===""?null:Number(actualWeight),setDetails:Array.from({length:Math.max(1,Number(actualSets)||item.sets)},(_,i)=>({set:i+1,reps:Math.max(0,Number(actualReps)||0),weight:actualWeight.trim()===""?null:Number(actualWeight)}))}]});
  savePlanner(); saveJournal(); showToast("Completed plan moved to Journal");
}
function getHiitSettings(){const v=id=>Number($(id).dataset.value||0);return {work:v("workMinutesWheel")*60+v("workSecondsWheel"),rest:v("restMinutesWheel")*60+v("restSecondsWheel"),rounds:v("roundsWheel")};}
function startTabata(){const {work,rest,rounds}=getHiitSettings();if(work<1){showToast("Work duration must be at least 1 second");return;}localStorage.setItem(TABATA_KEY,JSON.stringify({work,rest,rounds}));if(tabataTimerId)clearInterval(tabataTimerId);tabataRoundNow=1;tabataPhaseNow="work";tabataRemaining=work;tabataPaused=false;tabataEndAt=Date.now()+work*1000;tabataTimerId=setInterval(tickTabata,200);renderTabata();}
function renderTabata() {
  if(!$("tabataClock"))return;
  const seconds=Math.max(0,Math.ceil(tabataRemaining));
  $("tabataClock").textContent=`${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;
  $("tabataPhase").textContent=tabataPhaseNow==="ready"?"READY":tabataPhaseNow==="work"?"WORK":tabataPhaseNow==="rest"?"REST":tabataPhaseNow==="paused"?"PAUSED":"COMPLETE";
  $("tabataRound").textContent=`ROUND ${tabataRoundNow} / ${getHiitSettings().rounds}`;
  $("tabataStart").disabled=tabataPhaseNow==="work"||tabataPhaseNow==="rest";
  $("tabataPause").disabled=tabataPhaseNow==="ready"||tabataPhaseNow==="complete";
  $("tabataPause").textContent=tabataPaused?"Resume":"Pause";
}
function tickTabata() {
  if(tabataPaused)return;
  tabataRemaining=Math.max(0,(tabataEndAt-Date.now())/1000);
  if(tabataRemaining<=0) {
    const {work,rest,rounds}=getHiitSettings();
    if(tabataPhaseNow==="work"&&rest>0){tabataPhaseNow="rest";tabataRemaining=rest;}
    else if(tabataPhaseNow==="rest"&&tabataRoundNow<rounds){tabataRoundNow++;tabataPhaseNow="work";tabataRemaining=work;}
    else if(tabataPhaseNow==="work"&&tabataRoundNow<rounds){tabataRoundNow++;tabataPhaseNow="work";tabataRemaining=work;}
    else {tabataPhaseNow="complete";tabataRemaining=0;clearInterval(tabataTimerId);tabataTimerId=null;showToast("HIIT complete");renderTabata();return;}
    tabataEndAt=Date.now()+tabataRemaining*1000;
  }
  renderTabata();
}
function pauseTabata() {
  if(tabataPhaseNow==="ready"||tabataPhaseNow==="complete")return;
  if(!tabataPaused){tabataRemaining=Math.max(0,(tabataEndAt-Date.now())/1000);tabataPausedPhase=tabataPhaseNow;tabataPaused=true;tabataPhaseNow="paused";}
  else {tabataPaused=false;tabataPhaseNow=tabataPausedPhase;tabataEndAt=Date.now()+tabataRemaining*1000;}
  renderTabata();
}
function resetTabata() {
  if(tabataTimerId)clearInterval(tabataTimerId);tabataTimerId=null;tabataPaused=false;tabataPhaseNow="ready";tabataRoundNow=0;tabataRemaining=getHiitSettings().work||60;renderTabata();
}
let wheelAudioContext=null;
function playWheelTick(){try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;wheelAudioContext=wheelAudioContext||new AC();if(wheelAudioContext.state==="suspended")wheelAudioContext.resume();const o=wheelAudioContext.createOscillator(),g=wheelAudioContext.createGain();o.type="sine";o.frequency.value=1050;g.gain.setValueAtTime(.0001,wheelAudioContext.currentTime);g.gain.exponentialRampToValueAtTime(.035,wheelAudioContext.currentTime+.004);g.gain.exponentialRampToValueAtTime(.0001,wheelAudioContext.currentTime+.028);o.connect(g);g.connect(wheelAudioContext.destination);o.start();o.stop(wheelAudioContext.currentTime+.032);}catch{}}
function makeWheel(id,max,initial,offset=0){const root=$(id);root.innerHTML="";for(let i=0;i<=max;i++){const el=document.createElement("button");el.type="button";el.className="wheel-item";el.textContent=String(i+offset).padStart(2,"0");el.addEventListener("click",()=>root.scrollTo({top:i*42,behavior:"smooth"}));root.appendChild(el);}root.dataset.value=String(initial+offset);let settle;const update=()=>{const i=Math.max(0,Math.min(max,Math.round(root.scrollTop/42))),v=i+offset;if(Number(root.dataset.value)!==v){root.dataset.value=String(v);playWheelTick();}root.querySelectorAll(".wheel-item").forEach((e,j)=>e.classList.toggle("selected",j===i));};root.addEventListener("scroll",()=>{update();clearTimeout(settle);settle=setTimeout(()=>{const i=Math.max(0,Math.min(max,Math.round(root.scrollTop/42)));root.scrollTo({top:i*42,behavior:"smooth"});root.dataset.value=String(i+offset);},100);},{passive:true});root.scrollTop=initial*42;update();}
function initHiitWheels(){let v={work:60,rest:3,rounds:8};try{v={...v,...JSON.parse(localStorage.getItem(TABATA_KEY)||"{}")};}catch{}makeWheel("workMinutesWheel",59,Math.floor(v.work/60));makeWheel("workSecondsWheel",59,v.work%60);makeWheel("restMinutesWheel",59,Math.floor(v.rest/60));makeWheel("restSecondsWheel",59,v.rest%60);makeWheel("roundsWheel",29,Math.max(1,Math.min(30,v.rounds))-1,1);}
function updateCalculators(){const h=Number($("calcHeight").value),w=Number($("calcWeight").value),age=Number($("calcAge").value),sex=$("calcSex").value,activity=Number($("calcActivity").value);if(h>0&&w>0){const bmi=w/((h/100)**2),label=bmi<18.5?"Underweight":bmi<25?"Healthy range":bmi<30?"Overweight":"Obesity range";$("bmiResult").innerHTML=`<span>BMI</span><strong>${bmi.toFixed(1)}</strong><small>${label} · Adult screening categories</small>`;}else $("bmiResult").innerHTML="<span>BMI</span><strong>—</strong><small>Enter valid height and weight</small>";if(h>0&&w>0&&age>0){const bmr=10*w+6.25*h-5*age+(sex==="male"?5:-161),tdee=Math.round(bmr*activity);$("tdeeResult").innerHTML=`<span>Estimated daily calories</span><strong>${tdee.toLocaleString()} kcal</strong><small>BMR ${Math.round(bmr).toLocaleString()} kcal × activity factor ${activity}</small>`;}else $("tdeeResult").innerHTML="<span>Estimated daily calories</span><strong>—</strong><small>Enter valid details</small>";}
function showPage(pageId) {
  document.querySelectorAll(".app-page").forEach(page=>{const active=page.id===pageId;page.hidden=!active;page.classList.toggle("active",active);});
  document.querySelectorAll(".main-tab").forEach(tab=>tab.classList.toggle("active",tab.dataset.page===pageId));
  if(pageId==="plannerPage")renderPlanner(); if(pageId==="journalPage")renderJournal(); if(pageId==="progressPage")renderProgress(); if(pageId==="calculatorsPage")updateCalculators();
}
function saveHistory() { localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(0, 50))); renderHistory(); }
function renderHistory() {
  const root = $("historyList");
  // History refreshes must never move the page while the camera/pose loop is active.
  const pageScrollY = window.scrollY;
  const historyScrollTop = root.scrollTop;
  if (!history.length) { root.innerHTML = '<p class="empty">Your completed sets will appear here.</p>'; return; }
  root.innerHTML = history.slice(0, 12).map(item => {
    const details = Array.isArray(item.repDetails) ? item.repDetails : [];
    const average = details.length ? Math.round(details.reduce((sum, rep) => sum + (rep.score || 0), 0) / details.length) : null;
    const rows = details.map((rep, index) => `<div class="rep-history-row"><span>Rep ${index + 1}${rep.side ? ` · ${rep.side.toUpperCase()}` : ""}</span><span>${Number(rep.holdSeconds || 0).toFixed(1)}s hold</span><b>${Math.round(rep.score || 0)}/100</b></div>`).join("");
    return `<details class="history-set"><summary><span><strong>${escapeHtml(item.exercise)} · Set ${item.set}</strong><small>${new Date(item.date).toLocaleString()}</small></span><span class="history-set-score">${item.reps} reps${average === null ? "" : ` · ${average}/100`}</span></summary><div class="rep-history-details">${rows || '<small class="muted">No per-rep details available for this older set.</small>'}</div></details>`;
  }).join("");
  root.scrollTop = historyScrollTop;
  if (Math.abs(window.scrollY - pageScrollY) > 1) window.scrollTo({ top: pageScrollY, left: 0, behavior: "instant" });
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function currentExerciseName() {
  return selectedExercise === "chest" ? chestVariants[selectedChestVariant].name : exerciseConfig[selectedExercise].name;
}
function currentGuide() {
  return selectedExercise === "chest" ? chestVariants[selectedChestVariant].guide : exerciseConfig[selectedExercise].guide;
}
function updateUI() {
  $("setCount").textContent = setCount;
  $("repCount").textContent = repCount;
  $("overlayReps").textContent = `${repCount}/${targetReps}`;
  $("overlaySets").textContent = `SET ${Math.min(setCount+1,targetSets)}/${targetSets}`;
  $("overlayExercise").textContent = currentExerciseName().toUpperCase();
  if ($("overlaySide")) $("overlaySide").textContent = selectedExercise === "curl" ? `LEFT ${curlArmState.left.reps} · RIGHT ${curlArmState.right.reps}` : "BOTH SIDES";
  $("overlayTimer").textContent = $("timerDisplay").textContent;
    if ($("overlaySide") && selectedExercise === "curl") $("overlaySide").textContent = `LEFT ${curlArmState.left.reps} · RIGHT ${curlArmState.right.reps}`;
  $("overlayTimerLabel").textContent = phase === "rest" ? "RESTING · GIVE ME FIVE TO START" : phase === "starting" ? "GET READY" : phase === "complete" ? "WORKOUT COMPLETE" : phase === "selecting" ? "CHOOSE NEXT EXERCISE" : exitConfirmPending ? (selectedExercise === "curl" ? "PRESS EXIT AGAIN TO CONFIRM" : "GIVE ME FIVE AGAIN TO EXIT") : "REST TIMER";
  if ($("overlayInstruction")) {
    $("overlayInstruction").textContent = phase === "rest" ? "REST: movement detection paused · Open palm to start early" : phase === "complete" ? "WORKOUT COMPLETE · Open palm to choose another exercise" : phase === "selecting" ? "CHOOSE AN EXERCISE ABOVE · Camera stays on" : exitConfirmPending ? (selectedExercise === "curl" ? "EXIT? PRESS THE EXIT BUTTON AGAIN WITHIN 3 SECONDS" : "EXIT? GIVE ME FIVE AGAIN WITHIN 3 SECONDS · KEEP MOVING") : phase === "starting" ? "GET READY · Movement detection paused" : "MOVE THROUGH A CONTROLLED RANGE";
  }
  $("exerciseLabel").textContent = currentExerciseName();
  $("guideTitle").textContent = currentExerciseName();
  $("guideText").textContent = currentGuide();
  if ($("chestVariantRow")) {
    $("chestVariantRow").hidden = selectedExercise !== "chest";
    $("chestVariantNote").textContent = selectedExercise === "chest" ? chestVariants[selectedChestVariant].camera : "";
  }
  $("repHint").textContent = phase === "rest" ? "Resting · Rep detection paused" : phase === "starting" ? "Starting soon · Rep detection paused" : phase === "complete" ? "Workout complete · Open palm to choose next exercise" : phase === "selecting" ? "Choose your next exercise above" : exitConfirmPending ? (selectedExercise === "curl" ? "Press Confirm Exit within 3 seconds · reps continue counting" : "Give Me Five again within 3 seconds to exit · reps continue counting") : phase === "moving" ? "Movement detected" : "Waiting for movement";
  $("detectionState").textContent = !running ? "Not started" : phase === "rest" ? "Resting · Pose detection paused" : phase === "starting" ? "Get ready · Detection paused" : phase === "complete" ? "Workout complete · Camera ready" : phase === "selecting" ? "Select next exercise" : exitConfirmPending ? (selectedExercise === "curl" ? "Tracking reps · Confirm Exit available" : "Tracking reps · Give Me Five again within 3 seconds to exit") : phase === "moving" ? "Tracking reps" : "Ready";
  $("timerState").textContent = phase === "rest" ? "GIVE ME FIVE TO START EARLY" : phase === "starting" ? "GET READY · STARTING IN 3" : phase === "complete" ? "OPEN PALM TO CHOOSE NEXT EXERCISE" : phase === "selecting" ? "CHOOSE AN EXERCISE ABOVE · CAMERA STAYS ON" : exitConfirmPending ? (selectedExercise === "curl" ? "PRESS EXIT AGAIN WITHIN 3 SECONDS" : "GIVE ME FIVE AGAIN WITHIN 3 SECONDS TO EXIT") : `AUTO START AT ${targetReps} REPS`;
  const curlExit = $("curlExitButton");
  if (curlExit) {
    const showCurlExit = running && selectedExercise === "curl" && (phase === "ready" || phase === "moving");
    curlExit.hidden = !showCurlExit;
    curlExit.textContent = exitConfirmPending && selectedExercise === "curl" ? "Confirm Exit" : "Exit Bicep Curl";
    curlExit.setAttribute("aria-label", exitConfirmPending && selectedExercise === "curl" ? "Confirm exit Bicep Curl within three seconds" : "Request exit from Bicep Curl");
  }
  $("overlayReps").textContent = `${repCount}/${targetReps}`;
}
function selectExercise(key) {
  const cameraActive = running;
  if (cameraActive && phase !== "selecting") {
    showToast("Finish the workout, then Give Me Five to choose another exercise.");
    return;
  }
  selectedExercise = key;
  exitConfirmPending = false; exitConfirmDeadline = 0;
  // Multi-page modules: Planner, Journal, Tabata and Progress.
document.querySelectorAll(".main-tab").forEach(tab=>tab.addEventListener("click",()=>showPage(tab.dataset.page)));
$("plannerForm").addEventListener("submit",e=>{
  e.preventDefault();
  const weight=$("planWeight").value.trim();
  plannerItems.push({id:`plan-${Date.now()}`,workoutName:$("planName").value.trim(),date:$("planDate").value,exercise:$("planExercise").value.trim(),equipment:$("planEquipment").value.trim(),sets:Math.max(1,Number($("planSets").value)||1),reps:Math.max(1,Number($("planReps").value)||1),weight:weight===""?null:Number(weight),status:"planned",createdAt:new Date().toISOString()});
  savePlanner();e.target.reset();$("planSets").value=3;$("planReps").value=10;showToast("Added to Training Planner");
});
$("plannerList").addEventListener("click",e=>{
  const complete=e.target.closest("[data-complete-plan]"); const del=e.target.closest("[data-delete-plan]");
  if(complete){completePlannerItem(complete.dataset.completePlan);return;}
  if(del){plannerItems=plannerItems.filter(x=>x.id!==del.dataset.deletePlan);savePlanner();showToast("Plan deleted");}
});
$("manualJournalForm").addEventListener("submit",e=>{
  e.preventDefault();
  const weight=$("manualWeight").value.trim(),duration=$("manualDuration").value.trim();
  journalEntries.unshift({id:`manual-${Date.now()}`,name:$("manualName").value.trim(),source:"Manual",completedAt:new Date().toISOString(),exercises:[{name:$("manualExercise").value.trim(),equipment:$("manualEquipment").value.trim(),sets:Math.max(1,Number($("manualSets").value)||1),reps:Math.max(0,Number($("manualReps").value)||0),weight:weight===""?null:Number(weight),duration:duration===""?null:Number(duration),setDetails:Array.from({length:Math.max(1,Number($("manualSets").value)||1)},(_,i)=>({set:i+1,reps:Math.max(0,Number($("manualReps").value)||0),weight:weight===""?null:Number(weight),duration:duration===""?null:Number(duration)}))}]});
  saveJournal();e.target.reset();$("manualSets").value=3;$("manualReps").value=10;showToast("Workout saved to Journal");
});
$("journalList").addEventListener("click",e=>{
  const del=e.target.closest("[data-delete-journal]"),edit=e.target.closest("[data-edit-weight]"),setEdit=e.target.closest("[data-edit-set-weight]");
  if(del){journalEntries=journalEntries.filter(x=>x.id!==del.dataset.deleteJournal);saveJournal();showToast("Journal entry deleted");return;}
  if(setEdit){
    const entry=journalEntries.find(x=>x.id===setEdit.dataset.editSetWeight);
    const ex=entry?.exercises?.[Number(setEdit.dataset.exIndex)];
    const set=ex?.setDetails?.[Number(setEdit.dataset.setIndex)];
    if(!set)return;
    const value=prompt("Actual weight for this set in kg (leave blank to clear):",set.weight??"");
    if(value===null)return;
    set.weight=value.trim()===""?null:Number(value);saveJournal();showToast("Set weight updated");return;
  }
  if(edit){
    const entry=journalEntries.find(x=>x.id===edit.dataset.editWeight);if(!entry||!entry.exercises?.length)return;
    const current=entry.exercises[0].weight??"";
    const value=prompt("Enter actual weight in kg (leave blank to clear):",String(current));
    if(value===null)return;
    entry.exercises[0].weight=value.trim()===""?null:Number(value);
    saveJournal();showToast("Journal weight updated");
  }
});
$("tabataStart").addEventListener("click",startTabata);
$("tabataPause").addEventListener("click",pauseTabata);
$("tabataReset").addEventListener("click",resetTabata);
initHiitWheels();tabataRemaining=getHiitSettings().work||60;renderTabata();renderPlanner();renderJournal();renderProgress();["calcHeight","calcWeight","calcAge","calcSex","calcActivity"].forEach(id=>$(id).addEventListener("input",updateCalculators));["calcSex","calcActivity"].forEach(id=>$(id).addEventListener("change",updateCalculators));updateCalculators();
$("planDate").value=localDateValue();

document.querySelectorAll(".exercise-card").forEach(b => b.classList.toggle("selected", b.dataset.exercise === key));
  repCount = 0; setCount = 0; repDetails = [];
  curlArmState = { left: { phase: "idle", holdStartedAt: 0, holdCandidateAt: 0, peak: null, reps: 0, lastHoldSeconds: 0, lastSeenAt: 0 }, right: { phase: "idle", holdStartedAt: 0, holdCandidateAt: 0, peak: null, reps: 0, lastHoldSeconds: 0, lastSeenAt: 0 } };
  holdStartedAt = 0; currentHoldSeconds = 0; repStartMetric = null; repPeakMetric = null;
  movementPhase = "idle"; squatStandingHipY = null; squatHipDropRatio = 0; lastRepAt = 0; restDeadline = 0; restStartedAt = 0;
  applyExerciseSettings();
  if (cameraActive) {
    phase = "starting";
    startDeadline = performance.now() + 3000;
    lastSpokenCountdown = null;
    readyGestureLatched = true;
    $("timerCard").classList.remove("timer-active");
    $("timerProgress").style.width = "0%";
    $("timerDisplay").textContent = "00:03";
    showToast(`${currentExerciseName()} selected · Starting in 3 seconds`);
    speak(`${currentExerciseName()} selected. Get ready`);
  } else {
    phase = "ready";
    startDeadline = 0;
  }
  updateUI();
}

function angle(a,b,c) {
  const ba = {x:a.x-b.x,y:a.y-b.y}; const bc = {x:c.x-b.x,y:c.y-b.y};
  const dot = ba.x*bc.x + ba.y*bc.y;
  const mag = Math.hypot(ba.x,ba.y)*Math.hypot(bc.x,bc.y);
  if (!mag) return NaN;
  return Math.acos(Math.max(-1,Math.min(1,dot/mag))) * 180 / Math.PI;
}
function midpoint(a,b) { return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2,visibility:Math.min(a.visibility??1,b.visibility??1)}; }
function getCurlArmMetrics(lm) {
  const point = i => lm[i];
  const result = {};
  for (const [side, ids] of Object.entries({ left:[11,13,15], right:[12,14,16] })) {
    const pts = ids.map(point);
    const visibility = Math.min(...pts.map(p => p.visibility ?? 1));
    result[side] = visibility < .38 ? null : { value: angle(pts[0], pts[1], pts[2]), confidence: visibility, side };
  }
  return result;
}
function updateCurlArm(side, metric, now) {
  const state = curlArmState[side];
  // Brief landmark dropouts should not freeze the arm state. Only reset this arm
  // after it has genuinely been unavailable for a sustained period.
  if (!metric || !Number.isFinite(metric.value)) {
    if (state.lastSeenAt && now - state.lastSeenAt > 1500) {
      state.phase = "idle"; state.peak = null; state.holdStartedAt = 0;
      state.holdCandidateAt = 0; state.lastHoldSeconds = 0;
    }
    return;
  }
  state.lastSeenAt = now;
  // Partial-range tolerant thresholds; each arm is tracked independently.
  const bottom = 150, top = 112, holdExit = 128;
  if (state.phase === "idle" && metric.value > bottom) state.phase = "extended";
  if (state.phase === "extended" && metric.value < 138) {
    state.phase = "flexing"; state.peak = metric.value; state.holdStartedAt = 0; state.holdCandidateAt = 0;
  }
  if (state.phase === "flexing") {
    state.peak = state.peak === null ? metric.value : Math.min(state.peak, metric.value);
    // Hold timing starts only after a stable top position. A rep does NOT require
    // reaching the hold zone: a valid partial curl can still complete on lowering.
    if (metric.value <= top) {
      if (!state.holdCandidateAt) state.holdCandidateAt = now;
      if (now - state.holdCandidateAt >= 250) { state.phase = "holding"; state.holdStartedAt = state.holdCandidateAt; }
    } else {
      state.holdCandidateAt = 0;
      // If the user reverses direction before the strict hold threshold, continue
      // the rep cycle instead of leaving the state stuck in `flexing` indefinitely.
      if (state.peak !== null && state.peak < 138 && metric.value > holdExit) {
        state.phase = "lowering"; state.lastHoldSeconds = 0;
      }
    }
  }
  if (state.phase === "holding") {
    state.peak = state.peak === null ? metric.value : Math.min(state.peak, metric.value);
    if (metric.value > holdExit) {
      const held = state.holdStartedAt ? Math.max(0, (now-state.holdStartedAt)/1000) : 0;
      state.holdStartedAt = 0; state.holdCandidateAt = 0; state.phase = "lowering"; state.lastHoldSeconds = held; currentHoldSeconds = held;
    }
  }
  if (state.phase === "lowering" && metric.value > bottom && now - lastRepAt > 400) {
    state.reps += 1;
    const range = state.peak === null ? 0 : Math.max(0, Math.min(1, (bottom-state.peak)/(bottom-top)));
    const score = Math.max(50, Math.min(100, Math.round(55 + range * 40)));
    registerRep(now, state.lastHoldSeconds || 0, score, side);
    state.phase = "extended"; state.peak = null; state.lastHoldSeconds = 0;
  }
}
function getLiveHoldStartedAt() {
  if (selectedExercise !== "curl") return holdStartedAt;
  const starts = [curlArmState.left.holdStartedAt, curlArmState.right.holdStartedAt].filter(Boolean);
  return starts.length ? Math.max(...starts) : 0;
}
function getMetric(lm) {
  const L = (i) => lm[i];
  const minVis = (...pts) => Math.min(...pts.map(p => p.visibility ?? 1));
  if (selectedExercise === "curl") {
    const left = [L(11),L(13),L(15)], right = [L(12),L(14),L(16)];
    const useLeft = minVis(...left) >= minVis(...right);
    const [s,e,w] = useLeft ? left : right;
    if (minVis(s,e,w) < .48) return null;
    return {value: angle(s,e,w), confidence:minVis(s,e,w), side:useLeft?"left":"right"};
  }
  if (selectedExercise === "press") {
    const shoulders = midpoint(L(11),L(12));
    const wrists = midpoint(L(15),L(16));
    const elbows = midpoint(L(13),L(14));
    const visibility = minVis(L(11),L(12),L(13),L(14),L(15),L(16));
    if (visibility < .45) return null;
    // Positive when wrists are above shoulder level; near zero captures a lateral shoulder-fly position.
    const torsoSpan = Math.max(.12, Math.abs(midpoint(L(23),L(24)).y - shoulders.y));
    return {value:(shoulders.y - wrists.y) / torsoSpan, confidence:visibility, elbowAngle:angle(shoulders,elbows,wrists)};
  }
  if (selectedExercise === "chest") {
    // Bench and machine pressing are best tracked from a side / front-side view.
    // Use the most visible single arm instead of averaging both arms, which can
    // hide the elbow angle when the athlete is lying on a bench.
    const left = [L(11), L(13), L(15)];
    const right = [L(12), L(14), L(16)];
    const leftVisibility = minVis(...left);
    const rightVisibility = minVis(...right);
    const useLeft = leftVisibility >= rightVisibility;
    const [shoulder, elbow, wrist] = useLeft ? left : right;
    const visibility = useLeft ? leftVisibility : rightVisibility;
    if (visibility < .48) return null;
    return { value: angle(shoulder, elbow, wrist), confidence: visibility, side: useLeft ? "left" : "right" };
  }
  // Squat tracking focuses on the lower body: hip-knee-ankle landmarks.
  // The upper body/head can remain outside the camera frame.
  const left = [L(23), L(25), L(27)];
  const right = [L(24), L(26), L(28)];
  const leftVisibility = minVis(...left);
  const rightVisibility = minVis(...right);
  const leftAngle = leftVisibility >= .42 ? angle(...left) : null;
  const rightAngle = rightVisibility >= .42 ? angle(...right) : null;
  const validSides = [];
  if (leftVisibility >= .42 && Number.isFinite(leftAngle)) {
    validSides.push({ angle:leftAngle, hip:L(23), knee:L(25), ankle:L(27), visibility:leftVisibility });
  }
  if (rightVisibility >= .42 && Number.isFinite(rightAngle)) {
    validSides.push({ angle:rightAngle, hip:L(24), knee:L(26), ankle:L(28), visibility:rightVisibility });
  }
  if (!validSides.length) return null;
  // Prefer the clearest side view. Averaging both sides can hide hip travel in a 3/4 camera view.
  validSides.sort((a,b) => b.visibility-a.visibility);
  const side = validSides[0];
  const legLength = Math.hypot(side.hip.x-side.ankle.x, side.hip.y-side.ankle.y);
  return {
    value:side.angle,
    confidence:side.visibility,
    hipY:side.hip.y,
    kneeY:side.knee.y,
    ankleY:side.ankle.y,
    legLength:Math.max(.12, legLength),
    side: side === validSides[0] ? "visible" : "visible"
  };
}
function startHold(now, metricValue) {
  if (!holdStartedAt) holdStartedAt = now;
  if (repPeakMetric === null) repPeakMetric = metricValue;
  else if (selectedExercise === "curl" || selectedExercise === "chest") repPeakMetric = Math.max(repPeakMetric, metricValue);
  else repPeakMetric = Math.max(repPeakMetric, metricValue);
}
function stopHold(now) {
  const seconds = holdStartedAt ? Math.max(0, (now - holdStartedAt) / 1000) : 0;
  holdStartedAt = 0;
  currentHoldSeconds = seconds;
  return seconds;
}
function estimateRepScore(metric, holdSeconds) {
  // A transparent heuristic estimate, not a clinical or certified form assessment.
  const cfg = selectedExercise === "chest" ? chestVariants[selectedChestVariant] : exerciseConfig[selectedExercise];
  let score = 70;
  if (selectedExercise === "curl" || selectedExercise === "chest") {
    const span = Math.max(1, Math.abs(cfg.top - cfg.bottom));
    const range = repPeakMetric === null ? 0 : Math.abs(repPeakMetric - cfg.bottom);
    score = 55 + Math.min(40, (range / span) * 30);
  } else if (selectedExercise === "press") {
    const span = Math.max(.05, Math.abs(cfg.top - cfg.bottom));
    const range = repPeakMetric === null ? 0 : Math.abs(repPeakMetric - cfg.bottom);
    score = 55 + Math.min(40, (range / span) * 30);
  } else {
    const span = Math.max(.04, Math.abs(cfg.top - cfg.bottom));
    const range = repPeakMetric === null ? 0 : Math.abs(repPeakMetric - cfg.bottom);
    score = 55 + Math.min(40, (range / span) * 30);
  }
  // Hold duration is recorded separately and does not penalize a rep.
  return Math.max(50, Math.min(100, Math.round(score)));
}
function updateRepDetection(metric, now) {
  if (phase === "complete" || !metric || !Number.isFinite(metric.value)) return;
  lastMetric = metric.value;
  const cfg = selectedExercise === "chest" ? chestVariants[selectedChestVariant] : exerciseConfig[selectedExercise];
  if (selectedExercise === "curl") {
    // One rep: extended -> flexed -> extended. Use elbow angle with hysteresis.
    if (movementPhase === "idle" && metric.value > cfg.bottom) movementPhase = "extended";
    if (movementPhase === "extended" && metric.value < cfg.top) { movementPhase = "flexing"; startHold(now, metric.value); }
    if (movementPhase === "flexing") startHold(now, metric.value);
    if (movementPhase === "flexing" && metric.value > cfg.bottom && now-lastRepAt > 550) {
      const held = stopHold(now); registerRep(now, held, estimateRepScore(metric, held)); movementPhase = "extended"; repPeakMetric = null;
    }
  } else if (selectedExercise === "chest") {
    // Seated machine chest press: bent elbows -> extended -> bent again.
    if (movementPhase === "idle" && metric.value < cfg.bottom) movementPhase = "bent";
    if (movementPhase === "bent" && metric.value > cfg.top) { movementPhase = "extending"; startHold(now, metric.value); }
    if (movementPhase === "extending") startHold(now, metric.value);
    if (movementPhase === "extending" && metric.value < cfg.bottom && now-lastRepAt > 650) {
      const held = stopHold(now); registerRep(now, held, estimateRepScore(metric, held)); movementPhase = "bent"; repPeakMetric = null;
    }
  } else if (selectedExercise === "press") {
    // Shared shoulder raise pattern: arms lowered -> shoulder-level or overhead hold -> lowered.
    // This intentionally accepts both lateral-fly height and overhead-press height.
    if (movementPhase === "idle" && metric.value < cfg.bottom) movementPhase = "down";
    if (movementPhase === "down" && metric.value >= cfg.top) { movementPhase = "up"; startHold(now, metric.value); }
    if (movementPhase === "up") startHold(now, metric.value);
    if (movementPhase === "up" && metric.value < cfg.bottom && now-lastRepAt > 650) {
      const held = stopHold(now); registerRep(now, held, estimateRepScore(metric, held)); movementPhase = "down"; repPeakMetric = null;
    }
  } else {
    // Squat: require BOTH knee flexion and a noticeable downward hip movement.
    // Hip travel is normalized to hip-to-ankle length; there is no requirement to reach the floor.
    const squatStandAngle = 148;
    const squatKneeBendAngle = 158;
    const minHipDropRatio = 0.10;
    const returnHipDropRatio = 0.045;
    if (movementPhase === "idle" && metric.value >= squatStandAngle) {
      squatStandingHipY = metric.hipY;
      movementPhase = "standing";
    }
    if (movementPhase === "standing") {
      if (metric.value >= squatStandAngle) {
        squatStandingHipY = squatStandingHipY === null
          ? metric.hipY
          : squatStandingHipY * 0.92 + metric.hipY * 0.08;
      }
      const hipDrop = squatStandingHipY === null ? 0 : metric.hipY - squatStandingHipY;
      squatHipDropRatio = hipDrop / metric.legLength;
      if (metric.value <= squatKneeBendAngle && squatHipDropRatio >= minHipDropRatio) {
        movementPhase = "descending";
        repPeakMetric = metric.value;
        startHold(now, metric.value);
      }
    }
    if (movementPhase === "descending") {
      const hipDrop = squatStandingHipY === null ? 0 : metric.hipY - squatStandingHipY;
      squatHipDropRatio = hipDrop / metric.legLength;
      repPeakMetric = repPeakMetric === null ? metric.value : Math.min(repPeakMetric, metric.value);
      startHold(now, metric.value);
      if (metric.value >= squatStandAngle && squatHipDropRatio <= returnHipDropRatio && now-lastRepAt > 700) {
        const held = stopHold(now);
        registerRep(now, held, estimateRepScore(metric, held));
        movementPhase = "standing";
        squatStandingHipY = metric.hipY;
        squatHipDropRatio = 0;
        repPeakMetric = null;
      }
    }
  }
}
function unlockAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioContext) audioContext = new AudioCtx();
    if (audioContext.state === "suspended") audioContext.resume();
    audioUnlocked = true;
  } catch (err) { console.warn("Audio unavailable", err); }
}
function tone(frequency=880, duration=.12, delay=0, volume=.12) {
  if (audioMode === "off" || !audioContext || !audioUnlocked) return;
  try {
    const start = audioContext.currentTime + delay;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = "sine"; osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    osc.connect(gain); gain.connect(audioContext.destination);
    osc.start(start); osc.stop(start + duration + .02);
  } catch {}
}
function speak(text) {
  if (audioMode !== "voice" || !audioUnlocked || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text));
    utterance.lang = "en-US"; utterance.rate = 0.9; utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  } catch {}
}
function playRepCue() { tone(740,.075,0,.075); }
function playSetCompleteCue() { tone(880,.16,0,.13); tone(1175,.24,.19,.13); }
function playStartCue() { tone(660,.13,0,.12); tone(990,.22,.17,.13); }
function applyAudioMode() {
  const select = $("audioMode"); if (select) select.value = audioMode;
  localStorage.setItem("smartgym-audio-mode-v1", audioMode);
}
async function findFrontCameras() {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(d => d.kind === "videoinput" && (/front|user|facetime|selfie/i.test(d.label) || /front.*ultra.?wide|ultra.?wide.*front/i.test(d.label)));
}
async function openPreferredCamera() {
  const base = { audio:false, video:{ facingMode:{ideal:"user"}, width:{ideal:1080}, height:{ideal:1920}, aspectRatio:{ideal:9/16}, frameRate:{ideal:30,max:30} } };
  cameraStream = await navigator.mediaDevices.getUserMedia(base);
  // Permission unlocks device labels. Prefer an explicitly labelled front ultra-wide input if Safari exposes one.
  availableFrontCameras = await findFrontCameras();
  const ultra = availableFrontCameras.find(d => /ultra.?wide|front.*wide|wide.*front/i.test(d.label));
  const requestedId = selectedCameraId !== "auto" ? selectedCameraId : ultra?.deviceId;
  if (requestedId && requestedId !== cameraStream.getVideoTracks()[0]?.getSettings?.().deviceId) {
    const first = cameraStream; cameraStream = null; first.getTracks().forEach(t=>t.stop());
    try { cameraStream = await navigator.mediaDevices.getUserMedia({audio:false,video:{deviceId:{exact:requestedId},width:{ideal:1080},height:{ideal:1920},aspectRatio:{ideal:9/16},frameRate:{ideal:30,max:30}}}); }
    catch (err) { console.warn("Preferred front lens unavailable; using default front camera", err); cameraStream = await navigator.mediaDevices.getUserMedia(base); selectedCameraId = "auto"; }
  }
  populateCameraChoices();
}
function populateCameraChoices() {
  const select = $("cameraLens"); if (!select) return;
  const current = selectedCameraId;
  select.innerHTML = '<option value="auto">Auto · widest available</option>';
  availableFrontCameras.forEach((device, index) => {
    const option = document.createElement("option"); option.value = device.deviceId;
    option.textContent = device.label || `Front camera ${index+1}`; select.appendChild(option);
  });
  if ([...select.options].some(o=>o.value===current)) select.value=current; else select.value="auto";
}

function isOpenPalm(hand) {
  if (!hand || hand.length < 21) return false;
  // Require the four fingers to be extended and spread from the palm; thumb can vary by camera angle.
  const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
  const wrist = hand[0];
  const fingers = [[8,6],[12,10],[16,14],[20,18]];
  const extended = fingers.filter(([tip,pip]) => dist(hand[tip],wrist) > dist(hand[pip],wrist) * 1.12).length;
  const spread = dist(hand[8],hand[20]);
  return extended >= 3 && spread > .10;
}
function beginStartCountdown(now, reason = "Rest complete") {
  if (phase !== "rest" || setCount >= targetSets) return;
  phase = "starting"; startDeadline = now + 3000; restDeadline = 0; readyGestureLatched = true;
  movementPhase = "idle"; holdStartedAt = 0; currentHoldSeconds = 0; repPeakMetric = null;
  $("timerCard").classList.remove("timer-active");
  $("timerProgress").style.width = "0%";
  speak(reason === "Give Me Five" ? "Ready" : "Rest complete");
  tone(760,.12);
  showToast(reason === "Give Me Five" ? "Ready gesture detected · Starting in 3 seconds" : "Rest complete · Starting in 3 seconds");
  updateUI();
}
function tickStartCountdown(now) {
  if (phase !== "starting") return;
  const left = Math.max(0, startDeadline - now);
  const seconds = Math.ceil(left / 1000);
  $("timerDisplay").textContent = `00:0${seconds}`;
  $("timerState").textContent = seconds > 0 ? `STARTING IN ${seconds}` : "GO!";
  $("overlayTimer").textContent = $("timerDisplay").textContent;
    if ($("overlaySide") && selectedExercise === "curl") $("overlaySide").textContent = `LEFT ${curlArmState.left.reps} · RIGHT ${curlArmState.right.reps}`;
  if (seconds > 0 && lastSpokenCountdown !== seconds) {
    lastSpokenCountdown = seconds;
    if (audioMode === "voice") speak(String(seconds));
    tone(seconds === 1 ? 1046 : 760,.1);
  }
  if (left <= 0) {
    phase = "ready"; startDeadline = 0; lastSpokenCountdown = null; readyGestureLatched = false;
    repCount = 0; repDetails = []; movementPhase = "idle"; lastRepAt = now;
    $("timerDisplay").textContent = "00:00";
    speak("Go"); playStartCue(); showToast("Workout started · Rep detection active"); updateUI();
  }
}
function handleCurlExitButton() {
  if (!running || selectedExercise !== "curl" || !["ready", "moving"].includes(phase)) return;
  const now = performance.now();
  if (exitConfirmPending && exitConfirmDeadline && now <= exitConfirmDeadline) {
    exitConfirmPending = false;
    exitConfirmDeadline = 0;
    readyGestureLatched = false;
    phase = "selecting";
    showToast("Bicep Curl stopped. Choose another exercise or stop the camera to exit.");
    updateUI();
    document.querySelector(".setup")?.scrollIntoView({behavior:"smooth", block:"start"});
    return;
  }
  exitConfirmPending = true;
  exitConfirmDeadline = now + 3000;
  showToast("Exit requested. Press Confirm Exit within 3 seconds. Reps will keep counting.");
  updateUI();
}

function detectReadyGesture(now) {
  const gesturePhases = ["rest", "complete", "ready", "moving"];
  if (!gesturePhases.includes(phase) || !handLandmarker || now - lastReadyGestureAt < 350) return;
  // During active Bicep Curl, an open palm is a normal part of the movement, never an exit command.
  // Give Me Five remains enabled in Rest and Workout Completed states.
  if (selectedExercise === "curl" && (phase === "ready" || phase === "moving")) return;
  try {
    const result = handLandmarker.detectForVideo(video, now);
    const hands = result.landmarks || [];
    const openPalm = hands.some(isOpenPalm);
    if (openPalm && !readyGestureLatched) {
      readyGestureLatched = true;
      lastReadyGestureAt = now;
      if (phase === "rest") {
        beginStartCountdown(now, "Give Me Five");
      } else if (phase === "complete") {
        phase = "selecting";
        exitConfirmPending = false;
        exitConfirmDeadline = 0;
        showToast("Choose another exercise, or stop the camera to exit.");
        updateUI();
        document.querySelector(".setup")?.scrollIntoView({behavior:"smooth", block:"start"});
      } else if (phase === "ready" || phase === "moving") {
        if (exitConfirmPending && exitConfirmDeadline && now <= exitConfirmDeadline) {
          exitConfirmPending = false;
          exitConfirmDeadline = 0;
          phase = "selecting";
          showToast("Exercise stopped. Choose another exercise or stop the camera to exit.");
          updateUI();
          document.querySelector(".setup")?.scrollIntoView({behavior:"smooth", block:"start"});
        } else {
          exitConfirmPending = true;
          exitConfirmDeadline = now + 3000;
          showToast("Exit request detected. Give Me Five again within 3 seconds to stop. Reps will keep counting.");
          updateUI();
        }
      }
    }
    if (!openPalm) readyGestureLatched = false;
  } catch (err) { console.warn("Ready gesture detection unavailable", err); }
}
function tickExitConfirmation(now) {
  if (exitConfirmPending && exitConfirmDeadline && now >= exitConfirmDeadline) {
    exitConfirmPending = false;
    exitConfirmDeadline = 0;
    readyGestureLatched = false;
    showToast("Exit request cancelled. Keep going with your workout.");
    updateUI();
  }
}

function registerRep(now, holdSeconds = 0, score = 75, side = null) {
  if (phase === "complete") return;
  repCount += 1;
  repDetails.push({ holdSeconds: Number(holdSeconds.toFixed(2)), score, side, time: new Date().toISOString() }); playRepCue(); phase = "moving"; lastRepAt = now; lastPoseAt = now;
  $("repCount").textContent = repCount; $("repHint").textContent = "Movement detected";
  $("detectionState").textContent = "Tracking reps";
  updateUI();
  if (repCount >= targetReps) finishSet();
}
function finishSet() {
  exitConfirmPending = false; exitConfirmDeadline = 0;
  if (repCount <= 0 || phase === "rest") return;
  setCount += 1;
  const completedSet = {exercise:currentExerciseName(),set:setCount,reps:repCount,repDetails:repDetails.slice(),averageScore:repDetails.length ? Math.round(repDetails.reduce((sum, rep) => sum + rep.score, 0) / repDetails.length) : null,date:new Date().toISOString()};
  history.unshift(completedSet);
  aiWorkoutSets.push({set:setCount,reps:repCount,weight:null,repDetails:repDetails.slice()});
  saveHistory();
  if (selectedExercise === "curl") curlArmState = { left: { phase: "idle", holdStartedAt: 0, peak: null, reps: 0 }, right: { phase: "idle", holdStartedAt: 0, peak: null, reps: 0 } };
  playSetCompleteCue(); speak("Set complete");
  repDetails = []; lastSpokenCountdown = null;
  if (setCount >= targetSets) {
    journalEntries.unshift({
      id:`ai-${Date.now()}`,
      name:`${currentExerciseName()} Workout`,
      source:"AI Workout",
      completedAt:new Date().toISOString(),
      exercises:[{name:currentExerciseName(),sets:aiWorkoutSets.length,reps:aiWorkoutSets.reduce((sum,s)=>sum+s.reps,0),weight:null,setDetails:aiWorkoutSets.map(s=>({set:s.set,reps:s.reps,weight:null,holdSeconds:s.repDetails.length?s.repDetails.reduce((n,r)=>n+(r.holdSeconds||0),0):0}))}]
    });
    aiWorkoutSets=[];
    saveJournal();
    phase = "complete"; restStartedAt = 0; restDeadline = 0;
    $("timerDisplay").textContent = "00:00"; $("timerProgress").style.width = "100%";
    $("timerCard").classList.remove("timer-active");
    speak("Workout complete. No rest needed. Open your palm to choose another exercise.");
    showToast(`All ${targetSets} sets completed · No final rest needed`);
  } else if (restDuration <= 0) {
    phase = "rest"; restStartedAt = performance.now(); restDeadline = restStartedAt;
    $("timerCard").classList.add("timer-active");
    beginStartCountdown(performance.now(), "Rest complete");
  } else {
    phase = "rest"; restStartedAt = performance.now(); restDeadline = restStartedAt + restDuration*1000;
    $("timerCard").classList.add("timer-active");
    showToast(`Set ${setCount}/${targetSets} completed · Rest started`);
  }
  updateUI();
  if (navigator.vibrate) navigator.vibrate([100,60,100]);
}
function cancelRestForNewSet() {
  phase = "moving"; restDeadline = 0; restStartedAt = 0;
  $("timerCard").classList.remove("timer-active");
  $("timerDisplay").textContent = "00:00"; $("timerProgress").style.width = "0%";
  showToast("Next set detected · Rest timer cancelled");
}
function tickRest(now) {
  if (phase !== "rest") return;
  const remainingMs = Math.max(0, restDeadline - now);
  const seconds = Math.ceil(remainingMs/1000);
  $("timerDisplay").textContent = `${String(Math.floor(seconds/60)).padStart(2,"0")}:${String(seconds%60).padStart(2,"0")}`;
  const elapsed = Math.max(0, now-restStartedAt);
  $("timerProgress").style.width = `${Math.min(100,elapsed/(restDuration*1000)*100)}%`;
  if (seconds <= 3 && seconds >= 1 && lastSpokenCountdown !== seconds) {
    lastSpokenCountdown = seconds;
    if (audioMode === "voice") speak(String(seconds));
    tone(seconds===1?1046:760,.11,0,.11);
  }
  if (seconds <= 0) {
    restDeadline = 0;
    if (setCount >= targetSets) {
      phase = "complete"; $("timerDisplay").textContent = "00:00"; $("timerCard").classList.remove("timer-active");
      speak("Workout complete. Great work."); playSetCompleteCue(); showToast("Workout complete · Great work!");
      if (navigator.vibrate) navigator.vibrate([250,100,250,100,450]);
    } else {
      beginStartCountdown(now, "Rest complete");
    }
    updateUI();
  }
}
function playBeep() {
  try { const AudioCtx = window.AudioContext || window.webkitAudioContext; if (!AudioCtx) return; const ac = new AudioCtx(); const osc=ac.createOscillator(); const gain=ac.createGain(); osc.connect(gain); gain.connect(ac.destination); osc.frequency.value=880; gain.gain.value=.12; osc.start(); osc.stop(ac.currentTime+.22); osc.onended=()=>ac.close(); } catch {}
}
function poseCenter(landmarks) {
  // Hips are the most stable identity anchor for both full-body and lower-body squat framing.
  const candidates = [23,24,11,12].map(i=>landmarks[i]).filter(p=>p && (p.visibility??1)>.35);
  if (!candidates.length) return null;
  return {x:candidates.reduce((v,p)=>v+p.x,0)/candidates.length,
          y:candidates.reduce((v,p)=>v+p.y,0)/candidates.length};
}
function poseDistance(a,b) { return Math.hypot(a.x-b.x,a.y-b.y); }
function drawPoseSet(poses, selectedIndex=-1) {
  const w=canvas.width,h=canvas.height; ctx.clearRect(0,0,w,h);
  const squatMode=selectedExercise==='squat';
  const links=squatMode
    ? [[23,24],[23,25],[25,27],[24,26],[26,28],[27,29],[28,30],[27,31],[28,32]]
    : [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,29],[28,30],[29,31],[30,32]];
  const indices=squatMode?[23,24,25,26,27,28,29,30,31,32]:Array.from({length:22},(_,i)=>i+11);
  poses.forEach((lm,index)=>{
    const selected=index===selectedIndex;
    ctx.lineWidth=Math.max(2,w*.004);
    ctx.strokeStyle=selected?'#35e6ff':'#929ba3';
    ctx.fillStyle=selected?'#35e6ff':'#aab2b9';
    ctx.globalAlpha=selected?1:.58;
    for(const [a,b] of links){const p=lm[a],q=lm[b];if(p&&q&&(p.visibility??1)>.40&&(q.visibility??1)>.40){ctx.beginPath();ctx.moveTo(p.x*w,p.y*h);ctx.lineTo(q.x*w,q.y*h);ctx.stroke();}}
    for(const i of indices){const p=lm[i];if(p&&(p.visibility??1)>.45){ctx.beginPath();ctx.arc(p.x*w,p.y*h,Math.max(2,w*.005),0,Math.PI*2);ctx.fill();}}
    ctx.globalAlpha=1;
  });
}
function selectPoseAt(clientX,clientY){
  if(!latestPoseSet.length)return;
  const r=canvas.getBoundingClientRect();
  // Preview is mirrored horizontally.
  const point={x:1-(clientX-r.left)/r.width,y:(clientY-r.top)/r.height};
  let chosen=-1,best=Infinity;
  latestPoseSet.forEach((lm,i)=>{
    const visible=lm.filter(p=>p&&(p.visibility??1)>.35);
    if(!visible.length)return;
    const d=Math.min(...visible.map(p=>poseDistance(point,{x:p.x,y:p.y})));
    if(d<best){best=d;chosen=i;}
  });
  if(chosen>=0&&best<.22){
    const center=poseCenter(latestPoseSet[chosen]);
    if(center){poseLocked=true;lockedPoseCenter=center;poseLockLost=false;drawPoseSet(latestPoseSet,chosen);showToast('Skeleton locked · Cyan = you · Grey = other people.');}
  }
}
canvas.addEventListener('click',e=>selectPoseAt(e.clientX,e.clientY));
canvas.addEventListener('touchend',e=>{if(e.changedTouches&&e.changedTouches[0]){const t=e.changedTouches[0];selectPoseAt(t.clientX,t.clientY);}},{passive:true});

async function createPoseModel(delegate = poseDelegate) {
  if (!visionTaskRunner) throw new Error("Vision runtime is not ready");
  return PoseLandmarker.createFromOptions(visionTaskRunner, {
    baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task", delegate },
    runningMode: "VIDEO", numPoses: 4,
    minPoseDetectionConfidence: .50, minPosePresenceConfidence: .45, minTrackingConfidence: .45
  });
}
async function loadModel() {
  $("poseStatus").textContent = "LOADING AI MODEL…";
  // MediaPipe is loaded only after the user starts the camera; UI remains usable if the CDN is unavailable.
  if (!FilesetResolver) {
    ({ FilesetResolver, PoseLandmarker, HandLandmarker } = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14"));
  }
  visionTaskRunner = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  landmarker = await createPoseModel(poseDelegate);
  handLandmarker = await HandLandmarker.createFromOptions(visionTaskRunner, {
    baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO", numHands: 2, minHandDetectionConfidence: .55, minHandPresenceConfidence: .5, minTrackingConfidence: .5
  });
}
async function recoverPoseModel(reason, useCpuFallback = false) {
  const now = performance.now();
  if (!running || poseRecoveryInProgress || now - lastPoseRecoveryAt < 12000) return;
  poseRecoveryInProgress = true;
  lastPoseRecoveryAt = now;
  $("poseStatus").textContent = useCpuFallback ? "RESTARTING AI · STABILITY MODE…" : "REACQUIRING BODY…";
  poseVisible = false;
  movementPhase = "idle";
  holdStartedAt = 0;
  currentHoldSeconds = 0;
  curlArmState.left.holdStartedAt = 0; curlArmState.left.holdCandidateAt = 0;
  curlArmState.right.holdStartedAt = 0; curlArmState.right.holdCandidateAt = 0;
  try {
    landmarker?.close();
    landmarker = null;
    if (useCpuFallback) poseDelegate = "CPU";
    landmarker = await createPoseModel(poseDelegate);
    poseInferenceErrors = 0;
    lastPoseSeenAt = 0;
    lastVideoTime = -1;
    $("poseStatus").textContent = "AI READY · LOOKING FOR FULL BODY";
  } catch (err) {
    console.error("Pose model recovery failed", reason, err);
    $("poseStatus").textContent = "AI RESTART FAILED · TAP STOP AND RETRY";
  } finally {
    poseRecoveryInProgress = false;
  }
}
async function startCamera() {
  poseLocked=false; lockedPoseCenter=null; latestPoseSet=[]; poseLockLost=false;
  poseLocked=false; lockedPoseCenter=null; latestPoseSet=[]; poseLockLost=false;
  if (!window.isSecureContext) { showToast("Camera requires HTTPS or localhost."); return; }
  try {
    $("startCamera").disabled = true; $("startCamera").textContent = "Opening camera…";
    await openPreferredCamera();
    video.muted = true; video.autoplay = true; video.playsInline = true;
    video.setAttribute("playsinline", ""); video.setAttribute("autoplay", ""); video.setAttribute("muted", "");
    video.srcObject = cameraStream;
    await new Promise((resolve) => { if (video.readyState >= 2) resolve(); else video.onloadedmetadata = () => resolve(); });
    await video.play();
    canvas.width = video.videoWidth || 1080; canvas.height = video.videoHeight || 1920;
    $("cameraPlaceholder").style.display="none"; $("cameraStatus").textContent="CAMERA LIVE · LOADING AI"; $("cameraStatus").className="status live";
    $("poseStatus").textContent="LIVE PREVIEW · LOADING AI"; $("startCamera").textContent="Loading AI model…"; $("stopCamera").disabled=false;
    showToast("Camera preview is live. AI is loading on this phone.");
    if (!landmarker) await loadModel();
    running = true; lastVideoTime=-1; fpsStarted=performance.now(); frameCounter=0; lastPoseSeenAt=0; lastPoseRecoveryAt=0; poseInferenceErrors=0; lastPoseInferenceAt=0;
    $("cameraStatus").textContent="CAMERA LIVE"; $("poseStatus").textContent="LOOKING FOR FULL BODY"; $("startCamera").textContent="Camera running";
    updateUI(); loop();
  } catch (err) {
    console.error(err);
    if (!cameraStream) { $("startCamera").disabled=false; $("startCamera").textContent="Enable camera & load AI"; }
    else { $("startCamera").disabled=false; $("startCamera").textContent="Retry AI loading"; $("cameraStatus").textContent="CAMERA LIVE · AI ERROR"; $("poseStatus").textContent="PREVIEW ONLY · RETRY AI"; }
    showToast(err.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access in Safari settings." : `Camera / AI error: ${err.message}`);
  }
}
function stopCamera() {
  poseLocked=false; lockedPoseCenter=null; latestPoseSet=[]; poseLockLost=false;
  running=false; poseRecoveryInProgress=false; if (rafId) cancelAnimationFrame(rafId); rafId=null;
  if (cameraStream) cameraStream.getTracks().forEach(t=>t.stop()); cameraStream=null; video.srcObject=null;
  ctx.clearRect(0,0,canvas.width,canvas.height); $("cameraPlaceholder").style.display="flex";
  $("cameraStatus").textContent="CAMERA OFF"; $("cameraStatus").className="status neutral";
  $("poseStatus").textContent="WAITING FOR CAMERA"; $("startCamera").disabled=false; $("startCamera").textContent="Enable camera & load AI"; $("stopCamera").disabled=true;
  $("visibilityState").textContent="—"; $("detectionState").textContent="Not started";
}
function loop() {
  if (!running) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    if (!["rest", "starting", "complete", "selecting"].includes(phase)) {
      // Throttle inference to a steady ~15 FPS on mobile Safari to reduce thermal/GPU stalls.
        if (!poseRecoveryInProgress && now - lastPoseInferenceAt >= 66) {
          lastPoseInferenceAt = now;
          try {
            const result = landmarker.detectForVideo(video, now);
            poseInferenceErrors = 0;
            const poses = result.landmarks || [];
            latestPoseSet = poses;
            let lm = null;
            let activeIndex = -1;
            if (poses.length) {
              lastPoseSeenAt = now;
              if (poseLocked && lockedPoseCenter) {
                let nearest=-1, nearestDistance=Infinity;
                poses.forEach((candidate,index)=>{
                  const center=poseCenter(candidate); if(!center)return;
                  const distance=poseDistance(center,lockedPoseCenter);
                  if(distance<nearestDistance){nearestDistance=distance;nearest=index;}
                });
                // Do not auto-switch to a passer-by when the locked person is lost.
                if(nearest>=0&&nearestDistance<.20){
                  activeIndex=nearest; lm=poses[nearest];
                  lockedPoseCenter=poseCenter(lm); poseLockLost=false;
                } else { poseLockLost=true; }
              }
              drawPoseSet(poses,activeIndex);
              if(!poseLocked){
                poseVisible=false;
                $("poseStatus").textContent="TAP YOUR SKELETON TO LOCK · CYAN = YOU";
                $("visibilityState").textContent=`${poses.length} PERSON${poses.length===1?"":"S"} · SELECT`;
              } else if(poseLockLost||!lm){
                poseVisible=false;
                $("poseStatus").textContent="LOCK LOST · TAP YOUR SKELETON TO RE-LOCK";
                $("visibilityState").textContent="LOCK PAUSED";
              } else {
                const metric=getMetric(lm); poseVisible=!!metric;
                $("visibilityState").textContent=metric?`${Math.round(metric.confidence*100)}%`:"Low";
                $("poseStatus").textContent=metric?"SKELETON LOCKED · MOVE THROUGH FULL RANGE":"LOCKED · BODY PARTIALLY VISIBLE";
                if(selectedExercise==="curl"){
                  const arms=getCurlArmMetrics(lm);
                  if(arms.left||arms.right)lastPoseAt=now;
                  updateCurlArm("left",arms.left,now);updateCurlArm("right",arms.right,now);
                } else if(metric){lastPoseAt=now;lastValidMetricAt=now;updateRepDetection(metric,now);}
                else if(selectedExercise!=="curl"&&lastValidMetricAt&&now-lastValidMetricAt>1500){
                  movementPhase="idle";holdStartedAt=0;currentHoldSeconds=0;repPeakMetric=null;
                }
              }
            } else {
              latestPoseSet=[]; poseVisible=false; ctx.clearRect(0,0,canvas.width,canvas.height);
              $("visibilityState").textContent="Not found";
              $("poseStatus").textContent=poseLocked?"LOCKED PERSON NOT VISIBLE · TRACKING PAUSED":"NO PERSON FOUND · STEP INTO VIEW";
              if(poseLocked)poseLockLost=true;
              movementPhase="idle";holdStartedAt=0;currentHoldSeconds=0;
              curlArmState.left.phase="idle";curlArmState.left.holdStartedAt=0;curlArmState.left.holdCandidateAt=0;
              curlArmState.right.phase="idle";curlArmState.right.holdStartedAt=0;curlArmState.right.holdCandidateAt=0;
              if(lastPoseSeenAt&&now-lastPoseSeenAt>4500)recoverPoseModel("body not reacquired after 4.5 seconds");
            }
          } catch(err) {
            poseInferenceErrors++;
            console.error("Pose inference error",err);
            $("poseStatus").textContent="AI RECONNECTING… KEEP YOUR BODY IN VIEW";
            if (poseInferenceErrors >= 2) recoverPoseModel("repeated inference errors", poseDelegate === "GPU");
          }
        }
    } else if (phase === "rest") {
      $("poseStatus").textContent = "RESTING · POSE DETECTION PAUSED";
    } else if (phase === "complete" || phase === "selecting") {
      $("poseStatus").textContent = "WORKOUT COMPLETE · OPEN PALM TO SELECT";
    }
    frameCounter++;
    if (now-fpsStarted>=1000) { $("fpsStatus").textContent=`${Math.round(frameCounter*1000/(now-fpsStarted))} FPS`; frameCounter=0;fpsStarted=now; }
    if (["rest", "complete", "ready", "moving"].includes(phase)) detectReadyGesture(now);
    tickExitConfirmation(now);
    tickRest(now);
    tickStartCountdown(now);
    const activeHoldStartedAt = getLiveHoldStartedAt();
    const liveHold = activeHoldStartedAt ? ((now-activeHoldStartedAt)/1000) : currentHoldSeconds;
    if ($("holdTimerLabel")) $("holdTimerLabel").textContent = activeHoldStartedAt ? `HOLD ${liveHold.toFixed(1)}s` : `LAST HOLD ${liveHold.toFixed(1)}s`;
    if ($("overlayHold")) $("overlayHold").textContent = activeHoldStartedAt ? `HOLD ${liveHold.toFixed(1)}s` : `${liveHold.toFixed(1)}s`;
    $("overlayTimer").textContent = $("timerDisplay").textContent;
    if ($("overlaySide") && selectedExercise === "curl") $("overlaySide").textContent = `LEFT ${curlArmState.left.reps} · RIGHT ${curlArmState.right.reps}`;
  }
  rafId=requestAnimationFrame(loop);
}

document.querySelectorAll(".exercise-card").forEach(btn=>btn.addEventListener("click",()=>selectExercise(btn.dataset.exercise)));
$("chestVariant").addEventListener("change", e => {
  if (running && !["selecting", "starting"].includes(phase)) { showToast("Choose the chest press variation after Give Me Five."); e.target.value = selectedChestVariant; return; }
  selectedChestVariant = e.target.value;
  repCount = 0; setCount = 0; repDetails = []; aiWorkoutSets = []; holdStartedAt = 0; currentHoldSeconds = 0; repPeakMetric = null; movementPhase = "idle"; squatStandingHipY = null; squatHipDropRatio = 0; lastRepAt = 0;
  applyExerciseSettings();
  if (running) { phase = "starting"; startDeadline = performance.now() + 3000; lastSpokenCountdown = null; readyGestureLatched = true; showToast(`${currentExerciseName()} selected · Starting in 3 seconds`); }
  else phase = "ready";
  updateUI();
});
$("customizeToggle").addEventListener("click",()=>{
  const panel=$("customSettings"); const open=panel.hidden; panel.hidden=!open;
  $("customizeToggle").textContent=open?"Done":"Customize";
  $("customizeToggle").setAttribute("aria-expanded",String(open));
});
function commitCustomSettings() {
  targetReps=Math.max(1,Math.min(50,Number($("targetReps").value)||activePreset().reps));
  targetSets=Math.max(1,Math.min(20,Number($("targetSets").value)||activePreset().sets));
  restDuration=Math.max(0,Math.min(300,Number($("restDuration").value)));
  $("targetReps").value=targetReps; $("targetSets").value=targetSets;
  saveExerciseSettings(); updateUI();
}
["targetReps","targetSets","restDuration"].forEach(id=>$(id).addEventListener("change",commitCustomSettings));
$("resetPreset").addEventListener("click",()=>{
  delete savedSettings[settingsKey()]; localStorage.setItem(SETTINGS_KEY,JSON.stringify(savedSettings));
  applyExerciseSettings(); updateUI(); showToast("Exercise preset restored");
});
$("startCamera").addEventListener("click",()=>{ unlockAudio(); startCamera(); });
$("audioMode").addEventListener("change", e=>{ audioMode=e.target.value; applyAudioMode(); if(audioMode!=="off"){unlockAudio();tone(880,.09);} });
$("cameraLens").addEventListener("change", async e=>{
  selectedCameraId=e.target.value;
  if(running || cameraStream){ showToast("Stop the camera, then restart to change lens."); return; }
});
$("stopCamera").addEventListener("click",stopCamera);
$("curlExitButton").addEventListener("click",handleCurlExitButton);
$("clearHistory").addEventListener("click",()=>{if(confirm("Clear all locally saved workout sets?")){history=[];saveHistory();showToast("Local history cleared");}});
window.addEventListener("beforeunload",()=>{stopCamera();landmarker?.close();handLandmarker?.close();});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(err => console.warn("Service worker unavailable", err)));
}
renderHistory(); applyExerciseSettings(); applyAudioMode(); updateUI();
