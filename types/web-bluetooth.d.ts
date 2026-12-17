/* The subset of Web Bluetooth (and adjacent APIs) this app uses. TypeScript's DOM library does
   not include Web Bluetooth, and the LE scanning part is still a draft
   (https://webbluetoothcg.github.io/web-bluetooth/scanning.html), so the shapes are declared here
   from the spec rather than pulled from a third-party package. Everything is optional where the
   browser may legitimately not expose it, so the type checker forces feature detection. */

interface BluetoothLEScanFilter {
  name?: string;
  namePrefix?: string;
  services?: string[];
}

interface RequestDeviceOptions {
  filters?: BluetoothLEScanFilter[];
  acceptAllDevices?: boolean;
  optionalServices?: string[];
}

interface BluetoothLEScanOptions {
  filters?: BluetoothLEScanFilter[];
  acceptAllAdvertisements?: boolean;
  keepRepeatedDevices?: boolean;
}

interface BluetoothLEScan {
  readonly active: boolean;
  stop(): void;
}

interface WatchAdvertisementsOptions {
  signal?: AbortSignal;
}

interface BluetoothDevice extends EventTarget {
  readonly id: string;
  readonly name?: string | null;
  watchAdvertisements?(options?: WatchAdvertisementsOptions): Promise<void>;
  readonly watchingAdvertisements?: boolean;
}

declare var BluetoothDevice: {
  prototype: BluetoothDevice;
};

interface BluetoothAdvertisingEvent extends Event {
  readonly device: BluetoothDevice;
  readonly name?: string | null;
  readonly rssi?: number | null;
  readonly txPower?: number | null;
}

interface Bluetooth extends EventTarget {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: RequestDeviceOptions): Promise<BluetoothDevice>;
  requestLEScan?(options: BluetoothLEScanOptions): Promise<BluetoothLEScan>;
}

interface NavigatorUAData {
  readonly platform: string;
}

interface Navigator {
  readonly bluetooth?: Bluetooth;
  readonly userAgentData?: NavigatorUAData;
}

interface Window {
  /** Present only under ?sim: the simulator's control surface. */
  __sim?: import("../js/radio/simulated.js").SimControl;
}
