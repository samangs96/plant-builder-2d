# Plant Builder 2D - WinCC Basic / Comfort / Advanced panels (classic HMI) through TIA Portal Openness.
# Used by tia.ps1 (jobs size_classic and build_classic); it uses the helpers Log, Note, Warn, Done, T, GetSvc,
# AllDevices and Softwares of tia.ps1. wincc_classic.js makes the SimaticML files, this file imports them.
# A failed import can close TIA Portal, so names, numbers, languages and pictures are checked first.

function Why($e) { $m = $e.Exception.Message; $x = $e.Exception.InnerException; while ($x) { $m += ' | ' + $x.Message; $x = $x.InnerException }; return $m }

# one Openness object as an XML document (through a temporary file of our own)
function ExportXml($obj, [string]$option) {
  $xf = Join-Path ([IO.Path]::GetTempPath()) ('pb_x_' + [Guid]::NewGuid().ToString('N') + '.xml')
  try {
    [void]$obj.Export((New-Object IO.FileInfo $xf), [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), $option))
    $d = New-Object Xml.XmlDocument; $d.PreserveWhitespace = $true; $d.LoadXml([IO.File]::ReadAllText($xf)); return ,$d
  } finally { try { if ([IO.File]::Exists($xf)) { [IO.File]::Delete($xf) } } catch {} }
}

# every screen / tag table with the list it is in, the ones in folders too
function ClassicItems($folder, [string]$prop) {
  $res = New-Object System.Collections.ArrayList
  $stack = New-Object System.Collections.Stack; $stack.Push($folder)
  while ($stack.Count) {
    $f = $stack.Pop()
    foreach ($x in $f.$prop) { [void]$res.Add(@{ obj = $x; name = [string]$x.Name; folder = $f }) }
    try { foreach ($g in $f.Folders) { $stack.Push($g) } } catch { Note ('folders: ' + $_.Exception.Message) }
  }
  return ,$res
}

# the classic panels of the project: a device with one software gives its pair unrolled (device item, software)
function ClassicPanels($proj) {
  $res = New-Object System.Collections.ArrayList
  foreach ($dev in AllDevices $proj) {
    foreach ($x in @(Softwares $dev)) {
      $sw = $(if ($x -is [array]) { $x[-1] } else { $x })
      if ($sw -and $sw.GetType().FullName -match 'Hmi\.HmiTarget$' -and -not @($res | Where-Object { [object]::ReferenceEquals($_.sw, $sw) -or ($_.name -eq [string]$dev.Name -and $_.swName -eq [string]$sw.Name) }).Count) {
        $ids = [string]$dev.TypeIdentifier
        try { foreach ($di in $dev.DeviceItems) { $ids += ' ' + $di.TypeIdentifier } } catch {}
        [void]$res.Add(@{ sw = $sw; swName = [string]$sw.Name; name = [string]$dev.Name; ids = $ids })
      }
    }
  }
  return ,$res
}

# screen size: from a screen the panel has, else from the order number of a Basic or Comfort panel; 0 = not known
function ClassicSize($panel, $screens) {
  foreach ($s in $screens) {
    try {
      $a = (ExportXml $s.obj 'WithDefaults').SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList')
      if ($a -and $a.Width -and $a.Height) { return @([int]$a.Width, [int]$a.Height) }
    } catch { Note ('screen size from ' + $s.name + ': ' + $_.Exception.Message) }
  }
  $m = [regex]::Match($panel.ids, '6AV2\s*12[34]-\d([DGJMQUX])')
  if ($m.Success) { switch ($m.Groups[1].Value) { 'D' { return @(480, 272) } 'G' { return @(800, 480) } 'J' { return @(800, 480) } 'M' { return @(1280, 800) } 'Q' { if ($panel.ids -match '124-\dQC1') { return @(1366, 768) }; return @(1280, 800) } 'U' { return @(1366, 768) } default { return @(1920, 1080) } } }
  return @(0, 0)
}

