-- 139 : la lecture du numéro des bons de livraison scannés (migration 139, rapprochement des BL, PR A). Données INVENTÉES seulement (numéros, « Fournisseur 1 », adresses en exemple.test).
--   LA1   cle_bl : « BL-000123 », « bl 123 », « Bon de livraison N° 000123 », « BL000123 » et « 123 » donnent « 123 » ; « 1230 » reste différent ; « BL », « - », vide, sans chiffre : null ;
--   LA2   les trois tables : espace_id, sécurité par ligne forcée, une seule règle, journal, ajout seul (modification et suppression refusées), registre, mode d'emploi, droits rôle par rôle ;
--         seule la lecture automatique (robot_lecture, voie robot:lecture) ajoute ; une saisie de personne est refusée sans sa porte ;
--   LA3   la valeur courante (v_bl_recus) : dernière saisie d'une personne postérieure à la dernière remise, sinon dernière lecture de l'IA ; numero_lu_ia jamais effacé ;
--   LA5   un BL illisible : état « illisible » et raison (pas_de_numero, numero_ambigu, document_illisible, type_non_lu, a_separer) avec sa phrase ; lignes incohérentes refusées ;
--   LA6   une seule lecture automatique par BL et par essai, un seul « commencé » par BL et par essai (la base refuse le second) ;
--   LA8   l'existant n'est JAMAIS lu d'office : reprise par lots, essai à blanc (rien d'écrit, nombre et coût estimé), puis le lot ; achats_bl_recus jamais modifiée ;
--   LA12  cloisonnement : un autre espace ne voit ni ne remplit rien ;
--   139.R le retour arrière (scripts/139-revenir.sql) puis la réinstallation (deux fois) ; le second rejeu n'avance pas la date d'installation ;
--   LA10  les requêtes du service (lecture-bl.js) jouées mot pour mot sous leur rôle : liste « à lire », verrous, essais, compte du jour, clés, coût, lecture.
\ir aides.inc

