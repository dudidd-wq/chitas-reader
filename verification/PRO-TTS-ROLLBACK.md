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

Automatic protections already in the code: two crashes in 24 h (stale `*-load` sentinel or a visible stale one, or two
worker `onerror` crashes in a session) disable the pro voice (or Phonikud) on that device; every `pro-*` / `cloud-*`
error falls back to the existing engines (`R.cloudBroken` is separate from `R.proBroken`, and `cloud-personal` does not
disable cloud for non-personal lessons).
