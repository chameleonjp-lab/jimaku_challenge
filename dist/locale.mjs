export const languages={
  ja:'日本語',en:'English',es:'Español','pt-BR':'Português','zh-CN':'简体中文','zh-TW':'繁體中文',
  fr:'Français',de:'Deutsch',it:'Italiano',ko:'한국어',ru:'Русский',id:'Indonesia',tr:'Türkçe',vi:'Tiếng Việt',th:'ไทย'
};
export function canonical(value){
  const v=String(value||'').replaceAll('_','-').toLowerCase();
  if(/^zh(-|$)/.test(v))return /-(hant|tw|hk|mo)(-|$)/.test(v)?'zh-TW':'zh-CN';
  if(/^pt(-|$)/.test(v))return 'pt-BR';
  const base=v.split('-')[0];
  return Object.hasOwn(languages,base)?base:null;
}
const names={en:'LJ Speech',es:'SHARVARD',fr:'SIWIS',it:'Paola',de:'Kerstin','zh-TW':'Chaowen','zh-CN':'Chaowen','pt-BR':'Cadu',ru:'Natasha',vi:'VAIS 1000'};
export function credit(lang){
  if(lang==='ja')return 'VOICEVOX Nemo（女声1）';
  if(lang==='th')return 'MakHamTTS';
  return names[lang]?'Piper · '+names[lang]:'eSpeak NG';
}
export let lang='ja',dict={};
export const t=(key,n)=>dict[key].replace('{n}',String(n));
export const storageKey='caption.lang.v1';
export function initialLanguage(){
  let saved;
  try{saved=localStorage.getItem(storageKey);}catch{}
  return canonical(new URLSearchParams(location.search).get('lang'))||canonical(saved)||'ja';
}
export async function getJSON(url,signal){
  const r=await fetch(url,{signal,mode:'same-origin'});
  if(!r.ok)throw Error('Missing '+url);
  return r.json();
}
export function applyLanguage(code,strings){
  lang=code;dict=strings;
  const $=id=>document.getElementById(id);
  const titles={'.brand b':'title','.news-label':'fiction','.standby':'standby','.breaking':'breaking','.preview-head':'random',
    '.hero .eyebrow':'duration','.hero h1':'hero','.hero p':'tip','#start b':'start','#checkVoice span':'sample',
    'summary':'help','details p:first-of-type':'how','details p:last-of-type':'rules','#quit':'quit','#resume':'resume',
    '.editor label':'input','#send':'send','.log h2':'history','.game-note':'last','.result-head .eyebrow':'ended',
    '#storyTitle':'score','#makeMovie':'make','#cancelMovie':'cancel','#saveMovie':'save','#shareMovie':'share',
    '#next':'next','#retry':'retry','#soundOn':'soundOn','.sound-row label span':'chime','#answerTitle':'script',
    '.legend .hit':'got','.legend .miss':'missed','#detailTitle':'detail','#back':'home','.comparison h2':'yours','#fictionNote':'disclaimer'};
  document.documentElement.lang=code;
  document.title=t('title')+'｜'+(code==='ja'?'カメレオンJPの実験場':'Chameleon JP');
  document.querySelector('.brand small').textContent=code==='ja'?'カメレオンJPの実験場':'Chameleon JP';
  for(const [selector,key] of Object.entries(titles))
    document.querySelectorAll(selector).forEach(el=>el.textContent=t(key));
  for(const [id,key] of Object.entries({timer:'left',captionOutput:'waiting',exportPanel:'movie',movieProgress:'progress',moviePreview:'preview',sponsor:'ad'}))
    $(id).setAttribute('aria-label',t(key));
  $('voiceCredit').textContent=t('voice')+' · '+credit(code);
  $('draft').lang=code;$('draft').placeholder=t('type');
  $('kana').hidden=code!=='ja';
  document.querySelector('.home-tv img').alt=t('studio');
  document.querySelector('#start span').textContent=code==='ja'?'33秒':'33 s';
}
