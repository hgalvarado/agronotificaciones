-- 268 · Choferes, vehículos, envases y productos de campo se administran en AGL (/AN01).
-- El teléfono puede seguir AGREGANDO (se recibe sin señal); corregir, validar, quitar y unir se hace en AGL.
-- Reutiliza fn_fert_catalogos_campo y fn_fert_unir_envase (sql/99): se les abre la puerta al usuario técnico de AGL.
-- Unir chofer o vehículo ahora arrastra también las devoluciones. Las recepciones de diésel son inmutables (sql/147):
-- conservan el que se anotó, que queda inactivo.

create or replace function public._fert_gestiona_catalogos() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego', 'gestionar_choferes')
            or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Tu rol no tiene «Gestionar choferes» en Fertirriego.' using errcode = '42501';
    end if;
end;
$$;

/** Cambios hechos en AGL: [{lista, id, campos:{…}}]. Solo se toca lo que venga en «campos» (venir vacío = borrar el dato).
 *  Un cambio que no se puede aplicar no detiene a los demás: vuelve en «rechazos». */
create or replace function public.fn_campo_listas_guardar(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
    c jsonb; d jsonb; v_id uuid; v_texto text; v_malos jsonb := '[]';
begin
    if (select auth.uid()) is null then
        raise exception 'Tu sesión ya no es válida. Vuelve a entrar.';
    end if;
    if not (public.fn_es_admin() or public.fn_tiene_permiso('fertirriego_agl', 'publicar')) then
        raise exception 'Este usuario no tiene «Publicar» en «Fertirriego · Conexión AGL».' using errcode = '42501';
    end if;
    for c in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
        begin
            d := coalesce(c->'campos', '{}'::jsonb);
            v_id := (c->>'id')::uuid;
            case c->>'lista'
            when 'choferes' then
                v_texto := nullif(btrim(d->>'nombre'), '');
                insert into public.fert_choferes (id, nombre, validado, created_by)
                select v_id, v_texto, true, (select auth.uid()) where v_texto is not null
                on conflict (id) do nothing;
                update public.fert_choferes set
                    nombre    = coalesce(v_texto, nombre),
                    identidad = case when d ? 'identidad' then nullif(btrim(d->>'identidad'), '') else identidad end,
                    telefono  = case when d ? 'telefono' then nullif(btrim(d->>'telefono'), '') else telefono end,
                    validado  = coalesce((d->>'validado')::boolean, validado),
                    activo    = coalesce((d->>'activo')::boolean, activo)
                where id = v_id;
            when 'vehiculos' then
                v_texto := nullif(upper(regexp_replace(coalesce(d->>'placa', ''), '\s+', '', 'g')), '');
                insert into public.fert_vehiculos (id, placa, validado, created_by)
                select v_id, v_texto, true, (select auth.uid()) where v_texto is not null
                on conflict (id) do nothing;
                update public.fert_vehiculos set
                    placa    = coalesce(v_texto, placa),
                    tipo     = case when d ? 'tipo' then nullif(btrim(d->>'tipo'), '') else tipo end,
                    marca    = case when d ? 'marca' then nullif(btrim(d->>'marca'), '') else marca end,
                    color    = case when d ? 'color' then nullif(btrim(d->>'color'), '') else color end,
                    validado = coalesce((d->>'validado')::boolean, validado),
                    activo   = coalesce((d->>'activo')::boolean, activo)
                where id = v_id;
            when 'envases' then
                v_texto := left(nullif(btrim(d->>'nombre'), ''), 80);
                insert into public.fert_envases_tipos (id, nombre, validado, created_by)
                select v_id, v_texto, true, (select auth.uid()) where v_texto is not null
                on conflict (id) do nothing;
                update public.fert_envases_tipos set
                    nombre   = coalesce(v_texto, nombre),
                    validado = coalesce((d->>'validado')::boolean, validado),
                    activo   = coalesce((d->>'activo')::boolean, activo)
                where id = v_id;
            when 'productos' then
                select descripcion into v_texto from public.materiales where id = v_id and origen = 'CAMPO';
                if not found then
                    raise exception 'El producto ya no existe o es de MARA.';
                end if;
                if (d->>'activo')::boolean is false
                   and exists (select 1 from public.fert_saldos s where s.material_id = v_id and (s.disponible <> 0 or s.en_transito <> 0)) then
                    raise exception 'No se puede quitar «%»: todavía hay saldo en alguna estación.', v_texto;
                end if;
                update public.materiales set
                    descripcion = coalesce(left(nullif(btrim(d->>'descripcion'), ''), 120), descripcion),
                    unidad      = case when d ? 'unidad' then left(nullif(btrim(d->>'unidad'), ''), 20) else unidad end,
                    grupo       = coalesce(left(nullif(btrim(d->>'grupo'), ''), 60), grupo),
                    validado    = coalesce((d->>'validado')::boolean, validado),
                    fertirriego = coalesce((d->>'activo')::boolean, fertirriego)
                where id = v_id and origen = 'CAMPO';
            else
                raise exception 'Lista no reconocida.';
            end case;
            if not found then
                raise exception 'Ese registro ya no existe en campo.';
            end if;
        exception when others then
            v_malos := v_malos || jsonb_build_object('lista', c->>'lista', 'id', c->>'id', 'mensaje', sqlerrm);
        end;
    end loop;
    return jsonb_build_object('rechazos', v_malos);
end $$;

revoke all on function public.fn_campo_listas_guardar(jsonb) from public, anon;
grant execute on function public.fn_campo_listas_guardar(jsonb) to authenticated;

-- Al unir repetidos, las recepciones de diésel también pasan al que se queda. El bloqueo de la 203 se abre solo para
-- chofer y vehículo y solo mientras corre la unión (marca local a la transacción). Si se re-corre la 203 → re-correr ésta.
create or replace function public._mot_inmutable()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
    v_libres text[] := array['anulado_at', 'anulado_por', 'motivo_anulacion', 'bajado_a_agl_en', 'huella', 'custodia_id', 'dif_visor_gal']
        || case when current_setting('agl.uniendo', true) = 'si' then array['chofer_id', 'vehiculo_id'] else array[]::text[] end;
    v_o jsonb := to_jsonb(old) - v_libres;
    v_n jsonb := to_jsonb(new) - v_libres;
begin
    if v_o is distinct from v_n then
        raise exception 'Un registro de motores no se modifica: se anula y se guarda uno nuevo.' using errcode = 'P0001';
    end if;
    if old.anulado_at is not null and new.anulado_at is distinct from old.anulado_at then
        raise exception 'Un registro anulado no se reactiva.' using errcode = 'P0001';
    end if;
    return new;
end $$;
revoke execute on function public._mot_inmutable() from public, anon, authenticated;

create or replace function public.fn_fert_unir_chofer(p_quitar uuid, p_dejar uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
    perform public._fert_gestiona_catalogos();
    if p_quitar is null or p_dejar is null or p_quitar = p_dejar then
        raise exception 'Elige dos choferes distintos.';
    end if;
    if not exists (select 1 from public.fert_choferes where id = p_quitar)
       or not exists (select 1 from public.fert_choferes where id = p_dejar) then
        raise exception 'Uno de los choferes no existe.';
    end if;
    update public.fert_recepciones set chofer_id = p_dejar where chofer_id = p_quitar;
    get diagnostics n = row_count;
    perform set_config('agl.uniendo', 'si', true);
    update public.mot_recepciones set chofer_id = p_dejar where chofer_id = p_quitar;
    perform set_config('agl.uniendo', '', true);
    update public.fert_devoluciones_bodega set chofer_id = p_dejar, chofer_nombre = (select c.nombre from public.fert_choferes c where c.id = p_dejar) where chofer_id = p_quitar;
    update public.mot_devoluciones set chofer_id = p_dejar, chofer_nombre = (select c.nombre from public.fert_choferes c where c.id = p_dejar) where chofer_id = p_quitar;
    insert into public.fert_choferes_vehiculos (chofer_id, vehiculo_id, ultima_vez)
    select p_dejar, cv.vehiculo_id, cv.ultima_vez from public.fert_choferes_vehiculos cv where cv.chofer_id = p_quitar
    on conflict (chofer_id, vehiculo_id) do update set ultima_vez = greatest(fert_choferes_vehiculos.ultima_vez, excluded.ultima_vez);
    delete from public.fert_choferes_vehiculos where chofer_id = p_quitar;
    update public.fert_choferes set activo = false where id = p_quitar;
    update public.fert_choferes set validado = true, activo = true where id = p_dejar;
    return jsonb_build_object('recepciones', n);
end;
$$;

create or replace function public.fn_fert_unir_vehiculo(p_quitar uuid, p_dejar uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
    perform public._fert_gestiona_catalogos();
    if p_quitar is null or p_dejar is null or p_quitar = p_dejar then
        raise exception 'Elige dos vehículos distintos.';
    end if;
    if not exists (select 1 from public.fert_vehiculos where id = p_quitar)
       or not exists (select 1 from public.fert_vehiculos where id = p_dejar) then
        raise exception 'Uno de los vehículos no existe.';
    end if;
    update public.fert_recepciones set vehiculo_id = p_dejar where vehiculo_id = p_quitar;
    get diagnostics n = row_count;
    perform set_config('agl.uniendo', 'si', true);
    update public.mot_recepciones set vehiculo_id = p_dejar where vehiculo_id = p_quitar;
    perform set_config('agl.uniendo', '', true);
    update public.fert_devoluciones_bodega d set vehiculo_id = p_dejar, vehiculo_placa = v.placa, vehiculo_tipo = coalesce(v.tipo, d.vehiculo_tipo)
      from public.fert_vehiculos v where v.id = p_dejar and d.vehiculo_id = p_quitar;
    update public.mot_devoluciones d set vehiculo_id = p_dejar, vehiculo_placa = v.placa, vehiculo_tipo = coalesce(v.tipo, d.vehiculo_tipo)
      from public.fert_vehiculos v where v.id = p_dejar and d.vehiculo_id = p_quitar;
    insert into public.fert_choferes_vehiculos (chofer_id, vehiculo_id, ultima_vez)
    select cv.chofer_id, p_dejar, cv.ultima_vez from public.fert_choferes_vehiculos cv where cv.vehiculo_id = p_quitar
    on conflict (chofer_id, vehiculo_id) do update set ultima_vez = greatest(fert_choferes_vehiculos.ultima_vez, excluded.ultima_vez);
    delete from public.fert_choferes_vehiculos where vehiculo_id = p_quitar;
    update public.fert_vehiculos set activo = false where id = p_quitar;
    update public.fert_vehiculos set validado = true, activo = true where id = p_dejar;
    return jsonb_build_object('recepciones', n);
end;
$$;
