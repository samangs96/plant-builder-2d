# A stand-in PLC for the I/O test: a pymodbus TCP client that works like a PLC scan.
# Every cycle (40 ms) it writes its outputs (coils, holding registers) to Plant Builder's Modbus server and reads
# the inputs (discrete inputs, input registers). The test program talks to it with one JSON object per line:
#   {"cmd":"cfg","di":N,"ir":N,"co":N,"hr":N}   sizes of the areas
#   {"cmd":"set","co":{"3":1},"hr":{"33":-5}}  new output values (kept until changed)
#   {"cmd":"get"}                               the last image read: {"di":[...],"ir":[...],"cyc":n}
import json, sys, threading, time
from pymodbus.client import ModbusTcpClient

port = int(sys.argv[1]) if len(sys.argv) > 1 else 1502
c = ModbusTcpClient('127.0.0.1', port=port)
for _ in range(50):
    if c.connect():
        break
    time.sleep(0.2)
lock = threading.Lock()
size = {'di': 1, 'ir': 1, 'co': 1, 'hr': 1}
out = {'co': {}, 'hr': {}}
img = {'di': [], 'ir': [], 'cyc': 0, 'err': ''}
stop = False


def u16(v):
    return int(v) & 0xFFFF


def s16(v):
    return v - 0x10000 if v & 0x8000 else v


def chunks(n, k):
    a = 0
    while a < n:
        yield a, min(k, n - a)
        a += k


def scan():
    while not stop:
        try:
            with lock:
                co = dict(out['co']); hr = dict(out['hr']); sz = dict(size)
            bits = [bool(co.get(i, 0)) for i in range(sz['co'])]
            for a, k in chunks(len(bits), 1900):
                r = c.write_coils(a, bits[a:a + k])
                if r.isError(): raise Exception('write_coils %s' % r)
            regs = [u16(hr.get(i, 0)) for i in range(sz['hr'])]
            for a, k in chunks(len(regs), 120):
                r = c.write_registers(a, regs[a:a + k])
                if r.isError(): raise Exception('write_registers %s' % r)
            di = []
            for a, k in chunks(sz['di'], 1900):
                r = c.read_discrete_inputs(a, count=k)
                if r.isError(): raise Exception('read_discrete_inputs %s' % r)
                di += [bool(x) for x in r.bits[:k]]
            ir = []
            for a, k in chunks(sz['ir'], 120):
                r = c.read_input_registers(a, count=k)
                if r.isError(): raise Exception('read_input_registers %s' % r)
                ir += [s16(x) for x in r.registers[:k]]
            with lock:
                img['di'] = di; img['ir'] = ir; img['cyc'] += 1; img['err'] = ''
        except Exception as ex:
            with lock:
                img['err'] = str(ex)
            time.sleep(0.2)
        time.sleep(0.04)


threading.Thread(target=scan, daemon=True).start()
for line in sys.stdin:
    if not line.strip():
        continue
    q = json.loads(line)
    cmd = q.get('cmd')
    if cmd == 'cfg':
        with lock:
            for k in size:
                size[k] = max(1, int(q.get(k, 1)))
            out['co'] = {}; out['hr'] = {}
        res = {'ok': True}
    elif cmd == 'set':
        with lock:
            for k, v in (q.get('co') or {}).items(): out['co'][int(k)] = 1 if v else 0
            for k, v in (q.get('hr') or {}).items(): out['hr'][int(k)] = int(v)
        res = {'ok': True}
    elif cmd == 'get':
        with lock:
            res = {'ok': True, 'di': img['di'], 'ir': img['ir'], 'cyc': img['cyc'], 'err': img['err']}
    elif cmd == 'quit':
        stop = True
        print(json.dumps({'ok': True})); sys.stdout.flush()
        break
    else:
        res = {'ok': False, 'error': 'unknown'}
    print(json.dumps(res)); sys.stdout.flush()
c.close()
