import test from 'node:test';
import assert from 'node:assert/strict';
import { CHROME, launch, serve, pageWith } from './helpers.mjs';

test('car mode follows the audio clock, handles media buttons and releases the screen', { skip: !CHROME }, async t => {
  const server = await serve();
  t.after(() => server.close());
  const browser = await launch();
  t.after(() => browser.close());
  const page = await pageWith(browser, server.url, {
    prefs: { ttsFullScreen: 'auto', ttsContinuous: false, carLandscape: false, wakeLock: false },
    viewport: { width: 844, height: 390 },
    init: () => {
      window.actions = {};
      window.locks = 0;
      Object.defineProperty(navigator, 'wakeLock', { value: {
        async request(type) {
          if (type !== 'screen') throw Error('Unexpected lock');
          window.locks++;
          return { async release() { window.locks--; } };
        },
      } });
      navigator.mediaSession.setActionHandler = (key, fn) => { window.actions[key] = fn; };
    },
  });
  await page.goto(server.url + '#/r/hayomyom/2026-12-28');
  await page.waitForSelector('#rc .seg');
  await page.waitForFunction(() => !!window.R?.daily);
  await page.keyboard.press('p');
  await page.waitForSelector('#tts-fs:not([hidden])');
  await page.waitForFunction(() => window.R.speaker?.audio?.currentTime > 0);
  await page.click('#tts-fs-car');
  await page.waitForFunction(() => window.locks === 1);
  await page.click('#car-speed');
  const result = await page.evaluate(() => {
    window.actions.pause();
    const speaker = window.R.speaker;
    const first = speaker.i;
    window.actions.nexttrack();
    const { line1, line2, startMs } = speaker.queue[speaker.i];
    const rows = Array.from(document.querySelectorAll('#car-stage > div'));
    const state = {
      paused: speaker.audio.paused, speed: speaker.audio.playbackRate,
      moved: speaker.i === first + 1 && Math.abs(1000 * speaker.audio.currentTime - startMs) < 1,
      sync: rows.length === 2 && rows[0].textContent === line1 && rows[1].textContent === line2,
      fits: rows.every(el => el.scrollWidth <= el.clientWidth + 1),
    };
    window.actions.previoustrack();
    return { ...state, returned: speaker.i === first };
  });
  assert.deepEqual(result, { paused: true, speed: 1.15, moved: true, sync: true, fits: true, returned: true });
  for (const hidden of [true, false]) {
    await page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    await page.waitForFunction(expected => window.locks === expected, hidden ? 0 : 1);
  }
  await page.evaluate(() => window.actions.play());
  await page.waitForFunction(() => !window.R.speaker.audio.paused);
  await page.click('#car-exit');
  await page.waitForFunction(() => window.locks === 0 && !document.querySelector('#car-mode').open);
  assert.deepEqual(page.errors, []);
});
