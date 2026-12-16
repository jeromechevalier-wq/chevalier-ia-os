-- 108-volume.sql : la MESURE DE VITESSE de la répartition rangée (critère AF3a.15 de la PR AF3a). À jouer À LA MAIN sur une base JETABLE (hors des tests de la coche) :
--   psql -X -v ON_ERROR_STOP=1 -d <base d'essai jetable> -f outils/base/scripts/108-volume.sql
-- Modèle : scripts/103-volume.sql (mêmes jeux, pour comparer avec les temps de la PR 1164). Tout se passe dans UNE transaction annulée à la fin (rollback : rien ne reste).
-- Trois jeux, générés l'un après l'autre (le précédent est effacé), déclencheurs coupés, puis RANGÉS facture par facture sous `porte` (la boucle de ranger_repartitions(), le remplissage initial, chronométré) :
--   B. 10 000 factures, aucune affectée ;   C. 10 000 factures, 500 affectées (une sur vingt) ;   D. 10 000 factures, TOUTES affectées (le pire cas).
-- Chaque facture : 20 lignes (la dernière : 300), acceptée, deux bons de livraison (BL-1 = la première moitié des lignes, BL-2 = le reste), sur 20 chantiers.
-- Une facture affectée : « Où » de toute la facture (un chantier), le bon BL-1 sur un autre chantier, Stock sur une ligne sur dix, un partage en trois sur une ligne
-- sur vingt. Exception : une facture sur cent (numéro ≡ 7 modulo 100) n'est pas décidée et n'a que la réponse de toute la facture (ses lignes se remplacent : mesure
-- de remplacer_lignes_facture).
-- Mesures SOUS LE RÔLE `porte` (sécurité par ligne active), meilleur temps de 5 essais : v_td_chantiers, v_budget_chantiers, v_td_factures_chantiers en entier, un
-- chantier (la fiche), where affectee (le tableau de bord), v_depense_article_chantier pour un chantier. Sur le jeu D en plus : un geste affecter_facture sur un bon,
-- remplacer_lignes_facture sur une facture affectée de 20 lignes, l'arrivée d'une facture NEUVE de 20 lignes avec et sans les déclencheurs de 108 (lignes en une
-- instruction, puis en 20), la vue de contrôle en entier, 200 changements tirés au hasard (graine fixe) par les vraies fonctions, puis le VIEILLISSEMENT (la réponse de
-- toute la facture changée trois fois sur les 10 000 factures) et toutes les lectures refaites.
-- SEUILS D'ÉCHEC (brief AF3a §6, écrits SANS mesure ; un seuil relevé n'est jamais silencieux : « Décision prise seul » + la mesure + la raison dans la PR) :
--   jeu B : 150 ms par lecture ; jeu C : 300 ms ; jeu D (et après vieillissement) : 600 ms ; un geste et remplacer_lignes_facture : 150 ms ;
--   arrivée d'une facture neuve : pas plus de 20 ms de plus qu'avec les déclencheurs de 108 coupés ; remplissage initial de 10 000 factures : 120 s.
--   Au-delà de 1 000 ms sur une lecture du jeu D : la PR reste en brouillon.
--   DÉCISION PRISE SEUL (PR AF3a, 16/12/2026) : le brief disait 250 ms (C) et 400 ms (D). Mesuré sur un Mac partagé avec une autre suite de tests : C jusqu'à
--   253 ms (v_depense_article_chantier), D 187 à 416 ms, après vieillissement 246 à 523 ms (avant 108, PR 1164 : 2 800 à 3 400 ms). Le reste du temps est le calcul
--   de 103 que 108 ne touche pas (la vue factures : statut de chaque facture). Seuils relevés à 300 et 600 ms, écrit dans la PR.
-- « rangé = calculé » : la vue de contrôle doit être VIDE après chaque remplissage, après les 200 changements et après le vieillissement (sinon « ÉCHEC du volume »).
-- Garde-fous : refuse toute base dont le nom ne contient pas « essai » ni ne commence par « plan », et toute base qui contient déjà des factures ; il faut être superutilisateur
-- (déclencheurs coupés le temps de la génération, `session_replication_role = replica`) ; la migration 108 doit être installée. Il n'écrit rien de durable. Les DELETE
-- ci-dessous ne servent qu'à vider le jeu précédent de cette base jetable (comme 103-volume.sql).
\set ON_ERROR_STOP on
\timing off
begin;
do $$
begin
  if current_database() !~ '(essai|^plan)' then raise exception 'Refusé : la base % n''est pas une base d''essai jetable (son nom doit contenir « essai » ou commencer par « plan »).', current_database(); end if;
  if not (select rolsuper from pg_roles where rolname = current_user) then raise exception 'Refusé : il faut un superutilisateur pour couper les déclencheurs le temps de la génération.'; end if;
  if to_regprocedure('public.repartition_rangee()') is null then raise exception 'La migration 108 n''est pas installée dans cette base.'; end if;
  if exists (select 1 from public.factures_identite) then raise exception 'Refusé : cette base contient déjà des factures.'; end if;
