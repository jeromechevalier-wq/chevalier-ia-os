-- 189 : UNE FACTURE SAISIE À LA MAIN SANS PDF COMPTE TOUT DE SUITE, JAMAIS DEUX FOIS (migration 189, brief A3, lot 1). Données INVENTÉES seulement (espaces espace-a, espace-b et espace-t).
-- Chaque message commence par le numéro du critère du brief (A3-n). « node outils/base/tester.js --seul 189 ».
\ir aides.inc
select pg_temp.loin_de_minuit();
set lock_timeout = '20s';
set statement_timeout = '180s';

-- A3-13 : deux passages, après un rejeu de 007, 121, 128 et 145 (l'ancienne signature revient, 189 la retire) ; la base est neuve : interrupteur allumé (182).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/145_compter_sans_valider.sql
create temp table avant189 as select (select count(*) from public.factures_identite) as i, (select count(*) from public.factures_decisions) as d, (select count(*) from public.journal_modifications) as j;
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/189_facture_main_compte.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'alice-marqa@exemple.test' when 'espace-b' then 'alice-marqb@exemple.test' else 'alice-marqt@exemple.test' end);
  perform set_config('app.par_ou', p_voie, false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p189 (nom text primary key, id uuid);
grant select, insert, update on p189 to public;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$ insert into p189 values (p, v) on conflict (nom) do update set id = excluded.id returning id $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p189 where nom = p $$;
create or replace function pg_temp.engage(p uuid) returns numeric language sql as $$ select engage_ht from public.v_budget_chantiers where chantier_id = p $$;
create or replace function pg_temp.attente(p uuid) returns numeric language sql as $$ select en_attente_ht from public.v_budget_chantiers where chantier_id = p $$;
create or replace function pg_temp.saisir(p_four uuid, p_ttc numeric, p_ht numeric default null, p_ch uuid default null, p_ag uuid default null) returns jsonb language sql as $$
  select public.factures_saisir_main(p_four, p_ttc, date '2026-12-01', null, p_ht, p_ch, p_ag)
$$;
create or replace function pg_temp.photo() returns text language sql as $$
  select concat_ws('/', (select count(*) from public.factures_identite), (select count(*) from public.factures_a_la_main), (select count(*) from public.factures_corrections),
                   (select count(*) from public.factures_decisions), (select count(*) from public.journal_modifications), (select count(*) from public.propositions_ia))
$$;
-- arrivee(SIREN, TTC, HT, numéro, chantier) : une facture qui ARRIVE avec son PDF, lue par le robot, « à traiter ».
create or replace function pg_temp.arrivee(p_siren text, p_ttc numeric, p_ht numeric, p_num text, p_ch uuid default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur reçu', p_num, date '2026-12-03', p_ht, p_ttc - p_ht, p_ttc, 'factures/' || p_num || '.pdf',
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren))) returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  if p_ch is not null then update public.factures set chantier_id = p_ch where id = v_f; end if;
  return v_f;
end $$;
create or replace function pg_temp.interrupteur(p boolean) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select %s $f$', p::text);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

do $$
declare x record;
begin
  select * into x from avant189;
  perform pg_temp.egal((select count(*) from public.factures_identite) = x.i and (select count(*) from public.factures_decisions) = x.d and (select count(*) from public.journal_modifications) = x.j, true, 'A3-13 : l''installation n''écrit aucune ligne');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'factures_saisir_main'), 1, 'A3-10 : une seule fonction de ce nom');
  perform pg_temp.egal(public.sans_validation_actif(), true, 'A3 : base neuve allumée');
end $$;

