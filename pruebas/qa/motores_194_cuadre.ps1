# QA con clics · sql/194 (3.ª QA de Motores): orden del visor guardado, ajuste neto, alerta por versión, un clic = una acción,
# ventanas (pila, foco, Esc con cambio en vivo), botón rojo sin tapar, oscuro legible, sin señal. 412 px.
# Requisitos: servidor en -Base (copia del repo con `next build` + `next start`), sql/194 en DESARROLLO y un fixture PROPIO
# creado con pruebas/qa/fixture_motores.ps1 -Accion crear -Archivo <ruta>; con -Accion descuadrar -Estacion B -Galones -29 -Alertar.
# Uso: powershell -ExecutionPolicy Bypass -File pruebas/qa/motores_194_cuadre.ps1 -Fixture <ruta.json> -Base http://localhost:3300
param([string]$Fixture, [string]$Base = 'http://localhost:3300', [string]$Capturas = "$env:TEMP\qa194", [int]$PuertoCdp = 9461)
$ErrorActionPreference = 'Stop'
$f = Get-Content $Fixture -Raw -Encoding utf8 | ConvertFrom-Json
# el arnés entra con un usuario: el noex del fixture
@{ id = $f.personas.noex.id; email = $f.personas.noex.email; clave = $f.personas.noex.clave } | ConvertTo-Json | Set-Content -Encoding utf8 "$PSScriptRoot\qa_usuario.local.json"
. "$PSScriptRoot\comun.ps1"
Iniciar-QA -Base $Base -Ancho 412 -Alto 915 -Movil -Puerto $PuertoCdp
New-Item -ItemType Directory -Force $Capturas | Out-Null
function Cap($n) { $png = CDP 'Page.captureScreenshot' @{ format = 'png' }; [IO.File]::WriteAllBytes("$Capturas\$n", [Convert]::FromBase64String($png.result.data)) }
$PSQL = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$DB = $script:Env['SUPABASE_DB_URL_DESARROLLO'].Trim('"')
if ($DB -notmatch 'ifzwqdstpoyoidsflvuo') { throw 'no es desarrollo' }
function Q([string]$sql) {
    $env:PGCLIENTENCODING = 'UTF8'
    $antes = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $o = & $PSQL $DB -X -At -v ON_ERROR_STOP=1 -c $sql 2>&1
    $ErrorActionPreference = $antes
    return (($o | ForEach-Object { "$_" }) -join "`n").Trim()
}
function ClicEn($js) { JS "(() => { const e = $js; if (!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true })()" }
function ClicHasta($js, $condicion, [int]$veces = 12) { for ($i = 0; $i -lt $veces; $i++) { ClicEn $js | Out-Null; if ((Esperar $condicion 800) -ge 0) { return $true } }; return $false }
$ARRIBA = "[...document.querySelectorAll('[role=dialog]')].pop()"
function TextoArriba { JS "(${ARRIBA}?.innerText || '')" }
function SinPendientes([int]$ms = 60000) { Start-Sleep -Milliseconds 1500; Esperar "!document.querySelector('[data-pendientes-cuenta]')" $ms }
function Tecla($k, $code, $vk, [switch]$Shift) {
    $mod = if ($Shift) { 8 } else { 0 }
    CDP 'Input.dispatchKeyEvent' @{ type = 'keyDown'; key = $k; code = $code; windowsVirtualKeyCode = $vk; modifiers = $mod } | Out-Null
    CDP 'Input.dispatchKeyEvent' @{ type = 'keyUp'; key = $k; code = $code; windowsVirtualKeyCode = $vk; modifiers = $mod } | Out-Null
}
$A = $f.estaciones | Where-Object letra -eq 'A'; $B = $f.estaciones | Where-Object letra -eq 'B'
$hoy = Q "select public._mot_dia(now())"; $ayer = Q "select public._mot_dia(now()) - 1"; $anteayer = Q "select public._mot_dia(now()) - 2"
function Saldo($t) { [double](Q "select round(public._mot_saldo_actual('$t'),2)") }
function Alerta($t) { Q "select coalesce((select estado || '|' || version || '|' || reaperturas from alertas where clave = 'cuadre|$t'), 'ninguna')" }
function AbrirMotores($est, $pestana) {
    Ir "/motores?estacion=$($est.estacion_id)&pestana=$pestana&r=$(Get-Random)"
    $t = Esperar "!!document.querySelector('[data-pestanas-motores]') && document.querySelector('[data-estacion]')?.dataset.estacion === '$($est.nombre)'" 45000
    Start-Sleep -Milliseconds 800
    return $t
}
function Guardar { ClicEn "document.querySelector('[data-guardar-registro]')" | Out-Null }
function Confirmar { return (ClicHasta "document.querySelector('[data-confirmar-suma-si]')" "!document.querySelector('[data-confirmar-suma]')") }

