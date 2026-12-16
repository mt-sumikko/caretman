import '../style.css';
import './body.css';
import { downloadTxt, EMPTY_DOWNLOAD_HINT } from '../download';
import { mountEditor, requireEl } from '../mountEditor';
import { BleImu, type BleState, type ImuSample } from './bleImu';
import { HoldGate } from './holdGate';
import { ImuThrowDetector, type ThrowEvent } from './imuDetector';
import { ImuPanel, loadImuConfig } from './imuPanel';

/**
 * body+(/body/)の起動処理。エディタ・効果音は本体と共通(mountEditor.ts)。
 * ここで足しているのは「M5を振って投げると文字が消える」ところだけ:
 *   BleImu(Bluetoothで加速度を受信) → ImuThrowDetector(投げを判定) → HoldGate(掴んでいた文字を投げて消す)
 *
 * URLに ?sim を付けると、M5なしで試せる(つながっている扱い。投げの合図は Ctrl+Enter か、下の「疑似投げ」ボタン)。
 * 自動保存・導入デモ・ダウンロードは、本体の保存データを上書きしないよう、このページでは付けていない。
 */

const simMode = new URLSearchParams(location.search).has('sim');

// 音は初期オン(体験・発表用)。音色や鳴らし方は本体と同じで、保存先だけ分ける(本体の設定に影響しない)
const { editor, toast } = mountEditor({ sound: { defaultOn: true, storageKey: 'caretman:body:sound' } });

const status = requireEl<HTMLElement>('status');
const connectBtn = requireEl<HTMLButtonElement>('connect');

const config = loadImuConfig();
const detector = new ImuThrowDetector(config);

function setStatus(text: string, kind: 'ok' | 'warn' | 'error' | 'hold' = 'ok'): void {
  status.textContent = text;
  status.dataset.kind = kind;
}

/** M5とつながっていて、投げの合図を受け取れるか(つながっていなければ、Backspaceは普通に消す) */
function isReady(): boolean {
  return simMode || ble.state === 'connected';
}

/** 待機中の状態表示 */
function showIdleStatus(): void {
  if (simMode) setStatus('疑似モード: Backspaceで掴んで、Ctrl+Enterで投げる');
  else if (ble.state === 'connected') setStatus('M5を強く振ると、1文字消えます');
  else if (ble.state === 'connecting') setStatus('接続中…', 'warn');
  else if (ble.state === 'idle') setStatus('M5未接続: Backspaceで文字が消せます', 'warn');
  else setStatus(ble.detail, ble.state === 'disconnected' ? 'warn' : 'error');
}

const gate = new HoldGate(editor, {
  isReady,
  isThrowKey: (e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey), // 疑似投げ(imuPanel.ts)のキー
  onHoldChange: (holding, reason) => {
    if (holding) setStatus('掴んだ! M5を振って投げよう(Escで戻す)', 'hold');
    else {
      showIdleStatus();
      if (reason === 'timeout') toast.show('投げなかったので、文字を戻しました', 2500);
    }
  },
});

/** 投げを検出したときの出口。掴んでいる文字があれば、投げて消す */
function onThrow(ev: ThrowEvent, simulated = false): void {
  if (config.ignoreReturn && ev.isReturn) {
    panel.logEvent(ev, simulated, '→ 振り戻しなので無視');
    return;
  }
  if (gate.release(ev.strength)) {
    panel.logEvent(ev, simulated, '→ 投げた');
    return;
  }
  // 掴んでいない時: 強く振った時だけ、いきなり投げて消す(弱い振りは、Backspaceで掴んでから)
  if (config.directEnabled && ev.peakG >= config.directThresholdG && gate.throwDirect(ev.strength, performance.now())) {
    panel.logEvent(ev, simulated, '→ 投げだけで消した');
    return;
  }
  panel.logEvent(ev, simulated, '(掴んでいないので空振り)', !simulated);
}

const panel = new ImuPanel(
  requireEl('dev'),
  config,
  (c) => (detector.config = c),
  () => onThrow(detector.simulate(performance.now()), true),
);

// 受信レート(接続の健全性の目安。50Hz前後が出ていれば正常)
let rateCount = 0;
let rateT = performance.now();

const ble = new BleImu(
  (s: ImuSample) => {
    panel.push(performance.now(), s.peakG);
    panel.setReadout(performance.now(), s);
    const ev = detector.update({ t: s.t, peakG: s.peakG, ax: s.ax, ay: s.ay, az: s.az });
    if (ev) onThrow(ev);
    rateCount++;
    const now = performance.now();
    if (now - rateT >= 1000) {
      panel.setRate(Math.round((rateCount * 1000) / (now - rateT)));
      rateCount = 0;
      rateT = now;
    }
  },
  (s: BleState) => {
    connectBtn.disabled = s === 'connecting' || s === 'unsupported';
    connectBtn.textContent = s === 'connected' ? 'つなぎ直す' : s === 'disconnected' ? '再接続' : 'M5 をつなぐ';
    if (s !== 'connected') {
      panel.setRate(null);
      gate.cancel(); // 掴んだまま切れたら、投げられないので戻す
    }
    if (!gate.holding) showIdleStatus();
  },
);

ble.checkSupport();
if (simMode) connectBtn.hidden = true;
showIdleStatus();

connectBtn.addEventListener('click', () => {
  if (ble.state === 'connected') ble.disconnect();
  void ble.connect().then(() => editor.focus()); // つないだら、すぐ打てるように入力欄へ戻す
});

// ダウンロード(本体と同じ。保存データには触らない)
requireEl<HTMLButtonElement>('btn-dl').addEventListener('click', () => {
  const text = editor.getPlainText();
  if (!text.trim()) {
    toast.show(EMPTY_DOWNLOAD_HINT, 5000);
    return;
  }
  downloadTxt(text);
});

// URLに #dev を付けた時だけ、左下に調整パネル(グラフ・センサーの数値・しきい値)を浮かせる。付けていなければ一切見えない
const devPanel = requireEl<HTMLElement>('bp-dev');
const openDevIfHash = (): void => {
  devPanel.hidden = location.hash !== '#dev';
};
openDevIfHash();
window.addEventListener('hashchange', openDevIfHash);

editor.focus();
