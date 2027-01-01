Plant Builder 2D for Windows
====================================

Start PlantBuilder2D.exe. No installation. The app is not signed, so Windows SmartScreen may
warn the first time: "More info" > "Run anyway".
Touch panel: View > Touch panel mode, or start it with   PlantBuilder2D.exe --kiosk
Your plant is kept in the app. Save / Open also work with .plant.json files.
Exports go where you choose (default: Documents\Plant Builder).

Edit, Run, Pause (top bar): Edit builds the plant, Run runs the simulation, Pause freezes it where it
is; Run goes on from there. Space switches between Run and Pause. Reset removes all products.

Who moves the plant: Logic in the top bar (a banner over the plant shows which one is active)
  Built-in (demo)    A small program inside the app runs the plant, so you can see it work without
                     a PLC. START, STOP and E-stop are wired to it. Every machine and robot does a
                     standard cycle: product arrives, stopper holds it, work, release.
  Manual (by hand)   Nothing moves by itself. Click a machine, a conveyor or a Q value in the I/O tab
                     to switch that output, for example to try one cylinder.
  PLC (your program) The built-in program is off. Your PLC reads every sensor and button (I) and
                     switches every output (Q). Until the PLC is connected all outputs are off and
                     the plant stands still; they go off again if the connection drops.
  A feeder set to "auto" keeps putting products on its conveyor like an upstream machine. Set Feeder
  to "plc" if your program should switch it (Q SRCn_Feed).

Sensors (palette "Sensors"): photo-eyes (diffuse, retro-reflective, through-beam, LED or laser),
inductive (metal only) and capacitive (any material) proximity sensors, ultrasonic or laser distance
sensors (digital switch point and/or analog distance; on a tank they measure the level), a vision
camera (OK / NOK / product code, own or PLC trigger) and a checkweigher (analog weight).
Every digital sensor can be NO or NC; analog values come as S7 (0..27648), Beckhoff (0..32767)
or engineering units (mm, g). The Fault setting simulates a wire break, a stuck signal or a frozen value.

Build your own (palette "Build your own", example plant "Build your own"):
  Own machine: choose the motion (tool down, across the belt, turning head, work zone), the cylinder
  (single-acting with spring return, or double-acting), stroke time and length, what it does to the
  product (fill, close/press, label, push off, nothing), the work time, a stopper, an analog position
  sensor, body, tool, color and name. Its PLC signals follow from that (Ext/Ret or Run, IsExt/IsRet,
  Present, Done, Bad, Pos).
  Machine kit: a machine from parts. Axes X (left/right), Y (in/out) and Z (up/down), each with
  length and travel time, Plus/Minus outputs, AtMin/AtMax limit switches and an optional analog
  position (Pos). A motor (Run, optional Rev, feedback FB) with a tool: mixer, cutter, drill, fan,
  gripper or none, on a tank, a table or nothing. Example plant "Machine kit (mixer, cutter)".
  Operator devices: push button (momentary or latching, NO or NC, color, lamp), selector or key switch
  (2 to 4 positions), emergency stop (latching, NC), potentiometer (analog input), pilot lamp.
  With Logic = Built-in, buttons labeled START and STOP and every E-stop run the demo logic;
  with Logic = PLC they are only inputs of your PLC.
  Displays: number (digital, dial gauge or bar graph, its own PLC value or any signal, scaling,
  decimals, unit, low/high alarm colors), text display (message number from the PLC), alarm (beacon,
  text, ACK button; from the PLC or from any Bool signal).
  Transmitters (ISA bubbles TT, PT, FT, LT): temperature of a tank (tanks can have a heater),
  pressure of a tank or a pump, flow through a valve or a pump, level.
Testing inputs: in the I/O tab click an I value to force it (Bool flips, Int: type a number,
empty releases). The plant and the PLC then see the forced value. "Release all" ends it.

