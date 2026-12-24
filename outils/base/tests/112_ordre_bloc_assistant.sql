-- 112 : l'ORDRE EN BLOC « Traitée » PAR L'ASSISTANT (migration 112). Données INVENTÉES seulement (espace « espace-oba », adresse personne1@exemple.fr, « Fournisseur OBA »).
-- Chaque message d'erreur commence par le numéro du critère du brief (OBA.11). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis
-- « --comme-cloudsql ». Un espace À PART : l'ordre prend toutes les factures restantes de l'espace.
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007, 104, 109 puis 112 : 007 redonne des droits à n8n et aux indicateurs sur TOUT ; 104 et 109 remettent le cadenas « écran seul » ; 112 en dernier.
reset role;
select pg_temp.entrer('espace-oba', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir ../migrations/112_ordre_bloc_assistant.sql
\ir aides.inc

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
create temp table p112 (nom text primary key, id uuid);
grant select, insert, update on p112 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p112 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p112 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siret(p_siren text, p_n int) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in (p_n * 10)..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- fa(nom) : une facture « à valider » lue par le robot de n8n (100 € HT), SANS cases.
create or replace function pg_temp.fa(p_nom text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur OBA', p_nom, current_date - 3, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7112001'))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- La décision « acceptée » prise par le robot de n8n (ancien chemin) : aucune case n'est posée.
create or replace function pg_temp.accepter_n8n(p_f uuid) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG1'), decide_par = 'personne1@exemple.fr', decide_par_id = gen_random_uuid() where id = p_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- agence(f) : l'agence connue sur une facture « à valider » (robot de n8n, ancien chemin), sans la décider.
create or replace function pg_temp.agence(p_f uuid) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  update public.factures set etablissement_id = pg_temp.id('AG1') where id = p_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
create or replace function pg_temp.marques() returns integer language sql as $$ select count(*)::int from public.marques_traitee_ia $$;
-- Un ordre complet (essai puis ordre) sous la voie courante : rend le lot.
create or replace function pg_temp.ordre() returns uuid language plpgsql as $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  return (public.marquer_traitee_ia_bloc_restantes(null, r ->> 'empreinte') ->> 'lot_id')::uuid;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu d'essai : un fournisseur, une agence, six factures
-- Restantes : OBA-acc (acceptée, agence connue), OBA-av (à valider, agence connue). Exclues : OBA-sans (sans agence), OBA-ref (refusée), OBA-test (de test), OBA-trait (traitée par ses cases).
set role porte;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'ecran');
do $$
declare x record;
begin
  select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7112001'), 0), null, 'Fournisseur OBA', 'Agence OBA', 'Ville OBA', 'personne1@exemple.fr') a;
  perform pg_temp.garder('AG1', x.agence_id);
  perform pg_temp.garder('FO', x.entreprise_id);
  perform pg_temp.accepter_n8n(pg_temp.fa('OBA-acc'));
  perform pg_temp.agence(pg_temp.fa('OBA-av'));
  perform pg_temp.fa('OBA-sans');
  perform public.assurer_cases_facture(pg_temp.fa('OBA-trait'), 'arrivee');
  perform public.valider_cases_ia(pg_temp.id('OBA-trait'), jsonb_build_array(jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun', 'valeur_affichee', null,
    'proposition_attendue', null, 'pause_attendue', null)));
  perform pg_temp.fa('OBA-ref');
  perform pg_temp.fa('OBA-test');
  perform public.marquer_test_facture(pg_temp.id('OBA-test'), true, 'personne1@exemple.fr');
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OBA-trait'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OBA-ref'), 'refuser', null, null, 'Doublon inventé', null, 'personne1@exemple.fr'); end $$;

-- ------------------------------------------------------------------ OBA.11 : l'essai par l'assistant, les exclusions comptées à part, aucun lot
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null); x jsonb := public.compter_exclues_bloc_restantes_ia(null);
begin
  perform pg_temp.egal((r ->> 'nombre') || '/' || (r ->> 'sans_agence'), '2/1', 'OBA.11 : deux restantes, une sans agence (essai de 109)');
  perform pg_temp.egal(x, jsonb_build_object('refusees', 1, 'test', 1, 'deja_traitees', 1), 'OBA.11 : une refusée, une de test, une déjà traitée');
  perform pg_temp.egal(public.compter_exclues_bloc_restantes_ia(pg_temp.id('FO')), x, 'OBA.11 : le fournisseur des factures : mêmes comptes');
  perform pg_temp.egal(public.compter_exclues_bloc_restantes_ia(gen_random_uuid()), jsonb_build_object('refusees', 0, 'test', 0, 'deja_traitees', 0), 'OBA.11 : un autre fournisseur : rien');
  perform pg_temp.egal((select count(*)::int from public.lots_traitee_ia_bloc()), 0, 'OBA.11 : aucun lot');
  perform pg_temp.egal(pg_temp.detail_de($q$select * from public.lots_traitee_ia_bloc(0)$q$), 'filtre_invalide', 'OBA.11 : de 1 à 20 lots (0 refusé)');
  perform pg_temp.egal(pg_temp.detail_de($q$select * from public.lots_traitee_ia_bloc(21)$q$), 'filtre_invalide', 'OBA.11 : de 1 à 20 lots (21 refusé)');
  perform set_config('oba.empreinte', r ->> 'empreinte', false);
