-- 214 : LE MODULE « VISITES », CÔTÉ BASE : demandes, visites, éléments, cadenas, droits, deux espaces. Données INVENTÉES seulement.
\ir aides.inc
create temp table p214 (nom text primary key, id uuid);
grant select, insert, update on p214 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p214 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p214 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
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
-- envoi d'un texte : visite v, client c (genre g), demande d, élément e
create or replace function pg_temp.texte(p_v text, p_g text, p_c text, p_d text, p_e text, p_t text) returns text language sql as $$
  select concat_ws('/', r ->> 'deja', r ->> 'numero') from public.visite_envoyer(pg_temp.id(p_v), p_g, pg_temp.id(p_c), pg_temp.id(p_d), '12 rue Essai', pg_temp.id(p_e), 'texte', p_t,
    null, null, null, null, null, 'alice@exemple.test') r
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
insert into p214 select n, gen_random_uuid() from unnest(array['V1', 'V2', 'V3', 'D1', 'D2', 'D9', 'E1', 'E2', 'E3', 'E4', 'E5']) n;

set role porte;
do $$
declare v_part uuid; v_four uuid; v_r jsonb; v_chemin text;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_part from public.crmsql_etiquettes e where e.code = 'client_particulier';
  select e.id into v_four from public.crmsql_etiquettes e where e.code = 'fournisseur';
  perform pg_temp.garder('C1', public.crmsql_creer_personne('Client Essai', null, null, null, null, null, null, null, array[v_part], false, 'alice@exemple.test'));
  perform pg_temp.garder('F1', public.crmsql_creer_organisation('Fournisseur Essai', null, null, null, null, null, null, null, null, array[v_four], false, 'alice@exemple.test'));

  -- un fournisseur n'est pas un client ; rien n'est créé
  perform pg_temp.verifier('client', pg_temp.detail_de($q$select pg_temp.texte('V1', 'organisation', 'F1', 'D1', 'E1', 'Bonjour')$q$), 'client_introuvable');
  perform pg_temp.verifier('texte vide', pg_temp.detail_de($q$select pg_temp.texte('V1', 'personne', 'C1', 'D1', 'E1', '   ')$q$), 'texte_obligatoire');
  perform pg_temp.verifier('rien', (select count(*)::text from public.visites) || (select count(*)::text from public.crmsql_affaires), '00');

  -- premier envoi : la demande et la visite naissent ; le renvoi n'écrit rien ; la 2e visite de la demande est la n° 2
  perform pg_temp.verifier('premier', pg_temp.texte('V1', 'personne', 'C1', 'D1', 'E1', 'Toiture à refaire'), 'false/1');
  perform pg_temp.verifier('renvoi', pg_temp.texte('V1', 'personne', 'C1', 'D1', 'E1', 'Toiture à refaire'), 'true/1');
  perform pg_temp.verifier('deuxième', pg_temp.texte('V2', 'personne', 'C1', 'D1', 'E2', 'Deuxième passage'), 'false/2');
  perform pg_temp.verifier('élément d''une autre visite', pg_temp.detail_de($q$select pg_temp.texte('V2', 'personne', 'C1', 'D1', 'E1', 'x')$q$), 'envoi_invalide');

  -- photo : le chemin doit être celui de la visite et de l'élément
  perform pg_temp.verifier('chemin', pg_temp.detail_de(format('select public.visite_envoyer(%L, null, null, null, null, %L, ''photo'', null, null, null, %L, ''image/jpeg'', 100, ''a@exemple.test'')',
    pg_temp.id('V1'), pg_temp.id('E3'), 'factures/autre.jpg')), 'envoi_invalide');
  v_chemin := 'visites/espace-a/' || pg_temp.id('V1') || '/' || pg_temp.id('E3') || '.jpg';
  perform public.visite_envoyer(pg_temp.id('V1'), null, null, null, null, pg_temp.id('E3'), 'photo', null, null, null, v_chemin, 'image/jpeg', 100, 'alice@exemple.test');
  perform public.visite_envoyer(pg_temp.id('V1'), null, null, null, null, pg_temp.id('E4'), 'localisation', null, 43.8, 5.8, null, null, null, 'alice@exemple.test');
  perform pg_temp.verifier('contenu', (select concat_ws('/', nb_textes, nb_photos, nb_localisations, etat, client_nom, adresse) from public.v_visites where visite_id = pg_temp.id('V1')),
    '1/1/1/a_relire/Client Essai/12 rue Essai');

  perform public.visite_corriger_texte(pg_temp.id('E1'), 'Toiture et gouttières', 'alice@exemple.test');
  perform public.visite_retirer_element(pg_temp.id('E3'), 'alice@exemple.test');
  perform public.visite_retirer_element(pg_temp.id('E3'), 'alice@exemple.test');
  perform public.visite_marquer_relue(pg_temp.id('V1'), true, 'alice@exemple.test');
  perform pg_temp.verifier('relue', (select concat_ws('/', nb_photos, etat) from public.v_visites where visite_id = pg_temp.id('V1')), '0/relue');
  perform pg_temp.verifier('jamais effacé', (select count(*)::text from public.visites_elements where visite_id = pg_temp.id('V1')), '3');

  -- changer de demande : les numéros sont recomptés
  perform public.visite_changer_demande(pg_temp.id('V1'), 'personne', pg_temp.id('C1'), pg_temp.id('D2'), null, 'alice@exemple.test');
  perform pg_temp.verifier('renuméroté', (select string_agg(numero::text, ',' order by cree_le, visite_id) from public.v_visites) , '1,1');
  perform public.visite_modifier_demande(pg_temp.id('D1'), null, 'sans_suite', 'alice@exemple.test');
  perform pg_temp.verifier('close', pg_temp.detail_de($q$select pg_temp.texte('V3', 'personne', 'C1', 'D1', 'E5', 'x')$q$), 'demande_close');
  perform pg_temp.verifier('adresse gardée', (select adresse from public.v_visites_demandes where demande_id = pg_temp.id('D1')), '12 rue Essai');

  -- cadenas : même porte n'écrit pas hors des fonctions ; rien ne se supprime
  perform pg_temp.verifier('cadenas', pg_temp.detail_de('update public.visites set numero = 9'), 'visite_par_ecran');
  perform pg_temp.verifier('suppression', case when pg_temp.detail_de('delete from public.visites') <> 'ok' then 'refus' else 'ok' end, 'refus');

  -- aucun journal commun : ni textes, ni adresses, ni positions
  perform pg_temp.verifier('journal', (select count(*)::text from public.journal_modifications where table_nom in ('crmsql_affaires', 'visites', 'visites_elements')), '0');

  -- l'autre espace ne voit ni ne touche rien
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.verifier('isolement', (select count(*)::text from public.v_visites) || (select count(*)::text from public.visites_elements), '00');
  perform pg_temp.verifier('isolement écriture', pg_temp.detail_de($q$select public.visite_retirer_element(pg_temp.id('E1'), 'bob@exemple.test')$q$), 'element_introuvable');
  perform pg_temp.verifier('client d''un autre espace', pg_temp.detail_de($q$select pg_temp.texte('V3', 'personne', 'C1', 'D9', 'E5', 'x')$q$), 'client_introuvable');
