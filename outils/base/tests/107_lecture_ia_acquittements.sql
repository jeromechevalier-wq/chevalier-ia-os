-- 107 : l'ACQUITTEMENT des écarts de lecture de l'IA et le geste « pris en compte » d'une erreur connue (migration 107, PR R-C1). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- personnes alice@exemple.test et bob@exemple.test). Chaque message d'erreur commence par le numéro du critère (RC1-9). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js » puis « --comme-cloudsql ». Les dates sont RELATIVES au jour de Paris (jamais en dur).
\ir aides.inc

-- Le test COMMENCE par rejouer 007 puis 091, 092 et 107 : 007 redonne des droits à n8n et aux indicateurs sur TOUT (sinon les tests de droits plus bas ne prouveraient rien) ; 107 les reprend.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('robot_reflets', 'public.ecarts_acquittements', 'select') and has_table_privilege('indicateurs', 'public.v_ecarts_suivi', 'select'), true,
    'RC1-9 : (le rejeu de 007 a bien redonné des droits : les tests de droits qui suivent sont utiles)');
end $$;
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/107_lecture_ia_acquittements.sql

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
-- « lignes:N » ou « erreur:<code> ».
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
-- Le detail de l'erreur d'une requête qui doit échouer (« ok » si elle passe ; « sqlstate:… » si l'erreur n'a pas de detail).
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
create temp table t107 (nom text primary key, id uuid);
grant select, insert on t107 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t107 where nom = p $$;
create or replace function pg_temp.ajd() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create or replace function pg_temp.jour(p_n integer, p_h integer default 12) returns timestamptz language sql as $$
  select (((now() at time zone 'Europe/Paris')::date - p_n) + make_interval(hours => p_h))::timestamp at time zone 'Europe/Paris'
$$;
create or replace function pg_temp.ec(p_objet text, p_champ text default 'montant_ttc', p_lu timestamptz default now()) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le)
  values ('facture_achat', 'facture', p_objet, p_champ, '100', '120', p_lu) returning id into v;
  return v;
end $$;
create or replace function pg_temp.er(p_lib text, p_champ text default 'montant_ttc') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.erreurs_connues (libelle, type_lecture, champ) values (p_lib, 'facture_achat', p_champ) returning id into v;
  return v;
end $$;
create or replace function pg_temp.rat(p_erreur uuid, p_ecart uuid, p_retire boolean default false) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values (p_erreur, 'ecarts_lecture', p_ecart, 'main', p_retire);
end $$;
create or replace function pg_temp.cor(p_erreur uuid, p_jours integer) returns void language plpgsql as $$
begin
  insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description, mis_en_ligne_le) values (p_erreur, 'correctif_note', 'code', 'Correctif d''essai', pg_temp.ajd() - p_jours);
end $$;
-- Les requêtes d'écriture (texte), pour detail_de.
create or replace function pg_temp.acq(p_ecart uuid, p_geste text, p_phrase text default null, p_source text default 'ecarts_lecture') returns text language sql as $$
  select format('insert into public.ecarts_acquittements (source_ecart, ecart_id, geste, phrase) values (%L, %L, %L, %L)', p_source, p_ecart, p_geste, p_phrase)
$$;
create or replace function pg_temp.pec(p_erreur uuid, p_phrase text default null) returns text language sql as $$
  select format('insert into public.erreurs_connues_journal (erreur_id, geste, description) values (%L, ''pris_en_compte'', %L)', p_erreur, p_phrase)
$$;
-- Lire le suivi d'un écart : « dernier geste | traité | numéro d'erreur » ; « absent » s'il n'a aucune ligne.
create or replace function pg_temp.suivi(p_ecart uuid) returns text language sql as $$
  select coalesce((select coalesce(dernier_geste, '-') || '|' || traite::text || '|' || coalesce(erreur_numero::text, '-') from public.v_ecarts_suivi where source_ecart = 'ecarts_lecture' and ecart_id = p_ecart), 'absent')
