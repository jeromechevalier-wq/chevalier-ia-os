-- 150 : LE REGROUPEMENT SUIT LA RÉFÉRENCE CORRIGÉE (A18). Données INVENTÉES seulement (espace-a, personne1@exemple.fr, « Fournisseur Visserie », références inventées,
-- lignes de 100 €). Ces tests portent sur la MÉCANIQUE (qui suit, qui ne bouge pas, droits, journal) : ils ne disent RIEN de la qualité d'une lecture.
-- Chaque message d'erreur commence par le numéro du critère (G1 à G10).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » du Mac : « node outils/base/tester.js » puis « --comme-cloudsql » (GitHub les joue, job « Base »).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

-- La migration se rejoue (second passage sans erreur).
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/150_regroupement_suit_reference.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text default null, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, coalesce(p_qui, 'personne1@exemple.fr'));
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p150 (nom text primary key, id uuid);
grant select, insert, update on p150 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p150 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p150 values (p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- Une ligne anonyme : référence, quantité, prix ; la désignation est inventée (« Vis exemple » + la référence, sauf si elle est donnée), l'unité « u » sauf si elle est donnée.
create or replace function pg_temp.lg(p_ref text, p_q numeric, p_prix numeric, p_des text default null, p_unite text default 'u') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', coalesce(p_des, 'Vis exemple ' || p_ref), 'quantite', p_q, 'unite', p_unite, 'prix_unitaire_ht', p_prix,
                            'montant_ht', p_q * p_prix, 'taux_tva', 20)
$$;
-- fa(nom, lignes) : une facture de 100 € HT lue par le robot de n8n, puis son agence choisie (les lignes sont reliées à leurs articles à la décision).
create or replace function pg_temp.fa(p_nom text, p_lignes jsonb, p_accepter boolean default true) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
  values ('Fournisseur Visserie', p_nom, current_date - 3, 100, 20, 120, 'factures/' || p_nom || '.pdf',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7150001'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  if p_accepter then
    perform public.decider_facture(v_f, 'accepter', pg_temp.id('AG'), pg_temp.id('CH'), null, null, current_setting('app.utilisateur'));
  end if;
  return pg_temp.garder(p_nom, v_f);
end $$;
-- relire_remplacer(facture, lignes) : la relecture par le code (140) : le scan relu sous le rôle de lecture, puis ses lignes, puis relier sous la porte (voie routine).
create or replace function pg_temp.relire_remplacer(p_f uuid, p_lignes jsonb) returns void language plpgsql as $$
declare s record; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  select * into s from public.scan_affiche_facture(p_f);
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero,
                                     date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('relecture:facture', p_f || '/' || s.id, p_f, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero,
          s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction);
  perform public.relecture_code_remplacer_lignes(p_f, p_lignes, 'robot:lecture');
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform set_config('app.par_ou', 'robot:routine', false);
  set role porte;
  perform public.relier_lignes_relues(p_f);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
-- suivre(facture) : regroupement_suit_reference sous la porte, voie routine, au nom de la personne qui a lancé la relecture. Rend le jsonb, ou {"refus": code}.
create or replace function pg_temp.suivre(p_f uuid, p_role text default 'porte', p_par_ou text default 'robot:routine') returns jsonb language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_r jsonb; v_d text;
begin
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  perform set_config('app.par_ou', p_par_ou, false);
  execute format('set role %I', p_role);
  begin
    v_r := public.regroupement_suit_reference(p_f);
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    v_r := jsonb_build_object('refus', coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate));
  end;
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', v_qui, false);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return v_r;
end $$;
create or replace function pg_temp.art(p_ref text) returns uuid language sql as $$
  select a.id from public.articles_fournisseur a where a.reference_normalisee = public.normaliser_reference(p_ref) $$;
-- Le regroupement EN COURS d'un article : son article interne (ou null).
create or replace function pg_temp.groupe(p_art uuid) returns uuid language sql as $$
  select r.article_reference_id from public.rapprochements_articles_tous r where r.article_fournisseur_id = p_art and r.archive_le is null $$;
