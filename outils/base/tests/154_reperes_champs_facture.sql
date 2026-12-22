-- 154 : les cadres de la DATE et des TOTAUX (migration 154 : « date », « total_ht », « total_tva », « total_ttc » dans la liste fermée des repères). Données INVENTÉES seulement (« Fournisseur 1 », références et montants inventés).
-- Le test REJOUE sa migration en tête (les tests 133 et 153 laissent la liste plus courte ; ici, ce rejeu prouve qu'il est sans effet).
--   154.1  la liste a neuf valeurs, les cinq d'avant gardées ; droits d'exécution comme en 127, 133 et 153 ; la contrainte de 127 est validée ; rien d'autre n'a changé (règle, fonctions) ;
--   154.2  SOUS robot_lecture (voie robot:lecture) : les neuf natures rangées en un appel sous la même ligne lue ; identique : ignoré ; différent : l'ancien archivé ; une nature inconnue fait
--          refuser l'appel ;
--   154.3  SOUS porte (voie écran) : le rattrapage d'une facture reçoit la date et le total qui manquent, rien d'autre n'est refait ;
--   154.4  n8n (robot_reflets) reste refusé ;
--   154.5  153 rejouée seule (piège du rejeu) : la liste revient à cinq valeurs, aucun repère retiré ; une nature neuve fait refuser TOUT l'appel ; 154 rejouée (deux fois) : tout est revenu.
--   154.6  127 rejouée sur une base qui a des cadres de date et de totaux, puis 154 DIRECTEMENT (sans 133 ni 153) : liste à neuf valeurs, contrainte validée, aucun repère perdu.
\ir aides.inc
\ir ../migrations/154_reperes_champs_facture.sql

-- ------------------------------------------------------------------ Mise en place : une facture dans espace-a, quatre lignes lues (un bon : lignes 1 à 3, la ligne 3 sur la page 2 ; la ligne 4 hors bon)
create temp table fix_154 (cle text primary key, scan uuid, fiche uuid);
grant select, insert on fix_154 to public;
create or replace function pg_temp.fiche_154(p_espace text, p_cle text) returns void language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_id uuid; v_f uuid; v_nouveau uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_id, v_f;
  reset role;
  perform pg_temp.entrer(p_espace, 'robot:lecture');
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur 1', 'FA-154-' || p_cle, '2032-03-01', 100, 20, 120, 'facture', '{"fournisseur":{"nom":"Fournisseur 1"}}'::jsonb
    from public.factures_scans where id = v_id returning id into v_nouveau;
  perform public.remplacer_lignes_facture(v_f, '[{"reference_fournisseur":null,"designation":"Produit inventé","quantite":5,"montant_ht":50},{"reference_fournisseur":null,"designation":"Attente inventée","quantite":1,"montant_ht":20},{"reference_fournisseur":null,"designation":"Pompe inventée","quantite":1,"montant_ht":25},{"reference_fournisseur":null,"designation":"Frais inventés","quantite":null,"montant_ht":5}]'::jsonb, 'robot:lecture');
  reset role;
  insert into fix_154 values (p_cle, v_nouveau, v_f);
end $$;
select pg_temp.fiche_154('espace-a', 'a1');
select pg_temp.fiche_154('espace-a', 'a2');
select set_config('app.par_ou', '', false);
select public.preparer_espace('espace-a');
create temp table essai_154 as select (select fiche from fix_154 where cle = 'a1') as f1, (select fiche from fix_154 where cle = 'a2') as f2;
grant select on essai_154 to public;

-- 154.1
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '154.1 : neuf natures, les cinq d''avant gardées');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE')
    and has_function_privilege('robot_reflets', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '154.1 : la liste reste exécutable par ceux qui écrivent (comme 127, 133 et 153)');
  perform pg_temp.egal(has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE') or has_function_privilege('robot_courrier', 'public.liste_factures_natures_reperes()', 'EXECUTE'), false, '154.1 : ni indicateurs ni robot_courrier');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '154.1 : la contrainte de 127 est validée');
  perform pg_temp.egal((select count(*)::int from pg_policy p where p.polrelid = 'public.factures_reperes'::regclass), 1, '154.1 : toujours UNE seule règle (celle du socle)');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('factures_noter_reperes', 'factures_reperes_garde', 'liste_factures_natures_reperes') and p.prosecdef), 0, '154.1 : aucun SECURITY DEFINER');
  perform pg_temp.egal(has_function_privilege('robot_reflets', 'public.factures_noter_reperes(uuid, jsonb, boolean)', 'EXECUTE'), false, '154.1 : la fonction d''écriture reste fermée à n8n');
  perform pg_temp.egal((select count(*)::int from pg_indexes where tablename = 'factures_reperes' and indexname = 'factures_reperes_un' and indexdef like '%(espace_id, ligne_id, nature)%'), 1, '154.1 : l''index unique de 127 est inchangé');
