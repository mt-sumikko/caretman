# 進捗と引き継ぎ

## 段階1: 消した文字を投げる演出（S2）— マージ済み（PR #1）

ブランチ: `feature/thrown-text`（pushは `claude/stage-1-implementation-plan-jll9rx`）

### できたこと
- `src/thrownText.ts`（新規）: 消えた文字を複製して、溜め→振り抜き→フェードで飛ばす部品
- `src/editor.ts`: `beforeinput` で消える文字と位置を控え、放り投げ発火時に飛ばす。初回デモの全消しも投げる
- `src/pose.ts`: `getThrowDuration()` と `THROW_RELEASE_PROGRESS` を追加（値は同じ0.3のまま、動きは未変更）
- `src/style.css`: `.thrown-char`

### 決まったこと
- 溜めの位置は「元の位置で持ち上げる」（試作どおり）。手元に引き寄せる案は未検証
- 範囲選択は先頭12文字まで、ひとかたまりで飛ばす
- 空白だけの削除では、投げモーションも飛ぶ文字も出さない（Undo/Redoは判定できないので従来どおり投げる）
- 溜めの長さは `pose.ts` の `THROW_RELEASE_PROGRESS`(0.3) を `thrownText.ts` と共有。投げのタイミングを変えるときはここだけ直す
- 同時に飛ばす数は8まで（長押し対策）。reduced-motionでは飛ばさない

### 自動確認済み（Chromium / Playwright）
- 1文字・連打・範囲選択・Backspace長押しで飛ぶ / 改行だけの削除では飛ばない
- 終了後に `.thrown-char` が0になる / reduced-motionでは0のまま / エラーなし

### 未確認（実機でお願い）
- Safari / iPhone Safari での見た目
- 振り抜きと飛び出しのタイミングの体感、既存モーションの目視確認

### 次にやること
- （済）段階2へ。実機の目視確認はまだなら、段階2の確認と一緒にやる

---

## 段階2: sound+（S1・S3・S4）— マージ済み

main にマージ済み。Mac では音が出ること、スマホでも「割と良い」ことを確認済み。

### できたこと
- `src/sound.ts`（新規）: Web Audio で効果音を合成（音源ファイルなし）。試作 `docs/reference/sound-plus-prototype/sound.ts` の音色をベースに、本体向けに調整
- `src/pose.ts`: `SoundCues`（各アクションの開始時刻）と `getSoundCues()` / `debugSetIdle()` を追加。動きは未変更
- `src/editor.ts`: `onPose` フック（毎フレーム、ポーズと開始時刻を渡す）と、デモ用操作 `demo*`
- `src/main.ts` / `index.html` / `style.css`: 音のトグル（PCはヘッダー、SPは右上ダウンロードの下の丸ボタン）
- `src/soundDebug.ts`（新規）: テスト音・音の状態表示・音つきデモ。`npm run dev` か URL に `?sound-debug` を付けた時だけ読み込む

### 決まったこと
- 音は初期オフ。設定は localStorage `caretman:sound` に保存
- オフの間は AudioContext も無音 audio も作らない。オンにしたタップ内で有効化し、以降は click / touchend / keydown で再有効化
- 足音は打鍵と同時（キャレットが動いた瞬間にrAFで拾う）。ジャンプ・ホップ・投げ・貼り付けの移動では足音を重ねない
- 投げは「シュッ」だけ。タイミングは文字が飛び出す瞬間（`THROW_RELEASE_PROGRESS`）に揃えた
- Backspace長押し: 120ms未満の間隔は鳴らさない / 300ms未満は半分の音量
- 音つきデモは設定を書き換えず、デモの間だけ `forceOn` で鳴らす
- **実聴後の調整（要件書の音の表から変更あり）**:
  - 足音は軽く。音程のある低音（サイン波）は使わず、ノイズだけの「トッ」
  - 貼り付けは「ぺしっ」と軽く1回だけ（「ズズズ」は金属っぽいのでやめた）
  - 座り込みはゆっくり「ペタン」なので、腰を下ろす瞬間にごく小さく1回だけ。ため息・ドサッはなし
  - 煽りはほぼ無音（切り返しの小さな「トッ」だけ）
  - **服のこすれ音は全部なし**（棒人間は服を着ていない想定）。そのため選択・キャレットのフリは無音

### body+ との共有について
- 音は `sound.ts` の1か所だけ。body+（`/body/`）も同じものを import して使う。音を直すときは `sound.ts` だけ直せば両方に効く
- body+ は音が初期オンだが、これは音色の違いではなく初期値の違い。`SoundFx` の初期値を入口側から渡す形にして、音色は共通のままにする
- body+ のブランチ作業中に main の音を直したら、`git merge main` で取り込む

### 未確認
- iPhone Safari / アプリ内ブラウザで、マナーモードでも鳴るか
- Bluetoothイヤホンでの遅れの体感
- 段階1（投げ演出）の Safari / iPhone での見た目