# the PLC connections to choose from. An integrated connection (made by dragging a PLC tag onto a screen) is not in
# Connections, but the HMI tags that use it name it: those come first, they are the ones in use.
function ClassicConnections($hmi, $tables) {
  $res = New-Object System.Collections.ArrayList; $late = @()
  foreach ($t in $tables) {
    try {
      foreach ($n in (ExportXml $t.obj 'None').SelectNodes('//Connection/Name')) {
        $c = $n.InnerText.Trim(); if (-not $c) { continue }
        if ($t.name -eq 'PlantBuilder') { $late += $c } elseif (-not $res.Contains($c)) { [void]$res.Add($c) }
      }
    } catch { Note ('tag table ' + $t.name + ': ' + $_.Exception.Message) }
  }
  foreach ($c in @($hmi.Connections | ForEach-Object { [string]$_.Name }) + $late) { if ($c -and -not $res.Contains($c)) { [void]$res.Add($c) } }
  return ,$res
}

# IDs of a SimaticML document: unique hex numbers in document order
function ReId($doc) { $n = 0; foreach ($a in $doc.SelectNodes('//@ID')) { $a.Value = $n.ToString('X'); $n++ } }

function ClassicSizeJob($proj, $work) {
  $list = New-Object System.Collections.ArrayList
  foreach ($p in (ClassicPanels $proj)) {
    $scr = ClassicItems $p.sw.ScreenFolder 'Screens'; $tab = ClassicItems $p.sw.TagFolder 'TagTables'
    $wh = ClassicSize $p $scr; $con = ClassicConnections $p.sw $tab
    $has = @($scr | Where-Object { $_.name -eq [string]$work.name }).Count -gt 0
    Log ('Panel ' + $p.name + ' (' + $p.ids + '): ' + $wh[0] + ' x ' + $wh[1] + ', ' + $scr.Count + ' screens, connections: ' + ($con -join ', '))
    [void]$list.Add(@{ name = $p.name; w = $wh[0]; h = $wh[1]; conns = [string[]]$con.ToArray(); exists = $has })
  }
  if (-not $list.Count) { Done $false 'No WinCC Basic, Comfort or Advanced panel in this project. Add one in TIA Portal (Add new device > HMI > SIMATIC Comfort Panel), then try again.' }
  Done $true ('' + $list[0].w + 'x' + $list[0].h + ' ' + $list[0].name) @{ project = [string]$proj.Name; panels = $list.ToArray() }
}

