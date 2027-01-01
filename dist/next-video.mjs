import {draw} from './rounds.mjs';

export const videoPath=id=>'assets/news-'+id+'.mp4';

// After streaming, a browser may answer a plain request from the partial copy
// it kept for the player (206). Ask the server once for the complete file.
export async function fetchVideo(id,{signal}={}){
  const options={signal,mode:'same-origin'};
  const response=await fetch(videoPath(id),options);
  if(response.status!==206)return response;
  await response.body?.cancel().catch(()=>{});
  return fetch(videoPath(id),{...options,cache:'reload'});
}

// A preview of the next draw is never counted as a played round. Keep the
// entire draw, including its new shuffle when we cross the end of a deck.
export class NextVideo {
  constructor(ids){this.ids=ids;}

  async prepare(deck){
    this.clear();
    const slot=this.slot={basis:JSON.stringify(deck),round:draw(this.ids,deck)};
    try{
      slot.controller=new AbortController();
      const response=await fetch(videoPath(slot.round.last),{
        signal:slot.controller.signal, priority:'low', mode:'same-origin'
      });
      if(this.slot!==slot || slot.controller.signal.aborted)return;
      // Do not use partial responses, login pages or failed transfers as video.
      if(response.status!==200 || !/^video\/mp4(?:;|$)/i.test(response.headers.get('content-type')||'')){
        slot.controller.abort();
        return;
      }
      const data=await response.blob();
      if(this.slot===slot && !slot.controller.signal.aborted && data.size>0)slot.data=data;
    }catch{
      // Loading the next file is optional. The regular player can still stream it.
    }finally{
      slot.controller=null;
    }
  }

  stopDownload(){this.slot?.controller?.abort();}
  clear(){
    this.stopDownload();
    this.slot=null;
  }

  take(deck){
    const slot=this.slot;
    this.clear();
    // The saved order can change in a different tab. Never play the wrong clip.
    if(slot && slot.basis===JSON.stringify(deck))return {round:slot.round,data:slot.data};
    return {round:draw(this.ids,deck)};
  }
}
