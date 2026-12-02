import {levels, layouts, identities, initial, parse, step} from './engine.mjs';

const key='otter-moon-save-v1';
const layoutKey='otter-moon-layout-v1';
const $=id=>document.getElementById(id);
const limit=16;
const delay=200;
let save=load();
let index=0,state,phase,queue,cursor,remaining,last,moves;
const currentLayouts=[];
let previousLayouts=[];
try{
 const stored=JSON.parse(localStorage.getItem(layoutKey));
 if(Array.isArray(stored))previousLayouts=stored;
}catch{}
const level=()=>({...levels[index],map:layouts[index][currentLayouts[index]]});

function chooseLayout(){
 const options=layouts[index].map((_,i)=>i).filter(i=>i!==previousLayouts[index]);
 const choice=options[Math.floor(Math.random()*options.length)];
 currentLayouts[index]=choice;
 previousLayouts[index]=choice;
 try{localStorage.setItem(layoutKey,JSON.stringify(previousLayouts));}catch{}
}

function load(){
 try{
  const raw=localStorage.getItem(key);
  if(raw){
   const obj=JSON.parse(raw);
   if(typeof obj.motion==='boolean'&&Array.isArray(obj.cleared)&&obj.cleared.every(i=>Number.isInteger(i)&&levels[i]))
    return {motion:obj.motion,cleared:[...new Set(obj.cleared)]};
   localStorage.removeItem(key);
  }
 }catch{try{localStorage.removeItem(key);}catch{}}
 return {motion:false,cleared:[]};
}
function persist(){try{localStorage.setItem(key,JSON.stringify(save));}catch{}}
function renderTabs(){
 $('progress').textContent=`🌟 ${save.cleared.length} / 4`;
 $('levels').replaceChildren(...levels.map((item,i)=>{
  const button=document.createElement('button');
  button.textContent=item.name+(save.cleared.includes(i)?' ✓':'');
  button.setAttribute('aria-current',String(i===index));
  button.onclick=()=>{select(i);$('levels').children[i].focus();};
  return button;
 }));
}
function render(){
 const board=phase==='won'?initial(level()):state;
 const maze=$('maze');
 maze.style.setProperty('--columns',level().map[0].length);
 maze.style.setProperty('--board-width',level().map[0].length*64+'px');
 const tiles=level().map.flatMap((line,row)=>[...line].map((tile,col)=>{
  const cell=document.createElement('span');
  cell.className='tile';
  const actor=board.row===row&&board.col===col;
  const mark=tile==='#'?'':tile==='K'&&!board.badge?'🪪':tile==='D'?(board.opened?'🔓':'🔒'):tile==='G'?'🌟':'';
  if(tile==='#')cell.classList.add('wall');
  if(tile==='D')cell.classList.add('locked');
  if(tile==='G')cell.classList.add('target');
  if(actor){
   const mascot=document.createElement('span');
   mascot.className='otter';
   mascot.textContent='🦦';
   cell.append(mascot);
  }else cell.textContent=mark;
  cell.setAttribute('aria-label',actor?'수달봇':tile==='#'?'벽':mark||'빈칸');
  return cell;
 }));
 maze.replaceChildren(...tiles);
 $('maze').classList.toggle('active',phase==='running'&&!save.motion);
 $('status').textContent=`${phase==='paused'?'일시정지 · 재개를 누르면 이어져요.':state.message} 이동 ${moves}/${limit}`;
 $('audit').replaceChildren(...state.audit.map(({role,expected,actual})=>{
  const li=document.createElement('li');
  li.textContent=`${identities[role]} · ${actual?'허용':'거부'} (${actual===expected?'통과':expected?'허용해야 함':'거부해야 함'})`;
  return li;
 }));
 const locked=phase!=='ready';
 $('editor').readOnly=locked;
 $('commands').querySelectorAll('button').forEach(b=>{b.disabled=locked;});
 $('run').disabled=locked;
 $('pause').disabled=!['running','paused'].includes(phase);
 $('pause').textContent=phase==='paused'?'재개':'일시정지';
 $('restart').textContent=phase==='won'?'새 미로 시작':'다시 시작';
}
function reset(){
 state=initial(level());
 phase='ready';
 queue=[];
 cursor=0;
 moves=0;
 remaining=delay;
 $('editor').value='';
 $('maze').classList.remove('celebrate');
 render();
}
function select(i){
 index=i;
 if(currentLayouts[index]===undefined)chooseLayout();
 $('concept').textContent=level().concept;
 $('mission').textContent=level().title;
 const allowed=level().checks?.filter(([,ok])=>ok).map(([role])=>identities[role]).join(', ');
 $('rules').textContent=`벽을 피해 ${limit}번 안에 별빛에 닿으세요.`+(allowed?` 출입증을 챙기고 ${allowed}만 금고에 들어갈 수 있게 하세요.`:'');
 const hints=[
  '수달봇과 별빛 사이의 통로를 따라 방향 명령을 입력하세요. right(2)처럼 칸 수를 지정할 수 있어요.',
  '출입증을 먼저 챙기고 rules(staff)를 실행한 뒤 금고를 통과하세요.',
  '벽을 피해 출입증으로 가세요. 금고를 열려면 rules(staff)로 직원 권한만 허용하세요.',
  '출입증을 챙기고 rules(staff, active)로 직원과 교대 중인 대타를 허용하세요.',
 ];
 $('hintText').textContent=hints[index];
 $('hintText').hidden=true;
 $('hint').setAttribute('aria-expanded','false');
 const commands=['right()','left()','up()','down()'];
 if(level().checks)commands.push('rules(staff)','rules(staff, guest)');
 if(i===3)commands.push('rules(staff, active)');
 $('commands').replaceChildren(...commands.map(command=>{
  const b=document.createElement('button');
  b.textContent=command;
  b.onclick=()=>{
   const editor=$('editor');
   const separator=editor.value&&!editor.value.endsWith('\n')?'\n':'';
   if(editor.value.length+separator.length+command.length+1<=editor.maxLength)editor.value+=separator+command+'\n';
  };
  return b;
 }));
 renderTabs();
 reset();
}
function finish(status,message){
 phase=status;
 state={...state,status,message};
 if(status==='won'){
  if(!save.cleared.includes(index))save.cleared.push(index);
  persist();
  renderTabs();
  chooseLayout();
  state.message+=' 아래에 새 미로가 준비됐어요.';
  if(!save.motion)$('maze').classList.add('celebrate');
 }
 render();
}
function frame(now){
 if(phase==='running'){
  remaining-=Math.max(0,now-last);
  last=now;
  if(remaining<=0){
   remaining=delay;
   const command=queue[cursor++];
   if(command.type==='move'&&moves===limit)finish('lost','실패 · 이동 횟수를 모두 썼어요.');
   else{
    if(command.type==='move')moves++;
    state=step(level(),state,command);
    if(['won','lost'].includes(state.status))finish(state.status,state.message);
    else if(cursor===queue.length)finish('lost','실패 · 별빛에 가기 전에 명령이 끝났어요.');
    else render();
   }
  }
 }
 requestAnimationFrame(frame);
}
function run(){
 if(phase!=='ready')return;
 try{queue=parse($('editor').value);}catch(error){$('status').textContent=error.message;return;}
 phase='running';
 last=performance.now();
 state={...state,message:'실행 중 · 수달봇이 움직여요.'};
 render();
}
function pause(){
 if(phase==='running'){phase='paused';render();}
}
$('run').onclick=run;
$('pause').onclick=()=>{
 if(phase==='paused'){phase='running';last=performance.now();render();}
 else pause();
};
$('editor').onkeydown=event=>{
 if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.repeat){
  event.preventDefault();
  run();
 }
};
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
$('restart').onclick=reset;
$('hint').onclick=()=>{
 $('hintText').hidden=!$('hintText').hidden;
 $('hint').setAttribute('aria-expanded',String(!$('hintText').hidden));
};
function updateMotion(){
 $('motion').checked=save.motion;
 document.body.classList.toggle('reduced',save.motion);
 if(save.motion)$('maze').classList.remove('celebrate');
}
$('motion').onchange=()=>{save.motion=$('motion').checked;updateMotion();persist();};
$('wipe').onclick=()=>{
 try{localStorage.removeItem(key);localStorage.removeItem(layoutKey);}catch{}
 save={motion:false,cleared:[]};
 previousLayouts=[];
 currentLayouts.length=0;
 updateMotion();
 select(0);
 $('status').textContent='준비 · 저장한 별빛과 설정을 지웠어요.';
};
updateMotion();
select(0);
requestAnimationFrame(frame);
