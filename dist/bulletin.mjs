// Decode on the first gesture. A slow or missing chime never holds up speech.
const sample=fetch('assets/bulletin.m4a',{mode:'same-origin'}).then(r=>r.ok?r.arrayBuffer():null).catch(()=>null);
let context,buffer,latest,decoding,resuming;
export function armTone(){
  try{
    context??=new (window.AudioContext||window.webkitAudioContext)();
    resuming=context.resume().catch(()=>{});
    decoding??=sample.then(bytes=>bytes&&context.decodeAudioData(bytes)).then(b=>buffer=b).catch(()=>{});
  }catch{}
}
export async function waitTone(){
  if(!context||buffer&&context.state==='running')return;
  let timer;
  await Promise.race([Promise.all([decoding,resuming]),new Promise(resolve=>timer=setTimeout(resolve,1500))]);
  clearTimeout(timer);
}
export function stopTone(){
  latest?.stop();latest=null;
}
export function playTone(n){
  stopTone();
  if(context?.state!=='running'||!buffer)return;
  const src=context.createBufferSource(),gain=context.createGain();
  src.buffer=buffer;src.playbackRate.value=n===1?1.13:1;
  gain.gain.value=.7;
  src.connect(gain).connect(context.destination);src.start();
  latest=src;
}
// A short, quiet confirmation. It must not cover the newsreader's voice, so
// a miss is silent and a streak only raises the pitch.
export function playHit(streak){
  if(context?.state!=='running')return;
  const now=context.currentTime,base=880*2**(Math.min(Math.max(streak,1)-1,6)*2/12);
  for(const [i,ratio] of [1,1.5].entries()){
    const tone=context.createOscillator(),gain=context.createGain(),at=now+i*.06;
    tone.type='sine';tone.frequency.value=base*ratio;
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(.09,at+.008);
    gain.gain.exponentialRampToValueAtTime(.0008,at+.13);
    tone.connect(gain).connect(context.destination);
    tone.start(at);tone.stop(at+.14);
  }
}