try {
    CDP 'Browser.grantPermissions' @{ permissions = @('geolocation'); origin = $Base } | Out-Null
    CDP 'Emulation.setGeolocationOverride' @{ latitude = 13.31; longitude = -87.19; accuracy = 10 } | Out-Null
    # ---------------------------------------------------------------- preparación: tanque A 61 frente a visor 80
    Q "select public._mot_mover(public._mot_op_realineo('QA194: descuadre'), '$($A.tanque_id)'::uuid, t.material_id, 'AJUSTE_VISOR', -19, now() - interval '3 days', 'fixture', null) from mot_tanques t where t.id = '$($A.tanque_id)'" | Out-Null
    OK ((Saldo $A.tanque_id) -eq 61) 'prep: tanque A en 61 (visor 80)'
    $tokNoex = Entrar-Como $f.personas.noex.email $f.personas.noex.clave

    # ================================================================ 1 · «Registrar día» + ventana con lo que hará el tanque (F4, F6)
    $t = AbrirMotores $A 'motores'
    OK ($t -ge 0) '1a: abre Motores de la estación A' "ms $t"
    ClicHasta "document.querySelector('[data-registrar-dia]')" "!!document.querySelector('[data-fecha-registro]')" | Out-Null
    $fecha = JS "document.querySelector('[data-fecha-registro]')?.value"
    OK ($fecha -eq $hoy) '1b: «Registrar día» propone HOY (ayer ya tiene registro)' "propuso $fecha (hoy $hoy)"
    $vi = JS "document.querySelector('[data-visor-ini]')?.value"
    OK ($vi -eq '80') '1c: visor inicial propuesto = 80 (donde terminó ayer)' "propuso $vi"
    Teclear "document.querySelector('[data-horo-fin]')" '1015'
    Teclear "document.querySelector('[data-visor-ini]')" '90'
    Teclear "document.querySelector('[data-visor-fin]')" '85'
    Start-Sleep -Milliseconds 300
    $sobra = JS "[...document.querySelectorAll('[data-aviso-continuidad=SALDO_SOBRA]')].map(x=>x.innerText).join(' ')"
    OK ($sobra -match 'Sobran 29 gal: el visor marca 90 y el sistema 61') '1d: el formulario dice «Sobran 29» con los dos números' $sobra
    Guardar
    Esperar "!!document.querySelector('[data-confirmar-suma]')" 8000 | Out-Null
    $iguala = JS "document.querySelector('[data-aviso-cuadre=IGUALA_VISOR]')?.innerText || ''"
    OK ($iguala -match '61 → 85' -and $iguala -match 'sobran 29') '1e: la ventana dice lo que hará el tanque (61 → 85, sobran 29)' $iguala
    Cap '1e_ventana_registro.png'
    OK (Confirmar) '1f: confirmar'
    SinPendientes | Out-Null
    OK ((Saldo $A.tanque_id) -eq 85) '1g: la base dejó 85 (igual que la ventana)' (Saldo $A.tanque_id)
    $al1 = Alerta $A.tanque_id
    OK ($al1 -like 'abierta|*') '1h: alerta abierta para el supervisor' $al1
    Start-Sleep -Seconds 5
    OK (-not (JS "!!document.querySelector('[data-alerta-flotante],[data-alerta-flotante-chip]')")) '1i: el AUTOR no recibe «Revisar urgente» de su propia operación'

    # ================================================================ 2 · recepción del mismo día guardada DESPUÉS: 85 + 15 = 100
    $t = AbrirMotores $A 'tanques'
    ClicHasta "document.querySelector('[data-recibir-diesel]')" "!!document.querySelector('[data-galones]')" | Out-Null
    Teclear "document.querySelector('[data-galones]')" '15'
    Guardar
    Esperar "!!document.querySelector('[data-confirmar-suma]')" 8000 | Out-Null
    $lineas = JS "[...document.querySelectorAll('[data-confirmar-suma] dl > div')].map(d=>d.innerText.replace(/\s+/g,' ')).join(' | ')"
    OK ($lineas -match 'Tenías 85 gal' -and $lineas -match 'Recibes \+ 15 gal' -and $lineas -match 'Quedarán 100 gal') '2a: ventana 85 + 15 = 100' $lineas
    OK (Confirmar) '2b: confirmar'
    SinPendientes | Out-Null
    OK ((Saldo $A.tanque_id) -eq 100) '2c: la base dejó 100' (Saldo $A.tanque_id)

    # ================================================================ 3 · F1–F3: corregir SOLO el RPM
    $regHoy = Q "select id from mot_registros where tanque_id = '$($A.tanque_id)' and fecha = '$hoy' and anulado_at is null"
    $t = AbrirMotores $A 'historial'
    ClicHasta "document.querySelector('[data-registro-motor=""$regHoy""]')" "!!document.querySelector('[data-corregir-registro-motor]')" | Out-Null
    ClicHasta "document.querySelector('[data-corregir-registro-motor]')" "!!document.querySelector('[data-motivo-correccion]')" | Out-Null
    Start-Sleep -Milliseconds 500
    $cont = JS "[...document.querySelectorAll('[data-aviso-continuidad]')].map(x=>x.dataset.avisoContinuidad + ':' + x.innerText.replace(/\s+/g,' ')).join(' | ')"
    OK ($cont -notmatch '105|95') '3a: el formulario de corrección NO suma lo recibido después (sin «debía iniciar en 105/95»)' $cont
    OK ($cont -match 'debía iniciar en 80' -or $cont -eq '') '3b: si avisa el visor, es contra el final anterior (80)' $cont
    Teclear "document.querySelector('[data-rpm]')" '1700'
    Teclear "document.querySelector('[data-motivo-correccion]')" 'el rpm estaba mal escrito'
    Guardar
    Esperar "!document.querySelector('[data-motivo-correccion]')" 8000 | Out-Null
    SinPendientes | Out-Null
    Start-Sleep -Seconds 2
    $corr = Q "select array_to_string(observaciones, ',') from fert_operaciones where tipo = 'motor_registro_diario' and datos->>'corrige_id' = '$regHoy' order by recibido_en desc limit 1"
    OK ($corr -eq 'CORREGIDO') '3c: Envíos sin VISOR_*_QUE_SALDO ni aviso ámbar' $corr
    $al3 = Alerta $A.tanque_id
    OK ($al3 -eq $al1) '3d: la alerta NO se reabre ni cambia de versión' "antes $al1 · después $al3"
    OK ((Saldo $A.tanque_id) -eq 100) '3e: saldo sigue en 100' (Saldo $A.tanque_id)
    OK (-not (JS "!!document.querySelector('[data-aviso-cuadre]')")) '3f: sin aviso ámbar «sigue en 100… avisamos al supervisor»'

    # ================================================================ 4 · F4: recepción ATRASADA (fecha de anteayer)
    $t = AbrirMotores $A 'tanques'
    ClicHasta "document.querySelector('[data-recibir-diesel]')" "!!document.querySelector('[data-galones]')" | Out-Null
    Teclear "document.querySelector('[data-galones]')" '20'
    Teclear "document.querySelector('[data-fecha-hora]')" "$($anteayer)T14:00"
    Start-Sleep -Milliseconds 300
    Guardar
    Esperar "!!document.querySelector('[data-confirmar-suma]')" 8000 | Out-Null
    $v4 = JS "document.querySelector('[data-confirmar-suma]')?.innerText.replace(/\s+/g,' ')"
    OK ($v4 -match 'ya estaban dentro del visor' -and $v4 -match 'Quedarán 100 gal' -and $v4 -match 'Se avisará a tu supervisor') '4a: la ventana dice «ya estaban dentro del visor», quedan 100 y avisará' $v4
    Cap '4a_atrasada.png'
    OK (Confirmar) '4b: confirmar'
    SinPendientes | Out-Null
    OK ((Saldo $A.tanque_id) -eq 100) '4c: la base dejó 100 (igual que la ventana)' (Saldo $A.tanque_id)
    $tard = Q "select v.tardia from mot_visor_orden v join mot_recepciones r on r.id = v.documento_id where r.tanque_id = '$($A.tanque_id)' and r.galones = 20 and r.anulado_at is null"
    OK ($tard -eq 't') '4d: la base la guardó como atrasada' $tard
    $t = AbrirMotores $A 'historial'
    Start-Sleep -Seconds 2
    $chips = JS "[...document.querySelectorAll('[data-registro-motor]')].map(x=>x.innerText.replace(/\s+/g,' ')).join(' || ')"
    OK ($chips -notmatch 'faltan 20') '4e: el Historial no marca «Visor: faltan 20» (la atrasada estaba dentro de su día)' $chips
    $t = AbrirMotores $A 'motores'
    ClicHasta "document.querySelector('[data-registrar-dia]')" "!!document.querySelector('[data-fecha-registro]')" | Out-Null
    $f4 = JS "document.querySelector('[data-fecha-registro]')?.value"
    $ya = JS "!!document.querySelector('[data-ya-registrado]')"
    OK ($f4 -ne $ayer) '4f: «Registrar día» nunca propone un día que ya tiene registro' "propuso $f4"
    OK ($ya) '4g: avisa «Ya hay un registro…» (ayer y hoy ya están)'
    Guardar
    Start-Sleep -Milliseconds 800
    $err = JS "document.querySelector('[data-error-registro], [role=alert]')?.innerText || ''"
    OK (JS "!!document.querySelector('[data-fecha-registro]')") '4h: no deja guardar un día repetido' $err
    ClicEn "document.querySelector('[data-cancelar-registro]')" | Out-Null
    Start-Sleep -Milliseconds 500

    # ================================================================ 5 · QA-2 F2/F3: foco atrapado y Esc con un cambio en vivo
    $t = AbrirMotores $A 'tanques'
    ClicHasta "document.querySelector('[data-recibir-diesel]')" "!!document.querySelector('[data-galones]')" | Out-Null
    Start-Sleep -Milliseconds 400
    OK (JS "!!document.activeElement && !!document.activeElement.closest('[role=dialog]')") '5a: al abrir, el foco está dentro de la ventana'
    Teclear "document.querySelector('[data-galones]')" '5'
    Guardar
    Esperar "!!document.querySelector('[data-confirmar-suma]')" 8000 | Out-Null
    Start-Sleep -Milliseconds 400
    $dentro = $true
    for ($i = 0; $i -lt 6; $i++) { Tecla 'Tab' 'Tab' 9; if (-not (JS "!!document.activeElement && ${ARRIBA}.contains(document.activeElement)")) { $dentro = $false } }
    Tecla 'Tab' 'Tab' 9 -Shift
    if (-not (JS "${ARRIBA}.contains(document.activeElement)")) { $dentro = $false }
    OK $dentro '5b: Tab y Shift+Tab no salen de la ventana de arriba'
    # cambio en vivo: otra persona (el supervisor, desde otro teléfono) recibe en el mismo tanque
    $ses = Invoke-RestMethod -Method Post -Uri "$script:Url/auth/v1/token?grant_type=password" -Headers @{ apikey = $script:Anon } -ContentType 'application/json' -Body (@{ email = $f.personas.adm.email; password = $f.personas.adm.clave } | ConvertTo-Json)
    $ahora = (Get-Date).ToUniversalTime().ToString('o')
    $op = @{ id = [guid]::NewGuid().ToString(); tipo = 'diesel_recibir'; creado_en = $ahora; enviado_en = $ahora; inmediato = $true; ubicacion = @{ lat = 13.3; lon = -87.2 }
             datos = @{ tanque_id = $A.tanque_id; estacion_id = $A.estacion_id; galones = 3; fecha_hora = $ahora } }
    Q "select set_config('x','y',false)" | Out-Null
    # el administrador registra «por corregir» en la estación (no es su custodio): permiso de estación de la 178
    $r5 = Invoke-RestMethod -Method Post -Uri "$script:Url/rest/v1/rpc/fn_fert_sincronizar" -Headers @{ apikey = $script:Anon; Authorization = "Bearer $($ses.access_token)" } -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes('{"p_ops":[' + ($op | ConvertTo-Json -Depth 5 -Compress) + ']}'))
    $msCambio = Esperar "!!document.querySelector('[data-suma-cambio]')" 45000
    OK ($msCambio -ge 0) '5c: la ventana avisa «El tanque cambió mientras revisabas» y no deja confirmar' "envío $($r5[0].estado) $($r5[0].mensaje) · ms $msCambio"
    Tecla 'Escape' 'Escape' 27
    Start-Sleep -Milliseconds 500
    OK ((JS "!document.querySelector('[data-confirmar-suma]')") -and (JS "!!document.querySelector('[data-galones]')")) '5d: Esc cierra SOLO la ventana de arriba (el formulario sigue abierto)'
    Tecla 'Escape' 'Escape' 27
    Start-Sleep -Milliseconds 500
    OK (JS "!document.querySelector('[data-galones]')") '5e: el segundo Esc cierra el formulario'
    OK (JS "!!document.activeElement && document.activeElement !== document.body") '5f: el foco vuelve a un elemento de la página' (JS "document.activeElement?.tagName + ' ' + (document.activeElement?.innerText||'').slice(0,30)")

    # ================================================================ 6 · F10: doble toque en «Anular» = una sola anulación
    $rec20 = Q "select id from mot_recepciones where tanque_id = '$($A.tanque_id)' and galones = 20 and anulado_at is null"
    $t = AbrirMotores $A 'historial'
    ClicHasta "document.querySelector('[data-recepcion-motor=""$rec20""]')" "!!document.querySelector('[data-anular-motor=diesel_recepcion]')" | Out-Null
    ClicHasta "document.querySelector('[data-anular-motor=diesel_recepcion]')" "!!document.querySelector('[data-motivo-anulacion]')" | Out-Null
    Teclear "document.querySelector('[data-motivo-anulacion]')" 'se registró con fecha equivocada'
    JS "(() => { const b = document.querySelector('[data-guardar-registro]'); b.click(); b.click(); b.click(); return true })()" | Out-Null
    SinPendientes | Out-Null
    Start-Sleep -Seconds 2
    $n = Q "select count(*) from fert_operaciones where tipo = 'anulacion' and datos->>'documento_id' = '$rec20'"
    OK ($n -eq '1') '6a: triple toque en «Anular» envía UNA operación' "operaciones $n"
    OK (-not (JS "!!document.querySelector('[data-rechazo]')")) '6b: sin aviso rojo ni «Error no clasificado»'

    # ================================================================ 7 · oscuro: el aviso ámbar se lee (QA-2 F1)
    JS "document.documentElement.dataset.tema = 'oscuro'" | Out-Null
    Start-Sleep -Milliseconds 300
    $contraste = JS @"
