-- 156 : OUVRIR UNE NÉGOCIATION, LA PORTE (migration 156, machine à calculer, PR 2a). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (NP-n). « node outils/base/tester.js --seul 156 », et avec --comme-cloudsql.
-- LES DATES sont relatives au jour du test : A = l'année en cours ; l'exemple (100 €, puis 104 € le 12/06, puis 104 € le 18/09) est joué dans l'année A-1 (toujours dans le passé).
-- Les aides sont celles du test 137 (mêmes chemins que l'écran : une facture est acceptée par la vue « factures »).
-- Ce que ce fichier ne peut pas jouer : deux personnes qui ouvrent VRAIMENT en même temps (le verrou est vérifié par sa présence, pas par une course).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';

-- ------------------------------------------------------------------ NP-15 (début) : la migration se rejoue, et ne change rien
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table def156 as
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) as fonctions
    from pg_proc p where p.pronamespace = 'public'::regnamespace;
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql   -- 161 redéfinit suggerer_negociation : toujours rejouée après 156
\ir ../migrations/163_proposition_negociation.sql   -- 163 redéfinit les trois fonctions : toute la suite joue ses textes
\ir ../migrations/164_copie_comptee_hors_avoir.sql   -- 164 redéfinit negociation_achats_article : toujours rejouée après 161
\ir ../migrations/165_vitesse_negociation.sql   -- 165 redéfinit negociation_repere_propose (mêmes résultats, plus vite)
\ir ../migrations/169_plancher_sans_carnet.sql
\ir ../migrations/173_prix_de_reference_negocie.sql   -- 173 redéfinit la proposition et le réglage : toujours rejouée après 163 et 165
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p156 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p156 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p156 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p156 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
$$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate || ':' || sqlerrm);
  end;
  return 'ok';
end $$;
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
-- lg(référence, désignation, quantité, montant HT, unité) : une ligne de facture.
create or replace function pg_temp.lg(p_ref text, p_des text, p_q numeric, p_m numeric, p_unite text default 'palette') returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', p_ref, 'designation', p_des, 'quantite', p_q, 'unite', p_unite,
                            'prix_unitaire_ht', round(p_m / nullif(p_q, 0), 2), 'montant_ht', p_m, 'taux_tva', 20)
