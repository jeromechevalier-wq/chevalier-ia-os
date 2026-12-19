-- 82 : la BASE du module Trésorerie (migration 082, brief PR 1). Données INVENTÉES seulement (espaces espace-a à espace-f, personnes alice@exemple.test dans la liste et
-- bob@exemple.test dans la maison mais NON listée, sociétés « Société A » / « Société B », montants ronds). Chaque message d'erreur commence par le numéro du critère (T1.1…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date, jamais en dur) : le test passe quel que soit le jour où on le lance.
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : ils se lancent avec « node outils/base/tester.js » puis avec « --comme-cloudsql ».
\ir aides.inc

-- ------------------------------------------------------------------ Aides
-- devant(espace, personne, voie) : ce que fait la porte avant chaque appel (espace, personne, voie).
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- ouvrir(espace, personne) : le geste d'installation, par le compte propriétaire (la liste des personnes n'est écrite que par lui).
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.a_avertissement(p jsonb, p_code text) returns boolean language sql as $$
  select exists (select 1 from jsonb_array_elements(p -> 'avertissements') a where a ->> 'code' = p_code) $$;
create or replace function pg_temp.nb_avertissements(p jsonb) returns integer language sql as $$ select jsonb_array_length(p -> 'avertissements') $$;
create or replace function pg_temp.nb_historique() returns integer language sql as $$ select count(*)::int from public.tresorerie_historique $$;
-- facture_achats(fournisseur, numéro, TTC, type) : une facture d'Achats, écrite par le robot (comme la vraie arrivée) ; TTC nul = lecture ratée.
create or replace function pg_temp.facture_achats(p_nom text, p_num text, p_ttc numeric, p_type text) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, date '2026-11-02', p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- essai_robot(rôle, requête) : la requête jouée sous ce rôle, puis retour au rôle d'avant. Rend « lignes:N » ou « erreur:<code>:<detail> ».
create or replace function pg_temp.essai_robot(p_role text, p_sql text) returns text language plpgsql as $$
declare v_avant text := current_user; v_n bigint; v_detail text;
begin
  execute format('set role %I', p_role);
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    execute format('set role %I', v_avant);
    return 'erreur:' || sqlstate || ':' || coalesce(v_detail, '');
  end;
  execute format('set role %I', v_avant);
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Les tables et vues du module, et toutes ses fonctions.
create temp table t82_tables as
  select unnest(array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique']) as nom;
create temp table t82_vues as select unnest(array['tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines']) as nom;
grant select on t82_tables, t82_vues to public;

-- ------------------------------------------------------------------ T1.1 : les sept tables, leur structure, le registre et le mode d'emploi
do $$
declare v text; t text;
begin
  foreach t in array array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique'] loop
    perform pg_temp.egal(to_regclass('public.' || t) is not null, true, 'T1.1 : la table ' || t || ' existe');
    perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attname = 'espace_id' and not a.attisdropped), true, 'T1.1 : ' || t || '.espace_id est obligatoire');
    perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = ('public.' || t)::regclass), true, 'T1.1 : ' || t || ' : sécurité par ligne forcée');
    perform pg_temp.egal((select r.nature from pg_temp.registre() r where r.nom_table = t), 'source', 'T1.1 : ' || t || ' est au registre');
    select string_agg(a.attname, ', ') into v from pg_attribute a
     where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
       and not exists (select 1 from pg_temp.mode_champs() m where m.objet = t and m.champ = a.attname);
    perform pg_temp.egal(v, null::text, 'T1.1 : ' || t || ' : chaque colonne a sa ligne de mode d''emploi (manque : ' || coalesce(v, '') || ')');
    perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() m where m.objet = t and m.modifiable <> 'non'), 0, 'T1.1 : ' || t || ' : rien ne se saisit dans la table (toutes les colonnes « non »)');
    perform pg_temp.egal((select m.creer from pg_temp.mode_objets() m where m.objet = t), false, 'T1.1 : ' || t || ' : pas de « + »');
    perform pg_temp.egal((select count(*)::int from pg_temp.controle_cles() c where c.table_nom = t), 0, 'T1.1 : ' || t || ' : le contrôle des clés métier ne la signale pas');
  end loop;
  -- Aucun journal automatique (décision 1), sauf sur la liste des personnes.
  foreach t in array array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'zz_socle_journal'), 0, 'T1.1 : ' || t || ' : pas de journal automatique');
    -- Exactement deux règles : celle de l'espace et la restrictive.
    perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = ('public.' || t)::regclass), 2, 'T1.1 : ' || t || ' : deux règles de sécurité par ligne');
    perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = ('public.' || t)::regclass and p.polname = 'tresorerie_acces_ouvert' and not p.polpermissive), 1, 'T1.1 : ' || t || ' : la règle d''accès est restrictive');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.tresorerie_acces'::regclass and g.tgname = 'zz_socle_journal'), 1, 'T1.1 : la liste des personnes garde le journal automatique');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.tresorerie_acces'::regclass), 1, 'T1.1 : la liste des personnes n''a que la règle de l''espace');
  -- Aucune fonction « security definer » ni nommée est_* / liste_*.
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' and p.prosecdef), 0, 'T1.1 : aucune fonction du module n''est security definer');
  select string_agg(n, ', ') into v from unnest(array['tresorerie_aujourdhui', 'tresorerie_acces_ouvert', 'tresorerie_creer_societe', 'tresorerie_modifier_societe', 'tresorerie_ajouter_ligne',
      'tresorerie_ajouter_ligne_facture', 'tresorerie_regler', 'tresorerie_remettre_a_payer', 'tresorerie_changer_date', 'tresorerie_decouper', 'tresorerie_redecouper_reste',
      'tresorerie_marquer_urgent', 'tresorerie_corriger_ligne', 'tresorerie_delegation', 'tresorerie_delegation_payee', 'tresorerie_retirer_ligne', 'tresorerie_remettre_ligne',
      'tresorerie_defaire', 'tresorerie_saisir_solde', 'tresorerie_creer_repetition', 'tresorerie_arreter_repetition']) n
   where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = n);
  perform pg_temp.egal(v, null::text, 'T1.1 : fonctions manquantes : ' || coalesce(v, ''));
  -- Les vues sont en security_invoker.
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in (select nom from t82_vues)
                           and coalesce('security_invoker=true' = any (c.reloptions) or 'security_invoker=on' = any (c.reloptions), false)), 3, 'T1.1 : les trois vues sont en security_invoker');
end $$;

-- ------------------------------------------------------------------ Mise en place : deux espaces, alice listée dans les deux ; bob (de la maison) jamais
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t82_achats as
  select pg_temp.facture_achats('Fournisseur A', 'FA-1', 120, 'facture') as facture,
         pg_temp.facture_achats('Fournisseur A', 'AV-1', 50, 'avoir') as avoir,
         pg_temp.facture_achats('Fournisseur A', 'FA-3', null, 'facture') as sans_montant;
grant select on t82_achats to public;

-- ------------------------------------------------------------------ T1.2 : alice (porte, voie écran) lit et écrit par les fonctions
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table t82_a as select null::uuid as societe_a, null::uuid as societe_b, null::uuid as ligne, null::uuid as echeance;
grant select, update on t82_a to public;
do $$
declare v_a uuid; v_b uuid; v_l jsonb;
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T1.2 : alice est dans la liste : accès ouvert');
  v_a := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  v_b := pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'client'));
  v_l := public.tresorerie_ajouter_ligne(v_a, 'F-100', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 10, 'virement', false);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 2, 'T1.2 : alice lit les sociétés qu''elle a créées');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 1, 'T1.2 : alice lit sa ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances), 1, 'T1.2 : la ligne a son échéance de rang 1');
  perform pg_temp.egal((select e.rang from public.tresorerie_echeances e), 1, 'T1.2 : rang 1');
  perform pg_temp.egal((select e.date_saisie from public.tresorerie_echeances e), public.tresorerie_aujourdhui() + 10, 'T1.2 : la date donnée est la date saisie');
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e), null::date, 'T1.2 : la date lue reste vide');
  update t82_a set societe_a = v_a, societe_b = v_b, ligne = pg_temp.id_de(v_l), echeance = (v_l ->> 'echeance_id')::uuid;
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances), 1, 'T1.2 : la vue des échéances la montre');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_prevision), 1, 'T1.2 : la vue de la prévision rend une ligne (cas vide : solde nul)');
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), null::numeric, 'T1.2 : sans solde saisi, le solde calculé est nul (« – »)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_semaines), 0, 'T1.2 : aucune semaine sans solde saisi');
end $$;

