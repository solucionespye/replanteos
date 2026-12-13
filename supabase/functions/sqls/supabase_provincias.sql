-- Acceso por provincias · ejecutar en Supabase > SQL Editor.
-- Se puede volver a ejecutar sin problema (usa "if not exists", "or replace" y "drop ... if exists").
-- Sin provincias asignadas = el usuario ve todas. El Superadmin siempre ve todas.
-- Revisa antes con supabase_comprobar_politicas.sql

alter table public.usuarios add column if not exists provincias text[] not null default '{}';

create or replace function public.es_superadmin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.usuarios u where u.id = auth.uid() and u.rol = 'superadmin' and u.activo = true);
$$;

-- Compara sin tildes ni mayúsculas (MÁLAGA = Malaga), sin necesitar extensiones
create or replace function public.provincia_permitida(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.usuarios u
    where u.id = auth.uid() and u.activo = true
      and (u.rol = 'superadmin'
           or coalesce(array_length(u.provincias, 1), 0) = 0
           or upper(translate(coalesce(p, ''), 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUAEIOUU'))
              in (select upper(translate(x, 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUAEIOUU')) from unnest(u.provincias) x))
  );
$$;

-- El Superadmin puede editar usuarios (para asignar provincias desde la app)
drop policy if exists "superadmin actualiza usuarios" on public.usuarios;
create policy "superadmin actualiza usuarios" on public.usuarios for update
  using (public.es_superadmin()) with check (public.es_superadmin());

-- Nadie salvo el Superadmin puede cambiar provincias (la Edge Function con service_role sigue funcionando)
create or replace function public.proteger_provincias() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.provincias is distinct from old.provincias and auth.uid() is not null and not public.es_superadmin() then
    raise exception 'Solo el Superadmin puede cambiar las provincias';
  end if;
  return new;
end $$;
drop trigger if exists trg_proteger_provincias on public.usuarios;
create trigger trg_proteger_provincias before update on public.usuarios
  for each row execute function public.proteger_provincias();

-- Política RESTRICTIVA en obras: se suma (AND) a las que ya tengas, solo puede recortar acceso, nunca ampliarlo
drop policy if exists "obras por provincia" on public.obras;
create policy "obras por provincia" on public.obras as restrictive for all
  using (public.provincia_permitida(provincia)) with check (public.provincia_permitida(provincia));
