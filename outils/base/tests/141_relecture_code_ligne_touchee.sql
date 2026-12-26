-- 141 : RELIRE PAR LE CODE, LE CHOIX B (brief B6c) : une ligne touchée par une personne est gardée, les autres sont remplacées. Données INVENTÉES seulement (espace-a,
-- personne1@exemple.fr, « Fournisseur Mêlé », lignes « L1 » à 100 €, total 300 €). Ces tests portent sur la MÉCANIQUE (ce qui est gardé, remplacé ou refusé, droits, journal) :
-- ils ne disent RIEN de la qualité d'une lecture. Chaque message d'erreur commence par le numéro du critère du brief (C1 à C9), plus « CK » (le croisement avec les carnets des
-- hausses de 137, sur le modèle du test C de 140).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur), y compris après 140 (règle de rejeu de l'en-tête). 100 n'est pas rejouée ici : son rejeu demande d'aller jusqu'à 108
-- (droits du rôle de lecture sur la répartition rangée), ce que le lanceur fait déjà deux fois avant ce fichier.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, 'personne1@exemple.fr'));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p141 (nom text primary key, id uuid);
grant select, insert, update on p141 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p141 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p141 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 10..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- Une ligne anonyme : référence (ou vide), quantité, prix ; la désignation suit la référence, sauf si elle est donnée ; le montant aussi.
create or replace function pg_temp.lg(p_ref text, p_q numeric default 1, p_prix numeric default 100, p_des text default null, p_montant numeric default null, p_sans_montant boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', coalesce(p_des, 'L1 ' || coalesce(p_ref, '')), 'quantite', p_q, 'unite', 'u', 'prix_unitaire_ht', p_prix,
                            'montant_ht', case when p_sans_montant then null else coalesce(p_montant, p_q * p_prix) end, 'taux_tva', 20)
