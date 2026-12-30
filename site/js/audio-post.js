// Shared, pure audio post-processing for every read-aloud path (Piper worker, BlueV3 worker, the offline daily
// builder). No DOM; runs in workers, pages and Node. One place decides loudness, edge silence, pauses and joins, so
// consecutive chunks (and consecutive lessons) sound uniform.
//
//  - activeRms / normalizeLoudness: active-speech RMS (frames within 35 dB of the loudest frame) to one target
//    (-18 dBFS), gain clamped to ±6 dB, soft limiter with a -1 dBFS ceiling. Peak normalisation (the old behaviour)
//    made the loudness depend on one plosive, so chunks differed by up to ~8 dB.
//  - trimSilenceEdges: removes the model's lead/tail silence but keeps a fixed quiet margin (15 ms in, 70 ms out)
//    after the last frame within 40 dB of the peak, so fricative and vowel tails are never clipped; raised-cosine
//    micro fades. Reports the quiet it kept, so the join planner never stacks silences.
//  - PAUSE_SEC / pauseAfter: one deterministic punctuation pause table (comma 160 ms, semicolon/etnachta 260 ms,
//    period/sof pasuq 370 ms, paragraph 380 ms (verse ends are not longer than sentence ends)). The pause is the TOTAL silence: kept margins are subtracted.
//  - prosodicUnits: full sentences/clauses for synthesis (split only at punctuation, never mid-clause unless a
//    clause alone exceeds the hard limit).
//  - displayCards / alignCards: map short two-line display cards onto one continuous unit by letter weight,
//    snapped to the nearest energy valley.

export const TARGET_RMS_DB = -18, CEILING_DB = -1, MAX_GAIN_DB = 6;
export const dbToLin = db => Math.pow(10, db / 20);
export const linToDb = v => 20 * Math.log10(Math.max(v, 1e-9));
const base = s => String(s ?? '').replace(/\p{M}/gu, '');
export const baseLength = s => base(s).length;

/** RMS of consecutive frames (frameSec); Float64Array */
export function frameRms(audio, sr, frameSec = 0.01) {
  const n = audio?.length || 0, f = Math.max(1, Math.round(sr * frameSec)), F = Math.ceil(n / f), out = new Float64Array(F);
  for (let k = 0; k < F; k++) {
    const a = k * f, b = Math.min(n, a + f); let e = 0;
    for (let i = a; i < b; i++) e += audio[i] * audio[i];
    out[k] = Math.sqrt(e / Math.max(1, b - a));
  }
  return out;
}
/** active-speech RMS: power mean of the 20 ms frames within relDb of the loudest frame and above floor */
export function activeRms(audio, sr, { relDb = -35, floor = 0.003 } = {}) {
  const fr = frameRms(audio, sr, 0.02); let max = 0;
  for (const v of fr) if (v > max) max = v;
  const th = Math.max(floor, max * dbToLin(relDb)); let s = 0, k = 0;
  for (const v of fr) if (v >= th) { s += v * v; k++; }
  return { rms: k ? Math.sqrt(s / k) : 0, active: k, frames: fr.length };
}
/** soft limiter: linear below the knee, tanh into the ceiling above it (never exceeds ceiling) */
export function softLimit(v, ceiling = dbToLin(CEILING_DB), knee = dbToLin(-4)) {
  const a = Math.abs(v); if (a <= knee) return v;
  return Math.sign(v) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)));
}
/** active-RMS loudness normalisation. Near-silence (no active frame above the floor) is never boosted.
 *  gainDb: a fixed gain to use instead of measuring (e.g. a smoothed gain chosen by the caller). */
