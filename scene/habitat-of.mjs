// Which habitat suits a profile.
export function habitatOf({ kind, outputs = [], id = '' }) {
  if (kind !== 'terrarium') return { marine: 'reef', greenhouse: 'greenhouse' }[kind] ?? 'planted';
  if (id.includes('gecko')) return 'gecko';
  return outputs.some((o) => o.role === 'mister') && !outputs.some((o) => o.role === 'heater') ? 'rainforest' : 'desert';
}