create or replace function pg_temp.nb_groupe(p_ref uuid) returns int language sql as $$
  select count(*)::int from public.rapprochements_articles_tous r where r.article_reference_id = p_ref and r.archive_le is null $$;
-- Un regroupement validé par une personne (la vraie fonction de l'écran) : un article interne neuf, l'article et un « compagnon » (groupe de 2), coefficient donné.
create or replace function pg_temp.grouper(p_nom text, p_art uuid, p_compagnon uuid, p_coef numeric default 1) returns uuid language plpgsql as $$
declare v_ref uuid;
begin
  v_ref := public.creer_article_reference(p_nom, 'u', current_setting('app.utilisateur'));
  perform public.valider_rapprochement(p_art, v_ref, p_coef, current_setting('app.utilisateur'));
  if p_compagnon is not null then perform public.valider_rapprochement(p_compagnon, v_ref, 1, current_setting('app.utilisateur')); end if;
  return pg_temp.garder(p_nom, v_ref);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Préparation : un fournisseur, une agence, un chantier ; un article « compagnon » (référence juste)
select pg_temp.devant('espace-a');
do $$
declare v_ag uuid; v_four uuid;
begin
  select a.agence_id, a.entreprise_id into v_ag, v_four
    from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren('7150001')), null, 'Fournisseur Visserie', 'Agence Visserie', 'Ville Visserie', current_setting('app.utilisateur')) a;
  perform pg_temp.garder('AG', v_ag);
  perform pg_temp.garder('CH', public.creer_chantier('Chantier Visserie', null, 'Client Visserie', 'Adresse Visserie', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  perform pg_temp.fa('COMPAGNON', jsonb_build_array(pg_temp.lg('0099000001', 1, 100)));
  perform pg_temp.fa('COMPAGNON2', jsonb_build_array(pg_temp.lg('0099000002', 1, 100)));
  perform pg_temp.egal(pg_temp.art('0099000001') is not null, true, 'préparation : l''article compagnon existe');
end $$;

-- ------------------------------------------------------------------ G1 : le cas de la décision : référence fausse « collée » (position + référence + boîtage), seule ligne de l'article
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb; v_avant record;
begin
  f := pg_temp.fa('G1', jsonb_build_array(pg_temp.lg('20 0012345678 005', 2, 50)));
  a := pg_temp.art('20 0012345678 005');
  g := pg_temp.grouper('Interne G1', a, pg_temp.art('0099000001'), 100);
  select r0.* into v_avant from public.rapprochements_articles_tous r0 where r0.article_fournisseur_id = a and r0.archive_le is null;
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0012345678', 2, 50)));
  b := pg_temp.art('0012345678');
  perform pg_temp.egal(b is not null and b <> a, true, 'G1 : la relecture a créé le nouvel article (référence imprimée)');
  perform pg_temp.egal(pg_temp.groupe(b), null::uuid, 'G1 : avant l''appel, le nouvel article n''est pas regroupé (le prix à payer constaté)');
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 1, 'G1 : un regroupement suit');
  perform pg_temp.egal(pg_temp.groupe(b), g, 'G1 : le nouvel article est dans le même article interne');
  perform pg_temp.egal(pg_temp.groupe(a), null::uuid, 'G1 : l''ancien article n''est plus regroupé');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous r0 where r0.id = v_avant.id and r0.archive_le is not null), 1,
    'G1 : l''ancien regroupement est ARCHIVÉ (jamais effacé)');
  perform pg_temp.egal(pg_temp.nb_groupe(g), 2, 'G1 : le groupe garde le même nombre d''articles');
  perform pg_temp.egal((select row(r0.coefficient, r0.valide_par, r0.valide_le, r0.suggere_par_ia)::text from public.rapprochements_articles_tous r0
                         where r0.article_fournisseur_id = b and r0.archive_le is null),
                       row(v_avant.coefficient, v_avant.valide_par, v_avant.valide_le, v_avant.suggere_par_ia)::text,
    'G1 : même coefficient, même « validé par / le », même trace de l''IA');
  perform pg_temp.egal(r -> 'regroupements' -> 0 ->> 'ancien', a::text, 'G1 : le bilan nomme l''ancien article');
  perform pg_temp.egal(r -> 'regroupements' -> 0 ->> 'nouveau', b::text, 'G1 : le bilan nomme le nouvel article');
  -- G8 : le journal (deux lignes, avec la facture et le motif, au nom de la personne qui a lancé)
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j
                         where j.table_nom = 'rapprochements_articles' and j.apres ->> 'quoi' = 'regroupement suit la reference corrigee' and j.apres ->> 'facture_id' = f::text
                           and j.qui = 'personne1@exemple.fr'
                           and ((j.enregistrement_id = a and j.action = 'archiver' and j.apres ->> 'vers_article' = b::text)
                             or (j.enregistrement_id = b and j.action = 'modification' and j.apres ->> 'depuis_article' = a::text))), 2,
    'G8 : deux lignes au journal (archiver l''ancien, poser le nouveau), avec la facture et le motif');
  -- G7 : idempotente
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G7 : un second appel ne déplace rien');
  perform pg_temp.egal(pg_temp.groupe(b), g, 'G7 : le nouvel article reste regroupé');
