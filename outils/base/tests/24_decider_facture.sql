-- 24 : accepter ou refuser une facture par decider_facture (migration 022, PR A1 du 29/11/2026). Données INVENTÉES (espaces espace-a / espace-b,
-- e-mails @exemple.test, SIREN de test).
-- A1-15 : personne_id rend le même uuid que consommer_ticket_porte (008) pour le même e-mail.
-- A1-1  : accepter : statut acceptee, decide_par = la personne, decide_par_id = personne_id(e-mail), par où = ecran ; avec alertes : motif exigé, alertes rangées.
-- A1-2  : refuser : motif de 3 à 500 caractères exigé ; decide_par = la personne.
-- A1-3  : déjà décidée → deja_traitee ; autre espace → facture_introuvable ; doublon → 23505 ; agence inactive, chantier terminé, suspendu, archivé → leurs codes.
-- Droits : porte seulement (jamais robot_reflets, indicateurs ni public), même après le 2e passage des migrations (tester.js les joue deux fois).
\ir aides.inc

-- Le code SQL d'une erreur (23505 pour un doublon…), pour les cas sans « detail ».
create or replace function pg_temp.code_erreur(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'aucune';
exception when others then
  return sqlstate;
end $$;
grant execute on function pg_temp.code_erreur(text) to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
create temp table f24 (nom text primary key, id uuid);
grant select, insert on ids_a, ids_b, f24 to public;

-- Des factures « à valider » ajoutées par le robot (comme n8n), dans l'espace A.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_siren text; v_n text; v_id uuid;
begin
  v_siren := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a));
  perform pg_temp.robot(null);
  foreach v_n in array array['D-1', 'D-2', 'D-3', 'D-4', 'D-5', 'D-6', 'D-7', 'D-8', 'D-9'] loop
    insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur MARQA', v_n, 100, 20, 120, jsonb_build_object('numero', v_n, 'fournisseur', jsonb_build_object('siren', v_siren)))
    returning id into v_id;
    insert into f24 values (v_n, v_id);
  end loop;
  -- Même numéro qu'une facture déjà acceptée de ce fournisseur (F-1), SIREN pas lu : un doublon à l'acceptation.
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'F-1', 100, 20, 120, '{"numero": "F-1"}') returning id into v_id;
  insert into f24 values ('doublon', v_id);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ A1-15 : personne_id = l'uuid de consommer_ticket_porte
do $$
declare v_ticket text; v_uuid text;
begin
  v_ticket := public.demander_ticket_n8n('validation');
  select utilisateur into v_uuid from public.consommer_ticket_porte(v_ticket, 'validation');
  perform pg_temp.egal(public.personne_id('alice-marqa@exemple.test')::text, v_uuid, 'A1-15 : même uuid que consommer_ticket_porte');
  perform pg_temp.egal(public.personne_id('  Alice-MARQA@Exemple.test '), public.personne_id('alice-marqa@exemple.test'), 'A1-15 : majuscules et espaces ignorés');
  perform pg_temp.egal(public.personne_id(''), null::uuid, 'A1-15 : vide → null');
  perform pg_temp.egal(public.personne_id(null), null::uuid, 'A1-15 : null → null');
  if public.personne_id('bob@exemple.test') = public.personne_id('alice-marqa@exemple.test') then raise exception 'A1-15 : deux personnes, un seul uuid'; end if;
end $$;

-- ------------------------------------------------------------------ A1-1 : accepter
do $$
declare v_f uuid := (select id from f24 where nom = 'D-1'); v_ag uuid := (select agence_id from ids_a); v_ch uuid := (select chantier_id from ids_a);
  d record;
begin
  perform public.decider_facture(v_f, 'accepter', v_ag, v_ch, null, null, 'alice-marqa@exemple.test');
  select f.statut::text as statut, f.decide_par, f.decide_par_id, f.chantier_id, f.etablissement_id, f.motif_refus, f.acceptee_malgre_alerte
    into d from public.factures f where f.id = v_f;
  perform pg_temp.egal(d.statut, 'acceptee', 'A1-1 : acceptée');
  perform pg_temp.egal(d.decide_par, 'alice-marqa@exemple.test', 'A1-1 : decide_par = la personne');
  perform pg_temp.egal(d.decide_par_id, public.personne_id('alice-marqa@exemple.test'), 'A1-1 : decide_par_id = personne_id(e-mail)');
  perform pg_temp.egal(d.chantier_id, v_ch, 'A1-1 : chantier écrit');
  perform pg_temp.egal(d.etablissement_id, v_ag, 'A1-1 : agence écrite');
  perform pg_temp.egal(d.motif_refus, null::text, 'A1-1 : pas de motif de refus');
  perform pg_temp.egal(coalesce(d.acceptee_malgre_alerte, false), false, 'A1-1 : sans alerte');
  perform pg_temp.egal((select par_ou from public.factures_decisions where facture_id = v_f order by rang desc limit 1), 'ecran', 'A1-1 : par où = ecran');
  -- Les lignes de la facture sont rattachées aux articles du fournisseur par le déclencheur de la vue (règle non recopiée) : rien à vérifier de plus ici.
  -- Accepter sans chantier : chantier_id reste vide.
  perform public.decider_facture((select id from f24 where nom = 'D-2'), 'accepter', v_ag, null, null, '[]', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text || '|' || coalesce(chantier_id::text, 'aucun') from public.factures where id = (select id from f24 where nom = 'D-2')),
                       'acceptee|aucun', 'A1-1 : acceptée sans chantier ; un tableau d''alertes vide = sans alerte');
