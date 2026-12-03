-- 61 : les PRÉFÉRENCES PAR PERSONNE (migration 059, spec « vues, listes et onglets de travail », PR P8, partie base). Données INVENTÉES (espaces espace-a et espace-b,
-- personnes personne1@exemple.test et personne2@exemple.test). Chaque message d'erreur commence par le numéro du critère P8.x qu'il prouve.
-- Ce fichier prouve ce que la BASE garantit seule ; la porte (listes de fonctions, refus de n8n) est prouvée en JavaScript (tests/preferences-porte.test.js) ET contre un vrai
-- PostgreSQL par outils/base/tester-porte.mjs (rôle porte réel, deux connexions réelles pour la concurrence P8.10).
--   P8.1 structure   P8.2 enregistrer et lire   P8.3 même clé deux fois   P8.4 retirer   P8.5 isolement par personne   P8.6 isolement par espace
--   P8.7 sans identité ou sans espace, autre voie que l'écran   P8.8 entrées refusées   P8.9 droits   P8.11 rejeu (le rejeu après 007 et 012 est dans le test 56)
\ir aides.inc
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Ce que fait chaque personne devant son écran : la porte pose l'espace, la personne et la voie « ecran » avant chaque appel.
create or replace function pg_temp.devant_l_ecran(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
grant execute on function pg_temp.devant_l_ecran(text, text) to public;

-- ------------------------------------------------------------------ P8.1 : la table, son espace_id, sa sécurité, son journal, son registre, son mode d'emploi, sa clé
do $$
declare v_n int; v_manque text;
begin
  perform pg_temp.egal(to_regclass('public.preferences_personnes') is not null, true, 'P8.1 : la table preferences_personnes existe');
  perform pg_temp.egal((select a.attnotnull from pg_attribute a where a.attrelid = 'public.preferences_personnes'::regclass and a.attname = 'espace_id' and not a.attisdropped), true,
    'P8.1 : espace_id est obligatoire');
  perform pg_temp.egal((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'public.preferences_personnes'::regclass), true,
    'P8.1 : sécurité par ligne activée ET forcée');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.preferences_personnes'::regclass), 1,
    'P8.1 : UNE seule politique de sécurité par ligne (celle de l''espace : l''isolement par personne tient aux fonctions et aux droits)');
  perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid = 'public.preferences_personnes'::regclass and not g.tgisinternal and p.proname = 'socle_journal'), 1,
    'P8.1 : le journal automatique est posé');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where g.tgrelid = 'public.preferences_personnes'::regclass and not g.tgisinternal and g.tgname = 'az_socle_par_ou'), 1,
    'P8.1 : « par où » est posé');
  perform pg_temp.egal((select r.nature from pg_temp.registre() r where r.nom_table = 'preferences_personnes'), 'source', 'P8.1 : la table est inscrite au registre, nature « source »');
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() r where r.nom_table = 'preferences_personnes' and coalesce(r.raison_sans_cle_metier, '') <> '' and char_length(r.explication) > 20), 1,
    'P8.1 : le registre porte l''explication et la raison sans clé métier');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_objets() o where o.objet = 'preferences_personnes'), 1, 'P8.1 : le mode d''emploi de la table existe');
  select string_agg(a.attname, ', ') into v_manque from pg_attribute a
   where a.attrelid = 'public.preferences_personnes'::regclass and a.attnum > 0 and not a.attisdropped
     and not exists (select 1 from pg_temp.mode_champs() m where m.objet = 'preferences_personnes' and m.champ = a.attname);
  perform pg_temp.egal(v_manque, null::text, 'P8.1 : chaque colonne a sa ligne de mode d''emploi (manque : ' || coalesce(v_manque, '') || ')');
  select count(*)::int into v_n from pg_temp.controle_cles() c where c.table_nom = 'preferences_personnes';
  perform pg_temp.egal(v_n, 0, 'P8.1 : le contrôle des clés métier ne signale pas la table');
  -- Le nom de la table ne cite aucun module (table du socle).
  perform pg_temp.egal('preferences_personnes' ~ '(achats|courrier|devis|affaires|projets)', false, 'P8.1 : le nom de la table ne cite aucun module');
  -- La personne n'est JAMAIS un paramètre : aucune des trois fonctions n'a de paramètre « utilisateur » ou « personne » (P8.5).
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne')
      and exists (select 1 from unnest(coalesce(p.proargnames, '{}'::text[])) n where n ~* '(utilisateur|personne|qui|email)')), 0,
    'P8.5 : aucune fonction ne reçoit la personne en paramètre (elle vient de app.utilisateur, posé par la porte)');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%preference%' and p.prosecdef), 0,
    'P8.1 : aucune fonction des préférences n''est « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne') and p.proisstrict), 0,
    'P8.8 : aucune des trois fonctions n''est « strict » (un paramètre vide est refusé avec un texte, pas ignoré)');
