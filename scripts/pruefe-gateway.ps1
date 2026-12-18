<#
.SYNOPSIS
    Prueft den gateway am laufenden Compose-Stack (docs/spec-chat-oberflaeche.md, Abschnitte 4.4 und 4.5).

.DESCRIPTION
    Voraussetzung: Der Stack ist gebaut und gestartet (docker compose up -d --build).
    Geprueft werden: genau ein veroeffentlichter Port (8080), Nachricht senden (202), Verlauf lesen
    (200 und JSON-Array), unbekannter Pfad unter /api (404), Content-Security-Policy auf der Seite
    und ein ungepufferter Live-Strom (Ereignis innerhalb von 3 Sekunden).
    Pro Pruefung steht der erwartete und der gemessene Wert auf dem Bildschirm, am Ende eine
    Zusammenfassung. Der Exit-Code ist 1, wenn eine Pruefung fehlschlaegt.

.PARAMETER BaseUrl
    Adresse des gateway. Standard: http://localhost:8080

.EXAMPLE
    .\scripts\pruefe-gateway.ps1
#>
param(
    [string]$BaseUrl = 'http://localhost:8080'
)

# Fehlermeldungen von docker und curl.exe (stderr) sollen das Skript nicht abbrechen.
$ErrorActionPreference = 'Continue'