$$;
-- Les trois lignes de base : R1, R2, R3 à 100 €.
create or replace function pg_temp.trois() returns jsonb language sql as $$ select jsonb_build_array(pg_temp.lg('R1'), pg_temp.lg('R2'), pg_temp.lg('R3')) $$;
-- La relecture du jour, cas courant : la ligne 2 relue pareil, les lignes 1 et 3 relues « 2 à 50 € » (même montant, 100 €).
create or replace function pg_temp.relues() returns jsonb language sql as $$ select jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R2'), pg_temp.lg('R3', 2, 50)) $$;
-- fa(nom, lignes, clés d'analyse en plus) : une facture « à traiter » de 300 € HT lue par le robot de n8n.
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb default null, p_plus jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Mêlé', p_nom, current_date - 3, 300, 60, 360, 'factures/' || p_nom || '.pdf',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7141001'))) || p_plus)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, coalesce(p_lignes, pg_temp.trois()), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
end $$;
-- ligne(facture, position) : l'identifiant de la ligne EN COURS à cette position.
create or replace function pg_temp.ligne(p_f uuid, p_pos integer) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is null and l."position" = p_pos $$;
-- Les gestes d'une personne, par les vraies fonctions (porte, voie de l'écran).
create or replace function pg_temp.corriger(p_f uuid, p_pos integer, p_champ text, p_valeur text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  set role porte;
  perform public.corriger_ligne(pg_temp.ligne(p_f, p_pos), p_champ, p_valeur, false, 'erreur_de_lecture', current_setting('app.utilisateur'));
  execute format('set role %I', v_role);
end $$;
create or replace function pg_temp.annuler_correction(p_f uuid, p_pos integer, p_champ text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  set role porte;
  perform public.revenir_valeur_lue(p_f, pg_temp.ligne(p_f, p_pos), p_champ, null, current_setting('app.utilisateur'));
  execute format('set role %I', v_role);
end $$;
create or replace function pg_temp.affecter_ligne(p_f uuid, p_pos integer, p_reponse text default 'chantier') returns void language plpgsql as $$
declare v_l uuid := pg_temp.ligne(p_f, p_pos);
begin
  perform public.affecter_facture(p_f, 'ou', 'ligne', null, v_l, p_pos, p_reponse, case when p_reponse = 'chantier' then pg_temp.id('CH2') end, null, null,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = 'ou' and e.niveau = 'ligne' and e.ligne_id = v_l),
    (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.affecter_bon(p_f uuid, p_bon text, p_reponse text default 'chantier') returns void language plpgsql as $$
begin
  perform public.affecter_facture(p_f, 'ou', 'bon', p_bon, null, null, p_reponse, case when p_reponse = 'chantier' then pg_temp.id('CH2') end, null, null,
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = 'ou' and e.niveau = 'bon' and e.bon_numero = p_bon),
    (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'));
end $$;
-- relire(facture, clés ajoutées) : la relecture par le code écrit son scan sous le rôle de lecture (voie robot:lecture). Rend 'ok' ou le code du refus.
create or replace function pg_temp.relire(p_f uuid, p_plus jsonb default '{}'::jsonb) returns text language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  select * into s from public.scan_affiche_facture(p_f);
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('relecture:facture', p_f || '/' || s.id, p_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
            s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction || p_plus);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
-- remplacer(facture, lignes) : relecture_code_remplacer_lignes sous le rôle de lecture. Rend le jsonb, ou {"refus": code, "precision": hint}. La marque est relue APRÈS l'appel.
create or replace function pg_temp.remplacer(p_f uuid, p_lignes jsonb) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb; v_d text; v_h text;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    v_r := public.relecture_code_remplacer_lignes(p_f, p_lignes, 'robot:lecture');
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail, v_h = pg_exception_hint;
    v_r := jsonb_build_object('refus', coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate), 'precision', nullif(v_h, ''));
  end;
  v_r := v_r || jsonb_build_object('marque_apres', coalesce(current_setting('app.relecture_code', true), ''));
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
-- relire_et_remplacer(facture, lignes, clés du scan) : le scan relu puis le remplacement (ce que fait le serveur dans une transaction).
create or replace function pg_temp.rr(p_f uuid, p_lignes jsonb, p_plus jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$
begin
  perform pg_temp.egal(pg_temp.relire(p_f, p_plus), 'ok', 'préparation : le scan relu entre');
  return pg_temp.remplacer(p_f, p_lignes);
end $$;
create or replace function pg_temp.relier(p_f uuid) returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb;
begin
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', 'robot:routine', false);
  set role porte;
  v_r := public.relier_lignes_relues(p_f);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
-- archiver(ligne, marque, rôle, voie) : un archivage DIRECT d'une ligne (ce que la garde juge). Rend 'ok' ou le detail du refus.
create or replace function pg_temp.archiver(p_ligne uuid, p_marque text, p_role text default 'robot_lecture', p_par_ou text default 'robot:lecture') returns text language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  perform set_config('app.utilisateur', case p_role when 'robot_reflets' then 'n8n' else 'robot:lecture' end, false);
  perform set_config('app.par_ou', p_par_ou, false);
  perform set_config('app.relecture_code', coalesce(p_marque, ''), false);
  execute format('set role %I', p_role);
  begin
    update public.lignes_facture_lues set archive_le = now() where id = p_ligne;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
    if v_d = 'repartition_non_rangee' then v_d := v_d || ' : ' || sqlerrm; end if;
  end;
  execute format('set role %I', v_role);
  perform set_config('app.relecture_code', '', false);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
create or replace function pg_temp.actives(p_f uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is null $$;
create or replace function pg_temp.archivees(p_f uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_lues l where l.facture_id = p_f and l.archive_le is not null $$;
create or replace function pg_temp.toutes(p_f uuid) returns int language sql as $$
  select count(*)::int from public.lignes_facture_lues l where l.facture_id = p_f $$;
-- L'empreinte des tables qu'une relecture ne doit JAMAIS écrire (décisions, identité, corrections, affectations, hausses, contestations).
create or replace function pg_temp.empreinte() returns text language sql as $$
  select md5(coalesce((select string_agg(to_jsonb(d)::text, '|' order by d.id) from public.factures_decisions d), '')
          || coalesce((select string_agg(to_jsonb(i)::text, '|' order by i.id) from public.factures_identite i), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.factures_corrections c), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.lignes_facture_corrigees c), '')
          || coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.affectations_achats a), '')
          || coalesce((select string_agg(to_jsonb(h)::text, '|' order by h.id) from public.decisions_hausses h), '')
          || coalesce((select string_agg(to_jsonb(t)::text, '|' order by t.id) from public.contestations t), ''))
$$;
-- L'empreinte d'UNE ligne et de tout ce qui lui est accroché (la ligne, son lien d'article, sa correction, ses réponses) : identique avant et après = aucune écriture.
create or replace function pg_temp.empreinte_ligne(p_l uuid) returns text language sql as $$
  select md5(coalesce((select to_jsonb(l)::text from public.lignes_facture_lues l where l.id = p_l), '')
          || coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.lignes_facture_articles a where a.ligne_id = p_l), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.lignes_facture_corrigees c where c.ligne_id = p_l), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.factures_corrections c where c.ligne_id = p_l), '')
          || coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.affectations_achats a where a.ligne_id = p_l or p_l = any (a.lignes_du_bon)), ''))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Préparation : un fournisseur, une agence, deux chantiers
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid; v_four uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7141001')), null, 'Fournisseur Mêlé', 'Agence Mêlée', 'Ville Mêlée', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('AG', v_ag);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier Un', null, 'Client Un', 'Adresse Un', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.garder('CH2', public.creer_chantier('Chantier Deux', null, 'Client Deux', 'Adresse Deux', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
end $$;

-- ------------------------------------------------------------------ C1 : ligne_lue_touchee, un test par geste ; vide sans geste, après « Comme au-dessus », après une correction annulée ; droits
do $$
declare f uuid; l1 uuid; l2 uuid; l3 uuid; r text;
begin
  -- correction
  f := pg_temp.fa('C1a');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), null, 'C1 : une ligne sans geste : vide');
  perform pg_temp.corriger(f, 2, 'ligne_quantite', '3');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), 'correction', 'C1 : correction d''un champ de la ligne');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 1)), null, 'C1 : la ligne voisine d''une ligne corrigée : vide');
  perform pg_temp.annuler_correction(f, 2, 'ligne_quantite');
  perform pg_temp.egal((select cardinality(c.champs_corriges) from public.lignes_facture_corrigees c where c.ligne_id = pg_temp.ligne(f, 2)), 0, 'C1 : préparation : la correction est annulée (plus aucun champ corrigé)');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), null, 'C1 : correction annulée : vide');
  -- réponse de ligne
  f := pg_temp.fa('C1b');
  perform pg_temp.affecter_ligne(f, 2);
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), 'reponse_ligne', 'C1 : réponse de chantier sur la ligne');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 3)), null, 'C1 : la ligne voisine d''une ligne affectée : vide');
  perform pg_temp.affecter_ligne(f, 2, 'comme_au_dessus');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), null, 'C1 : réponse de ligne remise sur « Comme au-dessus » : vide');
  -- réponse de bon : TOUTES les lignes du bon
  f := pg_temp.fa('C1c', null, jsonb_build_object('lignes_lues', jsonb_build_array(100, 100, 100), 'bons', jsonb_build_array(jsonb_build_object('numero', 'BL7', 'premiere_ligne', 2, 'derniere_ligne', 3))));
  perform pg_temp.affecter_bon(f, 'BL7');
  perform pg_temp.egal(array[public.ligne_lue_touchee(pg_temp.ligne(f, 1)), public.ligne_lue_touchee(pg_temp.ligne(f, 2)), public.ligne_lue_touchee(pg_temp.ligne(f, 3))],
    array[null, 'reponse_bon', 'reponse_bon'], 'C1 : réponse de bon : toutes les lignes du bon, pas les autres');
  perform pg_temp.affecter_bon(f, 'BL7', 'comme_au_dessus');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), null, 'C1 : réponse de bon remise sur « Comme au-dessus » : vide');
  -- ligne d'origine d'une décision de hausse
  f := pg_temp.fa('C1d');
  perform pg_temp.accepter(f);
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, coefficient_decision, decide_par, facture_origine_id, ligne_origine_id)
  values ((select a.article_fournisseur_id from public.lignes_facture_articles a where a.ligne_id = pg_temp.ligne(f, 2) and a.archive_le is null), 'a_negocier', 100, current_date, 1,
          'personne1@exemple.fr', f, pg_temp.ligne(f, 2));
  perform set_config('app.hausse_par_fonction', '', true);
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), 'hausse', 'C1 : ligne d''origine d''une décision de hausse');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 1)), null, 'C1 : une autre ligne de la facture d''origine : vide (le refus de toute la facture est dans la fonction, C8)');
  -- droits
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.ligne_lue_touchee(uuid)', 'execute'), true, 'C1 : exécutable par le rôle de lecture');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ligne_lue_touchee(uuid)', 'execute'), true, 'C1 : exécutable par la porte');
  foreach r in array array['robot_reflets', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.ligne_lue_touchee(uuid)', 'execute'), false, 'C1 : refusée à ' || r);
  end loop;
  -- sous le VRAI rôle de lecture (ses droits de lecture suffisent : aucun droit neuf sur une table)
  l2 := pg_temp.ligne(pg_temp.id('C1d'), 2); l1 := pg_temp.ligne(pg_temp.id('C1a'), 1);
  set role robot_lecture;
  perform pg_temp.egal(public.ligne_lue_touchee(l2), 'hausse', 'C1 : lue sous le rôle de lecture (hausse)');
  perform pg_temp.egal(public.ligne_lue_touchee(l1), null, 'C1 : lue sous le rôle de lecture (vide)');
  reset role;
  l3 := pg_temp.ligne(pg_temp.id('C1c'), 3);
  perform pg_temp.affecter_bon(pg_temp.id('C1c'), 'BL7');
  set role robot_lecture;
  perform pg_temp.egal(public.ligne_lue_touchee(l3), 'reponse_bon', 'C1 : lue sous le rôle de lecture (réponse de bon)');
  reset role;
  set role robot_reflets;
  begin
    perform public.ligne_lue_touchee(l1);
    raise exception 'C1 : n8n ne devrait pas exécuter ligne_lue_touchee';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ C2 : la garde. Sous la marque (rôle de lecture, voie robot:lecture) : la ligne non touchée s'archive, la ligne
-- touchée jamais. Hors de la marque : comme avant 141 (un test par sortie).
do $$
declare f uuid; f2 uuid; l1 uuid; l2 uuid; l3 uuid;
begin
  f := pg_temp.fa('C2');
  f2 := pg_temp.fa('C2autre');
  perform pg_temp.affecter_ligne(f, 2);
  l1 := pg_temp.ligne(f, 1); l2 := pg_temp.ligne(f, 2); l3 := pg_temp.ligne(f, 3);
  -- (b) HORS de la marque : archiver une ligne NON touchée est refusé comme avant 141.
  perform pg_temp.egal(pg_temp.archiver(l1, ''), 'lignes_affectees_a_la_main', 'C2 (b) : marque vide : refus de 100');
  perform pg_temp.egal(pg_temp.archiver(l1, f2::text), 'lignes_affectees_a_la_main', 'C2 (b) : marque = une AUTRE facture : refus de 100');
  perform pg_temp.egal(pg_temp.archiver(l1, f::text, 'robot_reflets', 'robot:lecture'), 'lignes_affectees_a_la_main', 'C2 (b) : marque juste mais rôle robot_reflets : refus de 100');
  perform pg_temp.egal(pg_temp.archiver(l1, f::text, 'robot_lecture', 'ecran'), 'lignes_affectees_a_la_main', 'C2 (b) : marque juste mais voie « ecran » : refus de 100');
  perform pg_temp.egal(pg_temp.actives(f), 3, 'C2 (b) : rien d''archivé');
  -- (a) SOUS la marque : la ligne touchée est refusée, la ligne non touchée passe.
  perform pg_temp.egal(pg_temp.archiver(l2, f::text), 'ligne_touchee', 'C2 (a) : sous la marque, la ligne touchée ne s''archive pas');
  perform pg_temp.egal(pg_temp.archiver(l1, f::text), 'ok', 'C2 (a) : sous la marque, une ligne NON touchée s''archive');
  perform pg_temp.egal((select l.archive_le is not null from public.lignes_facture_lues l where l.id = l1), true, 'C2 (a) : la ligne non touchée est archivée');
  perform pg_temp.egal((select l.archive_le is null from public.lignes_facture_lues l where l.id = l2), true, 'C2 (a) : la ligne touchée est toujours en cours');
  -- Une ligne CORRIGÉE sous la marque : refusée par la garde de 141 (et, derrière elle, par celle de 075, pas touchée).
  f := pg_temp.fa('C2corr');
  perform pg_temp.corriger(f, 2, 'ligne_quantite', '3');
  perform pg_temp.egal(pg_temp.archiver(pg_temp.ligne(f, 2), f::text), 'ligne_touchee', 'C2 (a) : sous la marque, la ligne corrigée ne s''archive pas');
  perform pg_temp.egal(pg_temp.archiver(pg_temp.ligne(f, 2), ''), 'lignes_corrigees_a_la_main', 'C2 : hors marque, la garde de 075 (pas touchée) refuse la ligne corrigée');
  perform pg_temp.egal(pg_temp.archiver(pg_temp.ligne(f, 1), ''), 'ok', 'C2 : hors marque, facture sans réponse de ligne : une ligne non corrigée s''archive comme avant');
  -- Le corps de 100 est dans la fonction, à la lettre (le SINON).
  perform pg_temp.egal(strpos(pg_get_functiondef('public.lignes_lues_affectees_garde()'::regprocedure),
    E'  if new.archive_le is not null and old.archive_le is null and public.facture_a_lignes_affectees(old.facture_id) then\n'
    || E'    raise exception ''Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus'' using errcode = ''P0001'', detail = ''lignes_affectees_a_la_main'';\n'
    || E'  end if;\n  return new;\n') > 0, true, 'C2 : le corps de 100 est recopié mot pour mot dans le SINON');
end $$;

-- ------------------------------------------------------------------ C3 : le mélange. Facture à traiter ET facture dont l'agence est choisie ; 3 lignes de 100 ; la ligne 2 touchée.
do $$
declare f uuid; r jsonb; l2 uuid; v_ligne text; v_tout text; v_scan uuid; v_scan2 uuid; n text; g text; v_n int;
begin
  foreach n in array array['a_traiter', 'acceptee'] loop
    foreach g in array array['correction', 'reponse_ligne'] loop
      f := pg_temp.fa('C3-' || n || '-' || g);
      if n = 'acceptee' then perform pg_temp.accepter(f); end if;
      if g = 'correction' then perform pg_temp.corriger(f, 2, 'ligne_quantite', '3'); else perform pg_temp.affecter_ligne(f, 2); end if;
      l2 := pg_temp.ligne(f, 2);
      v_scan2 := (select l.scan_id from public.lignes_facture_lues l where l.id = l2);
      v_ligne := pg_temp.empreinte_ligne(l2); v_tout := pg_temp.empreinte(); v_n := pg_temp.toutes(f);
      -- Le scan relu porte, comme l'écrit le serveur, les lignes gardées dans son repère « relecture » (le cadenas des scans de 140 l'accepte : clé libre).
      r := pg_temp.rr(f, pg_temp.relues(), jsonb_build_object('lignes_lues', jsonb_build_array(100, 100, 100),
        'relecture', jsonb_build_object('lecture', 'code', 'lignes_remplacees', jsonb_build_object('avant', 3, 'apres', 3),
                                        'lignes_gardees', jsonb_build_array(jsonb_build_object('position', 2, 'raison', g)))));
      perform pg_temp.egal(r ->> 'refus', null, format('C3 (%s, %s) : pas de refus', n, g));
      perform pg_temp.egal(array[(r ->> 'archivees')::int, (r ->> 'posees')::int, jsonb_array_length(r -> 'gardees')], array[2, 2, 1], format('C3 (%s, %s) : 2 archivées, 2 posées, 1 gardée', n, g));
      perform pg_temp.egal(r -> 'gardees' -> 0, jsonb_build_object('ligne_id', l2, 'position', 2, 'raison', g), format('C3 (%s, %s) : la ligne gardée, sa position, sa raison', n, g));
      perform pg_temp.egal(pg_temp.ligne(f, 2), l2, format('C3 (%s, %s) : la ligne 2 a le même identifiant et la même position', n, g));
      perform pg_temp.egal(pg_temp.empreinte_ligne(l2), v_ligne, format('C3 (%s, %s) : la ligne 2, son lien d''article, sa correction, sa réponse : AUCUNE écriture', n, g));
      perform pg_temp.egal((select l.scan_id from public.lignes_facture_lues l where l.id = l2), v_scan2, format('C3 (%s, %s) : la ligne gardée garde le scan de sa lecture d''origine', n, g));
      perform pg_temp.egal(pg_temp.empreinte(), v_tout, format('C3 (%s, %s) : corrections, affectations, hausses, contestations, décisions, identité : rien d''écrit', n, g));
      v_scan := (select s.id from public.scan_affiche_facture(f) s);
      perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null and l."position" in (1, 3) and l.scan_id = v_scan and l.quantite = 2), 2,
        format('C3 (%s, %s) : les lignes 1 et 3 sont remplacées (scan_id = le scan relu, valeurs relues)', n, g));
      perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f), pg_temp.toutes(f)], array[3, 2, v_n + 2], format('C3 (%s, %s) : les anciennes lignes sont archivées, pas supprimées', n, g));
      perform pg_temp.egal(r ->> 'marque_apres', '', format('C3 (%s, %s) : C2 (c) : après un appel réussi, la marque est vide', n, g));
      perform pg_temp.egal(pg_temp.archiver(pg_temp.ligne(f, 1), ''), case g when 'reponse_ligne' then 'lignes_affectees_a_la_main' else 'ok' end,
        format('C3 (%s, %s) : C2 (c) : après un appel réussi, un archivage direct est jugé comme avant 141', n, case when n = 'acceptee' then 'a_traiter seulement' else g end))
        from (select 1) x where n = 'a_traiter';
      if n = 'acceptee' then
        perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                               where l.facture_id = f and l.archive_le is null and a.archive_le is null), 3, format('C3 (%s, %s) : les liens des lignes remplacées sont reportés par la clé, celui de la ligne gardée est resté', n, g));
        perform pg_temp.egal((r ->> 'liens_reportes')::int, 2, format('C3 (%s, %s) : 2 liens reportés (jamais celui de la ligne gardée)', n, g));
      end if;
      -- Le journal : l'avant complet, l'après (les lignes en cours), la lecture du jour en entier, la ligne gardée et sa raison.
      perform pg_temp.egal((select array[jsonb_array_length(j.avant), jsonb_array_length(j.apres -> 'lignes'), jsonb_array_length(j.apres -> 'lecture_du_jour'), jsonb_array_length(j.apres -> 'lignes_gardees')]
                              from public.journal_modifications j where j.table_nom = 'lignes_facture' and j.enregistrement_id = f and j.apres ->> 'quoi' = 'relue par le code'
                             order by j.id desc limit 1), array[3, 3, 3, 1], format('C3 (%s, %s) : le journal garde l''avant, l''après, la lecture du jour et les lignes gardées', n, g));
    end loop;
  end loop;
