-- 244 : regrouper les fiches article d'un même produit nées d'un numéro de bon rangé en référence. Données INVENTÉES seulement (« Fournisseur Béton », exemples à 100 €).
-- Chaque message commence par son critère (recette du lot B) : 6 à 10 et B11 à B21.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create temp table p244 (nom text primary key, id uuid);
grant select, insert, update on p244 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p244 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p244 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.lg(p_ref text, p_des text, p_ht numeric default 100, p_unite text default 'm3') returns jsonb language sql as $$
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
-- arrive(nom, fournisseur, lignes) : voie n8n ; les bons de la facture sont les références des lignes qui commencent par « 8 ».
create or replace function pg_temp.arrive(p_nom text, p_four text, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
  v_siren text := (select siren from public.fournisseurs where id = pg_temp.id(p_four));
  v_bons jsonb := (select coalesce(jsonb_agg(distinct jsonb_build_object('numero', x ->> 'reference_fournisseur')), '[]'::jsonb) from jsonb_array_elements(p_lignes) x where x ->> 'reference_fournisseur' like '8%');
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 90 + (select count(*)::int from p244), 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', v_siren), 'bons', v_bons))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  perform pg_temp.passe();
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

-- ------------------------------------------------------------------ 10 : un espace vide
select pg_temp.devant('espace-d');
do $$ begin
  perform pg_temp.egal(public.regrouper_fiches_prouvees('migration') ->> 'lignes_deplacees', '0', '10 : espace vide : zéro ligne déplacée');
  perform pg_temp.egal(pg_temp.journal_n(), 0, '10 : zéro journal');
end $$;

-- ------------------------------------------------------------------ La base d'avant 243 : des fiches nées d'un numéro de bon
\ir ../scripts/243-revenir.sql
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.chantier();
select pg_temp.fournisseur('F1', '2441001');
-- 9 : le même béton sous 10 numéros de bons (un à un prix double : B13), et trois autres dosages.
do $$ declare i int; begin
  for i in 1 .. 10 loop
    perform pg_temp.arrive('b' || i, 'F1', jsonb_build_array(pg_temp.lg((810000 + i)::text, 'Béton C25', case when i = 10 then 210 else 100 end)));
  end loop;
  perform pg_temp.accepter('b2', 'F1');
end $$;
select pg_temp.arrive('d1', 'F1', jsonb_build_array(pg_temp.lg('820001', 'Béton C30', 110)));
select pg_temp.arrive('d2', 'F1', jsonb_build_array(pg_temp.lg('820002', 'Béton C35', 120)));
select pg_temp.arrive('d3', 'F1', jsonb_build_array(pg_temp.lg('820003', 'Béton C40', 130)));
-- B16 : une fiche « bon » qui contient du béton et la pompe.
select pg_temp.arrive('m1', 'F1', jsonb_build_array(pg_temp.lg('830001', 'Béton C25'), pg_temp.lg('830001', 'Pompe', 150, 'u')));
-- 8 : une fiche rangée dans un autre article interne, une fiche à la suggestion refusée, une ligne corrigée, une ligne d'une facture refusée.
select pg_temp.arrive('g1', 'F1', jsonb_build_array(pg_temp.lg('840001', 'Gravier')));
select pg_temp.arrive('g2', 'F1', jsonb_build_array(pg_temp.lg('840002', 'Gravier')));
select pg_temp.arrive('g3', 'F1', jsonb_build_array(pg_temp.lg('840003', 'Gravier')));
select pg_temp.arrive('g4', 'F1', jsonb_build_array(pg_temp.lg('840004', 'Gravier')));
select pg_temp.arrive('g5', 'F1', jsonb_build_array(pg_temp.lg('840005', 'Gravier'), pg_temp.lg('840005', 'Gravier', 101)));
select pg_temp.arrive('g6', 'F1', jsonb_build_array(pg_temp.lg('840006', 'Gravier')));
do $$ declare v_x uuid; v_y uuid; begin
  v_x := public.creer_article_reference('Gravier interne X', 'm3', 'alice@exemple.test');
  v_y := public.creer_article_reference('Gravier interne Y', 'm3', 'alice@exemple.test');
  perform public.valider_rapprochement(pg_temp.art('g1'), v_x, 1, 'alice@exemple.test');
  perform public.valider_rapprochement(pg_temp.art('g2'), v_y, 1, 'alice@exemple.test');
  perform public.suggerer_rapprochement(pg_temp.art('g3'), v_x, 1, 'alice@exemple.test');
  perform public.refuser_suggestion(pg_temp.art('g3'), 'alice@exemple.test');
  perform pg_temp.accepter('g5', 'F1');
  perform public.corriger_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('g5') and "position" = 2), 'ligne_quantite', '2', false, 'erreur_de_lecture', 'alice@exemple.test');
  perform public.decider_facture(pg_temp.id('g6'), 'refuser', null, null, 'refus du test', null, 'alice@exemple.test', null);
