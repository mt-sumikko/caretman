import './body.css';
import { BleImu, type BleState, type ImuSample } from './bleImu';
import { ImuThrowDetector, type ThrowEvent } from './imuDetector';
import { ImuPanel, loadImuConfig } from './imuPanel';

/**
 * body+ の「検出だけ」ページ(/body/)。M5(StickC など)を握って振る → BLE で加速度を受け取る → 投げを検出、をつなぐ。
 * エディタとはまだつないでいない。つなぐときは、onThrow に渡る ThrowEvent(強さ0〜1)だけを受け取ればよい。
 */

function el<T extends Element>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`#${id} が見つかりません`);
  return e as unknown as T;
}

const status = el<HTMLElement>('status');
const connectBtn = el<HTMLButtonElement>('connect');
const flash = el<HTMLElement>('flash');

const config = loadImuConfig();
const detector = new ImuThrowDetector(config);

/** 投げを検出したときの出口。ここにエディタの削除をつなぐ */
function onThrow(ev: ThrowEvent, simulated = false): void {
  panel.logEvent(ev, simulated);
  flash.classList.add('on');
  window.setTimeout(() => flash.classList.remove('on'), 300);
}

const panel = new ImuPanel(
  el('dev'),
  config,
  (c) => (detector.config = c),
  () => onThrow(detector.simulate(performance.now()), true),
);

// 受信レート(接続の健全性の目安。50Hz前後が出ていれば正常)
let rateCount = 0;
let rateT = performance.now();

function setStatus(text: string, kind: 'ok' | 'warn' | 'error' = 'ok'): void {
  status.textContent = text;
  status.dataset.kind = kind;
}

const ble = new BleImu(
  (s: ImuSample) => {
    panel.push(performance.now(), s.peakG);
    const ev = detector.update({ t: s.t, peakG: s.peakG });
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
    if (s === 'connecting') setStatus('接続中…', 'warn');
    else if (s === 'connected') setStatus(`接続しました${ble.deviceName ? `(${ble.deviceName})` : ''}。M5 を握って振ってみてください`);
    else if (s === 'idle') setStatus('');
    else setStatus(ble.detail, s === 'disconnected' ? 'warn' : 'error');
    if (s !== 'connected') panel.setRate(null);
  },
);

ble.checkSupport();

connectBtn.addEventListener('click', () => {
  connectBtn.blur(); // フォーカスが残ると、Spaceキー(疑似投げ)がこのボタンに取られるため
  if (ble.state === 'connected') ble.disconnect();
  void ble.connect();
});
