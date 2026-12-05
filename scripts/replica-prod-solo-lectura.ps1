<#
  Réplica LOCAL de PRODUCCIÓN para probar SQL pendientes con datos reales. Producción SOLO se lee.

  Pasos: (1) initdb + arranque de una réplica nueva con stubs de Supabase; (2) volcado de producción en SOLO LECTURA
  (pg_dump esquema + datos de public y seguridad) y carga; (3) aplica los SQL pedidos (-1, ON_ERROR_STOP, dos corridas) con tiempos.

  Uso (la URL va en una variable de entorno, nunca en el script):
    $env:SUPABASE_DB_URL_PRODUCCION = '...'     # o se lee de -ArchivoEnv (solo esa variable)
    .\scripts\replica-prod-solo-lectura.ps1 -Carpeta C:\ruta\pg_qa_prod -Puerto 5498 -Sql 188,189,190,191,192,193
  Parámetros: -SoloSql (no vuelve a volcar; solo aplica SQL a una réplica ya cargada), -ExcluirDatos (tablas sin datos).
  Apagar: pg_ctl -D <Carpeta> stop -m fast
#>
param(
  [Parameter(Mandatory)][string]$Carpeta,
  [int]$Puerto = 5498,
  [int[]]$Sql = @(),
  [string]$ArchivoEnv = (Join-Path $PSScriptRoot '..\.env.produccion.local'),
  [string]$RefProduccion = 'ooxoqopaiavfhfxxtzgh',
  [string]$NombreBd = 'prod',
  [string[]]$ExcluirDatos = @(),
  [switch]$SoloSql
)
$ErrorActionPreference = 'Stop'
$bin = 'C:\Program Files\PostgreSQL\17\bin'
$env:Path = "$bin;$env:Path"; $env:PGCLIENTENCODING = 'UTF8'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$local = @('-h', 'localhost', '-p', "$Puerto", '-U', 'postgres', '-X')

# Los avisos (WARNING/NOTICE) que psql escribe en stderr NO son errores: solo cuenta el código de salida.
function Ejecutar($exe, [string[]]$a) { $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { & $exe @a 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }; if ($LASTEXITCODE -ne 0) { throw "$exe terminó con código $LASTEXITCODE" } }

# --- Origen: validar ref de producción y solo lectura (se omite con -SoloSql) -------------
$url = $env:SUPABASE_DB_URL_PRODUCCION
if (-not $SoloSql) {
  if (-not $url -and (Test-Path $ArchivoEnv)) {
    $l = Get-Content $ArchivoEnv | Where-Object { $_ -match '^SUPABASE_DB_URL_PRODUCCION=' } | Select-Object -First 1
    if ($l) { $url = $l.Substring($l.IndexOf('=') + 1).Trim().Trim('"') }
  }
  if (-not $url) { throw 'Falta SUPABASE_DB_URL_PRODUCCION (variable de entorno o archivo).' }
  if ($url -notmatch [regex]::Escape($RefProduccion)) { throw 'La URL de origen NO es el proyecto de producción. Abortado.' }
  # El pooler de Supabase ignora PGOPTIONS: se fuerza por sesión en cada psql ($roSet) y se verifica en la misma sesión.
  $ro = ((& psql $url -X -At -c 'set default_transaction_read_only=on' -c 'show transaction_read_only') | Select-Object -Last 1).Trim()
  if ($ro -ne 'on') { throw 'La conexión de origen no está en solo lectura. Abortado.' }
  Write-Host 'Origen: producción, solo lectura confirmada.' -ForegroundColor Green
}

# --- 1. Réplica ------------------------------------------------------------------------------
if (-not (Test-Path (Join-Path $Carpeta 'PG_VERSION'))) {
  Ejecutar initdb @('-D', $Carpeta, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C')
}
& pg_ctl -D $Carpeta status *> $null
if ($LASTEXITCODE -ne 0) {
  Ejecutar pg_ctl @('-D', $Carpeta, '-o', "-p $Puerto -c fsync=off -c synchronous_commit=off -c full_page_writes=off", '-l', (Join-Path $Carpeta 'log.txt'), '-w', 'start')
}

if (-not $SoloSql) {
  $existe = (& psql @local -d postgres -At -c "select 1 from pg_database where datname='$NombreBd'")
  if ($existe) { throw "La base $NombreBd ya existe en la réplica. Bórrala (dropdb) o usa -SoloSql." }
  Ejecutar psql @($local + @('-d', 'postgres', '-q', '-c', "create database $NombreBd"))
  $d = @($local + @('-d', $NombreBd, '-v', 'ON_ERROR_STOP=1', '-q'))
  $stub = @'
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator noinherit login; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_admin') then create role supabase_admin superuser nologin; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_storage_admin') then create role supabase_storage_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname='dashboard_user') then create role dashboard_user nologin; end if;
end $$;
create schema if not exists extensions; create schema if not exists auth; create schema if not exists storage; create schema if not exists realtime;
create schema if not exists net; create schema if not exists cron; create schema if not exists graphql_public; create schema if not exists vault;
create table auth.users (instance_id uuid, id uuid primary key, aud text, role text, email text, encrypted_password text, email_confirmed_at timestamptz,
  invited_at timestamptz, confirmation_token text, confirmation_sent_at timestamptz, recovery_token text, recovery_sent_at timestamptz,
  email_change_token_new text, email_change text, email_change_sent_at timestamptz, last_sign_in_at timestamptz, raw_app_meta_data jsonb,
  raw_user_meta_data jsonb, is_super_admin boolean, created_at timestamptz, updated_at timestamptz, phone text, phone_confirmed_at timestamptz,
  phone_change text, phone_change_token text, phone_change_sent_at timestamptz, confirmed_at timestamptz, email_change_token_current text,
  email_change_confirm_status smallint, banned_until timestamptz, reauthentication_token text, reauthentication_sent_at timestamptz,
  is_sso_user boolean default false, deleted_at timestamptz, is_anonymous boolean default false);
