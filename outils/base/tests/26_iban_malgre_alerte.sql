-- 26 : « L'IBAN est exact » sur un IBAN SUSPECT, en connaissance de cause (migration 024, sujet A31 du 29/11/2026). Données INVENTÉES
-- (espaces espace-a / espace-b ; e-mails @exemple.test ; IBAN d'exemple, l'un avec une clé volontairement fausse).
-- A31-1 : SANS la raison dans la liste des avertissements vus, les deux refus restent (clé fausse : iban_invalide ; déjà vérifié ailleurs :
--         iban_deja_confirme_ailleurs), rien n'est écrit ; un code inconnu est refusé.
-- A31-2 : AVEC le drapeau, clé fausse : la ligne est écrite, malgre_cle_fausse = vrai, le journal dit « malgre_alerte : cle_fausse ».
-- A31-3 : AVEC le drapeau, déjà vérifié ailleurs : deux fournisseurs ont le même IBAN vérifié ; journal « verifie_ailleurs ». Clé fausse ET
--         vérifié ailleurs : les deux raisons doivent avoir été vues. Un IBAN sans alerte, avec une liste : ligne ordinaire.
-- A31-4 : les garde-fous restent : format impossible, IBAN déclaré faux (définitif), même IBAN actif deux fois pour un fournisseur,
--         ligne « malgré l'alerte » écrite à la main, IBAN vérifié ailleurs écrit à la main SANS drapeau (administrateur et n8n), drapeau
--         modifié ensuite, et confirmer_iban (005, redéfinie en 024) refuse toujours, en trouvant d'abord la ligne de son fournisseur.
-- A31-5 : « L'IBAN est faux » accepte une clé fausse (le format reste exigé).
-- A31-6 : droits (porte seulement), mode d'emploi, et 024 rejouée sur une base remplie ne change rien.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7400001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400002');
grant select on ids_a, ids_b to public;

select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
-- Un 2e fournisseur dans A, avec deux factures : l'une porte un IBAN à la clé fausse, l'autre l'IBAN déjà vérifié pour le 1er fournisseur.
create temp table cas as select null::uuid as four, null::uuid as f_cle, null::uuid as f_ailleurs, null::uuid as f_faux, null::uuid as f_normal,
  null::uuid as four3, null::uuid as f3_cle, null::uuid as f3_ailleurs;
grant select, update on cas to public;
do $$
declare v_siren text := pg_temp.siren('7400003'); v_siren3 text := pg_temp.siren('7400004'); v_four uuid; v_four3 uuid; v_f1 uuid; v_f2 uuid; v_f3 uuid; v_f4 uuid;
  v_g1 uuid; v_g2 uuid;
begin
  select a.entreprise_id into v_four from public.creer_agence_et_fournisseur(v_siren || '00012', null, 'Second MARQA', 'Agence second', 'Ville', 'alice-marqa@exemple.test') a;
  select a.entreprise_id into v_four3 from public.creer_agence_et_fournisseur(v_siren3 || '00012', null, 'Troisième MARQA', 'Agence trois', 'Ville', 'alice-marqa@exemple.test') a;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Second MARQA', 'S-1', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren), 'iban', 'FR76 3000 6000 0112 3456 7890 188'))
  returning id into v_f1;
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Second MARQA', 'S-2', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren), 'iban', 'FR7630006000011234567890189'))
  returning id into v_f2;
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Second MARQA', 'S-3', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren), 'iban', 'FR7630006000011234567890177'))
  returning id into v_f3;
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Second MARQA', 'S-4', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren), 'iban', 'GB82WEST12345698765432'))
  returning id into v_f4;
  -- Le 3e fournisseur : l'IBAN à la clé fausse (qui sera vérifié pour le 2e) et l'IBAN vérifié pour le 1er.
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Troisième MARQA', 'T-1', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren3), 'iban', 'FR7630006000011234567890188'))
  returning id into v_g1;
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Troisième MARQA', 'T-2', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren3), 'iban', 'FR7630006000011234567890189'))
  returning id into v_g2;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  update cas set four = v_four, f_cle = v_f1, f_ailleurs = v_f2, f_faux = v_f3, f_normal = v_f4, four3 = v_four3, f3_cle = v_g1, f3_ailleurs = v_g2;
  perform pg_temp.egal(public.iban_valide('GB82WEST12345698765432'), true, 'A31 : l''IBAN ordinaire d''essai est valide');
  perform pg_temp.egal(public.iban_valide('FR7630006000011234567890188'), false, 'A31 : la clé de l''IBAN d''essai est bien fausse');
  perform pg_temp.egal(public.iban_valide('FR7630006000011234567890177'), false, 'A31 : la clé du 2e IBAN d''essai est bien fausse');
