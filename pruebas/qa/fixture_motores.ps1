# Fixture de Motores para QA con clics (2026-12-04). SOLO base de DESARROLLO (se verifica el ref; nunca toca producción).
#
#   powershell -ExecutionPolicy Bypass -File pruebas/qa/fixture_motores.ps1 -Accion crear
#   powershell -ExecutionPolicy Bypass -File pruebas/qa/fixture_motores.ps1 -Accion descuadrar -Estacion A -Galones -29
#   powershell -ExecutionPolicy Bypass -File pruebas/qa/fixture_motores.ps1 -Accion estado
#   powershell -ExecutionPolicy Bypass -File pruebas/qa/fixture_motores.ps1 -Accion borrar
#   (194) -Archivo <ruta.json>: otro fixture en paralelo (por defecto pruebas/qa/fixture_motores.local.json)
#   (194) -Accion descuadrar -Estacion A -Galones -29 -Alertar: además deja la alerta ABIERTA de verdad: `noex` (NO exento)
#         envía por la MISMA ruta REST de la app (rpc/fn_fert_sincronizar con su sesión) una recepción de HOY de 1 gal
#         (suma sin igualar: la diferencia sigue y la base crea la alerta). Sirve para probar «Alinear con el visor».
#   (194) -Accion reabrir -Estacion A: vuelve a abrir la alerta del tanque (estado abierta, sin lecturas) para repetir la prueba.
#
# crear: con un prefijo único QAX<fecha-hora> crea 5 usuarios con contraseña (API de administración de Supabase) y, con
#   pruebas/sql/_fixture_motores.sql (el MISMO de las pruebas SQL), sus roles propios y 3 estaciones REALES (no práctica):
#     noex   : Motores ver/registrar/anular + «Alertas · Ver» (NO exento) · custodio de la estación A
#     sup    : supervisor: Motores ver/configurar/anular + «Alertas · Ver» (puede «Alinear con el visor»)
#     solo   : SOLO Motores (ver/registrar), nada de Fertirriego · custodio de la estación B
#     adm    : administrador (rol de acceso total)
#     exento : Motores ver/registrar + «Registrar sin alertas de cuadre» · custodio de la estación C
#   Cada estación: motor real instalado, tanque de 300 gal y dos registros diarios del custodio: anteayer visor 100 → 90 y
#   ayer 90 → 80. Saldo 80 = visor 80 (cuadra). Los ids y las credenciales quedan en pruebas/qa/fixture_motores.local.json
#   (ignorado por git). Nadie está en modo pruebas.
# descuadrar: mueve el saldo de una estación sin tocar el visor (como si algo se hubiera registrado mal): la próxima
#   operación de una persona no exenta crea la alerta. Ej.: -Galones -29 deja 51 frente a un visor de 80.
#   Descuadre reproducible SIN este paso: recibir diésel con fecha de ANTEAYER (anterior al visor de ayer): no suma, el sistema
#   iguala al visor y avisa al supervisor.
# borrar: convierte las estaciones del fixture en práctica, borra TODO lo suyo y a las personas. Si una persona tiene registros
#   reales en otra parte (regla de la 192), se DESACTIVA y se informa. Al final verifica que no quedó nada.
param(
    [ValidateSet('crear', 'borrar', 'descuadrar', 'estado', 'reabrir')][string]$Accion = 'crear',
    [ValidateSet('A', 'B', 'C')][string]$Estacion = 'A',
    [decimal]$Galones = 0,
    [switch]$Alertar,
    [string]$Archivo = ''
)
$ErrorActionPreference = 'Stop'
$Raiz = (Resolve-Path "$PSScriptRoot\..\..").Path
if (-not $Archivo) { $Archivo = Join-Path $PSScriptRoot 'fixture_motores.local.json' }
elseif (-not [IO.Path]::IsPathRooted($Archivo)) { $Archivo = Join-Path (Get-Location) $Archivo }
$PSQL = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'

