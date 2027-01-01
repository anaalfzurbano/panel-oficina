# Instala una versión vieja en un Windows real, cierra la ventana como haría cualquiera
# y comprueba que el panel se actualiza solo y vuelve a abrirse.
$ErrorActionPreference = 'Stop'
$target = (Get-Content package.json -Raw | ConvertFrom-Json).version
$exe = "$env:LOCALAPPDATA\Programs\panel-oficina\Panel de Oficina.exe"
function Wait-For($what, $seconds, [scriptblock]$test) {
  for ($i = 0; $i -lt $seconds; $i++) { if (& $test) { Write-Host "OK: $what"; return }; Start-Sleep 1 }
  Get-Process | Where-Object Name -like '*Panel*' | Format-Table Id, Name, MainWindowTitle, Path | Out-String | Write-Host
  throw "No se ha cumplido: $what"
}
function Window { Get-Process 'Panel de Oficina' -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1 }

$server = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', 'dist' -PassThru
try {
  Start-Process (Get-ChildItem 'dist-prueba\*.exe').FullName -ArgumentList '/S' -Wait
  Wait-For 'se instala' 60 { Test-Path $exe }
  if ((Get-Item $exe).VersionInfo.ProductVersion -notlike '0.0.1*') { throw 'La versión vieja no es la esperada' }
  if (-not (Window)) { Start-Process $exe }
  Wait-For 'se abre la ventana' 60 { Window }
  Wait-For 'queda puesto para arrancar con Windows' 30 {
    (Get-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run').GetValueNames() | Where-Object { $_ -match 'panel' }
  }
  $pending = "$env:LOCALAPPDATA\panel-oficina-updater\pending"
  Wait-For 'descarga la versión nueva' 120 { Get-ChildItem $pending -Filter '*.exe' -ErrorAction SilentlyContinue | Where-Object Name -notlike 'temp-*' }
  Start-Sleep 3
  [void](Window).CloseMainWindow()
  Wait-For "se actualiza sola a la $target" 120 { (Test-Path $exe) -and (Get-Item $exe).VersionInfo.ProductVersion -like "$target*" }
  Wait-For 'vuelve a abrirse' 60 { Get-Process 'Panel de Oficina' -ErrorAction SilentlyContinue }
  Start-Sleep 8
  if (Window) { throw 'La ventana ha vuelto a aparecer aunque estaba cerrada' }
  Write-Host 'OK: vuelve sin ventana, junto al reloj'
  # Abrirlo otra vez enseña la ventana. El título solo cambia cuando la pantalla se ha dibujado.
  Start-Process $exe
  Wait-For 'la versión nueva dibuja su pantalla' 60 { (Window).MainWindowTitle -eq 'Panel de Oficina' }
  # Un programa manipulado no debe arrancar.
  Get-Process 'Panel de Oficina' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 2
  $asar = Join-Path (Split-Path $exe) 'resources\app.asar'
  $bytes = [IO.File]::ReadAllBytes($asar); $bytes[40] = $bytes[40] -bxor 1; [IO.File]::WriteAllBytes($asar, $bytes)
  Start-Process $exe
  Start-Sleep 8
  if (Window) { throw 'El programa arranca aunque hayan cambiado sus archivos' }
  Write-Host 'OK: no arranca si alguien cambia sus archivos'
} finally {
  Stop-Process $server.Id -ErrorAction SilentlyContinue
}
