# Labores Culturales (AgroNoti + AGL) · diseño

Aprobado de palabra por el usuario (2026-12-06): «hagamosla, si toca cambiar algo lo hacemos».

## Intención
Que el supervisor de campo vea el cronograma de labores de cada lote (por DDT), registre lo que hizo cada día (personas y manzanas avanzadas) y vea el QPM (= jornales por mz) contra el del catálogo. Debe ser **muy simple**: muchos supervisores usan poco el teléfono. AGL manda (catálogo y plan); AgroNoti solo captura; Supabase es intermediario.

## Meta futura (condiciona el modelo de datos)
Un módulo «Guía técnica / Corrida por lote» que junte día a día TODO lo hecho en un lote (parámetros, fertirriego, maquinaria, inyección, labores…). Por eso cada registro de labor es un **evento con lote_id + fecha + tipo + cantidad**, con el lote como llave de catálogo. No se crean tablas paralelas de lotes.

## Metas
- Pantalla «Labores» en Campo (teléfono primero), 3 pasos: elegir lote → cronograma del lote → registrar (personas, mz).
- Plan por DDT: fecha, día, semana, jornales necesarios = jornal/mz × mz del lote.
- Avance por labor (mz hechas / mz totales); una labor puede tomar varios días.
- Registrar lo **fuera de plan**: cualquier labor del catálogo, cualquier fecha pasada; queda marcada «fuera de plan».
- QPM real = personas / mz avanzadas del día y acumulado; menor es mejor (verde ≤110 % del plan, ámbar ≤125 %, rojo más).
- Permisos propios por acción y por zona (supervisores, jefe, los que el usuario autorice). Sin roles hardcodeados.
- Sublotes **opcional**: interruptor por persona (se recuerda); por defecto lote completo / principales.
- Costos solo en AGL (no en el teléfono).

## No metas
- No se escribe una labor nueva en el teléfono: solo catálogo (AGL dueño). Si falta, se agrega en AGL.
- No planificar ni editar el plan en AgroNoti.
- Sin costos, sin salarios en AgroNoti.

## Enfoque
Copiar el patrón de «Análisis de extractor y savia» (sql/171): AGL publica configuración (catálogo de labores y plan por lote), AgroNoti registra por RPC idempotente por UUID con cola sin señal, AGL baja lo registrado y lo purga de Supabase. Alternativas descartadas: mantener todo en Supabase (viola «Supabase solo intermediario»); módulo solo en AGL (el campo no tendría dónde registrar).

## Decisiones del usuario
- Jornales necesarios = jornal/mz × mz (0,8 × 10 mz = 8).
- QPM: menor es mejor.
- Cada labor tiene un DDT; repetirla en otro DDT = otra fila del catálogo.
- Registro por varios días hasta completar el área.

## A cargo del constructor
Nombres de tablas/permisos, forma del cronograma, avisos de atraso, informe en AGL (demanda de personal, costos con tipos de persona y modo rápido «Jornales + costo total»).

## CONTRATO (para construir en paralelo; v1 solo en línea, como Análisis; sin sublotes aparte: cada fila de `turno_lotes` es un «lote»)

**El plan NO se guarda: se calcula** = catálogo de labores × lotes de cada turno activo. Fecha = `turnos_ciclo.fecha_siembra` + DDT. Una labor aplica si `ciclos/variedades/zonas` (listas vacías = todas; comparar sin tildes/mayúsculas/espacios/guiones, igual que `labor_aplica` de AGL `planificador_datos.py`) contienen el ciclo, la variedad del lote (`turno_lotes.variedad`) y la zona del turno. Jornales necesarios = `jornal_mz × area_mz` del lote. QPM = personas / mz (menor es mejor).

### SQL `sql/199_labores_culturales.sql` (idempotente, corre ×2; `exige` 125, 171)
- Pantalla `labores` (ruta `/labores-culturales`, modulo 'Campo', en_menu false), acciones: `ver`, `registrar`, `anular` (nuevas, sin concesiones; admin siempre puede), alcance por zona igual que `_agm_an_zonas` (copiar el patrón con la pantalla `labores`).
- `lab_catalogo(id text pk = código, nombre, ddt int, jornal_mz numeric, ciclos text[], variedades text[], zonas text[], activo bool, nota, actualizado_at)`.
- `lab_registros(id uuid pk del cliente, turno_ciclo_id uuid fk, lote text, labor_id text fk, fecha date, personas numeric>=0, area_mz numeric>=0, fuera_plan bool, nota, creado_por uuid, creado_en, eliminado_at, eliminado_por, eliminado_motivo, bajado_a_agl_en, huella text)`. Fecha no futura (zona America/Tegucigalpa). `fuera_plan` lo calcula la BASE (true si la labor no aplica al lote o no existe en el plan de ese lote). Un evento = lote + fecha + labor (base de la futura «Guía técnica por lote»).
- RLS cerrada; todo por funciones `security definer`.
- `fn_lab_publicar_catalogo(p jsonb {labores:[{codigo,nombre,ddt,jornal_mz,ciclos,variedades,zonas,activo,nota}], reemplazar bool})` — solo AGL (`_agm_exigir_agl('publicar')`).
- `fn_lab_estado()` -> jsonb `{hoy, temporada, catalogo:[…], lotes:[{turno_ciclo_id, turno, lote, nombre, variedad, orden, zona, zona_id, area_mz, fecha_siembra, ciclo, puede_registrar}], registros:[{id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, fuera_plan, nota, creado_por_nombre, creado_en}]}` solo turnos activos no archivados y zonas permitidas (`ver` o `registrar`); registros no eliminados.
- `fn_lab_guardar(p jsonb {id, turno_ciclo_id, lote, labor_id, fecha, personas, area_mz, nota})` idempotente por id (existe -> `{ya_existia:true}`); valida sesión, permiso `registrar` en la zona del turno, lote del turno, labor activa del catálogo, fecha.
- `fn_lab_anular(p {id, motivo})` borrado lógico (permiso `anular` o autor el mismo día).
- AGL: `fn_lab_exportar(p {limite<=1000, despues_de})`, `fn_lab_confirmar(p {lote, sha256_lote, cuantos})`, `fn_lab_purgar` (retención 30 días, solo confirmados con huella igual y turno ya no activo o tumba), igual que `fn_agm_analisis_*` (171 l.1155-1302); la purga se engancha en `fn_agm_purgar_bajadas` como lo hace la 171.
- Pruebas: `pruebas/sql/199_labores_culturales.sql` (begin…rollback, patrón de `pruebas/sql/171_*`).

### AGL
- `backend/agrometricas_labores.py` (copiar patrón `agrometricas_analisis.py`): publicar catálogo (`planificador_datos.labores()` → `fn_lab_publicar_catalogo`), bajar registros con huella y confirmar SOLO tras guardar en `data/labores_campo/` (partes mensuales YYYY-MM.json), a `planificador_datos.registros_labores` NO se mezcla en esta etapa (queda como fuente aparte `origen: campo`); enganchar en `agrometricas_campo.py` y botón «Publicar catálogo a campo» en /PL01 › Labores. Prueba `pruebas/prueba_agrometricas_labores.py`.

### UI AgroNoti (la hago yo): `src/lib/labores/laboresPura.ts` (plan, avance, QPM, semáforo; pruebas `pruebas/unit/labores_cultura.test.mjs`), `src/lib/labores/labores.ts` (rpc), `src/components/labores/*`, `src/app/(app)/labores-culturales/page.tsx`, ficha en `src/lib/campo/fichas.ts`.
