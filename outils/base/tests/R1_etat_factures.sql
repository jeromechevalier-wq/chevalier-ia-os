-- R1 : l'ÉTAT d'une facture calculé d'après ses cases (migration 104, moteur de règles, PR R1). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses
-- personne1@exemple.fr et personne2@exemple.fr, « Fournisseur R1 », chantiers « Chantier R1 … »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du
-- brief (R1.1 à R1.19). Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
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
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG1'), decide_par = 'personne1@exemple.fr', decide_par_id = gen_random_uuid() where id = p_f;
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
              when e.marquee_traitee then 'Traitée'   -- 109 : toute facture non refusée marquée
              when e.cases_attendues = 0 or e.cases_decidees = 0 then 'À traiter'
              when e.cases_decidees < e.cases_attendues then 'En cours'
              else 'Traitée' end
    from public.factures_etat_ia e where e.facture_id = p_f
$$;
-- Le nombre de réponses « Où » de toute la facture (affectations, 100).
create or replace function pg_temp.nb_ou(p_f uuid) returns integer language sql as $$
  select count(*)::int from public.affectations_achats a where a.facture_id = p_f and a.question = 'ou' and a.niveau = 'facture'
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
    perform pg_temp.devant(e, case e when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end);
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
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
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
    'agence:-:manuel:arrivee:-:ecran:personne1@exemple.fr,chantier:-:manuel:arrivee:-:ecran:personne1@exemple.fr', 'R1.1 : valeur nulle, réglage manuel par défaut, qui et par où posés par la base');
  perform pg_temp.egal(exists (select 1 from public.propositions_ia where objet_cle = f::text and case_code = 'bl'), false, 'R1.19 : module BL inactif : aucune ligne bl');
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/0/-', 'R1.1 : deux cases attendues, aucune décidée');
  perform pg_temp.egal(pg_temp.mot(f), 'À traiter', 'R1.1 : aucune case décidée = À traiter');
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', 'aucun') ->> 'validees', '1', 'R1.2 : « aucun chantier » se valide');
  perform pg_temp.egal((select reponse || ':' || origine || ':' || cree_par from public.affectations_achats where facture_id = f and question = 'ou' and niveau = 'facture'),
    'aucun:personne:personne1@exemple.fr', 'R1.2 : « Aucun chantier » est écrit comme la réponse « Où » de toute la facture (100), une seule vérité');
  perform pg_temp.egal(pg_temp.nb('validations_ia', f), 0, 'R1.2 : sans proposition de l''IA, rien dans validations_ia (rien à juger)');
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/1/-', 'R1.2 : « aucun chantier » validé compte comme décidé');
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.1 : une case sur deux = En cours');
  -- Point 5 de la relecture : l'agence se décide en acceptant ; jamais « Traitée » PAR SES CASES tant que la facture n'est pas acceptée (une marque de l'ordre « toutes restantes », 109, le peut).
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'agence', %L)$q$, f, pg_temp.id('AG1'))), 'agence_par_acceptation',
    'R1.1 : l''agence ne se valide pas seule : elle se choisit en acceptant la facture');
  perform pg_temp.egal(pg_temp.etat(f), 'a_valider/2/1/-', 'R1.1 : une facture à valider n''est jamais Traitée par ses cases');
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('R1-1'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$
declare f uuid := pg_temp.id('R1-1');
begin
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'acceptee/2/2/- Traitée', 'R1.1 : acceptée avec « Aucun chantier » explicite = Traitée');
  perform pg_temp.egal((select valeur_courante || ':' || origine || ':' || valide_par from public.factures_cases_ia where facture_id = f and case_code = 'agence'),
    pg_temp.id('AG1')::text || ':decision:personne1@exemple.fr', 'R1.4 (règle 4) : l''agence choisie à l''acceptation compte comme validée par la personne qui a décidé (lue dans les décisions)');
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = f), null::uuid, 'R1.2 : rien n''est écrit dans l''identité');
end $$;

