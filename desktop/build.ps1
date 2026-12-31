# Makes dist\VorTuber-Setup.exe. Needs Node.js and internet.
# You only need this after changing main.js, updater.js, package.json or the icon in this folder. The rest updates from GitHub.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$work = Join-Path $env:TEMP 'vortuber-build' # not in the project, because it gets big
New-Item -ItemType Directory -Force $work | Out-Null
Copy-Item "$PSScriptRoot\*" $work -Force -Include main.js, updater.js, package.json, icon.png

# The version that comes with the .exe
$app = Join-Path $work 'vortuber'
if (Test-Path $app) { Remove-Item $app -Recurse -Force }
New-Item -ItemType Directory "$app\desktop" | Out-Null
Copy-Item "$root\server.js", "$root\keys.ps1" $app
Copy-Item "$root\public" $app -Recurse
Copy-Item "$PSScriptRoot\app.js", "$PSScriptRoot\icon.png" "$app\desktop"
# The newest commit on GitHub this copy is based on. The .exe updates as soon as there is another one.
$ref = Join-Path $root '.git\refs\remotes\origin\main'
if (Test-Path $ref) { $commit = (Get-Content $ref -Raw).Trim() }
else { $commit = ((Get-Content "$root\.git\packed-refs") -match ' refs/remotes/origin/main$' | Select-Object -First 1) -replace ' .*' }
$info = @{ commit = $commit; id = [guid]::NewGuid().ToString() } | ConvertTo-Json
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
"Done: $root\dist\VorTuber-Setup.exe"
