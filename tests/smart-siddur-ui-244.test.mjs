// 1.0.244 smart siddur in the reader: status line, folded runs (not read while closed), show-all, settings switch.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve, launch, pageWith } from './helpers.mjs';

let srv, browser;
before(async () => { srv = await serve(); browser = await launch(); });
after(async () => { await browser?.close(); srv?.close(); });

const open = async (when, hash, prefs = {}) => {
  const p = await pageWith(browser, srv.url, { prefs: { smartSiddur: true, layout: 'scroll', ...prefs } });
  await p.clock.setFixedTime(new Date(when));
  await p.goto(srv.url + hash); await p.waitForSelector('#rc .seg'); await p.waitForSelector('#sid-smart');
  return p;
};

test('1.0.244: Friday Mincha – Tachanun folded, status line, a fold opens and joins the read-aloud', async () => {
  const p = await open('2027-01-15T14:30:00+02:00', '#/s/mincha/3');
  assert.match(await p.locator('#sid-smart .ss-main').textContent(), /יום שישי.*מנחה/);
  const btn = p.locator('.sid-fold-btn', { hasText: 'תחנון' }).first();
  assert.equal(await btn.getAttribute('aria-expanded'), 'false');
  const body = btn.locator('xpath=following-sibling::div[1]');
  assert.equal(await body.isHidden(), true);
  const n0 = await p.evaluate(() => [...document.querySelectorAll('#rc .seg')].filter(e => !e.closest('.sid-fold-body[hidden]')).length);
  await btn.click();
  assert.equal(await btn.getAttribute('aria-expanded'), 'true');
  assert.equal(await body.isVisible(), true);
  const n1 = await p.evaluate(() => [...document.querySelectorAll('#rc .seg')].filter(e => !e.closest('.sid-fold-body[hidden]')).length);
  assert.ok(n1 > n0);
  assert.deepEqual(p.errors, []); await p.context().close();
});

test('1.0.244: Thursday Mincha shows Tachanun; "show all" and a chosen day from the status line', async () => {
  const p = await open('2027-01-14T14:30:00+02:00', '#/s/mincha/3');
  assert.equal(await p.locator('.sid-fold-btn', { hasText: 'תחנון' }).count(), 0);
  await p.click('#sid-smart [data-ss=panel]');
  await p.check('#sid-smart input[name=ss-mode][value=all]');
  await p.click('#sid-smart [data-ss=apply]');
  await p.waitForFunction(() => /כל החלופות/.test(document.querySelector('#sid-smart')?.textContent || ''));
  assert.equal(await p.locator('.sid-fold').count(), 0);
  await p.click('#sid-smart [data-ss=panel]');
  await p.check('#sid-smart input[name=ss-mode][value=pick]');
  await p.fill('#ss-date', '2027-01-15');
  await p.click('#sid-smart [data-ss=apply]');
  await p.waitForFunction(() => /\(נבחר\)/.test(document.querySelector('#sid-smart')?.textContent || ''));
  assert.ok(await p.locator('.sid-fold-btn', { hasText: 'תחנון' }).count() > 0);
  assert.deepEqual(p.errors, []); await p.context().close();
});

test('1.0.244: Shemini Atzeret asks which prayer; Birkat haMazon after a Shabbat meal offers the meal-start choice', async () => {
  const p = await open('2026-10-03T09:00:00+03:00', '#/s/shacharit/3');
  assert.match(await p.locator('#sid-smart .ss-seam').textContent(), /מתחילים לומר/);
  await p.click('#sid-smart [data-ss-svc=musaf]');
  await p.waitForFunction(() => /מוסף/.test(document.querySelector('#sid-smart .ss-main')?.textContent || ''));
  assert.ok(await p.locator('.sid-fold-btn', { hasText: 'מוֹרִיד הַטָּל' }).count() > 0);
  await p.context().close();
  const q = await open('2027-01-09T17:40:00+02:00', '#/s/brachot/4');
  assert.equal(await q.locator('#sid-smart [data-ss-meal="1"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await q.locator('.sid-fold-btn', { hasText: 'רְצֵה' }).count(), 0);
  await q.click('#sid-smart [data-ss-meal="0"]');
  await q.waitForFunction(() => document.querySelector('#sid-smart [data-ss-meal="0"]')?.getAttribute('aria-pressed') === 'true');
  assert.ok(await q.locator('.sid-fold-btn', { hasText: 'רְצֵה' }).count() > 0);
  assert.deepEqual(q.errors, []); await q.context().close();
});

test('1.0.244: the smart siddur can be turned off in the settings; then everything is shown', async () => {
  const p = await open('2027-01-15T14:30:00+02:00', '#/s/mincha/3');
  await p.evaluate(() => document.getElementById('b-aa').click());
  await p.locator('#sheet input[name=smartSiddur]').uncheck();
  await p.waitForFunction(() => document.querySelector('#sid-smart')?.classList.contains('off'));
  assert.equal(await p.locator('.sid-fold').count(), 0);
  assert.deepEqual(p.errors, []); await p.context().close();
});
