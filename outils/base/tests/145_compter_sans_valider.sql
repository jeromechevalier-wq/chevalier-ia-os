-- 145 : COMPTER SANS VALIDER (migration 145, brief « Plus de validation ; d'abord les contrôles, ensuite les assignations », PR 1). Données INVENTÉES seulement (espaces espace-a
-- et espace-b, « Fournisseur C », adresses en exemple.test). Exemples à 100 €. Chaque message commence par le numéro du critère du brief (C1 à C14).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
-- Une base neuve naît allumée depuis 180 : on repart de l'état que 145 seule laisse (C14 prouve plus bas que 145 le crée éteint).
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- C14 (début) : la migration se rejoue (second passage sans erreur), après 007 qui redonne des droits à tous les rôles (145 doit les reprendre : C9).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir aides.inc

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p145 (nom text primary key, id uuid);
grant select, insert, update on p145 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p145 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p145 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int default 0) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7145001' else '7145002' end)
$$;
-- L'interrupteur, comme l'orchestrateur l'allume (par le propriétaire des objets), puis retour au rôle d'avant.
create or replace function pg_temp.interrupteur(p_allume boolean) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select %s $f$', case when p_allume then 'true' else 'false' end);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
-- fa(nom, numéro, avec SIREN lu, IBAN, désignation de la ligne) : une facture de 100 € « à traiter » lue par le robot (une ligne de 100 €).
create or replace function pg_temp.fa(p_nom text, p_numero text default null, p_siren boolean default true, p_iban text default null, p_designation text default 'Ciment') returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur C', coalesce(p_numero, p_nom), current_date - 3, 100, 20, 120,
          jsonb_build_object('numero', coalesce(p_numero, p_nom), 'lignes_lues', jsonb_build_array(100),
                             'bons', jsonb_build_array(jsonb_build_object('numero', 'BL-1', 'premiere_ligne', 1, 'derniere_ligne', 1)))
          || case when p_siren then jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) else '{}'::jsonb end
          || case when p_iban is null then '{}'::jsonb else jsonb_build_object('iban', p_iban) end)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-' || p_nom, 'designation', p_designation, 'quantite', 2, 'unite', 'sac',
                                                                                     'prix_unitaire_ht', 50, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.compter(p_f uuid, p_ag uuid) returns jsonb language sql as $$
  select public.factures_compter(p_f, p_ag, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select f.statut::text from public.factures f where f.id = p_f $$;
create or replace function pg_temp.nb_dec(p_f uuid) returns integer language sql as $$ select count(*)::int from public.factures_decisions d where d.facture_id = p_f $$;
create or replace function pg_temp.nb_aff(p_f uuid) returns integer language sql as $$ select count(*)::int from public.affectations_achats a where a.facture_id = p_f $$;
create or replace function pg_temp.dans_prix(p_f uuid) returns integer language sql as $$ select count(*)::int from public.v_td_prix_lignes v where v.facture_id = p_f $$;
create or replace function pg_temp.budget(p_ch uuid) returns text language sql as $$
  select engage_ht::numeric(12,2) || '/' || en_attente_ht::numeric(12,2) from public.v_budget_chantiers where chantier_id = p_ch
$$;
create or replace function pg_temp.lig(p_facture uuid) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.position = 1 and l.archive_le is null
$$;
create or replace function pg_temp.ordre(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_q and e.niveau = p_niveau
     and e.bon_numero is not distinct from p_bon and e.ligne_id is not distinct from p_ligne
$$;
-- aff(...) : affecter comme l'écran (ordre_vu et chantier_id_vu lus juste avant), au nom de la personne de la session.
create or replace function pg_temp.aff(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid, p_reponse text, p_ch uuid default null, p_cat text default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, p_q, p_niveau, p_bon, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, null,
                                 pg_temp.ordre(p_f, p_q, p_niveau, p_bon, p_ligne), (select i.chantier_id from public.factures_identite i where i.id = p_f),
                                 current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.aff_sql(p_f uuid, p_q text, p_niveau text, p_bon text, p_ligne uuid, p_reponse text, p_ch uuid default null, p_cat text default null) returns text language sql as $$
  select format('select pg_temp.aff(%L, %L, %L, %L, %L, %L, %L, %L)', p_f, p_q, p_niveau, p_bon, p_ligne, p_reponse, p_ch, p_cat)
$$;
-- Une case vue à l'écran (comme le test R1), pour « Aucun BL ».
create or replace function pg_temp.c(p_f uuid, p_case text, p_valeur text) returns jsonb language sql as $$
  select jsonb_build_object('case_code', p_case, 'valeur', p_valeur, 'valeur_affichee', x.valeur_courante, 'proposition_attendue', x.valeur_proposee, 'pause_attendue', x.pause_raison)
    from public.factures_cases_ia x where x.facture_id = p_f and x.case_code = p_case
$$;
create or replace function pg_temp.valider(p_f uuid, p_case text, p_valeur text) returns jsonb language sql as $$
  select public.valider_cases_ia(p_f, jsonb_build_array(pg_temp.c(p_f, p_case, p_valeur)))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- Le module BL actif (comme le test R1) : les factures arrivées ensuite ont la case « bl ».
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;

-- ------------------------------------------------------------------ Mise en place : deux espaces (fournisseur, agences, chantiers)
set role porte;
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren_espace();
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, 0), null, 'Fournisseur C', 'Agence C', 'Ville', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('AG', x.agence_id);
    perform pg_temp.garder('FO', x.entreprise_id);
    perform pg_temp.garder('AG2', public.ajouter_agence(x.entreprise_id, pg_temp.siret(v_s, 2), 'Agence C2', 'Ville 2', current_setting('app.utilisateur')));
    perform pg_temp.garder('AG3', public.ajouter_agence(x.entreprise_id, pg_temp.siret(v_s, 4), 'Agence C3', 'Ville 3', current_setting('app.utilisateur')));
    perform pg_temp.garder('AG4', public.ajouter_agence(x.entreprise_id, pg_temp.siret(v_s, 6), 'Agence C4', 'Ville 4', current_setting('app.utilisateur')));
    perform pg_temp.garder('X', public.creer_chantier('Chantier X ' || e, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Y', public.creer_chantier('Chantier Y ' || e, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ C1 : interrupteur ÉTEINT (l'état de l'installation) : rien ne change
do $$
declare f uuid := pg_temp.fa('C1-a'); g uuid := pg_temp.fa('C1-b'); h uuid := pg_temp.fa('C1-c'); n integer;
begin
  perform pg_temp.egal(public.sans_validation_actif(), false, 'C1 : l''interrupteur est éteint à l''installation');
  n := (select count(*) from public.factures_decisions);
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')), jsonb_build_object('comptee', false, 'deja', false, 'raison', 'pas_allume'), 'C1 : éteint : factures_compter rend pas_allume');
  perform pg_temp.egal(pg_temp.statut(f) || '/' || ((select count(*) from public.factures_decisions) - n), 'a_valider/0', 'C1 : rien n''est écrit');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = f and j.apres ->> 'quoi' = 'comptage'), 0, 'C1 : aucune ligne de journal');
  -- L'ancien geste marche comme avant : accepter, rouvrir, affecter une facture « à traiter ».
  perform public.decider_facture(g, 'accepter', pg_temp.id('AG'), null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.statut(g), 'acceptee', 'C1 : decider_facture accepte comme avant');
  perform public.rouvrir_facture(g, 'Erreur de saisie', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.statut(g), 'a_valider', 'C1 : rouvrir_facture rouvre comme avant');
  perform pg_temp.egal(public.assignations_ouvertes(h), true, 'C1 : éteint : les assignations sont ouvertes pour toute facture');
  perform pg_temp.egal(pg_temp.aff(h, 'ou', 'facture', null, null, 'chantier', pg_temp.id('X')) ->> 'resultat', 'ecrit', 'C1 / C12 : éteint : affecter_facture marche sur une facture « à traiter »');
  perform pg_temp.egal(pg_temp.aff(h, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux') ->> 'resultat', 'ecrit', 'C1 / C12 : éteint : la catégorie aussi');
  perform pg_temp.egal((select comptee::text || '/' || assignations_ouvertes::text || '/' || coalesce(comptee_par, '-') from public.v_factures_comptage where facture_id = h), 'false/true/-', 'C1 : la vue : pas comptée, assignations ouvertes');
end $$;

-- ------------------------------------------------------------------ C2, C3, C4 : interrupteur ALLUMÉ : une facture de 100 € compte, une seule fois
select pg_temp.interrupteur(true);
do $$
declare f uuid := pg_temp.fa('C2'); r jsonb; d record; x uuid := pg_temp.id('X');
begin
  -- Un chantier déjà posé sur la facture « à traiter » (cadre « Chantier ») : ses 100 € sont « en attente ».
  update public.factures set chantier_id = x where id = f;
  perform pg_temp.egal(pg_temp.dans_prix(f), 0, 'C3 : avant : la facture n''est pas dans les lignes de prix');
  perform pg_temp.egal(pg_temp.budget(x), '0.00/200.00', 'C3 : avant : rien d''engagé ; en attente : les 100 € de C1-c et les 100 € de C2');
  r := pg_temp.compter(f, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'deja') || '/' || coalesce(r ->> 'raison', '-'), 'true/false/-', 'C2 : la facture est comptée');
  perform pg_temp.egal(pg_temp.statut(f), 'acceptee', 'C2 : statut interne acceptee');
  perform pg_temp.egal(pg_temp.nb_dec(f), 1, 'C2 : UNE ligne de décision');
  select * into d from public.factures_decisions where facture_id = f;
  perform pg_temp.egal(d.decision || '/' || d.acceptee_malgre_alerte::text || '/' || coalesce(d.motif_acceptation, '-') || '/' || coalesce(d.alertes_a_la_decision::text, '-') || '/' || d.decide_par,
    'accepter/false/-/-/alice@exemple.test', 'C2 : décision « accepter » sans alerte ni motif, par la personne');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture l join public.articles_fournisseur a on a.id = l.article_fournisseur_id
                         where l.facture_id = f and a.fournisseur_id = pg_temp.id('FO')), 1, 'C2 : la ligne est liée à un article du fournisseur de l''agence');
  perform pg_temp.egal((select i.etablissement_id from public.factures_identite i where i.id = f), pg_temp.id('AG'), 'C2 : l''agence choisie est posée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = f and j.action = 'modification'
                          and j.apres ->> 'quoi' = 'comptage' and j.apres ->> 'origine' = 'agence' and (j.apres ->> 'decision_id')::uuid = d.id and j.qui = 'alice@exemple.test'), 1,
    'C2 : UNE ligne « comptage » au journal, qui porte l''identifiant de la décision');
  perform pg_temp.egal((r ->> 'decision_id')::uuid, d.id, 'C2 : la réponse porte l''identifiant de la décision');
  -- C3 : elle compte dans les prix et dans l'engagé du chantier.
  perform pg_temp.egal(pg_temp.dans_prix(f), 1, 'C3 : la facture est dans v_td_prix_lignes');
  perform pg_temp.egal(pg_temp.budget(x), '100.00/100.00', 'C3 : 100 € passent de « en attente » à « engagé »');
  perform pg_temp.egal((select comptee::text || '/' || assignations_ouvertes::text || '/' || comptee_par || '/' || (comptee_le = d.decide_le)::text from public.v_factures_comptage where facture_id = f),
    'true/true/alice@exemple.test/true', 'C2 : la vue : comptée, par qui, depuis quand');
  -- C4 : deuxième appel : déjà, rien de plus, même avec une autre agence.
  r := pg_temp.compter(f, pg_temp.id('AG2'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'deja') || '/' || coalesce(r ->> 'raison', '-'), 'true/true/-', 'C4 : deuxième appel : déjà comptée');
  perform pg_temp.egal(pg_temp.nb_dec(f), 1, 'C4 : aucune ligne de décision de plus');
  perform pg_temp.egal((select i.etablissement_id from public.factures_identite i where i.id = f), pg_temp.id('AG'), 'C4 : l''agence n''a pas changé');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = f and j.apres ->> 'quoi' = 'comptage'), 1, 'C4 : aucune ligne de journal de plus');
