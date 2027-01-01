# Plant Builder 2D - TIA Portal Openness helper. One job per run: info | build.
# Attaches to the TIA Portal that is already open on this PC and works in its open project only.
# It never goes online, never touches updates, never deletes anything outside its own "PB_" screen.
param([string]$Job, [string]$Out)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
try { [Console]::OutputEncoding = $utf8 } catch {}
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }
function Note([string]$s) { try { [IO.File]::AppendAllText($Out, $s + "`r`n", $utf8) } catch {} }
function Log([string]$s) { Note $s; Say @{ log = $s } }
$global:pbErrors = 0
function Warn([string]$s) { $global:pbErrors++; Log ('  ! ' + $s) }
function Done([bool]$ok, [string]$msg) { Note ('DONE ' + $ok + ' ' + $msg); Say @{ done = $true; ok = $ok; msg = $msg; error = $(if ($ok) { '' } else { $msg }) }; exit 0 }

# (not $job: PowerShell names ignore case and $Job is a [string] parameter)
$work = Get-Content -Raw -Path $Job | ConvertFrom-Json
Note ('job ' + $work.cmd + ' ' + (Get-Date -Format s) + ' PowerShell ' + $PSVersionTable.PSVersion + ' CLR ' + [Environment]::Version)

# ---------- find TIA Portal Openness (Siemens.Engineering.dll) ----------
$dlls = @()
try {
  foreach ($k in Get-ChildItem 'HKLM:\SOFTWARE\Siemens\Automation\Openness' -Recurse -ErrorAction SilentlyContinue) {
    foreach ($v in $k.GetValueNames()) { $d = [string]$k.GetValue($v); if ($d -like '*.dll') { $dlls += $d; Note ('registry ' + $k.Name + ' ' + $v + ' = ' + $d) } }
  }
} catch { Note ('registry: ' + $_.Exception.Message) }
$pf = $env:ProgramFiles
$diskDlls = @()
foreach ($v in 'V21', 'V20', 'V19', 'V18') {
  $api = Join-Path $pf ('Siemens\Automation\Portal ' + $v + '\PublicAPI')
  if (Test-Path $api) {
    foreach ($f in Get-ChildItem $api -Recurse -Filter 'Siemens.Engineering*.dll' -ErrorAction SilentlyContinue) {
      Note ('file ' + $f.FullName)
      if ($f.Name -in @('Siemens.Engineering.dll', 'Siemens.Engineering.Base.dll')) { $diskDlls += $f.FullName }
    }
  }
}
# up to V20 one Siemens.Engineering.dll; V21 splits it (net48\Siemens.Engineering.Base.dll + Step7 + WinCCUnified ...)
$main = $dlls | Where-Object { (Split-Path $_ -Leaf) -in @('Siemens.Engineering.dll', 'Siemens.Engineering.Base.dll') -and (Test-Path $_) } | Sort-Object -Descending | Select-Object -First 1
if (-not $main) {
  $main = $diskDlls | Where-Object { $_ -notmatch '\\net\d' -or $_ -match '\\net48\\' } | Select-Object -First 1
  if (-not $main) { $main = $diskDlls | Select-Object -First 1 }
}
if (-not $main) { Done $false 'TIA Portal Openness was not found (Siemens.Engineering.dll). It is an option of the TIA Portal setup.' }
Log ('Openness: ' + $main)
$apiDir = Split-Path $main
$binDir = $null
$m = [regex]::Match($main, '^(.*\\Portal (V\d+))\\')
if ($m.Success) { $binDir = Join-Path $m.Groups[1].Value 'Bin\PublicAPI' }
# the TIA Portal version (V17 ... V21): import documents must name it
$tiaVer = 'V21'; if ($m.Success) { $tiaVer = $m.Groups[2].Value } else { $mv = [regex]::Match($main, '\\(V\d+)\\'); if ($mv.Success) { $tiaVer = $mv.Groups[1].Value } }
Log ('TIA Portal ' + $tiaVer)
# The resolver must be C#: TIA loads assemblies on its own threads, and a PowerShell script block there deadlocks.
$pbDirs = @($apiDir, $binDir) | Where-Object { $_ -and (Test-Path $_) }
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Reflection;
public static class PbResolve {
  static string[] dirs;
  public static void Hook(string[] d) {
    dirs = d;
    AppDomain.CurrentDomain.AssemblyResolve += (s, e) => {
      string n = new AssemblyName(e.Name).Name + ".dll";
      foreach (string x in dirs) { string p = Path.Combine(x, n); if (File.Exists(p)) return Assembly.LoadFrom(p); }
      return null;
    };
  }
}
'@
[PbResolve]::Hook([string[]]$pbDirs)

# group membership (TIA refuses Openness to users outside "Siemens TIA Openness")
$groups = (whoami /groups) -join "`n"
$inGroup = $groups -match 'Siemens TIA Openness'
Log ('Windows group "Siemens TIA Openness": ' + $(if ($inGroup) { 'yes' } else { 'NO' }))

try { $asm = [Reflection.Assembly]::LoadFrom($main) } catch { Done $false ('Could not load Openness: ' + $_.Exception.Message) }
foreach ($f in Get-ChildItem $apiDir -Filter 'Siemens.Engineering*.dll' -ErrorAction SilentlyContinue) { if ($f.Name -like '*AddIn*') { continue }; try { [void][Reflection.Assembly]::LoadFrom($f.FullName) } catch { Note ('load ' + $f.Name + ': ' + $_.Exception.Message) } }

function GetSvc($obj, [type]$t) {
  $mi = $obj.GetType().GetMethods() | Where-Object { $_.Name -eq 'GetService' -and $_.IsGenericMethodDefinition } | Select-Object -First 1
  if (-not $mi) { return $null }
  return $mi.MakeGenericMethod($t).Invoke($obj, $null)
}
function T([string]$name) {
  foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) { try { $x = $a.GetType($name, $false); if ($x) { return $x } } catch {} }
  return $null
}
function AllDevices($proj) {
  $list = New-Object System.Collections.ArrayList
  foreach ($d in $proj.Devices) { [void]$list.Add($d) }
  $stack = New-Object System.Collections.Stack
  foreach ($g in $proj.DeviceGroups) { $stack.Push($g) }
  try { $stack.Push($proj.UngroupedDevicesGroup) } catch {}
  while ($stack.Count) { $g = $stack.Pop(); if (-not $g) { continue }; foreach ($d in $g.Devices) { [void]$list.Add($d) }; try { foreach ($s in $g.Groups) { $stack.Push($s) } } catch {} }
  return $list
}
function Softwares($dev) {
  $res = @(); $tSC = T 'Siemens.Engineering.HW.Features.SoftwareContainer'
  $stack = New-Object System.Collections.Stack
  foreach ($di in $dev.DeviceItems) { $stack.Push($di) }
  while ($stack.Count) {
    $di = $stack.Pop()
    try { $sc = GetSvc $di $tSC; if ($sc -and $sc.Software) { $res += ,@($di, $sc.Software) } } catch {}
    foreach ($c in $di.DeviceItems) { $stack.Push($c) }
  }
  return $res
}

