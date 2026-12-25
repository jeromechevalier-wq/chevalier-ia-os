-- 55 : la voie du robot « courrier » (migration 054, module Courrier V1, PR 1). Données INVENTÉES (espace espace-a, aucune personne réelle).
-- Chaque message d'erreur commence par le numéro du critère de la PR 1 qu'il prouve :
--   1.1 « par où » = robot:courrier accepté ; robot:courrier est un acteur sans personne ; « qui » vérifié (voie n8n fermée) l'accepte ; jamais une personne ;
--   1.2 le rôle robot_courrier est refusé partout hors de son dépôt : chaque table, chaque vue, chaque fonction métier (chaque refus essayé) ;
--   1.7 dépôt de bout en bout sous le rôle robot_courrier : usage du schéma, fonctions du socle, ajout dans une table de dépôt ET dans journal_modifications
--       (journal automatique), refus de modifier ou de supprimer ;
--   1.9 les quatre rôles existent, aucun n'est trop puissant (le test 01 les compte aussi).
-- En PR 1, les tables de Courrier n'existent pas encore (055) : la table de dépôt est une table D'ESSAI, posée ici comme le seront les tables de Courrier
-- (socle, « par où », identifiant figé, registre source, listes fermées), avec le droit d'ajout que 055 donnera au robot. Le critère 1.7 est refait
-- sur les vraies tables Courrier par la PR 2 (055) : test 57, critère 2.14.
\ir aides.inc
grant execute on function pg_temp.doit_echouer(text, text) to public;   -- appelée sous le rôle robot_courrier

-- ------------------------------------------------------------------ La table de dépôt d'essai (compte d'administration, comme une migration)
select pg_temp.entrer(null, 'migration');
create table public.essai_depot_courrier (id uuid primary key default gen_random_uuid(), objet text not null check (char_length(objet) <= 500));
select public.poser_socle('essai_depot_courrier');
select public.poser_par_ou('essai_depot_courrier');
select public.poser_id_fige('essai_depot_courrier');
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier)
values ('essai_depot_courrier', 'source', null, null, false, 'Table d''essai du test 55 : un dépôt du robot courrier.', 'Table d''essai du test 55.');
select public.structure_fin();
select public.poser_listes_socle('essai_depot_courrier');
select public.poser_liste_tables_journal();
revoke all on public.essai_depot_courrier from public, porte, robot_reflets, indicateurs, robot_courrier;
grant select, insert on public.essai_depot_courrier to robot_courrier;

-- ------------------------------------------------------------------ 1.9 : les quatre rôles, aucun trop puissant ; robot_courrier n'hérite d'aucun autre
do $$
declare v text;
begin
  perform pg_temp.egal((select count(*)::int from pg_roles where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier')), 4,
    '1.9 : les quatre rôles porte, robot_reflets, indicateurs, robot_courrier existent');
  select string_agg(rolname, ', ') into v from pg_roles
   where rolname = 'robot_courrier' and (rolbypassrls or rolsuper or rolcreaterole or rolcreatedb or rolcanlogin or rolreplication);
  if v is not null then raise exception '1.9 : robot_courrier trop puissant (bypassrls, superutilisateur, création ou connexion)'; end if;
  if pg_has_role('robot_courrier', 'porte', 'member') or pg_has_role('robot_courrier', 'robot_reflets', 'member')
     or pg_has_role('robot_courrier', 'indicateurs', 'member') then
    raise exception '1.2 : robot_courrier ne doit être membre d''aucun autre rôle (il hériterait de leurs droits)';
  end if;
  if exists (select 1 from pg_auth_members m where m.member = 'robot_courrier'::regrole) then
    raise exception '1.2 : robot_courrier ne reçoit aucun autre rôle';
  end if;
  if not has_schema_privilege('robot_courrier', 'public', 'usage') or has_schema_privilege('robot_courrier', 'public', 'create') then
    raise exception '1.7 : robot_courrier a l''usage du schéma public, jamais le droit d''y créer';
  end if;
end $$;

-- ------------------------------------------------------------------ 1.1 : les deux listes
do $$
begin
  perform pg_temp.egal(public.est_par_ou_valide('robot:courrier'), true, '1.1 : « robot:courrier » est un « par où » valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot'), false, '1.1 : « robot » seul refusé');
  perform pg_temp.egal(public.est_par_ou_valide('robot:autre'), false, '1.1 : « robot:autre » refusé');
  perform pg_temp.egal(public.est_par_ou_valide('robot:courrier#1'), false, '1.1 : aucun détail après robot:courrier');
  perform pg_temp.egal(public.est_par_ou_valide('ROBOT:courrier'), false, '1.1 : la casse compte');
  perform pg_temp.egal(public.est_par_ou_valide(' robot:courrier'), false, '1.1 : aucun espace');
  -- Les voies d'avant restent acceptées, mot pour mot (1.5).
  perform pg_temp.egal(public.est_par_ou_valide('ecran') and public.est_par_ou_valide('n8n:wf_1#12') and public.est_par_ou_valide('assistant:claude')
    and public.est_par_ou_valide('migration') and public.est_par_ou_valide('base'), true, '1.5 : les voies d''avant restent acceptées');
  perform pg_temp.egal(public.est_par_ou_valide('n8n:'), false, '1.5 : « n8n: » vide toujours refusé');
  perform pg_temp.egal('robot:courrier' = any (public.acteurs_sans_personne()), true, '1.1 : robot:courrier est un acteur sans personne');
  perform pg_temp.egal(public.acteurs_sans_personne(), array['n8n', 'migration', 'base', 'robot:courrier', 'robot:lecture', 'robot:routine', 'robot:copie', 'robot:regles', 'robot:tiers'], '1.1 : la liste des acteurs sans personne (058 y ajoute robot:lecture, 083 robot:routine, 085 robot:copie, 088 robot:regles, 207 robot:tiers)');
  perform pg_temp.egal(public.est_qui_valide('robot:courrier'), true, '1.1 : robot:courrier est un « qui » valide');
  perform pg_temp.egal(public.est_personne_valide('robot:courrier'), false, '1.1 : le robot n''est jamais une personne (il ne décide pas)');
  perform pg_temp.egal(public.est_qui_valide('robot:autre'), false, '1.1 : aucun autre robot (robot:lecture : 058, test 60 ; robot:routine : 083, test 83)');