end $$;

-- ------------------------------------------------------------------ C5 : même numéro qu'une autre facture du fournisseur : refus nommé, rien d'écrit, aucune erreur brute
do $$
declare f uuid := pg_temp.fa('C5-a', 'D-1'); g uuid := pg_temp.fa('C5-b', 'D-1', false); r jsonb;
begin
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'C5 : la première facture « D-1 » compte');
  r := pg_temp.compter(g, pg_temp.id('AG'));   -- lue sans SIREN : le doublon n'apparaît qu'au comptage (le fournisseur est posé)
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/doublon_meme_numero', 'C5 : refus nommé doublon_meme_numero (aucune erreur 23505)');
  perform pg_temp.egal(pg_temp.statut(g) || '/' || pg_temp.nb_dec(g) || '/' || coalesce((select i.etablissement_id::text from public.factures_identite i where i.id = g), '-'), 'a_valider/0/-', 'C5 : rien d''écrit');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = g and j.apres ->> 'quoi' = 'comptage'), 0, 'C5 : aucune ligne de journal');
end $$;

-- ------------------------------------------------------------------ A21 (brief « Comparer les deux factures », question 2) : « Les deux comptent » sur le cas de l'alerte de la fiche
-- « une facture de ce fournisseur porte déjà ce numéro » (vue v_factures_doublons_possibles, 074) : le numéro a été CORRIGÉ sur celui d'une autre facture ; la fiche garde son
-- ancienne clé (143). Les deux clés restent différentes : la base laisse compter les deux, sans contourner aucun index (aucune règle nouvelle, aucune migration).
do $$
declare f uuid := pg_temp.fa('A21-a', 'N-21'); g uuid := pg_temp.fa('A21-b', 'N-22'); r jsonb;
begin
  r := public.corriger_champ(g, 'numero', 'N-21');
  perform pg_temp.egal((r ->> 'autre_facture_id')::uuid, f, 'A21 : numéro corrigé sur celui d''une autre facture : la réponse nomme l''autre');
  perform pg_temp.egal((select autre_facture_id from public.v_factures_doublons_possibles where facture_id = g), f, 'A21 : l''alerte de la fiche voit le doublon (vue de 074)');
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'A21 : la première facture compte');
  r := pg_temp.compter(g, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || coalesce(r ->> 'raison', '-'), 'true/-', 'A21 : « Les deux comptent » : la seconde compte aussi (clés différentes, aucun index contourné)');
  perform pg_temp.egal(pg_temp.statut(f) || '/' || pg_temp.statut(g), 'acceptee/acceptee', 'A21 : les deux factures comptent');
