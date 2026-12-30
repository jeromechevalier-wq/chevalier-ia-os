-- 129 : LES CINQ TYPES DE FICHE (migration 129, brief D2c). Données INVENTÉES seulement (espaces espace-a / espace-b / espace-c, personne-a@exemple.test, « Société A », « Fiche A »).
-- Chaque message d'échec commence par le numéro du critère (TD.n). Joué dans les trois modes de tester.js (dont le mode « comme Cloud SQL » : compte ni superutilisateur ni BYPASSRLS).
-- Ce fichier prouve : TD.1 (liste fermée, retrait des cinq anciennes étiquettes, déclencheur du socle remis), TD.2 (semis), TD.3 (création : type obligatoire, unique, cohérent avec le genre,
-- tout ou rien), TD.4 (changer le type), TD.5 (deux types actifs impossibles même en SQL direct), TD.6 (migration sur des données d'avant : arrêt sans rien changer), TD.9 (rejeu),
-- TD.10 (droits), TD.11 (retour arrière 129 -> 122 -> 120 et réinstallation), TD.18 (nom déjà pris dans les DEUX tables), TD.19 (le déclencheur dit la même chose que GENRE_DU_TYPE).
-- Il COMMENCE sur la base neuve (aucune fiche) : le retour arrière se joue donc d'abord, puis la 129 est réinstallée ; les essais sur des données d'avant se jouent dans des transactions annulées.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '120s';

create temporary table t129 (cle text primary key, id uuid) on commit preserve rows;
grant all on t129 to public;
create or replace function pg_temp.k(p_cle text) returns uuid language sql as $$ select id from t129 where cle = p_cle $$;
-- L'identifiant d'un type de l'espace courant (le semis est fait si l'espace n'en a pas encore).
create or replace function pg_temp.type_id(p_code text) returns uuid language plpgsql as $$
begin
  perform public.crmsql_poser_etiquettes_protegees();
  return (select e.id from public.crmsql_etiquettes e where e.code = p_code);
end $$;
-- Une écriture directe (le compte pose lui-même la marque du cadenas) qui DOIT échouer ; la marque est remise à zéro ensuite.
create or replace function pg_temp.direct_doit_echouer(p_sql text, p_detail text) returns void language plpgsql as $$
begin
  perform set_config('app.crmsql_porte', '1', false);
  perform pg_temp.doit_echouer(p_sql, p_detail);
  perform set_config('app.crmsql_porte', '', false);
end $$;
create or replace function pg_temp.direct(p_sql text) returns void language plpgsql as $$
begin
  perform set_config('app.crmsql_porte', '1', false);
  execute p_sql;
  perform set_config('app.crmsql_porte', '', false);
end $$;
-- Les codes d'étiquettes d'un espace, triés.
create or replace function pg_temp.codes(p_espace text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('app.espace_id', p_espace, false);
  select coalesce(string_agg(coalesce(e.code, '(libre)'), ',' order by e.code nulls last), '') into v from public.crmsql_etiquettes e where e.espace_id = p_espace and e.archive_le is null;
  return v;
end $$;
create or replace function pg_temp.lignes_fiches(p_espace text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('app.espace_id', p_espace, false);
  select (select count(*) from public.crmsql_personnes where espace_id = p_espace) || '/' || (select count(*) from public.crmsql_organisations where espace_id = p_espace)
    || '/' || (select count(*) from public.crmsql_personnes_etiquettes where espace_id = p_espace) || '/' || (select count(*) from public.crmsql_organisations_etiquettes where espace_id = p_espace)
    || '/' || (select count(*) from public.crmsql_etiquettes where espace_id = p_espace) into v;
  return v;
end $$;
-- Les droits observés sur les fonctions du répertoire et sur le déclencheur : qui peut exécuter quoi.
create or replace function pg_temp.droits_fonctions() returns text language plpgsql as $$
declare v_s text := ''; v_r text;
begin
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    v_s := v_s || v_r || '=' || (select count(*) filter (where has_function_privilege(v_r, p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%')::text || ';';
  end loop;
  return v_s;
end $$;

-- ------------------------------------------------------------------ Départ : la base neuve, toutes les migrations jouées (129 comprise), aucune fiche
select pg_temp.entrer(null, 'migration');
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'ac_crmsql_type_genre' and not g.tgisinternal), 2, 'TD.19 départ : le déclencheur de cohérence est posé sur les deux tables de liens');
select pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('crmsql_personnes_etiquettes_un_actif', 'crmsql_organisations_etiquettes_un_actif') and c.relkind = 'i'), 2, 'TD.5 départ : les deux index d''unicité');
select pg_temp.egal(pg_temp.lignes_fiches('espace-a'), '0/0/0/0/0', 'départ : espace-a vide');
create temp table droits129 as select pg_temp.droits_fonctions() as d;
grant select on droits129 to public;
-- TD.10 : 20 fonctions pour porte (le déclencheur est exécutable par porte comme crmsql_garde de la 120), aucune pour les autres ; jamais « security definer ».
select pg_temp.egal((select d from droits129), 'porte=20;robot_reflets=0;indicateurs=0;robot_courrier=0;robot_lecture=0;', 'TD.10 droits des fonctions du répertoire (aucun robot n''exécute rien)');
select pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%' and p.prosecdef), 0, 'TD.10 aucune fonction « security definer »');

-- ------------------------------------------------------------------ TD.11 : le retour arrière 129 -> 122 -> 120, puis la réinstallation (sur la base sans fiche)
select pg_temp.entrer(null, '');
\set d129 `mktemp -d`
\o :d129/avant.txt
\ir ../empreinte-schema.sql
\o
select pg_temp.entrer(null, '');
\ir aides.inc
\ir ../scripts/129-revenir.sql
\ir aides.inc
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'ac_crmsql_type_genre' and not g.tgisinternal), 0, 'TD.11 retour arrière : plus de déclencheur de cohérence');
select pg_temp.egal(to_regprocedure('public.crmsql_type_selon_genre()') is null, true, 'TD.11 retour arrière : plus de fonction de déclencheur');
select pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('crmsql_personnes_etiquettes_un_actif', 'crmsql_organisations_etiquettes_un_actif')), 0, 'TD.11 retour arrière : plus d''index d''unicité');
select pg_temp.egal((select pg_get_constraintdef(k.oid) like '%tiers%' and pg_get_constraintdef(k.oid) like '%cotisations%' and pg_get_constraintdef(k.oid) like '%tva%' from pg_constraint k
                      where k.conrelid = 'public.crmsql_etiquettes'::regclass and k.conname = 'crmsql_etiquettes_code_liste'), true, 'TD.11 retour arrière : la liste fermée redevient celle de SIX codes');
