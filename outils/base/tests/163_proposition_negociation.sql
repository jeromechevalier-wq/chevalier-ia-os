-- 163 : LA PROPOSITION COMPLÈTE, LA NOUVELLE NÉGOCIATION PAR LA MÊME FACTURE, LA DATE PLANCHER (migration 163). Données INVENTÉES seulement (espaces espace-a et espace-b,
-- adresses @exemple.test). Chaque message d'erreur commence par le numéro du critère (ON-n). « node outils/base/tester.js --seul 163 », et avec --comme-cloudsql.
-- ON-2, ON-3, ON-4, ON-16 : les exemples des dessins ; ON-7 aucune hausse ; ON-9 inconnu = vide ; ON-15 l'unité ; ON-17 rien d'écrit, droits, rejeu, retour arrière ;
-- ON-19 terminée, puis la même facture : une neuve ; ON-20 le plancher.
-- Une négociation se termine le jour du test : pour jouer une fin passée, terminee_le() vieillit la date d'arrêt du carnet, comme si le résultat avait été noté ce jour-là.
-- Les aides sont celles du test 161 (mêmes chemins que l'écran).
\ir aides.inc
-- 173 (prix de référence = prix négocié, sinon prix au 1er janvier) change la règle que ce fichier prouve : 173-revenir d'abord, comme 131 dans le test 45. La règle neuve est prouvée par le test 173.
\ir ../scripts/173-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p163 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p163 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p163 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p163 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p163 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p163 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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

-- terminer(référence, résultat, prix) : le résultat de la négociation en vigueur de l'article ; rend la décision.
create or replace function pg_temp.terminer(p_ref text, p_resultat text, p_prix numeric default null) returns uuid language plpgsql as $$
declare v_d uuid := (pg_temp.cn(p_ref)).decision_id;
begin
  perform public.noter_resultat_decision(v_d, p_resultat, p_prix, null, null, current_setting('app.utilisateur'));
  return v_d;
end $$;
create or replace function pg_temp.terminee_le(p_decision uuid, p_jour date) returns void language plpgsql as $$
begin
  perform set_config('app.carnets_rangement', '1', true);
  update public.carnets_hausses set date_arret = p_jour where decision_id = p_decision and archive_le is null;
  perform set_config('app.carnets_rangement', '', true);
end $$;
-- ancienne(décision) : tout ce que garde une négociation (résultats, réglages, carnet et lignes), sans les dates d'archivage.
create or replace function pg_temp.ancienne(p_decision uuid) returns text language sql as $$
  select md5(coalesce((select string_agg(r::text, '|' order by r.id) from public.resultats_decisions r where r.decision_id = p_decision), '') || '#'
      || coalesce((select string_agg(n::text, '|' order by n.id) from public.negociations_references n where n.decision_id = p_decision), '') || '#'
      || coalesce((select string_agg(c.id || ':' || c.total_euros || ':' || c.prix_reference || ':' || c.date_depart || ':' || c.date_arret, '|' order by c.id) from public.carnets_hausses c where c.decision_id = p_decision), '') || '#'
      || coalesce((select string_agg(l.ligne_id || ':' || l.montant, '|' order by l.ligne_id) from public.carnets_hausses_lignes l join public.carnets_hausses c on c.id = l.carnet_id where c.decision_id = p_decision), ''))
$$;
create or replace function pg_temp.fonctions() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7163011');
-- L'exemple des dessins (jours comptés depuis aujourd'hui) : 40 à 96 €, 45 à 100 €, 50 à 104 €, 25 à 104 €, soit 160 unités sur 12 mois.
select pg_temp.un('A', 'ENDUIT', pg_temp.j() - 200, 40, 3840), pg_temp.un('A', 'ENDUIT', pg_temp.j() - 150, 45, 4500), pg_temp.un('A', 'ENDUIT', pg_temp.j() - 100, 50, 5200),
       pg_temp.un('A', 'ENDUIT', pg_temp.j() - 20, 25, 2600), pg_temp.art('A', 'ENDUIT');
