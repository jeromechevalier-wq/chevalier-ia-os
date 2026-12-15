-- 84 : Trésorerie, PR 5 : l'écran « Sociétés » (fusion, lien fournisseur) et les dépenses qui reviennent (migration 084). Données INVENTÉES seulement (espaces espace-a et espace-c, personnes
-- alice@exemple.test dans la liste et bob@exemple.test hors liste, « Société A », montants ronds 100 €). Chaque message d'erreur commence par le numéro du critère (T-PR5.1…).
-- Les dates se fabriquent avec tresorerie_aujourdhui() (jamais current_date) : le test passe quel que soit le jour où on le lance.
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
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
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select public.tresorerie_aujourdhui() $$;
create or replace function pg_temp.horizon() returns date language sql as $$ select (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '3 month - 1 day')::date $$;
create or replace function pg_temp.nb_lignes(p_rep uuid) returns integer language sql as $$ select count(*)::int from public.tresorerie_lignes l where l.repetition_id = p_rep $$;
create or replace function pg_temp.nb_histo(p_action text) returns integer language sql as $$ select count(*)::int from public.tresorerie_historique h where h.action = p_action $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.ouvrir('espace-a', 'alice@exemple.test');
select pg_temp.ouvrir('espace-c', 'alice@exemple.test');
select pg_temp.entrer('espace-a', 'migration');
create temp table t84 (cle text primary key, id uuid);
grant select, insert, update on t84 to public;
-- Deux fournisseurs des Achats (SIREN inventés, clé de contrôle bonne) : le lien facultatif d'une société.
with f as (insert into public.fournisseurs (siren, nom) values (pg_temp.siren('7500001'), 'Fournisseur A') returning id) insert into t84 select 'four1', f.id from f;
with f as (insert into public.fournisseurs (siren, nom) values (pg_temp.siren('7500002'), 'Fournisseur B') returning id) insert into t84 select 'four2', f.id from f;