select pg_temp.egal((select pg_get_viewdef('public.tresorerie_v_echeances'::regclass, true) like '%cotisations%'), true, 'TD.11 retour arrière : la vue 122 redit la famille cotisations / tva');
-- L'ancien garde-fou de nom ne cherche que dans la table du même genre : une personne du nom d'une organisation passe (essai annulé), sans type obligatoire.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_creer_organisation('Nom Croisé', null, null, null, null, null, null, null, null, array[]::uuid[], false, 'personne-a@exemple.test');
select public.crmsql_creer_personne('NOM CROISE', null, null, null, null, null, null, null, array[]::uuid[], false, 'personne-a@exemple.test');
select pg_temp.egal(pg_temp.lignes_fiches('espace-a'), '1/1/0/0/6', 'TD.11 retour arrière : le nom d''une organisation ne bloque plus une personne, et un type n''est plus obligatoire');
rollback;
select pg_temp.egal(pg_temp.droits_fonctions(), 'porte=19;robot_reflets=0;indicateurs=0;robot_courrier=0;robot_lecture=0;', 'TD.11 retour arrière : 19 fonctions comme avant la 129');
select pg_temp.egal(pg_temp.codes('espace-a'), '', 'TD.11 retour arrière : espace-a n''a toujours aucune étiquette (rien n''est posé tant qu''on ne s''en sert pas)');

