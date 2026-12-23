# ============================================================================
# GHGFlix - App-Datei (APK) auf den Server legen
#
# NUR ASCII-Zeichen (Windows PowerShell 5.1 liest .ps1 in der ANSI-Codepage).
#
# Sucht die zuletzt heruntergeladene GHGFlix-APK, meldet sich am Server an und
# legt sie dort ab. Danach ist sie hier zu finden:
#   Handy:      http://<server>:8484/apk
#   Fernseher:  http://<server>:8484/apk/tv
#
# Noetig ist das nur fuer eigene Bauten: Liegt keine Datei auf dem Server,
# fuehren beide Adressen von selbst zur neuesten Veroeffentlichung auf GitHub.
#
# Seit Server 3.6.0 darf nur der Serverbesitzer hochladen. Das Skript fragt
# deshalb nach dem Server-Passwort UND nach deinem Besitzer-Account.
#
# Aufruf (PowerShell):
#   cd "$env:USERPROFILE\Documents\GHGFlix"
#   powershell -ExecutionPolicy Bypass -File scripts\apk-hochladen.ps1
#
# Mit eigenen Angaben:
#   ... -Server "http://192.168.68.10:8484" -Datei "C:\pfad\zur.apk" -Email "ich@example.com" -Tv
# ============================================================================
param(
  [string]$Server   = "http://192.168.68.10:8484",
  [string]$Passwort = "",
  [string]$Datei    = "",
  [string]$Email    = "",
  [switch]$Tv
)

$ErrorActionPreference = "Stop"
$Server = $Server.TrimEnd("/")

function Schritt($t) { Write-Host ""; Write-Host "===> $t" -ForegroundColor Red }

# Eingabe ohne Anzeige, der Klartext wird danach sofort aus dem Speicher geloescht.
function GeheimLesen($frage) {
  $sicher = Read-Host $frage -AsSecureString
  $zeiger = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sicher)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($zeiger) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($zeiger) }
}

