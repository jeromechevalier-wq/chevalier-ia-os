-- 88 : le réglage de l'IA (migration 088, moteur de règles, PR R0). Données INVENTÉES seulement (espaces espace-a et espace-b, personne alice@exemple.test, cibles « fournisseur-1 », « fournisseur-2 »).
-- Chaque message d'erreur commence par le numéro du critère (R0.1a, R0.1b, R0.3…). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- Un réglage ajouté, comme le fait le service : (module, case, cible_type, cible_cle, mode).
create or replace function pg_temp.regler(p_case text, p_cle text, p_mode text, p_module text default 'achatsfactures', p_type text default 'fournisseur') returns void language plpgsql as $$
begin
  insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values (p_module, p_case, p_type, p_cle, p_mode);
end $$;
create or replace function pg_temp.courant(p_case text, p_cle text) returns text language sql as $$
  select mode from public.reglages_ia where module = 'achatsfactures' and case_code = p_case and cible_type = 'fournisseur' and cible_cle = p_cle order by ordre desc limit 1
$$;
-- « lignes:N » ou « erreur:<code> » (jamais un texte qui citerait une valeur).
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- Le detail de l'erreur d'une requête qui doit échouer (« ok » si elle passe).
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(v_d, 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ R0.12 : l'acteur robot:regles et les listes fermées (rien n'est retiré)
reset role;
do $$
begin
  perform pg_temp.egal(public.est_par_ou_valide('robot:regles'), true, 'R0.12 : « par où » robot:regles est valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:regle'), false, 'R0.12 : une faute de frappe ne passe pas');
  perform pg_temp.egal(public.est_par_ou_valide('robot:regles#1'), false, 'R0.12 : aucun détail après robot:regles');
  perform pg_temp.egal(public.est_par_ou_valide('ROBOT:regles'), false, 'R0.12 : la casse compte');
  perform pg_temp.egal(public.est_par_ou_valide('robot:copie') and public.est_par_ou_valide('robot:routine') and public.est_par_ou_valide('robot:courrier') and public.est_par_ou_valide('robot:lecture')
    and public.est_par_ou_valide('ecran') and public.est_par_ou_valide('n8n:wf_1#12') and public.est_par_ou_valide('assistant:claude') and public.est_par_ou_valide('migration') and public.est_par_ou_valide('base'),
    true, 'R0.12 : tous les « par où » d''avant (dont robot:copie) restent valides');
  perform pg_temp.egal(public.acteurs_sans_personne(), array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles', 'robot:tiers'],
    'R0.12 : la liste des acteurs sans personne = celle de 085 plus robot:regles (et robot:tiers, 207), personne retiré');
  perform pg_temp.egal(public.est_qui_valide('robot:regles'), true, 'R0.12 : robot:regles est un « qui » valide');
  perform pg_temp.egal(public.est_personne_valide('robot:regles'), false, 'R0.12 : il n''est jamais une personne (il ne décide pas)');
  perform pg_temp.egal(exists (select 1 from pg_roles where rolname in ('robot_regles', 'regles')), false, 'R0.12 : aucun rôle Postgres propre (la voie utilise le rôle porte)');
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated), 0, 'R0.12 : toutes les contraintes de liste fermée sont validées');
end $$;

-- ------------------------------------------------------------------ R0.1 : ajout seul (deux mécanismes, deux essais)
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.regler('agence', 'fournisseur-1', 'manuel');
reset role;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$update public.reglages_ia set mode = 'sans_ia' where cible_cle = 'fournisseur-1'$q$), 'ajout_seul',
    'R0.1a : une MODIFICATION est refusée par le déclencheur ajout_seul (before update)');
  perform pg_temp.egal(pg_temp.detail_de($q$delete from public.reglages_ia where cible_cle = 'fournisseur-1'$q$), 'suppression_interdite',
    'R0.1b : une SUPPRESSION est refusée par le socle (suppression_interdite)');
  perform pg_temp.egal(pg_temp.detail_de($q$truncate public.reglages_ia$q$), 'suppression_interdite', 'R0.1b : un TRUNCATE aussi');
  perform pg_temp.egal(pg_temp.courant('agence', 'fournisseur-1'), 'manuel', 'R0.1 : la ligne est intacte');
end $$;
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$update public.reglages_ia set mode = 'sans_ia'$q$), 'erreur:42501', 'R0.1c : porte n''a pas le droit de modifier');
  perform pg_temp.egal(pg_temp.essai($q$delete from public.reglages_ia$q$), 'erreur:42501', 'R0.1c : porte n''a pas le droit de supprimer');
end $$;
reset role;

