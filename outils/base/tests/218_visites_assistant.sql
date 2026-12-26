-- 218 : LES VISITES PAR L'ASSISTANT : voies ouvertes et fermées, texte d'origine, rejeu de 214 puis 218, retour arrière, deux espaces. Données INVENTÉES seulement.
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
insert into p214 select n, gen_random_uuid() from unnest(array['V1', 'D1', 'E1', 'E2', 'E3']) n;
create or replace function pg_temp.original(p text) returns text language sql as $$
  select concat_ws('|', texte, coalesce(texte_origine, '-')) from public.visites_elements where id = pg_temp.id(p)
$$;
grant execute on function pg_temp.original(text) to public;

set role porte;
do $$
declare v_part uuid;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_part from public.crmsql_etiquettes e where e.code = 'client_particulier';
  perform pg_temp.garder('C1', public.crmsql_creer_personne('Client Essai', null, null, null, null, null, null, null, array[v_part], false, 'alice@exemple.test'));

  -- chaque voie d'assistant écrit et lit
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('claude écrit', pg_temp.texte('V1', 'personne', 'C1', 'D1', 'E1', 'les mots dictés'), 'false/1');
  perform set_config('app.par_ou', 'assistant:chatgpt', false);
  perform pg_temp.verifier('chatgpt écrit', pg_temp.texte('V1', 'personne', 'C1', 'D1', 'E2', 'second texte'), 'false/1');
  perform set_config('app.par_ou', 'assistant', false);
  perform pg_temp.verifier('assistant lit', (select count(*)::text from public.visites_elements), '2');
  perform pg_temp.verifier('jamais corrigé', pg_temp.original('E1'), 'les mots dictés|-');

  -- deux corrections : l'original reste le premier texte
  perform public.visite_corriger_texte(pg_temp.id('E1'), 'Texte propre.', 'alice@exemple.test');
  perform public.visite_corriger_texte(pg_temp.id('E1'), 'Texte encore plus propre.', 'alice@exemple.test');
  perform pg_temp.verifier('deux corrections', pg_temp.original('E1'), 'Texte encore plus propre.|les mots dictés');

  -- la valeur envoyée pour texte_origine est toujours ignorée (porte, cadenas ouvert comme par les fonctions)
  perform set_config('app.visites_porte', '1', false);
  update public.visites_elements set texte_origine = 'faux' where id = pg_temp.id('E1');
  update public.visites_elements set texte = 'Troisième.', texte_origine = 'faux' where id = pg_temp.id('E1');
  perform pg_temp.verifier('écriture directe', pg_temp.original('E1'), 'Troisième.|les mots dictés');
  update public.visites_elements set texte_origine = 'faux' where id = pg_temp.id('E2');
  perform pg_temp.verifier('directe, texte inchangé', pg_temp.original('E2'), 'second texte|-');
  update public.visites_elements set texte = 'second corrigé', texte_origine = 'faux' where id = pg_temp.id('E2');
  perform pg_temp.verifier('directe, texte changé', pg_temp.original('E2'), 'second corrigé|second texte');
  insert into public.visites_elements (id, visite_id, genre, texte, texte_origine) values (pg_temp.id('E3'), pg_temp.id('V1'), 'texte', 'neuf', 'faux');
  perform pg_temp.verifier('ajout', pg_temp.original('E3'), 'neuf|-');
  perform set_config('app.visites_porte', '', false);

  -- n8n, les robots et une voie inconnue restent fermés
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.verifier('n8n', (select count(*)::text from public.visites_elements), '0');
  perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.verifier('robot', (select count(*)::text from public.visites_elements), '0');

  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('isolement', (select count(*)::text from public.visites_elements), '0');
  perform pg_temp.verifier('isolement écriture', pg_temp.detail_de($q$select public.visite_corriger_texte(pg_temp.id('E1'), 'x', 'bob@exemple.test')$q$), 'element_introuvable');
end $$;
reset role;

-- rejeu de 214 : l'assistant est refermé, l'original reste gardé ; rejeu de 218 : rouvert
\ir ../migrations/214_visites.sql
set role porte;
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('214 rejouée : fermé', (select count(*)::text from public.visites_elements), '0');
  perform set_config('app.par_ou', 'ecran', false);
  perform public.visite_corriger_texte(pg_temp.id('E3'), 'neuf corrigé', 'alice@exemple.test');
  perform pg_temp.verifier('214 rejouée : déclencheur gardé', pg_temp.original('E3'), 'neuf corrigé|neuf');
end $$;
reset role;
\ir ../migrations/218_visites_assistant.sql
set role porte;
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('218 rejouée : ouvert, original intact', pg_temp.original('E1'), 'Troisième.|les mots dictés');
end $$;
reset role;
do $$ begin
  perform pg_temp.verifier('mode d''emploi', (select count(*)::text from public.mode_emploi_champs where objet = 'visites_elements' and champ = 'texte_origine' and modifiable = 'non' and espace_id = 'espace-a'), '1');
end $$;
\ir ../scripts/218-revenir.sql
set role porte;
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.verifier('retour arrière', (select count(*)::text from public.visites_elements), '0');
end $$;
reset role;
