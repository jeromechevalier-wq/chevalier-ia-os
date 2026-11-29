-- 29 : la case « fournisseur d'essai » (migration 027, PR A41 du 29/11/2026). Numéro : 26, 27 et 28 sont pris par des PR ouvertes.
-- Données INVENTÉES (SIREN de test valides, espaces espace-a / espace-b, e-mails @exemple.test).
-- A41-6a : la colonne naît fausse pour tous (aucune ligne réécrite) ; l'écran coche et décoche ; le journal ne parle d'« essai » que s'il change.
-- A41-6b : « essai » refusé hors de l'écran (n8n, assistant, appel sans par où) et s'il n'est pas un booléen ; rien n'est écrit.
-- A41-6b : écriture DIRECTE de la case (porte, n8n, insert à vrai) refusée par le verrou ac_essai_garde.
-- A41-6c : cloisonnement A/B ; droits inchangés ; mode d'emploi « non » ; 027 rejouée ne change rien.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7300002');
grant select on ids_a, ids_b to public;

-- ------------------------------------------------------------------ A41-6a : cocher et décocher par l'écran
select pg_temp.entrer('espace-a', 'jerome@exemple.test');
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_n int;
begin
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where essai), 0, 'A41-6a : la colonne naît fausse (aucune ligne réécrite)');
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), true, 'A41-6a : l''écran coche');
  perform pg_temp.egal((select avant::text || '|' || apres::text from public.journal_modifications
                         where table_nom = 'fournisseurs' and enregistrement_id = v_four and action = 'modification' order by id desc limit 1),
                       '{"nom": "Fournisseur MARQA", "email": null, "essai": false}|{"nom": "Fournisseur MARQA", "email": null, "essai": true}', 'A41-6a : journal avec l''avant');
  -- Rien de changé : rien d'écrit.
  v_n := (select count(*)::int from public.journal_modifications);
  perform public.modifier_fournisseur(v_four, '{"essai": true}', 'jerome@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A41-6a : rien de changé = rien d''écrit');
  -- Le nom seul : le journal garde la forme de 021 (pas d'« essai »).
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA essai"}', 'jerome@exemple.test');
  perform pg_temp.egal((select avant::text || '|' || apres::text from public.journal_modifications
                         where table_nom = 'fournisseurs' and enregistrement_id = v_four and action = 'modification' order by id desc limit 1),
                       '{"nom": "Fournisseur MARQA", "email": null}|{"nom": "Fournisseur MARQA essai", "email": null}', 'A41-6a : journal sans « essai » s''il ne change pas');
  perform public.modifier_fournisseur(v_four, '{"essai": false}', 'jerome@exemple.test');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), false, 'A41-6a : l''écran décoche');
end $$;

-- ------------------------------------------------------------------ A41-6b : refus
do $$
declare v_four uuid := (select fournisseur_id from ids_a); v_n int;
begin
  v_n := (select count(*)::int from public.journal_modifications);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": "oui"}', 'jerome@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": null}', 'jerome@exemple.test'), 'champs_invalides');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": 1}', 'jerome@exemple.test'), 'champs_invalides');
  -- Voie de l'assistant : refusée par la base aussi.
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": true}', 'jerome@exemple.test'), 'essai_reserve');
  -- Sans « par où » (appel direct) : refusée.
  perform set_config('app.par_ou', '', false);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": true}', 'jerome@exemple.test'), 'essai_reserve');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((select count(*)::int from public.journal_modifications), v_n, 'A41-6b : rien d''écrit après les refus');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), false, 'A41-6b : la case n''a pas bougé');
end $$;

