-- 103-volume.sql : la MESURE DE VITESSE des chiffres par chantier (critère AF2.17 de la PR AF2). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/103-volume.sql
-- Tout se passe dans UNE transaction annulée à la fin (rollback : rien ne reste). Quatre jeux, générés l'un après l'autre (le précédent est effacé) :
--   A. 1 000 factures, 50 affectées à la main (une sur vingt) ;   B. 10 000 factures, aucune affectée ;
--   C. 10 000 factures, 500 affectées (une sur vingt) ;           D. 10 000 factures, TOUTES affectées (le pire cas).
-- Chaque facture : 20 lignes (la dernière : 300), acceptée, deux bons de livraison (BL-1 = la première moitié des lignes, BL-2 = le reste), sur 20 chantiers.
-- Une facture affectée : « Où » de toute la facture (un chantier), le bon BL-1 sur un autre chantier, Stock sur une ligne sur dix, un partage en trois sur une ligne
-- sur vingt. Mesures SOUS LE RÔLE `porte` (sécurité par ligne active), meilleur temps de 5 essais, de : v_td_chantiers, v_budget_chantiers, v_td_factures_chantiers en
-- entier, un chantier (where chantier_id = X : la fiche d'un chantier), where affectee (le tableau de bord). Puis, sur le jeu D : les plans (explain analyze, buffers) des
-- mêmes lectures, et AVANT 103 (103-revenir.sql joué dans la même transaction) : v_td_chantiers, v_budget_chantiers, v_td_factures en entier et pour un chantier.
-- SEUILS D'ÉCHEC (le script s'arrête en erreur « ÉCHEC du volume » au-delà), choisis le 15/12/2026 d'après les mesures sur un Mac (PostgreSQL 17) : environ
--   2 à 4 fois la mesure faite sur un Mac chargé (d'autres suites de tests tournaient ; les temps varient du simple au double selon la charge) :
--   jeux A et B : 500 ms par lecture ; jeu C : 1 500 ms ; jeu D (pire cas) : 8 000 ms. Le pire cas est dominé par v_affectation_lignes (AF1 : ≈ 1,8 s seule pour
--   220 000 lignes toutes affectées) : AF2 ne fait que ses sommes. Au-delà : écrire le chiffre dans la PR et revoir la forme des vues (brief §4.2) ou le plan B d'AF1
--   (copie du résultat par facture, à annoncer à Jérôme).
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

-- Génère un jeu : p_nb factures, une affectée sur p_pas (p_pas = 0 : aucune). Efface d'abord le jeu précédent (déclencheurs coupés : rien dans le journal).
create function pg_temp.generer(p_nb integer, p_pas integer) returns void language plpgsql as $f$
begin
  set local session_replication_role = replica;
  delete from public.affectations_achats where espace_id = 'espace-volume';
  delete from public.lignes_facture_lues where espace_id = 'espace-volume';
  delete from public.factures_decisions where espace_id = 'espace-volume';
  delete from public.factures_scans where espace_id = 'espace-volume';
  delete from public.factures_identite where espace_id = 'espace-volume';
  delete from public.chantiers where espace_id = 'espace-volume';
  drop table if exists vol_taille;
  create temp table vol_taille as
    select g as f, case when g = p_nb then 300 else 20 end as n, (p_pas > 0 and g % p_pas = 0) as affectee from generate_series(1, p_nb) g;
  insert into public.chantiers (id, nom, code, espace_id, budget_ht, statut)
    select ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Chantier ' || g, 'V' || g, 'espace-volume', 100000, 'en_cours' from generate_series(1, 20) g;
  insert into public.factures_identite (id, fournisseur_siren, numero_normalise, chantier_id, espace_id)
    select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, '910000009', 'N' || t.f, ('30000000-0000-4000-8000-' || lpad((1 + t.f % 20)::text, 12, '0'))::uuid,
           'espace-volume' from vol_taille t;
  insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, fournisseur_siren,
                                     numero_normalise, espace_id)
    select ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'Fournisseur V', 'N' || t.f,
           current_date - (t.f % 300), 10 * t.n, 2 * t.n, 12 * t.n,
           jsonb_build_object('bons', jsonb_build_array(jsonb_build_object('numero', 'BL-1', 'premiere_ligne', 1, 'derniere_ligne', t.n / 2),
                                                        jsonb_build_object('numero', 'BL-2', 'premiere_ligne', t.n / 2 + 1, 'derniere_ligne', t.n))),
           'lecture:courrier', 'volume-' || t.f, '910000009', 'N' || t.f, 'espace-volume'
      from vol_taille t;
  insert into public.factures_decisions (facture_id, decision, decide_par, espace_id)
    select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'accepter', 'alice@exemple.test', 'espace-volume' from vol_taille t;
  insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id)
    select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, p, 'Article ' || p, 3, 3.33, 10,
           'lecture:courrier', 'volume-' || t.f || '-' || p, 'espace-volume'
      from vol_taille t, generate_series(1, t.n) p;
  -- Les factures affectées à la main : toute la facture, le bon BL-1 (FIGÉ : ses lignes), Stock sur une ligne sur dix, un partage en trois sur une ligne sur vingt.
  insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou)
    select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'ou', 'facture', 'chantier', ('30000000-0000-4000-8000-' || lpad((1 + t.f % 20)::text, 12, '0'))::uuid,
           'espace-volume', 'alice@exemple.test', 'ecran' from vol_taille t where t.affectee;
  insert into public.affectations_achats (facture_id, question, niveau, bon_numero, lignes_du_bon, reponse, chantier_id, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'bon', 'BL-1', array_agg(l.id order by l.position), 'chantier', ('30000000-0000-4000-8000-' || lpad((1 + (t.f + 1) % 20)::text, 12, '0'))::uuid,
           'espace-volume', 'alice@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
     where t.affectee and l.position <= t.n / 2
     group by l.facture_id, t.f;
  insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'ligne', l.id, l.position, 'stock', 'espace-volume', 'alice@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
     where t.affectee and l.position % 10 = 0;
  insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, parts, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'ligne', l.id, l.position, 'partage',
           jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000002', 'quantite', 1),
                             jsonb_build_object('ou', 'chantier', 'chantier_id', '30000000-0000-4000-8000-000000000003', 'quantite', 1), jsonb_build_object('ou', 'stock', 'quantite', 1)),
           'espace-volume', 'alice@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid = l.facture_id
     where t.affectee and l.position % 20 = 5;
  analyze public.factures_identite, public.factures_scans, public.factures_decisions, public.lignes_facture_lues, public.affectations_achats, public.chantiers;
  set local session_replication_role = origin;
