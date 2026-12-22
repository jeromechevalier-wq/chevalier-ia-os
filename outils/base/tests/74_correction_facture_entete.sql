-- 74 : corriger à la main l'en-tête d'une facture (M16, migration 074). Chaque contrôle porte le numéro de son critère d'acceptation.
--   La valeur lue n'est jamais écrasée ; la personne a le dernier mot ; numéro, SIREN et SIRET par l'écran seulement ; les contrôles avertissent.
-- Données INVENTÉES seulement. Exemples à 100 €.
\ir aides.inc

-- Aides de ce fichier. La voie (« par où ») est posée comme le fait la porte à chaque requête.
create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
-- Un scan reçu par le robot (un courriel) : une facture neuve, ou un scan de plus sur la même facture (même SIREN + numéro).
create or replace function pg_temp.scan(p_siren text, p_numero text, p_ht numeric, p_tva numeric, p_ttc numeric, p_fournisseur text default 'Fournisseur Lu')
returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values (p_fournisseur, p_numero, date '2026-11-02', p_ht, p_tva, p_ttc, 'f/' || gen_random_uuid() || '.pdf',
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_f;
end $$;
-- Un scan de plus, posé sur CETTE fiche (le robot relit le même document).
create or replace function pg_temp.rescan(p_f uuid, p_siren text, p_numero text, p_ht numeric, p_fournisseur text default 'Fournisseur Relu') returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values (p_f, p_fournisseur, p_numero, date '2026-11-03', p_ht, 20, p_ht + 20, 'f/' || gen_random_uuid() || '.pdf',
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', p_siren)));
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- a(réponse, code) : la réponse porte-t-elle cet avertissement ?
create or replace function pg_temp.a(p_reponse jsonb, p_code text) returns boolean language sql as $$ select (p_reponse -> 'avertissements') ? p_code $$;
-- Les valeurs d'en-tête affichées, en une ligne (pour comparer avant / après).
create or replace function pg_temp.entete(p_f uuid) returns text language sql as $$
  select concat_ws('|', coalesce(f.fournisseur, '∅'), coalesce(f.numero, '∅'), coalesce(f.date_facture::text, '∅'), coalesce(f.montant_ht::text, '∅'),
                   coalesce(f.montant_tva::text, '∅'), coalesce(f.montant_ttc::text, '∅'), f.type_document,
                   coalesce(e.fournisseur_siren_affiche, '∅'), coalesce(e.fournisseur_siret_affiche, '∅'))
    from public.factures f join public.v_factures_corrections_etat e on e.facture_id = f.id where f.id = p_f
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
create temp table t74 (nom text primary key, id uuid);
grant all on t74 to public;

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ Critères 1, 2, 4, 5 : corriger, remettre la valeur lue, corriger en vide
do $$
declare v_siren text := pg_temp.siren('7400001'); v_f uuid; r jsonb; c public.factures_corrections%rowtype; v_scan uuid; v_l uuid;
begin
  v_f := pg_temp.scan(v_siren, 'M-1', 100, 20, 120);
  insert into t74 values ('f1', v_f);
  perform pg_temp.egal((select lecture_corrigee from public.v_factures_corrections_etat where facture_id = v_f), false, '1 : une facture jamais corrigée n''est pas « corrigée »');
  perform pg_temp.voie('ecran');
  -- Une valeur qui n'est pas un nombre est refusée et n'écrit rien.
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'montant_ht', '100,5'), 'correction_invalide');
end $$;
-- 1 : corriger un champ d'en-tête ajoute une ligne d'historique et change la valeur affichée ; le scan ne bouge pas.
do $$
declare v_f uuid := (select id from t74 where nom = 'f1'); r jsonb; c public.factures_corrections%rowtype; v_n int;
begin
  perform pg_temp.voie('ecran');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f), 0, '1 : une valeur refusée n''écrit rien');
  r := public.corriger_champ(v_f, 'montant_ht', ' 90 ');
  perform pg_temp.egal(r ->> 'ok', 'true', '1 : la correction répond ok');
  perform pg_temp.egal(r ->> 'valeur', '90.00', '1 : la valeur est rangée sous une seule forme');
  perform pg_temp.egal(r ->> 'valeur_lue', '100.00', '1 : la réponse rend la valeur lue');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 90.00::numeric(12,2), '1 : la valeur affichée est la valeur corrigée');
  perform pg_temp.egal((select montant_ht from public.factures_scans where facture_id = v_f), 100.00::numeric(12,2), '1 : la valeur lue du scan est inchangée');
  select * into c from public.factures_corrections where id = (r ->> 'correction_id')::uuid;
  perform pg_temp.egal(c.champ || '|' || c.valeur || '|' || c.valeur_lue || '|' || c.genre || '|' || c.par_ou || '|' || c.cree_par || '|' || c.regle_m16 || '|' || c.motif_type,
    'montant_ht|90.00|100.00|correction|ecran|alice@exemple.test|true|erreur_de_lecture', '1 : la ligne d''historique dit quoi, lue, corrigée, par où, qui');
  perform pg_temp.egal((select nb_corrections_en_vigueur::text || lecture_corrigee::text from public.v_factures_corrections_etat where facture_id = v_f), '1true',
    '1 : la facture est « corrigée » (une correction en vigueur)');
  -- Par l'assistant d'une personne : les champs hors clé sont permis.
  perform pg_temp.voie('assistant:claude');
  r := public.corriger_champ(v_f, 'fournisseur', 'Fournisseur Corrigé', 'autre');
  perform pg_temp.egal((select fournisseur from public.factures where id = v_f), 'Fournisseur Corrigé', '1 : correction par l''assistant affichée');
  perform pg_temp.egal((select par_ou || '|' || motif_type from public.factures_corrections where id = (r ->> 'correction_id')::uuid), 'assistant:claude|autre', '1 : la voie et le motif sont notés');
  perform pg_temp.voie('ecran');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'couleur', 'x'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L, %L)', v_f, 'fournisseur', 'x', 'parce que'), 'motif_inconnu');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', gen_random_uuid(), 'fournisseur', 'x'), 'facture_introuvable');

  -- 2 : valeur_lue, par_ou, genre et regle_m16 sont posés par le déclencheur de la TABLE ; un ajout direct ne les choisit pas.
  insert into public.factures_corrections (facture_id, champ, valeur, valeur_lue, regle_m16, par_ou)
  values (v_f, 'montant_tva', '19', 'MENSONGE', true, 'assistant') returning * into c;
  perform pg_temp.egal(c.valeur_lue || '|' || c.regle_m16 || '|' || c.par_ou || '|' || c.genre, '20.00|false|ecran|correction',
    '2 : valeur lue, règle, voie et genre fournis par la requête sont écrasés par la base');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'siren', '123456789'), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (%L, %L, %L, gen_random_uuid())', v_f, 'ligne_designation', 'x'), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, genre) values (%L, %L, %L)', v_f, 'montant_tva', 'retour_lue'), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, genre, ligne_id) values (%L, %L, gen_random_uuid())', v_f, 'ajout_ligne'), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, lot_id) values (%L, %L, %L, gen_random_uuid())', v_f, 'fournisseur', 'x'), 'correction_hors_porte');
  -- La marque posée à la main par un robot ne vaut rien.
  perform pg_temp.robot('n8n');
  perform set_config('app.m16_porte', '1', false);
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'siren', '123456789'), 'correction_hors_porte');
  insert into public.factures_corrections (facture_id, champ, valeur) values (v_f, 'montant_ttc', '119') returning * into c;
  perform pg_temp.egal(c.regle_m16, false, '2 : la marque posée par un robot ne donne pas la règle « dernier mot »');
  perform set_config('app.m16_porte', '', false);
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  -- L'historique est en ajout seul : ni modification ni suppression.
  perform pg_temp.doit_echouer(format('update public.factures_corrections set valeur = %L where facture_id = %L', '1', v_f), null);
  perform pg_temp.doit_echouer(format('delete from public.factures_corrections where facture_id = %L', v_f), null);

  -- 4 : remettre la valeur lue : la lue revient à l'écran, l'historique garde les deux lignes, le retour ne compte pas « en vigueur ».
  select count(*) into v_n from public.factures_corrections where facture_id = v_f;
  r := public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 100.00::numeric(12,2), '4 : la valeur lue est de nouveau affichée');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f), v_n + 1, '4 : le retour AJOUTE une ligne, rien n''est effacé');
  perform pg_temp.egal((select string_agg(genre || ':' || coalesce(valeur, '∅') || ':' || valeur_lue, ',' order by rang) from public.factures_corrections where facture_id = v_f and champ = 'montant_ht'),
    'correction:90.00:100.00,retour_lue:∅:100.00', '4 : l''historique contient la correction puis le retour');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, %L, null)', v_f, 'montant_ht'), 'rien_a_annuler');
  -- Depuis 075 (correction des lignes), le retour à la valeur lue d'une ligne existe : pour une ligne sans correction, il n'y a « rien à annuler »
  -- (avant 075, 074 seule répondait « lignes_pas_installees »).
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, gen_random_uuid(), %L, null)', v_f, 'ligne_designation'), 'rien_a_annuler');
  r := public.revenir_valeur_lue(v_f, null, 'fournisseur', null);
  r := public.revenir_valeur_lue(v_f, null, 'montant_tva', null);   -- une correction de l'ancien chemin s'annule aussi
  r := public.revenir_valeur_lue(v_f, null, 'montant_ttc', null);
  perform pg_temp.egal(pg_temp.entete(v_f), 'Fournisseur Lu|M-1|2026-11-02|100.00|20.00|120.00|facture|' || left((select fournisseur_siren from public.factures_identite where id = v_f), 9) || '|∅',
    '4 : tout remis : l''en-tête affiché est celui du scan');
  perform pg_temp.egal((select nb_corrections_en_vigueur::text || lecture_corrigee::text from public.v_factures_corrections_etat where facture_id = v_f), '0false',
    '4 : toutes les corrections annulées : la facture n''est plus « corrigée »');
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '4 : aucune correction en vigueur');

  -- 5 : corrigé en VIDE : affiché vide (ce n'est pas « non corrigé ») ; la valeur lue est gardée.
  r := public.corriger_champ(v_f, 'montant_tva', '   ');
  perform pg_temp.egal((select montant_tva is null from public.factures where id = v_f), true, '5 : un champ corrigé en vide est affiché vide');
  perform pg_temp.egal((select (valeur is null)::text || '|' || valeur_lue || '|' || genre from public.factures_corrections where id = (r ->> 'correction_id')::uuid), 'true|20.00|correction',
    '5 : la correction en vide garde la valeur lue');
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), true, '5 : une correction en vide est une correction en vigueur');
  r := public.corriger_champ(v_f, 'fournisseur', null);
  perform pg_temp.egal((select fournisseur is null from public.factures where id = v_f), true, '5 : le fournisseur corrigé en vide est affiché vide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'type_document', ''), 'correction_invalide');
  r := public.revenir_valeur_lue(v_f, null, 'montant_tva', null);
  r := public.revenir_valeur_lue(v_f, null, 'fournisseur', null);
  perform pg_temp.egal((select montant_tva::text || '|' || fournisseur from public.factures where id = v_f), '20.00|Fournisseur Lu', '5 : le retour rend la valeur lue après un vide');
end $$;

-- ------------------------------------------------------------------ Critère 12 : les voies ; critère 14 : les formats
do $$
declare v_f uuid := (select id from t74 where nom = 'f1'); v_voie text; v_champ text; r jsonb;
begin
  -- 12 : assistant : numéro, SIREN, SIRET refusés ; le reste permis.
  foreach v_voie in array array['assistant', 'assistant:claude', 'assistant:chatgpt'] loop
    perform pg_temp.voie(v_voie);
    foreach v_champ in array array['numero', 'siren', 'siret'] loop
      perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, v_champ, '123456789'), 'champ_ecran_seulement');
      perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, %L, null)', v_f, v_champ), 'champ_ecran_seulement');
    end loop;
    r := public.corriger_champ(v_f, 'date_facture', '2026-11-05');
    r := public.revenir_valeur_lue(v_f, null, 'date_facture', null);
  end loop;
  -- 12 : toute autre voie (ou aucune) : refusée, quel que soit le champ.
  foreach v_voie in array array['n8n', 'robot:courrier', 'robot:lecture', 'migration', 'base', ''] loop
    perform pg_temp.voie(v_voie);
    perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'fournisseur', 'x'), 'voie_refusee');
    perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, %L, null)', v_f, 'fournisseur'), 'voie_refusee');
  end loop;
  -- 12 : écran : tout est permis.
  perform pg_temp.voie('ecran');
  foreach v_champ in array array['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siren'] loop
    r := public.corriger_champ(v_f, v_champ, case v_champ when 'fournisseur' then 'Fournisseur Écran' when 'numero' then 'M-1 bis' when 'date_facture' then '2026-11-06'
           when 'type_document' then 'avoir' when 'siren' then pg_temp.siren('7400002') else '100' end);
    perform pg_temp.egal(r ->> 'ok', 'true', '12 : écran : ' || v_champ || ' permis');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.corrections_entete_en_vigueur(v_f)), 8, '12 : les huit champs d''en-tête sont corrigés');
  foreach v_champ in array array['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siret'] loop
    r := public.revenir_valeur_lue(v_f, null, v_champ, null);
  end loop;
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '12 : tout est remis à la valeur lue');

  -- 14 : formats refusés (rien n'est écrit).
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'date_facture', '2026-02-30'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'date_facture', '06/11/2026'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'date_facture', 'infinity'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'montant_ttc', '-1'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'montant_ht', 'NaN'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'montant_ht', 'cent'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'montant_ht', '99999999999'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'siren', '1234567890'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'siren', '12345678A'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'type_document', 'devis'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'fournisseur', repeat('a', 201)), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'numero', repeat('a', 121)), 'correction_invalide');
  -- 14 : les limites des champs de ligne sont tenues par le même déclencheur (les lignes s'écrivent à partir de la migration suivante) : essai direct,
  -- la marque posée comme le feront les fonctions des lignes.
  perform set_config('app.m16_porte', '1', false);
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (%L, %L, %L, gen_random_uuid())', v_f, 'ligne_designation', 'x'), 'ligne_introuvable');
  perform set_config('app.m16_porte', '', false);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '14 : aucun refus de format n''a rien écrit');
