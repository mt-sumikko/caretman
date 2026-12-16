/**
 * 投げ検出(M5の加速度センサー版)。DOM にも BLE にも依存しない純粋なロジック。
 * (録画・合成した加速度列で、同じ入力から同じ結果が出るのでテスト・しきい値調整がしやすい)
 *
 * 入力は 20ms ごとの「動的加速度のピーク」peakG(重力を引いた加速度の大きさ、単位G)。
 * 考え方: peakG がしきい値を超えたら「振った候補」にして、ピークから落ち始める(または一定時間たつ)
 * 時点で確定する。確定時のピークから「強さ」(0〜1)を出す。
 * 向きは見ない(握っている限り、大きな加速度＝振った、とみなす)。
 */

export interface ImuConfig {
  /** この大きさ(G)を超えたら「振った」候補にする */
  thresholdG: number;
  /** 検出してから次に検出するまでの休み(ms)。1回の振りが2回に数えられないように */
  cooldownMs: number;
  /** 「掴んでいない時」に、投げだけで消すための、より強い振りのしきい値(G)。弱い振りは、Backspaceで掴んでから振る */
  directThresholdG: number;
  /** 掴まなくても、強く振るだけで消せるようにするか */
  directEnabled: boolean;
  /** 直前の振りと逆向き(振り戻し)なら、検出しても無視する(3軸の向きを見る)。クールダウンを短くしても二重に消えないように */
  ignoreReturn: boolean;
}

export const DEFAULT_IMU_CONFIG: ImuConfig = { thresholdG: 2.5, cooldownMs: 350, directThresholdG: 3.5, directEnabled: true, ignoreReturn: false };

/** 調整UIでスライダーにする数値の設定 */
export type NumericConfigKey = 'thresholdG' | 'cooldownMs' | 'directThresholdG';

export const IMU_CONFIG_FIELDS: { key: NumericConfigKey; label: string; min: number; max: number; step: number }[] = [
  { key: 'thresholdG', label: '振ったとみなす加速度 (G)', min: 0.8, max: 8, step: 0.1 },
  { key: 'directThresholdG', label: '投げだけで消す加速度 (G)', min: 1.5, max: 10, step: 0.1 },
  { key: 'cooldownMs', label: 'クールダウン (ms)', min: 100, max: 2000, step: 50 },
];

/** 投げの検出結果。エディタとつなぐときは、これだけを受け取れば入力の種類(M5・疑似)を問わない */
export interface ThrowEvent {
  /** 0〜1。しきい値の3倍(=しきい値+2×しきい値)で1。飛距離・回転・音の大きさに使う想定 */
  strength: number;
  peakG: number;
  /** サンプルの時刻(ms) */
  t: number;
  /** 前回の検出からの間隔(ms)。初回は null */
  sinceLastMs: number | null;
  /** 前回の振りの向きとの内積(-1〜1)。同じ向き=1、逆(振り戻し)=-1。向きが取れない・初回は null */
  dot: number | null;
  /** 振り戻しとみなす(ignoreReturn がオンなら、呼び出し側は無視する) */
  isReturn: boolean;
}

export interface ImuInput {
  /** 時刻(ms)。単調増加していればよい */
  t: number;
  /** 直近の窓での、動的加速度の大きさの最大値(G) */
  peakG: number;
  /** その20msの平均加速度(G、重力込み)。あれば向きを見る */
  ax?: number;
  ay?: number;
  az?: number;
}

/** 前回の振りとの内積がこれ未満なら、逆向き(振り戻し)とみなす */
export const RETURN_DOT = -0.3;
/** 前回の検出からこの時間(ms)を過ぎたら、向きは比べない(別の動作とみなす) */
const RETURN_WINDOW_MS = 1500;
/** 静かな時(動的加速度がこれ未満)だけ、重力の向きを覚える */
const CALM_G = 0.4;
const GRAVITY_ALPHA = 0.1;

/** ピークのこの割合まで落ちたら確定する */
const SETTLE_RATIO = 0.7;
/** 候補になってから、これだけ待っても落ちなければ確定する(ms) */
const MAX_CANDIDATE_MS = 80;
/** しきい値のこの割合を下回るまでは、次の検出をしない(同じ振りの二重検出防止) */
const REARM_RATIO = 0.5;

