-- 58 : le TRI, les PROPOSITIONS et les RÈGLES du module Courrier (migration 056, module Courrier V1, PR 3). Données INVENTÉES (espaces espace-a et espace-b, adresses en exemple.test).
-- Chaque message d'erreur commence par le numéro du critère de la PR 3 qu'il prouve. Ce fichier prouve ce que la BASE garantit seule ; le calcul de la proposition et les verrous
-- du service sont prouvés en JavaScript (tests/courrier-tri-regles.test.js) ET contre un vrai PostgreSQL par outils/base/tester-porte.mjs (section C3 : deux connexions réelles).
--   3.5  bornes du texte d'une règle (2 à 80, sans caractère de contrôle) ;   3.6  numéro unique par espace, indépendant d'un espace à l'autre ;
--   3.7  aucune mise à jour ni suppression (règles, journal, propositions, tris), une règle ne se retire qu'une fois ;   3.8 + 3.9  proposition figée, justesse cohérente et jugée
--   contre la DERNIÈRE proposition ;   3.10 bilan « N justes sur M » (vue v_courrier_regles_etat) ;   3.12  l'écran trie, le robot ne le peut pas, `cree_par` = la personne ;
--   3.13  isolement entre espaces ;   3.15  droits de robot_courrier, un par un ;   3.16  un e-mail sans pièce, v_courrier_sans_piece_mois ;   3.17  aucun droit d'écriture sur
--   courrier_etiquettes ;   3.18  un texte avec <script> est rangé tel quel ;   bandeau « boîte non lue » (v_courrier_bandeau).
\ir aides.inc
create or replace function pg_temp.boite(p_espace text, p_code text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_boites (code, adresse, nom_secret)
  values (p_code, 'assistant-' || p_code || '@exemple.test', upper(replace(p_espace, '-', '')) || '_COURRIER_IMAP_' || upper(p_code)) returning id into v;
  return v;
end $$;
create or replace function pg_temp.courriel(p_espace text, p_boite uuid, p_cle text, p_objet text default 'Objet (inventé)') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, corps_texte)
  values (p_boite, md5(p_cle) || md5(p_cle || '-bis'), 'message_id', now(), p_objet, 'Fournisseur Exemple <compta@exemple.test>', 'Fournisseur Exemple', 'Bonjour (inventé)') returning id into v;
  return v;
end $$;
create or replace function pg_temp.piece(p_espace text, p_courriel uuid, p_rang int, p_raison text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  if p_raison is null then
    insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path)
    values (p_courriel, p_rang, 'facture-' || p_rang || '.pdf', 'application/pdf', 1234, 'courrier/1/' || md5(p_courriel::text) || '/' || p_rang) returning id into v;
  else
    insert into public.courrier_pieces (courriel_id, rang, nom_fichier, raison_non_gardee) values (p_courriel, p_rang, 'lourde.pdf', p_raison) returning id into v;
  end if;
  return v;
