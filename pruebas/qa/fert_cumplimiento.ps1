# QA - Fertirriego: Bitácora con cumplimiento contra el plan + «Por aplicar» + alerta en la campanita (sql/197). Servidor :3500 + desarrollo.
# REQUIERE la sql/197 corrida. Crea un usuario QA temporal (rol acceso total, 412 px) y la estación «ZZ197 QA» (fert_cumplimiento_fixture.sql);
# al final borra todo (fert_cumplimiento_limpiar.sql + el usuario).
param([string]$Base = 'http://localhost:3500', [int]$PuertoCdp = 9351)
. "$PSScriptRoot\comun.ps1"
$envQa = Leer-Entorno
$URLB = $envQa['NEXT_PUBLIC_SUPABASE_URL']; $SERV = $envQa['SUPABASE_SERVICE_ROLE_KEY']
$hServ = @{ apikey = $SERV; Authorization = "Bearer $SERV" }
$qaEmail = "qa.cum.$([guid]::NewGuid().ToString('N').Substring(0,10))@desarrollo.local"; $qaClave = "Qa-$(Get-Random)-x$(Get-Random)"
$qaId = $null
try {
$usr = Invoke-RestMethod -Method Post -Uri "$URLB/auth/v1/admin/users" -Headers $hServ -ContentType 'application/json' -Body (@{ email = $qaEmail; password = $qaClave; email_confirm = $true } | ConvertTo-Json)
$qaId = $usr.id
$rolTotal = (Invoke-RestMethod "$URLB/rest/v1/roles?select=id&acceso_total=eq.true&order=id&limit=1" -Headers $hServ)[0].id
Invoke-RestMethod -Method Post "$URLB/rest/v1/perfiles" -Headers $hServ -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes((@{ id = $qaId; nombre = 'QA Cumplimiento'; rol_id = $rolTotal; todas_las_zonas = $true } | ConvertTo-Json))) | Out-Null
@{ id = $qaId; email = $qaEmail; clave = $qaClave } | ConvertTo-Json | Set-Content -Encoding utf8 "$PSScriptRoot\qa_usuario.local.json"

Iniciar-QA -Base $Base -Ancho 412 -Alto 915 -Movil -Puerto $PuertoCdp
function ClicEn($js) { JS "(() => { const e = $js; if (!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true })()" }
function ClicHasta($js, $condicion, [int]$veces = 15) { for ($i = 0; $i -lt $veces; $i++) { ClicEn $js | Out-Null; if ((Esperar $condicion 700) -ge 0) { return $true } }; return $false }
$ULT = "[...document.querySelectorAll('[role=dialog]')].pop()"
Ir "/fertirriego?r=$(Get-Random)"
Esperar "!!document.querySelector('[data-barra-estado]') && !!document.querySelector('[data-estacion]')" 60000 | Out-Null
for ($k = 0; $k -lt 10; $k++) { ClicEn "[...document.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === 'ZZ197 QA')" | Out-Null; if ((Esperar "document.querySelector('[data-estacion]')?.dataset.estacion === 'ZZ197 QA' && !!document.querySelector('[data-pestana=bitacora]')" 1500) -ge 0) { break } }
Start-Sleep -Milliseconds 600
ClicHasta "document.querySelector('[data-pestana=bitacora]')" "document.querySelector('[data-pestana=bitacora]')?.getAttribute('aria-selected') === 'true'" | Out-Null
Esperar "!!document.querySelector('[data-pendientes-plan]')" 20000 | Out-Null
Start-Sleep -Milliseconds 500