end $$;

-- ------------------------------------------------------------------ 1.7 et 1.1 : un dépôt de bout en bout sous le rôle robot_courrier
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
set role robot_courrier;
-- 1.7 : l'ajout passe (usage du schéma, valeurs par défaut, déclencheurs du socle, listes fermées, journal automatique avec les droits de l'appelant).
insert into public.essai_depot_courrier (objet, cree_par, par_ou) values ('Facture 100 € (inventé)', 'intrus@exemple.test', 'ecran');
-- 1.7 : modifier, supprimer, lire ou écrire le journal en direct : refusé.
select pg_temp.doit_echouer($q$update public.essai_depot_courrier set objet = 'autre'$q$, null);
select pg_temp.doit_echouer($q$delete from public.essai_depot_courrier$q$, null);
select pg_temp.doit_echouer($q$select count(*) from public.journal_modifications$q$, null);
select pg_temp.doit_echouer($q$update public.journal_modifications set qui = 'x'$q$, null);
reset role;

do $$
declare r record; v_n int;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  select * into r from public.essai_depot_courrier;
  perform pg_temp.egal(r.objet, 'Facture 100 € (inventé)', '1.7 : la ligne déposée est là');
  perform pg_temp.egal(r.espace_id, 'espace-a', '1.7 : dans l''espace de la requête');
  perform pg_temp.egal(r.cree_par, 'robot:courrier', '1.1 : « qui » = robot:courrier (jamais la valeur envoyée)');
  perform pg_temp.egal(r.modifie_par, 'robot:courrier', '1.1 : modifié par = robot:courrier');
  perform pg_temp.egal(r.par_ou, 'robot:courrier', '1.1 : « par où » = robot:courrier (jamais la valeur envoyée)');
  select count(*)::int into v_n from public.journal_modifications j
   where j.table_nom = 'essai_depot_courrier' and j.enregistrement_id = r.id and j.action = 'insert' and j.qui = 'robot:courrier' and j.par_ou = 'robot:courrier';
  perform pg_temp.egal(v_n, 1, '1.7 : le journal automatique a reçu sa ligne (qui et par où = robot:courrier)');
end $$;

