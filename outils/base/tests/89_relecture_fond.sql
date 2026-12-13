-- 89 : la RELECTURE À FOND (migration 089). Chaque contrôle porte son numéro (R17, R5, R18, R20 du brief).
--   Le cadenas de factures_scans laisse passer le cas nominal et refuse chaque autre ; les autres rôles ne peuvent pas écrire « relecture:fond » ; le remplacement des lignes ; les droits.
-- Données INVENTÉES seulement. Exemples à 100 €.
\ir aides.inc

create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
-- Une facture « À valider » reçue par le robot : un seul scan, avec fichier, SIREN (ou pas) et IBAN (ou pas).
create or replace function pg_temp.facture(p_siren text, p_numero text, p_iban text default null, p_ech text default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Lu', p_numero, date '2026-11-02', 100, 20, 120, 'f/' || gen_random_uuid() || '.pdf',
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', p_siren), 'iban', p_iban, 'echeance', p_ech, 'avertissements', '[]'::jsonb))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_f;
end $$;
-- Le robot de lecture ajoute un scan « relecture:fond » : la copie du scan affiché, avec les changements demandés (p_o : numero, date_facture, montant_*, type_document, fichier_path, email_expediteur, extraction).
create or replace function pg_temp.fond(p_f uuid, p_o jsonb default '{}', p_ref text default null, p_role text default 'robot_lecture') returns void language plpgsql as $$
begin
  perform set_config('app.utilisateur', case when p_role = 'robot_lecture' then 'robot:lecture' else 'n8n' end, false);
  perform set_config('app.par_ou', case when p_role = 'robot_lecture' then 'robot:lecture' else 'n8n' end, false);
  execute format('set role %I', p_role);
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    select 'relecture:fond', coalesce(p_ref, s.facture_id || '/fond-1'), s.facture_id, s.courriel_id, s.email_message_id, coalesce(p_o ->> 'email_expediteur', s.email_expediteur), s.piece_jointe,
           coalesce(p_o ->> 'fichier_path', s.fichier_path), s.fournisseur, coalesce(p_o ->> 'numero', s.numero), coalesce((p_o ->> 'date_facture')::date, s.date_facture),
           coalesce((p_o ->> 'montant_ht')::numeric, s.montant_ht), coalesce((p_o ->> 'montant_tva')::numeric, s.montant_tva), coalesce((p_o ->> 'montant_ttc')::numeric, s.montant_ttc),
           coalesce((p_o ->> 'type_document'), s.type_document), coalesce(p_o -> 'extraction', s.extraction || jsonb_build_object('relecture_fond', jsonb_build_object('version', 1, 'scan_precedent', s.id)))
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
-- Les lignes, sous le rôle de lecture.
create or replace function pg_temp.lignes_fond(p_f uuid, p_lignes jsonb) returns integer language plpgsql as $$
declare v_n integer;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    v_n := public.relecture_fond_remplacer_lignes(p_f, p_lignes, 'robot:lecture');
  exception when others then
    set role porte;
    perform set_config('app.utilisateur', 'alice@exemple.test', false);
    perform set_config('app.par_ou', 'ecran', false);
    raise;
  end;
  set role porte;
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.par_ou', 'ecran', false);
  return v_n;
end $$;
create or replace function pg_temp.avec_lignes(p_f uuid, p_lignes jsonb) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true);
begin
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(p_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.voie('ecran');

-- ------------------------------------------------------------------ R17 : le cas nominal (SIREN complété, IBAN complété, lignes remplacées, rien d'effacé)
do $$
declare v_s text := pg_temp.siren('8900001'); v_f uuid; v_n integer; v_extr jsonb;
begin
  v_f := pg_temp.facture(null, 'N-1');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_f), true, 'R17 : la fiche n''a pas de SIREN au départ');
  perform pg_temp.avec_lignes(v_f, '[{"designation":"Ciment","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100}]');
  v_extr := jsonb_build_object('numero', 'N-1', 'fournisseur', jsonb_build_object('siren', v_s), 'iban', 'FR7630006000011234567890189', 'relecture_fond', jsonb_build_object('version', 1));
  perform pg_temp.fond(v_f, jsonb_build_object('extraction', v_extr));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), 2, 'R17 : un scan de plus, l''ancien est intact');
  perform pg_temp.egal((select fournisseur_siren from public.factures_identite where id = v_f), v_s, 'R17 : la fiche reçoit le SIREN par le déclencheur existant');
  perform pg_temp.egal((select (fournisseur_siren = v_s and par_ou = 'robot:lecture')::text from public.factures_scans where facture_id = v_f and source_nom = 'relecture:fond'), 'true', 'R17 : le scan porte les clés calculées et la voie du robot de lecture');
  perform pg_temp.egal((select extraction ->> 'iban' from public.factures_scans where facture_id = v_f order by rang limit 1), null, 'R17 : l''ancien scan n''a pas bougé');
  v_n := pg_temp.lignes_fond(v_f, '[{"designation":"Ciment gris","quantite":2,"unite":"sac","prix_unitaire_ht":50,"remise_pct":0,"montant_ht":100}]');
  perform pg_temp.egal(v_n, 1, 'R17 : une nouvelle ligne');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_f and archive_le is null), 1, 'R17 : une ligne en cours');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_f and archive_le is not null), 1, 'R17 : l''ancienne ligne est ARCHIVÉE, jamais effacée');
  -- Rejouable par version : la même référence est refusée, la version suivante passe.
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_f), null);
  perform pg_temp.fond(v_f, jsonb_build_object('extraction', v_extr), v_f || '/fond-2');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f and source_nom = 'relecture:fond'), 2, 'R17 : la version suivante est acceptée');