-- R1.19 : le module BL devient actif : la case BL compte pour les factures arrivées APRÈS, pas pour les autres (cases figées). Remis à faux ensuite.
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
set role porte;
do $$
declare f uuid := pg_temp.fa('R1-BL'); f1 uuid := pg_temp.id('R1-1');
begin
  perform pg_temp.egal(public.assurer_cases_facture(f, 'arrivee'), 3, 'R1.19 : module BL actif : trois cases (agence, chantier, bl)');
  perform pg_temp.egal(pg_temp.etat(f1), 'acceptee/2/2/-', 'R1.19 : une facture arrivée avant garde ses deux cases (figées)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'bl', %L)$q$, f, pg_temp.id('X'))), 'valeur_invalide', 'R1.19 : aucune affectation de BL en R1 : seul « aucun »');
  perform pg_temp.valider(f, 'chantier', 'aucun');
  perform pg_temp.valider(f, 'bl', 'aucun');
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'a_valider/3/2/- En cours', 'R1.19 : la case BL compte : deux sur trois = En cours');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, mode_lu, declencheur) values ('achatsfactures', 'bl', 'facture', %L, 'manuel', 'arrivee')$q$, f1)),
    'case_non_attendue', 'R1.19 : une case ajoutée plus tard ne s''ajoute pas à une facture arrivée avant');
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('R1-BL'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$ begin perform pg_temp.egal(pg_temp.etat(pg_temp.id('R1-BL')) || ' ' || pg_temp.mot(pg_temp.id('R1-BL')), 'acceptee/3/3/- Traitée', 'R1.19 : « Aucun BL » validé, puis acceptée : Traitée'); end $$;
reset role;
create or replace function public.module_bl_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
set role porte;

-- ------------------------------------------------------------------ R1.3 : refusée = Rejetée, quel que soit l'avancement
do $$
declare f uuid := pg_temp.fa('R1-3');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.valider(f, 'chantier', 'aucun');
  perform public.decider_facture(f, 'refuser', null, null, 'Doublon inventé', null, 'personne1@exemple.fr');
end $$;
do $$
declare f uuid := pg_temp.id('R1-3');
begin
  perform pg_temp.egal(pg_temp.mot(f), 'Rejetée', 'R1.3 : une facture refusée est Rejetée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'chantier', %L)$q$, f, pg_temp.id('X'))), 'facture_rejetee', 'R1.3 : plus aucune case ne se valide sur une facture refusée');
end $$;

-- ------------------------------------------------------------------ R1.6 (réécrit à la relecture du 15/12) : le chantier est celui de la facture, jamais une seconde vérité
-- Acceptée SANS chantier ni réponse « Où » = En cours (« à relier », dessin 1, ligne B) ; avec un chantier ou « Aucun chantier » explicite = Traitée.
do $$
declare f uuid := pg_temp.fa('R1-6'); f2 uuid := pg_temp.fa('R1-6c'); f3 uuid := pg_temp.fa('R1-6d');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform public.assurer_cases_facture(f2, 'arrivee');
  perform public.assurer_cases_facture(f3, 'arrivee');
  perform pg_temp.valider(f, 'chantier', pg_temp.id('X')::text);
  perform pg_temp.egal((select reponse || ':' || chantier_id from public.affectations_achats where facture_id = f and question = 'ou' and niveau = 'facture'), 'chantier:' || pg_temp.id('X'),
    'R1.6 : le chantier choisi avant l''agence est la réponse « Où » de la facture (100)');
  perform pg_temp.egal(pg_temp.mot(f), 'En cours', 'R1.6 : chantier décidé, agence non = En cours');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'chantier', %L)$q$, f2, pg_temp.id('T'))), 'chantier_ferme', 'R1.6 : un chantier terminé ne se choisit pas');
