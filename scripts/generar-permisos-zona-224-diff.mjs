// Genera scripts/permisos-zona-224-diff.sql (solo lectura) a partir de la MISMA definición de la vista en sql/224.
//   node scripts/generar-permisos-zona-224-diff.mjs
import { readFileSync, writeFileSync } from 'node:fs'
const sql = readFileSync('sql/224_permisos_zona_por_estaciones.sql', 'utf8').replace(/\r\n/g, '\n')
const a = sql.indexOf('-- DIFF-BEGIN'), b = sql.indexOf('-- DIFF-END')
if (a < 0 || b < 0) throw new Error('faltan marcas DIFF-BEGIN/DIFF-END')
let cuerpo = sql.slice(sql.indexOf('\n', a) + 1, b)
const viejo = 'select e.id, e.zona_id from public.estaciones_riego e   -- ESTZ'
if (!cuerpo.includes(viejo)) throw new Error('falta la marca ESTZ')
const nuevo = `select e.id, case when :sim = 1 and sv.llave is not null
                      then (select g.canon from zg g where g.llave = sv.llave limit 1) else e.zona_id end as zona_id
      from public.estaciones_riego e
      left join (values ('rubio','zona2b'),('zamora','zona2b'),('espinolaguna','zona2c'),('espinomendez','zona2c'),('sierra','zona3c'),('estacionc','zona3c'))
                sv(est, llave) on sv.est = public._fert_llave(e.nombre)`
cuerpo = cuerpo.replace(viejo, nuevo)
const out = `-- GENERADO por scripts/generar-permisos-zona-224-diff.mjs desde sql/224 (no editar a mano: cambiar la vista y regenerar).
-- Revisión (SOLO LECTURA) de lo que hará sql/224: antes/después de las zonas de cada persona. No crea nada; sirve también en producción:
--   PGOPTIONS='-c default_transaction_read_only=on' PGCLIENTENCODING=UTF8 psql "$URL" -A -F' | ' -v sim=0 -f scripts/permisos-zona-224-diff.sql
-- sim=0: estaciones como están hoy.  sim=1: SIMULA Rubio, Zamora (2B), Espino Laguna, Espino Mendez (2C), Sierra y Estacion-C (3C) en su zona vieja.
select left(v.perfil_id::text, 8) as perfil,
       (select r.nombre from public.perfiles pf join public.roles r on r.id = pf.rol_id where pf.id = v.perfil_id) as rol,
       array_to_string(v.zonas_antes, ', ') as zonas_antes,
       array_to_string(v.zonas_despues, ', ') as zonas_despues,
       v.motivo,
       case when v.revisar then 'REVISAR' else '' end as revisar,
       case when v.antes_ids <> v.despues_ids then 'CAMBIA' else '' end as cambia
  from (
${cuerpo}
  ) v
 order by cambia desc, revisar desc, rol, perfil;
`
writeFileSync('scripts/permisos-zona-224-diff.sql', out)
console.log('ok')
