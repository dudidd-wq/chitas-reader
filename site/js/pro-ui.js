// UI of the pro voice (plan §4.4), loaded with import() only when flags.js says the pro voice is visible on this device.
// Settings: engine choice (pro / cloud), 2+2 voices, download / delete, self-test, optional Phonikud, cloud opt-in + key,
// storage per pack, "clear voice and cloud cache", and "analyse and read a text" (paste / .txt) with the analysis view.
import { PRO_VOICES, RTF_MAX, proSupported, proStatus, installPro, removePro, installPhonikud, removePhonikud, runSelfTest, selfTestResult, packBytes, loadVoclex, ProSpeaker, proReady, runPhonikud } from './pro-voice.js';
import { PHONIKUD_MODEL } from './pro-files.js';
import { analyze, SRC, phonikudInput, alignPhonikud, isLocked, skel } from './analyzer.js';
import { divineGuard, hasUnresolvedEin, SAFE_NAME } from './pro-guard.js';
import { chunkForPhonikud } from './phonikud-core.js';
import { Speaker } from './tts.js';
import { cloudOptedIn, setCloudOptIn, setCloudKey, deleteCloudKey, cloudKeyInfo } from './cloud.js';
import { isLowMem, isIOS, isMobile, resetCrashes } from './pro-checks.js';
import { savedFlags, isChromium, clearCoiMarker, proVoicePref, setProVoicePref, rememberEngine, previousEngine, proPhonikudPrepass, setProPhonikudPrepass } from './flags.js';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const escHtmlText = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* blocked */ } };
const lsDel = k => { try { localStorage.removeItem(k); } catch { /* blocked */ } };
const mb = n => Math.round(n / 1e6);
const AFTER_RELOAD = 'pro-selftest-after-reload', PH_MAX = 3000;
// 1.0.259: a phone does not get the one-time reload for cross-origin isolation. On a phone the reload looked like the
// screen "flew away" (the settings closed and the lesson came back), and the self-test right after it loads the ~85 MB of
// models with threads. A phone runs the self-test in place, on one thread; isolation starts on the next normal visit.
const deferReload = () => isMobile();
const RELOAD_LATER = ' ההאצה (כמה תהליכונים) תופעל בכניסה הבאה לאתר.';
export const REOPEN_SHEET = 'pro-reopen-tts-sheet';
let selfTestJob;
function startSelfTest() {
  if (selfTestJob) return selfTestJob;
  const job = selfTestJob = { message: 'מריץ בדיקה עצמית…' };
  job.done = Promise.resolve().then(() => runSelfTest(message => {
    job.message = message;
    if (job.status) job.status.textContent = message;
  })).finally(() => { selfTestJob = null; });
  return job;
}
const SAMPLE_TEXT = 'שָׁלוֹם! זֹאת דֻּגְמָה שֶׁל הַקּוֹל הַמִּקְצוֹעִי.';
const SAMPLE_NOT_READY = {
  'not-installed': 'יש להוריד את הקול המקצועי לפני השמעת דוגמה.',
  'no-selftest': 'יש להריץ בדיקה עצמית לפני השמעת דוגמה.',
  slow: 'הקול המקצועי לא עבר את הבדיקה העצמית במכשיר הזה.',
  crashes: 'הקול המקצועי הושבת אחרי קריסות. יש לרענן ולהריץ בדיקה עצמית.',
  '32bit': 'הקול המקצועי דורש מכשיר 64 סיביות.',
};
const SRC_LABEL = { [SRC.EDIT]: 'עריכה שלך', [SRC.SOURCE]: 'ניקוד המקור', [SRC.PHONIKUD]: 'Phonikud (משוער)', [SRC.VOCLEX]: 'מילון (משוער)', [SRC.RULES]: 'כללים (משוער)' };