end $$;

-- 14 (suite) : désignation de 301 caractères et référence de 121 caractères, sur une vraie ligne lue.
do $$
declare v_f uuid := (select id from t74 where nom = 'f1'); v_l uuid;
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":"REF-1","designation":"Ciment","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100,"taux_tva":20}]', 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  select id into v_l from public.lignes_facture_lues where facture_id = v_f and archive_le is null;
  perform pg_temp.voie('ecran');
  perform set_config('app.m16_porte', '1', false);
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (%L, %L, %L, %L)', v_f, 'ligne_designation', repeat('a', 301), v_l), 'correction_invalide');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (%L, %L, %L, %L)', v_f, 'ligne_reference', repeat('a', 121), v_l), 'correction_invalide');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (%L, %L, %L, %L)', v_f, 'ligne_remise_pct', '101', v_l), 'correction_invalide');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'ligne_designation', 'x'), 'MESSAGE:factures_corrections_genre_coherent');
  perform set_config('app.m16_porte', '', false);
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f and ligne_id is not null), 0, '14 : aucune correction de ligne écrite par ces refus');
end $$;

-- ------------------------------------------------------------------ Critère 13 : les contrôles avertissent, ils ne bloquent pas ; critère 18 : SIREN et SIRET
do $$
declare
  v_s1 text := pg_temp.siren('7400011'); v_s2 text := pg_temp.siren('7400012'); v_s3 text := pg_temp.siren('7400013');
  v_a uuid; v_b uuid; v_c uuid; v_d uuid; v_e uuid; r jsonb; v_ag uuid; v_four uuid; v_ch uuid; v_cle text;
