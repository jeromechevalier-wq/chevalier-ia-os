-- 105 : l'HISTORIQUE d'une facture (migration 105, brique A). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes en exemple.test, modèles « exemple/… »). Exemples en centimes.
-- Chaque message d'erreur commence par le numéro du critère du brief (A.1 à A.3). Joué par « node outils/base/tester.js » puis « --comme-cloudsql » (pas dans la coche GitHub « Tests »).
\ir aides.inc

-- Le test COMMENCE par rejouer 007 (qui redonne des droits à n8n et aux indicateurs sur TOUT), puis 105 : les « revoke » de 105 doivent tout reprendre.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/105_historique_facture.sql
\ir aides.inc

-- ------------------------------------------------------------------ Les aides de ce test
create temp table t105 (nom text primary key, id uuid, txt text);
grant select, insert, update on t105 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from t105 where nom = p $$;
create or replace function pg_temp.txt(p text) returns text language sql as $$ select txt from t105 where nom = p $$;

-- brut(sql) : une écriture DE PRÉPARATION avec les déclencheurs des trois tables coupés (propriétaire seulement : base d'essai jetable) : elle pose l'heure (cree_le) et la forme exacte
-- des lignes (anciennes lectures, ancien circuit), que les vrais chemins posent eux-mêmes. L'espace est toujours donné (la sécurité par ligne s'applique au compte d'administration de Cloud SQL).
create or replace function pg_temp.brut(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  alter table public.factures_scans disable trigger user;
  alter table public.couts_ia disable trigger user;
  alter table public.factures_identite disable trigger user;
  begin
    execute p_sql;
  exception when others then
    alter table public.factures_scans enable trigger user;
    alter table public.couts_ia enable trigger user;
    alter table public.factures_identite enable trigger user;
    raise;
  end;
  alter table public.factures_scans enable trigger user;
  alter table public.couts_ia enable trigger user;
  alter table public.factures_identite enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;

-- arrivee(nom, préfixe) : une facture arrivée par le Courrier (préfixe vide) ou par l'ajout direct (préfixe 00000000-…), par le VRAI chemin : rôle porte, voie de l'écran ; la base crée la fiche.
create or replace function pg_temp.arrivee(p_nom text, p_prefixe text default null) returns uuid language plpgsql as $$
declare v_ref text := coalesce(p_prefixe, gen_random_uuid()::text) || '/' || gen_random_uuid(); v_id uuid; v_f uuid;
begin
  perform pg_temp.entrer(current_setting('app.espace_id'), 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  set role porte;
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, facture_id into v_id, v_f;
  reset role;
  insert into t105 values (p_nom, v_f, v_id::text);
  return v_f;
end $$;
-- ancienne(nom) : une fiche sans arrivée notée (facture ancienne, ancien circuit).
create or replace function pg_temp.ancienne(p_nom text) returns uuid language plpgsql as $$
declare v_f uuid := gen_random_uuid();
begin
  perform pg_temp.brut(format('insert into public.factures_identite (id, espace_id, cree_le) values (%L, %L, now() - interval ''30 days'')', v_f, current_setting('app.espace_id')));
  insert into t105 values (p_nom, v_f, null);
  return v_f;
end $$;
-- scan(fiche, source, référence, extraction, erreur, minutes après maintenant, message) : un scan de lecture tel que l'écrit un lecteur (notre moteur, la relecture, l'ancien circuit).
create or replace function pg_temp.scan(p_f uuid, p_source text, p_ref text, p_extraction jsonb, p_erreur text, p_minutes int, p_message text default null) returns void language plpgsql as $$
begin
  perform pg_temp.brut(format('insert into public.factures_scans (espace_id, facture_id, source_nom, source_ref, extraction, extraction_erreur, email_message_id, cree_le, copie_le) values (%L, %L, %L, %L, %L, %L, %L, now() + make_interval(mins => %s), now() + make_interval(mins => %s))',
    current_setting('app.espace_id'), p_f, p_source, p_ref, p_extraction, p_erreur, p_message, p_minutes, p_minutes));
end $$;
-- cout(clé, lien, modèle, prix en euros, minutes, workflow) : une ligne de coût (prix vide = prix non donné).
create or replace function pg_temp.cout(p_cle text, p_lien text, p_modele text, p_eur numeric, p_minutes int, p_workflow text default 'lecture-factures') returns void language plpgsql as $$
begin
  perform pg_temp.brut(format('insert into public.couts_ia (espace_id, cle_fiche, lecture_ref, workflow, etape, modele, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref, cree_le, copie_le) values (%L, %L, %L, %L, ''lecture'', %L, %s, %s, %s, ''openrouter'', %L, now() + make_interval(mins => %s), now() + make_interval(mins => %s, secs => 1))',
    current_setting('app.espace_id'), p_cle, p_lien, p_workflow, p_modele, coalesce(p_eur::text, 'null'), case when p_eur is null then 'null' else '0.9' end, case when p_eur is null then 'null' else '''2026-12-01''' end,
    gen_random_uuid(), p_minutes, p_minutes));
end $$;
-- Lus sous le rôle porte (comme l'écran et l'assistant), dans l'espace courant.
create or replace function pg_temp.ev(p_f uuid) returns setof public.v_historique_facture language plpgsql as $$
begin
  set role porte;
  return query select * from public.v_historique_facture where facture_id = p_f order by quand desc, rang desc;
  reset role;
end $$;
create or replace function pg_temp.tot(p_f uuid) returns setof public.v_historique_facture_total language plpgsql as $$
begin
  set role porte;
  return query select * from public.v_historique_facture_total where facture_id = p_f;
  reset role;
end $$;
\ir aides.inc

-- ------------------------------------------------------------------ A.1 : la migration
do $$
begin
  perform pg_temp.egal((select data_type::text from information_schema.columns where table_schema = 'public' and table_name = 'couts_ia' and column_name = 'lecture_ref'), 'text', 'A.1 : couts_ia.lecture_ref existe (text)');
  perform pg_temp.egal((select is_nullable::text from information_schema.columns where table_schema = 'public' and table_name = 'couts_ia' and column_name = 'lecture_ref'), 'YES', 'A.1 : lecture_ref peut être vide');
  perform pg_temp.egal((select column_default::text from information_schema.columns where table_schema = 'public' and table_name = 'couts_ia' and column_name = 'lecture_ref'), null::text, 'A.1 : vide par défaut');
  perform pg_temp.egal((select count(*)::int from pg_constraint where conrelid = 'public.couts_ia'::regclass and pg_get_constraintdef(oid) ~ 'lecture_ref'), 1, 'A.1 : une seule contrainte lit lecture_ref (la longueur)');
  perform pg_temp.egal((select pg_get_constraintdef(oid) ~ 'char_length\(lecture_ref\) <= 120' from pg_constraint where conname = 'couts_ia_lecture_ref_longueur'), true, 'A.1 : longueur 120 au plus, aucune forme');
  perform pg_temp.egal(to_regprocedure('public.historique_facture()') is not null, true, 'A.1 : le repère existe');
  perform pg_temp.egal(public.historique_facture(), true, 'A.1 : le repère rend vrai');
  perform pg_temp.egal((select prosecdef from pg_proc where oid = 'public.historique_facture()'::regprocedure), false, 'A.1 : jamais « security definer »');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relname in ('v_historique_facture', 'v_historique_facture_total') and c.relnamespace = 'public'::regnamespace
                         and c.reloptions @> array['security_invoker=true']), 2, 'A.1 : les deux vues sont security_invoker');
  -- Les vues de l'outil extérieur gardent leur jointure par le message du courriel (105 ne les touche pas).
  perform pg_temp.egal(pg_get_viewdef('public.v_cout_ia_par_facture'::regclass) ~ 'email_message_id', true, 'A.1 : v_cout_ia_par_facture inchangée (jointure par le message)');
  perform pg_temp.egal(pg_get_viewdef('public.v_td_ia_appels'::regclass) ~ 'email_message_id', true, 'A.1 : v_td_ia_appels inchangée');
  perform pg_temp.egal(pg_get_viewdef('public.v_cout_ia_par_facture'::regclass) ~ 'lecture_ref', false, 'A.1 : v_cout_ia_par_facture ne lit pas le lien');
