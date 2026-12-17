// @ts-check
/* Tuning constants. Every number that shapes behaviour lives here, so retuning the instrument
   is a one-file change and tests can import the same values the app runs with. */

/* ---- Signal ---- */
export const ALPHA = 0.25;            // EMA weight given to each new RSSI reading
export const RSSI_MIN = -100;         // dBm drawn as an empty gauge
export const RSSI_MAX = -35;          // dBm drawn as a full gauge
export const TX_POWER = -59;          // assumed dBm at 1 m when the advert carries no txPower
export const PATH_LOSS = 2.0;         // log-distance exponent; 2 is free space

/* ---- Warmer / colder ---- */
export const TREND_WINDOW_MS = 2500;  // how far back the slope is measured
export const TREND_DEADBAND_DB = 1.5; // hysteresis: smaller moves read as "no change"
export const TREND_MIN_SAMPLES = 6;   // readings needed before any verdict

/* ---- Click cadence: pace is the primary distance cue ---- */
export const CLICK_SLOWEST_MS = 1250; // interval at the weakest signal
export const CLICK_FASTEST_MS = 90;   // interval at the strongest signal

/* ---- Lifetimes ---- */
export const DEVICE_TTL_MS = 12000;   // unpinned devices silent this long leave the list
export const MAX_DEVICES = 500;       // unpinned records kept; rotating or forged addresses can't grow it
export const TARGET_LOST_MS = 8000;  // hunt target silent this long reads "Lost it"
export const HISTORY_SPAN_MS = 60000; // width of the hunt trace, and how much history is kept
export const HISTORY_MAX_SAMPLES = 400; // cap bursts even within the trace window

/* ---- Scanning ---- */
/* With acceptAllAdvertisements the requestLEScan() promise is designed not to settle until the
   user answers the permission prompt, so this timer cannot tell a slow tap from a real hang.
   Keep it long enough that only a genuine hang trips it. */
export const SCAN_PERMISSION_TIMEOUT_MS = 60000;
export const SCAN_SILENCE_MS = 7000;  // scan running but nothing heard: surface the permission fix
export const AVAILABILITY_TIMEOUT_MS = 3000; // startup waits on getAvailability(); never forever

/* ---- UI ---- */
export const LIST_REFRESH_MS = 1500;  // re-render cadence so ages and expiry stay current
