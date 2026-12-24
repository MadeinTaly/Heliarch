// The habitats that can be drawn, and which one suits a profile that does not say. `none` is a lamp without a tank.
export const HABITATS = { none: 'No tank', reef: 'Reef tank', planted: 'Planted tank', desert: 'Desert terrarium', gecko: 'Leopard gecko terrarium', rainforest: 'Rainforest vivarium', crested: 'Crested gecko vivarium', greenhouse: 'Greenhouse' };
// A `tank` described by its keeper comes first: it is handed over as it is.
export function habitatOf({ kind, outputs = [], id = '', habitat, tank }) {
  if (Object.keys(tank ?? {}).some((k) => k !== 'icon')) return tank;
  if (habitat) return habitat;
  if (kind !== 'terrarium') return { marine: 'reef', greenhouse: 'greenhouse' }[kind] ?? 'planted';
  if (id.includes('gecko')) return 'gecko';
  return outputs.some((o) => o.role === 'mister') && !outputs.some((o) => o.role === 'heater') ? 'rainforest' : 'desert';
}
