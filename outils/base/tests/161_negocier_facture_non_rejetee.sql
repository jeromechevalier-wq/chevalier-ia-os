-- 161 : TOUTE FACTURE NON REJETÉE PEUT PARTIR EN NÉGOCIATION (migration 161). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (FN-n). « node outils/base/tester.js --seul 161 », et avec --comme-cloudsql.
-- FN-1 ouvrir par une ligne ; FN-2 ouvrir par l'article ; FN-3 la date proposée (règle T5), l'avoir, et les carnets permanents inchangés ; FN-4 facture rejetée ; FN-5 ce qui reste refusé ;
-- FN-6 rejetée après l'ouverture ; FN-7 changer le réglage, prix tapé ; FN-8 droits, rejeu, retour arrière ; FN-9 une facture arrive pendant la négociation ; FN-10 négociation terminée, prix inchangé : une nouvelle ; FN-11 facture en double ; FN-12 négociation terminée : chiffres figés. « Qui ne compte pas encore » = statut interne « a_valider ».
-- Les aides sont celles du test 156 (mêmes chemins que l'écran).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p161 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p161 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p161 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p161 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p161 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p161 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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

-- ------------------------------------------------------------------ Le jeu
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7161011');
-- 100 €, puis 104 € accepté comme prix de référence (l'alerte de prix a besoin d'un prix de référence).
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('A', r, pg_temp.jd(-1, 6, 12), 2, 208), pg_temp.art('A', r) from unnest(array['FN1', 'FN4', 'FN6']) r;
select pg_temp.negocier(r, 'acceptee') from unnest(array['FN1', 'FN4', 'FN6']) r;
-- Un seul achat à 100 €.
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.art('A', r) from unnest(array['FN2', 'FN5', 'FN7']) r;
-- 100 €, puis 104 € le 12/06.
select pg_temp.un('A', 'FN3', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.un('A', 'FN3', pg_temp.jd(-1, 6, 12), 2, 208), pg_temp.art('A', 'FN3');
-- Les factures qui ne comptent pas encore.
select pg_temp.attente('A', r || '-att', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg(r, 'Article ' || r, 2, 220))) from unnest(array['FN1', 'FN2', 'FN4', 'FN6', 'FN7']) r;
select pg_temp.attente('A', 'FN3-att', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('FN3', 'Article FN3', 1, 104)));
select pg_temp.attente('A', 'FN5-avoir', pg_temp.jd(-1, 9, 18), jsonb_build_array(pg_temp.lg('FN5', 'Article FN5', 1, 110)), 'avoir');
select pg_temp.attente('A', 'FN5-futur', pg_temp.j() + 30, jsonb_build_array(pg_temp.lg('FN5', 'Article FN5', 1, 110)));

-- ------------------------------------------------------------------ FN-1 : par une ligne pas encore reliée à son article (l'alerte de prix la reconnaît)
do $$
declare o jsonb; c public.carnets_hausses; f uuid := pg_temp.id('FN1-att');
begin
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'a_valider', 'FN-1 (témoin) : la facture ne compte pas encore');
  o := pg_temp.ouvrir_l(pg_temp.lig(f), 110);
  perform pg_temp.egal(o ->> 'deja_ouverte', 'false', 'FN-1 : la négociation s''ouvre');
  perform pg_temp.egal((o ->> 'facture_id')::uuid || '|' || (o ->> 'facture_reliee_par'), f || '|personne', 'FN-1 : reliée à la facture choisie');
  perform pg_temp.egal((o ->> 'date_reference')::date, pg_temp.jd(-1, 9, 18), 'FN-1 : date : la première facture au-dessus de 104 €, donc elle');
  perform pg_temp.egal((o ->> 'prix_reference')::numeric, 104.00, 'FN-1 : prix de référence 104 €');
  perform pg_temp.egal((o ->> 'total_euros')::numeric, 12.00, 'FN-1 : avoir tout de suite : 2 unités à 6 € de plus');
  perform pg_temp.egal(public.statut_de_facture(f)::text, 'a_valider', 'FN-1 : la facture n''est pas touchée');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'FN-1 : la vue de contrôle reste vide');
  perform pg_temp.accepter('A', f);
  c := pg_temp.cn('FN1');
  perform pg_temp.egal(c.total_euros, 12.00, 'FN-1 : quand elle compte partout, l''avoir ne change pas (jamais en double)');
  perform pg_temp.egal(pg_temp.lignes(c.id), '2:12.00:oui', 'FN-1 : avec sa ligne');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'FN-1 : la vue de contrôle est vide');