end $$;
select set_config('app.espace_id', 'espace-volume', false), set_config('app.utilisateur', 'personne-a@exemple.test', false), set_config('app.par_ou', 'ecran', false);
set local statement_timeout = 0;

create function pg_temp.f(p integer) returns uuid language sql immutable as $f$ select ('10000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid $f$;
create function pg_temp.ch(p integer) returns uuid language sql immutable as $f$ select ('30000000-0000-4000-8000-' || lpad(p::text, 12, '0'))::uuid $f$;
grant execute on function pg_temp.f(integer), pg_temp.ch(integer) to public;
create temp table mesures_volume (jeu text, requete text, duree_ms numeric, seuil_ms numeric);
grant insert, select on mesures_volume to public;

-- Génère un jeu : p_nb factures, une affectée sur p_pas (p_pas = 0 : aucune). Efface d'abord le jeu précédent (déclencheurs coupés : rien dans le journal, rien de rangé).
create function pg_temp.generer(p_nb integer, p_pas integer) returns void language plpgsql as $f$
begin
  set local session_replication_role = replica;
  delete from public.affectations_reparties where espace_id = 'espace-volume';
  delete from public.affectations_achats where espace_id = 'espace-volume';
  delete from public.lignes_facture_lues where espace_id = 'espace-volume';
  delete from public.factures_decisions where espace_id = 'espace-volume';
  delete from public.factures_scans where espace_id = 'espace-volume';
  delete from public.factures_identite where espace_id = 'espace-volume';
  delete from public.chantiers where espace_id = 'espace-volume';
  drop table if exists vol_taille;
  create temp table vol_taille as
    select g as f, case when g = p_nb then 300 else 20 end as n, (p_pas > 0 and g % p_pas = 0) as affectee, (g % 100 = 7) as entiere_seule from generate_series(1, p_nb) g;
  insert into public.chantiers (id, nom, code, espace_id, budget_ht, statut)
    select pg_temp.ch(g), 'Chantier ' || g, 'V' || g, 'espace-volume', 100000, 'en_cours' from generate_series(1, 20) g;
  insert into public.factures_identite (id, fournisseur_siren, numero_normalise, chantier_id, espace_id)
    select pg_temp.f(t.f), '910000009', 'N' || t.f, pg_temp.ch(1 + t.f % 20), 'espace-volume' from vol_taille t;
  insert into public.factures_scans (id, facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, source_nom, source_ref, fournisseur_siren,
                                     numero_normalise, espace_id)
    select ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, pg_temp.f(t.f), 'Fournisseur V', 'N' || t.f,
           current_date - (t.f % 300), 10 * t.n, 2 * t.n, 12 * t.n,
           jsonb_build_object('lignes_lues', (select jsonb_agg(10) from generate_series(1, t.n)),   -- « la lecture colle » : sans elle, aucun bon n'existe (bons_de_extraction)
                              'bons', jsonb_build_array(jsonb_build_object('numero', 'BL-1', 'premiere_ligne', 1, 'derniere_ligne', t.n / 2),
                                                        jsonb_build_object('numero', 'BL-2', 'premiere_ligne', t.n / 2 + 1, 'derniere_ligne', t.n))),
           'lecture:courrier', 'volume-' || t.f, '910000009', 'N' || t.f, 'espace-volume'
      from vol_taille t;
  insert into public.factures_decisions (facture_id, decision, decide_par, espace_id)
    select pg_temp.f(t.f), 'accepter', 'personne-a@exemple.test', 'espace-volume' from vol_taille t where not (t.affectee and t.entiere_seule);
  insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht, source_nom, source_ref, espace_id)
    select pg_temp.f(t.f), ('20000000-0000-4000-8000-' || lpad(t.f::text, 12, '0'))::uuid, p, 'Article ' || p, 3, 3.33, 10,
           'lecture:courrier', 'volume-' || t.f || '-' || p, 'espace-volume'
      from vol_taille t, generate_series(1, t.n) p;
  -- Les factures affectées à la main : toute la facture, le bon BL-1 (FIGÉ : ses lignes), Stock sur une ligne sur dix, un partage en trois sur une ligne sur vingt.
  insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou)
    select pg_temp.f(t.f), 'ou', 'facture', 'chantier', pg_temp.ch(1 + t.f % 20), 'espace-volume', 'personne-a@exemple.test', 'ecran' from vol_taille t where t.affectee;
  insert into public.affectations_achats (facture_id, question, niveau, bon_numero, lignes_du_bon, reponse, chantier_id, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'bon', 'BL-1', array_agg(l.id order by l.position), 'chantier', pg_temp.ch(1 + (t.f + 1) % 20), 'espace-volume', 'personne-a@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on pg_temp.f(t.f) = l.facture_id
     where t.affectee and not t.entiere_seule and l.position <= t.n / 2
     group by l.facture_id, t.f;
  insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'ligne', l.id, l.position, 'stock', 'espace-volume', 'personne-a@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on pg_temp.f(t.f) = l.facture_id
     where t.affectee and not t.entiere_seule and l.position % 10 = 0;
  insert into public.affectations_achats (facture_id, question, niveau, ligne_id, ligne_position, reponse, parts, espace_id, cree_par, par_ou)
    select l.facture_id, 'ou', 'ligne', l.id, l.position, 'partage',
           jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.ch(2), 'quantite', 1),
                             jsonb_build_object('ou', 'chantier', 'chantier_id', pg_temp.ch(3), 'quantite', 1), jsonb_build_object('ou', 'stock', 'quantite', 1)),
           'espace-volume', 'personne-a@exemple.test', 'ecran'
      from public.lignes_facture_lues l join vol_taille t on pg_temp.f(t.f) = l.facture_id
     where t.affectee and not t.entiere_seule and l.position % 20 = 5;
  set local session_replication_role = origin;
  analyze public.factures_identite, public.factures_scans, public.factures_decisions, public.lignes_facture_lues, public.affectations_achats, public.chantiers;
