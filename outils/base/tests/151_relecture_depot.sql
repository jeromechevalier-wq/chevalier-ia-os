-- 151 : la RELECTURE « DÉPÔT SEULEMENT » (PR AD1b, critère AD-25). La base n'accepte qu'une chose : la copie EXACTE du scan affiché d'une facture non rejetée, non archivée, lue,
-- où seule la clé `depot` (absente avant ; null ou { adresse, code_postal, ville, source }) est AJOUTÉE. Rôle de lecture seulement, voie robot:lecture.
-- Données INVENTÉES seulement. Exemples à 100 €.
\ir aides.inc
set lock_timeout = '20s';

create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p151 (nom text primary key, id uuid);
grant select, insert, update on p151 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p151 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p151 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7150001' else '7150002' end)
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
-- fa(nom) : une facture « à traiter » de 100 € HT lue par le robot de n8n (sans dépôt dans son analyse).
create or replace function pg_temp.fa(p_nom text, p_plus jsonb default '{}'::jsonb) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Depot', p_nom, current_date - 3, 100, 20, 120, 'factures/' || p_nom || '.pdf',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())) || p_plus)
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- depot(cp, ville, adresse, source) : un dépôt bien formé (inventé).
create or replace function pg_temp.depot(p_cp text default '04100', p_ville text default 'Ville Inventée', p_adresse text default '1 rue Inventée', p_source text default 'code') returns jsonb
language sql as $$ select jsonb_build_object('adresse', p_adresse, 'code_postal', p_cp, 'ville', p_ville, 'source', p_source) $$;
-- relire(facture, ajout, scan copié, montant, voie, rôle, extraction entière) : le scan « relecture:depot » que ferait le serveur (copie du scan affiché + p_ajout). Rend 'ok' ou le refus.
create or replace function pg_temp.relire(p_f uuid, p_ajout jsonb, p_ref uuid default null, p_montant numeric default null, p_par_ou text default 'robot:lecture',
                                          p_role text default 'robot_lecture', p_extraction jsonb default null) returns text language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_d text := 'ok';
begin
  select * into s from public.scan_affiche_facture(p_f);
  perform set_config('app.utilisateur', case when p_role = 'robot_lecture' then 'robot:lecture' else 'n8n' end, false);
  perform set_config('app.par_ou', p_par_ou, false);
  execute format('set role %I', p_role);
  begin
    insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                       date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
    values ('relecture:depot', p_f || '/' || coalesce(p_ref, s.id), p_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
            s.date_facture, coalesce(p_montant, s.montant_ht), s.montant_tva, s.montant_ttc, s.type_document, coalesce(p_extraction, s.extraction || p_ajout), s.extraction_erreur);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_d := coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_d;
end $$;
create or replace function pg_temp.nb_scans(p_f uuid) returns int language sql as $$
  select count(*)::int from public.factures_scans s where s.facture_id = p_f $$;
-- L'empreinte des tables qu'une relecture ne doit JAMAIS écrire.
create or replace function pg_temp.empreinte() returns text language sql as $$
  select md5(coalesce((select string_agg(to_jsonb(d)::text, '|' order by d.id) from public.factures_decisions d), '')
          || coalesce((select string_agg(to_jsonb(i)::text, '|' order by i.id) from public.factures_identite i), '')
          || coalesce((select string_agg(to_jsonb(c)::text, '|' order by c.id) from public.factures_corrections c), '')
          || coalesce((select string_agg(to_jsonb(a)::text, '|' order by a.id) from public.affectations_achats a), '')
          || coalesce((select string_agg(to_jsonb(l)::text, '|' order by l.id) from public.lignes_facture_lues l), ''))
