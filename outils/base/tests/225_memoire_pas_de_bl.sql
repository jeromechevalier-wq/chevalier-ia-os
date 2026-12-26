-- 225 : LA MÉMOIRE DE « PAS DE BL » (rapprochement des BL, PR 3a). Données INVENTÉES seulement, factures de 100 € (deux lignes de 50 €, « Sac A » et « Sac B »). Critères 3.1 à 3.9.
-- Chaque geste est un ordre séparé. Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';
\ir aides_bl.inc
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/222_bl_choix_par_ligne.sql
\ir ../migrations/225_memoire_pas_de_bl.sql
\ir ../migrations/225_memoire_pas_de_bl.sql
create or replace function pg_temp.ligne(p_f text, p_pos int) returns uuid language sql as $$
  select l.id from public.lignes_facture_detail l where l.facture_id = pg_temp.id(p_f) and l."position" = p_pos $$;
create or replace function pg_temp.choisir(p_f text, p_pos int, p_choix text, p_numero text default null) returns jsonb language sql as $$
  select public.choisir_bl(pg_temp.id(p_f), 'ligne', pg_temp.ligne(p_f, p_pos), p_choix, p_numero, (select e.ordre_vu from public.v_bl_endroits e where e.facture_id = pg_temp.id(p_f) and e."position" = p_pos)) $$;
-- « position=état » des lignes montrées.
create or replace function pg_temp.montre(p_f text) returns text language sql as $$
  select coalesce(string_agg(l."position" || '=' || coalesce(h.etat, '-'), ' | ' order by l."position"), '-')
    from public.v_bl_habitudes_facture h join public.lignes_facture_detail l on l.id = h.ligne_id where h.facture_id = pg_temp.id(p_f) $$;
create or replace function pg_temp.liens() returns text language sql as $$
  select coalesce(string_agg(c.designation || ':' || c.mode_ia || ':' || c.validations_de_suite, ' | ' order by c.designation), '-') from public.v_carnet_pas_de_bl c $$;
