$ErrorActionPreference = "Stop"

$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..")
Set-Location $Root

$VersionLine = Select-String -Path "Cargo.toml" -Pattern '^version = "(.+)"' | Select-Object -First 1
$Version = $VersionLine.Matches[0].Groups[1].Value
$Dist = Join-Path $Root "dist"
$Stage = Join-Path $Dist "SpineLab-windows-x64"
$Zip = Join-Path $Dist "SpineLab-$Version-windows-x64.zip"
$Setup = Join-Path $Dist "SpineLab-$Version-windows-x64-setup.exe"
$WebView2Dir = Join-Path $Root ".cache\windows"
$WebView2 = Join-Path $WebView2Dir "MicrosoftEdgeWebView2Setup.exe"
$VCRedist = Join-Path $WebView2Dir "VC_redist.x64.exe"
$Rcedit = Join-Path $WebView2Dir "rcedit-x64.exe"

function Find-Makensis {
    $Command = Get-Command "makensis.exe" -ErrorAction SilentlyContinue
    if ($Command) {
        return $Command.Source
    }

    $Candidates = @()
    $ProgramFilesX86 = [Environment]::GetFolderPath("ProgramFilesX86")
    if ($ProgramFilesX86) {
        $Candidates += Join-Path $ProgramFilesX86 "NSIS\makensis.exe"
    }
    if ($env:ProgramFiles) {
        $Candidates += Join-Path $env:ProgramFiles "NSIS\makensis.exe"
    }
    foreach ($Candidate in $Candidates) {
        if (Test-Path $Candidate) {
            return $Candidate
        }
    }
    return $null
}

if ($env:SPINE_LAB_SKIP_BUILD -ne "1") {
    cargo build --release --locked
}

$Exe = Join-Path $Root "target\release\spine-lab.exe"
if (-not (Test-Path $Exe)) {
    throw "Windows executable not found: $Exe"
}

$Makensis = Find-Makensis
if (-not $Makensis) {
    throw "NSIS makensis.exe was not found. Install NSIS 3.x, for example: choco install nsis -y"
}

New-Item -ItemType Directory -Force -Path $Dist, $WebView2Dir | Out-Null
if (-not (Test-Path $WebView2)) {
    Write-Output "Downloading Microsoft Edge WebView2 Evergreen Bootstrapper..."
    Invoke-WebRequest -UseBasicParsing `
        -Uri "https://go.microsoft.com/fwlink/p/?LinkId=2124703" `
        -OutFile $WebView2
}
if (-not (Test-Path $VCRedist)) {
    Write-Output "Downloading Microsoft Visual C++ 2015-2022 Redistributable..."
    Invoke-WebRequest -UseBasicParsing `
        -Uri "https://aka.ms/vs/17/release/vc_redist.x64.exe" `
        -OutFile $VCRedist
}
if (-not (Test-Path $Rcedit)) {
    Write-Output "Downloading rcedit..."
    Invoke-WebRequest -UseBasicParsing `
        -Uri "https://github.com/electron/rcedit/releases/download/v2.0.0/rcedit-x64.exe" `
        -OutFile $Rcedit
}

$Signature = Get-AuthenticodeSignature $WebView2
if ($Signature.Status -ne "Valid" -or $Signature.SignerCertificate.Subject -notmatch "Microsoft") {
    throw "The downloaded WebView2 bootstrapper does not have a valid Microsoft signature."
}
$Signature = Get-AuthenticodeSignature $VCRedist
if ($Signature.Status -ne "Valid" -or $Signature.SignerCertificate.Subject -notmatch "Microsoft") {
    throw "The downloaded VC++ redistributable does not have a valid Microsoft signature."
}
$RceditHash = (Get-FileHash -Algorithm SHA256 $Rcedit).Hash.ToLower()
if ($RceditHash -ne "3e7801db1a5edbec91b49a24a094aad776cb4515488ea5a4ca2289c400eade2a") {
    throw "The downloaded rcedit has an unexpected SHA-256: $RceditHash"
}

& $Rcedit $Exe "--set-icon" (Join-Path $Root "assets\icon.ico")
if ($LASTEXITCODE -ne 0) {
    Write-Warning "rcedit could not set the Windows executable icon; the installer and shortcuts still use assets\icon.ico."
}
& $Rcedit $Exe "--set-file-version" "${Version}.0"
& $Rcedit $Exe "--set-product-version" "${Version}.0"
& $Rcedit $Exe "--set-version-string" "ProductName" "Spine Lab"
& $Rcedit $Exe "--set-version-string" "FileDescription" "Spine Lab - Spine animation preview"
& $Rcedit $Exe "--set-version-string" "CompanyName" "Spine Lab"
if ($LASTEXITCODE -ne 0) {
    Write-Warning "rcedit could not set Windows executable version information."
}

if (Test-Path $Stage) {
    Remove-Item -Recurse -Force $Stage
}
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

Copy-Item $Exe (Join-Path $Stage "spine-lab.exe")
Copy-Item "assets\icon.ico" (Join-Path $Stage "icon.ico")
Copy-Item "packaging\windows\welcome.bmp" (Join-Path $Stage "welcome.bmp")
Copy-Item "packaging\windows\header.bmp" (Join-Path $Stage "header.bmp")
Copy-Item "packaging\windows\README.txt" (Join-Path $Stage "README.txt")
Copy-Item $WebView2 (Join-Path $Stage "MicrosoftEdgeWebView2Setup.exe")
Copy-Item $VCRedist (Join-Path $Stage "VC_redist.x64.exe")

Remove-Item $Setup -Force -ErrorAction SilentlyContinue
& $Makensis `
    "/INPUTCHARSET" "UTF8" `
    "/DAPP_VERSION=$Version" `
    "/DSTAGE_DIR=$Stage" `
    "/DOUTFILE=$Setup" `
    "packaging\windows\spine-lab.nsi"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Setup)) {
    throw "NSIS failed to build the Windows setup."
}

Remove-Item $Zip -Force -ErrorAction SilentlyContinue
Compress-Archive -Path (Join-Path $Stage "*") -DestinationPath $Zip -Force

$Hashes = @(
    (Get-FileHash -Algorithm SHA256 $Setup),
    (Get-FileHash -Algorithm SHA256 $Zip)
)
$Hashes |
    ForEach-Object { "$($_.Hash.ToLower())  $(Split-Path $_.Path -Leaf)" } |
    Set-Content -Encoding ASCII (Join-Path $Dist "SHA256SUMS-windows-x64.txt")

Write-Output $Stage
Write-Output $Setup
Write-Output $Zip
