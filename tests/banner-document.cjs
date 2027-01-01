// Run the actual isolated documents, with all network traffic replaced.
const assert=require('node:assert/strict'),pw=require('playwright');
const dir=require('node:path').join(__dirname,'../dist');
const origin='https://chameleonjp.com/jimaku_challenge/';
(async()=>{
for(const engine of ['chromium','webkit']){
  const browser=await pw[engine].launch({executablePath:process.env[engine.toUpperCase()+'_PATH']||undefined});
  try{
    for(const example of ['blank','pixel','text','nested','failure']){
      const page=await browser.newPage({viewport:{width:1100,height:750}});
      let requests=0;
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',route=>{
        const url=route.request().url();
        if(url===origin)return route.fulfill({contentType:'text/html',body:`<!doctype html>
          <div id="game" hidden></div><div id="results"></div><textarea id="draft">private</textarea>
          <button id="send"></button><div id="sponsor" hidden></div>
          <script type="module">
          import {initBanner} from './ad-slot.mjs';
          document.cookie='probe=private; Secure; SameSite=Strict';
          localStorage.setItem('secret','private');
          addEventListener('message',e=>{if(e.data?.probe)window.probe=e.data;});
          initBanner();initBanner();
          </script>`});
        if(url===origin+'ad-slot.mjs')return route.fulfill({path:dir+'/ad-slot.mjs'});
        if(url.startsWith('data:')||url.startsWith('blob:'))return route.continue();
        if(!url.startsWith('https://adm.shinobi.jp/s/'))return route.abort();
        requests++;
        if(example==='failure')return route.abort();
        return route.fulfill({contentType:'text/javascript',body:`
          const delay=window.setTimeout;
          window.setTimeout=(fn,t)=>delay(fn,t===15000?160:t);
          let protectedGame=true;
          try{top.document.getElementById('draft');protectedGame=false}catch{}
          try{localStorage.getItem('secret');protectedGame=false}catch{}
          document.cookie='probe=other';
          top.postMessage({probe:true,protectedGame,empty:document.cookie===''},'*');
          const child=document.createElement('iframe');
          child.width=728;child.height=90;document.body.append(child);
          const dest=child.contentDocument;
          dest.open();dest.write('<body>');dest.close();
          const mode=${JSON.stringify(example)};
          if(mode==='text')dest.body.textContent='Banner';
          if(mode==='pixel')dest.body.innerHTML='<img width="1" height="1" alt="">';
          if(mode==='nested')delay(()=>dest.body.innerHTML='<canvas width="728" height="90"></canvas>',40);
        `});
      });
      await page.goto(origin);
      if(example!=='failure'){
        await page.waitForFunction(()=>window.probe,null,{timeout:5000});
        assert.deepEqual(await page.evaluate(()=>window.probe),{probe:true,empty:true,protectedGame:true});
        assert.equal(await page.evaluate(()=>document.cookie),'probe=private');
      }else await page.waitForFunction(()=>!sponsor.hidden||sponsor.dataset.initialized);
      await page.waitForTimeout(580);
      assert.equal(requests,1);
      assert.deepEqual(errors,[]);
      const empty=['failure','blank','pixel'].includes(example);
      assert.deepEqual(await page.evaluate(()=>[sponsor.hidden,sponsor.childElementCount]),[empty,empty?0:1]);
      console.log('PASS',engine,example);
      await page.close();
    }
  }finally{await browser.close()}
}
})();
