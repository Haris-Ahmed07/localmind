# Offline voice chat. Downloads whisper.cpp (speech to text), a whisper model and Piper (text to speech) into .\voice,
# then sets the paths in .env.
#   -Model base|small  Whisper model. base is about 150 MB, small is about 480 MB. Both are multilingual.
#   -Gpu               Use the CUDA 12 build of whisper.cpp and let it use the GPU. The default is the CPU build.
#   -Voice NAME        Piper voice, for example en_US-amy-medium. The default is en_US-lessac-medium.
param(
    [ValidateSet('base', 'small')][string]$Model = 'base',
    [switch]$Gpu,
    [ValidatePattern('^[a-z]{2}_[A-Z]{2}-[a-z0-9_]+-(x_low|low|medium|high)$')][string]$Voice = 'en_US-lessac-medium'
)
$ErrorActionPreference = 'Stop'
# The progress bar makes downloads in Windows PowerShell 5 very slow.
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$headers = @{ 'User-Agent' = 'ai-server-setup' }
$voiceDir = Join-Path $root 'voice'
$temp = Join-Path $env:TEMP 'ai-server-voice'
New-Item -ItemType Directory -Force -Path $voiceDir, $temp | Out-Null

# CPU build by default, so whisper does not take VRAM from the LLM.
$cpuPattern = '^whisper-bin-x64\.zip$'
$gpuPattern = '^whisper-(bin-win-cuda-12\.\d+(\.\d+)?-x64|cublas-12\.\d+(\.\d+)?-bin-x64)\.zip$'
$whisperPattern = if ($Gpu) { $gpuPattern } else { $cpuPattern }

function Get-Sha256($file) { (Get-FileHash -Path $file -Algorithm SHA256).Hash.ToLowerInvariant() }

# Downloads a file. When an expected SHA-256 is known, a wrong file is deleted and the script stops.
function Get-File($url, $out, $sha256, $label) {
    if ($sha256 -and (Test-Path $out) -and ((Get-Sha256 $out) -eq $sha256)) {
        Write-Host "$label is already here and its SHA-256 is correct."
        return
    }
    Write-Host "Downloading $label..."
    Invoke-WebRequest -Uri $url -OutFile $out -Headers $headers
    if ($sha256) {
        $actual = Get-Sha256 $out
        if ($actual -ne $sha256) {
            Remove-Item $out -Force
            throw "SHA-256 mismatch for $label. Expected $sha256, got $actual."
        }
        Write-Host "SHA-256 is correct for $label."
    } else {
        Write-Warning "The source gave no SHA-256 for $label. The file was not checked."
    }
}

function Get-DigestOf($asset) {
    if ($asset.digest -match '^sha256:([0-9a-fA-F]{64})$') { return $Matches[1].ToLowerInvariant() }
    return $null
}

# Hugging Face lists the SHA-256 of each large file in its tree API.
function Get-HuggingFaceSha($repo, $folder, $fileName) {
    $uri = "https://huggingface.co/api/models/$repo/tree/main"
    if ($folder) { $uri = "$uri/$folder" }
    $entry = Invoke-RestMethod -Uri $uri -Headers $headers | Where-Object { $_.path -eq $(if ($folder) { "$folder/$fileName" } else { $fileName }) } | Select-Object -First 1
    if ($entry -and $entry.lfs -and $entry.lfs.oid) { return $entry.lfs.oid.ToLowerInvariant() }
    return $null
}