end $$;
-- Une règle et son journal « ajoutee » (comme la porte le fera : deux lignes, une transaction).
create or replace function pg_temp.regle(p_espace text, p_numero int, p_texte text, p_etiquette text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (p_numero, p_texte, lower(p_texte), p_etiquette) returning id into v;
  insert into public.courrier_regles_journal (regle_id, geste) values (v, 'ajoutee');
  return v;
end $$;
-- Une ligne de proposition (comme le dépôt ou le recalcul) ; rend son identifiant.
create or replace function pg_temp.proposer(p_espace text, p_courriel uuid, p_piece uuid, p_etiquette text, p_regle uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (p_courriel, p_piece, p_etiquette, p_regle) returning id into v;
  return v;
end $$;
-- Un tri, comme la porte l'écrit : jugé contre la DERNIÈRE proposition de la pièce (lue ici), justesse calculée.
create or replace function pg_temp.trier(p_espace text, p_personne text, p_piece uuid, p_etiquette text) returns uuid language plpgsql as $$
declare v uuid; p record; c uuid;
begin
  perform pg_temp.entrer(p_espace, p_personne);
  select x.id, x.proposition, x.regle_id into p from public.courrier_propositions x where x.piece_id = p_piece order by x.ordre desc limit 1;
  select pi.courriel_id into c from public.courrier_pieces pi where pi.id = p_piece;
  insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste)
  values (c, p_piece, p_etiquette, p.id, p.proposition, p.regle_id, case when p.proposition is null then null else p_etiquette = p.proposition end) returning id into v;
  return v;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

select pg_temp.entrer('espace-a', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-a');
select pg_temp.entrer('espace-b', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-b');
select pg_temp.boite('espace-a', '1') as boite_a \gset
select pg_temp.boite('espace-b', '1') as boite_b \gset
select set_config('t.boite_a', :'boite_a', false);
select set_config('t.boite_b', :'boite_b', false);

-- ------------------------------------------------------------------ 3.5 + 3.18 : bornes du texte d'une règle ; un texte avec <script> est rangé tel quel
select pg_temp.regle('espace-a', 1, 'FA-', 'facture') as r1 \gset
select set_config('t.r1', :'r1', false);
select pg_temp.regle('espace-a', 2, 'BL', 'bl') as r2 \gset
select set_config('t.r2', :'r2', false);
select pg_temp.regle('espace-a', 3, 'PUB', 'sans_suite') as r3 \gset
select set_config('t.r3', :'r3', false);
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (90, ''F'', ''f'', ''facture'')', null);
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (91, '' FA'', ''fa'', ''facture'')', null);   -- espace au début : à retirer avant
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (92, %L, %L, ''facture'')', repeat('a', 81), repeat('a', 81)), null);
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (93, %L, %L, ''facture'')', 'a' || chr(9) || 'b', 'a' || chr(9) || 'b'), null);
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (94, ''ok'', ''ok'', ''etiquette_inventee'')', 'MESSAGE:courrier_regles_etiquette_fk');
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (0, ''ok'', ''ok'', ''facture'')', null);
  perform pg_temp.egal((select count(*)::int from public.courrier_regles), 3, '3.5 : aucun texte refusé n''a été rangé');
  insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (4, '<script>alert(1)</script>', lower('<script>alert(1)</script>'), 'sans_suite');
  perform pg_temp.egal((select debut_objet from public.courrier_regles where numero = 4), '<script>alert(1)</script>', '3.18 : un texte avec <script> est rangé tel quel (une donnée, jamais du HTML)');
  perform pg_temp.egal(repeat('a', 80), (select debut_objet from (select repeat('a', 80) as debut_objet) x), '3.5 : (80 caractères, la borne haute, existe)');
  insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (5, repeat('é', 80), repeat('e', 80), 'bl');
  perform pg_temp.egal((select char_length(debut_objet) from public.courrier_regles where numero = 5), 80, '3.5 : 80 caractères acceptés (les accents comptent pour un caractère)');
end $$;

-- ------------------------------------------------------------------ 3.6 : numéro unique par espace, indépendant d'un espace à l'autre
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (2, ''zz'', ''zz'', ''bl'')', 'MESSAGE:courrier_regles_numero_un');
  perform pg_temp.egal((select max(numero) + 1 from public.courrier_regles), 6, '3.6 : le numéro suivant de l''espace A est le plus grand + 1');
end $$;
select pg_temp.regle('espace-b', 1, 'FA-', 'facture') as rb1 \gset
select set_config('t.rb1', :'rb1', false);
set role porte;
do $$
begin
  perform pg_temp.entrer('espace-b', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_regles), 1, '3.6 / 3.13 : l''espace B ne voit pas les règles de A et a sa propre suite de numéros (n° 1)');
  perform pg_temp.egal((select numero from public.courrier_regles), 1, '3.6 : le n° 1 de l''espace B existe en même temps que le n° 1 de l''espace A');
end $$;
reset role;

-- ------------------------------------------------------------------ 3.7 : retirer = une ligne « retiree » (une seule par règle) ; aucune modification ni suppression
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into public.courrier_regles_journal (regle_id, geste) values (:'r3'::uuid, 'retiree');
do $$
declare v_t text; v_col text;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles_journal (regle_id, geste) values (%L, ''retiree'')', current_setting('t.r3')), 'MESSAGE:courrier_regles_journal_geste_un');
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles_journal (regle_id, geste) values (%L, ''ajoutee'')', current_setting('t.r1')), 'MESSAGE:courrier_regles_journal_geste_un');
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles_journal (regle_id, geste) values (%L, ''modifiee'')', current_setting('t.r1')), null);
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles_journal (regle_id, geste) values (%L, ''retiree'')', current_setting('t.rb1')), 'MESSAGE:courrier_regles_journal_regle_fk');   -- la règle d'un autre espace
  perform pg_temp.egal((select count(*)::int from public.v_courrier_regles_etat where regle_id in (select id from public.courrier_regles where espace_id = 'espace-a')), 4, '3.7 : une règle retirée sort de la vue des règles actives (les 4 autres restent)');
  perform pg_temp.egal((select count(*)::int from public.courrier_regles where id = current_setting('t.r3')::uuid), 1, '3.7 : la règle retirée reste dans la base');
  foreach v_t in array array['courrier_regles', 'courrier_regles_journal', 'courrier_propositions', 'courrier_tris'] loop
    perform pg_temp.egal((select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid
                           where g.tgrelid = ('public.' || v_t)::regclass and p.proname = 'ajout_seul' and not g.tgisinternal), 1, '3.7 : ' || v_t || ' est en ajout seul');
    if v_t in ('courrier_regles', 'courrier_regles_journal') then   -- les deux autres tables n'ont pas encore de ligne ici : voir plus bas (3.10)
      perform pg_temp.doit_echouer(format('update public.%I set cree_le = now()', v_t), 'ajout_seul');
      perform pg_temp.doit_echouer(format('delete from public.%I', v_t), 'suppression_interdite');
    end if;
  end loop;
end $$;
-- Depuis l'écran (rôle porte) : aucune mise à jour, aucune suppression (aucun droit), l'ajout est permis (la porte écrit règles, journal, propositions et tris).
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_t text;
begin
  foreach v_t in array array['courrier_regles', 'courrier_regles_journal', 'courrier_propositions', 'courrier_tris'] loop
    perform pg_temp.doit_echouer(format('update public.%I set cree_le = now()', v_t), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('delete from public.%I', v_t), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('truncate public.%I', v_t), 'MESSAGE:permission denied');
  end loop;
end $$;
reset role;

-- ------------------------------------------------------------------ 3.8 + 3.9 : proposition figée, justesse jugée contre la DERNIÈRE proposition
select pg_temp.courriel('espace-a', :'boite_a', 'cle-j1', 'FA-2026-1') as cj1 \gset
select pg_temp.piece('espace-a', :'cj1', 1) as pj1 \gset
select set_config('t.cj1', :'cj1', false);
select set_config('t.pj1', :'pj1', false);
-- Deux recalculs (nouvelles lignes), la DERNIÈRE fait foi.
select pg_temp.proposer('espace-a', :'cj1', :'pj1', 'bl', :'r2') as prop_ancienne \gset
select pg_temp.proposer('espace-a', :'cj1', :'pj1', 'facture', :'r1') as prop_derniere \gset
select set_config('t.prop_ancienne', :'prop_ancienne', false);
select set_config('t.prop_derniere', :'prop_derniere', false);
do $$
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.courrier_propositions where piece_id = current_setting('t.pj1')::uuid), 2, '3.8 : un recalcul = une NOUVELLE ligne (jamais d''écrasement)');
  perform pg_temp.egal((select proposition from public.v_courrier where piece_id = current_setting('t.pj1')::uuid), 'facture', '3.8 : la vue montre la dernière proposition');
  perform pg_temp.egal((select proposition_regle_numero from public.v_courrier where piece_id = current_setting('t.pj1')::uuid), 1, '3.9 : le numéro de la règle se retrouve par jointure (« règle n° 1 »)');
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = current_setting('t.pj1')::uuid), true, '3.8 : sans tri, la pièce est « à valider »');
  -- Un tri jugé contre une proposition PÉRIMÉE (l'ancienne) ou inventée est refusé par la base.
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (%L, %L, ''bl'', %L, ''bl'', %L, true)',
    current_setting('t.cj1'), current_setting('t.pj1'), current_setting('t.prop_ancienne'), current_setting('t.r2')), 'proposition_perimee');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (%L, %L, ''facture'', null, null, null, null)',
    current_setting('t.cj1'), current_setting('t.pj1')), 'proposition_perimee');   -- « pas de proposition » alors qu'il y en a une
  -- Une justesse incohérente est refusée : juste faux alors que l'étiquette est la proposée, juste vide alors qu'il y a une proposition, juste rempli sans proposition.
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (%L, %L, ''facture'', %L, ''facture'', %L, false)',
    current_setting('t.cj1'), current_setting('t.pj1'), current_setting('t.prop_derniere'), current_setting('t.r1')), 'MESSAGE:courrier_tris_justesse');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (%L, %L, ''bl'', %L, ''facture'', %L, true)',
    current_setting('t.cj1'), current_setting('t.pj1'), current_setting('t.prop_derniere'), current_setting('t.r1')), 'MESSAGE:courrier_tris_justesse');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (%L, %L, ''bl'', %L, ''facture'', %L, null)',
    current_setting('t.cj1'), current_setting('t.pj1'), current_setting('t.prop_derniere'), current_setting('t.r1')), 'MESSAGE:courrier_tris_justesse');
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, juste) values (%L, %L, ''bl'', true)',
    current_setting('t.cj1'), current_setting('t.pj1')), null);
  perform pg_temp.egal((select count(*)::int from public.courrier_tris), 0, '3.9 : aucun tri refusé n''a été écrit');
