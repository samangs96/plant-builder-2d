"""
Fake PLC for testing Plant Builder without TIA Portal.

Reads mapping.json (the one from the PLC kit of your plant), runs an OPC UA server on
opc.tcp://127.0.0.1:4840 with the node ids an S7-1500 exposes for a DB "PlantIO"
(ns=3;s="PlantIO"."CV1_Run" ...), and executes the same starter logic as PlantLogic.scl:
line start/stop from the operator panel, stations with stopper, conveyors, pusher, lamps, valves.

    python fake_plc.py [--mapping mapping.json]
"""
import argparse
import asyncio
import json
import logging
import pathlib

from asyncua import Server, ua

HERE = pathlib.Path(__file__).resolve().parent
VT = {"Int": ua.VariantType.Int16, "Bool": ua.VariantType.Boolean, "Real": ua.VariantType.Float, "DInt": ua.VariantType.Int32,
      "Word": ua.VariantType.UInt16, "DWord": ua.VariantType.UInt32}
DEFAULT = {"Int": 0, "Bool": False, "Real": 0.0, "DInt": 0, "Word": 0, "DWord": 0}
PROG = {"filler": ("Fill", "Full"), "doser": ("Dose", "Full"), "palletizer": ("Load", "Full"), "wrapper": ("Wrap", "Done"), "labeler": ("Lab", "Done")}


class Logic:
    """Python twin of the generated PlantLogic.scl."""

    def __init__(self, plant):
        self.plant = plant
        self.run = True
        self.seq, self.tmr, self.done, self.latch, self.q = {}, {}, {}, {}, {}
        self.panel = next((e for e in plant if e["type"] == "panel"), None)

    def step(self, v, dt):
        q, run = self.q, self.run
        if self.panel:
            p = self.panel["id"]
            if not v.get(p + "_EStop", True) or not v.get(p + "_Stop", True):
                run = False
            elif v.get(p + "_Start"):
                run = True
        else:
            run = True
        self.run = run
        busy, hold = False, set()
        for e in self.plant:
            t, i = e["type"], e["id"]
            if t in PROG or t == "capper":
                cmd = i + "_" + (PROG[t][0] if t in PROG else "Down")
                done = i + "_" + (PROG[t][1] if t in PROG else "Dn")
                stopper, pres = e.get("stopper", True), bool(v.get(i + "_Present"))
                s = self.seq.get(i, 0)
                if s == 0:
                    q[cmd] = False
                    if stopper:
                        q[i + "_Stop"] = True
                    if run and pres:
                        s, self.tmr[i] = 1, 0.0
                elif s == 1:
                    q[cmd], busy = run, True
                    if not stopper:
                        hold.add(e.get("lane"))
                    self.tmr[i] = self.tmr.get(i, 0.0) + dt
                    if v.get(done) or self.tmr[i] > 10:
                        q[cmd] = False
                        s = 2 if t == "capper" else 3
                elif s == 2:
                    q[cmd], busy = False, True
                    if not stopper:
                        hold.add(e.get("lane"))
                    if v.get(i + "_Up"):
                        s = 3
                else:
                    q[cmd] = False
                    if stopper:
                        q[i + "_Stop"] = False
                    if not pres:
                        s = 0
                self.seq[i] = s
            elif t == "pusher":
                cmd, pres, s = i + "_Push", bool(v.get(i + "_Present")), self.seq.get(i, 0)
                if not pres:
                    self.done[i] = False
                if s == 0:
                    q[cmd] = False
                    if run and pres and v.get(i + "_Bad") and not self.done.get(i):
                        s, self.tmr[i] = 1, 0.0
                elif s == 1:
                    q[cmd] = True
                    hold.add(e.get("lane"))
                    self.tmr[i] = self.tmr.get(i, 0.0) + dt
                    if v.get(i + "_Ext") or self.tmr[i] > 3:
                        s = 2
                else:
                    q[cmd] = False
                    hold.add(e.get("lane"))
                    if v.get(i + "_Ret"):
                        self.done[i], s = True, 0
                self.seq[i] = s
        for e in self.plant:
            if e["type"] != "robot":
                continue
            i, s = e["id"], self.seq.get(e["id"], 0)
            if s == 0:
                q[i + "_Start"] = False
                if run and v.get(i + "_Ready") and v.get(i + "_Part") and v.get(i + "_Target"):
                    s = 1
            elif s == 1:
                q[i + "_Start"], busy = True, True
                if v.get(i + "_Done"):
                    self.done[i + "_n"] = self.done.get(i + "_n", 0) + 1
                    s = 2
            else:
                q[i + "_Start"] = False
                if not v.get(i + "_Done"):
                    s = 0
            self.seq[i] = s
            if e.get("mode") in ("palletize", "assemble"):
                need = 3 if e["mode"] == "palletize" else 1
                if not self.done.get(i + "_rel") and self.done.get(i + "_n", 0) >= need:
                    self.done[i + "_rel"] = True
                if self.done.get(i + "_rel") and not v.get(i + "_Present"):
                    self.done[i + "_rel"], self.done[i + "_n"] = False, 0
                q[i + "_Stop"] = not self.done.get(i + "_rel")
        estop_ok = v.get(self.panel["id"] + "_EStop", True) if self.panel else True
        for e in self.plant:
            t, i = e["type"], e["id"]
            if t in ("conv", "curve"):
                q[i + "_Run"] = run and i not in hold
            elif t == "src" and e.get("ctl") == "plc":
                q[i + "_Feed"] = run
            elif t == "fan":
                q[i + "_Run"] = run
            elif t == "light":
                q[i + "_G"], q[i + "_Y"], q[i + "_R"] = run, busy or (not run and estop_ok), not estop_ok
            elif t in ("valve", "pump"):
                out = i + ("_Open" if t == "valve" else "_Run")
                tank = e.get("to") if e.get("auto") == "fill" else e.get("from") if e.get("auto") == "drain" else ""
                lvl = v.get(tank + "_Lvl") if tank else None
                if lvl is None:
                    q[out] = run if e.get("auto") in ("fill", "drain", "line") else e.get("auto") == "on"
                elif e["auto"] == "fill":
                    if lvl < 6912:
                        self.latch[i] = True
                    if lvl > 23500:
                        self.latch[i] = False
                    q[out] = self.latch.get(i, False)
                else:
                    if lvl > 20736:
                        self.latch[i] = True
                    if lvl < 4147:
                        self.latch[i] = False
                    q[out] = self.latch.get(i, False)
        return q


