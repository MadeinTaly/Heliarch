// What a device keeps and people may change later: one row each, and nowhere else. From here come the configuration the
// firmware reads, the export, the pretend devices and firmware/heliarch/settings.h (`npm run settings` writes it again).
//   id    name in the configuration and in /api/config       nvs   name in the memory of the device, 15 characters at most
//   at    place in the profile; none = only the app sets it  rule  function of core.h that accepts a text, and the hint for who gets it wrong
export const SETTINGS = [
  { id: 'masterPower', nvs: 'master', type: 'number', min: 0, max: 100, usual: 100 },
  { id: 'gamma', nvs: 'gamma', type: 'number', min: 0.5, max: 3, usual: 1, at: 'lamp.gamma' },
  { id: 'effects_enabled', nvs: 'fxon', type: 'flag', usual: true, at: 'features.effects' },
  { id: 'effects_cap', nvs: 'fxcap', type: 'whole', min: 0, max: 100, usual: 100 },
  { id: 'pwm_hz', nvs: 'pwmhz', type: 'whole', min: 100, max: 40000, usual: 1000, at: 'lamp.freq_hz' },
  { id: 'mqtt', nvs: 'mqtt', type: 'text', size: 120, rule: 'mqttOk', hint: 'mqtt://host:port, or empty', usual: '', at: 'firmware.mqtt' },
  { id: 'ui_url', nvs: 'uiurl', type: 'text', size: 120, rule: 'uiUrlOk', hint: 'http(s)://.../', usual: '', at: 'firmware.ui_url' },
  { id: 'tz', nvs: 'tz', type: 'text', size: 63, rule: 'tzRuleOk', hint: 'a POSIX rule', usual: 'UTC0', at: 'firmware.timezone.rule' },
  { id: 'tz_name', nvs: 'tzname', type: 'text', size: 47, rule: 'tzNameOk', hint: 'an IANA name', usual: 'UTC', at: 'firmware.timezone.name' },
  { id: 'access', nvs: 'access', type: 'text', size: 7, rule: 'accessOk', hint: 'open, light or look', usual: 'open', at: 'firmware.access' },
  { id: 'nickname', nvs: 'nick', type: 'text', size: 64, rule: 'nicknameOk', hint: 'without quotes, backslashes or <>', usual: '', at: 'nickname' },
  { id: 'theme', nvs: 'theme', type: 'text', size: 15, rule: 'themeOk', hint: 'lower case letters', usual: '', at: 'theme' }
];
const PLACED = SETTINGS.filter((s) => s.at), dig = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);

export const usual = () => Object.fromEntries(SETTINGS.map((s) => [s.id, s.usual]));
// profile -> { id: value }, with the usual value where the profile is silent.
export const values = (profile) => Object.fromEntries(PLACED.map((s) => [s.id, dig(profile, s.at) ?? s.usual]));

// The profile with the values in use in place of those it was written with. What is back to usual is left out, except the
// time zone: without one, an import would take that of whoever imports it.
export function withValues(profile, live) {
  const put = (o, [key, ...rest], v) => {
    const { [key]: old, ...others } = o ?? {}, next = rest.length ? put(old, rest, v) : v;
    return next === undefined ? (Object.keys(others).length ? others : undefined) : { ...o, [key]: next };
  };
  const used = PLACED.filter((s) => live[s.id] !== undefined), shared = used.filter((s) => s.at.startsWith('lamp.')).map((s) => s.at.slice(5));
  // The value in use is that of the whole lamp: a light may not go on saying another.
  const bare = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !shared.includes(k))), { channels, outputs } = profile;
  const p = { ...profile, ...(channels && { channels: channels.map(bare) }), ...(outputs && { outputs: outputs.map((o) => (o.role === 'light' ? bare(o) : o)) }) };
  return used.reduce((q, s) => put(q, s.at.split('.'), live[s.id] === s.usual && !s.id.startsWith('tz') ? undefined : live[s.id]), p);
}

// settings.h: the same table for the compiler, as lists the firmware goes through.
export function settingsHeader() {
  const range = (s) => `X(${s.id}, "${s.nvs}", ${s.min}, ${s.max}, ${s.usual})`;
  const row = { number: range, whole: range, flag: (s) => `X(${s.id}, "${s.nvs}", ${s.usual})`, text: (s) => `X(${s.id}, "${s.nvs}", ${s.size}, ${s.rule}, ${JSON.stringify(s.hint)}, ${JSON.stringify(s.usual)})` };
  const list = (name, what, rows) => `// ${what}\n#define ${name}(X) \\\n${rows.map((r) => `  ${r}`).join(' \\\n')}\n`, of = (type) => SETTINGS.filter((s) => s.type === type).map(row[type]);
  return `// Generated from profile/settings.mjs by \`npm run settings\`: do not edit.
#pragma once
${list('SETTINGS_NUMBER', 'name, key in memory, least, most, usual', of('number'))}${list('SETTINGS_WHOLE', 'name, key in memory, least, most, usual', of('whole'))}${list('SETTINGS_FLAG', 'name, key in memory, usual', of('flag'))}${list('SETTINGS_TEXT', 'name, key in memory, longest, rule, hint, usual', of('text'))}// An import replaces these: the profile says them.
#define SETTINGS_IN_PROFILE ${PLACED.map((s) => `"${s.nvs}"`).join(', ')}
`;
}