-- Dans l'état d'avant : les contrôles de la 129 sur des données d'avant (TD.6). Chaque essai est joué dans une transaction ANNULÉE ; la 129 doit s'arrêter, rien ne doit changer.
\set f129 `cat outils/base/migrations/129_types_de_fiche.sql 2>/dev/null || cat ../migrations/129_types_de_fiche.sql 2>/dev/null || true`
create temp table fichier_129 as select :'f129'::text as t;
grant select on fichier_129 to public;
do $$ begin if coalesce((select t from fichier_129), '') = '' then raise exception 'TD.6 : fichier de la migration introuvable : lancer tester.js depuis la racine du dépôt'; end if; end $$;
-- Une fiche d'avant liée à « tiers ».
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'tiers')], false, 'personne-a@exemple.test');
select pg_temp.egal(pg_temp.lignes_fiches('espace-a'), '0/1/0/1/6', 'TD.6 départ de l''essai a');
select pg_temp.doit_echouer((select t from fichier_129), 'ancienne_etiquette_utilisee');
select pg_temp.egal(pg_temp.codes('espace-a'), 'client,cotisations,prospect,salarie,tiers,tva', 'TD.6 a : la 129 s''est arrêtée, les six étiquettes d''avant sont intactes');
rollback;
-- Une fiche à deux liens actifs (un type d''avant « salarie » et une étiquette libre).
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select pg_temp.direct('insert into public.crmsql_etiquettes (nom, couleur) values (''Libre A'', ''#3fbf7f'')');
select public.crmsql_creer_personne('Fiche A', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'salarie'), (select e.id from public.crmsql_etiquettes e where e.nom = 'Libre A')], false, 'personne-a@exemple.test');
select pg_temp.doit_echouer((select t from fichier_129), 'plusieurs_types_actifs');
rollback;
-- Une organisation liée à « salarie » (type d'une personne) : incohérente.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'salarie')], false, 'personne-a@exemple.test');
select pg_temp.doit_echouer((select t from fichier_129), 'type_incoherent_existant');
rollback;
-- Une fiche liée à une étiquette libre (sans code) : refusée de la même façon.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select pg_temp.direct('insert into public.crmsql_etiquettes (nom, couleur) values (''Libre A'', ''#3fbf7f'')');
select public.crmsql_creer_personne('Fiche A', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.nom = 'Libre A')], false, 'personne-a@exemple.test');
select pg_temp.doit_echouer((select t from fichier_129), 'type_incoherent_existant');
rollback;
-- Une étiquette libre qui porte le nom d'un type : le semis s'arrêterait.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select pg_temp.direct('insert into public.crmsql_etiquettes (nom, couleur) values (''Fournisseur'', ''#3fbf7f'')');
select pg_temp.doit_echouer((select t from fichier_129), 'nom_de_type_pris');
rollback;
-- Une ligne d'étiquette dont le code n'est dans aucune liste : la liste fermée resterait « non validée » ; la 129 doit s'arrêter au contrôle de fin (jamais acceptée en silence).
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select pg_temp.direct('alter table public.crmsql_etiquettes drop constraint crmsql_etiquettes_code_liste');
select pg_temp.direct('insert into public.crmsql_etiquettes (nom, couleur, code) values (''Hors liste'', ''#3fbf7f'', ''hors_liste'')');
select pg_temp.doit_echouer((select t from fichier_129), 'liste_non_validee');
rollback;
-- Les messages ne donnent que des nombres et l'espace : jamais un nom ni un identifiant de fiche.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'tiers')], false, 'personne-a@exemple.test');
select pg_temp.doit_echouer((select t from fichier_129), 'MESSAGE:fiche(s) portent encore une ancienne étiquette (espace espace-a)');
rollback;
-- Une fiche SANS lien passe : elle devient « sans type » ; les cinq anciennes étiquettes (sans lien) sont retirées, la liste redevient celle des cinq types.
begin;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select public.crmsql_poser_etiquettes_protegees();
select public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[]::uuid[], false, 'personne-a@exemple.test');
select pg_temp.egal(pg_temp.lignes_fiches('espace-a'), '0/1/0/0/6', 'TD.6 f départ : une organisation sans lien, six étiquettes d''avant');
rollback;

