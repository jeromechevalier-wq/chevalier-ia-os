-- 204 : L'AVANCEMENT DE CHAQUE FACTURE AVEC L'ÉTAPE « CHANTIER », v_factures_avancement_etape (liste des factures : la colonne « Chantier »).
-- Lecture seule : aucune table, aucune colonne, aucun index, aucune fonction, aucune ligne écrite ni réécrite. Le statut d'une facture et les portes d'écriture ne changent pas.
-- PLAN : PAS ENCORE INSTALLÉE. Installable SEULE, par son fichier, sur une base qui a 100 (v_affectation_lignes), avec le compte propriétaire des vues, en une transaction
-- (psql -1, lock_timeout=5s). Sauvegarde avant, répétition à blanc, chaque espace. Elle ne demande pas 135.
-- APRÈS UN REJEU DE 007 (droits des robots) OU DE 100, REJOUER 204 : 007 redonne des droits sur les vues ; les « revoke » de 204 remettent les siens.
--
-- Pourquoi une vue À PART et non des colonnes ajoutées à v_factures_avancement : un rejeu de 135 (demandé après 007 ou 100) échouerait ensuite (« on ne retire pas une
-- colonne d'une vue »). La fiche d'une facture montre le rond « 3 · Chantier » : un morceau (une ligne et toutes ses parts, le reste non réparti, ou la facture sans ligne)
-- est fait quand son chantier est choisi ET, pour une ligne, sa catégorie posée ou inutile. Les sommes de 135 comptent le chantier et la catégorie séparément : elles ne
-- savent pas dire « les deux à la fois ».
-- Ce que fait ce fichier : UNE vue (security_invoker), une rangée par facture.
--   - Elle lit SEULEMENT v_affectation_lignes, en un seul passage (par morceau, puis par facture) : aucune règle d'héritage recopiée.
--   - Toutes les colonnes de v_factures_avancement, mêmes noms, mêmes valeurs, puis cinq colonnes : etape_morceaux, etape_reste (morceaux pas faits), etape_montants
--     (morceaux qui ont un montant), etape_total_ht, etape_fait_ht (montant des morceaux faits).
-- Vitesse : voir scripts/204-volume.sql (la vue est recalculée en entier à chaque page de 1 000, comme 135) ; compter les factures de chaque espace avant de l'installer.
-- Droits : lecture pour porte seulement (l'écran) ; rien pour public, robot_reflets (n8n), indicateurs, robot_courrier, robot_lecture.
-- Sans elle, l'écran marche : il lit 135, et la colonne « Chantier » dit « – ⓘ ».
-- Rejouable (deux fois de suite sans erreur). Retour arrière : scripts/204-revenir.sql (retire la vue, rien d'autre). Prouvée par tests/204_factures_avancement_etape.sql.

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or not exists (select 1 from pg_roles where rolname = 'porte') then
    raise exception '204 demande la migration 100 (v_affectation_lignes) et le rôle porte';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La vue : par morceau, puis par facture
create or replace view public.v_factures_avancement_etape with (security_invoker = true) as
select m.espace_id, m.facture_id,
       sum(m.rangees)::integer as rangees,
       sum(m.a_choisir)::integer as chantiers_reste,
       sum(m.montants)::integer as chantiers_montants,
       sum(m.total_ht) as chantiers_total_ht,
       sum(m.fait_ht) as chantiers_fait_ht,
       (count(*) filter (where m.rangee = 'ligne'))::integer as lignes,
       (count(*) filter (where m.morceau))::integer as categories_morceaux,
       (count(*) filter (where m.morceau and not m.faite))::integer as categories_reste,
       (count(m.total_ht) filter (where m.morceau))::integer as categories_montants,
       sum(m.total_ht) filter (where m.morceau) as categories_total_ht,
       sum(m.total_ht) filter (where m.morceau and m.faite) as categories_fait_ht,
       count(*)::integer as etape_morceaux,
       (count(*) filter (where m.manque))::integer as etape_reste,
       count(m.total_ht)::integer as etape_montants,
       sum(m.total_ht) as etape_total_ht,
       sum(m.total_ht) filter (where not m.manque) as etape_fait_ht
  from (select a.espace_id, a.facture_id, a.rangee, a.ligne_id,
               count(*) as rangees,
               count(*) filter (where a.ou = 'a_choisir') as a_choisir,
               count(a.part_montant_ht) as montants,
               sum(a.part_montant_ht) as total_ht,
               sum(a.part_montant_ht) filter (where a.ou is distinct from 'a_choisir') as fait_ht,
               a.rangee in ('ligne', 'toute_la_facture') as morceau,
               bool_or(coalesce(a.categorie, '') <> '' or a.categorie_utile is false) as faite,
               -- « reste à faire » (le rond de la fiche) : une part à choisir, ou une ligne sans catégorie alors qu'il en faut une
               coalesce(bool_or(a.ou = 'a_choisir'), false)
                 or (a.rangee = 'ligne' and bool_or(not (coalesce(a.categorie, '') <> '' or a.categorie_utile is false))) as manque
          from public.v_affectation_lignes a
         group by a.espace_id, a.facture_id, a.rangee, a.ligne_id) m
 group by m.espace_id, m.facture_id;
comment on view public.v_factures_avancement_etape is 'L''avancement de chaque facture avec l''étape « Chantier » (204), une rangée par facture : les colonnes de v_factures_avancement, puis les comptes et les sommes HT du rond « 3 · Chantier » de la fiche (morceaux faits : chantier choisi et, pour une ligne, catégorie posée ou inutile). Le pourcentage est calculé par l''écran, avec la règle de la fiche. Lecture seule.';
comment on column public.v_factures_avancement_etape.etape_morceaux is 'Nombre de morceaux : lignes (toutes leurs parts), reste non réparti, ou la facture sans ligne.';
comment on column public.v_factures_avancement_etape.etape_reste is 'Morceaux pas faits : une part à choisir, ou une ligne sans catégorie alors qu''il en faut une.';
comment on column public.v_factures_avancement_etape.etape_montants is 'Morceaux qui ont un montant.';
comment on column public.v_factures_avancement_etape.etape_total_ht is 'Somme des montants HT des morceaux (vide si aucun montant n''est lu).';
comment on column public.v_factures_avancement_etape.etape_fait_ht is 'Somme des montants HT des morceaux faits.';

-- ------------------------------------------------------------------ 2. Les droits (007 les redonne à chaque rejeu : ces « revoke » les reprennent)
revoke all on public.v_factures_avancement_etape from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_factures_avancement_etape to porte;
