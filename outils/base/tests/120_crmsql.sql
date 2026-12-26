-- 120 : le répertoire cœur « crmsql_ » (migration 120, brief C1). Données INVENTÉES seulement (espaces espace-a / espace-b / espace-c, personne-a@exemple.test, « Société A »).
-- Chaque message d'échec commence par le numéro du critère (C1-n). Joué dans les trois modes de tester.js (le mode « comme Cloud SQL » : compte ni superutilisateur ni BYPASSRLS).
-- Le test COMMENCE par l'état A (la base neuve : toutes les migrations jouées deux fois), puis rejoue 007 seule (état B : 007 redonne l'écriture à robot_reflets) puis 120 seule
-- (état C), comme le test 116.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '120s';

create or replace function pg_temp.tables120() returns text[] language sql immutable as
$$ select array['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'] $$;

-- Les droits observés : pour chaque rôle, cinq lettres par table (select, insert, update, delete, truncate) puis le droit d'exécuter la fonction de création.
create or replace function pg_temp.droits120() returns text language plpgsql as $$
declare v_r text; v_t text; v_s text := '';
begin
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    v_s := v_s || v_r || '=';
    foreach v_t in array pg_temp.tables120() loop
      v_s := v_s || case when has_table_privilege(v_r, 'public.' || v_t, 'select') then 's' else '-' end
                 || case when has_table_privilege(v_r, 'public.' || v_t, 'insert') then 'i' else '-' end
                 || case when has_table_privilege(v_r, 'public.' || v_t, 'update') then 'u' else '-' end
                 || case when has_table_privilege(v_r, 'public.' || v_t, 'delete') then 'd' else '-' end
                 || case when has_table_privilege(v_r, 'public.' || v_t, 'truncate') then 't' else '-' end || ',';
    end loop;
    v_s := v_s || (select count(*) filter (where has_function_privilege(v_r, p.oid, 'execute')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%')::text || ';';
  end loop;
  return v_s;
end $$;
-- Les droits attendus. État B (juste après un rejeu de 007 seule) : robot_reflets écrit de nouveau et tout le monde exécute ; indicateurs lit ; robot_courrier et robot_lecture : rien.
create or replace function pg_temp.droits120_attendus(p_etat text) returns text language plpgsql as $$
declare v_r text; v_s text := ''; v_t text; v_l text;
begin
  foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    v_l := case when v_r = 'porte' then 'siu--' when v_r = 'robot_reflets' and p_etat = 'B' then 'siu--' when v_r in ('robot_reflets', 'indicateurs') then 's----' else '-----' end;
    v_s := v_s || v_r || '=';
    foreach v_t in array pg_temp.tables120() loop v_s := v_s || v_l || ','; end loop;
    v_s := v_s || case when v_r = 'porte' or (p_etat = 'B' and v_r in ('robot_reflets', 'indicateurs')) then (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%') else 0 end::text || ';';
  end loop;
  return v_s;
end $$;

-- Le nombre de lignes des cinq tables et du journal métier pour les trois espaces, compté par le compte propriétaire (un espace à la fois : la sécurité par ligne forcée vaut aussi pour lui).
create or replace function pg_temp.total120() returns text language plpgsql as $$
declare v_s text := ''; v_e text; v_t text; v_n integer;
begin
  foreach v_e in array array['espace-a', 'espace-b', 'espace-c'] loop
    perform set_config('app.espace_id', v_e, true);
    foreach v_t in array pg_temp.tables120() loop
      execute format('select count(*)::int from public.%I where espace_id = %L', v_t, v_e) into v_n;
      v_s := v_s || v_n || '/';
    end loop;
    select count(*)::int into v_n from public.journal_modifications where espace_id = v_e and table_nom like 'crmsql\_%'
                                                                           and table_nom <> 'crmsql_etiquettes';   -- (depuis la 129, rejouer 120 puis 129 repose puis retire les cinq anciennes étiquettes : le journal des étiquettes n'est pas comparé ; leurs lignes, elles, le sont)
    v_s := v_s || v_n || ';';
  end loop;
  perform set_config('app.espace_id', '', true);
  return v_s;
end $$;

-- C1-6 : un robot essaie d'écrire de trois façons. (i) insert et update directs ; (ii) la fonction de création ; (iii) il pose lui-même la marque du cadenas puis écrit en direct.
-- p_detail : le refus attendu (null = tout refus convient, comme « permission denied »).
create or replace function pg_temp.essai_robot(p_role text, p_detail text) returns void language plpgsql as $$
declare v_t text; v_ins text; v_upd text; v_n integer;
begin
  execute format('set role %I', p_role);
  perform set_config('app.utilisateur', 'n8n', false);
  perform set_config('app.espace_id', 'espace-a', false);
  foreach v_t in array pg_temp.tables120() loop
    v_ins := case v_t
      when 'crmsql_personnes_etiquettes' then 'insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (gen_random_uuid(), gen_random_uuid())'
      when 'crmsql_organisations_etiquettes' then 'insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) values (gen_random_uuid(), gen_random_uuid())'
      else format('insert into public.%I (nom) values (%L)', v_t, 'Robot ' || v_t) end;
    v_upd := case when v_t in ('crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes') then format('update public.%I set actif = false', v_t) else format('update public.%I set nom = nom || %L', v_t, ' x') end;
    perform pg_temp.doit_echouer(v_ins, p_detail);
    perform pg_temp.doit_echouer(v_upd, p_detail);
    perform set_config('app.crmsql_porte', '1', true);   -- (iii) le robot pose lui-même la marque
    perform pg_temp.doit_echouer(v_ins, p_detail);
    perform pg_temp.doit_echouer(v_upd, p_detail);
    perform set_config('app.crmsql_porte', '', true);
  end loop;
  perform pg_temp.doit_echouer('select public.crmsql_creer_organisation(''Société robot'', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, ''n8n'')', p_detail);
  perform set_config('app.crmsql_porte', '1', true);
  perform pg_temp.doit_echouer('select public.crmsql_creer_organisation(''Société robot'', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, ''n8n'')', p_detail);
  perform pg_temp.doit_echouer('select public.crmsql_creer_personne(''Personne robot'', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, ''n8n'')', p_detail);
  perform set_config('app.crmsql_porte', '', true);
  reset role;
end $$;

-- Les aides ci-dessus servent aussi sous le rôle porte : on leur redonne le droit d'exécuter (comme à la fin de aides.inc).
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ C1-7 : les droits à l'état A (la base neuve)
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('A'), 'C1-7 droits à l''état A');

-- ------------------------------------------------------------------ C1-1 : les cinq tables, leurs colonnes, leur cadenas, leur sécurité par ligne
do $$
declare v_t text; v_c text;
begin
  foreach v_t in array pg_temp.tables120() loop
    perform pg_temp.egal((select c.relforcerowsecurity from pg_class c where c.oid = ('public.' || v_t)::regclass), true, 'C1-1 sécurité par ligne forcée : ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = v_t and p.policyname = 'espace_courant' and p.permissive = 'PERMISSIVE'), 1,
                         'C1-1 la règle espace_courant (permissive) : ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = v_t), 1, 'C1-1 C1-16 une seule règle, aucune règle restrictive : ' || v_t);
    foreach v_c in array array['espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou'] loop
      perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = ('public.' || v_t)::regclass and a.attname = v_c and not a.attisdropped), 1, 'C1-1 colonne ' || v_c || ' : ' || v_t);
    end loop;
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname = 'ab_crmsql_garde' and not g.tgisinternal), 1, 'C1-1 le cadenas ab_crmsql_garde : ' || v_t);
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname in ('aa_socle_pas_de_suppression', 'aa_socle_pas_de_truncate')), 2,
                         'C1-1 ni suppression ni vidage : ' || v_t);
  end loop;
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attnum) from pg_attribute a
                         where a.attrelid = 'public.crmsql_organisations'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname in ('nom', 'siren', 'numero_tva', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note')),
                       'nom:text:true,siren:text:false,numero_tva:text:false,email:text:false,telephone:text:false,adresse:text:false,code_postal:text:false,ville:text:false,note:text:false',
                       'C1-1 colonnes des organisations');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attnum) from pg_attribute a
                         where a.attrelid = 'public.crmsql_personnes'::regclass and a.attnum > 0 and not a.attisdropped
                           and a.attname in ('nom', 'organisation_id', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note')),
                       'nom:text:true,organisation_id:uuid:false,email:text:false,telephone:text:false,adresse:text:false,code_postal:text:false,ville:text:false,note:text:false',
                       'C1-1 colonnes des personnes');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attnum) from pg_attribute a
                         where a.attrelid = 'public.crmsql_etiquettes'::regclass and a.attnum > 0 and not a.attisdropped and a.attname in ('nom', 'couleur', 'code')),
                       'nom:text:true,couleur:text:false,code:text:false', 'C1-1 colonnes des étiquettes');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attnum) from pg_attribute a
                         where a.attrelid = 'public.crmsql_personnes_etiquettes'::regclass and a.attnum > 0 and not a.attisdropped and a.attname in ('personne_id', 'etiquette_id', 'actif')),
                       'personne_id:uuid:true,etiquette_id:uuid:true,actif:boolean:true', 'C1-1 colonnes des liens des personnes');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attnum) from pg_attribute a
                         where a.attrelid = 'public.crmsql_organisations_etiquettes'::regclass and a.attnum > 0 and not a.attisdropped and a.attname in ('organisation_id', 'etiquette_id', 'actif')),
                       'organisation_id:uuid:true,etiquette_id:uuid:true,actif:boolean:true', 'C1-1 colonnes des liens des organisations');
  -- Aucun SECURITY DEFINER dans les fonctions du répertoire.
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%' and p.prosecdef), 0, 'C1-1 aucune fonction « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%'), 20, 'C1-1 les 20 fonctions du répertoire');
  -- Les clés étrangères passent par (espace_id, ...).
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.contype = 'f' and k.conrelid in (select ('public.' || x)::regclass from unnest(pg_temp.tables120()) x)
                           and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = k.conrelid and a.attnum = any (k.conkey)) @> array['espace_id']), 5,
                       'C1-1 les cinq clés étrangères passent par espace_id');
  -- Les listes fermées (couleur, code) sont validées.
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid = 'public.crmsql_etiquettes'::regclass and k.conname in ('crmsql_etiquettes_couleur_liste', 'crmsql_etiquettes_code_liste') and k.convalidated), 2,
                       'C1-1 listes fermées de couleur et de code, validées');