-- Un prix stable : 15, 20 et 25 unités à 100 €.
select pg_temp.un('A', 'PANNEAU', pg_temp.j() - 200, 15, 1500), pg_temp.un('A', 'PANNEAU', pg_temp.j() - 150, 20, 2000), pg_temp.un('A', 'PANNEAU', pg_temp.j() - 20, 25, 2500), pg_temp.art('A', 'PANNEAU');
-- Un changement d'unité : 100 € la palette, puis 10 € le sac.
select pg_temp.un('A', 'UNITE', pg_temp.j() - 150, 2, 200), pg_temp.un('A', 'UNITE', pg_temp.j() - 20, 30, 300, 'sac'), pg_temp.art('A', 'UNITE');
-- ON-19 : prix de référence accepté à 104 €, puis une facture à 110 € qui ne compte pas encore.
select pg_temp.un('A', r, pg_temp.j() - 200, 1, 100), pg_temp.un('A', r, pg_temp.j() - 150, 2, 208), pg_temp.art('A', r) from unnest(array['LIGNE', 'REFUS']) r;
select pg_temp.negocier(r, 'acceptee') from unnest(array['LIGNE', 'REFUS']) r;
select pg_temp.attente('A', r || '-att', pg_temp.j() - 90, jsonb_build_array(pg_temp.lg(r, 'Article ' || r, 2, 220))) from unnest(array['LIGNE', 'REFUS']) r;
-- ON-20 : 100 € puis 104 € ; la négociation s'arrête il y a 60 jours. PLANCHER et DATE : un achat à 104 € après la fin ; VIDE : aucun.
select pg_temp.un('A', r, pg_temp.j() - 200, 1, 100), pg_temp.un('A', r, pg_temp.j() - 150, 2, 208), pg_temp.un('A', r, pg_temp.j() - 60, 3, 312), pg_temp.art('A', r)
  from unnest(array['PLANCHER', 'DATE', 'VIDE', 'DEUX']) r;

