-- =====================================================================
--  ASIGNACIONES (coordinador → técnico)  ·  Ejecutar UNA vez en Supabase
--  SQL Editor → New query → pegar todo → Run
--  Se puede volver a ejecutar sin problema (es idempotente).
-- =====================================================================

-- 1) Tabla
create table if not exists public.asignaciones (
  id                  bigint generated always as identity primary key,
  obra_id             text        not null,            -- id de la obra (se guarda como texto)
  obra_direccion      text,                            -- copia de la dirección, para los avisos
  tecnico_id          uuid        not null,            -- usuario técnico que la recibe
  tecnico_nombre      text,
  asignado_por        uuid,
  asignado_por_nombre text,
  estado              text        not null default 'activa'
                      check (estado in ('activa','retirada','cerrada')),
  visto               boolean     not null default false,   -- false = punto de color en «Asignadas»
  nota                text,                            -- aviso al reasignar: «Reasignada por X a Y»
  creado              timestamptz not null default now(),
  cerrada_en          timestamptz
);

create index if not exists asignaciones_tecnico_idx on public.asignaciones (tecnico_id, estado);
create index if not exists asignaciones_obra_idx    on public.asignaciones (obra_id, estado);

alter table public.asignaciones enable row level security;

-- 2) ¿El usuario conectado es coordinador o superadmin activo?
create or replace function public.es_gestor()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.usuarios u
    where u.id = auth.uid() and u.activo = true and u.rol in ('coordinador','superadmin')
  );
$$;
grant execute on function public.es_gestor() to authenticated;

-- 3) Permisos por fila
drop policy if exists asig_select on public.asignaciones;
create policy asig_select on public.asignaciones for select to authenticated
  using (tecnico_id = auth.uid() or public.es_gestor());

drop policy if exists asig_insert on public.asignaciones;
create policy asig_insert on public.asignaciones for insert to authenticated
  with check (public.es_gestor());

drop policy if exists asig_update on public.asignaciones;
create policy asig_update on public.asignaciones for update to authenticated
  using (public.es_gestor() or tecnico_id = auth.uid())
  with check (public.es_gestor() or (tecnico_id = auth.uid() and estado in ('activa','cerrada')));

drop policy if exists asig_delete on public.asignaciones;
create policy asig_delete on public.asignaciones for delete to authenticated
  using (public.es_gestor());

grant select, insert, update, delete on public.asignaciones to authenticated;

-- 4) El técnico solo puede marcar «vista» o cerrar su asignación; nada más
create or replace function public.asig_limitar_tecnico()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if public.es_gestor() then
    return new;
  end if;
  if new.obra_id is distinct from old.obra_id
     or new.tecnico_id is distinct from old.tecnico_id
     or new.asignado_por is distinct from old.asignado_por
     or new.nota is distinct from old.nota
     or new.creado is distinct from old.creado then
    raise exception 'No permitido';
  end if;
  if new.estado is distinct from old.estado and new.estado <> 'cerrada' then
    raise exception 'No permitido';
  end if;
  return new;
end;
$$;

drop trigger if exists asig_limitar_tecnico on public.asignaciones;
create trigger asig_limitar_tecnico
  before update on public.asignaciones
  for each row execute function public.asig_limitar_tecnico();

-- 5) Lista de técnicos que ve el coordinador en «Asignar» (no depende de los permisos de la tabla usuarios)
create or replace function public.tecnicos_asignables()
returns table (id uuid, nombre text, provincias jsonb)
language sql stable security definer
set search_path = public
as $$
  select u.id, u.nombre, coalesce(to_jsonb(u.provincias), '[]'::jsonb)
  from public.usuarios u
  where public.es_gestor() and u.activo = true and u.rol = 'tecnico'
  order by u.nombre;
$$;
grant execute on function public.tecnicos_asignables() to authenticated;

-- 6) Cambios en vivo (el punto de color aparece sin recargar)
do $$
begin
  alter publication supabase_realtime add table public.asignaciones;
exception when duplicate_object then
  null;
end $$;

-- 7) Cerrar obra compartida: si un técnico la cierra, se cierra para todos los que la tienen
create or replace function public.cerrar_obra_asignada(p_asignacion bigint)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  v_obra text;
  n integer;
begin
  select obra_id into v_obra
  from public.asignaciones
  where id = p_asignacion
    and estado = 'activa'
    and (tecnico_id = auth.uid() or public.es_gestor());

  if v_obra is null then
    raise exception 'No permitido';
  end if;

  update public.asignaciones
     set estado = 'cerrada', cerrada_en = now()
   where obra_id = v_obra and estado = 'activa';

  get diagnostics n = row_count;
  return n;
end;
$$;

grant execute on function public.cerrar_obra_asignada(bigint) to authenticated;
