-- 155 : UNE FACTURE REJETÉE NE DONNE PLUS D'ALERTE DE PRIX (migration 155, R2 du 22/12/2026). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses en exemple.fr,
-- « Fournisseur Prix »). Exemple commun : prix de référence 80 €, facture à 100 € les 10 (+20,00 €, +200,00 €, +25 %). Chaque message commence par le numéro du critère.
-- R2-1 : rejetée = 0 ligne (depuis « à valider » et depuis une facture qui comptait) ; R2-2 : rejet annulé = la même ligne ; R2-3 : à valider et acceptées identiques avant / après 155 ;
-- R2-4 : « À négocier » refusé (facture_rejetee), rien d'écrit ; R2-5 : « Contester » et « Accepter le nouveau prix » aussi ; R2-6 : ce qui était ouvert AVANT le rejet reste et se
-- termine ; R2-7 : texte, colonnes, droits, espaces ; R2-8 : rejeu, retour arrière (égal à un rejeu de 051, 052 puis 073), garde du retour arrière, réinstallation.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '180s';

create temp table p155 (nom text primary key, id uuid);
grant select, insert, update on p155 to public;
create or replace function pg_temp.devant(p_espace text) returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, case p_espace when 'espace-a' then 'personne1@exemple.fr' else 'personne2@exemple.fr' end);
  perform set_config('app.par_ou', 'ecran', false);
end $$;
create or replace function pg_temp.qui() returns text language sql as $$ select current_setting('app.utilisateur') $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p155 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p155 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.siren_espace() returns text language sql as $$
  select pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7155001' else '7155002' end)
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
-- fa(numéro, référence, prix unitaire, il y a N jours) : une facture « à valider » lue par le robot, une ligne de 10 unités.
create or replace function pg_temp.fa(p_nom text, p_ref text, p_prix numeric, p_jours int) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := pg_temp.qui(); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Prix', p_nom, current_date - p_jours, p_prix * 10, 0, p_prix * 10,
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren_espace())))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', p_ref, 'designation', 'Article ' || p_ref, 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', p_prix, 'montant_ht', p_prix * 10, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.accepter(p_f uuid) returns void language plpgsql as $$
begin
  perform public.decider_facture(p_f, 'accepter', pg_temp.id('AG'), null, null, null, pg_temp.qui());
end $$;
create or replace function pg_temp.statut(p_f uuid) returns text language sql as $$ select statut::text from public.factures where id = p_f $$;
create or replace function pg_temp.rejeter(p_f uuid) returns void language plpgsql as $$
begin
  perform public.rejeter_facture(p_f, 'erreur', 'Essai de rejet', null, pg_temp.statut(p_f), pg_temp.qui());
  perform pg_temp.egal(pg_temp.statut(p_f), 'refusee', 'départ : la facture est rejetée');
end $$;
create or replace function pg_temp.annuler(p_f uuid) returns void language plpgsql as $$
begin
  perform public.annuler_rejet_facture(p_f, 'Rejet fait par erreur', pg_temp.qui());
end $$;
create or replace function pg_temp.lig(p_f uuid) returns uuid language sql as $$ select l.id from public.lignes_facture l where l.facture_id = p_f and l.position = 1 $$;
create or replace function pg_temp.dep(p_f uuid) returns jsonb language sql as $$ select to_jsonb(x) from public.v_lignes_prix_reference x where x.facture_id = p_f $$;
create or replace function pg_temp.nb(p_f uuid) returns int language sql as $$ select count(*)::int from public.v_lignes_prix_reference x where x.facture_id = p_f $$;
create or replace function pg_temp.chiffres(p jsonb) returns text language sql as $$
  select concat_ws('|', round((p ->> 'prix_reference')::numeric, 2), round((p ->> 'prix_facture')::numeric, 2), round((p ->> 'ecart_unitaire')::numeric, 2), p ->> 'ecart_montant', p ->> 'ecart_pct')