Signals of one machine: click the machine, its PLC signals are listed under Properties.
  Tick box     Untick a signal the machine does not need (for example the robot's own Present sensor
               when a separate photo-eye does that job). It leaves the PLC tags, the address list, the
               HMI export and the starter program. An unused output keeps a fixed value you choose:
               "always 0" or "always 1" (for example a conveyor that always runs). An unused Stop means
               the machine has no stopper. The choice is saved with the plant.
  Test         Click a value to force it, like a force table: a Bool flips, a number takes what you type.
               In Run with the built-in logic or a PLC, a forced output wins over the program. Click
               again to release, or "Release all" in the I/O tab. In Manual, a click on Q just switches it.

Connecting the plant to a PLC: I/O tab > Connection. Set Logic to PLC and press Run.
The link looks after itself: after a new download from TIA, a stopped PLCSIM instance or a lost
network it reconnects every 3 s until it works again, and it connects by itself when the app starts
if it was connected last time. Only Disconnect stops it.
Addresses: a new element takes the next free address, so the addresses of the others never move.
"Renumber addresses" in the I/O tab gives every signal a new address in list order (Ctrl+Z undoes it).
PLC names: the first column of the I/O table is the name the PLC uses. Change it to match your own
program (e.g. CV1_Run -> M101_Conveyor); tag tables, GVLs and the HMI export use it too.
Match by (PLCSIM Advanced): "PLC name" finds each signal in the PLC tags; "Address" writes the inputs
and reads the outputs straight in the process image at the I/O table addresses (%I0.0, %Q0.0, %IW64),
whatever the tags are called in TIA.
Each element has PLC signals (I = sensor into the PLC, Q = PLC output). The I/O tab shows them
with a PLC address and exports the tag table. Help > Connection log shows what happened.


1) S7-PLCSIM Advanced + TIA Portal (like Factory I/O: the plant drives the PLC inputs and outputs)
-------------------------------------------------------------------------------------------------
  a. Plant Builder, I/O tab: "Copy for TIA tags".
  b. TIA Portal: PLC tags > Add new tag table (e.g. "Plant") > click the first empty Name cell > Ctrl+V.
     Every signal is now a PLC tag with its %I / %Q / %IW address. (Or import "TIA .xlsx".)
  c. Program: Export to HMI > PLC kit > IO_tags\PlantLogic_for_PLC_tags.scl is a starter program for
     these tags (External source files > Add new external file > Generate blocks from source),
     call "PlantLogic" in OB1. Or write your own program on these tags.
  d. PLCSIM Advanced control panel: start an instance, download the PLC from TIA, RUN.
  e. Plant Builder: Driver "S7-PLCSIM Advanced", press the refresh button to list the instances,
     Tag prefix empty, Connect. PLC Run / PLC Stop switch the instance.
  Data block instead of PLC tags: use the DB "PlantIO" from the PLC kit and the tag prefix  PlantIO.
  How it works: the app loads the PLCSIM Advanced API (installed with PLCSIM Advanced, folder
  Common Files\Siemens\PLCSIMADV\API) through Windows PowerShell. If PowerShell scripts are blocked
  on the PC by a company policy, use 2) OPC UA instead.

