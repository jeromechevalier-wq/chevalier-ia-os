-- 60 : la LECTURE des factures venues du Courrier (migration 058, module Courrier V1, PR 7b). Données INVENTÉES (espaces espace-a et espace-b, adresses en exemple.test).
-- Chaque message d'erreur commence par le numéro du critère de la PR 7b qu'il prouve. Ce fichier prouve ce que la BASE garantit seule ; le service (fonction de lecture, courses,
-- tri du format) est prouvé en JavaScript (tests/lecture-courrier.test.js) ET contre un vrai PostgreSQL par outils/base/tester-lecture.mjs.
--   7b.3   la lecture AJOUTE un scan `lecture:courrier` rattaché à la fiche créée au tri ; le scan d'origine n'est jamais modifié ;
--   7b.5   une ligne `couts_ia` par appel (courriel_id vide, cle_fiche, piece_jointe, workflow, etape, source_nom) ;
--   7b.6   l'interrupteur `lecture_factures_moteur` : `notre_code` seul (217), réglé seulement depuis l'écran, valeur de la liste fermée ;
--   7b.9   la référence du scan de lecture (<id du scan du tri>/<essai>), la fiche reste rattachée à sa pièce jointe ;
--   7b.11  le rôle robot_lecture : ce qu'il écrit (scan, lignes, coûts, lecture commencée, journal) et RIEN d'autre, chaque droit examiné ;
--   7b.11 bis adhésion à robot_reflets SANS héritage (le cadenas le laisse passer, aucun droit de robot_reflets) ; (après un rejeu complet : test 56) ;
--   7b.14  une seule ligne « lecture commencée » par (scan, essai) ; 7b.15 bis plafond de 3 essais ; ajout seul.
\ir aides.inc

-- ------------------------------------------------------------------ 7b.11 bis : le cinquième rôle, membre de robot_reflets SANS héritage
do $$
declare v text;
begin
  perform pg_temp.egal((select count(*)::int from pg_roles where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture')), 5,
    '7b.11 bis : les cinq rôles existent');
  select string_agg(rolname, ', ') into v from pg_roles
   where rolname = 'robot_lecture' and (rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolcanlogin or rolreplication);
  if v is not null then raise exception '7b.11 bis : robot_lecture trop puissant (bypassrls, superutilisateur, création ou connexion)'; end if;
  perform pg_temp.egal(pg_has_role('robot_lecture', 'robot_reflets', 'member'), true, '7b.11 bis : robot_lecture EST membre de robot_reflets (le cadenas de 012 le laisse passer)');
  perform pg_temp.egal(pg_has_role('robot_lecture', 'robot_reflets', 'usage'), false, '7b.11 bis : mais il n''hérite d''aucun de ses droits (inherit false)');
  perform pg_temp.egal(pg_has_role('robot_lecture', 'robot_reflets', 'set'), false, '7b.11 bis : et ne peut pas devenir robot_reflets (set false)');
  if pg_has_role('robot_lecture', 'porte', 'member') or pg_has_role('robot_lecture', 'indicateurs', 'member') or pg_has_role('robot_lecture', 'robot_courrier', 'member') then
    raise exception '7b.11 bis : robot_lecture n''est membre que de robot_reflets';
  end if;
  perform pg_temp.egal((select count(*)::int from pg_auth_members m where m.member = 'robot_lecture'::regrole), 1, '7b.11 bis : une seule adhésion');
  perform pg_temp.egal((select m.inherit_option from pg_auth_members m where m.member = 'robot_lecture'::regrole), false, '7b.11 bis : l''adhésion est sans héritage');
  if pg_has_role('robot_courrier', 'robot_lecture', 'member') or pg_has_role('robot_reflets', 'robot_lecture', 'member') or pg_has_role('porte', 'robot_lecture', 'member') then
    raise exception '7b.11 bis : aucun autre rôle n''est membre de robot_lecture';
  end if;
  if not has_schema_privilege('robot_lecture', 'public', 'usage') or has_schema_privilege('robot_lecture', 'public', 'create') then
    raise exception '7b.11 : robot_lecture a l''usage du schéma public, jamais le droit d''y créer';
  end if;
end $$;

-- ------------------------------------------------------------------ 7b.11 : les listes « qui » et « par où »
do $$
begin
  perform pg_temp.egal(public.est_par_ou_valide('robot:lecture'), true, '7b.11 : « robot:lecture » est un « par où » valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:courrier'), true, '7b.11 : « robot:courrier » reste valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:lecture#1'), false, '7b.11 : aucun détail après robot:lecture');
  perform pg_temp.egal(public.est_par_ou_valide('robot:autre'), false, '7b.11 : aucun autre robot');
  perform pg_temp.egal(public.est_par_ou_valide('ecran') and public.est_par_ou_valide('n8n:wf_1#12') and public.est_par_ou_valide('assistant:claude'), true, '7b.11 : les voies d''avant restent acceptées');
  perform pg_temp.egal(public.acteurs_sans_personne(), array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles', 'robot:tiers'], '7b.11 : la liste des acteurs sans personne (083 : robot:routine ; 085 : robot:copie ; 088 : robot:regles ; 207 : robot:tiers)');
  perform pg_temp.egal(public.est_qui_valide('robot:lecture'), true, '7b.11 : robot:lecture est un « qui » valide');
  perform pg_temp.egal(public.est_personne_valide('robot:lecture'), false, '7b.11 : le robot de lecture n''est jamais une personne (il ne décide pas)');
end $$;

-- ------------------------------------------------------------------ Les données : un scan « courriel:courrier » rangé par la porte, dans espace-a puis dans espace-b
create temp table fiche_60 (scan uuid primary key, fiche uuid);
grant select, insert on fiche_60 to public;
create or replace function pg_temp.scan_du_tri(p_espace text) returns uuid language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_id uuid; v_f uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_id, v_f;
  insert into fiche_60 values (v_id, v_f);
  reset role;
  return v_id;
end $$;
create temp table repere_60 (cle text primary key, id uuid, fiche uuid);
grant select, insert on repere_60 to public;
do $$
declare v_a uuid := pg_temp.scan_du_tri('espace-a'); v_b uuid := pg_temp.scan_du_tri('espace-b');
begin
  insert into repere_60 select 'scan_a', v_a, (select fiche from fiche_60 where scan = v_a);
  insert into repere_60 select 'scan_b', v_b, (select fiche from fiche_60 where scan = v_b);
end $$;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);

