// node tools/build-daily-audio.mjs [--date YYYY-MM-DD] [--lesson tanya] [--mp3] [--dry-run]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dayPlan } from '../site/js/calendar.js';
import { buildDoc } from '../site/js/texts.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { fillUnvocalFromVerse, vowelHeadword } from '../site/js/tts-prep.js';
import { splitTwoLines } from '../site/js/car-mode.js';
import { validLesson, validManifest } from '../site/js/daily-audio-client.js';
import { prosodicUnits, displayCards, cardWeight, alignCards, trimSilenceEdges, activeRms, linToDb, dbToLin, softLimit,
  pauseAfter, joinParts, TARGET_RMS_DB, MAX_GAIN_DB, CEILING_DB } from '../site/js/audio-post.js';
import { nodeVoice, wav } from './voice-synth.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const root = site + 'daily-audio/';
const units = ['chumash', 'tehillim', 'tanya', 'rambam1', 'rambam3', 'hayomyom'];
const rate = 22050;
const ms = samples => Math.round(samples * 1000 / rate);
/** Fluency fix: synthesis unit = a whole sentence / verse / clause up to UNIT_MAX base letters (split only at
 *  punctuation). Display cards stay <= CARD_MAX base letters and are timed inside the continuous unit audio. */
export const UNIT_MAX = 200, CARD_MAX = 44;

/** One synthesis unit per prosodic unit: {speech, sayIndex, segmentId, forced, paragraph, cards:[{line1, line2, weight}]}.
 *  paragraph: last unit of a speech part (verse, Rashi comment, paragraph) – gets the paragraph pause. */
export function* speechUnits(doc, unit) {
  let sayIndex = -1;
  const verses = doc.blocks.filter(b => b.src === 'tanakh').map(b => b.text);
  for (const block of doc.blocks) {
    if (!['p', 'v'].includes(block.type)) continue;
    const parts = [block.say || block.text];
    if (unit === 'chumash') (block.sub || []).forEach((s, i) => {
      const raw = block.subSay?.[i] || vowelHeadword(s, block.text);
      parts.push(fillUnvocalFromVerse(raw, block.text, verses));
    });
    for (const [i, html] of parts.entries()) {
      sayIndex++;
      const text = prepareSpeechForTTS(html, { unit, stress: true, divineName: 'hashem',
        cites: i > 0 || unit.startsWith('rambam'), guardNames: true });
      const list = prosodicUnits(text, { max: UNIT_MAX }).filter(u => /[א-ת]/.test(u.text));
      for (const [k, u] of list.entries()) {
        const cards = displayCards(u.text, CARD_MAX).map(c => {
          const [line1, line2] = splitTwoLines(c.replace(/[|֫]/g, ''));
          return { line1, line2, weight: cardWeight(c) };
        });
        if (cards.length) yield { speech: u.text, sayIndex, segmentId: String(block.id), forced: u.forced, paragraph: k === list.length - 1, cards };
      }
    }
  }
}
/** Display cards (the JSON phrases' text), flattened from speechUnits – kept for callers/tests of the old generator.
 *  speech is the card's own text slice; gap is the unit's table pause on its last card (0 elsewhere). */
export function* speechCards(doc, unit) {
  for (const u of speechUnits(doc, unit)) for (const [j, c] of u.cards.entries()) {
    const last = j === u.cards.length - 1;
    yield { speech: [c.line1, c.line2].join(' ').trim(), sayIndex: u.sayIndex, gap: last ? pauseAfter(u.speech, { paragraph: u.paragraph, forced: u.forced, leadQuietSec: 0 }) : 0,
      segmentId: u.segmentId, line1: c.line1, line2: c.line2 };
  }
}
/** Loudness with a smooth gain: target -18 dBFS active RMS, clamped ±6 dB, and moved at most maxStepDb from the
 *  previous unit's gain (so consecutive units can never jump), soft limiter at -1 dBFS. */
export function levelUnit(audio, prevGainDb = null, { maxStepDb = 3 } = {}) {
  const { rms } = activeRms(audio, rate);
  let g = rms > 0 ? Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, TARGET_RMS_DB - linToDb(rms))) : (prevGainDb ?? 0);
  if (Number.isFinite(prevGainDb)) g = Math.max(prevGainDb - maxStepDb, Math.min(prevGainDb + maxStepDb, g));
  const lin = dbToLin(g), ceil = dbToLin(CEILING_DB), out = new Float32Array(audio.length);
  for (let i = 0; i < audio.length; i++) out[i] = softLimit(audio[i] * lin, ceil);
  return { audio: out, gainDb: g };
}
/** Card timing inside the lesson: unit u starts at `start` (samples), its speech occupies `len` samples
 *  (activeStart..activeEnd inside it) and `pad` samples of pause follow. Returns sample boundaries [b0 = start, ...,
 *  bk = start + len + pad] for its k cards: internal boundaries letter-weighted and snapped to energy valleys. */
