-- 169 : LA DATE PLANCHER VAUT AUSSI POUR UNE ANCIENNE NÉGOCIATION SANS CARNET (migration 169). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (PS-n). « node outils/base/tester.js --seul 169 », et avec --comme-cloudsql.
-- PS-1 : le défaut revient avec le retour arrière, et disparaît avec 169 ; PS-2 : proposer, ouvrir et régler donnent la même date, sans aucun achat d'avant la fin ; PS-3 : le choix de
-- la personne est respecté ; PS-4 : pas de résultat en vigueur, pas de plancher ; PS-5 : avec et sans carnet sur le même article ; PS-6 : régler l'ancienne elle-même ; PS-7 : le
-- comptage ; PS-8 : autre espace, droits, rejeu, retour arrière, base sans 163, rien d'écrit.
-- Les aides sont celles du test 163 (mêmes chemins que l'écran). « Sans carnet » = une négociation jamais réglée, comme celles d'avant 137.
\ir aides.inc
-- 173 (prix de référence = prix négocié, sinon prix au 1er janvier) change la règle que ce fichier prouve : 173-revenir d'abord, comme 131 dans le test 45. La règle neuve est prouvée par le test 173.
\ir ../scripts/173-revenir.sql
\set comptage169 oui
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j;
create temp table p169 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p169 to public;
create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p169 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p169 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
$$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text default 'palette') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
create or replace function pg_temp.four(p_cle text, p_nom text, p_siren text) returns void language plpgsql as $$
declare v_s text := pg_temp.siren(p_siren); v_ag uuid; v_fo uuid;
begin
  select x.agence_id, x.entreprise_id into v_ag, v_fo
    from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, p_nom, 'Agence ' || p_cle, 'Ville', current_setting('app.utilisateur')) x;
  perform pg_temp.garder('AG_' || p_cle, v_ag); perform pg_temp.garder('FO_' || p_cle, v_fo, v_s); perform pg_temp.garder('NOM_' || p_cle, null, p_nom);
end $$;
create or replace function pg_temp.chantier() returns void language plpgsql as $$
begin
  perform pg_temp.garder('CH', public.creer_chantier('Chantier ' || current_setting('app.espace_id'), null, 'Client', 'Adresse', 1000, 'en_cours', null, null,
                                                     current_setting('app.utilisateur')));