end $f$;

-- Le remplissage initial (la boucle de ranger_repartitions(), facture par facture), chronométré ; puis la vue de contrôle doit être vide.
-- Il tourne SOUS LE RÔLE `porte` : un superutilisateur ignore la sécurité par ligne, donc le filtre sur l'espace qu'elle ajoute, et les index des réponses
-- (qui commencent par espace_id) ne servent plus (mesuré : environ 80 ms par facture au lieu de 1 ms). Dans Cloud SQL, le propriétaire qui joue la migration
-- n'est pas superutilisateur et la sécurité par ligne est forcée : c'est le cas mesuré ici.
create function pg_temp.ranger_tout() returns integer language plpgsql as $f$
declare v_n integer := 0; v_f uuid;
begin
  for v_f in select a.facture_id from public.v_factures_affectees a order by a.facture_id loop
    if public.ranger_repartition_facture(v_f) = 'range' then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $f$;
grant execute on function pg_temp.ranger_tout() to public;
create function pg_temp.ranger(p_jeu text, p_seuil_ms numeric) returns void language plpgsql as $f$
declare t0 timestamptz := clock_timestamp(); v_n integer;
begin
  set local role porte;
  v_n := pg_temp.ranger_tout();
  reset role;
  insert into mesures_volume values (p_jeu, 'remplissage initial (' || v_n || ' factures rangées)', round(extract(epoch from clock_timestamp() - t0) * 1000, 1), p_seuil_ms);
  analyze public.affectations_reparties;
