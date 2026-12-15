/**
 * M5(StickC など)から BLE で加速度を受け取る(Web Bluetooth)。Chrome / Edge の PC で動く。Safari・iPhone は非対応。
 * 通信の約束(firmware/m5-throw/m5-throw.ino と揃えること):
 *   サービス SERVICE_UUID の特性 CHAR_UUID に、50Hz(20msごと)で notify する 10バイト(リトルエンディアン)
 *     uint16 t      デバイスの時刻(ms の下位16bit)
 *     uint16 peak   その20msの動的加速度の最大値(mG。重力を引いた大きさ)
 *     int16  ax, ay, az  その20msの平均加速度(mG)
 */
export const SERVICE_UUID = '7f3c0001-5b9a-4e6e-9a0a-1c2d3e4f5a6b';
export const CHAR_UUID = '7f3c0002-5b9a-4e6e-9a0a-1c2d3e4f5a6b';
export const DEVICE_NAME_PREFIX = 'caretman';
export const PACKET_BYTES = 10;

export interface ImuSample {
  /** デバイスの時刻(ms)。16bitの周回をならして、単調増加にしてある */
  t: number;
  /** 動的加速度の最大値(G) */
  peakG: number;
  /** 平均加速度(G) */
  ax: number;
  ay: number;
  az: number;
}

export type BleState = 'idle' | 'unsupported' | 'connecting' | 'connected' | 'disconnected' | 'error';

/** パケットを読む。長さが足りなければ null */
export function parsePacket(view: DataView, prev: { last16: number; base: number }): ImuSample | null {
  if (view.byteLength < PACKET_BYTES) return null;
  const t16 = view.getUint16(0, true);
  // 16bit(約65秒)で一周するので、大きく戻ったら一周したとみなして足す
  if (t16 < prev.last16 - 30000) prev.base += 65536;
  prev.last16 = t16;
  return {
    t: prev.base + t16,
    peakG: view.getUint16(2, true) / 1000,
    ax: view.getInt16(4, true) / 1000,
    ay: view.getInt16(6, true) / 1000,
    az: view.getInt16(8, true) / 1000,
  };
}

// Web Bluetooth は TypeScript 標準の型に無いので、使う分だけ最小限に定義する
interface BleCharacteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<BleCharacteristic>;
}
interface BleService {
  getCharacteristic(uuid: string): Promise<BleCharacteristic>;
}
interface BleServer {
  connected: boolean;
  connect(): Promise<BleServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BleService>;
}
interface BleDevice extends EventTarget {
  name?: string;
  gatt?: BleServer;
}
interface BleApi {
  requestDevice(options: unknown): Promise<BleDevice>;
}

export class BleImu {
  state: BleState = 'idle';
  detail = '';
  deviceName = '';
  private device: BleDevice | null = null;
  private onSample: (s: ImuSample) => void;
  private onState: (s: BleState) => void;
  private timeState = { last16: 0, base: 0 };

  constructor(onSample: (s: ImuSample) => void, onState: (s: BleState) => void) {
    this.onSample = onSample;
    this.onState = onState;
  }

  /** 生成の直後に呼ぶ。非対応のブラウザ(Safari・Firefox・iPhoneなど)なら、その状態にして理由を出す */
  checkSupport(): void {
    if (!BleImu.supported()) this.set('unsupported', 'このブラウザは Bluetooth に対応していません。Chrome か Edge で開いてください');
  }

  static supported(): boolean {
    return Boolean((navigator as unknown as { bluetooth?: BleApi }).bluetooth);
  }

  private set(s: BleState, detail = ''): void {
    this.state = s;
    this.detail = detail;
    this.onState(s);
  }

  /** ユーザー操作(ボタンのクリック)の中で呼ぶ。デバイス選択のダイアログが出る */
  async connect(): Promise<void> {
    const api = (navigator as unknown as { bluetooth?: BleApi }).bluetooth;
    if (!api) return;
    this.set('connecting');
    try {
      if (!this.device) {
        this.device = await api.requestDevice({
          filters: [{ services: [SERVICE_UUID] }, { namePrefix: DEVICE_NAME_PREFIX }],
          optionalServices: [SERVICE_UUID],
        });
        this.device.addEventListener('gattserverdisconnected', () => this.set('disconnected', '接続が切れました。もう一度つなげてください'));
      }
      this.deviceName = this.device.name ?? '';
      const server = await this.device.gatt!.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      const chr = await service.getCharacteristic(CHAR_UUID);
      this.timeState = { last16: 0, base: 0 };
      chr.addEventListener('characteristicvaluechanged', (e) => {
        const view = (e.target as unknown as BleCharacteristic).value;
        if (!view) return;
        const s = parsePacket(view, this.timeState);
        if (s) this.onSample(s);
      });
      await chr.startNotifications();
      this.set('connected');
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      if (name === 'NotFoundError') {
        // デバイス選択のダイアログを閉じた(キャンセル)
        this.device = null;
        this.set('idle', '');
      } else {
        console.error(e);
        this.set('error', 'つなげませんでした。M5 の電源とファームウェアを確認して、もう一度試してください');
      }
    }
  }

  disconnect(): void {
    this.device?.gatt?.disconnect();
  }
}
