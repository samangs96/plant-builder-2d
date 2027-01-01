# Offline check of winapp/drivers/tia_classic.ps1 against a small imitation of TIA Portal Openness.
# pwsh -NoProfile -File test/tia_classic_mock.ps1 <folder made by test/tia_classic_check.js>
param([string]$Dir)
$ErrorActionPreference = 'Stop'; $utf8 = New-Object System.Text.UTF8Encoding $false
Add-Type -ReferencedAssemblies System.Xml.ReaderWriter, System.Collections, System.Linq, System.Xml.XPath, netstandard, System.Runtime -TypeDefinition @'
using System; using System.Collections; using System.Collections.Generic; using System.IO; using System.Linq; using System.Xml;
namespace Siemens.Engineering {
  public enum ExportOptions { None, WithDefaults } public enum ImportOptions { None, Override }
}
namespace Siemens.Engineering.Hmi.Globalization { public class GraphicsProvider { public Siemens.Engineering.Hmi.Pics Graphics = new Siemens.Engineering.Hmi.Pics(); } }
namespace Siemens.Engineering.Compiler { public class Res { public string State = "Success"; public int ErrorCount, WarningCount; public object[] Messages = new object[0]; } public class ICompilable { public Res Compile() { return new Res(); } } }
namespace Siemens.Engineering.Hmi {
  public class Named { public string Name; }
  public class Pics { public List<string> Names = new List<string>(); public string Refuse = ""; public void Import(FileInfo f, Siemens.Engineering.ImportOptions o) { var d = new XmlDocument(); d.Load(f.FullName); var n = d.SelectSingleNode("//Name").InnerText; if (n == Refuse) throw new Exception("refused " + n); if (!Names.Contains(n)) Names.Add(n); } }
  public class Obj { public string Name; public string Xml; public void Export(FileInfo f, Siemens.Engineering.ExportOptions o) { if (f.Exists) throw new Exception("file exists"); if (Xml == "BROKEN") throw new Exception("cannot export"); File.WriteAllText(f.FullName, Xml); } }
  public class Comp : IEnumerable { public List<Obj> L = new List<Obj>(); public Func<XmlDocument, string> Check; public IEnumerator GetEnumerator() { return L.GetEnumerator(); }
    public void Import(FileInfo f, Siemens.Engineering.ImportOptions o) { var d = new XmlDocument(); d.Load(f.FullName); var e = Check == null ? null : Check(d); if (!string.IsNullOrEmpty(e)) throw new Exception(e); var n = d.SelectSingleNode("/Document/*[@ID]/AttributeList/Name").InnerText; L.RemoveAll(x => x.Name == n); L.Add(new Obj { Name = n, Xml = d.OuterXml }); } }
  public class ScreenFolder { public string Name; public Comp Screens = new Comp(); public List<ScreenFolder> Folders = new List<ScreenFolder>(); }
  public class TagFolder { public string Name; public Comp TagTables = new Comp(); public List<TagFolder> Folders = new List<TagFolder>(); }
  public class HmiTarget { public string Name = "HMI_RT_1"; public ScreenFolder ScreenFolder = new ScreenFolder(); public TagFolder TagFolder = new TagFolder(); public List<Named> Connections = new List<Named>(); }
}
'@
$global:lines = @()
function Note($s) { $global:lines += $s } function Log($s) { $global:lines += $s } function Warn($s) { $global:lines += '! ' + $s }
function Done([bool]$ok, [string]$msg, $data) { throw (New-Object System.OperationCanceledException (@{ ok = $ok; msg = $msg; data = $data } | ConvertTo-Json -Depth 6 -Compress)) }
function T([string]$n) { foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) { $x = $a.GetType($n, $false); if ($x) { return $x } } }
$global:gp = New-Object Siemens.Engineering.Hmi.Globalization.GraphicsProvider
function GetSvc($o, $t) { if ($t.Name -eq 'GraphicsProvider') { return $global:gp }; return New-Object Siemens.Engineering.Compiler.ICompilable }
function AllDevices($p) { return $p.Devices }
function Softwares($d) { $r = @(); foreach ($s in $d.sws) { $r += ,@('item', $s) }; return $r }
. (Join-Path $PSScriptRoot '../winapp/drivers/tia_classic.ps1')
function Run([scriptblock]$b) { $global:lines = @(); try { & $b } catch { $e = $_.Exception; while ($e -and $e -isnot [System.OperationCanceledException]) { $e = $e.InnerException }; if ($e) { return ($e.Message | ConvertFrom-Json) }; throw } }
$global:bad = 0; function Ok($c, $m) { if (-not $c) { $global:bad++; Write-Output ('FAIL ' + $m); $global:lines | ForEach-Object { Write-Output ('   ' + $_) } } }

