-- Comprobaciones ANTES (y después) de aplicar supabase_provincias.sql. Solo leen datos; ejecuta cada bloque por separado.

-- 1) ¿Tiene obras la seguridad por filas (RLS) activada? Si sale false, ninguna política hace efecto.
select relname, relrowsecurity as rls_activado
from pg_class where oid = 'public.obras'::regclass;

-- 2) Políticas que ya existen en obras y usuarios (permissive = se suman con OR; restrictive = se aplican con AND)
select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename in ('obras', 'usuarios')
order by tablename, policyname;

-- 3) Triggers que ya hay en usuarios (para que no choquen con el nuevo)
select tgname from pg_trigger where tgrelid = 'public.usuarios'::regclass and not tgisinternal;

-- 4) Cómo están escritas las provincias en obras (y cuántas están vacías: un usuario con provincias asignadas NO verá las vacías)
select coalesce(nullif(trim(provincia), ''), '(vacía)') as provincia, count(*) as obras
from public.obras group by 1 order by 2 desc;

-- 5) SIMULACIÓN sin guardar nada: qué vería un usuario concreto. Cambia los dos UUID por los de un usuario de prueba.
-- Se ejecuta TODO junto; el rollback final deshace cualquier cambio.
begin;
  update public.usuarios set provincias = '{MÁLAGA}' where id = '00000000-0000-0000-0000-000000000000';
  set local role authenticated;
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000000', 'role', 'authenticated')::text, true);
  select provincia, count(*) as obras from public.obras group by 1 order by 2 desc;   -- debería salir solo MÁLAGA
rollback;
