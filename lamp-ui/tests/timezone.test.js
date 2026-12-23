'use strict';

const { posixTz } = require('../src/services/timezone');

test.each([
  ['Europe/Rome', '<+01>-1<+02>,M3.5.0/2,M10.5.0/3'],
  ['Europe/London', '<+00>0<+01>,M3.5.0/1,M10.5.0/2'],
  ['America/New_York', '<-05>5<-04>,M3.2.0/2,M11.1.0/2'],
  ['Australia/Sydney', '<+10>-10<+11>,M10.1.0/2,M4.1.0/3'],
  ['Australia/Lord_Howe', '<+1030>-10:30<+11>-11,M10.1.0/2,M4.1.0/2'],
  ['Asia/Tokyo', '<+09>-9'],
  ['Asia/Kolkata', '<+0530>-5:30'],
  ['UTC', '<+00>0']
])('%s -> %s', (zone, posix) => { expect(posixTz(zone, 2026)).toBe(posix); });

test('ora legale irregolare (Ramadan) e fuso inesistente: errore', () => {
  expect(() => posixTz('Africa/Casablanca', 2026)).toThrow(/irregolare/);
  expect(() => posixTz('Marte/Olympus', 2026)).toThrow(RangeError);
});
