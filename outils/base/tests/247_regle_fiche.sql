-- 247 : règle de fiche par fournisseur. Données INVENTÉES seulement (« Fournisseur Béton », temps d'attente d'un camion, montants à partir de 100 €).
-- Chaque message commence par le numéro de son critère (1 à 15), « vide » ou « erreur ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create temp table p247 (nom text primary key, id uuid);
grant select, insert, update on p247 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p247 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p247 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.lg(p_ref text, p_des text, p_ht numeric default 100, p_unite text default 'h') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', 1, 'unite', p_unite, 'prix_unitaire_ht', p_ht, 'montant_ht', p_ht, 'taux_tva', 20) $$;
create or replace function pg_temp.fournisseur(p_nom text, p_debut text) returns uuid language plpgsql as $$
declare v_s text := pg_temp.siren(p_debut); v record;
begin
  select * into v from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur ' || p_nom, 'Agence ' || p_nom, 'Ville', 'alice@exemple.test');
  perform pg_temp.garder(p_nom || ':ag', v.agence_id);
  return pg_temp.garder(p_nom, v.entreprise_id);
end $$;
create or replace function pg_temp.passe() returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  set role porte;
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', 'robot:routine', false);
  perform public.relier_lignes_en_attente(200);
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- arrive(nom, fournisseur, lignes, type, relier, siren) : voie n8n. « relier » faux : la ligne reste sans article ; « siren » faux : fournisseur inconnu à l'arrivée.
create or replace function pg_temp.arrive(p_nom text, p_four text, p_lignes jsonb, p_type text default 'facture', p_relier boolean default true, p_siren boolean default true) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
  v_siren text := case when p_siren then (select siren from public.fournisseurs where id = pg_temp.id(p_four)) end;
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 200 + (select count(*)::int from p247), 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'type_document', p_type, 'fournisseur', jsonb_strip_nulls(jsonb_build_object('siren', v_siren))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  if p_relier then perform pg_temp.passe(); end if;
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_nom text, p_four text) returns void language plpgsql as $$
begin
  perform public.decider_facture(pg_temp.id(p_nom), 'accepter', pg_temp.id(p_four || ':ag'), pg_temp.id('chantier:' || current_setting('app.espace_id')), null, null, 'alice@exemple.test', null);
end $$;
create or replace function pg_temp.chantier() returns uuid language sql as $$
  select pg_temp.garder('chantier:' || current_setting('app.espace_id'), public.creer_chantier('Chantier', null, null, null, 1000, 'en_cours', null, null, 'alice@exemple.test')) $$;
create or replace function pg_temp.art(p_f text, p_n int default 1) returns uuid language sql as $$
  select article_fournisseur_id from public.lignes_facture where facture_id = pg_temp.id(p_f) and "position" = p_n $$;
-- L'état d'un espace : liens en cours, références des fiches, somme des lignes reliées.
create or replace function pg_temp.photo() returns text language sql as $$
  select concat_ws('#',
    (select string_agg(l.id || ':' || l.article_fournisseur_id, ',' order by l.id) from public.lignes_facture l join public.factures_identite i on i.id = l.facture_id and i.espace_id = current_setting('app.espace_id')),
    (select string_agg(id || ':' || coalesce(reference, '-') || ':' || designation, ',' order by id) from public.articles_fournisseur
      where espace_id = current_setting('app.espace_id') and exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = articles_fournisseur.id)),
    (select count(*) || '/' || sum(l.montant_ht) from public.lignes_facture l join public.factures_identite i on i.id = l.facture_id and i.espace_id = current_setting('app.espace_id')
      where l.article_fournisseur_id is not null)) $$;
create or replace function pg_temp.journal_n() returns int language sql as $$
  select count(*)::int from public.achats_regroupements_fiches where espace_id = current_setting('app.espace_id') $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select public.preparer_espace('espace-d');


-- fiche listée ? (la liste Articles cache celles de v_articles_rejetes_seulement)
create or replace function pg_temp.listees(p_four text, p_motif text default '') returns integer language sql as $$
  select count(*)::int from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(p_four) and strpos(a.designation_normalisee, p_motif) > 0
     and not exists (select 1 from public.v_articles_rejetes_seulement v where v.article_fournisseur_id = a.id) $$;
create or replace function pg_temp.somme(p_four text) returns text language sql as $$
  select count(*) || '/' || coalesce(sum(l.montant_ht), 0) from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.fournisseur_id = pg_temp.id(p_four) $$;
