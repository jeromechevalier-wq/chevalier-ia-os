-- 051 : le PRIX DE RÉFÉRENCE d'un article, l'alarme sur une ligne de facture qui le dépasse, et la CONTESTATION (négociation des hausses, partie 2).
-- Installée dans l'espace pilote le 02/12/2026. À installer APRÈS 050 (elle lit decisions_hausses de 043, v_hausses_etat de 044, resultats_decisions et v_negociations de 048 ;
-- refus sinon), et APRÈS la mise en ligne des écrans de la partie 2 (jamais avant : un article reviendrait « à traiter » sans la phrase qui dit pourquoi).
--
-- LA RÈGLE UNIQUE (décision de Jérôme du 02/12/2026) : un prix NÉGOCIÉ ou ACCEPTÉ devient le prix de référence de l'article. Dès qu'une ligne de facture
-- dépasse ce prix (au centime), il y a une alarme, à n'importe quelle date. La date de fin d'un prix obtenu est une simple INFORMATION : elle ne déclenche
-- plus rien (elle remplace Q23 « après cette date, plus d'alerte » et Q44 « économies plus comptées après la date de fin »). La même condition se voit à deux
-- endroits : sur la facture (v_lignes_prix_reference, dès qu'elle arrive) et dans « Hausses de prix » (v_hausses_etat.a_traiter, dès qu'elle est acceptée).
--
-- Ce que fait ce fichier :
--   1. v_hausses_etat (044) refaite par « create or replace », MÊMES colonnes dans le MÊME ordre, texte de 044 mot pour mot, avec DEUX retouches dans la
--      parenthèse de « a_traiter » (toujours sous la condition « en hausse », inchangée) :
--        a. une branche de plus : la décision en cours a un résultat « obtenu » en cours, le dernier achat est daté APRÈS le jour (Paris) où ce résultat a
--           été noté, le rapprochement d'aujourd'hui est celui de la décision, et le dernier prix dépasse le prix obtenu AU CENTIME. Aucune condition de date de fin.
--        b. la branche « le prix a remonté » demande en plus « date_dernier >= date_vue ». Pour une décision prise par decider_hausse, date_vue EST la date
--           du dernier achat : rien ne change. Elle ne joue que pour une décision écrite par accepter_prix_ligne depuis une facture pas encore acceptée
--           (son prix est plus récent que le dernier achat accepté). Conséquence connue : si la facture du prix décidé est rouverte ensuite, l'article ne
--           revient plus « à traiter » par cette branche tant qu'un achat accepté daté du prix décidé (ou après) ne le dépasse pas.
--   2. v_negociations (048) refaite par « create or replace », mêmes colonnes, texte de 048 mot pour mot, avec DEUX expressions changées :
--        a. etat : « negociee » dès que le résultat en cours est « obtenu » et que la décision est en cours (plus de condition sur date_fin) ;
--           « terminee » seulement quand la décision est archivée ;
--        b. fin_le : le jour (Paris) de l'archivage de la décision, plus jamais date_fin. date_fin reste rendue telle quelle (information).
--      Conséquence voulue : les économies d'une négociation dont la date est passée RESTENT comptées (economies_an, v_negociations_totaux).
--   3. v_prix_reference : le prix de référence d'un article, à UN seul endroit (une ligne par article qui en a un).
--      CORRIGÉE le 02/12/2026, avant toute installation (PR des écrans) : colonne date_reference (un prix ACCEPTÉ se compare à la date du prix, pas au
--      jour du clic), et une contestation couvre TOUTES les lignes du même article de la facture (une alarme par article). Prouvé par le test 52, S13 et S14.
--      CORRIGÉE de nouveau le 02/12/2026, avant toute installation (PR des corrections, décisions de Jérôme) : voir le point 4 (C1, C2) et accepter_prix_ligne.
--   4. v_lignes_prix_reference : les lignes de facture qui dépassent le prix de référence de leur article (factures « à valider » et acceptées).
--      La DATE (corrections du 02/12/2026) :
--        C1. prix ACCEPTÉ : une facture « à valider » (pas encore acceptée) se compare au prix de référence DU MOMENT, quelle que soit sa date ;
--            prix NÉGOCIÉ : seules les factures datées APRÈS le jour de la négociation sonnent, « à valider » ou acceptées (à partir du lendemain) ;
--        C2. une facture ACCEPTÉE se compare à la date du prix : datée APRÈS → alarme ; datée du jour même d'un prix ACCEPTÉ → alarme seulement si c'est sûr
--            (le prix accepté est EXACTEMENT le prix le plus bas des achats acceptés de ce jour-là) ; datée du jour même d'un prix NÉGOCIÉ, ou avant → rien.
--   5. liste_resultats_contestation() : avoir_obtenu, refuse (liste fermée, règle 25).
--   6. tables contestations et resultats_contestations (sources, noms génériques), gardes (modèle 048) : rien ne se modifie, un nouveau résultat archive l'ancien.
--   7. contester_prix_ligne, noter_resultat_contestation, accepter_prix_ligne : les trois seules écritures (une personne, jamais n8n).
--   8. v_contestations, v_contestations_a_traiter (compteur : elle ne lit QUE les tables), v_resultats_contestations (tout l'historique, pour la sauvegarde).
--   9. registre, listes fermées, journal, par où, identifiant figé, droits, mode d'emploi ; puis la copie dans chaque espace (preparer_espaces, 050).
-- AUCUNE fonction existante n'est refaite (ni decider_hausse, ni noter_resultat_decision, qui garde son refus d'une date de fin déjà passée : contrôle de
-- saisie). v_hausses_a_traiter, v_hausses_cartes, v_negociations_a_traiter et v_negociations_totaux ne sont pas refaites. Aucune ligne existante n'est réécrite.
--
-- Ce qui n'est pas tout simple (règle « calculs simples » du 01/12/2026, à dire à Jérôme) :
--   - deux vues installées sont RECOPIÉES en entier pour changer une ou deux expressions (PostgreSQL ne sait pas modifier une ligne d'une vue). Garde-fou :
--     après scripts/051-revenir.sql, leur définition est égale à celle d'un rejeu de 043, 044 et 048 (test 52, S8) ;
--   - v_lignes_prix_reference retrouve l'article d'une ligne AVANT l'acceptation (la base ne relie une ligne à son article qu'à l'acceptation) : même règle
--     que article_pour_ligne (005), SANS rien créer : le fournisseur par le SIREN lu, puis l'article par référence normalisée, sinon par désignation et
--     unité normalisées. Introuvable (SIREN non lu, article jamais acheté) : pas d'alarme avant l'acceptation.
-- Les calculs eux-mêmes : une division (montant ÷ quantité), une multiplication par le coefficient de la décision, un écart, un pourcentage.
-- Exemple : prix négocié 95,00 € ; facture de 10 unités à 100,00 € → écart +5,00 € par unité, +50,00 € sur la facture, +5,26 %.
--
-- TROU CONNU, écrit en clair : « Hausses de prix » ne reprend que les articles « en hausse » sur la période de l'espace. Si le dernier prix dépasse le prix
-- négocié sans que l'article soit « en hausse » (négocié 99 €, remonté à 100 €, premier prix de la période 100 €), il n'y revient PAS ; la facture, elle,
-- porte toujours l'alarme. Ligne dans .github/A-FAIRE.md.
--
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction (psql -1, lock_timeout=5s), APRÈS 050. Rejouable.
-- Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application, lignes_facture_lues, factures_identite,
-- articles_fournisseur et resultats_decisions en ShareRowExclusive (les clés étrangères ; les lectures passent). Si n8n écrit à cet instant, 051 attend 5 s
-- puis s'annule sans rien appliquer : on relance.
-- Prouvé par le test 52_prix_reference.sql (et tester-porte.mjs, S-P1 à S-P5).
-- Retour arrière : scripts/051-revenir.sql (remet les deux vues, retire les 5 vues et les 3 fonctions nouvelles ; garde les deux tables et leurs lignes).
-- ORDRE : 051-revenir, puis 049-revenir, 048-revenir (qui refuse tant que 051 est là), 047-revenir, 046-revenir, 044-revenir, 043-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.decisions_hausses') is null or to_regclass('public.v_hausses_etat') is null or to_regprocedure('public.periode_mois()') is null then
    raise exception '051 demande les migrations 043 et 044 (decisions_hausses, v_hausses_etat sur la période de l''espace)';
  end if;
  if to_regclass('public.resultats_decisions') is null or to_regclass('public.v_negociations') is null then
    raise exception '051 demande la migration 048 (resultats_decisions, v_negociations)';
  end if;
  if to_regclass('public.v_factures_test') is null or pg_get_viewdef('public.v_td_factures'::regclass) !~ 'v_factures_test' then
    raise exception '051 demande la migration 036 (v_td_factures sans les factures de test)';
  end if;
  if to_regprocedure('public.preparer_espaces()') is null then
    raise exception '051 demande la migration 050 (preparer_espaces)';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue les migrations sans transaction.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
  if to_regclass('public.contestations') is null then
    lock table public.lignes_facture_lues, public.factures_identite, public.articles_fournisseur, public.resultats_decisions in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. L'état des hausses (044) : même texte, deux retouches dans « a_traiter »
-- « À traiter » : en hausse, et pas de décision en cours, OU le prix a remonté depuis la décision (dernier achat daté du prix décidé ou après), OU le
-- rapprochement (référence, coefficient) a changé, OU la fenêtre a glissé, OU (051) le dernier prix dépasse le prix NÉGOCIÉ : résultat « obtenu » en cours,
-- dernier achat daté APRÈS le jour (Paris) du résultat, même rapprochement que la décision (prix_obtenu est dans l'unité de la DÉCISION, prix_dernier dans
-- celle du rapprochement d'AUJOURD'HUI : s'ils diffèrent on ne compare pas, et la branche « rapprochement changé » fait déjà revenir l'article), au centime.
create or replace view public.v_hausses_etat with (security_invoker = true) as
with l as materialized (
  select distinct on (x.ligne_id) x.ligne_id, x.article_fournisseur_id, x.date_prix, x.quantite,
         case when x.prix_unite_reference > 0 then x.prix_unite_reference else x.prix_net end as prix,
         x.article_reference_id, x.coefficient
    from public.v_td_prix_lignes x
   where x.article_fournisseur_id is not null
     and x.date_prix >= (((now() at time zone 'Europe/Paris')::date - make_interval(months => (select public.periode_mois())))::date)
   order by x.ligne_id
), jours as (
  select l.article_fournisseur_id, l.date_prix, sum(l.prix * l.quantite) / nullif(sum(l.quantite), 0) as prix_jour
    from l where l.prix is not null and l.quantite > 0
   group by l.article_fournisseur_id, l.date_prix
), bornes as (
  select j.article_fournisseur_id, min(j.date_prix) as date_premier, max(j.date_prix) as date_dernier, count(*)::integer as nb_dates
    from jours j group by j.article_fournisseur_id
), rapprochement as (
  -- Le rapprochement EN COURS (v_td_prix_lignes le joint à chaque ligne) : celui de la ligne la plus récente.
  select l.article_fournisseur_id,
         (array_agg(l.article_reference_id order by l.date_prix desc, l.ligne_id))[1] as article_reference_id,
         (array_agg(l.coefficient order by l.date_prix desc, l.ligne_id))[1] as coefficient
    from l group by l.article_fournisseur_id
), chiffres as (
  select b.article_fournisseur_id, b.nb_dates, b.date_premier, b.date_dernier,
         j1.prix_jour as prix_premier, j2.prix_jour as prix_dernier,
         case when b.nb_dates >= 2 then round(100 * (j2.prix_jour - j1.prix_jour) / nullif(j1.prix_jour, 0), 2) end as variation_pct,
         r.article_reference_id, r.coefficient
    from bornes b
    join jours j1 on j1.article_fournisseur_id = b.article_fournisseur_id and j1.date_prix = b.date_premier
    join jours j2 on j2.article_fournisseur_id = b.article_fournisseur_id and j2.date_prix = b.date_dernier
    left join rapprochement r on r.article_fournisseur_id = b.article_fournisseur_id
)
select c.article_fournisseur_id, c.nb_dates, c.date_premier, c.date_dernier, c.prix_premier, c.prix_dernier, c.variation_pct,
       c.article_reference_id, c.coefficient,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false) as en_hausse,
       d.id as decision_id, d.decision, d.prix_decision, d.date_vue as date_prix_decision, d.article_reference_id as reference_decision, d.coefficient_decision,
       d.decide_par, d.decide_le, d.par_ou as decide_par_ou,
       coalesce(c.nb_dates >= 2 and c.variation_pct >= 0.05, false)
         and (d.id is null
              or (round(c.prix_dernier, 6) > round(d.prix_decision, 6) and c.date_dernier >= d.date_vue)
              or c.article_reference_id is distinct from d.article_reference_id
              or c.coefficient is distinct from d.coefficient_decision
              or c.date_premier > d.date_vue
              or (r.id is not null and c.date_dernier > (r.saisi_le at time zone 'Europe/Paris')::date
                  and c.article_reference_id is not distinct from d.article_reference_id
                  and c.coefficient is not distinct from d.coefficient_decision
                  and round(c.prix_dernier, 2) > round(r.prix_obtenu, 2))) as a_traiter
  from chiffres c
  left join public.decisions_hausses d on d.article_fournisseur_id = c.article_fournisseur_id and d.archive_le is null
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu';

-- ------------------------------------------------------------------ 2. Les négociations (048) : même texte, etat et fin_le ne lisent plus la date de fin
--   a_negocier : décision en cours, aucun résultat en cours ;
--   negociee   : « obtenu » en cours, décision en cours (la date de fin, passée ou non, n'y change rien : c'est une information) ;
--   terminee   : décision archivée (remplacée), avec un résultat « obtenu » ou sans résultat (terminee_sans_resultat) ; fin_le = le jour de l'archivage ;
--   refusee    : « refuse » en cours (même si la décision est archivée ensuite).
create or replace view public.v_negociations with (security_invoker = true) as
with jour as (
  select (now() at time zone 'Europe/Paris')::date as j
), d as materialized (
  select d.id as decision_id, d.article_fournisseur_id, d.prix_decision, d.date_vue, d.article_reference_id, d.coefficient_decision, d.decide_par, d.decide_le,
         d.archive_le as decision_archivee_le
    from public.decisions_hausses d
   where d.decision = 'a_negocier'
), r as materialized (
  select r.id, r.decision_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.prix_avant, r.date_avant, r.prix_moyen_avant, r.mois_couverts_avant,
         r.saisi_par, r.saisi_le
    from public.resultats_decisions r
   where r.archive_le is null
), cartes as materialized (
  select c.article_fournisseur_id, c.quantite_periode, c.montant_periode, c.surcout_an from public.v_hausses_cartes c
), calcul as materialized (
  select s.article_fournisseur_id, s.mois_couverts, s.surcout_an_moyen, s.ecart_unitaire_moyen from public.v_hausses_calcul_surcout s
), mois as (
  -- Les mois couverts de l'espace : UN nombre (le même sur toutes les lignes de 047) ; vide si aucun article n'a de surcoût.
  select max(k.mois_couverts) as mois_couverts from calcul k
), lignes as (
  select d.*, r.id as resultat_id, r.resultat, r.prix_obtenu, r.date_fin, r.note, r.saisi_par, r.saisi_le,
         af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
         case when d.article_reference_id is not null and d.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
              else af.unite end as unite_prix,
         case when r.resultat = 'refuse' then 'refusee'
              when r.resultat = 'obtenu' and d.decision_archivee_le is null then 'negociee'
              when r.resultat = 'obtenu' then 'terminee'
              when d.decision_archivee_le is not null then 'terminee'
              else 'a_negocier' end as etat,
         (r.id is null and d.decision_archivee_le is not null) as terminee_sans_resultat,
         jr.j,
         coalesce(r.prix_avant, d.prix_decision) as prix_avant,
         coalesce(r.date_avant, d.date_vue) as date_avant,
         case when r.id is not null then r.prix_moyen_avant else nullif(round(c.montant_periode / nullif(c.quantite_periode, 0), 4), 0) end as prix_moyen_avant,
         case when r.id is not null then r.mois_couverts_avant else m.mois_couverts end as mois_couverts_avant,
         c.quantite_periode, m.mois_couverts, c.surcout_an as surcout_cartes,
         case when k.ecart_unitaire_moyen is not null then k.surcout_an_moyen end as surcout_moyen_calcul
    from d
    cross join jour jr
    cross join mois m
    left join r on r.decision_id = d.decision_id
    join public.articles_fournisseur af on af.id = d.article_fournisseur_id
    left join public.fournisseurs fo on fo.id = af.fournisseur_id
    left join public.articles_reference ar on ar.id = d.article_reference_id
    left join cartes c on c.article_fournisseur_id = d.article_fournisseur_id
    left join calcul k on k.article_fournisseur_id = d.article_fournisseur_id
), chiffres as (
  select l.*,
         case when l.etat = 'terminee' then (l.decision_archivee_le at time zone 'Europe/Paris')::date end as fin_le,
         coalesce((l.saisi_le at time zone 'Europe/Paris')::date, (l.decide_le at time zone 'Europe/Paris')::date) as depuis,
         round(nullif(l.quantite_periode, 0) * 12 / l.mois_couverts, 3) as quantite_an,
         -- Une « refusée » dont la décision a été remplacée (archivée) ne garde plus de surcoût : la hausse n'est plus celle qu'on a refusée (décision prise seul).
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_cartes end as surcout_an,
         case when l.etat = 'a_negocier' or (l.etat = 'refusee' and l.decision_archivee_le is null) then l.surcout_moyen_calcul end as surcout_an_moyen,
         case when l.etat = 'negociee' then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' then
           case when l.prix_moyen_avant is not null then
             round(greatest(round(l.prix_moyen_avant, 4) - round(l.prix_obtenu, 4), 0) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end end as economies_an_moyen
    from lignes l
)
select x.decision_id, x.article_fournisseur_id, x.fournisseur_id, x.fournisseur, x.designation, x.reference_fournisseur, x.unite_prix,
       x.decide_par, x.decide_le, x.decision_archivee_le, x.resultat_id, x.resultat, x.prix_obtenu, x.date_fin, x.note, x.saisi_par, x.saisi_le,
       x.etat, x.terminee_sans_resultat, x.fin_le, x.depuis, (x.j - x.depuis)::integer as jours_depuis,
       (x.etat = 'a_negocier' and x.j - x.depuis > 14) as en_retard,
       x.prix_avant, x.date_avant, x.prix_moyen_avant, x.mois_couverts_avant,
       x.quantite_periode, x.mois_couverts, x.quantite_an,
       x.surcout_an, x.surcout_an_moyen, x.economies_an, x.economies_an_moyen,
       case when x.etat = 'negociee' then x.economies_an when x.etat in ('a_negocier', 'refusee') then x.surcout_an end as en_jeu_an,
       case when x.etat = 'negociee' then x.economies_an_moyen when x.etat in ('a_negocier', 'refusee') then x.surcout_an_moyen end as en_jeu_an_moyen,
       case when x.etat = 'negociee' then 'economies' when x.etat in ('a_negocier', 'refusee') then 'surcout' end as genre_en_jeu,
       x.article_reference_id as reference_decision_id
  from chiffres x;

-- ------------------------------------------------------------------ 3. Le prix de référence d'un article (UN seul endroit)
-- Une ligne par article qui a une décision EN COURS donnant une référence :
--   décision « acceptee »                                  → genre accepte, prix_reference = prix de la décision, fixé le jour (Paris) de la décision, par decide_par ;
--   décision « a_negocier » avec un résultat « obtenu » en cours → genre negocie, prix_reference = prix obtenu, fixé le jour (Paris) du résultat, par saisi_par,
--                                                            date_fin = l'information notée avec le résultat.
-- Pas de ligne pour « À négocier » sans résultat, « Refusé », ni une ancienne décision « changer de fournisseur » : pour elles, la règle de 043 joue seule.
-- Le prix est dans l'unité du prix de la DÉCISION (unité de référence quand elle a article_reference_id et coefficient_decision).
-- fixe_le = le jour du GESTE (affiché : « accepté le… », « négocié le… »). date_reference = la date DU PRIX, celle que l'alarme compare à la date d'une
-- facture : prix négocié → le jour du résultat (le même que fixe_le) ; prix accepté → date_vue, la date de l'achat dont le prix a été accepté, et NON le
-- jour du clic (correction du 02/12/2026 : prix négocié 95 €, facture du 04/12 à 100 €, autre facture du 05/12 à 103 €, « accepter » cliqué le 07/12 sur
-- la première : la seconde, plus chère que 100 € et datée après le 04/12, garde son alarme).
-- Elle ne lit que decisions_hausses et resultats_decisions.
create or replace view public.v_prix_reference with (security_invoker = true) as
select d.article_fournisseur_id, d.id as decision_id, r.id as resultat_id,
       case when d.decision = 'acceptee' then 'accepte' else 'negocie' end as genre,
       case when d.decision = 'acceptee' then d.prix_decision else r.prix_obtenu end as prix_reference,
       case when d.decision = 'acceptee' then (d.decide_le at time zone 'Europe/Paris')::date else (r.saisi_le at time zone 'Europe/Paris')::date end as fixe_le,
       case when d.decision = 'acceptee' then d.decide_par else r.saisi_par end as fixe_par,
       r.date_fin, d.article_reference_id, d.coefficient_decision,
       case when d.decision = 'acceptee' then d.date_vue else (r.saisi_le at time zone 'Europe/Paris')::date end as date_reference
  from public.decisions_hausses d
  left join public.resultats_decisions r on r.decision_id = d.id and r.archive_le is null and r.resultat = 'obtenu' and d.decision = 'a_negocier'
 where d.archive_le is null
   and (d.decision = 'acceptee' or r.id is not null);

-- ------------------------------------------------------------------ 4. Les lignes de facture au-dessus du prix de référence
-- Une ligne par ligne de facture qui DÉPASSE le prix de référence de son article. Conditions, toutes ici :
--   - elle part de v_td_factures (comme v_td_prix_lignes) : une facture (pas un avoir), « à valider » ou acceptée (pas refusée), pas datée dans le futur ;
--     les factures de TEST n'y sont pas (v_td_factures les écarte, 036) ; lignes en cours, quantité et montant plus grands que 0 ;
--   - l'article de la ligne : le lien en cours (lignes_facture_articles) s'il existe, quel que soit le statut ; sinon retrouvé « à blanc », sans rien créer,
--     avec la règle de article_pour_ligne (005) : le fournisseur par le SIREN lu, l'article par référence normalisée, sinon par désignation et unité
--     normalisées (article sans référence). Introuvable : pas de ligne ici ;
--   - l'article a un prix de référence (v_prix_reference) ;
--   - le rapprochement d'aujourd'hui de l'article (validé, sinon le pont automatique, comme v_td_prix_lignes) est celui de la décision (même référence,
--     même coefficient) ; sinon pas de ligne (les unités ne se comparent pas) ;
--   - la DATE (corrections du 02/12/2026, décisions de Jérôme). AUCUNE condition sur date_fin. Trois cas :
--       a. prix ACCEPTÉ, facture « à valider » (C1) : pas de condition de date. Elle se compare au prix de référence DU MOMENT, quelle que soit sa date
--          (prix négocié 95 € ; factures « à valider » du J-7 à 103 € et du J-6 à 100 € ; « accepter le nouveau prix » sur celle du J-6 : 100 € est le
--          prix ACCEPTÉ, celle du J-7 GARDE son alarme, 103 > 100). Un prix NÉGOCIÉ n'a PAS cette branche (décision du 02/12/2026, relecture) : une
--          facture « à valider » datée du jour de la négociation ou d'avant ne sonne pas et ne se conteste pas (elle date d'avant le prix convenu) ;
--       b. facture datée APRÈS la date du prix de référence (date_reference de v_prix_reference : le jour du résultat pour un prix négocié, la date
--          de l'achat accepté pour un prix accepté, jamais le jour du clic), « à valider » ou acceptée : alarme. Sans cette condition, les vieilles
--          factures d'avant la négociation sonneraient ;
--       c. facture acceptée, datée du JOUR MÊME (C2) : prix NÉGOCIÉ → rien (l'alarme joue à partir du lendemain) ; prix ACCEPTÉ → alarme seulement si
--          c'est SÛR : le prix accepté est EXACTEMENT (6 décimales, la précision de v_hausses_etat, PAS au centime) le prix LE PLUS BAS des achats
--          acceptés de cet article ce jour-là (v_td_prix_lignes, les lignes dont decider_hausse fait la moyenne). Pourquoi : decider_hausse (043) écrit
--          la MOYENNE du jour ; si la ligne plus chère était dans cette moyenne, la moyenne est au-dessus du prix le plus bas du jour, et on ne sonne
--          pas (ce serait une fausse alarme). Pourquoi pas au centime : 199 unités à 100,00 € et 1 unité à 100,50 € → moyenne 100,0025 €, qui
--          s'arrondit à 100,00 € : au centime, la ligne à 100,50 € sonnerait à tort.
--          Exemples : une facture avec 2 lignes à 100 € et 102 €, « accepter le nouveau prix » sur la ligne à 100 € → 100 € est le plus bas du jour, la
--          ligne à 102 € sonne ; les mêmes 2 lignes acceptées par decider_hausse (moyenne 100,67 €) → 100 € est sous la moyenne, rien ne sonne.
--          NON COUVERT, écrit dans .github/A-FAIRE.md : le prix accepté vient d'une facture encore « à valider » et une AUTRE facture, acceptée, du même jour
--          est plus chère (elle ne sonne qu'une fois la première acceptée) ; ou une ligne acceptée du même jour est moins chère que le prix accepté.
--          Dans ces deux cas l'article revient quand même dans « Hausses de prix » (règle de 043 : dernier prix au-dessus du prix accepté) ;
--   - prix facturé, dans l'unité du prix de référence = montant HT ÷ quantité, multiplié par le coefficient de la décision quand elle a une référence et un
--     coefficient (même règle que v_hausses_etat) ; dépassement quand round(prix facturé, 2) > round(prix de référence, 2).
-- quantite_facturee est dans l'unité du prix (quantité ÷ coefficient). ecart_montant = écart × quantité, au centime ; ecart_pct à 2 décimales.
-- L'écran et l'assistant la lisent TOUJOURS avec « facture_id = … » (jamais en entier).
create or replace view public.v_lignes_prix_reference with (security_invoker = true) as
with ponts as materialized (
  select p0.article_source_id, p0.article_reference_id, p0.coefficient
    from public.v_td_prix_ponts p0
   where p0.applique
), ref as materialized (
  select p.article_fournisseur_id, p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id,
         p.coefficient_decision, p.date_reference
    from public.v_prix_reference p
), lignes as (
  select l.id as ligne_id, vf.facture_id, l."position", vf.numero, vf.date_ref as date_facture, vf.statut as statut_facture,
         coalesce(l.article_fournisseur_id, ab.id) as article_fournisseur_id, l.quantite, l.montant_ht
    from public.v_td_factures vf
    cross join lateral (select i.fournisseur_siren from public.factures_identite i where i.id = vf.facture_id offset 0) f
    cross join lateral (select l0.id, l0."position", l0.article_fournisseur_id, l0.reference_fournisseur, l0.designation_normalisee, l0.unite_normalisee,
                               l0.quantite, l0.montant_ht
                          from public.lignes_facture l0
                         where l0.facture_id = vf.facture_id and l0.quantite > 0 and l0.montant_ht > 0 offset 0) l
    left join public.fournisseurs fs on fs.siren = f.fournisseur_siren and l.article_fournisseur_id is null
    left join lateral (select a.id
                         from public.articles_fournisseur a
                        where a.fournisseur_id = fs.id
                          and ((public.normaliser_reference(l.reference_fournisseur) is not null
                                and a.reference_normalisee = public.normaliser_reference(l.reference_fournisseur))
                               or (public.normaliser_reference(l.reference_fournisseur) is null and a.reference_normalisee is null
                                   and a.designation_normalisee = l.designation_normalisee and a.unite_normalisee = l.unite_normalisee))
                        order by a.id
                        limit 1) ab on l.article_fournisseur_id is null
   where vf.type_document = 'facture' and vf.statut in ('a_valider', 'acceptee') and not vf.date_future
), chiffres as (
  select x.ligne_id, x.facture_id, x."position", x.numero, x.date_facture, x.statut_facture, x.article_fournisseur_id,
         p.decision_id, p.resultat_id, p.genre, p.prix_reference, p.fixe_le, p.fixe_par, p.date_fin, p.article_reference_id, p.coefficient_decision,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.montant_ht / x.quantite * p.coefficient_decision else x.montant_ht / x.quantite end as prix_facture,
         case when p.article_reference_id is not null and p.coefficient_decision is not null
              then x.quantite / p.coefficient_decision else x.quantite end as quantite_facturee
    from lignes x
    join ref p on p.article_fournisseur_id = x.article_fournisseur_id
    left join lateral (select r0.article_fournisseur_id, r0.article_reference_id, r0.coefficient
                         from public.rapprochements_articles r0
                        where r0.article_fournisseur_id = x.article_fournisseur_id and r0.valide_le is not null offset 0) rv on true
    left join ponts po on po.article_source_id = x.article_fournisseur_id and rv.article_fournisseur_id is null
   where (x.date_facture > p.date_reference
          or (p.genre = 'accepte' and x.statut_facture = 'a_valider')
          or (p.genre = 'accepte' and x.date_facture = p.date_reference
              and round(p.prix_reference, 6) = (select min(round(case when t.prix_unite_reference > 0 then t.prix_unite_reference else t.prix_net end, 6))
                                                  from public.v_td_prix_lignes t
                                                 where t.article_fournisseur_id = x.article_fournisseur_id and t.date_prix = x.date_facture)))
     and coalesce(rv.article_reference_id, po.article_reference_id) is not distinct from p.article_reference_id
     and coalesce(rv.coefficient, po.coefficient) is not distinct from p.coefficient_decision
)
select c.ligne_id, c.facture_id, c."position", c.numero, c.date_facture, c.statut_facture, c.article_fournisseur_id,
       af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
       case when c.article_reference_id is not null and c.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
            else af.unite end as unite_prix,
       c.decision_id, c.resultat_id, c.genre, c.prix_reference, c.fixe_le, c.fixe_par, c.date_fin,
       c.prix_facture, c.quantite_facturee,
       round(c.prix_facture - c.prix_reference, 4) as ecart_unitaire,
       round((c.prix_facture - c.prix_reference) * c.quantite_facturee, 2) as ecart_montant,
       round(100 * (c.prix_facture - c.prix_reference) / c.prix_reference, 2) as ecart_pct
  from chiffres c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  left join public.articles_reference ar on ar.id = c.article_reference_id
 where round(c.prix_facture, 2) > round(c.prix_reference, 2);

-- ------------------------------------------------------------------ 5. La liste fermée des résultats d'une contestation
create or replace function public.liste_resultats_contestation() returns text[] language sql immutable as $$
  select array['avoir_obtenu', 'refuse']
$$;

-- ------------------------------------------------------------------ 6. Les deux tables
-- 6.1 Une contestation : une personne conteste le prix d'un ARTICLE sur une facture, plus cher que le prix NÉGOCIÉ. Une contestation au plus par facture et
-- par article (et non par ligne : remplacer_lignes_facture, 005, archive les lignes d'une facture « à valider » et les recrée avec de NOUVEAUX identifiants ;
-- ligne_id garde la ligne du jour du geste, pour l'historique). Les chiffres sont COPIÉS au moment du geste, jamais recalculés.
-- Décision de Jérôme du 02/12/2026 : UNE alarme par ARTICLE sur une facture. Si le même article est sur plusieurs lignes au-dessus du prix, la contestation
-- les couvre TOUTES : quantite = la somme des quantités, montant_demande = la somme des écarts, prix_facture = le prix le plus haut de ces lignes.
create table if not exists public.contestations (
  id uuid primary key default gen_random_uuid(),
  ligne_id uuid not null,
  facture_id uuid not null,
  article_fournisseur_id uuid not null,
  resultat_decision_id uuid not null,   -- le prix négocié contre lequel on conteste (resultats_decisions)
  prix_negocie numeric not null check (prix_negocie > 0),
  prix_facture numeric not null check (prix_facture > 0),
  quantite numeric not null check (quantite > 0),
  montant_demande numeric not null check (montant_demande >= 0),
  conteste_par text not null,
  conteste_par_id uuid,
  conteste_le timestamptz not null default now()
);
select public.poser_socle('contestations');
select public.poser_par_ou('contestations');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.contestations'::regclass and conname = 'contestations_ligne_fk') then
    alter table public.contestations add constraint contestations_ligne_fk
      foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.contestations'::regclass and conname = 'contestations_facture_fk') then
    alter table public.contestations add constraint contestations_facture_fk
      foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.contestations'::regclass and conname = 'contestations_article_fk') then
    alter table public.contestations add constraint contestations_article_fk
      foreign key (espace_id, article_fournisseur_id) references public.articles_fournisseur (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.contestations'::regclass and conname = 'contestations_resultat_decision_fk') then
    alter table public.contestations add constraint contestations_resultat_decision_fk
      foreign key (espace_id, resultat_decision_id) references public.resultats_decisions (espace_id, id);
  end if;
end $$;
-- Une contestation au plus par facture et par article (rien ne s'archive ici : l'index compte toutes les lignes).
create unique index if not exists contestations_une_par_facture_article on public.contestations (espace_id, facture_id, article_fournisseur_id);
create index if not exists contestations_article_idx on public.contestations (espace_id, article_fournisseur_id);

-- La garde : à l'insertion, seulement par contester_prix_ligne (et l'heure vient de la base) ; ensuite rien ne se modifie.
create or replace function public.contestations_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.contestation_par_fonction', true), '') <> 'oui' then
      raise exception 'Une contestation se note seulement avec le bouton « Contester » d''une facture'
        using errcode = 'P0001', detail = 'contestation_par_bouton';
    end if;
    new.conteste_le := now();
    return new;
  end if;
  raise exception 'Une contestation ne se modifie pas : son résultat se note à part'
    using errcode = 'P0001', detail = 'contestation_figee';
end $$;
drop trigger if exists ab_contestations_garde on public.contestations;
create trigger ab_contestations_garde before insert or update on public.contestations
  for each row execute function public.contestations_garde();

-- 6.2 Le résultat d'une contestation : un résultat EN COURS au plus par contestation, l'historique gardé (un nouveau archive l'ancien, remplace_id les relie).
create table if not exists public.resultats_contestations (
  id uuid primary key default gen_random_uuid(),
  contestation_id uuid not null,
  resultat text not null,
  montant_obtenu numeric,
  note text,
  saisi_par text not null,
  saisi_par_id uuid,
  saisi_le timestamptz not null default now(),
  remplace_id uuid,
  -- « Avoir ou facture corrigée obtenu » : un montant plus grand que 0 ; « Refusé » : pas de montant.
  constraint resultats_contestations_montant_coherent check ((resultat = 'avoir_obtenu' and montant_obtenu is not null and montant_obtenu > 0)
                                                             or (resultat <> 'avoir_obtenu' and montant_obtenu is null)),
  constraint resultats_contestations_note_pleine check (note is null or char_length(btrim(note)) > 0)
);
select public.poser_socle('resultats_contestations');
select public.poser_par_ou('resultats_contestations');
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.resultats_contestations'::regclass and conname = 'resultats_contestations_contestation_fk') then
    alter table public.resultats_contestations add constraint resultats_contestations_contestation_fk
      foreign key (espace_id, contestation_id) references public.contestations (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.resultats_contestations'::regclass and conname = 'resultats_contestations_remplace_fk') then
    alter table public.resultats_contestations add constraint resultats_contestations_remplace_fk
      foreign key (espace_id, remplace_id) references public.resultats_contestations (espace_id, id);
  end if;
end $$;
create unique index if not exists resultats_contestations_un_en_cours on public.resultats_contestations (espace_id, contestation_id) where archive_le is null;
create index if not exists resultats_contestations_historique on public.resultats_contestations (espace_id, contestation_id, saisi_le desc);

-- La garde (modèle 048) : à l'insertion, seulement par noter_resultat_contestation ; ensuite, seul l'archivage demandé par cette fonction.
create or replace function public.resultats_contestations_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_geres text[] := array['archive_le', 'archive_par', 'modifie_le', 'modifie_par', 'par_ou'];
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('app.resultat_contestation_par_fonction', true), '') <> 'oui' then
      raise exception 'Le résultat d''une contestation se note seulement avec le bouton « Noter le résultat de la contestation »'
        using errcode = 'P0001', detail = 'resultat_par_bouton';
    end if;
    new.saisi_le := now();
    return new;
  end if;
  if old.archive_le is null and new.archive_le is not null
     and coalesce(current_setting('app.archivage_resultat_contestation', true), '') = old.id::text
     and (to_jsonb(new) - v_geres) = (to_jsonb(old) - v_geres) then
    return new;
  end if;
  raise exception 'Le résultat d''une contestation ne se modifie pas : on en note un nouveau (l''ancien reste dans l''historique)'
    using errcode = 'P0001', detail = 'resultat_fige';
end $$;
drop trigger if exists ab_resultats_contestations_garde on public.resultats_contestations;
create trigger ab_resultats_contestations_garde before insert or update on public.resultats_contestations
  for each row execute function public.resultats_contestations_garde();

-- ------------------------------------------------------------------ 7. Les trois écritures
-- 7.1 Contester le prix d'une ligne. Refus (P0001, detail), dans l'ordre : qui_obligatoire ; ligne_introuvable (ligne absente ou remplacée) ; (verrou) ;
-- pas_de_depassement (la ligne n'est pas dans v_lignes_prix_reference) ; pas_negocie (le prix de référence est un prix ACCEPTÉ : on ne conteste qu'un prix
-- négocié) ; prix_change (le prix vu n'est plus le prix facturé, tolérance 0,0001 sur 4 décimales, comme decider_hausse).
-- Double clic, ou lignes relues entre-temps : une contestation existe déjà pour cette facture et cet article → son identifiant, rien d'écrit.
-- La facture n'est JAMAIS touchée (contester ne la bloque pas). Les chiffres écrits sont LUS dans la base, jamais pris dans la demande.
-- Une contestation par ARTICLE : p_ligne_id désigne l'une des lignes de l'article au-dessus du prix (p_prix_vu = SON prix) ; les chiffres écrits couvrent
-- toutes les lignes de cet article sur la facture (somme des quantités, somme des écarts, prix le plus haut).
create or replace function public.contester_prix_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_id uuid; v_quantite numeric; v_montant numeric; v_prix numeric;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Contestation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  -- Deux contestations de la même facture passent l'une après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('contestation:' || public.espace_obligatoire() || ':' || v_facture::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if v_x.genre <> 'negocie' then
    raise exception 'Le prix de référence est un prix accepté : on ne conteste qu''un prix négocié' using errcode = 'P0001', detail = 'pas_negocie';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select c.id into v_id from public.contestations c where c.facture_id = v_facture and c.article_fournisseur_id = v_x.article_fournisseur_id;
  if found then
    return v_id;   -- double clic, ou lignes relues entre-temps : rien d'écrit
  end if;
  -- Toutes les lignes de CET article au-dessus du prix, sur CETTE facture (une seule le plus souvent).
  select sum(x.quantite_facturee), sum(x.ecart_montant), max(x.prix_facture) into v_quantite, v_montant, v_prix
    from public.v_lignes_prix_reference x
   where x.facture_id = v_facture and x.article_fournisseur_id = v_x.article_fournisseur_id;
  perform set_config('app.contestation_par_fonction', 'oui', true);
  insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, montant_demande,
                                    conteste_par, conteste_par_id)
  values (p_ligne_id, v_facture, v_x.article_fournisseur_id, v_x.resultat_id, v_x.prix_reference, v_prix, v_quantite, v_montant,
          btrim(p_qui), p_qui_id)
  returning id into v_id;
  perform set_config('app.contestation_par_fonction', '', true);
  perform public.journaliser_modification('contestations', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('ligne_id', p_ligne_id, 'facture_id', v_facture, 'article_fournisseur_id', v_x.article_fournisseur_id,
                       'resultat_decision_id', v_x.resultat_id, 'prix_negocie', v_x.prix_reference, 'prix_facture', v_prix,
                       'quantite', v_quantite, 'montant_demande', v_montant));
  return v_id;
end $$;

-- 7.2 Noter le résultat d'une contestation. Refus (P0001, detail), dans l'ordre : qui_obligatoire, resultat_inconnu ; (verrou) ; contestation_introuvable ;
-- avoir_obtenu : montant_manquant (vide ou 0) ; refuse : montant_inutile (un montant donné). Un montant plus grand que l'écart est ACCEPTÉ (l'écran prévient).
-- Double clic : un résultat en cours avec EXACTEMENT les mêmes valeurs (résultat, montant au centime, note) → son identifiant, rien d'écrit.
-- Le prix négocié n'est pas touché : il reste la référence, l'alarme revient sur la facture suivante.
-- Journal : comme 048 (le journal du socle garde la ligne entière ; les lignes « creation » et « archiver » disent le geste, avec la longueur de la note).
create or replace function public.noter_resultat_contestation(p_contestation_id uuid, p_resultat text, p_montant_obtenu numeric, p_note text,
                                                              p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.resultats_contestations%rowtype; v_trouve boolean; v_id uuid; v_note text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Résultat d''une contestation : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_resultat is null or not (p_resultat = any (public.liste_resultats_contestation())) then
    raise exception 'Résultat inconnu (Avoir ou facture corrigée obtenu, ou Refusé)' using errcode = 'P0001', detail = 'resultat_inconnu';
  end if;
  -- Deux résultats de la même contestation passent l'un après l'autre.
  perform pg_advisory_xact_lock(hashtextextended('resultat_contestation:' || public.espace_obligatoire() || ':' || coalesce(p_contestation_id::text, ''), 0));
  -- Pas de verrou de ligne : une contestation ne se modifie ni ne se supprime jamais (la porte n'a que le droit de lire et d'ajouter).
  perform 1 from public.contestations c where c.id = p_contestation_id;
  if not found then
    raise exception 'Contestation introuvable' using errcode = 'P0001', detail = 'contestation_introuvable';
  end if;
  if p_resultat = 'avoir_obtenu' then
    if p_montant_obtenu is null or p_montant_obtenu <= 0 then
      raise exception 'Le montant obtenu est obligatoire' using errcode = 'P0001', detail = 'montant_manquant';
    end if;
  elsif p_montant_obtenu is not null then
    raise exception 'Refusé : pas de montant obtenu' using errcode = 'P0001', detail = 'montant_inutile';
  end if;
  v_note := case when char_length(btrim(coalesce(p_note, ''))) = 0 then null else p_note end;
  select r.* into v_r from public.resultats_contestations r where r.contestation_id = p_contestation_id and r.archive_le is null for update;
  v_trouve := found;
  if v_trouve and v_r.resultat = p_resultat and round(v_r.montant_obtenu, 2) is not distinct from round(p_montant_obtenu, 2)
     and v_r.note is not distinct from v_note then
    return v_r.id;   -- double clic : rien d'écrit
  end if;
  if v_trouve then
    perform set_config('app.archivage_resultat_contestation', v_r.id::text, true);
    update public.resultats_contestations set archive_le = now() where id = v_r.id;
    perform set_config('app.archivage_resultat_contestation', '', true);
    perform public.journaliser_modification('resultats_contestations', v_r.id, 'archiver', p_qui, p_qui_id,
      (to_jsonb(v_r) - 'note') || jsonb_build_object('note_longueur', char_length(coalesce(v_r.note, ''))),
      jsonb_build_object('raison', 'nouveau résultat'));
  end if;
  perform set_config('app.resultat_contestation_par_fonction', 'oui', true);
  insert into public.resultats_contestations (contestation_id, resultat, montant_obtenu, note, saisi_par, saisi_par_id, remplace_id)
  values (p_contestation_id, p_resultat, p_montant_obtenu, v_note, btrim(p_qui), p_qui_id, case when v_trouve then v_r.id end)
  returning id into v_id;
  perform set_config('app.resultat_contestation_par_fonction', '', true);
  perform public.journaliser_modification('resultats_contestations', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('contestation_id', p_contestation_id, 'resultat', p_resultat, 'montant_obtenu', p_montant_obtenu,
                       'note_longueur', char_length(coalesce(v_note, '')), 'remplace_id', case when v_trouve then v_r.id end));
  return v_id;
end $$;

-- 7.3 « Accepter le nouveau prix » depuis une facture : le prix facturé devient le prix de référence (prix négocié OU accepté dépassé).
-- Refus (P0001, detail), dans l'ordre : qui_obligatoire ; ligne_introuvable ; pas_de_depassement ; (verrou de l'article, puis relecture) ; prix_change.
-- Elle écrit une NOUVELLE décision « acceptee » dans decisions_hausses (prix = le prix facturé, date_vue = la date de la facture, référence et coefficient =
-- ceux de la décision en cours ; correction du 02/12/2026, suite de C1 : une facture « à valider » peut être datée AVANT le prix ACCEPTÉ
-- qu'elle dépasse (jamais avant un prix négocié) ; dans ce cas date_vue = la date de ce prix accepté, jamais plus tôt, pour que les factures acceptées
-- datées entre les deux, plus chères que le nouveau prix, ne se mettent pas à sonner) et archive la décision en cours, par le MÊME mécanisme que decider_hausse (043) : réglages locaux app.hausse_par_fonction
-- et app.archivage_hausse, même verrou consultatif, deux lignes de journal. Elle rend l'identifiant de la nouvelle décision.
-- La facture n'est pas touchée (elle marche aussi sur une facture « à valider »). Une contestation déjà notée reste telle quelle.
-- À savoir : si la facture est ensuite REFUSÉE, la décision reste (le prix de référence est le prix facturé).
create or replace function public.accepter_prix_ligne(p_ligne_id uuid, p_prix_vu numeric, p_qui text, p_qui_id uuid default null)
returns uuid language plpgsql
set search_path = public, pg_temp as $$
declare v_facture uuid; v_x record; v_d public.decisions_hausses%rowtype; v_id uuid; v_date date;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Prix accepté : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  select l.facture_id into v_facture from public.lignes_facture_lues l where l.id = p_ligne_id and l.archive_le is null;
  if not found then
    raise exception 'Ligne de facture introuvable' using errcode = 'P0001', detail = 'ligne_introuvable';
  end if;
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- Le verrou de decider_hausse (deux décisions du même article passent l'une après l'autre), puis la ligne RELUE sous le verrou.
  perform pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || v_x.article_fournisseur_id::text, 0));
  select x.* into v_x from public.v_lignes_prix_reference x where x.facture_id = v_facture and x.ligne_id = p_ligne_id;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  if p_prix_vu is null or abs(round(v_x.prix_facture, 4) - round(p_prix_vu, 4)) > 0.0001 then
    raise exception 'Le prix a changé depuis l''affichage' using errcode = 'P0001', detail = 'prix_change';
  end if;
  select d.* into v_d from public.decisions_hausses d where d.id = v_x.decision_id and d.archive_le is null for update;
  if not found then
    raise exception 'Cette ligne n''est pas au-dessus du prix de référence' using errcode = 'P0001', detail = 'pas_de_depassement';
  end if;
  -- La date du nouveau prix : celle de la facture, jamais plus tôt que la date du prix de référence qu'il remplace (lue AVANT l'archivage).
  select greatest(v_x.date_facture, p.date_reference) into v_date from public.v_prix_reference p where p.decision_id = v_d.id;
  v_date := coalesce(v_date, v_x.date_facture);
  perform set_config('app.archivage_hausse', v_d.id::text, true);
  update public.decisions_hausses set archive_le = now() where id = v_d.id;
  perform set_config('app.archivage_hausse', '', true);
  perform public.journaliser_modification('decisions_hausses', v_d.id, 'archiver', p_qui, p_qui_id, to_jsonb(v_d),
    jsonb_build_object('raison', 'nouveau prix accepté depuis une facture'));
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision,
                                        decide_par, decide_par_id, remplace_id)
  values (v_d.article_fournisseur_id, 'acceptee', v_x.prix_facture, v_date, v_d.article_reference_id, v_d.coefficient_decision,
          btrim(p_qui), p_qui_id, v_d.id)
  returning id into v_id;
  perform set_config('app.hausse_par_fonction', '', true);
  perform public.journaliser_modification('decisions_hausses', v_id, 'creation', p_qui, p_qui_id, null,
    jsonb_build_object('article_fournisseur_id', v_d.article_fournisseur_id, 'decision', 'acceptee', 'prix_decision', v_x.prix_facture,
                       'date_prix_decision', v_date, 'date_facture', v_x.date_facture, 'facture_id', v_facture, 'ligne_id', p_ligne_id, 'prix_reference_avant', v_x.prix_reference,
                       'remplace_id', v_d.id));
  return v_id;
