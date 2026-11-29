-- 30 : saisir un IBAN à la main et créer un fournisseur avant sa première facture (migration 028, PR A48 et A49 du 29/11/2026).
-- Données INVENTÉES : SIREN de test valides (pg_temp.siren), IBAN d'essai inventés de la banque 199xx, espaces espace-a / espace-b, e-mails @exemple.test.
-- A48-1 : saisir_iban : clé fausse refusée, état « a_verifier », journal (qui, par où), seconde saisie = la première, IBAN faux refusé,
--         « vérifié ailleurs » donne « suspect », ajout seul.
-- A48-3 : un IBAN saisi n'est jamais vérifié d'office ; « L'IBAN est exact » sans facture (confirmer_iban) le vérifie ; sans saisie : facture obligatoire.
-- A48-4 / A49-4 : la facture suivante qui porte cet IBAN le reconnaît (même fournisseur par son SIREN, IBAN vérifié, rien « à vérifier »).
-- A49-3 : creer_fournisseur : SIREN ou SIRET obligatoire (clé contrôlée), SIREN en double refusé avec l'identifiant de la fiche existante,
--         case cochée = vérifié (trace habituelle), case non cochée = à vérifier, déjà vérifié ailleurs = suspect (jamais vérifié d'office).
-- A48-2 / A49-5 : droits (porte seulement ; jamais robot_reflets, indicateurs ni public), cloisonnement A/B, mode d'emploi, registre, rejeu de 028.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7400001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7400002');
grant select on ids_a, ids_b to public;

-- IBAN d'essai inventés (banque 199xx, clés justes).
create temp table ibans (n int primary key, iban text);
insert into ibans values (1, 'FR7619901000010000000000113'), (2, 'FR7619902000020000000000203'), (3, 'FR7619903000030000000000390'),
                         (4, 'FR7619904000040000000000480'), (5, 'FR7619905000050000000000570');
grant select on ibans to public;
create or replace function pg_temp.ib(p int) returns text language sql as $$ select iban from ibans where n = p $$;
grant execute on function pg_temp.ib(int) to public;

-- ------------------------------------------------------------------ A48-1 : saisir un IBAN à la main
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); r record; v_n int; v_id uuid;
begin
  -- Clé fausse (dernier chiffre changé) : refusée, rien d'écrit.
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_four, 'FR7619901000010000000000114', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_four, 'pas un iban', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_four, pg_temp.ib(1), ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', gen_random_uuid(), pg_temp.ib(1), 'alice-marqa@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A48-1 : un refus n''écrit rien');
  -- Écrit avec des espaces et en minuscules : la base le range au format.
  select * into r from public.saisir_iban(v_four, lower(substr(pg_temp.ib(1), 1, 4) || ' ' || substr(pg_temp.ib(1), 5)), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat, 'a_verifier', 'A48-1 : un IBAN saisi arrive « à vérifier »');
  perform pg_temp.egal(r.existait, false, 'A48-1 : nouvelle saisie');
  perform pg_temp.egal((select iban || '|' || origine || '|' || saisi_par || '|' || par_ou || '|' || (saisi_le is not null)::text from public.ibans_saisis where id = r.saisie_id),
                       pg_temp.ib(1) || '|fiche|alice-marqa@exemple.test|ecran|true', 'A48-1 : qui, quand, par où');
  perform pg_temp.egal((select qui || '|' || (apres ->> 'etat') from public.journal_modifications where table_nom = 'ibans_saisis' and enregistrement_id = r.saisie_id and action = 'creation'),
                       'alice-marqa@exemple.test|a_verifier', 'A48-1 : journal');
  -- A48-3 : jamais vérifié d'office.
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(1)), 0, 'A48-3 : aucune vérification d''office');
  -- Seconde saisie du même IBAN : la première est rendue, rien d'écrit.
  v_id := r.saisie_id;
  v_n := (select count(*)::int from public.journal_modifications);
  select * into r from public.saisir_iban(v_four, pg_temp.ib(1), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.saisie_id, v_id, 'A48-1 : seconde saisie = la première');
  perform pg_temp.egal(r.existait, true, 'A48-1 : existait');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A48-1 : seconde saisie : rien d''écrit');
  -- Ajout seul.
  perform pg_temp.doit_echouer(format('update public.ibans_saisis set origine = %L where id = %L', 'creation', v_id), null); -- porte n'a pas le droit UPDATE (et le déclencheur ajout_seul arrête le propriétaire)
  -- Un IBAN déclaré faux pour ce SIREN ne se saisit pas.
  perform public.declarer_iban_faux(v_four, pg_temp.ib(2), null, 'Pas son compte MARQA', 'alice-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_four, pg_temp.ib(2), 'alice-marqa@exemple.test'), 'iban_declare_faux');
  -- L'IBAN vérifié par peupler (lu sur une facture) : déjà vérifié pour lui, rien n'est écrit.
  select * into r from public.saisir_iban(v_four, 'FR7630006000011234567890189', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat || '|' || r.existait::text || '|' || coalesce(r.saisie_id::text, 'vide'), 'verifie|true|vide', 'A48-1 : déjà vérifié pour lui : rien d''écrit');
end $$;

-- Fournisseur sans SIREN : refus.
do $$
declare v_sans uuid;
begin
  select a.entreprise_id into v_sans from public.creer_agence_et_fournisseur(null, null, 'Fournisseur sans SIREN MARQA', 'Agence sans SIREN', 'Ville', 'alice-marqa@exemple.test') a;
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_sans, pg_temp.ib(3), 'alice-marqa@exemple.test'), 'fournisseur_sans_siren');
end $$;