end $$;

-- ------------------------------------------------------------------ G2 : l'ancien article a encore des lignes ailleurs : rien ne bouge ; puis il n'en a plus : le regroupement suit
do $$
declare f1 uuid; f2 uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  f1 := pg_temp.fa('G2a', jsonb_build_array(pg_temp.lg('30 0022223333', 2, 50)));
  f2 := pg_temp.fa('G2b', jsonb_build_array(pg_temp.lg('30 0022223333', 2, 50)));
  a := pg_temp.art('30 0022223333');
  g := pg_temp.grouper('Interne G2', a, pg_temp.art('0099000002'));
  perform pg_temp.relire_remplacer(f1, jsonb_build_array(pg_temp.lg('0022223333', 2, 50)));
  b := pg_temp.art('0022223333');
  r := pg_temp.suivre(f1);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G2 : l''ancien article a encore une ligne (autre facture) : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'ancien_a_des_lignes', 'G2 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G2 : l''ancien garde son regroupement');
  perform pg_temp.egal(pg_temp.groupe(b), null::uuid, 'G2 : le nouveau n''est pas regroupé');
  perform pg_temp.relire_remplacer(f2, jsonb_build_array(pg_temp.lg('0022223333', 2, 50)));
  r := pg_temp.suivre(f2);
  perform pg_temp.egal((r ->> 'suivis')::int, 1, 'G2 : la dernière ligne de l''ancien article relue : le regroupement suit');
  perform pg_temp.egal(pg_temp.groupe(b), g, 'G2 : le nouvel article est dans le même article interne');
  perform pg_temp.egal(pg_temp.groupe(a), null::uuid, 'G2 : l''ancien n''est plus regroupé');
end $$;