-- ------------------------------------------------------------------ Ce que la fenêtre affiche
reset role;
create temp table avant17 as select pg_temp.compter() as c, pg_temp.rangees() as r;
grant select on avant17 to public;
set role porte;
begin transaction read only;
do $$
declare s jsonb;
begin
  -- ON-2 : la hausse repérée, sans rien donner.
  s := pg_temp.sugg('ENDUIT');
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.j() - 100, 'ON-2 : la date où le prix a monté');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || (s ->> 'total_euros')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '100.0000|300.00|640.00', 'ON-2 : 100 €, avoir 300 €, enjeu 640 €');
  perform pg_temp.egal((s ->> 'quantite_12_mois')::numeric, 160::numeric, 'ON-2 : 160 unités sur 12 mois');
  perform pg_temp.egal((s ->> 'facture_id')::uuid, pg_temp.fa('ENDUIT', pg_temp.j() - 100, 5200), 'ON-2 : la facture de la hausse');
  perform pg_temp.egal((s ->> 'facture_numero') || '|' || (s ->> 'facture_date') || '|' || (s ->> 'facture_prix')::numeric,
                       'ENDUIT/' || (pg_temp.j() - 100) || '/5200|' || (pg_temp.j() - 100) || '|104.0000', 'ON-2 : son numéro, sa date, son prix');
  perform pg_temp.egal(s ? 'date_plancher' and s ->> 'date_plancher' is null, true, 'ON-20 : aucune négociation terminée : pas de plancher, mais la clé est là');
  -- ON-3 : une date plus ancienne.
  s := pg_temp.sugg('ENDUIT', null, pg_temp.j() - 160);
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || (s ->> 'total_euros')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '96.0000|780.00|1280.00', 'ON-3 : 96 €, avoir 780 €, enjeu 1 280 €');
  perform pg_temp.egal((s ->> 'facture_date')::date || '|' || (s ->> 'facture_prix')::numeric, (pg_temp.j() - 150) || '|100.0000', 'ON-3 : la première facture depuis cette date, à son prix');
  -- ON-4 : un prix tapé.
  s := pg_temp.sugg('ENDUIT', pg_temp.fa('ENDUIT', pg_temp.j() - 100, 5200), pg_temp.j() - 100, 98);
  perform pg_temp.egal((s ->> 'total_euros')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '450.00|960.00', 'ON-4 : 98 € tapé : avoir 450 €, enjeu 960 €');
  -- Le prix est revenu sous la référence : 0, jamais négatif.
  s := pg_temp.sugg('ENDUIT', null, pg_temp.j() - 100, 120);
  perform pg_temp.egal((s ->> 'enjeu_an')::numeric, 0::numeric, 'ON-17 : dernier prix sous la référence : enjeu 0 €, jamais négatif');
  -- ON-7 : aucune hausse, puis une date et un prix tapés.
  s := pg_temp.sugg('PANNEAU');
  perform pg_temp.egal(jsonb_strip_nulls(s), '{"cas": "aucune_hausse"}'::jsonb, 'ON-7 : aucune hausse : tout est vide');
  perform pg_temp.egal(s ?& array['facture_numero', 'facture_date', 'facture_prix', 'quantite_12_mois', 'enjeu_an', 'date_plancher'], true, 'ON-7 : les six clés sont là');
  s := pg_temp.sugg('PANNEAU', null, pg_temp.j() - 150, 95);
  perform pg_temp.egal((s ->> 'total_euros')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '225.00|300.00', 'ON-7 : 95 € tapé : avoir 225 €, enjeu 300 €');
  -- ON-9 : aucun achat avant : prix, avoir, quantité et enjeu vides ; la facture se lit quand même, dans son unité.
  s := pg_temp.sugg('ENDUIT', null, pg_temp.j() - 200);
  perform pg_temp.egal(s ->> 'etat', 'sans_prix', 'ON-9 (témoin) : pas de prix avant la date');
  perform pg_temp.egal(coalesce(s ->> 'prix_reference', s ->> 'total_euros', s ->> 'quantite_12_mois', s ->> 'enjeu_an', 'vide'), 'vide', 'ON-9 : inconnu = vide, jamais 0');
  perform pg_temp.egal((s ->> 'facture_prix')::numeric || '|' || (s ->> 'unite'), '96.0000|' || (pg_temp.sugg('ENDUIT') ->> 'unite'), 'ON-9 : le prix de la facture, avec son unité');
  -- ON-15 : l'unité. Prix tapé : tout est dans l'unité de la facture ; prix d'avant dans une autre unité : le prix de la facture est vide plutôt que faux.
  s := pg_temp.sugg('UNITE', pg_temp.fa('UNITE', pg_temp.j() - 20, 300), null, 8);
  perform pg_temp.egal((s ->> 'facture_prix')::numeric || '|' || (s ->> 'quantite_12_mois')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '10.0000|30|60.00', 'ON-15 : en sacs : 10 €, 30 sacs, (10 − 8) × 30 = 60 €');
  s := pg_temp.sugg('UNITE', null, pg_temp.j() - 30);
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || coalesce(s ->> 'facture_prix', 'vide') || '|' || coalesce(s ->> 'enjeu_an', 'vide'), '100.0000|vide|vide', 'ON-15 : 100 € la palette, facture en sacs : jamais un prix dans la mauvaise unité');
end $$;
commit;
reset role;
do $$ begin
  perform pg_temp.egal(pg_temp.changes((select c from avant17), pg_temp.compter()) || (select r from avant17), pg_temp.rangees(), 'ON-17 : proposer n''écrit rien');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');

