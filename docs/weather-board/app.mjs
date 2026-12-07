import {buildExport} from './export.mjs';
import {dateKey,sourceUrl,actual,empty,success,failed,delta,fetchReading,replay,errorLabels} from './core.mjs';

const $=id=>document.getElementById(id);
const fixtureNames={
 'normal-d1-a':'1일차 첫 조회 (100 pt)','normal-d1-b':'1일차 갱신 (105 pt)','normal-d2':'2일차 정상 조회 (120 pt)',
 timeout:'응답 시간 초과','auth-401':'외부 원천 401','rate-429':'외부 원천 429',offline:'오프라인',
 'schema-break':'응답 형식 변경','recover-d2':'2일차 회복 (120 pt)',
};
const dailyKey='weather-board:live:v1';
const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'medium'});
const stamp=value=>value?time.format(new Date(value)):'제공되지 않음';
let live=empty(),sample=empty(),archive=[];
const storageMessage=()=>{
 $('liveStatus').textContent+=' · 브라우저 저장 공간을 사용할 수 없습니다.';
};
const byDate=(a,b)=>a.record_date.localeCompare(b.record_date);
function link(row){
 const a=document.createElement('a');a.href=row.source_url;a.textContent=row.source_name;
 return a;
}
function rowCells(values){
 const tr=document.createElement('tr');
 for(const value of values){
  const td=document.createElement('td');
  if(value instanceof Node)td.append(value);
  else td.textContent=value;
  tr.append(td);
 }
 return tr;
}
function changeText(rows){
 const value=delta(rows);
 if(value===null)return '일별 변화 · 두 번째 날짜의 기록을 기다리고 있어요.';
 const [previous,current]=rows.slice(-2);
 const adjacent=(Date.parse(current.record_date)-Date.parse(previous.record_date))===86400000;
 return (adjacent?'전일 대비 ':'이전 기록 대비 ')+(value>0?'+':'')+value+' '+current.unit;
}
function liveView(){
 const rows=new Map(live.rows.map(row=>[row.record_date,row]));
 for(const entry of archive)rows.set(entry.row.record_date,entry.row);
 const daily=[...rows.values()].sort(byDate);
 const download=$('downloadCsv');
 download.disabled=daily.length===0;
 download.onclick=()=>{
  const exported=buildExport(daily);
  if(!exported)return;
  const url=URL.createObjectURL(new Blob([exported.text],{type:exported.mime}));
  const anchor=document.createElement('a');
  anchor.href=url;anchor.download=exported.filename;
  document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 const row=live.rows.at(-1)||daily.at(-1);
 $('temperature').textContent=row?row.normalized_value+' '+row.unit:'–';
 $('liveStatus').textContent=live.freshness==='stale'?'마지막 정상값 · '+errorLabels[live.error_code]:
 live.freshness==='fresh'?'정상 조회':row?'공개 보존 기록 · 새로 조회할 수 있어요.':'아직 정상 기록이 없습니다.';
 $('facts').replaceChildren(...[
  ['출처',link(row||{source_url:sourceUrl,source_name:'Open-Meteo'})],['출처 시각',row?stamp(row.source_time):'–'],
  ['조회 시각',row?stamp(row.fetched_at):'–'],['기준 시간대','Asia/Seoul (KST)'],
 ].map(([label,value])=>{
  const wrapper=document.createElement('div'), dt=document.createElement('dt'), dd=document.createElement('dd');
  dt.textContent=label;dd.append(value);wrapper.append(dt,dd);return wrapper;
 }));
 $('liveRows').replaceChildren(...daily.map(item=>rowCells([item.record_date,item.normalized_value+' '+item.unit,
  stamp(item.source_time),stamp(item.fetched_at),link(item)])));
 const comparison=archive.length===2?archive.map(entry=>entry.row):daily;
 $('delta').textContent=changeText(comparison);
 $('trend').replaceChildren(...comparison.slice(-2).map(item=>{
  const point=document.createElement('li'), day=document.createElement('span'), value=document.createElement('strong');
  day.textContent=item.record_date;
  value.textContent=item.normalized_value+' '+item.unit;
  point.append(day,value);
  return point;
 }));
 $('receipts').replaceChildren(...archive.map(({row,raw})=>{
  const block=document.createElement('section'), title=document.createElement('h3'), pre=document.createElement('pre');
  title.textContent=row.record_date+' · '+row.normalized_value+' '+row.unit;
  pre.textContent=JSON.stringify({source_url:row.source_url,source_observed_at:row.source_time,normalized_value:row.normalized_value,unit:row.unit},null,2);
  const note=document.createElement('p');
  note.textContent='원본 응답 '+raw.current.temperature_2m+' '+raw.current_units.temperature_2m+' · 해당 날짜에 과제 플랫폼에서 영수증을 기록하세요.';
  block.append(title,note,pre);return block;
 }));
}
function sampleView(){
 const last=sample.rows.at(-1);
 $('testStatus').textContent=sample.freshness?
  sample.freshness+' / '+sample.error_code+(sample.error_code==='none'?'':' · '+errorLabels[sample.error_code])+
  ' · 마지막 정상값 '+(last?last.normalized_value+' '+last.unit:'없음')+' · '+sample.rows.length+'건 · '+changeText(sample.rows):
  '합성 기록 0건';
 $('sampleRows').replaceChildren(...sample.rows.map(row=>rowCells([row.record_date,row.normalized_value+' '+row.unit,row.record_id])));
}
async function loadArchive(){
 try{
  const response=await fetch('./live-records.json',{cache:'no-store'});
  if(!response.ok)throw Error();
  archive=(await response.json()).filter(({row,raw})=>JSON.stringify(actual(raw,row.fetched_at))===JSON.stringify(row));
 }catch{archive=[];}
}
try{
 const stored=JSON.parse(localStorage.getItem(dailyKey)||'[]');
 for(const row of stored)live=success(live,row);
 live={...live,freshness:null,error_code:null};
}catch{live=empty();}
const ready=loadArchive().then(liveView);
liveView();
$('refresh').onclick=async()=>{
 $('refresh').disabled=true;$('liveStatus').textContent='조회 중…';
 try{
  await ready;
  const {row}=await fetchReading();
  live=success(live,row);liveView();
  try{localStorage.setItem(dailyKey,JSON.stringify(live.rows));}catch{storageMessage();}
 }catch(error){live=failed(live,error.code||'offline');liveView();}
 finally{$('refresh').disabled=false;}
};
for(const [value,label] of Object.entries(fixtureNames)){
 const option=document.createElement('option');option.value=value;option.textContent=label;$('fixture').append(option);
}
async function runFixture(name){
 for(const id of ['play','recover','reset'])$(id).disabled=true;
 try{
  const response=await fetch('./fixtures/'+name+'.json');
  if(!response.ok)throw Error();
  sample=replay(sample,await response.json());sampleView();
 }catch{$('testStatus').textContent='합성 파일을 불러올 수 없습니다. 합성 기록은 유지됩니다.';}
 finally{for(const id of ['play','recover','reset'])$(id).disabled=false;}
}
$('play').onclick=()=>runFixture($('fixture').value);
$('recover').onclick=()=>runFixture('recover-d2');
$('reset').onclick=()=>{sample=empty();sampleView();};
sampleView();
