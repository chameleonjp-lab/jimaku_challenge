import {renderVideo,recordVideo,sourceVideo,recorderType} from './export-video.mjs';

const el=id=>document.getElementById(id);
const panel=el('exportPanel'),message=el('exportStatus'),create=el('makeMovie'),cancel=el('cancelMovie');
const done=el('finishedMovie'),save=el('saveMovie'),share=el('shareMovie'),player=el('moviePreview'),meter=el('movieProgress');
let job=null,active=null,savedURL=null,file=null,alternate=false;

function idle(note=''){
  create.hidden=false;
  create.textContent=alternate?'動画を実時間で作成':'字幕付き動画を作成';
  meter.hidden=true;cancel.hidden=true;
  message.textContent=note||'送出した字幕とニュースの音声を、端末内で動画にします。';
}
export function clearExport(){
  active?.abort();active=null;job=null;file=null;alternate=false;
  panel.hidden=true;done.hidden=true;share.hidden=true;
  player.pause();player.removeAttribute('src');player.load();
  save.removeAttribute('href');
  if(savedURL){URL.revokeObjectURL(savedURL);savedURL=null;}
}
export function offerExport(id,sent,data){
  clearExport();
  if(!sent.length)return;
  job={id,sent:sent.map(({text,time})=>({text,time})),data};
  panel.hidden=false;
  idle();
}
cancel.onclick=()=>{
  active?.abort();active=null;
  idle('作成を中止しました。もう一度作成できます。');
};
function offerFile(blob){
  const ext=blob.type.includes('mp4')?'mp4':'webm';
  const name='生字幕-'+new Date().toISOString().replace(/[-:.]/g,'').slice(0,15)+'.'+ext;
  savedURL=URL.createObjectURL(blob);
  player.src=savedURL;
  save.href=savedURL;save.download=name;
  save.textContent='動画をダウンロード（'+ext.toUpperCase()+'）';
  if(typeof File==='function'&&navigator.share&&navigator.canShare){
    try{
      file=new File([blob],name,{type:blob.type});
      share.hidden=!navigator.canShare({files:[file]});
    }catch{file=null;share.hidden=true;}
  }
  done.hidden=false;
  message.textContent='動画ができました。'+(blob.size/1000000).toFixed(1)+' MB ・ 次のニュースに進む前に保存してください。';
}
share.onclick=async()=>{
  if(!file)return;
  const current=job;
  try{await navigator.share({files:[file]});}
  catch(e){
    if(job===current&&e.name!=='AbortError')message.textContent='共有できませんでした。「動画をダウンロード」から保存してください。';
  }
};
create.onclick=async()=>{
  if(active||!job||savedURL)return;
  const current=job;
  const ctl=new AbortController();
  active=ctl;
  create.hidden=true;cancel.hidden=false;meter.hidden=false;meter.value=0;
  const progress=f=>{
    if(active!==ctl)return;
    const n=Math.floor(Math.min(1,Math.max(0,f))*100);
    if(meter.value===n&&n!==0)return;
    meter.value=n;
    message.textContent='動画を作成中　'+n+'％　画面を開いたままお待ちください。';
  };
  message.textContent='動画を準備しています…';
  try{
    if(!current.data)current.data=await sourceVideo(current,ctl.signal);
    if(active!==ctl)return;
    progress(0);
    const result=await (alternate?recordVideo:renderVideo)(current,ctl.signal,progress);
    if(active!==ctl)return;
    offerFile(result);current.data=null;
  }catch(e){
    if(active!==ctl)return;
    if(!current.data)idle('動画の読み込みに失敗しました。通信状態を確認してお試しください。');
    else if(!alternate&&recorderType()&&HTMLCanvasElement.prototype.captureStream){
      alternate=true;
      idle('この端末では別の方法で作成できます。約33秒かかります。');
    }else if(e.name==='AbortError')idle('作成を中断しました。画面を開いたままお試しください。');
    else idle('動画を作成できませんでした。ほかのアプリを閉じて、もう一度お試しください。');
  }finally{
    if(active===ctl){active=null;meter.hidden=true;cancel.hidden=true;}
  }
};
window.addEventListener('pagehide',e=>{if(!e.persisted)clearExport();});
