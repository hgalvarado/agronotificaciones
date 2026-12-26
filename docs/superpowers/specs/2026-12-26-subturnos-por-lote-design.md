
## Ampliación: medir un lote por partes (2026-12-26, aprobada)
Un lote partido en el campo por una calle (1003-070 «Pista-3y4» en T1003-T12) se mide por partes con los nombres que escribe el usuario.
Descartado: crear sublotes (solo con autorización de gerencia). Se definen una vez por turno y ciclo (la marca es del turno).
- AGL: /TR02 «Medir por partes» (mismo permiso «Parámetros por lote»); «Turno completo» las quita. La lectura guarda `lote#parte`.
- Base: `turnos_ciclo.partes` (sql/260, parcha la 259). El teléfono las recibe como subturnos: no cambia su código.
- Límites: renombrar una parte no cambia lo ya registrado; todas las PCs con AGL nuevo (una anterior marcaría la lectura con aviso).