end $$;
-- B12, B19 : « à regarder » (des références différentes, sans preuve).
select pg_temp.arrive('r1', 'F1', jsonb_build_array(pg_temp.lg('MOR-1', 'Mortier')));
select pg_temp.arrive('r2', 'F1', jsonb_build_array(pg_temp.lg('MOR-2', 'Mortier', 140)));
-- B18 : une fiche « vraie référence » n'entre dans aucun groupe.
select pg_temp.arrive('v1', 'F1', jsonb_build_array(pg_temp.lg('850001', 'Adjuvant')));
select pg_temp.arrive('v2', 'F1', jsonb_build_array(pg_temp.lg('850002', 'Adjuvant')));
reset role;
select pg_temp.devant('espace-a');
select public.declarer_vraie_reference(pg_temp.id('F1'), '850001', 'migration');
do $$ begin
  perform pg_temp.egal((select count(distinct a.id)::int from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('F1') and a.designation = 'Béton C25'), 11, 'préparation : 11 fiches « Béton C25 »');
  perform pg_temp.egal(pg_temp.art('m1', 2), pg_temp.art('m1', 1), 'préparation : la pompe est sur la même fiche que le béton');
end $$;

create temp table photo244 (cle text primary key, p text);
insert into photo244 values ('avant', pg_temp.photo());
\ir ../migrations/243_reference_bon_ou_plaque.sql
\ir ../migrations/244_regrouper_fiches_meme_article.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.photo(), (select p from photo244 where cle = 'avant'), 'B11 : l''installation seule ne regroupe rien');
  perform pg_temp.egal(pg_temp.journal_n(), 0, 'B11 : zéro journal');
end $$;

-- L'essai à blanc (lecture, puis copie) ne garde rien.
\set espace espace-a
\echo 'essai 244 lecture'
\ir ../scripts/244-essai.sql
\set copie oui
\echo 'essai 244 copie'
\ir ../scripts/244-essai.sql
\set copie non
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(pg_temp.photo(), (select p from photo244 where cle = 'avant'), 'B11 : l''essai à blanc ne garde rien');
  perform pg_temp.egal(pg_temp.journal_n(), 0, 'B11 : l''essai à blanc ne journalise rien');
end $$;

