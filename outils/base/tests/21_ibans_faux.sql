-- 21 : les IBAN déclarés FAUX et le type des retraits de vérification (migration 019, PR A15-1 du 28/11/2026). Données INVENTÉES
-- (IBAN d'exemple publics, valides : clé mod 97 ; espaces espace-a / espace-b ; e-mails @exemple.test).
-- I1 : ibans_faux au registre, ajout seul, droits exacts des trois rôles, cloisonnement A/B, suppression refusée, journal, par où.
-- I2 : revoquer_iban_type contrôle le type ; revoquer_iban (005, ancienne voie) écrit « non_precise » et garde ses refus ; après un
--      rejeu de 005 SEULE, une révocation écrit toujours son type.
-- I3 : declarer_iban_faux : ligne ajoutée, vérification active retirée dans la même transaction (type « autre », motif « IBAN faux : … »),
--      chaque refus avec son detail.
-- I4 : confirmer_iban d'un IBAN déclaré faux → iban_declare_faux (personne ET ancienne voie de n8n).
-- I5 (partie base) : 019 rejouée sur une base remplie ne perd ni ne change rien.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ I3 : déclarer faux un IBAN vérifié
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_id uuid; v_four uuid := (select fournisseur_id from ids_a); v_f uuid := (select facture_id from ids_a); v_c public.ibans_confirmes%rowtype;
begin
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where fournisseur_id = v_four and revoque_le is null), 1, 'I3 : une vérification active au départ');
  v_id := public.declarer_iban_faux(v_four, 'fr76 3000 6000 0112 3456 7890 189', v_f, '  Le gérant dit que ce n''est pas son compte  ', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), 1, 'I3 : une déclaration');
  perform pg_temp.egal((select iban || '|' || siren || '|' || reponse || '|' || declare_par || '|' || par_ou || '|' || facture_id::text from public.ibans_faux where id = v_id),
                       'FR7630006000011234567890189|' || (select siren from public.fournisseurs where id = v_four) || '|Le gérant dit que ce n''est pas son compte|alice-marqa@exemple.test|ecran|' || v_f::text,
                       'I3 : IBAN normalisé, SIREN du fournisseur, réponse sans espaces autour, qui, par où');
  select * into v_c from public.ibans_confirmes where fournisseur_id = v_four;
  perform pg_temp.egal(v_c.revoque_le is not null, true, 'I3 : la vérification active est retirée dans la même transaction');
  perform pg_temp.egal(v_c.motif_revocation_type, 'autre', 'I3 : type « autre »');
  perform pg_temp.egal(v_c.motif_revocation, 'IBAN faux : Le gérant dit que ce n''est pas son compte', 'I3 : motif « IBAN faux : … »');
  perform pg_temp.egal(v_c.revoque_par, 'alice-marqa@exemple.test', 'I3 : retirée par la même personne');
  perform pg_temp.egal((select statut from public.fournisseurs where id = v_four), 'a_verifier', 'I3 : statut du fournisseur recalculé');
  -- I1 : journal (automatique et nommé), sans rien d'autre.
  perform pg_temp.egal((select string_agg(action || ':' || qui, ',' order by id) from public.journal_modifications where table_nom = 'ibans_faux' and enregistrement_id = v_id),
                       'insert:alice-marqa@exemple.test,creation:alice-marqa@exemple.test', 'I1 : journal de la déclaration');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'ibans_confirmes' and enregistrement_id = v_c.id and action = 'revoquer'), 1,
                       'I3 : le retrait est au journal');
  -- Sans facture : permis (et une 2e déclaration du même IBAN aussi : pas d'unicité, la plus récente fait foi).
  perform public.declarer_iban_faux(v_four, 'FR7630006000011234567890189', null, 'Deuxième avis', 'bob@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.ibans_faux where iban = 'FR7630006000011234567890189'), 2, 'I3 : deux déclarations permises');
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where fournisseur_id = v_four), 1, 'I3 : rien à retirer la 2e fois');
end $$;

