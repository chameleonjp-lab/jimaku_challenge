import {lang,dict,t as tr,languages,storageKey,initialLanguage,getJSON,applyLanguage} from './locale.mjs';
import {dub,loadPack} from './broadcast.mjs';
import {armTone,playTone,stopTone,waitTone} from './bulletin.mjs';
import {maySend,phase,HOLD,END as duration} from './rounds.mjs';
import {NextVideo,videoPath} from './next-video.mjs';
import {reports} from './news.mjs';
import {evaluate} from './score.mjs?v=9';
import {cuts} from './cuts.mjs';
import {clearExport,offerExport} from './export-panel.mjs?v=9';
const $=id=>document.getElementById(id), home=$('home'),game=$('game'),results=$('results'),video=$('news'),draft=$('draft'),send=$('send');

let state='home',sent=[],composing=false,activeId=0,raf=0,watchdog=0,lastMediaTime=0,lastMediaChange=0,holdAlarm=0;
let deckKey='namajimaku.shuffle.v1',bestKey='namajimaku.best.v4';
let tracks,stories,roundLoad,edition,sampleURL,ready=false;
const language=$('language');
const suffix=()=>lang==='ja'?'':'.'+lang;
const count=n=>lang==='ja'?n+'件':tr('count',n);
const ids=reports.map(r=>r.id);
const nextVideo=new NextVideo(ids);
let report=null,deck={},pending=null,sampleId=0,objectUrl=null,roundData=null;
let openAlarm=0;
const recovered=new Set();
let countStep=0,nextCueAt=0;
function pick(){
  try{
    const stored=localStorage.getItem(deckKey);
    if(stored)deck=JSON.parse(stored);
  }catch{}
  const {round,data}=nextVideo.take(deck);
  pending=round;
  report=reports.find(r=>r.id===pending.last);
  roundData=data;
  if(data&&lang==='ja'){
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
  language.disabled=next!=='home';
  fitViewport();
}
function reset(){
  recovered.clear();
  countStep=0;nextCueAt=0;
  press=null;ignoreClickUntil=0;sent=[];composing=false;draft.value='';draft.disabled=true;send.disabled=true;
  const p=document.createElement('li');p.className='empty';p.textContent=tr('empty');$('sentLog').replaceChildren(p);
  $('captionOutput').textContent=tr('waiting');$('sentCount').textContent=count(0);$('charCount').textContent=tr('chars',0);
  $('timer').textContent='00:33';$('progress').style.transform='scaleX(0)';
  $('countdown').hidden=false;$('resume').hidden=true;
  $('status').lastChild.textContent=tr('prepare');$('editorHint').textContent=tr('wait');
  $('onAir').textContent=tr('standby');game.classList.remove('grace','sent');
  $('confirmation').textContent=tr('only');
  $('onAir').classList.remove('footage');
}
function releaseMedia(){
  clearTimeout(openAlarm);
  video.removeAttribute('src');
  video.load();
  if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
}
function cleanup(){
  roundLoad?.abort();stopTone();activeId++;cancelAnimationFrame(raf);clearTimeout(holdAlarm);clearTimeout(watchdog);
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
  const label=insert?tr('video'):t>=HOLD?tr('final'):'LIVE';
  if(badge.textContent!==label){
    badge.textContent=label;
    badge.classList.toggle('footage',insert);
  }
  if(phase(t)==='hold'&&!game.classList.contains('grace')){
    game.classList.add('grace');
    $('status').lastChild.textContent=tr('final');
    $('editorHint').textContent=tr('now');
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
  else if(performance.now()-lastMediaChange>6000){abort(tr('interrupted'));return;}
  paintTime(t);
  $('progress').style.transform='scaleX('+(t/duration)+')';
  if(t>=duration||video.ended){finish();return;}
  raf=requestAnimationFrame(()=>update(id));
}
function loadingTimeout(id){
  clearTimeout(watchdog);
  watchdog=setTimeout(()=>{if(id===activeId&&!retryDirect())abort(tr('error'));},state==='loading'?25000:15000);
}
// On WebKit a streaming seek can keep play() pending at HAVE_CURRENT_DATA
// even while audio and the clock are advancing. Require actual progress,
// not just a play event or a resolved seek, before unlocking the editor.
async function playMedia(id){
  const start=video.currentTime;
  let timer;
  try{
    await Promise.race([video.play(),new Promise(resolve=>{
      timer=setInterval(()=>{
        if(id!==activeId||(!video.paused&&!video.seeking&&!video.error&&
           video.readyState>=2&&video.currentTime>start+.01))resolve();
      },40);
    })]);
  }finally{clearInterval(timer);}
}
async function goLive(id){
  if(id!==activeId)return;
  state='starting';$('resume').hidden=true;loadingTimeout(id);
  try{
    await playMedia(id);if(id!==activeId)return;
    clearTimeout(watchdog);commitDraw();state='live';
    void nextVideo.prepare(deck);
    draft.value='';composing=false;$('charCount').textContent=tr('chars',0);
    $('onAir').textContent='LIVE';$('countdown').hidden=true;
    $('status').lastChild.textContent=tr('live');send.disabled=false;$('editorHint').textContent=tr('hint');
    lastMediaTime=video.currentTime;lastMediaChange=performance.now();armHold(id);update(id);
  }catch(e){handleFailure(e,id);}
}
function reopenLocal(reason){
  // Bound retries independently for a silent stall and a decoder error.
  if(!['loading','countdown','starting'].includes(state)||!objectUrl||!roundData||recovered.has(reason))return false;
  recovered.add(reason);
  const next=++activeId;
  cancelAnimationFrame(raf);
  releaseMedia();
  try{objectUrl=URL.createObjectURL(roundData);}
  catch{abort(tr('error'));return true;}
  cue(next);
  return true;
}
// A browser may decline a local video URL. Retry the same edition once
// from its normal URL, without advancing the deck or starting a second timer.
function retryDirect(){
  if(lang!=='ja')return reopenLocal('decode');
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
  }else if(!retryDirect())abort(tr('error'));
}
function start(){
  if(!ready||!['home','results'].includes(state))return;
  armTone();
  clearExport();pick();
  stopVoiceSample();$('homeError').textContent='';reset();const id=++activeId;
  screen('loading');window.scrollTo(0,0);draft.disabled=false;draft.focus({preventScroll:true});
  $('start').disabled=true;
  if(lang!=='ja')prepareDub(id);
  else if(!objectUrl&&/iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent))prepareLocal(id);
  else cue(id);
}
// Some WebKit media pipelines stall when seeking back to zero on a
// streaming response after pause. Use the same local source as a warm draw.
async function prepareLocal(id){
  roundLoad=new AbortController();
  const {signal}=roundLoad;
  $('countdown').classList.add('connecting');$('countdown').textContent=tr('loading');
  loadingTimeout(id);
  try{
    const response=await fetch(videoPath(report.id),{signal,mode:'same-origin'});
    if(response.status===200){
      const data=await response.blob();
      if(id!==activeId)return;
      if(data.size){objectUrl=URL.createObjectURL(data);roundData=data;}
    }
  }catch{}
  if(id===activeId)cue(id);
}
async function prepareDub(id){
  roundLoad=new AbortController();
  const {signal}=roundLoad;
  loadingTimeout(id);
  $('countdown').classList.add('connecting');$('countdown').textContent=tr('loading');
  const index=Number(report.id)-1;
  const {clip,intervals}=tracks[index];
  report={id:report.id,lines:stories[index].map((text,i)=>({text,start:intervals[i][0],end:intervals[i][1]}))};
  for(let attempt=roundData?0:1;attempt<=1;attempt++){
    try{
      let data=roundData;
      if(!data){
        const r=await fetch(videoPath(report.id),{signal,mode:'same-origin'});
        if(r.status!==200)throw Error('Missing video');
        data=await r.blob();
      }
      const localized=await dub(data,clip,signal);
      if(id!==activeId)return;
      objectUrl=URL.createObjectURL(localized);roundData=localized;
      return cue(id);
    }catch{
      if(id!==activeId)return;
      roundData=null;
      if(attempt===1)abort(tr('error'));
    }
  }
}
async function cue(id){
  state='loading';$('resume').hidden=true;$('countdown').hidden=false;
  $('countdown').classList.add('connecting');$('countdown').textContent=tr('loading');
  video.preload='auto';
  video.src=objectUrl||videoPath(report.id);video.muted=false;video.playbackRate=1;
  loadingTimeout(id);
  // WebKit can leave play() pending without metadata or an error for a
  // complete local MP4. Reopen those exact bytes once, before the count-in.
  if(objectUrl&&roundData&&!recovered.has('stall')){
    openAlarm=setTimeout(()=>{
      if(id===activeId)reopenLocal('stall');
    },2500);
  }
  try{
    // Open the media from the tap. Hold its first frame for a separate count-in.
    await playMedia(id);if(id!==activeId)return;
    clearTimeout(openAlarm);
    video.pause();video.currentTime=0;
    await waitTone();if(id!==activeId)return;
    $('countdown').classList.remove('connecting');clearTimeout(watchdog);state='countdown';
    // A failed local seek may reload the same story in mid-count.
    // Keep the round's place, so a recovery never replays a chime.
    function count(){
      if(id!==activeId||state!=='countdown')return;
      const now=performance.now();
      if(now>=nextCueAt){
        if(countStep===3){stopTone();goLive(id);return;}
        playTone(3-countStep);
        countStep++;
        nextCueAt=now+1000;
      }
      $('countdown').textContent=String(4-countStep);raf=requestAnimationFrame(count);
    }
    count();
  }catch(e){if(id===activeId)clearTimeout(openAlarm);handleFailure(e,id);}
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
    $('confirmation').textContent=tr('limit');return;
  }
  sent.push({text,time:second});draft.value='';$('charCount').textContent=tr('chars',0);
  $('captionOutput').textContent=text;
  $('sentCount').textContent=count(sent.length);
  const log=$('sentLog');
  log.querySelector('.empty')?.remove();
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(second)).padStart(2,'0');
  span.textContent=text;li.append(clock,span);log.prepend(li);log.scrollTop=0;
  game.classList.add('sent');
  $('confirmation').textContent='✓ '+tr('sent',sent.length);
}
function finish(){if(state!=='live')return;screen('results');cleanup();const r=evaluate(sent,report.lines,lang);
 offerExport(report.id,sent,roundData);roundData=null;
 $('totalSent').textContent=tr('count',sent.length);$('storyTitle').focus({preventScroll:true});
 $('accuracy').textContent=tr('accuracy')+' '+r.accuracy+'%';
 $('score').textContent=r.score;$('rank').textContent=dict.ranks[r.score>=90?0:r.score>=70?1:r.score>=40?2:r.score>0?3:sent.length?4:5];
 let best=r.score;
 try{best=Math.max(r.score,Number(localStorage.getItem(bestKey))||0);localStorage.setItem(bestKey,String(best));}catch{}
 $('best').textContent=tr('best')+' '+best;
 const metrics=$('metrics');metrics.replaceChildren();dict.metrics.forEach((label,i)=>{const max=[50,25,20,5][i],value=r.values[i];let item=document.createElement('div');item.className='metric';const name=document.createElement('span'),number=document.createElement('b'),bar=document.createElement('div'),fill=document.createElement('span');name.textContent=label;number.textContent=value+' / '+max;bar.className='bar';fill.style.width=(100*value/max)+'%';bar.append(fill);item.append(name,number,bar);metrics.append(item);});

 const log=$('userTranscript');log.replaceChildren();
 for(const {text,time} of sent){
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(time)).padStart(2,'0');
  span.textContent=text;li.append(clock,span);log.append(li);
 }
 if(!sent.length){const li=document.createElement('li');li.textContent=dict.ranks[5];log.append(li);}
 window.scrollTo(0,0);
}
$('next').onclick=start;
$('back').onclick=()=>abort();
$('quit').onclick=()=>abort(tr('stopped'));
// In some WebKit views preventDefault on pointerdown keeps the keyboard
// open but suppresses click. Complete on an in-bounds release, not on press.
let press=null,ignoreClickUntil=0;
send.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||state!=='live')return;
  e.preventDefault();
  press={id:e.pointerId,round:activeId,x:e.clientX,y:e.clientY};
  try{send.setPointerCapture(e.pointerId);}catch{}
});
function cancelPress(e){
  if(press?.id===e.pointerId){press=null;ignoreClickUntil=performance.now()+650;}
}
send.addEventListener('pointercancel',cancelPress);
send.addEventListener('lostpointercapture',cancelPress);
send.addEventListener('pointerup',e=>{
  if(!press||press.id!==e.pointerId)return;
  const down=press;
  cancelPress(e);
  const b=send.getBoundingClientRect();
  if(down.round===activeId&&e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom&&
     Math.hypot(e.clientX-down.x,e.clientY-down.y)<24)submit(true);
});
send.addEventListener('click',e=>{
  if(e.detail>0&&performance.now()<ignoreClickUntil)return;
  submit(true);
});
draft.addEventListener('compositionstart',()=>{composing=true;});
draft.addEventListener('compositionend',()=>{composing=false;});
draft.addEventListener('beforeinput',e=>{
  if(state!=='live'){e.preventDefault();return;}
  // Some web views only emit beforeinput for the keyboard's Send action.
  if(!e.isComposing&&!composing&&!allowBreak&&['insertLineBreak','insertParagraph'].includes(e.inputType)){
    e.preventDefault();submit();
  }
});
let allowBreak=false;
draft.addEventListener('keyup',()=>{allowBreak=false;});
draft.addEventListener('input',()=>{
  if(state!=='live'){draft.value='';return;}
  $('charCount').textContent=tr('chars',[...draft.value].length);
});
draft.addEventListener('keydown',e=>{
  allowBreak=e.shiftKey&&e.key==='Enter';
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!composing&&e.keyCode!==229){
    e.preventDefault();
    if(!e.repeat)submit();
  }
});
let layoutFrame=0;
function fitViewport(){
  const view=window.visualViewport;
  const height=Math.floor(view?.height||innerHeight);
  const playing=!game.hidden;
  const regular=!view||Math.abs(view.scale-1)<.02;
  const editing=playing&&regular&&document.activeElement===draft;
  const cls=document.body.classList;
  cls.toggle('editing',editing);
  for(const [name,limit] of [['compact',610],['tiny',380],['low',215],['ultra',165]])
    cls.toggle(name,playing&&height<limit);
  game.style.setProperty('--screen-height',height+'px');
  game.style.setProperty('--view-top',(view?.offsetTop||0)+'px');
  if(!editing)return;
  const a=draft.getBoundingClientRect(),b=send.getBoundingClientRect();
  const top=view?.offsetTop||0, bottom=top+height;
  if(height>=610&&(Math.min(a.top,b.top)<top||Math.max(a.bottom,b.bottom)>bottom))
    draft.scrollIntoView({block:'center',behavior:'instant'});
}
function scheduleLayout(){
  if(layoutFrame)return;
  layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;fitViewport();});
}
for(const event of ['resize','scroll'])window.visualViewport?.addEventListener(event,scheduleLayout);
window.addEventListener('resize',scheduleLayout);
draft.addEventListener('focus',scheduleLayout);
draft.addEventListener('blur',()=>{allowBreak=false;scheduleLayout();});
video.addEventListener('timeupdate',()=>{if(state==='live')paintTime(time());});
video.addEventListener('ended',()=>{if(state==='live')finish();});
video.addEventListener('waiting',()=>{if(state==='live')nextVideo.stopDownload();});
window.addEventListener('pagehide',()=>nextVideo.clear());
video.addEventListener('error',()=>{if(!game.hidden && video.hasAttribute('src') && video.error && !retryDirect())abort(tr('error'));});
video.addEventListener('pause',()=>{if(state==='live'&&video.paused&&!video.ended&&time()<duration-.12)abort(tr('interrupted'));});
const voiceSample=$('voiceSample'),voiceButton=$('checkVoice');
function stopVoiceSample(){
  sampleId++;voiceSample.pause();voiceSample.currentTime=0;
  if(dict.sample)voiceButton.querySelector('span').textContent=tr('sample');$('voiceStatus').textContent='';
}
voiceButton.onclick=async()=>{
  if(state!=='home')return;
  if(!voiceSample.paused){stopVoiceSample();return;}
  const id=++sampleId;
  try{
    voiceSample.currentTime=0;await voiceSample.play();
    if(id===sampleId)voiceButton.querySelector('span').textContent=tr('stop');
  }catch{if(id===sampleId)$('voiceStatus').textContent=tr('error');}
};
voiceSample.onended=stopVoiceSample;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stopVoiceSample();if(!game.hidden)abort(tr('interrupted'));}
});

