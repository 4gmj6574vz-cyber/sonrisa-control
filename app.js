
import {
  FilesetResolver,
  FaceLandmarker
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

// ---------------------------------
// ELEMENTOS DE LA PAGINA
// ---------------------------------

const $ = (id) => document.getElementById(id);

const video = $("video");

let stream = null;
let landmarker = null;
let running = false;
let raf = 0;
let espSocket = null;

let smileSince = null;
let neutralSince = null;
let armed = true;
let cooldownUntil = 0;
let lastVideoTime = -1;

let sequenceRunning = false;
let sequenceCancelled = false;

// ---------------------------------
// CONFIGURACION DEL RECONOCIMIENTO
// ---------------------------------

const THRESHOLD = 0.55;

const HOLD_MS = 2000;

const COOLDOWN_MS = 5000;

const NEUTRAL_MS = 900;

// ---------------------------------
// FUNCIONES GENERALES
// ---------------------------------

const scoreOf = (cats, name) =>
  cats.find(x => x.categoryName === name)?.score ?? 0;

function setState(text, active = false) {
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

  item.innerHTML =
    `<span>${message}</span>
     <small>${now.toLocaleTimeString("es-MX")}</small>`;

  list.prepend(item);

  while (list.children.length > 8) {
    list.lastElementChild.remove();
  }
}

// ---------------------------------
// FUNCION DE COMUNICACION ESP32
// ---------------------------------

function sendESP(command) {

  if (
    espSocket &&
    espSocket.readyState === WebSocket.OPEN
  ) {

    espSocket.send(command);

    console.log("Orden enviada al ESP32:", command);

    return true;
  }

  console.warn("ESP32 no conectado. Orden:", command);

  return false;
}

// ---------------------------------
// CONTROL DE LUCES DE LA PAGINA
// ---------------------------------

function clearLights() {

  ["lamp1", "lamp2", "lamp3"].forEach(id => {

    $(id).classList.remove("active");

  });

  $("lightTag").textContent = "APAGADAS";
}

// ---------------------------------
// ESPERA
// ---------------------------------

function sleep(ms) {

  return new Promise(resolve => setTimeout(resolve, ms));

}

// ---------------------------------
// SECUENCIA DE LAS TRES LUCES
// ---------------------------------

async function sequence() {

  if (sequenceRunning) return;

  sequenceRunning = true;

  sequenceCancelled = false;

  clearLights();

  $("lightTag").textContent = "SECUENCIA";

  $("sequenceText").textContent =
    "Sonrisa validada: ejecutando secuencia.";

  const steps = [

    {
      id: "lamp1",
      command: "RED",
      time: 2000
    },

    {
      id: "lamp2",
      command: "BLUE",
      time: 1000
    },

    {
      id: "lamp3",
      command: "GREEN",
      time: 1000
    }

  ];

  try {

    for (const step of steps) {

      if (sequenceCancelled) break;

      // Apagar luz anterior
      clearLights();

      // Encender luz de la pagina
      $(step.id).classList.add("active");

      $("lightTag").textContent = step.command;

      // Enviar orden al ESP32
      sendESP(step.command);

      // Mantener encendida 500 milisegundos
      await sleep(step.time);

    }

    // Apagar todas las luces
    clearLights();

    sendESP("OFF");

    if (sequenceCancelled) {

      $("lightTag").textContent = "CANCELADA";

      $("sequenceText").textContent =
        "Secuencia cancelada. Todas las luces apagadas.";

      return;
    }

    $("lightTag").textContent = "COMPLETADA";

    $("sequenceText").textContent =
      "Secuencia completada. Esperando una nueva sonrisa.";

    log("Sonrisa valida: luces activadas");

    cooldownUntil = performance.now() + COOLDOWN_MS;

  }

  finally {

    sequenceRunning = false;

  }

}

// ---------------------------------
// CARGAR MODELO MEDIAPIPE
// ---------------------------------

async function loadModel() {

  $("cameraMessage").textContent =
    "Cargando modelo de reconocimiento facial...";

  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );

  landmarker = await FaceLandmarker.createFromOptions(
    vision,
    {

      baseOptions: {

        modelAssetPath:
          "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",

        delegate: "GPU"

      },

      runningMode: "VIDEO",

      numFaces: 1,

      outputFaceBlendshapes: true,

      minFaceDetectionConfidence: 0.55,

      minFacePresenceConfidence: 0.55,

      minTrackingConfidence: 0.55

    }
  );

  $("aiTag").textContent = "MODELO LISTO";

}

// ---------------------------------
// ACTUALIZAR CAMARAS
// ---------------------------------