end $$;
-- Longueur : 121 caractères refusés, n'importe quelle forme acceptée (le propriétaire, déclencheurs coupés : seule la contrainte parle).
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  begin
    perform pg_temp.cout('x', repeat('r', 121), 'exemple/m', 0.01, 0);
    raise exception 'A.1 : un lien de 121 caractères devait être refusé';
  exception when check_violation then null;
  end;
  perform pg_temp.cout('forme-libre', 'n''importe quelle forme', 'exemple/m', 0.01, 0);
end $$;

-- ------------------------------------------------------------------ A.2 : les cas complets (espace-a)
select pg_temp.entrer('espace-a', 'alice@exemple.test');
-- F1 : arrivée par Courrier ; un échec ; une lecture à 3 appels (un sans prix) ; un essai payé sans scan ; une relecture à fond ; une relecture à fond refusée ; une relecture par notre code ; un coût non relié.
select pg_temp.arrivee('F1');
do $$
declare f uuid := pg_temp.id('F1'); a text := pg_temp.txt('F1');
begin
  perform pg_temp.scan(f, 'lecture:courrier', a || '/1', null, 'Lecture impossible : la réponse de l''IA est illisible.', 10);
  perform pg_temp.cout(f::text, a || '/1', 'exemple/modele-a', 0.01, 10);
  perform pg_temp.scan(f, 'lecture:courrier', a || '/2', '{"numero":"F-1"}', null, 20);
  perform pg_temp.cout(f::text, a || '/2', 'exemple/modele-a', 0.012, 19);
  perform pg_temp.cout(f::text, a || '/2', 'exemple/modele-b', 0.02, 20);
  perform pg_temp.cout(f::text, a || '/2', 'exemple/modele-c', null, 21);
  perform pg_temp.cout(f::text, a || '/3', 'exemple/modele-a', 0.004, 30);   -- (e) payé, aucun scan
  perform pg_temp.scan(f, 'relecture:fond', f || '/fond-1', '{"numero":"F-1"}', null, 40);
  perform pg_temp.cout(f::text, f || '/fond-1', 'exemple/modele-d', 0.03, 39, 'relecture-fond');
  perform pg_temp.cout(f::text, f || '/fond-2', 'exemple/modele-d', 0.025, 45, 'relecture-fond');   -- (e2) relecture à fond refusée : payée, aucun scan
  perform pg_temp.scan(f, 'relecture:facture', f || '/' || gen_random_uuid(), '{"numero":"F-1","lecture":"code"}', null, 50);
  perform pg_temp.cout(f::text, null, 'exemple/modele-a', 0.05, 5);   -- (h) un coût sans lien (lecture d'avant 105)
end $$;
do $$
declare f uuid := pg_temp.id('F1'); r record; v_n int := 0; v_ordre text;
begin
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(f)), 7, 'A.2 : F1 a 7 événements (arrivée, échec, lue, essai, relecture à fond, relecture à fond sans résultat, relecture par code)');
  -- (k) l'ordre : du plus récent au plus ancien, rang stable.
  select string_agg(genre || ':' || coalesce(resultat, '-') || ':' || rang, ' ' order by quand desc, rang desc) into v_ordre from pg_temp.ev(f);
  perform pg_temp.egal(v_ordre, 'relecture_code:par_code:7 essai_sans_resultat:sans_resultat_fond:6 relecture_fond:lue:5 essai_sans_resultat:sans_resultat:4 lecture:lue:3 lecture:echec:2 arrivee:-:1',
    'A.2 (k) : ordre et rang');
  -- (a) la lecture à trois appels.
  select * into r from pg_temp.ev(f) where genre = 'lecture' and resultat = 'lue';
  perform pg_temp.egal(r.cout_eur, 0.032::numeric, 'A.2 (a) : somme des prix connus');
  perform pg_temp.egal(r.nb_appels, 3, 'A.2 (a) : trois appels liés');
  perform pg_temp.egal(r.nb_appels_sans_cout, 1, 'A.2 (a) : un appel sans prix');
  perform pg_temp.egal(r.modeles, array['exemple/modele-a', 'exemple/modele-b', 'exemple/modele-c'], 'A.2 (a) : modèles dans l''ordre des appels');
  perform pg_temp.egal(r.cout_relie, true, 'A.2 (a) : coût relié');
  perform pg_temp.egal(r.document_suivant, false, 'A.2 (a) : pas un document suivant');
  -- (d) l'échec et sa raison.
  select * into r from pg_temp.ev(f) where resultat = 'echec';
  perform pg_temp.egal(r.raison, 'Lecture impossible : la réponse de l''IA est illisible.', 'A.2 (d) : la raison écrite');
  perform pg_temp.egal(r.cout_eur, 0.01::numeric, 'A.2 (d) : un échec payé garde son coût');
  -- (e) et (e2) les appels payés sans scan.
  select * into r from pg_temp.ev(f) where resultat = 'sans_resultat';
  perform pg_temp.egal(r.cout_eur, 0.004::numeric, 'A.2 (e) : essai sans résultat, son coût');
  perform pg_temp.egal(r.modeles, array['exemple/modele-a'], 'A.2 (e) : son modèle');
  select * into r from pg_temp.ev(f) where resultat = 'sans_resultat_fond';
  perform pg_temp.egal(r.cout_eur, 0.025::numeric, 'A.2 (e2) : relecture à fond sans résultat, distinguée');
  -- (f) la relecture à fond ; (f2) la relecture par notre code.
  select * into r from pg_temp.ev(f) where genre = 'relecture_fond';
  perform pg_temp.egal(r.cout_eur, 0.03::numeric, 'A.2 (f) : relecture à fond, son coût');
  perform pg_temp.egal(r.resultat, 'lue', 'A.2 (f) : lue');
  select * into r from pg_temp.ev(f) where genre = 'relecture_code';
  perform pg_temp.egal(r.cout_eur, 0::numeric, 'A.2 (f2) : relecture par notre code, 0 €');
  perform pg_temp.egal(r.cout_relie, true, 'A.2 (f2) : 0 € connu');
  perform pg_temp.egal(r.nb_appels, 0, 'A.2 (f2) : aucun appel');
  -- (g) l'arrivée n'est jamais une lecture.
  select * into r from pg_temp.ev(f) where genre = 'arrivee';
  perform pg_temp.egal(r.chemin, 'courriel', 'A.2 (g) : arrivée par le Courrier');
  perform pg_temp.egal(r.quand, (select cree_le from public.factures_scans where id = pg_temp.txt('F1')::uuid), 'A.2 (g) : l''heure du scan d''arrivée');
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(f) where genre = 'lecture' and resultat is distinct from 'echec' and resultat is distinct from 'lue'), 0, 'A.2 (g) : le scan d''arrivée (« lecture non branchée ») n''est pas une lecture en échec');
  -- (h) le total = toutes les lignes de coût de la facture, liées ou non.
  select * into r from pg_temp.tot(f);
  perform pg_temp.egal(r.cout_eur, 0.151::numeric, 'A.2 (h) : total de toutes les lignes de coût');
  perform pg_temp.egal(r.nb_appels, 8, 'A.2 (h) : huit appels');
  perform pg_temp.egal(r.nb_appels_sans_cout, 1, 'A.2 (h) : un appel sans prix');
  perform pg_temp.egal(r.cout_non_relie_eur, 0.05::numeric, 'A.2 (h) : la ligne sans lien');
  perform pg_temp.egal(r.cout_ancien_circuit_eur, 0::numeric, 'A.2 (h) : rien de l''ancien circuit');
  perform pg_temp.egal(r.nb_factures_meme_courriel, null::int, 'A.2 (h) : pas de message');
