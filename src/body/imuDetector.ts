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
}

export const DEFAULT_IMU_CONFIG: ImuConfig = { thresholdG: 2.5, cooldownMs: 700, directThresholdG: 3.5, directEnabled: true };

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
}

export interface ImuInput {
  /** 時刻(ms)。単調増加していればよい */
  t: number;
  /** 直近の窓での、動的加速度の大きさの最大値(G) */
  peakG: number;
}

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

  constructor(config: ImuConfig) {
    this.config = config;
  }

  /** 確定待ちの振りがあるか(UI表示用) */
  get pending(): boolean {
    return this.candidate !== null;
  }

  update(s: ImuInput): ThrowEvent | null {
    const thr = this.config.thresholdG;
    if (!this.armed && s.peakG < thr * REARM_RATIO) this.armed = true;

    if (this.candidate) {
      if (s.peakG > this.candidate.peak) this.candidate.peak = s.peakG;
      const settled = s.peakG < this.candidate.peak * SETTLE_RATIO;
      if (settled || s.t - this.candidate.startT >= MAX_CANDIDATE_MS) return this.fire(s.t);
      return null;
    }
    if (this.armed && s.peakG >= thr && s.t - this.lastEventT >= this.config.cooldownMs) {
      this.candidate = { startT: s.t, peak: s.peakG };
    }
    return null;
  }

  /** 開発用の疑似入力(M5がなくても、エディタ側とのつなぎ込みを試せるように) */
  simulate(t: number, strength = 0.5): ThrowEvent {
    this.lastEventT = t;
    return { strength, peakG: this.config.thresholdG * (1 + strength * 2), t };
  }

  private fire(t: number): ThrowEvent {
    const peak = this.candidate!.peak;
    this.candidate = null;
    this.armed = false;
    this.lastEventT = t;
    const strength = Math.min(1, Math.max(0, (peak / this.config.thresholdG - 1) / 2));
    return { strength, peakG: peak, t };
  }
}
