-- 97 : les notes d'un article interne et l'unité de référence modifiable par une seule fonction (migration 097, PR C3-1). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- personnes alice@exemple.test et bob@exemple.test, « Tuile plate 165 MARQA »). Chaque message commence par le numéro du critère du brief C3-1 qu'il prouve (C3-1.1 à C3-1.6).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

-- Le test COMMENCE par rejouer 007 puis 097 (C3-1.5) : 007 redonne des droits à n8n et aux indicateurs sur TOUT ; 097 les reprend.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/097_notes_unite_reference.sql
\ir ../migrations/097_notes_unite_reference.sql

-- Les droits de 097, rôle par rôle (appelée après chaque rejeu).
create or replace function pg_temp.droits_097(p_quand text) returns void language plpgsql as $$
declare r text; f text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'select'), true, 'C3-1.5 (' || p_quand || ') : porte lit les notes');
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'insert'), true, 'C3-1.5 (' || p_quand || ') : porte ajoute (par la fonction)');
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'update'), false, 'C3-1.5 (' || p_quand || ') : porte ne modifie jamais une note');
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'delete'), false, 'C3-1.5 (' || p_quand || ') : porte ne supprime jamais une note');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.notes_articles_reference', 'select,insert,update,delete'), false, 'C3-1.5 (' || p_quand || ') : aucun droit pour ' || r);
  end loop;
  foreach f in array array['public.ajouter_note_article_reference(uuid, text, text, uuid)', 'public.changer_unite_reference(uuid, text, text, uuid)', 'public.unite_reference_impact(uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'C3-1.5 (' || p_quand || ') : porte exécute ' || f);
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'C3-1.5 (' || p_quand || ') : ' || r || ' n''exécute pas ' || f);
    end loop;
    perform pg_temp.egal(exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = f::regprocedure and a.grantee = 0), false, 'C3-1.5 (' || p_quand || ') : public n''exécute pas ' || f);
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction'), 1, 'C3-1.5 (' || p_quand || ') : le cadenas par fonction');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee'), 0, 'C3-1.5 (' || p_quand || ') : l''ancien cadenas retiré');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'C3-1.5 (' || p_quand || ') : aucune fonction security definer');
  perform pg_temp.egal((select modifiable || ':' || phrase_cadenas from pg_temp.mode_champs() where objet = 'articles_reference' and champ = 'unite_reference'),
    'non:L''unité de référence se change sur la fiche de l''article interne (crayon), par la personne.', 'C3-1.5 (' || p_quand || ') : mode d''emploi de l''unité');
  perform pg_temp.egal((select creer from pg_temp.mode_objets() where objet = 'notes_articles_reference'), false, 'C3-1.5 (' || p_quand || ') : pas de « + » dans un tableau de données');
end $$;
grant execute on function pg_temp.droits_097(text) to public;
select pg_temp.droits_097('après 007 puis 097 deux fois');

-- ------------------------------------------------------------------ Données (porte, une personne)
create temp table t97 (nom text primary key, id uuid, txt text);
grant select, insert, update on t97 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t97 where nom = p $$;
grant execute on function pg_temp.id(text) to public;
select set_config('app.par_ou', 'ecran', false);   -- ce que pose la porte pour l'écran
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
grant select on ids_a to public;
select pg_temp.entrer('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ C3-1.5 : le retour arrière quand la table des notes est VIDE (dans une transaction annulée)
reset role;
begin;
\ir ../scripts/097-revenir.sql
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee'), 1, 'C3-1.5 : 097-revenir remet ac_unite_figee');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction'), 0, 'C3-1.5 : 097-revenir retire le cadenas par fonction');
  perform pg_temp.egal(to_regprocedure('public.changer_unite_reference(uuid, text, text, uuid)') is null
                       and to_regprocedure('public.unite_reference_impact(uuid)') is null, true, 'C3-1.5 : 097-revenir retire les deux fonctions de l''unité');
  perform pg_temp.egal(to_regprocedure('public.ajouter_note_article_reference(uuid, text, text, uuid)') is not null
                       and not has_function_privilege('porte', 'public.ajouter_note_article_reference(uuid, text, text, uuid)', 'execute'), true,
                       'C3-1.5 : 097-revenir garde la fonction des notes, sans droit pour porte');
  perform pg_temp.egal((select phrase_cadenas from pg_temp.mode_champs() where objet = 'articles_reference' and champ = 'unite_reference'),
    'L''unité de référence se choisit à la création.', 'C3-1.5 : 097-revenir remet la phrase d''origine (modèle)');
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'select'), false, 'C3-1.5 : 097-revenir retire les droits de porte');
end $$;
rollback;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;

