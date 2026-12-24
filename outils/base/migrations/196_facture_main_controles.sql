-- 196 : UNE SAISIE À LA MAIN SANS PDF NE COMPTE PLUS SANS CONTRÔLES (spec facture-sans-pdf, brief A4, règle R3-2 ; décision du propriétaire du 24/12).
-- PAS ENCORE INSTALLÉE. S'installe ENSEMBLE avec 189 et 191 : 189, 191, puis 196, dans la même opération (sauvegarde avant, répétition à blanc, une transaction par fichier, comptages).
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune table, aucune colonne, aucune vue (un déclencheur sur factures_meme_refus, voir plus bas) ; aucune ligne écrite à l'installation. Les saisies qui comptent déjà ne sont pas rejugées.
--
-- Ce qu'elle fait : redéfinit la SEULE facture_main_faire_compter (mêmes refus nommés que 191 : voie, personne, introuvable, rejetée, pas_allume, meme_facture_a_trancher ; « elle compte
-- déjà » rend toujours null). Sinon elle rend « controles_a_passer » SANS RIEN ÉCRIRE. Ses trois appelantes (factures_saisir_main, factures_refuser_meme, factures_confirmer_meme)
-- ne sont pas redéfinies. Le serveur calcule alors les contrôles (les mêmes que l'écran) et appelle factures_compter.
-- Les refus « saisie_en_double » et « agence_a_choisir » de 191 partent d'ici : les contrôles « Doublon » et « Agence » les disent (factures_compter refuse toujours
-- agence_autre_fournisseur ; annuler_rejet_facture garde facture_saisie_en_double).
--
-- EN-TÊTE DE MISE EN SERVICE :
--   (1) Après 189 et 191. APRÈS UN REJEU DE 189 OU DE 191 : REJOUER 196 (elles remettent l'ancien corps).
--   (2) Base SANS 196 avec le code neuf : rien ne casse, mais la base garde la règle de 191 (la saisie compte sans contrôle à l'enregistrement).
--   (3) Retour arrière : scripts/196-revenir.sql (remet le corps de 191), à jouer AVANT 191-revenir.sql.
-- Elle pose aussi UN déclencheur sur factures_meme_refus : après « Non, ce sont deux factures », le « Doublon » du couple s'éteint (décision du 24/12/2026) ; les deux factures
-- entrent dans la file de recalcul des statuts (138), si elle existe. Fonction à elle : le retour arrière de 138 n'en dépend pas.
-- Rejouable. Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 196_facture_main_controles.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.facture_main_faire_compter(uuid)') is null or to_regprocedure('public.facture_saisie_en_double(uuid)') is null then
    raise exception '196 demande les migrations 189 et 191 : les installer d''abord';
  end if;
end $$;

create or replace function public.facture_main_faire_compter(p_facture_id uuid) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_statut public.statut_facture;
begin
  if not public.facture_main_voie_permise() then
    raise exception 'Une facture se saisit à l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_qui is null or not public.est_personne_valide(v_qui) then
    raise exception 'Ce geste demande une personne connue de cet espace' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found or not public.facture_est_a_reclamer(p_facture_id) then
    raise exception 'Cette facture n''est pas une saisie sans PDF' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'acceptee' then return null; end if;   -- elle compte déjà
  if v_statut <> 'a_valider' then return 'facture_rejetee'; end if;
  if not public.sans_validation_actif() then return 'pas_allume'; end if;
  -- La marque est posée par factures_confirmer_meme seulement, le temps de cet appel : la personne vient de répondre « Oui » pour CETTE saisie, la question ne la retient plus.
  if coalesce(current_setting('app.oui_meme_en_cours', true), '') <> p_facture_id::text
     and public.facture_meme_a_trancher(p_facture_id) then return 'meme_facture_a_trancher'; end if;
  return 'controles_a_passer';   -- rien d'écrit : le serveur calcule les contrôles puis appelle factures_compter
end $$;

comment on function public.facture_main_faire_compter(uuid) is 'Dit pourquoi une saisie à la main sans PDF ne compte pas : null si elle compte déjà, sinon une raison (controles_a_passer : le serveur calcule les contrôles puis appelle factures_compter). N''écrit rien (196).';

-- Droits (007 redonne tout à chaque rejeu) : comme 191.
revoke all on function public.facture_main_faire_compter(uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.facture_main_faire_compter(uuid) to porte;

create or replace function public.facture_meme_refus_recalcul() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if to_regclass('public.factures_controles_a_refaire') is not null then
    insert into public.factures_controles_a_refaire (portee, facture_id, raison)
    select distinct 'facture', x.id, 'meme_facture' from nouvelles n cross join lateral (values (n.manuelle_id), (n.autre_id)) x(id);
  end if;
  return null;
end $$;
revoke all on function public.facture_meme_refus_recalcul() from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.facture_meme_refus_recalcul() to porte;
drop trigger if exists zy_meme_refus_recalcul on public.factures_meme_refus;
create trigger zy_meme_refus_recalcul after insert on public.factures_meme_refus referencing new table as nouvelles for each statement execute function public.facture_meme_refus_recalcul();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
