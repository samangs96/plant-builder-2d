# Plant Builder 2D - helper for S7-PLCSIM Advanced.
# Loads the PLCSIM Advanced API that comes with PLCSIM Advanced and talks JSON lines on stdin/stdout.
# Plant Builder starts this script itself; it only reads and writes the tags it is asked for.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
try { [Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

function Send($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }
function ErrText($e) {
  $x = $e.Exception
  while ($x.InnerException) { $x = $x.InnerException }
  $code = ''
  try { if ($x.RuntimeErrorCode) { $code = ' (' + $x.RuntimeErrorCode + ')' } } catch { }
  return ($x.Message + $code)
}

# ---------- find and load the API ----------
$roots = @()
foreach ($v in @(${env:CommonProgramFiles(x86)}, ${env:CommonProgramFiles}, ${env:CommonProgramW6432})) {
  if ($v) { $p = Join-Path $v 'Siemens\PLCSIMADV\API'; if ((Test-Path $p) -and ($roots -notcontains $p)) { $roots += $p } }
}
if ($env:PB_PLCSIM_API) { $roots = @($env:PB_PLCSIM_API) + $roots }
$dlls = @()
foreach ($r in $roots) {
  $dlls += Get-ChildItem -Path $r -Recurse -Filter '*.dll' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match 'Simulation\.Runtime\.Api|PlcSim.*Api' }
}
function VerKey($f) {
  $ms = [regex]::Matches($f.DirectoryName, '(\d+)\.(\d+)')
  $k = 0; if ($ms.Count -gt 0) { $m = $ms[$ms.Count - 1]; $k = [int]$m.Groups[1].Value * 1000 + [int]$m.Groups[2].Value }
  if ($f.Name -match 'x64') { $k = $k * 10 + 5 } else { $k = $k * 10 }
  return $k
}
$dlls = $dlls | Sort-Object -Property @{ Expression = { VerKey $_ } } -Descending

$SRM = $null; $IT = $null; $TLD = $null; $used = ''; $loadErr = ''
foreach ($f in $dlls) {
  try {
    $asm = [Reflection.Assembly]::LoadFrom($f.FullName)
    $types = $asm.GetExportedTypes()
    $s = $types | Where-Object { $_.Name -eq 'SimulationRuntimeManager' } | Select-Object -First 1
    $i = $types | Where-Object { $_.Name -eq 'IInstance' -and $_.IsInterface } | Select-Object -First 1
    if ($s -and $i) { $SRM = $s; $IT = $i; $TLD = $types | Where-Object { $_.Name -eq 'ETagListDetails' } | Select-Object -First 1; $used = $f.FullName; break }
  } catch { $loadErr = ErrText $_ }
}
if (-not $SRM) {
  $why = 'PLCSIM Advanced API not found. Is S7-PLCSIM Advanced installed?'
  if ($dlls.Count -gt 0) { $why = 'PLCSIM Advanced API could not be loaded: ' + $loadErr }
  Send @{ hello = $true; ok = $false; error = $why; searched = ($roots -join '; '); ps = $PSVersionTable.PSVersion.ToString() }
  exit 2
}

# ---------- reflection helpers (works whatever the API version) ----------
$MC = @{}
function M([string]$name, [type[]]$sig) {
  $k = $name + '/' + (($sig | ForEach-Object { $_.Name }) -join ',')
  if (-not $MC.ContainsKey($k)) {
    $m = $IT.GetMethod($name, $sig)
    if (-not $m) { foreach ($b in $IT.GetInterfaces()) { $m = $b.GetMethod($name, $sig); if ($m) { break } } }
    $MC[$k] = $m
  }
  return $MC[$k]
}
function Prop($obj, [string]$name) {
  $p = $IT.GetProperty($name)
  if (-not $p) { foreach ($b in $IT.GetInterfaces()) { $p = $b.GetProperty($name); if ($p) { break } } }
  if (-not $p) { return $null }
  return $p.GetValue($obj, $null)
}
function CallDefaults($obj, [string]$name, $firstValue) {
  $ms = @($IT.GetMethods()) + @($IT.GetInterfaces() | ForEach-Object { $_.GetMethods() })
  $ms = $ms | Where-Object { $_.Name -eq $name } | Sort-Object { $_.GetParameters().Count } -Descending
  foreach ($m in $ms) {
    $ps = $m.GetParameters(); $a = New-Object object[] $ps.Count; $ok = $true
    for ($j = 0; $j -lt $ps.Count; $j++) {
      $pt = $ps[$j].ParameterType
      if ($j -eq 0 -and $firstValue -ne $null -and $pt -eq $firstValue.GetType()) { $a[$j] = $firstValue }
      elseif ($ps[$j].IsOptional) {
        $dv = $ps[$j].DefaultValue
        if ($dv -is [DBNull] -or $dv -is [System.Reflection.Missing]) { $dv = $null }
        if ($pt.IsEnum -and $dv -ne $null) { $dv = [Enum]::ToObject($pt, $dv) }
        $a[$j] = $dv
      } else { $ok = $false; break }
    }
    if ($ok) { return $m.Invoke($obj, $a) }
  }
  $m0 = $ms | Where-Object { $_.GetParameters().Count -eq 0 } | Select-Object -First 1
  if ($m0) { return $m0.Invoke($obj, @()) }
  throw "No usable overload of $name"
}

# ---------- process image (match by address): IInstance.InputArea / OutputArea ----------
function AreaOf([string]$name) {
  $p = $IT.GetProperty($name)
  if (-not $p) { foreach ($b in $IT.GetInterfaces()) { $p = $b.GetProperty($name); if ($p) { break } } }
  if (-not $p) { throw "PLCSIM Advanced API has no $name" }
  return @{ o = $p.GetValue($script:inst, $null); t = $p.PropertyType }
}
function ACall($area, [string]$m, [object[]]$a) {
  $ms = @($area.t.GetMethods()) + @($area.t.GetInterfaces() | ForEach-Object { $_.GetMethods() })
  $mi = $ms | Where-Object { $_.Name -eq $m -and $_.GetParameters().Count -eq $a.Count } | Select-Object -First 1
  if (-not $mi) { throw "PLCSIM Advanced API: no $m with $($a.Count) arguments" }
  $ps = $mi.GetParameters(); $c = New-Object object[] $a.Count
  for ($i = 0; $i -lt $a.Count; $i++) {
    $pt = $ps[$i].ParameterType
    if ($pt -eq [byte[]]) { $c[$i] = [byte[]]$a[$i] } else { $c[$i] = [Convert]::ChangeType($a[$i], $pt) }
  }
  return $mi.Invoke($area.o, $c)
}
# S7 process image: big-endian. Int / Word = 2 bytes, DInt / DWord / Real = 4 bytes.
function Lim($v, [double]$lo, [double]$hi) { $x = [double]$v; if ([double]::IsNaN($x)) { $x = 0 }; return [Math]::Round([Math]::Max($lo, [Math]::Min($hi, $x))) }
function EncBE([string]$t, $v) {
  switch ($t) {
    'Real' { $b = [BitConverter]::GetBytes([single][double]$v) }
    'DInt' { $b = [BitConverter]::GetBytes([int32](Lim $v -2147483648 2147483647)) }
    'DWord' { $b = [BitConverter]::GetBytes([uint32](Lim $v 0 4294967295)) }
    'Word' { $b = [BitConverter]::GetBytes([uint16](Lim $v 0 65535)) }
    default { $b = [BitConverter]::GetBytes([int16](Lim $v -32768 32767)) }
  }
  if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($b) }
  return ,$b
}
function DecBE([string]$t, [byte[]]$b) {
  $c = [byte[]]$b.Clone(); if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($c) }
  switch ($t) {
    'Real' { return [double][BitConverter]::ToSingle($c, 0) }
    'DInt' { return [BitConverter]::ToInt32($c, 0) }
    'DWord' { return [int64][BitConverter]::ToUInt32($c, 0) }
    'Word' { return [int][BitConverter]::ToUInt16($c, 0) }
  }
  return [int][BitConverter]::ToInt16($c, 0)
}
function AWrite($s, $v) {
  if ($s.n) {
    $b = EncBE $s.t $v
    try { [void](ACall $script:wa 'WriteBytes' @([uint32]$s.byte, $b)) } catch { [void](ACall $script:wa 'WriteBytes' @([uint32]$s.byte, [uint32]$s.n, $b)) }
  } else { [void](ACall $script:wa 'WriteBit' @([uint32]$s.byte, [byte]$s.bit, [bool]$v)) }
}
function ARead($s) {
  if ($s.n) { return DecBE $s.t ([byte[]](ACall $script:ra 'ReadBytes' @([uint32]$s.byte, [uint32]$s.n))) }
  return [bool](ACall $script:ra 'ReadBit' @([uint32]$s.byte, [byte]$s.bit))
}

