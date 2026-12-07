
/*
  SONRISA CONTROL
  Sistema de reconocimiento de sonrisa
  ESP32 + 3 LED + WebSocket

  Librerias:
  - WiFi.h
  - WebSocketsServer.h (Links2004)

  Conexiones:
  LED ROJO  -> GPIO 25
  LED AZUL  -> GPIO 26
  LED VERDE -> GPIO 27

  Cada LED debe tener su resistencia.
*/

// -------------------------------
// LIBRERIAS
// -------------------------------

#include <WiFi.h>
#include <WebSocketsServer.h>

// -------------------------------
// CONFIGURACION WIFI
// -------------------------------

// Escribe los datos de tu red Wi-Fi.
const char* ssid = "NOMBRE_DE_TU_WIFI";
const char* password = "CONTRASENA_DE_TU_WIFI";

// -------------------------------
// PINES DE LOS LED
// -------------------------------

const int LUZ_ROJA = 25;
const int LUZ_AZUL = 26;
const int LUZ_VERDE = 27;

// -------------------------------
// SERVIDOR WEBSOCKET
// -------------------------------

WebSocketsServer ws(81);

// -------------------------------
// FUNCION: APAGAR TODAS LAS LUCES
// -------------------------------

void apagarTodo() {
  digitalWrite(LUZ_ROJA, LOW);
  digitalWrite(LUZ_AZUL, LOW);
  digitalWrite(LUZ_VERDE, LOW);
}

// -------------------------------
// FUNCION: ENCENDER ROJO
// -------------------------------

void encenderRojo() {
  apagarTodo();
  digitalWrite(LUZ_ROJA, HIGH);

  Serial.println("LED ROJO ENCENDIDO");
}

// -------------------------------
// FUNCION: ENCENDER AZUL
// -------------------------------

void encenderAzul() {
  apagarTodo();
  digitalWrite(LUZ_AZUL, HIGH);

  Serial.println("LED AZUL ENCENDIDO");
}

// -------------------------------
// FUNCION: ENCENDER VERDE
// -------------------------------

void encenderVerde() {
  apagarTodo();
  digitalWrite(LUZ_VERDE, HIGH);

  Serial.println("LED VERDE ENCENDIDO");
}

// -------------------------------
// EVENTOS WEBSOCKET
// -------------------------------

void onWsEvent(
  uint8_t num,
  WStype_t type,
  uint8_t* payload,
  size_t length
) {

  // Cuando la pagina se conecta
  if (type == WStype_CONNECTED) {

    ws.sendTXT(num, "READY");

    Serial.println("Pagina web conectada");
  }

  // Cuando la pagina se desconecta
  if (type == WStype_DISCONNECTED) {

    apagarTodo();

    Serial.println("Pagina web desconectada");
  }

  // Cuando recibe una orden
  if (type == WStype_TEXT) {

    String mensaje = "";

    for (size_t i = 0; i < length; i++) {
      mensaje += (char)payload[i];
    }

    Serial.print("Orden recibida: ");
    Serial.println(mensaje);

    if (mensaje == "RED") {

      encenderRojo();

    }

    else if (mensaje == "BLUE") {

      encenderAzul();

    }

    else if (mensaje == "GREEN") {

      encenderVerde();

    }

    else if (mensaje == "OFF" || mensaje == "STOP") {

      apagarTodo();

      Serial.println("TODOS LOS LED APAGADOS");

    }
  }
}

// -------------------------------
// CONFIGURACION INICIAL
// -------------------------------

void setup() {

  Serial.begin(115200);

  // Configurar salidas
  pinMode(LUZ_ROJA, OUTPUT);
  pinMode(LUZ_AZUL, OUTPUT);
  pinMode(LUZ_VERDE, OUTPUT);

  // Iniciar con todas las luces apagadas
  apagarTodo();

  // Conectar a Wi-Fi
  WiFi.mode(WIFI_STA);

  WiFi.begin(ssid, password);

  Serial.println();
  Serial.println("SONRISA CONTROL");
  Serial.println("Conectando a Wi-Fi...");

  // Esperar conexion
  while (WiFi.status() != WL_CONNECTED) {

    delay(500);

    Serial.print(".");
  }

  Serial.println();
  Serial.println("WIFI CONECTADO");

  Serial.print("Direccion IP del ESP32: ");
  Serial.println(WiFi.localIP());

  // Iniciar servidor WebSocket
  ws.begin();

  ws.onEvent(onWsEvent);

  Serial.println("Servidor WebSocket iniciado");
  Serial.println("Puerto: 81");
  Serial.println("ESP32 LISTO");
}

// -------------------------------
// BUCLE PRINCIPAL
// -------------------------------

void loop() {

  ws.loop();

  // Seguridad: apagar luces si se pierde el Wi-Fi
  if (WiFi.status() != WL_CONNECTED) {
    apagarTodo();
  }
}