end $$;

-- ------------------------------------------------------------------ AE-21 et AE-22 (Acquitter 2, 22/12/2026) : un doublon acquitté, côté base. Le serveur décide que le point est passé
-- (controles.js) ; ici : les DEUX factures comptent quand elles n'ont pas le même numéro ; un acquittement glissé sur un doublon de même numéro ne contourne jamais l'index (refus nommé, pas de 23505).
do $$
declare f uuid := pg_temp.fa('AE21-a', 'E-211'); g uuid := pg_temp.fa('AE21-b', 'E-212'); ch uuid;
begin
  insert into public.chantiers (nom, statut) values ('Chantier AE21', 'en_cours') returning id into ch;
  perform public.factures_acquitter_point(g, 'doublon', 'alerte', 'Doublon possible : même TTC et même date que le n° sans numéro', f);
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'AE-21 : la première facture compte');
  perform pg_temp.egal(pg_temp.compter(g, pg_temp.id('AG')) ->> 'comptee', 'true', 'AE-21 : la seconde, doublon acquitté, compte aussi');
  perform pg_temp.egal(pg_temp.dans_prix(f) + pg_temp.dans_prix(g), 2, 'AE-21 : v_td_prix_lignes porte les deux factures');
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', ch);
  perform pg_temp.aff(g, 'ou', 'facture', null, null, 'chantier', ch);
  perform pg_temp.egal(split_part(pg_temp.budget(ch), '/', 1), '200.00', 'AE-21 : l''engagé du chantier : 100 + 100 = 200');
end $$;
do $$
declare f uuid := pg_temp.fa('AE22-a', 'E-220'); g uuid := pg_temp.fa('AE22-b', 'E-220', false); r jsonb;
begin
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'AE-22 : la première facture compte');
  r := pg_temp.compter(g, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/doublon_meme_numero', 'AE-22 : même numéro, sans acquittement : refus nommé');
  perform public.factures_acquitter_point(g, 'doublon', 'anomalie', 'N° E-220 déjà porté par une facture qui compte', f);
  r := pg_temp.compter(g, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/doublon_meme_numero', 'AE-22 : avec un acquittement glissé en base : le même refus nommé, jamais une erreur 23505');
  perform pg_temp.egal(pg_temp.statut(g) || '/' || pg_temp.nb_dec(g), 'a_valider/0', 'AE-22 : rien d''écrit');
end $$;

-- ------------------------------------------------------------------ C6 : IBAN déclaré faux ailleurs : il faut un acquittement EN VIGUEUR du point « iban »
do $$
declare f uuid := pg_temp.fa('C6-a', null, true, 'FR7630006000011234567890189'); g uuid := pg_temp.fa('C6-b', null, true, 'FR7630006000011234567890189');
begin
  perform pg_temp.garder('FO-AUTRE', (select a.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7145009'), 0), null, 'Fournisseur Autre',
    'Agence Autre', 'Ville', current_setting('app.utilisateur')) a));
end $$;
reset role;
do $$
begin
  perform set_config('app.espace_id', 'espace-a', false);
  insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par)
  select fo.id, fo.siren, 'FR7630006000011234567890189', 'IBAN d''un autre fournisseur', 'alice@exemple.test'
    from public.fournisseurs fo where fo.id = (select id from p145 where nom = 'espace-a/FO-AUTRE');
