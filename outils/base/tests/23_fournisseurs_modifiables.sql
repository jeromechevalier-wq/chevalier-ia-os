-- 23 : les fournisseurs et leurs agences se modifient ; l'unité d'un article de référence est sous cadenas (migration 021, PR A18 du 29/11/2026).
-- Données INVENTÉES (SIREN/SIRET de test valides, espaces espace-a / espace-b, e-mails @exemple.test).
-- V1 : modifier_fournisseur : nom et e-mail ; siren, statut et un champ inconnu refusés ; rien de changé = rien d'écrit ; journal avec l'avant.
-- V2 : modifier_agence : nom, ville, SIRET vide → rempli ; SIRET rempli refusé (cle_metier_figee) ; doublons refusés ; agence inactive refusée.
-- V3 : ajouter_agence : par l'identifiant du fournisseur (jamais par son nom) ; mêmes contrôles que la création.
-- V4 : cloisonnement A/B, droits (porte, robot_reflets ; jamais public), n8n (robot_reflets) signe « n8n » ; unité de référence figée ;
--      mode d'emploi ; registre inchangé ; 021 rejouée ne change rien.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ V1 : modifier un fournisseur
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_n int; v_siren text;
begin
  v_siren := (select siren from public.fournisseurs where id = v_four);
  perform pg_temp.egal((select email from public.fournisseurs where id = v_four), null::text, 'V1 : l''e-mail est vide au départ (la migration ne remplit rien)');
  perform public.modifier_fournisseur(v_four, '{"nom": "  Fournisseur   MARQA  renommé ", "email": " compta@marqa.exemple.test "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || email || '|' || siren || '|' || par_ou from public.fournisseurs where id = v_four),
                       'Fournisseur MARQA renommé|compta@marqa.exemple.test|' || v_siren || '|ecran', 'V1 : nom (espaces rangés) et e-mail écrits, SIREN inchangé, par où');
  perform pg_temp.egal((select avant::text || '|' || apres::text from public.journal_modifications
                         where table_nom = 'fournisseurs' and enregistrement_id = v_four and action = 'modification' and qui = 'alice-marqa@exemple.test'),
                       '{"nom": "Fournisseur MARQA", "email": null}|{"nom": "Fournisseur MARQA renommé", "email": "compta@marqa.exemple.test"}', 'V1 : journal avec l''avant');
  -- Rien de changé : rien d'écrit (ni la ligne, ni le journal).
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA renommé", "email": "compta@marqa.exemple.test"}', 'alice-marqa@exemple.test');
  perform public.modifier_fournisseur(v_four, '{}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'V1 : rien de changé = rien d''écrit');
  -- L'e-mail se vide (null ou texte blanc).
  perform public.modifier_fournisseur(v_four, '{"email": "  "}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select email from public.fournisseurs where id = v_four), null::text, 'V1 : l''e-mail se vide');
  perform public.modifier_fournisseur(v_four, '{"email": "compta@marqa.exemple.test"}', 'alice-marqa@exemple.test');
  -- Refus, chacun avec son detail ; rien n'est écrit.
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": "X"}', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '[]', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, null, %L)', v_four, 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"siren": "' || pg_temp.siren('7300009') || '"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"statut": "verifie"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": "Y", "iban": "x"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": "   "}', 'alice-marqa@exemple.test'), 'nom_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": null}', 'alice-marqa@exemple.test'), 'nom_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, jsonb_build_object('nom', repeat('n', 201)), 'alice-marqa@exemple.test'), 'nom_trop_long');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": 12}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"email": "pas-un-email"}', 'alice-marqa@exemple.test'), 'email_invalide');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, jsonb_build_object('email', repeat('a', 250) || '@exemple.test'), 'alice-marqa@exemple.test'), 'email_invalide');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', gen_random_uuid(), '{"nom": "Z"}', 'alice-marqa@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'V1 : un refus n''écrit rien');
  -- La contrainte de la base refuse aussi un e-mail faux écrit en direct (même règle : est_email).
  perform pg_temp.doit_echouer(format('update public.fournisseurs set email = %L where id = %L', 'pas-un-email', v_four), null);
  -- Le SIREN reste sous cadenas en direct (020).
  perform pg_temp.doit_echouer(format('update public.fournisseurs set siren = %L where id = %L', pg_temp.siren('7300009'), v_four), 'cle_metier_figee');
end $$;