create or replace function pg_temp.nb_fiches(p_four text) returns integer language sql as $$
  select count(*)::int from public.articles_fournisseur where fournisseur_id = pg_temp.id(p_four) $$;
create or replace function pg_temp.fiche_nom(p_f text, p_n int default 1) returns text language sql as $$
  select designation from public.articles_fournisseur where id = pg_temp.art(p_f, p_n) $$;
-- La règle d'exemple, sur un fournisseur.
create or replace function pg_temp.regle(p_four text) returns uuid language plpgsql as $$
begin
  return pg_temp.garder(p_four || ':regle', public.poser_regle_fiche(pg_temp.id(p_four), 'Attente Camion', array['15min', '15 min'], array['H', ''], 'Temps d''attente camion', 'h', 'migration'));
end $$;
-- Ce que rendent les trois vues pour un espace (les identifiants de fiche compris).
create or replace function pg_temp.vues() returns text language sql as $$
  select concat_ws('#',
    (select coalesce(string_agg(to_jsonb(v)::text, ';' order by to_jsonb(v)::text), '') from public.v_lignes_prix_reference v),
    (select coalesce(string_agg(to_jsonb(v)::text, ';' order by to_jsonb(v)::text), '') from public.v_avoirs_envisageables v),
    (select coalesce(string_agg(v.article_fournisseur_id::text, ';' order by v.article_fournisseur_id), '') from public.v_articles_rejetes_seulement v)) $$;
-- Le texte des objets que 247 touche.
create or replace function pg_temp.textes() returns text language sql as $$
  select concat_ws('#', pg_get_viewdef('public.v_lignes_prix_reference'), pg_get_viewdef('public.v_avoirs_envisageables'), pg_get_viewdef('public.v_articles_rejetes_seulement'),
    pg_get_functiondef('public.article_pour_ligne(uuid,text,text,text,text,text,text,uuid)'::regprocedure)) $$;
-- La fiche choisie par article_pour_ligne pour des entrées données, sans rien garder.
create or replace function pg_temp.choix(p_four text, p_ref text, p_des text, p_unite text) returns text language plpgsql as $$
declare v text; v_id uuid;
begin
  begin
    v_id := public.article_pour_ligne(pg_temp.id(p_four), p_ref, p_des, p_unite, public.normaliser_texte(p_des), public.normaliser_unite(p_unite), 'migration', null);
    select coalesce(a.reference, '-') || '|' || a.designation || '|' || a.unite_normalisee into v from public.articles_fournisseur a where a.id = v_id;
    raise exception 'annuler' using errcode = 'P0002';
  exception when sqlstate 'P0002' then return v;
  end;
end $$;
-- Des décisions de prix sur les fiches d'un fournisseur : deux factures acceptées, la seconde plus chère, puis la réponse.
create or replace function pg_temp.hausse(p_four text, p_pre text, p_des text, p_reponse text) returns uuid language plpgsql as $$
declare h record; v_a uuid;
begin
  perform pg_temp.arrive(p_pre || '1', p_four, jsonb_build_array(pg_temp.lg(null, p_des, 100)));
  perform pg_temp.arrive(p_pre || '2', p_four, jsonb_build_array(pg_temp.lg(null, p_des, 130)));
  perform pg_temp.accepter(p_pre || '1', p_four); perform pg_temp.accepter(p_pre || '2', p_four);
  v_a := pg_temp.art(p_pre || '2');
  select e.date_dernier, e.prix_dernier into h from public.v_hausses_etat e where e.article_fournisseur_id = v_a;
  perform public.decider_hausse(v_a, p_reponse, h.date_dernier, h.prix_dernier, 'alice@exemple.test');
  return v_a;
end $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');

-- ------------------------------------------------------------------ Vide : un espace sans rien
select pg_temp.devant('espace-b');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_regles_fiche where espace_id = 'espace-b'), 0, 'vide : l''installation ne pose aucune règle');
  perform pg_temp.egal((select count(*)::int from public.achats_regroupements_fiches where espace_id = 'espace-b'), 0, 'vide : et ne déplace rien');
end $$;

