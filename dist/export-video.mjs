import {createPainter,WIDTH,HEIGHT,FPS} from './captions.mjs?v=9';
import {END} from './rounds.mjs';
import {videoPath} from './next-video.mjs';

export async function sourceVideo(job,signal){
  if(job.data)return job.data;
  const res=await fetch(videoPath(job.id),{mode:'same-origin',signal});
  if(res.status!==200)throw Error('Source unavailable');
  const data=await res.blob();
  if(!data.size)throw Error('Empty video');
  return data;
}

const canceled=()=>new DOMException('Canceled','AbortError');
const check=signal=>{if(signal.aborted)throw canceled();};
const bitrate=1850000;
const fileTypes=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/mp4;codecs=avc1,mp4a.40.2','video/mp4','video/webm;codecs=vp8,opus','video/webm'];
export function recorderType(){
  return fileTypes.find(t=>globalThis.MediaRecorder?.isTypeSupported?.(t));
}

// Work on decoded video samples, never the microphone or the player's screen.
// MP4 keeps the source AAC track. Conversion must not silently omit the audio.
export async function renderVideo(job,signal,progress){
  check(signal);
  const m=await import('./vendor/mediabunny-1.66.8.mjs');
  check(signal);
  const input=new m.Input({formats:[m.MP4],source:new m.BlobSource(job.data)});
  let conversion;
  const cancel=()=>{if(conversion?.state==='executing')conversion.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    const {paint}=createPainter(job.id,job.sent);
    const avc=await m.canEncodeVideo('avc',{width:WIDTH,height:HEIGHT,frameRate:FPS,bitrate});
    if(!avc&&recorderType()?.startsWith('video/mp4'))throw Error('Use MP4 recorder');
    const target=new m.BufferTarget();
    const output=new m.Output({format:avc?new m.Mp4OutputFormat():new m.WebMOutputFormat(),target});
    let frames=0;
    conversion=await m.Conversion.init({
      input,output,tracks:'primary',showWarnings:false,trim:{start:0,end:END},
      video:{codec:avc?'avc':'vp8',bitrate,processedWidth:WIDTH,processedHeight:HEIGHT,
        process:sample=>{
          check(signal);
          frames++;
          return paint(sample,sample.timestamp);
        }},
      audio:avc?{codec:'aac'}:{codec:'opus',bitrate:96000}
    });
    check(signal);
    if(!conversion.isValid||conversion.discardedTracks.length||conversion.utilizedTracks.length!==2)throw Error('Encoding unavailable');
    conversion.onProgress=fraction=>progress(Math.min(.99,fraction));
    await conversion.execute();
    check(signal);
    if(frames!==FPS*END || !target.buffer?.byteLength)throw Error('Incomplete video');
    const file=new Blob([target.buffer],{type:avc?'video/mp4':'video/webm'});
    const saved=new m.Input({formats:[avc?m.MP4:m.WEBM],source:new m.BlobSource(file)});
    try{
      const [audio,video]=await Promise.all([saved.getPrimaryAudioTrack(),saved.getPrimaryVideoTrack()]);
      if(!audio||!video)throw Error('Missing track');
      const times=await Promise.all([audio.computeDuration(),video.computeDuration()]);
      if(times.some(v=>!Number.isFinite(v)||Math.abs(v-END)>.09))throw Error('Incomplete tracks');
    }finally{saved.dispose();}
    return file;
  }finally{
    signal.removeEventListener('abort',cancel);
    input.dispose();
  }
}

// A separate tap gives older browsers permission to start audio. Only the
// original news audio is routed into the recording, never to the speakers.
export async function recordVideo(job,signal,progress){
  check(signal);
  const type=recorderType();
  if(!type)throw Error('Recording unavailable');
  const {canvas,paint}=createPainter(job.id,job.sent);
  const video=document.createElement('video');
  video.playsInline=true;video.preload='auto';
  const ctx=new (window.AudioContext||window.webkitAudioContext)();
  let url,clock,stream,rec,timeout,drain;
  const hide=()=>{if(document.hidden)stop();};
  let stop=()=>{};
  try{
    url=URL.createObjectURL(job.data);
    video.src=url;
    const audio=ctx.createMediaStreamDestination();
    ctx.createMediaElementSource(video).connect(audio);
    stream=canvas.captureStream(FPS);
    stream.addTrack(audio.stream.getAudioTracks()[0]);
    const chunks=[];
    rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:bitrate,audioBitsPerSecond:112000});
    rec.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
    const started=ctx.resume();
    const played=video.play();
    await new Promise((resolve,reject)=>{
      stop=()=>reject(canceled());
      signal.addEventListener('abort',stop,{once:true});
      timeout=setTimeout(()=>reject(Error('Cannot start recorder')),12000);
      Promise.all([started,played]).then(resolve,reject);
    });
    signal.removeEventListener('abort',stop);
    clearTimeout(timeout);
    check(signal);
    if(ctx.state!=='running'||document.hidden)throw Error('Audio not ready');
    await new Promise((resolve,reject)=>{
      stop=()=>reject(canceled());
      signal.addEventListener('abort',stop,{once:true});
      document.addEventListener('visibilitychange',hide);
      rec.onerror=()=>reject(Error('Recorder failed'));
      rec.onstop=()=>video.ended?resolve():reject(Error('Interrupted'));
      video.onerror=()=>reject(Error('Source failed'));
      const capture=stream.getVideoTracks()[0];
      video.onended=()=>{
        clearInterval(clock);
        paint(video,END);
        capture.requestFrame?.();
        // Let the final canvas sample reach the recorder before closing it.
        drain=setTimeout(()=>{if(rec.state==='recording')rec.stop();},80);
      };
      const tick=()=>{
        if(video.ended)return;
        paint(video,video.currentTime);
        progress(Math.min(.99,video.currentTime/END));
        capture.requestFrame?.();
      };
      timeout=setTimeout(()=>reject(Error('Recording timed out')),45000);
      rec.start();
      // Preview paints can be throttled independently of the video clock.
      clock=setInterval(tick,1000/FPS);
      tick();
    });
    check(signal);
    if(!chunks.length)throw Error('Recording empty');
    const blob=new Blob(chunks,{type:type.split(';')[0]});
    const m=await import('./vendor/mediabunny-1.66.8.mjs');
    const output=new m.Input({formats:[m.MP4,m.WEBM],source:new m.BlobSource(blob)});
    try{
      const audio=await output.getPrimaryAudioTrack(),video=await output.getPrimaryVideoTrack();
      if(!audio||!video)throw Error('Missing recorded track');
      const times=await Promise.all([audio.computeDuration(),video.computeDuration()]);
      if(times.some(t=>!Number.isFinite(t)||Math.abs(t-END)>.35))throw Error('Recording interrupted');
    }finally{output.dispose();}
    return blob;
  }finally{
    signal.removeEventListener('abort',stop);
    document.removeEventListener('visibilitychange',hide);
    clearTimeout(timeout);clearTimeout(drain);clearInterval(clock);
    if(rec?.state==='recording')rec.stop();
    video.pause();video.removeAttribute('src');video.load();
    stream?.getTracks().forEach(t=>t.stop());
    ctx.close().catch(()=>{});
    if(url)URL.revokeObjectURL(url);
  }
}
