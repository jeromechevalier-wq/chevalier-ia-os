-- 99b : Trésorerie, T2 : les DOUBLONS POSSIBLES (migration 101) : « C'est la même (relier) » et « Ce sont deux factures ». Données INVENTÉES seulement (espaces espace-a et espace-b,
-- alice@exemple.test dans la liste, bob@exemple.test hors liste, « Société A », 100 / 1 000 €). Chaque message d'erreur commence par le numéro du critère (T2.B1…).
-- Nom « 99b » : tester.js trie les fichiers par ordre alphabétique ; « 99b_ » passe après « 99_tresorerie_sauvegarde.sql » et après tous les autres.
-- La recherche des paires elle-même (requête du serveur) est essayée sur une vraie base par outils/base/tester-tresorerie-doublons.mjs.
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
-- Ce test lit le texte des règles d'accès : il se joue sans 240 (le test 240 prouve ce qu'elle ajoute, et rien d'autre).
\ir ../scripts/240-revenir.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.ouvrir(p_espace text, p_qui text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, 'migration');
  insert into public.tresorerie_acces (utilisateur) values (p_qui);
end $$;
create or replace function pg_temp.id_de(p jsonb) returns uuid language sql as $$ select (p ->> 'id')::uuid $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
-- facture(nom, numéro, TTC, type, échéance lue) : une facture d'Achats, écrite par le robot (comme la vraie arrivée), dans l'espace de la séance ; datée du jour.
create or replace function pg_temp.facture(p_nom text, p_num text, p_ttc numeric, p_type text default 'facture', p_echeance text default null) returns uuid
language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, (now() at time zone 'Europe/Paris')::date, p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_strip_nulls(jsonb_build_object('numero', p_num, 'echeance', p_echeance, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001')))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
-- « lignes:N » ou « erreur:<SQLSTATE> » (jamais un texte qui citerait une valeur).
create or replace function pg_temp.essai(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    if left(lower(btrim(p_sql)), 6) = 'select' then execute p_sql into v_n; else execute p_sql; get diagnostics v_n = row_count; end if;
  exception when others then
    return 'erreur:' || sqlstate;
  end;
  return 'lignes:' || coalesce(v_n::text, 'null');
end $$;
create or replace function pg_temp.nb_histo(p_ligne uuid, p_action text) returns integer language sql as $$
  select count(*)::int from public.tresorerie_historique h where h.ligne_id = p_ligne and h.action = p_action $$;
create or replace function pg_temp.ech(p_ligne uuid) returns public.tresorerie_echeances language sql as $$
  select e.* from public.tresorerie_echeances e where e.ligne_id = p_ligne and e.remplacee_le is null order by e.rang limit 1 $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Mise en place : alice listée dans a et b ; les factures des Achats (écrites par le robot)
select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-b', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t99b (cle text primary key, id uuid, n numeric, t text);
grant select, insert, update on t99b to public;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
insert into t99b (cle, id) values
  ('f1', pg_temp.facture('SOCIÉTÉ A', 'FA-1', 100, 'facture', '2027-01-15')),
  ('f2', pg_temp.facture('Société A', 'FA-2', 100)),
  ('f3', pg_temp.facture('Société A', 'FA-3', 300)),
  ('f4', pg_temp.facture('Société A', 'FA-4', 310)),
  ('f5', pg_temp.facture('Société R', 'FR-5', 100)),
  ('f6', pg_temp.facture('Société A', 'FA-6', 100)),
  ('f7', pg_temp.facture('Société A', 'FA-7', 100)),
  ('f8', pg_temp.facture('Société A', 'FA-8', 100, 'avoir')),
  ('f9', pg_temp.facture('Société A', 'FA-9', 100)),
  ('f10', pg_temp.facture('Nom Lu Ailleurs', 'FZ-10', 100)),
  ('f11', pg_temp.facture('Société A', 'FA-11', 100));
-- Un fournisseur des Achats relié à la facture f10 (décision d'acceptation, agence créée pour l'essai) : son nom lu (« Nom Lu Ailleurs ») n'est pas celui de la société de trésorerie.
do $$
declare v_ag uuid; v_ent uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_ent from public.creer_agence_et_fournisseur(pg_temp.siren('7400001') || '00027', null, 'Fournisseur Z', 'Agence Nord', 'Lyon', 'bob@exemple.test') a;
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, fournisseur_id = v_ent, decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid()
   where id = (select id from t99b where cle = 'f10');
  insert into t99b (cle, id) values ('four_z', (select f.fournisseur_id from public.factures f where f.id = (select id from t99b where cle = 'f10')));
end $$;
select pg_temp.egal((select id from t99b where cle = 'four_z') is not null, true, 'T2.B0 : mise en place : la facture f10 est reliée à un fournisseur des Achats');

set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare sa uuid; sb uuid; sc uuid; sz uuid; d date := pg_temp.aujourdhui() + 10; k text;
begin
  sa := pg_temp.id_de(public.tresorerie_creer_societe('Societe a', 'fournisseur'));
  sc := pg_temp.id_de(public.tresorerie_creer_societe('Société R', 'client'));
  sz := pg_temp.id_de(public.tresorerie_creer_societe('Société Z', 'fournisseur', 'normal', false, (select id from t99b where cle = 'four_z')));
  insert into t99b (cle, id) values ('sa', sa), ('sc', sc), ('sz', sz);
  -- Les lignes des Achats (A), créées par le bouton de l'écran (le pont fait la même chose).
  foreach k in array array['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9', 'f10', 'f11'] loop
    insert into t99b (cle, id) values ('a_' || k, pg_temp.id_de(public.tresorerie_ajouter_ligne_facture((select id from t99b where cle = k))));
  end loop;
  -- Les lignes saisies (B).
  insert into t99b (cle, id) values
    ('b1', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-1', pg_temp.aujourdhui(), 100, false, d, 'virement', true))),
    ('b2', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-2', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b3', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-3', pg_temp.aujourdhui(), 300, false, d, null, false))),
    ('b4', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-4', pg_temp.aujourdhui(), 300, false, d, null, false))),
    ('b5', pg_temp.id_de(public.tresorerie_ajouter_ligne(sc, 'R-5', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b6', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-6', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b7', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-7', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b8', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-8', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b9', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-9', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b10', pg_temp.id_de(public.tresorerie_ajouter_ligne(sz, 'Z-10', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b11', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-11', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b12', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-12', pg_temp.aujourdhui(), 100, false, d, null, false))),
    ('b13', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-13', pg_temp.aujourdhui(), 100, false, d, null, false)));
end $$;

-- ------------------------------------------------------------------ T2.S5 (base) : la règle « même société », écrite une fois
do $$
begin
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f1'), (select id from t99b where cle = 'b1')), true,
    'T2.S5 : « SOCIÉTÉ A » (lu sur la facture) et « Societe a » (société de la trésorerie) : la même société (nom sans accents)');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f10'), (select id from t99b where cle = 'b10')), true,
    'T2.S5 : une société reliée au fournisseur de la facture (fournisseur_id), sous un autre nom : la même société');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f5'), (select id from t99b where cle = 'b5')), false,
    'T2.S4 : une société de sens « client » n''est jamais la société d''une facture d''achat');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f8'), (select id from t99b where cle = 'b8')), false,
    'T2.S4 : un avoir d''un seul côté : pas la même pièce');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f10'), (select id from t99b where cle = 'b1')), false,
    'T2.S4 : un autre nom et aucun lien : pas la même société');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'b1'), (select id from t99b where cle = 'b2')), false,
    'T2.S4 : deux lignes saisies : jamais (la première doit venir des Achats)');
  perform pg_temp.egal(public.tresorerie_meme_societe(gen_random_uuid(), gen_random_uuid()), false, 'T2.S4 : lignes inconnues : faux, jamais nul');
end $$;

-- ------------------------------------------------------------------ T2.B1 : relier une ligne saisie à la facture des Achats (B en une part)
do $$
declare a uuid := (select id from t99b where cle = 'a_f1'); b uuid := (select id from t99b where cle = 'b1'); v jsonb; e public.tresorerie_echeances; l public.tresorerie_lignes; lue date;
begin
  lue := (pg_temp.ech(a)).date_lue;
  perform pg_temp.egal(lue, date '2027-01-15', 'T2.B1 : mise en place : la date lue sur la facture est posée sur la ligne des Achats');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id in (a, b)), 2, 'T2.B1 : avant : deux lignes visibles');
  v := public.tresorerie_relier(a, b);
  perform pg_temp.egal(v ->> 'ok', 'true', 'T2.B1 : relier répond ok');
  perform pg_temp.egal((v ->> 'id')::uuid, a, 'T2.B1 : la ligne gardée est celle des Achats');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id in (a, b)), 1, 'T2.B1 : une seule ligne visible');
  perform pg_temp.egal((select numero from public.tresorerie_v_echeances where ligne_id = a), 'FA-1', 'T2.B1 : le numéro vient des Achats');
  perform pg_temp.egal((select montant from public.tresorerie_v_echeances where ligne_id = a), 100::numeric, 'T2.B1 : le montant vient des Achats');
  select * into l from public.tresorerie_lignes where id = a;
  perform pg_temp.egal(l.numero is null and l.date_piece is null and l.montant_ttc is null, true, 'T2.B1 : rien n''est recopié dans la ligne des Achats (numéro, date, montant)');
  perform pg_temp.egal(l.pont_fige, true, 'T2.B1 : la ligne gardée est figée');
  perform pg_temp.egal(l.urgent, true, 'T2.B1 : « urgent » de la ligne saisie passe sur la ligne gardée');
  e := pg_temp.ech(a);
  perform pg_temp.egal(e.date_saisie, pg_temp.aujourdhui() + 10, 'T2.B1 : la date de paiement de la ligne saisie est gardée');
  perform pg_temp.egal(e.moyen, 'virement', 'T2.B1 : le moyen de la ligne saisie est gardé');
  perform pg_temp.egal(e.date_lue, lue, 'T2.B1 : la date lue sur la facture est gardée (jamais écrasée)');
  perform pg_temp.egal(e.rang, 1, 'T2.B1 : sur place, pas de part remplacée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = a), 1, 'T2.B1 : une part, mise à jour sur place');
  select * into l from public.tresorerie_lignes where id = b;
  perform pg_temp.egal(l.archive_le is not null, true, 'T2.B1 : la ligne saisie est retirée (jamais supprimée)');
  perform pg_temp.egal(l.commentaire_retrait, 'Reliée à la facture reçue par les Achats', 'T2.B1 : sa raison est écrite');
  perform pg_temp.egal(l.retrait_auto, false, 'T2.B1 : retrait d''une personne, pas automatique');
  perform pg_temp.egal(l.pont_fige, true, 'T2.B1 : la ligne retirée est figée');
  perform pg_temp.egal(pg_temp.nb_histo(a, 'relier'), 1, 'T2.B1 : une ligne d''historique « relier » sur la ligne gardée');
  perform pg_temp.egal(pg_temp.nb_histo(b, 'relier'), 1, 'T2.B1 : une ligne d''historique « relier » sur la ligne retirée');
  perform pg_temp.egal((select qui from public.tresorerie_historique where ligne_id = b and action = 'relier'), 'alice@exemple.test', 'T2.B1 : l''historique dit qui');
  perform pg_temp.egal((select par_ou from public.tresorerie_historique where ligne_id = b and action = 'relier'), 'ecran', 'T2.B1 : et par où');
  perform pg_temp.egal((select apres ->> 'reliee_a_id' from public.tresorerie_historique where ligne_id = b and action = 'relier'), a::text, 'T2.B1 : l''historique de la ligne retirée dit à quelle ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where archive_le is not null and id = b), 1, 'T2.B1 : elle est dans les Retirées');
  -- Après « relier », la ligne retirée peut se remettre (elle redevient visible) ; la copie du paiement sur la ligne des Achats reste (effet 3, validé).
  perform public.tresorerie_remettre_ligne(b);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_v_echeances where ligne_id in (a, b)), 2, 'T2.B1 : « Remettre » rend la ligne saisie');
  perform pg_temp.egal((pg_temp.ech(a)).date_saisie, pg_temp.aujourdhui() + 10, 'T2.B1 : la date copiée reste sur la ligne des Achats');
  perform public.tresorerie_retirer_ligne(b, 'Essai : retirée de nouveau');
