-- 33 : valider_rapprochement ne ment plus et ne casse plus un groupe (migration 031, PR A59 + A60 du 29/11/2026). Données INVENTÉES.
-- A59-1 : une suggestion de l'IA vers R1 validée vers R2 : suggere_par_ia passe à faux ; validée vers R1 (même référence) : il reste vrai.
-- A59-4 : une suggestion de 2 articles (A, B) ; A est validé ailleurs : la suggestion de B est archivée (pas refusée), B revient dans
--         catalogue_a_rapprocher, une ligne « archiver » au journal signée par la personne, l'ancienne référence se désactive.
-- A60-1 : un article d'un groupe validé de 2, validé vers un autre groupe : refusé (groupe_un_seul_article), rien n'a bougé.
-- A60-2 : un article d'un groupe validé de 3 : accepté (il en reste 2). A60-3 : un article « Seul » : accepté, sa référence se désactive.
-- A60-4 : revalider vers la même référence (autre coefficient) dans un groupe de 2 : accepté.
-- A59-5 : contrôles d'espace (article ou référence d'un autre espace : refusé, rien ne bouge chez l'autre) et de droits (porte oui, public non : droits inchangés).
\ir aides.inc

set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7330001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7330001');
create temp table g33 (nom text primary key, id uuid not null);
grant select, insert on ids_a, ids_b, g33 to public;
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');

-- Références et articles. Validés : g1, g2 sur R2 ; h1, h2, h3 sur R3 ; e1 seul sur RSEUL. Suggestions de l'IA : s1 sur RS1 (avec t1, pour
-- qu'elle soit un vrai groupe à l'écran) ; u1, u2 sur RU ; v1, v2 sur RV ; w1 validé seul + w2 suggéré sur RW.
do $$
declare
  v_four uuid := (select fournisseur_id from ids_a); v_qui text := 'alice-marqa@exemple.test';
  v_nom text; v_ref uuid;
begin
  foreach v_nom in array array['R2', 'R3', 'RSEUL', 'RS1', 'RS2', 'RU', 'RV', 'RW', 'RCIBLE'] loop
    insert into g33 values (v_nom, public.creer_article_reference('Référence ' || v_nom || ' MARQA', 'kg', v_qui));
  end loop;
  foreach v_nom in array array['g1', 'g2', 'h1', 'h2', 'h3', 'e1', 's1', 't1', 'u1', 'u2', 'v1', 'v2', 'w1', 'w2', 'x1'] loop
    insert into g33 values (v_nom, public.article_pour_ligne(v_four, 'REF-33-' || v_nom, 'Article ' || v_nom, 'kg', null, null, v_qui, null));
  end loop;
end $$;

create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from g33 where nom = p $$;
create or replace function pg_temp.ref_de(p text) returns uuid language sql as $$
  select article_reference_id from public.rapprochements_articles where article_fournisseur_id = pg_temp.id(p) $$;
create or replace function pg_temp.valides(p_ref text) returns int language sql as $$
  select count(*)::int from public.rapprochements_articles where article_reference_id = pg_temp.id(p_ref) and valide_le is not null $$;
create or replace function pg_temp.ia(p text) returns boolean language sql as $$
  select suggere_par_ia from public.rapprochements_articles where article_fournisseur_id = pg_temp.id(p) $$;
grant execute on function pg_temp.id(text), pg_temp.ref_de(text), pg_temp.valides(text), pg_temp.ia(text) to public;