end $$;
set role porte;
do $$
declare f uuid := pg_temp.id('C6-a'); g uuid := pg_temp.id('C6-b'); r jsonb;
begin
  r := pg_temp.compter(f, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/iban_faux_ailleurs_non_acquitte', 'C6 : IBAN déclaré faux ailleurs, pas d''acquittement : refus');
  perform pg_temp.egal(pg_temp.statut(f) || '/' || pg_temp.nb_dec(f), 'a_valider/0', 'C6 : rien d''écrit');
  perform public.factures_acquitter_point(f, 'iban', 'anomalie', 'IBAN déclaré faux pour un autre fournisseur');
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'C6 : avec un acquittement en vigueur du point « iban » : comptée');
  -- Un acquittement ANNULÉ ne vaut rien.
  perform public.factures_acquitter_point(g, 'iban', 'anomalie', 'IBAN déclaré faux pour un autre fournisseur');
  perform public.factures_annuler_acquittement(g, 'iban');
  r := pg_temp.compter(g, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/iban_faux_ailleurs_non_acquitte', 'C6 : acquittement annulé : refus');
  -- Un acquittement d'un AUTRE point ne vaut rien non plus.
  perform public.factures_acquitter_point(g, 'totaux', 'alerte', 'Totaux à vérifier');
  perform pg_temp.egal(pg_temp.compter(g, pg_temp.id('AG')) ->> 'raison', 'iban_faux_ailleurs_non_acquitte', 'C6 : un autre point acquitté ne suffit pas');
end $$;

-- ------------------------------------------------------------------ C7 : chaque refus nommé
do $$
declare f uuid := pg_temp.fa('C7-rejetee'); g uuid := pg_temp.fa('C7-agences'); h uuid := pg_temp.fa('C7-fusion'); k uuid := pg_temp.fa('C7-sans-nom', null, true, null, '–');
  v uuid := pg_temp.fa('C7-voies'); b uuid; r jsonb;
begin
  perform public.rejeter_facture(f, 'erreur', 'Envoyée par erreur', null, 'a_valider', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'raison', 'facture_rejetee', 'C7 : une facture rejetée ne compte pas');
  perform pg_temp.egal(pg_temp.compter(g, null) ->> 'raison', 'agence_a_choisir', 'C7 : agence vide : agence_a_choisir');
  perform pg_temp.egal(pg_temp.compter(g, gen_random_uuid()) ->> 'raison', 'agence_introuvable', 'C7 : agence inconnue : agence_introuvable (jamais une agence devinée)');
  perform pg_temp.egal(pg_temp.compter(gen_random_uuid(), pg_temp.id('AG')) ->> 'raison', 'facture_introuvable', 'C7 : facture inconnue : facture_introuvable');
  perform public.desactiver_agence(pg_temp.id('AG2'), current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.compter(g, pg_temp.id('AG2')) ->> 'raison', 'agence_inactive', 'C7 : agence désactivée : agence_inactive');
  perform pg_temp.egal(pg_temp.statut(g) || '/' || pg_temp.nb_dec(g) || '/' || coalesce((select i.etablissement_id::text from public.factures_identite i where i.id = g), '-'), 'a_valider/0/-', 'C7 : un refus n''écrit rien');
  -- Agence fusionnée : la cible est prise.
  perform public.fusionner_agence(pg_temp.id('AG3'), pg_temp.id('AG4'), current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.compter(h, pg_temp.id('AG3')) ->> 'comptee', 'true', 'C7 : agence fusionnée : la facture compte');
  perform pg_temp.egal((select i.etablissement_id from public.factures_identite i where i.id = h), pg_temp.id('AG4'), 'C7 : agence fusionnée : c''est la cible qui est posée');
  -- Une ligne sans désignation : refus nommé du rattachement, rien d'écrit.
  r := pg_temp.compter(k, pg_temp.id('AG'));
  perform pg_temp.egal((r ->> 'comptee') || '/' || (r ->> 'raison'), 'false/ligne_sans_designation', 'C7 : ligne sans désignation : refus nommé');
  perform pg_temp.egal(pg_temp.statut(k) || '/' || pg_temp.nb_dec(k), 'a_valider/0', 'C7 : ligne sans désignation : rien d''écrit');
  -- Les voies : n8n, le robot de lecture, la routine, sans personne, une autre personne glissée dans l'appel.
  perform pg_temp.devant('espace-a', 'n8n', 'n8n');
  perform pg_temp.egal(pg_temp.compter(v, pg_temp.id('AG')) ->> 'raison', 'voie_refusee', 'C7 : n8n : voie_refusee');
  perform pg_temp.devant('espace-a', 'robot:lecture', 'robot:lecture');
  perform pg_temp.egal(pg_temp.compter(v, pg_temp.id('AG')) ->> 'raison', 'voie_refusee', 'C7 : robot de lecture : voie_refusee');
  perform pg_temp.devant('espace-a', 'robot:routine', 'robot:routine');
  perform pg_temp.egal(pg_temp.compter(v, pg_temp.id('AG')) ->> 'raison', 'voie_refusee', 'C7 : robot:routine : voie_refusee (la voie de la routine n''est pas ouverte par cette PR)');
  perform pg_temp.devant('espace-a', 'robot:routine', 'ecran');
  perform pg_temp.egal(pg_temp.compter(v, pg_temp.id('AG')) ->> 'raison', 'personne_obligatoire', 'C7 : la routine par la voie de l''écran : pas une personne');
  perform pg_temp.devant('espace-a', '', 'ecran');
  perform pg_temp.egal(public.factures_compter(v, pg_temp.id('AG'), null) ->> 'raison', 'personne_obligatoire', 'C7 : appel sans personne');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(public.factures_compter(v, pg_temp.id('AG'), 'intrus@exemple.test') ->> 'raison', 'personne_obligatoire', 'C7 : une autre personne glissée dans l''appel est refusée');
  perform pg_temp.egal(pg_temp.statut(v) || '/' || pg_temp.nb_dec(v), 'a_valider/0', 'C7 : aucune voie refusée n''a rien écrit');
  -- Une facture d'un autre espace est invisible.
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  b := pg_temp.fa('C7-b');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.compter(b, pg_temp.id('AG')) ->> 'raison', 'facture_introuvable', 'C7 : une facture d''un autre espace est introuvable');
  -- Les voies des assistants d'une personne comptent.
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.egal(pg_temp.compter(v, pg_temp.id('AG')) ->> 'comptee', 'true', 'C7 : une personne par son assistant : comptée');
  perform pg_temp.egal((select d.par_ou from public.factures_decisions d where d.facture_id = v), 'assistant:claude', 'C7 : « par où » posé par la base');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
