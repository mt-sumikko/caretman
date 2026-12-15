import { CONFIG_FIELDS, DEFAULTS, saveConfig, type DetectorConfig, type Mode } from './detectorConfig';
import type { FrameInput, FrameResult, Point, RejectedSwing, Side, ThrowEvent } from './throwDetector';

/**
 * しきい値調整用の開発UI。
 * - 左右の追跡点(手のひら or 手首)の速さを、しきい値の線つきでリアルタイムのグラフにする
 * - スライダーでしきい値を動かす(動かした値は localStorage に保存)
 * - 投げを検出するとログに追記し、グラフ枠をフラッシュ
 * - 「直近5秒を保存」で、その間の座標を JSON で書き出す(録画データでの再現・調整用)
 */

const GRAPH_SECONDS = 4;
const GRAPH_MAX_SPEED_FACTOR = 2.2; // グラフの縦軸の上限 = しきい値 × これ
const RECORD_SECONDS = 5;
const SIDE_LABEL: Record<Side, string> = { left: '左', right: '右' };
const SIDE_COLOR: Record<Side, string> = { left: '#2a7de1', right: '#e1572a' };

interface GraphPoint {
  t: number;
  left: number | null;
  right: number | null;
}

/** 振りの移動量を、画面で見える向き(右・上が正)のpxで表す。例: 右+120 上+80 */
function shift(from: Point, to: Point): string {
  const right = Math.round(-(to.x - from.x));
  const up = Math.round(-(to.y - from.y));
  const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  return `右${sign(right)} 上${sign(up)}px`;
}

export class DevPanel {
  private graph: HTMLCanvasElement;
  private log: HTMLElement;
  private points: GraphPoint[] = [];
  private recorded: FrameInput[] = [];
  private flashTimer = 0;
  private config: DetectorConfig;
  private mode: Mode;

  /** onChange: スライダーを動かすたびに呼ぶ(検出器に新しい値を渡す) */
  constructor(root: HTMLElement, mode: Mode, config: DetectorConfig, onChange: (c: DetectorConfig) => void) {
    this.mode = mode;
    this.config = config;
    root.innerHTML = `
      <canvas class="dev-graph" width="480" height="140" aria-label="速さのグラフ"></canvas>
      <div class="dev-legend"><span style="color:${SIDE_COLOR.left}">━ 人物の左</span> <span style="color:${SIDE_COLOR.right}">━ 人物の右</span> <span>┄ しきい値 / 再検出に戻る速さ</span></div>
      <div class="dev-sliders"></div>
      <div class="dev-actions">
        <button type="button" data-act="reset">初期値に戻す</button>
        <button type="button" data-act="save">直近${RECORD_SECONDS}秒を保存(JSON)</button>
      </div>
      <ol class="dev-log" aria-live="polite"></ol>`;
    this.graph = root.querySelector('.dev-graph')!;
    this.log = root.querySelector('.dev-log')!;

    const sliders = root.querySelector('.dev-sliders')!;
    const inputs = new Map<keyof DetectorConfig, { input: HTMLInputElement; out: HTMLOutputElement }>();
    for (const f of CONFIG_FIELDS) {
      const row = document.createElement('label');
      row.className = 'dev-row';
      row.innerHTML = `<span>${f.label}</span><input type="range" min="${f.min}" max="${f.max}" step="${f.step}"><output></output>`;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      input.addEventListener('input', () => {
        this.config[f.key] = Number(input.value);
        out.textContent = input.value;
        saveConfig(this.mode, this.config);
        onChange(this.config);
      });
      sliders.append(row);
      inputs.set(f.key, { input, out });
    }
    const sync = (): void => {
      for (const [key, { input, out }] of inputs) {
        input.value = String(this.config[key]);
        out.textContent = String(this.config[key]);
      }
    };
    sync();

    root.querySelector('[data-act="reset"]')!.addEventListener('click', () => {
      Object.assign(this.config, DEFAULTS[this.mode]);
      saveConfig(this.mode, this.config);
      onChange(this.config);
      sync();
    });
    root.querySelector('[data-act="save"]')!.addEventListener('click', () => this.saveRecording());
  }

