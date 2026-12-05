-- 196 · Las alertas de Campo se ven en la campanita de avisos; el módulo «Alertas» deja de estar en el menú.
-- La ruta /alertas sigue existiendo (se llega desde la campanita: «Ver todas, atender y configurar avisos») y el permiso
-- «Alertas · Ver» sigue decidiendo quién recibe alertas. Idempotente. Re-correr si se re-corre la 154 (no toca en_menu, pero por si acaso).
update public.pantallas set en_menu = false where codigo = 'alertas' and en_menu is distinct from false;
