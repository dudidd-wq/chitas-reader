// Interleaved-serial swap analysis (plan §4.1.8, G0 item 12): duty cycle D per cycle and a playback simulation for gaps.
// parts: runSeq output in order. BlueV3 part: { chunks: [[audioSec, synthMs], ...], wallMs }; Phonikud part: { engine: 'phonikud', wallMs }.
// Wall time of a BlueV3 part that is not synthesis (worker start, model load) is charged before its first chunk.
export function analyseSwap(parts, { gapMs = 300, maxD = 0.85 } = {}) {
  const isPh = q => q && q.engine === 'phonikud';
  const audioOf = q => ((q && q.chunks) || []).reduce((x, c) => x + c[0], 0);
  // cycles: each Phonikud part with the BlueV3 part that follows it (the audio that must cover the next swap)
  const cycles = [];
  for (let i = 0; i < parts.length; i++) if (isPh(parts[i]) && parts[i + 1] && !isPh(parts[i + 1])) {
    const a = audioOf(parts[i + 1]), w = (parts[i].wallMs || 0) + (parts[i + 1].wallMs || 0);
    cycles.push({ phonikudMs: parts[i].wallMs || 0, blueMs: parts[i + 1].wallMs || 0, audioSec: +a.toFixed(2), D: a > 0 ? +(w / 1000 / a).toFixed(3) : null });
  }
  // playback: starts with the first audio; a gap is any wait for audio after playback started (exhaustion during a swap shows here)
  let t = 0, playEnd = null, ttfaMs = null; const gaps = [];
  for (const q of parts) {
    if (!q) continue;
    if (isPh(q)) { t += q.wallMs || 0; continue; }
    const ch = q.chunks || []; const synth = ch.reduce((x, c) => x + c[1], 0); t += Math.max(0, (q.wallMs || 0) - synth);
    for (const [sec, ms] of ch) { t += ms;
      if (playEnd === null) { ttfaMs = t; playEnd = t; }
      else if (t > playEnd) { const g = t - playEnd; if (g > gapMs) gaps.push(Math.round(g)); playEnd = t; }
      playEnd += sec * 1000; }
  }
  const audio = parts.reduce((x, q) => x + audioOf(q), 0), wall = parts.reduce((x, q) => x + ((q && q.wallMs) || 0), 0);
  const Ds = cycles.map(c => c.D).filter(x => x != null);
  return { cycles, nCycles: cycles.length, audioSec: +audio.toFixed(1), Doverall: audio > 0 ? +(wall / 1000 / audio).toFixed(3) : null,
    Dmax: Ds.length ? Math.max(...Ds) : null, ttfaMs: ttfaMs == null ? null : Math.round(ttfaMs), gaps, nGaps: gaps.length, maxGapMs: gaps.length ? Math.max(...gaps) : 0,
    passD: Ds.length > 0 && Ds.every(d => d <= maxD), passGaps: gaps.length === 0 };
}