end $$;

-- ------------------------------------------------------------------ C1-2, C1-3, C1-4 : la création par les fonctions, le journal, les six étiquettes
create temporary table t120 (cle text primary key, id uuid) on commit preserve rows;
grant all on t120 to public;
create temporary table j120 (cle text primary key, n integer) on commit preserve rows;
grant all on j120 to public;
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
declare v_o uuid; v_p uuid; v_client uuid; v_n integer; v_inv uuid; v_siren text := pg_temp.siren('1200001');
begin
  -- Avant la première création, l'espace n'a aucune étiquette (« à la première utilisation »).
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes), 0, 'C1-4 avant tout geste, l''espace n''a aucune étiquette');
  v_n := (select count(*)::int from public.journal_modifications where table_nom = 'crmsql_organisations');
  perform public.crmsql_poser_etiquettes_protegees();   -- depuis la 129 un type est obligatoire : les cinq types doivent exister avant la 1re fiche (l'écran les pose en les listant)
  v_o := public.crmsql_creer_organisation('  Société   A ', ' ' || substr(v_siren, 1, 3) || ' ' || substr(v_siren, 4) || ' ', 'fr 12 345678901', 'contact@exemple.test', '04 00 00 00 01',
                                          '1 rue des Essais', '04100', 'Ville A', 'Une note', array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes where code is not null), 5, 'C1-4 la 1re création pose les cinq types protégés');
  perform pg_temp.egal((select string_agg(code || ':' || nom, ',' order by code) from public.crmsql_etiquettes where code is not null),
                       'client_entreprise:Client entreprise,client_particulier:Client particulier,fournisseur:Fournisseur,organisme:Organisme,salarie:Salarié', 'C1-4 les noms et les codes attendus');
  perform pg_temp.egal((select string_agg(couleur, ',' order by code) from public.crmsql_etiquettes where code is not null), '#8a9bb4,#3fbf7f,#fd6455,#b98ee0,#ecbc06', 'C1-4 les couleurs de la palette, dans l''ordre');
  perform pg_temp.egal((select nom || '|' || siren || '|' || numero_tva || '|' || email || '|' || espace_id || '|' || cree_par || '|' || par_ou from public.crmsql_organisations where id = v_o),
                       'Société A|' || v_siren || '|FR12345678901|contact@exemple.test|espace-a|personne-a@exemple.test|ecran', 'C1-2 l''organisation est créée, rangée, avec l''espace, la personne et la voie');
  select e.id into v_client from public.crmsql_etiquettes e where e.code = 'client_particulier';
  v_p := public.crmsql_creer_personne('Personne A', v_o, 'personne@exemple.test', null, null, null, null, null, array[v_client], false, 'personne-a@exemple.test');
  perform pg_temp.egal((select p.organisation_id::text || '|' || p.par_ou from public.crmsql_personnes p where p.id = v_p), v_o::text || '|ecran', 'C1-2 la personne est créée, liée à l''organisation');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes l where l.personne_id = v_p and l.etiquette_id = v_client and l.actif), 1, 'C1-2 la personne porte l''étiquette demandée');
  -- Espaces invisibles (insécable, fine insécable, fine, cadratin) : devenus des espaces ; largeur nulle et repère d'ordre des octets : retirés.
  v_inv := public.crmsql_creer_organisation(chr(160) || 'Société' || chr(8239) || 'Invisible' || chr(8203) || chr(65279) || chr(8195), null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  perform pg_temp.egal((select nom from public.crmsql_organisations where id = v_inv), 'Société Invisible', 'C1-2 les espaces invisibles du nom sont retirés ou ramenés à une espace');
  -- Par l'assistant : par_ou = la voie utilisée.
  perform set_config('app.par_ou', 'assistant:claude', false);
  insert into t120 values ('org_assistant', public.crmsql_creer_organisation('Société Assistant', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test'));
  perform pg_temp.egal((select par_ou from public.crmsql_organisations where id = (select id from t120 where cle = 'org_assistant')), 'assistant:claude', 'C1-2 voie assistant:claude');
  perform pg_temp.egal((select par_ou from public.crmsql_organisations_etiquettes where organisation_id = (select id from t120 where cle = 'org_assistant')), 'assistant:claude', 'C1-2 le lien d''étiquette porte la voie');
  perform set_config('app.par_ou', 'ecran', false);
  -- C1-3 : le journal (automatique + explicite).
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'crmsql_organisations' and enregistrement_id = v_o and action = 'insert' and par_ou = 'ecran'), 1,
                       'C1-3 la ligne automatique de la création de l''organisation');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'crmsql_organisations' and enregistrement_id = v_o and action = 'creation'
                           and qui = 'personne-a@exemple.test' and par_ou = 'ecran' and apres ->> 'nom' = 'Société A' and avant is null), 1, 'C1-3 la ligne explicite (qui, voie, après)');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'crmsql_personnes' and enregistrement_id = v_p), 2, 'C1-3 une personne : une ligne automatique + une explicite');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'crmsql_personnes_etiquettes'), 1, 'C1-3 le lien d''étiquette : une ligne automatique');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'crmsql_etiquettes'), 5, 'C1-3 les cinq types : une ligne automatique chacune');
  insert into t120 values ('org', v_o), ('pers', v_p), ('client', v_client);