for(const [code,label] of Object.entries(languages))language.add(new Option(label,code));
voiceSample.addEventListener('timeupdate',()=>{
  if(tracks&&voiceSample.currentTime>=tracks[0].intervals[0][1]+.05)stopVoiceSample();
});
async function choose(code,remember=false){
  if(state!=='home'||!Object.hasOwn(languages,code))return;
  edition?.abort();
  const ctl=edition=new AbortController();
  ready=false;
  stopVoiceSample();nextVideo.clear();deck={};
  if(sampleURL)URL.revokeObjectURL(sampleURL);
  sampleURL=tracks=stories=null;
  $('homeError').textContent='';language.value=code;
  voiceButton.disabled=$('start').disabled=true;
  $('voiceStatus').textContent='…';
  const timer=setTimeout(()=>ctl.abort(),30000);
  try{
    const strings=await getJSON('ui/'+code+'.json',ctl.signal);
    if(ctl!==edition)return;
    applyLanguage(code,strings);
    if(code!=='ja'){
      $('voiceStatus').textContent=tr('loading');
      const [news,pack]=await Promise.all([getJSON('stories/'+code+'.json',ctl.signal),loadPack(code,ctl.signal)]);
      if(ctl!==edition)return;
      if(news.length!==23||news.some(row=>row.length!==6))throw Error('Incomplete news');
      stories=news;tracks=pack;
      sampleURL=URL.createObjectURL(new Blob([pack[0].clip],{type:'audio/mp4'}));
    }
    voiceSample.src=sampleURL||'assets/intro.m4a';
    deckKey='namajimaku.shuffle.v1'+suffix();bestKey='namajimaku.best.v4'+suffix();
    if(remember)try{
      localStorage.setItem(storageKey,code);
      const u=new URL(location.href);u.searchParams.set('lang',code);
      history.replaceState(null,'',u);
    }catch{}
    $('voiceStatus').textContent='';ready=true;
    voiceButton.disabled=$('start').disabled=false;
  }catch{
    if(ctl!==edition)return;
    $('voiceStatus').textContent='';
    $('homeError').textContent=dict.error||'読み込めませんでした。再度お試しください。';
    $('start').disabled=false;
  }finally{clearTimeout(timer);}
}
language.onchange=()=>choose(language.value,true);
$('start').onclick=()=>ready?start():choose(language.value,true);
void choose(initialLanguage());
