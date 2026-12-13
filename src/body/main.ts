import './body.css';
import { Camera, type CameraState } from './camera';
import { loadConfig, loadMode, saveMode, type Mode } from './detectorConfig';
import { DevPanel } from './devPanel';
import { HandTracker } from './handTracker';
import { PoseTracker } from './poseTracker';
import { ThrowDetector, type Point, type Side } from './throwDetector';
import type { Overlay, Tracker } from './tracker';

/**
 * body+ の「検出だけ」ページ(/body/)。
 * カメラ映像 → 手/姿勢の検出 → 振り抜き検出 → 開発用UI、をつなぐ。エディタとはまだつないでいない。
 * 映像はこのページの中で処理するだけで、保存も送信もしない。
 *
 * モード: hand(座ったまま手を払う) / pose(立って腕を振る)。URLの ?mode=hand|pose か、画面のセレクトで切り替える。
 */

const NO_PERSON_MS = 1000; // これだけ人(手)が映らなければ「映っていません」と表示する
const MODE_LABEL: Record<Mode, { found: string; missing: string }> = {
  hand: { found: '手', missing: '手が映っていません。キーボードの上あたりで、画面の前に手を出してみてください' },
  pose: { found: '人', missing: '人が映っていません。上半身がカメラに入る位置に立ってください' },
};

function el<T extends Element>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} が見つかりません`);
  return e as unknown as T;
}

const video = el<HTMLVideoElement>('video');
const overlayCanvas = el<HTMLCanvasElement>('overlay');
const stage = el<HTMLElement>('stage');
const status = el<HTMLElement>('status');
const startBtn = el<HTMLButtonElement>('start');
const intro = el<HTMLElement>('intro');
const hideBtn = el<HTMLButtonElement>('toggle-video');
const modeSelect = el<HTMLSelectElement>('mode');

const mode = loadMode();
modeSelect.value = mode;
modeSelect.addEventListener('change', () => {
  saveMode(modeSelect.value as Mode);
  location.href = `${location.pathname}`; // 切り替えは再読み込みで(カメラの許可は覚えているので、押し直すだけ)
});

const config = loadConfig(mode);
const detector = new ThrowDetector(config);
const panel = new DevPanel(el('dev'), mode, config, (c) => (detector.config = c));

let tracker: Tracker | null = null;
let running = false;

function setStatus(text: string, kind: 'ok' | 'warn' | 'error' = 'ok'): void {
  status.textContent = text;
  status.dataset.kind = kind;
}

const camera = new Camera(video, (s: CameraState) => {
  intro.hidden = s === 'ready';
  stage.hidden = s !== 'ready';
  if (s === 'requesting') setStatus('カメラの許可を待っています…');
  if (s === 'denied' || s === 'unavailable') {
    setStatus(camera.detail, 'error');
    startBtn.textContent = 'もう一度試す';
    startBtn.disabled = false;
  }
});

startBtn.addEventListener('click', async () => {
  startBtn.disabled = true;
  await camera.start();
  if (camera.state !== 'ready') return;
  setStatus('読み込み中…', 'warn');
  try {
    tracker ??= mode === 'hand' ? await HandTracker.create() : await PoseTracker.create();
  } catch (e) {
    console.error(e);
    setStatus('モデルの読み込みに失敗しました', 'error');
    return;
  }
  if (!running) {
    running = true;
    requestAnimationFrame(loop);
  }
});

hideBtn.addEventListener('click', () => {
  const hidden = stage.classList.toggle('video-hidden');
  hideBtn.textContent = hidden ? '映像を出す' : '映像を隠す';
});

const TRAIL_MS = 600;
const STROKE_MS = 1500;
const trails: Record<Side, { t: number; p: Point }[]> = { left: [], right: [] };
const strokes: { t: number; from: Point; to: Point; ok: boolean }[] = [];

let lastVideoTime = -1;
let lastFoundT = performance.now();
let fpsFrames = 0;
let fpsT = performance.now();
let fps = 0;

function loop(): void {
  requestAnimationFrame(loop);
  if (!tracker || camera.state !== 'ready' || video.readyState < 2) return;
  if (video.currentTime === lastVideoTime) return; // 新しい映像フレームが来ていなければ推定しない
  lastVideoTime = video.currentTime;

  const now = performance.now();
  const { input, found, overlay } = tracker.track(video, now);
  const result = detector.update(input);
  panel.pushFrame(input, result);
  if (result.event) {
    panel.logEvent(result.event);
    stage.classList.add('thrown');
    window.setTimeout(() => stage.classList.remove('thrown'), 250);
  }
  if (result.rejected) panel.logRejected(result.rejected);
  // 追跡点の軌跡と、判定した振りの矢印を映像に重ねる(検出した動きを目で確かめるため)
  for (const side of ['left', 'right'] as const) {
    const tr = input[side];
    if (tr) trails[side].push({ t: now, p: tr.pos });
    while (trails[side].length && trails[side][0].t < now - TRAIL_MS) trails[side].shift();
  }
  const judged = result.event ?? result.rejected;
  if (judged) strokes.push({ t: now, from: judged.from, to: judged.to, ok: result.event !== null });
  while (strokes.length && strokes[0].t < now - STROKE_MS) strokes.shift();
  drawOverlay(overlay, video.videoWidth, video.videoHeight, now);

  fpsFrames++;
  if (now - fpsT >= 1000) {
    fps = Math.round((fpsFrames * 1000) / (now - fpsT));
    fpsFrames = 0;
    fpsT = now;
  }
  if (found) lastFoundT = now;
  if (now - lastFoundT > NO_PERSON_MS) setStatus(MODE_LABEL[mode].missing, 'warn');
  else setStatus(`検出中 (${fps}fps / ${tracker.delegate})`);
}

/** 骨格を映像に重ねる(映像と同じく左右反転して見せるのはCSS側) */
function drawOverlay(o: Overlay, w: number, h: number, now: number): void {
  if (overlayCanvas.width !== w) overlayCanvas.width = w;
  if (overlayCanvas.height !== h) overlayCanvas.height = h;
  const ctx = overlayCanvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  for (const line of o.lines) {
    ctx.beginPath();
    line.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  // 軌跡(新しいほど濃く)
  ctx.lineWidth = 4;
  for (const side of ['left', 'right'] as const) {
    const tr = trails[side];
    for (let i = 1; i < tr.length; i++) {
      ctx.strokeStyle = `rgba(255, 220, 0, ${1 - (now - tr[i].t) / TRAIL_MS})`;
      ctx.beginPath();
      ctx.moveTo(tr[i - 1].p.x, tr[i - 1].p.y);
      ctx.lineTo(tr[i].p.x, tr[i].p.y);
      ctx.stroke();
    }
  }
  // 判定した振り: 緑=検出(✓) / 赤=見送り(✗)。始点から、ピーク速度の点へ
  for (const s of strokes) {
    ctx.strokeStyle = s.ok ? '#3ac26a' : '#ff4d4d';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(s.from.x, s.from.y);
    ctx.lineTo(s.to.x, s.to.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s.to.x, s.to.y, 8, 0, Math.PI * 2); // 丸が終点(矢じりの代わり)
    ctx.fill();
  }
  for (const d of o.dots) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    ctx.arc(d.p.x, d.p.y, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}