export function cardBounds(audio, cards, start, pad, edges = {}) {
  const inner = alignCards(audio, rate, cards.map(c => c.weight), edges);
  return [start, ...inner.map(x => start + x), start + audio.length + pad];
}
/** integer-ms phrases from sample boundaries: rounded once per boundary, strictly increasing, last = durationMs */
export function phrasesFrom(list) {
  const out = []; let prev = 0;
  for (const { bounds, cards, lines } of list) cards.forEach((c, j) => {
    const startMs = prev, endMs = Math.max(startMs + 1, ms(bounds[j + 1]));
    out.push({ startMs, endMs, line1: c.line1, line2: c.line2, ...lines });
    prev = endMs;
  });
  return out;
}

/** Pure render (no files): {lesson, pcm} – pcm is null in a dry run (voice null). */
export async function renderLesson(doc, unit, date, voice, mp3 = false) {
  if (voice && voice.sampleRate !== rate) throw Error('Unexpected sample rate');
  const parts = [], timing = [];
  let offset = 0, gainDb = null;
  for (const u of speechUnits(doc, unit)) {
    const lines = { segmentId: u.segmentId, sayIndex: u.sayIndex };
    if (voice) {
      // ONE synthesis for the whole unit (continuous prosody, one loudness, one rate), then trim the model's edge
      // silence (tails kept), level, and append exactly the table pause minus the quiet already kept.
      const { audio: raw } = await voice.synth(u.speech, { rate: 1, raw: true });
      if (!raw?.length || !raw.some(x => Math.abs(x) > 0.0001)) throw Error('Silent phrase ' + u.segmentId);
      const t = trimSilenceEdges(raw, rate);
      const l = levelUnit(t.audio, gainDb); gainDb = l.gainDb;
      const pad = Math.round(pauseAfter(u.speech, { paragraph: u.paragraph, forced: u.forced, tailQuietSec: t.tailQuietSec, leadQuietSec: 0.015 }) * rate);
      timing.push({ bounds: cardBounds(l.audio, u.cards, offset, pad, { activeStart: t.activeStart, activeEnd: t.activeEnd }), cards: u.cards, lines });
      parts.push({ audio: l.audio, padSamples: pad });
      offset += l.audio.length + pad;
    } else {
      // dry-run schema exercise only, never written: 1 s per unit, cards by weight
      timing.push({ bounds: cardBounds(new Float32Array(rate), u.cards, offset, 0), cards: u.cards, lines });
      offset += rate;
    }
  }
  const phrases = phrasesFrom(timing);
  const durationMs = phrases.at(-1)?.endMs ?? 0;
  const lesson = { lessonId: unit, title: doc.title, date, audioUrl: unit + (mp3 ? '.mp3' : '.wav'), durationMs, phrases };
  if (!validLesson(lesson)) throw Error('Invalid lesson ' + unit);
  if (!voice) return { lesson, pcm: null };
  // edges are faded to exactly 0 by trimSilenceEdges, so a butt splice is click-free; no overlap (it would shift
  // the card timing computed from offset). The PCM is padded/cut to exactly durationMs (media clock = JSON).
  const { pcm } = joinParts(parts, rate, { crossfadeSec: 0 });
  const want = Math.round(durationMs * rate / 1000), out = new Float32Array(want);
  out.set(pcm.subarray(0, Math.min(want, pcm.length)));
  return { lesson, pcm: out };
}

export async function buildLesson(doc, unit, date, voice, mp3 = false) {
  const { lesson, pcm } = await renderLesson(doc, unit, date, voice, mp3);
  const base = date + '/' + unit;
  if (pcm) {
    fs.mkdirSync(root + date, { recursive: true });
    const file = root + base + '.wav';
    fs.writeFileSync(file, wav(pcm, rate));
    if (mp3) {
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', file, '-codec:a', 'libmp3lame', '-b:a', '64k', root + date + '/' + lesson.audioUrl]);
      fs.unlinkSync(file);
    }
    fs.writeFileSync(root + base + '.json', JSON.stringify(lesson));
  }
  console.log(unit, lesson.phrases.length, 'phrases');
  return { lessonId: unit, title: doc.title, url: base + '.json', audioUrl: date + '/' + lesson.audioUrl,
    durationMs: lesson.durationMs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const option = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
  const date = option('--date', new Date().toISOString().slice(0, 10));
  const selected = args.includes('--lesson') ? [option('--lesson')] : units;
  const manifest = { version: 1, date, lessons: [] };
  if (!validManifest(manifest) || selected.some(u => !units.includes(u))) throw Error('Invalid date or lesson');
  // buildDoc reads the same published corpus as the app, exclusively from disk.
  globalThis.fetch = async path => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(site + path.split('?')[0], 'utf8')) });
  const voice = args.includes('--dry-run') ? null : await nodeVoice();
  const plan = dayPlan(date, { il: true });
  for (const unit of selected) {
    const doc = await buildDoc(plan, unit);
    manifest.lessons.push(await buildLesson(doc, unit, date, voice, args.includes('--mp3')));
  }
  if (!validManifest(manifest)) throw Error('Invalid daily manifest');
  if (voice) fs.writeFileSync(root + 'manifest.json', JSON.stringify(manifest, null, 2));
  console.log(date, voice ? 'published to ' + root : 'schema OK, no files written');
}
