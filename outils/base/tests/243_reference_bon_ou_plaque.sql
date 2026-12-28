-- 243 : un numéro de bon de livraison ou une plaque de camion rangé en référence n'est pas une référence. Données INVENTÉES seulement (« Fournisseur Béton », exemples à 100 €).
-- Chaque message commence par son critère : 1 à 4 et 10 (spec, recette), A6 à A18 (brief, lot A). Les critères 5 (tests de 073 et de 150) sont ces fichiers eux-mêmes.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create temp table p243 (nom text primary key, id uuid);
grant select, insert, update on p243 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p243 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p243 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.lg(p_ref text, p_des text, p_ht numeric default 100, p_unite text default 'm3') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', 1, 'unite', p_unite, 'prix_unitaire_ht', p_ht, 'montant_ht', p_ht, 'taux_tva', 20) $$;
create or replace function pg_temp.bons(variadic p text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('type', 'BL', 'numero', x)), '[]'::jsonb) from unnest(p) x $$;
-- Un fournisseur avec son agence (nom gardé) : « <nom> » = le fournisseur, « <nom>:ag » = l'agence.
create or replace function pg_temp.fournisseur(p_nom text, p_debut text) returns uuid language plpgsql as $$
declare v_s text := pg_temp.siren(p_debut); v record;
begin
  select * into v from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur ' || p_nom, 'Agence ' || p_nom, 'Ville', 'alice@exemple.test');
  perform pg_temp.garder(p_nom || ':ag', v.agence_id);
  return pg_temp.garder(p_nom, v.entreprise_id);
end $$;
create or replace function pg_temp.siren_de(p_four text) returns text language sql as $$ select siren from public.fournisseurs where id = pg_temp.id(p_four) $$;
-- La passe de la routine de lecture (rôle porte) : elle relie les lignes que n8n et le robot de lecture n'ont pas le droit de relier.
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
-- arrive(nom, siren, bons, lignes) : la voie n8n (vue factures puis remplacer_lignes_facture, puis la passe).
create or replace function pg_temp.arrive(p_nom text, p_siren text, p_bons jsonb, p_lignes jsonb, p_passe boolean default true) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 30 + (select count(*)::int from p243), 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', p_siren), 'bons', p_bons))
  returning id into v_f;
  if p_lignes is not null then perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n'); end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  if p_passe then perform pg_temp.passe(); end if;
  return pg_temp.garder(p_nom, v_f);
end $$;
-- La fiche de la ligne n de la facture, sa référence et la référence lue de la ligne.
create or replace function pg_temp.art(p_f text, p_n int default 1) returns uuid language sql as $$
  select article_fournisseur_id from public.lignes_facture where facture_id = pg_temp.id(p_f) and "position" = p_n $$;
create or replace function pg_temp.fiche(p_f text, p_n int default 1) returns text language sql as $$
  select coalesce(a.reference, '-') || '|' || a.designation || '|' || coalesce(l.reference_fournisseur, '-')
    from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id where l.facture_id = pg_temp.id(p_f) and l."position" = p_n $$;
create or replace function pg_temp.ru(p_four text, p_ref text) returns text language sql as $$
  select coalesce(public.reference_utile(pg_temp.id(p_four), p_ref, 'x'), '-') $$;
create or replace function pg_temp.nb_cites(p_cle text) returns int language sql as $$
  select count(*)::int from public.achats_bons_cites where cle = p_cle $$;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select public.preparer_espace('espace-c');
select public.preparer_espace('espace-d');

-- ------------------------------------------------------------------ A12 et A11 : la règle d'avant, une base déjà remplie, puis l'installation
\ir ../scripts/243-revenir.sql
create temp table d243 (cle text primary key, def text);
insert into d243 select 'revenir', prosrc from pg_proc where oid = 'public.reference_utile(uuid, text, text)'::regprocedure;
\ir ../migrations/073_references_fourre_tout.sql
do $$ begin
  perform pg_temp.egal((select prosrc from pg_proc where oid = 'public.reference_utile(uuid, text, text)'::regprocedure), (select def from d243 where cle = 'revenir'),
    'A12 : après le retour arrière, reference_utile est celle de 073, mot pour mot');