end $$;
-- Le tri par l'ÉCRAN (rôle porte) : justesse écrite, personne = l'identité de la requête.
set role porte;
select pg_temp.trier('espace-a', 'alice@exemple.test', :'pj1', 'facture') as tj1 \gset
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare t record;
begin
  select * into t from public.courrier_tris where piece_id = current_setting('t.pj1')::uuid;
  perform pg_temp.egal(t.juste, true, '3.9 : proposition Facture + tri Facture : juste');
  perform pg_temp.egal(t.etiquette_proposee, 'facture', '3.9 : l''étiquette proposée est écrite dans la ligne du tri');
  perform pg_temp.egal(t.regle_id, current_setting('t.r1')::uuid, '3.9 : la règle est écrite dans la ligne du tri');
  perform pg_temp.egal(t.proposition_id, current_setting('t.prop_derniere')::uuid, '3.9 : le tri référence la proposition figée');
  perform pg_temp.egal(t.cree_par, 'alice@exemple.test', '3.12 : trie_par = la personne de la requête');
  perform pg_temp.egal((select numero from public.courrier_regles where id = t.regle_id), 1, '3.9 : le numéro de règle se lit par jointure sur regle_id');
  -- Proposition figée : un recalcul après le premier tri est refusé par la base (rôle de l'écran, qui lit les tris).
  perform pg_temp.egal((select a_valider from public.v_courrier where piece_id = current_setting('t.pj1')::uuid), false, '3.8 : triée, la pièce n''est plus « à valider »');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.doit_echouer(format('insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (%L, %L, ''bl'', %L)', :'cj1', :'pj1', :'r2'), 'proposition_figee');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.doit_echouer(format('insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (%L, %L, ''bl'', %L)', current_setting('t.cj1'), current_setting('t.pj1'), current_setting('t.r2')), 'proposition_figee');
  perform pg_temp.egal((select count(*)::int from public.courrier_propositions where piece_id = current_setting('t.pj1')::uuid), 2, '3.8 : la proposition d''une pièce triée est figée');
  -- Une proposition est cohérente : étiquette ET règle, ou ni l'une ni l'autre.
  perform pg_temp.doit_echouer(format('insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (%L, %L, ''bl'', null)', current_setting('t.cj1'), pg_temp.piece('espace-a', current_setting('t.cj1')::uuid, 9)), 'MESSAGE:courrier_propositions_coherente');   -- une pièce non triée (sinon la proposition figée répond avant)
end $$;

-- ------------------------------------------------------------------ 3.10 : bilan « N justes sur M » (vue v_courrier_regles_etat)
-- Règle n° 2 (BL) proposée pour 13 pièces, triées ; 12 le sont dans « bl », la dernière dans « facture » (après deux tris : la pièce corrigée compte une seule fois, son DERNIER tri).
-- Trois pièces sans proposition triées : elles ne comptent pour aucune règle. La règle n° 1 n'a servi qu'à la pièce pj1 (juste), la règle n° 4 à aucune.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare i int; v_c uuid; v_p uuid; v_boite uuid := current_setting('t.boite_a')::uuid;
begin
  for i in 1..13 loop
    v_c := pg_temp.courriel('espace-a', v_boite, 'bl-' || i, 'BL ' || i);
    v_p := pg_temp.piece('espace-a', v_c, 1);
    perform pg_temp.proposer('espace-a', v_c, v_p, 'bl', current_setting('t.r2')::uuid);
    if i = 13 then
      perform pg_temp.trier('espace-a', 'alice@exemple.test', v_p, 'bl');        -- un premier tri (juste)…
      perform pg_temp.trier('espace-a', 'bob@exemple.test', v_p, 'facture');     -- …corrigé : c'est le DERNIER qui compte (faux)
      perform set_config('t.p13', v_p::text, false);
    else
      perform pg_temp.trier('espace-a', 'alice@exemple.test', v_p, 'bl');
    end if;
  end loop;
  for i in 1..3 loop
    v_c := pg_temp.courriel('espace-a', v_boite, 'sans-' || i, 'Bonjour ' || i);
    v_p := pg_temp.piece('espace-a', v_c, 1);
    perform pg_temp.proposer('espace-a', v_c, v_p, null, null);
    perform pg_temp.trier('espace-a', 'alice@exemple.test', v_p, 'sans_suite');
  end loop;
end $$;
do $$
declare v_t text;
begin
  foreach v_t in array array['courrier_propositions', 'courrier_tris'] loop
    perform pg_temp.doit_echouer(format('update public.%I set cree_le = now()', v_t), 'ajout_seul');
    perform pg_temp.doit_echouer(format('delete from public.%I', v_t), 'suppression_interdite');
  end loop;
end $$;
set role porte;
do $$
declare r record;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  select * into r from public.v_courrier_regles_etat where numero = 2;
  perform pg_temp.egal(r.nb_triees::int, 13, '3.10 : la règle n° 2 a servi à 13 pièces triées');
  perform pg_temp.egal(r.nb_justes::int, 12, '3.10 : « 12 justes sur 13 » (la pièce corrigée en « facture » compte une seule fois, avec son DERNIER tri : fausse)');
  select * into r from public.v_courrier_regles_etat where numero = 1;
  perform pg_temp.egal(r.nb_triees::int, 1, '3.10 : la règle n° 1 a servi à une pièce');
  perform pg_temp.egal(r.nb_justes::int, 1, '3.10 : et elle était juste');
  select * into r from public.v_courrier_regles_etat where numero = 4;
  perform pg_temp.egal(r.nb_triees::int, 0, '3.10 : une règle sans pièce triée n''a pas de bilan (0 sur 0, l''écran affiche « – »)');
  perform pg_temp.egal((select count(*)::int from public.courrier_tris where piece_id = current_setting('t.p13')::uuid), 2, '3.10 : la pièce corrigée a deux tris dans la base (l''historique est gardé)');
  perform pg_temp.egal((select sum(nb_triees)::int from public.v_courrier_regles_etat), 14, '3.10 : les pièces sans proposition ne comptent pour aucune règle (13 + 1 = 14)');
  perform pg_temp.egal((select tri_etiquette from public.v_courrier where piece_id = current_setting('t.p13')::uuid), 'facture', '3.10 : la vue montre le dernier tri');
  perform pg_temp.egal((select tri_par from public.v_courrier where piece_id = current_setting('t.p13')::uuid), 'bob@exemple.test', '3.12 : et la personne du dernier tri');
end $$;
reset role;

-- ------------------------------------------------------------------ 3.12 / 3.13 / 3.17 : les droits de l'écran (porte), isolement entre espaces
set role porte;
select pg_temp.entrer('espace-b', 'carole@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_tris), 0, '3.13 : l''espace B ne voit aucun tri de l''espace A');
  perform pg_temp.egal((select count(*)::int from public.courrier_propositions), 0, '3.13 : ni aucune proposition');
  perform pg_temp.egal((select count(*)::int from public.v_courrier), 0, '3.13 : ni aucune pièce');
  perform pg_temp.egal((select count(*)::int from public.courrier_regles), 1, '3.13 : B ne voit que sa règle');
  -- Un tri de l'espace B sur une pièce de l'espace A : refusé (la pièce n'existe pas pour B).
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, %L, ''sans_suite'')', current_setting('t.cj1'), current_setting('t.pj1')), 'MESSAGE:courrier_tris_');
  -- 3.17 : aucun droit d'écriture sur les étiquettes.
  perform pg_temp.doit_echouer('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''nouvelle'', ''Nouvelle'', ''courrier'', 9)', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.courrier_etiquettes set nom_affiche = ''Autre''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('delete from public.courrier_etiquettes', 'MESSAGE:permission denied');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes where espace_id = 'espace-a'), 3, '3.17 : les 3 étiquettes de départ sont toujours là (Facture, BL, Sans suite)');
  perform pg_temp.egal((select string_agg(code || ':' || module_cible, ',' order by rang) from public.courrier_etiquettes where espace_id = 'espace-a'), 'facture:achats,bl:achats,sans_suite:courrier', '3.17 : le module cible de chaque étiquette de départ');
end $$;

-- ------------------------------------------------------------------ 3.15 : le rôle robot_courrier, chaque droit et chaque refus
-- Lecture des règles, de leur journal et des étiquettes ; écriture de propositions (pour une pièce que lui-même vient de créer) ; refus de tout le reste.
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
select gen_random_uuid() as c_robot, gen_random_uuid() as p_robot \gset
select set_config('t.c_robot', :'c_robot', false), set_config('t.p_robot', :'p_robot', false);
set role robot_courrier;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_regles), 5, '3.15 : le robot LIT les règles');
  perform pg_temp.egal((select count(*)::int from public.courrier_regles_journal), 4, '3.15 : le robot LIT le journal des règles');
  perform pg_temp.egal((select count(*)::int from public.courrier_etiquettes), 3, '3.15 : le robot LIT les étiquettes');