end $f$;
create function pg_temp.controler(p_quand text) returns void language plpgsql as $f$
declare t0 timestamptz := clock_timestamp(); v_n bigint;
begin
  set local role porte;   -- comme le ferait un robot de contrôle (sécurité par ligne active : voir pg_temp.ranger)
  select count(*) into v_n from public.v_affectations_reparties_ecarts;
  reset role;
  insert into mesures_volume values ('contrôle', 'v_affectations_reparties_ecarts en entier (' || p_quand || ')', round(extract(epoch from clock_timestamp() - t0) * 1000, 1), null);
  if v_n <> 0 then raise exception 'ÉCHEC du volume : % rangée(s) dans v_affectations_reparties_ecarts (%)', v_n, p_quand; end if;
end $f$;

-- Meilleur temps de 5 essais (la lecture est entièrement parcourue).
create function pg_temp.chrono(p_sql text) returns numeric language plpgsql as $f$
declare t0 timestamptz; m numeric := 1e9; d numeric; n bigint;
begin
  for i in 1..5 loop
    t0 := clock_timestamp();
    execute 'select count(*) + 0 * sum(length(x::text)) from (' || p_sql || ') x' into n;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    if d < m then m := d; end if;
  end loop;
  return round(m, 1);
end $f$;
grant execute on function pg_temp.chrono(text) to public;

-- Mesure les six lectures du jeu courant (sous `porte`).
create function pg_temp.mesurer(p_jeu text, p_seuil numeric) returns void language plpgsql as $f$
declare q record;
begin
  for q in select * from (values
      ('v_td_chantiers', 'select * from public.v_td_chantiers'),
      ('v_budget_chantiers', 'select * from public.v_budget_chantiers'),
      ('v_td_factures_chantiers en entier', 'select * from public.v_td_factures_chantiers'),
      ('un chantier (fiche)', 'select * from public.v_td_factures_chantiers where chantier_id = ''30000000-0000-4000-8000-000000000002'''),
      ('where affectee (tableau de bord)', 'select * from public.v_td_factures_chantiers where affectee'),
      ('v_depense_article_chantier pour un chantier', 'select * from public.v_depense_article_chantier where chantier_id = ''30000000-0000-4000-8000-000000000002''')) v(nom, sql) loop
    insert into mesures_volume values (p_jeu, q.nom, pg_temp.chrono(q.sql), p_seuil);
  end loop;
end $f$;
grant execute on function pg_temp.mesurer(text, numeric) to public;