$inst = $null; $reads = @(); $types = @{}; $names = @{}; $mode = 'name'; $adr = @{}; $ia = $null; $oa = $null; $wa = $null; $ra = $null; $mirror = $false
$mRB = M 'ReadBool' @([string]); $mWB = M 'WriteBool' @([string], [bool])
$mRI = M 'ReadInt16' @([string]); $mWI = M 'WriteInt16' @([string], [int16])
$mR = @{ DInt = (M 'ReadInt32' @([string])); Word = (M 'ReadUInt16' @([string])); DWord = (M 'ReadUInt32' @([string])); Real = (M 'ReadFloat' @([string])) }
$mW = @{ DInt = (M 'WriteInt32' @([string], [int32])); Word = (M 'WriteUInt16' @([string], [uint16])); DWord = (M 'WriteUInt32' @([string], [uint32])); Real = (M 'WriteFloat' @([string], [single])) }

function State() { try { return [string](Prop $script:inst 'OperatingState') } catch { return '' } }
function UpdateTags() {
  $d = $null
  if ($TLD) { try { $d = [Enum]::Parse($TLD, 'IOMCTDB') } catch { $d = $null } }
  [void](CallDefaults $script:inst 'UpdateTagList' $d)
}
function Instances() {
  $list = @()
  $info = $SRM.GetProperty('RegisteredInstanceInfo').GetValue($null, $null)
  foreach ($x in $info) { $list += [string]$x.Name }
  return ,$list
}
function ReadTag([string]$n) {
  $t = [string]$types[$n]
  if ($t -eq 'Bool') { return [bool]$mRB.Invoke($inst, [object[]]@($n)) }
  if ($mR[$t]) { $r = $mR[$t].Invoke($inst, [object[]]@($n)); if ($t -eq 'Real') { return [double]$r }; return [int64]$r }
  return [int]$mRI.Invoke($inst, [object[]]@($n))
}
function WriteTag([string]$n, $v) {
  $t = [string]$types[$n]
  if ($t -eq 'Bool') { [void]$mWB.Invoke($inst, [object[]]@($n, [bool]$v)); return }
  if ($t -eq 'Real' -and $mW.Real) { [void]$mW.Real.Invoke($inst, [object[]]@($n, [single][double]$v)); return }
  if ($t -eq 'DInt' -and $mW.DInt) { [void]$mW.DInt.Invoke($inst, [object[]]@($n, [int32](Lim $v -2147483648 2147483647))); return }
  if ($t -eq 'DWord' -and $mW.DWord) { [void]$mW.DWord.Invoke($inst, [object[]]@($n, [uint32](Lim $v 0 4294967295))); return }
  if ($t -eq 'Word' -and $mW.Word) { [void]$mW.Word.Invoke($inst, [object[]]@($n, [uint16](Lim $v 0 65535))); return }
  [void]$mWI.Invoke($inst, [object[]]@($n, [int16](Lim $v -32768 32767)))
}

