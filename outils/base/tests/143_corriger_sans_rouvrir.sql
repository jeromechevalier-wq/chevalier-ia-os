-- 143 : CORRIGER L'EN-TÊTE ET CHANGER L'AGENCE D'UNE FACTURE VALIDÉE SANS LA ROUVRIR (migration 143, PR 1 du brief « corriger sans rouvrir »). Données INVENTÉES
-- seulement (espaces espace-a et espace-b, adresses personne1@exemple.fr et personne2@exemple.fr, « Fournisseur Un », « Fournisseur Deux », chantiers « Chantier 143 … »).
-- Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (S1 à S12, S19). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/143_corriger_sans_rouvrir.sql
\ir aides.inc
-- 144 installée (PR 1b) : un rejeu de 143 se fait suivre d'un rejeu de 144 (en-tête de 143).
select to_regprocedure('public.corriger_ligne_sans_rouvrir()') is not null as avec144 \gset
\if :avec144
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
\ir aides.inc
\endif

create or replace function pg_temp.devant(p_espace text, p_voie text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end);
  perform set_config('app.par_ou', p_voie, false);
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
create temp table p143 (nom text primary key, id uuid);
grant select, insert, update on p143 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p143 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p143 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- Le SIREN du fournisseur « un » (n = 1) ou « deux » (n = 2) de l'espace courant.
create or replace function pg_temp.sir(n int) returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '714300' else '714390' end || n::text)
$$;
-- fa(nom, numéro, fournisseur 1 ou 2, iban, prix d'un sac, âge en jours) : une facture « à valider » lue par le robot de n8n (10 sacs à 10 € = 100 € HT par défaut), avec une ligne d'article (référence R-143).
create or replace function pg_temp.fa(p_nom text, p_numero text, p_four int default 1, p_iban text default null, p_prix numeric default 10, p_jours int default 3) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (case p_four when 1 then 'Fournisseur Un' else 'Fournisseur Deux' end, p_numero, current_date - p_jours, 10 * p_prix, 0, 10 * p_prix,
          jsonb_build_object('numero', p_numero, 'fournisseur', jsonb_build_object('siren', pg_temp.sir(p_four)))
          || case when p_iban is null then '{}'::jsonb else jsonb_build_object('iban', p_iban) end)
  returning id into v_f;
  -- Un scan rattaché à une facture déjà validée (même SIREN, même numéro) : ses lignes ne se remplacent pas.
  if public.statut_de_facture(v_f) = 'a_valider' then
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-143', 'designation', 'Ciment 143', 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', p_prix, 'montant_ht', 10 * p_prix, 'taux_tva', 20)), 'n8n');
  end if;
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid, p_ag text, p_ch text default null) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id(p_ag), case when p_ch is null then null else pg_temp.id(p_ch) end, null, null, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.agence(p_f uuid, p_ag text, p_vue uuid default null) returns jsonb language sql as $$
  select public.changer_agence_facture(p_f, coalesce(p_vue, (select etablissement_id from public.factures_identite where id = p_f)), pg_temp.id(p_ag), current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.cle(p_f uuid) returns text language sql as $$ select coalesce(numero_normalise, '-') from public.factures_identite where id = p_f $$;
-- La décision (statut, date, auteur, nombre de lignes de décision) : elle ne doit jamais bouger.
create or replace function pg_temp.decision(p_f uuid) returns text language sql as $$
  select f.statut || '/' || f.date_decision::text || '/' || f.decide_par || '/' || (select count(*) from public.factures_decisions d where d.facture_id = p_f) from public.factures f where f.id = p_f
$$;
-- Les liens ligne → article en vigueur et archivés.
create or replace function pg_temp.liens(p_f uuid) returns text language sql as $$
  select coalesce(string_agg(a.article_fournisseur_id::text || ':' || (a.archive_le is null), ',' order by a.archive_le nulls last, a.id), '-')
    from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = p_f
$$;
create or replace function pg_temp.a(r jsonb, code text) returns boolean language sql as $$ select coalesce(r -> 'avertissements' ? code, false) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces ; fournisseur Un (agences U1, U2), fournisseur Deux (agence D1) ; chantiers X, Y
reset role;
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(1), 0), null, 'Fournisseur Un', 'Agence Nord', 'Ville Un', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('U1', x.agence_id); perform pg_temp.garder('FU', x.entreprise_id);
    select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(1), 5), pg_temp.sir(1), 'Fournisseur Un', 'Agence Sud', 'Ville Un', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('U2', x.agence_id);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 0), null, 'Fournisseur Deux', 'Agence Est', 'Ville Deux', current_setting('app.utilisateur')) a;
    perform pg_temp.garder('D1', x.agence_id); perform pg_temp.garder('FD', x.entreprise_id);
    perform pg_temp.garder('X', public.creer_chantier('Chantier 143 X', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('Y', public.creer_chantier('Chantier 143 Y', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a');

-- ------------------------------------------------------------------ S1 : fournisseur puis type de document d'une facture validée, par la porte
do $$
declare f uuid := pg_temp.fa('S1', 'F-101'); r jsonb; v_dec text;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  v_dec := pg_temp.decision(f);
  r := public.corriger_champ(f, 'fournisseur', 'Fournisseur Un SAS');
  perform pg_temp.egal(r ->> 'ok', 'true', 'S1 : fournisseur corrigé sur une facture validée');
  perform pg_temp.egal(r ->> 'valeur_lue', 'Fournisseur Un', 'S1 : la valeur lue reste à côté');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, 'S1 : avertissement des hausses rendu');
  r := public.corriger_champ(f, 'type_document', 'avoir');
  perform pg_temp.egal((select type_document || '/' || fournisseur from public.factures where id = f), 'avoir/Fournisseur Un SAS', 'S1 : type et fournisseur affichés corrigés');
  perform pg_temp.egal(pg_temp.a(r, 'facture_acceptee_hausses_recalculees'), true, 'S1 : avertissement des hausses rendu (type)');
  perform pg_temp.egal(pg_temp.decision(f), v_dec, 'S1 : statut, date et auteur de la validation inchangés, aucune décision écrite');
  r := public.revenir_valeur_lue(f, null, 'type_document', null);
  perform pg_temp.egal((select type_document from public.factures where id = f), 'facture', 'S1 : la valeur lue se remet');
end $$;

-- ------------------------------------------------------------------ S2 : numéro et SIREN à l'écran ; jamais par l'assistant
do $$
declare f uuid := pg_temp.fa('S2', 'F-102'); r jsonb;
begin
  perform pg_temp.accepter(f, 'U1');
  r := public.corriger_champ(f, 'numero', 'F-102-B');
  perform pg_temp.egal((select numero from public.factures where id = f), 'F-102-B', 'S2 : numéro corrigé à l''écran');
  r := public.corriger_champ(f, 'siren', pg_temp.sir(1));
  perform pg_temp.egal(r ->> 'ok', 'true', 'S2 : SIREN corrigé à l''écran');
  perform pg_temp.devant('espace-a', 'assistant:claude');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, %L, %L)', f, 'numero', 'F-9')), 'champ_ecran_seulement', 'S2 : numéro par l''assistant : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, %L, %L)', f, 'siret', pg_temp.siret(pg_temp.sir(1), 0))), 'champ_ecran_seulement', 'S2 : SIRET par l''assistant : refusé');
  perform pg_temp.egal(public.corriger_champ(f, 'fournisseur', 'Fournisseur Un SA') ->> 'ok', 'true', 'S2 / S17 : le fournisseur se corrige par l''assistant');
  perform pg_temp.devant('espace-a');
end $$;

-- ------------------------------------------------------------------ S3 (G1) : la clé du numéro suit la correction ; retour à la valeur lue
do $$
declare f uuid := pg_temp.fa('S3', 'F-123'); g uuid; h uuid; r jsonb; v_n int;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  perform pg_temp.egal(pg_temp.cle(f), 'F-123', 'S3 : clé d''origine');
  r := public.corriger_champ(f, 'numero', 'F-129');
  perform pg_temp.egal(pg_temp.cle(f), 'F-129', 'S3 : la clé de la fiche devient celle de F-129');
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), false, 'S3 : pas d''avertissement de doublon');
  -- Une vraie F-123 du même SIREN arrive ensuite : une AUTRE facture.
  g := pg_temp.fa('S3-vraie-123', 'F-123');
  perform pg_temp.egal(g <> f, true, 'S3 : un scan F-123 du même SIREN crée une AUTRE facture');
  -- Un scan F-129 du même SIREN : rattaché à la fiche corrigée (même facture, aucune fiche de plus ; jamais un doublon compté).
  v_n := (select count(*) from public.factures_identite);
  h := pg_temp.fa('S3-129', 'F-129');
  perform pg_temp.egal(h, f, 'S3 : un scan F-129 du même SIREN est pris pour un nouvel envoi de la facture corrigée');
  perform pg_temp.egal((select count(*)::int from public.factures_identite), v_n, 'S3 : aucune fiche de plus');
  perform pg_temp.egal((select numero from public.factures where id = f), 'F-129', 'S3 : le numéro affiché reste la correction');
  -- Retour à la valeur lue : la F-123 est maintenant prise par g : l'ancienne clé est gardée, sans erreur.
  r := public.revenir_valeur_lue(f, null, 'numero', null);
  perform pg_temp.egal((select numero from public.factures where id = f), 'F-123', 'S3 : le numéro lu est de nouveau affiché');
  perform pg_temp.egal(pg_temp.cle(f), 'F-129', 'S3 / G2 : la F-123 est déjà une autre facture : l''ancienne clé est gardée, sans erreur');
  -- (L'avertissement doublon_possible de 074 lit le DERNIER scan, ici le F-129 rattaché : il ne se déclenche pas dans ce cas précis ; voir la PR. S5 vérifie l'avertissement.)