end $$;

-- ------------------------------------------------------------------ T2.B2 : relier une ligne saisie PAYÉE : coche identique, solde de la Prévision identique
do $$ begin perform public.tresorerie_saisir_solde(1000, pg_temp.aujourdhui()); end $$;
do $$ begin perform public.tresorerie_regler((pg_temp.ech((select id from t99b where cle = 'b2'))).id, pg_temp.aujourdhui(), 'cheque'); end $$;
do $$
declare a uuid := (select id from t99b where cle = 'a_f2'); b uuid := (select id from t99b where cle = 'b2'); eb public.tresorerie_echeances; ea public.tresorerie_echeances; s_avant numeric;
begin
  eb := pg_temp.ech(b);
  s_avant := (select solde_calcule from public.tresorerie_v_prevision);
  perform pg_temp.egal(s_avant, 900::numeric, 'T2.B2 : mise en place : 1 000 € lus, 100 € payés depuis : 900 €');
  perform public.tresorerie_relier(a, b);
  ea := pg_temp.ech(a);
  perform pg_temp.egal(ea.regle_le, eb.regle_le, 'T2.B2 : la ligne des Achats devient payée à la même date');
  perform pg_temp.egal(ea.coche_le, eb.coche_le, 'T2.B2 : « cochée le » recopié tel quel (jamais maintenant)');
  perform pg_temp.egal(ea.coche_par, eb.coche_par, 'T2.B2 : « cochée par » recopié tel quel');
  perform pg_temp.egal(ea.moyen, 'cheque', 'T2.B2 : le moyen du paiement est gardé');
  perform pg_temp.egal(ea.montant_regle, 100::numeric, 'T60 C11 : relier (une part) : le montant payé est noté sur la ligne des Achats');
  perform pg_temp.egal(ea.avoir_regle, false, 'T60 C11 : relier (une part) : le sens du paiement est noté');
  perform pg_temp.egal((select solde_calcule from public.tresorerie_v_prevision), s_avant, 'T2.B2 : le solde calculé de la Prévision est identique avant et après relier');