end $$;

-- ------------------------------------------------------------------ C4 : réponse de BON (lignes 2 et 3) : les deux sont gardées, la ligne 1 est remplacée ; les bons restent lus
create or replace function pg_temp.bon(p_numero text, p_de integer, p_a integer) returns jsonb language sql as $$
  select jsonb_build_object('numero', p_numero, 'premiere_ligne', p_de, 'derniere_ligne', p_a) $$;
grant execute on function pg_temp.bon(text, integer, integer) to public;
do $$
declare f uuid; r jsonb; v_l uuid[]; v_e text; v_cas record;
        v_lues jsonb := jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R2'), pg_temp.lg('R3'));
        v_ll jsonb := jsonb_build_array(100, 100, 100);
begin
  -- Les refus « bon » : rien d'écrit.
  for v_cas in select * from (values
      ('la relecture donne à ce bon d''autres positions', jsonb_build_array(pg_temp.bon('BL7', 1, 2))),
      ('la relecture ne lit plus ce bon', '[]'::jsonb),
      ('la relecture lit ce bon deux fois', jsonb_build_array(pg_temp.bon('BL7', 2, 3), pg_temp.bon('BL7', 2, 3))),
      ('un autre bon recouvre la position 2', jsonb_build_array(pg_temp.bon('BL7', 2, 3), pg_temp.bon('BL8', 1, 2))),
      ('les positions du bon ne sont pas des nombres', jsonb_build_array(jsonb_build_object('numero', 'BL7', 'premiere_ligne', '2', 'derniere_ligne', '3')))
    ) c(quoi, bons) loop
    f := pg_temp.fa('C4-' || md5(v_cas.quoi), null, jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3))));
    perform pg_temp.affecter_bon(f, 'BL7');
    v_e := pg_temp.empreinte();
    r := pg_temp.rr(f, v_lues, jsonb_build_object('lignes_lues', v_ll, 'bons', v_cas.bons));
    perform pg_temp.egal(array[r ->> 'refus', r ->> 'precision'], array['ligne_touchee_introuvable', 'bon'], 'C4 refus « bon » : ' || v_cas.quoi);
    perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C4 refus « bon » : rien d''archivé, rien d''ajouté : ' || v_cas.quoi);
    perform pg_temp.egal(pg_temp.empreinte(), v_e, 'C4 refus « bon » : rien d''écrit : ' || v_cas.quoi);
    perform pg_temp.egal(r ->> 'marque_apres', '', 'C2 (c) : après un appel refusé, la marque est vide : ' || v_cas.quoi);
  end loop;
  -- Quatre refus « bon » de plus (relecture Fable du 22/12, constat 1) : le bon répondu est relu aux bonnes positions, mais l'affichage des bons (tout ou rien) ne rendrait
  -- plus AUCUN bon après le mélange : la réponse perdrait son endroit. Rien d'écrit.
  for v_cas in select * from (values
      ('un AUTRE bon, ailleurs, a une dernière ligne plus grande que le nombre de lignes', jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3), pg_temp.bon('BL9', 4, 5)))),
      ('un AUTRE bon, ailleurs, a un numéro vide', jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(pg_temp.bon('', 1, 1), pg_temp.bon('BL7', 2, 3)))),
      ('le relevé des montants lus manque dans le scan relu', jsonb_build_object('lignes_lues', null, 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3)))),
      ('le relevé des montants lus porte un autre montant à la position 1', jsonb_build_object('lignes_lues', jsonb_build_array(90, 100, 100), 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3)))),
      ('le relevé des montants lus n''a pas autant d''éléments que de lignes', jsonb_build_object('lignes_lues', jsonb_build_array(100, 100), 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3)))),
      ('le numéro du bon répondu n''est pas un texte', jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(jsonb_build_object('numero', 7, 'premiere_ligne', 2, 'derniere_ligne', 3))))
    ) c(quoi, plus) loop
    f := pg_temp.fa('C4b-' || md5(v_cas.quoi), null, jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(
           case when v_cas.quoi like '%pas un texte%' then pg_temp.bon('7', 2, 3) else pg_temp.bon('BL7', 2, 3) end)));
    perform pg_temp.affecter_bon(f, case when v_cas.quoi like '%pas un texte%' then '7' else 'BL7' end);
    v_e := pg_temp.empreinte();
    r := pg_temp.rr(f, v_lues, v_cas.plus);
    perform pg_temp.egal(array[r ->> 'refus', r ->> 'precision'], array['ligne_touchee_introuvable', 'bon'], 'C4 refus « bon » (les bons ne seraient plus rendus) : ' || v_cas.quoi);
    perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C4 refus « bon » : rien d''archivé, rien d''ajouté : ' || v_cas.quoi);
    perform pg_temp.egal(pg_temp.empreinte(), v_e, 'C4 refus « bon » : rien d''écrit : ' || v_cas.quoi);
  end loop;
  -- Le mélange : le bon relu aux mêmes positions (un autre bon, ailleurs, ne gêne pas).
  f := pg_temp.fa('C4', null, jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3))));
  perform pg_temp.accepter(f);
  perform pg_temp.affecter_bon(f, 'BL7');
  v_l := array[pg_temp.ligne(f, 2), pg_temp.ligne(f, 3)];
  v_e := pg_temp.empreinte_ligne(v_l[1]) || pg_temp.empreinte_ligne(v_l[2]);
  r := pg_temp.rr(f, v_lues, jsonb_build_object('lignes_lues', v_ll, 'bons', jsonb_build_array(pg_temp.bon('BL6', 1, 1), pg_temp.bon('BL7', 2, 3))));
  perform pg_temp.egal(r ->> 'refus', null, 'C4 : pas de refus');
  perform pg_temp.egal(array[(r ->> 'archivees')::int, (r ->> 'posees')::int, jsonb_array_length(r -> 'gardees')], array[1, 1, 2], 'C4 : la ligne 1 est remplacée, les lignes 2 et 3 (le bon) sont gardées');
  perform pg_temp.egal(array[r -> 'gardees' -> 0 ->> 'raison', r -> 'gardees' -> 1 ->> 'raison'], array['reponse_bon', 'reponse_bon'], 'C4 : la raison des deux lignes gardées');
  perform pg_temp.egal(array[pg_temp.ligne(f, 2), pg_temp.ligne(f, 3)], v_l, 'C4 : mêmes identifiants aux positions 2 et 3');
  perform pg_temp.egal(pg_temp.empreinte_ligne(v_l[1]) || pg_temp.empreinte_ligne(v_l[2]), v_e, 'C4 : les lignes du bon n''ont reçu aucune écriture');
  -- Lu sous la PORTE, après le mélange : le bon est toujours rendu à ses positions, et la réponse a toujours son endroit.
  set role porte;
  perform pg_temp.egal((select array[b.premiere_ligne, b.derniere_ligne] from public.bons_de_facture(f) b where b.numero = 'BL7'), array[2, 3], 'C4 : bons_de_facture rend ce bon aux positions 2 à 3');
  perform pg_temp.egal((select e.endroit_existe from public.v_affectation_endroits e where e.facture_id = f and e.niveau = 'bon' and e.bon_numero = 'BL7' and e.question = 'ou'), true,
    'C4 : v_affectation_endroits.endroit_existe est vrai pour la réponse du bon');
  reset role;
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ C5 : la ligne touchée ne se retrouve pas : un test par précision ; rien d'archivé, rien d'ajouté
do $$
declare f uuid; r jsonb; v_cas record; v_e text;
begin
  for v_cas in select * from (values
      ('nombre_de_lignes', '4 lignes relues au lieu de 3', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1'), pg_temp.lg('R2'), pg_temp.lg('R3', 1, 50), pg_temp.lg('R4', 1, 50))),
      ('montant', '90 au lieu de 100 à la position 2', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1', 1, 110), pg_temp.lg('R2', 1, 90), pg_temp.lg('R3'))),
      ('montant', 'montant vide à la position 2', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1', 1, 200), pg_temp.lg('R2', 1, 100, null, null, true), pg_temp.lg('R3'))),
      ('produit', 'autre référence à la position 2', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R9', 1, 100, 'L1 R2'), pg_temp.lg('R3'))),
      ('produit', 'sans référence et autre désignation à la position 2', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg(null, 1, 100, 'L1 autre chose'), pg_temp.lg('R3'))),
      ('jumelle', 'la ligne 3 a le même produit et le même montant que la ligne 2, dans l''ancienne lecture', jsonb_build_array(pg_temp.lg('R1'), pg_temp.lg('R2'), pg_temp.lg('R2')),
        jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R2'), pg_temp.lg('R2'))),
      ('jumelle', 'la ligne 3 est la jumelle de la ligne 2 dans la NOUVELLE lecture seulement', pg_temp.trois(),
        jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R2'), pg_temp.lg('R2')))
    ) c(precision_attendue, quoi, anciennes, nouvelles) loop
    f := pg_temp.fa('C5-' || md5(v_cas.quoi), v_cas.anciennes);
    perform pg_temp.affecter_ligne(f, 2);
    v_e := pg_temp.empreinte();
    r := pg_temp.rr(f, v_cas.nouvelles);
    perform pg_temp.egal(array[r ->> 'refus', r ->> 'precision'], array['ligne_touchee_introuvable', v_cas.precision_attendue], 'C5 : ' || v_cas.quoi);
    perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C5 : AUCUNE ligne archivée, AUCUNE ligne ajoutée : ' || v_cas.quoi);
    perform pg_temp.egal(pg_temp.empreinte(), v_e, 'C5 : rien d''écrit : ' || v_cas.quoi);
    perform pg_temp.egal(r ->> 'marque_apres', '', 'C2 (c) : après un appel refusé, la marque est vide : ' || v_cas.quoi);
    perform pg_temp.egal(pg_temp.archiver(pg_temp.ligne(f, 1), ''), 'lignes_affectees_a_la_main', 'C2 (c) : après un appel refusé, un archivage direct est refusé : ' || v_cas.quoi);
  end loop;
  -- Sans référence des deux côtés et MÊME désignation : le produit est le même, le mélange passe.
  f := pg_temp.fa('C5-des', jsonb_build_array(pg_temp.lg('R1'), pg_temp.lg(null, 1, 100, 'L1 sans référence'), pg_temp.lg('R3')));
  perform pg_temp.affecter_ligne(f, 2);
  r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg(null, 1, 100, 'L1  sans   référence'), pg_temp.lg('R3')));
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees'], array[null, '2'], 'C5 : sans référence, même désignation normalisée : le mélange passe');
  -- Deux jumelles TOUTES LES DEUX touchées (même bon) : aucune ne bouge, le mélange passe.
  f := pg_temp.fa('C5-jj', jsonb_build_array(pg_temp.lg('R1'), pg_temp.lg('R2'), pg_temp.lg('R2')),
                  jsonb_build_object('lignes_lues', jsonb_build_array(100, 100, 100), 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3))));
  perform pg_temp.affecter_bon(f, 'BL7');
  r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg('R1', 2, 50), pg_temp.lg('R2'), pg_temp.lg('R2')),
                  jsonb_build_object('lignes_lues', jsonb_build_array(100, 100, 100), 'bons', jsonb_build_array(pg_temp.bon('BL7', 2, 3))));
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees', jsonb_array_length(r -> 'gardees')::text], array[null, '1', '2'], 'C5 : deux jumelles toutes les deux touchées (même bon) : le mélange passe');
  -- Lu sous la PORTE, après ce mélange aussi : le bon est toujours rendu, et sa réponse a toujours son endroit (relecture Fable du 22/12, constat 1).
  set role porte;
  perform pg_temp.egal((select array[b.premiere_ligne, b.derniere_ligne] from public.bons_de_facture(f) b where b.numero = 'BL7'), array[2, 3], 'C5 : bons_de_facture rend toujours le bon aux positions 2 à 3');
  perform pg_temp.egal((select e.endroit_existe from public.v_affectation_endroits e where e.facture_id = f and e.niveau = 'bon' and e.bon_numero = 'BL7' and e.question = 'ou'), true,
    'C5 : endroit_existe est vrai pour la réponse du bon');
  reset role;