end $$;
-- Les bons ne sont pas notés pendant le remplissage : la base est celle d'avant 243.
alter table public.factures_scans disable trigger zz_factures_scans_bons_cites;
set role porte;
select pg_temp.devant('espace-c');
select pg_temp.fournisseur('C1', '2430001');
select pg_temp.fournisseur('C2', '2430002');
select pg_temp.arrive('c-1', pg_temp.siren_de('C1'), pg_temp.bons('800001', '800002'), jsonb_build_array(pg_temp.lg('800001', 'Béton C25'), pg_temp.lg('800002', 'Béton C25', 130)));
select pg_temp.arrive('c-2', pg_temp.siren_de('C1'), pg_temp.bons('800003'), jsonb_build_array(pg_temp.lg('800003', 'Béton C25', 160)));
select pg_temp.arrive('c-3', pg_temp.siren_de('C2'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('ZZ-900AA', 'Voyage', 100, 'u')));
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur where fournisseur_id = pg_temp.id('C1')), 3, 'A11 : avant : une fiche par numéro de bon');
  perform public.decider_facture(pg_temp.id('c-1'), 'accepter', pg_temp.id('C1:ag'), public.creer_chantier('Chantier C', null, null, null, 1000, 'en_cours', null, null, 'alice@exemple.test'), null, null, 'alice@exemple.test', null);
end $$;
reset role;
select pg_temp.devant('espace-c');
create or replace function pg_temp.photo() returns text language sql as $$
  select concat_ws('#',
    (select string_agg(ligne_id || ':' || article_fournisseur_id || ':' || coalesce(archive_le::text, '-'), ',' order by ligne_id, article_fournisseur_id, archive_le) from public.lignes_facture_articles),
    (select string_agg(id || ':' || coalesce(reference, '-') || ':' || designation || ':' || modifie_le, ',' order by id) from public.articles_fournisseur),
    (select count(*) from public.journal_modifications where table_nom in ('articles_fournisseur', 'lignes_facture', 'lignes_facture_articles', 'fournisseurs') and apres ->> 'imprime_des_plaques' is null),
    (select string_agg(e.article_fournisseur_id || ':' || e.en_hausse || ':' || e.prix_dernier, ',' order by e.article_fournisseur_id) from public.v_hausses_etat e)) $$;
