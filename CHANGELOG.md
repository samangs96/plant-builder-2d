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
- Many smaller fixes.

Earlier versions (v0.2 to v0.5.9) were private test builds.
