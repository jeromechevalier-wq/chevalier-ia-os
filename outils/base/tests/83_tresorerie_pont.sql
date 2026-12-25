-- 83 : le PONT depuis les Achats vers la Trésorerie (migration 083, brief PR 2). Données INVENTÉES seulement (espaces espace-a à espace-c, personnes alice@exemple.test dans la liste
-- et bob@exemple.test hors liste, fournisseurs « Fournisseur A », montants ronds 100 €). Chaque message d'erreur commence par le numéro du critère (T-PR2.1…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date, jamais en dur) : le test passe quel que soit le jour où on le lance. Une facture ne peut pas être
-- « arrivée avant » : l'arrivée est toujours maintenant ; le jour J est donc posé à demain (rien n'est éligible) puis à aujourd'hui (tout l'est).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
-- Jour J = aujourd'hui et arrivées reculées de 11 minutes : jamais à cheval sur minuit (heure de Paris).
select pg_temp.loin_de_minuit();

-- ------------------------------------------------------------------ Aides
create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- routine(espace) : ce que fait la porte pour la routine du pont (personne et « par où » = robot:routine).
create or replace function pg_temp.routine(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.devant(p_espace, 'robot:routine', 'robot:routine');
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
-- facture(nom, numéro, TTC, type, échéance lue, date de la facture) : une facture d'Achats, écrite par le robot (comme la vraie arrivée), dans l'espace de la séance.
create or replace function pg_temp.facture(p_nom text, p_num text, p_ttc numeric, p_type text, p_echeance text default null, p_date date default date '2026-11-02') returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, p_date, p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001')))))
  returning id into v_f;
  -- M5 : le contrôle (a) ignore les factures arrivées depuis moins de 10 minutes : la facture « arrive » ici il y a 11 minutes (jamais de quoi changer de jour).
  reset role;
  alter table public.factures_identite disable trigger aa_socle_qui_et_quand;   -- ce déclencheur fige cree_le : on le coupe le temps de reculer l'heure d'arrivée
  update public.factures_identite set cree_le = cree_le - interval '11 minutes' where id = v_f;
  alter table public.factures_identite enable trigger aa_socle_qui_et_quand;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- lecture_tardive(facture, échéance) : la lecture arrive APRÈS la ligne : un nouveau scan, que la vue factures affiche (le dernier tant que la facture n'est pas décidée).
create or replace function pg_temp.lecture_tardive(p_facture uuid, p_echeance text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (source_nom, source_ref, facture_id, fournisseur, numero, date_facture, montant_ttc, type_document, extraction)
  select 'relecture', 'relecture-' || gen_random_uuid()::text, p_facture, f.fournisseur, f.numero, f.date_facture, f.montant_ttc, f.type_document,
         jsonb_strip_nulls(jsonb_build_object('numero', f.numero, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
    from public.factures f where f.id = p_facture;
  perform pg_temp.redevenir(v_role, v_qui);
end $$;
-- Les gestes d'Achats (par l'administrateur des tests, en personne listée ou non : ils n'ont rien à voir avec la trésorerie).
create or replace function pg_temp.refuser(p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'refusee', motif_refus = 'Doublon (essai)', decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
-- accepter(facture) : la décision d'acceptation (agence créée pour l'essai), requise avant d'archiver une facture.
create or replace function pg_temp.accepter(p_facture uuid) returns void language plpgsql as $$
declare v_ag uuid; v_ent uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_ent from public.creer_agence_et_fournisseur(pg_temp.siren('7400001') || '00027', null, 'Fournisseur A', 'Agence Nord', 'Lyon', 'bob@exemple.test') a;
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.essai_robot(p_role text, p_sql text) returns text language plpgsql as $$
declare v_avant text := current_user; v_n bigint; v_detail text;
begin
  execute format('set role %I', p_role);
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    execute format('set role %I', v_avant);
    return 'erreur:' || sqlstate || ':' || coalesce(v_detail, '');
  end;
  execute format('set role %I', v_avant);
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
-- passe() : ce que fait la routine à chaque passage : ajouter, retirer, remettre, dater, page par page. Rend le nombre de gestes FAITS de chaque sorte.
create or replace function pg_temp.passe() returns jsonb language plpgsql as $$
declare r record; v_n jsonb := jsonb_build_object('ajouter', 0, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0);
begin
  for r in select cible_id from public.tresorerie_pont_a_ajouter(null, null, 500) loop
    if (public.tresorerie_pont_ajouter(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{ajouter}', to_jsonb((v_n ->> 'ajouter')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_retirer(null, null, 500) loop
    if (public.tresorerie_pont_retirer(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{retirer}', to_jsonb((v_n ->> 'retirer')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_remettre(null, null, 500) loop
    if (public.tresorerie_pont_remettre(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{remettre}', to_jsonb((v_n ->> 'remettre')::int + 1)); end if;
  end loop;
  for r in select cible_id from public.tresorerie_pont_a_dater(null, null, 500) loop
    if (public.tresorerie_pont_dater(r.cible_id) ->> 'fait')::boolean then v_n := jsonb_set(v_n, '{dater}', to_jsonb((v_n ->> 'dater')::int + 1)); end if;
  end loop;
  return v_n;
end $$;
-- La ligne de trésorerie d'une facture, lue par alice (l'écran) : colonnes utiles.
create or replace function pg_temp.ligne(p_facture uuid) returns public.tresorerie_lignes language sql as $$ select l.* from public.tresorerie_lignes l where l.facture_id = p_facture $$;
create or replace function pg_temp.nb_histo(p_ligne uuid, p_action text) returns integer language sql as $$
  select count(*)::int from public.tresorerie_historique h where h.ligne_id = p_ligne and h.action = p_action $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : alice listée dans les espaces a et b (jamais bob) ; espace c : liste vide
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'bob@exemple.test');
create temp table t83 (cle text primary key, id uuid);
grant select, insert, update on t83 to public;
-- Les factures de l'espace a (créées AVANT le jour J : aucune n'a de ligne tant qu'il n'est pas posé).
do $$
begin
  insert into t83 values
    ('f1', pg_temp.facture('Fournisseur A', 'FA-1', 100, 'facture', to_char(public.tresorerie_aujourdhui() + 60, 'YYYY-MM-DD'))),
    ('avoir', pg_temp.facture('Fournisseur A', 'AV-1', 100, 'avoir')),
    ('sans_montant', pg_temp.facture('Fournisseur A', 'FA-3', null, 'facture', 'pas une date')),
    ('impossible', pg_temp.facture('Fournisseur A', 'FA-4', 100, 'facture', '2026-02-30')),
    ('mal_formee', pg_temp.facture('Fournisseur A', 'FA-5', 100, 'facture', '31/01/2027')),
    ('future', pg_temp.facture('Fournisseur A', 'FA-6', 100, 'facture', null, date '2099-01-01'));
end $$;
-- Un espace b avec une facture : il sert au cloisonnement.
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin insert into t83 values ('b1', pg_temp.facture('Fournisseur B', 'FB-1', 100, 'facture', null)); end $$;
select pg_temp.entrer('espace-a', 'bob@exemple.test');

-- ------------------------------------------------------------------ T-PR2.5 : le jour J
-- Sans réglage : rien n'est ajouté, la liste est vide, la fonction n'écrit rien, le jour J est nul.
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v jsonb;
begin
  perform pg_temp.egal(public.tresorerie_pont_depart(), null::date, 'T-PR2.5 : sans réglage, pas de jour J');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_ajouter(null, null, 500)), 0, 'T-PR2.5 : sans réglage, la liste à ajouter est vide');
  v := public.tresorerie_pont_ajouter((select id from t83 where cle = 'f1'));
  perform pg_temp.egal((v ->> 'fait')::boolean, false, 'T-PR2.5 : sans réglage, rien n''est ajouté');
  perform pg_temp.egal(pg_temp.passe(), jsonb_build_object('ajouter', 0, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0), 'T-PR2.5 : sans réglage, une passe ne fait rien');
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'jour_j')::boolean, false, 'T-PR2.5 : le contrôle dit « jour J non réglé »');
end $$;
-- Réglage : refusé à la voie routine et à une personne non listée ; permis à alice, par l'écran, et historisé.
do $$
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_regler_depart(%L)', (public.tresorerie_aujourdhui())::text), 'acces_refuse');
end $$;
select pg_temp.devant('espace-a', 'bob@exemple.test');
select pg_temp.doit_echouer(format('select public.tresorerie_regler_depart(%L)', (public.tresorerie_aujourdhui())::text), 'acces_refuse');
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r jsonb;
begin
  perform pg_temp.doit_echouer('select public.tresorerie_regler_depart(null)', 'date_obligatoire');
  r := public.tresorerie_regler_depart(public.tresorerie_aujourdhui() + 1);
  perform pg_temp.egal((select depart_le from public.tresorerie_reglages), public.tresorerie_aujourdhui() + 1, 'T-PR2.5 : alice règle le jour J à demain');
  perform pg_temp.egal(jsonb_array_length(r -> 'avertissements'), 0, 'T-PR2.5 : le poser la première fois n''avertit pas');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'regler_depart' and qui = 'alice@exemple.test'), 1, 'T-PR2.5 : le réglage est historisé');
end $$;
-- Jour J = demain : toutes les factures, arrivées aujourd'hui, sont « arrivées avant » : aucune ligne, même celle dont la date écrite est après (FA-6, 2099).
select pg_temp.routine('espace-a');
do $$
begin
  perform pg_temp.egal(public.tresorerie_pont_depart(), public.tresorerie_aujourdhui() + 1, 'T-PR2.5 : la routine lit le jour J');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_ajouter(null, null, 500)), 0, 'T-PR2.5 : arrivée avant le jour J : pas dans la liste (même datée après)');
  perform pg_temp.egal((public.tresorerie_pont_ajouter((select id from t83 where cle = 'future')) ->> 'fait')::boolean, false, 'T-PR2.5 : datée après mais arrivée avant : pas de ligne');
