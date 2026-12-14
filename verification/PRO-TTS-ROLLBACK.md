# Pro voice – rollback runbook (plan §8.2)

Order: fastest and least invasive first. None of these touches the reader's saved data (progress, prefs, lessons).

1. **Hide everything new (seconds, no deploy of code):** edit `site/flags.json` on main to `{"pro":"off", ...}` and
   push. `flags.js` reads it with `no-store` on the next start; the settings section disappears and `ttsToggle`
   falls back to Piper / the device voice (`ttsEngine()` treats `pro`/`cloud` as "Piper if installed, else web").
2. **Turn cross-origin isolation off remotely:** `"coi":"off"` in `site/flags.json`. The service worker refreshes
   `flags.json` asynchronously in the background (no-store, 1.5 s timeout, single-flight, at most every 10 min) without
   blocking requests, persists `'coi-flag'` = `'off'` in `'pro-state'`, and stops adding COOP/COEP on the next
   navigation. The pro voice keeps working single-threaded where its self-test allows; otherwise it falls back.
3. **Cloud off:** `"cloud":"off"` – the cloud engine option disappears; a saved choice falls back to the device.
4. **One tab / one device (no deploy):**
   - `?no-coi=1` clears the `'coi-device'` marker in `'pro-state'` on that device (`coiStartup()` -> `clearCoiMarker()`).
   - `?safe=1` disables everything new for that tab (`sessionStorage`) **and** clears the `'coi-device'` marker.
5. **Emergency Service Worker kill switch (`site/sw-kill.js`):** if an SW bug ever prevents pages from loading, copy
   `site/sw-kill.js` over `site/sw.js` and push. Browsers fetch `sw.js` bypassing HTTP cache, install `sw-kill.js`, which
   deletes `'coi-device'` from `'pro-state'`, calls `self.registration.unregister()`, and navigates open windows from the
   network. All saved lessons, progress, preferences and voice caches remain untouched.
6. **Full code rollback:** revert the merge commit on main (`git revert -m 1 <merge>`), bump `VERSION` in `site/sw.js`,
   push. The old shell is restored on the next start. The `voice-pro-v1` and `pro-state` caches are inert without the
   code (the old SW serves `/voice/` from `voice-v1` only, and adds no COI headers).
7. **Per device (by the reader):** Settings → קול מקצועי → "מחיקת הקול המקצועי" (deletes `voice-pro-v1` and the COI
   opt-in); "מחק מפתח" deletes the Azure key from IndexedDB `pro-cloud`.

Two crashes in 24 h (stale `*-load` sentinel or a visible stale one, or two worker `onerror` crashes in a session)
disable the pro voice or Phonikud on that device. The app falls back to the installed regular voice on pro or cloud
errors including `divine-text`. The fallback checks its own synthesis input. A `divine-ipa` or `geresh-bare` error in
Pro or Piper stops playback before inference and keeps the lesson unread. Cloud and pro failures are tracked independently.
The cloud remains available for eligible lessons after a personal-text refusal.

### Round 4 operational notes

Screen lock / `visibilitychange: hidden` cancels a Phonikud pre-pass even during initial play. The reader is notified and can continue with estimated pointing; a new load() or page reload can run the pre-pass again (pause/resume on the same ProSpeaker does not restart it). This bounds background memory. After two in-page worker crashes, reload the page and then run self-test; clearing the persistent crash log alone does not bypass the in-page cap.

The runtime still rejects seven known fused-prefix geresh tokens from shared tts-prep: `בֵּיתחי'`, `גִּימֶל|בחי'`, `הֵאוי'`, `שֶׁ"הוֹי'`, `בְּי'`, `שֶׁבְּי'`, `אָלֶףוע'`. The corpus test identifies the affected lesson paths. Tanya, Iggeret HaKodesh 29 now expands `וְ״ד׳ מֵאוֹת` to `וְאַרְבַּע מֵאוֹת` during speech preparation.

Round 4's offline evidence includes actual browser `#pa-read` edits in sentences 2 and 3 and negative-command corpus regressions. It does not establish absence of acoustic omissions, repeated audio, or mispronunciation in live ONNX output. The round-4 box-ASR status below is superseded by the round-5 Name result: DIVINE 8 name rows, 0 failures. Additional negation ASR items are optional follow-up; no model downloads or paid/cloud calls were made in this fix round.