-- Les fonctions sont au propriétaire.
do $$ declare r text; f text; begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach f in array array['public.regrouper_fiches_prouvees(text)', 'public.regrouper_groupe_fiches(uuid, text, text, text)', 'public.regrouper_un_groupe(uuid, text, text, text, text)',
                             'public.defaire_regroupement_fiches(uuid, text, boolean)', 'public.regroupement_groupes(uuid, text, text)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'B11 : réservé au propriétaire : ' || f || ' / ' || r);
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ Regrouper tous les groupes prouvés
create temp table avant244 as select l.id, l.article_fournisseur_id as fiche from public.lignes_facture l where l.article_fournisseur_id is not null;
\ir ../scripts/244-regrouper.sql
select pg_temp.devant('espace-a');
do $$
declare v_g uuid; v_m uuid;
begin
  v_g := pg_temp.art('b1');
  perform pg_temp.egal((select count(distinct pg_temp.art('b' || i))::int from generate_series(1, 10) i), 1, '9 : 10 fiches du même béton sous 10 numéros de bons = une seule');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = v_g), null::text, '9 : la fiche gardée (la plus ancienne) n''a plus de référence');
  perform pg_temp.egal((select count(distinct x)::int from unnest(array[pg_temp.art('d1'), pg_temp.art('d2'), pg_temp.art('d3'), v_g]) x), 4, '9 : les trois autres dosages ne bougent pas');
  perform pg_temp.egal(pg_temp.art('b10'), v_g, 'B13 : un prix double est regroupé quand même');
  perform pg_temp.egal(pg_temp.art('b2'), v_g, 'B21 : la ligne d''une facture acceptée est déplacée');
  perform pg_temp.egal((select count(*) || '/' || sum(montant_ht) from public.lignes_facture where article_fournisseur_id is not null),
                       split_part((select p from photo244 where cle = 'avant'), '#', 3), '6 : mêmes lignes, même somme HT au centime');
  perform pg_temp.egal(pg_temp.art('m1', 1), v_g, 'B16 : le béton de la fiche mêlée rejoint le béton');
  perform pg_temp.egal((select a.designation || '/' || a.unite_normalisee || '/' || coalesce(a.reference, '-') from public.articles_fournisseur a where a.id = pg_temp.art('m1', 2)),
                       'Pompe/u/-', 'B16 : la pompe va sur la fiche de la pompe');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id join avant244 v on v.id = l.id
    where l.article_fournisseur_id <> v.fiche and (l.designation_normalisee is distinct from a.designation_normalisee or l.unite_normalisee is distinct from a.unite_normalisee)), 0,
    'B16 : aucune ligne déplacée sur une fiche d''une autre désignation ou unité');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('d1')), null::text, 'B17 : une fiche seule « numéro de bon » perd sa référence');
  -- 8 : les laissées de côté.
  v_m := pg_temp.art('g1');
  perform pg_temp.egal(pg_temp.art('g4'), v_m, '8 : une fiche libre rejoint la fiche gardée');
  perform pg_temp.egal(pg_temp.art('g2') <> v_m, true, '8 : la fiche rangée dans un AUTRE article interne ne bouge pas');
  perform pg_temp.egal(pg_temp.art('g3') <> v_m, true, '8 : la fiche à la suggestion refusée ne bouge pas');
  perform pg_temp.egal(pg_temp.art('g5', 1), v_m, '8 : la ligne non corrigée bouge');
  perform pg_temp.egal(pg_temp.art('g5', 2) <> v_m, true, '8 : la ligne corrigée par une personne reste');
  perform pg_temp.egal(pg_temp.art('g6') <> v_m, true, '8 : la ligne d''une facture refusée reste');
  perform pg_temp.egal((select count(*)::int from public.regroupement_groupes() where role = 'laissee' and raison in ('autre_article_interne', 'suggestion_refusee')), 2, '8 : listées avec la raison');
  perform pg_temp.egal((select article_reference_id is not null from public.rapprochements_articles where article_fournisseur_id = v_m), true, '8 : la fiche gardée garde son article interne');
  -- B12, B18
  perform pg_temp.egal(pg_temp.art('r1') <> pg_temp.art('r2'), true, 'B12 : un groupe « à regarder » ne bouge pas avec « tous les prouvés »');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('v1')), '850001', 'B18 : la fiche « vraie référence » garde sa référence et ses lignes');
  perform pg_temp.egal((select count(*)::int from public.regroupement_groupes() where fiche_id = pg_temp.art('v1') and role <> 'laissee'), 0, 'B18 : elle n''entre dans aucun groupe');
  -- B14 : les fiches vidées.
  perform pg_temp.egal((select count(*)::int from public.v_articles_rejetes_seulement v join avant244 a on a.fiche = v.article_fournisseur_id
    where not exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = v.article_fournisseur_id)) > 0, true, 'B14 : les fiches vidées sont cachées de la liste');
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur a join public.achats_regroupements_fiches j on j.fiche_origine_id = a.id
    where not exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = a.id)
      and not exists (select 1 from public.v_articles_rejetes_seulement v where v.article_fournisseur_id = a.id)), 0, 'B14 : toutes');
  perform pg_temp.egal((select count(*)::int from public.articles_a_trier_nature() t where not exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = t.article_fournisseur_id)), 0,
    'B14 : aucune fiche sans ligne à trier');
  perform pg_temp.egal((select count(*)::int from public.articles_a_suggerer() t where not exists (select 1 from public.lignes_facture l where l.article_fournisseur_id = t.article_fournisseur_id)), 0,
    'B14 : aucune fiche sans ligne à proposer à l''IA');
  -- Rejouer le geste ne fait plus rien.
  perform pg_temp.egal(public.regrouper_fiches_prouvees('migration') ->> 'lignes_deplacees', '0', '10 : une seconde fois : zéro ligne');
  perform pg_temp.doit_echouer('update public.achats_regroupements_fiches set genre = ''ligne'' where genre = ''reference''', 'ajout_seul');
end $$;

