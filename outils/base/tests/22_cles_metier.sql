-- 22 : les clés métier sous cadenas (migration 020, PR A17 du 28/11/2026). Données INVENTÉES (SIREN/SIRET de test valides, espaces
-- espace-a / espace-b, e-mails @exemple.test).
-- K1 : SIRET d'une agence déjà rempli → refus cle_metier_figee ; vide → se remplit une fois (puis refus).
-- K2 : article du fournisseur : fournisseur, référence, désignation, unité → refus ; les autres colonnes restent permises.
-- K3 : une migration (app.utilisateur = 'migration') jouée par le compte propriétaire peut réécrire ; sous le rôle porte, non.
-- K4 : désactiver et fusionner une agence marchent toujours (ils ne touchent pas le SIRET).
-- K5 : controle_cles_metier() ne rend que la liste « en attente » ; il voit une clé sans cadenas et une table sans clé ni raison.
-- K6 : registre complet (clé ou raison) ; cloisonnement A/B inchangé.
-- K9 (partie base) : le mode d'emploi des champs sous cadenas dit EXACTEMENT ce que dit tests/fixtures/cles-metier.json (mêmes valeurs,
--      écrites ici à la main ; le test JS tests/achats-cles-metier.test.js compare la constante de l'écran au même fichier).
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ K1 : le SIRET d'une agence
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ag uuid := (select agence_id from ids_a); v_four uuid := (select fournisseur_id from ids_a);
  v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)); v_vide uuid;
begin
  perform pg_temp.egal((select siret from public.etablissements_fournisseur where id = v_ag), v_siren || '00012', 'K1 : l''agence de départ a un SIRET');
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = %L where id = %L', v_siren || '00020', v_ag), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = null where id = %L', v_ag), 'cle_metier_figee');
  -- Le reste de l'agence se modifie toujours ; réécrire la même valeur aussi.
  update public.etablissements_fournisseur set nom_agence = 'Agence MARQA bis', ville = 'Ville MARQA bis', siret = siret where id = v_ag;
  perform pg_temp.egal((select nom_agence from public.etablissements_fournisseur where id = v_ag), 'Agence MARQA bis', 'K1 : le nom de l''agence se modifie');
  -- Une agence sans SIRET : il se remplit une fois, puis ne change plus.
  insert into public.etablissements_fournisseur (fournisseur_id, nom_agence, ville) values (v_four, 'Agence MARQA sans SIRET', 'Ville MARQA') returning id into v_vide;
  update public.etablissements_fournisseur set siret = v_siren || '00038' where id = v_vide;
  perform pg_temp.egal((select siret from public.etablissements_fournisseur where id = v_vide), v_siren || '00038', 'K1 : un SIRET vide se remplit');
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = %L where id = %L', v_siren || '00046', v_vide), 'cle_metier_figee');
  -- Le SIREN de l'entreprise : même règle, par la garde générique (avant fournisseurs_garde de 002).
  perform pg_temp.doit_echouer(format('update public.fournisseurs set siren = %L where id = %L', pg_temp.siren('7300009'), v_four), 'cle_metier_figee');
  -- Le message dit la règle, sans citer la base.
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = %L where id = %L', v_siren || '00020', v_ag),
                               'MESSAGE:Ce champ ne change plus après sa création.');
end $$;
-- n8n (rôle robot_reflets) : même refus (la règle est dans la base, pour toutes les voies).
do $$
declare v_ag uuid := (select agence_id from ids_a);
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = %L where id = %L', '00000000000000', v_ag), 'cle_metier_figee');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;
-- La colonne fautive est dans le « hint » (pour le journal du serveur).
do $$
declare v_hint text;
begin
  begin
    update public.etablissements_fournisseur set siret = '00000000000000' where id = (select agence_id from ids_a);
  exception when others then get stacked diagnostics v_hint = pg_exception_hint;
  end;
  perform pg_temp.egal(v_hint, 'etablissements_fournisseur.siret', 'K1 : la colonne est dans le hint');
end $$;

