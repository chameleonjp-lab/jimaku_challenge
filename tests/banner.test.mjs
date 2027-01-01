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
globalThis.location={origin:'https://chameleonjp.com',pathname:'/some-other-game/'};
initBanner();
for(const mobile of [false,true]){
  const slot={style:{setProperty(k,v){this[k]=v;}},getAttribute(k){return k==='aria-label'?'Advertisement':null;},append(f){frames.push(f);this.firstElementChild=f;}};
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
          assert.equal(slot.style['--banner-width'],frame.width+'px');
          assert.equal(slot.style["--banner-height"],frame.height+"px");
          assert.equal(frame.title,'Advertisement');
          assert.equal(frame.srcdoc,undefined);
          assert.ok(frame.src.startsWith('data:text/html;charset=utf-8,'));
          const html=decodeURIComponent(frame.src.slice(frame.src.indexOf(',')+1));
          assert.ok(html.includes('<base href="https://chameleonjp.com/">'));
          assert.ok(html.includes(' srcdoc="'));
          assert.equal(html.match(/<script src=/g).length,1);
          assert.ok(html.includes('jimaku:ad-empty'));
          assert.ok(frame.sandbox.includes('allow-same-origin')&&frame.sandbox.includes('allow-scripts'));
          assert.ok(!frame.sandbox.includes('allow-top-navigation'));
          assert.ok(frame.allow.includes("microphone 'none'")&&frame.allow.includes("camera 'none'"));
          assert.ok(html.includes('https://adm.shinobi.jp/s/'+(mobile?'4f28964275f43ecf3e111381d717e0e0':'b9305031b6479e54f05b328d5f466ea6')));
        }
      }
    }
  }
}
assert.equal(frames.length,2);
console.log('264 banner states: slots, keyboard, widths, tags and one frame per device passed');
