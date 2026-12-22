// Ícono al lado del reloj (bandeja de Windows). El agente levanta su servidor local y un PowerShell chico dibuja el ícono
// con lo que ya trae Windows (NotifyIcon): un clic abre el estado de las impresoras, clic derecho el menú. Solo monitoreo:
// no muestra avisos. Se cierra solo si se cierra el agente.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarAsistente } from './asistente.js';
import { CARPETA, leerConfig, log } from './config.js';
import * as escritorio from './escritorio.js';

const ARCHIVO = () => path.join(CARPETA, 'bandeja.json');

export const SCRIPT_BANDEJA = String.raw`param([string]$Url, [int]$Padre, [string]$Icono, [string]$Edge)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$ni = New-Object System.Windows.Forms.NotifyIcon
$ni.Icon = New-Object System.Drawing.Icon($Icono)
$ni.Text = 'JustPrint - Mis impresoras'
$ni.Visible = $true
function Abrir([string]$vista, [int]$w, [int]$h, [bool]$esquina) {
  $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $perfil = if ($esquina) { 'justprint-contadores-mini' } else { 'justprint-contadores-ventana' }
  $a = @("--app=$Url#$vista", "--user-data-dir=$env:TEMP\$perfil", '--no-first-run', '--no-default-browser-check', '--disable-features=Translate', "--window-size=$w,$h")
  if ($esquina) { $a += "--window-position=$($area.Right - $w - 12),$($area.Bottom - $h - 12)" }
  if ($Edge) { Start-Process -FilePath $Edge -ArgumentList $a } else { Start-Process "$Url#$vista" }
}
function Pedir([string]$r) { try { Invoke-RestMethod -Uri ($Url + 'api/' + $r) -Method Post -ContentType 'application/json' -Body '{}' -TimeoutSec 20 | Out-Null } catch {} }
$m = New-Object System.Windows.Forms.ContextMenuStrip
$i = $m.Items.Add('Ver estado de las impresoras'); $i.Font = New-Object System.Drawing.Font($i.Font, [System.Drawing.FontStyle]::Bold); $i.add_Click({ Abrir 'mini' 410 680 $true })
$m.Items.Add('Abrir panel completo').add_Click({ Abrir 'panel' 1060 780 $false })
$m.Items.Add('Revisar ahora').add_Click({ Pedir 'revisar' })
[void]$m.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$m.Items.Add('Pedir toner por WhatsApp').add_Click({ Abrir 'pedir-toner' 1060 780 $false })
$m.Items.Add('Pedir t' + [char]0xE9 + 'cnico por WhatsApp').add_Click({ Abrir 'pedir-tecnico' 1060 780 $false })
[void]$m.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$m.Items.Add('Ocultar el ' + [char]0xED + 'cono').add_Click({ Pedir 'bandeja/ocultar'; $ni.Visible = $false; [System.Windows.Forms.Application]::Exit() })
$ni.ContextMenuStrip = $m
$ni.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Abrir 'mini' 410 680 $true } })
$t = New-Object System.Windows.Forms.Timer
$t.Interval = 10000
$t.add_Tick({ if (-not (Get-Process -Id $Padre -ErrorAction SilentlyContinue)) { $ni.Visible = $false; [System.Windows.Forms.Application]::Exit() } })
$t.Start()
[System.Windows.Forms.Application]::Run()
$ni.Dispose()
`;

function iconoIco() {
  // eslint-disable-next-line no-undef
  if (typeof __ICONO_B64__ !== 'undefined') return Buffer.from(__ICONO_B64__, 'base64'); // dentro del .exe
  return fs.readFileSync(fileURLToPath(new URL('../asistente/icono.ico', import.meta.url)));
}

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Arranca el ícono. Si ya hay uno andando o el cliente lo apagó, no hace nada. */
export async function iniciarBandeja({ sistema = escritorio } = {}) {
  if (process.platform !== 'win32') throw new Error('El ícono al lado del reloj es solo para Windows.');
  if (leerConfig().bandeja === false) { log('Bandeja: apagada en la configuración.'); return; }
  try { const b = JSON.parse(fs.readFileSync(ARCHIVO(), 'utf8')); if (b.pid !== process.pid && vivo(b.pid)) return; } catch { /* no había */ }
  const { url } = await iniciarAsistente({ abrir: false, salirSinLatido: false, sistema, bandeja: true });
  fs.mkdirSync(CARPETA, { recursive: true });
  const ico = path.join(CARPETA, 'icono.ico'); fs.writeFileSync(ico, iconoIco());
  const ps1 = path.join(CARPETA, 'bandeja.ps1'); fs.writeFileSync(ps1, `\ufeff${SCRIPT_BANDEJA}`, 'utf8');
  fs.writeFileSync(ARCHIVO(), JSON.stringify({ pid: process.pid }));
  const hijo = spawn('powershell.exe', ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Url', url, '-Padre', String(process.pid), '-Icono', ico, '-Edge', sistema.navegadorApp() ?? ''], { windowsHide: true, stdio: 'ignore' });
  // Si se cierra el ícono (Ocultar), termina también el agente.
  hijo.on('exit', () => { try { fs.rmSync(ARCHIVO()); } catch { /* ya no está */ } process.exit(0); });
  log('Bandeja: ícono al lado del reloj activo.');
}