/** ctx: {prefs, setPref, toast, onEngineChange} */
export function proSettingsHtml(prefs) {
  if (!proSupported()) return '<fieldset id="pro"><legend>קול מקצועי</legend><small>הדפדפן הזה אינו תומך בקול המקצועי.</small></fieldset>';
  const flags = savedFlags();
  const voices = g => PRO_VOICES.filter(v => v.gender === g).map(v => `<label><input type="radio" name="proVoice" value="${v.id}" ${proVoicePref() === v.id ? 'checked' : ''}>${esc(v.name)} (${g === 'male' ? 'גבר' : 'אישה'})</label>`).join('');
  return `<fieldset id="pro"><legend>קול מקצועי (ניסיוני)</legend>
    <div class="seg-ctl" role="radiogroup" aria-label="מנוע הקראה מקצועי">
      <label><input type="radio" name="proEngine" value="off" ${!['pro', 'cloud'].includes(prefs.ttsEngine) ? 'checked' : ''}>לא בשימוש</label>
      <label><input type="radio" name="proEngine" value="pro" ${prefs.ttsEngine === 'pro' ? 'checked' : ''}>מקצועי במכשיר</label>
      ${flags.cloud === 'on' ? `<label><input type="radio" name="proEngine" value="cloud" ${prefs.ttsEngine === 'cloud' ? 'checked' : ''}>ענן (מפתח Azure שלך)</label>` : ''}
    </div>
    <div id="pro-voices" class="seg-ctl" role="radiogroup" aria-label="קול מקצועי במכשיר">${voices('male')}${voices('female')}</div>
    <p class="row"><button type="button" class="btn ghost" id="pro-sample">השמעה לדוגמה</button></p>
    <p id="pro-st" role="status" aria-live="polite">בודק…</p>
    <progress id="pro-prog" max="1" value="0" hidden></progress>
    <p class="row"><button type="button" class="btn" id="pro-dl" hidden>הורדת הקול המקצועי (${mb(packBytes())} MB)</button>
      <button type="button" class="btn ghost" id="pro-test" hidden>בדיקה עצמית</button>
      <button type="button" class="btn ghost" id="pro-del" hidden>מחיקת הקול המקצועי</button></p>
    <div id="pro-ph"${isLowMem() ? ' hidden' : ''}><p class="row"><button type="button" class="btn ghost" id="pro-ph-dl">שיפור ניקוד לטקסט לא מנוקד – Phonikud (${mb(PHONIKUD_MODEL.size)} MB, מ-Hugging Face)</button>
      <button type="button" class="btn ghost" id="pro-ph-del" hidden>מחיקת Phonikud</button></p>
      <label class="check" id="pro-ph-opt" hidden><input type="checkbox" id="pro-ph-prepass" ${proPhonikudPrepass() ? 'checked' : ''}> שפר ניקוד לפני הקראה (לא בזמן אמת)</label>
      <small>רק לטקסט בלי ניקוד. משפר ניקוד במעבר מקדים לפני תחילת ההקראה (עד 3,000 תווים, לא בזמן אמת) כדי לא להעמיס זיכרון עם הקול.</small></div>
    ${isLowMem() ? `<small>${isIOS() ? 'באייפון' : 'במכשיר הזה'} טקסט לא מנוקד נקרא בניקוד משוער (מילון וכללים), ומסומן כך.</small>` : ''}
    <p class="row"><button type="button" class="btn" id="pro-analyze">נתח והקרא טקסט…</button></p>
    ${flags.cloud === 'on' ? `<details class="set-more" id="pro-cloud"><summary>ענן – Azure (מפתח שלך, בחירה מפורשת)</summary>
      <small>הקול בענן משתמש במשאב Azure Speech שלך (רמה חינמית F0). טקסט אישי – ספח, תהילים אישי, וכל טקסט מודבק או מקובץ – לעולם לא נשלח לענן. המפתח נשמר במכשיר, נקרא רק בתוך worker ולא מוצג שוב (מגן מפני דליפה לייצוא וללוגים, לא מפני XSS באותו אתר – השתמש רק במפתח F0 חינמי והגבל אותו במשאב Azure).</small>
      <label class="check"><input type="checkbox" id="pro-cloud-optin" ${cloudOptedIn() ? 'checked' : ''}> אני מסכים/ה שטקסט שיעורים (לא אישי) יישלח ל-Azure להקראה</label>
      <label class="field"><span>אזור (region)</span><input id="pro-cloud-region" placeholder="westeurope" autocomplete="off"></label>
      <label class="field"><span>מפתח</span><input id="pro-cloud-key" type="password" autocomplete="off"></label>
      <p class="row"><button type="button" class="btn ghost" id="pro-cloud-save">שמירת מפתח</button> <button type="button" class="btn ghost" id="pro-cloud-del">מחק מפתח</button></p>
      <p id="pro-cloud-st" role="status"></p></details>` : ''}
    <details class="set-more"><summary>פרטים ורישיונות</summary><small>הקול המקצועי: BlueV3 מאת notmax123 (משקלות MIT; vocoder ‏OpenRAIL-M; קולות LibriTTS-R ‏CC BY 4.0). נתוני האימון העבריים נגזרים בעקיפין מ-SASPEECH ‏(CC BY-NC-SA) ומ-ILSpeech (מחקר וחינוך) – לשימוש לא-מסחרי עם ייחוס בלבד, כמו הקול הגברי הטבעי. פרטים מלאים: THIRD-PARTY-NOTICES.txt. Phonikud ‏(MIT). מגבלות השימוש של רישיון OpenRAIL-M (נספח A) חלות גם על המשתמש: <a href="voice/pro/LICENSE.blue-codec.OpenRAIL-M.txt" target="_blank" rel="noopener">טקסט הרישיון</a>. הכול מורד מאתר זה (Phonikud – מ-Hugging Face) ופועל בלי רשת. ההטעמה: לפי הטעמים כשיש, אחרת לפי רשימת החריגים ומודל הסיומות של הקול הקיים (מהתורה ומהתהילים); הפרדת הומוגרפים לפי הקשר, וזיהוי ארמית ויידיש בטקסט לא מנוקד – עדיין לא. ניקוד חסר מסומן "משוער" בתצוגת הניתוח.</small></details>
  </fieldset>`;
}
export async function bindProSettings(root, ctx) {
  const st = root.querySelector('#pro-st'); if (!st?.isConnected) return;
  const dl = root.querySelector('#pro-dl'), del = root.querySelector('#pro-del'), test = root.querySelector('#pro-test'), prog = root.querySelector('#pro-prog');
  const phdl = root.querySelector('#pro-ph-dl'), phdel = root.querySelector('#pro-ph-del'), phopt = root.querySelector('#pro-ph-opt'), phpre = root.querySelector('#pro-ph-prepass');
  const refresh = async (isCurrent = () => true) => {
    const s = await proStatus(), t = selfTestResult(), r = await proReady();
    if (!st.isConnected || selfTestJob || test.disabled || !isCurrent()) return;
    dl.hidden = s.pack; del.hidden = !s.pack; test.hidden = !s.pack;
    if (phdl) { phdl.hidden = s.phonikud || !s.pack; phdel.hidden = !s.phonikud; if (phopt) phopt.hidden = !s.phonikud; }
    st.textContent = !s.pack ? 'הקול המקצועי אינו מותקן. ההורדה רק בלחיצה.'
      : r.reason === 'crashes' ? 'הקול המקצועי הושבת במכשיר אחרי שתי קריסות ביממה. יש לרענן את הדף ואז להריץ "בדיקה עצמית".'
      : !t || r.reason === 'no-selftest' ? 'מותקן. נדרשת בדיקה עצמית (כחצי דקה) לפני השימוש.'
      : (t.ok || (t.reason === 'slow' && typeof t.rtf === 'number' && t.rtf <= RTF_MAX)) ? `מותקן ועבר בדיקה (מהירות ${t.rtf.toFixed(2)}, ${t.threads} תהליכונים${t.coi ? '' : ', מצב תהליכון יחיד'}).`
      : t.reason === '32bit' ? 'המכשיר לא תומך (32 סיביות).' : `המכשיר איטי מדי לקול המקצועי (מהירות ${t.rtf?.toFixed(2)} > ${RTF_MAX}). ההקראה תמשיך בקול הקיים.`;
  };
  const showSelfTest = async () => {
    ctx.stopSample?.();
    const job = startSelfTest();
    job.status = st;
    st.textContent = job.message;
    test.hidden = false; test.disabled = true;
    try {
      await job.done;
      test.disabled = false;
      await refresh();
    } catch (e) {
      st.textContent = 'הבדיקה העצמית נכשלה (' + (e?.message || e) + '). ההקראה תמשיך בקול הקיים.';
    } finally { test.disabled = false; }
  };
  root.querySelector('#pro-sample')?.addEventListener('click', async () => {
    const { isCurrent, setSource } = ctx.beginSample();
    if (selfTestJob) { ctx.toast('הבדיקה העצמית פועלת. אפשר להשמיע דוגמה כשהיא תסתיים.'); return; }
    const failed = () => { if (isCurrent()) st.textContent = 'לא ניתן להשמיע דוגמה של הקול המקצועי.'; };
    const speaker = new ProSpeaker({ onError: failed });
    try {
      if (!speaker.usesForegroundAudio()) speaker.ctx();
      const ready = await proReady();
      if (!isCurrent()) return;
      if (!ready.ok) { st.textContent = SAMPLE_NOT_READY[ready.reason] || 'הקול המקצועי אינו זמין להשמעת דוגמה.'; return; }
      await refresh(isCurrent);
      if (!isCurrent()) return;
      ctx.pauseReading();
      setSource({ stop: () => speaker.stop(true) });
      speaker.load([{ parts: [SAMPLE_TEXT] }], { proVoice: proVoicePref(), havara: ctx.prefs.ttsHavara, guardNames: true, preview: true }, { title: 'דוגמת קול מקצועי' });
      speaker.startAt(0);
    } catch { failed(); }
  });
  (root.closest?.('form') || root).addEventListener('change', e => {
    if (e.target.name === 'proVoice') { setProVoicePref(e.target.value); ctx.onVoiceChange?.(e.target.value); }
    // "not in use" goes back to the engine the reader had before (Piper stays Piper), never silently to the browser voice
    if (e.target.name === 'proEngine') { const v = e.target.value; if (v !== 'off' && !['pro', 'cloud'].includes(ctx.prefs.ttsEngine)) rememberEngine(ctx.prefs.ttsEngine); ctx.setPref('ttsEngine', v === 'off' ? previousEngine() : v); ctx.onEngineChange?.(); }
  });
  dl.addEventListener('click', async () => {
    dl.disabled = true; prog.hidden = false;
    try {
      await installPro((d, t) => { prog.value = d / t; st.textContent = `מוריד… ${mb(d)} מתוך ${mb(t)} MB`; }); const marked = await enableCOI();
      // threads need cross-origin isolation, which starts on the next page load: reload once, then the self-test runs by itself
      if (marked && !globalThis.crossOriginIsolated && navigator.serviceWorker?.controller && !deferReload()) { lsSet(AFTER_RELOAD, '1'); lsSet(REOPEN_SHEET, '1'); st.textContent = 'הורד. מרענן את הדף פעם אחת להפעלת האצה…'; setTimeout(() => location.reload(), 900); return; }
      await showSelfTest();
      if (deferReload() && !globalThis.crossOriginIsolated && marked) st.textContent += RELOAD_LATER;
    }
    catch (e) { ctx.toast(e.code === 'quota' ? 'אין מספיק מקום במכשיר להורדה.' : `ההורדה נכשלה (${e.message}).`); await refresh(); }
    finally { dl.disabled = false; prog.hidden = true; }
  });
  test.addEventListener('click', async () => {
    // a device that lost its isolation marker (kill switch, ?no-coi=1, a failed reload) gets it back first, then tests
    if (isChromium() && !globalThis.crossOriginIsolated && navigator.serviceWorker?.controller && savedFlags().coi !== 'off' && !deferReload()) { resetCrashes(); await enableCOI(); lsSet(AFTER_RELOAD, '1'); lsSet(REOPEN_SHEET, '1'); st.textContent = 'מרענן את הדף פעם אחת להפעלת האצה…'; setTimeout(() => location.reload(), 900); return; }
    resetCrashes(); await showSelfTest(); });
  del.addEventListener('click', async () => { if (selfTestJob || !confirm('למחוק את הקול המקצועי מהמכשיר?')) return; ctx.stopSample(); await removePro(); await disableCOI(); if (['pro'].includes(ctx.prefs.ttsEngine)) ctx.setPref('ttsEngine', previousEngine()); refresh(); });
  phdl?.addEventListener('click', async () => { phdl.disabled = true; prog.hidden = false; try { await installPhonikud((d, t) => { prog.value = d / t; st.textContent = `מוריד Phonikud… ${mb(d)} מתוך ${mb(t)} MB`; }); } catch (e) { ctx.toast(`ההורדה נכשלה (${e.message}).`); } finally { phdl.disabled = false; prog.hidden = true; refresh(); } });
  phdel?.addEventListener('click', async () => { await removePhonikud(); refresh(); });
  phpre?.addEventListener('change', e => setProPhonikudPrepass(e.target.checked));
  root.querySelector('#pro-analyze')?.addEventListener('click', () => openAnalyze(ctx));
  const cst = root.querySelector('#pro-cloud-st');
  if (cst) {
    const cinfo = async () => { try { const i = await cloudKeyInfo(), u = i.usage?.month === new Date().toISOString().slice(0, 7) ? i.usage.chars : 0; cst.textContent = (i.has ? `מפתח שמור (אזור ${i.region}).` : 'אין מפתח שמור.') + (cloudOptedIn() ? ' הסכמה: ניתנה.' : ' הסכמה: לא ניתנה – הענן לא ישמש.') + ` החודש: ${u.toLocaleString('he')} מתוך 450,000 תווים (מונה מקומי).`; } catch { cst.textContent = ''; } };
    root.querySelector('#pro-cloud-optin').addEventListener('change', e => { setCloudOptIn(e.target.checked); cinfo(); });
    root.querySelector('#pro-cloud-save').addEventListener('click', async () => { const k = root.querySelector('#pro-cloud-key'), r = root.querySelector('#pro-cloud-region'); try { await setCloudKey(k.value, r.value); k.value = ''; cinfo(); } catch { ctx.toast('המפתח או האזור אינם בפורמט תקין.'); } });
    root.querySelector('#pro-cloud-del').addEventListener('click', async () => { await deleteCloudKey(); cinfo(); });
    cinfo();
  }
  if (lsGet(AFTER_RELOAD)) { lsDel(AFTER_RELOAD); resetCrashes(); return showSelfTest(); }
  if (selfTestJob) return showSelfTest();
  return refresh();
}
/** COI on this device only (the SW adds the headers on the next navigation) – §8.2. Chromium only: Safari and Firefox
 *  never get the marker (their pro voice runs single-threaded, as its self-test measured). */