create temp table fix_139 (cle text primary key, id uuid);
grant select, insert on fix_139 to public;
create or replace function pg_temp.bl_139(p_espace text, p_cle text, p_mime text default 'application/pdf') returns uuid language plpgsql as $$
declare v_c uuid := gen_random_uuid(); v_p uuid := gen_random_uuid(); v_id uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le)
    values ('courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p, 'bl-' || p_cle || '.pdf', p_mime, now() - interval '1 day')
    returning id into v_id;
  insert into fix_139 values (p_cle, v_id);
  return v_id;
end $$;
select pg_temp.bl_139('espace-a', 'a1');
select pg_temp.bl_139('espace-a', 'a2');
select pg_temp.bl_139('espace-a', 'a3', 'image/jpeg');
select pg_temp.bl_139('espace-a', 'a4');
select pg_temp.bl_139('espace-a', 'a5');
select pg_temp.bl_139('espace-b', 'b1');
select pg_temp.entrer('espace-a', 'alice@exemple.test');   -- l'empreinte des BL de l'espace A (en mode Cloud SQL, la sécurité par ligne vaut aussi pour le propriétaire)
create temp table avant_139 as select md5(string_agg(to_jsonb(b)::text, '|' order by b.id)) as m from public.achats_bl_recus b where b.espace_id = 'espace-a';
grant select on avant_139 to public;

-- LA1
do $$
begin
  perform pg_temp.egal(public.cle_bl('BL-000123'), '123', 'LA1 : BL-000123');
  perform pg_temp.egal(public.cle_bl('bl 123'), '123', 'LA1 : bl 123');
  perform pg_temp.egal(public.cle_bl('123'), '123', 'LA1 : 123');
  perform pg_temp.egal(public.cle_bl('Bon de livraison N° 000123'), '123', 'LA1 : Bon de livraison N° 000123');
  perform pg_temp.egal(public.cle_bl('BL000123'), '123', 'LA1 : BL collé au numéro');
  perform pg_temp.egal(public.cle_bl('BL / 12-3'), '123', 'LA1 : barres et tirets retirés');
  perform pg_temp.egal(public.cle_bl('Numéro 0045A'), '45A', 'LA1 : mot d''en-tête accentué, lettres gardées');
  perform pg_temp.egal(public.cle_bl('1230'), '1230', 'LA1 : 1230 reste 1230');
  perform pg_temp.egal(public.cle_bl('1230') = public.cle_bl('123'), false, 'LA1 : 1230 différent de 123');
  perform pg_temp.egal(public.cle_bl('BL'), null::text, 'LA1 : BL seul');
  perform pg_temp.egal(public.cle_bl('-'), null::text, 'LA1 : tiret seul');
  perform pg_temp.egal(public.cle_bl(''), null::text, 'LA1 : vide');
  perform pg_temp.egal(public.cle_bl(null), null::text, 'LA1 : null');
  perform pg_temp.egal(public.cle_bl('ABCD'), null::text, 'LA1 : aucun chiffre');
  perform pg_temp.egal(public.cle_bl('BL 7'), null::text, 'LA1 : moins de 2 caractères');
  perform pg_temp.egal(public.bl_raison_texte('type_non_lu'), 'Ce type de fichier (photo) n''est pas encore lu : saisis le numéro toi-même.', 'LA5 : phrase de type_non_lu');
  perform pg_temp.egal(public.bl_raison_texte('inconnue'), null::text, 'LA5 : code inconnu sans phrase');
  perform pg_temp.egal((select count(*)::int from unnest(public.liste_bl_lectures_raisons()) r where public.bl_raison_texte(r) is null), 0, 'LA5 : chaque raison d''illisible a sa phrase');
end $$;

-- LA2 : la structure et les droits
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_t text;
begin
  foreach v_t in array array['achats_bl_lectures', 'achats_bl_lectures_commencees', 'achats_bl_reprises'] loop
    perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = format('public.%I', v_t)::regclass), true, 'LA2 : sécurité par ligne forcée ' || v_t);
    perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = format('public.%I', v_t)::regclass and a.attname = 'espace_id'), true, 'LA2 : espace_id obligatoire ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = format('public.%I', v_t)::regclass), 1, 'LA2 : une seule règle ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = format('public.%I', v_t)::regclass and g.tgname = 'zz_socle_journal'), 1, 'LA2 : journal ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = format('public.%I', v_t)::regclass and g.tgname like '%ajout_seul'), 1, 'LA2 : ajout seul ' || v_t);
    perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = v_t and nature = 'source' and archive_le is null), 1, 'LA2 : au registre ' || v_t);
    perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = v_t and archive_le is null), 1, 'LA2 : au mode d''emploi ' || v_t);
    perform pg_temp.egal(has_table_privilege('porte', format('public.%I', v_t), 'SELECT'), true, 'LA2 : la porte lit ' || v_t);
    perform pg_temp.egal(has_table_privilege('porte', format('public.%I', v_t), 'INSERT') or has_table_privilege('porte', format('public.%I', v_t), 'UPDATE')
      or has_table_privilege('porte', format('public.%I', v_t), 'DELETE'), false, 'LA2 : la porte n''écrit pas ' || v_t);
    perform pg_temp.egal(has_table_privilege('robot_lecture', format('public.%I', v_t), 'UPDATE') or has_table_privilege('robot_lecture', format('public.%I', v_t), 'DELETE'), false, 'LA2 : robot_lecture ne modifie ni ne supprime ' || v_t);
    perform pg_temp.egal(has_table_privilege('robot_reflets', format('public.%I', v_t), 'SELECT') or has_table_privilege('robot_reflets', format('public.%I', v_t), 'INSERT'), false, 'LA2 : n8n n''a aucun droit ' || v_t);
    perform pg_temp.egal(has_table_privilege('indicateurs', format('public.%I', v_t), 'SELECT') or has_table_privilege('robot_courrier', format('public.%I', v_t), 'SELECT'), false, 'LA2 : indicateurs et robot_courrier : rien ' || v_t);
  end loop;
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.achats_bl_reprises', 'SELECT'), false, 'LA2 : robot_lecture ne lit pas les reprises');
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.achats_bl_recus', 'SELECT'), false, 'LA2 : robot_lecture ne lit toujours pas achats_bl_recus');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_bl_recus', 'SELECT'), true, 'LA2 : la porte lit la vue (dans son espace : test 02)');
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.v_bl_recus', 'SELECT') or has_table_privilege('robot_lecture', 'public.v_bl_recus', 'SELECT'), false, 'LA2 : n8n et la lecture ne lisent pas la vue');
  perform pg_temp.egal(has_function_privilege('porte', 'public.bl_reprise_preparer(integer, boolean)', 'execute') or has_function_privilege('robot_lecture', 'public.bl_reprise_preparer(integer, boolean)', 'execute'),
    false, 'LA8 : la reprise est réservée au compte propriétaire');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and p.proname in ('cle_bl', 'bl_raison_texte', 'bl_lecture_depuis', 'bl_reprise_preparer', 'achats_bl_lectures_garde')), 0, 'LA2 : aucune fonction SECURITY DEFINER');