create temp table photo243 as select pg_temp.photo() as p;
-- L'essai à blanc AVANT l'installation (la table des bons n'est pas encore remplie, la règle est celle de 073).
\set espace espace-c
\echo 'essai à blanc avant installation'
\ir ../scripts/243-essai.sql
select pg_temp.devant('espace-c');
do $$ begin perform pg_temp.egal(pg_temp.nb_cites('800001'), 0, 'A11 : rien de noté avant l''installation'); end $$;
\ir ../migrations/243_reference_bon_ou_plaque.sql
select pg_temp.devant('espace-c');
do $$ begin
  perform pg_temp.egal(pg_temp.photo(), (select p from photo243), 'A11 : l''installation ne change aucun lien, aucune fiche, aucun journal de fiche, aucune hausse');
  perform pg_temp.egal((select string_agg(cle, ',' order by cle) from public.achats_bons_cites), '800001,800002,800003', 'A11 : les bons déjà en base sont notés');
  perform pg_temp.egal(pg_temp.ru('C1', '800001'), '-', 'A11 : après l''installation, la règle s''applique');
end $$;
\ir ../migrations/243_reference_bon_ou_plaque.sql
select pg_temp.devant('espace-c');
do $$ begin perform pg_temp.egal((select count(*)::int from public.achats_bons_cites), 3, 'A11 : rejouable, rien de noté deux fois'); end $$;
-- La suite d'une base déjà remplie : la livraison suivante rejoint la fiche de sa désignation.
set role porte;
select pg_temp.devant('espace-c');
select pg_temp.arrive('c-4', pg_temp.siren_de('C1'), pg_temp.bons('800004'), jsonb_build_array(pg_temp.lg('800004', 'Béton C25')));
do $$ begin perform pg_temp.egal(pg_temp.fiche('c-4'), '-|Béton C25|800004', '1 : base déjà remplie, la ligne neuve va sur la fiche de la désignation'); end $$;
reset role;
-- L'essai à blanc APRÈS, avec les hausses (copie) : il se joue et ne garde rien.
select pg_temp.devant('espace-c');
truncate photo243;
insert into photo243 select pg_temp.photo();
\set plaques :p
select id::text as p from p243 where nom = 'C2' \gset
\set plaques :p
\set copie oui
\ir ../scripts/243-essai.sql
\set copie non
\set plaques ''
select pg_temp.devant('espace-c');
do $$ begin
  perform pg_temp.egal(pg_temp.photo(), (select p from photo243), 'D5 : l''essai à blanc, hausses comprises, ne garde rien');
  perform pg_temp.egal((select imprime_des_plaques from public.fournisseurs where id = pg_temp.id('C2')), false, 'D5 : les plaques allumées pour l''essai sont éteintes');
end $$;

-- ------------------------------------------------------------------ 10 : un espace sans bon, rien ne change
set role porte;
select pg_temp.devant('espace-d');
select pg_temp.fournisseur('D1', '2430003');
select pg_temp.arrive('d-1', pg_temp.siren_de('D1'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('800001', 'Sable')));
do $$ begin
  perform pg_temp.egal(pg_temp.fiche('d-1'), '800001|Sable|800001', '10 : sans bon dans l''espace, la référence compte comme avant (le bon d''un autre espace n''écarte rien : A7)');
  perform pg_temp.egal((select count(*)::int from public.achats_bons_cites), 0, '10 : aucun bon noté');
end $$;

-- ------------------------------------------------------------------ 1, 2, 3, A6, A7, A10 (n8n)
select pg_temp.devant('espace-a');
select pg_temp.fournisseur('F1', '2431001');
select pg_temp.fournisseur('F2', '2431002');
select pg_temp.fournisseur('F3', '2431003');
select pg_temp.arrive('a-1', pg_temp.siren_de('F1'), pg_temp.bons('700101', 'BL-700 102'),
  jsonb_build_array(pg_temp.lg('700101', 'Béton C25'), pg_temp.lg('700102', 'Béton C25'), pg_temp.lg('BL700102', 'Béton C25'), pg_temp.lg('700101', 'Béton C30'), pg_temp.lg('123', 'Gravier')));
select pg_temp.arrive('a-2', pg_temp.siren_de('F1'), pg_temp.bons('700103', '123'), jsonb_build_array(pg_temp.lg('700103', 'Béton C25'), pg_temp.lg('123', 'Gravier'), pg_temp.lg('700101', 'Béton C25')));
do $$ begin
  perform pg_temp.egal(pg_temp.fiche('a-1', 1), '-|Béton C25|700101', '1 et 2 : la ligne au numéro de son bon va sur la fiche de sa désignation et garde sa référence lue');
  perform pg_temp.egal(pg_temp.art('a-1', 3), pg_temp.art('a-1', 1), '1 : le numéro comparé sans tirets ni espaces (A10, voie n8n : noté avant le lien)');
  perform pg_temp.egal(pg_temp.art('a-2', 1), pg_temp.art('a-1', 1), '1 : une seule fiche d''une facture à l''autre');
  perform pg_temp.egal(pg_temp.art('a-2', 3), pg_temp.art('a-1', 1), '1 : le bon d''une AUTRE facture du même fournisseur compte aussi');
  perform pg_temp.egal(pg_temp.fiche('a-1', 4), '-|Béton C30|700101', '3 : deux désignations différentes ne se réunissent pas');
  perform pg_temp.egal(pg_temp.fiche('a-2', 2), '123|Gravier|123', 'A6 : un numéro de bon de moins de 4 caractères n''écarte rien');
  perform pg_temp.egal(pg_temp.nb_cites('123'), 0, 'A6 : il n''est pas noté');
end $$;
select pg_temp.arrive('a-3', pg_temp.siren_de('F2'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('700101', 'Tube', 100, 'u')));
do $$ begin perform pg_temp.egal(pg_temp.fiche('a-3'), '700101|Tube|700101', 'A7 : le bon d''un AUTRE fournisseur n''écarte rien'); end $$;

-- ------------------------------------------------------------------ 4 : les plaques
select pg_temp.arrive('a-4', pg_temp.siren_de('F3'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('AB-123-CD', 'Béton pompé')));
do $$ begin
  perform pg_temp.egal(pg_temp.fiche('a-4'), 'AB-123-CD|Béton pompé|AB-123-CD', '4 : une plaque chez un fournisseur non déclaré reste une référence');
  perform pg_temp.doit_echouer(format('select public.regler_fournisseur_a_plaques(%L, true, ''x'')', pg_temp.id('F3')), null);
  perform pg_temp.doit_echouer(format('update public.fournisseurs set imprime_des_plaques = true where id = %L', pg_temp.id('F3')), 'cle_metier_figee');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal(public.regler_fournisseur_a_plaques(pg_temp.id('F3'), true, 'migration'), true, '4 : le propriétaire allume');
  perform pg_temp.egal(public.regler_fournisseur_a_plaques(pg_temp.id('F3'), true, 'migration'), false, '4 : déjà allumé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = pg_temp.id('F3') and apres ->> 'motif' = 'plaques'), 1, '4 : le geste est au journal');
end $$;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('a-5', pg_temp.siren_de('F3'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('EF456GH', 'Béton pompé'), pg_temp.lg('AB1234CD', 'Béton pompé 2')));
do $$ begin
  perform pg_temp.egal(pg_temp.fiche('a-5', 1), '-|Béton pompé|EF456GH', '4 : chez un fournisseur déclaré, la plaque ne compte plus');
  perform pg_temp.egal(pg_temp.fiche('a-5', 2), 'AB1234CD|Béton pompé 2|AB1234CD', '4 : une autre forme reste une référence');
  perform pg_temp.egal(pg_temp.ru('F1', 'EF-456-GH'), 'EF456GH', '4 : déclaré pour SON fournisseur seulement');
end $$;

-- ------------------------------------------------------------------ A8 et A15 : la « vraie référence »
select pg_temp.arrive('a-6', pg_temp.siren_de('F1'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('888002', 'Adjuvant'), pg_temp.lg('888003', 'Fibre'), pg_temp.lg('888004', 'Colorant')));
reset role;
select pg_temp.devant('espace-a');
select public.declarer_vraie_reference(pg_temp.id('F1'), '888002', 'migration');
select set_config('app.utilisateur', 'migration', false);
update public.articles_fournisseur set laisse_tel_quel = true where id = pg_temp.art('a-6', 3);
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('a-7', pg_temp.siren_de('F1'), pg_temp.bons('888002', '888003', '888004'), jsonb_build_array(pg_temp.lg('888002', 'Adjuvant'), pg_temp.lg('888003', 'Fibre'), pg_temp.lg('888004', 'Colorant')));
do $$ begin
  perform pg_temp.egal(pg_temp.art('a-7', 1), pg_temp.art('a-6', 1), 'A8 : « vraie référence » garde sa référence malgré un bon de même numéro');
  perform pg_temp.egal(pg_temp.art('a-7', 3), pg_temp.art('a-6', 3), 'A8 : « laissée telle quelle » aussi');
  perform pg_temp.egal(pg_temp.fiche('a-7', 2), '-|Fibre|888003', 'A15 : sans protection, un vrai code égal à un bon est écarté (à tort)');
end $$;
reset role;
select pg_temp.devant('espace-a');
select public.declarer_vraie_reference(pg_temp.id('F1'), '888003', 'migration');
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('a-8', pg_temp.siren_de('F1'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('888003', 'Fibre')));
do $$ begin
  perform pg_temp.egal(pg_temp.art('a-7', 2), pg_temp.art('a-6', 2), 'A15 : declarer_vraie_reference : la fiche reprend ses lignes');
  perform pg_temp.egal(pg_temp.art('a-8'), pg_temp.art('a-6', 2), 'A15 : les lignes suivantes la retrouvent');
end $$;

-- ------------------------------------------------------------------ A13 : la même fiche à l'arrivée et après l'acceptation
select pg_temp.arrive('a-9', pg_temp.siren_de('F1'), pg_temp.bons('700109'), jsonb_build_array(pg_temp.lg('700109', 'Béton C25')));
-- SIREN lu inconnu : rien n'est relié à l'arrivée ; l'acceptation passe le fournisseur de l'agence choisie.
select pg_temp.arrive('a-10', pg_temp.siren('2439999'), pg_temp.bons('700110'), jsonb_build_array(pg_temp.lg('700110', 'Béton C25')));
do $$ declare v_ch uuid := public.creer_chantier('Chantier A', null, null, null, 1000, 'en_cours', null, null, 'alice@exemple.test'); begin
  perform pg_temp.egal(pg_temp.art('a-9'), pg_temp.art('a-1', 1), 'A13 : à l''arrivée');
  perform pg_temp.egal(pg_temp.art('a-10'), null::uuid, 'A13 : fournisseur inconnu : pas de fiche à l''arrivée');
  perform public.decider_facture(pg_temp.id('a-9'), 'accepter', pg_temp.id('F1:ag'), v_ch, null, null, 'alice@exemple.test', null);
  perform public.decider_facture(pg_temp.id('a-10'), 'accepter', pg_temp.id('F1:ag'), v_ch, null, null, 'alice@exemple.test', null);
  perform pg_temp.egal(pg_temp.art('a-9'), pg_temp.art('a-1', 1), 'A13 : la même après l''acceptation');
  perform pg_temp.egal(pg_temp.art('a-10'), pg_temp.art('a-1', 1), 'A13 : rattachée à l''acceptation, la référence « bon » est écartée chez le fournisseur de l''agence');
end $$;

-- ------------------------------------------------------------------ A9 : chaque appelant, sous le vrai rôle
do $$ begin
  perform pg_temp.egal(public.article_pour_ligne(pg_temp.id('F1'), '700101', 'Béton C25', 'm3', public.normaliser_texte('Béton C25'), public.normaliser_unite('m3'), 'alice@exemple.test', null),
    pg_temp.art('a-1', 1), 'A9 article_pour_ligne');
  perform pg_temp.egal((public.essayer_rattrapage_liens_arrivee() ->> 'lignes') is not null, true, 'A9 l''essai à blanc de 114');
  perform pg_temp.egal(public.cle_article_lu(pg_temp.id('F1'), '700101', 'Béton C25') like 'd:%', true, 'A9 cle_article_lu : la clé d''une référence « bon » est la désignation');
end $$;
-- Les vues « à blanc » (052, 066) et toute vue qui passe par la règle : chaque rôle qui peut la lire la lit.
reset role;
select pg_temp.devant('espace-a');
do $$
declare r text; v record; v_n int := 0; v_qui text := current_user;
begin
  foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    for v in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and has_table_privilege(r, c.oid, 'select')
               and pg_get_viewdef(c.oid) ~ 'reference_utile|cle_article_lu|habitudes_bl_de_facture|categories_de_facture' loop
      execute format('set role %I', r);
      begin
        execute format('select count(*) from public.%I', v.relname);
      exception when others then
        raise exception 'A9 : le rôle % ne lit plus la vue % (%)', r, v.relname, sqlerrm;
      end;
      execute format('set role %I', v_qui);
      v_n := v_n + 1;
    end loop;
    if has_function_privilege(r, 'public.reference_utile(uuid, text, text)', 'execute') then
      execute format('set role %I', r);
      perform pg_temp.egal(public.reference_utile(pg_temp.id('F1'), '700101', 'x'), null::text, 'A9 : reference_utile sous ' || r);
      execute format('set role %I', v_qui);
    end if;
  end loop;
  perform pg_temp.egal(v_n > 0, true, 'A9 : au moins une vue essayée');
  perform pg_temp.egal(pg_get_viewdef('public.v_lignes_prix_reference') ~ 'reference_utile' and pg_get_viewdef('public.v_avoirs_envisageables') ~ 'reference_utile', true,
    'A9 : les deux vues « à blanc » appellent bien la règle');
end $$;

-- ------------------------------------------------------------------ A14 : chaque rôle qui insère un scan ; sans droit, le scan est écrit quand même
do $$ begin
  perform pg_temp.egal((select count(*)::int from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers']) r
    where has_any_column_privilege(r, 'public.factures_scans', 'insert') and not has_column_privilege(r, 'public.achats_bons_cites', 'cle', 'insert')), 0,
    'A14 : tout rôle qui insère un scan peut noter ses bons');
end $$;
-- A14 (relecture) : personne d'autre que le propriétaire ne dit « cette référence n'en est pas une » (origine « proprietaire »), ni n'écrit une ligne déjà défaite.
do $$
declare r text; v_q text; v_qui text := current_user; v_refus boolean; v_four uuid := pg_temp.id('F1');
begin
  foreach r in array array['porte', 'robot_reflets', 'robot_lecture'] loop
    foreach v_q in array array[
      format('insert into public.achats_bons_cites (origine, fournisseur_id, numero, cle) values (''proprietaire'', %L, ''FAUX1'', ''FAUX1'')', v_four),
      'insert into public.achats_bons_cites (facture_id, numero, cle, defait_le) values (gen_random_uuid(), ''FAUX2'', ''FAUX2'', now())'] loop
      execute format('set role %I', r);
      v_refus := false;
      begin
        execute v_q;
      exception when insufficient_privilege then v_refus := true;
      end;
      execute format('set role %I', v_qui);
      perform pg_temp.egal(v_refus, true, 'A14 : écriture refusée sous ' || r);
    end loop;
  end loop;
end $$;
-- porte (dépôt à la main puis lecture, rôle robot_lecture) : A10. La porte n'écrit que le fichier ; le robot de lecture écrit l'analyse.
set role porte;
select pg_temp.devant('espace-a');
do $$
declare v_o record; v_ref text := gen_random_uuid() || '/' || gen_random_uuid();
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  values ('courriel:courrier', v_ref, 'courrier/' || v_ref, 'depot-243.pdf', 'lecture non branchée') returning id, facture_id into v_o;
  perform pg_temp.garder('a-depot', v_o.facture_id);
  perform pg_temp.garder('a-depot:scan', v_o.id);
end $$;
reset role;
set role robot_lecture;
select pg_temp.devant('espace-a');
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
do $$
declare v_f uuid := pg_temp.id('a-depot');
begin
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('lecture:courrier', pg_temp.id('a-depot:scan') || '/1', v_f, (select fichier_path from public.factures_scans where id = pg_temp.id('a-depot:scan')), 'depot-243.pdf', 'Fournisseur', 'a-depot', current_date - 2, 100, 20, 120, 'facture',
          jsonb_build_object('numero', 'a-depot', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('2431001')), 'bons', pg_temp.bons('700120')));
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(pg_temp.lg('700120', 'Béton C25')), 'robot:lecture');
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ begin perform pg_temp.egal(pg_temp.nb_cites('700120'), 1, 'A14 : le robot de lecture note les bons (sans lire la table)'); end $$;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.passe();
do $$ begin perform pg_temp.egal(pg_temp.fiche('a-depot'), '-|Béton C25|700120', 'A10 : dépôt à la main puis lecture : noté avant le lien'); end $$;
reset role;
select pg_temp.devant('espace-a');
revoke insert on public.achats_bons_cites from robot_reflets;
set role porte;
select pg_temp.devant('espace-a');
set client_min_messages = error;
select pg_temp.arrive('a-11', pg_temp.siren_de('F1'), pg_temp.bons('700130'), jsonb_build_array(pg_temp.lg('700130', 'Béton C25')), false);
reset client_min_messages;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = pg_temp.id('a-11')), 1, 'A14 : sans droit sur la table, le scan est écrit');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = pg_temp.id('a-11')), 1, 'A14 : et ses lignes');
  perform pg_temp.egal(pg_temp.nb_cites('700130'), 0, 'A14 : rien de noté (le droit est bien retiré)');
