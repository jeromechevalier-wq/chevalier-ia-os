-- 227 : « AUCUN BL » POSÉ SEUL (rapprochement des BL, PR 3b). Données INVENTÉES seulement, factures de 100 € (deux lignes de 50 €, « Sac A » et « Sac B »). Critères 3.4, 3.10, 3.11, 3.12.
-- Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/225_memoire_pas_de_bl.sql
\ir ../migrations/227_pas_de_bl_automatique.sql
\ir ../migrations/227_pas_de_bl_automatique.sql
create or replace function pg_temp.ligne(p_f text, p_pos int) returns uuid language sql as $$
  select l.id from public.lignes_facture_detail l where l.facture_id = pg_temp.id(p_f) and l."position" = p_pos $$;
create or replace function pg_temp.choisir(p_f text, p_pos int, p_choix text, p_numero text default null) returns jsonb language sql as $$
  select public.choisir_bl(pg_temp.id(p_f), 'ligne', pg_temp.ligne(p_f, p_pos), p_choix, p_numero, (select e.ordre_vu from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) and e."position" = p_pos)) $$;
-- « position=choix:poseur » des lignes (un tiret : aucun choix).
create or replace function pg_temp.etat(p_f text) returns text language sql as $$
  select string_agg(e."position" || '=' || coalesce(e.choix || ':' || e.pose_par, '-'), ' | ' order by e."position") from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) and e.rangee = 'ligne' $$;
