-- IB1 : la requête des IBAN connus pour les règles de lecture « IBAN de la base ET phrase » (functions/src/base/ibans-regles-lecture.js, SQL_IBANS_REGLES),
-- jouée TELLE QUELLE (même texte, vérifié par tests/lecture-factures-mycoop.test.js) sous le rôle du robot de lecture, dans une transaction en lecture seule,
-- avec le délai court que pose le serveur. Données INVENTÉES seulement (espaces espace-a et espace-b, SIREN inventés, IBAN d'exemple public). Aucune migration.
--   IB1.1 une facture qui compte (statut interne acceptee) du SIREN demandé : son IBAN est rendu ;
--   IB1.2 l'autre espace est invisible : le même IBAN chez un autre SIREN de l'espace B ne retire rien dans l'espace A, et le SIREN de B n'y rend rien ;
--   IB1.3 une facture à valider (qui ne compte pas encore) du même SIREN, avec un autre IBAN : pas rendu ;
--   IB1.4 le même IBAN vu, dans le même espace, sur une facture d'un AUTRE SIREN : plus rendu (doute).
\ir aides.inc

create temp table tib1 (nom text primary key, txt text);
grant select, insert on tib1 to public;
create or replace function pg_temp.txt(p text) returns text language sql as $$ select txt from tib1 where nom = p $$;

-- La requête du serveur, mot pour mot (entre les deux marques : le test JavaScript compare ce texte à SQL_IBANS_REGLES). Fonction SQL du droit de l'appelant (security invoker).
create or replace function pg_temp.requete(text[]) returns table(siren text, iban text) language sql as $q$
-- debut-requete
select f.fournisseur_siren as siren, f.iban_normalise as iban
  from public.factures f
 where f.fournisseur_siren = any($1::text[]) and f.statut = 'acceptee' and f.iban_normalise is not null
   and not exists (select 1 from public.factures g where g.iban_normalise = f.iban_normalise and g.fournisseur_siren is not null and g.fournisseur_siren <> f.fournisseur_siren)
 group by f.fournisseur_siren, f.iban_normalise
 order by 1, 2
 limit 50
-- fin-requete
$q$;
-- Ce que rend la requête sous le rôle du robot de lecture, avec le délai court du serveur (local à la transaction) : « siren:iban » séparés par des virgules ('' : rien).
create or replace function pg_temp.rendu(p_espace text, p_sirens text[]) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.entrer(p_espace, 'robot-lecture@exemple.test');
  set role robot_lecture;
  perform set_config('statement_timeout', '3000', true);
  select coalesce(string_agg(r.siren || ':' || r.iban, ',' order by r.siren, r.iban), '') into v from pg_temp.requete(p_sirens) r;
  reset role;
  return v;
exception when others then
  reset role;
  raise;
end $$;
-- La base retire le droit d'exécuter par défaut (007) : on le redonne aux aides de CE test, et à elles seules (comme aides.inc).
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Deux espaces peuplés par les chemins normaux : dans chacun, une facture acceptée F-1 avec le MÊME IBAN d'exemple, chacune de son SIREN.
reset role;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table ib1_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7400001');
select pg_temp.entrer('espace-b', 'bob@exemple.test');
create temp table ib1_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400002');
reset role;
insert into tib1 values ('SIREN_A', pg_temp.siren('7400001')), ('SIREN_B', pg_temp.siren('7400002')), ('SIREN_C', pg_temp.siren('7400003')),
                        ('IBAN', 'FR7630006000011234567890189'), ('IBAN_AUTRE', 'FR7619901000010000000000113');
do $$ begin
  perform pg_temp.egal(has_table_privilege('robot_lecture', 'public.factures', 'select'), true, 'IB1.0 : le robot de lecture lit la vue des factures (aucune migration de droits)');
end $$;

-- IB1.1 et IB1.2 : dans l'espace A, la facture qui compte du SIREN A rend son IBAN ; le même IBAN chez le SIREN B, dans l'espace B, est invisible et ne retire rien.
begin;
set transaction read only;
do $$ begin
  perform pg_temp.egal(pg_temp.rendu('espace-a', array[pg_temp.txt('SIREN_A')]), pg_temp.txt('SIREN_A') || ':' || pg_temp.txt('IBAN'), 'IB1.1 : la facture qui compte du SIREN rend son IBAN');
  perform pg_temp.egal(pg_temp.rendu('espace-a', array[pg_temp.txt('SIREN_B')]), '', 'IB1.2 : le SIREN de l''autre espace ne rend rien dans l''espace A');
  perform pg_temp.egal(pg_temp.rendu('espace-b', array[pg_temp.txt('SIREN_B')]), pg_temp.txt('SIREN_B') || ':' || pg_temp.txt('IBAN'), 'IB1.2 : chaque espace voit seulement ses factures');
  perform pg_temp.egal(pg_temp.rendu('espace-a', array['abc']), '', 'IB1.1 : un SIREN inconnu ne rend rien');
end $$;
commit;

-- IB1.3 : une facture à valider du SIREN A, avec un autre IBAN : elle ne compte pas encore, son IBAN n'est pas rendu.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.robot('n8n');
insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, email_message_id, fichier_path, extraction)
values ('Fournisseur MARQA', 'IB-3', 100, 20, 120, '<ib3@exemple.test>', 'ib/3.pdf',
        jsonb_build_object('numero', 'IB-3', 'iban', 'FR76 1990 1000 0100 0000 0000 113', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))));
reset role;
begin;
set transaction read only;
do $$ begin
  perform pg_temp.egal(pg_temp.rendu('espace-a', array[pg_temp.txt('SIREN_A')]), pg_temp.txt('SIREN_A') || ':' || pg_temp.txt('IBAN'), 'IB1.3 : l''IBAN d''une facture à valider n''est pas rendu');
end $$;
commit;

-- IB1.4 : le même IBAN vu, dans l'espace A, sur une facture d'un AUTRE SIREN (même à valider) : il n'est plus rendu pour le SIREN A (doute).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.robot('n8n');
insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, email_message_id, fichier_path, extraction)
values ('Fournisseur Autre', 'IB-4', 100, 20, 120, '<ib4@exemple.test>', 'ib/4.pdf',
        jsonb_build_object('numero', 'IB-4', 'iban', 'FR76 3000 6000 0112 3456 7890 189', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400003'))));
reset role;
begin;
set transaction read only;
do $$ begin
  perform pg_temp.egal(pg_temp.rendu('espace-a', array[pg_temp.txt('SIREN_A')]), '', 'IB1.4 : l''IBAN vu chez un autre SIREN du même espace n''est plus rendu');
  perform pg_temp.egal(pg_temp.rendu('espace-b', array[pg_temp.txt('SIREN_B')]), pg_temp.txt('SIREN_B') || ':' || pg_temp.txt('IBAN'), 'IB1.4 : l''autre espace n''est pas touché');
end $$;
commit;
reset role;
