-- 135 : L'AVANCEMENT DE CHAQUE FACTURE, v_factures_avancement (liste des factures : colonnes « Chantiers » et « Catégories », vue « Factures en cours », chiffre du menu).
-- Lecture seule : aucune table, aucune colonne, aucun index, aucune fonction, aucune ligne écrite ni réécrite. Le statut d'une facture et les portes ne changent pas.
-- PLAN : PAS ENCORE INSTALLÉE. Installable SEULE, par son fichier, sur une base qui a 100 (v_affectation_lignes), avec le compte propriétaire des vues, en une transaction
-- (psql -1, lock_timeout=5s). Sauvegarde avant, répétition à blanc, chaque espace. Elle ne demande ni 133 ni 134.
-- APRÈS UN REJEU DE 007 (droits des robots) OU DE 100, REJOUER 135 : 007 redonne des droits sur les vues ; les « revoke » de 135 remettent les siens.
--
-- Pourquoi : la fiche d'une facture montre « Chantiers 50 % » et « Catégories 100 % ✓ », calculés par l'écran sur les rangées de v_affectation_lignes (100). La liste doit
-- montrer LE MÊME nombre pour toutes les factures d'un coup : la base rend, par facture, les SOMMES dont l'écran a besoin ; l'écran applique ensuite la même règle
-- d'arrondi que la fiche (js/modules/achatsfactures/avancement-logique.js, `pourcentDeSommes` : une seule fonction pour la fiche et pour la liste).
-- Ce que fait ce fichier : UNE vue, v_factures_avancement (security_invoker), une rangée par facture.
--   - Elle lit SEULEMENT v_affectation_lignes : la règle d'héritage (« la ligne, sinon son bon, sinon la facture ») reste à UN seul endroit, jamais recopiée ici.
--   - Calculs SIMPLES (règle du 01/12/2026) : des comptes et des sommes, en deux regroupements (par morceau, puis par facture). Aucune valeur « à la date de ».
--   - Colonnes : rangees (nombre de rangées), chantiers_reste (rangées « à choisir »), chantiers_montants (rangées avec un montant), chantiers_total_ht (montant total),
--     chantiers_fait_ht (montant affecté : destination choisie), lignes (nombre de lignes), categories_morceaux (lignes, ou la facture entière sans ligne ; le « reste non
--     réparti » n'est pas un morceau), categories_reste (morceaux sans catégorie), categories_montants (morceaux avec un montant), categories_total_ht (montant total des
--     morceaux), categories_fait_ht (montant catégorisé). Une ligne est « faite » si elle a une catégorie OU si elle n'en a pas besoin (categorie_utile faux).
-- Vitesse : mesurée par scripts/135-volume.sql (1 000, 3 000 et 10 000 factures de 20 lignes), lue en entier ET par pages de 1 000 comme l'écran et le menu : la vue est
--   recalculée en entier à chaque page (21/12/2026 : 0,2 à 0,3 s à 1 000 factures, 1,3 s à 3 000, 9,4 s à 10 000). Compter les factures de chaque espace avant de l'installer.
-- Droits : lecture pour porte seulement (l'écran et le chiffre du menu) ; rien pour public, robot_reflets (n8n), indicateurs, robot_courrier, robot_lecture.
-- Sans elle, l'écran se replie seul (colonnes « – ⓘ », vue « Factures en cours » = factures à valider, comme avant), sans message d'erreur.
-- Rejouable (deux fois de suite sans erreur). Retour arrière : scripts/135-revenir.sql (retire la vue, rien d'autre). Prouvée par tests/135_factures_avancement.sql.

do $$ begin
  if to_regclass('public.v_affectation_lignes') is null or not exists (select 1 from pg_roles where rolname = 'porte') then
    raise exception '135 demande la migration 100 (v_affectation_lignes) et le rôle porte';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. La vue : par morceau (une ligne et ses parts, la facture sans ligne, le reste), puis par facture
create or replace view public.v_factures_avancement with (security_invoker = true) as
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
       sum(m.total_ht) filter (where m.morceau and m.faite) as categories_fait_ht
  from (select a.espace_id, a.facture_id, a.rangee, a.ligne_id,
               count(*) as rangees,
               count(*) filter (where a.ou = 'a_choisir') as a_choisir,
               count(a.part_montant_ht) as montants,
               sum(a.part_montant_ht) as total_ht,
               sum(a.part_montant_ht) filter (where a.ou is distinct from 'a_choisir') as fait_ht,
               a.rangee in ('ligne', 'toute_la_facture') as morceau,
               bool_or(coalesce(a.categorie, '') <> '' or a.categorie_utile is false) as faite
          from public.v_affectation_lignes a
         group by a.espace_id, a.facture_id, a.rangee, a.ligne_id) m
 group by m.espace_id, m.facture_id;
comment on view public.v_factures_avancement is 'L''avancement de chaque facture (135), une rangée par facture : les comptes et les sommes HT de v_affectation_lignes dont la liste des factures tire « Chantiers » et « Catégories » (montant total, montant affecté, montant catégorisé, reste à faire). Le pourcentage est calculé par l''écran, avec la règle de la fiche. Lecture seule.';
comment on column public.v_factures_avancement.chantiers_reste is 'Nombre de rangées dont la destination est encore « à choisir ».';
comment on column public.v_factures_avancement.chantiers_total_ht is 'Somme des montants HT des parts (vide si aucun montant n''est lu).';
comment on column public.v_factures_avancement.chantiers_fait_ht is 'Somme des montants HT des parts dont la destination est choisie.';
comment on column public.v_factures_avancement.lignes is 'Nombre de lignes en cours de la facture (0 : pas de catégorie à choisir).';
comment on column public.v_factures_avancement.categories_reste is 'Nombre de lignes (ou la facture sans ligne) sans catégorie alors qu''il en faut une.';
comment on column public.v_factures_avancement.categories_total_ht is 'Somme des montants HT des lignes (ou de la facture sans ligne) ; le reste non réparti n''en fait pas partie.';
comment on column public.v_factures_avancement.categories_fait_ht is 'Somme des montants HT des lignes qui ont une catégorie ou n''en ont pas besoin.';

-- ------------------------------------------------------------------ 2. Les droits (007 les redonne à chaque rejeu : ces « revoke » les reprennent)
revoke all on public.v_factures_avancement from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_factures_avancement to porte;