end $$;

-- ------------------------------------------------------------------ R5 et R20 : chaque refus (rien n'est écrit)
do $$
declare
  v_s text := pg_temp.siren('8900011'); v_s2 text := pg_temp.siren('8900021'); v_f uuid; v_g uuid; v_ex jsonb; v_cas text; v_n int;
  v_ib text := 'FR7630006000011234567890189';
begin
  v_f := pg_temp.facture(v_s, 'R-1', v_ib);
  v_ex := jsonb_build_object('numero', 'R-1', 'fournisseur', jsonb_build_object('siren', v_s), 'iban', v_ib);
  select count(*) into v_n from public.factures_scans where facture_id = v_f;
  -- R5 : un autre SIREN, ou un SIREN qui disparaît : refus à détail distinct.
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex || jsonb_build_object('fournisseur', jsonb_build_object('siren', v_s2)))::text), 'relecture_siren_different');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex || '{"fournisseur": {"siren": null}}')::text), 'relecture_siren_different');
  -- B4 : montants, date, type, numéro, expéditeur, fichier, IBAN : rien ne change en silence.
  foreach v_cas in array array['{"montant_ht": 101}', '{"montant_tva": 21}', '{"montant_ttc": 121}', '{"date_facture": "2026-11-03"}', '{"type_document": "avoir"}', '{"numero": "R-9"}',
                               '{"email_expediteur": "x@exemple.test"}', '{"fichier_path": "f/autre.pdf"}'] loop
    perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, v_cas), 'relecture_refusee');
  end loop;
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex || '{"iban": "FR7630006000011234567890190"}')::text), 'relecture_refusee');   -- autre IBAN
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex || '{"iban": null}')::text), 'relecture_refusee');   -- IBAN perdu
  -- Référence mal formée ou d'une autre fiche.
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L, %L)', v_f, '{}', 'abc/fond-1'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L, %L)', v_f, '{}', v_f || '/fond-1000'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L, %L)', v_f, '{}', v_f || '/fond-x'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L, %L)', v_f, '{}', gen_random_uuid() || '/fond-1'), 'relecture_refusee');
  -- Extraction qui n'est pas un objet.
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', '[1]'::jsonb)::text), 'relecture_refusee');
  -- Les autres rôles ne peuvent pas écrire « relecture:fond » (le robot n8n non plus).
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L, null, %L)', v_f, '{}', 'robot_reflets'), 'reflet_robot_seulement');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), v_n, 'R5 : aucun scan n''a été écrit par ces refus');
  -- Le cas nominal passe sur la même facture (IBAN et SIREN identiques) : le cadenas n'est pas un mur.
  perform pg_temp.fond(v_f, jsonb_build_object('extraction', v_ex || '{"destinataire": {"nom": "Client Exemple"}}'));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f), v_n + 1, 'R17 : SIREN et IBAN identiques : accepté');
  -- Un IBAN absent de l'ancien scan peut être complété.
  v_g := pg_temp.facture(v_s2, 'R-2', null);
  perform pg_temp.fond(v_g, jsonb_build_object('extraction', jsonb_build_object('numero', 'R-2', 'fournisseur', jsonb_build_object('siren', v_s2), 'iban', v_ib)));
  perform pg_temp.egal((select iban_normalise from public.factures_scans where facture_id = v_g order by rang desc limit 1), v_ib, 'R17 : IBAN complété accepté');
end $$;

-- R20 : scan affiché pas lu, lecture normale en attente, décidée, rouverte, archivée, corrigée à la main.
do $$
declare
  v_s text := pg_temp.siren('8900031'); v_f uuid; v_a uuid; v_ag uuid; v_ch uuid; v_c uuid;
