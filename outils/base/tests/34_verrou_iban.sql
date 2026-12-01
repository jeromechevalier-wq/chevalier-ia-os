-- 34 : un verrou par IBAN dans le déclencheur de 024, contre deux enregistrements simultanés (migration 032, sujet A65 du 29/11/2026).
-- Données INVENTÉES (espace espace-a ; e-mails @exemple.test ; IBAN d'exemple publics).
-- A65-1 : le cas normal ne change pas : une écriture directe (n8n) d'un IBAN neuf passe ; le même IBAN pour un AUTRE fournisseur est refusé
--         (iban_deja_confirme_ailleurs) ; confirmer_iban marche comme avant.
-- A65-2 : le verrou est pris : dans la transaction d'une écriture directe, le verrou consultatif de l'IBAN (clé 'iban:' || espace || ':' || IBAN,
--         la même que confirmer_iban) est tenu par cette séance (pg_locks). Vaut dans les trois modes de tester.js.
-- A65-3 : DEUX CONNEXIONS pour de vrai (extension dblink, seulement si le compte des tests peut l'installer : pas en mode « comme Cloud SQL ») :
--         la 1re transaction écrit l'IBAN pour le fournisseur 1 sans valider ; la 2e connexion essaie le même IBAN pour le fournisseur 2 :
--         elle ATTEND (verrou consultatif), pg_try_advisory_xact_lock y rend faux ; la 1re valide ; la 2e est alors refusée
--         (iban_deja_confirme_ailleurs) et n'écrit rien. Deux cas : écriture directe contre écriture directe, confirmer_iban contre écriture directe.
\ir aides.inc
-- Jamais de blocage sans fin pour cette séance non plus (A65-3 attend une 2e connexion).
set lock_timeout = '20s';
set statement_timeout = '60s';

select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- Deux fournisseurs, et pour chacun une facture par IBAN d'essai (l'écriture directe exige une facture du même espace).
create temp table cas (four1 uuid, four2 uuid, siren1 text, siren2 text, iban text, f1 uuid, f2 uuid);
grant select, insert on cas to public;
do $$
declare v_s1 text := pg_temp.siren('7650001'); v_s2 text := pg_temp.siren('7650002'); v_four1 uuid; v_four2 uuid; v_iban text; v_f1 uuid; v_f2 uuid; i int := 0;
begin
  select a.entreprise_id into v_four1 from public.creer_agence_et_fournisseur(v_s1 || '00012', null, 'Premier MARQA', 'Agence un', 'Ville', 'alice-marqa@exemple.test') a;
  select a.entreprise_id into v_four2 from public.creer_agence_et_fournisseur(v_s2 || '00012', null, 'Second MARQA', 'Agence deux', 'Ville', 'alice-marqa@exemple.test') a;
  foreach v_iban in array array['GB82WEST12345698765432', 'DE89370400440532013000', 'FR1420041010050500013M02606', 'NL91ABNA0417164300'] loop
    i := i + 1;
    perform pg_temp.egal(public.iban_valide(v_iban), true, 'A65 : IBAN d''essai valide ' || v_iban);
    perform pg_temp.robot('n8n');
    insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Premier MARQA', 'P-' || i, 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_s1), 'iban', v_iban))
    returning id into v_f1;
    insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Second MARQA', 'S-' || i, 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_s2), 'iban', v_iban))
    returning id into v_f2;
    perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
    insert into cas values (v_four1, v_four2, v_s1, v_s2, v_iban, v_f1, v_f2);
  end loop;
end $$;

-- ------------------------------------------------------------------ A65-1 : le cas normal ne change pas
do $$
declare c record;
begin
  select * into c from cas where iban = 'GB82WEST12345698765432';
  perform pg_temp.robot('n8n');
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par)
  values (c.four1, c.siren1, c.iban, c.f1, 'Par n8n', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                      c.four2, c.siren2, c.iban, c.f2, 'Par n8n', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select existait from public.confirmer_iban(c.four1, c.iban, c.f1, 'Le standard au 04', 'alice-marqa@exemple.test')), true,
                       'A65-1 : confirmer_iban retrouve la ligne écrite');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, %L, %L, %L)', c.four2, c.iban, c.f2, 'M. Durand au 04', 'alice-marqa@exemple.test'),
                               'iban_deja_confirme_ailleurs');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = c.iban and revoque_le is null), 1, 'A65-1 : une seule vérification active');