export function normalizeLoudness(audio, sr, { targetDb = TARGET_RMS_DB, maxGainDb = MAX_GAIN_DB, ceilingDb = CEILING_DB, gainDb } = {}) {
  const n = audio?.length || 0; if (!n) return { audio: audio || new Float32Array(0), gainDb: 0, rmsDb: -Infinity };
  const { rms } = activeRms(audio, sr);
  let g = 0;
  if (Number.isFinite(gainDb)) g = gainDb;
  else if (rms > 0) g = Math.max(-maxGainDb, Math.min(maxGainDb, targetDb - linToDb(rms)));
  const lin = dbToLin(g), ceil = dbToLin(ceilingDb), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = softLimit(audio[i] * lin, ceil);
  return { audio: out, gainDb: g, rmsDb: rms > 0 ? linToDb(rms) : -Infinity };
}
const rcos = (k, L) => 0.5 - 0.5 * Math.cos(Math.PI * k / L);
/** Trim the model's edge silence, keeping `lead`/`tail` seconds of quiet beyond the first/last frame within relDb of
 *  the loudest 10 ms frame (two consecutive frames are needed to count as speech, so a click does not). Raised-cosine
 *  fades (fadeIn/fadeOut, inside the kept margin; the edge samples are exactly 0). Returns {audio, leadQuietSec,
 *  tailQuietSec, activeStart, activeEnd} (positions in the output). Silent input is returned unchanged. */
export function trimSilenceEdges(audio, sr, { lead = 0.015, tail = 0.07, relDb = -40, floor = 0.002, fadeIn = 0.005, fadeOut = 0.012 } = {}) {
  const n = audio?.length || 0;
  if (!n || !(sr > 0)) return { audio: audio || new Float32Array(0), leadQuietSec: 0, tailQuietSec: 0, activeStart: 0, activeEnd: n };
  const hop = Math.max(1, Math.round(sr * 0.01)), fr = frameRms(audio, sr, 0.01); let max = 0;
  for (const v of fr) if (v > max) max = v;
  const th = Math.max(floor, max * dbToLin(relDb));
  let a = -1, b = -1;
  for (let k = 0; k < fr.length; k++) if (fr[k] >= th && (k + 1 >= fr.length || fr[k + 1] >= th)) { a = k; break; }
  for (let k = fr.length - 1; k >= 0; k--) if (fr[k] >= th && (k === 0 || fr[k - 1] >= th)) { b = k; break; }
  if (a < 0 || b < a) return { audio, leadQuietSec: 0, tailQuietSec: 0, activeStart: 0, activeEnd: n };
  const s0 = a * hop, s1 = Math.min(n, (b + 1) * hop);
  const start = Math.max(0, s0 - Math.round(lead * sr)), end = Math.min(n, s1 + Math.round(tail * sr));
  const out = Float32Array.from(audio.subarray(start, end)), L = out.length;
  const fi = Math.min(L >> 1, Math.round(fadeIn * sr)), fo = Math.min(L >> 1, Math.round(fadeOut * sr));
  for (let k = 0; k < fi; k++) out[k] *= rcos(k, fi);
  for (let k = 0; k < fo; k++) out[L - 1 - k] *= rcos(k, fo);
  return { audio: out, leadQuietSec: (s0 - start) / sr, tailQuietSec: (end - s1) / sr, activeStart: s0 - start, activeEnd: s1 - start };
}
/** one call for a rendered chunk: trim, then loudness. Returns trimSilenceEdges' fields + gainDb. */
export function finishChunk(audio, sr, opts = {}) {
  const t = trimSilenceEdges(audio, sr, opts.trim);
  const l = normalizeLoudness(t.audio, sr, opts.loudness);
  return { ...t, audio: l.audio, gainDb: l.gainDb, rmsDb: l.rmsDb };
}

