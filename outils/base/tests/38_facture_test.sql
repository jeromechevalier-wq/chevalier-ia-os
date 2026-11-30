-- 38 : la facture d'achat de TEST (migration 036, A64 du 30/11/2026). Données INVENTÉES (espaces espace-a / espace-b, e-mails @exemple.test, SIREN de test).
-- A64-2 : une facture d'un fournisseur coché est de test sans rien marquer (par l'agence, par fournisseur_id, par le SIREN seul) ; décocher la rend réelle.
-- A64-4 : démarquer la facture d'un fournisseur de test : refus test_par_fournisseur.
-- A64-8 : une facture de test acceptée à 100 € HT ne change aucun chiffre (8 vues) ; démarquée, les 100 € reviennent ; un chantier qui n'a QUE cette facture
--         reste dans v_budget_chantiers à 0 € ; même preuve pour une facture d'un fournisseur coché, sans rien marquer.
-- A64-9 : écriture directe de la colonne refusée (porte, robot_reflets, propriétaire) ; « qui » et « par où » au journal ; déjà posé = rien d'écrit ;
--         robot_reflets et indicateurs ne lancent pas la fonction ; cloisonnement A/B ; 036 rejouée ne change rien.
-- Une seule connexion : lock_timeout et statement_timeout posés quand même (leçon du 30/11/2026).
set lock_timeout = '20s';
set statement_timeout = '60s';
\ir aides.inc