end $$;

-- LA2, LA5, LA6 : les écritures de la lecture automatique (rôle robot_lecture, voie robot:lecture)
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_a1 uuid := (select id from fix_139 where cle = 'a1'); v_a2 uuid := (select id from fix_139 where cle = 'a2'); v_a3 uuid := (select id from fix_139 where cle = 'a3');
  v_a4 uuid := (select id from fix_139 where cle = 'a4'); v_r text;
begin
  insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (v_a1, 1, 'commencee');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (%L, 1, ''commencee'')', v_a1), null);   -- LA6
  insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (v_a1, 1, 'rendue'), (v_a1, 1, 'reprise');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (%L, 4, ''commencee'')', v_a1), null);   -- 3 essais au plus
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, essai, modele, lecture_ref)
    values (v_a1, 'ia', 'lecture', 'BL-000123', 'Fournisseur 1', '123456789', '2032-03-01', 'lu', 1, 'exemple/modele', v_a1 || '/1');
  perform pg_temp.egal((select cle from public.achats_bl_lectures where bl_recu_id = v_a1), '123', 'LA4 : la clé est calculée par la base');
  perform pg_temp.egal((select par_ou from public.achats_bl_lectures where bl_recu_id = v_a1), 'robot:lecture', 'LA2 : par où noté');
  -- LA6 : une seconde lecture du même essai est refusée par la base.
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''124'', ''lu'', 1, ''%s/1'')', v_a1, v_a1), null);
  -- LA5 : chaque raison d'illisible s'écrit (sans numéro), avec sa phrase.
  foreach v_r in array array['pas_de_numero', 'numero_ambigu', 'document_illisible'] loop
    insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, modele, lecture_ref)
      values (v_a2, 'ia', 'lecture', 'illisible', v_r, 1 + (select count(*)::int from public.achats_bl_lectures where bl_recu_id = v_a2), 'exemple/modele', v_a2 || '/' || v_r);
  end loop;
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, modele, lecture_ref)
    values ((select id from fix_139 where cle = 'a5'), 'ia', 'lecture', 'illisible', 'a_separer', 1, 'exemple/modele', 'a5/1');
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, lecture_ref) values (v_a3, 'ia', 'lecture', 'illisible', 'type_non_lu', 1, v_a3 || '/1');
  -- LA5 : lignes incohérentes refusées.
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''lu'', null, 1, ''x'')', v_a4), null);   -- lu sans numéro
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''BL'', ''lu'', 1, ''x'')', v_a4), null);   -- numéro sans chiffre
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''illisible'', 1, ''x'')', v_a4), null);   -- illisible sans raison
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''illisible'', ''inventee'', 1, ''x'')', v_a4), null);   -- raison hors liste
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, lecture_ref) values (%L, ''ia'', ''lecture'', ''55'', ''lu'', ''x'')', v_a4), null);   -- ia sans essai
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, siren, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''55'', ''lu'', ''12345'', 1, ''x'')', v_a4), null);   -- SIREN invalide
  -- LA2 : une saisie de personne est refusée sans sa porte (PR B) ; la colonne calculée ne s'écrit pas.
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat) values (%L, ''personne'', ''saisie'', ''55'', ''lu'')', v_a4), 'bl_voie_refusee');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, cle, etat, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''55'', ''99'', ''lu'', 1, ''x'')', v_a4), null);
  -- LA2 : ajout seul.
  perform pg_temp.doit_echouer('update public.achats_bl_lectures set numero = ''999''', null);
  perform pg_temp.doit_echouer('delete from public.achats_bl_lectures', null);
  perform pg_temp.doit_echouer('update public.achats_bl_lectures_commencees set essai = 2', null);
  perform pg_temp.doit_echouer('delete from public.achats_bl_lectures_commencees', null);
  -- robot_lecture ne lit ni n'écrit les reprises, et ne lit pas les BL reçus.
  perform pg_temp.doit_echouer('select 1 from public.achats_bl_reprises', null);
  perform pg_temp.doit_echouer('select 1 from public.achats_bl_recus', null);