end $$;
do $$ begin
  perform public.decider_facture(pg_temp.id('R1-6'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr');
  perform public.decider_facture(pg_temp.id('R1-6c'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr');
  perform public.decider_facture(pg_temp.id('R1-6d'), 'accepter', pg_temp.id('AG1'), pg_temp.id('Y'), null, null, 'personne1@exemple.fr');
end $$;
do $$
declare f uuid := pg_temp.id('R1-6'); f2 uuid := pg_temp.id('R1-6c'); f3 uuid := pg_temp.id('R1-6d');
begin
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'acceptee/2/2/- Traitée', 'R1.6 : acceptée avec la réponse « Où » d''un chantier = Traitée');
  perform pg_temp.egal((select valeur_courante || ':' || origine || ':' || valide_par from public.factures_cases_ia where facture_id = f and case_code = 'chantier'),
    pg_temp.id('X')::text || ':affectation:personne1@exemple.fr', 'R1.6 : la case chantier lit la réponse « Où » (qui l''a posée)');
  perform pg_temp.egal(pg_temp.etat(f2) || ' ' || pg_temp.mot(f2), 'acceptee/2/1/- En cours', 'R1.6 : acceptée SANS chantier ni réponse « Où » = En cours (à relier), jamais Traitée');
  perform pg_temp.egal((select coalesce(valeur_courante, '-') || ':' || decidee from public.factures_cases_ia where facture_id = f2 and case_code = 'chantier'), '-:false', 'R1.6 : chantier « à relier »');
  perform pg_temp.egal(pg_temp.etat(f3) || ' ' || pg_temp.mot(f3), 'acceptee/2/2/- Traitée', 'R1.6 : acceptée avec un chantier relié = Traitée');
  perform pg_temp.egal((select valeur_courante || ':' || origine || ':' || coalesce(valide_par, '-') from public.factures_cases_ia where facture_id = f3 and case_code = 'chantier'),
    pg_temp.id('Y')::text || ':chantier_relie:-', 'R1.6 : le chantier relié par l''ancien chemin compte (auteur inconnu de la vue : « ancien circuit » à l''écran)');
end $$;
-- Après l'acceptation : la personne relie le chantier par la case (même porte d'AF1) : la facture passe Traitée, sans aucune ligne dans validations_ia.
do $$
declare f2 uuid := pg_temp.id('R1-6c');
begin
  perform pg_temp.egal(pg_temp.valider(f2, 'chantier', 'aucun') ->> 'validees', '1', 'R1.6 : « Aucun chantier » se choisit aussi sur une facture acceptée');
  perform pg_temp.egal(pg_temp.etat(f2) || ' ' || pg_temp.mot(f2), 'acceptee/2/2/- Traitée', 'R1.6 : acceptée + « Aucun chantier » explicite = Traitée');
  perform pg_temp.egal(pg_temp.nb('validations_ia', f2), 0, 'R1.6 : validations_ia ne garde que « l''IA avait-elle raison » (aucune proposition ici)');
  perform pg_temp.egal(exists (select 1 from pg_trigger where tgname = 'zz_reporter_chantier_ia'), false, 'R1.6 : plus de déclencheur de report à l''acceptation');
end $$;

-- ------------------------------------------------------------------ R1.7, R1.8, R1.9, R1.10, R1.11 : propositions, validations, cadenas
do $$
declare f uuid := pg_temp.fa('R1-7'); g uuid := pg_temp.fa('R1-7b');
begin
  perform public.assurer_cases_facture(f, 'arrivee');
  perform public.assurer_cases_facture(g, 'arrivee');
  -- Une proposition de l'IA (R3 la fera ; ici posée par la voie du robot des règles).
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values
    ('achatsfactures', 'agence', 'facture', f::text, pg_temp.id('AG1')::text, 'manuel', 'lecture'),
    ('achatsfactures', 'chantier', 'facture', f::text, pg_temp.id('X')::text, 'manuel', 'lecture'),
    ('achatsfactures', 'chantier', 'facture', g::text, pg_temp.id('X')::text, 'manuel', 'lecture');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
  perform pg_temp.egal(pg_temp.mot(f), 'À traiter', 'R1.7 : une proposition n''est pas une décision');
  perform pg_temp.valider(f, 'chantier', pg_temp.id('X')::text);
  perform pg_temp.valider(g, 'chantier', pg_temp.id('Y')::text);
  perform pg_temp.egal((select string_agg(case when p.objet_cle = f::text then 'f' else 'g' end || ':' || v.origine || ':' || coalesce(v.juste::text, '-') || ':' || v.par_ou || ':' || v.valide_par, ','
                                           order by p.objet_cle = f::text desc)
                          from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p.objet_cle in (f::text, g::text)),
    'f:ia_validee:true:ecran:personne1@exemple.fr,g:personne:false:ecran:personne1@exemple.fr', 'R1.7 : gardée = ia_validee (juste) ; autre valeur = personne (pas juste)');
  perform pg_temp.egal((select valeur_proposee from public.factures_cases_ia where facture_id = g and case_code = 'chantier'), pg_temp.id('X')::text, 'R1.7 : la valeur proposée reste en base');
  -- R1.8 : changer la valeur ensuite (crayon) ajoute une réponse « Où » ; la valeur courante est la dernière ; la justesse reste celle du premier jugement.
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', pg_temp.id('Y')::text) ->> 'validees', '1', 'R1.8 : changer la valeur ajoute une ligne');
  perform pg_temp.egal((select valeur_courante from public.factures_cases_ia where facture_id = f and case_code = 'chantier'), pg_temp.id('Y')::text, 'R1.8 : la valeur courante est la dernière');
  perform pg_temp.egal(pg_temp.nb_ou(f) || '/' || pg_temp.nb('validations_ia', f), '2/1', 'R1.8 : deux réponses « Où », rien d''écrasé ; un seul jugement de l''IA');
  perform pg_temp.egal(pg_temp.valider(f, 'chantier', pg_temp.id('Y')::text) ->> 'inchangees', '1', 'R1.8 : la même valeur redonnée n''ajoute rien');
  -- R1.9 : valeur périmée = « a changé », rien n'est écrit ; tout ou rien (une case juste suivie d'une case refusée : rien).
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.valider_cases_ia(%L, jsonb_build_array(jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun',
      'valeur_affichee', %L, 'proposition_attendue', %L, 'pause_attendue', null)))$q$, f, pg_temp.id('X'), pg_temp.id('X'))), 'a_change', 'R1.9 : une valeur affichée périmée est refusée « a changé »');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.valider_cases_ia(%L, jsonb_build_array(jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun',
      'valeur_affichee', %L, 'proposition_attendue', null, 'pause_attendue', null)))$q$, f, pg_temp.id('Y'))), 'a_change', 'R1.9 : une proposition périmée aussi');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.valider_cases_ia(%L, jsonb_build_array(pg_temp.c(%L, 'chantier', 'aucun'), pg_temp.c(%L, 'agence', %L)))$q$,
      f, f, f, pg_temp.id('AG1'))), 'agence_par_acceptation', 'R1.9 : tout ou rien : la seconde case refusée annule la première');
  perform pg_temp.egal(pg_temp.nb_ou(f) || '/' || pg_temp.nb('validations_ia', f), '2/1', 'R1.9 : rien n''est écrit');
  -- R1.10 : une proposition n'est jamais recalculée après la première validation.
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'chantier', 'facture', %L, %L, 'manuel', 'relecture')$q$,
    f, pg_temp.id('Y'))), 'proposition_figee', 'R1.10 : une case jugée ne reçoit plus de proposition');
  -- R1.11 : ia_auto refusé à porte pour tout acteur sauf robot:regles.
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé à une personne');
  perform pg_temp.devant('espace-a', 'robot:courrier', 'robot:courrier');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé au robot du courrier');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, %L, 'ia_auto' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG1'), f)), 'ia_auto_robot_seulement', 'R1.11 : ia_auto refusé à une personne qui prendrait la voie du robot');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine, valide_par) select id, %L, 'personne', 'personne1@exemple.fr' from public.propositions_ia where objet_cle = %L and case_code = 'agence' order by ordre desc limit 1$q$,
    pg_temp.id('AG2'), f)), 'validation_voie_refusee', 'R1.11 : le robot ne valide pas « comme une personne » (valide_par est posé par la base)');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.validations_ia (proposition_id, valeur_retenue, origine, juste) select id, 'aucun', 'ia_validee', true from public.propositions_ia where objet_cle = %L and case_code = 'chantier' order by ordre desc limit 1$q$, g)),
    'origine_incoherente', 'R1.7 : « proposition gardée » avec une autre valeur est refusé');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.assurer_cases_facture(%L, 'arrivee')$q$, pg_temp.fa('R1-n8n'))), 'proposition_voie_refusee', 'R1.18 : par la voie n8n, aucune case n''est posée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select pg_temp.valider(%L, 'chantier', 'aucun')$q$, f)), 'voie_refusee', 'R1.18 : par la voie n8n, aucune case ne se valide');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