end $$;

-- ------------------------------------------------------------------ P8.2 : enregistrer et lire, dans l'ordre de création (tout dans UNE transaction : même now())
set role porte;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
declare v_l record; v_i int := 0;
begin
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'factures', 'defaut', '{"colonnes": ["numero", "montant"]}'::jsonb), true, 'P8.2 : enregistrer rend vrai');
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', 'factures', 'Mes impayés', '{"filtre": {"statut": "a_valider"}, "tri": "date"}'::jsonb), true, 'P8.2 : enregistrer une vue nommée rend vrai');
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', 'factures', 'Ce mois', '{"periode": "mois"}'::jsonb), true, 'P8.2 : une seconde vue nommée');
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'negociations', 'defaut', '{"colonnes": ["fournisseur"]}'::jsonb), true, 'P8.2 : un autre type de liste');
  for v_l in select * from public.lister_preferences_personnes('factures') loop
    v_i := v_i + 1;
    if v_i = 1 then perform pg_temp.egal(v_l.genre || '/' || v_l.cle || '/' || v_l.contenu::text, 'colonnes/defaut/{"colonnes": ["numero", "montant"]}', 'P8.2 : la préférence « colonnes » est lue telle qu''enregistrée, en premier'); end if;
    if v_i = 2 then perform pg_temp.egal(v_l.genre || '/' || v_l.cle, 'vue/Mes impayés', 'P8.2 : la première vue nommée vient ensuite (ordre de création)'); end if;
    if v_i = 3 then perform pg_temp.egal(v_l.genre || '/' || v_l.cle, 'vue/Ce mois', 'P8.2 : la seconde vue nommée en dernier (ordre de création, même dans une seule transaction)'); end if;
    perform pg_temp.egal(v_l.type_liste, 'factures', 'P8.2 : le type de liste est rendu');
  end loop;
  perform pg_temp.egal(v_i, 3, 'P8.2 : trois préférences pour « factures » (celle de « negociations » n''en fait pas partie)');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('negociations')), 1, 'P8.2 : une préférence pour « negociations »');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('inconnue')), 0, 'P8.2 : un type de liste sans préférence rend zéro ligne (liste vide, pas une erreur)');
end $$;

-- ------------------------------------------------------------------ P8.3 : enregistrer deux fois la même clé = une seule ligne ACTIVE (la dernière) ; l'ancienne reste, archivée
do $$
declare v_c jsonb;
begin
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'factures', 'defaut', '{"colonnes": ["date"]}'::jsonb), true, 'P8.3 : le second enregistrement réussit');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures') l where l.genre = 'colonnes'), 1, 'P8.3 : une seule préférence « colonnes » active');
  select l.contenu into v_c from public.lister_preferences_personnes('factures') l where l.genre = 'colonnes';
  perform pg_temp.egal(v_c::text, '{"colonnes": ["date"]}', 'P8.3 : c''est la dernière qui est lue');