(() => {
  const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const v = m.slice(0,3).map(x => { x /= 255; return x <= 0.03928 ? x/12.92 : Math.pow((x+0.055)/1.055, 2.4) }); return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2] }
  const fondo = (el) => { while (el) { const b = getComputedStyle(el).backgroundColor; if (b && !/rgba\(0, 0, 0, 0\)|transparent/.test(b)) return b; el = el.parentElement } return 'rgb(17,22,29)' }
  const medir = (el) => { const a = lum(getComputedStyle(el).color), b = lum(fondo(el)); return Math.round(((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05))*10)/10 }
  const p = document.createElement('div'); p.innerHTML = '<div class=""rounded-xl bg-amber-50 p-3 text-sm text-amber-950""><p>Aviso ámbar</p></div><div class=""bg-amber-50 text-amber-900"">b</div><div class=""bg-red-50 text-red-900"">c</div><div class=""bg-sky-50 text-sky-900"">d</div><div class=""bg-violet-50 text-violet-800"">e</div><div class=""bg-emerald-50 text-emerald-800"">f</div>'
  document.body.appendChild(p)
  const r = [...p.querySelectorAll('div')].filter(d => d.className.includes('text-')).map(d => d.className.match(/text-[a-z]+-\d+/)[0] + ':' + medir(d))
  p.remove(); return r.join(' ')
})()
"@
    $minimo = ($contraste -split ' ' | ForEach-Object { [double]($_ -split ':')[1] } | Measure-Object -Minimum).Minimum
    OK ($minimo -ge 4.5) '7a: en oscuro los avisos (ámbar, rojo, celeste, violeta, verde) se leen (contraste ≥ 4,5)' $contraste
    JS "document.documentElement.dataset.tema = 'claro'" | Out-Null

    # ================================================================ 8 · sin señal: la ventana, la tarjeta y la base dicen lo mismo (F9)
    $t = AbrirMotores $A 'tanques'
    Start-Sleep -Seconds 2
    CDP 'Network.enable' | Out-Null
    CDP 'Network.emulateNetworkConditions' @{ offline = $true; latency = 0; downloadThroughput = -1; uploadThroughput = -1 } | Out-Null
    JS "window.dispatchEvent(new Event('offline'))" | Out-Null
    ClicHasta "document.querySelector('[data-recibir-diesel]')" "!!document.querySelector('[data-galones]')" | Out-Null
    Teclear "document.querySelector('[data-galones]')" '7'
    Guardar
    Esperar "!!document.querySelector('[data-confirmar-suma]')" 8000 | Out-Null
    $q8 = JS "(() => { const d = [...document.querySelectorAll('[data-confirmar-suma] dl > div')].pop(); return d ? d.innerText.replace(/\s+/g,' ') : '' })()"
    Confirmar | Out-Null
    Start-Sleep -Seconds 2
    $prometido = [double](([regex]'([\d.]+) gal').Match($q8).Groups[1].Value)
    $tarjeta = JS "document.querySelector('[data-tanque]')?.innerText.replace(/\s+/g,' ') || ''"
    OK ($tarjeta -match [regex]::Escape("$prometido")) '8a: sin señal la tarjeta del tanque muestra lo que prometió la ventana' "ventana «$q8» · tarjeta «$tarjeta»"
    CDP 'Network.emulateNetworkConditions' @{ offline = $false; latency = 0; downloadThroughput = -1; uploadThroughput = -1 } | Out-Null
    JS "window.dispatchEvent(new Event('online'))" | Out-Null
    SinPendientes 90000 | Out-Null
    Start-Sleep -Seconds 3
    OK ((Saldo $A.tanque_id) -eq $prometido) '8b: al volver la señal la base quedó en lo prometido' "base $(Saldo $A.tanque_id) · prometido $prometido"

    # ================================================================ 9 · supervisor: alerta, «Alinear» con triple clic (F8), botón rojo sin tapar (F5)
    $tokSup = Entrar-Como $f.personas.sup.email $f.personas.sup.clave
    $t = AbrirMotores $B 'tanques'
    $msAl = Esperar "!!document.querySelector('[data-alerta-flotante],[data-alerta-flotante-chip]')" 20000
    OK ($msAl -ge 0) '9a: el supervisor recibe «Revisar urgente»' "ms $msAl"
    $txtFlot = JS "document.querySelector('[data-alerta-explicacion]')?.innerText || ''"
    Cap '9a_flotante.png'
    # minimizar → botón rojo; no tapa los botones
    ClicEn "document.querySelector('[data-alerta-cerrar]')" | Out-Null
    Start-Sleep -Milliseconds 500
    $tapa = JS @"
