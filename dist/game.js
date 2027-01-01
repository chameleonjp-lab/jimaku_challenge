import {lang,dict,t as tr,languages,storageKey,initialLanguage,getJSON,applyLanguage} from './locale.mjs?v=10';
import {dub,loadPack} from './broadcast.mjs';
import {armTone,playHit,playTone,stopTone,waitTone} from './bulletin.mjs?v=10';
import {maySend,phase,HOLD,END as duration} from './rounds.mjs';
import {NextVideo,fetchVideo,videoPath} from './next-video.mjs?v=10';
import {reports} from './news.mjs';
import {evaluate,judge} from './score.mjs?v=10';
import {cuts} from './cuts.mjs';
import {clearExport,offerExport} from './export-panel.mjs?v=10';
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
// The news just played. A retry reuses it without drawing from the deck. An
// interrupted broadcast also comes back instead of being lost.
let latest=null,replaying=false,interrupted=false;
let caught=new Set(),streak=0,badgeTimer=0;
let storyKey='namajimaku.story.v1';
const chimeKey='caption.chime.v1',chime=$('chime');
try{chime.checked=localStorage.getItem(chimeKey)!=='off';}catch{}
chime.onchange=()=>{try{localStorage.setItem(chimeKey,chime.checked?'on':'off');}catch{}};
// Text and hits come from the player and the script. Never parse them as HTML.
function paint(el,runs){
  el.replaceChildren(...runs.map(({text,hit})=>{
    if(!hit)return document.createTextNode(text);
    const b=document.createElement('b');b.className='hit';b.textContent=text;return b;
  }));
}
// If the script could not be loaded, show the reading used for scoring.
const script=()=>report.lines.map((line,i)=>line.text??stories?.[Number(report.id)-1]?.[i]??
  line.codes.map(c=>String.fromCharCode(0x30a0+c)).join(''));
