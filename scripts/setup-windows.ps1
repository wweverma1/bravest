param(
  [string]$Runtime = '',
  [string]$Model = '',
  [switch]$Vision,
  [switch]$Yes,
  [switch]$DryRun,
  [switch]$Uninstall,
  [switch]$RemoveModel,
  [switch]$NoAutostart,
  [switch]$Help
)

$script:BravestOrigins = @('chrome-extension://*', 'moz-extension://*', 'safari-web-extension://*')
$script:OllamaUrl = 'http://127.0.0.1:11434'
$script:LlamaPort = 8080
$script:LlamaUrl = 'http://127.0.0.1:8080'
$script:StateDir = Join-Path $env:LOCALAPPDATA 'Bravest'
$script:StateFile = Join-Path $script:StateDir 'setup-state.json'
$script:StepNo = 0
$script:Check = [string][char]0x2713
$script:Cross = 'x'
$script:DefaultExtensionModel = 'qwen3:1.7b'

$script:Tiers = @{
  lite     = @{ Name = 'Lite';     Ollama = 'qwen3:0.6b'; Hf = 'ggml-org/Qwen3-0.6B-GGUF:Q8_0';      SizeGB = 0.6; Why = 'small memory: the tiniest model that still gives useful answers' }
  standard = @{ Name = 'Standard'; Ollama = 'qwen3:1.7b'; Hf = 'ggml-org/Qwen3-1.7B-GGUF:Q4_K_M';    SizeGB = 1.4; Why = 'fast on almost any PC (Bravest default)' }
  plus     = @{ Name = 'Plus';     Ollama = 'qwen3:4b';   Hf = 'ggml-org/Qwen3-4B-GGUF:Q4_K_M';      SizeGB = 2.5; Why = 'you have a capable GPU: smarter verdicts, still fast' }
  vision   = @{ Name = 'Vision';   Ollama = 'gemma3:4b';  Hf = 'ggml-org/gemma-3-4b-it-GGUF:Q4_K_M'; SizeGB = 3.4; Why = 'can also judge thumbnails and images' }
}

function Show-Usage {
  Write-Host @'
Bravest local AI setup for Windows

  Double-click Bravest-LocalAI-Setup.bat, or run:
    .\setup-windows.ps1 [options]
    irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex

Options (environment variable in brackets, for use with irm | iex):
  -Runtime ollama|llamacpp   Which local AI engine to use. Default: ollama   [BRAVEST_RUNTIME]
  -Model <name>              Ollama tag (qwen3:1.7b) or, for llamacpp, a
                             Hugging Face repo:quant (ggml-org/Qwen3-1.7B-GGUF:Q4_K_M)  [BRAVEST_MODEL]
  -Vision                    Pick a model that can also judge images       [BRAVEST_VISION=1]
  -Yes                       Do not ask for confirmation                    [BRAVEST_YES=1]
  -DryRun                    Only detect hardware and print the plan        [BRAVEST_DRYRUN=1]
  -Uninstall                 Remove the Bravest configuration               [BRAVEST_UNINSTALL=1]
  -RemoveModel               With -Uninstall, also delete the model         [BRAVEST_REMOVE_MODEL=1]
  -NoAutostart               llamacpp: do not start llama-server at sign-in
  -Help                      Show this text

Example:  $env:BRAVEST_MODEL='qwen3:4b'; irm <url> | iex
'@
}

function Write-Banner {
  Write-Host ''
  Write-Host '  ____                           _   ' -ForegroundColor DarkYellow
  Write-Host ' | __ ) _ __ __ ___   _____  ___| |_ ' -ForegroundColor DarkYellow
  Write-Host ' |  _ \| ''__/ _` \ \ / / _ \/ __| __|' -ForegroundColor DarkYellow
  Write-Host ' | |_) | | | (_| |\ V /  __/\__ \ |_ ' -ForegroundColor DarkYellow
  Write-Host ' |____/|_|  \__,_| \_/ \___||___/\__|' -ForegroundColor DarkYellow
  Write-Host ''
  Write-Host '  Brave blocks ads. Bravest blocks the slop.' -ForegroundColor White
  Write-Host '  Local AI setup for Windows' -ForegroundColor Gray
}
function Write-Step([string]$Text) {
  $script:StepNo++
  Write-Host ''
  Write-Host ("[{0}] {1}" -f $script:StepNo, $Text) -ForegroundColor Cyan
}
function Write-Ok([string]$Text)   { Write-Host ("    {0} {1}" -f $script:Check, $Text) -ForegroundColor Green }
function Write-Info([string]$Text) { Write-Host ("    {0}" -f $Text) -ForegroundColor Gray }
function Write-Warn([string]$Text) { Write-Host ("    ! {0}" -f $Text) -ForegroundColor Yellow }
function Write-Bad([string]$Text)  { Write-Host ("    {0} {1}" -f $script:Cross, $Text) -ForegroundColor Red }