-- ------------------------------------------------------------------ K2 : l'article du fournisseur
do $$
declare v_art uuid := (select article_id from ids_a); c text;
begin
  foreach c in array array['reference', 'designation', 'unite'] loop
    perform pg_temp.doit_echouer(format('update public.articles_fournisseur set %I = coalesce(%I, '''') || ''-essai'' where id = %L', c, c, v_art), 'cle_metier_figee');
  end loop;
  perform pg_temp.doit_echouer(format('update public.articles_fournisseur set reference = null where id = %L', v_art), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.articles_fournisseur set fournisseur_id = %L where id = %L', gen_random_uuid(), v_art), 'cle_metier_figee');
  -- Les autres colonnes restent permises (archivage), et la même valeur réécrite aussi.
  update public.articles_fournisseur set designation = designation, unite = unite where id = v_art;
  update public.articles_fournisseur set archive_le = now() where id = v_art;
  perform pg_temp.egal((select archive_le is not null from public.articles_fournisseur where id = v_art), true, 'K2 : l''article s''archive');
end $$;

-- ------------------------------------------------------------------ K3 : une migration peut réécrire, jamais sous un rôle de requête
-- Sous le rôle porte, se dire « migration » ne suffit pas.
do $$
declare v_ag uuid := (select agence_id from ids_a); v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
begin
  perform set_config('app.utilisateur', 'migration', false);
  perform pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = %L where id = %L', v_siren || '00020', v_ag), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.articles_fournisseur set designation = ''x'' where id = %L', (select article_id from ids_a)), 'cle_metier_figee');
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
end $$;
reset role;
-- Le compte propriétaire (celui des migrations) avec app.utilisateur = 'migration' : permis.
select pg_temp.entrer('espace-a', 'migration');
do $$
declare v_ag uuid := (select agence_id from ids_a); v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
begin
  update public.etablissements_fournisseur set siret = v_siren || '00020' where id = v_ag;
  perform pg_temp.egal((select siret from public.etablissements_fournisseur where id = v_ag), v_siren || '00020', 'K3 : une migration réécrit le SIRET');
  update public.articles_fournisseur set designation = 'Ciment MARQA renommé par migration' where id = (select article_id from ids_a);
  perform pg_temp.egal((select designation from public.articles_fournisseur where id = (select article_id from ids_a)), 'Ciment MARQA renommé par migration',
                       'K3 : une migration réécrit la désignation');
end $$;
-- Le même compte sans « migration » : refusé (la garde vaut aussi pour le propriétaire).
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
select pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = null where id = %L', (select agence_id from ids_a)), 'cle_metier_figee');
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ K4 : désactiver et fusionner une agence
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_ag uuid := (select agence_id from ids_a); v_autre uuid; v_tierce uuid;
  v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
begin
  select a.agence_id into v_autre from public.creer_agence_et_fournisseur(v_siren || '00053', null, 'Fournisseur MARQA', 'Agence MARQA 2', 'Ville MARQA 2', 'alice-marqa@exemple.test') a;
  select a.agence_id into v_tierce from public.creer_agence_et_fournisseur(v_siren || '00061', null, 'Fournisseur MARQA', 'Agence MARQA 3', 'Ville MARQA 3', 'alice-marqa@exemple.test') a;
  perform public.fusionner_agence(v_autre, v_ag, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select fusionne_dans::text || '|' || actif::text || '|' || siret from public.etablissements_fournisseur where id = v_autre),
                       v_ag::text || '|false|' || v_siren || '00053', 'K4 : fusion faite, SIRET inchangé');
  perform public.desactiver_agence(v_tierce, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select actif::text || '|' || siret from public.etablissements_fournisseur where id = v_tierce), 'false|' || v_siren || '00061',
                       'K4 : désactivation faite, SIRET inchangé');
end $$;

-- ------------------------------------------------------------------ K6 : cloisonnement A/B inchangé
-- Depuis A, les lignes de B sont invisibles : une modification ne touche rien (0 ligne), sans refus.
do $$
declare v_n int;
begin
  update public.etablissements_fournisseur set nom_agence = 'vol' where id = (select agence_id from ids_b);
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0, 'K6 : une agence de B est invisible depuis A');
end $$;
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
select pg_temp.doit_echouer(format('update public.etablissements_fournisseur set siret = null where id = %L', (select agence_id from ids_b)), 'cle_metier_figee');
reset role;

-- ------------------------------------------------------------------ K5 et K6 : le registre et le contrôle
-- Liste « en attente » : vide depuis A40 (migration 025, 29/11/2026 : le code des chantiers est cadenassé, voir le test 27).
do $$
declare v_attente text[] := array[]::text[]; v text;
begin
  select string_agg(c.table_nom || ' (' || c.probleme || ')', ', ') into v from pg_temp.controle_cles() c where not (c.table_nom = any (v_attente));
  if v is not null then raise exception 'K5 : tables sans clé métier verrouillée ni raison : %', v; end if;
  perform pg_temp.egal((select count(*) from pg_temp.controle_cles()), 0::bigint, 'K5 : rien en attente');
  -- K6 : chaque table du registre a sa clé OU sa raison (jamais les deux), sauf la liste « en attente ».
  select string_agg(nom_table, ', ') into v from pg_temp.registre()
   where not (nom_table = any (v_attente)) and (cle_metier is null) = (raison_sans_cle_metier is null);
  if v is not null then raise exception 'K6 : registre sans clé ou sans raison (ou les deux) : %', v; end if;
  -- Les clés déclarées.
  perform pg_temp.egal((select string_agg(nom_table || ':' || array_to_string(cle_metier, '+'), ',' order by nom_table) from pg_temp.registre() where cle_metier is not null),
                       'articles_fournisseur:fournisseur_id+reference+designation+unite,chantiers:code,etablissements_fournisseur:siret,fournisseurs:siren', 'K5 : clés déclarées');
  -- La base refuse une clé ET une raison, ou une raison trop courte (050 : essai sur les lignes du registre modèle, espace modèle posé).
  perform set_config('app.espace_id', public.espace_modele(), true);
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table in ('fournisseurs', 'chantiers')), 2, 'K5 : les deux lignes du modèle sont visibles');
  perform pg_temp.doit_echouer('update public.registre_tables set raison_sans_cle_metier = ''Une raison assez longue'' where nom_table = ''fournisseurs''', null);
  perform pg_temp.doit_echouer('update public.registre_tables set raison_sans_cle_metier = ''court'' where nom_table = ''chantiers''', null);
  perform pg_temp.doit_echouer('update public.registre_tables set cle_metier = ''{}'' where nom_table = ''chantiers''', null);
end $$;
-- Le contrôle voit une clé sans cadenas (déclencheur retiré) et une table sans clé ni raison (essai annulé ensuite).
begin;
select set_config('app.espace_id', public.espace_modele(), true);   -- 050 : la ligne du registre modèle
drop trigger ac_cle_metier on public.etablissements_fournisseur;
update public.registre_tables set raison_sans_cle_metier = null where nom_table = 'journal_modifications';
do $$ begin
  perform pg_temp.egal((select string_agg(table_nom || ':' || probleme, ',' order by table_nom) from pg_temp.controle_cles()),
                       'etablissements_fournisseur:clé métier sans cadenas : siret,journal_modifications:ni clé métier ni raison écrite',
                       'K5 : le contrôle voit les manques');
end $$;
rollback;
begin;
alter table public.articles_fournisseur disable trigger ac_cle_metier;
do $$ begin
  if not exists (select 1 from pg_temp.controle_cles() where table_nom = 'articles_fournisseur') then
    raise exception 'K5 : un cadenas désactivé doit se voir';
  end if;
end $$;
rollback;
-- Les trois rôles lancent le contrôle ; le même résultat dans chaque espace (le registre est la structure, commune).
set role indicateurs;
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*) from pg_temp.controle_cles()), 0::bigint, 'K6 : indicateurs, espace B');
end $$;
reset role;
set role robot_reflets;
do $$ begin
  perform pg_temp.egal((select count(*) from pg_temp.controle_cles()), 0::bigint, 'K6 : robot_reflets');
