export interface AnnotationRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  kind?: 'decoration';
  regionId?: string;
}

export interface MeasuredAnnotation {
  id: string;
  fragments: AnnotationRect[];
  fontSize: number;
  naturalWidth: number;
  lineHeight: number;
  heightAtWidth: (width: number) => number;
  regionIds?: readonly string[];
}

export interface AnnotationPlacement {
  id: string;
  rect: AnnotationRect;
  anchor: AnnotationRect;
  placement: 'above' | 'right';
  compact: boolean;
  leader: { x: number; y: number }[];
  regionIds?: readonly string[];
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
  const line = fragments.filter(rect => Math.abs(rect.top - first.top) < 4);
  const left = Math.min(...line.map(rect => rect.left));
  const right = Math.max(...line.map(rect => rect.right));
  const top = Math.min(...line.map(rect => rect.top));
  return annotationRect(left, top, right - left, Math.max(...line.map(rect => rect.bottom)) - top);
}

function freeIntervals(top: number, height: number, left: number, right: number, obstacles: AnnotationRect[]): { left: number; right: number }[] {
  const blocked = obstacles.filter(rect => rect.top < top + height + 1.5 && rect.bottom > top - 1.5)
    .map(rect => ({ left: Math.max(left, rect.left - 2), right: Math.min(right, rect.right + 2) }))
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
  const start = { x: anchor.right - Math.min(3, anchor.width / 2), y: anchor.bottom + 1 };
  const end = { x: label.left - 3, y: label.top + Math.min(label.height / 2, 9) };
  if (Math.abs(end.x - start.x) < 13 && Math.abs(end.y - start.y) < 13) return [];
  const lane = Math.max(start.y + 2, Math.min(label.bottom + 2, start.y + 8));
  return [start, { x: start.x + 3, y: lane }, { x: end.x - 4, y: lane }, end];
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
    const sharesRegion = (regions: readonly string[] | undefined) => !item.regionIds || !regions || item.regionIds.some(id => regions.includes(id));
    const ownInk = occupied.filter(rect => !item.regionIds || rect.regionId === undefined || item.regionIds.includes(rect.regionId));
    const obstacles = [...ownInk, ...placed.filter(label => sharesRegion(label.regionIds)).map(label => label.rect)];
    const fits = (rect: AnnotationRect) => inside(rect, bounds) && !obstacles.some(obstacle => intersects(rect, obstacle, 1));
    let chosen: AnnotationPlacement | undefined;

    // Font size alone does not decide placement: even a heading can have an
    // empty line above it. Actual ink, label bounds, and collisions decide.
    if (item.naturalWidth <= Math.min(240, writing.width)) {
      const width = Math.max(12, item.naturalWidth);
      const height = item.heightAtWidth(width);
      const centered = first.left + (first.width - width) / 2;
      const positions = [centered, first.left, first.right - width];
      for (const x of positions) {
        const rect = annotationRect(Math.max(bounds.left, Math.min(x, bounds.right - width)), first.top - height - 2, width, height);
        if (fits(rect)) { chosen = { id: item.id, rect, anchor: first, placement: 'above', compact: false, leader: [] }; break; }
      }
    }

    if (!chosen) {
      const center = anchor.top + anchor.height / 2;
      const sameLineInk = ownInk.filter(rect => rect.kind !== 'decoration' && Math.abs(rect.top + rect.height / 2 - center) <= Math.max(5, Math.min(rect.height, anchor.height) * 0.55));
      const lineEnd = Math.max(anchor.right, ...sameLineInk.map(rect => rect.right));
      const top = anchor.top + Math.max(0, (anchor.height - item.lineHeight) / 2);
      const gaps = freeIntervals(top, item.lineHeight, lineEnd + 8, bounds.right, obstacles);
      for (const gap of gaps) {
        const width = Math.min(item.naturalWidth, 220, gap.right - gap.left);
        if (width < Math.min(48, item.naturalWidth)) continue;
        const rect = annotationRect(gap.left, top, width, item.heightAtWidth(width));
        if (fits(rect)) { chosen = { id: item.id, rect, anchor, placement: 'right', compact: false, leader: leader(anchor, rect) }; break; }
      }
    }

    if (!chosen) {
      const localY = [anchor.top + Math.max(0, (anchor.height - item.lineHeight) / 2), anchor.bottom + 2, anchor.bottom + 19, anchor.bottom + 34];
      for (const obstacle of obstacles) if (obstacle.bottom >= anchor.top - 15 && obstacle.bottom <= anchor.bottom + 55) localY.push(obstacle.bottom + 2);
      const uniqueY = [...new Set(localY.map(y => Math.round(y * 2) / 2))];
      const candidates: { rect: AnnotationRect; score: number }[] = [];
      for (const y of uniqueY) {
        const sameLine = y < anchor.bottom;
        const minimumX = sameLine ? anchor.right + 7 : Math.max(anchor.left, Math.min(anchor.right + 7, bounds.right - Math.min(160, item.naturalWidth)));
        const gaps = freeIntervals(y, item.lineHeight, Math.max(bounds.left, minimumX), bounds.right, obstacles);
        for (const gap of gaps) {
          const width = Math.min(item.naturalWidth, 220, gap.right - gap.left);
          if (width < Math.min(48, item.naturalWidth)) continue;
          const height = item.heightAtWidth(width);
          const rect = annotationRect(gap.left, y, width, height);
          if (!fits(rect)) continue;
          const horizontal = Math.max(0, rect.left - anchor.right);
          const vertical = Math.abs(rect.top + Math.min(rect.height / 2, 9) - (anchor.top + anchor.height / 2));
          const belowPenalty = rect.top >= anchor.bottom + 1 ? 1000 : 0;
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
      const width = 19;
      for (const y of [anchor.top + 2, anchor.bottom + 2, anchor.bottom + 20]) {
        const gaps = freeIntervals(y, item.lineHeight, Math.max(bounds.left, anchor.right + 4), bounds.right, obstacles);
        const gap = gaps.find(candidate => candidate.right - candidate.left >= width);
        if (!gap) continue;
        const rect = annotationRect(gap.left, y, width, item.lineHeight);
        if (fits(rect)) { chosen = { id: item.id, rect, anchor, placement: 'right', compact: true, leader: leader(anchor, rect) }; break; }
      }
    }
    if (chosen) { if(item.regionIds)chosen.regionIds=item.regionIds; placed.push(chosen); }
  }
  return placed;
}
