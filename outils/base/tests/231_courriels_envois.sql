-- 231 : LA BASE DES E-MAILS ENVOYÉS DEPUIS L'APPLI (spec « gabarit fenêtre e-mail », PR E2) : réservation, issue, état calculé, plafond du jour, règle des 10 minutes,
-- cadenas, voies, droits, deux espaces, rejeu, retour arrière. Un bloc nommé par critère 14, 15 et 16. Données INVENTÉES seulement (adresses en @exemple.fr et @exemple.test).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create temp table p231 (nom text primary key, id uuid);
grant select, insert, update on p231 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p231 where nom = p $$;
-- Le numéro de demande au nom donné (tiré au premier appel).
create or replace function pg_temp.demande(p text) returns uuid language sql as $$
  insert into p231 values (p, gen_random_uuid()) on conflict (nom) do update set id = p231.id returning id
$$;
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return case when sqlstate = 'P0001' then coalesce(nullif(v_d, ''), 'sans detail') else 'sqlstate:' || sqlstate end;
  end;
  return 'ok';
end $$;
create or replace function pg_temp.verifier(p_nom text, p_obtenu text, p_attendu text) returns void language plpgsql as $$
begin
  if p_obtenu is distinct from p_attendu then
    raise exception 'ÉCHEC % : obtenu « % », attendu « % »', p_nom, p_obtenu, p_attendu;
  end if;
end $$;
-- Une réservation de l'usage « hausse_fournisseur », sans pièce : demande au nom p_nom, destinataires p_a, sujet p_cible.
create or replace function pg_temp.reserver(p_nom text, p_a text[], p_renvoi boolean default false, p_plafond integer default 50,
                                            p_cible jsonb default '{"negociations": ["n1"]}') returns jsonb language sql as $$
  select public.courriel_reserver(pg_temp.demande(p_nom), 'hausse_fournisseur', p_cible, p_a, '{}'::text[], '{}'::uuid[], 0, 0, null, p_renvoi, p_plafond)
$$;
create or replace function pg_temp.envoi(p_nom text) returns uuid language sql as $$
  select e.id from public.courriels_envois e where e.demande_id = pg_temp.id(p_nom) and e.espace_id = public.espace_courant()
$$;
create or replace function pg_temp.etat(p_nom text) returns text language sql as $$
  select v.etat from public.v_courriels_envois v where v.demande_id = pg_temp.id(p_nom) and v.espace_id = public.espace_courant()
$$;
create or replace function pg_temp.nb(p_table text) returns text language plpgsql as $$
declare v integer;
begin
  execute format('select count(*) from public.%I where espace_id = public.espace_courant()', p_table) into v;
  return v::text;