# Als UTF-8-Bytes senden: PowerShell 5.1 schickt Text sonst in Latin-1, und ein
# Passwort mit Umlaut waere immer falsch.
function JsonSenden($pfad, $daten, $token) {
  $kopf = @{}
  if ($token) { $kopf["Authorization"] = "Bearer $token" }
  $koerper = [Text.Encoding]::UTF8.GetBytes(($daten | ConvertTo-Json -Compress))
  return Invoke-RestMethod -Uri "$Server$pfad" -Method Post -Headers $kopf `
           -ContentType "application/json; charset=utf-8" -Body $koerper -TimeoutSec 15
}

# -- 1) APK finden -----------------------------------------------------------
Schritt "1/4  App-Datei suchen"
if (-not $Datei) {
  $orte = @(
    "$env:USERPROFILE\Downloads",
    "$env:USERPROFILE\Desktop",
    "$env:USERPROFILE\Documents\GHGFlix\mobile"
  )
  $treffer = Get-ChildItem -Path $orte -Filter *.apk -ErrorAction SilentlyContinue |
             Sort-Object LastWriteTime -Descending
  if (-not $treffer) {
    Write-Host ""
    Write-Host "Keine .apk gefunden." -ForegroundColor Yellow
    Write-Host "So kommst du an die Datei:"
    Write-Host "  1. Den Build-Link aus 'eas build' im Browser oeffnen"
    Write-Host "  2. Dort auf 'Download build' klicken"
    Write-Host "  3. Dieses Skript nochmal starten"
    exit 1
  }
  $Datei = $treffer[0].FullName
}
if (-not (Test-Path $Datei)) { throw "Datei nicht gefunden: $Datei" }
$info = Get-Item $Datei
if ($info.Name -match "TV") { $Tv = $true }
$Art = "Handy"
if ($Tv) { $Art = "Fernseher" }
Write-Host ("     " + $info.FullName)
Write-Host ("     Paket fuer: " + $Art)
Write-Host ("     " + [math]::Round($info.Length / 1MB, 1) + " MB, vom " + $info.LastWriteTime)

# -- 2) Server erreichbar? ---------------------------------------------------
Schritt "2/4  Server pruefen"
try {
  $ping = Invoke-RestMethod -Uri "$Server/api/ping" -TimeoutSec 8
} catch {
  throw "Server nicht erreichbar unter $Server - stimmt die Adresse? ($($_.Exception.Message))"
}
Write-Host ("     " + $ping.name + " Version " + $ping.version + " - erreichbar")

# Der Upload-Endpunkt gibt es erst ab Server 2.3.2. Laeuft auf ZimaOS noch eine
# aeltere Fassung, kaeme sonst nur ein nichtssagendes "404 Nicht gefunden".
try {
  $null = Invoke-RestMethod -Uri "$Server/api/apk/status" -TimeoutSec 8
} catch {
  Write-Host ""
  Write-Host "Dieser Server kann noch keine Dateien empfangen." -ForegroundColor Yellow
  Write-Host "Du brauchst mindestens Server-Version 2.3.2 - laeuft gerade: $($ping.version)"
  Write-Host ""
  Write-Host "So aktualisierst du:"
  Write-Host "  1. In ZimaOS: App Store -> GHGFlix -> Update"
  Write-Host "  2. Danach pruefen: $Server/api/ping  (dort muss 2.3.2 stehen)"
  Write-Host ""
  Write-Host "Oder die Datei einfach von Hand ablegen (geht immer):"
  Write-Host "  ZimaOS -> Files -> /DATA/AppData/ghgflix/data/apk/GHGFlix.apk"
  exit 1
}
if (-not $ping.auth) {
  Write-Host ""
  Write-Host "Dieser Server hat KEIN Passwort gesetzt." -ForegroundColor Yellow
  Write-Host "Hochladen ist aus Sicherheitsgruenden nur mit Passwort moeglich."
  Write-Host "Entweder in ZimaOS GHGFLIX_PASSWORD setzen - oder die Datei von Hand ablegen unter:"
  Write-Host "  /DATA/AppData/ghgflix/data/apk/GHGFlix.apk"
  exit 1
}

# -- 3) Anmelden -------------------------------------------------------------
Schritt "3/4  Anmelden"
if (-not $Passwort) { $Passwort = GeheimLesen "Server-Passwort" }
try {
  $login = JsonSenden "/api/login" @{ password = $Passwort } $null
} catch {
  throw "Anmeldung fehlgeschlagen - falsches Server-Passwort? ($($_.Exception.Message))"
}
if (-not $login.token) { throw "Server hat kein Zugangs-Token geliefert." }

$token = $login.token
if ($ping.accounts) {
  if (-not $Email) { $Email = Read-Host "E-Mail deines Besitzer-Accounts" }
  $kontoPasswort = GeheimLesen "Account-Passwort"
  try {
    $konto = JsonSenden "/api/accounts/login" @{ email = $Email; password = $kontoPasswort } $login.token
  } catch {
    throw "Account-Anmeldung fehlgeschlagen - E-Mail oder Passwort falsch? ($($_.Exception.Message))"
  }
  if (-not $konto.account.isAdmin) { throw "Dieser Account ist nicht der Serverbesitzer. Hochladen darf nur der Besitzer." }
  $token = $konto.token
}
Write-Host "     angemeldet"

# -- 4) Hochladen ------------------------------------------------------------
Schritt "4/4  Hochladen (kann bei grossen Dateien etwas dauern)"

# Versionsnummer mitschicken. Damit erkennen die Apps selbst, dass eine neuere
# Fassung bereitliegt. Der Dateiname (GHGFlix-Mobile-3.8.0.apk) ist genauer als
# der Quellcode daneben, der schon weiter sein kann.
$Version = ""
$AppJson = Join-Path $PSScriptRoot "..\mobile\app.json"
if ($info.Name -match "(\d+\.\d+\.\d+)") {
  $Version = $Matches[1]
  Write-Host "     Version laut Dateiname: $Version"
} elseif (Test-Path $AppJson) {
  try {
    $Version = (Get-Content $AppJson -Raw | ConvertFrom-Json).expo.version
    Write-Host "     Version laut app.json: $Version"
  } catch {
    Write-Host "     (Version konnte nicht gelesen werden - nicht schlimm)" -ForegroundColor Yellow
  }
}

$Ziel = "$Server/api/apk?token=$token"
if ($Version) { $Ziel = $Ziel + "&version=" + $Version }
if ($Tv) { $Ziel = $Ziel + "&tv=1" }
$StatusPfad = "/api/apk/status"
$Adresse = "$Server/apk"
if ($Tv) { $StatusPfad = "/api/apk/status?tv=1"; $Adresse = "$Server/apk/tv" }

# Pruefsumme VORHER bilden, damit sich hinterher belegen laesst, dass genau
# diese Datei angekommen ist. Am Fernseher meldet Android bei einer
# unvollstaendigen Datei nur "Problem beim Parsen des Pakets" - ohne
# Pruefsumme sucht man den Fehler dann an der falschen Stelle.
$HashLokal = (Get-FileHash -Path $Datei -Algorithm SHA256).Hash.ToLower()
Write-Host "     SHA-256 lokal: $($HashLokal.Substring(0,32))..."

# -InFile statt -Body: die Datei wird roh durchgereicht, statt sie erst
# vollstaendig als Byte-Feld in den Arbeitsspeicher zu laden. Das ist bei
# 60 MB deutlich sparsamer und schliesst Umwandlungsfehler aus.
try {
  $antwort = Invoke-RestMethod -Uri $Ziel -Method Post `
               -ContentType "application/octet-stream" -InFile $Datei -TimeoutSec 900
} catch {
  throw "Hochladen fehlgeschlagen: $($_.Exception.Message)"
}

# Gegenprobe: Was liegt jetzt wirklich auf dem Server?
try {
  $status = Invoke-RestMethod -Uri "$Server$StatusPfad" -TimeoutSec 30
} catch {
  $status = $null
}
if ($status -and $status.sha256) {
  if ($status.sha256 -eq $HashLokal) {
    Write-Host ""
    Write-Host "Geprueft: Auf dem Server liegt exakt dieselbe Datei." -ForegroundColor Green
  } else {
    Write-Host ""
    Write-Host "ACHTUNG: Die Datei auf dem Server stimmt NICHT mit deiner ueberein!" -ForegroundColor Red
    Write-Host "  lokal : $HashLokal"
    Write-Host "  Server: $($status.sha256)"
    Write-Host "Bitte das Hochladen wiederholen - so wuerde die Installation scheitern."
    exit 1
  }
}

Write-Host ""
Write-Host ("Fertig - " + $antwort.sizeMb + " MB liegen jetzt auf dem Server.") -ForegroundColor Green
Write-Host ""
Write-Host "So geht es weiter:" -ForegroundColor Yellow
Write-Host "  - Eine installierte GHGFlix-App meldet die neue Fassung von selbst."
if ($Tv) {
  Write-Host "  - Erste Installation am Fernseher: App 'Downloader' oeffnen und diese"
  Write-Host "    Adresse eintippen:"
} else {
  Write-Host "  - Erste Installation am Handy: diese Adresse im Browser oeffnen:"
}
Write-Host ("     " + $Adresse) -ForegroundColor Green
Write-Host ""
Write-Host "Zum Nachlesen im Browser: $Server/app"