  /** 毎フレーム呼ぶ */
  pushFrame(input: FrameInput, result: FrameResult): void {
    this.points.push({ t: input.t, left: result.speed.left, right: result.speed.right });
    const cutoff = input.t - GRAPH_SECONDS * 1000;
    while (this.points.length && this.points[0].t < cutoff) this.points.shift();

    this.recorded.push(input);
    const recCutoff = input.t - RECORD_SECONDS * 1000;
    while (this.recorded.length && this.recorded[0].t < recCutoff) this.recorded.shift();

    this.drawGraph(input.t);
  }

  logEvent(ev: ThrowEvent): void {
    const li = document.createElement('li');
    const time = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    li.textContent = `${time} ✓ ${SIDE_LABEL[ev.side]} ピーク ${ev.peakSpeed.toFixed(1)} / 強さ ${ev.strength.toFixed(2)} / 向き ${ev.arrow} ${ev.directionCos.toFixed(2)} (${shift(ev.from, ev.to)})`;
    this.addLog(li);

    this.graph.classList.add('flash');
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.graph.classList.remove('flash'), 250);
  }

  /** 速さは足りたが、向きで見送った振り。「反応しない」の理由が分かるように出す */
  logRejected(r: RejectedSwing): void {
    const li = document.createElement('li');
    li.className = 'rejected';
    const time = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    const why = { direction: '向きが合わず', short: '振りが短すぎて', long: '振りが長すぎて', travel: '移動が小さすぎて', lost: '振りの途中で手を見失って' }[r.reason];
    li.textContent = `${time} ✗ ${SIDE_LABEL[r.side]} ピーク ${r.peakSpeed.toFixed(1)} / 向き ${r.arrow} ${r.directionCos.toFixed(2)} (${shift(r.from, r.to)}) / ${Math.round(r.durationMs)}ms / 移動${r.travel.toFixed(1)} (${why}見送り)`;
    this.addLog(li);
  }

  private addLog(li: HTMLElement): void {
    this.log.prepend(li);
    while (this.log.children.length > 30) this.log.lastElementChild?.remove();
  }

  private drawGraph(now: number): void {
    const ctx = this.graph.getContext('2d')!;
    const { width: w, height: h } = this.graph;
    const yMax = this.config.speedThreshold * GRAPH_MAX_SPEED_FACTOR;
    const x = (t: number) => w - ((now - t) / (GRAPH_SECONDS * 1000)) * w;
    const y = (v: number) => h - Math.min(1, v / yMax) * (h - 4) - 2;

    ctx.clearRect(0, 0, w, h);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#888';
    ctx.lineWidth = 1;
    for (const v of [this.config.speedThreshold, this.config.speedThreshold * 0.5]) {
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(w, y(v));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.lineWidth = 2;
    for (const side of ['left', 'right'] as const) {
      ctx.strokeStyle = SIDE_COLOR[side];
      ctx.beginPath();
      let pen = false;
      for (const p of this.points) {
        const v = p[side];
        if (v === null) {
          pen = false; // 見失った区間は線をつながない
          continue;
        }
        if (pen) ctx.lineTo(x(p.t), y(v));
        else ctx.moveTo(x(p.t), y(v));
        pen = true;
      }
      ctx.stroke();
    }
  }

  private saveRecording(): void {
    if (!this.recorded.length) return;
    const t0 = this.recorded[0].t;
    const data = {
      note: '座標は画像のピクセル。tは先頭を0にしたms',
      mode: this.mode,
      config: this.config,
      frames: this.recorded.map((f) => ({ ...f, t: Math.round(f.t - t0) })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `body-samples-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