end $$;
-- Les six étiquettes, vues depuis un autre espace : aucune (chaque espace a les siennes).
select pg_temp.entrer('espace-b', 'personne-b@exemple.test');
do $$
declare v_o uuid; v_p uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes), 0, 'C1-4 espace-b n''a pas les étiquettes de espace-a');
  perform pg_temp.egal((select count(*)::int from public.crmsql_organisations), 0, 'C1-8 espace-b ne lit aucune organisation de espace-a');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes), 0, 'C1-8 espace-b ne lit aucune personne de espace-a');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes), 0, 'C1-8 espace-b ne lit aucun lien de espace-a');
  perform public.crmsql_poser_etiquettes_protegees();
  v_o := public.crmsql_creer_organisation('Société B', pg_temp.siren('1200002'), null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-b@exemple.test');
  v_p := public.crmsql_creer_personne('Personne B', v_o, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier')], false, 'personne-b@exemple.test');
  insert into t120 values ('org_b', v_o), ('pers_b', v_p), ('client_b', (select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier'));
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes where code is not null), 5, 'C1-4 espace-b a ses propres cinq types à sa 1re création');
  perform pg_temp.egal((select id from public.crmsql_etiquettes where code = 'client_particulier') <> (select id from t120 where cle = 'client'), true, 'C1-4 des étiquettes distinctes par espace');
end $$;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');

-- C1-8 : une fiche d'un autre espace est invisible ; une clé vers une ligne d'un AUTRE espace est refusée par la base ; les fonctions ne voient pas non plus.
do $$
declare v_o uuid := (select id from t120 where cle = 'org'); v_p uuid := (select id from t120 where cle = 'pers'); v_ob uuid := (select id from t120 where cle = 'org_b');
  v_pb uuid := (select id from t120 where cle = 'pers_b'); v_cb uuid := (select id from t120 where cle = 'client_b');
begin
  perform pg_temp.egal((select count(*)::int from public.crmsql_organisations where id = v_ob), 0, 'C1-8 espace-a ne lit pas l''organisation de espace-b');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes where id = v_pb), 0, 'C1-8 espace-a ne lit pas la personne de espace-b');
  -- La marque posée, une écriture directe vers une ligne d'un autre espace est quand même refusée (clé étrangère par espace).
  perform set_config('app.crmsql_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.crmsql_personnes set organisation_id = %L where id = %L', v_ob, v_p), 'MESSAGE:crmsql_personnes_organisation_fk');
  perform pg_temp.doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id, actif) values (%L, %L, false)', v_p, v_cb), 'MESSAGE:crmsql_personnes_etiquettes_etiquette_fk');
  perform pg_temp.doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id, actif) values (%L, %L, false)', v_pb, (select id from t120 where cle = 'client')), 'MESSAGE:crmsql_personnes_etiquettes_personne_fk');
  perform pg_temp.doit_echouer(format('insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id, actif) values (%L, %L, false)', v_ob, (select id from t120 where cle = 'client')), 'MESSAGE:crmsql_organisations_etiquettes_organisation_fk');
  perform set_config('app.crmsql_porte', '', true);
  -- Les fonctions : introuvable depuis l'autre espace.
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(%L, %L, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, %L)', 'Personne X', v_ob, 'personne-a@exemple.test'), 'organisation_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[%L]::uuid[], false, %L)', 'Société X', v_cb, 'personne-a@exemple.test'), 'etiquette_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, ''{"note": "x"}'', null, false, %L)', v_ob, 'personne-a@exemple.test'), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_archiver_personne(%L, %L)', v_pb, 'personne-a@exemple.test'), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_remettre_personne(%L, false, %L)', v_pb, 'personne-a@exemple.test'), 'fiche_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_organisation(%L, array[%L]::uuid[], %L)', v_o, v_cb, 'personne-a@exemple.test'), 'etiquette_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, ''{}''::uuid[], %L)', v_pb, 'personne-a@exemple.test'), 'fiche_introuvable');
end $$;

-- C1-4 (suite) : un espace créé APRÈS la migration (aucune ligne au journal) reçoit ses six étiquettes à sa première création.
select pg_temp.entrer('espace-c', 'personne-c@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes), 0, 'C1-4 espace-c : aucune étiquette avant son premier geste');
  perform public.crmsql_poser_etiquettes_protegees();
  perform public.crmsql_creer_personne('Personne C', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier')], false, 'personne-c@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes where code is not null), 5, 'C1-4 espace-c : cinq types à la première création');
  perform public.crmsql_creer_personne('Personne C bis', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier')], false, 'personne-c@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes), 5, 'C1-4 espace-c : jamais de doublon d''étiquette');
end $$;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');

-- ------------------------------------------------------------------ C1-5 : le cadenas pour le rôle de la porte (écriture directe refusée, par les fonctions acceptée)
do $$
declare v_t text; v_ins text; v_upd text;
begin
  foreach v_t in array pg_temp.tables120() loop
    v_ins := case v_t
      when 'crmsql_personnes_etiquettes' then format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (%L, %L)', (select id from t120 where cle = 'pers'), (select id from public.crmsql_etiquettes where code = 'fournisseur'))
      when 'crmsql_organisations_etiquettes' then format('insert into public.crmsql_organisations_etiquettes (organisation_id, etiquette_id) values (%L, %L)', (select id from t120 where cle = 'org'), (select id from public.crmsql_etiquettes where code = 'fournisseur'))
      else format('insert into public.%I (nom) values (%L)', v_t, 'Direct ' || v_t) end;
    v_upd := case when v_t in ('crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes') then format('update public.%I set actif = false', v_t) else format('update public.%I set nom = nom || %L', v_t, ' x') end;
    perform pg_temp.doit_echouer(v_ins, 'fiche_par_bouton');
    perform pg_temp.doit_echouer(v_upd, 'fiche_par_bouton');
  end loop;
  -- Même avec la marque d'un autre module ou une marque fausse : refusé. Avec la bonne marque (comme les fonctions) : accepté.
  perform set_config('app.crmsql_porte', '0', true);
  perform pg_temp.doit_echouer('insert into public.crmsql_organisations (nom) values (''Marque fausse'')', 'fiche_par_bouton');
  perform set_config('app.crmsql_porte', '', true);
  perform pg_temp.egal((select count(*)::int from public.crmsql_organisations where nom like 'Direct%' or nom = 'Marque fausse'), 0, 'C1-5 rien n''a été écrit en direct');
end $$;