-- ------------------------------------------------------------------ G3 : la référence fausse NE CONTIENT PAS la référence imprimée (une désignation à la place) : rien ne bouge
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G3', jsonb_build_array(pg_temp.lg('VIS-EXEMPLE-6X40', 2, 50)));
  a := pg_temp.art('VIS-EXEMPLE-6X40');
  g := pg_temp.grouper('Interne G3', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0033334444', 2, 50)));
  b := pg_temp.art('0033334444');
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G3 : référence non contenue : rien ne suit');
  perform pg_temp.egal(jsonb_array_length(r -> 'laisses'), 0, 'G3 : pas même une paire candidate');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G3 : l''ancien garde son regroupement');
  perform pg_temp.egal(pg_temp.groupe(b), null::uuid, 'G3 : le nouveau n''est pas regroupé');
end $$;

-- ------------------------------------------------------------------ G4 : le nouvel article est DÉJÀ regroupé par une personne : rien ne bouge (jamais un choix écrasé)
do $$
declare f uuid; a uuid; b uuid; g uuid; g2 uuid; r jsonb;
begin
  perform pg_temp.fa('G4x', jsonb_build_array(pg_temp.lg('0044445555', 1, 100)));
  b := pg_temp.art('0044445555');
  g2 := pg_temp.grouper('Interne G4 nouveau', b, null);
  f := pg_temp.fa('G4', jsonb_build_array(pg_temp.lg('40 0044445555', 2, 50)));
  a := pg_temp.art('40 0044445555');
  g := pg_temp.grouper('Interne G4 ancien', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0044445555', 2, 50)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G4 : nouvel article déjà regroupé : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'nouveau_deja_regroupe', 'G4 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(b), g2, 'G4 : le regroupement du nouvel article est intact');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G4 : l''ancien garde le sien');
end $$;

-- ------------------------------------------------------------------ G5 : un refus de suggestion en cours sur le nouvel article : rien ne bouge
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  perform pg_temp.fa('G5x', jsonb_build_array(pg_temp.lg('0055556666', 1, 100)));
  b := pg_temp.art('0055556666');
  insert into public.suggestions_refusees_tous (article_fournisseur_id, refuse_par) values (b, current_setting('app.utilisateur'));
  f := pg_temp.fa('G5', jsonb_build_array(pg_temp.lg('50 0055556666', 2, 50)));
  a := pg_temp.art('50 0055556666');
  g := pg_temp.grouper('Interne G5', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0055556666', 2, 50)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G5 : refus en cours sur le nouvel article : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'refus_sur_nouveau', 'G5 : la raison est dite');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees_tous s where s.article_fournisseur_id = b and s.archive_le is null), 1, 'G5 : le refus est intact');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G5 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ G6 : deux nouveaux articles appariés à la même ancienne ligne (l'un par la position, l'autre par la désignation et le
-- montant), tous deux contenus dans la référence fausse : rien ne bouge (dans le doute)
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G6', jsonb_build_array(pg_temp.lg('660000 0000777', 1, 50, 'Vis G6 X'), pg_temp.lg('0066999999', 1, 50, 'Vis G6 Z')));
  a := pg_temp.art('660000 0000777');
  g := pg_temp.grouper('Interne G6', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('660000', 1, 50, 'Vis G6 Y'), pg_temp.lg('0000777', 1, 50, 'Vis G6 X')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G6 : deux candidats : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'plusieurs', 'G6 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G6 : l''ancien garde son regroupement');
  perform pg_temp.egal(pg_temp.groupe(pg_temp.art('660000')), null::uuid, 'G6 : ni le premier nouveau');
  perform pg_temp.egal(pg_temp.groupe(pg_temp.art('0000777')), null::uuid, 'G6 : ni le second');
end $$;

-- ------------------------------------------------------------------ G12 : référence contenue, mais PAS la même ligne (autre position, autre désignation ou autre montant) : rien
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G12', jsonb_build_array(pg_temp.lg('12 0012121212', 1, 60, 'Vis G12 A'), pg_temp.lg('0012999999', 1, 40, 'Vis G12 B')));
  a := pg_temp.art('12 0012121212');
  g := pg_temp.grouper('Interne G12', a, null);
  -- La référence imprimée contenue arrive en position 2, avec une autre désignation et un autre montant que l'ancienne ligne.
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0012999999', 1, 60, 'Vis G12 C'), pg_temp.lg('0012121212', 1, 40, 'Vis G12 D')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G12 : pas la même ligne : rien ne suit');
  perform pg_temp.egal(jsonb_array_length(r -> 'laisses'), 0, 'G12 : pas même une paire candidate');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G12 : l''ancien garde son regroupement');
  perform pg_temp.egal(pg_temp.groupe(pg_temp.art('0012121212')), null::uuid, 'G12 : le nouveau n''est pas regroupé');
end $$;