$$;
-- four(clé, nom, début de SIREN) : un fournisseur et son agence ; chantier() : le chantier de l'espace.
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
-- attente(fournisseur, numéro, date, lignes, type) : une facture « à valider », écrite par n8n (rôle robot_reflets) ; gardée sous son numéro.
create or replace function pg_temp.attente(p_cle text, p_num text, p_date date, p_lignes jsonb, p_type text default 'facture') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_m numeric;
  v_nom text := (select txt from p156 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p156 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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
-- accepter(fournisseur, facture) : l'acceptation, comme l'écran (agence et chantier).
create or replace function pg_temp.accepter(p_cle text, p_facture uuid) returns void language plpgsql as $$
begin
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG_' || p_cle), chantier_id = pg_temp.id('CH'),
         decide_par = current_setting('app.utilisateur'), decide_par_id = gen_random_uuid() where id = p_facture;
end $$;
-- achat(fournisseur, numéro, date, lignes) : une facture acceptée.
create or replace function pg_temp.achat(p_cle text, p_num text, p_date date, p_lignes jsonb) returns uuid language plpgsql as $$
declare f uuid;
begin
  f := pg_temp.attente(p_cle, p_num, p_date, p_lignes);
  perform pg_temp.accepter(p_cle, f);
  return f;
end $$;
-- un(fournisseur, référence, date, quantité, montant, unité) : une facture acceptée d'UNE ligne ; numéro = référence + date + montant.
create or replace function pg_temp.un(p_cle text, p_ref text, p_date date, p_q numeric, p_m numeric, p_unite text default 'palette') returns uuid language sql as $$
  select pg_temp.achat(p_cle, p_ref || '/' || p_date || '/' || p_m, p_date, jsonb_build_array(pg_temp.lg(p_ref, 'Article ' || p_ref, p_q, p_m, p_unite)))
$$;
-- fa(référence, date, montant) : la facture créée par un().
create or replace function pg_temp.fa(p_ref text, p_date date, p_m numeric) returns uuid language sql as $$ select pg_temp.id(p_ref || '/' || p_date || '/' || p_m) $$;
-- art(fournisseur, référence) : l'article du fournisseur (gardé sous sa référence).
create or replace function pg_temp.art(p_cle text, p_ref text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select a.id into v from public.articles_fournisseur a where a.fournisseur_id = pg_temp.id('FO_' || p_cle) and a.reference = p_ref;
  if v is null then raise exception 'article % introuvable', p_ref; end if;
  return pg_temp.garder(p_ref, v);
end $$;
-- lig(facture, rang) : la ligne en vigueur d'une facture (rang 1 = la première).
create or replace function pg_temp.lig(p_facture uuid, p_rang integer default 1) returns uuid language sql as $$
  select l.id from public.lignes_facture_lues l where l.facture_id = p_facture and l.archive_le is null order by l."position", l.id offset p_rang - 1 limit 1
$$;
-- ca(référence, année) : le carnet permanent en vigueur de l'article au 1er janvier de l'année A + décalage ; cn(référence) : son carnet de négociation en vigueur.
create or replace function pg_temp.ca(p_ref text, p_decalage integer default 0) returns public.carnets_hausses language sql as $$
  select c.* from public.carnets_hausses c
   where c.article_fournisseur_id = pg_temp.id(p_ref) and c.sorte = 'annuel' and c.date_depart = pg_temp.jd(p_decalage, 1, 1) and c.archive_le is null
$$;
create or replace function pg_temp.cn(p_ref text) returns public.carnets_hausses language sql as $$
  select c.* from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id(p_ref) and c.sorte = 'negociation' and c.archive_le is null
$$;
-- lignes(carnet) : les lignes en vigueur d'un carnet, en texte : « quantité:montant:compté » dans l'ordre des achats (dans une même facture : par quantité).
create or replace function pg_temp.lignes(p_carnet uuid) returns text language sql as $$
  select coalesce(string_agg(l.quantite::text || ':' || coalesce(l.montant::text, '-') || ':' || case when l.compte then 'oui' else l.raison end, ' '
                             order by l.date_achat, l.facture_arrivee_le, l.facture_id, l.quantite, l.ligne_id), '')
    from public.carnets_hausses_lignes l where l.carnet_id = p_carnet and l.archive_le is null
$$;
-- photo(référence, sorte) : tout ce que les carnets de l'article contiennent (carnets et lignes, archivés compris, avec refait_le) : sert aux tests « rien ne change ».
create or replace function pg_temp.photo(p_ref text, p_sorte text default null) returns text language sql as $$
  select md5(coalesce((select string_agg(c::text, '|' order by c.id) from public.carnets_hausses c
                        where c.article_fournisseur_id = pg_temp.id(p_ref) and (p_sorte is null or c.sorte = p_sorte)), '')
          || '#' ||
          coalesce((select string_agg(l::text, '|' order by l.id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id
                     where c.article_fournisseur_id = pg_temp.id(p_ref) and (p_sorte is null or c.sorte = p_sorte)), ''))
$$;
-- negocier(référence, décision) : la décision de l'article (decider_hausse avec le prix vu, comme l'écran) ; gardée sous « D/référence ».
create or replace function pg_temp.negocier(p_ref text, p_decision text default 'a_negocier') returns uuid language plpgsql as $$
declare v_d date; v_p numeric; v_id uuid;
begin
  select e.date_dernier, e.prix_dernier into v_d, v_p from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p_ref);
  v_id := public.decider_hausse(pg_temp.id(p_ref), p_decision, v_d, v_p, current_setting('app.utilisateur'));
  return pg_temp.garder('D/' || p_ref, v_id);
end $$;
-- regler(référence, facture, date, prix tapé, origine) : le réglage de la négociation de l'article (voie et personne de la séance).
create or replace function pg_temp.regler(p_ref text, p_facture uuid, p_date date, p_prix numeric default null, p_origine text default null) returns jsonb language sql as $$
  select public.regler_reference_negociation(pg_temp.id('D/' || p_ref), p_facture, p_date, p_prix, p_origine, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.ecarts() returns integer language sql as $$ select count(*)::int from public.v_carnets_hausses_ecarts $$;
-- compter() : le nombre de lignes de chaque table de données (hors tables neuves et tables de structure), journal compris.
create or replace function pg_temp.compter() returns jsonb language plpgsql as $$
declare v_role text := current_user; v_r record; v_n bigint; v_j jsonb := '{}'::jsonb;
begin
  reset role;
  for v_r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
                and c.relname not in ('carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'registre_tables', 'mode_emploi_objets', 'mode_emploi_champs')
              order by 1 loop
    execute format('select count(*) from public.%I', v_r.relname) into v_n;
    v_j := v_j || jsonb_build_object(v_r.relname, v_n);
  end loop;
  execute format('set role %I', v_role);
  return v_j;
end $$;
create or replace function pg_temp.changes(p_avant jsonb, p_apres jsonb) returns text language sql as $$
  select coalesce(string_agg(k || ' ' || (p_avant ->> k) || '->' || (p_apres ->> k), ', ' order by k), '') from jsonb_object_keys(p_apres) k where p_avant -> k is distinct from p_apres -> k
$$;
-- rangees() : le nombre de carnets et de lignes de carnet (en vigueur et archivés) de l'espace : sert à prouver qu'un second passage n'écrit rien.
create or replace function pg_temp.rangees() returns text language sql as $$
  select (select count(*) || '/' || count(*) filter (where archive_le is not null) || '/' || coalesce(max(refait_le)::text, '-') from public.carnets_hausses)
      || ' ' || (select count(*) || '/' || count(*) filter (where archive_le is not null) from public.carnets_hausses_lignes)
      || ' ' || (select count(*) from public.negociations_references)
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- etat(référence) : décisions / en cours / réglages / réglages en vigueur / carnets de négociation (toutes versions) de l'article : « rien n'est écrit » = même texte.
create or replace function pg_temp.etat(p_ref text) returns text language sql as $$
  select (select count(*) || '/' || count(*) filter (where archive_le is null) || '/' || coalesce(string_agg(id::text, ',' order by id) filter (where archive_le is null), '-')
            from public.decisions_hausses where article_fournisseur_id = pg_temp.id(p_ref))
      || ' ' || (select count(*) || '/' || count(*) filter (where n.archive_le is null) from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id
                  where d.article_fournisseur_id = pg_temp.id(p_ref))
      || ' ' || (select count(*) || '/' || count(*) filter (where archive_le is null) from public.carnets_hausses where article_fournisseur_id = pg_temp.id(p_ref) and sorte = 'negociation')
$$;
-- nb(référence) : le même état sans les identifiants : « décisions/en cours réglages/en vigueur carnets/en vigueur ».
create or replace function pg_temp.nb(p_ref text) returns text language sql as $$ select regexp_replace(pg_temp.etat(p_ref), '^(\d+/\d+)/\S+', '\1') $$;
-- sugg(…) : la proposition ; ouvrir_a(…) : ouvrir par l'article, avec la date et le prix du dernier achat ; ouvrir_l(…) : ouvrir par une ligne, avec le prix facturé vu.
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
create or replace function pg_temp.ouvrir_l(p_ligne uuid, p_vu numeric, p_facture uuid default null, p_date date default null, p_prix numeric default null) returns jsonb language sql as $$
  select public.ouvrir_negociation(null, null, null, p_ligne, p_vu, p_facture, p_date, p_prix, null, current_setting('app.utilisateur'))
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu (chaque instruction est une transaction : les heures d'arrivée diffèrent)
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7156011');
-- L'exemple à 100 €, une fois par scénario : NP1 (proposer), NP6 à NP13 (ouvrir), NPK (la chaîne d'origine « prix convenu »).
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('A', r, pg_temp.jd(-1, 6, 12), 2, 208), pg_temp.un('A', r, pg_temp.jd(-1, 9, 18), 5, 520), pg_temp.art('A', r)
  from unnest(array['NP1', 'NP6a', 'NP6b', 'NP6c', 'NP6d', 'NP7', 'NP9', 'NP10', 'NP11', 'NP12', 'NP13', 'NP26']) r;
-- NP2 : deux factures le jour du passage, arrivées l'une après l'autre.
select pg_temp.un('A', 'NP2', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.art('A', 'NP2');
select pg_temp.achat('A', 'NP2-a', pg_temp.jd(-1, 6, 12), jsonb_build_array(pg_temp.lg('NP2', 'Article NP2', 1, 104)));
select pg_temp.achat('A', 'NP2-b', pg_temp.jd(-1, 6, 12), jsonb_build_array(pg_temp.lg('NP2', 'Article NP2', 2, 208)));
select pg_temp.un('A', 'NP2', pg_temp.jd(-1, 9, 18), 5, 520);
-- NP4 : un prix stable, et un prix qui baisse (104 € puis 100 €). NP4u : un seul achat.
select pg_temp.un('A', 'NP4s', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('A', 'NP4s', pg_temp.jd(-1, 6, 12), 2, 200), pg_temp.art('A', 'NP4s');
select pg_temp.un('A', 'NP4b', pg_temp.jd(-1, 5, 5), 1, 104), pg_temp.un('A', 'NP4b', pg_temp.jd(-1, 6, 12), 2, 200), pg_temp.art('A', 'NP4b');
select pg_temp.un('A', 'NP4u', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.art('A', 'NP4u');
-- NP8 : prix accepté à 104 €, puis DEUX factures le même jour à 110 € (la ligne de la seconde sera contestée). NP27 : pareil, avec une facture qui sera rejetée et une « à valider ».
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('A', r, pg_temp.jd(-1, 6, 12), 2, 208), pg_temp.art('A', r) from unnest(array['NP8', 'NP27']) r;
select pg_temp.negocier('NP8', 'acceptee'), pg_temp.negocier('NP27', 'acceptee');
select pg_temp.achat('A', 'NP8-a', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('NP8', 'Article NP8', 1, 110)));
select pg_temp.achat('A', 'NP8-b', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('NP8', 'Article NP8', 2, 220)));
select pg_temp.attente('A', 'NP27-av', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('NP27', 'Article NP27', 1, 110)));
select pg_temp.achat('A', 'NP27-rej', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('NP27', 'Article NP27', 2, 220)));

-- ------------------------------------------------------------------ Proposer
do $$
declare s jsonb;
begin
  -- NP-1
  s := pg_temp.sugg('NP1', pg_temp.fa('NP1', pg_temp.jd(-1, 9, 18), 520));
  perform pg_temp.egal((s ->> 'prix_reference')::numeric, 100.00, 'NP-1 : 100 €, 104 € le 12/06, 104 € le 18/09 (facture choisie) : prix proposé 100 €');
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.jd(-1, 6, 12), 'NP-1 : date proposée 12/06');
  perform pg_temp.egal(s ->> 'cas', 'proposition', 'NP-1 : cas');
  perform pg_temp.egal(s ->> 'facture_reliee_par', 'personne', 'NP-1 : la facture est celle de la personne');
  perform pg_temp.egal((s ->> 'reference_date')::date, pg_temp.jd(-1, 5, 5), 'NP-1 : le prix de 100 € vient de l''achat du 05/05');
  perform pg_temp.egal(s ->> 'origine_reference', 'achat', 'NP-1 : origine : le dernier achat avant la date');
  perform pg_temp.egal((s ->> 'total_euros')::numeric, 28.00, 'NP-1 : coût : 7 unités à 4 € de plus');
  perform pg_temp.egal(s ->> 'nb_achats', '2', 'NP-1 : deux achats depuis la date');
  perform pg_temp.egal(s ->> 'unite' is not null, true, 'NP-1 : l''unité est rendue');
  -- NP-2
  s := pg_temp.sugg('NP1');
  perform pg_temp.egal((s ->> 'facture_id')::uuid, pg_temp.fa('NP1', pg_temp.jd(-1, 6, 12), 208), 'NP-2 : sans facture donnée : celle du jour où le prix a changé');
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.jd(-1, 6, 12), 'NP-2 : et sa date');
  perform pg_temp.egal(s ->> 'facture_reliee_par', null::text, 'NP-2 : proposée, pas encore confirmée par une personne : relation vide');
  s := pg_temp.sugg('NP2');
  perform pg_temp.egal((s ->> 'facture_id')::uuid, pg_temp.id('NP2-b'), 'NP-2 : deux factures ce jour-là : la plus récemment arrivée');
  -- NP-3
  s := pg_temp.sugg('NP1', null, pg_temp.jd(-1, 6, 13));
  perform pg_temp.egal((s ->> 'facture_id')::uuid || '|' || (s ->> 'facture_reliee_par'), pg_temp.fa('NP1', pg_temp.jd(-1, 9, 18), 520) || '|date', 'NP-3 : date seule : la première facture depuis cette date');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric, 104.00, 'NP-3 : date donnée : le prix la suit (dernier prix avant elle)');
  s := pg_temp.sugg('NP1', null, pg_temp.jd(-1, 6, 13), 98);
  perform pg_temp.egal(round((s ->> 'prix_reference')::numeric, 2) || '|' || (s ->> 'origine_reference'), '98.00|tape', 'NP-3 : un prix tapé ne bouge pas, origine « tape »');
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.jd(-1, 6, 13), 'NP-3 : la date donnée non plus');
  s := pg_temp.sugg('NP1', null, pg_temp.jd(-1, 5, 6), 98);
  perform pg_temp.egal((s ->> 'prix_reference')::numeric, 98.00, 'NP-3 : une autre date, même prix tapé');
  -- NP-4
  perform pg_temp.egal((select count(*)::int from public.v_hausses_passage p where p.article_fournisseur_id = pg_temp.id('NP4b') and p.date_passage is not null), 1,
                       'NP-4 (témoin) : après une BAISSE, le jour de passage est rempli : il ne suffit pas à dire « hausse »');
  for s in select pg_temp.sugg(r) from unnest(array['NP4s', 'NP4b', 'NP4u']) r loop
    perform pg_temp.egal(s ->> 'cas', 'aucune_hausse', 'NP-4 : prix stable, en baisse, ou un seul achat : aucune_hausse');
    perform pg_temp.egal(jsonb_strip_nulls(s), '{"cas": "aucune_hausse"}'::jsonb, 'NP-4 : tout le reste est vide, jamais 0');
    perform pg_temp.egal((select count(*)::int from jsonb_object_keys(s)), 18, 'NP-4 : et les dix-huit clés sont là (douze de 156, six de 163)');
  end loop;
  -- NP-28
  s := pg_temp.sugg('NP4b', pg_temp.fa('NP4b', pg_temp.jd(-1, 6, 12), 200));
  perform pg_temp.egal(s ->> 'cas', 'proposition', 'NP-28 : facture donnée sur un article qui n''est pas en hausse : proposition quand même');
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.jd(-1, 6, 12), 'NP-28 : la date de la règle T5');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric, 104.00, 'NP-28 : le dernier prix avant elle');
  s := pg_temp.sugg('NP4b', pg_temp.fa('NP4b', pg_temp.jd(-1, 6, 12), 200), null, 97, 'prix_convenu');
  perform pg_temp.egal(round((s ->> 'prix_reference')::numeric, 2) || '|' || (s ->> 'origine_reference'), '97.00|prix_convenu', 'NP-28 : origine « prix_convenu » rendue avec le prix tapé');
  -- Sans prix avant la date : vide, jamais 0.
  s := pg_temp.sugg('NP4u', pg_temp.fa('NP4u', pg_temp.jd(-1, 5, 5), 100));
  perform pg_temp.egal((s ->> 'prix_reference') is null and (s ->> 'total_euros') is null, true, 'NP-28 : aucun achat avant : prix et coût vides, jamais 0');
  -- Les refus, mêmes mots que le réglage.
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L)', gen_random_uuid()), 'article_introuvable');
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L, %L)', pg_temp.id('NP1'), pg_temp.id('NP2-a')), 'facture_sans_cet_article');
  perform pg_temp.egal(pg_temp.sugg('NP27', pg_temp.id('NP27-av')) ->> 'cas', 'proposition', 'NP-27 (161) : une facture qui ne compte pas encore se propose');
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L, %L, %L)', pg_temp.id('NP1'), pg_temp.fa('NP1', pg_temp.jd(-1, 6, 12), 208), pg_temp.jd(-1, 6, 13)), 'date_facture_differente');
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L, null, %L)', pg_temp.id('NP1'), pg_temp.jd(-1, 9, 19)), 'aucun_achat_depuis');
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L, null, null, 0)', pg_temp.id('NP1')), 'prix_invalide');
  perform pg_temp.doit_echouer(format('select public.suggerer_negociation(%L, null, null, 98, %L)', pg_temp.id('NP1'), 'autre'), 'origine_invalide');