-- ------------------------------------------------------------------ T-PR5.1 : le lien facultatif vers un fournisseur des Achats
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare s1 uuid; s2 uuid; v jsonb;
begin
  s1 := pg_temp.id_de(public.tresorerie_creer_societe('Société A', 'fournisseur'));
  s2 := pg_temp.id_de(public.tresorerie_creer_societe('Société B', 'fournisseur'));
  insert into t84 values ('sa', s1), ('sb', s2);
  v := public.tresorerie_modifier_societe(s1, jsonb_build_object('fournisseur_id', (select id from t84 where cle = 'four1')));
  perform pg_temp.egal((select fournisseur_id from public.tresorerie_societes where id = s1), (select id from t84 where cle = 'four1'), 'T-PR5.1 : le lien est posé');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_societe(%L, jsonb_build_object(''fournisseur_id'', %L))', s2, (select id from t84 where cle = 'four1')), 'fournisseur_pris');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_societe(%L, jsonb_build_object(''fournisseur_id'', %L))', s2, gen_random_uuid()), 'fournisseur_introuvable');
  v := public.tresorerie_modifier_societe(s1, jsonb_build_object('fournisseur_id', null));
  perform pg_temp.egal((select fournisseur_id from public.tresorerie_societes where id = s1), null::uuid, 'T-PR5.1 : le lien se retire (null)');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_societe(%L, jsonb_build_object(''secret'', 1))', s1), 'champ_inconnu');
  v := public.tresorerie_modifier_societe(s1, jsonb_build_object('nom', 'Société A bis'));
  perform pg_temp.egal((select nom from public.tresorerie_societes where id = s1), 'Société A bis', 'T-PR5.1 : le renommage marche toujours');
  v := public.tresorerie_modifier_societe(s1, jsonb_build_object('nom', 'Société A'));
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.2 : réunir deux sociétés
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid; ab uuid; l1 uuid; l2 uuid; l3 uuid; rep uuid; v jsonb; h int;
begin
  ga := (select id from t84 where cle = 'sa'); ab := (select id from t84 where cle = 'sb');
  perform public.tresorerie_modifier_societe(ab, jsonb_build_object('salaires', true, 'fournisseur_id', (select id from t84 where cle = 'four2'), 'sens', 'client', 'famille', 'cotisations'));
  l1 := pg_temp.id_de(public.tresorerie_ajouter_ligne(ab, 'B-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 10, null, false));
  l2 := pg_temp.id_de(public.tresorerie_ajouter_ligne(ab, 'B-2', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 20, null, false));
  l3 := pg_temp.id_de(public.tresorerie_ajouter_ligne(ga, 'A-1', pg_temp.aujourdhui(), 100, false, pg_temp.aujourdhui() + 30, null, false));
  perform public.tresorerie_retirer_ligne(l2, 'essai');
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ab, 'mois', 15, 100, null, false));
  insert into t84 values ('l1', l1), ('l2', l2), ('l3', l3), ('rep_b', rep);
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', ga, ga), 'fusion_impossible');
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', ga, gen_random_uuid()), 'societe_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', gen_random_uuid(), ab), 'societe_introuvable');
  v := public.tresorerie_fusionner_societes(ga, ab);
  perform pg_temp.egal((v ->> 'lignes')::int, 2, 'T-PR5.2 : deux lignes déplacées (la retirée aussi)');
  perform pg_temp.egal((v ->> 'repetitions')::int, 1, 'T-PR5.2 : la dépense qui revient est déplacée');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where societe_id = ga), 3, 'T-PR5.2 : la société gardée a les trois lignes');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where societe_id = ab), 0, 'T-PR5.2 : l''absorbée n''a plus rien');
  perform pg_temp.egal((select societe_id from public.tresorerie_repetitions where id = rep), ga, 'T-PR5.2 : la répétition suit');
  perform pg_temp.egal((select archive_le is not null from public.tresorerie_societes where id = ab), true, 'T-PR5.2 : l''absorbée est archivée, pas supprimée');
  perform pg_temp.egal((select salaires from public.tresorerie_societes where id = ga), true, 'T-PR5.2 : la marque Salaires est gardée si l''une des deux l''avait');
  perform pg_temp.egal((select fournisseur_id from public.tresorerie_societes where id = ga), (select id from t84 where cle = 'four2'), 'T-PR5.2 : le lien fournisseur passe à la gardée qui n''en avait pas');
  perform pg_temp.egal((select sens from public.tresorerie_societes where id = ga), 'fournisseur', 'T-PR5.2 : la gardée garde son sens');
  perform pg_temp.egal((select jsonb_path_exists(v -> 'avertissements', '$[*] ? (@.code == "sens_different")')), true, 'T-PR5.2 : avertissement sens différent (ne bloque pas)');
  perform pg_temp.egal((select jsonb_path_exists(v -> 'avertissements', '$[*] ? (@.code == "famille_differente")')), true, 'T-PR5.2 : avertissement famille différente');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'fusionner_societes' and ligne_id = l1), 1, 'T-PR5.2 : chaque ligne déplacée a sa ligne d''historique');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique where action = 'fusionner_societes' and ligne_id is null and societe_id = ga), 1, 'T-PR5.2 : la fusion a sa ligne d''historique sur la société');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes where lower(nom) = 'société b' and archive_le is null), 0, 'T-PR5.2 : le nom de l''absorbée est libéré');
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', ga, ab), 'societe_introuvable');
  -- Après la fusion, l'ancien nom peut servir de nouveau et le fournisseur délié de l'absorbée n'est plus bloqué.
  perform public.tresorerie_creer_societe('Société B', 'fournisseur');
end $$;
reset role;

-- Une personne hors de la liste ne réunit rien, ni ne crée de lignes.
set role porte;
select pg_temp.devant('espace-a', 'bob@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', (select id from t84 where cle = 'sa'), gen_random_uuid()), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_generer_maintenant(%L)', (select id from t84 where cle = 'rep_b')), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''montant'', 5))', (select id from t84 where cle = 'rep_b')), 'acces_refuse');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.3 : la date d'après (un 29 à 31 absent vaut « dernier jour du mois »)
do $$
begin
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2026-01-31', 'mois', 31), date '2026-02-28', 'T-PR5.3 : 31 janvier + 1 mois = 28 février');
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2028-01-31', 'mois', 31), date '2028-02-29', 'T-PR5.3 : année bissextile');
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2026-02-28', 'mois', 31), date '2026-03-31', 'T-PR5.3 : le jour 31 revient en mars');
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2026-11-30', 'trimestre', 30), date '2027-02-28', 'T-PR5.3 : trimestre');
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2028-02-29', 'annee', 29), date '2029-02-28', 'T-PR5.3 : année, 29 février absent');
  perform pg_temp.egal(public.tresorerie_occurrence_suivante(date '2026-12-15', 'mois', 15), date '2027-01-15', 'T-PR5.3 : passage d''année');
end $$;