end $$;

-- ------------------------------------------------------------------ C6 : montant corrigé par la personne, la relecture lit la valeur corrigée : refus « montant » ; correction annulée : remplacée
do $$
declare f uuid; r jsonb; v_e text;
begin
  f := pg_temp.fa('C6', jsonb_build_array(pg_temp.lg('R1', 1, 110), pg_temp.lg('R2', 1, 90), pg_temp.lg('R3')));
  perform pg_temp.corriger(f, 2, 'ligne_montant_ht', '100');
  v_e := pg_temp.empreinte();
  r := pg_temp.rr(f, pg_temp.trois());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'precision'], array['ligne_touchee_introuvable', 'montant'], 'C6 : lue 90, corrigée à 100, relue 100 : refus « montant »');
  perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C6 : rien d''archivé');
  perform pg_temp.egal(pg_temp.empreinte(), v_e, 'C6 : rien d''écrit');
  -- La correction est annulée (« remets la valeur lue, puis relis ») : la ligne n'est plus touchée, elle est remplacée comme les autres.
  perform pg_temp.annuler_correction(f, 2, 'ligne_montant_ht');
  perform pg_temp.egal(public.ligne_lue_touchee(pg_temp.ligne(f, 2)), null, 'C6 : correction annulée : la ligne n''est plus touchée');
  r := pg_temp.remplacer(f, pg_temp.trois());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees', r ->> 'posees', jsonb_array_length(r -> 'gardees')::text], array[null, '3', '3', '0'], 'C6 : correction annulée : les trois lignes sont remplacées');
