-- Serveur de test : contrôle EN LECTURE SEULE des verrous de la base partagée (une instance Cloud SQL, deux bases : production et test).
-- Aucun nom de client ni adresse : tout se passe en variables psql. Exemple (proxy Cloud SQL déjà lancé, mot de passe dans l'environnement) :
--   psql -X -At -v ON_ERROR_STOP=1 -v prod=<base de production> -v test=<base de test> -v compte_prod=<compte de production> -v compte_test=<compte de test> \
--        "host=127.0.0.1 port=<port du proxy> user=<administrateur> dbname=postgres" -f scripts/serveur-test/verifier-verrous.sql
-- Chaque ligne commence par OK ou ECHEC. Un seul ECHEC (ou un compte, ou une base, introuvable) fait ÉCHOUER la commande (code de sortie non nul) : on n'ouvre pas le serveur de test.
-- Le programme ne change rien aux bases (seule une table temporaire de la séance sert au bilan).
create temp table bilan (n serial, libelle text, ok boolean not null);
set default_transaction_read_only = on;

-- 0. Les quatre objets nommés existent (sinon tout le reste est sans valeur).
insert into bilan (libelle, ok) values
  ('la base de production existe', exists (select 1 from pg_database where datname = :'prod')),
  ('la base de test existe', exists (select 1 from pg_database where datname = :'test')),
  ('le compte de production existe', exists (select 1 from pg_roles where rolname = :'compte_prod')),
  ('le compte de test existe', exists (select 1 from pg_roles where rolname = :'compte_test'));

-- 1. CONNECT fermé à PUBLIC sur les deux bases.
insert into bilan (libelle, ok)
select 'PUBLIC n''a pas CONNECT sur ' || b.nom, d.datname is not null and not exists (
         select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT')
  from (values ('la base de production', :'prod'), ('la base de test', :'test')) as b(nom, base)
  left join pg_database d on d.datname = b.base;

-- 2. Verrou croisé, seulement si les comptes et les bases existent (sinon l'ECHEC de l'étape 0 suffit).
insert into bilan (libelle, ok)
select c.libelle, coalesce(case when c.attendu then has_database_privilege(c.compte, c.base, 'CONNECT') else not has_database_privilege(c.compte, c.base, 'CONNECT') end, false)
  from (values ('le compte de test n''a pas CONNECT sur la base de production', :'compte_test', :'prod', false),
               ('le compte de test a CONNECT sur la base de test', :'compte_test', :'test', true),
               ('le compte de production n''a pas CONNECT sur la base de test', :'compte_prod', :'test', false),
               ('le compte de production a CONNECT sur la base de production', :'compte_prod', :'prod', true)) as c(libelle, compte, base, attendu)
 where exists (select 1 from pg_roles where rolname = c.compte) and exists (select 1 from pg_database where datname = c.base);

-- 3. Le compte de test est un compte ordinaire : ni superutilisateur, ni création de rôle ou de base, ni BYPASSRLS, ni réplication ; membre d'AUCUN rôle d'administration (appartenance directe ou indirecte).
insert into bilan (libelle, ok)
select 'le compte de test est un simple compte de connexion', r.rolcanlogin and not (r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolbypassrls or r.rolreplication)
  from pg_roles r where r.rolname = :'compte_test';
insert into bilan (libelle, ok)
select 'le compte de test n''est membre d''aucun rôle d''administration', not exists (
         select 1 from pg_roles g where (g.rolname like 'cloudsql%' or g.rolname = 'postgres' or g.rolname like 'pg\_%') and pg_has_role(:'compte_test', g.oid, 'MEMBER'))
 where exists (select 1 from pg_roles where rolname = :'compte_test');
-- 3 bis. Les rôles de métier endossés par le compte de test le sont SANS héritage (`inherit false`) : il peut les endosser par `set role`, il n'en hérite pas les droits.
insert into bilan (libelle, ok)
select 'le compte de test n''hérite d''aucun rôle (inherit false partout)', not exists (
         select 1 from pg_auth_members m join pg_roles u on u.oid = m.member where u.rolname = :'compte_test' and m.inherit_option)
 where exists (select 1 from pg_roles where rolname = :'compte_test');

-- 4. Seuls les comptes attendus (hors administrateurs) peuvent se connecter à chaque base.
insert into bilan (libelle, ok)
select 'aucun autre compte de connexion ne peut entrer dans ' || b.nom, not exists (
         select 1 from pg_roles r
          where r.rolcanlogin and r.rolname <> b.attendu and r.rolname !~ '^cloudsql' and r.rolname <> 'postgres' and has_database_privilege(r.rolname, b.base, 'CONNECT'))
  from (values ('la base de test', :'test', :'compte_test'), ('la base de production', :'prod', :'compte_prod')) as b(nom, base, attendu)
 where exists (select 1 from pg_database where datname = b.base);

-- Bilan : une ligne par contrôle, puis erreur s'il y a le moindre ECHEC.
select case when ok then 'OK' else 'ECHEC' end || ' : ' || libelle from bilan order by n;
do $$
begin
  if exists (select 1 from bilan where not ok) then
    raise exception 'ECHEC : % contrôle(s) en échec : le serveur de test ne doit pas être ouvert.', (select count(*) from bilan where not ok);
  end if;
end
$$;
