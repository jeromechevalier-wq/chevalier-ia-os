-- 27 : le code d'un chantier ne se modifie jamais (migration 025, A40, décision de Jérôme du 29/11/2026). Données INVENTÉES (espaces espace-a / espace-b,
-- e-mails @exemple.test). Numéro 27 : le 26 est pris par une PR encore ouverte (IBAN malgré l'alerte).
-- A40-6 : à la création sans code, la base donne CH-0001, CH-0002… (par espace) ; avec un code choisi, il est gardé (A40-6 bis).
-- A40-7 : modifier_chantier avec un autre code → refus cle_metier_figee ; avec le même code → permis ; sans code → le reste se modifie.
-- A40-8 : une écriture directe (rôle porte, puis robot_reflets = n8n) qui change le code → refus ; archiver ne touche pas au code.
-- A40-9 : une migration (app.utilisateur = 'migration') jouée par le compte propriétaire peut réécrire ; sous le rôle porte, non.
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
set role porte;

-- ------------------------------------------------------------------ A40-6 : le code est donné par la base
select pg_temp.entrer('espace-a', 'alice-a40@exemple.test');
create temp table ch_a40 (id uuid, quoi text);
grant select, insert on ch_a40 to public;
do $$
declare v1 uuid; v2 uuid;
begin
  v1 := public.creer_chantier('Chantier A40 un', null, null, null, null, 'en_preparation', null, null, 'alice-a40@exemple.test');
  v2 := public.creer_chantier('Chantier A40 deux', '   ', null, null, null, 'en_preparation', null, null, 'alice-a40@exemple.test');
  insert into ch_a40 values (v1, 'un'), (v2, 'deux');
  if (select code from public.chantiers where id = v1) !~ '^CH-[0-9]{4,}$' then raise exception 'A40-6 : code automatique attendu'; end if;
  perform pg_temp.egal(
    substring((select code from public.chantiers where id = v2) from 4)::int - substring((select code from public.chantiers where id = v1) from 4)::int,
    1, 'A40-6 : le code suivant');
end $$;

-- A40-6 bis (décision prise seul, à confirmer par Jérôme) : à la création, un code choisi est accepté tel quel ; ensuite il ne change plus.
do $$
declare v3 uuid;
begin
  v3 := public.creer_chantier('Chantier A40 trois', 'A40-CHOISI', null, null, null, 'en_preparation', null, null, 'alice-a40@exemple.test');
  perform pg_temp.egal((select code from public.chantiers where id = v3), 'A40-CHOISI', 'A40-6 bis : le code choisi à la création est gardé');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, %L, %L)', v3, '{"code":"A40-AUTRE"}', 'alice-a40@exemple.test'), 'cle_metier_figee');
  perform pg_temp.egal((select code from public.chantiers where id = v3), 'A40-CHOISI', 'A40-6 bis : puis il ne change plus');
end $$;

-- ------------------------------------------------------------------ A40-7 : modifier_chantier
do $$
declare v uuid := (select id from ch_a40 where quoi = 'un'); v_code text := (select code from public.chantiers where id = (select id from ch_a40 where quoi = 'un'));
begin
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, %L, %L)', v, '{"code":"CH-9999"}', 'alice-a40@exemple.test'), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, %L, %L)', v, '{"code":"autre","nom":"Renommé"}', 'alice-a40@exemple.test'), 'cle_metier_figee');
  -- Un code vide reste refusé comme avant (005), avant même le cadenas.
  perform pg_temp.doit_echouer(format('select public.modifier_chantier(%L, %L, %L)', v, '{"code":""}', 'alice-a40@exemple.test'), 'chantier_code_obligatoire');
  perform pg_temp.egal((select code from public.chantiers where id = v), v_code, 'A40-7 : le code n''a pas bougé');
  perform pg_temp.egal((select nom from public.chantiers where id = v), 'Chantier A40 un', 'A40-7 : rien n''a été écrit (refus entier)');
  -- Le même code : permis (rien ne change).
  perform public.modifier_chantier(v, jsonb_build_object('code', v_code, 'client', 'Client A40'), 'alice-a40@exemple.test');
  -- Sans code : le reste se modifie.
  perform public.modifier_chantier(v, '{"nom":"Chantier A40 renommé","budget_ht":100}', 'alice-a40@exemple.test');
  perform pg_temp.egal((select nom || '|' || client || '|' || budget_ht::text || '|' || code from public.chantiers where id = v),
                       'Chantier A40 renommé|Client A40|100.00|' || v_code, 'A40-7 : nom, client et budget changent, le code reste');
