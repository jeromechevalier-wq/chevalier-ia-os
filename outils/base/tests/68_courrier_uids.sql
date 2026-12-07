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
  insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values (v_b, 1, 11, 'echec');
  perform pg_temp.egal((select string_agg(uid || ':' || e || ':' || x || ':' || v, ',' order by uid) from (select uid, count(*) filter (where etat = 'essai') as e,
    count(*) filter (where etat = 'echec') as x, bool_or(etat = 'vu') as v from public.courrier_uids where boite_id = v_b and uidvalidity = 1 group by uid) s),
    '10:3:0:false,11:1:1:false,12:1:0:true', '067 : essais, échecs et vus comptés par e-mail');
  perform pg_temp.doit_echouer('insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values (gen_random_uuid(), 1, 1, ''autre'')', 'MESSAGE:courrier_uids_etat_check');
  perform pg_temp.egal((select v.nom_secret || '|' || (b.cree_le is not null)::text from public.v_courrier_boites v join public.courrier_boites b on b.id = v.boite_id where v.boite_id = v_b),
    'ESPACEA_COURRIER_IMAP_R68|true', '067 : le robot lit la boîte et sa date de création');
  -- Les deux autres lectures de la relève passent sous les droits du robot.
  perform pg_temp.egal((select (greatest(b.cree_le, coalesce((select max(j.cree_le) from public.courrier_boites_journal j where j.boite_id = b.id and j.geste = 'changee'), b.cree_le)) = b.cree_le)::text
    from public.courrier_boites b where b.id = v_b), 'true', '067 : date de départ sans changement');
  perform pg_temp.egal((select max(recu_le) is null from public.courrier_courriels where boite_id = v_b and imap_uidvalidity is distinct from 1), true, '067 : dernier ancien e-mail lisible');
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
