import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {actual,empty,replay,delta,dateKey} from './core.mjs';

const fixture=async name=>JSON.parse(await readFile(new URL('./fixtures/'+name+'.json',import.meta.url),'utf8'));
async function apply(state,name){
 const sample=await fixture(name);
 const result=replay(state,sample);
 const {expected}=sample;
 assert.equal(result.freshness,expected.freshness,name);
 assert.equal(result.error_code,expected.error_code,name);
 assert.equal(result.rows.length,expected.row_count,name);
 assert.equal(result.rows.at(-1).normalized_value,expected.stored_value,name);
 if(expected.record_date)assert.equal(result.rows.at(-1).record_date,expected.record_date,name);
 if(Object.hasOwn(expected,'delta'))assert.equal(delta(result.rows),expected.delta,name);
 if(result.freshness==='stale')assert.deepEqual(result.rows,state.rows,name);
 return result;
}
const first=await apply(empty(),'normal-d1-a');
const baseline=await apply(first,'normal-d1-b');
assert.equal(first.rows[0].record_id,baseline.rows[0].record_id);
assert.equal((await apply(baseline,'normal-d1-b')).rows.length,1);
await apply(baseline,'normal-d2');
for(const name of ['timeout','auth-401','rate-429','offline','schema-break'])await apply(baseline,name);
await apply(await apply(baseline,'timeout'),'recover-d2');
assert.equal(dateKey('2026-08-24T14:59:59Z'),'2026-08-24');
assert.equal(dateKey('2026-08-24T15:00:00Z'),'2026-08-25');
for(const {raw,row} of JSON.parse(await readFile(new URL('./live-records.json',import.meta.url),'utf8'))){
 assert.deepEqual(actual(raw,row.fetched_at),row);
}
console.log('9 fixtures, five failure preservations, recovery, same-day update, KST midnight, and live source match passed.');