end $$;

-- NP-5 : proposer n'écrit rien : mêmes comptages, et cela passe dans une transaction en lecture seule.
reset role;
create temp table avant5 as select pg_temp.compter() as c, pg_temp.rangees() as r;
set role porte;
begin transaction read only;
select pg_temp.egal(pg_temp.sugg('NP1') ->> 'cas', 'proposition', 'NP-5 : sous le rôle porte, dans une transaction en lecture seule');
select pg_temp.egal(pg_temp.sugg('NP1', null, pg_temp.jd(-1, 6, 13), 98) ->> 'cas', 'proposition', 'NP-5 : avec une date et un prix tapé aussi');
commit;
reset role;
do $$ begin
  perform pg_temp.egal(pg_temp.changes((select c from avant5), pg_temp.compter()), '', 'NP-5 : aucune ligne ajoutée nulle part');
  perform pg_temp.egal(pg_temp.rangees(), (select r from avant5), 'NP-5 : aucun carnet, aucun réglage');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');

-- ------------------------------------------------------------------ Ouvrir
-- NP-7 : une instruction = une transaction : une décision, un réglage, un carnet, écrits par la MÊME transaction.
select pg_temp.ouvrir_a('NP7', pg_temp.fa('NP7', pg_temp.jd(-1, 9, 18), 520)) as rendu \gset np7_
do $$
declare v_x text;
begin
  perform pg_temp.egal(pg_temp.nb('NP7'), '1/1 1/1 1/1', 'NP-7 : une décision, un réglage, un carnet');
  -- (Le carnet est rangé dans un point de sauvegarde de la même transaction : son xmin diffère, on compare la décision et le réglage ; NP-9 prouve que tout s'annule ensemble.)
  select d.xmin::text || '|' || n.xmin::text into v_x
    from public.decisions_hausses d join public.negociations_references n on n.decision_id = d.id where d.article_fournisseur_id = pg_temp.id('NP7');
  perform pg_temp.egal(split_part(v_x, '|', 1), split_part(v_x, '|', 2), 'NP-7 : la même transaction');
end $$;
select pg_temp.egal(:'np7_rendu'::jsonb ->> 'deja_ouverte', 'false', 'NP-7 : deja_ouverte = faux'),
       pg_temp.egal((:'np7_rendu'::jsonb ->> 'decision_id')::uuid, (select id from public.decisions_hausses where article_fournisseur_id = pg_temp.id('NP7')), 'NP-7 : la décision est rendue'),
       pg_temp.egal((select string_agg(k, ',' order by k) from jsonb_object_keys(:'np7_rendu'::jsonb) k),
                    'carnet_id,date_reference,decision_id,deja_ouverte,etat,facture_id,facture_reliee_par,origine_reference,prix_reference,total_euros', 'NP-7 : tout ce que rend le réglage, plus deux clés');

do $$
declare s jsonb; o jsonb; v_avant text; v_id uuid;
begin
  -- NP-6 : le coût proposé est celui du carnet ouvert avec les mêmes valeurs (quatre combinaisons).
  s := pg_temp.sugg('NP6a', pg_temp.fa('NP6a', pg_temp.jd(-1, 9, 18), 520));
  o := pg_temp.ouvrir_a('NP6a', pg_temp.fa('NP6a', pg_temp.jd(-1, 9, 18), 520));
  perform pg_temp.egal((s ->> 'total_euros') || (s ->> 'prix_reference') || (s ->> 'date_reference') || (s ->> 'etat') || (s ->> 'origine_reference'),
                       (o ->> 'total_euros') || (o ->> 'prix_reference') || (o ->> 'date_reference') || (o ->> 'etat') || (o ->> 'origine_reference'), 'NP-6 : facture seule : proposé = ouvert');
  perform pg_temp.egal((s ->> 'total_euros')::numeric, (pg_temp.cn('NP6a')).total_euros, 'NP-6 : et c''est le total du carnet rangé');
  s := pg_temp.sugg('NP6b', null, pg_temp.jd(-1, 6, 13));
  o := pg_temp.ouvrir_a('NP6b', null, pg_temp.jd(-1, 6, 13));
  perform pg_temp.egal((s ->> 'total_euros') || (s ->> 'facture_id') || (s ->> 'facture_reliee_par') || (s ->> 'prix_reference'),
                       (o ->> 'total_euros') || (o ->> 'facture_id') || (o ->> 'facture_reliee_par') || (o ->> 'prix_reference'), 'NP-6 : date seule : proposé = ouvert');
  s := pg_temp.sugg('NP6c', pg_temp.fa('NP6c', pg_temp.jd(-1, 9, 18), 520), pg_temp.jd(-1, 5, 6), 98);
  o := pg_temp.ouvrir_a('NP6c', pg_temp.fa('NP6c', pg_temp.jd(-1, 9, 18), 520), pg_temp.jd(-1, 5, 6), 98);
  perform pg_temp.egal((s ->> 'total_euros') || (s ->> 'prix_reference') || (s ->> 'origine_reference'), (o ->> 'total_euros') || (o ->> 'prix_reference') || (o ->> 'origine_reference'),
                       'NP-6 : facture, date et prix tapé : proposé = ouvert');
  perform pg_temp.egal((s ->> 'total_euros')::numeric, 42.00, 'NP-6 : 7 unités à 6 € de plus');
  s := pg_temp.sugg('NP6d', null, pg_temp.jd(-1, 5, 6), 99, 'prix_convenu');
  o := pg_temp.ouvrir_a('NP6d', null, pg_temp.jd(-1, 5, 6), 99, 'prix_convenu');
  perform pg_temp.egal((s ->> 'total_euros') || (s ->> 'origine_reference'), (o ->> 'total_euros') || (o ->> 'origine_reference'), 'NP-6 : prix convenu : proposé = ouvert');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'NP-6 : la vue de contrôle reste vide');

  -- NP-8 : ouvrir par la ligne : la facture de la ligne est reliée, même si une autre facture porte l'article le même jour.
  o := pg_temp.ouvrir_l(pg_temp.lig(pg_temp.id('NP8-b')), 110);
  perform pg_temp.egal((o ->> 'facture_id')::uuid || '|' || (o ->> 'facture_reliee_par'), pg_temp.id('NP8-b') || '|personne', 'NP-8 : la facture de la ligne, reliée par une personne');
  perform pg_temp.egal(o ->> 'deja_ouverte', 'false', 'NP-8 : ouverte par ce geste');
  perform pg_temp.egal((select facture_origine_id from public.decisions_hausses where id = (o ->> 'decision_id')::uuid), pg_temp.id('NP8-b'), 'NP-8 : la décision garde sa facture d''origine (052)');
  v_avant := pg_temp.etat('NP8');
  o := pg_temp.ouvrir_l(pg_temp.lig(pg_temp.id('NP8-b')), 110);
  perform pg_temp.egal((o ->> 'deja_ouverte') || pg_temp.etat('NP8'), 'true' || v_avant, 'NP-8 : la même ligne une seconde fois : déjà ouverte, rien d''écrit');

  -- NP-9 : réglage refusé : pas de décision, l'ancienne n'est pas archivée.
  v_avant := pg_temp.etat('NP9');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, null, %L)', 'NP9', pg_temp.jd(-1, 9, 19))), 'aucun_achat_depuis', 'NP-9 : aucun achat depuis la date : refus');
  perform pg_temp.egal(pg_temp.etat('NP9'), v_avant, 'NP-9 : aucune décision créée');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L)', 'NP9')), 'date_obligatoire', 'NP-9 : ni facture ni date : refus');
  perform pg_temp.negocier('NP9', 'acceptee');
  v_avant := pg_temp.etat('NP9');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, null, %L)', 'NP9', pg_temp.jd(-1, 9, 19))), 'aucun_achat_depuis', 'NP-9 : même refus avec une décision en cours');
  perform pg_temp.egal(pg_temp.etat('NP9'), v_avant, 'NP-9 : l''ancienne décision n''est pas archivée');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L, null, 0)', 'NP9', pg_temp.fa('NP9', pg_temp.jd(-1, 6, 12), 208))), 'prix_invalide', 'NP-9 : prix 0');
  perform pg_temp.egal(pg_temp.etat('NP9'), v_avant, 'NP-9 : et rien d''écrit');

  -- NP-10 : ouvrir deux fois.
  o := pg_temp.ouvrir_a('NP10', pg_temp.fa('NP10', pg_temp.jd(-1, 9, 18), 520));
  v_id := (o ->> 'decision_id')::uuid;
  v_avant := pg_temp.etat('NP10') || pg_temp.photo('NP10');
  perform pg_temp.egal(pg_temp.ouvrir_a('NP10', pg_temp.fa('NP10', pg_temp.jd(-1, 9, 18), 520)), jsonb_set(o, '{deja_ouverte}', 'true'), 'NP-10 : second « Ouvrir » identique : déjà ouverte, mêmes chiffres');
  perform pg_temp.egal(pg_temp.ouvrir_a('NP10', null, pg_temp.jd(-1, 6, 13), 98), jsonb_set(o, '{deja_ouverte}', 'true'), 'NP-10 : second « Ouvrir » avec d''autres valeurs : les chiffres EN VIGUEUR');
  perform pg_temp.egal(pg_temp.etat('NP10') || pg_temp.photo('NP10'), v_avant, 'NP-10 : aucun réglage ni carnet écrit');
  -- « Régler la référence » reste le geste qui change la date et le prix.
  o := public.regler_reference_negociation(v_id, null, pg_temp.jd(-1, 6, 13), 98, null, current_setting('app.utilisateur'));
  perform pg_temp.egal((pg_temp.ouvrir_a('NP10') ->> 'prix_reference')::numeric, 98.00, 'NP-10 : après un nouveau réglage, « Ouvrir » rend les chiffres neufs');

  -- NP-11 : une négociation d'avant la machine (décision sans réglage).
  v_id := pg_temp.negocier('NP11');
  perform pg_temp.egal(pg_temp.nb('NP11'), '1/1 0/0 0/0', 'NP-11 (témoin) : une négociation sans réglage ni carnet');
  o := pg_temp.ouvrir_a('NP11', pg_temp.fa('NP11', pg_temp.jd(-1, 9, 18), 520));
  perform pg_temp.egal((o ->> 'decision_id')::uuid || '|' || (o ->> 'deja_ouverte'), v_id || '|true', 'NP-11 : la même négociation, déjà ouverte');
  perform pg_temp.egal(pg_temp.nb('NP11'), '1/1 1/1 1/1', 'NP-11 : son carnet naît au geste');

  -- NP-12 (161) : un résultat est déjà noté, prix inchangé : une NOUVELLE négociation (détail : test 161, FN-10).
  o := pg_temp.ouvrir_a('NP12', pg_temp.fa('NP12', pg_temp.jd(-1, 9, 18), 520));
  perform public.noter_resultat_decision((o ->> 'decision_id')::uuid, 'obtenu', 100, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.ouvrir_a('NP12', pg_temp.fa('NP12', pg_temp.jd(-1, 9, 18), 520)) ->> 'deja_ouverte', 'false', 'NP-12 : déjà un résultat : une nouvelle négociation');
  perform pg_temp.egal(pg_temp.nb('NP12'), '2/1 2/2 2/1', 'NP-12 : l''ancienne est gardée, à l''historique');

  -- NP-13 : le prix a bougé depuis l'affichage.
  v_avant := pg_temp.etat('NP13');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L, null, null, null, 103)', 'NP13', pg_temp.fa('NP13', pg_temp.jd(-1, 9, 18), 520))), 'prix_change', 'NP-13 : article : prix_change');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 109)', pg_temp.lig(pg_temp.id('NP27-rej')))), 'prix_change', 'NP-13 : ligne : prix_change');
  perform pg_temp.egal(pg_temp.etat('NP13'), v_avant, 'NP-13 : rien d''écrit');

  -- Les deux formes à la fois, ou aucune.
  perform pg_temp.doit_echouer(format('select public.ouvrir_negociation(%L, %L, 104, %L, 110, null, null, null, null, %L)', pg_temp.id('NP13'), pg_temp.jd(-1, 9, 18),
                                      pg_temp.lig(pg_temp.id('NP8-a')), 'achats-marqa@exemple.test'), 'demande_incoherente');
  perform pg_temp.doit_echouer(format('select public.ouvrir_negociation(null, null, null, null, null, null, null, null, null, %L)', 'achats-marqa@exemple.test'), 'demande_incoherente');
  perform pg_temp.doit_echouer(format('select public.ouvrir_negociation(null, null, null, %L, 110, null, null, null, null, %L)', gen_random_uuid(), 'achats-marqa@exemple.test'), 'ligne_introuvable');

  -- NP-27 : une facture rejetée : rien ne s'ouvre. (Une facture qui ne compte pas encore s'ouvre depuis 161 : test 161, FN-1.)
  v_avant := pg_temp.etat('NP27');
  perform public.rejeter_facture(pg_temp.id('NP27-rej'), 'erreur', 'Facture inventée rejetée', null, 'acceptee', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 110)', pg_temp.lig(pg_temp.id('NP27-rej')))), 'facture_rejetee', 'NP-27 : ligne d''une facture rejetée : refus');
  perform pg_temp.egal(pg_temp.etat('NP27'), v_avant, 'NP-27 : rien n''est ouvert');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'NP-27 : la vue de contrôle reste vide');