(() => { const c = document.querySelector('[data-alerta-flotante-chip]'); if (!c) return 'sin chip'; window.scrollTo(0, document.body.scrollHeight); const rc = c.getBoundingClientRect();
  const bs = [...document.querySelectorAll('main button, main a[href]')].filter(b => b.offsetParent && !b.closest('[data-alerta-flotante-chip]'));
  const choca = bs.filter(b => { const r = b.getBoundingClientRect(); return r.bottom > rc.top && r.top < rc.bottom && r.right > rc.left && r.left < rc.right }).map(b => b.innerText.trim().slice(0,20));
  return choca.length ? 'tapa: ' + choca.join(', ') : 'ok' })()
"@
    OK ($tapa -eq 'ok') '9b: el botón rojo no tapa botones (con la página hasta abajo)' $tapa
    Ir "/alertas?r=$(Get-Random)"
    Esperar "!!document.querySelector('[data-lista-alertas] [data-alerta]')" 30000 | Out-Null
    Start-Sleep -Milliseconds 800
    $txtLista = JS "[...document.querySelectorAll('[data-alerta]')].map(x=>x.innerText).join(' || ')"
    OK ($txtFlot -and $txtLista.Contains($txtFlot)) '9c: la lista y la ventana dicen el MISMO texto' "ventana «$txtFlot»"
    $t = AbrirMotores $B 'tanques'
    ClicHasta "document.querySelector('[data-tanque]')" "!!document.querySelector('[data-alinear-visor-tanque]')" | Out-Null
    ClicHasta "document.querySelector('[data-alinear-visor-tanque]')" "!!document.querySelector('[data-alinear-confirmar]')" | Out-Null
    $antesAl = Q "select count(*) from mot_movimientos m join fert_operaciones o on o.id = m.operacion_id where m.tanque_id = '$($B.tanque_id)' and m.tipo = 'AJUSTE_VISOR' and o.datos->>'motivo' = 'Alinear con el visor'"
    JS "(() => { const b = document.querySelector('[data-alinear-confirmar]'); b.click(); b.click(); b.click(); return true })()" | Out-Null
    $msAv = Esperar "/Listo: el tanque quedó igual al visor|Ya cuadraba/.test(document.body.innerText)" 15000
    $msg = JS "(document.body.innerText.match(/Listo: el tanque quedó igual al visor|Ya cuadraba[^\n]*/) || [''])[0]"
    Start-Sleep -Seconds 2
    $despAl = Q "select count(*) from mot_movimientos m join fert_operaciones o on o.id = m.operacion_id where m.tanque_id = '$($B.tanque_id)' and m.tipo = 'AJUSTE_VISOR' and o.datos->>'motivo' = 'Alinear con el visor'"
    OK (([int]$despAl - [int]$antesAl) -eq 1) '9d: triple clic en «Alinear» = UN ajuste' "antes $antesAl · después $despAl"
    OK ($msg -eq 'Listo: el tanque quedó igual al visor') '9e: el mensaje final es «Listo» (no «Ya cuadraba»)' $msg
    OK ((Alerta $B.tanque_id) -like 'atendida|*') '9f: la alerta quedó atendida' (Alerta $B.tanque_id)
    $nav = JS "[...document.querySelectorAll('nav a, nav button')].filter(x=>x.offsetParent).map(x=>x.innerText.trim()).join(' | ')"
    OK ($nav -notmatch 'Campo: Campo') '9g: la barra de abajo no dice «Campo: Campo»' $nav
    $errs = Errores-Pagina
    OK (-not $errs) '9h: sin errores en la página' $errs
} catch {
    OK $false 'EXCEPCION' ($_.Exception.Message + ' @ ' + $_.InvocationInfo.ScriptLineNumber)
    try { Cap 'excepcion.png' } catch {}
} finally {
    Remove-Item "$PSScriptRoot\qa_usuario.local.json" -ErrorAction SilentlyContinue
    Terminar-QA
}
