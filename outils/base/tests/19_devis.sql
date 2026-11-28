-- 19 : les devis du futur Devis 0.2.0 (migration 017). Données INVENTÉES (marques MARQA / MARQB, « PR6 »).
-- D1 : structure et droits (six tables « source » ; porte écrit, robot_reflets et indicateurs lisent seulement, état APRÈS le 2e
--      passage des migrations ; fonctions exécutables ; mode d'emploi : « + » et les 13 cas « non » ; déclencheurs ; aucun security definer).
-- D2 : le brouillon (naissance, sections et lignes, gardes de forme, plusieurs devis sur un chantier, un seul brouillon vivant par racine).
-- D3 : le numéro (001, 002, TEST-001, 999 puis 1000, aucune finalisation refusée ne prend de numéro, version 2 = numéro de la racine).
-- D4 : les compteurs (ne reculent jamais, ni global ni test ; genre figé ; un seul par genre et par espace).
-- D5 : le gel et les transitions (contenu figé après la finalisation ; permis : test, destinataires, copie, chantier, archivage).
-- D6 : la photo et le PDF (photo obligatoire à la validation, posée par la base, ajout seul ; PDF d'un devis finalisé seulement).
-- D8 : le cloisonnement entre les espaces A et B, sous les trois rôles.
-- D9 : pas de suppression, journal, par_ou et cree_par remplis par la base.
-- (D7 : vraie simultanéité dans tester-devisbase.mjs, S17.60 et suivants ; D10 : rejeu, essai « 017 seule » ; D11 : test 14.)
-- Piège (relecture Fable) : psql valide chaque instruction et la photo est contrôlée à la VALIDATION : chaque finalisation réussie
-- porte sa photo dans la même instruction (pg_temp.finaliser, ou un bloc « do »).
\ir aides.inc

-- D1 : les droits et la structure, après le 2e passage des migrations (tester.js les joue deux fois : 007 passe après 017).
do $$
declare r text; d text; t text; f text; v text := '';
  v_tables text[] := array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'];
begin
  foreach t in array v_tables loop
    foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
      foreach d in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
        if has_table_privilege(r, 'public.' || t, d) is distinct from (d = 'SELECT' or (r = 'porte' and d in ('INSERT', 'UPDATE'))) then
          v := v || format(' %s:%s/%s', t, r, d);
        end if;
      end loop;
    end loop;
    perform pg_temp.egal((select nature from public.registre_tables where nom_table = t), 'source', 'D1 : registre de ' || t);
  end loop;
  if v <> '' then raise exception 'D1 : droits faux :%', v; end if;
  foreach f in array array['liste_types_ligne_devis()', 'devis_regles()', 'devis_photo_presente()', 'devis_contenu_regles()',
                           'devis_figes_regles()', 'devis_pdf_regles()', 'devis_compteurs_regles()'] loop
    foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
      if not has_function_privilege(r, ('public.' || f)::regprocedure, 'execute') then
        raise exception 'D1 : % ne peut pas lancer %', r, f;
      end if;
    end loop;
  end loop;
  perform pg_temp.egal((select string_agg(objet || '=' || creer, ',' order by objet) from public.mode_emploi_objets where objet = any (v_tables)),
    'devis=true,devis_compteurs=false,devis_figes=false,devis_lignes=true,devis_pdf=false,devis_sections=true', 'D1 : « + » au mode d''emploi');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where modifiable = 'non' and ecrit_a_la_main
                          and char_length(phrase_cadenas) >= 10 and (objet, champ) in (
      ('devis', 'numero'), ('devis', 'statut'), ('devis', 'version'), ('devis', 'racine_id'), ('devis', 'finalise_le'), ('devis', 'envoye_le'),
      ('devis', 'accepte_le'), ('devis', 'refuse_le'), ('devis', 'remplace_le'), ('devis_compteurs', 'genre'), ('devis_sections', 'devis_id'),
      ('devis_lignes', 'devis_id'), ('devis_pdf', 'devis_id'))), 13, 'D1 : les 13 cas particuliers du mode d''emploi à « non »');
  perform pg_temp.egal((select string_agg(c.relname || '.' || g.tgname, ',' order by c.relname, g.tgname) from pg_trigger g join pg_class c on c.oid = g.tgrelid
                          where c.relname = any (v_tables) and g.tgname ~ '^(ac_|ad_)|ajout_seul'),
    'devis.ac_devis_regles,devis.ad_devis_photo_presente,devis_compteurs.ac_devis_compteurs_regles,devis_figes.ac_devis_figes_regles,'
    'devis_figes.devis_figes_ajout_seul,devis_lignes.ac_devis_contenu_regles,devis_pdf.ac_devis_pdf_regles,devis_sections.ac_devis_contenu_regles',
    'D1 : les déclencheurs');
  perform pg_temp.egal((select tgdeferrable and tginitdeferred and tgconstraint <> 0 from pg_trigger where tgname = 'ad_devis_photo_presente'), true,
                       'D1 : contrôle de la photo différé');
  perform pg_temp.egal((select p.proname from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgname = 'devis_figes_ajout_seul'), 'ajout_seul'::name,
                       'D1 : ajout seul de la photo par la fonction de 001');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'D1 : aucun security definer');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = any (v_tables)
                          and column_name in ('rang', 'ouvrage', 'travaux', 'artisan')), 0, 'D1 : ni « rang » ni nom propre au BTP (règle du 28/11, chantier_id seul permis)');
  perform pg_temp.egal((select data_type from information_schema.columns where table_schema = 'public' and table_name = 'devis_lignes'
                          and column_name = 'composition'), 'jsonb', 'D1 : la composition figée d''une ligne (nom générique)');