-- 1.1 : la voie n8n FERMÉE (023) : « qui » est pris dans l'identité vérifiée ; robot:courrier passe (acteur sans personne).
select pg_temp.entrer(null, 'migration');
select public.fermer_voie_n8n();
select pg_temp.entrer('espace-a', 'robot:courrier');
set role robot_courrier;
insert into public.journal_modifications (table_nom, action, qui) values ('essai_depot_courrier', 'insert', 'quelquun@exemple.test');
insert into public.essai_depot_courrier (objet) values ('BL 100 € (inventé)');
reset role;
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'essai_depot_courrier' and qui = 'robot:courrier'), 3,
    '1.1 : voie n8n fermée : le journal prend « robot:courrier » (identité de la requête), jamais le nom envoyé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where qui = 'quelquun@exemple.test'), 0,
    '1.1 : le nom envoyé n''est jamais écrit');
end $$;
select pg_temp.entrer(null, 'migration');
select public.rouvrir_voie_n8n();

-- 1.1 : sans la migration 054, la base refuserait robot:courrier : une valeur hors liste reste refusée (la contrainte vaut pour toute nouvelle ligne).
select pg_temp.entrer('espace-a', 'robot:autre');
select set_config('app.par_ou', 'robot:courrier', false);
select pg_temp.doit_echouer($q$insert into public.essai_depot_courrier (objet) values ('x')$q$, 'MESSAGE:par_liste');
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:autre', false);   -- (058 : robot:lecture est désormais valide ; un autre robot reste refusé)
select pg_temp.doit_echouer($q$insert into public.essai_depot_courrier (objet) values ('x')$q$, 'par_ou_invalide');
select set_config('app.par_ou', '', false);

-- 1.1 : toutes les contraintes de liste fermée sont validées (aucune « non validée »).
do $$
declare v text;
begin
  select string_agg(c.relname || '.' || k.conname, ', ') into v from pg_constraint k join pg_class c on c.oid = k.conrelid
   where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated;
  if v is not null then raise exception '1.1 : contraintes de liste fermée non validées : %', v; end if;
end $$;

-- ------------------------------------------------------------------ 1.2 : refusé partout hors de son dépôt (droits du catalogue)
do $$
declare v text;
  -- PR 2 (055) : le dépôt réel : lecture des boîtes, de leur journal, des tournées et des e-mails ; ajout des e-mails, des pièces et des tournées. RIEN d'autre.
  v_permis text[] := array['journal_modifications:INSERT', 'essai_depot_courrier:SELECT', 'essai_depot_courrier:INSERT',
    'courrier_boites:SELECT', 'courrier_boites_journal:SELECT', 'courrier_tournees:SELECT', 'courrier_courriels:SELECT', 'v_courrier_boites:SELECT',
    'courrier_courriels:INSERT', 'courrier_pieces:INSERT', 'courrier_tournees:INSERT',
    -- PR 3 (056) : lire les règles, leur journal et les étiquettes pour proposer ; ajouter des propositions. Rien d'autre (jamais les tris).
    'courrier_regles:SELECT', 'courrier_regles_journal:SELECT', 'courrier_etiquettes:SELECT', 'courrier_propositions:INSERT',
    -- PR 5 (067) : la trace de la relève.
    'courrier_uids:SELECT', 'courrier_uids:INSERT'];
  -- Les seules fonctions qu'il exécute : celles du socle (054).
  v_fonctions text[] := array['espace_courant()', 'utilisateur_courant()', 'espace_obligatoire()', 'utilisateur_obligatoire()',
    'socle_qui_et_quand()', 'socle_pas_de_suppression()', 'ajout_seul()', 'socle_journal()', 'journal_modifications_avant()',
    'est_email(text)', 'acteurs_sans_personne()', 'est_qui_valide(text)', 'est_par_ou_valide(text)', 'liste_actions_journal()',
    'par_ou_courant()', 'socle_par_ou()', 'socle_id_fige()', 'journal_qui_verifie()', 'qui_verifie()'];
begin
  select string_agg(c.relname || ':' || p.p, ', ' order by c.relname, p.p) into v
    from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
     and has_table_privilege('robot_courrier', c.oid, p.p)
     and not (c.relname || ':' || p.p) = any (v_permis);
  if v is not null then raise exception '1.2 : robot_courrier a des droits en trop : %', v; end if;
  -- Et pas une colonne par-ci par-là (droit sur une colonne sans droit sur la table) : aucune ACL de colonne au nom du rôle, nulle part.
  select string_agg(c.relname || '.' || a.attname, ', ') into v
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped and a.attacl is not null
     and exists (select 1 from aclexplode(a.attacl) x where x.grantee = 'robot_courrier'::regrole);
  if v is not null then raise exception '1.2 : robot_courrier a des droits de colonne : %', v; end if;
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p
   where p.pronamespace = 'public'::regnamespace and has_function_privilege('robot_courrier', p.oid, 'execute')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')   -- extensions (pg_trgm)
     and not exists (select 1 from unnest(v_fonctions) f where ('public.' || f)::regprocedure = p.oid);
  if v is not null then raise exception '1.2 : robot_courrier exécute des fonctions hors du socle : %', v; end if;
  -- Les fonctions du socle données par 054 sont bien là (sinon 1.7 ne prouverait rien).
  select string_agg(f, ', ') into v from unnest(v_fonctions) f where not has_function_privilege('robot_courrier', ('public.' || f)::regprocedure, 'execute');
  if v is not null then raise exception '1.7 : fonctions du socle manquantes pour robot_courrier : %', v; end if;