end $$;

-- ------------------------------------------------------------------ T2.B3 : relier une ligne saisie découpée en 3 parts (une payée) ; parts qui ne tombent pas juste
do $$
declare d date := pg_temp.aujourdhui();
begin
  perform public.tresorerie_decouper((select id from t99b where cle = 'b3'), jsonb_build_array(jsonb_build_object('date', (d + 5)::text, 'montant', 100), jsonb_build_object('date', (d + 35)::text, 'montant', 100), jsonb_build_object('date', (d + 65)::text, 'montant', 100)));
  perform public.tresorerie_decouper((select id from t99b where cle = 'b4'), jsonb_build_array(jsonb_build_object('date', (d + 5)::text, 'montant', 100), jsonb_build_object('date', (d + 35)::text, 'montant', 100), jsonb_build_object('date', (d + 65)::text, 'montant', 100)));
end $$;
do $$ begin perform public.tresorerie_regler((select e.id from public.tresorerie_echeances e where e.ligne_id = (select id from t99b where cle = 'b3') and e.remplacee_le is null and e.rang = 1), pg_temp.aujourdhui(), 'virement'); end $$;
do $$
declare a uuid := (select id from t99b where cle = 'a_f3'); b uuid := (select id from t99b where cle = 'b3'); v jsonb; r record; n int := 0;
begin
  v := public.tresorerie_relier(a, b);
  perform pg_temp.egal(jsonb_array_length(v -> 'avertissements'), 0, 'T2.B3 : 3 × 100 € = 300 € : aucun avertissement');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = a and remplacee_le is null), 3, 'T2.B3 : 3 parts sur la ligne des Achats');
  for r in select ea.rang, ea.montant, ea.date_saisie, ea.regle_le as ra, ea.coche_le as ca, eb.regle_le as rb, eb.coche_le as cb, eb.date_saisie as db, eb.montant as mb
             from public.tresorerie_echeances ea join public.tresorerie_echeances eb on eb.ligne_id = b and eb.remplacee_le is null and eb.rang = ea.rang
            where ea.ligne_id = a and ea.remplacee_le is null order by ea.rang loop
    n := n + 1;
    perform pg_temp.egal(r.montant, r.mb, 'T2.B3 : part ' || r.rang || ' : même montant');
    perform pg_temp.egal(r.date_saisie, r.db, 'T2.B3 : part ' || r.rang || ' : même date');
    perform pg_temp.egal(r.ra, r.rb, 'T2.B3 : part ' || r.rang || ' : même état payé');
    perform pg_temp.egal(r.ca, r.cb, 'T2.B3 : part ' || r.rang || ' : même coche');
  end loop;
  perform pg_temp.egal(n, 3, 'T2.B3 : les trois parts se correspondent rang par rang');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = a and remplacee_le is null and regle_le is not null), 1, 'T2.B3 : une part payée, comme sur la ligne saisie');
  perform pg_temp.egal((select montant_regle from public.tresorerie_echeances where ligne_id = a and remplacee_le is null and regle_le is not null), 100::numeric, 'T60 C11 : relier (plusieurs parts) : la part payée a son montant noté');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = a and remplacee_le is null and regle_le is null and (montant_regle is not null or avoir_regle is not null)), 0, 'T60 C11 : rien sur les parts non payées');
  perform pg_temp.egal(pg_temp.nb_histo(a, 'relier'), 1, 'T2.B3 : une seule ligne « relier » sur la ligne gardée (celle du découpage)');
  perform pg_temp.egal((select a_confirmer from public.tresorerie_lignes where id = a), false, 'T2.B3 : rien à confirmer');
  -- 3 × 100 € pour une facture de 310 € : l'avertissement « total_different » remonte et la ligne gardée est « à confirmer ».
  v := public.tresorerie_relier((select id from t99b where cle = 'a_f4'), (select id from t99b where cle = 'b4'));
  perform pg_temp.egal((select count(*)::int from jsonb_array_elements(v -> 'avertissements') x where x ->> 'code' = 'total_different'), 1, 'T2.B3 : parts qui ne tombent pas juste : averti');
  perform pg_temp.egal((select a_confirmer from public.tresorerie_lignes where id = (select id from t99b where cle = 'a_f4')), true, 'T2.B3 : la ligne gardée est « à confirmer »');
