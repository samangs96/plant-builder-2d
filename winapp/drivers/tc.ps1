# Plant Builder 2D - builds a screen (PLC visualization) in the TwinCAT XAE that is open, through the TwinCAT
# Automation Interface (COM, the same way Beckhoff's own scripts do it). Nothing goes online; the project is not saved.
# Job (JSON): { cmd: 'info' | 'build', name, w, h, fragment, count, texts[], types{}, images[{name,png}], pool, ipo,
#               gvlName, gvlFile, gvlDecl }
param([string]$Job, [string]$Out)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$utf8 = New-Object System.Text.UTF8Encoding($true)
$global:pbErrors = 0
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
function Note([string]$s) { if ($Out) { Add-Content -LiteralPath $Out -Value $s -Encoding UTF8 } }
function Log([string]$s) { Note $s; Say @{ log = $s } }
function Warn([string]$s) { $global:pbErrors++; Log ('PROBLEM ' + $s) }
function Done([bool]$ok, [string]$msg) { Note ('DONE ' + $ok + ' ' + $msg); Say @{ done = $true; ok = $ok; msg = $msg; error = $(if ($ok) { '' } else { $msg }) }; exit 0 }
function ErrText($e) { $x = $e.Exception; while ($x.InnerException) { $x = $x.InnerException }; return [string]$x.Message }
if ($Out) { Set-Content -LiteralPath $Out -Value ('job ' + (Get-Date -Format s) + ' PowerShell ' + $PSVersionTable.PSVersion + ' ' + [Threading.Thread]::CurrentThread.ApartmentState) -Encoding UTF8 }
$work = Get-Content -Raw -LiteralPath $Job -Encoding UTF8 | ConvertFrom-Json

# XAE answers "busy" while it works: try again for a while
function Com([scriptblock]$__sb) {
  for ($__try = 0; ; $__try++) {
    try { return (& $__sb) } catch {
      $__msg = ErrText $_
      if ($__try -lt 40 -and $__msg -match '0x8001010A|0x80010001|RPC_E_SERVERCALL_RETRYLATER|RPC_E_CALL_REJECTED|busy|ausgelastet') { Start-Sleep -Milliseconds 500; continue }
      throw
    }
  }
}

# ---------- the running XAE ----------
$dte = $null
foreach ($id in @('TcXaeShell.DTE.17.0', 'TcXaeShell.DTE.16.0', 'TcXaeShell.DTE.15.0', 'VisualStudio.DTE.17.0', 'VisualStudio.DTE.16.0', 'VisualStudio.DTE.15.0', 'VisualStudio.DTE.14.0', 'VisualStudio.DTE.12.0')) {
  try { $dte = [Runtime.InteropServices.Marshal]::GetActiveObject($id); Log ('XAE: ' + $id); break } catch { }
}
if (-not $dte) { Done $false 'TwinCAT XAE is not open. Open your TwinCAT project in TwinCAT XAE (TcXaeShell) first.' }
$sol = ''; try { $sol = [string](Com { $dte.Solution.FullName }) } catch { }
if (-not $sol) { Done $false 'No solution is open in TwinCAT XAE. Open your TwinCAT project first.' }
Log ('Solution: ' + $sol)

$sys = $null
$n = Com { $dte.Solution.Projects.Count }
for ($i = 1; $i -le $n -and -not $sys; $i++) {
  $p = Com { $dte.Solution.Projects.Item($i) }
  try { $o = $p.Object; [void]$o.LookupTreeItem('TIPC'); $sys = $o; Log ('TwinCAT project: ' + $p.Name) } catch { }
}
if (-not $sys) { Done $false 'No TwinCAT project in the open solution.' }
$tipc = $sys.LookupTreeItem('TIPC')   # a tree item is enumerable: never pass it through the pipeline
$plcs = @(); $cnt = [int]$tipc.ChildCount; for ($k = 1; $k -le $cnt; $k++) { $plcs += [string]$tipc.Child($k).Name }
if (-not $plcs.Count) { Done $false 'The TwinCAT project has no PLC project. Add one (PLC > Add New Item > Standard PLC Project).' }
$plcName = if ($work.plc -and ($plcs -contains $work.plc)) { $work.plc } else { $plcs[0] }
$projPath = 'TIPC^' + $plcName + '^' + $plcName + ' Project'
$proj = $null; try { $proj = $sys.LookupTreeItem($projPath) } catch { }
if (-not $proj) { Done $false ('PLC project node not found: ' + $projPath) }
Log ('PLC: ' + $plcName + ' (PLC projects: ' + ($plcs -join ', ') + ')')