end $$;
do $$
declare v_n int; v_j int;
begin
  select count(*)::int into v_n from public.preferences_personnes where utilisateur = 'personne1@exemple.test' and type_liste = 'factures';
  select count(*)::int into v_j from public.journal_modifications where table_nom = 'preferences_personnes';
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'factures', 'defaut', '{"colonnes": ["date"]}'::jsonb), true, 'P8.3 : même contenu : rend vrai');
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes where utilisateur = 'personne1@exemple.test' and type_liste = 'factures'), v_n, 'P8.3 : enregistrer deux fois le même contenu ne crée aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'preferences_personnes'), v_j, 'P8.3 : enregistrer deux fois le même contenu ne crée aucune entrée de journal');
end $$;
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.type_liste = 'factures' and p.genre = 'colonnes'), 2,
    'P8.3 : rien n''est écrasé : les DEUX lignes sont dans la base');
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.type_liste = 'factures' and p.genre = 'colonnes' and p.archive_le is null), 1,
    'P8.3 : une seule est active');
  perform pg_temp.egal((select p.contenu::text from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.type_liste = 'factures' and p.genre = 'colonnes' and p.archive_le is not null),
    '{"colonnes": ["numero", "montant"]}', 'P8.3 : l''ancienne ligne archivée garde son contenu d''origine');
  -- Le journal automatique garde le geste (ajout, puis archivage) avec la personne.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'preferences_personnes' and j.action = 'insert' and j.qui = 'personne1@exemple.test'), 5,
    'P8.1 : le journal automatique a gardé les 5 ajouts de la personne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'preferences_personnes' and j.action = 'update' and j.qui = 'personne1@exemple.test'), 1,
    'P8.3 : le journal automatique a gardé l''archivage de l''ancienne ligne');
end $$;

-- ------------------------------------------------------------------ P8.4 : retirer
set role porte;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
begin
  perform pg_temp.egal(public.retirer_preference_personne('vue', 'factures', 'Mes impayés'), true, 'P8.4 : retirer une préférence qui existe rend vrai');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures') l where l.cle = 'Mes impayés'), 0, 'P8.4 : la lecture ne la rend plus');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures')), 2, 'P8.4 : les autres préférences restent');
  perform pg_temp.egal(public.retirer_preference_personne('vue', 'factures', 'Mes impayés'), false, 'P8.4 : retirer une seconde fois rend faux, sans erreur');
  perform pg_temp.egal(public.retirer_preference_personne('vue', 'factures', 'Jamais enregistrée'), false, 'P8.4 : retirer ce qui n''a jamais existé rend faux, sans erreur');
  perform pg_temp.egal(public.retirer_preference_personne('colonnes', 'rien', 'defaut'), false, 'P8.4 : retirer dans un type de liste sans préférence rend faux');
  -- Une préférence retirée peut être enregistrée de nouveau (la nouvelle ligne est active, l'ancienne reste archivée).
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', 'factures', 'Mes impayés', '{"filtre": {}}'::jsonb), true, 'P8.4 : on peut enregistrer de nouveau une préférence retirée');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures') l where l.cle = 'Mes impayés'), 1, 'P8.4 : elle est de nouveau lue');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.cle = 'Mes impayés'), 2,
    'P8.4 : la ligne retirée reste dans la base (archivée), rien n''est supprimé');
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.cle = 'Mes impayés' and p.archive_le is not null), 1, 'P8.4 : une seule archivée');
end $$;