// ---------------- pauses ----------------
/** TOTAL silence (s) between the end of speech and the next onset, by the punctuation that ends a unit */
export const PAUSE_SEC = Object.freeze({ none: 0, cut: 0.06, comma: 0.16, dash: 0.18, colon: 0.30, semicolon: 0.26, period: 0.37, question: 0.39, exclamation: 0.37, paragraph: 0.38 });
/** the punctuation kind at the end of a piece of text (closing quotes/brackets ignored) */
export function endKind(text) {
  const t = String(text ?? '').replace(/[\s"״'׳’”»)\]}]+$/u, '').replace(/\p{M}+$/u, '');
  if (/[.׃]$/.test(t)) return /\.{3}$|…$/.test(t) ? 'semicolon' : 'period';
  if (t.endsWith('?')) return 'question';
  if (t.endsWith('!')) return 'exclamation';
  if (t.endsWith(';')) return 'semicolon';
  if (t.endsWith(':')) return 'colon';
  if (t.endsWith(',')) return 'comma';
  if (/[—–-]$/.test(t)) return 'dash';
  return 'none';
}
/** silence to append after a chunk (s): table pause for its end (paragraph end wins), at the reading rate, minus the
 *  quiet already kept at the join (tail of this chunk + lead of the next). Never negative. */
export function pauseAfter(text, { paragraph = false, forced = false, rate = 1, scale = 1, tailQuietSec = 0, leadQuietSec = 0.015 } = {}) {
  const kind = paragraph ? 'paragraph' : forced ? 'cut' : endKind(text);
  const want = (PAUSE_SEC[kind] ?? 0) * Math.max(0, scale) / Math.pow(Math.max(0.25, Number(rate) || 1), 0.6);
  return Math.max(0, want - Math.max(0, tailQuietSec || 0) - Math.max(0, leadQuietSec || 0));
}

// ---------------- prosodic units (synthesis) ----------------
const words = s => String(s).trim().split(/\s+/).filter(Boolean);
const hebWords = s => (String(s).match(/[א-ת][^\s]*/g) || []).length;
function splitBalanced(text, max, re) {
  // cut at the separator (regex on the word end) that best balances the two halves, both within max when possible
  const ws = words(text), n = ws.length; if (n < 2) return null;
  const len = ws.map(baseLength), tot = len.reduce((a, b) => a + b, 0) + n - 1;
  let left = 0, best = -1, score = Infinity;
  for (let i = 0; i < n - 1; i++) {
    left += len[i] + (i ? 1 : 0);
    if (re && !re.test(ws[i])) continue;
    const right = tot - left - 1, over = Math.max(0, left - max) + Math.max(0, right - max);
    const s = over * 10 + Math.abs(left - right) + (hebWords(ws.slice(0, i + 1).join(' ')) < 2 || hebWords(ws.slice(i + 1).join(' ')) < 2 ? 1e6 : 0);
    if (s < score) { score = s; best = i; }
  }
  if (best < 0 || score >= 1e6) return null;
  return [ws.slice(0, best + 1).join(' '), ws.slice(best + 1).join(' ')];
}
/** Split prepared speech into prosodic units of at most `max` base characters (niqqud not counted): sentences at
 *  [.:;?!׃], then a too-long sentence at its best-balanced comma/dash, and only a comma-free clause longer than
 *  max at the best-balanced word boundary (forced: true). Returns [{text, forced}]. */
export function prosodicUnits(text, { max = 200 } = {}) {
  const sentences = String(text ?? '').replace(/\s+/g, ' ').trim().split(/(?<=[.:;?!׃])\s+/).filter(Boolean);
  const out = [];
  const push = (t, forced) => {
    if (baseLength(t) <= max) { out.push({ text: t, forced }); return; }
    const weak = splitBalanced(t, max, /[,—–]$/);
    if (weak) { push(weak[0], false); push(weak[1], forced); return; }
    const any = splitBalanced(t, max, null);
    if (any) { push(any[0], true); push(any[1], forced); return; }
    out.push({ text: t, forced });
  };
  for (const s of sentences) push(s, false);
  // a one-word unit is glued to its neighbour inside the same sentence (never across a sentence end)
  for (let i = 0; i < out.length; i++) {
    if (hebWords(out[i].text) >= 2 || out.length < 2) continue;
    const prev = out[i - 1], next = out[i + 1];
    if (prev && !/[.:;?!׃]$/.test(prev.text) && baseLength(prev.text + out[i].text) <= max * 1.15) { prev.text += ' ' + out[i].text; prev.forced = out[i].forced; out.splice(i--, 1); }
    else if (next && !/[.:;?!׃]$/.test(out[i].text) && baseLength(next.text + out[i].text) <= max * 1.15) { next.text = out[i].text + ' ' + next.text; out.splice(i--, 1); }
  }
  return out;
}

// ---------------- display cards on a continuous unit ----------------
/** greedy two-line display cards of at most maxBase base characters (word boundaries only) */
export function displayCards(text, maxBase = 44) {
  const ws = words(text), out = [];
  while (ws.length) {
    const batch = [ws.shift()];
    while (ws.length && baseLength([...batch, ws[0]].join(' ')) <= maxBase) batch.push(ws.shift());
    out.push(batch.join(' '));
  }
  // a dangling one-word last card joins the card before it when that stays readable
  if (out.length > 1 && hebWords(out.at(-1)) < 2 && baseLength(out.at(-2) + ' ' + out.at(-1)) <= maxBase + 8) out.splice(-2, 2, out.at(-2) + ' ' + out.at(-1));
  return out.filter(c => /[א-ת]/.test(c));
}
/** speaking weight of a card: Hebrew letters + 1 per word + a little for internal punctuation pauses */
export function cardWeight(text) {
  const t = base(text);
  return (t.match(/[א-ת]/g) || []).length + words(t).length + 3 * (t.match(/[,;:](?=\s)/g) || []).length;
}
/** sample positions (length weights.length - 1) of the internal card boundaries inside a unit of `n` samples whose
 *  speech spans [activeStart, activeEnd): letter-weighted, each snapped to the quietest 10 ms frame within ±snapSec,
 *  strictly increasing. */
export function alignCards(audio, sr, weights, { activeStart = 0, activeEnd = audio?.length || 0, snapSec = 0.12 } = {}) {
  const k = weights.length, n = audio?.length || 0; if (k < 2) return [];
  const tot = weights.reduce((a, b) => a + Math.max(0.01, b), 0), span = Math.max(1, activeEnd - activeStart);
  const hop = Math.max(1, Math.round(sr * 0.01)), fr = n ? frameRms(audio, sr, 0.01) : new Float64Array(0), W = Math.round(snapSec * sr / hop);
  const out = []; let acc = 0, prev = 0;
  for (let j = 0; j < k - 1; j++) {
    acc += Math.max(0.01, weights[j]);
    let pos = Math.round(activeStart + span * acc / tot);
    if (fr.length) {
      const c = Math.min(fr.length - 1, Math.floor(pos / hop)); let bestF = c, bestE = fr[c];
      for (let f = Math.max(0, c - W); f <= Math.min(fr.length - 1, c + W); f++) if (fr[f] < bestE * 0.98 - 1e-9) { bestE = fr[f]; bestF = f; }
      pos = bestF * hop + (hop >> 1);
    }
    const minGap = Math.max(1, Math.round(sr * 0.05)), room = n - (k - 1 - j) * minGap;
    pos = Math.max(prev + minGap, Math.min(room > prev + minGap ? room : n - 1, pos));
    out.push(pos); prev = pos;
  }
  return out;
}

// ---------------- joins ----------------
/** Concatenate rendered parts [{audio, padSamples}] (each part's trailing silence appended). A zero pad between two
 *  parts whose edges carry speech gets an equal-power crossfade of crossfadeSec instead of a hard butt splice.
 *  Returns {pcm, starts:[sample offset of each part]}. */
export function joinParts(parts, sr, { crossfadeSec = 0.008 } = {}) {
  const X = Math.max(0, Math.round(crossfadeSec * sr));
  let total = 0; const plan = [];
  parts.forEach((p, i) => {
    const len = p.audio.length, pad = Math.max(0, Math.round(p.padSamples || 0));
    const next = parts[i + 1], ov = next && !pad && X && len > 2 * X && next.audio.length > 2 * X ? X : 0;
    plan.push({ start: total, len, pad, ov }); total += len + pad - ov;
  });
  const pcm = new Float32Array(Math.max(0, total));
  parts.forEach((p, i) => {
    const { start } = plan[i], prevOv = i ? plan[i - 1].ov : 0, a = p.audio;
    for (let s = 0; s < a.length; s++) {
      let v = a[s];
      if (s < prevOv) v *= Math.sin(0.5 * Math.PI * (s + 0.5) / prevOv);
      if (plan[i].ov && s >= a.length - plan[i].ov) v *= Math.cos(0.5 * Math.PI * (s - (a.length - plan[i].ov) + 0.5) / plan[i].ov);
      pcm[start + s] += v;
    }
  });
  return { pcm, starts: plan.map(x => x.start) };
}
