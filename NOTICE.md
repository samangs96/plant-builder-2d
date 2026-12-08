# Third-party software

Plant Builder 2D is licensed under the GNU General Public License v3.0 (see [LICENSE](LICENSE)).
It includes or uses the following third-party software. All of it is under licenses that are
compatible with the GPL v3.

| Component | Version | License | Where | Source |
|---|---|---|---|---|
| Electron (includes Chromium and Node.js) | 45.6.1 | MIT; Chromium parts: see `LICENSES.chromium.html` in the release zip | Windows app runtime | https://github.com/electron/electron |
| ImageTracer.js, by András Jankovics | 1.2.6 | The Unlicense (public domain) | `src/tracer.js` | https://github.com/jankovicsandras/imagetracerjs |
| JSZip, by Stuart Knightley and contributors | 3.10.1 | MIT (dual-licensed MIT or GPL-3.0; used under MIT) | `bridge/web/jszip.min.js`, `winapp/page/jszip.min.js` | https://github.com/Stuk/jszip |
| TwinCAT.OpenFramework visualization samples, by Oleksandr Tiutyk | — | MIT | `winapp/drivers/visu/tc_templates.json` (see `NOTICE.txt` next to it) | https://github.com/trofimich/TwinCAT.OpenFramework |
| ads-client, by Jussi Isotalo | 2.2.0 | MIT | Beckhoff ADS driver | https://github.com/jisotalo/ads-client |
| node-opcua-client and its node-opcua-* packages, by Etienne Rossignon and contributors | 2.191.0 | MIT | OPC UA driver | https://github.com/node-opcua/node-opcua |

The npm packages above pull in further small packages. At the time of v0.5.10 their licenses are
MIT (most of them), ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD and The Unlicense. The full
list with versions is in `winapp/package-lock.json`; each package's license text is in its folder
under `resources/app/node_modules/` in the release zip.

The full license texts are shipped with each component:

- MIT, Electron: `LICENSE` file in the root of the release zip, next to `PlantBuilder2D.exe`
  (renamed to `LICENSE.electron.txt` by the build).
- Chromium: `LICENSES.chromium.html` in the root of the release zip.
- npm packages: inside each package folder.
- ImageTracer.js and JSZip: at the top of their source files.

## Trademarks

SIMATIC, TIA Portal, WinCC, S7-PLCSIM and STEP 7 are trademarks of Siemens AG. TwinCAT is a
trademark of Beckhoff Automation GmbH. CODESYS is a trademark of CODESYS GmbH. Modbus is a
trademark of Schneider Electric. Plant Builder 2D is not affiliated with these companies.
