# Firmware

One firmware, configured by the profile. Nothing in `heliarch.ino` or `core.h` belongs to a single device.

```
cp profiles/lamp-tc664.yaml my-device.yaml   # then edit it
npm run check -- my-device.yaml
npm run -s header -- my-device.yaml > firmware/heliarch/profile.h
arduino-cli compile --fqbn esp32:esp32:esp32c3:CDCOnBoot=cdc,PartitionScheme=min_spiffs --output-dir build firmware/heliarch
```

It needs the `esp32:esp32` 3.3.7 core and ArduinoJson 7.2.1.

`firmware/test/run.sh` runs the tests of `core.h` on the computer, thermal failsafe included.

## Wi-Fi

```yaml
firmware:
  password: portal-and-update-password   # at least 8 characters
  wifi: {ssid: My network, password: my-password}
```

The device uses the network saved in its memory; the one in the profile applies when none is saved. Without either, it
opens its own access point after 30 s. **Never publish a profile that contains passwords**: leave them out and define
`WIFI_SSID`, `WIFI_PASS` and `AP_PASS` in `firmware/heliarch/secrets.h`, which is excluded from version control.

## What it supports today

ESP32 family; any number of PWM lights the chip allows; optionally one TCN75A sensor with a TC664 fan, thermal
protection and cooling model; schedule, effects, moon, one acclimation cycle and blackout treatments; Home Assistant over
MQTT. The generator refuses a profile that asks for more: relays, controls, presets, seasons and expanders come next. The
HTTP and MQTT interfaces are still those of the original lamp, not yet the ones in [SPEC.md](../SPEC.md).
