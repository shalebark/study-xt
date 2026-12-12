import type { DocNode } from './model.ts';

export const CANVAS_WIDTH = 940;
export const ROW_HEIGHT = 30;
export const MIN_REGION_WIDTH = 24;
export const MAX_CANVAS_ROWS = 100000;
export const MAX_CANVAS_REGIONS = 500;
export const MAX_CANVAS_RECTANGLES = 1000;

export interface NotebookFlowGeometry { x: number; row: number; width: number }
export const DEFAULT_FLOW_GEOMETRY: Readonly<NotebookFlowGeometry> = Object.freeze({ x: 0, row: 0, width: CANVAS_WIDTH });
export interface CanvasRegionAttributes extends NotebookFlowGeometry { id: string }
export interface CanvasRectangle extends CanvasRegionAttributes { heightRows: number }
export interface StoredCanvasRegion extends CanvasRegionAttributes { blockCount: number }
export interface CanvasMetadata { version: 1 | 2; rectangles: CanvasRectangle[]; regions?: StoredCanvasRegion[]; flowBlockCount?: number; flow?: NotebookFlowGeometry }
export interface CanvasBounds { x: number; y: number; left: number; top: number; right: number; bottom: number; width: number; height: number }
export interface CanvasSize { width: number; height: number }
export interface CanvasViewport extends CanvasSize { x: number; y: number }
export interface OverviewGeometry { scale: number; offsetX: number; offsetY: number; width: number; height: number; viewport: CanvasViewport }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const plainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

export function snapRow(pixelY: number): number { return clamp(Math.round((finite(pixelY) ? pixelY : 0) / ROW_HEIGHT), 0, MAX_CANVAS_ROWS); }
export function clampRegionWidth(width: number, minimum = MIN_REGION_WIDTH): number {
  return clamp(finite(width) ? width : CANVAS_WIDTH, clamp(minimum, 1, CANVAS_WIDTH), CANVAS_WIDTH);
}
export function clampRegionX(x: number, width = MIN_REGION_WIDTH): number {
  return clamp(finite(x) ? x : 0, 0, CANVAS_WIDTH - clampRegionWidth(width, 1));
}

export function regionBounds(region: Pick<CanvasRegionAttributes, 'x' | 'row' | 'width'> & { heightRows?: number }, measuredHeightPx?: number): CanvasBounds {
  const width = clampRegionWidth(region.width, 1);
  const x = clampRegionX(region.x, width);
  const y = clamp(Math.round(finite(region.row) ? region.row : 0), 0, MAX_CANVAS_ROWS) * ROW_HEIGHT;
  const rows = finite(region.heightRows) ? clamp(region.heightRows, 1, MAX_CANVAS_ROWS) : 1;
  const height = finite(measuredHeightPx) ? Math.max(ROW_HEIGHT, measuredHeightPx) : rows * ROW_HEIGHT;
  return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height };
}

export function canvasMetadata(doc: DocNode): CanvasMetadata | null {
  const value = doc.attrs?.canvas;
  return plainObject(value) && (value.version === 1 || value.version === 2) && Array.isArray(value.rectangles) ? value as unknown as CanvasMetadata : null;
}

export function canvasExtent(doc: DocNode, measuredHeights: Record<string, number> = {}): CanvasSize {
  let height = ROW_HEIGHT;
  const flow=(doc.content??[]).find(node=>node.type==='notebookFlow');
  const flowGeometry=flow?.attrs??canvasMetadata(doc)?.flow;
  if(flowGeometry) height=Math.max(height,regionBounds(flowGeometry as unknown as NotebookFlowGeometry,measuredHeights.flow).bottom);
  const viewRegions=(doc.content??[]).filter(node=>node.type==='canvasRegion'&&node.attrs).map(node=>node.attrs as unknown as CanvasRegionAttributes);
  for (const region of viewRegions.length?viewRegions:canvasMetadata(doc)?.regions??[]) {
    height = Math.max(height, regionBounds(region, measuredHeights[region.id]).bottom);
  }
  for (const rectangle of canvasMetadata(doc)?.rectangles ?? []) height = Math.max(height, regionBounds(rectangle).bottom);
  return { width: CANVAS_WIDTH, height };
}

