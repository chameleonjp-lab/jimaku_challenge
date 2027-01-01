import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {NextVideo,fetchVideo,videoPath} from '../dist/next-video.mjs';
import {reports} from '../dist/news.mjs';
const ids=reports.map(r=>r.id);
const q=new NextVideo(ids);
const type={'Content-Type':'video/mp4'};
const original=globalThis.fetch;
const deck={last:'01',rest:['02','03']};
const pending=()=>{
  let resolve;
  const value=new Promise(r=>{resolve=r;});
  return {resolve,value};
};
try {
  let requested=[];
  globalThis.fetch=async (src,init)=>{
    requested.push([src,init]);
    const data=await readFile(new URL('../dist/'+src,import.meta.url));
    return new Response(data,{headers:type});
  };
  const first=q.take({});
  assert.equal(first.data,undefined);
  assert.equal(requested.length,0);
  let previous=first.round;
  const seen=new Set();
  for(let i=0;i<23;i++){
    const snapshot=structuredClone(previous);
    const starting=q.prepare(previous);
    assert.equal(requested.length,i+1);
    const [path,opts]=requested.at(-1);
    assert.equal(opts.priority,'low');
    assert.equal(opts.mode,'same-origin');
    await starting;
    assert.deepEqual(previous,snapshot);
    const {round,data}=q.take(previous);
    assert.equal(path,videoPath(round.last));
    assert.notEqual(round.last,previous.last);
    if(previous.rest.length)assert.equal(round.last,previous.rest[0]);
    else assert.equal(round.rest.length,22);
    seen.add(previous.last);
    assert.ok(data instanceof Blob);
    assert.deepEqual(Buffer.from(await data.arrayBuffer()),await readFile(new URL('../dist/'+path,import.meta.url)));
    previous=round;
  }
  assert.equal(seen.size,23);
  // All 23 local videos must be eligible, including whichever one was first.
  for(const id of ids){
    const from={last:id==='01'?'02':'01',rest:[id]};
    await q.prepare(from);
    const {round,data}=q.take(from);
    assert.equal(round.last,id);
    assert.ok(data.size>0);
  }
  for(const fail of [
    ()=>Promise.reject(new Error('offline')),
    ()=>new Response('login',{headers:{'Content-Type':'text/html'}}),
    ()=>new Response('bad',{status:404,headers:type}),
    ()=>new Response('part',{status:206,headers:type}),
    ()=>new Response(null,{headers:type}),
    ()=>({status:200,headers:new Headers(type),blob(){throw new Error('dropped');}})
  ]){
    globalThis.fetch=fail;
    await q.prepare(deck);
    const next=q.take(deck);
    assert.equal(next.round.last,'02');
    assert.equal(next.data,undefined);
  }
  // A complete file is fetched again when the cache only offers a partial one.
  {
    const asked=[];
    globalThis.fetch=async (src,init)=>{
      asked.push([src,init.cache]);
      return asked.length===1?new Response('part',{status:206,headers:type}):new Response('whole',{headers:type});
    };
    const whole=await fetchVideo('14');
    assert.equal(whole.status,200);assert.equal(await whole.text(),'whole');
    assert.deepEqual(asked,[[videoPath('14'),undefined],[videoPath('14'),'reload']]);
  }
  let signal;
  const delay=pending();
  globalThis.fetch=(src,init)=>{signal=init.signal;return delay.value;};
  const stale=q.prepare(deck);
  const early=q.take(deck);
  assert.equal(early.data,undefined);
  assert.equal(early.round.last,'02');
  assert.ok(signal.aborted);
  globalThis.fetch=()=>new Response('new',{headers:type});
  await q.prepare(early.round);
  delay.resolve(new Response('old',{headers:type}));
  await stale;
  const ready=q.take(early.round);
  assert.equal(ready.round.last,'03');
  assert.equal(await ready.data.text(),'new');
  await q.prepare(deck);
  const changed=q.take({last:'01',rest:['04']});
  assert.equal(changed.round.last,'04');
  assert.equal(changed.data,undefined);
  for(const fn of ['clear','stopDownload']){
    const body=pending();
    globalThis.fetch=(src,init)=>{
      signal=init.signal;
      return {status:200,headers:new Headers(type),blob:()=>body.value};
    };
    const run=q.prepare(deck);
    await Promise.resolve();
    q[fn]();
    assert.ok(signal.aborted);
    body.resolve(new Blob(['late'],{type:'video/mp4'}));
    await run;
    assert.equal(q.take(deck).data,undefined);
  }
  console.log('23 assets, deck rollover, missing/partial responses, interruption, late completion and tab changes passed');
}finally{globalThis.fetch=original;}