end $$;

-- ------------------------------------------------------------------ OBA.11 : par l'assistant Claude, un lot posé (qui et par où notés par la base), puis le même ordre redonné
do $$
declare r jsonb := public.marquer_traitee_ia_bloc_restantes(null, current_setting('oba.empreinte'));
begin
  perform pg_temp.egal(r ->> 'nombre', '2', 'OBA.11 : l''assistant Claude marque les deux restantes');
  perform set_config('oba.lot', r ->> 'lot_id', false);
end $$;
do $$
declare lot uuid := current_setting('oba.lot')::uuid; m int := pg_temp.marques(); l record;
begin
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and action = 'poser' and par_ou = 'assistant:claude' and cree_par = 'personne1@exemple.fr'), 2,
    'OBA.11 : deux lignes « poser », par où = assistant:claude, qui = la personne');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j join public.marques_traitee_ia mt on mt.id = j.enregistrement_id
                         where j.table_nom = 'marques_traitee_ia' and mt.lot_id = lot and j.par_ou = 'assistant:claude'), 2, 'OBA.11 : une ligne de journal par facture, même « par où »');
  -- Le même ordre, avec la même empreinte (l'assistant qui réessaie) : la liste a changé, rien d'écrit.
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, current_setting('oba.empreinte'))), 'essai_perime',
    'OBA.11 : le même ordre redonné : « l''essai ne correspond plus »');
  perform pg_temp.egal(pg_temp.marques(), m, 'OBA.11 : aucun second lot');
  select * into l from public.lots_traitee_ia_bloc(5);
  perform pg_temp.egal(l.lot_id::text || '/' || l.factures || '/' || l.en_vigueur || '/' || l.par_ou || '/' || l.pose_par || '/' || l.motif,
    lot::text || '/2/2/assistant:claude/personne1@exemple.fr/Ordre en bloc : toutes les factures restantes', 'OBA.11 : le lot est listé, deux factures en vigueur');
  perform pg_temp.egal(l.pose_le is not null, true, 'OBA.11 : la date du lot');
end $$;

-- ------------------------------------------------------------------ OBA.11 : l'assistant ChatGPT annule ce lot ; puis il pose et l'assistant Claude annule
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:chatgpt');
do $$
declare lot uuid := current_setting('oba.lot')::uuid; lot2 uuid;
begin
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '2', 'OBA.11 : l''assistant ChatGPT annule le lot');
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and action = 'annuler' and par_ou = 'assistant:chatgpt' and cree_par = 'personne1@exemple.fr'), 2,
    'OBA.11 : deux lignes « annuler », par où = assistant:chatgpt');
  perform pg_temp.egal((select l.en_vigueur from public.lots_traitee_ia_bloc() l where l.lot_id = lot), 0, 'OBA.11 : après l''annulation, plus aucune facture en vigueur');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '0', 'OBA.11 : une seconde annulation ne fait rien');
  lot2 := pg_temp.ordre();
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot2 and action = 'poser' and par_ou = 'assistant:chatgpt'), 2, 'OBA.11 : l''assistant ChatGPT pose un lot');
  perform pg_temp.egal((select l.lot_id from public.lots_traitee_ia_bloc(1) l), lot2, 'OBA.11 : le plus récent d''abord');
  perform set_config('oba.lot2', lot2::text, false);
end $$;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$ begin
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(current_setting('oba.lot2')::uuid) ->> 'nombre'), '2', 'OBA.11 : l''assistant Claude l''annule');
end $$;

-- ------------------------------------------------------------------ OBA.11 : l'assistant générique, n8n, une voie sans personne : refusés
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null); m int := pg_temp.marques();
begin
  perform pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OBA.11 : l''assistant générique est refusé');
  perform pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OBA.11 : n8n est refusé');
  perform pg_temp.devant('espace-oba', 'n8n', 'assistant:claude');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OBA.11 : une voie sans personne est refusée');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.compter_exclues_bloc_restantes_ia(null)$q$), 'marque_voie_refusee', 'OBA.11 : sans personne, pas de compte des exclues');
  perform pg_temp.egal(pg_temp.detail_de($q$select * from public.lots_traitee_ia_bloc()$q$), 'marque_voie_refusee', 'OBA.11 : sans personne, pas de liste des lots');
  perform pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
  perform pg_temp.egal(pg_temp.marques(), m, 'OBA.11 : rien n''est écrit');