-- ------------------------------------------------------------------ Le jeu de départ, SANS règle
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.chantier();
select pg_temp.fournisseur('F1', '2471001');   -- le cas simple
select pg_temp.fournisseur('F2', '2471002');   -- un autre fournisseur, mêmes libellés
select pg_temp.fournisseur('F3', '2471003');   -- la fiche d'arrivée porte une décision
select pg_temp.fournisseur('F5', '2471005');   -- ce qui ne bouge pas
select pg_temp.fournisseur('F6', '2471006');   -- avoirs envisageables
select pg_temp.fournisseur('F7', '2471007');   -- prix de référence
select pg_temp.arrive('a1', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion (livraison 03/11)', 110)));
select pg_temp.arrive('a2', 'F1', jsonb_build_array(pg_temp.lg('LIV-22', 'Temps d''attente camion (bon 111111)', 120)));
select pg_temp.arrive('a3', 'F1', jsonb_build_array(pg_temp.lg(null, 'Attente camion - Chantier X', 130, null)));
select pg_temp.arrive('ex1', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion 15min', 140)));
select pg_temp.arrive('v1', 'F1', jsonb_build_array(pg_temp.lg(null, 'Attente des camions', 150)));
select pg_temp.arrive('u1', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion forfait', 160, 'jour')));
select pg_temp.arrive('mo1', 'F1', jsonb_build_array(pg_temp.lg('MOR-1', 'Mortier', 100, 'm3')));
select pg_temp.arrive('mo2', 'F1', jsonb_build_array(pg_temp.lg('MOR-2', 'Mortier', 140, 'm3')));
select pg_temp.arrive('z1', 'F2', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion (livraison 03/11)', 110)));
-- Une fiche du même produit, jamais reliée à une ligne.
select pg_temp.devant('espace-a');
insert into public.articles_fournisseur (fournisseur_id, designation, unite) values (pg_temp.id('F1'), 'Temps d''attente camion (jamais reliée)', 'h');
-- F5 : contestée et décisions (sur une même fiche), corrigée, facture refusée, fiche protégée.
do $$ declare v_a uuid; begin
  v_a := pg_temp.hausse('F5', 't', 'Attente camion contrôle', 'acceptee');
  perform pg_temp.arrive('t4', 'F5', jsonb_build_array(pg_temp.lg(null, 'Attente camion contrôle', 140)));
  perform pg_temp.accepter('t4', 'F5');
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('t4')), 140, 'alice@exemple.test');
  perform public.noter_resultat_decision((select id from public.decisions_hausses where article_fournisseur_id = v_a and archive_le is null), 'obtenu', 100, current_date + 365, null, 'alice@exemple.test');
  perform pg_temp.arrive('t5', 'F5', jsonb_build_array(pg_temp.lg(null, 'Attente camion contrôle', 150)));
  perform public.contester_prix_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('t5')), 150, 'alice@exemple.test');
  perform pg_temp.arrive('k1', 'F5', jsonb_build_array(pg_temp.lg(null, 'Attente camion corrigée', 100), pg_temp.lg(null, 'Attente camion corrigée', 101)));
  perform pg_temp.accepter('k1', 'F5');
  perform public.corriger_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('k1') and "position" = 2), 'ligne_quantite', '2', false, 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.arrive('rf', 'F5', jsonb_build_array(pg_temp.lg(null, 'Attente camion refusée', 100)));
  perform public.decider_facture(pg_temp.id('rf'), 'refuser', null, null, 'refus du test', null, 'alice@exemple.test', null);
  perform pg_temp.arrive('pr', 'F5', jsonb_build_array(pg_temp.lg('REF-P', 'Attente camion protégée', 100)));
  perform pg_temp.arrive('li', 'F5', jsonb_build_array(pg_temp.lg(null, 'Attente camion libre', 100)));
