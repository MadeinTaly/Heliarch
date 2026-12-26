// Generated from profile/settings.mjs by `npm run settings`: do not edit.
#pragma once
// name, key in memory, least, most, usual
#define SETTINGS_NUMBER(X) \
  X(masterPower, "master", 0, 100, 100) \
  X(gamma, "gamma", 0.5, 3, 1)
// name, key in memory, least, most, usual
#define SETTINGS_WHOLE(X) \
  X(effects_cap, "fxcap", 0, 100, 100) \
  X(pwm_hz, "pwmhz", 100, 40000, 1000)
// name, key in memory, usual
#define SETTINGS_FLAG(X) \
  X(effects_enabled, "fxon", true)
// name, key in memory, longest, rule, hint, usual
#define SETTINGS_TEXT(X) \
  X(mqtt, "mqtt", 120, mqttOk, "mqtt://host:port, or empty", "") \
  X(ui_url, "uiurl", 120, uiUrlOk, "http(s)://.../", "") \
  X(tz, "tz", 63, tzRuleOk, "a POSIX rule", "UTC0") \
  X(tz_name, "tzname", 47, tzNameOk, "an IANA name", "UTC") \
  X(access, "access", 7, accessOk, "open, light or look", "open") \
  X(nickname, "nick", 64, nicknameOk, "without quotes, backslashes or <>", "") \
  X(theme, "theme", 15, themeOk, "lower case letters", "")
// An import replaces these: the profile says them.
#define SETTINGS_IN_PROFILE "gamma", "fxon", "pwmhz", "mqtt", "uiurl", "tz", "tzname", "access", "nick", "theme"
