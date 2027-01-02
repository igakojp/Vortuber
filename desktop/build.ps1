# Makes dist\VorTuber-Setup.exe, and app.json, which tells the app about it. Needs Node.js and internet.
# GitHub runs this after a push that changes what is inside the .exe (.github\workflows\app.yml). Run it yourself to try things out.
param([string]$Version)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$work = Join-Path $env:TEMP 'vortuber-build' # not in the project, because it gets big
New-Item -ItemType Directory -Force $work | Out-Null
Copy-Item "$PSScriptRoot\*" $work -Force -Include main.js, updater.js, package.json, icon.png

if ($Version) {
  $package = [IO.File]::ReadAllText("$work\package.json") -replace '"version": "[^"]*"', "`"version`": `"$Version`""
  [IO.File]::WriteAllText("$work\package.json", $package)
} else { $Version = (Get-Content "$work\package.json" -Raw | ConvertFrom-Json).version }

# The version that comes with the .exe
$app = Join-Path $work 'vortuber'
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
New-Item -ItemType Directory "$app\desktop" | Out-Null
Copy-Item "$root\server.js", "$root\keys.ps1" $app
Copy-Item "$root\public" $app -Recurse
Copy-Item "$PSScriptRoot\app.js", "$PSScriptRoot\icon.png" "$app\desktop"
# The newest commit on GitHub this copy is based on. The .exe updates as soon as there is another one.
$ref = Join-Path $root '.git\refs\remotes\origin\main'
if ($env:GITHUB_SHA) { $commit = $env:GITHUB_SHA }
elseif (Test-Path $ref) { $commit = (Get-Content $ref -Raw).Trim() }
else { $commit = ((Get-Content "$root\.git\packed-refs") -match ' refs/remotes/origin/main$' | Select-Object -First 1) -replace ' .*' }
$built = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() # the app takes an .exe that is newer than its own
$info = @{ commit = $commit; id = [guid]::NewGuid().ToString(); built = $built } | ConvertTo-Json
[IO.File]::WriteAllText("$app\build.json", $info) # without a byte order mark

Push-Location $work
try {
  npm.cmd install --no-audit --no-fund
  if ($LASTEXITCODE) { throw 'npm install failed' }
  npx.cmd electron-builder --win
  if ($LASTEXITCODE) { throw 'Making the .exe failed' }
} finally { Pop-Location }
New-Item -ItemType Directory -Force "$root\dist" | Out-Null
Copy-Item "$work\dist\VorTuber-Setup.exe" "$root\dist" -Force
$sum = (Get-FileHash "$root\dist\VorTuber-Setup.exe" -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$root\dist\app.json", (@{ version = $Version; built = $built; sha256 = $sum } | ConvertTo-Json))
"Done: $root\dist\VorTuber-Setup.exe"
