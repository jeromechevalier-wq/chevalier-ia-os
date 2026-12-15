-- 103-volume.sql : la MESURE DE VITESSE des chiffres par chantier (critère AF2.17 de la PR AF2). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/103-volume.sql
-- Il génère, dans UNE transaction annulée à la fin (rollback : rien ne reste), 1 000 factures acceptées de 20 lignes sur 20 chantiers (la n° 1 000 : 300 lignes), dont 50 affectées à la
-- main (une réponse « Où » de toute la facture, Stock sur une ligne sur dix, un partage en trois sur une ligne sur vingt), puis montre les plans (explain analyze, buffers) des cinq
-- lectures, SOUS LE RÔLE `porte` (sécurité par ligne active) : APRÈS 103, puis AVANT 103 (103-revenir.sql joué dans la même transaction) :
--   1. v_td_chantiers en entier ; 2. v_budget_chantiers en entier ; 3. v_td_factures_chantiers en entier (avant : v_td_factures en entier) ;
--   4. un chantier : v_td_factures_chantiers where chantier_id = X (avant : v_td_factures where chantier_id = X) ; 5. les factures affectées : where affectee (le bras 1 ne doit
--      pas être calculé : « never executed » ou « One-Time Filter: false »).
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », et toute base qui contient déjà des factures ; il faut être superutilisateur
-- (déclencheurs coupés le temps de la génération, `session_replication_role = replica`) ; la migration 103 doit être installée. Il n'écrit rien de durable.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.v_factures_destinations') is null then raise exception 'La migration 103 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
set local session_replication_role = replica;

create temp table vol_taille as select g as f, case when g = 1000 then 300 else 20 end as n from generate_series(1, 1000) g;
insert into public.chantiers (id, nom, code, espace_id, budget_ht, statut)
  select ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Chantier ' || g, 'V' || g, 'espace-volume', 100000, 'en_cours' from generate_series(1, 20) g;
insert into public.factures_identite (id, fournisseur_siren, numero_normalise, chantier_id, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, '910000009', 'N' || t.f, ('30000000-0000-4000-8000-' || lpad((1 + t.f % 20)::text, 12, '0'))::uuid, 'espace-volume'
    from vol_taille t;
insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, fournisseur_siren,
                                   numero_normalise, espace_id)
  select ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'Fournisseur V', 'N' || t.f,
         current_date - (t.f % 300), 10 * t.n, 2 * t.n, 12 * t.n, '{}'::jsonb, 'lecture:courrier', 'volume-' || t.f, '910000009', 'N' || t.f, 'espace-volume'
    from vol_taille t;
insert into public.factures_decisions (facture_id, decision, decide_par, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'accepter', 'alice@exemple.test', 'espace-volume' from vol_taille t;
insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, p, 'Article ' || p, 3, 3.33, 10,
         'lecture:courrier', 'volume-' || t.f || '-' || p, 'espace-volume'
    from vol_taille t, generate_series(1, t.n) p;
-- Les 50 factures affectées à la main (f multiple de 20, la grosse comprise).
insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou)
  select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'ou', 'facture', 'chantier', ('30000000-0000-4000-8000-' || lpad((1 + t.f % 20)::text, 12, '0'))::uuid,
         'espace-volume', 'alice@exemple.test', 'ecran' from vol_taille t where t.f % 20 = 0;
insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, espace_id, cree_par, par_ou)
  select l.facture_id, 'ou', 'ligne', l.id, l.position, 'stock', 'espace-volume', 'alice@exemple.test', 'ecran'
    from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
   where t.f % 20 = 0 and l.position % 10 = 0;
insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, parts, espace_id, cree_par, par_ou)
  select l.facture_id, 'ou', 'ligne', l.id, l.position, 'partage',
         jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000002', 'quantite', 1),
                           jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000003', 'quantite', 1), jsonb_build_object('ou', 'stock', 'quantite', 1)),
         'espace-volume', 'alice@exemple.test', 'ecran'
    from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
   where t.f % 20 = 0 and l.position % 20 = 5;
analyze public.factures_identite, public.factures_scans, public.factures_decisions, public.lignes_facture_lues, public.affectations_achats, public.chantiers;
set local session_replication_role = origin;

select 'données' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes,
       (select count(distinct facture_id) from public.affectations_achats where origine = 'personne') as affectees;

-- ------------------------------------------------------------------ APRÈS 103
\echo '==================== APRÈS 103 ===================='
set local role porte;
\echo '--- 1. v_td_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_chantiers;
\echo '--- 2. v_budget_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_budget_chantiers;
\echo '--- 3. v_td_factures_chantiers en entier'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers;
\echo '--- 4. un chantier : v_td_factures_chantiers where chantier_id = X'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers where chantier_id = '30000000-0000-4000-8000-000000000002';
\echo '--- 5. les factures affectées : v_td_factures_chantiers where affectee'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers where affectee;
select count(*) as rangees_un_chantier from public.v_td_factures_chantiers where chantier_id = '30000000-0000-4000-8000-000000000002';
select count(*) as rangees_affectees from public.v_td_factures_chantiers where affectee;
reset role;

-- ------------------------------------------------------------------ AVANT 103 (103-revenir.sql, dans la même transaction)
\ir 103-revenir.sql
\echo '==================== AVANT 103 ===================='
set local role porte;
\echo '--- 1. v_td_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_chantiers;
\echo '--- 2. v_budget_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_budget_chantiers;
\echo '--- 3. (avant) v_td_factures en entier'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures;
\echo '--- 4. (avant) un chantier : v_td_factures where chantier_id = X'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures where chantier_id = '30000000-0000-4000-8000-000000000002';
reset role;
rollback;
