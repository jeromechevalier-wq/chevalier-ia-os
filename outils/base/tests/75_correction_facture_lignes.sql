-- 75 : corriger à la main les LIGNES d'une facture (M16, migration 075). Chaque contrôle porte le numéro de son critère d'acceptation.
--   La valeur lue n'est jamais écrasée ; une ligne vide est ignorée ; la personne a le dernier mot ; les contrôles avertissent.
-- Données INVENTÉES seulement (Fournisseur A, code B1350). Exemples à 100 €.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.voie(p_par_ou text) returns void language plpgsql as $$
begin perform set_config('app.par_ou', coalesce(p_par_ou, ''), false); end $$;
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p75 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p75 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p75 where nom = p $$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- lg(code, désignation, quantité, montant) : une ligne lue.
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', 'sac',
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- fa(nom, numéro, date, lignes) : une facture « à valider » du Fournisseur A, lue par le robot ; HT = la somme des lignes.
create or replace function pg_temp.fa(p_nom text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_m numeric;
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur A', p_nom, p_date, v_m, 0, v_m,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', (select txt from p75 where nom = current_setting('app.espace_id') || '/FO'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  insert into p75 values (current_setting('app.espace_id') || '/' || p_nom, v_f, null);
  return v_f;
end $$;
create or replace function pg_temp.accepter(p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id(current_setting('app.espace_id') || '/AG'),
         chantier_id = pg_temp.id(current_setting('app.espace_id') || '/CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.lig(p_facture uuid, p_position int) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = p_position and l.archive_le is null
$$;
create or replace function pg_temp.art(p_ref text) returns uuid language sql as $$
  select a.id from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id(current_setting('app.espace_id') || '/FOID') and a.reference = p_ref
$$;
-- prix_accepte(code) : deux achats acceptés (90 € puis 100 € l'unité), puis le prix de 100 € accepté comme prix de référence.
create or replace function pg_temp.prix_accepte(p_ref text, p_des text) returns void language plpgsql as $$
declare v_j date := (select j from jour); v_d date; v_p numeric;
begin
  perform pg_temp.accepter(pg_temp.fa('ACH-' || p_ref || '-1', v_j - 200, jsonb_build_array(pg_temp.lg(p_ref, p_des, 10, 900))));
  perform pg_temp.accepter(pg_temp.fa('ACH-' || p_ref || '-2', v_j - 40, jsonb_build_array(pg_temp.lg(p_ref, p_des, 10, 1000))));
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.art(p_ref);
  perform public.decider_hausse(pg_temp.art(p_ref), 'acceptee', v_d, v_p, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.a(p_reponse jsonb, p_code text) returns boolean language sql as $$ select (p_reponse -> 'avertissements') ? p_code $$;
-- des(ligne) : la désignation affichée (vue de détail) ; etat(ligne) : les champs corrigés de la table d'état.
create or replace function pg_temp.des(p_ligne uuid) returns text language sql as $$ select d.designation from public.lignes_facture_detail d where d.id = p_ligne $$;
create or replace function pg_temp.etat(p_ligne uuid) returns text language sql as $$
  select array_to_string(c.champs_corriges, ',') from public.lignes_facture_corrigees c where c.ligne_id = p_ligne
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
select pg_temp.voie('ecran');
-- Deux espaces : A (tous les essais) et B (isolement).
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7500001' else '7500002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    insert into p75 values (e || '/AG', x.agence_id, null), (e || '/FOID', x.entreprise_id, null), (e || '/FO', null, v_s);
    insert into p75 values (e || '/CH', public.creer_chantier('Chantier ' || e, null, 'Client ' || e, 'Adresse', 1000, 'en_cours', null, null,
                                                              current_setting('app.utilisateur')), null);
  end loop;
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ Cas vide, critères 3, 5 et 14
do $$
declare v_j date := (select j from jour); v_f uuid; l1 uuid; l2 uuid; r jsonb; c public.factures_corrections%rowtype; v_n int;
begin
  v_f := pg_temp.fa('F3', v_j - 3, jsonb_build_array(pg_temp.lg('B1350', 'Ciment gris', 10, 1000), pg_temp.lg('B2000', 'Sable fin', 1, 100)));
  l1 := pg_temp.lig(v_f, 1); l2 := pg_temp.lig(v_f, 2);
  -- Cas vide : une facture jamais corrigée.
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees where facture_id = v_f), 0, 'cas vide : aucune ligne d''état');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_detail where facture_id = v_f and (champs_corriges <> '{}' or ajoutee_a_la_main or ligne_vide)), 0,
    'cas vide : aucun champ corrigé, aucune ligne ajoutée, aucune ligne vide');
  perform pg_temp.egal((select count(*)::int from public.v_lignes_corrections_en_vigueur where facture_id = v_f), 0, 'cas vide : aucune correction en vigueur');

  -- 3 : corriger la désignation.
  r := public.corriger_ligne(l1, 'ligne_designation', '  Ciment blanc  ');
  perform pg_temp.egal(r ->> 'ok', 'true', '3 : la correction répond ok');
  perform pg_temp.egal((r ->> 'valeur') || '|' || (r ->> 'valeur_lue') || '|' || (r ->> 'lignes_touchees'), 'Ciment blanc|Ciment gris|1', '3 : la réponse rend la valeur corrigée et la valeur lue');
  perform pg_temp.egal((select designation || '|' || designation_normalisee from public.lignes_facture where id = l1), 'Ciment blanc|ciment blanc',
    '3 : lignes_facture rend la désignation corrigée et sa forme normalisée');
  perform pg_temp.egal((select designation || '|' || designation_normalisee from public.lignes_facture_lues where id = l1), 'Ciment gris|ciment gris',
    '3 : la ligne lue est intacte');
  perform pg_temp.egal((select valeur_lue_designation || '|' || array_to_string(champs_corriges, ',') from public.lignes_facture_detail where id = l1),
    'Ciment gris|ligne_designation', '3 : le détail garde la valeur lue à côté et dit quel champ est corrigé');
  select * into c from public.factures_corrections where id = (r ->> 'correction_id')::uuid;
  perform pg_temp.egal(c.champ || '|' || c.valeur || '|' || c.valeur_lue || '|' || c.genre || '|' || c.par_ou || '|' || c.cree_par || '|' || c.regle_m16 || '|' || c.motif_type || '|' || (c.ligne_id = l1),
    'ligne_designation|Ciment blanc|Ciment gris|correction|ecran|alice@exemple.test|true|erreur_de_lecture|true', '3 : la ligne d''historique dit quoi, lue, corrigée, par où, qui');
  perform pg_temp.egal((select nb_corrections_en_vigueur from public.v_factures_corrections_etat where facture_id = v_f), 1, '3 : la facture compte une correction en vigueur');
  -- L'unité : sa forme normalisée suit.
  perform pg_temp.voie('assistant:claude');
  r := public.corriger_ligne(l1, 'ligne_unite', 'Pièces', false, 'autre');
  perform pg_temp.egal((select unite || '|' || unite_normalisee from public.lignes_facture where id = l1), 'Pièces|' || public.normaliser_unite('Pièces'), '3 : l''unité corrigée et sa forme normalisée (par l''assistant)');
  perform pg_temp.egal((select unite from public.lignes_facture_lues where id = l1), 'sac', '3 : l''unité lue est intacte');
  perform pg_temp.voie('ecran');
  -- La table d'état ne s'écrit que par les fonctions.
  perform pg_temp.doit_echouer(format('update public.lignes_facture_corrigees set designation = %L where ligne_id = %L', 'x', l1), 'correction_hors_porte');
  perform pg_temp.doit_echouer(format('insert into public.lignes_facture_corrigees (ligne_id, facture_id) values (%L, %L)', l2, v_f), 'correction_hors_porte');
  -- Refus.
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l1, 'montant_ht', '1'), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L, false, %L)', l1, 'ligne_designation', 'x', 'parce que'), 'motif_inconnu');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', gen_random_uuid(), 'ligne_designation', 'x'), 'ligne_introuvable');
  perform pg_temp.voie('n8n');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l1, 'ligne_designation', 'x'), 'voie_refusee');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, %L, %L, null)', v_f, l1, 'ligne_designation'), 'voie_refusee');
  perform pg_temp.voie('ecran');

  -- 5 : un champ de ligne corrigé en vide est affiché vide (≠ non corrigé) ; la valeur lue est gardée ; le retour à la valeur lue le ré-affiche.
  r := public.corriger_ligne(l1, 'ligne_reference', '   ');
  perform pg_temp.egal((select reference_fournisseur is null from public.lignes_facture where id = l1), true, '5 : le code corrigé en vide est affiché vide');
  perform pg_temp.egal((select valeur_lue_reference_fournisseur from public.lignes_facture_detail where id = l1), 'B1350', '5 : la valeur lue du code est gardée');
  perform pg_temp.egal(r ->> 'valeur_lue', 'B1350', '5 : la réponse rend la valeur lue');
  perform pg_temp.egal(pg_temp.etat(l1), 'ligne_designation,ligne_reference,ligne_unite', '5 : corrigé en vide = champ corrigé');
  r := public.revenir_valeur_lue(v_f, l1, 'ligne_reference', null);
  perform pg_temp.egal((select reference_fournisseur from public.lignes_facture where id = l1), 'B1350', '5 : le retour à la valeur lue ré-affiche le code lu');
  perform pg_temp.egal(pg_temp.etat(l1), 'ligne_designation,ligne_unite', '5 : le champ remis à la valeur lue sort des champs corrigés');
  perform pg_temp.egal((select string_agg(genre, ',' order by rang) from public.factures_corrections where ligne_id = l1 and champ = 'ligne_reference'), 'correction,retour_lue',
    '5 : l''historique garde les deux écritures');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, %L, %L, null)', v_f, l1, 'ligne_reference'), 'rien_a_annuler');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, %L, %L, null)', v_f, l1, 'couleur'), 'champ_inconnu');

  -- 14 : quantité, prix et montant négatifs acceptés (remises, retours) ; remise et TVA hors 0-100 refusées ; formats et longueurs.
  r := public.corriger_ligne(l2, 'ligne_quantite', '-2');
  r := public.corriger_ligne(l2, 'ligne_prix_unitaire_ht', '-50');
  r := public.corriger_ligne(l2, 'ligne_montant_ht', '-100.5');
  perform pg_temp.egal((select quantite::text || '|' || prix_unitaire_ht::text || '|' || montant_ht::text from public.lignes_facture where id = l2), '-2|-50|-100.5',
    '14 : une quantité, un prix et un montant de ligne négatifs sont acceptés');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_remise_pct', '101'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_taux_tva', '-1'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_quantite', 'deux'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_designation', repeat('a', 301)), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_reference', repeat('a', 121)), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_unite', repeat('a', 21)), 'correction_invalide');
  r := public.corriger_ligne(l2, 'ligne_remise_pct', '100');
  r := public.corriger_ligne(l2, 'ligne_taux_tva', '0');
  perform pg_temp.egal((select remise_pct::text || '|' || taux_tva::text from public.lignes_facture where id = l2), '100|0', '14 : remise et TVA aux bornes acceptées');
  -- 14 : 11 chiffres avant la virgule : refusé (les colonnes des vues déborderaient) ; 10 chiffres : accepté ; la vue factures se lit toujours.
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_montant_ht', '10000000000'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_quantite', '-10000000000'), 'correction_invalide');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l2, 'ligne_prix_unitaire_ht', '12345678901.5'), 'correction_invalide');
  select count(*) into v_n from public.factures_corrections where ligne_id = l2;
  perform pg_temp.egal(v_n, 5, '14 : une valeur refusée n''écrit rien dans l''historique');
  r := public.corriger_ligne(l2, 'ligne_montant_ht', '9999999999.99');
  r := public.corriger_ligne(l1, 'ligne_montant_ht', '9999999999.99');
  perform pg_temp.egal((select lignes_somme_ht is null and lignes_etat is not null from public.factures where id = v_f), true,
    '14 : 11 chiffres refusé, la vue factures se lit toujours (une somme trop grande s''affiche vide)');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = v_f), 2, '14 : lignes_facture se lit toujours');
  r := public.revenir_valeur_lue(v_f, l1, 'ligne_montant_ht', null);
  r := public.corriger_ligne(l2, 'ligne_montant_ht', '-100.5');
  perform pg_temp.egal((select lignes_somme_ht from public.factures where id = v_f), 899.50::numeric(12,2), '14 : la somme revient dès que les montants sont raisonnables');
  select count(*) into v_n from public.factures_corrections where ligne_id = l2;
