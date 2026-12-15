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
  /** 画面で見えている向き(↗など)。「右上に払ったのに↙と出る」ような食い違いを見つけるため */
  arrow: string;
  /** 振りの始点と終点(カメラ座標)。映像に重ねて、検出した動きを目で確かめるために使う */
  from: Point;
  to: Point;
  t: number;
}

/** 速さは足りたが、向きの条件で見送った振り(調整の手がかりとしてUIに出す) */
export interface RejectedSwing {
  side: Side;
  peakSpeed: number;
  directionCos: number;
  arrow: string;
  from: Point;
  to: Point;
  /** 見送った理由 */
  reason: 'direction' | 'short' | 'long' | 'travel' | 'lost';
  /** 振りの移動距離(基準長に対する倍率) */
  travel: number;
  /** 振りの長さ(ms) */
  durationMs: number;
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
  peak: number;
  /** 直前フレームの移動量(向きの反転=往復の折り返しを見つけるため) */
  prevMove: Point | null;
  /** 見失い始めた時刻。見えている間は null */
  lostSince: number | null;
}

const newArm = (): ArmState => ({
  prev: null,
  prevT: 0,
  speed: 0,
  swingStart: null,
  startPos: null,
  peak: 0,
  prevMove: null,
  lostSince: null,
});

/** しきい値のこの割合以上の速さの間を「1回の振り」として数える(始まりも終わりもこの速さ) */
const LOW_RATIO = 0.5;
/** これより長く続く「振り」は投げではない(ゆっくり大きく動かしているだけ) */
const MAX_SWING_MS = 600;
/** 折り返しの判定に使う、1フレームの最小の移動量(基準長に対する割合)。これ未満は手ぶれとして無視する */
const MIN_TURN_MOVE = 0.1;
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

const ARROWS = ['→', '↗', '↑', '↖', '←', '↙', '↓', '↘'];
/** 画面(鏡像)で見て、from→to がどちら向きか。directionCos と同じ座標の約束 */
export function arrowOf(from: Point, to: Point): string {
  const dx = -(to.x - from.x);
  const dy = -(to.y - from.y);
  if (dx === 0 && dy === 0) return '・';
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI; // 0=右, 90=上
  return ARROWS[Math.round(((deg + 360) % 360) / 45) % 8];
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
        // 速い動きでは、手の検出が数フレーム途切れやすい。短い途切れ(MAX_GAP_MS以内)は振りを消さず、
        // 復帰したときに「途切れた間の移動 ÷ 経過時間」を速さとして続きから数える。
        // 長く途切れたら状態を捨てる(復帰直後の「瞬間移動」を速さと誤認しないため)
        if (arm.lostSince === null) arm.lostSince = f.t;
        if (f.t - arm.lostSince > MAX_GAP_MS) {
          if (arm.swingStart !== null && arm.startPos && arm.prev && arm.peak >= c.speedThreshold) {
            // 振りの途中で見失ったまま戻らなかった。理由が分かるようにログに残す
            const end = arm.prev;
            result.rejected = {
              side,
              peakSpeed: arm.peak,
              directionCos: directionCos(arm.startPos, end),
              arrow: arrowOf(arm.startPos, end),
              from: arm.startPos,
              to: end,
              reason: 'lost',
              durationMs: arm.prevT - arm.swingStart,
              travel: 0,
            };
          }
          this.arms[side] = newArm();
        }
        result.swinging[side] = arm.swingStart !== null;
        continue;
      }
      arm.lostSince = null;

      const before = arm.prev;
      const dt = f.t - arm.prevT;
      let move: Point | null = null;
      if (before && dt > 0 && dt <= MAX_GAP_MS) {
        move = { x: s.pos.x - before.x, y: s.pos.y - before.y };
        const raw = Math.hypot(move.x, move.y) / s.scale / (dt / 1000);
        arm.speed = arm.speed + (raw - arm.speed) * c.smoothing;
      } else {
        arm.speed = 0;
        arm.swingStart = null;
        arm.peak = 0;
      }
      arm.prev = s.pos;
      arm.prevT = f.t;
      result.speed[side] = arm.speed;

      // 往復(払って、戻す)の折り返し: 動く向きが逆になったら、そこで1回の振りを区切る。
      // 区切らないと、往路と復路が1つの長い振りにつながって、向きの判定が崩れるため
      const turned =
        arm.swingStart !== null &&
        move !== null &&
        arm.prevMove !== null &&
        Math.hypot(move.x, move.y) >= s.scale * MIN_TURN_MOVE &&
        Math.hypot(arm.prevMove.x, arm.prevMove.y) >= s.scale * MIN_TURN_MOVE &&
        move.x * arm.prevMove.x + move.y * arm.prevMove.y < 0;
      arm.prevMove = move;

      const low = c.speedThreshold * LOW_RATIO;
      const begin = (): void => {
        arm.swingStart = f.t;
        arm.startPos = before ?? s.pos;
        arm.peak = arm.speed;
      };

      if (arm.swingStart === null) {
        // 振りの開始は、しきい値の半分の速さから数える(加速の最初から含めて、長さと向きを安定させる)
        if (arm.speed >= low) begin();
      } else {
        if (arm.speed > arm.peak && !turned) arm.peak = arm.speed;
        const dur = f.t - arm.swingStart;
        const settled = arm.speed < low;
        if (dur > MAX_SWING_MS && !settled) {
          // 長すぎる振りは投げではない。速さが落ち着くまで待つ
          arm.peak = 0;
        } else if (settled || turned) {
          // ピークがしきい値に届いた振りだけを候補にする(届かないものは、ただの動き)
          if (arm.startPos && arm.peak >= c.speedThreshold) {
            const end = s.pos;
            const travel = Math.hypot(end.x - arm.startPos.x, end.y - arm.startPos.y) / s.scale;
            const cos = directionCos(arm.startPos, end);
            const arrow = arrowOf(arm.startPos, end);
            const from = arm.startPos;
            const rej = (reason: RejectedSwing['reason']): RejectedSwing => ({
              side, peakSpeed: arm.peak, directionCos: cos, arrow, from, to: end, reason, durationMs: dur, travel,
            });
            if (dur > MAX_SWING_MS) result.rejected = rej('long');
            else if (dur < c.minSwingMs) result.rejected = rej('short');
            else if (travel < c.minTravel) result.rejected = rej('travel');
            else if (cos < c.minDirectionCos) result.rejected = rej('direction');
            else if (f.t - this.lastEventT >= c.cooldownMs) {
              this.lastEventT = f.t;
              const strength = Math.min(1, Math.max(0, (arm.peak / c.speedThreshold - 1) / 2));
              result.event = { side, peakSpeed: arm.peak, strength, directionCos: cos, arrow, from, to: end, t: f.t };
            }
          }
          arm.swingStart = null;
          arm.peak = 0;
          // 折り返しの直後に、戻しの振りがもう始まっていれば、その場で次の振りとして数え始める
          if (turned && arm.speed >= low) begin();
        }
      }
      result.swinging[side] = arm.swingStart !== null;
    }
    return result;
  }
}
