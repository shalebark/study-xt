import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NOTEBOOK_ZOOM, MIN_NOTEBOOK_ZOOM, centeredZoomCamera, clampNotebookScroll, clampNotebookZoom, notebookOverviewGeometry, notebookViewport, overviewDragScrollDelta, paperXToStoredX, rectangleOnPaper, storedXToPaperX } from '../lib/notebook-navigation.ts';

test('notebook zoom is bounded and centered without changing font or document units',()=>{
  assert.equal(MIN_NOTEBOOK_ZOOM,0.5);assert.equal(MAX_NOTEBOOK_ZOOM,2);
  assert.equal(clampNotebookZoom(0.1),0.5);assert.equal(clampNotebookZoom(3),2);assert.equal(clampNotebookZoom(NaN),1);
  const old={zoom:1,scrollLeft:100,scrollTop:300},viewport={width:1000,height:600};
  const next=centeredZoomCamera(old,2,viewport);
  assert.deepEqual(next,{zoom:2,scrollLeft:700,scrollTop:900});
  assert.equal((old.scrollLeft+500)/old.zoom,(next.scrollLeft+500)/next.zoom);
  assert.equal((old.scrollTop+300)/old.zoom,(next.scrollTop+300)/next.zoom);
  assert.deepEqual(centeredZoomCamera(old,1,viewport),old);
});

test('centered zoom accounts for recentered paper origins and clamps scroll extent',()=>{
  const camera={zoom:1,scrollLeft:300,scrollTop:200};
  const next=centeredZoomCamera(camera,1.5,{width:800,height:600},{before:{x:100,y:50},after:{x:20,y:60}});
  assert.deepEqual(next,{zoom:1.5,scrollLeft:520,scrollTop:435});
  const clipped=centeredZoomCamera(camera,2,{width:800,height:600},{},{maxLeft:200,maxTop:100});
  assert.deepEqual(clipped,{zoom:2,scrollLeft:200,scrollTop:100});
  assert.deepEqual(clampNotebookScroll({x:-4,y:500},{maxTop:120}),{x:0,y:120});
});

test('overview navigation converts only drag delta and a click never changes position',()=>{
  assert.deepEqual(overviewDragScrollDelta({x:0,y:0},0.1,2),{x:0,y:0});
  assert.deepEqual(overviewDragScrollDelta({x:5,y:-12},0.1,1.5),{x:75,y:-180});
  assert.deepEqual(overviewDragScrollDelta({x:20,y:20},0,1),{x:0,y:0});
  assert.deepEqual(overviewDragScrollDelta({x:NaN,y:Infinity},0.1,1),{x:0,y:0});
});

test('the overview clips margins before computing its visible viewport rectangle',()=>{
  const viewport=notebookViewport({zoom:2,scrollLeft:0,scrollTop:0},{width:400,height:300},{x:100,y:80});
  assert.deepEqual(viewport,{x:-50,y:-40,width:200,height:150});
  const map=notebookOverviewGeometry({width:1000,height:2000},viewport,{width:200,height:300});
  assert.ok(Math.abs(map.viewport.width-150*map.scale)<1e-9);
  assert.ok(Math.abs(map.viewport.height-110*map.scale)<1e-9);
  assert.equal(map.viewport.x,map.offsetX);assert.equal(map.viewport.y,map.offsetY);
  const outside=notebookOverviewGeometry({width:1000,height:2000},{x:1200,y:2200,width:100,height:100},{width:200,height:300});
  assert.equal(outside.viewport.width,0);assert.equal(outside.viewport.height,0);
});

test('wider responsive paper preserves rectangle storage and native 30px vertical rows',()=>{
  const shape={id:'00000000-0000-4000-8000-000000000001',x:94,row:3,width:188,heightRows:2};
  const before=JSON.stringify(shape);
  assert.deepEqual(rectangleOnPaper(shape,1410),{x:141,y:90,width:282,height:60});
  assert.equal(paperXToStoredX(141,1410),94);
  assert.equal(storedXToPaperX(94,1410),141);
  assert.equal(paperXToStoredX(2000,1410),940);
  assert.equal(storedXToPaperX(-10,1410),0);
  assert.equal(JSON.stringify(shape),before);
});
