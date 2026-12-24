# Hardware traps

Check part numbers against their datasheet: modules sold under one name vary.

## Chips

[boards.json](../boards.json) holds the limits of each chip and the pins of each board. The checker rejects flash, USB and strapping pins. Two cases it cannot see: boards that wire a pin to an LED, a button
or PSRAM (GPIO16 and 17 on ESP32 WROVER, GPIO35 to 37 on ESP32-S3 with octal PSRAM), and boards that do not bring a pin out.

Boards sold under one name vary, clones above all: compare the pins printed on the board with `boards.json` before wiring.

**ESP8266.** Clean pins are GPIO4, 5, 12, 13 and 14 (D2, D1, D6, D7, D5 on NodeMCU and D1 mini); GPIO16 (D0) is high at
boot. `A0` takes 1 V on a bare module, 3.3 V on boards with a divider. PWM is made in software, 100 Hz to 40 kHz, and
costs CPU: stay near 1 kHz, and use an expander for more than a few lights, for deep dimming, or if Wi-Fi makes them
flicker. RAM is short: keep history small and stream JSON. GPIO16 has no interrupts, so no I²C or 1-Wire on it. For a
new device with several functions, propose an ESP32.

On ESP32 chips, LEDC trades frequency for resolution: clock / frequency = steps, 14 bits at most. The clock is 80 MHz on the
classic ESP32 and 40 MHz on C3, S2 and S3 with this firmware: 1 kHz gives 14 bits on both, 19.5 kHz gives 12 and 11, 40 kHz gives 10 and 9.

**Choosing `freq_hz`** (100 to 40000, 1000 if missing, the same for all the lights). It depends on what the pin drives, not on the chip:

- MOSFET on an LED strip: up to 20 kHz if the controller is made for it. High is silent, low may whine when dimmed.
- LED driver with a `DIM` input: stay near 1 kHz unless its datasheet says otherwise. The LM3414 asks for at most 1/10 of
  its switching frequency, and for a low one when dim light matters: short pulses are lost.
- MOSFET module with an optocoupler, or with a weak gate drive: near 1 kHz. Too high and it dims badly and runs hot.

## The moment nobody controls the pin

During boot, reset, crash and flashing the pins float. What the load does then depends on the hardware alone:

- MOSFET module: fit a pull-down of about 10 kΩ on the gate, if it has none.
- Relay board: many are active low. Set `active_low`, and check that it does not click at boot.
- LED driver with a `DIM` input: on many, an open wire means **100 %**. Measure it. If so, fit a pull resistor sized from the driver's datasheet.
- 0–10 V driver: needs a converter, and an open input usually means full power. Some cannot dim to zero and also need a relay on the supply.

## More channels: PCA9685

16 channels, 12 bits, one frequency for all (24 to 1526 Hz). It keeps its last values when the ESP32 crashes, so the
profile requires a pin on `OE`: pull `OE` **up** to 3.3 V with 10 kΩ and drive it low only while the main loop is alive.
Many modules pull `OE` down on board: that resistor must go, or be overcome by a stronger pull-up. The low frequency may
show as banding on cameras, and some LED drivers do not accept it.

## Loads

- **Heater, basking lamp**: independent thermostat or thermal cut-off in series, always. A relay's usual failure is welding shut, and no software can open it. Size the relay for the inrush of incandescent and ceramic loads.
- **Mains dimming**: not covered by the contract. Use on/off, or a certified external dimmer.
- **UVB lamp**: on/off only, unless its ballast is made for dimming. Output fades long before the lamp does: suggest a replacement reminder.
- **Pump, valve, fan motor**: flyback diode on DC coils. Give `max_on_s` to anything that can flood or empty a container, and prefer valves that close without power.
- **Siphon**: a top-off or dosing tube below the water line keeps flowing with the pump off. Ask where it ends.
- **PWM fan, 4 wires**: 25 kHz on the control wire, open collector. Most run at full speed when it floats, which is what you want. Many stall below 20–30 %: use `min_duty`.

## Sensors

| Driver | Trap |
|---|---|
| `ds18b20` | 4.7 kΩ pull-up. Reads 85 °C at power-up and −127 °C when disconnected: discard both. Conversion takes 750 ms: do not block. Many waterproof probes corrode in salt water |
| `sht31`, `sht4x` | condensation saturates it at 100 %: keep it out of the mist. Prefer it to `dht22` |
| `ntc` | non-linear, needs its Beta value; an open wire reads as extreme cold and would call for heat. Set `min` so that it counts as a failure |
| `adc` soil moisture | capacitive type only; calibrate dry and wet |
| pH, ORP, salinity probes | need periodic calibration and isolation from other probes and pumps in the same water. Do not let a pH reading alone open a CO₂ valve without a schedule and a limit |
| `switch` | debounce over seconds, water moves. Check polarity by hand with the pump unplugged: reversed, a top-off fills a full sump |

A reading outside `min`–`max` is a failure, not a value: it must age towards stale.

Several DS18B20 can share one pin, each identified by its `rom`: read the codes from the wired probes one at a time and
label them, because swapped probes make a control heat the wrong place.

Two temperature probes on one heated habitat are worth proposing: one can fall out of the water and call for heat forever.
