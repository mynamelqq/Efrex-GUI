$ErrorActionPreference = 'Stop'

$appDirectory = Join-Path $PSScriptRoot 'release\unpacked\win-unpacked'
$worker = Join-Path $appDirectory 'resources\agent-worker\desktop-worker.exe'
$archive = Join-Path $PSScriptRoot 'release\Efrex-Code-Windows-x64.zip'

if (-not (Test-Path -LiteralPath $worker -PathType Leaf)) {
  throw "Compiled desktop worker is missing: $worker"
}

Compress-Archive -LiteralPath $appDirectory -DestinationPath $archive -CompressionLevel Optimal -Force
Write-Output "Portable package: $archive"