-- ------------------------------------------------------------------ P8.5 : isolement PAR PERSONNE (même espace)
set role porte;
select pg_temp.devant_l_ecran('espace-a', 'personne2@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures')), 0, 'P8.5 : la personne 2 ne lit rien de la personne 1');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('negociations')), 0, 'P8.5 : la personne 2 ne lit rien de la personne 1 (autre type de liste)');
  perform pg_temp.egal(public.retirer_preference_personne('colonnes', 'factures', 'defaut'), false, 'P8.5 : la personne 2 ne retire pas la préférence de la personne 1 (rend faux)');
  perform pg_temp.egal(public.retirer_preference_personne('vue', 'factures', 'Ce mois'), false, 'P8.5 : la personne 2 ne retire pas la vue de la personne 1 (rend faux)');
  -- Elle enregistre la MÊME clé : sa propre ligne, sans toucher à celle de la personne 1.
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'factures', 'defaut', '{"colonnes": ["fournisseur"]}'::jsonb), true, 'P8.5 : la personne 2 enregistre sa propre préférence');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures')), 1, 'P8.5 : la personne 2 lit seulement la sienne');
  perform pg_temp.egal((select l.contenu::text from public.lister_preferences_personnes('factures') l), '{"colonnes": ["fournisseur"]}', 'P8.5 : c''est bien la sienne');
  -- Aucun chemin direct non plus : la table se lit sous le rôle porte, mais l'espace n'isole pas les personnes ; seul le passage par les fonctions est prévu (la porte web ne laisse
  -- lire aucune table des préférences : tests/preferences-porte.test.js). Ici, on prouve que les FONCTIONS ne donnent jamais la ligne d'une autre personne.
end $$;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
declare v_c jsonb;
begin
  select l.contenu into v_c from public.lister_preferences_personnes('factures') l where l.genre = 'colonnes';
  perform pg_temp.egal(v_c::text, '{"colonnes": ["date"]}', 'P8.5 : la préférence de la personne 1 n''a pas été écrasée par la personne 2');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures')), 3, 'P8.5 : la personne 1 retrouve toutes les siennes (colonnes, deux vues)');
end $$;
reset role;
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.utilisateur = 'personne1@exemple.test' and p.type_liste = 'factures' and p.genre = 'colonnes' and p.archive_le is null), 1,
    'P8.5 : une seule ligne active « colonnes » pour la personne 1');
end $$;

-- ------------------------------------------------------------------ P8.6 : isolement PAR ESPACE (même nom de personne)
set role porte;
select pg_temp.devant_l_ecran('espace-b', 'personne1@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures')), 0, 'P8.6 : une personne de l''espace B ne voit rien de l''espace A, même avec le même nom');
  perform pg_temp.egal(public.retirer_preference_personne('colonnes', 'factures', 'defaut'), false, 'P8.6 : elle ne retire rien dans l''espace A');
  perform pg_temp.egal(public.enregistrer_preference_personne('colonnes', 'factures', 'defaut', '{"colonnes": ["b"]}'::jsonb), true, 'P8.6 : elle écrit dans son espace');
  perform pg_temp.egal((select l.contenu::text from public.lister_preferences_personnes('factures') l), '{"colonnes": ["b"]}', 'P8.6 : elle lit la sienne');
end $$;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
begin
  perform pg_temp.egal((select l.contenu::text from public.lister_preferences_personnes('factures') l where l.genre = 'colonnes'), '{"colonnes": ["date"]}', 'P8.6 : la préférence de l''espace A n''a pas bougé');
end $$;
-- Sous le rôle porte, la lecture directe de la table ne montre que l'espace posé (sécurité par ligne par espace).
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-b'), 0, 'P8.6 : la sécurité par ligne cache l''espace B à l''espace A');
end $$;
reset role;
select pg_temp.entrer('espace-b', 'migration');   -- le propriétaire voit un espace à la fois quand la sécurité par ligne lui est appliquée (Cloud SQL, essai du renommage)
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-b' and p.archive_le is null), 1, 'P8.6 : la ligne de l''espace B est dans l''espace B');
end $$;