-- ------------------------------------------------------------------ T1.3 : bob (compte de la maison, voie écran, NON listé) : rien
-- appels(...) : une requête par fonction d'écriture, avec des arguments plausibles.
create or replace function pg_temp.appels() returns text[] language plpgsql as $$
declare s uuid := (select societe_a from t82_a); l uuid := (select ligne from t82_a); e uuid := (select echeance from t82_a);
begin
  return array[
    format('select public.tresorerie_creer_societe(%L, %L)', 'Société X', 'client'),
    format('select public.tresorerie_modifier_societe(%L, %L::jsonb)', s, '{"nom": "Société Y"}'),
    format('select public.tresorerie_ajouter_ligne(%L, %L, null, 100)', s, 'F-X'),
    format('select public.tresorerie_ajouter_mouvement(%L, null, %L, null, 100, %L)', 'client', gen_random_uuid(), public.tresorerie_aujourdhui()::text),
    format('select public.tresorerie_ajouter_ligne_facture(%L)', (select facture from t82_achats)),
    format('select public.tresorerie_regler(%L)', e),
    format('select public.tresorerie_remettre_a_payer(%L)', e),
    format('select public.tresorerie_changer_date(%L, %L)', e, (public.tresorerie_aujourdhui() + 3)::text),
    format('select public.tresorerie_decouper(%L, %L::jsonb)', l, '[{"montant": 50}, {"montant": 50}]'),
    format('select public.tresorerie_redecouper_reste(%L, %L::jsonb)', l, '[{"montant": 100}]'),
    format('select public.tresorerie_marquer_urgent(%L, true)', l),
    format('select public.tresorerie_corriger_ligne(%L, %L::jsonb)', l, '{"urgent": true}'),
    format('select public.tresorerie_delegation(%L, true)', e),
    format('select public.tresorerie_delegation_payee(%L)', e),
    format('select public.tresorerie_retirer_ligne(%L, %L)', l, 'essai'),
    format('select public.tresorerie_remettre_ligne(%L)', l),
    format('select public.tresorerie_defaire(%L)', gen_random_uuid()),
    'select public.tresorerie_saisir_solde(1, current_date)',
    format('select public.tresorerie_creer_repetition(%L, %L, 5, 100)', s, 'mois'),
    format('select public.tresorerie_arreter_repetition(%L)', gen_random_uuid())];
end $$;
grant execute on function pg_temp.appels() to public;
-- refus_partout(personne, voie) : zéro ligne dans chaque table et chaque vue, et acces_refuse pour chaque fonction d'écriture.
create or replace function pg_temp.refus_partout(p_quoi text) returns void language plpgsql as $$
declare t record; v_sql text; v_n bigint;
begin
  for t in select nom from t82_tables union all select nom from t82_vues union all select 'tresorerie_acces' loop
    execute format('select count(*) from public.%I', t.nom) into v_n;
    if t.nom = 'tresorerie_acces' then continue; end if;   -- la liste elle-même n'est pas protégée par la règle d'accès (lue par la fonction de contrôle)
    perform pg_temp.egal(v_n, 0::bigint, p_quoi || ' : ' || t.nom || ' ne rend aucune ligne');
  end loop;
  foreach v_sql in array pg_temp.appels() loop
    perform pg_temp.doit_echouer(v_sql, 'acces_refuse');
  end loop;
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, p_quoi || ' : l''accès est fermé');
end $$;
grant execute on function pg_temp.refus_partout(text) to public;

select pg_temp.devant('espace-a', 'bob@exemple.test');
select pg_temp.refus_partout('T1.3 bob non listé');

-- ------------------------------------------------------------------ T1.4 : alice listée, mais l'assistant, n8n, un robot, ou aucune voie : rien
do $$
declare v_voie text;
begin
  foreach v_voie in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'n8n', 'robot:courrier', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    perform pg_temp.refus_partout('T1.4 voie « ' || v_voie || ' »');
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T1.4 : et par l''écran, alice a de nouveau accès');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
-- Sans espace ou sans personne : rien non plus.
do $$
begin
  perform pg_temp.devant(null, 'alice@exemple.test');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T1.4 : sans espace, l''accès est fermé');
  perform pg_temp.devant('espace-a', '');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T1.4 : sans personne, l''accès est fermé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;
reset role;

-- ------------------------------------------------------------------ T1.5 : les robots
do $$
declare v_role text; v_nom text; v_f record; v_res text;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- (1) État normal : aucun droit : toute lecture d'une table, d'une vue ou d'une fonction du module est refusée (42501).
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    for v_nom in select nom from t82_tables union all select nom from t82_vues union all select 'tresorerie_acces' loop
      v_res := pg_temp.essai_robot(v_role, format('select count(*) from public.%I', v_nom));
      perform pg_temp.egal(left(v_res, 12), 'erreur:42501', 'T1.5 (1) : ' || v_role || ' ne lit pas ' || v_nom || ' (' || v_res || ')');
    end loop;
    for v_f in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
      perform pg_temp.egal(has_function_privilege(v_role, v_f.sig, 'execute'), false, 'T1.5 (1) : ' || v_role || ' n''exécute pas ' || v_f.sig);
    end loop;
  end loop;
  -- Et public n'a rien non plus.
  for v_f in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                           where p.oid = v_f.sig::regprocedure and a.grantee = 0), 0, 'T1.5 (1) : public n''exécute pas ' || v_f.sig);
  end loop;
end $$;

