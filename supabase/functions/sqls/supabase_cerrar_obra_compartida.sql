-- =====================================================================
--  CERRAR OBRA COMPARTIDA  ·  Ejecutar UNA vez en Supabase
--  SQL Editor → New query → pegar todo → Run   (se puede repetir sin problema)
--  Efecto: si una obra está asignada a varios técnicos y uno la cierra,
--  se cierra para todos.
-- =====================================================================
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