-- B12, B19 : « ce groupe-là ».
do $$
declare v_avant uuid := pg_temp.art('r1'); v jsonb;
begin
  v := public.regrouper_groupe_fiches(pg_temp.id('F1'), public.normaliser_texte('Mortier'), public.normaliser_unite('m3'), 'migration');
  perform pg_temp.garder('groupe:mortier', (v ->> 'groupe')::uuid);
  perform pg_temp.egal(pg_temp.art('r2'), v_avant, 'B12 : un groupe « à regarder » se regroupe en le nommant');
  perform pg_temp.egal((select count(*)::int from public.achats_bons_cites where origine = 'proprietaire' and defait_le is null), 2, 'B19 : chaque référence est écartée pour ce fournisseur');
end $$;
set role porte;
select pg_temp.devant('espace-a');
create temp table nb244 as select count(*) as n from public.articles_fournisseur;
grant select on nb244 to public;
select pg_temp.arrive('n1', 'F1', jsonb_build_array(pg_temp.lg('819999', 'Béton C25')));
select pg_temp.arrive('n2', 'F1', jsonb_build_array(pg_temp.lg('MOR-2', 'Mortier')));
do $$ begin
  perform pg_temp.egal(pg_temp.art('n1'), pg_temp.art('b1'), 'B15 : une ligne neuve retrouve la fiche gardée');
  perform pg_temp.egal(pg_temp.art('n2'), pg_temp.art('r1'), 'B19 : la même référence retrouve la fiche gardée');
  perform pg_temp.egal((select count(*) from public.articles_fournisseur), (select n from nb244), 'B15 : aucune fiche neuve');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ declare v jsonb; begin
  v := public.defaire_regroupement_fiches(pg_temp.id('groupe:mortier'), 'migration');
  perform pg_temp.egal(pg_temp.art('r1') <> pg_temp.art('r2'), true, 'B19 : après retour arrière, deux fiches de nouveau');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('r1')), 'MOR-1', 'B19 : la référence d''origine est rendue');
  perform pg_temp.egal((select count(*)::int from public.achats_bons_cites where origine = 'proprietaire' and defait_le is null), 0, 'B19 : les références ne sont plus écartées');
end $$;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('n3', 'F1', jsonb_build_array(pg_temp.lg('MOR-1', 'Mortier')));
do $$ begin perform pg_temp.egal(pg_temp.art('n3'), pg_temp.art('r1'), 'B19 : après retour arrière, la référence retrouve sa fiche d''origine'); end $$;
reset role;

-- ------------------------------------------------------------------ 7 : défaire tout
\set espace espace-a
\ir ../scripts/244-revenir-regroupement.sql
select pg_temp.devant('espace-a');
do $$ begin
  -- Les lignes arrivées depuis (n1, n2, n3) restent sur leur fiche : la comparaison porte sur les lignes d'avant.
  perform pg_temp.egal((select count(*)::int from avant244 v join public.lignes_facture l on l.id = v.id where l.article_fournisseur_id is distinct from v.fiche), 0, '7 : chaque ligne d''avant est rendue à sa fiche');
  perform pg_temp.egal((select reference from public.articles_fournisseur where id = pg_temp.art('b1')), '810001', '7 et B21 : la référence de la fiche gardée est rendue');
  perform pg_temp.egal(pg_temp.art('b2') <> pg_temp.art('b1'), true, 'B21 : la ligne acceptée est rendue');
  perform pg_temp.egal((select count(*)::int from public.achats_regroupements_fiches where defait_le is null), 0, '7 : tout est marqué défait');
end $$;

