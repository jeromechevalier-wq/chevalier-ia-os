-- 109 : l'ORDRE EN BLOC « Traitée » de TOUTES LES FACTURES RESTANTES (migration 109). Données INVENTÉES seulement (espace « espace-ob », adresse personne1@exemple.fr,
-- « Fournisseur OB »). Chaque message d'erreur commence par le numéro du critère du brief (OB.1 à OB.6). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js » puis « --comme-cloudsql ». Un espace À PART : l'ordre prend toutes les factures restantes de l'espace (les autres fichiers de test en laissent).
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007, 104 puis 109 : 007 redonne des droits à n8n et aux indicateurs sur TOUT ; 104 puis 109 doivent les reprendre (OB.4).
reset role;
select pg_temp.entrer('espace-ob', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/109_ordre_bloc_restantes.sql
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
create temp table p109 (nom text primary key, id uuid);
grant select, insert, update on p109 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p109 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p109 values (p, v) on conflict (nom) do update set id = excluded.id returning id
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
  values ('Fournisseur OB', p_nom, current_date - 3, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7109001'))))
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
-- Le mot affiché, même règle que js/modules/achatsfactures/etat-ia.js (109 : une marque en vigueur = Traitée pour toute facture non refusée).
create or replace function pg_temp.mot(p_f uuid) returns text language sql as $$
  select case when e.statut = 'refusee' then 'Rejetée'
              when e.marquee_traitee then 'Traitée'
              when e.cases_attendues = 0 or e.cases_decidees = 0 then 'À traiter'
              when e.cases_decidees < e.cases_attendues then 'En cours'
              else 'Traitée' end
    from public.factures_etat_ia e where e.facture_id = p_f
$$;
-- Les mots des six factures du jeu, dans l'ordre : acceptée sans cases, à valider sans cases, en cours, traitée par ses cases, refusée, de test.
create or replace function pg_temp.mots() returns text language sql as $$
  select string_agg(pg_temp.mot(pg_temp.id(x)), ',' order by o) from unnest(array['OB-acc', 'OB-av', 'OB-cours', 'OB-trait', 'OB-ref', 'OB-test']) with ordinality u(x, o)
$$;
create or replace function pg_temp.nb_marques(p_f uuid) returns integer language sql as $$ select count(*)::int from public.marques_traitee_ia where facture_id = p_f $$;
create or replace function pg_temp.marques() returns integer language sql as $$ select count(*)::int from public.marques_traitee_ia $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu d'essai : un fournisseur, une agence, six factures
set role porte;
select pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'ecran');
do $$
declare x record;
begin
  select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7109001'), 0), null, 'Fournisseur OB', 'Agence OB', 'Ville OB', 'personne1@exemple.fr') a;
  perform pg_temp.garder('AG1', x.agence_id);
  perform pg_temp.garder('FO', x.entreprise_id);
  perform pg_temp.accepter_n8n(pg_temp.fa('OB-acc'));                      -- acceptée, sans cases (ancien chemin)
  perform pg_temp.agence(pg_temp.fa('OB-av'));                             -- à valider, sans cases, agence connue
  perform pg_temp.fa('OB-sans');                                           -- à valider, SANS agence (OB.6)
  perform public.assurer_cases_facture(pg_temp.fa('OB-cours'), 'arrivee'); -- à valider, avec ses cases : chantier choisi = En cours, agence connue
  perform pg_temp.agence(pg_temp.id('OB-cours'));
  perform public.valider_cases_ia(pg_temp.id('OB-cours'), jsonb_build_array(jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun', 'valeur_affichee', null,
    'proposition_attendue', null, 'pause_attendue', null)));
  perform public.assurer_cases_facture(pg_temp.fa('OB-trait'), 'arrivee'); -- traitée par ses cases (chantier choisi, puis acceptée)
  perform public.valider_cases_ia(pg_temp.id('OB-trait'), jsonb_build_array(jsonb_build_object('case_code', 'chantier', 'valeur', 'aucun', 'valeur_affichee', null,
    'proposition_attendue', null, 'pause_attendue', null)));
  perform pg_temp.fa('OB-ref');
  perform pg_temp.fa('OB-test');
  perform public.marquer_test_facture(pg_temp.id('OB-test'), true, 'personne1@exemple.fr');
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OB-trait'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OB-ref'), 'refuser', null, null, 'Doublon inventé', null, 'personne1@exemple.fr'); end $$;
do $$ begin perform pg_temp.egal(pg_temp.mots(), 'À traiter,À traiter,En cours,Traitée,Rejetée,À traiter', 'préparation : les six états de départ'); end $$;

