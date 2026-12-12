import type { Pose } from './types';
import { HOP_DURATION, JUMP_DURATION, SWING_PERIOD_MS, THROW_RELEASE_PROGRESS, type SoundCues } from './pose';

/**
 * 棒人間の動きに合わせた効果音(Web Audioで合成。音源ファイルなし)。
 * - pose.ts の状態(status)と、各アクションの開始時刻(SoundCues)を毎フレーム見て、
 *   「足が地面に着いた瞬間」「振り抜いた瞬間」などに音を予約する
 * - 音はすべてノイズ+フィルタ+エンベロープで作る(足音=かかとのカツ+体重のトン、投げ=風切り、など)
 */

const STORAGE_KEY = 'caretman:sound';
const STEP_MIN_GAP_MS = 60; // キー長押しで足音が連打にならないよう、これより近い足音は間引く
const THROW_MIN_GAP_MS = 120; // Backspace長押し: これより近い「シュッ」は鳴らさない
const THROW_QUIET_GAP_MS = 300; // これより近い「シュッ」は小さく鳴らす

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

const SILENT_WAV = 'data:audio/wav;base64,UklGRsQPAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAPAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';

export class SoundFx {
  private keepAlive: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private on = false;
  /** 音つきデモの間だけ、保存済みの設定に関係なく鳴らす(設定は書き換えない) */
  forceOn = false;

  private prevStatus = '';
  private prevNow = 0;
  private prevCues: SoundCues | null = null;
  private prevBlink = false;
  private lastThrowSound = -Infinity;
  private lastStep = -Infinity;
  private stepSide = false;

  constructor() {
    try {
      this.on = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      // localStorageが使えない環境では、毎回オフから始める
    }
  }

  /** 効果音のオン/オフ。変えたら次回以降も覚えておく(初期はオフ) */
  get enabled(): boolean {
    return this.on;
  }

  set enabled(v: boolean) {
    this.on = v;
    if (!v) this.keepAlive?.pause(); // オフの間は、無音ループもOSの「再生中」表示も残さない
    try {
      localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
    } catch {
      // 保存できなくても今回のセッションでは使える
    }
  }