function Write-Ready([string]$Engine, [string]$ModelName, [string]$Latency) {
  $line = '=' * 62
  Write-Host ''
  Write-Host $line -ForegroundColor Green
  Write-Host ("   {0}  READY - Bravest will auto-connect" -f $script:Check) -ForegroundColor Green
  Write-Host ("      Engine : {0}" -f $Engine) -ForegroundColor White
  Write-Host ("      Model  : {0}" -f $ModelName) -ForegroundColor White
  if ($Latency) { Write-Host ("      Speed  : {0}" -f $Latency) -ForegroundColor White }
  Write-Host '   Open the Bravest popup > Engine tab and press "Test" to see it.' -ForegroundColor Gray
  Write-Host $line -ForegroundColor Green
  Write-Host 'READY'
}
function Write-Failure([string]$What, [string[]]$Fixes) {
  $line = '=' * 62
  Write-Host ''
  Write-Host $line -ForegroundColor Red
  Write-Host ("   NOT READY: {0}" -f $What) -ForegroundColor Red
  foreach ($f in $Fixes) { Write-Host ("    - {0}" -f $f) -ForegroundColor White }
  Write-Host '   Bravest still works without local AI (built-in rules only).' -ForegroundColor Gray
  Write-Host '   Need help? https://github.com/wweverma1/bravest/issues' -ForegroundColor Gray
  Write-Host $line -ForegroundColor Red
  Write-Host 'FAILED'
}

function Test-Truthy([string]$v) { return ($v -match '^(1|true|yes|y|on)$') }

function Confirm-Plan([bool]$AssumeYes, [string]$Question) {
  if ($AssumeYes) { return $true }
  try {
    $answer = Read-Host ("    {0} [Y/n]" -f $Question)
  } catch {
    Write-Warn 'This window cannot ask questions. Re-run with -Yes (or $env:BRAVEST_YES=1) to continue.'
    return $false
  }
  return ($answer -eq '' -or $answer -match '^(y|yes)$')
}

function Get-NvidiaGpus {
  $list = @()
  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  $smiPath = $null
  if ($smi) { $smiPath = $smi.Source } elseif (Test-Path "$env:SystemRoot\System32\nvidia-smi.exe") { $smiPath = "$env:SystemRoot\System32\nvidia-smi.exe" }
  if (-not $smiPath) { return $list }
  try {
    $rows = & $smiPath --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null
    foreach ($r in @($rows)) {
      $parts = "$r".Split(',')
      if ($parts.Count -ge 2) {
        $list += [pscustomobject]@{ Name = $parts[0].Trim(); VramGB = [math]::Round([double]$parts[1].Trim() / 1024, 1); Vendor = 'NVIDIA' }
      }
    }
  } catch { }
  return $list
}

function Get-RegistryGpus {
  $list = @()
  $classKey = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
  try {
    foreach ($k in (Get-ChildItem $classKey -ErrorAction Stop | Where-Object { $_.PSChildName -match '^\d{4}$' })) {
      $p = Get-ItemProperty $k.PSPath -ErrorAction SilentlyContinue
      if (-not $p -or -not $p.DriverDesc) { continue }
      $bytes = 0.0
      $q = $p.'HardwareInformation.qwMemorySize'
      $m = $p.'HardwareInformation.MemorySize'
      if ($q) { $bytes = [double]$q }
      elseif ($m -is [byte[]] -and $m.Length -ge 4) { $bytes = [double][BitConverter]::ToUInt32($m, 0) }
      elseif ($m) { $bytes = [double]$m }
      $list += [pscustomobject]@{ Name = "$($p.DriverDesc)"; VramGB = [math]::Round($bytes / 1GB, 1); Vendor = '' }
    }
  } catch { }
  return $list
}

function Get-WmiGpus {
  $list = @()
  try {
    foreach ($v in (Get-CimInstance Win32_VideoController -ErrorAction Stop)) {
      $list += [pscustomobject]@{ Name = "$($v.Name)"; VramGB = [math]::Round([double]$v.AdapterRAM / 1GB, 1); Vendor = '' }
    }
  } catch { }
  return $list
}

function Get-Hardware {
  $hw = [ordered]@{
    Os = 'Windows'; Arch = $env:PROCESSOR_ARCHITECTURE; Cpu = ''; RamGB = 0.0
    GpuName = 'none detected'; GpuVendor = ''; VramGB = 0.0; Dedicated = $false
    FreeDiskGB = 0.0
  }
  try {
    $os = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
    $hw.Os = $os.Caption
    $hw.RamGB = [math]::Round(([double]$os.TotalVisibleMemorySize) / 1MB, 1)
  } catch { }
  try { $hw.Cpu = ((Get-CimInstance Win32_Processor -ErrorAction Stop | Select-Object -First 1).Name).Trim() } catch { }
  try {
    $drive = (Split-Path -Qualifier $env:USERPROFILE).TrimEnd(':')
    $hw.FreeDiskGB = [math]::Round((Get-PSDrive -Name $drive -ErrorAction Stop).Free / 1GB, 1)
  } catch { }

  $gpus = @(Get-NvidiaGpus)
  $others = @(Get-RegistryGpus)
  if ($others.Count -eq 0) { $others = @(Get-WmiGpus) }
  foreach ($o in $others) {
    if ($o.Name -match 'NVIDIA' -and $gpus.Count -gt 0) { continue }
    $gpus += $o
  }
  foreach ($g in $gpus) {
    if (-not $g.Vendor) {
      if ($g.Name -match 'NVIDIA') { $g.Vendor = 'NVIDIA' }
      elseif ($g.Name -match 'AMD|Radeon') { $g.Vendor = 'AMD' }
      elseif ($g.Name -match 'Intel') { $g.Vendor = 'Intel' }
      else { $g.Vendor = 'Other' }
    }
  }
  $real = @($gpus | Where-Object { $_.Name -notmatch 'Basic Display|Virtual|Remote|Parsec|Meta' })
  $dedicated = @($real | Where-Object { $_.Name -match 'NVIDIA|Radeon (RX|Pro)|Arc\b' } | Sort-Object VramGB -Descending)
  if ($dedicated.Count -gt 0) {
    $hw.GpuName = $dedicated[0].Name; $hw.GpuVendor = $dedicated[0].Vendor; $hw.VramGB = $dedicated[0].VramGB; $hw.Dedicated = $true
  } elseif ($real.Count -gt 0) {
    $hw.GpuName = $real[0].Name + ' (integrated, shares system memory)'; $hw.GpuVendor = $real[0].Vendor
  }
  return [pscustomobject]$hw
}

