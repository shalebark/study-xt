import { CANVAS_WIDTH, ROW_HEIGHT, overviewGeometry, type CanvasRectangle, type CanvasSize, type CanvasViewport, type OverviewGeometry } from './canvas.ts';

export const MIN_NOTEBOOK_ZOOM = 0.5;
export const MAX_NOTEBOOK_ZOOM = 2;
export interface NotebookPoint { x: number; y: number }
export interface NotebookCamera { zoom: number; scrollLeft: number; scrollTop: number }
export interface NotebookScrollLimits { maxLeft?: number; maxTop?: number }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const nonnegative = (value: number) => finite(value) ? Math.max(0, value) : 0;
const positiveZoom = (value: number) => finite(value) && value > 0 ? value : 1;
const safePoint = (value: NotebookPoint | undefined): NotebookPoint => ({ x: value && finite(value.x) ? value.x : 0, y: value && finite(value.y) ? value.y : 0 });

export function clampNotebookZoom(value: number): number {
  return Math.max(MIN_NOTEBOOK_ZOOM, Math.min(MAX_NOTEBOOK_ZOOM, finite(value) ? value : 1));
}

export function clampNotebookScroll(scroll: NotebookPoint, limits: NotebookScrollLimits = {}): NotebookPoint {
  return {
    x: Math.min(nonnegative(scroll.x), finite(limits.maxLeft) ? nonnegative(limits.maxLeft) : Infinity),
    y: Math.min(nonnegative(scroll.y), finite(limits.maxTop) ? nonnegative(limits.maxTop) : Infinity),
  };
}

/** Zoom is a local camera change. Font sizes and stored document data stay put. */
export function centeredZoomCamera(camera: NotebookCamera, requestedZoom: number, viewport: CanvasSize,
  origins: { before?: NotebookPoint; after?: NotebookPoint } = {}, limits: NotebookScrollLimits = {}): NotebookCamera {
  const zoom = clampNotebookZoom(requestedZoom), previousZoom = positiveZoom(camera.zoom);
  const before = safePoint(origins.before), after = safePoint(origins.after ?? origins.before);
  const centerX = nonnegative(viewport.width) / 2, centerY = nonnegative(viewport.height) / 2;
  const worldX = (nonnegative(camera.scrollLeft) + centerX - before.x) / previousZoom;
  const worldY = (nonnegative(camera.scrollTop) + centerY - before.y) / previousZoom;
  const scroll = clampNotebookScroll({ x: after.x + worldX * zoom - centerX, y: after.y + worldY * zoom - centerY }, limits);
  return { zoom, scrollLeft: scroll.x, scrollTop: scroll.y };
}

/** Convert the native scroller's viewport to unscaled paper coordinates. */
export function notebookViewport(camera: NotebookCamera, viewport: CanvasSize, paperOrigin: NotebookPoint = { x: 0, y: 0 }): CanvasViewport {
  const zoom = positiveZoom(camera.zoom), origin = safePoint(paperOrigin);
  return { x: (nonnegative(camera.scrollLeft) - origin.x) / zoom, y: (nonnegative(camera.scrollTop) - origin.y) / zoom, width: nonnegative(viewport.width) / zoom, height: nonnegative(viewport.height) / zoom };
}

/** A click has zero delta, so it never jumps the notebook to a new location. */
export function overviewDragScrollDelta(delta: NotebookPoint, thumbnailScale: number, notebookZoom = 1): NotebookPoint {
  if (!finite(thumbnailScale) || thumbnailScale <= 0) return { x: 0, y: 0 };
  const factor = positiveZoom(notebookZoom) / thumbnailScale;
  return { x: finite(delta.x) ? delta.x * factor : 0, y: finite(delta.y) ? delta.y * factor : 0 };
}

/** Clip before fitting: a viewport partly in the page margin must stay partial. */
export function notebookOverviewGeometry(world: CanvasSize, viewport: CanvasViewport, preview: CanvasSize, padding = 8): OverviewGeometry {
  const width = finite(world.width) && world.width > 0 ? world.width : CANVAS_WIDTH;
  const height = finite(world.height) && world.height > 0 ? world.height : ROW_HEIGHT;
  const x = finite(viewport.x) ? viewport.x : 0, y = finite(viewport.y) ? viewport.y : 0;
  const clip = (value: number, maximum: number) => Math.max(0, Math.min(maximum, value));
  const left = clip(x, width), top = clip(y, height);
  const right = clip(x + nonnegative(viewport.width), width), bottom = clip(y + nonnegative(viewport.height), height);
  return overviewGeometry({ width, height }, { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }, preview, padding);
}

/** Existing rectangle metadata keeps its 940-unit horizontal coordinate basis. */
export function paperXToStoredX(paperX: number, paperWidth: number): number {
  const width = finite(paperWidth) && paperWidth > 0 ? paperWidth : CANVAS_WIDTH;
  return Math.max(0, Math.min(width, finite(paperX) ? paperX : 0)) / width * CANVAS_WIDTH;
}
export function storedXToPaperX(storedX: number, paperWidth: number): number {
  const width = finite(paperWidth) && paperWidth > 0 ? paperWidth : CANVAS_WIDTH;
  return Math.max(0, Math.min(CANVAS_WIDTH, finite(storedX) ? storedX : 0)) / CANVAS_WIDTH * width;
}
export function rectangleOnPaper(rectangle: CanvasRectangle, paperWidth: number): CanvasViewport {
  return {
    x: storedXToPaperX(rectangle.x, paperWidth),
    y: nonnegative(rectangle.row) * ROW_HEIGHT,
    width: storedXToPaperX(rectangle.width, paperWidth),
    height: Math.max(1, finite(rectangle.heightRows) ? rectangle.heightRows : 1) * ROW_HEIGHT,
  };
}
