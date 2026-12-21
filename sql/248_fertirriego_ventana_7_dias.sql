-- 248 · Egress de Supabase (2026-12-21): el núcleo del estado de Fertirriego baja 7 días en vez de 14.
-- Medido en producción: el resumen del administrador pesa 2.2 MB (movimientos 720 KB, plan 610 KB, aplicaciones 317 KB…) y se baja
-- decenas de veces al día. Lo más viejo NO se pierde: el teléfono lo pide por tramos al usar la Bitácora, Por turno o Corregir
-- (mismo mecanismo de la 232; el cliente lee `desde` del estado, no tiene el número fijo).
-- El plan sigue llegando hasta hoy+14. «Atrasados» mira 7 días atrás: cabe justo en la ventana.
-- Parcha _fert_estado_campo_base (marca «248:ventana»). Idempotente. Si se re-corre la 232 → re-correr esta 248.

create or replace function pg_temp.parchar(p_fn text, p_viejo text, p_nuevo text, p_marca text)
returns void language plpgsql as $$
declare
    v_viejo text := replace(p_viejo, E'\r\n', E'\n');
    v_nuevo text := replace(p_nuevo, E'\r\n', E'\n');
    v_def text := replace(pg_get_functiondef(p_fn::regprocedure), E'\r\n', E'\n');
    v_n   integer;
begin
    if position(p_marca in v_def) > 0 then
        return;
    end if;
    v_n := (length(v_def) - length(replace(v_def, v_viejo, ''))) / length(v_viejo);
    if v_n <> 1 then
        raise exception '248: en % se esperaba 1 aparición de «%» y hay %', p_fn, v_viejo, v_n;
    end if;
    execute replace(v_def, v_viejo, v_nuevo);
end $$;

select pg_temp.parchar('public._fert_estado_campo_base(date)',
$v$((now() at time zone 'America/Tegucigalpa')::date - 14)::timestamp) at time zone 'America/Tegucigalpa' /* 232:ventana-b */),$v$,
$n$((now() at time zone 'America/Tegucigalpa')::date - 7)::timestamp) at time zone 'America/Tegucigalpa' /* 248:ventana */),$n$,
$m$248:ventana$m$);
