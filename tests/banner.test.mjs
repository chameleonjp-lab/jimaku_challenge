import {bannerFor,initBanner,mountBanner} from '../dist/ad-slot.mjs';
import assert from 'node:assert/strict';
const frames=[];
globalThis.document={createElement(name){
  assert.equal(name,'iframe');
  return {setAttribute(k,v){this[k]=v;}};
}};
for(const origin of ['https://example.com','http://127.0.0.1:4173','https://chameleonjp.com.example.org']){
  globalThis.location={origin};
  initBanner();
}
for(const mobile of [false,true]){
  const slot={append(f){frames.push(f);this.firstElementChild=f;}};
  for(const width of [319,320,375,390,402,430,727,728,768,1280,1920]){
    for(const screen of ['game','results','home']){
      for(const typing of [true,false]){
        for(const keyboard of [true,false]){
          const b=bannerFor({screen,width,mobile,typing,keyboard});
          const active=screen!=='home'&&!keyboard&&!(typing&&mobile&&screen==='game')&&width>=(mobile?320:728);
          assert.equal(!!b,active);
          mountBanner(slot,b);
          assert.equal(slot.hidden,!active);
          if(!active)continue;
          const frame=slot.firstElementChild;
          assert.equal(frame.width,mobile?320:728);
          assert.equal(frame.height,mobile?50:90);
          assert.ok(frame.width<=width);
          assert.equal(frame.srcdoc.match(/<script/g).length,1);
          assert.ok(frame.sandbox.includes('allow-same-origin')&&frame.sandbox.includes('allow-scripts'));
          assert.ok(!frame.sandbox.includes('allow-top-navigation'));
          assert.ok(frame.allow.includes("microphone 'none'")&&frame.allow.includes("camera 'none'"));
          assert.ok(frame.srcdoc.includes('https://adm.shinobi.jp/s/'+(mobile?'4f28964275f43ecf3e111381d717e0e0':'b9305031b6479e54f05b328d5f466ea6')));
        }
      }
    }
  }
}
assert.equal(frames.length,2);
console.log('264 banner states: slots, keyboard, widths, tags and one frame per device passed');
