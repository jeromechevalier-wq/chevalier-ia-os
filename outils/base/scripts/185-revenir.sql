-- 185 : RETOUR ARRIÈRE (pas une migration ; joué par le test 185). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec une sauvegarde avant. Rejouable.
-- Les calculs redeviennent « source », la colonne calcule_depuis est retirée, les deux contraintes de 001 reviennent. Aucune ligne du métier touchée.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
select public.structure_debut();
update public.registre_tables set nature = 'source' where espace_id = public.espace_modele() and nature = 'calcul';
select public.structure_fin();
select public.preparer_espaces();   -- la copie de chaque espace d'abord : la contrainte de 001 refuserait un « calcul »
alter table public.registre_tables drop constraint if exists registre_reflet_complet;
alter table public.registre_tables drop column if exists calcule_depuis;
alter table public.registre_tables drop constraint if exists registre_tables_nature_check;
alter table public.registre_tables add constraint registre_tables_nature_check check (nature in ('source', 'reflet'));
alter table public.registre_tables add constraint registre_reflet_complet check (
  (nature = 'source' and verite_ou is null and robot is null)
  or (nature = 'reflet' and char_length(btrim(coalesce(verite_ou, ''))) > 0 and char_length(btrim(coalesce(robot, ''))) > 0));
select public.structure_debut();
select public.remplir_mode_emploi();   -- archive la ligne de la colonne retirée
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
