# TRI · Precio, stock y promociones cada hora en Amazon.es, PcComponentes, El Corte Inglés, MediaMarkt y Leroy Merlin,
# desde un ordenador con Windows en España (estas tiendas bloquean los servidores en la nube).
#
# Instalación (una vez por ordenador; se puede repetir igual en otro PC):
#   1. Instala Python 3.11+ (marca "Add python.exe to PATH") y Git.
#   2. git clone https://github.com/JaviGN13/tri.git ; cd tri
#   3. powershell -ExecutionPolicy Bypass -File tools\price_monitor_windows.ps1
#
# Qué hace:
#   - Crea .venv e instala TRI + Playwright. Usa Microsoft Edge, que ya viene con Windows.
#   - Pide la cadena de conexión de Supabase (Session pooler) si no está en .env. Los datos nunca van al repositorio.
#   - Lee 4 fichas de prueba con la ventana visible.
#   - Programa la tarea "TRI Precios (PC)": cada hora, 45 minutos de lectura pausada, solo con la sesión iniciada.
# Quitar la tarea:  Unregister-ScheduledTask -TaskName "TRI Precios (PC)" -Confirm:$false
param(
    [int]$Minutes = 45,
    [switch]$SkipTest
)
$ErrorActionPreference = "Stop"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $Repo

if (-not (Get-Command py -ErrorAction SilentlyContinue) -and -not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "Python 3.11+ no está instalado. Instálalo desde https://www.python.org/downloads/ (marca 'Add python.exe to PATH')."
}
$Py = if (Get-Command py -ErrorAction SilentlyContinue) { "py" } else { "python" }
if (-not (Test-Path ".venv\Scripts\python.exe")) {
    Write-Host "Creando entorno virtual .venv ..."
    & $Py -m venv .venv
}
$VPy = Join-Path $Repo ".venv\Scripts\python.exe"
& $VPy -m pip install --quiet --upgrade pip
& $VPy -m pip install --quiet -r requirements.txt -r requirements-browser.txt
$Channel = "msedge"

$EnvFile = Join-Path $Repo ".env"
if (-not (Test-Path $EnvFile) -or -not (Select-String -Path $EnvFile -Pattern "^TRI_DATABASE_URL=" -Quiet)) {
    Write-Host ""
    Write-Host "Falta TRI_DATABASE_URL en .env (cadena 'Session pooler' de Supabase: Project Settings > Database)."
    $Url = Read-Host "Pega aquí la cadena de conexión (no se muestra en ningún registro)" -AsSecureString
    $Plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($Url))
    Add-Content -Path $EnvFile -Value "TRI_DATABASE_URL=$Plain" -Encoding UTF8
}
& $VPy -m tri.cli db-check
if ($LASTEXITCODE -ne 0) { throw "No se pudo conectar con Supabase. Revisa TRI_DATABASE_URL en .env." }

if (-not $SkipTest) {
    Write-Host "Prueba: 4 fichas (una por tienda) con la ventana visible ..."
    & $VPy -m tri.cli monitor-prices-pc --max-pages 4 --headed --channel $Channel --minutes 10
}

New-Item -ItemType Directory -Force -Path (Join-Path $Repo "data") | Out-Null
$Log = Join-Path $Repo "data\price_monitor_pc.log"
$Cmd = "Set-Location '$Repo'; & '$VPy' -m tri.cli monitor-prices-pc --minutes $Minutes --channel $Channel *>> '$Log'"
$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -Command `"$Cmd`""
$Start = (Get-Date).Date.AddHours((Get-Date).Hour + 1).AddMinutes(5)
$Trigger = New-ScheduledTaskTrigger -Once -At $Start -RepetitionInterval (New-TimeSpan -Hours 1) -RandomDelay (New-TimeSpan -Minutes 5)
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes ($Minutes + 10)) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "TRI Precios (PC)" -Action $Action -Trigger $Trigger -Settings $Settings `
    -Description "TRI: precio, stock y promociones de Amazon, PcComponentes, El Corte Inglés, MediaMarkt y Leroy Merlin; ritmo pausado, para si hay captcha" `
    -Force | Out-Null
Write-Host ""
Write-Host "Listo. Tarea 'TRI Precios (PC)' programada cada hora desde las $($Start.ToString('HH:mm')) ($Minutes min por ejecución)."
Write-Host "Registro: $Log"
