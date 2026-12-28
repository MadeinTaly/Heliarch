// What the parts of the firmware share: libraries, constants and the state of the device. Each part is a file .ino: the
// compiler joins them, heliarch.ino first, and finds their functions by itself.
#pragma once
#include <WiFi.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <ArduinoOTA.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <LittleFS.h>
#include <Update.h>
#include <HTTPClient.h>
#include <esp_ota_ops.h>
#include <Wire.h>
#include <mqtt_client.h>
#include <time.h>
#include <esp_task_wdt.h>
#include <sys/time.h>
#if __has_include("secrets.h")
#include "secrets.h"  // optional: WIFI_SSID, WIFI_PASS and AP_PASS here win over the profile, for profiles that are published
#endif
#if __has_include("profile.h")
#include "profile.h"  // optional: without it the image is the public one
#ifndef P_CONFIG
#error "profile.h comes from an older version: generate it again"
#endif
#endif
#include "config.h"
#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASS
#define WIFI_PASS ""
#endif
#ifndef AP_PASS
#define AP_PASS ""
#endif

#define FW "1.10.0"  // MAJOR.MINOR.PATCH
#ifdef BLE_GATEWAY  // the complete image, with the radio of ble.ino. Without it the image is small enough to be installed over WLED
const char *const CHIP = CONFIG_IDF_TARGET "-ble";
#else
const char *const CHIP = CONFIG_IDF_TARGET;
#endif
const char *const DEFAULT_PASS = "heliarch";  // the password until one is given
#ifdef SOC_LEDC_SUPPORT_XTAL_CLOCK
const uint32_t PWM_CLOCK = 40000000;  // the core prefers the crystal where LEDC can use it: C3, S2, S3
#else
const uint32_t PWM_CLOCK = 80000000;
#endif
int dutyMax = 0;  // some drivers switch off near 100 % duty

WebServer server(80);
DNSServer dns;
Preferences prefs, sys;  // prefs: state of the profile in use, under its id; sys: what outlives a change of profile
String apPass;
bool portal = false;
uint32_t wifiStart = 0, wifiUpAt = 0;

// History for the charts.
// One sample every 10 minutes, last 3 days. A copy is kept by the broker as a retained MQTT message: after a restart it is
// read back from there, without wearing the flash.
const int HISTN = 432;
HistRow hist[HISTN];
uint32_t histSeq = 0;
enum { HIST_WAIT, HIST_ARRIVED, HIST_DONE };
volatile int histRx = HIST_WAIT;  // nothing is published until DONE: it would overwrite the copy before it is read
uint8_t *histIn = nullptr;
volatile int histInN = 0;
volatile uint32_t mqttUpAt = 0;

// Network services.
esp_mqtt_client_handle_t mqtt = nullptr;
volatile bool mqttUp = false;
Settings live;  // the settings in use: those of the profile, with what people have changed since

// Log.
const int LOGN = 150;
String logBuf[LOGN];
uint32_t logSeq = 0;
bool timeOk = false;

// The day and what is shown now.
Step sched[MAX_STEPS];
uint8_t packed[MAX_STEPS * sizeof(Step)];  // sched as it is saved
int nSteps = 0;
uint32_t schedHash = 0;
Color lastSaved{}, out{}, manualTarget{};
float cal[MAXCH];
bool manual = false;
uint32_t manualUntil = 0;  // millis; 0 = until it returns to AUTO
uint32_t manualExp = 0;    // epoch; survives a restart, 0 = no expiry
Color blendFrom{};
uint32_t blendStart = 0, blendDur = 0;
int lastDuty[MAXCH];
// Effect windows from the schedule.
FxWin fxWin[MAX_FX];
int nFx = 0;
const uint32_t BOOT_RAMP_MS = 60000;
uint32_t sodSaved = 43200;  // time of day saved every 10 minutes: the internal clock when the real time is missing

// Cycles that last days.
// The start is stored as a local civil day; today's light factor and photoperiod cut are recomputed every minute.
// *Pause = day the cycle was stopped (0 = not paused): paused days do not count when it resumes.
struct ExpCfg { uint8_t accOn, accWeeks, accStartPct, trOn, trType, pad[3]; int32_t accStart, trStart, accPause, trPause; };
ExpCfg expCfg{};
long expToday = 0;  // today's civil day (0 = the time was never known)
float expK = 1;
uint32_t expCut = 0, litD0 = 0, litLen = 0;
// Season and moon of today, worked out every minute with the cycles.
Season season{-1, 0, 100};  // day -1 = no seasons, or the date was never known: the day as it is written
float moonNow = 0;  // 0 new, 1 full; without the date there is no moonlight
// Dithering: the fraction accumulates and now and then adds +1 -> no visible steps in dim light.
float ditherAcc[MAXCH] = {};

