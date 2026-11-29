# VOICE-PREVIEW-241 – echo / double voice (preview and ordinary read-aloud)

Dudi reported that the deep male voice had an extra echo, and sometimes sounded like two people speaking in unison a little apart. The screenshot showed Settings → "שמע דוגמה" with the pitch slider at −3. He then confirmed (t377u) that the same thing happens during ordinary read-aloud, not only the short preview.

## Causes

### 1. Preview: second PSOLA pass
The short MP3s are already rendered in each voice's timbre (`deep` = noa −8 semitones, formant ×0.82). When the slider was not 0, `playSample` ran `maleTimbre` again with only the slider offset on that already-shifted file. Mixing the first (deep) recording with a second, slightly lower copy produced a chorus / echo, worst on "קול גברי עמוק". Live read-aloud already used `{ semitones: -8 + slider, formant: 0.82 }` once and was not changed on this axis.

### 2. Preview: overlapping clicks
The pitch-shifted preview path is async (fetch + decode + PSOLA). A second click stopped only the *current* source, not an in-flight first request. When the first request later finished it started anyway, so two copies of the same sentence could play a short time apart.

### 3. Ordinary read-aloud: two Piper sources of the same chunk
`PiperSpeaker.play()` did not no-op when already playing, and `playPcm` assigned `this.src` to a new `AudioBufferSourceNode` (or replaced an `<audio>` src) without stopping the node that was already sounding. A second `play()` — Media Session's `play` handler (set while starting playback; some Android WebViews fire it when `playbackState` becomes `playing`), a double tap, or any other re-entrant start — scheduled a second source of the **same** chunk a moment later. That is "two people at the same pace, one a little after the other", and it is not limited to the preview or to pitch ≠ 0. Live synthesis itself stays a single `timbreFor(gender, pitch)` pass; recorded live-path PCM for deep / deep−3 did not show a second F0 series or a delayed envelope peak.

## Fix

- `previewSource(kind, pitch)` in `voice-pitch.js`: pitch 0 plays the baked file; otherwise male/deep/female start from `female.mp3` and apply `timbreFor(kind, pitch)` once (natural from `natural.mp3`). Havara previews stay on their own files.
- `playSample` takes the choice key, uses `previewSource`, and a `sampleGen` token so a stale request cannot start after a newer click.
- `PiperSpeaker.play()` returns immediately when `state === 'playing'` (resume still goes through `pause()` → `play()` because pause sets `state` to `paused`).
- `playPcm` always `stop()`s the previous BufferSource (and pauses the previous `<audio>`) before starting the new chunk.

No voice models were rebuilt. The short baked samples at pitch 0 are unchanged. `texts.js` / `tts-prep.js` / `g2p.js` were not touched. DATA_VERSION is unchanged.

- `applyPreviewTimbre`: a recorded file is already at normal tempo, so `maleTimbre` is applied first (correct pitch and formants, longer by ≈1/formant) and then a formant-preserving PSOLA time-stretch restores duration. The shrink uses a 40 Hz F0 floor so already-lowered notes stay voiced, and when time ≠ 1 psola's unvoiced mix uses OLA instead of interpolating `x[i/time]` (Codex r3; that raised unvoiced spectra and low notes the default 70 Hz tracker missed). Do not pre-shorten by resampling (Codex r2). Live `maleTimbre` still calls psola at time=1, so ordinary read-aloud is unchanged.
