import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { splitTwoLines } from '../site/js/car-mode.js';
import { validManifest, validLesson, phraseIndex, loadDailyAudio } from '../site/js/daily-audio-client.js';
import { normalizePrefs } from '../site/js/store.js';
import { speechCards } from '../tools/build-daily-audio.mjs';

test('unified controls precede the single collapsed technical section', () => {
  const app = fs.readFileSync('site/js/app.js', 'utf8');
  const form = app.slice(app.indexOf('function ttsForm()'), app.indexOf('function syncVoiceControls'));
  const [primary, advanced, extra] = form.split('<details class="tts-adv-details"><summary>');
  assert.equal(extra, undefined);
  for (const key of ['ttsSource', 'ttsGender', 'ttsRate', 'ttsHavara', 'fullScreenFields()', 'tts-preview'])
    assert.ok(primary.includes(key), key);
  for (const key of ['qvForm()', 'pro-slot', 'voice-sel', 'Phonikud', 'Azure']) assert.ok(advanced.includes(key), key);
  assert.equal(normalizePrefs({}).ttsSource, 'auto');
  assert.equal(normalizePrefs({ ttsEngine: 'piper' }).ttsSource, 'local');
  const p = normalizePrefs({ carWake: 'no', carAudioSource: 'cloud', carFontScale: 'invalid', carLiveText: false });
  assert.deepEqual([p.carWake,p.carAudioSource,p.carFontScale,p.carLiveText], [true,'auto','xlarge',false]);
});

test('two balanced RTL rows keep niqqud, punctuation and word order', () => {
  assert.deepEqual(splitTwoLines(' אָבִינוּ  מַלְכֵּנוּ '), ['אָבִינוּ','מַלְכֵּנוּ']);
  assert.deepEqual(splitTwoLines('שָׁלוֹם'), ['שָׁלוֹם','']);
  assert.deepEqual(splitTwoLines(''), ['','']);
  const text = 'בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ׃';
  const [a,b] = splitTwoLines(text);
  assert.equal(a + ' ' + b, text);
  assert.ok(Math.abs(a.replace(/\p{M}/gu,'').length - b.replace(/\p{M}/gu,'').length) < 8);
  const batch = [...speechCards({ blocks: [{ id:'1', type:'p', text: (text + ' ').repeat(4) }] }, 'tanya')];
  assert.ok(batch.length >= 4);
  assert.ok(batch.every(p => p.segmentId === '1' && p.line1 && typeof p.line2 === 'string'));
});

const date = '2026-12-28', lessonId = 'tanya', title = 'תניא';
const manifest = { version: 1, date, lessons: [{ lessonId, title, url: date + '/tanya.json' }] };
const lesson = { date, lessonId, title, audioUrl: 'tanya.mp3', durationMs: 2900, phrases: [
  { startMs: 0, endMs: 1372, line1: 'ראשית', line2: 'חכמה' },
  { startMs: 1372, endMs: 2900, line1: 'יראת', line2: 'השם' },
] };
test('daily schema requires same-site assets, contiguous integer millisecond timings and two rows', () => {
  assert.ok(validManifest(manifest) && validLesson(lesson));
  assert.equal(phraseIndex(lesson.phrases, 1371.9),0);
  assert.equal(phraseIndex(lesson.phrases, 1372),1);
  assert.ok(!validManifest({ ...manifest, date:'2026-02-30' }));
  assert.ok(!validLesson({ ...lesson, audioUrl:'https://example.org/tanya.mp3' }));
  assert.ok(!validLesson({ ...lesson, durationMs:2901 }));
  for (const change of [{startMs:1300},{startMs:1372.1},{line2:null},{line1:'אב\nגד'}]) {
    const d = structuredClone(lesson);
    Object.assign(d.phrases[1], change);
    assert.ok(!validLesson(d));
  }
});
test('only static file requests, absent or malformed publication falls back locally', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opt) => {
    requests.push(url.pathname.split('daily-audio/')[1]);
    assert.equal(opt.credentials, 'omit');
    assert.equal(opt.body, undefined);
    return { ok:true, json:async () => requests.length === 1 ? manifest : lesson };
  });
  assert.deepEqual(await loadDailyAudio(date, lessonId),lesson);
  assert.deepEqual(requests,['manifest.json',date + '/tanya.json']);
  assert.equal(await loadDailyAudio(date,lessonId),null);
  globalThis.fetch = async () => ({ok:false});
  assert.equal(await loadDailyAudio(date,lessonId),null);
});