end $f$;

-- Meilleur temps de 5 essais (la lecture est entièrement parcourue).
create function pg_temp.chrono(p_sql text) returns numeric language plpgsql as $f$
declare t0 timestamptz; m numeric := 1e9; d numeric; n bigint;
begin
  for i in 1..5 loop
    t0 := clock_timestamp();
    execute 'select count(*) + 0 * sum(length(x::text)) from (' || p_sql || ') x' into n;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    if d < m then m := d; end if;
  end loop;
  return round(m, 1);
end $f$;
grant execute on function pg_temp.chrono(text) to porte;
create temp table mesures_volume (jeu text, requete text, duree_ms numeric, seuil_ms numeric);
grant insert, select on mesures_volume to porte;

-- Mesure les cinq lectures du jeu courant (sous `porte`).
create function pg_temp.mesurer(p_jeu text, p_seuil numeric) returns void language plpgsql as $f$
declare q record;
begin
  for q in select * from (values
      ('v_td_chantiers', 'select * from public.v_td_chantiers'),
      ('v_budget_chantiers', 'select * from public.v_budget_chantiers'),
      ('v_td_factures_chantiers en entier', 'select * from public.v_td_factures_chantiers'),
      ('un chantier (fiche)', 'select * from public.v_td_factures_chantiers where chantier_id = ''30000000-0000-4000-8000-000000000002'''),
      ('where affectee (tableau de bord)', 'select * from public.v_td_factures_chantiers where affectee')) v(nom, sql) loop
    insert into mesures_volume values (p_jeu, q.nom, pg_temp.chrono(q.sql), p_seuil);
  end loop;
end $f$;
grant execute on function pg_temp.mesurer(text, numeric) to porte;

select pg_temp.generer(1000, 20);
set local role porte; select pg_temp.mesurer('A. 1 000 factures, 50 affectées', 500); reset role;
select pg_temp.generer(10000, 0);
set local role porte; select pg_temp.mesurer('B. 10 000 factures, aucune affectée', 500); reset role;
select pg_temp.generer(10000, 20);
set local role porte; select pg_temp.mesurer('C. 10 000 factures, 500 affectées', 1500); reset role;
select pg_temp.generer(10000, 1);
set local role porte; select pg_temp.mesurer('D. 10 000 factures, toutes affectées', 8000); reset role;

select 'jeu D' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes,
       (select count(distinct facture_id) from public.affectations_achats where origine = 'personne') as affectees,
       (select count(*) from public.affectations_achats where niveau = 'bon') as reponses_de_bon;

\echo '==================== JEU D (pire cas), APRÈS 103 : les plans ===================='
set local role porte;
\echo '--- 1. v_td_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_chantiers;
\echo '--- 2. v_budget_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_budget_chantiers;
\echo '--- 4. un chantier : v_td_factures_chantiers where chantier_id = X'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers where chantier_id = '30000000-0000-4000-8000-000000000002';
\echo '--- 5. les factures affectées : v_td_factures_chantiers where affectee'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers where affectee;
reset role;

-- ------------------------------------------------------------------ AVANT 103 (103-revenir.sql, dans la même transaction ; jeu D : les anciennes vues ignorent les parts)
\ir 103-revenir.sql
\echo '==================== JEU D, AVANT 103 ===================='
set local role porte;
insert into mesures_volume values
  ('D. avant 103', 'v_td_chantiers', pg_temp.chrono('select * from public.v_td_chantiers'), null),
  ('D. avant 103', 'v_budget_chantiers', pg_temp.chrono('select * from public.v_budget_chantiers'), null),
  ('D. avant 103', 'v_td_factures en entier', pg_temp.chrono('select * from public.v_td_factures'), null),
  ('D. avant 103', 'un chantier : v_td_factures', pg_temp.chrono('select * from public.v_td_factures where chantier_id = ''30000000-0000-4000-8000-000000000002'''), null);
\echo '--- 1. (avant) v_td_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_chantiers;
\echo '--- 2. (avant) v_budget_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_budget_chantiers;
reset role;

select jeu, requete, duree_ms, seuil_ms from mesures_volume order by jeu, requete;
do $$
declare x record;
begin
  for x in select * from mesures_volume where duree_ms > seuil_ms loop
    raise exception 'ÉCHEC du volume : % : % : % ms (seuil % ms). Revoir la forme des vues (brief §4.2) et l''écrire dans la PR.', x.jeu, x.requete, x.duree_ms, x.seuil_ms;
  end loop;
end $$;
rollback;