end $$;
reset role;

-- aucun autre rôle ne lit ni n'écrit
do $$
declare r text; t text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
    foreach t in array array['crmsql_affaires', 'visites', 'visites_elements', 'v_visites', 'v_visites_demandes'] loop
      perform pg_temp.verifier('droit ' || r || ' ' || t, has_table_privilege(r, 'public.' || t, 'select, insert, update, delete')::text, 'false');
    end loop;
  end loop;
end $$;
-- Après un rejeu de 007 (droits de lecture redonnés) : n8n lit 0 ligne ; porte par une autre voie aussi ; porte à l'écran lit toujours. L'assistant lit depuis 218 (décision 48).
\ir ../migrations/007_droits_et_registre.sql
set role robot_reflets;
do $$
begin
  perform pg_temp.entrer('espace-a', 'n8n');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.verifier('007 : droit redonné', has_table_privilege('public.visites_elements', 'select')::text, 'true');
  perform pg_temp.verifier('007 : n8n lit', (select count(*)::text from public.crmsql_affaires) || (select count(*)::text from public.visites) || (select count(*)::text from public.visites_elements)
    || (select count(*)::text from public.v_visites), '0000');
end $$;
reset role;
set role porte;
do $$
begin
  perform pg_temp.entrer('espace-a', 'robot:routine');
  perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.verifier('007 : autre voie', (select count(*)::text from public.visites_elements), '0');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('007 : assistant (ouvert par 218)', (select count(*) > 0 from public.visites_elements)::text, 'true');
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.verifier('007 : écran', (select count(*) > 0 from public.visites_elements)::text, 'true');
end $$;
reset role;
\ir ../migrations/214_visites.sql
do $$ begin perform pg_temp.verifier('rejeu : n8n sans droit', has_table_privilege('robot_reflets', 'public.visites_elements', 'select')::text, 'false'); end $$;
\ir ../scripts/214-revenir.sql
do $$ begin perform pg_temp.verifier('retour arrière', has_table_privilege('porte', 'public.visites', 'select')::text, 'false'); end $$;