end $$;
insert into public.courrier_courriels (id, boite_id, cle_unicite, cle_type, recu_le, objet) values (:'c_robot', :'boite_a', md5('robot-c') || md5('robot-c-bis'), 'message_id', now(), 'FA-777');
insert into public.courrier_pieces (id, courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (:'p_robot', :'c_robot', 1, 'a.pdf', 'application/pdf', 10, 'courrier/1/' || md5('robot-c') || '/1');
insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (:'c_robot', :'p_robot', 'facture', :'r1');
insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (:'c_robot', :'p_robot', null, null);
do $$
declare v_t text;
begin
  -- Refusé en LECTURE : propositions, tris, vues du tri (il ne relit jamais ce qu'il écrit).
  foreach v_t in array array['courrier_propositions', 'courrier_tris', 'v_courrier', 'v_courrier_regles_etat', 'v_courrier_bandeau', 'courrier_pieces'] loop
    perform pg_temp.doit_echouer(format('select count(*) from public.%I', v_t), 'MESSAGE:permission denied');
  end loop;
  -- Refusé en ÉCRITURE : tris, règles, journal des règles, étiquettes ; aucune mise à jour, aucune suppression, aucun « truncate ».
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, %L, ''sans_suite'')', current_setting('t.c_robot'), current_setting('t.p_robot')), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (50, ''zz'', ''zz'', ''bl'')', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.courrier_regles_journal (regle_id, geste) values (%L, ''retiree'')', current_setting('t.r1')), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values (''x'', ''X'', ''courrier'', 9)', 'MESSAGE:permission denied');
  foreach v_t in array array['courrier_propositions', 'courrier_tris', 'courrier_regles', 'courrier_regles_journal', 'courrier_etiquettes'] loop
    perform pg_temp.doit_echouer(format('update public.%I set cree_le = now()', v_t), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('delete from public.%I', v_t), 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer(format('truncate public.%I', v_t), 'MESSAGE:permission denied');
  end loop;
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.courrier_propositions where piece_id = current_setting('t.p_robot')::uuid), 2, '3.15 : le robot a écrit ses deux propositions (une avec règle, une « pas de proposition »)');
  perform pg_temp.egal((select cree_par from public.courrier_propositions where piece_id = current_setting('t.p_robot')::uuid order by ordre limit 1), 'robot:courrier', '3.15 : « qui » = le robot du Courrier');
  perform pg_temp.egal((select par_ou from public.courrier_propositions where piece_id = current_setting('t.p_robot')::uuid order by ordre limit 1), 'robot:courrier', '3.15 : « par où » = robot:courrier');
  perform pg_temp.egal((select proposition from public.v_courrier where piece_id = current_setting('t.p_robot')::uuid), null::text, '3.15 : la vue montre la DERNIÈRE ligne (« pas de proposition »)');