-- ------------------------------------------------------------------ Le jeu : un fournisseur à UNE agence, un à DEUX agences, un sans agence ; des chantiers dans chaque état
reset role;
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7189001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7189002');
grant select on ids_a, ids_b to public;
do $$
declare q text := 'alice-marqa@exemple.test'; v uuid; s text := pg_temp.siren('7189003');
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.garder('F1', (select fournisseur_id from ids_a)); perform pg_temp.garder('AG1', (select agence_id from ids_a));
  select agence_id, entreprise_id into v from public.creer_agence_et_fournisseur(null, s, 'Fournisseur Deux', 'Agence Nord', 'Nord', q); perform pg_temp.garder('AG2N', v);
  perform pg_temp.garder('F2', (select e.fournisseur_id from public.etablissements_fournisseur e where e.id = v));
  select agence_id into v from public.creer_agence_et_fournisseur(null, s, 'Fournisseur Deux', 'Agence Sud', 'Sud', q); perform pg_temp.garder('AG2S', v);
  insert into public.fournisseurs (nom) values ('Fournisseur Sans Agence') returning id into v; perform pg_temp.garder('F0', v);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier A3', null, null, null, 50000, 'en_cours', null, null, q));
  perform pg_temp.garder('CH_T', public.creer_chantier('Chantier fini', null, null, null, 0, 'termine', null, null, q));
  perform pg_temp.garder('CH_S', public.creer_chantier('Chantier en pause', null, null, null, 0, 'suspendu', null, null, q));
  perform pg_temp.garder('CH_A', public.creer_chantier('Chantier rangé', null, null, null, 0, 'en_cours', null, null, q));
  update public.chantiers set archive = true where id = pg_temp.id('CH_A');
end $$;

-- ------------------------------------------------------------------ A3-1 : elle compte tout de suite, dans son chantier
do $$
declare r jsonb; f uuid; ch uuid := pg_temp.id('CH'); j record;
begin
  perform pg_temp.devant('espace-a');
  r := pg_temp.saisir(pg_temp.id('F1'), 12000, 10000, ch);
  f := pg_temp.garder('M1', (r ->> 'facture_id')::uuid);
  perform pg_temp.egal(r - 'facture_id', '{"ok": true, "avertissements": [], "compte": true, "raison": null, "meme_possible": []}'::jsonb, 'A3-1 : la réponse');
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'acceptee', 'A3-1 : elle compte');
  perform pg_temp.egal(pg_temp.engage(ch), 10000::numeric, 'A3-1 : engagé du HT saisi');
  perform pg_temp.egal(pg_temp.attente(ch), 0::numeric, 'A3-1 : rien en attente');
  perform pg_temp.egal((select etablissement_id from public.factures where id = f), pg_temp.id('AG1'), 'A3-1 : l''agence active unique');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions d where d.facture_id = f and d.decision = 'accepter' and d.decide_par = 'alice-marqa@exemple.test'), 1, 'A3-1 : une décision, au nom de la personne');
  select count(*)::int as n, min(x.apres ->> 'origine') as o into j from public.journal_modifications x where x.enregistrement_id = f and x.apres ->> 'quoi' = 'comptage';
  perform pg_temp.egal(j.n || j.o, '1saisie_main', 'A3-1 : une ligne au journal, origine saisie_main');
  perform pg_temp.egal(public.facture_est_a_reclamer(f), true, 'A3-1 : toujours à réclamer');
  -- Preuve 3.2-5 : date, HT et TTC d'une saisie qui compte se corrigent encore ; le chantier suit le HT retenu.
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, ''date_facture'', ''2026-12-02'', ''information_du_fournisseur'')', f)), 'ok', 'Preuve 5 : la date se corrige');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, ''montant_ht'', ''10100'', ''information_du_fournisseur'')', f)), 'ok', 'Preuve 5 : le HT se corrige');
  perform pg_temp.egal(pg_temp.engage(ch), 10100::numeric, 'Preuve 5 : l''engagé suit');
  perform public.corriger_champ(f, 'montant_ht', '10000', 'information_du_fournisseur');
end $$;

-- ------------------------------------------------------------------ A3-2 : interrupteur éteint : à traiter, chantier et agence gardés
do $$
declare r jsonb; f uuid; ch uuid := pg_temp.id('CH');
begin
  perform pg_temp.devant('espace-a');
  perform pg_temp.interrupteur(false);
  r := pg_temp.saisir(pg_temp.id('F1'), 240, 200, ch);
  f := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison'), 'falsepas_allume', 'A3-2 : la réponse le dit');
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'a_valider', 'A3-2 : à traiter');
  perform pg_temp.egal((select chantier_id::text || etablissement_id::text from public.factures where id = f), ch::text || pg_temp.id('AG1')::text, 'A3-2 : chantier et agence sur la fiche');
  perform pg_temp.egal(pg_temp.engage(ch)::text || '/' || pg_temp.attente(ch)::text, '10000.00/200.00', 'A3-2 : en attente, pas engagé');
  perform pg_temp.interrupteur(true);
  perform public.rejeter_facture(f, 'erreur', 'Essai du test', null, 'a_valider', 'alice-marqa@exemple.test', null);
