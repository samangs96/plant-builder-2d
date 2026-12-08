# Changelog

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

Earlier versions (v0.2 to v0.5.9) were private test builds.