end $$;

-- ------------------------------------------------------------------ OBA.11 : les droits ; jamais « security definer » ; le cadenas garde les règles de 109
reset role;
do $$
declare r text;
begin
  perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and p.pronamespace = 'public'::regnamespace
    and p.proname in ('compter_exclues_bloc_restantes_ia', 'lots_traitee_ia_bloc', 'marques_traitee_ia_garde')), 0, 'OBA.11 : aucun droit à « public »');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.compter_exclues_bloc_restantes_ia(uuid)', 'execute') or has_function_privilege(r, 'public.lots_traitee_ia_bloc(integer)', 'execute')
      or has_function_privilege(r, 'public.marques_traitee_ia_garde()', 'execute'), false, 'OBA.11 : ' || r || ' n''a aucun droit');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.compter_exclues_bloc_restantes_ia(uuid)', 'execute') and has_function_privilege('porte', 'public.lots_traitee_ia_bloc(integer)', 'execute'), true,
    'OBA.11 : porte appelle les deux lectures');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in
    ('compter_exclues_bloc_restantes_ia', 'lots_traitee_ia_bloc', 'marques_traitee_ia_garde')), 0, 'OBA.11 : aucune fonction « security definer »');
  perform pg_temp.egal((select p.provolatile from pg_proc p where p.oid = 'public.lots_traitee_ia_bloc(integer)'::regprocedure)::text
    || (select p.provolatile from pg_proc p where p.oid = 'public.compter_exclues_bloc_restantes_ia(uuid)'::regprocedure)::text, 'ss', 'OBA.11 : les deux lectures sont stables');
  perform pg_temp.egal(position('app.bloc_restantes' in pg_get_functiondef('public.marques_traitee_ia_garde()'::regprocedure)) > 0
    and position('marque_sans_agence' in pg_get_functiondef('public.marques_traitee_ia_garde()'::regprocedure)) > 0, true, 'OBA.11 : le cadenas garde les règles de 109');
end $$;

-- ------------------------------------------------------------------ OBA.11 : un rejeu de 109 remet « écran seul » ; 112 rejouée redonne l'accès
select pg_temp.entrer('espace-oba', 'migration');
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir aides.inc
set role porte;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OBA.11 : après un rejeu de 109, l''assistant est refusé');
end $$;
reset role;
select pg_temp.entrer('espace-oba', 'migration');
\ir ../migrations/112_ordre_bloc_assistant.sql
\ir aides.inc
set role porte;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$
declare lot uuid := pg_temp.ordre();
begin
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot), 2, 'OBA.11 : 109 puis 112 rejouées : l''assistant repasse');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '2', 'OBA.11 : et annule');
end $$;

-- ------------------------------------------------------------------ OBA.11 : retour arrière : l'assistant refusé, l'écran non ; puis 112 remet tout
reset role;
select pg_temp.entrer('espace-oba', 'migration');
\ir ../scripts/112-revenir.sql
set role porte;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OBA.11 : après le retour arrière, l''assistant est refusé');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.compter_exclues_bloc_restantes_ia(null)$q$), 'sqlstate:42501', 'OBA.11 : après le retour arrière, plus de compte des exclues');
  perform pg_temp.egal(pg_temp.detail_de($q$select * from public.lots_traitee_ia_bloc()$q$), 'sqlstate:42501', 'OBA.11 : après le retour arrière, plus de liste des lots');
end $$;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'ecran');
do $$
declare lot uuid := pg_temp.ordre();
begin
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and par_ou = 'ecran'), 2, 'OBA.11 : après le retour arrière, l''écran marche');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '2', 'OBA.11 : et annule');
end $$;
reset role;
select pg_temp.entrer('espace-oba', 'migration');
\ir ../migrations/112_ordre_bloc_assistant.sql
\ir aides.inc
set role porte;
select pg_temp.devant('espace-oba', 'personne1@exemple.fr', 'assistant:claude');
do $$ begin perform pg_temp.egal((select count(*)::int from public.lots_traitee_ia_bloc(20)), 4, 'OBA.11 : 112 rejouée : tout revient (quatre lots listés)'); end $$;
reset role;
select pg_temp.entrer(null, '');
select set_config('app.par_ou', '', false);