-- ------------------------------------------------------------------ ON-16 : une facture qui vient d'arriver compte tout de suite
select pg_temp.attente('A', 'ENDUIT-att', pg_temp.j() - 1, jsonb_build_array(pg_temp.lg('ENDUIT', 'Article ENDUIT', 10, 1080)));
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal(public.relier_lignes_en_attente(50) > 0, true, 'ON-16 (témoin) : les lignes en attente sont reliées');
select set_config('app.par_ou', 'ecran', false);
do $$
declare s jsonb; o jsonb;
begin
  s := pg_temp.sugg('ENDUIT', pg_temp.id('ENDUIT-att'));
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || (s ->> 'total_euros')::numeric || '|' || (s ->> 'quantite_12_mois')::numeric || '|' || (s ->> 'enjeu_an')::numeric, '104.0000|40.00|170|680.00', 'ON-16 : 104 €, avoir 40 €, (160 + 10) × 4 = 680 €');
  perform pg_temp.egal((s ->> 'facture_numero') || '|' || (s ->> 'facture_prix')::numeric, 'ENDUIT-att|108.0000', 'ON-16 : la facture qui arrive');
  o := pg_temp.ouvrir_a('ENDUIT', pg_temp.id('ENDUIT-att'));
  perform pg_temp.egal((select v.enjeu_an || '|' || v.quantite_12_mois from public.v_carnets_negociations v where v.decision_id = (o ->> 'decision_id')::uuid), (s ->> 'enjeu_an') || '|' || (s ->> 'quantite_12_mois'), 'ON-17 : le même enjeu que la négociation ouverte (162)');
end $$;

-- ------------------------------------------------------------------ ON-19 : terminée, puis la même facture : une NOUVELLE négociation
do $$
declare r text; o jsonb; n jsonb; v_1 uuid; v_avant text; v_etat text; f uuid; c public.carnets_hausses;
begin
  foreach r in array array['LIGNE', 'REFUS'] loop
    f := pg_temp.id(r || '-att');
    o := pg_temp.ouvrir_l(pg_temp.lig(f), 110);
    v_1 := (o ->> 'decision_id')::uuid;
    perform pg_temp.egal((select facture_origine_id from public.decisions_hausses where id = v_1), f, 'ON-19 (témoin) : ' || r || ' : ouverte par cette facture');
    perform pg_temp.egal(pg_temp.ouvrir_l(pg_temp.lig(f), 110) ->> 'deja_ouverte', 'true', 'ON-19 : ' || r || ' : pas terminée : la même');
    perform pg_temp.terminer(r, case r when 'LIGNE' then 'obtenu' else 'refuse' end, case r when 'LIGNE' then 104 end);
    v_avant := pg_temp.ancienne(v_1);
    n := pg_temp.ouvrir_l(pg_temp.lig(f), 110);
    perform pg_temp.egal((n ->> 'deja_ouverte') || '|' || ((n ->> 'decision_id')::uuid <> v_1), 'false|true', 'ON-19 : ' || r || ' : une négociation neuve');
    perform pg_temp.egal((select d.remplace_id from public.decisions_hausses d where d.id = (n ->> 'decision_id')::uuid), v_1, 'ON-19 : ' || r || ' : elle suit l''ancienne');
    perform pg_temp.egal((select d.archive_le is not null from public.decisions_hausses d where d.id = v_1), true, 'ON-19 : ' || r || ' : l''ancienne est à l''historique');
    perform pg_temp.egal(pg_temp.ancienne(v_1), v_avant, 'ON-19 : ' || r || ' : son résultat, son réglage et son carnet sont intacts');
    perform pg_temp.egal((select c1.archive_le is not null and c1.date_arret = pg_temp.j() from public.carnets_hausses c1 where c1.decision_id = v_1), true, 'ON-19 : ' || r || ' : carnet rangé, date d''arrêt gardée');
    -- §5.3 : la facture choisie est d'avant le plancher : la date est celle de la facture.
    perform pg_temp.egal((n ->> 'facture_id') || '|' || (n ->> 'date_reference') || '|' || (n ->> 'prix_reference')::numeric, f || '|' || (pg_temp.j() - 90) || '|104.0000', 'ON-20 : ' || r || ' : facture d''avant le plancher : sa date');
    v_etat := pg_temp.etat(r);
    o := pg_temp.ouvrir_l(pg_temp.lig(f), 110);
    perform pg_temp.egal((o ->> 'decision_id') || '|' || (o ->> 'deja_ouverte'), (n ->> 'decision_id') || '|true', 'ON-19 : ' || r || ' : second clic : la nouvelle');
    perform pg_temp.egal(pg_temp.etat(r), v_etat, 'ON-19 : ' || r || ' : et rien d''écrit');
  end loop;
  -- Un refus du réglage annule tout : l'ancienne reste en vigueur.
  perform pg_temp.terminer('LIGNE', 'refuse');
  v_etat := pg_temp.etat('LIGNE');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 110, null, %L)', pg_temp.lig(pg_temp.id('LIGNE-att')), pg_temp.j() - 1)), 'date_facture_differente', 'ON-19 : date après la facture : refus');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 109)', pg_temp.lig(pg_temp.id('LIGNE-att')))), 'prix_change', 'ON-19 : le prix vu reste contrôlé');
  perform pg_temp.egal(pg_temp.etat('LIGNE'), v_etat, 'ON-19 : rien n''est ouvert ni rangé');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'ON-19 : la vue de contrôle reste vide');