end $$;

-- ------------------------------------------------------------------ C7 : le total après mélange ne fait pas le total HT : refus
do $$
declare f uuid; r jsonb; v_e text;
begin
  f := pg_temp.fa('C7');
  perform pg_temp.corriger(f, 2, 'ligne_montant_ht', '120');
  v_e := pg_temp.empreinte();
  r := pg_temp.rr(f, pg_temp.relues());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'precision'], array['ligne_touchee_introuvable', 'total_apres_melange'], 'C7 : 100 + 120 + 100 ne fait pas 300 : refus « total_apres_melange »');
  perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C7 : rien d''archivé');
  perform pg_temp.egal(pg_temp.empreinte(), v_e, 'C7 : rien d''écrit');
  -- Dans la tolérance (0,01 € × (3 + 1)) : montant corrigé à 100,03 : le mélange passe, la valeur corrigée reste.
  f := pg_temp.fa('C7b');
  perform pg_temp.corriger(f, 2, 'ligne_montant_ht', '100.03');
  r := pg_temp.rr(f, pg_temp.relues());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees'], array[null, '2'], 'C7 : dans la tolérance : le mélange passe');
  perform pg_temp.egal((select d.montant_ht from public.lignes_facture_detail d where d.facture_id = f and d."position" = 2), 100.03::numeric, 'C7 : la valeur corrigée par la personne est toujours là');