-- ------------------------------------------------------------------ R0.2 / R0.3 : sans ligne rien (le service rend « manuel ») ; deux écritures = deux lignes, la dernière fait foi, l'ancienne reste au journal
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.courant('chantier', 'fournisseur-1'), null, 'R0.2 : aucune ligne pour une case jamais réglée (le service y lit « manuel »)');
  perform pg_temp.regler('chantier', 'fournisseur-1', 'auto');
  perform pg_temp.regler('chantier', 'fournisseur-1', 'manuel');
  perform pg_temp.egal((select count(*)::int from public.reglages_ia where case_code = 'chantier' and cible_cle = 'fournisseur-1'), 2, 'R0.3 : deux écritures = deux lignes');
  perform pg_temp.egal(pg_temp.courant('chantier', 'fournisseur-1'), 'manuel', 'R0.3 : le réglage courant est la dernière ligne (ordre le plus grand)');
  perform pg_temp.egal((select count(*)::int from public.reglages_ia where case_code = 'chantier' and cible_cle = 'fournisseur-1' and mode = 'auto'), 1, 'R0.3 : l''ancienne ligne reste');
  perform pg_temp.regler('bl', 'fournisseur-1', 'sans_ia');
  perform pg_temp.egal(pg_temp.courant('bl', 'fournisseur-1'), 'sans_ia', 'R0.3 : la case bl est une valeur de case_code');
  perform pg_temp.egal(pg_temp.courant('agence', 'fournisseur-1'), 'manuel', 'R0.3 : les autres cases ne bougent pas');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'reglages_ia' and action = 'insert' and apres ->> 'case_code' = 'chantier' and apres ->> 'cible_cle' = 'fournisseur-1'), 2,
    'R0.3 : les deux écritures sont au journal des modifications (la table est dans la liste du journal)');
end $$;

-- ------------------------------------------------------------------ R0.5 : une personne passe en auto à l'écran ; la ligne porte son nom et « ecran »
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
select pg_temp.regler('agence', 'fournisseur-2', 'auto');
reset role;
do $$
declare v record;
begin
  select cree_par, par_ou, mode, espace_id into v from public.reglages_ia where cible_cle = 'fournisseur-2' and case_code = 'agence' order by ordre desc limit 1;
  perform pg_temp.egal(v.cree_par, 'alice@exemple.test', 'R0.5 : la ligne porte le nom de la personne');
  perform pg_temp.egal(v.par_ou, 'ecran', 'R0.5 : par_ou = ecran');
  perform pg_temp.egal(v.mode, 'auto', 'R0.5 : auto à l''écran, par une personne');
  perform pg_temp.egal(v.espace_id, 'espace-a', 'R0.5 : la ligne est dans l''espace de la requête');
end $$;

-- ------------------------------------------------------------------ R0.6 / R0.7 : les voies. Assistant : jamais auto ; n8n et les robots : jamais d'écriture ; un acteur sans personne n'écrit pas « à l'écran »
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-3', 'auto')$q$), 'reglage_auto_ecran_seulement', 'R0.6 : un assistant ne monte JAMAIS vers auto (refus de la base)');
  perform pg_temp.regler('agence', 'fournisseur-3', 'manuel');
  perform pg_temp.regler('agence', 'fournisseur-3', 'sans_ia');
  perform pg_temp.egal(pg_temp.courant('agence', 'fournisseur-3'), 'sans_ia', 'R0.6 : un assistant peut écrire manuel et sans_ia');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:chatgpt');