$envv = @{}
Get-Content "$Raiz\.env.local" | Where-Object { $_ -match '=' -and $_ -notmatch '^\s*#' } | ForEach-Object { $k, $x = $_ -split '=', 2; $envv[$k.Trim()] = $x.Trim().Trim('"') }
$URLB = $envv['NEXT_PUBLIC_SUPABASE_URL']; $SERV = $envv['SUPABASE_SERVICE_ROLE_KEY']; $DB = $envv['SUPABASE_DB_URL_DESARROLLO']; $ANON = $envv['NEXT_PUBLIC_SUPABASE_ANON_KEY']
if ($URLB -notmatch 'ifzwqdstpoyoidsflvuo' -or $DB -notmatch 'ifzwqdstpoyoidsflvuo') { throw 'La configuración NO apunta a la base de DESARROLLO: cancelado.' }
$hServ = @{ apikey = $SERV; Authorization = "Bearer $SERV" }

function Sql([string]$texto) {
    $tmp = Join-Path $env:TEMP ("fx_motores_" + [guid]::NewGuid().ToString('N') + '.sql')
    [IO.File]::WriteAllText($tmp, $texto, (New-Object Text.UTF8Encoding($false)))
    try {
        $env:PGCLIENTENCODING = 'UTF8'
        # los avisos de psql (NOTICE) salen por stderr: en PowerShell 5.1 no deben cortar el script
        $antes = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        $salida = & $PSQL $DB -X -1 -v ON_ERROR_STOP=1 -q -At -f $tmp 2>&1
        $codigo = $LASTEXITCODE; $ErrorActionPreference = $antes
        if ($codigo -ne 0) { throw "psql falló: $($salida -join ' | ')" }
        return ($salida | ForEach-Object { "$_" })
    } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}
function Leer-Fixture {
    if (-not (Test-Path $Archivo)) { throw "No hay fixture creado ($Archivo)." }
    return (Get-Content $Archivo -Raw -Encoding utf8 | ConvertFrom-Json)
}
function Lista-Uuid($xs) { return "array[" + (($xs | ForEach-Object { "'$_'" }) -join ',') + "]::uuid[]" }

if ($Accion -eq 'crear') {
    if (Test-Path $Archivo) { throw "Ya hay un fixture ($Archivo). Bórralo primero con -Accion borrar." }
    $pref = 'QAX' + (Get-Date -Format 'yyMMddHHmmss')
    $claves = 'noex', 'sup', 'solo', 'adm', 'exento'
    $cred = [ordered]@{}
    try {
        foreach ($k in $claves) {
            $email = "$($pref.ToLower()).$k@desarrollo.local"
            $clave = "Qa-$(Get-Random -Maximum 999999)-x$(Get-Random -Maximum 999999)"
            $u = Invoke-RestMethod -Method Post -Uri "$URLB/auth/v1/admin/users" -Headers $hServ -ContentType 'application/json' -Body (@{ email = $email; password = $clave; email_confirm = $true } | ConvertTo-Json)
            $cred[$k] = [ordered]@{ id = $u.id; email = $email; clave = $clave }
        }
        $ins = ($claves | ForEach-Object { "('$_', '$($cred[$_].id)')" }) -join ', '
        $fx = ($Raiz -replace '\\', '/') + '/pruebas/sql/_fixture_motores.sql'
        $salida = Sql @"
create temp table fx_in (clave text primary key, perfil_id uuid not null);
insert into fx_in values $ins;
select set_config('fx.prefijo', '$pref', false);
select set_config('fx.estaciones', 'ABC', false);
\i '$fx'
select json_build_object('prefijo', f.prefijo, 'hoy', f.hoy,
       'roles', json_build_object('noex', f.rol_noex, 'sup', f.rol_sup, 'solo', f.rol_solo, 'exento', f.rol_exento),
       'estaciones', (select json_agg(json_build_object('letra', e.letra, 'custodio', e.custodio, 'estacion_id', e.est, 'equipo_id', e.eq, 'tanque_id', e.tanque,
                              'nombre', (select nombre from estaciones_riego where id = e.est), 'tanque', (select nombre from mot_tanques where id = e.tanque),
                              'saldo', public._mot_saldo_actual(e.tanque)) order by e.letra) from fx_est e))
  from fx f;
"@
        $json = ($salida | Where-Object { $_ -match '^\{' } | Select-Object -Last 1)
        if (-not $json) { throw "El fixture no devolvió datos: $($salida -join ' | ')" }
        $datos = $json | ConvertFrom-Json
        $todo = [ordered]@{ creado = (Get-Date).ToString('s'); prefijo = $datos.prefijo; hoy = $datos.hoy; personas = $cred; roles = $datos.roles; estaciones = $datos.estaciones }
        ($todo | ConvertTo-Json -Depth 6) | Set-Content -Encoding utf8 $Archivo
        Write-Output "OK fixture creado: $($datos.prefijo) (desarrollo)"
        foreach ($e in $datos.estaciones) { Write-Output ("  Estación {0}: «{1}» · tanque «{2}» · saldo {3} gal · custodio {4}" -f $e.letra, $e.nombre, $e.tanque, $e.saldo, $e.custodio) }
        foreach ($k in $claves) { Write-Output ("  {0,-7} {1}  ({2})" -f $k, $cred[$k].email, $cred[$k].id) }
        Write-Output "  Contraseñas y ids: $Archivo"
    } catch {
        # nada a medias: se quitan los usuarios ya creados (la transacción SQL se deshace sola)
        foreach ($k in $cred.Keys) { try { Invoke-RestMethod -Method Delete -Uri "$URLB/auth/v1/admin/users/$($cred[$k].id)" -Headers $hServ | Out-Null } catch {} }
        throw
    }
    exit 0
}