-- ------------------------------------------------------------------ C1-9 : le SIREN
do $$
declare v_s text := pg_temp.siren('1200003'); v_s2 text := pg_temp.siren('1200004'); v_o uuid; v_arch uuid; v_autre uuid; v_hint text; v_detail text;
begin
  v_o := public.crmsql_creer_organisation('Société SIREN', v_s, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  insert into t120 values ('org_siren', v_o);
  -- Même SIREN, même espace : refusé, le hint porte l'identifiant de la fiche (jamais un nom).
  begin
    perform public.crmsql_creer_organisation('Autre société', v_s, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
    raise exception 'C1-9 le même SIREN aurait dû être refusé';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    perform pg_temp.egal(v_detail, 'siren_en_double', 'C1-9 SIREN en double : le code');
    perform pg_temp.egal(v_hint, v_o::text, 'C1-9 SIREN en double : le hint est l''identifiant de la fiche');
  end;
  -- Même SIREN dans un autre espace : accepté.
  perform pg_temp.entrer('espace-b', 'personne-b@exemple.test');
  perform public.crmsql_creer_organisation('Société SIREN B', v_s, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-b@exemple.test');
  perform pg_temp.entrer('espace-a', 'personne-a@exemple.test');
  -- Clé de contrôle fausse, longueur fausse, lettres : refusé.
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, %L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société S1', substr(v_s, 1, 8) || ((substr(v_s, 9, 1)::int + 1) % 10)::text, 'personne-a@exemple.test'), 'siren_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, %L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société S2', '12345678', 'personne-a@exemple.test'), 'siren_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, %L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société S3', '12345678A', 'personne-a@exemple.test'), 'siren_invalide');
  -- SIREN vide : accepté plusieurs fois.
  perform public.crmsql_creer_organisation('Société sans SIREN 1', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  perform public.crmsql_creer_organisation('Société sans SIREN 2', '  ', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  -- Une fiche ARCHIVÉE garde son SIREN : le reprendre est refusé, le hint porte l'identifiant de la fiche archivée.
  v_arch := public.crmsql_creer_organisation('Société archivée', v_s2, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  perform public.crmsql_archiver_organisation(v_arch, 'personne-a@exemple.test');
  begin
    perform public.crmsql_creer_organisation('Société reprise', v_s2, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
    raise exception 'C1-9 le SIREN d''une fiche archivée aurait dû être refusé';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    perform pg_temp.egal(v_detail, 'siren_en_double', 'C1-9 SIREN d''une fiche archivée : le code');
    perform pg_temp.egal(v_hint, v_arch::text, 'C1-9 SIREN d''une fiche archivée : le hint est l''identifiant de la fiche archivée');
  end;
  -- Modifier : le SIREN d'une autre fiche est refusé, le sien est accepté.
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, jsonb_build_object(''siren'', %L), null, false, %L)', (select id from t120 where cle = 'org'), v_s, 'personne-a@exemple.test'), 'siren_en_double');
  -- TVA : majuscules, sans espaces ; invalide refusée.
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, %L, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société T1', 'F', 'personne-a@exemple.test'), 'tva_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, %L, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société E1', 'pas-un-email', 'personne-a@exemple.test'), 'email_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, %L, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société P1', '06 AB 00', 'personne-a@exemple.test'), 'telephone_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, %L, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société L1', repeat('x', 501), 'personne-a@exemple.test'), 'texte_trop_long');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', repeat('x', 201), 'personne-a@exemple.test'), 'texte_trop_long');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', '   ', 'personne-a@exemple.test'), 'nom_obligatoire');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', '--- !!', 'personne-a@exemple.test'), 'nom_invalide');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'Société Q', '  '), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[gen_random_uuid()], false, %L)', 'Société Y', 'personne-a@exemple.test'), 'etiquette_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, null, false, %L)', v_o, '{"fonction": "x"}', 'personne-a@exemple.test'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, null, false, %L)', v_o, '{}', 'personne-a@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, null, false, %L)', v_o, '{"nom": 12}', 'personne-a@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_personne(%L, %L, null, false, %L)', (select id from t120 where cle = 'pers'), '{"siren": "x"}', 'personne-a@exemple.test'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_personne(%L, %L, null, false, %L)', (select id from t120 where cle = 'pers'), '{"organisation_id": "pas-un-uuid"}', 'personne-a@exemple.test'), 'champs_invalides');
end $$;

-- ------------------------------------------------------------------ C1-10 : le doublon de nom
do $$
declare v_o uuid := (select id from t120 where cle = 'org'); v_detail text; v_hint text; v_n uuid; v_k bigint;
begin
  -- « même nom » = sans majuscules, accents ni espaces en trop.
  begin
    perform public.crmsql_creer_organisation('SOCIÉTÉ  a', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
    raise exception 'C1-10 le doublon de nom aurait dû être refusé';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    perform pg_temp.egal(v_detail, 'doublon_nom', 'C1-10 doublon de nom : le code');
    perform pg_temp.egal(v_hint, v_o::text, 'C1-10 doublon de nom : le hint est l''identifiant de la fiche existante');
  end;
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_organisation(%L, null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, %L)', 'societe a', 'personne-a@exemple.test'), 'doublon_nom');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(%L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, %L)', 'personne a', 'personne-a@exemple.test'), 'doublon_nom');
  -- Depuis la 129 le garde-fou cherche dans les DEUX tables : une personne ne peut pas reprendre le nom d'une organisation (sauf confirmation).
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(%L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, %L)', 'Société A', 'personne-a@exemple.test'), 'doublon_nom');
  perform public.crmsql_creer_personne('Société A', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier')], true, 'personne-a@exemple.test');
  -- Avec confirmation : accepté.
  v_n := public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], true, 'personne-a@exemple.test');
  perform pg_temp.egal(v_n <> v_o, true, 'C1-10 avec confirmation, la création a lieu');
  insert into t120 values ('org_doublon', v_n);
  -- Le verrou : tenu par la séance après la création (clé hashtextextended('crmsql_nom:' || espace, 0), même clé pour les deux tables).
  v_k := hashtextextended('crmsql_nom:espace-a', 0);
  perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                          and classid::bigint = ((v_k >> 32) & 4294967295) and objid::bigint = (v_k & 4294967295) and objsubid = 1), 1, 'C1-10 le verrou du nom est tenu après la création');
  perform public.crmsql_creer_personne('Personne verrou', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_particulier')], false, 'personne-a@exemple.test');
  perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                          and classid::bigint = ((v_k >> 32) & 4294967295) and objid::bigint = (v_k & 4294967295) and objsubid = 1), 1, 'C1-10 une seule clé par espace pour les deux tables');
  -- Une fiche archivée ne compte pas pour le doublon.
  v_n := public.crmsql_creer_organisation('Société à archiver', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  perform public.crmsql_archiver_organisation(v_n, 'personne-a@exemple.test');
  perform public.crmsql_creer_organisation('Société à archiver', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  -- Modifier : changer le nom vers un nom pris est refusé (confirmation possible) ; changer seulement la casse ne l'est pas.
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, null, false, %L)', (select id from t120 where cle = 'org_assistant'), '{"nom": "société a"}', 'personne-a@exemple.test'), 'doublon_nom');
  perform public.crmsql_modifier_organisation((select id from t120 where cle = 'org_assistant'), '{"nom": "société a"}', null, true, 'personne-a@exemple.test');
  perform pg_temp.egal((select nom from public.crmsql_organisations where id = (select id from t120 where cle = 'org_assistant')), 'société a', 'C1-10 modifier avec confirmation');
  perform public.crmsql_modifier_organisation(v_o, '{"nom": "SOCIÉTÉ A"}', null, false, 'personne-a@exemple.test');   -- même nom simplifié que lui-même : pas un doublon
  perform pg_temp.egal((select nom from public.crmsql_organisations where id = v_o), 'SOCIÉTÉ A', 'C1-10 changer la casse de son propre nom : accepté');
  perform public.crmsql_modifier_organisation(v_o, '{"nom": "Société A"}', null, false, 'personne-a@exemple.test');
end $$;

-- C1-10 (suite) : DEUX connexions pour de vrai (extension dblink, seulement si le compte des tests peut l'installer : pas en mode « comme Cloud SQL »).
reset role;
create temp table deux120 (possible boolean, pid_c2 int);
grant select, update on deux120 to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux120 values (true);
  exception when others then
    insert into deux120 values (false);
    raise notice 'C1-10 (deux connexions) sauté : dblink ne peut pas s''installer ici (%), le test du verrou tenu prouve la clé', sqlerrm;
  end;
end $$;
do $$ begin
  if (select possible from deux120) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''personne-a@exemple.test''');
    perform essai_dblink.dblink_exec('c2', 'set app.par_ou = ''ecran''');
    perform essai_dblink.dblink_exec('c2', 'set role porte');
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux120 set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;
create or replace function pg_temp.c2_attend_verrou() returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux120); i int;
begin
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and locktype = 'advisory' and not granted) then return true; end if;
    if essai_dblink.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;
