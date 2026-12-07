-- =====================================================================
--  REVISAR SEGURIDAD (SOLO LECTURA)  ·  Supabase → SQL Editor → New query
--  No modifica nada. Ejecuta cada bloque por separado y copia el resultado.
--  Sirve para ver qué políticas (RLS) existen de verdad, sobre todo en
--  las tablas: usuarios, obras, obras_borradas y conexiones.
-- =====================================================================

-- 1) ¿Tienen RLS activado las tablas? (rls_activo debe ser true en todas)
select c.relname as tabla, c.relrowsecurity as rls_activo
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;

-- 2) Políticas existentes (qué puede hacer cada rol en cada tabla)
select tablename as tabla, policyname as politica, cmd as operacion, roles,
       qual as condicion_using, with_check as condicion_check
from pg_policies
where schemaname = 'public'
order by tablename, cmd, policyname;

-- 3) Permisos directos sobre las tablas para los roles de la web
--    (anon = sin sesión; authenticated = con sesión). Para anon no debería haber nada útil.
select table_name as tabla, grantee, string_agg(privilege_type, ', ' order by privilege_type) as permisos
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee
order by table_name, grantee;

-- 4) Funciones de la base de datos que se ejecutan con permisos del propietario (security definer)
select p.proname as funcion, pg_get_function_identity_arguments(p.oid) as argumentos,
       p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.prosecdef desc, p.proname;
