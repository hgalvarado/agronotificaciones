-- =====================================================================
-- MIGRACIÓN 226 · Relevo con UN solo código: 6 dígitos, vale 24 horas
-- =====================================================================
-- Antes había dos códigos (uno de 6 dígitos que cambiaba cada 30 s y otro de 8 dígitos de 12 horas) y la gente los
-- confundía. Ahora quien entrega genera UN código de 6 dígitos que vale 24 horas (método 'CODIGO_LARGO', el mismo
-- de siempre en la base). El teléfono lo calcula igual que antes (HMAC con la llave de la persona), con pasos de
-- 10 minutos y el contador 2^41 + paso (nunca coincide con el de 30 s ni con el de 8 dígitos).
-- La base sigue aceptando los viejos (8 dígitos, 12 h) por si hay registros sin enviar de teléfonos viejos.
-- Idempotente (create or replace). No toca datos.

create or replace function public.fn_fert_codigo_entrega(p_secreto bytea, p_paso bigint)
returns text
language plpgsql immutable set search_path = public, extensions, pg_temp as $$
declare
    h bytea;
    o integer;
    v bigint;
begin
    h := extensions.hmac(int8send(2199023255552 + p_paso), p_secreto, 'sha1');
    o := get_byte(h, 19) & 15;
    v := ((get_byte(h, o) & 127)::bigint << 24)
       | (get_byte(h, o + 1)::bigint << 16)
       | (get_byte(h, o + 2)::bigint << 8)
       |  get_byte(h, o + 3)::bigint;
    return lpad((v % 1000000)::text, 6, '0');
end;
$$;

/** ¿Este código lo generó esa persona? 6 dígitos = código único (24 h); 8 dígitos = el viejo (12 h). */
create or replace function public.fn_fert_codigo_largo_valido(p_perfil uuid, p_codigo text, p_momento timestamptz)
returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
    v_secreto bytea;
    v_paso    bigint := floor(extract(epoch from p_momento) / 600)::bigint;
    i         integer;
begin
    select secreto into v_secreto from public.fert_llaves where perfil_id = p_perfil;
    if v_secreto is null or p_codigo !~ '^(\d{6}|\d{8})$' then
        return false;
    end if;
    if length(p_codigo) = 6 then
        for i in -144 .. 1 loop
            if public.fn_fert_codigo_entrega(v_secreto, v_paso + i) = p_codigo then
                return true;
            end if;
        end loop;
        return false;
    end if;
    for i in -72 .. 1 loop
        if public.fn_fert_codigo_largo(v_secreto, v_paso + i) = p_codigo then
            return true;
        end if;
    end loop;
    return false;
end;
$$;

revoke all on function public.fn_fert_codigo_entrega(bytea, bigint) from public, anon, authenticated;
revoke execute on function public.fn_fert_codigo_largo_valido(uuid, text, timestamptz) from public, anon, authenticated;
