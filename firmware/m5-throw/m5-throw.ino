// caretman body+ : M5(StickC / StickC Plus / StickC Plus2 など)を握って振ると、加速度を BLE で送る。
// 検出の判定はブラウザ側(src/body/imuDetector.ts)でする。このスケッチは「測って送る」だけ。
//
// 通信の約束(src/body/bleImu.ts と揃えること):
//   サービス SERVICE_UUID の特性 CHAR_UUID に、20msごと(50Hz)に10バイトを notify する(リトルエンディアン)
//     uint16 t      時刻(ms の下位16bit)
//     uint16 peak   その20msの「動的加速度」の最大値(mG)。動的加速度 = | |a| - 1G |(重力を引いた大きさ)
//     int16  ax,ay,az  その20msの平均加速度(mG)
//
// 必要なもの: ボードパッケージ「M5Stack」、ライブラリ「M5Unified」(M5GFXも一緒に入る)。BLEはESP32に標準で入っている。

#include <M5Unified.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define DEVICE_NAME "caretman-throw"
#define SERVICE_UUID "7f3c0001-5b9a-4e6e-9a0a-1c2d3e4f5a6b"
#define CHAR_UUID "7f3c0002-5b9a-4e6e-9a0a-1c2d3e4f5a6b"

static const uint32_t SEND_INTERVAL_MS = 20;

BLECharacteristic* chr = nullptr;
volatile bool connected = false;

class ServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer*) override { connected = true; }
  void onDisconnect(BLEServer*) override {
    connected = false;
    BLEDevice::startAdvertising();  // 切れたら、また見つけてもらえるようにする
  }
};

static void showStatus(const char* line1, uint16_t color) {
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setTextColor(color, TFT_BLACK);
  M5.Display.setTextSize(2);
  M5.Display.setCursor(4, 8);
  M5.Display.println(DEVICE_NAME);
  M5.Display.setTextSize(1);
  M5.Display.setCursor(4, 50);
  M5.Display.println(line1);
}

void setup() {
  auto cfg = M5.config();
  M5.begin(cfg);
  M5.Display.setRotation(0);
  if (!M5.Imu.isEnabled()) {
    showStatus("IMU not found", TFT_RED);
    while (true) delay(1000);
  }

  BLEDevice::init(DEVICE_NAME);
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new ServerCb());
  BLEService* service = server->createService(SERVICE_UUID);
  chr = service->createCharacteristic(CHAR_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  chr->addDescriptor(new BLE2902());
  service->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  showStatus("waiting for browser...", TFT_YELLOW);
}

void loop() {
  static uint32_t windowStart = 0;
  static float sumX = 0, sumY = 0, sumZ = 0, peak = 0;
  static int count = 0;
  static bool lastConnected = false;

  M5.update();  // ここでIMUも読まれる

  float ax, ay, az;
  if (M5.Imu.getAccel(&ax, &ay, &az)) {
    float mag = sqrtf(ax * ax + ay * ay + az * az);  // 単位はG。静止していれば約1
    float dyn = fabsf(mag - 1.0f);
    if (dyn > peak) peak = dyn;
    sumX += ax;
    sumY += ay;
    sumZ += az;
    count++;
  }

  uint32_t now = millis();
  if (now - windowStart >= SEND_INTERVAL_MS) {
    if (connected && count > 0) {
      uint8_t buf[10];
      auto put16 = [&](int i, uint16_t v) { buf[i] = v & 0xff; buf[i + 1] = v >> 8; };
      auto toMg = [](float g) { return (int16_t)constrain((int)lroundf(g * 1000.0f), -32768, 32767); };
      put16(0, (uint16_t)(now & 0xffff));
      put16(2, (uint16_t)constrain((int)lroundf(peak * 1000.0f), 0, 65535));
      put16(4, (uint16_t)toMg(sumX / count));
      put16(6, (uint16_t)toMg(sumY / count));
      put16(8, (uint16_t)toMg(sumZ / count));
      chr->setValue(buf, sizeof(buf));
      chr->notify();
    }
    windowStart = now;
    sumX = sumY = sumZ = peak = 0;
    count = 0;
  }

  if (connected != lastConnected) {
    lastConnected = connected;
    if (connected) showStatus("connected", TFT_GREEN);
    else showStatus("waiting for browser...", TFT_YELLOW);
  }
  delay(2);  // IMUはおよそ数百Hzで読める。ここを重くしない
}