$$;
-- article(référence, genre) : deux achats acceptés (70 € puis 80 €), puis le prix de référence à 80 € : 'acceptee', ou négocié ('a_negocier' avec un résultat à 80 €).
create or replace function pg_temp.article(p_ref text, p_genre text) returns uuid language plpgsql as $$
declare v_a uuid; v_d date; v_p numeric; v_dec uuid;
begin
  perform pg_temp.accepter(pg_temp.fa('ACH1-' || p_ref, p_ref, 70, 90));
  perform pg_temp.accepter(pg_temp.fa('ACH2-' || p_ref, p_ref, 80, 60));
  select a.id into v_a from public.articles_fournisseur a where a.reference = p_ref;
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = v_a;
  v_dec := public.decider_hausse(v_a, p_genre, v_d, v_p, pg_temp.qui());
  if p_genre = 'a_negocier' then perform public.noter_resultat_decision(v_dec, 'obtenu', 80, null, null, pg_temp.qui()); end if;
  return pg_temp.garder(p_ref, v_a);
end $$;
-- ecrits() : ce que les trois gestes pourraient écrire (décisions, contestations, journal).
create or replace function pg_temp.ecrits() returns text language sql as $$
  select (select count(*) || ':' || coalesce(md5(string_agg(to_jsonb(d)::text, '|' order by d.id)), '') from public.decisions_hausses d)
      || '/' || (select count(*) from public.contestations) || '/' || (select count(*) from public.journal_modifications)
$$;
create or replace function pg_temp.geste(p_fonction text, p_f uuid, p_prix numeric default 100) returns text language sql as $$
  select format('select public.%I(%L, %s, %L)', p_fonction, pg_temp.lig(p_f), p_prix, pg_temp.qui())
$$;
-- etat_155() : le texte et les droits de la vue et des trois gestes.
create or replace function pg_temp.etat_155() returns text language sql as $$
  select (select pg_get_viewdef(c.oid) || coalesce(array_to_string(c.reloptions, ','), '') || c.relacl::text from pg_class c where c.oid = 'public.v_lignes_prix_reference'::regclass)
      || (select string_agg(pg_get_functiondef(p.oid) || p.proacl::text, '|' order by p.proname) from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in ('mettre_a_negocier_ligne', 'contester_prix_ligne', 'accepter_prix_ligne'))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : deux espaces, un fournisseur, une agence
set role porte;
do $$
declare e text; x record;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e);
    select a.agence_id, a.entreprise_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.siren_espace()), null, 'Fournisseur Prix', 'Agence Prix', 'Ville', pg_temp.qui()) a;
    perform pg_temp.garder('AG', x.agence_id);
    perform pg_temp.garder('FO', x.entreprise_id);
  end loop;
  perform pg_temp.devant('espace-a');
  perform pg_temp.article('R-ACC', 'acceptee');
  perform pg_temp.article('R-NEG', 'a_negocier');
  perform pg_temp.article('R-OUV', 'acceptee');
  perform pg_temp.article('R-CTT', 'a_negocier');
  perform pg_temp.article('R-APP', 'acceptee');
  perform pg_temp.article('R-NVX', 'acceptee');
  perform pg_temp.devant('espace-b');
  perform pg_temp.article('R-ACC', 'acceptee');
end $$;

-- ------------------------------------------------------------------ R2-1, R2-2 : rejetée = 0 ligne ; rejet annulé = la même ligne
select pg_temp.devant('espace-a');
do $$
declare f uuid := pg_temp.fa('F1', 'R-ACC', 100, 3); g uuid := pg_temp.fa('F2', 'R-ACC', 100, 5); n uuid := pg_temp.fa('F3', 'R-NEG', 100, 3); v uuid := pg_temp.fa('F4', 'R-ACC', 80, 3);
  x uuid; avant jsonb;
