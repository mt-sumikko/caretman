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
