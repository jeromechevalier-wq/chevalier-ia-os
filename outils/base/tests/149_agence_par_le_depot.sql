-- 149 : L'AGENCE TROUVÉE PAR LE LOGICIEL D'APRÈS LE DÉPÔT (migration 149, brief « agence remplie toute seule, par le dépôt », PR AD2). Données INVENTÉES seulement
-- (espaces espace-a et espace-b, « Fournisseur A », « Agence 1 », « 04000 Ville A », adresses en exemple.test, 100 €). Chaque message commence par le numéro du critère
-- du brief (AD-9 à AD-12) ou par « CP » (code postal des agences), « R » (rejeu, retour arrière, aucune donnée touchée).
-- Ces tests ne font PAS partie de la coche « Tests » du Mac : « node outils/base/tester.js » puis « --comme-cloudsql » (et le workflow « Base » sur GitHub).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- R1 (début) : la migration se rejoue (second passage sans erreur), après 007 qui redonne des droits à tous les rôles (149 doit les reprendre).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/149_agence_par_le_depot.sql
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
create temp table p149 (nom text primary key, id uuid);
grant select, insert, update on p149 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p149 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p149 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
create or replace function pg_temp.siren_de(p_cle text) returns text language sql as $$
  select pg_temp.siren(case p_cle when 'A' then '7149001' when 'B' then '7149002' else '7149003' end)
$$;
-- fa(nom, SIREN lu) : une facture de 100 € « à traiter » lue par le robot (n8n), avec le SIREN lu (le fournisseur de la facture, 104).
create or replace function pg_temp.fa(p_nom text, p_siren text) returns uuid
language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur', p_nom, current_date - 3, 100, 20, 120,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', p_siren)))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- prop(facture, agence, raison, preuve, déclencheur) : la porte, telle que le serveur l'appellera.
create or replace function pg_temp.prop(p_f uuid, p_ag uuid, p_raison text, p_preuve jsonb default null, p_decl text default 'lecture') returns jsonb language sql as $$
  select public.proposer_agence_facture(p_f, p_ag, p_raison, p_preuve, p_decl)
$$;
create or replace function pg_temp.nb_agence(p_f uuid) returns integer language sql as $$
  select count(*)::int from public.propositions_ia p where p.objet_cle = p_f::text and p.case_code = 'agence'
$$;
create or replace function pg_temp.derniere(p_f uuid) returns text language sql as $$
  select coalesce(p.valeur_proposee, '-') || '|' || coalesce(p.raison, '-') || '|' || p.mode_lu || '|' || p.declencheur || '|' || coalesce(p.par_ou, '-') || '|' || coalesce(p.cree_par, '-')
    from public.propositions_ia p where p.objet_cle = p_f::text and p.case_code = 'agence' order by p.ordre desc limit 1
$$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select f.statut::text from public.factures f where f.id = p_f $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : deux espaces, fournisseurs A et B, agences
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_de('A'), 0), null, 'Fournisseur A', 'Agence 1', 'Ville A', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('A1', x.agence_id);
    perform pg_temp.garder('FA', x.entreprise_id);
    perform pg_temp.garder('A2', public.ajouter_agence(x.entreprise_id, pg_temp.siret(pg_temp.siren_de('A'), 2), 'Agence 2', 'Ville B', current_setting('app.utilisateur')));
    perform pg_temp.garder('A3', public.ajouter_agence(x.entreprise_id, pg_temp.siret(pg_temp.siren_de('A'), 4), 'Agence 3', 'Ville C', current_setting('app.utilisateur')));
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_de('B'), 0), null, 'Fournisseur B', 'Agence B1', 'Ville A', current_setting('app.utilisateur')) y;
    perform pg_temp.garder('B1', x.agence_id);
    perform pg_temp.garder('FB', x.entreprise_id);
  end loop;
end $$;