-- ------------------------------------------------------------------ V2 : modifier une agence
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_ag uuid := (select agence_id from ids_a); v_siren text; v_vide uuid; v_autre uuid; v_n int;
begin
  v_siren := (select siren from public.fournisseurs where id = v_four);
  perform public.modifier_agence(v_ag, '{"nom_agence": " Agence  MARQA Nord ", "ville": "Ville MARQA bis"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_agence || '|' || ville || '|' || siret from public.etablissements_fournisseur where id = v_ag),
                       'Agence MARQA Nord|Ville MARQA bis|' || v_siren || '00012', 'V2 : nom et ville modifiés, SIRET inchangé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'etablissements_fournisseur' and enregistrement_id = v_ag and action = 'modification'),
                       1, 'V2 : journal');
  -- Renvoyer le même SIRET (ou le même SIRET écrit avec des espaces) n'est pas un changement.
  perform public.modifier_agence(v_ag, jsonb_build_object('siret', substr(v_siren, 1, 3) || ' ' || substr(v_siren, 4) || '00012'), 'alice-marqa@exemple.test');
  -- Un SIRET déjà rempli ne change plus ; ni vidé.
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_ag, jsonb_build_object('siret', v_siren || '00020'), 'alice-marqa@exemple.test'), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_ag, '{"siret": null}', 'alice-marqa@exemple.test'), 'cle_metier_figee');
  -- Une agence sans SIRET : il se remplit une fois (14 chiffres, il commence par le SIREN), puis ne change plus.
  insert into public.etablissements_fournisseur (fournisseur_id, nom_agence, ville) values (v_four, 'Agence MARQA Sud', 'Ville MARQA') returning id into v_vide;
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, '{"siret": "123"}', 'alice-marqa@exemple.test'), 'siret_invalide');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, '{"siret": "abc"}', 'alice-marqa@exemple.test'), 'siret_invalide');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, jsonb_build_object('siret', pg_temp.siren('7300008') || '00012'), 'alice-marqa@exemple.test'), 'siret_siren_different');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, jsonb_build_object('siret', v_siren || '00012'), 'alice-marqa@exemple.test'), 'agence_en_double');
  perform public.modifier_agence(v_vide, jsonb_build_object('siret', v_siren || '00038'), 'alice-marqa@exemple.test');
  perform pg_temp.egal((select siret from public.etablissements_fournisseur where id = v_vide), v_siren || '00038', 'V2 : un SIRET vide se remplit');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, jsonb_build_object('siret', v_siren || '00046'), 'alice-marqa@exemple.test'), 'cle_metier_figee');
  -- Doublon : même nom et même ville qu'une autre agence du même fournisseur.
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_vide, '{"nom_agence": "agence marqa nord", "ville": "VILLE MARQA BIS"}', 'alice-marqa@exemple.test'), 'agence_en_double');
  -- Sans SIRET, le nom ne se vide pas ; avec SIRET, il peut se vider.
  insert into public.etablissements_fournisseur (fournisseur_id, nom_agence, ville) values (v_four, 'Agence MARQA Est', 'Ville MARQA') returning id into v_autre;
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"nom_agence": ""}', 'alice-marqa@exemple.test'), 'agence_non_identifiable');
  perform public.modifier_agence(v_vide, '{"nom_agence": null}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom_agence from public.etablissements_fournisseur where id = v_vide), null::text, 'V2 : avec SIRET, le nom peut se vider');
  -- Autres refus.
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"fournisseur_id": "x"}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"actif": false}', 'alice-marqa@exemple.test'), 'champ_non_modifiable');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"ville": 3}', 'alice-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, jsonb_build_object('ville', repeat('v', 201)), 'alice-marqa@exemple.test'), 'texte_trop_long');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"ville": "V"}', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', gen_random_uuid(), '{"ville": "V"}', 'alice-marqa@exemple.test'), 'agence_introuvable');
  perform public.desactiver_agence(v_autre, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_autre, '{"ville": "V"}', 'alice-marqa@exemple.test'), 'agence_inactive');
  -- Rien de changé : rien d'écrit.
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_agence(v_ag, '{"nom_agence": "Agence MARQA Nord"}', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'V2 : rien de changé = rien d''écrit');
end $$;

