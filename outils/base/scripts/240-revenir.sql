-- Retour arrière de 240 (pas une migration) : les règles restrictives reprennent leur texte et leurs rôles d'avant, le rôle perd tous ses droits (le rôle reste, sans droit).
-- Aucune ligne écrite ni effacée. Rejouable.
set lock_timeout = '5s';

do $$
declare r record;
begin
  for r in select p.polname, p.polrelid::regclass as t, obj_description(p.oid, 'pg_policy') as note, pg_get_expr(p.polqual, p.polrelid) as expr
             from pg_policy p where obj_description(p.oid, 'pg_policy') like 'avant 240 : %' loop
    -- Le texte d'avant ne revient que si la règle porte encore l'ajout de 240 : une règle reposée depuis (plus récente) n'est pas écrasée.
    if position('robot_sauvegarde' in r.expr) > 0 then
      execute format('alter policy %I on %s using (%s)', r.polname, r.t, substr(r.note, length('avant 240 : ') + 1));
    end if;
    execute format('comment on policy %I on %s is null', r.polname, r.t);
  end loop;
  -- Les règles de lecture seule redeviennent « pour tous les rôles » (leur texte n'a jamais changé).
  for r in select p.polname, p.polrelid::regclass as t from pg_policy p where obj_description(p.oid, 'pg_policy') = 'avant 240, rôles : tous' loop
    execute format('alter policy %I on %s to public', r.polname, r.t);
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