-- ------------------------------------------------------------------ CP : le code postal d'une agence
do $$
declare v_avant integer; x record;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- CP1 : les agences créées par l'ancien chemin n'ont pas de code postal (rien n'est rempli d'office).
  perform pg_temp.egal((select count(*)::int from public.etablissements_fournisseur where code_postal is not null), 0, 'CP1 : aucune agence n''a de code postal posé d''office');
  -- CP2 : modifier_agence accepte la clé code_postal (espaces retirés), la journalise (avant / après), et refuse un code postal faux.
  perform public.modifier_agence(pg_temp.id('A1'), '{"code_postal": "04 000"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal((select code_postal from public.etablissements_fournisseur where id = pg_temp.id('A1')), '04000', 'CP2 : modifier_agence range le code postal (espaces retirés)');
  perform pg_temp.egal((select coalesce(j.avant ->> 'code_postal', '-') || '|' || (j.apres ->> 'code_postal') from public.journal_modifications j
                         where j.table_nom = 'etablissements_fournisseur' and j.enregistrement_id = pg_temp.id('A1') and j.action = 'modification' and j.apres ? 'code_postal'
                         order by j.id desc limit 1), '-|04000', 'CP2 : le journal garde avant (vide) et après');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_agence(%L, '{"code_postal": "4000"}'::jsonb, 'alice@exemple.test')$q$, pg_temp.id('A1'))),
    'code_postal_invalide', 'CP2 : un code postal de 4 chiffres est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_agence(%L, '{"code_postal": "CS 40"}'::jsonb, 'alice@exemple.test')$q$, pg_temp.id('A1'))),
    'code_postal_invalide', 'CP2 : des lettres sont refusées');
  perform pg_temp.egal(pg_temp.detail_de(format($q$update public.etablissements_fournisseur set code_postal = '123' where id = %L$q$, pg_temp.id('A2'))),
    'sqlstate:23514', 'CP2 : la base refuse aussi un code postal faux écrit directement (contrainte)');
  -- CP3 : vider le code postal (texte vide) remet nul ; le même code postal redonné n'écrit rien.
  perform public.modifier_agence(pg_temp.id('A1'), '{"code_postal": "04000"}'::jsonb, 'alice@exemple.test');
  select count(*)::int into v_avant from public.journal_modifications j where j.table_nom = 'etablissements_fournisseur' and j.enregistrement_id = pg_temp.id('A1');
  perform public.modifier_agence(pg_temp.id('A1'), '{"code_postal": "04000"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'etablissements_fournisseur' and j.enregistrement_id = pg_temp.id('A1')), v_avant,
    'CP3 : le même code postal redonné n''écrit rien');
  -- CP4 : les autres champs de modifier_agence marchent comme avant (021) ; une clé inconnue est toujours refusée.
  perform public.modifier_agence(pg_temp.id('A3'), '{"ville": "Ville C bis"}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal((select ville || '|' || coalesce(code_postal, '-') from public.etablissements_fournisseur where id = pg_temp.id('A3')), 'Ville C bis|-', 'CP4 : la ville change, le code postal reste vide');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_agence(%L, '{"telephone": "0400000000"}'::jsonb, 'alice@exemple.test')$q$, pg_temp.id('A3'))),
    'champ_non_modifiable', 'CP4 : une clé inconnue est toujours refusée');
  -- CP5 : creer_agence_avec_code_postal : agence neuve avec son code postal ; code postal faux = rien de créé ; agence déjà connue = jamais touchée.
  select y.* into x from public.creer_agence_avec_code_postal(null, pg_temp.siren_de('A'), 'Fournisseur A', 'Ville D', 'Ville D', '04999', 'alice@exemple.test') y;
  perform pg_temp.egal(x.existait, false, 'CP5 : une agence neuve est créée');
  perform pg_temp.egal((select ville || '|' || code_postal || '|' || fournisseur_id from public.etablissements_fournisseur where id = x.agence_id),
    'Ville D|04999|' || pg_temp.id('FA'), 'CP5 : avec sa ville et son code postal, chez le bon fournisseur');
  perform pg_temp.garder('A4', x.agence_id);
  select count(*)::int into v_avant from public.etablissements_fournisseur;
  perform pg_temp.egal(pg_temp.detail_de(format($q$select * from public.creer_agence_avec_code_postal(null, %L, 'Fournisseur A', 'Ville E', 'Ville E', '4999', 'alice@exemple.test')$q$,
    pg_temp.siren_de('A'))), 'code_postal_invalide', 'CP5 : un code postal faux est refusé');
  perform pg_temp.egal((select count(*)::int from public.etablissements_fournisseur), v_avant, 'CP5 : et rien n''est créé');
  select y.* into x from public.creer_agence_avec_code_postal(pg_temp.siret(pg_temp.siren_de('A'), 2), null, 'Fournisseur A', 'Agence 2', 'Ville B', '13999', 'alice@exemple.test') y;
  perform pg_temp.egal(x.existait || '|' || (x.agence_id = pg_temp.id('A2'))::text, 'true|true', 'CP5 : une agence déjà connue (même SIRET) est rendue');
  perform pg_temp.egal((select coalesce(code_postal, '-') from public.etablissements_fournisseur where id = pg_temp.id('A2')), '-', 'CP5 : son code postal n''est jamais touché');
  -- CP6 : l'ancien chemin (005) marche comme avant, sans code postal.
  select y.* into x from public.creer_agence_et_fournisseur(null, pg_temp.siren_de('A'), 'Fournisseur A', 'Ville F', 'Ville F', 'alice@exemple.test') y;
  perform pg_temp.egal((select coalesce(code_postal, '-') from public.etablissements_fournisseur where id = x.agence_id), '-', 'CP6 : creer_agence_et_fournisseur inchangée');