-- ------------------------------------------------------------------ 7b.11, 7b.3, 7b.5, 7b.9 : une lecture de bout en bout SOUS LE RÔLE robot_lecture
set role robot_lecture;
do $$
declare v_scan uuid := (select id from repere_60 where cle = 'scan_a'); v_fiche uuid := (select fiche from repere_60 where cle = 'scan_a'); v_nouveau uuid;
begin
  -- Il lit les scans de l'espace de la requête (et seulement lui : sécurité par ligne).
  perform pg_temp.egal((select count(*)::int from public.factures_scans where source_nom = 'courriel:courrier'), 1, '7b.11 : il ne voit que les scans de son espace');
  -- La lecture commence : une ligne de plus (7b.14), au plus 3 essais.
  insert into public.factures_lectures_courrier (scan_id, essai, geste) values (v_scan, 1, 'commencee');
  -- Le scan de lecture (7b.3, 7b.9) : rattaché à la fiche du scan du tri, référence '<id du scan du tri>/<essai>'.
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur Exemple', 'FA-2026-0042', '2026-11-15', 100, 20, 120, 'facture',
         '{"fournisseur":{"nom":"Fournisseur Exemple"},"numero":"FA-2026-0042"}'::jsonb
    from public.factures_scans where id = v_scan returning id into v_nouveau;
  perform pg_temp.egal((select facture_id from public.factures_scans where id = v_nouveau), v_fiche, '7b.3 : le scan de lecture est rattaché à la fiche créée au tri');
  perform pg_temp.egal((select piece_jointe from public.factures_scans where id = v_nouveau), (select piece_jointe from public.factures_scans where id = v_scan), '7b.9 : la pièce jointe est recopiée');
  perform pg_temp.egal((select fichier_path from public.factures_scans where id = v_nouveau), (select fichier_path from public.factures_scans where id = v_scan), '7b.9 : le chemin du fichier est recopié');
  perform pg_temp.egal((select par_ou from public.factures_scans where id = v_nouveau), 'robot:lecture', '7b.9 : par où = robot:lecture');
  perform pg_temp.egal((select cree_par from public.factures_scans where id = v_nouveau), 'robot:lecture', '7b.9 : cree_par = robot:lecture');
  perform pg_temp.egal((select email_expediteur from public.factures_scans where id = v_nouveau), null, '7b.9 : aucun expéditeur (D37)');
  -- Les lignes : par la fonction de la base (anciennes lignes archivées, jamais effacées), rattachées au scan de lecture (le dernier scan de la fiche).
  perform public.remplacer_lignes_facture(v_fiche, '[{"designation":"Tube cuivre 16 mm (inventé)","quantite":10,"unite":"m","prix_unitaire_ht":6,"montant_ht":60},{"designation":"Raccord (inventé)","quantite":4,"montant_ht":40}]'::jsonb, 'robot:lecture');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_fiche and archive_le is null), 2, '7b.11 : les deux lignes sont écrites');
  perform pg_temp.egal((select scan_id from public.lignes_facture_lues where facture_id = v_fiche and "position" = 1 and archive_le is null), v_nouveau, '7b.3 : les lignes sont rattachées au scan de lecture');
  perform public.remplacer_lignes_facture(v_fiche, '[{"designation":"Seule ligne (inventée)","quantite":1}]'::jsonb, 'robot:lecture');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_fiche and archive_le is null), 1, '7b.11 : relire remplace les lignes en cours');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_fiche and archive_le is not null), 2, '7b.11 : les anciennes lignes sont archivées, jamais effacées');
  -- Le coût (7b.5).
  insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, source_nom, modele, jetons_entree, jetons_sortie, cout_eur, taux_usd_eur, date_taux)
  values (null, v_fiche::text, (select piece_jointe from public.factures_scans where id = v_scan), 'lecture-factures', 'lecture', 'openrouter', 'exemple/modele', 1000, 200, 0.0123, 0.9, '2026-12-03');
end $$;
reset role;
do $$
declare v_fiche uuid := (select fiche from repere_60 where cle = 'scan_a'); v_scan uuid := (select id from repere_60 where cle = 'scan_a');
begin
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_fiche), 2, '7b.3 : la lecture AJOUTE un scan : la fiche en a deux (le scan du tri et celui de la lecture)');
  perform pg_temp.egal((select extraction_erreur from public.factures_scans where id = v_scan), 'lecture non branchée', '7b.3 : le scan d''origine n''est pas modifié');
  perform pg_temp.egal((select count(*)::int from public.factures_identite where id = v_fiche), 1, '7b.3 : une seule fiche (celle du tri)');
  -- Le recalage de l'identité de la fiche (déclencheur du scan) a lu le numéro du scan de lecture.
  perform pg_temp.egal((select numero_normalise from public.factures_identite where id = v_fiche), 'FA-2026-0042', '7b.3 : l''identité de la fiche reprend le numéro lu');
  perform pg_temp.egal((select courriel_id from public.couts_ia where workflow = 'lecture-factures'), null, '7b.5 : courriel_id vide');
  perform pg_temp.egal((select cle_fiche from public.couts_ia where workflow = 'lecture-factures'), v_fiche::text, '7b.5 : cle_fiche = la fiche');
  perform pg_temp.egal((select source_nom from public.couts_ia where workflow = 'lecture-factures'), 'openrouter', '7b.5 : source_nom = openrouter');
  perform pg_temp.egal((select par_ou from public.couts_ia where workflow = 'lecture-factures'), 'robot:lecture', '7b.5 : par où = robot:lecture');
  -- Le journal automatique a noté chaque ajout (même ajout seul que les autres tables).
  if not exists (select 1 from public.journal_modifications where table_nom = 'factures_lectures_courrier' and qui = 'robot:lecture' and par_ou = 'robot:lecture') then
    raise exception '7b.11 : la lecture commencée n''est pas au journal';
  end if;