end $$;
create or replace function pg_temp.attente(p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
  v_nom text := (select txt from p169 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p169 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_m from jsonb_array_elements(p_lignes) x;
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (v_nom, p_num, p_date, v_m, 0, v_m, p_type, jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', v_siren)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform pg_temp.garder(p_num, v_f);
  return v_f;
end $$;
create or replace function pg_temp.accepter(p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG_' || p_cle), chantier_id = pg_temp.id('CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
create or replace function pg_temp.achat(p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_cle, f);
  return f;
end $$;
create or replace function pg_temp.un(p_cle text, p_ref text, p_date date, p_q numeric, p_m numeric, p_unite text default 'palette') returns uuid language sql as $$
  select pg_temp.achat(p_cle, p_ref || '/' || p_date || '/' || p_m, p_date, jsonb_build_array(pg_temp.lg(p_ref, 'Article ' || p_ref, p_q, p_m, p_unite)))
$$;
create or replace function pg_temp.fa(p_ref text, p_date date, p_m numeric) returns uuid language sql as $$ select pg_temp.id(p_ref || '/' || p_date || '/' || p_m) $$;
create or replace function pg_temp.art(p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  return pg_temp.garder(p_ref, v);
end $$;
create or replace function pg_temp.cn(p_ref text) returns public.carnets_hausses language sql as $$
  select c.* from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id(p_ref) and c.sorte = 'negociation' and c.archive_le is null
$$;
create or replace function pg_temp.lignes(p_carnet uuid) returns text language sql as $$
  select coalesce(string_agg(l.quantite::text || ':' || coalesce(l.montant::text, '-') || ':' || case when l.compte then 'oui' else l.raison end, ' '
                             order by l.date_achat, l.facture_arrivee_le, l.facture_id, l.quantite, l.ligne_id), '')
    from public.carnets_hausses_lignes l where l.carnet_id = p_carnet and l.archive_le is null
$$;
create or replace function pg_temp.negocier(p_ref text, p_decision text default 'a_negocier') returns uuid language plpgsql as $$
declare v_d date; v_p numeric; v_id uuid;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p_ref);
  v_id := public.decider_hausse(pg_temp.id(p_ref), p_decision, v_d, v_p, current_setting('app.utilisateur'));
  return pg_temp.garder('D/' || p_ref, v_id);
end $$;
create or replace function pg_temp.sugg(p_ref text, p_facture uuid default null, p_date date default null, p_prix numeric default null, p_origine text default null) returns jsonb language sql as $$
  select public.suggerer_negociation(pg_temp.id(p_ref), p_facture, p_date, p_prix, p_origine)
$$;
create or replace function pg_temp.ouvrir_a(p_ref text, p_facture uuid default null, p_date date default null, p_prix numeric default null, p_origine text default null,
                                            p_prix_vu numeric default null) returns jsonb language plpgsql as $$
declare v_d date; v_p numeric;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p_ref);
  return public.ouvrir_negociation(pg_temp.id(p_ref), v_d, coalesce(p_prix_vu, v_p), null, null, p_facture, p_date, p_prix, p_origine, current_setting('app.utilisateur'));
end $$;
create or replace function pg_temp.fonctions() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace
$$;
-- fin(référence, résultat, prix) : le résultat de la négociation gardée sous « D/référence ». notee_le(référence, jours) : comme s'il avait été noté il y a tant de jours (la garde de 048
-- force l'heure : l'administrateur du test la coupe le temps d'une écriture, comme le test 131).
create or replace function pg_temp.fin(p_ref text, p_resultat text default 'refuse', p_prix numeric default null) returns void language sql as $$
  select public.noter_resultat_decision(pg_temp.id('D/' || p_ref), p_resultat, p_prix, null, null, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.notee_le(p_ref text, p_jours integer) returns void language plpgsql as $$
begin
  alter table public.resultats_decisions disable trigger user;
  update public.resultats_decisions set saisi_le = ((now() at time zone 'Europe/Paris') - make_interval(days => p_jours)) at time zone 'Europe/Paris' where decision_id = pg_temp.id('D/' || p_ref);
  alter table public.resultats_decisions enable trigger user;
end $$;
create or replace function pg_temp.plancher(p_ref text, p_sauf uuid default null) returns date language sql as $$ select public.negociation_date_plancher(pg_temp.id(p_ref), p_sauf) $$;
create or replace function pg_temp.resume(p jsonb) returns text language sql as $$
  select concat_ws('|', p ->> 'date_reference', (p ->> 'prix_reference')::numeric(12,2), (p ->> 'total_euros')::numeric(12,2))
$$;
create or replace function pg_temp.lignes_rangees() returns text language sql as $$
  select (select count(*) from public.decisions_hausses) || ' ' || (select count(*) from public.resultats_decisions) || ' ' || (select count(*) from public.negociations_references)
      || ' ' || (select count(*) || '/' || coalesce(max(refait_le)::text, '-') from public.carnets_hausses) || ' ' || (select count(*) from public.carnets_hausses_lignes)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : 100 €, puis 104 € ; deux achats d'après la fin (il y a 30 et 10 jours)
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7163011');
select pg_temp.un('A', r, pg_temp.j() - 200, 1, 100), pg_temp.un('A', r, pg_temp.j() - 150, 2, 208), pg_temp.un('A', r, pg_temp.j() - 60, 3, 312),
       pg_temp.un('A', r, pg_temp.j() - 30, 5, 520), pg_temp.un('A', r, pg_temp.j() - 10, 1, 104), pg_temp.art('A', r)
  from unnest(array['ANCIEN', 'CHOIX', 'OUVERTE', 'ABANDON', 'MIXTE', 'INVERSE', 'ELLE']) r;
-- Des négociations jamais réglées : aucun carnet.
select pg_temp.negocier(r) from unnest(array['ANCIEN', 'CHOIX', 'OUVERTE', 'ABANDON', 'ELLE']) r;
select pg_temp.fin(r) from unnest(array['CHOIX', 'ELLE']) r;
select pg_temp.fin('ANCIEN', 'obtenu', 100);
select pg_temp.negocier('ABANDON', 'acceptee');   -- la hausse est acceptée : négociation rangée, jamais terminée
reset role;
select pg_temp.notee_le(r, 60) from unnest(array['ANCIEN', 'CHOIX', 'ELLE']) r;
select pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.sorte = 'negociation' and c.article_fournisseur_id = pg_temp.id(r)), 0, 'PS-1 (témoin) : ' || r || ' : aucun carnet de négociation')
  from unnest(array['ANCIEN', 'CHOIX', 'OUVERTE', 'ABANDON', 'ELLE']) r;

-- ------------------------------------------------------------------ PS-1 : le défaut, puis le correctif
create temp table pose169 as select pg_temp.fonctions() as f, pg_temp.lignes_rangees() as l;
\ir ../scripts/169-revenir.sql
\ir ../scripts/169-revenir.sql
create temp table retour169 as select pg_temp.fonctions() as f;
set role porte;
select pg_temp.egal(pg_temp.plancher('ANCIEN'), null::date, 'PS-1 : avant 169 : aucun plancher');
select pg_temp.egal(pg_temp.resume(pg_temp.sugg('ANCIEN')), (pg_temp.j() - 150) || '|100.00|44.00', 'PS-1 : avant 169 : la proposition part d''avant l''accord, l''avoir compte les 11 achats (44 €)');
reset role;
\ir ../migrations/169_plancher_sans_carnet.sql
\ir ../migrations/169_plancher_sans_carnet.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from pose169), 'PS-8 : rejouée, rien ne change');
select pg_temp.egal(pg_temp.lignes_rangees(), (select l from pose169), 'PS-8 : l''installation n''écrit aucune ligne');
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);