end $$;

-- La passe de la routine relie les lignes en attente à leurs articles (114), comme en vrai.
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal(public.relier_lignes_en_attente(50) > 0, true, 'FN (témoin) : les lignes en attente sont reliées');
select set_config('app.par_ou', 'ecran', false);

do $$
declare o jsonb; s jsonb; v_avant text; v_rangees text; f uuid; c public.carnets_hausses;
begin
  -- FN-2 : par l'article. Proposer n'écrit rien et annonce ce que l'on obtient.
  f := pg_temp.id('FN2-att');
  v_avant := pg_temp.etat('FN2'); v_rangees := pg_temp.rangees();
  s := pg_temp.sugg('FN2', f);
  perform pg_temp.egal(pg_temp.etat('FN2') || pg_temp.rangees(), v_avant || v_rangees, 'FN-2 : proposer n''écrit rien');
  perform pg_temp.egal((s ->> 'cas') || '|' || (s ->> 'facture_id') || '|' || (s ->> 'date_reference'), 'proposition|' || f || '|' || pg_temp.jd(-1, 9, 18), 'FN-2 : la proposition se fait sur elle');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric, 100.00, 'FN-2 : prix proposé 100 €');
  o := pg_temp.ouvrir_a('FN2', f);
  perform pg_temp.egal(o ->> 'deja_ouverte', 'false', 'FN-2 : la négociation s''ouvre');
  perform pg_temp.egal(jsonb_build_array(o -> 'date_reference', o -> 'prix_reference', o -> 'total_euros', o -> 'etat', o -> 'facture_id'),
                       jsonb_build_array(s -> 'date_reference', s -> 'prix_reference', s -> 'total_euros', s -> 'etat', s -> 'facture_id'), 'FN-2 : ouvert = proposé');
  perform pg_temp.egal((o ->> 'total_euros')::numeric, 20.00, 'FN-2 : avoir : 2 unités à 10 € de plus');

  -- FN-3 : la date vient de la règle T5 ; le coût ne prend que les achats comptés.
  f := pg_temp.id('FN3-att');
  s := pg_temp.sugg('FN3', f);
  perform pg_temp.egal((s ->> 'date_reference')::date, pg_temp.jd(-1, 6, 12), 'FN-3 : la date où le prix a monté');
  perform pg_temp.egal((s ->> 'prix_reference')::numeric || '|' || (s ->> 'nb_achats'), '100.0000|2', 'FN-3 : 100 €, deux achats');
  perform pg_temp.egal((s ->> 'total_euros')::numeric, 12.00, 'FN-3 : avoir des deux factures');
  v_avant := pg_temp.photo('FN3', 'annuel');
  o := pg_temp.ouvrir_a('FN3', f);
  perform pg_temp.egal(o -> 'total_euros', s -> 'total_euros', 'FN-3 : ouvert = proposé');
  perform pg_temp.egal(pg_temp.photo('FN3', 'annuel'), v_avant, 'FN-3 : les carnets permanents ne changent pas');
  perform pg_temp.egal((pg_temp.ca('FN3', -1)).total_euros, 8.00, 'FN-3 : le coût depuis le 1er janvier ne prend que les achats comptés');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'FN-3 : la vue de contrôle reste vide');

  -- FN-4 : rejetée : refus partout, avec son mot ; rien n'est ouvert.
  f := pg_temp.id('FN4-att');
  perform public.rejeter_facture(f, 'erreur', 'Facture inventée rejetée', null, 'a_valider', current_setting('app.utilisateur'));
  v_avant := pg_temp.etat('FN4');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.sugg(%L, %L)', 'FN4', f)), 'facture_rejetee', 'FN-4 : proposer');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L)', 'FN4', f)), 'facture_rejetee', 'FN-4 : ouvrir par l''article');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_l(%L, 110)', pg_temp.lig(f))), 'facture_rejetee', 'FN-4 : ouvrir par la ligne');
  perform pg_temp.egal(pg_temp.etat('FN4'), v_avant, 'FN-4 : rien n''est ouvert');

  -- FN-5 : ce qui reste refusé.
  v_avant := pg_temp.etat('FN5');
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L)', 'FN5', x)), 'facture_sans_cet_article', 'FN-5 : ' || n)
     from (values (pg_temp.id('FN5-avoir'), 'un avoir'), (pg_temp.id('FN5-futur'), 'datée dans le futur'), (pg_temp.id('FN7-att'), 'un autre article'), (gen_random_uuid(), 'inconnue')) v(x, n);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L, %L)', 'FN7', pg_temp.id('FN7-att'), pg_temp.jd(-1, 9, 19))), 'date_facture_differente', 'FN-5 : date après la facture choisie');
  s := pg_temp.sugg('FN7', null, pg_temp.jd(-1, 9, 1));
  perform pg_temp.egal((s ->> 'facture_id')::uuid, pg_temp.id('FN7-att'), 'FN-5 : une date sans facture relie la première facture non rejetée depuis cette date');
  perform pg_temp.egal(pg_temp.etat('FN5'), v_avant, 'FN-5 : rien n''est ouvert');

  -- FN-6 : rejetée APRÈS l'ouverture : la négociation reste ; un nouveau réglage sur cette facture est refusé.
  f := pg_temp.id('FN6-att');
  o := pg_temp.ouvrir_l(pg_temp.lig(f), 110);
  v_avant := pg_temp.etat('FN6');
  perform pg_temp.egal((o ->> 'total_euros')::numeric, 12.00, 'FN-6 (témoin) : avoir avant le rejet');
  perform public.rejeter_facture(f, 'erreur', 'Facture inventée rejetée', null, 'a_valider', current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.etat('FN6'), v_avant, 'FN-6 : la négociation déjà ouverte reste');
  perform pg_temp.egal((pg_temp.cn('FN6')).total_euros is null, true, 'FN-6 : la facture rejetée sort de l''avoir toute seule (vide, jamais 0)');
  perform pg_temp.garder('D/FN6', (o ->> 'decision_id')::uuid);
  perform pg_temp.egal(pg_temp.detail_de(format('select pg_temp.regler(%L, %L, null)', 'FN6', f)), 'facture_rejetee', 'FN-6 : la régler encore sur elle');
  perform pg_temp.egal(pg_temp.etat('FN6'), v_avant, 'FN-6 : rien d''écrit');

  -- FN-7 : changer le réglage d'une négociation ouverte vers une facture qui ne compte pas encore, avec un prix tapé.
  f := pg_temp.id('FN7-att');
  perform pg_temp.negocier('FN7');
  o := pg_temp.regler('FN7', f, null, 98);
  perform pg_temp.egal(round((o ->> 'prix_reference')::numeric, 2) || '|' || (o ->> 'origine_reference') || '|' || (o ->> 'date_reference'), '98.00|tape|' || pg_temp.jd(-1, 9, 18), 'FN-7 : prix tapé gardé');
  c := pg_temp.cn('FN7');
  perform pg_temp.egal(c.total_euros, 24.00, 'FN-7 : avoir : 2 unités à 12 € de plus');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'FN-7 : la vue de contrôle est vide');