do $$ begin perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('chantier', 'fournisseur-3', 'auto')$q$), 'reglage_auto_ecran_seulement', 'R0.6 : ni l''assistant ChatGPT'); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant');
do $$ begin perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('chantier', 'fournisseur-3', 'auto')$q$), 'reglage_auto_ecran_seulement', 'R0.6 : ni un assistant sans nom'); end $$;
do $$
declare v text;
begin
  foreach v in array array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles', 'robot:tiers'] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-4', 'manuel')$q$), 'reglage_voie_refusee', 'R0.7 / R0.12 : « par où » ' || v || ' n''écrit aucun réglage');
  end loop;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-4', 'manuel')$q$), 'reglage_voie_refusee', 'R0.7 : sans « par où », aucune écriture');
  -- Une voie « ecran » dont la personne est un acteur sans personne (se faire passer pour robot:regles) : refusée par la base.
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'robot:regles', false);
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-4', 'manuel')$q$), 'reglage_personne_obligatoire', 'R0.12 : la voie écran avec la personne robot:regles est refusée (jamais une personne)');
  perform set_config('app.utilisateur', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-4', 'manuel')$q$), 'reglage_personne_obligatoire', 'R0.7 : la voie écran avec la personne n8n est refusée');
  perform set_config('app.utilisateur', 'robot:regles', false);
  perform set_config('app.par_ou', 'robot:regles', false);
  perform pg_temp.egal(pg_temp.essai($q$select 1 from public.reglages_ia limit 1$q$), 'lignes:1', 'R0.12 : robot:regles peut LIRE (rôle porte)');
  perform pg_temp.egal(pg_temp.detail_de($q$select pg_temp.regler('agence', 'fournisseur-4', 'manuel')$q$), 'reglage_voie_refusee', 'R0.12 : robot:regles n''a AUCUNE écriture en R0');
  perform pg_temp.egal((select count(*)::int from public.reglages_ia where cible_cle = 'fournisseur-4'), 0, 'R0.7 : rien n''a été écrit pour fournisseur-4');
end $$;
reset role;

-- ------------------------------------------------------------------ R0.11 : listes fermées, bornes, aucune clé étrangère
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', 'f', 'manuel', 'courrier')$q$), 'erreur:23514', 'R0.11 : un module hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('tri', 'f', 'manuel')$q$), 'erreur:23514', 'R0.11 : une case hors liste est refusée');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', 'f', 'manuel', 'achatsfactures', 'chantier')$q$), 'erreur:23514', 'R0.11 : un cible_type hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', 'f', 'propose')$q$), 'erreur:23514', 'R0.11 : un mode hors liste est refusé');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', '', 'manuel')$q$), 'erreur:23514', 'R0.11 : une clé vide est refusée');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', repeat('x', 81), 'manuel')$q$), 'erreur:23514', 'R0.11 : une clé de 81 caractères est refusée');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', E'a\nb', 'manuel')$q$), 'erreur:23514', 'R0.11 : un caractère de contrôle est refusé');
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', ' a', 'manuel')$q$), 'erreur:23514', 'R0.11 : une clé avec un espace au début est refusée');
  perform pg_temp.regler('agence', repeat('x', 80), 'manuel');
  perform pg_temp.egal(pg_temp.courant('agence', repeat('x', 80)), 'manuel', 'R0.11 : 80 caractères passent (borne incluse)');
  -- Un autre espace demandé dans la ligne est ignoré : la base pose l'espace de la requête (jamais celui de la ligne envoyée).
  insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode, espace_id) values ('achatsfactures', 'agence', 'fournisseur', 'fournisseur-espace', 'manuel', 'espace-b');
  perform pg_temp.egal((select espace_id from public.reglages_ia where cible_cle = 'fournisseur-espace'), 'espace-a', 'R0.11 bis : l''espace de la ligne est celui de la requête, jamais celui demandé');
end $$;
reset role;
select pg_temp.devant('espace-b', 'alice@exemple.test', 'ecran');
set role porte;
do $$ begin perform pg_temp.egal((select count(*)::int from public.reglages_ia), 0, 'R0.11 bis : un autre espace ne voit aucun réglage (sécurité par ligne)'); end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.reglages_ia'::regclass and contype = 'f'), 0, 'R0.11 : aucune clé étrangère sur reglages_ia');
  perform pg_temp.egal((select count(*)::int from pg_index i where i.indrelid = 'public.reglages_ia'::regclass and i.indisunique and i.indpred is null
                          and pg_get_indexdef(i.indexrelid) ~ 'case_code|cible_cle|mode'), 0, 'R0.3 : aucune unicité sur le réglage courant');
  perform pg_temp.egal(pg_get_indexdef('public.reglages_ia_courant_idx'::regclass) ~ '\(espace_id, module, case_code, cible_type, cible_cle, ordre DESC\)', true, 'R0.3 : l''index du réglage courant (clé puis ordre décroissant)');
end $$;

-- ------------------------------------------------------------------ R0.10 : aucun droit pour n8n, les indicateurs et les robots (APRÈS le rejeu complet de 56 et 51, qui rejouent 088 après 007)
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal((select has_table_privilege(r, 'public.reglages_ia', 'select') or has_table_privilege(r, 'public.reglages_ia', 'insert')
                                 or has_table_privilege(r, 'public.reglages_ia', 'update') or has_table_privilege(r, 'public.reglages_ia', 'delete')
                                 or has_table_privilege(r, 'public.reglages_ia', 'truncate') or has_table_privilege(r, 'public.reglages_ia', 'references') or has_table_privilege(r, 'public.reglages_ia', 'trigger')), false,
      'R0.10 : ' || r || ' n''a AUCUN droit sur reglages_ia');
    perform pg_temp.egal((select count(*)::int from information_schema.column_privileges where table_name = 'reglages_ia' and grantee = r), 0, 'R0.10 : ' || r || ' n''a aucun droit de colonne');
  end loop;
  perform pg_temp.egal((has_table_privilege('porte', 'public.reglages_ia', 'select') and has_table_privilege('porte', 'public.reglages_ia', 'insert')), true, 'R0.10 : porte lit et ajoute');
  perform pg_temp.egal((has_table_privilege('porte', 'public.reglages_ia', 'update') or has_table_privilege('porte', 'public.reglages_ia', 'delete') or has_table_privilege('porte', 'public.reglages_ia', 'truncate')), false, 'R0.10 : porte ne modifie ni ne supprime');