end $$;
do $$
declare f uuid := pg_temp.fa('S3b', 'F-130'); r jsonb;
begin
  perform pg_temp.accepter(f, 'U1');
  r := public.corriger_champ(f, 'numero', 'F 131');
  perform pg_temp.egal(pg_temp.cle(f), 'F-131', 'S3 : clé normalisée comme à l''arrivée (cles_facture)');
  r := public.revenir_valeur_lue(f, null, 'numero', null);
  perform pg_temp.egal(pg_temp.cle(f), 'F-130', 'S3 : retour à la valeur lue : la clé revient');
  r := public.corriger_champ(f, 'numero', null);
  perform pg_temp.egal(pg_temp.cle(f), '-', 'S3 : numéro effacé : la fiche n''a plus de clé de numéro (jamais celle de l''analyse)');
  r := public.revenir_valeur_lue(f, null, 'numero', null);
  perform pg_temp.egal(pg_temp.cle(f), 'F-130', 'S3 : et elle revient');
end $$;
-- S3 (relecture Fable n° 15) : le scan affiché n'a pas de colonne numéro mais son analyse en a un : « remettre la valeur lue » rend la clé d'origine (celle de l'analyse), pas une clé vide.
do $$
declare f uuid; r jsonb;
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Un', null, current_date - 3, 100, 0, 100, jsonb_build_object('numero', 'F-260', 'fournisseur', jsonb_build_object('siren', pg_temp.sir(1)))) returning id into f;
  perform pg_temp.redevenir('porte', 'personne1@exemple.fr');
  perform pg_temp.devant('espace-a');
  perform pg_temp.accepter(f, 'U1');
  perform pg_temp.egal(pg_temp.cle(f), 'F-260', 'S3 : clé d''origine tirée de l''analyse');
  r := public.corriger_champ(f, 'numero', 'F-261');
  perform pg_temp.egal(pg_temp.cle(f), 'F-261', 'S3 : la clé suit la correction');
  r := public.revenir_valeur_lue(f, null, 'numero', null);
  perform pg_temp.egal(pg_temp.cle(f), 'F-260', 'S3 : retour à la valeur lue : la clé de l''analyse revient (jamais vide)');
end $$;

-- ------------------------------------------------------------------ S4 (G1) : une lecture arrivée APRÈS la décision ne change jamais la clé
do $$
declare f uuid := pg_temp.fa('S4', 'F-140');
begin
  perform pg_temp.accepter(f, 'U1');
end $$;
reset role;
do $$
declare v_f uuid := (select id from p143 where nom = 'espace-a/S4');
begin
  perform set_config('app.espace_id', 'espace-a', false);
  perform set_config('app.utilisateur', 'n8n', false);
  perform set_config('app.par_ou', '', false);
  -- Une lecture tardive (scan de plus, après la décision), avec un autre numéro : écrite directement, comme le ferait une ancienne lecture rattachée par son identifiant.
  insert into public.factures_scans (facture_id, source_nom, source_ref, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values (v_f, 'depot', gen_random_uuid()::text, 'Fournisseur Un', 'F-999', current_date, 100, 0, 100, jsonb_build_object('numero', 'F-999'));
end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('S4'); r jsonb;
begin
  perform pg_temp.egal((select numero from public.factures where id = f), 'F-140', 'S4 : le scan affiché reste celui d''avant la décision');
  perform pg_temp.egal(pg_temp.cle(f), 'F-140', 'S4 : la lecture tardive ne change pas la clé');
  r := public.corriger_champ(f, 'fournisseur', 'Fournisseur Un Nord');
  perform pg_temp.egal(pg_temp.cle(f), 'F-140', 'S4 : une correction d''un autre champ ne change pas la clé');
  r := public.corriger_champ(f, 'numero', 'F-141');
  perform pg_temp.egal(pg_temp.cle(f), 'F-141', 'S4 : numéro corrigé : la clé suit la correction');
  r := public.revenir_valeur_lue(f, null, 'numero', null);
  perform pg_temp.egal(pg_temp.cle(f) || '/' || (select numero from public.factures where id = f), 'F-140/F-140', 'S4 : retour : la clé est celle du numéro AFFICHÉ, jamais celle de la lecture tardive');
end $$;

-- ------------------------------------------------------------------ S5 (G2) : numéro corrigé vers celui d'une autre facture validée : enregistré, avertissement, clé gardée
do $$
declare f uuid := pg_temp.fa('S5-a', 'F-150'); g uuid := pg_temp.fa('S5-b', 'F-151'); r jsonb;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  perform pg_temp.accepter(g, 'U1', 'X');
  r := public.corriger_champ(g, 'numero', 'F-150');
  perform pg_temp.egal(r ->> 'ok', 'true', 'S5 : la correction est enregistrée (la personne a le dernier mot)');
  perform pg_temp.egal((select numero from public.factures where id = g), 'F-150', 'S5 : le numéro affiché est la correction');
  perform pg_temp.egal(pg_temp.cle(g), 'F-151', 'S5 : la fiche garde son ancienne clé');
  perform pg_temp.egal(pg_temp.a(r, 'doublon_possible'), true, 'S5 : avertissement doublon_possible');
  perform pg_temp.egal((r ->> 'autre_facture_id')::uuid, f, 'S5 : autre_facture_id = l''autre facture');
  perform pg_temp.egal((select count(*)::int from public.v_corrections_facture where facture_id = g and champ = 'numero' and en_vigueur), 1, 'S5 : la correction est dans l''historique');
end $$;

-- ------------------------------------------------------------------ S6 (G3 a) : SIREN corrigé sur une facture validée : le SIREN de la fiche ne change pas
do $$
declare f uuid := pg_temp.fa('S6', 'F-160'); r jsonb; v_avant text;
begin
  perform pg_temp.accepter(f, 'U1');
  v_avant := (select fournisseur_siren || '/' || fournisseur_id from public.factures_identite where id = f);
  r := public.corriger_champ(f, 'siren', pg_temp.sir(2));
  perform pg_temp.egal(r ->> 'ok', 'true', 'S6 : la correction est enregistrée');
  perform pg_temp.egal((select fournisseur_siren || '/' || fournisseur_id from public.factures_identite where id = f), v_avant, 'S6 : SIREN et fournisseur de la fiche inchangés');
  perform pg_temp.egal(pg_temp.a(r, 'fournisseur_non_recale'), true, 'S6 : avertissement fournisseur_non_recale');
end $$;

-- ------------------------------------------------------------------ S7 : facture rejetée : tout reste refusé ; facture validée : référence et unité d'une ligne refusées
do $$
declare f uuid := pg_temp.fa('S7-rej', 'F-170'); g uuid := pg_temp.fa('S7-val', 'F-171'); v_champ text; l uuid;
begin
  perform pg_temp.accepter(f, 'U1');
  perform public.rejeter_facture(f, 'erreur', 'Pas pour nous', null, 'acceptee', current_setting('app.utilisateur'));
  foreach v_champ in array array['fournisseur', 'siren', 'siret', 'numero', 'type_document'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, %L, %L)', f, v_champ, case v_champ when 'type_document' then 'avoir' else '123456789' end)),
      'facture_decidee_rouvrir', 'S7 : facture rejetée : ' || v_champ || ' refusé, mot pour mot');
  end loop;
  perform pg_temp.accepter(g, 'U1');
  l := (select id from public.lignes_facture_lues where facture_id = g and archive_le is null limit 1);
  -- Sans 144 : la référence et l'unité d'une ligne d'une facture validée restent refusées. Avec 144 : elles se corrigent (critères L1 à L6 du test 144).
  if to_regprocedure('public.corriger_ligne_sans_rouvrir()') is null then
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'facture_decidee_rouvrir', 'S7 : validée : référence d''une ligne refusée (sans 144)');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg')), 'facture_decidee_rouvrir', 'S7 : validée : unité d''une ligne refusée (sans 144)');
  else
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'ok', 'S7 : validée : référence d''une ligne corrigée (avec 144)');
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg')), 'ok', 'S7 : validée : unité d''une ligne corrigée (avec 144)');
  end if;
  -- Facture rejetée : la référence et l'unité d'une ligne restent refusées, avec ou sans 144.
  l := (select id from public.lignes_facture_lues where facture_id = f and archive_le is null limit 1);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_reference', 'AUTRE')), 'facture_decidee_rouvrir', 'S7 : rejetée : référence d''une ligne refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', l, 'ligne_unite', 'kg')), 'facture_decidee_rouvrir', 'S7 : rejetée : unité d''une ligne refusée');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('U2'), 'personne1@exemple.fr')),
    'facture_rejetee', 'S11 : facture rejetée : changer l''agence est refusé');