### 次にやること
- 新しいチャットで段階3（body+）。この要件書と `docs/progress.md` を読んでから始める
- 進め方の目安: まずカメラ映像と姿勢推定だけ出して「投げた」を検出できるかを確かめ、しきい値が決まってからエディタの削除とつなぐ。「検出だけ」と「エディタとつなぐ」でチャットを分けてもよい

---

## 段階3: body+ — 「検出だけ」を作成中（ブランチ `claude/clever-pasteur-p5hrp3`）

`/body/` に、カメラ＋姿勢推定＋腕の振り抜き検出＋しきい値調整UIだけを作った。エディタとはまだつないでいない。

### できたこと
- `body/index.html` + `src/body/*`（vite の input に追加）
  - `poseTracker.ts`: MediaPipe PoseLandmarker（lite）のラッパ。GPU が使えなければ CPU
  - `camera.ts`: getUserMedia と状態（idle / requesting / ready / denied / unavailable）
  - `throwDetector.ts`: 映像に依存しない検出ロジック。手首の速さ（肩幅/秒）を左右別に見て、ピーク後に「投げた」を返す。強さは 0〜1
  - `detectorConfig.ts`: しきい値の型・初期値・localStorage 保存（キー `caretman:body:detector`）
  - `devPanel.ts` / `body.css`: 速さグラフ、スライダー、検出ログ、直近5秒の座標をJSON保存
- 同梱: モデル `public/body/mediapipe/pose_landmarker_lite.task`（git に入れる）。wasm は `scripts/copy-mediapipe.mjs` が dev/build の前に `node_modules` から `public/body/mediapipe/wasm` へコピー（git管理外）。CDN は使わない
- 本体（`/`）のバンドルは増えていない（MediaPipe は `/body/` のチャンクだけ）

### 権利まわり
- `@mediapipe/tasks-vision` は Apache-2.0。LICENSE / NOTICE は wasm と一緒に `public/body/` へコピーされる
- モデルカードのライセンス表記は未確認（MediaPipe のモデルは通常 Apache-2.0）。公開前に目視で確認する

### 自動確認済み
- 合成データ: 手を上げる / 軽く振る / ゆっくり横切る → 反応なし。250ms 以内の大きな振り抜き → 1回検出、速いほど強さが上がる。見失い→復帰の瞬間移動 → 反応なし
- Chromium の疑似カメラ: モデルと wasm が読めてエラーなし、「人が映っていません」の表示まで確認

### 未確認（実機でお願い）
- 実際に腕を振って、しきい値（初期値 10 肩幅/秒）が妥当か。`npm run dev` → http://localhost:5173/body/ で調整する
- 左右どちらの腕でも反応するか / 手を上げただけ・座り直しで誤検出しないか
- カメラ拒否の表示（この環境では権限ダイアログがなく再現できなかった）
- 発表用 PC での fps・重さ

### 方針の変更: 手モードを追加（座ったまま・軽い版）
実際に試したところ、腕全体を画角に入れるにはカメラからかなり離れる必要があり、キーボードを打ちながら消す体験と合わない。
そこで、**手モード（既定）**を足した。`/body/` のセレクト、または `?mode=hand|pose` で切り替える（設定はモードごとに保存）。
- `handTracker.ts`: MediaPipe HandLandmarker。追跡点は手のひらの中心（中指の付け根）、速さは手のひらの長さで正規化
- 向きの条件: 画面の右上（caretman の投げと同じ向き）への近さを cos で判定（`minDirectionCos`、手モードの既定 0.3 ≒ ±72度、-1 で無効）。速さは足りたが向きで見送った振りは、ログに ✗ で出る
- `throwDetector.ts` は入力元に依存しない形にした（`Track` = 位置・基準長・信頼度）
- 立って両手で掬い上げる「全力版」は、動画かライブかの発表形式が決まってから検討（pose モードは当面そのまま残す）
- `hand_landmarker.task`（7.8MB）を git に入れた。ライセンス表記は pose と同じく未確認

### 手モードの自動確認済み
- 合成データ: 右上・真上・真横へ払う → 検出、逆向き・画面の左へ払う → 見送り、ゆっくり動かす・タイピング程度の揺れ・手を横にずらす → 反応なし
- 疑似カメラ: 両モードともモデル読み込みOK、エラーなし

### 未決・次にやること
- 手モードを実機で調整（初期値 14 手のひら長/秒、向き cos 0.3）。キーを打つ手・手を引っ込める動きで誤爆しないか、払ったら確実に反応するか
- 調整後のしきい値を `DEFAULT_CONFIG` に反映する。誤検出が多ければ「振り下ろす方向」の条件を足す
- 検出が固まったら、エディタとつなぐ（別チャット可）: `main.ts` の組み立てを `mountEditor` に切り出し、`SoundFx` に初期値（`defaultOn` / `storageKey`）を渡せるようにする