-- ------------------------------------------------------------------ OB.5 : l'ancien filtre (acceptée avant une date) marche comme avant, avec le cadenas de 109
-- La décision de « OB-acc » est vieillie de 3 jours (geste de TEST seulement, propriétaire des tables, cadenas levés le temps d'une instruction).
reset role;
alter table public.factures_decisions disable trigger user;
update public.factures_decisions set decide_le = decide_le - interval '3 days' where facture_id = pg_temp.id('OB-acc');
alter table public.factures_decisions enable trigger user;
set role porte;
do $$
declare r jsonb := public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null); m int := pg_temp.marques();
begin
  perform pg_temp.egal(r ->> 'nombre', '1', 'OB.5 : l''ancien filtre ne prend que l''acceptée sans cases (ni la « à valider », ni celles qui ont leurs cases)');
  r := public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, r ->> 'empreinte');
  perform pg_temp.egal(r ->> 'nombre', '1', 'OB.5 : l''ancien ordre marque l''acceptée');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-acc')), 'Traitée', 'OB.5 : marquée par l''ancien ordre = Traitée');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc((r ->> 'lot_id')::uuid) ->> 'nombre'), '1', 'OB.5 : l''ancien lot s''annule');
  perform pg_temp.egal(pg_temp.marques(), m + 2, 'OB.5 : une ligne « poser » puis une ligne « annuler »');
  -- Hors de l'ordre « toutes restantes », le cadenas garde les règles de 104.
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('OB-av'))),
    'marque_facture_non_acceptee', 'OB.5 : hors de l''ordre « toutes restantes », une « à valider » ne se marque pas (règle de 104)');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('OB-trait'))),
    'marque_facture_avec_cases', 'OB.5 : ni une facture qui a ses cases (règle de 104)');
end $$;

-- ------------------------------------------------------------------ OB.1 : l'essai = acceptées + à valider, sans les refusées, les tests, les déjà « Traitée »
do $$
declare r jsonb; avant int := pg_temp.marques();
begin
  r := public.essayer_traitee_ia_bloc_restantes(null);
  perform pg_temp.egal(r ->> 'nombre', '3', 'OB.1 : trois factures restantes (acceptée sans cases, à valider sans cases, en cours)');
  perform pg_temp.egal((r ->> 'acceptees') || '/' || (r ->> 'a_valider'), '1/2', 'OB.1 : dont une acceptée et deux à valider');
  perform pg_temp.egal(r ->> 'sans_agence', '1', 'OB.6 : la facture sans agence est exclue et comptée à part');
  perform pg_temp.egal(length(r ->> 'empreinte'), 32, 'OB.1 : une empreinte');
  perform pg_temp.egal(pg_temp.marques(), avant, 'OB.1 : l''essai n''écrit rien');
  perform pg_temp.egal((select p.provolatile from pg_proc p where p.oid = 'public.essayer_traitee_ia_bloc_restantes(uuid)'::regprocedure)::text, 's', 'OB.1 : l''essai est une fonction en lecture seule (stable)');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc_restantes(gen_random_uuid()) ->> 'nombre'), '0', 'OB.1 : un autre fournisseur : aucune facture');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc_restantes(pg_temp.id('FO')) ->> 'nombre'), '3', 'OB.1 : le fournisseur des factures : les trois');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, null)$q$)), 'essai_obligatoire', 'OB.1 : l''ordre sans l''empreinte de l''essai est refusé');
  -- Une facture arrivée entre l'essai et l'ordre : l'ordre est refusé (l'empreinte porte sur la liste entière).
  perform pg_temp.agence(pg_temp.fa('OB-nouvelle'));
  perform pg_temp.fa('OB-nouvelle-sans');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'essai_perime', 'OB.1 : une facture arrivée après l''essai fait refuser l''ordre');
  perform pg_temp.egal(pg_temp.marques(), avant, 'OB.1 : rien n''est écrit');
  r := public.essayer_traitee_ia_bloc_restantes(null);
  perform pg_temp.egal(r ->> 'nombre', '4', 'OB.1 : le nouvel essai la compte');
  perform pg_temp.egal(r ->> 'sans_agence', '2', 'OB.6 : la nouvelle sans agence est comptée à part');
  perform set_config('ob.empreinte', r ->> 'empreinte', false);
