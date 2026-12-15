-- R1 : l'ÉTAT d'une facture calculé d'après ses cases (migration 104, moteur de règles, PR R1). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes
-- alice@exemple.test et bob@exemple.test, « Fournisseur R1 », chantiers « Chantier R1 … »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du
-- brief (R1.1 à R1.19). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007 puis 104 : 007 redonne des droits à n8n et aux indicateurs sur TOUT ; 104 rejouée doit les reprendre (R1.16).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/104_etat_factures_ia.sql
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
create temp table p104 (nom text primary key, id uuid);
grant select, insert, update on p104 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p104 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p104 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7104001' else '7104002' end)
$$;
-- fa(nom) : une facture « à valider » lue par le robot de n8n (100 € HT), SANS cases (comme une facture d'avant le moteur ou arrivée par n8n).
create or replace function pg_temp.fa(p_nom text) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur R1', p_nom, current_date - 3, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- La décision « acceptée » prise par le robot de n8n (ancien chemin, avant le moteur) : aucune case n'est posée.
create or replace function pg_temp.accepter_n8n(p_f uuid) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  -- Le déclencheur différé de l'acceptation part ICI, sous le rôle de n8n (comme au commit de la vraie transaction de n8n), et non au commit du bloc de test (administrateur).
  set constraints zz_reporter_chantier_ia immediate;
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG1'), decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = p_f;
  set constraints zz_reporter_chantier_ia deferred;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- Une case vue à l'écran : { case_code, valeur, valeur_affichee, proposition_attendue, pause_attendue } (les trois dernières lues dans la vue, comme l'écran).
create or replace function pg_temp.c(p_f uuid, p_case text, p_valeur text) returns jsonb language sql as $$
  select jsonb_build_object('case_code', p_case, 'valeur', p_valeur, 'valeur_affichee', x.valeur_courante, 'proposition_attendue', x.valeur_proposee, 'pause_attendue', x.pause_raison)
    from public.factures_cases_ia x where x.facture_id = p_f and x.case_code = p_case
$$;
create or replace function pg_temp.valider(p_f uuid, p_case text, p_valeur text) returns jsonb language sql as $$
  select public.valider_cases_ia(p_f, jsonb_build_array(pg_temp.c(p_f, p_case, p_valeur)))
$$;
create or replace function pg_temp.etat(p_f uuid) returns text language sql as $$
  select e.statut || '/' || e.cases_attendues || '/' || e.cases_decidees || '/' || case when e.marquee_traitee then 'marquee' else '-' end from public.factures_etat_ia e where e.facture_id = p_f