end $$;

-- 154.2 : SOUS robot_lecture, voie robot:lecture (la lecture neuve) : la date et les trois totaux, rangés avec le numéro, tous sous la première ligne lue
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v record; v_j jsonb;
begin
  select * into v from essai_154;
  -- la question que le serveur pose avant d'écrire (functions/src/base/factures-reperes.js, SQL_REPERES.natures_connues)
  perform pg_temp.egal((select array['date', 'total_ht', 'total_tva', 'total_ttc']::text[] <@ public.liste_factures_natures_reperes()), true, '154.2 : sous robot_lecture, la base dit qu''elle connaît les quatre natures neuves');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.40, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.38, 'largeur', 0.2, 'hauteur', 0.01),
    jsonb_build_object('nature', 'chantier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.36, 'largeur', 0.2, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bon_entier', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.38, 'largeur', 0.9, 'hauteur', 0.12),
    jsonb_build_object('nature', 'date', 'position', 1, 'page', 1, 'x', 0.70, 'y', 0.05, 'largeur', 0.1, 'hauteur', 0.01),
    jsonb_build_object('nature', 'total_ht', 'position', 1, 'page', 2, 'x', 0.80, 'y', 0.80, 'largeur', 0.1, 'hauteur', 0.01),
    jsonb_build_object('nature', 'total_tva', 'position', 1, 'page', 2, 'x', 0.80, 'y', 0.82, 'largeur', 0.1, 'hauteur', 0.01),
    jsonb_build_object('nature', 'total_ttc', 'position', 1, 'page', 2, 'x', 0.80, 'y', 0.84, 'largeur', 0.1, 'hauteur', 0.01),
    jsonb_build_object('nature', 'facture', 'position', 1, 'page', 1, 'x', 0.70, 'y', 0.03, 'largeur', 0.1, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '9|0', '154.2 : sous robot_lecture, les neuf natures sont rangées en un appel, sous la même ligne');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'date', 'position', 1, 'page', 1, 'x', 0.70, 'y', 0.05, 'largeur', 0.1, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '0|0', '154.2 : un cadre de date identique est ignoré');
  v_j := public.factures_noter_reperes(v.f1, jsonb_build_array(jsonb_build_object('nature', 'total_ttc', 'position', 1, 'page', 2, 'x', 0.80, 'y', 0.86, 'largeur', 0.1, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|1', '154.2 : un cadre de total différent archive l''ancien');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature in ('date', 'total_ht', 'total_tva', 'total_ttc') and archive_le is null), 4, '154.2 : toujours un seul cadre actif par nature');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where facture_id = v.f1 and nature in ('ligne', 'bl', 'bon_entier', 'chantier', 'facture') and archive_le is null), 5, '154.2 : les autres cadres n''ont pas bougé');
end $$;
-- un second cadre de date pour la même ligne, par un insert direct : refusé par l'index (un seul actif par ligne et par nature)
select pg_temp.doit_echouer($q$insert into public.factures_reperes (facture_id, ligne_id, scan_id, nature, page, x, y, largeur, hauteur)
  select l.facture_id, l.id, l.scan_id, 'date', 1, 0.1, 0.1, 0.1, 0.1 from public.lignes_facture_lues l where l.facture_id = (select f1 from essai_154) and l."position" = 1 and l.archive_le is null$q$, null);
-- une nature inconnue reste refusée (et fait refuser TOUT l'appel)
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f1 from essai_154), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 4, 'page', 2, 'x', 0.1, 'y', 0.3, 'largeur', 0.3, 'hauteur', 0.01),
  jsonb_build_object('nature', 'total', 'position', 1, 'page', 1, 'x', 0.1, 'y', 0.1, 'largeur', 0.1, 'hauteur', 0.1)))$q$, 'reperes_invalides');
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = (select f1 from essai_154) and l."position" = 4), 0, '154.2 : l''appel refusé n''a rien rangé'); end $$;
reset role;