begin
  perform pg_temp.voie('ecran');
  v_a := pg_temp.scan(v_s1, 'D-1', 100, 20, 120);
  v_b := pg_temp.scan(v_s1, 'D-2', 100, 20, 120);
  -- 13 : HT + TVA ≠ TTC : enregistré, avec l'avertissement ; remis juste : plus d'avertissement.
  r := public.corriger_champ(v_a, 'montant_ttc', '130');
  perform pg_temp.egal(pg_temp.a(r, 'ht_tva_ttc_ecart'), true, '13 : HT + TVA ≠ TTC : avertissement');
  perform pg_temp.egal((select montant_ttc from public.factures where id = v_a), 130.00::numeric(12,2), '13 : HT + TVA ≠ TTC : la correction est enregistrée quand même');
  r := public.corriger_champ(v_a, 'montant_ttc', '120.02');
  perform pg_temp.egal(pg_temp.a(r, 'ht_tva_ttc_ecart'), false, '13 : 2 centimes d''écart : pas d''avertissement (même tolérance que l''écran)');
  r := public.revenir_valeur_lue(v_a, null, 'montant_ttc', null);
  -- 13 : somme des lignes ≠ HT.
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_a, '[{"designation":"Sable","quantite":1,"unite":"t","prix_unitaire_ht":100,"montant_ht":100}]', 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  r := public.corriger_champ(v_a, 'montant_ht', '80');
  perform pg_temp.egal(pg_temp.a(r, 'somme_lignes_ne_fait_pas_ht'), true, '13 : somme des lignes ≠ HT : avertissement');
  perform pg_temp.egal((select montant_ht::text || '|' || lignes_etat from public.factures where id = v_a), '80.00|somme_ecart', '13 : somme des lignes ≠ HT : enregistré quand même');
  r := public.revenir_valeur_lue(v_a, null, 'montant_ht', null);
  perform pg_temp.egal(pg_temp.a(r, 'somme_lignes_ne_fait_pas_ht'), false, '13 : valeur lue remise : plus d''avertissement');

  -- 13 : doublon de numéro : ENREGISTRÉ, avertissement doublon_possible, la fiche garde son ancienne clé, plus aucune erreur facture_doublon.
  r := public.corriger_champ(v_b, 'numero', 'd 1');
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), true, '13 : doublon de numéro : avertissement');
  perform pg_temp.egal((r ->> 'autre_facture_id')::uuid, v_a, '13 : doublon de numéro : la réponse nomme l''autre facture');
  perform pg_temp.egal((select numero from public.factures where id = v_b), 'd 1', '13 : doublon de numéro : la correction est affichée');
  perform pg_temp.egal((select numero_normalise from public.factures_identite where id = v_b), 'D-2', '13 : doublon de numéro : ancienne clé gardée');
  perform pg_temp.egal((select autre_facture_id from public.v_factures_doublons_possibles where facture_id = v_b), v_a, '13 : doublon de numéro : listé par la vue');
  perform pg_temp.egal((select numero || '|' || fournisseur_siren from public.v_factures_doublons_fournisseur where facture_id = v_b), 'D-1|' || v_s1,
    '13 : la vue avec le fournisseur donne le numéro en conflit');
  r := public.revenir_valeur_lue(v_b, null, 'numero', null);
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), false, '13 : numéro remis : plus de doublon');
  perform pg_temp.egal((select count(*)::int from public.v_factures_doublons_possibles where facture_id = v_b), 0, '13 : numéro remis : la vue est vide');

  -- 13 + 18 : SIREN invalide (clé de contrôle fausse) : enregistré, la fiche n'a plus de clé SIREN.
  r := public.corriger_champ(v_b, 'siren', '123 456 780');
  perform pg_temp.egal(pg_temp.a(r, 'siren_invalide') and pg_temp.a(r, 'fiche_sans_cle'), true, '13 : SIREN invalide : avertissements siren_invalide et fiche_sans_cle');
  perform pg_temp.egal(r ->> 'valeur', '123456780', '13 : SIREN invalide : enregistré (chiffres seulement)');
  perform pg_temp.egal((select fournisseur_siren_affiche || '|' || siren_saisi_a_la_main from public.v_factures_corrections_etat where facture_id = v_b), '123456780|true',
    '13 : SIREN invalide : c''est lui qui est affiché');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_b), true, '13 : SIREN invalide : la fiche n''a plus de clé SIREN');

  -- 18 : SIREN corrigé (valide) : la clé de la fiche est recalée.
  r := public.corriger_champ(v_b, 'siren', v_s2);
  perform pg_temp.egal(r -> 'avertissements', '[]'::jsonb, '18 : SIREN valide sans conflit : aucun avertissement');
  perform pg_temp.egal((select fournisseur_siren || '|' || numero_normalise from public.factures_identite where id = v_b), v_s2 || '|D-2', '18 : SIREN corrigé : clé recalée');
  perform pg_temp.egal((select valeur_lue from public.factures_corrections where id = (r ->> 'correction_id')::uuid), v_s1, '18 : la valeur lue du SIREN est gardée');
  perform pg_temp.egal((select fournisseur_siren_affiche || '|' || coalesce(fournisseur_siret_affiche, '∅') from public.v_factures_corrections_etat where facture_id = v_b), v_s2 || '|∅',
    '18 : correction de 9 chiffres : SIREN affiché corrigé, SIRET affiché vide');
  -- 18 : SIRET de 14 chiffres : le SIREN en est dérivé.
  r := public.corriger_champ(v_b, 'siret', v_s3 || '00012');
  perform pg_temp.egal((select fournisseur_siren_affiche || '|' || fournisseur_siret_affiche from public.v_factures_corrections_etat where facture_id = v_b), v_s3 || '|' || v_s3 || '00012',
    '18 : SIRET de 14 chiffres : SIRET affiché, SIREN dérivé');
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_b), v_s3, '18 : SIRET de 14 chiffres : clé recalée sur le SIREN dérivé');

  -- 18 : clé en conflit sur SIREN + numéro : pas d'erreur brute, ancienne clé gardée, la vue la liste, le SIREN affiché est le corrigé.
  v_c := pg_temp.scan(v_s2, 'D-1', 100, 20, 120);
  r := public.corriger_champ(v_c, 'siren', v_s1);
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), true, '18 : conflit SIREN + numéro : avertissement, pas d''erreur');
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_c), v_s2, '18 : conflit SIREN + numéro : ancienne clé gardée');
  perform pg_temp.egal((select autre_facture_id from public.v_factures_doublons_possibles where facture_id = v_c), v_a, '18 : conflit SIREN + numéro : listé par la vue');
  perform pg_temp.egal((select fournisseur_siren_affiche from public.v_factures_corrections_etat where facture_id = v_c), v_s1, '18 : conflit : le SIREN affiché est le corrigé');
  r := public.revenir_valeur_lue(v_c, null, 'siren', null);
  perform pg_temp.egal((select fournisseur_siren_affiche from public.v_factures_corrections_etat where facture_id = v_c), v_s2, '18 : retour : le SIREN lu est de nouveau affiché');

  -- 18 : conflit sur l'index fournisseur + numéro (deux fiches du même fournisseur, sans SIREN lu), et fournisseur_id non recalé, signalé.
  select x.agence_id, x.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(v_s1 || '00012', null, 'Fournisseur Exemple', 'Agence Exemple', 'Ville', 'alice@exemple.test') x;
  v_d := pg_temp.scan(null, 'X-1', 100, 20, 120);
  v_e := pg_temp.scan(null, 'X-2', 100, 20, 120);
  update public.factures_identite set fournisseur_id = v_four where id in (v_d, v_e);
  r := public.corriger_champ(v_e, 'numero', 'X-1');
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), true, '18 : conflit fournisseur + numéro : avertissement, pas d''erreur brute');
  perform pg_temp.egal((select numero_normalise from public.factures_identite where id = v_e), 'X-2', '18 : conflit fournisseur + numéro : ancienne clé gardée');
  perform pg_temp.egal((select autre_facture_id from public.v_factures_doublons_possibles where facture_id = v_e), v_d, '18 : conflit fournisseur + numéro : listé par la vue');
  perform pg_temp.egal((select fournisseur from public.v_factures_doublons_fournisseur where facture_id = v_e), 'Fournisseur Exemple', '18 : la vue donne le nom du fournisseur');
  r := public.revenir_valeur_lue(v_e, null, 'numero', null);
  r := public.corriger_champ(v_e, 'siren', v_s2);
  perform pg_temp.egal(pg_temp.a(r, 'fournisseur_non_recale'), true, '18 : SIREN corrigé différent de celui du fournisseur relié : signalé');
  perform pg_temp.egal((select fournisseur_id from public.factures_identite where id = v_e), v_four, '18 : le fournisseur relié n''est pas recalé');
  r := public.corriger_champ(v_e, 'siren', v_s1);
  perform pg_temp.egal(pg_temp.a(r, 'fournisseur_non_recale'), false, '18 : SIREN corrigé égal à celui du fournisseur relié : pas de signal');
  insert into t74 values ('a', v_a), ('b', v_b);