end $$;

-- ------------------------------------------------------------------ Critères 6, 13 et 19 : ligne vide, ligne sans désignation, somme des lignes
do $$
declare v_j date := (select j from jour); v_f uuid; v_g uuid; v_h uuid; l1 uuid; l2 uuid; r jsonb;
begin
  -- 6 : une ligne « retirée » (désignation « – », montant et prix à 0).
  v_f := pg_temp.fa('F6', v_j - 3, jsonb_build_array(pg_temp.lg('R6-1', 'Article six', 1, 100), pg_temp.lg('R6-2', 'Frais lus en trop', 1, 50)));
  l2 := pg_temp.lig(v_f, 2);
  r := public.corriger_ligne(l2, 'ligne_designation', '–');
  perform pg_temp.egal(pg_temp.a(r, 'ligne_sans_designation'), true, '13 : une ligne sans nom qui porte encore un montant est signalée (avertissement, pas un refus)');
  r := public.corriger_ligne(l2, 'ligne_montant_ht', '0');
  r := public.corriger_ligne(l2, 'ligne_prix_unitaire_ht', '0');
  perform pg_temp.egal(r ->> 'ligne_vide', 'true', '6 : la réponse dit que la ligne est vide');
  perform pg_temp.egal(pg_temp.a(r, 'ligne_sans_designation'), false, '6 : une ligne vide n''est plus signalée « sans désignation »');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture where facture_id = v_f), 1, '6 : la ligne vide est absente de lignes_facture');
  perform pg_temp.egal((select count(*)::int || '|' || count(*) filter (where ligne_vide) from public.lignes_facture_detail where facture_id = v_f), '2|1',
    '6 : la ligne vide reste dans lignes_facture_detail');
  -- 19 (sens inverse) : la somme des lignes suit ; le total HT lu (150) ne correspond plus, c'est un avertissement.
  perform pg_temp.egal((select lignes_etat || '|' || lignes_somme_ht from public.factures where id = v_f), 'somme_ecart|100.00', '19 : lignes_somme_ht ne compte plus la ligne vide');
  perform pg_temp.egal(pg_temp.a(r, 'somme_lignes_ne_fait_pas_ht'), true, '19 : la somme des lignes ≠ HT est un avertissement');
  r := public.corriger_champ(v_f, 'montant_ht', '100');
  perform pg_temp.egal((select lignes_etat from public.factures where id = v_f), 'lues', '19 : le total corrigé, la somme est juste');
  -- 6 : l'acceptation ne crée aucun article « – » et aucune ligne de prix ne sort de la ligne vide.
  perform pg_temp.accepter(v_f);
  perform pg_temp.egal((select count(*)::int from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('espace-a/FOID') and (a.reference = 'R6-2' or btrim(a.designation) in ('–', '-', ''))), 0,
    '6 : l''acceptation ne crée aucun article pour la ligne vide');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles where ligne_id = l2), 0, '6 : la ligne vide n''est reliée à aucun article');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles where ligne_id = pg_temp.lig(v_f, 1) and archive_le is null), 1, '6 : l''autre ligne est reliée à son article');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where ligne_id = l2), 0, '6 : aucune ligne de prix ne sort de la ligne vide');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where facture_id = v_f), 1, '6 : la ligne gardée a sa ligne de prix');

  -- 13 : désignation effacée mais montant non nul : avertissement à la correction, refus clair à l'acceptation (avec le numéro de la ligne).
  v_g := pg_temp.fa('F13', v_j - 3, jsonb_build_array(pg_temp.lg('R13-1', 'Article treize', 1, 100), pg_temp.lg('R13-2', 'Autre article', 1, 100)));
  l2 := pg_temp.lig(v_g, 2);
  r := public.corriger_ligne(l2, 'ligne_designation', '');
  perform pg_temp.egal(pg_temp.a(r, 'ligne_sans_designation'), true, '13 : désignation effacée, montant non nul : avertissement ligne_sans_designation');
  perform pg_temp.egal((select designation is null from public.lignes_facture where id = l2), true, '13 : la ligne reste dans lignes_facture, sans nom');
  perform pg_temp.doit_echouer(format('select pg_temp.accepter(%L)', v_g), 'ligne_sans_designation');
  perform pg_temp.doit_echouer(format('select pg_temp.accepter(%L)', v_g), 'MESSAGE:la ligne 2 n''a pas de désignation');
  perform pg_temp.egal((select statut::text from public.factures where id = v_g), 'a_valider', '13 : la facture n''est pas acceptée');
  -- 36 : corriger le code d'une facture à valider change l'article trouvé à l'acceptation ; renommer la ligne ne renomme pas l'article existant.
  r := public.corriger_ligne(l2, 'ligne_designation', 'Autre article renommé');
  r := public.corriger_ligne(l2, 'ligne_reference', 'R13-1');
  perform pg_temp.accepter(v_g);
  perform pg_temp.egal((select count(distinct a.article_fournisseur_id)::int from public.lignes_facture_articles a
                         where a.archive_le is null and a.ligne_id in (pg_temp.lig(v_g, 1), l2)), 1, '36 : le code corrigé : les deux lignes vont au même article');
  perform pg_temp.egal((select designation from public.articles_fournisseur where id = pg_temp.art('R13-1')), 'Article treize', '36 : renommer une ligne ne renomme pas l''article');
  perform pg_temp.egal(pg_temp.art('R13-2') is null, true, '36 : aucun article créé pour l''ancien code');

  -- 19 : une ligne réparée fait disparaître « somme_ecart ».
  v_h := pg_temp.fa('F19', v_j - 3, jsonb_build_array(pg_temp.lg('R19-1', 'Article dix-neuf', 1, 100), pg_temp.lg('R19-2', 'Montant mal lu', 1, 10)));
  r := public.corriger_champ(v_h, 'montant_ht', '200');
  perform pg_temp.egal((select lignes_etat from public.factures where id = v_h), 'somme_ecart', '19 : avant : la somme des lignes (110) ne fait pas le HT (200)');
  r := public.corriger_ligne(pg_temp.lig(v_h, 2), 'ligne_montant_ht', '100');
  perform pg_temp.egal((select lignes_etat || '|' || lignes_somme_ht from public.factures where id = v_h), 'lues|200.00', '19 : la ligne réparée, « somme_ecart » disparaît');
  perform pg_temp.egal(pg_temp.a(r, 'somme_lignes_ne_fait_pas_ht'), false, '19 : plus d''avertissement de somme');
