import type { DetectorConfig } from './detectorConfig';

/**
 * 振り抜き検出。映像やDOMには依存せず、「フレームごとの追跡点(手のひら中心 or 手首)の座標」だけを受け取る。
 * (録画した座標列で、同じ入力から同じ結果が出るのでテスト・しきい値調整がしやすい)
 *
 * 考え方: 追跡点の速さ(基準の長さで割った値)を左右別々に見て、しきい値を超えている間のピークを覚えておき、
 * 速さが落ち着いた時点で、向きの条件を満たしていれば「投げた」と判定する
 * (投げの手を離す瞬間はピークの直後なので、体感のズレは小さい)。
 */

export interface Point {
  x: number;
  y: number;
}

/** 追跡する1点(片側)。座標は画像のピクセル単位(縦横比がゆがまないよう、正規化座標ではなくピクセルで渡す) */
export interface Track {
  pos: Point;
  /** 速さを割る「基準の長さ」(px)。手モード: 手のひらの長さ / 体モード: 肩幅 */
  scale: number;
  /** 検出の信頼度 0〜1 */
  visibility: number;
}

export interface FrameInput {
  /** ミリ秒 */
  t: number;
  /** 画像の幅(px)。基準長の下限判定に使う */
  frameWidth: number;
  /** 人物から見て左・右。見えていなければ null */
  left: Track | null;
  right: Track | null;
}

export type Side = 'left' | 'right';

export interface ThrowEvent {
  side: Side;
  /** 振りのピーク速度(基準長/秒) */
  peakSpeed: number;
  /** 0〜1。しきい値ちょうどで0、しきい値の3倍で1(エディタ側の飛距離・音量に使う想定) */
  strength: number;
  /** 振りの向きと「画面の右上」の近さ(cos)。1に近いほど右上 */
  directionCos: number;
  t: number;
}

/** 速さは足りたが、向きの条件で見送った振り(調整の手がかりとしてUIに出す) */
export interface RejectedSwing {
  side: Side;
  peakSpeed: number;
  directionCos: number;
}

/** 開発用UIのグラフ・表示のための、フレームごとの状態 */
export interface FrameResult {
  /** なめらか化後の速さ(基準長/秒)。計測できなかった時は null */
  speed: Record<Side, number | null>;
  /** 今「振っている」途中か */
  swinging: Record<Side, boolean>;
  event: ThrowEvent | null;
  rejected: RejectedSwing | null;
}

interface ArmState {
  prev: Point | null;
  prevT: number;
  speed: number;
  swingStart: number | null;
  startPos: Point | null;
  peakPos: Point | null;
  peak: number;
}

const newArm = (): ArmState => ({
  prev: null,
  prevT: 0,
  speed: 0,
  swingStart: null,
  startPos: null,
  peakPos: null,
  peak: 0,
});

/** しきい値のこの割合まで速さが落ちたら「振りが終わった」とみなす(チャタリング防止のヒステリシス) */
const RELEASE_RATIO = 0.6;
/** これより長く続く「振り」は投げではない(ゆっくり大きく動かしているだけ) */
const MAX_SWING_MS = 600;
/** フレーム間隔がこれを超えたら、間が空きすぎて速さが信用できないので捨てる */
const MAX_GAP_MS = 150;

/**
 * 振りの向きと「画面の右上」の近さ(cos)。
 * 画面は鏡のように左右反転して見せているので、カメラ座標では x が減る向きが画面の右。y は下が正なので、上は y が減る向き。
 */
export function directionCos(from: Point, to: Point): number {
  const dx = -(to.x - from.x);
  const dy = -(to.y - from.y);
  const len = Math.hypot(dx, dy);
  if (len === 0) return 0;
  return (dx + dy) / (len * Math.SQRT2);
}

export class ThrowDetector {
  config: DetectorConfig;
  private arms: Record<Side, ArmState> = { left: newArm(), right: newArm() };
  private lastEventT = -Infinity;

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
      rejected: null,
    };
    const c = this.config;

    for (const side of ['left', 'right'] as const) {
      const s = f[side];
      const arm = this.arms[side];
      const usable = s !== null && s.visibility >= c.minVisibility && s.scale >= f.frameWidth * c.minScaleFrac;

      if (!usable || !s) {
        // 見失ったら状態を捨てる(復帰直後の「瞬間移動」を速さと誤認しないため)
        this.arms[side] = newArm();
        continue;
      }

      const before = arm.prev;
      const dt = f.t - arm.prevT;
      if (before && dt > 0 && dt <= MAX_GAP_MS) {
        const dist = Math.hypot(s.pos.x - before.x, s.pos.y - before.y);
        const raw = dist / s.scale / (dt / 1000);
        arm.speed = arm.speed + (raw - arm.speed) * c.smoothing;
      } else {
        arm.speed = 0;
        arm.swingStart = null;
        arm.peak = 0;
      }
      arm.prev = s.pos;
      arm.prevT = f.t;
      result.speed[side] = arm.speed;

      if (arm.swingStart === null) {
        if (arm.speed >= c.speedThreshold) {
          arm.swingStart = f.t;
          arm.startPos = before ?? s.pos;
          arm.peak = arm.speed;
          arm.peakPos = s.pos;
        }
      } else {
        if (arm.speed > arm.peak) {
          arm.peak = arm.speed;
          arm.peakPos = s.pos;
        }
        const dur = f.t - arm.swingStart;
        if (dur > MAX_SWING_MS) {
          // 長すぎる振りは無効。速さが落ち着くまで次の振りも数えない
          if (arm.speed < c.speedThreshold * RELEASE_RATIO) arm.swingStart = null;
          arm.peak = 0;
        } else if (arm.speed < c.speedThreshold * RELEASE_RATIO) {
          if (dur >= c.minSwingMs && f.t - this.lastEventT >= c.cooldownMs && arm.startPos && arm.peakPos) {
            const cos = directionCos(arm.startPos, arm.peakPos);
            if (cos >= c.minDirectionCos) {
              this.lastEventT = f.t;
              const strength = Math.min(1, Math.max(0, (arm.peak / c.speedThreshold - 1) / 2));
              result.event = { side, peakSpeed: arm.peak, strength, directionCos: cos, t: f.t };
            } else {
              result.rejected = { side, peakSpeed: arm.peak, directionCos: cos };
            }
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
