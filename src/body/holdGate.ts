import type { CaretmanEditor } from '../editor';
import { measureDeleted } from '../thrownText';

/**
 * body+ の「掴んで、投げるまで消えない」処理(要件書 N1・N3)。
 *
 * 流れ:
 *  1. Backspace を押す → 本来の削除を止めて、消す対象(範囲選択、なければ直前の1文字)を「掴む」。文字はまだ消えない
 *  2. 棒人間が構えて待つ(対象の文字は色がついて見える)
 *  3. release(強さ) が呼ばれる(=M5を振った) → 構えから投げて、ここで初めて消える
 *  4. 投げないまま時間が経つ / 別の操作をする → 何も消さずに構えを解く(キャンセル)
 *
 * M5がつながっていない(isReady が false)ときは何もしない。普通のBackspaceとして消える(N4)。
 * 待ち中にもう一度Backspaceを押しても、掴む文字は増やさない(長押しのリピートで勝手に増えないように)。
 */

export interface HoldGateOptions {
  /** 投げの合図を受け取れる状態か(M5が接続されているか)。Backspaceを押した時に見る */
  isReady: () => boolean;
  /** 投げずに待ち続けたとき、構えを解くまでの時間(ms) */
  timeoutMs?: number;
  /** 「投げの合図」にあたるキー(疑似投げ用)。掴んでいる間に押しても、キャンセル扱いにしない */
  isThrowKey?: (e: KeyboardEvent) => boolean;
  /** 掴んだ/離した(キャンセル・投げ)のとき */
  onHoldChange?: (holding: boolean, reason: 'hold' | 'throw' | 'timeout' | 'cancel') => void;
}

export const DEFAULT_HOLD_TIMEOUT_MS = 8000;
/** 打鍵のあと、この間は「投げだけで消す」を受け付けない(タイピングの揺れでの誤爆を避ける) */
export const TYPING_QUIET_MS = 1000;
const HIGHLIGHT_NAME = 'caretman-hold';
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

export class HoldGate {
  private held: Range | null = null;
  private lastTypedAt = -Infinity;
  private timer = 0;
  private readonly editor: CaretmanEditor;
  private readonly opts: HoldGateOptions;
  private readonly timeoutMs: number;

  constructor(editor: CaretmanEditor, opts: HoldGateOptions) {
    this.editor = editor;
    this.opts = opts;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_HOLD_TIMEOUT_MS;
    const el = editor.element;
    // captureで先に受けて、エディタ本来のBackspace処理(削除)に渡さない
    el.addEventListener('keydown', (e) => this.onKeyDown(e), { capture: true });
    // 掴んでいる間に、文字入力・貼り付け・IME・クリック・フォーカス喪失があったら、キャンセル扱い
    el.addEventListener('beforeinput', () => this.cancel('cancel'));
    el.addEventListener('compositionstart', () => this.cancel('cancel'));
    el.addEventListener('pointerdown', () => this.cancel('cancel'));
    el.addEventListener('blur', () => this.cancel('cancel'));
  }

  get holding(): boolean {
    return this.held !== null;
  }

  /** 投げの合図(強さ0〜1)。掴んでいなければ何もしない(false) */
  release(strength: number): boolean {
    const range = this.held;
    if (!range) return false;
    this.clear();
    this.opts.onHoldChange?.(false, 'throw');
    this.editor.releaseHold(range, strength);
    return true;
  }

  /** 掴みをやめる(何も消さない)。M5が切れたときなどにも呼ぶ */
  cancel(reason: 'timeout' | 'cancel' = 'cancel'): void {
    if (!this.held) return;
    this.clear();
    this.editor.cancelHold();
    this.opts.onHoldChange?.(false, reason);
  }

  /**
   * 掴まずに、いきなり投げて消す(強い振りだけ)。範囲選択があればその範囲、なければ直前の1文字。
   * 入力欄にフォーカスがない／打鍵の直後／掴んでいる最中／消すものがない時は何もしない(false)
   */
  throwDirect(strength: number, now: number): boolean {
    if (this.held || document.activeElement !== this.editor.element) return false;
    if (now - this.lastTypedAt < TYPING_QUIET_MS) return false;
    const range = this.targetRange();
    if (!range) return false;
    this.editor.releaseHold(range, strength, false);
    return true;
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!MODIFIER_KEYS.has(e.key) && !this.opts.isThrowKey?.(e)) this.lastTypedAt = performance.now();
    if (e.isComposing || e.keyCode === 229) return; // 変換中のキーは触らない
    if (!this.opts.isReady()) {
      // つながっていない(または途中で切れた)。掴んでいたら離して、あとは普通に動かす
      this.cancel();
      return;
    }
    if (this.held) {
      if (e.key === 'Backspace') {
        e.preventDefault(); // 待ち中のBackspace(長押しのリピート含む)は無視
        e.stopImmediatePropagation();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancel();
      } else if (this.opts.isThrowKey?.(e)) {
        // 合図のキーそのもの。キャンセルせず、合図の処理(release)に任せる
      } else if (!MODIFIER_KEYS.has(e.key)) {
        this.cancel(); // 文字入力や矢印などの別の操作 → 構えを解いて、その操作はそのまま通す
      }
      return;
    }
    if (e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey) return;
    const range = this.targetRange();
    if (!range) return; // 消すものがない(行頭・空白や改行だけ)なら、普通のBackspaceに任せる
    e.preventDefault();
    e.stopImmediatePropagation();
    this.hold(range);
  }

  /** 消える対象の範囲。範囲選択があればそれ、なければキャレット直前の1文字(絵文字などは2単位) */
  private targetRange(): Range | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const cur = sel.getRangeAt(0);
    if (!this.editor.element.contains(cur.commonAncestorContainer)) return null;
    let range: Range;
    if (!cur.collapsed) {
      range = cur.cloneRange();
    } else {
      const node = cur.startContainer;
      if (node.nodeType !== Node.TEXT_NODE || cur.startOffset === 0) return null;
      const text = node.textContent ?? '';
      const code = text.charCodeAt(cur.startOffset - 1);
      const back = code >= 0xdc00 && code <= 0xdfff && cur.startOffset > 1 ? 2 : 1;
      range = document.createRange();
      range.setStart(node, cur.startOffset - back);
      range.setEnd(node, cur.startOffset);
    }
    return measureDeleted(range) ? range : null; // 飛ばせるもの(空白以外の文字)がある時だけ掴む
  }

  private hold(range: Range): void {
    this.held = range;
    this.editor.beginHold();
    this.showHighlight(range);
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.cancel('timeout'), this.timeoutMs);
    this.opts.onHoldChange?.(true, 'hold');
  }

  private clear(): void {
    this.held = null;
    window.clearTimeout(this.timer);
    this.hideHighlight();
  }

  // 掴んでいる文字に色をつける(CSS Custom Highlight API。DOMを書き換えないので、本文に影響しない)
  private showHighlight(range: Range): void {
    if (typeof Highlight === 'undefined' || !('highlights' in CSS)) return;
    CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(range));
  }

  private hideHighlight(): void {
    if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(HIGHLIGHT_NAME);
  }
}