begin
  select x.agence_id into v_ag from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur Décidé', 'Agence Décidée', 'Ville', 'alice@exemple.test') x;
  v_ch := public.creer_chantier('Chantier Exemple', null, 'Client Exemple', null, 5000, 'en_cours', null, null, 'alice@exemple.test');
  -- décidée (acceptée) : refus
  v_f := pg_temp.facture(v_s, 'D-1');
  perform pg_temp.avec_lignes(v_f, '[{"designation":"Gravier","quantite":1,"unite":"t","prix_unitaire_ht":100,"montant_ht":100}]');
  perform public.decider_facture(v_f, 'accepter', v_ag, v_ch, null, null, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_f), 'relecture_refusee');
  -- rouverte : « À valider » de nouveau, mais déjà décidée une fois : refus (V1)
  perform public.rouvrir_facture(v_f, 'Erreur', 'alice@exemple.test');
  perform pg_temp.egal(public.statut_de_facture(v_f)::text, 'a_valider', 'R20 : rouverte = À valider');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_f), 'relecture_refusee');
  -- archivée
  v_a := pg_temp.facture(v_s, 'D-2');
  perform public.decider_facture(v_a, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  perform public.archiver_facture(v_a, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_a), 'relecture_refusee');
  -- corrigée à la main : refus ; correction annulée : accepté
  v_c := pg_temp.facture(v_s, 'D-3');
  perform public.corriger_champ(v_c, 'montant_ht', '99');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_c), 'relecture_refusee');
  perform public.revenir_valeur_lue(v_c, null, 'montant_ht', null);
  perform pg_temp.fond(v_c);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_c and source_nom = 'relecture:fond'), 1, 'R20 : correction annulée : relue');
end $$;

-- R20 : le scan affiché est une lecture ratée (extraction vide, erreur) : refus.
do $$
declare v_s text := pg_temp.siren('8900041'); v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur', true);
begin
  v_f := pg_temp.facture(v_s, 'E-1');
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, fichier_path, extraction, extraction_erreur) values (v_f, 'f/erreur.pdf', null, 'Lecture impossible');
  perform pg_temp.redevenir(v_role, v_qui);
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_f), 'relecture_refusee');
end $$;

-- R8 : une autre fiche porte déjà les clés que le nouveau scan donnerait : refus nommé, aucune fusion.
do $$
declare v_s text := pg_temp.siren('8900051'); v_a uuid; v_b uuid;
begin
  v_a := pg_temp.facture(v_s, 'X-1');
  v_b := pg_temp.facture(null, 'X-1');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_b, jsonb_build_object('extraction', jsonb_build_object('numero', 'X-1', 'fournisseur', jsonb_build_object('siren', v_s)))::text), 'facture_doublon');
  perform pg_temp.egal((select fournisseur_siren is null from public.factures_identite where id = v_b), true, 'R8 : la fiche garde ses clés, aucune fusion');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_b), 1, 'R8 : aucun scan écrit');
end $$;

-- ------------------------------------------------------------------ R2 / R18 : le remplacement des lignes
do $$
declare v_s text := pg_temp.siren('8900061'); v_f uuid; v_g uuid; v_h uuid; v_n integer;
begin
  v_f := pg_temp.facture(v_s, 'L-1');
  -- Dernier scan pas « relecture:fond » : refus.
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_f, '[{"designation":"A","quantite":1,"montant_ht":100}]'), 'relecture_refusee');
  perform pg_temp.fond(v_f);
  -- Une facture SANS aucune ligne en reçoit (072 la refusait).
  v_n := pg_temp.lignes_fond(v_f, '[{"designation":"A","quantite":1,"montant_ht":60},{"designation":"B","quantite":1,"montant_ht":40}]');
  perform pg_temp.egal(v_n, 2, 'R2 : facture sans ligne : deux lignes écrites');
  -- Les nouvelles lignes ne font pas le HT : refus ; tableau vide : refus ; pas un tableau : refus.
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_f, '[{"designation":"A","quantite":1,"montant_ht":90}]'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_f, '[]'), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_f, '{}'), 'relecture_refusee');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_f and archive_le is null), 2, 'R2 : les refus n''ont rien changé');
  -- Les anciennes lignes qui FONT déjà le HT sont remplacées aussi (une remise change sans changer le total) : c'est la différence avec 072.
  v_n := pg_temp.lignes_fond(v_f, '[{"designation":"A","quantite":2,"prix_unitaire_ht":50,"remise_pct":10,"montant_ht":100}]');
  perform pg_temp.egal(v_n, 1, 'R2 : remplacement alors que les anciennes lignes faisaient déjà le HT');
  perform pg_temp.egal((select remise_pct from public.lignes_facture_lues where facture_id = v_f and archive_le is null), 10.00::numeric, 'R2 : la remise est rangée');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_f and archive_le is not null), 2, 'R2 : les anciennes lignes sont archivées');
  -- Une contestation sur la facture : refus nommé, et le scan écrit dans la même transaction serait annulé par l'appelant.
  v_g := pg_temp.facture(pg_temp.siren('8900071'), 'L-2');
  perform pg_temp.avec_lignes(v_g, '[{"designation":"Sable","quantite":1,"unite":"t","prix_unitaire_ht":100,"montant_ht":100}]');
  perform pg_temp.fond(v_g);
  -- Facture décidée : refus même avec un scan « relecture:fond » en dernier.
  v_h := pg_temp.facture(pg_temp.siren('8900081'), 'L-3');
  perform pg_temp.fond(v_h);
  perform public.decider_facture(v_h, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_h, '[{"designation":"A","quantite":1,"montant_ht":100}]'), 'relecture_refusee');
