import { THROW_RELEASE_PROGRESS } from './pose';

/**
 * このファイルの役割(ざっくり):
 * 消した文字を、棒人間の「放り投げ」に合わせて実際に飛ばして消す演出。
 * 消える文字をその場に複製(<span>)して、Web Animations APIで動かすだけの独立した部品。
 * 1. 溜め: 元の位置で少し持ち上がる(投げ時間の THROW_RELEASE_PROGRESS まで。pose.tsの振り抜き開始と共通の定数)
 * 2. 振り抜き: 右上へ回転しながら放物線で飛ぶ
 * 3. フェード: 飛びながら薄くなり、1秒以内に消える
 */

export interface DeletedText {
  text: string;
  rect: DOMRect;
}

const FLIGHT_MS = 650;
const MAX_LABEL_CHARS = 12; // 範囲選択が長い時は、先頭だけ飛ばして省略する
const MAX_CONCURRENT = 8; // 長押しの連続削除でも、画面上に同時に残る数を抑える

let active = 0;

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** 範囲の文字と位置を控える。改行・空白だけの範囲(や測れない範囲)はnull = 飛ばさない */
export function measureDeleted(range: Range): DeletedText | null {
  const text = range.toString();
  if (!text.trim()) return null;
  const rects = range.getClientRects();
  const rect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;
  return { text, rect };
}

export interface SpawnOptions {
  /** 構え(掴み)を済ませてから投げる時はtrue: 溜めを飛ばして、すぐ飛び出す */
  fromHold?: boolean;
  /** 投げの強さ 0〜1(body+)。大きいほど遠く・速く回って飛ぶ。省略時は従来どおり */
  strength?: number;
}

export function spawnThrownText(
  del: DeletedText,
  throwDuration: number,
  wrap: HTMLElement,
  editor: HTMLElement,
  options: SpawnOptions = {},
): void {
  if (prefersReducedMotion() || active >= MAX_CONCURRENT) return;
  if (typeof Element.prototype.animate !== 'function') return;

  const chars = Array.from(del.text);
  const label = (chars.length > MAX_LABEL_CHARS ? chars.slice(0, MAX_LABEL_CHARS).join('') + '…' : del.text).replace(
    /\s*\n\s*/g,
    ' ',
  );
  const wrapRect = wrap.getBoundingClientRect();
  const cs = getComputedStyle(editor);
  const em = parseFloat(cs.fontSize) || 20;

  const el = document.createElement('span');
  el.className = 'thrown-char';
  el.textContent = label;
  el.setAttribute('aria-hidden', 'true');
  el.style.left = `${del.rect.left - wrapRect.left}px`;
  el.style.top = `${del.rect.top - wrapRect.top}px`;
  el.style.font = cs.font;
  el.style.letterSpacing = cs.letterSpacing;
  el.style.lineHeight = `${del.rect.height}px`;
  wrap.appendChild(el);
  active++;

  const grabMs = options.fromHold ? 0 : throwDuration * THROW_RELEASE_PROGRESS;
  const total = grabMs + FLIGHT_MS;
  const launch = grabMs / total;
  const power = options.strength === undefined ? 1 : 0.8 + options.strength * 1.0; // 弱い振り0.8倍〜強い振り1.8倍
  const dist = ((2 + Math.random() * 1.5) * em + Math.min(4, chars.length) * 0.4 * em) * power;
  const peak = (2.2 + Math.random() * 1.2) * em;
  const spin = (Math.random() < 0.5 ? -1 : 1) * (300 + Math.random() * 300) * power;
  const liftX = -0.1 * em;
  const liftY = -0.3 * em;

  const frames: Keyframe[] = [
    { offset: 0, transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
    { offset: launch, transform: `translate(${liftX}px,${liftY}px) rotate(-8deg)`, opacity: 1 },
  ];
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const x = liftX + dist * u;
    const y = liftY - peak * 4 * u * (1 - u) * 0.9 + u * u * em * 1.2; // 上がって、重力で少し落ちる
    frames.push({
      offset: launch + (1 - launch) * u,
      transform: `translate(${x}px,${y}px) rotate(${spin * u}deg) scale(${1 - u * 0.25})`,
      opacity: u < 0.35 ? 1 : Math.max(0, 1 - (u - 0.35) / 0.65),
    });
  }

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    active = Math.max(0, active - 1);
    el.remove();
  };
  const anim = el.animate(frames, { duration: total, easing: 'linear', fill: 'forwards' });
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  window.setTimeout(cleanup, total + 500); // 保険: 万一animationが終わらなくても画面に残さない
}
