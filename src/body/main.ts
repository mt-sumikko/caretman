import './body.css';
import { Camera, type CameraState } from './camera';
import { loadConfig } from './detectorConfig';
import { DevPanel } from './devPanel';
import { LM, PoseTracker, toFrameInput } from './poseTracker';
import { ThrowDetector } from './throwDetector';

/**
 * body+ の「検出だけ」ページ(/body/)。
 * カメラ映像 → 姿勢推定 → 腕の振り抜き検出 → 開発用UI、をつなぐ。エディタとはまだつないでいない。
 * 映像はこのページの中で処理するだけで、保存も送信もしない。
 */

const NO_PERSON_MS = 1000; // これだけ人が映らなければ「映っていません」と表示する

function el<T extends Element>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} が見つかりません`);
  return e as unknown as T;
}

const video = el<HTMLVideoElement>('video');
const overlay = el<HTMLCanvasElement>('overlay');
const stage = el<HTMLElement>('stage');
const status = el<HTMLElement>('status');
const startBtn = el<HTMLButtonElement>('start');
const intro = el<HTMLElement>('intro');
const hideBtn = el<HTMLButtonElement>('toggle-video');

const config = loadConfig();
const detector = new ThrowDetector(config);
const panel = new DevPanel(el('dev'), config, (c) => (detector.config = c));

let tracker: PoseTracker | null = null;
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
  setStatus('姿勢推定を読み込み中…', 'warn');
  try {
    tracker ??= await PoseTracker.create();
  } catch (e) {
    console.error(e);
    setStatus('姿勢推定の読み込みに失敗しました', 'error');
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

let lastVideoTime = -1;
let lastPersonT = performance.now();
let fpsFrames = 0;
let fpsT = performance.now();
let fps = 0;

function loop(): void {
  requestAnimationFrame(loop);
  if (!tracker || camera.state !== 'ready' || video.readyState < 2) return;
  if (video.currentTime === lastVideoTime) return; // 新しい映像フレームが来ていなければ推定しない
  lastVideoTime = video.currentTime;

  const now = performance.now();
  const w = video.videoWidth;
  const h = video.videoHeight;
  const lm = tracker.detect(video, now);
  const input = toFrameInput(lm, w, h, now);
  const result = detector.update(input);
  panel.pushFrame(input, result);
  if (result.event) {
    panel.logEvent(result.event);
    stage.classList.add('thrown');
    window.setTimeout(() => stage.classList.remove('thrown'), 250);
  }
  drawSkeleton(lm, w, h);

  fpsFrames++;
  if (now - fpsT >= 1000) {
    fps = Math.round((fpsFrames * 1000) / (now - fpsT));
    fpsFrames = 0;
    fpsT = now;
  }
  if (lm) lastPersonT = now;
  if (now - lastPersonT > NO_PERSON_MS) setStatus('人が映っていません。上半身がカメラに入る位置に立ってください', 'warn');
  else setStatus(`検出中 (${fps}fps / ${tracker.delegate})`);
}

/** 肩・肘・手首だけの骨格を映像に重ねる(映像と同じく左右反転して見せるのはCSS側) */
function drawSkeleton(lm: ReturnType<PoseTracker['detect']>, w: number, h: number): void {
  if (overlay.width !== w) overlay.width = w;
  if (overlay.height !== h) overlay.height = h;
  const ctx = overlay.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  const chains = [
    [LM.leftWrist, LM.leftElbow, LM.leftShoulder, LM.rightShoulder, LM.rightElbow, LM.rightWrist],
  ];
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  for (const chain of chains) {
    ctx.beginPath();
    chain.forEach((i, k) => (k ? ctx.lineTo(lm[i].x * w, lm[i].y * h) : ctx.moveTo(lm[i].x * w, lm[i].y * h)));
    ctx.stroke();
  }
  for (const [i, color] of [[LM.leftWrist, '#2a7de1'], [LM.rightWrist, '#e1572a']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(lm[i].x * w, lm[i].y * h, 9, 0, Math.PI * 2);
    ctx.fill();
  }
}
