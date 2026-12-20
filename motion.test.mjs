import test from 'node:test';
import assert from 'node:assert/strict';
import {movement,corrections} from './motion.mjs';

test('Возвращает короткое смещение фона и не следует за центром кадра',()=>{
  const w=360,h=640,src=new Uint8Array(w*h),dest=src.slice();
  let seed=42;
  for(let i=0;i<src.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    src[i]=seed>>>24;
  }
  dest.set(src.subarray(0,src.length-2*w-4),2*w+4);
  for(let y=210;y<480;y++)dest.fill(128,y*w+60,y*w+300);
  const [x,y,r,lost]=movement(src,dest,w,h);
  assert.equal(lost,0);
  assert.ok(Math.abs(x-4)<.2 && Math.abs(y-2)<.2 && Math.abs(r)<.001);
});
test('Однотонный фон не вызывает выдуманного движения',()=>{
  const flat=new Uint8Array(360*640);
  assert.deepEqual(movement(flat,flat,360,640),[0,0,0,1]);
});
for(const fps of [30,60]) test('Сглаживание, поворот и границы кадра при '+fps,()=>{
  const steps=Array.from({length:400},(_,i)=>i>=150&&i<240?[40,10,.01,0]:[i%2?2:-2,0,0,0]);
  const out=corrections(steps,360,640,fps);
  assert.equal(out.length,steps.length);
  assert.ok(Math.abs(2+360*(out[101][0]-out[100][0]))<.2);
  assert.equal(Math.abs(out[200][0]),0);
  for(const [x,y,t,z] of out)for(const i of [-180,180])for(const j of [-320,320]){
    const u=i/z-x*360,v=j/z-y*640;
    assert.ok(Math.abs(u*Math.cos(t)+v*Math.sin(t))<180);
    assert.ok(Math.abs(v*Math.cos(t)-u*Math.sin(t))<320);
  }
});
test('Штатив без увеличения, слабое дрожание без скачков масштаба',()=>{
  const run=n=>corrections(Array.from({length:180},(_,i)=>[i%2?n:-n,0,0,0]),360,640,60);
  assert.equal(run(0)[0][3],1);
  const moves=run(2);
  assert.ok(moves.every(m=>m[3]===moves[0][3]&&m[3]>1&&m[3]<1.03));
});