end $$;

-- ------------------------------------------------------------------ S8 : hors porte (vue factures, robot, n8n, table) : tout reste refusé comme avant
do $$
declare f uuid := pg_temp.fa('S8', 'F-180');
begin
  perform pg_temp.accepter(f, 'U1');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures set fournisseur = %L where id = %L', 'Autre', f)), 'facture_decidee_figee', 'S8 : vue factures : fournisseur refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures set type_document = %L where id = %L', 'avoir', f)), 'facture_decidee_figee', 'S8 : vue factures : type refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.factures_corrections (facture_id, champ, valeur) values (%L, %L, %L)', f, 'fournisseur', 'Autre')),
    'facture_decidee_figee', 'S8 : ajout direct d''une correction : refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set numero_normalise = %L where id = %L', 'AUTRE', f)), 'facture_decidee_figee', 'S8 : la clé ne change pas sans la marque');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set etablissement_id = %L where id = %L', pg_temp.id('U2'), f)), 'facture_decidee_figee', 'S8 : l''agence ne change pas sans la marque');
  -- La marque seule (sans passer par les fonctions) n'ouvre jamais le chantier.
  perform set_config('app.correction_validee', f::text, false);
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures_identite set chantier_id = %L where id = %L', pg_temp.id('Y'), f)), 'facture_decidee_figee', 'S8 : jamais le chantier par la marque');
  perform set_config('app.correction_validee', '', false);
  -- n8n (voie n8n) et robot.
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, %L, %L)', f, 'fournisseur', 'Autre')), 'voie_refusee', 'S8 : n8n ne corrige pas');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('U2'), 'n8n')), 'voie_refusee', 'S11 : n8n ne change pas l''agence');
  perform pg_temp.devant('espace-a');
  perform pg_temp.robot('n8n');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('U2'), 'n8n')), 'sqlstate:42501', 'S11 : le robot n''a pas le droit d''appeler la fonction');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.factures set fournisseur = %L where id = %L', 'Autre', f)), 'facture_decidee_figee', 'S8 : le robot ne corrige pas une facture validée');
  perform pg_temp.redevenir('porte', 'personne1@exemple.fr');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('U1'), 'S8 / S11 : rien n''a été écrit');