-- ------------------------------------------------------------------ P8.7 : sans identité, sans espace, personne qui n'est pas une adresse, autre voie que l'écran
set role porte;
do $$
declare v_f text; v_cas text[]; v_c text;
begin
  foreach v_f in array array['select * from public.lister_preferences_personnes(''factures'')',
                              'select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''{}''::jsonb)',
                              'select public.retirer_preference_personne(''vue'', ''factures'', ''x'')'] loop
    -- sans personne
    perform pg_temp.devant_l_ecran('espace-a', '');
    perform pg_temp.doit_echouer(v_f, 'acces_base_refuse');
    perform pg_temp.doit_echouer(v_f, 'MESSAGE:Accès refusé.');
    -- sans espace
    perform pg_temp.devant_l_ecran('', 'personne1@exemple.test');
    perform pg_temp.doit_echouer(v_f, 'acces_base_refuse');
    -- une « personne » qui n'est pas une adresse e-mail (le robot du Courrier, la migration, n8n)
    foreach v_c in array array['robot:courrier', 'n8n', 'migration'] loop
      perform pg_temp.devant_l_ecran('espace-a', v_c);
      perform pg_temp.doit_echouer(v_f, 'acces_base_refuse');
    end loop;
    -- toute autre voie que l'écran (un test par voie)
    foreach v_c in array array['', 'n8n', 'assistant', 'assistant:claude', 'assistant:chatgpt', 'robot:courrier'] loop
      perform pg_temp.entrer('espace-a', 'personne1@exemple.test');
      perform set_config('app.par_ou', v_c, false);
      perform pg_temp.doit_echouer(v_f, case when v_c in ('', 'n8n', 'assistant', 'assistant:claude', 'assistant:chatgpt', 'robot:courrier') then 'preference_par_ecran' else null end);
    end loop;
  end loop;
end $$;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
reset role;

