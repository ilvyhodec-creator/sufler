// node --test cadence.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const smooth = require('./cadence');
const word = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
function box(name,...fields) {
  const body = Buffer.concat(fields.map(x=>typeof x==='number'?word(x):x));
  return Buffer.concat([word(body.length+8),Buffer.from(name),body]);
}
function fixture(step, gap=0) {
  const moov = box('moov',box('mvex'),box('trak',box('tkhd',0,0,0,2),
    box('mdia',box('mdhd',0,0,0,600),box('hdlr',0,0,Buffer.from('vide')))));
  function fragment(start, delta) {
    return box('moof',box('traf',box('tfhd',0x20008,2,step),
      box('tfdt',0, start),box('trun',256,2,step+delta,step-delta),
      box('trun',0,28)));
  }
  return new Blob([moov,fragment(5,0),box('mdat',1,2),fragment(5+30*step+gap,0),box('mdat',3)]);
}
for (const fps of [30,60]) test('Ровные '+fps+' и сохранение байтов вне временных меток',async()=>{
  const step = 600/fps;
  const bytes = Buffer.from(await fixture(step,3).arrayBuffer());
  const offset = bytes.indexOf('trun')+12;
  bytes.writeUInt32BE(1,offset);
  bytes.writeUInt32BE(step*2-1,offset+4);
  const result=await smooth(new Blob([bytes]));
  assert.equal(result.label,fps+' кадр/с · ровный ритм');
  assert.deepEqual(Buffer.from(await result.blob.arrayBuffer()),Buffer.from(await fixture(step).arrayBuffer()));
});
test('При скачке в 100 мс оставляем исходник',async()=>{
  const input=fixture(20,60);
  assert.equal((await smooth(input)).blob,input);
});
test('Неизвестный контейнер отклонён',async()=>{
  await assert.rejects(smooth(new Blob([box('xxxx')])));
});

function overlap(gap=-1, last=0xffffffff) {
  const track=box('trak',box('tkhd',0,0,0,2),
    box('mdia',box('mdhd',0,0,0,600),box('hdlr',0,0,Buffer.from('vide'))));
  const fragment=(t,d)=>box('moof',box('traf',box('tfhd',0x20008,2,10),
    box('tfdt',0,t),box('trun',0,29),box('trun',256,1,d)));
  return new Blob([box('moov',box('mvex'),track),fragment(26,last),fragment(316+gap,10)]);
}
test('Исправляем подтверждённый сдвиг −1/600 с между фрагментами',async()=>{
  const result=await smooth(overlap());
  assert.equal(result.label,'60 кадр/с · ровный ритм');
  assert.deepEqual(await result.blob.arrayBuffer(),await overlap(10,10).arrayBuffer());
});
test('Другие сдвиги и неподтверждённое переполнение отклоняются',async()=>{
  for (const input of [overlap(-2),overlap(-1,10),overlap(10)])
    await assert.rejects(smooth(input));
});