end $$;

-- F2 : ajout direct, lecture par notre code, AUCUNE ligne de coût → par_code, 0 €, relié. F3 : lecture par code complétée par l'IA (étape lignes), et une ancienne lecture par code sans lien.
select pg_temp.arrivee('F2', '00000000-0000-0000-0000-000000000000');
select pg_temp.arrivee('F3');
do $$
declare f2 uuid := pg_temp.id('F2'); f3 uuid := pg_temp.id('F3'); a3 text := pg_temp.txt('F3'); r record;
begin
  perform pg_temp.scan(f2, 'lecture:courrier', pg_temp.txt('F2') || '/1', '{"lecture":"code"}', null, 5);
  perform pg_temp.scan(f3, 'lecture:courrier', a3 || '/1', '{"lecture":"xml"}', null, 5);
  perform pg_temp.scan(f3, 'lecture:courrier', a3 || '/2', '{"lecture":"code"}', null, 8);
  perform pg_temp.cout(f3::text, a3 || '/2', 'exemple/modele-l', 0.006, 8);
  select * into r from pg_temp.ev(f2) where genre = 'lecture';
  perform pg_temp.egal(r.resultat, 'par_code', 'A.2 (b) : lecture par notre code');
  perform pg_temp.egal(r.cout_eur, 0::numeric, 'A.2 (b) : 0 €');
  perform pg_temp.egal(r.cout_relie, true, 'A.2 (b) : relié (aucune ligne de coût dans la facture)');
  perform pg_temp.egal((select chemin from pg_temp.ev(f2) where genre = 'arrivee'), 'depot', 'A.2 (g) : ajout direct = dépôt du fichier');
  perform pg_temp.egal((select count(*)::int from pg_temp.tot(f2)), 0, 'A.2 (b) : sans ligne de coût, aucune ligne de total');
  select * into r from pg_temp.ev(f3) where genre = 'lecture' and rang = 3;
  perform pg_temp.egal(r.resultat, 'code_et_ia', 'A.2 (b2) : lu par le code, complété par l''IA');
  perform pg_temp.egal(r.cout_eur, 0.006::numeric, 'A.2 (b2) : la somme des appels liés');
  select * into r from pg_temp.ev(f3) where genre = 'lecture' and rang = 2;
  perform pg_temp.egal(r.resultat, 'par_code', 'A.2 (b3) : ancienne lecture par code');
  perform pg_temp.egal(r.cout_relie, false, 'A.2 (b3) : la facture a des lignes de coût : on ne sait pas si l''IA a complété');
  perform pg_temp.egal(r.cout_eur, null::numeric, 'A.2 (b3) : coût inconnu, jamais 0');