end $$;

-- ------------------------------------------------------------------ Critères 8 et 9 : appliquer aux autres lignes du même code, lots
do $$
declare v_j date := (select j from jour); v_f uuid; v_o uuid; l1 uuid; l2 uuid; l3 uuid; l4 uuid; l5 uuid; l6 uuid; r jsonb; s jsonb; v_lot uuid; v_lot2 uuid;
begin
  v_f := pg_temp.fa('F8', v_j - 3, jsonb_build_array(
    pg_temp.lg('B1350', 'Ciment', 1, 100), pg_temp.lg('b-1350', 'Ciment en sac', 1, 100), pg_temp.lg('B9999', 'Autre article', 1, 100),
    pg_temp.lg(null, 'Sable fin', 1, 100), pg_temp.lg(null, 'SABLE   fin', 1, 100), pg_temp.lg(null, 'Gravier', 1, 100)));
  v_o := pg_temp.fa('F8-AUTRE', v_j - 3, jsonb_build_array(pg_temp.lg('B1350', 'Ciment', 1, 100)));
  l1 := pg_temp.lig(v_f, 1); l2 := pg_temp.lig(v_f, 2); l3 := pg_temp.lig(v_f, 3); l4 := pg_temp.lig(v_f, 4); l5 := pg_temp.lig(v_f, 5); l6 := pg_temp.lig(v_f, 6);
  -- 9 : lignes_semblables annonce ce que corriger_ligne touchera.
  s := public.lignes_semblables(l1);
  perform pg_temp.egal(s::text, '{"cle": "B1350", "nombre": 1, "critere": "code"}', '9 : même code normalisé, une autre ligne (jamais celle d''une autre facture)');
  perform pg_temp.doit_echouer(format('select public.lignes_semblables(%L)', gen_random_uuid()), 'ligne_introuvable');
  -- 8 : la case n'est permise que pour la désignation.
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L, true)', l1, 'ligne_prix_unitaire_ht', '90'), 'correction_invalide');
  r := public.corriger_ligne(l1, 'ligne_designation', 'Ciment CEM II', true);
  v_lot := (r ->> 'lot_id')::uuid;
  perform pg_temp.egal((r ->> 'autres_lignes_touchees')::int, (s ->> 'nombre')::int, '9 : corriger_ligne touche le nombre annoncé par lignes_semblables');
  perform pg_temp.egal((r ->> 'lignes_touchees') || '|' || (r ->> 'lignes_ignorees'), '2|0', '8 : deux lignes touchées, aucune sautée');
  perform pg_temp.egal(pg_temp.des(l1) || '|' || pg_temp.des(l2) || '|' || pg_temp.des(l3), 'Ciment CEM II|Ciment CEM II|Autre article', '8 : seules les lignes du même code normalisé');
  perform pg_temp.egal(pg_temp.des(pg_temp.lig(v_o, 1)), 'Ciment', '8 : la ligne d''une AUTRE facture n''est jamais touchée');
  perform pg_temp.egal((select count(*)::int || '|' || count(distinct ligne_id) from public.factures_corrections where lot_id = v_lot and facture_id = v_f), '2|2', '8 : un lot commun, une ligne d''historique par ligne');
  perform pg_temp.egal(v_lot is not null and not exists (select 1 from public.factures_corrections where lot_id = v_lot and facture_id <> v_f), true, '8 : le lot ne sort pas de la facture');
  -- 8 : une ligne sans code : même désignation LUE (minuscules, espaces compactés), parmi les lignes sans code.
  s := public.lignes_semblables(l4);
  perform pg_temp.egal(s::text, '{"cle": "sable fin", "nombre": 1, "critere": "designation_lue"}', '8 : ligne sans code : critère « même désignation lue »');
  r := public.corriger_ligne(l4, 'ligne_designation', 'Sable 0/4', true);
  v_lot2 := (r ->> 'lot_id')::uuid;
  perform pg_temp.egal(pg_temp.des(l4) || '|' || pg_temp.des(l5) || '|' || pg_temp.des(l6), 'Sable 0/4|Sable 0/4|Gravier', '8 : les lignes de même désignation lue');
  perform pg_temp.egal((r ->> 'autres_lignes_touchees')::int, (s ->> 'nombre')::int, '9 : même nombre pour le critère « désignation lue »');
  -- La désignation corrigée ne change pas le critère : il reste la désignation LUE.
  perform pg_temp.egal(public.lignes_semblables(l4) ->> 'nombre', '1', '9 : après la correction, le critère (désignation lue) n''a pas bougé');
  -- 8 (C9) : annuler un lot ne touche que les lignes dont la correction en vigueur est encore celle du lot.
  r := public.corriger_ligne(l2, 'ligne_designation', 'Ciment à part');
  perform pg_temp.egal(r ->> 'lot_id' is null, true, '8 : sans la case, pas de lot');
  r := public.revenir_valeur_lue(v_f, null, null, v_lot);
  perform pg_temp.egal(r ->> 'lignes_touchees', '1', '8 : annulation du lot : une seule ligne touchée');
  perform pg_temp.egal(pg_temp.des(l1) || '|' || pg_temp.des(l2), 'Ciment|Ciment à part', '8 : la ligne recorrigée depuis garde sa correction');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, null, %L)', v_f, v_lot), 'rien_a_annuler');
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, null, null, %L)', v_o, v_lot2), 'rien_a_annuler');
  r := public.revenir_valeur_lue(v_f, null, null, v_lot2);
  perform pg_temp.egal((r ->> 'lignes_touchees') || '|' || pg_temp.des(l4) || '|' || pg_temp.des(l5), '2|Sable fin|SABLE   fin', '8 : annulation d''un lot entier : les valeurs lues reviennent');
  -- Sans autre ligne semblable : pas de lot.
  r := public.corriger_ligne(l3, 'ligne_designation', 'Autre article corrigé', true);
  perform pg_temp.egal((r ->> 'lignes_touchees') || '|' || coalesce(r ->> 'lot_id', 'sans lot'), '1|sans lot', '8 : la case cochée sans ligne semblable : une ligne, pas de lot');