-- Les chiffres de 8 vues, en une empreinte par vue (lue sous le rôle de l'appelant : la sécurité par espace s'applique).
create or replace function pg_temp.chiffres() returns text language plpgsql as $$
declare v text; r text := ''; n text;
begin
  foreach n in array array['v_td_factures', 'v_td_chantiers', 'v_td_prix_lignes', 'v_prix_articles', 'v_budget_chantiers', 'v_factures_par_mois',
                           'v_depense_article_chantier', 'v_delai_validation'] loop
    execute format('select md5(coalesce(string_agg(to_jsonb(x)::text, ''|'' order by to_jsonb(x)::text), '''')) from public.%I x', n) into v;
    r := r || n || '=' || v || ' ';
  end loop;
  return r;
end $$;
grant execute on function pg_temp.chiffres() to public;

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300038');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300039');
create temp table f38 (nom text primary key, id uuid);
create temp table cliches (nom text primary key, valeur text);
grant select, insert, update on ids_a, ids_b, f38, cliches to public;

-- ------------------------------------------------------------------ La colonne naît fausse ; la vue est vide
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  insert into cliches values ('siren-a', (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)));
  perform pg_temp.egal((select count(*)::int from public.factures_identite where test), 0, 'A64-9 : la colonne naît fausse (aucune ligne réécrite)');
  perform pg_temp.egal((select count(*)::int from public.v_factures_test), 0, 'A64-2 : aucune facture de test au départ');
end $$;

-- ------------------------------------------------------------------ A64-9 : marquer, démarquer, déjà posé, journal (qui, par où, avant / après)
do $$
declare v_f uuid := (select facture_id from ids_a); v_n int; j record;
begin
  v_n := (select count(*)::int from public.journal_modifications where table_nom = 'factures' and enregistrement_id = v_f and action = 'modification');
  perform public.marquer_test_facture(v_f, true, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select marquee::text || '|' || par_fournisseur::text from public.v_factures_test where facture_id = v_f), 'true|false', 'A64-9 : facture acceptée marquée');
  select qui, avant, apres, par_ou into j from public.journal_modifications
   where table_nom = 'factures' and enregistrement_id = v_f and action = 'modification' order by id desc limit 1;
  perform pg_temp.egal(j.qui, 'bob-marqa@exemple.test', 'A64-9 : qui au journal');
  perform pg_temp.egal(j.par_ou, 'ecran', 'A64-9 : par où au journal');
  perform pg_temp.egal(j.avant::text || '|' || j.apres::text, '{"test": false}|{"test": true}', 'A64-9 : avant / après');
  -- Déjà posé : rien d'écrit, aucune ligne de journal.
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.marquer_test_facture(v_f, true, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A64-9 : déjà posé = rien d''écrit');
  -- Démarquer (voie de l'assistant : le « par où » suit).
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform public.marquer_test_facture(v_f, false, 'bob-marqa@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*)::int from public.v_factures_test where facture_id = v_f), 0, 'A64-9 : démarquée');
  select qui, avant, apres, par_ou into j from public.journal_modifications
   where table_nom = 'factures' and enregistrement_id = v_f and action = 'modification' order by id desc limit 1;
  perform pg_temp.egal(j.avant::text || '|' || j.apres::text || '|' || j.par_ou, '{"test": true}|{"test": false}|assistant:claude', 'A64-9 : démarquer au journal');
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.marquer_test_facture(v_f, false, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A64-9 : déjà réelle = rien d''écrit');
end $$;

-- ------------------------------------------------------------------ A64-9 : refus
do $$
declare v_f uuid := (select facture_id from ids_a); v_n int := (select count(*)::int from public.journal_modifications);
begin
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, %L)', v_f, ''), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, null)', v_f), 'qui_obligatoire');
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, null, %L)', v_f, 'bob-marqa@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, %L)', gen_random_uuid(), 'bob-marqa@exemple.test'), 'facture_introuvable');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A64-9 : rien d''écrit après les refus');
end $$;

-- ------------------------------------------------------------------ A64-9 : tous les statuts (à valider, acceptée, refusée, archivée)
do $$
declare v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)); v_av uuid;
  v_acc uuid := (select facture_id from ids_a); v_ref uuid := (select facture_refusee_id from ids_a);
begin
  perform pg_temp.robot(null);
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'AV-1', 100, 20, 120, jsonb_build_object('numero', 'AV-1', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_av;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  insert into f38 values ('AV-1', v_av);
  perform public.marquer_test_facture(v_av, true, 'bob-marqa@exemple.test');
  perform public.marquer_test_facture(v_ref, true, 'bob-marqa@exemple.test');
  perform public.archiver_facture(v_acc, 'bob-marqa@exemple.test');
  perform public.marquer_test_facture(v_acc, true, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select string_agg(f.statut::text || ':' || (f.archivee_le is not null)::text, ',' order by f.statut::text)
                          from public.factures f join public.v_factures_test t on t.facture_id = f.id),
                       'a_valider:false,acceptee:true,refusee:false', 'A64-9 : à valider, refusée, acceptée archivée : marquées');
  perform public.marquer_test_facture(v_av, false, 'bob-marqa@exemple.test');
  perform public.marquer_test_facture(v_ref, false, 'bob-marqa@exemple.test');
  perform public.marquer_test_facture(v_acc, false, 'bob-marqa@exemple.test');
  perform public.desarchiver_facture(v_acc, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_factures_test), 0, 'A64-9 : toutes démarquées');
end $$;

-- ------------------------------------------------------------------ A64-9 : écriture directe refusée (porte, robot_reflets, propriétaire)
do $$
declare v_f uuid := (select facture_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('update public.factures_identite set test = true where id = %L', v_f), 'test_reserve');
  perform pg_temp.doit_echouer(format('insert into public.factures_identite (fournisseur_siren, numero_normalise, test) values (%L, %L, true)', '730003800', 'DIRECT-1'), null);
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('update public.factures_identite set test = true where id = %L', v_f), null);
  perform pg_temp.doit_echouer(format('insert into public.factures_identite (fournisseur_siren, numero_normalise, test) values (%L, %L, true)', '730003800', 'DIRECT-2'), null);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform pg_temp.egal((select test from public.factures_identite where id = v_f), false, 'A64-9 : écriture directe refusée (porte, n8n)');
end $$;
reset role;
do $$ begin
  -- Même le propriétaire de la base, hors de la fonction : refusé par le verrou (update ET insert à vrai).
  perform pg_temp.doit_echouer(format('update public.factures_identite set test = true where id = %L', (select facture_id from ids_a)), 'test_reserve');
  perform pg_temp.doit_echouer(format('insert into public.factures_identite (espace_id, fournisseur_siren, numero_normalise, test) values (%L, %L, %L, true)',
                                      'espace-a', '730003800', 'DIRECT-3'), 'test_reserve');
end $$;
set role porte;

-- ------------------------------------------------------------------ A64-9 : droits (porte seulement)
reset role;
do $$
declare f text := 'public.marquer_test_facture(uuid, boolean, text, uuid)';
begin
  if not has_function_privilege('porte', f, 'EXECUTE') then raise exception 'A64-9 : % refusée à porte', f; end if;
  if has_function_privilege('robot_reflets', f, 'EXECUTE') or has_function_privilege('indicateurs', f, 'EXECUTE') or has_function_privilege('public', f, 'EXECUTE') then
    raise exception 'A64-9 : % ouverte à robot_reflets, indicateurs ou public', f;
  end if;
  foreach f in array array['porte', 'robot_reflets', 'indicateurs'] loop
    if not has_table_privilege(f, 'public.v_factures_test', 'SELECT') then raise exception 'A64-9 : v_factures_test illisible pour %', f; end if;
  end loop;
  perform pg_temp.egal((select modifiable || ':' || coalesce(phrase_cadenas, '') from public.mode_emploi_champs where objet = 'factures_identite' and champ = 'test' and archive_le is null),
                       'non:Se change par le menu de la facture : Marquer comme test.', 'A64-9 : mode d''emploi');
  perform pg_temp.egal((select attnotnull and pg_get_expr(d.adbin, d.adrelid) = 'false' from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                         where a.attrelid = 'public.factures_identite'::regclass and a.attname = 'test'), true, 'A64-9 : non nulle, faux par défaut');
end $$;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, %L)', (select facture_id from ids_a), 'n8n'), 'MESSAGE:permission denied');
end $$;
reset role;
set role indicateurs;
do $$ begin
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, %L)', (select facture_id from ids_a), 'x@exemple.test'), 'MESSAGE:permission denied');
end $$;
reset role;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- ------------------------------------------------------------------ A64-2 / A64-4 : par le fournisseur (agence, fournisseur_id, SIREN seul)
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_acc uuid := (select facture_id from ids_a); v_ref uuid := (select facture_refusee_id from ids_a);
  v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)); v_id uuid; v_n int;
begin
  -- Une facture à valider sans SIREN lu : son fournisseur ne sera connu que par fournisseur_id (posé plus bas par le propriétaire).
  perform pg_temp.robot(null);
  insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'FID-1', 100, 20, 120, jsonb_build_object('numero', 'FID-1'))
  returning id into v_id;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  insert into f38 values ('FID-1', v_id);
  -- Les trois chemins, vérifiés avant de cocher la case.
  perform pg_temp.egal((select (etablissement_id is not null)::text from public.factures_identite where id = v_acc), 'true', 'A64-2 : F-1 a une agence');
  perform pg_temp.egal((select (etablissement_id is null and fournisseur_id is null and fournisseur_siren = v_siren)::text from public.factures_identite where id = v_ref), 'true',
                       'A64-2 : F-2 n''a que le SIREN lu');
end $$;
reset role;
do $$ begin
  update public.factures_identite set fournisseur_id = (select fournisseur_id from ids_a), fournisseur_siren = null where id = (select id from f38 where nom = 'FID-1');
end $$;
set role porte;
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_acc uuid := (select facture_id from ids_a); v_ref uuid := (select facture_refusee_id from ids_a);
  v_fid uuid := (select id from f38 where nom = 'FID-1'); v_n int;
begin
  perform pg_temp.egal((select (etablissement_id is null and fournisseur_id = v_four and fournisseur_siren is null)::text from public.factures_identite where id = v_fid), 'true',
                       'A64-2 : FID-1 n''a que fournisseur_id');
  perform pg_temp.egal((select count(*)::int from public.v_factures_test), 0, 'A64-2 : rien de test avant de cocher');
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
  perform pg_temp.egal((select string_agg(t.facture_id::text || ':' || t.marquee::text || ':' || t.par_fournisseur::text, ',' order by t.facture_id)
                          from public.v_factures_test t where t.facture_id in (v_acc, v_ref, v_fid)),
                       (select string_agg(x::text || ':false:true', ',' order by x) from unnest(array[v_acc, v_ref, v_fid]) x),
                       'A64-2 : par l''agence (F-1), par le SIREN seul (F-2), par fournisseur_id (FID-1)');
  perform pg_temp.egal((select count(*) = count(distinct facture_id) from public.v_factures_test), true, 'A64-2 : une ligne par facture au plus');
  -- A64-4 : la base refuse de démarquer la facture d'un fournisseur de test, marquée ou non ; marquer reste permis.
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, false, %L)', v_acc, 'bob-marqa@exemple.test'), 'test_par_fournisseur');
  perform public.marquer_test_facture(v_acc, true, 'bob-marqa@exemple.test');
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, false, %L)', v_acc, 'bob-marqa@exemple.test'), 'test_par_fournisseur');
  perform pg_temp.egal((select marquee::text from public.v_factures_test where facture_id = v_acc), 'true', 'A64-4 : marquée et par le fournisseur');
  -- Décocher la case : les factures non marquées redeviennent réelles tout de suite ; la marquée reste, et se démarque.
  perform public.modifier_fournisseur(v_four, '{"essai": false}', 'jerome@exemple.test');
  perform pg_temp.egal((select string_agg(facture_id::text || ':' || marquee::text || ':' || par_fournisseur::text, ',') from public.v_factures_test),
                       v_acc::text || ':true:false', 'A64-2 : décocher la case rend réelles les factures non marquées');
  perform public.marquer_test_facture(v_acc, false, 'bob-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_factures_test), 0, 'A64-2 : plus rien de test');
end $$;

-- ------------------------------------------------------------------ Cloisonnement A / B
select pg_temp.entrer('espace-b', 'alice-marqb@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.marquer_test_facture(%L, true, %L)', (select facture_id from ids_a), 'alice-marqb@exemple.test'), 'facture_introuvable');
  perform public.marquer_test_facture((select facture_id from ids_b), true, 'alice-marqb@exemple.test');
end $$;
-- Dans B, un fournisseur avec le SIREN de A, coché : il ne touche pas les factures de A (même SIREN lu).
do $$
declare v_siren_a text := (select valeur from cliches where nom = 'siren-a'); v_four uuid;
begin
  select a.entreprise_id into v_four from public.creer_agence_et_fournisseur(v_siren_a || '00012', null, 'Homonyme B', 'Agence homonyme B', 'Ville B', 'alice-marqb@exemple.test') a;
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
end $$;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_factures_test), 0, 'A64-9 : rien de B ne se voit ni ne déteint sur A');
end $$;
reset role;
do $$ begin
  -- Même sans la sécurité par ligne (propriétaire) : la règle ne relie un SIREN qu'à un fournisseur du même espace.
  perform pg_temp.egal((select count(*)::int from public.v_factures_test t join public.factures_identite i on i.id = t.facture_id where i.espace_id = 'espace-a'), 0,
                       'A64-9 : le SIREN coché dans B ne rend pas test une facture de A');
end $$;
set role porte;

-- ------------------------------------------------------------------ A64-8 : une facture de test acceptée à 100 € HT ne change aucun chiffre
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$
declare v_ch uuid;
begin
  -- Un chantier qui n'aura QUE la facture de test.
  v_ch := public.creer_chantier('Chantier seul 38', null, 'Client 38', null, 500, 'en_cours', null, null, 'alice-marqa@exemple.test');
  insert into f38 values ('chantier-seul', v_ch);
  insert into cliches values ('avant', pg_temp.chiffres());
end $$;
do $$
declare v_siren text := (select siren from public.fournisseurs where id = (select fournisseur_id from ids_a)); v_id uuid;
begin
  perform pg_temp.robot(null);
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur MARQA', 'T-100', date '2026-11-03', 100, 20, 120, jsonb_build_object('numero', 'T-100', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_id;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  insert into f38 values ('T-100', v_id);
  perform public.marquer_test_facture(v_id, true, 'alice-marqa@exemple.test');
  perform pg_temp.robot(null);
  perform public.remplacer_lignes_facture(v_id, jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'REF-MARQA', 'designation', 'Ciment MARQA', 'quantite', 2, 'unite', 'sac',
                       'prix_unitaire_ht', 50, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  perform public.decider_facture(v_id, 'accepter', (select agence_id from ids_a), (select id from f38 where nom = 'chantier-seul'), null, null, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select statut::text from public.factures where id = v_id), 'acceptee', 'A64-8 : la facture de test est acceptée');
  perform pg_temp.egal(pg_temp.chiffres(), (select valeur from cliches where nom = 'avant'), 'A64-8 : la facture de test acceptée ne change aucun chiffre (8 vues)');
  perform pg_temp.egal((select engage_ht::text || '|' || en_attente_ht::text from public.v_budget_chantiers where chantier_id = (select id from f38 where nom = 'chantier-seul')),
                       '0|0', 'A64-8 : le chantier qui n''a que la facture de test reste, à 0 €');
  -- Démarquée : les 100 € reviennent.
  perform public.marquer_test_facture(v_id, false, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = (select id from f38 where nom = 'chantier-seul')), 100::numeric, 'A64-8 : démarquée, 100 € au budget');
  perform pg_temp.egal((select montant_ht from public.v_td_factures where facture_id = v_id), 100::numeric, 'A64-8 : démarquée, dans v_td_factures');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes where facture_id = v_id), 1, 'A64-8 : démarquée, dans v_td_prix_lignes');
  perform pg_temp.egal((select count(*)::int from public.v_prix_articles where facture_id = v_id), 1, 'A64-8 : démarquée, dans v_prix_articles');
  perform pg_temp.egal((select depense_ht from public.v_depense_article_chantier where chantier_id = (select id from f38 where nom = 'chantier-seul')), 100::numeric,
                       'A64-8 : démarquée, dans v_depense_article_chantier');
  perform pg_temp.egal((select count(*)::int from public.v_delai_validation where id = v_id), 1, 'A64-8 : démarquée, dans v_delai_validation');
  perform pg_temp.egal((select accepte_ht from public.v_td_chantiers where chantier_id = (select id from f38 where nom = 'chantier-seul')), 100::numeric,
                       'A64-8 : démarquée, dans v_td_chantiers');
  if pg_temp.chiffres() = (select valeur from cliches where nom = 'avant') then raise exception 'A64-8 : démarquée, les chiffres devraient changer'; end if;
  -- Marquée de nouveau : les chiffres d'avant reviennent.
  perform public.marquer_test_facture(v_id, true, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.chiffres(), (select valeur from cliches where nom = 'avant'), 'A64-8 : marquée de nouveau, chiffres d''avant');
end $$;

-- Même preuve par la case du fournisseur, sans rien marquer : un 2e fournisseur coché, sa facture acceptée à 100 € HT sur un 2e chantier seul.
do $$
declare v_ag uuid; v_four uuid; v_ch uuid; v_siren text := pg_temp.siren('7300040');
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(v_siren || '00012', null, 'Fournisseur coché', 'Agence cochée', 'Ville cochée', 'alice-marqa@exemple.test') a;
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
  v_ch := public.creer_chantier('Chantier coché 38', null, 'Client 38', null, 500, 'en_cours', null, null, 'alice-marqa@exemple.test');
  insert into f38 values ('agence-cochee', v_ag), ('fournisseur-coche', v_four), ('chantier-coche', v_ch);
  update cliches set valeur = pg_temp.chiffres() where nom = 'avant';
  perform pg_temp.robot(null);
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur coché', 'C-100', date '2026-11-04', 100, 20, 120, jsonb_build_object('numero', 'C-100', 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_ag;
  perform public.remplacer_lignes_facture(v_ag, jsonb_build_array(
    jsonb_build_object('reference_fournisseur', 'REF-COCHE', 'designation', 'Sable coché', 'quantite', 1, 'unite', 'sac',
                       'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  insert into f38 values ('C-100', v_ag);
  perform public.decider_facture(v_ag, 'accepter', (select id from f38 where nom = 'agence-cochee'), v_ch, null, null, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select marquee::text || '|' || par_fournisseur::text from public.v_factures_test where facture_id = v_ag), 'false|true', 'A64-8 : test par le fournisseur seulement');
  perform pg_temp.egal(pg_temp.chiffres(), (select valeur from cliches where nom = 'avant'), 'A64-8 : la facture du fournisseur coché ne change aucun chiffre (8 vues)');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = v_ch), 0::numeric, 'A64-8 : son chantier reste, à 0 €');
  -- Décocher la case : les 100 € reviennent tout de suite.
  perform public.modifier_fournisseur(v_four, '{"essai": false}', 'jerome@exemple.test');
  perform pg_temp.egal((select engage_ht from public.v_budget_chantiers where chantier_id = v_ch), 100::numeric, 'A64-8 : case décochée, 100 € au budget');
  perform pg_temp.egal((select montant_ht from public.v_td_factures where facture_id = v_ag), 100::numeric, 'A64-8 : case décochée, dans v_td_factures');
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_td_fournisseurs_fiches where fournisseur_id = v_four), 0, 'A64-8 : fournisseur de test hors des fiches du tableau de bord');
  perform pg_temp.egal((select count(*)::int from public.v_td_fournisseurs_agences where fournisseur_id = v_four), 0, 'A64-8 : fournisseur de test hors des agences du tableau de bord');
end $$;

-- v_td_ia_appels : est_test vrai pour une facture de test (le coût reste compté). L'appel est relié à la facture par son message (cle_fiche).
do $$
declare v_m text := (select email_message_id from public.factures where id = (select facture_id from ids_a));
begin
  perform pg_temp.robot(null);
  insert into public.couts_ia (workflow, etape, execution_id, declencheur, modele, cout_eur, taux_usd_eur, date_taux, cle_fiche)
  values ('lecture', 'extraction', 'ex-38', 'courriel', 'modele-38', 0.02, 0.9, date '2026-11-01', v_m);
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
end $$;
reset role;
do $$
declare v_f uuid := (select facture_id from ids_a);
begin
  perform pg_temp.egal((select est_test from public.v_td_ia_appels where facture_id = v_f), false, 'A64-8 : appel IA d''une facture réelle');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
do $$ begin perform public.marquer_test_facture((select facture_id from ids_a), true, 'alice-marqa@exemple.test'); end $$;
reset role;
do $$
declare v_f uuid := (select facture_id from ids_a);
begin
  perform pg_temp.egal((select est_test::text || '|' || (cout_eur > 0)::text from public.v_td_ia_appels where facture_id = v_f), 'true|true', 'A64-8 : appel IA d''une facture de test : est_test, coût gardé');
end $$;

-- ------------------------------------------------------------------ 036 rejouée sur une base remplie ne change rien
create temp table avant_036 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || test::text, ',' order by id) from public.factures_identite) as tests,
         (select string_agg(facture_id::text || ':' || marquee::text || ':' || par_fournisseur::text, ',' order by facture_id) from public.v_factures_test) as vue,
         (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null) as mode;
\ir ../migrations/036_facture_test.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || test::text, ',' order by id) from public.factures_identite) is not distinct from tests
                               and (select string_agg(facture_id::text || ':' || marquee::text || ':' || par_fournisseur::text, ',' order by facture_id) from public.v_factures_test) is not distinct from vue
                               and (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null) is not distinct from mode
                          from avant_036), true, 'A64-9 : 036 rejouée ne perd ni n''écrit rien');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.factures_identite'::regclass and tgname = 'ac_test_garde'), 1, 'A64-9 : un seul verrou');
  if has_function_privilege('robot_reflets', 'public.marquer_test_facture(uuid, boolean, text, uuid)', 'EXECUTE') then
    raise exception 'A64-9 : après le rejeu, robot_reflets ne lance toujours pas la fonction';
  end if;
end $$;