async function refreshCameras() {

  const devices =
    await navigator.mediaDevices.enumerateDevices();

  const cams = devices.filter(
    d => d.kind === "videoinput"
  );

  const select = $("cameraSelect");

  const current = select.value;

  select.innerHTML =
    '<option value="">Cámara predeterminada</option>';

  cams.forEach((cam, i) => {

    const opt = document.createElement("option");

    opt.value = cam.deviceId;

    opt.textContent =
      cam.label || `Cámara ${i + 1}`;

    select.append(opt);

  });

  if (current && cams.some(c => c.deviceId === current)) {

    select.value = current;

  }

}

// ---------------------------------
// INICIAR CAMARA
// ---------------------------------

async function startCamera() {

  try {

    if (!navigator.mediaDevices?.getUserMedia) {

      throw new Error(
        "El navegador no permite acceder a la cámara. Abre la página mediante HTTPS."
      );

    }

    $("startBtn").disabled = true;

    if (!landmarker) {

      await loadModel();

    }

    const deviceId = $("cameraSelect").value;

    stream = await navigator.mediaDevices.getUserMedia({

      audio: false,

      video: deviceId
        ? {
            deviceId: { exact: deviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }
        : {
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }

    });

    video.srcObject = stream;

    await video.play();

    await refreshCameras();

    running = true;

    video.style.display = "block";

    $("placeholder").style.display = "none";

    $("stopBtn").disabled = false;

    $("cameraTag").textContent = "CÁMARA ACTIVA";

    $("cameraTag").classList.add("tag-blue");

    video.parentElement.classList.add("live");

    $("cameraMessage").textContent =
      "Cámara activa. Coloca tu rostro frente a la cámara.";

    setState("MONITOREANDO", true);

    log("Cámara iniciada");

    loop();

  } catch (err) {

    $("cameraMessage").textContent =
      err.message || "No se pudo iniciar la cámara.";

    $("cameraTag").textContent = "ERROR DE CÁMARA";

    setState("REVISAR CÁMARA");

    $("startBtn").disabled = false;

  }

}

// ---------------------------------
// DETENER CAMARA
// ---------------------------------

function stopCamera() {

  running = false;

  sequenceCancelled = true;

  cancelAnimationFrame(raf);

  sendESP("OFF");

  if (stream) {

    stream.getTracks().forEach(t => t.stop());

  }

  stream = null;

  video.srcObject = null;

  video.style.display = "none";

  $("placeholder").style.display = "flex";

  $("cameraTag").textContent = "SIN CONECTAR";

  $("aiTag").textContent =
    landmarker ? "MODELO LISTO" : "MODELO INACTIVO";

  video.parentElement.classList.remove("live");

  $("faceStatus").classList.remove("found");

  $("faceStatus").innerHTML =
    "<span></span> ESPERANDO ROSTRO";

  $("faceValue").textContent = "No detectado";

  $("expressionValue").textContent = "Sin lectura";

  $("smilePercent").textContent = "0%";

  $("meterFill").style.width = "0%";

  $("faceLed").classList.remove("on");

  $("smileLed").classList.remove("on");

  $("timerValue").textContent = "0.0 s / 1.5 s";

  clearLights();

  setState("EN ESPERA");

  $("sequenceText").textContent =
    "La secuencia está esperando una sonrisa válida.";

  $("startBtn").disabled = false;

  $("stopBtn").disabled = true;

  smileSince = null;

  neutralSince = null;

  armed = true;

  $("cameraMessage").textContent =
    "Cámara detenida. El video no se guarda.";

}

// ---------------------------------
// DETECCION DE ROSTRO
// ---------------------------------

function loop() {

  if (!running || !landmarker) return;

  if (
    video.readyState >= 2 &&
    video.currentTime !== lastVideoTime
  ) {

    lastVideoTime = video.currentTime;

    try {

      const result = landmarker.detectForVideo(
        video,
        performance.now()
      );

      const cats =
        result.faceBlendshapes?.[0]?.categories;

      if (!cats) {

        noFace();

        raf = requestAnimationFrame(loop);

        return;

      }

      const smileLeft =
        scoreOf(cats, "mouthSmileLeft");

      const smileRight =
        scoreOf(cats, "mouthSmileRight");

      const avgSmile =
        (smileLeft + smileRight) / 2;

      updateFace(avgSmile);

    } catch (e) {

      console.error(e);

    }

  }

  raf = requestAnimationFrame(loop);

}

// ---------------------------------
// CUANDO NO HAY ROSTRO
// ---------------------------------

function noFace() {

  smileSince = null;

  neutralSince = null;

  $("faceValue").textContent = "No detectado";

  $("expressionValue").textContent = "Sin rostro";

  $("faceStatus").classList.remove("found");

  $("faceStatus").innerHTML =
    "<span></span> ESPERANDO ROSTRO";

  $("faceLed").classList.remove("on");

  $("smileLed").classList.remove("on");

  $("smilePercent").textContent = "0%";

  $("meterFill").style.width = "0%";

  $("timerValue").textContent = "0.0 s / 1.5 s";

}

// ---------------------------------
// ACTUALIZAR RECONOCIMIENTO
// ---------------------------------

function updateFace(score) {

  const now = performance.now();

  const pct = Math.round(score * 100);

  $("faceValue").textContent = "Detectado";

  $("faceLed").classList.add("on");

  $("faceStatus").classList.add("found");

  $("faceStatus").innerHTML =
    "<span></span> ROSTRO DETECTADO";

  $("smilePercent").textContent = `${pct}%`;

  $("meterFill").style.width =
    `${Math.min(100, pct)}%`;

  const smiling = score >= THRESHOLD;

  $("expressionValue").textContent =
    smiling ? "Sonrisa detectada" : "Expresión neutral";

  $("smileLed").classList.toggle("on", smiling);

  if (smiling) {

    neutralSince = null;

    if (smileSince === null) {

      smileSince = now;

    }

    const elapsed = now - smileSince;

    $("timerValue").textContent =
      `${Math.min(1.5, elapsed / 1000).toFixed(1)} s / 1.5 s`;

    if (
      armed &&
      !sequenceRunning &&
      elapsed >= HOLD_MS &&
      now >= cooldownUntil
    ) {

      armed = false;

      smileSince = null;

      sequence();

      setState("ACTIVACIÓN", true);

    }

    if (!armed && now < cooldownUntil) {

      $("sequenceText").textContent =
        "Pausa de seguridad activa.";

    }

  } else {

    smileSince = null;

    $("timerValue").textContent = "0.0 s / 1.5 s";

    if (!armed) {

      if (neutralSince === null) {

        neutralSince = now;

      }

      if (
        now - neutralSince >= NEUTRAL_MS &&
        now >= cooldownUntil &&
        !sequenceRunning
      ) {

        armed = true;

        $("sequenceText").textContent =
          "Sistema rearmado. Ya puede reconocer otra sonrisa.";

        setState("MONITOREANDO", true);

      }

    }

  }

}

// ---------------------------------
// CONEXION ESP32
// ---------------------------------

function connectESP() {

  const url = $("espUrl").value.trim();

  try {

    if (!url) {

      $("espMessage").textContent =
        "Escribe la dirección WebSocket del ESP32.";

      return;

    }

    if (espSocket) {

      espSocket.close();

    }

    $("espMessage").textContent =
      "Intentando conectar...";

    espSocket = new WebSocket(url);

    espSocket.onopen = () => {

      $("espTag").textContent = "CONECTADO";

      $("espTag").classList.add("tag-blue");

      $("espMessage").textContent =
        "Conexión establecida. ESP32 listo.";

      log("ESP32 conectado");

    };

    espSocket.onclose = () => {

      $("espTag").textContent = "DESCONECTADO";

      $("espTag").classList.remove("tag-blue");

      $("espMessage").textContent =
        "Conexión cerrada. Revisa Wi-Fi y servidor.";

      clearLights();

    };

    espSocket.onerror = () => {

      $("espMessage").textContent =
        "Error de conexión. Revisa la dirección y la red.";

    };

    espSocket.onmessage = (ev) => {

      if (ev.data === "READY") {

        $("espMessage").textContent =
          "ESP32 listo para recibir órdenes.";

      }

    };

  } catch (e) {

    $("espMessage").textContent =
      "Dirección WebSocket inválida.";

  }

}

// ---------------------------------
// BOTONES Y EVENTOS
// ---------------------------------

$("startBtn").addEventListener(
  "click",
  startCamera
);

$("stopBtn").addEventListener(
  "click",
  stopCamera
);

$("cameraSelect").addEventListener(
  "change",
  async () => {

    if (running) {

      stopCamera();

      await startCamera();

    }

  }
);

$("clearLog").addEventListener(
  "click",
  () => {

    $("logList").innerHTML =
      '<div class="empty-log">Aún no hay activaciones registradas.</div>';

  }
);

$("espConnect").addEventListener(
  "click",
  connectESP
);

// ---------------------------------
// RELOJ
// ---------------------------------

$("stopBtn").disabled = true;

setInterval(() => {

  $("clock").textContent =
    new Date().toLocaleTimeString("es-MX");

}, 1000);

// ---------------------------------
// INICIAR LISTA DE CAMARAS
// ---------------------------------

if (navigator.mediaDevices?.enumerateDevices) {

  refreshCameras().catch(() => {});

}
