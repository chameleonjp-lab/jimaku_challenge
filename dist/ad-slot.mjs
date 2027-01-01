// The supplied tags write a nested banner document synchronously. Run them
// in a dedicated layout frame. It shares the page origin, like a direct tag.
// Never interpolate user input, storage, route parameters or subtitle data.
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

export function mountBanner(slot,banner){
  slot.hidden=!banner;
  if(!banner||slot.firstElementChild)return;
  const frame=document.createElement('iframe');
  frame.title='広告';
  frame.width=banner.width;frame.height=banner.height;
  // Without same-origin access AdMax cannot populate its own child frame.
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.allow="camera 'none'; microphone 'none'; geolocation 'none'; display-capture 'none'; payment 'none'";
  frame.referrerPolicy='strict-origin-when-cross-origin';
  frame.srcdoc='<!doctype html><html lang="ja"><meta charset="utf-8"><style>html,body{margin:0;padding:0;font-size:0}</style><body>'+banner.tag+'</body></html>';
  slot.append(frame);
}

export function initBanner(){
  if(location.origin!=='https://chameleonjp.com'||window.top!==window)return;
  const slot=document.getElementById('sponsor');
  const draft=document.getElementById('draft');
  const game=document.getElementById('game'),results=document.getElementById('results');
  const mobile=navigator.userAgentData?.mobile===true||/iPhone|iPod|iPad|Android|Mobile/i.test(navigator.userAgent)||
    (navigator.maxTouchPoints>1&&/Macintosh/.test(navigator.userAgent));
  const view=window.visualViewport;
  function refresh(){
    const screen=!game.hidden?'game':!results.hidden?'results':'home';
    const width=document.documentElement.clientWidth;
    const keyboard=!!view&&view.scale===1&&window.innerHeight-view.height>100;
    mountBanner(slot,bannerFor({screen,mobile,width,typing:document.activeElement===draft,keyboard}));
  }
  const observer=new MutationObserver(refresh);
  for(const el of [game,results])observer.observe(el,{attributeFilter:['hidden']});
  draft.addEventListener('focus',refresh);
  draft.addEventListener('blur',()=>queueMicrotask(refresh));
  view?.addEventListener('resize',refresh);
  window.addEventListener('resize',refresh);
  refresh();
}
