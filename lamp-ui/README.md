# Lamp interface

The interface of the three-channel lamp described by [lamp-tc664](../profiles/lamp-tc664.yaml), in Italian. The firmware
loads it from `firmware.ui_url`; it talks only to the device. The generic app, built from the profile, is in [app/](../app).

```
(cd .. && npm ci)  # the 3D habitat is built from ../scene
npm ci
npm test
npm run build      # writes site/
npm run build:fx   # after changing the effects in core.h; needs zig
```

To publish it, serve `app.js` and `site/` from the same HTTPS folder and set that folder, with its final slash, as
`firmware.ui_url`. The profile also needs `ui_ready: XAQUA_OK` and the light keys `A`, `B` and `W`.
