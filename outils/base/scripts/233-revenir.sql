-- 233 : RETOUR ARRIÈRE (pas une migration ; joué par le test 233). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les bons saisis à la main RESTENT dans achats_bl_recus, visibles et rapprochables
-- comme les autres ; leurs lignes de achats_bl_saisies_main restent, fermées. Plus aucun bon ne se saisit à la main (l'écran dit « pas encore installé »).
--   Les contrôles élargis de achats_bl_recus RESTENT (ils portent les bons saisis), ainsi que le refus de « remettre la lecture » sur un bon saisi. Un rejeu de 007 redonne des droits :
--   rejouer ce script. Pour tout remettre : migrations/233_bon_saisi_main.sql. Aucun ordre imposé avec les autres retours arrière des BL.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regclass('public.achats_bl_saisies_main') is null then raise exception '233-revenir : la migration 233 n''est pas installée'; end if;
end $$;
drop function if exists public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric);
revoke all on public.achats_bl_saisies_main from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke insert (bl_recu_id, fournisseur_id, etablissement_id, chantier_id, montant_ht, montant_ttc) on public.achats_bl_saisies_main from porte;
select public.structure_debut();
update public.mode_emploi_champs set archive_le = now() where objet = 'achats_bl_saisies_main' and archive_le is null;
update public.mode_emploi_objets set archive_le = now() where objet = 'achats_bl_saisies_main' and archive_le is null;
update public.registre_tables set archive_le = now() where nom_table = 'achats_bl_saisies_main' and archive_le is null;
select public.structure_fin();
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