$$;
-- Un coût écrit comme le serveur (rôle de lecture, workflow « relecture-depot », lien = « <facture>/<scan affiché> »).
create or replace function pg_temp.cout_depot(p_f uuid, p_lien text, p_eur numeric) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux,
                               source_nom, source_ref, lecture_ref)
  values (null, p_f::text, null, 'relecture-depot', 'lecture', 'manuel', 1, 'exemple/modele-d', 10, 5, 'cle-de-test', p_eur, 0.9, date '2026-12-01', 'openrouter', gen_random_uuid()::text, p_lien);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le repère : vrai, au seul rôle de lecture
select pg_temp.egal(public.relecture_depot(), true, 'repère : relecture_depot() est vrai');
select pg_temp.egal(has_function_privilege('robot_lecture', 'public.relecture_depot()', 'execute'), true, 'repère : le rôle de lecture l''appelle');
select pg_temp.egal(has_function_privilege('porte', 'public.relecture_depot()', 'execute') or has_function_privilege('robot_reflets', 'public.relecture_depot()', 'execute')
                    or has_function_privilege('indicateurs', 'public.relecture_depot()', 'execute'), false, 'repère : ni la porte, ni n8n, ni les indicateurs');
select pg_temp.egal(strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '128 : début de la branche') > 0
                    and strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '151 : début') > 0
                    and strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), 'relecture:facture') > 0, true,
                    'cadenas : le corps de 140 (branche de 128 et de 140 comprises) plus la branche de 151');