function Select-Tier($hw, [bool]$WantVision) {
  if ($WantVision) { return 'vision' }
  if ($hw.RamGB -gt 0 -and $hw.RamGB -lt 6) { return 'lite' }
  if ($hw.Dedicated -and $hw.VramGB -ge 6 -and $hw.RamGB -ge 12) { return 'plus' }
  return 'standard'
}

function Update-SessionPath {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $extra = @(
    (Join-Path $env:LOCALAPPDATA 'Programs\Ollama'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'),
    (Join-Path $script:StateDir 'llama.cpp')
  )
  $env:Path = (@($machine, $user) + $extra | Where-Object { $_ }) -join ';'
}

function Enable-Tls12 {
  try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
}

function Invoke-Json([string]$Method, [string]$Url, $Body, [int]$TimeoutSec = 120) {
  $params = @{ Method = $Method; Uri = $Url; TimeoutSec = $TimeoutSec; UseBasicParsing = $true }
  if ($null -ne $Body) {
    $json = $Body | ConvertTo-Json -Depth 12 -Compress
    $params.Body = [Text.Encoding]::UTF8.GetBytes($json)
    $params.ContentType = 'application/json; charset=utf-8'
  }
  return Invoke-RestMethod @params
}

function Test-Url([string]$Url, [int]$TimeoutSec = 3) {
  try {
    $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec $TimeoutSec
    return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 300)
  } catch { return $false }
}

function Test-ExtensionOrigin([string]$Url) {
  $origin = 'chrome-extension://bravestbravestbravestbravestbrav'
  try {
    $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5 -Headers @{ Origin = $origin }
    $allow = "$($r.Headers['Access-Control-Allow-Origin'])"
    return [pscustomobject]@{ Ok = ($r.StatusCode -eq 200); Status = $r.StatusCode; AllowOrigin = $allow }
  } catch {
    $code = 0
    try { $code = [int]$_.Exception.Response.StatusCode } catch { }
    return [pscustomobject]@{ Ok = $false; Status = $code; AllowOrigin = '' }
  }
}

function Wait-Url([string]$Url, [int]$Seconds, [string]$Label) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $lastDot = 0
  while ($sw.Elapsed.TotalSeconds -lt $Seconds) {
    if (Test-Url $Url 3) { if ($lastDot -gt 0) { Write-Host '' }; return $true }
    Start-Sleep -Milliseconds 1000
    if ([int]$sw.Elapsed.TotalSeconds - $lastDot -ge 5) {
      if ($lastDot -eq 0) { Write-Host ("    {0} " -f $Label) -NoNewline -ForegroundColor Gray }
      Write-Host '.' -NoNewline -ForegroundColor Gray
      $lastDot = [int]$sw.Elapsed.TotalSeconds
    }
  }
  if ($lastDot -gt 0) { Write-Host '' }
  return $false
}

function Read-State {
  if (Test-Path $script:StateFile) {
    try { return (Get-Content $script:StateFile -Raw | ConvertFrom-Json) } catch { }
  }
  return $null
}
function Save-State([hashtable]$State) {
  if (-not (Test-Path $script:StateDir)) { New-Item -ItemType Directory -Path $script:StateDir -Force | Out-Null }
  $State.updated = (Get-Date).ToString('s')
  ($State | ConvertTo-Json -Depth 5) | Out-File -FilePath $script:StateFile -Encoding ascii
}

function Get-ClassifySample {
  return @(
    @{ role = 'system'; content = 'You classify web content. Reply only with JSON {"isSlop": boolean, "confidence": number}. isSlop is true for low-signal, templated, mass-produced AI-style filler.' },
    @{ role = 'user'; content = 'In today''s fast-paced digital landscape, it''s important to note that unlocking your potential is a journey, not a destination. Let''s delve into 10 game-changing tips! Like and share if you agree!' }
  )
}

function Get-MergedOrigins([string]$Existing) {
  $list = New-Object System.Collections.Generic.List[string]
  foreach ($o in ("$Existing" -split ',')) { $t = $o.Trim(); if ($t -and -not $list.Contains($t)) { $list.Add($t) } }
  $added = @()
  foreach ($o in $script:BravestOrigins) { if (-not $list.Contains($o)) { $list.Add($o); $added += $o } }
  return [pscustomobject]@{ Value = ($list -join ','); Added = $added }
}

