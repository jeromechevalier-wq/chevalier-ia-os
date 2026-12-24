-- 51 : espace_id sur TOUTES les tables (migration 050, décision de Jérôme du 02/12/2026). Données INVENTÉES.
-- E1 : aucune table de public sans espace_id obligatoire, sans sécurité par ligne forcée ni règle « espace_courant » ; aucun déclencheur
--      « sans espace » ; toute unicité commence par espace_id. Lu dans le catalogue de PostgreSQL : une table ajoutée demain sans espace
--      fait échouer ce test (et 050, par son contrôle final).
-- E2 : poser_socle(…, false) est refusé ; l'espace modèle est réservé ; sans espace posé, rien ne s'écrit et rien ne se lit.
-- E3 : le modèle n'est pas vide ; avant toute donnée, aucun espace connu ; après deux espaces : espaces_connus() les trouve, preparer_espaces()
--      leur donne une copie EXACTE du modèle ; chacun ne lit que la sienne ; un espace non préparé ne lit rien.
-- E4 : rejouer la préparation ne réécrit rien ; un changement du modèle (texte, ligne nouvelle, archivage, désarchivage) arrive dans l'espace
--      préparé, et seulement lui ; l'unicité est par espace.
-- E5 : droits : la porte, le robot et le Pilotage lisent seulement ; ils ne lancent ni preparer_espace, ni structure_debut.
-- E6 : les scripts : photo avant, retour arrière REFUSÉ si un espace diffère du modèle, retour arrière (tables sans espace, mêmes lignes du
--      modèle, mêmes identifiants), puis l'installation (050 puis le rejeu de TOUTES les migrations), comparaison après dans chaque espace.
\ir aides.inc

-- md5 du contenu d'une table de structure pour un espace (sans identifiant, espace, ni « qui, quand, par où » ; l'archivage par oui / non).
create or replace function pg_temp.contenu(p_table text, p_espace text) returns text language plpgsql as $$
declare v text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('app.espace_id', p_espace, true);
  execute format(
    'select count(*) || '':'' || md5(coalesce(string_agg(c::text, ''|'' order by c::text), ''''))
       from (select (to_jsonb(x) - array[''id'', ''espace_id'', ''cree_le'', ''cree_par'', ''modifie_le'', ''modifie_par'', ''archive_le'', ''archive_par'', ''par_ou''])
                    || jsonb_build_object(''archive'', x.archive_le is not null) as c
               from public.%I x where x.espace_id = $1) s', p_table) into v using p_espace;
  perform set_config('app.espace_id', v_avant, true);
  return v;
end $$;
-- md5 des identifiants et de « modifié le » (pour prouver qu'aucune ligne n'est réécrite).
create or replace function pg_temp.traces(p_table text, p_espace text) returns text language plpgsql as $$
declare v text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('app.espace_id', p_espace, true);
  execute format('select count(*) || '':'' || md5(coalesce(string_agg(x.id::text || x.modifie_le::text, ''|'' order by x.id), '''')) from public.%I x where x.espace_id = $1', p_table)
    into v using p_espace;
  perform set_config('app.espace_id', v_avant, true);
  return v;