2) OPC UA: S7-1500 (also a PLCSIM Advanced instance), CODESYS, TwinCAT OPC UA server
-------------------------------------------------------------------------------------
  Driver "OPC UA", Endpoint e.g. opc.tcp://192.168.0.1:4840, Node id empty: the app browses the
  server and finds each variable by its name (CV1_Run, PE1_Out ...). Or give a pattern with {tag}:
     S7-1500 DB:   ns=3;s="PlantIO"."{tag}"
     CODESYS:      ns=4;s=|var|CODESYS Control Win V3 x64.Application.PlantIO.{tag}
  S7-1500 in TIA: PLC properties > OPC UA > Server > Activate OPC UA server; select the runtime
     license type; for a first test allow security policy "No security" and guest access.
     PLCSIM Advanced: OPC UA needs the instance on the "PLCSIM Virtual Eth. Adapter".
  CODESYS: add a GVL "PlantIO" (I/O tab > CODESYS GVL), add a Symbol Configuration with
     "Support OPC UA features" and PlantIO selected, download, run. Endpoint opc.tcp://localhost:4840.
  CODESYS with device user management (tested with Control Win V3 x64, V3.5 SP22): its OPC UA server
     takes no login while it has no certificate (anonymous is off, and a password is not taken without
     encryption). Once:
     1. View > Security Screen > Devices > refresh > select "OPC UA Server" > "Create a new certificate".
     2. In the app: Security "Sign & encrypt", User and Password of a device user, Connect.
     3. CODESYS puts the app's certificate "Plant Builder 2D@<PC name>" into Quarantined Certificates:
        drag it onto Trusted Certificates. The app keeps trying and connects by itself a few seconds later.
  Certificates: the app trusts the PLC's certificate the first time it connects and keeps its own
     certificate and the trusted ones in %APPDATA%\Plant Builder 2D\opcua-pki (delete a file in
     trusted\certs to stop trusting that PLC). Help > Connection log shows both thumbprints.
  Other servers that refuse "None": the same way, Security "Sign & encrypt" and trust the app's certificate
     on the server (TIA: trusted clients). The app takes the first policy the server offers
     (Basic256Sha256, Aes128_Sha256_RsaOaep or Aes256_Sha256_RsaPss).
  A refused login (wrong user or password) is not retried, so the PLC does not lock the user: correct it
     and press Connect. The password is kept only while the app runs.
  "localhost" is tried on IPv4 first: on some PCs another OPC UA program (a discovery server) listens on
     the IPv6 address of port 4840 and answers "BadServiceUnsupported".

3) TwinCAT 3 (ADS)
------------------
  On a PC with TwinCAT the app talks through Beckhoff's own TcAdsDll.dll (the TwinCAT router), so it also
  works with the user-mode runtime of TwinCAT 3.1.4026, which closes local ADS-over-TCP connections.
  Without TwinCAT on the PC it uses ADS over TCP (a route to the PLC is needed).
  Add a GVL "PlantIO" (I/O tab > TwinCAT GVL), activate the configuration, log in and start the PLC.
  Driver "TwinCAT ADS": AMS Net ID 127.0.0.1.1.1 (TwinCAT on this PC), port 851, prefix PlantIO.
  Another PC: its AMS Net ID, and a route to it in the TwinCAT router of this PC.