$f = Leer-Fixture
$ests = @($f.estaciones | ForEach-Object { $_.estacion_id })
$tqs = @($f.estaciones | ForEach-Object { $_.tanque_id })
$eqs = @($f.estaciones | ForEach-Object { $_.equipo_id })
$pers = @($f.personas.PSObject.Properties | ForEach-Object { $_.Value.id })
$roles = @($f.roles.PSObject.Properties | ForEach-Object { $_.Value } | Where-Object { $_ })

if ($Accion -eq 'estado') {
    Sql @"
select e.letra || ' · saldo ' || round(c.saldo, 2) || ' · visor ' || coalesce(round(c.esperado, 2)::text, '—') || ' · diferencia ' || round(c.diferencia, 2)
       || ' · alerta ' || coalesce((select a.estado from alertas a where a.clave = 'cuadre|' || t.id), 'ninguna')
  from (values $((($f.estaciones | ForEach-Object { "('$($_.letra)', '$($_.tanque_id)'::uuid)" }) -join ', '))) e(letra, tq)
  join mot_tanques t on t.id = e.tq
  cross join lateral public._mot_cuadre_tanque(t.id) c
 order by 1;
"@
    exit 0
}

if ($Accion -eq 'descuadrar') {
    if ($Galones -eq 0) { throw 'Indica -Galones (negativo = faltan, positivo = sobran).' }
    $tq = ($f.estaciones | Where-Object { $_.letra -eq $Estacion }).tanque_id
    $g = $Galones.ToString([Globalization.CultureInfo]::InvariantCulture)
    Sql @"
select public._mot_mover(public._mot_op_realineo('QA: descuadre de prueba'), '$tq'::uuid, t.material_id, 'AJUSTE_VISOR', $g, now() - interval '3 days', 'fixture', null)
  from mot_tanques t where t.id = '$tq';
select 'OK estación $Estacion · saldo ' || round(c.saldo, 2) || ' · visor ' || round(c.esperado, 2) || ' · diferencia ' || round(c.diferencia, 2) from public._mot_cuadre_tanque('$tq') c;
"@
    if ($Alertar) {
        # la alerta real: una operación de una persona NO exenta por la misma ruta que usa la app (sesión de noex + REST)
        $est = $f.estaciones | Where-Object { $_.letra -eq $Estacion }
        $quien = if ($Estacion -eq 'A') { $f.personas.noex } elseif ($Estacion -eq 'B') { $f.personas.solo } else { throw 'La estación C es del exento: no crea alerta.' }
        $ses = Invoke-RestMethod -Method Post -Uri "$URLB/auth/v1/token?grant_type=password" -Headers @{ apikey = $ANON } -ContentType 'application/json' -Body (@{ email = $quien.email; password = $quien.clave } | ConvertTo-Json)
        $ahora = (Get-Date).ToUniversalTime().ToString('o')
        $op = @{ id = [guid]::NewGuid().ToString(); tipo = 'diesel_recibir'; creado_en = $ahora; enviado_en = $ahora; inmediato = $true
                 ubicacion = @{ lat = 13.3; lon = -87.2 }
                 datos = @{ tanque_id = $est.tanque_id; estacion_id = $est.estacion_id; galones = 1; fecha_hora = (Get-Date).AddMinutes(-2).ToUniversalTime().ToString('o') } }
        $cuerpo = '{"p_ops":[' + ($op | ConvertTo-Json -Depth 5 -Compress) + ']}'
        $r = Invoke-RestMethod -Method Post -Uri "$URLB/rest/v1/rpc/fn_fert_sincronizar" -Headers @{ apikey = $ANON; Authorization = "Bearer $($ses.access_token)" } -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($cuerpo))
        Write-Output ("  envío de {0}: {1} {2}" -f $quien.email, $r[0].estado, $r[0].mensaje)
        Sql "select 'ALERTA ' || coalesce((select a.estado || ' · versión ' || a.version || ' · ' || a.cuerpo from alertas a where a.clave = 'cuadre|$tq'), 'ninguna');"
    }
    exit 0
}