end $$;

-- ------------------------------------------------------------------ ON-20 : le plancher
do $$
declare r text; s jsonb; o jsonb; v_1 uuid; v_etat text; v_p date := pg_temp.j() - 59; c public.carnets_hausses;
begin
  foreach r in array array['PLANCHER', 'DATE', 'VIDE', 'DEUX'] loop
    o := pg_temp.ouvrir_a(r, pg_temp.fa(r, pg_temp.j() - 150, 208));
    perform pg_temp.egal((o ->> 'date_reference')::date, pg_temp.j() - 150, 'ON-20 (témoin) : ' || r || ' : la première négociation part du jour de la hausse');
    v_1 := pg_temp.terminer(r, 'refuse');
    perform pg_temp.terminee_le(v_1, pg_temp.j() - 60);
    perform pg_temp.egal(public.negociation_date_plancher(pg_temp.id(r)), v_p, 'ON-20 : ' || r || ' : le lendemain de la fin');
    perform pg_temp.egal(public.negociation_date_plancher(pg_temp.id(r), v_1), null::date, 'ON-20 : ' || r || ' : son propre carnet ne la repousse pas');
  end loop;

  -- VIDE : aucun achat depuis la fin.
  s := pg_temp.sugg('VIDE');
  perform pg_temp.egal(jsonb_strip_nulls(s), jsonb_build_object('cas', 'aucune_hausse', 'date_plancher', v_p), 'ON-20 : aucun achat depuis le plancher : aucune_hausse, et la date plancher');
  v_etat := pg_temp.etat('VIDE');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L)', 'VIDE')), 'aucun_achat_depuis', 'ON-20 : ouvrir sans date : aucun_achat_depuis');
  perform pg_temp.egal(pg_temp.etat('VIDE'), v_etat, 'ON-20 : et rien d''ouvert');

  -- Des achats au même prix après la fin.
  perform pg_temp.un('A', x, pg_temp.j() - 30, 5, 520), pg_temp.un('A', x, pg_temp.j() - 10, 1, 104) from unnest(array['PLANCHER', 'DATE', 'DEUX']) x;
  s := pg_temp.sugg('PLANCHER');
  perform pg_temp.egal((s ->> 'date_reference') || '|' || (s ->> 'date_plancher') || '|' || (s ->> 'facture_id'), v_p || '|' || v_p || '|' || pg_temp.fa('PLANCHER', pg_temp.j() - 30, 520), 'ON-20 : sans date : le lendemain de la fin, et la première facture depuis');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || (s ->> 'total_euros')::numeric || '|' || (s ->> 'nb_achats'), '104.0000|0.00|2', 'ON-20 : prix inchangé : avoir de 0 €, la fenêtre s''ouvre quand même');
  -- Une facture d'après la fin : le plancher ; une facture d'avant : sa date.
  s := pg_temp.sugg('PLANCHER', pg_temp.fa('PLANCHER', pg_temp.j() - 10, 104));
  perform pg_temp.egal((s ->> 'date_reference')::date, v_p, 'ON-20 : facture d''après la fin : jamais avant le plancher');
  s := pg_temp.sugg('PLANCHER', pg_temp.fa('PLANCHER', pg_temp.j() - 60, 312));
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.j() - 60, 'ON-20 : facture d''avant le plancher : sa date');
  -- Ouvrir sans date ni facture (la base seule) = proposer.
  s := pg_temp.sugg('PLANCHER');
  o := pg_temp.ouvrir_a('PLANCHER');
  perform pg_temp.egal(jsonb_build_array(o -> 'date_reference', o -> 'facture_id', o -> 'prix_reference', o -> 'total_euros'), jsonb_build_array(s -> 'date_reference', s -> 'facture_id', s -> 'prix_reference', s -> 'total_euros'), 'ON-20 : ouvert = proposé');
  c := pg_temp.cn('PLANCHER');
  perform pg_temp.egal((select min(l.date_achat) from public.carnets_hausses_lignes l where l.carnet_id = c.id), pg_temp.j() - 30, 'ON-20 : aucun achat du jour de la fin ni d''avant dans le nouveau carnet');
  perform pg_temp.egal(pg_temp.lignes(c.id), '5:0.00:oui 1:0.00:oui', 'ON-20 : seulement les deux achats d''après');
  -- L'ancien carnet, rangé, garde sa date d'arrêt : le plancher tient encore (règle T7).
  perform pg_temp.egal(public.negociation_date_plancher(pg_temp.id('PLANCHER')), v_p, 'ON-20 : l''ancien carnet archivé compte toujours');
  -- Régler ensuite la nouvelle sans date : le même plancher.
  o := public.regler_reference_negociation((o ->> 'decision_id')::uuid, pg_temp.fa('PLANCHER', pg_temp.j() - 10, 104), null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal((o ->> 'date_reference')::date, v_p, 'ON-20 : régler avec une facture, sans date : jamais avant le plancher');

  -- DATE : une date donnée par la personne est toujours respectée, même avant le plancher.
  s := pg_temp.sugg('DATE', null, pg_temp.j() - 150);
  perform pg_temp.egal((s ->> 'date_reference') || '|' || (s ->> 'total_euros')::numeric || '|' || (s ->> 'date_plancher'), (pg_temp.j() - 150) || '|44.00|' || v_p, 'ON-20 : date tapée : respectée, avec l''avoir de tous les achats depuis');
  o := pg_temp.ouvrir_a('DATE', null, pg_temp.j() - 150);
  perform pg_temp.egal((o ->> 'date_reference') || '|' || (o ->> 'deja_ouverte'), (pg_temp.j() - 150) || '|false', 'ON-20 : et enregistrée telle quelle');

  -- DEUX : une seconde négociation terminée plus tard : c'est la plus récente fin qui compte ; puis une VRAIE hausse après elle : la règle T5 reprend la main.
  o := pg_temp.ouvrir_a('DEUX');
  v_1 := pg_temp.terminer('DEUX', 'refuse');
  perform pg_temp.terminee_le(v_1, pg_temp.j() - 20);
  perform pg_temp.egal(public.negociation_date_plancher(pg_temp.id('DEUX')), pg_temp.j() - 19, 'ON-20 : deux négociations terminées : la fin la plus récente');
  -- Changer le réglage de la négociation terminée elle-même : seule la première la limite.
  o := public.regler_reference_negociation(v_1, pg_temp.fa('DEUX', pg_temp.j() - 30, 520), null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal((o ->> 'date_reference')::date, v_p, 'ON-20 : régler une terminée : son propre arrêt ne compte pas');
  perform pg_temp.terminee_le(v_1, pg_temp.j() - 20);
  perform pg_temp.un('A', 'DEUX', pg_temp.j() - 5, 2, 220);
  s := pg_temp.sugg('DEUX');
  perform pg_temp.egal((s ->> 'date_reference') || '|' || (s ->> 'facture_id'), (pg_temp.j() - 5) || '|' || pg_temp.fa('DEUX', pg_temp.j() - 5, 220), 'ON-20 : nouvelle hausse après la fin : sa facture et sa date, comme avant');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'ON-20 : la vue de contrôle reste vide');
  -- Un article sans négociation terminée : rien ne change.
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L)', 'PANNEAU')), 'date_obligatoire', 'ON-20 : sans plancher, ni facture ni date : date_obligatoire, comme avant');
end $$;

