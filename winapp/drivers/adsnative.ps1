# Plant Builder 2D - TwinCAT ADS through Beckhoff's own TcAdsDll.dll, i.e. the TwinCAT router on this PC.
# Needed for the user-mode runtime of TwinCAT 3.1.4026: its router closes local TCP connections on port 48898,
# so plain ADS over TCP (ads-client) cannot reach a PLC on the same PC.
# Protocol: one JSON object per line on stdin, one JSON answer per line on stdout.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
function Send($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }
function ErrText($e) { $x = $e.Exception; while ($x.InnerException) { $x = $x.InnerException }; return [string]$x.Message }

# ---------- find TcAdsDll.dll with the same bitness as this PowerShell ----------
function MachineOf([string]$f) {
  try {
    $fs = [IO.File]::OpenRead($f); $br = New-Object IO.BinaryReader($fs)
    [void]$fs.Seek(0x3C, 'Begin'); $pe = $br.ReadInt32(); [void]$fs.Seek($pe + 4, 'Begin'); $m = $br.ReadUInt16(); $fs.Close(); return [int]$m
  } catch { return 0 }
}
$want = if ([Environment]::Is64BitProcess) { 0x8664 } else { 0x14c }
$cands = New-Object System.Collections.ArrayList
$px86 = ${env:ProgramFiles(x86)}
foreach ($p in @("$env:SystemRoot\System32\TcAdsDll.dll", 'C:\TwinCAT\Common64\TcAdsDll.dll', 'C:\TwinCAT\Common32\TcAdsDll.dll',
                 "$px86\Beckhoff\TwinCAT\Common64\TcAdsDll.dll", "$px86\Beckhoff\TwinCAT\Common32\TcAdsDll.dll",
                 "$env:ProgramFiles\Beckhoff\TwinCAT\Common64\TcAdsDll.dll")) {
  if ($p -and (Test-Path -LiteralPath $p)) { [void]$cands.Add($p) }
}
$dll = $null
foreach ($c in $cands) { if ((MachineOf $c) -eq $want) { $dll = $c; break } }
if (-not $dll) {
  foreach ($root in @("$px86\Beckhoff", "$env:ProgramFiles\Beckhoff", 'C:\TwinCAT')) {
    if (-not $root -or -not (Test-Path -LiteralPath $root)) { continue }
    try { Get-ChildItem -LiteralPath $root -Filter TcAdsDll.dll -Recurse -Depth 5 -ErrorAction SilentlyContinue | ForEach-Object { [void]$cands.Add($_.FullName) } } catch { }
  }
  foreach ($c in $cands) { if ((MachineOf $c) -eq $want) { $dll = $c; break } }
}
if (-not $dll) {
  Send @{ hello = $true; ok = $false; error = 'TwinCAT ADS (TcAdsDll.dll) is not installed on this PC'; searched = ($cands -join '; ') }
  exit 2
}

$cs = @"
using System;
using System.Runtime.InteropServices;
public static class PbAds {
  [StructLayout(LayoutKind.Sequential, Pack = 1)]
  public struct AmsAddr { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 6)] public byte[] netId; public ushort port; }
  const string D = @"$dll";
  [DllImport(D)] public static extern int AdsPortOpenEx();
  [DllImport(D)] public static extern int AdsPortCloseEx(int port);
  [DllImport(D)] public static extern int AdsGetLocalAddressEx(int port, ref AmsAddr addr);
  [DllImport(D)] public static extern int AdsSyncSetTimeoutEx(int port, int ms);
  [DllImport(D)] public static extern int AdsSyncReadReqEx2(int port, ref AmsAddr addr, uint ig, uint io, uint len, byte[] data, out uint ret);
  [DllImport(D)] public static extern int AdsSyncWriteReqEx(int port, ref AmsAddr addr, uint ig, uint io, uint len, byte[] data);
  [DllImport(D)] public static extern int AdsSyncReadWriteReqEx2(int port, ref AmsAddr addr, uint ig, uint io, uint rlen, byte[] rdata, uint wlen, byte[] wdata, out uint ret);
}
"@
try { Add-Type -TypeDefinition $cs } catch {
  Send @{ hello = $true; ok = $false; error = 'TcAdsDll.dll could not be loaded: ' + (ErrText $_); dll = $dll }
  exit 2
}

# ---------- ADS ----------
# (PowerShell names are not case sensitive: $size and $SIZE would be the same variable, so names below are all distinct)
$SYM_HNDBYNAME = 0xF003; $SYM_VALBYHND = 0xF005; $SYM_RELEASEHND = 0xF006; $SYM_INFOBYNAMEEX = 0xF009
$script:port = 0; $script:addr = $null; $script:sig = @{}; $script:reads = @(); $script:req = $null
$ERRS = @{ 6 = 'target port not found: is the PLC running and logged in (port {0})?'; 7 = 'target machine not found: check the AMS Net ID and the route';
           0x710 = 'symbol not found'; 0x711 = 'symbol version changed (new download)'; 0x745 = 'timeout: no answer from the PLC';
           0x748 = 'ADS port not open'; 0x705 = 'wrong data size'; 0x6FE = 'ADS router not running (start TwinCAT)' }