end $$;

-- ------------------------------------------------------------------ Critères 10, 11 et 20 : facture décidée, ligne verrouillée par son état, hausses
do $$
declare v_j date := (select j from jour); v_acc uuid; v_ref uuid; v_arch uuid; v_n1 uuid; v_n2 uuid; v_c uuid; l uuid; lb uuid; r jsonb; v_p numeric; v_d uuid; v_avant jsonb; v_ch text; v_n int;
begin
  perform pg_temp.prix_accepte('REF-NEG', 'Article à négocier');
  perform pg_temp.prix_accepte('REF-ACP', 'Article au prix accepté');
  perform pg_temp.prix_accepte('REF-CON', 'Article contesté');
  perform pg_temp.prix_accepte('REF-H', 'Article des hausses');

  -- 10 : ligne d'une facture ACCEPTÉE : prix, quantité, texte corrigeables avec l'avertissement ; code et unité : rouvrir d'abord.
  v_acc := pg_temp.id('espace-a/ACH-REF-H-2'); l := pg_temp.lig(v_acc, 1);
  perform pg_temp.egal((select prix_dernier from public.v_hausses_etat where article_fournisseur_id = pg_temp.art('REF-H')), 100::numeric, '20 : avant, le dernier prix de l''article est 100 €');
  select to_jsonb(x) into v_avant from public.v_td_prix_lignes x where x.ligne_id = l;
  v_d := (select d.id from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.art('REF-H') and d.archive_le is null);
  r := public.corriger_ligne(l, 'ligne_montant_ht', '950');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : ligne d''une facture acceptée : corrigée, avec l''avertissement');
  r := public.corriger_ligne(l, 'ligne_prix_unitaire_ht', '95');
  r := public.corriger_ligne(l, 'ligne_designation', 'Article des hausses (corrigé)');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : le texte aussi, avec l''avertissement');
  -- Depuis 144 (corriger sans rouvrir) : le code et l'unité se corrigent aussi sur une facture acceptée (la ligne suit l'article : test 144) ; chacun est corrigé puis remis
  -- à la valeur lue (le reste du test garde la ligne sur son article). Sans 144 (base d'avant ou retour arrière) : refusés comme avant.
  if to_regprocedure('public.corriger_ligne_sans_rouvrir()') is null then
    perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE'), 'facture_decidee_rouvrir');
    perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg'), 'facture_decidee_rouvrir');
  else
    r := public.corriger_ligne(l, 'ligne_reference', 'AUTRE');
    perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 (144) : acceptée : code corrigé, avec l''avertissement des hausses');
    r := public.revenir_valeur_lue(v_acc, l, 'ligne_reference', null);
    r := public.corriger_ligne(l, 'ligne_unite', 'kg');
    perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 (144) : acceptée : unité corrigée, avec l''avertissement des hausses');
    r := public.revenir_valeur_lue(v_acc, l, 'ligne_unite', null);
    perform pg_temp.egal((select article_fournisseur_id from public.lignes_facture where id = l), pg_temp.art('REF-H'), '10 (144) : remis à la valeur lue, la ligne est de nouveau sur son article');
  end if;
  -- 20 : le prix corrigé change ce que calculent les vues de prix.
  perform pg_temp.egal((select prix_dernier from public.v_hausses_etat where article_fournisseur_id = pg_temp.art('REF-H')), 95::numeric, '20 : après, le dernier prix de l''article est 95 €');
  perform pg_temp.egal((select to_jsonb(x) from public.v_td_prix_lignes x where x.ligne_id = l) is distinct from v_avant, true, '20 : la ligne de v_td_prix_lignes a changé');
  -- 20 (C12) : la hausse DÉJÀ décidée n'est pas recalculée.
  perform pg_temp.egal((select d.prix_decision::numeric(12,2) || '|' || (d.archive_le is null) from public.decisions_hausses d where d.id = v_d), '100.00|true',
    '20 : la décision déjà prise (100 €) reste inchangée après la correction de la ligne');

  -- 10 : refusée : mêmes verrous, autre avertissement ; archivée : tout est refusé.
  v_ref := pg_temp.fa('F10-REF', v_j - 3, jsonb_build_array(pg_temp.lg('R10', 'Article dix', 1, 100)));
  perform public.decider_facture(v_ref, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  r := public.corriger_ligne(pg_temp.lig(v_ref, 1), 'ligne_quantite', '2');
  perform pg_temp.egal(pg_temp.a(r, 'facture_refusee_corrigee') and not pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, '10 : facture refusée : avertissement sans parler de hausses');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lig(v_ref, 1), 'ligne_reference', 'X'), 'facture_decidee_rouvrir');
  v_arch := pg_temp.fa('F10-ARCH', v_j - 3, jsonb_build_array(pg_temp.lg('R10', 'Article dix', 1, 100)));
  perform public.decider_facture(v_arch, 'refuser', null, null, 'Pas pour nous', null, 'alice@exemple.test');
  -- 117 : plus de facture archivée (le cas « archivée : tout est refusé » n'existe plus).

  -- 11 : ligne « à négocier » : code, unité, quantité, prix, remise et montant refusés ; désignation et TVA permises.
  v_n1 := pg_temp.fa('F11-NEG', v_j - 2, jsonb_build_array(pg_temp.lg('REF-NEG', 'Article à négocier', 10, 1050), pg_temp.lg('REF-NEG', 'Article à négocier bis', 1, 100)));
  l := pg_temp.lig(v_n1, 1); lb := pg_temp.lig(v_n1, 2);
  select x.prix_facture into v_p from public.v_lignes_prix_reference x where x.ligne_id = l;
  perform pg_temp.egal(v_p is not null, true, '20 : une ligne à 105 € pour un prix de référence de 100 € est dans les lignes au-dessus du prix');
  perform public.mettre_a_negocier_ligne(l, v_p, 'alice@exemple.test');
  select count(*) into v_n from public.factures_corrections where ligne_id = l;
  foreach v_ch in array array['ligne_reference', 'ligne_unite', 'ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht'] loop
    perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, v_ch, '1'), 'ligne_verrouillee_etat');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.factures_corrections where ligne_id = l), v_n, '11 : une correction refusée n''écrit rien');
  r := public.corriger_ligne(l, 'ligne_designation', 'Article à négocier (nom corrigé)');
  r := public.corriger_ligne(l, 'ligne_taux_tva', '10');
  perform pg_temp.egal(pg_temp.des(l) || '|' || (select taux_tva::text from public.lignes_facture where id = l), 'Article à négocier (nom corrigé)|10',
    '11 : ligne à négocier : la désignation et le taux de TVA restent corrigeables');
  -- 11 : le retour à la valeur lue d'un champ verrouillé est refusé de la même façon (aucun n'a pu être corrigé : le refus vient du verrou).
  perform pg_temp.doit_echouer(format('select public.revenir_valeur_lue(%L, %L, %L, null)', v_n1, l, 'ligne_montant_ht'), 'ligne_verrouillee_etat');
  -- 8 : « appliquer aux autres lignes » saute la ligne verrouillée et la compte.
  perform pg_temp.egal(public.lignes_semblables(lb) ->> 'nombre', '1', '8 : la ligne bis a une ligne semblable (même code)');
  r := public.corriger_ligne(lb, 'ligne_designation', 'Nom appliqué au même code', true);
  perform pg_temp.egal((r ->> 'lignes_touchees') || '|' || (r ->> 'lignes_ignorees') || '|' || pg_temp.des(l), '1|1|Article à négocier (nom corrigé)',
    '8 : la ligne verrouillée par son état est sautée et comptée');

  -- 11 : ligne au prix ACCEPTÉ (« Accepter le nouveau prix » depuis la facture) : PAS de verrou (décision de Jérôme).
  v_n2 := pg_temp.fa('F11-ACP', v_j - 2, jsonb_build_array(pg_temp.lg('REF-ACP', 'Article au prix accepté', 10, 1050)));
  l := pg_temp.lig(v_n2, 1);
  select x.prix_facture into v_p from public.v_lignes_prix_reference x where x.ligne_id = l;
  perform public.accepter_prix_ligne(l, v_p, 'alice@exemple.test');
  foreach v_ch in array array['ligne_reference', 'ligne_unite', 'ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht'] loop
    r := public.corriger_ligne(l, v_ch, '1');
    perform pg_temp.egal(r ->> 'ok', 'true', '11 : ligne au prix accepté : ' || v_ch || ' se corrige');
    r := public.revenir_valeur_lue(v_n2, l, v_ch, null);
    perform pg_temp.egal(r ->> 'ok', 'true', '11 : ligne au prix accepté : ' || v_ch || ' revient à la valeur lue');
  end loop;

  -- 11 : ligne CONTESTÉE (prix négocié à 95 €, facture à 100 €).
  select d.id into v_d from public.decisions_hausses d where d.article_fournisseur_id = pg_temp.art('REF-CON') and d.archive_le is null;
  v_d := public.decider_hausse(pg_temp.art('REF-CON'), 'a_negocier', (select e.date_dernier from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.art('REF-CON')),
                               (select e.prix_dernier from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.art('REF-CON')), 'alice@exemple.test');
  perform public.noter_resultat_decision(v_d, 'obtenu', 95, null, 'Remise obtenue', 'alice@exemple.test');
  v_c := pg_temp.fa('F11-CON', v_j, jsonb_build_array(pg_temp.lg('REF-CON', 'Article contesté', 10, 1000)));
  l := pg_temp.lig(v_c, 1);
  select x.prix_facture into v_p from public.v_lignes_prix_reference x where x.ligne_id = l;
  perform pg_temp.egal(v_p is not null, true, '11 : la ligne à 100 € dépasse le prix négocié de 95 €');
  perform public.contester_prix_ligne(l, v_p, 'alice@exemple.test');
  foreach v_ch in array array['ligne_reference', 'ligne_unite', 'ligne_quantite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht'] loop
    perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, v_ch, '1'), 'ligne_verrouillee_etat');
  end loop;
  r := public.corriger_ligne(l, 'ligne_designation', 'Article contesté (nom corrigé)');
  r := public.corriger_ligne(l, 'ligne_taux_tva', '20');
  perform pg_temp.egal(pg_temp.etat(l), 'ligne_designation,ligne_taux_tva', '11 : ligne contestée : désignation et TVA permises');

  -- 20 : un prix de ligne corrigé fait sortir la ligne des lignes au-dessus du prix de référence (facture à valider).
  v_c := pg_temp.fa('F20', v_j - 1, jsonb_build_array(pg_temp.lg('REF-H', 'Article des hausses', 10, 1200)));
  l := pg_temp.lig(v_c, 1);
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference x where x.ligne_id = l), 1, '20 : avant : la ligne à 120 € est au-dessus du prix de référence');
  r := public.corriger_ligne(l, 'ligne_montant_ht', '1000');
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference x where x.ligne_id = l), 0, '20 : après la correction (100 €) : elle n''y est plus');
  r := public.revenir_valeur_lue(v_c, l, 'ligne_montant_ht', null);
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference x where x.ligne_id = l), 1, '20 : la valeur lue remise : elle y revient');

  -- 11 (ligne « sœur ») : la 2e ligne du même code, pas encore reliée à l'article, est verrouillée comme la ligne d'origine de la négociation en cours.
  l := pg_temp.lig(v_n1, 1); lb := pg_temp.lig(v_n1, 2);
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a where a.ligne_id = lb), 0, '11 : la ligne sœur n''est pas encore reliée à un article');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', lb, 'ligne_quantite', '3'), 'ligne_verrouillee_etat');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', lb, 'ligne_reference', 'AUTRE'), 'ligne_verrouillee_etat');
  -- 11 (décision de Jérôme) : le verrou ne tient que tant que c'est EN COURS. La négociation close (résultat noté), la ligne se corrige, avec un avertissement.
  select d.id into v_d from public.decisions_hausses d where d.ligne_origine_id = l and d.archive_le is null;
  perform public.noter_resultat_decision(v_d, 'refuse', null, null, 'Pas de remise', 'alice@exemple.test');
  r := public.corriger_ligne(l, 'ligne_quantite', '10');
  perform pg_temp.egal(pg_temp.a(r, 'hausses_et_suivi_recalcules'), true, '11 : négociation close : la ligne se corrige, avec l''avertissement « hausses et suivi recalculés »');
  r := public.corriger_ligne(lb, 'ligne_quantite', '1');
  perform pg_temp.egal(pg_temp.a(r, 'hausses_et_suivi_recalcules'), true, '11 : la ligne sœur aussi');
  r := public.revenir_valeur_lue(v_n1, l, 'ligne_quantite', null);
  perform pg_temp.egal(pg_temp.a(r, 'hausses_et_suivi_recalcules'), true, '11 : le retour à la valeur lue aussi');
  -- Une ligne jamais contestée ni négociée : pas cet avertissement.
  r := public.corriger_ligne(pg_temp.lig(v_ref, 1), 'ligne_quantite', '3');
  perform pg_temp.egal(pg_temp.a(r, 'hausses_et_suivi_recalcules'), false, '11 : une ligne sans suivi n''a pas cet avertissement');
  -- La contestation close (résultat noté) : la ligne contestée se corrige de nouveau.
  l := pg_temp.lig(pg_temp.id('espace-a/F11-CON'), 1);
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_quantite', '9'), 'ligne_verrouillee_etat');
  perform public.noter_resultat_contestation((select c.id from public.contestations c where c.ligne_id = l), 'refuse', null, 'Refusé par le fournisseur', 'alice@exemple.test');
  r := public.corriger_ligne(l, 'ligne_quantite', '9');
  perform pg_temp.egal(pg_temp.a(r, 'hausses_et_suivi_recalcules'), true, '11 : contestation close : la ligne se corrige, avec l''avertissement');
  -- Le prix accepté depuis la facture : la décision est toujours en vigueur, la ligne se corrige quand même.
  r := public.corriger_ligne(pg_temp.lig(v_n2, 1), 'ligne_quantite', '9');
  perform pg_temp.egal(r ->> 'ok', 'true', '11 : le prix accepté ne verrouille pas la ligne');