$$;
-- Le mot affiché, même règle que js/modules/achatsfactures/etat-ia.js (le test Node vérifie que les deux disent la même chose sur un jeu d'essai).
create or replace function pg_temp.mot(p_f uuid) returns text language sql as $$
  select case when e.statut = 'refusee' then 'Rejetée'
              when e.statut = 'acceptee' and e.marquee_traitee then 'Traitée'
              when e.cases_attendues = 0 or e.cases_decidees = 0 then 'À traiter'
              when e.cases_decidees < e.cases_attendues then 'En cours'
              else 'Traitée' end
    from public.factures_etat_ia e where e.facture_id = p_f
$$;
create or replace function pg_temp.nb(p_table text, p_f uuid default null) returns integer language plpgsql as $$
declare v integer;
begin
  if p_table = 'propositions_ia' then select count(*) into v from public.propositions_ia where p_f is null or objet_cle = p_f::text;
  elsif p_table = 'validations_ia' then select count(*) into v from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p_f is null or p.objet_cle = p_f::text;
  else select count(*) into v from public.marques_traitee_ia where p_f is null or facture_id = p_f; end if;
  return v;
end $$;
-- Le comptage « avant / après » (critères 4 et 17) : toutes les tables des factures et des cases.
create or replace function pg_temp.comptage() returns text language sql as $$
  select (select count(*) from public.factures_identite) || '/' || (select count(*) from public.factures_decisions) || '/' || (select count(*) from public.factures_corrections)
      || '/' || (select count(*) from public.propositions_ia) || '/' || (select count(*) from public.validations_ia) || '/' || (select count(*) from public.marques_traitee_ia)
      || '/' || (select count(*) from public.factures_identite where chantier_id is not null)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces : fournisseur, deux agences, chantiers X, Y (en cours), T (terminé)
reset role;
set role porte;
do $$
declare e text; v_s text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren_espace();
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, 0), null, 'Fournisseur R1', 'Agence R1 un', 'Ville R1', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG1', x.agence_id);
    perform pg_temp.garder('FO', x.entreprise_id);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s, 5), v_s, 'Fournisseur R1', 'Agence R1 deux', 'Ville R1', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('AG2', x.agence_id);
    perform pg_temp.garder('X', public.creer_chantier('Chantier R1 X', null, 'Client R1', 'Adresse R1', 100, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Y', public.creer_chantier('Chantier R1 Y', null, 'Client R1', 'Adresse R1', 100, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('T', public.creer_chantier('Chantier R1 T', null, 'Client R1', 'Adresse R1', 100, 'termine', null, null, current_setting('app.utilisateur')));
  end loop;
  perform pg_temp.egal(pg_temp.id('AG1') is not null and pg_temp.id('AG2') is not null and pg_temp.id('AG1') <> pg_temp.id('AG2'), true, 'préparation : deux agences du même fournisseur');
end $$;

-- ------------------------------------------------------------------ R1.1, R1.2, R1.18, R1.19 : arrivée, cases attendues, états À traiter / En cours / Traitée
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
do $$
declare f uuid := pg_temp.fa('R1-1');
begin
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/0/0/-', 'R1.1 : une facture sans lignes de cases est « à valider », rien d''attendu');
  perform pg_temp.egal(pg_temp.mot(f), 'À traiter', 'R1.1 : sans ligne de case = À traiter');
  perform pg_temp.egal(public.assurer_cases_facture(f, 'arrivee'), 2, 'R1.1 : la porte d''arrivée pose deux cases (agence, chantier)');
  perform pg_temp.egal(public.assurer_cases_facture(f, 'arrivee'), 0, 'R1.18 : un second appel ne crée aucune ligne de plus (idempotence)');
  perform pg_temp.egal(public.assurer_cases_facture(f, 'rattrapage'), 0, 'R1.18 : le rattrapage non plus');
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f), 2, 'R1.18 : deux lignes en tout');
  perform pg_temp.egal((select string_agg(case_code || ':' || coalesce(valeur_proposee, '-') || ':' || mode_lu || ':' || declencheur || ':' || coalesce(pause_raison, '-') || ':' || par_ou || ':' || cree_par, ',' order by case_code)
                          from public.propositions_ia where objet_cle = f::text),
    'agence:-:manuel:arrivee:-:ecran:alice@exemple.test,chantier:-:manuel:arrivee:-:ecran:alice@exemple.test', 'R1.1 : valeur nulle, réglage manuel par défaut, qui et par où posés par la base');
  perform pg_temp.egal(exists (select 1 from public.propositions_ia where objet_cle = f::text and case_code = 'bl'), false, 'R1.19 : module BL inactif : aucune ligne bl');
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/0/-', 'R1.1 : deux cases attendues, aucune décidée');
  perform pg_temp.egal(pg_temp.mot(f), 'À traiter', 'R1.1 : aucune case décidée = À traiter');
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', 'aucun') ->> 'validees', '1', 'R1.2 : « aucun chantier » se valide');
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/1/-', 'R1.2 : « aucun chantier » validé compte comme décidé');
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.1 : une case sur deux = En cours');
  perform pg_temp.valider(f, 'agence', pg_temp.id('AG1')::text);
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/2/-', 'R1.1 : toutes les cases décidées');
  perform pg_temp.egal(pg_temp.mot(f), 'Traitée', 'R1.1 : toutes les cases attendues décidées = Traitée');
  perform pg_temp.egal((select count(*)::int from public.factures_identite where id = f and (etablissement_id is not null or chantier_id is not null)), 0,
    'R1.6 : avant l''acceptation, rien n''est écrit dans l''identité de la facture');