end $$;

-- ------------------------------------------------------------------ 8. Les vues de lecture des contestations
-- 8.1 Une ligne par contestation (retrouvée par facture et article). États, trois seulement : avoir_obtenu / refusee (résultat en cours) ; sinon contestee
-- (elle le reste tant qu'aucun résultat n'est noté, même si le prix de référence a été remplacé depuis). Les chiffres sont ceux COPIÉS au geste.
create or replace view public.v_contestations with (security_invoker = true) as
select c.id as contestation_id, c.ligne_id, c.facture_id, f.numero,
       coalesce(f.date_facture, (f.created_at at time zone 'Europe/Paris')::date) as date_facture,
       c.article_fournisseur_id, af.fournisseur_id, coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur,
       af.designation, af.reference as reference_fournisseur,
       case when d.article_reference_id is not null and d.coefficient_decision is not null then coalesce(nullif(btrim(ar.unite_reference), ''), af.unite)
            else af.unite end as unite_prix,
       c.prix_negocie, (rd.saisi_le at time zone 'Europe/Paris')::date as negocie_le, c.prix_facture, c.quantite,
       round(c.prix_facture - c.prix_negocie, 4) as ecart_unitaire,
       round(100 * (c.prix_facture - c.prix_negocie) / c.prix_negocie, 2) as ecart_pct,
       c.montant_demande, c.conteste_par, c.conteste_le,
       (c.conteste_le at time zone 'Europe/Paris')::date as depuis,
       ((now() at time zone 'Europe/Paris')::date - (c.conteste_le at time zone 'Europe/Paris')::date)::integer as jours_depuis,
       r.id as resultat_id, r.resultat, r.montant_obtenu, r.note, r.saisi_par, r.saisi_le,
       case when r.resultat = 'avoir_obtenu' then 'avoir_obtenu' when r.resultat = 'refuse' then 'refusee' else 'contestee' end as etat
  from public.contestations c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id
  join public.resultats_decisions rd on rd.id = c.resultat_decision_id
  join public.decisions_hausses d on d.id = rd.decision_id
  left join public.articles_reference ar on ar.id = d.article_reference_id
  left join public.factures f on f.id = c.facture_id
  left join public.resultats_contestations r on r.contestation_id = c.id and r.archive_le is null;

