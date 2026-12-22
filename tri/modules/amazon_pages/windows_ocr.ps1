# TRI - Text printed on images, with the OCR that comes with Windows 10/11 (Windows.Media.Ocr).
# Called by tri/modules/amazon_pages/content_lang.py: nothing to install, and every part is signed by Microsoft
# (Smart App Control does not block it, unlike Python OCR packages with their own DLLs).
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows_ocr.ps1 -ListFile in.txt -OutFile out.json
# in.txt: one image path per line. out.json: [{ "path": ..., "text": ..., "error": ... }, ...] in UTF-8.
#   -Check writes { "ok": true, "language": "es-ES" } when Windows has an OCR language, without reading any image.
param([string]$ListFile, [Parameter(Mandatory = $true)][string]$OutFile, [switch]$Check)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.FileAccessMode, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$AsTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Await($Operation, [Type]$ResultType) {
    $task = $AsTask.MakeGenericMethod($ResultType).Invoke($null, @($Operation))
    $null = $task.Wait(30000)
    return $task.Result
}

$Engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $Engine) {
    $Lang = New-Object Windows.Globalization.Language("es-ES")
    $Engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($Lang)
}
if ($Check) {
    $Info = [ordered]@{ ok = ($null -ne $Engine); language = $(if ($Engine) { $Engine.RecognizerLanguage.LanguageTag } else { $null }) }
    [IO.File]::WriteAllText($OutFile, (ConvertTo-Json -InputObject $Info -Compress), (New-Object Text.UTF8Encoding($false)))
    exit 0
}
$Results = New-Object System.Collections.ArrayList
foreach ($Path in [IO.File]::ReadAllLines($ListFile, [Text.Encoding]::UTF8)) {
    if (-not $Path) { continue }
    $Item = [ordered]@{ path = $Path; text = $null; error = $null }
    try {
        if ($null -eq $Engine) { throw "Windows no tiene ningun idioma de OCR instalado" }
        $File = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Path)) ([Windows.Storage.StorageFile])
        $Stream = Await ($File.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        try {
            $Decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($Stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
            $Bitmap = Await ($Decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            $Ocr = Await ($Engine.RecognizeAsync($Bitmap)) ([Windows.Media.Ocr.OcrResult])
            $Item.text = (($Ocr.Lines | ForEach-Object { $_.Text }) -join " ")
        } finally { $Stream.Dispose() }
    } catch { $Item.error = "$($_.Exception.Message)" }
    [void]$Results.Add($Item)
}
[IO.File]::WriteAllText($OutFile, (ConvertTo-Json -InputObject @($Results) -Depth 3 -Compress), (New-Object Text.UTF8Encoding($false)))