-- ------------------------------------------------------------------ C3-1.1 : une note
do $$
declare v_ref uuid := (select reference_id from ids_a); v_n uuid;
begin
  v_n := public.ajouter_note_article_reference(v_ref, E'  Contenu = 1 ÷ surface de la plaque.\nLargeur à confirmer.  \n', 'alice@exemple.test');
  insert into t97 values ('note1', v_n, null);
  perform pg_temp.egal((select texte from public.notes_articles_reference where id = v_n), E'Contenu = 1 ÷ surface de la plaque.\nLargeur à confirmer.', 'C3-1.1 : texte gardé, bords retirés, retour à la ligne gardé');
  perform pg_temp.egal((select cree_par from public.notes_articles_reference where id = v_n), 'alice@exemple.test', 'C3-1.1 : auteur = la personne de la requête');
  perform pg_temp.egal((select cree_le is not null and article_reference_id = v_ref and archive_le is null from public.notes_articles_reference where id = v_n), true, 'C3-1.1 : date, article, pas archivée');
  perform pg_temp.egal((select par_ou from public.notes_articles_reference where id = v_n), 'ecran', 'C3-1.1 : par où posé par la base');
  perform pg_temp.egal(public.ajouter_note_article_reference(v_ref, repeat('x', 2000), 'alice@exemple.test') is not null, true, 'C3-1.1 : 2 000 caractères acceptés');
  -- Les bords : la même liste que la porte (espaces insécables compris), jamais au milieu.
  v_n := public.ajouter_note_article_reference(v_ref, E'\u00a0 \u202fNote\u00a0insécable\u202f\n\u00a0', 'alice@exemple.test');
  perform pg_temp.egal((select texte from public.notes_articles_reference where id = v_n), E'Note\u00a0insécable', 'C3-1.1 : espaces insécables du bord retirés, celui du milieu gardé');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, E'\u00a0\u202f \n', 'alice@exemple.test'), 'note_vide');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, E'  \n\t ', 'alice@exemple.test'), 'note_vide');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, null, %L)', v_ref, 'alice@exemple.test'), 'note_vide');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, repeat('x', 2001), 'alice@exemple.test'), 'note_trop_longue');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, E'a\u0007b', 'alice@exemple.test'), 'note_invalide');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', gen_random_uuid(), 'Note', 'alice@exemple.test'), 'reference_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, 'Note', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, 'Note', 'n8n'), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, 'Note', 'bob@exemple.test'), 'qui_obligatoire');
end $$;
reset role;
do $$
begin
  -- UNE ligne de journal (celle du socle, à l'insertion), aucune ligne nommée en plus.
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'notes_articles_reference' and enregistrement_id = pg_temp.id('note1')), 1, 'C3-1.1 : une seule ligne de journal');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'notes_articles_reference' and enregistrement_id = pg_temp.id('note1')), 'alice@exemple.test', 'C3-1.1 : le journal dit qui');
end $$;
set role porte;

-- ------------------------------------------------------------------ C3-1.2 : le cadenas des notes
do $$
declare v_ref uuid := (select reference_id from ids_a); v_n uuid := pg_temp.id('note1');
begin
  perform pg_temp.doit_echouer(format('insert into public.notes_articles_reference (article_reference_id, texte) values (%L, %L)', v_ref, 'Directe'), 'note_hors_fonction');
  perform pg_temp.doit_echouer(format('update public.notes_articles_reference set texte = %L where id = %L', 'Réécrite', v_n), null);
  perform pg_temp.doit_echouer(format('delete from public.notes_articles_reference where id = %L', v_n), null);
  perform pg_temp.egal((select texte from public.notes_articles_reference where id = v_n), E'Contenu = 1 ÷ surface de la plaque.\nLargeur à confirmer.', 'C3-1.2 : la note n''a pas bougé');
end $$;
reset role;
do $$
declare v_n uuid := pg_temp.id('note1');
begin
  -- Même le propriétaire : aucune réécriture, aucune suppression.
  perform pg_temp.doit_echouer(format('update public.notes_articles_reference set texte = %L where id = %L', 'Réécrite', v_n), 'note_hors_fonction');
  perform pg_temp.doit_echouer(format('update public.notes_articles_reference set archive_le = now(), archive_par = %L where id = %L', 'alice@exemple.test', v_n), 'note_hors_fonction');
  perform pg_temp.doit_echouer(format('delete from public.notes_articles_reference where id = %L', v_n), 'suppression_interdite');