-- (2) Après avoir REJOUÉ la migration 007 (elle redonne des droits à tous les rôles, comme à chaque rejeu complet), dans une transaction annulée à la fin.
begin;
\ir ../migrations/007_droits_et_registre.sql
-- 007 vide la personne et la voie de la session : on les remet.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_role text; v_nom text; v_res text; v_sql text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    for v_nom in select nom from t82_tables union all select nom from t82_vues loop
      perform pg_temp.egal(pg_temp.essai_robot(v_role, format('select count(*) from public.%I', v_nom)), 'lignes:0', 'T1.5 (2) : ' || v_role || ' lit 0 ligne de ' || v_nom);
    end loop;
    -- Toute écriture directe est refusée.
    perform pg_temp.egal(left(pg_temp.essai_robot(v_role, 'insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')'), 7), 'erreur:', 'T1.5 (2) : ' || v_role || ' n''écrit pas directement');
    perform pg_temp.egal(pg_temp.essai_robot(v_role, 'update public.tresorerie_lignes set urgent = true') in ('lignes:0', 'erreur:42501:'), true, 'T1.5 (2) : ' || v_role || ' : update sans effet (0 ligne, ou droit refusé)');
    -- La liste des personnes : même avec le droit d'écrire redonné par 007, la garde refuse (le propriétaire seul l'écrit).
    if v_role = 'robot_reflets' then
      perform pg_temp.egal(pg_temp.essai_robot(v_role, 'insert into public.tresorerie_acces (utilisateur) values (''robot@exemple.test'')'), 'erreur:P0001:tresorerie_acces_proprietaire', 'T1.5 (2) : robot_reflets n''écrit pas la liste des personnes');
      perform pg_temp.egal(pg_temp.essai_robot(v_role, 'update public.tresorerie_acces set actif = false'), 'erreur:P0001:tresorerie_acces_proprietaire', 'T1.5 (2) : robot_reflets ne change pas la liste des personnes');
    end if;
    -- Toute fonction d'écriture répond acces_refuse.
    foreach v_sql in array pg_temp.appels() loop
      v_res := pg_temp.essai_robot(v_role, 'select count(*) from (' || v_sql || ') x');
      perform pg_temp.egal(v_res, 'erreur:P0001:acces_refuse', 'T1.5 (2) : ' || v_role || ' : ' || v_sql);
    end loop;
  end loop;
  -- (3) Un robot qui pose lui-même la voie « écran » et l'adresse d'une personne listée : toujours rien.
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    foreach v_nom in array array['tresorerie_societes', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_historique', 'tresorerie_v_echeances', 'tresorerie_v_prevision'] loop
      perform pg_temp.egal(pg_temp.essai_robot(v_role, format('select count(*) from public.%I', v_nom)), 'lignes:0', 'T1.5 (3) : ' || v_role || ' voie écran + personne listée : 0 ligne de ' || v_nom);
    end loop;
  end loop;
end $$;
-- (4) Le compte propriétaire : 0 ligne seulement s'il n'est pas superutilisateur (un superutilisateur passe outre la sécurité par ligne).
do $$
declare v_nom text; v_n bigint;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  if (select r.rolsuper from pg_roles r where r.rolname = current_user) then
    raise notice 'T1.5 (4) : le compte propriétaire est superutilisateur : cas sauté (vrai avec --comme-cloudsql)';
  else
    for v_nom in select nom from t82_tables loop
      execute format('select count(*) from public.%I', v_nom) into v_n;
      perform pg_temp.egal(v_n, 0::bigint, 'T1.5 (4) : le propriétaire lit 0 ligne de ' || v_nom);
    end loop;
  end if;
end $$;
rollback;

-- ------------------------------------------------------------------ T1.6 : liste vide = personne ne voit rien ; la porte n'écrit pas la liste
select pg_temp.devant('espace-c', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T1.6 : liste vide : accès fermé, même pour alice');
  perform pg_temp.doit_echouer('select public.tresorerie_creer_societe(''Société A'', ''client'')', 'acces_refuse');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T1.6 : liste vide : rien à lire');
end $$;
reset role;
select pg_temp.ouvrir('espace-c', 'alice@exemple.test');
set role porte;
select pg_temp.devant('espace-c', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T1.6 : alice ajoutée par le propriétaire : le droit apparaît');
  perform public.tresorerie_creer_societe('Société A', 'client');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 1, 'T1.6 : elle écrit et lit');
  -- La porte ne peut ni ajouter ni changer la liste.
  perform pg_temp.doit_echouer('insert into public.tresorerie_acces (utilisateur) values (''bob@exemple.test'')', null);
  perform pg_temp.doit_echouer('update public.tresorerie_acces set actif = false', null);
end $$;
reset role;
-- Le cadenas lui-même : même avec un droit d'écriture rendu par erreur, la porte (ou un compte qui en hérite) ne touche pas à la liste.
begin;
grant insert, update on public.tresorerie_acces to porte;
set role porte;
select pg_temp.devant('espace-c', 'alice@exemple.test');
select pg_temp.doit_echouer('insert into public.tresorerie_acces (utilisateur) values (''bob@exemple.test'')', 'tresorerie_acces_proprietaire');
select pg_temp.doit_echouer('update public.tresorerie_acces set actif = false', 'tresorerie_acces_proprietaire');
reset role;
rollback;
select pg_temp.entrer('espace-c', 'migration');
update public.tresorerie_acces set actif = false where lower(utilisateur) = 'alice@exemple.test' and espace_id = 'espace-c';
set role porte;
select pg_temp.devant('espace-c', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T1.6 : actif = faux : le droit disparaît');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T1.6 : et plus rien à lire');
end $$;
reset role;

-- ------------------------------------------------------------------ T1.7 : cloisonnement des espaces (alice est listée dans a ET dans b)
-- Les vrais identifiants de l'espace a (société, échéance, historique), relevés d'abord, puis essayés depuis l'espace b.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table t82_ids_a (societe uuid, echeance uuid, historique uuid);
grant select, update on t82_ids_a to public;
do $$
declare v_s uuid; v_r jsonb;
begin
  v_s := (select id from public.tresorerie_societes order by nom limit 1);
  v_r := public.tresorerie_ajouter_ligne(v_s, 'ISO-1', null, 10, false, public.tresorerie_aujourdhui() + 3);
  insert into t82_ids_a values (v_s, (v_r ->> 'echeance_id')::uuid, (select h.id from public.tresorerie_historique h where h.ligne_id = pg_temp.id_de(v_r) limit 1));
end $$;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_ligne(%L, ''X'', null, 10)', (select societe from t82_ids_a)), 'societe_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_regler(%L)', (select echeance from t82_ids_a)), 'echeance_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_defaire(%L)', (select historique from t82_ids_a)), 'defaire_impossible');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T1.7 : alice est aussi listée dans l''espace b');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T1.7 : les sociétés de l''espace a sont invisibles depuis l''espace b');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 0, 'T1.7 : les lignes de a sont invisibles depuis b');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), 0, 'T1.7 : l''historique de a est invisible depuis b');
  perform public.tresorerie_saisir_solde(500, public.tresorerie_aujourdhui());
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_soldes), 0, 'T1.7 : le solde de b est invisible depuis a');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 2, 'T1.7 : a garde ses deux sociétés');
  -- Une ligne ne peut pas viser la société d'un autre espace (clé étrangère avec espace_id) : on ne peut pas non plus la fabriquer par une fonction.
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition(%L, ''mois'', 5, 100)', gen_random_uuid()), 'societe_introuvable');
end $$;
reset role;

-- ------------------------------------------------------------------ T2.1 : les quatre signes (espace b)
set role porte;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
declare f uuid; c uuid;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  c := pg_temp.id_de(public.tresorerie_creer_societe('Société C', 'client'));
  perform public.tresorerie_ajouter_ligne(f, 'S-FF', null, 100, false, public.tresorerie_aujourdhui() + 5);
  perform public.tresorerie_ajouter_ligne(f, 'S-FA', null, 100, true, public.tresorerie_aujourdhui() + 5);
  perform public.tresorerie_ajouter_ligne(c, 'S-CF', null, 100, false, public.tresorerie_aujourdhui() + 5);
  perform public.tresorerie_ajouter_ligne(c, 'S-CA', null, 100, true, public.tresorerie_aujourdhui() + 5);
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where numero = 'S-FF'), -100::numeric, 'T2.1 : facture fournisseur 100 = -100');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where numero = 'S-FA'), 100::numeric, 'T2.1 : avoir fournisseur 100 = +100');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where numero = 'S-CF'), 100::numeric, 'T2.1 : facture client 100 = +100');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where numero = 'S-CA'), -100::numeric, 'T2.1 : avoir client 100 = -100');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where montant_ttc = 100), 4, 'T2.1 : le montant stocké reste positif (100) pour les quatre');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_ligne(%L, ''NEG'', null, -5)', f), 'montant_invalide');
end $$;
reset role;

-- ------------------------------------------------------------------ T2.2 : une ligne d'Achats lit le numéro, la date et le montant dans Achats ; un avoir d'Achats (positif) prend le signe +
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table t82_lachats as select null::uuid as facture_ligne, null::uuid as facture_ech, null::uuid as avoir_ligne, null::uuid as sans_ligne, null::numeric as avant_total;
grant select, update on t82_lachats to public;
do $$
declare v_f jsonb; v_a jsonb; v_s jsonb; v_r jsonb; v_avant numeric;
begin
  v_avant := (select a_payer_fin_mois from public.tresorerie_v_prevision);
  v_f := public.tresorerie_ajouter_ligne_facture((select facture from t82_achats));
  v_a := public.tresorerie_ajouter_ligne_facture((select avoir from t82_achats));
  update t82_lachats set facture_ligne = pg_temp.id_de(v_f), facture_ech = (v_f ->> 'echeance_id')::uuid, avoir_ligne = pg_temp.id_de(v_a), avant_total = v_avant;
  perform pg_temp.egal((select numero from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), 'FA-1', 'T2.2 : le numéro vient d''Achats');
  perform pg_temp.egal((select montant_piece from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), 120::numeric, 'T2.2 : le montant vient d''Achats');
  perform pg_temp.egal((select date_piece from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), date '2026-11-02', 'T2.2 : la date vient d''Achats');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), -120::numeric, 'T2.2 : une facture d''Achats est une dépense');
  perform pg_temp.egal((select nom from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), 'Fournisseur A', 'T2.2 : sans société, le nom est celui du fournisseur d''Achats');
  perform pg_temp.egal((select sens || '/' || famille || '/' || salaires::text from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_f)), 'fournisseur/normal/false', 'T2.2 : sens, famille et salaires par défaut');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_a)), 50::numeric, 'T2.2 : un avoir d''Achats (montant positif) donne un signe +');
  perform pg_temp.egal((select avoir from public.tresorerie_v_echeances where ligne_id = pg_temp.id_de(v_a)), true, 'T2.2 : l''avoir est reconnu par le type de document d''Achats');
  perform pg_temp.egal((select numero is null and date_piece is null and montant_ttc is null from public.tresorerie_lignes where id = pg_temp.id_de(v_f)), true, 'T2.2 : la ligne ne recopie ni numéro, ni date, ni montant');
  -- Une seule ligne par facture : rejouable.
  v_r := public.tresorerie_ajouter_ligne_facture((select facture from t82_achats));
  perform pg_temp.egal(pg_temp.id_de(v_r), pg_temp.id_de(v_f), 'T2.2 : rejouée, elle rend la même ligne');
  perform pg_temp.egal((v_r ->> 'existait')::boolean, true, 'T2.2 : et le dit');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select facture from t82_achats)), 1, 'T2.2 : une seule ligne par facture');
  perform pg_temp.doit_echouer(format('select public.tresorerie_ajouter_ligne_facture(%L)', gen_random_uuid()), 'facture_introuvable');
  -- La contrainte (même si une fonction voulait recopier).
  perform set_config('app.tresorerie_porte', '1', true);
  perform pg_temp.doit_echouer(format('update public.tresorerie_lignes set numero = ''X'' where id = %L', pg_temp.id_de(v_f)), null);
  perform pg_temp.doit_echouer(format('update public.tresorerie_lignes set montant_ttc = 5 where id = %L', pg_temp.id_de(v_f)), null);
  perform set_config('app.tresorerie_porte', '', true);