end $$;

-- ------------------------------------------------------------------ C12, C13 : la règle d'ordre (allumé), et ce qui doit passer
do $$
declare f uuid := pg_temp.fa('C12'); l uuid; x uuid := pg_temp.id('X'); n integer; nv integer;
begin
  l := pg_temp.lig(f);
  perform public.assurer_cases_facture(f, 'arrivee');
  n := pg_temp.nb_aff(f);
  nv := (select count(*) from public.validations_ia);
  perform pg_temp.egal(public.assignations_ouvertes(f), false, 'C12 : allumé : les assignations d''une facture « à traiter » sont fermées');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'facture', null, null, 'chantier', x)), 'controles_d_abord', 'C12 : « Où », toute la facture : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'facture', null, null, 'stock')), 'controles_d_abord', 'C12 : « Où », Stock : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'facture', null, null, 'aucun')), 'controles_d_abord', 'C12 : « Où », aucun chantier : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'bon', 'BL-1', null, 'chantier', x)), 'controles_d_abord', 'C12 : « Où », un bon : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'ou', 'ligne', null, l, 'chantier', x)), 'controles_d_abord', 'C12 : « Où », une ligne : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux')), 'controles_d_abord', 'C12 : « Quoi », toute la facture : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'quoi', 'bon', 'BL-1', null, 'categorie', null, 'materiaux')), 'controles_d_abord', 'C12 : « Quoi », un bon : refus');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(f, 'quoi', 'ligne', null, l, 'categorie', null, 'materiaux')), 'controles_d_abord', 'C12 : « Quoi », une ligne : refus');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'chantier', %L)$q$, f, x)), 'controles_d_abord', 'C12 : la case « chantier » (elle passe par affecter_facture) : refus');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'bl', 'aucun')$q$, f)), 'controles_d_abord', 'C12 : « Aucun BL » par valider_cases_ia : même refus');
  perform pg_temp.egal(pg_temp.nb_aff(f) - n, 0, 'C12 : rien d''écrit dans les affectations');
  perform pg_temp.egal(((select count(*) from public.validations_ia) - nv)::int, 0, 'C12 : rien d''écrit dans les validations');
  -- La facture compte : tout est permis.
  perform pg_temp.egal(pg_temp.compter(f, pg_temp.id('AG')) ->> 'comptee', 'true', 'C12 : la facture compte');
  perform pg_temp.egal(public.assignations_ouvertes(f), true, 'C12 : comptée : assignations ouvertes');
  perform pg_temp.egal(pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', x) ->> 'resultat', 'ecrit', 'C12 : comptée : « Où », toute la facture');
  perform pg_temp.egal(pg_temp.aff(f, 'ou', 'bon', 'BL-1', null, 'stock') ->> 'resultat', 'ecrit', 'C12 : comptée : « Où », un bon');
  perform pg_temp.egal(pg_temp.aff(f, 'ou', 'ligne', null, l, 'chantier', pg_temp.id('Y')) ->> 'resultat', 'ecrit', 'C12 : comptée : « Où », une ligne');
  perform pg_temp.egal(pg_temp.aff(f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux') ->> 'resultat', 'ecrit', 'C12 : comptée : « Quoi », toute la facture');
  perform pg_temp.egal(pg_temp.aff(f, 'quoi', 'bon', 'BL-1', null, 'categorie', null, 'outils') ->> 'resultat', 'ecrit', 'C12 : comptée : « Quoi », un bon');
  perform pg_temp.egal(pg_temp.aff(f, 'quoi', 'ligne', null, l, 'categorie', null, 'materiaux') ->> 'resultat', 'ecrit', 'C12 : comptée : « Quoi », une ligne');
  perform pg_temp.egal(pg_temp.valider(f, 'bl', 'aucun') ->> 'validees', '1', 'C12 : comptée : « Aucun BL »');
end $$;

do $$
declare f uuid := pg_temp.fa('C13'); h uuid := pg_temp.id('C1-c'); n integer; v_role text := current_user;
begin
  -- Facture « à traiter » (elle n'a jamais passé ses contrôles), interrupteur allumé.
  perform pg_temp.egal(public.assurer_cases_facture(f, 'arrivee'), 3, 'C13 : assurer_cases_facture pose ses propositions (agence, chantier, bl)');
  -- La copie du cadre « Chantier » : C1-c a été rangée par une personne AVANT l'allumage (ordre libre d'avant) ; changer son chantier par l'ancien chemin recopie la réponse.
  n := (select count(*) from public.affectations_achats a where a.facture_id = h and a.origine = 'cadre_chantier');
  update public.factures set chantier_id = pg_temp.id('Y') where id = h;
  perform pg_temp.egal((select count(*)::int from public.affectations_achats a where a.facture_id = h and a.origine = 'cadre_chantier') - n, 1, 'C13 : une ligne cadre_chantier du miroir passe');
  perform pg_temp.egal(pg_temp.nb_aff(h), 3, 'C13 : les rangements d''avant l''allumage sont restés (rien n''est retiré tout seul)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.aff_sql(h, 'ou', 'facture', null, null, 'stock')), 'controles_d_abord', 'C13 : mais une personne ne peut plus en ajouter avant les contrôles');
  -- Une validation automatique (voie du robot des règles) passe, même pour la case « bl ».
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'bl', 'facture', f::text, 'aucun', 'auto', 'lecture');
  insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, 'aucun', 'ia_auto' from public.propositions_ia where objet_cle = f::text and case_code = 'bl' order by ordre desc limit 1;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal((select count(*)::int from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p.objet_cle = f::text and v.origine = 'ia_auto'), 1, 'C13 : une validation ia_auto passe');
  -- La lecture écrit un scan et des lignes.
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  update public.factures set extraction = extraction || jsonb_build_object('relu', true) where id = f;
  perform public.remplacer_lignes_facture(f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-C13', 'designation', 'Ciment relu', 'quantite', 2, 'unite', 'sac',
                                                                                   'prix_unitaire_ht', 50, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*)::int from public.factures_scans s where s.facture_id = f), 2, 'C13 : la lecture écrit un scan de plus');
  perform pg_temp.egal((select l.designation from public.lignes_facture l where l.facture_id = f), 'Ciment relu', 'C13 : la lecture écrit ses lignes');
  perform pg_temp.egal(pg_temp.statut(f), 'a_valider', 'C13 : la facture n''a pas bougé');
end $$;

-- Le module BL revient à son état d'origine (éteint) : les tests suivants retrouvent la base comme avant.
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ C8 : comptée par le logiciel puis REJETÉE par une personne
do $$
declare f uuid := pg_temp.fa('C8'); y uuid := pg_temp.id('Y'); v_avant text;
begin
  update public.factures set chantier_id = y where id = f;
  perform pg_temp.compter(f, pg_temp.id('AG'));
  perform pg_temp.aff(f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux');
  v_avant := pg_temp.budget(y);
  perform pg_temp.egal(pg_temp.dans_prix(f), 1, 'C8 : comptée : dans les prix');
  perform public.rejeter_facture(f, 'erreur', 'Envoyée par erreur', null, 'acceptee', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.statut(f), 'refusee', 'C8 : rejetée : statut refusee');
  perform pg_temp.egal(pg_temp.dans_prix(f), 0, 'C8 : rejetée : plus dans v_td_prix_lignes');
  perform pg_temp.egal(split_part(pg_temp.budget(y), '/', 1)::numeric, split_part(v_avant, '/', 1)::numeric - 100, 'C8 : rejetée : ses 100 € ne sont plus dans l''engagé');
  perform pg_temp.egal(pg_temp.nb_aff(f), 1, 'C8 : ses rangements sont toujours en base');
  perform pg_temp.egal((select count(*)::int from public.v_factures_comptage where facture_id = f), 0, 'C8 : une facture rejetée n''est pas dans la vue du comptage');
end $$;

-- ------------------------------------------------------------------ C10 (décision 4) : une facture comptée le RESTE (corrections, numéro) ; C11 : rejet puis annulation
do $$
declare f uuid := pg_temp.fa('C10'); g uuid := pg_temp.fa('C10-autre', 'N-AUTRE'); x uuid := pg_temp.id('X'); v_avant text; v_d text;
begin
  perform pg_temp.compter(f, pg_temp.id('AG'));
  perform pg_temp.compter(g, pg_temp.id('AG'));
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', x);
  v_avant := pg_temp.budget(x);
  -- Une correction qui casse ses totaux (le TTC ne vaut plus HT + TVA).
  perform public.corriger_champ(f, 'montant_ttc', '999', 'erreur_de_lecture', current_setting('app.utilisateur'));
  -- Un numéro corrigé vers celui d'une autre facture : accepté ou refusé par la base selon les migrations installées (143 le permettra) ; dans les deux cas rien ne bouge.
  v_d := pg_temp.detail_de(format($q$select public.corriger_champ(%L, 'numero', 'N-AUTRE', 'erreur_de_lecture', %L)$q$, f, current_setting('app.utilisateur')));
  raise notice 'C10 : numéro corrigé vers celui d''une autre facture : %', v_d;
  perform pg_temp.egal(pg_temp.statut(f), 'acceptee', 'C10 : toujours comptée');
  perform pg_temp.egal(pg_temp.dans_prix(f), 1, 'C10 : toujours dans v_td_prix_lignes');
  perform pg_temp.egal(pg_temp.budget(x), v_avant, 'C10 : toujours dans l''engagé du chantier');
  perform pg_temp.egal(public.assignations_ouvertes(f), true, 'C10 : assignations toujours ouvertes');
  perform pg_temp.egal(pg_temp.nb_aff(f), 1, 'C10 : affectations intactes');
  perform pg_temp.egal(pg_temp.aff(f, 'quoi', 'facture', null, null, 'categorie', null, 'materiaux') ->> 'resultat', 'ecrit', 'C10 : affecter_facture toujours permis');
  perform pg_temp.egal(pg_temp.nb_dec(f), 1, 'C10 : aucune décision de plus');
end $$;

-- C10 (suite) : une RELECTURE PAR LE CODE (migration 140, si elle est installée) remplace les lignes de la facture comptée : acceptée ou refusée par 140 (ce test ne juge pas 140),
-- dans les deux cas la facture reste comptée, dans les prix et dans l'engagé, ses assignations ouvertes et ses rangements intacts.
do $$
declare f uuid := pg_temp.id('C10'); x uuid := pg_temp.id('X'); v_avant text := pg_temp.budget(x); v_aff integer := pg_temp.nb_aff(f); v_role text := current_user;
        v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r text;
begin
  if to_regprocedure('public.relecture_code_remplacer_lignes(uuid, jsonb, text)') is null then
    raise notice 'C10 : migration 140 absente : la relecture par le code n''est pas jouée';
    return;
  end if;
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  begin
    v_r := public.relecture_code_remplacer_lignes(f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'REF-1', 'designation', 'Ciment relu', 'quantite', 1, 'unite', 'u',
             'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)), 'robot:lecture')::text;
  exception when others then
    get stacked diagnostics v_r = pg_exception_detail;
    v_r := 'refus : ' || coalesce(nullif(v_r, ''), 'sqlstate ' || sqlstate);
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  raise notice 'C10 : relecture par le code d''une facture comptée : %', v_r;
  perform pg_temp.egal(pg_temp.statut(f), 'acceptee', 'C10 : après la relecture par le code, toujours comptée');
  perform pg_temp.egal(pg_temp.dans_prix(f) >= 1, true, 'C10 : après la relecture par le code, toujours dans v_td_prix_lignes');
  perform pg_temp.egal(pg_temp.budget(x), v_avant, 'C10 : après la relecture par le code, toujours dans l''engagé du chantier');
  perform pg_temp.egal(public.assignations_ouvertes(f), true, 'C10 : après la relecture par le code, assignations toujours ouvertes');
  perform pg_temp.egal(pg_temp.nb_aff(f), v_aff, 'C10 : après la relecture par le code, affectations intactes');
  perform pg_temp.egal(pg_temp.nb_dec(f), 1, 'C10 : après la relecture par le code, aucune décision de plus');
end $$;

do $$
declare f uuid := pg_temp.fa('C11-a'); g uuid := pg_temp.id('C6-a'); r jsonb; v_premiere timestamptz; x uuid := pg_temp.id('X');
begin
  -- (a) cas simple : elle redevient comptée ; comptee_le reste la PREMIÈRE date.
  perform pg_temp.compter(f, pg_temp.id('AG'));
  perform pg_temp.aff(f, 'ou', 'facture', null, null, 'chantier', x);
  v_premiere := (select comptee_le from public.v_factures_comptage where facture_id = f);
  perform public.rejeter_facture(f, 'erreur', 'Rejetée par erreur', null, 'acceptee', current_setting('app.utilisateur'));
  perform pg_sleep(0.01);
  r := public.annuler_rejet_facture(f, 'Rejet annulé', current_setting('app.utilisateur'));
  perform pg_temp.egal(r ->> 'retour', 'acceptee', 'C11 a : rejet annulé : elle redevient comptée');
  perform pg_temp.egal(pg_temp.statut(f) || '/' || pg_temp.dans_prix(f), 'acceptee/1', 'C11 a : de nouveau dans les prix');
  perform pg_temp.egal((select comptee_le from public.v_factures_comptage where facture_id = f), v_premiere, 'C11 a : comptee_le reste la PREMIÈRE date');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions d where d.facture_id = f and d.decision = 'accepter'), 2, 'C11 a : deux décisions « accepter » au journal (la première fait la date)');
  perform pg_temp.egal(pg_temp.nb_aff(f), 1, 'C11 a : rangements intacts');
  -- (b) IBAN déclaré faux ailleurs et acquitté (C6-a) : l'annulation du rejet ne lit que les alertes de l'ancienne acceptation : elle rend « à traiter » ; factures_compter recompte.
  perform pg_temp.aff(g, 'ou', 'facture', null, null, 'chantier', x);
  perform public.rejeter_facture(g, 'erreur', 'Rejetée par erreur', null, 'acceptee', current_setting('app.utilisateur'));
  r := public.annuler_rejet_facture(g, 'Rejet annulé', current_setting('app.utilisateur'));
  perform pg_temp.egal((r ->> 'retour') || '/' || (r ->> 'raison'), 'a_traiter/iban_faux_ailleurs_non_confirme', 'C11 b : l''annulation du rejet rend « à traiter »');
  perform pg_temp.egal(pg_temp.statut(g), 'a_valider', 'C11 b : statut a_valider');
  perform pg_temp.egal((select i.etablissement_id from public.factures_identite i where i.id = g), pg_temp.id('AG'), 'C11 b : l''agence est gardée');
  perform pg_temp.egal(pg_temp.nb_aff(g), 1, 'C11 b : rangements intacts');
  perform pg_temp.egal((select count(*)::int from public.v_factures_comptage where facture_id = g and comptee_le is null and not comptee), 1, 'C11 b : la vue ne rend pas de date pour une facture qui ne compte pas aujourd''hui');
  perform pg_temp.egal(pg_temp.compter(g, (select i.etablissement_id from public.factures_identite i where i.id = g)) ->> 'comptee', 'true', 'C11 b : factures_compter, avec l''agence gardée, la recompte (l''acquittement est lu)');
  perform pg_temp.egal(pg_temp.statut(g) || '/' || pg_temp.nb_aff(g), 'acceptee/1', 'C11 b : comptée, rangements intacts');
end $$;

-- ------------------------------------------------------------------ C9 : les droits, lus dans le catalogue
reset role;
do $$
declare r text; f text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach f in array array['public.factures_compter(uuid, uuid, text, uuid)', 'public.assignations_ouvertes(uuid)', 'public.sans_validation_actif()',
                             'public.affectations_achats_controles_d_abord()', 'public.validations_ia_controles_d_abord()'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'C9 : ' || r || ' n''exécute pas ' || f);
    end loop;
    perform pg_temp.egal(has_table_privilege(r, 'public.v_factures_comptage', 'select'), false, 'C9 : ' || r || ' ne lit pas v_factures_comptage');
  end loop;
  perform pg_temp.egal(has_function_privilege('public', 'public.factures_compter(uuid, uuid, text, uuid)', 'execute'), false, 'C9 : PUBLIC n''exécute pas factures_compter');
  perform pg_temp.egal(has_function_privilege('porte', 'public.factures_compter(uuid, uuid, text, uuid)', 'execute'), true, 'C9 : porte exécute factures_compter');
  perform pg_temp.egal(has_function_privilege('porte', 'public.assignations_ouvertes(uuid)', 'execute') and has_function_privilege('porte', 'public.sans_validation_actif()', 'execute'), true, 'C9 : porte lit la règle d''ordre et l''interrupteur');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_factures_comptage', 'select'), true, 'C9 : porte lit v_factures_comptage');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                          and p.proname in ('factures_compter', 'assignations_ouvertes', 'sans_validation_actif', 'affectations_achats_controles_d_abord', 'validations_ia_controles_d_abord')), 0,
    'C9 : aucune fonction « security definer »');
  -- Les déclencheurs « bb_ » passent APRÈS les cadenas « ba_ » (ordre alphabétique des déclencheurs d'un même moment).
  perform pg_temp.egal((select string_agg(t.tgname, ',' order by t.tgname) from pg_trigger t where t.tgrelid = 'public.affectations_achats'::regclass and t.tgname like 'b%' and not t.tgisinternal),
    'ba_affectations_achats_garde,bb_affectations_achats_controles_d_abord', 'C9 : affectations_achats : le cadenas puis la règle d''ordre');
  perform pg_temp.egal((select string_agg(t.tgname, ',' order by t.tgname) from pg_trigger t where t.tgrelid = 'public.validations_ia'::regclass and t.tgname like 'b%' and not t.tgisinternal),
    'ba_validations_ia_garde,bb_validations_ia_controles_d_abord', 'C9 : validations_ia : le cadenas puis la règle d''ordre');
end $$;
-- Sous le rôle d'un robot : l'appel est refusé par les droits (aucune erreur avalée).
set role robot_lecture;
select pg_temp.doit_echouer('select public.factures_compter(gen_random_uuid(), gen_random_uuid(), ''robot:lecture'')', 'MESSAGE:permission denied');
reset role;
set role robot_reflets;
select pg_temp.doit_echouer('select public.factures_compter(gen_random_uuid(), gen_random_uuid(), ''n8n'')', 'MESSAGE:permission denied');
reset role;

-- ------------------------------------------------------------------ C14 : rejeu (l'interrupteur garde son état), retour arrière (une facture comptée le reste), aucun corps redéfini
select pg_temp.entrer('espace-a', 'migration');
create temp table c14_etat as
  select (select count(*) from public.factures_decisions) as decisions, (select count(*) from public.affectations_achats) as affectations,
         (select count(*) from public.validations_ia) as validations, (select count(*) from public.journal_modifications) as journal;
\ir ../migrations/145_compter_sans_valider.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir aides.inc
do $$ begin
  perform pg_temp.egal(public.sans_validation_actif(), true, 'C14 : 145 rejouée deux fois : l''interrupteur allumé le reste');
end $$;
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir aides.inc
do $$
declare e record;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  select * into e from c14_etat;
  perform pg_temp.egal(public.sans_validation_actif(), true, 'C14 : après 100, 104, 142 puis 145 : l''interrupteur est dans l''état où il était');
  perform pg_temp.egal((select count(*) from public.factures_decisions) = e.decisions and (select count(*) from public.affectations_achats) = e.affectations
                       and (select count(*) from public.validations_ia) = e.validations, true, 'C14 : aucune ligne perdue ni ajoutée par les rejeux');
  perform pg_temp.egal((select string_agg(t.tgname, ',' order by t.tgname) from pg_trigger t where t.tgrelid = 'public.affectations_achats'::regclass and t.tgname like 'bb%'),
    'bb_affectations_achats_controles_d_abord', 'C14 : le déclencheur de la règle d''ordre est toujours là (un seul)');
  perform pg_temp.egal((select string_agg(t.tgname, ',' order by t.tgname) from pg_trigger t where t.tgrelid = 'public.validations_ia'::regclass and t.tgname like 'bb%'),
    'bb_validations_ia_controles_d_abord', 'C14 : celui des validations aussi');
end $$;
-- Le retour arrière : tout est retiré, une facture comptée le RESTE.
\ir ../scripts/145-revenir.sql
\ir ../scripts/145-revenir.sql
\ir aides.inc
-- La photo des vues et des fonctions SANS 145 (pour prouver que 145 n'en redéfinit aucune).
create temp table c14_vues as select c.relname as nom, md5(pg_get_viewdef(c.oid)) as def from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v';
create temp table c14_fonctions as select p.oid::regprocedure::text as nom, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace;
do $$
declare f uuid := (select id from p145 where nom = 'espace-a/C2');
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regprocedure('public.factures_compter(uuid, uuid, text, uuid)') is null and to_regprocedure('public.assignations_ouvertes(uuid)') is null
                       and to_regprocedure('public.sans_validation_actif()') is null and to_regclass('public.v_factures_comptage') is null, true, 'C14 : retour arrière : fonctions, vue et interrupteur retirés');
  perform pg_temp.egal((select count(*)::int from pg_trigger t where t.tgname like 'bb\_%controles_d_abord'), 0, 'C14 : retour arrière : déclencheurs retirés');
  perform pg_temp.egal((select f2.statut::text from public.factures f2 where f2.id = f), 'acceptee', 'C14 : retour arrière : une facture comptée le reste');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes v where v.facture_id = f), 1, 'C14 : retour arrière : elle est toujours dans les prix');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.enregistrement_id = f and j.apres ->> 'quoi' = 'comptage'), 1, 'C14 : retour arrière : sa ligne de journal reste');