end $$;
-- vieillir(demande, minutes) : base jetable seulement. Le propriétaire recule l'heure de la réservation et de son issue (déclencheurs et sécurité par ligne
-- forcée levés le temps de l'écriture, puis remis). C'est le seul moyen de voir « incertain » et la règle des 10 minutes sans attendre.
create or replace function pg_temp.vieillir(p_nom text, p_min integer) returns void language plpgsql as $$
declare v_role text := current_user; v_envoi uuid := pg_temp.envoi(p_nom); t text;
begin
  if v_envoi is null then raise exception 'vieillir : envoi % introuvable', p_nom; end if;
  reset role;
  foreach t in array array['courriels_envois', 'courriels_envois_issues'] loop
    execute format('alter table public.%I no force row level security', t);
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  update public.courriels_envois set cree_le = cree_le - make_interval(mins => p_min) where id = v_envoi;
  update public.courriels_envois_issues set cree_le = cree_le - make_interval(mins => p_min), parti_le = parti_le - make_interval(mins => p_min) where envoi_id = v_envoi;
  foreach t in array array['courriels_envois', 'courriels_envois_issues'] loop
    execute format('alter table public.%I enable trigger user', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
  execute format('set role %I', v_role);
end $$;
-- photo() : les lignes de l'espace courant, mot pour mot (nombres et empreinte), pour prouver qu'un rejeu ou un retour arrière ne change rien.
create temp table photos (nom text primary key, valeur text);
grant select, insert on photos to public;
create or replace function pg_temp.photo() returns text language sql as $$
  select concat_ws('/', (select count(*) from public.courriels_envois e where e.espace_id = public.espace_courant()),
                        (select count(*) from public.courriels_envois_issues i where i.espace_id = public.espace_courant()),
                        (select md5(string_agg(to_jsonb(e)::text, '|' order by e.id)) from public.courriels_envois e where e.espace_id = public.espace_courant()),
                        (select md5(string_agg(to_jsonb(i)::text, '|' order by i.id)) from public.courriels_envois_issues i where i.espace_id = public.espace_courant()))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
-- Deux espaces connus de la base, comme dans une vraie maison : une ligne journalisée dans chacun (les tables des e-mails n'ont pas de journal, et la base
-- reconnaît ses espaces par le journal quand une migration est rejouée).
do $$
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform public.creer_chantier('Chantier A', null, 'Client A', null, null, null, null, null, 'alice@exemple.test');
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform public.creer_chantier('Chantier B', null, 'Client B', null, null, null, null, null, 'bob@exemple.test');
end $$;

-- ------------------------------------------------------------------ CRITÈRE 14 : deux réservations du même numéro de demande : la seconde rend la première, une seule ligne
do $$
declare r jsonb; r2 jsonb; v_ref uuid := gen_random_uuid();
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  r := pg_temp.reserver('D1', array['fournisseur@exemple.fr']);
  perform pg_temp.verifier('14 : première réservation', concat_ws('/', r ->> 'resultat', r ->> 'etat', r ->> 'restant'), 'reserve/en_cours/49');
  -- la seconde, même avec d'autres adresses et un autre sujet : c'est la première qui est rendue, rien n'est écrit
  r2 := pg_temp.reserver('D1', array['autre@exemple.fr'], true, 50, '{"negociations": ["n9"]}');
  perform pg_temp.verifier('14 : seconde réservation', concat_ws('/', r2 ->> 'resultat', r2 ->> 'etat', (r2 ->> 'envoi_id') = (r ->> 'envoi_id')), 'deja_vu/en_cours/t');
  perform pg_temp.verifier('14 : une seule ligne', pg_temp.nb('courriels_envois'), '1');
  perform pg_temp.verifier('14 : la ligne est celle de la première', (select array_to_string(e.destinataires, ',') || '/' || e.renvoi_accorde from public.courriels_envois e),
    'fournisseur@exemple.fr/false');
  -- une fois parti : le même numéro rend « parti » et son heure, toujours sans rien écrire
  r := public.courriel_noter_issue(pg_temp.envoi('D1'), 'parti', null, now(), 0, true, v_ref);
  perform pg_temp.verifier('14 : issue notée', concat_ws('/', r ->> 'etat', r ->> 'geste_joue', (r ->> 'reference_metier') = v_ref::text), 'parti/true/t');
  r2 := pg_temp.reserver('D1', array['fournisseur@exemple.fr']);
  perform pg_temp.verifier('14 : déjà parti', concat_ws('/', r2 ->> 'resultat', r2 ->> 'etat', (r2 ->> 'parti_le') is not null, (r2 ->> 'reference_metier') = v_ref::text),
    'deja_vu/parti/t/t');
  perform pg_temp.verifier('14 : toujours une ligne et une issue', pg_temp.nb('courriels_envois') || pg_temp.nb('courriels_envois_issues'), '11');
  -- la base elle-même refuse un deuxième numéro identique (écriture directe sous la marque du cadenas)
  perform set_config('app.courriel_par_fonction', 'courriels_envois', true);
  perform pg_temp.verifier('14 : unicité dans la base', pg_temp.detail_de(format($q$insert into public.courriels_envois (demande_id, usage, cible, destinataires, destinataires_cle)
    values (%L, 'essai', '{}', array['a@exemple.fr'], public.courriel_cle_adresses(array['a@exemple.fr']))$q$, pg_temp.id('D1'))), 'sqlstate:23505');
  perform set_config('app.courriel_par_fonction', '', true);
end $$;

-- ------------------------------------------------------------------ CRITÈRE 15 : le compte du jour ne compte que parti, incertain (et en cours, § 17.3) de l'espace ;
-- une ligne d'un autre espace n'est jamais lue
do $$
declare r jsonb; v_attendu integer;
  -- l'envoi vieilli de 11 minutes est-il encore du jour de Paris ? (non entre minuit et 0 h 11 : le test reste juste à toute heure)
  v_j11 integer := case when ((now() - interval '11 minutes') at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date then 1 else 0 end;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  r := public.courriel_lire_etat();
  perform pg_temp.verifier('15 : départ (D1 parti)', concat_ws('/', r ->> 'compte', r ->> 'restant', r ->> 'plafond', r ->> 'jour'),
    '1/49/50/' || (now() at time zone 'Europe/Paris')::date);
  -- un échec ne compte pas
  perform pg_temp.reserver('D2', array['b2@exemple.fr']);
  perform pg_temp.verifier('15 : en cours compte', public.courriel_lire_etat() ->> 'compte', '2');
  perform public.courriel_noter_issue(pg_temp.envoi('D2'), 'echec', 'envoi_refuse');
  perform pg_temp.verifier('15 : échec', pg_temp.etat('D2') || '/' || (public.courriel_lire_etat() ->> 'compte'), 'echec/1');
  -- un envoi en cours compte
  perform pg_temp.reserver('D3', array['b3@exemple.fr']);
  perform pg_temp.verifier('15 : en cours', pg_temp.etat('D3') || '/' || (public.courriel_lire_etat() ->> 'compte'), 'en_cours/2');
  insert into p231 values ('envoi-A-D3', pg_temp.envoi('D3'));
  -- un envoi sans issue depuis plus de 10 minutes est « incertain », et compte
  perform pg_temp.reserver('D4', array['b4@exemple.fr']);
  perform pg_temp.vieillir('D4', 11);
  perform pg_temp.verifier('15 : incertain', pg_temp.etat('D4') || '/' || (public.courriel_lire_etat() ->> 'compte'), 'incertain/' || (2 + v_j11));
  -- un envoi parti avant-hier ne compte pas aujourd'hui
  perform pg_temp.reserver('D5', array['b5@exemple.fr']);
  perform public.courriel_noter_issue(pg_temp.envoi('D5'), 'parti', null, now());
  perform pg_temp.vieillir('D5', 2880);
  v_attendu := 2 + v_j11;
  perform pg_temp.verifier('15 : parti avant-hier', pg_temp.etat('D5') || '/' || (public.courriel_lire_etat() ->> 'compte'), 'parti/' || v_attendu);
  perform pg_temp.verifier('15 : les états sont ceux de la liste', (select bool_and(v.etat = any (public.liste_courriels_etats()))::text from public.v_courriels_envois v), 'true');

  -- l'autre espace : le même numéro de demande y est libre (unique PAR espace), son compte est le sien, il ne lit ni n'écrit rien de A
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.verifier('15 : B ne lit rien de A', pg_temp.nb('courriels_envois') || (select count(*)::text from public.courriels_envois)
    || (select count(*)::text from public.v_courriels_envois) || (select count(*)::text from public.courriels_envois_issues), '0000');
  perform pg_temp.verifier('15 : B part de zéro', public.courriel_lire_etat() ->> 'compte', '0');
  r := pg_temp.reserver('D1', array['fournisseur@exemple.fr']);
  perform pg_temp.verifier('15 : même numéro, autre espace', r ->> 'resultat', 'reserve');
  perform pg_temp.verifier('15 : compte de B', public.courriel_lire_etat() ->> 'compte', '1');
  perform pg_temp.verifier('15 : B n''écrit pas sur un envoi de A', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti')$q$,
    (select id from p231 where nom = 'envoi-A-D3'))), 'envoi_introuvable');

  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('15 : le compte de A n''a pas bougé', public.courriel_lire_etat() ->> 'compte', v_attendu::text);
  perform pg_temp.verifier('15 : A ne lit aucune ligne de B', (select count(*)::text from public.courriels_envois e where e.espace_id = 'espace-b')
    || (select count(*)::text from public.v_courriels_envois v where v.espace_id = 'espace-b') || '/' || pg_temp.nb('courriels_envois'), '00/5');

  -- le plafond : atteint = refus « plafond », rien n'est écrit ; une place = une réservation, puis refus
  perform pg_temp.verifier('15 : plafond atteint', pg_temp.detail_de(format($q$select pg_temp.reserver('D6', array['b6@exemple.fr'], false, %s)$q$, v_attendu)), 'plafond');
  perform pg_temp.verifier('15 : rien d''écrit au refus', pg_temp.nb('courriels_envois'), '5');
  r := pg_temp.reserver('D6', array['b6@exemple.fr'], false, v_attendu + 1);
  perform pg_temp.verifier('15 : dernière place', concat_ws('/', r ->> 'resultat', r ->> 'restant'), 'reserve/0');
  perform pg_temp.verifier('15 : plafond atteint par un envoi en cours', pg_temp.detail_de(format($q$select pg_temp.reserver('D7', array['b7@exemple.fr'], false, %s)$q$, v_attendu + 1)), 'plafond');
  perform pg_temp.verifier('15 : restant jamais négatif', public.courriel_lire_etat(1) ->> 'restant', '0');
  perform pg_temp.verifier('15 : plafond borné (0)', pg_temp.detail_de($q$select pg_temp.reserver('D7', array['b7@exemple.fr'], false, 0)$q$), 'plafond_invalide');
  perform pg_temp.verifier('15 : plafond borné (201)', pg_temp.detail_de($q$select public.courriel_lire_etat(201)$q$), 'plafond_invalide');
  -- un numéro déjà vu est rendu même plafond atteint (aucun nouvel envoi)
  perform pg_temp.verifier('15 : déjà vu, plafond atteint', pg_temp.reserver('D3', array['b3@exemple.fr'], false, 1) ->> 'resultat', 'deja_vu');
