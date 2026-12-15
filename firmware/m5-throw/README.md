# m5-throw(M5を握って振る → 加速度を BLE で送る)

caretman body+ の入力デバイス用のファームウェア。M5StickC / StickC Plus / StickC Plus2 など(IMU内蔵のM5)で動く想定。
判定はブラウザ側(`src/body/imuDetector.ts`)でする。ここは「測って送る」だけ。

## 準備(Arduino IDE 2.x)
1. 設定 → 「追加のボードマネージャのURL」に `https://static-cdn.m5stack.com/resource/arduino/package_m5stack_index.json` を追加
2. ボードマネージャで「M5Stack」をインストール
3. ライブラリマネージャで「M5Unified」をインストール(M5GFX も一緒に入る)。BLEはESP32側に標準で入っているので追加不要
4. ツール → ボード → M5Stack から、手元の機種に合わせて選ぶ(`M5StickC` / `M5StickCPlus` / `M5StickCPlus2`)
5. `m5-throw.ino` を開いて、USBでつないだM5に書き込む

## 使い方
- 電源を入れると画面に `caretman-throw` / `waiting for browser...`(黄色)
- PCの Chrome か Edge で `/body/` を開いて「M5 をつなぐ」→ ダイアログで `caretman-throw` を選ぶ
- つながると画面が `connected`(緑)に。ブラウザ側のグラフに加速度が出て、振ると「投げた!」

## 切り分け用のスイッチ
`m5-throw.ino` の先頭の `#define ENABLE_BLE 1` を `0` にすると、BLE を使わず、画面に加速度(G)だけを出す。
- コンパイルが BLE 部分で止まるか確かめる(0 で通って 1 で落ちるなら、BLE ライブラリ側の問題)
- BLE がなくても、M5 を振ったときに何Gまで出るかを、画面で確認できる

## うまくいかないとき
- ダイアログに出ない: M5を再起動。ほかのPC・スマホにつながっていないか確認(BLEは同時に1台だけ)
- コンパイルエラーでBLEまわりが出る: ボードパッケージ「M5Stack」のバージョンを変えて試す(最新 ⇄ 2.1.x)。ここは実機で確認できていない
- 受信レートが 50Hz より大きく下がる: M5をPCに近づける。USBのノイズが気になるときは、バッテリーのみで動かす