end $$;

-- La voie de la porte (D9 : par_ou est rempli d'après ce réglage, jamais d'après la requête).
select set_config('app.par_ou', 'ecran', false);

-- Aides du test. nouveau_devis : un brouillon avec une section et une ligne. finaliser : la finalisation ET la photo (même transaction).
create or replace function pg_temp.nouveau_devis(p_nom text, p_test boolean default false) returns uuid language plpgsql as $$
declare v_d uuid; v_s uuid;
begin
  insert into public.devis (nom, test) values (p_nom, p_test) returning id into v_d;
  insert into public.devis_sections (devis_id, titre) values (v_d, 'Section ' || p_nom) returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type, unite, quantite, prix_achat, libelle)
  values (v_d, v_s, 'fourniture', 'u', 1, 10, 'Ligne ' || p_nom);
  return v_d;
end $$;
create or replace function pg_temp.finaliser(p_id uuid) returns text language plpgsql as $$
declare v_num text;
begin
  update public.devis set statut = 'en_attente_envoi', total_ht = 100, total_tva = 20, total_ttc = 120 where id = p_id returning numero into v_num;
  insert into public.devis_figes (devis_id, photo) values (p_id, jsonb_build_object('essai', 'PR6'));
  return v_num;
end $$;
-- Le jour de la finalisation, heure de Paris (jamais l'horloge du test : passage de minuit).
create or replace function pg_temp.jour(p_id uuid) returns text language sql as $$
  select to_char((finalise_le at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') from public.devis where id = p_id
$$;
create or replace function pg_temp.compteur(p_genre text) returns int language sql as $$
  select coalesce((select valeur from public.devis_compteurs where genre = p_genre), 0)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
-- D8 : l'espace B d'abord (un devis finalisé MARQB, sa photo, son PDF, son compteur ; un article, une famille, un chantier).
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400001');
grant select on ids_b to public;
do $$
declare v_d uuid; v_f uuid; v_a uuid;
begin
  v_d := pg_temp.nouveau_devis('Devis PR6 MARQB');
  update public.devis set chantier_id = (select chantier_id from ids_b) where id = v_d;
  perform pg_temp.egal(pg_temp.finaliser(v_d), 'DEV-' || pg_temp.jour(v_d) || '-001', 'D8 : le premier numéro de B');
  insert into public.devis_pdf (devis_id) values (v_d);
  insert into public.familles_articles (nom, type) values ('Famille PR6 MARQB', 'fourniture') returning id into v_f;
  insert into public.articles_vente (libelle, unite, prix_achat, famille_id) values ('Article PR6 MARQB', 'u', 10, v_f) returning id into v_a;
  create temp table xb as select v_d as devis_id, (select id from public.devis_sections where devis_id = v_d) as section_id,
    (select id from public.devis_lignes where devis_id = v_d) as ligne_id, v_a as article_id, v_f as famille_id,
    (select chantier_id from ids_b) as chantier_id;
end $$;
grant select on xb to public;

-- L'espace A (peupler laisse la séance dans l'espace A, pour alice-marqa).
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7200001');
grant select on ids_a to public;
create temp table x (cle text primary key, id uuid);
grant select, insert on x to public;

-- D2 : le brouillon.
do $$
declare v_d uuid; v_d2 uuid; v_s uuid; v_l uuid; v_s2 uuid; v_r record; v_ch uuid := (select chantier_id from ids_a);
begin
  v_d := pg_temp.nouveau_devis('Devis PR6 D2 MARQA');
  select * into v_r from public.devis where id = v_d;
  perform pg_temp.egal(v_r.statut, 'brouillon', 'D2 : né brouillon');
  perform pg_temp.egal(v_r.racine_id, v_d, 'D2 : la racine de la version 1, c''est elle');
  perform pg_temp.egal(v_r.version, 1, 'D2 : version 1');
  perform pg_temp.egal(v_r.numero, null::text, 'D2 : pas de numéro');
  -- Né avec un autre statut, un numéro ou une date : refusé.
  perform pg_temp.doit_echouer('insert into public.devis (nom, statut) values (''PR6'', ''envoye'')', 'devis_nait_brouillon');
  perform pg_temp.doit_echouer('insert into public.devis (nom, statut) values (''PR6'', ''en_attente_envoi'')', 'devis_nait_brouillon');
  perform pg_temp.doit_echouer('insert into public.devis (nom, numero) values (''PR6'', ''DEV-2026-01-01-001'')', 'numero_par_la_base');
  perform pg_temp.doit_echouer('insert into public.devis (nom, finalise_le) values (''PR6'', now())', 'date_par_la_base');
  perform pg_temp.doit_echouer('insert into public.devis (nom, envoye_le) values (''PR6'', now())', 'date_par_la_base');
  perform pg_temp.doit_echouer('insert into public.devis (nom, version) values (''PR6'', 2)', 'version_sans_racine');
  -- Sections et lignes s'ajoutent et se modifient.
  select id into v_s from public.devis_sections where devis_id = v_d;
  select id into v_l from public.devis_lignes where devis_id = v_d;
  update public.devis_sections set titre = 'Gros œuvre PR6', niveau = 2, marge = -5 where id = v_s;
  update public.devis_lignes set quantite = -2.125, prix_achat = -3.50, marge = -10, libelle = 'Remise PR6' where id = v_l;
  insert into public.devis_lignes (devis_id, section_id, type, libelle) values (v_d, v_s, 'texte', 'Texte PR6');
  insert into public.devis_lignes (devis_id, section_id, type) values (v_d, v_s, 'saut');
  insert into public.devis_lignes (devis_id, section_id, type, unite, libelle) values (v_d, v_s, 'libre', 'h', 'Ligne libre PR6');
  insert into public.devis_lignes (devis_id, section_id, unite, libelle) values (v_d, v_s, 'u', 'Non classée PR6');
  perform pg_temp.egal((select count(*)::int from public.devis_lignes where devis_id = v_d), 5, 'D2 : cinq lignes');
  -- Une ligne dont la section est d'un autre devis : refusée par la clé.
  v_d2 := pg_temp.nouveau_devis('Devis PR6 D2 bis MARQA');
  select id into v_s2 from public.devis_sections where devis_id = v_d2;
  perform pg_temp.doit_echouer(format('insert into public.devis_lignes (devis_id, section_id, libelle) values (%L, %L, ''x'')', v_d, v_s2),
                               'MESSAGE:devis_lignes_section_fk');
  -- Les gardes de forme.
  perform pg_temp.doit_echouer(format('update public.devis_lignes set unite = ''brouette'' where id = %L', v_l), 'MESSAGE:devis_lignes_unite_liste');
  perform pg_temp.doit_echouer(format('update public.devis_lignes set type = ''bidon'' where id = %L', v_l), 'MESSAGE:devis_lignes_type_liste');
  perform pg_temp.doit_echouer(format('update public.devis_lignes set quantite = 1.2345 where id = %L', v_l), 'MESSAGE:devis_lignes_quantite_check');
  perform pg_temp.doit_echouer(format('update public.devis_lignes set taux_tva = 101 where id = %L', v_l), 'MESSAGE:devis_lignes_taux_tva_check');
  perform pg_temp.doit_echouer(format('update public.devis set taux_tva_defaut = 101 where id = %L', v_d), 'MESSAGE:devis_taux_tva_check');
  perform pg_temp.doit_echouer(format('update public.devis set remise_valeur = 5 where id = %L', v_d), 'MESSAGE:devis_remise_coherente');
  perform pg_temp.doit_echouer(format('update public.devis set remise_type = ''cadeau'', remise_valeur = 5 where id = %L', v_d), 'MESSAGE:devis_remise_type_liste');
  perform pg_temp.doit_echouer(format('update public.devis set destinataires = ''{}'' where id = %L', v_d), 'MESSAGE:devis_destinataires_check');
  perform pg_temp.doit_echouer(format('update public.devis set destinataires = (select jsonb_agg(''c'' || i || ''@exemple.test'') from generate_series(1, 11) i) where id = %L', v_d),
                               'MESSAGE:devis_destinataires_check');
  perform pg_temp.doit_echouer(format('update public.devis set client_personne_id = ''personnes/x'' where id = %L', v_d), 'MESSAGE:devis_client_personne_check');
  -- Ce qui est permis dans un brouillon.
  update public.devis set remise_type = 'pourcentage', remise_valeur = 10, marge = -20, test = true,
    destinataires = (select jsonb_agg('c' || i || '@exemple.test') from generate_series(1, 10) i),
    client_personne_id = 'pers-PR6', client_organisation_id = 'org-PR6', objet = 'Salle de bain PR6',
    complements = '{"texteLibre": "PR6"}' where id = v_d;
  -- Deux devis sur le même chantier : acceptés (un chantier, plusieurs devis).
  update public.devis set chantier_id = v_ch where id in (v_d, v_d2);
  perform pg_temp.egal((select count(*)::int from public.devis where chantier_id = v_ch), 2, 'D2 : deux devis sur le même chantier');
  insert into x values ('d2', v_d), ('d2bis', v_d2);
end $$;

-- D3 : les numéros. Une finalisation par instruction, avec sa photo (pg_temp.finaliser).
do $$
declare d1 uuid; d2 uuid; t1 uuid; d3 uuid; d4 uuid; v_n text;
begin
  perform pg_temp.egal(pg_temp.compteur('global'), 0, 'D3 : aucun compteur avant la 1re finalisation');
  d1 := pg_temp.nouveau_devis('Devis PR6 D3-1 MARQA');
  d2 := pg_temp.nouveau_devis('Devis PR6 D3-2 MARQA');
  perform pg_temp.egal(pg_temp.finaliser(d1), 'DEV-' || pg_temp.jour(d1) || '-001', 'D3 : la 1re finalisation de l''espace donne 001');
  perform pg_temp.egal(pg_temp.finaliser(d2), 'DEV-' || pg_temp.jour(d2) || '-002', 'D3 : la 2e donne 002');
  perform pg_temp.egal((select finalise_le is not null and statut = 'en_attente_envoi' from public.devis where id = d1), true, 'D3 : finalise_le posée');
  -- Un devis d'essai : TEST-001, et « global » ne bouge pas.
  t1 := pg_temp.nouveau_devis('Devis PR6 essai MARQA', true);
  perform pg_temp.egal(pg_temp.finaliser(t1), 'TEST-001', 'D3 : un devis d''essai donne TEST-001');
  perform pg_temp.egal(pg_temp.compteur('global'), 2, 'D3 : global ne bouge pas avec un essai');
  -- 999 puis 1000 (piège lpad).
  update public.devis_compteurs set valeur = 998 where genre = 'global';
  d3 := pg_temp.nouveau_devis('Devis PR6 D3-3 MARQA');
  d4 := pg_temp.nouveau_devis('Devis PR6 D3-4 MARQA');
  perform pg_temp.egal(pg_temp.finaliser(d3), 'DEV-' || pg_temp.jour(d3) || '-999', 'D3 : 999');
  perform pg_temp.egal(pg_temp.finaliser(d4), 'DEV-' || pg_temp.jour(d4) || '-1000', 'D3 : 1000 (et non 100)');
  insert into x values ('d3_1', d1), ('d3_2', d2), ('t1', t1), ('d3_4', d4);
end $$;

-- D3 : une finalisation refusée ne prend AUCUN numéro (compteur inchangé, devis toujours brouillon).
do $$
declare v_vide uuid; v_s uuid; v_tot uuid; v_arch uuid;
begin
  -- Sans ligne utile : une ligne retirée et un saut de page ne comptent pas.
  insert into public.devis (nom) values ('Devis PR6 vide MARQA') returning id into v_vide;
  insert into public.devis_sections (devis_id) values (v_vide) returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type) values (v_vide, v_s, 'saut');
  insert into public.devis_lignes (devis_id, section_id, type, unite, libelle, actif) values (v_vide, v_s, 'fourniture', 'u', 'Retirée PR6', false);
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''en_attente_envoi'', total_ht = 1, total_tva = 0, total_ttc = 1 where id = %L', v_vide),
                               'devis_sans_ligne');
  v_tot := pg_temp.nouveau_devis('Devis PR6 sans totaux MARQA');
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''en_attente_envoi'', total_ht = 1, total_tva = 0 where id = %L', v_tot), 'devis_sans_totaux');
  v_arch := pg_temp.nouveau_devis('Devis PR6 archivé MARQA');
  update public.devis set archive_le = now(), archive_motif = 'supprimee' where id = v_arch;
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''en_attente_envoi'', total_ht = 1, total_tva = 0, total_ttc = 1 where id = %L', v_arch),
                               'devis_archive');
  perform pg_temp.egal(pg_temp.compteur('global'), 1000, 'D3 : aucune finalisation refusée n''a pris de numéro');
  perform pg_temp.egal((select count(*)::int from public.devis where id in (v_vide, v_tot, v_arch) and statut = 'brouillon' and numero is null), 3,
                       'D3 : les devis refusés restent brouillons sans numéro');
  -- Écritures directes refusées (sur un brouillon : c'est la règle, pas le gel).
  perform pg_temp.doit_echouer(format('update public.devis set numero = ''DEV-2026-01-01-777'' where id = %L', v_tot), 'numero_par_la_base');
  perform pg_temp.doit_echouer(format('update public.devis set finalise_le = now() where id = %L', v_tot), 'date_par_la_base');
  perform pg_temp.doit_echouer(format('update public.devis set version = 2 where id = %L', v_tot), 'version_figee');
  perform pg_temp.doit_echouer(format('update public.devis set racine_id = %L where id = %L', (select id from x where cle = 'd3_1'), v_tot), 'racine_figee');
  -- Version 2 d'une racine brouillon : racine_sans_numero.
  perform pg_temp.doit_echouer(format('insert into public.devis (racine_id, version) values (%L, 2)', v_tot), 'racine_sans_numero');
  insert into x values ('sans_totaux', v_tot);
end $$;

-- D3 : la version 2 reçoit le numéro de la racine ; sa finalisation ne touche à aucun compteur.
do $$
declare d1 uuid := (select id from x where cle = 'd3_1'); v2 uuid; v3 uuid; v_s uuid; v_num text := (select numero from public.devis where id = (select id from x where cle = 'd3_1'));
begin
  insert into public.devis (racine_id, version, nom) values (d1, 2, 'Devis PR6 D3-1 v2 MARQA') returning id into v2;
  perform pg_temp.egal((select numero || '|' || racine_id || '|' || statut from public.devis where id = v2), v_num || '|' || d1 || '|brouillon',
                       'D3 : la version 2 a le numéro de sa racine, en brouillon');
  insert into public.devis_sections (devis_id) values (v2) returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type, unite, libelle) values (v2, v_s, 'fourniture', 'u', 'Ligne v2 PR6');
  perform pg_temp.egal(pg_temp.finaliser(v2), v_num, 'D3 : la version 2 finalisée garde le numéro');
  perform pg_temp.egal(pg_temp.compteur('global') || '/' || pg_temp.compteur('test'), '1000/1', 'D3 : la version 2 ne touche à aucun compteur');
  update public.devis set statut = 'remplace' where id = d1;
  perform pg_temp.egal((select remplace_le is not null from public.devis where id = d1), true, 'D3 : remplace_le posée par la base');
  -- Version 2 d'une version 2 : refusée.
  perform pg_temp.doit_echouer(format('insert into public.devis (racine_id, version) values (%L, 3)', v2), 'racine_pas_version_1');
  -- D2 : une seule version brouillon vivante par racine.
  insert into public.devis (racine_id, version) values (d1, 3) returning id into v3;
  perform pg_temp.doit_echouer(format('insert into public.devis (racine_id, version) values (%L, 4)', d1), 'MESSAGE:devis_un_brouillon_par_racine');
  -- Le même numéro de version deux fois : refusé (après l'archivage de la 3, une autre 3 ; unicités devis_racine_version_unique et devis_numero_version_unique).
  update public.devis set archive_le = now(), archive_motif = 'supprimee' where id = v3;
  perform pg_temp.doit_echouer(format('insert into public.devis (racine_id, version) values (%L, 3)', d1), 'MESSAGE:duplicate key value violates unique constraint');
  insert into x values ('v2', v2);
end $$;

-- D4 : les compteurs ne reculent jamais (global comme test, même vers 0) ; monter est permis ; genre figé ; un seul par genre.
do $$ begin
  perform pg_temp.doit_echouer('update public.devis_compteurs set valeur = 999 where genre = ''global''', 'compteur_recule');
  update public.devis_compteurs set valeur = 5 where genre = 'test';
  perform pg_temp.doit_echouer('update public.devis_compteurs set valeur = 1 where genre = ''test''', 'compteur_recule');
  perform pg_temp.doit_echouer('update public.devis_compteurs set valeur = 0 where genre = ''test''', 'compteur_recule');
  perform pg_temp.doit_echouer('update public.devis_compteurs set genre = ''test'' where genre = ''global''', 'compteur_genre_fige');
  perform pg_temp.doit_echouer('insert into public.devis_compteurs (genre) values (''global'')', 'MESSAGE:devis_compteurs_un_par_genre');
  perform pg_temp.doit_echouer('insert into public.devis_compteurs (genre) values (''autre'')', 'MESSAGE:devis_compteurs_genre_liste');
  perform pg_temp.egal(pg_temp.compteur('global') || '/' || pg_temp.compteur('test'), '1000/5', 'D4 : les compteurs après les refus');
end $$;
-- D4 : après la montée à 5, l'essai suivant prend TEST-006 (le compteur n'est jamais remis à 0).
select pg_temp.egal(pg_temp.finaliser(pg_temp.nouveau_devis('Devis PR6 essai 2 MARQA', true)), 'TEST-006', 'D4 : essai suivant');