/** Fit world coordinates into the overview; the viewport rectangle is clipped. */
export function overviewGeometry(world: CanvasSize, viewport: CanvasViewport, preview: CanvasSize, padding = 8): OverviewGeometry {
  const worldWidth = Math.max(1, finite(world.width) ? world.width : CANVAS_WIDTH);
  const worldHeight = Math.max(1, finite(world.height) ? world.height : ROW_HEIGHT);
  const previewWidth = Math.max(1, finite(preview.width) ? preview.width : 1);
  const previewHeight = Math.max(1, finite(preview.height) ? preview.height : 1);
  const inset = clamp(finite(padding) ? padding : 8, 0, Math.min(previewWidth, previewHeight) / 2);
  const scale = Math.max(Number.EPSILON, Math.min(Math.max(0, previewWidth - inset * 2) / worldWidth, Math.max(0, previewHeight - inset * 2) / worldHeight));
  const width = worldWidth * scale, height = worldHeight * scale;
  const offsetX = (previewWidth - width) / 2, offsetY = (previewHeight - height) / 2;
  const x = clamp(finite(viewport.x) ? viewport.x : 0, 0, worldWidth);
  const y = clamp(finite(viewport.y) ? viewport.y : 0, 0, worldHeight);
  const right = clamp(x + Math.max(0, finite(viewport.width) ? viewport.width : 0), x, worldWidth);
  const bottom = clamp(y + Math.max(0, finite(viewport.height) ? viewport.height : 0), y, worldHeight);
  return { scale, offsetX, offsetY, width, height, viewport: { x: offsetX + x * scale, y: offsetY + y * scale, width: (right - x) * scale, height: (bottom - y) * scale } };
}

/** Called by the editor on a canvas interaction, never as a storage migration. */
export function ensureCanvasDocument(doc: DocNode, options: { regionId?: string } = {}): DocNode {
  if(canvasMetadata(doc)?.version===2||(doc.content??[]).some(node=>node.type==='notebookFlow')) return ensureNotebookDocument(doc);
  validateCanvasDocument(doc);
  const regions = (doc.content ?? []).filter(node => node.type === 'canvasRegion');
  if (regions.length) {
    if (canvasMetadata(doc)) return doc;
    return { ...doc, attrs: { ...doc.attrs, canvas: { version: 1, rectangles: [] } } };
  }
  const stored=canvasMetadata(doc);
  if (stored?.regions?.length) {
    const original=structuredClone(doc);
    const {regions,...canvas}=original.attrs!.canvas as unknown as CanvasMetadata;
    let offset=0;
    const content=regions!.map(({blockCount,...attrs})=>{
      const children=original.content!.slice(offset,offset+blockCount);offset+=blockCount;
      return {type:'canvasRegion',attrs,content:children} as DocNode;
    });
    return {...original,attrs:{...original.attrs,canvas},content};
  }
  const regionId = options.regionId ?? crypto.randomUUID();
  if (!uuid(regionId)) throw new Error('Canvas region IDs must be UUIDs.');
  // This one-time conversion must not alias an immutable review snapshot or
  // cached legacy page when a caller subsequently edits the returned region.
  const original = structuredClone(doc);
  const metadata = canvasMetadata(original);
  const canvas:CanvasMetadata={version:1,rectangles:metadata?.rectangles??[]};
  const result: DocNode = { ...original, attrs: { ...original.attrs, canvas }, content: [{ type: 'canvasRegion', attrs: { id: regionId, x: 0, row: 0, width: CANVAS_WIDTH }, content: original.content?.length ? original.content : [{ type: 'paragraph' }] }] };
  validateCanvasDocument(result);
  return result;
}

/** Store ordinary blocks so an older non-canvas renderer cannot lose writing. */
export function flattenCanvasDocument(viewDoc:DocNode):DocNode {
  if((viewDoc.content??[]).some(node=>node.type==='notebookFlow')) return flattenNotebookDocument(viewDoc);
  validateCanvasDocument(viewDoc);
  if (!(viewDoc.content??[]).some(node=>node.type==='canvasRegion')) return viewDoc;
  const original=structuredClone(viewDoc);
  const rectangles=canvasMetadata(original)?.rectangles??[];
  const regions:StoredCanvasRegion[]=[];
  const content:DocNode[]=[];
  for(const node of original.content??[]) {
    const attrs=node.attrs as unknown as CanvasRegionAttributes;
    regions.push({id:attrs.id,x:attrs.x,row:attrs.row,width:attrs.width,blockCount:node.content!.length});
    content.push(...node.content!);
  }
  const result:DocNode={...original,attrs:{...original.attrs,canvas:{version:1,rectangles,regions}},content};
  validateCanvasDocument(result);
  return result;
}

