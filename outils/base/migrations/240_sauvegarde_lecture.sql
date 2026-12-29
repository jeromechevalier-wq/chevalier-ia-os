-- 240 : le rôle `robot_sauvegarde`, le compte EN LECTURE SEULE de la sauvegarde mensuelle du client (spec « sauvegardes et restauration », PR C0).
-- Après 001 (socle). Aucune table, aucune donnée touchée. Le rôle n'est membre d'aucun rôle et n'écrit RIEN.
-- Ce qu'il lit : toutes les tables de « public » (« toutes ses données »), y compris celles créées plus tard (droits par défaut du compte qui joue les migrations).
--   La sécurité par ligne s'applique : un espace posé, ses lignes seulement. Sans espace : rien.
-- Les règles restrictives D'ACCÈS (Trésorerie, Prévisionnel, visites, échéances, heures, e-mails : « for all », pour tous les rôles) le laissent LIRE : chacune
--   reçoit « ou robot_sauvegarde » dans son « using » seulement (jamais dans son « with check »). Le texte d'avant est rangé en commentaire de la règle.
--   Les règles restrictives de LECTURE seule (198 : saisies défaites) gardent leur TEXTE (y ajouter un « ou » casse leur réglage de vitesse pour tout le
--   monde) : au lieu de « pour tous les rôles », elles visent nommément chaque rôle qui a un droit sur la table (et son propriétaire), sauf robot_sauvegarde.
--   La sauvegarde copie donc aussi les scans et confirmations d'une saisie « même facture » défaite ; personne d'autre ne voit rien de plus.
--   Un rôle qui reçoit PLUS TARD un droit de lecture sur ces tables : REJOUER 240 (le test 240 le rappelle).
--   APRÈS une migration qui pose ou repose une règle restrictive (082 à 085, 099, 101, 125 rejouées, ou une nouvelle) : REJOUER 240 (le test 240 le rappelle).
-- Les colonnes secrètes ne sont pas écartées ici : la base ne range aucun secret (seulement des NOMS de secrets) ; le test 240 échoue si une colonne au nom suspect apparaît.
-- GESTE HORS MIGRATION, au branchement d'un client seulement : grant robot_sauvegarde to <compte de connexion de la sauvegarde> with inherit false, set true.
--   Ce compte est distinct de celui de la porte : la porte ne doit pas pouvoir prendre ce rôle (installer.js ne le donne pas).
-- Rejouable. Retour arrière : scripts/240-revenir.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
set lock_timeout = '5s';

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'robot_sauvegarde') then
    create role robot_sauvegarde nologin nobypassrls nosuperuser nocreatedb nocreaterole;
  end if;
end $$;

grant usage on schema public to robot_sauvegarde;
grant execute on function public.espace_courant(), public.espace_obligatoire() to robot_sauvegarde;

-- Les tables d'aujourd'hui, puis celles de demain. Les vues aussi : les droits par défaut ne savent pas les distinguer des tables, et une vue reposée
-- par une migration rejouée doit garder les mêmes droits qu'avant. La sauvegarde, elle, ne copie que les tables.
do $$
declare r record;
begin
  for r in select c.oid::regclass as t from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') loop
    execute format('grant select on %s to robot_sauvegarde', r.t);
  end loop;
end $$;
alter default privileges in schema public grant select on tables to robot_sauvegarde;

-- Les règles restrictives : sans ceci la sauvegarde rendrait des tables VIDES sans le dire.
do $$
declare r record; v_avant text; f record;
begin
  -- Les fonctions que ces règles appellent (fermées au public) : sans le droit de les appeler, lire la table serait refusé.
  for f in select distinct d.refobjid::regprocedure as sig from pg_depend d join pg_policy p on p.oid = d.objid join pg_class c on c.oid = p.polrelid
            where d.classid = 'pg_policy'::regclass and d.refclassid = 'pg_proc'::regclass and c.relnamespace = 'public'::regnamespace
              and not p.polpermissive and p.polcmd = '*' and p.polroles = '{0}'::oid[] loop
    execute format('grant execute on function %s to robot_sauvegarde', f.sig);
  end loop;
  for r in select p.polname, p.polrelid::regclass as t, p.oid, pg_get_expr(p.polqual, p.polrelid) as expr
             from pg_policy p join pg_class c on c.oid = p.polrelid
            where c.relnamespace = 'public'::regnamespace and not p.polpermissive and p.polcmd = '*' and p.polroles = '{0}'::oid[] and p.polqual is not null
            order by 2::text, 1 loop
    continue when position('robot_sauvegarde' in r.expr) > 0;
    v_avant := r.expr;
    execute format('alter policy %I on %s using (current_user = ''robot_sauvegarde'' or (%s))', r.polname, r.t, v_avant);
    execute format('comment on policy %I on %s is %L', r.polname, r.t, 'avant 240 : ' || v_avant);
  end loop;
end $$;

-- Les règles restrictives de lecture seule posées pour tous les rôles (ou déjà passées par ici) : la liste des rôles remplace « tous », le texte ne bouge pas.
do $$
declare r record; v_roles text;
begin
  for r in select p.polname, p.polrelid, p.polrelid::regclass as t
             from pg_policy p join pg_class c on c.oid = p.polrelid
            where c.relnamespace = 'public'::regnamespace and not p.polpermissive and p.polcmd = 'r'
              and (p.polroles = '{0}'::oid[] or obj_description(p.oid, 'pg_policy') = 'avant 240, rôles : tous')
            order by 3::text, 1 loop
    -- Un droit donné à « public » ne se traduit pas en liste : la règle reste telle quelle (le test 240 échoue et le dit).
    continue when exists (select 1 from pg_class c, aclexplode(c.relacl) a where c.oid = r.polrelid and a.grantee = 0);
    select string_agg(quote_ident(g.rolname), ', ' order by g.rolname) into v_roles from pg_roles g
     where g.rolname <> 'robot_sauvegarde' and g.oid in (
       select c.relowner from pg_class c where c.oid = r.polrelid
       union select a.grantee from pg_class c, aclexplode(c.relacl) a where c.oid = r.polrelid
       union select a.grantee from pg_attribute t, aclexplode(t.attacl) a where t.attrelid = r.polrelid and not t.attisdropped);
    execute format('alter policy %I on %s to %s', r.polname, r.t, v_roles);
    execute format('comment on policy %I on %s is %L', r.polname, r.t, 'avant 240, rôles : tous');
  end loop;
end $$;

reset lock_timeout;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
