-- 68 : la trace de la relève du Courrier (migration 067). Données INVENTÉES.
\ir aides.inc
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into public.courrier_boites (code, adresse, nom_secret) values ('r68', 'assistant-r68@exemple.test', 'ESPACEA_COURRIER_IMAP_R68') returning id as b \gset
select set_config('t.b', :'b', false);
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
set role robot_courrier;
do $$
declare v_b uuid := current_setting('t.b')::uuid;
begin
  insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values (v_b, 1, 10, 'essai'), (v_b, 1, 10, 'essai'), (v_b, 1, 10, 'essai'), (v_b, 1, 11, 'essai'), (v_b, 1, 12, 'essai'), (v_b, 1, 12, 'vu');
  perform pg_temp.egal((select string_agg(uid::text, ',' order by uid) from (select uid from public.courrier_uids where boite_id = v_b and uidvalidity = 1 group by uid
    having bool_or(etat = 'vu') or count(*) filter (where etat = 'essai') >= 3) s), '10,12', '067 : abandonné après 3 essais, ou vu');
  perform pg_temp.egal((select v.nom_secret || '|' || (b.cree_le is not null)::text from public.v_courrier_boites v join public.courrier_boites b on b.id = v.boite_id where v.boite_id = v_b),
    'ESPACEA_COURRIER_IMAP_R68|true', '067 : le robot lit la boîte et sa date de création');
  perform pg_temp.doit_echouer('update public.courrier_uids set etat = ''vu''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.courrier_uids', 'MESSAGE:permission denied');
end $$;
select pg_temp.entrer('espace-b', 'robot:courrier');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.courrier_uids), 0, '067 : isolement entre espaces');
end $$;
reset role;
do $$
declare v_r text;
begin
  foreach v_r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_any_column_privilege(v_r, 'public.courrier_uids', 'SELECT') or has_any_column_privilege(v_r, 'public.courrier_uids', 'INSERT'), false, '067 : aucun droit pour ' || v_r);
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.courrier_uids', 'INSERT') or has_table_privilege('porte', 'public.courrier_uids', 'UPDATE'), false, '067 : porte n''écrit pas');
end $$;
select set_config('app.par_ou', '', false);