begin
  perform pg_temp.accepter(g);
  perform pg_temp.egal(pg_temp.statut(g), 'acceptee', 'R2-1 : départ, une facture qui compte');
  foreach x in array array[f, g, n] loop
    avant := pg_temp.dep(x);
    perform pg_temp.egal(pg_temp.chiffres(avant), '80.00|100.00|20.00|200.00|25.00', 'R2-1 : avant le rejet : 80 € → 100 €, +25 %');
    perform pg_temp.rejeter(x);
    perform pg_temp.egal(pg_temp.nb(x), 0, 'R2-1 : rejetée : plus aucune ligne (depuis ' || (avant ->> 'statut_facture') || ', prix ' || (avant ->> 'genre') || ')');
    perform pg_temp.egal((select count(*)::int from public.lignes_facture l where l.facture_id = x), 1, 'R2-1 : la ligne de la facture, elle, est toujours là');
    perform pg_temp.annuler(x);
    perform pg_temp.egal(pg_temp.statut(x), avant ->> 'statut_facture', 'R2-2 : le rejet est annulé');
    perform pg_temp.egal(pg_temp.dep(x), avant, 'R2-2 : la même ligne revient, chiffre pour chiffre');
  end loop;
  perform pg_temp.egal(pg_temp.nb(v), 0, 'R2-1 (cas vide) : au prix de référence, rien');
  perform pg_temp.rejeter(v);
  perform pg_temp.egal(pg_temp.nb(v), 0, 'R2-1 (cas vide) : rejetée sans dépassement, toujours rien');
end $$;

-- ------------------------------------------------------------------ R2-4, R2-5 : les trois gestes sont fermés, rien n'est écrit
do $$
declare f uuid := pg_temp.fa('F5', 'R-ACC', 100, 2); n uuid := pg_temp.fa('F6', 'R-NEG', 100, 2); avant text; g text;
begin
  perform pg_temp.rejeter(f);
  perform pg_temp.rejeter(n);
  avant := pg_temp.ecrits();
  perform pg_temp.doit_echouer(pg_temp.geste('mettre_a_negocier_ligne', f), 'facture_rejetee');
  perform pg_temp.doit_echouer(pg_temp.geste('mettre_a_negocier_ligne', n), 'facture_rejetee');
  perform pg_temp.egal(pg_temp.ecrits(), avant, 'R2-4 : « À négocier » refusé : aucune décision, aucune ligne de journal');
  -- Contester : le refus passe avant « pas_negocie » (prix accepté) et vaut sur un prix négocié.
  foreach g in array array['contester_prix_ligne', 'accepter_prix_ligne'] loop
    perform pg_temp.doit_echouer(pg_temp.geste(g, n), 'facture_rejetee');
    perform pg_temp.doit_echouer(pg_temp.geste(g, f), 'facture_rejetee');
    perform pg_temp.egal(pg_temp.ecrits(), avant, 'R2-5 : ' || g || ' refusé : rien n''est écrit');
  end loop;
  -- L'ordre des refus : la personne et la ligne d'abord ; le prix vu ensuite seulement.
  foreach g in array array['mettre_a_negocier_ligne', 'contester_prix_ligne', 'accepter_prix_ligne'] loop
    perform pg_temp.doit_echouer(format('select public.%I(%L, 100, %L)', g, pg_temp.lig(f), ''), 'qui_obligatoire');
    perform pg_temp.doit_echouer(format('select public.%I(%L, 100, %L)', g, gen_random_uuid(), pg_temp.qui()), 'ligne_introuvable');
    perform pg_temp.doit_echouer(pg_temp.geste(g, f, 99), 'facture_rejetee');
  end loop;
  -- Rejet annulé : les gestes d'avant remarchent, avec leurs refus d'avant.
  perform pg_temp.annuler(n);
  perform pg_temp.doit_echouer(pg_temp.geste('contester_prix_ligne', n, 99), 'prix_change');
  perform pg_temp.egal(public.contester_prix_ligne(pg_temp.lig(n), 100, pg_temp.qui()) is not null, true, 'R2-5 : rejet annulé : « Contester » remarche');
end $$;

-- ------------------------------------------------------------------ R2-6 : ce qui était ouvert AVANT le rejet reste, et se termine
do $$
declare f uuid := pg_temp.fa('F7', 'R-OUV', 100, 2); c uuid := pg_temp.fa('F8', 'R-CTT', 100, 2); a uuid := pg_temp.fa('F9', 'R-APP', 100, 2); x uuid := pg_temp.fa('F10', 'R-NVX', 100, 2);
  d uuid; k uuid; da uuid; vd jsonb; vk jsonb; avant text;