function AdsErr([int]$c) {
  $t = $ERRS[$c]; if (-not $t) { return 'ADS error 0x' + $c.ToString('X') }
  return ($t -f $script:addr.port) + ' (0x' + $c.ToString('X') + ')'
}
$TYPESIZE = @{ BOOL = 1; BIT = 1; BYTE = 1; USINT = 1; SINT = 1; INT = 2; UINT = 2; WORD = 2; DINT = 4; UDINT = 4; DWORD = 4; REAL = 4; LREAL = 8 }

function Lim($v, [double]$lo, [double]$hi) { $x = [double]$v; if ([double]::IsNaN($x)) { $x = 0 }; return [Math]::Round([Math]::Max($lo, [Math]::Min($hi, $x))) }
function Encode([string]$type, $v) {
  switch ($type) {
    { $_ -in 'BOOL', 'BIT' } { return [byte[]]@($(if ($v -and "$v" -ne 'False' -and "$v" -ne '0') { 1 } else { 0 })) }
    { $_ -in 'BYTE', 'USINT' } { return [byte[]]@([byte](Lim $v 0 255)) }
    'SINT' { $x = [int](Lim $v -128 127); return [byte[]]@([byte]($x -band 0xFF)) }
    'INT' { return [BitConverter]::GetBytes([int16](Lim $v -32768 32767)) }
    { $_ -in 'UINT', 'WORD' } { return [BitConverter]::GetBytes([uint16](Lim $v 0 65535)) }
    'DINT' { return [BitConverter]::GetBytes([int32](Lim $v -2147483648 2147483647)) }
    { $_ -in 'UDINT', 'DWORD' } { return [BitConverter]::GetBytes([uint32](Lim $v 0 4294967295)) }
    'REAL' { return [BitConverter]::GetBytes([single][double]$v) }
    'LREAL' { return [BitConverter]::GetBytes([double]$v) }
  }
  throw "type $type not supported"
}
function Decode([string]$type, [byte[]]$b) {
  switch ($type) {
    { $_ -in 'BOOL', 'BIT' } { return [bool]($b[0] -ne 0) }
    { $_ -in 'BYTE', 'USINT' } { return [int]$b[0] }
    'SINT' { $x = [int]$b[0]; if ($x -ge 128) { $x -= 256 }; return $x }
    'INT' { return [int][BitConverter]::ToInt16($b, 0) }
    { $_ -in 'UINT', 'WORD' } { return [int][BitConverter]::ToUInt16($b, 0) }
    'DINT' { return [BitConverter]::ToInt32($b, 0) }
    { $_ -in 'UDINT', 'DWORD' } { return [int64][BitConverter]::ToUInt32($b, 0) }
    'REAL' { return [double][BitConverter]::ToSingle($b, 0) }
    'LREAL' { return [BitConverter]::ToDouble($b, 0) }
  }
  return 0
}