end $$;
reset role;
do $$ begin
  if has_function_privilege('public', 'public.controle_cles_metier()', 'EXECUTE') or has_function_privilege('public', 'public.cle_metier_garde()', 'EXECUTE') then
    raise exception 'Droits : les fonctions de 020 ne doivent pas être ouvertes à tous';
  end if;
  if not has_function_privilege('porte', 'public.controle_cles_metier()', 'EXECUTE') then raise exception 'Droits : la porte lance le contrôle'; end if;
end $$;

-- ------------------------------------------------------------------ K9 (partie base) : le mode d'emploi = tests/fixtures/cles-metier.json
-- Les MÊMES valeurs que le fichier (écrites ici à la main : un test SQL ne lit pas le dépôt). Une différence = l'écran et la base ne disent
-- plus la même chose : changer les deux, et la constante CHAMPS_SOUS_CADENAS (js/modules/achatscommun/cles-metier.js).
do $$
declare v_attendu jsonb := '{
  "fournisseurs": { "siren": { "modifiable": "tant_que_vide", "phrase": "Le SIREN d''une entreprise se remplit une fois ; ensuite il ne change plus." } },
  "etablissements_fournisseur": { "siret": { "modifiable": "tant_que_vide", "phrase": "Le SIRET d''une agence se remplit une fois ; ensuite il ne change plus." } },
  "articles_fournisseur": {
    "fournisseur_id": { "modifiable": "non", "phrase": "La référence, la désignation et l''unité viennent des factures du fournisseur : elles ne se modifient pas." },
    "reference": { "modifiable": "non", "phrase": "La référence, la désignation et l''unité viennent des factures du fournisseur : elles ne se modifient pas." },
    "designation": { "modifiable": "non", "phrase": "La référence, la désignation et l''unité viennent des factures du fournisseur : elles ne se modifient pas." },
    "unite": { "modifiable": "non", "phrase": "La référence, la désignation et l''unité viennent des factures du fournisseur : elles ne se modifient pas." }
  },
  "chantiers": {
    "code": { "modifiable": "non", "phrase": "Le code d''un chantier est donné à sa création ; ensuite il ne change jamais." }
  }
}'::jsonb;
  v_trouve jsonb;
