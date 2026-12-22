# Downloads llama.cpp (Windows x64, CUDA 12) into .\turbo\llama.cpp and sets LLAMACPP_SERVER_PATH in .env.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root
$headers = @{ 'User-Agent' = 'ai-server-setup' }
$binPattern = '^llama-.*-bin-win-cuda-(12\.\d+)-x64\.zip$'

function Find-Assets($release) {
    foreach ($asset in $release.assets) {
        if ($asset.name -match $binPattern) {
            $cuda = $Matches[1]
            $runtime = $release.assets | Where-Object { $_.name -eq "cudart-llama-bin-win-cuda-$cuda-x64.zip" } | Select-Object -First 1
            if ($runtime) { return @{ Bin = $asset; Runtime = $runtime; Tag = $release.tag_name } }
        }
    }
    return $null
}

Write-Host 'Reading the latest llama.cpp release...'
$found = Find-Assets (Invoke-RestMethod -Uri 'https://api.github.com/repos/ggml-org/llama.cpp/releases/latest' -Headers $headers)
if (-not $found) {
    # The "latest" release can be a tag without binaries. Search the newest releases instead.
    Write-Host 'The latest release has no matching files. Searching recent releases...'
    foreach ($release in (Invoke-RestMethod -Uri 'https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15' -Headers $headers)) {
        $found = Find-Assets $release
        if ($found) { break }
    }
}
if (-not $found) { throw 'No Windows x64 CUDA 12 release with a cudart file was found.' }

Write-Host "Release: $($found.Tag)"
Write-Host "Chosen:  $($found.Bin.name)"
Write-Host "Chosen:  $($found.Runtime.name)"

$target = Join-Path $root 'turbo\llama.cpp'
$temp = Join-Path $env:TEMP 'ai-server-turbo'
New-Item -ItemType Directory -Force -Path $target, $temp | Out-Null
foreach ($asset in @($found.Bin, $found.Runtime)) {
    $zip = Join-Path $temp $asset.name
    Write-Host "Downloading $($asset.name)..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -Headers $headers
    if ($asset.digest -match '^sha256:([0-9a-fA-F]{64})$') {
        $actual = (Get-FileHash -Path $zip -Algorithm SHA256).Hash
        if ($actual -ne $Matches[1]) {
            Remove-Item $zip -Force
            throw "SHA-256 mismatch for $($asset.name). Expected $($Matches[1]), got $actual."
        }
        Write-Host "SHA-256 is correct for $($asset.name)."
    } else {
        Write-Warning "GitHub gave no SHA-256 digest for $($asset.name). The file was not checked."
    }
    Expand-Archive -Path $zip -DestinationPath $target -Force
    Remove-Item $zip
}

$server = Get-ChildItem -Path $target -Recurse -Filter 'llama-server.exe' | Select-Object -First 1
if (-not $server) { throw 'llama-server.exe was not found after extraction.' }
$relative = $server.FullName.Substring($root.Length + 1)

$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { Copy-Item (Join-Path $root '.env.example') $envFile }
$lines = @(Get-Content $envFile -Encoding UTF8)
$entry = "LLAMACPP_SERVER_PATH=$relative"
if ($lines -match '^LLAMACPP_SERVER_PATH=') {
    $lines = $lines -replace '^LLAMACPP_SERVER_PATH=.*$', $entry
} else {
    $lines += $entry
}
# UTF-8 without BOM, because Set-Content in Windows PowerShell 5 can add a BOM that breaks the first .env key.
[IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding $false))

$gitignore = Join-Path $root '.gitignore'
if (-not (Select-String -Path $gitignore -Pattern '^turbo/$' -Quiet)) { Add-Content -Path $gitignore -Value 'turbo/' }

Write-Host ''
Write-Host "Done. LLAMACPP_SERVER_PATH=$relative"
Write-Host 'Restart LocalMind, then open the Turbo tab.'
