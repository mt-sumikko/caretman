/**
 * カメラの取得と状態管理。映像はこのページの中だけで使い、保存も送信もしない。
 * 状態: idle(まだ許可を求めていない) / requesting / ready / denied(許可されなかった) / unavailable(カメラなし・使えない環境)
 */
export type CameraState = 'idle' | 'requesting' | 'ready' | 'denied' | 'unavailable';

export class Camera {
  state: CameraState = 'idle';
  /** state が denied / unavailable の時の補足 */
  detail = '';
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement;
  private onState: (s: CameraState) => void;

  constructor(video: HTMLVideoElement, onState: (s: CameraState) => void) {
    this.video = video;
    this.onState = onState;
  }

  private set(s: CameraState, detail = ''): void {
    this.state = s;
    this.detail = detail;
    this.onState(s);
  }

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      // HTTPでもlocalhostでもないページでは navigator.mediaDevices 自体が無い
      this.set('unavailable', 'カメラを使えない環境です(HTTPS か localhost で開いてください)');
      return;
    }
    this.set('requesting');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.set('ready');
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.set('denied', 'カメラの使用が許可されませんでした');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        this.set('unavailable', 'カメラが見つかりませんでした');
      } else {
        this.set('unavailable', 'カメラを開始できませんでした(他のアプリが使用中かもしれません)');
      }
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.set('idle');
  }
}
