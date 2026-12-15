/**
 * 投げ検出のしきい値。開発用UI(devPanel.ts)で動かして、モードごとに localStorage へ覚えておく。
 * 速さの単位は「基準の長さ/秒」。基準の長さは、手モードなら手のひらの長さ、体モードなら肩幅。
 * 基準で割ってあるので、カメラとの距離が変わっても同じ値で使える。
 */
export type Mode = 'hand' | 'pose';

export interface DetectorConfig {
  /** この速さ(基準の長さ/秒)を超えたら「振っている」とみなす */
  speedThreshold: number;
  /** 速さがしきい値を超え続けるべき最短の時間(ms)。1フレームのノイズ除去 */
  minSwingMs: number;
  /** 判定してから次に判定するまでの休み(ms)。1回の振りが2回に数えられないように */
  cooldownMs: number;
  /** 検出の信頼度(0〜1)がこれより低いフレームは使わない */
  minVisibility: number;
  /** 基準の長さが画面幅のこの割合より小さいときは、遠すぎて精度が出ないので見ない */
  minScaleFrac: number;
  /** 速さのなめらかさ(0〜1)。大きいほど反応が速く、ノイズも拾う */
  smoothing: number;
  /** 振りの始点から終点までの移動が、基準長のこの倍率以上であること。1フレームの追跡のブレを弾く */
  minTravel: number;
  /** 振りの向きが「画面の右上」とどれだけ近いか(cos)。-1なら向きを問わない、0.5なら±60度まで */
  minDirectionCos: number;
}

export const DEFAULTS: Record<Mode, DetectorConfig> = {
  hand: {
    speedThreshold: 14,
    minSwingMs: 30,
    cooldownMs: 700,
    minVisibility: 0.5,
    minScaleFrac: 0.05,
    smoothing: 0.6,
    minDirectionCos: 0.3,
    minTravel: 1.2,
  },
  pose: {
    speedThreshold: 10,
    minSwingMs: 40,
    cooldownMs: 700,
    minVisibility: 0.5,
    minScaleFrac: 0.08,
    smoothing: 0.6,
    minDirectionCos: -1,
    minTravel: 1,
  },
};

/** スライダーの定義(範囲・刻み・ラベル)。UIはここから作る */
export const CONFIG_FIELDS: { key: keyof DetectorConfig; label: string; min: number; max: number; step: number }[] = [
  { key: 'speedThreshold', label: '速さのしきい値 (基準長/秒)', min: 2, max: 60, step: 0.5 },
  { key: 'minDirectionCos', label: '向き: 右上との近さ (-1=問わない)', min: -1, max: 0.95, step: 0.05 },
  { key: 'minTravel', label: '最短の移動距離 (基準長の倍)', min: 0, max: 4, step: 0.1 },
  { key: 'minSwingMs', label: '最短の振り時間 (ms)', min: 0, max: 200, step: 5 },
  { key: 'cooldownMs', label: 'クールダウン (ms)', min: 100, max: 2000, step: 50 },
  { key: 'minVisibility', label: '検出の信頼度の下限', min: 0, max: 1, step: 0.05 },
  { key: 'minScaleFrac', label: '基準長の下限 (画面幅比)', min: 0.02, max: 0.3, step: 0.01 },
  { key: 'smoothing', label: 'なめらかさ (大=敏感)', min: 0.1, max: 1, step: 0.05 },
];

const MODE_KEY = 'caretman:body:mode';
const configKey = (m: Mode) => `caretman:body:detector:${m}`;

export function loadMode(): Mode {
  try {
    const q = new URLSearchParams(location.search).get('mode');
    if (q === 'hand' || q === 'pose') return q;
    const v = localStorage.getItem(MODE_KEY);
    if (v === 'hand' || v === 'pose') return v;
  } catch {
    // localStorage不可なら初期値
  }
  return 'hand';
}

export function saveMode(m: Mode): void {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    // 保存できなくても今回は使える
  }
}

export function loadConfig(mode: Mode): DetectorConfig {
  try {
    const raw = localStorage.getItem(configKey(mode));
    if (raw) return { ...DEFAULTS[mode], ...(JSON.parse(raw) as Partial<DetectorConfig>) };
  } catch {
    // 壊れた値・localStorage不可なら初期値
  }
  return { ...DEFAULTS[mode] };
}

export function saveConfig(mode: Mode, c: DetectorConfig): void {
  try {
    localStorage.setItem(configKey(mode), JSON.stringify(c));
  } catch {
    // 保存できなくても今回は使える
  }
}
