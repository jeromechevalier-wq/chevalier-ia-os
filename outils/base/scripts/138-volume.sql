-- 138-volume : mesure du COÛT des déclencheurs de 138 sur une base JETABLE (jamais une vraie base). Données inventées.
-- 1 000 factures arrivées par n8n, puis 20 lignes lues par facture (20 000 lignes, une instruction par facture) : on chronomètre avec puis sans les déclencheurs.
-- Usage (après « node outils/base/tester.js », base de test encore en place, ou sur toute base jetable où 001 à 138 sont installées) :
--   psql -v ON_ERROR_STOP=1 -f outils/base/scripts/138-volume.sql <base jetable>
-- Tout se passe dans une transaction annulée à la fin : rien ne reste.
\timing on
begin;
select set_config('app.espace_id', 'espace-volume', true), set_config('app.utilisateur', 'n8n', true), set_config('app.par_ou', 'n8n', true);
select public.preparer_espaces();
set local role robot_reflets;
create temp table v138 (id uuid) on commit drop;
-- 1. AVEC les déclencheurs.
\echo 'Avec les déclencheurs : 1 000 factures'
with f as (
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  select 'Fournisseur volume ' || (i % 50), 'V-' || i, date '2032-01-01' + (i % 300), 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('nom', 'Fournisseur volume ' || (i % 50)))
    from generate_series(1, 1000) i returning id)
insert into v138 select id from f;
\echo 'Avec les déclencheurs : 20 lignes par facture (1 000 écritures)'
select count(public.remplacer_lignes_facture(v.id, (select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R' || j, 'designation', 'Ligne ' || j, 'quantite', 1, 'montant_ht', 5))
  from generate_series(1, 20) j), 'n8n')) from v138 v;
reset role;
select count(*) as demandes_en_attente from public.factures_controles_a_refaire where archive_le is null;
rollback;

-- 2. SANS les déclencheurs (même travail), pour comparer.
begin;
select set_config('app.espace_id', 'espace-volume', true), set_config('app.utilisateur', 'n8n', true), set_config('app.par_ou', 'n8n', true);
select public.preparer_espaces();
alter table public.factures_identite disable trigger zy_controles_ajout;
alter table public.factures_scans disable trigger zy_controles_ajout;
alter table public.lignes_facture_lues disable trigger zy_controles_ajout;
alter table public.lignes_facture_lues disable trigger zy_controles_modification;
set local role robot_reflets;
create temp table v138 (id uuid) on commit drop;
\echo 'Sans les déclencheurs : 1 000 factures'
with f as (
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  select 'Fournisseur volume ' || (i % 50), 'V-' || i, date '2032-01-01' + (i % 300), 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('nom', 'Fournisseur volume ' || (i % 50)))
    from generate_series(1, 1000) i returning id)
insert into v138 select id from f;
\echo 'Sans les déclencheurs : 20 lignes par facture (1 000 écritures)'
select count(public.remplacer_lignes_facture(v.id, (select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R' || j, 'designation', 'Ligne ' || j, 'quantite', 1, 'montant_ht', 5))
  from generate_series(1, 20) j), 'n8n')) from v138 v;
rollback;