-- 154.3 : la facture a2 est déjà repérée par la LECTURE (sans date ni totaux) ; le rattrapage SOUS porte (voie écran) ajoute les seuls cadres qui manquent
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_154), jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes')::int, 2, '154.3 : la facture est repérée par la lecture, comme avant (deux cadres)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v record; v_j jsonb; v_avant uuid[];
begin
  select * into v from essai_154;
  perform pg_temp.egal((select 'total_tva' = any (public.liste_factures_natures_reperes())), true, '154.3 : sous la porte, la base dit qu''elle connaît les natures neuves');
  select array_agg(id order by id) into v_avant from public.factures_reperes where facture_id = v.f2 and archive_le is null;
  v_j := public.factures_noter_reperes(v.f2, jsonb_build_array(
    jsonb_build_object('nature', 'ligne', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'bl', 'position', 1, 'page', 1, 'x', 0.03, 'y', 0.80, 'largeur', 0.9, 'hauteur', 0.01),
    jsonb_build_object('nature', 'date', 'position', 1, 'page', 1, 'x', 0.70, 'y', 0.05, 'largeur', 0.1, 'hauteur', 0.01),
    jsonb_build_object('nature', 'total_ht', 'position', 1, 'page', 1, 'x', 0.80, 'y', 0.90, 'largeur', 0.1, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '2|0', '154.3 : les seuls cadres qui manquent sont ajoutés, rien n''est archivé');
  perform pg_temp.egal((select array_agg(id order by id) from public.factures_reperes where facture_id = v.f2 and archive_le is null and nature not in ('date', 'total_ht')), v_avant, '154.3 : les cadres déjà rangés sont les MÊMES lignes');
  perform pg_temp.egal((select par_ou from public.factures_reperes where facture_id = v.f2 and nature = 'date'), 'ecran', '154.3 : par où = écran');
end $$;
reset role;

-- 154.4 : n8n reste refusé
select set_config('app.par_ou', '', false);
set role robot_reflets;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_154), '[]'::jsonb)$q$, null);
reset role;

-- 154.5 : piège du rejeu : 153 rejouée seule retire la date et les totaux de la liste ; 154 rejouée les remet
create temp table avant_rejeu_154 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs,
  (select count(*) from public.factures_reperes where archive_le is null and nature in ('date', 'total_ht', 'total_tva', 'total_ttc')) as blocs, (select count(*) from public.lignes_facture_lues) as lignes;
\ir ../migrations/153_reperes_bon_entier.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'facture', 'ligne']::text[], '154.5 : 153 rejouée seule remet la liste à cinq valeurs, sans la date ni les totaux');
  perform pg_temp.egal((select n || '|' || actifs || '|' || blocs || '|' || lignes from avant_rejeu_154),
    (select (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null) || '|' || (select count(*) from public.factures_reperes where archive_le is null and nature in ('date', 'total_ht', 'total_tva', 'total_ttc'))
       || '|' || (select count(*) from public.lignes_facture_lues)), '154.5 : 153 rejouée ne retire AUCUN repère, pas même ceux de la date et des totaux');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$ begin perform pg_temp.egal((select public.liste_factures_natures_reperes() && array['date', 'total_ht', 'total_tva', 'total_ttc']::text[]), false, '154.5 : sous la porte, la base dit qu''elle ne connaît PAS les natures neuves'); end $$;