$$;
create or replace function pg_temp.statut(p_erreur uuid) returns text language sql as $$
  select statut from public.v_erreurs_connues_etat where erreur_id = p_erreur
$$;
create or replace function pg_temp.pris(p_erreur uuid) returns boolean language sql as $$
  select exists (select 1 from public.v_erreurs_connues_suivi where erreur_id = p_erreur)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ RC1-9 a : acquitter un écart (ajout seul, dernier geste qui fait foi)
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare a uuid; b uuid; n int;
begin
  a := pg_temp.ec('rc1-a');
  b := pg_temp.ec('rc1-b');
  insert into t107 values ('a', a), ('b', b);
  perform pg_temp.egal(pg_temp.suivi(a), 'absent', 'RC1-9 : un écart sans geste ni rattachement est absent du suivi (« à regarder »)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'resolu')), 'ok', 'RC1-9 : acquitter « résolu » : accepté');
  perform pg_temp.egal(pg_temp.suivi(a), 'resolu|true|-', 'RC1-9 : l''écart résolu est traité');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'resolu')), 'acquittement_deja', 'RC1-9 : le même geste deux fois de suite : refusé');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'remis_a_regarder')), 'ok', 'RC1-9 : remettre à regarder après un acquittement : accepté');
  perform pg_temp.egal(pg_temp.suivi(a), 'remis_a_regarder|false|-', 'RC1-9 : remis à regarder : plus traité');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'remis_a_regarder')), 'acquittement_rien_a_remettre', 'RC1-9 : remettre à regarder deux fois : refusé');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(b, 'remis_a_regarder')), 'acquittement_rien_a_remettre', 'RC1-9 : remettre à regarder un écart jamais acquitté : refusé');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'ignore', 'Facture de test')), 'ok', 'RC1-9 : ignorer avec une phrase : accepté');
  perform pg_temp.egal(pg_temp.suivi(a), 'ignore|true|-', 'RC1-9 : ignoré : traité');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(b, 'pris_en_compte')), 'ok', 'RC1-9 : « pris en compte » sur un écart : accepté');
  perform pg_temp.egal(pg_temp.suivi(b), 'pris_en_compte|true|-', 'RC1-9 : pris en compte : traité');
  select count(*) into n from public.ecarts_acquittements;
  perform pg_temp.egal(n, 4, 'RC1-9 : quatre gestes gardés (ajout seul, rien n''est remplacé)');
  perform pg_temp.egal((select phrase from public.v_ecarts_suivi where ecart_id = a), 'Facture de test', 'RC1-9 : la phrase du dernier geste est rendue');
  perform pg_temp.egal((select geste_par from public.v_ecarts_suivi where ecart_id = a), 'alice@exemple.test', 'RC1-9 : la personne du dernier geste est rendue');
  -- Écart inconnu, valeurs hors liste, phrases refusées.
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(gen_random_uuid(), 'resolu')), 'acquittement_ecart_introuvable', 'RC1-9 : un écart inconnu : refusé');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(a, 'resolu', null, 'factures_corrections')), 'acquittement_ecart_introuvable', 'RC1-9 : le bon identifiant avec la mauvaise source : refusé');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'efface')), 'erreur:23514', 'RC1-9 : un geste hors liste : refusé');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'resolu', null, 'courrier')), 'erreur:23514', 'RC1-9 : une source hors liste : refusée');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'resolu', repeat('x', 301))), 'erreur:23514', 'RC1-9 : une phrase de 301 caractères : refusée');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'resolu', ' x')), 'erreur:23514', 'RC1-9 : une phrase à espace de bord : refusée');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'resolu', E'a\nb')), 'erreur:23514', 'RC1-9 : une phrase avec un caractère de contrôle : refusée');
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(a, 'resolu', repeat('x', 300))), 'lignes:1', 'RC1-9 : une phrase de 300 caractères : acceptée');
  -- Ajout seul : ni modification, ni effacement.
  perform pg_temp.egal(pg_temp.essai(format('update public.ecarts_acquittements set geste = ''ignore'' where ecart_id = %L', a)) like 'erreur:%', true, 'RC1-9 : modifier un acquittement : refusé');
  perform pg_temp.egal(pg_temp.essai(format('delete from public.ecarts_acquittements where ecart_id = %L', a)), 'erreur:42501', 'RC1-9 : effacer un acquittement : refusé');
  perform pg_temp.egal((select count(*)::int from public.ecarts_acquittements), 5, 'RC1-9 : (rien n''a été modifié ni effacé)');