begin
  d := public.mettre_a_negocier_ligne(pg_temp.lig(f), 100, pg_temp.qui());
  k := public.contester_prix_ligne(pg_temp.lig(c), 100, pg_temp.qui());
  vd := (select to_jsonb(t) from public.v_discussions t where t.decision_id = d);
  vk := (select to_jsonb(t) from public.v_contestations t where t.contestation_id = k);
  perform pg_temp.rejeter(f);
  perform pg_temp.rejeter(c);
  perform pg_temp.egal((select to_jsonb(t) from public.v_discussions t where t.decision_id = d), vd, 'R2-6 : la négociation ouverte avant le rejet est inchangée');
  perform pg_temp.egal((select to_jsonb(t) from public.v_contestations t where t.contestation_id = k), vk, 'R2-6 : la contestation ouverte avant le rejet est inchangée');
  avant := pg_temp.ecrits();
  perform pg_temp.doit_echouer(pg_temp.geste('mettre_a_negocier_ligne', f), 'facture_rejetee');
  perform pg_temp.egal(pg_temp.ecrits(), avant, 'R2-6 : un second clic sur « À négocier » est refusé, la négociation ouverte ne bouge pas');
  perform pg_temp.egal(public.noter_suivi_decision(d, 'Essai de note', pg_temp.qui()), d, 'R2-6 : la note de suivi s''enregistre');
  perform pg_temp.egal(public.noter_contact_decision(d, pg_temp.qui()), d, 'R2-6 : le contact s''enregistre');
  perform pg_temp.egal((select t.etat from public.v_discussions t where t.decision_id = d), 'en_discussion', 'R2-6 : elle passe « en négociation »');
  perform public.noter_resultat_decision(d, 'obtenu', 90, null, null, pg_temp.qui());
  perform pg_temp.egal((select t.etat || '|' || round(t.prix_obtenu, 2) from public.v_discussions t where t.decision_id = d), 'accord|90.00', 'R2-6 : son résultat s''enregistre');
  perform public.noter_resultat_contestation(k, 'avoir_obtenu', 200, null, pg_temp.qui());
  perform pg_temp.egal((select t.etat from public.v_contestations t where t.contestation_id = k), 'avoir_obtenu', 'R2-6 : le résultat de la contestation s''enregistre');
  -- Le chemin des « négociations du fournisseur » (note d'appel avec un prix, 079) clôt une négociation née d'une facture rejetée.
  da := public.mettre_a_negocier_ligne(pg_temp.lig(a), 100, pg_temp.qui());
  perform pg_temp.rejeter(a);
  perform pg_temp.egal((select count(*)::int from public.v_negociations t where t.decision_id = da and t.etat = 'a_negocier'), 1, 'R2-6 : elle est toujours dans les négociations du fournisseur');
  perform public.noter_appel_fournisseur(pg_temp.id('FO'), 'Appel essai', jsonb_build_array(jsonb_build_object('decision_id', da, 'prix', 90)), pg_temp.qui());
  perform pg_temp.egal((select t.etat || '|' || round(t.prix_obtenu, 2) from public.v_discussions t where t.decision_id = da), 'accord|90.00', 'R2-6 : la note d''appel avec un prix la termine');
  -- Un prix accepté AVANT le rejet reste le prix de référence.
  perform public.accepter_prix_ligne(pg_temp.lig(x), 100, pg_temp.qui());
  perform pg_temp.rejeter(x);
  perform pg_temp.egal((select t.genre || '|' || round(t.prix_reference, 2) from public.v_prix_reference t where t.article_fournisseur_id = pg_temp.id('R-NVX')), 'accepte|100.00',
    'R2-6 : un prix accepté avant le rejet reste le prix de référence');
end $$;

-- ------------------------------------------------------------------ R2-7 : texte, colonnes, droits, espaces
do $$
declare f uuid;
begin
  perform pg_temp.devant('espace-b');
  perform pg_temp.egal((select count(*)::int from public.v_lignes_prix_reference), 0, 'R2-7 : l''espace b ne voit aucune ligne de l''espace a');
  f := pg_temp.fa('B1', 'R-ACC', 100, 3);
  perform pg_temp.egal(pg_temp.nb(f), 1, 'R2-7 : espace b : la facture sonne');
  perform pg_temp.rejeter(f);
  perform pg_temp.egal(pg_temp.nb(f), 0, 'R2-7 : espace b : rejetée, elle ne sonne plus');
  perform pg_temp.doit_echouer(pg_temp.geste('mettre_a_negocier_ligne', f), 'facture_rejetee');
  insert into p155 values ('ligne-b', pg_temp.lig(f)) on conflict (nom) do nothing;
  perform pg_temp.devant('espace-a');
  perform pg_temp.egal((select count(*) > 0 from public.v_lignes_prix_reference), true, 'R2-7 : l''espace a garde ses lignes');
  perform pg_temp.doit_echouer(format('select public.mettre_a_negocier_ligne(%L, 100, %L)', (select id from p155 where nom = 'ligne-b'), pg_temp.qui()), 'ligne_introuvable');
end $$;
reset role;
do $$
declare v text := pg_get_viewdef('public.v_lignes_prix_reference'::regclass); r text; g text;
begin
  perform pg_temp.egal(strpos(v, 'reference_utile(') > 0 and strpos(v, 'normaliser_reference(l.reference_fournisseur)') = 0, true, 'R2-7 : la règle des références fourre-tout (073) est gardée');
  perform pg_temp.egal(strpos(v, 'refusee'), 0, 'R2-7 : la vue ne nomme plus « refusee »');
  perform pg_temp.egal((select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_lignes_prix_reference'::regclass and a.attnum > 0),
    'ligne_id:uuid,facture_id:uuid,position:integer,numero:text,date_facture:date,statut_facture:text,article_fournisseur_id:uuid,fournisseur_id:uuid,fournisseur:text,designation:text,'
    || 'reference_fournisseur:text,unite_prix:text,decision_id:uuid,resultat_id:uuid,genre:text,prix_reference:numeric,fixe_le:date,fixe_par:text,date_fin:date,prix_facture:numeric,'
    || 'quantite_facturee:numeric,ecart_unitaire:numeric,ecart_montant:numeric,ecart_pct:numeric', 'R2-7 : les 24 colonnes, même ordre, mêmes types');
  perform pg_temp.egal((select c.reloptions from pg_class c where c.oid = 'public.v_lignes_prix_reference'::regclass), array['security_invoker=true'], 'R2-7 : security_invoker');
  foreach r in array array['porte', 'robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_lignes_prix_reference', 'select'), true, 'R2-7 : ' || r || ' lit la vue');
    perform pg_temp.egal(has_table_privilege(r, 'public.v_lignes_prix_reference', 'insert, update, delete'), false, 'R2-7 : ' || r || ' ne fait que lire la vue');
  end loop;
  foreach r in array array['robot_courrier', 'robot_lecture', 'public'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_lignes_prix_reference', 'select'), false, 'R2-7 : ' || r || ' ne lit pas la vue');
  end loop;
  foreach g in array array['mettre_a_negocier_ligne', 'contester_prix_ligne', 'accepter_prix_ligne'] loop
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || g || '(uuid, numeric, text, uuid)', 'execute'), true, 'R2-7 : la porte appelle ' || g);
    foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'public'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || g || '(uuid, numeric, text, uuid)', 'execute'), false, 'R2-7 : ' || r || ' n''appelle pas ' || g);
    end loop;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                          and p.proname in ('mettre_a_negocier_ligne', 'contester_prix_ligne', 'accepter_prix_ligne')), 0, 'R2-7 : aucune fonction « security definer »');