-- ------------------------------------------------------------------ P8.8 : entrées refusées avec un texte clair
set role porte;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
declare v_n int; v_long text := repeat('x', 65); v_ok text := repeat('y', 64); v_vide jsonb; v_x text;
begin
  -- genre inconnu
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''inconnu'', ''factures'', ''defaut'', ''{}''::jsonb)', 'preference_genre_inconnu');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne('''', ''factures'', ''defaut'', ''{}''::jsonb)', 'preference_genre_inconnu');
  perform pg_temp.doit_echouer('select public.retirer_preference_personne(''inconnu'', ''factures'', ''defaut'')', 'preference_genre_inconnu');
  -- type de liste vide, trop long, avec espaces autour, avec caractère de contrôle
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', '''', ''x'', ''{}''::jsonb)', 'preference_type_liste_invalide');
  perform pg_temp.doit_echouer(format('select public.enregistrer_preference_personne(''vue'', %L, ''x'', ''{}''::jsonb)', v_long), 'preference_type_liste_invalide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', '' factures'', ''x'', ''{}''::jsonb)', 'preference_type_liste_invalide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures '', ''x'', ''{}''::jsonb)', 'preference_type_liste_invalide');
  perform pg_temp.doit_echouer(format('select public.enregistrer_preference_personne(''vue'', %L, ''x'', ''{}''::jsonb)', 'fac' || chr(10) || 'tures'), 'preference_type_liste_invalide');
  perform pg_temp.doit_echouer(format('select public.retirer_preference_personne(''vue'', %L, ''x'')', v_long), 'preference_type_liste_invalide');
  -- clé vide, trop longue, avec espaces autour, avec caractère de contrôle
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', '''', ''{}''::jsonb)', 'preference_cle_invalide');
  perform pg_temp.doit_echouer(format('select public.enregistrer_preference_personne(''vue'', ''factures'', %L, ''{}''::jsonb)', v_long), 'preference_cle_invalide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', '' x'', ''{}''::jsonb)', 'preference_cle_invalide');
  perform pg_temp.doit_echouer(format('select public.enregistrer_preference_personne(''vue'', ''factures'', %L, ''{}''::jsonb)', 'a' || chr(9) || 'b'), 'preference_cle_invalide');
  perform pg_temp.doit_echouer(format('select public.retirer_preference_personne(''vue'', ''factures'', %L)', v_long), 'preference_cle_invalide');
  -- 64 caractères : accepté (la limite est incluse)
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', v_ok, v_ok, '{}'::jsonb), true, 'P8.8 : 64 caractères est accepté');
  -- pour « colonnes », la clé est toujours « defaut »
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''colonnes'', ''factures'', ''autre'', ''{}''::jsonb)', 'preference_cle_colonnes');
  -- contenu : liste, nombre, texte, null JSON ; puis NULL SQL
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''[]''::jsonb)', 'preference_contenu_pas_objet');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''[{"a": 1}]''::jsonb)', 'preference_contenu_pas_objet');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''5''::jsonb)', 'preference_contenu_pas_objet');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''"du texte"''::jsonb)', 'preference_contenu_pas_objet');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''null''::jsonb)', 'preference_contenu_pas_objet');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''true''::jsonb)', 'preference_contenu_pas_objet');
  -- paramètres NULL (SQL) : chacun est refusé avec un texte clair, p_type_liste compris, y compris pour lister et retirer
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(null::text, ''factures'', ''x'', ''{}''::jsonb)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', null::text, ''x'', ''{}''::jsonb)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', null::text, ''{}''::jsonb)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', null::jsonb)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.retirer_preference_personne(null::text, ''factures'', ''x'')', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.retirer_preference_personne(''vue'', null::text, ''x'')', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select public.retirer_preference_personne(''vue'', ''factures'', null::text)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select * from public.lister_preferences_personnes(null::text)', 'preference_parametre_vide');
  perform pg_temp.doit_echouer('select * from public.lister_preferences_personnes(null::text)', 'MESSAGE:obligatoire');
  -- contenu trop gros : 4 000 caractères (écrit en texte) acceptés, 4 001 refusés
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', 'factures', 'limite', jsonb_build_object('a', repeat('z', 4000 - char_length(jsonb_build_object('a', '')::text)))), true, 'P8.8 : 4 000 caractères sont acceptés');
  perform pg_temp.egal((select char_length(l.contenu::text) from public.lister_preferences_personnes('factures') l where l.cle = 'limite'), 4000, 'P8.8 : le contenu de 4 000 caractères est rendu en entier');
  perform pg_temp.doit_echouer(format('select public.enregistrer_preference_personne(''vue'', ''factures'', ''trop'', %L::jsonb)', jsonb_build_object('a', repeat('z', 4001 - char_length(jsonb_build_object('a', '')::text)))::text), 'preference_contenu_trop_gros');
  perform pg_temp.egal((select count(*)::int from public.lister_preferences_personnes('factures') l where l.cle = 'trop'), 0, 'P8.8 : le contenu refusé n''a rien laissé');
  -- un texte avec du code est rangé et rendu comme du TEXTE, jamais interprété
  v_x := '<script>alert(1)</script>';
  perform pg_temp.egal(public.enregistrer_preference_personne('vue', 'factures', v_x, jsonb_build_object('nom', v_x, 'sql', '''; drop table preferences_personnes; --')), true, 'P8.8 : un texte avec du code est rangé');
  perform pg_temp.egal((select l.cle from public.lister_preferences_personnes('factures') l where l.cle = v_x), v_x, 'P8.8 : la clé est rendue telle quelle, comme du texte');
  perform pg_temp.egal((select l.contenu ->> 'nom' from public.lister_preferences_personnes('factures') l where l.cle = v_x), v_x, 'P8.8 : le contenu est rendu tel quel, comme du texte');
  perform pg_temp.egal(to_regclass('public.preferences_personnes') is not null, true, 'P8.8 : la table existe toujours');
end $$;
reset role;