if ($Accion -eq 'reabrir') {
    $tq = ($f.estaciones | Where-Object { $_.letra -eq $Estacion }).tanque_id
    Sql @"
delete from alertas_lecturas where alerta_id in (select id from alertas where clave = 'cuadre|$tq');
update alertas set estado = 'abierta', atendida_at = null, atendida_por = null, atendida_nota = null, resuelta_at = null,
       version = version + 1, actualizada_at = now() where clave = 'cuadre|$tq';
select 'ALERTA ' || coalesce((select a.estado || ' · versión ' || a.version from alertas a where a.clave = 'cuadre|$tq'), 'ninguna (primero -Accion descuadrar -Alertar)');
"@
    exit 0
}

# ---------------------------------------------------------------- borrar
$E = Lista-Uuid $ests; $T = Lista-Uuid $tqs; $Q = Lista-Uuid $eqs; $P = Lista-Uuid $pers
$R = if ($roles.Count) { "array[" + ($roles -join ',') + "]::smallint[]" } else { "array[]::smallint[]" }
$salida = Sql @"
-- 1) lo de las estaciones del fixture pasa a PRÁCTICA (así no bloquea el borrado de personas, regla 192) y se borra todo
update estaciones_riego set prueba_de = id where id = any($E);
select set_config('mot.libro_permitir', 'on', true);
select set_config('fert.libro_permitir', 'on', true);
delete from alertas_lecturas where alerta_id in (select id from alertas where estacion_id = any($E) or clave = any(array(select 'cuadre|' || x from unnest($T) x)));
delete from alertas where estacion_id = any($E) or clave = any(array(select 'cuadre|' || x from unnest($T) x));
delete from fert_operaciones where estacion_id = any($E) or id in (select id from mot_asignaciones where equipo_id = any($Q))
                              or id in (select operacion_id from mot_movimientos where tanque_id = any($T));