end $$;
-- Jour J = aujourd'hui : l'avancer ajoute (voulu) ; l'écran prévient. Ce qui est daté avant le jour J (2026-11-02) mais arrivé après est ajouté.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare r jsonb;
begin
  r := public.tresorerie_regler_depart(public.tresorerie_aujourdhui());
  perform pg_temp.egal(exists (select 1 from jsonb_array_elements(r -> 'avertissements') a where a ->> 'code' = 'depart_avance'), true, 'T-PR2.5 : avancer le jour J prévient');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'regler_depart'), 2, 'T-PR2.5 : chaque réglage est historisé');
  -- Le même jour : rien de plus.
  perform public.tresorerie_regler_depart(public.tresorerie_aujourdhui());
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'regler_depart'), 2, 'T-PR2.5 : régler le même jour n''écrit rien');
end $$;

-- ------------------------------------------------------------------ T-PR2.1, T-PR2.2, T-PR2.4 : une passe ajoute une ligne et une échéance par facture éligible ; rejouée, rien de plus
select pg_temp.routine('espace-a');
create temp table t83_passe1 (n jsonb);
grant select, insert on t83_passe1 to public;
do $$
begin
  insert into t83_passe1 values (pg_temp.passe());
  perform pg_temp.egal((select n from t83_passe1), jsonb_build_object('ajouter', 6, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0), 'T-PR2.1 : une passe ajoute les six factures éligibles');
  perform pg_temp.egal(pg_temp.passe(), jsonb_build_object('ajouter', 0, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0), 'T-PR2.1 : rejouée, une passe ne fait rien');
  perform pg_temp.egal((public.tresorerie_pont_ajouter((select id from t83 where cle = 'f1')) ->> 'existait')::boolean, true, 'T-PR2.1 : une facture qui a déjà sa ligne : existait = vrai');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_f1 uuid := (select id from t83 where cle = 'f1');
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 6, 'T-PR2.1 : six lignes');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances), 6, 'T-PR2.1 : six échéances');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where (select count(*) from public.tresorerie_echeances e where e.ligne_id = l.id and e.rang = 1) <> 1), 0, 'T-PR2.1 : une échéance de rang 1 par ligne');
  perform pg_temp.egal((select l.origine from pg_temp.ligne(v_f1) l), 'achats', 'T-PR2.1 : l''origine est « achats »');
  perform pg_temp.egal((select l.cree_par from pg_temp.ligne(v_f1) l), 'robot:routine', 'T-PR2.12 : la ligne est écrite par la routine');
  perform pg_temp.egal((select l.par_ou from pg_temp.ligne(v_f1) l), 'robot:routine', 'T-PR2.12 : « par où » = robot:routine');
  -- T-PR2.2 : l'échéance valide est copiée en date_lue, jamais en date_saisie.
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e join pg_temp.ligne(v_f1) l on l.id = e.ligne_id), public.tresorerie_aujourdhui() + 60, 'T-PR2.2 : l''échéance valide est copiée en date lue');
  perform pg_temp.egal((select e.date_saisie from public.tresorerie_echeances e join pg_temp.ligne(v_f1) l on l.id = e.ligne_id), null::date, 'T-PR2.2 : jamais dans date_saisie');
  perform pg_temp.egal((select date_echeance from public.tresorerie_v_echeances where facture_id = v_f1), public.tresorerie_aujourdhui() + 60, 'T-PR2.2 : la date prévue de la vue est la date lue');
  -- Absente, mal formée, impossible : pas de date lue, la ligne existe.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances e join public.tresorerie_lignes l on l.id = e.ligne_id
                         where l.facture_id in (select id from t83 where cle in ('avoir', 'sans_sans', 'sans_montant', 'impossible', 'mal_formee', 'future')) and e.date_lue is not null), 0,
    'T-PR2.2 : échéance absente, mal formée ou impossible (2026-02-30) : pas de date lue, sans erreur, ligne créée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.facture_id in (select id from t83 where cle in ('avoir', 'sans_montant', 'impossible', 'mal_formee', 'future'))), 5, 'T-PR2.2 : et les lignes sont créées');
  -- T-PR2.4 : les signes. Facture de 100 = -100 ; avoir de 100 (positif) = +100 ; lecture ratée : ligne visible, montant absent, jamais 0.
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where facture_id = v_f1), -100::numeric, 'T-PR2.4 : facture de 100 = -100');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where facture_id = (select id from t83 where cle = 'avoir')), 100::numeric, 'T-PR2.4 : avoir de 100 = +100');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where facture_id = (select id from t83 where cle = 'sans_montant')), 1, 'T-PR2.4 : lecture ratée : la ligne est visible');
  perform pg_temp.egal((select montant_signe from public.tresorerie_v_echeances where facture_id = (select id from t83 where cle = 'sans_montant')), null::numeric, 'T-PR2.4 : lecture ratée : montant absent, jamais 0');
  perform pg_temp.egal((select sans_montant from public.tresorerie_v_echeances where facture_id = (select id from t83 where cle = 'sans_montant')), true, 'T-PR2.4 : lecture ratée : marquée sans montant');
  -- T-PR2.12 : une ligne d'historique par action de la routine.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'creer_ligne' and qui = 'robot:routine' and par_ou = 'robot:routine'), 6, 'T-PR2.12 : une ligne d''historique par ligne créée, au nom de la routine');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.action = 'creer_ligne' and h.echeance_id is null), 0, 'T-PR2.12 : chaque ligne d''historique cite l''échéance d''origine');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR2.2, T-PR2.3 : la lecture arrive APRÈS la ligne ; découpage avant l'arrivée de la lecture ; la date lue ne bouge plus
select pg_temp.entrer('espace-a', 'bob@exemple.test');
do $$
begin
  insert into t83 values ('tardive', pg_temp.facture('Fournisseur A', 'FA-7', 100, 'facture', null)), ('decoupee', pg_temp.facture('Fournisseur A', 'FA-8', 100, 'facture', null));
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal((pg_temp.passe() ->> 'ajouter')::int, 2, 'T-PR2.2 : deux nouvelles lignes, sans date lue'); end $$;
-- Une personne découpe la ligne « decoupee » en deux parts AVANT l'arrivée de la lecture.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'decoupee'));
begin
  perform public.tresorerie_decouper(v_l, '[{"montant": 50}, {"montant": 50}]'::jsonb);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_l), 2, 'T-PR2.2 : la ligne découpée a deux parts visibles');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.lecture_tardive((select id from t83 where cle = 'tardive'), to_char(public.tresorerie_aujourdhui() + 30, 'YYYY-MM-DD'));
