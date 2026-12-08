# BlueV3 – licence chain (pro voice, plan §5)

| Item | Licence | Source (pinned) |
|---|---|---|
| BlueV3 weights (text encoder, vector estimator, duration predictor) | MIT | notmax123/BlueV3 @0320f8ce, ONNX notmax123/BlueV3-onnx @e9fbcd90 |
| Vocoder (blue-codec) | CreativeML OpenRAIL-M – text shipped in `site/voice/pro/LICENSE.blue-codec.OpenRAIL-M.txt` (Attachment A passed to users) | notmax123/blue-codec @aff472c6 |
| Voices daniel / jonathan / yael / noa | LibriTTS-R speakers, CC BY 4.0 (dataset-level attribution) | BlueV3 voices/ |
| Hebrew training data | SententicDataTTS ("license: other") <- Chatterbox (MIT) + MamreTTS (CC BY-NC 4.0) <- SASPEECH (CC BY-NC-SA), ILSpeech (research/education only) | raw READMEs in /workspace/pro-tts/reports/licence-raw (not shipped) |
| Phonikud (optional) | MIT (DictaBERT CC BY 4.0) | Phonikud/phonikud-onnx @b806189f |
| ONNX Runtime Web | MIT | already shipped for Piper |

**Position.** No direct restriction on the weights (MIT). The strictest indirect term (ILSpeech: research and education)
is the same one already accepted for the natural male Piper voice (VOICE-188, 1.0.88). The files are marked NC-SA
conservatively; this app is free and non-commercial, with attribution.

**Gate.** The pro voice ships `hidden` until Dudi approves this sentence: "BlueV3 מופץ ב-MIT, אבל נתוני האימון שלו
נגזרים בעקיפין מ-ILSpeech ו-SASPEECH (מחקר/חינוך, NC-SA), כמו הקול הגברי שאישרת ב-1.0.88. לשימוש לא-מסחרי עם ייחוס בלבד".

**Unknown.** Possibly unreleased `real_data`; SententicDataTTS terms; Chatterbox reference speakers.

**Evaluation-only tools (not shipped):** wav2vec2-xlsr-53-espeak (Apache-2.0), ivrit-ai whisper-large-v3-turbo (ASR CER), UTMOSv2, DNSMOS.