-- ------------------------------------------------------------------ A48-3 : « L'IBAN est exact » sans facture, seulement pour un IBAN saisi
do $$
declare v_four uuid := (select fournisseur_id from ids_a); r record;
begin
  -- Un IBAN jamais saisi pour ce fournisseur : la facture reste obligatoire (fonction et insertion directe).
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_four, pg_temp.ib(4), 'Appel au standard', 'alice-marqa@exemple.test'), 'facture_obligatoire');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, moyen_verification, confirme_par) values (%L, %L, %L, %L, %L)',
    v_four, (select siren from public.fournisseurs where id = v_four), pg_temp.ib(4), 'Appel au standard', 'alice-marqa@exemple.test'), 'facture_obligatoire');
  -- L'IBAN saisi : vérifié sans facture.
  select * into r from public.confirmer_iban(v_four, pg_temp.ib(1), null, 'Appel au 04 00 00 00 00 (standard MARQA)', 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.existait, false, 'A48-3 : vérifié');
  perform pg_temp.egal((select (facture_id is null)::text || '|' || confirme_par || '|' || moyen_verification || '|' || par_ou from public.ibans_confirmes where id = r.iban_id),
                       'true|alice-marqa@exemple.test|Appel au 04 00 00 00 00 (standard MARQA)|ecran', 'A48-3 : la trace habituelle, sans facture');
  perform pg_temp.egal((select statut from public.fournisseurs where id = v_four), 'verifie', 'A48-3 : fournisseur vérifié');
  -- Avec une facture : exactement comme avant (refus de 005 gardés).
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, %L, %L, %L)', v_four, pg_temp.ib(1), (select facture_id from ids_a), 'Appel', 'alice-marqa@exemple.test'), 'facture_iban_different');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, %L, %L, %L)', v_four, pg_temp.ib(1), gen_random_uuid(), 'Appel', 'alice-marqa@exemple.test'), 'facture_introuvable');
end $$;

-- « Vérifié ailleurs » donne « suspect » : l'IBAN 1, vérifié pour MARQA, saisi pour un autre fournisseur du même espace.
do $$
declare v_autre uuid; r record;
begin
  select f.fournisseur_id into v_autre from public.creer_fournisseur(pg_temp.siren('7400011'), 'Autre fournisseur MARQA', 'Ville autre', null, null, false, 'alice-marqa@exemple.test') f;
  select * into r from public.saisir_iban(v_autre, pg_temp.ib(1), 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat, 'suspect', 'A48-1 : déjà vérifié pour un autre fournisseur = suspect');
  perform pg_temp.egal(r.existait, false, 'A48-1 : la saisie suspecte est gardée');
  -- Et il ne se vérifie pas pour lui (même refus que pour un IBAN lu sur une facture).
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_autre, pg_temp.ib(1), 'Appel', 'alice-marqa@exemple.test'), 'iban_deja_confirme_ailleurs');
end $$;