begin;
do $$
declare v_attend boolean;
begin
  if not (select possible from deux120) then return; end if;
  set local role porte;
  perform public.crmsql_creer_organisation('Société course', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  reset role;
  perform essai_dblink.dblink_send_query('c2', 'select public.crmsql_creer_organisation(''Société course'', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_entreprise'')], false, ''personne-a@exemple.test'')');
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'C1-10 la 2e création du même nom ATTEND la 1re (verrou court par espace)');
end $$;
commit;
do $$
declare v_n int;
begin
  if not (select possible from deux120) then return; end if;
  select count(*)::int into v_n from essai_dblink.dblink_get_result('c2', false) as t(id uuid);
  perform pg_temp.egal(strpos(coalesce(essai_dblink.dblink_error_message('c2'), ''), 'porte déjà ce nom') > 0, true, 'C1-10 la 2e création, après l''attente, est refusée (doublon_nom)');
  perform essai_dblink.dblink_get_result('c2', false);
  perform essai_dblink.dblink_disconnect('c2');
  perform set_config('app.espace_id', 'espace-a', true);
  perform pg_temp.egal((select count(*)::int from public.crmsql_organisations where espace_id = 'espace-a' and nom = 'Société course'), 1, 'C1-10 une seule fiche écrite');
  perform set_config('app.espace_id', '', true);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');

-- ------------------------------------------------------------------ C1-11 : archivage, jamais de suppression
do $$
declare v_o uuid := (select id from t120 where cle = 'org'); v_p uuid := (select id from t120 where cle = 'pers'); v_n integer;
begin
  perform pg_temp.doit_echouer(format('delete from public.crmsql_organisations where id = %L', v_o), null);
  perform pg_temp.doit_echouer('truncate public.crmsql_personnes', null);
  -- Archiver une organisation : ses personnes restent intactes ; archiver rend l'identifiant ; rejouable ; une fiche archivée ne se modifie pas.
  perform public.crmsql_archiver_organisation(v_o, 'personne-a@exemple.test');
  perform pg_temp.egal((select archive_le is not null and archive_par = 'personne-a@exemple.test' from public.crmsql_organisations where id = v_o), true, 'C1-11 archivée, avec la personne');
  perform pg_temp.egal((select archive_le is null from public.crmsql_personnes where id = v_p), true, 'C1-11 archiver une organisation ne touche pas à ses personnes');
  perform pg_temp.egal((select organisation_id from public.crmsql_personnes where id = v_p), v_o, 'C1-11 la personne reste liée à l''organisation archivée');
  v_n := (select count(*)::int from public.journal_modifications where enregistrement_id = v_o);
  perform public.crmsql_archiver_organisation(v_o, 'personne-a@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_o), v_n, 'C1-11 archiver deux fois n''écrit rien de plus');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_o and action = 'archiver' and qui = 'personne-a@exemple.test'), 1, 'C1-11 l''archivage au journal explicite');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, null, false, %L)', v_o, '{"note": "x"}', 'personne-a@exemple.test'), 'fiche_archivee');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_organisation(%L, ''{}''::uuid[], %L)', v_o, 'personne-a@exemple.test'), 'fiche_archivee');
  -- Un nouveau fiche reprend le nom de l'archivée : accepté (l'archivée ne compte pas), puis la remettre est refusée.
  perform public.crmsql_creer_organisation('Société A', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], true, 'personne-a@exemple.test');   -- (déjà 2 actives du même nom : confirmé)
  perform pg_temp.doit_echouer(format('select public.crmsql_remettre_organisation(%L, false, %L)', v_o, 'personne-a@exemple.test'), 'doublon_nom');
  perform public.crmsql_remettre_organisation(v_o, true, 'personne-a@exemple.test');   -- avec confirmation
  perform pg_temp.egal((select archive_le is null and archive_par is null from public.crmsql_organisations where id = v_o), true, 'C1-11 remise : archive_le et archive_par vidés');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_o and action = 'desarchiver'), 1, 'C1-11 la remise au journal explicite');
  perform public.crmsql_remettre_organisation(v_o, false, 'personne-a@exemple.test');   -- déjà active : rien
  -- Même chose pour une personne.
  perform public.crmsql_archiver_personne(v_p, 'personne-a@exemple.test');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_personne(%L, %L, null, false, %L)', v_p, '{"note": "x"}', 'personne-a@exemple.test'), 'fiche_archivee');
  perform public.crmsql_remettre_personne(v_p, false, 'personne-a@exemple.test');
  perform pg_temp.egal((select archive_le is null from public.crmsql_personnes where id = v_p), true, 'C1-11 personne remise');
  -- Une personne ne peut pas être rattachée à une organisation archivée.
  perform public.crmsql_archiver_organisation((select id from t120 where cle = 'org_siren'), 'personne-a@exemple.test');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_personne(%L, jsonb_build_object(''organisation_id'', %L), null, false, %L)', v_p, (select id from t120 where cle = 'org_siren'), 'personne-a@exemple.test'), 'organisation_introuvable');
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(%L, %L, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, %L)', 'Personne D', (select id from t120 where cle = 'org_siren'), 'personne-a@exemple.test'), 'organisation_introuvable');
  perform public.crmsql_remettre_organisation((select id from t120 where cle = 'org_siren'), false, 'personne-a@exemple.test');
end $$;

-- ------------------------------------------------------------------ C1-12 : les étiquettes protégées
do $$
declare v_client uuid := (select id from t120 where cle = 'client'); v_t uuid;
begin
  -- Le cadenas est posé par les fonctions ; ici, la marque est posée à la main (pour la porte) afin de voir ce que refuse CHAQUE règle, pas seulement le « par bouton ».
  perform set_config('app.crmsql_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.crmsql_etiquettes set nom = %L where id = %L', 'Autre nom', v_client), 'etiquette_protegee');
  perform pg_temp.doit_echouer(format('update public.crmsql_etiquettes set code = %L where id = %L', 'fournisseur', v_client), 'etiquette_protegee');
  perform pg_temp.doit_echouer(format('update public.crmsql_etiquettes set code = null where id = %L', v_client), 'etiquette_protegee');
  perform pg_temp.doit_echouer(format('update public.crmsql_etiquettes set archive_le = now() where id = %L', v_client), 'etiquette_protegee');
  perform pg_temp.doit_echouer(format('delete from public.crmsql_etiquettes where id = %L', v_client), null);
  -- Un code hors liste est refusé ; une couleur hors palette aussi.
  perform pg_temp.doit_echouer('insert into public.crmsql_etiquettes (nom, code) values (''Tiers'', ''tiers'')', 'MESSAGE:crmsql_etiquettes_code_liste');
  perform pg_temp.doit_echouer('insert into public.crmsql_etiquettes (nom, couleur) values (''Rouge vif'', ''#ff0000'')', 'MESSAGE:crmsql_etiquettes_couleur_liste');
  -- Un nom d'étiquette en double (sans casse ni accents, non archivée) est refusé ; un code en double aussi.
  perform pg_temp.doit_echouer('insert into public.crmsql_etiquettes (nom) values (''SALARIE'')', 'MESSAGE:crmsql_etiquettes_nom_un');
  perform pg_temp.doit_echouer('insert into public.crmsql_etiquettes (nom, code) values (''Autre client'', ''client_particulier'')', 'MESSAGE:crmsql_etiquettes_code_un');
  -- Une étiquette LIBRE (code vide) peut être créée par le propriétaire des fonctions plus tard ; elle ne peut pas devenir protégée, et ses règles de nom valent.
  insert into public.crmsql_etiquettes (nom, couleur) values ('Libre A', '#3fbf7f') returning id into v_t;
  perform pg_temp.doit_echouer(format('update public.crmsql_etiquettes set code = %L where id = %L', 'fournisseur', v_t), 'etiquette_protegee');
  update public.crmsql_etiquettes set couleur = '#fd6455' where id = v_client;   -- la couleur d'une protégée peut changer (décision prise seul)
  update public.crmsql_etiquettes set couleur = '#b98ee0' where id = v_client;
  update public.crmsql_etiquettes set archive_le = now() where id = v_t;   -- une libre s'archive ; son nom est alors libre
  insert into public.crmsql_etiquettes (nom) values ('libre a');
  perform set_config('app.crmsql_porte', '', true);