end $$;

-- ------------------------------------------------------------------ R2-3, R2-8 : avant / après ; rejeu ; retour arrière ; réinstallation
create temp table t155 (etape text primary key, etat text, ecrits text);
-- Une facture rejetée en vigueur (F5) : elle doit sonner sans 155, plus avec.
insert into t155 values ('155', pg_temp.etat_155(), pg_temp.ecrits());
create temp table lignes_apres as select * from public.v_lignes_prix_reference;
\ir ../migrations/155_rejetee_hors_prix_reference.sql
-- 229 redéfinit v_lignes_prix_reference (une ligne écartée ne donne plus de prix) : après un rejeu de 155, 229 est rejouée.
\ir ../migrations/229_prix_vrais_achats.sql
-- 247 ajoute la règle de fiche à la même vue : après un rejeu de 155 et 229, 247 est rejouée.
\ir ../migrations/247_regle_fiche_fournisseur.sql
\ir aides.inc
select pg_temp.devant('espace-a');
select pg_temp.egal(pg_temp.etat_155(), (select etat from t155 where etape = '155'), 'R2-8 : 155 rejouée : identique');
\ir ../scripts/155-revenir.sql
insert into t155 values ('revenu', pg_temp.etat_155(), pg_temp.ecrits());
create temp table lignes_avant as select * from public.v_lignes_prix_reference;
do $$
begin
  perform pg_temp.egal((select count(*)::int from lignes_avant where facture_id = pg_temp.id('F5')), 1, 'R2-3 : sans 155, la facture rejetée sonnait');
  perform pg_temp.egal((select count(*)::int from lignes_apres where statut_facture = 'refusee'), 0, 'R2-3 : avec 155, aucune ligne rejetée');
  perform pg_temp.egal((select count(distinct statut_facture)::int from lignes_apres where statut_facture in ('a_valider', 'acceptee')), 2, 'R2-3 : le jeu contient des factures à valider ET acceptées');
  perform pg_temp.egal((select count(*)::int from (select * from lignes_avant where statut_facture <> 'refusee' except all select * from lignes_apres) x), 0, 'R2-3 : aucune ligne perdue');
  perform pg_temp.egal((select count(*)::int from (select * from lignes_apres except all select * from lignes_avant where statut_facture <> 'refusee') x), 0, 'R2-3 : aucune ligne en plus');
  perform pg_temp.egal(strpos((select etat from t155 where etape = 'revenu'), 'facture_rejetee'), 0, 'R2-8 : 155-revenir retire le refus « facture_rejetee »');
  perform pg_temp.egal(strpos(pg_get_viewdef('public.v_lignes_prix_reference'::regclass), 'reference_utile(') > 0, true, 'R2-8 : 155-revenir garde reference_utile (073)');