end $$;
reset role;
select pg_temp.devant('espace-a');
select public.declarer_vraie_reference(pg_temp.id('F5'), 'REF-P', 'migration');
-- F1 : un regroupement de 244 sur un AUTRE produit (il ne doit pas être défait par le retour d'une règle).
select public.regrouper_groupe_fiches(pg_temp.id('F1'), public.normaliser_texte('Mortier'), public.normaliser_unite('m3'), 'migration');
-- F3 : la fiche d'arrivée existe déjà et porte une décision ; F6 et F7 : des décisions sur des fiches ordinaires.
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.hausse('F3', 'd', 'Temps d''attente camion', 'acceptee');
select pg_temp.arrive('d3', 'F3', jsonb_build_array(pg_temp.lg(null, 'Attente camion autre', 100)));
select pg_temp.hausse('F6', 'av', 'Temps d''attente camion', 'a_negocier');
select pg_temp.hausse('F7', 'pr', 'Temps d''attente camion', 'acceptee');
reset role;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 11 : sans aucune règle, tout rend ce que ça rendait avant 247
create temp table etat247 (cle text primary key, v text);
grant select, insert on etat247 to public;
create or replace function pg_temp.tous_les_choix() returns text language sql as $$
  select concat_ws('#', pg_temp.choix('F1', null, 'Temps d''attente camion (bon 999999)', 'h'), pg_temp.choix('F1', 'MOR-9', 'Mortier neuf', 'm3'),
    pg_temp.choix('F1', 'LIV-22', 'Autre chose', 'h'), pg_temp.choix('F1', null, 'Temps d''attente camion 15min', 'h'), pg_temp.choix('F2', null, 'Attente camion - Chantier X', null)) $$;
insert into etat247 values ('vues247', pg_temp.vues()), ('choix247', pg_temp.tous_les_choix()), ('textes247', pg_temp.textes());
\ir ../scripts/247-revenir.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.regle_fiche_pour(uuid, text, text)') is null, true, '11 : préparation : 247 est bien retirée');
  perform pg_temp.egal(pg_temp.vues(), (select v from etat247 where cle = 'vues247'), '11 : sans règle, les trois vues rendent la même chose qu''avant 247');
  perform pg_temp.egal(pg_temp.tous_les_choix(), (select v from etat247 where cle = 'choix247'), '11 : sans règle, article_pour_ligne choisit comme avant 247');
  perform pg_temp.egal((select strpos(pg_temp.textes(), 'fiche_de_regle')), 0, '11 : le texte d''avant est revenu');
end $$;
\ir ../migrations/247_regle_fiche_fournisseur.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.textes(), (select v from etat247 where cle = 'textes247'), '15 : 247-revenir puis 247 : le même état');
  perform pg_temp.egal(pg_temp.vues(), (select v from etat247 where cle = 'vues247'), '15 : et les mêmes résultats');
end $$;
\ir ../migrations/247_regle_fiche_fournisseur.sql
select pg_temp.devant('espace-a');
do $$ begin perform pg_temp.egal(pg_temp.textes(), (select v from etat247 where cle = 'textes247'), '15 : la migration jouée deux fois : le même état'); end $$;

-- ------------------------------------------------------------------ 13 (avant) : les clés des mémoires
create or replace function pg_temp.cles() returns text language sql as $$
  select string_agg(public.cle_article_lu(a.fournisseur_id, l.reference_fournisseur, l.designation) || '/' || public.cle_article_compte(l.reference_fournisseur, l.designation), ';' order by l.id)
    from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where a.espace_id = 'espace-a' $$;
insert into etat247 values ('cles', pg_temp.cles()),
  ('somme1', pg_temp.somme('F1')), ('f2', (select string_agg(pg_temp.fiche_nom('z1'), '')));
create temp table avant247 as select l.id, l.article_fournisseur_id as fiche, l.unite from public.lignes_facture l where l.article_fournisseur_id is not null;
grant select on avant247 to public;
do $$ begin
  perform pg_temp.egal(pg_temp.listees('F1', 'attente camion'), 6, '1 : préparation : six fiches listées pour ce produit avant la règle');
end $$;

-- ------------------------------------------------------------------ L'essai à blanc d'une règle à essayer : rien n'est gardé
insert into etat247 values ('avant_essai', pg_temp.vues());
\set espace espace-a
\set copie oui
select pg_temp.id('F1') as fournisseur \gset
\set contient 'attente camion'
\set sauf '15min,15 min'
\set unites 'h,'
\set fiche 'Temps d''attente camion'
\set unite_fiche h
\ir ../scripts/247-essai.sql
\set copie non
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_regles_fiche where espace_id = 'espace-a'), 0, 'vide : l''essai à blanc ne garde aucune règle');
  perform pg_temp.egal(pg_temp.vues(), (select v from etat247 where cle = 'avant_essai'), 'vide : l''essai à blanc ne change rien');
end $$;

-- ------------------------------------------------------------------ Poser la règle : ne regroupe rien
select pg_temp.regle('F1') as regle \gset
\echo 'regle F1 posée'
do $$ begin
  perform pg_temp.egal((select count(*)::int from avant247 v join public.lignes_facture l on l.id = v.id where l.article_fournisseur_id is distinct from v.fiche), 0, '1 : poser une règle ne déplace aucune ligne');
  perform pg_temp.egal(pg_temp.listees('F1', 'jamais reliee'), 0, '1 : la fiche du même produit jamais reliée n''est plus listée');
  perform pg_temp.egal((select contient || '/' || array_to_string(sauf, ',') || '/' || array_to_string(unites, ',') from public.achats_regles_fiche where id = pg_temp.id('F1:regle')),
                       'attente camion/15 min,15min/,h', '1 : les entrées sont normalisées');
  perform pg_temp.doit_echouer('select pg_temp.regle(''F1'')', 'regle_existe');
