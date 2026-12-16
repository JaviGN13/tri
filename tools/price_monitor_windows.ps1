# TRI · Precio, stock y promociones cada hora en Amazon.es, PcComponentes, El Corte Inglés y MediaMarkt,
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
    [switch]$SkipTest,
    [switch]$SkipAmazon,          # sin la tarea de fichas de Amazon.es
    [int]$AmazonPerRun = 35,      # fichas de Amazon.es por hora (25-60 s entre fichas)
    [string]$DailyAt = "09:00",   # primera lectura del día
    [int]$RepeatHours = 12,       # se repite cada hora durante estas horas
    [string]$PoolerUser = "",     # con usuario y servidor del Session pooler basta con escribir la contraseña
    [string]$PoolerHost = ""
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
$env:PYTHONUTF8 = "1"
# El Control inteligente de aplicaciones de Windows bloquea las DLL sin firmar de SQLAlchemy y psycopg.
# Se usan versiones en Python puro (nada que bloquear); la protección de Windows se queda como está.
$env:DISABLE_SQLALCHEMY_CEXT = "1"
& $VPy -m pip install --quiet --no-binary sqlalchemy -r requirements.txt -r requirements-browser.txt "pg8000>=1.31"
if ($LASTEXITCODE -ne 0) { throw "No se pudieron instalar los componentes. Revisa la conexión a internet y vuelve a abrir el instalador." }
$env:TRI_PG_DRIVER = "pg8000"
$env:TRI_PG_CA_FILE = "config/supabase-root-ca.crt"   # certificado público de Supabase: conexión cifrada y verificada
$env:TRI_SKIP_SCHEMA_SETUP = "1"                       # el PC solo añade lecturas; tablas y vistas las gestiona la nube
$Channel = "msedge"
# [char]233 = e con tilde: PowerShell 5.1 lee mal los acentos de un .ps1 sin BOM.
$Shops = @("PcComponentes", "El Corte Ingl$([char]233)s", "MediaMarkt", "Leroy Merlin")
# Amazon.es lo lee su propio lector (amazon-pages): precio, Buy Box, todos los vendedores y opiniones.
$Retailer = $Shops -join ","

$EnvFile = Join-Path $Repo ".env"
if (-not (Test-Path $EnvFile) -or -not (Select-String -Path $EnvFile -Pattern "^TRI_DATABASE_URL=" -Quiet)) {
    Write-Host ""
    Write-Host "Falta TRI_DATABASE_URL en .env (cadena 'Session pooler' de Supabase: Project Settings > Database)."
    $Hint = if ($PoolerUser -and $PoolerHost) { "Escribe solo la contraseña de la base de datos (o pega la cadena completa)" } else { "Pega la cadena de conexión completa" }
    while ($true) {
        $Url = Read-Host "$Hint; no se ve al escribir" -AsSecureString
        $Plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($Url)).Trim()
        if ($Plain -notmatch "\[?YOUR-[A-Z-]*PASSWORD\]?") { break }
        Write-Host ""
        Write-Host "Esa cadena todavía lleva el texto de ejemplo [YOUR-PASSWORD], no tu contraseña. Escribe solo la contraseña."
    }
    if (-not $Plain) { throw "No se ha escrito nada. Vuelve a abrir el instalador." }
    if ($Plain -notmatch "^postgres") {
        if (-not ($PoolerUser -and $PoolerHost)) { throw "La cadena debe empezar por postgresql://. Vuelve a abrir el instalador." }
        $Plain = "postgresql://${PoolerUser}:$Plain@$PoolerHost/postgres"
    }
    Add-Content -Path $EnvFile -Value "TRI_DATABASE_URL=$Plain" -Encoding UTF8
    $Plain = $null
    $NewUrl = $true
}
& $VPy -m tri.cli db-check
if ($LASTEXITCODE -ne 0) {
    # Una cadena incorrecta no se queda guardada: así el instalador la vuelve a pedir.
    if ($NewUrl) {
        $Keep = @(Get-Content $EnvFile -Encoding UTF8 | Where-Object { $_ -notmatch "^TRI_DATABASE_URL=" })
        Set-Content -Path $EnvFile -Value $Keep -Encoding UTF8
    }
    throw "No se pudo conectar con Supabase. Revisa la contraseña y vuelve a abrir el instalador."
}
if (-not $SkipTest) {
    Write-Host "Prueba: $($Shops.Count) fichas (una por tienda) con la ventana visible ..."
    & $VPy -m tri.cli monitor-prices-pc --retailer $Retailer --max-pages $Shops.Count --headed --channel $Channel --minutes 10
    if (-not $SkipAmazon) {
        Write-Host "Prueba: 2 fichas de Amazon.es con la ventana visible ..."
        & $VPy -m tri.cli amazon-pages --mapped-only --limit 2 --headed --channel $Channel
    }
}

