-- 195 · El control de columnas de persona (sql/192) encontró en PRODUCCIÓN `pantallas.modo_acceso_por` (quién cambió el modo de acceso de
-- una pantalla, sql/169). Es configuración, no un registro de trabajo: se marca como excluida (igual que fert_configuracion.updated_by).
-- Idempotente. Re-correr si se re-corre la 192.
insert into seguridad.perfil_referencias (tabla, columna, nota, excluida) values
  ('public.pantallas', 'modo_acceso_por', 'configuración, no registro', true)
on conflict (tabla, columna) do nothing;