end $$;

-- ------------------------------------------------------------------ Droits : seul le rôle de lecture exécute les deux fonctions ; il lit deux colonnes de coûts, jamais le reste
reset role;
do $$
declare v_role text; v_f text;
begin
  foreach v_f in array array['public.relecture_fond()', 'public.relecture_fond_remplacer_lignes(uuid, jsonb, text)'] loop
    foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'public'] loop
      perform pg_temp.egal(has_function_privilege(v_role, v_f, 'execute'), false, 'R17 : ' || v_role || ' n''exécute pas ' || v_f);
    end loop;
    perform pg_temp.egal(has_function_privilege('robot_lecture', v_f, 'execute'), true, 'R17 : le rôle de lecture exécute ' || v_f);
  end loop;
  perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = 'public.relecture_fond_remplacer_lignes(uuid, jsonb, text)'::regprocedure), false, 'B2 : jamais security definer');
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.couts_ia', 'cout_eur', 'select') and has_column_privilege('robot_lecture', 'public.couts_ia', 'workflow', 'select'), true, 'B2 : il lit workflow et cout_eur');
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.couts_ia', 'cle_fiche', 'select') or has_column_privilege('robot_lecture', 'public.couts_ia', 'modele', 'select')
                       or has_table_privilege('robot_lecture', 'public.couts_ia', 'select'), false, 'B2 : jamais une autre colonne de coûts');
end $$;
-- Sous le rôle de lecture, la somme des coûts par workflow se lit (sécurité par ligne comprise), et rien d'autre.
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
begin
  perform sum(coalesce(cout_eur, 0.05)) from public.couts_ia where workflow = 'relecture-fond';
  perform pg_temp.doit_echouer('select modele from public.couts_ia', null);
  perform pg_temp.doit_echouer('select * from public.couts_ia', null);
  perform pg_temp.egal(public.relecture_fond(), true, 'R17 : le repère est vrai');
end $$;
reset role;

-- ------------------------------------------------------------------ I1 : la date d'échéance ne change jamais en silence ; I5 : refus joués un par un ; R18 : retour arrière d'une facture
do $$
declare
  v_s text := pg_temp.siren('8900091'); v_f uuid; v_g uuid; v_h uuid; v_c uuid; l1 uuid; v_ex jsonb;
begin
  -- I1 : échéance
  v_f := pg_temp.facture(v_s, 'E-1', null, '2026-12-15');
  v_ex := jsonb_build_object('numero', 'E-1', 'fournisseur', jsonb_build_object('siren', v_s), 'echeance', '2027-06-30', 'iban', null, 'avertissements', '[]'::jsonb);
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex)::text), 'relecture_refusee');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L, %L)', v_f, jsonb_build_object('extraction', v_ex || '{"echeance": null}')::text), 'relecture_refusee');
  perform pg_temp.fond(v_f, jsonb_build_object('extraction', v_ex || '{"echeance": "2026-12-15"}'));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_f and source_nom = 'relecture:fond'), 1, 'I1 : la même échéance est acceptée');
  v_g := pg_temp.facture(pg_temp.siren('8900101'), 'E-2', null, null);
  perform pg_temp.fond(v_g, jsonb_build_object('extraction', jsonb_build_object('numero', 'E-2', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('8900101')), 'echeance', '2027-01-31', 'iban', null, 'avertissements', '[]'::jsonb)));
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_g and source_nom = 'relecture:fond'), 1, 'I1 : une échéance qui manquait peut être complétée');

  -- I5 : une LIGNE corrigée à la main : la relecture est refusée
  v_c := pg_temp.facture(pg_temp.siren('8900121'), 'C-1');
  perform pg_temp.avec_lignes(v_c, '[{"designation":"Ciment gris","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100}]');
  select id into l1 from public.lignes_facture_lues where facture_id = v_c and archive_le is null;
  perform public.corriger_ligne(l1, 'ligne_designation', 'Ciment blanc');
  perform pg_temp.doit_echouer(format('select pg_temp.fond(%L)', v_c), 'relecture_refusee');
