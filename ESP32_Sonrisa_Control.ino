/*
 SONRISA CONTROL — ESP32 (Arduino IDE)
 Librería requerida: WebSocketsServer (Links2004)
 Conecta las tres luces/LED de demostración a GPIO 25, 26, 27
 a través de resistencias si son LEDs de baja tensión.
 Para lámparas de potencia, usar módulos de relé/driver adecuados,
 aislamiento y montaje seguro; no conectarlas directamente al ESP32.
*/
#include <WiFi.h>
#include <WebSocketsServer.h>

const char* ssid = "SonrisaControl";
const char* password = "sonrisa123"; // cambiar por una clave propia

const int LUZ1 = 25;
const int LUZ2 = 26;
const int LUZ3 = 27;

WebSocketsServer ws(81);
bool sequenceRunning = false;

void allOff() {
  digitalWrite(LUZ1, LOW);
  digitalWrite(LUZ2, LOW);
  digitalWrite(LUZ3, LOW);
}

void runSequence() {
  if (sequenceRunning) return;
  sequenceRunning = true;
  allOff();
  digitalWrite(LUZ1, HIGH); delay(650); digitalWrite(LUZ1, LOW);
  digitalWrite(LUZ2, HIGH); delay(650); digitalWrite(LUZ2, LOW);
  digitalWrite(LUZ3, HIGH); delay(650); digitalWrite(LUZ3, LOW);
  allOff();
  sequenceRunning = false;
}

void onWsEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
  if (type == WStype_CONNECTED) ws.sendTXT(num, "READY");
  if (type == WStype_TEXT) {
    String msg = String((char*)payload);
    if (msg == "START") runSequence();
    if (msg == "STOP") allOff();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LUZ1, OUTPUT); pinMode(LUZ2, OUTPUT); pinMode(LUZ3, OUTPUT);
  allOff();
  WiFi.mode(WIFI_AP);
  WiFi.softAP(ssid, password);
  Serial.print("Wi-Fi creado. IP: ");
  Serial.println(WiFi.softAPIP()); // normalmente 192.168.4.1
  ws.begin();
  ws.onEvent(onWsEvent);
}

void loop() {
  ws.loop();
}