end $$;

-- ------------------------------------------------------------------ S9 : changer vers une agence du MÊME fournisseur
do $$
declare f uuid := pg_temp.fa('S9', 'F-190'); r jsonb; v_dec text; v_liens text; v_aff text; v_j int; j record;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  -- Une ligne partagée entre deux chantiers (forme du test 113).
  perform public.affecter_facture(f, 'ou', 'ligne', null, l.id, 1, 'partage', null, null,
    jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.id('X'), 'quantite', 6), jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.id('Y'), 'quantite', 4)),
    (select e.ordre from public.v_affectation_endroits e where e.facture_id = f and e.question = 'ou' and e.niveau = 'ligne' and e.ligne_id = l.id), null, current_setting('app.utilisateur'))
    from public.lignes_facture_lues l where l.facture_id = f and l.archive_le is null;
  v_dec := pg_temp.decision(f);
  v_liens := pg_temp.liens(f);
  v_aff := (select count(*) || '/' || coalesce(max(ordre), 0) from public.affectations_achats where facture_id = f);
  v_j := (select count(*) from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and action = 'modification');
  r := pg_temp.agence(f, 'U2');
  perform pg_temp.egal(r ->> 'ok', 'true', 'S9 : l''agence change');
  perform pg_temp.egal((r ->> 'fournisseur_change') || '/' || (r ->> 'lignes_rattachees') || '/' || (r ->> 'suivis_en_cours'), 'false/0/0', 'S9 : même fournisseur : aucun rattachement');
  perform pg_temp.egal((r ->> 'ancienne_agence_id')::uuid, pg_temp.id('U1'), 'S9 : ancienne agence rendue');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('U2'), 'S9 : nouvelle agence sur la fiche');
  perform pg_temp.egal(pg_temp.decision(f), v_dec, 'S9 : statut, date et auteur de la validation inchangés ; aucune décision écrite');
  perform pg_temp.egal(pg_temp.liens(f), v_liens, 'S9 : aucun lien d''article touché');
  perform pg_temp.egal((select chantier_id from public.factures_identite where id = f), pg_temp.id('X'), 'S9 : chantier intact');
  perform pg_temp.egal((select count(*) || '/' || coalesce(max(ordre), 0) from public.affectations_achats where facture_id = f), v_aff, 'S9 : affectations intactes');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and action = 'modification'), v_j + 1, 'S9 : une ligne de journal');
  select * into j from public.journal_modifications where table_nom = 'factures' and enregistrement_id = f and action = 'modification' order by id desc limit 1;
  perform pg_temp.egal(j.apres ->> 'quoi', 'changement d''agence', 'S9 : le journal dit « changement d''agence »');
  perform pg_temp.egal((j.avant ->> 'etablissement_id')::uuid || '>' || (j.apres ->> 'etablissement_id'), pg_temp.id('U1') || '>' || pg_temp.id('U2'), 'S9 : avant et après');
  perform pg_temp.egal(j.avant ->> 'agence' || ' > ' || (j.apres ->> 'agence'), 'Fournisseur Un · Agence Nord · Ville Un > Fournisseur Un · Agence Sud · Ville Un', 'S9 : libellés des agences');
  perform pg_temp.egal(j.qui || '/' || coalesce(j.par_ou, '-'), 'personne1@exemple.fr/ecran', 'S9 : qui et par où');