end $$;

-- 11 : une ligne verrouillée SANS code et sans lien vers un article : sa désignation ne se corrige pas non plus (elle seule la rattache à son article).
do $$
declare v_j date := (select j from jour); v_f uuid; l uuid; v_art uuid; v_p numeric; r jsonb; v_x record;
begin
  perform pg_temp.accepter(pg_temp.fa('SC-1', v_j - 200, jsonb_build_array(pg_temp.lg(null, 'Article sans code', 10, 900))));
  perform pg_temp.accepter(pg_temp.fa('SC-2', v_j - 40, jsonb_build_array(pg_temp.lg(null, 'Article sans code', 10, 1000))));
  select a.article_fournisseur_id into v_art from public.lignes_facture_articles a where a.ligne_id = pg_temp.lig(pg_temp.id('espace-a/SC-2'), 1) and a.archive_le is null;
  select e.date_dernier, e.prix_dernier into v_x from public.v_hausses_etat e where e.article_fournisseur_id = v_art;
  perform public.decider_hausse(v_art, 'acceptee', v_x.date_dernier, v_x.prix_dernier, 'alice@exemple.test');
  v_f := pg_temp.fa('SC-3', v_j - 2, jsonb_build_array(pg_temp.lg(null, 'Article sans code', 10, 1050), pg_temp.lg(null, 'Article sans code', 1, 100)));
  l := pg_temp.lig(v_f, 1);
  select x.prix_facture into v_p from public.v_lignes_prix_reference x where x.ligne_id = l;
  perform pg_temp.egal(v_p is not null, true, '11 : la ligne sans code est au-dessus du prix de référence');
  perform public.mettre_a_negocier_ligne(l, v_p, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a where a.ligne_id = l and a.archive_le is null), 0, '11 : la ligne sans code n''est pas reliée');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_designation', 'Autre nom'), 'ligne_verrouillee_etat');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_montant_ht', '1000'), 'ligne_verrouillee_etat');
  r := public.corriger_ligne(l, 'ligne_taux_tva', '10');
  perform pg_temp.egal(r ->> 'ok', 'true', '11 : sur cette ligne, seul le taux de TVA se corrige');
  -- La ligne sœur sans code (même désignation et même unité normalisées) : verrouillée de la même façon.
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lig(v_f, 2), 'ligne_designation', 'Autre nom'), 'ligne_verrouillee_etat');
  perform pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lig(v_f, 2), 'ligne_quantite', '2'), 'ligne_verrouillee_etat');
