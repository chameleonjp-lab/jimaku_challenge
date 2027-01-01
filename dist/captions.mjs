import {dict,credit,lang} from './locale.mjs?v=10';
import {cuts} from './cuts.mjs';
import {END,HOLD} from './rounds.mjs';
export const FPS=25, WIDTH=640, HEIGHT=360;
const lastFrame=FPS*END-1;
const fonts='"Hiragino Sans","Yu Gothic","Noto Sans CJK JP",sans-serif';

// Submissions are measured on the movie clock. A send in the final 40 ms
// still needs one frame. Preserve both pieces if they share a frame.
export function captionTrack(sent){
  const track=[];
  for(const {time,text} of sent){
    if(!Number.isFinite(time)||time<0||time>=END||!text.trim())continue;
    const frame=Math.max(0,Math.min(lastFrame,Math.ceil(time*FPS-1e-6)));
    const line=text.trim().replace(/\s+/gu,' ');
    if(track.at(-1)?.frame===frame)track.at(-1).text+=' '+line;
    else track.push({frame,text:line});
  }
  return track;
}

export function fitText(ctx,text){
  const chars=typeof Intl.Segmenter==='function'
    ?Array.from(new Intl.Segmenter(lang,{granularity:'grapheme'}).segment(text),x=>x.segment)
    :Array.from(text);
  for(const size of [26,24,22,20,18,16,14,12,10,9,8,7,6]){
    ctx.font='bold '+size+'px '+fonts;
    let line='';
    const rows=[];
    for(const c of chars){
      const next=ctx.measureText(line+c).width;
      if(next>WIDTH-56&&line){rows.push(line);line='';}
      line+=c;
    }
    if(line)rows.push(line);
    const height=Math.ceil(size*1.3);
    if(rows.length*height<=(size>=12?150:HEIGHT-80)||size===6)return {size,height,rows};
  }
}

export function createPainter(id,sent){
  const canvas=document.createElement('canvas');
  canvas.width=WIDTH;canvas.height=HEIGHT;
  const ctx=canvas.getContext('2d',{alpha:false});
  const track=captionTrack(sent);
  let shown,layout;
  // Paint only the latest submitted text. Neither the answer nor the draft
  // enters this module, and no webpage is captured.
  function paint(frameSource,t){
    if(frameSource.draw)frameSource.draw(ctx,0,0,WIDTH,HEIGHT);
    else ctx.drawImage(frameSource,0,0,WIDTH,HEIGHT);
    const frame=Math.min(lastFrame,Math.round(t*FPS));
    let active;
    for(const cue of track){if(cue.frame>frame)break;active=cue;}
    if(active!==shown){
      shown=active;
      layout=shown?fitText(ctx,shown.text):null;
    }
    ctx.textBaseline='middle';ctx.textAlign='left';ctx.font='bold 16px '+fonts;
    const brand=dict.fiction||'フィクションNEWS';
    const brandWidth=Math.ceil(ctx.measureText(brand).width)+22;
    ctx.fillStyle='#e62c40';ctx.fillRect(12,12,brandWidth+4,30);
    ctx.fillStyle='#f7faff';ctx.fillRect(16,12,brandWidth,30);
    ctx.fillStyle='#112535';ctx.fillText(brand,27,28);
    const insert=cuts[id].some(([a,b])=>t>=a&&t<b);
    const note=insert?(dict.video||'イメージ映像'):t>=HOLD?credit(lang):'';
    if(note){
      ctx.font='bold 14px '+fonts;
      const w=Math.ceil(ctx.measureText(note).width)+20;
      ctx.fillStyle='rgba(4,15,28,.86)';ctx.fillRect(WIDTH-12-w,12,w,30);
      ctx.fillStyle='#fff';ctx.fillText(note,WIDTH-2-w,28);
    }
    if(layout){
      const {height,size,rows}=layout;
      const y=HEIGHT-14-rows.length*height-14;
      ctx.fillStyle='rgba(5,12,24,.90)';ctx.fillRect(12,y,WIDTH-24,HEIGHT-14-y);
      ctx.font='bold '+size+'px '+fonts;
      ctx.textAlign='center';ctx.fillStyle='#fff';
      rows.forEach((line,i)=>ctx.fillText(line,WIDTH/2,y+8+height*(i+.5),WIDTH-50));
    }
    return canvas;
  }
  return {canvas,paint};
}