-- ------------------------------------------------------------------ T-PR5.4 : les lignes se créent à l'avance, une seule fois par date
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid; rep uuid; v jsonb; n int; r record;
begin
  ga := (select id from t84 where cle = 'sa');
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 31, 100, 'prelevement', false));
  insert into t84 values ('rep_m', rep);
  perform pg_temp.egal(pg_temp.nb_lignes(rep), 0, 'T-PR5.4 : la création de la répétition seule ne crée aucune ligne');
  v := public.tresorerie_generer_maintenant(rep);
  n := (v ->> 'creees')::int;
  perform pg_temp.egal(n >= 2 and n <= 3, true, 'T-PR5.4 : le mois en cours et les deux suivants (2 ou 3 lignes)');
  perform pg_temp.egal(pg_temp.nb_lignes(rep), n, 'T-PR5.4 : autant de lignes que dit la réponse');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.repetition_id = rep and l.origine = 'repetition' and l.a_confirmer and l.montant_ttc = 100 and l.societe_id = ga), n,
    'T-PR5.4 : origine répétition, montant à confirmer, société et montant recopiés');
  perform pg_temp.egal((select count(distinct e.date_saisie)::int from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = rep), n, 'T-PR5.4 : une date par ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id
                         where l.repetition_id = rep and e.rang = 1 and e.moyen = 'prelevement'
                           and e.date_saisie = (date_trunc('month', e.date_saisie::timestamp) + interval '1 month - 1 day')::date), n, 'T-PR5.4 : le jour 31 devient le dernier jour de chaque mois, moyen recopié');
  perform pg_temp.egal((select min(e.date_saisie) >= pg_temp.aujourdhui() from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = rep), true, 'T-PR5.4 : jamais de ligne dans le passé');
  perform pg_temp.egal((select max(e.date_saisie) <= pg_temp.horizon() from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = rep), true, 'T-PR5.4 : pas au-delà du 2e mois suivant');
  perform pg_temp.egal((select prochaine_le > pg_temp.horizon() from public.tresorerie_repetitions where id = rep), true, 'T-PR5.4 : la prochaine date avance au-delà de l''horizon');
  perform pg_temp.egal(pg_temp.nb_histo('generer_ligne'), n, 'T-PR5.4 : chaque ligne créée a son historique');
  v := public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((v ->> 'creees')::int, 0, 'T-PR5.4 : un second appel ne crée rien (jamais deux fois la même date)');
  perform pg_temp.egal(pg_temp.nb_lignes(rep), n, 'T-PR5.4 : le nombre de lignes n''a pas bougé');
  -- Une ligne retirée ne ressuscite pas.
  select l.id into r from public.tresorerie_lignes l where l.repetition_id = rep order by l.id limit 1;
  perform public.tresorerie_retirer_ligne(r.id, 'essai');
  v := public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((v ->> 'creees')::int, 0, 'T-PR5.4 : une ligne retirée n''est pas recréée');
  perform pg_temp.doit_echouer(format('select public.tresorerie_generer_maintenant(%L)', gen_random_uuid()), 'repetition_introuvable');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.5 : le montant copié de la ligne d'avant, et celui de la fiche
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid; rep uuid; l1 uuid; v jsonb; n int;
begin
  ga := (select id from t84 where cle = 'sa');
  -- Copie de la ligne d'avant : on crée UNE ligne, on corrige son montant, puis la suite copie ce montant corrigé.
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 10, 100, null, false));
  perform public.tresorerie_entrer();
  perform pg_temp.egal(public.tresorerie_generer_interne(rep, 1), 1, 'T-PR5.5 : une seule ligne pour commencer (limite)');
  perform public.tresorerie_sortir();
  select l.id into l1 from public.tresorerie_lignes l where l.repetition_id = rep;
  perform public.tresorerie_corriger_ligne(l1, jsonb_build_object('montant_ttc', 150.00));
  v := public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.repetition_id = rep and l.montant_ttc = 150), (v ->> 'creees')::int + 1, 'T-PR5.5 : la suite copie le montant de la ligne d''avant (150)');
  -- Le montant posé sur la fiche sert à la PROCHAINE ligne seulement.
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 12, 100, null, false));
  v := public.tresorerie_modifier_repetition(rep, jsonb_build_object('montant', 120));
  perform pg_temp.egal((select montant from public.tresorerie_repetitions where id = rep), 120::numeric, 'T-PR5.5 : le montant de la fiche change');
  perform pg_temp.egal((select montant_prochain from public.tresorerie_repetitions where id = rep), 120::numeric, 'T-PR5.5 : et il est noté pour la prochaine ligne');
  v := public.tresorerie_generer_maintenant(rep);
  n := (v ->> 'creees')::int;
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.repetition_id = rep and l.montant_ttc = 120), n, 'T-PR5.5 : toutes les lignes créées ensuite valent 120');
  perform pg_temp.egal((select montant_prochain from public.tresorerie_repetitions where id = rep), null::numeric, 'T-PR5.5 : la note s''efface une fois servie');
  perform pg_temp.egal(pg_temp.nb_histo('modifier_repetition') >= 1, true, 'T-PR5.5 : la modification est tracée');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.6 : modifier, arrêter
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid; rep uuid; avant date; v jsonb;
begin
  ga := (select id from t84 where cle = 'sa');
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 3, 100, null, false));
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, ''{}''::jsonb)', rep), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''societe_id'', %L))', rep, ga), 'champ_inconnu');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''montant'', 0))', rep), 'montant_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''jour'', 32))', rep), 'jour_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''periodicite'', ''semaine''))', rep), 'periodicite_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''moyen'', ''bitcoin''))', rep), 'moyen_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''montant'', 5))', gen_random_uuid()), 'repetition_introuvable');
  v := public.tresorerie_modifier_repetition(rep, jsonb_build_object('jour', 20, 'moyen', 'virement', 'avoir', true));
  perform pg_temp.egal((select jour from public.tresorerie_repetitions where id = rep), 20, 'T-PR5.6 : le jour change');
  perform pg_temp.egal((select extract(day from prochaine_le)::int from public.tresorerie_repetitions where id = rep), 20, 'T-PR5.6 : la prochaine date suit le nouveau jour');
  perform pg_temp.egal((select prochaine_le >= pg_temp.aujourdhui() from public.tresorerie_repetitions where id = rep), true, 'T-PR5.6 : jamais une prochaine date passée');
  perform pg_temp.egal((select avoir and moyen = 'virement' from public.tresorerie_repetitions where id = rep), true, 'T-PR5.6 : moyen et avoir changent');
  v := public.tresorerie_modifier_repetition(rep, jsonb_build_object('moyen', null));
  perform pg_temp.egal((select moyen from public.tresorerie_repetitions where id = rep), null::text, 'T-PR5.6 : le moyen se vide (null)');
  v := public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.repetition_id = rep and l.avoir), (v ->> 'creees')::int, 'T-PR5.6 : un avoir qui revient crée des lignes d''avoir');
  perform public.tresorerie_arreter_repetition(rep);
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_repetition(%L, jsonb_build_object(''montant'', 5))', rep), 'repetition_arretee');
  perform pg_temp.egal((public.tresorerie_generer_maintenant(rep) ->> 'creees')::int, 0, 'T-PR5.6 : une dépense arrêtée ne crée plus rien');
  perform pg_temp.egal(pg_temp.nb_histo('arreter_repetition') >= 1, true, 'T-PR5.6 : l''arrêt est tracé');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.7 : « + Facture » qui revient : la ligne est déjà là, la répétition en part (jamais de doublon)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid; l uuid; v jsonb; rep uuid; n int; d0 date;
