# Plan consistency check (plan §9 rule): every K-key named in §7.1 also appears in §1, and no forbidden unconditional wording remains.
# Usage: python3 tools/pro-tts/plan-check.py /workspace/plans/pro-tts-plan.md
import re, sys
s = open(sys.argv[1], encoding='utf8').read()
sec = lambda a, b: s[s.index(a):s.index(b, s.index(a))]
s1, s71 = sec('## 1. ', '## 2. '), sec('### 7.1', '## 8. ')
keys = lambda t: set(re.findall(r'K\d+(?:\([a-z′]+\))?', t))
k1 = {re.sub(r'\(.*', '', k) for k in keys(s1)}; missing = sorted(k for k in keys(s71) if re.sub(r'\(.*', '', k) not in k1)
bad = [m.start() for m in re.finditer('ממליץ להוריד Phonikud לפני הקראה\\*\\*(?! – כש-Phonikud זמין)', s)]
print({'missing_in_s1': missing, 'unconditional_phonikud_reco': len(bad)}); sys.exit(1 if missing or bad else 0)