end $$;

-- ------------------------------------------------------------------ Regrouper (par le script)
\ir ../scripts/247-regrouper.sql
select pg_temp.devant('espace-a');
do $$
declare v_u uuid := pg_temp.art('a1');
begin
  perform pg_temp.egal(pg_temp.fiche_nom('a1'), 'Temps d''attente camion', '1 : la fiche d''arrivée est créée à la désignation de la règle');
  perform pg_temp.egal(pg_temp.art('a2'), v_u, '1 : une ligne avec référence y va aussi (la règle passe avant la référence)');
  perform pg_temp.egal(pg_temp.art('a3'), v_u, '3 : la ligne sans unité va sur la même fiche');
  perform pg_temp.egal((select unite from public.lignes_facture where facture_id = pg_temp.id('a3')), null::text, '3 : la ligne garde son unité vide');
  perform pg_temp.egal((select reference_fournisseur from public.lignes_facture where facture_id = pg_temp.id('a2')), 'LIV-22', '3 : la ligne garde sa référence lue');
  -- 1 : une fiche pour le produit, plus le libellé exclu, plus l'unité hors liste (le libellé voisin ne contient pas le morceau).
  perform pg_temp.egal(pg_temp.listees('F1', 'attente camion'), 3, '1 : listées : la fiche unique, le libellé « 15min » et l''unité « jour »');
  perform pg_temp.egal((select count(distinct x)::int from unnest(array[v_u, pg_temp.art('ex1'), pg_temp.art('v1'), pg_temp.art('u1')]) x), 4,
    '4 : le libellé exclu, le libellé voisin et l''unité hors liste restent à part');
  perform pg_temp.egal(pg_temp.fiche_nom('v1'), 'Attente des camions', '4 : le libellé voisin garde sa fiche');
  perform pg_temp.egal(pg_temp.somme('F1'), (select v from etat247 where cle = 'somme1'), '6 : mêmes lignes, même somme HT au centime');
  perform pg_temp.egal(pg_temp.fiche_nom('z1'), (select v from etat247 where cle = 'f2'), '5 : le même libellé chez un autre fournisseur ne bouge pas');
  perform pg_temp.egal(pg_temp.listees('F2'), 1, '5 : et reste listé');
  perform pg_temp.egal((select count(*)::int from public.achats_regroupements_fiches where regle_id = pg_temp.id('F1:regle')), 3, '10 : trois lignes au journal, avec la règle');
  perform pg_temp.egal((select count(distinct groupe)::int from public.achats_regroupements_fiches where regle_id = pg_temp.id('F1:regle')), 1, '10 : un seul groupe par exécution');
  perform pg_temp.egal(public.regrouper_par_regle(pg_temp.id('F1:regle'), 'migration') ->> 'lignes_deplacees', '0', '10 : seconde exécution : zéro');
  perform pg_temp.egal(public.regrouper_par_regle(pg_temp.id('F1:regle'), 'migration') ->> 'groupe', null::text, 'vide : aucune ligne candidate : aucun groupe');
  perform pg_temp.egal(pg_temp.cles(), (select v from etat247 where cle = 'cles'), '13 : les clés des mémoires sont les mêmes avant et après');
  -- 12 : 244 ne ressort rien de la fiche unique.
  perform public.regrouper_fiches_prouvees('migration');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where article_fournisseur_id = v_u), 3, '12 : regrouper_fiches_prouvees ne sort aucune ligne de la fiche unique');
  perform pg_temp.egal((select count(*)::int from public.achats_regroupements_fiches where regle_id is null and fiche_origine_id = v_u), 0, '12 : rien au journal de 244');
end $$;
-- L'essai avec une règle déjà posée : rien n'est gardé.
insert into etat247 values ('avant_essai2', pg_temp.vues());
\ir ../scripts/247-essai.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select archive_le is null from public.achats_regles_fiche where id = pg_temp.id('F1:regle')), true, 'vide : après l''essai, la règle est toujours en vigueur');
  perform pg_temp.egal(pg_temp.vues(), (select v from etat247 where cle = 'avant_essai2'), 'vide : l''essai ne garde rien');
