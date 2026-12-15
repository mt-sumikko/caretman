import type { DetectorConfig } from './detectorConfig';

/**
 * 振り抜き検出。映像やDOMには依存せず、「フレームごとの追跡点(手のひら中心 or 手首)の座標」だけを受け取る。
 * (録画した座標列で、同じ入力から同じ結果が出るのでテスト・しきい値調整がしやすい)
 *
 * 考え方: 「直近 0.12〜0.45秒の間に、追跡点が正味でどれだけ動いたか」で判定する。
 * 窓の始点から現在までの距離 ÷ 時間 を速さとし(基準の長さで割る)、速さ・移動距離・向きの3条件がそろったら「投げた」。
 * 瞬間の速さではなく正味の移動を見るので、追跡のブレ(行って戻る)は打ち消され、速さがギザギザの払いも拾える。
 * 手の検出が途中で途切れても、時間で数えるので影響しない。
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

/** 判定に使う時間の窓(ms)。短い鋭い払いから、スーッと大きく払う動きまでを拾う */
const WINDOWS_MS = [120, 200, 300, 450];
/** 窓の実際の長さが、狙いの長さのこの割合に満たないものは使わない(サンプルが足りない) */
const MIN_SPAN_RATIO = 0.6;
/** これ以上途切れたら、動きの履歴を捨てる(復帰直後の「瞬間移動」を速さと誤認しないため) */
const MAX_GAP_MS = 150;
const HISTORY_MS = 500;
/** 条件を満たしてから、速さがピークから落ち始める(この割合を下回る)か、この時間が過ぎたら確定する */
const SETTLE_RATIO = 0.8;
const MAX_CANDIDATE_MS = 120;
/** 向きで見送ったログを、続けて出さない間隔(ms) */
const REJECT_HOLD_MS = 400;
/** 一度検出したあと、速さがしきい値のこの割合を下回るまでは次の検出をしない(同じ振りの二重検出防止) */
const REARM_RATIO = 0.5;

interface Sample {
  t: number;
  pos: Point;
}

/** ある窓での計測結果 */
interface Measure {
  /** 窓の中の正味の速さ(基準長/秒) */
  speed: number;
  /** 正味の移動距離(基準長の倍数) */
  travel: number;
  cos: number;
  arrow: string;
  from: Point;
  to: Point;
  spanMs: number;
}

interface ArmState {
  samples: Sample[];
  lostSince: number | null;
  /** 条件を満たして、確定を待っている振り */
  candidate: { startT: number; best: Measure } | null;
  armed: boolean;
  lastRejectT: number;
}

const newArm = (): ArmState => ({ samples: [], lostSince: null, candidate: null, armed: true, lastRejectT: -Infinity });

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

  /** 直近の履歴から、いちばん速い窓の計測結果を返す(向きは問わない) */
  private measure(arm: ArmState, now: number, scale: number): Measure | null {
    const cur = arm.samples[arm.samples.length - 1];
    let best: Measure | null = null;
    for (const w of WINDOWS_MS) {
      // 窓の始点: now - w 以降でいちばん古いサンプル
      const ref = arm.samples.find((p) => p.t >= now - w);
      if (!ref) continue;
      const span = now - ref.t;
      if (span < w * MIN_SPAN_RATIO) continue;
      const dist = Math.hypot(cur.pos.x - ref.pos.x, cur.pos.y - ref.pos.y);
      const travel = dist / scale;
      const speed = travel / (span / 1000);
      if (!best || speed > best.speed) {
        best = {
          speed,
          travel,
          cos: directionCos(ref.pos, cur.pos),
          arrow: arrowOf(ref.pos, cur.pos),
          from: ref.pos,
          to: cur.pos,
          spanMs: span,
        };
      }
    }
    return best;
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
        if (arm.lostSince === null) arm.lostSince = f.t;
        if (f.t - arm.lostSince > MAX_GAP_MS) {
          // 長く途切れた。確定待ちの振りがあれば、条件は満たしていたのでここで確定する
          if (arm.candidate) this.fire(result, side, arm.candidate.best, f.t, arm);
          this.arms[side] = newArm();
        }
        result.swinging[side] = arm.candidate !== null;
        continue;
      }
      arm.lostSince = null;

      arm.samples.push({ t: f.t, pos: s.pos });
      while (arm.samples.length && arm.samples[0].t < f.t - HISTORY_MS) arm.samples.shift();

      const m = this.measure(arm, f.t, s.scale);
      result.speed[side] = m ? m.speed : 0;
      if (!m) continue;

      if (!arm.armed && m.speed < c.speedThreshold * REARM_RATIO) arm.armed = true;
      const passes = m.speed >= c.speedThreshold && m.travel >= c.minTravel;

      if (arm.candidate) {
        if (passes && m.cos >= c.minDirectionCos && m.speed > arm.candidate.best.speed) arm.candidate.best = m;
        const settled = m.speed < arm.candidate.best.speed * SETTLE_RATIO;
        if (settled || f.t - arm.candidate.startT >= MAX_CANDIDATE_MS) this.fire(result, side, arm.candidate.best, f.t, arm);
      } else if (arm.armed && passes) {
        if (m.cos >= c.minDirectionCos) {
          if (f.t - this.lastEventT >= c.cooldownMs) arm.candidate = { startT: f.t, best: m };
        } else if (f.t - arm.lastRejectT >= REJECT_HOLD_MS) {
          // 速さも移動も足りているのに、向きが違う(戻しの動きなど)。調整の手がかりとしてUIに出す
          arm.lastRejectT = f.t;
          result.rejected = {
            side,
            peakSpeed: m.speed,
            directionCos: m.cos,
            arrow: m.arrow,
            from: m.from,
            to: m.to,
            reason: 'direction',
            durationMs: m.spanMs,
            travel: m.travel,
          };
        }
      }
      result.swinging[side] = arm.candidate !== null || m.speed >= c.speedThreshold;
    }
    return result;
  }

  private fire(result: FrameResult, side: Side, m: Measure, t: number, arm: ArmState): void {
    arm.candidate = null;
    arm.armed = false;
    this.lastEventT = t;
    const strength = Math.min(1, Math.max(0, (m.speed / this.config.speedThreshold - 1) / 2));
    result.event = { side, peakSpeed: m.speed, strength, directionCos: m.cos, arrow: m.arrow, from: m.from, to: m.to, t };
  }
}
