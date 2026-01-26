# PowerShell script to start development servers with logs in current terminal
# Usage: .\start-dev-foreground.ps1

Write-Host "🚀 Starting Portfolio Navigator Wizard (Foreground Mode)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "Logs will appear in this terminal" -ForegroundColor Yellow
Write-Host "Press Ctrl+C to stop all services" -ForegroundColor Yellow
Write-Host ""

# Function to handle cleanup
function Cleanup {
    Write-Host ""
    Write-Host "🛑 Stopping services..." -ForegroundColor Red
    if ($backendJob) { Stop-Job $backendJob -ErrorAction SilentlyContinue }
    if ($frontendJob) { Stop-Job $frontendJob -ErrorAction SilentlyContinue }
    exit
}

# Set up trap for Ctrl+C
$null = Register-ObjectEvent -InputObject ([Console]::TreatControlCAsInput) -EventName "CancelKeyPressed" -Action { Cleanup }

try {
    # Start Redis
    Write-Host "🔄 Ensuring Redis is running..." -ForegroundColor Yellow
    & ".\start-redis.ps1"

    # Check Redis status
    Write-Host "🔍 Checking Redis status..." -ForegroundColor Yellow
    $redisCheck = & ".\backend\venv\Scripts\python.exe" -c "
from utils.redis_first_data_service import RedisFirstDataService
service = RedisFirstDataService()
try:
    status = service.get_health_metrics()
    print(f'Redis Status: {status.get(\"redis_status\", \"unknown\")}')
except:
    print('Redis check skipped')
"
    Write-Host $redisCheck

    # Import check
    Write-Host "🔍 Checking backend imports..." -ForegroundColor Yellow
    & ".\backend\venv\Scripts\python.exe" -c "import importlib; importlib.import_module('routers.portfolio')" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "❌ Backend import failed!" -ForegroundColor Red
        exit 1
    }

    Write-Host "✅ Backend ready" -ForegroundColor Green

    # Start backend in background job
    Write-Host "🚀 Starting backend server..." -ForegroundColor Green
    $backendScript = {
        param($workingDir)
        Set-Location "$workingDir\backend"
        $env:PYTHONPATH = "$workingDir\backend"
        $env:FAST_STARTUP = "true"
        & "$workingDir\backend\venv\Scripts\python.exe" -m uvicorn main:app --host 127.0.0.1 --port 8000 --log-level info
    }

    $backendJob = Start-Job -ScriptBlock $backendScript -ArgumentList (Get-Location)

    # Wait a bit for backend to start
    Start-Sleep -Seconds 3

    # Check if backend is running
    try {
        $response = Invoke-WebRequest -Uri "http://localhost:8000/health" -TimeoutSec 5 -ErrorAction Stop
        Write-Host "✅ Backend server ready at http://localhost:8000" -ForegroundColor Green
    } catch {
        Write-Host "⚠️  Backend may still be starting..." -ForegroundColor Yellow
    }

    # Start frontend in background job
    Write-Host "🚀 Starting frontend server..." -ForegroundColor Green
    $frontendScript = {
        param($workingDir)
        Set-Location "$workingDir\frontend"
        & npm run dev
    }

    $frontendJob = Start-Job -ScriptBlock $frontendScript -ArgumentList (Get-Location)

    Write-Host ""
    Write-Host "🎉 Services started!" -ForegroundColor Green
    Write-Host "Backend: http://localhost:8000" -ForegroundColor Cyan
    Write-Host "Frontend: http://localhost:8080" -ForegroundColor Cyan
    Write-Host "Press Ctrl+C to stop all services" -ForegroundColor Yellow
    Write-Host ""

    # Monitor jobs and display output
    while ($true) {
        # Check if jobs are still running
        if ($backendJob.State -ne "Running" -and $backendJob.State -ne "NotStarted") {
            Write-Host "⚠️  Backend job stopped" -ForegroundColor Yellow
        }
        if ($frontendJob.State -ne "Running" -and $frontendJob.State -ne "NotStarted") {
            Write-Host "⚠️  Frontend job stopped" -ForegroundColor Yellow
        }

        # Display any output from jobs
        $backendOutput = Receive-Job $backendJob -ErrorAction SilentlyContinue
        if ($backendOutput) {
            foreach ($line in $backendOutput) {
                Write-Host "[BACKEND] $line" -ForegroundColor Blue
            }
        }

        $frontendOutput = Receive-Job $frontendJob -ErrorAction SilentlyContinue
        if ($frontendOutput) {
            foreach ($line in $frontendOutput) {
                Write-Host "[FRONTEND] $line" -ForegroundColor Green
            }
        }

        Start-Sleep -Milliseconds 500
    }

} finally {
    Cleanup
}