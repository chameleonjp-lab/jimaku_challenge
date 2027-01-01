// Run with Chromium (H.264 + AAC) and Playwright WebKit. Never request real ads.
// CHROMIUM_PATH and WEBKIT_PATH optionally override Playwright executables.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const pw=require('playwright');
const dir=path.join(__dirname,'../dist');
const origin='https://chameleonjp.com/jimaku_challenge/';
const codes=process.env.CASES?.split(',')||fs.readdirSync(dir+'/ui').map(n=>n.split('.')[0]);
const sizes=[[402,874],[320,568],[390,844],[430,932]];
const UA={webkit:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Twitter for iPhone',
  chromium:'Mozilla/5.0 (Linux; Android 15; Mobile; wv) AppleWebKit/537.36 Version/4.0 Chrome/137.0.0.0 Mobile Safari/537.36 TwitterAndroid'};
async function test(browser,engine,code,i){
  const [width,height]=sizes[i%4];
  const page=await browser.newPage({isMobile:true,hasTouch:true,userAgent:UA[engine],viewport:{width,height}});
  const errors=[],ads=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(30000);
  await page.route('**/*',route=>{
    const req=route.request(),url=req.url();
    if(url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
    if(url.startsWith('https://adm.shinobi.jp/s/')){
      ads.push(url);
      return route.fulfill({contentType:'text/javascript',body:"document.write('<div style=\"height:50px;background:#555\">TEST</div>')"});
    }
    if(!url.startsWith(origin))return route.abort();
    const file=path.join(dir,url.slice(origin.length).split('?')[0]||'index.html');
    if(!file.startsWith(dir+'/')||!fs.existsSync(file))return route.abort();
    const range=req.headers().range?.match(/^bytes=(\d+)-(\d*)/);
    if(range){
      const data=fs.readFileSync(file),start=+range[1],end=Math.min(data.length-1,range[2]?+range[2]:Infinity);
      return route.fulfill({status:206,contentType:file.endsWith('mp4')?'video/mp4':'audio/mp4',body:data.subarray(start,end+1),
         headers:{'Content-Range':'bytes '+start+'-'+end+'/'+data.length,'Accept-Ranges':'bytes'}});
    }
    return route.fulfill({path:file,headers:{'Accept-Ranges':'bytes'}});
  });
  try{
    await page.addInitScript(stall=>{
      window.tones=[];
      window.scriptText=()=>document.getElementById('script').textContent;
      const original=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){window.tones.push([performance.now(),this.buffer?.duration]);return original.apply(this,args);};
      if(stall==='de'||stall==='en'){
        window.openAttempts=[];
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
          if(this.id==='news'&&this.src.startsWith('blob:')){
            window.openAttempts.push(this.src);
            if(stall==='de'&&window.openAttempts.length===1){
              this.removeAttribute('src');this.load();
              return new Promise(()=>{});
            }
            if(stall==='de'&&window.openAttempts.length===2){
              return Promise.reject(new DOMException('Simulated decoder error','NotSupportedError'));
            }
            if(stall==='en'&&window.openAttempts.length===2){
              return play.apply(this,arguments).then(()=>new Promise(()=>{}));
            }
          }
          return play.apply(this,arguments);
        };
      }
    },code);
    await page.goto(origin+'?lang='+code);
    await page.waitForSelector('#start:enabled');
    assert.equal(await page.getAttribute('html','lang'),code);
    assert.equal(await page.innerText('#homeError'),'');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    if(process.env.STORY){
      const id=String(process.env.STORY).padStart(2,'0');
      assert.match(id,/^(0[1-9]|1[0-9]|2[0-3])$/);
      await page.evaluate(({code,id})=>{
        localStorage.setItem('namajimaku.shuffle.v1'+(code==='ja'?'':'.'+code),
          JSON.stringify({last:id==='01'?'02':'01',rest:[id]}));
      },{code,id});
    }
    await page.locator('#start').tap();
    await page.waitForFunction(()=>!send.disabled||!resume.hidden||Boolean(homeError.textContent));
    assert.equal(await page.innerText('#homeError'),'');
    if(await page.isVisible('#resume'))await page.locator('#resume').tap();
    await page.waitForSelector('#send:enabled');
    if(code==='de')assert.equal(await page.evaluate(()=>new Set(window.openAttempts).size),3);
    assert.equal(await page.evaluate(()=>news.duration),33);
    const tones=await page.evaluate(()=>window.tones);
    assert.equal(tones.length,3,'countdown '+JSON.stringify(tones));
    assert.ok(tones.every((v,i)=>v[1]>.4&&v[1]<.65&&(!i||Math.abs(v[0]-tones[i-1][0]-1000)<300)));
    await page.evaluate(()=>{
      window.setVisible=(height,top)=>{
        Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:top}});
        visualViewport.dispatchEvent(new Event('scroll'));
      };
      draft.focus();
    });
    for(const [h,y] of [[410,0],[355,44],[244,125],[180,124],[180,0],[320,0]]){
      await page.evaluate(([h,y])=>window.setVisible(h,y),[h,y]);await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
      const bad=await page.evaluate(([h,y])=>[draft,send].filter(el=>{
        const b=el.getBoundingClientRect();
        return b.top<y-.5||b.bottom>y+h+.5||b.left<-.5||b.right>innerWidth+.5||b.height<43;
      }).map(el=>el.id+JSON.stringify(el.getBoundingClientRect())),[h,y]);
      assert.deepEqual(bad,[],[code,h,y,JSON.stringify(bad)].join(' '));
    }
    await page.fill('#draft','字幕');
    const preflight=await page.evaluate(()=>{
      const rect=send.getBoundingClientRect();
      const finger=(event,offset=0,primary=true)=>send.dispatchEvent(new PointerEvent(event,{button:0,pointerType:'touch',pointerId:42,bubbles:true,cancelable:true,isPrimary:primary,clientX:rect.left+15+offset,clientY:rect.top+15}));
      const click=()=>send.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));
      finger('pointerdown');finger('pointercancel');finger('pointerup');click();
      finger('pointerdown');finger('pointerup',-33);click();
      finger('pointerdown');finger('lostpointercapture');finger('pointerup');click();
      finger('pointerdown',0,false);finger('pointerup',0,false);
      draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,which:229,bubbles:true}));
      draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true}));
      draft.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertLineBreak',bubbles:true,cancelable:true}));
      draft.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));
      return [sentLog.querySelectorAll('time').length,draft.value,sponsor.hidden,document.activeElement.id];
    });
    assert.deepEqual(preflight,[0,'字幕',true,'draft']);
    await page.evaluate(()=>{
      draft.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      draft.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
    });
    assert.equal(await page.locator('#sentLog time').count(),0);
    await page.locator('#send').tap();await page.waitForTimeout(100);
    assert.equal(await page.locator('#sentLog time').count(),1,'tap during composition');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'draft');
    await page.fill('#draft','next');
    await page.evaluate(()=>draft.dispatchEvent(new InputEvent('beforeinput',{inputType:'insertLineBreak',bubbles:true,cancelable:true})));
    await page.fill('#draft','3');await page.press('#draft','Enter');
    await page.locator('#send').tap();
    assert.equal(await page.locator('#sentLog time').count(),3);
    assert.equal(ads.length,0);
    await page.evaluate(()=>news.currentTime=31.9);
    await page.waitForFunction(()=>!news.seeking&&game.classList.contains('grace'));
    await page.fill('#draft','final <b>');await page.locator('#send').tap();
    await page.evaluate(()=>{window.setVisible(innerHeight,0);visualViewport.dispatchEvent(new Event('resize'));});
    await page.waitForSelector('#results:visible');
    assert.deepEqual(await page.locator('#userTranscript span').allTextContents(),['字幕','next','3','final <b>']);
    assert.equal(await page.locator('#script li').count(),6);
    assert.equal(await page.evaluate(()=>scriptText().length>40),true);
    await page.locator('#sponsor').scrollIntoViewIfNeeded();await page.waitForSelector('#sponsor iframe');
    const pos=await page.evaluate(()=>{
      const rect=q=>document.querySelector(q).getBoundingClientRect();
      return [rect('.result-buttons').bottom,rect('#sponsor iframe').top,rect('#sponsor iframe').bottom,rect('.comparison').top,document.documentElement.scrollWidth,innerWidth,rect('#sponsor iframe').top+scrollY];
    });
    assert.ok(pos[0]<=pos[1]&&pos[2]<=pos[3]&&pos[4]<=pos[5],JSON.stringify(pos));
    await page.waitForTimeout(220);
    assert.equal(ads.length,1);assert.ok(ads[0].endsWith('4f28964275f43ecf3e111381d717e0e0'));
    // The same story again: no new draw, leftover text is sent, and it is compared with the last try.
    const deck=()=>page.evaluate(()=>JSON.stringify(Object.entries(localStorage).filter(([k])=>k.includes('shuffle'))));
    const drawn=await deck(),opening=await page.locator('#script li').first().textContent(),whole=await page.evaluate(()=>scriptText());
    assert.equal(await page.isVisible('#delta'),false);
    await page.locator('#retry').tap();await page.waitForSelector('#send:enabled');
    assert.equal(await deck(),drawn);
    await page.evaluate(()=>news.currentTime=2.5);await page.waitForFunction(()=>!news.seeking&&news.currentTime>2.5);
    await page.fill('#draft',opening);await page.locator('#send').tap();
    await page.waitForSelector('#hitBadge:not(.none)');
    assert.ok(await page.locator('#captionOutput .hit').count());
    const inside=await page.evaluate(()=>{const a=hitBadge.getBoundingClientRect(),b=tv.getBoundingClientRect();return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom;});
    assert.ok(inside,'badge inside the picture');
    await page.evaluate(()=>news.currentTime=32);await page.waitForFunction(()=>!news.seeking);
    await page.fill('#draft',opening);
    await page.waitForSelector('#results:visible');
    assert.equal(await page.evaluate(()=>scriptText()),whole);
    assert.equal(await page.isVisible('#delta'),true);
    assert.ok(await page.locator('#script .hit').count());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
    console.log('PASS',engine,code,width,'ad top',pos[6],'cues',tones.map(v=>Math.round(v[0]-tones[0][0])));
  }catch(e){
    console.error('FAIL',engine,code,e.message,errors,await page.evaluate(()=>[document.body.className,location.href,document.body.innerText.slice(-260)]).catch(()=>[]));
    process.exitCode=1;
  }finally{await page.close();}
}
(async()=>{
for(const engine of (process.env.ENGINE||'webkit,chromium').split(',')){
  const b=await pw[engine].launch({executablePath:process.env[engine.toUpperCase()+'_PATH']||undefined});
  try{for(const [i,code] of codes.entries())await test(b,engine,code,i);}
  finally{await b.close();}
}
})();
