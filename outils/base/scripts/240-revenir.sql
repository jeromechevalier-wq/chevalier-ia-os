-- Retour arrière de 240 (pas une migration) : les règles restrictives reprennent leur texte d'avant, le rôle perd tous ses droits (le rôle reste, sans droit).
-- Aucune ligne écrite ni effacée. Rejouable.
set lock_timeout = '5s';

do $$
declare r record;
begin
  for r in select p.polname, p.polrelid::regclass as t, obj_description(p.oid, 'pg_policy') as note
             from pg_policy p where obj_description(p.oid, 'pg_policy') like 'avant 240 : %' loop
    execute format('alter policy %I on %s using (%s)', r.polname, r.t, substr(r.note, length('avant 240 : ') + 1));
    execute format('comment on policy %I on %s is null', r.polname, r.t);
  end loop;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'robot_sauvegarde') then
    alter default privileges in schema public revoke select on tables from robot_sauvegarde;
    revoke all on all tables in schema public from robot_sauvegarde;
    revoke execute on all functions in schema public from robot_sauvegarde;
    revoke usage on schema public from robot_sauvegarde;
  end if;
end $$;

reset lock_timeout;