Send @{ hello = $true; ok = $true; dll = $used; ps = $PSVersionTable.PSVersion.ToString(); clr = [Environment]::Version.ToString() }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $q = $line | ConvertFrom-Json
    $id = $q.id
    switch ($q.cmd) {
      'list' { Send @{ id = $id; ok = $true; instances = (Instances) } }
      'open' {
        $name = [string]$q.instance
        if (-not $name) { $all = Instances; if ($all.Count -gt 0) { $name = $all[0] } }
        if (-not $name) { throw 'No PLCSIM Advanced instance is running. Start one in the PLCSIM Advanced control panel.' }
        $script:inst = $SRM.GetMethod('CreateInterface', [type[]]@([string])).Invoke($null, [object[]]@($name))
        $st = State
        if ($st -eq 'Off') { throw "Instance $name is powered off. Start it in the PLCSIM Advanced control panel and load the PLC program." }
        $script:mode = if ([string]$q.match -eq 'address') { 'address' } else { 'name' }
        if ($mode -eq 'address') {
          # straight into the process image: no tag list, so new downloads never break the link
          $script:ia = AreaOf 'InputArea'; $script:oa = AreaOf 'OutputArea'
          # normal: write the inputs, read the outputs. Self-test (mirror): play the PLC, write the outputs, read the inputs.
          $script:mirror = [bool]$q.mirror
          if ($mirror) { $script:wa = $oa; $script:ra = $ia } else { $script:wa = $ia; $script:ra = $oa }
          $script:types = @{}; $script:reads = @(); $script:names = @{}; $script:adr = @{}; $missing = @()
          foreach ($s in $q.signals) {
            $tg = [string]$s.tag; $a = ([string]$s.a).ToUpper().Trim(); $area = if ($s.d -eq 'Q') { 'Q' } else { 'I' }
            $four = @('DInt', 'DWord', 'Real') -contains [string]$s.t
            if ($s.t -eq 'Bool' -and $a -match ('^%' + $area + '(\d+)\.([0-7])$')) { $script:adr[$tg] = @{ byte = [int]$matches[1]; bit = [int]$matches[2]; n = 0; t = 'Bool' } }
            elseif ($s.t -ne 'Bool' -and -not $four -and $a -match ('^%' + $area + 'W(\d+)$')) { $script:adr[$tg] = @{ byte = [int]$matches[1]; bit = 0; n = 2; t = [string]$s.t } }
            elseif ($four -and $a -match ('^%' + $area + 'D(\d+)$')) { $script:adr[$tg] = @{ byte = [int]$matches[1]; bit = 0; n = 4; t = [string]$s.t } }
            else { $missing += ($tg + ' (' + $a + ')'); continue }
            $script:names[$tg] = $tg; $script:types[$tg] = [string]$s.t
            if (($s.d -eq 'Q') -ne $mirror) { $script:reads += $tg }
          }
          Send @{ id = $id; ok = $true; instance = $name; state = $st; missing = $missing; tags = 0; mode = 'address' }
          break
        }
        try { UpdateTags } catch { }
        $have = @{}
        try { foreach ($t in (Prop $inst 'TagInfos')) { $have[([string]$t.Name).ToLower()] = [string]$t.Name } } catch { }
        $script:types = @{}; $script:reads = @(); $script:names = @{}; $missing = @()
        foreach ($s in $q.signals) {
          $n = [string]$q.prefix + [string]$s.tag
          $key = $n.ToLower()
          if ($have.Count -gt 0 -and -not $have.ContainsKey($key)) { $missing += [string]$s.tag; continue }
          $actual = if ($have.ContainsKey($key)) { $have[$key] } else { $n }
          $script:types[$actual] = [string]$s.t
          $script:names[[string]$s.tag] = $actual
          if (($s.d -eq 'Q') -ne [bool]$q.mirror) { $script:reads += [string]$s.tag }
        }
        Send @{ id = $id; ok = $true; instance = $name; state = $st; missing = $missing; tags = $have.Count }
      }
      'x' {
        if (-not $inst) { throw 'not connected' }
        $stNow = State
        if ($stNow -eq 'Off') { throw 'PLCSIM Advanced instance is powered off' }
        # After a new download from TIA the instance's tag list is out of date (NotUpToDate, -47):
        # refresh it and do the exchange again, so the link keeps working without reconnecting.
        for ($try = 0; $try -lt 2; $try++) {
          $werr = ''
          if ($q.w) {
            foreach ($p in $q.w.PSObject.Properties) {
              $n = $names[$p.Name]; if (-not $n) { continue }
              try { if ($mode -eq 'address') { AWrite $adr[$n] $p.Value } else { WriteTag $n $p.Value } } catch { if (-not $werr) { $werr = $p.Name + ': ' + (ErrText $_) } }
            }
          }
          $v = @{}; $rerr = ''
          foreach ($t in $reads) {
            try { if ($mode -eq 'address') { $v[$t] = ARead $adr[$t] } else { $v[$t] = ReadTag $names[$t] } } catch { if (-not $rerr) { $rerr = $t + ': ' + (ErrText $_) } }
          }
          if ($try -eq 0 -and $mode -ne 'address' -and (($werr + $rerr) -match 'NotUpToDate|-47|DoesNotExist|not exist')) { try { UpdateTags } catch { } } else { break }
        }
        $r = @{ id = $id; ok = $true; values = $v; state = (State) }
        if ($werr -and $rerr) { $r.warn = 'write: ' + $werr + '; read: ' + $rerr }
        elseif ($werr) { $r.warn = 'write: ' + $werr }
        elseif ($rerr) { $r.warn = 'read: ' + $rerr }
        Send $r
      }
      'run' { if (-not $inst) { throw 'not connected' }; if ((State) -eq 'Off') { [void](CallDefaults $inst 'PowerOn' $null) }; [void](CallDefaults $inst 'Run' $null); Send @{ id = $id; ok = $true; state = (State) } }
      'stop' { if (-not $inst) { throw 'not connected' }; [void](CallDefaults $inst 'Stop' $null); Send @{ id = $id; ok = $true; state = (State) } }
      'retag' { if (-not $inst) { throw 'not connected' }; UpdateTags; Send @{ id = $id; ok = $true } }
      'close' { $script:inst = $null; Send @{ id = $id; ok = $true } }
      'quit' { Send @{ id = $id; ok = $true }; exit 0 }
      default { throw ('unknown command ' + $q.cmd) }
    }
  } catch {
    Send @{ id = $id; ok = $false; error = (ErrText $_) }
  }
}