end $$;

-- ------------------------------------------------------------------ OB.2 : l'ordre les passe « Traitée » (une ligne de journal par facture, un lot) ; l'annulation les remet
do $$
declare r jsonb := public.marquer_traitee_ia_bloc_restantes(null, current_setting('ob.empreinte'));
begin
  perform pg_temp.egal(r ->> 'nombre', '4', 'OB.2 : l''ordre marque les quatre factures restantes');
  perform set_config('ob.lot', r ->> 'lot_id', false);
  perform pg_temp.egal(coalesce(current_setting('app.bloc_restantes', true), ''), '', 'OB.2 : le repère de l''ordre est retiré après l''écriture');
end $$;
do $$
declare lot uuid := current_setting('ob.lot')::uuid;
begin
  perform pg_temp.egal(pg_temp.mots(), 'Traitée,Traitée,Traitée,Traitée,Rejetée,À traiter', 'OB.2 : toutes Traitée, sauf la refusée (Rejetée) et la facture de test');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-nouvelle')), 'Traitée', 'OB.2 : la nouvelle aussi');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-sans')) || '/' || pg_temp.nb_marques(pg_temp.id('OB-sans')), 'À traiter/0', 'OB.6 : la facture sans agence n''est pas touchée');
  perform pg_temp.egal((select count(*)::int from public.marques_traitee_ia where lot_id = lot and action = 'poser' and par_ou = 'ecran' and cree_par = 'personne1@exemple.fr'
                          and motif = 'Ordre en bloc : toutes les factures restantes'), 4, 'OB.2 : une ligne par facture, un même lot, qui et par où posés par la base');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j join public.marques_traitee_ia m on m.id = j.enregistrement_id where j.table_nom = 'marques_traitee_ia' and m.lot_id = lot), 4,
    'OB.2 : une ligne de journal par facture');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc_restantes(null) ->> 'nombre'), '0', 'OB.2 : plus rien ne reste (essai : 0)');
  -- Le cadenas, même dans l'ordre « toutes restantes » : jamais une refusée, une facture de test, une facture déjà traitée.
  perform set_config('app.bloc_restantes', 'oui', false);
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Ordre en bloc : toutes les factures restantes')$q$, pg_temp.id('OB-ref'))),
    'marque_facture_refusee', 'OB.2 : une refusée reste rejetée');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Ordre en bloc : toutes les factures restantes')$q$, pg_temp.id('OB-test'))),
    'marque_facture_test', 'OB.2 : une facture de test ne se marque pas');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Ordre en bloc : toutes les factures restantes')$q$, pg_temp.id('OB-trait'))),
    'marque_deja_traitee', 'OB.2 : une facture déjà traitée par ses cases ne se marque pas');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Ordre en bloc : toutes les factures restantes')$q$, pg_temp.id('OB-av'))),
    'marque_deja_posee', 'OB.2 : une facture déjà marquée ne se marque pas deux fois');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Ordre en bloc : toutes les factures restantes')$q$, pg_temp.id('OB-sans'))),
    'marque_sans_agence', 'OB.6 : le cadenas refuse une facture sans agence');
  perform pg_temp.egal(pg_temp.detail_de(format($q$insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (%L, 'poser', gen_random_uuid(), 'Marque inventée')$q$, pg_temp.id('OB-cours'))),
    'marque_voie_refusee', 'OB.4 : le repère seul ne suffit pas : le motif de l''ordre est exigé');
  perform set_config('app.bloc_restantes', '', false);
  -- L'annulation (porte de 104) remet chaque facture dans son état d'avant.
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '4', 'OB.2 : l''annulation ajoute une ligne « annuler » par facture du lot');
  perform pg_temp.egal(pg_temp.mots(), 'À traiter,À traiter,En cours,Traitée,Rejetée,À traiter', 'OB.2 : après l''annulation, les états de départ');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(lot) ->> 'nombre'), '0', 'OB.2 : une seconde annulation ne fait rien');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc_restantes(null) ->> 'nombre'), '4', 'OB.2 : après l''annulation, elles restent à nouveau');
