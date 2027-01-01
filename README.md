# Plant Builder 2D

**Build a 2D production line, run it with your own PLC program, and export it to the HMI.**

Plant Builder 2D is a free Windows app for PLC programmers and automation students. You draw a
plant from ready-made parts (conveyors, fillers, cappers, robots, tanks, valves, sensors, push
buttons), and every part brings its PLC signals with it. Then you connect a real or simulated PLC
and test your program against a moving plant instead of a tag table.

> **Status: Beta.** It works and is tested, but it is young. Please use it only with simulators
> (PLCSIM Advanced, TwinCAT, CODESYS Control Win) or a PLC on your desk. **Never connect it to a
> PLC that runs a real machine.**

![Bottling line running](docs/screenshots/01_run.png)

[![Watch the one minute video](docs/media/promo_poster.jpg)](docs/media/PlantBuilder2D_promo.mp4)

**New here?** Open the illustrated [step-by-step guide (PDF)](docs/PlantBuilder2D_User_Guide.pdf), watch the
[tutorial video](docs/media/PlantBuilder2D_tutorial.mp4) (2 minutes) or read the [tutorial](docs/TUTORIAL.md). Example plants are in [examples/](examples/).

## What it does

- **Build** a plant by clicking parts onto conveyors. Drag, rotate, set lengths and angles.
  Nine sample plants are included (bottling, packaging, tank farm, robot cell, machines from
  parts and more).
- **Machine from parts:** put your own machine together in a separate editor. Start from a frame,
  box, column, table, tank or a photo of your machine, then add cylinders, linear axes, motors,
  saw blades, drills, mixers, press plates, label pads, suction cups, grippers, pop-ups, stoppers
  and photo-eyes. Parts mount on each other (cylinder → motor → saw blade) and move together.
  A saw really cuts a pipe into two pieces. Test the machine on a short conveyor, keep it under
  "My machines" or share it as a file. Every part brings its own PLC signals for your program.
- **Signals for free.** Each part creates its I/O: Bool, Int, DInt, Real, Word, DWord. Export them
  as CSV, TIA Portal `.xlsx`, CODESYS GVL or TwinCAT GVL.
- **You set the addresses**, like in Factory I/O. Plant Builder gives no PLC address by itself:
  type the address your program uses, drag a signal onto an address in the address map, or click
  "Assign free" to give the rest free addresses from a byte you choose. The same address twice,
  or an output address on a sensor, is refused.
- **Process control.** Tanks, control valves (0-100 %), pumps with speed drives, heaters with power
  0-100 % and level, flow, temperature and pressure transmitters: test your PID and cascade loops.
  A sample plant shows a level-flow cascade and a temperature loop.
- **Test every device by hand.** In Manual mode nothing moves by itself: switch any output (1/0 or a
  number) and watch the feedback, before you write your program.
- **Choose the signals.** Untick the ones a machine does not need, for example a robot's own
  sensor when a photo-eye does the job. Click any signal to test it (force 0/1).
- **Run** the plant three ways: built-in demo logic, by hand (force any output), or from your
  PLC program.
- **Connect directly** to:
  - Siemens S7-PLCSIM Advanced (local API)
  - Beckhoff TwinCAT 3 (ADS)
  - CODESYS and any OPC UA server
  - Modbus TCP (client and server)
- **Self-test** every signal in both directions with one click ("Test all signals").
- **Export to the HMI:** WinCC Unified, WinCC Comfort/Advanced/Professional, CODESYS
  visualization and TwinCAT PLC HMI (visualization) screens, with the animation logic in JavaScript, VBScript or SCL.
- **Your PLC program stays yours.** Plant Builder never writes into your PLC project: it only gives
  the sensors (I) and reads the outputs (Q) at the addresses you set. An example SCL program can be
  added to the export if you tick it; it is not meant to run next to your own program.
- **Your tag table stays yours.** When Plant Builder builds the WinCC Unified screen in TIA Portal,
  a signal whose address is already in your PLC tag table is tied to your own tag. It never makes a
  second tag at the same address. A new PLC tag is made only at a free address; a signal without an
  address gets an internal HMI tag.
- **Offline.** Everything runs on your PC: no internet, no account, no cloud service (only the
  optional AI assistant uses an online service, if you save your own key). Plant Builder
  never installs or updates TIA Portal, TwinCAT, CODESYS or any other software.
- **Photo to HMI graphic:** turn a photo of a pump or a machine into a clean SVG/PNG symbol for
  WinCC, CODESYS or TwinCAT.

![Machine editor: a pipe saw from parts](docs/screenshots/05_machine_editor.png)

