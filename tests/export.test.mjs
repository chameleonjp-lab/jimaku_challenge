import assert from 'node:assert/strict';
import {captionTrack,fitText} from '../dist/captions.mjs';
import {reports} from '../dist/news.mjs';
import {cuts} from '../dist/cuts.mjs';
import {readFile} from 'node:fs/promises';
import * as m from '../dist/vendor/mediabunny-1.66.8.mjs';
assert.deepEqual(captionTrack([]),[]);
const samples=[-1,0,.001,.04,.041,1,5.08,29.999,30,31,32.651,32.999,33,NaN].map((time,i)=>({text:'字'+i,time}));
const entries=captionTrack(samples);
assert.deepEqual(entries.map(c=>c.frame),[0,1,2,25,127,750,775,817,824]);
assert.equal(entries.at(-1).text,'字11');
assert.equal(entries[1].text,'字2 字3');
const sent=[{text:'<b>あ</b>　\n🐈',time:3.141}];
assert.equal(captionTrack(sent)[0].text,'<b>あ</b> 🐈');
const ctx={measureText(){return {width:Number(this.font.match(/[0-9]+/)[0])}}};
for(const n of [1,20,45,98,185,300,1200]){
  const text='猫'.repeat(n);
  const {height,rows}=fitText(ctx,text);
  assert.ok(height*rows.length<=280);
  assert.equal(rows.join(''),text);
}
assert.equal(reports.length,23);
for(const {id,lines} of reports){
  assert.equal(cuts[id].length,2);
  assert.ok(!lines.some(line=>'text' in line));
  const src=await readFile(new URL('../dist/assets/news-'+id+'.mp4',import.meta.url));
  const input=new m.Input({formats:[m.MP4],source:new m.BufferSource(src)});
  const video=await input.getPrimaryVideoTrack(),audio=await input.getPrimaryAudioTrack();
  assert.equal(await video.getCodec(),'avc');
  assert.equal(await audio.getCodec(),'aac');
  assert.equal(await video.computeDuration(),33);
  assert.equal(await video.getDisplayWidth(),640);
  assert.equal(await video.getDisplayHeight(),360);
  assert.ok(Math.abs(await audio.computeDuration()-33)<.05);
  let count=0;
  for await (const packet of new m.EncodedPacketSink(video).packets())count++;
  assert.equal(count,825);
  input.dispose();
}
console.log('23 inputs: 18,975 video packets, audio, geometry, long and last-frame captions passed');
