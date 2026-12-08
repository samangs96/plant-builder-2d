# Stand-in PLC for the OPC UA transport test: an asyncua server with one variable per signal under object PlantIO
# (node ids ns=2;s=PlantIO.<tag>, like a GVL PlantIO on a CODESYS or TwinCAT OPC UA server).
# stdin JSON lines: {"cmd":"set","v":{"CV1_Run":true}}  writes outputs;  {"cmd":"get"} -> {"v":{tag:value}}
import asyncio, json, sys, threading
from asyncua import Server, ua

sigs = json.loads(sys.argv[2]) if len(sys.argv) > 2 else []
port = int(sys.argv[1])


async def main():
    srv = Server()
    await srv.init()
    srv.set_endpoint('opc.tcp://127.0.0.1:%d' % port)
    srv.set_security_policy([ua.SecurityPolicyType.NoSecurity])
    ns = await srv.register_namespace('urn:plantbuilder:test')
    obj = await srv.nodes.objects.add_object(ua.NodeId('PlantIO', ns), 'PlantIO')
    nodes = {}
    for s in sigs:
        vt = ua.VariantType.Boolean if s['t'] == 'Bool' else ua.VariantType.Int16
        v = await obj.add_variable(ua.NodeId('PlantIO.' + s['tag'], ns), s['tag'], ua.Variant(False if s['t'] == 'Bool' else 0, vt))
        await v.set_writable()
        nodes[s['tag']] = (v, vt)
    q = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def reader():
        for line in sys.stdin:
            loop.call_soon_threadsafe(q.put_nowait, line)
        loop.call_soon_threadsafe(q.put_nowait, None)
    threading.Thread(target=reader, daemon=True).start()
    async with srv:
        print(json.dumps({'ok': True, 'ready': True, 'ns': ns})); sys.stdout.flush()
        while True:
            line = await q.get()
            if line is None:
                break
            m = json.loads(line)
            if m['cmd'] == 'set':
                for t, val in m['v'].items():
                    n, vt = nodes[t]
                    await n.write_value(ua.DataValue(ua.Variant(bool(val) if vt == ua.VariantType.Boolean else int(val), vt)))
                res = {'ok': True}
            elif m['cmd'] == 'get':
                res = {'ok': True, 'v': {t: (await n.read_value()) for t, (n, vt) in nodes.items()}}
            elif m['cmd'] == 'quit':
                print(json.dumps({'ok': True})); sys.stdout.flush(); break
            else:
                res = {'ok': False}
            print(json.dumps(res)); sys.stdout.flush()

asyncio.run(main())
