// body+ 用: MediaPipe の wasm を node_modules から public/body/mediapipe/wasm にコピーする。
// ネットが切れた会場でも動くよう、CDNは使わず自前で配信するため。dev/build の前に自動で走る(package.json の predev/prebuild)。
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const from = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const to = resolve(root, 'public/body/mediapipe/wasm');

if (!existsSync(from)) {
  console.error('node_modules/@mediapipe/tasks-vision が見つかりません。先に npm install してください');
  process.exit(1);
}
mkdirSync(to, { recursive: true });
// 通常版だけで足りる(module版は使わない)
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  cpSync(resolve(from, f), resolve(to, f));
}
// ライセンス表記も一緒に置く(Apache-2.0の再配布条件)
for (const f of ['LICENSE', 'NOTICE']) {
  cpSync(resolve(from, '..', f), resolve(to, '..', `mediapipe-${f}.txt`));
}
