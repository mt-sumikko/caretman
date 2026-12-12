/**
 * 投げ検出のしきい値。開発用UI(devPanel.ts)で動かして、localStorage に覚えておく。
 * 速さの単位は「肩幅/秒」。肩幅で割ってあるので、カメラとの距離が変わっても同じ値で使える。
 */
export interface DetectorConfig {
  /** この速さ(肩幅/秒)を超えたら「振っている」とみなす */
  speedThreshold: number;
  /** 速さがしきい値を超え続けるべき最短の時間(ms)。1フレームのノイズ除去 */
  minSwingMs: number;
  /** 判定してから次に判定するまでの休み(ms)。1回の振りが2回に数えられないように */
  cooldownMs: number;
  /** 手首・肩のこの信頼度(0〜1)より低いフレームは使わない */
  minVisibility: number;
  /** 肩幅が画面幅のこの割合より小さいときは、遠すぎて精度が出ないので見ない */
  minShoulderFrac: number;
  /** 速さのなめらかさ(0〜1)。大きいほど反応が速く、ノイズも拾う */
  smoothing: number;
}

export const DEFAULT_CONFIG: DetectorConfig = {
  speedThreshold: 10,
  minSwingMs: 40,
  cooldownMs: 700,
  minVisibility: 0.5,
  minShoulderFrac: 0.08,
  smoothing: 0.6,
};

/** スライダーの定義(範囲・刻み・ラベル)。UIはここから作る */
export const CONFIG_FIELDS: { key: keyof DetectorConfig; label: string; min: number; max: number; step: number }[] = [
  { key: 'speedThreshold', label: '速さのしきい値 (肩幅/秒)', min: 2, max: 40, step: 0.5 },
  { key: 'minSwingMs', label: '最短の振り時間 (ms)', min: 0, max: 200, step: 5 },
  { key: 'cooldownMs', label: 'クールダウン (ms)', min: 100, max: 2000, step: 50 },
  { key: 'minVisibility', label: '手首・肩の信頼度の下限', min: 0, max: 1, step: 0.05 },
  { key: 'minShoulderFrac', label: '肩幅の下限 (画面幅比)', min: 0.02, max: 0.3, step: 0.01 },
  { key: 'smoothing', label: 'なめらかさ (大=敏感)', min: 0.1, max: 1, step: 0.05 },
];

const STORAGE_KEY = 'caretman:body:detector';

export function loadConfig(): DetectorConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<DetectorConfig>) };
  } catch {
    // 壊れた値・localStorage不可なら初期値
  }
  return { ...DEFAULT_CONFIG };
}

export function saveConfig(c: DetectorConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
  } catch {
    // 保存できなくても今回は使える
  }
}