end $$;
-- R1.10 : rouvrir la facture remet l'agence « à choisir », sans rien effacer ; le chantier reste celui de la facture (sa réponse « Où »).
do $$ begin perform public.decider_facture(pg_temp.id('R1-7'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$ begin perform pg_temp.egal(pg_temp.mot(pg_temp.id('R1-7')), 'Traitée', 'R1.10 : acceptée, chantier choisi = Traitée'); end $$;
do $$ begin perform public.rouvrir_facture(pg_temp.id('R1-7'), 'Erreur de saisie inventée', 'personne1@exemple.fr'); end $$;
do $$
declare f uuid := pg_temp.id('R1-7');
begin
  perform pg_temp.egal(pg_temp.etat(f) || ' ' || pg_temp.mot(f), 'a_valider/2/1/- En cours', 'R1.10 : rouverte : l''agence redevient « à choisir », le chantier reste');
  perform pg_temp.egal(pg_temp.nb_ou(f) || '/' || pg_temp.nb('validations_ia', f), '2/1', 'R1.10 : l''historique reste');
end $$;

-- ------------------------------------------------------------------ R1.4, R1.5, R1.17 : anciennes factures, rattrapage, ordre en bloc
do $$
declare f_old uuid := pg_temp.fa('R1-old-acc'); f_av uuid := pg_temp.fa('R1-old-av'); f_ref uuid := pg_temp.fa('R1-old-ref'); f_test uuid := pg_temp.fa('R1-old-test'); f_old2 uuid := pg_temp.fa('R1-old-acc2');
  f_new uuid := pg_temp.fa('R1-new-acc');
begin
  perform pg_temp.accepter_n8n(f_new);
  perform pg_temp.accepter_n8n(f_old);
  perform pg_temp.accepter_n8n(f_old2);
  perform pg_temp.accepter_n8n(f_test);
  perform public.marquer_test_facture(f_test, true, 'personne1@exemple.fr');
  perform public.decider_facture(f_ref, 'refuser', null, null, 'Doublon inventé', null, 'personne1@exemple.fr');
  perform pg_temp.egal(pg_temp.etat(f_old) || ' ' || pg_temp.mot(f_old), 'acceptee/0/0/- À traiter', 'R1.4 : une ancienne acceptée sans ligne, non marquée = À traiter');
end $$;
-- Les « anciennes » factures et leurs décisions sont vieillies de 3 jours, AVANT l'installation de 104 (geste de TEST seulement, propriétaire des tables, cadenas levés
-- le temps d'une instruction) : l'ordre en bloc ne prend que les factures acceptées avant une date passée ; le rattrapage ne prend que les acceptées arrivées après l'installation.
reset role;
alter table public.factures_decisions disable trigger user;
update public.factures_decisions set decide_le = decide_le - interval '3 days'
 where facture_id in (select pg_temp.id(x) from unnest(array['R1-old-acc', 'R1-old-acc2', 'R1-old-test', 'R1-old-ref', 'R1-old-av']) x);
alter table public.factures_decisions enable trigger user;
alter table public.factures_identite disable trigger user;
update public.factures_identite set cree_le = least(cree_le, public.r1_installee_le()) - interval '3 days'
 where id in (select pg_temp.id(x) from unnest(array['R1-old-acc', 'R1-old-acc2', 'R1-old-test', 'R1-old-ref', 'R1-old-av']) x);
alter table public.factures_identite enable trigger user;
set role porte;
do $$
declare f_old uuid := pg_temp.id('R1-old-acc'); f_av uuid := pg_temp.id('R1-old-av'); f_ref uuid := pg_temp.id('R1-old-ref'); f_new uuid := pg_temp.id('R1-new-acc'); n int; i int; avant text := pg_temp.comptage(); r jsonb;
begin
  -- R1.5 : le rattrapage pose les cases des « à valider » sans ligne, jamais d'une acceptée ou refusée, jamais une validation.
  n := public.rattraper_cases_factures(200);
  perform pg_temp.egal(n >= 1, true, 'R1.5 : le rattrapage pose au moins une facture');
  for i in 1..50 loop exit when public.rattraper_cases_factures(200) = 0; end loop;   -- les autres fichiers de test laissent des factures : jusqu'au bout
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f_av) || '/' || pg_temp.nb('validations_ia', f_av), '2/0', 'R1.5 : la « à valider » reçoit ses deux cases (valeur nulle), aucune validation inventée');
  perform pg_temp.egal((select count(*)::int from public.propositions_ia where objet_cle = f_av::text and (valeur_proposee is not null or declencheur <> 'rattrapage')), 0, 'R1.5 : valeur nulle, déclencheur « rattrapage »');
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f_old) + pg_temp.nb('propositions_ia', f_ref), 0, 'R1.5 : une acceptée d''avant l''installation ou une refusée n''est jamais touchée');
  perform pg_temp.egal(pg_temp.nb('propositions_ia', f_new) || '/' || pg_temp.nb('validations_ia', f_new), '2/0', 'R1.5 : une acceptée arrivée APRÈS l''installation sans cases (n8n) reçoit les siennes');
  perform pg_temp.egal(pg_temp.etat(f_new) || ' ' || pg_temp.mot(f_new), 'acceptee/2/1/- En cours', 'R1.5 : puis elle suit le calcul normal (agence choisie, chantier à relier)');
  perform pg_temp.egal(pg_temp.mot(f_av), 'À traiter', 'R1.5 : puis le calcul normal');
  perform pg_temp.egal(public.rattraper_cases_factures(200), 0, 'R1.5 : un second passage ne fait rien');
  -- R1.17 : l'essai (fonction en lecture seule) ne change rien ; l'ordre sans empreinte est refusé.
  avant := pg_temp.comptage();
  r := public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null);
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, null)$q$)), 'essai_obligatoire', 'R1.17 : l''ordre sans l''empreinte de l''essai est refusé');
  perform pg_temp.egal((select p.provolatile from pg_proc p where p.oid = 'public.essayer_traitee_ia_bloc(date, uuid)'::regprocedure)::text, 's', 'R1.17 : l''essai est une fonction en lecture seule (stable)');
  perform pg_temp.egal(pg_temp.comptage(), avant, 'R1.17 : l''essai ne change rien (comptage identique)');
  perform pg_temp.egal(r ->> 'nombre', '2', 'R1.17 : deux anciennes acceptées concernées (la facture de test, celles qui ont des cases sont exclues)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, 'empreinte-fausse')$q$)), 'essai_perime', 'R1.17 : une empreinte périmée est refusée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date + 1, null)$q$)), 'filtre_invalide', 'R1.17 : la date doit être passée');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, gen_random_uuid()) ->> 'nombre'), '0', 'R1.17 : un autre fournisseur : aucune facture concernée');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, pg_temp.id('FO')) ->> 'nombre'), '2', 'R1.17 : le fournisseur de la facture (lu par fournisseur_facture_ia) : les deux');
  perform set_config('r1.empreinte', r ->> 'empreinte', false);