end $$;

-- ------------------------------------------------------------------ C8 : les refus de TOUTE la facture tiennent (detail de 140), même avec une ligne touchée
do $$
declare f uuid; r jsonb; v_art uuid; v_cas text; v_p text;
begin
  -- décision de hausse née de la facture, SANS ligne d'origine, puis AVEC
  foreach v_cas in array array['sans ligne d''origine', 'avec ligne d''origine'] loop
    v_p := case when v_cas like 'avec%' then 'HB' else 'HA' end;   -- des articles à part : une seule décision de hausse en cours par article
    f := pg_temp.fa('C8-hausse-' || md5(v_cas), jsonb_build_array(pg_temp.lg(v_p || '1'), pg_temp.lg(v_p || '2'), pg_temp.lg(v_p || '3')));
    perform pg_temp.accepter(f);
    perform pg_temp.affecter_ligne(f, 3);
    select a.article_fournisseur_id into v_art from public.lignes_facture_articles a where a.ligne_id = pg_temp.ligne(f, 2) and a.archive_le is null;
    perform set_config('app.hausse_par_fonction', 'oui', true);
    insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, coefficient_decision, decide_par, facture_origine_id, ligne_origine_id)
    values (v_art, 'a_negocier', 100, current_date, 1, 'personne1@exemple.fr', f, case when v_cas like 'avec%' then pg_temp.ligne(f, 2) end);
    perform set_config('app.hausse_par_fonction', '', true);
    r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg(v_p || '1', 2, 50), pg_temp.lg(v_p || '2'), pg_temp.lg(v_p || '3')));
    perform pg_temp.egal(r ->> 'refus', 'geste_sur_ligne', 'C8 : décision de hausse née de la facture (' || v_cas || ') : toute la facture garde ses lignes');
    perform pg_temp.egal(array[pg_temp.actives(f), pg_temp.archivees(f)], array[3, 0], 'C8 : rien d''archivé (' || v_cas || ')');
  end loop;
  -- ligne ajoutée à la main (simulée comme dans le test 140 : la base ne sait pas encore en ajouter)
  f := pg_temp.fa('C8-main');
  perform pg_temp.affecter_ligne(f, 3);
  alter table public.lignes_facture_corrigees disable trigger ab_lignes_corrigees_garde;
  insert into public.lignes_facture_corrigees (ligne_id, facture_id, ajoutee_a_la_main) values (pg_temp.ligne(f, 1), f, true);
  alter table public.lignes_facture_corrigees enable trigger ab_lignes_corrigees_garde;
  r := pg_temp.rr(f, pg_temp.relues());
  perform pg_temp.egal(r ->> 'refus', 'geste_sur_ligne', 'C8 : ligne ajoutée à la main : toute la facture garde ses lignes');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'C8 : ligne ajoutée à la main : rien d''archivé');
  -- rejetée
  f := pg_temp.fa('C8-rejetee');
  perform pg_temp.affecter_ligne(f, 2);
  perform public.rejeter_facture(f, 'doublon', null, pg_temp.id('C8-main'), 'a_valider', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.relire(f), 'ok', 'C8 : scan relu (rejetée)');
  perform pg_temp.egal(pg_temp.remplacer(f, pg_temp.relues()) ->> 'refus', 'rejetee', 'C8 : facture rejetée : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'C8 : facture rejetée : rien d''archivé');
  -- nouvelles lignes qui ne font pas le total HT du scan affiché
  f := pg_temp.fa('C8-total');
  perform pg_temp.affecter_ligne(f, 2);
  r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg('R1', 1, 50), pg_temp.lg('R2'), pg_temp.lg('R3')));
  perform pg_temp.egal(r ->> 'refus', 'lecture_pas_juste', 'C8 : nouvelles lignes qui ne font pas le total : refus de 140');
  perform pg_temp.fa('C8-saisie');
end $$;
-- saisie à la main (la marque est posée comme le fait la saisie : porte, marque de la fonction)
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_a_la_main (facture_id) values (pg_temp.id('C8-saisie'));
  perform set_config('app.facture_main_porte', '', true);
end $$;
reset role;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('C8-saisie');
begin
  perform pg_temp.affecter_ligne(f, 2);
  perform pg_temp.egal(pg_temp.rr(f, pg_temp.relues()) ->> 'refus', 'saisie_a_la_main', 'C8 : facture saisie à la main : refus');
  perform pg_temp.egal(pg_temp.archivees(f), 0, 'C8 : facture saisie à la main : rien d''archivé');
end $$;