end $$;
reset role;
select pg_temp.devant('espace-a');
grant insert (facture_id, numero, cle) on public.achats_bons_cites to robot_reflets;

-- ------------------------------------------------------------------ A10 : la relecture par le code (le bon arrive APRÈS le premier lien)
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('a-12', pg_temp.siren_de('F1'), '[]'::jsonb, jsonb_build_array(pg_temp.lg('700140', 'Béton C25', 50)));
do $$ begin perform pg_temp.egal(pg_temp.fiche('a-12'), '700140|Béton C25|700140', 'A10 : avant la relecture, aucun bon n''est connu'); end $$;
reset role;
set role robot_lecture;
select pg_temp.devant('espace-a');
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
do $$
declare v_f uuid := pg_temp.id('a-12');
begin
  insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                     date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'relecture:facture', v_f || '/' || s.id, v_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
         s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || jsonb_build_object('bons', pg_temp.bons('700140'))
    from public.factures_scans s where s.facture_id = v_f order by s.rang desc limit 1;
  perform public.relecture_remplacer_lignes(v_f, jsonb_build_array(pg_temp.lg('700140', 'Béton C25', 100)), 'robot:lecture');
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.passe();
do $$ begin perform pg_temp.egal(pg_temp.fiche('a-12'), '-|Béton C25|700140', 'A10 : relecture par le code : noté avant le lien'); end $$;

