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

## 段階2: sound+（S1・S3・S4）— 実装済み・実機確認待ち

ブランチ: `claude/optimistic-noether-r8szkg`

### できたこと
- `src/sound.ts`（新規）: Web Audio で効果音を合成。試作 `docs/reference/sound-plus-prototype/sound.ts` の音色を踏襲し、本体向けに調整
- `src/pose.ts`: `SoundCues`（各アクションの開始時刻）と `getSoundCues()` / `debugSetIdle()` を追加。動きは未変更
- `src/editor.ts`: `onPose` フック（毎フレーム、ポーズと開始時刻を渡す）と、デモ用操作 `demo*`
- `src/main.ts` / `index.html` / `style.css`: 音のトグル（PCはヘッダー、SPは右上ダウンロードの下の丸ボタン）
- `src/soundDebug.ts`（新規）: テスト音・音の状態表示・音つきデモ。`npm run dev` か URL に `?sound-debug` を付けた時だけ読み込む

### 決まったこと
- 音は初期オフ。設定は localStorage `caretman:sound` に保存
- オフの間は AudioContext も無音 audio も作らない（iOS で他アプリの再生を邪魔しないため）。オンにしたタップ内で有効化し、以降は click / touchend / keydown で再有効化
- 足音は打鍵と同時（キャレットが動いた瞬間にrAFで拾う）。ジャンプ・ホップ・投げ・貼り付けの移動では足音を重ねない
- 投げは「シュッ」だけ。タイミングは文字が飛び出す瞬間（`THROW_RELEASE_PROGRESS`）に揃えた
- Backspace長押し: 120ms未満の間隔は鳴らさない / 300ms未満は半分の音量
- 音つきデモは設定を書き換えず、デモの間だけ `forceOn` で鳴らす

### 自動確認済み（Chromium / Playwright）
- 初期状態で AudioContext が作られない / トグルでオン → 再読み込み後もオン
- 1文字入力 = 足音のみ / Backspace = 風切りのみ（足音なし）/ 長押し12文字で風切り4回に間引き
- 音つきデモが最後まで走り、保存済み設定は変わらない / コンソールエラーなし
- PC・SP幅でトグルの位置を目視（本番ビルドが通る）

### 未確認（実機でお願い）
- 実際の音色・音量の聞こえ方（足音が打鍵と同時に聞こえるか、シュッが軽いか）
- iPhone Safari / アプリ内ブラウザで、タップ後に鳴るか。マナーモードでも鳴るか
- Bluetoothイヤホンでの遅れの体感
- SPのトグルボタンの位置が邪魔でないか

### 未決・メモ
- トグルの位置・見た目は仮。邪魔なら控えめにする（例: 普段は薄く）
- デモの確認は `?sound-debug` を付けて開く（本番URLでも使える）

### 次にやること
- 実機確認 → OKなら main へマージ → 新しいチャットで段階3（body+）