end $$;

-- ------------------------------------------------------------------ CRITÈRE 16 : aucune commande ne supprime ni ne modifie une ligne « parti », sauf son passage d'état prévu
do $$
declare v_avant jsonb; v_issue jsonb; v_d3 jsonb; r jsonb; t text;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  select to_jsonb(e) into v_avant from public.courriels_envois e where e.id = pg_temp.envoi('D1');
  select to_jsonb(i) into v_issue from public.courriels_envois_issues i where i.envoi_id = pg_temp.envoi('D1');
  perform pg_temp.verifier('16 : D1 est parti', pg_temp.etat('D1'), 'parti');
  -- porte n'a ni le droit de modifier ni celui de supprimer, avec ou sans la marque du cadenas
  foreach t in array array['', 'courriels_envois', 'courriels_envois_issues'] loop
    perform set_config('app.courriel_par_fonction', t, true);
    perform pg_temp.verifier('16 : modifier la réservation [' || t || ']', pg_temp.detail_de('update public.courriels_envois set renvoi_accorde = true'), 'sqlstate:42501');
    perform pg_temp.verifier('16 : modifier l''issue [' || t || ']', pg_temp.detail_de($q$update public.courriels_envois_issues set issue = 'echec', code = 'autre', parti_le = null$q$), 'sqlstate:42501');
    perform pg_temp.verifier('16 : supprimer la réservation [' || t || ']', pg_temp.detail_de('delete from public.courriels_envois'), 'sqlstate:42501');
    perform pg_temp.verifier('16 : supprimer l''issue [' || t || ']', pg_temp.detail_de('delete from public.courriels_envois_issues'), 'sqlstate:42501');
    perform pg_temp.verifier('16 : vider [' || t || ']', pg_temp.detail_de('truncate public.courriels_envois_issues'), 'sqlstate:42501');
  end loop;
  perform set_config('app.courriel_par_fonction', '', true);
  -- une écriture directe, hors des fonctions, est refusée par le cadenas
  perform pg_temp.verifier('16 : ajout direct', pg_temp.detail_de(format($q$insert into public.courriels_envois_issues (envoi_id, issue, parti_le) values (%L, 'parti', now())$q$,
    pg_temp.envoi('D3'))), 'courriel_par_fonction');
  -- aucune fonction ne revient sur une issue : une deuxième issue est refusée, « parti » reste « parti »
  perform pg_temp.verifier('16 : parti puis échec', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'echec', 'autre')$q$, pg_temp.envoi('D1'))), 'issue_deja_notee');
  perform pg_temp.verifier('16 : parti deux fois', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti')$q$, pg_temp.envoi('D1'))), 'issue_deja_notee');
  perform pg_temp.verifier('16 : la réservation n''a pas changé', (select to_jsonb(e) = v_avant from public.courriels_envois e where e.id = pg_temp.envoi('D1'))::text, 'true');
  perform pg_temp.verifier('16 : l''issue n''a pas changé', (select to_jsonb(i) = v_issue from public.courriels_envois_issues i where i.envoi_id = pg_temp.envoi('D1'))::text, 'true');
  -- le passage d'état prévu (en cours -> parti) AJOUTE une issue : la ligne de la réservation reste mot pour mot la même
  select to_jsonb(e) into v_d3 from public.courriels_envois e where e.id = pg_temp.envoi('D3');
  r := public.courriel_noter_issue(pg_temp.envoi('D3'), 'parti', null, null, 1, false);
  perform pg_temp.verifier('16 : passage prévu', concat_ws('/', r ->> 'etat', r ->> 'geste_joue', r ->> 'nb_refusees', r ->> 'reference_metier' is null), 'parti/false/1/t');
  perform pg_temp.verifier('16 : la réservation de D3 n''a pas changé', (select to_jsonb(e) = v_d3 from public.courriels_envois e where e.id = pg_temp.envoi('D3'))::text, 'true');
  -- un envoi « incertain » peut encore recevoir sa vraie issue (une seule)
  perform pg_temp.verifier('16 : incertain puis parti', public.courriel_noter_issue(pg_temp.envoi('D4'), 'parti', null, now()) ->> 'etat', 'parti');
  -- aucun journal commun : les adresses n'y sont jamais recopiées
  perform pg_temp.verifier('16 : pas de journal', (select count(*)::text from public.journal_modifications where table_nom in ('courriels_envois', 'courriels_envois_issues')), '0');
end $$;
reset role;
-- Les droits et les verrous eux-mêmes ; puis le PROPRIÉTAIRE des tables : lui non plus ne modifie ni ne supprime (déclencheurs du socle).
do $$
declare t text; r text;
begin
  foreach t in array array['courriels_envois', 'courriels_envois_issues'] loop
    perform pg_temp.verifier('16 : droits de porte sur ' || t, concat_ws('/', has_table_privilege('porte', 'public.' || t, 'select'), has_table_privilege('porte', 'public.' || t, 'insert'),
      has_table_privilege('porte', 'public.' || t, 'update'), has_table_privilege('porte', 'public.' || t, 'delete'), has_table_privilege('porte', 'public.' || t, 'truncate'),
      has_any_column_privilege('porte', 'public.' || t, 'update')), 't/t/f/f/f/f');
    perform pg_temp.verifier('16 : verrous de ' || t, (select string_agg(g.tgname, ',' order by g.tgname) from pg_trigger g
      where g.tgrelid = ('public.' || t)::regclass and g.tgname in ('aa_socle_pas_de_suppression', 'aa_socle_pas_de_truncate', 'ab_courriel_garde', t || '_ajout_seul', 'zz_socle_journal')),
      'aa_socle_pas_de_suppression,aa_socle_pas_de_truncate,ab_courriel_garde,' || t || '_ajout_seul');
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'] loop
      perform pg_temp.verifier('droit ' || r || ' ' || t, has_table_privilege(r, 'public.' || t, 'select, insert, update, delete')::text, 'false');
    end loop;
  end loop;
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'] loop
    perform pg_temp.verifier('droit ' || r || ' vue', has_table_privilege(r, 'public.v_courriels_envois', 'select')::text, 'false');
    perform pg_temp.verifier('droit ' || r || ' fonctions', concat_ws('/',
      has_function_privilege(r, 'public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer)', 'execute'),
      has_function_privilege(r, 'public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint)', 'execute'),
      has_function_privilege(r, 'public.courriel_lire_etat(integer)', 'execute')), 'f/f/f');
  end loop;
  perform pg_temp.verifier('aucune fonction security definer', (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'courriel\_%' or p.proname like 'liste\_courriels\_%') and p.prosecdef), '0');

  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  alter table public.courriels_envois no force row level security;
  alter table public.courriels_envois_issues no force row level security;
  perform pg_temp.verifier('16 : le propriétaire, sans la marque', pg_temp.detail_de('update public.courriels_envois set renvoi_accorde = true'), 'courriel_par_fonction');
  -- même avec la marque du cadenas : la ligne ne se modifie pas
  perform set_config('app.courriel_par_fonction', 'courriels_envois', true);
  perform pg_temp.verifier('16 : le propriétaire ne modifie pas', pg_temp.detail_de('update public.courriels_envois set renvoi_accorde = true'), 'ajout_seul');
  perform set_config('app.courriel_par_fonction', 'courriels_envois_issues', true);
  perform pg_temp.verifier('16 : le propriétaire ne modifie pas l''issue', pg_temp.detail_de('update public.courriels_envois_issues set nb_refusees = 3'), 'ajout_seul');
  perform set_config('app.courriel_par_fonction', '', true);
  perform pg_temp.verifier('16 : le propriétaire ne supprime pas', pg_temp.detail_de('delete from public.courriels_envois_issues'), 'suppression_interdite');
  perform pg_temp.verifier('16 : le propriétaire ne vide pas', pg_temp.detail_de('truncate public.courriels_envois, public.courriels_envois_issues'), 'suppression_interdite');
  alter table public.courriels_envois force row level security;
  alter table public.courriels_envois_issues force row level security;
