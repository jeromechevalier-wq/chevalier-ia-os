-- Serveur de test, PR 3 : contrôle EN LECTURE SEULE des verrous de la base partagée (une instance Cloud SQL, deux bases : production et test).
-- Aucun nom de client ni adresse : les deux bases se passent en variables psql. Exemple (le proxy Cloud SQL tourne déjà sur 127.0.0.1:5433, mot de passe dans PGPASSWORD) :
--   psql -X -At -v ON_ERROR_STOP=1 -v prod=<base de production> -v test=<base de test> -v compte_prod=<compte de la porte de production> -v compte_test=<compte de la porte de test> \
--        "host=127.0.0.1 port=5433 user=postgres dbname=postgres sslmode=disable" -f scripts/serveur-test/verifier-verrous.sql
-- Chaque ligne commence par OK ou ECHEC. Le programme ne change rien. Un seul ECHEC = on n'ouvre pas le serveur de test.
select set_config('default_transaction_read_only', 'on', false) is not null as lecture_seule \gset

-- 1. CONNECT fermé à PUBLIC sur les deux bases.
select case when exists (select 1 from pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where d.datname = :'prod' and a.grantee = 0 and a.privilege_type = 'CONNECT') then 'ECHEC' else 'OK' end || ' : PUBLIC n''a pas CONNECT sur la base de production';
select case when exists (select 1 from pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where d.datname = :'test' and a.grantee = 0 and a.privilege_type = 'CONNECT') then 'ECHEC' else 'OK' end || ' : PUBLIC n''a pas CONNECT sur la base de test';

-- 2. Verrou croisé : le compte de test n'entre que dans la base de test ; le compte de production n'entre pas dans la base de test.
select case when has_database_privilege(:'compte_test', :'prod', 'CONNECT') then 'ECHEC' else 'OK' end || ' : le compte de test n''a pas CONNECT sur la base de production';
select case when has_database_privilege(:'compte_test', :'test', 'CONNECT') then 'OK' else 'ECHEC' end || ' : le compte de test a CONNECT sur la base de test';
select case when has_database_privilege(:'compte_prod', :'test', 'CONNECT') then 'ECHEC' else 'OK' end || ' : le compte de production n''a pas CONNECT sur la base de test';
select case when has_database_privilege(:'compte_prod', :'prod', 'CONNECT') then 'OK' else 'ECHEC' end || ' : le compte de production a CONNECT sur la base de production';

-- 3. Le compte de test est un compte ordinaire : ni superutilisateur, ni création de rôle ou de base, ni BYPASSRLS, ni réplication, et il n'est membre ni de cloudsqlsuperuser ni d'un rôle administrateur.
select case when r.rolsuper or r.rolcreaterole or r.rolcreatedb or r.rolbypassrls or r.rolreplication or not r.rolcanlogin then 'ECHEC' else 'OK' end || ' : le compte de test est un simple compte de connexion'
  from pg_roles r where r.rolname = :'compte_test';
select case when exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
                         where u.rolname = :'compte_test' and (g.rolname like 'cloudsql%' or g.rolname = 'postgres' or g.rolname like 'pg\_%')) then 'ECHEC' else 'OK' end || ' : le compte de test n''est membre d''aucun rôle d''administration';
-- 4. Personne d'autre que les comptes attendus n'a CONNECT sur la base de test (liste des rôles qui peuvent s'y connecter, hors administrateurs).
select case when count(*) = 0 then 'OK' else 'ECHEC (' || string_agg(r.rolname, ', ') || ')' end || ' : aucun autre compte de connexion ne peut entrer dans la base de test'
  from pg_roles r
 where r.rolcanlogin and r.rolname not in (:'compte_test') and r.rolname !~ '^cloudsql' and r.rolname <> 'postgres'
   and has_database_privilege(r.rolname, :'test', 'CONNECT');