New-Item -ItemType Directory -Force -Path (Join-Path $Repo "data") | Out-Null
$Log = Join-Path $Repo "data\price_monitor_pc.log"
$Setup = "Set-Location '$Repo'; `$env:PYTHONUTF8='1'; `$env:TRI_PG_DRIVER='pg8000'; `$env:TRI_PG_CA_FILE='config/supabase-root-ca.crt'; `$env:TRI_SKIP_SCHEMA_SETUP='1'"
$Cmd = "$Setup; & '$VPy' -m tri.cli monitor-prices-pc --retailer '$Retailer' --minutes $Minutes --channel $Channel *>> '$Log'"
$Action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless powershell.exe -NoProfile -Command `"$Cmd`""
$Trigger = New-ScheduledTaskTrigger -Daily -At $DailyAt -RandomDelay (New-TimeSpan -Minutes 5)
$Trigger.Repetition = (New-ScheduledTaskTrigger -Once -At $DailyAt -RepetitionInterval (New-TimeSpan -Hours 1) `
    -RepetitionDuration (New-TimeSpan -Hours $RepeatHours)).Repetition
# Hora local sin "Z": las 9:00 siguen siendo las 9:00 tras el cambio de hora.
$Trigger.StartBoundary = (Get-Date).Date.Add([TimeSpan]$DailyAt).ToString("yyyy-MM-ddTHH:mm:ss")
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes ($Minutes + 10)) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "TRI Precios (PC)" -Action $Action -Trigger $Trigger -Settings $Settings `
    -Description "TRI: precio, stock y promociones de $Retailer; ritmo pausado, para si hay captcha" `
    -Force | Out-Null
Write-Host ""
if (-not $SkipAmazon) {
    $AmazonLog = Join-Path $Repo "data\amazon_pages.log"
    $AmazonCmd = "$Setup; & '$VPy' -m tri.cli amazon-pages --mapped-only --limit $AmazonPerRun --channel $Channel *>> '$AmazonLog'"
    $AmazonAction = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless powershell.exe -NoProfile -Command `"$AmazonCmd`""
    Register-ScheduledTask -TaskName "TRI Amazon.es" -Action $AmazonAction -Trigger $Trigger -Settings $Settings `
        -Description "TRI: fichas públicas de Amazon.es (precio, Buy Box, vendedores, opiniones); ritmo pausado, para si hay captcha" `
        -Force | Out-Null
    Start-ScheduledTask -TaskName "TRI Amazon.es"
}
# Avisos de la plataforma, al acabar cada lectura (GitHub no siempre respeta su horario). Los emails los envía la nube.
$NotifyLog = Join-Path $Repo "data\notifications_pc.log"
$NotifyCmd = "$Setup; & '$VPy' -m tri.cli notify --no-email *>> '$NotifyLog'"
$NotifyAction = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless powershell.exe -NoProfile -Command `"$NotifyCmd`""
$NotifyAt = ([datetime]$DailyAt).AddMinutes(52)
$NotifyTrigger = New-ScheduledTaskTrigger -Daily -At $NotifyAt
$NotifyTrigger.Repetition = $Trigger.Repetition
$NotifyTrigger.StartBoundary = $NotifyAt.ToString("yyyy-MM-ddTHH:mm:ss")
Register-ScheduledTask -TaskName "TRI Avisos" -Action $NotifyAction -Trigger $NotifyTrigger -Settings $Settings `
    -Description "TRI: avisos de cambios de precio, stock, promociones y Buy Box en la plataforma" -Force | Out-Null
Start-ScheduledTask -TaskName "TRI Precios (PC)"   # primera lectura ahora, sin esperar a mañana
Write-Host "Listo. Primera lectura en marcha. Se repite cada día desde las $DailyAt, cada hora durante $RepeatHours h ($Minutes min por lectura)."
Write-Host "Registro: $Log"