-- ------------------------------------------------------------------ G13 : référence imprimée de moins de 6 caractères : rien
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G13', jsonb_build_array(pg_temp.lg('13 54321 9', 2, 50)));
  a := pg_temp.art('13 54321 9');
  g := pg_temp.grouper('Interne G13', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('54321', 2, 50)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G13 : référence imprimée trop courte : rien ne suit');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G13 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ G14 : unités différentes (le coefficient serait faux) : rien
do $$
declare f uuid; a uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G14', jsonb_build_array(pg_temp.lg('14 0014141414', 2, 50)));
  a := pg_temp.art('14 0014141414');
  g := pg_temp.grouper('Interne G14', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0014141414', 2, 50, null, 'kg')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G14 : unités différentes : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'unite_differente', 'G14 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G14 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ G15 : le nouvel article n'est pas un article (choix d'une personne : « frais ») : rien
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  perform pg_temp.fa('G15x', jsonb_build_array(pg_temp.lg('0015151515', 1, 100)));
  b := pg_temp.art('0015151515');
  perform public.choisir_nature_article(b, 'frais', current_setting('app.utilisateur'));
  f := pg_temp.fa('G15', jsonb_build_array(pg_temp.lg('15 0015151515', 2, 50)));
  a := pg_temp.art('15 0015151515');
  g := pg_temp.grouper('Interne G15', a, null);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0015151515', 2, 50)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G15 : nouvel article « pas un article » : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'nouveau_pas_un_article', 'G15 : la raison est dite');
  perform pg_temp.egal((select a0.nature_choisie from public.articles_fournisseur a0 where a0.id = b), 'frais', 'G15 : le choix de la personne est intact');
  perform pg_temp.egal(pg_temp.groupe(a), g, 'G15 : l''ancien garde son regroupement');
end $$;

-- ------------------------------------------------------------------ G16 : deux anciens articles visent le même nouveau, UN SEUL est regroupé : rien (dans le doute)
do $$
declare f uuid; a1 uuid; a2 uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G16', jsonb_build_array(pg_temp.lg('81 0081818181', 1, 50, 'Vis G16 W'), pg_temp.lg('82 0081818181', 1, 50, 'Vis G16 W')));
  a1 := pg_temp.art('81 0081818181');
  a2 := pg_temp.art('82 0081818181');
  g := pg_temp.grouper('Interne G16', a1, null);
  perform pg_temp.egal(pg_temp.groupe(a2), null::uuid, 'G16 : le second ancien n''est pas regroupé');
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0081818181', 1, 50, 'Vis G16 W'), pg_temp.lg('0082828282', 1, 50, 'Vis G16 V')));
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G16 : deux anciens pour un nouveau : rien ne suit');
  perform pg_temp.egal(r -> 'laisses' -> 0 ->> 'raison', 'plusieurs', 'G16 : la raison est dite');
  perform pg_temp.egal(pg_temp.groupe(a1), g, 'G16 : l''ancien regroupé le reste');
  perform pg_temp.egal(pg_temp.groupe(pg_temp.art('0081818181')), null::uuid, 'G16 : le nouveau n''est pas regroupé');
end $$;

-- ------------------------------------------------------------------ G9 : une SUGGESTION de l'IA (non validée) suit aussi, telle quelle (toujours une suggestion)
do $$
declare f uuid; a uuid; b uuid; g uuid; r jsonb;
begin
  f := pg_temp.fa('G9', jsonb_build_array(pg_temp.lg('90 0099998888', 2, 50)));
  a := pg_temp.art('90 0099998888');
  g := public.creer_article_reference('Interne G9', 'u', current_setting('app.utilisateur'));
  insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, suggere_par_ia) values (a, g, 1, true);
  perform pg_temp.relire_remplacer(f, jsonb_build_array(pg_temp.lg('0099998888', 2, 50)));
  b := pg_temp.art('0099998888');
  r := pg_temp.suivre(f);
  perform pg_temp.egal((r ->> 'suivis')::int, 1, 'G9 : la suggestion suit');
  perform pg_temp.egal((select row(r0.article_reference_id, r0.valide_le is null, r0.suggere_par_ia)::text from public.rapprochements_articles_tous r0
                         where r0.article_fournisseur_id = b and r0.archive_le is null), row(g, true, true)::text, 'G9 : toujours une suggestion de l''IA, jamais validée par le logiciel');
end $$;