end $$;

-- R1.19 : le module BL devient actif : la case BL compte pour les factures arrivées APRÈS, pas pour les autres (cases figées). Remis à faux ensuite.
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
set role porte;
do $$
declare f uuid := pg_temp.fa('R1-BL'); f1 uuid := pg_temp.id('R1-1');
begin
  perform pg_temp.egal(public.assurer_cases_facture(f, 'arrivee'), 3, 'R1.19 : module BL actif : trois cases (agence, chantier, bl)');
  perform pg_temp.egal(pg_temp.etat(f1), 'a_valider/2/2/-', 'R1.19 : une facture arrivée avant garde ses deux cases (figées)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'bl', %L)$q$, f, pg_temp.id('X'))), 'valeur_invalide', 'R1.19 : aucune affectation de BL en R1 : seul « aucun »');
  perform pg_temp.valider(f, 'agence', pg_temp.id('AG1')::text);
  perform pg_temp.valider(f, 'chantier', 'aucun');
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.19 : la case BL compte : deux sur trois = En cours');
  perform pg_temp.valider(f, 'bl', 'aucun');
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'a_valider/3/3/- Traitée', 'R1.19 : « Aucun BL » validé : Traitée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, mode_lu, declencheur) values ('achatsfactures', 'bl', 'facture', %L, 'manuel', 'arrivee')$q$, f1)),
    'case_non_attendue', 'R1.19 : une case ajoutée plus tard ne s''ajoute pas à une facture arrivée avant');
end $$;
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
set role porte;

-- ------------------------------------------------------------------ R1.3 : refusée = Rejetée, quel que soit l'avancement
do $$
declare f uuid := pg_temp.fa('R1-3');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.valider(f, 'chantier', 'aucun');
  perform public.decider_facture(f, 'refuser', null, null, 'Doublon inventé', null, 'alice@exemple.test');
end $$;
do $$
declare f uuid := pg_temp.id('R1-3');
begin
  perform pg_temp.egal(pg_temp.mot(f), 'Rejetée', 'R1.3 : une facture refusée est Rejetée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'agence', %L)$q$, f, pg_temp.id('AG1'))), 'facture_deja_decidee', 'R1.3 : plus aucune case ne se valide sur une facture refusée');
end $$;

-- ------------------------------------------------------------------ R1.6 : chantier validé AVANT l'agence, reporté à l'acceptation dans la même transaction
do $$
declare f uuid := pg_temp.fa('R1-6');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.valider(f, 'chantier', pg_temp.id('X')::text);
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = f), null::uuid, 'R1.6 : la validation seule n''écrit rien dans l''identité');
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.6 : chantier validé, agence non = En cours');
end $$;
-- L'acceptation par la porte existante (decider_facture, inchangée), sans chantier : le report se fait au commit de CETTE transaction.
do $$ begin perform public.decider_facture(pg_temp.id('R1-6'), 'accepter', pg_temp.id('AG1'), null, null, null, 'alice@exemple.test'); end $$;
do $$
declare f uuid := pg_temp.id('R1-6');
begin
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = f), pg_temp.id('X'), 'R1.6 : à l''acceptation, le chantier validé est reporté dans l''identité');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and action = 'relier_chantier' and qui = 'alice@exemple.test'), 1,
    'R1.6 : le report passe par la liaison existante (005), journalisée au nom de la personne qui accepte');
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'acceptee/2/2/- Traitée', 'R1.6 : acceptée : agence et chantier décidés = Traitée');
  perform pg_temp.egal((select valide_par from public.factures_cases_ia where facture_id = f and case_code = 'agence'), 'alice@exemple.test',
    'R1.4 (règle 4) : l''agence choisie à l''acceptation compte comme validée par la personne qui a décidé (lue dans les décisions)');
