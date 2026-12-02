export const moves = {right:[0,1],left:[0,-1],up:[-1,0],down:[1,0]};
export const levels = [
 {name:'쉬움', title:'별빛 터널', concept:'순차 실행', map:['#######','#S...G#','#######'], hint:'right(4)를 실행해 별빛까지 이동하세요.'},
 {name:'보통', title:'출입증 실험실', concept:'인증 확인', map:['#######','#S.K..#','###D###','#..G..#','#######'], checks:[['staff',true],['guest',false]], hint:'출입증 칸까지 이동한 다음 rules(staff)를 입력하고 아래로 이동하세요.'},
 {name:'어려움', title:'연구소 갈림길', concept:'최소 권한', map:['#######','#S#..G#','#.#.#D#','#..K..#','#######'], checks:[['staff',true],['guest',false],['visitor',false]], hint:'아래쪽 통로에서 출입증을 챙기세요. 직원에게만 금고를 열 수 있는 규칙이 필요해요.'},
 {name:'매우 어려움', title:'자정 교대 금고', concept:'임시 권한 만료', map:['#######','#S#...#','#.#D#G#','#.K...#','#...###','#######'], checks:[['staff',true],['guest',false],['active',true],['expired',false]], hint:'직원과 교대 시간이 남은 대타를 허용하세요. 문을 지나 위쪽에서 별빛 칸으로 내려가야 해요.'},
];
export const identities = {staff:'직원',guest:'손님',visitor:'방문객',active:'교대 중 대타',expired:'근무가 끝난 대타'};
const roles = Object.keys(identities);
export function parse(source) {
 const program=[];
 for (const [i,row] of source.split('\n').entries()) {
  const line=row.trim();
  if (!line || line.startsWith('//')) continue;
  const move=/^(right|left|up|down)\(\s*([1-7])?\s*\);?$/.exec(line);
  const rule=/^rules\(([^()]*)\);?$/.exec(line);
  if (move) {
   for(let n=0;n<Number(move[2] ?? 1);n++) program.push({type:'move', direction:move[1]});
  } else if (rule) {
   const allowed=rule[1].split(',').map(role=>role.trim());
   if(!allowed.every(role=>roles.includes(role))) throw new Error(`${i+1}번째 줄: 출입증 종류를 확인하세요.`);
   program.push({type:'rule', allowed});
  } else throw new Error(`${i+1}번째 줄: 명령어를 확인하세요.`);
 }
 if(!program.length) throw new Error('실행할 명령을 입력하세요.');
 return program;
}
export function initial(level) {
 const row=level.map.findIndex(line=>line.includes('S'));
 return {row,col:level.map[row].indexOf('S'),badge:false,allowed:[],opened:false,audit:[],message:'준비 · 수달봇이 명령을 기다려요.',status:'ready'};
}
export function step(level,state,command) {
 if(command.type==='rule') return {...state,allowed:command.allowed,message:'수달봇이 출입 규칙을 설정했어요.'};
 const [dy,dx]=moves[command.direction], row=state.row+dy,col=state.col+dx;
 const tile=level.map[row]?.[col];
 if(!tile || tile==='#') return {...state,status:'lost',message:'실패 · 벽에 부딪혔어요.'};
 if(tile==='D'){
  if(!state.badge) return {...state,status:'lost',message:'실패 · 먼저 출입증을 챙겨야 해요.'};
  const allowedByMission=new Set(level.checks.filter(([,allowed])=>allowed).map(([role])=>role));
  const audit=roles.map(role=>({role,expected:allowedByMission.has(role),actual:state.allowed.includes(role)}));
  if(audit.some(check=>check.expected!==check.actual))return {...state,audit,status:'lost',message:'실패 · 금고 출입 규칙이 올바르지 않아요.'};
  return {...state,row,col,audit,opened:true,message:'출입 검사 통과 · 수달봇이 금고 문을 열었어요.'};
 }
 if(tile==='G'){
  if(level.checks && !state.opened)return {...state,status:'lost',message:'실패 · 먼저 금고 문에서 출입 검사를 통과하세요.'};
  return {...state,row,col,status:'won',message:'성공! 수달봇이 별빛을 되찾았어요.'};
 }
 return {...state,row,col,badge:state.badge||tile==='K',message:tile==='K'?'수달봇이 출입증을 챙겼어요.':'수달봇이 한 칸 이동했어요.'};
}

const alternateLayouts = [
 ['#######','#S..###','###.###','###..G#','#######'],
 ['#######','#S....#','#.###K#','#....D#','#####G#','#######'],
 ['#######','#S....#','###.#K#','#G.D..#','#######'],
 ['#######','#S#..G#','#.#D###','#.K...#','#...#.#','#######'],
];

function rotate(map) {
 return Array.from({length:map[0].length},(_,col)=>map.map(row=>row[col]).reverse().join(''));
}

export const layouts = levels.map((level,index)=>{
 const unique=new Map();
 for(const original of [level.map,alternateLayouts[index]]){
  for(let map of [original,original.map(row=>[...row].reverse().join(''))]){
   for(let turn=0;turn<4;turn++){
    unique.set(map.join('\n'),map);
    map=rotate(map);
   }
  }
 }
 return [...unique.values()];
});
