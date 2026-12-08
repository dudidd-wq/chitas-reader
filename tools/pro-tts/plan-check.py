# Plan consistency check (plan §9 rule). Usage: python3 tools/pro-tts/plan-check.py <plan.md>
#  - every K-key named in §7.1 also appears in §1;
#  - decisions.json: forbidden wording (stale decisions) must not appear in the normative §1–§12;
#  - every G0 exit item listed in decisions.json exists in §7's exit list.
import re, sys, json, os
s = open(sys.argv[1], encoding='utf8').read()
D = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'decisions.json'), encoding='utf8'))
sec = lambda a, b: s[s.index(a):s.index(b, s.index(a))]
norm = sec('## 1. ', "## נספח א'"); s1, s71, s7 = sec('## 1. ', '## 2. '), sec('### 7.1', '## 8. '), sec('## 7. ', '### 7.1')
keys = lambda t: set(re.sub(r'\(.*', '', k) for k in re.findall(r'K\d+(?:\([a-z′]+\))?', t))
problems = {'missing_in_s1': sorted(keys(s71) - keys(s1)), 'stale_wording': [], 'missing_g0_items': []}
for k, d in D.items():
    if isinstance(d, dict):
        for f in d['forbid']:
            for m in re.finditer(f, norm): problems['stale_wording'].append([k, norm[max(0, m.start() - 30):m.end() + 10]])
problems['missing_g0_items'] = [i for i in D['g0_items_required'] if ('\n' + i) not in s7]
print(json.dumps(problems, ensure_ascii=False)); sys.exit(1 if any(problems.values()) else 0)