-- ------------------------------------------------------------------ P8.9 : DROITS (chaque droit donné ET chaque refus)
do $$
declare v_r text; v_col text; v_p text; v_f text;
begin
  -- porte : lecture et ajout ; mise à jour de la SEULE colonne archive_le ; ni suppression ni autre chose.
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'SELECT'), true, 'P8.9 : porte lit la table');
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'INSERT'), true, 'P8.9 : porte ajoute dans la table');
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'UPDATE'), false, 'P8.9 : porte n''a PAS le droit de mise à jour sur la table entière');
  perform pg_temp.egal(has_column_privilege('porte', 'public.preferences_personnes', 'archive_le', 'UPDATE'), true, 'P8.9 : porte met à jour la colonne archive_le');
  for v_col in select a.attname from pg_attribute a where a.attrelid = 'public.preferences_personnes'::regclass and a.attnum > 0 and not a.attisdropped and a.attname <> 'archive_le' loop
    perform pg_temp.egal(has_column_privilege('porte', 'public.preferences_personnes', v_col, 'UPDATE'), false, 'P8.9 : porte ne met PAS à jour la colonne ' || v_col);
  end loop;
  foreach v_p in array array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', v_p), false, 'P8.9 : porte n''a pas le droit ' || v_p);
  end loop;
  -- les trois autres rôles : AUCUN droit sur la table, ni sur une colonne, ni sur les fonctions
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
      perform pg_temp.egal(has_any_column_privilege(v_r, 'public.preferences_personnes', v_p), false, 'P8.9 : ' || v_r || ' n''a aucun droit ' || v_p || ' (même par colonne)');
    end loop;
    foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      perform pg_temp.egal(has_table_privilege(v_r, 'public.preferences_personnes', v_p), false, 'P8.9 : ' || v_r || ' n''a pas le droit ' || v_p || ' sur la table');
    end loop;
  end loop;
  foreach v_f in array array['public.lister_preferences_personnes(text)', 'public.enregistrer_preference_personne(text, text, text, jsonb)', 'public.retirer_preference_personne(text, text, text)',
                              'public.preference_personne_acces()', 'public.preference_personne_verifier(text, text, text)'] loop
    perform pg_temp.egal(has_function_privilege('porte', v_f, 'EXECUTE'), true, 'P8.9 : porte exécute ' || v_f);
    foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f, 'EXECUTE'), false, 'P8.9 : ' || v_r || ' n''exécute pas ' || v_f);
    end loop;
    perform pg_temp.egal(has_function_privilege('public', v_f, 'EXECUTE'), false, 'P8.9 : personne d''autre n''exécute ' || v_f);
  end loop;
  -- le rôle de la PR 7b, s'il existe : rien non plus
  if exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    perform pg_temp.egal(has_any_column_privilege('robot_lecture', 'public.preferences_personnes', 'SELECT'), false, 'P8.9 : robot_lecture n''a aucun droit sur la table');
  end if;
end $$;

