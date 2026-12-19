import {Input, BlobSource, MP4, Output, Mp4OutputFormat, StreamTarget, VideoSampleSink,
  CanvasSource, EncodedAudioPacketSource, EncodedPacketSink} from './vendor/mediabunny-1.66.8.mjs';
import {movement,corrections} from './motion.mjs';

function canvas(w,h,read=false){
  const el=document.createElement('canvas');
  el.width=w;el.height=h;
  const ctx=el.getContext('2d',{alpha:false,willReadFrequently:read});
  if(!ctx) throw Error('canvas');
  return ctx;
}
const open=blob=>new Input({source:new BlobSource(blob),formats:[MP4]});
export async function processTake(blob,{stable,mirror,signal,progress}){
  if(!stable&&!mirror)return blob;
  const input=open(blob);
  let out,ctx,thumb,check;
  function guard(){if(signal.aborted) throw Error('cancelled')}
  const abort=()=>{input.dispose();if(out?.state==='started')out.cancel().catch(()=>{})};
  signal.addEventListener('abort',abort,{once:true});
  try{
    guard();
    const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
    const width=await v.getDisplayWidth(),height=await v.getDisplayHeight();
    const start=await v.getFirstTimestamp(),end=await v.computeDuration();
    const span=end-start;
    if(!(span>0)||!a||await a.getCodec()!=='aac')throw Error('track');
    const sink=new VideoSampleSink(v);
    let transforms;
    if(stable){
      const ratio=360/Math.min(width,height),w=Math.round(width*ratio),h=Math.round(height*ratio);
      thumb=canvas(w,h,true);
      let prev;
      const steps=[];
      for await(const frame of sink.samples()){
        try{
          guard();
          frame.draw(thumb,0,0,w,h);
          const data=thumb.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
          for(let k=0;k<gray.length;k++)gray[k]=data[4*k+1];
          steps.push(prev?movement(prev,gray,w,h):[0,0,0,0]);
          prev=gray;
          progress('Анализ движения',.4*(frame.timestamp-start)/span);
        }finally{frame.close()}
      }
      if(!steps.length)throw Error('empty');
      transforms=corrections(steps,w,h,steps.length/span);
    }
    guard();
    ctx=canvas(width,height);
    const parts=[];
    let written=0;
    const target=new StreamTarget(new WritableStream({write({data,position}){
      if(position!==written)throw Error('non-sequential output');
      parts.push(new Blob([data]));written+=data.byteLength;
    }}));
    out=new Output({format:new Mp4OutputFormat({fastStart:'fragmented'}),target});
    const video=new CanvasSource(ctx.canvas,{codec:'avc',bitrate:width*height>3000000?30000000:10000000,keyFrameInterval:2});
    const audio=new EncodedAudioPacketSource('aac');
    out.addVideoTrack(video);out.addAudioTrack(audio);
    await out.start();
    async function copyAudio(){
      const config=await a.getDecoderConfig();
      for await(const packet of new EncodedPacketSink(a).packets()){
        guard();await audio.add(packet,{decoderConfig:config});
      }
      audio.close();
    }
    let count=0;
    async function render(){
      for await(const frame of sink.samples()){
        try{
          guard();
          const [dx,dy,t,z]=stable?transforms[count]:[0,0,0,1];
          ctx.setTransform(mirror?-1:1,0,0,1,width/2,height/2);
          ctx.scale(z,z);ctx.translate(dx*width,dy*height);ctx.rotate(t);
          frame.draw(ctx,-width/2,-height/2,width,height);
          ctx.resetTransform();
          await video.add(frame.timestamp,frame.duration);
          count++;
          progress('Подготовка видео',(stable ? .4 : 0)+(stable ? .6 : 1)*(frame.timestamp-start)/span);
        }finally{frame.close()}
      }
      video.close();
    }
    await Promise.all([copyAudio(),render()]);
    await out.finalize();
    guard();
    const result=new Blob(parts,{type:'video/mp4'});
    check=open(result);
    const track=await check.getPrimaryVideoTrack(),sound=await check.getPrimaryAudioTrack();
    if(!track||!sound||!count||(stable&&count!==transforms.length)||
      (await v.computePacketStats()).packetCount!==count||
      (await track.computePacketStats()).packetCount!==count||
      Math.abs(await track.getFirstTimestamp()-start)>.002||
      Math.abs(await sound.getFirstTimestamp()-await a.getFirstTimestamp())>.002||
      Math.abs(await track.computeDuration()-end)>.05||
      Math.abs(await sound.computeDuration()-await a.computeDuration())>.05)throw Error('incomplete');
    return result;
  }finally{
    signal.removeEventListener('abort',abort);
    abort();check?.dispose();
    if(ctx)ctx.canvas.width=0;
    if(thumb)thumb.canvas.width=0;
  }
}