select pg_temp.lecture_tardive((select id from t83 where cle = 'decoupee'), to_char(public.tresorerie_aujourdhui() + 31, 'YYYY-MM-DD'));
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v_n jsonb;
begin
  -- Avant la passe, le contrôle voit les deux écarts (g) : date lue absente alors que la facture a une échéance valide.
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'g')::int, 2, 'T-PR2.10 : le contrôle compte les deux dates lues manquantes (g)');
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'dater')::int, 2, 'T-PR2.2 : la passe suivante pose la date lue des deux lignes, une fois');
  perform pg_temp.egal((pg_temp.passe() ->> 'dater')::int, 0, 'T-PR2.2 : et une seule fois');
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'g')::int, 0, 'T-PR2.10 : après la passe, plus d''écart (g)');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_t uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'tardive'));
        v_d uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'decoupee'));
        v_origine uuid;
begin
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e where e.ligne_id = v_t), public.tresorerie_aujourdhui() + 30, 'T-PR2.2 : lecture arrivée après : la date lue est posée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = v_t and action = 'date_lue' and qui = 'robot:routine'), 1, 'T-PR2.12 : la date lue laisse UNE ligne d''historique');
  perform pg_temp.egal((select e.date_saisie from public.tresorerie_echeances e where e.ligne_id = v_t), null::date, 'T-PR2.2 : jamais dans date_saisie');
  -- Le découpage : la date lue est sur l'échéance d'ORIGINE (remplacée), pas sur les parts (point M7, la vue des dates lues la montre).
  v_origine := (select h.echeance_id from public.tresorerie_historique h where h.ligne_id = v_d and h.action = 'creer_ligne');
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e where e.id = v_origine), public.tresorerie_aujourdhui() + 31, 'T-PR2.2 : découpée avant la lecture : la date lue va sur l''échéance d''origine');
  perform pg_temp.egal((select e.remplacee_le is not null from public.tresorerie_echeances e where e.id = v_origine), true, 'T-PR2.2 : cette échéance d''origine est remplacée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances e where e.ligne_id = v_d and e.remplacee_le is null and e.date_lue is not null), 0, 'T-PR2.2 : les parts ne reçoivent jamais de date lue');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id = v_d and date_lue is not null), 0, 'T-PR2.2 : la vue des échéances n''affiche aucune date lue sur les parts');
  perform pg_temp.egal((select date_lue from public.tresorerie_v_dates_lues where ligne_id = v_d), public.tresorerie_aujourdhui() + 31, 'M7 : la vue des dates lues garde la date de l''échéance remplacée');
  perform pg_temp.egal((select remplacee from public.tresorerie_v_dates_lues where ligne_id = v_d), true, 'M7 : et dit qu''elle est remplacée');
  perform pg_temp.egal((select remplacee from public.tresorerie_v_dates_lues where ligne_id = v_t), false, 'M7 : une échéance en cours n''est pas remplacée');
  -- « Défaire » reste possible après le geste de la routine (un changement de date lue n'est pas un changement de la personne).
  perform public.tresorerie_changer_date((select id from public.tresorerie_echeances where ligne_id = v_t and remplacee_le is null), public.tresorerie_aujourdhui() + 40);
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e where e.ligne_id = v_t), public.tresorerie_aujourdhui() + 30, 'T-PR2.3 : la date saisie s''écrit à côté, la date lue reste');
end $$;
reset role;
-- T-PR2.3 : l'échéance change ensuite dans Achats : la ligne ne change pas, le contrôle (f) l'indique, sans erreur.
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.lecture_tardive((select id from t83 where cle = 'tardive'), to_char(public.tresorerie_aujourdhui() + 90, 'YYYY-MM-DD'));
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v jsonb; v_h integer;
begin
  perform pg_temp.egal((pg_temp.passe() ->> 'dater')::int, 0, 'T-PR2.3 : une fois posée, la date lue ne bouge plus (pas de nouveau geste)');
  v := public.tresorerie_pont_controle();
  perform pg_temp.egal((v ->> 'f')::int, 1, 'T-PR2.3 : le contrôle (f) indique la date lue différente de celle de la facture');
  perform pg_temp.egal(((v ->> 'a')::int + (v ->> 'c')::int + (v ->> 'd')::int + (v ->> 'g')::int), 0, 'T-PR2.3 : (f) est une information : aucune erreur (a, c, d, g à zéro)');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_t uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'tardive'));
begin
  perform pg_temp.egal((select e.date_lue from public.tresorerie_echeances e where e.ligne_id = v_t), public.tresorerie_aujourdhui() + 30, 'T-PR2.3 : la ligne n''a pas changé');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = v_t and action = 'date_lue'), 1, 'T-PR2.3 : et son historique non plus');
  -- La garde de la base : même par la porte de la routine, la date lue posée ne s'écrase pas.
  perform pg_temp.doit_echouer(format('update public.tresorerie_echeances set date_lue = date ''2030-01-01'' where ligne_id = %L', v_t), 'tresorerie_par_fonction');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR2.6 : essai, refus, réouverture, archivage, retrait par une personne
select pg_temp.entrer('espace-a', 'bob@exemple.test');
do $$
declare v_f uuid;
begin
  insert into t83 values ('essai', pg_temp.facture('Fournisseur A', 'FA-10', 100, 'facture', null));
  perform public.marquer_test_facture((select id from t83 where cle = 'essai'), true, 'bob@exemple.test');
  insert into t83 values ('refusee', pg_temp.facture('Fournisseur A', 'FA-11', 100, 'facture', null));
  perform pg_temp.refuser((select id from t83 where cle = 'refusee'));
  insert into t83 values ('archivee_avant', pg_temp.facture('Fournisseur A', 'FA-12', 100, 'facture', null));
  perform pg_temp.accepter((select id from t83 where cle = 'archivee_avant'));
  insert into t83 values ('retiree_personne', pg_temp.facture('Fournisseur A', 'FA-13', 100, 'facture', null));
  insert into t83 values ('refusee_remise', pg_temp.facture('Fournisseur A', 'FA-14', 100, 'facture', null));
  insert into t83 values ('archivee_apres', pg_temp.facture('Fournisseur A', 'FA-15', 100, 'facture', null));
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v_n jsonb;
begin
  -- (a) avant la passe : le contrôle .
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'a')::int, 5, 'T-PR2.10 : le contrôle (a) compte les factures éligibles sans ligne (hors essai)');
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'ajouter')::int, 5, 'T-PR2.6 : cinq lignes (la facture d''essai n''en a jamais)');
  perform pg_temp.egal((v_n ->> 'retirer')::int, 1, 'T-PR2.6 : la facture refusée reçoit sa ligne puis est retirée dans la même passe');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_r public.tresorerie_lignes := pg_temp.ligne((select id from t83 where cle = 'refusee'));
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'essai')), 0, 'T-PR2.6 : une facture d''essai n''a jamais de ligne');
  perform pg_temp.egal(v_r.archive_le is not null, true, 'T-PR2.6 : la ligne de la facture refusée est retirée');
  perform pg_temp.egal(v_r.retrait_auto, true, 'T-PR2.6 : retrait automatique');
  perform pg_temp.egal(v_r.pont_fige, false, 'T-PR2.6 : personne n''y a touché');
  perform pg_temp.egal(v_r.commentaire_retrait, 'facture refusée ou d''essai dans les Achats', 'T-PR2.6 : la raison du retrait automatique');
  perform pg_temp.egal(pg_temp.nb_histo(v_r.id, 'creer_ligne'), 1, 'T-PR2.6 : la ligne reste dans l''historique : création');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = v_r.id and action = 'retrait_auto' and qui = 'robot:routine'), 1, 'T-PR2.12 : et son retrait, au nom de la routine');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where facture_id = (select id from t83 where cle = 'refusee')), 0, 'T-PR2.6 : une ligne retirée n''est plus dans la vue');
  -- Acceptée avant la passe : elle garde sa ligne, et en reçoit une si elle n'en avait pas.
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'archivee_avant') and archive_le is null), 1, 'T-PR2.6 : une facture acceptée avant la passe reçoit sa ligne');
end $$;
reset role;
-- Facture acceptée APRÈS : elle garde sa ligne.
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.accepter((select id from t83 where cle = 'archivee_apres'));
-- Facture rouverte : la passe remet la ligne.
select public.rouvrir_facture((select id from t83 where cle = 'refusee'), 'Réouverture (essai)', 'bob@exemple.test');
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v_n jsonb;
begin
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'd')::int, 1, 'T-PR2.10 : le contrôle (d) voit la ligne retirée par la routine dont la facture est rouverte');
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'remettre')::int, 1, 'T-PR2.6 : facture rouverte : la passe remet la ligne');
  perform pg_temp.egal((v_n ->> 'retirer')::int, 0, 'T-PR2.6 : et ne retire rien');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_r public.tresorerie_lignes := pg_temp.ligne((select id from t83 where cle = 'refusee'));
