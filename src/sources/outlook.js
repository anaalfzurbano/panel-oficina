// Outlook clásico instalado en Windows: correo, calendario y tareas sin pedir contraseñas.
// El Outlook nuevo no admite esta vía.
const { execFile } = require('child_process');
const path = require('path');

const PRELUDE = `
$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false
try { $ol=New-Object -ComObject Outlook.Application } catch { Write-Output '{"error":"no-outlook"}'; exit 0 }
$ns=$ol.GetNamespace('MAPI')
function Iso($d){ $d.ToUniversalTime().ToString('o') }
`;

const readScript = (days) => `${PRELUDE}
$mails=@(); $events=@(); $tasks=@()
$items=$ns.GetDefaultFolder(6).Items.Restrict('[UnRead]=true'); $items.Sort('[ReceivedTime]',$true)
$i=$items.GetFirst()
while($i -ne $null -and $mails.Count -lt 50){
  if($i.Class -eq 43){ $mails+=@{id=$i.EntryID;from=[string]$i.SenderName;subject=[string]$i.Subject;date=(Iso $i.ReceivedTime)} }
  $i=$items.GetNext()
}
$from=(Get-Date).Date; $to=$from.AddDays(${Number(days)})
$cal=$ns.GetDefaultFolder(9).Items; $cal.Sort('[Start]'); $cal.IncludeRecurrences=$true
$cal=$cal.Restrict("[Start] < '"+$to.ToString('g')+"' AND [End] > '"+$from.ToString('g')+"'")
$i=$cal.GetFirst(); $n=0
while($i -ne $null -and $n -lt 300){
  $events+=@{id=($i.EntryID+'#'+(Iso $i.Start));title=[string]$i.Subject;location=[string]$i.Location;allDay=[bool]$i.AllDayEvent;start=(Iso $i.Start);end=(Iso $i.End)}
  $n++; $i=$cal.GetNext()
}
$items=$ns.GetDefaultFolder(13).Items.Restrict('[Complete]=false'); $i=$items.GetFirst(); $n=0
while($i -ne $null -and $n -lt 300){
  if($i.Class -eq 48){
    $due=$null; if($i.DueDate.Year -lt 4000){ $due=Iso $i.DueDate }
    $tasks+=@{id=$i.EntryID;title=[string]$i.Subject;worker=[string]$i.Owner;client=[string]$i.Companies;due=$due}
  }
  $n++; $i=$items.GetNext()
}
ConvertTo-Json -Compress -Depth 4 @{mails=@($mails);events=@($events);tasks=@($tasks)}
`;

function run(script) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Outlook solo se puede leer en Windows.'));
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    execFile(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 90000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => (err ? reject(new Error('Outlook no ha respondido. Ábrelo y vuelve a intentarlo.')) : resolve(stdout)));
  });
}

function parseOutput(stdout) {
  const data = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
  if (data.error) throw new Error('No se encuentra el Outlook clásico en este ordenador. El Outlook nuevo no permite esta conexión.');
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const mails = list(data.mails).map((m) => ({ ...m, subject: m.subject || '(Sin asunto)' }));
  const events = list(data.events).map((e) => ({ ...e, title: e.title || 'Sin título' }));
  return { mails, events, tasks: list(data.tasks) };
}

const fetchOutlook = async (days) => parseOutput(await run(readScript(days)));

async function openOutlookMail(id) {
  if (!/^[0-9A-F]+$/i.test(id)) throw new Error('Correo no válido');
  await run(`${PRELUDE}\n$ns.GetItemFromID('${id}').Display()`);
}
module.exports = { fetchOutlook, openOutlookMail, parseOutput, readScript };