end $$;
-- Un chantier validé puis terminé avant l'acceptation : l'acceptation passe quand même, la facture reste sans chantier.
do $$
declare f uuid := pg_temp.fa('R1-6b');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'chantier', %L)$q$, f, pg_temp.id('T'))), 'chantier_ferme', 'R1.6 : un chantier terminé ne se valide pas');
  perform pg_temp.valider(f, 'chantier', pg_temp.id('Y')::text);
end $$;
select public.modifier_chantier(pg_temp.id('Y'), '{"statut": "termine"}'::jsonb, 'alice@exemple.test');
do $$ begin perform public.decider_facture(pg_temp.id('R1-6b'), 'accepter', pg_temp.id('AG1'), null, null, null, 'alice@exemple.test'); end $$;
do $$ begin
  perform pg_temp.egal((select public.statut_facture_ia(pg_temp.id('R1-6b')) || '/' || coalesce(chantier_id::text, 'sans') from public.factures_identite where id = pg_temp.id('R1-6b')), 'acceptee/sans',
    'R1.6 : chantier terminé entre-temps : l''acceptation n''échoue pas, la facture reste sans chantier');
end $$;
select public.modifier_chantier(pg_temp.id('Y'), '{"statut": "en_cours"}'::jsonb, 'alice@exemple.test');