-- Écriture DIRECTE de la case (hors de la fonction), même par l'écran : refusée par le verrou ; le nom, lui, s'écrit toujours (verrou sur la seule case).
do $$
declare v_four uuid := (select fournisseur_id from ids_a);
begin
  perform pg_temp.doit_echouer(format('update public.fournisseurs set essai = true where id = %L', v_four), 'essai_reserve');
  perform pg_temp.egal((select essai from public.fournisseurs where id = v_four), false, 'A41-6b : update direct refusé');
  perform pg_temp.robot('n8n');
  perform pg_temp.doit_echouer(format('update public.fournisseurs set essai = true where id = %L', v_four), 'essai_reserve'); -- le verrou (relecture Fable de la PR 830 : le code précis, pas « n'importe quelle erreur »)
  perform pg_temp.redevenir('porte', 'jerome@exemple.test');
end $$;
reset role;
do $$ begin
  -- Même le propriétaire de la base (hors de la fonction) : refusé.
  perform pg_temp.doit_echouer(format('update public.fournisseurs set essai = true where id = %L', (select fournisseur_id from ids_a)), 'essai_reserve');
end $$;
set role porte;

-- n8n (rôle robot_reflets) : la case lui est refusée ; le nom passe toujours (comme 021).
do $$
declare v_four uuid := (select fournisseur_id from ids_a);
begin
  perform pg_temp.robot('n8n');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"essai": true}', 'n8n'), 'essai_reserve');
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', v_four, '{"nom": "X", "essai": true}', 'n8n'), 'essai_reserve');
  perform public.modifier_fournisseur(v_four, '{"nom": "Fournisseur MARQA par n8n"}', 'n8n');
  perform pg_temp.egal((select nom || '|' || essai::text from public.fournisseurs where id = v_four), 'Fournisseur MARQA par n8n|false', 'A41-6b : n8n garde le nom, jamais la case');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.redevenir('porte', 'jerome@exemple.test');
end $$;

-- ------------------------------------------------------------------ A41-6c : cloisonnement A/B
select pg_temp.entrer('espace-b', 'jerome@exemple.test');
do $$ begin
  perform pg_temp.doit_echouer(format('select public.modifier_fournisseur(%L, %L, %L)', (select fournisseur_id from ids_a), '{"essai": true}', 'jerome@exemple.test'), 'fournisseur_introuvable');
  perform public.modifier_fournisseur((select fournisseur_id from ids_b), '{"essai": true}', 'jerome@exemple.test');
end $$;
select pg_temp.entrer('espace-a', 'jerome@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.fournisseurs where essai), 0, 'A41-6c : la case de B invisible depuis A');
end $$;

-- ------------------------------------------------------------------ A41-6c : droits, mode d'emploi
reset role;
do $$
declare r text; f text := 'public.modifier_fournisseur(uuid, jsonb, text, uuid)';
begin
  if has_function_privilege('public', f, 'EXECUTE') or has_function_privilege('indicateurs', f, 'EXECUTE') then raise exception 'Droits : % trop ouverte', f; end if;
  foreach r in array array['porte', 'robot_reflets'] loop
    if not has_function_privilege(r, f, 'EXECUTE') then raise exception 'Droits : % refusée à %', f, r; end if;
  end loop;
  perform pg_temp.egal((select modifiable || ':' || coalesce(phrase_cadenas, '') from public.mode_emploi_champs where objet = 'fournisseurs' and champ = 'essai' and archive_le is null),
                       'non:Seul l''administrateur coche cette case, depuis la fiche du fournisseur.', 'A41-6c : mode d''emploi');
  perform pg_temp.egal((select count(*)::int from pg_trigger where tgrelid = 'public.fournisseurs'::regclass and tgname = 'ac_essai_garde'), 1, 'A41-6c : un seul verrou');
  perform pg_temp.egal((select attnotnull and pg_get_expr(d.adbin, d.adrelid) = 'false' from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                         where a.attrelid = 'public.fournisseurs'::regclass and a.attname = 'essai'), true, 'A41-6c : non nulle, faux par défaut');
end $$;

-- ------------------------------------------------------------------ A41-6c : 027 rejouée sur une base remplie ne change rien
create temp table avant_027 as
  select (select count(*) from public.journal_modifications) as journal,
         (select string_agg(id::text || ':' || nom || ':' || essai::text, ',' order by id) from public.fournisseurs) as fournisseurs,
         (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null) as mode;
\ir ../migrations/027_fournisseur_essai.sql
do $$ begin
  perform pg_temp.egal((select (select count(*) from public.journal_modifications) = journal
                               and (select string_agg(id::text || ':' || nom || ':' || essai::text, ',' order by id) from public.fournisseurs) is not distinct from fournisseurs
                               and (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null) is not distinct from mode
                          from avant_027), true, 'A41-6c : 027 rejouée ne perd ni n''écrit rien');
end $$;