function Remove-BravestOrigins([string]$Existing) {
  $keep = @()
  foreach ($o in ("$Existing" -split ',')) { $t = $o.Trim(); if ($t -and ($script:BravestOrigins -notcontains $t)) { $keep += $t } }
  return ($keep -join ',')
}

function Find-OllamaExe {
  Update-SessionPath
  $c = Get-Command ollama.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
  if (Test-Path $p) { return $p }
  return $null
}

function Find-OllamaApp([string]$OllamaExe) {
  $dirs = @()
  if ($OllamaExe) { $dirs += (Split-Path -Parent $OllamaExe) }
  $dirs += (Join-Path $env:LOCALAPPDATA 'Programs\Ollama')
  foreach ($d in $dirs) {
    $p = Join-Path $d 'ollama app.exe'
    if (Test-Path $p) { return $p }
  }
  return $null
}

function Install-OllamaWithWinget {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) { return $null }
  Write-Info 'Installing Ollama with winget (the official Windows package manager)...'
  & $winget.Source install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Host
  return (Find-OllamaExe)
}

function Install-OllamaWithOfficialInstaller {
  $tmp = Join-Path $env:TEMP 'OllamaSetup.exe'
  Write-Info 'Downloading the official installer from https://ollama.com/download/OllamaSetup.exe ...'
  Enable-Tls12
  $old = $ProgressPreference; $ProgressPreference = 'SilentlyContinue'
  try { Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $tmp -UseBasicParsing }
  finally { $ProgressPreference = $old }
  $sig = Get-AuthenticodeSignature -FilePath $tmp
  if ($sig.Status -ne 'Valid') {
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
    throw "The downloaded installer's digital signature is not valid ($($sig.Status)). Stopped for your safety."
  }
  Write-Ok ("Installer signature is valid ({0})" -f $sig.SignerCertificate.GetNameInfo('SimpleName', $false))
  Write-Info 'Running the installer silently (no admin rights needed)...'
  $proc = Start-Process -FilePath $tmp -ArgumentList '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES' -PassThru
  $proc.WaitForExit()
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  if ($proc.ExitCode -ne 0) { throw "The Ollama installer exited with code $($proc.ExitCode)." }
  return (Find-OllamaExe)
}

function Install-Ollama {
  $exe = Install-OllamaWithWinget
  if ($exe) { return $exe }
  return (Install-OllamaWithOfficialInstaller)
}

function Restart-Ollama([string]$OllamaExe) {
  Get-Process -Name 'ollama app', 'ollama' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
  $app = Find-OllamaApp $OllamaExe
  if ($app) {
    Start-Process -FilePath $app -WindowStyle Hidden | Out-Null
  } else {
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden | Out-Null
  }
}

function Test-OllamaHasModel([string]$Name) {
  try {
    $models = @((Invoke-Json 'GET' "$($script:OllamaUrl)/api/tags" $null 10).models)
    return (@($models | Where-Object { $_.name -eq $Name -or $_.model -eq $Name -or $_.name -eq "$Name`:latest" }).Count -gt 0)
  } catch { return $false }
}