end $$;

-- ------------------------------------------------------------------ Critère 15 : une ligne corrigée ne se remplace plus
do $$
declare v_j date := (select j from jour); v_f uuid; l uuid; r jsonb; v_lignes text := '[{"designation":"Ciment relu","quantite":1,"unite":"sac","prix_unitaire_ht":100,"montant_ht":100}]';
begin
  v_f := pg_temp.fa('F15', v_j - 3, jsonb_build_array(pg_temp.lg('R15', 'Ciment', 1, 100)));
  l := pg_temp.lig(v_f, 1);
  r := public.corriger_ligne(l, 'ligne_designation', 'Ciment corrigé');
  insert into p75 values ('f15', v_f, v_lignes), ('l15', l, null);
  perform pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, %L, %L)', v_f, v_lignes, 'alice@exemple.test'), 'lignes_corrigees_a_la_main');
end $$;
select pg_temp.voie('');
select pg_temp.robot('n8n');
select pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, %L, %L)', pg_temp.id('f15'), (select txt from p75 where nom = 'f15'), 'n8n'), 'lignes_corrigees_a_la_main');
select pg_temp.doit_echouer(format('update public.lignes_facture_lues set archive_le = now() where id = %L', pg_temp.id('l15')), 'lignes_corrigees_a_la_main');
set role robot_lecture;
select pg_temp.doit_echouer(format('select public.remplacer_lignes_facture(%L, %L, %L)', pg_temp.id('f15'), (select txt from p75 where nom = 'f15'), 'n8n'), 'lignes_corrigees_a_la_main');
select pg_temp.doit_echouer(format('update public.lignes_facture_lues set archive_le = now() where id = %L', pg_temp.id('l15')), 'lignes_corrigees_a_la_main');
-- Par la relecture (074) : le cadenas « corrigée » de la relecture refuse avant même le remplacement.
select pg_temp.doit_echouer(format('select public.relecture_remplacer_lignes(%L, %L, %L)', pg_temp.id('f15'), (select txt from p75 where nom = 'f15'), 'n8n'), 'relecture_refusee');
select pg_temp.redevenir('porte', 'alice@exemple.test');
select pg_temp.voie('ecran');
select pg_temp.egal((select designation from public.lignes_facture where id = pg_temp.id('l15')), 'Ciment corrigé', '15 : après trois refus, la ligne corrigée est toujours là');
-- La correction annulée : les lignes se remplacent de nouveau (les tests existants de remplacer_lignes_facture restent verts).
select public.revenir_valeur_lue(pg_temp.id('f15'), pg_temp.id('l15'), 'ligne_designation', null) ->> 'ok';
select pg_temp.voie('');
select pg_temp.robot('n8n');
select pg_temp.egal(public.remplacer_lignes_facture(pg_temp.id('f15'), (select txt from p75 where nom = 'f15')::jsonb, 'n8n'), 1, '15 : sans correction en vigueur, les lignes se remplacent');
select pg_temp.redevenir('porte', 'alice@exemple.test');
select pg_temp.voie('ecran');
select pg_temp.egal((select designation from public.lignes_facture where facture_id = pg_temp.id('f15')), 'Ciment relu', '15 : les nouvelles lignes sont là');
select pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.id('l15'), 'ligne_designation', 'x'), 'ligne_introuvable');