end $$;
\ir ../scripts/155-revenir.sql
select pg_temp.egal(pg_temp.etat_155(), (select etat from t155 where etape = 'revenu'), 'R2-8 : 155-revenir rejoué : identique');
-- La garde : sans le geste de 052, 155-revenir ne recrée rien (transaction annulée ensuite).
begin;
alter function public.mettre_a_negocier_ligne(uuid, numeric, text, uuid) rename to essai_155_mise_de_cote;
\ir ../scripts/155-revenir.sql
select pg_temp.egal(to_regprocedure('public.mettre_a_negocier_ligne(uuid, numeric, text, uuid)') is null, true, 'R2-8 : la garde : 155-revenir ne fait pas revenir une fonction de 052 retirée');
rollback;
-- L'état « d'avant 155 » pour de vrai : 051, 052 puis 073 rejouées. 155-revenir doit rendre exactement cela.
\ir ../migrations/051_prix_reference.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/073_references_fourre_tout.sql
\ir aides.inc
select pg_temp.devant('espace-a');
select pg_temp.egal(pg_temp.etat_155(), (select etat from t155 where etape = 'revenu'), 'R2-8 : 155-revenir = l''état d''un rejeu de 051, 052 puis 073 (vue, trois gestes, droits)');
\ir ../migrations/155_rejetee_hors_prix_reference.sql
\ir ../migrations/229_prix_vrais_achats.sql
\ir ../migrations/247_regle_fiche_fournisseur.sql
\ir ../scripts/155-comptage.sql
select pg_temp.devant('espace-a');
select pg_temp.egal(pg_temp.etat_155(), (select etat from t155 where etape = '155'), 'R2-8 : 155 réinstallée : tout revient');
select pg_temp.egal(pg_temp.nb(pg_temp.id('F5')), 0, 'R2-8 : la facture rejetée ne sonne plus');
select pg_temp.egal((select ecrits from t155 where etape = 'revenu'), (select ecrits from t155 where etape = '155'), 'R2-8 : ni 155 ni son retour arrière n''écrivent une ligne');
