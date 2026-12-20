import test from 'node:test';
import assert from 'node:assert/strict';
import {outputSize,correctRange,rangeOffset} from './quality.mjs';

test('4K в Full HD в обеих ориентациях без увеличения меньшего видео',()=>{
  assert.deepEqual(outputSize(2160,3840),[1080,1920]);
  assert.deepEqual(outputSize(3840,2160),[1920,1080]);
  assert.deepEqual(outputSize(720,1280),[720,1280]);
  assert.deepEqual(outputSize(2160,2880),[1080,1440]);
});
const entry=Buffer.alloc(86);
const avc=Buffer.from('000000226176634301420028ffe1000b27420028ab402201e3cba001000428ce3c80','hex');
const colr=Buffer.from('00000013636f6c726e636c780001000d000180','hex');
entry.writeUInt32BE(86+avc.length+colr.length);
entry.write('avc1',4);
const blob=new Blob([entry,avc,colr],{type:'video/mp4'});
const points=Array.from({length:256},(_,x)=>[x,0,x]);
const sample=compressed=>({
  format:'NV12',allocationSize:()=>256,close(){},
  copyTo(data){
    points.forEach(([x])=>data[x]=compressed?Math.round(16+219*x/255):x);
    return [{offset:0,stride:256}];
  }
});
test('Метка меняется ровно на один байт только при согласии трёх кадров',async()=>{
  for(const pattern of [[true,true,true],[true,false,true],[false,false,false]]){
    const result=await correctRange(blob,{samples:()=>pattern.map(sample)},Array(3).fill(points));
    if(!pattern.every(Boolean)){assert.equal(result,blob);continue}
    const expected=Buffer.from(await blob.arrayBuffer());
    expected[expected.length-1]=0;
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),expected);
    assert.equal(await rangeOffset(result),-1);
  }
});
test('Чужие форматы и явный VUI не меняются',async()=>{
  const other=Buffer.from(avc);
  other[26]|=64;
  assert.equal(await rangeOffset(new Blob([entry,other,colr])),-1);
  assert.equal(await rangeOffset(new Blob([colr])),-1);
});
