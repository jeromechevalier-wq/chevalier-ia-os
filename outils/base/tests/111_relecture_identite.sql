-- 111 : la RELECTURE D'IDENTITÉ (migration 111). La base n'accepte qu'une chose : ajouter le SIREN (et le SIRET, et la TVA qui manquait) d'une facture « À valider » sans SIREN, jamais corrigée,
-- jamais décidée, sans fournisseur choisi, dont la lecture est finie et ne doute pas du fournisseur ; le scan est la copie EXACTE du scan affiché. Chaque contrôle porte le numéro du point du brief.
-- Données INVENTÉES seulement. Exemples à 100 €.
\ir aides.inc
set lock_timeout = '20s';

create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
-- Une facture « À valider » reçue par le robot n8n : sans SIREN (sauf p_siren), avec un nom et une adresse ; p_extra est ajouté à l'analyse.
create or replace function pg_temp.recue(p_numero text, p_siren text default null, p_extra jsonb default '{}') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Exemple', p_numero, date '2026-11-02', 100, 20, 120, 'f/' || gen_random_uuid() || '.pdf',
          jsonb_build_object('numero', p_numero, 'iban', null, 'avertissements', '[]'::jsonb,
                             'fournisseur', jsonb_build_object('nom', 'Fournisseur Exemple', 'siren', p_siren, 'siret', null, 'adresse', '1 rue Inventée')) || p_extra)
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_f;
end $$;
-- Le scan « relecture:identite » que ferait le serveur : la copie du dernier scan, son fournisseur complété de p_ajout (siren, siret, tva...), plus le repère.
-- p_o : changements pour les essais de refus (fournisseur, numero, montant_ht, fichier_path, extraction entière, plus = clés ajoutées à l'analyse).
create or replace function pg_temp.ident(p_f uuid, p_ajout jsonb, p_o jsonb default '{}', p_ref text default null, p_role text default 'robot_lecture') returns void language plpgsql as $$
begin
  perform set_config('app.utilisateur', case when p_role = 'robot_lecture' then 'robot:lecture' when p_role = 'porte' then 'alice@exemple.test' else 'n8n' end, false);
  perform set_config('app.par_ou', case when p_role = 'robot_lecture' then 'robot:lecture' when p_role = 'porte' then 'ecran' else 'n8n' end, false);
  execute format('set role %I', p_role);
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
    select 'relecture:identite', coalesce(p_ref, s.facture_id || '/' || s.id), s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe,
           coalesce(p_o ->> 'fichier_path', s.fichier_path), coalesce(p_o ->> 'fournisseur', s.fournisseur), coalesce(p_o ->> 'numero', s.numero), s.date_facture,
           coalesce((p_o ->> 'montant_ht')::numeric, s.montant_ht), s.montant_tva, s.montant_ttc, s.type_document,
           coalesce(p_o -> 'extraction',
                    s.extraction || jsonb_build_object('fournisseur', (case when jsonb_typeof(s.extraction -> 'fournisseur') = 'object' then s.extraction -> 'fournisseur' else '{}'::jsonb end) || p_ajout,
                                                       'relecture_identite', jsonb_build_object('scan', s.id)) || coalesce(p_o -> 'plus', '{}'::jsonb)),
           s.extraction_erreur
      from public.factures_scans s where s.facture_id = p_f order by s.rang desc limit 1;
  exception when others then
    reset role;
    perform set_config('app.utilisateur', 'alice@exemple.test', false);
    perform set_config('app.par_ou', 'ecran', false);
    set role porte;
    raise;
  end;
  reset role;
  set role porte;
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
-- Un scan de plus, posé par n8n (lecture ratée, courriel en attente de lecture, lecture plus récente).
create or replace function pg_temp.scan_n8n(p_f uuid, p_source text, p_extraction jsonb, p_erreur text default null) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, extraction, extraction_erreur, numero, fournisseur, date_facture, montant_ht, montant_tva, montant_ttc)
  select coalesce(p_source, 'n8n'), gen_random_uuid()::text, p_f, s.fichier_path, p_extraction, p_erreur, s.numero, s.fournisseur, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc
    from public.factures_scans s where s.facture_id = p_f order by s.rang desc limit 1;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');