begin
  ga := (select id from t84 where cle = 'sa');
  d0 := pg_temp.aujourdhui() + 5;
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(ga, 'LOY-1', pg_temp.aujourdhui(), 100, false, d0, 'virement', false));
  v := public.tresorerie_creer_repetition_depuis_ligne(l, 'mois');
  rep := (v ->> 'id')::uuid;
  n := (v ->> 'creees')::int;
  perform pg_temp.egal((select repetition_id from public.tresorerie_lignes where id = l), rep, 'T-PR5.7 : la ligne est rattachée à la répétition');
  perform pg_temp.egal((select extract(day from d0)::int = jour and montant = 100 and moyen = 'virement' from public.tresorerie_repetitions where id = rep), true, 'T-PR5.7 : jour, montant et moyen viennent de la ligne');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l2 join public.tresorerie_echeances e on e.ligne_id = l2.id where l2.repetition_id = rep and e.date_saisie = d0), 1, 'T-PR5.7 : une seule ligne à la date saisie (pas de doublon)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where repetition_id = rep), n + 1, 'T-PR5.7 : la ligne saisie plus les lignes créées à l''avance');
  perform pg_temp.egal((select a_confirmer from public.tresorerie_lignes where id = l), false, 'T-PR5.7 : la ligne saisie n''est pas « à confirmer »');
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition_depuis_ligne(%L, ''semaine'')', l), 'periodicite_invalide');
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition_depuis_ligne(%L, ''mois'')', gen_random_uuid()), 'ligne_introuvable');
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(ga, 'SANS-DATE', null, 100, false, null, null, false));
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition_depuis_ligne(%L, ''mois'')', l), 'date_obligatoire');
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(ga, 'PASSEE', pg_temp.aujourdhui() - 100, 100, false, pg_temp.aujourdhui() - 100, null, false));
  v := public.tresorerie_creer_repetition_depuis_ligne(l, 'mois');
  perform pg_temp.egal((select min(e.date_saisie) from public.tresorerie_lignes l2 join public.tresorerie_echeances e on e.ligne_id = l2.id where l2.repetition_id = (v ->> 'id')::uuid and l2.id <> l) >= pg_temp.aujourdhui(), true,
    'T-PR5.7 : une échéance saisie ancienne ne fabrique pas de retard : les lignes créées partent d''aujourd''hui');