async def main():
    ap = argparse.ArgumentParser(description="Fake S7-1500 with a PlantIO DB, for testing Plant Builder")
    ap.add_argument("--mapping", default=str(HERE / "mapping.json"))
    ap.add_argument("--port", type=int, default=4840)
    args = ap.parse_args()
    logging.basicConfig(level=logging.WARNING)
    cfg = json.loads(pathlib.Path(args.mapping).read_text(encoding="utf-8"))
    server = Server()
    await server.init()
    server.set_endpoint(f"opc.tcp://0.0.0.0:{args.port}")
    server.set_server_name("Fake S7-1500 for Plant Builder")
    await server.register_namespace("urn:fake-plc:ns2")
    ns = await server.register_namespace("http://www.siemens.com/simatic-s7-opcua")  # index 3, like a real S7-1500
    db = await server.nodes.objects.add_object(ua.NodeId('"PlantIO"', ns), ua.QualifiedName("PlantIO", ns))
    nodes, types = {}, {}
    for s in cfg["signals"]:
        v = await db.add_variable(ua.NodeId(f'"PlantIO"."{s["name"]}"', ns), ua.QualifiedName(s["name"], ns), ua.Variant(DEFAULT[s["type"]], VT[s["type"]]))
        await v.set_writable()
        nodes[s["name"]], types[s["name"]] = v, s["type"]
    logic = Logic(cfg.get("plant", []))
    ins = [s["name"] for s in cfg["signals"] if s["dir"] == "to"]
    outs = {s["name"] for s in cfg["signals"] if s["dir"] == "from"}
    sent, dt, k = {}, 0.05, 0
    print(f"Fake PLC on opc.tcp://127.0.0.1:{args.port} (namespace 3, DB \"PlantIO\", {len(nodes)} signals). Ctrl+C to stop.")
    async with server:
        while True:
            await asyncio.sleep(dt)
            v = {n: await nodes[n].read_value() for n in ins}
            q = logic.step(v, dt)
            for n, val in q.items():
                if n in outs and sent.get(n) != val:
                    await nodes[n].write_value(ua.Variant(bool(val) if types[n] == "Bool" else float(val) if types[n] == "Real" else int(val), VT[types[n]]))
                    sent[n] = val
            k += 1
            if k % 100 == 0:
                on = sum(1 for n in outs if sent.get(n))
                print(f"line {'RUN ' if logic.run else 'STOP'} | outputs on: {on}/{len(outs)} | " + " ".join(f"{i}:{s}" for i, s in list(logic.seq.items())[:6]))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