function Invoke-OllamaSetup($plan, [bool]$AssumeYes) {
  Write-Step 'Checking for Ollama'
  $exe = Find-OllamaExe
  $installedByUs = $false
  if ($exe) {
    Write-Ok "Ollama is already installed: $exe"
  } else {
    Write-Info 'Ollama is not installed yet (about 1 GB download, no admin rights needed).'
    if (-not (Confirm-Plan $AssumeYes 'Install Ollama now?')) { Write-Failure 'Ollama was not installed' @('Run this setup again when you are ready.'); return $false }
    $exe = Install-Ollama
    if (-not $exe) { Write-Failure 'Ollama install could not be confirmed' @('Install it from https://ollama.com/download then run this setup again.'); return $false }
    $installedByUs = $true
    Write-Ok "Ollama installed: $exe"
  }

  Write-Step 'Letting the Bravest extension talk to Ollama (OLLAMA_ORIGINS)'
  $current = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'User')
  $merged = Get-MergedOrigins $current
  if ($merged.Added.Count -gt 0) {
    [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', $merged.Value, 'User')
    Write-Ok ("Added: {0}" -f ($merged.Added -join ', '))
  } else {
    Write-Ok 'Already allowed. Nothing to change.'
  }
  $machineVal = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'Machine')
  if ($machineVal) { Write-Info "A system-wide OLLAMA_ORIGINS also exists ($machineVal); your personal value takes priority." }
  $env:OLLAMA_ORIGINS = $merged.Value
  Write-Info "OLLAMA_ORIGINS = $($merged.Value)"
  Write-Info 'Only browser extensions are added. Websites still cannot use your Ollama.'

  Write-Step 'Restarting Ollama so the change takes effect'
  Restart-Ollama $exe
  if (-not (Wait-Url "$($script:OllamaUrl)/api/version" 90 'waiting for Ollama')) {
    Write-Failure 'Ollama did not start' @('Open "Ollama" from the Start menu, wait 10 seconds, then run this setup again.', 'If it keeps failing, restart your PC and try again.')
    return $false
  }
  $ver = ''
  try { $ver = (Invoke-Json 'GET' "$($script:OllamaUrl)/api/version" $null 5).version } catch { }
  Write-Ok ("Ollama {0} is running" -f $ver)
  $cors = Test-ExtensionOrigin "$($script:OllamaUrl)/api/tags"
  if ($cors.Ok) { Write-Ok 'Browser extensions are allowed in.' }
  else {
    Write-Failure ("Ollama is refusing browser extensions (HTTP {0})" -f $cors.Status) @(
      'Quit Ollama from the system tray (right-click the llama icon > Quit), then run this setup again.',
      'If Ollama runs as a Windows service or under another account, set OLLAMA_ORIGINS there too.')
    return $false
  }

  Write-Step ("Downloading the AI model {0} (one time only)" -f $plan.Model)
  if (Test-OllamaHasModel $plan.Model) { Write-Ok 'Already downloaded.' }
  else {
    & $exe pull $plan.Model | Out-Host
    if ($LASTEXITCODE -ne 0) {
      Write-Failure "Could not download $($plan.Model)" @('Check your internet connection and free disk space, then run this setup again.', 'You can also try a smaller model: -Model qwen3:0.6b')
      return $false
    }
    Write-Ok "Downloaded $($plan.Model)"
  }

  Write-Step 'Testing a real slop check (the first one loads the model, so it is slower)'
  $body = @{
    model = $plan.Model; stream = $false; think = $false; keep_alive = '30m'
    format = @{ type = 'object'; properties = @{ isSlop = @{ type = 'boolean' }; confidence = @{ type = 'number' } }; required = @('isSlop', 'confidence') }
    options = @{ temperature = 0; num_predict = 64 }
    messages = (Get-ClassifySample)
  }
  try {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $null = Invoke-Json 'POST' "$($script:OllamaUrl)/api/chat" $body 300
    $loadMs = $sw.ElapsedMilliseconds
    $sw.Restart()
    $resp = Invoke-Json 'POST' "$($script:OllamaUrl)/api/chat" $body 120
    $ms = $sw.ElapsedMilliseconds
    $verdict = $resp.message.content | ConvertFrom-Json
    Write-Ok ("Model answered: isSlop={0}, confidence={1}" -f $verdict.isSlop, $verdict.confidence)
    Write-Ok ("First answer {0:N1} s (loading the model), then {1} ms per check" -f ($loadMs / 1000), $ms)
  } catch {
    Write-Failure 'The model did not answer correctly' @("Details: $($_.Exception.Message)", 'Run this setup again; if it repeats, try -Model qwen3:0.6b')
    return $false
  }

  Save-State @{ runtime = 'ollama'; model = $plan.Model; originsAdded = @($merged.Added); installedOllama = $installedByUs }
  Write-Ready "Ollama $ver ($($script:OllamaUrl))" $plan.Model ("{0} ms per item" -f $ms)
  if ($plan.Model -ne $script:DefaultExtensionModel) {
    Write-Info "Bravest picks an installed model automatically. To be sure, choose $($plan.Model) in the popup > Engine tab."
  }
  return $true
}

function Find-LlamaServer {
  Update-SessionPath
  $c = Get-Command llama-server.exe -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $script:StateDir 'llama.cpp\llama-server.exe'
  if (Test-Path $p) { return $p }
  return $null
}

function Install-LlamaCppWithWinget {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) { return $null }
  Write-Info 'Installing llama.cpp with winget (package ggml.llamacpp)...'
  & $winget.Source install --id ggml.llamacpp -e --silent --accept-package-agreements --accept-source-agreements --disable-interactivity | Out-Host
  return (Find-LlamaServer)
}