-- I3 : chaque refus avec son detail (rien n'est écrit).
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_f uuid := (select facture_id from ids_a); v_autre uuid; v_sans uuid; v_n int;
begin
  v_n := (select count(*)::int from public.ibans_faux);
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', v_four, 'DE89370400440532013000', 'Raison', ''), 'qui_obligatoire');
  -- Depuis 024 (A31), une clé fausse se déclare fausse ; un format impossible reste refusé.
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', v_four, 'DE8937040044', 'Raison', 'alice-marqa@exemple.test'), 'iban_invalide');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', v_four, 'DE89370400440532013000', ' ab ', 'alice-marqa@exemple.test'), 'reponse_obligatoire');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', v_four, 'DE89370400440532013000', repeat('x', 501), 'alice-marqa@exemple.test'), 'reponse_obligatoire');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', gen_random_uuid(), 'DE89370400440532013000', 'Raison', 'alice-marqa@exemple.test'), 'fournisseur_introuvable');
  insert into public.fournisseurs (nom) values ('Sans SIREN MARQA') returning id into v_sans;
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', v_sans, 'DE89370400440532013000', 'Raison', 'alice-marqa@exemple.test'), 'fournisseur_sans_siren');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, %L, %L, %L)', v_four, 'DE89370400440532013000', gen_random_uuid(), 'Raison', 'alice-marqa@exemple.test'), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, %L, %L, %L)', v_four, 'DE89370400440532013000', v_f, 'Raison', 'alice-marqa@exemple.test'), 'facture_iban_different');
  select a.entreprise_id into v_autre from public.creer_agence_et_fournisseur(pg_temp.siren('7300003') || '00012', null, 'Autre MARQA', 'Agence autre', 'Ville', 'alice-marqa@exemple.test') a;
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, %L, %L, %L)', v_autre, 'FR7630006000011234567890189', v_f, 'Raison', 'alice-marqa@exemple.test'), 'facture_fournisseur_different');
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), v_n, 'I3 : un refus n''écrit rien');
end $$;

-- ------------------------------------------------------------------ I4 : un IBAN déclaré faux ne se vérifie plus
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_f uuid := (select facture_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('select public.confirmer_iban(%L, %L, %L, %L, %L)', v_four, 'FR7630006000011234567890189', v_f, 'Appel au gérant', 'alice-marqa@exemple.test'),
                               'iban_declare_faux');
  -- Même refus par l'ancienne voie de n8n (rôle robot_reflets : il lit la table des IBAN faux).
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('select public.confirmer_iban(%L, %L, %L, %L, %L)', v_four, 'FR7630006000011234567890189', v_f, 'Appel au gérant', 'alice-marqa@exemple.test'),
                               'iban_declare_faux');
  -- n8n ne déclare pas lui-même : aucun droit d'ajout direct.
  perform pg_temp.doit_echouer(format('insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par) values (%L, %L, %L, %L, %L)',
                                      v_four, (select siren from public.fournisseurs where id = v_four), 'DE89370400440532013000', 'Raison', 'alice-marqa@exemple.test'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ I1 : ajout seul, suppression refusée, heure et personne posées par la base
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_siren text; v_id uuid;
begin
  v_siren := (select siren from public.fournisseurs where id = v_four);
  -- La porte n'a ni UPDATE ni DELETE (droits) ; et même l'administrateur est arrêté par le déclencheur « ajout seul » (plus bas).
  perform pg_temp.doit_echouer('update public.ibans_faux set reponse = ''Changée''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.ibans_faux', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par) values (%L, %L, %L, %L, %L)',
                                      v_four, v_siren, 'DE89370400440532013000', 'Raison', 'n8n'), 'MESSAGE:ibans_faux_declare_par_liste');
  insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par, declare_le)
  values (v_four, v_siren, 'GB82WEST12345698765432', 'Raison directe', 'alice-marqa@exemple.test', timestamptz '2020-01-01') returning id into v_id;
  perform pg_temp.egal((select declare_le > now() - interval '1 hour' from public.ibans_faux where id = v_id), true, 'I1 : l''heure est celle de la base');
  perform pg_temp.egal((select cree_par from public.ibans_faux where id = v_id), 'alice-marqa@exemple.test', 'I1 : cree_par posé par la base');
end $$;