create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create or replace function auth.role() returns text language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $f$;
create or replace function auth.jwt() returns jsonb language sql stable as $f$ select '{}'::jsonb $f$;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid() primary key, bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
create or replace function storage.foldername(n text) returns text[] language sql immutable as $f$ select string_to_array(n, '/') $f$;
create table cron.job (jobid bigserial primary key, schedule text, command text, jobname text);
create or replace function cron.schedule(a text, b text, c text default null) returns bigint language sql as $f$ select 1::bigint $f$;
create or replace function cron.unschedule(a text) returns boolean language sql as $f$ select true $f$;
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $f$ select 1::bigint $f$;
create publication supabase_realtime;
create extension if not exists pgcrypto schema extensions; create extension if not exists "uuid-ossp" schema extensions;
create extension if not exists pg_trgm schema extensions;
create extension if not exists unaccent schema extensions;
grant usage on schema extensions, auth, storage, realtime, net to anon, authenticated, service_role;
alter database prod set search_path = "$user", public, extensions;
'@.Replace('alter database prod', "alter database $NombreBd")
  $stubF = Join-Path $Carpeta 'stub.sql'; Set-Content -Encoding utf8 $stubF $stub
  Ejecutar psql @($d + @('-f', $stubF))

  # --- 2. Volcado de producción (solo lectura) y carga --------------------------------------
  $dump = Join-Path $Carpeta 'volcado'; New-Item -ItemType Directory -Force $dump | Out-Null
  $esq = Join-Path $dump 'esquema.sql'; $dat = Join-Path $dump 'datos.sql'
  Ejecutar pg_dump @($url, '--schema-only', '-n', 'public', '-n', 'seguridad', '--no-owner', '--no-privileges', '-f', $esq)
  $excl = @(); foreach ($t in $ExcluirDatos) { $excl += @('--exclude-table-data', $t) }
  Ejecutar pg_dump @(@($url) + @('--data-only', '-n', 'public', '-n', 'seguridad', '--disable-triggers', '-f', $dat) + $excl)
  # usuarios: solo las columnas del stub, sin correos reales (datos personales no salen de la réplica en claro)
  $usr = (& psql $url -X -At -c 'set default_transaction_read_only=on' -c "select count(*) from auth.users" | Select-Object -Last 1)
  Write-Host "auth.users en origen: $usr (se crean stubs anónimos con los mismos id)" -ForegroundColor Cyan
  $ids = Join-Path $dump 'ids_usuarios.txt'
  Ejecutar psql @($url, '-X', '-At', '-c', 'set default_transaction_read_only=on', '-c', "select id from auth.users", '-o', $ids)
  $filas = Get-Content $ids | Where-Object { $_ -match '^[0-9a-f-]{36}$' } | ForEach-Object { "('$_')" }
  if ($filas) { Ejecutar psql @($d + @('-c', "insert into auth.users(id,aud,role,email) select v.id::uuid,'authenticated','authenticated', 'u_'||left(v.id::text,8)||'@local' from (values $($filas -join ',')) v(id) on conflict do nothing")) }
  # esquema (permite errores de extensiones/propietarios y los lista), luego datos con triggers desactivados
  $ErrorActionPreference = 'Continue'
  $sal = & psql @($local + @('-d', $NombreBd, '-q', '-f', $esq)) 2>&1
  $ErrorActionPreference = 'Stop'
  $err = $sal | ForEach-Object { "$_" } | Where-Object { $_ -match 'ERROR' }
  Set-Content -Encoding utf8 (Join-Path $dump 'errores_esquema.txt') $err
  Write-Host "Errores al cargar el esquema: $(@($err).Count) (ver volcado\errores_esquema.txt)" -ForegroundColor Yellow
  Ejecutar psql @($d + @('-c', 'set session_replication_role = replica', '-f', $dat))
  Write-Host 'Carga terminada. Compara conteos por tabla con producción (scripts de la pasada documentada).' -ForegroundColor Green
}

# --- 3. SQL pendientes con tiempos --------------------------------------------------------------
$ErrorActionPreference = 'Continue'   # los NOTICE de psql salen por stderr y no son errores
foreach ($n in $Sql) {
  $f = Get-ChildItem (Join-Path $repo 'sql') -Filter "$n`_*.sql" | Select-Object -First 1
  if (-not $f) { throw "No existe sql/$n`_*.sql" }
  foreach ($vuelta in 1, 2) {
    $t = [Diagnostics.Stopwatch]::StartNew()
    & psql @($local + @('-d', $NombreBd, '-1', '-v', 'ON_ERROR_STOP=1', '-q', '-f', $f.FullName)) 2>&1 | ForEach-Object { "   $_" } | Where-Object { $_ -match 'ERROR|NOTICE|WARNING|parchar|ya |no se' -and $_ -notmatch '^\s*$' }
    $ok = $LASTEXITCODE; $t.Stop()
    Write-Host ("SQL {0} vuelta {1}: {2} en {3:n1} s" -f $n, $vuelta, $(if ($ok -eq 0) { 'OK' } else { "ERROR ($ok)" }), $t.Elapsed.TotalSeconds)
    if ($ok -ne 0) { break }
  }
}
Write-Host "Réplica en puerto $Puerto, carpeta $Carpeta. Apagar: pg_ctl -D `"$Carpeta`" stop -m fast"
