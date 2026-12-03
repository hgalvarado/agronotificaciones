-- =====================================================================
-- 175 · VERSIÓN DE ACCESO (el menú y los permisos se actualizan en vivo)
-- =====================================================================
-- Pedido del usuario (2026-12-02): «cualquier cambio que yo haga en el menú por rol el usuario lo vea inmediatamente;
-- hago un cambio y el usuario ni lo ve, o se le ocultan los botones o vuelve al menú por defecto».
--
-- Qué hace: un contador de versión que SUBE cuando cambia algo que afecta lo que ve una persona (menú del rol,
-- barra del teléfono, permisos, roles de la persona, pantallas). La app compara `fn_mi_version_acceso()` con la
-- versión con la que armó el menú y, si difiere, vuelve a pedir el menú. Spec:
-- docs/superpowers/specs/2026-12-02-menu-por-rol-en-vivo-design.md
--
-- Reglas:
--   1. Los permisos siguen siendo la única fuente de verdad: esto solo AVISA que algo cambió, no concede nada.
--   2. Cada subida toma `nextval` de UNA secuencia global (nunca repite un número) y la función devuelve una HUELLA
--      de todas las claves de la persona (clave + versión), no una suma ni un máximo: con suma, quitar un rol cuya
--      clave valía 1 dejaba el total igual; con máximo, un cambio confirmado fuera de orden (número menor que otro
--      ya visto) no se notaba nunca. La huella cambia con cualquier cambio, también al quitar un rol.
--   3. La tabla va en el esquema `seguridad` y solo se toca por funciones/triggers (lección de la 92).
--
-- Idempotente. Todo UPDATE lleva WHERE (Supabase rechaza los que no). Correr DESPUÉS de la 103.
-- =====================================================================

create schema if not exists seguridad;

create sequence if not exists seguridad.version_acceso_seq;

create table if not exists seguridad.version_acceso (
    clave       text primary key,        -- 'global' · 'rol:<id>' · 'perfil:<uuid>'
    version     bigint not null,
    cambiado_en timestamptz not null default now()
);

comment on table seguridad.version_acceso is
    'Contador de cambios que afectan lo que ve una persona (175). Solo lo suben los triggers; la app lee fn_mi_version_acceso().';

alter table seguridad.version_acceso enable row level security;
revoke all on seguridad.version_acceso from public;
revoke all on sequence seguridad.version_acceso_seq from public;
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        execute 'revoke all on seguridad.version_acceso from anon';
        execute 'revoke all on sequence seguridad.version_acceso_seq from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        execute 'revoke all on seguridad.version_acceso from authenticated';
        execute 'revoke all on sequence seguridad.version_acceso_seq from authenticated';
    end if;
end $$;

-- ---------------------------------------------------------------------
-- Subir la versión de una clave (el WHERE del UPDATE es a propósito: Supabase rechaza UPDATE sin WHERE)
-- ---------------------------------------------------------------------
create or replace function seguridad.subir_version(p_clave text)
returns void
language sql security definer
set search_path = seguridad, pg_temp as $$
    insert into seguridad.version_acceso (clave, version)
    values (p_clave, nextval('seguridad.version_acceso_seq'))
    on conflict (clave) do update
        set version = excluded.version, cambiado_en = now()
        where seguridad.version_acceso.clave = excluded.clave
$$;

revoke all on function seguridad.subir_version(text) from public;
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        execute 'revoke all on function seguridad.subir_version(text) from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        execute 'revoke all on function seguridad.subir_version(text) from authenticated';
    end if;
end $$;

-- ---------------------------------------------------------------------
-- Trigger genérico. Argumentos: TG_ARGV[0] = prefijo ('rol' | 'perfil' | 'global'),
-- TG_ARGV[1] = columna con el id (se ignora en 'global'). En un UPDATE que cambia el id se suben las dos claves.
-- ---------------------------------------------------------------------
create or replace function seguridad.trg_version_acceso()
returns trigger
language plpgsql security definer
set search_path = seguridad, pg_temp as $$
declare
    prefijo text := tg_argv[0];
    columna text := tg_argv[1];
    nuevo text;
    viejo text;
begin
    if prefijo = 'global' then
        perform seguridad.subir_version('global');
        return null;
    end if;
    if tg_op <> 'DELETE' then nuevo := to_jsonb(new) ->> columna; end if;
    if tg_op <> 'INSERT' then viejo := to_jsonb(old) ->> columna; end if;
    if nuevo is not null then perform seguridad.subir_version(prefijo || ':' || nuevo); end if;
    if viejo is not null and viejo is distinct from nuevo then perform seguridad.subir_version(prefijo || ':' || viejo); end if;
    return null;
end $$;

revoke all on function seguridad.trg_version_acceso() from public;
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        execute 'revoke all on function seguridad.trg_version_acceso() from anon';
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
        execute 'revoke all on function seguridad.trg_version_acceso() from authenticated';
    end if;