end $$;

-- ------------------------------------------------------------------ A65-2 : le verrou de l'IBAN est pris par l'écriture directe
do $$
declare c record; k bigint;
begin
  select * into c from cas where iban = 'DE89370400440532013000';
  k := hashtextextended('iban:espace-a:' || c.iban, 0);
  perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                          and classid::bigint = ((k >> 32) & 4294967295) and objid::bigint = (k & 4294967295) and objsubid = 1), 0,
                       'A65-2 : pas de verrou avant l''écriture');
  perform pg_temp.robot('n8n');
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par)
  values (c.four1, c.siren1, c.iban, c.f1, 'Par n8n', 'alice-marqa@exemple.test');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                          and classid::bigint = ((k >> 32) & 4294967295) and objid::bigint = (k & 4294967295) and objsubid = 1), 1,
                       'A65-2 : l''écriture directe tient le verrou de l''IBAN (même clé que confirmer_iban)');
end $$;
-- Rendu à la fin de la transaction.
do $$ declare k bigint := hashtextextended('iban:espace-a:DE89370400440532013000', 0); begin
  perform pg_temp.egal((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()
                          and classid::bigint = ((k >> 32) & 4294967295) and objid::bigint = (k & 4294967295)), 0, 'A65-2 : verrou rendu à la fin de la transaction');
end $$;

-- ------------------------------------------------------------------ A65-3 : deux connexions pour de vrai (si dblink peut s'installer)
reset role;
create temp table deux (possible boolean, pid_c2 int);
grant select, update on deux to public;
do $$ begin
  begin
    create schema essai_dblink;
    create extension dblink schema essai_dblink;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'A65-3 sauté : dblink ne peut pas s''installer ici (%), A65-2 prouve le verrou', sqlerrm;
  end;
end $$;

-- La 2e connexion : même base, même prise locale, même compte ; espace-a, robot n8n.
do $$ begin
  if (select possible from deux) then
    perform essai_dblink.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s',
      split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
    perform essai_dblink.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
    perform essai_dblink.dblink_exec('c2', 'set app.utilisateur = ''n8n''');
    perform essai_dblink.dblink_exec('c2', 'set role robot_reflets');
    -- Jamais de blocage sans fin : la 2e connexion abandonne un verrou attendu plus de 15 s, et toute requête de plus de 30 s.
    perform essai_dblink.dblink_exec('c2', 'set lock_timeout = ''15s''');
    perform essai_dblink.dblink_exec('c2', 'set statement_timeout = ''30s''');
    update deux set pid_c2 = (select pid from essai_dblink.dblink('c2', 'select pg_backend_pid()') as t(pid int));
  end if;
end $$;

-- Attend (5 s au plus) que la 2e connexion soit bloquée sur un verrou consultatif ; rend vrai si c'est le cas.
create or replace function pg_temp.c2_attend_verrou() returns boolean language plpgsql as $$
declare v_pid int := (select pid_c2 from deux); i int;
begin
  for i in 1..50 loop
    if exists (select 1 from pg_locks where pid = v_pid and locktype = 'advisory' and not granted) then return true; end if;
    if essai_dblink.dblink_is_busy('c2') = 0 then return false; end if;
    perform pg_sleep(0.1);
  end loop;
  return false;
end $$;

-- Cas 1 : écriture directe contre écriture directe.
begin;
do $$
declare c record; v_attend boolean;
begin
  if not (select possible from deux) then return; end if;
  select * into c from cas where iban = 'FR1420041010050500013M02606';
  perform pg_temp.robot('n8n');
  insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par)
  values (c.four1, c.siren1, c.iban, c.f1, 'Par n8n, connexion 1', 'alice-marqa@exemple.test');
  reset role;
  -- Tant que la 1re transaction n'est pas validée, la 2e connexion ne peut pas prendre le verrou de cet IBAN.
  perform pg_temp.egal((select ok from essai_dblink.dblink('c2', format('select pg_try_advisory_xact_lock(hashtextextended(%L, 0))', 'iban:espace-a:' || c.iban)) as t(ok boolean)),
                       false, 'A65-3 : le verrou de l''IBAN est occupé pour la 2e connexion');
  perform essai_dblink.dblink_send_query('c2', format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                                       c.four2, c.siren2, c.iban, c.f2, 'Par n8n, connexion 2', 'alice-marqa@exemple.test'));
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'A65-3 : la 2e écriture du même IBAN ATTEND la 1re (avant 032, elle passait tout de suite)');
end $$;
commit;
do $$
declare c record; v_n int;
begin
  if not (select possible from deux) then return; end if;
  select * into c from cas where iban = 'FR1420041010050500013M02606';
  select count(*)::int into v_n from essai_dblink.dblink_get_result('c2', false) as t(statut text);
  perform pg_temp.egal(strpos(coalesce(essai_dblink.dblink_error_message('c2'), ''), 'déjà vérifié pour un autre fournisseur') > 0, true,
                       'A65-3 : la 2e écriture, après l''attente, est refusée (iban_deja_confirme_ailleurs)');
  perform essai_dblink.dblink_get_result('c2', false);   -- le résultat vide de fin
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = c.iban), 1, 'A65-3 : une seule ligne écrite pour cet IBAN');
  perform pg_temp.egal((select siren from public.ibans_confirmes where iban = c.iban), c.siren1, 'A65-3 : c''est celle de la 1re connexion');