-- ------------------------------------------------------------------ A49-3 : créer un fournisseur avant sa première facture
do $$
declare v_siren text := pg_temp.siren('7400021'); v_siren2 text := pg_temp.siren('7400022'); v_siren3 text := pg_temp.siren('7400023');
        v_siret text; r record; v_n int; v_detail text; v_hint text; v_existant uuid;
begin
  -- Un SIRET de ce SIREN dont la clé est juste (on cherche le premier).
  select v_siren || lpad(i::text, 5, '0') into v_siret from generate_series(10, 99999) i where public.luhn_valide(v_siren || lpad(i::text, 5, '0')) limit 1;
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', '', 'Nom', 'alice-marqa@exemple.test'), 'siren_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', '12345', 'Nom', 'alice-marqa@exemple.test'), 'siren_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', '123456789', 'Nom', 'alice-marqa@exemple.test'), 'siren_invalide');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', left(v_siret, 13) || ((right(v_siret, 1)::int + 1) % 10)::text, 'Nom', 'alice-marqa@exemple.test'), 'siret_invalide');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', v_siren, '  ', 'alice-marqa@exemple.test'), 'nom_obligatoire');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, %L, null, false, %L)', v_siren, 'Nom', 'pas-un-email', 'alice-marqa@exemple.test'), 'email_invalide');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, %L, false, %L)', v_siren, 'Nom', 'FR7619901000010000000000114', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, true, %L)', v_siren, 'Nom', 'alice-marqa@exemple.test'), 'verification_sans_iban');
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', v_siren, 'Nom', ''), 'qui_obligatoire');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A49-3 : un refus n''écrit rien');

  -- Case cochée : l'IBAN est vérifié, avec la trace habituelle (qui, quand, par où, motif) ; par le SIRET : l'agence a son SIRET et sa ville.
  select * into r from public.creer_fournisseur(substr(v_siret, 1, 3) || ' ' || substr(v_siret, 4), '  Ferronnerie   MARQA ', 'Valmoran', 'compta@ferronnerie.exemple.test', pg_temp.ib(3), true, 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'verifie', 'A49-3 : case cochée = vérifié');
  perform pg_temp.egal((select siren || '|' || nom || '|' || email || '|' || statut || '|' || par_ou from public.fournisseurs where id = r.fournisseur_id),
                       v_siren || '|Ferronnerie MARQA|compta@ferronnerie.exemple.test|verifie|ecran', 'A49-3 : la fiche');
  perform pg_temp.egal((select siret || '|' || coalesce(nom_agence, '') || '|' || ville from public.etablissements_fournisseur where id = r.agence_id), v_siret || '||Valmoran', 'A49-3 : l''agence (SIRET, ville)');
  perform pg_temp.egal((select origine from public.ibans_saisis where id = r.saisie_id), 'creation', 'A49-3 : saisie « creation »');
  perform pg_temp.egal((select (facture_id is null)::text || '|' || confirme_par || '|' || moyen_verification || '|' || par_ou || '|' || (confirme_le is not null)::text
                          from public.ibans_confirmes where fournisseur_id = r.fournisseur_id and revoque_le is null),
                       'true|alice-marqa@exemple.test|vérifié par téléphone à la création|ecran|true', 'A49-3 : la trace habituelle');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where qui = 'alice-marqa@exemple.test' and
                          ((table_nom = 'fournisseurs' and enregistrement_id = r.fournisseur_id and action = 'creation')
                           or (table_nom = 'ibans_saisis' and enregistrement_id = r.saisie_id and action = 'creation') or (table_nom = 'ibans_confirmes' and action = 'confirmer' and apres ->> 'iban' = pg_temp.ib(3)))),
                       3, 'A49-3 : journal (fiche, saisie, vérification)');

  -- SIREN en double (tapé comme SIREN, ou dans un SIRET) : refusé, avec l'identifiant de la fiche existante.
  v_existant := r.fournisseur_id;
  foreach v_detail in array array[v_siren, v_siret] loop
    begin
      perform * from public.creer_fournisseur(v_detail, 'Doublon', null, null, null, false, 'alice-marqa@exemple.test');
      raise exception 'A49-3 : le doublon aurait dû être refusé';
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
      perform pg_temp.egal(v_detail, 'fournisseur_existe', 'A49-3 : SIREN en double refusé');
      perform pg_temp.egal(v_hint, v_existant::text, 'A49-3 : l''identifiant de la fiche existante');
    end;
  end loop;
  -- Le fournisseur de peupler (né d'une facture) aussi.
  begin
    perform * from public.creer_fournisseur((select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)), 'Doublon', null, null, null, false, 'alice-marqa@exemple.test');
    raise exception 'A49-3 : le doublon aurait dû être refusé';
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
    perform pg_temp.egal(v_detail || '|' || v_hint, 'fournisseur_existe|' || (select fournisseur_id from ids_a)::text, 'A49-3 : fournisseur né d''une facture');
  end;

  -- Case non cochée : à vérifier ; par le SIREN seul, la ville sert de nom à l'agence.
  select * into r from public.creer_fournisseur(v_siren2, 'Plâtres MARQA', 'Ville MARQA 2', null, pg_temp.ib(4), false, 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'a_verifier', 'A49-3 : case non cochée = à vérifier');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(4)), 0, 'A49-3 : rien de vérifié');
  perform pg_temp.egal((select statut from public.fournisseurs where id = r.fournisseur_id), 'a_verifier', 'A49-3 : fournisseur à vérifier');
  perform pg_temp.egal((select coalesce(siret, '') || '|' || nom_agence || '|' || ville from public.etablissements_fournisseur where id = r.agence_id), '|Ville MARQA 2|Ville MARQA 2', 'A49-3 : agence sans SIRET');

  -- Case cochée, mais l'IBAN est déjà vérifié pour un autre fournisseur : suspect, jamais vérifié d'office.
  select * into r from public.creer_fournisseur(v_siren3, 'Copieur MARQA', null, null, pg_temp.ib(3), true, 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'suspect', 'A49-3 : déjà vérifié ailleurs = suspect');
  perform pg_temp.egal(r.agence_id, null::uuid, 'A49-3 : sans SIRET ni ville : pas d''agence');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(3) and revoque_le is null), 1, 'A49-3 : une seule vérification (l''autre fournisseur)');
  perform pg_temp.egal((select statut from public.fournisseurs where id = r.fournisseur_id), 'a_verifier', 'A49-3 : le copieur reste à vérifier');

  -- Sans IBAN : la fiche seule.
  select * into r from public.creer_fournisseur(pg_temp.siren('7400024'), 'Sans IBAN MARQA', null, null, '  ', false, 'alice-marqa@exemple.test');
  perform pg_temp.egal(coalesce(r.etat_iban, 'aucun') || '|' || coalesce(r.saisie_id::text, 'aucune'), 'aucun|aucune', 'A49-3 : sans IBAN');