-- ------------------------------------------------------------------ 2 : le cas nominal ; la fiche reçoit le SIREN (recalage existant) ; une seconde fois : refusé
do $$
declare v_s text := pg_temp.siren('1110001'); v_f uuid; v_n int;
begin
  v_f := pg_temp.recue('I-1');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_f), true, '2 : pas de SIREN au départ');
  perform pg_temp.ident(v_f, jsonb_build_object('siren', v_s, 'siret', v_s || '00012', 'tva', 'FR00' || v_s), jsonb_build_object('plus', jsonb_build_object('origine_identifiant', 'siret_texte')));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), 2, '2 : un scan de plus, l''ancien intact');
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_f), v_s, '2 : la fiche reçoit le SIREN par le déclencheur existant');
  perform pg_temp.egal((select (fournisseur_siren = v_s and par_ou = 'robot:lecture')::text from public.factures_scans where facture_id = v_f and source_nom = 'relecture:identite'), 'true',
                       '2 : le scan porte la clé calculée et la voie du robot de lecture');
  perform pg_temp.egal((select extraction #>> '{fournisseur,nom}' from public.factures_scans where facture_id = v_f and source_nom = 'relecture:identite'), 'Fournisseur Exemple', '2 : le nom ne change pas');
  select count(*) into v_n from public.factures_scans where facture_id = v_f;
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), v_n, '2 : une seconde fois (SIREN présent) : refusé');
  perform set_config('essai.nominal', v_f::text, false);
end $$;

-- ------------------------------------------------------------------ 2 : chaque changement interdit est refusé (une valeur vide refuse)
do $$
declare
  v_s text := pg_temp.siren('1110011'); v_a text := pg_temp.siren('1110021'); v_f uuid; v_g uuid; v_n int; v_bon jsonb; v_cas jsonb;
begin
  v_f := pg_temp.recue('I-2');
  v_bon := jsonb_build_object('siren', v_s, 'siret', v_s || '00012');
  select count(*) into v_n from public.factures_scans where facture_id = v_f;
  -- Références : d'une autre fiche, pas le scan affiché, mal formée.
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L, %L)', v_f, v_bon, '{}', gen_random_uuid() || '/' || gen_random_uuid()), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L, %L)', v_f, v_bon, '{}', v_f || '/' || gen_random_uuid()), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L, %L)', v_f, v_bon, '{}', v_f || '/identite-1'), 'relecture_refusee');
  -- Le document : montant, numéro, nom (colonne), fichier.
  foreach v_cas in array array['{"montant_ht": 101}', '{"numero": "I-9"}', '{"fournisseur": "Un Autre Nom"}', '{"fichier_path": "f/autre.pdf"}']::jsonb[] loop
    perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L)', v_f, v_bon, v_cas), 'relecture_refusee');
  end loop;
  -- L'analyse : une autre clé, le nom, l'adresse, un n° de TVA de l'UE, une clé de doute.
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L)', v_f, v_bon, '{"plus": {"iban": "FR7630006000011234567890189"}}'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, v_bon || '{"nom": "Un Autre Nom"}'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, v_bon || '{"adresse": "Ailleurs"}'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, v_bon || '{"tva_ue": "DE123456789"}'), 'relecture_refusee');
  -- Le SIREN : clé fausse, 8 chiffres, absent ; SIRET d'une autre entreprise, SIRET de 13 chiffres.
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', left(v_s, 8) || ((right(v_s, 1)::int + 1) % 10)::text)), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', left(v_s, 8))), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siret', null)), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s, 'siret', v_a || '00012')), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s, 'siret', v_s || '0001')), 'relecture_refusee');
  -- Extraction qui n'est pas un objet ; fournisseur qui n'est pas un objet.
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L)', v_f, v_bon, '{"extraction": [1]}'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L)', v_f, v_bon, jsonb_build_object('plus', jsonb_build_object('fournisseur', v_s))), 'relecture_refusee');
  -- Les autres rôles ne peuvent pas écrire « relecture:identite » (ni n8n, ni la porte).
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L, null, %L)', v_f, v_bon, '{}', 'robot_reflets'), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L, %L, null, %L)', v_f, v_bon, '{}', 'porte'), null);   -- la porte n'a même pas le droit d'ajouter un scan
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), v_n, '2 : aucun scan écrit par ces refus');
  -- Le cadenas n'est pas un mur : la même facture passe avec un ajout juste.
  perform pg_temp.ident(v_f, v_bon);
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_f), v_s, '2 : accepté avec l''ajout juste');

  -- TVA : complétée seulement (la même, ou ajoutée si elle manquait).
  v_g := pg_temp.recue('I-3', null, jsonb_build_object('fournisseur', jsonb_build_object('nom', 'Fournisseur Exemple', 'siren', null, 'siret', null, 'adresse', '1 rue Inventée', 'tva', 'FR00' || v_a)));
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_g, jsonb_build_object('siren', v_a, 'tva', 'FR99' || v_a)), 'relecture_refusee');
  perform pg_temp.ident(v_g, jsonb_build_object('siren', v_a, 'tva', 'FR00' || v_a));
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_g), v_a, '2 : la même TVA, SIRET vide : accepté');
end $$;

