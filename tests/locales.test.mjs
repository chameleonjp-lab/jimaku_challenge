import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parsePack,dub} from '../dist/broadcast.mjs';
import {canonical,languages} from '../dist/locale.mjs';
import {evaluate,letters} from '../dist/score.mjs';
import {fitText} from '../dist/captions.mjs';
import * as m from '../dist/vendor/mediabunny-1.66.8.mjs';
const read=path=>readFile(new URL('../dist/'+path,import.meta.url));
const json=async path=>JSON.parse(await read(path));
assert.equal(canonical('zh-Hant'),'zh-TW');assert.equal(canonical('pt'),'pt-BR');
assert.equal(canonical('../../index'),null);assert.equal(canonical('__proto__'),null);
assert.equal(Object.keys(languages).length,15);
const base=await json('ui/en.json');
const movie=await read('assets/news-01.mp4');
let count=0;
for(const lang of Object.keys(languages)){
  const ui=await json('ui/'+lang+'.json');
  assert.deepEqual(Object.keys(ui).sort(),Object.keys(base).sort());
  for(const k of Object.keys(base)){
    if(Array.isArray(base[k]))assert.equal(ui[k].length,base[k].length);
    else assert.ok(ui[k].length&&ui[k].includes('{n}')===base[k].includes('{n}'),lang+' '+k);
  }
  if(lang==='ja')continue;
  const stories=await json('stories/'+lang+'.json');
  assert.equal(stories.length,23);
  assert.equal(new Set(stories.map(s=>s.join(''))).size,23);
  const data=await read('audio/'+lang+'.bin');
  const bytes=data.buffer.slice(data.byteOffset,data.byteOffset+data.length);
  const tracks=parsePack(bytes,lang);
  assert.throws(()=>parsePack(bytes,'invalid'));
  assert.throws(()=>parsePack(bytes.slice(0,-1),lang));
  for(const [i,texts] of stories.entries()){
    const {clip,intervals}=tracks[i];
    assert.equal(texts.length,6);
    assert.equal(texts[0],stories[0][0]);assert.equal(texts[5],stories[0][5]);
    const lines=texts.map((text,j)=>({text,start:intervals[j][0],end:intervals[j][1]}));
    const perfect=lines.flatMap(({text,start,end})=>{
      const parts=letters(text,lang);
      return parts.map((text,n)=>({text,time:start+(end-start)*(n+.5)/parts.length+.1}));
    });
    assert.equal(evaluate(perfect,lines,lang).score,100,lang+' '+i);
    assert.equal(evaluate([],lines,lang).score,0);
    assert.ok(evaluate(perfect.slice(1),lines,lang).score<100);
    assert.equal(evaluate(lines.map(l=>({text:l.text.normalize('NFD'),time:l.end})),lines,lang).accuracy,100);
    const source=new m.Input({formats:[m.MP4],source:new m.BufferSource(clip)});
    const a=await source.getPrimaryAudioTrack();
    assert.equal(await a.getCodec(),'aac');assert.ok(Math.abs(await a.computeDuration()-33)<.08);
    source.dispose();
    if(!i||process.env.ALL){
      const video=process.env.ALL?await read('assets/news-'+String(i+1).padStart(2,'0')+'.mp4'):movie;
      const out=await dub(new Blob([video]),clip);
      const result=new m.Input({formats:[m.MP4],source:new m.BlobSource(out)});
      const streams=await result.getTracks();
      assert.equal(streams.length,2);
      for(const track of streams)assert.ok(Math.abs(await track.computeDuration()-33)<.05);
      result.dispose();
    }
    count++;
  }
  console.log('PASS',lang,'23 stories');
}
assert.equal(count,322);
const ctx={measureText:s=>({width:s.length*24})};
const sample='ก้'.repeat(90);
const {rows}=fitText(ctx,sample);
assert.equal(rows.join(''),sample);
assert.ok(rows.every(line=>!line.startsWith('้')));
console.log('UI, remux, timing, full/empty/partial input and Unicode checks passed');
