-- 240 : LE COMPTE EN LECTURE SEULE DE LA SAUVEGARDE (rôle robot_sauvegarde). Critères C0-1 à C0-9. Données INVENTÉES seulement.
\ir aides.inc
reset role;
set lock_timeout = '20s';

-- Les règles restrictives telles qu'elles sont : (table, règle, lecture, écriture).
create or replace view pg_temp.regles as
  select p.polrelid::regclass::text as t, p.polname::text as regle, pg_get_expr(p.polqual, p.polrelid) as lecture,
         pg_get_expr(p.polwithcheck, p.polrelid) as ecriture, obj_description(p.oid, 'pg_policy') as note,
         (p.polcmd = '*' and p.polroles = '{0}'::oid[]) as acces, p.polroles as roles, p.polrelid as tab
    from pg_policy p join pg_class c on c.oid = p.polrelid
   where c.relnamespace = 'public'::regnamespace and not p.polpermissive;
create temp table avec as select * from pg_temp.regles;

-- C0-1 : toute règle restrictive d'accès laisse lire le rôle, et JAMAIS écrire. Les règles de lecture seule sont nommées : une nouvelle est à classer.
do $$
declare v text;
begin
  select string_agg(t || '.' || regle, ', ') into v from avec where acces and position('robot_sauvegarde' in lecture) = 0;
  if v is not null then raise exception 'C0-1 : règle restrictive qui cacherait des lignes à la sauvegarde (rejouer 240) : %', v; end if;
  perform pg_temp.egal((select string_agg(t || '.' || regle, ', ' order by t) from avec where not acces),
    'factures_meme_confirmes.factures_meme_confirmes_defaits, factures_scans.factures_scans_defaits, lignes_facture_lues.lignes_facture_lues_defaites',
    'C0-1 : règles restrictives de lecture seule (saisies défaites), une nouvelle est à classer');
  -- Aucune ne s'applique à la sauvegarde ; et tout rôle qui a un droit sur la table y reste soumis (sinon il verrait les saisies défaites).
  select string_agg(t || '.' || regle, ', ') into v from avec where not acces
     and (0 = any (roles) or (select oid from pg_roles where rolname = 'robot_sauvegarde') = any (roles));
  if v is not null then raise exception 'C0-1 : règle de lecture seule qui cache encore des lignes à la sauvegarde (rejouer 240) : %', v; end if;
  -- lignes_facture_lues_defaites vise robot_lecture seul depuis 198 : elle n'est pas concernée.
  select string_agg(t || '.' || regle, ', ') into v from avec where position('robot_sauvegarde' in coalesce(ecriture, '')) > 0;
  if v is not null then raise exception 'C0-1 : le rôle de sauvegarde apparaît dans une règle d''écriture : %', v; end if;
end $$;

-- Les rôles qui lisent une table des saisies défaites SANS être soumis à sa règle. Droits RÉELS (table ou colonne, hérités compris) ; couvert = il hérite d'un
-- des rôles visés. Superutilisateurs et « bypassrls » passent au-dessus de toute règle : hors sujet.
create or replace view pg_temp.sortis as
  select r.t || ' : ' || g.rolname as qui
    from pg_temp.regles r cross join pg_roles g
   where not r.acces and r.regle <> 'lignes_facture_lues_defaites'   -- elle vise robot_lecture seul depuis 198
     and g.rolname <> 'robot_sauvegarde' and g.rolname not like 'pg\_%' and not g.rolsuper and not g.rolbypassrls
     and (has_table_privilege(g.oid, r.tab, 'select') or has_any_column_privilege(g.oid, r.tab, 'select'))
     and not exists (select 1 from unnest(r.roles) x where pg_has_role(g.oid, x, 'usage'));
do $$
declare v text;
begin
  select string_agg(qui, ', ') into v from pg_temp.sortis;
  if v is not null then raise exception 'C0-1 : rôle avec un droit, sorti de la règle des saisies défaites (rejouer 240) : %', v; end if;
end $$;
-- Le contrôle voit bien un droit d'UNE colonne donné après coup.
begin;
grant select (id) on public.factures_scans to robot_tiers;
do $$ begin
  perform pg_temp.egal((select string_agg(qui, ', ') from pg_temp.sortis), 'factures_scans : robot_tiers', 'C0-1 : un droit d''une colonne est vu');
end $$;
rollback;

-- C0-2 : le retour arrière rend chaque règle MOT POUR MOT ; 240 n'ajoute que « robot_sauvegarde ou (le texte d'avant) » ; rejouée deux fois, rien ne change.
-- Une règle reposée après 240 (son commentaire resté là) n'est pas écrasée par le retour arrière.
create table public.essai_240r (id int);
create policy essai_240r on public.essai_240r as restrictive using (false);
comment on policy essai_240r on public.essai_240r is 'avant 240 : true';
\ir ../scripts/240-revenir.sql
\ir ../scripts/240-revenir.sql
do $$ begin
  perform pg_temp.egal((select pg_get_expr(polqual, polrelid) from pg_policy where polname = 'essai_240r'), 'false', 'C0-2 : une règle plus récente n''est pas écrasée');