end $$;

-- ------------------------------------------------------------------ AD-9 : la voie du robot des règles seulement
do $$
declare f uuid := pg_temp.fa('AD9', pg_temp.siren_de('A')); v_n integer; r jsonb;
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  v_n := pg_temp.nb_agence(f);
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'voie_refusee', 'AD-9 : l''écran est refusé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'voie_refusee', 'AD-9 : l''assistant est refusé');
  perform pg_temp.devant('espace-a', 'n8n', 'n8n');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'voie_refusee', 'AD-9 : n8n est refusé');
  perform pg_temp.devant('espace-a', 'robot:courrier', 'robot:courrier');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'voie_refusee', 'AD-9 : le robot du courrier est refusé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'voie_refusee', 'AD-9 : une personne qui prendrait la voie du robot est refusée');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n, 'AD-9 : rien n''est écrit par une voie refusée');
  -- Le robot des règles : la proposition est rangée, avec la raison, la preuve, le réglage lu (manuel par défaut), le déclencheur, « par où » et qui.
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', '{"code_postal": "04000", "ville": "Ville A", "adresse": "1 rue Exemple 04000 Ville A"}'::jsonb);
  perform pg_temp.egal(r ->> 'ecrite' || '|' || coalesce(r ->> 'refus', '-') || '|' || (r ->> 'agence_id'), 'true|-|' || pg_temp.id('A1'), 'AD-9 : le robot des règles range la proposition');
  perform pg_temp.egal(pg_temp.derniere(f), pg_temp.id('A1') || '|depot_une_agence|manuel|lecture|robot:regles|robot:regles', 'AD-9 : valeur, raison, mode lu, déclencheur, par où, qui');
  perform pg_temp.egal((select p.preuve ->> 'ville' from public.propositions_ia p where p.id = (r ->> 'proposition_id')::uuid), 'Ville A', 'AD-9 : la preuve est rangée');
  -- Jamais l'agence de la facture, jamais une décision : la facture reste à traiter, sans agence.
  perform pg_temp.egal(pg_temp.statut(f) || '|' || coalesce((select etablissement_id::text from public.factures_identite where id = f), '-'), 'a_valider|-',
    'AD-9 : la facture reste à traiter, son agence n''est pas écrite');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where facture_id = f), 0, 'AD-9 : aucune décision');
  -- La raison et la preuve ne s'écrivent que par la porte : une écriture directe (même par la voie du robot, sans la porte) est refusée.
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, raison)
    values ('achatsfactures', 'agence', 'facture', %L, %L, 'manuel', 'lecture', 'depot_une_agence')$q$, f, pg_temp.id('A2'))), 'raison_hors_porte', 'AD-9 : la raison hors de la porte est refusée');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, preuve)
    values ('achatsfactures', 'agence', 'facture', %L, null, 'manuel', 'lecture', '{"ville": "Ville B"}')$q$, f)), 'raison_hors_porte', 'AD-9 : l''écran ne range pas de preuve');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'AD-9 : n8n (robot_reflets) n''a pas le droit');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'AD-9 : les indicateurs non plus (après le rejeu de 007)');
  perform pg_temp.egal(has_function_privilege('robot_courrier', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), false, 'AD-9 : le robot du courrier non plus');
  perform pg_temp.egal(has_function_privilege('porte', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), true, 'AD-9 : la porte, oui');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid)', 'execute'), false,
    'AD-9 : la création avec code postal : porte seulement');
end $$;

