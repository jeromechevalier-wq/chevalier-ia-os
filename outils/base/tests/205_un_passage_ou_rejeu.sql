-- 205 : LES MÊMES DROITS (trois fonctions) ET LA MÊME VUE factures EN UN PASSAGE OU APRÈS UN REJEU. Données INVENTÉES. Critères PR-1 à PR-4.
-- La comparaison des deux bases entières est faite par tester-espace-partout.mjs (E7, E12) ; ici, chaque objet, tout seul.
\ir aides.inc
set lock_timeout = '20s';
create or replace function pg_temp.droits_205(p_quoi text) returns void language plpgsql as $$
declare v_f text; v_r text;
begin
  foreach v_f in array array['public.article_avec_decisions(uuid)', 'public.factures_fin_archivage()', 'public.factures_controles_apres_agence()'] loop
    foreach v_r in array array['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f, 'execute'), false, p_quoi || ' : ' || v_f || ', droit de ' || v_r);
    end loop;
  end loop;
end $$;

-- PR-1 : après deux passages (007 comprise), aucun rôle ne lance ces fonctions ; la vue ne connaît pas la colonne dont elle ne se sert pas.
select pg_temp.droits_205('PR-1');
select pg_temp.egal(strpos(pg_get_viewdef('public.factures'::regclass), 'original_id'), 0, 'PR-1 : original_id absente du texte de la vue');

select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7840001');
create temp table ids_b as select * from pg_temp.peupler('espace-b', 'MARQB', '7840002');
grant select on ids_a, ids_b to public;   -- par leur propriétaire (porte)
reset role;
create temp table avant_205 as select pg_get_viewdef('public.factures'::regclass) as texte, ''::text as lignes;
create or replace function pg_temp.lignes_205() returns text language plpgsql as $$
declare v text := ''; e text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.entrer(e, 'alice-205@exemple.test');
    v := v || coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from public.factures f), '[]'::jsonb)::text;
  end loop;
  return v;
end $$;

update avant_205 set lignes = pg_temp.lignes_205();
select pg_temp.egal(length(lignes) > 100, true, 'PR-2 : il y a des factures à comparer') from avant_205;

-- PR-2 : l'état d'un rejeu sans 205 (droits rendus par 007, une colonne de plus dans factures_decisions, « d0.* » figé avec elle), puis 205 : tout revient, mêmes lignes.
grant execute on function public.article_avec_decisions(uuid), public.factures_fin_archivage(), public.factures_controles_apres_agence() to porte, robot_reflets, indicateurs;
alter table public.factures_decisions add column essai_205 text;
do $$
declare v text := pg_get_viewdef('public.factures'::regclass);
begin
  v := regexp_replace(v, 'd0\.decide_par_id', 'd0.decide_par_id, d0.original_id, d0.essai_205');
  execute 'create or replace view public.factures with (security_invoker = true) as ' || v;
  perform pg_temp.egal(strpos(pg_get_viewdef('public.factures'::regclass), 'd0.original_id') > 0, true, 'PR-2 : le défaut est bien reproduit');
end $$;
\ir ../migrations/205_un_passage_ou_rejeu.sql
select pg_temp.droits_205('PR-2');
\ir ../migrations/206_supprimer_avec_trace.sql
select pg_temp.egal(pg_get_viewdef('public.factures'::regclass), texte, 'PR-2 : même texte de vue, malgré la colonne ajoutée') from avant_205;
select pg_temp.egal(pg_temp.lignes_205(), lignes, 'PR-2 : mêmes lignes dans les deux espaces') from avant_205;

-- PR-3 : sans le droit, le déclencheur de 117 travaille toujours : la porte écrit une facture, et l'archivage reste refusé.
select pg_temp.entrer('espace-a', 'alice-205@exemple.test');
set role porte;
do $$
declare v_id uuid := (select facture_id from ids_a);
begin
  update public.factures_identite set chantier_id = chantier_id where id = v_id;
  perform pg_temp.egal(found, true, 'PR-3 : la porte écrit la facture');
  perform pg_temp.doit_echouer(format('update public.factures_identite set archive_le = now() where id = %L', v_id), 'archivage_supprime');
end $$;
reset role;

-- PR-5 : sans le droit, les déclencheurs de 202 travaillent toujours : la porte crée puis change une agence, et un recalcul est redemandé à chaque fois.
create or replace function pg_temp.demandes_205() returns integer language sql as $$
  select count(*)::int from public.factures_controles_a_refaire where archive_le is null and portee = 'toutes' and raison = 'fournisseur' $$;
grant execute on function pg_temp.demandes_205() to public;
set role porte;
do $$
declare v_f uuid; v_a uuid; v_n int;
begin
  insert into public.fournisseurs (nom) values ('Fournisseur 205') returning id into v_f;
  v_n := pg_temp.demandes_205();
  insert into public.etablissements_fournisseur (fournisseur_id, siret) values (v_f, '20500000100014') returning id into v_a;
  perform pg_temp.egal(pg_temp.demandes_205() - v_n, 1, 'PR-5 : agence créée, recalcul demandé');
  v_n := pg_temp.demandes_205();
  update public.etablissements_fournisseur set ville = 'Villeneuve' where id = v_a;
  perform pg_temp.egal(pg_temp.demandes_205() - v_n, 1, 'PR-5 : ville changée, recalcul demandé');
end $$;
reset role;

-- PR-4 : 205 rejouée ne change rien ; la vue garde sa sécurité par espace.
\ir ../migrations/205_un_passage_ou_rejeu.sql
\ir ../migrations/206_supprimer_avec_trace.sql
select pg_temp.egal(pg_get_viewdef('public.factures'::regclass), texte, 'PR-4 : même texte de vue') from avant_205;
select pg_temp.egal('security_invoker=true' = any (reloptions), true, 'PR-4 : security_invoker') from pg_class where oid = 'public.factures'::regclass;
