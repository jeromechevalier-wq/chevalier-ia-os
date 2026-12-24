-- 180 : L'ÉCRITURE À LA MAIN SUR LES BL SCANNÉS (T57). Données INVENTÉES seulement (« Fournisseur 1 », chantiers « Essai180 … », exemple.test, factures à 100 €).
--   EM1 la structure et les droits : ajout seul, lecture automatique seule, la porte lit, n8n et le courrier rien ;
--   EM2 la requête du service (lecture-bl.js) jouée mot pour mot sous son rôle ; un BL et un rang : une seule fois ; valeurs refusées ;
--   EM3 la vue : nom exact, écriture retenue chez CE fournisseur, inconnu, terminé, incertain (rien de proposé), pour tout le bon ou devant une ligne ;
--   EM4 rien n'est affecté tout seul : aucune ligne d'affectation, et v_chantiers_lus_bons (que lit la validation automatique) ne change pas ;
--   EM5 la mémoire : choisir le chantier écrit au stylo ne retient pas le nom IMPRIMÉ du bon ; sans lien validé, ou pour un autre chantier : retenu comme avant ;
--   EM6 un autre espace ne voit rien ; EM7 rejeu, retour arrière deux fois, réinstallation : les textes restent, choisir un chantier n'est jamais refusé.
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/180_bl_ecritures_main.sql

create temp table p180 (nom text primary key, id uuid);
grant select, insert on p180 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p180 where nom = p $$;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
-- fa(nom, textes imprimés) : une facture de 100 € par bon « BL-i », le texte de chantier imprimé sous chaque bon.
create or replace function pg_temp.fa(p_nom text, p_textes text[]) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); n int := array_length(p_textes, 1); v_l jsonb; v_b jsonb;
begin
  select jsonb_agg(jsonb_build_object('reference_fournisseur', 'R-' || i, 'designation', 'Article ' || i, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20) order by i),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', p_nom || '-' || i, 'premiere_ligne', i, 'derniere_ligne', i, 'chantier', p_textes[i])) order by i)
    into v_l, v_b from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur 1', p_nom, '2032-03-10', 100 * n, 0, 100 * n, 'facture', jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7180001')),
          'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)) returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', 'ecran', false);
  insert into p180 values (p_nom, v_f);
  return v_f;
end $$;
-- bl(nom, numéro, textes) : un BL scanné, lu par la lecture automatique, et ses textes au stylo rangés par LA REQUÊTE DU SERVICE, mot pour mot.
create or replace function pg_temp.bl(p_nom text, p_numero text, p_textes jsonb, p_siren text default '7180001') returns uuid language plpgsql as $$
declare v_c uuid := gen_random_uuid(); v_p uuid := gen_random_uuid(); v_id uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  reset role;
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le)
    values ('courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p, p_nom || '.jpg', 'image/jpeg', '2032-03-01 08:00+00') returning id into v_id;
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, etat, essai, modele, lecture_ref)
    values (v_id, 'ia', 'lecture', p_numero, 'Fournisseur 1', case when p_siren is not null then pg_temp.siren(p_siren) end, 'lu', 1, 'exemple/modele', v_id || '/1');
  execute $q$insert into public.achats_bl_ecritures_main (bl_recu_id, rang, texte, sur, ligne_reference, ligne_designation, lecture_ref) select $1, e.rang, e.texte, e.sur, e.ligne_reference, e.ligne_designation, $2 from jsonb_to_recordset($3::jsonb) as e(rang integer, texte text, sur boolean, ligne_reference text, ligne_designation text)$q$
    using v_id, v_id || '/1', p_textes::text;
  reset role;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', 'ecran', false);
  insert into p180 values (p_nom, v_id);
  return v_id;
end $$;
create or replace function pg_temp.aff(p_f text, p_bon text, p_ch text) returns text language sql as $$
  select public.affecter_facture(pg_temp.id(p_f), 'ou', 'bon', p_bon, null, null, 'chantier', pg_temp.id(p_ch), null, null,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = pg_temp.id(p_f) and e.question = 'ou' and e.niveau = 'bon' and e.bon_numero = p_bon and e.ligne_id is null),
    (select i.chantier_id from public.factures_identite i where i.id = pg_temp.id(p_f)), current_setting('app.utilisateur')) ->> 'resultat'
$$;
create or replace function pg_temp.lier(p_f text, p_bon text, p_bl text) returns text language sql as $$
  select coalesce(public.valider_lien_bl(pg_temp.id(p_f), p_bon, pg_temp.id(p_bl), null, (select numero from public.v_bl_recus where bl_recu_id = pg_temp.id(p_bl)), false) ->> 'resultat', 'ok') $$;
-- vu(BL) : « rang:chantier proposé ou raison » de chaque texte.
create or replace function pg_temp.vu(p_bl text) returns text language sql as $$
  select string_agg(v.rang || ':' || coalesce(v.source || '>' || (select nom from p180 where id = v.chantier_propose_id), v.raison), ' ' order by v.rang) from public.v_bl_ecritures_main v where v.bl_recu_id = pg_temp.id(p_bl) $$;