/** Main-flow editing remains ordinary; only explicit v2 mappings activate floats. */
export function ensureNotebookDocument(doc:DocNode):DocNode {
  validateCanvasDocument(doc);
  if(doc.content?.[0]?.type==='notebookFlow') {
    const geometry=doc.content[0].attrs;
    if(canvasMetadata(doc)?.version===2&&geometry&&Object.keys(geometry).length===3) return doc;
    const original=structuredClone(doc);
    original.content![0].attrs={...DEFAULT_FLOW_GEOMETRY,...original.content![0].attrs};
    return {...original,attrs:{...original.attrs,canvas:{version:2,rectangles:canvasMetadata(original)?.rectangles??[]}}};
  }
  if((doc.content??[]).some(node=>node.type==='canvasRegion')) return ensureNotebookDocument(flattenCanvasDocument(doc));
  const original=structuredClone(doc),metadata=canvasMetadata(original);
  let flow=original.content?.length?original.content:[{type:'paragraph'}];
  const floating:DocNode[]=[];
  if(metadata?.version===2) {
    flow=original.content!.slice(0,metadata.flowBlockCount!);
    let offset=metadata.flowBlockCount!;
    for(const {blockCount,...attrs} of metadata.regions!) {
      floating.push({type:'canvasRegion',attrs,content:original.content!.slice(offset,offset+blockCount)});
      offset+=blockCount;
    }
  }
  const result:DocNode={...original,attrs:{...original.attrs,canvas:{version:2,rectangles:metadata?.rectangles??[]}},content:[{type:'notebookFlow',attrs:{...DEFAULT_FLOW_GEOMETRY,...metadata?.flow},content:flow},...floating]};
  validateCanvasDocument(result);
  return result;
}

/** Persist only ordinary blocks: the view wrappers never enter canonical text. */
export function flattenNotebookDocument(viewDoc:DocNode):DocNode {
  validateCanvasDocument(viewDoc);
  if(viewDoc.content?.[0]?.type!=='notebookFlow') return flattenCanvasDocument(viewDoc);
  const original=structuredClone(viewDoc),flow=original.content![0].content!;
  const flowGeometry={...DEFAULT_FLOW_GEOMETRY,...original.content![0].attrs} as NotebookFlowGeometry;
  const movedFlow=flowGeometry.x!==0||flowGeometry.row!==0||flowGeometry.width!==CANVAS_WIDTH;
  const floating=original.content!.slice(1),rectangles=canvasMetadata(original)?.rectangles??[];
  const content=[...flow],regions:StoredCanvasRegion[]=[];
  for(const node of floating) {
    const attrs=node.attrs as unknown as CanvasRegionAttributes;
    regions.push({id:attrs.id,x:attrs.x,row:attrs.row,width:attrs.width,blockCount:node.content!.length});
    content.push(...node.content!);
  }
  const canvas:CanvasMetadata=floating.length||movedFlow?{version:2,rectangles,flowBlockCount:flow.length,regions,...(movedFlow?{flow:flowGeometry}:{})}:{version:1,rectangles};
  const result:DocNode={...original,attrs:{...original.attrs,canvas},content};
  validateCanvasDocument(result);
  return result;
}