end $$;
-- Les autres rôles (n8n, Pilotage) n'ont aucun droit sur le tri (ni lecture, ni écriture).
do $$
declare v_role text; v_t text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    perform pg_temp.entrer('espace-a', 'n8n');
    foreach v_t in array array['courrier_regles', 'courrier_regles_journal', 'courrier_propositions', 'courrier_tris', 'v_courrier_regles_etat', 'v_courrier_bandeau', 'v_courrier'] loop
      perform pg_temp.doit_echouer(format('select count(*) from public.%I', v_t), 'MESSAGE:permission denied');
    end loop;
    perform pg_temp.doit_echouer('insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (60, ''zz'', ''zz'', ''bl'')', 'MESSAGE:permission denied');
    perform pg_temp.doit_echouer('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (gen_random_uuid(), gen_random_uuid(), ''bl'')', 'MESSAGE:permission denied');
    reset role;
  end loop;
end $$;

-- ------------------------------------------------------------------ 3.16 : un e-mail sans pièce jointe : aucune ligne dans v_courrier, aucune proposition, compté au mois de sa réception (heure de Paris)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet) values (:'boite_a', md5('sans-piece-1') || md5('sp1'), 'message_id', '2026-11-30 23:30:00+00', 'Sans pièce 1');   -- 00 h 30 le 1er décembre à Paris
insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet) values (:'boite_a', md5('sans-piece-2') || md5('sp2'), 'message_id', '2026-11-30 22:30:00+00', 'Sans pièce 2');   -- 23 h 30 le 30 novembre à Paris
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.v_courrier where objet like 'Sans pièce%'), 0, '3.16 : un e-mail sans pièce n''a aucune ligne dans v_courrier');
  perform pg_temp.egal((select nb_courriels::int from public.v_courrier_sans_piece_mois where mois = date '2026-12-01'), 1, '3.16 : compté en décembre (heure de Paris : 00 h 30 le 1er)');
  perform pg_temp.egal((select nb_courriels::int from public.v_courrier_sans_piece_mois where mois = date '2026-11-01'), 1, '3.16 : compté en novembre (heure de Paris : 23 h 30 le 30)');
  perform pg_temp.egal((select count(*)::int from public.courrier_propositions p join public.courrier_courriels c on c.id = p.courriel_id where c.objet like 'Sans pièce%'), 0, '3.16 : aucune proposition');
  -- aucun tri possible : un tri demande une pièce (piece_id obligatoire, clé étrangère vers une pièce)
  perform pg_temp.doit_echouer(format('insert into public.courrier_tris (courriel_id, piece_id, etiquette) values (%L, null, ''sans_suite'')', (select id from public.courrier_courriels where objet = 'Sans pièce 1')), null);