-- ------------------------------------------------------------------ AD-10 : la personne gagne toujours (facture qui compte, facture rejetée)
do $$
declare f uuid := pg_temp.fa('AD10', pg_temp.siren_de('A')); g uuid := pg_temp.fa('AD10b', pg_temp.siren_de('A')); v_n integer; v_m integer;
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform public.assurer_cases_facture(g, 'arrivee');
  -- Une personne accepte la facture f avec l'agence 2 : son choix est rangé (statut acceptee).
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform public.decider_facture(f, 'accepter', pg_temp.id('A2'), null, null, null, current_setting('app.utilisateur'));
  perform public.rejeter_facture(g, 'erreur', 'Envoyée par erreur', null, 'a_valider', current_setting('app.utilisateur'));
  v_n := pg_temp.nb_agence(f); v_m := pg_temp.nb_agence(g);
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'deja_choisie_par_une_personne', 'AD-10 : une facture qui compte : refus');
  perform pg_temp.egal(pg_temp.prop(f, null, 'depot_sans_agence') ->> 'refus', 'deja_choisie_par_une_personne', 'AD-10 : même pour une abstention');
  perform pg_temp.egal(pg_temp.prop(g, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'facture_rejetee', 'AD-10 : une facture rejetée : refus');
  perform pg_temp.egal(pg_temp.nb_agence(f) || '/' || pg_temp.nb_agence(g), v_n || '/' || v_m, 'AD-10 : rien n''est écrit');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('A2'), 'AD-10 : l''agence choisie par la personne reste la sienne');
end $$;