-- D5 : le gel et les transitions, sur un devis finalisé.
do $$
declare v_f uuid; v_ch2 uuid; c text; v_l uuid; v_s uuid; v_b uuid; v_lb uuid;
begin
  v_f := pg_temp.nouveau_devis('Devis PR6 D5 MARQA');
  perform pg_temp.finaliser(v_f);
  select id into v_l from public.devis_lignes where devis_id = v_f;
  select id into v_s from public.devis_sections where devis_id = v_f;
  -- Chaque colonne de contenu, une à une : devis_fige.
  foreach c in array array['nom = ''Autre PR6''', 'objet = ''Autre PR6''', 'marge = 5', 'taux_tva_defaut = 10', 'remise_valeur = 3',
                           'total_ht = 99', 'client_personne_id = ''autre-PR6''', 'client_nom_fige = ''Autre PR6''', 'complements = ''{"a": 1}''',
                           'expire_le = current_date', 'adresses = ''{"travaux": "Ailleurs PR6"}''', 'regime_tva = ''franchise''',
                           'acomptes = ''[{"pct": 30}]''', 'date_emission = current_date'] loop
    perform pg_temp.doit_echouer(format('update public.devis set %s where id = %L', c, v_f), 'devis_fige');
  end loop;
  -- La même valeur écrite autrement (0 → 0.00) n'est pas un changement.
  update public.devis set marge = 0.00 where id = v_f;
  -- Permis après la finalisation : test, destinataires, copie, le chantier (relier, puis changer).
  update public.devis set test = true where id = v_f;
  update public.devis set test = false, destinataires = '["client@exemple.test"]', copie = '["copie@exemple.test"]' where id = v_f;
  update public.devis set chantier_id = (select chantier_id from ids_a) where id = v_f;
  v_ch2 := public.creer_chantier('Chantier PR6 bis MARQA', null, 'Client MARQA', 'Adresse MARQA', 1000, 'en_cours', null, null, 'alice-marqa@exemple.test');
  update public.devis set chantier_id = v_ch2 where id = v_f;
  perform pg_temp.egal((select chantier_id from public.devis where id = v_f), v_ch2, 'D5 : le chantier d''un devis finalisé se change');
  perform pg_temp.doit_echouer(format('update public.devis set chantier_id = %L where id = %L', (select chantier_id from xb), v_f),
                               'MESSAGE:violates foreign key constraint');
  -- Sections et lignes d'un devis finalisé : ni ajout, ni modification, ni retrait.
  perform pg_temp.doit_echouer(format('insert into public.devis_lignes (devis_id, section_id, libelle) values (%L, %L, ''x'')', v_f, v_s), 'devis_fige');
  perform pg_temp.doit_echouer(format('update public.devis_lignes set quantite = 3 where id = %L', v_l), 'devis_fige');
  perform pg_temp.doit_echouer(format('update public.devis_lignes set actif = false where id = %L', v_l), 'devis_fige');
  perform pg_temp.doit_echouer(format('insert into public.devis_sections (devis_id) values (%L)', v_f), 'devis_fige');
  perform pg_temp.doit_echouer(format('update public.devis_sections set titre = ''x'' where id = %L', v_s), 'devis_fige');
  perform pg_temp.doit_echouer(format('update public.devis_sections set actif = false where id = %L', v_s), 'devis_fige');
  -- Une ligne ou une section ne change pas de devis (essayé sur deux brouillons).
  v_b := (select id from x where cle = 'd2bis');
  select id into v_lb from public.devis_lignes where devis_id = v_b;
  perform pg_temp.doit_echouer(format('update public.devis_lignes set devis_id = %L where id = %L', (select id from x where cle = 'd2'), v_lb), 'ligne_change_de_devis');
  perform pg_temp.doit_echouer(format('update public.devis_sections set devis_id = %L where devis_id = %L', (select id from x where cle = 'd2'), v_b), 'section_change_de_devis');
  -- Les transitions refusées.
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''envoye'' where id = %L', v_b), 'transition_interdite');   -- brouillon → envoye
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''brouillon'' where id = %L', v_f), 'transition_interdite'); -- en_attente_envoi → brouillon
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''expire'' where id = %L', v_f), 'transition_interdite');    -- statut inconnu
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''envoye'' where id = %L', (select id from x where cle = 'd3_1')), 'transition_interdite'); -- remplace → envoye
  -- Une date de transition écrite à la main : refusée.
  perform pg_temp.doit_echouer(format('update public.devis set envoye_le = now() where id = %L', v_f), 'date_par_la_base');
  -- Les transitions permises, avec la date posée par la base.
  update public.devis set statut = 'envoye' where id = v_f;
  perform pg_temp.egal((select envoye_le is not null from public.devis where id = v_f), true, 'D5 : envoye_le posée');
  update public.devis set statut = 'accepte' where id = v_f;
  perform pg_temp.egal((select accepte_le is not null from public.devis where id = v_f), true, 'D5 : accepte_le posée');
  perform pg_temp.doit_echouer(format('update public.devis set statut = ''refuse'' where id = %L', v_f), 'transition_interdite');   -- accepte → refuse
  update public.devis set statut = 'refuse' where id = (select id from x where cle = 'd3_2');                                       -- en_attente_envoi → refuse
  perform pg_temp.egal((select refuse_le is not null from public.devis where id = (select id from x where cle = 'd3_2')), true, 'D5 : refuse_le posée');
  -- L'archivage avec son motif reste permis ; le motif sans la date (ou l'inverse) est refusé.
  perform pg_temp.doit_echouer(format('update public.devis set archive_motif = ''archivee'' where id = %L', v_f), 'MESSAGE:devis_archive_motif_coherent');
  update public.devis set archive_le = now(), archive_motif = 'archivee' where id = v_f;
  perform pg_temp.egal((select archive_par from public.devis where id = v_f), 'alice-marqa@exemple.test', 'D5 : archivé par la personne');
  insert into x values ('d5', v_f);