end $$;

-- FN-9 : une facture arrive (lue par un robot) sur un article déjà en négociation : elle entre dans l'avoir quand la routine relie ses lignes ; sinon au passage de nuit.
select pg_temp.attente('A', 'FN9-b', pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg('FN2', 'Article FN2', 1, 110)));
select pg_temp.egal((pg_temp.cn('FN2')).total_euros, 20.00, 'FN-9 (témoin) : pas encore reliée');
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal(public.relier_lignes_en_attente(50) > 0, true, 'FN-9 (témoin) : reliée par la routine');
select pg_temp.egal((pg_temp.cn('FN2')).total_euros, 30.00, 'FN-9 : elle entre dans l''avoir');
select pg_temp.egal(pg_temp.ecarts(), 0, 'FN-9 : la vue de contrôle est vide');
-- Un carnet de négociation en retard (abîmé à la main) : la vue de contrôle ne le voit pas, le passage de nuit le refait.
do $$
declare v_c uuid := (pg_temp.cn('FN2')).id; v_r jsonb;
begin
  perform set_config('app.carnets_rangement', '1', true);
  update public.carnets_hausses_lignes set archive_le = now() where carnet_id = v_c and archive_le is null;
  update public.carnets_hausses set total_euros = 0 where id = v_c;
  perform set_config('app.carnets_rangement', '', true);
  v_r := public.carnets_passage_du_jour(50);
  perform pg_temp.egal((pg_temp.cn('FN2')).total_euros, 30.00, 'FN-9 : le passage de nuit refait l''avoir');
  v_r := public.carnets_passage_du_jour(50);
  perform pg_temp.egal((v_r ->> 'refaits') || '|' || (v_r ->> 'restants'), '0|0', 'FN-9 : un second passage n''écrit rien');