end $$;

-- ------------------------------------------------------------------ A3-3, A3-4, § 3.5 : les refus, rien d'écrit
do $$
declare v_av text; ch uuid := pg_temp.id('CH'); f1 uuid := pg_temp.id('F1'); c record;
begin
  perform pg_temp.devant('espace-a');
  v_av := pg_temp.photo();
  for c in select * from (values
      ('A3-3 : chantier sans HT', f1, null::numeric, ch, null::uuid, 'montant_ht_obligatoire'),
      ('A3-4 : chantier terminé', f1, 50, pg_temp.id('CH_T'), null, 'chantier_termine'),
      ('A3-4 : chantier suspendu', f1, 50, pg_temp.id('CH_S'), null, 'chantier_suspendu'),
      ('A3-4 : chantier archivé', f1, 50, pg_temp.id('CH_A'), null, 'chantier_archive'),
      ('A3-4 : chantier inconnu', f1, 50, gen_random_uuid(), null, 'chantier_introuvable'),
      ('A3-4 : chantier d''un autre espace', f1, 50, (select chantier_id from ids_b), null, 'chantier_introuvable'),
      ('A3-5 : agence inconnue', f1, 50, ch, gen_random_uuid(), 'agence_introuvable'),
      ('A3-5 : agence d''un autre espace', f1, 50, ch, (select agence_id from ids_b), 'agence_introuvable'),
      ('A3-5 : agence d''un autre fournisseur', f1, 50, ch, pg_temp.id('AG2N'), 'agence_autre_fournisseur')) as t(quoi, four, ht, ch, ag, attendu) loop
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 60, %L, %L, %L)', c.four, c.ht, c.ch, c.ag)), c.attendu, c.quoi);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_saisir_main(%L, 60, date ''2026-12-01'', %L, 50, %L)', f1, gen_random_uuid(), ch)), 'chantier_ou_agence_avec_pdf', 'A3-10 : chantier avec PDF');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_saisir_main(%L, 60, date ''2026-12-01'', %L, 50, null, %L)', f1, gen_random_uuid(), pg_temp.id('AG1'))), 'chantier_ou_agence_avec_pdf', 'A3-10 : agence avec PDF');
  perform pg_temp.egal(pg_temp.photo(), v_av, 'A3-3, A3-4 : aucun refus n''écrit rien');
end $$;

-- ------------------------------------------------------------------ A3-3 (suite), A3-10 : HT facultatif sans chantier ; appels à 3, 5 et 7 arguments, en position et nommés
do $$
declare r jsonb; f1 uuid := pg_temp.id('F1'); n int := 0; q text;
begin
  perform pg_temp.devant('espace-a');
  foreach q in array array[
    'select public.factures_saisir_main(%1$L::uuid, 31, date ''2026-12-01'')',
    'select public.factures_saisir_main(p_fournisseur_id => %1$L, p_montant_ttc => 32, p_date_facture => ''2026-12-01'')',
    'select public.factures_saisir_main(%1$L::uuid, 33, date ''2026-12-01'', null, null)',
    'select public.factures_saisir_main(p_fournisseur_id => %1$L, p_montant_ttc => 34, p_date_facture => ''2026-12-01'', p_facture_id => null, p_montant_ht => null)',
    'select public.factures_saisir_main(%1$L::uuid, 35, date ''2026-12-01'', null, 30, null, null)',
    'select public.factures_saisir_main(p_fournisseur_id => %1$L, p_montant_ttc => 36, p_date_facture => ''2026-12-01'', p_facture_id => null, p_montant_ht => 30, p_chantier_id => null, p_etablissement_id => null)'] loop
    execute format(q, f1) into r;
    if (r ->> 'compte')::boolean then n := n + 1; end if;
  end loop;
  perform pg_temp.egal(n, 6, 'A3-10 : les six formes d''appel marchent, et comptent sans chantier');
end $$;

-- ------------------------------------------------------------------ A3-10 : la saisie AVEC PDF ne change pas (même transaction que le scan)
do $$
declare v_ref text := '00000000-0000-0000-0000-000000000000/' || gen_random_uuid()::text; f uuid; r jsonb;
begin
  perform pg_temp.devant('espace-a');
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur)
  values ('courriel:courrier', v_ref, 'courrier/' || v_ref, 'essai.pdf', 'lecture non branchée') returning facture_id into f;
  r := public.factures_saisir_main(pg_temp.id('F1'), 310.40, date '2026-12-05', f, 258.67);
  perform pg_temp.egal(r, jsonb_build_object('ok', true, 'facture_id', f, 'avertissements', '[]'::jsonb), 'A3-10 : avec PDF, la réponse d''avant, mot pour mot');
  perform pg_temp.egal((select statut::text || coalesce(etablissement_id::text, '-') from public.factures where id = f), 'a_valider-', 'A3-10 : avec PDF, elle ne compte pas et n''a pas d''agence');