-- ------------------------------------------------------------------ A16 : les deux mémoires (catégories, « aucun bon de livraison »)
select pg_temp.arrive('a-13', pg_temp.siren_de('F1'), pg_temp.bons('700150'), jsonb_build_array(pg_temp.lg('700150', 'Béton C25'), pg_temp.lg('VRAI-77', 'Ciment')));
do $$ begin
  perform pg_temp.egal((select string_agg(left(h.cle, 2), ',' order by h.cle) from public.habitudes_bl_de_facture(pg_temp.id('a-13')) h), 'c:,d:',
    'A16 : « aucun bon de livraison » : la référence « bon » range l''habitude sous la désignation, un vrai code sous le code');
  perform pg_temp.egal((select count(*) filter (where cle like 'd:%')::int || '/' || count(*)::int from (select public.cle_article_lu(pg_temp.id('F1'), l.reference_fournisseur, l.designation) as cle
      from public.lignes_facture l where l.facture_id = pg_temp.id('a-13')) x), '1/2', 'A16 : catégories : la même clé');
end $$;

-- ------------------------------------------------------------------ A17, A18
reset role;
select pg_temp.devant('espace-a');
do $$
declare v uuid;
begin
  insert into public.achats_bons_cites (origine, fournisseur_id, numero, cle) values ('proprietaire', pg_temp.id('F1'), '999001', '999001') returning id into v;
  perform pg_temp.egal(pg_temp.ru('F1', '999001'), '-', 'A17 : une ligne « propriétaire » écarte la référence chez SON fournisseur');
  perform pg_temp.egal(pg_temp.ru('F2', '999001'), '999001', 'A17 : pas chez un autre');
  perform pg_temp.doit_echouer(format('update public.achats_bons_cites set cle = ''999002'' where id = %L', v), 'ajout_seul');
  update public.achats_bons_cites set defait_le = now() where id = v;
  perform pg_temp.egal(pg_temp.ru('F1', '999001'), '999001', 'A17 : une ligne défaite n''écarte plus rien');
  perform pg_temp.doit_echouer(format('update public.achats_bons_cites set defait_le = null where id = %L', v), 'ajout_seul');
  perform pg_temp.doit_echouer(format('delete from public.achats_bons_cites where id = %L', v), 'suppression_interdite');