create or replace function pg_temp.fait(p_f text) returns text language sql as $$ select coalesce(s.fait_ht::text, '0') from public.v_bl_factures_avancement s where s.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.lien(p text) returns uuid language sql as $$ select c.id from public.v_carnet_pas_de_bl c where c.designation = p $$;
-- passe() : « lignes/factures/erreurs » d'un passage du robot des règles ; la personne revient ensuite.
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare r jsonb;
begin
  perform set_config('app.utilisateur', 'robot:regles', false);
  perform set_config('app.par_ou', 'robot:regles', false);
  r := public.valider_pas_de_bl_auto(100);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.par_ou', 'ecran', false);
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
-- Une relecture par le Courrier : les deux mêmes articles, des lignes neuves.
create or replace function pg_temp.relire(p_f text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(pg_temp.id(p_f), '[{"designation":"Sac A","quantite":5,"montant_ht":50},{"designation":"Sac B","quantite":5,"montant_ht":50}]', 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- Une décision posée par le propriétaire, déclencheurs coupés (base jetable seulement).
create or replace function pg_temp.decider(p_f text, p_decision text, p_motif text default null) returns void language plpgsql as $$
begin
  reset role;
  alter table public.factures_decisions disable trigger user;
  insert into public.factures_decisions (espace_id, facture_id, decision, decide_par, motif) values (current_setting('app.espace_id'), pg_temp.id(p_f), p_decision, 'alice@exemple.test', p_motif);
  alter table public.factures_decisions enable trigger user;
  set role porte;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
-- La règle d'ordre (145) : interrupteur éteint ici, essayé allumé plus bas.
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select false $f$;
select public.preparer_espace('espace-a');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');

-- ------------------------------------------------------------------ 3.4 : seulement les factures arrivées après le « Oui »
do $$ begin
  perform pg_temp.fa('A', null);
  perform pg_temp.choisir('A', 1, 'pas_de_bl');
  perform pg_temp.fa('AVANT', null);
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.4 : sans étoile automatique, rien');
end $$;
select public.regler_mode_pas_de_bl(pg_temp.lien('Sac A'), 'auto', 'manuel');
do $$ begin perform pg_temp.fa('B', null); perform pg_temp.fa('N', pg_temp.bons('101', '102')); end $$;
do $$ begin
  perform pg_temp.egal(pg_temp.passe(), '1/1/0', '3.4 : une ligne, une facture');
  perform pg_temp.egal(pg_temp.etat('B'), '1=pas_de_bl:regle | 2=-', '3.4 : posé par la règle, seulement sur l''article de l''habitude');
  perform pg_temp.egal(pg_temp.fait('B'), '50.00', '3.4 : la ligne est faite');
  perform pg_temp.egal(pg_temp.etat('AVANT'), '1=- | 2=-', '3.4 : arrivée avant le « Oui » : rien');
  perform pg_temp.egal(pg_temp.etat('N'), '1=- | 2=-', '3.4 : une ligne avec numéro lu : rien');
  perform pg_temp.egal((select c.validations_de_suite from public.v_carnet_pas_de_bl c), 0, '3.4 : la règle ne compte aucune validation');
  perform pg_temp.egal((select c.cree_par from public.achats_bl_choix c where c.facture_id = pg_temp.id('B')), 'robot:regles', '3.4 : signé par le robot');
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.4 : un second passage n''écrit rien');
end $$;

-- ------------------------------------------------------------------ 3.12 : la relecture n'est pas bloquée, la règle repose
do $$ begin
  perform pg_temp.egal(public.facture_a_lignes_affectees(pg_temp.id('B')), false, '3.12 : un choix de la règle ne protège pas');
  perform pg_temp.relire('B');
  perform pg_temp.egal(pg_temp.etat('B'), '1=- | 2=-', '3.12 : relue');
  perform pg_temp.egal(pg_temp.passe(), '1/1/0', '3.12 : reposé');
  perform pg_temp.egal(pg_temp.etat('B'), '1=pas_de_bl:regle | 2=-', '3.12 : sur la ligne neuve');
end $$;

-- ------------------------------------------------------------------ 3.10 : défait, il n'est pas reposé (ni après une relecture)
do $$ begin
  perform pg_temp.choisir('B', 1, 'defaut');
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.10 : défait : pas reposé');
  perform pg_temp.egal(pg_temp.etat('B'), '1=defaut:personne | 2=-', '3.10 : la réponse de la personne reste');
  perform pg_temp.relire('B');
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.10 : pas reposé après relecture');
end $$;

-- ------------------------------------------------------------------ 3.11 : jamais sur un endroit déjà répondu, ni sur une facture rouverte ou de test
do $$ begin
  perform pg_temp.fa('R', null); perform pg_temp.choisir('R', 1, 'pas_de_bl'); perform pg_temp.choisir('R', 1, 'defaut');
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.11 : déjà répondu (puis enlevé) : rien');
  perform pg_temp.fa('Q', null);
end $$;
select pg_temp.decider('Q', 'rouverte', 'Pièce à revoir');
do $$ begin
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '3.11 : rouverte : rien');
  perform pg_temp.egal(pg_temp.etat('Q'), '1=- | 2=-', '3.11 : rouverte : aucun choix');
end $$;

-- ------------------------------------------------------------------ Bons mal lus : la facture cite un bon, aucun n'est rattaché à une ligne : proposé, jamais posé
do $$ begin
  perform pg_temp.fa('M', '[{"numero":"999","premiere_ligne":8,"derniere_ligne":9}]'::jsonb);
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', 'mal lus : rien n''est posé');
  perform pg_temp.egal(pg_temp.etat('M'), '1=- | 2=-', 'mal lus : aucun choix');
  perform pg_temp.egal((select count(*)::int from public.v_bl_habitudes_facture h where h.facture_id = pg_temp.id('M') and h.etat = 'propose'), 1, 'mal lus : toujours proposé');
end $$;

-- La lecture des bons abandonnée (aucun bon rangé, « bl_a_verifier ») : de même.
do $$ begin perform pg_temp.fa('V', null); end $$;
reset role;
alter table public.factures_scans disable trigger user;
update public.factures_scans set extraction = extraction || '{"avertissements":["bl_a_verifier"]}'::jsonb where facture_id = pg_temp.id('V');
alter table public.factures_scans enable trigger user;
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', 'bons à vérifier : rien n''est posé');
end $$;

-- ------------------------------------------------------------------ La règle d'ordre (145) : interrupteur allumé, rien avant que la facture compte
reset role;
create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$;
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.fa('S', null);
  perform pg_temp.egal(pg_temp.passe(), '0/0/0', '145 : la facture ne compte pas encore : rien');
end $$;
select pg_temp.decider('S', 'accepter');
do $$ begin
  perform pg_temp.egal(pg_temp.passe(), '1/1/0', '145 : elle compte : posé');
  perform pg_temp.egal(pg_temp.etat('S'), '1=pas_de_bl:regle | 2=-', '145 : sur sa ligne');
end $$;

-- ------------------------------------------------------------------ Numéro saisi à la main : ni sur la facture ni reçu, il se pose sur la ligne ; la forme est contrôlée (en dernier : choisir un BL retire l'habitude de l'article)
do $$ declare v text; begin
  perform pg_temp.fa('H', null);
  foreach v in array array['abc', '-12', '12<b>', '12;3', repeat('1', 41)] loop
    perform pg_temp.doit_echouer(format('select pg_temp.choisir(''H'', 1, ''bl'', %L)', v), 'bl_numero_invalide');
  end loop;
  perform pg_temp.choisir('H', 1, 'bl', ' BL-2032/77 ');
  perform pg_temp.egal((select e.numero || ':' || e.choix || ':' || e.pose_par from public.v_bl_endroits e where e.facture_id = pg_temp.id('H') and e."position" = 1), 'BL-2032/77:bl:personne', 'saisi à la main : posé');
  perform pg_temp.egal(pg_temp.fait('H'), '0', 'saisi à la main : pas encore reçu, la ligne n''est pas faite');
end $$;

-- ------------------------------------------------------------------ Refus : une personne ne lance pas la passe et n'écrit pas « regle » ; les robots n'ont aucun droit
do $$ begin
  perform pg_temp.doit_echouer('select public.valider_pas_de_bl_auto(100)', 'voie_refusee');
  perform pg_temp.doit_echouer(format('select public.valider_pas_de_bl_auto_facture(%L)', pg_temp.id('Q')), 'voie_refusee');
  perform set_config('app.bl_par_fonction', 'oui', false);
  perform set_config('app.bl_auto', '1', false);
  perform pg_temp.doit_echouer(format('insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix, pose_par) values (%L, ''ligne'', %L, ''pas_de_bl'', ''regle'')', pg_temp.id('Q'), pg_temp.ligne('Q', 1)), 'bl_voie_refusee');
  perform set_config('app.bl_par_fonction', '', false);
  perform set_config('app.bl_auto', '', false);
end $$;
reset role;
do $$ declare r text; f text; begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_bl_auto', 'select'), false, r || ' sur v_bl_auto');
    foreach f in array array['public.valider_pas_de_bl_auto(integer)', 'public.valider_pas_de_bl_auto_facture(uuid)', 'public.pas_de_bl_auto_lignes(uuid)', 'public.pas_de_bl_auto_defait(uuid, text)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, r || ' : ' || f);
    end loop;
  end loop;
end $$;
select pg_temp.egal(bool_or(p.prosecdef), false, 'aucune fonction « security definer »') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '%pas_de_bl_auto%';

-- ------------------------------------------------------------------ Retour arrière : rien d'effacé, le cadenas de 222 revient ; rejeu.
select pg_temp.devant('espace-a');
\ir ../scripts/227-revenir.sql
\ir ../scripts/227-revenir.sql
select pg_temp.egal(to_regprocedure('public.valider_pas_de_bl_auto(integer)') is null and to_regclass('public.v_bl_auto') is null
  and pg_get_functiondef('public.achats_bl_choix_garde'::regproc) not like '%regle%'
  and pg_get_functiondef('public.bl_choix_numero'::regproc) not like '%bl_numero_invalide%', true, 'revenir : plus rien, cadenas de 222');
select pg_temp.egal((select count(*)::int > 0 from public.achats_bl_choix where pose_par = 'regle'), true, 'revenir : les choix restent');
\ir ../migrations/227_pas_de_bl_automatique.sql