-- ------------------------------------------------------------------ Préparation : un fournisseur, une agence, un chantier ; des factures dans chaque état
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid;
begin
  select a.agence_id into v_ag
    from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_espace()), null, 'Fournisseur Depot', 'Agence Depot', 'Ville Depot', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('AG', v_ag);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier Depot', null, 'Client Depot', 'Adresse Depot', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.fa('T');    -- à traiter (cas nominal)
  perform pg_temp.fa('N');    -- à traiter (dépôt null)
  perform pg_temp.fa('K');    -- à traiter (refus un par un)
  perform pg_temp.fa('D', jsonb_build_object('depot', null));   -- lue par la lecture d'aujourd'hui : le dépôt y est déjà (même null)
  perform pg_temp.fa('A');    -- l'agence est choisie (décidée)
  perform public.decider_facture(pg_temp.id('A'), 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
  perform pg_temp.fa('R');    -- rejetée
  perform public.rejeter_facture(pg_temp.id('R'), 'doublon', null, pg_temp.id('A'), 'a_valider', current_setting('app.utilisateur'));
  perform pg_temp.fa('X');    -- décidée puis archivée avant 117 (simulée, données de test seulement)
  perform public.decider_facture(pg_temp.id('X'), 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
  alter table public.factures_identite disable trigger aa_fin_archivage;
  update public.factures_identite set archive_le = now() where id = pg_temp.id('X');
  alter table public.factures_identite enable trigger aa_fin_archivage;
end $$;

-- ------------------------------------------------------------------ AD-25 : le cas nominal ; seule la clé `depot` s'ajoute ; une seconde fois : refusé
do $$
declare f uuid := pg_temp.id('T'); v_avant record; v_e text := pg_temp.empreinte(); v_nouveau record;
begin
  select * into v_avant from public.scan_affiche_facture(f);
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', pg_temp.depot())), 'ok', 'AD-25 : la copie du scan affiché + le dépôt entre');
  perform pg_temp.egal(pg_temp.nb_scans(f), 2, 'AD-25 : un scan de plus, l''ancien intact');
  select * into v_nouveau from public.scan_affiche_facture(f);
  perform pg_temp.egal(v_nouveau.source_nom, 'relecture:depot', 'AD-25 : le scan relu devient le scan affiché');
  perform pg_temp.egal(v_nouveau.extraction - 'depot', v_avant.extraction, 'AD-25 : l''analyse est celle d''avant, sans rien d''autre');
  perform pg_temp.egal(v_nouveau.extraction #>> '{depot,code_postal}', '04100', 'AD-25 : le dépôt est rangé');
  perform pg_temp.egal(v_nouveau.copie_le, v_avant.copie_le, 'AD-25 : le scan relu porte le copie_le du scan copié');
  perform pg_temp.egal(v_nouveau.par_ou, 'robot:lecture', 'AD-25 : la voie du robot de lecture est notée');
  perform pg_temp.egal(pg_temp.empreinte(), v_e, 'AD-25 : décisions, identité, corrections, affectations, lignes : rien n''a changé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', pg_temp.depot('04200'))), 'relecture_refusee', 'AD-25 : une seconde fois (dépôt déjà là) : refusé');
  perform pg_temp.egal(pg_temp.nb_scans(f), 2, 'AD-25 : rien n''est écrit par le refus');
  -- Dépôt null (rien trouvé) : accepté ; dépôt déjà présent (lecture d'aujourd'hui) : refusé.
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('N'), jsonb_build_object('depot', null)), 'ok', 'AD-25 : dépôt null (rien trouvé) : accepté');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('D'), jsonb_build_object('depot', pg_temp.depot())), 'relecture_refusee', 'AD-25 : la clé était déjà là : refusé');
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ AD-25 b : chaque changement interdit est refusé ; le cadenas n'est pas un mur
do $$
declare f uuid := pg_temp.id('K'); v_n int := pg_temp.nb_scans(f); v_d jsonb := pg_temp.depot(); v_cas jsonb;
begin
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d, 'iban', 'FR0000000000000000000000000')), 'relecture_refusee', 'AD-25 b : une autre clé en plus : refusé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d, 'numero', 'K-2')), 'relecture_refusee', 'AD-25 b : une clé existante changée : refusé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d), null, 101), 'relecture_refusee', 'AD-25 b : un montant changé : refusé');
  perform pg_temp.egal(pg_temp.relire(f, '{}'::jsonb), 'relecture_refusee', 'AD-25 b : sans la clé dépôt : refusé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d), (select s.id from public.factures_scans s where s.facture_id = pg_temp.id('T') order by s.rang limit 1)),
                       'relecture_refusee', 'AD-25 b : référence d''une autre facture : refusé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d), null, null, 'ecran'), 'relecture_refusee', 'AD-25 b : autre voie que robot:lecture : refusé');
  perform pg_temp.egal(pg_temp.relire(f, null, null, null, 'robot:lecture', 'robot_lecture', '[1]'::jsonb), 'relecture_refusee', 'AD-25 b : analyse qui n''est pas un objet : refusé');
  foreach v_cas in array array[
      pg_temp.depot('0410'), pg_temp.depot('04 100'), pg_temp.depot('04100', ''), pg_temp.depot('04100', '   '), pg_temp.depot('04100', repeat('v', 101)),
      pg_temp.depot('04100', 'Ville', ''), pg_temp.depot('04100', 'Ville', repeat('a', 301)), pg_temp.depot('04100', 'Ville', 'Rue', 'autre'),
      pg_temp.depot() || '{"siret": "1"}'::jsonb, pg_temp.depot() - 'source', '"04100"'::jsonb, '[]'::jsonb, jsonb_build_object('adresse', 'Rue', 'code_postal', 4100, 'ville', 'V', 'source', 'code')] loop
    perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_cas)), 'relecture_refusee', 'AD-25 b : dépôt mal formé refusé : ' || v_cas::text);
  end loop;
  -- Les autres rôles ne peuvent pas écrire « relecture:depot » (ni n8n, ni la porte).
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d), null, null, 'n8n', 'robot_reflets'), 'reflet_robot_seulement', 'AD-25 b : n8n : refusé');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', v_d), null, null, 'ecran', 'porte') <> 'ok', true, 'AD-25 b : la porte : refusé');
  perform pg_temp.egal(pg_temp.nb_scans(f), v_n, 'AD-25 b : aucun scan écrit par ces refus');
  -- Le cadenas n'est pas un mur : la même facture passe avec un ajout juste (le dépôt de la lecture par l'IA aussi).
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', pg_temp.depot('04100', 'Ville', 'Zone Inventée', 'ia'))), 'ok', 'AD-25 b : accepté avec l''ajout juste');
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ AD-25 c : facture rejetée, archivée : refusé ; facture décidée : accepté sur le scan affiché, sans rien changer d'autre
do $$
declare f uuid := pg_temp.id('A'); v_aff record; v_e text; v_relu uuid;
begin
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('R'), jsonb_build_object('depot', pg_temp.depot())), 'relecture_refusee', 'AD-25 c : facture rejetée : refusé');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('X'), jsonb_build_object('depot', pg_temp.depot())), 'relecture_refusee', 'AD-25 c : facture archivée : refusé');
  -- Un courriel arrive APRÈS la décision (même facture) : il n'est pas le scan affiché ; la relecture doit copier le scan affiché, pas lui.
  select * into v_aff from public.scan_affiche_facture(f);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Depot', 'A', current_date - 3, 77, 0, 77, jsonb_build_object('numero', 'A', 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())));
  reset role;
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select s.id from public.scan_affiche_facture(f) s), v_aff.id, 'AD-25 c : le courriel d''après la décision n''est pas affiché');
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', pg_temp.depot()), (select s.id from public.factures_scans s where s.facture_id = f order by s.rang desc limit 1)),
                       'relecture_refusee', 'AD-25 c : copier le scan d''après la décision : refusé');
  v_e := pg_temp.empreinte();
  perform pg_temp.egal(pg_temp.relire(f, jsonb_build_object('depot', pg_temp.depot())), 'ok', 'AD-25 c : facture décidée : la copie du scan affiché entre');
  select s.id into v_relu from public.factures_scans s where s.facture_id = f and s.source_nom = 'relecture:depot';
  perform pg_temp.egal((select s.id from public.scan_affiche_facture(f) s), v_relu, 'AD-25 c : le scan relu devient le scan affiché, facture décidée comprise');
  perform pg_temp.egal((select f2.montant_ht from public.factures f2 where f2.id = f), 100::numeric, 'AD-25 c : la vue factures garde le montant du scan affiché');
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'acceptee', 'AD-25 c : la facture reste décidée');
  perform pg_temp.egal(pg_temp.empreinte(), v_e, 'AD-25 c : décisions, identité, corrections, affectations, lignes : rien n''a changé');
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ AD-25 d : l'espace : une facture d'un autre espace est introuvable
select pg_temp.devant('espace-b');
do $$ begin perform pg_temp.fa('B1'); end $$;
select pg_temp.devant('espace-a');
do $$
declare v_b uuid := (select id from p151 where nom = 'espace-b/B1');
begin
  perform pg_temp.egal(pg_temp.relire(v_b, jsonb_build_object('depot', pg_temp.depot())) <> 'ok', true, 'AD-25 d : facture d''un autre espace : refusé');
  perform pg_temp.egal((select count(*)::int from public.factures_scans s where s.source_nom = 'relecture:depot' and s.espace_id <> 'espace-a'), 0, 'AD-25 d : aucun scan relu hors de l''espace');