end $$;
-- Une facture marquée puis refusée : Rejetée.
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  perform set_config('ob.lot2', public.marquer_traitee_ia_bloc_restantes(null, r ->> 'empreinte') ->> 'lot_id', false);
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OB-av'), 'refuser', null, null, 'Doublon inventé', null, 'personne1@exemple.fr'); end $$;
do $$
begin
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-av')), 'Rejetée', 'OB.2 : marquée puis refusée = Rejetée');
  perform public.annuler_traitee_ia_bloc(current_setting('ob.lot2')::uuid);
end $$;

-- Une facture marquée puis ROUVERTE : la marque ne vaut plus (À traiter), l'ordre peut la reprendre.
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  perform pg_temp.egal(r ->> 'nombre', '3', 'OB.2 : trois restantes (la refusée est sortie)');
  perform set_config('ob.lot3', public.marquer_traitee_ia_bloc_restantes(null, r ->> 'empreinte') ->> 'lot_id', false);
end $$;
do $$ begin perform public.rouvrir_facture(pg_temp.id('OB-acc'), 'Erreur de saisie inventée', 'personne1@exemple.fr'); end $$;
do $$
declare r jsonb;
begin
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-acc')), 'À traiter', 'OB.2 : marquée puis rouverte = la marque ne vaut plus');
  r := public.essayer_traitee_ia_bloc_restantes(null);
  perform pg_temp.egal((r ->> 'nombre') || '/' || (r ->> 'sans_agence'), '0/3', 'OB.6 : rouverte, elle a perdu son agence : exclue et comptée à part');
  perform pg_temp.agence(pg_temp.id('OB-acc'));
  r := public.essayer_traitee_ia_bloc_restantes(null);
  perform pg_temp.egal(r ->> 'nombre', '1', 'OB.2 : la rouverte redevient restante');
  r := public.marquer_traitee_ia_bloc_restantes(null, r ->> 'empreinte');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-acc')), 'Traitée', 'OB.2 : un nouvel ordre la remarque');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc((r ->> 'lot_id')::uuid) ->> 'nombre'), '1', 'OB.2 : ce lot s''annule');
  perform pg_temp.egal((public.annuler_traitee_ia_bloc(current_setting('ob.lot3')::uuid) ->> 'nombre'), '2', 'OB.2 : l''autre lot n''annule que ses marques encore en vigueur');
end $$;

-- ------------------------------------------------------------------ OB.4 : seule une personne, à l'écran ; aucun droit aux robots ; jamais « security definer »
do $$
declare r jsonb := public.essayer_traitee_ia_bloc_restantes(null);
begin
  perform pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'assistant');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OB.4 : refusé par la voie d''un assistant');
  perform pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(format($q$select public.marquer_traitee_ia_bloc_restantes(null, %L)$q$, r ->> 'empreinte')), 'marque_voie_refusee', 'OB.4 : refusé par la voie n8n');
  perform pg_temp.devant('espace-ob', 'n8n', 'ecran');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.essayer_traitee_ia_bloc_restantes(null)$q$), 'marque_voie_refusee', 'OB.4 : pas de personne : refusé dès l''essai');
  perform pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'ecran');
end $$;
reset role;
do $$
declare r text;
begin
  perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and p.pronamespace = 'public'::regnamespace
    and p.proname in ('factures_bloc_restantes_ia', 'empreinte_bloc_restantes_ia', 'essayer_traitee_ia_bloc_restantes', 'marquer_traitee_ia_bloc_restantes')), 0, 'OB.4 : aucun droit à « public »');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_function_privilege(r, 'public.essayer_traitee_ia_bloc_restantes(uuid)', 'execute') or has_function_privilege(r, 'public.marquer_traitee_ia_bloc_restantes(uuid, text)', 'execute')
      or has_function_privilege(r, 'public.factures_bloc_restantes_ia(uuid)', 'execute') or has_function_privilege(r, 'public.empreinte_bloc_restantes_ia(uuid, uuid[])', 'execute')
      or has_table_privilege(r, 'public.factures_etat_ia', 'select'), false, 'OB.4 : ' || r || ' n''appelle pas l''ordre « toutes restantes »');
  end loop;
  perform pg_temp.egal(has_function_privilege('porte', 'public.essayer_traitee_ia_bloc_restantes(uuid)', 'execute') and has_function_privilege('porte', 'public.marquer_traitee_ia_bloc_restantes(uuid, text)', 'execute'), true,
    'OB.4 : porte appelle l''essai et l''ordre');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proname in
    ('factures_bloc_restantes_ia', 'empreinte_bloc_restantes_ia', 'essayer_traitee_ia_bloc_restantes', 'marquer_traitee_ia_bloc_restantes', 'marques_traitee_ia_garde')), 0, 'OB.4 : aucune fonction « security definer »');
