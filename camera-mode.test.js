const test = require('node:test');
const assert = require('node:assert/strict');
const tune = require('./camera-mode');
const instant = async () => {};
function simulate(mode) {
  const calls=[];
  let current={width:1080,height:1920,frameRate:30};
  return {
    calls,
    getSettings:()=>current,
    async applyConstraints(c) {
      const w=c.width?.exact, h=c.height?.exact;
      const hz=c.frameRate.ideal;
      calls.push([w,h,hz]);
      if (mode==='portrait' && w>h) throw Error();
      if (w) current={width:w,height:h,frameRate:30};
      else if (mode==='hd'||(mode!=='fallback' && Math.min(current.width,current.height)===2160))
        current.frameRate=hz;
    }
  };
}
test('Частота без размеров сохраняет Full HD, если камера позволяет',async()=>{
  const t=simulate('hd');
  await tune(t,()=>true,instant);
  assert.deepEqual(t.calls,[[undefined,undefined,60]]);
  assert.equal(t.getSettings().frameRate,60);
});
for (const mode of ['4k','portrait']) test('После 4K / 30 и совместного запроса повторяется только частота — '+mode,async()=>{
  const t=simulate(mode);
  await tune(t,()=>true,instant);
  assert.deepEqual(t.calls.at(-1),[undefined,undefined,60]);
  assert.equal(t.getSettings().frameRate,60);
  assert.equal(Math.min(t.getSettings().width,t.getSettings().height),2160);
});
test('Если все попытки дают 30, вернуться на Full HD',async()=>{
  const t=simulate('fallback');
  await tune(t,()=>true,instant);
  assert.deepEqual(t.getSettings(),{width:1920,height:1080,frameRate:30});
});
test('После закрытия камеры не делать новых запросов',async()=>{
  const t=simulate('4k');
  let active=true;
  await tune(t,()=>active,async()=>{active=false});
  assert.equal(t.calls.length,1);
});
test('Не трогать уже активные 60',async()=>{
  const t=simulate('hd');
  t.getSettings().frameRate=60;
  await tune(t,()=>true,instant);
  assert.equal(t.calls.length,0);
});