end $$;
reset role;

-- ------------------------------------------------------------------ T-PR5.8 : la routine crée les lignes, bornée par la base
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare rep uuid;
begin
  rep := pg_temp.id_de(public.tresorerie_creer_repetition((select id from t84 where cle = 'sa'), 'mois', 8, 200, null, false));
  insert into t84 values ('rep_routine', rep);
end $$;
select pg_temp.routine('espace-a');
do $$
declare rep uuid; v jsonb; n int; liste int;
begin
  rep := (select id from t84 where cle = 'rep_routine');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_generer(null, null, 500) where cible_id = rep), 1, 'T-PR5.8 : la répétition à jour de ses lignes figure dans la liste de la routine');
  v := public.tresorerie_pont_generer(rep);
  n := (v ->> 'creees')::int;
  perform pg_temp.egal((v ->> 'fait')::boolean, true, 'T-PR5.8 : la routine crée des lignes');
  perform pg_temp.egal(n >= 2 and n <= 3, true, 'T-PR5.8 : 2 ou 3 lignes');
  perform pg_temp.egal((public.tresorerie_pont_generer(rep) ->> 'fait')::boolean, false, 'T-PR5.8 : un second passage ne fait rien');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_pont_a_generer(null, null, 500) where cible_id = rep), 0, 'T-PR5.8 : plus dans la liste ensuite');
end $$;
reset role;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare rep uuid := (select id from t84 where cle = 'rep_routine'); n int;
begin
  n := pg_temp.nb_lignes(rep);
  perform pg_temp.egal(n >= 2 and n <= 3, true, 'T-PR5.8 : les lignes créées par la routine sont lues par l''écran');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_historique h where h.repetition_id = rep and h.action = 'generer_ligne' and h.qui = 'robot:routine' and h.par_ou = 'robot:routine'), n,
    'T-PR5.8 : l''historique dit « robot:routine » et la voie');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes l where l.repetition_id = rep and l.origine = 'repetition' and l.a_confirmer and l.montant_ttc = 200 and l.cree_par = 'robot:routine'), n, 'T-PR5.8 : lignes de répétition, à confirmer, montant recopié, écrites par la routine');
end $$;
reset role;
set role porte;
select pg_temp.routine('espace-a');
-- Les bornes : la routine n'écrit rien d'autre (société, répétition neuve ou changée, ligne « à confirmer » fausse, ligne saisie). Les drapeaux du pont sont posés comme le fait tresorerie_entrer_pont().
do $$
declare v_rep uuid := (select id from t84 where cle = 'rep_routine'); v_soc uuid := (select id from t84 where cle = 'sa'); n bigint;
begin
  perform public.tresorerie_entrer_pont();
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions where id = v_rep), 1, 'T-PR5.8 : la routine voit les dépenses qui reviennent (c''est son travail)');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_societes), 0, 'T-PR5.8 : mais aucune société');
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant) values (%L, ''mois'', 5, 100)', v_soc), 'pont_borne');
  perform pg_temp.doit_echouer(format('update public.tresorerie_repetitions set montant = 999 where id = %L', v_rep), 'pont_borne');
  perform pg_temp.doit_echouer(format('update public.tresorerie_repetitions set arretee_le = now() where id = %L', v_rep), 'pont_borne');
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (societe_id, montant_ttc, origine, repetition_id, a_confirmer) values (%L, 100, ''repetition'', %L, false)', v_soc, v_rep), 'pont_borne');
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (societe_id, montant_ttc, origine, repetition_id, a_confirmer, urgent) values (%L, 100, ''repetition'', %L, true, true)', v_soc, v_rep), 'pont_borne');
  perform pg_temp.doit_echouer(format('insert into public.tresorerie_lignes (societe_id, montant_ttc, origine, numero) values (%L, 100, ''saisie'', ''X'')', v_soc), null);
  perform pg_temp.doit_echouer('insert into public.tresorerie_societes (nom, sens) values (''Pirate'', ''client'')', null);
  update public.tresorerie_societes set nom = 'Pirate';
  get diagnostics n = row_count;
  perform pg_temp.egal(n, 0::bigint, 'T-PR5.8 : une société ne se modifie pas par la routine (aucune ligne touchée)');
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', v_soc, gen_random_uuid()), 'acces_refuse');
  perform pg_temp.doit_echouer(format('select public.tresorerie_generer_maintenant(%L)', v_rep), 'acces_refuse');
  perform public.tresorerie_sortir();