-- 2 : ancien « fournisseur » absent de l'analyse : objet vide, le SIREN s'ajoute seul.
do $$
declare v_s text := pg_temp.siren('1110031'); v_f uuid;
begin
  v_f := pg_temp.recue('I-4', null, '{"fournisseur": null}');
  perform pg_temp.ident(v_f, jsonb_build_object('siren', v_s));
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_f), v_s, '2 : ancien fournisseur absent : accepté');
end $$;

-- 2 : scan affiché qui doute (inversion, fournisseur écarté, doute), ou déjà avec un SIRET / un n° de TVA de l'UE.
do $$
declare v_s text := pg_temp.siren('1110041'); v_f uuid; v_cle text;
begin
  foreach v_cle in array array['inversion', 'fournisseur_ecarte', 'fournisseur_doute'] loop
    v_f := pg_temp.recue('D-' || v_cle, null, jsonb_build_object(v_cle, jsonb_build_object('nom', 'x')));
    perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  end loop;
  v_f := pg_temp.recue('D-ue', null, jsonb_build_object('fournisseur', jsonb_build_object('nom', 'Fournisseur Exemple', 'tva_ue', 'DE123456789')));
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  v_f := pg_temp.recue('D-siret', null, jsonb_build_object('fournisseur', jsonb_build_object('nom', 'Fournisseur Exemple', 'siret', '1234')));
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s, 'siret', null)), 'relecture_refusee');
end $$;

-- 2 : décidée, rouverte, archivée, corrigée (en vigueur), SIREN ou numéro corrigé puis annulé, lecture ratée, lecture normale pas finie.
do $$
declare
  v_s text := pg_temp.siren('1110051'); v_f uuid; v_a uuid; v_c uuid; v_e uuid; v_ag uuid; v_ch uuid;
begin
  select x.agence_id into v_ag from public.creer_agence_et_fournisseur(pg_temp.siren('1110061') || '00012', null, 'Fournisseur Décidé', 'Agence Décidée', 'Ville', 'alice@exemple.test') x;
  v_ch := public.creer_chantier('Chantier Exemple', null, 'Client Exemple', null, 5000, 'en_cours', null, null, 'alice@exemple.test');
  v_f := pg_temp.recue('C-1');
  perform public.decider_facture(v_f, 'accepter', v_ag, v_ch, null, null, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  perform public.rouvrir_facture(v_f, 'Erreur', 'alice@exemple.test');
  perform pg_temp.egal(public.statut_de_facture(v_f)::text, 'a_valider', '2 : rouverte = À valider');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_f, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  v_a := pg_temp.recue('C-2');
  perform public.decider_facture(v_a, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  perform public.archiver_facture(v_a, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_a, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  v_c := pg_temp.recue('C-3');
  perform public.corriger_champ(v_c, 'montant_ht', '99');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_c, jsonb_build_object('siren', v_s)), 'relecture_refusee');
  -- Correction annulée d'un AUTRE champ : relue (comme 089).
  perform public.revenir_valeur_lue(v_c, null, 'montant_ht', null);
  perform pg_temp.ident(v_c, jsonb_build_object('siren', v_s));
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_c), v_s, '2 : correction d''un autre champ annulée : relue');
  -- SIREN corrigé puis annulé : refusé quand même (jamais une décision humaine contredite) ; idem pour le numéro.
  v_e := pg_temp.recue('C-4');
  perform public.corriger_champ(v_e, 'siren', pg_temp.siren('1110071'));
  perform public.revenir_valeur_lue(v_e, null, 'siren', null);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_e), false, '2 : la correction du SIREN est annulée');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_e, jsonb_build_object('siren', pg_temp.siren('1110081'))), 'relecture_refusee');
  v_e := pg_temp.recue('C-5');
  perform public.corriger_champ(v_e, 'numero', 'C-55');
  perform public.revenir_valeur_lue(v_e, null, 'numero', null);
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_e, jsonb_build_object('siren', pg_temp.siren('1110091'))), 'relecture_refusee');
  -- Lecture affichée ratée (dernier scan en erreur).
  v_e := pg_temp.recue('C-6');
  perform pg_temp.scan_n8n(v_e, null, null, 'Lecture impossible');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_e, jsonb_build_object('siren', pg_temp.siren('1110101'))), 'relecture_refusee');
  -- Lecture normale pas finie : un scan « courriel:courrier » sans sa « lecture:courrier », puis une lecture affichée correcte par-dessus.
  v_e := pg_temp.recue('C-7');
  perform pg_temp.scan_n8n(v_e, 'courriel:courrier', null);
  perform pg_temp.scan_n8n(v_e, null, (select extraction from public.factures_scans where facture_id = v_e order by rang limit 1));
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_e, jsonb_build_object('siren', pg_temp.siren('1110111'))), 'relecture_refusee');
end $$;

