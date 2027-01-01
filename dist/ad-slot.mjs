// Keep these two synchronous tags verbatim. No text from the player, storage
// or URL is interpolated into the ad document.
const desktop={width:728,height:90,tag:`<!-- admax -->
<script src="https://adm.shinobi.jp/s/b9305031b6479e54f05b328d5f466ea6"></script>
<!-- admax -->`};
const phone={width:320,height:50,tag:`<!-- admax -->
<script src="https://adm.shinobi.jp/s/4f28964275f43ecf3e111381d717e0e0"></script>
<!-- admax -->`};

export function bannerFor({screen,mobile,width,typing,keyboard}){
  if(screen!=='game'&&screen!=='results')return null;
  if(keyboard||(mobile&&screen==='game'&&typing))return null;
  const banner=mobile?phone:desktop;
  return width>=banner.width?banner:null;
}

// AdMax writes to a blank child document. Only the wrapper and its own
// children share an origin. A direct srcdoc with allow-same-origin would
// expose the game document and its storage to third-party scripts.
function adDocument(tag){
  const layout='<style>html,body{margin:0;overflow:hidden}iframe{border:0;display:block}</style>';
  const content=`<!doctype html><meta charset="utf-8">${layout}<body>
    <script>
      // The isolated document has no cookies. Some engines throw even on
      // a read. Keep it stateless and report an empty cookie string there.
      try{void document.cookie;}catch(e){
        if(e.name==='SecurityError'){
          try{Object.defineProperty(document,'cookie',{get(){return ''},set(){}});}catch{}
        }
      }
      addEventListener('error',event=>{
        if(event.target.matches?.('script[src^="https://adm.shinobi.jp/s/"]'))parent.unavailable();
      },true);
      // A sized div, tracking pixel or blank child is not a filled ad.
      // Leave inaccessible external frames alone. Never read ad text into
      // the game or report anything except an empty slot.
      function filled(doc,depth=0){
        if(depth>4||!doc.body||doc.readyState!=='complete')return true;
        if(doc.body.innerText.trim())return true;
        for(const el of doc.querySelectorAll('body,body *')){
          const r=el.getBoundingClientRect();
          if(r.width<36||r.height<18)continue;
          const style=doc.defaultView.getComputedStyle(el);
          if(style.visibility!=='visible'||Number(style.opacity)===0)continue;
          if(style.backgroundImage!=='none'||el.matches('video,canvas,svg,object,embed'))return true;
          if(el.tagName==='IMG'&&(!el.complete||el.naturalWidth>1))return true;
          if(el.tagName==='IFRAME'){
            try{
              if(!el.contentDocument||filled(el.contentDocument,depth+1))return true;
            }catch{return true}
          }
        }
        return false;
      }
      addEventListener('load',()=>{
        setTimeout(()=>{
          if(!filled(document))parent.unavailable();
        },15000);
      },{once:true});
    </script>${tag}`;
  // The extra srcdoc inherits the HTTPS base for protocol-relative assets.
  const wrapper=`<!doctype html><meta charset="utf-8"><base href="https://chameleonjp.com/">${layout}
    <script>function unavailable(){parent.postMessage('jimaku:ad-empty','https://chameleonjp.com')}</script>
    <body><iframe title="AdMax" style="width:100vw;height:100vh" srcdoc="${content.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>`;
  return 'data:text/html;charset=utf-8,'+encodeURIComponent(wrapper);
}

function reserve(slot,banner){
  slot.hidden=!banner;
  if(!banner)return;
  slot.style.setProperty('--banner-width',banner.width+'px');
  slot.style.setProperty('--banner-height',banner.height+'px');
}

export function mountBanner(slot,banner){
  reserve(slot,banner);
  if(!banner)return;
  const label=slot.getAttribute('aria-label')||'広告';
  if(slot.firstElementChild){
    slot.firstElementChild.title=label;
    return;
  }
  const frame=document.createElement('iframe');
  frame.title=label;
  frame.width=banner.width;frame.height=banner.height;
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.allow="camera 'none'; microphone 'none'; geolocation 'none'; display-capture 'none'; payment 'none'";
  frame.referrerPolicy='strict-origin';
  frame.src=adDocument(banner.tag);
  slot.append(frame);
}

export function initBanner(){
  if(location.origin!=='https://chameleonjp.com'||!/^\/jimaku_challenge\/(?:index\.html)?$/.test(location.pathname)||window.top!==window)return;
  const slot=document.getElementById('sponsor');
  if(!slot||slot.dataset.initialized)return;
  slot.dataset.initialized='true';
  const draft=document.getElementById('draft');
  const game=document.getElementById('game'),results=document.getElementById('results');
  const mobile=navigator.userAgentData?.mobile===true||/iPhone|iPod|iPad|Android|Mobile/i.test(navigator.userAgent)||
    (navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));
  const view=window.visualViewport;
  const sending=new Set();
  let previous='home',failed=false,blurDelay=0,pending=null;

  function stopWaiting(){
    pending?.disconnect();
    pending=null;
  }
  function refresh(){
    const screen=!game.hidden?'game':!results.hidden?'results':'home';
    if(previous!==screen){
      sending.clear();
      stopWaiting();
      if(screen==='home'||screen==='game'){
        // One request at most per round. Never retry on focus, orientation
        // or visibility changes. A new round may recover from a failed tag.
        slot.replaceChildren();
        failed=false;
      }
      previous=screen;
    }
    const width=document.documentElement.clientWidth;
    const keyboard=!!view&&Math.abs(view.scale-1)<0.02&&window.innerHeight-view.height>100;
    const typing=document.activeElement===draft||!!blurDelay||sending.size>0;
    const banner=failed||document.hidden?null:bannerFor({screen,mobile,width,typing,keyboard});
    if(!banner||slot.firstElementChild||!window.IntersectionObserver){
      stopWaiting();
      mountBanner(slot,banner);
      return;
    }
    reserve(slot,banner);
    if(pending)return;
    const watcher=new IntersectionObserver(entries=>{
      if(pending!==watcher||!entries.at(-1)?.isIntersecting)return;
      stopWaiting();
      if(!slot.hidden&&!document.hidden)mountBanner(slot,banner);
    });
    pending=watcher;
    watcher.observe(slot);
  }
  window.addEventListener('message',event=>{
    if(event.origin!=='null'||!event.source||event.source!==slot.firstElementChild?.contentWindow||
       event.data!=='jimaku:ad-empty')return;
    failed=true;
    slot.replaceChildren();
    refresh();
  });
  const observer=new MutationObserver(refresh);
  for(const el of [game,results])observer.observe(el,{attributeFilter:['hidden']});
  observer.observe(slot,{attributeFilter:['aria-label']});
  draft.addEventListener('focus',()=>{
    clearTimeout(blurDelay);blurDelay=0;
    refresh();
  });
  // Holding Send may blur the editor for longer than a normal tap during
  // composition. Keep the ad hidden until release, without cancelling input.
  document.getElementById('send').addEventListener('pointerdown',event=>{
    if(mobile&&slot.hidden)sending.add(event.pointerId);
  },true);
  function afterBlur(){
    clearTimeout(blurDelay);
    blurDelay=setTimeout(()=>{blurDelay=0;refresh();},350);
    refresh();
  }
  draft.addEventListener('blur',afterBlur);
  for(const type of ['pointerup','pointercancel']){
    window.addEventListener(type,event=>{
      if(sending.delete(event.pointerId))afterBlur();
    },true);
  }
  view?.addEventListener('resize',refresh);
  window.addEventListener('resize',refresh);
  document.addEventListener('visibilitychange',refresh);
  refresh();
}