end $$;
reset role;

-- Hors du pont : un autre espace ne voit ni ne crée rien (cloisonnement).
set role porte;
select pg_temp.devant('espace-c', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_repetitions), 0, 'T-PR5.9 : l''espace c ne voit aucune dépense qui revient de l''espace a');
  perform pg_temp.doit_echouer(format('select public.tresorerie_generer_maintenant(%L)', (select id from t84 where cle = 'rep_routine')), 'repetition_introuvable');
  perform pg_temp.doit_echouer(format('select public.tresorerie_fusionner_societes(%L, %L)', (select id from t84 where cle = 'sa'), gen_random_uuid()), 'societe_introuvable');
end $$;
reset role;

-- ------------------------------------------------------------------ Relecture de la PR 5 : rythme changé, montant d'avant, ligne déjà rattachée, fournisseur pris, reprise
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare ga uuid := (select id from t84 where cle = 'sa'); l uuid; v jsonb; rep uuid; d0 date := pg_temp.aujourdhui() + 5; dmax date; n int;
begin
  -- 1. année -> mois : la prochaine date repart de la DERNIÈRE échéance créée (jamais de trou ni de doublon)
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(ga, 'AN-1', pg_temp.aujourdhui(), 100, false, d0, null, false));
  v := public.tresorerie_creer_repetition_depuis_ligne(l, 'annee');
  rep := (v ->> 'id')::uuid;
  perform public.tresorerie_modifier_repetition(rep, '{"periodicite":"mois"}'::jsonb);
  dmax := (select max(e.date_saisie) from public.tresorerie_lignes x join public.tresorerie_echeances e on e.ligne_id = x.id where x.repetition_id = rep);
  perform pg_temp.egal((select prochaine_le from public.tresorerie_repetitions where id = rep), public.tresorerie_occurrence_suivante(dmax, 'mois', extract(day from d0)::int),
    'T-PR5.20 : année -> mois : la prochaine date suit la dernière échéance créée');
  perform public.tresorerie_generer_maintenant(rep);
  perform pg_temp.egal((select count(*)::int from (select e.date_saisie from public.tresorerie_lignes x join public.tresorerie_echeances e on e.ligne_id = x.id where x.repetition_id = rep group by 1 having count(*) > 1) z), 0,
    'T-PR5.20 : année -> mois : aucune date en double');
  -- mois -> trimestre
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 11, 100, null, false));
  perform public.tresorerie_generer_maintenant(rep);
  dmax := (select max(e.date_saisie) from public.tresorerie_lignes x join public.tresorerie_echeances e on e.ligne_id = x.id where x.repetition_id = rep);
  perform public.tresorerie_modifier_repetition(rep, '{"periodicite":"trimestre"}'::jsonb);
  perform pg_temp.egal((select prochaine_le from public.tresorerie_repetitions where id = rep), public.tresorerie_occurrence_suivante(dmax, 'trimestre', 11),
    'T-PR5.21 : mois -> trimestre : la prochaine date est un trimestre après la dernière échéance');
  perform pg_temp.egal((select prochaine_le > dmax from public.tresorerie_repetitions where id = rep), true, 'T-PR5.21 : et elle vient après');
  -- 7. une ligne déjà rattachée, ou qui n'est pas une saisie, ne devient pas une seconde dépense
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition_depuis_ligne(%L, ''mois'')', l), 'repetition_existe');
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_repetition_depuis_ligne(%L, ''mois'')',
    (select x.id from public.tresorerie_lignes x where x.origine = 'repetition' limit 1)), 'repetition_existe');