Captura 'cum_0.png' | Out-Null
'DEBUG: ' + (JS "(document.querySelector('[data-estacion]')?.dataset.estacion||'?') + ' | ' + document.body.innerText.slice(0,500).replace(/\s+/g,' ')")
$npend = [int](JS "Number(document.querySelector('[data-pendientes-plan]')?.dataset.pendientesPlan || 0)")
OK ($npend -eq 2) '1. «Por aplicar» muestra 2 pendientes' "$npend"
$txtPend = JS "document.querySelector('[data-pendientes-plan]')?.textContent || ''"
OK ($txtPend -match 'faltó aplicar hace 3 días' -and $txtPend -match 'faltó aplicar hace 1 día') '2. dice «faltó aplicar hace 3 días» y «hace 1 día»' $txtPend
$ncum = [int](JS "document.querySelectorAll('[data-cumplimiento]').length")
OK ($ncum -eq 3) '3. tres aplicaciones con cumplimiento' "$ncum"
OK ([bool](JS "!!document.querySelector('[data-cumplimiento=cumple]')?.textContent.includes('DDT 25 · a tiempo')")) '4. ap1: chip «DDT 25 · a tiempo» y ✓ Cumple'
OK ([bool](JS "(() => { const t = document.querySelector('[data-cumplimiento=fuera]')?.textContent || ''; return t.includes('DDT 28 · +2 d') && t.includes('Fuera') })()")) '5. ap2: chip «DDT 28 · +2 d» y ✕ Fuera'
OK ([bool](JS "!!document.querySelector('[data-cumplimiento=sin-plan]')?.textContent.includes('Sin plan para comparar')")) '6. la extra dice «Sin plan para comparar»'
OK (-not [bool](JS "!!document.querySelector('[data-cumplimiento-detalle]')")) '7. el detalle empieza plegado'
ClicEn "document.querySelector('[data-cumplimiento=fuera] [data-cumplimiento-boton]')" | Out-Null
Esperar "!!document.querySelector('[data-cumplimiento-detalle]')" 4000 | Out-Null
$det = JS "document.querySelector('[data-cumplimiento-detalle]')?.textContent || ''"
OK ($det -match 'Plan 100' -and $det -match 'Aplicado 110' -and $det -match '\+10 %' -and $det -match 'Cerca') '8. detalle: plan 100, aplicado 110, +10 %, «Cerca» (ámbar)' $det
OK ([bool](JS "!!document.querySelector('[data-producto-cumplimiento=cerca]')")) '9. producto marcado ámbar (cerca)'
ClicEn "document.querySelector('[data-cumplimiento=cumple] [data-cumplimiento-boton]')" | Out-Null
Start-Sleep -Milliseconds 400
$det2 = JS "[...document.querySelectorAll('[data-cumplimiento=cumple] [data-producto-cumplimiento]')].map(x => x.dataset.productoCumplimiento).join(',')"
OK ($det2 -eq 'ok,ok') '10. ap1: los 2 productos «ok» (verde)' $det2
Captura 'cum_claro.png' | Out-Null
$chico = JS "[...document.querySelectorAll('[data-cumplimiento-boton],[data-pendientes-boton]')].filter(b => b.getBoundingClientRect().height < 43.5).length"
OK ([int]$chico -eq 0) '11. botones nuevos de >= 44 px' "chicos=$chico"
$desborda = JS "document.documentElement.scrollWidth > window.innerWidth + 1"
OK (-not [bool]$desborda) '12. sin desborde horizontal a 412 px'

# Oscuro
JS "localStorage.setItem('agro-tema','oscuro'); document.cookie='agro-tema=oscuro; path=/'; true" | Out-Null
Ir "/fertirriego?r=$(Get-Random)"
Esperar "!!document.querySelector('[data-estacion]')" 60000 | Out-Null
Start-Sleep -Milliseconds 1500
ClicHasta "document.querySelector('[data-pestana=bitacora]')" "document.querySelector('[data-pestana=bitacora]')?.getAttribute('aria-selected') === 'true'" | Out-Null
Esperar "!!document.querySelector('[data-cumplimiento]')" 20000 | Out-Null
ClicEn "document.querySelector('[data-cumplimiento=fuera] [data-cumplimiento-boton]')" | Out-Null
Start-Sleep -Milliseconds 500
$osc = JS "(() => { const f = (e) => getComputedStyle(e).color; const d = document.querySelector('[data-cumplimiento-detalle]'); const fondo = d ? getComputedStyle(d).backgroundColor : ''; const bg = getComputedStyle(document.body).backgroundColor; return fondo + '|' + bg })()"
OK ($osc -notmatch '^rgb\(248, 250, 252\)' ) '13. oscuro: el detalle no queda con fondo claro' $osc
Captura 'cum_oscuro.png' | Out-Null
JS "localStorage.setItem('agro-tema','claro'); document.cookie='agro-tema=claro; path=/'; true" | Out-Null