export class ImuThrowDetector {
  config: ImuConfig;
  private candidate: { startT: number; peak: number } | null = null;
  private armed = true;
  private lastEventT = -Infinity;
  private gravity: [number, number, number] | null = null;
  private lastDir: [number, number, number] | null = null;
  private candidateDir: [number, number, number] | null = null;

  constructor(config: ImuConfig) {
    this.config = config;
  }

  /** 確定待ちの振りがあるか(UI表示用) */
  get pending(): boolean {
    return this.candidate !== null;
  }

  update(s: ImuInput): ThrowEvent | null {
    const thr = this.config.thresholdG;
    const dir = this.dynamicDir(s);
    if (!this.armed && s.peakG < thr * REARM_RATIO) this.armed = true;

    if (this.candidate) {
      if (s.peakG > this.candidate.peak) {
        this.candidate.peak = s.peakG;
        if (dir) this.candidateDir = dir;
      }
      const settled = s.peakG < this.candidate.peak * SETTLE_RATIO;
      if (settled || s.t - this.candidate.startT >= MAX_CANDIDATE_MS) return this.fire(s.t);
      return null;
    }
    if (this.armed && s.peakG >= thr && s.t - this.lastEventT >= this.config.cooldownMs) {
      this.candidate = { startT: s.t, peak: s.peakG };
      this.candidateDir = dir;
    }
    return null;
  }

  /** 開発用の疑似入力(M5がなくても、エディタ側とのつなぎ込みを試せるように) */
  simulate(t: number, strength = 0.5): ThrowEvent {
    this.lastEventT = t;
    return { strength, peakG: this.config.thresholdG * (1 + strength * 2), t, sinceLastMs: null, dot: null, isReturn: false };
  }

  private fire(t: number): ThrowEvent {
    const peak = this.candidate!.peak;
    const dir = this.candidateDir;
    const sinceLastMs = Number.isFinite(this.lastEventT) ? t - this.lastEventT : null;
    let dot: number | null = null;
    if (dir && this.lastDir && sinceLastMs !== null && sinceLastMs <= RETURN_WINDOW_MS) {
      dot = dir[0] * this.lastDir[0] + dir[1] * this.lastDir[1] + dir[2] * this.lastDir[2];
    }
    const isReturn = dot !== null && dot < RETURN_DOT;
    // 比べる相手は「最後に受け入れた振り」の向き。戻し(逆向き)で上書きすると、
    // 戻しの減速(=投げと同じ向き)が次の投げに見えてしまう。向きが取れなかった時は、古い向きと比べないよう捨てる
    if (!isReturn) this.lastDir = dir;
    this.candidate = null;
    this.candidateDir = null;
    this.armed = false;
    this.lastEventT = t;
    const strength = Math.min(1, Math.max(0, (peak / this.config.thresholdG - 1) / 2));
    return { strength, peakG: peak, t, sinceLastMs, dot, isReturn };
  }

  /** 平均加速度から、静止時の重力を引いた「動いた向き」の単位ベクトル。取れなければ null */
  private dynamicDir(s: ImuInput): [number, number, number] | null {
    if (s.ax === undefined || s.ay === undefined || s.az === undefined) return null;
    const a: [number, number, number] = [s.ax, s.ay, s.az];
    if (s.peakG < CALM_G) {
      const g = this.gravity;
      this.gravity = g ? [g[0] + (a[0] - g[0]) * GRAVITY_ALPHA, g[1] + (a[1] - g[1]) * GRAVITY_ALPHA, g[2] + (a[2] - g[2]) * GRAVITY_ALPHA] : a;
      return null;
    }
    if (!this.gravity) return null;
    const d: [number, number, number] = [a[0] - this.gravity[0], a[1] - this.gravity[1], a[2] - this.gravity[2]];
    const len = Math.hypot(d[0], d[1], d[2]);
    return len < 0.5 ? null : [d[0] / len, d[1] / len, d[2] / len];
  }
}