begin
  perform pg_temp.egal(v_r.archive_le is null, true, 'T-PR2.6 : la ligne rouverte est de nouveau visible');
  perform pg_temp.egal(v_r.retrait_auto, false, 'T-PR2.6 : plus de retrait automatique');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where ligne_id = v_r.id and action = 'remise_auto' and qui = 'robot:routine'), 1, 'T-PR2.12 : la remise est historisée au nom de la routine');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'archivee_apres') and archive_le is null), 1, 'T-PR2.6 : une facture acceptée garde sa ligne');
end $$;
-- Une personne retire une ligne : la routine ne la remet JAMAIS, même facture valable.
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'retiree_personne'));
begin
  perform public.tresorerie_retirer_ligne(v_l, 'Doublon (essai)');
  perform pg_temp.egal((select l.pont_fige from public.tresorerie_lignes l where l.id = v_l), true, 'T-PR2.6 : la ligne retirée par une personne est figée');
  perform pg_temp.egal((select l.retrait_auto from public.tresorerie_lignes l where l.id = v_l), false, 'T-PR2.6 : et son retrait n''est pas automatique');
end $$;
-- Ligne retirée par la routine, remise par une personne, facture toujours refusée : la passe suivante ne la retire pas.
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.refuser((select id from t83 where cle = 'refusee_remise'));
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.egal((pg_temp.passe() ->> 'retirer')::int, 1, 'T-PR2.6 : la facture refusée après coup : la routine retire sa ligne'); end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'refusee_remise'));
begin
  perform public.tresorerie_remettre_ligne(v_l);
end $$;
select pg_temp.routine('espace-a');
do $$
declare v_n jsonb;
begin
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'retirer')::int + (v_n ->> 'remettre')::int, 0, 'T-PR2.6 : remise par une personne, facture toujours refusée : la passe ne la retire pas');
  -- Contrôle : une ligne figée n'est jamais une erreur (c).
  perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'c')::int, 0, 'T-PR2.10 : une ligne figée par une personne n''est pas comptée (c)');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'retiree_personne'));
        v_ar uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'refusee_remise'));
begin
  perform pg_temp.egal((select l.archive_le is not null from public.tresorerie_lignes l where l.id = v_l), true, 'T-PR2.6 : la ligne retirée par une personne reste retirée après la passe');
  perform pg_temp.egal((select l.archive_le is null and l.pont_fige and not l.retrait_auto from public.tresorerie_lignes l where l.id = v_ar), true, 'T-PR2.6 : la ligne remise par une personne reste visible et figée');
  -- « Défaire » la remise de la personne : la ligne est de nouveau retirée, figée, et non automatique.
  perform public.tresorerie_defaire((select h.id from public.tresorerie_historique h where h.ligne_id = v_ar and h.action = 'remettre'));
  perform pg_temp.egal((select l.archive_le is not null and l.pont_fige and not l.retrait_auto from public.tresorerie_lignes l where l.id = v_ar), true, 'T-PR2.6 : défaire une remise fige la ligne');
  -- Une personne qui retire une ligne déjà retirée par la routine l'adopte.
  perform public.tresorerie_remettre_ligne(v_ar);
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR2.7 : aucun déclencheur ni règle ajouté aux tables des Achats ; l'arrivée d'une facture ne dépend pas du pont
create temp table t83_achats_avant as
  select string_agg(x.d, E'\n' order by x.d) as empreinte from (
    select c.relname || ':trigger:' || pg_get_triggerdef(g.oid) as d from pg_trigger g join pg_class c on c.oid = g.tgrelid
     where not g.tgisinternal and c.relnamespace = 'public'::regnamespace and c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')
    union all
    select c.relname || ':policy:' || p.polname || ':' || p.polcmd::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
      from pg_policy p join pg_class c on c.oid = p.polrelid
     where c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')) x;
grant select on t83_achats_avant to public;
do $$
begin
  perform pg_temp.egal((select empreinte is not null from t83_achats_avant), true, 'T-PR2.7 : le relevé des déclencheurs et des règles des tables des Achats n''est pas vide');
  -- Aucun de ces déclencheurs ni de ces règles ne cite la trésorerie, et aucune fonction de déclencheur non plus.
  perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_proc p on p.oid = g.tgfoid
                         where not g.tgisinternal and c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')
                           and (p.prosrc ilike '%tresorerie%' or pg_get_triggerdef(g.oid) ilike '%tresorerie%')), 0, 'T-PR2.7 (1) : aucun déclencheur des tables des Achats ne touche la trésorerie');
  perform pg_temp.egal((select count(*)::int from pg_policy p join pg_class c on c.oid = p.polrelid
                         where c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')
                           and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') ilike '%tresorerie%' or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ilike '%tresorerie%')), 0, 'T-PR2.7 (1) : aucune règle des tables des Achats ne touche la trésorerie');
end $$;
-- (1) Rejouer 083 ne change rien à ces tables ; (2) rend-la inutilisable : une facture arrive comme avant (transaction annulée).
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
do $$
declare v_apres text;
begin
  select string_agg(x.d, E'\n' order by x.d) into v_apres from (
    select c.relname || ':trigger:' || pg_get_triggerdef(g.oid) as d from pg_trigger g join pg_class c on c.oid = g.tgrelid
     where not g.tgisinternal and c.relnamespace = 'public'::regnamespace and c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')
    union all
    select c.relname || ':policy:' || p.polname || ':' || p.polcmd::text || ':' || coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ':' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '')
      from pg_policy p join pg_class c on c.oid = p.polrelid
     where c.relname in ('factures_identite', 'factures_scans', 'factures_decisions', 'factures_corrections', 'lignes_facture_lues')) x;
  perform pg_temp.egal(v_apres, (select empreinte from t83_achats_avant), 'T-PR2.7 (1) : les déclencheurs et les règles des tables des Achats sont identiques avant et après 083');
end $$;
begin;
do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'tresorerie\_pont\_%' or p.proname = 'tresorerie_entrer_pont') loop
    execute format('revoke all on function %s from porte', f);
  end loop;
end $$;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
do $$
declare v uuid;
begin
  v := pg_temp.facture('Fournisseur A', 'FA-99', 100, 'facture', null);
  perform pg_temp.egal((select count(*)::int from public.factures where id = v), 1, 'T-PR2.7 (2) : sans les fonctions du pont, une facture arrive et crée sa fiche comme avant');
  perform pg_temp.egal((select count(*)::int from public.factures_scans where facture_id = v), 1, 'T-PR2.7 (2) : et son scan');
end $$;
rollback;