# --- whisper.cpp ---------------------------------------------------------------------------------
Write-Host 'Reading the whisper.cpp releases...'
$whisperAsset = $null
$whisperTag = $null
# The newest tags can be source-only. Search the recent releases for one with Windows files.
foreach ($release in (Invoke-RestMethod -Uri 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=20' -Headers $headers)) {
    $match = $release.assets | Where-Object { $_.name -match $whisperPattern } | Select-Object -First 1
    if ($match) { $whisperAsset = $match; $whisperTag = $release.tag_name; break }
}
if (-not $whisperAsset) { throw 'No Windows x64 whisper.cpp release was found.' }
Write-Host "Release: $whisperTag"
Write-Host "Chosen:  $($whisperAsset.name)"

$whisperDir = Join-Path $voiceDir 'whisper'
$whisperZip = Join-Path $temp $whisperAsset.name
Get-File $whisperAsset.browser_download_url $whisperZip (Get-DigestOf $whisperAsset) $whisperAsset.name
# A new build replaces the old one, so a CPU build and a CUDA build never mix their DLL files.
if (Test-Path $whisperDir) { Remove-Item $whisperDir -Recurse -Force }
Expand-Archive -Path $whisperZip -DestinationPath $whisperDir -Force
Remove-Item $whisperZip
$whisperServer = Get-ChildItem -Path $whisperDir -Recurse -Filter 'whisper-server.exe' | Select-Object -First 1
if (-not $whisperServer) { throw 'whisper-server.exe was not found after extraction.' }

# --- whisper model (multilingual, so English and Urdu both work) -----------------------------------
$modelsDir = Join-Path $voiceDir 'models'
New-Item -ItemType Directory -Force -Path $modelsDir | Out-Null
$modelName = "ggml-$Model.bin"
$modelFile = Join-Path $modelsDir $modelName
Get-File "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$modelName" $modelFile (Get-HuggingFaceSha 'ggerganov/whisper.cpp' $null $modelName) $modelName

# --- Piper -----------------------------------------------------------------------------------------
Write-Host 'Reading the latest Piper release...'
$piperRelease = Invoke-RestMethod -Uri 'https://api.github.com/repos/rhasspy/piper/releases/latest' -Headers $headers
$piperAsset = $piperRelease.assets | Where-Object { $_.name -eq 'piper_windows_amd64.zip' } | Select-Object -First 1
if (-not $piperAsset) { throw 'piper_windows_amd64.zip was not found in the latest Piper release.' }
Write-Host "Release: $($piperRelease.tag_name)"
$piperDir = Join-Path $voiceDir 'piper'
$piperZip = Join-Path $temp $piperAsset.name
Get-File $piperAsset.browser_download_url $piperZip (Get-DigestOf $piperAsset) $piperAsset.name
New-Item -ItemType Directory -Force -Path $piperDir | Out-Null
Expand-Archive -Path $piperZip -DestinationPath $piperDir -Force
Remove-Item $piperZip
$piperExe = Get-ChildItem -Path $piperDir -Recurse -Filter 'piper.exe' | Select-Object -First 1
if (-not $piperExe) { throw 'piper.exe was not found after extraction.' }

# --- Piper voice -------------------------------------------------------------------------------------
$parts = $Voice -split '-'
$language = $parts[0]
$voiceFolder = "$($language.Substring(0, 2))/$language/$($parts[1])/$($parts[2])"
$voicesDir = Join-Path $piperDir 'voices'
New-Item -ItemType Directory -Force -Path $voicesDir | Out-Null
$voiceFile = Join-Path $voicesDir "$Voice.onnx"
$voiceBase = "https://huggingface.co/rhasspy/piper-voices/resolve/main/$voiceFolder"
Get-File "$voiceBase/$Voice.onnx" $voiceFile (Get-HuggingFaceSha 'rhasspy/piper-voices' $voiceFolder "$Voice.onnx") "$Voice.onnx"
# Piper reads this file next to the .onnx file.
Get-File "$voiceBase/$Voice.onnx.json" "$voiceFile.json" (Get-HuggingFaceSha 'rhasspy/piper-voices' $voiceFolder "$Voice.onnx.json") "$Voice.onnx.json"

# --- .env ----------------------------------------------------------------------------------------------
function Get-Relative($file) { $file.Substring($root.Length + 1) }
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $root '.env.example') $envFile }
$lines = @(Get-Content $envFile -Encoding UTF8)
function Set-EnvValue($name, $value) {
    $entry = "$name=$value"
    if ($script:lines -match "^$name=") {
        $script:lines = $script:lines -replace "^$name=.*$", $entry
    } else {
        $script:lines += $entry
    }
}
Set-EnvValue 'WHISPER_SERVER_PATH' (Get-Relative $whisperServer.FullName)
Set-EnvValue 'WHISPER_MODEL_PATH' (Get-Relative $modelFile)
Set-EnvValue 'WHISPER_USE_GPU' $(if ($Gpu) { 'true' } else { 'false' })
Set-EnvValue 'PIPER_PATH' (Get-Relative $piperExe.FullName)
Set-EnvValue 'PIPER_VOICE_PATH' (Get-Relative $voiceFile)
# UTF-8 without BOM, because Set-Content in Windows PowerShell 5 can add a BOM that breaks the first .env key.
[IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding $false))

$gitignore = Join-Path $root '.gitignore'
if (-not (Select-String -Path $gitignore -Pattern '^/voice/$' -Quiet)) { Add-Content -Path $gitignore -Value '/voice/' }

Write-Host ''
Write-Host 'Done. The .env file has the voice paths.'
Write-Host "Whisper: $(Get-Relative $whisperServer.FullName) ($(if ($Gpu) { 'GPU' } else { 'CPU' }), model $Model)"
Write-Host "Piper:   $(Get-Relative $piperExe.FullName) (voice $Voice)"
Write-Host 'Restart LocalMind, then use the mic button in the Chat.'