select pg_temp.doit_echouer($q$select public.factures_noter_reperes((select f2 from essai_154), jsonb_build_array(
  jsonb_build_object('nature', 'ligne', 'position', 2, 'page', 1, 'x', 0.03, 'y', 0.82, 'largeur', 0.5, 'hauteur', 0.01),
  jsonb_build_object('nature', 'total_ttc', 'position', 1, 'page', 1, 'x', 0.80, 'y', 0.94, 'largeur', 0.1, 'hauteur', 0.01)))$q$, 'reperes_invalides');
reset role;
select set_config('app.par_ou', '', false);
\ir ../migrations/154_reperes_champs_facture.sql
\ir ../migrations/154_reperes_champs_facture.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '154.5 : 154 rejouée (deux fois) : neuf natures de nouveau');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '154.5 : la contrainte est validée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE') and not has_function_privilege('indicateurs', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '154.5 : mêmes droits');
  perform pg_temp.egal((select count(*)::int from public.factures_reperes where archive_le is null), (select actifs from avant_rejeu_154)::int, '154.5 : rien de perdu');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v_j jsonb;
begin
  v_j := public.factures_noter_reperes((select f2 from essai_154), jsonb_build_array(jsonb_build_object('nature', 'total_ttc', 'position', 1, 'page', 1, 'x', 0.80, 'y', 0.94, 'largeur', 0.1, 'hauteur', 0.01)));
  perform pg_temp.egal((v_j ->> 'notes') || '|' || (v_j ->> 'archives'), '1|0', '154.5 : rejouée, un cadre de total est de nouveau accepté sous la porte');
end $$;
reset role;
select set_config('app.par_ou', '', false);

-- 154.6 : 127 rejouée alors que la base a des cadres de date et de totaux ; 154 jouée DIRECTEMENT (ni 133 ni 153, qui revalideraient la contrainte avec leur liste plus courte)
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$ begin perform pg_temp.egal((select count(*)::int from public.factures_reperes where nature in ('date', 'total_ht', 'total_tva', 'total_ttc') and archive_le is null) > 0, true, '154.6 : la base a des cadres de date et de totaux avant le rejeu'); end $$;
create temp table avant_rejeu_127_154 as select (select count(*) from public.factures_reperes) as n, (select count(*) from public.factures_reperes where archive_le is null) as actifs,
  (select count(*) from public.factures_reperes where nature in ('date', 'total_ht', 'total_tva', 'total_ttc')) as blocs, (select count(*) from public.lignes_facture_lues) as lignes;
\ir ../migrations/127_factures_reperes.sql
\ir ../migrations/154_reperes_champs_facture.sql
select pg_temp.entrer('espace-a', 'personne-a@exemple.test');
do $$
begin
  perform pg_temp.egal(public.liste_factures_natures_reperes(), array['bl', 'bon_entier', 'chantier', 'date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']::text[], '154.6 : 127 puis 154 : neuf natures');
  perform pg_temp.egal((select convalidated from pg_constraint where conrelid = 'public.factures_reperes'::regclass and conname = 'factures_reperes_nature_liste'), true, '154.6 : la contrainte est validée');
  perform pg_temp.egal(has_function_privilege('porte', 'public.liste_factures_natures_reperes()', 'EXECUTE') and has_function_privilege('robot_lecture', 'public.liste_factures_natures_reperes()', 'EXECUTE'), true, '154.6 : droits redonnés');
  perform pg_temp.egal(
    (select count(*) from public.factures_reperes) || '|' || (select count(*) from public.factures_reperes where archive_le is null) || '|' || (select count(*) from public.factures_reperes where nature in ('date', 'total_ht', 'total_tva', 'total_ttc')) || '|' || (select count(*) from public.lignes_facture_lues),
    (select n || '|' || actifs || '|' || blocs || '|' || lignes from avant_rejeu_127_154), '154.6 : aucun repère perdu, pas même ceux de la date et des totaux');
end $$;
