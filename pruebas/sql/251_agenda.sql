-- Pruebas de la 251 (Mi agenda). Todo dentro de una transacción que se deshace. Cada línea dice OK o FALLA.
\set ON_ERROR_STOP 1
begin;
create temp table r (n serial, texto text) on commit drop;
grant all on r to public;
grant usage on sequence r_n_seq to public;

do $$
declare
    v_admin uuid; v_otro uuid; v_e jsonb; v_t jsonb; v_id uuid; v_ddt int; v_hoy date := (now() at time zone 'America/Tegucigalpa')::date;
    v_clave text; v_n int; v_err text; v_plan jsonb;
begin
    select p.id into v_admin from public.perfiles p join seguridad.perfiles_roles pr on pr.perfil_id = p.id join public.roles ro on ro.id = pr.rol_id where p.activo and ro.acceso_total limit 1;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_admin)::text, true);

    v_e := public.fn_agm_agenda_estado();
    insert into r(texto) values (case when (v_e->>'desde')::date = v_hoy and v_e->'horas' = '["08:00"]'::jsonb then 'OK' else 'FALLA' end || ' primera vez: empieza hoy y avisa 08:00');
    v_t := v_e->'turnos'->0; v_id := (v_t->>'id')::uuid; v_ddt := (v_t->'ddts'->>0)::int; v_clave := v_id || ':' || v_ddt;
    insert into r(texto) values (case when v_id is not null and v_ddt is not null then 'OK' else 'FALLA' end || ' hay turnos con DDT (' || jsonb_array_length(v_e->'turnos') || ')');

    perform public.fn_agm_agenda_marcar(v_id, v_ddt, v_hoy, '  revisar  ');
    perform public.fn_agm_agenda_marcar(v_id, v_ddt, v_hoy, 'revisar');
    v_e := public.fn_agm_agenda_estado();
    insert into r(texto) values (case when v_e->'marcas'->v_clave->>'nota' = 'revisar' and (v_e->'marcas'->v_clave->>'fecha')::date = v_hoy then 'OK' else 'FALLA' end || ' marcar (repetido) guarda una vez, con nota recortada');
    perform public.fn_agm_agenda_marcar(v_id, v_ddt, null, null);
    v_e := public.fn_agm_agenda_estado();
    insert into r(texto) values (case when not (v_e->'marcas' ? v_clave) then 'OK' else 'FALLA' end || ' desmarcar sin nota borra la fila');

    begin perform public.fn_agm_agenda_marcar(v_id, v_ddt, v_hoy + 1, null); v_err := null; exception when others then v_err := sqlerrm; end;
    insert into r(texto) values (case when v_err is not null then 'OK' else 'FALLA' end || ' rechaza fecha futura');
    begin perform public.fn_agm_agenda_marcar(v_id, 199, v_hoy, null); v_err := null; exception when others then v_err := sqlerrm; end;
    insert into r(texto) values (case when v_err is not null then 'OK' else 'FALLA' end || ' rechaza un DDT que no está en el plan');

    perform public.fn_agm_agenda_ajustes(v_hoy - 10, array['15:00', '08:00', '15:00']);
    v_e := public.fn_agm_agenda_estado();
    insert into r(texto) values (case when v_e->'horas' = '["08:00","15:00"]'::jsonb and (v_e->>'desde')::date = v_hoy - 10 then 'OK' else 'FALLA' end || ' ajustes: ordena, sin repetidos');
    begin perform public.fn_agm_agenda_ajustes(v_hoy, array['08:07']); v_err := null; exception when others then v_err := sqlerrm; end;
    insert into r(texto) values (case when v_err is not null then 'OK' else 'FALLA' end || ' rechaza hora fuera de cuartos');
    begin perform public.fn_agm_agenda_ajustes(v_hoy, array['01:00','02:00','03:00','04:00','05:00']); v_err := null; exception when others then v_err := sqlerrm; end;
    insert into r(texto) values (case when v_err is not null then 'OK' else 'FALLA' end || ' máximo 4 horas');
    insert into r(texto) values ('   aviso: ' || coalesce(replace(v_e->>'aviso', E'\n', ' / '), '(nada que avisar)'));

    -- aviso: una hora recién cumplida se atiende una sola vez
    update public.agm_agenda_ajustes set horas = array[to_char((now() at time zone 'America/Tegucigalpa') - interval '1 minute', 'HH24:MI')], ultimo_aviso = null where perfil_id = v_admin;
    insert into public.push_suscripciones (perfil_id, endpoint, p256dh, auth) values (v_admin, 'https://prueba.invalid/1', 'p', 'a');
    select count(*) into v_n from public._agm_agenda_debidos();
    insert into r(texto) values (case when v_n = 1 then 'OK' else 'FALLA' end || ' debido: 1 persona');
    v_plan := public.fn_agm_agenda_plan_avisos();
    insert into r(texto) values (case when (v_e->>'aviso') is null or jsonb_array_length(v_plan) = 1 then 'OK' else 'FALLA' end || ' plan: un solo aviso (' || jsonb_array_length(v_plan) || ')');
    v_plan := public.fn_agm_agenda_plan_avisos();
    insert into r(texto) values (case when jsonb_array_length(v_plan) = 0 then 'OK' else 'FALLA' end || ' no se repite');
    insert into r(texto) values (case when current_setting('request.jwt.claim.sub', true) = v_admin::text then 'OK' else 'FALLA' end || ' restaura la identidad');

    -- persona sin permiso
    select p.id into v_otro from public.perfiles p
     where p.activo and not exists (select 1 from seguridad.perfiles_roles pr join public.roles ro on ro.id = pr.rol_id where pr.perfil_id = p.id and ro.acceso_total)
       and not exists (select 1 from public.agm_agenda_ajustes a where a.perfil_id = p.id) limit 1;
    perform set_config('request.jwt.claim.sub', v_otro::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_otro)::text, true);
    begin perform public.fn_agm_agenda_estado(); v_err := null; exception when others then v_err := sqlerrm; end;
    insert into r(texto) values (case when v_err ilike '%permiso%' then 'OK' else 'FALLA' end || ' sin permiso no entra');
end $$;

insert into r(texto) select case when has_function_privilege('authenticated', 'public.fn_agm_agenda_plan_avisos()', 'execute') then 'FALLA' else 'OK' end || ' el plan de avisos no es para usuarios';
insert into r(texto) select case when has_table_privilege('authenticated', 'public.agm_agenda_marcas', 'select') then 'FALLA' else 'OK' end || ' las tablas no se leen directo';
select texto from r order by n;
rollback;