-- ------------------------------------------------------------------ AD-11 : une agence valide (fournisseur, désactivée, fusionnée, autre espace) ; mode lu
do $$
declare f uuid := pg_temp.fa('AD11', pg_temp.siren_de('A')); h uuid := pg_temp.fa('AD11h', pg_temp.siren_de('C')); r jsonb; v_cible uuid;
begin
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  -- Une agence 5 désactivée, une agence 6 fusionnée dans l'agence 1.
  perform pg_temp.garder('A5', public.ajouter_agence(pg_temp.id('FA'), null, 'Agence 5', 'Ville G', current_setting('app.utilisateur')));
  perform public.desactiver_agence(pg_temp.id('A5'), current_setting('app.utilisateur'));
  perform pg_temp.garder('A6', public.ajouter_agence(pg_temp.id('FA'), null, 'Agence 6', 'Ville H', current_setting('app.utilisateur')));
  perform public.fusionner_agence(pg_temp.id('A6'), pg_temp.id('A1'), current_setting('app.utilisateur'));
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('B1'), 'depot_une_agence') ->> 'refus', 'agence_autre_fournisseur', 'AD-11 : une agence d''un autre fournisseur est refusée');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A5'), 'depot_une_agence') ->> 'refus', 'agence_inactive', 'AD-11 : une agence désactivée est refusée');
  perform pg_temp.egal(pg_temp.prop(f, gen_random_uuid(), 'depot_une_agence') ->> 'refus', 'agence_introuvable', 'AD-11 : une agence inconnue est refusée');
  perform pg_temp.egal(pg_temp.prop(h, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'agence_autre_fournisseur', 'AD-11 : fournisseur de la facture inconnu : refus');
  -- Une agence d'un autre espace est invisible : introuvable.
  perform pg_temp.devant('espace-b', 'robot:regles', 'robot:regles');
  v_cible := pg_temp.id('A1');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, v_cible, 'depot_une_agence') ->> 'refus', 'agence_introuvable', 'AD-11 : une agence d''un autre espace est introuvable');
  perform pg_temp.devant('espace-b', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, v_cible, 'depot_une_agence') ->> 'refus', 'facture_introuvable', 'AD-11 : une facture d''un autre espace est introuvable');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  -- La raison et l'agence vont ensemble ; un déclencheur ou une preuve hors liste sont refusés.
  perform pg_temp.egal(pg_temp.prop(f, null, 'depot_une_agence') ->> 'refus', 'raison_invalide', 'AD-11 : une raison « trouvée » sans agence est refusée');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_sans_agence') ->> 'refus', 'raison_invalide', 'AD-11 : une abstention avec une agence est refusée');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'derniere_agence_utilisee') ->> 'refus', 'raison_invalide', 'AD-11 : une raison hors liste (dernière agence) est refusée');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', null, 'arrivee') ->> 'refus', 'declencheur_invalide', 'AD-11 : un déclencheur hors liste est refusé');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', '{"telephone": "0400000000"}'::jsonb) ->> 'refus', 'preuve_invalide', 'AD-11 : une preuve avec une clé inconnue');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'siret_secours', '{"regle": 4}'::jsonb) ->> 'refus', 'preuve_invalide', 'AD-11 : la règle 4 (dernière agence) n''existe pas');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', jsonb_build_object('adresse', repeat('x', 301))) ->> 'refus', 'preuve_invalide', 'AD-11 : texte trop long');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence', '[1]'::jsonb) ->> 'refus', 'preuve_invalide', 'AD-11 : une preuve qui n''est pas un objet');
  perform pg_temp.egal(pg_temp.nb_agence(f), 0, 'AD-11 : aucun refus n''écrit de ligne (ni les cases)');
  -- Une agence fusionnée : sa cible est proposée. Les cases manquantes sont posées par la porte.
  r := pg_temp.prop(f, pg_temp.id('A6'), 'depot_une_agence', '{"code_postal": "04000", "ville": "Ville A"}'::jsonb);
  perform pg_temp.egal(r ->> 'ecrite' || '|' || (r ->> 'agence_id'), 'true|' || pg_temp.id('A1'), 'AD-11 : une agence fusionnée est remplacée par sa cible');
  perform pg_temp.egal((select string_agg(p.case_code || ':' || p.declencheur, ',' order by p.ordre) from public.propositions_ia p where p.objet_cle = f::text),
    'agence:arrivee,chantier:arrivee,agence:lecture', 'AD-11 : les cases attendues ont été posées (arrivée) puis la proposition ajoutée');
  -- Le réglage du fournisseur pour la case agence est lu et rangé (auto, sans_ia ; défaut manuel déjà vu en AD-9).
  reset role;
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ('achatsfactures', 'agence', 'fournisseur', pg_temp.id('FA')::text, 'auto');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.prop(f, pg_temp.id('A3'), 'siret_secours', '{"regle": 1, "siret": "00000000000000"}'::jsonb, 'relecture');
  perform pg_temp.egal(split_part(pg_temp.derniere(f), '|', 2) || '|' || split_part(pg_temp.derniere(f), '|', 3) || '|' || split_part(pg_temp.derniere(f), '|', 4),
    'siret_secours|auto|relecture', 'AD-11 : mode auto lu et rangé, déclencheur relecture');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ('achatsfactures', 'agence', 'fournisseur', pg_temp.id('FA')::text, 'sans_ia');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.prop(f, null, 'depot_plusieurs_agences', '{"code_postal": "04000", "ville": "Ville A"}'::jsonb, 'rattrapage');
  perform pg_temp.egal(split_part(pg_temp.derniere(f), '|', 1) || '|' || split_part(pg_temp.derniere(f), '|', 3) || '|' || split_part(pg_temp.derniere(f), '|', 4),
    '-|sans_ia|rattrapage', 'AD-11 : une abstention est rangée (valeur vide), mode sans_ia lu, déclencheur rattrapage');
end $$;