  /** ユーザー操作(タップ/キー)の中で呼ぶ。iOSなどは操作の中でしか音を出せないため */
  unlock(): void {
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession) nav.audioSession.type = 'playback'; // iOS: マナーモードでも鳴らす
    } catch {
      /* 非対応 */
    }
    if (this.ctx?.state === 'running' && this.keepAlive && !this.keepAlive.paused) return; // 準備済み
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      const master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp).connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.ctx = ctx;
      this.master = master;
      this.noise = buf;
    }
    // iOS: <audio>を無音でループ再生しておくと、ページの音が「メディア再生」扱いになり、
    // マナーモードやアプリ内ブラウザでもWeb Audioが聞こえるようになる
    if (!this.keepAlive) {
      const a = new Audio(SILENT_WAV);
      a.loop = true;
      a.setAttribute('playsinline', '');
      this.keepAlive = a;
    }
    if (this.keepAlive.paused) this.keepAlive.play().catch(() => {});
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    // 古いiOS向け: 操作の中で1回だけ音を鳴らすとロックが外れる
    const b = this.ctx.createBufferSource();
    b.buffer = this.ctx.createBuffer(1, 1, 22050);
    b.connect(this.ctx.destination);
    b.start(0);
  }

  get stateLabel(): string {
    if (!this.ctx) return '未起動';
    return this.ctx.state === 'running' ? '再生OK' : this.ctx.state;
  }

  /** 確認用: 足音を3回 */
  test(): void {
    this.unlock();
    if (!this.ctx) return;
    const n = performance.now() + 80;
    for (let i = 0; i < 3; i++) this.footstep(n + i * 280, 1);
    this.whoosh(n + 900, 0.35, 1, 0.8);
  }

  /** トグルをオンにした時の確認用: 足音を1回だけ */
  preview(): void {
    this.unlock();
    if (this.ctx) this.footstep(performance.now() + 30, 1);
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  // ---------- 合成の部品 ----------

  /** performance.now()基準の時刻(ms)を AudioContext の時刻へ */
  private at(ms: number): number {
    const ctx = this.ctx!;
    return Math.max(ctx.currentTime, ctx.currentTime + (ms - performance.now()) / 1000);
  }

  private out(pan: number): AudioNode {
    const ctx = this.ctx!;
    if (pan === 0 || !ctx.createStereoPanner) return this.master!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.master!);
    return p;
  }

  /** フィルタをかけたノイズを短く鳴らす */
  private burst(o: {
    t: number;
    dur: number;
    type: BiquadFilterType;
    f: number;
    f2?: number;
    q?: number;
    gain: number;
    attack?: number;
    pan?: number;
  }): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rand(0.9, 1.1);
    const flt = ctx.createBiquadFilter();
    flt.type = o.type;
    flt.frequency.setValueAtTime(o.f, o.t);
    if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, o.t + o.dur);
    flt.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    const a = o.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, o.t);
    g.gain.exponentialRampToValueAtTime(o.gain, o.t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, o.t + a + o.dur);
    src.connect(flt).connect(g).connect(this.out(o.pan ?? 0));
    src.start(o.t, rand(0, 1.5));
    src.stop(o.t + a + o.dur + 0.05);
  }

  /** ピッチが下がる短い正弦波(床が受け止める「トン」) */
  private thump(t: number, f1: number, f2: number, dur: number, gain: number, pan = 0): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(f1, t);
    osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.out(pan));
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** 軽いタップ(踏み込み・踏み切り用。音程成分なし) */
  private softTap(ms: number, k = 1): void {
    const t = this.at(ms);
    this.burst({ t, dur: 0.025, type: 'bandpass', f: 2600, q: 0.8, gain: 0.16 * k });
    this.burst({ t, dur: 0.04, type: 'lowpass', f: 800, gain: 0.22 * k });
  }

  /** 足音: かかとの「カツ」+体重の「トン」 */
  private footstep(ms: number, k = 1): void {
    const t = this.at(ms);
    this.burst({ t, dur: 0.035, type: 'bandpass', f: rand(1900, 2800), q: 1.4, gain: 0.32 * k });
    this.burst({ t: t + 0.006, dur: 0.07, type: 'lowpass', f: rand(380, 520), gain: 0.55 * k });
    this.thump(t + 0.004, rand(120, 140), 55, 0.08, 0.35 * k);
  }

  /** 靴底がこすれる「ザッ」 */
  private scuff(ms: number, dur: number, k = 1): void {
    const t = this.at(ms);
    this.burst({ t, dur, type: 'bandpass', f: 1400, f2: 700, q: 0.7, gain: 0.25 * k, attack: dur * 0.3 });
  }

  /** 風切り音(腕や体が空気を切る) */
  private whoosh(ms: number, dur: number, k = 1, pan = 0, f0 = 900, fPeak = 3600): void {
    const ctx = this.ctx!;
    const t = this.at(ms);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.Q.value = 0.6;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(fPeak, t + dur * 0.45);
    flt.frequency.exponentialRampToValueAtTime(f0 * 1.4, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 * k, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = this.out(0);
    if (pan !== 0 && ctx.createStereoPanner) {
      // 振り抜きに合わせて左→右へ流す
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-pan * 0.3, t);
      p.pan.linearRampToValueAtTime(pan, t + dur);
      p.connect(this.master!);
      node = p;
    }
    src.connect(flt).connect(g).connect(node);
    src.start(t, rand(0, 1.5));
    src.stop(t + dur + 0.05);
  }

  /** 投げの「シュッ」: 立ち上がりが速く、高い帯域を一気に駆け上がって短く切れる風切り */
  private swish(ms: number, k = 1): void {
    const ctx = this.ctx!;
    const t = this.at(ms);
    const dur = 0.17;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(1800, t);
    bp.frequency.exponentialRampToValueAtTime(6500, t + dur * 0.35);
    bp.frequency.exponentialRampToValueAtTime(3000, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * k, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = this.master!;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-0.2, t);
      p.pan.linearRampToValueAtTime(0.7, t + dur);
      p.connect(this.master!);
      node = p;
    }
    src.connect(hp).connect(bp).connect(g).connect(node);
    src.start(t, rand(0, 1.5));
    src.stop(t + dur + 0.05);
  }

  /** 服のこすれ「サッ」(細かい粒を何個か) */
  private cloth(ms: number, dur: number, k = 1): void {
    const t0 = this.at(ms);
    const n = Math.max(3, Math.round(dur * 30));
    for (let i = 0; i < n; i++) {
      this.burst({
        t: t0 + Math.random() * dur,
        dur: rand(0.02, 0.06),
        type: 'bandpass',
        f: rand(2500, 5500),
        q: 1.2,
        gain: rand(0.05, 0.12) * k,
      });
    }
  }

  /** 着地・座り込みの重い「ドッ」 */
  private heavy(ms: number, k = 1): void {
    const t = this.at(ms);
    this.burst({ t, dur: 0.06, type: 'lowpass', f: 900, gain: 0.28 * k });
    this.burst({ t, dur: 0.02, type: 'highpass', f: 3000, gain: 0.1 * k });
  }

  /** 重い物を押す「ズズズ…」(床との摩擦がガタつく) */
  private push(ms: number, dur: number): void {
    const ctx = this.ctx!;
    const t = this.at(ms);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const flt = ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 420;
    flt.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
    g.gain.setValueAtTime(0.5, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // スティックスリップ(引っかかっては滑る)を振幅のゆれで
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rand(16, 22);
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.35;
    const trem = ctx.createGain();
    trem.gain.value = 0.65;
    lfo.connect(lfoGain).connect(trem.gain);
    src.connect(flt).connect(trem).connect(g).connect(this.master!);
    src.start(t, rand(0, 1));
    lfo.start(t);
    src.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }

  /** ため息「はぁ〜」 */
  private sigh(ms: number): void {
    const t = this.at(ms);
    this.burst({ t, dur: 0.9, type: 'bandpass', f: 1300, f2: 450, q: 2.2, gain: 0.22, attack: 0.18 });
  }

  // ---------- 状態の監視 ----------

  update(now: number, pose: Pose, cues: SoundCues): void {
    const prev = this.prevCues;
    const prevStatus = this.prevStatus;
    const prevNow = this.prevNow;
    this.prevCues = cues;
    this.prevStatus = pose.status;
    this.prevNow = now;
    if (!(this.on || this.forceOn) || !this.ready || !prev) return;

    const status = pose.status;

    // 歩行: キャレットが1文字動いた瞬間に「トン」(打鍵と同時に鳴らす)。
    // ジャンプ/ホップ/投げ/貼り付けは専用の音があるので、その移動では鳴らさない
    if (cues.moveTime !== prev.moveTime && cues.moveTime > 0) {
      const m = cues.moveTime;
      const near = (t: number): boolean => Math.abs(m - t) < 80;
      const special =
        cues.jumping || near(cues.hopStart) || near(cues.throwStart) || near(cues.pasteStart) || near(cues.braceStart);
      if (!special && m - this.lastStep > STEP_MIN_GAP_MS) {
        this.lastStep = m;
        this.stepSide = !this.stepSide;
        this.footstep(performance.now(), this.stepSide ? rand(0.85, 1) : rand(0.7, 0.85)); // 左右で強さを少し変える
        if (Math.random() < 0.3) this.cloth(performance.now(), 0.06, 0.4);
      }
    }

    // 改行ジャンプ: 踏み込み → 踏み切り → 着地
    if (cues.anticipateStart !== prev.anticipateStart) {
      this.scuff(cues.anticipateStart, 0.07, 0.8);
    }
    if (cues.jumpStart !== prev.jumpStart) {
      this.softTap(cues.jumpStart, 0.7);
      this.whoosh(cues.jumpStart, JUMP_DURATION / 1000, 0.35);
      this.cloth(cues.jumpStart, 0.15, 0.7);
    }
    if (cues.braceStart !== prev.braceStart) {
      this.heavy(cues.braceStart, 0.9);
    }

    // 複数文字ホップ: 蹴り出し → 軽い風切り → 着地
    if (cues.hopStart !== prev.hopStart) {
      this.scuff(cues.hopStart, 0.05, 0.9);
      this.whoosh(cues.hopStart, 0.18, 0.3);
      this.footstep(cues.hopStart + HOP_DURATION * 0.92, 0.7);
    }

    // 放り投げ: 振り抜きの「シュッ」だけ(足音や服の音は混ぜない。混ぜると「移動の音」に聞こえる)。
    // 飛び出す文字と同じタイミング(溜めが終わる瞬間)に合わせる。長押しの連続削除は間引いて小さくする
    if (cues.throwStart !== prev.throwStart) {
      const gap = cues.throwStart - this.lastThrowSound;
      if (gap >= THROW_MIN_GAP_MS) {
        this.swish(cues.throwStart + cues.throwDuration * THROW_RELEASE_PROGRESS, gap >= THROW_QUIET_GAP_MS ? 1 : 0.5);
        this.lastThrowSound = cues.throwStart;
      }
    }

    // 貼り付け: 踏ん張って「ズズズ」と押し込む
    if (cues.pasteStart !== prev.pasteStart) {
      this.footstep(cues.pasteStart, 0.9);
      this.cloth(cues.pasteStart, 0.1, 0.8);
      this.push(cues.pasteStart + 40, cues.pasteDuration / 1000 + 0.1);
    }

    // 長い待機(煽り): 左右に体重を移すたびに「トッ」
    if (status === '長い待機' && prevStatus === '長い待機') {
      const s0 = Math.sign(Math.sin((prevNow / SWING_PERIOD_MS) * Math.PI * 2));
      const s1 = Math.sign(Math.sin((now / SWING_PERIOD_MS) * Math.PI * 2));
      if (s0 !== s1) {
        this.footstep(now + 60, 0.55);
        this.cloth(now + 30, 0.12, 0.5);
      }
    }

    // あきらめて座り込む: 腰を下ろす「ドサッ」+ため息
    if (status === 'あきらめて着席' && prevStatus !== 'あきらめて着席') {
      this.cloth(now + 150, 0.5, 0.7);
      this.heavy(now + 650, 0.9);
      this.sigh(now + 1100);
    }

    // 選択中: 両腕を上げる「サッ」
    if (status === '選択中' && prevStatus !== '選択中') this.cloth(now, 0.12, 0.8);

    // キャレットのフリで腕を上げる瞬間
    const blinking = pose.blinkOpacity !== null;
    if (blinking && !this.prevBlink) this.cloth(now, 0.1, 0.5);
    this.prevBlink = blinking;
  }
}