function OpenPort() {
  if ($script:port -gt 0) { return }
  $p = [PbAds]::AdsPortOpenEx(); if ($p -le 0) { throw 'ADS port could not be opened: is the TwinCAT router (TwinCAT System Service) running?' }
  $script:port = $p; [void][PbAds]::AdsSyncSetTimeoutEx($p, 2000)
}
function LocalNetId() {
  $a = New-Object PbAds+AmsAddr; $a.netId = New-Object byte[] 6
  $r = [PbAds]::AdsGetLocalAddressEx($script:port, [ref]$a); if ($r -ne 0) { throw ('local AMS Net ID: ' + (AdsErr $r)) }
  return [byte[]]$a.netId
}
function SetTarget([string]$ams, [int]$adsPort) {
  $a = New-Object PbAds+AmsAddr
  $ams = $ams.Trim()
  if (-not $ams -or $ams -eq 'localhost' -or $ams -eq '127.0.0.1.1.1') { $a.netId = LocalNetId }
  else {
    $parts = $ams.Split('.'); if ($parts.Count -ne 6) { throw 'AMS Net ID looks like 127.0.0.1.1.1 or 192.168.0.10.1.1' }
    $a.netId = [byte[]]($parts | ForEach-Object { [byte]$_ })
  }
  $a.port = [uint16]$adsPort
  $script:addr = $a
  return (($a.netId | ForEach-Object { [string]$_ }) -join '.')
}
function NameBytes([string]$n) { return [Text.Encoding]::ASCII.GetBytes($n) }
function Release() {
  foreach ($k in @($script:sig.Keys)) {
    $h = $script:sig[$k].h
    if ($h) { try { $a = $script:addr; [void][PbAds]::AdsSyncWriteReqEx($script:port, [ref]$a, $SYM_RELEASEHND, 0, 4, [BitConverter]::GetBytes([uint32]$h)) } catch { } }
  }
  $script:sig = @{}; $script:reads = @()
}
function Resolve() {
  Release
  $missing = @(); $first = 0
  foreach ($s in $script:req.signals) {
    $tag = [string]$s.tag; $name = [string]$script:req.prefix + $tag; $nb = NameBytes $name
    $a = $script:addr; $info = New-Object byte[] 4096; $ret = [uint32]0
    $r = [PbAds]::AdsSyncReadWriteReqEx2($script:port, [ref]$a, $SYM_INFOBYNAMEEX, 0, 4096, $info, [uint32]$nb.Length, $nb, [ref]$ret)
    if ($r -ne 0) { if ($r -ne 0x710 -and -not $first) { $first = $r }; $missing += $tag; continue }
    $nl = [BitConverter]::ToUInt16($info, 24); $tl = [BitConverter]::ToUInt16($info, 26)
    $type = [Text.Encoding]::ASCII.GetString($info, 30 + $nl + 1, $tl).ToUpper()
    $nbytes = [BitConverter]::ToUInt32($info, 12)
    if (-not $TYPESIZE.ContainsKey($type) -or $TYPESIZE[$type] -ne $nbytes) { $missing += ($tag + ' (type ' + $type + ')'); continue }
    $hb = New-Object byte[] 4
    $r = [PbAds]::AdsSyncReadWriteReqEx2($script:port, [ref]$a, $SYM_HNDBYNAME, 0, 4, $hb, [uint32]$nb.Length, $nb, [ref]$ret)
    if ($r -ne 0) { if (-not $first) { $first = $r }; $missing += $tag; continue }
    $script:sig[$tag] = @{ h = [BitConverter]::ToUInt32($hb, 0); type = $type; size = [int]$nbytes; d = [string]$s.d }
    if ($s.d -eq 'Q') { $script:reads += $tag }
  }
  if ($script:sig.Count -eq 0 -and $first) { throw (AdsErr $first) }
  return ,$missing
}
function Exchange($w) {
  $werr = ''; $rerr = ''; $codes = @(); $v = @{}
  if ($w) {
    foreach ($p in $w.PSObject.Properties) {
      $s = $script:sig[$p.Name]; if (-not $s -or $s.d -ne 'I') { continue }
      try {
        $b = Encode $s.type $p.Value; $a = $script:addr
        $r = [PbAds]::AdsSyncWriteReqEx($script:port, [ref]$a, $SYM_VALBYHND, [uint32]$s.h, [uint32]$s.size, $b)
        if ($r -ne 0) { $codes += $r; if (-not $werr) { $werr = $p.Name + ': ' + (AdsErr $r) } }
      } catch { if (-not $werr) { $werr = $p.Name + ': ' + (ErrText $_) } }
    }
  }
  foreach ($t in $script:reads) {
    $s = $script:sig[$t]; $b = New-Object byte[] $s.size; $ret = [uint32]0; $a = $script:addr
    $r = [PbAds]::AdsSyncReadReqEx2($script:port, [ref]$a, $SYM_VALBYHND, [uint32]$s.h, [uint32]$s.size, $b, [ref]$ret)
    if ($r -eq 0) { $v[$t] = Decode $s.type $b } else { $codes += $r; if (-not $rerr) { $rerr = $t + ': ' + (AdsErr $r) } }
  }
  return @{ v = $v; werr = $werr; rerr = $rerr; codes = $codes }
}

Send @{ hello = $true; ok = $true; dll = $dll; ps = $PSVersionTable.PSVersion.ToString(); bits = $(if ([Environment]::Is64BitProcess) { 64 } else { 32 }) }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  if (-not $line.Trim()) { continue }
  $id = $null
  try {
    $q = $line | ConvertFrom-Json
    $id = $q.id
    switch ($q.cmd) {
      'open' {
        OpenPort
        $net = SetTarget ([string]$q.ams) ([int]$q.port)
        $script:req = $q
        $missing = Resolve
        Send @{ id = $id; ok = $true; target = ($net + ':' + [int]$q.port); missing = $missing; found = $script:sig.Count }
      }
      'x' {
        if (-not $script:req) { throw 'not connected' }
        $x = Exchange $q.w
        # a new download makes every handle invalid: get them again and do the exchange once more
        if ($x.codes | Where-Object { $_ -eq 0x710 -or $_ -eq 0x711 -or $_ -eq 0x751 -or $_ -eq 0x705 }) { try { [void](Resolve); $x = Exchange $q.w } catch { } }
        $r = @{ id = $id; ok = $true; values = $x.v }
        if ($x.werr -and $x.rerr) { $r.warn = 'write: ' + $x.werr + '; read: ' + $x.rerr }
        elseif ($x.werr) { $r.warn = 'write: ' + $x.werr }
        elseif ($x.rerr) { $r.warn = 'read: ' + $x.rerr }
        Send $r
      }
      'close' { Release; $script:req = $null; if ($script:port -gt 0) { [void][PbAds]::AdsPortCloseEx($script:port); $script:port = 0 }; Send @{ id = $id; ok = $true } }
      'quit' { Release; if ($script:port -gt 0) { [void][PbAds]::AdsPortCloseEx($script:port) }; Send @{ id = $id; ok = $true }; exit 0 }
      default { throw ('unknown command ' + $q.cmd) }
    }
  } catch {
    Send @{ id = $id; ok = $false; error = (ErrText $_) }
  }
}