end $$;
-- Les protégées refusent un nom déjà pris par une étiquette libre (nom_deja_pris) : essai dans un espace jetable, annulé (rollback), pour ne rien laisser derrière.
begin;
select pg_temp.entrer('espace-d', 'personne-d@exemple.test');
do $$
begin
  perform set_config('app.crmsql_porte', '1', true);
  insert into public.crmsql_etiquettes (nom) values ('client particulier');
  perform set_config('app.crmsql_porte', '', true);
  perform pg_temp.doit_echouer(format('select public.crmsql_creer_personne(%L, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = ''client_particulier'')], false, %L)', 'Personne D', 'personne-d@exemple.test'), 'nom_deja_pris');
  perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes where code is not null), 0, 'C1-12 aucune étiquette protégée posée après le refus');
end $$;
rollback;
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');

-- ------------------------------------------------------------------ C1-13 : les étiquettes d'une fiche (un seul type par fiche, depuis la 129)
do $$
declare v_p uuid := (select id from t120 where cle = 'pers'); v_o uuid := (select id from t120 where cle = 'org');
  v_client uuid := (select id from t120 where cle = 'client'); v_sal uuid := (select id from public.crmsql_etiquettes where code = 'salarie');
  v_ent uuid := (select id from public.crmsql_etiquettes where code = 'client_entreprise'); v_four uuid := (select id from public.crmsql_etiquettes where code = 'fournisseur');
  v_n integer; v_l uuid;
begin
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes where personne_id = v_p and actif), 1, 'C1-13 départ : un type actif');
  select l.id into v_l from public.crmsql_personnes_etiquettes l where l.personne_id = v_p and l.etiquette_id = v_client;
  -- Remplacer : salarie ; client_particulier passe à faux (même ligne), jamais effacée.
  perform public.crmsql_poser_etiquettes_personne(v_p, array[v_sal, v_sal], 'personne-a@exemple.test');
  perform pg_temp.egal((select string_agg(e.code, ',' order by e.code) from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.id = l.etiquette_id where l.personne_id = v_p and l.actif), 'salarie', 'C1-13 le type est remplacé');
  perform pg_temp.egal((select actif from public.crmsql_personnes_etiquettes where id = v_l), false, 'C1-13 le retrait = actif à faux sur la même ligne');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes where personne_id = v_p), 2, 'C1-13 aucune ligne effacée, une seule par couple');
  -- Remettre client_particulier : la même ligne repasse à vrai.
  perform public.crmsql_poser_etiquettes_personne(v_p, array[v_client], 'personne-a@exemple.test');
  perform pg_temp.egal((select actif from public.crmsql_personnes_etiquettes where id = v_l), true, 'C1-13 la remise réutilise la même ligne');
  perform pg_temp.egal((select count(*)::int from public.crmsql_personnes_etiquettes where personne_id = v_p), 2, 'C1-13 toujours deux lignes');
  -- Même liste : rien d'écrit.
  v_n := (select count(*)::int from public.journal_modifications where enregistrement_id = v_p or table_nom = 'crmsql_personnes_etiquettes');
  perform public.crmsql_poser_etiquettes_personne(v_p, array[v_client], 'personne-a@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_p or table_nom = 'crmsql_personnes_etiquettes'), v_n, 'C1-13 la même liste n''écrit rien');
  -- Depuis la 129 : zéro type et deux types sont refusés ; un type de l'autre genre aussi.
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, ''{}''::uuid[], %L)', v_p, 'personne-a@exemple.test'), 'type_obligatoire');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[%L, %L]::uuid[], %L)', v_p, v_client, v_sal, 'personne-a@exemple.test'), 'type_unique');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[%L]::uuid[], %L)', v_p, v_four, 'personne-a@exemple.test'), 'type_incoherent');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_p and action = 'modification' and avant ? 'etiquettes' and apres ? 'etiquettes'), 2, 'C1-13 une ligne de journal par geste (avant / après)');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, null, %L)', v_p, 'personne-a@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_personne(%L, array[gen_random_uuid()], %L)', v_p, 'personne-a@exemple.test'), 'etiquette_introuvable');
  -- Les organisations, de même.
  perform public.crmsql_poser_etiquettes_organisation(v_o, array[v_four], 'personne-a@exemple.test');
  perform pg_temp.egal((select string_agg(e.code, ',' order by e.code) from public.crmsql_organisations_etiquettes l join public.crmsql_etiquettes e on e.id = l.etiquette_id where l.organisation_id = v_o and l.actif), 'fournisseur', 'C1-13 organisations : le type est remplacé');
  perform pg_temp.doit_echouer(format('select public.crmsql_poser_etiquettes_organisation(%L, array[%L, %L]::uuid[], %L)', v_o, v_ent, v_four, 'personne-a@exemple.test'), 'type_unique');
  perform pg_temp.egal((select count(*)::int from public.crmsql_organisations_etiquettes where organisation_id = v_o), 2, 'C1-13 organisations : aucune ligne effacée');
  -- Un lien ne change ni de fiche ni d'étiquette ; il ne s'archive pas (même avec la marque).
  perform set_config('app.crmsql_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.crmsql_personnes_etiquettes set etiquette_id = %L where id = %L', v_sal, v_l), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.crmsql_personnes_etiquettes set personne_id = %L where id = %L', (select p.id from public.crmsql_personnes p where p.id <> v_p limit 1), v_l), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.crmsql_personnes_etiquettes set archive_le = now() where id = %L', v_l), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.crmsql_organisations_etiquettes set organisation_id = %L where organisation_id = %L', (select id from t120 where cle = 'org_assistant'), v_o), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('insert into public.crmsql_personnes_etiquettes (personne_id, etiquette_id) values (%L, %L)', v_p, v_sal), 'MESSAGE:crmsql_personnes_etiquettes_un');
  perform set_config('app.crmsql_porte', '', true);
end $$;