end $$;
-- Un robot (n8n) : ni la fonction, ni la table, même avec la marque de la fonction posée.
do $$
declare v_ref uuid := (select reference_id from ids_a);
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, 'Note du robot', 'alice@exemple.test'), null);
  perform set_config('app.notes_articles_reference_fonction', '1', false);
  perform pg_temp.doit_echouer(format('insert into public.notes_articles_reference (article_reference_id, texte) values (%L, %L)', v_ref, 'Robot'), null);
  perform set_config('app.notes_articles_reference_fonction', '', false);
  perform pg_temp.doit_echouer('select count(*) from public.notes_articles_reference', null);
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
end $$;
-- Un autre espace : ne voit pas les notes de A, ni son article.
do $$
declare v_ref uuid := (select reference_id from ids_a);
begin
  perform pg_temp.entrer('espace-b', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.notes_articles_reference), 0, 'C3-1.2 : l''espace B ne lit aucune note de A');
  perform pg_temp.doit_echouer(format('select public.ajouter_note_article_reference(%L, %L, %L)', v_ref, 'Note de B', 'bob@exemple.test'), 'reference_introuvable');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'kg', 'bob@exemple.test'), 'reference_introuvable');
  perform pg_temp.egal(public.unite_reference_impact(v_ref), '{"articles": 0, "ventes": 0, "decisions": 0, "suggestions_ia": 0, "unite_changee_le": null}'::jsonb, 'C3-1.6 : l''espace B ne voit rien de A');
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.notes_articles_reference) >= 2, true, 'C3-1.2 : l''espace A lit ses notes');
end $$;

-- ------------------------------------------------------------------ C3-1.3 : changer l'unité de référence
create temp table avant_973 as
  select (select string_agg(article_fournisseur_id::text || ':' || coefficient::text, ',' order by article_fournisseur_id) from public.rapprochements_articles_tous) as coefs,
         (select string_agg(id::text || ':' || coalesce(unite, ''), ',' order by id) from public.articles_fournisseur) as unites_lues,
         (select string_agg(id::text || ':' || coalesce(unite, ''), ',' order by id) from public.lignes_facture) as lignes;
grant select on avant_973 to public;
do $$
declare v_ref uuid := (select reference_id from ids_a); v_j int;
begin
  perform pg_temp.egal((select unite_changee_le from public.articles_reference where id = v_ref) is null, true, 'C3-1.3 : jamais changée : pas de date');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'm2', 'bob@exemple.test'), 'qui_obligatoire');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'sac', 'C3-1.3 : une autre personne que celle de la requête : refusé, rien ne change');
  perform public.changer_unite_reference(v_ref, 'm2', 'alice@exemple.test');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'm2', 'C3-1.3 : l''unité est changée');
  perform pg_temp.egal((select unite_changee_le from public.articles_reference where id = v_ref) is not null, true, 'C3-1.3 : la date du changement est posée');
  perform pg_temp.egal(public.unite_reference_impact(v_ref) ->> 'unite_changee_le' is not null, true, 'C3-1.6 : l''impact donne la date du dernier changement');
  v_j := (select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref and action = 'modification');
  perform pg_temp.egal(v_j, 1, 'C3-1.3 : une ligne « modification » au journal');
  perform pg_temp.egal((select avant from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref and action = 'modification'),
                       '{"unite_reference": "sac"}'::jsonb, 'C3-1.3 : journal avant = sac');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref and action = 'modification'), 'alice@exemple.test', 'C3-1.3 : journal qui');
  -- La même unité (écrite autrement) : rien, aucun journal.
  perform public.changer_unite_reference(v_ref, ' M2 ', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = v_ref and action = 'modification'), 1, 'C3-1.3 : « M2 » sur m2 : aucun journal');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'zorglub', 'alice@exemple.test'), 'unite_inconnue');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, '', 'alice@exemple.test'), 'unite_inconnue');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', gen_random_uuid(), 'kg', 'alice@exemple.test'), 'reference_introuvable');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'kg', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'kg', 'n8n'), 'qui_obligatoire');
