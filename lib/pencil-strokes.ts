// Deterministic graphite geometry; x/y are local to one measured line fragment.
export function pencilStroke(width: number, seed: number): string {
  if (!Number.isFinite(width) || width <= 0) return '';
  const amplitude = Math.max(.08, Math.min(1.65, (width - 35) / 100));
  const phase = seed * 1.71;
  const wave = (x: number) => amplitude * (Math.sin(x / 28 + phase) + .35 * Math.sin(x / 11 + phase * 2));
  const f = (n: number) => n.toFixed(2);
  const cap = Math.min(5, width / 4);
  let path = `M0,${f(wave(0) + .8)} Q${f(cap * .35)},${f(wave(cap) - .65)} ${f(cap)},${f(wave(cap))}`;
  for (let x = cap + 4; x < width - cap; x += 4) path += ` L${f(x)},${f(wave(x))}`;
  path += ` L${f(width - cap)},${f(wave(width - cap))} Q${f(width - cap * .25)},${f(wave(width) + .8)} ${f(width)},${f(wave(width) - .45)}`;
  return path;
}

export function graphiteGrain(count = 340) {
  let state = 78137;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  return Array.from({ length: count }, () => ({ x: random() * 32, y: random() * 32, radius: .12 + random() * .52, opacity: .25 + random() * .7 }));
}
