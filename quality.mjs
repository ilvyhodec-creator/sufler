export function outputSize(w,h){
  const factor=Math.min(1,1920/Math.max(w,h),1080/Math.min(w,h));
  return [w,h].map(n=>2*Math.round(n*factor/2));
}

// Safari's AVC baseline output has no VUI. Never override an explicit SPS.
function noVui(sps){
  if((sps[0]&31)!==7 || sps[1]!==66)return false;
  const bytes=sps.filter((v,i)=>!(v===3&&sps[i-1]===0&&sps[i-2]===0));
  let pos=32;
  const bit=()=>{
    if(pos>=bytes.length*8)throw Error('SPS');
    return (bytes[pos>>3]>>(7-(pos++&7)))&1;
  };
  function ue(){
    let zeros=0,value=1;
    while(!bit())if(++zeros>24)throw Error('invalid code');
    while(zeros--)value=value*2+bit();
    return value-1;
  }
  ue();ue();
  const order=ue();
  if(order===0)ue();
  else if(order!==2)return false;
  ue();bit();ue();ue();
  if(!bit())bit();
  bit();
  if(bit()){ue();ue();ue();ue()}
  return bit()===0;
}

// Only inspect the initial avc1 sample entry of our own fragmented MP4.
export async function rangeOffset(blob){
  const bytes=new Uint8Array(await blob.slice(0,65536).arrayBuffer());
  const view=new DataView(bytes.buffer);
  const id=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  for(let i=4;i+90<bytes.length;i++){
    if(id(i)!=='avc1')continue;
    const end=i-4+view.getUint32(i-4);
    if(end>bytes.length||end<i+90)continue;
    let safe=false,flag=-1;
    for(let j=i+82;j+8<=end;){
      const len=view.getUint32(j);
      if(len<8||j+len>end)break;
      if(id(j+4)==='avcC'&&len>=17&&bytes[j+13]===225){
        const n=view.getUint16(j+14);
        if(n+16<=len)safe=noVui(bytes.subarray(j+16,j+16+n));
      }
      if(id(j+4)==='colr'&&len===19&&id(j+8)==='nclx'&&
         view.getUint16(j+16)===1&&bytes[j+18]===128)flag=j+18;
      j+=len;
    }
    if(safe&&flag>=0)return flag;
  }
  return -1;
}

export function reference(ctx){
  const {width:w,height:h}=ctx.canvas;
  const rgba=ctx.getImageData(0,0,w,h).data,points=[];
  for(let y=12;y<h;y+=24)for(let x=12;x<w;x+=24){
    const i=(y*w+x)*4;
    points.push([x,y,.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2]]);
  }
  return points;
}
export function limited(points,data,{offset,stride}){
  let sx=0,sy=0,xx=0,xy=0,err=0;
  for(const [x,y,a] of points){
    const b=data[offset+y*stride+x];
    sx+=a;sy+=b;xx+=a*a;xy+=a*b;
    err+=Math.abs(b-(16+a*219/255));
  }
  const n=points.length,variance=xx/n-(sx/n)**2;
  const slope=(xy/n-sx*sy/n/n)/variance,base=(sy-slope*sx)/n;
  return variance>225&&slope>.82&&slope<.90&&base>11&&base<21&&err/n<5;
}
export async function correctRange(blob,sink,refs){
  const flag=await rangeOffset(blob);
  if(flag<0||refs.length<3)return blob;
  let i=0;
  for await(const sample of sink.samples()){
    try{
      if(!['NV12','I420','I422','I444'].includes(sample.format))return blob;
      const data=new Uint8Array(sample.allocationSize());
      const [y]=await sample.copyTo(data);
      if(!limited(refs[i],data,y))return blob;
      if(++i===refs.length)
        return new Blob([blob.slice(0,flag),new Uint8Array([0]),blob.slice(flag+1)],{type:blob.type});
    }finally{sample.close()}
  }
  return blob;
}
