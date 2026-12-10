import { page } from './page.mjs';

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

async function mutate(db, b) {
  const q = (sql,...args) => db.prepare(sql).bind(...args);
  const id = () => crypto.randomUUID();
  const now = new Date().toISOString();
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
      const result = await q("INSERT INTO plans SELECT ?,?,?,?,?,?,?,plan_id,improvement FROM reviews WHERE plan_id=? AND improvement<>''",newId,...fields,b.previous).run();
      required(result.meta.changes, '회고에 개선점을 먼저 저장해 주세요.');
    } else {
      await q('INSERT INTO plans (id,title,start,end,priority,goal,minutes) VALUES (?,?,?,?,?,?,?)',newId,...fields).run();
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
    if (url.pathname !== '/api/diary') return new Response('Not found',{status:404});
    const json = (result,status=200) => Response.json(result,{status,headers});
    try {
      if (request.method === 'GET') {
        const tables = ['plans','plan_versions','tasks','runs','reviews'];
        const rows = await env.DB.batch(tables.map(table=>env.DB.prepare('SELECT * FROM '+table)));
        return json(Object.fromEntries(tables.map((table,i)=>[table,rows[i].results])));
      }
      if (request.method !== 'POST') return json({error:'지원하지 않는 요청입니다.'},405);
      if (!request.headers.get('content-type')?.startsWith('application/json') || (request.headers.has('origin') && request.headers.get('origin') !== url.origin)) return json({error:'요청 형식을 확인해 주세요.'},403);
      const body = await request.text();
      if (body.length > 12000) return json({error:'입력 길이가 너무 깁니다.'},413);
      return json({id:await mutate(env.DB,JSON.parse(body))});
    } catch (error) {
      if (error instanceof RangeError || error instanceof SyntaxError) return json({error:error.message},400);
      console.error(error.message);
      return json({error:'서버 저장소에 접속할 수 없습니다. 잠시 후 다시 시도해 주세요.'},500);
    }
  }
};
