const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), x=>x.toString(16).padStart(2,'0')).join('');
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const ttl = 8*60*60;
const iterations = 100000;
const authError = '아이디 또는 비밀번호를 확인해 주세요.';
const cookie = (value,age) => '__Host-monun='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+age;
const q = (db,sql,...args) => db.prepare(sql).bind(...args);

export class HttpError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
async function hashPassword(password,salt){
  const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations},key,256));
}
async function matches(password,row){
  const candidate=await hashPassword(password,row?.salt??'0'.repeat(32));
  const expected=row?.hash??'0'.repeat(64);
  let diff=0;
  for(let i=0;i<64;i++) diff|=candidate.charCodeAt(i)^expected.charCodeAt(i);
  return !!row && diff===0;
}
export async function session(db,request){
  const token=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-monun=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token) return null;
  const hash=await digest(token);
  return q(db,'SELECT s.hash,s.user_id,u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=? AND s.expires>?',hash,Date.now()).first();
}
async function newSession(db,user){
  const token=random(32);
  await db.batch([
    q(db,'DELETE FROM sessions WHERE expires<=?',Date.now()),
    q(db,'INSERT INTO sessions VALUES (?,?,?)',await digest(token),user.id,Date.now()+ttl*1000)
  ]);
  return {body:{username:user.username},cookie:cookie(token,ttl)};
}
function passwordValid(password){return typeof password==='string' && password.length>=12 && password.length<=128;}
export async function authAction(db,action,b,current){
  if(action==='logout'){
    if(current) await q(db,'DELETE FROM sessions WHERE hash=?',current.hash).run();
    return {body:{ok:true},cookie:cookie('',0)};
  }
  if(action==='password'){
    if(!current) throw new HttpError(401,'로그인이 필요합니다.');
    const user=await q(db,'SELECT * FROM users WHERE id=?',current.user_id).first();
    if(!passwordValid(b.next)) throw new HttpError(400,'새 비밀번호는 12~128자여야 합니다.');
    if(typeof b.password!=='string' || b.password.length>128 || !await matches(b.password,user)) throw new HttpError(401,authError);
    const salt=random(16);
    const hash=await hashPassword(b.next,salt);
    await db.batch([
      q(db,'UPDATE users SET salt=?,hash=? WHERE id=? AND hash=?',salt,hash,user.id,user.hash),
      q(db,'DELETE FROM sessions WHERE user_id=? AND EXISTS (SELECT 1 FROM users WHERE id=? AND hash=?)',user.id,user.id,hash)
    ]);
    return {body:{ok:true},cookie:cookie('',0)};
  }
  const username=typeof b.username==='string'?b.username.trim().toLowerCase():'';
  const password=b.password;
  if(action==='signup'){
    if(!/^[a-z0-9_-]{3,32}$/.test(username)||!passwordValid(password)) throw new HttpError(400,'아이디는 영문·숫자 3~32자, 비밀번호는 12~128자로 입력하세요.');
    const salt=random(16), user={id:crypto.randomUUID(),username};
    const result=await q(db,'INSERT OR IGNORE INTO users VALUES (?,?,?,?)',user.id,username,salt,await hashPassword(password,salt)).run();
    if(!result.meta.changes) throw new HttpError(409,'이미 사용 중인 아이디입니다.');
    return {body:{ok:true}};
  }
  if(action==='login'){
    if(typeof password!=='string'||password.length>128) throw new HttpError(401,authError);
    const user=await q(db,'SELECT * FROM users WHERE username=?',username).first();
    if(!await matches(password,user)) throw new HttpError(401,authError);
    return newSession(db,user);
  }
  throw new HttpError(404,'지원하지 않는 주소입니다.');
}