end $$;
-- L'ordre réel (avec l'empreinte de l'essai), puis ses vérifications (dans une autre transaction).
do $$
declare r jsonb := public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, current_setting('r1.empreinte'));
begin
  perform pg_temp.egal(r ->> 'nombre', '2', 'R1.17 : l''ordre marque les deux factures');
  perform set_config('r1.lot', r ->> 'lot_id', false);
end $$;
do $$
declare f_old uuid := pg_temp.id('R1-old-acc'); lot uuid := current_setting('r1.lot')::uuid;
begin
  perform pg_temp.egal(pg_temp.etat(f_old) || ' ' || pg_temp.mot(f_old), 'acceptee/0/0/marquee Traitée', 'R1.4 : marquée par l''ordre en bloc = Traitée');
  perform pg_temp.egal(pg_temp.nb('marques_traitee_ia', pg_temp.id('R1-old-test')), 0, 'R1.17 : la facture de test est exclue');
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and action = 'poser' and par_ou = 'ecran' and cree_par = 'personne1@exemple.fr'), 2, 'R1.17 : une ligne par facture, un même lot');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j join public.marques_traitee_ia m on m.id = j.enregistrement_id where j.table_nom = 'marques_traitee_ia' and m.lot_id = lot), 2,
    'R1.17 : une ligne de journal par facture');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null) ->> 'nombre'), '0', 'R1.17 : les factures déjà marquées sont exclues (essai : 0)');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '2', 'R1.17 : l''annulation ajoute une ligne « annuler » par facture du lot');
  perform pg_temp.egal(pg_temp.mot(f_old), 'À traiter', 'R1.17 : après l''annulation, À traiter');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '0', 'R1.17 : une seconde annulation ne fait rien');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('R1-6'))),
    'marque_facture_avec_cases', 'R1.17 : une facture qui a ses cases ne se marque pas');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('R1-old-av'))),
    'marque_facture_non_acceptee', 'R1.17 : une facture « à valider » ne se marque pas');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'assistant');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, %L)$q$, current_setting('r1.empreinte'))), 'marque_voie_refusee', 'R1.17 : refusé par la voie d''un assistant');
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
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
    insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'chantier', 'facture', f::text, pg_temp.id('X')::text, 'manuel', 'lecture');
    perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
    perform pg_temp.valider(f, 'chantier', case when i <= 5 then pg_temp.id('Y') else pg_temp.id('X') end::text);
    if i = 22 then perform pg_temp.valider(f, 'chantier', pg_temp.id('Y')::text); end if;   -- un second choix (crayon) ne change pas le jugement
  end loop;
  -- Une validation automatique (robot des règles) : écartée du compte.
  f := pg_temp.fa('R1-auto');
  perform public.assurer_cases_facture(f, 'arrivee');
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'chantier', 'facture', f::text, pg_temp.id('X')::text, 'auto', 'lecture');
  insert into public.validations_ia (proposition_id, valeur_retenue, origine) select id, pg_temp.id('X')::text, 'ia_auto' from public.propositions_ia where objet_cle = f::text and case_code = 'chantier' order by ordre desc limit 1;
  perform pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
  perform pg_temp.egal((select validees || '/' || jugees from public.fiabilite_suggestions_ia('achatsfactures', 'chantier', four, 20)), '17/20', 'R1.13 : 17 validées sur les 20 dernières jugées (ia_auto écartée, première validation de chaque proposition)');
  perform pg_temp.egal((select validees || '/' || jugees from public.fiabilite_suggestions_ia('achatsfactures', 'chantier', four, 5)), '5/5', 'R1.13 : 5 sur les 5 dernières');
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
      or has_function_privilege(r, 'public.marquer_traitee_ia_bloc(date, uuid, text)', 'execute') or has_function_privilege(r, 'public.essayer_traitee_ia_bloc(date, uuid)', 'execute'), false, 'R1.16 : ' || r || ' ne lit pas les vues et n''appelle aucune porte');
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in
    ('assurer_cases_facture', 'poser_cases_facture_ia', 'rattraper_cases_factures', 'valider_cases_ia', 'marquer_traitee_ia_bloc', 'annuler_traitee_ia_bloc', 'fiabilite_suggestions_ia', 'essayer_traitee_ia_bloc', 'factures_bloc_traitee_ia')), 0,
    'R1.16 : aucune fonction « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_temp.registre() where nom_table in ('propositions_ia', 'validations_ia', 'marques_traitee_ia')), 3, 'R1.16 : les trois tables sont au registre');
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated), 0, 'R1.16 : toutes les contraintes de liste fermée sont validées');
end $$;
select pg_temp.devant('espace-b', 'personne2@exemple.fr', 'ecran');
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
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.assurer_cases_facture(%L, 'arrivee')$q$, pg_temp.fa('R1-R'))), 'sqlstate:42501', 'R1.R : après le retour arrière, plus aucune case posée');
  perform pg_temp.egal(pg_temp.detail_de('select count(*) from public.factures_etat_ia'), 'sqlstate:42501', 'R1.R : porte ne lit plus les vues (le serveur revient au repli)');
  perform pg_temp.egal(pg_temp.detail_de('select count(*) from public.factures_cases_ia'), 'sqlstate:42501', 'R1.R : ni la vue des cases');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null)$q$), 'sqlstate:42501', 'R1.R : plus d''essai d''ordre en bloc');
  perform pg_temp.egal((select count(*)::int from public.propositions_ia where objet_cle = pg_temp.id('R1-1')::text), 2, 'R1.R : les lignes restent');
end $$;
reset role;
do $$ begin perform pg_temp.egal(pg_temp.mot(pg_temp.id('R1-1')), 'Traitée', 'R1.R : la vue elle-même reste (propriétaire)'); end $$;
set role porte;
reset role;
\ir ../migrations/104_etat_factures_ia.sql
\ir aides.inc
select pg_temp.devant('espace-a', 'personne1@exemple.fr', 'ecran');
set role porte;
do $$ begin perform pg_temp.egal(public.assurer_cases_facture(pg_temp.id('R1-R'), 'arrivee'), 2, 'R1.R : la migration rejouée rend l''écriture'); end $$;
reset role;
select pg_temp.entrer(null, '');
select set_config('app.par_ou', '', false);