end $$;

-- ------------------------------------------------------------------ A3-5 : plusieurs agences, ou aucune : enregistrée, chantier gardé ; l'agence choisie ensuite la fait compter
do $$
declare r jsonb; f uuid; ch uuid := pg_temp.id('CH'); e0 numeric;
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  r := pg_temp.saisir(pg_temp.id('F2'), 360, 300, ch); f := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison'), 'falseagence_a_choisir', 'A3-5 : deux agences');
  perform pg_temp.egal(pg_temp.attente(ch), 300::numeric, 'A3-5 : le chantier est sur la fiche (en attente)');
  perform pg_temp.egal((public.factures_compter(f, pg_temp.id('AG2S'), 'alice-marqa@exemple.test') ->> 'comptee')::boolean, true, 'A3-5 : l''agence choisie la fait compter');
  perform pg_temp.egal((pg_temp.engage(ch) - e0)::text || '/' || pg_temp.attente(ch)::text, '300.00/0', 'A3-5 : le chantier passe dans l''engagé');
  r := pg_temp.saisir(pg_temp.id('F0'), 361, 301, ch);
  perform pg_temp.egal((r ->> 'compte') || (r ->> 'raison'), 'falseagence_a_choisir', 'A3-5 : aucune agence');
  perform public.rejeter_facture((r ->> 'facture_id')::uuid, 'erreur', 'Essai du test', null, 'a_valider', 'alice-marqa@exemple.test', null);
  r := pg_temp.saisir(pg_temp.id('F2'), 362, 302, ch, pg_temp.id('AG2N'));
  perform pg_temp.egal((r ->> 'compte')::boolean, true, 'A3-5 : l''agence donnée');
  -- L'agence Sud est fusionnée dans Nord : donnée, elle est remplacée par sa cible ; et il ne reste qu'une agence active.
  update public.etablissements_fournisseur set fusionne_dans = pg_temp.id('AG2N'), actif = false where id = pg_temp.id('AG2S');
  r := pg_temp.saisir(pg_temp.id('F2'), 363, 303, null, pg_temp.id('AG2S'));
  perform pg_temp.egal((select etablissement_id from public.factures where id = (r ->> 'facture_id')::uuid), pg_temp.id('AG2N'), 'A3-5 : agence fusionnée : sa cible');
  r := pg_temp.saisir(pg_temp.id('F2'), 364, 304);
  perform pg_temp.egal((r ->> 'compte')::boolean, true, 'A3-5 : une seule agence active');
  update public.etablissements_fournisseur set actif = false where id = pg_temp.id('AG2N');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 60, 50, null, %L)', pg_temp.id('F2'), pg_temp.id('AG2N'))), 'agence_inactive', 'A3-5 : agence désactivée');
end $$;