end $$;
-- Le pont avec le catalogue de vente (016) : un lien actif refuse ; le lien retiré (actif = faux), le changement passe.
do $$
declare v_ref uuid := (select reference_id from ids_a); v_av uuid; v_lien uuid;
begin
  insert into public.articles_vente (libelle, unite) values ('Article de vente MARQA', 'u') returning id into v_av;
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_av, v_ref) returning id into v_lien;
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'kg', 'alice@exemple.test'), 'unite_liee_vente');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'm2', 'C3-1.3 : refus vente : l''unité n''a pas bougé');
  update public.articles_vente_references set actif = false where id = v_lien;
  perform public.changer_unite_reference(v_ref, 'kg', 'alice@exemple.test');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'kg', 'C3-1.3 : lien de vente retiré : le changement passe');
  -- Rien d'autre n'a bougé : coefficients, unités lues des articles des fournisseurs, lignes de facture.
  perform pg_temp.egal((select (select string_agg(article_fournisseur_id::text || ':' || coefficient::text, ',' order by article_fournisseur_id) from public.rapprochements_articles_tous) is not distinct from coefs
                               and (select string_agg(id::text || ':' || coalesce(unite, ''), ',' order by id) from public.articles_fournisseur) is not distinct from unites_lues
                               and (select string_agg(id::text || ':' || coalesce(unite, ''), ',' order by id) from public.lignes_facture) is not distinct from lignes
                          from avant_973), true, 'C3-1.3 : coefficients, unités lues et lignes de facture inchangés');
  -- Le nom se renomme toujours (les autres colonnes gardent leurs règles).
  perform public.renommer_reference(v_ref, 'Ciment renommé MARQA', 'alice@exemple.test');
  perform pg_temp.egal((select nom || '|' || unite_reference from public.articles_reference where id = v_ref), 'Ciment renommé MARQA|kg', 'C3-1.3 : le renommage passe, l''unité reste');
end $$;

-- ------------------------------------------------------------------ C3-1.4 : le cadenas de l'unité (une écriture directe reste refusée)
do $$
declare v_ref uuid := (select reference_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'm2', v_ref), 'unite_hors_fonction');
  -- « migration » sous le rôle porte : refusé aussi (seul le propriétaire passe, comme 020).
  perform set_config('app.utilisateur', 'migration', false);
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'm2', v_ref), 'unite_hors_fonction');
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_changee_le = now() - interval ''1 year'' where id = %L', v_ref), 'unite_hors_fonction');
  -- La même valeur : pas un changement, rien à refuser.
  update public.articles_reference set unite_reference = 'kg' where id = v_ref;
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'm2', v_ref), null);
  perform set_config('app.articles_reference_unite_fonction', '1', false);
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'm2', v_ref), null);
  perform set_config('app.articles_reference_unite_fonction', '', false);
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'm2', 'alice@exemple.test'), null);
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = v_ref), 'kg', 'C3-1.4 : aucune écriture directe n''a changé l''unité');
end $$;
reset role;
do $$
declare v_ref uuid := (select reference_id from ids_a);
begin
  -- Même le propriétaire, hors migration : refusé.
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'm2', v_ref), 'unite_hors_fonction');
end $$;
set role porte;

