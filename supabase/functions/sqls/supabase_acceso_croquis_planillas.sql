-- Acceso a Croquis y Planillas, elegido por el Superadmin usuario a usuario (igual que acceso_automacro).
-- Ejecutar una vez en Supabase → SQL Editor. Sin marcar (null/false) = sin acceso; el Superadmin accede siempre.
alter table public.usuarios add column if not exists acceso_croquis boolean;
alter table public.usuarios add column if not exists acceso_planillas boolean;
