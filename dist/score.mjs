import {readings} from './words.mjs';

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
  for(const {text,time} of parts){
    for(const raw of text){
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
        sequence.push({c,time});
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
      out.push({c:sounds[j],time:part.time});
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
export function evaluate(sent,lines,locale='ja') {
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