-- 2 [Fable 2] : un fournisseur déjà choisi sur la fiche fait foi : refusé.
reset role;
select set_config('app.utilisateur', 'migration', false);
do $$
declare v_four uuid; v_f uuid;
begin
  select x.entreprise_id into v_four from public.creer_agence_et_fournisseur(pg_temp.siren('1110121') || '00012', null, 'Fournisseur Choisi', 'Agence Choisie', 'Ville', 'alice@exemple.test') x;
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  v_f := pg_temp.recue('P-1');
  perform pg_temp.entrer('espace-a', 'migration');
  update public.factures_identite set fournisseur_id = v_four where id = v_f;
  perform set_config('essai.choisi', v_f::text, false);
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');
select pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', current_setting('essai.choisi'), jsonb_build_object('siren', pg_temp.siren('1110131'))), 'relecture_refusee');

-- ------------------------------------------------------------------ 3 : doublon (une autre fiche a ce SIREN + numéro) : refus nommé, aucune fusion, rien d'écrit
do $$
declare v_s text := pg_temp.siren('1110141'); v_a uuid; v_b uuid;
begin
  v_a := pg_temp.recue('X-1', v_s);
  v_b := pg_temp.recue('X-1');
  perform pg_temp.doit_echouer(format('select pg_temp.ident(%L, %L)', v_b, jsonb_build_object('siren', v_s)), 'facture_doublon');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_b), true, '3 : la fiche garde ses clés, aucune fusion');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_b), 1, '3 : aucun scan écrit');
end $$;

-- ------------------------------------------------------------------ 1 : droits, repère, pas de « security definer »
reset role;
do $$
declare v_role text;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'public'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.relecture_identite()', 'execute'), false, '1 : ' || v_role || ' n''exécute pas le repère');
  end loop;
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.relecture_identite()', 'execute'), true, '1 : le rôle de lecture exécute le repère');
  perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = 'public.factures_scans_cadenas()'::regprocedure), false, '1 : jamais security definer');
  perform pg_temp.egal(position('relecture:identite' in pg_get_viewdef('public.v_historique_facture'::regclass)) > 0, true, '10 : la vue d''historique connaît la relecture d''identité');
end $$;
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select pg_temp.egal(public.relecture_identite(), true, '1 : le repère est vrai');
reset role;

-- ------------------------------------------------------------------ 10 : l'historique classe le scan comme une relecture d'identité (jamais comme une lecture complète) ; aucun écart créé
-- Les coûts, écrits comme le serveur (rôle de lecture, workflow « relecture-identite », lien = « <facture>/<scan affiché> ») : l'un relié au scan écrit, l'autre à une relecture refusée (aucun scan).
create or replace function pg_temp.cout_identite(p_f uuid, p_lien text, p_eur numeric) returns void language plpgsql as $$
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux,
                               source_nom, source_ref, lecture_ref)
  values (null, p_f::text, null, 'relecture-identite', 'lecture', 'manuel', 1, 'exemple/modele-e', 10, 5, 'cle-de-test', p_eur, 0.9, date '2026-12-01', 'openrouter', gen_random_uuid()::text, p_lien);
  reset role;
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := current_setting('essai.nominal')::uuid; v_g uuid := current_setting('essai.choisi')::uuid;
begin
  perform pg_temp.cout_identite(v_f, (select source_ref from public.factures_scans where facture_id = v_f and source_nom = 'relecture:identite'), 0.002);
  perform pg_temp.cout_identite(v_g, v_g || '/' || (select id from public.factures_scans where facture_id = v_g order by rang desc limit 1), 0.003);
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
do $$
declare v_f uuid := current_setting('essai.nominal')::uuid; v_g uuid := current_setting('essai.choisi')::uuid; r record;
begin
  select * into r from public.v_historique_facture where facture_id = v_f and genre = 'relecture_identite';
  perform pg_temp.egal(r.cout_eur, 0.002::numeric, '10 : la relecture d''identité porte son coût');
  perform pg_temp.egal(r.cout_relie, true, '10 : coût relié');
  perform pg_temp.egal((select string_agg(genre || ':' || resultat, ',') from public.v_historique_facture where facture_id = v_g and genre = 'essai_sans_resultat'),
                       'essai_sans_resultat:sans_resultat_identite', '10 : une relecture d''identité payée sans scan a son propre résultat');
  perform pg_temp.egal((select cout_eur from public.v_historique_facture where facture_id = v_g and genre = 'essai_sans_resultat'), 0.003::numeric, '10 : et garde son coût');