end $$;

-- ------------------------------------------------------------------ S10 : changer vers une agence d'un AUTRE fournisseur
do $$
declare f uuid := pg_temp.fa('S10', 'F-200'); r jsonb; v_ancien uuid; v_nouveau uuid;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  v_ancien := (select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = f and a.archive_le is null);
  r := pg_temp.agence(f, 'D1');
  perform pg_temp.egal((r ->> 'fournisseur_change') || '/' || (r ->> 'lignes_rattachees'), 'true/1', 'S10 : fournisseur changé, une ligne rattachée');
  perform pg_temp.egal((select fournisseur_id::text || '/' || fournisseur_siren from public.factures_identite where id = f), pg_temp.id('FD')::text || '/' || pg_temp.sir(2),
    'S10 : fournisseur et SIREN de la fiche = ceux du nouveau fournisseur');
  v_nouveau := (select a.article_fournisseur_id from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = f and a.archive_le is null);
  perform pg_temp.egal((select fournisseur_id from public.articles_fournisseur where id = v_nouveau), pg_temp.id('FD'), 'S10 : la ligne est liée à un article du nouveau fournisseur');
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id
                         where l.facture_id = f and a.article_fournisseur_id = v_ancien and a.archive_le is not null), 1, 'S10 : l''ancien lien est archivé, jamais effacé');
  perform pg_temp.egal(pg_temp.decision(f) like 'acceptee/%', true, 'S10 : toujours validée');
