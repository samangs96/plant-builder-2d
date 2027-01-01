# Changelog

## v0.6.0 (Beta): drives, pharma and food, AI agents

- Motor with drive: on a contactor or a frequency converter (Run, Rev, Reset, Speed, SpdAct, Ready,
  Running, Fault with a fault code), monitoring values (current, winding temperature, vibration), an
  encoder on the shaft, and faults to practice (bearing wear, overload, encoder loss).
- Frequency converter control modes, like a real drive: V/f (speed drops with the load, about 3 % slip at
  rated torque; stalls on the current limit and trips when the load is too big), sensorless vector,
  vector with encoder (exact; a broken encoder is fault 4), torque control (TrqSet in 0.1 %, Speed is the
  speed limit) or chosen by the PLC (Mode 0..3). TrqAct reports the motor torque. Load torque is constant
  or rises with speed² (fan, mixer); without a brake resistor the drive brakes with about 30 % torque, so
  big loads stop slower than the ramp. A contactor start takes 4..6 x the rated current; its FB follows
  the contactor (the motor may still coast).
- Servo axis: Enable, Home, Start, Jog, PosSet and PosAct in 0.01 mm, VelSet, InPos, Busy and fault codes
  (target outside the stroke, start without homing, following error when it is blocked).
- Conveyors and curves can run on a frequency converter (Speed, SpdAct).
- Pharma and food: tablet counter, heat sealer (seals only with hot jaws), serial printer for track and
  trace, metal detector / X-ray; new products vial, pill bottle and blister card.
- New sample plants: Drives, servo and encoder; Pharma packaging; Food tray line.
- AI tab, offline: troubleshooting, maintenance (learns normal motor behaviour, warns early, estimates the
  minutes left), PID tuning by a step test on a copy of the plant, PLC test with a report, electrical
  estimates. New element "AI maintenance agent" sends Health, Warn, Alarm, RUL to the PLC.
  Optional AI assistant that answers in words (Windows app), with the user's own API key: Claude, GPT (also Codex
  models), Gemini, the Antigravity agent of Google, DeepSeek, Kimi, OpenRouter; for companies Microsoft Azure,
  Mistral (EU servers), Amazon Bedrock, NVIDIA NIM or an own OpenAI compatible server. Without a key: sign in with
  your ChatGPT plan, or a model on the PC (Ollama, LM Studio). Nothing leaves the PC until you ask an online service.
- Project agents: make your own agent for a plant (seven templates: troubleshooter, PLC programmer, commissioning
  tester, operator helper and more), give it notes and project files, and teach it by correcting an answer. It is
  saved in the plant file, can be moved to another plant, and is never part of the HMI and PLC exports.
- AI agent element for any device, not only motors: stations, own machines, valves and robots (learns how
  long each action takes from command to feedback, warns when it gets slower, estimates the minutes until it
  takes twice as long, alarms when the feedback does not come), pumps (no feedback, dry running, suction tank
  empty soon), servo axes (move time, faults), conveyors (blocked time), tanks (minutes until full or empty)
  and sensors (products pass but the signal does not change). The same five signals to the PLC: Health,
  Warn, Alarm, RUL, Learned (and Msg, Relearn, see below). New "Fault to practice" for stations, machines, valves and robots: slower each
  cycle, or stuck after 8 cycles. Reviewed by Codex (Roundtable).
- AI agent in one click: select a device and press **+ AI agent** in Properties. The agent stands next to
  it, watches it, and its signals get free addresses when the plant uses addresses. Properties of the device
  show what the agent says now (for example "Slower than normal, health 62 %, 14 min left") and a
  **Maintenance done** button.
- What the agent says goes to the PLC as `Msg` (0 OK, 1 learning, 2 slower than normal, 3 stuck, 4 vibration,
  5 temperature, 6 current, 7 drive fault, 8 no running feedback, 9 running dry, 10 nearly full, 11 nearly
  empty, 12 signal does not change, 13 axis fault, 14 conveyor blocked, 15 suction tank low, 16 unusual
  behaviour). `Relearn` from the PLC or the HMI (rising edge) means maintenance done: the device is repaired
  (practice wear starts from new) and the agent learns it again.
- HMI: every AI agent gets a faceplate in an agent bar on the right of the screen (TIA Portal, TwinCAT,
  CODESYS): health bar, Learned / Warning / Alarm lamps, time left, one line per reason that lights up, and
  a Maintenance done button that writes the agent's Relearn. Tested live on TwinCAT (button too), CODESYS
  (simulation) and TIA Portal V21.