-- La réinstallation : mêmes lignes qu'avant (aucune), même empreinte du schéma qu'au départ (la base neuve).
\ir ../migrations/129_types_de_fiche.sql
-- La 199 reprend la vue des échéances de la 129 : après la réinstallation de la 129, la rejouer (sinon la vue reste celle d'avant le montant payé figé).
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
\ir aides.inc
select pg_temp.entrer(null, '');
\o :d129/apres.txt
\ir ../empreinte-schema.sql
\o
\set ecart129 `diff -q :d129/avant.txt :d129/apres.txt >/dev/null 2>&1 && test -s :d129/avant.txt && echo identique || echo different`
select :'ecart129' = 'identique' as empreinte129_ok \gset
\set nettoyage129 `rm -f :d129/avant.txt :d129/apres.txt && rmdir :d129 && echo ok`
\if :empreinte129_ok
\else
do $$ begin raise exception 'TD.11 : l''empreinte du schéma après « 129-revenir puis 129 » diffère de celle de la base neuve'; end $$;
\endif
select pg_temp.egal(pg_temp.droits_fonctions(), (select d from droits129), 'TD.10 TD.11 réinstallation : les droits des fonctions sont ceux d''avant');
-- Le rejeu de la 129 (TD.9) : deux fois de suite, rien ne change.
\ir ../migrations/129_types_de_fiche.sql
\ir ../migrations/129_types_de_fiche.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
\ir aides.inc
select pg_temp.egal(pg_temp.droits_fonctions(), (select d from droits129), 'TD.9 TD.10 129 rejouée : mêmes droits');
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'ac_crmsql_type_genre' and not g.tgisinternal), 2, 'TD.9 129 rejouée : deux déclencheurs, pas quatre');

