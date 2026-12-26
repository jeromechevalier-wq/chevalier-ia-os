-- 209-volume.sql : la MESURE DE VITESSE de l'envoi des achats (migration 209). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/209-volume.sql
-- Tout se passe dans UNE transaction annulée à la fin (rollback : rien ne reste). Générateur de 204-volume.sql (20 lignes par facture, des parts « Stock » et des partages),
-- toutes les factures acceptées, à envoyer, sur des chantiers reliés. Mesure SOUS LE RÔLE `porte` ce que fait le serveur : lire la liste, préparer le plus gros lot (50 factures).
-- SEUIL : 10 000 ms par requête (délai de la porte).
\set ON_ERROR_STOP on
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regclass('public.v_envois_a_envoyer') is null then raise exception 'La migration 209 n''est pas installée dans cette base.'; end if;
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
  delete from public.chantiers_correspondances where espace_id = 'espace-volume';
  delete from public.chantiers where espace_id = 'espace-volume';
  delete from public.fournisseurs where espace_id = 'espace-volume';
  drop table if exists vol_taille;
  create temp table vol_taille as
    select g as f, case when g = p_nb then 300 else 20 end as n, (p_pas > 0 and g % p_pas = 0) as affectee from generate_series(1, p_nb) g;
  insert into public.chantiers (id, nom, code, espace_id, budget_ht, statut)
    select ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Chantier ' || g, 'V' || g, 'espace-volume', 100000, 'en_cours' from generate_series(1, 20) g;
  insert into public.fournisseurs (nom, siren, espace_id) values ('Fournisseur V', '910000009', 'espace-volume');
  insert into public.chantiers_correspondances (chantier_ref, chantier_id, geste, qui, espace_id)
    select 'ref-' || g, ('30000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'relie', 'alice@exemple.test', 'espace-volume' from generate_series(1, 20) g;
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
  insert into public.affectations_achats (facture_id, question, niveau, reponse, categorie, espace_id, cree_par, par_ou)
    select ('10000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, 'quoi', 'facture', 'categorie', 'materiaux', 'espace-volume', 'alice@exemple.test', 'ecran' from vol_taille t;
  analyze public.fournisseurs, public.chantiers_correspondances, public.factures_identite, public.factures_scans, public.factures_decisions, public.lignes_facture_lues, public.affectations_achats, public.chantiers;
  set local session_replication_role = origin;
end $f$;

create temp table mesures_volume (jeu text, requete text, duree_ms numeric);
grant insert, select on mesures_volume to porte;

create function pg_temp.mesurer(p_jeu text) returns void language plpgsql as $f$
declare t0 timestamptz; v_envois jsonb; v_un record; n integer;
begin
  t0 := clock_timestamp();
  select count(*) into n from public.v_envois_a_envoyer;
  insert into mesures_volume values (p_jeu, 'liste en entier (' || n || ' parts)', round(extract(epoch from clock_timestamp() - t0) * 1000));
  raise notice '% : liste % ms', p_jeu, round(extract(epoch from clock_timestamp() - t0) * 1000);
  select s.objet_id, s.cle into v_un from public.v_envois_a_envoyer s where s.raison is null limit 1;
  t0 := clock_timestamp();
  perform 1 from public.v_envois_a_envoyer s where s.espace_id = 'espace-volume' and s.objet_id = v_un.objet_id;
  insert into mesures_volume values (p_jeu, 'une facture seule', round(extract(epoch from clock_timestamp() - t0) * 1000));
  raise notice '% : une facture seule % ms', p_jeu, round(extract(epoch from clock_timestamp() - t0) * 1000);
  -- Le plus gros lot : 50 factures, toutes leurs parts envoyables (la charge que le serveur prépare).
  with choisies as (select distinct objet_id from public.v_envois_a_envoyer where raison is null order by objet_id limit 50)
  select jsonb_agg(e) into v_envois from (
    select jsonb_build_object('objet_id', a.objet_id, 'numero_origine', max(a.numero), 'numero_envoye', max(a.numero), 'fournisseur_id', max(a.fournisseur_id::text),
             'fournisseur_nom', max(a.fournisseur_nom), 'date_objet', max(a.date_objet), 'contenu', '{}'::jsonb,
             'parts', jsonb_agg(jsonb_build_object('cle', a.cle, 'ligne_id', a.ligne_id, 'cible_id', a.cible_id, 'cible_ref', a.cible_ref, 'categorie', a.categorie,
                        'designation', a.designation, 'quantite', a.quantite, 'montant_ht', a.montant_ht))) as e
      from public.v_envois_a_envoyer a where a.raison is null and a.objet_id in (select objet_id from choisies) group by a.objet_id) x;
  select sum(jsonb_array_length(x -> 'parts')) into n from jsonb_array_elements(v_envois) x;
  begin
    t0 := clock_timestamp();
    perform public.envois_creer_lot('factice', 'empreinte', 'Oui', v_envois, 'alice@exemple.test');
    raise exception using errcode = 'P0002', message = round(extract(epoch from clock_timestamp() - t0) * 1000)::text;
  exception when sqlstate 'P0002' then
    insert into mesures_volume values (p_jeu, 'créer le lot : 50 factures, ' || n || ' parts', sqlerrm::numeric);
    raise notice '% : créer le lot de % parts % ms', p_jeu, n, sqlerrm;
  end;
end $f$;
grant execute on function pg_temp.mesurer(text) to porte;

select pg_temp.generer(100, 1);
set local role porte;
select public.regler_mode_rentabilite('relie', current_date - 1, 'alice@exemple.test');
select public.regler_date_envois(current_date - 400, 'alice@exemple.test');
select pg_temp.mesurer('A. 100 factures'); reset role;
select pg_temp.generer(500, 1);
set local role porte; select pg_temp.mesurer('B. 500 factures'); reset role;
select pg_temp.generer(2000, 1);
set local role porte; select pg_temp.mesurer('C. 2 000 factures'); reset role;
select jeu, requete, duree_ms from mesures_volume order by jeu, requete;
do $$
declare m record;
begin
  for m in select * from mesures_volume where duree_ms > 10000 loop
    raise exception 'ÉCHEC du volume : % / % = % ms (seuil 10000 ms)', m.jeu, m.requete, m.duree_ms;
  end loop;
end $$;
rollback;