export function validateCanvasDocument(doc: DocNode): void {
  const raw = doc.attrs?.canvas;
  if (raw !== undefined && raw !== null && (!plainObject(raw) || (raw.version !== 1&&raw.version!==2) || !Array.isArray(raw.rectangles) || (raw.regions!==undefined&&!Array.isArray(raw.regions)) || Object.keys(raw).some(key => !(raw.version===2?['version','rectangles','regions','flowBlockCount','flow']:['version','rectangles','regions']).includes(key)))) throw new Error('Invalid canvas metadata.');
  const metadata=canvasMetadata(doc);
  const rectangles = canvasMetadata(doc)?.rectangles ?? [];
  const storedRegions=canvasMetadata(doc)?.regions;
  if (rectangles.length > MAX_CANVAS_RECTANGLES) throw new Error('Too many canvas rectangles.');
  if (storedRegions&&storedRegions.length>MAX_CANVAS_REGIONS) throw new Error('Too many stored canvas regions.');
  const ids = new Set<string>();
  function geometry(value: unknown, rectangle: boolean, stored=false, flow=false) {
    if (!plainObject(value) || Object.keys(value).some(key => !(flow?['x','row','width']:rectangle ? ['id','x','row','width','heightRows'] : stored?['id','x','row','width','blockCount']:['id','x','row','width']).includes(key))) throw new Error('Invalid canvas geometry.');
    if(!flow) {
      if (!uuid(value.id) || ids.has(value.id.toLowerCase())) throw new Error('Canvas IDs must be unique UUIDs.');
      ids.add(value.id.toLowerCase());
    }
    if (!finite(value.x) || !finite(value.width) || value.width < (rectangle ? 1 : MIN_REGION_WIDTH) || value.width > CANVAS_WIDTH || value.x < 0 || value.x + value.width > CANVAS_WIDTH + 0.000001) throw new Error('Canvas geometry must stay inside the paper width.');
    if (!finite(value.row) || !Number.isInteger(value.row) || value.row < 0 || value.row > MAX_CANVAS_ROWS) throw new Error('Canvas rows must be nonnegative integers within the supported paper height.');
    if (rectangle && (!finite(value.heightRows) || !Number.isInteger(value.heightRows) || value.heightRows < 1 || value.row + value.heightRows > MAX_CANVAS_ROWS)) throw new Error('Canvas rectangle height must be a positive number of rows.');
    if (stored&&(!finite(value.blockCount)||!Number.isInteger(value.blockCount)||value.blockCount<1)) throw new Error('Stored canvas block counts must be positive integers.');
  }
  const top = doc.content ?? [];
  const regions = top.filter(node => node.type === 'canvasRegion');
  const flows=top.filter(node=>node.type==='notebookFlow');
  const mixedView=flows.length>0;
  if (regions.length > MAX_CANVAS_REGIONS) throw new Error('Too many canvas text regions.');
  if(mixedView) {
    if(flows.length!==1||top[0].type!=='notebookFlow'||top.slice(1).some(node=>node.type!=='canvasRegion')) throw new Error('Notebook views contain one main flow followed by floating regions.');
    if(metadata&&metadata.version!==2) throw new Error('Mixed notebook views require version 2 metadata.');
  } else if (regions.length && regions.length !== top.length) throw new Error('Canvas text must live inside top-level regions.');
  if ((regions.length||mixedView)&&(storedRegions!==undefined||metadata?.flowBlockCount!==undefined||metadata?.flow!==undefined)) throw new Error('View canvas regions cannot also contain a storage mapping.');
  if(metadata?.version===2&&!mixedView) {
    if(regions.length) throw new Error('Version 2 notebook views require a main flow.');
    if(!finite(metadata.flowBlockCount)||!Number.isInteger(metadata.flowBlockCount)||metadata.flowBlockCount<1||!storedRegions) throw new Error('Stored mixed notebooks require a main-flow block count and floating-region mapping.');
  }
  if(metadata?.flow!==undefined) geometry(metadata.flow,false,false,true);
  if (storedRegions) {
    for(const stored of storedRegions) geometry(stored,false,true);
    const flowCount=metadata?.version===2?metadata.flowBlockCount??0:0;
    if(flowCount+storedRegions.reduce((total,region)=>total+region.blockCount,0)!==top.length) throw new Error('Stored canvas block counts must cover all ordinary top-level writing.');
    if(top.some(node=>!['paragraph','heading','codeBlock','bulletList','orderedList','blockquote','horizontalRule','image'].includes(node.type))) throw new Error('Stored canvas content must remain ordinary writing blocks.');
  }
  function inspect(node: DocNode, parent?: string) {
    if(node.type==='notebookFlow') {
      if(parent!=='doc'||!node.content?.length||node.text!==undefined||node.marks?.length) throw new Error('The main notebook flow must be a nonempty top-level writing container.');
      if(node.attrs!==undefined&&node.attrs!==null&&!plainObject(node.attrs)) throw new Error('Invalid canvas geometry.');
      if(node.attrs&&Object.keys(node.attrs).length) geometry(node.attrs,false,false,true);
      if(node.content.some(child=>!['paragraph','heading','codeBlock','bulletList','orderedList','blockquote','horizontalRule','image'].includes(child.type))) throw new Error('The main notebook flow contains ordinary writing blocks.');
    }
    if (node.type === 'canvasRegion') {
      if (parent !== 'doc' || !node.content?.length || node.text !== undefined || node.marks?.length) throw new Error('Canvas regions must be nonempty top-level block containers.');
      geometry(node.attrs, false);
      if (node.content.some(child => !['paragraph','heading','codeBlock','bulletList','orderedList','blockquote','horizontalRule','image'].includes(child.type))) throw new Error('Canvas regions contain ordinary writing blocks.');
    }
    for (const child of node.content ?? []) inspect(child, node.type);
  }
  inspect(doc);
  for (const rectangle of rectangles) geometry(rectangle, true);
}