end $$;

-- ------------------------------------------------------------------ Critère 10 : facture acceptée, refusée, archivée
do $$
declare
  v_s text := pg_temp.siren('7400021'); v_acc uuid; v_ref uuid; v_arch uuid; v_ag uuid; v_ch uuid; r jsonb; v_champ text;
begin
  perform pg_temp.voie('ecran');
  select x.agence_id into v_ag from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur Décidé', 'Agence Décidée', 'Ville', 'alice@exemple.test') x;
  v_ch := public.creer_chantier('Chantier Exemple', null, 'Client Exemple', null, 5000, 'en_cours', null, null, 'alice@exemple.test');
  v_acc := pg_temp.scan(v_s, 'A-1', 100, 20, 120);
  v_ref := pg_temp.scan(v_s, 'A-2', 100, 20, 120);
  v_arch := pg_temp.scan(v_s, 'A-3', 100, 20, 120);
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_acc, '[{"designation":"Gravier","quantite":1,"unite":"t","prix_unitaire_ht":100,"montant_ht":100}]', 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform public.decider_facture(v_acc, 'accepter', v_ag, v_ch, null, null, 'alice@exemple.test');
  perform public.decider_facture(v_ref, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  perform public.decider_facture(v_arch, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');

  -- 10 : acceptée : texte et montants corrigeables, avec l'avertissement des hausses ; les champs de la clé demandent de rouvrir.
  r := public.corriger_champ(v_acc, 'montant_ttc', '120.01');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : acceptée : montant corrigé avec l''avertissement des hausses');
  perform pg_temp.egal((select montant_ttc::text || '|' || statut from public.factures where id = v_acc), '120.01|acceptee', '10 : acceptée : la correction est affichée, la décision reste');
  r := public.corriger_champ(v_acc, 'date_facture', '2026-11-09');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : acceptée : date corrigée avec l''avertissement');
  -- Depuis 143 (corriger sans rouvrir) : ces champs se corrigent aussi sur une facture acceptée ; chacun est corrigé puis remis à la valeur lue (le reste du test garde
  -- la facture d'origine). Sans 143 (base d'avant ou retour arrière) : refusés comme avant.
  foreach v_champ in array array['fournisseur', 'siren', 'siret', 'numero', 'type_document'] loop
    if to_regprocedure('public.changer_agence_facture(uuid, uuid, uuid, text, uuid)') is null then
      perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_acc, v_champ, case v_champ when 'type_document' then 'avoir' else '123456789' end), 'facture_decidee_rouvrir');
    else
      r := public.corriger_champ(v_acc, v_champ, case v_champ when 'type_document' then 'avoir' when 'siret' then '12345678900011' else '123456789' end);
      perform pg_temp.egal((r ->> 'ok') || '|' || pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), 'true|true', '10 (143) : acceptée : ' || v_champ || ' corrigé, avec l''avertissement des hausses');
      r := public.revenir_valeur_lue(v_acc, null, case v_champ when 'siret' then 'siren' else v_champ end, null);
    end if;
  end loop;
  perform pg_temp.egal((select statut from public.factures where id = v_acc), 'acceptee', '10 : acceptée : la décision reste');
  r := public.revenir_valeur_lue(v_acc, null, 'date_facture', null);
  perform pg_temp.egal((select date_facture from public.factures where id = v_acc), date '2026-11-02', '10 : acceptée : la valeur lue se remet aussi');
  -- L'ancien chemin reste figé sur une facture décidée (code d'avant).
  perform pg_temp.doit_echouer(format('update public.factures set montant_ht = 1 where id = %L', v_acc), 'facture_decidee_figee');

  -- 10 : refusée : mêmes verrous ; le code ne parle pas de hausses.
  r := public.corriger_champ(v_ref, 'montant_ht', '99');
  perform pg_temp.egal(pg_temp.a(r, 'facture_refusee_corrigee') and not pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : refusée : avertissement facture_refusee_corrigee, sans hausses');
  foreach v_champ in array array['fournisseur', 'siren', 'siret', 'numero', 'type_document'] loop
    perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_ref, v_champ, case v_champ when 'type_document' then 'avoir' else '123456789' end), 'facture_decidee_rouvrir');
  end loop;

  -- 117 : plus de facture archivée (le cas « archivée : tout est refusé » n'existe plus) ; v_arch reste une facture refusée de plus.
  insert into t74 values ('acc', v_acc);
end $$;

-- ------------------------------------------------------------------ Critères 16 et 17 : la priorité par champ
do $$
declare
  v_s text := pg_temp.siren('7400031'); v_f uuid; v_g uuid; v_h uuid; r jsonb; c public.factures_corrections%rowtype;
begin
  v_f := pg_temp.scan(v_s, 'P-1', 100, 20, 120);
  -- 17 : une ANCIENNE correction (ancien chemin, regle_m16 = faux) garde la règle 011 : un scan plus récent reprend la main.
  perform pg_temp.voie('n8n');
  perform pg_temp.robot('n8n');
  update public.factures set montant_ht = 91, fournisseur = 'Fournisseur n8n' where id = v_f;
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal((select string_agg(champ || ':' || regle_m16 || ':' || par_ou, ',' order by champ) from public.factures_corrections where facture_id = v_f),
    'fournisseur:false:n8n,montant_ht:false:n8n', '16 : un UPDATE de la vue par n8n crée des corrections regle_m16 = faux');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 91.00::numeric(12,2), '17 : ancienne correction plus récente que le scan : affichée (règle 011)');
  perform pg_temp.rescan(v_f, v_s, 'P-1', 110);
  perform pg_temp.egal((select montant_ht::text || '|' || fournisseur from public.factures where id = v_f), '110.00|Fournisseur Relu', '17 : ancienne correction : le scan plus récent reprend la main (règle 011)');
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '17 : une ancienne correction dépassée par un scan n''est plus en vigueur');

  -- 17 : une correction M16 l'emporte sur un scan plus récent (vue et clés lues).
  perform pg_temp.voie('ecran');
  r := public.corriger_champ(v_f, 'montant_ht', '95');
  r := public.corriger_champ(v_f, 'numero', 'P-1 corrigé');
  perform pg_temp.rescan(v_f, v_s, 'P-1', 120);
  perform pg_temp.egal((select montant_ht::text || '|' || numero || '|' || fournisseur from public.factures where id = v_f), '95.00|P-1 corrigé|Fournisseur Relu',
    '17 : la correction M16 l''emporte sur un scan plus récent ; un champ non corrigé suit le scan');
  perform pg_temp.egal((select numero_normalise from public.cles_lues_facture(v_f)), (select k.numero_normalise from public.cles_facture(null, 'P-1 corrigé') k),
    '17 : les clés lues suivent la correction M16, pas le scan plus récent');
  perform pg_temp.egal((select numero_normalise from public.factures_identite where id = v_f), (select k.numero_normalise from public.cles_facture(null, 'P-1 corrigé') k),
    '17 : la clé de la fiche reste celle de la correction après le scan');

  -- 16 a : une correction venue de n8n, PLUS RÉCENTE, ne passe jamais devant une correction M16 en vigueur.
  perform pg_temp.voie('');
  perform pg_temp.robot('n8n');
  update public.factures set montant_ht = 50 where id = v_f;
  perform pg_temp.doit_echouer(format('update public.factures set numero = %L where id = %L', 'P-9', v_f), 'champ_ecran_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'numero', 'P-9'), 'champ_ecran_seulement');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'numero', 'P-9'), 'champ_ecran_seulement');
  perform set_config('app.m16_porte', '1', false);   -- même en posant la marque lui-même, le robot n'écrit pas de SIREN
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'siren', v_s), 'correction_hors_porte');
  perform set_config('app.m16_porte', '', false);
  perform set_config('app.par_ou', '', false);
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  select * into c from public.factures_corrections where facture_id = v_f order by rang desc limit 1;
  perform pg_temp.egal(c.champ || '|' || c.valeur || '|' || c.regle_m16, 'montant_ht|50.00|false', '16 a : la correction de n8n est bien enregistrée (regle_m16 = faux)');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 95.00::numeric(12,2), '16 a : la correction de n8n plus récente ne passe pas devant la correction M16');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f and (champ = 'siren' or champ like 'ligne%' or (champ = 'numero' and not regle_m16))), 0,
    '16 : n8n n''a écrit ni siren, ni champ de ligne, ni numéro');
  -- Hors écran, un ajout direct de siren ou de siret est refusé aussi pour la porte.
  perform pg_temp.voie('assistant');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'numero', 'P-9'), 'champ_ecran_seulement');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'siren', v_s), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'siret', v_s || '00012'), null);

  -- 16 b + 17 : après un retour à la valeur lue, la main revient au scan ; la correction de n8n d'AVANT le retour ne ressort pas.
  perform pg_temp.voie('ecran');
  r := public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 120.00::numeric(12,2), '17 : un retour à la valeur lue rend la main au scan');
  -- 16 b : une correction regle_m16 = faux PLUS RÉCENTE que le retour et que le scan affiché garde la règle 011 : elle s'affiche.
  perform pg_temp.voie('');
  perform pg_temp.robot('n8n');
  update public.factures set montant_ht = 60 where id = v_f;
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 60.00::numeric(12,2), '16 b : après un retour, une correction de n8n plus récente s''affiche (règle 011)');
  perform pg_temp.rescan(v_f, v_s, 'P-1', 130);
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 130.00::numeric(12,2), '16 b : et un scan encore plus récent la dépasse (règle 011)');
  -- 16 b : sans aucune ligne M16 pour le champ, la règle 011 seule (déjà vu en tête de bloc avec le fournisseur).
  perform pg_temp.egal((select fournisseur from public.factures where id = v_f), 'Fournisseur Relu', '16 b : un champ sans ligne M16 suit la règle 011');