end $$;

-- D6 : sans photo, la finalisation est refusée à la validation (le contrôle différé est rendu immédiat dans le sous-bloc).
select pg_temp.doit_echouer(format($q$update public.devis set statut = 'en_attente_envoi', total_ht = 100, total_tva = 20, total_ttc = 120 where id = %L; set constraints public.ad_devis_photo_presente immediate$q$,
                                   (select id from x where cle = 'sans_totaux')), 'devis_sans_photo');
select pg_temp.egal((select statut || '|' || coalesce(numero, 'vide') from public.devis where id = (select id from x where cle = 'sans_totaux')), 'brouillon|vide',
                    'D6 : sans photo, le devis reste brouillon sans numéro');
select pg_temp.egal(pg_temp.compteur('global'), 1001, 'D6 : sans photo, le compteur ne bouge pas (1001 = le devis du gel)');

-- D6 : la photo et le PDF.
do $$
declare v_d uuid; v_p record; v_pdf uuid;
begin
  -- La photo d'un brouillon : refusée.
  perform pg_temp.doit_echouer(format('insert into public.devis_figes (devis_id, photo) values (%L, ''{}'')', (select id from x where cle = 'sans_totaux')),
                               'photo_devis_brouillon');
  -- Une finalisation avec la photo dans la même transaction : numero, version et empreinte envoyés FAUX sont remplacés par la base.
  v_d := pg_temp.nouveau_devis('Devis PR6 D6 MARQA');
  update public.devis set statut = 'en_attente_envoi', total_ht = 100, total_tva = 20, total_ttc = 120 where id = v_d;
  insert into public.devis_figes (devis_id, numero, version, photo, emetteur, client, empreinte)
  values (v_d, 'FAUX', 9, '{"lignes": [{"libelle": "Ligne PR6"}]}', '{"nom": "Entreprise PR6"}', '{"nom": "Client PR6"}', 'faux');
  select f.*, d.numero as numero_devis into v_p from public.devis_figes f join public.devis d on d.id = f.devis_id where f.devis_id = v_d;
  perform pg_temp.egal(v_p.numero, v_p.numero_devis, 'D6 : numéro de la photo posé par la base');
  perform pg_temp.egal(v_p.version, 1, 'D6 : version de la photo posée par la base');
  perform pg_temp.egal(v_p.empreinte, encode(sha256(convert_to(jsonb_build_object('photo', v_p.photo, 'emetteur', v_p.emetteur, 'client', v_p.client)::text, 'UTF8')), 'hex'),
                       'D6 : empreinte posée par la base');
  -- Une photo envoyée SANS numéro, version ni empreinte : acceptée (pg_temp.finaliser l'a déjà fait ; vérifié ici).
  perform pg_temp.egal((select count(*)::int from public.devis_figes f join public.devis d on d.id = f.devis_id
                          where f.devis_id = (select id from x where cle = 'd3_1') and f.numero = d.numero and f.empreinte ~ '^[0-9a-f]{64}$'), 1,
                       'D6 : photo sans numéro ni empreinte acceptée');
  -- La photo ne se modifie pas ; une 2e photo du même devis est refusée.
  perform pg_temp.doit_echouer(format('update public.devis_figes set photo = ''{}'' where devis_id = %L', v_d), 'ajout_seul');
  perform pg_temp.doit_echouer(format('insert into public.devis_figes (devis_id, photo) values (%L, ''{}'')', v_d), 'MESSAGE:devis_figes_un_par_devis');
  -- Le PDF : pas pour un brouillon ; pour un devis finalisé, demande → en_cours → ok.
  perform pg_temp.doit_echouer(format('insert into public.devis_pdf (devis_id) values (%L)', (select id from x where cle = 'sans_totaux')), 'pdf_devis_brouillon');
  insert into public.devis_pdf (devis_id) values (v_d) returning id into v_pdf;
  perform pg_temp.egal((select etat || '|' || tentatives from public.devis_pdf where id = v_pdf), 'demande|0', 'D6 : PDF demandé');
  update public.devis_pdf set etat = 'en_cours', tentatives = tentatives + 1 where id = v_pdf;
  update public.devis_pdf set etat = 'ok', chemin = 'devis/PR6.pdf', empreinte = repeat('a', 64), taille_octets = 1234, fait_le = now() where id = v_pdf;
  perform pg_temp.egal((select etat || '|' || tentatives from public.devis_pdf where id = v_pdf), 'ok|1', 'D6 : PDF prêt, une tentative');
  perform pg_temp.doit_echouer(format('update public.devis_pdf set etat = ''perdu'' where id = %L', v_pdf), 'MESSAGE:devis_pdf_etat_liste');
  perform pg_temp.doit_echouer(format('insert into public.devis_pdf (devis_id) values (%L)', v_d), 'MESSAGE:devis_pdf_un_par_devis');
  perform pg_temp.doit_echouer(format('update public.devis_pdf set devis_id = %L where id = %L', (select id from x where cle = 'd3_1'), v_pdf), 'pdf_change_de_devis');
  insert into x values ('d6', v_d), ('pdf', v_pdf);
end $$;

-- D8 : depuis A, rien de B ne se lie ni ne se modifie.
do $$
declare v_d uuid := (select id from x where cle = 'd2'); v_s uuid; v_n int;
begin
  select id into v_s from public.devis_sections where devis_id = v_d;
  perform pg_temp.doit_echouer(format('insert into public.devis (racine_id, version) values (%L, 2)', (select devis_id from xb)), 'MESSAGE:violates foreign key constraint "devis_racine_fk"');
  perform pg_temp.doit_echouer(format('update public.devis set chantier_id = %L where id = %L', (select chantier_id from xb), v_d), 'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.devis_lignes (devis_id, section_id, article_id) values (%L, %L, %L)', v_d, v_s, (select article_id from xb)),
                               'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.devis_lignes (devis_id, section_id, famille_id) values (%L, %L, %L)', v_d, v_s, (select famille_id from xb)),
                               'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.devis_lignes (devis_id, section_id) values (%L, %L)', v_d, (select section_id from xb)),
                               'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.devis_sections (devis_id) values (%L)', (select devis_id from xb)), 'MESSAGE:violates foreign key constraint');
  -- Photo ou PDF d'un devis de B : la base ne le voit pas, ne pose rien ; la clé refuse (numero et version envoyés : sinon « not null » répond).
  perform pg_temp.doit_echouer(format('insert into public.devis_figes (devis_id, numero, version, photo) values (%L, ''x'', 1, ''{}'')', (select devis_id from xb)),
                               'MESSAGE:violates foreign key constraint');
  perform pg_temp.doit_echouer(format('insert into public.devis_pdf (devis_id) values (%L)', (select devis_id from xb)), 'MESSAGE:violates foreign key constraint');
  update public.devis_lignes set libelle = 'Pirate PR6' where id = (select ligne_id from xb);
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0, 'D8 : ligne de B modifiée depuis A');
  update public.devis set nom = 'Pirate PR6' where id = (select devis_id from xb);
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0, 'D8 : devis de B modifié depuis A');
  perform pg_temp.doit_echouer(format('update public.devis set espace_id = ''espace-b'' where id = %L', v_d), 'espace_fige');