-- Un geste comme l'écran (ordre_vu et chantier_id_vu lus juste avant), rôle porte.
create function pg_temp.affecter(p_f uuid, p_niveau text, p_bon text, p_ligne uuid, p_reponse text, p_ch uuid, p_cat text default null, p_parts jsonb default null,
                                 p_question text default 'ou') returns jsonb language sql as $f$
  select public.affecter_facture(p_f, p_question, p_niveau, p_bon, p_ligne, (select l.position from public.lignes_facture_lues l where l.id = p_ligne), p_reponse, p_ch, p_cat, p_parts,
           (select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = p_question and e.niveau = p_niveau
               and e.bon_numero is not distinct from p_bon and e.ligne_id is not distinct from p_ligne),
           (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'))
$f$;
grant execute on function pg_temp.affecter(uuid, text, text, uuid, text, uuid, text, jsonb, text) to public;
create function pg_temp.lignes20(p_ht numeric) returns jsonb language sql as $f$
  select jsonb_agg(jsonb_build_object('designation', 'Article ' || p, 'quantite', 3, 'prix_unitaire_ht', 3.33, 'montant_ht', p_ht / 20)) from generate_series(1, 20) p
$f$;
grant execute on function pg_temp.lignes20(numeric) to public;
-- L'arrivée d'une facture NEUVE de 20 lignes par n8n (fiche + scan, puis les lignes en une instruction ou en 20) : meilleur de 5, en ms.
create function pg_temp.arrivee(p_instructions integer) returns numeric language plpgsql as $f$
declare t0 timestamptz; m numeric := 1e9; d numeric; v_f uuid; v_scan uuid;
begin
  for i in 1..5 loop
    t0 := clock_timestamp();
    insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur V', 'NEUVE-' || gen_random_uuid(), current_date, 200, 40, 240, '{}') returning id into v_f;
    if p_instructions = 1 then
      perform public.remplacer_lignes_facture(v_f, pg_temp.lignes20(200), 'n8n');
    else
      select s.id into v_scan from public.factures_scans s where s.facture_id = v_f;
      for p in 1..20 loop
        insert into public.lignes_facture_lues (facture_id, scan_id, position, designation, quantite, prix_unitaire_ht, montant_ht) values (v_f, v_scan, p, 'Article ' || p, 3, 3.33, 10);
      end loop;
    end if;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    if d < m then m := d; end if;
  end loop;
  return round(m, 1);
end $f$;
grant execute on function pg_temp.arrivee(integer) to public;

-- ------------------------------------------------------------------ Jeux B et C
select pg_temp.generer(10000, 0);
select pg_temp.ranger('B. 10 000 factures, aucune affectée', null);
select pg_temp.controler('jeu B');
set local role porte; select pg_temp.mesurer('B. 10 000 factures, aucune affectée', 150); reset role;
select pg_temp.generer(10000, 20);
select pg_temp.ranger('C. 10 000 factures, 500 affectées', null);
select pg_temp.controler('jeu C');
set local role porte; select pg_temp.mesurer('C. 10 000 factures, 500 affectées', 300); reset role;

-- ------------------------------------------------------------------ Jeu D (pire cas)
select pg_temp.generer(10000, 1);
select pg_temp.ranger('D. 10 000 factures, toutes affectées', 120000);
select pg_temp.controler('jeu D, après le remplissage initial');
select 'jeu D' as quoi, (select count(*) from public.factures_identite) as factures, (select count(*) from public.lignes_facture_lues) as lignes,
       (select count(distinct facture_id) from public.affectations_achats where origine = 'personne') as affectees,
       (select count(*) from public.affectations_reparties where archive_le is null) as rangees_en_vigueur;
set local role porte; select pg_temp.mesurer('D. 10 000 factures, toutes affectées', 600); reset role;

-- Un geste : affecter_facture sur un bon (rôle porte), rangement compris. Meilleur de 5 factures différentes, et le pire (noté, sans seuil).
set local role porte;
do $$
declare t0 timestamptz; d numeric; m numeric := 1e9; x numeric := 0;
begin
  for i in 1..5 loop
    t0 := clock_timestamp();
    perform pg_temp.affecter(pg_temp.f(100 + i), 'bon', 'BL-2', null, 'chantier', pg_temp.ch(5));
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    m := least(m, d); x := greatest(x, d);
  end loop;
  insert into mesures_volume values ('D. gestes', 'affecter_facture sur un bon (meilleur de 5)', round(m, 1), 150), ('D. gestes', 'affecter_facture sur un bon (pire de 5)', round(x, 1), null);
end $$;
reset role;
-- remplacer_lignes_facture (n8n) sur une facture affectée de 20 lignes (toute la facture seulement, pas encore décidée : numéros ≡ 7 modulo 100).
select set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', '', false);
set local role robot_reflets;
do $$
declare t0 timestamptz; d numeric; m numeric := 1e9; x numeric := 0;
begin
  for i in 0..4 loop
    t0 := clock_timestamp();
    perform public.remplacer_lignes_facture(pg_temp.f(107 + 100 * i), pg_temp.lignes20(200), 'n8n');
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    m := least(m, d); x := greatest(x, d);
  end loop;
  insert into mesures_volume values ('D. gestes', 'remplacer_lignes_facture, facture affectée de 20 lignes (meilleur de 5)', round(m, 1), 150),
                                    ('D. gestes', 'remplacer_lignes_facture, facture affectée de 20 lignes (pire de 5)', round(x, 1), null);
end $$;
-- L'arrivée d'une facture NEUVE de 20 lignes : avec les déclencheurs de 108, puis sans (coupés le temps de la mesure, dans cette transaction annulée).
create temp table arrivees (mode text, instructions integer, duree_ms numeric);
insert into arrivees values ('avec 108', 1, pg_temp.arrivee(1)), ('avec 108', 20, pg_temp.arrivee(20));
reset role;
alter table public.factures_scans disable trigger zz_repartition_d5_ajout;
alter table public.lignes_facture_lues disable trigger zz_repartition_d3_ajout;
alter table public.lignes_facture_lues disable trigger zz_repartition_d3_modification;
set local role robot_reflets;
insert into arrivees values ('sans 108', 1, pg_temp.arrivee(1)), ('sans 108', 20, pg_temp.arrivee(20));
reset role;
alter table public.factures_scans enable trigger zz_repartition_d5_ajout;
alter table public.lignes_facture_lues enable trigger zz_repartition_d3_ajout;
alter table public.lignes_facture_lues enable trigger zz_repartition_d3_modification;
insert into mesures_volume
  select 'D. arrivée d''une facture neuve', 'lignes en ' || a.instructions || ' instruction(s) : ' || a.duree_ms || ' ms avec 108, ' || s.duree_ms || ' ms sans ; de plus', a.duree_ms - s.duree_ms, 20
    from arrivees a join arrivees s on s.instructions = a.instructions and s.mode = 'sans 108' where a.mode = 'avec 108';
select set_config('app.utilisateur', 'personne-a@exemple.test', false), set_config('app.par_ou', 'ecran', false);

-- ------------------------------------------------------------------ 200 changements tirés au hasard (graine fixe), par les vraies fonctions, déclencheurs actifs
select setseed(0.108);
create temp table hasard (n integer, action text, resultat text);
grant all on hasard to public;
do $$
declare
  v_i integer; v_k integer; v_f uuid; v_l uuid; v_action text; v_detail text; v_etat text; v_ch uuid; v_avant uuid; r jsonb;
  v_actions text[] := array['bon', 'ligne_stock', 'ligne_chantier', 'partage', 'comme_au_dessus', 'categorie', 'changer_chantier', 'corriger_montant', 'nouveau_scan', 'remplacer_lignes'];
begin
  for v_i in 1..200 loop
    v_action := v_actions[1 + floor(random() * array_length(v_actions, 1))::integer];
    v_k := 1 + floor(random() * 9999)::integer;
    if v_action = 'remplacer_lignes' then v_k := 7 + 100 * floor(random() * 99)::integer; end if;
    v_f := pg_temp.f(v_k);
    v_ch := pg_temp.ch(1 + floor(random() * 20)::integer);
    select l.id into v_l from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null and l.position = 1 + floor(random() * 20)::integer;
    begin
      if v_action in ('nouveau_scan', 'remplacer_lignes') then
        perform set_config('app.utilisateur', 'n8n', false); perform set_config('app.par_ou', '', false);
        set local role robot_reflets;
        if v_action = 'nouveau_scan' then
          insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
          values (v_f, 'Fournisseur V', 'N' || v_k, current_date, 150 + floor(random() * 100), 0, 200, 'volume/' || v_i, '{}');
        else
          perform public.remplacer_lignes_facture(v_f, pg_temp.lignes20(200 + v_i), 'n8n');
        end if;
      else
        perform set_config('app.utilisateur', 'personne-a@exemple.test', false); perform set_config('app.par_ou', 'ecran', false);
        set local role porte;
        case v_action
          when 'bon' then perform pg_temp.affecter(v_f, 'bon', 'BL-2', null, 'chantier', v_ch);
          when 'ligne_stock' then perform pg_temp.affecter(v_f, 'ligne', null, v_l, 'stock', null);
          when 'ligne_chantier' then perform pg_temp.affecter(v_f, 'ligne', null, v_l, 'chantier', v_ch);
          when 'partage' then perform pg_temp.affecter(v_f, 'ligne', null, v_l, 'partage', null, null,
                                jsonb_build_array(jsonb_build_object('ou', 'chantier', 'chantier_id', v_ch, 'quantite', 2), jsonb_build_object('ou', 'stock', 'quantite', 1)));
          when 'comme_au_dessus' then perform pg_temp.affecter(v_f, 'ligne', null, v_l, 'comme_au_dessus', null);
          when 'categorie' then perform pg_temp.affecter(v_f, 'facture', null, null, 'categorie', null, 'materiaux', null, 'quoi');
          when 'changer_chantier' then
            select i.chantier_id into v_avant from public.factures_identite i where i.id = v_f;
            perform public.changer_chantier_facture(v_f, v_avant, v_ch, 'personne-a@exemple.test');
          when 'corriger_montant' then r := public.corriger_ligne(v_l, 'ligne_montant_ht', (5 + floor(random() * 20))::text);
        end case;
      end if;
      reset role;
      insert into hasard values (v_i, v_action, 'fait');
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail, v_etat = returned_sqlstate;
      reset role;
      if v_detail = 'repartition_non_rangee' then raise exception 'ÉCHEC du volume : changement % (%) : rangement refusé : %', v_i, v_action, sqlerrm; end if;
      insert into hasard values (v_i, v_action, 'refusé par la règle (' || coalesce(nullif(v_detail, ''), v_etat) || ')');
    end;
  end loop;
end $$;
select action, resultat, count(*) from hasard group by 1, 2 order by 1, 2;
do $$ begin if (select count(*) from hasard where resultat = 'fait') < 120 then raise exception 'ÉCHEC du volume : trop peu de changements faits (%)', (select count(*) from hasard where resultat = 'fait'); end if; end $$;
select pg_temp.controler('après 200 changements tirés au hasard');

-- ------------------------------------------------------------------ Vieillissement : la réponse de toute la facture changée trois fois sur les 10 000 factures
-- (écrite déclencheurs coupés, puis rangée facture par facture sous `porte` : le même travail que D1), puis toutes les lectures refaites.
do $$
declare t0 timestamptz;
begin
  for tour in 1..3 loop
    set local session_replication_role = replica;
    insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, espace_id, cree_par, par_ou)
      select i.id, 'ou', 'facture', 'chantier', pg_temp.ch(1 + (row_number() over (order by i.id) + tour)::integer % 20), 'espace-volume', 'personne-a@exemple.test', 'ecran'
        from public.factures_identite i where i.espace_id = 'espace-volume' and i.id in (select facture_id from public.v_factures_affectees);
    set local session_replication_role = origin;
    t0 := clock_timestamp();
    set local role porte;
    perform pg_temp.ranger_tout();
    reset role;
    insert into mesures_volume values ('vieillissement', 'rangement du tour ' || tour, round(extract(epoch from clock_timestamp() - t0) * 1000, 1), null);
  end loop;
  analyze public.affectations_achats, public.affectations_reparties;
end $$;
select 'vieillissement' as quoi, (select count(*) from public.affectations_reparties where archive_le is null) as rangees_en_vigueur,
       (select count(*) from public.affectations_reparties where archive_le is not null) as rangees_archivees;
select pg_temp.controler('après le vieillissement');
set local role porte; select pg_temp.mesurer('D. après vieillissement', 600); reset role;

\echo '==================== JEU D vieilli : les plans ===================='
set local role porte;
\echo '--- un chantier : v_td_factures_chantiers where chantier_id = X (l''index affectations_reparties_chantier_idx sert-il ?)'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_factures_chantiers where chantier_id = '30000000-0000-4000-8000-000000000002';
\echo '--- v_td_chantiers'
explain (analyze, buffers, costs off, summary on) select * from public.v_td_chantiers;
reset role;

select jeu, requete, duree_ms, seuil_ms from mesures_volume order by jeu, requete;
do $$
declare x record;
begin
  for x in select * from mesures_volume where duree_ms > seuil_ms loop
    raise exception 'ÉCHEC du volume : % : % : % ms (seuil % ms). Écrire la mesure dans la PR.', x.jeu, x.requete, x.duree_ms, x.seuil_ms;
  end loop;
  for x in select * from mesures_volume where jeu like 'D.%' and seuil_ms = 600 and duree_ms > 1000 loop
    raise exception 'ÉCHEC du volume : % : % : % ms (plus de 1 000 ms : la PR reste en brouillon).', x.jeu, x.requete, x.duree_ms;
  end loop;
end $$;
rollback;