end $$;

-- ------------------------------------------------------------------ Critère 21 : rejouer l'historique redonne les mêmes valeurs d'en-tête
do $$
declare v_f record; v_rejoue text; v_x record; v_s public.factures_scans%rowtype; v_val jsonb; v_n int := 0;
begin
  for v_f in select i.id from public.factures_identite i loop
    -- Rejeu « à la main », sans les fonctions de 074 : le scan affiché, puis chaque ligne d'historique dans l'ordre.
    select s0.* into v_s from public.factures_scans s0
      left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = v_f.id order by d0.rang desc limit 1) d on true
     where s0.facture_id = v_f.id
     order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc limit 1;
    v_val := jsonb_build_object('fournisseur', v_s.fournisseur, 'numero', v_s.numero, 'date_facture', v_s.date_facture::text, 'montant_ht', v_s.montant_ht::text,
                                'montant_tva', v_s.montant_tva::text, 'montant_ttc', v_s.montant_ttc::text, 'type_document', coalesce(v_s.type_document, 'facture'));
    declare v_m16 jsonb := '{}'::jsonb;   -- champ → vrai si une correction M16 est en vigueur à ce moment du rejeu
    begin
      for v_x in select c.* from public.factures_corrections c where c.facture_id = v_f.id and c.ligne_id is null and c.champ is not null and c.champ <> 'siren' order by c.rang loop
        if v_x.regle_m16 and v_x.genre = 'retour_lue' then
          v_val := jsonb_set(v_val, array[v_x.champ], coalesce(to_jsonb(case v_x.champ when 'fournisseur' then v_s.fournisseur when 'numero' then v_s.numero
                     when 'date_facture' then v_s.date_facture::text when 'montant_ht' then v_s.montant_ht::text when 'montant_tva' then v_s.montant_tva::text
                     when 'montant_ttc' then v_s.montant_ttc::text else coalesce(v_s.type_document, 'facture') end), 'null'::jsonb));
          v_m16 := v_m16 || jsonb_build_object(v_x.champ, false);
        elsif v_x.regle_m16 then
          v_val := jsonb_set(v_val, array[v_x.champ], coalesce(to_jsonb(v_x.valeur), 'null'::jsonb));
          v_m16 := v_m16 || jsonb_build_object(v_x.champ, true);
        elsif not coalesce((v_m16 ->> v_x.champ)::boolean, false)
              and (coalesce(v_x.corrige_le, v_x.cree_le) >= v_s.copie_le or (v_val ->> v_x.champ) is null) then
          v_val := jsonb_set(v_val, array[v_x.champ], coalesce(to_jsonb(v_x.valeur), 'null'::jsonb));
        end if;
      end loop;
    end;
    select concat_ws('|', coalesce(v_val ->> 'fournisseur', '∅'), coalesce(v_val ->> 'numero', '∅'), coalesce((v_val ->> 'date_facture')::date::text, '∅'),
             coalesce((v_val ->> 'montant_ht')::numeric(12,2)::text, '∅'), coalesce((v_val ->> 'montant_tva')::numeric(12,2)::text, '∅'),
             coalesce((v_val ->> 'montant_ttc')::numeric(12,2)::text, '∅'), v_val ->> 'type_document') into v_rejoue;
    perform pg_temp.egal((select concat_ws('|', coalesce(f.fournisseur, '∅'), coalesce(f.numero, '∅'), coalesce(f.date_facture::text, '∅'), coalesce(f.montant_ht::text, '∅'),
                            coalesce(f.montant_tva::text, '∅'), coalesce(f.montant_ttc::text, '∅'), f.type_document) from public.factures f where f.id = v_f.id),
      v_rejoue, '21 : rejouer l''historique redonne l''en-tête affiché (facture ' || v_f.id || ')');
    v_n := v_n + 1;
  end loop;
  if v_n < 10 then raise exception '21 : le rejeu n''a regardé que % factures', v_n; end if;
