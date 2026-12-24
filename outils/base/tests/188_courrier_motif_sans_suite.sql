-- 188 : le MOTIF du « Sans suite » (Courrier). Ce que la base garantit seule ; la porte est prouvée par tests/courrier-tri-regles.test.js et, sur une vraie base, par tester-porte.mjs (C3.9).
-- Données INVENTÉES. Chaque message commence par le numéro du critère (M.2 à M.7) ; « M.R » : droits, rejeux et retour arrière.
\ir aides.inc
create or replace function pg_temp.piece(p_espace text, p_cle text) returns uuid language plpgsql as $$
declare v_b uuid; v_c uuid; v uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice@exemple.test');
  select b.id into v_b from public.courrier_boites b where b.code = 'm188' and b.espace_id = p_espace;
  if v_b is null then
    insert into public.courrier_boites (code, adresse, nom_secret)
    values ('m188', 'assistant-m188@exemple.test', upper(replace(p_espace, '-', '')) || '_COURRIER_IMAP_M188') returning id into v_b;
  end if;
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet, expediteur_brut, expediteur_nom, corps_texte)
  values (v_b, md5(p_cle) || md5(p_cle || '-bis'), 'message_id', now(), p_cle, 'Fournisseur Exemple <compta@exemple.test>', 'Fournisseur Exemple', 'Bonjour (inventé)') returning id into v_c;
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path)
  values (v_c, 1, 'piece.pdf', 'application/pdf', 1234, 'courrier/1/' || md5(v_c::text) || '/1') returning id into v;
  return v;
end $$;
-- La requête d'un tri avec motif, comme la porte l'écrit (sans proposition) ; `trier` la joue et rend l'identifiant.
create or replace function pg_temp.sql_tri(p_piece uuid, p_etiquette text, p_motif text) returns text language sql as $$
  select format('insert into public.courrier_tris (courriel_id, piece_id, etiquette, motif) select p.courriel_id, p.id, %L, %L from public.courrier_pieces p where p.id = %L returning id', p_etiquette, p_motif, p_piece)
$$;
create or replace function pg_temp.trier(p_piece uuid, p_etiquette text, p_motif text) returns uuid language plpgsql as $$
declare v uuid;
begin execute pg_temp.sql_tri(p_piece, p_etiquette, p_motif) into v; return v; end $$;
create or replace function pg_temp.motif_vu(p_piece uuid) returns text language sql as $$ select v.tri_motif from public.v_courrier v where v.piece_id = p_piece $$;
-- Les droits de chaque rôle sur la table (et ses colonnes) et sur les deux vues, en un texte.
create or replace function pg_temp.droits() returns text language sql as $$
  select string_agg(r || ':' || o || ':' || d || '=' || case when r = 'public'
           then exists (select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.oid = ('public.' || o)::regclass and a.grantee = 0 and a.privilege_type = upper(d))
           else has_table_privilege(r, 'public.' || o, d) end, ' ' order by r, o, d)
    from unnest(array['porte', 'robot_courrier', 'robot_reflets', 'indicateurs', 'public']) r,
         unnest(array['courrier_tris', 'v_courrier', 'v_courrier_compteurs']) o, unnest(array['select', 'insert', 'update', 'delete']) d
$$;
create or replace function pg_temp.a_motif() returns boolean language sql as $$
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'v_courrier' and column_name = 'tri_motif')
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-a');
select pg_temp.entrer('espace-b', 'alice@exemple.test');
select public.courrier_preparer_espace('espace-b');
select set_config('t.b1', pg_temp.piece('espace-b', 'motif-b1')::text, false);
select set_config('t.p' || n, pg_temp.piece('espace-a', 'motif-p' || n)::text, false) from generate_series(1, 5) n;

set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);

