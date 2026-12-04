import {writeFile,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {actual,sourceUrl} from './core.mjs';

const file=new URL('./live-records.json',import.meta.url);
const entries=JSON.parse(await readFile(file,'utf8'));
const raw=JSON.parse(execFileSync('curl',['-fsSL','--max-time','15',sourceUrl],{encoding:'utf8'}));
const row=actual(raw,new Date().toISOString());
if(entries.some(item=>item.row.record_date===row.record_date)){
 console.log('이미 보존된 실제 KST 날짜:',row.record_date);
}else if(entries.length<2){
 entries.push({row,raw});
 await writeFile(file,JSON.stringify(entries,null,2)+'\n');
 console.log(row);
}else console.log('제출 검증용 실제 2건이 이미 보존되어 있습니다.');
