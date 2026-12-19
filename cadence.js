// Safari fragmented MP4. Only edit existing duration fields and decode times.
// Never load mdat into JS memory or change offsets, samples, or audio.
async function smoothTake(blob) {
  function check(ok) { if (!ok) throw Error('Unsupported MP4 timing'); }
  function typeAt(v, p) {
    return String.fromCharCode(...new Uint8Array(v.buffer, p, 4));
  }
  function boxes(v, start = 0, end = v.byteLength) {
    const out = [];
    for (let p = start; p < end;) {
      const n = v.getUint32(p);
      check(n >= 8 && p + n <= end);
      out.push({type: typeAt(v, p+4), pos:p+8, end:p+n});
      p += n;
    }
    return out;
  }
  function children(v, b, type) {
    return boxes(v, b.pos, b.end).filter(x => x.type === type);
  }
  function one(v, b, type) {
    const list = children(v, b, type);
    check(list.length === 1);
    return list[0];
  }
  let id, scale, first, last, count = 0, maxError = 0, pendingBoundary = false;
  const fragments = [], samples = [], parts = [];
  let copied = 0;
  for (let p = 0; p < blob.size;) {
    const header = new DataView(await blob.slice(p,p+16).arrayBuffer());
    const size = header.getUint32(0), type = typeAt(header,4);
    check(size >= 8 && p+size <= blob.size);
    check(['ftyp','moov','moof','mdat','free','styp'].includes(type));
    if (type === 'moov' || type === 'moof') {
      check(size < 8*1024*1024);
      const v = new DataView(await blob.slice(p,p+size).arrayBuffer());
      const root = boxes(v)[0];
      if (type === 'moov') {
        check(!id && !children(v,root,'pssh').length);
        one(v,root,'mvex');
        for (const track of children(v,root,'trak')) {
          const media = one(v,track,'mdia');
          if (typeAt(v,one(v,media,'hdlr').pos+8) !== 'vide') continue;
          check(!id && !children(v,track,'edts').length);
          function field(box) {
            return v.getUint32(box.pos + (v.getUint8(box.pos) ? 20 : 12));
          }
          id = field(one(v,track,'tkhd'));
          scale = field(one(v,media,'mdhd'));
          check(id && scale >= 60);
        }
      } else {
        check(id);
        parts.push(blob.slice(copied,p),v.buffer);
        copied = p+size;
        for (const traf of children(v,root,'traf')) {
          const h = one(v,traf,'tfhd').pos;
          if (v.getUint32(h+4) !== id) continue;
          const flags = v.getUint32(h);
          check(!(flags & ~0x2003b));
          const def = flags & 8 ? h+8+(flags&1?8:0)+(flags&2?4:0) : null;
          const dt = one(v,traf,'tfdt').pos;
          const wide = v.getUint8(dt);
          check(wide <= 1);
          let time = wide ? Number(v.getBigUint64(dt+4)) : v.getUint32(dt+4);
          check(Number.isSafeInteger(time));
          if (!count) first = time;
          fragments.push({v,dt,wide,count,def});
          for (const run of children(v,traf,'trun')) {
            const f = v.getUint32(run.pos) & 0xffffff;
            check(!(f & ~0x705)); // no composition offsets or reordered video
            const n = v.getUint32(run.pos+4);
            check(n <= 500000-count);
            let at = run.pos+8+(f&1?4:0)+(f&4?4:0);
            const stride = (f&256?4:0)+(f&512?4:0)+(f&1024?4:0);
            check(at+n*stride === run.end);
            for (let i=0;i<n;i++,at+=stride) {
              const offset = f&256 ? at : def;
              check(offset !== null);
              const duration = v.getUint32(offset);
              // Safari may write -1 as UINT32_MAX on the last frame of a
              // fragment. Accept only an independently confirmed one-tick
              // overlap at the next video tfdt. Keep the global drift guard.
              if (pendingBoundary) {
                check(count === fragments[fragments.length-1].count && time === last-1);
              } else {
                check(!count || time >= last);
              }
              check(duration > 0);
              pendingBoundary = duration === 0xffffffff;
              if (pendingBoundary) check(scale === 600 && (f & 256) && i === n-1);
              samples.push({v,offset,time});
              last = time;
              time += duration;
              count++;
            }
          }
        }
      }
    }
    p += size;
  }
  check(!pendingBoundary && count >= 2 && last > first);
  const measured = (count-1)*scale/(last-first);
  const fps = measured > 45 ? 60 : 30;
  const raw = {blob,label:measured.toFixed(1)+' кадр/с · исходный ритм'};
  if (count < 12 || Math.abs(measured/fps-1) > 0.05) return raw;
  const step = scale/fps;
  // Bound displacement throughout the take, including its middle. Avoid
  // accumulating drift on long 29.97/59.94 recordings.
  const tick = i => first + Math.round(i*step);
  for (let i=0;i<count;i++) maxError = Math.max(maxError,Math.abs(samples[i].time-tick(i)));
  if (maxError > scale*0.065) return raw;
  for (const {v,dt,wide,count} of fragments) {
    if (wide) v.setBigUint64(dt+4,BigInt(tick(count)));
    else { check(tick(count) < 2**32); v.setUint32(dt+4,tick(count)); }
  }
  for (let i=0;i<count;i++) {
    const {v,offset} = samples[i];
    v.setUint32(offset,tick(i+1)-tick(i));
  }
  // Multiple samples can share a default duration.
  for (let i=0;i<count;i++) {
    const {v,offset} = samples[i];
    if (v.getUint32(offset) !== tick(i+1)-tick(i)) return raw;
  }
  parts.push(blob.slice(copied));
  const result = new Blob(parts,{type:blob.type});
  check(result.size === blob.size);
  return {blob:result,measured,label:fps+' кадр/с · ровный ритм'};
}
if (typeof module !== 'undefined') module.exports = smoothTake;