end $$;

-- ------------------------------------------------------------------ NP-26 : le passage du jour, sous le rôle porte et la voie robot:routine
do $$
declare v_c uuid := (pg_temp.ca('NP26', -1)).id; v_r jsonb;
begin
  perform pg_temp.egal(v_c is not null, true, 'NP-26 (témoin) : le carnet existe');
  perform set_config('app.carnets_rangement', '1', true);
  update public.carnets_hausses_lignes set archive_le = now() where carnet_id = v_c and archive_le is null;
  perform set_config('app.carnets_rangement', '', true);
  perform pg_temp.egal(pg_temp.ecarts() > 0, true, 'NP-26 (témoin) : l''article retiré à la main se voit dans la vue de contrôle');
  perform pg_temp.entrer('espace-a', 'robot:routine');
  perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.egal(current_user::text, 'porte', 'NP-26 : sous le rôle porte');
  v_r := public.carnets_passage_du_jour(50);
  perform pg_temp.egal((v_r ->> 'refaits') || '|' || (v_r ->> 'restants'), '1|0', 'NP-26 : le passage du jour refait l''article');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'NP-26 : la vue de contrôle est vide, lue par la même voie');
  -- Cette voie ne peut pas ouvrir de négociation.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L)', 'NP13', pg_temp.fa('NP13', pg_temp.jd(-1, 9, 18), 520))), 'voie_refusee', 'NP-26 : le robot n''ouvre rien');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