-- ------------------------------------------------------------------ R1.7, R1.8, R1.9, R1.10, R1.11 : propositions, validations, cadenas
do $$
declare f uuid := pg_temp.fa('R1-7');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  -- Une proposition de l'IA (R3 la fera ; ici posée par la voie du robot des règles).
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values
    ('achatsfactures', 'agence', 'facture', f::text, pg_temp.id('AG1')::text, 'manuel', 'lecture'),
    ('achatsfactures', 'chantier', 'facture', f::text, pg_temp.id('X')::text, 'manuel', 'lecture');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.mot(f), 'À traiter', 'R1.7 : une proposition n''est pas une décision');
  perform pg_temp.valider(f, 'agence', pg_temp.id('AG1')::text);
  perform pg_temp.valider(f, 'chantier', pg_temp.id('Y')::text);
  perform pg_temp.egal((select string_agg(p.case_code || ':' || v.origine || ':' || coalesce(v.juste::text, '-') || ':' || v.par_ou || ':' || v.valide_par, ',' order by p.case_code)
                          from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p.objet_cle = f::text),
    'agence:ia_validee:true:ecran:alice@exemple.test,chantier:personne:false:ecran:alice@exemple.test', 'R1.7 : gardée = ia_validee (juste) ; autre valeur = personne (pas juste)');
  perform pg_temp.egal((select valeur_proposee from public.factures_cases_ia where facture_id = f and case_code = 'chantier'), pg_temp.id('X')::text, 'R1.7 : la valeur proposée reste en base');
  -- R1.8 : changer la valeur ensuite (crayon) ajoute une ligne ; la valeur courante est la dernière.
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', pg_temp.id('X')::text) ->> 'validees', '1', 'R1.8 : changer la valeur ajoute une ligne');
  perform pg_temp.egal((select valeur_courante || ':' || origine from public.factures_cases_ia where facture_id = f and case_code = 'chantier'), pg_temp.id('X')::text || ':ia_validee', 'R1.8 : la valeur courante est la dernière');
  perform pg_temp.egal(pg_temp.nb('validations_ia', f), 3, 'R1.8 : trois lignes, rien d''écrasé');
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', pg_temp.id('X')::text) ->> 'inchangees', '1', 'R1.8 : la même valeur redonnée n''ajoute rien');
  -- R1.9 : valeur périmée = « a changé », rien n'est écrit (tout ou rien, même avec une autre case juste).
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.valider_cases_ia(%L, jsonb_build_array(pg_temp.c(%L, 'agence', %L),
      jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun', 'valeur_affichee', %L, 'proposition_attendue', %L, 'pause_attendue', null)))$q$,
      f, f, pg_temp.id('AG2'), pg_temp.id('Y'), pg_temp.id('X'))), 'a_change', 'R1.9 : une valeur affichée périmée est refusée « a changé »');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.valider_cases_ia(%L, jsonb_build_array(jsonb_build_object('case_code', 'agence', 'valeur', %L,
      'valeur_affichee', %L, 'proposition_attendue', null, 'pause_attendue', null)))$q$, f, pg_temp.id('AG2'), pg_temp.id('AG1'))), 'a_change', 'R1.9 : une proposition périmée aussi');
  perform pg_temp.egal(pg_temp.nb('validations_ia', f), 3, 'R1.9 : rien n''est écrit');
  -- R1.10 : une proposition n'est jamais recalculée après la première validation.
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'agence', 'facture', %L, %L, 'manuel', 'relecture')$q$,
    f, pg_temp.id('AG2'))), 'proposition_figee', 'R1.10 : une case validée ne reçoit plus de proposition');
  -- R1.11 : ia_auto refusé à porte pour tout acteur sauf robot:regles.
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé à une personne');
  perform pg_temp.devant('espace-a', 'robot:courrier', 'robot:courrier');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé au robot du courrier');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé à une personne qui prendrait la voie du robot');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine, valide_par) select id, %L, 'personne', 'alice@exemple.test' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG2'), f)), 'validation_voie_refusee', 'R1.11 : le robot ne valide pas « comme une personne » (valide_par est posé par la base)');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine, juste) select id, 'aucun', 'ia_validee', true from public.propositions_ia where objet_cle = %L and case_code = 'chantier' order by ordre desc limit 1$q$, f)),
    'origine_incoherente', 'R1.7 : « proposition gardée » avec une autre valeur est refusé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.assurer_cases_facture(%L, 'arrivee')$q$, pg_temp.fa('R1-n8n'))), 'proposition_voie_refusee', 'R1.18 : par la voie n8n, aucune case n''est posée');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
end $$;
-- R1.10 : rouvrir la facture remet les cases « à valider » avec leur dernière valeur, sans rien effacer.
do $$ begin perform public.decider_facture(pg_temp.id('R1-7'), 'accepter', pg_temp.id('AG1'), pg_temp.id('X'), null, null, 'alice@exemple.test'); end $$;
do $$ begin perform public.rouvrir_facture(pg_temp.id('R1-7'), 'Erreur de saisie inventée', 'alice@exemple.test'); end $$;
do $$
declare f uuid := pg_temp.id('R1-7');
begin
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/0/-', 'R1.10 : rouverte : les cases redeviennent « à valider »');
  perform pg_temp.egal((select derniere_valeur from public.factures_cases_ia where facture_id = f and case_code = 'chantier'), pg_temp.id('X')::text, 'R1.10 : avec leur dernière valeur');
  perform pg_temp.egal(pg_temp.nb('validations_ia', f), 3, 'R1.10 : l''historique reste');
  perform pg_temp.valider(f, 'chantier', pg_temp.id('X')::text);
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.10 : la même valeur se revalide après la réouverture');
end $$;