-- ------------------------------------------------------------------ T-PR2.8 : la routine ne passe que par ses fonctions
set role porte;
select pg_temp.routine('espace-a');
-- appels() : une requête par fonction de l'ÉCRAN (celles qui commencent par tresorerie_entrer()) ; la liste est vérifiée contre pg_proc : une fonction oubliée fait rougir le test.
create or replace function pg_temp.appels() returns text[] language plpgsql as $$
declare s uuid := gen_random_uuid(); l uuid := gen_random_uuid(); e uuid := gen_random_uuid();
begin
  return array[
    format('select public.tresorerie_creer_societe(%L, %L)', 'Société X', 'client'),
    format('select public.tresorerie_modifier_societe(%L, %L::jsonb)', s, '{"nom": "Société Y"}'),
    format('select public.tresorerie_ajouter_ligne(%L, %L, null, 100)', s, 'F-X'),
    format('select public.tresorerie_ajouter_mouvement(%L, null, %L, null, 100, %L)', 'client', gen_random_uuid(), public.tresorerie_aujourdhui()::text),
    format('select public.tresorerie_ajouter_ligne_facture(%L)', (select id from t83 where cle = 'f1')),
    format('select public.tresorerie_regler(%L)', e),
    format('select public.tresorerie_remettre_a_payer(%L)', e),
    format('select public.tresorerie_changer_date(%L, %L)', e, (public.tresorerie_aujourdhui() + 3)::text),
    format('select public.tresorerie_decouper(%L, %L::jsonb)', l, '[{"montant": 50}, {"montant": 50}]'),
    format('select public.tresorerie_redecouper_reste(%L, %L::jsonb)', l, '[{"montant": 100}]'),
    format('select public.tresorerie_marquer_urgent(%L, true)', l),
    format('select public.tresorerie_corriger_ligne(%L, %L::jsonb)', l, '{"urgent": true}'),
    format('select public.tresorerie_delegation(%L, true)', e),
    format('select public.tresorerie_delegation_payee(%L)', e),
    format('select public.tresorerie_retirer_ligne(%L, %L)', l, 'essai'),
    format('select public.tresorerie_remettre_ligne(%L)', l),
    format('select public.tresorerie_defaire(%L)', gen_random_uuid()),
    format('select public.tresorerie_saisir_solde(1, %L)', public.tresorerie_aujourdhui()),
    format('select public.tresorerie_creer_repetition(%L, %L, 5, 100)', s, 'mois'),
    format('select public.tresorerie_arreter_repetition(%L)', gen_random_uuid()),
    format('select public.tresorerie_regler_depart(%L)', (public.tresorerie_aujourdhui() + 3)::text),
    format('select public.tresorerie_fusionner_societes(%L, %L)', s, gen_random_uuid()),
    format('select public.tresorerie_modifier_repetition(%L, %L::jsonb)', gen_random_uuid(), '{"montant": 5}'),
    format('select public.tresorerie_generer_maintenant(%L)', gen_random_uuid()),
    format('select public.tresorerie_creer_repetition_depuis_ligne(%L, %L)', l, 'mois'),
    format('select public.tresorerie_reprise_appliquer(%L::jsonb, true)', '{}'),
    format('select public.tresorerie_reprise_annuler(%L, %L)', 'abababababab', 'essai'),
    format('select public.tresorerie_relier(%L, %L)', l, gen_random_uuid()),   -- 101
    format('select public.tresorerie_pas_doublon(%L, %L)', l, gen_random_uuid()),
    format('select public.tresorerie_reporter_paiement(%L, %L)', l, gen_random_uuid())];   -- 200
end $$;
grant execute on function pg_temp.appels() to public;
-- pont(): une requête par fonction du PONT.
create or replace function pg_temp.appels_pont() returns text[] language plpgsql as $$
begin
  return array[
    format('select public.tresorerie_pont_ajouter(%L)', gen_random_uuid()),
    format('select public.tresorerie_pont_retirer(%L)', gen_random_uuid()),
    format('select public.tresorerie_pont_remettre(%L)', gen_random_uuid()),
    format('select public.tresorerie_pont_dater(%L)', gen_random_uuid()),
    'select count(*) from public.tresorerie_pont_a_ajouter(null, null, 5)',
    'select count(*) from public.tresorerie_pont_a_retirer(null, null, 5)',
    'select count(*) from public.tresorerie_pont_a_remettre(null, null, 5)',
    'select count(*) from public.tresorerie_pont_a_dater(null, null, 5)',
    format('select public.tresorerie_pont_generer(%L)', gen_random_uuid()),
    'select count(*) from public.tresorerie_pont_a_generer(null, null, 5)',
    'select public.tresorerie_pont_depart()::text',
    'select public.tresorerie_pont_controle()::text'];
end $$;
grant execute on function pg_temp.appels_pont() to public;
do $$
declare v_sql text; v_f record; v_noms text[]; v_n bigint;
begin
  -- (1) Par la voie routine, chaque fonction de l'écran répond acces_refuse (jamais une écriture).
  foreach v_sql in array pg_temp.appels() loop
    perform pg_temp.doit_echouer(v_sql, 'acces_refuse');
  end loop;
  -- La liste ci-dessus couvre TOUTES les fonctions qui s'ouvrent par tresorerie_entrer() (une fonction oubliée ferait rougir ce test).
  select array_agg(distinct p.proname) into v_noms from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' and p.prosrc ilike '%tresorerie_entrer()%' and p.proname <> 'tresorerie_decouper_interne';
  perform pg_temp.egal((select count(*)::int from unnest(v_noms) n where not exists (select 1 from unnest(pg_temp.appels()) a where a like '%public.' || n || '(%')), 0,
    'T-PR2.8 : toutes les fonctions de l''écran sont essayées par la voie routine');
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T-PR2.8 : hors d''une fonction du pont, la règle restrictive est fermée à la routine (pas de drapeau)');
  -- Lecture et écriture directes : refusées ou vides.
  for v_f in select nom from (select unnest(array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique',
                                                    'tresorerie_reglages', 'tresorerie_v_echeances', 'tresorerie_v_prevision', 'tresorerie_v_semaines', 'tresorerie_v_dates_lues']) as nom) x loop
    execute format('select count(*) from public.%I', v_f.nom) into v_sql;
    perform pg_temp.egal(v_sql, '0', 'T-PR2.8 : la routine ne lit rien en direct : ' || v_f.nom);
  end loop;
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')', null);
  update public.tresorerie_lignes set urgent = true;
  get diagnostics v_n = row_count;
  perform pg_temp.egal(v_n, 0::bigint, 'T-PR2.8 : une écriture directe sur les lignes ne touche aucune ligne (ou est refusée)');
  perform pg_temp.doit_echouer('update public.factures_identite set test = true', null);
  perform pg_temp.doit_echouer('insert into public.factures_scans (source_nom, source_ref) values (''depot'', ''x'')', null);
  -- Même avec la marque de l'écran posée à la main : la règle restrictive reste fermée.
  perform set_config('app.tresorerie_porte', '1', true);
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')', null);
  perform set_config('app.tresorerie_porte', '', true);
  -- Le drapeau du pont posé À LA MAIN, sans l'identité de la routine : toujours fermé.
  perform set_config('app.tresorerie_pont', '1', true);
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T-PR2.8 : (contrôle de l''essai) voie routine + drapeau : la fonction d''accès s''ouvre, mais seulement aux lignes d''Achats (règles par table, test C1 plus bas)');
  perform set_config('app.tresorerie_pont', '', true);
