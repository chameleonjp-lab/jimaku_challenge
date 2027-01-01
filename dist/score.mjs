import {readings} from './words.mjs?v=10';

// Compare on the same kana timeline even if a word crosses several sends.
const fold = s=>s.normalize('NFKC').toUpperCase().replace(/[ぁ-ゖ]/g,c=>String.fromCodePoint(c.codePointAt(0)+96));
const keys = new Map();
for (const [word,reading] of Object.entries(readings)) {
  const key=fold(word);
  if (!keys.has(key[0])) keys.set(key[0],[]);
  keys.get(key[0]).push([key,reading]);
}
for(const list of keys.values())list.sort((a,b)=>b[0].length-a[0].length);

function units(parts) {
  const sequence=[];
  for(const [part,{text,time}] of parts.entries()){
    let at=0;
    for(const raw of text){
      const from=at;
      at+=raw.length;
      // IMEs may commit a half-width or combining dakuten in a separate input.
      const previous=sequence.at(-1);
      if(previous && /[\u3099\u309a\uff9e\uff9f]/u.test(raw)){
        const combined=fold(previous.c+raw);
        if(combined.length===1){
          previous.c=combined;
          previous.time=time;
          continue;
        }
      }
      for(const c of fold(raw)){
        if(/[\s\p{P}\u200b\u2060\ufe0f]/u.test(c)&&!['%','.','-','+'].includes(c))continue;
        sequence.push({c,time,part,at:from});
      }
    }
  }
  const src=sequence.filter((v,i,a)=>v.c==='.'? /\d/.test(a[i-1]?.c)&&/\d/.test(a[i+1]?.c):
        v.c==='-' ? /\d/.test(a[i+1]?.c):true);
  const s=src.map(x=>x.c).join('');
  const out=[];
  let offset=0;
  for(let i=0;i<src.length;){
    const c=src[i].c;
    const pair=keys.get(c)?.find(([key])=>s.startsWith(key,offset));
    const [word,sound]=pair||[c,c];
    const count=pair?Array.from(word).length:1;
    const span=src.slice(i,i+count);
    const sounds=Array.from(sound);
    for(let j=0;j<sounds.length;j++){
      const part=span[Math.floor(j*count/sounds.length)];
      out.push({c:sounds[j],time:part.time,part:part.part,at:part.at});
    }
    i+=count;offset+=word.length;
  }
  return out;
}
export function normalize(text){return units([{text}]).map(v=>v.c);}
// Keep language-specific letters and tone marks significant.
export function letters(text,locale){
  return Array.from(text.normalize('NFKC').toLocaleLowerCase(locale).normalize('NFC')
    .replace(/[\p{P}\p{Z}\p{C}\s]/gu,''));
}
const lateless=({text,time,auto})=>({text,time:auto?Infinity:time});
// Text sent automatically at time-up counts as content, never as a quick send.
export function evaluate(sent,lines,locale='ja') {
  sent=sent.map(lateless);
  if(locale!=='ja'){
    const ref=lines.flatMap(({text,start,end})=>{
      const chars=letters(text,locale);
      return chars.map((c,i)=>({c,time:start+(end-start)*(i+.5)/chars.length}));
    });
    return compare(ref,sent.flatMap(({text,time})=>letters(text,locale).map(c=>({c,time}))).slice(0,4200));
  }
  const ref=lines.flatMap(({codes,start,end})=>codes.map((code,i)=>({
    c:String.fromCharCode(0x30a0+code),time:start+(end-start)*(i+.5)/codes.length
  })));
  const typed=units(sent).slice(0,4200);
  return compare(ref,typed);
}
function compare(ref,typed){
  const n=ref.length,m=typed.length;
  const d=Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=1;i<=n;i++)d[i][0]=i;
  for(let j=1;j<=m;j++)d[0][j]=j;
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++)
    d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+Number(ref[i-1].c!==typed[j-1].c));
  let i=n,j=m,match=0,speed=0;

  while(i||j){
    if(i&&j&&ref[i-1].c===typed[j-1].c&&d[i][j]===d[i-1][j-1]){
      const lag=typed[j-1].time-ref[i-1].time;
      speed+=typed[j-1].time<=0||lag< -1?0:Math.max(0,1-Math.max(0,lag-2)/10);
      match++;i--;j--;
    }else if(i&&j&&d[i][j]===d[i-1][j-1]+1){
      --j;--i;
    }else if(j&&d[i][j]===d[i][j-1]+1)--j;
    else --i;
  }
  const ratio=(a,b)=>b?a/b:0;
  const accuracy=ratio(match,Math.max(n,m));
  const values=[50*accuracy,25*ratio(speed,n),20*ratio(match,n),5*ratio(match,m)].map(Math.round);
  // A single incorrect amount or reading must never round up to a perfect result.
  if(d[n][m]) values[0]=Math.min(values[0],49);
  return {score:values.reduce((a,b)=>a+b,0),accuracy:accuracy===1?100:Math.min(99,Math.round(accuracy*100)),values,match,n,m};
}

