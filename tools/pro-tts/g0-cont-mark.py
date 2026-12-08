# G0 item 7 analysis: for each clause/voice compare the cut first part (cont ',' vs '') with the same point of the whole render.
# Subsequence DTW on MFCC finds where the cut's end falls in the whole render; then
#   fall_st  = median F0 (semitones) of the whole render's last 200 ms before that point minus the cut's last 200 ms (>0: the cut falls like a sentence end)
#   lengthen = cut speech duration / matched duration in the whole render (>1: final lengthening)
# The mark with the smaller mean positive fall and smaller lengthening wins. Usage: python g0-cont-mark.py <wavDir> [voices]
import sys, json, glob, os, numpy as np, librosa, parselmouth
W = sys.argv[1]; V = (sys.argv[2] if len(sys.argv) > 2 else 'daniel,yael').split(',')
items = json.load(open(f'{W}/items.json'))
def load(p):
    x, sr = librosa.load(p, sr=16000); x, _ = librosa.effects.trim(x, top_db=35); return x
def f0med(x):
    p = parselmouth.Sound(x, 16000).to_pitch(time_step=0.01, pitch_floor=60, pitch_ceiling=400).selected_array['frequency']; p = p[p > 0]
    return float(np.median(12 * np.log2(p / 100))) if len(p) >= 3 else None
res = {}
for v in V:
    for mark in ['comma', 'none']:
        falls, lens = [], []
        for it in items:
            full = load(f"{W}/{it['id']}_{v}_full.wav"); cut = load(f"{W}/{it['id']}_{v}_{mark}.wav")
            hop = 160; X = librosa.feature.mfcc(y=cut, sr=16000, n_mfcc=20, hop_length=hop); Y = librosa.feature.mfcc(y=full, sr=16000, n_mfcc=20, hop_length=hop)
            D, wp = librosa.sequence.dtw(X, Y, subseq=True); end = int(wp[0][1]) + 1  # wp is reversed: first pair = end
            tf = end * hop; w = int(0.2 * 16000)
            if tf < w + 1600: continue
            a, b = f0med(full[tf - w:tf]), f0med(cut[-w:])
            if a is not None and b is not None: falls.append(a - b)
            lens.append(len(cut) / tf)
        res[f'{v}_{mark}'] = {'n': len(lens), 'fallMeanSt': round(float(np.mean(falls)), 2), 'fallPosMeanSt': round(float(np.mean(np.maximum(falls, 0))), 2), 'fallP90St': round(float(np.percentile(falls, 90)), 2), 'lengthenMedian': round(float(np.median(lens)), 3), 'lengthenP90': round(float(np.percentile(lens, 90)), 3)}
score = {m: sum(res[f'{v}_{m}']['fallPosMeanSt'] + 10 * max(res[f'{v}_{m}']['lengthenMedian'] - 1, 0) for v in V) for m in ['comma', 'none']}
res['choice'] = min(score, key=score.get); res['score'] = {k: round(x, 3) for k, x in score.items()}
print(json.dumps(res, indent=1)); json.dump(res, open(f'{W}/../cont-mark.json', 'w'), indent=1)