end $$;

-- ------------------------------------------------------------------ T2.B4 : relier une ligne qui REVIENT : la génération suivante ne la recrée pas
do $$
declare rep uuid; b uuid; d date; a uuid := (select id from t99b where cle = 'a_f11');
begin
  rep := pg_temp.id_de(public.tresorerie_creer_repetition((select id from t99b where cle = 'sa'), 'mois', 20, 100, null, false));
  perform public.tresorerie_generer_maintenant(rep);
  select l.id, e.date_saisie into b, d from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.remplacee_le is null
   where l.repetition_id = rep order by e.date_saisie limit 1;
  perform pg_temp.egal(b is not null, true, 'T2.B4 : mise en place : une ligne qui revient');
  perform public.tresorerie_relier(a, b);
  perform pg_temp.egal((select archive_le is not null from public.tresorerie_lignes where id = b), true, 'T2.B4 : la ligne qui revient est retirée');
  perform pg_temp.egal((select repetition_id from public.tresorerie_lignes where id = a), null::uuid, 'T2.B4 : la ligne des Achats ne reçoit pas la dépense qui revient');
  -- La dépense reprend à la date de la ligne reliée (comme si la génération repassait sur cette date) : rien n'est recréé.
  perform set_config('app.tresorerie_porte', '1', true);
  update public.tresorerie_repetitions set prochaine_le = d where id = rep;
  perform set_config('app.tresorerie_porte', '', true);
  perform public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = rep and e.date_saisie = d), 1,
    'T2.B4 : la génération ne recrée pas l''occurrence reliée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = rep and e.date_saisie = d and l.archive_le is null), 0,
    'T2.B4 : et ne ressuscite pas la ligne retirée');
