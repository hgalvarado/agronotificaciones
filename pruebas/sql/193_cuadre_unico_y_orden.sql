-- 193 · prueba (rollback, solo desarrollo, fixture PROPIO): la corrección conserva el orden (dinero) y la explicación única del cuadre.
-- Uso: psql -X -At -q -f pruebas/sql/193_cuadre_unico_y_orden.sql   → todas las líneas «OK …» (ninguna «FALLA»).
-- Los números de los casos 4 y 5 son los MISMOS de pruebas/unit/motores_cuadre_explicacion.test.mjs (TS y SQL usan la misma fórmula).
begin;
\ir _fixture_motores.sql

-- 1) F4: registro de ayer (90 → 80) + recepción del MISMO día guardada DESPUÉS (20) → 100. Corregir solo el RPM: el saldo NO cambia.
create temp table r1 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 1 from fx), 20)) as r;
select pg_temp.fx_atrasar(100);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '1a: la recepción del mismo día suma (100)', pg_temp.fx_saldo()::text);
create temp table c1 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 80,
    jsonb_build_object('rpm', 1700, 'corrige_id', (select reg2 from fx), 'motivo', 'Corrección: se escribió mal el rpm'))) as r;
select pg_temp.fx_atrasar(50);
select pg_temp.fx_ok((select r->>'estado' from c1) like 'ACEPTADO%', '1b: la corrección se aceptó', (select r::text from c1));
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '1c: corregir solo el RPM deja el saldo igual (100)', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok(not exists (select 1 from mot_movimientos where operacion_id = (select (r->>'id')::uuid from c1) and tipo = 'AJUSTE_VISOR'),
                     '1d: sin asientos de ajuste en la corrección');
select pg_temp.fx_ok(not ((select r->'observaciones' from c1) ?| array['VISOR_MENOR_QUE_SALDO', 'VISOR_MAYOR_QUE_SALDO']), '1e: sin aviso falso de visor', (select r::text from c1));
select pg_temp.fx_ok(not exists (select 1 from alertas where clave = 'cuadre|' || (select tanque from fx)), '1f: sin alerta');

-- 2) corregir OTRA VEZ (cadena corrige_id) cambiando el visor final 80 → 75: gastó 5 más → 75 + 20 = 95, sin ajuste.
create temp table c2 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 75,
    jsonb_build_object('corrige_id', (select (r->>'id')::uuid from c1), 'motivo', 'Corrección: el visor final era 75'))) as r;
select pg_temp.fx_atrasar(40);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 95 and pg_temp.fx_dif() = 0, '2a: corregir el visor recalcula (95)', pg_temp.fx_saldo()::text || ' / ' || (select r::text from c2));
select pg_temp.fx_ok((select count(*) from mot_movimientos where operacion_id = (select (r->>'id')::uuid from c2) and tipo = 'AJUSTE_VISOR') = 0,
                     '2b: sin asiento de ajuste (el visor inicial sigue cuadrando)');

-- 3) corregir la RECEPCIÓN del mismo día (20 → 25): sigue después del registro → 75 + 25 = 100.
create temp table c3 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 1 from fx), 25,
    jsonb_build_object('corrige_id', (select (r->>'id')::uuid from r1), 'motivo', 'Corrección: eran 25 galones'))) as r;
select pg_temp.fx_atrasar(30);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '3: corregir la recepción del mismo día conserva su orden (100)', pg_temp.fx_saldo()::text || ' / ' || (select r::text from c3));
select pg_temp.fx_ok((select (e->>'recibido_en')::timestamptz from jsonb_array_elements(public.fn_mot_estado_campo(null)->'recepciones') e
                        where e->>'id' = (select r->>'id' from c3))
                     > (select (e->>'recibido_en')::timestamptz from jsonb_array_elements(public.fn_mot_estado_campo(null)->'registros') e
                        where e->>'id' = (select r->>'id' from c2)),
                     '3b: el estado manda a la recepción corregida DESPUÉS del registro corregido (momento del original)');

-- 4) caso Espino con descuadre previo: el tanque tiene 71 y el visor dice 100 (−29). Llega una recepción de 20 con fecha
--    ANTERIOR al visor → no suma; el sistema iguala al visor: 71 → 100 (+29), 20 ya en el visor, ajuste +9.
select pg_temp.fx_descuadrar(-29);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 71 and pg_temp.fx_dif() = -29, '4a: descuadre previo −29');
create temp table r4 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy - 2 from fx), 20)) as r;
create temp table a4 as select datos, cuerpo, titulo, estado from alertas where clave = 'cuadre|' || (select tanque from fx);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 100 and pg_temp.fx_dif() = 0, '4b: igualado al visor (100)', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok((select estado from a4) = 'abierta', '4c: alerta abierta para el supervisor');
select pg_temp.fx_ok((select (datos->>'saldo_antes')::numeric = 71 and (datos->>'saldo_despues')::numeric = 100 and (datos->>'cambio')::numeric = 29
                             and (datos->>'recibido')::numeric = 20 and (datos->>'dentro_visor')::numeric = 20 and (datos->>'ajuste')::numeric = 9
                             and datos->>'operacion' = 'recepcion' and datos->>'autor' = (select nombre from perfiles where id = (select noex from fx))
                        from a4), '4d: explicación 71 → 100 (+29), recibió 20, 20 ya en el visor, ajuste +9, autor y tipo', (select datos::text from a4));