function Screen($n, $num, $w, $h) { return New-Object Siemens.Engineering.Hmi.Obj -Property @{ Name = $n; Xml = "<Document><Hmi.Screen.Screen ID=`"0`"><AttributeList><Height>$h</Height><Name>$n</Name><Number>$num</Number><Width>$w</Width></AttributeList><ObjectList><Hmi.Screen.Button ID=`"1`"><AttributeList><Height>30</Height><Width>120</Width></AttributeList></Hmi.Screen.Button></ObjectList></Hmi.Screen.Screen></Document>" } }
function Table($n, $con, $tags) { $x = ''; $i = 1; foreach ($t in $tags) { $x += "<Hmi.Tag.Tag ID=`"$i`" CompositionName=`"Tags`"><AttributeList><Name>$t</Name></AttributeList><LinkList><Connection TargetID=`"@OpenLink`"><Name>$con</Name></Connection></LinkList></Hmi.Tag.Tag>"; $i++ }; return New-Object Siemens.Engineering.Hmi.Obj -Property @{ Name = $n; Xml = "<Document><Hmi.Tag.TagTable ID=`"0`"><AttributeList><Name>$n</Name></AttributeList><ObjectList>$x</ObjectList></Hmi.Tag.TagTable></Document>" } }
function Panel($ids) { $h = New-Object Siemens.Engineering.Hmi.HmiTarget
  # what TIA Portal refuses: a tag name or a screen number twice in the panel, IDs twice
  $ids2 = { param($d) $i = @($d.SelectNodes('//@ID') | ForEach-Object { $_.Value }); if (($i | Select-Object -Unique).Count -ne $i.Count) { return 'ID twice' }; return $null }
  $h.TagFolder.TagTables.Check = { param($d) $r = & $ids2 $d; if ($r) { return $r }; if ($d.OuterXml -match '@@') { return 'placeholder' }; $seen = @{}; foreach ($t in (ClassicItems $h.TagFolder 'TagTables')) { if ($t.name -eq 'PlantBuilder') { continue }; foreach ($n in ([xml]$t.obj.Xml).SelectNodes('//Hmi.Tag.Tag/AttributeList/Name')) { $seen[$n.InnerText] = 1 } }; foreach ($n in $d.SelectNodes('//Hmi.Tag.Tag/AttributeList/Name')) { if ($seen[$n.InnerText]) { return 'name twice: ' + $n.InnerText }; $seen[$n.InnerText] = 1 }; return $null }.GetNewClosure()
  $h.ScreenFolder.Screens.Check = { param($d) $r = & $ids2 $d; if ($r) { return $r }; $me = $d.SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList/Name').InnerText; $no = $d.SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList/Number').InnerText
    foreach ($s in (ClassicItems $h.ScreenFolder 'Screens')) { if ($s.name -ne $me -and ([xml]$s.obj.Xml).SelectSingleNode('/Document/Hmi.Screen.Screen/AttributeList/Number').InnerText -eq $no) { return 'number twice ' + $no } }
    $tags = @{}; foreach ($t in (ClassicItems $h.TagFolder 'TagTables')) { foreach ($n in ([xml]$t.obj.Xml).SelectNodes('//Hmi.Tag.Tag/AttributeList/Name')) { $tags[$n.InnerText] = 1 } }
    foreach ($n in $d.SelectNodes('//Tag[@TargetID]/Name | //Value[@TargetID]/Name')) { if (-not $tags[$n.InnerText]) { return 'no tag ' + $n.InnerText } }
    foreach ($n in $d.SelectNodes('//Picture/Name')) { if (-not $global:gp.Graphics.Names.Contains($n.InnerText)) { return 'no picture ' + $n.InnerText } }; return $null }.GetNewClosure()
  return @{ h = $h; ids = $ids } }
function Dev($name, $p) { return [pscustomobject]@{ Name = $name; TypeIdentifier = $p.ids; DeviceItems = @(); sws = @($p.h) } }
function Proj($devs, $act, $edit) { return [pscustomobject]@{ Name = 'P'; Devices = $devs; LanguageSettings = [pscustomobject]@{ ActiveLanguages = @($act | ForEach-Object { [pscustomobject]@{ Culture = [pscustomobject]@{ Name = $_ } } }); EditingLanguage = [pscustomobject]@{ Culture = [pscustomobject]@{ Name = $edit } } } } }
function Job($plant, $more) { $j = Get-Content -Raw (Join-Path $Dir "$plant/job.json") | ConvertFrom-Json; $j.dir = (Join-Path $Dir $plant); foreach ($k in $more.Keys) { $j | Add-Member -Force $k $more[$k] }; return $j }
function Tags($h) { $x = ((ClassicItems $h.TagFolder 'TagTables') | Where-Object { $_.name -eq 'PlantBuilder' }).obj.Xml; return @(([xml]$x).SelectNodes('//Hmi.Tag.Tag/AttributeList/Name') | ForEach-Object { $_.InnerText }) }

# sizes: nested objects do not count; an empty panel by its order number; an unknown panel gives 0
$a = Panel 'OrderNumber:6AV2 124-0MC01-0AX0/17.0.0.0'; $a.h.ScreenFolder.Screens.L.Add((Screen 'Screen_1' 1 1280 800)); $a.h.TagFolder.TagTables.L.Add((Table 'Default tag table' 'HMI_Connection_2' @('Drag1')))
$b = Panel 'OrderNumber:6AV2 123-2GB03-0AX0/17.0.0.0'; $c = Panel 'PC'
$pr = Proj @((Dev 'HMI_2' $a), (Dev 'KTP' $b), (Dev 'PC1' $c)) @('en-US', 'de-DE') 'de-DE'
$r = Run { ClassicSizeJob $pr ([pscustomobject]@{ name = 'PB_x' }) }
Ok ($r.ok -and $r.data.panels.Count -eq 3) 'three panels'
Ok ($r.data.panels[0].w -eq 1280 -and $r.data.panels[0].h -eq 800 -and -not $r.data.panels[0].exists) 'size from a screen, not from a button in it'
Ok ($r.data.panels[1].w -eq 800 -and $r.data.panels[1].h -eq 480 -and $r.data.panels[2].w -eq 0) 'size from the order number; not known = 0'
Ok ($r.data.panels[0].conns -is [array] -or $r.data.panels[0].conns -eq 'HMI_Connection_2') 'connection from the dragged tag'
Ok (-not (Run { ClassicSizeJob (Proj @() @() '') ([pscustomobject]@{ name = 'x' }) }).ok) 'no panel: says so'

foreach ($q in @('0QC02', 1280), @('0UC02', 1366), @('0XC02', 1920), @('0DC01', 480)) { Ok ((ClassicSize @{ ids = 'OrderNumber:6AV2 124-' + $q[0] + '-0AX1' } @())[0] -eq $q[1]) ('size of ' + $q[0]) }

# first plant, then a second one on the same panel: the first one keeps its tags
$r = Run { ClassicBuildJob $pr (Job 'one' @{ hmi = 'HMI_2' }) 'V21' }; Ok $r.ok ('first plant: ' + $r.msg); $t1 = Tags $a.h
$r = Run { ClassicBuildJob $pr (Job 'two' @{ hmi = 'HMI_2' }) 'V21' }; Ok $r.ok ('second plant: ' + $r.msg); $t2 = Tags $a.h
Ok (@($t1 | Where-Object { $t2 -notcontains $_ }).Count -eq 0 -and $t2.Count -gt $t1.Count) 'tags of the first plant are still there'
Ok ($b.h.ScreenFolder.Screens.L.Count -eq 0) 'the other panel is not touched'
# a third plant has a CV1_Run at another address: the first one keeps its own, a rebuild finds the same names again
function Adr($h, $n) { $x = ((ClassicItems $h.TagFolder 'TagTables') | Where-Object { $_.name -eq 'PlantBuilder' }).obj.Xml; return ([xml]$x).SelectSingleNode("//Hmi.Tag.Tag[AttributeList/Name='$n']/AttributeList/LogicalAddress").InnerText }
foreach ($k in 1, 2) {
  $r = Run { ClassicBuildJob $pr (Job 'three' @{ hmi = 'HMI_2' }) 'V21' }
  Ok ($r.ok -and (Adr $a.h 'CV1_Run') -eq '%I0.0' -and (Adr $a.h 'CV1_Run_PB') -eq '%I50.0' -and (Tags $a.h) -notcontains 'CV1_Run_PB2') ('same name, other address, build ' + $k + ': ' + $r.msg)
}
$r = Run { ClassicBuildJob $pr (Job 'one' @{ hmi = 'HMI_2'; conn = 'Gone' }) 'V21' }; Ok (-not $r.ok -and $r.msg -match 'not in HMI_2 any more') 'a connection that is gone: stops'
# again, moved into a folder: replaced in its place, same number, old version kept as a file
$f = New-Object Siemens.Engineering.Hmi.ScreenFolder; $f.Name = 'Lines'; $f.Screens.Check = $a.h.ScreenFolder.Screens.Check; $o = $a.h.ScreenFolder.Screens.L | Where-Object { $_.Name -match '^PB_' } | Select-Object -First 1; [void]$a.h.ScreenFolder.Screens.L.Remove($o); $f.Screens.L.Add($o); $a.h.ScreenFolder.Folders.Add($f)
$no = ([xml]$o.Xml).SelectSingleNode('//Number').InnerText; $bk = Join-Path $Dir 'backup'
$r = Run { ClassicBuildJob $pr (Job 'one' @{ hmi = 'HMI_2'; backup = $bk }) 'V21' }
Ok ($r.ok -and $f.Screens.L.Count -eq 1 -and ([xml]$f.Screens.L[0].Xml).SelectSingleNode('//Number').InnerText -eq $no) ('rebuilt in its folder with its number: ' + $r.msg)
Ok (@(Get-ChildItem $bk -Recurse -Filter *.xml).Count -eq 2) 'old screen and tags kept as files'
# the user has a tag with the same name (other case) in an own table in a folder; a German project; TIA V19; a refused picture
$d = Panel 'x'; $d.h.ScreenFolder.Screens.L.Add((Screen 'S' 1 800 480)); $tf = New-Object Siemens.Engineering.Hmi.TagFolder; $d.h.TagFolder.Folders.Add($tf); $u = $t1[0]; $tf.TagTables.L.Add((Table 'Mine' 'C&amp;1' @($u.ToUpper())))
$jb = Job 'one' @{ hmi = '' }; $global:gp = New-Object Siemens.Engineering.Hmi.Globalization.GraphicsProvider; $global:gp.Graphics.Refuse = $jb.graphics[0].name
$r = Run { ClassicBuildJob (Proj @((Dev 'D' $d)) @('de-DE') 'de-DE') $jb 'V19' }; $x = ($d.h.ScreenFolder.Screens.L | Where-Object { $_.Name -match '^PB_' }).Xml
Ok ($r.ok -and (Tags $d.h) -contains ($u + '_PB')) ('same tag name in an own table: ' + $r.msg)
Ok (@(([xml]($a.h.ScreenFolder.Screens.L | Where-Object { $_.Name -eq 'PB_two' }).Xml).SelectNodes('//MultilingualTextItem/AttributeList/Culture') | ForEach-Object { $_.InnerText } | Select-Object -Unique).Count -eq 2) 'two project languages: texts in both'
Ok ($x -match 'version="V19"' -and $x -notmatch 'en-US' -and $x -match 'de-DE') 'version and language of the project'
Ok ($r.msg -match 'pictures are missing') 'refused picture: no open link'
Ok ((Tags $d.h).Count -gt 0 -and $d.h.TagFolder.TagTables.L[0].Xml -match 'C&amp;1') 'connection name with &'
# a screen that cannot be read: nothing is changed
$e = Panel 'x'; $e.h.TagFolder.TagTables.L.Add((Table 'T' 'C' @('q'))); $bs = Screen 'S' 1 800 480; $bs.Xml = 'BROKEN'; $e.h.ScreenFolder.Screens.L.Add($bs)
$r = Run { ClassicBuildJob (Proj @((Dev 'E' $e)) @('en-US') 'en-US') (Job 'one' @{}) 'V21' }; Ok (-not $r.ok -and $e.h.TagFolder.TagTables.L.Count -eq 1) 'unreadable screen: stops before the first import'
# no connection
$g = Panel 'x'; $r = Run { ClassicBuildJob (Proj @((Dev 'G' $g)) @('en-US') 'en-US') (Job 'one' @{}) 'V21' }; Ok (-not $r.ok -and $r.msg -match 'no PLC connection') 'no connection: says so'
if ($global:bad) { Write-Output ($global:bad.ToString() + ' failed'); exit 1 }; Write-Output 'tia classic: all checks passed'
