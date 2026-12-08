#!/usr/bin/env python3
# Stands in for PowerShell + plcsim.ps1 in tests: same JSON-line protocol, a tiny PLC behind it.
import json, sys
tags = {}; types = {}; reads = []; names = {}; state = 'Run'; latch = False
def send(o): sys.stdout.write(json.dumps(o) + '\n'); sys.stdout.flush()
send({'hello': True, 'ok': True, 'dll': 'mock', 'ps': 'mock'})
known = None
for line in sys.stdin:
    if not line.strip(): continue
    q = json.loads(line); i = q.get('id'); c = q.get('cmd')
    if c == 'list': send({'id': i, 'ok': True, 'instances': ['PLC_1']})
    elif c == 'open':
        if q.get('instance') not in ('', 'PLC_1'): send({'id': i, 'ok': False, 'error': 'Instance does not exist (DoesNotExist)'}); continue
        known = {s['tag'] for s in q['signals'] if not s['tag'].startswith('NOPE')}
        names = {s['tag']: q.get('prefix', '') + s['tag'] for s in q['signals'] if s['tag'] in known}
        types = {s['tag']: s['t'] for s in q['signals']}
        reads = [s['tag'] for s in q['signals'] if s['d'] == 'Q' and s['tag'] in known]
        send({'id': i, 'ok': True, 'instance': 'PLC_1', 'state': state, 'missing': [s['tag'] for s in q['signals'] if s['tag'] not in known], 'tags': len(known)})
    elif c == 'x':
        for k, v in (q.get('w') or {}).items():
            if k in names: tags[k] = v
        if tags.get('OP1_Start'): latch = True
        if not tags.get('OP1_Stop', True) or not tags.get('OP1_EStop', True): latch = False
        run = latch and state == 'Run'
        send({'id': i, 'ok': True, 'values': {t: (run if t.endswith('_Run') else False) if types[t] == 'Bool' else 0 for t in reads}, 'state': state})
    elif c in ('run', 'stop'): state = 'Run' if c == 'run' else 'Stop'; send({'id': i, 'ok': True, 'state': state})
    elif c == 'close': send({'id': i, 'ok': True})
    elif c == 'quit': send({'id': i, 'ok': True}); break
    else: send({'id': i, 'ok': False, 'error': 'unknown command'})