-- ------------------------------------------------------------------ A3-6, A3-8 : la saisie d'abord, la facture arrive ensuite
do $$
declare a uuid; m uuid := pg_temp.id('M1'); ch uuid := pg_temp.id('CH'); s text := pg_temp.siren('7189001'); e0 numeric; r jsonb; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  a := pg_temp.garder('A1', pg_temp.arrivee(s, 12000, 10000, 'FA-12000', ch));
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = m and autre_id = a), 1, 'A3-6 : la question est posée');
  r := public.factures_compter(a, pg_temp.id('AG1'), q);
  perform pg_temp.egal(r, '{"comptee": false, "deja": false, "raison": "meme_facture_a_trancher"}'::jsonb, 'A3-6 : la facture arrivée ne compte pas');
  perform pg_temp.egal(public.factures_compter(a, null, q) ->> 'raison', 'meme_facture_a_trancher', 'A3-6 : même sans agence, la question d''abord');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-6 : une seule fois le montant');
  perform pg_temp.egal((public.factures_compter(m, pg_temp.id('AG1'), q) ->> 'deja')::boolean, true, 'A3-6 : la saisie compte déjà');
  -- « Oui » sur une saisie qui compte : refusé par 128 tant que 191 n'est pas là (la raison de ne pas installer 189 seule). Le moteur est réglé : ce n'est pas lui qui refuse.
  perform public.regler_lecture_factures_moteur('notre_code', q);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_confirmer_meme(%L, %L)', m, a)), 'saisie_decidee', 'A3-6 : 189 seule : le « Oui » est refusé parce que la saisie compte (191 l''ouvre)');
  r := public.factures_refuser_meme(m, a);
  perform pg_temp.egal(r, '{"ok": true, "compte": true, "raison": null}'::jsonb, 'A3-8 : « Non » : la saisie compte toujours');
  perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'A3-8 : l''arrivée peut compter');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 10000::numeric, 'A3-8 : les deux montants sont engagés');
  perform pg_temp.egal((select count(*)::int from public.v_factures_meme_possible where manuelle_id = m), 0, 'A3-8 : la question n''est plus posée');
  perform pg_temp.egal((select count(*)::int from public.factures_decisions where facture_id = m), 1, 'A3-8 : aucune décision de plus sur la saisie');
end $$;

-- ------------------------------------------------------------------ A3-9 : la facture est déjà arrivée (comptée, puis pas encore comptée)
do $$
declare a uuid; b uuid; m uuid; ch uuid := pg_temp.id('CH'); s text := pg_temp.siren('7189001'); e0 numeric; r jsonb; q text := 'alice-marqa@exemple.test';
begin
  perform pg_temp.devant('espace-a');
  a := pg_temp.arrivee(s, 600, 500, 'FA-600', ch);
  perform pg_temp.egal((public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'comptee')::boolean, true, 'A3-9 : l''arrivée compte');
  e0 := pg_temp.engage(ch);
  r := pg_temp.saisir(pg_temp.id('F1'), 600, 500, ch); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal(r - 'facture_id' - 'avertissements', jsonb_build_object('ok', true, 'compte', false, 'raison', 'meme_facture_a_trancher', 'meme_possible', jsonb_build_array(a)), 'A3-9 : la réponse nomme l''arrivée');
  perform pg_temp.egal((select statut::text || chantier_id::text || etablissement_id::text from public.factures where id = m), 'a_valider' || ch::text || pg_temp.id('AG1')::text, 'A3-9 : chantier et agence gardés');
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-9 : l''arrivée seule est engagée');
  perform pg_temp.egal(public.factures_compter(m, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_a_trancher', 'A3-9 : le verrou tient aussi du côté de la saisie');
  -- Une seconde facture arrivée du même montant : un « Non » ne suffit pas, il en reste une.
  b := pg_temp.arrivee(s, 600, 500, 'FA-601');
  r := public.factures_refuser_meme(m, a);
  perform pg_temp.egal(r, '{"ok": true, "compte": false, "raison": "meme_facture_a_trancher"}'::jsonb, 'A3-9 : une question reste');
  r := public.factures_refuser_meme(m, b);
  perform pg_temp.egal(r, '{"ok": true, "compte": true, "raison": null}'::jsonb, 'A3-9 : le dernier « Non » la fait compter');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 500::numeric, 'A3-9 : avec son chantier');
  -- L'arrivée pas encore comptée : aucune des deux ne compte. Le chantier se termine avant le « Non » : le « Non » est gardé, la raison est dite.
  a := pg_temp.arrivee(s, 720, 600, 'FA-720');
  perform pg_temp.garder('CH2', public.creer_chantier('Chantier A3 bis', null, null, null, 0, 'en_cours', null, null, q));
  r := pg_temp.saisir(pg_temp.id('F1'), 720, 600, pg_temp.id('CH2')); m := (r ->> 'facture_id')::uuid;
  perform pg_temp.egal(public.factures_compter(a, pg_temp.id('AG1'), q) ->> 'raison', 'meme_facture_a_trancher', 'A3-9 : aucune des deux ne compte');
  update public.chantiers set statut = 'termine' where id = pg_temp.id('CH2');
  r := public.factures_refuser_meme(m, a);
  perform pg_temp.egal(r, '{"ok": true, "compte": false, "raison": "chantier_termine"}'::jsonb, 'A3-9 : chantier terminé entre-temps : raison nommée');
  perform pg_temp.egal((select count(*)::int from public.factures_meme_refus where manuelle_id = m and autre_id = a), 1, 'A3-9 : le « Non » est gardé');
  perform pg_temp.egal(public.statut_de_facture(m)::text, 'a_valider', 'A3-9 : elle reste à traiter');
end $$;

-- ------------------------------------------------------------------ A3-11 : essai, rejet, annulation du rejet (preuve 3.2-3)
do $$
declare f uuid; ch uuid := pg_temp.id('CH'); e0 numeric; q text := 'alice-marqa@exemple.test'; r jsonb;
begin
  perform pg_temp.devant('espace-a');
  e0 := pg_temp.engage(ch);
  f := (pg_temp.saisir(pg_temp.id('F1'), 84, 70, ch) ->> 'facture_id')::uuid;
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 70::numeric, 'A3-11 : elle compte');
  perform public.rejeter_facture(f, 'erreur', 'Essai du test', null, 'acceptee', q, null);
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-11 : rejetée, elle sort de l''engagé');
  r := public.annuler_rejet_facture(f, 'Essai du test', q);
  perform pg_temp.egal(r ->> 'retour', 'acceptee', 'A3-11 : annuler le rejet lui rend son statut');
  perform pg_temp.egal(pg_temp.engage(ch) - e0, 70::numeric, 'A3-11 : elle y revient');
  perform public.marquer_test_facture(f, true, q);
  perform pg_temp.egal(pg_temp.engage(ch), e0, 'A3-11 : facture d''essai : jamais dans les chiffres');