end $$;

-- ------------------------------------------------------------------ A31-1 : sans le drapeau, rien ne passe
do $$
declare c record; v_n int := (select count(*)::int from public.ibans_confirmes); v_j int := (select count(*)::int from public.journal_modifications);
begin
  select * into c from cas;
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04 00 00 00 00', '{}', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, null, %L)', c.four, 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04 00 00 00 00', 'alice-marqa@exemple.test'), 'iban_invalide');
  -- L'alerte vue n'est pas la bonne : la clé fausse n'a pas été montrée, le refus reste.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04 00 00 00 00', '{verifie_ailleurs}', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890189', c.f_ailleurs, 'M. Martin au 04 00 00 00 00', '{}', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890189', c.f_ailleurs, 'M. Martin au 04 00 00 00 00', '{cle_fausse}', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890189', c.f_ailleurs, 'M. Martin au 04 00 00 00 00', '{autre}', 'alice-marqa@exemple.test'), 'raison_alerte_inconnue');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'A31-1 : aucun IBAN vérifié de plus');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_j, 'A31-1 : rien au journal');
end $$;

-- ------------------------------------------------------------------ A31-2 : clé fausse, avec le drapeau
do $$
declare c record; r record; v_l public.ibans_confirmes%rowtype;
begin
  select * into c from cas;
  select * into r from public.confirmer_iban_alerte(c.four, 'fr76 3000 6000 0112 3456 7890 188', c.f_cle, '  IBAN suspect (clé fausse) : M. Martin au 04 00 00 00 00  ', array['cle_fausse'], 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A31-2 : une vérification nouvelle');
  select * into v_l from public.ibans_confirmes where id = r.iban_id;
  perform pg_temp.egal(v_l.iban || '|' || v_l.malgre_cle_fausse || '|' || v_l.malgre_verifie_ailleurs || '|' || v_l.moyen_verification || '|' || v_l.confirme_par || '|' || v_l.par_ou,
                       'FR7630006000011234567890188|true|false|IBAN suspect (clé fausse) : M. Martin au 04 00 00 00 00|alice-marqa@exemple.test|ecran', 'A31-2 : la ligne dit « malgré la clé fausse »');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["cle_fausse"]'::jsonb, 'A31-2 : le journal note la raison');
  perform pg_temp.egal((select statut from public.fournisseurs where id = c.four), 'verifie', 'A31-2 : statut du fournisseur recalculé');
  perform pg_temp.egal(coalesce(current_setting('app.iban_malgre_alerte', true), ''), '', 'A31-2 : le réglage est remis à vide');
  -- Une 2e fois : déjà vérifié pour ce fournisseur, rien de neuf.
  select * into r from public.confirmer_iban_alerte(c.four, 'FR7630006000011234567890188', c.f_cle, 'Encore M. Martin', array['cle_fausse'], 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, true, 'A31-2 : déjà vérifié, existait');
end $$;

-- ------------------------------------------------------------------ A31-3 : déjà vérifié pour un autre fournisseur, avec le drapeau
do $$
declare c record; r record;
begin
  select * into c from cas;
  select * into r from public.confirmer_iban_alerte(c.four, 'FR7630006000011234567890189', c.f_ailleurs, 'M. Martin au 04 00 00 00 00, même groupe', array['verifie_ailleurs'], 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A31-3 : une vérification nouvelle');
  perform pg_temp.egal((select malgre_cle_fausse::text || '|' || malgre_verifie_ailleurs::text from public.ibans_confirmes where id = r.iban_id), 'false|true', 'A31-3 : malgré « vérifié ailleurs »');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = 'FR7630006000011234567890189' and revoque_le is null), 2, 'A31-3 : deux fournisseurs, le même IBAN vérifié');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["verifie_ailleurs"]'::jsonb, 'A31-3 : le journal note la raison');
  -- Clé fausse ET vérifié ailleurs (le 3e fournisseur, l'IBAN à la clé fausse vérifié pour le 2e) : les deux raisons doivent avoir été vues.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four3, 'FR7630006000011234567890188', c.f3_cle, 'M. Durand au 04', '{cle_fausse}', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four3, 'FR7630006000011234567890188', c.f3_cle, 'M. Durand au 04', '{verifie_ailleurs}', 'alice-marqa@exemple.test'), 'iban_invalide');
  select * into r from public.confirmer_iban_alerte(c.four3, 'FR7630006000011234567890188', c.f3_cle, 'M. Durand au 04 00 00 00 00', array['verifie_ailleurs', 'cle_fausse'], 'alice-marqa@exemple.test');
  perform pg_temp.egal((select malgre_cle_fausse::text || '|' || malgre_verifie_ailleurs::text from public.ibans_confirmes where id = r.iban_id), 'true|true', 'A31-3 : malgré les deux alertes');
  perform pg_temp.egal((select apres -> 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'),
                       '["cle_fausse", "verifie_ailleurs"]'::jsonb, 'A31-3 : le journal note les deux raisons');
  -- Un IBAN sans alerte, avec une liste : ligne ordinaire (rien de « malgré »), journal sans « malgre_alerte ».
  select * into r from public.confirmer_iban_alerte(c.four, 'GB82WEST12345698765432', c.f_normal, 'M. Martin au 04 00 00 00 00', array['cle_fausse', 'verifie_ailleurs'], 'alice-marqa@exemple.test');
  perform pg_temp.egal((select malgre_cle_fausse::text || '|' || malgre_verifie_ailleurs::text from public.ibans_confirmes where id = r.iban_id), 'false|false', 'A31-3 : un IBAN sans alerte reste ordinaire');
  perform pg_temp.egal((select apres ? 'malgre_alerte' from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = r.iban_id and action = 'confirmer'), false,
                       'A31-3 : pas de « malgre_alerte » au journal');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'ibans_confirmes' and action = 'confirmer' and apres ? 'malgre_alerte'), 3,
                       'A31-3 : trois lignes du journal seulement portent « malgre_alerte »');