-- ------------------------------------------------------------------ R1.4, R1.5, R1.17 : anciennes factures, rattrapage, ordre en bloc
do $$
declare f_old uuid := pg_temp.fa('R1-old-acc'); f_av uuid := pg_temp.fa('R1-old-av'); f_ref uuid := pg_temp.fa('R1-old-ref'); f_test uuid := pg_temp.fa('R1-old-test'); f_old2 uuid := pg_temp.fa('R1-old-acc2');
begin
  perform pg_temp.accepter_n8n(f_old);
  perform pg_temp.accepter_n8n(f_old2);
  perform pg_temp.accepter_n8n(f_test);
  perform public.marquer_test_facture(f_test, true, 'alice@exemple.test');
  perform public.decider_facture(f_ref, 'refuser', null, null, 'Doublon inventé', null, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.etat(f_old) || ' ' || pg_temp.mot(f_old), 'acceptee/0/0/- À traiter', 'R1.4 : une ancienne acceptée sans ligne, non marquée = À traiter');
end $$;
-- Les « anciennes » décisions sont vieillies de 3 jours (geste de TEST seulement, propriétaire de la table, cadenas levés le temps d'une instruction) :
-- l'ordre en bloc ne prend que les factures acceptées AVANT une date passée.
reset role;
alter table public.factures_decisions disable trigger user;
update public.factures_decisions set decide_le = decide_le - interval '3 days'
 where facture_id in (select pg_temp.id(x) from unnest(array['R1-old-acc', 'R1-old-acc2', 'R1-old-test', 'R1-old-ref']) x);
alter table public.factures_decisions enable trigger user;
set role porte;
do $$
declare f_old uuid := pg_temp.id('R1-old-acc'); f_av uuid := pg_temp.id('R1-old-av'); f_ref uuid := pg_temp.id('R1-old-ref'); n int; avant text := pg_temp.comptage(); r jsonb;
begin
  -- R1.5 : le rattrapage pose les cases des « à valider » sans ligne, jamais d'une acceptée ou refusée, jamais une validation.
  n := public.rattraper_cases_factures(200);
  perform pg_temp.egal(n >= 1, true, 'R1.5 : le rattrapage pose au moins une facture');
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f_av) || '/' || pg_temp.nb('validations_ia', f_av), '2/0', 'R1.5 : la « à valider » reçoit ses deux cases (valeur nulle), aucune validation inventée');
  perform pg_temp.egal((select count(*)::int from public.propositions_ia where objet_cle = f_av::text and (valeur_proposee is not null or declencheur <> 'rattrapage')), 0, 'R1.5 : valeur nulle, déclencheur « rattrapage »');
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f_old) + pg_temp.nb('propositions_ia', f_ref), 0, 'R1.5 : une acceptée ou une refusée n''est jamais touchée');
  perform pg_temp.egal(pg_temp.mot(f_av), 'À traiter', 'R1.5 : puis le calcul normal');
  perform pg_temp.egal(public.rattraper_cases_factures(200), 0, 'R1.5 : un second passage ne fait rien');
  -- R1.17 : l'essai (empreinte nulle) ne change rien.
  avant := pg_temp.comptage();
  r := public.marquer_traitee_ia_bloc(current_date, null, null);
  perform pg_temp.egal(pg_temp.comptage(), avant, 'R1.17 : l''essai ne change rien (comptage identique)');
  perform pg_temp.egal(r ->> 'nombre', '2', 'R1.17 : deux anciennes acceptées concernées (la facture de test, celles qui ont des cases sont exclues)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc(current_date, null, 'empreinte-fausse')$q$)), 'essai_perime', 'R1.17 : une empreinte périmée est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc(current_date + 1, null, null)$q$)), 'filtre_invalide', 'R1.17 : la date doit être passée');
  perform pg_temp.egal((public.marquer_traitee_ia_bloc(current_date, gen_random_uuid(), null) ->> 'nombre'), '0', 'R1.17 : un autre fournisseur : aucune facture concernée');
  perform set_config('r1.empreinte', r ->> 'empreinte', false);
end $$;
-- L'ordre réel (avec l'empreinte de l'essai), puis ses vérifications (dans une autre transaction).
do $$
declare r jsonb := public.marquer_traitee_ia_bloc(current_date, null, current_setting('r1.empreinte'));
begin
  perform pg_temp.egal(r ->> 'nombre', '2', 'R1.17 : l''ordre marque les deux factures');
  perform set_config('r1.lot', r ->> 'lot_id', false);