-- Les refus VÉCUS (permission denied), pour porte puis pour chacun des trois autres rôles.
set role porte;
select pg_temp.devant_l_ecran('espace-a', 'personne1@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer('update public.preferences_personnes set contenu = ''{}''::jsonb', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.preferences_personnes set cle = ''z''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.preferences_personnes set utilisateur = ''personne2@exemple.test''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.preferences_personnes set espace_id = ''espace-b''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.preferences_personnes set genre = ''vue''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.preferences_personnes', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('truncate public.preferences_personnes', 'MESSAGE:permission denied');
  -- Les droits donnés marchent bel et bien : porte lit la table (son espace).
  perform pg_temp.egal((select count(*)::int from public.preferences_personnes p where p.espace_id = 'espace-a' and p.archive_le is null) > 0, true, 'P8.9 : porte lit la table (son espace)');
end $$;
reset role;
do $$
declare v_r text;
begin
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    execute format('set role %I', v_r);
    perform pg_temp.entrer('espace-a', 'personne1@exemple.test');
    perform set_config('app.par_ou', 'ecran', false);
    perform pg_temp.doit_echouer('select count(*) from public.preferences_personnes', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('insert into public.preferences_personnes (utilisateur, genre, type_liste, cle, contenu) values (''personne1@exemple.test'', ''vue'', ''factures'', ''x'', ''{}'')', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('update public.preferences_personnes set archive_le = now()', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('delete from public.preferences_personnes', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('select * from public.lister_preferences_personnes(''factures'')', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('select public.enregistrer_preference_personne(''vue'', ''factures'', ''x'', ''{}''::jsonb)', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('select public.retirer_preference_personne(''vue'', ''factures'', ''x'')', 'MESSAGE:permission denied');
    execute 'reset role';
  end loop;
end $$;
reset role;

-- ------------------------------------------------------------------ P8.11 : rejeu (deux fois de suite) sans erreur, sans doublon, sans rien perdre
create temp table repere_61 as
select (select count(*) from public.preferences_personnes) as lignes,
       (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'preferences_personnes') as index_n,
       (select count(*) from pg_constraint where conrelid = 'public.preferences_personnes'::regclass) as contraintes,
       (select count(*) from pg_policy where polrelid = 'public.preferences_personnes'::regclass) as politiques,
       (select count(*) from pg_trigger where tgrelid = 'public.preferences_personnes'::regclass and not tgisinternal) as declencheurs,
       (select count(*) from pg_temp.registre() r where r.nom_table = 'preferences_personnes') as registre,
       (select count(*) from pg_temp.mode_champs() m where m.objet = 'preferences_personnes') as champs,
       (select count(*) from pg_temp.mode_objets() o where o.objet = 'preferences_personnes') as objets,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '%preference%') as fonctions;
grant select on repere_61 to public;
\ir ../migrations/059_preferences_personnes.sql
\ir ../migrations/059_preferences_personnes.sql
select pg_temp.entrer('espace-a', 'migration');
do $$
declare r record;
begin
  select * into r from repere_61;
  perform pg_temp.egal((select count(*) from public.preferences_personnes), r.lignes, 'P8.11 : le rejeu ne perd, ne change et n''ajoute aucune ligne');
  perform pg_temp.egal((select count(*) from pg_indexes where schemaname = 'public' and tablename = 'preferences_personnes'), r.index_n, 'P8.11 : pas d''index en double');
  perform pg_temp.egal((select count(*) from pg_constraint where conrelid = 'public.preferences_personnes'::regclass), r.contraintes, 'P8.11 : pas de contrainte en double');
  perform pg_temp.egal((select count(*) from pg_policy where polrelid = 'public.preferences_personnes'::regclass), r.politiques, 'P8.11 : toujours UNE politique');
  perform pg_temp.egal((select count(*) from pg_trigger where tgrelid = 'public.preferences_personnes'::regclass and not tgisinternal), r.declencheurs, 'P8.11 : pas de déclencheur en double');
  perform pg_temp.egal((select count(*) from pg_temp.registre() x where x.nom_table = 'preferences_personnes'), r.registre, 'P8.11 : une seule ligne de registre');
  perform pg_temp.egal((select count(*) from pg_temp.mode_champs() m where m.objet = 'preferences_personnes'), r.champs, 'P8.11 : pas de ligne de mode d''emploi en double (colonnes)');
  perform pg_temp.egal((select count(*) from pg_temp.mode_objets() o where o.objet = 'preferences_personnes'), r.objets, 'P8.11 : pas de ligne de mode d''emploi en double (objet)');
  perform pg_temp.egal((select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '%preference%'), r.fonctions, 'P8.11 : pas de fonction en double');
  -- Après le rejeu, les droits sont les mêmes (porte : lecture, ajout, archive_le ; les trois autres : rien).
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'UPDATE'), false, 'P8.11 : après le rejeu, porte n''a toujours pas la mise à jour de toute la table');
  perform pg_temp.egal(has_column_privilege('porte', 'public.preferences_personnes', 'archive_le', 'UPDATE'), true, 'P8.11 : après le rejeu, porte garde archive_le');
  perform pg_temp.egal(has_any_column_privilege('robot_reflets', 'public.preferences_personnes', 'SELECT'), false, 'P8.11 : après le rejeu, robot_reflets n''a rien');
  perform pg_temp.egal(has_any_column_privilege('indicateurs', 'public.preferences_personnes', 'SELECT'), false, 'P8.11 : après le rejeu, indicateurs n''a rien');
end $$;
select pg_temp.entrer('', '');
