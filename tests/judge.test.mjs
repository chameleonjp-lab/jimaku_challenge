import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {reports} from '../dist/news.mjs';
import {languages} from '../dist/locale.mjs';
import {evaluate,judge,normalize,letters} from '../dist/score.mjs';
const json=async path=>JSON.parse(await readFile(new URL('../dist/'+path,import.meta.url)));
const kana=codes=>codes.map(c=>String.fromCharCode(0x30a0+c)).join('');
const join=runs=>runs.map(r=>r.text).join('');
const ja=await json('stories/ja.json');
assert.equal(ja.length,23);
// The visible Japanese script must read exactly like the recorded voice.
for(const [i,{id,lines}] of reports.entries()){
  assert.equal(ja[i].length,6);
  lines.forEach((line,j)=>assert.equal(normalize(ja[i][j]).join(''),kana(line.codes),id+' '+ja[i][j]));
}
// Ordinary spellings that a Japanese keyboard offers.
for(const [a,b] of [['検閲を強化しました','ケンエツヲキョウカシマシタ'],['帽子を置いた時のことです','ボウシヲオイタトキノコトデス'],
  ['プリンのような物が','プリンノヨウナモノガ'],['宛てた物でした','アテタモノデシタ'],['使う予定の物でした','ツカウヨテイノモノデシタ'],
  ['本物の月','ホンモノノツキ'],['飲み物を買った','ノミモノヲカッタ'],['意見はまとまりませんでした','イケンハマトマリマセンデシタ']])
  assert.equal(normalize(a).join(''),b);
let words=0;
for(const locale of Object.keys(languages)){
  const stories=locale==='ja'?ja:await json('stories/'+locale+'.json');
  for(const [i,texts] of stories.entries()){
    const lines=locale==='ja'?reports[i].lines:texts.map((text,j)=>({text,start:j*5,end:j*5+4}));
    const sent=texts.map((text,j)=>({text,time:lines[j].end+.2}));
    const full=judge(sent,lines,texts,locale);
    const tag=locale+' '+(i+1);
    assert.equal(evaluate(sent,lines,locale).accuracy,100,tag);
    assert.ok(full.words.length>=12&&full.words.every(w=>w.hit),tag);
    full.rows.forEach((row,j)=>{assert.equal(join(row),texts[j]);assert.ok(row.every(r=>r.hit||!letters(r.text,locale).length),tag+JSON.stringify(row));});
    full.captions.forEach((row,j)=>assert.equal(join(row),texts[j]));
    words+=full.words.length;
    // One caught sentence. Everything else stays marked as missed.
    const one=judge([sent[2]],lines,texts,locale);
    assert.ok(one.rows[2].every(r=>r.hit||!letters(r.text,locale).length),tag);
    assert.ok(one.words.some(w=>!w.hit),tag);
    // Nothing that has not been read out may be confirmed early.
    const early=judge([sent[4]],lines,texts,locale,lines[1].end);
    assert.ok(early.words.filter(w=>!/^[01]:/.test(w.key)).every(w=>!w.hit),tag);
    const none=judge([],lines,texts,locale);
    assert.equal(evaluate([],lines,locale).score,0);assert.ok(none.words.every(w=>!w.hit));
  }
}
// A tie with a stray letter must not cut off the end of a phrase.
{
  const de=await json('stories/de.json'),timing=de[13].map((text,j)=>({text,start:j*5,end:j*5+4}));
  const mixed=judge([de[13][1],'zzzxq',de[13][4]].map((text,j)=>({text,time:9+j})),timing,de[13],'de');
  for(const row of [mixed.rows[1],mixed.rows[4],mixed.captions[0],mixed.captions[2]])assert.ok(row.every(r=>r.hit||!r.text.trim()));
  assert.ok(mixed.captions[1].every(r=>!r.hit));
}
// Text sent at time-up earns content points and no speed points.
const {lines}=reports[13];
const at=auto=>evaluate([{text:ja[13][1],time:7,auto}],lines);
assert.equal(at(true).values[1],0);assert.ok(at(false).values[1]>0);
assert.equal(at(true).values[0],at(false).values[0]);
// Misspelled and markup-like input stays plain text.
const odd=judge([{text:'<b>子猫</b>がｶﾞ🐈',time:9}],lines,ja[13]);
assert.equal(join(odd.captions[0]),'<b>子猫</b>がｶﾞ🐈');
assert.ok(odd.captions[0].some(r=>r.hit&&r.text.includes('子猫')));
console.log('PASS judge: 15 languages, 345 stories,',words,'words');