end $$;
-- (2) Les fonctions du pont par une autre voie ou une autre personne : acces_refuse.
do $$
declare v_voie text; v_sql text;
begin
  foreach v_voie in array array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt', 'n8n', 'robot:courrier', 'robot:lecture', ''] loop
    perform pg_temp.devant('espace-a', 'alice@exemple.test', v_voie);
    foreach v_sql in array pg_temp.appels_pont() loop
      perform pg_temp.doit_echouer(v_sql, 'acces_refuse');
    end loop;
    perform set_config('app.tresorerie_pont', '1', true);   -- le drapeau posé à la main ne change rien
    perform pg_temp.egal(public.tresorerie_acces_ouvert(), (v_voie = 'ecran'), 'T-PR2.8 : voie « ' || v_voie || ' » + drapeau du pont posé à la main : ' || case when v_voie = 'ecran' then 'alice est listée, elle a l''accès de l''écran' else 'fermé' end);
    perform set_config('app.tresorerie_pont', '', true);
  end loop;
  -- La voie routine avec une autre personne que robot:routine.
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'robot:routine');
  foreach v_sql in array pg_temp.appels_pont() loop
    perform pg_temp.doit_echouer(v_sql, 'acces_refuse');
  end loop;
  perform pg_temp.devant('espace-a', 'robot:routine', 'robot:routine');
  perform set_config('app.tresorerie_pont', '1', true);
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T-PR2.8 : routine + drapeau : ouvert');
  perform set_config('app.tresorerie_pont', '', true);
  -- Sans espace posé : refusé.
  perform pg_temp.devant(null, 'robot:routine', 'robot:routine');
  foreach v_sql in array pg_temp.appels_pont() loop
    perform pg_temp.doit_echouer(v_sql, 'acces_refuse');
  end loop;
end $$;
-- (3) Les ordres sans effet : retirer une ligne saisie à la main, ou une ligne d'Achats dont la facture est valable ; dater une ligne qui a déjà sa date ; remettre une ligne visible.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_s uuid; v_main uuid; v_valable uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'f1'));
begin
  v_s := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  v_main := pg_temp.id_de(public.tresorerie_ajouter_ligne(v_s, 'F-M', null, 100, false, public.tresorerie_aujourdhui() + 5));
  insert into t83 values ('ligne_main', v_main), ('ligne_valable', v_valable);
end $$;
select pg_temp.routine('espace-a');
do $$
declare v_main uuid := (select id from t83 where cle = 'ligne_main'); v_valable uuid := (select id from t83 where cle = 'ligne_valable'); v_av integer; v_ap integer;
begin
  v_av := (select count(*)::int from public.tresorerie_pont_a_retirer(null, null, 500));
  perform pg_temp.egal((public.tresorerie_pont_retirer(v_main) ->> 'fait')::boolean, false, 'T-PR2.8 : retirer une ligne saisie à la main : rien');
  perform pg_temp.egal((public.tresorerie_pont_retirer(v_valable) ->> 'fait')::boolean, false, 'T-PR2.8 : retirer une ligne dont la facture est valable : rien');
  perform pg_temp.egal((public.tresorerie_pont_remettre(v_valable) ->> 'fait')::boolean, false, 'T-PR2.8 : remettre une ligne visible : rien');
  perform pg_temp.egal((public.tresorerie_pont_dater(v_main) ->> 'fait')::boolean, false, 'T-PR2.8 : dater une ligne saisie : rien');
  perform pg_temp.egal((public.tresorerie_pont_dater(v_valable) ->> 'fait')::boolean, false, 'T-PR2.8 : dater une ligne qui a déjà sa date : rien');
  perform pg_temp.egal((public.tresorerie_pont_retirer(gen_random_uuid()) ->> 'fait')::boolean, false, 'T-PR2.8 : retirer une ligne inconnue : rien, sans erreur');
  perform pg_temp.egal((public.tresorerie_pont_ajouter(gen_random_uuid()) ->> 'fait')::boolean, false, 'T-PR2.8 : ajouter une facture inconnue : rien, sans erreur');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.ligne_id in (select id from t83 where cle in ('ligne_main', 'ligne_valable')) and h.qui = 'robot:routine' and h.action <> 'creer_ligne'), 0, 'T-PR2.8 : les ordres sans effet n''écrivent aucun historique');
end $$;
reset role;
-- (4) Les robots n'ont toujours aucun droit sur le module (le test 82 le prouve pour les six tables et les trois vues ; ici les ajouts de 083), même après un rejeu de 007.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_role text; v_nom text; v_f record;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    foreach v_nom in array array['tresorerie_reglages', 'tresorerie_v_dates_lues'] loop
      perform pg_temp.egal(left(pg_temp.essai_robot(v_role, format('select count(*) from public.%I', v_nom)), 12), 'erreur:42501', 'T-PR2.8 : ' || v_role || ' ne lit pas ' || v_nom);
    end loop;
    for v_f in select p.oid::regprocedure::text as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
      perform pg_temp.egal(has_function_privilege(v_role, v_f.sig, 'execute'), false, 'T-PR2.8 : ' || v_role || ' n''exécute pas ' || v_f.sig);
    end loop;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                         where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' and a.grantee = 0), 0, 'T-PR2.8 : public n''exécute aucune fonction du module');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' and p.prosecdef), 0, 'T-PR2.8 : aucune fonction du module n''est security definer');
end $$;
begin;
\ir ../migrations/007_droits_et_registre.sql
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_role text; v_nom text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    foreach v_nom in array array['tresorerie_reglages', 'tresorerie_v_dates_lues', 'tresorerie_lignes', 'tresorerie_historique'] loop
      perform pg_temp.egal(pg_temp.essai_robot(v_role, format('select count(*) from public.%I', v_nom)), 'lignes:0', 'T-PR2.8 : après un rejeu de 007, ' || v_role || ' lit 0 ligne de ' || v_nom);
    end loop;
    perform pg_temp.egal(left(pg_temp.essai_robot(v_role, 'insert into public.tresorerie_reglages (depart_le) values (current_date)'), 7), 'erreur:', 'T-PR2.8 : ' || v_role || ' n''écrit pas le jour J');
  end loop;
end $$;
rollback;

-- ------------------------------------------------------------------ T-PR2.9 : deux espaces : la routine de l'un ne voit ni ne crée rien dans l'autre
select pg_temp.devant('espace-b', 'alice@exemple.test');
set role porte;
do $$ begin perform public.tresorerie_regler_depart(public.tresorerie_aujourdhui()); end $$;
select pg_temp.routine('espace-a');
do $$
declare v_b uuid := (select id from t83 where cle = 'b1');
begin
  perform pg_temp.egal((public.tresorerie_pont_ajouter(v_b) ->> 'fait')::boolean, false, 'T-PR2.9 : la routine de l''espace a n''ajoute pas la facture de l''espace b');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_ajouter(null, null, 500) x where x.cible_id = v_b), 0, 'T-PR2.9 : elle ne la voit pas dans sa liste');
  perform pg_temp.egal((public.tresorerie_pont_depart()), public.tresorerie_aujourdhui(), 'T-PR2.9 : elle lit SON jour J (pas celui de b)');
end $$;
select pg_temp.routine('espace-b');
do $$
declare v_n jsonb;
begin
  perform pg_temp.egal(public.tresorerie_pont_depart(), public.tresorerie_aujourdhui(), 'T-PR2.9 : la routine de b lit le jour J de b');
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'ajouter')::int, 1, 'T-PR2.9 : la routine de b ajoute SA facture seulement');
  perform pg_temp.egal((public.tresorerie_pont_ajouter((select id from t83 where cle = 'f1')) ->> 'fait')::boolean, false, 'T-PR2.9 : et pas celle de l''espace a');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'b1')), 0, 'T-PR2.9 : la ligne de b est invisible depuis a');
end $$;
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes), 1, 'T-PR2.9 : b a sa seule ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'f1')), 0, 'T-PR2.9 : et aucune ligne de a');
end $$;
reset role;
-- Un espace sans liste ni jour J (espace c) : la routine n'y fait rien.
select pg_temp.devant('espace-c', 'robot:routine', 'robot:routine');
set role porte;
do $$
begin
  perform pg_temp.egal(public.tresorerie_pont_depart(), null::date, 'T-PR2.9 : un espace sans jour J : rien à faire');
  perform pg_temp.egal(pg_temp.passe(), jsonb_build_object('ajouter', 0, 'retirer', 0, 'remettre', 0, 'dater', 0, 'refus', 0), 'T-PR2.9 : et la passe ne fait rien');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR2.10 : le contrôle de nuit : jeu sain, jeu faussé, rien n'est écrit, lecture seule