end $$;

-- ------------------------------------------------------------------ RC1-9 b : la voie et la personne
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.id('b'), 'resolu')), 'acquittement_voie_refusee', 'RC1-9 : par n8n : refusé');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test', 'assistant:claude');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.id('b'), 'remis_a_regarder')), 'ok', 'RC1-9 : par un assistant : accepté');
end $$;
select pg_temp.devant('espace-a', 'robot:lecture', 'ecran');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.id('b'), 'resolu')) <> 'ok', true, 'RC1-9 : au nom d''un robot (pas une personne) : refusé');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ RC1-9 c : le rattachement à une erreur connue compte comme « traité »
do $$
declare x uuid; c uuid;
begin
  x := pg_temp.er('Suivi : TTC');
  c := pg_temp.ec('rc1-c');
  insert into t107 values ('x', x), ('c', c);
  perform pg_temp.rat(x, c);
  perform pg_temp.egal(pg_temp.suivi(c), '-|true|' || (select numero from public.erreurs_connues where id = x), 'RC1-9 : un écart rattaché à une erreur (sans geste) est traité, avec le numéro de l''erreur');
  perform pg_temp.rat(x, c, true);
  perform pg_temp.egal(pg_temp.suivi(c), 'absent', 'RC1-9 : son rattachement retiré : de nouveau « à regarder »');
end $$;

-- ------------------------------------------------------------------ RC1-9 d : isolement des espaces
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.ecarts_acquittements), 0, 'RC1-9 : les acquittements d''espace-a sont invisibles depuis espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_ecarts_suivi), 0, 'RC1-9 : (le suivi aussi)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.id('a'), 'resolu')), 'acquittement_ecart_introuvable', 'RC1-9 : espace-b ne peut pas acquitter un écart d''espace-a');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.ec('rc1-b-1'), 'resolu')), 'ok', 'RC1-9 : espace-b acquitte ses propres écarts');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.ecarts_acquittements where espace_id <> 'espace-a'), 0, 'RC1-9 : espace-a ne voit pas les acquittements d''espace-b');
end $$;

-- ------------------------------------------------------------------ RC1-9 e : les droits, rôle par rôle
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create or replace function pg_temp.droits_107() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || has_table_privilege(r, 'public.' || o, d)::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['ecarts_acquittements', 'v_ecarts_suivi', 'v_erreurs_connues_suivi']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
create or replace function pg_temp.droits_107_attendus() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || (r = 'porte' and ((d = 'select') or (d = 'insert' and o not like 'v\_%')))::text, ',' order by r, o, d)
    from unnest(array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) r,
         unnest(array['ecarts_acquittements', 'v_ecarts_suivi', 'v_erreurs_connues_suivi']) o,
         unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) d
$$;
grant execute on function pg_temp.droits_107(), pg_temp.droits_107_attendus() to public;
do $$
begin
  perform pg_temp.egal(pg_temp.droits_107(), pg_temp.droits_107_attendus(), 'RC1-9 : porte lit et ajoute (les vues : lit) ; n8n, indicateurs, robot_courrier, robot_lecture : AUCUN droit, même après un rejeu de 007');
  perform pg_temp.egal(has_function_privilege('porte', 'public.ecarts_acquittements_garde()', 'execute') or has_function_privilege('robot_reflets', 'public.ecarts_acquittements_garde()', 'execute'), false,
    'RC1-9 : la garde n''est exécutable par aucun rôle');
  perform pg_temp.egal((select prosecdef or provolatile <> 'v' from pg_proc where oid = 'public.ecarts_acquittements_garde()'::regprocedure), false, 'RC1-9 : la garde est volatile, jamais « security definer »');