-- 8.2 Le compteur du menu : les contestations sans résultat. Elle ne lit QUE les tables (relue à chaque page), comme v_negociations_a_traiter.
create or replace view public.v_contestations_a_traiter with (security_invoker = true) as
select c.id as contestation_id, c.facture_id, c.article_fournisseur_id, af.fournisseur_id
  from public.contestations c
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
 where not exists (select 1 from public.resultats_contestations r where r.contestation_id = c.id and r.archive_le is null);

-- 8.3 L'historique complet des résultats (archives comprises), pour la sauvegarde du module.
create or replace view public.v_resultats_contestations with (security_invoker = true) as
select r.id, r.contestation_id, c.facture_id, c.article_fournisseur_id, af.fournisseur_id,
       coalesce(nullif(btrim(fo.nom), ''), 'Fournisseur sans nom') as fournisseur, af.designation, af.reference as reference_fournisseur,
       r.resultat, r.montant_obtenu, r.note, c.montant_demande, r.saisi_par, r.saisi_le, r.par_ou, r.remplace_id, r.archive_le, r.archive_par
  from public.resultats_contestations r
  join public.contestations c on c.id = r.contestation_id
  join public.articles_fournisseur af on af.id = c.article_fournisseur_id
  left join public.fournisseurs fo on fo.id = af.fournisseur_id;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 9. Registre et listes (comme 048)
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('contestations', 'source', null, null, false,
   'Le prix d''une ligne de facture contesté par une personne, parce qu''il dépasse le prix négocié de l''article (les prix et l''écart sont copiés au moment du geste). Une contestation ne se modifie pas : son résultat se note à part.',
   'Une contestation au plus par facture et par article (index unique) : elle ne se modifie pas.'),
  ('resultats_contestations', 'source', null, null, false,
   'Le résultat noté par une personne après une contestation (un avoir ou une facture corrigée obtenu, avec son montant et une note facultative, ou refusé). Un résultat ne se modifie pas : un nouveau archive l''ancien.',
   'Un résultat ne se modifie pas : un nouveau archive l''ancien (un seul en cours par contestation, index unique).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('contestations');
select public.poser_listes_socle('resultats_contestations');
-- La personne qui conteste, et celle qui note le résultat : un e-mail, jamais un robot seul (règle 14).
select public.poser_contrainte_liste('contestations', 'contestations_conteste_par_liste', 'public.est_personne_valide(conteste_par)');
select public.poser_contrainte_liste('resultats_contestations', 'resultats_contestations_resultat_liste', 'resultat = any (public.liste_resultats_contestation())');
select public.poser_contrainte_liste('resultats_contestations', 'resultats_contestations_saisi_par_liste', 'public.est_personne_valide(saisi_par)');
select public.poser_liste_tables_journal();
select public.poser_id_fige('contestations');
select public.poser_id_fige('resultats_contestations');

-- ------------------------------------------------------------------ 10. Droits (redits ici, APRÈS 007), AVANT le mode d'emploi
-- contestations : la porte lit et ajoute SEULEMENT (rien ne s'y archive). resultats_contestations : la porte lit, ajoute, et peut seulement archiver
-- (archive_le ; la garde n'accepte que l'archivage demandé par noter_resultat_contestation). robot_reflets (n8n) et indicateurs : lisent seulement.
revoke all on public.contestations, public.resultats_contestations from public, porte, robot_reflets, indicateurs;
grant select, insert on public.contestations to porte;
grant select, insert on public.resultats_contestations to porte;
grant update (archive_le) on public.resultats_contestations to porte;
grant select on public.contestations, public.resultats_contestations to robot_reflets, indicateurs;

revoke all on public.v_prix_reference, public.v_lignes_prix_reference, public.v_contestations, public.v_contestations_a_traiter, public.v_resultats_contestations
  from public, porte, robot_reflets, indicateurs;
grant select on public.v_prix_reference, public.v_lignes_prix_reference, public.v_contestations, public.v_contestations_a_traiter, public.v_resultats_contestations
  to porte, robot_reflets, indicateurs;
-- Les deux vues refaites gardent leurs droits (« create or replace » ne les change pas) ; redits pour un rejeu après un retour arrière.
revoke all on public.v_hausses_etat, public.v_negociations from public, porte, robot_reflets, indicateurs;
grant select on public.v_hausses_etat, public.v_negociations to porte, robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['liste_resultats_contestation()', 'contestations_garde()', 'resultats_contestations_garde()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
  -- Les trois gestes : ceux d'une personne, par la porte SEULEMENT (modèle 043 et 048).
  foreach f in array array['contester_prix_ligne(uuid, numeric, text, uuid)', 'noter_resultat_contestation(uuid, text, numeric, text, text, uuid)',
                           'accepter_prix_ligne(uuid, numeric, text, uuid)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 11. Le mode d'emploi
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Une contestation se note avec le bouton « Contester » d''une facture dont une ligne dépasse le prix négocié.'
 where objet = 'contestations';
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'Le résultat d''une contestation se note avec le bouton « Noter le résultat de la contestation » (Factures ou Négociations).'
 where objet = 'resultats_contestations';

create or replace function pg_temp.cas_051(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;
-- Chaque champ : « non » (rien ne se modifie ; l'archivage d'un résultat se fait seulement en notant un nouveau résultat).
select pg_temp.cas_051('contestations', c, case when c in ('prix_negocie', 'prix_facture', 'montant_demande') then 'comptable' else 'saisi' end, 'non',
         'Une contestation ne se modifie pas : son résultat se note avec le bouton « Noter le résultat de la contestation ».')
  from unnest(array['ligne_id', 'facture_id', 'article_fournisseur_id', 'resultat_decision_id', 'prix_negocie', 'prix_facture', 'quantite', 'montant_demande',
                    'archive_le']) c;
select pg_temp.cas_051('resultats_contestations', c, case when c in ('montant_obtenu') then 'comptable' else 'saisi' end, 'non',
         'Le résultat d''une contestation ne se modifie pas : on en note un nouveau avec le bouton « Noter le résultat de la contestation » (l''ancien reste dans l''historique).')
  from unnest(array['contestation_id', 'resultat', 'montant_obtenu', 'note', 'remplace_id', 'archive_le']) c;

select public.structure_fin();
-- 050 : chaque espace connu reçoit sa copie du registre et du mode d'emploi.
select public.preparer_espaces();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