function Install-LlamaCppFromGitHubRelease($hw) {
  Enable-Tls12
  $releases = @(Invoke-RestMethod -Uri 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15' -UseBasicParsing -Headers @{ 'User-Agent' = 'bravest-setup' })
  if ($hw.Arch -eq 'ARM64') { $pattern = '^llama-.*-bin-win-vulkan-arm64\.zip$' } else { $pattern = '^llama-.*-bin-win-vulkan-x64\.zip$' }
  $asset = $null
  foreach ($rel in $releases) {
    if ($rel.draft) { continue }
    $asset = @($rel.assets | Where-Object { $_.name -match $pattern }) | Select-Object -First 1
    if ($asset) { break }
  }
  if (-not $asset) { throw "Could not find a Windows build of llama.cpp ($pattern) in the recent releases." }
  $zip = Join-Path $env:TEMP $asset.name
  $dest = Join-Path $script:StateDir 'llama.cpp'
  Write-Info "Downloading $($asset.name) from github.com/ggml-org/llama.cpp ..."
  $old = $ProgressPreference; $ProgressPreference = 'SilentlyContinue'
  try { Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing } finally { $ProgressPreference = $old }
  if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
  Expand-Archive -Path $zip -DestinationPath $dest -Force
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  $found = Get-ChildItem $dest -Recurse -Filter 'llama-server.exe' | Select-Object -First 1
  if (-not $found) { throw 'llama-server.exe was not in the downloaded archive.' }
  if ($found.DirectoryName -ne $dest) { Get-ChildItem $found.DirectoryName | Move-Item -Destination $dest -Force }
  return (Join-Path $dest 'llama-server.exe')
}

function Install-LlamaCpp($hw) {
  $exe = Install-LlamaCppWithWinget
  if ($exe) { return $exe }
  Write-Info 'Downloading the official llama.cpp release instead (Vulkan build: works on NVIDIA, AMD and Intel GPUs).'
  return (Install-LlamaCppFromGitHubRelease $hw)
}

function Get-LlamaHelpText([string]$Exe) {
  $prev = $ErrorActionPreference
  try { $ErrorActionPreference = 'Continue'; return (& $Exe --help 2>&1 | Out-String) }
  catch { return '' }
  finally { $ErrorActionPreference = $prev }
}

function Get-LlamaArgs([string]$Exe, [string]$HfModel) {
  $help = Get-LlamaHelpText $Exe
  $a = @('-hf', $HfModel, '--host', '127.0.0.1', '--port', "$($script:LlamaPort)", '-c', '8192')
  if ($help -match '--fit\b') { $a += @('--fit', 'on') }
  return $a
}

function Get-StartupShortcut { return (Join-Path ([Environment]::GetFolderPath('Startup')) 'Bravest llama-server.lnk') }

function Register-LlamaAutostart([string]$Exe, [string[]]$ArgList) {
  $shortcut = Get-StartupShortcut
  $argText = ($ArgList -join ' ') -replace "'", "''"
  $cmd = "Start-Process -FilePath '{0}' -ArgumentList '{1}' -WindowStyle Hidden" -f $Exe, $argText
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($shortcut)
  $lnk.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $lnk.Arguments = '-NoProfile -WindowStyle Hidden -Command "' + $cmd + '"'
  $lnk.WindowStyle = 7
  $lnk.Description = 'Bravest local AI (llama.cpp)'
  $lnk.Save()
  return $shortcut
}

function Invoke-LlamaSetup($plan, $hw, [bool]$AssumeYes, [bool]$Autostart) {
  Write-Step 'Checking for llama.cpp (llama-server)'
  $exe = Find-LlamaServer
  if ($exe) { Write-Ok "Found: $exe" }
  else {
    if (-not (Confirm-Plan $AssumeYes 'Install llama.cpp now?')) { Write-Failure 'llama.cpp was not installed' @('Run this setup again when you are ready.'); return $false }
    try { $exe = Install-LlamaCpp $hw } catch { Write-Failure 'llama.cpp install failed' @("$($_.Exception.Message)", 'Try the default engine instead: run this setup without -Runtime llamacpp'); return $false }
    Write-Ok "Installed: $exe"
  }

  Write-Step "Starting llama-server on port $($script:LlamaPort)"
  $existing = Get-Process -Name 'llama-server' -ErrorAction SilentlyContinue
  if ($existing) { Write-Info 'Stopping the llama-server that was already running...'; $existing | Stop-Process -Force; Start-Sleep -Seconds 1 }
  if (Test-Url "$($script:LlamaUrl)/health" 2) {
    Write-Failure "Another program is already using port $($script:LlamaPort)" @('Close the other program that uses port 8080, then run this setup again.')
    return $false
  }
  $llamaArgs = Get-LlamaArgs $exe $plan.Hf
  if (-not (Test-Path $script:StateDir)) { New-Item -ItemType Directory -Path $script:StateDir -Force | Out-Null }
  $log = Join-Path $script:StateDir 'llama-server.log'
  $errLog = Join-Path $script:StateDir 'llama-server.err.log'
  Write-Info ("llama-server {0}" -f ($llamaArgs -join ' '))
  Write-Info "Log: $errLog"
  Start-Process -FilePath $exe -ArgumentList $llamaArgs -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $errLog | Out-Null
  Write-Info 'The first start downloads the model. This can take a few minutes.'
  if (-not (Wait-Url "$($script:LlamaUrl)/health" 1800 'downloading and loading the model')) {
    Write-Failure 'llama-server did not become ready' @("Look at the log: $errLog", 'Check your internet connection and free disk space, then run again.')
    return $false
  }
  Write-Ok 'llama-server is healthy.'
  $cors = Test-ExtensionOrigin "$($script:LlamaUrl)/health"
  if ($cors.Ok -and $cors.AllowOrigin) { Write-Ok "Browser extensions are allowed in (CORS: $($cors.AllowOrigin))." }
  elseif ($cors.Ok) { Write-Warn 'The server answered without a CORS header. If Bravest cannot connect, update llama.cpp.' }

  Write-Step 'Testing a real slop check'
  $body = @{
    messages = (Get-ClassifySample); temperature = 0; max_tokens = 64
    response_format = @{ type = 'json_object' }
    chat_template_kwargs = @{ enable_thinking = $false }
  }
  try {
    $null = Invoke-Json 'POST' "$($script:LlamaUrl)/v1/chat/completions" $body 300
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $resp = Invoke-Json 'POST' "$($script:LlamaUrl)/v1/chat/completions" $body 120
    $ms = $sw.ElapsedMilliseconds
    $verdict = $resp.choices[0].message.content | ConvertFrom-Json
    Write-Ok ("Model answered: isSlop={0}, confidence={1} in {2} ms" -f $verdict.isSlop, $verdict.confidence, $ms)
  } catch {
    Write-Failure 'The model did not answer correctly' @("Details: $($_.Exception.Message)", "Log: $errLog")
    return $false
  }

  if ($Autostart) {
    Write-Step 'Starting llama-server automatically when you sign in'
    $lnk = Register-LlamaAutostart $exe $llamaArgs
    Write-Ok "Added to Startup: $lnk"
  }

  Save-State @{ runtime = 'llamacpp'; model = $plan.Hf; llamaServer = $exe; autostart = [bool]$Autostart }
  Write-Ready "llama.cpp ($($script:LlamaUrl))" $plan.Hf ("{0} ms per item" -f $ms)
  return $true
}

function Remove-OllamaOriginsConfig {
  Write-Step 'Removing Bravest from OLLAMA_ORIGINS'
  $current = [Environment]::GetEnvironmentVariable('OLLAMA_ORIGINS', 'User')
  if (-not $current) { Write-Ok 'Nothing to remove.'; return }
  $rest = Remove-BravestOrigins $current
  if ($rest) {
    [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', $rest, 'User'); $env:OLLAMA_ORIGINS = $rest
    Write-Ok "Kept your other origins: $rest"
  } else {
    [Environment]::SetEnvironmentVariable('OLLAMA_ORIGINS', $null, 'User'); Remove-Item Env:OLLAMA_ORIGINS -ErrorAction SilentlyContinue
    Write-Ok 'OLLAMA_ORIGINS removed.'
  }
}

function Remove-LlamaConfig {
  Write-Step 'Removing the llama.cpp autostart'
  $shortcut = Get-StartupShortcut
  if (Test-Path $shortcut) { Remove-Item $shortcut -Force; Write-Ok 'Startup shortcut removed.' } else { Write-Ok 'No autostart found.' }
  Get-Process -Name 'llama-server' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  $bundled = Join-Path $script:StateDir 'llama.cpp'
  if (Test-Path $bundled) { Remove-Item $bundled -Recurse -Force; Write-Ok 'Removed the llama.cpp copy Bravest downloaded.' }
}

function Remove-BravestModels([string[]]$Targets, [string]$OllamaExe, [bool]$AssumeYes) {
  Write-Step 'Removing downloaded model(s)'
  foreach ($m in $Targets) {
    if ($m -match '/') {
      $stem = (($m -split '/')[1] -split ':')[0] -replace '-GGUF$', ''
      $cache = Join-Path $env:LOCALAPPDATA 'llama.cpp'
      $files = @(Get-ChildItem $cache -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "*$stem*" })
      if ($files.Count -eq 0) { Write-Info "No cached files for $m in $cache"; continue }
      if (Confirm-Plan $AssumeYes ("Delete {0} cached file(s) for {1}?" -f $files.Count, $m)) { $files | Remove-Item -Force; Write-Ok "Deleted $m" }
    } elseif ($OllamaExe -and (Test-OllamaHasModel $m)) {
      if (Confirm-Plan $AssumeYes "Delete Ollama model $m ?") { & $OllamaExe rm $m | Out-Host; Write-Ok "Deleted $m" }
    }
  }
}

function Invoke-Uninstall([bool]$AlsoModel, [bool]$AssumeYes, [string]$ModelOverride) {
  $state = Read-State
  Remove-OllamaOriginsConfig
  $exe = Find-OllamaExe
  if ($exe -and (Get-Process -Name 'ollama app', 'ollama' -ErrorAction SilentlyContinue)) {
    Write-Info 'Restarting Ollama so the change takes effect...'
    Restart-Ollama $exe
  }
  Remove-LlamaConfig
  if ($AlsoModel) {
    if ($ModelOverride) { $targets = @($ModelOverride) }
    elseif ($state -and $state.model) { $targets = @($state.model) }
    else { $targets = @($script:Tiers.Values | ForEach-Object { $_.Ollama }) }
    Remove-BravestModels $targets $exe $AssumeYes
  }
  if (Test-Path $script:StateFile) { Remove-Item $script:StateFile -Force }
  Write-Host ''
  Write-Host '  Done. Ollama itself is still installed; remove it from Settings > Apps if you want.' -ForegroundColor Green
}

function Write-HardwareReport($hw) {
  Write-Info ("Windows  : {0} ({1})" -f $hw.Os, $hw.Arch)
  Write-Info ("CPU      : {0}" -f $hw.Cpu)
  Write-Info ("Memory   : {0} GB" -f $hw.RamGB)
  if ($hw.Dedicated) { Write-Info ("GPU      : {0} ({1} GB VRAM)" -f $hw.GpuName, $hw.VramGB) } else { Write-Info ("GPU      : {0}" -f $hw.GpuName) }
  Write-Info ("Free disk: {0} GB" -f $hw.FreeDiskGB)
}

function Write-PlanReport($plan, [string]$Runtime, $hw) {
  if ($Runtime -eq 'llamacpp') {
    Write-Info ("Engine  : llama.cpp llama-server on {0}" -f $script:LlamaUrl)
    Write-Info ("Model   : {0}  [{1}: {2}]" -f $plan.Hf, $plan.Tier, $plan.Why)
  } else {
    Write-Info ("Engine  : Ollama on {0}" -f $script:OllamaUrl)
    Write-Info ("Model   : {0}  [{1}: {2}]" -f $plan.Model, $plan.Tier, $plan.Why)
    Write-Info ("Allow   : {0}" -f ($script:BravestOrigins -join ', '))
  }
  if ($plan.SizeGB -gt 0) { Write-Info ("Download: about {0} GB, one time. Everything runs on this PC." -f $plan.SizeGB) }
  else { Write-Info 'Download: size depends on the model you chose. Everything runs on this PC.' }
  if ($hw.FreeDiskGB -gt 0 -and $hw.FreeDiskGB -lt ($plan.SizeGB + 2)) { Write-Warn ("Low disk space: {0} GB free." -f $hw.FreeDiskGB) }
  if ($hw.RamGB -gt 0 -and $hw.RamGB -lt 4) { Write-Warn 'Less than 4 GB of memory: local AI may be slow. Bravest works fine without it.' }
}

function Invoke-BravestSetup {
  param([string]$Runtime, [string]$Model, [bool]$Vision, [bool]$Yes, [bool]$DryRun, [bool]$Uninstall, [bool]$RemoveModel, [bool]$NoAutostart, [bool]$Help)
  $ErrorActionPreference = 'Stop'
  if ($Help) { Show-Usage; return 0 }

  if (-not $Runtime -and $env:BRAVEST_RUNTIME) { $Runtime = $env:BRAVEST_RUNTIME }
  if (-not $Model -and $env:BRAVEST_MODEL) { $Model = $env:BRAVEST_MODEL }
  if (Test-Truthy $env:BRAVEST_VISION) { $Vision = $true }
  if (Test-Truthy $env:BRAVEST_YES) { $Yes = $true }
  if (Test-Truthy $env:BRAVEST_DRYRUN) { $DryRun = $true }
  if (Test-Truthy $env:BRAVEST_UNINSTALL) { $Uninstall = $true }
  if (Test-Truthy $env:BRAVEST_REMOVE_MODEL) { $RemoveModel = $true }
  if (-not $Runtime) { $Runtime = 'ollama' }
  $Runtime = $Runtime.ToLowerInvariant() -replace '[^a-z]', ''
  if ($Runtime -notin @('ollama', 'llamacpp')) { Write-Bad "Unknown engine '$Runtime'. Use ollama or llamacpp."; return 1 }

  Write-Banner
  if ($Uninstall) {
    if ($DryRun) { Write-Info 'Dry run: would remove Bravest from OLLAMA_ORIGINS, the llama.cpp autostart, and (with -RemoveModel) the model.'; Write-Host 'DRYRUN'; return 0 }
    if (-not (Confirm-Plan $Yes 'Remove the Bravest local AI configuration?')) { return 2 }
    $null = Invoke-Uninstall $RemoveModel $Yes $Model
    return 0
  }

  Write-Step 'Looking at your computer'
  $hw = Get-Hardware
  Write-HardwareReport $hw

  $tier = $script:Tiers[(Select-Tier $hw $Vision)]
  $plan = [pscustomobject]@{ Tier = $tier.Name; Model = $tier.Ollama; Hf = $tier.Hf; SizeGB = $tier.SizeGB; Why = $tier.Why }
  if ($Model) {
    if ($Runtime -eq 'llamacpp') { $plan.Hf = $Model } else { $plan.Model = $Model }
    $plan.Tier = 'Custom'; $plan.Why = 'you chose this model'; $plan.SizeGB = 0
    foreach ($t in $script:Tiers.Values) { if ($t.Ollama -eq $Model -or $t.Hf -eq $Model) { $plan.SizeGB = $t.SizeGB } }
  }
  if ($Runtime -eq 'llamacpp' -and $plan.Hf -notmatch '/') {
    Write-Bad "For llama.cpp, -Model must be a Hugging Face repo like ggml-org/Qwen3-1.7B-GGUF:Q4_K_M (got '$($plan.Hf)')."
    return 1
  }

  Write-Step 'The plan'
  Write-PlanReport $plan $Runtime $hw

  if ($DryRun) {
    Write-Host ''
    Write-Host '  Dry run: nothing was changed.' -ForegroundColor Yellow
    Write-Host 'DRYRUN'
    return 0
  }
  if (-not (Confirm-Plan $Yes 'Go ahead?')) { Write-Info 'Cancelled. Nothing was changed.'; return 2 }

  try {
    if ($Runtime -eq 'llamacpp') { $ok = Invoke-LlamaSetup $plan $hw $Yes (-not $NoAutostart) }
    else { $ok = Invoke-OllamaSetup $plan $Yes }
  } catch {
    Write-Failure 'Setup stopped because of an error' @("$($_.Exception.Message)", 'Run this setup again; it picks up where it left off.')
    return 1
  }
  if ($ok) { return 0 }
  return 1
}

$bravestExit = Invoke-BravestSetup -Runtime $Runtime -Model $Model -Vision $Vision.IsPresent -Yes $Yes.IsPresent -DryRun $DryRun.IsPresent -Uninstall $Uninstall.IsPresent -RemoveModel $RemoveModel.IsPresent -NoAutostart $NoAutostart.IsPresent -Help $Help.IsPresent
if ($PSCommandPath) { exit $bravestExit }