-- ------------------------------------------------------------------ Critère 21 : rejouer l'historique reconstruit la table d'état à l'identique
do $$
declare v_n int; v_e int;
begin
  -- L'état, déplié : une ligne par (ligne, champ corrigé), avec sa valeur en texte.
  create temp table etat_deplie on commit drop as
  select c.ligne_id, ch as champ,
         case ch when 'ligne_reference' then c.reference_fournisseur when 'ligne_designation' then c.designation when 'ligne_quantite' then c.quantite::text
                 when 'ligne_unite' then c.unite when 'ligne_prix_unitaire_ht' then c.prix_unitaire_ht::text when 'ligne_remise_pct' then c.remise_pct::text
                 when 'ligne_montant_ht' then c.montant_ht::text when 'ligne_taux_tva' then c.taux_tva::text end as valeur
    from public.lignes_facture_corrigees c cross join lateral unnest(c.champs_corriges) ch;
  select count(*) into v_e from etat_deplie;
  select count(*) into v_n from public.v_lignes_corrections_en_vigueur;
  perform pg_temp.egal(v_e > 10, true, '21 : l''essai porte sur un vrai jeu de corrections');
  perform pg_temp.egal(v_e, v_n, '21 : autant de champs corrigés dans la table d''état que dans l''historique rejoué');
  perform pg_temp.egal((select count(*)::int from etat_deplie e join public.v_lignes_corrections_en_vigueur h
                          on h.ligne_id = e.ligne_id and h.champ = e.champ and h.valeur is not distinct from e.valeur), v_n,
    '21 : chaque champ corrigé a la même valeur dans la table d''état et dans l''historique rejoué');
  -- Les colonnes des champs non corrigés sont vides (la valeur lue fait foi).
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees c
                         where (c.designation is not null and not 'ligne_designation' = any (c.champs_corriges))
                            or (c.montant_ht is not null and not 'ligne_montant_ht' = any (c.champs_corriges))
                            or (c.reference_fournisseur is not null and not 'ligne_reference' = any (c.champs_corriges))), 0, '21 : un champ remis à la valeur lue ne garde rien dans la table d''état');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees where ajoutee_a_la_main), 0, '21 : aucune ligne ajoutée à la main (migration suivante)');