end $$;

-- ------------------------------------------------------------------ 2 : les lignes NEUVES, par les quatre voies
set role porte;
select pg_temp.devant('espace-a');
create temp table nb247 (n int);
grant select on nb247 to public;
insert into nb247 select pg_temp.nb_fiches('F1');
-- arrivée (114)
select pg_temp.arrive('n1', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion (livraison 12/11)', 100)));
-- acceptation : fournisseur inconnu à l'arrivée, la ligne est reliée par la décision
select pg_temp.arrive('n2', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion (bon 123456)', 100)), 'facture', true, false);
select pg_temp.accepter('n2', 'F1');
-- relecture par le code (140)
select pg_temp.arrive('n3', 'F1', jsonb_build_array(pg_temp.lg(null, 'Avoir commercial - Chantier X - attente camion', 100)), 'facture', false);
select set_config('app.par_ou', 'robot:routine', false);
select public.relier_lignes_relues(pg_temp.id('n3'));
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.art('n1'), pg_temp.art('a1'), '2 : arrivée : la fiche unique');
  perform pg_temp.egal(pg_temp.art('n2'), pg_temp.art('a1'), '2 : acceptation : la fiche unique');
  perform pg_temp.egal(pg_temp.art('n3'), pg_temp.art('a1'), '2 : relecture par le code : la fiche unique');
  perform pg_temp.egal(pg_temp.nb_fiches('F1'), (select n from nb247), '2 : aucune fiche créée');
end $$;
-- correction (144) : sur une facture validée, corriger l'unité (ou le code) d'une ligne la rattache de nouveau
select pg_temp.arrive('n4', 'F1', jsonb_build_array(pg_temp.lg(null, 'Temps d''attente camion (corrigé)', 100, 'jour')));
select pg_temp.accepter('n4', 'F1');
do $$ declare v_n int; begin
  v_n := pg_temp.nb_fiches('F1');
  perform pg_temp.egal(pg_temp.art('n4') <> pg_temp.art('a1'), true, '2 : préparation : unité hors règle, fiche à part');
  perform public.corriger_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('n4')), 'ligne_unite', 'h', false, 'erreur_de_lecture', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.art('n4'), pg_temp.art('a1'), '2 : correction : la fiche unique');
  perform pg_temp.egal(pg_temp.nb_fiches('F1'), v_n, '2 : aucune fiche créée par la correction');
end $$;
reset role;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ 8 : un avoir en bloc sur la fiche unique ne sert jamais de prix
insert into etat247 values ('lpr', (select count(*)::text from public.v_lignes_prix_reference)), ('hausses', (select count(*)::text from public.v_hausses_a_traiter));
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('bloc', 'F1', jsonb_build_array(pg_temp.lg(null, 'Avoir commercial attente camion', 5000, null)), 'avoir');
reset role;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.art('bloc'), pg_temp.art('a1'), '8 : préparation : l''avoir en bloc est sur la fiche unique');
  perform pg_temp.egal((select count(*)::text from public.v_lignes_prix_reference), (select v from etat247 where cle = 'lpr'), '8 : aucune ligne de plus dans les prix de référence');
  perform pg_temp.egal((select count(*)::text from public.v_hausses_a_traiter), (select v from etat247 where cle = 'hausses'), '8 : aucune hausse');
end $$;

-- ------------------------------------------------------------------ 9 : une ligne PAS RELIÉE est comptée sur la fiche unique par les deux vues
-- (F6 et F7 : la fiche « Temps d'attente camion » porte déjà une décision ; la ligne neuve, au libellé différent, n'est pas reliée.)
-- Créées ici, après le dernier passage de rattachement : elles restent sans article.
select pg_temp.arrive('av9', 'F6', jsonb_build_array(pg_temp.lg(null, 'Attente camion (libellé neuf)', 190)), 'facture', false);
select pg_temp.arrive('pr9', 'F7', jsonb_build_array(pg_temp.lg(null, 'Attente camion (libellé neuf)', 190)), 'facture', false);
do $$ begin
  perform pg_temp.egal(pg_temp.art('pr9'), null::uuid, '9 : préparation : ligne sans article');
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference where facture_id = pg_temp.id('pr9')), 0, '9 : sans règle, elle n''est pas comptée');
  perform pg_temp.egal((select count(*)::int from public.v_avoirs_envisageables where facture_id = pg_temp.id('av9')), 0, '9 : sans règle, pas d''avoir envisageable');
  perform pg_temp.regle('F7'); perform pg_temp.regle('F6');
  perform pg_temp.egal((select article_fournisseur_id from public.v_lignes_prix_reference where facture_id = pg_temp.id('pr9')), pg_temp.art('pr1'),
    '9 : v_lignes_prix_reference la compte sur la fiche unique');
  perform pg_temp.egal((select article_fournisseur_id from public.v_avoirs_envisageables where facture_id = pg_temp.id('av9')), pg_temp.art('av1'),
    '9 : v_avoirs_envisageables la compte sur la fiche unique');
