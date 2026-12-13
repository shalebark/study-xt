/* A local, disposable interaction study. No account, storage, requests or teacher service. */
'use strict';
const $ = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const icon = name => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';
const btn = (id, label, name, caption = '', extra = '') => '<button data-do="'+id+'" aria-label="'+label+'" title="'+label+'" '+extra+'>'+(name?icon(name):'')+caption+'</button>';
const mobile = () => matchMedia('(max-width:719px)').matches;
const overlay = () => matchMedia('(max-width:1019px)').matches;
const clamp = (x,low,high) => Math.max(low,Math.min(x,high));
const vp = $('#viewport'), paper = $('#paper'), writing = $('#writing'), pop = $('#pop');
const drawer = $('#drawer'), src = $('#source'), mini = $('#mini'), audio = $('#audio');
const scene = location.hash.slice(1) || 'listen';
const teacherPage = scene === 'teacher';
const offline = scene === 'offline';
let tool = 'select', zoom = 1, focusBack, reference, alignment, activeRange, tipTimer;
let completed = ['listen','feedback','notes','write','focus'].includes(scene);
let pending = ['waiting','offline'].includes(scene);
let typing = false, manualScroll = false, loop = false, active = -1;
let initialText = $('#target').textContent;
const current = () => $('#target');
const feedback = () => completed && $('#particle')?.textContent === 'を';
const passage = () => pending && current()?.textContent === initialText;
const rect = n => n.getBoundingClientRect();
$$('b[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
function notice(text) {
  clearTimeout(tipTimer);
  $('#status').textContent = text;
  tipTimer = setTimeout(()=>$('#status').textContent='',3200);
}
function setStatus() {
  const [text, symbol] = teacherPage?['Read only','LockKeyhole']:offline?['On this device','CloudOff']:['Saved','CloudCheck'];
  $('#sync').innerHTML=icon(symbol)+'<span>'+text+'</span>';
  $('#sync').classList.toggle('offline',offline);
  $('#sync').ariaLabel = text+' · Details';
}
setStatus();
function position() {
  if(pop.hidden || !reference) return;
  if(reference.isConnected===false) return dismiss();
  const r=rect(reference), h=pop.offsetHeight, w=pop.offsetWidth;
  const topBar=mobile() && pop.classList.contains('formatting');
  const before = alignment==='above' && r.top>h+18;
  let x = r.left+(r.width-w)/2, y = before?r.top-h-10:r.bottom+10;
  pop.classList.remove('notched');
  const beside=alignment==='side'||alignment==='ink';
  if(beside && !mobile() && r.right+w+88<rect(paper).right){
    x=r.right+(alignment==='ink'?16:alignment==='side'&&pop.classList.contains('note')?42:70);
    y=alignment==='ink'?r.top+(r.height-h)/2:r.top+r.height/2-52;
    if(alignment==='side')pop.classList.add('notched');
  }else if(alignment==='end'){ x=r.right-w; }
  else if(alignment==='start'){x=r.left;}
  if(y+h>innerHeight-12 && r.top>h+22)y=r.top-h-10;
  if(mobile() && (alignment==='side'||topBar)){
    x=(innerWidth-w)/2;
    const visible=(window.visualViewport?.height || innerHeight)+(window.visualViewport?.offsetTop||0);
    y=visible-h-16;
    if(!topBar && y<r.bottom+8 && r.top>h+24)y=r.top-h-12;
  }
  pop.style.left=clamp(x,10,innerWidth-w-10)+'px';
  pop.style.top=clamp(y,10,innerHeight-h-10)+'px';
}
function show(kind, html, anchor, where='above') {
  if(!anchor)return;
  pop.className='float '+kind;
  pop.innerHTML=html;
  pop.hidden=false;
  reference=anchor;
  alignment=where;
  focusBack=document.activeElement;
  position();
}
function dismiss(restore=false){
  if(pop.hidden)return;
  pop.hidden=true;pop.innerHTML='';$('#nextLine')?.classList.remove('with-caret');
  $$('.chosen:not(#drawing i)').forEach(el=>el.classList.remove('chosen'));
  if(restore && focusBack?.isConnected)focusBack.focus({preventScroll:true});
}
function topLine(symbol,label) {
  return '<div class="topline">'+icon(symbol)+label+btn('close','Close','X')+'</div>';
}
function info(symbol,title,copy,anchor) {
  show('text',topLine(symbol,title)+'<p>'+copy+'</p>',anchor,'end');
}
function marks() {
  const particle=$('#particle'), reviewed=feedback(), target=current();
  $('#red').hidden=$('#done').hidden=!reviewed;
  particle?.classList.toggle('corrected',!!reviewed);
  target?.classList.toggle('pending',!!passage());
  if(!reviewed || !target)return;
  const a=rect(particle), b=rect($('#ruled')), range=new Range();
  range.selectNodeContents(target);
  const last=[...range.getClientRects()].at(-1);
  if(!last)return;
  $('#red').style.left=((a.left+a.width/2-b.left)/zoom)+'px';
  $('#red').style.top=((a.top+a.height/2-b.top)/zoom-18)+'px';
  const small=mobile(), half=small?22:14.5;
  const end=(last.right-b.left)/zoom;
  const limit=($('#ruled').offsetWidth+(small?12:42))-half;
  const above=end+half>limit;
  $('#done').style.left=Math.min(end+(small?22:13),limit)+'px';
  $('#done').style.top=((last.top+last.height/2-b.top)/zoom-(above?30:0))+'px';
}
function bringIntoView(el) {
  const r=rect(el);
  if(r.bottom>innerHeight-(mobile()?306:180) || r.top<85)vp.scrollTop+=r.top-innerHeight*.39;
}
function explain(){
  if(!feedback())return;
  const t = current();bringIntoView(t);
  show('note',topLine('Feather','Teacher’s note')+
    '<h3 lang="ja">電車に乗る</h3><p>Use <span lang="ja">に</span> for the vehicle you board. When you get off, use <span lang="ja">を</span> instead.</p>'+
    '<p lang="ja">バスに乗る　→　バスを降りる</p>'+
    '<div class="edit">'+btn('edit','Edit を in my sentence','Pencil','Edit <span lang="ja">を</span> in my sentence')+'<small>Particle</small></div>',$('#done'),'side');
}
function waitState() {
  if(!current())return;
  bringIntoView(current());
  const name = offline?'Queued on this device':'Waiting for teacher';
  const detail=offline?'This passage will join the teacher’s queue when you reconnect. Keep writing offline.':
  'This passage is in the queue. Ask your teacher to review it when you’re ready.';
  show('text','<div class="wait">'+topLine(offline?'CloudOff':'Clock3',name)+
    '<p>'+detail+'</p><div class="edit"><span class="subtle">Already marked</span></div></div>',current(),'side');
}
function selectNode(n) {
  const r=new Range();
  r.selectNodeContents(n);
  writing.focus({preventScroll:true});
  getSelection().removeAllRanges(); getSelection().addRange(r);
  activeRange=r.cloneRange();
}
function formatting(anchor,selected=false){
  if(teacherPage)return;
  const isMarked = selected && passage() && (anchor===current() || activeRange && current().contains(activeRange.commonAncestorContainer));
  const aa=btn('palette','Writing style',null,'Aa <small>16</small>'+icon('ChevronDown'),'class="aa"');
  const action = isMarked?btn('marked','Already marked','Clock3','Already marked'):btn('mark','Mark for review','Flag','Mark for review','class="primary"');
  const rich = selected?'<hr>'+btn('bold','Bold','Bold','', 'class="wide"')+btn('highlight','Highlight','Highlighter')+'<hr>'+action:'';
  show('formatting','<div class="format">'+aa+rich+'</div>',anchor,'ink');
}
function palette(){
  const old=pop.querySelector('.palette');
  if(old){old.remove();position();return;}
  const opts=Array.from({length:29},(_,i)=>'<option '+(i===8?'selected':'')+'>'+(8+i)+'</option>').join('');
  pop.insertAdjacentHTML('beforeend','<div class="format palette"><select aria-label="Family"><option>Handwriting</option><option>Sans</option><option>Serif</option></select><select aria-label="Size">'+opts+'</select>'+
    btn('italic','Italic','Italic')+btn('underline','Underline','Underline')+btn('strikeThrough','Strikethrough','Strikethrough')+'</div>');
  position();
}
function formatText(command, value){
  const selection=getSelection();
  if(activeRange) { selection.removeAllRanges(); selection.addRange(activeRange); }
  document.execCommand(command,false,value);
  if(command==='fontSize')writing.querySelectorAll('font[size="7"]').forEach(n=>{n.removeAttribute('size');n.style.fontSize=value+'px';});
  dismiss(); marks();
}
function confirmMark(){
  const selection=getSelection(), r=activeRange;
  if(!r || r.collapsed || !writing.contains(r.commonAncestorContainer) || !r.toString().trim())return;
  if(!current() || r.toString()!==current().textContent || !r.intersectsNode(current())){
    notice('This demo follows the sentence starting with 小さな駅で.');return;
  }
  initialText=current().textContent; pending=true; completed=false;
  selection.removeAllRanges(); dismiss(); marks(); waitState();
}
function tools(){
  const modes=[['select','MousePointer2','Select','1'],['text','Type','Text','2'],['hand','Hand','Pan','Space'],['square','Square','Rectangle','']];
  const [,,label]=modes.find(v=>v[0]===tool);
  $('#tools').innerHTML='<span class="hint '+(label.length>7?'tiny':'')+'">'+label+'</span>'+
    modes.filter(v=>!teacherPage||['hand','select'].includes(v[0])).map(([id,ico,title,key])=>btn(id,title,ico,key?'<kbd>'+key+'</kbd>':'','aria-pressed="'+(id===tool)+'"')).join('')+
    (teacherPage?'':'<hr>'+btn('undo','Undo','Undo2','','class="undo"')+btn('redo','Redo','Redo2','','class="wide"')+
    btn('trash','Delete selected rectangle','Trash2','','class="wide" '+($('#drawing .chosen')?'':'disabled')))+
    btn('camera','Zoom and overview',null,Math.round(zoom*100)+'%','class="mobile"')+btn('more','More actions','Ellipsis','','class="mobile"');
  vp.dataset.tool=tool;
}
function changeTool(id){
  tool=id; tools();dismiss();
  notice({select:'Select · Click to write, drag ink to move',text:'Text · Drag to highlight, click blank paper for a new area',hand:'Pan · Drag the paper',square:'Rectangle · Drag across the page'}[id]);
}
function map(){
  const v=$('#view'),h=vp.clientHeight/vp.scrollHeight,w=vp.clientWidth/vp.scrollWidth;
  v.style.height=98*h+'px';v.style.width=81*w+'px';
  v.style.top=(9+98*vp.scrollTop/vp.scrollHeight)+'px';v.style.left=(7+81*vp.scrollLeft/vp.scrollWidth)+'px';
}
function zoomBy(next){
  const before=zoom, mx=vp.scrollLeft+vp.clientWidth/2, my=vp.scrollTop+vp.clientHeight/2;
  zoom=clamp(Math.round(next*10)/10,.5,2);
  $('#world').style.zoom=zoom;
  $('#world').style.width=(zoom*100)+'%';
  vp.scrollLeft=mx*zoom/before-vp.clientWidth/2;
  vp.scrollTop=my*zoom/before-vp.clientHeight/2;
  $('[data-do=resetZoom]').textContent=Math.round(zoom*100)+'%';
  dismiss();tools();marks();map();
}
$('#little').innerHTML=[26,0,49,66,0,22,38,34,42,0,18,0,40,56,62,0,43].map((w,i)=>'<i style="top:'+(9+i*2.22)+'%;width:'+w+'%"></i>').join('');
tools();
// The transport remains mounted while the drawer is folded.
const sentences=['今日は、海辺の小さな駅を訪ねます。','トンネルを抜けると、目の前に海が広がります。','海沿いを走る赤い電車。','窓を開けると、潮の香りがします。','この駅で降りるのは、私一人です。','坂を下りて、波の音がする方へ歩きます。','振り返ると、電車はもう小さくなっていました。'];
const starts=[0,4.461,9.425,12.468,16.811,21.252,26.06,30.879];
const peaks=[29,28,3,28,26,24,25,24,22,12,3,3,3,31,31,26,24,24,24,28,27,24,26,23,7,3,3,3,26,31,20,26,24,21,3,3,3,33,29,21,25,8,28,28,23,20,8,3,3,3,34,34,27,25,26,22,26,18,22,6,3,3,3,29,31,21,25,17,26,30,23,30,20,19,6,3,3,3,27,27,25,6,32,32,26,25,24,21,19,3,3,3];
const seek=$('.wave input'), transcript=$('#lines'), query=$('#source input[type=search]');
const stamp=n=>'0:'+String(Math.floor(n)).padStart(2,'0');
$('#peaks').innerHTML=peaks.map(h=>'<i style="height:'+h+'px"></i>').join('');
const bars=$$('#peaks i');
function showLines(){
  transcript.innerHTML=sentences.map((s,i)=>s.includes(query.value.trim())?'<button data-index="'+i+'" '+(i===active?'aria-current="true"':'')+'><time>'+stamp(starts[i])+'</time><span lang="ja">'+s+'</span></button>':'').join('')||'<p class="empty">No matching lines.</p>';
}
function syncPlay(){
  $$('[data-do=play]').forEach(b=>{ b.innerHTML=icon(audio.paused?'Play':'Pause');b.ariaLabel=audio.paused?'Play':'Pause'; });
}
function follow(){
  const line=$('#lines [aria-current]');
  if(line && !src.hidden){
    const r=rect(line),area=rect(transcript);
    if(r.bottom>area.bottom-12||r.top<area.top)transcript.scrollTop+=r.top-area.top-area.height/3;
  }
}
function tick() {
  let t=audio.currentTime;
  if(loop && active>=0 && !audio.seeking && t>=starts[active+1]-.04 && !audio.paused) audio.currentTime=t=starts[active];
  seek.value=t;
  seek.setAttribute('aria-valuetext',stamp(t));
  $$('.times time,#mini time').forEach(n=>n.textContent=stamp(t));
  bars.forEach((bar,i)=>bar.classList.toggle('played',i/peaks.length<t/starts.at(-1)));
  const idx=clamp(starts.findLastIndex(x=>x<=t),0,6);
  if(active!==idx){
    active=idx;
    $('#lines [aria-current]')?.removeAttribute('aria-current');
    transcript.querySelector('[data-index="'+idx+'"]')?.setAttribute('aria-current','true');
    if(!manualScroll)follow();
  }
}
function play(){audio.play().catch(()=>notice('This browser could not play the demo audio.'));}
function go(idx){
  active=clamp(idx,0,6);
  audio.currentTime=starts[active];
  active=-1;tick();play();
}
function toggleSource(state) {
  if(state==='full')closeDrawer();
  src.hidden=state!=='full';mini.hidden=state!=='mini';$('.src').hidden=!src.hidden;
  $('.src').setAttribute('aria-expanded',!src.hidden);
  if(state==='off')audio.pause();
  paper.inert=overlay()&&!src.hidden;
  dismiss();marks();map();
  if(!src.hidden && !manualScroll)follow();
}
function lineDetached(){
  manualScroll=true;$('#return').hidden=false;
}
transcript.addEventListener('wheel',lineDetached,{passive:true});
transcript.addEventListener('touchmove',lineDetached,{passive:true});
query.addEventListener('input',()=>{manualScroll=!!query.value;showLines();});
seek.addEventListener('input',()=>{ active=-1;audio.currentTime=+seek.value;tick(); });
audio.onplay=audio.onpause=syncPlay;
audio.ontimeupdate=tick;
audio.onended=()=>{if(loop)go(6);};
showLines();syncPlay();
function startAudio(){
  audio.currentTime=10.5;tick();
}
if(audio.readyState)startAudio();else audio.addEventListener('loadedmetadata',startAudio,{once:true});
// The fictional tree has one navigable note per section.
function closeDrawer(restore=false){
  if(drawer.hidden)return;
  const tab=$('#tabs [aria-expanded=true]');
  drawer.hidden=true;tab?.setAttribute('aria-expanded','false');
  paper.inert=false;
  if(restore)tab?.focus({preventScroll:true});
}
function openDrawer(isTeacher=false,search=false){
  const tab=$(isTeacher?'.theirs':'.mine');
  if(!drawer.hidden && tab.getAttribute('aria-expanded')==='true'&&!search){closeDrawer();return;}
  if(overlay()&&!src.hidden)toggleSource('mini');
  dismiss(); closeDrawer();
  tab.setAttribute('aria-expanded','true');
  const group=isTeacher?'Teacher’s notes':'My notes';
  const items=isTeacher?['助詞の使い分け','乗り物と助詞','に・での違い','動詞のペア','聞き取りのメモ']:['旅の日本語','海辺の小さな駅','港の朝市','路地裏の喫茶店','短い日記','ことばのノート','読みたい本'];
  drawer.innerHTML='<div class="bar"><h3>'+icon(isTeacher?'Feather':'NotebookText')+group+'</h3>'+
    (isTeacher?'':btn('new','New note','Plus'))+btn('closePages','Close notes','X')+'</div>'+
    '<label class="search">'+icon('Search')+'<input placeholder="Search '+group.toLowerCase()+'" type="search" aria-label="Search '+group.toLowerCase()+'"></label>'+
    '<div id="tree"></div><footer>'+icon(isTeacher?'LockKeyhole':offline?'CloudOff':'CloudCheck')+(isTeacher?'Read only':offline?'On this device':'Saved')+'</footer>';
  function render(){
    const filter=$('#drawer input').value.toLowerCase();
    $('#tree').innerHTML=items.map((name,i)=>{
      if(!(name+(i===1?writing.textContent+'海辺の旅 '+sentences.join(''):'')).toLowerCase().includes(filter))return '';
      const nested=i>=1&&i<=(isTeacher?2:3);
      return btn(i===0?'folder':i===1?(isTeacher?'teacherPage':'studentPage'):'otherPage',name,i===0?'ChevronDown':nested?'FileText':'NotebookText','<span lang="ja">'+name+'</span>'+(i===1&&!isTeacher&&feedback()?'<small>1 mark</small>':''),(nested?'class="indent" ':'')+(i===1&&teacherPage===isTeacher?'aria-current="page"':''));
    }).join('')||'<p class="empty">No matches.</p>';
  }
  $('#drawer input').oninput=render;
  render();drawer.hidden=false;
  paper.inert=mobile();
  if(search)$('#drawer input').focus();
}
if(teacherPage){
  $('h1').textContent='乗り物と助詞';$('h1').contentEditable=false;
  writing.innerHTML='<h2>電車に乗る <i>Boarding</i></h2><p>乗り物に乗るときは「に」を使います。</p><p>例　駅で赤い電車<span class="swipe">に</span>乗りました。</p><p><br></p><h2>電車を降りる <i>Getting off</i></h2><p>乗り物から出るときは「を」も使えます。</p><p>例　次の駅で電車<span class="swipe peach">を</span>降ります。</p><p><br></p><h2>練習 <i>Try it</i></h2><p>朝、バス（　）乗って、学校の前でバス（　）降ります。</p>';
  writing.style.fontFamily='Klee,Zen,cursive';writing.contentEditable=false;
  $('#gloss').hidden=true;$('#gloss').contentEditable=false;
}
function navigate(page){
  if(window.parent!==window && new URLSearchParams(location.search).has('scene')){
    window.parent.postMessage({studyScene:page},'*');
    return;
  }
  location.hash=page;location.reload();
}

function act(id,b){
  const menu=items=>show('menu',items.map(i=>btn(...i)).join(''),b,'end');
  switch(id) {
    case 'close':dismiss(true);break;
    case 'pages':openDrawer();break;
    case 'teacher':openDrawer(true);break;
    case 'closePages':closeDrawer(true);break;
    case 'folder':$$('#tree .indent').forEach(el=>el.hidden=!el.hidden);break;
    case 'teacherPage':navigate('teacher');break;
    case 'studentPage':navigate('focus');break;
    case 'new':case 'otherPage':case 'add':notice('This prototype uses one sample page per folder.');break;
    case 'sources':toggleSource('full');break;
    case 'shrink':toggleSource('mini');$('#mini [data-do=sources]').focus({preventScroll:true});break;
    case 'stop':toggleSource('off');$('.src').focus({preventScroll:true});break;
    case 'library':menu([['track','海辺の旅.mp3','Headphones','海辺の旅.mp3'],['transcript','海沿いの電車','FileText','海沿いの電車'],['enlarge','海岸線.png','Image','海岸線.png'],...(teacherPage?[]:[['add','Add a source','Plus','Add a source']])]);break;
    case 'pair':info('Link2','Linked sources','The audio <span lang="ja">海辺の旅.mp3</span> is paired with the transcript <span lang="ja">海沿いの電車</span> and the picture <span lang="ja">海岸線.png</span>.',b);break;
    case 'track':dismiss();$('[data-do=play]:not(#mini button)').focus();break;
    case 'transcript':dismiss();transcript.focus();break;
    case 'enlarge':dismiss();$('#photo').showModal();break;
    case 'closePhoto':$('#photo').close();break;
    case 'play':if(audio.paused)play();else audio.pause();break;
    case 'back':go(active-1);break;
    case 'forward':go(active+1);break;
    case 'replay':go(active);break;
    case 'loop':loop=!loop;b.setAttribute('aria-pressed',loop);notice(loop?'Repeating this line':'Repeat off');break;
    case 'speed':audio.playbackRate=({1:1.25,1.25:.75,.75:1})[audio.playbackRate];b.textContent=audio.playbackRate+'×';break;
    case 'find':query.parentElement.hidden=!query.parentElement.hidden;if(!query.parentElement.hidden)query.focus();else{query.value='';showLines();}break;
    case 'return':manualScroll=false;query.value='';showLines();follow();b.hidden=true;break;
    case 'provenance':info('FileText','Unverified transcript','This sample pairs a fictional script with a synthetic voice. In Study, check unverified words against the audio.',b);break;
    case 'sync':info(teacherPage?'LockKeyhole':offline?'CloudOff':'CloudCheck',teacherPage?'Teacher’s notes':offline?'Saved on this device':'Saved',teacherPage?'You can read, search and copy these notes. Only your teacher can change them.':offline?'Your edits and one passage are waiting for a connection.':'This fictional preview resets on reload. No writing leaves this page.',b);break;
    case 'note':explain();break;
    case 'edit':dismiss();selectNode($('#particle'));break;
    case 'palette':palette();break;
    case 'mark':confirmMark();break;
    case 'marked':dismiss();waitState();break;
    case 'highlight':formatText('hiliteColor','#ffe699');break;
    case 'bold':case 'italic':case 'strikeThrough':case 'underline':formatText(id);break;
    case 'select':case 'text':case 'hand':case 'square':changeTool(id);break;
    case 'camera':$('#camera').classList.toggle('show');break;
    case 'more':menu([['undo','Undo','Undo2','Undo'],['redo','Redo','Redo2','Redo'],...(feedback()?[['note','Teacher’s note','Feather','Teacher’s note']]:[]),...(pending?[['marked','Review status','Clock3','Review status']]:[])]);break;
    case 'undo':case 'redo':dismiss();if(teacherPage)return;writing.focus({preventScroll:true});document.execCommand(id);marks();break;
    case 'trash':$('#drawing .chosen')?.remove();tools();break;
    case 'minus':zoomBy(zoom-.1);break;
    case 'plus':zoomBy(zoom+.1);break;
    case 'resetZoom':zoomBy(1);break;
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.index!=null){go(+b.dataset.index);return;}
  if(b.dataset.do)act(b.dataset.do,b);
  if(e.detail===0&&!pop.hidden&&reference===b)pop.querySelector('button')?.focus();
});
pop.addEventListener('change',e=>{
  const family=e.target.ariaLabel==='Family';
  if(family)formatText('fontName',{'Handwriting':'Caveat,Zen','Serif':'Georgia, Yu Mincho','Sans':'Arial, Yu Gothic'}[e.target.value]);
  else{
    const size=e.target.value;
    formatText('fontSize',7);
    writing.querySelectorAll('font[style*="7px"]').forEach(node=>node.style.fontSize=size+'px');
  }
});
pop.addEventListener('pointerdown',e=>{if(e.target.closest('button'))e.preventDefault();});
document.addEventListener('pointerdown',e=>{
  if(!pop.contains(e.target)&&!e.target.closest('#red,#done'))dismiss();
  if(!drawer.hidden&&!drawer.contains(e.target)&&!e.target.closest('#tabs'))closeDrawer();
  if(!e.target.closest('#camera,[data-do=camera]'))$('#camera').classList.remove('show');
});
let gesture=null;
function begin(e,mode,element,other={}){
  e.preventDefault();
  gesture={mode,element,x:e.clientX,y:e.clientY,left:vp.scrollLeft,top:vp.scrollTop,...other};
  element.setPointerCapture(e.pointerId);
}
$('#map').onpointerdown=e=>begin(e,'map',$('#map'));
vp.addEventListener('pointerdown',e=>{
  if(e.target.closest('button')||e.button!==0||typing)return;
  const t=e.target;
  if(tool==='hand')return begin(e,'hand',vp);
  if(teacherPage)return;
  if(tool==='square'&&$('#ruled').contains(t)){
    const r=rect($('#drawing'));
    const el=document.createElement('i');$('#drawing').append(el);
    return begin(e,'square',vp,{el,ox:(e.clientX-r.left)/zoom,oy:(e.clientY-r.top)/zoom});
  }
  if(t.closest('#drawing i')){$$('#drawing i').forEach(el=>el.classList.toggle('chosen',t===el));tools();return;}
  if(e.pointerType==='touch')return;
  if(tool==='select'&&t.closest('#gloss')){
    const el=$('#gloss');
    begin(e,'move',el,{el,ox:el.offsetLeft,oy:el.offsetTop});
  }
  if(tool==='text'&&t===writing&&e.clientY>rect(writing.lastElementChild).bottom) {
    e.preventDefault();const r=rect($('#ruled'));
    const el=document.createElement('div');el.className='placed';el.contentEditable='plaintext-only';
    el.style.cssText='position:absolute;min-width:24px;user-select:text;outline:none;left:'+(e.clientX-r.left)/zoom+'px;top:'+30*Math.floor((e.clientY-r.top)/zoom/30)+'px';
    el.onblur=()=>{if(!el.textContent)el.remove();};$('#ruled').append(el);el.focus();
  }
});
document.addEventListener('pointermove',e=>{
  if(!gesture)return;
  const {x,y,mode,left,top,el,ox,oy}=gesture;
  const dx=e.clientX-x,dy=e.clientY-y;
  if(mode==='map'||mode==='hand'){
    vp.scrollLeft=left+dx*(mode==='map'?vp.scrollWidth/81:-1);
    vp.scrollTop=top+dy*(mode==='map'?vp.scrollHeight/98:-1);
  }else if(mode==='square') {
    Object.assign(el.style,{left:Math.min(ox,ox+dx/zoom)+'px',top:Math.min(oy,oy+dy/zoom)+'px',width:Math.abs(dx/zoom)+'px',height:Math.abs(dy/zoom)+'px'});
  }else if(mode==='move'){
    el.style.left=clamp(ox+dx/zoom,0,$('#ruled').offsetWidth-el.offsetWidth)+'px';
    el.style.top=Math.max(0,30*Math.round((oy+dy/zoom)/30))+'px';
  }
});
document.addEventListener('pointerup',()=>{
  if(gesture?.mode==='square'){
    if(gesture.el.offsetWidth<=4)gesture.el.remove();
    else{ $$('#drawing i').forEach(el=>el.classList.toggle('chosen',gesture.el===el));tool='select'; tools(); }
  }
  gesture=null;
});
document.addEventListener('pointercancel',()=>{if(gesture?.mode==='square')gesture.el.remove();gesture=null;});
function inspectSelection(){
  if(typing||teacherPage||gesture||!pop.hidden)return;
  const s=getSelection();
  if(!s.rangeCount||!writing.contains(s.anchorNode)||!writing.contains(s.focusNode))return;
  activeRange=s.getRangeAt(0).cloneRange();
  if(passage()&&current().contains(s.anchorNode)&&s.isCollapsed)return waitState();
  if(s.isCollapsed && $('#particle')?.contains(s.anchorNode)&&feedback())return explain();
  formatting(activeRange,!s.isCollapsed);
}
writing.addEventListener('mouseup',()=>setTimeout(inspectSelection));
writing.addEventListener('keyup',e=>{if(e.shiftKey&&e.key.startsWith('Arrow'))inspectSelection();});
writing.addEventListener('input',()=>{dismiss();if(!typing)marks();});
writing.addEventListener('paste',e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));});
writing.addEventListener('drop',e=>e.preventDefault());
document.addEventListener('compositionstart',()=>{typing=true;dismiss();});
document.addEventListener('compositionend',()=>{typing=false;marks();});
document.addEventListener('keydown',e=>{
  if(typing||e.isComposing||e.keyCode===229||$('#photo').open)return;
  if(e.key==='Escape'){
    if(!pop.hidden)dismiss(true);
    else if(!drawer.hidden)closeDrawer(true);
    else if(!query.parentElement.hidden){query.parentElement.hidden=true;query.value='';showLines();}
    else if(!src.hidden){toggleSource('mini');$('#mini button').focus();}
    else document.activeElement.blur();return;
  }
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openDrawer(teacherPage,true);return;}
  if(e.key==='Tab' && (mobile()&&!drawer.hidden||overlay()&&!src.hidden)&&pop.hidden){
    const layer=drawer.hidden?src:drawer;
    const tabbable=[...layer.querySelectorAll('button,input,[tabindex="0"]')].filter(n=>n.offsetHeight);
    if(!layer.contains(e.target)||e.target===tabbable.at(e.shiftKey?0:-1)){
      e.preventDefault();tabbable.at(e.shiftKey?-1:0).focus();
    }
  }
  if(e.target===$('#map')&&e.key.startsWith('Arrow')){
    e.preventDefault();vp.scrollBy(({ArrowRight:60,ArrowLeft:-60})[e.key]||0,({ArrowDown:60,ArrowUp:-60})[e.key]||0);return;
  }
  if(e.target.closest('button,input,select,[contenteditable=true],[contenteditable=plaintext-only]')||!pop.hidden||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='1'||(e.key==='2'&&!teacherPage))changeTool(e.key==='1'?'select':'text');
});
vp.addEventListener('scroll',()=>{vp.classList.toggle('scrolled',vp.scrollTop>10);map();if(!pop.hidden && !mobile()) {if(rect(reference).top<80)dismiss();else position();}});
function glossLayout(){
  const gap=$('.gloss-space');
  if(gap && gap.offsetHeight>50)$('#gloss').style.top=gap.offsetTop+'px';else $('#gloss').style.top='';
}
window.visualViewport?.addEventListener('resize',()=>{position();});
new ResizeObserver(()=>{glossLayout();marks();map();position();}).observe($('#ruled'));
addEventListener('resize',()=>{paper.inert=(!src.hidden&&overlay())||(!drawer.hidden&&mobile());position();});
async function init(){
  toggleSource(scene==='listen'?'full':scene==='write'?'mini':'off');
  await document.fonts.ready;
  await new Promise(f=>requestAnimationFrame(f));
  glossLayout();marks();map();
  if(scene==='notes')openDrawer();
  if(scene==='teacherNotes')openDrawer(true);
  if(scene==='feedback')explain();
  if(scene==='waiting'||scene==='offline')waitState();
  if(scene==='select') {
    tool='text';tools();bringIntoView(current());selectNode(current());formatting(current(),true);
  }
  if(scene==='write'){
    const r=new Range();r.selectNodeContents($('#nextLine').lastChild);r.collapse(false);
    writing.focus({preventScroll:true});getSelection().removeAllRanges();getSelection().addRange(r);
    activeRange=r;$('#nextLine').classList.add('with-caret');formatting(r,false);
  }
  document.body.dataset.ready='yes';
}
init();