-- ------------------------------------------------------------------ V3 : ajouter une agence à un fournisseur connu
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_siren text; v_id uuid; v_sans uuid; v_homonyme uuid;
begin
  v_siren := (select siren from public.fournisseurs where id = v_four);
  v_id := public.ajouter_agence(v_four, v_siren || '00053', ' Agence MARQA Ouest ', 'Ville MARQA', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select fournisseur_id::text || '|' || siret || '|' || nom_agence || '|' || ville || '|' || par_ou from public.etablissements_fournisseur where id = v_id),
                       v_four::text || '|' || v_siren || '00053|Agence MARQA Ouest|Ville MARQA|ecran', 'V3 : agence ajoutée au bon fournisseur');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'etablissements_fournisseur' and enregistrement_id = v_id and action = 'creation'), 1, 'V3 : journal');
  -- Sans SIRET : le nom suffit.
  v_id := public.ajouter_agence(v_four, null, 'Agence MARQA Centre', null, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select siret is null and ville is null from public.etablissements_fournisseur where id = v_id), true, 'V3 : agence sans SIRET ni ville');
  -- Refus.
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, %L, %L, %L, %L)', v_four, v_siren || '00053', 'Autre', 'Ville', 'alice-marqa@exemple.test'), 'agence_en_double');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, null, %L, null, %L)', v_four, 'agence marqa centre', 'alice-marqa@exemple.test'), 'agence_en_double');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, null, %L, %L, %L)', v_four, '  ', 'Ville', 'alice-marqa@exemple.test'), 'agence_non_identifiable');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, %L, %L, null, %L)', v_four, '1234', 'Nom', 'alice-marqa@exemple.test'), 'siret_invalide');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, %L, %L, null, %L)', v_four, pg_temp.siren('7300008') || '00012', 'Nom', 'alice-marqa@exemple.test'), 'siret_siren_different');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, null, %L, null, %L)', gen_random_uuid(), 'Nom', 'alice-marqa@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, null, %L, null, %L)', v_four, 'Nom', ''), 'qui_obligatoire');
  -- Deux fournisseurs SANS SIREN et du même nom : l'agence va à celui qu'on a choisi (par son identifiant), jamais au premier trouvé par son nom.
  insert into public.fournisseurs (nom) values ('Homonyme MARQA') returning id into v_sans;
  insert into public.fournisseurs (nom) values ('Homonyme MARQA') returning id into v_homonyme;
  v_id := public.ajouter_agence(v_homonyme, null, 'Agence homonyme', 'Ville', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select fournisseur_id from public.etablissements_fournisseur where id = v_id), v_homonyme, 'V3 : la bonne fiche, par l''identifiant');
  -- Un SIRET pour un fournisseur sans SIREN : refusé (Décision prise seul, PR A18).
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, %L, %L, null, %L)', v_sans, pg_temp.siren('7300007') || '00012', 'Nom', 'alice-marqa@exemple.test'), 'fournisseur_sans_siren');
  -- Même règle en modification : l'agence (sans SIRET) d'un fournisseur sans SIREN ne reçoit pas de SIRET (relecture Fable PR 809, remarque 7).
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_id, jsonb_build_object('siret', pg_temp.siren('7300007') || '00012'), 'alice-marqa@exemple.test'), 'fournisseur_sans_siren');
end $$;

-- ------------------------------------------------------------------ V4 : cloisonnement A/B
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_four_a uuid := (select fournisseur_id from ids_a); v_ag_a uuid := (select agence_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four_a, '{"nom": "Pirate"}', 'alice-marqb@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.doit_echouer(format('select public.modifier_agence(%L, %L, %L)', v_ag_a, '{"ville": "Pirate"}', 'alice-marqb@exemple.test'), 'agence_introuvable');
  perform pg_temp.doit_echouer(format('select public.ajouter_agence(%L, null, %L, null, %L)', v_four_a, 'Pirate', 'alice-marqb@exemple.test'), 'fournisseur_introuvable');
  -- Les doublons sont cherchés dans l'espace seulement : le même SIRET n'existe pas ici.
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where nom like '%MARQA%'), 0, 'V4 : rien de l''espace A n''est visible');
  perform public.modifier_fournisseur((select fournisseur_id from ids_b), '{"email": "compta@marqb.exemple.test"}', 'alice-marqb@exemple.test');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select nom from public.fournisseurs where id = (select fournisseur_id from ids_a)), 'Fournisseur MARQA renommé', 'V4 : l''espace B n''a rien changé chez A');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where email like '%marqb%'), 0, 'V4 : l''e-mail de B invisible depuis A');
end $$;

-- V4 : n8n (rôle robot_reflets) passe par les mêmes fonctions ; la base écrit « n8n » et « par où n8n ».
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_id uuid;
begin
  perform pg_temp.robot('n8n');
  perform set_config('app.par_ou', 'n8n', false);
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA par n8n"}', 'n8n');
  v_id := public.ajouter_agence(v_four, null, 'Agence MARQA n8n', null, 'n8n');
  perform pg_temp.egal((select qui from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = v_four and action = 'modification' order by id desc limit 1),
                       'n8n', 'V4 : n8n signe « n8n »');
  perform pg_temp.egal((select par_ou from public.etablissements_fournisseur where id = v_id), 'n8n', 'V4 : par où n8n');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- V4 : l'unité d'un article de référence ne change pas par une écriture directe (garde de la base, toutes voies) ; le nom se renomme toujours.
