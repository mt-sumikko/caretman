import type { DetectorConfig } from './detectorConfig';

/**
 * 腕の振り抜き検出。映像やDOMには依存せず、「フレームごとの手首・肩の座標」だけを受け取る。
 * (録画した座標列で、同じ入力から同じ結果が出るのでテスト・しきい値調整がしやすい)
 *
 * 考え方: 手首の速さ(肩幅で割った値)を左右別々に見て、しきい値を超えている間のピークを覚えておき、
 * 速さが落ち着いた時点で「投げた」と判定する(投げの手を離す瞬間はピークの直後なので、体感のズレは小さい)。
 */

export interface Point {
  x: number;
  y: number;
}

/** 1フレーム分の入力。座標は画像のピクセル単位(縦横比がゆがまないよう、正規化座標ではなくピクセルで渡す) */
export interface ArmSample {
  wrist: Point;
  shoulder: Point;
  wristVisibility: number;
  shoulderVisibility: number;
}

export interface FrameInput {
  /** ミリ秒 */
  t: number;
  /** 画像の幅(px)。肩幅の下限判定に使う */
  frameWidth: number;
  /** 人物から見て左・右の腕。見えていなければ null */
  left: ArmSample | null;
  right: ArmSample | null;
  /** 肩幅(px)。両肩が見えていない時は null */
  shoulderWidth: number | null;
}

export type Side = 'left' | 'right';

export interface ThrowEvent {
  side: Side;
  /** 振りのピーク速度(肩幅/秒) */
  peakSpeed: number;
  /** 0〜1。しきい値ちょうどで0、しきい値の3倍で1(エディタ側の飛距離・音量に使う想定) */
  strength: number;
  t: number;
}

/** 開発用UIのグラフ・表示のための、フレームごとの状態 */
export interface FrameResult {
  /** なめらか化後の速さ(肩幅/秒)。計測できなかった時は null */
  speed: Record<Side, number | null>;
  /** 今「振っている」途中か */
  swinging: Record<Side, boolean>;
  event: ThrowEvent | null;
}

interface ArmState {
  prev: Point | null;
  prevT: number;
  speed: number;
  swingStart: number | null;
  peak: number;
}

const newArm = (): ArmState => ({ prev: null, prevT: 0, speed: 0, swingStart: null, peak: 0 });

/** しきい値のこの割合まで速さが落ちたら「振りが終わった」とみなす(チャタリング防止のヒステリシス) */
const RELEASE_RATIO = 0.6;
/** これより長く続く「振り」は投げではない(ゆっくり大きく動かしているだけ) */
const MAX_SWING_MS = 600;
/** フレーム間隔がこれを超えたら、間が空きすぎて速さが信用できないので捨てる */
const MAX_GAP_MS = 150;

export class ThrowDetector {
  private arms: Record<Side, ArmState> = { left: newArm(), right: newArm() };
  private lastEventT = -Infinity;

  config: DetectorConfig;

  constructor(config: DetectorConfig) {
    this.config = config;
  }

  reset(): void {
    this.arms = { left: newArm(), right: newArm() };
  }

  update(f: FrameInput): FrameResult {
    const result: FrameResult = {
      speed: { left: null, right: null },
      swinging: { left: false, right: false },
      event: null,
    };
    const c = this.config;
    const tooSmall = f.shoulderWidth === null || f.shoulderWidth < f.frameWidth * c.minShoulderFrac;

    for (const side of ['left', 'right'] as const) {
      const s = f[side];
      const arm = this.arms[side];
      const usable =
        s !== null &&
        !tooSmall &&
        s.wristVisibility >= c.minVisibility &&
        s.shoulderVisibility >= c.minVisibility;

      if (!usable || !s || f.shoulderWidth === null) {
        // 見失ったら状態を捨てる(復帰直後の「瞬間移動」を速さと誤認しないため)
        this.arms[side] = newArm();
        continue;
      }

      const dt = f.t - arm.prevT;
      if (arm.prev && dt > 0 && dt <= MAX_GAP_MS) {
        const dist = Math.hypot(s.wrist.x - arm.prev.x, s.wrist.y - arm.prev.y);
        const raw = dist / f.shoulderWidth / (dt / 1000);
        arm.speed = arm.speed + (raw - arm.speed) * c.smoothing;
      } else {
        arm.speed = 0;
        arm.swingStart = null;
        arm.peak = 0;
      }
      arm.prev = s.wrist;
      arm.prevT = f.t;
      result.speed[side] = arm.speed;

      if (arm.swingStart === null) {
        if (arm.speed >= c.speedThreshold) {
          arm.swingStart = f.t;
          arm.peak = arm.speed;
        }
      } else {
        arm.peak = Math.max(arm.peak, arm.speed);
        const dur = f.t - arm.swingStart;
        if (dur > MAX_SWING_MS) {
          // 長すぎる振りは無効。速さが落ち着くまで次の振りも数えない
          if (arm.speed < c.speedThreshold * RELEASE_RATIO) arm.swingStart = null;
          arm.peak = 0;
        } else if (arm.speed < c.speedThreshold * RELEASE_RATIO) {
          if (dur >= c.minSwingMs && f.t - this.lastEventT >= c.cooldownMs) {
            this.lastEventT = f.t;
            const strength = Math.min(1, Math.max(0, (arm.peak / c.speedThreshold - 1) / 2));
            result.event = { side, peakSpeed: arm.peak, strength, t: f.t };
          }
          arm.swingStart = null;
          arm.peak = 0;
        }
      }
      result.swinging[side] = arm.swingStart !== null;
    }
    return result;
  }
}
