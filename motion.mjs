// Track high-contrast background patches; reject foreground motion with a
// robust rigid fit. Coordinates are relative to the centre of the thumbnail.
const median = a => a.sort((x,y)=>x-y)[a.length>>1];
export function movement(a,b,w,h) {
  const points=[];
  const stride=23;
  for(let j=24;j<h-24;j+=stride) for(let i=24;i<w-24;i+=stride){
    if(j>h*.25 && (j>h*.55 || (i>w*.095 && i<w*.905)))continue;
    let x,y,best=0;
    for(let yy=j;yy<Math.min(j+stride,h-24);yy+=3)
      for(let xx=i;xx<Math.min(i+stride,w-24);xx+=3){
        const k=xx+yy*w;
        const gx=Math.abs(a[k-2]-a[k+2]),gy=Math.abs(a[k-2*w]-a[k+2*w]);
        const score=Math.min(gx,gy)+.15*(gx+gy);
        if(score>best){x=xx;y=yy;best=score}
      }
    if(best<9)continue;
    const k=x+w*y;
    function cost(dx,dy){
      const offset=dy*w+dx;
      let sum=0;
      for(let r=k-3*w;r<=k+3*w;r+=w)
        for(let q=r-3;q<=r+3;q++)sum+=Math.abs(a[q]-b[q+offset]);
      return sum;
    }
    let u=0,v=0,err=cost(0,0);
    for(let dy=-12;dy<=12;dy+=2)for(let dx=-12;dx<=12;dx+=2){
      const e=cost(dx,dy)+.45*(dx*dx+dy*dy);
      if(e<err){u=dx;v=dy;err=e}
    }
    const u0=u,v0=v;
    for(let dy=v0-1;dy<=v0+1;dy++)for(let dx=u0-1;dx<=u0+1;dx++){
      const e=cost(dx,dy)+.45*(dx*dx+dy*dy);
      if(e<err){u=dx;v=dy;err=e}
    }
    if(err>1100)continue;
    // Subpixel Lucas–Kanade refinement on the same patch.
    let xx=0,xy=0,yy=0;
    for(let row=k-9*w;row<=k+9*w;row+=w)for(let q=row-9;q<=row+9;q++){
      const gx=(a[q+1]-a[q-1])*.5,gy=(a[q+w]-a[q-w])*.5;
      xx+=gx*gx;xy+=gx*gy;yy+=gy*gy;
    }
    const det=xx*yy-xy*xy;
    if(det<60*(xx+yy)||!det)continue;
    for(let iter=0;iter<6;iter++){
      const ix=Math.floor(u),iy=Math.floor(v),fx=u-ix,fy=v-iy,off=ix+iy*w;
      let ex=0,ey=0;
      for(let row=k-9*w;row<=k+9*w;row+=w)for(let q=row-9;q<=row+9;q++){
        const idx=q+off;
        const residual=a[q]-((1-fy)*((1-fx)*b[idx]+fx*b[idx+1])+fy*((1-fx)*b[idx+w]+fx*b[idx+w+1]));
        ex+=residual*(a[q+1]-a[q-1])*.5;
        ey+=residual*(a[q+w]-a[q-w])*.5;
      }
      const du=(yy*ex-xy*ey)/det,dv=(xx*ey-xy*ex)/det;
      u+=du;v+=dv;
      if(Math.abs(u)>13||Math.abs(v)>13||du*du+dv*dv<.0004)break;
    }
    if(Math.abs(u)<=13&&Math.abs(v)<=13)points.push([x-w/2,y-h/2,u,v]);
  }
  if(points.length<4)return [0,0,0,1];
  let dx=median(points.map(p=>p[2])),dy=median(points.map(p=>p[3])),angle=0;
  for(let pass=0;pass<2;pass++){
    const good=points.filter(([x,y,u,v])=>Math.hypot(u-dx+angle*y,v-dy-angle*x)<(pass ? .85 : 2.0));
    if(good.length<4||good.length<points.length*.25)return [0,0,0,1];
    const mean=k=>good.reduce((s,p)=>s+p[k],0)/good.length;
    const X=mean(0),Y=mean(1),U=mean(2),V=mean(3);
    let cross=0,norm=0;
    for(const [x,y,u,v] of good){
      cross+=(x-X)*(v-V)-(y-Y)*(u-U);
      norm+=(x-X)**2+(y-Y)**2;
    }
    angle=Math.min(.018,Math.max(-.018,cross/Math.max(1,norm)));
    dx=U+angle*Y;dy=V-angle*X;
  }
  return [dx,dy,angle,0];
}

export function corrections(steps,w,h,fps){
  const n=steps.length, zoom=1.095;
  const sigma=Math.min(13,Math.max(2,fps*.2)),radius=Math.ceil(3*sigma);
  const path=[],gain=[];
  let x=0,y=0,t=0;
  for(const [dx,dy,dt,lost] of steps){
    path.push([x+=dx,y+=dy,t+=dt]);
    const speed=Math.hypot(dx,dy)*fps/Math.min(w,h);
    gain.push(lost?0:Math.min(1,Math.max(0,(2.6-speed)/1.55)));
  }
  const at=i=>Math.max(0,Math.min(n-1,i));
  // Fade before fast pans. Do not try to lock a deliberate camera turn.
  const envelope=gain.map((_,i)=>{
    let limit=1;
    for(let j=-radius;j<=radius;j++)limit=Math.min(limit,gain[at(i+j)]+Math.abs(j)/sigma);
    return limit;
  });
  // Shorten the smoothing horizon around abrupt reversals instead of
  // clipping the transform against the edge of the crop for many frames.
  const fit=(p,i,window)=>{
    const radius=Math.ceil(3*window);
    let dx=0,dy=0,dt=0,s=0;
    for(let j=-radius;j<=radius;j++){
      const q=path[at(i+j)],weight=Math.exp(-.5*(j/window)**2);
      s+=weight;dx+=(q[0]-p[0])*weight;dy+=(q[1]-p[1])*weight;dt+=(q[2]-p[2])*weight;
    }
    dx/=s;dy/=s;dt/=s;
    const demand=Math.max((2*Math.abs(dx)+h*Math.abs(dt))/w,(2*Math.abs(dy)+w*Math.abs(dt))/h);
    return {dx,dy,dt,demand};
  };
  const room=1-1/zoom-.006;
  const windows=path.map((p,i)=>{
    let s=sigma;
    while(s>1 && fit(p,i,s).demand>room)s-=1;
    return Math.max(1,s);
  });
  const moves=path.map((p,i)=>{
    let window=sigma;
    for(let j=-radius;j<=radius;j++)window=Math.min(window,windows[at(i+j)]+Math.abs(j)*.85);
    const {dx,dy,dt,demand}=fit(p,i,window);
    const scale=envelope[i]*Math.min(1,room/Math.max(demand,1e-6));
    return [dx*scale/w,dy*scale/h,dt*scale];
  });
  // One crop per take prevents zoom pumping. Fit every inverse-rotated corner.
  let crop=1;
  for(const [x,y,a] of moves){
    const c=Math.cos(a),s=Math.sin(a);
    const u=2*Math.abs(c*x+s*y*h/w),v=2*Math.abs(c*y-s*x*w/h);
    crop=Math.max(crop,(Math.abs(c)+Math.abs(s)*h/w)/(1-u),
                       (Math.abs(c)+Math.abs(s)*w/h)/(1-v));
  }
  if(crop>1)crop=Math.min(zoom,crop+.002);
  return moves.map(m=>[...m,crop]);
}