end $$;
do $$
declare f_old uuid := pg_temp.id('R1-old-acc'); lot uuid := current_setting('r1.lot')::uuid;
begin
  perform pg_temp.egal(pg_temp.etat(f_old) || ' ' || pg_temp.mot(f_old), 'acceptee/0/0/marquee Traitée', 'R1.4 : marquée par l''ordre en bloc = Traitée');
  perform pg_temp.egal(pg_temp.nb('marques_traitee_ia', pg_temp.id('R1-old-test')), 0, 'R1.17 : la facture de test est exclue');
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and action = 'poser' and par_ou = 'ecran' and cree_par = 'alice@exemple.test'), 2, 'R1.17 : une ligne par facture, un même lot');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j join public.marques_traitee_ia m on m.id = j.enregistrement_id where j.table_nom = 'marques_traitee_ia' and m.lot_id = lot), 2,
    'R1.17 : une ligne de journal par facture');
  perform pg_temp.egal((public.marquer_traitee_ia_bloc(current_date, null, null) ->> 'nombre'), '0', 'R1.17 : les factures déjà marquées sont exclues (ordre sans facture : 0)');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '2', 'R1.17 : l''annulation ajoute une ligne « annuler » par facture du lot');
  perform pg_temp.egal(pg_temp.mot(f_old), 'À traiter', 'R1.17 : après l''annulation, À traiter');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '0', 'R1.17 : une seconde annulation ne fait rien');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('R1-6'))),
    'marque_facture_avec_cases', 'R1.17 : une facture qui a ses cases ne se marque pas');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('R1-old-av'))),
    'marque_facture_non_acceptee', 'R1.17 : une facture « à valider » ne se marque pas');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc(current_date, null, %L)$q$, current_setting('r1.empreinte'))), 'marque_voie_refusee', 'R1.17 : refusé par la voie d''un assistant');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
end $$;

-- ------------------------------------------------------------------ R1.13 : « N sur M » (première validation de chaque proposition, ia_auto écartées)
do $$
declare i int; f uuid; four uuid := pg_temp.id('FO');
begin
  perform pg_temp.egal((select validees || '/' || jugees from public.fiabilite_suggestions_ia('achatsfactures', 'agence', gen_random_uuid(), 20)), '0/0', 'R1.13 : aucune suggestion jugée = 0 sur 0 (« – ⓘ » à l''écran)');
  for i in 1..22 loop
    f := pg_temp.fa('R1-N' || i);
    perform public.assurer_cases_facture(f, 'arrivee');
    perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
    insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'agence', 'facture', f::text, pg_temp.id('AG1')::text, 'manuel', 'lecture');
    perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
    perform pg_temp.valider(f, 'agence', case when i <= 5 then pg_temp.id('AG2') else pg_temp.id('AG1') end::text);
    if i = 22 then perform pg_temp.valider(f, 'agence', pg_temp.id('AG2')::text); end if;   -- une seconde validation (crayon) ne change pas le jugement
  end loop;
  -- Une validation automatique (robot des règles) : écartée du compte.
  f := pg_temp.fa('R1-auto');
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'agence', 'facture', f::text, pg_temp.id('AG1')::text, 'auto', 'lecture');
  insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, pg_temp.id('AG1')::text, 'ia_auto' from public.propositions_ia where objet_cle = f::text and case_code = 'agence' order by ordre desc limit 1;
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
  perform pg_temp.egal((select validees || '/' || jugees from public.fiabilite_suggestions_ia('achatsfactures', 'agence', four, 20)), '17/20', 'R1.13 : 17 validées sur les 20 dernières jugées (ia_auto écartée, première validation de chaque proposition)');
  perform pg_temp.egal((select validees || '/' || jugees from public.fiabilite_suggestions_ia('achatsfactures', 'agence', four, 5)), '5/5', 'R1.13 : 5 sur les 5 dernières');
  perform pg_temp.egal((select origine from public.factures_cases_ia where facture_id = f and case_code = 'agence'), 'ia_auto', 'R1.13 : l''étiquette « validée automatiquement » se lit dans la vue');