end $$;
reset role;
-- robot_lecture par une autre voie : refusé par la garde.
select set_config('app.par_ou', 'ecran', false);
set role robot_lecture;
do $$ begin
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (%L, 1, ''commencee'')', (select id from fix_139 where cle = 'a4')), 'bl_voie_refusee');
end $$;
reset role;
-- La porte : lit, n'écrit pas (même par la voie robot:lecture).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'robot:routine', false);
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures), 6, 'LA2 : la porte lit les lectures de son espace');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''illisible'', ''pas_de_numero'', 1, ''x'')', (select id from fix_139 where cle = 'a4')), null);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (%L, 1, ''commencee'')', (select id from fix_139 where cle = 'a4')), null);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_reprises (bl_recu_id, lot) values (%L, gen_random_uuid())', (select id from fix_139 where cle = 'a4')), null);
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- LA3 : la valeur courante (lue ici par le propriétaire ; les saisies sont posées avec le réglage local de la future porte de la PR B)
do $$
declare v_a1 uuid := (select id from fix_139 where cle = 'a1'); v public.v_bl_recus%rowtype;
begin
  select * into v from public.v_bl_recus where bl_recu_id = v_a1;
  perform pg_temp.egal(v.numero, 'BL-000123', 'LA3 : sans saisie, la lecture de l''IA');
  perform pg_temp.egal(v.numero_origine, 'ia', 'LA3 : origine ia');
  perform pg_temp.egal(v.numero_lu_ia, 'BL-000123', 'LA3 : lu par l''IA');
  perform set_config('app.bl_par_fonction', 'oui', true);
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat) values (v_a1, 'personne', 'saisie', '456', 'lu');
  select * into v from public.v_bl_recus where bl_recu_id = v_a1;
  perform pg_temp.egal(v.numero, '456', 'LA3 : la saisie d''une personne passe devant');
  perform pg_temp.egal(v.numero_origine, 'personne', 'LA3 : origine personne');
  perform pg_temp.egal(v.numero_lu_ia, 'BL-000123', 'LA3 : la lecture de l''IA reste visible');
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste) values (v_a1, 'personne', 'remise');
  select * into v from public.v_bl_recus where bl_recu_id = v_a1;
  perform pg_temp.egal(v.numero, 'BL-000123', 'LA3 : après une remise, la valeur lue revient');
  perform pg_temp.egal(v.cle, '123', 'LA3 : et sa clé');
  insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat) values (v_a1, 'personne', 'saisie', '789', 'lu');
  select * into v from public.v_bl_recus where bl_recu_id = v_a1;
  perform pg_temp.egal(v.numero, '789', 'LA3 : une saisie postérieure à la remise passe devant');
  perform set_config('app.bl_par_fonction', '', true);
  select * into v from public.v_bl_recus where bl_recu_id = (select id from fix_139 where cle = 'a3');
  perform pg_temp.egal(v.etat || ':' || v.raison || ':' || v.raison_texte, 'illisible:type_non_lu:' || public.bl_raison_texte('type_non_lu'), 'LA5 : la photo dit pourquoi');
  select * into v from public.v_bl_recus where bl_recu_id = (select id from fix_139 where cle = 'a4');
  perform pg_temp.egal(v.bl_recu_id is not null and v.numero is null and v.etat is null, true, 'LA5 : un BL pas encore lu reste dans la vue (jamais absent)');
  perform pg_temp.egal((select count(*)::int from public.v_bl_recus), (select count(*)::int from public.achats_bl_recus), 'LA3 : une ligne par BL scanné');
  -- LA2 : remise avec un numéro, saisie sans numéro : refusées.
  perform set_config('app.bl_par_fonction', 'oui', true);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero) values (%L, ''personne'', ''remise'', ''12'')', v_a1), null);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat) values (%L, ''personne'', ''saisie'', ''lu'')', v_a1), null);
  perform set_config('app.bl_par_fonction', '', true);