create or replace function pg_temp.retenu(p_texte text) returns int language sql as $$ select count(*)::int from public.noms_chantiers_lus n where n.cle = public.norme_nom_chantier(p_texte) and n.archive_le is null $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7180001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');
select count(*) from public.creer_fournisseur(pg_temp.siren('7180002'), 'Fournisseur 2', null, null, null, null, 'alice@exemple.test');
reset role;
with c as (insert into public.chantiers (nom, statut) values ('Essai180 Tilleuls', 'en_cours'), ('Essai180 Mairie', 'en_cours'), ('Essai180 Fini', 'termine') returning id, nom)
insert into p180 select split_part(nom, ' ', 2), id from c;

-- EM1
do $$ begin
  perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.achats_bl_ecritures_main'::regclass), true, 'EM1 : sécurité par ligne forcée');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_bl_ecritures_main', 'SELECT'), true, 'EM1 : la porte lit la vue');
  perform pg_temp.egal(has_any_column_privilege('porte', 'public.achats_bl_ecritures_main', 'INSERT') or has_any_column_privilege('porte', 'public.achats_bl_ecritures_main', 'UPDATE')
    or has_table_privilege('porte', 'public.achats_bl_ecritures_main', 'DELETE'), false, 'EM1 : la porte n''écrit pas');
  perform pg_temp.egal(has_any_column_privilege('robot_lecture', 'public.achats_bl_ecritures_main', 'INSERT') and not has_any_column_privilege('robot_lecture', 'public.achats_bl_ecritures_main', 'SELECT')
    and not has_any_column_privilege('robot_lecture', 'public.achats_bl_ecritures_main', 'UPDATE'), true, 'EM1 : la lecture automatique ajoute, sans relire ni modifier');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_bl_ecritures_main', 'SELECT') or has_table_privilege('robot_courrier', 'public.v_bl_ecritures_main', 'SELECT')
    or has_table_privilege('indicateurs', 'public.v_bl_ecritures_main', 'SELECT') or has_table_privilege('robot_reflets', 'public.achats_bl_ecritures_main', 'SELECT'), false, 'EM1 : n8n, courrier, indicateurs : rien');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'achats_bl_ecritures_main' and archive_le is null), 1, 'EM1 : au registre');
end $$;

-- EM2 et EM3
select pg_temp.devant('espace-a');
set role porte;
do $$
declare v_f uuid;
begin
  -- une écriture retenue chez le Fournisseur 1 : « Villa Rose » imprimé, la personne choisit Mairie
  perform pg_temp.fa('F0', array['Villa Rose', 'Autre bon']);
  perform pg_temp.egal(pg_temp.aff('F0', 'F0-1', 'Mairie'), 'ecrit', 'EM3 : préparation');
  perform pg_temp.egal(pg_temp.retenu('Villa Rose'), 1, 'EM5 : sans BL lié, le nom imprimé est retenu comme avant');
end $$;
select pg_temp.bl('B1', 'F1-1', '[{"rang":1,"texte":"essai180 tilleuls","sur":true},{"rang":2,"texte":"Villa Rose","sur":true,"ligne_reference":"R-1","ligne_designation":"Article 1"},
  {"rang":3,"texte":"Jamais vu","sur":true},{"rang":4,"texte":"Essai180 Fini","sur":true},{"rang":5,"texte":"Essai180 Mairie","sur":false,"ligne_reference":"R-2"}]');
select pg_temp.bl('B2', 'X-2', '[{"rang":1,"texte":"Villa Rose","sur":true},{"rang":2,"texte":"Essai180 Mairie","sur":true}]', '7180002');
select pg_temp.bl('B3', 'X-3', '[{"rang":1,"texte":"Villa Rose","sur":true},{"rang":2,"texte":"Essai180 Mairie","sur":true}]', null);
do $$ begin
  perform pg_temp.egal(pg_temp.vu('B1'), '1:nom>Tilleuls 2:ecriture>Mairie 3:inconnu 4:ferme 5:incertain', 'EM3 : nom exact, écriture retenue, inconnu, terminé, incertain');
  perform pg_temp.egal(pg_temp.vu('B2'), '1:inconnu 2:nom>Mairie', 'EM3 : l''écriture retenue ne vaut que pour SON fournisseur');
  perform pg_temp.egal(pg_temp.vu('B3'), '1:inconnu 2:nom>Mairie', 'EM3 : fournisseur inconnu : le nom exact seulement');
  perform pg_temp.egal((select ligne_reference || '/' || ligne_designation from public.v_bl_ecritures_main where bl_recu_id = pg_temp.id('B1') and rang = 2), 'R-1/Article 1', 'EM3 : la ligne visée');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v text := format('insert into public.achats_bl_ecritures_main (bl_recu_id, rang, texte, lecture_ref) values (%L, ', pg_temp.id('B1'));