end $$;

-- D9 : pas de suppression (sous la porte, ce sont les droits qui refusent) ; journal ; par_ou et cree_par par la base.
do $$
declare v_d uuid := (select id from x where cle = 'd3_2'); t text;
begin
  foreach t in array array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
    perform pg_temp.doit_echouer(format('delete from public.%I', t), 'MESSAGE:permission denied');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'devis' and enregistrement_id = v_d
                          and apres ->> 'statut' = 'en_attente_envoi') >= 1, true, 'D9 : journal de la finalisation');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'devis_lignes'
                          and enregistrement_id = (select id from public.devis_lignes where devis_id = v_d)) >= 1, true, 'D9 : journal de la ligne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'devis_compteurs'
                          and enregistrement_id = (select id from public.devis_compteurs where genre = 'global')) >= 2, true, 'D9 : journal du compteur');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'devis_figes') >= 1, true, 'D9 : journal de la photo');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'devis' and enregistrement_id = v_d order by id desc limit 1),
                       'alice-marqa@exemple.test', 'D9 : qui du journal');
  update public.devis set par_ou = 'mcp', objet = 'Objet PR6' where id = (select id from x where cle = 'd2');
  perform pg_temp.egal((select par_ou || '|' || cree_par from public.devis where id = (select id from x where cle = 'd2')), 'ecran|alice-marqa@exemple.test',
                       'D9 : par_ou et cree_par remplis par la base');
  perform pg_temp.egal((select par_ou || '|' || cree_par from public.devis_figes where devis_id = v_d), 'ecran|alice-marqa@exemple.test',
                       'D9 : par_ou et cree_par de la photo');