-- ------------------------------------------------------------------ M.2 et M.3 : gardé avec SON tri ; une correction = un tri de plus ; la vue montre le motif du dernier tri seulement
do $$
declare p1 uuid := current_setting('t.p1')::uuid; p2 uuid := current_setting('t.p2')::uuid; v1 uuid; v_bilan text; v_compte text;
begin
  v1 := pg_temp.trier(p1, 'sans_suite', 'Ce n’est pas une facture : c’est un relevé de compte.');
  perform pg_temp.egal(pg_temp.motif_vu(p1), 'Ce n’est pas une facture : c’est un relevé de compte.', 'M.2 : le motif se relit dans v_courrier');
  perform pg_temp.egal((select t.cree_par || '/' || t.par_ou from public.courrier_tris t where t.id = v1), 'alice@exemple.test/ecran', 'M.2 : avec la personne et la voie');
  perform pg_temp.doit_echouer(format('update public.courrier_tris set motif = %L where id = %L', 'Autre', v1), 'MESSAGE:permission denied');
  perform pg_temp.trier(p1, 'sans_suite', 'Doublon.');
  perform pg_temp.egal(pg_temp.motif_vu(p1), 'Doublon.', 'M.2 : le motif du DERNIER tri');
  perform pg_temp.trier(p1, 'facture', null);
  perform pg_temp.egal(pg_temp.motif_vu(p1), null::text, 'M.2 : le dernier tri n''a pas de motif : rien n''est montré');
  perform pg_temp.egal((select string_agg(coalesce(t.motif, '-'), '|' order by t.ordre) from public.courrier_tris t where t.piece_id = p1),
    'Ce n’est pas une facture : c’est un relevé de compte.|Doublon.|-', 'M.2 : les anciens tris gardent leur phrase');
  -- M.3 : la requête d'avant (sans la colonne) marche toujours.
  insert into public.courrier_tris (courriel_id, piece_id, etiquette) select p.courriel_id, p.id, 'sans_suite' from public.courrier_pieces p where p.id = p2;
  perform pg_temp.egal((select v.tri_etiquette || '/' || coalesce(v.tri_motif, 'vide') || '/' || v.a_valider from public.v_courrier v where v.piece_id = p2), 'sans_suite/vide/false', 'M.3 : sans motif, comme avant');
end $$;

-- ------------------------------------------------------------------ M.4 : les bornes de la base
do $$
declare p3 uuid := current_setting('t.p3')::uuid; m text;
begin
  foreach m in array array['', ' ', ' au bord', 'au bord ', repeat('é', 501), E'deux\nlignes', E'une\ttabulation', E'effacé\x7f'] loop
    perform pg_temp.doit_echouer(pg_temp.sql_tri(p3, 'sans_suite', m), 'MESSAGE:courrier_tris_motif_liste');
  end loop;
  perform pg_temp.egal((select count(*)::int from public.courrier_tris where piece_id = p3), 0, 'M.4 : un refus n''écrit aucun tri');
  perform pg_temp.trier(p3, 'sans_suite', repeat('é', 500));
  perform pg_temp.egal(char_length(pg_temp.motif_vu(p3)), 500, 'M.4 : 500 caractères acceptés');
end $$;

-- ------------------------------------------------------------------ M.6 et M.7 : refusé hors d'une étiquette du Courrier, et pour le robot (par sa « personne » ou par sa voie)
do $$
declare p4 uuid := current_setting('t.p4')::uuid;
begin
  perform pg_temp.doit_echouer(pg_temp.sql_tri(p4, 'facture', 'Pourquoi'), 'motif_hors_sans_suite');
  perform pg_temp.doit_echouer(pg_temp.sql_tri(p4, 'bl', 'Pourquoi'), 'motif_hors_sans_suite');
  perform set_config('app.par_ou', 'robot:courrier', false);
  perform pg_temp.egal(public.par_ou_courant(), 'robot:courrier', 'M.7 : la voie du robot est bien posée');
  -- 071 refuse déjà un tri du robot sans règle, et passe avant (ordre alphabétique) : le motif est donc jugé seul plus bas, 071 mis de côté.
  perform pg_temp.doit_echouer(pg_temp.sql_tri(p4, 'sans_suite', 'Pourquoi'), 'tri_automatique_refuse');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*)::int from public.courrier_tris where piece_id = p4), 0, 'M.6 : aucun tri écrit');
end $$;
reset role;
begin;
alter table public.courrier_tris disable trigger courrier_tris_automatique;
set local role porte;
do $$
declare p4 uuid := current_setting('t.p4')::uuid;
begin
  perform set_config('app.par_ou', 'robot:courrier', true);
  perform pg_temp.doit_echouer(pg_temp.sql_tri(p4, 'sans_suite', 'Pourquoi'), 'motif_hors_sans_suite');
  perform set_config('app.par_ou', 'ecran', true);
  perform set_config('app.utilisateur', 'robot:courrier', true);
  perform pg_temp.doit_echouer(pg_temp.sql_tri(p4, 'sans_suite', 'Pourquoi'), 'motif_hors_sans_suite');
end $$;
rollback;