end $$;

-- ------------------------------------------------------------------ A48-4 / A49-4 : la facture suivante reconnaît l'IBAN
do $$
declare v_four uuid; v_siren text := pg_temp.siren('7400021'); v_f uuid; v_f2 uuid; v_role text := current_user; v_n int;
begin
  v_four := (select id from public.fournisseurs where siren = v_siren);
  v_n := (select count(*)::int from public.fournisseurs);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Ferronnerie MARQA', 'F-A49', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', v_siren), 'iban', pg_temp.ib(3)))
  returning id into v_f;
  -- Le fournisseur « Plâtres » : IBAN saisi, pas encore vérifié.
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Plâtres MARQA', 'F-A48', 100, 20, 120, jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren('7400022')), 'iban', pg_temp.ib(4)))
  returning id into v_f2;
  perform pg_temp.redevenir(v_role, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs), v_n, 'A49-4 : la facture tombe sur un fournisseur connu (aucune fiche de plus)');
  perform pg_temp.egal((select fournisseur_siren || '|' || iban_normalise from public.factures where id = v_f), v_siren || '|' || pg_temp.ib(3), 'A49-4 : SIREN et IBAN lus');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs_a_verifier where fournisseur_id = v_four), 0, 'A49-4 : son IBAN déjà vérifié n''est pas « à vérifier »');
  perform pg_temp.egal((select statut from public.fournisseurs where id = v_four), 'verifie', 'A49-4 : fournisseur vérifié');
  -- A48-4 : l'IBAN saisi et pas encore vérifié est « à vérifier » sur la facture, comme un IBAN lu ; il se vérifie aussi par cette facture.
  perform pg_temp.egal((select count(*)::int from public.fournisseurs_a_verifier where iban = pg_temp.ib(4)), 1, 'A48-4 : même rapprochement qu''un IBAN lu');
  perform public.confirmer_iban((select id from public.fournisseurs where siren = pg_temp.siren('7400022')), pg_temp.ib(4), v_f2, 'Appel au 04 00 00 00 01', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.fournisseurs_a_verifier where iban = pg_temp.ib(4)), 0, 'A48-4 : vérifié par la facture');
