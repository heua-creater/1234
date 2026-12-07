import assert from 'node:assert/strict';

const baseline={record_date:'2026-12-04',normalized_value:7.5,unit:'°C',source_name:'Open-Meteo',source_time:'2026-12-04T08:30:00.000Z',fetched_at:'2026-12-04T08:40:28.498Z',source_url:'https://example.invalid/data'};
const next={...baseline,record_date:'2026-12-05',normalized_value:4.2};
const implementation=await import('../docs/weather-board/export.mjs').catch(error=>({error}));
const run=(rows)=>{if(implementation.error)throw implementation.error;return implementation.buildExport(rows);};
const text=row=>run([row]).text;
const checks=[
 ['CSV-01',()=>assert.equal(run([]),null)],
 ['CSV-02',()=>assert.equal(run([baseline]).filename,'weather-records-2026-12-04.csv')],
 ['CSV-03',()=>assert.equal(run([baseline]).mime,'text/csv;charset=utf-8')],
 ['CSV-04',()=>assert.equal(text(baseline)[0],'\uFEFF')],
 ['CSV-05',()=>assert.equal(text(baseline).replace(/^\uFEFF/,'').split(/\r?\n/)[0],'record_date,normalized_value,unit,source_name,source_time,fetched_at,source_url')],
 ['CSV-06',()=>assert.deepEqual(run([next,baseline]).text.trimEnd().split(/\r?\n/).slice(1).map(row=>row.split(',').slice(0,2)),[['2026-12-04','7.5'],['2026-12-05','4.2']])],
 ['CSV-07',()=>assert.ok(text({...baseline,source_name:'Seoul, Korea'}).includes(',"Seoul, Korea",'))],
 ['CSV-08',()=>assert.ok(text({...baseline,source_name:'Station "A"\nSeoul'}).includes(',"Station ""A""\nSeoul",'))],
 ['CSV-09',()=>assert.ok(text({...baseline,source_time:null}).includes('Open-Meteo,,2026-12-04T08:40:28.498Z'))],
 ['CSV-10',()=>assert.ok(text({...baseline,source_name:'=1+1'}).includes(",'=1+1,"))],
];
let passed=0;
for(const [id,check] of checks){try{check();passed++;console.log(id,'PASS');}catch(error){console.log(id,'FAIL',error.message.split('\n')[0]);}}
console.log(`SUMMARY ${passed}/10`);
process.exitCode=passed===10?0:1;