end $$;
create or replace function pg_temp.ids(p_table text, p_espace text) returns text language plpgsql as $$
declare v text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('app.espace_id', p_espace, true);
  execute format('select count(*) || '':'' || md5(coalesce(string_agg(x.id::text, ''|'' order by x.id), '''')) from public.%I x where x.espace_id = $1', p_table) into v using p_espace;
  perform set_config('app.espace_id', v_avant, true);
  return v;
end $$;
-- E1, dans une fonction : rejouée après le retour arrière et l'installation (E6).
create or replace function pg_temp.e1(p_quand text) returns void language plpgsql as $$
declare v text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and a.attnotnull and not a.attisdropped
                        and a.atttypid = 'text'::regtype);
  if v is not null then raise exception 'E1 (%) : tables SANS espace_id obligatoire : %', p_quand, v; end if;
  if (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')) < 40 then
    raise exception 'E1 (%) : moins de 40 tables lues dans le catalogue : le test ne prouverait rien', p_quand;
  end if;
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not (c.relrowsecurity and c.relforcerowsecurity
              and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'espace_courant' and p.polcmd = '*'
                             and pg_get_expr(p.polqual, p.polrelid) = '(espace_id = espace_courant())'
                             and pg_get_expr(p.polwithcheck, p.polrelid) = '(espace_id = espace_courant())')
              -- Une seule règle par table, sauf EXCEPTIONS NOMMÉES :
              --   082 : les sept tables de données de la trésorerie (083 : tresorerie_reglages en plus ; 085 : tresorerie_copies ; 101 : tresorerie_pas_doublons) en ont exactement deux, la règle de l'espace (ci-dessus, inchangée) et une règle RESTRICTIVE
              --         « tresorerie_acces_ouvert » dont toute la condition est l'appel de la fonction du même nom ;
              --   081 : les tables `previsionnel_%` en ont exactement deux, espace_courant (inchangée) et previsionnel_ecran_seulement (restrictive, pour tous les
              --         rôles, rôle porte ET voie « ecran », lue mot pour mot) ; toutes les autres tables n'en ont qu'une.
              and (case when c.relname in ('tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique', 'tresorerie_reglages', 'tresorerie_copies', 'tresorerie_pas_doublons')
                        then (select count(*) from pg_policy p where p.polrelid = c.oid) = 2
                             and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'tresorerie_acces_ouvert' and not p.polpermissive and p.polcmd = '*'
                                            -- 083 (point C1) : la condition de la règle dépend de la table (écran seulement, ou écran ou routine bornée aux lignes d'Achats) ;
                                            -- elle appelle toujours une fonction « tresorerie_acces_… » et reste restrictive.
                                            and pg_get_expr(p.polqual, p.polrelid) ~ 'tresorerie_acces_(ouvert|ecran|copie)\(\)'
                                            and pg_get_expr(p.polwithcheck, p.polrelid) ~ 'tresorerie_acces_(ouvert|ecran|copie)\(\)')
                        when c.relname like 'previsionnel\_%'
                        then (select count(*) from pg_policy p where p.polrelid = c.oid) = 2
                             and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'previsionnel_ecran_seulement' and p.polcmd = '*' and not p.polpermissive
                                            and p.polroles = '{0}'::oid[]
                                            and pg_get_expr(p.polqual, p.polrelid) = '((CURRENT_USER = ''porte''::name) AND (COALESCE(current_setting(''app.par_ou''::text, true), ''''::text) = ''ecran''::text))'
                                            and pg_get_expr(p.polwithcheck, p.polrelid) = '((CURRENT_USER = ''porte''::name) AND (COALESCE(current_setting(''app.par_ou''::text, true), ''''::text) = ''ecran''::text))')
                        -- 198 : une règle RESTRICTIVE de LECTURE de plus, la sienne seulement (elle retire des lignes, n'en ouvre aucune).
                        when c.relname in ('factures_scans', 'factures_meme_confirmes', 'lignes_facture_lues')
                        then (select count(*) from pg_policy p where p.polrelid = c.oid) = 2
                             and exists (select 1 from pg_policy p where p.polrelid = c.oid and not p.polpermissive and p.polcmd = 'r'
                                            and p.polname = case c.relname when 'lignes_facture_lues' then 'lignes_facture_lues_defaites' else c.relname || '_defaits' end)
                        else (select count(*) from pg_policy p where p.polrelid = c.oid) = 1 end));
  if v is not null then raise exception 'E1 (%) : sécurité par ligne par espace absente, non forcée ou différente : %', p_quand, v; end if;
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'c' and k.conname = c.relname || '_espace_format');
  if v is not null then raise exception 'E1 (%) : contrôle du format de l''espace absent : %', p_quand, v; end if;
  select string_agg(g.tgrelid::regclass::text, ', ') into v from pg_trigger g join pg_class c on c.oid = g.tgrelid
   where c.relnamespace = 'public'::regnamespace and g.tgname = 'aa_socle_qui_et_quand' and encode(g.tgargs, 'escape') not like 'avec_espace%';
  if v is not null then raise exception 'E1 (%) : déclencheur « qui et quand » SANS espace sur : %', p_quand, v; end if;
  select string_agg(c.relname, ', ') into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'aa_socle_qui_et_quand' and g.tgenabled = 'O');
  if v is not null then raise exception 'E1 (%) : déclencheur « qui et quand » absent ou coupé sur : %', p_quand, v; end if;
  select string_agg(i.indexrelid::regclass::text, ', ') into v
    from pg_index i join pg_class c on c.oid = i.indrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and i.indisunique and not i.indisprimary
     and (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum = i.indkey[0]) is distinct from 'espace_id';
  if v is not null then raise exception 'E1 (%) : unicités sans espace_id en tête : %', p_quand, v; end if;
  perform pg_temp.egal((select string_agg(k.conrelid::regclass::text || ':' || pg_get_constraintdef(k.oid), ' ; ' order by k.conname) from pg_constraint k
                         where k.conname in ('registre_tables_un', 'mode_emploi_objets_un', 'mode_emploi_champs_un')),
    'mode_emploi_champs:UNIQUE (espace_id, objet, champ) ; mode_emploi_objets:UNIQUE (espace_id, objet) ; registre_tables:UNIQUE (espace_id, nom_table)',
    'E1 (' || p_quand || ') : unicités par espace des trois tables de structure');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('registre_tables_nom_table_key', 'mode_emploi_objets_objet_key')), 0,
    'E1 (' || p_quand || ') : plus d''unicité sans espace');
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ E1
select pg_temp.e1('base neuve');

-- ------------------------------------------------------------------ E2 : plus de table sans espace ; sans espace posé, rien
select pg_temp.entrer(null, 'migration');
create table public.essai_51 (id uuid primary key default gen_random_uuid(), nom text);
select pg_temp.doit_echouer($q$select public.poser_socle('essai_51', false, false)$q$, 'table_sans_espace');
select pg_temp.doit_echouer($q$select public.poser_socle('essai_51', null, false)$q$, 'table_sans_espace');
drop table public.essai_51;
do $$ begin
  perform pg_temp.egal(public.espace_modele(), 'modele-base', 'E2 : nom de l''espace modèle');
  perform pg_temp.egal(public.espace_modele() ~ '^[a-z0-9][a-z0-9-]{1,39}$' and public.espace_modele() ~ '-', true, 'E2 : format valable, avec un tiret (aucun nouvel espace ne peut le prendre)');
  perform pg_temp.egal(public.espace_courant(), null::text, 'E2 : aucun espace posé');
end $$;
select pg_temp.doit_echouer($q$insert into public.registre_tables (nom_table, nature, explication) values ('essai_cinquante', 'source', 'Une ligne sans espace, pour le test.')$q$, 'espace_manquant');
select pg_temp.doit_echouer($q$insert into public.mode_emploi_objets (objet, creer) values ('essai_cinquante', true)$q$, 'espace_manquant');
select pg_temp.doit_echouer($q$insert into public.mode_emploi_champs (objet, champ, categorie, modifiable) values ('chantiers', 'essai', 'saisi', 'oui')$q$, 'espace_manquant');
select pg_temp.doit_echouer('select public.remplir_mode_emploi()', 'espace_manquant');
select pg_temp.doit_echouer('select * from public.controle_cles_metier()', 'espace_manquant');
select pg_temp.doit_echouer($q$select public.preparer_espace('modele-base')$q$, 'espace_reserve');
select pg_temp.doit_echouer($q$select public.preparer_espace('Pas Bon')$q$, 'espace_invalide');
select pg_temp.doit_echouer($q$select public.preparer_espace('')$q$, 'espace_invalide');
select pg_temp.doit_echouer($q$select public.preparer_espace(null)$q$, 'espace_invalide');
-- Sans espace, les trois rôles ne lisent aucune ligne (le modèle n'est pas « à tout le monde »).
do $$
declare v_role text; v_t text; v_n bigint;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    foreach v_t in array array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'] loop
      execute format('select count(*) from public.%I', v_t) into v_n;
      if v_n <> 0 then raise exception 'E2 [%] : sans espace, % montre % ligne(s)', v_role, v_t, v_n; end if;
    end loop;
    reset role;
  end loop;
end $$;

-- ------------------------------------------------------------------ E3 : le modèle, les espaces connus, les copies
create temp table modele_51 as
  select t as table_nom, pg_temp.contenu(t, public.espace_modele()) as contenu, pg_temp.ids(t, public.espace_modele()) as ids
    from unnest(array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs']) t;
grant select on modele_51 to public;
do $$
declare v int;
begin
  -- Le modèle n'est pas vide (les aides échouent sinon), et il décrit TOUTES les tables, les trois de structure comprises.
  perform pg_temp.egal((select count(*)::int from pg_temp.registre()), (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')),
    'E3 : une ligne du registre modèle par table');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets()) > 40, true, 'E3 : mode d''emploi modèle (objets)');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs()) > 400, true, 'E3 : mode d''emploi modèle (champs)');
  perform pg_temp.egal((select string_agg(objet || ':' || categorie || ':' || modifiable, ',' order by objet) from pg_temp.mode_champs() where champ = 'espace_id'
                          and objet in ('registre_tables', 'mode_emploi_objets', 'mode_emploi_champs')),
    'mode_emploi_champs:securite:non,mode_emploi_objets:securite:non,registre_tables:securite:non', 'E3 : espace_id des trois tables au mode d''emploi');
  -- Base sans donnée : aucun espace connu, rien à préparer, aucune ligne hors du modèle.
  perform pg_temp.egal(public.espaces_connus(), '{}'::text[], 'E3 : aucun espace connu avant toute donnée');
  perform pg_temp.egal(public.preparer_espaces(), 0, 'E3 : rien à préparer');
end $$;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7510001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7520001');
-- Avant la préparation : un espace qui a des données lit un registre et un mode d'emploi VIDES (rien n'est emprunté au modèle ni au voisin).
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.registre_tables) + (select count(*)::int from public.mode_emploi_objets) + (select count(*)::int from public.mode_emploi_champs), 0,
    'E3 : espace non préparé = vide');
end $$;
reset role;
do $$
declare v_t text; v_e text; v_trace_a text;
begin
  perform pg_temp.egal(public.espaces_connus(), array['espace-a', 'espace-b'], 'E3 : les espaces connus viennent du journal (jamais le modèle)');
  perform pg_temp.egal((select string_agg(c.relname, ',') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relforcerowsecurity),
    null::text, 'E3 : espaces_connus() remet la sécurité forcée');
  perform pg_temp.egal(public.preparer_espaces(), 2, 'E3 : deux espaces préparés');
  perform pg_temp.egal(current_setting('app.espace_id'), 'espace-a', 'E3 : l''espace de la séance est remis');
  perform pg_temp.egal(current_setting('app.utilisateur'), 'alice-marqa@exemple.test', 'E3 : la personne de la séance est remise');
  foreach v_t in array array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'] loop
    foreach v_e in array array['espace-a', 'espace-b'] loop
      perform pg_temp.egal(pg_temp.contenu(v_t, v_e), (select contenu from modele_51 where table_nom = v_t), format('E3 : %s de %s = le modèle', v_t, v_e));
    end loop;
    perform pg_temp.egal(pg_temp.contenu(v_t, public.espace_modele()), (select contenu from modele_51 where table_nom = v_t), 'E3 : le modèle n''a pas bougé (' || v_t || ')');
    perform pg_temp.egal(pg_temp.ids(v_t, public.espace_modele()), (select ids from modele_51 where table_nom = v_t), 'E3 : mêmes lignes du modèle (' || v_t || ')');
    perform pg_temp.egal(pg_temp.ids(v_t, 'espace-a') <> pg_temp.ids(v_t, 'espace-b'), true, 'E3 : chaque espace a SES lignes (' || v_t || ')');
  end loop;
  -- E4 : rejouer ne réécrit rien (ni identifiant, ni « modifié le »).
  v_trace_a := pg_temp.traces('registre_tables', 'espace-a') || pg_temp.traces('mode_emploi_objets', 'espace-a') || pg_temp.traces('mode_emploi_champs', 'espace-a');
  perform pg_sleep(0.01);
  perform public.preparer_espaces();
  perform public.preparer_espace('espace-a');
  perform pg_temp.egal(pg_temp.traces('registre_tables', 'espace-a') || pg_temp.traces('mode_emploi_objets', 'espace-a') || pg_temp.traces('mode_emploi_champs', 'espace-a'),
    v_trace_a, 'E4 : préparation rejouée, aucune ligne réécrite');
end $$;
-- Chaque rôle, dans son espace : sa copie entière, et rien d'un autre espace ; dans un espace jamais préparé : rien.
do $$
declare v_role text; v_t text; v_n bigint; v_autres bigint; v_modele int;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    foreach v_t in array array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'] loop
      v_modele := split_part((select contenu from modele_51 where table_nom = v_t), ':', 1)::int;
      execute format('set role %I', v_role);
      perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
      execute format('select count(*), count(*) filter (where espace_id <> %L) from public.%I', 'espace-a', v_t) into v_n, v_autres;
      if v_n <> v_modele or v_autres <> 0 then raise exception 'E3 [%] : % dans A : % ligne(s) dont % d''un autre espace (attendu %)', v_role, v_t, v_n, v_autres, v_modele; end if;
      perform pg_temp.entrer('espace-jamais-prepare', 'alice-marqa@exemple.test');
      execute format('select count(*) from public.%I', v_t) into v_n;
      if v_n <> 0 then raise exception 'E3 [%] : % montre % ligne(s) à un espace jamais préparé', v_role, v_t, v_n; end if;
      reset role;
    end loop;
  end loop;
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ E4 : le modèle change, la copie suit (dans l'espace préparé seulement)
select pg_temp.entrer('espace-b', 'migration');
select public.structure_debut();
do $$ begin
  perform pg_temp.egal(public.espace_courant(), public.espace_modele(), 'E4 : structure_debut pose l''espace modèle');
end $$;
update public.registre_tables set explication = 'Texte changé au modèle par le test 51, assez long.' where nom_table = 'chantiers' and espace_id = public.espace_modele();
insert into public.mode_emploi_objets (objet, creer, phrase_sans_creer) values ('objet_du_test_51', false, 'Phrase inventée pour le test 51, assez longue.');
update public.mode_emploi_champs set archive_le = now() where objet = 'chantiers' and champ = 'nom' and espace_id = public.espace_modele();
select pg_temp.doit_echouer($q$insert into public.registre_tables (nom_table, nature, explication) values ('chantiers', 'source', 'Un double dans le même espace, refusé.')$q$,
  'MESSAGE:registre_tables_un');
select public.structure_fin();
do $$ begin
  perform pg_temp.egal(public.espace_courant(), 'espace-b', 'E4 : structure_fin remet l''espace d''avant');
  perform pg_temp.egal(pg_temp.contenu('registre_tables', 'espace-a'), (select contenu from modele_51 where table_nom = 'registre_tables'), 'E4 : avant la préparation, A n''a pas changé');
  perform public.preparer_espace('espace-a');
  perform pg_temp.egal(pg_temp.contenu('registre_tables', 'espace-a'), pg_temp.contenu('registre_tables', public.espace_modele()), 'E4 : texte du registre arrivé dans A');
  perform pg_temp.egal(pg_temp.contenu('mode_emploi_objets', 'espace-a'), pg_temp.contenu('mode_emploi_objets', public.espace_modele()), 'E4 : ligne nouvelle arrivée dans A');
  perform pg_temp.egal(pg_temp.contenu('mode_emploi_champs', 'espace-a'), pg_temp.contenu('mode_emploi_champs', public.espace_modele()), 'E4 : archivage arrivé dans A');
  perform pg_temp.egal(pg_temp.contenu('registre_tables', 'espace-a') <> (select contenu from modele_51 where table_nom = 'registre_tables'), true, 'E4 : A a vraiment changé');
  perform pg_temp.egal(pg_temp.contenu('registre_tables', 'espace-b'), (select contenu from modele_51 where table_nom = 'registre_tables'), 'E4 : B, pas encore préparé de nouveau, n''a pas changé');
end $$;
-- Une ligne retirée du modèle n'existe pas (rien ne se supprime) ; une ligne propre à un espace, absente du modèle, est archivée par la préparation.
select pg_temp.entrer('espace-a', 'migration');
insert into public.mode_emploi_objets (objet, creer) values ('objet_propre_a_a', true);
select pg_temp.doit_echouer($q$delete from public.mode_emploi_objets where objet = 'objet_propre_a_a'$q$, 'suppression_interdite');
select pg_temp.doit_echouer($q$update public.registre_tables set espace_id = 'espace-b' where nom_table = 'chantiers'$q$, 'espace_fige');
select public.structure_debut();
update public.mode_emploi_champs set archive_le = null where objet = 'chantiers' and champ = 'nom' and espace_id = public.espace_modele();
select public.structure_fin();
select public.preparer_espaces();
do $$ begin
  perform pg_temp.egal((select archive_le is not null and archive_par = 'migration' from public.mode_emploi_objets where objet = 'objet_propre_a_a'), true,
    'E4 : ligne absente du modèle = archivée dans l''espace');
  perform pg_temp.egal((select archive_le is null and archive_par is null from public.mode_emploi_champs where objet = 'chantiers' and champ = 'nom' and espace_id = 'espace-a'), true,
    'E4 : désarchivage arrivé dans A');
  perform pg_temp.egal(pg_temp.contenu('registre_tables', 'espace-b'), pg_temp.contenu('registre_tables', public.espace_modele()), 'E4 : B a suivi à son tour');
  perform pg_temp.egal(pg_temp.contenu('mode_emploi_champs', 'espace-b'), pg_temp.contenu('mode_emploi_champs', public.espace_modele()), 'E4 : B, champs');
end $$;

-- ------------------------------------------------------------------ E5 : droits
do $$
declare v text;
begin
  select string_agg(r || ':' || t || ':' || d, ', ') into v
    from unnest(array['porte', 'robot_reflets', 'indicateurs']) r, unnest(array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs']) t,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) d
   where has_table_privilege(r, ('public.' || t)::regclass, d) is distinct from (d = 'SELECT');
  if v is not null then raise exception 'E5 : droits faux (lecture seule pour les trois rôles) : %', v; end if;
  select string_agg(r || ':' || f, ', ') into v
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'public']) r,
         unnest(array['preparer_espace(text)', 'preparer_espaces()', 'espaces_connus()', 'structure_debut()', 'structure_fin()', 'registre_modele_tables()',
                      'remplir_mode_emploi()', 'poser_socle(text, boolean, boolean)']) f
   where has_function_privilege(r, 'public.' || f, 'EXECUTE');
  if v is not null then raise exception 'E5 : fonctions de construction ouvertes à un rôle : %', v; end if;
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select pg_temp.doit_echouer($q$select public.preparer_espace('espace-a')$q$, 'MESSAGE:permission denied');
select pg_temp.doit_echouer('select public.structure_debut()', 'MESSAGE:permission denied');
select pg_temp.doit_echouer($q$update public.registre_tables set explication = 'Écrit par la porte : refusé.' where nom_table = 'chantiers'$q$, 'MESSAGE:permission denied');
reset role;

-- ------------------------------------------------------------------ E6 : les scripts (compte propriétaire, comme à l'installation)
select pg_temp.entrer(null, 'migration');
\ir ../scripts/050-avant.sql
create temp table repere_51 as
  select t as table_nom, pg_temp.ids(t, public.espace_modele()) as ids, pg_temp.contenu(t, public.espace_modele()) as contenu
    from unnest(array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs']) t;
create temp table journal_51 as select (select count(*) from pg_temp.registre()) as nb_registre;
-- Un espace qui diffère du modèle : le retour arrière REFUSE, et rien n'est changé (le message d'erreur ci-dessous est attendu).
select pg_temp.entrer('espace-b', 'migration');
update public.registre_tables set explication = 'Un texte différent dans B seulement, pour le test.' where nom_table = 'chantiers' and espace_id = 'espace-b';
select pg_temp.entrer(null, 'migration');
\set ON_ERROR_STOP 0
\ir ../scripts/050-revenir.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '050-revenir : 1 ligne(s) de registre_tables diffèrent du modèle dans un espace (ex. espace-b : chantiers)%') as refuse \gset
\if :refuse
\else
do $$ begin raise exception 'E6 : le retour arrière aurait dû refuser un espace différent du modèle'; end $$;
\endif
select pg_temp.e1('après un retour arrière refusé');
select public.preparer_espaces();
-- Le retour arrière.
\ir ../scripts/050-revenir.sql
do $$
declare v_t text; v text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and not a.attisdropped);
  perform pg_temp.egal(v, 'mode_emploi_champs, mode_emploi_objets, registre_tables', 'E6 : après le retour arrière, les trois tables n''ont plus d''espace');
  perform pg_temp.egal((select string_agg(k.conname || ':' || pg_get_constraintdef(k.oid), ' ; ' order by k.conname) from pg_constraint k
                         where k.contype = 'u' and k.conrelid in ('public.registre_tables'::regclass, 'public.mode_emploi_objets'::regclass, 'public.mode_emploi_champs'::regclass)),
    'mode_emploi_champs_un:UNIQUE (objet, champ) ; mode_emploi_objets_objet_key:UNIQUE (objet) ; registre_tables_nom_table_key:UNIQUE (nom_table)',
    'E6 : unicités d''avant 050 remises');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('registre_tables', 'mode_emploi_objets', 'mode_emploi_champs')
                          and c.relnamespace = 'public'::regnamespace and (c.relrowsecurity or c.relforcerowsecurity)), 0, 'E6 : plus de sécurité par ligne sur ces trois tables');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname in ('aa_socle_pas_de_suppression', 'aa_socle_qui_et_quand')
                          and g.tgrelid in ('public.registre_tables'::regclass, 'public.mode_emploi_objets'::regclass, 'public.mode_emploi_champs'::regclass) and g.tgenabled = 'O'), 6,
    'E6 : déclencheurs remis en marche');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
                          and p.proname in ('preparer_espace', 'preparer_espaces', 'espaces_connus', 'registre_modele_tables', 'structure_debut', 'structure_fin', 'espace_modele')), 0,
    'E6 : fonctions de 050 retirées');
  -- Les lignes qui restent sont celles du modèle, mêmes identifiants (les trois lignes « espace_id » du mode d'emploi en moins).
  perform pg_temp.egal((select count(*) || ':' || md5(coalesce(string_agg(x.id::text, '|' order by x.id), '')) from public.registre_tables x),
    (select ids from repere_51 where table_nom = 'registre_tables'), 'E6 : registre = les lignes du modèle, mêmes identifiants');
  perform pg_temp.egal((select count(*) || ':' || md5(coalesce(string_agg(x.id::text, '|' order by x.id), '')) from public.mode_emploi_objets x),
    (select ids from repere_51 where table_nom = 'mode_emploi_objets'), 'E6 : objets = les lignes du modèle, mêmes identifiants');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs), split_part((select ids from repere_51 where table_nom = 'mode_emploi_champs'), ':', 1)::int - 3,
    'E6 : champs = les lignes du modèle moins les trois lignes « espace_id »');
end $$;
-- Rejouable : une 2e fois, il ne fait rien.
\ir ../scripts/050-revenir.sql
-- (Les gardes « jouer d'abord 050 » de 001 et 013 sont essayées par outils/base/tester-espace-partout.mjs, sur une vraie base d'avant 050.)
-- L'installation : 050 d'abord, puis TOUTES les migrations (le test tests/base-espace-partout.test.js vérifie que cette liste est complète).
select pg_temp.entrer(null, null);
\ir ../migrations/050_espace_id_partout.sql
\ir ../migrations/001_socle.sql
\ir ../migrations/002_referentiels.sql
\ir ../migrations/003_reflets.sql
\ir ../migrations/004_factures.sql
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/006_vues.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/008_porte.sql
\ir ../migrations/009_listes_fermees.sql
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/011_derniere_information.sql
\ir ../migrations/012_cadenas_et_tracage.sql
\ir ../migrations/013_mode_d_emploi.sql
\ir ../migrations/014_catalogue_vente.sql
\ir ../migrations/015_ouvrages_composants.sql
\ir ../migrations/016_articles_vente_references.sql
\ir ../migrations/017_devis.sql
\ir ../migrations/018_noms_generiques_catalogue.sql
\ir ../migrations/019_ibans_faux.sql
\ir ../migrations/020_cles_metier.sql
\ir ../migrations/021_fournisseurs_modifiables.sql
\ir ../migrations/022_decider_facture.sql
\ir ../migrations/023_voie_n8n.sql
\ir ../migrations/024_iban_malgre_alerte.sql
\ir ../migrations/025_code_chantier_fige.sql
\ir ../migrations/026_changer_chantier_facture.sql
\ir ../migrations/027_fournisseur_essai.sql
\ir ../migrations/028_iban_saisi_et_fournisseur_cree.sql
\ir ../migrations/029_defaire_groupe.sql
\ir ../migrations/030_refus_sans_trace.sql
\ir ../migrations/031_valider_rapprochement.sql
\ir ../migrations/032_verrou_iban.sql
\ir ../migrations/033_iban_saisi_antifraude.sql
\ir ../migrations/034_ancien_chantier_attendu.sql
\ir ../migrations/035_poids_et_sans_equivalent.sql
\ir ../migrations/036_facture_test.sql
\ir ../migrations/037_iban_facture_refusee.sql
\ir ../migrations/038_suggestion_verrou_reference.sql
\ir ../migrations/039_vues_prix_rapides.sql
\ir ../migrations/040_refus_memorise.sql
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
\ir ../migrations/042_balai_suggestions_seules.sql
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/049_surcout_fournisseurs.sql
\ir ../migrations/050_espace_id_partout.sql
\ir ../migrations/051_prix_reference.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/053_note_suivi.sql
\ir ../migrations/054_voie_robot_courrier.sql
\ir ../migrations/055_tables_courrier.sql
\ir ../migrations/056_tri_regles_courrier.sql
\ir ../migrations/057_pont_achats_courrier.sql
\ir ../migrations/058_lecture_courrier.sql
\ir ../migrations/059_preferences_personnes.sql
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/062_nom_court.sql
\ir ../migrations/063_journal_negociation.sql
\ir ../migrations/064_journal_negociation_reprise.sql
\ir ../migrations/065_regle_etat_negociation.sql
\ir ../migrations/066_avoir_envisageable.sql
\ir ../migrations/067_courrier_uids.sql
\ir ../migrations/068_reprise_reouverture.sql
\ir ../migrations/069_lecture_plusieurs_documents.sql
\ir ../migrations/070_relecture_facture.sql
\ir ../migrations/071_courrier_tri_automatique.sql
\ir ../migrations/072_relecture_remplace_lignes.sql
\ir ../migrations/073_references_fourre_tout.sql
\ir ../migrations/074_correction_facture_entete.sql
\ir ../migrations/075_correction_facture_lignes.sql
\ir ../migrations/076_droits_fonctions_067_072.sql
\ir ../migrations/078_contacts_fournisseur.sql
\ir ../migrations/079_appel_negociation.sql
\ir ../migrations/080_ibans_arrivee.sql
\ir ../migrations/081_previsionnel.sql
\ir ../migrations/082_tresorerie.sql
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
\ir ../migrations/085_tresorerie_copie.sql
\ir ../migrations/086_previsionnel_balance_pdf.sql
\ir ../migrations/087_tresorerie_reprise.sql
\ir ../migrations/088_reglages_ia.sql
\ir ../migrations/089_relecture_a_fond.sql
\ir ../migrations/090_suggestions_ia.sql
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/093_ibans_reconnus.sql
\ir ../migrations/095_unite_planche.sql
\ir ../migrations/097_notes_unite_reference.sql
\ir ../migrations/099_tresorerie_sauvegarde.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/102_tresorerie_reprise_repetitions.sql
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/105_historique_facture.sql
\ir ../migrations/106_vues_legeres.sql
\ir ../migrations/107_lecture_ia_acquittements.sql
\ir ../migrations/108_repartition_rangee.sql
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir ../migrations/110_vend_fournisseur.sql
\ir ../migrations/111_relecture_identite.sql
\ir ../migrations/112_ordre_bloc_assistant.sql
\ir ../migrations/113_rejet_factures.sql
\ir ../migrations/114_liens_articles_arrivee.sql
\ir ../migrations/116_erreurs_rallumage.sql
\ir ../migrations/117_fin_archivage_factures.sql
\ir ../migrations/118_accepter_hausses.sql
\ir ../migrations/119_suivi_migrations.sql
\ir ../migrations/120_crmsql.sql
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/122_tresorerie_modele_neuf.sql
\ir ../migrations/124_historique_index.sql
\ir ../migrations/125_previsionnel_reperes.sql
\ir ../migrations/127_factures_reperes.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/129_types_de_fiche.sql
\ir ../migrations/130_factures_reperes_passages.sql
\ir ../migrations/131_hausse_sans_seuil.sql
\ir ../migrations/132_hausse_persistante.sql
\ir ../migrations/133_reperes_numero_facture.sql
\ir ../migrations/134_reperes_archivage_autre_voie.sql
\ir ../migrations/135_factures_avancement.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/138_factures_controles.sql
\ir ../migrations/139_bl_lectures.sql
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/143_corriger_sans_rouvrir.sql
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/147_unites_imprimees.sql
\ir ../migrations/149_agence_par_le_depot.sql
\ir ../migrations/150_regroupement_suit_reference.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/152_agence_depot_suite.sql
\ir ../migrations/153_reperes_bon_entier.sql
\ir ../migrations/154_reperes_champs_facture.sql
\ir ../migrations/155_rejetee_hors_prix_reference.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/157_bl_liens.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
\ir ../migrations/159_completer_siren_fournisseur.sql
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
\ir ../migrations/165_vitesse_negociation.sql
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
\ir ../migrations/167_chantier_suit_liste.sql
\ir ../migrations/169_plancher_sans_carnet.sql
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
\ir ../migrations/173_prix_de_reference_negocie.sql
\ir ../migrations/174_favoris_articles.sql
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
\ir ../migrations/176_regroupement_unite_retiree.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/179_bons_deja_factures.sql
\ir ../migrations/180_bl_ecritures_main.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/182_controles_passes_base_neuve.sql
\ir ../migrations/183_nom_chantier_pas_une_personne.sql
\ir ../migrations/185_etiquette_calcul.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/188_courrier_motif_sans_suite.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/192_corriger_premiere_facture.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/195_rapport_achats_categories.sql
\ir ../migrations/196_facture_main_controles.sql
\ir ../migrations/197_automatique_categories.sql
\ir ../migrations/198_deux_factures_differentes.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/201_tresorerie_assistant.sql
\ir aides.inc
select pg_temp.e1('après le retour arrière puis l''installation');
do $$
declare v_t text;
begin
  perform pg_temp.egal(current_setting('app.utilisateur'), '', 'E6 : app.utilisateur remis à vide en sortant de 050');
  perform pg_temp.egal(coalesce(current_setting('app.espace_id', true), ''), '', 'E6 : aucun espace laissé posé par les migrations');
  -- Les lignes d'avant sont rattachées au modèle : mêmes identifiants (plus les trois lignes « espace_id », refaites par le rejeu).
  perform pg_temp.egal(pg_temp.ids('registre_tables', public.espace_modele()), (select ids from repere_51 where table_nom = 'registre_tables'), 'E6 : registre modèle, mêmes identifiants');
  perform pg_temp.egal(pg_temp.ids('mode_emploi_objets', public.espace_modele()), (select ids from repere_51 where table_nom = 'mode_emploi_objets'), 'E6 : objets modèle, mêmes identifiants');
  foreach v_t in array array['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'] loop
    perform pg_temp.egal(pg_temp.contenu(v_t, 'espace-a'), pg_temp.contenu(v_t, public.espace_modele()), 'E6 : ' || v_t || ' de A = le modèle, après l''installation');
    perform pg_temp.egal(pg_temp.contenu(v_t, 'espace-b'), pg_temp.contenu(v_t, public.espace_modele()), 'E6 : ' || v_t || ' de B = le modèle, après l''installation');
  end loop;
  perform pg_temp.egal(public.espaces_connus(), array['espace-a', 'espace-b'], 'E6 : les deux espaces sont retrouvés par le journal seul');
end $$;
-- La comparaison après, dans chaque espace et dans le modèle. Le rejeu de 007 remet au modèle le texte de « chantiers » changé en E4 :
-- la photo (prise après E4) le voit donc « en trop » et « en moins » d'une ligne : c'est l'écart que le script DOIT refuser.
\set ON_ERROR_STOP 0
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/050-apres.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '050 : contenu différent, espace espace-a : registre_tables (en trop 1, en moins 1 ; ex. chantiers)%') as ecart_vu \gset
\if :ecart_vu
\else
do $$ begin raise exception 'E6 : 050-apres aurait dû voir le texte de « chantiers » changé'; end $$;
\endif
-- Photo refaite sur la base installée, puis comparée : aucun écart, dans le modèle et dans chaque espace.
select pg_temp.entrer(null, 'migration');
\ir ../scripts/050-avant.sql
select pg_temp.entrer(public.espace_modele(), 'migration');
\ir ../scripts/050-apres.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/050-apres.sql
select pg_temp.entrer('espace-b', 'migration');
\ir ../scripts/050-apres.sql
-- Un espace jamais préparé (ou mal écrit) est refusé par la comparaison (le message d'erreur ci-dessous est attendu).
select pg_temp.entrer('espace-mal-ecrit', 'migration');
\set ON_ERROR_STOP 0
\ir ../scripts/050-apres.sql
\set ON_ERROR_STOP 1
select (:'LAST_ERROR_MESSAGE' like '050 : l''espace espace-mal-ecrit n''a aucune ligne dans registre_tables%') as vide_refuse \gset
\if :vide_refuse
\else
do $$ begin raise exception 'E6 : 050-apres aurait dû refuser un espace sans aucune ligne'; end $$;
\endif
-- Après tout cela, la porte lit toujours le mode d'emploi de son espace, et les données de A sont là.
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'fournisseurs' and champ = 'siren' and modifiable = 'tant_que_vide'), 1, 'E6 : la porte lit le mode d''emploi de A');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where id = (select fournisseur_id from ids_a)), 1, 'E6 : les données de A sont intactes');
end $$;
reset role;