end $$;
drop table public.essai_240r;
create temp table sans as select * from pg_temp.regles;
do $$ begin
  perform pg_temp.egal((select count(*)::int from sans where not acces and 0 = any (roles)), 2, 'C0-2 : les deux règles de lecture redeviennent pour tous');
  perform pg_temp.egal((select count(*)::int from sans where coalesce(lecture, '') || coalesce(ecriture, '') like '%robot_sauvegarde%' or note like 'avant 240%'), 0, 'C0-2 : plus aucune trace');
  perform pg_temp.egal(has_table_privilege('robot_sauvegarde', 'public.fournisseurs', 'select'), false, 'C0-2 : droit de lecture retiré');
  perform pg_temp.egal(has_schema_privilege('robot_sauvegarde', 'public', 'usage') and has_table_privilege('robot_sauvegarde', 'public.factures_identite', 'select'), false, 'C0-2 : schéma et tables');
end $$;
\ir ../migrations/240_sauvegarde_lecture.sql
\ir ../migrations/240_sauvegarde_lecture.sql
do $$
declare v text;
begin
  perform pg_temp.egal((select count(*)::int from pg_temp.regles), (select count(*)::int from sans), 'C0-2 : aucune règle ajoutée ni retirée');
  perform pg_temp.egal((select count(*)::int from pg_temp.regles r join avec a using (t, regle) where r.roles is distinct from a.roles or r.note is distinct from a.note), 0, 'C0-2 : rejouée, mêmes rôles et mêmes notes');
  select string_agg(s.t || '.' || s.regle, ', ') into v from sans s join pg_temp.regles r using (t, regle)
   where r.ecriture is distinct from s.ecriture
      or case when s.acces then r.note is distinct from 'avant 240 : ' || s.lecture or position('(CURRENT_USER = ''robot_sauvegarde''::name) OR ' in r.lecture) <> 2
              else r.lecture is distinct from s.lecture end;
  if v is not null then raise exception 'C0-2 : règle changée autrement que prévu : %', v; end if;
end $$;