function Children($item) { $l = New-Object System.Collections.ArrayList; $cnt = [int]$item.ChildCount; for ($k = 1; $k -le $cnt; $k++) { $c = $item.Child($k); [void]$l.Add([pscustomobject]@{ Name = [string]$c.Name; Type = [int]$c.ItemType; Item = $c }) }; return ,$l }
function FilePath($item) {
  try { $x = [xml]($item.ProduceXml($false)); foreach ($p in $x.SelectNodes('//VSProperty')) { if ($p.Name -eq 'FullPath') { return [string]$p.Value } } } catch { }
  return ''
}
$projFile = ''
foreach ($c in (Children $proj)) { if ($c.Name -match '\.plcproj$') { } }
$plcproj = ''
try { $x = [xml]($proj.ProduceXml($false)); foreach ($p in $x.SelectNodes('//VSProperty')) { if ($p.Name -eq 'FullPath' -or $p.Name -eq 'ProjectFile') { $plcproj = [string]$p.Value } } } catch { }
if (-not $plcproj) {
  $root = Split-Path -Parent $sol
  $f = Get-ChildItem -LiteralPath $root -Recurse -Filter ($plcName + '.plcproj') -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($f) { $plcproj = $f.FullName }
}
$projDir = if ($plcproj) { if (Test-Path -LiteralPath $plcproj -PathType Container) { $plcproj } else { Split-Path -Parent $plcproj } } else { '' }
Log ('PLC project folder: ' + $projDir)

if ($work.cmd -eq 'info') {
  foreach ($c in (Children $proj)) { Log ('  ' + $c.Name + ' (type ' + $c.Type + ')') }
  Done $true ('Connected to TwinCAT XAE: ' + (Split-Path -Leaf $sol) + ', PLC ' + $plcName + '.')
}
if ($work.cmd -ne 'build') { Done $false ('Unknown job ' + $work.cmd) }
if (-not $projDir) { Done $false 'The folder of the PLC project was not found.' }

$tmp = Join-Path $env:TEMP 'PlantBuilder'; [void](New-Item -ItemType Directory -Force -Path $tmp)
$kids = Children $proj
$visFolder = $kids | Where-Object { $_.Name -eq 'VISUs' -and $_.Type -eq 601 } | Select-Object -First 1
# (assignments, not if-expressions: an if-expression would pipe the tree item and unroll it)
$parent = $proj; $parentPath = $projPath
if ($visFolder) { $parent = $visFolder.Item; $parentPath = $projPath + '^VISUs' }
$gvlParent = $proj
$gf = $kids | Where-Object { $_.Name -eq 'GVLs' -and $_.Type -eq 601 } | Select-Object -First 1
if ($gf) { $gvlParent = $gf.Item }
# only Plant Builder's own objects (PB_..., PlantHMI) are ever replaced
function Exists($item, [string]$name) { foreach ($c in (Children $item)) { if ($c.Name -eq $name) { return $c } }; return $null }
function FindDeep($item, [string]$name, [int]$depth) { foreach ($c in (Children $item)) { if ($c.Name -eq $name) { return [pscustomobject]@{ Hit = $c; Parent = $item } }; if ($depth -gt 0 -and $c.Type -eq 601) { $r = FindDeep $c.Item $name ($depth - 1); if ($r) { return $r } } }; return $null }
function Import($item, [string]$path, [string]$name, [string]$file) {
  if (Exists $item $name) { Com { $item.DeleteChild($name) } | Out-Null }
  try { Com { $item.CreateChild($name, 58, $null, $file) } | Out-Null } catch { Warn ($name + ': ' + (ErrText $_)) }
  $c = Exists $item $name
  if (-not $c) { Warn ($name + ' was not taken over by XAE') ; return $null }
  return $c
}

# ---------- GVL for the HMI buttons ----------
if ($work.gvlName) {
  $gd = FindDeep $proj $work.gvlName 3; $g = if ($gd) { $gd.Hit } else { $null }
  if ($g) {
    try { $g.Item.DeclarationText = [string]$work.gvlDecl; Log ('GVL ' + $work.gvlName + ' updated') } catch { Warn ('GVL ' + $work.gvlName + ': ' + (ErrText $_)) }
  } else {
    $f = Join-Path $tmp ($work.gvlName + '.TcGVL'); [IO.File]::WriteAllText($f, ([string]$work.gvlFile).TrimStart([char]0xFEFF), $utf8)
    if (Import $gvlParent '' $work.gvlName $f) { Log ('GVL ' + $work.gvlName + ' added') }
  }
  if (-not (FindDeep $proj 'PlantIO' 3)) { Log 'Note: no GVL PlantIO in the PLC project (Plant Builder: I/O tab > TwinCAT GVL adds it).' }
}

# ---------- pictures: PNG files in <PLC project>\Images and an image pool ----------
if ($work.images -and $work.images.Count) {
  $imgDir = Join-Path $projDir 'Images'; [void](New-Item -ItemType Directory -Force -Path $imgDir)
  foreach ($im in $work.images) { [IO.File]::WriteAllBytes((Join-Path $imgDir ($im.name + '.png')), [Convert]::FromBase64String($im.png)) }
  $f = Join-Path $tmp ($work.pool + '.TcIPO'); [IO.File]::WriteAllText($f, ([string]$work.ipo).TrimStart([char]0xFEFF), $utf8)
  if (Import $proj $projPath $work.pool $f) { Log ('Pictures: ' + $work.images.Count + ' in image pool ' + $work.pool) }
}