end $$;
reset role;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid := current_setting('essai.nominal')::uuid;
begin
  perform pg_temp.egal((select string_agg(genre || ':' || coalesce(resultat, ''), ',' order by genre) from public.v_historique_facture where facture_id = v_f), 'arrivee:,lecture:lue,relecture_identite:lue',   -- même heure dans l'essai : tri par genre
                       '10 : arrivée, lecture, relecture d''identité');
  if to_regclass('public.v_ecarts_lecture') is not null then
    perform pg_temp.egal((select count(*)::int from public.v_ecarts_lecture where objet_id::text = v_f::text), 0, '10 : aucun écart créé sans correction');
  end if;
end $$;
reset role;

-- ------------------------------------------------------------------ 9 : retour arrière d'UNE facture (script d'orchestrateur, sous le compte d'administration)
select current_setting('essai.nominal') as facture \gset
\set espace espace-a
begin;
\ir ../scripts/111-revenir-facture.sql
do $$
declare v_f uuid := current_setting('essai.nominal')::uuid;
begin
  perform pg_temp.egal((select source_nom from public.factures_scans where facture_id = v_f order by rang desc limit 1), 'reprise:relecture-identite', '9 : le dernier scan est la reprise');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f and source_nom = 'relecture:identite'), 1, '9 : le scan de la relecture est gardé, rien n''est effacé');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_f), true, '9 : la fiche n''a plus de SIREN');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures_scans' and qui = 'migration' and apres ->> 'retour_relecture_identite_de' = v_f::text), 1,
                       '9 : une ligne de journal');
end $$;
commit;
-- 9 [Fable 10] : une seconde fois (le dernier scan n'est plus la relecture) : refusé, rien n'est remis.
begin;
\set ON_ERROR_STOP 0
\ir ../scripts/111-revenir-facture.sql
\set ON_ERROR_STOP 1
rollback;
select pg_temp.egal(strpos(:'LAST_ERROR_MESSAGE', 'Une lecture plus récente') > 0, true, '9 : une lecture plus récente ne s''écrase pas');
select pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = current_setting('essai.nominal')::uuid and source_nom = 'reprise:relecture-identite'), 1, '9 : une seule reprise');
-- 9 : une fiche sans relecture d'identité : refusé.
select current_setting('essai.choisi') as facture \gset
begin;
\set ON_ERROR_STOP 0
\ir ../scripts/111-revenir-facture.sql
\set ON_ERROR_STOP 1
rollback;
select pg_temp.egal(strpos(:'LAST_ERROR_MESSAGE', 'Aucune relecture d''identité') > 0, true, '9 : rien à défaire');

-- ------------------------------------------------------------------ 1 : retour arrière global, puis 111 rejouée deux fois (rejouable)
begin;
\ir ../scripts/111-revenir.sql
\ir ../migrations/089_relecture_a_fond.sql
\ir ../migrations/105_historique_facture.sql
select pg_temp.egal(to_regprocedure('public.relecture_identite()') is null, true, '1 : après le retour arrière, plus de repère');
select pg_temp.egal(position('relecture:identite' in pg_get_viewdef('public.v_historique_facture'::regclass)) = 0, true, '1 : après le retour arrière, la vue d''historique est celle de 105');
\ir ../migrations/111_relecture_identite.sql
\ir ../migrations/111_relecture_identite.sql
select pg_temp.egal(to_regprocedure('public.relecture_identite()') is not null, true, '1 : 111 rejouée deux fois');
select pg_temp.egal(position('relecture:identite' in pg_get_viewdef('public.v_historique_facture'::regclass)) > 0, true, '1 : 111 rejouée : la vue connaît de nouveau la relecture d''identité');
commit;
-- 1 : base sans 105 (pas de repère) : 111 ne touche pas à la vue (essai annulé).
begin;
\ir ../migrations/105_historique_facture.sql
drop function public.historique_facture();
\ir ../migrations/111_relecture_identite.sql
select pg_temp.egal(position('relecture:identite' in pg_get_viewdef('public.v_historique_facture'::regclass)) = 0, true, '1 : sans le repère de 105, 111 ne refait pas la vue');
rollback;
