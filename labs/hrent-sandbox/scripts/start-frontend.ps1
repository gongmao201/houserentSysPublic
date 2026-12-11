$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
Set-Location -LiteralPath $frontend

if (-not (Test-Path -LiteralPath (Join-Path $frontend 'node_modules'))) {
    Write-Host 'Installing frontend dependencies...' -ForegroundColor Cyan
    npm install
}

Write-Host 'Vite: http://127.0.0.1:5173/#/floorplan' -ForegroundColor Green
npm run dev -- --host 127.0.0.1 --port 5173