# ---------- the visualization ----------
$name = [string]$work.name
if (Exists $parent $name) { Com { $parent.DeleteChild($name) } | Out-Null }
$v = $null
try { $v = Com { $parent.CreateChild($name, 619, $null, $null) } } catch { Done $false ('XAE could not add a visualization: ' + (ErrText $_)) }
$vi = Exists $parent $name
if (-not $vi) { Done $false 'XAE did not add the visualization.' }
$file = FilePath $vi.Item
if (-not $file -or -not (Test-Path -LiteralPath $file)) {
  $f = Get-ChildItem -LiteralPath $projDir -Recurse -Filter ($name + '.TcVIS') -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($f) { $file = $f.FullName }
}
if (-not $file) { Done $false 'The file of the new visualization was not found.' }
Log ('Visualization file: ' + $file)
$s = [IO.File]::ReadAllText($file)
$m = [regex]::Match($s, '<Visu Name="[^"]*" Id="\{([0-9a-fA-F-]+)\}"'); if (-not $m.Success) { Done $false 'Unexpected .TcVIS format (no Visu Id).' }
$owner = $m.Groups[1].Value

# text-list ids: above every id the project uses already
$max = -1
foreach ($f in (Get-ChildItem -LiteralPath $projDir -Recurse -File -ErrorAction SilentlyContinue | Where-Object { ($_.Extension -eq '.TcVIS' -or $_.Extension -eq '.TcGTLO') -and $_.FullName -notmatch '\\_' -and $_.FullName -ne $file })) {
  $t = [IO.File]::ReadAllText($f.FullName)
  foreach ($x in [regex]::Matches($t, '<v n="Id">823443203L</v>\s*<v n="Value">"(\d+)"')) { $max = [Math]::Max($max, [long]$x.Groups[1].Value) }
  foreach ($x in [regex]::Matches($t, '<v n="TextID">"(\d+)"')) { $max = [Math]::Max($max, [long]$x.Groups[1].Value) }
}
$frag = ([string]$work.fragment).Replace('@@OWNER@@', $owner)
$frag = [regex]::Replace($frag, '@@TID:(\d+)@@', { param($mm) [string]($max + 1 + [long]$mm.Groups[1].Value) })

$listOpen = [regex]::Match($s, '<l n="VisualElementList"[^>]*/>')
if ($listOpen.Success) {
  $s = $s.Substring(0, $listOpen.Index) + '<l n="VisualElementList" t="VisualElemCollection" cet="GenericVisualElem">' + "`r`n" + $frag + "`r`n</l>" + $s.Substring($listOpen.Index + $listOpen.Length)
} else {
  $a = [regex]::Match($s, '<l n="VisualElementList"[^>]*>'); $b = $s.IndexOf('<v n="BackgroundBitmapId">')
  if (-not $a.Success -or $b -lt 0) { Done $false 'Unexpected .TcVIS format (no element list).' }
  $e = $s.LastIndexOf('</l>', $b)
  $s = $s.Substring(0, $a.Index + $a.Length) + "`r`n" + $frag + "`r`n" + $s.Substring($e)
}
$s = [regex]::Replace($s, '<v n="UniqueIdGenerator">"\d+"</v>', '<v n="UniqueIdGenerator">"' + ($work.count + 1) + '"</v>', 1)
$s = [regex]::Replace($s, '<v n="LastUsedIdForIdentifier">\d+</v>', '<v n="LastUsedIdForIdentifier">' + $work.count + '</v>', 1)
$s = [regex]::Replace($s, '<v n="SizeX">\d+</v>', '<v n="SizeX">' + $work.w + '</v>')
$s = [regex]::Replace($s, '<v n="SizeY">\d+</v>', '<v n="SizeY">' + $work.h + '</v>')
# every type the elements name must be in the type list
$tl = [regex]::Match($s, '<TypeList>([\s\S]*?)</TypeList>')
if ($tl.Success) {
  $add = ''
  foreach ($p in $work.types.PSObject.Properties) { if ($tl.Groups[1].Value -notmatch ('<Type n="' + [regex]::Escape($p.Name) + '">')) { $add += '        <Type n="' + $p.Name + '">' + $p.Value + "</Type>`r`n" } }
  if ($add) { $s = $s.Substring(0, $tl.Index + 10) + "`r`n" + $add + $s.Substring($tl.Index + 10) }
}
$nf = Join-Path $tmp ($name + '.TcVIS'); [IO.File]::WriteAllText($nf, $s.TrimStart([char]0xFEFF), $utf8)
Note ('generated ' + $nf)
Com { $parent.DeleteChild($name) } | Out-Null
$r = Import $parent $parentPath $name $nf
if (-not $r) { Done $false ('XAE did not take the generated screen. The file is kept for checking: ' + $nf) }
Done $true ('Screen "' + $name + '" built in ' + $plcName + ': ' + $work.count + ' elements, ' + $work.images.Count + ' pictures' + $(if ($global:pbErrors) { ', ' + $global:pbErrors + ' problems (see the log)' } else { '' }) + '. Not saved: build the PLC project (it checks the screen), then save in TwinCAT.')