end $$;
set role porte;
select pg_temp.devant('espace-a');
select pg_temp.arrive('a-14', pg_temp.siren_de('F1'), pg_temp.bons('700160'), jsonb_build_array(pg_temp.lg('700160', 'Béton C25')));
do $$
begin
  perform public.decider_facture(pg_temp.id('a-14'), 'refuser', null, null, 'refus du test', null, 'alice@exemple.test', null);
  perform pg_temp.egal(pg_temp.ru('F1', '700160'), '-', 'A18 : le bon d''une facture refusée compte toujours');
end $$;
reset role;
select pg_temp.devant('espace-a');
-- Une relecture d'identité sans aucun bon : le bon déjà cité reste (figé).
do $$ begin
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (source_nom, source_ref, facture_id, extraction)
  values ('depot', 'essai-243/relu', pg_temp.id('a-13'), jsonb_build_object('numero', 'a-13', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('2431001'))));
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ begin perform pg_temp.egal(pg_temp.ru('F1', '700150'), '-', 'A18 : une facture relue sans ses bons : le bon déjà cité compte toujours'); end $$;
-- Espaces : depuis B, rien de A.
set role porte;
select pg_temp.devant('espace-b');
do $$ begin perform pg_temp.egal((select count(*)::int from public.achats_bons_cites), 0, 'A7 : aucun bon d''un autre espace'); end $$;
reset role;