end $$;
-- FN-11 : une facture en attente porte le numéro d'une AUTRE facture non rejetée du même fournisseur (doublon possible, vue de 074 : ici son numéro est corrigé sur celui de
-- l'autre) : elle ne compte pas dans l'avoir et ne peut pas être choisie ; l'autre reste utilisable.
select pg_temp.attente('A', 'FN11-x', pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg('FN2', 'Article FN2', 1, 110)));
select public.relier_lignes_en_attente(50);
select set_config('app.par_ou', 'ecran', false);
select pg_temp.egal((pg_temp.cn('FN2')).total_euros, 40.00, 'FN-11 (témoin) : tant qu''elle a son propre numéro, elle compte');
select public.corriger_champ(pg_temp.id('FN11-x'), 'numero', 'FN9-b') is not null;
select pg_temp.egal((select autre_facture_id from public.v_factures_doublons_possibles d where d.facture_id = pg_temp.id('FN11-x')), pg_temp.id('FN9-b'), 'FN-11 (témoin) : doublon possible de la première');
select public.carnets_passage_du_jour(50) is not null;
select pg_temp.egal((pg_temp.cn('FN2')).total_euros, 30.00, 'FN-11 : la facture en double ne compte pas dans l''avoir');
select pg_temp.egal(pg_temp.detail_de(format('select public.suggerer_negociation(%L, %L)', pg_temp.id('FN2'), pg_temp.id('FN11-x'))), 'facture_sans_cet_article', 'FN-11 : la facture en double ne peut pas être choisie');
select pg_temp.egal((public.suggerer_negociation(pg_temp.id('FN2'), pg_temp.id('FN9-b')) ->> 'cas'), 'proposition', 'FN-11 : la première reste utilisable');

-- FN-10 : une négociation terminée ne se rouvre pas ; une NOUVELLE se crée, l'ancienne reste intacte à l'historique.
do $$
declare o jsonb; n jsonb; v_1 uuid; v_c uuid; v_res text; v_lig text; v_ref text;
begin
  o := pg_temp.ouvrir_a('FN3', pg_temp.id('FN3-att'));
  v_1 := (o ->> 'decision_id')::uuid;
  perform pg_temp.egal(o ->> 'deja_ouverte', 'true', 'FN-10 (témoin) : ouverte par FN-3, pas terminée : la même');
  perform public.noter_resultat_decision(v_1, 'obtenu', 100, null, null, current_setting('app.utilisateur'));
  v_c := (pg_temp.cn('FN3')).id;
  v_res := (select md5(string_agg(r::text, '|' order by r.id)) from public.resultats_decisions r where r.decision_id = v_1);
  v_ref := (select md5(string_agg(x::text, '|' order by x.id)) from public.negociations_references x where x.decision_id = v_1);
  v_lig := pg_temp.lignes(v_c);
  n := pg_temp.ouvrir_a('FN3', pg_temp.id('FN3-att'));
  perform pg_temp.egal(n ->> 'deja_ouverte', 'false', 'FN-10 : prix inchangé : une nouvelle négociation');
  perform pg_temp.egal((n ->> 'decision_id')::uuid <> v_1, true, 'FN-10 : pas l''ancienne');
  perform pg_temp.egal((select d.remplace_id from public.decisions_hausses d where d.id = (n ->> 'decision_id')::uuid), v_1, 'FN-10 : elle suit l''ancienne');
  perform pg_temp.egal((select d.reference_gardee_decision_id from public.decisions_hausses d where d.id = (n ->> 'decision_id')::uuid), v_1, 'FN-10 : le prix obtenu reste le prix de référence');
  perform pg_temp.egal((select d.archive_le is not null and d.decision = 'a_negocier' from public.decisions_hausses d where d.id = v_1), true, 'FN-10 : l''ancienne passe à l''historique');
  perform pg_temp.egal((select md5(string_agg(r::text, '|' order by r.id)) from public.resultats_decisions r where r.decision_id = v_1), v_res, 'FN-10 : son résultat est intact');
  perform pg_temp.egal((select md5(string_agg(x::text, '|' order by x.id)) from public.negociations_references x where x.decision_id = v_1), v_ref, 'FN-10 : son réglage aussi');
  perform pg_temp.egal((select c.archive_le is not null and c.total_euros = 12.00 from public.carnets_hausses c where c.id = v_c), true, 'FN-10 : son carnet est rangé avec son avoir');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses_lignes l where l.carnet_id = v_c and l.montant is not null), 2, 'FN-10 : et ses deux lignes');
  o := pg_temp.ouvrir_a('FN3', pg_temp.id('FN3-att'));
  perform pg_temp.egal((o ->> 'decision_id') || '|' || (o ->> 'deja_ouverte'), (n ->> 'decision_id') || '|true', 'FN-10 : double clic : la nouvelle, une seule fois');