end $$;

-- LA8 : la reprise de l'existant (compte propriétaire). Les BL de ce test ont été rangés APRÈS l'installation : on avance la date pour les rendre « d'avant ».
do $$ begin
  execute format('create or replace function public.bl_lecture_depuis() returns timestamptz language sql immutable parallel safe as %L', format('select %L::timestamptz', clock_timestamp() + interval '1 hour'));
end $$;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare r jsonb; v_avant int := (select count(*) from public.achats_bl_reprises);
begin
  -- a1, a2, a3, a5 ont déjà une lecture : seul a4 reste à reprendre dans espace-a.
  r := public.bl_reprise_preparer(10, false);
  perform pg_temp.egal((r ->> 'a_reprendre')::int, 1, 'LA8 : essai à blanc : nombre de BL à reprendre');
  perform pg_temp.egal((r ->> 'lot')::int, 1, 'LA8 : essai à blanc : taille du lot');
  perform pg_temp.egal((r ->> 'ecrit')::boolean, false, 'LA8 : essai à blanc : rien d''écrit');
  perform pg_temp.egal(r -> 'cout_estime_eur', 'null'::jsonb, 'LA8 : aucune lecture payée : coût inconnu (jamais inventé)');
  perform pg_temp.egal(r ->> 'texte' like '%inconnu%Essai à blanc%', true, 'LA8 : le texte le dit');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_reprises), v_avant, 'LA8 : essai à blanc : aucune ligne');
  perform pg_temp.doit_echouer('select public.bl_reprise_preparer(0, false)', 'bl_lot_invalide');
  perform pg_temp.doit_echouer('select public.bl_reprise_preparer(501, false)', 'bl_lot_invalide');
end $$;
-- Deux lectures de BL déjà payées (0,01 € et 0,03 €) : l'estimation est leur moyenne × le lot.
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
insert into public.couts_ia (workflow, etape, modele, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref)
  values ('lecture-bl', 'lecture', 'exemple/modele', 0.01, 0.9, '2026-12-03', 'openrouter', 'essai-139-1', 'x/1'), ('lecture-bl', 'lecture', 'exemple/modele', 0.03, 0.9, '2026-12-03', 'openrouter', 'essai-139-2', 'y/1');
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'migration');
do $$
declare r jsonb;
begin
  r := public.bl_reprise_preparer(10, false);
  perform pg_temp.egal((r ->> 'cout_estime_eur')::numeric, 0.02::numeric, 'LA8 : coût estimé = moyenne × lot');
  perform pg_temp.egal(r ->> 'base_du_cout', 'lectures de BL déjà payées', 'LA8 : la base de l''estimation est dite');
  r := public.bl_reprise_preparer(10, true);
  perform pg_temp.egal((r ->> 'ecrit')::boolean, true, 'LA8 : le lot est écrit');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_reprises where bl_recu_id = (select id from fix_139 where cle = 'a4')), 1, 'LA8 : a4 est demandé');
  r := public.bl_reprise_preparer(10, true);
  perform pg_temp.egal((r ->> 'a_reprendre')::int, 0, 'LA8 : un BL n''est jamais demandé deux fois');
  perform pg_temp.egal((r ->> 'ecrit')::boolean, false, 'LA8 : lot vide : rien d''écrit');
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_reprises (bl_recu_id, lot) values (%L, gen_random_uuid())', (select id from fix_139 where cle = 'a1')), 'bl_voie_refusee');
  perform pg_temp.egal((select md5(string_agg(to_jsonb(b)::text, '|' order by b.id)) from public.achats_bl_recus b where b.espace_id = 'espace-a'), (select m from avant_139), 'LA8 : achats_bl_recus n''a pas changé');