![I/O tab: you set the PLC addresses](docs/screenshots/02_io.png)

![Address map: drag a signal onto an address](docs/screenshots/07_address_map.png)

![Robot cell](docs/screenshots/03_robots.png)

## Download

Get the latest Windows build from the
[Releases page](https://github.com/samangs96/plant-builder-2d/releases).

1. Download `PlantBuilder2D_vX.Y.Z_Windows_x64.zip` and unzip it.
2. Start `PlantBuilder2D.exe`. No installation is needed.

Beta builds are **not code-signed yet**, so Windows SmartScreen may warn you the first time:
click **More info**, then **Run anyway**. Signed builds are planned through the
[SignPath Foundation](https://signpath.org) (see [Code signing policy](CODE_SIGNING_POLICY.md)).

### Uninstall

Plant Builder 2D does not install anything. To remove it:

1. Delete the unzipped `PlantBuilder2D_...` folder.
2. Optional: delete the app's saved settings in `%APPDATA%\Plant Builder 2D`.
3. Optional: your saved plants and exports are in `Documents\Plant Builder`. Keep them or delete them.

## Tested with

| Target | Connection | Result (v0.5.10) |
|---|---|---|
| S7-PLCSIM Advanced V8 | local API | all 78 signals, both directions |
| TwinCAT 3 (XAR) | ADS | all 78 signals, both directions |
| CODESYS Control Win V3 | OPC UA | all 78 signals, both directions |
| Modbus TCP | client / server | offline test suite only |

HMI screens built inside the engineering software were tested with TIA Portal V21 (WinCC Unified,
through TIA Portal Openness), TwinCAT 3.1.4026 and CODESYS V3.5 SP22 Patch 2.

### Other versions

| Software | Tested | Expected to work, not tested yet |
|---|---|---|
| TIA Portal (WinCC Unified screen) | V21 | V17 to V20: Openness for WinCC Unified exists since V17, and Plant Builder uses the Openness of the TIA Portal it finds |
| S7-PLCSIM Advanced | V8 | other versions with the local API (the newest one on the PC is used) |
| TwinCAT 3 | 3.1.4026 | 3.1.4024 and older XAE / Visual Studio shells; ADS does not depend on the version |
| CODESYS | V3.5 SP22 Patch 2 | other V3.5 versions with CODESYS Visualization 4.x; OPC UA and Modbus do not depend on the version |

Plant Builder works with the versions that are installed. It never updates them.

## Build from source

You need Windows 10/11, [Node.js](https://nodejs.org) 22 and Python 3.

```bash
python build.py                  # puts src/*.js into one page: winapp/page/index.html
cd winapp
npm ci
npx electron@45.6.1 .           # run from source
npx @electron/packager . PlantBuilder2D --platform=win32 --arch=x64 --electron-version=45.6.1 --icon=icon.ico
```

The release builds are made by [GitHub Actions](.github/workflows/build.yml) from this repository.

### Project layout

| Path | What it is |
|---|---|
| `src/` | The app: model and simulation (`core.js`), drawing, HMI and PLC exports, UI |
| `winapp/` | Electron shell for Windows and the PLC drivers (`winapp/drivers/`) |
| `bridge/` | Optional Python OPC UA bridge and a fake PLC for tests without TIA |
| `test/` | Test scripts |

## Known limitations

- Modbus TCP is tested against a software server only, not yet against a real PLC.
- Builds are not signed yet (see above).
- WinCC exports have been tested with TIA Portal V21; older versions may need small changes.
- In the TwinCAT visualization, the HMI buttons take TwinCAT's own button style (dark blue).
- Windows only. `python build.py` also makes `web/index.html`, which opens in a browser, but
  without PLC connections.
- Machines from parts are drawn from the side. On the HMI, a cut pipe piece still shows as a whole
  pipe, and the HMI shows the machine's parts at their end positions, not in between.

## License

Plant Builder 2D is free software under the [GNU General Public License v3.0](LICENSE).
Third-party parts and their licenses are listed in [NOTICE.md](NOTICE.md).

## Trademarks

SIMATIC, TIA Portal, WinCC, S7-PLCSIM and STEP 7 are trademarks of Siemens AG. TwinCAT is a
trademark of Beckhoff Automation GmbH. CODESYS is a trademark of CODESYS GmbH. This project is
independent and is not affiliated with, endorsed by or sponsored by these companies. Their names
are used only to say which products the app works with.

## Author

Made by Saman, automation engineer and M.Sc. student at Technische Hochschule Deggendorf.
Bug reports and ideas are welcome in [Issues](https://github.com/samangs96/plant-builder-2d/issues).