end $$;

-- ------------------------------------------------------------------ A40-8 : écriture directe (porte, puis n8n)
do $$
declare v uuid := (select id from ch_a40 where quoi = 'deux');
begin
  perform pg_temp.doit_echouer(format('update public.chantiers set code = %L where id = %L', 'CH-7777', v), 'cle_metier_figee');
  perform pg_temp.doit_echouer(format('update public.chantiers set code = lower(code) where id = %L', v), 'cle_metier_figee');
  -- Archiver puis désarchiver : le code ne bouge pas, rien n'est refusé.
  perform public.modifier_chantier(v, '{"archive":true}', 'alice-a40@exemple.test');
  perform public.modifier_chantier(v, '{"archive":false}', 'alice-a40@exemple.test');
end $$;
reset role;
set role robot_reflets;
select pg_temp.entrer('espace-a', 'n8n');
do $$
declare v uuid := (select id from ch_a40 where quoi = 'deux');
begin
  perform pg_temp.doit_echouer(format('update public.chantiers set code = %L where id = %L', 'CH-7778', v), 'cle_metier_figee');
  update public.chantiers set nom = 'Chantier A40 deux (n8n)' where id = v;   -- le reste : comme avant
  perform pg_temp.egal((select nom from public.chantiers where id = v), 'Chantier A40 deux (n8n)', 'A40-8 : n8n renomme toujours');
end $$;
reset role;

-- ------------------------------------------------------------------ A40-9 : une migration peut réécrire ; une requête qui se dit « migration » sous la porte, non
set role porte;
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.doit_echouer(format('update public.chantiers set code = %L where id = %L', 'CH-8888', (select id from ch_a40 where quoi = 'deux')), 'cle_metier_figee');
reset role;
select pg_temp.entrer('espace-a', 'migration');
do $$
declare v uuid := (select id from ch_a40 where quoi = 'deux'); v_code text;
begin
  v_code := (select code from public.chantiers where id = v);
  update public.chantiers set code = 'CH-8888' where id = v;
  perform pg_temp.egal((select code from public.chantiers where id = v), 'CH-8888', 'A40-9 : la migration réécrit');
  update public.chantiers set code = v_code where id = v;   -- remis comme avant
end $$;

-- Le contrôle des clés métier est vide (plus rien « en attente ») et le registre déclare la clé.
select pg_temp.entrer('', '');
do $$ begin
  perform pg_temp.egal((select array_to_string(cle_metier, '+') from public.registre_tables where nom_table = 'chantiers'), 'code', 'A40 : clé déclarée au registre');
  perform pg_temp.egal((select count(*) from public.controle_cles_metier()), 0::bigint, 'A40 : contrôle vide');
  perform pg_temp.egal((select modifiable from public.mode_emploi_champs where objet = 'chantiers' and champ = 'code'), 'non', 'A40 : mode d''emploi « non »');
end $$;

-- ------------------------------------------------------------------ 025 rejouée sur une base remplie ne change rien
create temp table avant_025 as
  select (select count(*) from pg_trigger where tgname = 'ac_cle_metier') as gardes,
         (select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null) as mode;
\ir ../migrations/025_code_chantier_fige.sql
do $$ begin
  perform pg_temp.egal((select count(*) from pg_trigger where tgname = 'ac_cle_metier'), (select gardes from avant_025), 'A40 : mêmes déclencheurs au rejeu');
  perform pg_temp.egal((select string_agg(objet || '.' || champ || ':' || modifiable || ':' || coalesce(phrase_cadenas, ''), '|' order by objet, champ) from public.mode_emploi_champs where archive_le is null),
                       (select mode from avant_025), 'A40 : même mode d''emploi au rejeu');
end $$;