end $$;
reset role;

-- ------------------------------------------------------------------ T3.1 : une écriture hors fonction est refusée (porte comme propriétaire) ; aucune suppression
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set urgent = true', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('update public.tresorerie_echeances set regle_le = current_date', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('insert into public.tresorerie_soldes (montant, date_solde, saisi_le) values (1, current_date, now())', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('insert into public.tresorerie_historique (action, qui, quand) values (''solde'', ''alice@exemple.test'', now())', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('delete from public.tresorerie_lignes', null);
  perform pg_temp.doit_echouer('truncate public.tresorerie_lignes', null);
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_lignes', 'delete'), false, 'T3.1 : porte n''a pas le droit de supprimer');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_lignes', 'truncate'), false, 'T3.1 : porte n''a pas le droit de vider');
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  -- Le propriétaire : l'insertion directe est refusée aussi (garde), la suppression et le vidage (déclencheur du socle, quel que soit le rôle).
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')', 'tresorerie_par_fonction');
  perform pg_temp.doit_echouer('delete from public.tresorerie_lignes', 'suppression_interdite');
  perform pg_temp.doit_echouer('truncate public.tresorerie_lignes', null);
  perform pg_temp.doit_echouer('delete from public.tresorerie_historique', 'suppression_interdite');
end $$;

-- ------------------------------------------------------------------ T3.2 : chaque fonction d'écriture laisse UNE ligne d'historique (qui, quand, par où, avant, après)
create or replace function pg_temp.plus(p_sql text) returns integer language plpgsql as $$
declare n0 integer := pg_temp.nb_historique();
begin
  execute p_sql;
  return pg_temp.nb_historique() - n0;
end $$;
grant execute on function pg_temp.plus(text) to public;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create temp table t82_l2 as select null::uuid as ligne, null::uuid as echeance, null::uuid as ligne3, null::uuid as echeance3;
grant select, update on t82_l2 to public;
do $$
declare v_s uuid := (select societe_a from t82_a); v_j jsonb; v_l uuid; v_e uuid; v_id uuid;
begin
  perform pg_temp.egal(pg_temp.plus('select public.tresorerie_creer_societe(''Société H'', ''client'')'), 1, 'T3.2 : creer_societe = 1 ligne d''historique');
  v_id := (select id from public.tresorerie_societes where nom = 'Société H');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_modifier_societe(%L, ''{"famille": "cotisations"}'')', v_id)), 1, 'T3.2 : modifier_societe = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_ajouter_ligne(%L, ''F-200'', null, 200, false, %L)', v_s, (public.tresorerie_aujourdhui() + 20)::text)), 1, 'T3.2 : ajouter_ligne = 1');
  v_l := (select id from public.tresorerie_lignes where numero = 'F-200');
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l);
  update t82_l2 set ligne = v_l, echeance = v_e;
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_regler(%L)', v_e)), 1, 'T3.2 : regler = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_remettre_a_payer(%L)', v_e)), 1, 'T3.2 : remettre_a_payer = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_changer_date(%L, %L)', v_e, (public.tresorerie_aujourdhui() + 30)::text)), 1, 'T3.2 : changer_date = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_marquer_urgent(%L, true)', v_l)), 1, 'T3.2 : marquer_urgent = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_corriger_ligne(%L, ''{"a_confirmer": true}'')', v_l)), 1, 'T3.2 : corriger_ligne = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_delegation(%L, true)', v_e)), 1, 'T3.2 : delegation = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_delegation_payee(%L, null)', v_e)), 1, 'T3.2 : delegation_payee = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_delegation(%L, false)', v_e)), 1, 'T3.2 : delegation retirée = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_decouper(%L, %L::jsonb)', v_l, '[{"montant": 100}, {"montant": 100}]')), 1, 'T3.2 : decouper = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_redecouper_reste(%L, %L::jsonb)', v_l, '[{"montant": 200}]')), 1, 'T3.2 : redecouper_reste = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_retirer_ligne(%L, ''essai'')', v_l)), 1, 'T3.2 : retirer_ligne = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_remettre_ligne(%L)', v_l)), 1, 'T3.2 : remettre_ligne = 1');
  perform pg_temp.egal(pg_temp.plus('select public.tresorerie_saisir_solde(100, current_date)'), 1, 'T3.2 : saisir_solde = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_creer_repetition(%L, ''mois'', 31, 100)', v_s)), 1, 'T3.2 : creer_repetition = 1');
  v_id := (select id from public.tresorerie_repetitions limit 1);
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_arreter_repetition(%L)', v_id)), 1, 'T3.2 : arreter_repetition = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_defaire(%L)', (select h.id from public.tresorerie_historique h where h.ligne_id = v_l and h.action = 'remettre' order by h.ordre desc limit 1))), 1, 'T3.2 : defaire = 1');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_ajouter_ligne_facture(%L)', (select sans_montant from t82_achats))), 1, 'T3.2 : ajouter_ligne_facture = 1 (première fois)');
  perform pg_temp.egal(pg_temp.plus(format('select public.tresorerie_ajouter_ligne_facture(%L)', (select sans_montant from t82_achats))), 0, 'T3.2 : rejouée = rien d''écrit');
  -- Le contenu : qui, quand, par où, avant, après.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where qui <> 'alice@exemple.test'), 0, 'T3.2 : qui = la personne de la requête, toujours');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where par_ou is distinct from 'ecran'), 0, 'T3.2 : par où = écran, toujours');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where quand is null), 0, 'T3.2 : quand est toujours rempli');
  perform pg_temp.egal((select (h.avant ->> 'date_saisie')::date from public.tresorerie_historique h where h.action = 'changer_date' and h.ligne_id = v_l order by h.ordre desc limit 1),
                       public.tresorerie_aujourdhui() + 20, 'T3.2 : l''avant d''un changement de date garde l''ancienne date');
  perform pg_temp.egal((select (h.apres ->> 'date_saisie')::date from public.tresorerie_historique h where h.action = 'changer_date' and h.ligne_id = v_l order by h.ordre desc limit 1),
                       public.tresorerie_aujourdhui() + 30, 'T3.2 : l''après garde la nouvelle');
end $$;
reset role;
-- L'historique et les soldes ne se modifient pas.
do $$
declare t text;
begin
  foreach t in array array['tresorerie_historique', 'tresorerie_soldes'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid = ('public.' || t)::regclass and p.proname = 'ajout_seul'), 1, 'T3.2 : ' || t || ' est en ajout seul');
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || t, 'update'), false, 'T3.2 : porte ne modifie pas ' || t);
  end loop;
end $$;

-- ------------------------------------------------------------------ T3.3 : la date lue n'est jamais écrasée ; la date saisie gagne ; l'ancienne date est dans l'historique
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_e uuid := (select facture_ech from t82_lachats); v_l uuid := (select facture_ligne from t82_lachats); v_lue date := public.tresorerie_aujourdhui() + 40;
begin
  -- On simule la lecture de la facture (PR 2) : la date lue se pose une fois.
  perform set_config('app.tresorerie_porte', '1', true);
  update public.tresorerie_echeances set date_lue = v_lue where id = v_e;
  perform pg_temp.doit_echouer(format('update public.tresorerie_echeances set date_lue = %L where id = %L', (v_lue + 1)::text, v_e), 'date_lue_figee');
  perform pg_temp.doit_echouer(format('update public.tresorerie_echeances set date_lue = null where id = %L', v_e), 'date_lue_figee');
  perform set_config('app.tresorerie_porte', '', true);
  perform pg_temp.egal((select date_echeance from public.tresorerie_v_echeances where echeance_id = v_e), v_lue, 'T3.3 : sans saisie, l''échéance est la date lue');
  perform public.tresorerie_changer_date(v_e, v_lue + 7);
  perform pg_temp.egal((select date_lue from public.tresorerie_echeances where id = v_e), v_lue, 'T3.3 : la date lue est intacte');
  perform pg_temp.egal((select date_saisie from public.tresorerie_echeances where id = v_e), v_lue + 7, 'T3.3 : la date saisie est écrite à côté');
  perform pg_temp.egal((select date_echeance from public.tresorerie_v_echeances where echeance_id = v_e), v_lue + 7, 'T3.3 : la date saisie gagne');
  perform pg_temp.egal((select h.avant ->> 'date_lue' from public.tresorerie_historique h where h.echeance_id = v_e and h.action = 'changer_date' order by h.ordre desc limit 1), v_lue::text, 'T3.3 : l''ancienne date est dans l''historique');
  perform pg_temp.doit_echouer(format('update public.tresorerie_echeances set date_lue = %L where id = %L', (v_lue + 2)::text, v_e), 'tresorerie_par_fonction');