end $$;

-- ------------------------------------------------------------------ 7b.14 et 7b.15 bis : une ligne par (scan, essai), au plus 3, ajout seul
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_scan uuid := (select id from repere_60 where cle = 'scan_a');
begin
  perform pg_temp.doit_echouer(format('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (%L, 1, ''commencee'')', v_scan), null);   -- 7b.14 : même (scan, essai)
  insert into public.factures_lectures_courrier (scan_id, essai, geste) values (v_scan, 2, 'commencee');
  insert into public.factures_lectures_courrier (scan_id, essai, geste) values (v_scan, 3, 'commencee');
  perform pg_temp.doit_echouer(format('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (%L, 4, ''commencee'')', v_scan), null);   -- 7b.15 bis : pas d'essai 4
  perform pg_temp.doit_echouer(format('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (%L, 0, ''commencee'')', v_scan), null);
  perform pg_temp.doit_echouer(format('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (%L, 1, ''terminee'')', v_scan), null);   -- seul le geste « commencee »
  perform pg_temp.doit_echouer('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (gen_random_uuid(), 1, ''commencee'')', null);   -- scan inconnu : clé étrangère
  perform pg_temp.doit_echouer('update public.factures_lectures_courrier set essai = 2', null);                         -- ajout seul : aucune mise à jour
  perform pg_temp.doit_echouer('delete from public.factures_lectures_courrier', null);
  perform pg_temp.egal((select count(*)::int from public.factures_lectures_courrier), 3, '7b.15 bis : trois essais au plus, trois lignes');
end $$;
reset role;

-- M4 : un scan « lecture:courrier » ne s'écrit QUE par le rôle de lecture (ni l'administrateur de la migration, ni la porte, ni le robot de reflets n8n).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) select ''lecture:courrier'', id || ''/3'', facture_id from public.factures_scans where id = %L', (select id from repere_60 where cle = 'scan_a')), 'MESSAGE:ne s''écrit que par le rôle de lecture');
set role porte;
select pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', %L || ''/3'', %L)', (select id from repere_60 where cle = 'scan_a'), (select fiche from repere_60 where cle = 'scan_a')), null);
reset role;
set role robot_reflets;
select pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', %L || ''/3'', %L)', (select id from repere_60 where cle = 'scan_a'), (select fiche from repere_60 where cle = 'scan_a')), null);
reset role;

-- ------------------------------------------------------------------ 7b.11 : ce que robot_lecture NE PEUT PAS écrire (scans d'autres sources, scan d'un autre scan, modification, suppression)
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_scan uuid := (select id from repere_60 where cle = 'scan_a'); v_fiche uuid := (select fiche from repere_60 where cle = 'scan_a'); v_autre uuid := (select fiche from repere_60 where cle = 'scan_b');
begin
  -- Un scan qui n'est pas « lecture:courrier » (même sous le cadenas des reflets dont il est membre).
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''n8n'', ''x/1'', %L)', v_fiche), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''courriel:courrier'', ''%s/%s'', %L)', gen_random_uuid(), gen_random_uuid(), v_fiche), 'reflet_robot_seulement');
  -- Une référence qui n'est pas « <id du scan du tri>/<essai> », un essai 4, un scan qui n'existe pas.
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', ''%s/4'', %L)', v_scan, v_fiche), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', ''%s'', %L)', v_scan, v_fiche), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', ''%s/1'', %L)', gen_random_uuid(), v_fiche), 'reflet_robot_seulement');
  -- Rattachée à une AUTRE fiche que celle du scan lu : refusé ; sans fiche : refusé (le déclencheur en créerait une).
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id) values (''lecture:courrier'', ''%s/2'', %L)', v_scan, gen_random_uuid()), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (''lecture:courrier'', ''%s/2'')', v_scan), 'reflet_robot_seulement');
  -- Aucun expéditeur (D37) sur un scan de lecture, aucun lien vers l'ancienne table des courriels. Depuis la 070 le droit sur ces trois colonnes existe (la relecture recopie le scan affiché) : c'est le cadenas qui refuse.
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, facture_id, email_expediteur) values (''lecture:courrier'', ''%s/2'', %L, ''x@exemple.test'')', v_scan, v_fiche), 'reflet_robot_seulement');
  -- Modifier ou supprimer un scan : refusé (ajout seul, et aucun droit).
  perform pg_temp.doit_echouer('update public.factures_scans set numero = ''X''', null);
  perform pg_temp.doit_echouer('delete from public.factures_scans', null);
  -- Des lignes d'une AUTRE fiche : remplacer_lignes_facture refuse une fiche qui n'est pas de l'espace (sécurité par ligne : elle n'existe pas pour lui).
  perform pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, ''[]''::jsonb, ''robot:lecture'')', v_autre), 'MESSAGE:Facture introuvable');
  -- Des lignes insérées directement : seulement les colonnes données ; pas de source ni de tampon posés à la main.
  perform pg_temp.doit_echouer(format('insert into public.lignes_facture_lues (facture_id, "position", designation, source_nom, source_ref) values (%L, 9, ''x'', ''n8n'', ''z'')', v_fiche), 'MESSAGE:permission denied');