end $$;

-- ------------------------------------------------------------------ A48-2 / A49-5 : cloisonnement A/B
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_four_a uuid := (select fournisseur_id from ids_a); r record;
begin
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', v_four_a, pg_temp.ib(5), 'alice-marqb@exemple.test'), 'fournisseur_introuvable');
  perform pg_temp.egal((select count(*)::int from public.ibans_saisis), 0, 'A48-2 : rien de l''espace A n''est visible');
  -- Le même SIREN que chez A se crée chez B (les doublons sont cherchés dans l'espace).
  select * into r from public.creer_fournisseur(pg_temp.siren('7400021'), 'Ferronnerie MARQB', null, null, pg_temp.ib(3), false, 'alice-marqb@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'a_verifier', 'A49-5 : chez B, l''IBAN vérifié chez A ne compte pas');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ A48-2 / A49-5 : n8n (robot_reflets) n'a pas ces gestes
do $$
begin
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', (select fournisseur_id from ids_a), pg_temp.ib(5), 'n8n'), null);
  perform pg_temp.doit_echouer(format('select * from public.creer_fournisseur(%L, %L, null, null, null, false, %L)', pg_temp.siren('7400029'), 'Robot', 'n8n'), null);
  perform pg_temp.doit_echouer(format('insert into public.ibans_saisis (fournisseur_id, siren, iban, origine, saisi_par) values (%L, %L, %L, %L, %L)',
    (select fournisseur_id from ids_a), (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)), pg_temp.ib(5), 'fiche', 'n8n'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  -- Une personne, jamais un robot seul : « n8n » refusé comme auteur d'une saisie.
  perform pg_temp.doit_echouer(format('select * from public.saisir_iban(%L, %L, %L)', (select fournisseur_id from ids_a), pg_temp.ib(5), 'n8n'), null);
end $$;

-- ------------------------------------------------------------------ Relecture Fable PR 831 (1/2) : sans facture, seule la porte vérifie un IBAN
-- Un IBAN saisi à la main pour un nouveau fournisseur : n8n (robot_reflets) ne peut ni le vérifier par confirmer_iban sans facture, ni écrire
-- la vérification directement ; la porte (une personne) le peut.
do $$
declare v_four uuid; v_n int;
begin
  select f.fournisseur_id into v_four from public.creer_fournisseur(pg_temp.siren('7400031'), 'Saisi sans facture MARQA', null, null, pg_temp.ib(5), false, 'alice-marqa@exemple.test') f;
  v_n := (select count(*)::int from public.ibans_confirmes);
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select * from public.confirmer_iban(%L, %L, null, %L, %L)', v_four, pg_temp.ib(5), 'Appel MARQA', 'n8n'), 'sans_facture_personne_seulement');
  perform pg_temp.doit_echouer(format('insert into public.ibans_confirmes (fournisseur_id, siren, iban, facture_id, moyen_verification, confirme_par) values (%L, %L, %L, null, %L, %L)',
    v_four, pg_temp.siren('7400031'), pg_temp.ib(5), 'Appel MARQA', 'n8n'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes), v_n, 'Fable 831 : n8n n''a rien vérifié sans facture');
  perform public.confirmer_iban(v_four, pg_temp.ib(5), null, 'Appel au 04 00 00 00 05 (standard MARQA)', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(5) and revoque_le is null and facture_id is null), 1, 'Fable 831 : la porte vérifie sans facture');
end $$;

-- ------------------------------------------------------------------ Relecture Fable PR 831 (2/2) : un IBAN déclaré faux chez un AUTRE fournisseur
-- ib(2) a été déclaré faux pour le fournisseur de ids_a (A48-1). Saisi pour un autre fournisseur : « suspect » ; la case « vérifié au téléphone »
-- ne le vérifie pas.
do $$
declare r record; v_n int;
begin
  v_n := (select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(2));
  select * into r from public.creer_fournisseur(pg_temp.siren('7400032'), 'Faux ailleurs MARQA', null, null, pg_temp.ib(2), true, 'alice-marqa@exemple.test');
  perform pg_temp.egal(r.etat_iban, 'suspect', 'Fable 831 : déclaré faux ailleurs = suspect à la création');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where iban = pg_temp.ib(2)), v_n, 'Fable 831 : la case cochée ne vérifie pas un IBAN déclaré faux ailleurs');
  perform pg_temp.egal(public.etat_iban_saisi(pg_temp.siren('7400032'), pg_temp.ib(2)), 'suspect', 'Fable 831 : etat_iban_saisi');
  select s.etat into r from public.saisir_iban((select id from public.fournisseurs where siren = pg_temp.siren('7400031')), pg_temp.ib(2), 'alice-marqa@exemple.test') s;
  perform pg_temp.egal(r.etat, 'suspect', 'Fable 831 : saisi depuis la fiche d''un autre fournisseur = suspect');
