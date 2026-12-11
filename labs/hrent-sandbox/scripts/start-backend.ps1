$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
Set-Location -LiteralPath $backend

$python = Join-Path $backend '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    Write-Host 'Creating virtual environment...' -ForegroundColor Cyan
    python -m venv .venv
    & $python -m pip install --upgrade pip
    & $python -m pip install -r requirements.txt
}

Write-Host 'FastAPI: http://127.0.0.1:8000  (docs: /docs)' -ForegroundColor Green
& $python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
