import { CaretmanEditor } from './editor';
import { SoundFx, type SoundFxOptions } from './sound';
import { Toast } from './toast';

/**
 * このファイルの役割(ざっくり):
 * 本体(/)と body+(/body/)で共通の「エディタ+効果音+案内トースト」の組み立て。
 * HTML側の決まった id(editor / wrap / figure ... / toast / btn-sound)を掴んで、棒人間エディタを起動する。
 * 入口ごとに違うもの(自動保存・導入デモ・ダウンロード・Bluetooth など)は、それぞれの main.ts が足す。
 */

/** id指定でDOM要素を取得するための小さなヘルパー。見つからなければ分かりやすいエラーで落とす */
export function requireEl<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} が見つかりません`);
  return el as unknown as T;
}

export interface MountOptions {
  /** 効果音の初期値・保存先(入口ごとに変えたい時だけ渡す) */
  sound?: SoundFxOptions;
}

export interface MountedEditor {
  editor: CaretmanEditor;
  sfx: SoundFx;
  toast: Toast;
  /** 効果音ボタンの見た目(aria-pressed / title)を、いまの設定に合わせて更新する */
  renderSoundButtons: () => void;
}

export function mountEditor(options: MountOptions = {}): MountedEditor {
  const figureEl = requireEl<HTMLElement>('figure');
  const svgEl = figureEl.querySelector('svg');
  if (!svgEl) throw new Error('#figure 内に svg が見つかりません');

  const editor = new CaretmanEditor({
    editor: requireEl('editor'),
    wrap: requireEl('wrap'),
    placeholder: requireEl('placeholder'),
    figure: figureEl,
    renderer: {
      svg: svgEl,
      cleanGroup: requireEl('clean-group'),
      roughGroup: requireEl('rough-group'),
      pHead: requireEl('p-head'),
      pBody: requireEl('p-body'),
      pArms: requireEl('p-arms'),
      pLegs: requireEl('p-legs'),
    },
  });
  editor.init();

  const toast = new Toast(requireEl('toast'));

  // ---- 効果音(オンにした設定は次回以降も覚えている。初期値と保存先は入口ごとに決める) ----
  const sfx = new SoundFx(options.sound);
  editor.onPose = (now, pose, cues) => sfx.update(now, pose, cues);

  // ブラウザ(特にiOS)は、タップ・キー入力の「中」でないと音を有効化させてくれない。
  // 指が触れた瞬間のpointerdownでは許可されないことがあるので、click/touchend/keydownで受ける。
  // オフの間は何もしない(音を使わない人の画面に、音声の再生状態を作らないため)
  const unlockSound = (): void => {
    if (sfx.enabled) sfx.unlock();
  };
  for (const type of ['click', 'touchend', 'keydown'] as const) {
    window.addEventListener(type, unlockSound, { capture: true });
  }

  // SPの丸いボタン(sp-sound-btn)は本体にだけある。無いページでは、あるものだけ配線する
  const soundButtons = ['btn-sound', 'sp-sound-btn']
    .map((id) => document.getElementById(id))
    .filter((b): b is HTMLButtonElement => b instanceof HTMLButtonElement);
  const renderSoundButtons = (): void => {
    for (const b of soundButtons) {
      b.setAttribute('aria-pressed', String(sfx.enabled));
      b.title = sfx.enabled ? '効果音: オン' : '効果音: オフ';
    }
  };
  renderSoundButtons();
  for (const b of soundButtons) {
    b.addEventListener('click', () => {
      sfx.enabled = !sfx.enabled;
      if (sfx.enabled) {
        sfx.preview(); // 鳴ったことが分かるよう、足音を1回だけ
      }
      renderSoundButtons();
      toast.show(sfx.enabled ? '効果音をオンにしました' : '効果音をオフにしました', 2000);
      editor.focus();
    });
  }

  return { editor, sfx, toast, renderSoundButtons };
}