-- ------------------------------------------------------------------ I1 : cloisonnement
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), 0, 'I1 : l''espace B ne voit rien de A');
  perform pg_temp.doit_echouer(format('select public.declarer_iban_faux(%L, %L, null, %L, %L)', (select fournisseur_id from ids_a), 'FR7630006000011234567890189', 'Raison', 'alice-marqb@exemple.test'),
                               'fournisseur_introuvable');
  -- L'IBAN déclaré faux dans A reste vérifiable dans B (une autre maison).
  perform pg_temp.egal((select count(*)::int from public.ibans_confirmes where revoque_le is null), 1, 'I1 : la vérification de B est intacte');
end $$;

-- ------------------------------------------------------------------ I2 : revoquer_iban_type et l'ancienne voie
do $$
declare v_c uuid := (select id from public.ibans_confirmes where revoque_le is null); v_n uuid;
  v_four uuid := (select fournisseur_id from ids_b); v_f uuid := (select facture_id from ids_b);
begin
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, %L, %L)', v_c, 'Changement de banque', 'inconnu', 'alice-marqb@exemple.test'), 'type_revocation_inconnu');
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, null, %L)', v_c, 'Changement de banque', 'alice-marqb@exemple.test'), 'type_revocation_inconnu');
  -- Les anciennes règles de revoquer_iban (005), par la nouvelle fonction.
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, %L, %L)', v_c, 'Changement de banque', 'iban_change', ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, %L, %L)', v_c, 'ab', 'iban_change', 'alice-marqb@exemple.test'), 'motif_revocation_obligatoire');
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, %L, %L)', gen_random_uuid(), 'Changement de banque', 'iban_change', 'alice-marqb@exemple.test'), 'iban_confirme_introuvable');
  perform public.revoquer_iban_type(v_c, 'Le fournisseur a changé d''IBAN : nouvelle banque', 'iban_change', 'alice-marqb@exemple.test');
  perform pg_temp.egal((select motif_revocation_type || '|' || motif_revocation from public.ibans_confirmes where id = v_c),
                       'iban_change|Le fournisseur a changé d''IBAN : nouvelle banque', 'I2 : type iban_change écrit');
  perform pg_temp.egal(coalesce(current_setting('app.revocation_iban_type', true), ''), '', 'I2 : le réglage est remis à vide');
  perform pg_temp.doit_echouer(format('select public.revoquer_iban_type(%L, %L, %L, %L)', v_c, 'Changement de banque', 'iban_change', 'alice-marqb@exemple.test'), 'iban_deja_revoque');
  perform pg_temp.egal((select statut from public.fournisseurs where id = v_four), 'a_verifier', 'I2 : statut recalculé');
  -- Un IBAN retiré « changé » (pas faux) se vérifie de nouveau ; l'ancienne voie (revoquer_iban de 005) écrit « non_precise ».
  select iban_id into v_n from public.confirmer_iban(v_four, 'FR7630006000011234567890189', v_f, 'Appel au gérant', 'alice-marqb@exemple.test');
  perform public.revoquer_iban(v_n, 'Ancienne voie', 'alice-marqb@exemple.test');
  perform pg_temp.egal((select motif_revocation_type from public.ibans_confirmes where id = v_n), 'non_precise', 'I2 : l''ancienne voie écrit non_precise');
  perform pg_temp.doit_echouer(format('select public.revoquer_iban(%L, %L, %L)', v_n, 'Encore', 'alice-marqb@exemple.test'), 'iban_deja_revoque');
  -- Le type ne se pose jamais à la main sur une vérification active ou retirée (garde de 004).
  perform pg_temp.doit_echouer(format('update public.ibans_confirmes set motif_revocation_type = ''iban_change'' where id = %L', v_n), 'iban_confirme_fige');
end $$;

-- I2 (correction Fable 3) : 005 rejouée SEULE (comme le fait toute installation qui rejoue 001 à 019) ne casse pas le type.
reset role;
\ir ../migrations/005_fonctions_metier.sql
set role porte;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$
declare v_n uuid; v_four uuid := (select fournisseur_id from ids_b); v_f uuid := (select facture_id from ids_b);
begin
  select iban_id into v_n from public.confirmer_iban(v_four, 'FR7630006000011234567890189', v_f, 'Appel au gérant', 'alice-marqb@exemple.test');
  perform public.revoquer_iban_type(v_n, 'Le fournisseur a changé d''IBAN', 'iban_change', 'alice-marqb@exemple.test');
  perform pg_temp.egal((select motif_revocation_type from public.ibans_confirmes where id = v_n), 'iban_change', 'I2 : après un rejeu de 005, le type est toujours écrit');