end $$;

-- LA12 : cloisonnement
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select set_config('app.par_ou', 'robot:routine', false);
set role porte;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures), 0, 'LA12 : B ne voit aucune lecture de A');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures_commencees), 0, 'LA12 : B ne voit aucun essai de A');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_reprises), 0, 'LA12 : B ne voit aucune reprise de A');
end $$;
reset role;
select pg_temp.entrer('espace-b', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$ begin
  -- Un BL de A, écrit depuis B : le lien (espace, BL) n'existe pas dans B.
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures (bl_recu_id, origine, geste, etat, raison, essai, lecture_ref) values (%L, ''ia'', ''lecture'', ''illisible'', ''pas_de_numero'', 2, ''x'')', (select id from fix_139 where cle = 'a4')), null);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (%L, 2, ''commencee'')', (select id from fix_139 where cle = 'a4')), null);
end $$;
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-b', 'migration');
do $$ begin
  perform pg_temp.egal((public.bl_reprise_preparer(10, false) ->> 'a_reprendre')::int, 1, 'LA12 : la reprise de B ne compte que le BL de B');
end $$;

-- 139.R : retour arrière, puis réinstallation (deux fois) : tables vides, registre réactivé, aucune autre donnée touchée.
select pg_temp.entrer(null, 'migration');
\ir ../scripts/246-revenir.sql   -- 246 lit les vues des bons : son retour arrière se joue avant (fiche d'un bon : test 246_fiche_bon.sql)
\ir ../scripts/242-revenir.sql   -- 242 aussi, avant 179 et 157
\ir ../scripts/235-revenir.sql   -- 235 lit le rapprochement : son retour arrière se joue avant
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/222-revenir.sql   -- 222 lit les vues de 157 et 179 : son retour arrière se joue avant le leur
\ir ../scripts/180-revenir.sql
\ir ../scripts/179-revenir.sql
\ir ../scripts/157-revenir.sql
\ir ../scripts/139-revenir.sql
do $$ begin
  perform pg_temp.egal(to_regclass('public.achats_bl_lectures') is null and to_regclass('public.achats_bl_reprises') is null and to_regprocedure('public.cle_bl(text)') is null, true, '139.R : tables et fonctions retirées');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');   -- lu dans l'espace A (en mode Cloud SQL, la sécurité par ligne vaut aussi pour le propriétaire)
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'achats_bl_lectures' and archive_le is null), 0, '139.R : registre archivé');
  perform pg_temp.egal((select count(*)::int from public.couts_ia where workflow = 'lecture-bl'), 2, '139.R : les coûts payés restent');
  perform pg_temp.egal((select count(*)::int from public.achats_bl_recus where espace_id = 'espace-a'), 5, '139.R : les cinq BL de A sont là');
end $$;
select pg_temp.entrer(null, 'migration');
\ir ../migrations/139_bl_lectures.sql
select public.bl_lecture_depuis()::text as depuis_139 \gset
\ir ../migrations/139_bl_lectures.sql
\ir aides.inc
select pg_temp.egal(public.bl_lecture_depuis()::text, :'depuis_139', '139.R : un rejeu n''avance PAS la date d''installation (sinon des BL déjà là passeraient en lecture payante)');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.achats_bl_lectures), 0, '139.R : réinstallée vide');
  perform pg_temp.egal((select count(*)::int from public.registre_tables where espace_id = 'espace-a' and nom_table = 'achats_bl_lectures' and archive_le is null), 1, '139.R : registre réactivé');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_objets where espace_id = 'espace-a' and objet = 'achats_bl_reprises' and archive_le is null), 1, '139.R : mode d''emploi réactivé');
end $$;

