// A phrase always occupies two fixed rows. Count Hebrew letters, not niqqud or te'amim.
const width = s => s.replace(/\p{M}/gu, '').length;
export function splitTwoLines(text) {
  const words = String(text ?? '').trim().split(/\s+/);
  const total = width(words.join(' '));
  let cut = 1, best = Infinity, left = 0;
  for (let i = 1; i < words.length; i++) {
    left += (i === 1 ? 0 : 1) + width(words[i - 1]);
    const diff = Math.abs(left - (total - left - 1));
    if (diff < best) { cut = i; best = diff; }
  }
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

export function createCarMode(dialog, controls) {
  const find = id => dialog.querySelector('#car-' + id);
  const lines = [find('first'), find('second')];
  const sizes = ['large', 'xlarge', 'xxlarge'];
  let lock, generation = 0, orientation = false, fullscreen = false;
  async function wake() {
    const token = ++generation;
    const old = lock;
    lock = null;
    try {
      await old?.release();
      if (token !== generation || !dialog.open || document.hidden || !controls.prefs().carWake) return;
      const next = await navigator.wakeLock?.request('screen');
      if (token === generation) lock = next;
      else await next?.release();
    } catch { /* screen lock is optional */ }
  }
  function fit() {
    if (!dialog.open) return;
    const stage = find('stage');
    if (!stage.clientWidth || !stage.clientHeight) return;
    const limit = stage.clientHeight / 2.9;
    const scale = [0.75, 0.88, 1][sizes.indexOf(controls.prefs().carSize)];
    stage.style.fontSize = limit + 'px';
    const widest = Math.max(...lines.map(el => el.scrollWidth));
    stage.style.fontSize = Math.floor(scale * limit * Math.min(1, stage.clientWidth / widest)) + 'px';
  }
  function render() {
    if (!dialog.open) return;
    const { title, q, text, playing, rate } = controls.current();
    find('title').textContent = title;
    const pair = q?.line1 ? [q.line1, q.line2] : splitTwoLines((q?.text || text || '').replace(/[|֫]/g, ''));
    lines.forEach((el, i) => { el.textContent = pair[i]; });
    find('play').textContent = playing ? 'השהיה' : 'הפעלה';
    find('speed').textContent = rate + '×';
    fit();
  }
  const actions = {
    play: () => { if (!controls.current().playing) controls.toggle(); },
    pause: () => { if (controls.current().playing) controls.toggle(); },
    previoustrack: () => controls.skip(-1),
    nexttrack: () => controls.skip(1),
  };
  function media(on) {
    for (const [key, fn] of Object.entries(actions)) {
      try { navigator.mediaSession?.setActionHandler(key, on ? fn : null); } catch { /* partial support */ }
    }
  }
  async function open() {
    if (dialog.open) return;
    dialog.showModal();
    render();
    media(true);
    wake();
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        if (!dialog.open) { await document.exitFullscreen(); return; }
        fullscreen = true;
      }
      if (!controls.prefs().carLandscape) return;
      await screen.orientation.lock('landscape');
      if (dialog.open) orientation = true;
      else screen.orientation.unlock();
    } catch { /* CSS also supports portrait and iOS */ }
  }
  function close() {
    if (!dialog.open) return;
    dialog.close();
    wake();
    media(false);
    if (orientation) screen.orientation.unlock();
    if (fullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    fullscreen = orientation = false;
    controls.exit();
  }
  document.addEventListener('visibilitychange', () => { if (dialog.open) wake(); });
  window.addEventListener('resize', fit);
  document.fonts?.addEventListener('loadingdone', fit);
  dialog.oncancel = e => { e.preventDefault(); close(); };
  find('exit').onclick = close;
  find('prev').onclick = actions.previoustrack;
  find('next').onclick = actions.nexttrack;
  find('play').onclick = controls.toggle;
  find('speed').onclick = () => {
    const rates = [1, 1.15, 1.3];
    controls.speed(rates[(rates.indexOf(controls.current().rate) + 1) % rates.length]);
    render();
  };
  for (const [key, step] of [['inc', 1], ['dec', -1]]) find(key).onclick = () => {
    controls.resize(sizes[Math.max(0, Math.min(2, sizes.indexOf(controls.prefs().carSize) + step))]);
    fit();
  };
  return { open, close, render, get active() { return dialog.open; } };
}
