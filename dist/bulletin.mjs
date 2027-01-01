// Start only from a player gesture. A late decode must not play over speech.
const sample=fetch('assets/bulletin.m4a',{mode:'same-origin'}).then(r=>r.ok?r.arrayBuffer():null).catch(()=>null);
let context,buffer,latest,decoding=false;
export function armTone(){
  try{
    context??=new (window.AudioContext||window.webkitAudioContext)();
    context.resume().catch(()=>{});
    if(!decoding){
      decoding=true;
      sample.then(bytes=>bytes&&context.decodeAudioData(bytes)).then(b=>buffer=b).catch(()=>{});
    }
  }catch{}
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
