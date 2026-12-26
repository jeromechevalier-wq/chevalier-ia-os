-- 215 : LE MODE D'EMPLOI DES ÉCHÉANCES (le geste de 211 refait une fois). La base des tests a joué 211 deux fois : on repart de la phrase d'une seule installation sur tous les champs du module.
\ir aides.inc
reset role;
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.lignes() returns text language plpgsql as $$
declare v text;
begin
  perform public.structure_debut();
  select string_agg(concat_ws('|', objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main), E'\n' order by objet, champ)
    into v from public.mode_emploi_champs where espace_id = public.espace_courant();
  perform public.structure_fin();
  return v;
end $$;

do $$ begin
  perform set_config('app.utilisateur', 'migration', false);
  perform public.structure_debut();
  update public.mode_emploi_champs set phrase_cadenas = public.phrase_mode_emploi('securite'), ecrit_a_la_main = false
   where espace_id = public.espace_courant() and objet like 'echeances\_%' and phrase_cadenas = 'Se change dans le module Échéances.';
  perform public.structure_fin();
end $$;
create temp table avant215 as select pg_temp.lignes() as l;
\ir ../migrations/215_mode_emploi_echeances.sql
create temp table apres215 as select pg_temp.lignes() as l;
\ir ../migrations/215_mode_emploi_echeances.sql
do $$ begin
  if (select l from apres215) is distinct from pg_temp.lignes() then raise exception '215 rejouée change encore le mode d''emploi'; end if;
  if (select l from apres215) is not distinct from (select l from avant215) then raise exception '215 n''a rien changé'; end if;
  if position('echeances_documents|nom|saisi|non|Se change dans le module Échéances.|t' in (select l from apres215)) = 0 then
    raise exception '215 : un champ réglable n''a pas la phrase du module';
  end if;
  if position('echeances_documents|code|saisi|non|Se change dans le module' in (select l from apres215)) > 0 then
    raise exception '215 : une colonne sans droit de modification a été écrite';
  end if;
end $$;
\ir ../scripts/215-revenir.sql
do $$ begin
  if (select l from avant215) is distinct from pg_temp.lignes() then raise exception '215-revenir ne rend pas le mode d''emploi d''avant'; end if;
end $$;
