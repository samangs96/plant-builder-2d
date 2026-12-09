"""
Plant Builder 2D - local bridge (v0.2).

Serves the Plant Builder page on http://localhost:8765 and connects it to a PLC over OPC UA:
  page -> bridge : plant sensors (photo-eyes, station sensors, levels...)  -> written to "PlantIO" in the PLC
  PLC  -> bridge : conveyor, station, valve and lamp outputs read from "PlantIO" -> sent back to the page

Use it only with PLCSIM Advanced, the fake PLC, or a test PLC on a bench, never with a running plant.
"""
import argparse
import asyncio
import json
import logging
import math
import pathlib
import time
import webbrowser

from aiohttp import WSMsgType, web
from asyncua import Client, ua

HERE = pathlib.Path(__file__).resolve().parent
log = logging.getLogger("bridge")
VTYPE = {"Int": ua.VariantType.Int16, "DInt": ua.VariantType.Int32, "Real": ua.VariantType.Float, "Bool": ua.VariantType.Boolean,
         "Word": ua.VariantType.UInt16, "DWord": ua.VariantType.UInt32}


def to_variant(value, typ):
    if typ == "Bool":
        v = bool(value)
    elif typ == "Real":
        v = float(value)
    else:
        v = int(round(float(value))) if value is not None and math.isfinite(float(value)) else 32767
        lim = {"Int": (-32768, 32767), "DInt": (-2147483648, 2147483647), "Word": (0, 65535), "DWord": (0, 4294967295)}.get(typ)
        v = max(lim[0], min(lim[1], v)) if lim else v
    # Value only, no status code or timestamps: S7-1500 rejects writes that carry them.
    return ua.DataValue(Value=ua.Variant(v, VTYPE[typ]), StatusCode=None)


class Plc:
    def __init__(self, cfg):
        self.cfg = cfg
        self.client = None
        self.nodes = {}
        self.ok = False
        self.error = "not connected yet"
        self.retry_at = 0.0
        self.lock = asyncio.Lock()
        self.to_plc = [s for s in cfg["signals"] if s["dir"] == "to"]
        self.from_plc = [s for s in cfg["signals"] if s["dir"] == "from"]

    async def connect(self):
        if self.ok:
            return True
        if time.monotonic() < self.retry_at:
            return False
        client = Client(url=self.cfg["endpoint"], timeout=4)
        if self.cfg.get("username"):
            client.set_user(self.cfg["username"])
            client.set_password(self.cfg.get("password", ""))
        try:
            await client.connect()
            nodes = {s["name"]: client.get_node(s["node"]) for s in self.cfg["signals"]}
            await client.read_values(list(nodes.values()))  # fails early if a node id is wrong
            self.client, self.nodes, self.ok, self.error = client, nodes, True, ""
            log.info("Connected to %s", self.cfg["endpoint"])
        except Exception as e:  # noqa: BLE001 - report any connection problem to the page
            self.error = f"{type(e).__name__}: {e}"[:240]
            log.warning("PLC connection failed: %s", self.error)
            self.retry_at = time.monotonic() + 3
            try:
                await client.disconnect()
            except Exception:  # noqa: BLE001
                pass
        return self.ok

    async def drop(self, err):
        self.ok, self.error = False, f"{type(err).__name__}: {err}"[:240]
        log.warning("PLC link lost: %s", self.error)
        self.retry_at = time.monotonic() + 3
        try:
            await self.client.disconnect()
        except Exception:  # noqa: BLE001
            pass
        self.client = None

    async def exchange(self, plant):
        async with self.lock:
            if not await self.connect():
                return None
            try:
                sigs = [s for s in self.to_plc if s["name"] in plant]
                if sigs:
                    await self.client.write_values([self.nodes[s["name"]] for s in sigs],
                                                   [to_variant(plant[s["name"]], s["type"]) for s in sigs])
                vals = await self.client.read_values([self.nodes[s["name"]] for s in self.from_plc])
                return {s["name"]: (bool(v) if s["type"] == "Bool" else v) for s, v in zip(self.from_plc, vals)}
            except Exception as e:  # noqa: BLE001
                await self.drop(e)
                return None


async def index(request):
    return web.FileResponse(HERE / "web" / "index.html")


async def jszip(request):
    return web.FileResponse(HERE / "web" / "jszip.min.js")


async def health(request):
    plc = request.app["plc"]
    return web.json_response({"plc_ok": plc.ok, "error": plc.error, "endpoint": plc.cfg["endpoint"], "signals": len(plc.cfg["signals"])})


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=10)
    await ws.prepare(request)
    plc, cycle = request.app["plc"], request.app["cycle"]
    latest = {}
    log.info("Page connected")

    async def loop():
        while not ws.closed:
            values = await plc.exchange(dict(latest))
            await ws.send_json({"type": "plc", "ok": values is not None, "error": plc.error,
                                "values": values or {}, "endpoint": plc.cfg["endpoint"]})
            await asyncio.sleep(cycle)

    task = asyncio.create_task(loop())
    try:
        async for msg in ws:
            if msg.type == WSMsgType.TEXT:
                try:
                    d = json.loads(msg.data)
                except ValueError:
                    continue
                if d.get("type") == "plant" and isinstance(d.get("values"), dict):
                    latest.clear()
                    latest.update(d["values"])
    finally:
        task.cancel()
        log.info("Page disconnected")
    return ws


def main():
    ap = argparse.ArgumentParser(description="Plant Builder 2D bridge (page <-> OPC UA PLC)")
    ap.add_argument("--mapping", default=str(HERE / "mapping.json"), help="mapping.json from the PLC kit of your plant")
    ap.add_argument("--endpoint", help="override the OPC UA endpoint, e.g. opc.tcp://192.168.0.1:4840")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("asyncua").setLevel(logging.ERROR)
    cfg = json.loads(pathlib.Path(args.mapping).read_text(encoding="utf-8"))
    if args.endpoint:
        cfg["endpoint"] = args.endpoint
    app = web.Application()
    app["plc"] = Plc(cfg)
    app["cycle"] = max(0.05, cfg.get("cycle_ms", 100) / 1000)
    app.add_routes([web.get("/", index), web.get("/jszip.min.js", jszip), web.get("/ws", ws_handler), web.get("/health", health)])
    url = f"http://localhost:{args.port}"
    print(f"\n  Plant Builder:  {url}\n  PLC endpoint:   {cfg['endpoint']}  ({len(cfg['signals'])} signals)\n  Stop with Ctrl+C\n")
    if not args.no_browser:
        webbrowser.open(url)
    web.run_app(app, host="127.0.0.1", port=args.port, print=None)


if __name__ == "__main__":
    main()
