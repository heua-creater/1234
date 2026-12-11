import { page } from './page.mjs';
import { authAction, session, HttpError } from './auth.mjs';
import { importDiary } from './import.mjs';

const headers = {'cache-control':'no-store','x-content-type-options':'nosniff'};
const validDate = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const required = (condition, message) => { if (!condition) throw new RangeError(message); };
function value(input, max, optional = false) {
  required(typeof input === 'string' && input.length <= max && (optional || input.trim()), '입력한 내용을 확인해 주세요.');
  return input.trim();
}
function integer(input, min, max) {
  required(Number.isInteger(input) && input >= min && input <= max, '숫자 범위를 확인해 주세요.');
  return input;
}

async function mutate(db, b, owner) {
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  const id = () => crypto.randomUUID();
  const now = new Date().toISOString();
  const planScope = 'SELECT id FROM plans WHERE owner_id=?';
  const taskScope = 'plan_id IN ('+planScope+')';
  const missing = () => { throw new HttpError(404,'기록을 찾을 수 없습니다.'); };
  async function ownsPlan(plan) {
    if(!await q('SELECT id FROM plans WHERE id=? AND owner_id=?',plan,owner).first()) missing();
  }
  async function ownsTask(task) {
    if(!await q('SELECT id FROM tasks WHERE id=? AND deleted=0 AND '+taskScope,task,owner).first()) missing();
  }
  if (b.action==='plan' && (b.id||b.previous)) await ownsPlan(b.id||b.previous);
  if (b.action==='review' || b.action==='task' && !b.id) await ownsPlan(b.plan);
  if (['delete','reopen','run'].includes(b.action) || b.action==='task' && b.id) await ownsTask(b.id);
  if (b.action === 'plan') {
    required(validDate(b.start) && validDate(b.end) && b.end >= b.start, '계획 기간을 확인해 주세요.');
    const fields = [value(b.title,100),b.start,b.end,integer(b.priority,1,3),value(b.goal,1000),integer(b.minutes,0,100000)];
    if (b.id) {
      await db.batch([
        q("INSERT INTO plan_versions SELECT ?,id,?,json_object('id',id,'title',title,'start',start,'end',end,'priority',priority,'goal',goal,'minutes',minutes,'previous_id',previous_id,'improvement',improvement) FROM plans WHERE id=?",id(),now,b.id),
        q('UPDATE plans SET title=?,start=?,end=?,priority=?,goal=?,minutes=? WHERE id=?',...fields,b.id)
      ]);
      return b.id;
    }
    const newId = id();
    if (b.previous) {
      const result = await q("INSERT INTO plans (id,title,start,end,priority,goal,minutes,previous_id,improvement,owner_id) SELECT ?,?,?,?,?,?,?,plan_id,improvement,? FROM reviews WHERE plan_id=? AND improvement<>''",newId,...fields,owner,b.previous).run();
      required(result.meta.changes, '회고에 개선점을 먼저 저장해 주세요.');
    } else {
      await q('INSERT INTO plans (id,title,start,end,priority,goal,minutes,owner_id) VALUES (?,?,?,?,?,?,?,?)',newId,...fields,owner).run();
    }
    return newId;
  }
  if (b.action === 'task') {
    required(validDate(b.due), '마감일을 확인해 주세요.');
    const fields = [value(b.title,140),b.due,integer(b.priority,1,3),value(b.tag,60,true),integer(b.minutes,0,100000)];
    if (b.id) await q('UPDATE tasks SET title=?,due=?,priority=?,tag=?,minutes=? WHERE id=? AND deleted=0',...fields,b.id).run();
    else await q('INSERT INTO tasks (id,plan_id,title,due,priority,tag,minutes) VALUES (?,?,?,?,?,?,?)',id(),b.plan,...fields).run();
    return;
  }
  if (b.action === 'review') {
    await q('INSERT INTO reviews VALUES (?,?,?) ON CONFLICT(plan_id) DO UPDATE SET improvement=excluded.improvement,updated_at=excluded.updated_at',b.plan,value(b.improvement,1000),now).run();
    return;
  }
  if (b.action === 'delete') return q('UPDATE tasks SET deleted=1 WHERE id=?',b.id).run();
  if (b.action === 'reopen') return q('UPDATE tasks SET done=0,cycle=cycle+1 WHERE id=? AND deleted=0 AND done=1 AND cycle=?',b.id,b.cycle).run();
  if (b.action === 'run') {
    const started = Date.parse(b.started), ended = Date.parse(b.ended);
    required(Number.isFinite(started) && Number.isFinite(ended) && ended >= started, '실행 시작·종료 시각을 확인해 주세요.');
    const minutes = integer(b.minutes,0,100000);
    const blocker = value(b.blocker,500,true);
    required(typeof b.key === 'string' && /^[a-f0-9-]{36}$/.test(b.key), '저장 요청을 다시 열어 주세요.');
    const cycle = b.complete ? integer(b.cycle,0,1000000) : null;
    const fields = [b.key,new Date(started).toISOString(),new Date(ended).toISOString(),minutes,blocker,cycle,b.id];
    const insert = q('INSERT OR IGNORE INTO runs SELECT ?,id,?,?,?,?,? FROM tasks WHERE id=? AND deleted=0 AND (? IS NULL OR (cycle=? AND done=0))',...fields,cycle,cycle);
    if (b.complete) {
      await db.batch([insert,q('UPDATE tasks SET done=1 WHERE id=? AND deleted=0 AND cycle=? AND EXISTS (SELECT 1 FROM runs WHERE task_id=tasks.id AND completion_cycle=tasks.cycle)',b.id,cycle)]);
    } else await insert.run();
    return;
  }
  throw new RangeError('지원하지 않는 작업입니다.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' && request.method === 'GET') return new Response(page,{headers:{...headers,'content-type':'text/html;charset=utf-8','content-security-policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
    if (!url.pathname.startsWith('/api/')) return new Response('Not found',{status:404});
    const json = (result,status=200,cookie) => Response.json(result,{status,headers:cookie?{...headers,'set-cookie':cookie}:headers});
    try {
      const db=env.DB;
      const current=await session(db,request);
      const route=url.pathname;
      const owner=current?.user_id;
      if(request.method==='GET' && route==='/api/auth/me') return json({username:current?.username??null});
      if(!route.startsWith('/api/auth/') && !owner) return json({error:'로그인이 필요합니다.'},401);
      if(request.method==='GET' && route.startsWith('/api/diary')){
        const scope='SELECT id FROM plans WHERE owner_id=?';
        const taskScope='SELECT id FROM tasks WHERE plan_id IN ('+scope+')';
        if(route.startsWith('/api/diary/tasks/')){
          const id=route.slice('/api/diary/tasks/'.length);
          const task=await db.prepare('SELECT * FROM tasks WHERE id=? AND deleted=0 AND plan_id IN ('+scope+')').bind(id,owner).first();
          return task?json(task):json({error:'기록을 찾을 수 없습니다.'},404);
        }
        if(route!=='/api/diary') return json({error:'기록을 찾을 수 없습니다.'},404);
        const queries={
          plans:'SELECT id,title,start,end,priority,goal,minutes,previous_id,improvement FROM plans WHERE owner_id=?',
          plan_versions:'SELECT * FROM plan_versions WHERE plan_id IN ('+scope+')',
          tasks:'SELECT * FROM tasks WHERE plan_id IN ('+scope+')',
          runs:'SELECT * FROM runs WHERE task_id IN ('+taskScope+')',
          reviews:'SELECT * FROM reviews WHERE plan_id IN ('+scope+')'
        };
        const rows=await db.batch(Object.values(queries).map(sql=>db.prepare(sql).bind(owner)));
        return json(Object.fromEntries(Object.keys(queries).map((table,i)=>[table,rows[i].results])));
      }
      if(request.method!=='POST') return json({error:'지원하지 않는 요청입니다.'},405);
      if(!request.headers.get('content-type')?.startsWith('application/json') ||
        (request.headers.has('origin') && request.headers.get('origin')!==url.origin)) return json({error:'요청 형식을 확인해 주세요.'},403);
      const raw=await request.text();
      if(raw.length>(route==='/api/import'?250000:12000)) return json({error:'입력 길이가 너무 깁니다.'},413);
      const body=JSON.parse(raw);
      if(!body || typeof body!=='object' || Array.isArray(body)) return json({error:'요청 형식을 확인해 주세요.'},400);
      if(route.startsWith('/api/auth/')){
        const result=await authAction(db,route.slice('/api/auth/'.length),body,current);
        return json(result.body,200,result.cookie);
      }
      if(route==='/api/import') return json(await importDiary(db,owner,body));
      if(route!=='/api/diary') return json({error:'기록을 찾을 수 없습니다.'},404);
      return json({id:await mutate(db,body,owner)});
    } catch (error) {
      if (error instanceof HttpError) return json({error:error.message},error.status);
      if (error instanceof RangeError || error instanceof SyntaxError) return json({error:error.message},400);
      console.error(error.message);
      return json({error:'서버 저장소에 접속할 수 없습니다. 잠시 후 다시 시도해 주세요.'},500);
    }
  }
};