end $$;

-- FN-12 : les chiffres d'une négociation terminée sont FIGÉS (décision du propriétaire, 22/12/2026) : une facture qui arrive après, même datée avant la date d'arrêt, une facture
-- rejetée après la fin, le passage de nuit et le remplacement du résultat ne changent ni le carnet ni ses lignes. Les carnets permanents, eux, continuent de compter.
do $$
declare c public.carnets_hausses; v_photo text; v_lignes text; v_an numeric; v_qui text := current_setting('app.utilisateur');
begin
  c := pg_temp.cn('FN7');
  perform pg_temp.egal(c.total_euros || '|' || coalesce(c.date_arret::text, 'vivant'), '24.00|vivant', 'FN-12 (témoin) : ouverte par FN-7, pas terminée, avoir de 24 €');
  perform public.noter_resultat_decision(c.decision_id, 'obtenu', 100, null, null, v_qui);
  c := pg_temp.cn('FN7');
  perform pg_temp.egal(c.total_euros || '|' || c.date_arret, '24.00|' || pg_temp.j(), 'FN-12 : terminée : carnet arrêté au jour du résultat, avoir de 24 €');
  v_photo := pg_temp.photo('FN7', 'negociation');
  v_lignes := pg_temp.lignes(c.id);
  v_an := (pg_temp.ca('FN7', -1)).total_euros;
  -- (a) une facture pas encore comptée, datée AVANT la date d'arrêt, arrive après la fin et la routine relie sa ligne.
  perform pg_temp.attente('A', 'FN12-att', pg_temp.jd(-1, 10, 1), jsonb_build_array(pg_temp.lg('FN7', 'Article FN7', 1, 110)));
  perform set_config('app.par_ou', 'robot:routine', false);
  perform pg_temp.egal(public.relier_lignes_en_attente(50) > 0, true, 'FN-12 (témoin) : la facture tardive est reliée à l''article');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.photo('FN7', 'negociation'), v_photo, 'FN-12 : facture tardive pas encore comptée : chiffres inchangés');
  perform pg_temp.egal((public.negociation_achats_article(pg_temp.id('FN7')) @> jsonb_build_array(jsonb_build_object('facture_id', pg_temp.id('FN12-att')))), true,
                       'FN-12 (témoin) : sans le gel, cette facture serait entrée dans l''avoir');
  -- (b) une facture comptée, datée avant la date d'arrêt, arrive après la fin : le carnet permanent la prend, pas la négociation.
  perform pg_temp.un('A', 'FN7', pg_temp.jd(-1, 10, 2), 1, 110);
  perform pg_temp.egal((pg_temp.ca('FN7', -1)).total_euros is distinct from v_an, true, 'FN-12 (témoin) : le coût depuis le 1er janvier, lui, compte la facture tardive');
  perform pg_temp.egal(pg_temp.photo('FN7', 'negociation'), v_photo, 'FN-12 : facture tardive comptée : chiffres inchangés');
  -- (c) le passage de nuit.
  perform public.carnets_passage_du_jour(50);
  perform pg_temp.egal(pg_temp.photo('FN7', 'negociation'), v_photo, 'FN-12 : passage de nuit : chiffres inchangés');
  -- (d) le résultat est remplacé (note changée).
  perform public.noter_resultat_decision(c.decision_id, 'obtenu', 100, null, 'Note changée', v_qui);
  perform pg_temp.egal(pg_temp.photo('FN7', 'negociation'), v_photo, 'FN-12 : résultat remplacé : chiffres inchangés');
  -- (e) la facture de la négociation est REJETÉE après la fin : le carnet reste figé, avec sa ligne.
  perform public.rejeter_facture(pg_temp.id('FN7-att'), 'erreur', 'Facture inventée rejetée après la fin', null, 'a_valider', v_qui);
  perform pg_temp.egal(public.statut_de_facture(pg_temp.id('FN7-att'))::text, 'refusee', 'FN-12 (témoin) : la facture est rejetée');
  perform pg_temp.egal(pg_temp.photo('FN7', 'negociation'), v_photo, 'FN-12 : facture rejetée après la fin : chiffres inchangés');
  c := pg_temp.cn('FN7');
  perform pg_temp.egal(c.total_euros || '|' || pg_temp.lignes(c.id), '24.00|' || v_lignes, 'FN-12 : toujours 24 €, avec les mêmes lignes');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'FN-12 : la vue de contrôle reste vide');