end $$;

-- ------------------------------------------------------------------ T3.4 : cocher payée
do $$
declare v_e uuid := (select echeance from t82_l2); v_avant timestamptz; v_ech public.tresorerie_echeances%rowtype;
begin
  -- (la ligne F-200 a été découpée plus haut : on prend une ligne neuve)
  v_e := (public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'F-300', null, 300, false, public.tresorerie_aujourdhui() + 2) ->> 'echeance_id')::uuid;
  perform public.tresorerie_regler(v_e);
  select * into v_ech from public.tresorerie_echeances where id = v_e;
  perform pg_temp.egal(v_ech.regle_le, public.tresorerie_aujourdhui(), 'T3.4 : la date par défaut est aujourd''hui à Paris');
  perform pg_temp.egal(v_ech.coche_le is not null, true, 'T3.4 : l''instant de la case est posé');
  perform pg_temp.egal(v_ech.coche_par, 'alice@exemple.test', 'T3.4 : et qui a coché');
  perform pg_temp.egal((select est_regle from public.tresorerie_v_echeances where echeance_id = v_e), true, 'T3.4 : la vue la voit réglée');
  v_avant := v_ech.coche_le;
  perform public.tresorerie_regler(v_e, public.tresorerie_aujourdhui() - 3, 'cheque');
  select * into v_ech from public.tresorerie_echeances where id = v_e;
  perform pg_temp.egal(v_ech.regle_le, public.tresorerie_aujourdhui() - 3, 'T3.4 : corriger la date de règlement');
  perform pg_temp.egal(v_ech.coche_le, v_avant, 'T3.4 : sans bouger l''instant de la case');
  perform pg_temp.egal(v_ech.moyen, 'cheque', 'T3.4 : le moyen peut changer au règlement');
  perform public.tresorerie_remettre_a_payer(v_e);
  select * into v_ech from public.tresorerie_echeances where id = v_e;
  perform pg_temp.egal(v_ech.regle_le is null and v_ech.coche_le is null and v_ech.coche_par is null, true, 'T3.4 : « remettre à payer » vide la date et l''instant');
end $$;

-- ------------------------------------------------------------------ T3.5 : payer en plusieurs fois
do $$
declare v_l uuid; v_r jsonb; v_e uuid; v_n int;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'F-400', null, 300, false, public.tresorerie_aujourdhui() + 2));
  v_r := public.tresorerie_decouper(v_l, format('[{"date": "%s", "montant": 100}, {"date": "%s", "montant": 100}, {"date": "%s", "montant": 100}]',
            (public.tresorerie_aujourdhui() + 10)::text, (public.tresorerie_aujourdhui() + 40)::text, (public.tresorerie_aujourdhui() + 70)::text)::jsonb);
  perform pg_temp.egal(pg_temp.nb_avertissements(v_r), 0, 'T3.5 : trois parts qui font le total : aucun avertissement');
  perform pg_temp.egal((select array_agg(rang order by rang) from public.tresorerie_echeances where ligne_id = v_l and remplacee_le is null), array[1, 2, 3], 'T3.5 : rangs 1 à 3');
  perform pg_temp.egal((select max(nb_parts)::int from public.tresorerie_v_echeances where ligne_id = v_l), 3, 'T3.5 : nb_parts = 3');
  perform pg_temp.egal((select sum(montant) from public.tresorerie_v_echeances where ligne_id = v_l), 300::numeric, 'T3.5 : le total compte les parts, jamais la facture en plus');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = v_l and remplacee_le is not null), 1, 'T3.5 : l''échéance de départ est marquée remplacée, pas supprimée');
  -- Total qui ne tombe pas juste : un avertissement, pas une erreur.
  v_r := public.tresorerie_redecouper_reste(v_l, '[{"montant": 100}, {"montant": 100}]'::jsonb);
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'total_different'), true, 'T3.5 : 200 pour une pièce de 300 : avertissement, pas d''erreur');
  perform pg_temp.egal((select sum(montant) from public.tresorerie_v_echeances where ligne_id = v_l), 200::numeric, 'T3.5 : le découpage a bien eu lieu malgré l''avertissement');
  -- Une part réglée ne bouge pas au « redécouper le reste ».
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'F-500', null, 300, false, public.tresorerie_aujourdhui() + 2));
  perform public.tresorerie_decouper(v_l, '[{"montant": 100}, {"montant": 100}, {"montant": 100}]'::jsonb);
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l and rang = 1 and remplacee_le is null);
  perform public.tresorerie_regler(v_e);
  v_r := public.tresorerie_redecouper_reste(v_l, '[{"montant": 100}, {"montant": 100}]'::jsonb);
  perform pg_temp.egal(pg_temp.nb_avertissements(v_r), 0, 'T3.5 : le reste redécoupé + la part réglée = 300 : aucun avertissement');
  perform pg_temp.egal((select remplacee_le is null and regle_le is not null from public.tresorerie_echeances where id = v_e), true, 'T3.5 : la part réglée est intacte (même échéance, toujours réglée)');
  perform pg_temp.egal((select array_agg(rang order by rang) from public.tresorerie_echeances where ligne_id = v_l and remplacee_le is null), array[1, 2, 3], 'T3.5 : la réglée garde son rang, les nouvelles prennent les suivants');
  select count(*)::int into v_n from public.tresorerie_echeances where ligne_id = v_l;
  perform pg_temp.egal(v_n, 6, 'T3.5 : rien n''est supprimé : 1 de départ + 3 parts + 2 nouvelles');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = v_l and remplacee_le is not null), 3, 'T3.5 : trois échéances remplacées gardées');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_l), 3, 'T3.5 : la vue ne montre que les trois en vigueur');
  perform pg_temp.doit_echouer(format('select public.tresorerie_decouper(%L, ''[]''::jsonb)', v_l), 'parts_invalides');
  perform pg_temp.doit_echouer(format('select public.tresorerie_decouper(%L, ''[{"montant": 0}]''::jsonb)', v_l), 'parts_invalides');
end $$;

-- Découper une ligne dont une part est payée par le client (délégation) : refusé, rien n'est remplacé (la délégation payée a regle_le nul par construction).
do $$
declare v_l uuid; v_e uuid; v_n int;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'DEC-1', null, 300, false, public.tresorerie_aujourdhui() + 2));
  perform public.tresorerie_decouper(v_l, '[{"montant": 100}, {"montant": 200}]'::jsonb);
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l and rang = 2 and remplacee_le is null);
  perform public.tresorerie_delegation(v_e, true);
  perform public.tresorerie_delegation_payee(v_e, null);
  select count(*)::int into v_n from public.tresorerie_echeances where ligne_id = v_l;
  perform pg_temp.doit_echouer(format('select public.tresorerie_decouper(%L, ''[{"montant": 300}]''::jsonb)', v_l), 'delegation_active');
  perform pg_temp.doit_echouer(format('select public.tresorerie_redecouper_reste(%L, ''[{"montant": 300}]''::jsonb)', v_l), 'delegation_active');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = v_l), v_n, 'T3.5 : le refus ne remplace aucune échéance');
  perform pg_temp.egal((select delegation_payee_le is not null from public.tresorerie_echeances where id = v_e and remplacee_le is null), true, 'T3.5 : la part payée par le client reste en vigueur');
  -- Corriger la date d'une ligne qui a plusieurs parts : refusé (laquelle changer ?).
  perform pg_temp.doit_echouer(format('select public.tresorerie_corriger_ligne(%L, ''{"date_echeance": "2030-01-01"}''::jsonb)', v_l), 'plusieurs_parts');
end $$;