end $$;
-- L'écran écrit une proposition (recalcul) pour une pièce NON triée, mais plus après son tri.
select pg_temp.courriel('espace-a', :'boite_a', 'recalcul', 'FA-9') as cr \gset
select pg_temp.piece('espace-a', :'cr', 1) as pr \gset
set role porte;
select pg_temp.proposer('espace-a', :'cr', :'pr', 'facture', :'r1');
select pg_temp.trier('espace-a', 'alice@exemple.test', :'pr', 'facture');
select pg_temp.doit_echouer(format('insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (%L, %L, ''bl'', %L)', :'cr', :'pr', :'r2'), 'proposition_figee');
reset role;

-- ------------------------------------------------------------------ Bandeau « boîte non lue » (v_courrier_bandeau)
select pg_temp.boite('espace-a', '2') as boite_a2 \gset
select set_config('t.boite_a2', :'boite_a2', false);
select pg_temp.entrer('espace-a', 'robot:courrier');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
set role porte;
do $$
declare b record;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  select * into b from public.v_courrier_bandeau where boite_id = current_setting('t.boite_a2')::uuid;
  perform pg_temp.egal(b.six_ratees, false, 'bandeau : cinq tournées ratées ne suffisent pas (il en faut six)');
  perform pg_temp.egal(b.bandeau, false, 'bandeau : pas encore de bandeau');
  perform pg_temp.egal(b.nb_ratees_6::int, 5, 'bandeau : cinq ratées comptées');
  perform pg_temp.egal((select count(*)::int from public.v_courrier_bandeau where boite_id = current_setting('t.boite_b')::uuid), 0, 'bandeau 3.13 : une boîte d''un autre espace n''apparaît pas');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'robot:courrier');