# ---------- attach to the open TIA Portal ----------
$tTia = T 'Siemens.Engineering.TiaPortal'
if (-not $tTia) { Done $false 'Openness loaded, but the TiaPortal type is missing.' }
$procs = @($tTia::GetProcesses())
Log ('TIA Portal processes: ' + $procs.Count)
if (-not $procs.Count) { Done $false 'TIA Portal is not open. Open your project in TIA Portal first.' }
$proc = $procs | Where-Object { $_.ProjectPath } | Select-Object -First 1
if (-not $proc) { $proc = $procs[0] }
Log ('Attaching to TIA Portal (' + $proc.ProjectPath + '). If TIA asks for Openness access, choose Yes.')
try { $tia = $proc.Attach() } catch { Done $false ('TIA Portal refused the connection: ' + $_.Exception.Message + $(if (-not $inGroup) { ' Your Windows user is not in the group "Siemens TIA Openness".' } else { '' })) }
$proj = $tia.Projects | Select-Object -First 1
if (-not $proj) { $tia.Dispose(); Done $false 'No project is open in TIA Portal.' }
Log ('Attached. Project: ' + $proj.Name)

try {
  if ($work.cmd -eq 'info') {
    foreach ($dev in AllDevices $proj) {
      Log ('Device: ' + $dev.Name + ' | ' + $dev.TypeIdentifier)
      foreach ($p in Softwares $dev) {
        $di = $p[0]; $sw = $p[1]
        Log ('  Software: ' + $sw.Name + ' | ' + $sw.GetType().FullName + ' | item ' + $di.Name + ' ' + $di.TypeIdentifier)
        $tn = $sw.GetType().FullName
        if ($tn -match 'HmiUnified') {
          try { Log ('  Screens: ' + (($sw.Screens | ForEach-Object { $_.Name + ' ' + $_.Width + 'x' + $_.Height }) -join ', ')) } catch { Log ('  Screens: ' + $_.Exception.Message) }
          try { Log ('  Connections: ' + (($sw.Connections | ForEach-Object { $_.Name + ' -> ' + $_.Partner + ' (' + $_.CommunicationDriver + ')' }) -join ', ')) } catch { Log ('  Connections: ' + $_.Exception.Message) }
          try { Log ('  Tag tables: ' + (($sw.TagTables | ForEach-Object { $_.Name }) -join ', ') + ' | tags ' + @($sw.Tags).Count) } catch { Log ('  Tags: ' + $_.Exception.Message) }
          foreach ($pr in $sw.GetType().GetProperties()) { Note ('    HmiSoftware.' + $pr.Name + ' : ' + $pr.PropertyType.FullName) }
          foreach ($s in $sw.Screens) { foreach ($it in $s.ScreenItems) { Note ('    item ' + $s.Name + '/' + $it.Name + ' : ' + $it.GetType().FullName) } }
        }
        if ($tn -match 'Hmi\.HmiTarget') {
          # classic HMI (Basic, Comfort, Advanced): its screens, tags, lists and connections as XML (for the screen builder)
          $ex = Join-Path (Split-Path $Out) ('tia_export_classic\' + (Get-Date -Format 'yyyyMMdd_HHmmss')); New-Item -ItemType Directory -Force -Path $ex | Out-Null
          $eo = [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'WithDefaults')
          function ExpAll($items, [string]$kind) { foreach ($o in $items) { try { $o.Export((New-Object IO.FileInfo (Join-Path $ex ($sw.Name + '_' + $kind + '_' + ($o.Name -replace '[^\w]', '_') + '.xml'))), $eo); Note ('    exported ' + $kind + ' ' + $o.Name) } catch { Note ('    export ' + $kind + ' ' + $o.Name + ': ' + $_.Exception.Message) } } }
          foreach ($pr in $sw.GetType().GetProperties()) { Note ('    HmiTarget.' + $pr.Name + ' : ' + $pr.PropertyType.FullName) }
          try { Log ('  Screens: ' + (($sw.ScreenFolder.Screens | ForEach-Object { $_.Name }) -join ', ')); ExpAll $sw.ScreenFolder.Screens 'screen' } catch { Log ('  Screens: ' + $_.Exception.Message) }
          try { ExpAll $sw.TagFolder.TagTables 'tags' } catch { Note ('  tags: ' + $_.Exception.Message) }
          try { ExpAll $sw.Connections 'conn' } catch { Note ('  connections: ' + $_.Exception.Message) }
          try { ExpAll $sw.GraphicLists 'glist' } catch { Note ('  graphic lists: ' + $_.Exception.Message) }
          try { ExpAll $sw.TextLists 'tlist' } catch { Note ('  text lists: ' + $_.Exception.Message) }
          try { ExpAll $sw.ScreenTemplateFolder.ScreenTemplates 'template' } catch { Note ('  templates: ' + $_.Exception.Message) }
          try { foreach ($pr in $sw.ScreenFolder.GetType().GetProperties()) { Note ('    ScreenFolder.' + $pr.Name + ' : ' + $pr.PropertyType.FullName) }; foreach ($mt in $sw.ScreenFolder.Screens.GetType().GetMethods()) { if (-not $mt.IsSpecialName) { Note ('    Screens.' + $mt.Name + '(' + (($mt.GetParameters() | ForEach-Object { $_.ParameterType.Name }) -join ', ') + ')') } } } catch {}
        }
        if ($tn -match 'PlcSoftware') {
          try { foreach ($tt in $sw.TagTableGroup.TagTables) { Log ('  PLC tag table ' + $tt.Name + ': ' + (($tt.Tags | Select-Object -First 40 | ForEach-Object { $_.Name + '=' + $_.LogicalAddress }) -join ', ')) } } catch { Log ('  PLC tags: ' + $_.Exception.Message) }
          try { Log ('  Blocks: ' + (($sw.BlockGroup.Blocks | ForEach-Object { $_.Name }) -join ', ')) } catch {}
        }
      }
    }
    # members of the classes the screen builder needs
    try {
      $gp = GetSvc $proj (T 'Siemens.Engineering.Hmi.Globalization.GraphicsProvider')
      Note ('GraphicsProvider service: ' + [bool]$gp)
      if ($gp) {
        try {
          $ex = Join-Path (Split-Path $Out) 'tia_export'; New-Item -ItemType Directory -Force -Path $ex | Out-Null
          $g = $gp.Graphics.Find('SRC1'); if (-not $g) { $g = $gp.Graphics | Select-Object -First 1 }
          $eo = [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'WithDefaults')
          $g.Export((New-Object IO.FileInfo (Join-Path $ex ($g.Name + '.xml'))), $eo); Note ('exported graphic ' + $g.Name)
        } catch { Note ('graphic export: ' + $_.Exception.Message) }
      }
      if ($gp) { foreach ($pr in $gp.GetType().GetProperties()) { Note ('  gp prop ' + $pr.Name + ' : ' + $pr.PropertyType.FullName) }; try { Note ('  graphics now: ' + (($gp.Graphics | Select-Object -First 20 | ForEach-Object { $_.Name }) -join ', ')) } catch { Note ('  graphics: ' + $_.Exception.Message) } }
    } catch { Note ('GraphicsProvider: ' + $_.Exception.Message) }
    $want = @('Siemens.Engineering.Hmi.Globalization.GraphicsProvider','Siemens.Engineering.Hmi.Globalization.MultiLingualGraphic','Siemens.Engineering.Hmi.Globalization.MultiLingualGraphicComposition','Siemens.Engineering.ProjectBase','Siemens.Engineering.Project','Siemens.Engineering.HmiUnified.UI.Screens.HmiScreen','Siemens.Engineering.HmiUnified.UI.Shapes.HmiGraphicView','Siemens.Engineering.HmiUnified.UI.Shapes.HmiRectangle','Siemens.Engineering.HmiUnified.UI.Shapes.HmiText','Siemens.Engineering.HmiUnified.UI.Shapes.HmiCircle','Siemens.Engineering.HmiUnified.UI.Shapes.HmiLine','Siemens.Engineering.HmiUnified.UI.Widgets.HmiButton','Siemens.Engineering.HmiUnified.UI.Widgets.HmiTextBox','Siemens.Engineering.HmiUnified.UI.Widgets.HmiIOField','Siemens.Engineering.HmiUnified.UI.Dynamization.Script.ScriptDynamization','Siemens.Engineering.HmiUnified.UI.Dynamization.Script.Trigger','Siemens.Engineering.HmiUnified.UI.Dynamization.TagDynamization','Siemens.Engineering.HmiUnified.UI.Dynamization.ResourceListDynamization','Siemens.Engineering.HmiUnified.UI.Dynamization.ExpressionDynamization','Siemens.Engineering.HmiUnified.UI.Dynamization.DynamizationBaseComposition','Siemens.Engineering.HmiUnified.UI.Events.HmiButtonEventHandler','Siemens.Engineering.HmiUnified.UI.Events.HmiButtonEventHandlerComposition','Siemens.Engineering.HmiUnified.HmiTags.HmiTag','Siemens.Engineering.HmiUnified.HmiTags.HmiTagComposition','Siemens.Engineering.HmiUnified.HmiTags.HmiTagTableComposition','Siemens.Engineering.HmiUnified.TextGraphicList.HmiGraphicListComposition','Siemens.Engineering.HmiUnified.TextGraphicList.HmiGraphicList','Siemens.Engineering.HmiUnified.UI.Screens.HmiScreenComposition','Siemens.Engineering.HmiUnified.UI.Parts.HmiScreenElementBase')
    foreach ($w in $want) {
      $x = T $w; if (-not $x) { Note ('class ' + $w + ' MISSING'); continue }
      Note ('class ' + $w + ' : ' + $x.BaseType)
      foreach ($pr in $x.GetProperties()) { Note ('  prop ' + $pr.Name + ' : ' + $pr.PropertyType.FullName) }
      foreach ($mt in $x.GetMethods()) { if ($mt.IsSpecialName -or $mt.DeclaringType -eq [object]) { continue }; Note ('  meth ' + $mt.Name + '(' + (($mt.GetParameters() | ForEach-Object { $_.ParameterType.Name + ' ' + $_.Name }) -join ', ') + ')' + $(if ($mt.IsGenericMethodDefinition) { ' <generic>' } else { '' })) }
    }
    foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) {
      if ($a.GetName().Name -notlike 'Siemens.Engineering*') { continue }
      try { foreach ($x in $a.GetExportedTypes()) { if ($x.FullName -match 'Graphic' -and $x.Namespace -notlike '*HmiUnified*') { Note ('gtype ' + $x.FullName) } } } catch {}
    }
    # what the Unified API offers (names only, into the log file)
    foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) {
      if ($a.GetName().Name -notlike 'Siemens.Engineering*') { continue }
      Note ('assembly ' + $a.FullName)
      try { $types = $a.GetExportedTypes() } catch { continue }
      foreach ($x in $types) { if ($x.Namespace -like 'Siemens.Engineering.HmiUnified*') { Note ('type ' + $x.FullName + $(if ($x.IsEnum) { ' = ' + ([Enum]::GetNames($x) -join ',') } else { '' })) } }
    }
    $tia.Dispose()
    Done $true ('Connected to TIA Portal, project ' + $proj.Name + '. See the details file.')
  }
  # ---------- WinCC Comfort / Advanced panel (classic HMI): screen from SimaticML files made by wincc_classic.js ----------
  if ($work.cmd -eq 'size_classic' -or $work.cmd -eq 'build_classic') {
    $hmi = $null; $hmiDev = $null
    # a device with one software gives its pair unrolled (device item, software): look at every object, keep the HmiTarget
    foreach ($dev in AllDevices $proj) {
      foreach ($x in @(Softwares $dev)) {
        $sw = $(if ($x -is [array]) { $x[-1] } else { $x })
        if (-not $hmi -and $sw -and $sw.GetType().FullName -match 'Hmi\.HmiTarget$' -and (-not $work.hmi -or $sw.Name -eq $work.hmi -or $dev.Name -eq $work.hmi)) { $hmi = $sw; $hmiDev = $dev }
      }
    }
    $devName = $(if ($hmiDev) { [string]$hmiDev.Name } else { '' })
    if ($hmi) { Log ('Panel found: device ' + $devName + ', software ' + $hmi.Name + ', connections ' + @($hmi.Connections).Count) }
    if (-not $hmi) { $tia.Dispose(); Done $false 'No WinCC Comfort/Advanced panel in this project. Add one in TIA Portal (Add new device > HMI > SIMATIC Comfort Panel), then try again.' }
    $scrs = @($hmi.ScreenFolder.Screens)
    $W = 800; $H = 480
    # the screen size of the panel: from the export of a screen it already has (Screen has no Width attribute in Openness)
    try {
      if ($scrs.Count) {
        $xf = Join-Path ([IO.Path]::GetTempPath()) ('pb_size_' + [Guid]::NewGuid().ToString('N') + '.xml')
        $scrs[0].Export((New-Object IO.FileInfo $xf), [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'None'))
        $sx = [IO.File]::ReadAllText($xf)
        if ($sx -match '<Width>(\d+)</Width>') { $W = [int]$Matches[1] }; if ($sx -match '<Height>(\d+)</Height>') { $H = [int]$Matches[1] }
      }
    } catch { Note ('screen size: ' + $_.Exception.Message) }
    if ($work.cmd -eq 'size_classic') { $tia.Dispose(); Done $true ('' + $W + 'x' + $H + ' ' + $devName) }
    $dir = [string]$work.dir
    # the PLC connection: a connection in the panel's own Connections editor. Openness does not list the ones drawn in
    # Devices & networks, and an import with a wrong connection name can close TIA Portal, so no name is guessed.
    $conn = $null
    if ($true) {
      # first choice: the connection the panel's own HMI tags already use. An integrated connection (drawn in
      # Devices & networks, or made by dragging a PLC tag onto a screen) is not in Connections, but its tags name it
      foreach ($tt in @($hmi.TagFolder.TagTables)) {
        if ($conn) { break }
        if ($tt.Name -eq 'PlantBuilder') { continue }
        try {
          $xf = Join-Path ([IO.Path]::GetTempPath()) ('pb_conn_' + [Guid]::NewGuid().ToString('N') + '.xml')
          $tt.Export((New-Object IO.FileInfo $xf), [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'None'))
          $m = [regex]::Match([IO.File]::ReadAllText($xf), '<Connection TargetID="@OpenLink">\s*<Name>([^<]+)</Name>')
          if ($m.Success) { $conn = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value); Log ('Connection from tag table ' + $tt.Name + ': ' + $conn) }
        } catch { Note ('tag table ' + $tt.Name + ': ' + $_.Exception.Message) }
      }
    }
    if (-not $conn) { $conn = @($hmi.Connections | ForEach-Object { [string]$_.Name }) | Select-Object -First 1 }
    if (-not $conn) { $tia.Dispose(); Done $false ('The panel ' + $devName + ' has no PLC connection that Openness can see. In TIA Portal drag one PLC tag onto a screen of ' + $devName + ' (this makes the connection and an HMI tag that names it), or add one in ' + $devName + ' > Connections. Then try again.') }
    Log ('Panel ' + $devName + ' (' + $W + ' x ' + $H + '), connection ' + $conn)
    $tImp = [Enum]::Parse((T 'Siemens.Engineering.ImportOptions'), 'Override')
    function Why($e) { $m = $e.Exception.Message; $x = $e.Exception.InnerException; while ($x) { $m += ' | ' + $x.Message; $x = $x.InnerException }; return $m }
    # pictures (PNG) as project graphics
    $gp = GetSvc $proj (T 'Siemens.Engineering.Hmi.Globalization.GraphicsProvider'); $ng = 0
    foreach ($g in @($work.graphics)) {
      if (-not $g) { continue }
      try { [void]$gp.Graphics.Import((New-Object IO.FileInfo (Join-Path $dir ($g.name + '.xml'))), $tImp); $ng++ } catch { Warn ('graphic ' + $g.name + ': ' + (Why $_)) }
    }
    Log ('Pictures: ' + $ng + ' of ' + @($work.graphics).Count)
    # the tag table "PlantBuilder" on the panel's connection (absolute addresses of the I/O table)
    $tf = Join-Path $dir 'tags.xml'
    [IO.File]::WriteAllText($tf, ([IO.File]::ReadAllText($tf, $utf8)).Replace('@@CONN@@', [System.Security.SecurityElement]::Escape($conn)), $utf8)
    try { [void]$hmi.TagFolder.TagTables.Import((New-Object IO.FileInfo $tf), $tImp); Log ('Tag table PlantBuilder: ' + $work.tagCount + ' tags on ' + $conn) } catch { Warn ('tag table: ' + (Why $_)); $tia.Dispose(); Done $false ('TIA Portal did not take the tag table: ' + (Why $_)) }
    # the screen: same number as before when it exists, else the next free number
    $name = [string]$work.name; $num = 0; $max = 0
    # Openness has no Number attribute on a classic screen: the same screen is replaced by name, a new one gets the first free number
    $exist = @($hmi.ScreenFolder.Screens | Where-Object { $_.Name -eq $name }).Count -gt 0
    $sf = Join-Path $dir 'screen.xml'
    $sxml = ([IO.File]::ReadAllText($sf, $utf8))
    if ($exist) {
      # keep its number: read it from an export of that screen
      try {
        $xf = Join-Path ([IO.Path]::GetTempPath()) ('pb_num_' + [Guid]::NewGuid().ToString('N') + '.xml')
        (@($hmi.ScreenFolder.Screens | Where-Object { $_.Name -eq $name })[0]).Export((New-Object IO.FileInfo $xf), [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'None'))
        $tx = [IO.File]::ReadAllText($xf); if ($tx -match '<Number>(\d+)</Number>') { $num = [int]$Matches[1] } else { $num = 1 }
      } catch { Note ('screen number: ' + $_.Exception.Message) }
    } else {
      # numbers the other screens use
      $used = @{}
      foreach ($s in @($hmi.ScreenFolder.Screens)) {
        try {
          $xf = Join-Path ([IO.Path]::GetTempPath()) ('pb_num_' + [Guid]::NewGuid().ToString('N') + '.xml')
          $s.Export((New-Object IO.FileInfo $xf), [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'None'))
          $tx = [IO.File]::ReadAllText($xf)
          # an export without defaults leaves out the default number 1
          if ($tx -match '<Number>(\d+)</Number>') { $used[[int]$Matches[1]] = 1 } else { $used[1] = 1 }
        } catch { Note ('screen number: ' + $_.Exception.Message) }
      }
      $num = 1; while ($used.ContainsKey($num)) { $num++ }
      # numbers could not be read: a number well above the screens there are (a used number closes the import)
      if ($used.Count -eq 0) { $num = 50 + @($hmi.ScreenFolder.Screens).Count }
      Log ('Screen numbers in use: ' + (($used.Keys | Sort-Object) -join ', ') + ' (' + @($hmi.ScreenFolder.Screens).Count + ' screens); new screen gets ' + $num)
    }
    [IO.File]::WriteAllText($sf, $sxml.Replace('@@NUM@@', [string]$num), $utf8)
    $noPics = $false
    if ($work.noPics) {
      # import without the pictures (a failed import can close TIA Portal)
      $x = [regex]::Replace([IO.File]::ReadAllText($sf, $utf8), '<LinkList><Picture TargetID="@OpenLink"><Name>[^<]*</Name></Picture></LinkList>', '')
      [IO.File]::WriteAllText($sf, $x, $utf8); $noPics = $true
    }
    try { [void]$hmi.ScreenFolder.Screens.Import((New-Object IO.FileInfo $sf), $tImp); Log ('Screen ' + $name + ' (number ' + $num + '): ' + $work.count + ' objects') }
    catch { Warn ('screen: ' + (Why $_)); $tia.Dispose(); Done $false ('TIA Portal did not take the screen: ' + (Why $_)) }
    # compile the panel
    $state = ''; $ne = 0; $nw = 0
    try {
      $cs = GetSvc $hmi (T 'Siemens.Engineering.Compiler.ICompilable')
      if ($cs) {
        $res = $cs.Compile(); $state = [string]$res.State; $ne = [int]$res.ErrorCount; $nw = [int]$res.WarningCount
        $stack = New-Object System.Collections.Stack; foreach ($m in $res.Messages) { $stack.Push($m) }; $k = 0
        while ($stack.Count -and $k -lt 400) { $m = $stack.Pop(); $k++; if ([string]$m.State -match 'Error|Warning') { Note ('  compile ' + $m.State + ': ' + $m.Path + ' ' + $m.Description) }; foreach ($c in $m.Messages) { $stack.Push($c) } }
        Log ('Compile: ' + $state + ', errors ' + $ne + ', warnings ' + $nw)
      }
    } catch { Note ('compile: ' + (Why $_)) }
    $tia.Dispose()
    Done ($ne -eq 0) ('Screen "' + $name + '" built on ' + $devName + ': ' + $work.count + ' objects, ' + $work.tagCount + ' tags on ' + $conn + ', ' + $ng + ' pictures. Compile: ' + $(if ($state) { $state + ', errors ' + $ne + ', warnings ' + $nw } else { 'not run' }) + '.' + $(if ($noPics) { ' The machine pictures are in Project graphics (names end in _png) but are not linked to the screen yet.' } else { '' }) + ' Not saved: check it, then save the project in TIA Portal.')
  }
  # ---------- the HMI (WinCC Unified) and the PLC of the project ----------
  $hmi = $null; $plc = $null
  foreach ($dev in AllDevices $proj) { foreach ($p in Softwares $dev) { $tn = $p[1].GetType().FullName; if (-not $hmi -and $tn -match 'HmiUnified.HmiSoftware') { $hmi = $p[1] }; if (-not $plc -and $tn -match 'PlcSoftware') { $plc = $p[1] } } }
  if (-not $hmi) { $tia.Dispose(); Done $false 'No WinCC Unified HMI in this project (Comfort/Advanced panels are not supported by this button yet).' }
  $first = $hmi.Screens | Select-Object -First 1
  $W = 800; $H = 480; if ($first) { $W = [int]$first.Width; $H = [int]$first.Height }
  if ($work.cmd -eq 'size') { $tia.Dispose(); Done $true ('' + $W + 'x' + $H + ' ' + $hmi.Name) }

  if ($work.cmd -eq 'build') {
    Add-Type -AssemblyName System.Drawing
    $spec = $work.spec
    function Col([string]$h) { $h = $h.TrimStart('#'); return [System.Drawing.Color]::FromArgb(255, [Convert]::ToInt32($h.Substring(0, 2), 16), [Convert]::ToInt32($h.Substring(2, 2), 16), [Convert]::ToInt32($h.Substring(4, 2), 16)) }
    function Gen($comp, [type]$t, [string]$arg) {
      $mi = $comp.GetType().GetMethods() | Where-Object { $_.Name -eq 'Create' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 } | Select-Object -First 1
      return $mi.MakeGenericMethod($t).Invoke($comp, @($arg))
    }
    function Gen0($comp, [type]$t) {
      $mi = $comp.GetType().GetMethods() | Where-Object { $_.Name -eq 'Create' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 0 } | Select-Object -First 1
      return $mi.MakeGenericMethod($t).Invoke($comp, @())
    }
    $global:tuCache = @{}
    function TU([string]$n) {
      if ($global:tuCache.ContainsKey($n)) { return $global:tuCache[$n] }
      foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) {
        if ($a.GetName().Name -notlike 'Siemens.Engineering*') { continue }
        try { $x = $a.GetExportedTypes() | Where-Object { $_.Name -eq $n -and $_.Namespace -like 'Siemens.Engineering.HmiUnified.UI.Dynamization*' } | Select-Object -First 1; if ($x) { $global:tuCache[$n] = $x; return $x } } catch {}
      }
      throw ('type ' + $n + ' not found')
    }
    function SetP($obj, [string]$name, $val) {
      if ($name.Contains('.')) { $parts = $name.Split('.'); $sub = $obj; for ($q = 0; $q -lt $parts.Count - 1; $q++) { try { $sub = $sub.GetType().GetProperty($parts[$q]).GetValue($sub, $null) } catch { $sub = $null }; if (-not $sub) { Warn ($obj.Name + ': no ' + $name); return } }; SetP $sub $parts[-1] $val; return }
      $pi = $obj.GetType().GetProperty($name)
      if (-not $pi) { Warn ($obj.Name + ': no property ' + $name); return }
      try {
        $pt = $pi.PropertyType
        if ($pt -eq [System.Drawing.Color]) { $v = Col ([string]$val) }
        elseif ($pt.IsEnum) { $v = [Enum]::Parse($pt, [string]$val) }
        else { $v = [Convert]::ChangeType($val, $pt) }
        $pi.SetValue($obj, $v, $null)
      } catch { Warn ($obj.Name + '.' + $name + ' = ' + $val + ': ' + $_.Exception.InnerException.Message + $_.Exception.Message) }
    }
    function SetText($obj, [string]$str) {
      # Unified texts are rich text: <body><p>...</p></body>
      $h = '<body><p>' + [System.Security.SecurityElement]::Escape($str) + '</p></body>'
      try { $n = 0; foreach ($it in $obj.Text.Items) { $it.Text = $h; $n++ }; if (-not $n) { Warn ($obj.Name + ': text has no language') } } catch { Warn ($obj.Name + ' text: ' + $_.Exception.Message) }
    }

    # Tags. Plant Builder never changes the user's PLC tags. An HMI tag connects to the PLC tag the project already
    # has at the signal's address (any table), else to a PLC tag of the same name; a new PLC tag (table PlantBuilder)
    # is made only at a free address. A signal without address and without such a tag gets an internal HMI tag,
    # which the user connects to his own tag in TIA Portal.
    $made = @{ plc = 0; hmi = 0; items = 0; clash = 0; maps = 0; yours = 0; intern = 0; relink = 0; dup = 0 }
    # an address as area + byte range + bit (-1 = whole word / double word), so %ID68 also clashes with %IW70 or %I71.3
    function Span([string]$a) {
      $a = ([string]$a).Trim().ToUpper()
      if ($a -match '^%([IQM])(\d+)\.([0-7])$') { return @($matches[1], [int]$matches[2], [int]$matches[2], [int]$matches[3]) }
      if ($a -match '^%([IQM])([BWD])(\d+)$') { $n = @{ B = 0; W = 1; D = 3 }[$matches[2]]; return @($matches[1], [int]$matches[3], ([int]$matches[3] + $n), -1) }
      return $null
    }
    function SameSpan($x, $y) { return $x -and $y -and $x[0] -eq $y[0] -and $x[1] -eq $y[1] -and $x[2] -eq $y[2] -and $x[3] -eq $y[3] }
    function Hits($x, $y) { return $x -and $y -and $x[0] -eq $y[0] -and $x[1] -le $y[2] -and $y[1] -le $x[2] -and ($x[3] -lt 0 -or $y[3] -lt 0 -or $x[3] -eq $y[3]) }
    $ptags = New-Object System.Collections.ArrayList   # every PLC tag: name, address, span, table
    $byName = @{}
    $link = @{}                                        # HMI tag name -> PLC tag it shows
    if ($plc) {
      $tables = New-Object System.Collections.ArrayList; $gs = New-Object System.Collections.Stack; $gs.Push($plc.TagTableGroup)
      while ($gs.Count) { $g = $gs.Pop(); foreach ($t in $g.TagTables) { [void]$tables.Add($t) }; foreach ($sg in $g.Groups) { $gs.Push($sg) } }
      foreach ($t in $tables) { foreach ($x in $t.Tags) { $o = @{ name = [string]$x.Name; addr = [string]$x.LogicalAddress; span = (Span ([string]$x.LogicalAddress)); table = [string]$t.Name }; [void]$ptags.Add($o); $byName[$o.name] = $o } }
      Log ('PLC tags in the project: ' + $ptags.Count)
      # the user's tag at an address: a tag outside Plant Builder's own table comes first
      function AtAddr($sp) { $mine = $null; foreach ($o in $ptags) { if (SameSpan $o.span $sp) { if ($o.table -ne 'PlantBuilder') { return $o }; if (-not $mine) { $mine = $o } } }; return $mine }
      function Overlap($sp, [string]$self) { foreach ($o in $ptags) { if ($o.name -ne $self -and (Hits $o.span $sp)) { return $o } }; return $null }
      $tbl = $null
      foreach ($t in $spec.hmiTags) {
        $a = ([string]$t.addr).Trim().ToUpper(); $sp = Span $a
        if ($sp) {
          $o = AtAddr $sp
          if ($o) { $link[$t.name] = $o.name; if ($o.name -ne $t.plc) { $made.yours++; Log ('  ' + $t.plc + ' ' + $a + ' -> your tag ' + $o.name) }; continue }
          $n = $byName[[string]$t.plc]
          if ($n) { $link[$t.name] = $n.name; Warn ($t.plc + ': your tag of this name is at ' + $n.addr + ', Plant Builder uses ' + $a + '. The HMI shows your tag; check the address in the I/O tab.'); continue }
          $o = Overlap $sp ''
          if ($o) { $made.clash++; Warn ($t.plc + ': ' + $a + ' overlaps your tag ' + $o.name + ' (' + $o.addr + '). Not connected: give it another address in Plant Builder, or connect the HMI tag yourself.'); continue }
          try {
            if (-not $tbl) { $tbl = $plc.TagTableGroup.TagTables.Find('PlantBuilder'); if (-not $tbl) { $tbl = $plc.TagTableGroup.TagTables.Create('PlantBuilder') } }
            [void]$tbl.Tags.Create([string]$t.plc, [string]$t.type, $a)
            $o = @{ name = [string]$t.plc; addr = $a; span = $sp; table = 'PlantBuilder' }; [void]$ptags.Add($o); $byName[$o.name] = $o
            $link[$t.name] = $o.name; $made.plc++; Log ('PLC tag ' + $t.plc + ' ' + $t.type + ' ' + $a + ' (free address)')
          } catch { Warn ('PLC tag ' + $t.plc + ': ' + $_.Exception.Message) }
        } else {
          # no address: only a tag of the same name (the user named his tag like the signal, or the PLC name in the I/O tab like his tag)
          $n = $byName[[string]$t.plc]
          if ($n) { $link[$t.name] = $n.name }
        }
      }
      # Plant Builder's own PLC tags from earlier versions that sit on the address of one of the user's tags
      foreach ($o in $ptags) {
        if ($o.table -ne 'PlantBuilder' -or -not $o.span) { continue }
        foreach ($u in $ptags) { if ($u.table -ne 'PlantBuilder' -and (Hits $u.span $o.span)) { $made.dup++; Warn ('Table PlantBuilder: ' + $o.name + ' ' + $o.addr + ' shares its address with your tag ' + $u.name + '. The HMI uses ' + $u.name + '; you can delete ' + $o.name + ' from the table PlantBuilder if your program does not use it.'); break } }
      }
    } else { Log 'No PLC in the project: all HMI tags are internal.' }

    # HMI tags in Plant Builder's own table "PlantBuilder": made new, or connected again (its own tags only)
    $conn = ($hmi.Connections | Select-Object -First 1)
    $htbl = $hmi.TagTables.Find('PlantBuilder'); if (-not $htbl) { $htbl = $hmi.TagTables.Create('PlantBuilder') }
    $ownH = @{}; $listed = $false; try { foreach ($x in $htbl.Tags) { $ownH[[string]$x.Name] = $true }; $listed = $true } catch { Note ('  HMI table PlantBuilder: tags not listed (' + $_.Exception.Message + ')') }
    # is this HMI tag in Plant Builder's own table? (the table's tag list, else the tag's own table property)
    function OwnHmi($ht) {
      if ($listed) { return [bool]$ownH[[string]$ht.Name] }
      foreach ($k in 'TagTable', 'TagTableName') {
        $v = $null; try { $v = $ht.GetAttribute($k) } catch {}; if (-not $v) { try { $v = $ht.$k } catch {} }
        if ($v) { return ([string]$v -eq 'PlantBuilder') -or ([string]$v.Name -eq 'PlantBuilder') }
      }
      return $false
    }
    $internal = New-Object System.Collections.ArrayList
    foreach ($t in $spec.hmiTags) {
      $to = $link[$t.name]; $want = [bool]($to -and $conn)
      $ht = $hmi.Tags.Find($t.name)
      if ($ht -and -not (OwnHmi $ht)) { continue }   # the user's own HMI tag: left as it is
      try {
        if ($ht) {
          $was = ''; try { $was = [string]$ht.PlcTag } catch {}
          if ($want -and $was -eq $to) { continue }
          if ($want) { try { $ht.Connection = $conn.Name; $ht.PlcTag = $to; $made.relink++; Log ('  HMI tag ' + $t.name + ' -> PLC tag ' + $to); continue } catch { Note ('  ' + $t.name + ': ' + $_.Exception.Message + ' -> new') } }
          elseif (-not $was) { [void]$internal.Add($t.name); continue }
          $ht.Delete(); $ht = $null
        }
        $ht = $hmi.Tags.Create($t.name, 'PlantBuilder')
        if ($want) { $ht.Connection = $conn.Name; $ht.PlcTag = $to; try { $ht.AcquisitionCycle = 'T100ms' } catch {} }
        else { SetP $ht 'DataType' $t.type; [void]$internal.Add($t.name); $made.intern++ }
        $made.hmi++
      } catch { Warn ('HMI tag ' + $t.name + ': ' + $_.Exception.Message) }
    }
    Log ('Tags: ' + $made.plc + ' PLC tags made at free addresses, ' + $made.yours + ' signals on your own tags, ' + $made.hmi + ' HMI tags made, ' + $made.relink + ' connected again' + $(if ($conn) { ' (connection ' + $conn.Name + ')' } else { '' }))
    if ($internal.Count) { Log ('Internal HMI tags (not connected, connect them to your PLC tags if you need them): ' + ($internal -join ', ')) }

    # pictures of the elements as project graphics (only Plant Builder's own PB_ graphics are replaced)
    $gp = GetSvc $proj (T 'Siemens.Engineering.Hmi.Globalization.GraphicsProvider')
    $gdir = Join-Path $env:TEMP ('pb_graphics_' + [guid]::NewGuid().ToString('N'))
    $tImp = T 'Siemens.Engineering.ImportOptions'; $ng = 0
    foreach ($g in @($spec.graphics)) {
      if (-not $g) { continue }
      try {
        $sub = Join-Path $gdir ($g.name + ' files'); New-Item -ItemType Directory -Force -Path $sub | Out-Null
        [IO.File]::WriteAllText((Join-Path $sub 'DefaultImageStream.svg'), [string]$g.svg, $utf8)
        $xml = '<?xml version="1.0" encoding="utf-8"?><Document><Engineering version="' + $tiaVer + '" /><Hmi.Globalization.MultiLingualGraphic ID="0"><AttributeList><DefaultDithering>false</DefaultDithering><DefaultImageStream external="path">' + [System.Security.SecurityElement]::Escape($g.name) + ' files\DefaultImageStream.svg</DefaultImageStream><DefaultSmoothness>false</DefaultSmoothness><Name>' + [System.Security.SecurityElement]::Escape($g.name) + '</Name></AttributeList></Hmi.Globalization.MultiLingualGraphic></Document>'
        $xf = Join-Path $gdir ($g.name + '.xml'); [IO.File]::WriteAllText($xf, $xml, $utf8)
        [void]$gp.Graphics.Import((New-Object IO.FileInfo $xf), [Enum]::Parse($tImp, 'Override')); $ng++
      } catch { Warn ('graphic ' + $g.name + ': ' + $_.Exception.Message) }
    }
    try { Remove-Item -Recurse -Force $gdir } catch {}
    Log ('Pictures: ' + $ng + ' of ' + @($spec.graphics).Count)

    # the screen: Plant Builder's own screen PB_<plant> is updated in place (objects found by name), nothing is deleted
    $name = [string]$spec.screen.name
    $scr = $hmi.Screens.Find($name); $upd = [bool]$scr
    if (-not $scr) { $scr = $hmi.Screens.Create($name) }
    try { $scr.Width = [uint32]$spec.screen.w; $scr.Height = [uint32]$spec.screen.h } catch {}
    SetP $scr 'BackColor' '#eef1f4'
    Log ('Screen ' + $name + ' (' + $spec.screen.w + ' x ' + $spec.screen.h + ')' + $(if ($upd) { ', updated' } else { ', new' }))
    # objects Plant Builder made on its own screen earlier and that this plant no longer has (only PB_ names)
    $tmap = @{ GraphicView = 'HmiGraphicView'; IOField = 'HmiIOField'; Rectangle = 'HmiRectangle'; Text = 'HmiText'; Circle = 'HmiCircle'; Line = 'HmiLine'; Button = 'HmiButton' }
    $keep = @{}; foreach ($it in $spec.items) { $keep[[string]$it.name] = $tmap[[string]$it.t] }
    $old = @($scr.ScreenItems | Where-Object { $_.Name -like 'PB_*' -and $keep[$_.Name] -ne $_.GetType().Name })
    foreach ($o in $old) { try { $o.Delete() } catch { Warn ('remove old ' + $o.Name + ': ' + $_.Exception.Message) } }
    if ($old.Count) { Log ('Removed ' + $old.Count + ' old Plant Builder objects from ' + $name) }
    $types = @{ GraphicView = 'Siemens.Engineering.HmiUnified.UI.Shapes.HmiGraphicView'; IOField = 'Siemens.Engineering.HmiUnified.UI.Widgets.HmiIOField'; Rectangle = 'Siemens.Engineering.HmiUnified.UI.Shapes.HmiRectangle'; Text = 'Siemens.Engineering.HmiUnified.UI.Shapes.HmiText'; Circle = 'Siemens.Engineering.HmiUnified.UI.Shapes.HmiCircle'; Line = 'Siemens.Engineering.HmiUnified.UI.Shapes.HmiLine'; Button = 'Siemens.Engineering.HmiUnified.UI.Widgets.HmiButton' }
    $tScript = T 'Siemens.Engineering.HmiUnified.UI.Dynamization.Script.ScriptDynamization'
    $tTrig = T 'Siemens.Engineering.HmiUnified.UI.Dynamization.Script.TriggerType'
    $tBtnEv = T 'Siemens.Engineering.HmiUnified.UI.Enum.HmiButtonEventType'
    foreach ($it in $spec.items) {
      $o = $scr.ScreenItems.Find($it.name)
      # the background is the screen's BackColor; Plant Builder's old full-screen rectangle is taken away (it can cover the plant)
      if ($it.back) { if ($o -and $it.name -like 'PB_*') { try { $o.Delete(); Log ('Removed the old background rectangle ' + $it.name + ' (the screen color is used)') } catch { Warn ('remove ' + $it.name + ': ' + $_.Exception.Message) } }; continue }
      if ($o -and $o.GetType().FullName -ne $types[$it.t]) { Warn ($it.name + ' exists with another type, left as it is'); continue }
      if (-not $o) { try { $o = Gen $scr.ScreenItems (T $types[$it.t]) $it.name } catch { Warn ('create ' + $it.name + ': ' + $_.Exception.InnerException.Message); continue } }
      $made.items++
      foreach ($pp in $it.p.PSObject.Properties) { SetP $o $pp.Name $pp.Value }
      if ($null -ne $it.text) { SetText $o ([string]$it.text) }
      foreach ($sc in @($it.scripts)) {
        if (-not $sc) { continue }
        try {
          $d = $o.Dynamizations.Find($sc.prop)
          if ($d -and $d.GetType() -ne $tScript) { Warn ($it.name + '.' + $sc.prop + ' has another dynamization, left as it is'); continue }
          if (-not $d) { $d = Gen $o.Dynamizations $tScript $sc.prop }
          $d.ScriptCode = $sc.code
          $tr = $d.Trigger; $tr.Type = [Enum]::Parse($tTrig, $sc.cycle); try { $d.Trigger = $tr } catch {}
          try {
            $chk = $d.SyntaxCheck(); $ne = @($chk.Errors).Count
            if ($ne) { Warn ('script ' + $it.name + '.' + $sc.prop + ': ' + (($chk.Errors | ForEach-Object { ($_.PSObject.Properties | ForEach-Object { $_.Name + '=' + $_.Value }) -join ' ' }) -join ' | ')) }
            elseif (@($chk.Warnings).Count) { Note ('  script warning ' + $it.name + '.' + $sc.prop + ': ' + (($chk.Warnings | ForEach-Object { ($_.PSObject.Properties | ForEach-Object { $_.Name + '=' + $_.Value }) -join ' ' }) -join ' | ')) }
          } catch { Note ('  syntax check ' + $it.name + ': ' + $_.Exception.Message) }
        } catch { Warn ($it.name + ' script ' + $sc.prop + ': ' + $_.Exception.InnerException.Message + ' ' + $_.Exception.Message) }
      }
      # lamps: Tag dynamization of the color, value 0 / 1 -> color (visible and editable in TIA Portal); a script if that fails
      foreach ($mp in @($it.maps)) {
        if (-not $mp) { continue }
        $fresh = $false; $d = $null
        try {
          $tTag = T 'Siemens.Engineering.HmiUnified.UI.Dynamization.TagDynamization'
          $d = $o.Dynamizations.Find($mp.prop)
          # a color script from an older Plant Builder screen is replaced by the tag color (only on Plant Builder's own PB_ objects)
          if ($d -and $d.GetType() -eq $tScript -and $it.name -like 'PB_*') { try { $d.Delete(); $d = $null } catch { Note ('  ' + $it.name + ': old color script stays: ' + $_.Exception.Message) } }
          if ($d -and $d.GetType() -ne $tTag) { Note ('  ' + $it.name + '.' + $mp.prop + ' keeps its ' + $d.GetType().Name); continue }
          if (-not $d) { $d = Gen $o.Dynamizations $tTag $mp.prop; $fresh = $true }
          $d.Tag = $mp.tag
          $cv = $d.ValueConverter
          try { if ($cv.IsFormulaSelected) { $cv.IsFormulaSelected = $false } } catch {}
          $tbl = $cv.MappingTable
          $curEntries = @($tbl.Entries)
          if ($curEntries.Count -eq 0) {
            $tbl.ConditionType = [Enum]::Parse((TU 'ConditionType'), 'Range')
            $tRange = TU 'MappingTableEntryRange'
            foreach ($en in $mp.entries) {
              $e = Gen0 $tbl.Entries $tRange
              $e.From = [int]$en.from; $e.To = [int]$en.to; $e.Value = Col ([string]$en.v)
            }
          } elseif ($curEntries.Count -eq @($mp.entries).Count) {
            for ($ei = 0; $ei -lt $curEntries.Count; $ei++) {
              try { $curEntries[$ei].Value = Col ([string]$mp.entries[$ei].v) } catch {}
            }
          }
          $made.maps++
        } catch {
          $why = $_.Exception.Message; if ($_.Exception.InnerException) { $why = $_.Exception.InnerException.Message + ' ' + $why }
          Note ('  tag color ' + $it.name + ': ' + $why + ' -> script')
          if ($fresh -and $d) { try { $d.Delete() } catch {} }
          foreach ($sc in @($it.fallback)) {
            if (-not $sc) { continue }
            try { $d2 = $o.Dynamizations.Find($sc.prop); if (-not $d2) { $d2 = Gen $o.Dynamizations $tScript $sc.prop }; $d2.ScriptCode = $sc.code; $tr = $d2.Trigger; $tr.Type = [Enum]::Parse($tTrig, $sc.cycle); try { $d2.Trigger = $tr } catch {} } catch { Warn ($it.name + ' color script: ' + $_.Exception.Message) }
          }
        }
      }
      foreach ($tb in @($it.tags)) {
        if (-not $tb) { continue }
        try {
          $tTag = T 'Siemens.Engineering.HmiUnified.UI.Dynamization.TagDynamization'
          $d = $o.Dynamizations.Find($tb.prop); if (-not $d) { $d = Gen $o.Dynamizations $tTag $tb.prop }
          $d.Tag = $tb.tag
        } catch { Warn ($it.name + ' tag ' + $tb.prop + ': ' + $_.Exception.InnerException.Message + ' ' + $_.Exception.Message) }
      }
      foreach ($ev in @($it.events)) {
        if (-not $ev) { continue }
        try { $et = [Enum]::Parse($tBtnEv, $ev.ev); $h = $o.EventHandlers.Find($et); if (-not $h) { $h = $o.EventHandlers.Create($et) }; $h.Script.ScriptCode = $ev.code } catch { Warn ($it.name + ' event ' + $ev.ev + ': ' + $_.Exception.Message) }
      }
    }
    try { $v = ($scr.Validate() | Out-String).Trim(); if ($v) { Note ('validate screen: ' + $v) } } catch { Note ('validate: ' + $_.Exception.Message) }
    Log ('Screen objects: ' + $made.items + ' of ' + @($spec.items | Where-Object { -not $_.back }).Count + ', objects with tag colors: ' + $made.maps + ', problems: ' + $global:pbErrors)
    $tia.Dispose()
    Done $true ('Screen "' + $name + '" ' + $(if ($upd) { 'updated' } else { 'built' }) + ': ' + $made.items + ' objects. Tags: ' + $made.yours + ' signals on your own PLC tags, ' + $made.plc + ' new PLC tags at free addresses, ' + $internal.Count + ' internal HMI tags (connect them yourself)' + $(if ($made.dup) { ', ' + $made.dup + ' old Plant Builder PLC tags share an address with yours (see the log)' } else { '' }) + $(if ($global:pbErrors) { ', ' + $global:pbErrors + ' notes (see the log)' } else { '' }) + '. Not saved: check it, then save the project in TIA Portal.')
  }
  $tia.Dispose()
  Done $false ('Unknown job ' + $work.cmd)
} catch {
  $msg = $_.Exception.Message; Note ($_ | Out-String)
  try { $tia.Dispose() } catch {}
  Done $false $msg
}