end $$;

-- ------------------------------------------------------------------ RC1-9 f : « pris en compte » d'une erreur connue
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare o uuid; r uuid; c uuid; k uuid; v1 uuid; v2 uuid; v3 uuid; n int;
begin
  -- Une erreur ouverte (pas de correctif) : on peut la prendre en compte ; une deuxième fois : refusé.
  o := pg_temp.er('Pris en compte : ouverte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(o, 'Pas de correctif pour l''instant')), 'ok', 'RC1-9 : une erreur ouverte : prise en compte acceptée');
  perform pg_temp.egal(pg_temp.pris(o), true, 'RC1-9 : (elle est dans v_erreurs_connues_suivi)');
  perform pg_temp.egal(pg_temp.statut(o), 'ouverte', 'RC1-9 : le statut ne change pas (ouverte)');
  perform pg_temp.egal((select prise_en_compte_phrase from public.v_erreurs_connues_suivi where erreur_id = o), 'Pas de correctif pour l''instant', 'RC1-9 : la phrase est rendue');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(o)), 'erreur_deja_prise_en_compte', 'RC1-9 : une deuxième prise en compte en vigueur : refusée');
  -- Une erreur revenue : prise en compte acceptée, le statut reste « revenue » (reapparue).
  r := pg_temp.er('Pris en compte : revenue');
  v1 := pg_temp.ec('rc1-r1', 'montant_ttc', pg_temp.jour(10));
  perform pg_temp.rat(r, v1);
  perform pg_temp.cor(r, 5);
  perform pg_temp.egal(pg_temp.statut(r), 'corrigee', 'RC1-9 : (corrigée avant le retour)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(r)), 'erreur_rien_a_prendre_en_compte', 'RC1-9 : une erreur corrigée : rien à prendre en compte');
  v2 := pg_temp.ec('rc1-r2', 'montant_ttc', pg_temp.jour(2));
  perform pg_temp.rat(r, v2);
  perform pg_temp.egal(pg_temp.statut(r), 'reapparue', 'RC1-9 : (revenue après le correctif)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(r)), 'ok', 'RC1-9 : une erreur revenue : prise en compte acceptée');
  perform pg_temp.egal(pg_temp.statut(r) || '|' || pg_temp.pris(r)::text, 'reapparue|true', 'RC1-9 : elle reste « revenue », prise en compte');
  -- Décision prise seul : un nouvel écart lu sous le MÊME correctif ne périme pas la prise en compte.
  v3 := pg_temp.ec('rc1-r3', 'montant_ttc', pg_temp.jour(1));
  perform pg_temp.rat(r, v3);
  perform pg_temp.egal(pg_temp.pris(r), true, 'RC1-9 : un nouvel écart sous le même correctif : la prise en compte reste en vigueur');
  -- Un nouveau correctif la périme ; une réouverture aussi.
  perform pg_temp.cor(r, 0);
  perform pg_temp.egal(pg_temp.pris(r), false, 'RC1-9 : un nouveau correctif périme la prise en compte');
  c := pg_temp.er('Pris en compte : rouverte');
  perform pg_temp.cor(c, 3);
  insert into public.erreurs_connues_journal (erreur_id, geste) values (c, 'rouverte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(c)), 'ok', 'RC1-9 : une erreur rouverte : prise en compte acceptée');
  insert into public.erreurs_connues_journal (erreur_id, geste, description) values (c, 'classee_sans_suite', 'On ne la suit plus');
  perform pg_temp.egal(pg_temp.pris(c), false, 'RC1-9 : un classement périme la prise en compte');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(c)), 'erreur_classee', 'RC1-9 : une erreur classée (ignorée) : refusée');
  insert into public.erreurs_connues_journal (erreur_id, geste) values (c, 'rouverte');
  perform pg_temp.egal(pg_temp.pris(c), false, 'RC1-9 : (après la réouverture, l''ancienne prise en compte ne revient pas)');
  -- La voie : n8n refusé.
  k := pg_temp.er('Pris en compte : voie');
  perform pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(k)), 'erreur_voie_refusee', 'RC1-9 : prendre en compte par n8n : refusé');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  -- La cohérence de 092 : un « pris en compte » ne porte ni correctif ni date.
  perform pg_temp.egal(pg_temp.essai(format('insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description) values (%L, ''pris_en_compte'', ''code'', ''x'')', k)), 'erreur:23514',
    'RC1-9 : un « pris en compte » avec un type de correctif : refusé');
  select count(*) into n from public.erreurs_connues_journal where geste = 'pris_en_compte';
  perform pg_temp.egal(n, 3, 'RC1-9 : trois prises en compte écrites (les refus n''ont rien écrit)');
  insert into t107 values ('o', o), ('r', r);