end $$;

-- ------------------------------------------------------------------ T2.B5 (mise en place) : une facture au montant non lu, une ligne saisie sans part active, une ligne saisie sans date ni moyen
reset role;
select pg_temp.entrer('espace-a', 'bob@exemple.test');
insert into t99b (cle, id) values ('f12', pg_temp.facture('Société A', 'FA-12', null)), ('f13', pg_temp.facture('Société A', 'FA-13', 100));
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare sa uuid := (select id from t99b where cle = 'sa');
begin
  insert into t99b (cle, id) values
    ('a_f12', pg_temp.id_de(public.tresorerie_ajouter_ligne_facture((select id from t99b where cle = 'f12')))),
    ('a_f13', pg_temp.id_de(public.tresorerie_ajouter_ligne_facture((select id from t99b where cle = 'f13')))),
    ('b14', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-14', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false))),
    ('b15', pg_temp.id_de(public.tresorerie_ajouter_ligne(sa, 'A-15', pg_temp.aujourdhui(), 100, false, null, null, false)));
  -- La ligne des Achats a déjà une date choisie et un moyen : la ligne saisie, sans l'un ni l'autre, ne doit pas les vider.
  perform public.tresorerie_changer_date((pg_temp.ech((select id from t99b where cle = 'a_f13'))).id, pg_temp.aujourdhui() + 3);
end $$;
-- Posé à la main par la porte, marque du module posée le temps de deux écritures (le propriétaire, sans superutilisateur comme sur Cloud SQL, ne voit pas ces lignes) :
-- un moyen sur la ligne des Achats, et une ligne saisie sans aucune part active (cas rare).
select set_config('app.tresorerie_porte', '1', false);
update public.tresorerie_echeances set moyen = 'cheque' where ligne_id = (select id from t99b where cle = 'a_f13') and remplacee_le is null;
update public.tresorerie_echeances set remplacee_le = now() where ligne_id = (select id from t99b where cle = 'b14') and remplacee_le is null;
select set_config('app.tresorerie_porte', '', false);
do $$ begin
  perform pg_temp.egal((pg_temp.ech((select id from t99b where cle = 'a_f13'))).moyen, 'cheque', 'T2.B1 : mise en place : un moyen sur la ligne des Achats');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_echeances where ligne_id = (select id from t99b where cle = 'b14') and remplacee_le is null), 0, 'T2.B5 : mise en place : une ligne sans part active');
end $$;
do $$
declare a uuid := (select id from t99b where cle = 'a_f13'); b uuid := (select id from t99b where cle = 'b15'); e public.tresorerie_echeances;
begin
  perform pg_temp.egal((pg_temp.ech(b)).date_saisie is null and (pg_temp.ech(b)).moyen is null, true, 'T2.B1 : mise en place : la ligne saisie n''a ni date ni moyen');
  perform public.tresorerie_relier(a, b);
  e := pg_temp.ech(a);
  perform pg_temp.egal(e.date_saisie, pg_temp.aujourdhui() + 3, 'T2.B1 : une date absente de la ligne saisie ne vide pas celle de la ligne des Achats');
  perform pg_temp.egal(e.moyen, 'cheque', 'T2.B1 : un moyen absent de la ligne saisie ne vide pas celui de la ligne des Achats');
end $$;

