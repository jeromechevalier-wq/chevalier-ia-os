-- Retour arrière de 230 : remet les textes de 052 (v_negociations), 226 (bons_de_facture), 222 (v_bl_facture) et 181 (v_comptes_montants), mot pour mot.
-- Aucune ligne écrite ni effacée ; droits gardés ; rejouable.
do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('lock_timeout', '5s', true); end $$;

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
declare v jsonb;
begin
  select s0.extraction into v
    from (select 1) un
    left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true
   cross join lateral (select x.extraction from public.factures_scans x
                        where x.facture_id = p_facture_id
                        order by (d.decision not in ('accepter', 'refuser') or d.decision is null or x.copie_le <= d.decide_le) desc, x.rang desc
                        limit 1) s0;
  -- sans aucun bon dans l'analyse, inutile de relire les lignes de la facture : la réponse est vide
  if jsonb_typeof(v -> 'bons') is distinct from 'array' or v -> 'bons' = '[]'::jsonb then return; end if;
  return query
  select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang
    from public.bons_de_extraction(v,
     (select coalesce(jsonb_agg(jsonb_build_object('position', l."position", 'valeur_lue_montant_ht', l.valeur_lue_montant_ht, 'ajoutee_a_la_main', l.ajoutee_a_la_main)
                                order by l."position"), '[]'::jsonb)
        from public.lignes_facture_detail l where l.facture_id = p_facture_id)) b;
end $$;

-- ------------------------------------------------------------------ 3. Le compte des bons de livraison
-- La phrase EN VIGUEUR est gardée : « Aucun BL » si 227 est installée (sa vue v_bl_auto est le repère), « Pas de BL » sinon.
do $vue$
declare v_mot text := case when to_regclass('public.v_bl_auto') is null then 'Pas de BL' else 'Aucun BL' end;
begin
  execute format($sql$
create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, case y.raison when 'tous_sans_bl' then 'Tous les bons de cette facture sont « %s ».' else public.bl_raison_texte(y.raison) end as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb
                                   then case when exists (select 1 from public.bons_de_facture(f.id)) then 'tous_sans_bl' else 'bons_non_surs' end
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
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
       a.rangee, a.ligne_id, a."position", a.ou, a.chantier_id, ch.nom as chantier_nom, a.categorie,
       c.compte_id, k.numero as compte_numero, k.libelle as compte_libelle, case when c.compte_id is null then 'a_choisir' when c.confirme then 'valide' else 'propose' end as etat_compte,
       case when f.type_document = 'avoir' then -1 else 1 end * a.part_montant_ht as montant_ht,
       exists (select 1 from public.v_factures_test t where t.facture_id = i.id) as test
  from public.factures_identite i
  join public.factures f on f.id = i.id
  join public.v_affectation_lignes a on a.facture_id = i.id
  join lateral (select c0.* from public.comptes_de_facture(i.id) c0) c on c.ligne_id is not distinct from a.ligne_id
  left join public.comptes_comptables k on k.id = c.compte_id
  left join %s ch on ch.id = a.chantier_id
 where i.archive_le is null and f.statut <> 'refusee'
$sql$, v_chantiers);
end $vue$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