end $$;

-- ------------------------------------------------------------------ NP-14 : les droits, et l'autre espace
reset role;
select pg_temp.regler_periode('espace-b', 24);
create temp table a156 as select pg_temp.id('NP13') as article, pg_temp.fa('NP13', pg_temp.jd(-1, 9, 18), 520) as facture, pg_temp.lig(pg_temp.id('NP8-a')) as ligne;
grant select on a156 to public;
set role porte;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.chantier();
select pg_temp.four('B', 'Fournisseur inventé B', '7156021');
select pg_temp.un('B', 'NPB', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('B', 'NPB', pg_temp.jd(-1, 6, 12), 2, 208), pg_temp.art('B', 'NPB');
do $$
declare a record;
begin
  select * into a from a156;
  perform pg_temp.egal(pg_temp.detail_de(format('select public.suggerer_negociation(%L)', a.article)), 'article_introuvable', 'NP-14 : l''article d''un autre espace');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.suggerer_negociation(%L, %L)', pg_temp.id('NPB'), a.facture)), 'facture_sans_cet_article', 'NP-14 : la facture d''un autre espace (proposer)');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L)', 'NPB', a.facture)), 'facture_sans_cet_article', 'NP-14 : la facture d''un autre espace (ouvrir)');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 110)', a.ligne)), 'ligne_introuvable', 'NP-14 : la ligne d''un autre espace');
  perform pg_temp.egal(pg_temp.nb('NPB'), '0/0 0/0 0/0', 'NP-14 : rien n''est ouvert');
