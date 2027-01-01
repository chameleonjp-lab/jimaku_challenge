// AAC clips are indexed by story. Load only the selected language.
export function parsePack(bytes,lang){
  const length=new DataView(bytes).getUint32(0,true);
  if(!length||length>32768)throw Error('Bad header');
  const header=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,length)));
  if(header.lang!==lang||header.rows.length!==23)throw Error('Wrong edition');
  let offset=4+length;
  const tracks=header.rows.map(([size,intervals])=>{
    let previous=0;
    if(!Number.isSafeInteger(size)||size<=0||intervals.length!==6)throw Error('Bad track');
    for(const [start,end] of intervals){
      if(!(Number.isFinite(start)&&Number.isFinite(end)&&start>=previous&&end>start&&end<=30))throw Error('Bad cue');
      previous=end;
    }
    const clip=new Uint8Array(bytes,offset,size);offset+=size;
    return {clip,intervals};
  });
  if(offset!==bytes.byteLength)throw Error('Bad length');
  return tracks;
}
export async function loadPack(lang,signal){
  const r=await fetch('audio/'+lang+'.bin',{signal,mode:'same-origin'});
  if(!r.ok)throw Error('Audio unavailable');
  return parsePack(await r.arrayBuffer(),lang);
}
export async function dub(data,clip,signal){
  const m=await import('./vendor/mediabunny-1.66.8.mjs');
  const check=()=>{if(signal?.aborted)throw new DOMException('Canceled','AbortError');};
  check();
  const original=new m.Input({formats:[m.MP4],source:new m.BlobSource(data)});
  const voice=new m.Input({formats:[m.MP4],source:new m.BufferSource(clip)});
  const target=new m.BufferTarget();
  const out=new m.Output({format:new m.Mp4OutputFormat({fastStart:'in-memory'}),target});
  const picture=new m.EncodedVideoPacketSource('avc'),sound=new m.EncodedAudioPacketSource('aac');
  try{
    const [v,a]=await Promise.all([original.getPrimaryVideoTrack(),voice.getPrimaryAudioTrack()]);
    if(!v||!a||await v.getCodec()!=='avc'||await a.getCodec()!=='aac'||
       Math.abs(await a.computeDuration()-33)>.09)throw Error('Bad news track');
    out.addVideoTrack(picture,{frameRate:25});out.addAudioTrack(sound);
    await out.start();
    async function copy(track,sink){
      const decoderConfig=await track.getDecoderConfig();
      let count=0;
      for await(const packet of new m.EncodedPacketSink(track).packets()){
        check();
        if(packet.timestamp<0)continue;
        await sink.add(packet,count++?undefined:{decoderConfig});
      }
      sink.close();
      return count;
    }
    const [count,total]=await Promise.all([copy(v,picture),copy(a,sound)]);
    if(count!==825||total<700)throw Error('Truncated track');
    await out.finalize();check();
    return new Blob([target.buffer],{type:'video/mp4'});
  }finally{original.dispose();voice.dispose();}
}
