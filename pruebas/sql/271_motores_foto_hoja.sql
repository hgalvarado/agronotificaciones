-- 271 · Foto de la hoja: última por motor y nada se ofrece para borrar sin copia en AGL. Con rollback.
begin;
\ir _fixture_motores.sql
create temp table h (k text primary key, id uuid);
insert into h values ('a', gen_random_uuid()), ('b', gen_random_uuid()), ('vieja', gen_random_uuid());
create or replace function pg_temp.ok(p boolean, p_que text) returns void language plpgsql as
$$ begin if p is not true then raise exception 'FALLA: %', p_que; end if; raise warning 'OK: %', p_que; end $$;
-- sin Storage de por medio: se crea el objeto como lo dejaría la subida
create or replace function pg_temp.sube(p_k text, p_tomada timestamptz) returns void language plpgsql as $$
declare v_eq uuid := (select eq from fx); v_id uuid := (select id from h where k = p_k);
begin
    if to_regclass('storage.objects') is not null then
        insert into storage.objects (bucket_id, name) values ('motores', 'hojas/' || v_eq || '/' || v_id || '.jpg') on conflict do nothing;
    end if;
    perform public.fn_mot_hoja_registrar(jsonb_build_object('id', v_id, 'equipo_id', v_eq, 'estacion_id', (select est from fx), 'bytes', 100, 'tomada_en', p_tomada));
end $$;

select pg_temp.fx_como('noex');
select pg_temp.sube('a', now() - interval '2 days');
select pg_temp.sube('a', now() - interval '2 days');
select pg_temp.ok((select count(*) from public.mot_fotos_hoja where equipo_id = (select eq from fx)) = 1, 'reenviar no duplica');
select pg_temp.sube('b', now() - interval '1 day');
select pg_temp.sube('vieja', now() - interval '9 days');   -- llega tarde: no desplaza a la última
select pg_temp.ok((public.fn_mot_hoja_ultima((select eq from fx))->>'id')::uuid = (select id from h where k = 'b'), 'la última es la tomada más tarde, no la que llegó al final');

select pg_temp.fx_como('adm');
select pg_temp.ok(jsonb_array_length(public.fn_mot_hojas_pendientes()) >= 3, 'AGL ve las pendientes');
select pg_temp.ok(jsonb_array_length(public.fn_mot_hojas_confirmar('{}'::jsonb)->'por_borrar') = 0, 'sin copia en AGL no se borra ninguna');
select pg_temp.ok((public.fn_mot_hojas_confirmar(jsonb_build_object('fotos', jsonb_build_array(jsonb_build_object('id', (select id from h where k='a'), 'bytes', 99))))->>'confirmadas')::int = 0,
                  'un tamaño distinto no se confirma');
create temp table r as select public.fn_mot_hojas_confirmar(jsonb_build_object('fotos',
    (select jsonb_agg(jsonb_build_object('id', id, 'bytes', 100)) from h))) as x;
select pg_temp.ok((select (x->>'confirmadas')::int = 3 and jsonb_array_length(x->'por_borrar') = 2 from r), 'confirmadas las 3; se borran 2 y queda la última');
select pg_temp.ok((select not (x->'por_borrar') ? ('hojas/' || (select eq from fx) || '/' || (select id from h where k='b') || '.jpg') from r), 'la última nunca se ofrece');
select public.fn_mot_hojas_confirmar(jsonb_build_object('borradas', (select x->'por_borrar' from r)));
select pg_temp.ok((select count(*) from public.mot_fotos_hoja where equipo_id = (select eq from fx) and borrada_en is null) = 1, 'queda una sola en el almacén');

select pg_temp.fx_como('noex');
do $$ begin
    begin perform public.fn_mot_hojas_pendientes(); raise exception 'FALLA: un capturador ve la lista de AGL';
    exception when insufficient_privilege then raise warning 'OK: un capturador no usa las funciones de AGL'; end;
end $$;
rollback;