-- ------------------------------------------------------------------ AD-12 : pas de doublon (même valeur et même raison : réponse calme) ; proposition figée
do $$
declare f uuid := pg_temp.fa('AD12', pg_temp.siren_de('A')); v_n integer; r jsonb;
begin
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.prop(f, null, 'pas_de_depot_ni_siret', null, 'rattrapage') ->> 'ecrite', 'true', 'AD-12 : une abstention sans preuve est rangée (cases posées au rattrapage)');
  perform pg_temp.egal((select string_agg(p.declencheur, ',' order by p.ordre) from public.propositions_ia p where p.objet_cle = f::text and p.case_code = 'agence'),
    'rattrapage,rattrapage', 'AD-12 : les cases du rattrapage portent le déclencheur rattrapage');
  v_n := pg_temp.nb_agence(f);
  r := pg_temp.prop(f, null, 'pas_de_depot_ni_siret', '{"ville": "autre preuve"}'::jsonb);
  perform pg_temp.egal(r ->> 'ecrite' || '|' || (r ->> 'refus'), 'false|meme_proposition', 'AD-12 : même valeur et même raison : réponse calme');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n, 'AD-12 : aucune ligne ajoutée');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'ecrite', 'true', 'AD-12 : une valeur qui change ajoute une ligne');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'depot_une_agence') ->> 'refus', 'meme_proposition', 'AD-12 : redonnée, rien de plus');
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A1'), 'siret_secours', '{"regle": 2}'::jsonb) ->> 'ecrite', 'true', 'AD-12 : la même agence pour une autre raison ajoute une ligne');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n + 2, 'AD-12 : deux lignes de plus en tout');
  -- Une case agence déjà jugée (validation automatique du robot, comme le fera AD5) : la proposition est figée (104), refus nommé, rien d'écrit.
  insert into public.validations_ia (proposition_id, valeur_retenue, origine)
    select p.id, p.valeur_proposee, 'ia_auto' from public.propositions_ia p where p.objet_cle = f::text and p.case_code = 'agence' order by p.ordre desc limit 1;
  v_n := pg_temp.nb_agence(f);
  perform pg_temp.egal(pg_temp.prop(f, pg_temp.id('A2'), 'depot_une_agence') ->> 'refus', 'proposition_figee', 'AD-12 : une case déjà jugée ne reçoit plus de proposition');
  perform pg_temp.egal(pg_temp.nb_agence(f), v_n, 'AD-12 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ R : rejeu, registre et mode d'emploi, retour arrière réel, aucune donnée existante touchée
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table photo_149 as
  select (select count(*) from public.propositions_ia) as nb_prop, (select count(*) from public.etablissements_fournisseur) as nb_ag,
         (select string_agg(id::text || coalesce(code_postal, '-'), ',' order by id) from public.etablissements_fournisseur) as ag,
         (select count(*) from public.factures_decisions) as nb_dec;
grant select on photo_149 to public;
\ir ../migrations/149_agence_par_le_depot.sql
\ir aides.inc
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal((select nb_prop || '|' || nb_ag || '|' || ag || '|' || nb_dec from photo_149),
    (select (select count(*) from public.propositions_ia) || '|' || (select count(*) from public.etablissements_fournisseur) || '|'
            || (select string_agg(id::text || coalesce(code_postal, '-'), ',' order by id) from public.etablissements_fournisseur) || '|' || (select count(*) from public.factures_decisions)),
    'R1 : le rejeu de 149 ne touche aucune ligne (propositions, agences et leurs codes postaux, décisions)');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() m where m.objet = 'etablissements_fournisseur' and m.champ = 'code_postal'), 1, 'R2 : le mode d''emploi a le code postal');
  perform pg_temp.egal((select count(*)::int from pg_temp.mode_champs() m where m.objet = 'propositions_ia' and m.champ in ('raison', 'preuve')), 2, 'R2 : le mode d''emploi a la raison et la preuve');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'bb_propositions_ia_raison_garde'), 1, 'R2 : une seule garde après le rejeu');
end $$;

-- R3 : retour arrière réel (aucune ligne ni colonne supprimée), puis réinstallation.
\ir ../scripts/149-revenir.sql
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is null, true, 'R3 : la porte est retirée');
  perform pg_temp.egal(to_regprocedure('public.creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid)') is null, true, 'R3 : la création avec code postal est retirée');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgname = 'bb_propositions_ia_raison_garde'), 0, 'R3 : la garde est retirée');
  perform pg_temp.egal((select nb_prop || '|' || nb_ag || '|' || ag from photo_149),
    (select (select count(*) from public.propositions_ia) || '|' || (select count(*) from public.etablissements_fournisseur) || '|'
            || (select string_agg(id::text || coalesce(code_postal, '-'), ',' order by id) from public.etablissements_fournisseur)),
    'R3 : aucune ligne supprimée, les codes postaux déjà posés restent');
  -- modifier_agence est celle de 021 : la clé code_postal est de nouveau refusée.
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.modifier_agence(%L, '{"code_postal": "04000"}'::jsonb, 'personne@exemple.test')$q$, (select id from public.etablissements_fournisseur where actif and fusionne_dans is null order by id limit 1))),
    'champ_non_modifiable', 'R3 : modifier_agence est revenue à celle de 021');
end $$;
\ir ../scripts/149-revenir.sql
\ir ../migrations/149_agence_par_le_depot.sql
\ir aides.inc
do $$
begin
  perform pg_temp.entrer('espace-a', 'migration');
  perform pg_temp.egal(to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is not null, true, 'R3 : le retour arrière se rejoue, et 149 se réinstalle après');
  perform pg_temp.egal(has_function_privilege('porte', 'public.proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'execute'), true, 'R3 : avec ses droits');
end $$;
