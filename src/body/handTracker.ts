import { HandLandmarker } from '@mediapipe/tasks-vision';
import { createWithFallback, loadFileset, MEDIAPIPE_BASE, type Tracker, type TrackResult } from './tracker';
import type { Side, Track } from './throwDetector';

/**
 * 手モード: 手の検出(MediaPipe HandLandmarker)。座ったままキーボードの前で、手を払う動きを見る。
 * 追跡点は「手のひらの中心(中指の付け根)」、基準の長さは「手首〜中指の付け根」(手のひらの長さ)。
 * 指先ではなく手のひらを見るのは、指先は握り・開きだけでも速く動いてしまうため。
 */

const WRIST = 0;
const MIDDLE_MCP = 9;
// 手の骨格の線(親指〜小指と手のひら)。映像の上に重ねて見せるだけ
const HAND_LINES = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [0, 9, 10, 11, 12],
  [0, 13, 14, 15, 16],
  [0, 17, 18, 19, 20],
  [5, 9, 13, 17],
];
const COLOR: Record<Side, string> = { left: '#2a7de1', right: '#e1572a' };

export class HandTracker implements Tracker {
  private landmarker: HandLandmarker;
  readonly delegate: 'GPU' | 'CPU';

  private constructor(landmarker: HandLandmarker, delegate: 'GPU' | 'CPU') {
    this.landmarker = landmarker;
    this.delegate = delegate;
  }

  static async create(): Promise<HandTracker> {
    const fileset = await loadFileset();
    const { value, delegate } = await createWithFallback((d) =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${MEDIAPIPE_BASE}/hand_landmarker.task`, delegate: d },
        runningMode: 'VIDEO',
        numHands: 2,
      }),
    );
    return new HandTracker(value, delegate);
  }

  track(video: HTMLVideoElement, t: number): TrackResult {
    const w = video.videoWidth;
    const h = video.videoHeight;
    const r = this.landmarker.detectForVideo(video, t);
    const out: TrackResult = { input: { t, frameWidth: w, left: null, right: null }, found: r.landmarks.length > 0, overlay: { lines: [], dots: [] } };

    r.landmarks.forEach((lm, i) => {
      const cat = r.handedness[i]?.[0];
      // MediaPipe は「鏡像の映像」を前提にラベルを付ける。反転していない映像では、ラベルが人物の左右と逆になる
      const side: Side = cat?.categoryName === 'Left' ? 'right' : 'left';
      const px = (k: number) => ({ x: lm[k].x * w, y: lm[k].y * h });
      const palm = px(MIDDLE_MCP);
      const wrist = px(WRIST);
      const track: Track = { pos: palm, scale: Math.hypot(palm.x - wrist.x, palm.y - wrist.y), visibility: cat?.score ?? 0 };
      // 同じ側に2つ検出されたら、信頼度が高いほうを使う
      const cur = out.input[side];
      if (!cur || track.visibility > cur.visibility) out.input[side] = track;
      for (const line of HAND_LINES) out.overlay.lines.push(line.map(px));
      out.overlay.dots.push({ p: palm, color: COLOR[side] });
    });
    return out;
  }

  close(): void {
    this.landmarker.close();
  }
}
