// What the two WLED drivers share.
export const STRIP = 'M3 9h18v6H3zM7 12h.01M12 12h.01M17 12h.01M7 18v2M12 18v2M17 18v2';
export async function info(call, address, adjustable) {
  const { brand, name, ver, leds } = await call(address, '/json/info') ?? {};
  if (brand !== 'WLED') throw new Error('Something answers, but it is not WLED.');
  if (Boolean(leds?.cct) !== adjustable) throw new Error(adjustable ? 'This WLED has no adjustable white: choose the colour strip.' : 'This WLED has an adjustable white: choose that type.');
  return `${name ?? 'WLED'} ${ver ?? ''}`.trim();
}