end $$;

-- F4 : facture d'avant la migration (A.15) : une lecture et une relecture à fond, 4 lignes de coût toutes sans lien → rien de relié, tout le coût « non relié ». F5 : document suivant d'un PDF.
select pg_temp.arrivee('F4');
select pg_temp.arrivee('F5');
do $$
declare f4 uuid := pg_temp.id('F4'); f5 uuid := pg_temp.id('F5'); r record;
begin
  perform pg_temp.scan(f4, 'lecture:courrier', pg_temp.txt('F4') || '/1', '{"numero":"F-4"}', null, 5);
  perform pg_temp.scan(f4, 'relecture:fond', f4 || '/fond-1', '{"numero":"F-4"}', null, 9);
  perform pg_temp.cout(f4::text, null, 'exemple/modele-a', 0.01, 5);
  perform pg_temp.cout(f4::text, null, 'exemple/modele-b', 0.01, 5);
  perform pg_temp.cout(f4::text, null, 'exemple/modele-a', 0.005, 9, 'relecture-fond');
  perform pg_temp.cout(f4::text, null, 'exemple/modele-b', 0.005, 9, 'relecture-fond');
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(f4) where cout_relie), 1, 'A.2 (m) : seule l''arrivée est « reliée » ; aucune lecture');
  select * into r from pg_temp.ev(f4) where genre = 'lecture';
  perform pg_temp.egal(r.cout_eur, null::numeric, 'A.2 (c) : ancienne lecture par l''IA sans lien : coût vide');
  perform pg_temp.egal(r.cout_relie, false, 'A.2 (c) : non reliée');
  perform pg_temp.egal(r.resultat, 'lue', 'A.2 (c) : lue');
  select * into r from pg_temp.tot(f4);
  perform pg_temp.egal(r.cout_eur, 0.03::numeric, 'A.2 (m) : le total');
  perform pg_temp.egal(r.cout_non_relie_eur, r.cout_eur, 'A.2 (m) : tout le coût est non relié');
  -- (i) le document suivant (<scan>/<essai>/<rang>).
  perform pg_temp.scan(f5, 'lecture:courrier', gen_random_uuid() || '/1/2', '{"numero":"F-5"}', null, 5);
  select * into r from pg_temp.ev(f5) where genre = 'lecture';
  perform pg_temp.egal(r.document_suivant, true, 'A.2 (i) : document suivant d''un PDF');
  perform pg_temp.egal(r.cout_relie, false, 'A.2 (i) : son coût est compté sur la première fiche');
