# Plant Builder 2D tutorial

This tutorial takes you from an empty plant to a running PLC test and an HMI screen in TIA Portal,
TwinCAT or CODESYS. Each step takes a few minutes. Everything runs on your own PC, offline.

[![Plant Builder 2D in one minute](media/promo_poster.jpg)](media/PlantBuilder2D_promo.mp4)

*Videos: [one minute overview](media/PlantBuilder2D_promo.mp4) and [two minute tutorial](media/PlantBuilder2D_tutorial.mp4). With numbered pictures for every step: [the guide as PDF](PlantBuilder2D_User_Guide.pdf).*

**Contents**

1. [Open a sample plant](#1-open-a-sample-plant)
2. [Build your own plant](#2-build-your-own-plant)
3. [Signals and PLC addresses](#3-signals-and-plc-addresses)
4. [Test every device by hand](#4-test-every-device-by-hand)
5. [Build your own machine from parts](#5-build-your-own-machine-from-parts)
6. [Process control: PID and cascade](#6-process-control-pid-and-cascade)
7. [Connect your PLC](#7-connect-your-plc)
8. [Get the HMI: TIA Portal, TwinCAT, CODESYS](#8-get-the-hmi-tia-portal-twincat-codesys)
9. [Example files](#9-example-files)

---

## 1. Open a sample plant

1. Start `PlantBuilder2D.exe` (see [Download](../README.md#download)).
2. Pick a plant in the **Plant** list at the top, for example *Bottling line*.
3. Click **Run**. With **Logic: Built-in (demo)** a small program inside the app runs the plant, so
   you can watch it before you write any PLC code.

Sample plants: bottling line, food and packaging, tank farm, robot cell, sensor line, machine kit,
machines from parts, and *PID and cascade control*.

![Bottling line running](screenshots/01_run.png)

## 2. Build your own plant

1. Click **Edit**, then pick an item on the left: conveyors, feeders and exits, stations (filler,
   doser, capper, labeler, palletizer, wrapper, pusher), robots, sensors, transmitters, tanks,
   valves, pumps, buttons, lamps, displays.
2. Conveyors connect when the end of one touches the start or the side of another. Stations,
   photo-eyes, feeders and exits snap onto a conveyor.
3. Click an element to change it in **Properties**: tag prefix, times, product type, supply tank and
   more. **R** rotates, **Delete** removes, **Ctrl+Z** undoes.
4. **Save** keeps the plant as a `.plant.json` file; **Open** loads one.

![Edit mode: a filler selected](tutorial/01_edit.png)

## 3. Signals and PLC addresses

Every element brings its own PLC signals, named `PREFIX_Signal`, for example `CV1_Run` or
`FIL1_Full`. **I** is a sensor into the PLC, **Q** is a PLC output. Bool, Int, DInt, Real, Word and
DWord are supported.

Plant Builder gives **no PLC address by itself**. You set them like in Factory I/O, in the **I/O** tab:

- type the address your program already uses, for example `%Q0.0` or `%IW64`;
- or click **Address map…** and drag a signal onto an address;
- or click **Assign free** to give the rest free addresses from a byte you choose.

The same address twice, an output address on a sensor, or an address that does not fit the data
type is refused. Untick a signal in **Properties** when a machine does not need it: it leaves the
PLC, the tag lists and the HMI.

![I/O tab](screenshots/02_io.png)

![Address map](screenshots/07_address_map.png)

Export the list for your PLC from the I/O tab: CSV, TIA Portal tag table (`.xlsx`), CODESYS GVL or
TwinCAT GVL.

## 4. Test every device by hand

Before you write your program, see what each output does:

1. Set **Logic: Manual (by hand)** and click **Run**. Nothing moves by itself.
2. Click a machine, or a **Q** value in **Properties** or in the **I/O** tab. A Bool output switches
   between 1 and 0: `CV1_Run = 1` starts the conveyor, `0` stops it. A number output (for example a
   valve set point) takes the value you type.
3. Watch the feedback: the **I** values change live (end switches, photo-eyes, levels, positions).
   You can also force an input by clicking it. **Release all** clears every force.

This shows you the whole sequence of a machine, step by step, before you program it.

![Manual mode: testing the filler outputs](tutorial/04_manual.png)

## 5. Build your own machine from parts

1. Pick **Machine from parts** on the left (Build your own). The machine editor opens.
2. Choose a body (frame, box, column, table, tank, or your own photo), then drag parts onto it:
   cylinders, linear axes, motors, pop-ups, stoppers, saw blade, drill, mixer, press plate, label
   pad, suction cup, gripper, photo-eyes. Drop a part on a green point and it moves with its
   carrier, for example cylinder → motor → saw blade.
3. Click **Test**: the machine runs on its own short conveyor, automatically or by hand.
4. **Update machine** puts it into your plant. Keep it under *My machines* or save it as a file.

Every part brings its own PLC signals (for example `MP1_CYL1_IsExt`), and **the machine goes into
the HMI export automatically**: when you build the HMI screen (step 8), your machine is on it,
moving with its tags.

![Machine editor](screenshots/05_machine_editor.png)

![Testing the machine](screenshots/06_machine_test.png)

## 6. Process control: PID and cascade

Open the sample plant **PID and cascade control**:

- `XV1` is a control valve (0-100 %): output `XV1_Set`, feedback `XV1_Pos`.
- `FT1` measures the flow through it, `LT1` the level of tank `TK2`, `TT1` its temperature.
- `TK2` has a heater with power 0-100 % (`TK2_HeatPwr`).
- `P1` is a pump with a speed drive (`P1_Speed`, `P1_SpdAct`).

**Cascade:** the level loop (master) gives the flow set point, the flow loop (slave) moves the valve.
**Temperature:** a PID drives the heater power. With **Logic: Built-in** simple PI controllers run
these loops; with **Logic: PLC** your own PID does it, for example two `PID_Compact` in TIA Portal
(level → flow set point, flow → `XV1_Set`) and one for the temperature.

All values are 0..27648 = 0..100 % (S7 analog format). You can make any tank, valve and pump analog
in **Properties**: *Valve: Control valve 0-100 %*, *Speed drive*, *Heater power 0-100 %*.

![PID and cascade sample plant](tutorial/06_pid.png)

![Control valve signals](tutorial/07_pid_valve.png)

## 7. Connect your PLC

Set **Logic: PLC (your program)**. The built-in program stops and your PLC reads the inputs and
switches every output. Connect in the **I/O** tab:

| PLC | Connection | Signals found by |
|---|---|---|
| S7-PLCSIM Advanced | local API | address or tag name |
| TwinCAT 3 | ADS | name (`PlantIO.CV1_Run`) |
| CODESYS Control Win | OPC UA | name |
| Any PLC | Modbus TCP | address |

**Self-test** checks every signal in both directions. Plant Builder never writes into your PLC
project: it only gives the inputs and reads the outputs.

## 8. Get the HMI: TIA Portal, TwinCAT, CODESYS

**One click into the engineering software** (Windows app, menu **HMI**, one submenu per tool):

- **HMI > Siemens TIA Portal > Build screen: WinCC Unified panel**: a WinCC Unified screen is built in
  your open TIA Portal project through TIA Portal Openness. A signal whose address is already in your
  PLC tag table is tied to your own tag (never a second tag on the same address); a signal without an
  address gets an internal HMI tag. The project is not saved: check it, then save it yourself.
- **HMI > Siemens TIA Portal > Build screen: Comfort / Advanced panel**: the same screen for a WinCC
  Comfort/Advanced panel (TP1200 Comfort, WinCC RT Advanced). Connect the panel the easy way first:
  drag one PLC tag onto any screen of the panel; Plant Builder then uses that connection for all tags.
- **HMI > Beckhoff TwinCAT > Build screen**: a TwinCAT PLC visualization in your open solution.
- **HMI > CODESYS > Build screen**: a CODESYS visualization in your project (Plant Builder can also
  start CODESYS with a project for you).
- Each tool also has **Check connection**, which shows what Plant Builder sees without changing anything.

![The screen built in TIA Portal V21 (WinCC Unified)](tutorial/09_tia_unified.jpg)

![Your machine on the WinCC Unified screen](tutorial/10_tia_unified_zoom.jpg)

**Or as files:** **Export to HMI** makes one ZIP with graphics, tags and scripts for WinCC Unified
and WinCC Comfort/Advanced/Professional, plus a PLC data block and tag tables. Each folder has a
README with the import steps. **Preview HMI** shows the exported screen in the browser.

![Export to HMI](tutorial/08_export.png)

Tested with TIA Portal V21, TwinCAT 3.1.4026 and CODESYS V3.5 SP22 Patch 2. See
[Other versions](../README.md#other-versions).

## 9. Example files

Open these with **Open** in Plant Builder:

| File | What it shows |
|---|---|
| [bottling_line.plant.json](../examples/bottling_line.plant.json) | conveyors, stations, sensors, operator panel |
| [machines_from_parts.plant.json](../examples/machines_from_parts.plant.json) | a pipe saw, a pick and place and a mixer built from parts |
| [tank_farm.plant.json](../examples/tank_farm.plant.json) | tanks, valves, pumps, transmitters |
| [pid_cascade_control.plant.json](../examples/pid_cascade_control.plant.json) | control valve, flow / level / temperature loops |

The same plants are in the **Plant** list.

## 10. Drives, servo axis and the AI tab (v0.6)

Choose **Drives, servo and encoder** in the **Plant** list.

**Motor with drive.** Set *Starter* to a frequency converter and pick a *Control mode*:

| Mode | What you see | Signals |
|---|---|---|
| V/f | the speed drops a little with the load (about 3 % at rated torque); too much load: the motor stalls and trips with overcurrent (code 1) | Run, Speed, SpdAct |
| Sensorless vector | holds the speed within about 0.5 % | Run, Speed, SpdAct |
| Vector with encoder | exact speed; needs the encoder; a broken encoder is fault 4 | Run, Speed, SpdAct, Enc |
| Torque control | your PLC sets the torque, the load decides the speed, Speed is the limit (winders, tension) | TrqSet (0.1 %), Speed |
| Chosen by the PLC | Mode 0 V/f, 1 sensorless, 2 vector, 3 torque | Mode, TrqSet |

With *Monitoring values* the drive also sends Current (0.1 A), Temp (°C), Vib (0.1 mm/s) and TrqAct (0.1 %).
Without a *brake resistor* a heavy load stops slower than the ramp, as on a real drive. Use *Fault to
practice* (bearing, overload, encoder) to test your maintenance and fault handling.

Things to try with your PLC: a speed PID on SpdAct (PID_Compact), a counter on Enc, switch Mode from 2
to 1 after fault 4 and reset, or a tension loop in torque control.

**Servo axis.** Enable, Home, then Start with PosSet (0.01 mm) and VelSet (mm/s); wait for InPos. The
example program in the HMI export shows a sequence that holds each command until the axis answers.

**Tanks in the HMI.** The level is shown as a live number in % and, in TIA Portal, TwinCAT and CODESYS
screens, as a liquid in 10 steps.

**AI agent for any device.** Put an *AI agent* (Drives and motion) on the plant and choose what it
*Watches*: a motor, a station, an own machine, a valve, a robot, a pump, a servo axis, a conveyor, a tank or
a sensor. It learns the normal behaviour (for example how long the filler needs from Fill to Full) and sends
`Health` (%), `Warn`, `Alarm`, `RUL` (minutes left) and `Learned` to your PLC. To practise, set *Fault to
practice* on the station: *Wears* (slower each cycle) or *Sticks after 8 cycles*. Your PLC can then plan
maintenance on Warn and stop the line on Alarm.

The quick way: select the device and press **+ AI agent** in Properties. Plant Builder puts the agent next to
it, sets *Watches*, and gives its signals free addresses if your plant uses addresses. The device's
Properties then show what the agent says, for example `Slower than normal, health 62 %, 14 min left`.
`Msg` tells your PLC the same as a number (0 OK, 1 learning, 2 slower than normal, 3 stuck, ...).

On the HMI (TIA Portal, TwinCAT, CODESYS screen) each agent gets a faceplate in a bar on the right: health,
Learned / Warning / Alarm, time left, the reason that applies, and **Maintenance done**. The operator presses
it after the service: it writes `Relearn`, the device is like new and the agent learns it again. The
starter program lights the yellow tower lamp on Warn and the red one on Alarm, and stops the line on Alarm.

**AI tab** (offline): troubleshooting, maintenance warnings with the minutes left, PID tuning by a step
test on a copy of the plant, a PLC test with a report, and electrical estimates. The *AI maintenance agent*
element sends Health, Warn, Alarm and RUL to your PLC. An AI assistant that answers in words is optional: with your ChatGPT plan (sign in, no key), with your own key (Claude, GPT, Gemini, the Antigravity agent of Google, DeepSeek, Kimi, OpenRouter, Azure, Mistral EU, Amazon Bedrock, NVIDIA, or a company server), or with a model on your PC (Ollama, LM Studio). You can make *project agents* for it: a job, notes, project files and corrected answers, saved in the plant file.