end $$;
\ir ../migrations/145_compter_sans_valider.sql
\ir aides.inc
do $$
declare v_liste text;
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(public.sans_validation_actif(), false, 'C14 : après un retour arrière, l''interrupteur renaît ÉTEINT');
  -- Aucune vue existante n'a changé de définition (dont toutes les vues de chiffres qui lisent le statut) ; la seule vue neuve est v_factures_comptage.
  select string_agg(c.relname, ', ' order by c.relname) into v_liste from pg_class c left join c14_vues a on a.nom = c.relname
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and (a.nom is null or a.def <> md5(pg_get_viewdef(c.oid)));
  perform pg_temp.egal(v_liste, 'v_factures_comptage', 'C14 : 145 ne change la définition d''aucune vue existante');
  perform pg_temp.egal((select count(*)::int from c14_vues a where to_regclass('public.' || quote_ident(a.nom)) is null), 0, 'C14 : aucune vue retirée');
  perform pg_temp.egal((select count(*) > 20 from c14_vues a join pg_class c on c.relname = a.nom and c.relnamespace = 'public'::regnamespace where pg_get_viewdef(c.oid) ~ 'statut'), true, 'C14 : les vues qui lisent le statut sont bien dans la comparaison');
  -- Aucun corps de fonction existant n'est redéfini : les seules fonctions neuves sont les cinq de 145.
  select string_agg(p.proname, ', ' order by p.proname) into v_liste from pg_proc p left join c14_fonctions a on a.nom = p.oid::regprocedure::text
   where p.pronamespace = 'public'::regnamespace and (a.nom is null or a.def <> md5(p.prosrc));
  perform pg_temp.egal(v_liste, 'affectations_achats_controles_d_abord, assignations_ouvertes, factures_compter, sans_validation_actif, validations_ia_controles_d_abord',
    'C14 : 145 ne redéfinit aucune fonction existante');
end $$;
-- Le script de comptage (relecture Fable du 22/12) : il se joue ESPACE PAR ESPACE (sans espace posé il s'arrête : la sécurité par ligne forcée compterait zéro partout).
-- Joué ici pour l'espace A, après le retour arrière et la remise de 145 (même forme que le test de 142).
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/145-comptage.sql
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal((select count(*) > 0 from public.factures_identite), true, 'C14 : avec l''espace posé, le comptage voit les factures de l''espace (jamais zéro partout)');
  perform pg_temp.egal(pg_get_functiondef('public.sans_validation_actif()'::regprocedure) is not null, true, 'C14 : l''interrupteur est toujours là après le script de comptage (lecture seule)');
end $$;