end $$;

-- ------------------------------------------------------------------ I1 : registre, droits, mode d'emploi
reset role;
do $$
declare v text;
begin
  perform pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');   -- comme Cloud SQL : la sécurité par ligne s'applique à l'administrateur
  perform pg_temp.doit_echouer('update public.ibans_faux set reponse = ''Changée''', 'ajout_seul');
  perform pg_temp.doit_echouer('delete from public.ibans_faux', 'suppression_interdite');
  perform pg_temp.egal((select nature || '|' || explication from public.registre_tables where nom_table = 'ibans_faux'),
                       'source|Les IBAN déclarés faux par une personne (avec la raison). Ajout seul.', 'I1 : registre');
  select string_agg(r || ' ' || d, ', ' order by r, d) into v
    from unnest(array['porte', 'robot_reflets', 'indicateurs']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) d
   where has_table_privilege(r, 'public.ibans_faux', d);
  perform pg_temp.egal(v, 'indicateurs SELECT, porte INSERT, porte SELECT, robot_reflets SELECT', 'I1 : droits exacts des trois rôles');
  perform pg_temp.egal((select count(*)::int from unnest(array['porte', 'robot_reflets', 'indicateurs']) r
                         where has_function_privilege(r, 'public.declarer_iban_faux(uuid, text, uuid, text, text, uuid)', 'execute')
                           and has_function_privilege(r, 'public.revoquer_iban_type(uuid, text, text, text, uuid)', 'execute')), 3, 'I1 : fonctions exécutables');
  perform pg_temp.egal((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and prosecdef), 0, 'I1 : aucune fonction security definer');
  perform pg_temp.egal((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.ibans_faux'::regclass), true, 'I1 : sécurité par ligne forcée');
  -- Mode d'emploi : « + » refusé, phrase du lexique sur les IBAN vérifiés, ajout seul sur les déclarations.
  perform pg_temp.egal((select creer::text || '|' || phrase_sans_creer from public.mode_emploi_objets where objet = 'ibans_faux'),
                       'false|Un IBAN se déclare faux avec le bouton « L''IBAN est faux » de la fiche du fournisseur.', 'I1 : objet du mode d''emploi');
  perform pg_temp.egal((select phrase_cadenas from public.mode_emploi_champs where objet = 'ibans_confirmes' and champ = 'iban'),
                       'L''IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J''ai vérifié / J''ai appelé » (L''IBAN est exact, L''IBAN est faux, Le fournisseur a changé d''IBAN).',
                       'I1 : phrase du cadenas des IBAN (lexique)');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'ibans_confirmes' and phrase_cadenas ~ '(révoque|confirmé)'), 0,
                       'I1 : plus aucun ancien mot dans les cadenas des IBAN');
  perform pg_temp.egal((select phrase_cadenas from public.mode_emploi_champs where objet = 'fournisseurs' and champ = 'siren'),
                       'Le SIREN d''une entreprise se remplit une fois ; ensuite il ne change plus.', 'I1 : phrase du SIREN inchangée');
  perform pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'ibans_faux' and modifiable = 'non'),
                       (select count(*)::int from pg_attribute where attrelid = 'public.ibans_faux'::regclass and attnum > 0 and not attisdropped), 'I1 : chaque champ cadenassé');
end $$;

-- ------------------------------------------------------------------ I5 (partie base) : 019 rejouée sur une base remplie ne change rien
create temp table avant_rejeu as
  select (select count(*) from public.ibans_faux) as faux, (select count(*) from public.ibans_confirmes) as confirmes,
         (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || motif_revocation_type, ',' order by id) from public.ibans_confirmes) as types;
\ir ../migrations/019_ibans_faux.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.ibans_faux) = faux and (select count(*) from public.ibans_confirmes) = confirmes
                               and (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || motif_revocation_type, ',' order by id) from public.ibans_confirmes) is not distinct from types
                          from avant_rejeu), true, 'I5 : 019 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.ibans_confirmes'::regclass and tgname in ('ab_iban_type_revocation', 'ac_iban_pas_faux')), 2,
                       'I5 : chaque déclencheur une seule fois');
end $$;