select pg_temp.fx_ok((select char_length(cuerpo) <= 140 and cuerpo like '%71 → 100 gal (+29)%' and cuerpo like '%Recepción de%' and cuerpo not like '%…' from a4),
                     '4e: cuerpo corto, completo y con verbo correcto', (select cuerpo from a4));
select pg_temp.fx_ok((select titulo from a4) like 'Descuadre en %', '4f: título con mayúscula', (select titulo from a4));
select pg_temp.fx_ok((select r->'observaciones' from r4) @> jsonb_build_array('CUADRE_AJUSTADO|' || (select nombre from mot_tanques where id = (select tanque from fx))
                         || '|29.00|71.00|100.00|' || to_char((select hoy - 1 from fx), 'DD/MM/YYYY') || '|20.00'),
                     '4g: aviso ámbar al autor con los mismos números', (select r::text from r4));

-- 5) sin igualar: tanque 87 frente a visor 100 (−13); recepción de HOY 10 (después del visor) suma → 97 frente a 110.
select pg_temp.fx_descuadrar(-13);
create temp table r5 as select pg_temp.fx_enviar('diesel_recibir', pg_temp.fx_recepcion((select hoy from fx), 10)) as r;
create temp table a5 as select datos, cuerpo from alertas where clave = 'cuadre|' || (select tanque from fx);
select pg_temp.fx_ok(pg_temp.fx_saldo() = 97 and pg_temp.fx_dif() = -13, '5a: la recepción suma y el descuadre queda (−13)', pg_temp.fx_saldo()::text);
select pg_temp.fx_ok((select (datos->>'cambio')::numeric = 10 and (datos->>'ajuste')::numeric = 0 and (datos->>'diferencia')::numeric = -13
                             and (datos->>'saldo_antes')::numeric = 87 and coalesce((datos->>'dentro_visor')::numeric, 0) = 0 from a5),
                     '5b: explicación 87 → 97 (+10), sin ajuste, faltan 13', (select datos::text from a5));
select pg_temp.fx_ok((select cuerpo like '%el sistema dice 97 gal y según el visor debería haber 110 (sobran 13 gal)%' and char_length(cuerpo) <= 140 from a5), '5c: cuerpo con los dos números y «sobran 13» (194: un solo signo)', (select cuerpo from a5));
select pg_temp.fx_ok(not exists (select 1 from jsonb_array_elements_text((select r->'observaciones' from r5)) o where o like 'CUADRE_AJUSTADO%'),
                     '5d: sin ajuste no hay aviso ámbar');

-- 6) texto largo: nombres largos nunca se cortan a la mitad (se quitan partes enteras)
select pg_temp.fx_ok(char_length(public._mot_cuadre_texto(jsonb_build_object('tanque', repeat('Tanque largo ', 6), 'verbo', 'Corrección de recepción',
                       'autor', repeat('Nombre Apellido ', 4), 'saldo_antes', 51, 'saldo_despues', 187, 'cambio', 136, 'ajuste', 116, 'dentro_visor', 20,
                       'visor_fecha', '2026-12-03'))) <= 140, '6: el texto siempre cabe en 140');

-- 7) los ajustes del Historial dicen quién originó el automático
select pg_temp.fx_ok(exists (select 1 from jsonb_array_elements(public.fn_mot_estado_campo(null)->'ajustes') e
                             where e->>'tanque_id' = (select tanque::text from fx) and e->>'origen' = 'AUTO'
                               and e->>'por' = (select nombre from perfiles where id = (select noex from fx)) and e->>'por_tipo' = 'diesel_recibir'),
                     '7: ajuste automático con «por» = quien recibió');

-- 8) corregir el registro de OTRA persona (187:autor): la alerta nombra a quien guardó y «a nombre de» la otra
-- 203: el registro es inmutable; el armado de la prueba apaga el disparador solo para fijar el autor
alter table mot_registros disable trigger trg_mot_registros_inmutable;
update mot_registros set registrado_por = (select exento from fx) where id = (select (r->>'id')::uuid from c2);
alter table mot_registros enable trigger trg_mot_registros_inmutable;
select pg_temp.fx_descuadrar(-4);
create temp table c8 as select pg_temp.fx_enviar('motor_registro_diario', pg_temp.fx_registro((select hoy - 1 from fx), 1005, 1010, 90, 75,
    jsonb_build_object('rpm', 1500, 'corrige_id', (select (r->>'id')::uuid from c2), 'motivo', 'Corrección: rpm mal anotado ese día')),
    gen_random_uuid(), (select exento from fx)) as r;
create temp table a8 as select datos, cuerpo from alertas where clave = 'cuadre|' || (select tanque from fx);
select pg_temp.fx_ok((select r->>'estado' from c8) like 'ACEPTADO%', '8a: noex corrige el registro de otra persona', (select r::text from c8));
select pg_temp.fx_ok((select datos->>'autor' = (select nombre from perfiles where id = (select noex from fx))
                             and datos->>'a_nombre_de' = (select nombre from perfiles where id = (select exento from fx))
                             and datos->>'operacion' = 'correccion_registro' from a8),
                     '8b: autor = quien guardó (noex), a nombre de la otra persona', (select datos::text from a8));
rollback;