-- ------------------------------------------------------------------ B20, B21 : un retour arrière ne force rien ; une ligne contestée ne bouge pas
\ir ../scripts/243-revenir.sql
set role porte;
select pg_temp.devant('espace-b');
select pg_temp.chantier();
select pg_temp.fournisseur('F9', '2441009');
select pg_temp.arrive('s1', 'F9', jsonb_build_array(pg_temp.lg('860001', 'Sable')));
select pg_temp.arrive('s2', 'F9', jsonb_build_array(pg_temp.lg('860002', 'Sable')));
select pg_temp.arrive('s3', 'F9', jsonb_build_array(pg_temp.lg('860003', 'Sable')));
select pg_temp.arrive('c1', 'F9', jsonb_build_array(pg_temp.lg('870001', 'Ciment')));
select pg_temp.arrive('c2', 'F9', jsonb_build_array(pg_temp.lg('870002', 'Ciment', 120)));
-- Treillis : une hausse décidée, un prix négocié et une ligne contestée.
select pg_temp.arrive('t1', 'F9', jsonb_build_array(pg_temp.lg('TR-9', 'Treillis', 100, 'u')));
select pg_temp.arrive('t2', 'F9', jsonb_build_array(pg_temp.lg('TR-9', 'Treillis', 120, 'u')));
select pg_temp.arrive('t3', 'F9', jsonb_build_array(pg_temp.lg('880001', 'Treillis', 100, 'u')));
do $$ declare h record; v_a uuid := pg_temp.art('t1'); begin
  perform pg_temp.accepter('t1', 'F9'); perform pg_temp.accepter('t2', 'F9');
  select e.date_dernier, e.prix_dernier into h from public.v_hausses_etat e where e.article_fournisseur_id = v_a;
  perform public.decider_hausse(v_a, 'acceptee', h.date_dernier, h.prix_dernier, 'alice@exemple.test');
  perform pg_temp.arrive('t4', 'F9', jsonb_build_array(pg_temp.lg('TR-9', 'Treillis', 140, 'u')));
  perform pg_temp.accepter('t4', 'F9');
  perform public.mettre_a_negocier_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('t4')), 140, 'alice@exemple.test');
  perform public.noter_resultat_decision((select id from public.decisions_hausses where article_fournisseur_id = v_a and archive_le is null), 'obtenu', 100, current_date + 365, null, 'alice@exemple.test');
  perform pg_temp.arrive('t5', 'F9', jsonb_build_array(pg_temp.lg('TR-9', 'Treillis', 150, 'u')));
  perform public.contester_prix_ligne((select id from public.lignes_facture where facture_id = pg_temp.id('t5')), 150, 'alice@exemple.test');
end $$;
reset role;
\ir ../migrations/243_reference_bon_ou_plaque.sql
select pg_temp.devant('espace-b');
create temp table t244 as select pg_temp.art('t5') as contestee, pg_temp.art('t3') as libre, pg_temp.art('s2') as s2;
do $$ declare v jsonb; begin
  perform public.regrouper_fiches_prouvees('migration');
  perform pg_temp.egal(pg_temp.art('t5'), (select contestee from t244), 'B21 : la ligne contestée ne bouge pas');
  perform pg_temp.egal((select count(*)::int from public.regroupement_groupes() where fiche_id = (select contestee from t244) and role = 'laissee' and raison = 'decision'), 1,
    '8 : la fiche qui porte une décision est listée');
  perform pg_temp.egal(pg_temp.art('s2'), pg_temp.art('s1'), 'B20 : préparation : le sable est regroupé');
  perform pg_temp.egal(pg_temp.art('c2'), pg_temp.art('c1'), 'B20 : préparation : le ciment est regroupé');
end $$;
-- Après : une ligne du sable est relue ; une décision est prise sur le ciment regroupé.
set role porte;
select pg_temp.devant('espace-b');
do $$ declare v_role text := current_user; h record; begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(pg_temp.id('s2'), jsonb_build_array(pg_temp.lg('860002', 'Sable', 102)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.passe();
  perform pg_temp.accepter('c1', 'F9'); perform pg_temp.accepter('c2', 'F9');
  select e.article_fournisseur_id as a, e.date_dernier, e.prix_dernier into h from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.art('c1');
  perform public.decider_hausse(h.a, 'a_negocier', h.date_dernier, h.prix_dernier, 'alice@exemple.test');
end $$;
reset role;
select pg_temp.devant('espace-b');
do $$
declare v jsonb; v_c uuid := pg_temp.art('c1');
begin
  v := public.defaire_regroupement_fiches(null, 'migration');
  perform pg_temp.egal(jsonb_array_length(v -> 'arretes'), 1, 'B20 : décision prise depuis : le retour de ce groupe s''arrête et le dit');
  perform pg_temp.egal(pg_temp.art('c2'), v_c, 'B20 : rien n''est forcé sur ce groupe');
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'laisses') x where x ->> 'raison' = 'ligne_relue'), 1, 'B20 : la ligne relue est laissée et listée');
  perform pg_temp.egal(pg_temp.art('s3') <> pg_temp.art('s1'), true, 'B20 : le reste est rendu');
  v := public.defaire_regroupement_fiches(null, 'migration', true);
  perform pg_temp.egal(pg_temp.art('c2') <> v_c, true, 'B20 : avec « vrai » explicite, le groupe est défait');
end $$;

-- ------------------------------------------------------------------ Le retour arrière de la migration, puis son rejeu
\ir ../scripts/244-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.regrouper_fiches_prouvees(text)') is null, true, 'B11 : 244-revenir retire le geste');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_articles_rejetes_seulement'), 'regroupements'), 0, 'B11 : la vue reprend le texte de 114');
end $$;
\ir ../migrations/244_regrouper_fiches_meme_article.sql