end $$;
-- S10 : suivis_en_cours compté (une décision « À négocier » en cours sur l'article de la ligne, forme du test 113), rien n'est supprimé.
do $$
declare f1 uuid := pg_temp.fa('S10-suivi-1', 'F-201', 1, null, 10, 60); f uuid := pg_temp.fa('S10-suivi', 'F-202', 1, null, 12, 10); r jsonb; v_art uuid; v_d date; v_p numeric; v_dec uuid;
begin
  perform pg_temp.accepter(f1, 'U1');
  perform pg_temp.accepter(f, 'U1');
  select a.article_fournisseur_id into v_art from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null where l.facture_id = f;
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = v_art;
  v_dec := public.decider_hausse(v_art, 'a_negocier', v_d, v_p, current_setting('app.utilisateur'));
  r := pg_temp.agence(f, 'D1');
  perform pg_temp.egal((r ->> 'suivis_en_cours')::int >= 1, true, 'S10 : suivis_en_cours compté (une décision en cours sur l''article de la ligne)');
  perform pg_temp.egal((select archive_le is null from public.decisions_hausses where id = v_dec), true, 'S10 : la décision en cours reste (rien n''est supprimé)');
end $$;

-- ------------------------------------------------------------------ S11 (G2, G3 b) : les refus nommés, rien n'est écrit
do $$
declare f uuid := pg_temp.fa('S11', 'F-210'); g uuid; h uuid; v_av text; x record;
begin
  perform pg_temp.accepter(f, 'U1', 'X');
  v_av := (select etablissement_id || '/' || fournisseur_id || '/' || fournisseur_siren || '/' || numero_normalise from public.factures_identite where id = f);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), null, 'personne1@exemple.fr')), 'agence_obligatoire', 'S11 : agence obligatoire');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('U2'), '  ')), 'qui_obligatoire', 'S11 : qui obligatoire');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', gen_random_uuid(), pg_temp.id('U1'), pg_temp.id('U2'), 'personne1@exemple.fr')), 'facture_introuvable', 'S11 : facture introuvable');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('U1'), 'personne1@exemple.fr')), 'meme_agence', 'S11 : même agence');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U2'), pg_temp.id('D1'), 'personne1@exemple.fr')), 'a_change', 'S11 : a_change');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, null, pg_temp.id('D1'), 'personne1@exemple.fr')), 'a_change', 'S11 : agence vue absente = a_change');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), gen_random_uuid(), 'personne1@exemple.fr')), 'agence_introuvable', 'S11 : agence introuvable');
  g := pg_temp.fa('S11-av', 'F-211');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', g, null, pg_temp.id('U2'), 'personne1@exemple.fr')), 'agence_pas_encore_validee', 'S11 : facture à valider');
  -- Agence désactivée.
  select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 3), pg_temp.sir(2), 'Fournisseur Deux', 'Agence Fermée', 'Ville Deux', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('D-fermee', x.agence_id);
  perform public.desactiver_agence(x.agence_id, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), x.agence_id, 'personne1@exemple.fr')), 'agence_inactive', 'S11 : agence désactivée');
  perform pg_temp.egal((select etablissement_id || '/' || fournisseur_id || '/' || fournisseur_siren || '/' || numero_normalise from public.factures_identite where id = f), v_av, 'S11 : rien n''est écrit');
  -- G2 : une autre facture du fournisseur Deux porte déjà ce numéro.
  h := pg_temp.fa('S11-doublon', 'F-210', 2);
  perform pg_temp.accepter(h, 'D1');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('D1'), 'personne1@exemple.fr')), 'doublon_meme_numero', 'S11 : doublon_meme_numero');
  perform pg_temp.egal((select etablissement_id || '/' || fournisseur_id || '/' || fournisseur_siren || '/' || numero_normalise from public.factures_identite where id = f), v_av, 'S11 : doublon : rien n''est écrit');
end $$;
-- Agence fusionnée : la cible est prise (même règle que la validation).
do $$
declare f uuid := pg_temp.fa('S11-fusion', 'F-212'); x record; r jsonb;
begin
  perform pg_temp.accepter(f, 'U1');
  select a.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.sir(2), 6), pg_temp.sir(2), 'Fournisseur Deux', 'Agence Ouest', 'Ville Deux', current_setting('app.utilisateur')) a;
  perform public.fusionner_agence(x.agence_id, pg_temp.id('D1'), current_setting('app.utilisateur'));
  r := public.changer_agence_facture(f, pg_temp.id('U1'), x.agence_id, current_setting('app.utilisateur'));
  perform pg_temp.egal((r ->> 'agence_id')::uuid, pg_temp.id('D1'), 'S11 : agence fusionnée : la cible est prise');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('D1'), 'S11 : la fiche porte l''agence cible');
end $$;
-- G3 b : IBAN déclaré faux pour un autre fournisseur.
do $$
declare f uuid := pg_temp.fa('S11-iban', 'F-213', 1, 'FR76 3000 6000 0112 3456 7890 189');
begin
  perform pg_temp.accepter(f, 'U1');
end $$;
reset role;
do $$
declare v_f uuid := (select id from p143 where nom = 'espace-a/S11-iban');
begin
  perform set_config('app.espace_id', 'espace-a', false);
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  insert into public.ibans_faux (fournisseur_id, siren, iban, reponse, declare_par)
  select fo.id, fo.siren, f.iban_normalise, 'IBAN d''un autre fournisseur', 'personne1@exemple.fr'
    from public.factures f, public.fournisseurs fo where f.id = v_f and f.iban_normalise is not null and fo.id = (select id from p143 where nom = 'espace-a/FU');
end $$;
set role porte;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.id('S11-iban');
begin
  perform pg_temp.egal((select count(*)::int from public.ibans_faux), 1, 'S11 : préparation : un IBAN déclaré faux');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, pg_temp.id('U1'), pg_temp.id('D1'), 'personne1@exemple.fr')),
    'iban_faux_ailleurs_non_confirme', 'S11 : IBAN déclaré faux pour un autre fournisseur : refusé');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('U1'), 'S11 : IBAN : rien n''est écrit');
  -- Vers une agence du même fournisseur que la déclaration : rien ne change pour l'IBAN, le changement passe.
  perform pg_temp.egal(public.changer_agence_facture(f, pg_temp.id('U1'), pg_temp.id('U2'), current_setting('app.utilisateur')) ->> 'ok', 'true', 'S11 : IBAN : agence du même fournisseur : permis');