end $$;

-- I5 / R18 : « à négocier » (relecture_saisie), lien article reporté, retour arrière d'une facture. La décision est posée sous le compte d'administration (réglage local de la fonction).
do $$
declare
  v_f uuid; v_g uuid; v_four uuid; v_art uuid; v_l uuid; v_ag uuid;
  v_qui text := 'alice@exemple.test';
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four from public.creer_agence_et_fournisseur(pg_temp.siren('8900141') || '00012', null, 'Fournisseur Lu 141', 'Agence 141', 'Ville', v_qui) a;
  v_art := public.article_pour_ligne(v_four, 'R1', 'Tube', 'm', null, null, v_qui, null);
  -- facture 1 : « à négocier » sur une de ses lignes -> les lignes ne se remplacent pas
  v_f := pg_temp.facture(pg_temp.siren('8900131'), 'N-1');
  perform pg_temp.avec_lignes(v_f, '[{"reference_fournisseur":"R1","designation":"Tube","quantite":2,"unite":"m","prix_unitaire_ht":50,"montant_ht":100}]');
  perform pg_temp.fond(v_f);
  select id into v_l from public.lignes_facture_lues where facture_id = v_f and archive_le is null;
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par, facture_origine_id)
  values (v_art, 'acceptee', 6, current_date, v_qui, v_f);
  perform set_config('app.hausse_par_fonction', '', true);
  perform pg_temp.doit_echouer(format('select pg_temp.lignes_fond(%L, %L)', v_f, '[{"reference_fournisseur":"R1","designation":"Tube","quantite":2,"unite":"m","prix_unitaire_ht":50,"montant_ht":100}]'), 'relecture_saisie');

  -- facture 2 : une ligne reliée à un article se retrouve à l'identique : le lien est reporté
  v_g := pg_temp.facture(pg_temp.siren('8900151'), 'N-2');
  perform pg_temp.avec_lignes(v_g, '[{"reference_fournisseur":"R1","designation":"Tube","quantite":2,"unite":"m","prix_unitaire_ht":30,"montant_ht":60},{"reference_fournisseur":"R2","designation":"Raccord","quantite":4,"unite":"u","prix_unitaire_ht":10,"montant_ht":40}]');
  perform pg_temp.fond(v_g);
  select id into v_l from public.lignes_facture_lues where facture_id = v_g and archive_le is null and reference_fournisseur = 'R1';
  perform public.lier_ligne_article(v_l, v_art);
  perform pg_temp.lignes_fond(v_g, '[{"reference_fournisseur":"R1","designation":"Tube","quantite":2,"unite":"m","prix_unitaire_ht":30,"montant_ht":60},{"reference_fournisseur":"R2","designation":"Raccord","quantite":4,"unite":"u","prix_unitaire_ht":10,"montant_ht":40}]');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                         where l.facture_id = v_g and l.archive_le is null and a.archive_le is null and a.article_fournisseur_id = v_art), 1, 'I5 : le lien article est reporté sur la ligne retrouvée');
  perform set_config('essai.facture', v_g::text, false);
end $$;

-- R18 : le retour arrière d'UNE facture (script d'orchestrateur, joué ici sous le compte d'administration) : scan de reprise, lignes d'origine, lien article remis, rien d'effacé.
reset role;
select current_setting('essai.facture') as facture \gset
\set espace espace-a
begin;
\ir ../scripts/089-revenir-facture.sql
do $$
declare v_g uuid := current_setting('essai.facture')::uuid;
begin
  perform pg_temp.egal((select source_nom from public.factures_scans where facture_id = v_g order by rang desc limit 1), 'reprise:relecture-fond', 'R18 : le dernier scan est la reprise');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v_g and source_nom = 'relecture:fond'), 1, 'R18 : le scan de la relecture est gardé, rien n''est effacé');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues where facture_id = v_g and archive_le is null), 2, 'R18 : les deux lignes d''origine sont en cours');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                         where l.facture_id = v_g and l.archive_le is null and a.archive_le is null), 1, 'R18 : le lien article est remis');
end $$;
commit;