end $$;

-- A1-1 : avec alertes : motif exigé, alertes rangées.
do $$
declare v_f uuid := (select id from f24 where nom = 'D-3'); v_ag uuid := (select agence_id from ids_a);
  v_alertes jsonb := '[{"code": "iban-change", "niveau": "rouge", "message": "L’IBAN a changé."}, {"code": "nom-fournisseur", "niveau": "orange", "message": "Nom différent."}]';
begin
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, %L, %L)', v_f, 'accepter', v_ag, v_alertes, 'alice-marqa@exemple.test'), 'motif_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', v_f, 'accepter', v_ag, ' ab ', v_alertes, 'alice-marqa@exemple.test'), 'motif_obligatoire');
  -- Alertes mal formées.
  foreach v_alertes in array array['{"code": "x"}', '"texte"', '[1]', '[{"code": "x", "niveau": "vert", "message": "m"}]',
                                   '[{"code": "x", "niveau": "rouge"}]', '[{"code": "", "niveau": "rouge", "message": "m"}]',
                                   '[{"code": 3, "niveau": "rouge", "message": "m"}]']::jsonb[] loop
    perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', v_f, 'accepter', v_ag, 'Vu avec le fournisseur', v_alertes, 'alice-marqa@exemple.test'), 'alertes_invalides');
  end loop;
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', v_f, 'accepter', v_ag, 'Vu avec le fournisseur',
    jsonb_build_array(jsonb_build_object('code', 'x', 'niveau', 'rouge', 'message', repeat('m', 301))), 'alice-marqa@exemple.test'), 'alertes_invalides');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, %L, %L, %L)', v_f, 'accepter', v_ag, 'Vu avec le fournisseur',
    (select jsonb_agg(jsonb_build_object('code', 'c' || i, 'niveau', 'orange', 'message', 'm')) from generate_series(1, 21) i), 'alice-marqa@exemple.test'), 'alertes_invalides');
  perform pg_temp.egal((select statut::text from public.factures where id = v_f), 'a_valider', 'A1-1 : un refus n''écrit rien');
  v_alertes := '[{"code": "iban-change", "niveau": "rouge", "message": "L’IBAN a changé."}, {"code": "nom-fournisseur", "niveau": "orange", "message": "Nom différent."}]';
  perform public.decider_facture(v_f, 'accepter', v_ag, null, '  Vu avec le fournisseur au téléphone ', v_alertes, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text || '|' || acceptee_malgre_alerte::text || '|' || motif_acceptation || '|' || alertes_a_la_decision::text from public.factures where id = v_f),
                       'acceptee|true|Vu avec le fournisseur au téléphone|' || v_alertes::text, 'A1-1 : alertes rangées, motif d''acceptation');
end $$;

-- ------------------------------------------------------------------ A1-2 : refuser
do $$
declare v_f uuid := (select id from f24 where nom = 'D-4');
begin
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, null, null, %L)', v_f, 'refuser', 'alice-marqa@exemple.test'), 'motif_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', v_f, 'refuser', ' ab ', 'alice-marqa@exemple.test'), 'motif_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', v_f, 'refuser', repeat('m', 501), 'alice-marqa@exemple.test'), 'motif_obligatoire');
  perform public.decider_facture(v_f, 'refuser', null, null, ' Doublon d''une facture déjà reçue. ', null, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text || '|' || motif_refus || '|' || decide_par || '|' || (decide_par_id = public.personne_id('alice-marqa@exemple.test'))::text
                          from public.factures where id = v_f),
                       'refusee|Doublon d''une facture déjà reçue.|alice-marqa@exemple.test|true', 'A1-2 : refusée, motif, personne');
  -- Un identifiant donné par l'appelant est gardé (comme n8n le faisait).
  perform public.decider_facture((select id from f24 where nom = 'D-5'), 'refuser', null, null, 'Pas pour nous', null, 'alice-marqa@exemple.test', '00000000-0000-4000-8000-0000000000aa');
  perform pg_temp.egal((select decide_par_id from public.factures where id = (select id from f24 where nom = 'D-5')), '00000000-0000-4000-8000-0000000000aa'::uuid, 'A1-2 : p_qui_id gardé');
end $$;