function pick(again){
  replaying=again&&!!latest;
  if(replaying){
    report=latest.report;roundData=latest.data;
    if(roundData)try{objectUrl=URL.createObjectURL(roundData);}catch{}
    return;
  }
  try{
    const stored=localStorage.getItem(deckKey);
    if(stored)deck=JSON.parse(stored);
  }catch{}
  const {round,data}=nextVideo.take(deck);
  pending=round;
  report=reports.find(r=>r.id===pending.last);
  roundData=data;latest=null;
  if(data&&lang==='ja'){
    try{objectUrl=URL.createObjectURL(data);}catch{}
  }
}
function commitDraw(){
  if(replaying)return;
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
  interrupted=false;caught=new Set();streak=0;hideBadge();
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
function hideBadge(){clearTimeout(badgeTimer);$('hitBadge').hidden=true;}
function showBadge(text,hit){
  const badge=$('hitBadge');
  hideBadge();
  badge.textContent=text;badge.classList.toggle('none',!hit);
  void badge.offsetWidth;badge.hidden=false;
  badgeTimer=setTimeout(hideBadge,1500);
}
function releaseMedia(){
  clearTimeout(openAlarm);
  video.removeAttribute('src');
  video.load();
  if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}
}
function cleanup(){
  roundLoad?.abort();stopTone();activeId++;cancelAnimationFrame(raf);clearTimeout(holdAlarm);clearTimeout(watchdog);
  hideBadge();video.pause();releaseMedia();draft.blur();draft.disabled=true;send.disabled=true;
}
function abort(message='',keep=false){
  const lost=keep&&state==='live'?{report,data:roundData}:null;
  screen('home');cleanup();$('start').disabled=false;$('homeError').textContent=message;
  roundData=null;latest=lost;interrupted=!!lost;clearExport();nextVideo.clear();window.scrollTo(0,0);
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
  else if(performance.now()-lastMediaChange>6000){abort(tr('interrupted'),true);return;}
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
    if(!replaying||!nextVideo.slot?.data)void nextVideo.prepare(deck);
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
function start(again=false){
  if(!ready||!['home','results'].includes(state))return;
  armTone();
  clearExport();pick(again||interrupted);
  stopVoiceSample();$('homeError').textContent='';reset();const id=++activeId;
  screen('loading');window.scrollTo(0,0);draft.disabled=false;draft.focus({preventScroll:true});
  $('start').disabled=true;
  if(replaying&&objectUrl)cue(id);
  else if(lang!=='ja')prepareDub(id);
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
    const response=await fetchVideo(report.id,{signal});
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
        const r=await fetchVideo(report.id,{signal});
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
  // Only what has already been read out can be confirmed, so this never gives
  // away the rest of the script.
  const check=judge(sent,report.lines,script(),lang,second+1);
  const mine=check.captions.at(-1);
  const found=check.words.filter(w=>w.hit&&!caught.has(w.key));
  for(const w of found)caught.add(w.key);
  const hit=found.length>0;
  streak=hit?streak+1:0;
  const praise=hit?tr('hits',found.length)+(streak>1?' ・ '+tr('combo',streak):''):tr('nohit');
  showBadge(praise,hit);
  if(hit&&chime.checked)playHit(streak);
  paint($('captionOutput'),mine);
  $('sentCount').textContent=count(sent.length);
  const log=$('sentLog');
  log.querySelector('.empty')?.remove();
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(second)).padStart(2,'0');
  paint(span,mine);li.append(clock,span);log.prepend(li);log.scrollTop=0;
  game.classList.add('sent');
  $('confirmation').textContent='✓ '+tr('sent',sent.length)+' ・ '+praise;
}
const ladder=[90,70,40,1];
const signed=n=>n>0?'+'+n:n<0?'−'+-n:'±0';
function row(time,runs,note){
  const li=document.createElement('li'),clock=document.createElement('time'),span=document.createElement('span');
  clock.textContent='00:'+String(Math.floor(time)).padStart(2,'0');
  paint(span,runs);li.append(clock,span);
  if(note){const small=document.createElement('small');small.textContent=note;li.append(small);}
  return li;
}
function finish(){
  if(state!=='live')return;
  // Keep what was left in the editor, unless half-typed letters would cost points.
  const rest=draft.value.trim();
  let r=evaluate(sent,report.lines,lang);
  if(rest&&sent.reduce((n,s)=>n+s.text.length,0)+rest.length<=1200){
    const more=[...sent,{text:rest,time:duration,auto:true}],result=evaluate(more,report.lines,lang);
    if(result.score>=r.score&&result.match>r.match){sent=more;r=result;}
  }
  screen('results');cleanup();
  const checked=judge(sent,report.lines,script(),lang);
  offerExport(report.id,sent.filter(s=>!s.auto),roundData);
  latest={report,data:roundData};roundData=null;
  const level=ladder.findIndex(min=>r.score>=min);
  $('score').textContent=r.score;$('rank').textContent=dict.ranks[level>=0?level:sent.length?4:5];
  $('goal').textContent=level>0?tr('goal',ladder[level-1]-r.score):'';
  const hits=checked.words.filter(w=>w.hit).length;
  $('caught').textContent=tr('words',hits+'/'+checked.words.length);
  let before=0,scores={};
  try{before=Number(localStorage.getItem(bestKey))||0;localStorage.setItem(bestKey,String(Math.max(r.score,before)));}catch{}
  try{scores=JSON.parse(localStorage.getItem(storyKey))||{};}catch{}
  const last=Object.hasOwn(scores,report.id)?Number(scores[report.id]):NaN;
  try{localStorage.setItem(storyKey,JSON.stringify({...scores,[report.id]:r.score}));}catch{}
  const record=before>0&&r.score>before;
  $('best').textContent=(record?tr('newBest'):tr('best'))+' '+Math.max(r.score,before);
  $('best').classList.toggle('record',record);
  $('delta').hidden=!Number.isFinite(last);
  if(Number.isFinite(last))$('delta').textContent=tr('delta',signed(r.score-last));
  $('accuracy').textContent=tr('accuracy')+' '+r.accuracy+'%';
  $('totalSent').textContent=tr('count',sent.length);
  const metrics=$('metrics');metrics.replaceChildren();
  dict.metrics.forEach((label,i)=>{
    const max=[50,25,20,5][i],value=r.values[i];
    const item=document.createElement('div');item.className='metric';
    const name=document.createElement('span'),number=document.createElement('b'),bar=document.createElement('div'),fill=document.createElement('span');
    name.textContent=label;number.textContent=value+' / '+max;bar.className='bar';fill.style.width=(100*value/max)+'%';
    bar.append(fill);item.append(name,number,bar);metrics.append(item);
  });
  $('script').replaceChildren(...checked.rows.map(runs=>{
    const li=document.createElement('li');paint(li,runs);return li;
  }));
  const log=$('userTranscript');
  log.replaceChildren(...sent.map((s,i)=>row(s.time,checked.captions[i],s.auto?tr('auto'):'')));
  if(!sent.length){const li=document.createElement('li');li.textContent=dict.ranks[5];log.append(li);}
  $('storyTitle').focus({preventScroll:true});
  window.scrollTo(0,0);
}
$('retry').onclick=()=>start(true);
$('next').onclick=()=>start();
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
video.addEventListener('pause',()=>{if(state==='live'&&video.paused&&!video.ended&&time()<duration-.12)abort(tr('interrupted'),true);});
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
  if(document.hidden){stopVoiceSample();if(!game.hidden)abort(tr('interrupted'),true);}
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
  stopVoiceSample();nextVideo.clear();deck={};latest=null;interrupted=false;
  if(sampleURL)URL.revokeObjectURL(sampleURL);
  sampleURL=tracks=stories=null;
  $('homeError').textContent='';language.value=code;
  voiceButton.disabled=$('start').disabled=true;
  $('voiceStatus').textContent='…';
  const timer=setTimeout(()=>ctl.abort(),30000);
  try{
    const strings=await getJSON('ui/'+code+'.json?v=10',ctl.signal);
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
    // The Japanese script is for the result screen only. Do not hold up the start.
    else getJSON('stories/ja.json?v=10',ctl.signal).then(news=>{if(ctl===edition)stories=news;}).catch(()=>{});
    voiceSample.src=sampleURL||'assets/intro.m4a';
    deckKey='namajimaku.shuffle.v1'+suffix();bestKey='namajimaku.best.v4'+suffix();storyKey='namajimaku.story.v1'+suffix();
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