export async function enableCOI() { if (!isChromium()) return false; try { await (await caches.open('pro-state')).put('coi-device', new Response('1')); navigator.serviceWorker?.controller?.postMessage({ type: 'coi-device' }); return true; } catch { return false; } }
export const disableCOI = clearCoiMarker;

// ---------------- "נתח והקרא טקסט" ----------------
function analysisHtml(ana) {
  return ana.words.map((w, k) => `<span class="pro-w pro-${w.src}" data-k="${k}" title="${esc(SRC_LABEL[w.src] || w.src)}${w.rung ? ' · ' + w.rung : ''}" tabindex="0">${esc(w.niq)}</span>`).join(' ')
    + (ana.notes.length ? `<p class="hint">${ana.notes.map(n => n.kind === 'emoji' ? `דילוג על סמל ${esc(n.text)}` : n.kind === 'latin' ? `"${esc(n.text)}" – יוכרז "טקסט באנגלית"` : n.kind === 'url' ? 'קישור – יוכרז "קישור"' : n.kind === 'script' ? `"${esc(n.text)}" – יוכרז "טקסט בשפה אחרת"` : `תו לא מוכר ${esc(n.text)}`).join(' · ')}</p>` : '');
}
export async function openAnalyze(ctx) {
  const dlg = document.createElement('dialog'); dlg.className = 'pro-analyze'; dlg.setAttribute('aria-label', 'נתח והקרא טקסט');
  dlg.innerHTML = `<form method="dialog"><h2>נתח והקרא טקסט</h2>
    <small>הטקסט נשאר במכשיר (אישי – לא נשלח לענן). צבע לכל מילה לפי מקור הניקוד; לחיצה על מילה – עריכה.</small>
    <textarea id="pa-in" rows="6" dir="rtl" placeholder="הדבק כאן טקסט, או בחר קובץ ‎.txt"></textarea>
    <p class="row"><input type="file" id="pa-file" accept=".txt,text/plain"> <button type="button" class="btn ghost" id="pa-go">נתח</button>
      <button type="button" class="btn ghost" id="pa-ph" hidden>שפר ניקוד לפני הקראה</button> <button type="button" class="btn" id="pa-read">הקרא</button> <button class="btn ghost">סגור</button></p>
    <div id="pa-out" dir="rtl" class="pro-view"></div><p id="pa-st" role="status"></p></form>`;
  document.body.append(dlg); dlg.showModal();
  const $ = s => dlg.querySelector(s);
  const input = $('#pa-in'), out = $('#pa-out'), status = $('#pa-st');
  let revision, speaker, version = 0, fileRequest = 0, readRequest = 0;
  // A replacement can have the same contents and word offsets as the earlier paste.
  const current = (replace = false) => {
    const value = input.value;
    if (replace || revision?.value !== value) {
      revision?.pending?.abort();
      speaker?.stop(true); speaker = null;
      revision = { version: ++version, value, text: divineGuard(value.slice(0, 20000)).text, edits: new Map(), ana: null, phonikud: null, pending: null };
      out.replaceChildren();
      status.textContent = '';
    }
    return revision;
  };
  const isCurrent = rev => rev.version === current().version;
  const replaceInput = () => { fileRequest++; current(true); };
  input.addEventListener('input', replaceInput);
  input.addEventListener('paste', replaceInput);
  dlg.addEventListener('close', () => { revision?.pending?.abort(); speaker?.stop(true); dlg.remove(); });
  const [lex, ready] = await Promise.all([loadVoclex(), proReady()]);
  if (!dlg.open) return;
  $('#pa-ph').hidden = !ready.phonikud;
  const run = () => {
    const rev = current();
    const ana = rev.ana = analyze(rev.text, { lex, edits: rev.edits, phonikud: rev.phonikud });
    out.innerHTML = analysisHtml(ana);
    const est = ana.words.filter(w => w.estimated).length;
    status.textContent = `${ana.words.length} מילים · ${est} בניקוד משוער`;
    return ana;
  };
  $('#pa-file').addEventListener('change', async e => {
    const f = e.target.files?.[0], id = ++fileRequest, rev = current();
    if (!f) return;
    e.target.value = ''; // allow the same file to be selected again
    try {
      const text = await f.text();
      if (!dlg.open || id !== fileRequest || !isCurrent(rev)) return;
      input.value = text.slice(0, 20000);
      current(true);
      run();
    } catch {
      if (dlg.open && id === fileRequest && isCurrent(rev)) status.textContent = 'לא ניתן לקרוא את הקובץ';
    }
  });
  $('#pa-go').addEventListener('click', run);
  out.addEventListener('click', e => {
    const k = e.target.dataset?.k;
    if (k == null) return;
    const rev = current(), w = rev.ana?.words[Number(k)];
    if (!w || isLocked(w.orig) || w.orig.includes(SAFE_NAME)) return;
    const v = prompt('ניקוד המילה (אפשר להוסיף טעם):', w.niq)?.trim();
    if (v && isCurrent(rev)) {
      rev.edits.set(`${w.offset}:${skel(w.orig)}`, v);
      run();
    }
  });
  $('#pa-ph').addEventListener('click', async () => {
    // runPhonikud takes the swap lock: the reading stops and BlueV3 is terminated before Phonikud loads (never both alive)
    const rev = current(), ac = new AbortController();
    rev.pending?.abort();
    rev.pending = ac;
    rev.phonikud = null;
    const { words } = run();
    const text = rev.text.slice(0, PH_MAX);
    status.textContent = 'משפר ניקוד (במכשיר)…';
    speaker?.stop(true);
    try {
      const r = await runPhonikud(chunkForPhonikud(phonikudInput(text)), { signal: ac.signal });
      if (!dlg.open || !isCurrent(rev) || rev.pending !== ac) return;
      // aligned by consonant skeleton to the analyzer's own words (a word Phonikud split or merged is simply left out)
      rev.phonikud = alignPhonikud(words, r.out.join(' '));
      run();
      status.textContent += ` · Phonikud: ${rev.phonikud.size} מילים (${Math.round((r.loadMs + r.runMs) / 1000)} שנ')` + (rev.text.length > PH_MAX ? ` · שיפור הניקוד חל על ${PH_MAX.toLocaleString('he')} התווים הראשונים בלבד` : '');
    } catch (e) {
      if (dlg.open && isCurrent(rev) && rev.pending === ac && e?.code !== 'phonikud-aborted') status.textContent = 'השיפור נכשל: ' + e.message;
    } finally {
      if (rev.pending === ac) rev.pending = null;
    }
  });
  $('#pa-read').addEventListener('click', async () => {
    ctx.stopSample?.();
    const id = ++readRequest, rev = current();
    const r = await proReady();
    if (!dlg.open || id !== readRequest || !isCurrent(rev)) return;
    const { text } = run();
    if (!r.ok) { ctx.toast('הקול המקצועי אינו מוכן (הורדה ובדיקה עצמית בהגדרות).'); return; }
    if (!text) return;
    if (hasUnresolvedEin(text)) { ctx.toast('יש לנקד את המילה אין לפני ההקראה. לחצו על המילה כדי לערוך אותה.'); return; }
    ctx.stopSample?.();
    speaker?.stop(true);
    // the analysed text itself (numbers, punctuation, user edits, LOCKED Divine-Name substitutes and announced URLs /
    // other scripts included) – never pass paste-level edits into ProSpeaker.load where pauseChunks resets word indices
    const segments = [{ parts: [escHtmlText(text)], primaryParts: [/\u05AB/.test(text)] }];
    const opts = { rate: ctx.prefs.ttsRate, havara: ctx.prefs.ttsHavara, proVoice: proVoicePref(), lex, phonikud: false, divineName: ctx.prefs.ttsDivineOral, personal: true, guardNames: true };
    const meta = { title: 'טקסט מודבק' };
    const stopped = code => ctx.toast('ההקראה נעצרה (' + code + ')');
    const pro = new ProSpeaker({ onError: code => {
      if (speaker !== pro || !dlg.open || !isCurrent(rev)) return;
      if (code !== 'pro-divine-text') { stopped(code); return; }
      speaker = new Speaker({ onError: stopped });
      speaker.load(segments, { ...opts, stress: true }, meta);
      speaker.startAt(0);
    } });
    speaker = pro;
    speaker.onNotice = m => ctx.toast(m);
    speaker.load(segments, opts, meta);
    speaker.startAt(0);
  });
}