-- ------------------------------------------------------------------ T3.6 : corriger une ligne d'Achats / une ligne saisie
do $$
declare v_l uuid := (select facture_ligne from t82_lachats); v_c text; v_s uuid := (select societe_b from t82_a); v_sa uuid := (select societe_a from t82_a); v_x uuid; v_e uuid;
begin
  foreach v_c in array array['{"numero": "X"}', '{"date_piece": "2026-01-01"}', '{"montant_ttc": 10}', format('{"societe_id": "%s"}', v_s), '{"avoir": true}'] loop
    perform pg_temp.doit_echouer(format('select public.tresorerie_corriger_ligne(%L, %L::jsonb)', v_l, v_c), 'champ_achats');
  end loop;
  perform public.tresorerie_corriger_ligne(v_l, format('{"moyen": "cheque", "urgent": true, "date_echeance": "%s"}', (public.tresorerie_aujourdhui() + 60)::text)::jsonb);
  perform pg_temp.egal((select urgent from public.tresorerie_lignes where id = v_l), true, 'T3.6 : l''urgence d''une ligne d''Achats se corrige');
  perform pg_temp.egal((select moyen from public.tresorerie_echeances where ligne_id = v_l), 'cheque', 'T3.6 : le moyen aussi');
  perform pg_temp.doit_echouer(format('select public.tresorerie_corriger_ligne(%L, ''{"truc": 1}''::jsonb)', v_l), 'champ_inconnu');
  -- Une ligne saisie accepte tout.
  v_x := pg_temp.id_de(public.tresorerie_ajouter_ligne(v_sa, 'F-600', null, 100, false, public.tresorerie_aujourdhui() + 2));
  perform public.tresorerie_corriger_ligne(v_x, format('{"numero": "F-601", "montant_ttc": 150, "avoir": true, "societe_id": "%s", "date_piece": "2026-01-02", "moyen": "virement"}', v_s)::jsonb);
  perform pg_temp.egal((select numero || '/' || montant_ttc::text || '/' || avoir::text || '/' || date_piece::text from public.tresorerie_lignes where id = v_x), 'F-601/150.00/true/2026-01-02', 'T3.6 : une ligne saisie accepte numéro, montant, avoir et date');
  perform pg_temp.egal((select societe_id from public.tresorerie_lignes where id = v_x), v_s, 'T3.6 : et la société');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where ligne_id = v_x), -150::numeric, 'T3.6 : « avoir » coché par erreur se corrige (société B = client : avoir client = -)');
  perform pg_temp.egal((select moyen from public.tresorerie_echeances where ligne_id = v_x), 'virement', 'T3.6 : le moyen s''applique aux échéances non réglées');
end $$;

-- ------------------------------------------------------------------ T3.7 : doublon = avertissement, ligne créée quand même
do $$
declare v_r jsonb; v_s uuid := (select societe_a from t82_a);
begin
  v_r := public.tresorerie_ajouter_ligne(v_s, 'F-100', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 10);
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'doublon_probable'), true, 'T3.7 : même société + même numéro : avertissement');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where numero = 'F-100'), 2, 'T3.7 : la ligne est créée quand même');
  v_r := public.tresorerie_ajouter_ligne(v_s, 'F-101', null, 100, false, public.tresorerie_aujourdhui() - 3);
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'date_passee'), true, 'T3.7 : une date dans le passé : avertissement');
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'doublon_probable'), false, 'T3.7 : mais pas de doublon');
end $$;