-- ------------------------------------------------------------------ C9 : le chantier après le mélange
do $$
declare f uuid := pg_temp.id('C3-acceptee-reponse_ligne'); l2 uuid := pg_temp.ligne(pg_temp.id('C3-acceptee-reponse_ligne'), 2);
begin
  perform pg_temp.relier(f);
  perform pg_temp.egal((select count(*)::int from public.v_affectations_reparties_ecarts e where e.facture_id = f), 0, 'C9 : aucun écart de répartition');
  perform pg_temp.egal((select v.chantier_id from public.v_affectation_lignes v where v.facture_id = f and v.ligne_id = l2), pg_temp.id('CH2'), 'C9 : la ligne gardée garde SON chantier');
  perform pg_temp.egal((select string_agg(distinct v.chantier_id::text, ',') from public.v_affectation_lignes v where v.facture_id = f and v.ligne_id <> l2), pg_temp.id('CH')::text,
    'C9 : les lignes remplacées prennent la réponse de toute la facture');
  perform pg_temp.egal((select sum(v.part_montant_ht) from public.v_affectation_lignes v where v.facture_id = f), 300::numeric, 'C9 : la somme répartie fait le total HT');
end $$;

-- ------------------------------------------------------------------ C15 : les cadres. Après un mélange où la lecture du jour ne donne AUCUN cadre pour la ligne gardée, son
-- cadre d'avant est toujours actif, avec le scan de sa lecture d'origine ; les cadres des lignes remplacées portent le scan relu. (Le serveur appelle factures_noter_reperes
-- avec « remplacer » FAUX dès qu'une ligne est gardée : test JS C15.)
create or replace function pg_temp.cadre(p_pos integer, p_y numeric) returns jsonb language sql as $c$
  select jsonb_build_object('nature', 'ligne', 'position', p_pos, 'page', 1, 'x', 0.1, 'y', p_y, 'largeur', 0.5, 'hauteur', 0.02) $c$;
create or replace function pg_temp.noter(p_f uuid, p_reperes jsonb, p_remplacer boolean) returns jsonb language plpgsql as $c$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb;
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  v_r := public.factures_noter_reperes(p_f, p_reperes, p_remplacer);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $c$;
grant execute on function pg_temp.cadre(integer, numeric), pg_temp.noter(uuid, jsonb, boolean) to public;
do $$
declare f uuid; l2 uuid; s2 uuid; r jsonb; v_relu uuid;
begin
  if to_regprocedure('public.factures_noter_reperes(uuid, jsonb, boolean)') is null then
    raise exception 'C15 : la migration 127 (cadres) doit être dans la base d''essai pour ce test';
  end if;
  f := pg_temp.fa('C15');
  perform pg_temp.affecter_ligne(f, 2);
  l2 := pg_temp.ligne(f, 2);
  select l.scan_id into s2 from public.lignes_facture_lues l where l.id = l2;
  perform pg_temp.noter(f, jsonb_build_array(pg_temp.cadre(1, 0.1), pg_temp.cadre(2, 0.2), pg_temp.cadre(3, 0.3)), false);
  perform pg_temp.egal((select count(*)::int from public.factures_reperes c where c.facture_id = f and c.archive_le is null), 3, 'C15 préparation : un cadre par ligne');
  r := pg_temp.rr(f, pg_temp.relues());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees'], array[null, '2'], 'C15 : le mélange est fait');
  v_relu := (select s.id from public.scan_affiche_facture(f) s);
  -- Contre-épreuve (annulée) : « remplacer » VRAI archiverait aussi le cadre de la ligne gardée. C'est pourquoi le serveur ne le demande jamais avec une ligne gardée.
  begin
    perform pg_temp.noter(f, jsonb_build_array(pg_temp.cadre(1, 0.11), pg_temp.cadre(3, 0.31)), true);
    perform pg_temp.egal((select count(*)::int from public.factures_reperes c where c.ligne_id = l2 and c.archive_le is null), 0, 'C15 contre-épreuve : remplacer VRAI retire le cadre de la ligne gardée');
    raise exception 'C15 : annulation voulue';
  exception when others then
    if sqlerrm <> 'C15 : annulation voulue' then raise; end if;
  end;
  -- La lecture du jour ne donne un cadre que pour les lignes 1 et 3 ; « remplacer » FAUX.
  perform pg_temp.noter(f, jsonb_build_array(pg_temp.cadre(1, 0.11), pg_temp.cadre(3, 0.31)), false);
  perform pg_temp.egal((select array[count(*)::text, min(c.scan_id::text), (min(c.y) = 0.2)::text] from public.factures_reperes c where c.ligne_id = l2 and c.archive_le is null),
    array['1', s2::text, 'true'], 'C15 : le cadre de la ligne gardée est toujours actif, avec le scan de sa lecture d''origine');
  perform pg_temp.egal((select array[count(*)::text, min(c.scan_id::text), max(c.scan_id::text)] from public.factures_reperes c
                         where c.facture_id = f and c.archive_le is null and c.ligne_id <> l2), array['2', v_relu::text, v_relu::text], 'C15 : les cadres des lignes remplacées portent le scan relu');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes c where c.facture_id = f and c.archive_le is not null), 2, 'C15 : les cadres des lignes archivées sont archivés (jamais effacés)');
end $$;

-- ------------------------------------------------------------------ CK : le croisement avec les carnets des hausses (137), sur le modèle du test C de 140
-- Une facture dont l'agence est choisie, trois articles qui ont chacun un carnet, la ligne 2 a son propre chantier. Le mélange (sous le rôle de lecture) ne refait AUCUN carnet :
-- la vue de contrôle montre l'écart pour les articles des lignes REMPLACÉES seulement. relier_lignes_relues refait les carnets : écarts = 0 ; le carnet de l'article de la ligne
-- gardée porte toujours LA MÊME ligne ; ceux des lignes remplacées portent les nouvelles.
create or replace function pg_temp.ecarts_article(p_art uuid, p_sens text default null) returns int language sql as $c$
  select count(*)::int from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id = p_art and (p_sens is null or e.sens = p_sens) $c$;
create or replace function pg_temp.carnet_facture(p_art uuid, p_f uuid) returns jsonb language sql as $c$
  select jsonb_build_object('lignes', count(*), 'quantite', coalesce(sum(l.quantite), 0), 'sur_lignes_en_vigueur', coalesce(bool_and(ll.archive_le is null), true),
                            'ligne', min(l.ligne_id::text))
    from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id join public.lignes_facture_lues ll on ll.id = l.ligne_id
   where l.archive_le is null and c.archive_le is null and c.sorte = 'annuel' and c.article_fournisseur_id = p_art and l.facture_id = p_f
     and c.date_depart = (select min(c2.date_depart) from public.carnets_hausses c2 where c2.article_fournisseur_id = p_art and c2.sorte = 'annuel' and c2.archive_le is null) $c$;
