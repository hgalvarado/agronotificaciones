-- Borra las muestras DEMO de Análisis de extractor y savia (solo DESARROLLO). La variedad puesta en turno_lotes la
-- vuelve a escribir AGL al publicar los lotes.
\set ON_ERROR_STOP 1
delete from public.agm_analisis where usuario_appsheet = 'DEMO';