end $$;

-- ------------------------------------------------------------------ R1.16 : ajout seul et droits ; isolement des espaces
reset role;
do $$
declare t text; r text;
begin
  foreach t in array array['propositions_ia', 'validations_ia', 'marques_traitee_ia'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('update public.%I set cree_le = cree_le', t)), 'ajout_seul', 'R1.16 : ' || t || ' : une modification est refusée');
    perform pg_temp.egal(pg_temp.detail_de(format('delete from public.%I', t)), 'suppression_interdite', 'R1.16 : ' || t || ' : une suppression est refusée');
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || t, 'select') or has_table_privilege(r, 'public.' || t, 'insert'), false, 'R1.16 : ' || r || ' n''a aucun droit sur ' || t);
    end loop;
    perform pg_temp.egal(has_table_privilege('porte', 'public.' || t, 'insert') and not has_table_privilege('porte', 'public.' || t, 'update') and not has_table_privilege('porte', 'public.' || t, 'delete'), true,
      'R1.16 : porte ajoute seulement dans ' || t);
  end loop;
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.factures_etat_ia', 'select') or has_table_privilege(r, 'public.factures_cases_ia', 'select')
      or has_function_privilege(r, 'public.assurer_cases_facture(uuid, text)', 'execute') or has_function_privilege(r, 'public.valider_cases_ia(uuid, jsonb)', 'execute')
      or has_function_privilege(r, 'public.marquer_traitee_ia_bloc(date, uuid, text)', 'execute'), false, 'R1.16 : ' || r || ' ne lit pas les vues et n''appelle aucune porte');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in
    ('assurer_cases_facture', 'poser_cases_facture_ia', 'rattraper_cases_factures', 'valider_cases_ia', 'marquer_traitee_ia_bloc', 'annuler_traitee_ia_bloc', 'fiabilite_suggestions_ia', 'reporter_chantier_valide_ia')), 0,
    'R1.16 : aucune fonction « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() where nom_table in ('propositions_ia', 'validations_ia', 'marques_traitee_ia')), 3, 'R1.16 : les trois tables sont au registre');
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated), 0, 'R1.16 : toutes les contraintes de liste fermée sont validées');
end $$;
select pg_temp.devant('espace-b', 'bob@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.propositions_ia) + (select count(*)::int from public.validations_ia) + (select count(*)::int from public.marques_traitee_ia), 0,
    'R1.16 : un autre espace ne voit aucune ligne');
  perform pg_temp.egal((select count(*)::int from public.factures_etat_ia where cases_attendues > 0), 0, 'R1.16 : ni dans les vues');
end $$;

-- ------------------------------------------------------------------ Retour arrière : plus d'écriture ; la lecture et les lignes restent ; puis la migration remet tout.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/104-revenir.sql
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.assurer_cases_facture(%L, 'arrivee')$q$, pg_temp.fa('R1-R'))), 'sqlstate:42501', 'R1.R : après le retour arrière, plus aucune case posée');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('R1-1')), 'Traitée', 'R1.R : les lignes et la lecture restent');
end $$;
reset role;
\ir ../migrations/104_etat_factures_ia.sql
\ir aides.inc
select pg_temp.devant('espace-a', 'alice@exemple.test', 'ecran');
set role porte;
do $$ begin perform pg_temp.egal(public.assurer_cases_facture(pg_temp.id('R1-R'), 'arrivee'), 2, 'R1.R : la migration rejouée rend l''écriture'); end $$;
reset role;
select pg_temp.entrer(null, '');
select set_config('app.par_ou', '', false);
