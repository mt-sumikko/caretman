import { FilesetResolver, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { ArmSample, FrameInput } from './throwDetector';

/**
 * 姿勢推定(MediaPipe PoseLandmarker)のラッパー。
 * wasm とモデルは public/body/mediapipe/ から自前で配信する(CDNなし → ネットが切れても動く)。
 * 映像は端末の中で処理するだけで、どこにも送らない。
 */

const BASE = `${import.meta.env.BASE_URL}body/mediapipe`;

// MediaPipe Pose のランドマーク番号(left/right は「人物から見て」)
export const LM = { leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16 } as const;

export class PoseTracker {
  private landmarker: PoseLandmarker;
  /** 実際に使われている計算方式(GPU が使えない環境では CPU になる) */
  readonly delegate: 'GPU' | 'CPU';

  private constructor(landmarker: PoseLandmarker, delegate: 'GPU' | 'CPU') {
    this.landmarker = landmarker;
    this.delegate = delegate;
  }

  static async create(): Promise<PoseTracker> {
    const fileset = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const make = (delegate: 'GPU' | 'CPU') =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${BASE}/pose_landmarker_lite.task`, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      });
    try {
      return new PoseTracker(await make('GPU'), 'GPU');
    } catch {
      return new PoseTracker(await make('CPU'), 'CPU');
    }
  }

  /** 1フレーム推定する。人が映っていなければ null */
  detect(video: HTMLVideoElement, t: number): NormalizedLandmark[] | null {
    const r = this.landmarker.detectForVideo(video, t);
    return r.landmarks[0] ?? null;
  }

  close(): void {
    this.landmarker.close();
  }
}

/** ランドマーク(0〜1の正規化座標)を、検出器に渡すピクセル座標の入力に直す */
export function toFrameInput(lm: NormalizedLandmark[] | null, w: number, h: number, t: number): FrameInput {
  const px = (i: number) => ({ x: lm![i].x * w, y: lm![i].y * h });
  const vis = (i: number) => lm![i].visibility ?? 0;
  const arm = (shoulder: number, wrist: number): ArmSample => ({
    wrist: px(wrist),
    shoulder: px(shoulder),
    wristVisibility: vis(wrist),
    shoulderVisibility: vis(shoulder),
  });
  if (!lm) return { t, frameWidth: w, left: null, right: null, shoulderWidth: null };
  const ls = px(LM.leftShoulder);
  const rs = px(LM.rightShoulder);
  const both = vis(LM.leftShoulder) > 0 && vis(LM.rightShoulder) > 0;
  return {
    t,
    frameWidth: w,
    left: arm(LM.leftShoulder, LM.leftWrist),
    right: arm(LM.rightShoulder, LM.rightWrist),
    shoulderWidth: both ? Math.hypot(ls.x - rs.x, ls.y - rs.y) : null,
  };
}
