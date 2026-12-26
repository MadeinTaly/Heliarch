// Lamps that speak only Bluetooth: ble.json is to `ble_gateway.device` what boards.json is to `board.model`. For each, its colours
// and the numbers it knows them by. `without`: what it cannot do, and so neither the profile nor the app offers. The day, manual
// levels and cycles run in the ESP32, so every lamp that can be told a level has them.
import devices from '../ble.json' with { type: 'json' };

export const BLE = devices;
// Can the device of this profile do it? One on wires can.
export const can = (p, what) => !BLE[p.ble_gateway?.device]?.without.includes(what);
export const bleList = (o) => [o.ble].flat();