-- ------------------------------------------------------------------ C1-14 : « modifié entre-temps » à la milliseconde
do $$
declare v_o uuid; v_m timestamptz; v_t timestamptz;
begin
  v_o := public.crmsql_creer_organisation('Société garde', null, null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'client_entreprise')], false, 'personne-a@exemple.test');
  select modifie_le into v_m from public.crmsql_organisations where id = v_o;
  v_t := date_trunc('milliseconds', v_m);   -- le pilote JS tronque à la milliseconde
  perform pg_temp.egal(v_t <= v_m and v_m < v_t + interval '1 millisecond', true, 'C1-14 (la date tronquée est bien celle de la base, à la milliseconde)');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, %L::timestamptz, false, %L)', v_o, '{"note": "a"}', v_t - interval '1 millisecond', 'personne-a@exemple.test'), 'modifie_entre_temps');
  perform pg_temp.doit_echouer(format('select public.crmsql_modifier_organisation(%L, %L, %L::timestamptz, false, %L)', v_o, '{"note": "a"}', v_t + interval '1 millisecond', 'personne-a@exemple.test'), 'modifie_entre_temps');
  perform pg_temp.egal((select note is null from public.crmsql_organisations where id = v_o), true, 'C1-14 les refus n''ont rien écrit');
  perform public.crmsql_modifier_organisation(v_o, '{"note": "a"}', v_t, false, 'personne-a@exemple.test');
  perform pg_temp.egal((select note from public.crmsql_organisations where id = v_o), 'a', 'C1-14 la valeur tronquée à la milliseconde est acceptée');
  perform public.crmsql_modifier_organisation(v_o, '{"note": "b"}', null, false, 'personne-a@exemple.test');
  perform pg_temp.egal((select note from public.crmsql_organisations where id = v_o), 'b', 'C1-14 sans garde (null), la modification est acceptée');
  -- Journal avant / après : seuls les champs changés ; rien de changé = rien d'écrit.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_o and action = 'modification' and avant = '{"note": null}'::jsonb and apres = '{"note": "a"}'::jsonb), 1, 'C1-14 le journal garde l''avant et l''après');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where enregistrement_id = v_o), 6, 'C1-14 création (automatique + explicite) puis deux modifications (automatique + explicite chacune)');
end $$;

-- ------------------------------------------------------------------ C1-6 : les robots (n8n, indicateurs, robots de courrier et de lecture) aux trois états
reset role;
select pg_temp.entrer(null, '');
create temp table repere120 (cle text primary key, v text);
grant all on repere120 to public;
insert into repere120 values ('total', pg_temp.total120());
-- État A : la base neuve (120 était la dernière migration jouée).
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('A'), 'C1-6 droits à l''état A');
select pg_temp.essai_robot('robot_reflets', null);
select pg_temp.essai_robot('indicateurs', null);
select pg_temp.essai_robot('robot_courrier', null);
select pg_temp.essai_robot('robot_lecture', null);
select pg_temp.entrer(null, '');
select pg_temp.egal(pg_temp.total120(), (select v from repere120 where cle = 'total'), 'C1-6 état A : aucune ligne écrite (ni dans les tables, ni au journal)');
-- État B : juste après un rejeu de 007 seule. 007 redonne l'écriture des tables à robot_reflets et le droit d'exécuter tout : c'est le CADENAS qui doit refuser, avec le code exact.
\ir ../migrations/007_droits_et_registre.sql
\ir aides.inc
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('B'), 'C1-6 droits à l''état B (007 a bien rouvert l''écriture à robot_reflets : l''essai qui suit est utile)');
select pg_temp.essai_robot('robot_reflets', 'fiche_par_bouton');
select pg_temp.essai_robot('indicateurs', null);
select pg_temp.essai_robot('robot_courrier', null);
select pg_temp.essai_robot('robot_lecture', null);
select pg_temp.entrer(null, '');
select pg_temp.egal(pg_temp.total120(), (select v from repere120 where cle = 'total'), 'C1-6 état B : aucune ligne écrite (ni dans les tables, ni au journal)');
-- État C : après un rejeu de 120 seule.
\ir ../migrations/120_crmsql.sql
-- (depuis la 129 : tout rejeu de 120 va jusqu'à la 129)
\ir ../migrations/129_types_de_fiche.sql
\ir aides.inc
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('A'), 'C1-6 droits à l''état C');
select pg_temp.essai_robot('robot_reflets', null);
select pg_temp.essai_robot('indicateurs', null);
select pg_temp.essai_robot('robot_courrier', null);
select pg_temp.essai_robot('robot_lecture', null);
select pg_temp.entrer(null, '');
select pg_temp.egal(pg_temp.total120(), (select v from repere120 where cle = 'total'), 'C1-6 état C : aucune ligne écrite (ni dans les tables, ni au journal)');

-- ------------------------------------------------------------------ C1-7 : les droits (lecture / écriture / jamais d'effacement), pour les cinq rôles
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('A'), 'C1-7 porte écrit par les fonctions, robot_reflets et indicateurs lisent seulement, robot_lecture et robot_courrier rien, personne n''efface ni ne vide');

-- ------------------------------------------------------------------ C1-15, C1-17, C1-20 : le rejeu (de 120 seule, puis après 007) ne change rien : mêmes lignes, même empreinte du schéma
select pg_temp.entrer(null, '');
\set d120 `mktemp -d`
\o :d120/avant.txt
\ir ../empreinte-schema.sql
\o
select pg_temp.entrer(null, '');
\ir aides.inc
create temp table repere120b as select pg_temp.total120() as t;
grant select on repere120b to public;
\ir ../migrations/120_crmsql.sql
-- (depuis la 129 : tout rejeu de 120 va jusqu'à la 129)
\ir ../migrations/129_types_de_fiche.sql
\ir aides.inc
select pg_temp.egal(pg_temp.total120(), (select t from repere120b), 'C1-15 120 rejouée : mêmes lignes (aucune étiquette en double)');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/120_crmsql.sql
-- (depuis la 129 : tout rejeu de 120 va jusqu'à la 129)
\ir ../migrations/129_types_de_fiche.sql
\ir aides.inc
select pg_temp.egal(pg_temp.total120(), (select t from repere120b), 'C1-15 007 puis 120 rejouées : mêmes lignes');
select pg_temp.entrer(null, '');
\o :d120/apres.txt
\ir ../empreinte-schema.sql
\o
\set ecart120 `diff -q :d120/avant.txt :d120/apres.txt >/dev/null 2>&1 && test -s :d120/avant.txt && echo identique || echo different`
select :'ecart120' = 'identique' as empreinte120_ok \gset
\set nettoyage120 `rm -f :d120/avant.txt :d120/apres.txt && rmdir :d120 && echo ok`
\if :empreinte120_ok
\else
do $$ begin raise exception 'C1-15 : l''empreinte du schéma après le rejeu diffère de celle d''avant'; end $$;
\endif
select pg_temp.entrer(null, '');
do $$
declare v_n integer;
begin
  -- Les contraintes de liste fermée sont toutes validées.
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid in (select ('public.' || x)::regclass from unnest(pg_temp.tables120()) x) and k.contype = 'c' and not k.convalidated), 0,
                       'C1-15 toutes les contraintes des cinq tables sont validées');
  -- C1-16 : aucune règle restrictive ; le compte des six règles de lecture du robot de copie est inchangé (aucune règle de ce genre sur les tables du répertoire).
  -- 214 : crmsql_affaires (demandes des visites) porte le préfixe sans être une table du répertoire ; ses propres règles sont prouvées par les tests 214 et 51.
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and tablename like 'crmsql\_%' and tablename <> 'crmsql_affaires'), 5, 'C1-16 une seule règle par table du répertoire');
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and tablename like 'crmsql\_%' and tablename <> 'crmsql_affaires' and (permissive <> 'PERMISSIVE' or policyname <> 'espace_courant')), 0, 'C1-16 aucune règle restrictive');
  perform pg_temp.egal((select count(*)::int from pg_policies where schemaname = 'public' and policyname = 'tresorerie_acces_ouvert' and qual like '%tresorerie_acces_copie%'
                           and tablename in ('tresorerie_societes', 'tresorerie_soldes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_repetitions')), 6,
                       'C1-16 le compte SQL_SAUVEGARDE_INSTALLEE reste à six');
  -- C1-17 : le registre et le mode d'emploi du modèle et de CHAQUE espace connu (la copie vient du rejeu ci-dessus).