end $$;

-- ------------------------------------------------------------------ RC1-9 g : un rejeu de 092 SEULE refuse « pris en compte » ; rejouer 107 le rend
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table avant_rejeu as
  select (select count(*) from public.ecarts_acquittements) as n_acq, (select count(*) from public.erreurs_connues_journal) as n_journal,
         (select md5(string_agg(j::text, '|' order by j.id)) from public.erreurs_connues_journal j) as h_journal,
         (select md5(string_agg(e::text, '|' order by e.id)) from public.ecarts_lecture e) as h_ecarts,
         (select md5(string_agg(a::text, '|' order by a.id)) from public.ecarts_acquittements a) as h_acq;
grant select on avant_rejeu to public;
\ir ../migrations/092_erreurs_connues.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(pg_temp.er('Après un rejeu de 092'))) <> 'ok', true, 'RC1-9 : après un rejeu de 092 seule, « pris en compte » est refusé (rejouer 107)');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.acq(pg_temp.ec('rc1-apres-092'), 'resolu')), 'ok', 'RC1-9 : (l''acquittement des écarts marche encore)');
end $$;
reset role;
\ir ../migrations/107_lecture_ia_acquittements.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.pec(pg_temp.er('Après le rejeu de 107'))), 'ok', 'RC1-9 : après le rejeu de 107, « pris en compte » est de nouveau accepté');
  perform pg_temp.egal(pg_temp.pris(pg_temp.id('o')), true, 'RC1-9 : les prises en compte d''avant sont toujours en vigueur');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  -- Les lignes d'avant les rejeux sont intactes (les deux lignes ajoutées depuis sont comptées à part).
  perform pg_temp.egal((select count(*) from public.ecarts_acquittements), (select n_acq from avant_rejeu) + 1, 'RC1-9 : aucun acquittement n''est effacé par les rejeux (un seul ajouté depuis)');
  perform pg_temp.egal((select count(*) from public.erreurs_connues_journal), (select n_journal from avant_rejeu) + 1, 'RC1-9 : aucun geste n''est effacé par les rejeux (un seul ajouté depuis)');
end $$;
-- Le rejeu de 107 ne réécrit aucune ligne existante : empreinte des tables de 091 et 092 et des acquittements, avant et après un nouveau rejeu.
create temp table empreinte_107 as
  select (select md5(string_agg(j::text, '|' order by j.id)) from public.erreurs_connues_journal j) as h_journal,
         (select md5(string_agg(e::text, '|' order by e.id)) from public.ecarts_lecture e) as h_ecarts,
         (select md5(string_agg(e::text, '|' order by e.id)) from public.erreurs_connues e) as h_erreurs,
         (select md5(string_agg(x::text, '|' order by x.id)) from public.erreurs_connues_ecarts x) as h_rat,
         (select md5(string_agg(a::text, '|' order by a.id)) from public.ecarts_acquittements a) as h_acq;
