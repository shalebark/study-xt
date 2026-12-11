export interface EditorCoordinateFrame {
  /** Viewport coordinates of the host's scrolled padding-box origin. */
  left: number;
  top: number;
  scale: number;
}

export interface EditorRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

type RectInput = Pick<EditorRect, 'left' | 'top' | 'width' | 'height'>;

/** Canvas zoom is a world transform; computed styles remain in world CSS pixels. */
export function editorScale(element: Element | null): number {
  const value = Number(element?.closest('.canvas-paper[data-canvas-zoom]')?.getAttribute('data-canvas-zoom'));
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function editorCoordinateFrame(host: HTMLElement, scale = editorScale(host)): EditorCoordinateFrame {
  const rect = host.getBoundingClientRect();
  return {
    left: rect.left + (host.clientLeft - host.scrollLeft) * scale,
    top: rect.top + (host.clientTop - host.scrollTop) * scale,
    scale,
  };
}

/** Convert measured client geometry once, keeping border/scroll offsets in CSS units. */
export function localDOMRect(rect: RectInput, frame: EditorCoordinateFrame): EditorRect {
  const left = (rect.left - frame.left) / frame.scale;
  const top = (rect.top - frame.top) / frame.scale;
  const width = rect.width / frame.scale;
  const height = rect.height / frame.scale;
  return { left, top, width, height, right: left + width, bottom: top + height };
}

/** Used by viewport portals, which must not inherit the canvas transform. */
export function clientDOMRect(rect: RectInput, frame: EditorCoordinateFrame): EditorRect {
  const left = frame.left + rect.left * frame.scale;
  const top = frame.top + rect.top * frame.scale;
  const width = rect.width * frame.scale;
  const height = rect.height * frame.scale;
  return { left, top, width, height, right: left + width, bottom: top + height };
}