// Thermal failsafe.
// > cfg.crit: lights at zero and fan at 100%, output only: mode/schedule/manual stay as they were. Below cfg.ok it resumes gently.
// 3 trips, each within 24 h of the previous one = locked until released (cleared 24 h after the last trip).
// Silent sensor: fan at 100% and lights capped at 50%; if the fan does not take the command (dead I2C bus) lights at zero.
bool thermTrip = false, thermLock = false, sensorLost = false;
uint32_t thermChange = 0, tripLast = 0;  // tripLast: seconds of the last trip (epoch if tripEpoch, otherwise uptime)
int tripCount = 0;
bool tripEpoch = false;
float thermK = 1;  // final multiplier of the lights, 2 s ramp
bool tc664 = false, fanOff = false, fanErr = false;  // fanOff: TC664 in shutdown (CONFIG bit0), fan stopped; fanErr: last command not delivered

// Effects and output.
// Manual (API) wins over the schedule's windows. 4 s fade in, 5 s fade out, never a jump except lightning.
struct Fx { int id = -1, in = 50, sp = 50; uint32_t seed = 1, start = 0, dur = 0, stopAt = 0; bool manual = false; } fx;
Color shown{};
const uint32_t FX_OUT_MS = 5000;
bool relayOn = false;

// Temperature and fan.
int i2cSda = -1, i2cScl = -1, tcnAddr = -1, i2cErr = 0;
float tempC = NAN;
String i2cFound;
// Fan through the TC664: CONFIG 0x04 bit5 DUTYC=1 -> duty from register 0x06 (0..15 = 30..100%). RPM 0x00 x 50.
// Speed = max(user minimum, need from temperature, need from light): the minimum is only a floor,
// if it heats up it rises by itself to 100%. Below 30% the TC664 does not run. No temperature -> hardware control (VIN).
int fanMode = FAN_AUTO, fanMargin = 0, fanForced = -1, fanNeed = 0, stallBoost = 0;  // fanForced: calibration only (-1 = none), never saved
float fanT0 = 35, fanT1 = 45;
int fanDuty = -1, fanRpm = -1, fanNeedT = 0, fanNeedL = 0, fanNeedM = 0;
// kCal[i] = steady degrees above ambient with 100% light and the fan at FAN_LV[i] (0, 35, 50, 75, 100). Without a full calibration (NAN) the model is off.
// The lowest level that keeps the lamp below tTarget is the "need from the model". kLive/quality = health of the cooling.
float kCal[5] = {NAN, NAN, NAN, NAN, NAN}, tTarget = 40, tAmb = NAN, kLive = NAN;
int coolQ = -1;
uint32_t darkSince = 0;
float tHist[10]; int tHistN = 0;

// Commands from the broker.
// MQTT commands: the MQTT task queues them, the loop runs them (no races with render/web).
struct MqttCmd { char topic[48], data[512]; };
QueueHandle_t mqttCmdQ;
volatile bool mqttJustUp = false;

// Pins and buttons.
int watchLast[MAX_WATCH], gpioChanges = 0;
Button button[MAX_BUTTONS];

// Clock.
const long long EPOCH_MIN = 1700000000;  // below = invalid time

// Wi-Fi.
bool staticIp = false;
String wSsid, wPass;  // for WiFi.begin: wcfg strips apostrophes

// Configuration in memory.
bool pendingVerify = false;
// Two files in LittleFS, next to whatever another firmware has left there. The configuration compiled in is only the seed.
const char *const CONFIG_FILE = "/config.json", *const PROFILE_FILE = "/profile.json", *const TANK_FILE = "/tank.json";
bool seeded = false;  // running on the compiled configuration, not saved yet

// What the compiler does not find by itself in another file: default values, composed types, constants.
extern const char PAGE[];
std::unique_ptr<Config> compiledConfig();
std::unique_ptr<Config> savedConfig();
void mqttPub(const char *topic, const String &payload, bool retain = false);
String jnum(float v, int dec = 2);
extern String ownerToken;
void fxStart(int id, int in, int sp, uint32_t durMs, bool man, uint32_t elapsedMs = 0, uint32_t seed = 0);
void saveLast(bool force, const Color *src = nullptr);
void persistManual(int holdMin, bool keepExp = false);
void bleBegin();
void bleTick();
bool bleFault();
String bleJson();