end $$;
-- Décision prise seul (relecture Fable n° 10) : la validation de la facture portait DÉJÀ l'avertissement « iban-partage » rouge, accepté avec un motif par la personne :
-- le changement vers un autre fournisseur passe (l'humain a le dernier mot ; sinon la facture ne pourrait plus jamais changer d'agence).
do $$
declare f uuid := pg_temp.fa('S11-iban-accepte', 'F-214', 1, 'FR76 3000 6000 0112 3456 7890 189');
begin
  perform public.decider_facture(f, 'accepter', pg_temp.id('U1'), null, 'IBAN vérifié par téléphone avec le fournisseur',
    jsonb_build_array(jsonb_build_object('code', 'iban-partage', 'niveau', 'rouge', 'message', 'Cet IBAN est déclaré faux pour un autre fournisseur')), current_setting('app.utilisateur'));
  perform pg_temp.egal(public.changer_agence_facture(f, pg_temp.id('U1'), pg_temp.id('D1'), current_setting('app.utilisateur')) ->> 'ok', 'true',
    'S11 : IBAN : avertissement « iban-partage » déjà accepté à la validation : le changement passe');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = f), pg_temp.id('D1'), 'S11 : IBAN accepté : agence changée');
end $$;

-- ------------------------------------------------------------------ Cas vide : facture sans ligne ; donnée manquante : fournisseur sans SIREN
do $$
declare f uuid; r jsonb; x record;
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Un', 'F-220', current_date - 3, 100, 0, 100, jsonb_build_object('numero', 'F-220', 'fournisseur', jsonb_build_object('siren', pg_temp.sir(1)))) returning id into f;
  perform pg_temp.redevenir('porte', 'personne1@exemple.fr');
  perform pg_temp.devant('espace-a');
  perform pg_temp.accepter(f, 'U1');
  r := public.changer_agence_facture(f, pg_temp.id('U1'), pg_temp.id('D1'), current_setting('app.utilisateur'));
  perform pg_temp.egal((r ->> 'fournisseur_change') || '/' || (r ->> 'lignes_rattachees'), 'true/0', 'Cas vide : facture sans ligne : 0 ligne rattachée');
  -- Un AUTRE fournisseur sans SIREN connu (agence créée avec un nom seulement) : la fiche n'a plus de SIREN (jamais celui de l'ancien fournisseur), la réponse le dit.
  select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(null, null, 'Fournisseur Trois', 'Agence Trois', 'Ville Trois', current_setting('app.utilisateur')) a;
  r := public.changer_agence_facture(f, pg_temp.id('D1'), x.agence_id, current_setting('app.utilisateur'));
  perform pg_temp.egal((select fournisseur_id::text || '/' || coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = f), x.entreprise_id::text || '/vide',
    'Donnée manquante : autre fournisseur sans SIREN : la fiche n''a plus de SIREN (jamais celui de l''ancien)');
  perform pg_temp.egal(r -> 'avertissements', '["siren_inconnu"]'::jsonb, 'Donnée manquante : avertissement siren_inconnu');
end $$;