end $$;

-- ------------------------------------------------------------------ AD-25 e : l'historique classe le scan comme une relecture du dépôt
do $$
declare f uuid := pg_temp.id('T'); v_lien text; g record;
begin
  -- Relue par le code (aucun coût relié) : « par_code », 0 €.
  select * into g from public.v_historique_facture h where h.facture_id = f and h.genre = 'relecture_depot';
  perform pg_temp.egal(g.resultat, 'par_code', 'AD-25 e : relue par le code : résultat par_code');
  perform pg_temp.egal(g.cout_eur, 0::numeric, 'AD-25 e : relue par le code : 0 €');
  perform pg_temp.egal(g.raison, null::text, 'AD-25 e : aucune raison d''échec');
  -- Relue par l'IA (coût relié au scan) : « lue », avec son coût.
  select s.source_ref into v_lien from public.factures_scans s where s.facture_id = pg_temp.id('K') and s.source_nom = 'relecture:depot';
  perform pg_temp.cout_depot(pg_temp.id('K'), v_lien, 0.002);
  select * into g from public.v_historique_facture h where h.facture_id = pg_temp.id('K') and h.genre = 'relecture_depot';
  perform pg_temp.egal(g.resultat, 'lue', 'AD-25 e : relue par l''IA : résultat lue');
  perform pg_temp.egal(g.cout_eur, 0.002::numeric, 'AD-25 e : relue par l''IA : son coût');
  -- Un appel payé sans scan (relecture refusée ensuite) : la ligne reste, « sans_resultat_depot ».
  perform pg_temp.cout_depot(pg_temp.id('N'), pg_temp.id('N') || '/' || gen_random_uuid(), 0.001);
  perform pg_temp.egal((select h.resultat from public.v_historique_facture h where h.facture_id = pg_temp.id('N') and h.genre = 'essai_sans_resultat'), 'sans_resultat_depot',
                       'AD-25 e : appel payé sans scan : la ligne reste');
