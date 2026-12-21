-- Las alertas (pantalla y push) llegan SOLO a quien le toca por rol y alcance: global (todas), zonal (sus zonas y sus estaciones),
-- propietario (solo sus estaciones asignadas). Todo con rollback. Usa los usuarios tel.* de desarrollo.
begin;
do $$
declare
    est uuid; jefe uuid; torre uuid; otra uuid; zona_otra uuid; est_zona uuid;
    r_est integer; r_jefe integer; r_torre integer;
begin
    select au.id into est from auth.users au where au.email = 'tel.estacionero@desarrollo.local';
    select au.id into jefe from auth.users au where au.email = 'tel.jefezona@desarrollo.local';
    select au.id into torre from auth.users au where au.email = 'tel.torre@desarrollo.local';
    if est is null or jefe is null or torre is null then raise notice 'SIN DATOS: faltan usuarios tel.*'; return; end if;
    -- permiso «Alertas · ver»: estacionero = propietario, jefe de zona = zonal, torre = global
    insert into public.permisos (rol_id, recurso, accion, permitido, alcance)
    select p.rol_id, 'alertas', 'ver', true, x.alc::public.alcance_permiso
      from (values (est, 'propietario'), (jefe, 'zonal'), (torre, 'global')) x(pid, alc)
      join public.perfiles p on p.id = x.pid
    on conflict (rol_id, recurso, accion) do update set permitido = true, alcance = excluded.alcance;
    -- una estación asignada al estacionero y otra que NO lo es
    select pe.estacion_id into est_zona from public.perfiles_estaciones pe where pe.perfil_id = est limit 1;
    select e.id, e.zona_id into otra, zona_otra from public.estaciones_riego e
     where e.id not in (select estacion_id from public.perfiles_estaciones where perfil_id = est)
       and e.zona_id is not null and e.zona_id not in (select zona_id from public.perfiles_zonas where perfil_id = jefe) limit 1;
    r_est := (public._alerta_ve(est, null, est_zona) is not null)::int;
    if r_est = 1 then raise notice 'OK estacionero ve la alerta de SU estación'; else raise notice 'FALLA: estacionero no ve su estación'; end if;
    if otra is not null then
        if public._alerta_ve(est, null, otra) is null then raise notice 'OK estacionero NO ve una estación que no es suya';
        else raise notice 'FALLA: estacionero ve una estación ajena'; end if;
        if public._alerta_ve(jefe, null, otra) is null then raise notice 'OK jefe de zona NO ve una estación de otra zona';
        else raise notice 'FALLA: jefe de zona ve otra zona'; end if;
        if public._alerta_ve(torre, null, otra) is not null then raise notice 'OK torre (global) ve todo'; else raise notice 'FALLA: torre no ve todo'; end if;
    else raise notice 'SIN DATOS: no hay una estación fuera del alcance del jefe y del estacionero'; end if;
end $$;
rollback;
