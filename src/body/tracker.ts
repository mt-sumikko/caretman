import { FilesetResolver } from '@mediapipe/tasks-vision';
import type { FrameInput, Point } from './throwDetector';

/**
 * 姿勢推定・手の検出の共通の形。main.ts はどちらのモードでも同じように扱える。
 * wasm とモデルは public/body/mediapipe/ から自前で配信する(CDNなし → ネットが切れても動く)。
 * 映像は端末の中で処理するだけで、どこにも送らない。
 */
export const MEDIAPIPE_BASE = `${import.meta.env.BASE_URL}body/mediapipe`;

export const loadFileset = () => FilesetResolver.forVisionTasks(`${MEDIAPIPE_BASE}/wasm`);

/** 映像の上に重ねる骨格(ピクセル座標) */
export interface Overlay {
  lines: Point[][];
  dots: { p: Point; color: string }[];
}

export interface TrackResult {
  input: FrameInput;
  /** 人(手)が映っているか */
  found: boolean;
  overlay: Overlay;
}

export interface Tracker {
  /** 実際に使われている計算方式(GPU が使えない環境では CPU になる) */
  readonly delegate: 'GPU' | 'CPU';
  track(video: HTMLVideoElement, t: number): TrackResult;
  close(): void;
}

/** GPUで作って、だめならCPUで作り直す */
export async function createWithFallback<T>(make: (d: 'GPU' | 'CPU') => Promise<T>): Promise<{ value: T; delegate: 'GPU' | 'CPU' }> {
  try {
    return { value: await make('GPU'), delegate: 'GPU' };
  } catch {
    return { value: await make('CPU'), delegate: 'CPU' };
  }
}
