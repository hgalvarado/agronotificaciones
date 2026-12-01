-- =====================================================================
-- 174 · USUARIO CORTO («Usuario (AGL)») PARA ENTRAR A AGRONOTIFICACIONES
-- =====================================================================
-- Pedido del usuario (2026-11-30): en AgroNoti la persona entra con su correo (pedroestrella@agl.com) y en AGL con
-- un usuario corto (pestrella). Se agrega un campo OPCIONAL `perfiles.usuario` para entrar también con ese usuario.
-- El correo sigue siendo obligatorio y el principal. NO se sincroniza con AGL: se llena a mano en la ficha de Usuarios.
--
--   · perfiles.usuario: null o 3–40 caracteres [a-z0-9._-] (sin «@» ni espacios). Se guarda en minúsculas: un
--     disparador recorta y pasa a minúsculas antes de validar ('' → null). Único sin importar mayúsculas.
--   · Quién lo edita: lo mismo que hoy edita la ficha de Usuarios (/api/usuarios con «usuarios · editar»/«crear» y la
--     regla de delegación de la 93; la RLS de perfiles solo deja escribir al administrador). Nada nuevo en la matriz.
--   · fn_correo_por_usuario(p_usuario): usuario → correo, SOLO para la llave de servicio (el login lo resuelve en el
--     servidor). anon y authenticated NO pueden llamarla: así no se pueden enumerar correos desde el navegador.
--     Solo responde por cuentas ACTIVAS (perfiles.activo); el bloqueo en Auth (ban) lo sigue aplicando Supabase.
--
-- Idempotente. No borra datos. No redefine ninguna función parchada. Sin UPDATE/DELETE.
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = warning;

alter table public.perfiles add column if not exists usuario text;

comment on column public.perfiles.usuario is
    '174: usuario corto (el mismo de AGL, opcional) para entrar con él en vez del correo. Minúsculas, [a-z0-9._-], 3–40.';

-- Normaliza antes de validar: recorta, minúsculas, vacío = null.
create or replace function public._perfiles_normalizar_usuario()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    if new.usuario is not null then
        new.usuario := nullif(lower(btrim(new.usuario)), '');
    end if;
    return new;
end
$$;

revoke all on function public._perfiles_normalizar_usuario() from public, anon, authenticated;

drop trigger if exists trg_perfiles_normalizar_usuario on public.perfiles;
create trigger trg_perfiles_normalizar_usuario
    before insert or update of usuario on public.perfiles
    for each row execute function public._perfiles_normalizar_usuario();

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conname = 'perfiles_usuario_formato' and conrelid = 'public.perfiles'::regclass
    ) then
        alter table public.perfiles
            add constraint perfiles_usuario_formato
            check (usuario is null or usuario ~ '^[a-z0-9._-]{3,40}$');
    end if;
end
$$;

create unique index if not exists perfiles_usuario_unico
    on public.perfiles (lower(usuario))
    where usuario is not null;

-- Usuario → correo. SOLO service_role (la ruta /login/ingresar del servidor).
create or replace function public.fn_correo_por_usuario(p_usuario text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select u.email::text
    from public.perfiles p
    join auth.users u on u.id = p.id
    where p_usuario is not null
      and position('@' in p_usuario) = 0
      and lower(p.usuario) = lower(btrim(p_usuario))
      and p.usuario is not null
      and p.activo is true
    limit 1
$$;

revoke all on function public.fn_correo_por_usuario(text) from public, anon, authenticated;
grant execute on function public.fn_correo_por_usuario(text) to service_role;

comment on function public.fn_correo_por_usuario(text) is
    '174: correo de la cuenta ACTIVA con ese usuario corto. Solo service_role (login por usuario en el servidor). '
    'Nunca darla a anon/authenticated: permitiría enumerar correos.';
