-- 135-volume.sql : la MESURE DE VITESSE de l'avancement des factures (liste des factures, brief du 20/12/2026 : « rapide sur 1 000 factures »). À jouer À LA MAIN sur une
-- base JETABLE (hors des tests de la coche) :   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/135-volume.sql
-- Tout se passe dans UNE transaction annulée à la fin (rollback : rien ne reste). Le générateur est celui de 103-volume.sql (20 lignes par facture, deux bons, une facture
-- affectée : toute la facture, un bon, Stock, un partage en trois). Quatre jeux : A. 1 000 factures, 50 affectées ; B. 1 000 factures, TOUTES affectées (le pire cas à 1 000) ;
-- C. 3 000 factures, toutes affectées ; D. 10 000 factures, toutes affectées (dix fois la cible, pour voir la pente). Mesures SOUS LE RÔLE `porte` (sécurité par ligne active) de :
--   - v_factures_avancement en entier, en UNE requête (repère : ce n'est PAS ce que font l'écran et le serveur) ;
--   - v_factures_avancement PAR PAGES, comme la lisent VRAIMENT la liste des factures (js/os/supabase.js, `lire`) et le chiffre du menu, chaque minute par onglet visible
--     (functions/src/base/compteurs-menu.js, `lire`) : pages de 1 000 rangées (`order by facture_id limit 1000 offset k`), toutes les pages jusqu'à une page non pleine.
--     Relecture Fable de la PR 1286 (21/12/2026) : la vue est un regroupement sur TOUTES les factures, donc recalculée EN ENTIER à chaque page ; le temps paginé est
--     d'environ (nombre de pages) × (temps d'une lecture entière) : c'est CE temps qui compte ;
--   - pour une facture.
-- Meilleur temps de 5 essais (lectures par pages : de 3 essais).
-- SEUILS D'ÉCHEC (« ÉCHEC du volume » au-delà, lecture entière ET lecture par pages) : jeux A et B : 1 000 ms ; jeu C : 3 000 ms ; jeu D : 8 000 ms (le pire cas est dominé
-- par v_affectation_lignes, comme pour 103). Si la lecture PAR PAGES dépasse environ 1 s sur le nombre réel de factures d'un espace, le chiffre du menu ne doit pas relire
-- la vue chaque minute (relecture Fable de la PR 1286) : compter les factures de chaque espace AVANT d'installer 135.
-- Garde-fous : ceux de 103-volume.sql (base d'essai jetable et vide, superutilisateur) ; la migration 135 doit être installée. Il n'écrit rien de durable.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.v_factures_avancement') is null then raise exception 'La migration 135 n''est pas installée dans cette base.'; end if;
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

-- Lecture PAR PAGES (comme l'écran et le serveur) : toutes les pages de `p_lot` rangées, triées par facture_id, jusqu'à une page non pleine. Meilleur temps de 3 essais.
create function pg_temp.chrono_pages(p_sql text, p_lot integer) returns numeric language plpgsql as $f$
declare t0 timestamptz; m numeric := 1e9; d numeric; n bigint; k integer;
begin
  for i in 1..3 loop
    t0 := clock_timestamp();
    k := 0;
    loop
      -- coalesce : une page VIDE (sum nul) compte 0, jamais null (sinon la boucle ne s'arrêterait pas).
      execute 'select count(*) + 0 * coalesce(sum(length(x::text)), 0) from (' || p_sql || ' order by facture_id limit ' || p_lot || ' offset ' || (k * p_lot) || ') x' into n;
      k := k + 1;
      exit when coalesce(n, 0) < p_lot;
    end loop;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    if d < m then m := d; end if;
  end loop;
  return round(m, 1);
end $f$;
grant execute on function pg_temp.chrono_pages(text, integer) to porte;
create temp table mesures_volume (jeu text, requete text, duree_ms numeric, seuil_ms numeric);
grant insert, select on mesures_volume to porte;

-- Mesure les lectures du jeu courant (sous `porte`).
create function pg_temp.mesurer(p_jeu text, p_seuil numeric) returns void language plpgsql as $f$
declare q record;
begin
  for q in select * from (values
      ('v_factures_avancement en entier, une requête', 'select * from public.v_factures_avancement'),
      ('une facture', 'select * from public.v_factures_avancement where facture_id = (select id from public.factures_identite order by id limit 1)'),
      ('v_affectation_lignes en entier (repère)', 'select facture_id from public.v_affectation_lignes')) v(nom, sql) loop
    insert into mesures_volume values (p_jeu, q.nom, pg_temp.chrono(q.sql), p_seuil);
  end loop;
  -- Ce que font VRAIMENT la liste et le chiffre du menu : la vue lue par pages de 1 000.
  insert into mesures_volume values (p_jeu, 'v_factures_avancement par pages de 1 000 (liste, menu)', pg_temp.chrono_pages('select * from public.v_factures_avancement', 1000), p_seuil);
end $f$;
grant execute on function pg_temp.mesurer(text, numeric) to porte;

select pg_temp.generer(1000, 20);
set local role porte; select pg_temp.mesurer('A. 1 000 factures, 50 affectées', 1000); reset role;
select pg_temp.generer(1000, 1);
set local role porte; select pg_temp.mesurer('B. 1 000 factures, toutes affectées', 1000); reset role;
select pg_temp.generer(3000, 1);
set local role porte; select pg_temp.mesurer('C. 3 000 factures, toutes affectées', 3000); reset role;
select pg_temp.generer(10000, 1);
set local role porte; select pg_temp.mesurer('D. 10 000 factures, toutes affectées', 8000); reset role;

select 'jeu D' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes,
       (select count(*) from public.v_factures_avancement) as rangees_avancement;
select jeu, requete, duree_ms, seuil_ms from mesures_volume order by jeu, requete;
do $$
declare m record;
begin
  for m in select * from mesures_volume where duree_ms > seuil_ms and requete not like '%repère%' loop
    raise exception 'ÉCHEC du volume : % / % = % ms (seuil % ms)', m.jeu, m.requete, m.duree_ms, m.seuil_ms;
  end loop;
end $$;
rollback;