// Map each scored unit back to the characters a player can see.
const split=(text,lang,granularity)=>typeof Intl.Segmenter==='function'
  ?Array.from(new Intl.Segmenter(lang,{granularity}).segment(text))
  :granularity==='word'
    ?Array.from(text.matchAll(/[^\s\p{P}]+/gu),m=>({segment:m[0],index:m.index,isWordLike:true}))
    :Array.from(text.matchAll(/./gsu),m=>({segment:m[0],index:m.index}));
function visibleUnits(texts,locale){
  if(locale==='ja')return units(texts.map(text=>({text})));
  return texts.flatMap((text,part)=>split(text,locale,'grapheme').flatMap(({segment,index})=>
    letters(segment,locale).map(c=>({c,part,at:index}))));
}
// Scoring only needs the smallest number of edits. To show a player which
// words they caught, prefer one unbroken match over scattered characters.
// Short leftovers, such as a lone particle in a missed sentence, still score
// but are not presented as something they caught.
function align(ref,typed,min){
  const n=ref.length,m=typed.length,w=m+1;
  const best=new Uint16Array((n+1)*w),tail=new Uint16Array((n+1)*w);
  for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){
    const at=i*w+j,up=at-w-1;
    if(ref[i-1].c===typed[j-1].c)tail[at]=1+Math.max(best[up],tail[up]&&tail[up]+1);
    best[at]=Math.max(best[at-w],best[at-1],tail[at]);
  }
  const pairs=[];
  for(let i=n,j=m;i&&j;){
    const at=i*w+j;
    if(best[at]===best[at-1]){j--;continue;}
    if(best[at]===best[at-w]){i--;continue;}
    const run=[];
    for(;;){
      const here=i*w+j,up=here-w-1;
      run.push([--i,--j]);
      if(!tail[up]||tail[here]!==tail[up]+2)break;
    }
    if(run.length>=min)pairs.push(...run);
  }
  // Equal choices can leave the edge of a phrase out. Complete each phrase.
  const a=new Set(pairs.map(p=>p[0])),b=new Set(pairs.map(p=>p[1]));
  for(const [i,j] of [...pairs])for(const step of [1,-1]){
    for(let x=i+step,y=j+step;ref[x]&&typed[y]&&ref[x].c===typed[y].c&&!a.has(x)&&!b.has(y);x+=step,y+=step){
      a.add(x);b.add(y);pairs.push([x,y]);
    }
  }
  return pairs;
}
// Split text into runs for display. Characters without a sound of their own,
// such as punctuation, follow the character before them.
function runs(text,found,hit,locale){
  const out=[];
  let state=false;
  for(const {segment,index} of split(text,locale,'grapheme')){
    const own=found.filter(v=>v.at>=index&&v.at<index+segment.length);
    if(own.length)state=own.every(v=>hit.has(v.i));
    else if(/^\s/u.test(segment))state=false;
    if(out.at(-1)?.hit===state)out.at(-1).text+=segment;
    else out.push({text:segment,hit:state});
  }
  return out;
}
// The script is what was said; sent is what the player typed. Both come back
// with the parts that agree, plus every whole word that was caught. `until`
// limits the script to what has been read out so far.
export function judge(sent,lines,script,locale='ja',until=Infinity){
  const source=visibleUnits(script,locale).map((v,i)=>({...v,i}));
  const mine=visibleUnits(sent.map(s=>s.text),locale).slice(0,4200).map((v,i)=>({...v,i}));
  const parts=script.map((_,part)=>source.filter(v=>v.part===part));
  const aired=source.filter(v=>{
    const {start,end}=lines[v.part],own=parts[v.part];
    return start+(end-start)*(v.i-own[0].i+.5)/own.length<=until;
  });
  const pairs=align(aired,mine,/^(ja|zh|ko|th)/.test(locale)?2:3);
  const heard=new Set(pairs.map(p=>p[0])),typed=new Set(pairs.map(p=>p[1]));
  const words=[];
  const rows=script.map((text,part)=>{
    for(const {segment,index,isWordLike} of split(text,locale,'word')){
      const own=parts[part].filter(v=>v.at>=index&&v.at<index+segment.length);
      if(isWordLike&&own.length>1)words.push({key:part+':'+index,text:segment,hit:own.every(v=>heard.has(v.i))});
    }
    return runs(text,parts[part],heard,locale);
  });
  return {rows,words,captions:sent.map(({text},part)=>runs(text,mine.filter(v=>v.part===part),typed,locale))};
}