end $$;

-- ------------------------------------------------------------------ Critère 22 : le journal et les vues d'historique
-- Une correction d'AVANT 074 : ni valeur lue ni règle. Posée par le propriétaire des tables, les deux déclencheurs de 074 et de 011 coupés le temps de
-- l'ajout (comme une ligne qui existait déjà), puis remis.
reset role;
select pg_temp.voie('');
alter table public.factures_corrections disable trigger ab_correction_avant;
alter table public.factures_corrections disable trigger ac_correction_heure;
with n as (
  insert into public.factures_corrections (facture_id, champ, valeur, regle_m16, corrige_le)
  select id, 'fournisseur', 'Ancien nom', false, now() - interval '40 days' from t74 where nom = 'f1' returning id)
insert into t74 select 'ancienne', id from n;
alter table public.factures_corrections enable trigger ab_correction_avant;
alter table public.factures_corrections enable trigger ac_correction_heure;
set role porte;
do $$
declare v_f uuid := (select id from t74 where nom = 'f1'); v_b uuid := (select id from t74 where nom = 'b'); r jsonb; v_c uuid; v_old uuid; v_n int;
begin
  perform pg_temp.voie('ecran');
  r := public.corriger_champ(v_f, 'montant_ht', '77');
  v_c := (r ->> 'correction_id')::uuid;
  -- Le journal du socle garde l'écriture (ajout seul : pas d'« avant », l'« après » porte la valeur lue et la valeur corrigée).
  reset role;
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures_corrections' and j.enregistrement_id = v_c
                          and j.avant is null and j.apres ->> 'valeur' = '77.00' and j.apres ->> 'valeur_lue' = '100.00' and j.qui = 'alice@exemple.test'), 1,
    '22 : le journal du socle contient l''écriture (valeur lue et valeur corrigée)');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures_corrections'
                          and j.enregistrement_id in (select c.id from public.factures_corrections c where c.facture_id = v_f)),
                       (select count(*)::int from public.factures_corrections c where c.facture_id = v_f), '22 : chaque écriture de l''historique est au journal');
  set role porte;
  v_old := (select id from t74 where nom = 'ancienne');
  perform pg_temp.egal((select concat_ws('|', champ, valeur_lue, valeur, genre, en_vigueur, qui, par_ou, quand is not null) from public.v_corrections_facture where correction_id = v_c),
    'montant_ht|100.00|77.00|correction|t|alice@exemple.test|ecran|t', '22 : v_corrections_facture : lue, corrigée, qui, quand, par où');
  perform pg_temp.egal((select (valeur_lue is null)::text || '|' || (par_ou is null)::text || '|' || valeur || '|' || en_vigueur from public.v_corrections_facture where correction_id = v_old),
    'true|true|Ancien nom|false', '22 : une ancienne correction sort avec une valeur lue VIDE (jamais reconstituée)');
  perform pg_temp.egal((select correction_id from public.v_corrections_facture where facture_id = v_f limit 1), v_c, '22 : l''historique sort du plus récent au plus ancien');
  perform pg_temp.egal((select count(*)::int from public.v_corrections_facture where facture_id = v_f and champ = 'montant_ht' and en_vigueur), 1, '22 : une seule ligne en vigueur par champ');
  -- Par mois, fournisseur, champ.
  perform pg_temp.egal((select nb_corrections::text || '|' || nb_retours_valeur_lue from public.v_corrections_du_mois
                         where mois = date_trunc('month', now() at time zone 'Europe/Paris')::date and champ = 'siren' and par_ou = 'ecran' and fournisseur = 'Fournisseur Exemple'), '2|0',
    '22 : v_corrections_du_mois regroupe par mois, fournisseur et champ');
  select count(*) into v_n from public.v_corrections_du_mois where mois = date_trunc('month', (now() - interval '40 days') at time zone 'Europe/Paris')::date and champ = 'fournisseur';
  perform pg_temp.egal(v_n, 1, '22 : une correction d''un autre mois est rangée dans son mois');
  perform pg_temp.egal((select sum(nb_corrections + nb_retours_valeur_lue + nb_lignes_ajoutees)::int from public.v_corrections_du_mois),
                       (select count(*)::int from public.factures_corrections), '22 : la revue du mois compte toutes les écritures');
  r := public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