-- ------------------------------------------------------------------ TD.1, TD.2 : la liste fermée des codes, le semis
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.crmsql_etiquettes'::regclass and g.tgname = 'aa_socle_pas_de_suppression' and g.tgenabled = 'O'), 1, 'TD.1 le déclencheur du socle est REMIS après le retrait (actif)');
select pg_temp.direct_doit_echouer('delete from public.crmsql_etiquettes where nom = ''rien''', 'MESSAGE:');   -- la suppression reste interdite par le socle (même sans ligne : le déclencheur refuse)
do $$
declare v_def text; v_c text;
begin
  select pg_get_constraintdef(k.oid) into v_def from pg_constraint k where k.conrelid = 'public.crmsql_etiquettes'::regclass and k.conname = 'crmsql_etiquettes_code_liste';
  foreach v_c in array array['client_particulier', 'client_entreprise', 'fournisseur', 'salarie', 'organisme'] loop
    perform pg_temp.egal(v_def like '%''' || v_c || '''%', true, 'TD.1 la liste fermée contient ' || v_c);
  end loop;
  foreach v_c in array array['client', 'prospect', 'tiers', 'cotisations', 'tva'] loop
    perform pg_temp.egal(v_def like '%''' || v_c || '''%', false, 'TD.1 la liste fermée ne contient plus ' || v_c);
  end loop;
  perform pg_temp.egal((select k.convalidated from pg_constraint k where k.conrelid = 'public.crmsql_etiquettes'::regclass and k.conname = 'crmsql_etiquettes_code_liste'), true, 'TD.1 la liste fermée est validée');
end $$;
select pg_temp.direct_doit_echouer('insert into public.crmsql_etiquettes (nom, couleur, code) values (''Tiers'', ''#3fbf7f'', ''tiers'')', 'MESSAGE:crmsql_etiquettes_code_liste');
select pg_temp.direct_doit_echouer('insert into public.crmsql_etiquettes (nom, couleur, code) values (''Autre'', ''#3fbf7f'', ''autre'')', 'MESSAGE:crmsql_etiquettes_code_liste');
-- Semis : un espace neuf reçoit CINQ types, jamais en double, rejouable ; « salarie » garde son identifiant.
set role porte;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select pg_temp.egal(public.crmsql_poser_etiquettes_protegees(), 5, 'TD.2 le semis pose cinq types dans un espace neuf');
select pg_temp.egal(public.crmsql_poser_etiquettes_protegees(), 0, 'TD.2 le semis rejoué ne pose rien');
select pg_temp.egal((select string_agg(e.code, ',' order by e.code) from public.crmsql_etiquettes e), 'client_entreprise,client_particulier,fournisseur,organisme,salarie', 'TD.2 les cinq types, rien d''autre');
select pg_temp.egal((select string_agg(e.nom || ':' || e.couleur, ',' order by e.code) from public.crmsql_etiquettes e), 'Client entreprise:#8a9bb4,Client particulier:#3fbf7f,Fournisseur:#fd6455,Organisme:#b98ee0,Salarié:#ecbc06', 'TD.2 noms et couleurs des types');
insert into t129 select 'salarie_a', e.id from public.crmsql_etiquettes e where e.code = 'salarie';
-- Un espace dont les types sont d'avant ne se croit pas complet : le semis compte les CINQ CODES de type (pas « six lignes quelconques »).
reset role;
select pg_temp.egal(pg_temp.codes('espace-c'), '', 'TD.2 espace-c est encore vide');

-- ------------------------------------------------------------------ TD.3 : la création (type obligatoire, unique, cohérent avec le genre ; tout ou rien)
set role porte;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_qui text := 'personne-a@exemple.test'; v_avant text; v_p uuid; v_o uuid; v_code text; v_n integer;
  v_pers text[] := array['client_particulier', 'salarie']; v_orgs text[] := array['client_entreprise', 'fournisseur', 'organisme'];
begin
  v_avant := pg_temp.lignes_fiches('espace-a');
  -- sans type
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(''Fiche A'', null, null, null, null, null, null, null, ''{}''::uuid[], false, %L)', v_qui), 'type_obligatoire');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(''Société A'', null, null, null, null, null, null, null, null, ''{}''::uuid[], false, %L)', v_qui), 'type_obligatoire');
  -- deux types
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(''Fiche A'', null, null, null, null, null, null, null, array[%L, %L]::uuid[], false, %L)', pg_temp.type_id('client_particulier'), pg_temp.type_id('salarie'), v_qui), 'type_unique');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(''Société A'', null, null, null, null, null, null, null, null, array[%L, %L]::uuid[], false, %L)', pg_temp.type_id('fournisseur'), pg_temp.type_id('organisme'), v_qui), 'type_unique');
  -- un type de l'autre genre (TD.19 : le déclencheur dit la même chose que GENRE_DU_TYPE)
  foreach v_code in array v_orgs loop
    perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(''Fiche A'', null, null, null, null, null, null, null, array[%L]::uuid[], false, %L)', pg_temp.type_id(v_code), v_qui), 'type_incoherent');
  end loop;
  foreach v_code in array v_pers loop
    perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(''Société A'', null, null, null, null, null, null, null, null, array[%L]::uuid[], false, %L)', pg_temp.type_id(v_code), v_qui), 'type_incoherent');
  end loop;
  -- une étiquette inconnue (ou d'un autre espace)
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(''Fiche A'', null, null, null, null, null, null, null, array[gen_random_uuid()]::uuid[], false, %L)', v_qui), 'etiquette_introuvable');
  -- tout ou rien : aucun refus n'a rien écrit
  perform pg_temp.egal(pg_temp.lignes_fiches('espace-a'), v_avant, 'TD.3 les refus n''ont rien écrit (fiches, liens, étiquettes)');
  -- chaque couple type / genre permis passe, et la fiche porte UN lien actif
  foreach v_code in array v_pers loop
    v_p := public.crmsql_creer_personne('Fiche ' || v_code, null, null, null, null, null, null, null, array[pg_temp.type_id(v_code)], false, v_qui);
    insert into t129 values ('p_' || v_code, v_p);
    perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes l where l.personne_id = v_p and l.actif), 1, 'TD.3 un seul lien actif : personne ' || v_code);
  end loop;
  foreach v_code in array v_orgs loop
    v_o := public.crmsql_creer_organisation('Société ' || v_code, null, null, null, null, null, null, null, null, array[pg_temp.type_id(v_code)], false, v_qui);
    insert into t129 values ('o_' || v_code, v_o);
    perform pg_temp.egal((select count(*)::int from public.crmsql_organisations_etiquettes l where l.organisation_id = v_o and l.actif), 1, 'TD.3 un seul lien actif : organisation ' || v_code);
  end loop;
  -- une étiquette d'un autre espace : introuvable (espace-b a ses propres types)
  perform set_config('app.espace_id', 'espace-b', false);
  perform pg_temp.egal(public.crmsql_poser_etiquettes_protegees(), 5, 'TD.3 espace-b a ses propres cinq types');
  v_n := (select count(*)::int from public.crmsql_etiquettes);
  perform set_config('app.espace_id', 'espace-a', false);
  perform pg_temp.egal(v_n, 5, 'TD.3 espace-b : cinq types');
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes), 5, 'TD.3 espace-a : cinq types (aucun partage entre espaces)');
end $$;

-- ------------------------------------------------------------------ TD.4 : changer le type
do $$
declare v_qui text := 'personne-a@exemple.test'; v_p uuid := pg_temp.k('p_client_particulier'); v_n integer; v_l uuid; v_j integer;
begin
  select l.id into v_l from public.crmsql_personnes_etiquettes l where l.personne_id = v_p and l.actif;
  v_j := (select count(*)::int from public.journal_modifications where enregistrement_id = v_p);
  perform public.crmsql_poser_etiquettes_personne(v_p, array[pg_temp.type_id('salarie')], v_qui);
  perform pg_temp.egal((select actif from public.crmsql_personnes_etiquettes where id = v_l), false, 'TD.4 l''ancien lien devient inactif (même ligne, jamais effacée)');
  perform pg_temp.egal((select string_agg(e.code, ',') from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.id = l.etiquette_id where l.personne_id = v_p and l.actif), 'salarie', 'TD.4 le nouveau type est actif');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_p) - v_j, 1, 'TD.4 une ligne de journal par changement (avant / après)');
  v_j := (select count(*)::int from public.journal_modifications where enregistrement_id = v_p);
  perform public.crmsql_poser_etiquettes_personne(v_p, array[pg_temp.type_id('salarie')], v_qui);
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_p), v_j, 'TD.4 le même type : aucune écriture');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, ''{}''::uuid[], %L)', v_p, v_qui), 'type_obligatoire');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[%L]::uuid[], %L)', v_p, pg_temp.type_id('fournisseur'), v_qui), 'type_incoherent');   -- TD.19 : vers un autre genre
  perform public.crmsql_archiver_personne(v_p, v_qui);
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[%L]::uuid[], %L)', v_p, pg_temp.type_id('client_particulier'), v_qui), 'fiche_archivee');
  perform public.crmsql_remettre_personne(v_p, false, v_qui);
  -- une étiquette libre (sans code) n'est pas un type
  perform pg_temp.direct('insert into public.crmsql_etiquettes (nom, couleur) values (''Libre A'', ''#3fbf7f'')');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[%L]::uuid[], %L)', v_p, (select e.id from public.crmsql_etiquettes e where e.nom = 'Libre A'), v_qui), 'type_obligatoire');
end $$;

-- ------------------------------------------------------------------ TD.5, TD.19 : le SQL direct (le compte pose lui-même la marque du cadenas)
do $$
declare v_qui text := 'personne-a@exemple.test'; v_p uuid; v_o uuid;
begin
  -- Deux fiches neuves (sans historique de lien : l'unicité fiche + étiquette de 120 ne passe pas avant l'index « un seul actif »).
  v_p := public.crmsql_creer_personne('Fiche TD5', null, null, null, null, null, null, null, array[pg_temp.type_id('client_particulier')]::uuid[], false, v_qui);
  v_o := public.crmsql_creer_organisation('Société TD5', null, null, null, null, null, null, null, null, array[pg_temp.type_id('fournisseur')]::uuid[], false, v_qui);
  -- Deux types actifs impossibles : l'index d'unicité refuse (la personne porte déjà « client_particulier », actif ; un second type, même du bon genre, est refusé).
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (%L, %L)', v_p, pg_temp.type_id('salarie')), 'MESSAGE:crmsql_personnes_etiquettes_un_actif');
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) values (%L, %L)', v_o, pg_temp.type_id('organisme')), 'MESSAGE:crmsql_organisations_etiquettes_un_actif');
  -- Un type de l'autre genre, en direct, actif : le déclencheur refuse (type_incoherent) ; sans code aussi.
  perform pg_temp.direct('update public.crmsql_personnes_etiquettes set actif = false where personne_id = ''' || v_p || '''');
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (%L, %L)', v_p, pg_temp.type_id('fournisseur')), 'type_incoherent');
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (%L, %L)', v_p, (select e.id from public.crmsql_etiquettes e where e.nom = 'Libre A')), 'type_incoherent');
  perform pg_temp.direct('update public.crmsql_personnes_etiquettes set actif = true where personne_id = ''' || v_p || ''' and etiquette_id = ''' || pg_temp.type_id('client_particulier') || '''');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes l where l.personne_id = v_p and l.actif), 1, 'TD.5 la fiche reste à un seul lien actif');
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) values (%L, %L)', v_o, pg_temp.type_id('salarie')), 'type_incoherent');
  perform pg_temp.direct_doit_echouer(format('insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) values (%L, %L)', v_o, pg_temp.type_id('client_particulier')), 'type_incoherent');
end $$;
-- Un robot ne peut pas écrire ces liens (et n'exécute pas le déclencheur).
reset role;
select pg_temp.egal(has_function_privilege('robot_reflets', 'public.crmsql_type_selon_genre()', 'execute'), false, 'TD.10 robot_reflets n''exécute pas le déclencheur');
select pg_temp.egal(has_function_privilege('robot_courrier', 'public.crmsql_type_selon_genre()', 'execute'), false, 'TD.10 robot_courrier n''exécute pas le déclencheur');
select pg_temp.egal(has_function_privilege('indicateurs', 'public.crmsql_type_selon_genre()', 'execute'), false, 'TD.10 indicateurs n''exécute pas le déclencheur');

-- ------------------------------------------------------------------ TD.18 : un nom déjà pris dans l'AUTRE table
set role porte;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_qui text := 'personne-a@exemple.test'; v_o uuid; v_p uuid; v_hint text; v_n integer;
begin
  v_o := public.crmsql_creer_organisation('Nom Croisé', null, null, null, null, null, null, null, null, array[pg_temp.type_id('organisme')], false, v_qui);
  -- Même nom (accents et majuscules ignorés) pour une PERSONNE : refusé, et le « hint » est l'identifiant seul de l'organisation.
  begin
    perform public.crmsql_creer_personne('NOM  CROISE', null, null, null, null, null, null, null, array[pg_temp.type_id('salarie')], false, v_qui);
    raise exception 'TD.18 : une personne du même nom qu''une organisation aurait dû être refusée';
  exception when others then
    get stacked diagnostics v_hint = pg_exception_hint;
    if sqlerrm like 'TD.18%' then raise; end if;
    perform pg_temp.egal(v_hint, v_o::text, 'TD.18 le hint est l''identifiant seul de la fiche trouvée (jamais un nom)');
  end;
  -- Et l'inverse : une organisation du même nom qu'une personne.
  v_p := public.crmsql_creer_personne('Autre Nom', null, null, null, null, null, null, null, array[pg_temp.type_id('client_particulier')], false, v_qui);
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(''autre   nom'', null, null, null, null, null, null, null, null, array[%L]::uuid[], false, %L)', pg_temp.type_id('organisme'), v_qui), 'doublon_nom');
  -- « Créer quand même » crée.
  perform public.crmsql_creer_personne('Nom Croisé', null, null, null, null, null, null, null, array[pg_temp.type_id('salarie')], true, v_qui);
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes p where p.nom = 'Nom Croisé'), 1, 'TD.18 « Créer quand même » a créé la fiche');
  -- Une fiche archivée est ignorée (aucun doublon avec une fiche archivée).
  v_o := public.crmsql_creer_organisation('Nom Archivé', null, null, null, null, null, null, null, null, array[pg_temp.type_id('organisme')], false, v_qui);
  perform public.crmsql_archiver_organisation(v_o, v_qui);
  perform public.crmsql_creer_personne('NOM ARCHIVE', null, null, null, null, null, null, null, array[pg_temp.type_id('salarie')], false, v_qui);
  -- Modifier une fiche vers le nom de l'autre table demande la confirmation.
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_personne(%L, ''{"nom": "Société organisme"}'', (select modifie_le from public.crmsql_personnes where id = %L), false, %L)', v_p, v_p, v_qui), 'doublon_nom');
  perform public.crmsql_modifier_personne(v_p, '{"nom": "Société organisme"}', (select modifie_le from public.crmsql_personnes where id = v_p), true, v_qui);
  perform pg_temp.egal((select nom from public.crmsql_personnes where id = v_p), 'Société organisme', 'TD.18 le renommage confirmé passe');
  -- Remettre une organisation archivée dont le nom est désormais pris par une personne : confirmation demandée.
  perform pg_temp.doit_echouer(format('select public.crmsql_remettre_organisation(%L, false, %L)', v_o, v_qui), 'doublon_nom');
  perform public.crmsql_remettre_organisation(v_o, true, v_qui);
  perform pg_temp.egal((select archive_le is null from public.crmsql_organisations where id = v_o), true, 'TD.18 la remise confirmée passe');
end $$;
-- Le verrou de nom ne dépend pas du genre : UNE clé de verrou pour les deux tables (deux créations simultanées de genres différents se suivent).
reset role;
select pg_temp.egal((select pg_get_functiondef(p.oid) like '%pg_advisory_xact_lock%' from pg_proc p where p.proname = 'crmsql_verrou_nom' and p.pronamespace = 'public'::regnamespace), true, 'TD.18 le verrou de nom est un verrou de transaction');
select pg_temp.egal((select pg_get_functiondef('public.crmsql_doublon_nom(text,text,uuid)'::regprocedure) like '%crmsql_personnes%' and pg_get_functiondef('public.crmsql_doublon_nom(text,text,uuid)'::regprocedure) like '%crmsql_organisations%'), true, 'TD.18 le garde-fou de nom cherche dans les DEUX tables');

-- ------------------------------------------------------------------ TD.1 / TD.6 (suite) : sur la base migrée, plus aucune ancienne étiquette, nulle part
select pg_temp.egal((select count(*)::int from (select pg_temp.codes(e) c from unnest(array['espace-a', 'espace-b']) e) x where x.c ~ '(^|,)(client|prospect|tiers|cotisations|tva)(,|$)'), 0, 'TD.1 aucune ancienne étiquette ne survit');
select pg_temp.entrer(null, '');
