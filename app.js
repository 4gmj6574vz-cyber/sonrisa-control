import { FilesetResolver, FaceLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const $ = (id) => document.getElementById(id);
const video = $("video");
let stream = null, landmarker = null, running = false, raf = 0, espSocket = null;
let smileSince = null, neutralSince = null, armed = true, cooldownUntil = 0, lastVideoTime = -1;
const THRESHOLD = 0.55, HOLD_MS = 1500, COOLDOWN_MS = 5000, NEUTRAL_MS = 900;
const scoreOf = (cats, name) => cats.find(x => x.categoryName === name)?.score ?? 0;

function setState(text, active=false) {
  $("systemState").textContent = text;
  $("stateDot").classList.toggle("active", active);
}
function log(message) {
  const list = $("logList");
  const empty = list.querySelector(".empty-log");
  if (empty) empty.remove();
  const item = document.createElement("div");
  item.className = "log-entry";
  const now = new Date();
  item.innerHTML = `<span>${message}</span><small>${now.toLocaleTimeString("es-MX")}</small>`;
  list.prepend(item);
  while (list.children.length > 8) list.lastElementChild.remove();
}
function clearLights() {
  ["lamp1","lamp2","lamp3"].forEach(id => $(id).classList.remove("active"));
  $("lightTag").textContent = "APAGADAS";
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
async function sequence() {
  if (espSocket && espSocket.readyState === WebSocket.OPEN) espSocket.send("START");
  clearLights();
  $("lightTag").textContent = "SECUENCIA";
  $("sequenceText").textContent = "Sonrisa validada: ejecutando secuencia de demostración.";
  const lamps = ["lamp1","lamp2","lamp3"];
  for (const id of lamps) {
    $(id).classList.add("active");
    await sleep(650);
    $(id).classList.remove("active");
  }
  $("lightTag").textContent = "COMPLETADA";
  $("sequenceText").textContent = "Secuencia completada. Esperando que el rostro vuelva a neutral.";
  log("Sonrisa válida · luces activadas");
  cooldownUntil = performance.now() + COOLDOWN_MS;
}
async function loadModel() {
  $("cameraMessage").textContent = "Cargando modelo de reconocimiento facial…";
  const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
  landmarker = await FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true,
    minFaceDetectionConfidence: 0.55, minFacePresenceConfidence: 0.55, minTrackingConfidence: 0.55
  });
  $("aiTag").textContent = "MODELO LISTO";
}
async function refreshCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const cams = devices.filter(d => d.kind === "videoinput");
  const select = $("cameraSelect"), current = select.value;
  select.innerHTML = '<option value="">Cámara predeterminada</option>';
  cams.forEach((cam,i) => {
    const opt = document.createElement("option");
    opt.value = cam.deviceId; opt.textContent = cam.label || `Cámara ${i+1}`;
    select.append(opt);
  });
  if (current && cams.some(c => c.deviceId === current)) select.value = current;
}
async function startCamera() {
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("El navegador no permite acceder a la cámara. Abre la página mediante HTTPS o localhost.");
    $("startBtn").disabled = true;
    if (!landmarker) await loadModel();
    const deviceId = $("cameraSelect").value;
    stream = await navigator.mediaDevices.getUserMedia({audio:false, video: deviceId ? {deviceId:{exact:deviceId},width:{ideal:1280},height:{ideal:720}} : {width:{ideal:1280},height:{ideal:720}}});
    video.srcObject = stream;
    await video.play();
    await refreshCameras();
    running = true;
    video.style.display = "block";
    $("placeholder").style.display = "none";
    $("stopBtn").disabled = false;
    $("cameraTag").textContent = "CÁMARA ACTIVA";
    $("cameraTag").classList.add("tag-blue");
    $("video").parentElement.classList.add("live");
    $("cameraMessage").textContent = "Cámara activa. Coloca tu rostro frente a la cámara.";
    setState("MONITOREANDO", true);
    log("Cámara iniciada");
    loop();
  } catch (err) {
    $("cameraMessage").textContent = err.message || "No se pudo iniciar la cámara. Revisa los permisos.";
    $("cameraTag").textContent = "ERROR DE CÁMARA";
    setState("REVISAR CÁMARA");
    $("startBtn").disabled = false;
  }
}
function stopCamera() {
  running = false; cancelAnimationFrame(raf);
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null; video.style.display = "none";
  $("placeholder").style.display = "flex";
  $("cameraTag").textContent = "SIN CONECTAR";
  $("aiTag").textContent = landmarker ? "MODELO LISTO" : "MODELO INACTIVO";
  $("video").parentElement.classList.remove("live");
  $("faceStatus").classList.remove("found");
  $("faceStatus").innerHTML = "<span></span> ESPERANDO ROSTRO";
  $("faceValue").textContent = "No detectado";
  $("expressionValue").textContent = "Sin lectura";
  $("smilePercent").textContent = "0%"; $("meterFill").style.width = "0%";
  $("faceLed").classList.remove("on"); $("smileLed").classList.remove("on");
  $("timerValue").textContent = "0.0 s / 1.5 s";
  clearLights(); setState("EN ESPERA");
  $("sequenceText").textContent = "La secuencia está esperando una sonrisa válida.";
  $("startBtn").disabled = false;
  $("cameraMessage").textContent = "Cámara detenida. El video no se guarda.";
}
function loop() {
  if (!running || !landmarker) return;
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    try {
      const result = landmarker.detectForVideo(video, performance.now());
      const cats = result.faceBlendshapes?.[0]?.categories;
      if (!cats) {
        noFace(); raf = requestAnimationFrame(loop); return;
      }
      const smile = Math.max(scoreOf(cats,"mouthSmileLeft"), scoreOf(cats,"mouthSmileRight"));
      const avgSmile = (scoreOf(cats,"mouthSmileLeft") + scoreOf(cats,"mouthSmileRight")) / 2;
      updateFace(Math.max(smile, avgSmile));
    } catch (e) { console.error(e); }
  }
  raf = requestAnimationFrame(loop);
}
function noFace() {
  smileSince = null; neutralSince = null;
  $("faceValue").textContent = "No detectado";
  $("expressionValue").textContent = "Sin rostro";
  $("faceStatus").classList.remove("found");
  $("faceStatus").innerHTML = "<span></span> ESPERANDO ROSTRO";
  $("faceLed").classList.remove("on"); $("smileLed").classList.remove("on");
  $("smilePercent").textContent = "0%"; $("meterFill").style.width = "0%";
  $("timerValue").textContent = "0.0 s / 1.5 s";
}
function updateFace(score) {
  const now = performance.now(), pct = Math.round(score*100);
  $("faceValue").textContent = "Detectado";
  $("faceLed").classList.add("on");
  $("faceStatus").classList.add("found");
  $("faceStatus").innerHTML = "<span></span> ROSTRO DETECTADO";
  $("smilePercent").textContent = `${pct}%`;
  $("meterFill").style.width = `${Math.min(100,pct)}%`;
  const smiling = score >= THRESHOLD;
  $("expressionValue").textContent = smiling ? "Sonrisa detectada" : "Expresión neutral";
  $("smileLed").classList.toggle("on", smiling);
  if (smiling) {
    neutralSince = null;
    if (smileSince === null) smileSince = now;
    const elapsed = now - smileSince;
    $("timerValue").textContent = `${Math.min(1.5,elapsed/1000).toFixed(1)} s / 1.5 s`;
    if (armed && elapsed >= HOLD_MS && now >= cooldownUntil) {
      armed = false; smileSince = null;
      sequence();
      setState("ACTIVACIÓN", true);
    }
    if (!armed && now < cooldownUntil) $("sequenceText").textContent = "Pausa de seguridad activa.";
  } else {
    smileSince = null;
    $("timerValue").textContent = "0.0 s / 1.5 s";
    if (!armed) {
      if (neutralSince === null) neutralSince = now;
      if (now - neutralSince >= NEUTRAL_MS && now >= cooldownUntil) {
        armed = true;
        $("sequenceText").textContent = "Sistema rearmado. Ya puede reconocer otra sonrisa.";
        setState("MONITOREANDO", true);
      }
    }
  }
}
$("startBtn").addEventListener("click", startCamera);
$("stopBtn").addEventListener("click", stopCamera);
$("cameraSelect").addEventListener("change", async () => {
  if (running) { stopCamera(); await startCamera(); }
});
$("clearLog").addEventListener("click", () => $("logList").innerHTML = '<div class="empty-log">Aún no hay activaciones registradas.</div>');
$("stopBtn").disabled = false;
$("stopBtn").addEventListener("click", () => $("stopBtn").disabled = true);
setInterval(() => $("clock").textContent = new Date().toLocaleTimeString("es-MX"), 1000);
if (navigator.mediaDevices?.enumerateDevices) refreshCameras().catch(()=>{});

function connectESP() {
  const url = $("espUrl").value.trim();
  try {
    if (espSocket) { try { espSocket.close(); } catch {} }
    espSocket = new WebSocket(url);
    $("espMessage").textContent = "Intentando conectar…";
    espSocket.onopen = () => {
      $("espTag").textContent = "CONECTADO";
      $("espTag").classList.add("tag-blue");
      $("espMessage").textContent = "Conexión establecida. Una sonrisa validada enviará START.";
      log("ESP32 conectado");
    };
    espSocket.onclose = () => {
      $("espTag").textContent = "DESCONECTADO";
      $("espMessage").textContent = "Conexión cerrada. Las luces visuales siguen disponibles.";
    };
    espSocket.onerror = () => $("espMessage").textContent = "No se pudo conectar. Revisa la dirección, red y servidor WebSocket.";
    espSocket.onmessage = (ev) => {
      if (ev.data === "READY") $("espMessage").textContent = "ESP32 listo para recibir activaciones.";
    };
  } catch(e) {
    $("espMessage").textContent = "Dirección WebSocket inválida.";
  }
}
$("espConnect").addEventListener("click", connectESP);