end $$;
create or replace function pg_temp.nb_structure(p_espace text, p_table text) returns integer language plpgsql as $$
declare v_n integer;
begin
  perform set_config('app.espace_id', p_espace, true);
  execute format('select count(*)::int from public.%I where espace_id = %L and %s', p_table, p_espace,
    case p_table when 'registre_tables' then 'nom_table like ''crmsql\_%'' and nom_table <> ''crmsql_affaires''' else 'objet like ''crmsql\_%'' and objet <> ''crmsql_affaires''' end) into v_n;
  perform set_config('app.espace_id', '', true);
  return v_n;
end $$;
do $$
declare v_e text;
begin
  foreach v_e in array array[public.espace_modele(), 'espace-a', 'espace-b', 'espace-c'] loop
    perform pg_temp.egal(pg_temp.nb_structure(v_e, 'registre_tables'), 5, 'C1-17 registre : cinq tables dans ' || v_e);
    perform pg_temp.egal(pg_temp.nb_structure(v_e, 'mode_emploi_objets'), 5, 'C1-17 mode d''emploi (objets) : cinq dans ' || v_e);
    perform pg_temp.egal(pg_temp.nb_structure(v_e, 'mode_emploi_champs') > 20, true, 'C1-17 mode d''emploi (champs) rempli dans ' || v_e);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() r where r.nom_table like 'crmsql\_%' and r.nom_table <> 'crmsql_affaires' and r.nature = 'source' and r.raison_sans_cle_metier is not null and r.cle_metier is null), 5, 'C1-17 registre modèle : source, raison remplie, aucune clé');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets() o where o.objet like 'crmsql\_%' and o.objet <> 'crmsql_affaires' and not o.creer), 5, 'C1-17 aucun « Créer » : une fiche se saisit par « + Créer » ou par l''assistant');
  perform pg_temp.egal((select count(distinct o.phrase_sans_creer)::int from pg_temp.mode_objets() o where o.objet like 'crmsql\_%' and o.objet <> 'crmsql_affaires'), 1, 'C1-17 une seule phrase');
  perform pg_temp.egal((select count(*)::int from pg_temp.controle_cles() c where c.table_nom like 'crmsql\_%' and c.table_nom <> 'crmsql_affaires'), 0, 'C1-17 le contrôle des clés métier ne se plaint d''aucune des cinq tables');
end $$;
-- Les listes de migrations rejouées de 51 et 56 contiennent la 120 (aussi vérifié par tests/base-espace-partout.test.js).

-- ------------------------------------------------------------------ C1-19 : retour arrière puis réinstallation
select pg_temp.entrer(null, '');
create temp table repere120c as select pg_temp.total120() as t;
grant select on repere120c to public;
\ir ../scripts/120-revenir.sql
do $$
declare v_t text;
begin
  perform pg_temp.egal((select count(*)::int from unnest(pg_temp.tables120()) t where has_table_privilege('porte', 'public.' || t, 'select') or has_table_privilege('porte', 'public.' || t, 'insert')
                           or has_table_privilege('porte', 'public.' || t, 'update')), 0, 'C1-19 retour arrière : porte n''a plus aucun droit sur les cinq tables');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crmsql\_%' and has_function_privilege('porte', p.oid, 'execute')), 0,
                       'C1-19 retour arrière : porte n''exécute plus aucune fonction du répertoire');
  foreach v_t in array pg_temp.tables120() loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname = 'ab_crmsql_garde'), 1, 'C1-19 le cadenas reste : ' || v_t);
  end loop;
end $$;
select pg_temp.egal(pg_temp.total120(), (select t from repere120c), 'C1-19 retour arrière : toutes les lignes sont là');
-- Puis un rejeu de 007 seule : le cadenas refuse encore l'écriture directe de robot_reflets.
\ir ../migrations/007_droits_et_registre.sql
\ir aides.inc
select pg_temp.essai_robot('robot_reflets', 'fiche_par_bouton');
select pg_temp.entrer(null, '');
select pg_temp.egal(pg_temp.total120(), (select t from repere120c), 'C1-19 après le rejeu de 007 : toujours aucune écriture');
-- Réinstallation : les droits de porte reviennent, sans étiquette en double.
\ir ../migrations/120_crmsql.sql
-- (depuis la 129 : tout rejeu de 120 va jusqu'à la 129)
\ir ../migrations/129_types_de_fiche.sql
\ir aides.inc
select pg_temp.egal(pg_temp.droits120(), pg_temp.droits120_attendus('A'), 'C1-19 réinstallation : les droits sont ceux de l''état A');
select pg_temp.egal(pg_temp.total120(), (select t from repere120c), 'C1-19 réinstallation : aucune étiquette en double, mêmes lignes');

-- ------------------------------------------------------------------ C1-20 : aucun effet ailleurs (les comptes des autres tables ne bougent pas quand on rejoue la migration)
create or replace function pg_temp.comptes_autres() returns text language plpgsql as $$
declare v_s text := ''; v_t record; v_n integer; v_e text;
begin
  foreach v_e in array array['espace-a', 'espace-b', 'espace-c'] loop
    perform set_config('app.espace_id', v_e, true);
    for v_t in select c.relname::text as t from pg_class c
                where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname not like 'crmsql\_%'
                  and c.relname not in ('registre_tables', 'mode_emploi_objets', 'mode_emploi_champs', 'journal_modifications')
                  and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and not a.attisdropped) order by 1 loop
      execute format('select count(*)::int from public.%I where espace_id = %L', v_t.t, v_e) into v_n;
      v_s := v_s || v_e || '.' || v_t.t || '=' || v_n || ';';
    end loop;
  end loop;
  perform set_config('app.espace_id', '', true);
  return v_s;
end $$;
create temp table repere120d as select pg_temp.comptes_autres() as c, pg_temp.total120() as t;
grant select on repere120d to public;
\ir ../migrations/120_crmsql.sql
-- (depuis la 129 : tout rejeu de 120 va jusqu'à la 129)
\ir ../migrations/129_types_de_fiche.sql
\ir aides.inc
select pg_temp.egal(pg_temp.comptes_autres(), (select c from repere120d), 'C1-20 aucune autre table n''a changé (comptes identiques avant / après le rejeu)');
select pg_temp.egal(pg_temp.total120(), (select t from repere120d), 'C1-20 les cinq tables : mêmes lignes');

-- ------------------------------------------------------------------ C1-4 (fin) : après les rejeux, chaque espace connu a toujours ses six étiquettes
do $$
declare v_e text;
begin
  foreach v_e in array array['espace-a', 'espace-b', 'espace-c'] loop
    perform set_config('app.espace_id', v_e, true);
    perform pg_temp.egal((select count(*)::int from public.crmsql_etiquettes where espace_id = v_e and code is not null), 5, 'C1-4 cinq types protégés dans ' || v_e || ' après les rejeux');
    perform pg_temp.egal((select count(distinct code)::int from public.crmsql_etiquettes where espace_id = v_e and code is not null), 5, 'C1-4 cinq codes distincts dans ' || v_e);
  end loop;
  perform set_config('app.espace_id', '', true);
end $$;
