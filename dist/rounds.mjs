// One pass contains every story once. Do not let a reload repeat the same draw.
export function draw(ids,previous={},random=Math.random){
  const {last,rest}=previous??{};
  let deck=Array.isArray(rest)&&rest.length<ids.length&&ids.includes(last)&&
    !rest.includes(last)&&rest.every(x=>ids.includes(x))&&new Set(rest).size===rest.length ? [...rest] : [];
  if(!deck.length){
    deck=[...ids];
    for(let i=deck.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [deck[i],deck[j]]=[deck[j],deck[i]];
    }
    if(deck.length>1&&deck[0]===last){
      const j=1+Math.floor(random()*(deck.length-1));
      [deck[0],deck[j]]=[deck[j],deck[0]];
    }
  }
  return {last:deck.shift(),rest:deck};
}
export const END=33, HOLD=30;
export function phase(t){return t>=END?'ended':t>=HOLD?'hold':'news';}
export function maySend(state,video,t){
  return state==='live'&&!video.paused&&!video.ended&&t>=0&&t<END;
}