-- ------------------------------------------------------------------ T3.8 : retirer exige une raison ; la ligne sort des vues ; remettre la rend ; rien n'est supprimé
do $$
declare v_l uuid; v_n int; v_total numeric;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'F-700', null, 700, false, public.tresorerie_aujourdhui()));
  perform pg_temp.doit_echouer(format('select public.tresorerie_retirer_ligne(%L, '''')', v_l), 'raison_obligatoire');
  perform pg_temp.doit_echouer(format('select public.tresorerie_retirer_ligne(%L, null)', v_l), 'raison_obligatoire');
  select count(*)::int into v_n from public.tresorerie_lignes;
  v_total := (select a_payer_fin_mois from public.tresorerie_v_prevision);
  perform public.tresorerie_retirer_ligne(v_l, 'Saisie en double');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_l), 0, 'T3.8 : la ligne retirée sort des vues');
  perform pg_temp.egal((select a_payer_fin_mois from public.tresorerie_v_prevision), v_total - 700, 'T3.8 : et des totaux');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), v_n, 'T3.8 : rien n''est supprimé');
  perform pg_temp.egal((select archive_le is not null and commentaire_retrait = 'Saisie en double' from public.tresorerie_lignes where id = v_l), true, 'T3.8 : la raison est gardée');
  perform pg_temp.doit_echouer(format('select public.tresorerie_regler((select id from public.tresorerie_echeances where ligne_id = %L))', v_l), 'ligne_retiree');
  perform public.tresorerie_remettre_ligne(v_l);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_l), 1, 'T3.8 : « remettre » la rend');
  perform pg_temp.egal((select a_payer_fin_mois from public.tresorerie_v_prevision), v_total, 'T3.8 : et les totaux reviennent');
end $$;

-- ------------------------------------------------------------------ T3.9 : défaire le dernier changement
do $$
declare v_l uuid; v_e uuid; v_h uuid; v_d date := public.tresorerie_aujourdhui() + 2;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'F-800', null, 800, false, v_d));
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l);
  -- changer la date puis défaire
  perform public.tresorerie_changer_date(v_e, v_d + 5);
  v_h := (select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1);
  perform public.tresorerie_defaire(v_h);
  perform pg_temp.egal((select date_saisie from public.tresorerie_echeances where id = v_e), v_d, 'T3.9 : défaire un changement de date remet l''ancienne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = v_l and action = 'defaire' and annule_id = v_h), 1, 'T3.9 : une ligne « defaire » écrite, avec annule_id');
  -- Deux « Défaire » du même changement : le second est refusé (la ligne est verrouillée avant les contrôles « déjà défait » et « dernier changement »).
  perform pg_temp.doit_echouer(format('select public.tresorerie_defaire(%L)', v_h), 'defaire_impossible');
  -- payée puis défaire
  perform public.tresorerie_regler(v_e);
  perform public.tresorerie_defaire((select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1));
  perform pg_temp.egal((select regle_le is null and coche_le is null from public.tresorerie_echeances where id = v_e), true, 'T3.9 : défaire « payée »');
  -- urgent puis défaire
  perform public.tresorerie_marquer_urgent(v_l, true);
  perform public.tresorerie_defaire((select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1));
  perform pg_temp.egal((select urgent from public.tresorerie_lignes where id = v_l), false, 'T3.9 : défaire « urgent »');
  -- corriger puis défaire
  perform public.tresorerie_corriger_ligne(v_l, '{"numero": "F-801", "montant_ttc": 5}'::jsonb);
  perform public.tresorerie_defaire((select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1));
  perform pg_temp.egal((select numero || '/' || montant_ttc::text from public.tresorerie_lignes where id = v_l), 'F-800/800.00', 'T3.9 : défaire une correction');
  -- retirer puis défaire
  perform public.tresorerie_retirer_ligne(v_l, 'Erreur');
  perform public.tresorerie_defaire((select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1));
  perform pg_temp.egal((select archive_le is null from public.tresorerie_lignes where id = v_l), true, 'T3.9 : défaire un retrait');
  -- Seul le DERNIER changement : deux changements de date, défaire le premier = impossible, puis le second, puis le premier.
  perform public.tresorerie_changer_date(v_e, v_d + 5);
  v_h := (select id from public.tresorerie_historique where ligne_id = v_l order by ordre desc limit 1);
  perform public.tresorerie_changer_date(v_e, v_d + 9);
  perform pg_temp.doit_echouer(format('select public.tresorerie_defaire(%L)', v_h), 'defaire_impossible');
  perform public.tresorerie_defaire((select id from public.tresorerie_historique where ligne_id = v_l and action = 'changer_date' and apres ->> 'date_saisie' = (v_d + 9)::text));
  perform public.tresorerie_defaire(v_h);
  perform pg_temp.egal((select date_saisie from public.tresorerie_echeances where id = v_e), v_d, 'T3.9 : défaire les deux, dans l''ordre, remet la date de départ');
  -- Une action non défaisable.
  perform pg_temp.doit_echouer(format('select public.tresorerie_defaire(%L)', (select id from public.tresorerie_historique where ligne_id = v_l and action = 'creer_ligne')), 'defaire_impossible');
  perform pg_temp.doit_echouer(format('select public.tresorerie_defaire(%L)', gen_random_uuid()), 'defaire_impossible');
end $$;

-- ------------------------------------------------------------------ T3.10 : une lettre de change décalée deux fois : avertissement (les autres moyens, jamais)
do $$
declare v_l uuid; v_e uuid; v_r jsonb; v_d date := public.tresorerie_aujourdhui() + 5; v_l2 uuid; v_e2 uuid;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'LC-1', null, 100, false, v_d, 'traite'));
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l);
  v_r := public.tresorerie_changer_date(v_e, v_d + 10);
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'traite_deja_decalee'), false, 'T3.10 : le premier changement n''avertit pas');
  v_r := public.tresorerie_changer_date(v_e, v_d + 20);
  perform pg_temp.egal(pg_temp.a_avertissement(v_r, 'traite_deja_decalee'), true, 'T3.10 : le deuxième avertit');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where echeance_id = v_e and action = 'changer_date'), 2, 'T3.10 : le nombre de changements se déduit de l''historique');
  v_l2 := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'LC-2', null, 100, false, v_d, 'virement'));
  v_e2 := (select id from public.tresorerie_echeances where ligne_id = v_l2);
  perform public.tresorerie_changer_date(v_e2, v_d + 10);
  v_r := public.tresorerie_changer_date(v_e2, v_d + 20);
  perform pg_temp.egal(pg_temp.nb_avertissements(v_r), 0, 'T3.10 : un virement décalé deux fois : aucun avertissement');
  v_r := public.tresorerie_changer_date(v_e2, v_d + 21);
  perform pg_temp.egal(pg_temp.nb_avertissements(v_r), 0, 'T3.10 : ni une troisième fois');
end $$;

-- Les délégations (spec) : la ligne reste visible, jamais « en retard », sans effet sur le solde.
do $$
declare v_l uuid; v_e uuid;
begin
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'DEL-1', null, 100, false, public.tresorerie_aujourdhui() - 5));
  v_e := (select id from public.tresorerie_echeances where ligne_id = v_l);
  perform public.tresorerie_delegation(v_e, true);
  perform pg_temp.egal((select en_retard or echeance_passee from public.tresorerie_v_echeances where echeance_id = v_e), false, 'délégation : jamais « en retard »');
  perform pg_temp.doit_echouer(format('select public.tresorerie_regler(%L)', v_e), 'delegation_active');
  perform pg_temp.egal((select est_solde from public.tresorerie_v_echeances where echeance_id = v_e), false, 'délégation : pas encore payée par le client');
  perform public.tresorerie_delegation_payee(v_e, null);
  perform pg_temp.egal((select est_solde from public.tresorerie_v_echeances where echeance_id = v_e), true, 'délégation payée : est_solde');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where echeance_id = v_e), 1, 'délégation : la ligne reste visible');
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select societe_a from t82_a), 'DEL-2', null, 100, false, public.tresorerie_aujourdhui() - 5));
  perform pg_temp.doit_echouer(format('select public.tresorerie_delegation_payee((select id from public.tresorerie_echeances where ligne_id = %L))', v_l), 'pas_en_delegation');
end $$;
reset role;

-- ------------------------------------------------------------------ T1.8 : aucun journal automatique avec des montants ou des salaires
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom like 'tresorerie\_%' and table_nom <> 'tresorerie_acces'), 0,
    'T1.8 : après société, ligne, règlement, découpage, solde et retrait, journal_modifications ne contient aucune ligne de trésorerie');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'tresorerie_acces') > 0, true, 'T1.8 : seule la liste des personnes (sans montant) y laisse sa trace');
end $$;

-- ------------------------------------------------------------------ Mise en place des espaces de calcul (T4)
select pg_temp.ouvrir('espace-d', 'alice@exemple.test');
select pg_temp.ouvrir('espace-e', 'alice@exemple.test');
select pg_temp.ouvrir('espace-f', 'alice@exemple.test');
select pg_temp.ouvrir('espace-g', 'alice@exemple.test');
select pg_temp.ouvrir('espace-h', 'alice@exemple.test');
-- l(société, numéro, montant, date, avoir) : une ligne saisie.
create or replace function pg_temp.l(p_societe uuid, p_num text, p_montant numeric, p_date date, p_avoir boolean default false) returns uuid language sql as $$
  select (public.tresorerie_ajouter_ligne(p_societe, p_num, null, p_montant, p_avoir, p_date) ->> 'echeance_id')::uuid $$;
grant execute on function pg_temp.l(uuid, text, numeric, date, boolean) to public;

-- ------------------------------------------------------------------ T4.1 : en retard
set role porte;
select pg_temp.devant('espace-d', 'alice@exemple.test');
do $$
declare f uuid; c uuid; e uuid; hier date := public.tresorerie_aujourdhui() - 1;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  c := pg_temp.id_de(public.tresorerie_creer_societe('Société C', 'client'));
  perform pg_temp.l(f, 'R1', 100, hier);
  e := pg_temp.l(f, 'R2', 100, hier);  perform public.tresorerie_regler(e);
  e := pg_temp.l(f, 'R3', 100, hier);  perform public.tresorerie_delegation(e, true);
  perform pg_temp.l(c, 'R4', 100, hier);
  perform pg_temp.l(f, 'R5', 100, public.tresorerie_aujourdhui() + 5);
  perform pg_temp.egal((select en_retard from public.tresorerie_v_echeances where numero = 'R1'), true, 'T4.1 : hier, non réglée, à payer : en retard');
  perform pg_temp.egal((select en_retard from public.tresorerie_v_echeances where numero = 'R2'), false, 'T4.1 : réglée : pas en retard');
  perform pg_temp.egal((select en_retard from public.tresorerie_v_echeances where numero = 'R3'), false, 'T4.1 : en délégation : pas en retard');
  perform pg_temp.egal((select en_retard from public.tresorerie_v_echeances where numero = 'R4'), false, 'T4.1 : à recevoir : jamais « en retard »');
  perform pg_temp.egal((select echeance_passee from public.tresorerie_v_echeances where numero = 'R4'), true, 'T4.1 : mais son échéance est passée (quel que soit le signe)');
  perform pg_temp.egal((select en_retard from public.tresorerie_v_echeances where numero = 'R5'), false, 'T4.1 : à venir : pas en retard');
  perform pg_temp.egal((select echeance_passee from public.tresorerie_v_echeances where numero = 'R5'), false, 'T4.1 : pas passée');
end $$;
reset role;

-- ------------------------------------------------------------------ T4.2 : le solde calculé
set role porte;
select pg_temp.devant('espace-e', 'alice@exemple.test');
do $$
declare f uuid; c uuid; e uuid;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  c := pg_temp.id_de(public.tresorerie_creer_societe('Société C', 'client'));
  -- Une coche faite AVANT la saisie du solde ne compte pas.
  e := pg_temp.l(f, 'P0', 70, public.tresorerie_aujourdhui());
  perform public.tresorerie_regler(e);
  perform public.tresorerie_saisir_solde(1000, public.tresorerie_aujourdhui());
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), 1000::numeric, 'T4.2 : la coche d''avant la saisie n''entre pas dans le solde');
  e := pg_temp.l(f, 'P1', 100, public.tresorerie_aujourdhui());  perform public.tresorerie_regler(e);
  e := pg_temp.l(f, 'P2', 200, public.tresorerie_aujourdhui());  perform public.tresorerie_regler(e);
  e := pg_temp.l(c, 'P3', 50, public.tresorerie_aujourdhui());   perform public.tresorerie_regler(e);
  -- Une délégation payée par le client ne change pas le solde.
  e := pg_temp.l(f, 'P4', 40, public.tresorerie_aujourdhui());
  perform public.tresorerie_delegation(e, true);
  perform public.tresorerie_delegation_payee(e, null);
  perform pg_temp.egal((select solde_saisi from public.tresorerie_v_prevision), 1000::numeric, 'T4.2 : le solde saisi');
  perform pg_temp.egal((select paye_depuis from public.tresorerie_v_prevision), 300::numeric, 'T4.2 : payé depuis la saisie : 100 + 200');
  perform pg_temp.egal((select recu_depuis from public.tresorerie_v_prevision), 50::numeric, 'T4.2 : reçu depuis la saisie : 50');
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), 750::numeric, 'T4.2 : 1 000 - 300 + 50 = 750, la délégation ne change rien');
  -- Corriger la date de règlement ne bouge pas le solde (on se fonde sur l'instant de la coche).
  perform public.tresorerie_regler((select echeance_id from public.tresorerie_v_echeances where numero = 'P1'), public.tresorerie_aujourdhui() - 30);
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), 750::numeric, 'T4.2 : une date de règlement corrigée ne change pas le solde');
  -- Un nouveau solde repart de zéro.
  perform public.tresorerie_saisir_solde(2000, public.tresorerie_aujourdhui());
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), 2000::numeric, 'T4.2 : le dernier solde saisi fait foi');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_soldes), 2, 'T4.2 : l''historique des saisies reste');
end $$;
reset role;

-- ------------------------------------------------------------------ T4.3 : encore à payer / à recevoir d'ici la fin du mois
set role porte;
select pg_temp.devant('espace-f', 'alice@exemple.test');
do $$
declare f uuid; c uuid; e uuid; hier date := public.tresorerie_aujourdhui() - 1;
        fin date := (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  c := pg_temp.id_de(public.tresorerie_creer_societe('Société C', 'client'));
  perform public.tresorerie_saisir_solde(1000, public.tresorerie_aujourdhui());
  perform pg_temp.l(f, 'M1', 100, hier);                 -- à payer, en retard : compté
  perform pg_temp.l(f, 'M2', 200, fin);                  -- à payer, fin du mois : compté
  perform pg_temp.l(f, 'M3', 400, fin + 1);              -- le mois prochain : non compté
  perform pg_temp.l(f, 'M4', 50, null);                  -- à payer sans date : compté
  perform pg_temp.l(c, 'M5', 300, hier);                 -- à recevoir en retard : compté
  perform pg_temp.l(c, 'M6', 500, fin);                  -- à recevoir fin du mois : compté
  perform pg_temp.l(c, 'M7', 1000, null);                -- à recevoir sans date : NON compté
  e := pg_temp.l(f, 'M8', 700, hier);  perform public.tresorerie_delegation(e, true);   -- délégation : exclue
  perform pg_temp.egal((select a_payer_fin_mois from public.tresorerie_v_prevision), 350::numeric, 'T4.3 : à payer d''ici la fin du mois = 100 + 200 + 50 (retard et sans date compris, délégation exclue)');
  perform pg_temp.egal((select nb_sans_date::int from public.tresorerie_v_prevision), 1, 'T4.3 : une ligne à payer sans date');
  perform pg_temp.egal((select a_recevoir_fin_mois from public.tresorerie_v_prevision), 800::numeric, 'T4.3 : à recevoir = 300 + 500 (le sans date n''est pas compté)');
  perform pg_temp.egal((select dont_en_retard from public.tresorerie_v_prevision), 300::numeric, 'T4.3 : dont en retard : 300');
  perform pg_temp.egal((select va_rester from public.tresorerie_v_prevision), 1450::numeric, 'T4.3 : va rester = 1 000 - 350 + 800 = 1 450');
end $$;
reset role;

-- ------------------------------------------------------------------ T4.4 : les semaines
set role porte;
select pg_temp.devant('espace-g', 'alice@exemple.test');
do $$
declare f uuid; c uuid; lundi date := date_trunc('week', public.tresorerie_aujourdhui()::timestamp)::date; r record; v_i int := 0;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  c := pg_temp.id_de(public.tresorerie_creer_societe('Société C', 'client'));
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_semaines), 0, 'T4.4 : aucune ligne tant qu''aucun solde n''est saisi');
  perform public.tresorerie_saisir_solde(1000, public.tresorerie_aujourdhui());
  perform pg_temp.l(f, 'W1', 100, lundi - 3);        -- en retard : semaine en cours
  perform pg_temp.l(f, 'W2', 50, null);              -- à payer sans date : semaine en cours
  perform pg_temp.l(f, 'W3', 200, lundi + 8);        -- semaine 1
  perform pg_temp.l(c, 'W4', 500, lundi + 15);       -- semaine 2
  perform pg_temp.l(c, 'W5', 40, lundi + 35);        -- hors des cinq semaines
  perform pg_temp.l(c, 'W6', 900, null);             -- à recevoir sans date : jamais compté
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_semaines), 5, 'T4.4 : cinq semaines (la semaine en cours + 4)');
  perform pg_temp.egal((select debut from public.tresorerie_v_semaines where rang_semaine = 0), lundi, 'T4.4 : la semaine en cours commence le lundi (Paris)');
  perform pg_temp.egal((select fin from public.tresorerie_v_semaines where rang_semaine = 0), lundi + 6, 'T4.4 : et finit le dimanche');
  for r in select * from public.tresorerie_v_semaines order by rang_semaine loop
    v_i := v_i + 1;
    perform pg_temp.egal(r.solde_fin, (array[850, 650, 1150, 1150, 1150])[v_i]::numeric, 'T4.4 : cumul de la semaine ' || (v_i - 1));
  end loop;
  perform pg_temp.egal((select a_payer from public.tresorerie_v_semaines where rang_semaine = 0), 150::numeric, 'T4.4 : le retard et le sans-date sont dans la semaine en cours');
  perform pg_temp.egal((select a_payer from public.tresorerie_v_semaines where rang_semaine = 1), 200::numeric, 'T4.4 : semaine 1 : 200 à payer');
  perform pg_temp.egal((select a_recevoir from public.tresorerie_v_semaines where rang_semaine = 2), 500::numeric, 'T4.4 : semaine 2 : 500 à recevoir');
end $$;
reset role;

-- ------------------------------------------------------------------ T4.5 : donnée manquante : on le dit, on ne masque pas
set role porte;
select pg_temp.devant('espace-h', 'alice@exemple.test');
do $$
declare f uuid; p record;
begin
  f := pg_temp.id_de(public.tresorerie_creer_societe('Société F', 'fournisseur'));
  perform pg_temp.l(f, 'N1', 100, null);
  select * into p from public.tresorerie_v_prevision;
  perform pg_temp.egal(p.solde_saisi is null and p.solde_calcule is null and p.va_rester is null and p.paye_depuis is null and p.recu_depuis is null and p.date_solde is null,
    true, 'T4.5 : sans solde saisi, les colonnes qui en dépendent sont NULLES (pas zéro)');
  perform pg_temp.egal(p.a_payer_fin_mois, 100::numeric, 'T4.5 : le sans-date est compté à payer');
  perform pg_temp.egal(p.nb_sans_date::int, 1, 'T4.5 : avec son compteur');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_semaines), 0, 'T4.5 : aucune semaine sans solde');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where numero = 'N1' and sans_date and mois_echeance is null), 1, 'T4.5 : une ligne sans date reste visible, avec sans_date = vrai');
end $$;
reset role;
-- Une ligne d'Achats dont la lecture a raté : visible, sans montant, jamais additionnée (espace a).
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_avant numeric; v_ligne uuid;
begin
  v_ligne := (select id from public.tresorerie_lignes where facture_id = (select sans_montant from t82_achats));
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_ligne and sans_montant and montant_signe is null), 1, 'T4.5 : la ligne d''Achats sans montant reste visible (sans_montant, montant_signe nul)');
  perform pg_temp.egal((select numero from public.tresorerie_v_echeances where ligne_id = v_ligne), 'FA-3', 'T4.5 : avec son numéro lu dans Achats');
  perform pg_temp.egal((select sum(-montant_signe) from public.tresorerie_v_echeances where ligne_id = v_ligne), null::numeric, 'T4.5 : elle ne compte dans aucune somme');
  perform pg_temp.egal((select a_payer_fin_mois from public.tresorerie_v_prevision),
    (select coalesce(sum(-e.montant_signe), 0) from public.tresorerie_v_echeances e
      where not e.est_regle and not e.delegation and e.montant_signe < 0
        and (e.date_echeance is null or e.date_echeance <= (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '1 month - 1 day')::date)),
    'T4.5 : le total à payer est la somme des seules lignes qui ont un montant');
end $$;
reset role;

-- ------------------------------------------------------------------ T5 : droits finaux (après le rejeu de 007 par tester.js) et fonctions
do $$
declare v_f record; v_r text; v_t text;
begin
  for v_f in select p.oid::regprocedure::text as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f.sig, 'execute'), v_r = 'porte', 'T5 : ' || v_f.sig || ' : droit d''exécuter pour ' || v_r);
    end loop;
  end loop;
  foreach v_t in array array['tresorerie_acces', 'tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique',
                              'tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines'] loop
    foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_table_privilege(v_r, 'public.' || v_t, 'select') or has_table_privilege(v_r, 'public.' || v_t, 'insert') or has_table_privilege(v_r, 'public.' || v_t, 'update'),
        false, 'T5 : ' || v_r || ' n''a aucun droit sur ' || v_t);
    end loop;
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || v_t, 'delete') or has_table_privilege('porte', 'public.' || v_t, 'truncate'), false, 'T5 : jamais de suppression sur ' || v_t);
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || v_t, 'select'), true, 'T5 : porte lit ' || v_t);
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_acces', 'insert') or has_table_privilege('porte', 'public.tresorerie_acces', 'update'), false, 'T5 : porte n''écrit pas la liste des personnes');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_historique', 'update') or has_table_privilege('porte', 'public.tresorerie_soldes', 'update'), false, 'T5 : porte ne modifie ni l''historique ni les soldes');
end $$;