end $$;

-- ------------------------------------------------------------------ A31-4 : les garde-fous restent
do $$
declare c record; v_siren text; v_id uuid;
begin
  select * into c from cas;
  v_siren := (select siren from public.fournisseurs where id = c.four);
  -- Format impossible : refusé même avec le drapeau.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR76', c.f_cle, 'M. Martin au 04', '{cle_fausse}', 'alice-marqa@exemple.test'), 'iban_invalide');
  -- Réponse trop courte, personne absente : refusés même avec le drapeau.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890177', c.f_faux, 'ab', '{cle_fausse}', 'alice-marqa@exemple.test'), 'moyen_verification_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890177', c.f_faux, 'M. Martin au 04', '{cle_fausse}', ''), 'qui_obligatoire');
  -- Facture d'un autre IBAN : refusée.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890177', c.f_cle, 'M. Martin au 04', '{cle_fausse}', 'alice-marqa@exemple.test'), 'facture_iban_different');
  -- Un IBAN déclaré faux le reste, définitivement : le drapeau n'y peut rien (A31-5 : la déclaration d'une clé fausse est acceptée).
  perform public.declarer_iban_faux(c.four, 'FR7630006000011234567890177', c.f_faux, 'Le gérant dit que ce n''est pas son compte', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890177', c.f_faux, 'M. Martin au 04', '{cle_fausse}', 'alice-marqa@exemple.test'), 'iban_declare_faux');
  -- L'ancienne fonction (005, voie de n8n) refuse toujours les deux cas.
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, %L, %L, %L)', (select fournisseur_id from ids_a), 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04', 'alice-marqa@exemple.test'), 'iban_invalide');
  -- Les lignes « malgré l'alerte » : jamais écrites à la main (même par l'administrateur), et leur drapeau ne change pas.
  reset role;
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, malgre_verifie_ailleurs) values (%L, %L, %L, %L, %L, %L, true)',
                                      c.four, v_siren, 'GB82WEST12345698765432', c.f_cle, 'À la main', 'alice-marqa@exemple.test'), 'malgre_alerte_refuse');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                      c.four, v_siren, 'FR7630006000011234567890166', c.f_cle, 'À la main', 'alice-marqa@exemple.test'), 'MESSAGE:ibans_confirmes_iban_format');
  v_id := (select id from public.ibans_confirmes where siren = v_siren and malgre_cle_fausse);
  perform pg_temp.doit_echouer(format('update public.ibans_confirmes set malgre_cle_fausse = false where id = %L', v_id), 'iban_confirme_fige');
  -- Un IBAN déjà vérifié pour un AUTRE fournisseur, écrit à la main avec les deux drapeaux à faux : refusé (l'index n'y suffit plus).
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par, malgre_cle_fausse, malgre_verifie_ailleurs) values (%L, %L, %L, %L, %L, %L, false, false)',
                                      c.four3, (select siren from public.fournisseurs where id = c.four3), 'FR7630006000011234567890189', c.f3_ailleurs, 'À la main', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
  -- Le même IBAN actif deux fois pour un même fournisseur : l'index unique refuse.
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                      c.four, v_siren, 'GB82WEST12345698765432', c.f_normal, 'Doublon', 'alice-marqa@exemple.test'), 'MESSAGE:ibans_confirmes_actif_unique');
  set role porte;