end $$;
-- 2. le montant de la ligne d'avant : la DATE d'échéance ordonne, pas l'instant de création (trois lignes naissent d'un coup)
do $$
declare ga uuid := (select id from t84 where cle = 'sa'); rep uuid; ids uuid[]; i int;
begin
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(ga, 'mois', 12, 100, null, false));
  perform public.tresorerie_generer_maintenant(rep);
  ids := array(select x.id from public.tresorerie_lignes x join public.tresorerie_echeances e on e.ligne_id = x.id where x.repetition_id = rep order by e.date_saisie);
  perform pg_temp.egal(coalesce(array_length(ids, 1), 0) >= 2, true, 'T-PR5.22 : plusieurs lignes créées d''un coup');
  perform public.tresorerie_corriger_ligne(ids[1], '{"montant_ttc": 100}'::jsonb);
  perform public.tresorerie_corriger_ligne(ids[2], '{"montant_ttc": 999}'::jsonb);
  perform public.tresorerie_corriger_ligne(ids[array_length(ids, 1)], '{"montant_ttc": 300}'::jsonb);
  insert into t84 values ('rep_montant', rep);
  for i in 1..array_length(ids, 1) loop insert into t84 values ('old_' || i, ids[i]); end loop;
end $$;
reset role;
-- le temps recule de 3 mois pour cette dépense (propriétaire de la base) : la routine doit recréer les lignes d'avant en copiant la DERNIÈRE par date (300), jamais l'une des deux autres.
-- Comme sur Cloud SQL, le compte d'administration n'est pas superutilisateur : la sécurité par ligne FORCÉE des tables de trésorerie ne lui montre rien (seule la porte y entre),
-- et ces « update » ne touchaient aucune ligne (T-PR5.22 échouait en --comme-cloudsql). Le propriétaire lève donc le forçage le temps de cette seule préparation, DANS UNE
-- transaction qui le remet avant de rendre la main, et la préparation est vérifiée (lignes réellement reculées).
select pg_temp.entrer('espace-a', 'migration');
do $$ begin
  perform pg_temp.egal((select bool_and(c.relforcerowsecurity) from pg_class c where c.oid in ('public.tresorerie_echeances'::regclass, 'public.tresorerie_repetitions'::regclass, 'public.tresorerie_lignes'::regclass)),
    true, 'préparation T-PR5.22 : la sécurité par ligne de ces trois tables est forcée avant la préparation');
end $$;
begin;
alter table public.tresorerie_echeances no force row level security;
alter table public.tresorerie_repetitions no force row level security;
alter table public.tresorerie_lignes no force row level security;
select set_config('app.tresorerie_porte', '1', false);
do $$
declare n_e int; n_r int; rep uuid := (select id from t84 where cle = 'rep_montant');
begin
  update public.tresorerie_echeances e set date_saisie = (e.date_saisie - interval '3 month')::date
   where e.ligne_id in (select x.id from public.tresorerie_lignes x where x.repetition_id = rep);
  get diagnostics n_e = row_count;
  update public.tresorerie_repetitions set prochaine_le = (prochaine_le - interval '3 month')::date where id = rep;
  get diagnostics n_r = row_count;
  perform pg_temp.egal(n_e >= 2, true, 'préparation T-PR5.22 : les échéances de la dépense ont reculé de 3 mois');
  perform pg_temp.egal(n_r, 1, 'préparation T-PR5.22 : la dépense qui revient a reculé de 3 mois');
end $$;
select set_config('app.tresorerie_porte', '', false);
alter table public.tresorerie_echeances force row level security;
alter table public.tresorerie_repetitions force row level security;
alter table public.tresorerie_lignes force row level security;
commit;
do $$ begin
  perform pg_temp.egal((select bool_and(c.relforcerowsecurity) from pg_class c where c.oid in ('public.tresorerie_echeances'::regclass, 'public.tresorerie_repetitions'::regclass, 'public.tresorerie_lignes'::regclass)),
    true, 'préparation T-PR5.22 : la sécurité par ligne forcée est remise');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare rep uuid := (select id from t84 where cle = 'rep_montant'); n int;
begin
  n := (public.tresorerie_generer_maintenant(rep) ->> 'creees')::int;
  perform pg_temp.egal(n >= 2, true, 'T-PR5.22 : les lignes d''avant sont recréées');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes x where x.repetition_id = rep and x.montant_ttc <> 300 and x.id not in (select id from t84 where cle like 'old\_%')), 0,
    'T-PR5.22 : chaque nouvelle ligne copie le montant de la dernière ligne PAR DATE (300), pas celui d''une ligne du milieu');