end $$;
reset role;

-- D8 : B n'a pas bougé (lu dans l'espace B) : son devis, sa ligne, ses compteurs (les finalisations de A ne les touchent pas).
do $$ begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select nom || '|' || statut from public.devis where id = (select devis_id from xb)), 'Devis PR6 MARQB|en_attente_envoi', 'D8 : devis de B intact');
  perform pg_temp.egal((select libelle from public.devis_lignes where id = (select ligne_id from xb)), 'Ligne Devis PR6 MARQB', 'D8 : ligne de B intacte');
  perform pg_temp.egal((select string_agg(genre || '=' || valeur, ',' order by genre) from public.devis_compteurs where espace_id = 'espace-b'), 'global=1', 'D8 : compteurs de B intacts');
end $$;

-- D8 : sous les trois rôles, depuis A : aucune ligne de B, et bien les lignes de A (sinon le test ne prouverait rien).
do $$
declare v_role text; t text; v_n int;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
    foreach t in array array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
      execute format('select count(*) from public.%I x where x::text ~ ''MARQB'' or x.espace_id <> ''espace-a''', t) into v_n;
      perform pg_temp.egal(v_n, 0, format('D8 : %s, %s, rien de B', v_role, t));
      execute format('select count(*) from public.%I', t) into v_n;
      perform pg_temp.egal(v_n > 0, true, format('D8 : %s voit les lignes de A dans %s', v_role, t));
    end loop;
    execute 'reset role';
  end loop;