-- ------------------------------------------------------------------ S12 : les chiffres
do $$
declare f uuid := pg_temp.fa('S12', 'F-230'); g uuid := pg_temp.fa('S12-b', 'F-231'); v_eng text; v_prix text;
begin
  perform pg_temp.garder('Z', public.creer_chantier('Chantier 143 Z', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.accepter(f, 'U1', 'Z');
  v_eng := (select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.id('Z'));
  perform pg_temp.egal(v_eng, '100.00', 'S12 : préparation : 100 € engagés sur le chantier Z');
  v_prix := (select string_agg(x::text, '|') from public.v_td_prix_lignes x where x.facture_id = f);
  perform public.corriger_champ(f, 'fournisseur', 'Fournisseur Un SARL');
  perform pg_temp.egal((select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.id('Z')), v_eng, 'S12 : engagé identique après une correction du fournisseur');
  perform pg_temp.agence(f, 'U2');
  perform pg_temp.egal((select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.id('Z')), v_eng, 'S12 : engagé identique après un changement d''agence');
  perform pg_temp.egal((select string_agg(replace(x::text, 'Agence Sud', 'Agence Nord'), '|') from public.v_td_prix_lignes x where x.facture_id = f) is not null, true, 'S12 : la ligne compte toujours dans les prix');
  perform pg_temp.egal((select string_agg(x::text, '|') from public.v_td_prix_lignes x where x.facture_id = f) like '%Agence Sud%', true, 'S12 : la ligne de prix porte la nouvelle agence');
  perform pg_temp.egal((select string_agg(regexp_replace(x::text, '^\(([^,]*,){6}[^,]*,"Agence [A-Za-z]*"', ''), '|') from public.v_td_prix_lignes x where x.facture_id = f),
                       (select regexp_replace(v_prix, '^\(([^,]*,){6}[^,]*,"Agence [A-Za-z]*"', '')), 'S12 : prix, quantité, chantier et article identiques (même fournisseur)');
  perform pg_temp.agence(f, 'D1');
  perform pg_temp.egal((select coalesce(b.engage_ht, 0)::numeric(12,2)::text from public.v_budget_chantiers b where b.chantier_id = pg_temp.id('Z')), v_eng, 'S12 : engagé identique après un changement de fournisseur');
  perform pg_temp.egal((select count(*)::int from public.v_td_prix_lignes x where x.facture_id = f), 1, 'S12 : la ligne compte toujours dans les prix');
  perform pg_temp.egal((select bool_and(x.fournisseur = 'Fournisseur Deux') from public.v_td_prix_lignes x where x.facture_id = f), true, 'S12 : la ligne de prix porte le nouveau fournisseur');
end $$;

-- ------------------------------------------------------------------ S19 : la file des contrôles à refaire (migration 138), si elle existe
do $$
declare f uuid; v_n int;
begin
  if to_regclass('public.factures_controles_a_refaire') is null then
    raise warning 'S19 : sauté (la migration 138 n''est pas dans cette base)';
    return;
  end if;
  f := pg_temp.fa('S19', 'F-240');
  perform pg_temp.accepter(f, 'U1');
  execute 'select count(*) from public.factures_controles_a_refaire where facture_id = $1' into v_n using f;
  perform public.corriger_champ(f, 'fournisseur', 'Fournisseur Un Contrôle');
  perform public.changer_agence_facture(f, pg_temp.id('U1'), pg_temp.id('U2'), current_setting('app.utilisateur'));
  execute 'select count(*) from public.factures_controles_a_refaire where facture_id = $1' into v_n using f;
  perform pg_temp.egal(v_n >= 1, true, 'S19 : correction et changement d''agence demandent un re-contrôle');
end $$;

-- ------------------------------------------------------------------ Cloisonnement : un espace ne change pas l'agence d'une facture d'un autre espace
do $$
declare f uuid := pg_temp.id('S9');
begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.changer_agence_facture(%L, %L, %L, %L)', f, (select id from p143 where nom = 'espace-a/U2'), pg_temp.id('U1'), 'personne2@exemple.fr')),
    'facture_introuvable', 'S11 : une facture d''un autre espace est introuvable');
  perform pg_temp.devant('espace-a');
end $$;

-- ------------------------------------------------------------------ Droits : porte seulement
do $$
begin
  perform pg_temp.egal(has_function_privilege('porte', 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute'), true, 'Droits : porte peut changer l''agence');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute')
                       or has_function_privilege('indicateurs', 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute')
                       or has_function_privilege('robot_courrier', 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute')
                       or has_function_privilege('robot_lecture', 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)', 'execute'), false, 'Droits : aucun robot');
  perform pg_temp.egal((select prosecdef from pg_proc where oid = 'public.changer_agence_facture(uuid, uuid, uuid, text, uuid)'::regprocedure), false, 'Droits : pas de security definer');
end $$;

-- ------------------------------------------------------------------ Le retour arrière, puis la remise : chacun compté avant / après (identique : aucune ligne touchée)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\set d143 `mktemp -d`
\o :d143/avant.txt
\ir ../scripts/143-comptage.sql
\o
\ir ../scripts/143-revenir.sql
\o :d143/apres.txt
\ir ../scripts/143-comptage.sql
\o
\set ecart143 `diff -q :d143/avant.txt :d143/apres.txt >/dev/null 2>&1 && test -s :d143/avant.txt && echo identique || echo different`
select :'ecart143' = 'identique' as comptage143_ok \gset
\if :comptage143_ok
\else
do $$ begin raise exception '143-comptage : le retour arrière a changé des lignes (comptages différents)'; end $$;
\endif
set role porte;
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.fa('R1', 'F-250');
begin
  perform pg_temp.egal(to_regprocedure('public.changer_agence_facture(uuid, uuid, uuid, text, uuid)') is null, true, '143-revenir : la fonction de changement d''agence est retirée');
  perform pg_temp.accepter(f, 'U1');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_champ(%L, %L, %L)', f, 'fournisseur', 'Autre')), 'facture_decidee_rouvrir', '143-revenir : le verrou d''avant revient');
  perform pg_temp.egal((select etablissement_id from public.factures_identite where id = pg_temp.id('S9')), pg_temp.id('U2'), '143-revenir : les agences changées restent (aucune donnée touchée)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\o :d143/avant.txt
\ir ../scripts/143-comptage.sql
\o
\ir ../migrations/143_corriger_sans_rouvrir.sql
\ir aides.inc
\o :d143/apres.txt
\ir ../scripts/143-comptage.sql
\o
\set ecart143 `diff -q :d143/avant.txt :d143/apres.txt >/dev/null 2>&1 && test -s :d143/avant.txt && echo identique || echo different`
\set nettoyage143 `rm -f :d143/avant.txt :d143/apres.txt && rmdir :d143 && echo ok`
select :'ecart143' = 'identique' as comptage143_ok \gset
\if :comptage143_ok
\else
do $$ begin raise exception '143-comptage : la réinstallation a changé des lignes (comptages différents)'; end $$;
\endif
set role porte;
select pg_temp.devant('espace-a');
do $$
begin
  perform pg_temp.egal(public.corriger_champ(pg_temp.id('R1'), 'fournisseur', 'Autre') ->> 'ok', 'true', '143 rejouée après le retour arrière : tout revient');
end $$;