end $$;

-- ------------------------------------------------------------------ Critère 23 : les rôles et l'isolement des espaces
reset role;
do $$
declare v_f text; v_role text; v_fn text;
begin
  foreach v_fn in array array['public.corriger_champ(uuid, text, text, text, text, uuid)', 'public.revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', v_fn, 'execute'), true, '23 : porte exécute ' || v_fn);
    foreach v_role in array array['indicateurs', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'public'] loop
      perform pg_temp.egal(has_function_privilege(v_role, v_fn, 'execute'), false, '23 : ' || v_role || ' n''exécute pas ' || v_fn);
    end loop;
  end loop;
  foreach v_fn in array array['v_factures_corrections_etat', 'v_corrections_facture', 'v_corrections_du_mois', 'v_factures_doublons_fournisseur'] loop
    foreach v_role in array array['porte', 'robot_reflets', 'indicateurs'] loop
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_fn, 'select'), true, '23 : ' || v_role || ' lit ' || v_fn);
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_fn, 'insert') or has_table_privilege(v_role, 'public.' || v_fn, 'update'), false, '23 : ' || v_role || ' n''écrit pas ' || v_fn);
    end loop;
  end loop;
end $$;
set role indicateurs;
do $$ begin
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', (select id from t74 where nom = 'f1'), 'fournisseur', 'x'), 'MESSAGE:permission denied');
  perform pg_temp.egal((select count(*)::int from public.factures where id = (select id from t74 where nom = 'f1')), 1, '23 : indicateurs lit toujours la vue factures');
  perform pg_temp.egal((select count(*)::int from public.v_factures_corrections_etat where facture_id = (select id from t74 where nom = 'f1')), 1, '23 : indicateurs lit l''état des corrections');
end $$;
set role robot_reflets;
do $$ begin
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', (select id from t74 where nom = 'f1'), 'fournisseur', 'x'), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, %L, null)', (select id from t74 where nom = 'f1'), 'fournisseur'), 'MESSAGE:permission denied');
  perform set_config('app.par_ou', '', false);
end $$;
set role porte;
-- Deux espaces ne voient pas les corrections l'un de l'autre.
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$
declare v_f uuid := (select id from t74 where nom = 'f1');
begin
  perform pg_temp.voie('ecran');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections), 0, '23 : l''espace B ne voit aucune correction de l''espace A');
  perform pg_temp.egal((select count(*)::int from public.v_corrections_facture) + (select count(*)::int from public.v_corrections_du_mois)
                     + (select count(*)::int from public.v_factures_corrections_etat), 0, '23 : l''espace B ne voit rien dans les vues');
  perform pg_temp.doit_echouer(format('select public.corriger_champ(%L, %L, %L)', v_f, 'fournisseur', 'x'), 'facture_introuvable');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, %L, null)', v_f, 'fournisseur'), 'facture_introuvable');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- Le registre et le mode d'emploi connaissent les colonnes nouvelles.
do $$
declare v_manque text;
begin
  select string_agg(c, ', ') into v_manque from unnest(array['ligne_id', 'genre', 'valeur_lue', 'lot_id', 'regle_m16']) c
   where not exists (select 1 from pg_temp.mode_champs() m where m.objet = 'factures_corrections' and m.champ = c and m.archive_le is null);
  if v_manque is not null then raise exception '23 : le mode d''emploi ne connaît pas : %', v_manque; end if;
end $$;