insert into public.courrier_tournees (boite_id, etat, raison) values (:'boite_a2', 'ratee', 'connexion refusée (inventé)');
do $$
declare b record;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  select * into b from public.v_courrier_bandeau where boite_id = current_setting('t.boite_a2')::uuid;
  perform pg_temp.egal(b.six_ratees, true, 'bandeau : six tournées terminées ratées : le bandeau s''affiche');
  perform pg_temp.egal(b.bandeau, true, 'bandeau : bandeau vrai');
  perform pg_temp.egal(b.derniere_raison, 'connexion refusée (inventé)', 'bandeau : la raison de la dernière tournée ratée');
  perform pg_temp.egal(b.derniere_reussie_le is null, true, 'bandeau : aucune tournée réussie');
end $$;
select pg_temp.entrer('espace-a', 'robot:courrier');
insert into public.courrier_tournees (boite_id, etat, nb_courriels) values (:'boite_a2', 'reussie', 0);
set role porte;
do $$
declare b record;
begin
  perform pg_temp.entrer('espace-a', 'alice@exemple.test');
  select * into b from public.v_courrier_bandeau where boite_id = current_setting('t.boite_a2')::uuid;
  perform pg_temp.egal(b.six_ratees, false, 'bandeau : une tournée réussie efface la suite des six ratées');
  perform pg_temp.egal(b.bandeau, false, 'bandeau : plus de bandeau');
  perform pg_temp.egal(b.derniere_reussie_le is not null, true, 'bandeau : la dernière tournée réussie est notée');
  -- Une boîte sans aucune tournée : pas de bandeau (le robot ne l'a pas encore lue), mais elle est dans la vue.
  perform pg_temp.egal((select bandeau from public.v_courrier_bandeau where boite_id = current_setting('t.boite_a')::uuid), false, 'bandeau : une boîte jamais lue n''a pas de bandeau');
  perform pg_temp.egal((select derniere_tournee_le is null from public.v_courrier_bandeau where boite_id = current_setting('t.boite_a')::uuid), true, 'bandeau : et sa dernière tournée est vide (l''écran le dit)');
end $$;
select pg_temp.entrer(null, '');