end $$;

-- A31-4 : la même écriture directe par n8n (qui a le droit d'insérer dans la table, 007) est refusée aussi.
do $$ declare c record; begin
  select * into c from cas;
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L, %L)',
                                      c.four3, pg_temp.siren('7400004'), 'FR7630006000011234567890189', c.f3_ailleurs, 'Par n8n', 'robot'), 'iban_deja_confirme_ailleurs');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  -- confirmer_iban (005, redéfinie en 024) : avec deux lignes actives (1er et 2e fournisseurs), le 2e retrouve SA ligne (« existait »).
  perform pg_temp.egal((select existait from public.confirmer_iban(c.four, 'FR7630006000011234567890189', c.f_ailleurs, 'Encore le standard', 'alice-marqa@exemple.test')), true,
                       'A31-4 : confirmer_iban trouve d''abord la ligne de son fournisseur');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, %L, %L, %L)', c.four3, 'FR7630006000011234567890189', c.f3_ailleurs, 'M. Durand au 04', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
end $$;

-- ------------------------------------------------------------------ A31-5 : « L'IBAN est faux » d'une clé fausse
do $$
declare c record; v_n int;
begin
  select * into c from cas;
  perform pg_temp.egal((select count(*)::int from public.ibans_faux where iban = 'FR7630006000011234567890177'), 1, 'A31-5 : la clé fausse est déclarée fausse');
  -- La vérification « malgré la clé fausse » se retire quand on déclare l'IBAN faux.
  perform public.declarer_iban_faux(c.four, 'FR7630006000011234567890188', null, 'Finalement ce n''est pas son compte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select motif_revocation_type from public.ibans_confirmes where iban = 'FR7630006000011234567890188' and fournisseur_id = c.four), 'autre', 'A31-5 : la vérification est retirée');
  v_n := (select count(*)::int from public.ibans_faux);
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', c.four, 'FR76', 'Raison', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), v_n, 'A31-5 : un format impossible n''écrit rien');
end $$;

-- ------------------------------------------------------------------ A31-6 : droits, cloisonnement, mode d'emploi
do $$ begin
  perform pg_temp.egal((select string_agg(r, ',' order by r) from unnest(array['porte', 'robot_reflets', 'indicateurs']) r
                         where has_function_privilege(r, 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'execute')), 'porte',
                       'A31-6 : la vérification malgré l''alerte au rôle porte seulement');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'A31-6 : aucune fonction security definer');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'ibans_confirmes' and champ in ('malgre_cle_fausse', 'malgre_verifie_ailleurs') and modifiable = 'non'), 2,
                       'A31-6 : les deux colonnes cadenassées au mode d''emploi');
end $$;
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$ declare c record; begin
  select * into c from cas;
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04', '{cle_fausse}', 'alice-marqb@exemple.test'), 'facture_introuvable');
end $$;

-- Le robot (n8n) n'a pas la fonction, même avant la fermeture de sa voie.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ declare c record; begin
  select * into c from cas;
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban_alerte(%L, %L, %L, %L, %L, %L)', c.four, 'FR7630006000011234567890188', c.f_cle, 'M. Martin au 04', '{cle_fausse}', 'alice-marqa@exemple.test'), 'MESSAGE:permission denied');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ A31-6 : 024 rejouée (après 007) sur une base remplie ne change rien
reset role;
create temp table avant_rejeu as
  select (select count(*) from public.ibans_confirmes) as confirmes, (select count(*) from public.ibans_faux) as faux,
         (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || malgre_cle_fausse::text || malgre_verifie_ailleurs::text, ',' order by id) from public.ibans_confirmes) as drapeaux;
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/024_iban_malgre_alerte.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.ibans_confirmes) = confirmes and (select count(*) from public.ibans_faux) = faux
                               and (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || malgre_cle_fausse::text || malgre_verifie_ailleurs::text, ',' order by id) from public.ibans_confirmes) is not distinct from drapeaux
                          from avant_rejeu), true, 'A31-6 : 024 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_malgre_alerte'), 1, 'A31-6 : le déclencheur une seule fois');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.ibans_confirmes'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'iban_valide'), 1,
                       'A31-6 : une seule contrainte sur l''IBAN');
  perform pg_temp.egal(pg_get_indexdef('public.ibans_confirmes_actif_unique'::regclass) ~ '\(espace_id, iban, siren\) WHERE \(revoque_le IS NULL\)', true, 'A31-6 : index (espace, IBAN, SIREN)');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.confirmer_iban_alerte(uuid, text, uuid, text, text[], text, uuid)', 'execute'), false,
                       'A31-6 : 007 rejouée puis 024 : toujours pas pour le robot');
end $$;
