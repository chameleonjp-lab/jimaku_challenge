import {maySend,phase,HOLD,END as duration} from './rounds.mjs';
import {NextVideo,videoPath} from './next-video.mjs';
import {reports} from './news.mjs';
import {evaluate} from './score.mjs';
import {cuts} from './cuts.mjs';
import {clearExport,offerExport} from './export-panel.mjs';
const $=id=>document.getElementById(id), home=$('home'),game=$('game'),results=$('results'),video=$('news'),draft=$('draft'),send=$('send');

let state='home',sent=[],composing=false,activeId=0,raf=0,watchdog=0,lastMediaTime=0,lastMediaChange=0,holdAlarm=0;
const deckKey='namajimaku.shuffle.v1';
const ids=reports.map(r=>r.id);
const nextVideo=new NextVideo(ids);
let report=null,deck={},pending=null,sampleId=0,objectUrl=null,roundData=null;
function pick(){
  try{
    const stored=localStorage.getItem(deckKey);
    if(stored)deck=JSON.parse(stored);
  }catch{}
  const {round,data}=nextVideo.take(deck);
  pending=round;
  report=reports.find(r=>r.id===pending.last);
  roundData=data;
  if(data){
    try{objectUrl=URL.createObjectURL(data);}catch{}
  }
}
function commitDraw(){
  deck=pending;
  try{localStorage.setItem(deckKey,JSON.stringify(deck));}catch{}
}
function screen(next){
  state=next;home.hidden=next!=='home';results.hidden=next!=='results';
  game.hidden=!home.hidden||!results.hidden;
  document.body.classList.toggle('playing',!game.hidden);
  fitViewport();
}
function reset(){
  sent=[];composing=false;draft.value='';draft.disabled=true;send.disabled=true;
  const p=document.createElement('li');p.className='empty';p.textContent='送出した字幕がここに表示されます。';$('sentLog').replaceChildren(p);
  $('captionOutput').textContent='字幕待機中';$('sentCount').textContent='0件';$('charCount').textContent='0文字';
  $('timer').textContent='00:33';$('progress').style.transform='scaleX(0)';
  $('countdown').hidden=false;$('resume').hidden=true;
  $('status').lastChild.textContent=' 放送準備';$('editorHint').textContent='放送開始までお待ちください';
  $('onAir').textContent='待機中';game.classList.remove('grace','sent');
  $('confirmation').textContent='送出した字幕だけを採点します';
  $('onAir').classList.remove('footage');
}
function releaseMedia(){
  video.removeAttribute('src');
  video.load();
  if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
}
function cleanup(){
  activeId++;cancelAnimationFrame(raf);clearTimeout(holdAlarm);clearTimeout(watchdog);
  video.pause();releaseMedia();draft.blur();draft.disabled=true;send.disabled=true;
}
function abort(message=''){
  screen('home');cleanup();$('start').disabled=false;$('homeError').textContent=message;
  roundData=null;clearExport();nextVideo.clear();window.scrollTo(0,0);
}
function time(){return Math.min(duration,Math.max(0,video.currentTime));}
function paintTime(t){
  const insert=cuts[report.id].some(([start,end])=>t>=start&&t<end);
  const badge=$('onAir');
  const label=insert?'イメージ映像':t>=HOLD?'字幕受付中':'LIVE';
  if(badge.textContent!==label){
    badge.textContent=label;
    badge.classList.toggle('footage',insert);
  }
  if(phase(t)==='hold'&&!game.classList.contains('grace')){
    game.classList.add('grace');
    $('status').lastChild.textContent=' 最終送出';
    $('editorHint').textContent='残り時間内に「送出」を押す';
  }
  const display='00:'+String(Math.ceil(duration-t)).padStart(2,'0');
  if($('timer').textContent!==display)$('timer').textContent=display;
}
// Heavy rendering can delay a frame. Recheck the media position at the
// transition itself. A stall must never shorten the playable 33 seconds.
function armHold(id){
  if(id!==activeId||state!=='live')return;
  const t=time();
  if(t>=HOLD){paintTime(t);return;}
  holdAlarm=setTimeout(()=>armHold(id),Math.max(8,(HOLD-t)*1000));
}
function update(id){
  if(id!==activeId||state!=='live')return;
  const t=time();
  if(t!==lastMediaTime){lastMediaTime=t;lastMediaChange=performance.now();}
  else if(performance.now()-lastMediaChange>6000){abort('動画が途中で止まりました。最初からお試しください。');return;}
  paintTime(t);
  $('progress').style.transform='scaleX('+(t/duration)+')';
  if(t>=duration||video.ended){finish();return;}
  raf=requestAnimationFrame(()=>update(id));
}
function loadingTimeout(id){
  clearTimeout(watchdog);
  watchdog=setTimeout(()=>{if(id===activeId&&!retryDirect())abort('読み込みに時間がかかっています。もう一度お試しください。');},15000);
}
async function goLive(id){
  if(id!==activeId)return;
  state='starting';$('resume').hidden=true;loadingTimeout(id);
  try{
    await video.play();if(id!==activeId)return;
    clearTimeout(watchdog);commitDraw();state='live';
    void nextVideo.prepare(deck);
    draft.value='';composing=false;$('charCount').textContent='0文字';
    $('onAir').textContent='LIVE';$('countdown').hidden=true;
    $('status').lastChild.textContent=' 生放送';send.disabled=false;$('editorHint').textContent='短く区切って送出';
    lastMediaTime=video.currentTime;lastMediaChange=performance.now();armHold(id);update(id);
  }catch(e){handleFailure(e,id);}
}
// A browser may decline a local video URL. Retry the same edition once
// from its normal URL, without advancing the deck or starting a second timer.
function retryDirect(){
  if(!objectUrl || !['loading','countdown','starting','ready'].includes(state))return false;
  const id=++activeId;
  cancelAnimationFrame(raf);
  releaseMedia();roundData=null;
  cue(id);
  return true;
}
function handleFailure(e,id){
  if(id!==activeId)return;
  clearTimeout(watchdog);
  if(e.name==='NotAllowedError'){
    const beforeCount=state==='loading';
    state='ready';$('resume').hidden=false;$('countdown').hidden=true;
    $('resume').onclick=()=>{
      if(state!=='ready'||id!==activeId)return;
      draft.focus({preventScroll:true});
      if(beforeCount)cue(id);else goLive(id);
    };
  }else if(!retryDirect())abort('放送を再生できませんでした。通信状況を確認してお試しください。');
}
function start(){
  if(!['home','results'].includes(state))return;
  clearExport();pick();
  stopVoiceSample();$('homeError').textContent='';reset();const id=++activeId;
  screen('loading');window.scrollTo(0,0);draft.disabled=false;draft.focus({preventScroll:true});
  $('start').disabled=true;
  cue(id);
}
async function cue(id){
  state='loading';$('resume').hidden=true;$('countdown').hidden=false;
  $('countdown').classList.add('connecting');$('countdown').textContent='映像を準備中…';
  video.src=objectUrl||videoPath(report.id);video.muted=false;video.playbackRate=1;
  loadingTimeout(id);
  try{
    // Open the media from the tap. Hold its first frame for a separate count-in.
    await video.play();if(id!==activeId)return;
    video.pause();video.currentTime=0;$('countdown').classList.remove('connecting');clearTimeout(watchdog);state='countdown';
    const begin=performance.now();
    function count(){
      if(id!==activeId||state!=='countdown')return;
      const left=3-(performance.now()-begin)/1000;
      if(left<=0){goLive(id);return;}
      $('countdown').textContent=String(Math.ceil(left));raf=requestAnimationFrame(count);
    }
    count();
  }catch(e){handleFailure(e,id);}
}
function submit(explicit=false){
  const second=time();
  if(!maySend(state,video,second)||(!explicit&&composing))return;
  paintTime(second);
  // A physical confirmation key must leave the IME alone. An explicit button
  // press sends the visible draft, even while a candidate is underlined.
  const shown=draft.value;
  if(composing){draft.blur();composing=false;}
  const text=(draft.value||shown).trim();
  draft.focus({preventScroll:true});
  if(!text)return;
  if(sent.reduce((n,s)=>n+s.text.length,0)+text.length>1200){
    $('confirmation').textContent='送出文字数の上限です';return;
  }
  sent.push({text,time:second});draft.value='';$('charCount').textContent='0文字';
  $('captionOutput').textContent=text;
  $('sentCount').textContent=sent.length+'件';
  const log=$('sentLog');
  log.querySelector('.empty')?.remove();
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(second)).padStart(2,'0');
  span.textContent=text;li.append(clock,span);log.prepend(li);log.scrollTop=0;
  game.classList.add('sent');
  $('confirmation').textContent='✓ '+sent.length+'件目を送出しました';
}
function finish(){if(state!=='live')return;screen('results');cleanup();const r=evaluate(sent,report.lines);
 offerExport(report.id,sent,roundData);roundData=null;
 $('totalSent').textContent='送出 '+sent.length+'件';$('storyTitle').focus({preventScroll:true});
 $('accuracy').textContent='正確さ '+r.accuracy+'％';
 $('score').textContent=r.score;$('rank').textContent=r.score>=90?'放送マスター':r.score>=70?'ベテラン字幕担当':r.score>=40?'字幕担当':r.score>0?'新人字幕担当':sent.length?'もう一度挑戦しましょう':'送出された字幕がありません';
 let best=r.score;try{best=Math.max(r.score,Number(localStorage.getItem('namajimaku.best.v4'))||0);localStorage.setItem('namajimaku.best.v4',String(best));}catch{}$('best').textContent='自己ベスト '+best+'点';
 const metrics=$('metrics');metrics.replaceChildren();['内容の正確性','送出の速さ','発言の網羅率','誤字・余計な文字の少なさ'].forEach((label,i)=>{const max=[50,25,20,5][i],value=r.values[i];let item=document.createElement('div');item.className='metric';const name=document.createElement('span'),number=document.createElement('b'),bar=document.createElement('div'),fill=document.createElement('span');name.textContent=label;number.textContent=value+' / '+max+'点';bar.className='bar';fill.style.width=(100*value/max)+'%';bar.append(fill);item.append(name,number,bar);metrics.append(item);});

 const log=$('userTranscript');log.replaceChildren();
 for(const {text,time} of sent){
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(time)).padStart(2,'0');
  span.textContent=text;li.append(clock,span);log.append(li);
 }
 if(!sent.length){const li=document.createElement('li');li.textContent='送出した字幕はありません。';log.append(li);}
 window.scrollTo(0,0);
}
$('start').onclick=start;
$('next').onclick=start;
$('back').onclick=()=>abort();
$('quit').onclick=()=>abort('放送を中止しました。');
send.addEventListener('pointerdown',e=>{if(!composing)e.preventDefault();});
send.addEventListener('click',()=>submit(true));
draft.addEventListener('compositionstart',()=>{composing=true;});
draft.addEventListener('compositionend',()=>{composing=false;});
draft.addEventListener('beforeinput',e=>{if(state!=='live')e.preventDefault();});
draft.addEventListener('input',()=>{
  if(state!=='live'){draft.value='';return;}
  $('charCount').textContent=[...draft.value].length+'文字';
});
draft.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!composing&&e.keyCode!==229){
    e.preventDefault();
    if(!e.repeat)submit();
  }
});
function fitViewport(){
  const viewport=window.visualViewport;
  const height=viewport?.height||window.innerHeight;
  const playing=!game.hidden;
  const compact=playing&&height<610;
  document.body.classList.toggle('compact',compact);
  document.body.classList.toggle('tiny',playing&&height<355);
  const sized=compact && (!viewport||viewport.scale===1);
  game.style.setProperty('--screen-height',height+'px');
  if(sized && document.activeElement===draft && window.scrollY>0)window.scrollTo(0,0);
}
window.visualViewport?.addEventListener('resize',fitViewport);
window.addEventListener('resize',fitViewport);
video.addEventListener('timeupdate',()=>{if(state==='live')paintTime(time());});
video.addEventListener('ended',()=>{if(state==='live')finish();});
video.addEventListener('waiting',()=>{if(state==='live')nextVideo.stopDownload();});
window.addEventListener('pagehide',()=>nextVideo.clear());
video.addEventListener('error',()=>{if(!game.hidden && video.hasAttribute('src') && video.error && !retryDirect())abort('動画を読み込めませんでした。もう一度お試しください。');});
video.addEventListener('pause',()=>{if(state==='live'&&video.paused&&!video.ended&&time()<duration-.12)abort('放送が中断されました。最初からお試しください。');});
const voiceSample=$('voiceSample'),voiceButton=$('checkVoice');
function stopVoiceSample(){
  sampleId++;voiceSample.pause();voiceSample.currentTime=0;
  voiceButton.querySelector('span').textContent='音声を確認';$('voiceStatus').textContent='';
}
voiceButton.onclick=async()=>{
  if(state!=='home')return;
  if(!voiceSample.paused){stopVoiceSample();return;}
  const id=++sampleId;
  try{
    voiceSample.currentTime=0;await voiceSample.play();
    if(id===sampleId)voiceButton.querySelector('span').textContent='再生を停止';
  }catch{if(id===sampleId)$('voiceStatus').textContent='音声を再生できません。もう一度お試しください。';}
};
voiceSample.onended=stopVoiceSample;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stopVoiceSample();if(!game.hidden)abort('画面を離れたため放送を中止しました。');}
});