-- ------------------------------------------------------------------ Espaces étanches : A ne voit pas le motif de B
set role porte;
select pg_temp.entrer('espace-b', 'bob@exemple.test');
select pg_temp.trier(current_setting('t.b1')::uuid, 'sans_suite', 'Motif de B');
select pg_temp.egal(pg_temp.motif_vu(current_setting('t.b1')::uuid), 'Motif de B', 'M.2 : B voit le sien');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_courrier where tri_motif = 'Motif de B') + (select count(*)::int from public.courrier_tris where motif = 'Motif de B'), 0, 'M.2 : A ne voit pas le motif de B');
reset role;
-- L'ajout seul tient aussi pour le propriétaire des tables.
select pg_temp.doit_echouer(format('update public.courrier_tris set motif = %L where piece_id = %L', 'Autre', current_setting('t.p1')), null);

-- ------------------------------------------------------------------ M.R : droits (188 n'en donne aucun), mode d'emploi
select pg_temp.egal(pg_temp.droits() ~ '(robot_courrier|robot_reflets|indicateurs|public):[a-z_]+:[a-z]+=true', false, 'M.R : robots, indicateurs et public : aucun droit');
select pg_temp.egal((select string_agg(x, ' ' order by x) from regexp_split_to_table(pg_temp.droits(), ' ') x where x like 'porte:%=true'),
  'porte:courrier_tris:insert=true porte:courrier_tris:select=true porte:v_courrier:select=true porte:v_courrier_compteurs:select=true', 'M.R : porte : lire et ajouter, rien d''autre');
select pg_temp.egal(has_function_privilege('porte', 'public.courrier_tri_motif_borne()', 'execute'), false, 'M.R : le cadenas ne s''appelle pas');
select pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = 'public.courrier_tri_motif_borne()'::regprocedure), false, 'M.R : pas de « security definer »');
select pg_temp.entrer(public.espace_modele(), 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from public.mode_emploi_champs where objet = 'courrier_tris' and champ = 'motif' and espace_id = public.espace_modele()), 1, 'M.R : le mode d''emploi a la ligne courrier_tris.motif');
select pg_temp.entrer('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ M.R : rejeux (188 deux fois, puis 055, 056, 057), retour arrière deux fois, puis 188 de nouveau
create temp table avant188 as select pg_temp.droits() as droits, (select string_agg(to_jsonb(t)::text, '|' order by t.espace_id, t.ordre) from public.courrier_tris t) as tris;
\ir ../migrations/188_courrier_motif_sans_suite.sql
\ir ../migrations/188_courrier_motif_sans_suite.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/055_tables_courrier.sql
\ir ../migrations/056_tri_regles_courrier.sql
\ir ../migrations/057_pont_achats_courrier.sql
\ir ../migrations/071_courrier_tri_automatique.sql
select pg_temp.egal(pg_temp.a_motif(), true, 'M.R : 055, 056 et 057 rejouées : tri_motif est toujours là');
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select pg_temp.egal((select string_agg(to_jsonb(t)::text, '|' order by t.espace_id, t.ordre) from public.courrier_tris t), (select tris from avant188), 'M.R : aucune ligne de courrier_tris touchée par les rejeux');
select pg_temp.egal(pg_temp.droits(), (select droits from avant188), 'M.R : mêmes droits après les rejeux');

\ir ../scripts/188-revenir.sql
\ir ../scripts/188-revenir.sql
select pg_temp.egal(pg_temp.a_motif(), false, 'M.R : retour arrière : la vue n''a plus tri_motif');
select pg_temp.egal((select string_agg(to_jsonb(t)::text, '|' order by t.espace_id, t.ordre) from public.courrier_tris t), (select tris from avant188), 'M.R : retour arrière : la colonne et les phrases restent');
select pg_temp.egal(pg_temp.droits(), (select droits from avant188), 'M.R : retour arrière : mêmes droits');
select pg_temp.egal(to_regprocedure('public.courrier_tri_motif_borne()') is null, true, 'M.R : retour arrière : le cadenas est parti');
set role porte;
select pg_temp.egal((select count(*) > 0 from public.v_courrier) and (select tous > 0 from public.v_courrier_compteurs), true, 'M.R : retour arrière : porte lit toujours les deux vues');
reset role;

\ir ../migrations/188_courrier_motif_sans_suite.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.egal(char_length(pg_temp.motif_vu(current_setting('t.p3')::uuid)), 500, 'M.R : 188 de nouveau : les phrases se relisent');
select pg_temp.doit_echouer(pg_temp.sql_tri(current_setting('t.p5')::uuid, 'facture', 'Pourquoi'), 'motif_hors_sans_suite');
reset role;
select pg_temp.egal(pg_temp.droits(), (select droits from avant188), 'M.R : 188 de nouveau : mêmes droits');