$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$workDir = Join-Path ([System.IO.Path]::GetTempPath()) ('gateway-pruefung-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $workDir | Out-Null

$results = New-Object System.Collections.ArrayList
$streamProcess = $null

# Merkt sich das Ergebnis einer Pruefung und gibt erwartet und gemessen aus.
function Add-Result([string]$name, [string]$expected, [string]$measured, [bool]$passed) {
    $status = 'FEHLER'
    if ($passed) { $status = 'OK    ' }
    Write-Host ("[{0}] {1}" -f $status, $name)
    Write-Host ("         erwartet: {0}" -f $expected)
    Write-Host ("         gemessen: {0}" -f $measured)
    [void]$results.Add([pscustomobject]@{ Name = $name; Passed = $passed })
}

# Ruft eine Adresse mit curl.exe auf und gibt den HTTP-Statuscode als Text zurueck (000 bei Netzwerkfehler).
function Get-StatusCode([string]$url, [string[]]$extraArgs) {
    $code = & curl.exe -s -o NUL -w '%{http_code}' --max-time 10 @extraArgs $url
    return ([string]$code).Trim()
}

# Liest eine Textdatei, die ein anderer Prozess (curl.exe) gerade noch beschreibt. Normales ReadAllText
# scheitert dabei an der Dateisperre, deshalb wird mit gemeinsamem Zugriff geoeffnet.
function Read-SharedText([string]$path) {
    $stream = New-Object System.IO.FileStream($path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    try {
        $reader = New-Object System.IO.StreamReader($stream)
        return $reader.ReadToEnd()
    }
    finally {
        $stream.Dispose()
    }
}

# Erzeugt den JSON-Text einer Nachricht fuer POST /api/messages.
function New-MessageJson([string]$roomId, [string]$content) {
    $senderId = [guid]::NewGuid().ToString()
    return '{"roomId":"' + $roomId + '","senderId":"' + $senderId + '","senderName":"Pruefung","content":"' + $content + '"}'
}

# Sendet eine Nachricht (Koerper wird ueber eine Datei uebergeben, damit die Anfuehrungszeichen heil bleiben).
function Send-Message([string]$roomId, [string]$content) {
    $bodyFile = Join-Path $workDir ('body-' + [guid]::NewGuid().ToString('N') + '.json')
    [System.IO.File]::WriteAllText($bodyFile, (New-MessageJson $roomId $content), (New-Object System.Text.UTF8Encoding($false)))
    return (Get-StatusCode ($BaseUrl + '/api/messages') @('-X', 'POST', '-H', 'Content-Type: application/json', '--data-binary', ('@' + $bodyFile)))
}

try {
    Write-Host "Pruefung des gateway unter $BaseUrl"
    Write-Host ''

    # --- Vorbereitung: warten, bis der Stack bereit ist (hoechstens 90 Sekunden) ---
    # Der gateway antwortet sofort, RabbitMQ braucht nach dem Start aber einige Sekunden. Bis dahin
    # beantwortet der chat-service das Senden mit 503. Deshalb gilt der Stack erst als bereit, wenn
    # eine Probe-Nachricht mit 202 angenommen wird.
    $probeRoom = [guid]::NewGuid().ToString()
    $ready = $false
    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline) {
        $probe = Send-Message $probeRoom 'Bereitschaftspruefung'
        if ($probe -eq '202') { $ready = $true; break }
        Start-Sleep -Seconds 3
    }
    if (-not $ready) {
        Write-Host 'Der Stack wird nicht bereit (kein 202 beim Senden). Laeuft "docker compose up -d --build"?'
    }

    # --- 1. Nur ein Port ist veroeffentlicht (S1) ---
    $config = (& docker compose config 2>$null) -join "`n"
    $published = [regex]::Matches($config, 'published:')
    $has8080 = $config -match 'published:\s*"?8080"?'
    $measured = ('{0} Eintrag/Eintraege "published:", 8080 gefunden: {1}' -f $published.Count, $has8080)
    Add-Result 'S1: nur der gateway veroeffentlicht einen Port' 'genau 1 Eintrag "published:" mit 8080' $measured (($published.Count -eq 1) -and $has8080)

    # --- 2. Nachricht senden ergibt 202 ---
    $room = [guid]::NewGuid().ToString()
    $code = Send-Message $room 'Hallo vom Pruefskript'
    Add-Result 'POST /api/messages mit gueltigem JSON' 'HTTP 202' ('HTTP ' + $code) ($code -eq '202')

    # --- 3. Verlauf lesen ergibt 200 und ein JSON-Array ---
    $historyFile = Join-Path $workDir 'verlauf.json'
    $code = & curl.exe -s -o $historyFile -w '%{http_code}' --max-time 10 ($BaseUrl + '/api/messages?roomId=' + $room)
    $body = ''
    if (Test-Path $historyFile) { $body = ([System.IO.File]::ReadAllText($historyFile)).Trim() }
    $isArray = $body.StartsWith('[') -and $body.EndsWith(']')
    $shown = $body
    if ($shown.Length -gt 80) { $shown = $shown.Substring(0, 80) + '...' }
    Add-Result 'GET /api/messages?roomId=... liest den Verlauf' 'HTTP 200 und ein JSON-Array' ('HTTP {0}, Koerper: {1}' -f ([string]$code).Trim(), $shown) ((([string]$code).Trim() -eq '200') -and $isArray)

    # --- 4. Unbekannter Pfad unter /api ergibt 404 ---
    $code = Get-StatusCode ($BaseUrl + '/api/gibtsnicht') @()
    Add-Result 'GET /api/gibtsnicht' 'HTTP 404' ('HTTP ' + $code) ($code -eq '404')

    # --- 5. Die Startseite wird ausgeliefert, mit Sicherheits-Header ---
    # Der Statuscode wird mitgeprueft: Die Header stehen dank "always" auch auf einer 404-Antwort.
    $pageFile = Join-Path $workDir 'startseite.html'
    $headers = (& curl.exe -s -D - -o $pageFile --max-time 10 ($BaseUrl + '/')) -join "`n"
    $pageStatus = ''
    if ($headers -match '(?m)^HTTP/\S+\s+(\d{3})') { $pageStatus = $Matches[1] }
    $pageText = ''
    if (Test-Path $pageFile) { $pageText = [System.IO.File]::ReadAllText($pageFile) }
    $pageIsHtml = $pageText -match '(?i)<!DOCTYPE html>'
    $hasCsp = $headers -match "(?im)^Content-Security-Policy:\s*default-src 'self'"
    $hasNoCache = $headers -match '(?im)^Cache-Control:\s*no-cache'
    $measured = ('HTTP {0}, HTML-Seite: {1}, Content-Security-Policy: {2}, no-cache: {3}' -f $pageStatus, $pageIsHtml, $hasCsp, $hasNoCache)
    Add-Result 'GET / liefert die Startseite' 'HTTP 200, HTML-Seite, Content-Security-Policy und Cache-Control: no-cache' $measured (($pageStatus -eq '200') -and $pageIsHtml -and $hasCsp -and $hasNoCache)

    # --- 6. Der Strom wird nicht gepuffert ---
    $streamRoom = [guid]::NewGuid().ToString()
    $marker = 'strom-' + [guid]::NewGuid().ToString('N')
    $streamFile = Join-Path $workDir 'strom.txt'
    $streamProcess = Start-Process -FilePath 'curl.exe' -ArgumentList @('-s', '-N', '--max-time', '30', ($BaseUrl + '/api/stream?roomId=' + $streamRoom)) -RedirectStandardOutput $streamFile -PassThru -WindowStyle Hidden
    Start-Sleep -Seconds 1
    $sendCode = Send-Message $streamRoom $marker
    $stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
    $arrived = $false
    while ($stopwatch.Elapsed.TotalSeconds -lt 3) {
        if (Test-Path $streamFile) {
            $text = Read-SharedText $streamFile
            if (($text -match 'data:') -and ($text.Contains($marker))) { $arrived = $true; break }
        }
        Start-Sleep -Milliseconds 100
    }
    $seconds = [math]::Round($stopwatch.Elapsed.TotalSeconds, 1)
    $measured = ('Senden: HTTP {0}, Ereignis angekommen: {1} nach {2} s' -f $sendCode, $arrived, $seconds)
    Add-Result 'GET /api/stream liefert das Ereignis ohne Verzoegerung' 'data:-Zeile mit der Nachricht innerhalb von 3 s' $measured ($arrived -and ($sendCode -eq '202'))
}
finally {
    if ($streamProcess -and -not $streamProcess.HasExited) { Stop-Process -Id $streamProcess.Id -Force }
    Remove-Item -Recurse -Force $workDir -ErrorAction SilentlyContinue
}

# --- Zusammenfassung ---
Write-Host ''
$failed = 0
foreach ($result in $results) {
    if (-not $result.Passed) { $failed++ }
}
if ($failed -eq 0) {
    Write-Host ('Zusammenfassung: alle {0} Pruefungen bestanden.' -f $results.Count)
    exit 0
}
Write-Host ('Zusammenfassung: {0} von {1} Pruefungen fehlgeschlagen.' -f $failed, $results.Count)
exit 1