end $$;

-- 1.2 : chaque refus ESSAYÉ sous le rôle : lire chaque table et chaque vue, ajouter dans chaque table (sauf son dépôt), appeler des fonctions métier.
select pg_temp.entrer('espace-a', 'robot:courrier');
set role robot_courrier;
do $$
declare r record; v_essais int := 0; v_etat text;
  -- 2.14 : ce que le robot peut VRAIMENT faire sur les tables Courrier (055) : lire ces quatre tables, ajouter dans ces trois. Chaque cas est essayé des deux côtés.
  v_lit text[] := array['courrier_boites', 'courrier_boites_journal', 'courrier_tournees', 'courrier_courriels', 'v_courrier_boites',
    'courrier_regles', 'courrier_regles_journal', 'courrier_etiquettes', 'courrier_uids'];   -- 056 : pour proposer ; 067 : la trace
  v_ajoute text[] := array['courrier_courriels', 'courrier_pieces', 'courrier_tournees', 'courrier_propositions', 'courrier_uids'];   -- 056 : courrier_propositions ; 067
begin
  for r in select c.relname, c.relkind from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and c.relname <> 'essai_depot_courrier'
            order by 1 loop
    begin
      execute format('select 1 from public.%I limit 1', r.relname);
      if not r.relname = any (v_lit) then raise exception '1.2 : robot_courrier a pu lire %', r.relname; end if;
      v_essais := v_essais + 1;
    exception when insufficient_privilege then
      if r.relname = any (v_lit) then raise exception '1.2 : robot_courrier devrait pouvoir lire % (dépôt, 055)', r.relname; end if;
      v_essais := v_essais + 1;
    end;
    continue when r.relkind <> 'r' or r.relname = 'journal_modifications';
    begin
      execute format('insert into public.%I default values', r.relname);
      raise exception '1.2 : un ajout « default values » dans % aurait dû échouer', r.relname;
    exception when insufficient_privilege then
      if r.relname = any (v_ajoute) then raise exception '1.2 : robot_courrier devrait pouvoir ajouter dans % (dépôt, 055)', r.relname; end if;
      v_essais := v_essais + 1;
    when not_null_violation or check_violation or foreign_key_violation then
      -- Le droit d'ajout existe : la base refuse la ligne vide pour une AUTRE raison (colonnes obligatoires).
      if not r.relname = any (v_ajoute) then raise exception '1.2 : robot_courrier a pu ajouter dans % (erreur d''une autre sorte)', r.relname; end if;
      v_essais := v_essais + 1;
    end;
    begin
      execute format('update public.%I set cree_le = cree_le where false', r.relname);
      raise exception '1.2 : robot_courrier a pu modifier %', r.relname;
    exception when insufficient_privilege then v_essais := v_essais + 1;
              when undefined_column then v_essais := v_essais + 1;   -- (toutes les tables ont cree_le : jamais vu)
    end;
    begin
      execute format('delete from public.%I where false', r.relname);
      raise exception '1.2 : robot_courrier a pu supprimer dans %', r.relname;
    exception when insufficient_privilege then v_essais := v_essais + 1;
    end;
  end loop;
  if v_essais < 100 then raise exception '1.2 : trop peu de refus essayés (%) : le test ne prouverait rien', v_essais; end if;
  -- Des fonctions métier d'Achats : refusées avant même de lire une table.
  foreach v_etat in array array['select public.personne_id(''a@exemple.test'')', 'select public.demander_ticket_n8n(''essai'')',
                                'select * from public.lister_favoris_os()', 'select public.preparer_espaces()', 'select public.courrier_preparer_espace(''espace-a'')'] loop
    begin
      execute v_etat;
      raise exception '1.2 : robot_courrier a pu lancer : %', v_etat;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
reset role;