end $$;

-- D1 : n8n (robot_reflets) et le Pilotage (indicateurs) lisent, mais n'écrivent pas (un vrai insert, un vrai update).
do $$
declare v_role text; t text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', 'n8n');
    foreach t in array array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
      perform pg_temp.doit_echouer(format('insert into public.%I default values', t), 'MESSAGE:permission denied');
      perform pg_temp.doit_echouer(format('update public.%I set id = id', t), 'MESSAGE:permission denied');
    end loop;
    execute 'reset role';
  end loop;
end $$;

-- D9 : même le compte d'administration ne supprime pas (déclencheur du socle), comme dans 04.
do $$
declare t text;
begin
  perform pg_temp.entrer('espace-a', 'admin@exemple.test');
  foreach t in array array['devis', 'devis_sections', 'devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
    perform pg_temp.doit_echouer(format('delete from public.%I', t), 'suppression_interdite');
  end loop;
  -- truncate : seulement les tables qu'aucune clé étrangère ne vise (sinon PostgreSQL refuse avant le déclencheur, ce qui ne prouve rien).
  foreach t in array array['devis_lignes', 'devis_figes', 'devis_pdf', 'devis_compteurs'] loop
    perform pg_temp.doit_echouer(format('truncate public.%I', t), 'suppression_interdite');
  end loop;
end $$;