end $$;
reset role;
create or replace function pg_temp.droits156() returns text language sql as $$
  select string_agg(r || ':' || f || ':' || has_function_privilege(r, f, 'EXECUTE'), ' ' order by r, f)
    from unnest(array['porte', 'robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs']) r,
         unnest(array['public.suggerer_negociation(uuid, uuid, date, numeric, text)', 'public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)']) f
$$;
do $$
declare v text := pg_temp.droits156(); f text;
begin
  perform pg_temp.egal((length(v) - length(replace(v, ':true', ''))) / 5, 2, 'NP-14 : deux droits seulement (' || v || ')');
  perform pg_temp.egal(v ~ 'porte:public.suggerer[^:]*:true' and v ~ 'porte:public.ouvrir[^:]*:true', true, 'NP-14 : ceux de la porte');
  foreach f in array array['public.suggerer_negociation(uuid, uuid, date, numeric, text)', 'public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)'] loop
    perform pg_temp.egal((select count(*)::int from pg_proc p, aclexplode(p.proacl) a where p.oid = f::regprocedure and a.grantee = 0), 0, 'NP-14 : rien à public');
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'NP-14 : jamais « security definer »');
  end loop;
  perform pg_temp.egal((select p.provolatile::text from pg_proc p where p.oid = 'public.suggerer_negociation(uuid, uuid, date, numeric, text)'::regprocedure), 's', 'NP-14 : proposer est « stable »');