grant execute on function pg_temp.ecarts_article(uuid, text), pg_temp.carnet_facture(uuid, uuid) to public;
do $$
declare f uuid; a uuid[]; l2 uuid; r jsonb; i int;
begin
  if to_regclass('public.carnets_hausses') is null or to_regclass('public.v_carnets_hausses_ecarts') is null then
    raise exception 'CK : la migration 137 (carnets des hausses) doit être dans la base d''essai pour ce test';
  end if;
  f := pg_temp.fa('CK', jsonb_build_array(pg_temp.lg('K1'), pg_temp.lg('K2'), pg_temp.lg('K3')));
  perform pg_temp.accepter(f);
  perform pg_temp.affecter_ligne(f, 2);
  l2 := pg_temp.ligne(f, 2);
  select array_agg(x.article_fournisseur_id order by l."position") into a
    from public.lignes_facture_lues l join public.lignes_facture_articles x on x.ligne_id = l.id and x.archive_le is null where l.facture_id = f and l.archive_le is null;
  perform pg_temp.egal(cardinality(a), 3, 'CK préparation : les trois lignes sont reliées à leur article');
  for i in 1..3 loop
    perform pg_temp.egal((pg_temp.carnet_facture(a[i], f) - 'ligne'), '{"lignes": 1, "quantite": 1, "sur_lignes_en_vigueur": true}'::jsonb, 'CK avant : le carnet porte la ligne ' || i);
    perform pg_temp.egal(pg_temp.ecarts_article(a[i]), 0, 'CK avant : aucun écart pour l''article ' || i);
  end loop;
  -- (1) Le mélange : lignes 1 et 3 relues « 2 à 50 € », la ligne 2 gardée. Aucun carnet refait sous le rôle de lecture.
  r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg('K1', 2, 50), pg_temp.lg('K2'), pg_temp.lg('K3', 2, 50)));
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees', r ->> 'liens_reportes', r ->> 'sans_article'], array[null, '2', '2', '0'], 'CK (1) : mélange fait, liens reportés par la clé');
  perform pg_temp.egal(array[pg_temp.ecarts_article(a[1], 'en_trop'), pg_temp.ecarts_article(a[1], 'manque'), pg_temp.ecarts_article(a[3], 'en_trop'), pg_temp.ecarts_article(a[3], 'manque')],
    array[1, 1, 1, 1], 'CK (1) : avant relier, l''écart se voit pour les articles des lignes REMPLACÉES');
  perform pg_temp.egal(pg_temp.ecarts_article(a[2]), 0, 'CK (1) : aucun écart pour l''article de la ligne GARDÉE (rien n''a bougé pour elle)');
  -- (2) relier (seconde transaction du serveur) : écarts = 0 partout ; chaque carnet porte la bonne ligne.
  r := pg_temp.relier(f);
  perform pg_temp.egal(array[(r ->> 'reliees')::int::text, r ->> 'carnets_refaits'], array['0', 'true'], 'CK (2) : rien à relier, carnets refaits');
  for i in 1..3 loop
    perform pg_temp.egal(pg_temp.ecarts_article(a[i]), 0, 'CK (2) : après relier, écarts = 0 pour l''article ' || i);
  end loop;
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts), 0, 'CK (2) : v_carnets_hausses_ecarts = 0 dans tout l''espace');
  perform pg_temp.egal(pg_temp.carnet_facture(a[2], f), jsonb_build_object('lignes', 1, 'quantite', 1, 'sur_lignes_en_vigueur', true, 'ligne', l2::text), 'CK (2) : le carnet de l''article gardé porte toujours LA MÊME ligne');
  perform pg_temp.egal((pg_temp.carnet_facture(a[1], f) - 'ligne'), '{"lignes": 1, "quantite": 2, "sur_lignes_en_vigueur": true}'::jsonb, 'CK (2) : le carnet de l''article 1 porte la NOUVELLE ligne (quantité 2)');
  perform pg_temp.egal((pg_temp.carnet_facture(a[3], f) - 'ligne'), '{"lignes": 1, "quantite": 2, "sur_lignes_en_vigueur": true}'::jsonb, 'CK (2) : le carnet de l''article 3 porte la NOUVELLE ligne (quantité 2)');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles x where x.ligne_id = l2 and x.archive_le is null and x.article_fournisseur_id = a[2]), 1, 'CK (2) : le lien d''article de la ligne gardée n''a pas changé');
  -- (3) Un refus (ligne touchée introuvable) ne touche à aucun carnet.
  r := pg_temp.rr(f, jsonb_build_array(pg_temp.lg('K1', 1, 110), pg_temp.lg('K2', 1, 90), pg_temp.lg('K3')));
  perform pg_temp.egal(r ->> 'precision', 'montant', 'CK (3) : refus « montant »');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts), 0, 'CK (3) : après un refus, écarts = 0 (rien n''a bougé)');
end $$;

-- ------------------------------------------------------------------ Sans geste : le comportement de 140 (toutes les lignes remplacées, journal à la forme de 140)
do $$
declare f uuid; r jsonb;
begin
  f := pg_temp.fa('SANS');
  r := pg_temp.rr(f, pg_temp.relues());
  perform pg_temp.egal(array[r ->> 'refus', r ->> 'archivees', r ->> 'posees', jsonb_array_length(r -> 'gardees')::text], array[null, '3', '3', '0'], 'sans geste : les trois lignes sont remplacées, comme dans 140');
  perform pg_temp.egal((select j.apres ? 'lignes_gardees' from public.journal_modifications j where j.table_nom = 'lignes_facture' and j.enregistrement_id = f and j.apres ->> 'quoi' = 'relue par le code'
                         order by j.id desc limit 1), false, 'sans geste : le journal garde la forme de 140');
end $$;

-- ------------------------------------------------------------------ Le script de comptage se joue sans erreur pour l'espace A (lecture seule, annulée)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/141-comptage.sql

-- ------------------------------------------------------------------ Le retour arrière, puis 141 rejouée, dans une transaction ANNULÉE
reset role;
select pg_temp.entrer('espace-a', 'migration');
begin;
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql   -- 225 lit les choix et les catégories : son retour arrière se joue avant
\ir ../scripts/222-revenir.sql   -- 222 protège les choix « BL » : son retour arrière se joue avant
\ir ../scripts/141-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.ligne_lue_touchee(uuid)') is null, true, 'retour arrière : ligne_lue_touchee est retirée');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.lignes_lues_affectees_garde()'::regprocedure), '141') = 0, true, 'retour arrière : la garde est celle de 100');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.relecture_code_remplacer_lignes(uuid, jsonb, text)'::regprocedure), '141') = 0, true, 'retour arrière : la fonction est celle de 140');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.relecture_code_remplacer_lignes(uuid, jsonb, text)', 'execute')
                       and not has_function_privilege('porte', 'public.relecture_code_remplacer_lignes(uuid, jsonb, text)', 'execute'), true, 'retour arrière : les droits de 140');
end $$;
select pg_temp.devant('espace-a');
do $$
declare f uuid;
begin
  -- Après le retour arrière : une réponse de ligne refuse de nouveau toute la facture (140).
  f := pg_temp.fa('RETOUR');
  perform pg_temp.affecter_ligne(f, 2);
  perform pg_temp.egal(pg_temp.rr(f, pg_temp.relues()) ->> 'refus', 'geste_sur_ligne', 'retour arrière : une réponse de ligne refuse toute la facture, comme dans 140');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'lignes_facture' and j.apres ? 'lignes_gardees') >= 4, true,
    'retour arrière : les traces du journal restent');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir aides.inc
select pg_temp.devant('espace-a');
do $$
begin
  perform pg_temp.egal((pg_temp.remplacer(pg_temp.id('RETOUR'), pg_temp.relues()) ->> 'archivees')::int, 2, 'réinstallation : le mélange passe de nouveau (le scan relu était déjà là)');
end $$;
rollback;
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.ligne_lue_touchee(uuid)') is not null, true, 'après l''annulation : 141 est toujours installée');
end $$;