-- ------------------------------------------------------------------ PS-7 : le comptage, avant toute nouvelle négociation (ANCIEN, CHOIX et ELLE)
\ir ../scripts/169-comptage.sql
select pg_temp.egal(:c169_articles_concernes || '|' || :c169_negociations_trop_tot, '3|0', 'PS-7 : trois articles concernés, aucune négociation réglée trop tôt');

set role porte;
do $$
declare s jsonb; o jsonb; c public.carnets_hausses; v_p date := pg_temp.j() - 59; v_1 uuid;
begin
  -- PS-2 : proposer.
  perform pg_temp.egal(pg_temp.plancher('ANCIEN'), v_p, 'PS-1 : avec 169 : le lendemain du résultat noté');
  s := pg_temp.sugg('ANCIEN');
  perform pg_temp.egal(pg_temp.resume(s) || '|' || (s ->> 'date_plancher') || '|' || (s ->> 'nb_achats'), v_p || '|104.00|0.00|' || v_p || '|2', 'PS-2 : proposé : le lendemain de la fin, seulement les deux achats d''après');
  s := pg_temp.sugg('ANCIEN', pg_temp.fa('ANCIEN', pg_temp.j() - 10, 104));
  perform pg_temp.egal((s ->> 'date_reference')::date, v_p, 'PS-2 : facture d''après la fin : jamais avant le plancher');
  -- Ouvrir : la même date ; l'ancienne, rangée sans carnet, compte toujours.
  o := pg_temp.ouvrir_a('ANCIEN', pg_temp.fa('ANCIEN', pg_temp.j() - 10, 104));
  perform pg_temp.egal((o ->> 'deja_ouverte') || '|' || pg_temp.resume(o), 'false|' || pg_temp.resume(s), 'PS-2 : ouvert = proposé');
  c := pg_temp.cn('ANCIEN');
  perform pg_temp.egal(pg_temp.lignes(c.id), '5:0.00:oui 1:0.00:oui', 'PS-2 : aucun achat d''avant la fin dans le nouveau carnet');
  perform pg_temp.egal(pg_temp.plancher('ANCIEN'), v_p, 'PS-2 : l''ancienne négociation rangée compte toujours');
  -- Régler ensuite, sans date : la même date plancher que la proposition.
  o := public.regler_reference_negociation(c.decision_id, pg_temp.fa('ANCIEN', pg_temp.j() - 30, 520), null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal((o ->> 'date_reference')::date, v_p, 'PS-2 : régler avec une facture, sans date : le même plancher');
  o := public.regler_reference_negociation(c.decision_id, null, null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal((o ->> 'date_reference')::date, v_p, 'PS-2 : régler sans facture ni date : le même plancher');

  -- PS-3 : le choix de la personne.
  s := pg_temp.sugg('CHOIX', pg_temp.fa('CHOIX', pg_temp.j() - 60, 312));
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.j() - 60, 'PS-3 : facture choisie avant le plancher : sa date, pas celle de la hausse');
  o := pg_temp.ouvrir_a('CHOIX', null, pg_temp.j() - 150);
  perform pg_temp.egal(pg_temp.resume(o), (pg_temp.j() - 150) || '|100.00|44.00', 'PS-3 : date tapée : respectée, même avant le plancher');

  -- PS-4 : jamais terminée (en cours, ou rangée quand la hausse est acceptée) : pas de plancher.
  perform pg_temp.egal(pg_temp.plancher('OUVERTE'), null::date, 'PS-4 : en cours, sans résultat : pas de plancher');
  perform pg_temp.egal(pg_temp.plancher('ABANDON'), null::date, 'PS-4 : rangée sans résultat : pas de plancher');
  perform pg_temp.egal((pg_temp.sugg('OUVERTE') ->> 'date_reference')::date, pg_temp.j() - 150, 'PS-4 : la proposition ne change pas');

  -- PS-6 : régler l'ancienne elle-même : sa propre fin ne la repousse pas, et son carnet s'arrête ce jour-là.
  v_1 := pg_temp.id('D/ELLE');
  perform pg_temp.egal(pg_temp.plancher('ELLE', v_1), null::date, 'PS-6 : sa propre fin ne compte pas');
  o := public.regler_reference_negociation(v_1, pg_temp.fa('ELLE', pg_temp.j() - 60, 312), null, null, null, current_setting('app.utilisateur'));
  c := pg_temp.cn('ELLE');
  perform pg_temp.egal((o ->> 'date_reference') || '|' || c.date_arret || '|' || pg_temp.lignes(c.id), (pg_temp.j() - 150) || '|' || (pg_temp.j() - 60) || '|2:8.00:oui 3:12.00:oui', 'PS-6 : du jour de la hausse à sa fin');
  perform pg_temp.egal(pg_temp.plancher('ELLE'), v_p, 'PS-6 : avec son carnet, le même plancher');
end $$;

-- ------------------------------------------------------------------ PS-5 : deux négociations terminées, une avec carnet et une sans : la fin la plus récente
-- MIXTE : carnet arrêté il y a 100 jours, puis une sans carnet, finie il y a 60 jours. INVERSE : sans carnet il y a 100 jours, puis un carnet arrêté il y a 60 jours.
select pg_temp.garder('D/MIXTE', (pg_temp.ouvrir_a('MIXTE', pg_temp.fa('MIXTE', pg_temp.j() - 150, 208)) ->> 'decision_id')::uuid);
select pg_temp.fin('MIXTE');
select pg_temp.garder('D1/MIXTE', pg_temp.id('D/MIXTE'));
select pg_temp.negocier('INVERSE');
select pg_temp.fin('INVERSE');
reset role;
select set_config('app.carnets_rangement', '1', false);
update public.carnets_hausses set date_arret = pg_temp.j() - 100 where decision_id = pg_temp.id('D1/MIXTE') and archive_le is null;
select set_config('app.carnets_rangement', '', false);
select pg_temp.notee_le('INVERSE', 100);
select pg_temp.egal(pg_temp.plancher('MIXTE') || '|' || pg_temp.plancher('INVERSE'), (pg_temp.j() - 99) || '|' || (pg_temp.j() - 99), 'PS-5 (témoin) : la première fin ; avec un carnet arrêté, sa date (pas celle du résultat)');
set role porte;
select pg_temp.negocier('MIXTE');
select pg_temp.fin('MIXTE');
select pg_temp.garder('D/INVERSE', (pg_temp.ouvrir_a('INVERSE', pg_temp.fa('INVERSE', pg_temp.j() - 30, 520)) ->> 'decision_id')::uuid);
select pg_temp.fin('INVERSE');
reset role;
select pg_temp.egal(pg_temp.id('D/MIXTE') is distinct from pg_temp.id('D1/MIXTE'), true, 'PS-5 (témoin) : une seconde négociation');
select pg_temp.notee_le('MIXTE', 60);
select set_config('app.carnets_rangement', '1', false);
update public.carnets_hausses set date_arret = pg_temp.j() - 60 where decision_id = pg_temp.id('D/INVERSE') and archive_le is null;
select set_config('app.carnets_rangement', '', false);
set role porte;
select pg_temp.egal(pg_temp.plancher(r), pg_temp.j() - 59, 'PS-5 : ' || r || ' : la fin la plus récente') from unnest(array['MIXTE', 'INVERSE']) r;
select pg_temp.egal(pg_temp.plancher(r, pg_temp.id('D/' || r)), pg_temp.j() - 99, 'PS-5 : ' || r || ' : régler la seconde : la première la limite toujours') from unnest(array['MIXTE', 'INVERSE']) r;

-- PS-7 : CHOIX est maintenant réglée (exprès) avant le plancher : le comptage la montre.
\ir ../scripts/169-comptage.sql
select pg_temp.egal(:c169_negociations_trop_tot, 1, 'PS-7 : la négociation réglée avant le plancher est comptée');

-- ------------------------------------------------------------------ PS-8 : autre espace, droits, retour arrière, refus
reset role;
create temp table a169 as select pg_temp.id('ANCIEN') as article;
grant select on a169 to public;
set role porte;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal(public.negociation_date_plancher(article), null::date, 'PS-8 : l''article d''un autre espace : aucun plancher') from a169;
reset role;
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(has_function_privilege(r, 'public.negociation_date_plancher(uuid, uuid)', 'execute'), r = 'porte', 'PS-8 : droit de ' || r)
  from unnest(array['porte', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs']) r;
select pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = 'public.negociation_date_plancher(uuid, uuid)'::regprocedure), false, 'PS-8 : jamais « security definer »');
create temp table fin169 as select pg_temp.lignes_rangees() as l;
-- Le retour arrière = 163 rejouée, mot pour mot (165 réécrit une autre fonction de 163 : rejouée après elle).
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/165_vitesse_negociation.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from retour169), 'PS-8 : le retour arrière remet le texte et les droits de 163');
-- Une base sans 163 : refus en tête, rien n'est installé (l'erreur affichée ici est attendue).
\ir ../scripts/165-revenir.sql
\ir ../scripts/163-revenir.sql
create temp table sans163 as select pg_temp.fonctions() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/169_plancher_sans_carnet.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.fonctions(), (select f from sans163), 'PS-8 : base sans 163 : refus, rien n''est installé');
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/165_vitesse_negociation.sql
\ir ../migrations/169_plancher_sans_carnet.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.fonctions(), (select f from pose169), 'PS-8 : réinstallée, comme avant');
select pg_temp.egal(pg_temp.lignes_rangees(), (select l from fin169), 'PS-8 : aucune ligne écrite');
select set_config('app.par_ou', '', false);