select pg_temp.entrer('espace-a', 'bob@exemple.test');
do $$
begin
  insert into t83 values ('faux_a', pg_temp.facture('Fournisseur A', 'FA-20', 100, 'facture', null)), ('faux_c', pg_temp.facture('Fournisseur A', 'FA-21', 100, 'facture', null));
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); end $$;
reset role;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.refuser((select id from t83 where cle = 'faux_c'));
do $$ begin insert into t83 values ('faux_a2', pg_temp.facture('Fournisseur A', 'FA-22', 100, 'facture', null)); end $$;
set role porte;
select pg_temp.routine('espace-a');
create temp table t83_avant (lignes bigint, histo bigint);
grant select, insert on t83_avant to public;
select pg_temp.devant('espace-a', 'alice@exemple.test');
insert into t83_avant select (select count(*) from public.tresorerie_lignes), (select count(*) from public.tresorerie_historique);
select pg_temp.routine('espace-a');
do $$
declare v jsonb; v_lignes bigint; v_histo bigint;
begin
  v := public.tresorerie_pont_controle();
  perform pg_temp.egal((v ->> 'jour_j')::boolean, true, 'T-PR2.10 : le jour J est réglé');
  perform pg_temp.egal((v ->> 'a')::int, 1, 'T-PR2.10 : jeu faussé : une facture éligible sans ligne (a)');
  perform pg_temp.egal((v ->> 'c')::int, 1, 'T-PR2.10 : jeu faussé : une ligne visible de facture refusée (c)');
  perform pg_temp.egal((v ->> 'd')::int, 0, 'T-PR2.10 : (d) à zéro ici');
  perform pg_temp.egal((v ->> 'g')::int, 0, 'T-PR2.10 : (g) à zéro ici');
  perform pg_temp.egal(v ->> 'depart_le', to_char(public.tresorerie_aujourdhui(), 'YYYY-MM-DD'), 'T-PR2.10 : le contrôle rend le jour J');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes), (select lignes from t83_avant), 'T-PR2.10 : le contrôle n''a écrit aucune ligne');
  perform pg_temp.egal((select count(*) from public.tresorerie_historique), (select histo from t83_avant), 'T-PR2.10 : ni aucun historique');
end $$;
-- Joué en LECTURE SEULE (comme le serveur) : set_config permis, lecture sous la règle restrictive, aucune écriture possible.
reset role;
begin read only;
set local role porte;
select pg_temp.routine('espace-a');
do $$
declare v jsonb;
begin
  v := public.tresorerie_pont_controle();
  perform pg_temp.egal((v ->> 'a')::int, 1, 'T-PR2.10 : le contrôle marche en lecture seule (set_config et lecture sous la règle restrictive)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_ajouter(null, null, 5)), 1, 'T-PR2.10 : les listes aussi');
  begin
    perform public.tresorerie_pont_ajouter((select cible_id from public.tresorerie_pont_a_ajouter(null, null, 5) limit 1));
    raise exception 'T-PR2.10 : une écriture a été permise en lecture seule';
  exception when read_only_sql_transaction then null;
  end;
end $$;
rollback;
-- Jeu sain : après la passe, tout est à zéro.
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v jsonb;
begin
  perform pg_temp.passe();
  v := public.tresorerie_pont_controle();
  perform pg_temp.egal((v ->> 'a')::int + (v ->> 'c')::int + (v ->> 'd')::int + (v ->> 'g')::int, 0, 'T-PR2.10 : jeu sain : (a), (c), (d), (g) à zéro après la passe');
end $$;
reset role;

-- ------------------------------------------------------------------ Relecture de la PR 2 : C1 (la routine n'est pas un passe-partout), C2, C3 (« Défaire »), M4 (ligne engagée)
select pg_temp.entrer('espace-a', 'bob@exemple.test');
do $$
begin
  insert into t83 values ('c2', pg_temp.facture('Fournisseur A', 'FA-30', 100, 'facture', null)), ('m4', pg_temp.facture('Fournisseur A', 'FA-31', 100, 'facture', null));
end $$;
set role porte;
select pg_temp.routine('espace-a');
do $$ begin perform pg_temp.passe(); end $$;
-- C1 : APRÈS tresorerie_entrer_pont (drapeaux posés), la routine ne lit ni les soldes, ni les sociétés, ni les dépenses qui reviennent, ni une ligne qui n'est pas d'Achats ; elle n'écrit rien de plus.
do $$
begin
  perform public.tresorerie_entrer_pont();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_soldes), 0, 'C1 : après entrer_pont, la routine ne lit aucun solde');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'C1 : ni aucune société');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'C1 : ni aucune dépense qui revient (aucune n''existe ici ; depuis 084 la routine les lit pour les faire avancer : voir 84_tresorerie_societes.sql)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where origine <> 'achats'), 0, 'C1 : ni aucune ligne saisie à la main');
  perform pg_temp.egal((select count(*)::int > 0 from public.tresorerie_lignes where origine = 'achats'), true, 'C1 : elle voit les lignes d''Achats (c''est son travail)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.ligne_id is null), 0, 'C1 : et pas l''historique des sociétés ni des soldes');
  perform pg_temp.doit_echouer('insert into public.tresorerie_soldes (montant, date_solde, saisi_le) values (1, current_date, now())', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Société Z'', ''client'')', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_reglages (depart_le) values (current_date)', null);
  perform pg_temp.doit_echouer('update public.tresorerie_reglages set depart_le = current_date', null);
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set urgent = true where origine = ''achats''', 'pont_borne');
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set montant_ttc = 1 where origine = ''achats''', 'pont_borne');
  perform pg_temp.doit_echouer('update public.tresorerie_lignes set pont_fige = true where origine = ''achats''', 'pont_borne');
  perform pg_temp.doit_echouer('update public.tresorerie_echeances set montant = 5', 'pont_borne');
  perform pg_temp.doit_echouer('update public.tresorerie_echeances set regle_le = current_date', 'pont_borne');
  perform pg_temp.doit_echouer('insert into public.tresorerie_lignes (facture_id, origine, montant_ttc) values (gen_random_uuid(), ''achats'', 100)', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_lignes (origine) values (''saisie'')', null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_historique (action, qui, quand) values (''regler'', ''robot:routine'', now())', null);
  perform public.tresorerie_sortir();
end $$;
-- M4 : une ligne dont l'échéance est déjà RÉGLÉE n'est pas retirée par la routine, même si la facture est refusée ; le contrôle la compte à part (e), pas en (c).
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_e uuid := (select e.id from public.tresorerie_echeances e join public.tresorerie_lignes l on l.id = e.ligne_id where l.facture_id = (select id from t83 where cle = 'm4') and e.remplacee_le is null);
begin
  perform public.tresorerie_regler(v_e);
end $$;
reset role;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
select pg_temp.refuser((select id from t83 where cle = 'c2'));
select pg_temp.refuser((select id from t83 where cle = 'm4'));
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v_n jsonb; v jsonb;
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_retirer(null, null, 500)), 1, 'M4 : seule la ligne non réglée est dans la liste à retirer');
  v_n := pg_temp.passe();
  perform pg_temp.egal((v_n ->> 'retirer')::int, 1, 'M4 : la routine retire la ligne de c2 mais pas celle de m4 (échéance réglée)');
  perform pg_temp.egal((public.tresorerie_pont_retirer((select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'm4'))) ->> 'fait')::boolean, false, 'M4 : retirer directement la ligne réglée : rien');
  v := public.tresorerie_pont_controle();
  perform pg_temp.egal((v ->> 'e')::int, 1, 'M4 : le contrôle la compte à part (e)');
  perform pg_temp.egal((v ->> 'c')::int, 0, 'M4 : et pas en (c)');