end $$;
reset role;

-- ------------------------------------------------------------------ 7b.11 : tous ses droits, UN PAR UN (liste exacte : tables et vues, colonnes, fonctions) ; rien d'autre
create or replace function pg_temp.droits_lecture() returns text language sql as $$
  select coalesce(string_agg(x, '|' order by x), '') from (
    select 'table:' || c.relname || ':' || p.p as x
      from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('robot_lecture', c.oid, p.p)
    union all
    select 'colonne:' || c.relname || '.' || a.attname || ':' || x.privilege_type
      from pg_attribute a join pg_class c on c.oid = a.attrelid, lateral aclexplode(a.attacl) x
     where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped and a.attacl is not null and x.grantee = 'robot_lecture'::regrole
    union all
    select 'fonction:' || p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('robot_lecture', p.oid, 'execute')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')) s
$$;
create or replace function pg_temp.droits_lecture_attendus() returns text language sql as $$
  select string_agg(x, '|' order by x) from (
    -- tables entières
    select 'table:' || t || ':' || d as x from (values
      ('journal_modifications', 'INSERT'),
      -- 127 (PR 12c-1) : les repères des factures (cadres sur le PDF) : la lecture les lit et les ajoute (la fonction relit le repère actif pour l'archiver) ; archiver = deux colonnes ci-dessous.
      ('factures_reperes', 'SELECT'), ('factures_reperes', 'INSERT'),
      ('factures_scans', 'SELECT'), ('factures_lectures_courrier', 'SELECT'), ('couts_ia', 'INSERT'),
      ('factures_identite', 'SELECT'), ('factures_decisions', 'SELECT'), ('factures_corrections', 'SELECT'),
      ('lignes_facture', 'SELECT'), ('lignes_facture_lues', 'SELECT'), ('lignes_facture_articles', 'SELECT'),
      -- 075 : lignes_facture passe maintenant par lignes_facture_detail et lit la table d'état des lignes corrigées. Lectures seulement.
      ('lignes_facture_detail', 'SELECT'), ('lignes_facture_corrigees', 'SELECT'),
      -- 100 (AF1) : la garde des lignes lues (« affectées une par une ») lit la table des affectations. Lecture seulement, jamais la fonction d'écriture.
      ('affectations_achats', 'SELECT'),
      -- 181 : comptes_factures lue par la même garde (facture_a_lignes_affectees : le compte choisi sur une ligne), lecture seulement.
      ('comptes_factures', 'SELECT'),
      -- 222 : achats_bl_choix lue par la même garde (le bon de livraison choisi sur une ligne), lecture seulement.
      ('achats_bl_choix', 'SELECT'),
      -- 108 (AF3a, décision de Jérôme du 16/12/2026) : la lecture IA range la répartition d'une facture affectée quand elle écrit un scan ou des lignes (déclencheurs) :
      -- elle lit les vues de la répartition (aucune information nouvelle : elle lit déjà les tables de dessous) et range dans affectations_reparties (le cadenas refuse
      -- toute écriture hors de la fonction de rangement).
      ('v_factures_affectees', 'SELECT'), ('v_affectation_lignes', 'SELECT'), ('factures', 'SELECT'),
      ('achats_suppressions', 'SELECT'), ('v_achats_supprimes', 'SELECT'),   -- 206 : la vue factures cache les factures supprimées
      ('affectations_reparties', 'SELECT'), ('affectations_reparties', 'INSERT'),
      -- 139 (rapprochement des BL, PR A) : la lecture des BL scannés lit ses lectures et ses essais (l'ajout est par colonnes, plus bas).
      ('achats_bl_lectures', 'SELECT'), ('achats_bl_lectures_commencees', 'SELECT'),
      -- 138 (A1a) : les déclencheurs des tables qu'il écrit (scan, lignes lues) ajoutent une demande dans la file des contrôles (ajout seul ; la garde refuse tout ajout direct).
      ('factures_controles_a_refaire', 'INSERT'),
      -- 140 (décision de la session principale du 22/12) : lire la marque « saisie à la main » (la base refuse elle-même la relecture par le code d'une facture saisie à la main).
      ('factures_a_la_main', 'SELECT')) v(t, d)
    -- colonnes (le droit sur une colonne rend aussi « vrai » à has_table_privilege seulement s'il couvre toute la table : ils n'y sont donc pas)
    union all select 'colonne:factures_scans.' || c || ':INSERT' from unnest(array['source_nom', 'source_ref', 'facture_id', 'fichier_path', 'piece_jointe', 'fournisseur', 'numero',
      'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'extraction', 'extraction_erreur',
      'courriel_id', 'email_message_id', 'email_expediteur']) c   -- les trois derniers : 070 (la relecture recopie le scan affiché)
    union all select 'colonne:lignes_facture_articles.' || c || ':INSERT' from unnest(array['ligne_id', 'article_fournisseur_id']) c   -- 072
    union all select 'colonne:couts_ia.' || c || ':SELECT' from unnest(array['workflow', 'cout_eur']) c   -- 089 : le plafond d'argent de la relecture à fond (des montants seulement)
    union all select 'colonne:contestations.facture_id:SELECT'   -- 072 : savoir si la facture est contestée ou « à négocier »
    union all select 'colonne:decisions_hausses.' || c || ':SELECT' from unnest(array['facture_origine_id', 'ligne_origine_id']) c
    union all select 'colonne:factures_lectures_courrier.' || c || ':INSERT' from unnest(array['scan_id', 'essai', 'geste']) c
    union all select 'colonne:factures_identite.' || c || ':UPDATE' from unnest(array['fournisseur_siren', 'numero_normalise']) c
    -- 069 : la fiche d'un document suivant du même fichier (ces deux colonnes seulement), et le repère lu par le serveur
    union all select 'colonne:factures_identite.' || c || ':INSERT' from unnest(array['fournisseur_siren', 'numero_normalise']) c
    union all select 'colonne:' || t || '.archive_le:UPDATE' from unnest(array['lignes_facture_lues', 'lignes_facture_articles']) t
    union all select 'colonne:factures_reperes.' || c || ':UPDATE' from unnest(array['archive_le', 'archive_par']) c   -- 127 : archiver un repère remplacé (jamais d'autre colonne)
    union all select 'colonne:affectations_reparties.archive_le:UPDATE'   -- 108 : le rangement n'écrit que le tampon d'archive
    union all select 'colonne:lignes_facture_lues.' || c || ':INSERT' from unnest(array['facture_id', 'scan_id', 'position', 'reference_fournisseur', 'designation', 'quantite', 'unite',
      'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva']) c
    -- 139 : la lecture d'un BL scanné et ses essais, colonne par colonne
    union all select 'colonne:achats_bl_lectures.' || c || ':INSERT' from unnest(array['bl_recu_id', 'origine', 'geste', 'numero', 'fournisseur', 'siren', 'date_bon', 'etat', 'raison', 'essai', 'modele', 'lecture_ref', 'type_bon' /* 179 */]) c
    union all select 'colonne:achats_bl_ecritures_main.' || c || ':INSERT' from unnest(array['bl_recu_id', 'rang', 'texte', 'sur', 'ligne_reference', 'ligne_designation', 'lecture_ref']) c   -- 180
    union all select 'colonne:factures_meme_confirmes.' || c || ':SELECT' from unnest(array['espace_id', 'manuelle_id', 'scan_id']) c   -- 191 : quel scan a été rattaché à quelle saisie, rien d'autre
    union all select 'colonne:factures_pdf_joints.' || c || ':SELECT' from unnest(array['espace_id', 'facture_id', 'scan_id']) c   -- 194 : quel scan a été joint à quelle saisie, rien d'autre
    union all select 'colonne:factures_meme_defaits.' || c || ':SELECT' from unnest(array['espace_id', 'confirmation_id', 'manuelle_id', 'scan_id', 'dernier_rang']) c   -- 198 : les seules colonnes que lisent les règles de lecture (« deux factures différentes »)
    union all select 'colonne:achats_bl_lectures_commencees.' || c || ':INSERT' from unnest(array['bl_recu_id', 'essai', 'geste']) c
    union all select 'fonction:' || f from unnest(array[
      -- le socle (comme robot_courrier, 054)
      'espace_courant()', 'utilisateur_courant()', 'espace_obligatoire()', 'utilisateur_obligatoire()',
      'socle_qui_et_quand()', 'socle_pas_de_suppression()', 'ajout_seul()', 'socle_journal()', 'journal_modifications_avant()',
      'est_email(text)', 'acteurs_sans_personne()', 'est_qui_valide(text)', 'est_par_ou_valide(text)', 'liste_actions_journal()',
      'par_ou_courant()', 'socle_par_ou()', 'socle_id_fige()', 'journal_qui_verifie()', 'qui_verifie()',
      -- ce que traverse l'écriture du scan et des lignes
      'designation_est_vide(text)','ligne_facture_est_vide(text,numeric,numeric)',    -- 075 : la règle « ligne vide » des vues lignes_facture et factures (ne lit rien)
      'est_source_nom_valide(text)', 'cles_facture(jsonb,text)', 'luhn_valide(text)', 'cles_lues_facture(uuid)', 'factures_recaler_cles(uuid)', 'statut_de_facture(uuid)',
      'lecture_plusieurs_documents()', 'relecture_factures()', 'relecture_remplacer_lignes(uuid,jsonb,text)', 'relecture_fond()', 'relecture_fond_remplacer_lignes(uuid,jsonb,text)', 'remplacer_lignes_facture(uuid,jsonb,text,uuid)', 'normaliser_texte(text)', 'normaliser_unite(text)', 'journaliser_modification(text,uuid,text,text,uuid,jsonb,jsonb)',
      -- 074 : ce que traversent maintenant cles_lues_facture et les deux cadenas de la relecture (« corrigée » = une correction EN VIGUEUR). Lectures seulement.
      'scan_affiche_facture(uuid)', 'corrections_entete_dernieres(uuid)', 'corrections_entete_en_vigueur(uuid)', 'nb_corrections_en_vigueur(uuid)',
      'facture_a_corrections_en_vigueur(uuid)',
      -- 100 (AF1) : la garde des lignes lues (déclencheur) et ce qu'elle appelle. Lectures seulement.
      'facture_a_lignes_affectees(uuid)', 'lignes_lues_affectees_garde()',
      -- 105 : le repère de l'historique des factures (le serveur teste sa présence avant d'écrire le lien d'un coût).
      'historique_facture()',
      -- 108 (AF3a) : ranger la répartition d'une facture (sans effet sur une facture non affectée).
      'ranger_repartition_facture(uuid)',
      -- 111 : le repère de la relecture d'identité (le serveur teste sa présence avant tout appel payé).
      'relecture_identite()',
      -- 114 (spec 10, E) : l'appel protégé du rattachement à l'arrivée ; sans droit d'écrire un article (le cas de robot_lecture), il ne fait RIEN (la routine reliera).
      'relier_lignes_arrivee_si_permis(uuid,text)',
      -- 127 (PR 12c-1) : ranger les repères d'une facture à la lecture (voie robot:lecture seule : le déclencheur refuse toute autre voie), la garde qui l'accompagne et la liste fermée des natures.
      'factures_noter_reperes(uuid,jsonb,boolean)', 'liste_factures_natures_reperes()',
      -- 139 : la clé du numéro (colonne calculée) et les listes fermées de la lecture des BL (contraintes)
      'cle_bl(text)', 'liste_bl_lectures_origines()', 'liste_bl_lectures_gestes()', 'liste_bl_lectures_etats()', 'liste_bl_lectures_raisons()', 'liste_bl_essais_gestes()',
      -- 179 : le type du scan (contrainte)
      'liste_bl_types()',
      -- 138 (A1a) : les listes fermées du statut des contrôles (lues par la garde de la file).
      'liste_controles_demandes()', 'liste_controles_etats()', 'liste_controles_portees()', 'liste_controles_raisons()', 'liste_controles_sources()',
      -- 140 : remplacer les lignes d'une facture relue par le code (voie robot:lecture seule : la fonction refuse toute autre voie) et le repère de la migration.
      'relecture_code_remplacer_lignes(uuid,jsonb,text)', 'relecture_code_toute_facture()',
      -- 141 : la raison pour laquelle une ligne lue porte un geste d'une personne (lecture seule, droits de l'appelant ; lue par la garde des lignes et par le mélange).
      'ligne_lue_touchee(uuid)',
      -- 222 : un choix de BL sur le « reste » ou la facture entière retient-il la facture (lecture seule, droits de l'appelant ; lue par facture_a_lignes_affectees et la garde de la relecture).
      'bl_choix_hors_ligne(uuid)',
      -- 151 : le repère de la relecture du dépôt (lecture seule, aucune écriture).
      'relecture_depot()',
      -- 191 : le PDF du « Oui, c'est la même facture » d'une saisie à la main qui compte : le reconnaître (lecture seule), poser ses lignes une seule fois (la fonction refuse toute autre voie).
      'scan_du_oui_a_lire(uuid)', 'saisie_main_poser_lignes(uuid,jsonb,text)',
      -- 194 : « le scan rattaché à une saisie » (par le Oui ou joint), à un seul endroit ; lecture seule, droits de l'appelant.
      'scans_rattaches_aux_saisies()',
      -- 243 : noter les numéros de bons d'une analyse (déclencheur de factures_scans, droits de l'appelant) et la comparaison de texte qu'il traverse.
      'noter_bons_cites(uuid,jsonb)', 'normaliser_reference(text)']) f
    union all select 'colonne:achats_bons_cites.' || c || ':INSERT' from unnest(array['facture_id', 'numero', 'cle']) c) s   -- 243 : un bon LU seulement (ni l'origine « propriétaire », ni « défait »), jamais de lecture
$$;
do $$
declare v_en_trop text; v_manque text;
begin
  select string_agg(a, ', ') into v_en_trop from regexp_split_to_table(pg_temp.droits_lecture(), '\|') a
   where not (a = any (string_to_array(pg_temp.droits_lecture_attendus(), '|')));
  select string_agg(a, ', ') into v_manque from unnest(string_to_array(pg_temp.droits_lecture_attendus(), '|')) a
   where not (a = any (string_to_array(pg_temp.droits_lecture(), '|')));
  if v_en_trop is not null then raise exception '7b.11 : robot_lecture a des droits en trop : %', v_en_trop; end if;
  if v_manque is not null then raise exception '7b.11 : des droits de robot_lecture manquent : %', v_manque; end if;
  perform pg_temp.egal(pg_temp.droits_lecture(), pg_temp.droits_lecture_attendus(), '7b.11 : les droits sont EXACTEMENT ceux de la spec (chacun donné un par un)');
end $$;

-- Chaque refus ESSAYÉ sous le rôle : lire chaque table et vue, ajouter dans chaque table (sauf les siennes), modifier, supprimer ; tables de Courrier, tris, décisions, CRM comprises.
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare r record; v_essais int := 0; v_etat text;
  -- 100 (AF1) : affectations_achats lue par la garde des lignes lues (lecture seulement).
  v_lit text[] := array['factures_scans', 'factures_lectures_courrier', 'factures_identite', 'factures_decisions', 'factures_corrections', 'lignes_facture', 'lignes_facture_lues', 'lignes_facture_articles', 'contestations', 'decisions_hausses', 'lignes_facture_detail', 'lignes_facture_corrigees', 'affectations_achats', 'comptes_factures', 'achats_bl_choix', 'couts_ia', 'factures_reperes',  -- les deux derniers : 072, quelques colonnes
                     'v_factures_affectees', 'v_affectation_lignes', 'factures', 'affectations_reparties', 'achats_bl_lectures', 'achats_bl_lectures_commencees', 'factures_a_la_main', 'factures_meme_defaits' /* 198 : cinq colonnes */, 'factures_meme_confirmes' /* 191 : trois colonnes, vérifié plus bas */, 'achats_suppressions', 'v_achats_supprimes' /* 206 */, 'factures_pdf_joints' /* 194 : trois colonnes (droits listés un par un plus haut) */];  -- 140 : la marque « saisie à la main » (lecture seule)  -- 139 : lectures des BL  -- 108 : la répartition rangée ; 127 : factures_reperes (lue et ajoutée, voie robot:lecture)
  v_ajoute text[] := array['factures_scans', 'factures_lectures_courrier', 'couts_ia', 'lignes_facture_lues', 'journal_modifications', 'factures_identite', 'lignes_facture_articles', 'affectations_reparties', 'factures_reperes', 'achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_ecritures_main' /* 180 */, 'factures_controles_a_refaire', 'achats_bons_cites' /* 243 */];  -- 138 : la file (la garde refuse l'ajout direct)  -- 139 : par colonnes, garde de voie  -- factures_identite : 069 ; lignes_facture_articles : 072 ; affectations_reparties : 108 (le cadenas refuse)
begin
  for r in select c.relname, c.relkind from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') order by 1 loop
    begin
      execute format('select 1 from public.%I limit 1', r.relname);
      if not r.relname = any (v_lit) then raise exception '7b.11 : robot_lecture a pu lire %', r.relname; end if;
      v_essais := v_essais + 1;
    exception when insufficient_privilege then
      if r.relname = any (v_lit) then raise exception '7b.11 : robot_lecture devrait pouvoir lire %', r.relname; end if;
      v_essais := v_essais + 1;
    end;
    continue when r.relkind <> 'r' or r.relname = 'journal_modifications';
    begin
      execute format('insert into public.%I default values', r.relname);
      raise exception '7b.11 : un ajout « default values » dans % aurait dû échouer', r.relname;
    exception when insufficient_privilege then
      if r.relname = any (v_ajoute) then raise exception '7b.11 : robot_lecture devrait pouvoir ajouter dans %', r.relname; end if;
      v_essais := v_essais + 1;
    when not_null_violation or check_violation or foreign_key_violation or others then
      if not r.relname = any (v_ajoute) and sqlstate not in ('42501') then raise exception '7b.11 : robot_lecture a pu ajouter dans % (erreur d''une autre sorte : %)', r.relname, sqlerrm; end if;
      v_essais := v_essais + 1;
    end;
    begin
      execute format('update public.%I set cree_le = cree_le where false', r.relname);
      raise exception '7b.11 : robot_lecture a pu modifier %', r.relname;
    exception when insufficient_privilege then v_essais := v_essais + 1;
    end;
    begin
      execute format('delete from public.%I where false', r.relname);
      raise exception '7b.11 : robot_lecture a pu supprimer dans %', r.relname;
    exception when insufficient_privilege then v_essais := v_essais + 1;
    end;
  end loop;
  if v_essais < 150 then raise exception '7b.11 : trop peu de refus essayés (%) : le test ne prouverait rien', v_essais; end if;
  -- Tables de Courrier, tris, décisions, CRM : refus nommés (lecture ET ajout).
  foreach v_etat in array array['courrier_courriels', 'courrier_pieces', 'courrier_tris', 'courrier_propositions', 'courrier_rangements', 'courrier_regles', 'courrier_boites', 'achats_bl_recus',
                                 'factures_decisions', 'ibans_confirmes', 'chantiers', 'fournisseurs'] loop
    begin
      execute format('insert into public.%I default values', v_etat);
      raise exception '7b.11 : robot_lecture a pu ajouter dans %', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
  foreach v_etat in array array['courrier_courriels', 'courrier_pieces', 'courrier_tris', 'courrier_propositions', 'courrier_rangements', 'courrier_regles', 'courrier_boites', 'achats_bl_recus',
                                 'ibans_confirmes', 'chantiers', 'fournisseurs'] loop
    begin
      execute format('select 1 from public.%I limit 1', v_etat);
      raise exception '7b.11 : robot_lecture a pu lire %', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
  -- 191 : du « Oui, c'est la même facture », le rôle de lecture ne lit ni l'autre facture, ni la personne, ni l'heure.
  foreach v_etat in array array['autre_id', 'cree_par', 'cree_le', 'par_ou'] loop
    begin
      execute format('select %I from public.factures_meme_confirmes limit 1', v_etat);
      raise exception '7b.11 : robot_lecture a pu lire factures_meme_confirmes.%', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
  -- 198 : d'une annulation de « Oui », le rôle de lecture ne lit ni l'autre facture, ni la personne, ni l'heure.
  foreach v_etat in array array['autre_id', 'cree_par', 'cree_le', 'par_ou'] loop
    begin
      execute format('select %I from public.factures_meme_defaits limit 1', v_etat);
      raise exception '7b.11 : robot_lecture a pu lire factures_meme_defaits.%', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
  -- La fiche : ni fournisseur, ni agence, ni chantier ; seulement les deux colonnes de clés.
  begin update public.factures_identite set chantier_id = null; raise exception '7b.11 : robot_lecture a pu changer le chantier d''une fiche';
  exception when insufficient_privilege then null; end;
  begin update public.factures_identite set fournisseur_id = null; raise exception '7b.11 : robot_lecture a pu changer le fournisseur d''une fiche';
  exception when insufficient_privilege then null; end;
  begin insert into public.factures_decisions (facture_id, decision, decide_par) values (gen_random_uuid(), 'accepter', 'robot:lecture'); raise exception '7b.11 : robot_lecture a pu décider une facture';
  exception when insufficient_privilege then null; end;
  -- Des fonctions métier d'Achats : refusées avant même de lire une table.
  foreach v_etat in array array['select public.personne_id(''a@exemple.test'')', 'select public.demander_ticket_n8n(''essai'')', 'select * from public.lister_favoris_os()',
                                'select public.preparer_espaces()', 'select public.courrier_preparer_espace(''espace-a'')', 'select public.regler_lecture_factures_moteur(''notre_code'', ''jerome@exemple.test'')'] loop
    begin
      execute v_etat;
      raise exception '7b.11 : robot_lecture a pu lancer : %', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;

-- ------------------------------------------------------------------ 7b.11 : les autres rôles n'ont RIEN sur les lectures commencées (ni n8n, ni Pilotage, ni le robot du Courrier) ; la porte lit seulement
do $$
declare v_role text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    if has_table_privilege(v_role, 'public.factures_lectures_courrier', 'SELECT') or has_table_privilege(v_role, 'public.factures_lectures_courrier', 'INSERT')
       or has_table_privilege(v_role, 'public.factures_lectures_courrier', 'UPDATE') then
      raise exception '7b.11 : % ne doit rien avoir sur factures_lectures_courrier', v_role;
    end if;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_lectures_courrier', 'SELECT'), true, '7b.11 : la porte lit les lectures commencées');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_lectures_courrier', 'INSERT'), false, '7b.11 : la porte n''en écrit aucune');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_scans', 'UPDATE'), false, '7b.3 : la porte ne modifie jamais un scan');
end $$;

-- ------------------------------------------------------------------ 7b.11 : isolement entre espaces (un espace ne voit ni ne lit le scan d'un autre)
select pg_temp.entrer('espace-b', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.factures_lectures_courrier), 0, '7b.11 : l''espace B ne voit aucune lecture de l''espace A');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where source_nom = 'lecture:courrier'), 0, '7b.11 : l''espace B ne voit aucun scan de lecture de l''espace A');
  perform pg_temp.doit_echouer(format('insert into public.factures_lectures_courrier (scan_id, essai, geste) values (%L, 1, ''commencee'')', (select id from repere_60 where cle = 'scan_a')), null);   -- le scan de A est invisible pour B
end $$;
reset role;

-- ------------------------------------------------------------------ 7b.6 : l'interrupteur du moteur de lecture
select pg_temp.entrer('espace-a', 'jerome@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
begin
  perform pg_temp.egal(public.moteur_lecture_factures(), 'notre_code', '7b.6 : `notre_code` sans ligne (217)');
  perform pg_temp.egal((select lecture_factures_moteur from public.v_reglages_lecture_factures), 'notre_code', '7b.6 : la vue dit `notre_code` sans ligne');
  perform pg_temp.egal((select count(*)::int from public.reglages_lecture_factures), 0, '7b.6 : aucune ligne écrite');
  perform pg_temp.egal(public.regler_lecture_factures_moteur('notre_code', 'jerome@exemple.test'), 'notre_code', '7b.6 : `notre_code` se règle depuis l''écran');
  perform pg_temp.egal(public.moteur_lecture_factures(), 'notre_code', '7b.6 : le réglage est lu');
  perform pg_temp.egal((select par_ou from public.reglages_lecture_factures), 'ecran', '7b.6 : par où = écran');
  perform pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''n8n'', ''jerome@exemple.test'')', 'moteur_inconnu');   -- 217 : `n8n` n'est plus proposé
  perform pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''autre'', ''jerome@exemple.test'')', 'moteur_inconnu');
  perform pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(null, ''jerome@exemple.test'')', 'moteur_inconnu');
  perform pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''notre_code'', ''robot:lecture'')', 'qui_obligatoire');   -- jamais un robot
  perform pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''notre_code'', '''')', 'qui_obligatoire');
  -- Pas de modification directe : ni la table, ni une deuxième ligne, ni une valeur hors liste.
  perform pg_temp.doit_echouer('update public.reglages_lecture_factures set lecture_factures_moteur = ''n8n''', 'reglage_par_fonction');
  perform pg_temp.doit_echouer('insert into public.reglages_lecture_factures (lecture_factures_moteur) values (''n8n'')', 'reglage_par_fonction');
  perform pg_temp.doit_echouer('delete from public.reglages_lecture_factures', null);
  perform public.regler_lecture_factures_moteur('notre_code', 'jerome@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.reglages_lecture_factures), 1, '7b.6 : une seule ligne par espace');
end $$;
reset role;
-- Hors de l'écran (par où = n8n ou assistant) : refusé par la base ; dans un autre espace : le défaut.
select pg_temp.entrer('espace-a', 'jerome@exemple.test');
select set_config('app.par_ou', 'assistant:claude', false);
set role porte;
select pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''notre_code'', ''jerome@exemple.test'')', 'reglage_par_ecran');
reset role;
select pg_temp.entrer('espace-b', 'jerome@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.egal(public.moteur_lecture_factures(), 'notre_code', '7b.6 : l''espace B, sans ligne, lit par notre code');
select pg_temp.egal((select count(*)::int from public.reglages_lecture_factures), 0, '7b.6 : l''espace B ne voit pas la ligne de A (isolement)');
reset role;
-- robot_reflets (n8n) lit le réglage mais ne l'écrit pas ; robot_lecture et robot_courrier n'y touchent pas.
select pg_temp.entrer('espace-a', 'n8n');
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
select pg_temp.doit_echouer('select public.regler_lecture_factures_moteur(''n8n'', ''jerome@exemple.test'')', null);
select pg_temp.doit_echouer('update public.reglages_lecture_factures set lecture_factures_moteur = ''n8n''', null);
reset role;
select pg_temp.entrer('espace-a', 'robot:courrier');
set role robot_courrier;
select pg_temp.doit_echouer('select lecture_factures_moteur from public.reglages_lecture_factures', null);
reset role;

-- ------------------------------------------------------------------ Registre et mode d'emploi : les deux tables sont inscrites
select public.preparer_espaces();
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(distinct nom_table)::int from public.registre_tables where nom_table in ('factures_lectures_courrier', 'reglages_lecture_factures')), 2, '7b.11 : les deux tables sont au registre');
  perform pg_temp.egal((select count(distinct objet)::int from public.mode_emploi_objets where objet in ('factures_lectures_courrier', 'reglages_lecture_factures')), 2, '7b.11 : les deux tables ont leur mode d''emploi');
end $$;
reset role;
