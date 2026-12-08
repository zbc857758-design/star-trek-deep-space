$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root 'dist'
$package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$stage = Join-Path $dist 'portable-stage\win-unpacked'
$exe = Join-Path $stage ($package.productName + '.exe')
$archives = Join-Path $dist ('Deep-Space-P1-' + $package.version + '-win-x64-portable.zip')
$appMain = Join-Path $stage 'resources\app\src\main\main.js'
if (!(Test-Path -LiteralPath $exe -PathType Leaf) -or
    !(Test-Path -LiteralPath $appMain -PathType Leaf)) {
  throw 'Expected Windows executable or packed application is missing.'
}
# Stage into a fresh directory so repeated builds never include stale saves.
$temp = Join-Path $dist ('portable-' + [Guid]::NewGuid().ToString('N'))
$folder = Join-Path $temp 'Deep Space P1'
try {
  New-Item -ItemType Directory -Path $temp | Out-Null
  Copy-Item -LiteralPath $stage -Destination $folder -Recurse
  New-Item -ItemType File -Path (Join-Path $folder 'portable.flag') | Out-Null
  $data = Join-Path $folder 'PortableData'
  $ships = Join-Path $data 'ships'
  New-Item -ItemType Directory -Path $ships -Force | Out-Null
  # Deliberately leave ships empty; user-owned models are imported after installation.
  $media = Get-ChildItem -LiteralPath $folder -Recurse -File | Where-Object { $_.Extension -in '.glb','.gltf','.fbx','.stl','.obj','.mp3','.wav','.jpg','.jpeg' -or $_.FullName -like '*\resources\app\assets\*' }
  if ($media) { throw ('Bundled media is not permitted: ' + ($media.FullName -join ', ')) }
  $temporaryZip = Join-Path $temp 'portable.zip'
  Compress-Archive -LiteralPath $folder -DestinationPath $temporaryZip -CompressionLevel Fastest
  Move-Item -LiteralPath $temporaryZip -Destination $archives -Force
  Write-Output $archives
} finally {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}
