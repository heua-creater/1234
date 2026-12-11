import { HttpError } from './auth.mjs';

export async function importDiary(db,owner,data){
  const tables=['plans','plan_versions','tasks','runs','reviews'];
  const fail=()=>{throw new HttpError(400,'모눈 과제 6 JSON의 데이터 형식이나 연결 관계를 확인해 주세요.');};
  if(data.version!==2 || tables.some(k=>!Array.isArray(data[k])||data[k].length>100)) fail();
  const str=(x,max)=>{if(typeof x!=='string'||x.length>max) fail();return x;};
  const int=(x,min,max)=>{if(!Number.isInteger(x)||x<min||x>max) fail();return x;};
  const date=x=>{if(!/^\d{4}-\d\d-\d\d$/.test(str(x,10))||!Number.isFinite(Date.parse(x))||new Date(x).toISOString().slice(0,10)!==x) fail();return x;};
  const stamp=x=>{if(!Number.isFinite(Date.parse(str(x,40)))) fail();return new Date(x).toISOString();};
  function ids(rows){
    const map=new Map();
    for(const row of rows){
      if(!row || typeof row!=='object' || map.has(str(row.id,100))) fail();
      map.set(row.id,crypto.randomUUID());
    }
    return map;
  }
  const plans=ids(data.plans),tasks=ids(data.tasks),runs=ids(data.runs),versions=ids(data.plan_versions);
  const ref=(map,key)=>map.get(key)??fail();
  const q=(sql,...args)=>db.prepare(sql).bind(...args);
  const batch=[];
  for(const p of data.plans){
    if(date(p.end)<date(p.start)) fail();
    batch.push(q('INSERT INTO plans (id,title,start,end,priority,goal,minutes,improvement,owner_id) VALUES (?,?,?,?,?,?,?,?,?)',ref(plans,p.id),str(p.title,100),p.start,p.end,int(p.priority,1,3),str(p.goal,1000),int(p.minutes,0,100000),str(p.improvement,1000),owner));
  }
  for(const p of data.plans) if(p.previous_id!=null){
    batch.push(q('UPDATE plans SET previous_id=? WHERE id=? AND owner_id=?',ref(plans,p.previous_id),ref(plans,p.id),owner));
  }
  for(const version of data.plan_versions){
    let old;
    try{old=JSON.parse(str(version.snapshot,8000));}catch{fail();}
    if(!old || old.id!==version.plan_id) fail();
    const snapshot={id:ref(plans,old.id),title:str(old.title,100),start:date(old.start),end:date(old.end),priority:int(old.priority,1,3),goal:str(old.goal,1000),minutes:int(old.minutes,0,100000),previous_id:old.previous_id==null?null:ref(plans,old.previous_id),improvement:str(old.improvement,1000)};
    batch.push(q('INSERT INTO plan_versions VALUES (?,?,?,?)',ref(versions,version.id),ref(plans,version.plan_id),stamp(version.at),JSON.stringify(snapshot)));
  }
  for(const t of data.tasks){
    batch.push(q('INSERT INTO tasks VALUES (?,?,?,?,?,?,?,?,?,?)',ref(tasks,t.id),ref(plans,t.plan_id),str(t.title,140),date(t.due),int(t.priority,1,3),str(t.tag,60),int(t.minutes,0,100000),int(t.done,0,1),int(t.cycle,0,1000000),int(t.deleted,0,1)));
  }
  for(const r of data.runs){
    const start=stamp(r.started),end=stamp(r.ended);
    if(end<start) fail();
    batch.push(q('INSERT INTO runs VALUES (?,?,?,?,?,?,?)',ref(runs,r.id),ref(tasks,r.task_id),start,end,int(r.minutes,0,100000),str(r.blocker,500),r.completion_cycle==null?null:int(r.completion_cycle,0,1000000)));
  }
  for(const r of data.reviews) batch.push(q('INSERT INTO reviews VALUES (?,?,?)',ref(plans,r.plan_id),str(r.improvement,1000),stamp(r.updated_at)));
  if(batch.length) await db.batch(batch);
  return {plans:plans.size,tasks:tasks.size,runs:runs.size};
}
