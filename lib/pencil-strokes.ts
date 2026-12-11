// Stable gesture choices: most strokes keep their momentum in a straight line.
export function pencilStrokeKind(seed: number): 'I' | 'C' | 'S' {
  const slot = ((Math.trunc(seed) * 7 + 3) % 20 + 20) % 20;
  return slot < 14 ? 'I' : slot < 19 ? 'C' : 'S';
}

// One straight gesture, one parabola, or two tangent-matched parabolas.
export function pencilStroke(width: number, seed: number): string {
  if (!Number.isFinite(width) || width <= 0) return '';
  const f = (n: number) => n.toFixed(2);
  const sign = Math.abs(seed) % 2 ? -1 : 1;
  const drift = [0, .35, -.3, .2, -.45, .1][Math.abs(Math.trunc(seed)) % 6] * 1.75;
  const bend = Math.max(.14, Math.min(4.55, (width - 43.75) * .012)) * sign;
  const kind = pencilStrokeKind(seed);
  if (kind === 'I') return `M0,0 L${f(width)},${f(drift)}`;
  if (kind === 'C') return `M0,0 Q${f(width/2)},${f(bend*2 + drift/2)} ${f(width)},${f(drift)}`;
  return `M0,0 Q${f(width/4)},${f(-bend*2)} ${f(width/2)},${f(drift/2)} Q${f(width*.75)},${f(bend*2 + drift)} ${f(width)},${f(drift)}`;
}

export function graphiteGrain(count = 400) {
  let state = 78137;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const side = Math.ceil(Math.sqrt(count));
  const cell = 56 / side;
  // Jittered cells avoid the large clumps and bare patches of random scatter.
  return Array.from({ length: count }, (_, index) => ({
    x: (index % side + .25 + random() * .5) * cell,
    y: (Math.floor(index / side) + .25 + random() * .5) * cell,
    radius: (.22 + random() * .18) * 1.75,
    opacity: .18 + random() * .2,
  }));
}