WinCC
-----
  Export to HMI makes the graphics, tags and scripts for WinCC Unified and WinCC Comfort / Advanced /
  Professional, plus a PLC data block and a starter program. See the README files in the export.

  Straight into TIA Portal (WinCC Unified panels, TIA Portal V21 with Openness):
  1. Open your project in TIA Portal. Your Windows user must be in the group "Siemens TIA Openness"
     (Computer Management > Local Users and Groups; sign out and in again after adding it).
  2. In Plant Builder: HMI > Siemens TIA Portal > Build screen: WinCC Unified panel. The first time, TIA asks for Openness
     access: answer Yes.
  3. The app makes the screen PB_<plant name> with the pictures of the plant, real buttons
     (press/release writes HMI_<signal> tags, %M100.0 and up) and lamps or number fields for the
     signals (moving, limits, feedback). Missing PLC tags and HMI tags go in tables "PlantBuilder".
     Pressing it again updates the same screen. Nothing is downloaded, nothing goes online.
  4. Check the screen and save the project in TIA Portal yourself. Two plants on one PLC can use
     the same I/Q addresses: the message says so; change them in the PLC tag table "PlantBuilder".
  HMI > Siemens TIA Portal > Check connection shows what the app sees. Details: tia_last.log next to main.js.

  WinCC Comfort / Advanced panels (HMI > Siemens TIA Portal > Build screen: Comfort / Advanced panel):
  the same screen with a tag table "PlantBuilder" on the absolute addresses of the I/O table. Connect the
  panel first the easy way: drag one PLC tag onto any screen of the panel (TIA makes the connection); the
  app then puts every tag on that connection. For the simulation with PLCSIM Advanced: PLCSIM in TCP/IP
  mode, S7ONLINE (Set PG/PC Interface) on "Siemens PLCSIM Virtual Ethernet Adapter.TCPIP.1", and that
  Windows adapter on an address of the PLC's subnet (for example 192.168.0.2 / 255.255.255.0).

  TwinCAT 3 (HMI > Beckhoff TwinCAT > Build screen): open your project in TwinCAT XAE first. Plant Builder adds,
  through Beckhoff's Automation Interface, the visualization PB_<plant> (pictures, lamps, value fields, buttons),
  the image pool PB_<plant>_Img (PNG files in <PLC project>\Images) and the GVL PlantHMI (one BOOL per button,
  TRUE while pressed). Lamps and values read GVL PlantIO (I/O tab > TwinCAT GVL). Build the PLC project to
  check, then save. Pressing it again replaces only these Plant Builder objects. Log: tc_last.log.

  CODESYS (HMI > CODESYS > Build screen): Plant Builder writes the screen, the pictures and a script to
  Documents\Plant Builder\CODESYS. In the CODESYS that has your project open: Tools > Scripting >
  Execute Script File... > PlantBuilder_Screen.py (the path is on the clipboard). Or let Plant Builder start
  CODESYS with a project file. It adds the visualization PB_<plant>, the image pool PB_<plant>_Img and the GVL
  PlantHMI, and lists signals that are missing in GVL PlantIO (I/O tab > CODESYS GVL). Needs CODESYS
  Visualization 4.x. Close the editor of PB_<plant> before building it again. Log: PlantBuilder_log.txt.

Modbus TCP (I/O tab > Connection > Driver Modbus TCP)
-----------------------------------------------------
  Server (default): Plant Builder is a Modbus TCP server, like a remote I/O station; the PLC is the client
  (S7 MB_CLIENT, CODESYS Modbus TCP Master, TwinCAT TF6250). Sensor %Ib.x = discrete input b*8+x,
  sensor %IWn = input register n/2, actuator %Qb.x = coil b*8+x, actuator %QWn = holding register n/2.
  Port 502 (or another, e.g. 1502). Windows may ask to allow the app through the firewall for other PCs.
  Client: Plant Builder polls the PLC's Modbus server. Layout "coils / registers" (CODESYS Modbus TCP Slave
  Device): sensors written as coils / holding registers, actuators read from discrete inputs / input
  registers, same numbers as above. Layout "process image" (S7 MB_SERVER): the I image is written to holding
  registers from "Inputs to register" (register = start + byte/2), the Q image is read from "Outputs from
  register" (FC3 or FC4); byte order Siemens (first byte high) or CODESYS/TwinCAT (first byte low).
  "Modbus map (CSV)" lists every signal with its Modbus number.

Status
------
  Tested on a real PC: S7-PLCSIM Advanced V8 (by name and by address), TwinCAT 3.1.4026 (ADS through
  TcAdsDll.dll, user-mode runtime) and CODESYS Control Win V3 x64 V3.5 SP22 (OPC UA, Sign & encrypt with
  user login): sensors and buttons to the PLC, conveyor outputs back. TIA Portal V21 Openness with an
  MTP700 Unified Comfort: screens for "Bottling line" and "Machine kit" built with pictures, buttons,
  lamps and tags (runtime simulation of the screen not tested yet). TwinCAT 3.1.4026 and CODESYS V3.5 SP22:
  screens built from Tools, both compile without errors. Modbus TCP server and client tested with test PLCs
  on the developer PC (not yet with a real PLC). OPC UA also against test servers
  that behave like an S7-1500. If a connection fails, Help > Connection log says at which step.