end $$;

-- ---------------------------------------------------------------------
-- Triggers (drop + create: idempotente)
-- ---------------------------------------------------------------------
drop trigger if exists trg_version_acceso_menu_rol on seguridad.menu_rol;
create trigger trg_version_acceso_menu_rol
    after insert or update or delete on seguridad.menu_rol
    for each row execute function seguridad.trg_version_acceso('rol', 'rol_id');

drop trigger if exists trg_version_acceso_navegacion_rol on public.navegacion_rol;
create trigger trg_version_acceso_navegacion_rol
    after insert or update or delete on public.navegacion_rol
    for each row execute function seguridad.trg_version_acceso('rol', 'rol_id');

drop trigger if exists trg_version_acceso_permisos on public.permisos;
create trigger trg_version_acceso_permisos
    after insert or update or delete on public.permisos
    for each row execute function seguridad.trg_version_acceso('rol', 'rol_id');

drop trigger if exists trg_version_acceso_roles on public.roles;
create trigger trg_version_acceso_roles
    after insert or update or delete on public.roles
    for each row execute function seguridad.trg_version_acceso('rol', 'id');

drop trigger if exists trg_version_acceso_perfiles_roles_perfil on seguridad.perfiles_roles;
create trigger trg_version_acceso_perfiles_roles_perfil
    after insert or update or delete on seguridad.perfiles_roles
    for each row execute function seguridad.trg_version_acceso('perfil', 'perfil_id');

drop trigger if exists trg_version_acceso_perfiles_roles_rol on seguridad.perfiles_roles;
create trigger trg_version_acceso_perfiles_roles_rol
    after insert or update or delete on seguridad.perfiles_roles
    for each row execute function seguridad.trg_version_acceso('rol', 'rol_id');

-- (solo si algo cambió de verdad: «update of» se dispara con solo nombrar la columna, y la API de Usuarios las manda)
drop trigger if exists trg_version_acceso_perfiles on public.perfiles;
create trigger trg_version_acceso_perfiles
    after update of rol_id, activo, todas_las_zonas on public.perfiles
    for each row
    when (old.rol_id is distinct from new.rol_id
          or old.activo is distinct from new.activo
          or old.todas_las_zonas is distinct from new.todas_las_zonas)
    execute function seguridad.trg_version_acceso('perfil', 'id');

drop trigger if exists trg_version_acceso_perfiles_borrado on public.perfiles;
create trigger trg_version_acceso_perfiles_borrado
    after delete on public.perfiles
    for each row execute function seguridad.trg_version_acceso('perfil', 'id');

-- Pantallas: insertar/borrar siempre sube; actualizar solo si alguna columna cambió de verdad
-- (una condición WHEN no puede mirar OLD en un INSERT: por eso son dos triggers)
drop trigger if exists trg_version_acceso_pantallas on public.pantallas;
create trigger trg_version_acceso_pantallas
    after insert or delete on public.pantallas
    for each row execute function seguridad.trg_version_acceso('global', null);

drop trigger if exists trg_version_acceso_pantallas_cambio on public.pantallas;
create trigger trg_version_acceso_pantallas_cambio
    after update on public.pantallas
    for each row when (old.* is distinct from new.*)
    execute function seguridad.trg_version_acceso('global', null);

-- ---------------------------------------------------------------------
-- Lo que lee la app: una huella (52 bits: cabe exacta en un número de JavaScript) de las claves y versiones de lo
-- global, lo de la persona y lo de sus roles. Solo importa si es DISTINTA a la anterior.
-- ---------------------------------------------------------------------
create or replace function public.fn_mi_version_acceso()
returns bigint
language sql stable security definer
set search_path = public, pg_temp as $$
    select case
        when (select auth.uid()) is null then null
        else coalesce((
            select hashtextextended(string_agg(v.clave || '=' || v.version::text, ',' order by v.clave), 0)
                   & ((1::bigint << 52) - 1)
            from seguridad.version_acceso v
            where v.clave = 'global'
               or v.clave = 'perfil:' || (select auth.uid())::text
               or v.clave in (select 'rol:' || pr.rol_id::text
                              from seguridad.perfiles_roles pr
                              where pr.perfil_id = (select auth.uid()))
        ), 0)
    end
$$;

comment on function public.fn_mi_version_acceso() is
    '175 · Versión de lo que ve la persona (menú, permisos, roles, pantallas): si cambia, la app vuelve a pedir el menú. null sin sesión.';

revoke all on function public.fn_mi_version_acceso() from public;
do $$
begin
    if exists (select 1 from pg_roles where rolname = 'anon') then
        execute 'revoke all on function public.fn_mi_version_acceso() from anon';
    end if;
end $$;
grant execute on function public.fn_mi_version_acceso() to authenticated;
