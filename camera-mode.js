// Some cameras report 30 even after accepting a combined size + 60 request.
// On an active preview retry just the frequency, without width or height.
async function tuneCamera(track, current, wait = () => new Promise(r => setTimeout(r,450)), prefer4K=false) {
  const read = () => track.getSettings?.() || {};
  const hd = s => s.frameRate >= 59 && (!s.width || Math.min(s.width,s.height) >= 1080);
  const enough = s => hd(s) && (!prefer4K || Math.min(s.width,s.height)>=2160);
  const hz = {min:59, ideal:60, max:60};
  const size = (w,h) => ({width:{exact:w},height:{exact:h}});
  if (!current() || enough(read()) || !track.applyConstraints) return;
  if (track.getCapabilities?.()?.frameRate?.max < 59) return;
  async function apply(c) {
    if (!current()) return false;
    try { await track.applyConstraints(c); }
    catch { return false; }
    await wait();
    return current();
  }
  async function setSize(w,h,frameRate) {
    return await apply({...size(w,h),frameRate}) || await apply({...size(h,w),frameRate});
  }
  if (!prefer4K && await apply({frameRate:hz}) && enough(read())) return;
  // Reproduce the diagnostic sequence before the last frequency-only request.
  if (await setSize(3840,2160,{min:29,ideal:30,max:30})) {
    await setSize(3840,2160,hz);
    if (current() && enough(read())) return;
    if (await apply({frameRate:hz}) && enough(read())) return;
  }
  if (prefer4K && current()) {
    if (hd(read())) return;
    if (await setSize(1920,1080,hz) && hd(read())) return;
    if (await apply({frameRate:hz}) && hd(read())) return;
  }
  const normal = {ideal:30,max:30};
  if (!await setSize(1920,1080,normal))
    await apply({width:{ideal:1920},height:{ideal:1080},frameRate:normal});
}
if (typeof module !== 'undefined') module.exports = tuneCamera;