\ir ../migrations/107_lecture_ia_acquittements.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select h_journal || h_ecarts || h_erreurs || h_rat || h_acq from empreinte_107),
    (select (select md5(string_agg(j::text, '|' order by j.id)) from public.erreurs_connues_journal j) || (select md5(string_agg(e::text, '|' order by e.id)) from public.ecarts_lecture e)
         || (select md5(string_agg(e::text, '|' order by e.id)) from public.erreurs_connues e) || (select md5(string_agg(x::text, '|' order by x.id)) from public.erreurs_connues_ecarts x)
         || (select md5(string_agg(a::text, '|' order by a.id)) from public.ecarts_acquittements a)),
    'RC1-9 : le rejeu de 107 ne modifie aucune ligne (erreurs, journal, rattachements, écarts, acquittements)');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conname in ('erreurs_connues_journal_geste_liste', 'ecarts_acquittements_geste_liste', 'ecarts_acquittements_source_liste', 'ecarts_acquittements_texte_liste') and convalidated), 4,
    'RC1-9 : les listes fermées sont posées et validées après le rejeu');
end $$;

-- ------------------------------------------------------------------ RC1-9 h : le retour arrière retire seulement les droits de porte ; la lecture des écarts marche encore ; rejouer 107 remet tout
\ir ../scripts/107-revenir.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare t text;
begin
  foreach t in array array['ecarts_acquittements', 'v_ecarts_suivi', 'v_erreurs_connues_suivi'] loop
    perform pg_temp.egal(pg_temp.essai(format('select count(*) from public.%I', t)), 'erreur:42501', 'RC1-9 : après le retour arrière, porte ne lit plus ' || t);
  end loop;
  perform pg_temp.egal(pg_temp.essai(pg_temp.acq(pg_temp.id('b'), 'resolu')), 'erreur:42501', 'RC1-9 : ni n''acquitte');
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.v_ecarts_lecture') like 'lignes:%', true, 'RC1-9 : la vue des écarts se lit encore');
  perform pg_temp.egal(pg_temp.essai('select count(*) from public.v_erreurs_connues_etat') like 'lignes:%', true, 'RC1-9 : le registre des erreurs se lit encore');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ecarts_causes (source_ecart, ecart_id, cause) values (''ecarts_lecture'', %L, ''autre'')', pg_temp.id('a'))), 'ok', 'RC1-9 : le changement de « pourquoi » marche encore');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.ecarts_acquittements) > 0, true, 'RC1-9 : le retour arrière n''efface aucune ligne');
end $$;
\ir ../migrations/107_lecture_ia_acquittements.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_107(), pg_temp.droits_107_attendus(), 'RC1-9 : rejouer 107 remet les droits');
end $$;
-- Après un rejeu de 007 puis de 091, 092 et 107, les droits sont encore exactement ceux de la spec.
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/107_lecture_ia_acquittements.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.droits_107(), pg_temp.droits_107_attendus(), 'RC1-9 : APRÈS un nouveau rejeu de 007, 091, 092 puis 107, les droits sont encore ceux de la spec');
end $$;

-- ------------------------------------------------------------------ RC1-9 i : le fichier de 107 ne touche pas la lecture et ne cite aucune adresse
\set f107 `cat outils/base/migrations/107_lecture_ia_acquittements.sql 2>/dev/null || cat ../migrations/107_lecture_ia_acquittements.sql 2>/dev/null || true`
create temp table fichier_107 as select :'f107'::text as t;
do $$
declare v text := (select t from fichier_107);
begin
  if coalesce(v, '') = '' then
    raise exception 'RC1-9 : fichier de la migration introuvable : lancer tester.js depuis la racine du dépôt';
  end if;
  perform pg_temp.egal(v ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', false, 'RC1-9 : aucune adresse e-mail dans 107');
  perform pg_temp.egal(v ~* 'security\s+definer\s*(;|\n|as)', false, 'RC1-9 : aucune fonction « security definer »');
  perform pg_temp.egal(v ~* '(alter\s+table\s+public\.(ecarts_lecture|ecarts_causes|factures_|erreurs_connues\s|erreurs_connues_ecarts)|create\s+or\s+replace\s+view\s+public\.v_erreurs_connues_etat)', false,
    'RC1-9 : 107 ne modifie aucune table de 091 ni le registre (sauf la liste des gestes) et ne touche pas v_erreurs_connues_etat');
end $$;