end $$;

-- FN-5 (suite) : la facture d'un autre espace.
reset role;
create temp table a161 as select pg_temp.id('FN5-avoir') as autre, pg_temp.id('FN3-att') as facture;
grant select on a161 to public;
select pg_temp.regler_periode('espace-b', 24);
set role porte;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.chantier();
select pg_temp.four('B', 'Fournisseur inventé B', '7161021');
select pg_temp.un('B', 'FNB', pg_temp.jd(-1, 5, 5), 1, 100), pg_temp.art('B', 'FNB');
select pg_temp.egal(pg_temp.detail_de(format('select pg_temp.ouvrir_a(%L, %L)', 'FNB', facture)), 'facture_sans_cet_article', 'FN-5 : la facture d''un autre espace') from a161;

-- ------------------------------------------------------------------ FN-8 : droits, rejeu, retour arrière
reset role;
select pg_temp.entrer('espace-a', 'migration');
create or replace function pg_temp.fonctions() returns text language sql as $$
  select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace
$$;
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/169-revenir.sql   -- 169 d'abord : elle réécrit une fonction de 163
\ir ../scripts/165-revenir.sql   -- 165 d'abord : la fin de ce fichier rejoue et compare les textes d'avant elle
create temp table avant161 as select pg_temp.fonctions() as f, pg_temp.compter() as c, pg_temp.rangees() as r;
do $$
declare f text; r text;
begin
  foreach f in array array['public.negociation_achats_article(uuid, uuid)', 'public.negociation_reglee(uuid)', 'public.decider_hausse(uuid, text, date, numeric, text, uuid)', 'public.carnets_passage_du_jour(integer)', 'public.suggerer_negociation(uuid, uuid, date, numeric, text)',
                           'public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)'] loop
    perform pg_temp.egal(has_function_privilege('porte', f, 'execute'), true, 'FN-8 : la porte : ' || f);
    foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, 'FN-8 : ' || r || ' : ' || f);
    end loop;
    perform pg_temp.egal((select p.prosecdef from pg_proc p where p.oid = f::regprocedure), false, 'FN-8 : jamais « security definer »');
  end loop;
end $$;
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/163_proposition_negociation.sql   -- 163 part des textes de 161 : toujours rejouée après elle
\ir ../migrations/164_copie_comptee_hors_avoir.sql   -- 164 part du texte de 161 : toujours rejouée après elle
select pg_temp.egal(pg_temp.fonctions(), (select f from avant161), 'FN-8 : rejouée, rien ne change');
\ir ../scripts/161-comptage.sql
\ir ../scripts/164-revenir.sql   -- 164 d'abord
\ir ../scripts/163-revenir.sql   -- 163 d'abord
\ir ../scripts/162-revenir.sql   -- 162 appelle negociation_achats_article : son retour arrière d'abord
\ir ../scripts/161-revenir.sql
\ir ../scripts/161-revenir.sql
create temp table retour161 as select pg_temp.fonctions() as f;
-- Le retour arrière = 060, 137 (avec 146, qui la complète) et 156 rejouées, mot pour mot.
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/156_negociation_porte.sql
select pg_temp.egal(pg_temp.fonctions(), (select f from retour161), 'FN-8 : le retour arrière remet les corps et les droits de 137 et de 156');
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.fonctions(), (select f from avant161), 'FN-8 : réinstallée, comme avant');
select pg_temp.egal(pg_temp.changes((select c from avant161), pg_temp.compter()), '', 'FN-8 : aucune ligne ajoutée ni retirée');
select pg_temp.egal(pg_temp.rangees(), (select r from avant161), 'FN-8 : aucun carnet touché');
select set_config('app.par_ou', '', false);
