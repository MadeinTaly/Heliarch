'use strict';

const { bandForTime } = require('../src/services/scheduleUtils');

describe('bandForTime', () => {
  test('mappa 06:00 a sunrise', () => {
    expect(bandForTime('06:00')).toBe('sunrise');
  });

  test('mappa 07:30 a sunrise', () => {
    expect(bandForTime('07:30')).toBe('sunrise');
  });

  test('mappa 09:00 a sunrise e 10:00 a morning (preset app originale)', () => {
    expect(bandForTime('09:00')).toBe('sunrise');
    expect(bandForTime('10:00')).toBe('morning');
  });

  test('mappa 11:00 a day', () => {
    expect(bandForTime('11:00')).toBe('day');
  });

  test('mappa 18:00 a afternoon', () => {
    expect(bandForTime('18:00')).toBe('afternoon');
  });

  test('mappa 19:00 a sunset', () => {
    expect(bandForTime('19:00')).toBe('sunset');
  });

  test('mappa 20:00 a evening', () => {
    expect(bandForTime('20:00')).toBe('evening');
  });

  test('mappa 22:00 a night', () => {
    expect(bandForTime('22:00')).toBe('night');
  });

  test('mappa 02:00 a latenight', () => {
    expect(bandForTime('02:00')).toBe('latenight');
  });

  test('mappa 00:00 (midnight) a night', () => {
    expect(bandForTime('00:00')).toBe('night');
  });

  test('mappa 04:59 a latenight', () => {
    expect(bandForTime('04:59')).toBe('latenight');
  });

  test('ritorna null per input invalido', () => {
    expect(bandForTime('25:00')).toBeNull();
    expect(bandForTime('invalid')).toBeNull();
    expect(bandForTime(null)).toBeNull();
    expect(bandForTime(undefined)).toBeNull();
  });
});