do $$
declare v_qui text := 'alice-marqa@exemple.test'; v_n text;
begin
  foreach v_n in array array['g1', 'g2'] loop perform public.valider_rapprochement(pg_temp.id(v_n), pg_temp.id('R2'), 1, v_qui); end loop;
  foreach v_n in array array['h1', 'h2', 'h3'] loop perform public.valider_rapprochement(pg_temp.id(v_n), pg_temp.id('R3'), 1, v_qui); end loop;
  perform public.valider_rapprochement(pg_temp.id('e1'), pg_temp.id('RSEUL'), 1, v_qui);
  perform public.valider_rapprochement(pg_temp.id('w1'), pg_temp.id('RW'), 1, v_qui);
  perform public.suggerer_rapprochement(pg_temp.id('s1'), pg_temp.id('RS1'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('t1'), pg_temp.id('RS1'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('u1'), pg_temp.id('RU'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('u2'), pg_temp.id('RU'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('v1'), pg_temp.id('RV'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('v2'), pg_temp.id('RV'), 1, 'n8n');
  perform public.suggerer_rapprochement(pg_temp.id('w2'), pg_temp.id('RW'), 1, 'n8n');
end $$;

-- ------------------------------------------------------------------ A59-1 : suggere_par_ia ne ment plus
do $$ begin
  perform pg_temp.egal(pg_temp.ia('u1'), true, 'A59-1 départ : u1 suggéré par l''IA');
  -- u1, suggéré vers RU, validé vers RU (même référence) : la trace de l'IA reste.
  perform public.valider_rapprochement(pg_temp.id('u1'), pg_temp.id('RU'), 2, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ia('u1'), true, 'A59-1 : validé vers la référence proposée, suggere_par_ia reste vrai');
  perform pg_temp.egal(pg_temp.ref_de('u1'), pg_temp.id('RU'), 'A59-1 : u1 reste sur RU');
  -- v1, suggéré vers RV, validé vers RCIBLE (une autre référence) : la trace de l'IA tombe.
  perform pg_temp.egal(pg_temp.ia('v1'), true, 'A59-1 départ : v1 suggéré par l''IA');
  perform public.valider_rapprochement(pg_temp.id('v1'), pg_temp.id('RCIBLE'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ia('v1'), false, 'A59-1 : validé vers une autre référence, suggere_par_ia passe à faux');
  perform pg_temp.egal(pg_temp.ref_de('v1'), pg_temp.id('RCIBLE'), 'A59-1 : v1 est sur RCIBLE');
  perform pg_temp.egal((select valide_le is not null from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('v1')), true, 'A59-1 : v1 validé');
end $$;

-- ------------------------------------------------------------------ A59-4 : la suggestion restée seule est archivée
do $$ begin
  -- Juste au-dessus, v1 a quitté RV : v2 y restait seul (suggestion invisible à l'écran) → archivé, libre, journal, RV désactivée.
  perform pg_temp.egal(pg_temp.ref_de('v2'), null::uuid, 'A59-4 : la suggestion de v2 (seule sur RV) est archivée');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles_tous where article_fournisseur_id = pg_temp.id('v2') and archive_le is not null), 1,
                       'A59-4 : la suggestion de v2 est gardée (archivée, pas effacée)');
  perform pg_temp.egal((select count(*)::int from public.suggestions_refusees where article_fournisseur_id = pg_temp.id('v2')), 0, 'A59-4 : ce n''est pas un refus');
  perform pg_temp.egal((select count(*)::int from public.catalogue_a_rapprocher() c where c.id = pg_temp.id('v2')), 1, 'A59-4 : v2 revient dans catalogue_a_rapprocher');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id = pg_temp.id('v2')
                         and action = 'archiver' and qui = 'alice-marqa@exemple.test' and (avant ->> 'article_reference_id')::uuid = pg_temp.id('RV')), 1,
                       'A59-4 : une ligne « archiver » au journal, signée, avec la suggestion d''avant');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RV')), false, 'A59-4 : RV (plus rien ne la vise) est désactivée');

  -- Une suggestion de 3 articles qui en perd 1 reste un groupe de 2 : rien n'est archivé (s1 et t1 sur RS1, on en ajoute un 3e).
  perform public.suggerer_rapprochement(pg_temp.id('x1'), pg_temp.id('RS1'), 1, 'n8n');
  perform public.valider_rapprochement(pg_temp.id('x1'), pg_temp.id('RS2'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('s1'), pg_temp.id('RS1'), 'A59-4 : s1 reste suggéré (il reste 2 suggestions sur RS1)');
  perform pg_temp.egal(pg_temp.ref_de('t1'), pg_temp.id('RS1'), 'A59-4 : t1 reste suggéré');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RS1')), true, 'A59-4 : RS1 reste active');

  -- Un validé seul (w1) et une suggestion (w2) sur RW : w2 validé ailleurs, w1 reste « Seul » (un validé n'est jamais archivé).
  perform public.valider_rapprochement(pg_temp.id('w2'), pg_temp.id('RS2'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('RW'), 1, 'A59-4 : le validé seul de RW n''est pas touché');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RW')), true, 'A59-4 : RW reste active');
end $$;

-- ------------------------------------------------------------------ A60 : un groupe validé ne tombe jamais à 1 article
do $$
declare v_avant int;
begin
  -- A60-1 : g1 (groupe de 2 sur R2) validé vers RCIBLE : refusé, rien n'a bougé.
  v_avant := (select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id in (pg_temp.id('g1'), pg_temp.id('g2')));
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', pg_temp.id('g1'), pg_temp.id('RCIBLE'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', pg_temp.id('g2'), pg_temp.id('RCIBLE'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.egal(pg_temp.valides('R2'), 2, 'A60-1 : le groupe de 2 reste entier');
  perform pg_temp.egal(pg_temp.ref_de('g1'), pg_temp.id('R2'), 'A60-1 : g1 reste sur R2');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id in (pg_temp.id('g1'), pg_temp.id('g2'))),
                       v_avant, 'A60-1 : rien au journal après le refus');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('R2')), true, 'A60-1 : R2 reste active');

  -- A60-4 : revalider g1 vers R2 avec un autre coefficient : permis (le groupe ne change pas).
  perform public.valider_rapprochement(pg_temp.id('g1'), pg_temp.id('R2'), 3, 'alice-marqa@exemple.test');
  perform pg_temp.egal((select coefficient from public.rapprochements_articles where article_fournisseur_id = pg_temp.id('g1')), 3::numeric, 'A60-4 : même référence, coefficient changé');

  -- A60-2 : h1 (groupe de 3 sur R3) validé vers RCIBLE : permis, il en reste 2 ; le suivant est refusé.
  perform public.valider_rapprochement(pg_temp.id('h1'), pg_temp.id('RCIBLE'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.valides('R3'), 2, 'A60-2 : groupe de 3 → 2 permis');
  perform pg_temp.egal(pg_temp.ref_de('h1'), pg_temp.id('RCIBLE'), 'A60-2 : h1 est sur RCIBLE');
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', pg_temp.id('h2'), pg_temp.id('RCIBLE'), 'alice-marqa@exemple.test'), 'groupe_un_seul_article');
  perform pg_temp.egal(pg_temp.valides('R3'), 2, 'A60-2 : le groupe devenu 2 ne descend pas à 1');

  -- A60-3 : e1 (« Seul » sur RSEUL) validé vers RCIBLE : permis, RSEUL se désactive.
  perform public.valider_rapprochement(pg_temp.id('e1'), pg_temp.id('RCIBLE'), 1, 'alice-marqa@exemple.test');
  perform pg_temp.egal(pg_temp.ref_de('e1'), pg_temp.id('RCIBLE'), 'A60-3 : e1 est sur RCIBLE');
  perform pg_temp.egal((select actif from public.articles_reference where id = pg_temp.id('RSEUL')), false, 'A60-3 : la référence orpheline est désactivée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom = 'articles_reference' and enregistrement_id = pg_temp.id('RSEUL')
                         and action = 'desactivation (plus aucun rapprochement)'), 1, 'A60-3 : la désactivation est au journal');
end $$;

-- ------------------------------------------------------------------ A59-5 : espaces et droits
do $$ begin
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', pg_temp.id('g1'), pg_temp.id('RCIBLE'), ' '), null);
  -- L'article de l'espace B, depuis A : refusé.
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', (select article_id from ids_b), pg_temp.id('RCIBLE'), 'alice-marqa@exemple.test'), null);
  -- La référence de l'espace B, depuis A : refusé, et l'article de A ne bouge pas.
  perform pg_temp.doit_echouer(format('select public.valider_rapprochement(%L, %L, 1, %L)', pg_temp.id('x1'), (select reference_id from ids_b), 'alice-marqa@exemple.test'), null);
  perform pg_temp.egal(pg_temp.ref_de('x1'), pg_temp.id('RS2'), 'A59-5 : x1 reste sur RS2');
end $$;
select pg_temp.entrer('espace-b', 'bob-marqb@exemple.test');
do $$ begin
  perform pg_temp.egal((select article_reference_id from public.rapprochements_articles where article_fournisseur_id = (select article_id from ids_b)),
                       (select reference_id from ids_b), 'A59-5 : le rapprochement de B est intact');
  perform pg_temp.egal((select count(*)::int from public.rapprochements_articles where article_reference_id = (select reference_id from ids_b)), 1,
                       'A59-5 : rien n''est arrivé sur la référence de B');
end $$;
reset role;
do $$
declare r text;
begin
  if not has_function_privilege('porte', 'public.valider_rapprochement(uuid, uuid, numeric, text, uuid)', 'EXECUTE') then raise exception 'A59-5 : valider_rapprochement refusée à porte'; end if;
  -- Droits inchangés par 031 (create or replace) : porte oui, public non. (indicateurs garde le droit d'exécution de 007 ; il n'a pas
  -- le droit d'écrire dans les tables, sa voie reste en lecture seule.)
  foreach r in array array['public'] loop
    if has_function_privilege(r, 'public.valider_rapprochement(uuid, uuid, numeric, text, uuid)', 'EXECUTE') then raise exception 'A59-5 : valider_rapprochement ouverte à %', r; end if;
  end loop;
end $$;
