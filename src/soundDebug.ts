import type { CaretmanEditor } from './editor';
import type { SoundFx } from './sound';
import { LONG_IDLE_MS } from './pose';
import { delay } from './utils';

/**
 * このファイルの役割(ざっくり):
 * 効果音の確認用パネル(テスト音ボタン・音の状態表示・音つきデモ)。普段の画面には出さない。
 * main.tsが、開発ビルドか URLに ?sound-debug が付いている時だけ動的importする。
 * DOMはここでJSから作る(index.htmlにはマークアップを置かない)。
 */

const GIVE_UP_AFTER_MS = 5 * 60 * 1000;

function button(label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sound-debug-btn';
  b.textContent = label;
  return b;
}

export function mountSoundDebug(editor: CaretmanEditor, sfx: SoundFx, onChange: () => void): void {
  const bar = document.createElement('div');
  bar.className = 'sound-debug';
  const testBtn = button('テスト音');
  const demoBtn = button('音つきデモ');
  const stateEl = document.createElement('span');
  stateEl.className = 'sound-debug-state';
  bar.append(testBtn, demoBtn, stateEl);
  document.body.append(bar);

  testBtn.addEventListener('click', () => sfx.test());
  window.setInterval(() => {
    stateEl.textContent = `音: ${sfx.stateLabel}`;
  }, 400);

  let running = false;
  demoBtn.addEventListener('click', async () => {
    if (running) return;
    running = true;
    demoBtn.disabled = true;
    sfx.unlock();
    sfx.forceOn = true; // 保存してある設定(オフ)は変えずに、デモの間だけ鳴らす
    const step = (label: string): void => {
      demoBtn.textContent = label;
    };
    try {
      editor.demoClear();
      await delay(700);
      step('歩く');
      for (const ch of Array.from('caretmanが歩くよ')) {
        editor.demoType(ch);
        await delay(130);
      }
      await delay(900);
      step('文字を投げる');
      for (let i = 0; i < 3; i++) {
        editor.demoBackspace();
        await delay(650);
      }
      await delay(300);
      step('改行ジャンプ');
      editor.demoEnter();
      await delay(900);
      for (const ch of Array.from('とんだ！')) {
        editor.demoType(ch);
        await delay(140);
      }
      await delay(800);
      step('貼り付け');
      editor.demoPaste('ここにペタッと貼り付け');
      await delay(1100);
      step('ホップ');
      editor.demoMoveInLine(true);
      await delay(800);
      editor.demoMoveInLine(false);
      await delay(900);
      step('選択');
      editor.demoSelectLine();
      await delay(1300);
      editor.demoCollapse();
      await delay(600);
      step('キャレットのフリ');
      await delay(3600);
      step('煽り(30秒後)');
      editor.demoIdle(LONG_IDLE_MS);
      await delay(4200);
      step('座り込み(5分後)');
      editor.demoIdle(LONG_IDLE_MS + GIVE_UP_AFTER_MS);
      await delay(3200);
    } finally {
      sfx.forceOn = false;
      demoBtn.textContent = '音つきデモ';
      demoBtn.disabled = false;
      running = false;
      onChange();
    }
  });
}