end $$;

-- ------------------------------------------------------------------ NP-15 : rejouer, revenir en arrière, réinstaller
select pg_temp.entrer('espace-a', 'migration');
create temp table avant15 as select pg_temp.compter() as c, pg_temp.rangees() as r;
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../scripts/156-revenir.sql
\ir ../scripts/156-revenir.sql
do $$
begin
  perform pg_temp.egal(to_regprocedure('public.suggerer_negociation(uuid, uuid, date, numeric, text)') is null
                       and to_regprocedure('public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)') is null, true, 'NP-15 : le retour arrière retire les deux fonctions');
  perform pg_temp.egal(to_regprocedure('public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)') is not null, true, 'NP-15 : et rien d''autre');
end $$;
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
\ir ../migrations/165_vitesse_negociation.sql
\ir ../migrations/169_plancher_sans_carnet.sql
\ir ../migrations/173_prix_de_reference_negocie.sql   -- 173 redéfinit la proposition et le réglage : toujours rejouée après 163 et 165
\ir ../migrations/229_prix_vrais_achats.sql   -- 229 redéfinit negociation_achats_article (et d'autres lecteurs de prix) : toujours rejouée après 164
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal((select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text)
                          from pg_proc p where p.pronamespace = 'public'::regnamespace), (select fonctions from def156), 'NP-15 : mêmes fonctions et mêmes droits qu''à la première installation (aucune autre fonction touchée)');
  perform pg_temp.egal(pg_temp.changes((select c from avant15), pg_temp.compter()), '', 'NP-15 : aucune ligne ajoutée ni retirée');
  perform pg_temp.egal(pg_temp.rangees(), (select r from avant15), 'NP-15 : aucun carnet touché');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.egal(pg_temp.ouvrir_a('NP13', pg_temp.fa('NP13', pg_temp.jd(-1, 9, 18), 520)) ->> 'deja_ouverte', 'false', 'NP-15 : réinstallée, elle ouvre');
reset role;
select set_config('app.par_ou', '', false);