end $$;

-- 19 : la somme des lignes de la vue factures dit la même chose que la vue lignes_facture, pour toutes les factures de l'essai.
select pg_temp.egal((select count(*)::int from public.factures f
                      left join lateral (select count(*)::int as n, sum(l.montant_ht) as s from public.lignes_facture l where l.facture_id = f.id) x on true
                     where f.lignes_somme_ht is distinct from x.s or (f.lignes_etat is null) <> (x.n = 0)), 0,
  '19 : lignes_somme_ht et lignes_etat de la vue factures suivent exactement lignes_facture');
-- ------------------------------------------------------------------ Critère 23 : rôles, registre, mode d'emploi, espaces
reset role;
do $$
declare f text; v_role text;
begin
  foreach f in array array['corriger_ligne(uuid, text, text, boolean, text, text, uuid)', 'revenir_valeur_lue(uuid, uuid, text, uuid, text, uuid)',
                           'lignes_corrigees_ecrire(uuid, uuid, text, text, boolean)', 'lignes_semblables(uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), true, '23 : porte exécute ' || f);
    foreach v_role in array array['indicateurs', 'robot_reflets', 'robot_courrier', 'robot_lecture', 'public'] loop
      perform pg_temp.egal(has_function_privilege(v_role, 'public.' || f, 'execute'), false, '23 : ' || v_role || ' n''exécute pas ' || f);
    end loop;
  end loop;
  foreach v_role in array array['porte', 'robot_reflets', 'indicateurs', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.lignes_facture_corrigees', 'select') and has_table_privilege(v_role, 'public.lignes_facture_detail', 'select'), true,
      '23 : ' || v_role || ' lit lignes_facture_corrigees et lignes_facture_detail');
  end loop;
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.lignes_facture_corrigees', 'insert') or has_table_privilege(v_role, 'public.lignes_facture_corrigees', 'update')
                         or has_table_privilege(v_role, 'public.lignes_facture_corrigees', 'delete'), false, '23 : ' || v_role || ' n''écrit pas lignes_facture_corrigees');
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.lignes_facture_corrigees', 'delete'), false, '23 : personne ne supprime');
  -- Les colonnes des vues refaites n'ont pas bougé (un rejeu de 004 reste possible).
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.lignes_facture'::regclass and a.attnum > 0),
    'id,facture_id,position,reference_fournisseur,designation,designation_normalisee,quantite,unite,unite_normalisee,prix_unitaire_ht,remise_pct,montant_ht,taux_tva,article_fournisseur_id,created_at',
    '23 : lignes_facture garde exactement ses 15 colonnes');
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.factures'::regclass and a.attnum > 0), 33, '23 : la vue factures garde ses 33 colonnes');
end $$;
-- Les lectures passent pour chaque rôle (les vues traversent la table d'état).
select set_config('app.espace_id', 'espace-a', false);
set role indicateurs;
select pg_temp.egal((select count(*) > 0 from public.lignes_facture) and (select count(*) > 0 from public.factures where lignes_etat is not null), true, '23 : indicateurs lit lignes_facture et factures');
set role robot_lecture;
select pg_temp.egal((select count(*) > 0 from public.lignes_facture), true, '23 : le rôle de lecture lit lignes_facture');
reset role;
-- Le registre et le mode d'emploi de l'espace sont sa copie de l'espace modèle (050).
select public.preparer_espace('espace-a');
select pg_temp.redevenir('porte', 'alice@exemple.test');
select pg_temp.voie('ecran');
select pg_temp.egal((select nature from public.registre_tables where nom_table = 'lignes_facture_corrigees'), 'source', '23 : la table est au registre (source)');
select pg_temp.egal((select creer from public.mode_emploi_objets where objet = 'lignes_facture_corrigees'), false, '23 : mode d''emploi : pas de « + »');
select pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'lignes_facture_corrigees' and champ = 'designation' and modifiable = 'non' and phrase_cadenas is not null), 1,
  '23 : mode d''emploi : la désignation porte son cadenas et sa phrase');
-- Deux espaces ne voient pas les corrections l'un de l'autre.
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees) + (select count(*)::int from public.lignes_facture_detail)
                    + (select count(*)::int from public.v_lignes_corrections_en_vigueur), 0, '23 : l''espace B ne voit rien de l''espace A');
select pg_temp.doit_echouer(format('select public.corriger_ligne(%L, %L, %L)', pg_temp.lig(pg_temp.id('espace-a/F3'), 1), 'ligne_designation', 'x'), 'ligne_introuvable');
select pg_temp.doit_echouer(format('select public.lignes_semblables(%L)', (select id from p75 where nom = 'l15')), 'ligne_introuvable');
do $$
declare v_f uuid; r jsonb;
begin
  v_f := pg_temp.fa('FB', (select j from jour) - 3, jsonb_build_array(pg_temp.lg('B1350', 'Ciment', 1, 100)));
  r := public.corriger_ligne(pg_temp.lig(v_f, 1), 'ligne_designation', 'Ciment de B');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees), 1, '23 : l''espace B voit sa correction, et elle seule');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.lignes_facture_corrigees c where c.designation = 'Ciment de B'), 0, '23 : l''espace A ne voit pas la correction de B');
-- Un robot n'écrit pas la table d'état, même en posant la marque lui-même : il n'en a pas le droit (et le cadenas le refuserait ensuite).
select pg_temp.voie('');
select pg_temp.robot('n8n');
select set_config('app.m16_porte', '1', false);
select pg_temp.doit_echouer(format('insert into public.lignes_facture_corrigees (ligne_id, facture_id) values (%L, %L)', pg_temp.lig(pg_temp.id('espace-a/F3'), 2), pg_temp.id('espace-a/F3')), 'MESSAGE:permission denied for table lignes_facture_corrigees');
select set_config('app.m16_porte', '', false);
reset role;