end $$;
-- Les mêmes vues sous le vrai rôle de l'appli (la table et les fonctions se lisent).
set role porte;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference where facture_id = pg_temp.id('pr9')), 1, '14 : porte lit la vue des prix');
  perform pg_temp.egal((select count(*) > 0 from public.v_articles_rejetes_seulement), true, '14 : porte lit la liste des fiches cachées');
  perform pg_temp.egal((select count(*)::int from public.achats_regles_fiche), 3, '14 : porte lit les règles de son espace');
end $$;
select pg_temp.devant('espace-b');
do $$ begin perform pg_temp.egal((select count(*)::int from public.achats_regles_fiche), 0, '14 : un autre espace ne les voit pas'); end $$;
reset role;
do $$ declare r text; f text; begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.doit_echouer(format('select public.regrouper_par_regle(%L, ''migration'')', pg_temp.id('F1:regle')), 'regle_inconnue');
  perform pg_temp.doit_echouer(format('select public.retirer_regle_fiche(%L, ''migration'')', pg_temp.id('F1:regle')), 'regle_inconnue');
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach f in array array['public.poser_regle_fiche(uuid, text, text[], text[], text, text, text)', 'public.retirer_regle_fiche(uuid, text)',
                             'public.regrouper_par_regle(uuid, text)', 'public.defaire_regroupement_regle(uuid, text, boolean)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, '14 : réservé au propriétaire : ' || f || ' / ' || r);
    end loop;
    perform pg_temp.egal(has_table_privilege(r, 'public.achats_regles_fiche', 'insert') or has_table_privilege(r, 'public.achats_regles_fiche', 'update'), false, '14 : personne n''écrit les règles : ' || r);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7 : ce qui ne bouge pas, avec sa raison
select pg_temp.devant('espace-a');
create temp table res247 as select pg_temp.regle('F5') as regle;
do $$
declare v jsonb; v_t5 uuid := pg_temp.art('t5'); v_rf uuid := pg_temp.art('rf'); v_pr uuid := pg_temp.art('pr'); v_k uuid := pg_temp.art('k1');
  v_raison text;
begin
  v := public.regrouper_par_regle((select regle from res247), 'migration');
  perform pg_temp.egal(pg_temp.art('t5'), v_t5, '7 : contestée : pas bougée');
  perform pg_temp.egal(pg_temp.art('t1'), v_t5, '7 : fiche qui porte une décision : pas vidée');
  perform pg_temp.egal(pg_temp.art('rf'), v_rf, '7 : facture refusée : pas bougée');
  perform pg_temp.egal(pg_temp.art('pr'), v_pr, '7 : fiche protégée : pas bougée');
  perform pg_temp.egal(pg_temp.art('k1', 2), v_k, '7 : ligne corrigée à la main : pas bougée');
  perform pg_temp.egal(pg_temp.art('k1', 1) <> v_k, true, '7 : la ligne non corrigée bouge');
  perform pg_temp.egal(pg_temp.fiche_nom('li'), 'Temps d''attente camion', '7 : la ligne libre bouge');
  select string_agg(distinct x ->> 'raison', ',' order by x ->> 'raison') into v_raison from jsonb_array_elements(v -> 'laissees') x;
  perform pg_temp.egal(v_raison, 'contestee,corrigee,decision_sur_la_ligne,facture_pas_en_cours,fiche_decidee,fiche_protegee', '7 : chaque ligne laissée est rendue avec sa raison');
  -- la fiche d'arrivée porte une décision : rien ne bouge
  v_t5 := pg_temp.art('d3');
  v := public.regrouper_par_regle(pg_temp.regle('F3'), 'migration');
  perform pg_temp.egal(v ->> 'raison', 'fiche_arrivee_decidee', '7 : fiche d''arrivée décidée : le résultat le dit');
  perform pg_temp.egal(pg_temp.art('d3'), v_t5, '7 : et rien ne bouge');
end $$;

-- ------------------------------------------------------------------ Erreurs
do $$ begin
  perform pg_temp.doit_echouer(format('select public.regrouper_par_regle(%L, ''migration'')', gen_random_uuid()), 'regle_inconnue');
  perform pg_temp.doit_echouer(format('select public.regrouper_par_regle(%L, '' '')', pg_temp.id('F1:regle')), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.retirer_regle_fiche(%L, null)', pg_temp.id('F1:regle')), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.defaire_regroupement_regle(%L, '''')', pg_temp.id('F1:regle')), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.poser_regle_fiche(%L, ''abc'', null, array[''h''], ''Fiche'', ''h'', ''migration'')', pg_temp.id('F2')), 'contient_trop_court');
  perform pg_temp.doit_echouer(format('select public.poser_regle_fiche(%L, ''attente'', null, ''{}'', ''Fiche'', ''h'', ''migration'')', pg_temp.id('F2')), 'unites_obligatoires');
  perform pg_temp.doit_echouer(format('select public.poser_regle_fiche(%L, ''attente'', null, array[''h''], '' '', ''h'', ''migration'')', pg_temp.id('F2')), 'fiche_obligatoire');
  perform pg_temp.doit_echouer(format('select public.poser_regle_fiche(%L, ''attente'', null, array[''h''], ''Fiche'', ''h'', ''migration'')', gen_random_uuid()), 'fournisseur_introuvable');
  -- 10 : refus tant que la règle est en vigueur
  perform pg_temp.doit_echouer(format('select public.defaire_regroupement_regle(%L, ''migration'')', pg_temp.id('F1:regle')), 'regle_en_vigueur');
end $$;
-- Le retour arrière de la migration refuse tant qu'un regroupement par règle n'est pas défait.
\set ON_ERROR_STOP 0
\echo 'attendu : 247-revenir refuse (les erreurs qui suivent sont voulues)'
begin;
\ir ../scripts/247-revenir.sql
rollback;
\set ON_ERROR_STOP 1
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.regrouper_par_regle(uuid, text)') is not null, true, '10 : 247-revenir a refusé : rien n''est retiré');
end $$;

-- ------------------------------------------------------------------ 10 : retour arrière (par le script)
\ir ../scripts/247-revenir-regroupement.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select count(*)::int from avant247 v join public.lignes_facture l on l.id = v.id
     join public.articles_fournisseur a on a.id = v.fiche where a.fournisseur_id = pg_temp.id('F1') and l.article_fournisseur_id is distinct from v.fiche), 0,
     '10 : chaque ligne d''avant retrouve sa fiche d''origine');
  perform pg_temp.egal(pg_temp.listees('F1', 'jamais reliee'), 1, '10 : la fiche jamais reliée est de nouveau listée');
  perform pg_temp.egal((select count(*)::int from avant247 v join public.articles_fournisseur a on a.id = v.fiche
     where exists (select 1 from public.v_articles_rejetes_seulement x where x.article_fournisseur_id = v.fiche) and a.designation_normalisee like '%attente camion%' and a.fournisseur_id = pg_temp.id('F1')), 0,
     '10 : les fiches vidées sont de nouveau listées');
  perform pg_temp.egal((select count(*)::int from public.achats_regroupements_fiches where regle_id = pg_temp.id('F1:regle') and defait_le is null), 0, '10 : tout est marqué défait');
  perform pg_temp.egal((select count(*) > 0 and bool_and(defait_le is null) from public.achats_regroupements_fiches where regle_id is null), true, '10 : le regroupement de 244 n''est pas défait');
  perform pg_temp.egal(pg_temp.art('mo1'), pg_temp.art('mo2'), '10 : le mortier reste regroupé');
  perform pg_temp.egal(public.retirer_regle_fiche(pg_temp.id('F1:regle'), 'migration'), false, 'erreur : retirer une règle déjà retirée : faux');
  perform pg_temp.doit_echouer(format('select public.regrouper_par_regle(%L, ''migration'')', pg_temp.id('F1:regle')), 'regle_archivee');
  perform pg_temp.egal(pg_temp.choix('F1', null, 'Temps d''attente camion (bon 777777)', 'h'), '-|Temps d''attente camion (bon 777777)|h', '10 : règle retirée : une ligne neuve ne va plus sur la fiche unique');
end $$;