end $$;
set role porte;

-- ------------------------------------------------------------------ Une voie autre que l'écran est refusée (fonctions ET lignes)
do $$
declare v text;
begin
  foreach v in array array['assistant', 'assistant:claude', 'assistant:chatgpt', 'robot:routine', 'n8n', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v);
    perform pg_temp.verifier('voie [' || v || '] : réserver', pg_temp.detail_de($q$select pg_temp.reserver('V1', array['v1@exemple.fr'])$q$), 'acces_refuse');
    perform pg_temp.verifier('voie [' || v || '] : noter', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti')$q$, pg_temp.id('envoi-A-D3'))), 'acces_refuse');
    perform pg_temp.verifier('voie [' || v || '] : lire l''état', pg_temp.detail_de('select public.courriel_lire_etat()'), 'acces_refuse');
    perform pg_temp.verifier('voie [' || v || '] : aucune ligne lue', (select count(*)::text from public.courriels_envois) || (select count(*)::text from public.courriels_envois_issues)
      || (select count(*)::text from public.v_courriels_envois), '000');
  end loop;
  -- par l'écran, mais sans personne (un robot, personne) : refusé aussi
  perform pg_temp.devant('espace-a', 'n8n');
  perform pg_temp.verifier('voie : pas une personne', pg_temp.detail_de($q$select pg_temp.reserver('V1', array['v1@exemple.fr'])$q$), 'acces_refuse');
  perform pg_temp.devant('', 'alice@exemple.test');
  perform pg_temp.verifier('voie : sans espace', pg_temp.detail_de($q$select pg_temp.reserver('V1', array['v1@exemple.fr'])$q$), 'acces_refuse');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('voie : rien n''a été écrit', pg_temp.nb('courriels_envois'), '6');
end $$;

-- ------------------------------------------------------------------ Usage inconnu, adresse invalide, formes refusées
do $$
declare v_d uuid := gen_random_uuid(); v_longue text := repeat('a', 244) || '@exemple.fr';   -- 255 caractères
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('usage inconnu', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'relance_client', '{}', array['a@exemple.fr'], null, null, 0, 0, null)$q$, v_d)), 'usage_refuse');
  perform pg_temp.verifier('usage vide', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, null, '{}', array['a@exemple.fr'], null, null, 0, 0, null)$q$, v_d)), 'usage_refuse');
  -- la liste est fermée DANS LA BASE : même sous la marque du cadenas, la contrainte refuse
  perform set_config('app.courriel_par_fonction', 'courriels_envois', true);
  perform pg_temp.verifier('usage inconnu, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois (demande_id, usage, cible, destinataires, destinataires_cle)
    values (%L, 'relance_client', '{}', array['a@exemple.fr'], public.courriel_cle_adresses(array['a@exemple.fr']))$q$, v_d)), 'sqlstate:23514');
  perform pg_temp.verifier('adresse invalide, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois (demande_id, usage, cible, destinataires, destinataires_cle)
    values (%L, 'essai', '{}', array['pas une adresse'], public.courriel_cle_adresses(array['pas une adresse']))$q$, v_d)), 'sqlstate:23514');
  perform pg_temp.verifier('forme comparable fausse, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois (demande_id, usage, cible, destinataires, destinataires_cle)
    values (%L, 'essai', '{}', array['a@exemple.fr'], 'autre')$q$, v_d)), 'sqlstate:23514');
  perform set_config('app.courriel_par_fonction', '', true);
  perform pg_temp.verifier('l''usage d''essai est permis', public.courriel_reserver(pg_temp.demande('ESSAI'), 'essai', '{}', array['moi@exemple.fr'], null, null, 0, 0, null) ->> 'resultat', 'reserve');

  perform pg_temp.verifier('adresse mal formée', pg_temp.detail_de($q$select pg_temp.reserver('X1', array['pas une adresse'])$q$), 'adresse_refusee');
  perform pg_temp.verifier('adresse avec un nom', pg_temp.detail_de($q$select pg_temp.reserver('X1', array['Nom <a@exemple.fr>'])$q$), 'adresse_refusee');
  perform pg_temp.verifier('adresse avec retour à la ligne', pg_temp.detail_de(format('select pg_temp.reserver(''X1'', array[%L])', E'a@exemple.fr\nBcc: b@exemple.fr')), 'adresse_refusee');
  perform pg_temp.verifier('adresse avec espace', pg_temp.detail_de($q$select pg_temp.reserver('X1', array['a@exemple.fr '])$q$), 'adresse_refusee');
  perform pg_temp.verifier('adresse de 255 caractères', pg_temp.detail_de(format('select pg_temp.reserver(''X1'', array[%L])', v_longue)), 'adresse_refusee');
  perform pg_temp.verifier('adresse vide dans la liste', pg_temp.detail_de($q$select pg_temp.reserver('X1', array['a@exemple.fr', null])$q$), 'adresse_refusee');
  perform pg_temp.verifier('aucun destinataire', pg_temp.detail_de($q$select pg_temp.reserver('X1', '{}'::text[])$q$), 'adresse_refusee');
  perform pg_temp.verifier('onze destinataires', pg_temp.detail_de($q$select pg_temp.reserver('X1', (select array_agg('d' || n || '@exemple.fr') from generate_series(1, 11) n))$q$), 'adresse_refusee');
  perform pg_temp.verifier('copie mal formée', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'], array['b@@exemple.fr'], null, 0, 0, null)$q$, v_d)), 'adresse_refusee');
  perform pg_temp.verifier('douze copies', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'],
    (select array_agg('c' || n || '@exemple.fr') from generate_series(1, 12) n), null, 0, 0, null)$q$, v_d)), 'adresse_refusee');
  -- dix destinataires et onze copies (dix, plus la boîte en copie) : permis ; une adresse de 254 caractères aussi
  perform pg_temp.verifier('dix et onze', public.courriel_reserver(pg_temp.demande('X2'), 'essai', '{"essai": 1}', (select array_agg('d' || n || '@exemple.fr') from generate_series(1, 10) n),
    (select array_agg('c' || n || '@exemple.fr') from generate_series(1, 11) n), null, 0, 0, null) ->> 'resultat', 'reserve');
  perform pg_temp.verifier('254 caractères', public.courriel_reserver(pg_temp.demande('X3'), 'essai', '{"essai": 2}', array[substr(v_longue, 2)], null, null, 0, 0, null) ->> 'resultat', 'reserve');

  perform pg_temp.verifier('sans numéro', pg_temp.detail_de($q$select public.courriel_reserver(null, 'essai', '{}', array['a@exemple.fr'], null, null, 0, 0, null)$q$), 'demande_invalide');
  perform pg_temp.verifier('sujet qui n''est pas un objet', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '[1]', array['a@exemple.fr'], null, null, 0, 0, null)$q$, v_d)), 'cible_invalide');
  perform pg_temp.verifier('sujet trop long', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', jsonb_build_object('x', repeat('a', 4000)), array['a@exemple.fr'], null, null, 0, 0, null)$q$, v_d)), 'cible_invalide');
  perform pg_temp.verifier('onze factures', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'], null,
    (select array_agg(gen_random_uuid()) from generate_series(1, 11)), 10, 0, null)$q$, v_d)), 'pieces_invalides');
  perform pg_temp.verifier('plus de factures que de pièces', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'], null, array[gen_random_uuid()], 0, 0, null)$q$, v_d)), 'pieces_invalides');
  perform pg_temp.verifier('onze pièces ajoutées', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'], null, null, 0, 11, null)$q$, v_d)), 'pieces_invalides');
  perform pg_temp.verifier('poids négatif', pg_temp.detail_de(format($q$select public.courriel_reserver(%L, 'essai', '{}', array['a@exemple.fr'], null, null, 0, 0, -1)$q$, v_d)), 'pieces_invalides');
  -- les nombres et les factures sont gardés tels quels ; ni objet, ni texte, ni nom de fichier : aucune colonne ne peut les porter
  perform public.courriel_reserver(pg_temp.demande('X4'), 'essai', '{"essai": 3}', array['Pieces@Exemple.fr'], array['copie@exemple.fr'], array[gen_random_uuid(), gen_random_uuid()], 2, 3, 123456);
  perform pg_temp.verifier('pièces gardées', (select concat_ws('/', cardinality(v.factures), v.nb_pieces_proposees, v.nb_pieces_ajoutees, v.poids_total, v.reserve_par, array_to_string(v.copies, ','))
    from public.v_courriels_envois v where v.demande_id = pg_temp.id('X4')), '2/2/3/123456/alice@exemple.test/copie@exemple.fr');
  perform pg_temp.verifier('colonnes de la réservation', (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
    where a.attrelid = 'public.courriels_envois'::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname not in ('espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou')),
    'id,demande_id,usage,cible,destinataires,copies,destinataires_cle,factures,nb_pieces_proposees,nb_pieces_ajoutees,poids_total,renvoi_accorde');
  perform pg_temp.verifier('colonnes de l''issue', (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
    where a.attrelid = 'public.courriels_envois_issues'::regclass and a.attnum > 0 and not a.attisdropped
      and a.attname not in ('espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou')),
    'id,envoi_id,issue,code,parti_le,nb_refusees,geste_joue,reference_metier,poids_total');
  perform pg_temp.verifier('qui, quand, par où', (select concat_ws('/', e.cree_par, e.cree_le = now(), e.par_ou) from public.courriels_envois e where e.demande_id = pg_temp.id('X4')),
    'alice@exemple.test/t/ecran');
end $$;

-- ------------------------------------------------------------------ Les issues : une seule par envoi, formes fermées, « parti, geste métier non joué » écrit seul
do $$
declare r jsonb; v_e uuid; v_ref uuid := gen_random_uuid();
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  v_e := pg_temp.envoi('X2');
  perform pg_temp.verifier('issue : envoi inconnu', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti')$q$, gen_random_uuid())), 'envoi_introuvable');
  perform pg_temp.verifier('issue : mot inconnu', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'incertain')$q$, v_e)), 'issue_invalide');
  perform pg_temp.verifier('issue : échec sans code', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'echec')$q$, v_e)), 'code_invalide');
  perform pg_temp.verifier('issue : code en texte libre', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'echec', 'Connexion refusée par le serveur')$q$, v_e)), 'code_invalide');
  perform pg_temp.verifier('issue : parti avec un code', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', 'autre')$q$, v_e)), 'code_invalide');
  perform pg_temp.verifier('issue : échec « parti »', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'echec', 'autre', now())$q$, v_e)), 'issue_invalide');
  perform pg_temp.verifier('issue : échec avec geste', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'echec', 'autre', null, 0, true)$q$, v_e)), 'issue_invalide');
  perform pg_temp.verifier('issue : référence sans geste', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', null, now(), 0, false, %L)$q$, v_e, v_ref)), 'reference_invalide');
  perform pg_temp.verifier('issue : trop d''adresses refusées', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', null, now(), 22)$q$, v_e)), 'nombre_invalide');
  perform pg_temp.verifier('issue : départ dans une heure', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', null, now() + interval '1 hour')$q$, v_e)), 'date_invalide');
  perform pg_temp.verifier('issue : départ avant la réservation', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', null, now() - interval '1 hour')$q$, v_e)), 'date_invalide');
  perform pg_temp.verifier('issue : rien n''a été écrit', (select count(*)::text from public.courriels_envois_issues i where i.envoi_id = v_e), '0');

  -- « parti, geste métier non joué », écrit SEUL (la transaction du geste a été annulée) : une issue, sans référence, avec le poids recompté
  r := public.courriel_noter_issue(v_e, 'parti', null, now(), 2, false, null, 2048);
  perform pg_temp.verifier('issue : parti sans geste', concat_ws('/', r ->> 'etat', r ->> 'geste_joue', r ->> 'nb_refusees', r ->> 'reference_metier' is null), 'parti/false/2/t');
  perform pg_temp.verifier('issue : poids recompté', (select v.poids_total::text from public.v_courriels_envois v where v.envoi_id = v_e), '2048');
  -- deux issues pour un même envoi : refusé, par la fonction ET par la base (aucun cas ne permet une deuxième issue)
  perform pg_temp.verifier('issue : deuxième (geste joué après coup)', pg_temp.detail_de(format($q$select public.courriel_noter_issue(%L, 'parti', null, now(), 0, true, %L)$q$, v_e, v_ref)), 'issue_deja_notee');
  perform set_config('app.courriel_par_fonction', 'courriels_envois_issues', true);
  perform pg_temp.verifier('issue : deuxième, en direct', pg_temp.detail_de(format($q$insert into public.courriels_envois_issues (envoi_id, issue, code) values (%L, 'echec', 'autre')$q$, v_e)), 'sqlstate:23505');
  perform pg_temp.verifier('issue : mot inconnu, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois_issues (envoi_id, issue) values (%L, 'incertain')$q$, pg_temp.envoi('X3'))), 'sqlstate:23514');
  perform pg_temp.verifier('issue : échec sans code, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois_issues (envoi_id, issue) values (%L, 'echec')$q$, pg_temp.envoi('X3'))), 'sqlstate:23514');
  perform pg_temp.verifier('issue : envoi d''ailleurs, contrainte', pg_temp.detail_de(format($q$insert into public.courriels_envois_issues (envoi_id, issue, code) values (%L, 'echec', 'autre')$q$, gen_random_uuid())), 'sqlstate:23503');
  perform set_config('app.courriel_par_fonction', '', true);
  -- un échec garde son code ; le poids connu à la réservation reste lisible
  r := public.courriel_noter_issue(pg_temp.envoi('X4'), 'echec', 'boite_injoignable');
  perform pg_temp.verifier('issue : échec', concat_ws('/', r ->> 'etat', r ->> 'code', r ->> 'parti_le' is null), 'echec/boite_injoignable/t');
  perform pg_temp.verifier('issue : poids de la réservation', (select v.poids_total::text from public.v_courriels_envois v where v.demande_id = pg_temp.id('X4')), '123456');
end $$;

-- ------------------------------------------------------------------ La règle des 10 minutes
do $$
declare r jsonb; v_avant text;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  r := pg_temp.reserver('M1', array['Achats@Exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n7"]}');
  perform pg_temp.verifier('10 min : premier', r ->> 'resultat', 'reserve');
  v_avant := pg_temp.nb('courriels_envois');
  -- en cours, mêmes destinataires (autre ordre, autre casse), même usage, même sujet : « à confirmer », rien n'est réservé
  r := pg_temp.reserver('M2', array['bureau@exemple.fr', 'achats@exemple.fr'], false, 50, '{"negociations": ["n7"]}');
  perform pg_temp.verifier('10 min : en cours', concat_ws('/', r ->> 'resultat', r ->> 'minutes', r ? 'envoi_id'), 'a_confirmer/0/f');
  perform pg_temp.verifier('10 min : rien de réservé', pg_temp.nb('courriels_envois') || '/' || (pg_temp.envoi('M2') is null), v_avant || '/true');
  -- parti il y a 3 minutes : « à confirmer », avec le nombre de minutes
  perform public.courriel_noter_issue(pg_temp.envoi('M1'), 'parti', null, now());
  perform pg_temp.vieillir('M1', 3);
  r := pg_temp.reserver('M2', array['achats@exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n7"]}');
  perform pg_temp.verifier('10 min : parti il y a 3 minutes', concat_ws('/', r ->> 'resultat', r ->> 'minutes'), 'a_confirmer/3');
  -- un autre sujet, d'autres destinataires ou un autre usage : pas de question
  perform pg_temp.verifier('10 min : autre sujet', pg_temp.reserver('M3', array['achats@exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n8"]}') ->> 'resultat', 'reserve');
  perform pg_temp.verifier('10 min : autres destinataires', pg_temp.reserver('M4', array['achats@exemple.fr'], false, 50, '{"negociations": ["n7"]}') ->> 'resultat', 'reserve');
  perform pg_temp.verifier('10 min : autre usage', public.courriel_reserver(pg_temp.demande('M5'), 'essai', '{"negociations": ["n7"]}', array['achats@exemple.fr', 'bureau@exemple.fr'],
    null, null, 0, 0, null) ->> 'resultat', 'reserve');
  -- avec l'accord « Renvoyer quand même » : réservé, et l'accord est gardé
  r := pg_temp.reserver('M2', array['achats@exemple.fr', 'bureau@exemple.fr'], true, 50, '{"negociations": ["n7"]}');
  perform pg_temp.verifier('10 min : renvoi accordé', concat_ws('/', r ->> 'resultat', (select e.renvoi_accorde from public.courriels_envois e where e.id = (r ->> 'envoi_id')::uuid)), 'reserve/t');
  -- au-delà de 10 minutes : plus de question (M1 et M2 vieillis de 11 minutes ; M2, sans issue, devient « incertain »)
  perform pg_temp.vieillir('M1', 8);
  perform pg_temp.vieillir('M2', 11);
  perform pg_temp.verifier('10 min : états vieillis', pg_temp.etat('M1') || '/' || pg_temp.etat('M2'), 'parti/incertain');
  perform pg_temp.verifier('10 min : après 11 minutes', pg_temp.reserver('M6', array['achats@exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n7"]}') ->> 'resultat', 'reserve');
  -- un échec ne demande pas de confirmation : rien n'est parti
  perform public.courriel_noter_issue(pg_temp.envoi('M6'), 'echec', 'envoi_refuse');
  perform pg_temp.verifier('10 min : après un échec', pg_temp.reserver('M7', array['achats@exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n7"]}') ->> 'resultat', 'reserve');
  -- l'autre espace n'est pas concerné par les envois de celui-ci
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.verifier('10 min : autre espace', pg_temp.reserver('M8', array['achats@exemple.fr', 'bureau@exemple.fr'], false, 50, '{"negociations": ["n7"]}') ->> 'resultat', 'reserve');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;
reset role;

-- ------------------------------------------------------------------ Après un rejeu de 007 (droits redonnés) : n8n ne lit aucune ligne ; porte par une autre voie non plus
\ir ../migrations/007_droits_et_registre.sql
set role robot_reflets;
do $$
begin
  perform pg_temp.devant('espace-a', 'n8n', 'n8n');
  if has_table_privilege('public.courriels_envois', 'select') then
    perform pg_temp.verifier('007 : n8n ne lit rien', (select count(*)::text from public.courriels_envois) || (select count(*)::text from public.courriels_envois_issues), '00');
  end if;
  if has_table_privilege('public.v_courriels_envois', 'select') then
    perform pg_temp.verifier('007 : n8n ne lit rien par la vue', (select count(*)::text from public.v_courriels_envois), '0');
  end if;
  if has_table_privilege('public.courriels_envois', 'insert') then
    perform set_config('app.courriel_par_fonction', 'courriels_envois', true);   -- même s'il levait la marque du cadenas
    perform pg_temp.verifier('007 : n8n n''écrit rien', case when pg_temp.detail_de($q$insert into public.courriels_envois (demande_id, usage, cible, destinataires, destinataires_cle)
      values (gen_random_uuid(), 'essai', '{}', array['a@exemple.fr'], 'x')$q$) = 'ok' then 'écrit' else 'refus' end, 'refus');
    perform set_config('app.courriel_par_fonction', '', true);
  end if;
end $$;
reset role;
set role porte;
do $$
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.verifier('007 : l''assistant ne lit rien', (select count(*)::text from public.courriels_envois), '0');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('007 : l''écran lit toujours', (select (count(*) > 0)::text from public.courriels_envois), 'true');
end $$;
reset role;

-- ------------------------------------------------------------------ Rejeu de la migration : mêmes lignes, mêmes droits, tout marche encore
-- La photo est prise par porte, à l'écran (le compte de la séance ne lit pas ces lignes quand il n'est pas superutilisateur).
set role porte;
do $$ begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  insert into photos values ('avant-rejeu', pg_temp.photo());
  perform pg_temp.verifier('rejeu : la photo voit des lignes', (select (count(*) > 10)::text from public.courriels_envois), 'true');
end $$;
reset role;
\ir ../migrations/231_courriels_envois.sql
do $$
declare r text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers', 'robot_comptage'] loop
    perform pg_temp.verifier('rejeu : ' || r || ' sans droit', has_table_privilege(r, 'public.courriels_envois', 'select, insert, update, delete')::text
      || has_table_privilege(r, 'public.courriels_envois_issues', 'select, insert, update, delete')::text || has_table_privilege(r, 'public.v_courriels_envois', 'select')::text, 'falsefalsefalse');
  end loop;
  perform pg_temp.verifier('rejeu : porte lit et ajoute, rien de plus', concat_ws('/', has_table_privilege('porte', 'public.courriels_envois', 'select'),
    has_table_privilege('porte', 'public.courriels_envois', 'insert'), has_table_privilege('porte', 'public.courriels_envois', 'update, delete, truncate'),
    has_any_column_privilege('porte', 'public.courriels_envois_issues', 'update')), 't/t/f/f');
  perform pg_temp.verifier('rejeu : pas de journal', (select count(*)::text from pg_trigger g where g.tgrelid in ('public.courriels_envois'::regclass, 'public.courriels_envois_issues'::regclass)
    and g.tgname = 'zz_socle_journal'), '0');
  perform pg_temp.verifier('rejeu : une seule règle en plus de l''espace', (select string_agg(p.polname, ',' order by p.polname) from pg_policy p where p.polrelid = 'public.courriels_envois'::regclass),
    'courriels_ecran_seulement,espace_courant');
end $$;
set role porte;
do $$
declare r jsonb;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('rejeu : mêmes lignes, mot pour mot', pg_temp.photo(), (select valeur from photos where nom = 'avant-rejeu'));
  perform pg_temp.verifier('rejeu : numéro déjà vu', pg_temp.reserver('D1', array['fournisseur@exemple.fr']) ->> 'resultat', 'deja_vu');
  r := pg_temp.reserver('R1', array['apres-rejeu@exemple.fr']);
  perform pg_temp.verifier('rejeu : réserver', r ->> 'resultat', 'reserve');
  perform pg_temp.verifier('rejeu : noter', public.courriel_noter_issue((r ->> 'envoi_id')::uuid, 'parti') ->> 'etat', 'parti');
  insert into photos values ('avant-retour', pg_temp.photo());
end $$;
reset role;

-- ------------------------------------------------------------------ Retour arrière : porte ne voit plus rien ; aucune ligne effacée ; la migration remet tout
\ir ../scripts/231-revenir.sql
do $$
begin
  perform pg_temp.verifier('retour arrière : tables et vue', concat_ws('/', has_table_privilege('porte', 'public.courriels_envois', 'select'), has_table_privilege('porte', 'public.courriels_envois', 'insert'),
    has_table_privilege('porte', 'public.courriels_envois_issues', 'select'), has_table_privilege('porte', 'public.v_courriels_envois', 'select')), 'f/f/f/f');
  perform pg_temp.verifier('retour arrière : fonctions', concat_ws('/',
    has_function_privilege('porte', 'public.courriel_reserver(uuid, text, jsonb, text[], text[], uuid[], integer, integer, bigint, boolean, integer)', 'execute'),
    has_function_privilege('porte', 'public.courriel_noter_issue(uuid, text, text, timestamptz, integer, boolean, uuid, bigint)', 'execute'),
    has_function_privilege('porte', 'public.courriel_lire_etat(integer)', 'execute')), 'f/f/f');
end $$;
\ir ../scripts/231-revenir.sql
\ir ../migrations/231_courriels_envois.sql
set role porte;
do $$
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.verifier('retour arrière puis migration : aucune ligne effacée ni changée', pg_temp.photo(), (select valeur from photos where nom = 'avant-retour'));
  perform pg_temp.verifier('retour arrière puis migration : état lu', (public.courriel_lire_etat() ->> 'plafond'), '50');
end $$;
reset role;