-- 097 (C3-1, 15/12/2026) : le cadenas ac_unite_figee est remplacé par un cadenas « seulement par la fonction » (changer_unite_reference) : l'écriture directe reste refusée,
-- avec le détail unite_hors_fonction (test adapté, la preuve de la fonction est dans 97_notes_unite_reference.sql).
do $$
declare v_ref uuid := (select reference_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'kg', v_ref), 'unite_hors_fonction');
  perform public.renommer_reference(v_ref, 'Ciment renommé MARQA', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select nom || '|' || unite_reference from public.articles_reference where id = v_ref), 'Ciment renommé MARQA|sac', 'V4 : le nom se renomme, l''unité reste');
  -- creer_article_reference : un nom déjà pris rend l'article existant (005, inchangée).
  perform pg_temp.egal(public.creer_article_reference('ciment renommé marqa', 'kg', 'alice-marqa@exemple.test'), v_ref, 'V4 : nom déjà pris = l''article existant');
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('update public.articles_reference set unite_reference = %L where id = %L', 'kg', v_ref), 'unite_hors_fonction');
  -- La fonction elle-même est fermée au robot (097).
  perform pg_temp.doit_echouer(format('select public.changer_unite_reference(%L, %L, %L)', v_ref, 'kg', 'alice-marqa@exemple.test'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ V4 : droits, mode d'emploi, registre, contrôle des clés métier
reset role;
do $$
declare f text; r text;
begin
  foreach f in array array['public.modifier_fournisseur(uuid, jsonb, text, uuid)', 'public.modifier_agence(uuid, jsonb, text, uuid)',
                           'public.ajouter_agence(uuid, text, text, text, text, uuid)', 'public.controler_siret_agence(text, text)',
                           'public.agence_en_double(uuid, text, text, text, uuid)'] loop
    if has_function_privilege('public', f, 'EXECUTE') then raise exception 'Droits : % ouverte à tous', f; end if;
    -- `indicateurs` (lecture seule) : jamais, même après un rejeu de 007 qui lui redonne toutes les fonctions (relecture Fable PR 809, O1).
    if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'Droits : % ouverte à indicateurs', f; end if;
    foreach r in array array['porte', 'robot_reflets'] loop
      if not has_function_privilege(r, f, 'EXECUTE') then raise exception 'Droits : % refusée à %', f, r; end if;
    end loop;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'V4 : aucune fonction security definer');
  perform pg_temp.egal((select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ)
                          from pg_temp.mode_champs()
                         where archive_le is null and ((objet = 'fournisseurs' and champ in ('nom', 'email')) or (objet = 'etablissements_fournisseur' and champ in ('nom_agence', 'ville'))
                               or (objet = 'articles_reference' and champ = 'unite_reference'))),
                       'articles_reference.unite_reference:non:L''unité de référence se change sur la fiche de l''article interne (crayon), par la personne.|etablissements_fournisseur.nom_agence:oui:|etablissements_fournisseur.ville:oui:|fournisseurs.email:oui:|fournisseurs.nom:oui:',
                       'V4 : mode d''emploi');
  -- L'unité de référence n'est PAS une clé métier : le registre et le contrôle de 020 restent les mêmes.
  perform pg_temp.egal((select cle_metier is null and raison_sans_cle_metier is not null from pg_temp.registre() where nom_table = 'articles_reference'), true, 'V4 : pas une clé métier');
  perform pg_temp.egal((select count(*) from pg_temp.controle_cles()), 0::bigint, 'V4 : contrôle des clés métier inchangé (vide depuis 025, A40)');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_par_fonction'), 1, 'V4 : le cadenas de l''unité (par fonction depuis 097)');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.articles_reference'::regclass and tgname = 'ac_unite_figee'), 0, 'V4 : l''ancien cadenas figé retiré par 097');
end $$;

-- ------------------------------------------------------------------ V4 : 021 rejouée sur une base remplie ne change rien
create temp table avant_021 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || nom || ':' || coalesce(email, ''), ',' order by id) from public.fournisseurs) as fournisseurs,
         (select string_agg(id::text || ':' || coalesce(siret, '') || ':' || coalesce(nom_agence, ''), ',' order by id) from public.etablissements_fournisseur) as agences,
         (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from pg_temp.mode_champs() where archive_le is null) as mode;
\ir ../migrations/021_fournisseurs_modifiables.sql
-- 097 rejouée après 021 (en-tête (3) de 097 : 021 seule remet le cadenas figé et l'ancienne phrase).
\ir ../migrations/097_notes_unite_reference.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || nom || ':' || coalesce(email, ''), ',' order by id) from public.fournisseurs) is not distinct from fournisseurs
                               and (select string_agg(id::text || ':' || coalesce(siret, '') || ':' || coalesce(nom_agence, ''), ',' order by id) from public.etablissements_fournisseur) is not distinct from agences
                               and (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from pg_temp.mode_champs() where archive_le is null) is not distinct from mode
                          from avant_021), true, 'V4 : 021 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.fournisseurs'::regclass and conname = 'fournisseurs_email_valide'), 1, 'V4 : une seule contrainte');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'ac_cle_metier'), 4, 'V4 : les cadenas inchangés (trois de 020, un de 025)');
end $$;