-- ------------------------------------------------------------------ T2.B5 : chaque refus (rien n'est écrit)
do $$ begin perform public.tresorerie_regler((pg_temp.ech((select id from t99b where cle = 'a_f6'))).id, pg_temp.aujourdhui(), 'virement'); end $$;
do $$ begin perform public.tresorerie_regler((pg_temp.ech((select id from t99b where cle = 'b12'))).id, pg_temp.aujourdhui(), 'virement'); end $$;
do $$ begin perform public.tresorerie_decouper((select id from t99b where cle = 'b12'), jsonb_build_array(jsonb_build_object('montant', 50), jsonb_build_object('montant', 50))); end $$;
do $$
declare a7 uuid := (select id from t99b where cle = 'a_f7'); b7 uuid := (select id from t99b where cle = 'b7'); h int;
begin
  h := (select count(*)::int from public.tresorerie_historique);
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, a7), 'meme_ligne');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', gen_random_uuid(), b7), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, gen_random_uuid()), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(null, %L)', b7), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', b7, a7), 'relier_pas_achats');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, (select id from t99b where cle = 'a_f9')), 'relier_autre_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f5'), (select id from t99b where cle = 'b5')), 'relier_autre_societe');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f8'), (select id from t99b where cle = 'b8')), 'relier_autre_societe');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f10'), b7), 'relier_autre_societe');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, (select id from t99b where cle = 'b1')), 'ligne_retiree');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f6'), (select id from t99b where cle = 'b6')), 'relier_deja_engagee');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f3'), b7), 'relier_deja_engagee');
  -- Une part payée « sans montant » (toute la pièce) et deux parts : le découpage de la ligne des Achats refuse, relier refuse avec le même code.
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, (select id from t99b where cle = 'b12')), 'relier_parts_invalides');
  -- Le montant de la facture n'a pas été lu : refus (la ligne gardée n'aurait aucun montant).
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f12'), b7), 'relier_montant_non_lu');
  -- La ligne saisie n'a aucune part active : rien à reprendre, refus.
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', a7, (select id from t99b where cle = 'b14')), 'relier_sans_echeance');
  -- « Ce sont deux factures » : toujours une facture des Achats ET une autre ligne.
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', a7, (select id from t99b where cle = 'a_f11')), 'paire_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', b7, (select id from t99b where cle = 'b13')), 'paire_invalide');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique), h, 'T2.B5 : aucun refus n''écrit dans l''historique');
  perform pg_temp.egal((select archive_le from public.tresorerie_lignes where id = b7), null::timestamptz, 'T2.B5 : aucun refus ne retire la ligne saisie');
  perform pg_temp.egal((select pont_fige from public.tresorerie_lignes where id = a7), false, 'T2.B5 : aucun refus ne fige la ligne des Achats');
end $$;
-- Une délégation sur la ligne des Achats : engagée aussi.
do $$ begin perform public.tresorerie_delegation((pg_temp.ech((select id from t99b where cle = 'a_f9'))).id, true); end $$;
do $$ begin perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f9'), (select id from t99b where cle = 'b9')), 'relier_deja_engagee'); end $$;

-- ------------------------------------------------------------------ T2.B6 : « Ce sont deux factures » : mémorisé, rejouable, ordre indifférent
do $$
declare a uuid := (select id from t99b where cle = 'a_f7'); b uuid := (select id from t99b where cle = 'b7'); v jsonb;
begin
  v := public.tresorerie_pas_doublon(a, b);
  perform pg_temp.egal(v ->> 'ok', 'true', 'T2.B6 : « deux factures » répond ok');
  perform pg_temp.egal(v ->> 'deja', 'false', 'T2.B6 : la première fois, la paire est écrite');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 1, 'T2.B6 : une paire mémorisée');
  perform pg_temp.egal((select ligne_a < ligne_b from public.tresorerie_pas_doublons), true, 'T2.B6 : rangée dans l''ordre des identifiants');
  perform pg_temp.egal((select par_ou from public.tresorerie_pas_doublons), 'ecran', 'T2.B6 : par où');
  perform pg_temp.egal((select cree_par from public.tresorerie_pas_doublons), 'alice@exemple.test', 'T2.B6 : qui');
  perform pg_temp.egal(pg_temp.nb_histo(a, 'pas_doublon') + pg_temp.nb_histo(b, 'pas_doublon'), 2, 'T2.B6 : une ligne d''historique de chaque côté');
  v := public.tresorerie_pas_doublon(b, a);
  perform pg_temp.egal(v ->> 'deja', 'true', 'T2.B6 : dans l''autre ordre : déjà notée');
  v := public.tresorerie_pas_doublon(a, b);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 1, 'T2.B6 : rejouée, toujours une seule paire');
  perform pg_temp.egal(pg_temp.nb_histo(a, 'pas_doublon') + pg_temp.nb_histo(b, 'pas_doublon'), 2, 'T2.B6 : l''historique n''est écrit qu''à la première fois');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', a, a), 'meme_ligne');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', a, gen_random_uuid()), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, null)', a), 'ligne_introuvable');
end $$;