-- ------------------------------------------------------------------ C3-1.6 : ce que touche un changement d'unité
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_ref uuid; v_a1 uuid; v_a2 uuid; v_a3 uuid; v_av uuid;
begin
  v_ref := public.creer_article_reference('Tuile plate 165 MARQA', 'u', 'alice@exemple.test');
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'T1', 'Tuile plate 165 x 96', 'u') returning id into v_a1;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'T2', 'Tuile plate 220 x 96', 'u') returning id into v_a2;
  insert into public.articles_fournisseur (fournisseur_id, reference, designation, unite) values (v_four, 'T3', 'Tuile plate 110 x 96', 'u') returning id into v_a3;
  perform pg_temp.egal(public.unite_reference_impact(v_ref), '{"articles": 0, "ventes": 0, "decisions": 0, "suggestions_ia": 0, "unite_changee_le": null}'::jsonb, 'C3-1.6 : article interne sans lien : zéros');
  perform public.valider_rapprochement(v_a1, v_ref, 0.628, 'alice@exemple.test');
  perform public.valider_rapprochement(v_a2, v_ref, 0.472, 'alice@exemple.test');
  perform public.suggerer_rapprochement(v_a3, v_ref, 0.943, 'n8n');
  insert into public.articles_vente (libelle, unite) values ('Tuile vendue MARQA', 'u') returning id into v_av;
  insert into public.articles_vente_references (article_vente_id, article_reference_id) values (v_av, v_ref);
  insert into t97 values ('tuile', v_ref, null), ('t1', v_a1, null), ('t2', v_a2, null), ('t3', v_a3, null);
  perform pg_temp.egal(public.unite_reference_impact(v_ref), '{"articles": 3, "ventes": 1, "decisions": 0, "suggestions_ia": 1, "unite_changee_le": null}'::jsonb, 'C3-1.6 : 3 articles dont 1 suggestion de l''IA, 1 vente');
  perform pg_temp.egal(public.unite_reference_impact(gen_random_uuid()), '{"articles": 0, "ventes": 0, "decisions": 0, "suggestions_ia": 0, "unite_changee_le": null}'::jsonb, 'C3-1.6 : article inconnu : zéros');
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'm2', 'alice@exemple.test'), 'unite_liee_vente');
end $$;
-- Les prix figés : une décision EN COURS avec un coefficient de cet article compte ; sans coefficient ou archivée, non. Écrites par le propriétaire sous la marque
-- de decider_hausse (la fonction exige une vraie hausse sur 12 mois : ce n'est pas ce que ce test prouve). Données inventées.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_d uuid;
begin
  perform set_config('app.hausse_par_fonction', 'oui', false);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values (pg_temp.id('t1'), 'a_negocier', 100, current_date - 3, pg_temp.id('tuile'), 0.628, 'alice@exemple.test');
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values (pg_temp.id('t2'), 'acceptee', 100, current_date - 3, pg_temp.id('tuile'), null, 'alice@exemple.test');
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values (pg_temp.id('t3'), 'acceptee', 100, current_date - 3, pg_temp.id('tuile'), 0.943, 'alice@exemple.test') returning id into v_d;
  perform set_config('app.hausse_par_fonction', '', false);
  perform set_config('app.archivage_hausse', v_d::text, false);
  update public.decisions_hausses set archive_le = now(), archive_par = 'alice@exemple.test' where id = v_d;
  perform set_config('app.archivage_hausse', '', false);
  perform pg_temp.egal((public.unite_reference_impact(pg_temp.id('tuile')) ->> 'decisions')::int, 1, 'C3-1.6 : 1 décision en cours avec coefficient (sans coefficient ou archivée : non comptée)');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;

-- ------------------------------------------------------------------ C3-1.5 : rejeu de 097 sur une base remplie, rejeu de 007 puis 097 ; et 097-revenir avec des notes (ne refuse plus)
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table avant_975 as
  select (select oid from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction') as tg,
         (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || texte, ',' order by id) from public.notes_articles_reference) as notes,
         (select string_agg(id::text || ':' || unite_reference, ',' order by id) from public.articles_reference) as unites;
\ir ../migrations/097_notes_unite_reference.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select (select string_agg(id::text || ':' || texte, ',' order by id) from public.notes_articles_reference) is not distinct from notes
                               and (select string_agg(id::text || ':' || unite_reference, ',' order by id) from public.articles_reference) is not distinct from unites
                          from avant_975), true, 'C3-1.5 : 097 rejouée ne perd ni ne réécrit rien');
  perform pg_temp.egal((select oid from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction') = (select tg from avant_975), true,
                       'C3-1.5 : 097 rejouée ne refait pas le cadenas (même déclencheur)');
end $$;
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/097_notes_unite_reference.sql
select pg_temp.droits_097('base remplie, après 007 puis 097');
-- 021 rejouée seule remet le cadenas figé (côté sûr) ; 097 rejouée ensuite le reprend (en-tête (3) de 097).
\ir ../migrations/021_fournisseurs_modifiables.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee'), 1, 'C3-1.5 : 021 rejouée seule remet ac_unite_figee');
end $$;
\ir ../migrations/097_notes_unite_reference.sql
select pg_temp.droits_097('après 021 puis 097');

-- 097-revenir avec des notes : ne refuse pas ; les notes restent, porte perd ses droits, l'unité revient sous cadenas (dans une transaction annulée).
begin;
\ir ../scripts/097-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select (select string_agg(id::text || ':' || texte, ',' order by id) from public.notes_articles_reference) is not distinct from notes
                               and (select string_agg(id::text || ':' || unite_reference, ',' order by id) from public.articles_reference) is not distinct from unites
                          from avant_975), true, 'C3-1.5 : 097-revenir avec des notes : les notes et les unités restent');
  perform pg_temp.egal(has_table_privilege('porte', 'public.notes_articles_reference', 'select') or has_table_privilege('porte', 'public.notes_articles_reference', 'insert'), false,
                       'C3-1.5 : 097-revenir retire les droits de porte sur les notes');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname in ('ac_unite_figee', 'ac_unite_par_fonction')), 1,
                       'C3-1.5 : 097-revenir : un seul cadenas, le figé');
end $$;
\ir ../scripts/097-revenir.sql
rollback;
select pg_temp.droits_097('après 097-revenir annulé');