end $$;

-- ------------------------------------------------------------------ A3-12 : voies, rôles, espaces
do $$
declare v text; f1 uuid := pg_temp.id('F1'); m uuid := pg_temp.id('M1');
begin
  perform pg_temp.devant('espace-a');
  foreach v in array array['n8n', 'robot:routine', 'migration', ''] loop
    perform set_config('app.par_ou', v, false);
    perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.saisir(%L, 60, 50)', f1)), 'voie_refusee', 'A3-12 : saisir, voie « ' || v || ' »');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.facture_main_faire_compter(%L)', m)), 'voie_refusee', 'A3-12 : faire compter, voie « ' || v || ' »');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.factures_refuser_meme(%L, %L)', m, m)), 'voie_refusee', 'A3-12 : « Non », voie « ' || v || ' »');
    perform pg_temp.egal(public.factures_compter(m, null, 'alice-marqa@exemple.test') ->> 'raison', 'voie_refusee', 'A3-12 : compter, voie « ' || v || ' »');
  end loop;
  perform pg_temp.devant('espace-a', 'assistant:claude');
  perform pg_temp.egal((pg_temp.saisir(f1, 61, 50) ->> 'compte')::boolean, true, 'A3-12 : l''assistant d''une personne peut saisir');
  -- Une facture avec PDF ne passe JAMAIS par ce raccourci.
  perform pg_temp.egal(pg_temp.detail_de(format('select public.facture_main_faire_compter(%L)', pg_temp.id('A1'))), 'facture_introuvable', 'A3-12 : réservé aux saisies sans PDF');
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.facture_main_faire_compter(%L)', m)), 'facture_introuvable', 'A3-12 : un autre espace ne la voit pas');
  perform pg_temp.egal((select count(*)::int from public.factures_a_la_main), 0, 'A3-12 : rien dans l''autre espace');
end $$;
reset role;
do $$
declare r text; f text;
begin
  foreach f in array array['facture_meme_a_trancher(uuid)', 'facture_main_faire_compter(uuid)', 'factures_saisir_main(uuid, numeric, date, uuid, numeric, uuid, uuid)',
                           'factures_refuser_meme(uuid, uuid)', 'factures_compter(uuid, uuid, text, uuid)'] loop
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || f, 'execute'), false, 'A3-12 : ' || r || ' n''exécute pas ' || f);
    end loop;
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute'), true, 'A3-12 : la porte exécute ' || f);
  end loop;
  -- Même s'il retrouve le droit d'exécuter (rejeu de 007), un rôle de robot est refusé PAR LA FONCTION.
  grant execute on function public.facture_main_faire_compter(uuid), public.facture_main_voie_permise(), public.facture_main_appelant_robot() to robot_reflets;
  perform pg_temp.devant('espace-a');
  set role robot_reflets;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.facture_main_faire_compter(%L)', pg_temp.id('M1'))), 'voie_refusee', 'A3-12 : robot refusé par la fonction');
  reset role;
