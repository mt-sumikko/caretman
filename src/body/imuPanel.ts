import { DEFAULT_IMU_CONFIG, IMU_CONFIG_FIELDS, type ImuConfig, type ThrowEvent } from './imuDetector';

/**
 * しきい値調整用の開発UI。
 * - 動的加速度(G)のリアルタイムグラフ(しきい値の線つき)
 * - スライダーでしきい値を動かす(値は localStorage に保存)
 * - 検出するとログに追記し、グラフ枠をフラッシュ
 * - 「疑似投げ」ボタンで、M5がなくても投げのイベントを出せる(エディタとのつなぎ込み確認用)
 */

const STORAGE_KEY = 'caretman:body:imu';
const GRAPH_SECONDS = 4;
const GRAPH_MIN_MAX_G = 6;

export function loadImuConfig(): ImuConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_IMU_CONFIG, ...(JSON.parse(raw) as Partial<ImuConfig>) };
  } catch {
    // 壊れた値・localStorage不可なら初期値
  }
  return { ...DEFAULT_IMU_CONFIG };
}

function saveImuConfig(c: ImuConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
  } catch {
    // 保存できなくても今回は使える
  }
}

export class ImuPanel {
  private graph: HTMLCanvasElement;
  private log: HTMLElement;
  private rate: HTMLElement;
  private points: { t: number; g: number }[] = [];
  private config: ImuConfig;
  private flashTimer = 0;

  /** onChange: スライダーを動かすたびに / onSimulate: 疑似投げボタン・Ctrl+Enter */
  constructor(root: HTMLElement, config: ImuConfig, onChange: (c: ImuConfig) => void, onSimulate: () => void) {
    this.config = config;
    root.innerHTML = `
      <canvas class="dev-graph" width="480" height="140" aria-label="加速度のグラフ"></canvas>
      <div class="dev-legend"><span style="color:#2a7de1">━ 動的加速度(G)</span> <span>┄ しきい値</span> <span class="rate"></span></div>
      <div class="dev-sliders"></div>
      <div class="dev-actions">
        <button type="button" data-act="reset">初期値に戻す</button>
        <button type="button" data-act="sim">疑似投げ(Ctrl+Enter)</button>
      </div>
      <ol class="dev-log" aria-live="polite"></ol>`;
    this.graph = root.querySelector('.dev-graph')!;
    this.log = root.querySelector('.dev-log')!;
    this.rate = root.querySelector('.rate')!;

    const sliders = root.querySelector('.dev-sliders')!;
    const inputs = new Map<keyof ImuConfig, { input: HTMLInputElement; out: HTMLOutputElement }>();
    for (const f of IMU_CONFIG_FIELDS) {
      const row = document.createElement('label');
      row.className = 'dev-row';
      row.innerHTML = `<span>${f.label}</span><input type="range" min="${f.min}" max="${f.max}" step="${f.step}"><output></output>`;
      const input = row.querySelector('input')!;
      const out = row.querySelector('output')!;
      input.addEventListener('input', () => {
        this.config[f.key] = Number(input.value);
        out.textContent = input.value;
        saveImuConfig(this.config);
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
      Object.assign(this.config, DEFAULT_IMU_CONFIG);
      saveImuConfig(this.config);
      onChange(this.config);
      sync();
    });
    root.querySelector('[data-act="sim"]')!.addEventListener('click', onSimulate);
    window.addEventListener('keydown', (e) => {
      // スペースキーは文字入力に使うので、Ctrl(Mac はCmd)+Enter にしている
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        onSimulate();
      }
    });
  }

  /** 毎サンプル(50Hz)呼ぶ */
  push(t: number, g: number): void {
    this.points.push({ t, g });
    const cutoff = t - GRAPH_SECONDS * 1000;
    while (this.points.length && this.points[0].t < cutoff) this.points.shift();
    this.draw(t);
  }

  setRate(hz: number | null): void {
    this.rate.textContent = hz === null ? '' : `受信 ${hz}Hz`;
  }

  logEvent(ev: ThrowEvent, simulated = false, note = ''): void {
    const li = document.createElement('li');
    const time = new Date().toLocaleTimeString('ja-JP', { hour12: false });
    li.textContent = `${time} ✓ ${simulated ? '(疑似) ' : ''}ピーク ${ev.peakG.toFixed(1)}G / 強さ ${ev.strength.toFixed(2)}${note ? ` ${note}` : ''}`;
    this.log.prepend(li);
    while (this.log.children.length > 30) this.log.lastElementChild?.remove();
    this.graph.classList.add('flash');
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => this.graph.classList.remove('flash'), 250);
  }

  private draw(now: number): void {
    const ctx = this.graph.getContext('2d')!;
    const { width: w, height: h } = this.graph;
    const yMax = Math.max(GRAPH_MIN_MAX_G, this.config.thresholdG * 1.6);
    const x = (t: number) => w - ((now - t) / (GRAPH_SECONDS * 1000)) * w;
    const y = (v: number) => h - Math.min(1, v / yMax) * (h - 4) - 2;
    ctx.clearRect(0, 0, w, h);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#888';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y(this.config.thresholdG));
    ctx.lineTo(w, y(this.config.thresholdG));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#2a7de1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    this.points.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.g)) : ctx.moveTo(x(p.t), y(p.g))));
    ctx.stroke();
  }
}
