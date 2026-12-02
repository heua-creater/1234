const $=id=>document.getElementById(id);
const ratios={square:[1080,1080,50,52],poster:[1080,1350,50,80],story:[1080,1920,50,20]};
const key='scene-studio-v1';
const limit=2000;
const validWords=value=>typeof value==='string'&&value.length<=limit&&value.split(/\r\n?|\n/).length<=60;
const fields=['words','size','color','x','y','shade'];
const starter={ratio:'poster',words:'달빛 세탁소\n밤이 남긴 얼룩을 지우는 곳',size:91,color:'#faffdd',x:50,y:80,shade:21,image:null};
let state={...starter};
let library=[];
let selected=null;
let revision=0;
let photo=null;
const canvas=$('preview');
const ctx=canvas.getContext('2d');
const measure=document.createElement('canvas').getContext('2d');
const segmenter=new Intl.Segmenter('ko',{granularity:'grapheme'});

function tell(message,error=false){
 $('status').textContent=message;
 $('status').dataset.error=String(error);
}
function validImage(data){
 return data===null||(typeof data==='string'&&data.length<=3_400_000&&/^data:image\/(?:png|jpeg);base64,[a-z0-9+/=]+$/i.test(data));
}
const range=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max;
function validState(s){
 return s&&Object.hasOwn(ratios,s.ratio)&&validWords(s.words)&&
 range(s.size,24,170)&&/^#[0-9a-f]{6}$/i.test(s.color)&&range(s.x,0,100)&&range(s.y,0,100)&&range(s.shade,0,75)&&validImage(s.image);
}
function validLibrary(rows){
 return Array.isArray(rows)&&rows.length<=40&&new Set(rows.map(item=>item?.id)).size===rows.length&&rows.every(item=>
 item&&typeof item.id==='string'&&/^[0-9a-f-]{36}$/i.test(item.id)&&typeof item.name==='string'&&item.name.trim()&&item.name.length<=70&&validState(item.state));
}
try{
 const raw=localStorage.getItem(key);
 if(raw){
  const data=JSON.parse(raw);
  if(!validLibrary(data))throw Error('저장 데이터 형식이 올바르지 않습니다.');
  library=data;
 }
}catch(error){tell(error.message,true);}
function commit(next){
 localStorage.setItem(key,JSON.stringify(next));
 library=next;
}
function sync(){
 for(const id of fields)$(id).value=state[id];
 $('sizeValue').value=state.size+' px';
 document.querySelectorAll('[data-ratio]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ratio===state.ratio)));
 draw();
}
function demo(w,h){
 const grad=ctx.createLinearGradient(0,0,w,h);
 grad.addColorStop(0,'#101c2d');grad.addColorStop(.58,'#345757');grad.addColorStop(1,'#182321');
 ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
 const moon=ctx.createRadialGradient(w*.71,h*.24,0,w*.71,h*.24,w*.35);
 moon.addColorStop(0,'#f7f6bacc');moon.addColorStop(.48,'#dce9a036');moon.addColorStop(1,'#dce9a000');
 ctx.fillStyle=moon;ctx.fillRect(0,0,w,h);
 ctx.fillStyle='#f6efb5';ctx.beginPath();ctx.arc(w*.71,h*.24,w*.125,0,Math.PI*2);ctx.fill();
 for(let i=0;i<42;i++){
  const x=(i*191%997)/997*w,y=(i*131%719)/719*h*.52;
  ctx.fillStyle=i%3?'#e0f8dcaa':'#faffdd';ctx.fillRect(x,y,3+i%4,3+i%4);
 }
 for(let i=0;i<12;i++){
  const x=i*w/11,base=h*.67,z=(.08+i%3*.04)*h;
  ctx.fillStyle=i%2?'#192e30':'#284244';
  ctx.beginPath();ctx.moveTo(x-w*.10,base);ctx.lineTo(x,base-z);ctx.lineTo(x+w*.09,base);ctx.fill();
 }
 ctx.fillStyle='#0d2024';ctx.fillRect(0,h*.65,w,h*.35);
 ctx.fillStyle='#6e967b';ctx.fillRect(w*.21,h*.43,w*.58,h*.24);
 ctx.fillStyle='#23373c';ctx.fillRect(w*.18,h*.42,w*.64,h*.045);
 ctx.fillStyle='#f4da91';ctx.fillRect(w*.25,h*.50,w*.50,h*.12);
 for(let i=0;i<3;i++){
  const x=w*(.34+i*.16),y=h*.56;
  ctx.fillStyle='#365653';ctx.beginPath();ctx.arc(x,y,w*.057,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#bfd4ad';ctx.beginPath();ctx.arc(x,y,w*.043,0,Math.PI*2);ctx.fill();
 }
 ctx.strokeStyle='#9eb69a';ctx.lineWidth=2;
 for(let i=0;i<13;i++){
  const x=(i*131%853)/853*w,y=h*(.70+i*.016);
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w*.14,y);ctx.stroke();
 }
}
function wrap(text,width){
 const lines=[];
 for(const paragraph of text.replace(/\r\n?/g,'\n').split('\n')){
  let line='';
  for(const {segment} of segmenter.segment(paragraph)){
   if(line&&measure.measureText(line+segment).width>width){lines.push(line);line=segment;}
   else line+=segment;
  }
  lines.push(line);
 }
 return lines;
}
function draw(){
 const [w,h]=ratios[state.ratio];
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
 ctx.fillStyle='#121a20';ctx.fillRect(0,0,w,h);
 if(photo){
  const scale=Math.max(w/photo.width,h/photo.height);
  ctx.drawImage(photo,(w-photo.width*scale)/2,(h-photo.height*scale)/2,photo.width*scale,photo.height*scale);
 }else demo(w,h);
 ctx.fillStyle='rgba(0,0,0,'+state.shade/100+')';ctx.fillRect(0,0,w,h);
 if(state.words){
  const margin=48;
  let size=state.size,lines,font;
  function fit(){
   font='800 '+size+'px system-ui, sans-serif';
   measure.font=font;lines=wrap(state.words,w-2*margin);
   return lines.length*size*1.19 <= h-2*margin;
  }
  let low=8,high=size;
  while(low<high){
   size=Math.ceil((low+high)/2);
   if(fit())low=size;
   else high=size-1;
  }
  size=low;
  fit();
  const textWidth=Math.max(...lines.map(line=>measure.measureText(line).width));
  const blockHeight=lines.length*size*1.19;
  const left=margin+(w-2*margin-textWidth)*state.x/100;
  const top=margin+(h-2*margin-blockHeight)*state.y/100;
  ctx.font=font;ctx.fillStyle=state.color;ctx.textBaseline='top';
  ctx.shadowColor='#070d12';ctx.shadowBlur=size*.18;
  lines.forEach((line,i)=>ctx.fillText(line,left,top+i*size*1.19));
  ctx.shadowBlur=0;
 }
 $('dimensions').textContent=w+' × '+h+' px';
}
function decode(url){
 return new Promise((resolve,reject)=>{
  const img=new Image();
  img.onload=()=>resolve(img);
  img.onerror=()=>reject(Error('이미지 데이터를 읽을 수 없습니다.'));
  img.src=url;
 });
}
async function cleanImage(file){
 if(file.size>20_000_000)throw Error('20MB 이하의 이미지를 선택하세요.');
 const bytes=new Uint8Array(await file.slice(0,8).arrayBuffer());
 const png=[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n);
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(!png&&!jpeg)throw Error('PNG와 JPEG 이미지만 지원합니다.');
 const url=URL.createObjectURL(file);
 try{
  const image=await decode(url);
  return normalizeImage(image);
 }finally{URL.revokeObjectURL(url);}
}
function normalizeImage(image){
  if(image.width*image.height>40_000_000)throw Error('이미지 해상도가 너무 큽니다.');
  const buffer=document.createElement('canvas');
  for(const maxSide of [1500,1000,720]){
   const scale=Math.min(1,maxSide/Math.max(image.width,image.height));
   buffer.width=Math.max(1,Math.round(image.width*scale));
   buffer.height=Math.max(1,Math.round(image.height*scale));
   buffer.getContext('2d').drawImage(image,0,0,buffer.width,buffer.height);
   const imageData=buffer.toDataURL('image/png');
   if(validImage(imageData))return {imageData,photo:buffer};
  }
  throw Error('저장할 이미지 데이터가 너무 큽니다.');
}
function withFile(id,action){
 $(id).addEventListener('change',async()=>{
  const file=$(id).files[0];$(id).value='';
  if(!file)return;
  try{await action(file);}catch(error){tell(error.message||'작업을 완료하지 못했습니다.',true);}
 });
}
withFile('upload',async file=>{
 const request=++revision;
 const clean=await cleanImage(file);
 if(request!==revision)return;
 photo=clean.photo;state.image=clean.imageData;draw();tell('이미지를 불러왔습니다.');
});
for(const id of fields)$(id).addEventListener('input',()=>{
 if(id==='words'&&!validWords($(id).value)){
  $(id).value=state.words;
  tell('문구는 2,000자, 60줄 이내로 입력하세요. 기존 문구를 유지했습니다.',true);
  return;
 }
 state[id]=['words','color'].includes(id)?$(id).value:Number($(id).value);
 $('sizeValue').value=state.size+' px';
 draw();
});
$('ratios').onclick=event=>{
 const ratio=event.target.dataset.ratio;
 if(!ratio||state.ratio===ratio)return;
 const [, ,x,y]=ratios[ratio];Object.assign(state,{ratio,x,y});sync();
};
function download(blob,name){
 const url=URL.createObjectURL(blob);
 const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('download').onclick=()=>{
 draw();canvas.toBlob(blob=>{
  if(!blob){tell('PNG로 저장할 수 없습니다.',true);return;}
  download(blob,'scene-'+state.ratio+'.png');tell('PNG 다운로드를 시작했습니다.');
 },'image/png');
};
function list(){
 $('templates').replaceChildren(...library.map(item=>{
  const row=document.createElement('li'),button=document.createElement('button');
  button.textContent=item.name;
  button.setAttribute('aria-current',String(item.id===selected));
  button.onclick=async()=>{
   const request=++revision;
   try{
    const image=item.state.image?await decode(item.state.image):null;
    if(request!==revision)return;
    selected=item.id;state={...item.state};photo=image;$('name').value=item.name;sync();list();tell('템플릿을 불러왔습니다.');
   }catch(error){tell(error.message,true);}
  };
  row.append(button);return row;
 }));
 $('update').disabled=$('remove').disabled=!selected;
}
function operation(id,action){
 $(id).onclick=()=>{
  try{action();}catch(error){tell(error.name==='QuotaExceededError'?'브라우저 저장 공간이 부족합니다. 기존 템플릿을 유지했습니다.':error.message,true);}
 };
}
function entry(id){
 const name=$('name').value.trim();
 if(!name)throw Error('템플릿 이름을 입력하세요.');
 return {id,name,state:{...state}};
}
operation('create',()=>{
 if(library.length>=40)throw Error('템플릿은 최대 40개까지 저장할 수 있습니다.');
 const item=entry(crypto.randomUUID());
 commit([...library,item]);selected=item.id;list();tell('새 템플릿을 저장했습니다.');
});
operation('update',()=>{
 const item=entry(selected);
 commit(library.map(row=>row.id===selected?item:row));list();tell('선택한 템플릿을 수정했습니다.');
});
operation('remove',()=>{
 commit(library.filter(item=>item.id!==selected));selected=null;$('name').value='';list();tell('선택한 템플릿을 삭제했습니다.');
});
operation('export',()=>{
 download(new Blob([JSON.stringify({version:1,templates:library},null,2)],{type:'application/json'}),'scene-templates.json');
 tell('템플릿 JSON 다운로드를 시작했습니다.');
});
withFile('import',async file=>{
 if(file.size>5_000_000)throw Error('5MB 이하의 JSON을 선택하세요.');
 let data;
 try{data=JSON.parse(await file.text());}catch{throw Error('JSON 문법이 올바르지 않습니다. 기존 템플릿을 유지했습니다.');}
 if(data?.version!==1||!validLibrary(data.templates))throw Error('필수 항목이 없거나 형식이 다릅니다. 기존 템플릿을 유지했습니다.');
 const restored=[];
 for(const row of data.templates){
  const draft=Object.fromEntries(['ratio','image',...fields].map(id=>[id,row.state[id]]));
  if(draft.image){
   draft.image=normalizeImage(await decode(draft.image)).imageData;
  }
  restored.push({id:row.id,name:row.name,state:draft});
 }
 const next=new Map(library.map(row=>[row.id,row]));
 for(const row of restored)next.set(row.id,row);
 if(next.size>40)throw Error('템플릿은 최대 40개까지 저장할 수 있습니다.');
 commit([...next.values()]);selected=null;list();tell('템플릿을 복원했습니다.');
});
sync();list();