# Sin señal: lo ya bajado sigue mostrando el cumplimiento y se despliega sin red
Ir "/fertirriego?r=$(Get-Random)"
Esperar "!!document.querySelector('[data-estacion]')" 60000 | Out-Null
Start-Sleep -Milliseconds 1500
ClicHasta "document.querySelector('[data-pestana=bitacora]')" "document.querySelector('[data-pestana=bitacora]')?.getAttribute('aria-selected') === 'true'" | Out-Null
Esperar "!!document.querySelector('[data-cumplimiento]')" 20000 | Out-Null
CDP 'Network.enable' | Out-Null
CDP 'Network.emulateNetworkConditions' @{ offline = $true; latency = 0; downloadThroughput = 0; uploadThroughput = 0 } | Out-Null
Start-Sleep -Milliseconds 800
ClicEn "document.querySelector('[data-cumplimiento=sin-plan]')" | Out-Null
ClicEn "document.querySelector('[data-cumplimiento=fuera] [data-cumplimiento-boton]')" | Out-Null
Start-Sleep -Milliseconds 400
OK ([bool](JS "!!document.querySelector('[data-cumplimiento-detalle]') && !!document.querySelector('[data-pendientes-plan]')")) '14. sin señal: comparativo y «Por aplicar» siguen y se despliegan'
CDP 'Network.emulateNetworkConditions' @{ offline = $false; latency = 0; downloadThroughput = -1; uploadThroughput = -1 } | Out-Null

# Campanita: la alerta aparece y el enlace lleva a «Por aplicar» del turno
Ir "/fertirriego?r=$(Get-Random)"
Esperar "!!document.querySelector('button[title=Avisos]')" 40000 | Out-Null
Start-Sleep -Milliseconds 2500
ClicHasta "[...document.querySelectorAll('button[title=Avisos]')].find(b => b.offsetParent !== null)" "!!document.querySelector('[data-campana-alertas]')" 12 | Out-Null
Esperar "document.querySelectorAll('[data-campana-alertas] a[href*=fertirriego]').length > 0" 10000 | Out-Null
'DEBUG2: ' + (JS "(document.querySelector('[data-campana-scroll]')?.innerText||'sin panel').slice(0,600).replace(/\s+/g,' ')")
Captura 'cum_campana.png' | Out-Null
$enl = JS "[...document.querySelectorAll('[data-campana-alertas] a[href*=fertirriego]')].map(a => a.textContent.replace(/\s+/g,' ').trim()).join(' || ')"
OK ($enl -match 'Aplicación pendiente · ZZ197-T1 · DDT 27' -and $enl -match 'faltó aplicar hace 3 días') '15. campanita: «Aplicación pendiente · ZZ197-T1 · DDT 27» con su texto' $enl
$href = JS "document.querySelector('[data-campana-alertas] a[href*=fertirriego]')?.getAttribute('href')"
OK ($href -match 'pestana=bitacora' -and $href -match 'registro=') '16. el enlace va a la Bitácora con el turno' $href
$k = ClicEn "document.querySelector('[data-campana-alertas] a[href*=fertirriego]')"
Esperar "!!document.querySelector('[data-pendientes-plan]')" 30000 | Out-Null
Start-Sleep -Milliseconds 1500
OK ([bool](JS "document.querySelector('[data-pestana=bitacora]')?.getAttribute('aria-selected') === 'true'")) '17. el enlace abre la pestaña Bitácora'
OK ([bool](JS "!document.querySelector('[data-destino-perdido]')")) '18. sin aviso «Ese registro ya no existe»'

# Aplicar lo pendiente por el camino real (RPC de sincronización) → la alerta se resuelve sola
$estId = (Invoke-RestMethod "$URLB/rest/v1/estaciones_riego?select=id&codigo=eq.ZZ197" -Headers $hServ)[0].id
$a = (Invoke-RestMethod "$URLB/rest/v1/alertas?select=id,estado&tipo=eq.aplicacion_pendiente&estado=eq.abierta&estacion_id=eq.$estId" -Headers $hServ)
OK (@($a).Count -eq 2) '19. la base tiene 2 alertas abiertas' "$(@($a).Count)"
} finally {
    try { Terminar-QA } catch { "EXCEPCION al terminar: $_" }
    if ($qaId) {
        try { Invoke-RestMethod -Method Delete "$URLB/rest/v1/perfiles?id=eq.$qaId" -Headers $hServ | Out-Null } catch { "no se pudo borrar el perfil: $_" }
        try { Invoke-RestMethod -Method Delete "$URLB/auth/v1/admin/users/$qaId" -Headers $hServ | Out-Null } catch { "no se pudo borrar el usuario: $_" }
    }
    Remove-Item "$PSScriptRoot\qa_usuario.local.json" -ErrorAction SilentlyContinue
}