end $$;
-- 9. un fournisseur déjà relié : « fournisseur_pris », pas « societe_existe »
do $$
declare f uuid := (select id from t84 where cle = 'four1'); s1 uuid; s2 uuid;
begin
  s1 := pg_temp.id_de(public.tresorerie_creer_societe('Société F1', 'fournisseur', 'normal', false, f));
  perform pg_temp.doit_echouer(format('select public.tresorerie_creer_societe(''Société F2'', ''fournisseur'', ''normal'', false, %L)', f), 'fournisseur_pris');
  s2 := pg_temp.id_de(public.tresorerie_creer_societe('Société F3', 'fournisseur'));
  perform pg_temp.doit_echouer(format('select public.tresorerie_modifier_societe(%L, jsonb_build_object(''fournisseur_id'', %L))', s2, f), 'fournisseur_pris');
  -- 8. deux sociétés reliées chacune à un fournisseur : l'avertissement le dit
  s2 := (select x.id from public.tresorerie_societes x where x.fournisseur_id = (select id from t84 where cle = 'four2') and x.archive_le is null);
  perform pg_temp.egal(s2 is not null, true, 'T-PR5.23 : (préparation) une société est déjà reliée au second fournisseur');
  perform pg_temp.egal((public.tresorerie_fusionner_societes(s2, s1) -> 'avertissements') @> '[{"code":"fournisseur_delie"}]'::jsonb, true, 'T-PR5.23 : la fusion dit que le fournisseur de l''autre est délié');
end $$;
-- 3. la reprise : une dépense créée par la PR 4 (sans ligne rattachée) retrouve sa ligne saisie ; rejouable
do $$
declare s uuid; l uuid; rep uuid; d date := pg_temp.aujourdhui() - 20;
begin
  s := pg_temp.id_de(public.tresorerie_creer_societe('Société R', 'fournisseur'));
  l := pg_temp.id_de(public.tresorerie_ajouter_ligne(s, 'R-1', d, 700, false, d, null, false));
  rep := pg_temp.id_de(public.tresorerie_creer_repetition(s, 'mois', extract(day from d)::int, 700, null, false));
  insert into t84 values ('r_ligne', l), ('r_rep', rep);
  perform pg_temp.egal((select repetition_id from public.tresorerie_lignes where id = l), null, 'T-PR5.24 : (avant) la ligne n''est pas rattachée');
end $$;
reset role;
-- La migration est jouée par le compte d'administration (comme à l'installation) ; ses effets se LISENT par la porte (voie écran) : sur Cloud SQL, le compte d'administration
-- n'est pas superutilisateur et la sécurité par ligne forcée de la trésorerie ne lui montre aucune ligne (une lecture par lui trouverait NULL même si la reprise avait marché).
-- C'est pourquoi la reprise 7 bis de 084 ne faisait RIEN sur Cloud SQL : 102 la rejoue en levant le « forcé » le temps d'un bloc. 084 PUIS 102, comme à l'installation
-- (en mode --comme-cloudsql, 084 seule ne rattache rien : c'est 102 qui le fait).
\ir ../migrations/084_tresorerie_societes_repetitions.sql
\ir ../migrations/102_tresorerie_reprise_repetitions.sql
do $$
begin
  if exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace
              and c.relname in ('tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances') and not (c.relrowsecurity and c.relforcerowsecurity)) then
    raise exception 'T-PR5.24 : après 102, la sécurité par ligne n''est plus forcée sur l''une des trois tables';
  end if;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare l uuid := (select id from t84 where cle = 'r_ligne'); rep uuid := (select id from t84 where cle = 'r_rep'); p date;
begin
  perform pg_temp.egal((select repetition_id from public.tresorerie_lignes where id = l), rep, 'T-PR5.24 : la reprise rattache la ligne saisie de même société, montant et jour');
  p := (select prochaine_le from public.tresorerie_repetitions where id = rep);
  perform pg_temp.egal(p >= pg_temp.aujourdhui(), true, 'T-PR5.24 : la prochaine date n''est pas dans le passé');
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where repetition_id = rep), 1, 'T-PR5.24 : aucune autre ligne n''est créée par la reprise');
end $$;
reset role;
\ir ../migrations/084_tresorerie_societes_repetitions.sql
\ir ../migrations/102_tresorerie_reprise_repetitions.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.tresorerie_lignes where repetition_id = (select id from t84 where cle = 'r_rep')), 1, 'T-PR5.24 : rejouées (084 puis 102), la reprise ne change rien');
end $$;
reset role;