end $$;
-- C2 et C3 : une personne adopte le retrait de la routine, puis « Défaire » : la ligne reste RETIRÉE, l'état d'avant est rendu, l'historique dit la vérité.
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'c2')); v_h uuid; v_a jsonb;
begin
  perform public.tresorerie_retirer_ligne(v_l, 'Doublon confirmé');
  perform pg_temp.egal((select l.archive_le is not null and l.pont_fige and not l.retrait_auto from public.tresorerie_lignes l where l.id = v_l), true, 'C2 : alice a adopté le retrait (retirée, figée, non automatique)');
  v_h := (select h.id from public.tresorerie_historique h where h.ligne_id = v_l and h.action = 'retirer' order by h.ordre desc limit 1);
  perform public.tresorerie_defaire(v_h);
  perform pg_temp.egal((select l.archive_le is not null from public.tresorerie_lignes l where l.id = v_l), true, 'C2 : « Défaire » ne rend PAS visible une facture refusée : la ligne reste retirée');
  perform pg_temp.egal((select l.retrait_auto and not l.pont_fige from public.tresorerie_lignes l where l.id = v_l), true, 'C2 : retrait automatique et non figé, comme avant l''adoption');
  perform pg_temp.egal((select l.commentaire_retrait from public.tresorerie_lignes l where l.id = v_l), 'facture refusée ou d''essai dans les Achats', 'C2 : la raison de la routine est rendue');
  select h.apres into v_a from public.tresorerie_historique h where h.ligne_id = v_l and h.action = 'defaire' order by h.ordre desc limit 1;
  perform pg_temp.egal(v_a, jsonb_build_object('archive', true, 'commentaire_retrait', 'facture refusée ou d''essai dans les Achats', 'retrait_auto', true, 'pont_fige', false), 'C3 : l''« après » de « Défaire » est l''état relu de la ligne');
end $$;
-- C3 : une ligne VISIBLE retirée par une personne puis défaite : l'« après » dit visible et figée.
do $$
declare v_l uuid := (select id from public.tresorerie_lignes where facture_id = (select id from t83 where cle = 'm4')); v_a jsonb;
begin
  perform public.tresorerie_retirer_ligne(v_l, 'Refusée mais déjà réglée');
  perform public.tresorerie_defaire((select h.id from public.tresorerie_historique h where h.ligne_id = v_l and h.action = 'retirer' order by h.ordre desc limit 1));
  select h.apres into v_a from public.tresorerie_historique h where h.ligne_id = v_l and h.action = 'defaire' order by h.ordre desc limit 1;
  perform pg_temp.egal(v_a ->> 'archive', 'false', 'C3 : ligne visible après « Défaire » : l''« après » dit non retirée');
  perform pg_temp.egal(v_a ->> 'pont_fige', 'true', 'C3 : et figée (une personne a agi)');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR2.11 (base) : listes d'actions, colonnes, vues
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_constraint k where k.conrelid = 'public.tresorerie_historique'::regclass and k.conname = 'tresorerie_historique_action_liste' and k.convalidated), 1, 'T-PR2.12 : la liste des actions de l''historique est validée');
  perform pg_temp.egal((select string_agg(a, ',' order by a) from unnest(array['regler_depart', 'retrait_auto', 'remise_auto', 'date_lue']) a
                         where pg_get_constraintdef((select k.oid from pg_constraint k where k.conrelid = 'public.tresorerie_historique'::regclass and k.conname = 'tresorerie_historique_action_liste')) like '%''' || a || '''%'),
                       'date_lue,regler_depart,remise_auto,retrait_auto', 'T-PR2.12 : les quatre actions du pont sont dans la liste');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname = 'tresorerie_v_dates_lues' and 'security_invoker=true' = any (c.reloptions)), 1, 'M7 : la vue des dates lues est en security_invoker');
  perform pg_temp.egal((select count(*)::int from pg_attribute a where a.attrelid = 'public.tresorerie_lignes'::regclass and a.attname in ('retrait_auto', 'pont_fige') and a.attnotnull), 2, 'T-PR2.6 : les deux colonnes du pont existent');
  perform pg_temp.egal(public.est_par_ou_valide('robot:routine'), true, 'T-PR2.8 : robot:routine est un « par où » valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:routine#1'), false, 'T-PR2.8 : sans détail');
  perform pg_temp.egal('robot:routine' = any (public.acteurs_sans_personne()), true, 'T-PR2.8 : robot:routine est un acteur sans personne');
  perform pg_temp.egal(public.est_personne_valide('robot:routine'), false, 'T-PR2.8 : la routine n''est jamais une personne');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' and p.prosecdef), 0, 'T-PR2.8 : aucune fonction security definer');
end $$;

-- ------------------------------------------------------------------ T-PR2.13 : 083 se rejoue sans erreur et le retour arrière « referme la routine, garde le reste »
create temp table t83_empreinte as
  select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as nb_fonctions,
         (select string_agg(p.oid::regprocedure::text || ':' || coalesce(p.proacl::text, ''), E'\n' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as droits,
         (select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as corps;
grant select on t83_empreinte to public;
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
do $$
declare declare_espace_avant text;
begin
  perform pg_temp.egal((select nb_fonctions from t83_empreinte), (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T-PR2.13 : rejouée deux fois, mêmes fonctions');
  perform pg_temp.egal((select corps from t83_empreinte), (select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T-PR2.13 : rejouée deux fois, mêmes corps de fonctions');
  perform pg_temp.egal((select droits from t83_empreinte), (select string_agg(p.oid::regprocedure::text || ':' || coalesce(p.proacl::text, ''), E'\n' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T-PR2.13 : rejouée deux fois, mêmes droits');
  declare_espace_avant := current_setting('app.espace_id', true);
  perform set_config('app.espace_id', public.espace_modele(), false);
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'tresorerie_reglages' and espace_id = public.espace_modele()), 1, 'T-PR2.13 : une seule ligne de registre');
  perform set_config('app.espace_id', coalesce(declare_espace_avant, ''), false);
end $$;
-- Le retour arrière.
select pg_temp.devant('espace-a', 'alice@exemple.test');
set role porte;
create temp table t83_gardees (lignes bigint, histo bigint, achats bigint, reglages bigint);
grant select, insert on t83_gardees to public;
insert into t83_gardees select (select count(*) from public.tresorerie_lignes), (select count(*) from public.tresorerie_historique),
  (select count(*) from public.tresorerie_lignes where origine = 'achats'), (select count(*) from public.tresorerie_reglages);
reset role;
\ir ../scripts/083-revenir.sql
set role porte;
select pg_temp.routine('espace-a');
do $$
declare v_sql text;
begin
  foreach v_sql in array pg_temp.appels_pont() loop
    begin
      execute v_sql;
      raise exception 'T-PR2.13 : après le retour arrière, la routine a pu appeler : %', v_sql;
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T-PR2.13 : après le retour arrière, la règle restrictive est fermée à la routine');
  perform set_config('app.tresorerie_pont', '1', true);
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), false, 'T-PR2.13 : même avec le drapeau posé à la main');
  perform set_config('app.tresorerie_pont', '', true);
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_l uuid;
begin
  perform pg_temp.egal(public.tresorerie_acces_ouvert(), true, 'T-PR2.13 : l''écran marche comme avant le retour arrière');
  v_l := pg_temp.id_de(public.tresorerie_ajouter_ligne((select id from public.tresorerie_societes limit 1), 'F-R', null, 100, false, public.tresorerie_aujourdhui() + 5));
  perform public.tresorerie_marquer_urgent(v_l, true);
  perform pg_temp.egal((select count(*) from public.tresorerie_lignes where origine = 'achats'), (select achats from t83_gardees), 'T-PR2.13 : le retour arrière garde toutes les lignes d''Achats');
  perform pg_temp.egal((select count(*) from public.tresorerie_reglages), (select reglages from t83_gardees), 'T-PR2.13 : et le jour J');
  perform pg_temp.egal((select count(*) from public.tresorerie_historique), (select histo from t83_gardees) + 2, 'T-PR2.13 : et l''historique (plus nos deux gestes)');
  perform pg_temp.egal(public.est_par_ou_valide('robot:routine'), true, 'T-PR2.13 : et la voie robot:routine dans les listes');
end $$;
reset role;
-- Le rejeu de 083 rouvre la routine.
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
select pg_temp.routine('espace-a');
set role porte;
do $$ begin perform pg_temp.egal((public.tresorerie_pont_controle() ->> 'jour_j')::boolean, true, 'T-PR2.13 : rejouée après le retour arrière, la routine marche de nouveau'); end $$;
reset role;
