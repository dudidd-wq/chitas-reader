// node tools/build-daily-audio.mjs [--date YYYY-MM-DD] [--lesson tanya] [--mp3] [--dry-run]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dayPlan } from '../site/js/calendar.js';
import { buildDoc } from '../site/js/texts.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { pauseChunks, fillUnvocalFromVerse, vowelHeadword } from '../site/js/tts-prep.js';
import { splitTwoLines } from '../site/js/car-mode.js';
import { validLesson, validManifest } from '../site/js/daily-audio-client.js';
import { nodeVoice, wav } from './voice-synth.mjs';

const site = fileURLToPath(new URL('../site/', import.meta.url));
const root = site + 'daily-audio/';
const units = ['chumash', 'tehillim', 'tanya', 'rambam1', 'rambam3', 'hayomyom'];
const rate = 22050;
const ms = samples => Math.round(samples * 1000 / rate);

export function* speechCards(doc, unit) {
  let sayIndex = -1;
  const verses = doc.blocks.filter(b => b.src === 'tanakh').map(b => b.text);
  for (const block of doc.blocks) {
    if (!['p', 'v'].includes(block.type)) continue;
    const parts = [block.say || block.text];
    if (unit === 'chumash') block.sub.forEach((s, i) => {
      const raw = block.subSay?.[i] || vowelHeadword(s, block.text);
      parts.push(fillUnvocalFromVerse(raw, block.text, verses));
    });
    for (const [i, html] of parts.entries()) {
      sayIndex++;
      const text = prepareSpeechForTTS(html, { unit, stress: true, divineName: 'hashem',
        cites: i > 0 || unit.startsWith('rambam'), guardNames: true });
      for (const { c, gap } of pauseChunks(text)) {
        // Split *before* synthesis. Each boundary is a real PCM offset, never a word-rate estimate.
        const words = c.trim().split(/\s+/);
        while (words.length) {
          const batch = [words.shift()];
          while (words.length && [...batch, words[0]].join(' ').replace(/\p{M}/gu, '').length <= 44) batch.push(words.shift());
          const speech = batch.join(' ');
          if (!/[א-ת]/.test(speech)) continue;
          const [line1, line2] = splitTwoLines(speech.replace(/[|֫]/g, ''));
          yield { speech, sayIndex, gap: words.length ? 0 : gap, segmentId: String(block.id), line1, line2 };
        }
      }
    }
  }
}

export async function buildLesson(doc, unit, date, voice, mp3 = false) {
  if (voice && voice.sampleRate !== rate) throw Error('Unexpected sample rate');
  const parts = [], phrases = [];
  let offset = 0;
  for (const { speech, gap, ...lines } of speechCards(doc, unit)) {
    const startMs = ms(offset);
    const silence = Math.round((gap || 0) * rate);
    if (voice) {
      const { audio } = await voice.synth(speech, { rate: 1 });
      if (!audio?.length || !audio.some(x => Math.abs(x) > 0.0001)) throw Error('Silent phrase ' + lines.segmentId);
      parts.push(audio, new Float32Array(silence));
      offset += audio.length + silence;
    } else offset += rate; // dry-run schema exercise only, never written
    phrases.push({ startMs, endMs: ms(offset), ...lines });
  }
  const base = date + '/' + unit;
  const lesson = { lessonId: unit, title: doc.title, date, audioUrl: unit + (mp3 ? '.mp3' : '.wav'),
    durationMs: ms(offset), phrases };
  if (!validLesson(lesson)) throw Error('Invalid lesson ' + unit);
  if (voice) {
    fs.mkdirSync(root + date, { recursive: true });
    const pcm = new Float32Array(offset);
    let pos = 0;
    for (const part of parts) { pcm.set(part, pos); pos += part.length; }
    const file = root + base + '.wav';
    fs.writeFileSync(file, wav(pcm, rate));
    if (mp3) {
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', file, '-codec:a', 'libmp3lame', '-b:a', '64k', root + date + '/' + lesson.audioUrl]);
      fs.unlinkSync(file);
    }
    fs.writeFileSync(root + base + '.json', JSON.stringify(lesson));
  }
  console.log(unit, phrases.length, 'phrases');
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