function ClassicBuildJob($proj, $work, [string]$tiaVer) {
  $sorry = ' Nothing was saved: to go back to how the project was, close it in TIA Portal without saving.'
  $all = ClassicPanels $proj
  $panel = @($all | Where-Object { -not $work.hmi -or $_.name -eq [string]$work.hmi }) | Select-Object -First 1
  if (-not $panel) { Done $false ('The panel ' + $work.hmi + ' was not found in the open project.') }
  $hmi = $panel.sw; $devName = $panel.name; $dir = [string]$work.dir; $name = [string]$work.name
  $screens = ClassicItems $hmi.ScreenFolder 'Screens'; $tables = ClassicItems $hmi.TagFolder 'TagTables'
  $conns = ClassicConnections $hmi $tables
  if ($work.conn -and -not $conns.Contains([string]$work.conn)) { Done $false ('The connection ' + $work.conn + ' is not in ' + $devName + ' any more, so nothing was changed.') }
  $conn = $(if ($work.conn) { [string]$work.conn } else { $conns | Select-Object -First 1 })
  if (-not $conn) { Done $false ('The panel ' + $devName + ' has no PLC connection that Openness can see. In TIA Portal drag one PLC tag onto a screen of ' + $devName + ' (this makes the connection and an HMI tag that names it), or add one in ' + $devName + ' > Connections. Then try again.') }
  Log ('Panel ' + $devName + ', connection ' + $conn + ', TIA Portal ' + $tiaVer)
  $tImp = [Enum]::Parse((T 'Siemens.Engineering.ImportOptions'), 'Override')

  # texts: in every language the project has
  $cult = @('en-US')
  try {
    $act = @($proj.LanguageSettings.ActiveLanguages | ForEach-Object { [string]$_.Culture.Name } | Where-Object { $_ })
    if ($act.Count) { $cult = $act }
    Log ('Text languages: ' + ($cult -join ', '))
  } catch { Note ('languages: ' + $_.Exception.Message) }
  function LoadDoc([string]$file) {
    $s = [IO.File]::ReadAllText($file, $utf8).Replace('<Engineering version="V21" />', '<Engineering version="' + $tiaVer + '" />').Replace('<Culture>en-US</Culture>', '<Culture>' + $cult[0] + '</Culture>')
    $d = New-Object Xml.XmlDocument; $d.PreserveWhitespace = $true; $d.LoadXml($s)
    for ($q = 1; $q -lt $cult.Count; $q++) {
      foreach ($c in @($d.SelectNodes("//Culture[.='" + $cult[0] + "']"))) { $it = $c.ParentNode.ParentNode; $x = $it.CloneNode($true); $x.SelectSingleNode('AttributeList/Culture').InnerText = $cult[$q]; [void]$it.ParentNode.AppendChild($x) }
    }
    if ($cult.Count -gt 1) { ReId $d }
    return ,$d
  }
  function SaveDoc($doc, [string]$file) { [IO.File]::WriteAllText($file, $doc.OuterXml, $utf8) }

  # what is replaced is kept as an XML file first (TIA Portal can import it again)
  $oldScr = $screens | Where-Object { $_.name -eq $name } | Select-Object -First 1
  $oldTab = $tables | Where-Object { $_.name -eq 'PlantBuilder' } | Select-Object -First 1
  $bak = ''
  if ($work.backup -and ($oldScr -or $oldTab)) {
    try {
      $bak = Join-Path ([string]$work.backup) ((Get-Date -Format 'yyyyMMdd_HHmmss') + '_' + ($devName -replace '[^\w-]', '_')); [void][IO.Directory]::CreateDirectory($bak)
      $wd = [Enum]::Parse((T 'Siemens.Engineering.ExportOptions'), 'WithDefaults')
      if ($oldScr) { [void]$oldScr.obj.Export((New-Object IO.FileInfo (Join-Path $bak ($name + '.xml'))), $wd) }
      if ($oldTab) { [void]$oldTab.obj.Export((New-Object IO.FileInfo (Join-Path $bak 'PlantBuilder_tags.xml')), $wd) }
      Log ('Before the change: ' + $bak)
    } catch { Done $false ('The old screen could not be kept as a file, so nothing was changed: ' + (Why $_)) }
  }

  # ---- files: everything is prepared before the first import ----
  $tagDoc = LoadDoc (Join-Path $dir 'tags.xml'); $scrDoc = LoadDoc (Join-Path $dir 'screen.xml')
  foreach ($n in $tagDoc.SelectNodes('//Connection/Name')) { if ($n.InnerText -eq '@@CONN@@') { $n.InnerText = $conn } }
  # the other screens: their numbers and the HMI tags they use
  $ci = [StringComparer]::OrdinalIgnoreCase
  $used = @{}; $num = 0; $elsewhere = New-Object 'System.Collections.Generic.HashSet[string]' ($ci)
  foreach ($s in $screens) {
    try {
      $sd = ExportXml $s.obj 'WithDefaults'; $nn = $sd.SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList/Number')
      if ($oldScr -and $s.name -eq $name) { $num = [int]$nn.InnerText; continue }
      $used[[int]$nn.InnerText] = 1
      foreach ($n in $sd.SelectNodes('//Tag[@TargetID]/Name | //Value[@TargetID]/Name')) { [void]$elsewhere.Add($n.InnerText) }
    } catch { Done $false ('The screen ' + $s.name + ' of this panel could not be read, so nothing was changed: ' + (Why $_)) }
  }
  # HMI tag names are unique in the whole panel. A name gets _PB when one of the user's own tables has it, or when
  # another Plant Builder screen uses it for another address (two plants with a CV1_Run each)
  $taken = New-Object 'System.Collections.Generic.HashSet[string]' ($ci)
  foreach ($t in $tables) {
    if ($t.name -eq 'PlantBuilder') { continue }
    try { foreach ($n in (ExportXml $t.obj 'None').SelectNodes('//Hmi.Tag.Tag/AttributeList/Name')) { [void]$taken.Add($n.InnerText) } }
    catch { Done $false ('The HMI tag table ' + $t.name + ' could not be read, so nothing was changed: ' + (Why $_)) }
  }
  function TagKey($t) { $a = $t.SelectSingleNode('AttributeList/LogicalAddress'); $c = $t.SelectSingleNode('LinkList/Connection/Name'); return ($(if ($a) { $a.InnerText } else { '' }) + '|' + $(if ($c) { $c.InnerText } else { '' })) }
  $shared = New-Object 'System.Collections.Generic.Dictionary[string,string]' ($ci); $oldDoc = $null
  if ($oldTab) {
    try {
      $oldDoc = ExportXml $oldTab.obj 'None'
      foreach ($t in $oldDoc.SelectNodes('/Document/Hmi.Tag.TagTable/ObjectList/Hmi.Tag.Tag')) { $nm = $t.SelectSingleNode('AttributeList/Name').InnerText; if ($elsewhere.Contains($nm)) { $shared[$nm] = TagKey $t } }
    } catch { Done $false ('The tag table PlantBuilder could not be read, so nothing was changed: ' + (Why $_)) }
  }
  $mine = New-Object 'System.Collections.Generic.HashSet[string]' ($ci)
  foreach ($n in $tagDoc.SelectNodes('//Hmi.Tag.Tag/AttributeList/Name')) { [void]$mine.Add($n.InnerText) }
  function Busy([string]$n, [string]$key) { return ($taken.Contains($n) -or ($shared.ContainsKey($n) -and $shared[$n] -ne $key)) }
  $ren = @{}
  foreach ($t in @($tagDoc.SelectNodes('//Hmi.Tag.Tag'))) {
    $n = $t.SelectSingleNode('AttributeList/Name'); $o = $n.InnerText; $key = TagKey $t
    if (-not (Busy $o $key)) { continue }
    $k = $o + '_PB'; $i = 2; while ((Busy $k $key) -or $mine.Contains($k)) { $k = $o + '_PB' + $i; $i++ }
    $ren[$o] = $k; [void]$mine.Remove($o); [void]$mine.Add($k); $n.InnerText = $k
  }
  if ($ren.Count) {
    foreach ($n in $scrDoc.SelectNodes('//Tag[@TargetID]/Name | //Value[@TargetID]/Name')) { if ($ren.ContainsKey($n.InnerText)) { $n.InnerText = $ren[$n.InnerText] } }
    Log ('Names the panel already uses for something else, here with _PB: ' + (($ren.Keys | Sort-Object) -join ', '))
  }
  # the table is shared by all Plant Builder screens of the panel: tags of the other screens stay in it
  $kept = 0
  if ($oldDoc) {
    $box = $tagDoc.SelectSingleNode('/Document/Hmi.Tag.TagTable/ObjectList')
    foreach ($t in $oldDoc.SelectNodes('/Document/Hmi.Tag.TagTable/ObjectList/Hmi.Tag.Tag')) {
      $nm = $t.SelectSingleNode('AttributeList/Name').InnerText
      if ($mine.Contains($nm) -or $taken.Contains($nm)) { continue }
      [void]$box.AppendChild($tagDoc.ImportNode($t, $true)); $kept++
    }
  }
  ReId $tagDoc
  # screen number: an old screen keeps its number, a new one gets the first free one (a used number can close TIA Portal)
  if (-not $num) { $num = 1; while ($used.ContainsKey($num)) { $num++ } }
  $scrDoc.SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList/Number').InnerText = [string]$num

  # ---- pictures (PNG) as project graphics; a picture that is missing leaves its place empty ----
  $gp = GetSvc $proj (T 'Siemens.Engineering.Hmi.Globalization.GraphicsProvider'); $ng = 0
  $pics = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  foreach ($g in @($work.graphics)) {
    if (-not $g) { continue }
    $gf = Join-Path $dir ($g.name + '.xml')
    try { SaveDoc (LoadDoc $gf) $gf; [void]$gp.Graphics.Import((New-Object IO.FileInfo $gf), $tImp); [void]$pics.Add([string]$g.name); $ng++ } catch { Warn ('picture ' + $g.name + ': ' + (Why $_)) }
  }
  $nolink = 0
  foreach ($l in @($scrDoc.SelectNodes('//LinkList[Picture]'))) { if (-not $pics.Contains($l.SelectSingleNode('Picture/Name').InnerText)) { [void]$l.ParentNode.RemoveChild($l); $nolink++ } }
  Log ('Pictures: ' + $ng + ' of ' + @($work.graphics).Count)

  # ---- the tag table, then the screen ----
  $tf = Join-Path $dir 'tags_ready.xml'; SaveDoc $tagDoc $tf
  $into = $(if ($oldTab) { $oldTab.folder } else { $hmi.TagFolder })
  try { [void]$into.TagTables.Import((New-Object IO.FileInfo $tf), $tImp); Log ('Tag table PlantBuilder: ' + $work.tagCount + ' tags on ' + $conn + $(if ($kept) { ', ' + $kept + ' other tags kept' } else { '' })) }
  catch { Done $false ('TIA Portal did not take the tag table: ' + (Why $_) + $sorry) }
  $sf = Join-Path $dir 'screen_ready.xml'; SaveDoc $scrDoc $sf
  $into = $(if ($oldScr) { $oldScr.folder } else { $hmi.ScreenFolder })
  try { [void]$into.Screens.Import((New-Object IO.FileInfo $sf), $tImp); Log ('Screen ' + $name + ' (number ' + $num + '): ' + $work.count + ' objects') }
  catch { Done $false ('TIA Portal did not take the screen: ' + (Why $_) + $sorry) }

  # ---- compile the panel ----
  $state = ''; $ne = 0; $nw = 0
  try {
    $cs = GetSvc $hmi (T 'Siemens.Engineering.Compiler.ICompilable')
    if ($cs) {
      $res = $cs.Compile(); $state = [string]$res.State; $ne = [int]$res.ErrorCount; $nw = [int]$res.WarningCount
      $stack = New-Object System.Collections.Stack; foreach ($m in $res.Messages) { $stack.Push($m) }; $k = 0
      while ($stack.Count -and $k -lt 400) { $m = $stack.Pop(); $k++; if ([string]$m.State -match 'Error|Warning') { Note ('  compile ' + $m.State + ': ' + $m.Path + ' ' + $m.Description) }; foreach ($c in $m.Messages) { $stack.Push($c) } }
      Log ('Compile: ' + $state + ', errors ' + $ne + ', warnings ' + $nw)
    }
  } catch { Warn ('compile: ' + (Why $_)) }
  $txt = 'Screen "' + $name + '" built on ' + $devName + ': ' + $work.count + ' objects, ' + $work.tagCount + ' tags on ' + $conn + ', ' + $ng + ' pictures. '
  $txt += $(if ($state) { 'Compile: ' + $state + ', errors ' + $ne + ', warnings ' + $nw + '.' } else { 'It could not be compiled from here: compile the panel in TIA Portal and check the messages.' })
  if ($nolink) { $txt += ' ' + $nolink + ' pictures are missing.' }
  if ($ren.Count) { $txt += ' ' + $ren.Count + ' tags got _PB at the end of their name, because the panel already uses that name for something else.' }
  if ($bak) { $txt += ' The old version is in ' + $bak + '.' }
  Done ($ne -eq 0) ($txt + ' Not saved: check it, then save the project in TIA Portal.')
}