- New: HMI > Siemens TIA Portal > Build screen: Comfort / Advanced panel. The same screen, agent faceplates included,
  for a WinCC Comfort/Advanced panel (for example TP1200 Comfort), made through TIA Portal Openness: a tag
  table "PlantBuilder" with the absolute addresses on the panel's PLC connection, the machine pictures as
  project graphics, lamps and level bars as range animations, buttons with SetBit/ResetBit (stop buttons
  the other way round). Texts, value fields and buttons keep their own colors and sizes, whatever style the
  project uses. Factors 0.1, 0.01 and 0.001 move the decimal point of the field; any other scale uses a second HMI
  tag with linear scaling (<name>_Scaled), so a level shows in % and a scale with an offset is right.
  Your project is safe: with more than one panel or PLC connection it asks which one; before it replaces a screen it
  asks, and keeps the old screen and tags as XML files in Documents\Plant Builder\TIA backup; several plants can
  share one panel; your own HMI tags are never changed (a name you already use gets _PB); screens and tag tables in
  folders, the project language and the TIA Portal version are respected. Tested live on TP1200 Comfort V17 in
  TIA Portal V21 with PLCSIM Advanced: two plants on one panel (263 and 101 objects, 0 errors, 0 warnings),
  numbers, negative values, scales, lamps and Maintenance done in the runtime simulation. Reviewed by Codex and
  Antigravity (Roundtable).
- The message after a screen build no longer stops the running plant.
- New illustrated step-by-step guide (PDF, 24 pages) with numbered pictures, a part about the AI agents (add, teach,
  practise, use in the PLC program) and a troubleshooting table; new overview and tutorial videos.
- Tidier Windows app and page: the menu HMI holds Siemens TIA Portal, Beckhoff TwinCAT and CODESYS, each with
  its own Build screen and connection check; Tools is gone. The I/O tab has one Export menu, a shorter table
  (the meaning under the signal name) and "free addresses from byte" moved into the address map. When the PLC
  is connected the connection panel folds into one line with PLC Run / Stop, Test all signals and
  Disconnect. The AI tab sections fold and remember what is open.
- HMI: the stack light's R, Y and G indicators light red, yellow and green (before all Q lamps were green).
- Starter program: agents' Warn lights the yellow tower lamp, Alarm the red one and stops the line.
- The plant keeps running at full speed when its window is covered or minimized (TIA Portal or TwinCAT in
  front); before, the simulation slowed down and the agents could not learn.
- HMI: value blocks no longer cover their own machine when there is little room; they go to the nearest free
  place.
- Motor health is 100 % in the normal range (it showed about 65 % for a healthy motor).
- Example SCL: axis sequence that holds commands until the axis answers, maintenance warning, VFD speeds.
- HMI: product cells fit the picture (carton flaps were cut off).
- HMI: tanks show their level as a live number in % and (TIA Portal, TwinCAT, CODESYS screens) a liquid
  in 10 steps, instead of a fixed number in the picture. Longer value names (Current, SpdAct, TrqAct) are
  no longer cut off in TwinCAT and CODESYS screens.
- TIA Portal screen build: the object count no longer counts the background (was "137 of 138").
- Tests: drive_test.js and ai_test.js in CI; the I/O test checks 32-bit Modbus values.

## v0.5.11 (Beta) — fixes

- Modbus TCP client: connecting no longer writes 0 to the PLC's inputs for one cycle (it only
  reads now); a dropped connection after connecting no longer stops the app; answers with a wrong
  header or length are refused.
- Example PLC program and PLC animation (SCL): the 100 ms tick works on S7-1200/1500 (the timer's
  Q is copied to a pulse bit, because on these CPUs reading Q updates the timer).
- Example PLC program: sensors and transmitters set to REAL are used as they are (no second
  scaling), so the heater switches off; separate START/STOP buttons and E-stops now start and
  stop the line and drive the signal light.
- TwinCAT ADS: REAL and LREAL values keep their decimals; whole numbers are limited to their type.
- OPC UA: 64-bit integers (negative and large values) are written and read correctly.
- S7-PLCSIM Advanced: tag names are matched in the PLC's own spelling; a powered-off instance is
  reported at once; read and write warnings are both shown.
- TIA Portal: Openness of V18 to V20 is also found on disk; a rebuild updates the lamp colors.
- TwinCAT/CODESYS screens: a picture used twice is added once.
- I/O tab: outputs can be forced there too (as in Properties); in manual mode a typed number sets
  the output directly instead of forcing it, so nothing stays forced in PLC mode.