end $$;

-- F6 : ancien circuit, sans arrivée notée : un scan « courriel » avec un message, 2 lignes de coût rangées par ce message, 1 par l'identifiant. F7 et F8 : un même message pour deux factures.
-- F9 : une facture ancienne sans arrivée, sans message : chemin inconnu.
select pg_temp.ancienne('F6');
select pg_temp.ancienne('F7');
select pg_temp.ancienne('F8');
select pg_temp.ancienne('F9');
do $$
declare f6 uuid := pg_temp.id('F6'); f7 uuid := pg_temp.id('F7'); f8 uuid := pg_temp.id('F8'); f9 uuid := pg_temp.id('F9'); r record;
begin
  perform pg_temp.scan(f6, 'courriel', 'msg-1/pj-1', '{"numero":"F-6"}', null, -20, 'msg-1@exemple.test');
  perform pg_temp.cout('msg-1@exemple.test', null, 'exemple/modele-v', 0.02, -20, 'lecture');
  perform pg_temp.cout('msg-1@exemple.test', null, 'exemple/modele-v', 0.01, -20, 'lecture');
  perform pg_temp.cout(f6::text, null, 'exemple/modele-a', 0.004, -10);
  select * into r from pg_temp.tot(f6);
  perform pg_temp.egal(r.cout_eur, 0.034::numeric, 'A.2 (l) : message et identifiant, additionnés');
  perform pg_temp.egal(r.nb_appels, 3, 'A.2 (l) : trois lignes, aucune comptée deux fois');
  perform pg_temp.egal(r.cout_ancien_circuit_eur, 0.03::numeric, 'A.2 (l) : ancien circuit');
  perform pg_temp.egal(r.cout_non_relie_eur, 0.034::numeric, 'A.2 (l) : tout non relié');
  perform pg_temp.egal(r.nb_factures_meme_courriel, 1, 'A.2 (l) : un message, une facture');
  select * into r from pg_temp.ev(f6) where genre = 'arrivee';
  perform pg_temp.egal(r.chemin, 'courriel', 'A.2 (g) : ancien circuit avec un message = courriel');
  perform pg_temp.egal(r.quand, (select cree_le from public.factures_identite where id = f6), 'A.2 (g) : sans scan d''arrivée, la date de la fiche');
  select * into r from pg_temp.ev(f6) where genre = 'lecture';
  perform pg_temp.egal(r.resultat, 'lue', 'A.2 (l) : le scan de l''ancien circuit est une lecture');
  perform pg_temp.egal(r.modeles, null::text[], 'A.2 (l) : aucun modèle noté');
  perform pg_temp.scan(f7, 'courriel', 'msg-2/pj-1', '{"numero":"F-7"}', null, -20, 'msg-2@exemple.test');
  perform pg_temp.scan(f8, 'courriel', 'msg-2/pj-2', '{"numero":"F-8"}', null, -20, 'msg-2@exemple.test');
  perform pg_temp.cout('msg-2@exemple.test', null, 'exemple/modele-v', 0.04, -20, 'lecture');
  perform pg_temp.egal((select nb_factures_meme_courriel from pg_temp.tot(f7)), 2, 'A.2 (l) : message porté par deux factures (F7)');
  perform pg_temp.egal((select nb_factures_meme_courriel from pg_temp.tot(f8)), 2, 'A.2 (l) : message porté par deux factures (F8)');
  perform pg_temp.egal((select cout_eur from pg_temp.tot(f7)), 0.04::numeric, 'A.2 (l) : montré tel quel, pas divisé');
  perform pg_temp.egal((select cout_eur from pg_temp.tot(f8)), 0.04::numeric, 'A.2 (l) : montré tel quel sur chacune');
  perform pg_temp.egal((select coalesce(chemin, 'vide') from pg_temp.ev(f9)), 'vide', 'A.2 (g) : chemin d''arrivée inconnu');
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(f9)), 1, 'A.2 (g) : une fiche seule n''a que son arrivée');
end $$;