end $$;

-- ------------------------------------------------------------------ Droits, mode d'emploi, registre, contrôle des clés métier
reset role;
do $$
declare f text; r text;
begin
  foreach f in array array['public.saisir_iban(uuid, text, text, uuid)', 'public.creer_fournisseur(text, text, text, text, text, boolean, text, uuid)',
                           'public.enregistrer_iban_saisi(uuid, text, text, text, uuid)'] loop
    foreach r in array array['public', 'robot_reflets', 'indicateurs'] loop
      if has_function_privilege(r, f, 'EXECUTE') then raise exception 'Droits : % ouverte à %', f, r; end if;
    end loop;
    if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'Droits : % refusée à porte', f; end if;
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.ibans_saisis', 'INSERT') and not has_table_privilege('porte', 'public.ibans_saisis', 'UPDATE')
                       and not has_table_privilege('robot_reflets', 'public.ibans_saisis', 'INSERT') and has_table_privilege('robot_reflets', 'public.ibans_saisis', 'SELECT'),
                       true, 'Droits de la table');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'aucune fonction security definer');
  perform pg_temp.egal((select creer::text || '|' || phrase_sans_creer from public.mode_emploi_objets where objet = 'ibans_saisis'),
                       'false|Un IBAN se saisit depuis la fiche du fournisseur, avec le bouton « Saisir l''IBAN (RIB reçu à part) ».', 'mode d''emploi');
  perform pg_temp.egal((select nature || '|' || raison_sans_cle_metier from public.registre_tables where nom_table = 'ibans_saisis'), 'source|Ajout seul : aucune ligne ne se modifie.', 'registre');
  -- Comme 22 et 23 après la PR 825 (025 cadenasse le code des chantiers : la liste devient vide). Tant que 825 n'est pas fusionnée, « chantiers »
  -- y reste : on compte donc tout ce qui n'est pas « chantiers » (0 avant comme après 825 ; 028 n'ajoute rien à la liste).
  perform pg_temp.egal((select count(*) from public.controle_cles_metier() where table_nom <> 'chantiers'), 0::bigint, 'contrôle des clés métier : 028 n''ajoute rien');
end $$;

-- ------------------------------------------------------------------ 028 rejouée sur une base remplie ne change rien
create temp table avant_028 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || iban, ',' order by id) from public.ibans_saisis) as saisis,
         (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) as verifs;
\ir ../migrations/028_iban_saisi_et_fournisseur_cree.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || iban, ',' order by id) from public.ibans_saisis) is not distinct from saisis
                               and (select string_agg(id::text || ':' || coalesce(facture_id::text, ''), ',' order by id) from public.ibans_confirmes) is not distinct from verifs
                          from avant_028), true, '028 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname = 'ad_iban_sans_facture'), 1, 'un seul déclencheur');
end $$;