end $$;
select pg_temp.devant('espace-a', 'n8n', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.egal(pg_temp.essai($q$select 1 from public.reglages_ia limit 1$q$), 'erreur:42501', 'R0.10 : n8n ne lit pas reglages_ia (42501)');
  perform pg_temp.egal(pg_temp.essai($q$insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ('achatsfactures', 'agence', 'fournisseur', 'f', 'manuel')$q$), 'erreur:42501', 'R0.10 : n8n n''écrit pas dans reglages_ia (42501)');
end $$;
reset role;
set role indicateurs;
do $$ begin
  perform pg_temp.egal(pg_temp.essai($q$select 1 from public.reglages_ia limit 1$q$), 'erreur:42501', 'R0.10 : indicateurs ne lit pas reglages_ia (42501)');
end $$;
reset role;

-- ------------------------------------------------------------------ Registre, mode d'emploi, journal : les gestes de la table neuve
-- Le modèle se lit en entrant dans l'espace modèle, la copie en entrant dans espace-a : comme sur Cloud SQL, le compte d'administration n'est pas superutilisateur et la
-- sécurité par ligne du registre et du mode d'emploi ne lui montre que l'espace en cours (R0.G trouvait 0 en --comme-cloudsql).
select public.preparer_espace('espace-a');
select pg_temp.entrer(public.espace_modele(), 'migration');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'reglages_ia' and espace_id = public.espace_modele() and nature = 'source'), 1, 'R0.G : la table est au registre du modèle (source)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs c where c.espace_id = public.espace_modele() and c.objet = 'reglages_ia'), (select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'reglages_ia'),
    'R0.G : une ligne de mode d''emploi par colonne');
end $$;
select pg_temp.devant('espace-a', 'n8n', 'n8n');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'reglages_ia' and espace_id = 'espace-a'), 1, 'R0.G : et dans la copie de chaque espace préparé');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgrelid = 'public.reglages_ia'::regclass and t.tgname in ('reglages_ia_ajout_seul', 'ba_reglages_ia_garde', 'az_socle_par_ou', 'ab_socle_id_fige', 'zz_socle_journal', 'aa_socle_qui_et_quand', 'aa_socle_pas_de_suppression', 'aa_socle_pas_de_truncate')), 8,
    'R0.G : les huit déclencheurs de la table neuve sont posés');
end $$;

-- ------------------------------------------------------------------ Rejeu de 088 (rejouable), puis les droits et les listes sont les mêmes
\ir ../migrations/088_reglages_ia.sql
\ir ../migrations/088_reglages_ia.sql
\ir aides.inc
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal((has_table_privilege(r, 'public.reglages_ia', 'select') or has_table_privilege(r, 'public.reglages_ia', 'insert')), false, 'R0.10 : après le rejeu de 088, ' || r || ' n''a toujours aucun droit');
  end loop;
  perform pg_temp.egal(public.est_par_ou_valide('robot:regles') and public.est_par_ou_valide('robot:copie'), true, 'R0.12 : après le rejeu, les « par où » sont les mêmes');
  perform pg_temp.egal(array_length(public.acteurs_sans_personne(), 1), 8, 'R0.12 : après le rejeu, huit acteurs sans personne');
end $$;
-- Retour arrière : plus d'écriture ; la lecture et les lignes restent ; puis la migration remet tout.
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/088-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.essai($q$select pg_temp.regler('agence', 'fournisseur-9', 'manuel')$q$), 'erreur:42501', 'R0.R : après le retour arrière, plus aucune écriture (42501)');
  perform pg_temp.egal(pg_temp.courant('agence', 'fournisseur-2'), 'auto', 'R0.R : les lignes et la lecture restent');
end $$;
reset role;
\ir ../migrations/088_reglages_ia.sql
\ir aides.inc
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
select pg_temp.regler('agence', 'fournisseur-9', 'manuel');
reset role;
do $$ begin perform pg_temp.egal(pg_temp.courant('agence', 'fournisseur-9'), 'manuel', 'R0.R : la migration rejouée rend l''ajout'); end $$;
select pg_temp.entrer(null, '');
