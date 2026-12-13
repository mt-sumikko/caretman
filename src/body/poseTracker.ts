import { PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { createWithFallback, loadFileset, MEDIAPIPE_BASE, type Tracker, type TrackResult } from './tracker';
import type { Track } from './throwDetector';

/** 体モード: 上半身の姿勢推定(MediaPipe PoseLandmarker)。手首の速さを肩幅で割って見る */

// MediaPipe Pose のランドマーク番号(left/right は「人物から見て」)
const LM = { leftShoulder: 11, rightShoulder: 12, leftElbow: 13, rightElbow: 14, leftWrist: 15, rightWrist: 16 } as const;

const COLOR = { left: '#2a7de1', right: '#e1572a' };

export class PoseTracker implements Tracker {
  private landmarker: PoseLandmarker;
  readonly delegate: 'GPU' | 'CPU';

  private constructor(landmarker: PoseLandmarker, delegate: 'GPU' | 'CPU') {
    this.landmarker = landmarker;
    this.delegate = delegate;
  }

  static async create(): Promise<PoseTracker> {
    const fileset = await loadFileset();
    const { value, delegate } = await createWithFallback((d) =>
      PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${MEDIAPIPE_BASE}/pose_landmarker_lite.task`, delegate: d },
        runningMode: 'VIDEO',
        numPoses: 1,
      }),
    );
    return new PoseTracker(value, delegate);
  }

  track(video: HTMLVideoElement, t: number): TrackResult {
    const w = video.videoWidth;
    const h = video.videoHeight;
    const lm = this.landmarker.detectForVideo(video, t).landmarks[0] ?? null;
    if (!lm) {
      return { input: { t, frameWidth: w, left: null, right: null }, found: false, overlay: { lines: [], dots: [] } };
    }
    const px = (i: number) => ({ x: lm[i].x * w, y: lm[i].y * h });
    const vis = (i: number) => lm[i].visibility ?? 0;
    const shoulderWidth = Math.hypot(px(LM.leftShoulder).x - px(LM.rightShoulder).x, px(LM.leftShoulder).y - px(LM.rightShoulder).y);
    const both = vis(LM.leftShoulder) > 0 && vis(LM.rightShoulder) > 0;
    const arm = (shoulder: number, wrist: number): Track | null =>
      both ? { pos: px(wrist), scale: shoulderWidth, visibility: Math.min(vis(wrist), vis(shoulder)) } : null;
    return {
      input: { t, frameWidth: w, left: arm(LM.leftShoulder, LM.leftWrist), right: arm(LM.rightShoulder, LM.rightWrist) },
      found: true,
      overlay: skeleton(lm, w, h),
    };
  }

  close(): void {
    this.landmarker.close();
  }
}

function skeleton(lm: NormalizedLandmark[], w: number, h: number): TrackResult['overlay'] {
  const p = (i: number) => ({ x: lm[i].x * w, y: lm[i].y * h });
  return {
    lines: [[LM.leftWrist, LM.leftElbow, LM.leftShoulder, LM.rightShoulder, LM.rightElbow, LM.rightWrist].map(p)],
    dots: [
      { p: p(LM.leftWrist), color: COLOR.left },
      { p: p(LM.rightWrist), color: COLOR.right },
    ],
  };
}