-- (j) deux espaces ne se voient pas : une facture de B, avec une lecture et un coût, est invisible depuis A (et l'inverse).
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.arrivee('B1');
do $$
declare b uuid := pg_temp.id('B1');
begin
  perform pg_temp.scan(b, 'lecture:courrier', pg_temp.txt('B1') || '/1', '{}', null, 5);
  perform pg_temp.cout(b::text, pg_temp.txt('B1') || '/1', 'exemple/modele-b', 0.02, 5);
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(b)), 2, 'A.2 (j) : B voit sa facture');
  perform pg_temp.egal((select count(*)::int from pg_temp.tot(b)), 1, 'A.2 (j) : B voit son total');
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(pg_temp.id('F1'))), 0, 'A.2 (j) : B ne voit rien de A');
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(pg_temp.id('B1'))), 0, 'A.2 (j) : A ne voit rien de B (événements)');
  perform pg_temp.egal((select count(*)::int from pg_temp.tot(pg_temp.id('B1'))), 0, 'A.2 (j) : A ne voit rien de B (total)');
  set role porte;
  perform pg_temp.egal((select count(*)::int from public.v_historique_facture where espace_id <> 'espace-a'), 0, 'A.2 (j) : aucune ligne d''un autre espace (événements)');
  perform pg_temp.egal((select count(*)::int from public.v_historique_facture_total where espace_id <> 'espace-a'), 0, 'A.2 (j) : aucune ligne d''un autre espace (total)');
  reset role;
