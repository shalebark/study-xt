export const ANNOTATION_UI_SCALE = 1.75;
export const annotationPixels = (value: number): number => value * ANNOTATION_UI_SCALE;
export const ANNOTATION_LABEL = Object.freeze({ fontSize: annotationPixels(15), lineHeight: annotationPixels(19), padding: annotationPixels(6) });
const px = annotationPixels;

export interface AnnotationRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  kind?: 'decoration';
}

export interface MeasuredAnnotation {
  id: string;
  fragments: AnnotationRect[];
  fontSize: number;
  naturalWidth: number;
  lineHeight: number;
  heightAtWidth: (width: number) => number;
}

export interface AnnotationPlacement {
  id: string;
  rect: AnnotationRect;
  anchor: AnnotationRect;
  placement: 'above' | 'right';
  compact: boolean;
  leader: { x: number; y: number }[];
}

export function annotationRect(left: number, top: number, width: number, height: number): AnnotationRect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function intersects(a: AnnotationRect, b: AnnotationRect, gap = 0): boolean {
  return a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function inside(rect: AnnotationRect, bounds: AnnotationRect): boolean {
  return rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
}

function firstLine(fragments: AnnotationRect[]): AnnotationRect {
  const first = fragments[0];
  const line = fragments.filter(rect => Math.abs(rect.top - first.top) < px(4));
  const left = Math.min(...line.map(rect => rect.left));
  const right = Math.max(...line.map(rect => rect.right));
  const top = Math.min(...line.map(rect => rect.top));
  return annotationRect(left, top, right - left, Math.max(...line.map(rect => rect.bottom)) - top);
}

function freeIntervals(top: number, height: number, left: number, right: number, obstacles: AnnotationRect[]): { left: number; right: number }[] {
  const blocked = obstacles.filter(rect => rect.top < top + height + px(1.5) && rect.bottom > top - px(1.5))
    .map(rect => ({ left: Math.max(left, rect.left - px(2)), right: Math.min(right, rect.right + px(2)) }))
    .filter(rect => rect.right > rect.left).sort((a, b) => a.left - b.left);
  const gaps: { left: number; right: number }[] = [];
  let cursor = left;
  for (const rect of blocked) {
    if (rect.left > cursor) gaps.push({ left: cursor, right: rect.left });
    cursor = Math.max(cursor, rect.right);
  }
  if (cursor < right) gaps.push({ left: cursor, right });
  return gaps;
}

function leader(anchor: AnnotationRect, label: AnnotationRect): { x: number; y: number }[] {
  const start = { x: anchor.right - Math.min(px(3), anchor.width / 2), y: anchor.bottom + px(1) };
  const end = { x: label.left - px(3), y: label.top + Math.min(label.height / 2, px(9)) };
  if (Math.abs(end.x - start.x) < px(13) && Math.abs(end.y - start.y) < px(13)) return [];
  const lane = Math.max(start.y + px(2), Math.min(label.bottom + px(2), start.y + px(8)));
  return [start, { x: start.x + px(3), y: lane }, { x: end.x - px(4), y: lane }, end];
}

/** Places ink in measured whitespace. It never changes document geometry. */
export function layoutCorrectionAnnotations(
  annotations: MeasuredAnnotation[],
  occupied: AnnotationRect[],
  bounds: AnnotationRect,
  writing: AnnotationRect,
): AnnotationPlacement[] {
  const placed: AnnotationPlacement[] = [];
  const ordered = [...annotations].filter(item => item.fragments.length).sort((a, b) => a.fragments[0].top - b.fragments[0].top || a.fragments[0].left - b.fragments[0].left);
  for (const item of ordered) {
    const fragments = [...item.fragments].sort((a, b) => a.top - b.top || a.left - b.left);
    const first = firstLine(fragments);
    const anchor = fragments.at(-1)!;
    const obstacles = [...occupied, ...placed.map(label => label.rect)];
    const fits = (rect: AnnotationRect) => inside(rect, bounds) && !obstacles.some(obstacle => intersects(rect, obstacle, px(1)));
    let chosen: AnnotationPlacement | undefined;

    // Font size alone does not decide placement: even a heading can have an
    // empty line above it. Actual ink, label bounds, and collisions decide.
    if (item.naturalWidth <= Math.min(px(240), writing.width)) {
      const width = Math.max(px(12), item.naturalWidth);
      const height = item.heightAtWidth(width);
      const centered = first.left + (first.width - width) / 2;
      const positions = [centered, first.left, first.right - width];
      for (const x of positions) {
        const rect = annotationRect(Math.max(bounds.left, Math.min(x, bounds.right - width)), first.top - height - px(2), width, height);
        if (fits(rect)) { chosen = { id: item.id, rect, anchor: first, placement: 'above', compact: false, leader: [] }; break; }
      }
    }

    if (!chosen) {
      const center = anchor.top + anchor.height / 2;
      const sameLineInk = occupied.filter(rect => rect.kind !== 'decoration' && Math.abs(rect.top + rect.height / 2 - center) <= Math.max(px(5), Math.min(rect.height, anchor.height) * 0.55));
      const lineEnd = Math.max(anchor.right, ...sameLineInk.map(rect => rect.right));
      const top = anchor.top + Math.max(0, (anchor.height - item.lineHeight) / 2);
      const gaps = freeIntervals(top, item.lineHeight, lineEnd + px(8), bounds.right, obstacles);
      for (const gap of gaps) {
        const width = Math.min(item.naturalWidth, px(220), gap.right - gap.left);
        if (width < Math.min(px(48), item.naturalWidth)) continue;
        const rect = annotationRect(gap.left, top, width, item.heightAtWidth(width));
        if (fits(rect)) { chosen = { id: item.id, rect, anchor, placement: 'right', compact: false, leader: leader(anchor, rect) }; break; }
      }
    }

    if (!chosen) {
      const localY = [anchor.top + Math.max(0, (anchor.height - item.lineHeight) / 2), anchor.bottom + px(2), anchor.bottom + px(19), anchor.bottom + px(34)];
      for (const obstacle of obstacles) if (obstacle.bottom >= anchor.top - px(15) && obstacle.bottom <= anchor.bottom + px(55)) localY.push(obstacle.bottom + px(2));
      const uniqueY = [...new Set(localY.map(y => Math.round(y * 2) / 2))];
      const candidates: { rect: AnnotationRect; score: number }[] = [];
      for (const y of uniqueY) {
        const sameLine = y < anchor.bottom;
        const minimumX = sameLine ? anchor.right + px(7) : Math.max(anchor.left, Math.min(anchor.right + px(7), bounds.right - Math.min(px(160), item.naturalWidth)));
        const gaps = freeIntervals(y, item.lineHeight, Math.max(bounds.left, minimumX), bounds.right, obstacles);
        for (const gap of gaps) {
          const width = Math.min(item.naturalWidth, px(220), gap.right - gap.left);
          if (width < Math.min(px(48), item.naturalWidth)) continue;
          const height = item.heightAtWidth(width);
          const rect = annotationRect(gap.left, y, width, height);
          if (!fits(rect)) continue;
          const horizontal = Math.max(0, rect.left - anchor.right);
          const vertical = Math.abs(rect.top + Math.min(rect.height / 2, px(9)) - (anchor.top + anchor.height / 2));
          const belowPenalty = rect.top >= anchor.bottom + px(1) ? px(1000) : 0;
          candidates.push({ rect, score: belowPenalty + horizontal + vertical * 2.4 + Math.max(0, height - item.lineHeight) * 0.2 });
        }
      }
      candidates.sort((a, b) => a.score - b.score);
      if (candidates[0]) {
        const rect = candidates[0].rect;
        chosen = { id: item.id, rect, anchor, placement: 'right', compact: false, leader: leader(anchor, rect) };
      }
    }

    // On a narrow, fully occupied line a small local ellipsis opens the full
    // replacement. This is preferable to covering text or a detached notes list.
    if (!chosen) {
      const width = px(19);
      for (const y of [anchor.top + px(2), anchor.bottom + px(2), anchor.bottom + px(20)]) {
        const gaps = freeIntervals(y, item.lineHeight, Math.max(bounds.left, anchor.right + px(4)), bounds.right, obstacles);
        const gap = gaps.find(candidate => candidate.right - candidate.left >= width);
        if (!gap) continue;
        const rect = annotationRect(gap.left, y, width, item.lineHeight);
        if (fits(rect)) { chosen = { id: item.id, rect, anchor, placement: 'right', compact: true, leader: leader(anchor, rect) }; break; }
      }
    }
    if (chosen) placed.push(chosen);
  }
  return placed;
}