create or replace function pg_temp.lien(p text) returns uuid language sql as $$ select c.id from public.v_carnet_pas_de_bl c where c.designation = p $$;
create or replace function pg_temp.fait(p_f text) returns text language sql as $$ select coalesce(s.fait_ht::text, '0') from public.v_bl_factures_avancement s where s.facture_id = pg_temp.id(p_f) $$;
-- Remplace les lignes d'une facture par trois lignes du même article.
create or replace function pg_temp.trois_sacs(p_f text) returns void language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  perform public.remplacer_lignes_facture(pg_temp.id(p_f), '[{"designation":"Sac C","quantite":1,"montant_ht":25},{"designation":"Sac C","quantite":1,"montant_ht":25},{"designation":"Sac C","quantite":2,"montant_ht":50}]', 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;
select public.preparer_espace('espace-a');
select public.preparer_espace('espace-b');
select pg_temp.devant('espace-a');
set role porte;
select count(*) from public.creer_fournisseur(pg_temp.siren('7100001'), 'Fournisseur 1', null, null, null, null, 'alice@exemple.test');

-- ------------------------------------------------------------------ 3.1, 3.2 et 3.7
do $$ begin
  perform pg_temp.fa('A', null);
  perform pg_temp.egal(pg_temp.montre('A'), '1=premiere_fois | 2=premiere_fois', '3.1 : rien la première fois');
  perform pg_temp.choisir('A', 1, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:0', '3.1 : l''habitude naît, aucune validation');
  perform pg_temp.fa('B', null);
  perform pg_temp.egal(pg_temp.montre('B'), '1=propose | 2=premiere_fois', '3.2 : proposé la fois suivante');
  perform pg_temp.egal(pg_temp.fait('B'), '0', '3.2 : une proposition ne compte pas');
  perform pg_temp.fa('N', pg_temp.bons('101', '102'));
  perform pg_temp.egal(pg_temp.montre('N'), '-', '3.7 : une ligne avec numéro lu n''a ni proposition ni « première fois »');
  perform pg_temp.choisir('N', 2, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:0', '3.7 : « Pas de BL » sur une ligne avec numéro lu n''apprend rien');
end $$;

-- ------------------------------------------------------------------ 3.3 : trois factures différentes (deux lignes du même article = 1)
do $$ begin
  perform pg_temp.choisir('B', 1, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:1', '3.3 : première validation');
  perform pg_temp.fa('C', null);
  perform pg_temp.choisir('C', 1, 'pas_de_bl');
  perform pg_temp.choisir('C', 1, 'defaut');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:1', '3.3 : revenir décompte');
  perform pg_temp.egal(pg_temp.montre('C'), '1=propose | 2=premiere_fois', '3.3 : revenir redonne la proposition');
  perform pg_temp.choisir('C', 1, 'pas_de_bl');
  perform pg_temp.fa('D', null);
  perform pg_temp.choisir('D', 1, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:3', '3.3 : la question à la troisième facture validée');
  perform pg_temp.egal(pg_temp.montre('D'), '1=- | 2=premiere_fois', '3.3 : une ligne choisie ne propose plus');
end $$;

-- ------------------------------------------------------------------ 3.3 : trois lignes du même article sur une facture = 1
do $$ declare p int; begin
  perform pg_temp.fa('K1', null); perform pg_temp.trois_sacs('K1');
  for p in 1..3 loop perform pg_temp.choisir('K1', p, 'pas_de_bl'); end loop;
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:3 | Sac C:manuel:0', '3.3 : la facture où l''habitude naît ne compte pas, même avec trois lignes');
  perform pg_temp.fa('K2', null); perform pg_temp.trois_sacs('K2');
  for p in 1..3 loop perform pg_temp.choisir('K2', p, 'pas_de_bl'); end loop;
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:3 | Sac C:manuel:1', '3.3 : trois lignes d''une facture = 1');
  perform public.supprimer_lien_pas_de_bl(pg_temp.lien('Sac C'));
end $$;

-- ------------------------------------------------------------------ 3.5, 3.8, 3.9
do $$ declare v uuid; begin
  v := pg_temp.lien('Sac A');
  perform public.regler_mode_pas_de_bl(v, 'manuel', 'manuel');
  perform pg_temp.egal(pg_temp.liens(), 'Sac A:manuel:0', '3.5 : « Non » remet la suite à zéro');
  perform public.regler_mode_pas_de_bl(v, 'sans_ia', 'manuel');
  perform pg_temp.fa('E', null);
  perform pg_temp.egal(pg_temp.montre('E'), '1=- | 2=premiere_fois', '3.8 : étoile grise, rien de proposé');
  perform public.regler_mode_pas_de_bl(v, 'auto', 'sans_ia');
  perform pg_temp.egal(pg_temp.montre('E'), '1=propose | 2=premiere_fois', '3.8 : « auto » propose encore (la pose seule viendra plus tard)');
  perform pg_temp.doit_echouer(format('select public.regler_mode_pas_de_bl(%L, ''manuel'', ''manuel'')', v), 'a_change');
  perform pg_temp.doit_echouer(format('update public.carnet_pas_de_bl set mode_ia = ''manuel'' where id = %L', v), 'pas_de_bl_par_la_fiche');
  perform set_config('app.par_ou', 'assistant', false);
  perform pg_temp.doit_echouer(format('select public.regler_mode_pas_de_bl(%L, ''manuel'', ''auto'')', v), 'voie_refusee');
  perform pg_temp.doit_echouer(format('select public.supprimer_lien_pas_de_bl(%L)', v), 'voie_refusee');
  perform set_config('app.par_ou', 'ecran', false);
  perform public.supprimer_lien_pas_de_bl(v);
  perform pg_temp.egal(pg_temp.liens(), '-', '3.8 : « Supprimer »');
  perform pg_temp.egal(pg_temp.montre('E'), '1=premiere_fois | 2=premiere_fois', '3.8 : après « Supprimer », rien de proposé');
end $$;

-- ------------------------------------------------------------------ 3.6 : un BL choisi retire l'habitude ; jamais un BL retenu, jamais « reste »
do $$ begin
  perform pg_temp.fa('F', null);
  perform pg_temp.choisir('F', 2, 'pas_de_bl');
  perform pg_temp.egal(pg_temp.liens(), 'Sac B:manuel:0', '3.6 : habitude');
  perform pg_temp.bl('b900', '900');
  perform pg_temp.fa('G', null);
  perform pg_temp.choisir('G', 2, 'bl', '900');
  perform pg_temp.egal(pg_temp.liens(), '-', '3.6 : un BL choisi retire l''habitude, et aucun BL n''est retenu');
end $$;

-- ------------------------------------------------------------------ « Pas de BL » sur le bon entier après un BL choisi : ce bon n'arrivera pas, l'article n'apprend rien
do $$ begin
  perform pg_temp.fa('H', null);
  perform pg_temp.choisir('H', 2, 'bl', '900');
  perform pg_temp.egal(public.choisir_bl_bon(pg_temp.id('H'), '900', 'pas_de_bl', null, (select max(e.ordre_vu) from public.v_bl_endroits e where e.facture_id = pg_temp.id('H') and e.rangee = 'ligne')) ->> 'resultat', 'ecrit', 'bon entier : écrit');
  perform pg_temp.egal((select e.choix from public.v_bl_endroits e where e.facture_id = pg_temp.id('H') and e."position" = 2), 'pas_de_bl', 'bon entier : la ligne est « Pas de BL »');
  perform pg_temp.egal(pg_temp.liens(), '-', 'bon entier : rien n''est appris');
end $$;

-- ------------------------------------------------------------------ 3.9 : n8n et les robots n'ont aucun droit ; un autre espace ne voit rien
select pg_temp.choisir('G', 1, 'pas_de_bl');
reset role;
do $$ declare r text; o text; begin
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'] loop
    foreach o in array array['carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts', 'v_bl_habitudes_facture', 'v_carnet_pas_de_bl'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || o, 'select') or has_table_privilege(r, 'public.' || o, 'insert'), false, '3.9 : ' || r || ' sur ' || o);
    end loop;
    perform pg_temp.egal(has_function_privilege(r, 'public.regler_mode_pas_de_bl(uuid, text, text)', 'execute') or has_function_privilege(r, 'public.supprimer_lien_pas_de_bl(uuid)', 'execute'), false, '3.9 : gestes, ' || r);
  end loop;
end $$;
select pg_temp.devant('espace-b');
set role porte;
do $$ begin perform pg_temp.egal(pg_temp.liens(), '-', 'un autre espace ne voit rien'); end $$;
reset role;

-- ------------------------------------------------------------------ Retour arrière : les choix passent toujours, plus rien ne s'apprend ; rejeu.
select pg_temp.devant('espace-a');
\ir ../scripts/227-revenir.sql   -- 227 se joue avant 225
\ir ../scripts/225-revenir.sql
\ir ../scripts/225-revenir.sql
select pg_temp.devant('espace-a');
set role porte;
do $$ begin
  perform pg_temp.egal(pg_temp.choisir('E', 1, 'pas_de_bl') ->> 'resultat', 'ecrit', 'revenir : le choix passe');
  perform pg_temp.egal(to_regclass('public.v_bl_habitudes_facture') is null, true, 'revenir : plus de vue');
end $$;
reset role;
select pg_temp.egal((select count(*)::int from public.carnet_pas_de_bl where archive_le is null and espace_id = 'espace-a'), 1, 'revenir : les liens restent');
\ir ../migrations/225_memoire_pas_de_bl.sql