end $$;

-- ------------------------------------------------------------------ Rejeu (deux fois), retour arrière puis réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/151_relecture_depot.sql
\ir aides.inc
select pg_temp.egal(public.relecture_depot(), true, 'rejeu : 151 rejouée deux fois');
create temp table avant151 as select (select count(*) from public.factures_scans) as s, (select count(*) from public.couts_ia) as c;
grant select on avant151 to public;
-- 194 redéfinit aussi le cadenas : son retour arrière d'abord (151-revenir s'arrête si 194 est installée) ; elle est remise après la remise de 151.
\ir ../scripts/194-revenir.sql
\ir ../scripts/151-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.relecture_depot()') is null, true, 'retour arrière : le repère est retiré');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '151 : début'), 0, 'retour arrière : le cadenas redit celui de 140');
  perform pg_temp.egal(strpos(pg_get_functiondef('public.factures_scans_cadenas()'::regprocedure), '140 : début') > 0, true, 'retour arrière : la branche de 140 est gardée');
  perform pg_temp.egal(position('relecture:depot' in pg_get_viewdef('public.v_historique_facture'::regclass)), 0, 'retour arrière : la vue d''historique est celle de 111');
  perform pg_temp.egal((select count(*) from public.factures_scans), (select s from avant151), 'retour arrière : aucun scan retiré');
  perform pg_temp.egal((select count(*) from public.couts_ia), (select c from avant151), 'retour arrière : aucun coût retiré');
end $$;
-- Après le retour arrière : un scan « relecture:depot » est refusé (le rôle de lecture tombe sur le refus final).
select pg_temp.devant('espace-a');
do $$ begin
  -- Une facture SANS dépôt (sinon le refus viendrait de la clé déjà présente) : le rôle de lecture tombe sur le refus final du cadenas de 140.
  perform pg_temp.fa('RA');
  perform pg_temp.egal(pg_temp.relire(pg_temp.id('RA'), jsonb_build_object('depot', pg_temp.depot())), 'reflet_robot_seulement', 'retour arrière : la relecture du dépôt est refusée');
  perform pg_temp.egal(pg_temp.nb_scans(pg_temp.id('RA')), 1, 'retour arrière : rien écrit');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/151-revenir.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/194_joindre_pdf_facture_main.sql
\ir aides.inc
select pg_temp.egal(public.relecture_depot(), true, 'réinstallation : le repère est là');
select pg_temp.egal(position('relecture:depot' in pg_get_viewdef('public.v_historique_facture'::regclass)) > 0, true, 'réinstallation : la vue connaît la relecture du dépôt');
