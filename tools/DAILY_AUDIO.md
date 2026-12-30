# Daily audio v1

The public base is `daily-audio/` under the reader's deployment path. Both a web client and a native Android Auto client can fetch these UTF-8 JSON files with anonymous GETs. Resolve index URLs relative to the index and the descriptor audioUrl relative to the descriptor itself. Reject external URLs, redirects, traversal and unknown versions. Never append user identifiers, settings, text or playback positions.

## Index in manifest.json

```json
{
  "version": 1,
  "date": "2026-12-28",
  "lessons": [
    { "lessonId": "tanya", "title": "תניא", "url": "2026-12-28/tanya.json" }
  ]
}
```

The ISO civil date is the selected reader date. The build uses the Israel schedule. Only listed lessons are published. IDs are unique ASCII identifiers matching `^[a-zA-Z][a-zA-Z0-9_-]*$`. Reject mismatched dates or IDs. Missing files, stale indexes, an incompatible reading mode, invalid data or playback errors should select the available on-device player.

## Lesson in YYYY-MM-DD/lessonId.json

```json
{
  "lessonId": "tanya",
  "title": "תניא",
  "date": "2026-12-28",
  "audioUrl": "tanya.wav",
  "durationMs": 3024,
  "phrases": [
    {"startMs":0,"endMs":1452,"line1":"ראשית","line2":"חכמה","segmentId":"1"},
    {"startMs":1452,"endMs":3024,"line1":"יראת","line2":"השם","segmentId":"1"}
  ]
}
```

This short example illustrates the format. A real WAV and timings are included for `hayomyom`. Each nonempty lesson uses one mono WAV or MP3. Intervals in integer milliseconds start at zero and abut without overlap. The final exclusive end equals durationMs. Select the last startMs at or before the media playback position in milliseconds. Use the media clock after seeking, pausing or changing speed. Do not multiply the position by speed. Use gapless MP3 playback with encoder delay and padding removed, or WAV for sample-exact playback.

Render line1 and line2 as two centered RTL rows of plain text. A one-word phrase has an empty second row. Optional segmentId is the stable reader block ID, shared by consecutive phrases within the same segment. The optional zero-based sayIndex identifies the source speech part for native resume. The index may include audioUrl and durationMs as well as the descriptor URL. The web player uses it to resume or fall back within the lesson. Treat playback position and viewing preferences as device-local data.

## Build

Run from a complete reader checkout using Node 22. The default date is UTC today. Use `--date YYYY-MM-DD` to specify another date.

- `node tools/build-daily-audio.mjs --dry-run` validates the actual daily texts and all JSON structures without loading a voice, writing output or publishing synthetic timings.
- `node tools/build-daily-audio.mjs --lesson hayomyom` builds one WAV and replaces the index with just that lesson.
- `node tools/build-daily-audio.mjs --mp3` generates the six daily units with the bundled Noa voice and FFmpeg. The other units are chumash including Rashi, tehillim, tanya, rambam1 and rambam3. Only public source files are used. See site/voice/NOTICE.txt and the reader's source credits.

The generator synthesizes whole prosodic units (a sentence, verse or clause of up to 200 base letters, split only at punctuation) in one call each, never the 44-letter display cards. Each unit's model edge silence is trimmed (15 ms kept before the onset, 70 ms after the release), its active-speech loudness is normalized to -18 dBFS (gain within ±6 dB and at most 3 dB from the previous unit, soft limiter at -1 dBFS), and exactly the punctuation pause follows it as total silence: comma 160 ms, semicolon/etnachta 260 ms, colon 300 ms, period/sof pasuq 370 ms, paragraph end 500 ms. The display cards are then timed inside the continuous unit by letter weight, each boundary snapped to the nearest energy valley. Cumulative sample offsets are rounded only once per boundary, and the audio is exactly durationMs long. See site/js/audio-post.js. The scheduled Pages build publishes audio and text together after all lessons succeed. A regular site deployment restores the most recent daily cache if available. An expired cache simply leaves the reader with its local voices. This workflow requires Pages configured for GitHub Actions and the repository's bundled model and corpus. No preference backup, voice key or account is needed.
