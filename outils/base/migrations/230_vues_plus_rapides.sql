-- 230 : suite de 226, MÊMES RÉSULTATS, plus vite (26/12/2026). Trois vues et une fonction refaites (« create or replace ») : aucune table, colonne,
-- index, droit ni donnée. INSTALLÉE le 27/12/2026 dans les deux maisons qui ont Achats ; son SQL ne change plus.
-- S'installe APRÈS 052, 181, 222 et 226 (avec ou sans 221 et 227).
-- 227 réécrit aussi v_bl_facture (version lente, phrase « Aucun BL ») : après une installation, un rejeu ou un retour arrière de 227, REJOUER 230.
--   1. v_negociations (052 mot pour mot, plus deux « where exists ») : sans aucune négociation, le surcoût n'est plus calculé du tout ;
--   2. bons_de_facture (226) : une seule requête au lieu de deux (rien ne peut changer entre la lecture de l'analyse et celle des lignes) ;
--   3. v_bl_facture (222) : les factures et leurs bons sont empilés puis regroupés, au lieu d'une jointure refaite facture par facture ;
--   4. v_comptes_montants (181) : chaque facture va chercher ses montants par son index, au lieu d'être comparée à toutes les autres.
-- Preuve : tests/230_*.sql (anciens et nouveaux textes comparés ligne à ligne). Retour arrière : scripts/230-revenir.sql. Rejouable.
-- Rejouer 052, 181, 222 ou 226 seule remet la version lente : tout rejeu va jusqu'à la DERNIÈRE migration.
-- Application sur la vraie base : compte propriétaire des tables, une transaction (lock_timeout=5s), sauvegarde avant, répétition à blanc.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_negociations') is null or to_regclass('public.v_comptes_montants') is null or to_regclass('public.v_bl_factures_avancement') is null
     or to_regprocedure('public.bons_de_facture(uuid)') is null then
    raise exception '230 demande les migrations 052, 181 et 222';
  end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Les négociations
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
   where exists (select 1 from d)   -- 230 : aucune négociation, rien à calculer
), calcul as materialized (
  select s.article_fournisseur_id, s.mois_couverts, s.surcout_an_moyen, s.ecart_unitaire_moyen from public.v_hausses_calcul_surcout s
   where exists (select 1 from d)   -- 230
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
         case when l.etat = 'negociee' and round(l.prix_avant, 4) > round(l.prix_obtenu, 4) then
           round((round(l.prix_avant, 4) - round(l.prix_obtenu, 4)) * nullif(l.quantite_periode, 0) * 12 / round(l.mois_couverts, 2), 2) end as economies_an,
         case when l.etat = 'negociee' and round(l.prix_avant, 4) > round(l.prix_obtenu, 4) then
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

-- ------------------------------------------------------------------ 2. Les bons d'une facture
create or replace function public.bons_de_facture(p_facture_id uuid)
returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language plpgsql
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  -- 230 : UNE SEULE requête (l'analyse du scan et les lignes de la facture lues au même instant). Sans aucun bon dans l'analyse, les lignes ne sont pas lues.
  return query
  select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang
    from (select s0.extraction
            from (select 1) un
            left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
           cross join lateral (select x.extraction from public.factures_scans x
                                where x.facture_id = p_facture_id
                                order by (d.decision not in ('accepter', 'refuser') or d.decision is null or x.copie_le <= d.decide_le) desc, x.rang desc
                                limit 1) s0
          offset 0) s
   cross join lateral public.bons_de_extraction(s.extraction,
     (select coalesce(jsonb_agg(jsonb_build_object('position', l."position", 'valeur_lue_montant_ht', l.valeur_lue_montant_ht, 'ajoutee_a_la_main', l.ajoutee_a_la_main)
                                order by l."position"), '[]'::jsonb)
        from public.lignes_facture_detail l where l.facture_id = p_facture_id)) b
   where jsonb_typeof(s.extraction -> 'bons') = 'array' and s.extraction -> 'bons' <> '[]'::jsonb;
end $$;

-- ------------------------------------------------------------------ 3. Le compte des bons de livraison
-- La phrase EN VIGUEUR est gardée : « Aucun BL » si 227 est installée (sa vue v_bl_auto est le repère), « Pas de BL » sinon.
do $vue$
declare v_mot text := case when to_regclass('public.v_bl_auto') is null then 'Pas de BL' else 'Aucun BL' end;
begin
  execute format($sql$
create or replace view public.v_bl_facture with (security_invoker = true) as
select g.facture_id, g.cites, g.recus, g.a_valider,
       case when g.cites > 0 then round(100.0 * g.recus / g.cites, 1) end as pct,
       y.raison, case y.raison when 'tous_sans_bl' then 'Tous les bons de cette facture sont « %s ».' else public.bl_raison_texte(y.raison) end as raison_texte, g.deja_ailleurs
  from (
    -- Les factures montrées et leurs bons EMPILÉS puis regroupés (plus de jointure : PostgreSQL recomptait tous les bons pour CHAQUE facture).
    -- Un filtre sur facture_id descend encore dans les deux branches. NE PAS réécrire en « left join ».
    select u.facture_id, (count(*) filter (where u.bon_cite))::integer as cites, (count(*) filter (where u.bon_cite and u.sens = 'lie'))::integer as recus,
           (count(*) filter (where u.sens = 'propose'))::integer as a_valider, (count(*) filter (where u.sens = 'lie' and u.alerte is not null))::integer as deja_ailleurs,
           bool_or(u.a_des_bons) as a_des_bons
      from (
        select f.id as facture_id, true as la_facture, jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb as a_des_bons,
               null::boolean as bon_cite, null::text as sens, null::text as alerte
          from public.factures f
         where f.statut <> 'refusee' and f.archivee_le is null
           and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
        union all
        select v.facture_id, false, null, v.bon_cite, v.sens, v.alerte from public.v_bl_rapprochement v where v.facture_id is not null
      ) u
     group by u.facture_id
    having bool_or(u.la_facture)
  ) g
 cross join lateral (select case when g.cites > 0 then null
                                 when g.a_des_bons then case when exists (select 1 from public.bons_de_facture(g.facture_id)) then 'tous_sans_bl' else 'bons_non_surs' end
                                 else 'aucun_bl_cite' end as raison) y
$sql$, v_mot);
end $vue$;

-- ------------------------------------------------------------------ 4. Les montants par compte
-- Après 221, les vues lisent les chantiers par v_chantiers_en_vigueur (le nom du logiciel de chantier) : la même source qu'en place est gardée.
do $vue$
declare v_chantiers text := case when to_regclass('public.v_chantiers_en_vigueur') is null then 'public.chantiers' else 'public.v_chantiers_en_vigueur' end;
begin
  execute format($sql$
create or replace view public.v_comptes_montants with (security_invoker = true) as
select i.espace_id, i.id as facture_id, f.numero, f.date_facture, date_trunc('month', f.date_facture)::date as mois, f.type_document, f.fournisseur, f.statut,
       x.rangee, x.ligne_id, x."position", x.ou, x.chantier_id, ch.nom as chantier_nom, x.categorie,
       x.compte_id, k.numero as compte_numero, k.libelle as compte_libelle, case when x.compte_id is null then 'a_choisir' when x.confirme then 'valide' else 'propose' end as etat_compte,
       case when f.type_document = 'avoir' then -1 else 1 end * x.part_montant_ht as montant_ht,
       exists (select 1 from public.v_factures_test t where t.facture_id = i.id) as test
  from public.factures_identite i
  -- « lateral … offset 0 » : la facture, puis ses montants et ses comptes, sont lus UNE facture à la fois par leur index (les jointures d'avant comparaient
  -- chaque facture à toutes les autres). NE PAS « simplifier » en « join ».
 cross join lateral (select f0.numero, f0.date_facture, f0.type_document, f0.fournisseur, f0.statut from public.factures f0 where f0.id = i.id offset 0) f
 cross join lateral (
   select a.rangee, a.ligne_id, a."position", a.ou, a.chantier_id, a.categorie, a.part_montant_ht, c.compte_id, c.confirme
     from (select a0.rangee, a0.ligne_id, a0."position", a0.ou, a0.chantier_id, a0.categorie, a0.part_montant_ht from public.v_affectation_lignes a0 where a0.facture_id = i.id offset 0) a
     join public.comptes_de_facture(i.id) c on c.ligne_id is not distinct from a.ligne_id
   offset 0) x
  left join public.comptes_comptables k on k.id = x.compte_id
  left join %s ch on ch.id = x.chantier_id
 where i.archive_le is null and f.statut <> 'refusee'
$sql$, v_chantiers);
end $vue$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