-- ------------------------------------------------------------------ Critère 25 : les cadenas de la relecture regardent les corrections EN VIGUEUR
do $$
declare v_s text := pg_temp.siren('7400041'); v_f uuid; r jsonb;
begin
  perform pg_temp.voie('ecran');
  v_f := pg_temp.scan(v_s, 'R-1', 100, 20, 120);
  insert into t74 values ('r', v_f);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '25 : jamais corrigée : faux');
  r := public.corriger_champ(v_f, 'montant_ht', '99');
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), true, '25 : une correction d''en-tête en vigueur : vrai');
end $$;
-- Le rôle de lecture tente la relecture (la copie exacte du scan affiché) : refusée tant qu'une correction est en vigueur.
create or replace function pg_temp.relire(p_f uuid) returns void language plpgsql as $$
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    select 'relecture:facture', s.facture_id || '/' || s.id, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
           s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || jsonb_build_object('bons', '[]'::jsonb)
      from public.factures_scans s where s.facture_id = p_f order by s.rang desc limit 1;
  exception when others then
    set role porte;
    perform set_config('app.utilisateur', 'alice@exemple.test', false);
    perform set_config('app.par_ou', 'ecran', false);
    raise;
  end;
  set role porte;
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
reset role;
grant execute on function pg_temp.relire(uuid) to public;
set role porte;
do $$
declare v_f uuid := (select id from t74 where nom = 'r'); r jsonb; v_l uuid; v_n int;
begin
  -- 140 (relecture par le code de toute facture) : la relecture n'est plus refusée par une correction en vigueur ; elle PASSE et la personne garde la main
  -- (avant 140 : « correction en vigueur : le scan de relecture est refusé »).
  perform pg_temp.relire(v_f);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), 2, '25 : correction en vigueur : le scan de relecture passe (140)');
  perform pg_temp.egal((select x.montant_ht from public.factures x where x.id = v_f), 99::numeric, '25 : correction en vigueur : la valeur corrigée reste affichée (140)');
  -- Toutes les corrections annulées : la facture peut de nouveau recevoir un scan.
  r := public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '25 : correction annulée : faux');
  perform pg_temp.relire(v_f);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f and source_nom = 'relecture:facture'), 2,
    '25 : toutes les corrections annulées : le scan de relecture est accepté');
  -- Les lignes (écrites à partir de la migration suivante) comptent déjà : une correction de ligne, puis son retour, puis une ligne ajoutée.
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(v_f, '[{"designation":"Ciment","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100}]', 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  select id into v_l from public.lignes_facture_lues where facture_id = v_f and archive_le is null;
  perform set_config('app.m16_porte', '1', false);
  insert into public.factures_corrections (facture_id, champ, valeur, ligne_id) values (v_f, 'ligne_designation', 'Ciment gris', v_l);
  perform pg_temp.egal((select valeur_lue from public.factures_corrections where facture_id = v_f and ligne_id = v_l), 'Ciment', '25 : la valeur lue d''un champ de ligne est posée par la base');
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), true, '25 : une correction de ligne en vigueur : vrai');
  insert into public.factures_corrections (facture_id, champ, genre, ligne_id) values (v_f, 'ligne_designation', 'retour_lue', v_l);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), false, '25 : correction de ligne annulée : faux');
  insert into public.factures_corrections (facture_id, genre, ligne_id) values (v_f, 'ajout_ligne', gen_random_uuid());
  perform set_config('app.m16_porte', '', false);
  perform pg_temp.egal(public.facture_a_corrections_en_vigueur(v_f), true, '25 : une ligne ajoutée à la main : vrai');
  perform pg_temp.egal((select nb_corrections_en_vigueur from public.v_factures_corrections_etat where facture_id = v_f), 1, '25 : le compte : la ligne ajoutée seulement');
  select count(*) into v_n from public.factures_scans where facture_id = v_f;
  -- 140 : le scan de relecture passe aussi (avant 140 : « une ligne ajoutée à la main bloque la relecture ») ; la ligne ajoutée à la main reste, et les lignes ne se remplacent
  -- toujours pas par l'ancienne voie (ci-dessous) ni par la nouvelle (geste_sur_ligne, test 140).
  perform pg_temp.relire(v_f);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), v_n + 1, '25 : une ligne ajoutée à la main : le scan de relecture passe (140)');
  perform pg_temp.egal((select nb_corrections_en_vigueur from public.v_factures_corrections_etat where facture_id = v_f), 1, '25 : la ligne ajoutée à la main reste (140)');
  -- Le second cadenas (remplacement des lignes par la relecture) regarde la même fonction.
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  perform pg_temp.doit_echouer(format('select public.relecture_remplacer_lignes(%L, %L::jsonb, %L)', v_f, '[]', 'robot:lecture'), 'relecture_refusee');
  set role porte;
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ Compléments de la relecture (critères 1, 2, 13, 16)
do $$
declare v_s text := pg_temp.siren('7400051'); v_f uuid; r jsonb; c public.factures_corrections%rowtype; v_n int;
begin
  perform pg_temp.voie('ecran');
  v_f := pg_temp.scan(v_s, 'N-1', 100, 20, 120);
  r := public.corriger_champ(v_f, 'montant_ht', '90');

  -- 1 : une « nouvelle lecture » du robot par la vue factures (l'analyse seule change) n'écrit JAMAIS la valeur corrigée comme valeur lue du nouveau scan.
  perform pg_temp.voie('n8n');
  perform pg_temp.robot('n8n');
  update public.factures set extraction = extraction || '{"relu": true}'::jsonb where id = v_f;
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.voie('ecran');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), 2, '1 : la nouvelle lecture ajoute un scan');
  perform pg_temp.egal((select montant_ht from public.factures_scans where facture_id = v_f order by rang desc limit 1), 100.00::numeric(12,2),
    '1 : le nouveau scan garde la valeur LUE (100), pas la valeur corrigée (90)');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 90.00::numeric(12,2), '1 : la vue affiche toujours la correction (90)');
  r := public.revenir_valeur_lue(v_f, null, 'montant_ht', null);
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 100.00::numeric(12,2), '1 : le retour à la valeur lue rend bien 100');
  -- Une nouvelle lecture qui CHANGE elle-même le champ est gardée telle quelle (c'est une vraie lecture).
  r := public.corriger_champ(v_f, 'montant_ht', '90');
  perform pg_temp.voie('n8n');
  perform pg_temp.robot('n8n');
  update public.factures set extraction = extraction || '{"relu": 2}'::jsonb, montant_ht = 95 where id = v_f;

  -- 16 : un rôle de robot n'est jamais « l'écran », même s'il pose lui-même la voie : numéro refusé, par la table comme par la vue.
  perform pg_temp.voie('ecran');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', v_f, 'numero', 'N-9'), 'champ_ecran_seulement');
  perform pg_temp.doit_echouer(format('update public.factures set numero = %L where id = %L', 'N-9', v_f), 'champ_ecran_seulement');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform pg_temp.egal((select montant_ht from public.factures_scans where facture_id = v_f order by rang desc limit 1), 95.00::numeric(12,2),
    '1 : une nouvelle lecture qui change le champ garde sa propre valeur lue (95)');
  perform pg_temp.egal((select montant_ht from public.factures where id = v_f), 90.00::numeric(12,2), '1 : et la correction de la personne reste affichée (90)');
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where facture_id = v_f and champ = 'numero'), 0, '16 : robot + voie écran : aucun numéro écrit');

  -- 2 : la marque de la porte ne vaut que pour l'écran ou l'assistant : avec une autre voie, l'écriture reste sur l'ancien chemin.
  perform pg_temp.voie('n8n');
  perform set_config('app.m16_porte', '1', false);
  insert into public.factures_corrections (facture_id, champ, valeur) values (v_f, 'montant_tva', '19') returning * into c;
  perform pg_temp.egal(c.regle_m16, false, '2 : rôle porte + marque + voie n8n : pas de règle « dernier mot »');
  perform pg_temp.doit_echouer(format('insert into public.factures_corrections (facture_id, champ, genre) values (%L, %L, %L)', v_f, 'montant_tva', 'retour_lue'), 'correction_hors_porte');
  perform set_config('app.m16_porte', '', false);
  -- L'ancien chemin garde ses contrôles d'avant : un fournisseur de 201 caractères y passe toujours (refusé seulement par les fonctions de la porte).
  insert into public.factures_corrections (facture_id, champ, valeur) values (v_f, 'fournisseur', repeat('a', 201));
  perform pg_temp.voie('ecran');

  -- 13 : SIREN corrigé en VIDE : enregistré, la fiche n'a plus de clé, l'avertissement le dit.
  r := public.corriger_champ(v_f, 'siren', '');
  perform pg_temp.egal(pg_temp.a(r, 'fiche_sans_cle') and not pg_temp.a(r, 'siren_invalide'), true, '13 : SIREN corrigé en vide : avertissement fiche_sans_cle');
  perform pg_temp.egal((select (fournisseur_siren is null)::text from public.factures_identite where id = v_f), 'true', '13 : SIREN corrigé en vide : la fiche n''a plus de clé SIREN');
  perform pg_temp.egal((select coalesce(fournisseur_siren_affiche, '∅') || '|' || siren_saisi_a_la_main from public.v_factures_corrections_etat where facture_id = v_f), '∅|true',
    '13 : SIREN corrigé en vide : affiché vide');
end $$;

-- 23 (suite) : après les deux passages des migrations, seul le rôle de lecture exécute relecture_remplacer_lignes.
reset role;
do $$
declare v_role text;
begin
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'public'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.relecture_remplacer_lignes(uuid, jsonb, text)', 'execute'), false, '23 : ' || v_role || ' n''exécute pas relecture_remplacer_lignes');
  end loop;
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.relecture_remplacer_lignes(uuid, jsonb, text)', 'execute'), true, '23 : le rôle de lecture l''exécute');
end $$;