end $$;

-- 111 (vue du 16/12/2026) : une relecture d'identité est une « relecture du SIREN », jamais une lecture complète ; son appel payé sans scan a son propre résultat.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.arrivee('FI');
do $$
declare f uuid := pg_temp.id('FI'); a text := pg_temp.txt('FI'); v_ordre text; r record;
begin
  perform pg_temp.scan(f, 'lecture:courrier', a || '/1', '{"numero":"FI-1"}', null, 10);
  perform pg_temp.cout(f::text, a || '/1', 'exemple/modele-a', 0.01, 9);
  perform pg_temp.scan(f, 'relecture:identite', f || '/' || f, '{"numero":"FI-1","relecture_identite":{}}', null, 20);
  perform pg_temp.cout(f::text, f || '/' || f, 'exemple/modele-e', 0.002, 19, 'relecture-identite');   -- lien = source_ref du scan (« <facture>/<scan affiché> »)
  perform pg_temp.cout(f::text, f || '/identite-2', 'exemple/modele-e', 0.003, 30, 'relecture-identite');   -- refusée : payée, aucun scan
  select string_agg(genre || ':' || coalesce(resultat, '-'), ' ' order by quand desc, rang desc) into v_ordre from pg_temp.ev(f);
  perform pg_temp.egal(v_ordre, 'essai_sans_resultat:sans_resultat_identite relecture_identite:lue lecture:lue arrivee:-', '111 : relecture d''identité et son essai sans résultat');
  select * into r from pg_temp.ev(f) where resultat = 'sans_resultat_identite';
  perform pg_temp.egal(r.cout_eur, 0.003::numeric, '111 : l''essai sans résultat garde son coût');
  select * into r from pg_temp.ev(f) where genre = 'relecture_identite';
  perform pg_temp.egal(r.cout_eur, 0.002::numeric, '111 : la relecture d''identité, son coût relié');
  reset role;
end $$;

-- ------------------------------------------------------------------ A.3 : les droits
do $$
declare v_role text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.couts_ia', 'select'), true, 'A.3 : porte lit couts_ia en entier (007 ; contrôlé, jamais donné par 105)');
  perform pg_temp.egal(has_table_privilege('porte', 'public.factures_scans', 'select'), true, 'A.3 : porte lit factures_scans en entier');
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_historique_facture', 'select') and has_table_privilege('porte', 'public.v_historique_facture_total', 'select'), true, 'A.3 : porte lit les deux vues');
  perform pg_temp.egal(has_function_privilege('porte', 'public.historique_facture()', 'execute'), true, 'A.3 : porte exécute le repère');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.historique_facture()', 'execute'), true, 'A.3 : robot_lecture exécute le repère');
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(v_role, 'public.v_historique_facture', 'select') or has_table_privilege(v_role, 'public.v_historique_facture_total', 'select'), false, 'A.3 : ' || v_role || ' ne lit pas les vues (après un rejeu de 007, puis 105)');
  end loop;
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    perform pg_temp.egal(has_function_privilege(v_role, 'public.historique_facture()', 'execute'), false, 'A.3 : ' || v_role || ' n''exécute pas le repère');
  end loop;
  perform pg_temp.egal(has_column_privilege('robot_lecture', 'public.couts_ia', 'lecture_ref', 'insert'), true, 'A.3 : robot_lecture peut écrire le lien');