-- ------------------------------------------------------------------ A1-3 : refus de forme et de règle
do $$
declare v_ag uuid := (select agence_id from ids_a); v_f uuid := (select id from f24 where nom = 'D-6'); v_ch uuid; v_ag2 uuid; v_n int;
begin
  v_n := (select count(*)::int from public.factures_decisions);
  -- Forme.
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', v_f, 'accepter', v_ag, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, null)', v_f, 'accepter', v_ag), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', v_f, 'valider', v_ag, 'alice-marqa@exemple.test'), 'decision_inconnue');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, null, %L, null, null, null, %L)', v_f, v_ag, 'alice-marqa@exemple.test'), 'decision_inconnue');
  -- Déjà décidée (acceptée, refusée) : deja_traitee.
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', (select id from f24 where nom = 'D-1'), 'accepter', v_ag, 'alice-marqa@exemple.test'), 'deja_traitee');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', (select id from f24 where nom = 'D-4'), 'refuser', 'Encore', 'alice-marqa@exemple.test'), 'deja_traitee');
  -- Introuvable (et une facture d'un autre espace est invisible : introuvable aussi).
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', gen_random_uuid(), 'accepter', v_ag, 'alice-marqa@exemple.test'), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', (select facture_id from ids_b), 'refuser', 'Vol', 'alice-marqa@exemple.test'), 'facture_introuvable');
  -- Règles du déclencheur de la vue (004), pas recopiées : agence obligatoire, agence inactive, chantier terminé, suspendu, archivé.
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, null, null, null, null, %L)', v_f, 'accepter', 'alice-marqa@exemple.test'), 'agence_obligatoire');
  -- Une agence ou un chantier qui n'existe pas : la clé étrangère de la facture refuse (23503), comme quand n8n écrivait dans la vue.
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', v_f, 'accepter', gen_random_uuid(), 'alice-marqa@exemple.test')), '23503', 'A1-3 : agence inconnue');
  v_ch := public.creer_chantier('Chantier terminé', null, null, null, 0, 'termine', null, null, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, %L, null, null, %L)', v_f, 'accepter', v_ag, v_ch, 'alice-marqa@exemple.test'), 'chantier_termine');
  v_ch := public.creer_chantier('Chantier suspendu', null, null, null, 0, 'suspendu', null, null, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, %L, null, null, %L)', v_f, 'accepter', v_ag, v_ch, 'alice-marqa@exemple.test'), 'chantier_suspendu');
  v_ch := public.creer_chantier('Chantier archivé', null, null, null, 0, 'en_cours', null, null, 'alice-marqa@exemple.test');
  perform public.modifier_chantier(v_ch, '{"archive": true}', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, %L, null, null, %L)', v_f, 'accepter', v_ag, v_ch, 'alice-marqa@exemple.test'), 'chantier_archive');
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.decider_facture(%L, %L, %L, %L, null, null, %L)', v_f, 'accepter', v_ag, gen_random_uuid(), 'alice-marqa@exemple.test')), '23503', 'A1-3 : chantier inconnu');
  v_ag2 := public.ajouter_agence((select fournisseur_id from ids_a), null, 'Agence fermée', 'Ville', 'alice-marqa@exemple.test');
  perform public.desactiver_agence(v_ag2, 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', v_f, 'accepter', v_ag2, 'alice-marqa@exemple.test'), 'agence_inactive');
  -- Doublon : même fournisseur et même numéro qu'une facture déjà acceptée → l'index unique refuse (23505), rien n'est écrit.
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.decider_facture(%L, %L, %L, null, null, null, %L)', (select id from f24 where nom = 'doublon'), 'accepter', v_ag, 'alice-marqa@exemple.test')),
                       '23505', 'A1-3 : doublon → 23505');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions), v_n, 'A1-3 : aucun refus n''écrit de décision');
  perform pg_temp.egal((select statut::text from public.factures where id = v_f), 'a_valider', 'A1-3 : la facture reste à valider');
end $$;

-- ------------------------------------------------------------------ Droits : porte seulement, même après le 2e passage des migrations
reset role;
do $$
declare f text;
begin
  foreach f in array array['public.personne_id(text)', 'public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)'] loop
    if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'Droits : % refusée à porte', f; end if;
    if has_function_privilege('robot_reflets', f, 'EXECUTE') then raise exception 'Droits : % ouverte à robot_reflets (n8n ne décide pas)', f; end if;
    if has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'Droits : % ouverte à indicateurs', f; end if;
    if has_function_privilege('public', f, 'EXECUTE') then raise exception 'Droits : % ouverte à tous', f; end if;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'aucune fonction security definer');
end $$;
-- Le robot (n8n) ne peut pas lancer decider_facture.
select pg_temp.entrer('espace-a', 'n8n');
set role robot_reflets;
do $$ begin
  perform pg_temp.egal(pg_temp.code_erreur(format('select public.decider_facture(%L, %L, null, null, %L, null, %L)', (select id from f24 where nom = 'D-7'), 'refuser', 'Robot', 'n8n')),
                       '42501', 'le robot ne lance pas decider_facture');
end $$;
reset role;