-- LA10 (base) : les requêtes du service (functions/src/base/lecture-bl.js), jouées MOT POUR MOT sous leur rôle et leur voie (tests/bl-lecture.test.js vérifie que les textes sont identiques).
-- La date d'installation vient d'être reposée par la réinstallation : a1 à a5 sont « d'avant » ; n1, n2, n3 sont rangés après ; a4 est demandé en reprise.
select pg_temp.bl_139('espace-a', 'n1');
select pg_temp.bl_139('espace-a', 'n2');
select pg_temp.bl_139('espace-a', 'n3');
select pg_temp.entrer('espace-a', 'migration');
select set_config('app.bl_reprise_par_fonction', 'oui', false);
insert into public.achats_bl_reprises (bl_recu_id, lot) select id, gen_random_uuid() from fix_139 where cle = 'a4';
select set_config('app.bl_reprise_par_fonction', '', false);
-- La lecture automatique (robot_lecture, voie robot:lecture) : réserver, compter le jour, ranger le coût et la lecture.
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_n2 uuid := (select id from fix_139 where cle = 'n2'); v_n3 uuid := (select id from fix_139 where cle = 'n3'); v_n1 uuid := (select id from fix_139 where cle = 'n1');
  v_b boolean; v_n int; v_e int; v_g text; v_r int; v_txt text; v_cles text;
begin
  execute $q$select pg_try_advisory_xact_lock(hashtextextended($1, 0)) as pris$q$ using 'lecture_bl:espace-a:' || v_n3 into v_b;
  perform pg_temp.egal(v_b, true, 'LA6 (base) : le verrou du BL est pris');
  execute $q$select pg_advisory_xact_lock(hashtextextended($1, 0))$q$ using 'lecture_bl_jour:espace-a';
  execute $q$select exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = $1) as fini$q$ using v_n3 into v_b;
  perform pg_temp.egal(v_b, false, 'LA4 (base) : n3 pas encore lu');
  execute $q$insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values ($1, $2, $3)$q$ using v_n3, 1, 'commencee';
  execute $q$insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values ($1, $2, $3)$q$ using v_n2, 1, 'commencee';
  execute $q$with debut as (select date_trunc('day', clock_timestamp() at time zone 'Europe/Paris') at time zone 'Europe/Paris' as t) select count(distinct w.bl_recu_id)::int as n, coalesce(bool_or(w.bl_recu_id = $1), false) as deja from public.achats_bl_lectures_commencees w, debut where w.le >= debut.t and w.geste in ('commencee', 'reprise')$q$ using v_n2 into v_n, v_b;
  perform pg_temp.egal(v_n || ':' || v_b, '2:true', 'LA7 (base) : deux BL commencés aujourd''hui, n2 déjà compté');
  execute $q$with debut as (select date_trunc('day', clock_timestamp() at time zone 'Europe/Paris') at time zone 'Europe/Paris' as t) select count(distinct w.bl_recu_id)::int as n, coalesce(bool_or(w.bl_recu_id = $1), false) as deja from public.achats_bl_lectures_commencees w, debut where w.le >= debut.t and w.geste in ('commencee', 'reprise')$q$ using v_n1 into v_n, v_b;
  perform pg_temp.egal(v_n || ':' || v_b, '2:false', 'LA7 (base) : n1 pas encore compté');
  execute $q$select d.essai, d.geste, (clock_timestamp() - d.le) < case when d.geste = 'rendue' then make_interval(mins => 8) else make_interval(mins => (array[8,60,360])[d.essai]) end as attend, (select count(*)::int from public.achats_bl_lectures_commencees r where r.bl_recu_id = $1 and r.essai = d.essai and r.geste = 'rendue') as rendus from (select w.essai, w.geste, w.le from public.achats_bl_lectures_commencees w where w.bl_recu_id = $1 order by w.ordre desc limit 1) d$q$ using v_n2 into v_e, v_g, v_b, v_r;
  perform pg_temp.egal(v_e || ':' || v_g || ':' || v_b || ':' || v_r, '1:commencee:true:0', 'LA6 (base) : dernier essai de n2, en attente');
  execute $q$select d.essai, d.geste, (clock_timestamp() - d.le) < case when d.geste = 'rendue' then make_interval(mins => 8) else make_interval(mins => (array[8,60,360])[d.essai]) end as attend, (select count(*)::int from public.achats_bl_lectures_commencees r where r.bl_recu_id = $1 and r.essai = d.essai and r.geste = 'rendue') as rendus from (select w.essai, w.geste, w.le from public.achats_bl_lectures_commencees w where w.bl_recu_id = $1 order by w.ordre desc limit 1) d$q$ using v_n1 into v_e, v_g, v_b, v_r;
  perform pg_temp.egal(v_e is null, true, 'LA6 (base) : n1 sans essai');
  v_cles := '';
  for v_txt, v_g in execute $q$select u.x as numero, public.cle_bl(u.x) as cle from unnest($1::text[]) with ordinality u(x, i) order by u.i$q$ using array['7', 'BL 4521', 'N° 004521'] loop
    v_cles := v_cles || v_txt || '=' || coalesce(v_g, '∅') || '|';
  end loop;
  perform pg_temp.egal(v_cles, '7=∅|BL 4521=4521|N° 004521=4521|', 'LA5 (base) : une clé par numéro, dans l''ordre rendu (« 7 » n''en a pas)');
  execute $q$insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, lecture_ref) values (null, null, null, 'lecture-bl', 'lecture', 'planifie', 1, $1, $2, $3, $4, $5, $6, $7, 'openrouter', $8, $9)$q$ using 'exemple/modele', 1000, 50, 'espacea - achats', 0.0018::numeric, 0.9::numeric, '2026-12-03'::date, 'gen-139', v_n3 || '/1';
  execute $q$insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, fournisseur, siren, date_bon, etat, raison, essai, modele, lecture_ref) values ($1, 'ia', 'lecture', $2, $3, $4, $5::date, $6, $7, $8, $9, $10)$q$ using v_n3, 'BL 4521', 'Négoce Exemple', '123456782', '2026-12-01', 'lu', null::text, 1, 'exemple/modele', v_n3 || '/1';
  execute $q$select exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = $1) as fini$q$ using v_n3 into v_b;
  perform pg_temp.egal(v_b, true, 'LA4 (base) : n3 lu');
  perform pg_temp.egal((select cle from public.achats_bl_lectures where bl_recu_id = v_n3), '4521', 'LA4 (base) : clé calculée');