end $$;

-- ------------------------------------------------------------------ Preuve 3.2-4 : une seule ligne de Trésorerie pour une saisie qui compte, avant et après le « Non »
set role porte;
create temp table ids_t as select * from pg_temp.peupler('espace-t', 'MARQT', '7189004');
grant select on ids_t to public;
reset role;
select pg_temp.entrer('espace-t', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice-marqt@exemple.test');
set role porte;
select pg_temp.devant('espace-t');
select public.tresorerie_regler_depart(public.tresorerie_aujourdhui()) is not null;
select pg_temp.garder('MT', (pg_temp.saisir((select fournisseur_id from ids_t), 960, 800, (select chantier_id from ids_t)) ->> 'facture_id')::uuid) is not null;
select pg_temp.egal(public.statut_de_facture(pg_temp.id('MT'))::text, 'acceptee', 'Preuve 4 : la saisie compte');
select pg_temp.garder('AT', pg_temp.arrivee(pg_temp.siren('7189004'), 960, 800, 'FT-960')) is not null;
reset role;
alter table public.factures_identite disable trigger aa_socle_qui_et_quand;
update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id in (pg_temp.id('MT'), pg_temp.id('AT'));
alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
set role porte;
select pg_temp.entrer('espace-t', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal((public.tresorerie_pont_ajouter(pg_temp.id('MT')) ->> 'fait')::boolean, true, 'Preuve 4 : le pont ajoute la saisie');
select pg_temp.egal((public.tresorerie_pont_ajouter(pg_temp.id('MT')) ->> 'existait')::boolean, true, 'Preuve 4 : une seconde passe n''ajoute rien');
select pg_temp.devant('espace-t');
select pg_temp.egal((public.factures_refuser_meme(pg_temp.id('MT'), pg_temp.id('AT')) ->> 'compte')::boolean, true, 'Preuve 4 : « Non »');
select pg_temp.entrer('espace-t', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal((public.tresorerie_pont_ajouter(pg_temp.id('MT')) ->> 'existait')::boolean, true, 'Preuve 4 : après le « Non », rien de plus');
select pg_temp.devant('espace-t');
select pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = pg_temp.id('MT')), 1, 'Preuve 4 : une seule ligne de Trésorerie');

-- ------------------------------------------------------------------ A3-13 : retour arrière (deux fois), puis remise : les corps de 121 et de 145 reviennent mot pour mot
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table corps189 as select p.proname, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_saisir_main', 'factures_refuser_meme', 'factures_compter');
create temp table avant_retour as select public.statut_de_facture(pg_temp.id('M1'))::text as s, (select count(*) from public.factures_decisions) as d;
\ir ../scripts/194-revenir.sql   -- 194 s'appuie sur 191 : le retour de 191 s'arrête tant qu'elle est en place
\ir ../scripts/191-revenir.sql
\ir ../scripts/189-revenir.sql
\ir ../scripts/189-revenir.sql
create temp table corps_retour as select p.oid::regprocedure::text as sig, md5(p.prosrc) as def from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_saisir_main', 'factures_refuser_meme', 'factures_compter');
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  perform pg_temp.egal(to_regprocedure('public.facture_meme_a_trancher(uuid)') is null and to_regprocedure('public.facture_main_faire_compter(uuid)') is null, true, 'A3-13 : retour arrière : fonctions retirées');
  perform pg_temp.egal((select s from avant_retour), public.statut_de_facture(pg_temp.id('M1'))::text, 'A3-13 : retour arrière : une saisie qui compte le reste');
  perform pg_temp.egal((select d from avant_retour), (select count(*) from public.factures_decisions), 'A3-13 : retour arrière : aucune ligne touchée');
end $$;
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/145_compter_sans_valider.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from corps_retour c where c.def = (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure('public.' || c.sig))), 3, 'A3-13 : retour arrière : les corps de 121 et de 145, mot pour mot');
end $$;
\ir ../migrations/189_facture_main_compte.sql
do $$ begin
  perform pg_temp.egal((select count(*)::int from corps189 c join pg_proc p on p.proname = c.proname and p.pronamespace = 'public'::regnamespace and md5(p.prosrc) = c.def), 3, 'A3-13 : rejouer 189 remet tout');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'factures_saisir_main'), 1, 'A3-13 : toujours une seule fonction de saisie');
end $$;
reset role;
select set_config('app.par_ou', '', false);
