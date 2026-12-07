-- Acceso a Suc, elegido por el Superadmin usuario a usuario (igual que acceso_automacro).
-- Ejecutar una vez en Supabase → SQL Editor. Sin marcar (null/false) = sin acceso; el Superadmin accede siempre.
alter table public.usuarios add column if not exists acceso_suc boolean;
