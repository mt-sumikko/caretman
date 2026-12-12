# 進捗と引き継ぎ

## 段階1: 消した文字を投げる演出（S2）— 実装済み・マージ待ち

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
- 実機確認 → OKならmainへマージ → 新しいチャットで段階2（sound+）