-- ------------------------------------------------------------------ T2.B7 : droits, cloisonnement, aucune suppression
-- Aucune écriture directe, même à l'écran (sans la marque des fonctions) ; jamais de suppression ni de modification.
do $$
declare a uuid := (select id from t99b where cle = 'a_f11'); b uuid := (select id from t99b where cle = 'b13');
begin
  perform pg_temp.egal(pg_temp.essai(format('insert into public.tresorerie_pas_doublons (ligne_a, ligne_b) values (%L, %L)', least(a, b), greatest(a, b))), 'erreur:P0001', 'T2.B7 : pas d''écriture directe (cadenas du module)');
  perform pg_temp.egal(pg_temp.essai('delete from public.tresorerie_pas_doublons'), 'erreur:42501', 'T2.B7 : aucune suppression (droit absent)');
  perform pg_temp.egal(pg_temp.essai('update public.tresorerie_pas_doublons set ligne_a = ligne_a'), 'erreur:42501', 'T2.B7 : aucune modification (droit absent)');
  perform pg_temp.egal(pg_temp.essai('truncate public.tresorerie_pas_doublons'), 'erreur:42501', 'T2.B7 : aucun vidage');
  -- Même avec la marque posée à la main : la paire ne se modifie pas (ajout seul).
  perform set_config('app.tresorerie_porte', '1', true);
  perform pg_temp.egal(left(pg_temp.essai('update public.tresorerie_pas_doublons set cree_le = cree_le'), 6), 'erreur', 'T2.B7 : ajout seul, même avec la marque');
  perform set_config('app.tresorerie_porte', '', true);
end $$;
-- Une personne hors de la liste, puis une autre voie : refusées, rien lu.
select pg_temp.devant('espace-a', 'bob@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'acces_refuse');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 0, 'T2.B7 : une personne hors de la liste ne lit aucune paire');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant');
do $$
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'acces_refuse');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 0, 'T2.B7 : la voie de l''assistant ne lit aucune paire');
end $$;
-- L'autre espace : ni les paires, ni les lignes de l'espace a.
select pg_temp.devant('espace-b', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 0, 'T2.B7 : l''espace b ne voit pas les paires de l''espace a');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'ligne_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), 'ligne_introuvable');
end $$;
-- La routine du pont et le robot de copie : 0 ligne lue, écriture refusée (même avec leur drapeau posé par leur propre porte).
select pg_temp.devant('espace-a', 'robot:routine', 'robot:routine');
do $$
begin
  perform public.tresorerie_entrer_pont();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 0, 'T2.B7 : la routine ne lit aucune paire');
  perform pg_temp.egal(left(pg_temp.essai(format('insert into public.tresorerie_pas_doublons (ligne_a, ligne_b) values (%L, %L)', gen_random_uuid(), gen_random_uuid())), 6), 'erreur', 'T2.B7 : la routine n''écrit pas de paire');
  perform pg_temp.doit_echouer(format('select public.tresorerie_pas_doublon(%L, %L)', gen_random_uuid(), gen_random_uuid()), 'acces_refuse');
end $$;
select pg_temp.devant('espace-a', 'robot:copie', 'robot:copie');
do $$
begin
  perform public.tresorerie_entrer_copie();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 0, 'T2.B7 : le robot de copie ne lit aucune paire');
  perform pg_temp.egal(left(pg_temp.essai(format('insert into public.tresorerie_pas_doublons (ligne_a, ligne_b) values (%L, %L)', gen_random_uuid(), gen_random_uuid())), 6), 'erreur', 'T2.B7 : le robot de copie n''écrit pas de paire');
  perform pg_temp.doit_echouer(format('select public.tresorerie_relier(%L, %L)', gen_random_uuid(), gen_random_uuid()), 'acces_refuse');
end $$;
reset role;
-- Les robots de la base : aucun droit ; la porte : lire et ajouter, jamais supprimer ; les trois fonctions : la porte seule.
do $$
declare r text; f text;
begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.tresorerie_pas_doublons', 'select') or has_table_privilege(r, 'public.tresorerie_pas_doublons', 'insert'), false, 'T2.B7 : ' || r || ' n''a aucun droit sur les paires');
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_pas_doublons', 'select') and has_table_privilege('porte', 'public.tresorerie_pas_doublons', 'insert'), true, 'T2.B7 : la porte lit et ajoute');
  perform pg_temp.egal(has_table_privilege('porte', 'public.tresorerie_pas_doublons', 'delete') or has_table_privilege('porte', 'public.tresorerie_pas_doublons', 'update')
                       or has_table_privilege('porte', 'public.tresorerie_pas_doublons', 'truncate'), false, 'T2.B7 : jamais de suppression ni de modification');
  foreach f in array array['public.tresorerie_meme_societe(uuid,uuid)', 'public.tresorerie_relier(uuid,uuid)', 'public.tresorerie_pas_doublon(uuid,uuid)'] loop
    foreach r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), r = 'porte', 'T2.B7 : ' || f || ' : droit d''exécuter pour ' || r);
    end loop;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.proname in ('tresorerie_meme_societe', 'tresorerie_relier', 'tresorerie_pas_doublon') and p.prosecdef), 0, 'T2.B7 : aucune fonction security definer');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.tresorerie_pas_doublons'::regclass and p.polname = 'tresorerie_acces_ouvert' and not p.polpermissive
                         and pg_get_expr(p.polqual, p.polrelid) = 'tresorerie_acces_ecran()' and pg_get_expr(p.polwithcheck, p.polrelid) = 'tresorerie_acces_ecran()'), 1,
                       'T2.B7 : la règle restrictive des paires : l''écran seulement (ni la routine, ni le robot de copie)');
  -- La liste fermée des actions : celle de 087 (dont « reprise »), plus « relier » et « pas_doublon ».
  perform pg_temp.egal((select pg_get_constraintdef(k.oid) ~ 'reprise' and pg_get_constraintdef(k.oid) ~ 'relier' and pg_get_constraintdef(k.oid) ~ 'pas_doublon' and pg_get_constraintdef(k.oid) ~ 'generer_ligne'
                          from pg_constraint k where k.conname = 'tresorerie_historique_action_liste'), true, 'T2.B7 : liste des actions complète');