end $$;

-- ------------------------------------------------------------------ Retour arrière : plus d'ordre « toutes restantes » ; l'ancien ordre et l'annulation restent ; puis 109 remet tout.
select pg_temp.entrer('espace-ob', 'migration');
\ir ../scripts/109-revenir.sql
select pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'ecran');
set role porte;
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de($q$select public.essayer_traitee_ia_bloc_restantes(null)$q$), 'sqlstate:42501', 'OB.R : après le retour arrière, plus d''essai « toutes restantes »');
  perform pg_temp.egal(pg_temp.detail_de($q$select public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null)$q$), 'ok', 'OB.R : l''ancien essai marche toujours');
end $$;
reset role;
select pg_temp.entrer('espace-ob', 'migration');
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir aides.inc
select pg_temp.devant('espace-ob', 'personne1@exemple.fr', 'ecran');
set role porte;
do $$ begin perform pg_temp.egal((public.essayer_traitee_ia_bloc_restantes(null) ->> 'nombre'), '3', 'OB.R : la migration rejouée rend l''ordre'); end $$;

-- ------------------------------------------------------------------ OB.2 (suite) : une « à valider » marquée puis ACCEPTÉE reste « Traitée »
do $$
declare r jsonb;
begin
  perform pg_temp.agence(pg_temp.fa('OB-avacc'));
  r := public.essayer_traitee_ia_bloc_restantes(null);
  perform set_config('ob.lot5', public.marquer_traitee_ia_bloc_restantes(null, r ->> 'empreinte') ->> 'lot_id', false);
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-avacc')), 'Traitée', 'OB.2 : à valider marquée = Traitée');
end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OB-avacc'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$
begin
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-avacc')), 'Traitée', 'OB.2 : à valider marquée puis acceptée reste Traitée (pas de réouverture)');
  perform public.annuler_traitee_ia_bloc(current_setting('ob.lot5')::uuid);
end $$;

-- ------------------------------------------------------------------ OB.2 (suite) : une marque de l'ordre PAR DATE ne vaut plus après une réouverture
do $$ begin perform pg_temp.accepter_n8n(pg_temp.fa('OB-date')); end $$;
reset role;
alter table public.factures_decisions disable trigger user;
update public.factures_decisions set decide_le = decide_le - interval '3 days' where facture_id = pg_temp.id('OB-date');
alter table public.factures_decisions enable trigger user;
set role porte;
do $$
declare r jsonb := public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null);
begin
  perform pg_temp.egal(r ->> 'nombre', '1', 'OB.2 : l''ordre par date ne prend que l''ancienne acceptée sans cases');
  perform pg_temp.egal(public.marquer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null, r ->> 'empreinte') ->> 'nombre', '1', 'OB.2 : l''ordre par date la marque');
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-date')), 'Traitée', 'OB.2 : marquée par l''ordre par date = Traitée');
end $$;
do $$ begin perform public.rouvrir_facture(pg_temp.id('OB-date'), 'Erreur de saisie inventée', 'personne1@exemple.fr'); end $$;
do $$ begin perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-date')), 'À traiter', 'OB.2 : rouverte, la marque de l''ordre par date ne vaut plus'); end $$;
do $$ begin perform public.decider_facture(pg_temp.id('OB-date'), 'accepter', pg_temp.id('AG1'), null, null, null, 'personne1@exemple.fr'); end $$;
do $$
declare i int;
begin
  for i in 1..50 loop exit when public.rattraper_cases_factures(200) = 0; end loop;
  perform pg_temp.egal(pg_temp.mot(pg_temp.id('OB-date')), 'En cours', 'OB.2 : rouverte puis ré-acceptée, elle ne redevient pas Traitée toute seule : En cours jusqu''au chantier');
  perform pg_temp.egal((public.essayer_traitee_ia_bloc((now() at time zone 'Europe/Paris')::date, null) ->> 'nombre'), '0', 'OB.2 : l''ordre par date ne la reprend pas (dernière marque « poser », règle de 104)');
end $$;
reset role;
select pg_temp.entrer(null, '');
select set_config('app.par_ou', '', false);