begin
  select jsonb_object_agg(objet, champs) into v_trouve from (
    select m.objet, jsonb_object_agg(m.champ, jsonb_build_object('modifiable', m.modifiable, 'phrase', m.phrase_cadenas)) as champs
      from pg_temp.mode_champs() m
     where m.archive_le is null
       and ((m.objet = 'fournisseurs' and m.champ = 'siren') or (m.objet = 'etablissements_fournisseur' and m.champ = 'siret')
            or (m.objet = 'articles_fournisseur' and m.champ in ('fournisseur_id', 'reference', 'designation', 'unite'))
            or (m.objet = 'chantiers' and m.champ = 'code'))
     group by m.objet) x;
  perform pg_temp.egal(v_trouve, v_attendu, 'K9 : le mode d''emploi des champs sous cadenas');
  -- Et chaque clé déclarée au registre est bien dite cadenassée par le mode d'emploi (jamais « oui »).
  if exists (select 1 from pg_temp.registre() t, unnest(t.cle_metier) c
              join pg_temp.mode_champs() m on m.champ = c
             where m.objet = t.nom_table and m.modifiable = 'oui') then
    raise exception 'K9 : une clé métier est dite modifiable par le mode d''emploi';
  end if;
end $$;

-- ------------------------------------------------------------------ K7 (partie base) : 020 rejouée sur une base remplie ne change rien
select pg_temp.entrer('', '');
create temp table avant_020 as
  select (select count(*) from pg_trigger where tgname = 'ac_cle_metier') as gardes,
         (select string_agg(nom_table || ':' || coalesce(array_to_string(cle_metier, '+'), '') || ':' || coalesce(raison_sans_cle_metier, ''), '|' order by nom_table) from pg_temp.registre()) as registre,
         (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from pg_temp.mode_champs() where archive_le is null) as mode;
\ir ../migrations/020_cles_metier.sql
do $$ begin
  perform pg_temp.egal((select count(*) from pg_trigger where tgname = 'ac_cle_metier'), (select gardes from avant_020), 'K7 : mêmes déclencheurs');
  perform pg_temp.egal((select string_agg(nom_table || ':' || coalesce(array_to_string(cle_metier, '+'), '') || ':' || coalesce(raison_sans_cle_metier, ''), '|' order by nom_table) from pg_temp.registre()),
                       (select registre from avant_020), 'K7 : même registre');
  perform pg_temp.egal((select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from pg_temp.mode_champs() where archive_le is null),
                       (select mode from avant_020), 'K7 : même mode d''emploi');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'ac_cle_metier'), 4, 'K7 : quatre cadenas (trois de 020, le code des chantiers de 025)');
end $$;