-- Un autre espace ne donne jamais de plancher.
reset role;
create temp table a163 as select pg_temp.id('VIDE') as article;
grant select on a163 to public;
set role porte;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal(public.negociation_date_plancher(article), null::date, 'ON-17 : l''article d''un autre espace : aucun plancher') from a163;

-- ------------------------------------------------------------------ ON-17 : droits, rejeu, retour arrière
reset role;
select pg_temp.entrer('espace-a', 'migration');
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
\ir ../scripts/169-revenir.sql   -- 169 d'abord : elle réécrit une fonction de 163
\ir ../scripts/165-revenir.sql   -- 165 d'abord : la fin de ce fichier rejoue et compare les textes d'avant elle
create temp table avant163 as select pg_temp.fonctions() as f, pg_temp.compter() as c, pg_temp.rangees() as r;
do $$
declare f text; r text;
begin
  foreach f in array array['public.negociation_date_plancher(uuid, uuid)', 'public.negociation_repere_propose(uuid, jsonb, uuid, date)', 'public.suggerer_negociation(uuid, uuid, date, numeric, text)',
                           'public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)', 'public.ouvrir_negociation(uuid, date, numeric, uuid, numeric, uuid, date, numeric, text, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'ON-17 : la porte : ' || f);
    foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'ON-17 : ' || r || ' : ' || f);
    end loop;
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'ON-17 : jamais « security definer »');
  end loop;
end $$;
\ir ../migrations/163_proposition_negociation.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from avant163), 'ON-17 : rejouée, rien ne change');
\ir ../scripts/163-revenir.sql
\ir ../scripts/163-revenir.sql
create temp table retour163 as select pg_temp.fonctions() as f;
-- Le retour arrière = 156, 161 et 162 rejouées, mot pour mot.
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.fonctions(), (select f from retour163), 'ON-17 : le retour arrière remet les textes et les droits de 156 et de 161');
-- Une base sans 162 : refus en tête, rien n'est installé (l'erreur affichée ici est attendue).
\ir ../scripts/162-revenir.sql
create temp table sans162 as select pg_temp.fonctions() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/163_proposition_negociation.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.fonctions(), (select f from sans162), 'ON-17 : base sans 162 : refus, rien n''est installé');
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.fonctions(), (select f from avant163), 'ON-17 : réinstallée, comme avant');
select pg_temp.egal(pg_temp.changes((select c from avant163), pg_temp.compter()), '', 'ON-17 : aucune ligne ajoutée ni retirée');
select pg_temp.egal(pg_temp.rangees(), (select r from avant163), 'ON-17 : aucun carnet touché');
select set_config('app.par_ou', '', false);