-- C0-3 : le rôle ne peut rien d'autre que lire : aucune écriture (table ou colonne), aucune appartenance, aucun pouvoir.
do $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
     and (has_table_privilege('robot_sauvegarde', c.oid, 'insert,update,delete,truncate,references,trigger')
          or has_any_column_privilege('robot_sauvegarde', c.oid, 'insert,update,references'));
  if v is not null then raise exception 'C0-3 : droit d''écriture sur : %', v; end if;
  select string_agg(c.relname, ', ') into v from pg_class c where c.relnamespace = 'public'::regnamespace and case when c.relkind = 'S' then has_sequence_privilege('robot_sauvegarde', c.oid, 'usage,update') else false end;
  if v is not null then raise exception 'C0-3 : droit sur des suites : %', v; end if;
  perform pg_temp.egal(has_schema_privilege('robot_sauvegarde', 'public', 'create'), false, 'C0-3 : ne crée rien');
  perform pg_temp.egal((select rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolcanlogin from pg_roles where rolname = 'robot_sauvegarde'), false, 'C0-3 : aucun pouvoir');
  perform pg_temp.egal((select count(*)::int from pg_auth_members m join pg_roles r on r.oid = m.member where r.rolname = 'robot_sauvegarde'), 0, 'C0-3 : membre d''aucun rôle');
  -- Une fonction qui agit avec les droits de son auteur et que le rôle pourrait appeler contournerait la lecture seule (les déclencheurs ne s'appellent pas).
  select string_agg(p.oid::regprocedure::text, ', ') into v from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and p.prorettype <> 'trigger'::regtype and has_function_privilege('robot_sauvegarde', p.oid, 'execute');
  if v is not null then raise exception 'C0-3 : fonction « security definer » ouverte au rôle : %', v; end if;
end $$;

-- C0-4 : TOUTES les tables se lisent, et la sécurité par ligne de l'espace reste posée sur chacune.
do $$
declare v text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not has_table_privilege('robot_sauvegarde', c.oid, 'select');
  if v is not null then raise exception 'C0-4 : table absente de la sauvegarde : %', v; end if;
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not (c.relrowsecurity and c.relforcerowsecurity);
  if v is not null then raise exception 'C0-4 : table lue sans sécurité par ligne (tous les espaces seraient mélangés) : %', v; end if;
end $$;

-- C0-5 : aucune colonne au nom de secret. Une nouvelle : la classer ici (et l'écarter de la sauvegarde si elle porte une VALEUR secrète).
do $$
declare v text;
begin
  select string_agg(a.attrelid::regclass::text || '.' || a.attname, ', ' order by 1) into v
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and a.attnum > 0 and not a.attisdropped
     and a.attname ~* '(secret|jeton|token|mdp|mot_de_passe|password|passwd|api_?key|(^|_)cle_)'
     and a.attname not in ('nom_secret', 'nouveau_nom_secret',   -- des NOMS de secrets, jamais une valeur
                           'jetons_entree', 'jetons_sortie',    -- des comptes de « tokens » d'IA, des nombres
                           'cle_openrouter',                    -- couts_ia : le LIBELLÉ de la clé utilisée (« <espace> - achats »), jamais sa valeur
                           'cle_nom',                           -- openrouter_cles_releves : le nom de la clé relevée, jamais sa valeur
                           -- des clés de MÉTIER (rapprochement, unicité, classement), aucun secret
                           'cle_facture_vue', 'cle_bl_vue', 'cle_unicite', 'cle_type', 'cle_fiche', 'cle_depart', 'malgre_cle_fausse', 'cle_metier',
                           'raison_sans_cle_metier', 'cle_reprise');
  if v is not null then raise exception 'C0-5 : colonne au nom suspect, à classer : %', v; end if;
end $$;

-- C0-6 : une table créée plus tard est lue sans rien faire, et reste en lecture seule.
create table public.essai_240 (id int);
do $$ begin
  perform pg_temp.egal(has_table_privilege('robot_sauvegarde', 'public.essai_240', 'select'), true, 'C0-6 : lue d''office');
  perform pg_temp.egal(has_table_privilege('robot_sauvegarde', 'public.essai_240', 'insert,update,delete'), false, 'C0-6 : sans écriture');
end $$;
drop table public.essai_240;

-- C0-7 : les lignes de son espace seulement, y compris derrière les règles restrictives (Trésorerie, Prévisionnel).
grant robot_sauvegarde to current_user with set true, inherit false;
alter table public.tresorerie_societes disable trigger user;
alter table public.previsionnel_rubriques disable trigger user;
alter table public.tresorerie_societes no force row level security;
alter table public.previsionnel_rubriques no force row level security;
insert into public.tresorerie_societes (espace_id, cree_par, modifie_par, nom, sens) values
  ('espace-240', 'alice@exemple.test', 'alice@exemple.test', 'Société inventée', 'fournisseur'),
  ('autre-240', 'alice@exemple.test', 'alice@exemple.test', 'Société d''ailleurs', 'fournisseur');
insert into public.previsionnel_rubriques (espace_id, cree_par, modifie_par, annee, cle, titre, role) values
  ('espace-240', 'alice@exemple.test', 'alice@exemple.test', 2030, 'ventes', 'Rubrique inventée', (public.liste_previsionnel_roles_rubriques())[1]);
alter table public.tresorerie_societes force row level security;
alter table public.previsionnel_rubriques force row level security;

-- Sans la règle 240 : rien (preuve que ces tables sont bien fermées, et que la migration est nécessaire).
set role robot_sauvegarde;
select pg_temp.entrer(null, '');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'C0-7 : sans espace, rien');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_rubriques), 0, 'C0-7 : sans espace, rien (prévisionnel)');
end $$;
select pg_temp.entrer('espace-240', '');
do $$ begin
  perform pg_temp.egal((select string_agg(nom, ',') from public.tresorerie_societes), 'Société inventée', 'C0-7 : la Trésorerie de son espace seulement');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_rubriques), 1, 'C0-7 : le Prévisionnel de son espace');
end $$;

-- C0-8 : chaque table se lit VRAIMENT (une règle qui appelle une fonction interdite au rôle ferait échouer la sauvegarde).
do $$
declare r record;
begin
  for r in select c.oid::regclass as t from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format('select count(*) from %s', r.t);
  end loop;
end $$;

-- C0-9 : toute écriture est refusée.
do $$ begin
  perform pg_temp.doit_echouer('update public.tresorerie_societes set nom = ''X''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('insert into public.fournisseurs (nom) values (''X'')', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.factures_identite', 'MESSAGE:permission denied');
end $$;
reset role;

-- Les autres rôles ne lisent rien de plus qu'avant : la règle ne s'ouvre qu'à CE rôle.
set role porte;
select pg_temp.entrer('espace-240', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'C0-9 : la porte sans accès Trésorerie ne voit toujours rien');
  perform pg_temp.egal((select count(*)::int from public.previsionnel_rubriques), 0, 'C0-9 : la porte hors écran ne voit toujours rien');
end $$;
reset role;