end $$;

-- ------------------------------------------------------------------ T2.B7 : rejeu sans effet, puis retour arrière (101-revenir) qui n'efface rien
select pg_temp.entrer('espace-a', 'migration');
create temp table t99b_avant as
  select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as nb_fonctions,
         (select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as corps,
         (select string_agg(p.oid::regprocedure::text || ':' || coalesce(p.proacl::text, ''), E'\n' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%') as droits,
         (select coalesce(relacl::text, '') from pg_class where oid = 'public.tresorerie_pas_doublons'::regclass) as droits_table;
grant select on t99b_avant to public;
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql   -- APRÈS un rejeu de 101 : rejouer 199 (il reprend « relier » et la liste des actions)
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
do $$
declare v_espace text := current_setting('app.espace_id', true);
begin
  perform pg_temp.egal((select nb_fonctions from t99b_avant), (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T2.B7 : rejouée, mêmes fonctions');
  perform pg_temp.egal((select corps from t99b_avant), (select string_agg(md5(pg_get_functiondef(p.oid)), ',' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T2.B7 : rejouée, mêmes corps');
  perform pg_temp.egal((select droits from t99b_avant), (select string_agg(p.oid::regprocedure::text || ':' || coalesce(p.proacl::text, ''), E'\n' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%'), 'T2.B7 : rejouée, mêmes droits');
  perform pg_temp.egal((select droits_table from t99b_avant), (select coalesce(relacl::text, '') from pg_class where oid = 'public.tresorerie_pas_doublons'::regclass), 'T2.B7 : rejouée, mêmes droits sur la table');
  perform set_config('app.espace_id', public.espace_modele(), false);
  perform pg_temp.egal((select count(*)::int from public.registre_tables where nom_table = 'tresorerie_pas_doublons' and espace_id = public.espace_modele()), 1, 'T2.B7 : une seule ligne de registre');
  perform set_config('app.espace_id', coalesce(v_espace, ''), false);
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 1, 'T2.B7 : rejouée, la paire est toujours là'); end $$;
reset role;
-- Le retour arrière : les deux gestes ne s'exécutent plus ; RIEN n'est effacé ; la lecture marche toujours.
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/101-revenir.sql
\ir ../scripts/101-revenir.sql
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_relier(uuid,uuid)', 'execute'), false, 'T2.B7 : 101-revenir : « relier » n''est plus ouvert à la porte');
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_pas_doublon(uuid,uuid)', 'execute'), false, 'T2.B7 : 101-revenir : « deux factures » non plus');
  perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_meme_societe(uuid,uuid)', 'execute'), true, 'T2.B7 : 101-revenir : la recherche (lecture) reste');
  perform pg_temp.egal(to_regclass('public.tresorerie_pas_doublons') is not null, true, 'T2.B7 : 101-revenir : la table reste');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pas_doublons), 1, 'T2.B7 : 101-revenir n''efface aucune paire');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action in ('relier', 'pas_doublon')) > 0, true, 'T2.B7 : 101-revenir n''efface pas l''historique');
  perform pg_temp.egal(pg_temp.essai(format('select public.tresorerie_relier(%L, %L)', (select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13'))), 'erreur:42501', 'T2.B7 : 101-revenir : relier est refusé');
  perform pg_temp.egal(public.tresorerie_meme_societe((select id from t99b where cle = 'a_f11'), (select id from t99b where cle = 'b13')), true, 'T2.B7 : 101-revenir : la règle « même société » se lit toujours');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/252_tresorerie_note.sql   -- APRÈS un rejeu de 199 : rejouer 252 (il reprend « Défaire »)
do $$ begin perform pg_temp.egal(has_function_privilege('porte', 'public.tresorerie_relier(uuid,uuid)', 'execute'), true, 'T2.B7 : rejouer 101 remet les deux gestes'); end $$;
