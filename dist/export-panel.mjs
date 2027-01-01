import {t} from './locale.mjs?v=10';
import {renderVideo,recordVideo,sourceVideo,recorderType} from './export-video.mjs?v=10';

const el=id=>document.getElementById(id);
const panel=el('exportPanel'),message=el('exportStatus'),create=el('makeMovie'),cancel=el('cancelMovie');
const done=el('finishedMovie'),save=el('saveMovie'),share=el('shareMovie'),player=el('moviePreview'),meter=el('movieProgress');
let job=null,active=null,savedURL=null,file=null,alternate=false;

function idle(note=''){
  create.hidden=false;
  create.textContent=alternate?t('realtime'):t('make');
  meter.hidden=true;cancel.hidden=true;
  message.textContent=note||t('local');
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
  idle(t('cancelled'));
};
function offerFile(blob){
  const ext=blob.type.includes('mp4')?'mp4':'webm';
  const name=t('title')+'-'+new Date().toISOString().replace(/[-:.]/g,'').slice(0,15)+'.'+ext;
  savedURL=URL.createObjectURL(blob);
  player.src=savedURL;
  save.href=savedURL;save.download=name;
  save.textContent=t('save')+' ('+ext.toUpperCase()+')';
  if(typeof File==='function'&&navigator.share&&navigator.canShare){
    try{
      file=new File([blob],name,{type:blob.type});
      share.hidden=!navigator.canShare({files:[file]});
    }catch{file=null;share.hidden=true;}
  }
  done.hidden=false;
  message.textContent=t('done',(blob.size/1000000).toFixed(1));
}
share.onclick=async()=>{
  if(!file)return;
  const current=job;
  try{await navigator.share({files:[file]});}
  catch(e){
    if(job===current&&e.name!=='AbortError')message.textContent=t('shareError');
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
    message.textContent=t('working',n);
  };
  message.textContent=t('loading');
  try{
    if(!current.data)current.data=await sourceVideo(current,ctl.signal);
    if(active!==ctl)return;
    progress(0);
    const result=await (alternate?recordVideo:renderVideo)(current,ctl.signal,progress);
    if(active!==ctl)return;
    offerFile(result);current.data=null;
  }catch(e){
    if(active!==ctl)return;
    if(!current.data)idle(t('error'));
    else if(!alternate&&recorderType()&&HTMLCanvasElement.prototype.captureStream){
      alternate=true;
      idle(t('alternative'));
    }else if(e.name==='AbortError')idle(t('cancelled'));
    else idle(t('movieError'));
  }finally{
    if(active===ctl){active=null;meter.hidden=true;cancel.hidden=true;}
  }
};
window.addEventListener('pagehide',e=>{if(!e.persisted)clearExport();});