end $$;
reset role;
select set_config('app.par_ou', '', false);
-- La liste « à lire » (porte, voie robot:routine, lecture seule).
select pg_temp.entrer('espace-a', 'routine');
select set_config('app.par_ou', 'robot:routine', false);
set role porte;
do $$
declare v_ids text := ''; r record;
begin
  for r in execute $q$select b.id, b.fichier_path, b.type_mime from public.achats_bl_recus b where (b.cree_le >= public.bl_lecture_depuis() or exists (select 1 from public.achats_bl_reprises r where r.bl_recu_id = b.id)) and not exists (select 1 from public.achats_bl_lectures l where l.bl_recu_id = b.id) and exists (select 1 from public.v_bl_recus v where v.bl_recu_id = b.id) and not exists (select 1 from (select w.essai, w.geste, w.le from public.achats_bl_lectures_commencees w where w.bl_recu_id = b.id order by w.ordre desc limit 1) d where (clock_timestamp() - d.le) < case when d.geste = 'rendue' then make_interval(mins => 8) else make_interval(mins => (array[8,60,360])[d.essai]) end) order by b.recu_le, b.id limit $1$q$ using 30 loop
    v_ids := v_ids || (select cle from fix_139 where id = r.id) || ',';
  end loop;
  perform pg_temp.egal(v_ids, 'a4,n1,', 'LA10 (base) : à lire = demandés en reprise (a4) + rangés après l''installation (n1), du plus ancien au plus récent ; ni les BL d''avant, ni un essai récent (n2), ni un BL lu (n3)');
end $$;
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.couts_ia where workflow = 'lecture-bl' and source_ref = 'gen-139' and lecture_ref = (select id from fix_139 where cle = 'n3') || '/1'), 1, 'LA4 (base) : le coût est rangé et relié à sa lecture');
end $$;
