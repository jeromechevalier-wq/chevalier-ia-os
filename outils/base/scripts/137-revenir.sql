-- 137 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec
-- l'accord du propriétaire et une sauvegarde avant. Rejouable, et sans effet si 137 n'est pas installée (tout est en « if exists »).
-- Il retire, DANS CET ORDRE :
--   (1) les treize déclencheurs posés par 137 sur les tables EXISTANTES (les écritures des factures ne refont plus aucun carnet) ;
--   (2) les cadenas des trois tables neuves (leurs déclencheurs) ;
--   (3) les cinq vues de lecture ;
--   (4) les fonctions et la procédure de 137.
-- CE QUI RESTE : les trois tables (carnets_hausses, carnets_hausses_lignes, negociations_references), leurs lignes, leurs index, leur registre et leur mode d'emploi.
-- Rien n'est effacé. Sans les déclencheurs, les carnets VIEILLISSENT : ils sont « à ne pas lire » jusqu'au rejeu de 137 (les droits des rôles sur les tables sont
-- retirés ici pour que personne ne les lise ni ne les écrive entre-temps ; 137 les rend).
-- POUR RÉPARER : rejouer migrations/137_carnets_hausses.sql, puis la reprise (scripts/137-reprise.sql), puis vérifier que v_carnets_hausses_ecarts est vide.
-- Utilisation, depuis outils/base :
--   begin;
--   set local lock_timeout = '5s';
--   \ir scripts/137-revenir.sql
--   commit;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- (1) Les déclencheurs des tables existantes.
drop trigger if exists zz_carnets_decision_ajout on public.factures_decisions;
drop trigger if exists zz_carnets_ligne_ajout on public.lignes_facture_lues;
drop trigger if exists zz_carnets_ligne_modification on public.lignes_facture_lues;
drop trigger if exists zz_carnets_ligne_corrigee_ajout on public.lignes_facture_corrigees;
drop trigger if exists zz_carnets_ligne_corrigee_modification on public.lignes_facture_corrigees;
drop trigger if exists zz_carnets_correction_ajout on public.factures_corrections;
drop trigger if exists zz_carnets_lien_ajout on public.lignes_facture_articles;
drop trigger if exists zz_carnets_lien_modification on public.lignes_facture_articles;
drop trigger if exists zz_carnets_identite_modification on public.factures_identite;
drop trigger if exists zz_carnets_fournisseur_modification on public.fournisseurs;
drop trigger if exists zz_carnets_resultat_ajout on public.resultats_decisions;
drop trigger if exists zz_carnets_resultat_modification on public.resultats_decisions;
drop trigger if exists zz_carnets_decision_hausse_modification on public.decisions_hausses;

-- (2) Les cadenas des tables neuves (seulement si les tables existent : « drop trigger if exists » demande la table).
do $$
begin
  if to_regclass('public.carnets_hausses') is not null then
    drop trigger if exists ba_carnets_hausses_garde on public.carnets_hausses;
    revoke all on public.carnets_hausses from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
  if to_regclass('public.carnets_hausses_lignes') is not null then
    drop trigger if exists ba_carnets_hausses_lignes_garde on public.carnets_hausses_lignes;
    revoke all on public.carnets_hausses_lignes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
  if to_regclass('public.negociations_references') is not null then
    drop trigger if exists ab_negociations_references_garde on public.negociations_references;
    revoke all on public.negociations_references from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
  end if;
end $$;

-- (3) Les vues.
drop view if exists public.v_carnets_hausses_ecarts;
drop view if exists public.v_carnets_negociations;
drop view if exists public.v_carnets_hausses_mois;
drop view if exists public.v_carnets_hausses_fournisseurs;
drop view if exists public.v_carnets_hausses;

-- (4) Les fonctions et la procédure.
drop function if exists public.carnets_apres_decision_hausse();
drop function if exists public.carnets_apres_resultat();
drop function if exists public.carnets_apres_fournisseur();
drop function if exists public.carnets_apres_identite();
drop function if exists public.carnets_apres_lien_modifie();
drop function if exists public.carnets_apres_lien();
drop function if exists public.carnets_apres_modification();
drop function if exists public.carnets_apres_ajout();
drop function if exists public.carnets_apres_decision();
drop function if exists public.carnets_refaire_factures(uuid[], boolean);
drop function if exists public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid);
drop function if exists public.carnets_passage_du_jour(integer);
drop procedure if exists public.carnets_reprendre(integer, integer);
drop function if exists public.carnets_refaire_tout();
drop function if exists public.refaire_carnets_article(uuid);
drop function if exists public.carnets_calculer(jsonb, text, date, date, numeric, text, uuid);
drop function if exists public.carnets_achats_article(uuid);
drop function if exists public.carnets_archiver_negociation(uuid);
drop function if exists public.carnets_suggestion_negociation(jsonb, uuid);
drop function if exists public.carnets_prix_facture(jsonb, uuid, text);
drop function if exists public.carnets_etat_tout_hors_unite();
drop function if exists public.carnets_premiere_annee(integer);
drop function if exists public.carnets_annee_plancher();
drop function if exists public.carnets_pourcentage(numeric, numeric);
drop function if exists public.carnets_date_arret(uuid);
drop function if exists public.carnets_montant_ligne(numeric, numeric, numeric);
drop function if exists public.negociations_references_garde();
drop function if exists public.carnets_hausses_garde();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