- Removing a robot or a machine that holds a product removes that product too.
- Export: renamed tags are no longer renamed twice in the IO_tags files; the exported files show
  the right version.
- Log files go to Documents\Plant Builder when the app folder is read-only (e.g. Program Files).

## v0.5.10 (Beta) — first public release

- First release on GitHub, under the GNU GPL v3.0.
- Data types Bool, Int, DInt, Real, Word and DWord for signals, with matching PLC addresses
  (`%ID`/`%QD` on 4-byte boundaries) and overlap checks.
- Conveyor encoder (DInt) and exit counter (DInt).
- Modbus TCP: 32-bit values in two registers, selectable word order.
- "Test all signals" self-test, tested live on S7-PLCSIM Advanced, TwinCAT ADS and CODESYS
  OPC UA.
- Photo to HMI graphic: turns a photo into an SVG/PNG symbol for WinCC, CODESYS and TwinCAT.
- Quick setup for push buttons: START (NO), STOP (NC), RESET, ACK, MODE.
- Each machine's signals in Properties: untick the ones you do not wire (they leave the PLC, the
  tag lists, the HMI and the starter program; an unused output keeps a fixed 0 or 1), and click any
  value to test it. Forced outputs win over the PLC, like a force table.
- Many smaller fixes.

- WinCC Unified screen from TIA Portal: lamps are tied to their tag (Tag dynamization of the color,
  value 0/1 -> color, visible in TIA Portal) instead of a script; values have a name, an output
  format ({I} or {F2}) and a unit; number displays and transmitters show their value on their own
  readout; indicator groups no longer land on other machines. A rebuild upgrades older screens.

- Machine from parts: a new editor window. A body (frame, box, column, table, tank, or a photo of
  your machine) and parts: cylinder, linear axis, motor, saw blade, drill, mixer, press plate,
  label pad, suction cup, gripper, pop-up, stopper and photo-eye. Parts mount on each other and
  move together; each brings its PLC signals (`MACHINE_PART_Signal`). Test the machine on a short
  conveyor (built-in cycle or by hand), keep it under "My machines", or save it as a
  `.machine.json` file. Seven ready machines to start from (pipe saw, drill, press, labeler,
  pick and place, lift and stamp, mixer) and a new sample plant.
- New product: pipe. It lies along the conveyor, its length is set at the feeder, and a saw cuts it
  into two real pieces.
- The HMI export shows the parts of machines from parts moving (graphic list driven by the end
  positions).
- The example SCL program is now optional in the export (off by default, folder
  PLC/Example_program), so nothing in the export writes outputs next to your own program.

- PLC addresses: Plant Builder no longer gives addresses by itself. You set them like in Factory
  I/O: type them, drag signals onto addresses in the new address map, or click "Assign free" (from
  a byte you choose). The same address twice, an output address on a sensor or an address that
  does not fit the data type is refused. "Renumber addresses" is gone.
- TIA Portal screen build: a signal whose address is already in your PLC tag table is tied to your
  own tag, so there is never a second tag at the same address. New PLC tags are made only at free
  addresses; otherwise the HMI tag is internal. Old Plant Builder tags that sit on the address of
  one of your tags are listed (not deleted). HMI buttons are internal HMI tags (no `%M` bits).
- TIA Portal screen build: the screen color is the background (no full-screen rectangle over the
  objects any more), buttons near the bottom edge go above their panel, and the TIA Portal version
  found is written into the import file.
- HMI pictures are no longer cut off (for example the robot arm in TIA Portal and TwinCAT): the
  picture box includes the resting position and the line width.
- The START / STOP / E-STOP labels of the operator panel no longer overlap.
- CODESYS: "Start CODESYS with a project..." really runs the screen script now (CODESYS needs
  `--option="value"` on its command line).
- TwinCAT: also finds older Visual Studio shells (2013, 2015).
- Offline: the zip library is part of the app; nothing is loaded from the internet.
- Process control: control valve 0-100 % (Set, Pos), pump speed drive (Speed, SpdAct) and heater
  power 0-100 % (HeatPwr), so PID and cascade loops can be tested. Built-in logic runs PI loops
  (level, level-flow cascade with a flow transmitter, temperature). New sample plant "PID and
  cascade control".
- Tutorial (docs/TUTORIAL.md) with screenshots, a 50 s video (docs/media) and example plants
  (examples/).
- Manual mode: a number output (for example a set point) takes a typed value; a Bool output
  still switches on click.

Earlier versions (v0.2 to v0.5.9) were private test builds.