-- ------------------------------------------------------------------ G10 : une facture sans aucune ligne remplacée (cas vide) : rien, sans erreur
do $$
declare f uuid; r jsonb;
begin
  f := pg_temp.fa('G10', jsonb_build_array(pg_temp.lg('0010101010', 1, 100)));
  r := pg_temp.suivre(f);
  perform pg_temp.egal(r ->> 'refus', null, 'G10 : pas d''erreur');
  perform pg_temp.egal((r ->> 'suivis')::int, 0, 'G10 : rien ne suit');
  perform pg_temp.egal(jsonb_array_length(r -> 'laisses'), 0, 'G10 : rien à dire');
end $$;

-- ------------------------------------------------------------------ G11 : droits et refus (cas d'erreur)
do $$
declare f uuid := pg_temp.id('G1');
begin
  perform pg_temp.egal(pg_temp.suivre(f, 'robot_lecture') ->> 'refus', 'sqlstate:42501', 'G11 : refusée au rôle de lecture');
  perform pg_temp.egal(pg_temp.suivre(f, 'robot_reflets') ->> 'refus', 'sqlstate:42501', 'G11 : refusée à n8n');
  perform pg_temp.egal(pg_temp.suivre(f, 'indicateurs') ->> 'refus', 'sqlstate:42501', 'G11 : refusée aux indicateurs');
  perform pg_temp.egal(pg_temp.suivre(f, 'robot_courrier') ->> 'refus', 'sqlstate:42501', 'G11 : refusée au robot du courrier');
  perform pg_temp.egal(pg_temp.suivre(f, 'porte', 'ecran') ->> 'refus', 'appel_refuse', 'G11 : refusée hors de la voie routine (l''écran, un assistant)');
  perform pg_temp.egal(pg_temp.suivre(gen_random_uuid()) ->> 'refus', 'facture_introuvable', 'G11 : facture introuvable');
end $$;
-- Une facture rejetée : rien, la raison dite.
do $$
declare f uuid; r jsonb;
begin
  f := pg_temp.fa('G11R', jsonb_build_array(pg_temp.lg('0011111111', 1, 100)), false);
  perform public.rejeter_facture(f, 'doublon', null, pg_temp.id('G10'), 'a_valider', current_setting('app.utilisateur'));
  r := pg_temp.suivre(f);
  perform pg_temp.egal(r ->> 'raison', 'facture_rejetee', 'G11 : facture rejetée : rien, la raison dite');
end $$;
-- Un autre espace ne voit rien de cet espace (la facture lui est introuvable).
select pg_temp.devant('espace-b', 'personne2@exemple.fr');
do $$
begin
  perform set_config('app.espace_id', 'espace-b', false);
end $$;
do $$
declare v_f uuid := (select id from p150 where nom = 'G1');
begin
  perform pg_temp.egal(pg_temp.suivre(v_f) ->> 'refus', 'facture_introuvable', 'G11 : depuis un autre espace, la facture est introuvable');
end $$;

-- ------------------------------------------------------------------ Le comptage se joue (lecture seule, transaction annulée)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/150-comptage.sql
do $$
begin
  perform pg_temp.egal(current_setting('transaction_read_only'), 'off', 'comptage : rien ne reste en lecture seule après lui');
end $$;

-- ------------------------------------------------------------------ Rejeu de 007 puis 150 (droits) ; retour arrière puis réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/150_regroupement_suit_reference.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.regroupement_suit_reference(uuid)', 'execute'), false, 'rejeu : 007 puis 150 : toujours refusée au rôle de lecture');
  perform pg_temp.egal(has_function_privilege('porte', 'public.regroupement_suit_reference(uuid)', 'execute'), true, 'rejeu : toujours permise à la porte');
end $$;
\ir ../scripts/150-revenir.sql
\ir ../scripts/150-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.regroupement_suit_reference(uuid)') is null, true, 'retour arrière : la fonction est retirée');
  perform pg_temp.egal(to_regprocedure('public.regroupement_suit_reference_installee()') is null, true, 'retour arrière : le repère est retiré');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'rapprochements_articles'
                         and j.apres ->> 'quoi' = 'regroupement suit la reference corrigee') >= 2, true, 'retour arrière : le journal reste');
end $$;
\ir ../migrations/150_regroupement_suit_reference.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(public.regroupement_suit_reference_installee(), true, 'réinstallation : le repère est là');
end $$;