end $$;
-- robot_lecture écrit vraiment une ligne de coût AVEC le lien (son rôle, sa voie).
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, source_nom, modele, jetons_entree, jetons_sortie, cout_eur, taux_usd_eur, date_taux, lecture_ref)
select null, id::text, null, 'lecture-factures', 'lecture', 'openrouter', 'exemple/modele', 10, 2, 0.001, 0.9, '2026-12-03', 'lien-robot/1' from t105 where nom = 'F2';
reset role;
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.couts_ia where lecture_ref = 'lien-robot/1' and par_ou = 'robot:lecture'), 1, 'A.3 : robot_lecture a écrit une ligne de coût avec le lien');
  -- Écrite sans scan en face : elle devient « essai sans résultat » ; la lecture par code de F2 n'est plus « reliée » (la facture a maintenant un coût).
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(pg_temp.id('F2')) where genre = 'essai_sans_resultat'), 1, 'A.3 : l''appel payé reste dans l''historique');
  perform pg_temp.egal((select cout_relie from pg_temp.ev(pg_temp.id('F2')) where genre = 'lecture'), false, 'A.3 : la lecture par code n''est plus sûre d''être sans IA');
end $$;
-- Les robots ne lisent pas les vues : essayé sous chaque rôle.
do $$
declare v_role text;
begin
  foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    execute format('set role %I', v_role);
    begin
      perform 1 from public.v_historique_facture limit 1;
      raise exception 'A.3 : % a pu lire v_historique_facture', v_role;
    exception when insufficient_privilege then null;
    end;
    begin
      perform 1 from public.v_historique_facture_total limit 1;
      raise exception 'A.3 : % a pu lire v_historique_facture_total', v_role;
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $$;

-- ------------------------------------------------------------------ A.1 : le retour arrière retire SEULEMENT les droits de porte ; 105 rejouée les remet
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- Avant le retour arrière : le compte et l'empreinte des liens, notés dans t105, comparés après.
insert into t105 (nom, txt)
select 'liens-avant', count(*)::text || ':' || coalesce(md5(string_agg(id::text || '=' || lecture_ref, ',' order by id)), '')
  from public.couts_ia where lecture_ref is not null
on conflict (nom) do update set txt = excluded.txt;
do $$ begin
  if split_part(pg_temp.txt('liens-avant'), ':', 1)::int = 0 then raise exception 'A.1 : aucun lien à comparer avant le retour arrière (le test ne prouverait rien)'; end if;
end $$;
\ir ../scripts/105-revenir.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_historique_facture', 'select') or has_table_privilege('porte', 'public.v_historique_facture_total', 'select'), false, 'A.1 : revenir retire la lecture des vues à porte');
  perform pg_temp.egal(has_function_privilege('porte', 'public.historique_facture()', 'execute'), false, 'A.1 : revenir retire le repère à porte');
  perform pg_temp.egal(has_function_privilege('robot_lecture', 'public.historique_facture()', 'execute'), true, 'A.1 : revenir ne touche pas robot_lecture');
  perform pg_temp.egal(to_regprocedure('public.historique_facture()') is not null and to_regclass('public.v_historique_facture') is not null and to_regclass('public.v_historique_facture_total') is not null, true, 'A.1 : revenir ne retire ni la fonction ni les vues');
  perform pg_temp.egal((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'couts_ia' and column_name = 'lecture_ref'), 1, 'A.1 : revenir ne retire pas la colonne');
  perform pg_temp.egal((select count(*)::text || ':' || coalesce(md5(string_agg(id::text || '=' || lecture_ref, ',' order by id)), '') from public.couts_ia where lecture_ref is not null),
                       pg_temp.txt('liens-avant'), 'A.1 : aucune ligne touchée (compte et empreinte des liens identiques)');
end $$;
\ir ../migrations/105_historique_facture.sql
\ir aides.inc
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_historique_facture', 'select') and has_function_privilege('porte', 'public.historique_facture()', 'execute'), true, 'A.1 : 105 rejouée remet les droits');
  perform pg_temp.egal((select count(*)::int from pg_temp.ev(pg_temp.id('F1'))), 7, 'A.1 : 105 rejouée ne change rien aux données');
end $$;
