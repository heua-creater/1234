export const zone = 'Asia/Seoul';
export const sourceUrl = 'https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&current=temperature_2m&timezone=Asia%2FSeoul';
const dateFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
export const dateKey = iso => dateFormat.format(new Date(iso));
export const errorLabels = {timeout:'응답 시간 초과',auth:'외부 원천 인증 거절 (401)',rate_limit:'호출 제한 (429)',offline:'네트워크 연결 실패',schema_error:'응답 형식 변경'};
const failure = code => Object.assign(new Error(errorLabels[code]),{code});

export function normalize(row){
 if (!row || !Number.isFinite(row.normalized_value) || !row.signal_id || !row.unit ||
     !row.source_name || !row.source_url?.startsWith('https://') || row.record_timezone!==zone ||
     !Number.isFinite(Date.parse(row.fetched_at)) || dateKey(row.fetched_at)!==row.record_date ||
     (row.source_time!==null && !Number.isFinite(Date.parse(row.source_time)))) throw failure('schema_error');
 return {...row};
}
export function actual(raw, now){
 const current=raw?.current;
 if(raw?.timezone!==zone || raw.current_units?.temperature_2m!=='°C' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(current?.time??'')) throw failure('schema_error');
 const observed=new Date(current.time+':00+09:00');
 if(!Number.isFinite(+observed))throw failure('schema_error');
 return normalize({signal_id:'seoul-temperature',normalized_value:current.temperature_2m,unit:'°C',source_name:'Open-Meteo',
  source_url:sourceUrl,source_time:observed.toISOString(),fetched_at:now,record_timezone:zone,record_date:dateKey(now)});
}
export function empty(){return {rows:[],freshness:null,error_code:null};}
export function success(state,row){
 const reading=normalize(row);
 const record_id=reading.signal_id+':'+reading.record_date;
 const rows=state.rows.filter(item=>item.record_id!==record_id);
 rows.push({...reading,record_id});
 rows.sort((a,b)=>a.record_date.localeCompare(b.record_date));
 return {rows,freshness:'fresh',error_code:'none'};
}
export function failed(state, code){return {...state,freshness:'stale',error_code:code};}
export function delta(rows){
 const [previous,current]=rows.slice(-2);
 if(!previous||!current||previous.unit!==current.unit)return null;
 return Number((current.normalized_value-previous.normalized_value).toFixed(6));
}
export async function fetchReading(){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),8000);
 try{
  const response=await fetch(sourceUrl,{signal:controller.signal,cache:'no-store'});
  if(response.status===401)throw failure('auth');
  if(response.status===429)throw failure('rate_limit');
  if(!response.ok)throw failure('schema_error');
  let raw;
  try{raw=await response.json();}catch(error){if(controller.signal.aborted)throw error;throw failure('schema_error');}
  return {row:actual(raw,new Date().toISOString()),raw};
 }catch(error){throw failure(controller.signal.aborted?'timeout':error.code||'offline');}
 finally{clearTimeout(timer);}
}
export function replay(state,fixture){
 const {transport,payload}=fixture;
 if(transport.mode==='offline')return failed(state,'offline');
 if(transport.mode==='timeout'||transport.delay_ms>transport.deadline_ms)return failed(state,'timeout');
 if(transport.status===401)return failed(state,'auth');
 if(transport.status===429)return failed(state,'rate_limit');
 try{
  if(transport.status!==200)throw failure('schema_error');
  return success(state,payload);
 }catch{return failed(state,'schema_error');}
}
