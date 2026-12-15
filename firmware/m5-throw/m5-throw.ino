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

// 切り分け用: 0にすると BLE を丸ごと外して、画面に加速度(G)だけを出す(コンパイルが通るかの確認や、振ったときの値を見るのにも使える)
#define ENABLE_BLE 1

#include <M5Unified.h>
#include <math.h>
#if ENABLE_BLE
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#endif

#define DEVICE_NAME "caretman-throw"
#define SERVICE_UUID "7f3c0001-5b9a-4e6e-9a0a-1c2d3e4f5a6b"
#define CHAR_UUID "7f3c0002-5b9a-4e6e-9a0a-1c2d3e4f5a6b"

static const uint32_t SEND_INTERVAL_MS = 20;

#if ENABLE_BLE
BLECharacteristic* chr = nullptr;
volatile bool connected = false;

class ServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer*) override { connected = true; }
  void onDisconnect(BLEServer*) override {
    connected = false;
    BLEDevice::startAdvertising();  // 切れたら、また見つけてもらえるようにする
  }
};
#endif

// G → mG(符号つき / 符号なし)。範囲に収めて四捨五入する。(凝った書き方を避けて、素朴な四則演算にしてある)
static int16_t toMgSigned(float g) {
  float v = g * 1000.0f;
  if (v > 32767.0f) v = 32767.0f;
  if (v < -32768.0f) v = -32768.0f;
  return (int16_t)(v >= 0 ? v + 0.5f : v - 0.5f);
}
static uint16_t toMgUnsigned(float g) {
  float v = g * 1000.0f;
  if (v < 0.0f) v = 0.0f;
  if (v > 65535.0f) v = 65535.0f;
  return (uint16_t)(v + 0.5f);
}
static void put16(uint8_t* buf, int i, uint16_t v) {
  buf[i] = (uint8_t)(v & 0xff);
  buf[i + 1] = (uint8_t)(v >> 8);
}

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

#if ENABLE_BLE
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
#else
  showStatus("BLE off (IMU test)", TFT_CYAN);
#endif
}

void loop() {
  static uint32_t windowStart = 0;
  static float sumX = 0, sumY = 0, sumZ = 0, peak = 0;
  static int count = 0;
#if ENABLE_BLE
  static bool lastConnected = false;
#else
  static uint32_t lastDraw = 0;
  static float maxSince = 0;
#endif

  M5.update();  // ここでIMUも読まれる

  float ax, ay, az;
  if (M5.Imu.getAccel(&ax, &ay, &az)) {
    float mag = sqrtf(ax * ax + ay * ay + az * az);  // 単位はG。静止していれば約1
    float dyn = mag - 1.0f;
    if (dyn < 0.0f) dyn = -dyn;
    if (dyn > peak) peak = dyn;
    sumX += ax;
    sumY += ay;
    sumZ += az;
    count++;
  }

  uint32_t now = millis();
  if (now - windowStart >= SEND_INTERVAL_MS) {
#if ENABLE_BLE
    if (connected && count > 0) {
      uint8_t buf[10];
      put16(buf, 0, (uint16_t)(now & 0xffff));
      put16(buf, 2, toMgUnsigned(peak));
      put16(buf, 4, (uint16_t)toMgSigned(sumX / count));
      put16(buf, 6, (uint16_t)toMgSigned(sumY / count));
      put16(buf, 8, (uint16_t)toMgSigned(sumZ / count));
      chr->setValue(buf, sizeof(buf));
      chr->notify();
    }
#else
    if (peak > maxSince) maxSince = peak;
#endif
    windowStart = now;
    sumX = sumY = sumZ = peak = 0;
    count = 0;
  }

#if ENABLE_BLE
  if (connected != lastConnected) {
    lastConnected = connected;
    if (connected) showStatus("connected", TFT_GREEN);
    else showStatus("waiting for browser...", TFT_YELLOW);
  }
#else
  // BLEなしのテスト: 100msごとに、その間の最大の動的加速度(G)を表示する(振ると大きくなる)
  if (now - lastDraw >= 100) {
    lastDraw = now;
    M5.Display.fillRect(0, 70, M5.Display.width(), 40, TFT_BLACK);
    M5.Display.setTextColor(TFT_WHITE, TFT_BLACK);
    M5.Display.setTextSize(2);
    M5.Display.setCursor(4, 74);
    M5.Display.printf("%.2f G", maxSince);
    maxSince = 0;
  }
#endif
  delay(2);  // IMUはおよそ数百Hzで読める。ここを重くしない
}
