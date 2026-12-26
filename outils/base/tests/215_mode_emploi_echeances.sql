-- 215 : LE MODE D'EMPLOI DES ÉCHÉANCES. La base des tests a joué toutes les migrations deux fois : c'est l'état « rejoué », celui à atteindre.
-- On repasse à l'état « installée une fois » par le retour arrière, puis 215 doit rendre exactement l'état de départ.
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

create temp table rejoue as select pg_temp.lignes() as l;
\ir ../scripts/215-revenir.sql
create temp table une_fois as select pg_temp.lignes() as l;
\ir ../migrations/215_mode_emploi_echeances.sql
do $$ begin
  if (select l from une_fois) is not distinct from (select l from rejoue) then raise exception '215-revenir n''a rien changé'; end if;
  if (select l from rejoue) is distinct from pg_temp.lignes() then raise exception '215 ne rend pas le mode d''emploi d''une base rejouée'; end if;
end $$;
\ir ../migrations/215_mode_emploi_echeances.sql
do $$ begin
  if (select l from rejoue) is distinct from pg_temp.lignes() then raise exception '215 rejouée change encore le mode d''emploi'; end if;
end $$;
