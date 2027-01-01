// No network access. Emulate the viewport, mutable screen, focus and ad events.
import assert from 'node:assert/strict';
import {initBanner} from '../dist/ad-slot.mjs';

const game={hidden:true},results={hidden:true},draft=new EventTarget(),send=new EventTarget();
let refresh,watcher,requests=0;
const slot={
  dataset:{},style:{setProperty(k,v){this[k]=v;}},hidden:true,
  getAttribute(k){return k==='aria-label'?this.label:null;},
  append(frame){this.firstElementChild=frame;requests++;},
  replaceChildren(){this.firstElementChild=null;},
};
globalThis.document=Object.assign(new EventTarget(),{
  documentElement:{clientWidth:402},hidden:false,
  getElementById:id=>({game,results,draft,send,sponsor:slot})[id],
  createElement(name){assert.equal(name,'iframe');return {contentWindow:{},setAttribute(k,v){this[k]=v;}};}
});
globalThis.window=Object.assign(new EventTarget(),{
  innerHeight:874,visualViewport:Object.assign(new EventTarget(),{height:874,scale:1}),
});
window.top=window;
Object.defineProperty(globalThis,'navigator',{value:{userAgent:'iPhone Mobile Twitter for iPhone'},configurable:true});
globalThis.location={origin:'https://chameleonjp.com',pathname:'/jimaku_challenge/'};
globalThis.MutationObserver=class{
  constructor(callback){refresh=callback;}
  observe(){}
};
window.IntersectionObserver=globalThis.IntersectionObserver=class{
  constructor(callback){this.enter=()=>callback([{isIntersecting:true}]);}
  observe(){watcher=this;}
  disconnect(){watcher=null;}
};
function focus(){document.activeElement=draft;draft.dispatchEvent(new Event('focus'));}
function blur(){document.activeElement=null;draft.dispatchEvent(new Event('blur'));}
function notify(source,origin='null'){
  window.dispatchEvent(Object.assign(new Event('message'),{source,origin,data:'jimaku:ad-empty'}));
}
function resize(width,height=874){
  document.documentElement.clientWidth=width;
  window.visualViewport.height=height;
  window.visualViewport.dispatchEvent(new Event('resize'));
}

initBanner();initBanner();
assert.equal(requests,0);
game.hidden=false;focus();refresh();
assert.ok(slot.hidden);
for(let i=0;i<20;i++){
  blur();refresh();resize(402,540);
  assert.ok(slot.hidden);
  focus();resize(402);assert.ok(slot.hidden);
}
send.dispatchEvent(Object.assign(new Event('pointerdown'),{pointerId:17}));blur();
await new Promise(resolve=>setTimeout(resolve,390));
assert.ok(slot.hidden&&!watcher);
window.dispatchEvent(Object.assign(new Event('pointerup'),{pointerId:17}));
assert.ok(slot.hidden&&!watcher);
focus();blur();resize(402,470);
game.hidden=true;results.hidden=false;refresh();
assert.ok(slot.hidden);
resize(402);
assert.ok(!slot.hidden);
assert.equal(requests,0); // reserved but still below the fold
const stale=watcher;
resize(319);stale.enter();
assert.equal(requests,0);
resize(402);watcher.enter();
assert.equal(requests,1);
const first=slot.firstElementChild;
assert.ok(first.src.startsWith('data:text/html'));
slot.label='광고';refresh();
assert.equal(first.title,'광고');
notify({});notify(first.contentWindow,'https://other.example');
assert.equal(slot.firstElementChild,first);
resize(319);assert.ok(slot.hidden);
resize(874);resize(402);
document.hidden=true;document.dispatchEvent(new Event('visibilitychange'));
assert.ok(slot.hidden);
document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
assert.equal(slot.firstElementChild,first);
notify(first.contentWindow);
assert.ok(slot.hidden&&!slot.firstElementChild);
resize(402);refresh();
assert.ok(slot.hidden&&!watcher);
assert.equal(requests,1);
// An explicit new game permits a retry. Never retry within a round.
results.hidden=true;game.hidden=false;focus();refresh();blur();
await new Promise(resolve=>setTimeout(resolve,390));
watcher.enter();
assert.equal(requests,2);
notify(first.contentWindow);
assert.ok(!slot.hidden);
const second=slot.firstElementChild;
focus();assert.ok(slot.hidden);
results.hidden=false;game.hidden=true;blur();refresh();
assert.ok(!slot.hidden);
assert.equal(slot.firstElementChild,second);
assert.equal(requests,2);
results.hidden=true;refresh();
assert.ok(slot.hidden&&!slot.firstElementChild);
console.log('Ad lifecycle passed: composition, keyboard, deferral, stale events, offline recovery, reuse and cleanup.');