end $$;

-- Cas 2 : confirmer_iban (une personne, par la porte) contre une écriture directe (n8n).
begin;
do $$
declare c record; v_attend boolean;
begin
  if not (select possible from deux) then return; end if;
  select * into c from cas where iban = 'NL91ABNA0417164300';
  set role porte;
  perform pg_temp.egal((select existait from public.confirmer_iban(c.four1, c.iban, c.f1, 'Le standard au 04', 'alice-marqa@exemple.test')), false,
                       'A65-3 : confirmer_iban écrit (connexion 1)');
  reset role;
  perform essai_dblink.dblink_send_query('c2', format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                                       c.four2, c.siren2, c.iban, c.f2, 'Par n8n, connexion 2', 'alice-marqa@exemple.test'));
  v_attend := pg_temp.c2_attend_verrou();
  perform pg_temp.egal(v_attend, true, 'A65-3 : l''écriture directe attend confirmer_iban');
end $$;
commit;
do $$
declare c record; v_n int;
begin
  if not (select possible from deux) then return; end if;
  select * into c from cas where iban = 'NL91ABNA0417164300';
  select count(*)::int into v_n from essai_dblink.dblink_get_result('c2', false) as t(statut text);
  perform pg_temp.egal(strpos(coalesce(essai_dblink.dblink_error_message('c2'), ''), 'déjà vérifié pour un autre fournisseur') > 0, true,
                       'A65-3 : l''écriture directe, après l''attente, est refusée');
  perform essai_dblink.dblink_get_result('c2', false);
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = c.iban), 1, 'A65-3 : une seule ligne écrite pour cet IBAN');
  perform essai_dblink.dblink_disconnect('c2');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ 032 rejouée : rien ne change, le déclencheur une seule fois
create temp table avant_rejeu as select (select count(*) from public.ibans_confirmes) as n;
\ir ../migrations/032_verrou_iban.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.ibans_confirmes) = n from avant_rejeu), true, 'A65 : 032 rejouée n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_malgre_alerte'), 1, 'A65 : le déclencheur une seule fois');
  perform pg_temp.egal(pg_get_functiondef('public.ibans_confirmes_malgre_alerte()'::regprocedure) ~ 'pg_advisory_xact_lock', true, 'A65 : la fonction porte le verrou');
  perform pg_temp.egal((select string_agg(r, ',' order by r) from unnest(array['porte', 'robot_reflets', 'indicateurs']) r
                         where has_function_privilege(r, 'public.ibans_confirmes_malgre_alerte()', 'execute')), 'indicateurs,porte,robot_reflets', 'A65 : droits inchangés');
end $$;