begin
  perform pg_temp.doit_echouer(v || '1, ''Deux fois'', ''x/1'')', null);      -- même BL, même rang
  perform pg_temp.doit_echouer(v || '41, ''Trop'', ''x/1'')', null);
  perform pg_temp.doit_echouer(v || '9, '''', ''x/1'')', null);
  perform pg_temp.doit_echouer('insert into public.achats_bl_ecritures_main (bl_recu_id, rang, texte, lecture_ref) values (gen_random_uuid(), 1, ''Sans BL'', ''x/1'')', null);
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.doit_echouer(v || '9, ''Autre voie'', ''x/1'')', null);
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.doit_echouer('update public.achats_bl_ecritures_main set texte = ''Changé''', null);   -- ajout seul, même pour le propriétaire
  perform pg_temp.doit_echouer('delete from public.achats_bl_ecritures_main', null);
end $$;

-- EM4 et EM5
set role porte;
do $$
declare v_avant int;
begin
  perform pg_temp.fa('F1', array['Prénom Un', 'Prénom Deux', 'Prénom Trois']);
  select count(*)::int into v_avant from public.affectations_achats;
  perform pg_temp.egal(pg_temp.lier('F1', 'F1-1', 'B1') is not null, true, 'EM4 : le BL est lié par une personne');
  perform pg_temp.egal((select count(*)::int from public.affectations_achats), v_avant, 'EM4 : lire et lier n''affectent rien');
  perform pg_temp.egal((select string_agg(coalesce(chantier_propose_id::text, raison), ' ') from public.v_chantiers_lus_bons where facture_id = pg_temp.id('F1')), 'inconnu inconnu inconnu', 'EM4 : la vue que lit la validation automatique ne reçoit jamais le stylo');
  perform pg_temp.egal(pg_temp.aff('F1', 'F1-1', 'Tilleuls'), 'ecrit', 'EM5 : la personne choisit le chantier écrit au stylo');
  perform pg_temp.egal(pg_temp.retenu('Prénom Un'), 0, 'EM5 : le nom imprimé n''est pas retenu');
  perform pg_temp.egal(pg_temp.aff('F1', 'F1-2', 'Tilleuls'), 'ecrit', 'EM5 : un bon sans BL lié');
  perform pg_temp.egal(pg_temp.retenu('Prénom Deux'), 1, 'EM5 : retenu comme avant');
  perform pg_temp.fa('F2', array['Prénom Quatre', 'Autre bon']);
end $$;
select pg_temp.bl('B4', 'F2-1', '[{"rang":1,"texte":"Essai180 Tilleuls","sur":true}]');
do $$ begin
  perform pg_temp.egal(pg_temp.lier('F2', 'F2-1', 'B4') is not null, true, 'EM5 : lié');
  perform pg_temp.egal(pg_temp.aff('F2', 'F2-1', 'Mairie'), 'ecrit', 'EM5 : la personne choisit un AUTRE chantier que le stylo');
  perform pg_temp.egal(pg_temp.retenu('Prénom Quatre'), 1, 'EM5 : retenu comme avant');
end $$;

-- EM6
select pg_temp.devant('espace-b');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_bl_ecritures_main), 0, 'EM6 : un autre espace ne voit rien');
end $$;
reset role;

-- EM7
select pg_temp.entrer('espace-a', 'migration');
create temp table avant180 as select md5(string_agg(to_jsonb(e)::text, '|' order by e.id)) as m, count(*)::int as n from public.achats_bl_ecritures_main e where e.espace_id = 'espace-a';
grant select on avant180 to public;
\ir ../migrations/180_bl_ecritures_main.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/180-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/180-revenir.sql
select pg_temp.devant('espace-a');
do $$ begin
  perform pg_temp.egal((select md5(string_agg(to_jsonb(e)::text, '|' order by e.id)) from public.achats_bl_ecritures_main e where e.espace_id = 'espace-a'), (select m from avant180), 'EM7 : aucun texte perdu');
  perform pg_temp.egal((select n > 0 from avant180), true, 'EM7 : la comparaison porte sur de vrais textes');
  perform pg_temp.egal(to_regclass('public.v_bl_ecritures_main') is null and not has_table_privilege('porte', 'public.achats_bl_ecritures_main', 'SELECT'), true, 'EM7 : vue retirée, droits repris');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'achats_bl_ecritures_main' and archive_le is null), 0, 'EM7 : registre archivé');
end $$;
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.aff('F1', 'F1-3', 'Tilleuls'), 'ecrit', 'EM7 : après le retour arrière, choisir passe');
end $$;
reset role;
-- La vue retirée SEULE (retour arrière d'une autre migration joué avant celui-ci) : le choix n'est jamais refusé.
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/180_bl_ecritures_main.sql
drop view public.v_bl_ecritures_main;
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.aff('F2', 'F2-2', 'Tilleuls'), 'ecrit', 'EM7 : sans la vue, choisir passe');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/180_bl_ecritures_main.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal(split_part(pg_temp.vu('B1'), ' ', 1), '1:nom>Tilleuls', 'EM7 : réinstallée, tout est revenu');
end $$;
reset role;