delete from mot_movimientos where tanque_id = any($T);
delete from mot_saldos where tanque_id = any($T);
delete from mot_visor_orden where tanque_id = any($T);   -- 194
delete from mot_registros where equipo_id = any($Q) or estacion_id = any($E);
delete from mot_recepciones where estacion_id = any($E);
delete from mot_devoluciones where estacion_id = any($E);
delete from mot_mantenimientos where equipo_id = any($Q);
delete from mot_asignaciones where equipo_id = any($Q);
delete from mot_reemplazos where estacion_id = any($E) or origen_estacion_id = any($E);
delete from mot_custodias where equipo_id = any($Q);
delete from mot_motores where equipo_id = any($Q);
delete from mot_tanques where id = any($T);
delete from fert_relevos where estacion_id = any($E);
delete from fert_custodia where estacion_id = any($E);
delete from perfiles_estaciones where estacion_id = any($E);
delete from estaciones_riego where id = any($E);
delete from equipos where id = any($Q);
-- 2) personas: se borran; quien tenga registros reales en otra parte se DESACTIVA (regla 192)
do `$`$
declare p uuid;
begin
    foreach p in array $P loop
        begin
            delete from fert_llaves where perfil_id = p;
            delete from registro_errores where usuario_id = p;
            delete from registro_salud where usuario_id = p;
            delete from alertas_envios where perfil_id = p;
            delete from auth.users where id = p;
            delete from public.perfiles where id = p;
        exception when others then
            update public.perfiles set activo = false where id = p;
            update auth.users set banned_until = 'infinity' where id = p;   -- ya no puede entrar con la contraseña del archivo
            raise notice 'DESACTIVADA % (no se pudo borrar: %)', p, sqlerrm;
        end;
    end loop;
end `$`$;
-- 3) roles propios (si nadie más los usa)
do `$`$
declare r smallint;
begin
    foreach r in array $R loop
        begin
            delete from public.permisos where rol_id = r;
            delete from seguridad.perfiles_roles where rol_id = r and perfil_id not in (select id from public.perfiles where activo);
            delete from public.roles where id = r;
        exception when others then
            raise notice 'ROL % no se borró: %', r, sqlerrm;
        end;
    end loop;
end `$`$;
select set_config('mot.libro_permitir', 'off', true);
select set_config('fert.libro_permitir', 'off', true);
-- 4) verificación
select 'QUEDAN estaciones=' || (select count(*) from estaciones_riego where id = any($E))
    || ' tanques=' || (select count(*) from mot_tanques where id = any($T))
    || ' motores=' || (select count(*) from mot_motores where equipo_id = any($Q))
    || ' movimientos=' || (select count(*) from mot_movimientos where tanque_id = any($T)) || (select case when count(*) > 0 then ' orden_visor=' || count(*) else '' end from mot_visor_orden where tanque_id = any($T))
    || ' operaciones=' || (select count(*) from fert_operaciones where estacion_id = any($E))
    || ' personas_activas=' || (select count(*) from perfiles where id = any($P) and activo)
    || ' personas_desactivadas=' || (select count(*) from perfiles where id = any($P) and not activo)
    || ' usuarios_auth=' || (select count(*) from auth.users where id = any($P))
    || ' roles=' || (select count(*) from roles where id = any($R));
"@
$linea = $salida | Where-Object { $_ -like 'QUEDAN*' } | Select-Object -Last 1
$avisos = $salida | Where-Object { $_ -cmatch 'DESACTIVADA [0-9a-f]|ROL [0-9]' }
$avisos | ForEach-Object { Write-Output "  $_" }
Write-Output $linea
$limpio = $linea -match 'estaciones=0 tanques=0 motores=0 movimientos=0 operaciones=0 personas_activas=0 personas_desactivadas=0 usuarios_auth=0 roles=0$'
# regla de la 192: quien tiene registros reales en OTRA parte no se borra, se desactiva (y no puede entrar): es lo esperado
$soloDesactivadas = $linea -match 'estaciones=0 tanques=0 motores=0 movimientos=0 operaciones=0 personas_activas=0 '
if ($limpio) {
    Remove-Item $Archivo
    Write-Output 'OK fixture borrado por completo: no quedó nada.'
} elseif ($soloDesactivadas) {
    Remove-Item $Archivo
    Write-Output 'OK fixture borrado. Algunas personas quedaron DESACTIVADAS y bloqueadas (tienen registros reales en otra parte; regla 192): ver arriba.'
} else {
    Write-Output "ATENCIÓN: quedó algo (ver arriba). El archivo $Archivo se conserva para revisar."
    exit 1
}
