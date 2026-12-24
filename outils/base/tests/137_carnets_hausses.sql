-- 137 : LES CARNETS DU COÛT DES HAUSSES (migration 137, machine à calculer, PR 1). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère du brief (CH-n). Ces tests ne font PAS partie de la coche GitHub « Tests » :
-- « node outils/base/tester.js --comme-cloudsql » (ou « --seul 137 » pendant le travail).
-- LES DATES sont relatives au jour du test (les exemples du cahier des charges parlent de 2026) : A = l'année en cours ; les exemples de négociation (05/05, 12/06,
-- 18/09, 10/10) sont joués dans l'année A-1, pour être toujours dans le passé ; « fin 2024 / 2025 / 2026 » de l'exemple 3 devient « fin A-2 / A-1 / aujourd'hui ».
-- Les factures sont acceptées par le VRAI chemin (mise à jour de la vue « factures », comme l'écran), jamais par une insertion directe dans factures_decisions.
-- Deux factures à départager sont créées dans DEUX instructions (donc deux transactions : leur heure d'arrivée diffère).
-- Ce que ce fichier ne peut pas jouer : « le 1er janvier arrive » (l'heure de la base ne se règle pas) ; deux acceptations vraiment simultanées (banc
-- outils/base/tester-carnets.mjs) ; un résultat de négociation ANNULÉ (aucune fonction ne le fait aujourd'hui) ; un achat RÉEL daté après le jour du résultat
-- (le résultat est noté aujourd'hui, un achat de demain est « dans le futur » : la règle est prouvée sur le calcul, CH-19).
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';

-- ------------------------------------------------------------------ CH-21 (début) : la migration se rejoue (second passage sans erreur)
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc

select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p137 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p137 to public;

-- ------------------------------------------------------------------ Les aides (modèle : test 132)
create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p137 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p137 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p137 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p137 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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
-- temoin(critère, référence, total attendu) : prouve qu'un carnet témoin existe (année A, calculé, avec son total) AVANT un geste qui ne doit rien changer.
create or replace function pg_temp.temoin(p_ch text, p_ref text, p_total numeric) returns text language plpgsql as $$
begin
  perform pg_temp.egal((pg_temp.ca(p_ref)).etat, 'calcule', p_ch || ' témoin : le carnet de ' || p_ref || ' existe et est calculé');
  perform pg_temp.egal((pg_temp.ca(p_ref)).total_euros, p_total, p_ch || ' témoin : le total de ' || p_ref);
  perform pg_temp.egal((select count(*) > 0 from public.carnets_hausses_lignes l where l.carnet_id = (pg_temp.ca(p_ref)).id and l.archive_le is null and l.compte), true,
                       p_ch || ' témoin : le carnet de ' || p_ref || ' a des lignes comptées');
  return pg_temp.photo(p_ref);
end $$;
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

-- ------------------------------------------------------------------ Le jeu de l'espace A (chaque instruction est une transaction : les heures d'arrivée diffèrent)
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7137011');

-- CH-1, CH-2 (exemples 1 et 2) : EX1 ; CH-3 : EX3 ; CH-4 : EX4 (même jeu, sans l'achat du 10/10).
select pg_temp.un('A', r, pg_temp.jd(-1, 5, 5), 10, 90.10), pg_temp.un('A', r, pg_temp.jd(-1, 6, 12), 60, 558.00), pg_temp.un('A', r, pg_temp.jd(-1, 9, 18), 120, 1144.80), pg_temp.art('A', r)
  from unnest(array['EX1', 'EX3', 'EX4']) r;
select pg_temp.negocier(r) from unnest(array['EX1', 'EX3', 'EX4']) r;

do $$
declare v_r jsonb; c public.carnets_hausses;
begin
  -- CH-24 (avant tout réglage) : une négociation sans réglage n'a pas de carnet.
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses where sorte = 'negociation'), 0, 'CH-24 : sans réglage, aucun carnet de négociation');
  perform pg_temp.egal((select etat from public.v_carnets_negociations where decision_id = pg_temp.id('D/EX1')), 'sans_carnet', 'CH-24 : la vue rend sans_carnet');
  perform pg_temp.egal((select total_euros from public.v_carnets_negociations where decision_id = pg_temp.id('D/EX1')), null::numeric, 'CH-24 : sans carnet, le total est vide');

  -- CH-1 : exemple 1.
  v_r := pg_temp.regler('EX1', null, pg_temp.jd(-1, 6, 12));
  c := pg_temp.cn('EX1');
  perform pg_temp.egal(c.prix_reference, 9.01, 'CH-1 : prix de référence 9,01 €');
  perform pg_temp.egal(c.origine_reference, 'achat', 'CH-1 : origine du prix = achat');
  perform pg_temp.egal(c.reference_date, pg_temp.jd(-1, 5, 5), 'CH-1 : le prix vient de l''achat du 05/05');
  perform pg_temp.egal(pg_temp.lignes(c.id), '60:17.40:oui 120:63.60:oui', 'CH-1 : lignes 17,40 € et 63,60 €');
  perform pg_temp.egal(c.total_euros, 81.00, 'CH-1 : total 81,00 €');
  perform pg_temp.egal(c.etat, 'calcule', 'CH-1 : état calculé');
  perform pg_temp.egal((v_r ->> 'total_euros')::numeric, 81.00, 'CH-1 : la fonction rend le total');
  perform pg_temp.egal(v_r ->> 'facture_reliee_par', 'date', 'CH-1 : facture reliée par la date');
  perform pg_temp.egal((v_r ->> 'facture_id')::uuid, pg_temp.fa('EX1', pg_temp.jd(-1, 6, 12), 558.00), 'CH-1 : la facture reliée est celle du 12/06');
  perform pg_temp.egal((select total_euros from public.v_carnets_negociations where decision_id = pg_temp.id('D/EX1')), 81.00, 'CH-1 : la vue des négociations rend 81,00 €');
end $$;
-- CH-2 : exemple 2 (un achat de plus, à 8,90 €).
select pg_temp.un('A', 'EX1', pg_temp.jd(-1, 10, 10), 50, 445.00);
do $$
declare c public.carnets_hausses := pg_temp.cn('EX1');
begin
  perform pg_temp.egal(pg_temp.lignes(c.id), '60:17.40:oui 120:63.60:oui 50:-5.50:oui', 'CH-2 : la ligne du 10/10 vaut -5,50 €');
  perform pg_temp.egal(c.total_euros, 75.50, 'CH-2 : total 75,50 €');
end $$;

do $$
declare c public.carnets_hausses; v_photo text; v_r jsonb;
begin
  -- CH-3 : le prix suit la date.
  perform pg_temp.regler('EX3', null, pg_temp.jd(-1, 9, 18));
  c := pg_temp.cn('EX3');
  perform pg_temp.egal(c.prix_reference, 9.30, 'CH-3 : réglé au 18/09, prix 9,30 €');
  perform pg_temp.egal(c.total_euros, 28.80, 'CH-3 : réglé au 18/09, total 28,80 €');
  perform pg_temp.regler('EX3', null, pg_temp.jd(-1, 6, 12));
  c := pg_temp.cn('EX3');
  perform pg_temp.egal(c.prix_reference, 9.01, 'CH-3 : réglé de nouveau au 12/06, prix 9,01 €');
  perform pg_temp.egal(c.total_euros, 81.00, 'CH-3 : réglé de nouveau au 12/06, total 81,00 €');
  perform pg_temp.egal((select count(*)::int from public.negociations_references where decision_id = pg_temp.id('D/EX3')), 2, 'CH-3 : deux réglages gardés');
  perform pg_temp.egal((select count(*)::int from public.negociations_references where decision_id = pg_temp.id('D/EX3') and archive_le is null), 1, 'CH-3 : un seul réglage en vigueur');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses where decision_id = pg_temp.id('D/EX3') and archive_le is null), 1, 'CH-3 : un seul carnet en vigueur');

  -- CH-4 : prix tapé.
  v_photo := pg_temp.photo('EX4', 'annuel');
  perform pg_temp.regler('EX4', null, pg_temp.jd(-1, 6, 12), 8.50);
  c := pg_temp.cn('EX4');
  perform pg_temp.egal(c.total_euros, 172.80, 'CH-4 : prix tapé 8,50 € au 12/06 : 172,80 €');
  perform pg_temp.egal(c.origine_reference, 'tape', 'CH-4 : origine du prix = tape');
  perform pg_temp.regler('EX4', null, pg_temp.jd(-1, 9, 18), 8.50);
  c := pg_temp.cn('EX4');
  perform pg_temp.egal(c.total_euros, 124.80, 'CH-4 : date changée au 18/09, même prix tapé : 124,80 €');
  perform pg_temp.egal(c.prix_reference, 8.50, 'CH-4 : le prix reste 8,50 €');
  perform pg_temp.egal(c.origine_reference, 'tape', 'CH-4 : origine toujours tape');
  perform pg_temp.egal(pg_temp.photo('EX4', 'annuel'), v_photo, 'CH-4 : les carnets permanents de l''article n''ont pas bougé (lignes et refait_le)');
  v_r := pg_temp.regler('EX4', null, pg_temp.jd(-1, 9, 18), 8.50, 'prix_convenu');
  perform pg_temp.egal((pg_temp.cn('EX4')).origine_reference, 'prix_convenu', 'CH-4 : l''origine « prix convenu » est gardée');
end $$;

-- CH-5 (exemple 3) : 100 € fin A-2, 10 × 110 € en A-1, 20 × 121 € en A.
select pg_temp.un('A', 'EX5', pg_temp.jd(-2, 12, 15), 1, 100), pg_temp.un('A', 'EX5', pg_temp.jd(-1, 6, 10), 10, 1100), pg_temp.un('A', 'EX5', pg_temp.j(), 20, 2420), pg_temp.art('A', 'EX5');
do $$
declare c public.carnets_hausses;
begin
  c := pg_temp.ca('EX5');
  perform pg_temp.egal(c.total_euros, 220.00, 'CH-5 : carnet du 1er janvier A : 220 €');
  perform pg_temp.egal(c.pourcentage, 10.00, 'CH-5 : carnet du 1er janvier A : +10 %');
  perform pg_temp.egal(c.prix_reference, 110.0000, 'CH-5 : prix de référence 110 €');
  c := pg_temp.ca('EX5', -1);
  perform pg_temp.egal(c.total_euros, 520.00, 'CH-5 : carnet du 1er janvier A-1 : 520 €');
  perform pg_temp.egal(c.pourcentage, 21.00, 'CH-5 : carnet du 1er janvier A-1 : +21 %');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses v where v.article_fournisseur_id = pg_temp.id('EX5') and v.date_depart >= pg_temp.jd(-1, 1, 1)), 2,
                       'CH-5 : deux carnets, lus séparément (jamais additionnés)');
  -- CH-17 (T3) : le premier achat est en A-2 : le carnet du 1er janvier A-2 existe aussi.
  perform pg_temp.egal((pg_temp.ca('EX5', -2)).id is not null, true, 'CH-17 : le carnet de l''année du premier achat existe (A-2)');
end $$;

-- CH-6 (exemple 4) : premier achat cette année à 100 €, puis 10 × 104 €. CH-7 : un seul achat. CH-8 : un prix avant, un achat depuis. CH-9 : aucun achat depuis.
select pg_temp.un('A', 'EX6', pg_temp.jd(0, 1, 1), 1, 100), pg_temp.art('A', 'EX6');
select pg_temp.un('A', 'EX6', pg_temp.j(), 10, 1040);
select pg_temp.un('A', 'EX7', pg_temp.j(), 2, 200), pg_temp.art('A', 'EX7');
select pg_temp.un('A', 'EX8', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX8', pg_temp.j(), 5, 530), pg_temp.art('A', 'EX8');
select pg_temp.un('A', 'EX9', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.art('A', 'EX9');
-- CH-10 : une autre unité. CH-46 : tous les achats depuis la date dans une autre unité.
select pg_temp.un('A', 'EX10', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX10', pg_temp.j(), 2, 220), pg_temp.art('A', 'EX10');
select pg_temp.un('A', 'EX10', pg_temp.j(), 3, 30, 'sac');
select pg_temp.un('A', 'EX46', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX46', pg_temp.j(), 3, 30, 'sac'), pg_temp.art('A', 'EX46');
-- CH-11 : deux factures le même jour avant le 1er janvier, 100 € puis 102 € (deux transactions). CH-12 : un vieux prix.
select pg_temp.un('A', 'EX11', pg_temp.jd(-1, 12, 20), 1, 100);
select pg_temp.un('A', 'EX11', pg_temp.jd(-1, 12, 20), 1, 102);
select pg_temp.un('A', 'EX11', pg_temp.j(), 1, 110), pg_temp.art('A', 'EX11');
select pg_temp.un('A', 'EX12', pg_temp.jd(-3, 12, 1), 1, 100), pg_temp.un('A', 'EX12', pg_temp.j(), 1, 120), pg_temp.art('A', 'EX12');
-- CH-35 : même prix. CH-37 : total négatif. CH-55 : arrondi sans division. CH-52 : premier achat, deux factures le même jour. CH-53 : deux lignes du même article.
select pg_temp.un('A', 'EX35', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX35', pg_temp.j(), 3, 300), pg_temp.art('A', 'EX35');
select pg_temp.un('A', 'EX37', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX37', pg_temp.j(), 10, 900), pg_temp.art('A', 'EX37');
select pg_temp.un('A', 'EX55', pg_temp.jd(-1, 3, 3), 1, 30), pg_temp.un('A', 'EX55', pg_temp.j(), 3, 100.00), pg_temp.art('A', 'EX55');
select pg_temp.un('A', 'EX52', pg_temp.j(), 1, 100);
select pg_temp.un('A', 'EX52', pg_temp.j(), 2, 208), pg_temp.art('A', 'EX52');
select pg_temp.achat('A', 'EX53-1', pg_temp.jd(-1, 3, 3), jsonb_build_array(pg_temp.lg('EX53', 'Article EX53', 1, 10), pg_temp.lg('EX53', 'Article EX53', 3, 36))),
       pg_temp.achat('A', 'EX53-2', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX53', 'Article EX53', 1, 20), pg_temp.lg('EX53', 'Article EX53', 3, 72))), pg_temp.art('A', 'EX53');

do $$
declare c public.carnets_hausses;
begin
  -- CH-6
  c := pg_temp.ca('EX6');
  perform pg_temp.egal(c.etat, 'premier_achat', 'CH-6 : état premier_achat');
  perform pg_temp.egal(c.prix_reference, 100.0000, 'CH-6 : prix 100 €');
  perform pg_temp.egal(c.origine_reference, 'premier_achat', 'CH-6 : origine du prix = premier achat');
  perform pg_temp.egal(c.total_euros, 40.00, 'CH-6 : total 40 €');
  perform pg_temp.egal(c.pourcentage, 4.00, 'CH-6 : +4 %');
  perform pg_temp.egal(pg_temp.lignes(c.id), '1:0.00:oui 10:40.00:oui', 'CH-6 : le premier achat compte 0 €');
  -- CH-17 (T3) : acheté seulement cette année : le carnet de l'année d'avant existe quand même.
  perform pg_temp.egal((pg_temp.ca('EX6', -1)).id is not null, true, 'CH-17 : article acheté seulement cette année : il a le carnet du 1er janvier A-1');
  perform pg_temp.egal((pg_temp.ca('EX6', -2)).id is null, true, 'CH-17 : et pas de carnet plus ancien');
  -- CH-7
  c := pg_temp.ca('EX7');
  perform pg_temp.egal(c.etat, 'un_seul_achat', 'CH-7 : état un_seul_achat');
  perform pg_temp.egal(c.total_euros, null::numeric, 'CH-7 : total vide');
  perform pg_temp.egal(c.pourcentage, null::numeric, 'CH-7 : pourcentage vide');
  perform pg_temp.egal(c.nb_achats, 1, 'CH-7 : le carnet existe, avec son achat');
  -- CH-8
  c := pg_temp.ca('EX8');
  perform pg_temp.egal(c.etat, 'calcule', 'CH-8 : état calculé');
  perform pg_temp.egal(c.total_euros, 30.00, 'CH-8 : 5 × 6 € = 30 €');
  perform pg_temp.egal(c.origine_reference, 'achat', 'CH-8 : origine du prix = achat');
  -- CH-9
  c := pg_temp.ca('EX9');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-9 : état aucun_achat');
  perform pg_temp.egal(c.total_euros, null::numeric, 'CH-9 : total vide');
  perform pg_temp.egal(c.prix_reference, 100.0000, 'CH-9 : prix de référence rempli');
  perform pg_temp.egal(c.id is not null, true, 'CH-9 : le carnet existe');
  -- CH-10
  c := pg_temp.ca('EX10');
  perform pg_temp.egal(pg_temp.lignes(c.id), '2:20.00:oui 3:-:autre_unite', 'CH-10 : la ligne en sacs est rangée, non comptée, raison autre_unite');
  perform pg_temp.egal(c.total_euros, 20.00, 'CH-10 : elle est absente du total');
  perform pg_temp.egal(c.nb_hors_unite, 1, 'CH-10 : nb_hors_unite = 1');
  -- CH-46 (T4)
  c := pg_temp.ca('EX46');
  perform pg_temp.egal(c.etat, 'hors_unite', 'CH-46 : état hors_unite');
  perform pg_temp.egal(c.total_euros, null::numeric, 'CH-46 : total vide');
  perform pg_temp.egal(c.pourcentage, null::numeric, 'CH-46 : pourcentage vide');
  -- CH-11
  c := pg_temp.ca('EX11');
  perform pg_temp.egal(c.prix_reference, 102.0000, 'CH-11 : le prix de référence est 102 € (la facture arrivée en second)');
  perform pg_temp.egal(c.reference_facture_id, pg_temp.fa('EX11', pg_temp.jd(-1, 12, 20), 102), 'CH-11 : il vient de la seconde facture');
  perform pg_temp.egal(c.total_euros, 8.00, 'CH-11 : total 8 €');
  -- CH-12
  c := pg_temp.ca('EX12');
  perform pg_temp.egal(c.prix_reference, 100.0000, 'CH-12 : un prix de plus de deux ans sert quand même de référence');
  perform pg_temp.egal(c.total_euros, 20.00, 'CH-12 : total 20 €');
  perform pg_temp.egal(c.reference_date, pg_temp.jd(-3, 12, 1), 'CH-12 : la date du prix est dite');
  -- CH-35
  c := pg_temp.ca('EX35');
  perform pg_temp.egal(pg_temp.lignes(c.id), '3:0.00:oui', 'CH-35 : achat au prix de référence : ligne comptée à 0,00 €');
  perform pg_temp.egal(c.total_euros, 0.00, 'CH-35 : total 0,00 €');
  perform pg_temp.egal(c.etat, 'calcule', 'CH-35 : état calculé');
  -- CH-37
  c := pg_temp.ca('EX37');
  perform pg_temp.egal(c.total_euros, -100.00, 'CH-37 : total négatif');
  perform pg_temp.egal(c.pourcentage, -10.00, 'CH-37 : pourcentage négatif');
  -- CH-55 (T1)
  c := pg_temp.ca('EX55');
  perform pg_temp.egal(pg_temp.lignes(c.id), '3:10.00:oui', 'CH-55 : 3 unités pour 100,00 €, référence 30 € : 10,00 € exactement');
  perform pg_temp.egal(public.carnets_montant_ligne(100.00, 3, 30), 10.00, 'CH-55 : la règle T1 seule');
  -- CH-52
  c := pg_temp.ca('EX52');
  perform pg_temp.egal(c.etat, 'premier_achat', 'CH-52 : état premier_achat');
  perform pg_temp.egal(c.prix_reference, 100.0000, 'CH-52 : le prix vient de la première facture arrivée');
  perform pg_temp.egal(c.reference_facture_id, pg_temp.fa('EX52', pg_temp.j(), 100), 'CH-52 : la facture du prix est la première');
  perform pg_temp.egal(c.total_euros, 8.00, 'CH-52 : la seconde compte 2 × 4 €');
  -- CH-53 (T6)
  c := pg_temp.ca('EX53');
  perform pg_temp.egal(c.prix_reference, 11.5000, 'CH-53 : prix moyen de la facture de référence : 11,50 €');
  perform pg_temp.egal(c.dernier_prix, 23.0000, 'CH-53 : même règle pour le dernier prix : 23,00 €');
  perform pg_temp.egal(c.total_euros, 46.00, 'CH-53 : total 92 − 4 × 11,50 = 46 €');
  perform pg_temp.egal(c.pourcentage, 100.00, 'CH-53 : +100 %');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après les acceptations, la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CH-13 : une facture acceptée corrigée
select pg_temp.un('A', 'EX13A', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX13A', pg_temp.j(), 5, 530), pg_temp.art('A', 'EX13A');
select pg_temp.un('A', 'EX13B', pg_temp.jd(-1, 6, 10), 1, 100), pg_temp.art('A', 'EX13B');
select pg_temp.un('A', 'EX13B', pg_temp.jd(-1, 12, 20), 1, 105);
select pg_temp.un('A', 'EX13B', pg_temp.j(), 2, 220);
select pg_temp.achat('A', 'FT-1', pg_temp.jd(-1, 3, 3), jsonb_build_array(pg_temp.lg('FT', 'Colle', 1, 100))), pg_temp.art('A', 'FT');
select pg_temp.achat('A', 'FT-2', pg_temp.j(), jsonb_build_array(pg_temp.lg('FT', 'Colle', 2, 220), pg_temp.lg('FT', 'Vis', 1, 50)));
select pg_temp.achat('A', 'FT-3', pg_temp.j(), jsonb_build_array(pg_temp.lg('FT', 'Colle', 1, 110)));
do $$
declare c public.carnets_hausses; v_l uuid := pg_temp.lig(pg_temp.fa('EX13A', pg_temp.j(), 530)); v_vis uuid; v_ligne_vis uuid; v_qui text := current_setting('app.utilisateur'); v_n integer;
begin
  -- (a) quantité, puis montant, puis unité.
  perform pg_temp.egal((pg_temp.ca('EX13A')).total_euros, 30.00, 'CH-13 a : avant, 30 €');
  perform public.corriger_ligne(v_l, 'ligne_quantite', '10');
  perform pg_temp.egal((pg_temp.ca('EX13A')).total_euros, -470.00, 'CH-13 a : quantité corrigée à 10 : 530 − 10 × 100 = −470 €');
  perform public.corriger_ligne(v_l, 'ligne_montant_ht', '1100');
  perform pg_temp.egal((pg_temp.ca('EX13A')).total_euros, 100.00, 'CH-13 a : montant corrigé à 1 100 € : 100 €');
  -- Sans 144 : l'unité ne se corrige pas sur une facture acceptée (cadenas de 074 : facture_decidee_rouvrir). Avec 144 : elle se corrige sans rouvrir, et les carnets
  -- suivent tout de suite ; on la remet à la valeur lue pour garder ensuite le chemin de l'écran d'aujourd'hui (rouvrir, corriger, accepter de nouveau), qui marche toujours.
  if to_regprocedure('public.corriger_ligne_sans_rouvrir()') is null then
    perform pg_temp.egal(pg_temp.detail_de(format('select public.corriger_ligne(%L, %L, %L)', v_l, 'ligne_unite', 'sac')), 'facture_decidee_rouvrir',
                         'CH-13 a : l''unité d''une facture acceptée ne se corrige qu''après réouverture');
  else
    perform public.corriger_ligne(v_l, 'ligne_unite', 'sac');
    c := pg_temp.ca('EX13A');
    perform pg_temp.egal(c.etat || '|' || coalesce(c.total_euros::text, '-'), 'hors_unite|-', 'CH-13 a (144) : unité corrigée sans rouvrir : la ligne n''est plus comparable, total vide');
    perform public.revenir_valeur_lue(pg_temp.fa('EX13A', pg_temp.j(), 530), v_l, 'ligne_unite', null);
    perform pg_temp.egal((pg_temp.ca('EX13A')).total_euros, 100.00, 'CH-13 a (144) : unité remise à la valeur lue : de nouveau 100 €');
  end if;
  perform public.rouvrir_facture(pg_temp.fa('EX13A', pg_temp.j(), 530), 'Unité à corriger (inventé)', v_qui);
  perform pg_temp.egal((pg_temp.ca('EX13A')).etat, 'aucun_achat', 'CH-13 a : rouverte : son achat sort');
  perform public.corriger_ligne(v_l, 'ligne_unite', 'sac');
  perform pg_temp.accepter('A', pg_temp.fa('EX13A', pg_temp.j(), 530));
  c := pg_temp.ca('EX13A');
  perform pg_temp.egal(c.etat, 'hors_unite', 'CH-13 a : unité corrigée : la ligne n''est plus comparable');
  perform pg_temp.egal(c.total_euros, null::numeric, 'CH-13 a : unité corrigée : total vide');
  -- (b) la date d'une facture de décembre passe en janvier : le prix de référence de l'année change, toutes les lignes sont refaites.
  c := pg_temp.ca('EX13B');
  perform pg_temp.egal(c.prix_reference, 105.0000, 'CH-13 b : avant, prix de référence 105 € (décembre)');
  perform pg_temp.egal(c.total_euros, 10.00, 'CH-13 b : avant, 10 €');
  perform public.corriger_champ(pg_temp.fa('EX13B', pg_temp.jd(-1, 12, 20), 105), 'date_facture', pg_temp.jd(0, 1, 1)::text);
  c := pg_temp.ca('EX13B');
  perform pg_temp.egal(c.prix_reference, 100.0000, 'CH-13 b : après, prix de référence 100 € (juin)');
  perform pg_temp.egal(pg_temp.lignes(c.id), '1:5.00:oui 2:20.00:oui', 'CH-13 b : après, toutes les lignes sont refaites');
  perform pg_temp.egal(c.total_euros, 25.00, 'CH-13 b : après, 25 €');
  -- (c) changement d'article par le seul chemin qui existe (073).
  v_ligne_vis := pg_temp.lig(pg_temp.id('FT-2'), 2);
  c := pg_temp.ca('FT');
  perform pg_temp.egal(pg_temp.lignes(c.id), '1:-50.00:oui 2:20.00:oui 1:10.00:oui', 'CH-13 c : avant, la vis est dans le carnet du code fourre-tout');
  reset role;   -- ecarter_code_fourre_tout et declarer_vraie_reference sont réservées au compte propriétaire (073)
  v_n := public.ecarter_code_fourre_tout(pg_temp.id('FO_A'), 'FT', v_qui);
  set role porte;
  select la.article_fournisseur_id into v_vis from public.lignes_facture_articles la where la.ligne_id = v_ligne_vis and la.archive_le is null;
  perform pg_temp.egal(v_vis <> pg_temp.id('FT'), true, 'CH-13 c : la vis a changé d''article');
  c := pg_temp.ca('FT');
  perform pg_temp.egal(pg_temp.lignes(c.id), '2:20.00:oui 1:10.00:oui', 'CH-13 c : l''achat est sorti du carnet de l''ancien article');
  perform pg_temp.egal(c.total_euros, 30.00, 'CH-13 c : total de l''ancien article 30 €');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses_lignes l join public.carnets_hausses k on k.id = l.carnet_id
                         where k.article_fournisseur_id = v_vis and l.ligne_id = v_ligne_vis and l.archive_le is null and k.archive_le is null and k.date_depart = pg_temp.jd(0, 1, 1)), 1,
                       'CH-13 c : l''achat est entré dans le carnet du nouvel article');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après le changement d''article, la vue de contrôle est vide');
  reset role;
  v_n := public.declarer_vraie_reference(pg_temp.id('FO_A'), 'FT', v_qui);
  set role porte;
  perform pg_temp.egal((pg_temp.ca('FT')).total_euros, -20.00, 'CH-13 c : retour : l''achat revient dans le carnet d''origine');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses_lignes l join public.carnets_hausses k on k.id = l.carnet_id
                         where k.article_fournisseur_id = v_vis and l.archive_le is null), 0, 'CH-13 c : retour : plus aucune ligne en vigueur chez l''autre article');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après les corrections, la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CH-14 : rejet, rejet annulé, facture rouverte ; CH-47 : la seule facture d'un article rejetée
select pg_temp.un('A', 'EX14', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX14', pg_temp.j(), 2, 220), pg_temp.art('A', 'EX14');
select pg_temp.un('A', 'EX47', pg_temp.j(), 2, 200), pg_temp.art('A', 'EX47');
do $$
declare c public.carnets_hausses; v_f uuid := pg_temp.fa('EX14', pg_temp.j(), 220); v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.egal((pg_temp.ca('EX14')).total_euros, 20.00, 'CH-14 : avant, 20 €');
  perform public.rejeter_facture(v_f, 'erreur', 'Une phrase inventée', null, 'acceptee', v_qui);
  c := pg_temp.ca('EX14');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-14 : facture rejetée : ses achats sortent');
  perform pg_temp.egal(pg_temp.lignes(c.id), '', 'CH-14 : facture rejetée : plus de ligne en vigueur');
  perform public.annuler_rejet_facture(v_f, 'Une phrase inventée', v_qui);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'CH-14 : rejet annulé : la facture est de nouveau acceptée');
  c := pg_temp.ca('EX14');
  perform pg_temp.egal(c.total_euros, 20.00, 'CH-14 : rejet annulé : ses achats reviennent');
  perform public.rouvrir_facture(v_f, 'Erreur de chantier inventée', v_qui);
  c := pg_temp.ca('EX14');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-14 : facture rouverte : ses achats sortent');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après rejet, annulation et réouverture, la vue de contrôle est vide');
  -- CH-47
  perform pg_temp.egal((pg_temp.ca('EX47')).etat, 'un_seul_achat', 'CH-47 : avant, un seul achat');
  perform public.rejeter_facture(pg_temp.fa('EX47', pg_temp.j(), 200), 'erreur', 'Une phrase inventée', null, 'acceptee', v_qui);
  c := pg_temp.ca('EX47');
  perform pg_temp.egal(c.id is not null, true, 'CH-47 : le carnet permanent reste');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-47 : état aucun_achat');
  perform pg_temp.egal(c.prix_reference, null::numeric, 'CH-47 : prix de référence vide');
  perform pg_temp.egal(c.origine_reference, 'aucun', 'CH-47 : origine = aucun');
  perform pg_temp.egal((select count(*) filter (where l.archive_le is null) || '/' || count(*) filter (where l.archive_le is not null)
                          from public.carnets_hausses_lignes l where l.carnet_id = c.id), '0/1', 'CH-47 : ses lignes sont archivées');
  perform pg_temp.egal((pg_temp.ca('EX47', -1)).etat, 'aucun_achat', 'CH-47 : le carnet de l''année d''avant reste aussi');
end $$;

-- ------------------------------------------------------------------ CH-15 : refusée ou « à valider » ; CH-29 : retours, avoirs, montant nul ; CH-18 : date future
select pg_temp.un('A', r, pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', r, pg_temp.j(), 2, 220), pg_temp.art('A', r) from unnest(array['EX15', 'EX29', 'EX18', 'EX27', 'EX28', 'EX48']) r;
select pg_temp.un('A', 'EX28B', pg_temp.jd(-1, 3, 1), 1, 100), pg_temp.un('A', 'EX28B', pg_temp.jd(-1, 6, 1), 10, 1100), pg_temp.art('A', 'EX28B');
do $$
declare v_photo text; v_f uuid; v_qui text := current_setting('app.utilisateur');
begin
  -- CH-15
  v_photo := pg_temp.temoin('CH-15', 'EX15', 20.00);
  perform pg_temp.attente('A', 'EX15-AV', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX15', 'Article EX15', 3, 390)));
  perform pg_temp.egal(pg_temp.photo('EX15'), v_photo, 'CH-15 : une facture « à valider » n''entre dans aucun carnet');
  v_f := pg_temp.attente('A', 'EX15-REF', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX15', 'Article EX15', 4, 600)));
  perform public.decider_facture(v_f, 'refuser', null, null, 'Motif de refus inventé', null, v_qui);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'refusee', 'CH-15 : la facture est refusée');
  perform pg_temp.egal(pg_temp.photo('EX15'), v_photo, 'CH-15 : une facture refusée n''entre dans aucun carnet');
  -- CH-29
  v_photo := pg_temp.temoin('CH-29', 'EX29', 20.00);
  perform pg_temp.achat('A', 'EX29-RETOUR', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX29', 'Article EX29', -1, -110), pg_temp.lg('AUTRE29', 'Autre article', 5, 500)));
  perform pg_temp.egal(pg_temp.photo('EX29'), v_photo, 'CH-29 : un retour (quantité négative) n''entre dans aucun carnet');
  v_f := pg_temp.attente('A', 'EX29-AVOIR', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX29', 'Article EX29', 1, 110)), 'avoir');
  perform pg_temp.accepter('A', v_f);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'CH-29 : l''avoir est accepté');
  perform pg_temp.egal(pg_temp.photo('EX29'), v_photo, 'CH-29 : un document « avoir » n''entre dans aucun carnet');
  perform pg_temp.achat('A', 'EX29-NUL', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX29', 'Article EX29', 1, 0), pg_temp.lg('AUTRE29', 'Autre article', 1, 10)));
  perform pg_temp.egal(pg_temp.photo('EX29'), v_photo, 'CH-29 : une ligne à montant nul n''entre dans aucun carnet');
  -- CH-18
  v_photo := pg_temp.temoin('CH-18', 'EX18', 20.00);
  v_f := pg_temp.un('A', 'EX18', pg_temp.j() + 30, 1, 150);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'CH-18 : la facture datée dans le futur est acceptée');
  perform pg_temp.egal(pg_temp.photo('EX18'), v_photo, 'CH-18 : une facture datée dans le futur est absente des carnets');
  perform public.corriger_champ(v_f, 'date_facture', pg_temp.j()::text);
  perform pg_temp.egal((pg_temp.ca('EX18')).total_euros, 70.00, 'CH-18 : sa date corrigée en date passée : elle entre (20 + 50 €)');
end $$;

-- ------------------------------------------------------------------ CH-27 : articles internes ; CH-28 : hausse acceptée, prix d'une ligne accepté, période ; CH-48 : un scan de plus
do $$
declare v_photo text; v_ref uuid; v_qui text := current_setting('app.utilisateur'); v_f uuid; v_avant text; v_role text := current_user;
begin
  -- CH-27
  v_photo := pg_temp.temoin('CH-27', 'EX27', 20.00);
  v_ref := public.creer_article_reference('Article interne inventé 137', 'u', v_qui);
  perform public.valider_rapprochement(pg_temp.id('EX27'), v_ref, 1, v_qui);
  perform pg_temp.egal(pg_temp.photo('EX27'), v_photo, 'CH-27 : rapprocher ne change aucun carnet');
  perform public.changer_unite_reference(v_ref, 'kg', v_qui);
  perform pg_temp.egal(pg_temp.photo('EX27'), v_photo, 'CH-27 : changer l''unité de l''article interne ne change aucun carnet');
  perform public.dissocier_rapprochement(pg_temp.id('EX27'), v_qui);
  perform pg_temp.egal(pg_temp.photo('EX27'), v_photo, 'CH-27 : sortir l''article de son article interne ne change aucun carnet');
  perform public.valider_rapprochement(pg_temp.id('EX27'), v_ref, 1, v_qui);
  perform public.defaire_groupe(v_ref, array[pg_temp.id('EX27')], v_qui);
  perform pg_temp.egal(pg_temp.photo('EX27'), v_photo, 'CH-27 : défaire le groupe ne change aucun carnet');
  -- CH-28
  v_photo := pg_temp.temoin('CH-28', 'EX28', 20.00);
  perform pg_temp.negocier('EX28', 'acceptee');
  perform pg_temp.egal(pg_temp.photo('EX28'), v_photo, 'CH-28 : accepter une hausse ne change aucun carnet');
  -- (le prix d'une ligne s'accepte quand elle dépasse un prix négocié : un second témoin, EX28B, avec un prix obtenu de 105 € puis un achat à 110 €)
  perform pg_temp.negocier('EX28B');
  perform public.noter_resultat_decision(pg_temp.id('D/EX28B'), 'obtenu', 105, pg_temp.j() + 180, null, v_qui);
  v_f := pg_temp.attente('A', 'EX28B-AV', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX28B', 'Article EX28B', 2, 220)));
  perform pg_temp.egal((pg_temp.ca('EX28B', -1)).total_euros, 100.00, 'CH-28 témoin : le carnet A-1 de EX28B existe et vaut 100 €');
  v_avant := pg_temp.photo('EX28B');
  perform public.accepter_prix_ligne(pg_temp.lig(v_f), 110, v_qui);
  perform pg_temp.egal(pg_temp.photo('EX28B'), v_avant, 'CH-28 : accepter le prix d''une ligne ne change aucun carnet');
  perform pg_temp.regler_periode('espace-a', 12);
  perform pg_temp.regler_periode('espace-a', 24);
  perform pg_temp.egal(pg_temp.photo('EX28'), v_photo, 'CH-28 : régler la période des Achats ne change aucun carnet');
  -- CH-48 : un nouveau scan de la même facture acceptée, par n8n.
  v_photo := pg_temp.temoin('CH-48', 'EX48', 20.00);
  v_f := pg_temp.fa('EX48', pg_temp.j(), 220);
  select string_agg(v::text, '|' order by v.ligne_id) into v_avant from public.v_td_prix_lignes v where v.facture_id = v_f;
  perform pg_temp.robot('n8n');
  insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, fichier_path, extraction)
  select v_f, 'Fournisseur inventé A', i.numero_normalise, pg_temp.j() - 3, 999, 0, 999, 'facture', 'f/' || gen_random_uuid() || '.pdf',
         jsonb_build_object('numero', i.numero_normalise, 'fournisseur', jsonb_build_object('siren', (select txt from p137 where nom = 'espace-a/FO_A')))
    from public.factures_identite i where i.id = v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform pg_temp.egal((select count(*)::int from public.factures_scans s where s.facture_id = v_f), 2, 'CH-48 : le scan de plus est bien rangé');
  perform pg_temp.egal((select string_agg(v::text, '|' order by v.ligne_id) from public.v_td_prix_lignes v where v.facture_id = v_f), v_avant, 'CH-48 : les achats lus ne changent pas');
  perform pg_temp.egal(pg_temp.photo('EX48'), v_photo, 'CH-48 : un scan de plus sur une facture acceptée ne change aucun carnet');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : la vue de contrôle est toujours vide');
end $$;

-- ------------------------------------------------------------------ CH-16 : facture « test », fournisseur « essai » ; CH-49 : fournisseur renommé
select pg_temp.four('T', 'Fournisseur inventé T', '7137012');
select pg_temp.four('R', 'Fournisseur inventé R', '7137013');
select pg_temp.un('T', 'EX16', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('T', 'EX16', pg_temp.j(), 2, 220), pg_temp.art('T', 'EX16');
select pg_temp.un('R', 'EX49', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('R', 'EX49', pg_temp.j(), 2, 220), pg_temp.art('R', 'EX49');
do $$
declare c public.carnets_hausses; v_photo text; v_f uuid := pg_temp.fa('EX16', pg_temp.j(), 220); v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.egal((pg_temp.ca('EX16')).total_euros, 20.00, 'CH-16 : avant, 20 €');
  perform public.marquer_test_facture(v_f, true, v_qui);
  perform pg_temp.egal((pg_temp.ca('EX16')).etat, 'aucun_achat', 'CH-16 : facture marquée « test » : ses achats sortent');
  perform public.marquer_test_facture(v_f, false, v_qui);
  perform pg_temp.egal((pg_temp.ca('EX16')).total_euros, 20.00, 'CH-16 : démarquée : ils reviennent');
  perform public.modifier_fournisseur(pg_temp.id('FO_T'), '{"essai": true}', v_qui);
  c := pg_temp.ca('EX16');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-16 : fournisseur passé « essai » : ses achats sortent');
  perform pg_temp.egal(c.prix_reference, null::numeric, 'CH-16 : fournisseur « essai » : plus de prix de référence');
  -- CH-49
  v_photo := pg_temp.temoin('CH-49', 'EX49', 20.00);
  perform public.modifier_fournisseur(pg_temp.id('FO_R'), '{"nom": "Fournisseur inventé R renommé"}', v_qui);
  perform pg_temp.egal((select nom from public.fournisseurs where id = pg_temp.id('FO_R')), 'Fournisseur inventé R renommé', 'CH-49 : le fournisseur est renommé');
  perform pg_temp.egal(pg_temp.photo('EX49'), v_photo, 'CH-49 : renommé sans toucher à « TEST » : aucun carnet refait (refait_le identique)');
  perform public.modifier_fournisseur(pg_temp.id('FO_R'), '{"nom": "TEST fournisseur inventé R"}', v_qui);
  perform pg_temp.egal((pg_temp.ca('EX49')).etat, 'aucun_achat', 'CH-49 : renommé « TEST… » : ses achats sortent');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après « test », « essai » et « TEST », la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CH-19, CH-54 : négociation arrêtée ; CH-36 : décision archivée ; CH-38, CH-39, CH-40 : réglages
select pg_temp.un('A', r, pg_temp.jd(-1, 3, 1), 1, 100), pg_temp.un('A', r, pg_temp.jd(-1, 6, 1), 10, 1100), pg_temp.art('A', r), pg_temp.negocier(r) from unnest(array['EX19', 'EX36']) r;
select pg_temp.un('A', 'EX38', pg_temp.jd(-1, 6, 1), 10, 500), pg_temp.un('A', 'EX38', pg_temp.jd(-1, 9, 1), 10, 550), pg_temp.art('A', 'EX38'), pg_temp.negocier('EX38');
select pg_temp.un('A', 'EX40', pg_temp.jd(-1, 3, 1), 1, 100), pg_temp.art('A', 'EX40');
select pg_temp.un('A', 'EX40', pg_temp.jd(-1, 6, 1), 10, 1100);
select pg_temp.un('A', 'EX40', pg_temp.jd(-1, 6, 1), 5, 560);
select pg_temp.negocier('EX40');
select pg_temp.un('A', 'EX40T', pg_temp.jd(-1, 5, 5), 10, 90.10), pg_temp.un('A', 'EX40T', pg_temp.jd(-1, 6, 12), 60, 558.00), pg_temp.un('A', 'EX40T', pg_temp.jd(-1, 9, 18), 120, 1116.00),
       pg_temp.art('A', 'EX40T'), pg_temp.negocier('EX40T');
do $$
declare c public.carnets_hausses; v_qui text := current_setting('app.utilisateur'); v_r jsonb; v_photo text; v_achats jsonb; v_d uuid; v_arch timestamptz;
begin
  -- CH-19
  perform pg_temp.regler('EX19', null, pg_temp.jd(-1, 6, 1));
  perform pg_temp.egal((pg_temp.cn('EX19')).total_euros, 100.00, 'CH-19 : avant le résultat, 100 €');
  perform pg_temp.egal((pg_temp.cn('EX19')).date_arret, null::date, 'CH-19 : avant le résultat, pas de date d''arrêt');
  perform public.noter_resultat_decision(pg_temp.id('D/EX19'), 'obtenu', 105, null, null, v_qui);
  c := pg_temp.cn('EX19');
  perform pg_temp.egal(c.date_arret, pg_temp.j(), 'CH-19 : le carnet s''arrête le jour du résultat (T2)');
  perform pg_temp.egal(c.total_euros, 100.00, 'CH-19 : total inchangé');
  -- (a) la règle sur le calcul : un achat daté après la date d'arrêt n'entre pas.
  v_achats := public.carnets_achats_article(pg_temp.id('EX19'));
  perform pg_temp.egal((public.carnets_calculer(v_achats, 'negociation', pg_temp.jd(-1, 3, 1), null, 100, 'tape', null) #>> '{entete,nb_achats}')::int, 2, 'CH-19 a : sans date d''arrêt, deux achats');
  perform pg_temp.egal((public.carnets_calculer(v_achats, 'negociation', pg_temp.jd(-1, 3, 1), pg_temp.jd(-1, 5, 31), 100, 'tape', null) #>> '{entete,nb_achats}')::int, 1,
                       'CH-19 a : un achat daté après la date d''arrêt n''entre pas');
  -- (b) le résultat remplacé : date d'arrêt et total identiques.
  perform public.noter_resultat_decision(pg_temp.id('D/EX19'), 'obtenu', 105, null, 'Note changée', v_qui);
  perform pg_temp.egal((select count(*)::int from public.resultats_decisions r where r.decision_id = pg_temp.id('D/EX19')), 2, 'CH-19 b : le résultat a bien été remplacé');
  perform pg_temp.egal((pg_temp.cn('EX19')).date_arret, c.date_arret, 'CH-19 b : résultat remplacé : même date d''arrêt');
  perform pg_temp.egal((pg_temp.cn('EX19')).total_euros, c.total_euros, 'CH-19 b : résultat remplacé : même total');
  -- CH-54 : un nouveau réglage est permis, le carnet reste arrêté.
  v_r := pg_temp.regler('EX19', null, pg_temp.jd(-1, 6, 1), 95);
  c := pg_temp.cn('EX19');
  perform pg_temp.egal(c.total_euros, 150.00, 'CH-54 : nouveau réglage après le résultat : permis (1 100 − 10 × 95)');
  perform pg_temp.egal(c.date_arret, pg_temp.j(), 'CH-54 : le carnet reste arrêté à sa date d''arrêt');

  -- CH-36 (T7)
  perform pg_temp.regler('EX36', null, pg_temp.jd(-1, 6, 1));
  c := pg_temp.cn('EX36');
  perform pg_temp.egal(c.total_euros, 100.00, 'CH-36 : avant, le carnet de négociation vaut 100 €');
  perform pg_temp.negocier('EX36', 'acceptee');
  perform pg_temp.egal((pg_temp.cn('EX36')).id is null, true, 'CH-36 : décision archivée : plus de carnet de négociation en vigueur');
  select k.archive_le into v_arch from public.carnets_hausses k where k.id = c.id;
  perform pg_temp.egal(v_arch is not null, true, 'CH-36 : le carnet est archivé');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses_lignes l where l.carnet_id = c.id and l.archive_le is distinct from v_arch), 0,
                       'CH-36 : ses lignes sont archivées au même instant');
  v_photo := pg_temp.photo('EX36', 'negociation');
  perform public.corriger_ligne(pg_temp.lig(pg_temp.fa('EX36', pg_temp.jd(-1, 6, 1), 1100)), 'ligne_montant_ht', '1200');
  perform pg_temp.egal(pg_temp.photo('EX36', 'negociation'), v_photo, 'CH-36 : une correction ensuite ne refait plus le carnet archivé');
  perform pg_temp.egal((pg_temp.ca('EX36', -1)).total_euros, 200.00, 'CH-36 : les carnets permanents, eux, suivent la correction');

  -- CH-38
  perform pg_temp.regler('EX38', null, pg_temp.jd(-1, 1, 1));
  c := pg_temp.cn('EX38');
  perform pg_temp.egal(c.etat, 'sans_prix', 'CH-38 : date avant tout achat, sans prix tapé : état sans_prix');
  perform pg_temp.egal(c.total_euros, null::numeric, 'CH-38 : sans prix : total vide');
  perform pg_temp.regler('EX38', null, pg_temp.jd(-1, 1, 1), 45);
  c := pg_temp.cn('EX38');
  perform pg_temp.egal(c.etat, 'calcule', 'CH-38 : puis prix tapé : état calculé');
  perform pg_temp.egal(c.total_euros, 150.00, 'CH-38 : 50 + 100 €');

  -- CH-39 : les refus.
  v_d := pg_temp.id('D/EX38');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', gen_random_uuid(), pg_temp.jd(-1, 6, 1), v_qui)),
                       'decision_introuvable', 'CH-39 : décision inconnue');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', pg_temp.id('D/EX28'), pg_temp.jd(-1, 6, 1), v_qui)),
                       'decision_introuvable', 'CH-39 : une décision qui n''est pas « à négocier »');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', v_d, pg_temp.j() + 1, v_qui)),
                       'aucun_achat_depuis', 'CH-39 : aucun achat depuis la date');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', v_d, pg_temp.jd(-1, 6, 1), '  ')),
                       'qui_obligatoire', 'CH-39 : sans personne');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', v_d, pg_temp.jd(-1, 6, 1), 'n8n')),
                       'qui_obligatoire', 'CH-39 : un robot n''est pas une personne');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, 0, null, %L)', v_d, pg_temp.jd(-1, 6, 1), v_qui)),
                       'prix_invalide', 'CH-39 : prix nul');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, -3, null, %L)', v_d, pg_temp.jd(-1, 6, 1), v_qui)),
                       'prix_invalide', 'CH-39 : prix négatif');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, %L, null, null, null, %L)', v_d, pg_temp.fa('EX35', pg_temp.j(), 300), v_qui)),
                       'facture_sans_cet_article', 'CH-39 : une facture qui ne porte pas l''article');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, %L, %L, null, null, %L)', v_d, pg_temp.fa('EX38', pg_temp.jd(-1, 6, 1), 500),
                                                 pg_temp.jd(-1, 9, 1), v_qui)),
                       'date_facture_differente', 'CH-39 : une date après la facture confirmée');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', v_d, pg_temp.jd(-1, 6, 1), v_qui)),
                       'voie_refusee', 'CH-39 : la voie d''un robot est refusée');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal((pg_temp.cn('EX38')).total_euros, 150.00, 'CH-39 : aucun refus n''a touché le carnet');

  -- CH-40 : la facture confirmée par la personne ; sinon la première facture à partir de la date.
  v_r := pg_temp.regler('EX40', pg_temp.fa('EX40', pg_temp.jd(-1, 6, 1), 560), pg_temp.jd(-1, 6, 1));
  perform pg_temp.egal((v_r ->> 'facture_id')::uuid, pg_temp.fa('EX40', pg_temp.jd(-1, 6, 1), 560), 'CH-40 : la facture confirmée (la seconde du jour) est reliée');
  perform pg_temp.egal(v_r ->> 'facture_reliee_par', 'personne', 'CH-40 : reliée par la personne');
  perform pg_temp.egal((select facture_id from public.v_carnets_negociations where decision_id = pg_temp.id('D/EX40')), pg_temp.fa('EX40', pg_temp.jd(-1, 6, 1), 560),
                       'CH-40 : la vue des négociations rend la facture reliée');
  perform pg_temp.egal((pg_temp.cn('EX40')).total_euros, 160.00, 'CH-40 : total 100 + 60 €');
  v_r := pg_temp.regler('EX40', null, pg_temp.jd(-1, 6, 1));
  perform pg_temp.egal((v_r ->> 'facture_id')::uuid, pg_temp.fa('EX40', pg_temp.jd(-1, 6, 1), 1100), 'CH-40 : date tapée sans facture : la première facture à partir de la date');
  perform pg_temp.egal(v_r ->> 'facture_reliee_par', 'date', 'CH-40 : reliée par la date');
  -- Règle T5 (tranchée le 21/12) : la facture choisie est au même prix que la précédente : date suggérée = la première facture au-dessus du dernier prix plus bas.
  v_r := pg_temp.regler('EX40T', pg_temp.fa('EX40T', pg_temp.jd(-1, 9, 18), 1116.00), null);
  c := pg_temp.cn('EX40T');
  perform pg_temp.egal((v_r ->> 'date_reference')::date, pg_temp.jd(-1, 6, 12), 'CH-40 (T5) : 9,01 le 05/05, 9,30 le 12/06, 9,30 le 18/09 choisie : date de référence 12/06');
  perform pg_temp.egal(c.prix_reference, 9.01, 'CH-40 (T5) : prix de référence 9,01 € (le dernier prix plus bas)');
  perform pg_temp.egal(c.total_euros, 52.20, 'CH-40 (T5) : 60 × 0,29 + 120 × 0,29 = 52,20 €');
  perform pg_temp.egal(v_r ->> 'facture_reliee_par', 'personne', 'CH-40 (T5) : la facture choisie reste reliée');
  perform pg_temp.egal(public.carnets_suggestion_negociation(public.carnets_achats_article(pg_temp.id('EX40T')), pg_temp.fa('EX40T', pg_temp.jd(-1, 9, 18), 1116.00)) ->> 'prix_reference',
                       '9.0100', 'CH-40 (T5) : la suggestion seule rend le prix 9,01 €');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : après les réglages, la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CH-20, CH-44, CH-45 : les vues par fournisseur et par mois
select pg_temp.four('P', 'Fournisseur inventé P', '7137014');
select pg_temp.four('S1', 'Fournisseur inventé S1', '7137015');
select pg_temp.four('S2', 'Fournisseur inventé S2', '7137016');
select pg_temp.un('P', 'A20', pg_temp.jd(-1, 3, 3), 1, 10), pg_temp.un('P', 'B20', pg_temp.jd(-1, 3, 3), 1, 10);
select pg_temp.un('P', 'A20', pg_temp.j(), 19, 190), pg_temp.un('P', 'B20', pg_temp.j(), 2, 22);
select pg_temp.un('P', 'A20', pg_temp.j(), 10, 110), pg_temp.un('P', 'B20', pg_temp.j(), 6, 78), pg_temp.art('P', 'A20'), pg_temp.art('P', 'B20');
select pg_temp.un('S1', 'C20', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('S1', 'C20', pg_temp.j(), 3, 321), pg_temp.art('S1', 'C20');
select pg_temp.un('S2', 'D20', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('S2', 'D20', pg_temp.j(), 5, 530), pg_temp.un('S2', 'E20', pg_temp.jd(0, 1, 1), 1, 100);
select pg_temp.un('S2', 'E20', pg_temp.j(), 10, 1040), pg_temp.art('S2', 'D20'), pg_temp.art('S2', 'E20');
do $$
declare v record;
begin
  -- CH-20
  perform pg_temp.egal((pg_temp.ca('A20')).pourcentage, 10.00, 'CH-20 : article A : +10 %');
  perform pg_temp.egal((pg_temp.ca('A20')).depense_ht, 300.00, 'CH-20 : article A : 300 € dépensés');
  perform pg_temp.egal((pg_temp.ca('B20')).pourcentage, 30.00, 'CH-20 : article B : +30 %');
  perform pg_temp.egal((pg_temp.ca('B20')).depense_ht, 100.00, 'CH-20 : article B : 100 € dépensés');
  select * into v from public.v_carnets_hausses_fournisseurs f where f.fournisseur_id = pg_temp.id('FO_P') and f.date_depart = pg_temp.jd(0, 1, 1);
  perform pg_temp.egal(v.pourcentage, 15.00, 'CH-20 : pourcentage du fournisseur pondéré par la dépense : 15,00');
  perform pg_temp.egal(v.total_euros, 30.00, 'CH-20 : total du fournisseur 10 + 20 €');
  perform pg_temp.egal(v.nb_articles_calcules, 2, 'CH-20 : deux articles calculés');
  select * into v from public.v_carnets_hausses_fournisseurs f where f.fournisseur_id = pg_temp.id('FO_S1') and f.date_depart = pg_temp.jd(0, 1, 1);
  perform pg_temp.egal(v.pourcentage, 7.00, 'CH-20 : un seul article : son pourcentage exact');
  select * into v from public.v_carnets_hausses_fournisseurs f where f.fournisseur_id = pg_temp.id('FO_S2') and f.date_depart = pg_temp.jd(0, 1, 1);
  perform pg_temp.egal((pg_temp.ca('E20')).etat, 'premier_achat', 'CH-20 : le second article est un premier achat');
  perform pg_temp.egal(v.total_euros, 70.00, 'CH-20 : le total additionne les carnets calculés ET premier achat (30 + 40 €)');
  perform pg_temp.egal(v.nb_articles_calcules, 2, 'CH-20 : les deux comptent comme calculés');
  -- CH-44 : la somme des mois = le total, pour chaque fournisseur et chaque date.
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_fournisseurs f
                         where f.total_euros is distinct from (select sum(m.total_euros) from public.v_carnets_hausses_mois m
                                                                where m.fournisseur_id = f.fournisseur_id and m.date_depart = f.date_depart)), 0,
                       'CH-44 : la somme des mois d''un fournisseur et d''une date = son total');
  perform pg_temp.egal((select count(*) >= 2 from public.v_carnets_hausses_mois m where m.fournisseur_id = pg_temp.id('FO_A') and m.date_depart = pg_temp.jd(-1, 1, 1)), true,
                       'CH-44 : le fournisseur A a plusieurs mois depuis le 1er janvier A-1');
  -- CH-45
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_fournisseurs f
                         where f.nb_articles_sans_calcul <> (select count(*) from public.v_carnets_hausses c where c.fournisseur_id = f.fournisseur_id and c.sorte = 'annuel'
                                                               and c.date_depart = f.date_depart and c.etat in ('un_seul_achat', 'aucun_achat', 'sans_prix', 'hors_unite'))), 0,
                       'CH-45 : nb_articles_sans_calcul compte les articles un_seul_achat, aucun_achat, sans_prix, hors_unite');
  perform pg_temp.egal((select string_agg(distinct c.etat, ',' order by c.etat) from public.v_carnets_hausses c
                         where c.fournisseur_id = pg_temp.id('FO_A') and c.sorte = 'annuel' and c.date_depart = pg_temp.jd(0, 1, 1) and c.etat not in ('calcule', 'premier_achat')),
                       'aucun_achat,hors_unite,un_seul_achat', 'CH-45 : le fournisseur A a les trois états sans calcul des carnets permanents');
  perform pg_temp.egal((select f.nb_articles_sans_calcul >= 3 from public.v_carnets_hausses_fournisseurs f where f.fournisseur_id = pg_temp.id('FO_A') and f.date_depart = pg_temp.jd(0, 1, 1)),
                       true, 'CH-45 : et ils sont comptés');
end $$;

-- ------------------------------------------------------------------ CH-25 : aucune écriture directe (porte, propriétaire) ; aucune suppression
do $$
declare v_role text; v_c uuid := (pg_temp.ca('EX8')).id; v_n uuid := (select id from public.negociations_references where archive_le is null order by cree_le limit 1);
begin
  foreach v_role in array array['porte', 'proprietaire'] loop
    if v_role = 'proprietaire' then reset role; end if;
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.carnets_hausses (article_fournisseur_id, sorte, date_depart, etat) values (%L, ''annuel'', date ''2001-01-01'', ''aucun_achat'')',
                                                 pg_temp.id('EX8'))), 'carnet_hors_fonction', 'CH-25 : ' || v_role || ' n''ajoute pas un carnet en direct');
    perform pg_temp.egal(pg_temp.detail_de(format('update public.carnets_hausses set total_euros = 1 where id = %L', v_c)), 'carnet_hors_fonction',
                         'CH-25 : ' || v_role || ' ne modifie pas un carnet en direct');
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.carnets_hausses_lignes (carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, compte) '
      || 'select carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, compte from public.carnets_hausses_lignes where carnet_id = %L limit 1', v_c)),
                         'carnet_hors_fonction', 'CH-25 : ' || v_role || ' n''ajoute pas une ligne de carnet en direct');
    perform pg_temp.egal(pg_temp.detail_de(format('update public.carnets_hausses_lignes set archive_le = now() where carnet_id = %L', v_c)), 'carnet_hors_fonction',
                         'CH-25 : ' || v_role || ' n''archive pas une ligne de carnet en direct');
    -- (la porte n'a même pas le droit de colonne : « permission denied » ; le propriétaire est arrêté par le cadenas)
    perform pg_temp.egal(pg_temp.detail_de(format('update public.negociations_references set prix_tape = 1 where id = %L', v_n)) like case v_role when 'porte' then 'sqlstate:42501:%' else 'reference_par_fonction' end,
                         true, 'CH-25 : ' || v_role || ' ne modifie pas un réglage de négociation');
    perform pg_temp.egal(pg_temp.detail_de(format('update public.negociations_references set archive_le = now() where id = %L', v_n)), 'reference_par_fonction',
                         'CH-25 : ' || v_role || ' n''archive pas un réglage en direct');
    perform pg_temp.egal(pg_temp.detail_de(format('insert into public.negociations_references (decision_id, date_reference, facture_reliee_par, decide_par) '
      || 'select decision_id, date_reference, facture_reliee_par, decide_par from public.negociations_references where id = %L', v_n)), 'reference_par_fonction',
                         'CH-25 : ' || v_role || ' n''ajoute pas un réglage en direct');
    perform pg_temp.egal(pg_temp.detail_de(format('delete from public.carnets_hausses where id = %L', v_c)) <> 'ok', true, 'CH-25 : ' || v_role || ' ne supprime pas un carnet');
    perform pg_temp.egal(pg_temp.detail_de(format('delete from public.carnets_hausses_lignes where carnet_id = %L', v_c)) <> 'ok', true, 'CH-25 : ' || v_role || ' ne supprime pas une ligne de carnet');
    perform pg_temp.egal(pg_temp.detail_de(format('delete from public.negociations_references where id = %L', v_n)) <> 'ok', true, 'CH-25 : ' || v_role || ' ne supprime pas un réglage');
  end loop;
  set role porte;
  perform pg_temp.egal((pg_temp.ca('EX8')).total_euros, 30.00, 'CH-25 : le carnet n''a pas bougé');
end $$;

-- ------------------------------------------------------------------ CH-23 : un carnet abîmé à la main (sous le drapeau) apparaît dans la vue de contrôle ; CH-17 : le passage du jour
do $$
declare v_c uuid := (pg_temp.ca('EX8')).id; v_vieux uuid := (pg_temp.ca('EX8', -1)).id; v_r jsonb; v_avant text;
begin
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : avant, la vue de contrôle est vide');
  -- total : le total d'un carnet ne vaut plus la somme de ses lignes.
  perform set_config('app.carnets_rangement', '1', true);
  update public.carnets_hausses set total_euros = 999 where id = v_c;
  perform set_config('app.carnets_rangement', '', true);
  perform pg_temp.egal((select string_agg(sens || ':' || carnet_id, ',') from public.v_carnets_hausses_ecarts), 'total:' || v_c, 'CH-23 : un total abîmé apparaît (sens total)');
  perform pg_temp.egal(public.refaire_carnets_article(pg_temp.id('EX8')), 'refait', 'CH-23 : refaire l''article le répare');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : réparé');
  -- manque : une ligne du plus ancien carnet retirée.
  perform set_config('app.carnets_rangement', '1', true);
  update public.carnets_hausses_lignes set archive_le = now() where carnet_id = v_vieux and archive_le is null and date_achat = pg_temp.j();
  perform set_config('app.carnets_rangement', '', true);
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts where sens = 'manque' and article_fournisseur_id = pg_temp.id('EX8')), 1, 'CH-23 : un achat retiré apparaît (sens manque)');
  -- en_trop : une ligne qui n'est pas un achat de l'article.
  perform set_config('app.carnets_rangement', '1', true);
  insert into public.carnets_hausses_lignes (carnet_id, ligne_id, facture_id, date_achat, facture_arrivee_le, quantite, montant_ht, prix_paye, compte, raison)
  select v_vieux, l.ligne_id, l.facture_id, l.date_achat, l.facture_arrivee_le, l.quantite, l.montant_ht, l.prix_paye, false, 'autre_unite'
    from public.carnets_hausses_lignes l where l.carnet_id = (pg_temp.ca('EX9', -1)).id and l.archive_le is null limit 1;
  perform set_config('app.carnets_rangement', '', true);
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts where sens = 'en_trop' and article_fournisseur_id = pg_temp.id('EX8')), 1, 'CH-23 : une ligne en trop apparaît (sens en_trop)');
  -- CH-17 : le passage du jour répare, puis n'écrit plus rien.
  v_r := public.carnets_passage_du_jour();
  perform pg_temp.egal((v_r ->> 'refaits')::int, 1, 'CH-17 : le passage du jour refait l''article abîmé');
  perform pg_temp.egal((v_r ->> 'restants')::int, 0, 'CH-17 : rien ne reste à faire');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-17 : après le passage du jour, la vue de contrôle est vide');
  perform pg_temp.egal((pg_temp.ca('EX8')).total_euros, 30.00, 'CH-17 : le carnet réparé retrouve son total');
  v_avant := pg_temp.rangees();
  v_r := public.carnets_passage_du_jour();
  perform pg_temp.egal(v_r, '{"traites": 0, "refaits": 0, "restants": 0}'::jsonb, 'CH-17 : tout est à jour : le passage du jour ne traite rien');
  perform pg_temp.egal(pg_temp.rangees(), v_avant, 'CH-17 : et il n''écrit rien (rejouable)');
  -- CH-17 (T3) : chaque article qui a un achat a un carnet permanent pour chaque 1er janvier, de min(année de son premier achat, A-1) à A.
  perform pg_temp.egal((select count(*)::int
                          from (select v.article_fournisseur_id as a, least(min(extract(year from v.date_prix))::int, pg_temp.an(-1)) as y0
                                  from public.v_td_prix_lignes v where v.article_fournisseur_id is not null group by 1) s
                          cross join lateral generate_series(s.y0, pg_temp.an()) y
                         where not exists (select 1 from public.carnets_hausses c where c.article_fournisseur_id = s.a and c.sorte = 'annuel' and c.archive_le is null
                                              and c.date_depart = make_date(y::int, 1, 1))), 0, 'CH-17 : aucun carnet permanent ne manque');
  perform pg_temp.egal((select count(*) > 30 from (select distinct v.article_fournisseur_id from public.v_td_prix_lignes v where v.article_fournisseur_id is not null) s), true,
                       'CH-17 : (le jeu a plus de 30 articles achetés)');
end $$;

-- ------------------------------------------------------------------ CH-26 : les rôles ; la lecture IA écrit ses lignes ; les robots n'ont aucun droit neuf
-- arrivee_lue(numéro, date, TTC, lignes) : une facture qui ARRIVE par Courrier (scan rangé par la porte), LUE par la lecture IA (rôle robot_lecture : scan de lecture et lignes).
create or replace function pg_temp.lire(p_scan uuid, p_num text, p_date date, p_ttc numeric, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur', true); v_par text := current_setting('app.par_ou', true); v_f uuid; v_ht numeric;
  v_siren text := (select txt from p137 where nom = current_setting('app.espace_id') || '/FO_A');
begin
  select coalesce(sum((x ->> 'montant_ht')::numeric), 0) into v_ht from jsonb_array_elements(p_lignes) x;
  perform set_config('app.utilisateur', 'robot:lecture', false);
  perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', s.id || '/1', s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur inventé A', p_num, p_date, v_ht, p_ttc - v_ht, p_ttc, 'facture',
         jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', v_siren))
    from public.factures_scans s where s.id = p_scan returning facture_id into v_f;
  perform public.remplacer_lignes_facture(v_f, p_lignes, 'robot:lecture', null);
  execute format('set role %I', v_role);
  perform set_config('app.utilisateur', coalesce(v_qui, ''), false);
  perform set_config('app.par_ou', coalesce(v_par, ''), false);
  return v_f;
end $$;
create or replace function pg_temp.arrivee_lue(p_num text, p_date date, p_ttc numeric, p_lignes jsonb) returns uuid language plpgsql as $$
declare v_ref text := gen_random_uuid() || '/' || gen_random_uuid(); v_s uuid; v_f uuid;
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('courriel:courrier', v_ref, 'courrier/' || v_ref, v_ref, 'lecture non branchée')
    returning id, public.factures_scans.facture_id into v_s, v_f;
  perform pg_temp.lire(v_s, p_num, p_date, p_ttc, p_lignes);
  return pg_temp.garder(p_num, v_f);
end $$;
grant execute on function pg_temp.lire(uuid, text, date, numeric, jsonb), pg_temp.arrivee_lue(text, date, numeric, jsonb) to public;

select pg_temp.un('A', 'EX26', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.art('A', 'EX26');
do $$
declare v_f uuid; v_role text; v_objet text; v_sig text; v_qui text := current_setting('app.utilisateur'); v_res text; v_photo text;
begin
  -- La lecture IA écrit le scan et les lignes d'une facture « à valider » sans erreur ; la porte l'accepte ; le carnet suit.
  v_photo := pg_temp.photo('EX26');
  v_f := pg_temp.arrivee_lue('EX26-IA', pg_temp.j(), 264, jsonb_build_array(pg_temp.lg('EX26', 'Article EX26', 2, 220)));
  perform pg_temp.egal((select count(*)::int from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null), 1, 'CH-26 : la lecture IA a écrit sa ligne sans erreur');
  perform pg_temp.egal(pg_temp.photo('EX26'), v_photo, 'CH-26 : facture « à valider » : aucun carnet ne bouge');
  perform pg_temp.accepter('A', v_f);
  perform pg_temp.egal((pg_temp.ca('EX26')).total_euros, 20.00, 'CH-26 : acceptée par la porte : le carnet suit');
  -- Les robots et les indicateurs n'ont AUCUN droit sur les tables, vues et fonctions neuves.
  foreach v_role in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    foreach v_objet in array array['carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'v_carnets_hausses', 'v_carnets_hausses_fournisseurs',
                                   'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_carnets_hausses_ecarts'] loop
      perform pg_temp.egal(has_table_privilege(v_role, 'public.' || v_objet, 'SELECT') or has_table_privilege(v_role, 'public.' || v_objet, 'INSERT')
                           or has_table_privilege(v_role, 'public.' || v_objet, 'UPDATE') or has_table_privilege(v_role, 'public.' || v_objet, 'DELETE'), false,
                           'CH-26 : ' || v_role || ' n''a aucun droit sur ' || v_objet);
    end loop;
    for v_sig in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace
                  and (p.proname like 'carnets\_%' or p.proname in ('refaire_carnets_article', 'regler_reference_negociation', 'negociations_references_garde')) loop
      perform pg_temp.egal(has_function_privilege(v_role, v_sig, 'execute'), false, 'CH-26 : ' || v_role || ' n''exécute pas ' || v_sig);
    end loop;
  end loop;
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
                         and (p.proname like 'carnets\_%' or p.proname in ('refaire_carnets_article', 'regler_reference_negociation', 'negociations_references_garde'))), 31,
                       'CH-26 : les 28 fonctions de 137 sont là, les deux de 162 et celle de 173');
  perform pg_temp.egal(has_function_privilege('porte', 'public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid)', 'execute'), true, 'CH-26 : la porte règle une négociation');
  perform pg_temp.egal(has_function_privilege('porte', 'public.carnets_refaire_tout()', 'execute'), false, 'CH-26 : la porte ne refait pas tout');
  perform pg_temp.egal(has_function_privilege('porte', 'public.carnets_reprendre(integer, integer)', 'execute'), false, 'CH-26 : la porte ne lance pas la reprise');
  perform pg_temp.egal(has_table_privilege('porte', 'public.carnets_hausses', 'DELETE') or has_table_privilege('porte', 'public.carnets_hausses_lignes', 'DELETE')
                       or has_table_privilege('porte', 'public.negociations_references', 'DELETE'), false, 'CH-26 : la porte ne supprime rien');
end $$;
-- Même si un rejeu de 007 redonnait « exécuter » à un robot, la fonction refuse elle-même sa voie.
reset role;
grant execute on function public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid), public.facture_main_voie_permise(), public.facture_main_appelant_robot() to robot_reflets;   -- ce que ferait un rejeu de 007
select set_config('app.par_ou', 'n8n', false);
set role robot_reflets;
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', pg_temp.id('D/EX38'), pg_temp.jd(-1, 6, 1), 'achats-marqa@exemple.test')),
                    'voie_refusee', 'CH-26 : n8n, même avec le droit d''exécuter, est refusé par la fonction');
reset role;
revoke all on function public.regler_reference_negociation(uuid, uuid, date, numeric, text, text, uuid), public.facture_main_voie_permise(), public.facture_main_appelant_robot() from robot_reflets;
select set_config('app.par_ou', 'ecran', false);
-- La lecture IA et le SIREN d'une facture ACCEPTÉE (question du brief) : le résultat est écrit ici.
select set_config('app.utilisateur', 'robot:lecture', false);
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
select pg_temp.detail_de(format('update public.factures_identite set fournisseur_siren = %L where id = %L', pg_temp.siren('7137019'), pg_temp.id('EX26-IA'))) as siren_facture_acceptee \gset
reset role;
select pg_temp.egal(:'siren_facture_acceptee'::text, 'facture_decidee_figee'::text, 'CH-26 : la lecture IA ne peut pas changer le SIREN d''une facture acceptée (cadenas de la fiche : facture_decidee_figee)');
select set_config('app.par_ou', 'ecran', false);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.egal(pg_temp.ecarts(), 0, 'CH-26 : après les gestes des robots, la vue de contrôle est vide');
-- n8n et l'ANCIENNE voie des décisions (023 : ouverte dans une base neuve, fermée par fermer_voie_n8n() en production) : si n8n accepte lui-même une facture, son
-- écriture passe SANS erreur (aucun droit neuf), les carnets ne suivent pas tout de suite, la vue de contrôle le montre, et le passage du jour (porte) répare.
do $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_r jsonb;
begin
  v_f := pg_temp.attente('A', 'EX26-N8N', pg_temp.j(), jsonb_build_array(pg_temp.lg('EX26', 'Article EX26', 1, 115)));
  perform pg_temp.robot('n8n');
  update public.factures set statut = 'acceptee', etablissement_id = pg_temp.id('AG_A'), chantier_id = pg_temp.id('CH'), decide_par = v_qui, decide_par_id = gen_random_uuid() where id = v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'CH-26 : n8n (ancienne voie) accepte une facture sans erreur');
  perform pg_temp.egal((pg_temp.ca('EX26')).total_euros, 20.00, 'CH-26 : sous un rôle de robot, le carnet n''est pas refait tout de suite');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts where sens = 'manque' and facture_id = v_f), 1, 'CH-26 : la vue de contrôle montre l''achat qui manque');
  v_r := public.carnets_passage_du_jour();
  perform pg_temp.egal((v_r ->> 'refaits')::int, 1, 'CH-26 : le passage du jour (porte) refait l''article');
  perform pg_temp.egal((pg_temp.ca('EX26')).total_euros, 35.00, 'CH-26 : le carnet suit (20 + 15 €)');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-26 : la vue de contrôle est de nouveau vide');
end $$;
-- 198 : la porte modifie aussi lignes_facture_lues (la colonne archive_le seule, pour « Ce sont deux factures différentes » ; le test 198 joue ce geste avec les carnets).
-- Relevé au catalogue : qui peut écrire les tables déclencheuses (épinglé : un rôle de plus qui écrit une de ces tables fait échouer ce test, pour qu'on regarde ses droits).
-- TOUS les rôles de la base sont regardés (aucune liste de noms) ; seuls sont écartés les rôles du système (pg_…), les superutilisateurs et le propriétaire de la table,
-- qui peuvent tout par nature. Un rôle NOUVEAU qui écrit une de ces tables sans être dans la liste des robots apparaît donc ici.
select pg_temp.egal((select string_agg(x.ligne, ' | ' order by x.ligne) from (
  select c.relname || ' : ' || string_agg(r.rolname || case when has_table_privilege(r.rolname, c.oid, 'INSERT') then ' ajoute' else '' end
         || case when has_any_column_privilege(r.rolname, c.oid, 'UPDATE') then ' modifie' else '' end, ', ' order by r.rolname) as ligne
    from pg_class c cross join pg_roles r
   where c.relnamespace = 'public'::regnamespace and c.relname in ('factures_decisions', 'lignes_facture_lues', 'lignes_facture_corrigees', 'factures_corrections', 'lignes_facture_articles',
         'factures_identite', 'fournisseurs', 'resultats_decisions', 'decisions_hausses')
     and r.rolname not like 'pg\_%' and not r.rolsuper and r.oid <> c.relowner and not pg_has_role(r.oid, c.relowner, 'USAGE')
     and (has_table_privilege(r.rolname, c.oid, 'INSERT') or has_any_column_privilege(r.rolname, c.oid, 'UPDATE'))
   group by c.relname) x),
  'decisions_hausses : porte ajoute modifie | factures_corrections : porte ajoute modifie, robot_reflets ajoute modifie | factures_decisions : porte ajoute modifie, robot_reflets ajoute modifie | '
  || 'factures_identite : porte ajoute modifie, robot_lecture modifie, robot_reflets ajoute modifie | fournisseurs : porte ajoute modifie, robot_reflets ajoute modifie | '
  || 'lignes_facture_articles : porte ajoute modifie, robot_lecture modifie, robot_reflets ajoute modifie | lignes_facture_corrigees : porte ajoute modifie | '
  || 'lignes_facture_lues : porte modifie, robot_lecture modifie, robot_reflets ajoute modifie | resultats_decisions : porte ajoute modifie'::text, 'CH-26 : le relevé des rôles qui écrivent les tables déclencheuses');

-- ------------------------------------------------------------------ CH-41, CH-42, CH-43 : facture saisie à la main, « Oui, c'est la même facture », écart saisie / PDF
-- L'espace A lit ses factures lui-même (le « Oui » le demande). M = la saisie à la main ; R = la facture reçue avec son PDF, lue par la lecture IA.
-- Depuis 191 (base allumée) la saisie compte au plus tard au « Oui » ; son PDF est lu ensuite : lignes posées une fois (rôle de lecture), liens d'articles par la passe de la routine.
select public.regler_lecture_factures_moteur('notre_code', 'achats-marqa@exemple.test');
select pg_temp.un('A', 'EX41', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.art('A', 'EX41');
do $$
declare v_m uuid; v_r uuid; v_j jsonb; v_scan uuid; v_qui text := current_setting('app.utilisateur'); v_par text := current_setting('app.par_ou'); v_siren text; c public.carnets_hausses;
begin
  v_m := (public.factures_saisir_main(pg_temp.id('FO_A'), 264, pg_temp.j() - 2, null, null) ->> 'facture_id')::uuid;
  perform pg_temp.garder('EX41-M', v_m);
  -- 196 : la base ne fait plus compter une saisie toute seule ; le serveur le fait quand les contrôles passent. Ce geste joue son rôle : une facture plus ancienne
  -- de même montant pose d'abord la question (« Non, ce sont deux factures »), puis la saisie compte, AVANT que la facture reçue de cet essai n'arrive.
  for v_scan in select p.autre_id from public.v_factures_meme_possible p where p.manuelle_id = v_m loop
    perform public.factures_refuser_meme(v_m, v_scan);
  end loop;
  perform pg_temp.egal((public.factures_compter(v_m, (select e.id from public.etablissements_fournisseur e where e.fournisseur_id = pg_temp.id('FO_A') order by e.id limit 1), v_qui) ->> 'comptee')::boolean, true, 'CH-41 : la saisie compte dès son enregistrement');
  v_r := pg_temp.arrivee_lue('EX41-R', pg_temp.j() - 1, 264, jsonb_build_array(pg_temp.lg('EX41', 'Article EX41', 2, 220)));
  perform pg_temp.accepter('A', v_r);
  perform pg_temp.egal((pg_temp.ca('EX41')).total_euros, 20.00, 'CH-41 : la facture reçue, acceptée, est dans le carnet (20 €)');
  -- CH-41 : « Oui, c'est la même facture » : la facture reçue est rejetée « Doublon » : ses achats sortent ; la saisie compte.
  v_j := public.factures_confirmer_meme(v_m, v_r);
  perform pg_temp.egal((v_j ->> 'ok')::boolean, true, 'CH-41 : le « Oui » passe');
  perform pg_temp.egal(public.statut_de_facture(v_r) <> 'acceptee', true, 'CH-41 : la facture reçue n''est plus acceptée');
  perform pg_temp.egal(public.statut_de_facture(v_m)::text, 'acceptee', 'CH-41 : la saisie compte');
  c := pg_temp.ca('EX41');
  perform pg_temp.egal(c.etat, 'aucun_achat', 'CH-41 : doublon confirmé : les achats de la facture reçue sortent');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-41 : la vue de contrôle est vide');
  -- La saisie a reçu le PDF : la routine le lit (le scan, puis les lignes par saisie_main_poser_lignes).
  select s.id into v_scan from public.factures_scans s where s.facture_id = v_m and s.source_nom = 'courriel:courrier' order by s.cree_le desc limit 1;
  perform pg_temp.egal(v_scan is not null, true, 'CH-41 : la saisie a reçu le fichier de la facture arrivée');
  select txt into v_siren from p137 where nom = current_setting('app.espace_id') || '/FO_A';
  perform set_config('app.utilisateur', 'robot:lecture', false); perform set_config('app.par_ou', 'robot:lecture', false);
  set role robot_lecture;
  insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  select 'lecture:courrier', s.id || '/1', s.facture_id, s.fichier_path, s.piece_jointe, 'Fournisseur inventé A', 'EX41-R', pg_temp.j() - 1, 220, 44, 264, 'facture',
         jsonb_build_object('numero', 'EX41-R', 'fournisseur', jsonb_build_object('siren', v_siren))
    from public.factures_scans s where s.id = v_scan;
  perform pg_temp.egal(public.saisie_main_poser_lignes(v_m, jsonb_build_array(pg_temp.lg('EX41', 'Article EX41', 2, 220)), 'robot:lecture'), 1, 'CH-42 : sa ligne est posée');
  set role porte;
  perform pg_temp.egal((pg_temp.ca('EX41')).etat, 'aucun_achat', 'CH-42 : ligne posée mais pas encore reliée à son article : rien dans le carnet');
  perform set_config('app.utilisateur', 'robot:routine', false); perform set_config('app.par_ou', 'robot:routine', false);
  v_j := public.relier_lignes_saisies_main(50);
  perform pg_temp.egal(v_j, '{"factures": 1, "erreurs": 0}'::jsonb, 'CH-42 : la passe de la routine la relie');
  perform set_config('app.utilisateur', v_qui, false); perform set_config('app.par_ou', v_par, false);
  c := pg_temp.ca('EX41');
  perform pg_temp.egal(c.total_euros, 20.00, 'CH-42 : la facture saisie à la main, qui compte, entre dans les carnets (20 €)');
  perform pg_temp.egal((select l.facture_id from public.carnets_hausses_lignes l where l.carnet_id = c.id and l.archive_le is null), v_m, 'CH-41 : c''est la facture gardée qui est dans le carnet');
  -- CH-43 : l'écart saisie / PDF sur la date (saisie : avant-hier ; PDF : hier). Le carnet suit la valeur gardée.
  perform pg_temp.egal((select l.date_achat from public.carnets_hausses_lignes l where l.carnet_id = c.id and l.archive_le is null), pg_temp.j() - 2, 'CH-43 : avant, le carnet porte la date saisie');
  perform pg_temp.egal((select count(*)::int from public.v_factures_saisie_ecarts e where e.facture_id = v_m and e.champ = 'date_facture'), 1, 'CH-43 : l''écart de date est proposé');
  v_j := public.factures_trancher_ecart_saisie(v_m, 'date_facture', 'pdf');
  perform pg_temp.egal((select l.date_achat from public.carnets_hausses_lignes l where l.carnet_id = (pg_temp.ca('EX41')).id and l.archive_le is null), pg_temp.j() - 1,
                       'CH-43 : « prendre la valeur du PDF » : le carnet suit la date du PDF');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-43 : la vue de contrôle est vide');
end $$;

-- ------------------------------------------------------------------ CH-30 : isolement entre espaces
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.chantier();
select pg_temp.four('B', 'Fournisseur inventé B', '7137017');
select pg_temp.un('B', 'EXB', pg_temp.jd(-1, 3, 1), 1, 100), pg_temp.un('B', 'EXB', pg_temp.jd(-1, 6, 1), 10, 1100), pg_temp.un('B', 'EXB', pg_temp.j(), 2, 230), pg_temp.art('B', 'EXB'), pg_temp.negocier('EXB');
select pg_temp.regler('EXB', null, pg_temp.jd(-1, 6, 1));
do $$
declare v_art uuid := pg_temp.id('EXB'); v_four uuid := pg_temp.id('FO_B'); v_role text; v_objet text;
begin
  perform pg_temp.egal((pg_temp.cn('EXB')).total_euros, 130.00, 'CH-30 : l''espace B a son carnet de négociation (100 + 30 €)');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses), 3, 'CH-30 : l''espace B voit ses 3 carnets (deux permanents, une négociation), et seulement eux');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-30 : la vue de contrôle de l''espace B est vide');
  perform pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses where article_fournisseur_id = v_art), 0, 'CH-30 : depuis A, aucun carnet de B');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses_lignes l where l.espace_id <> 'espace-a'), 0, 'CH-30 : depuis A, aucune ligne de carnet de B');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.espace_id <> 'espace-a'), 0, 'CH-30 : depuis A, aucun carnet d''un autre espace');
  perform pg_temp.egal((select count(*)::int from public.negociations_references n where n.espace_id <> 'espace-a'), 0, 'CH-30 : depuis A, aucun réglage de B');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses where article_fournisseur_id = v_art), 0, 'CH-30 : v_carnets_hausses ne montre rien de B');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_fournisseurs where fournisseur_id = v_four), 0, 'CH-30 : v_carnets_hausses_fournisseurs ne montre rien de B');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_mois where fournisseur_id = v_four), 0, 'CH-30 : v_carnets_hausses_mois ne montre rien de B');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_negociations where article_fournisseur_id = v_art), 0, 'CH-30 : v_carnets_negociations ne montre rien de B');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts where article_fournisseur_id = v_art), 0, 'CH-30 : v_carnets_hausses_ecarts ne montre rien de B');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.refaire_carnets_article(%L)', v_art)) <> 'ok', true, 'CH-30 : refaire_carnets_article refuse un article d''un autre espace');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_reference_negociation(%L, null, %L, null, null, %L)', (select id from p137 where nom = 'espace-b/D/EXB'), pg_temp.jd(-1, 6, 1),
                                                 'achats-marqa@exemple.test')), 'decision_introuvable', 'CH-30 : depuis A, la négociation de B est introuvable');
  -- Les robots et les indicateurs ne lisent rien du tout (aucun droit).
  foreach v_role in array array['robot_reflets', 'indicateurs'] loop
    execute format('set role %I', v_role);
    foreach v_objet in array array['carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois',
                                   'v_carnets_negociations', 'v_carnets_hausses_ecarts'] loop
      perform pg_temp.egal(pg_temp.detail_de(format('select count(*) from public.%I', v_objet)) like 'sqlstate:42501:%', true, 'CH-30 : ' || v_role || ' ne lit pas ' || v_objet);
    end loop;
  end loop;
  set role porte;
end $$;

-- ------------------------------------------------------------------ CH-31 : le retour arrière ; CH-22 : comptages ; CH-24 : négociation d'avant la machine ; CH-32 : vitesse
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table avant31 as select pg_temp.rangees() as r;
begin;
set local lock_timeout = '5s';
\ir ../scripts/173-revenir.sql   -- 173 redéfinit une fonction de 137 : son retour arrière d'abord
\ir ../scripts/162-revenir.sql   -- 162 s'appuie sur 137 : son retour arrière d'abord
\ir ../scripts/137-revenir.sql
commit;
-- Rejouable : un second passage ne fait rien et ne casse rien.
begin;
set local lock_timeout = '5s';
\ir ../scripts/137-revenir.sql
commit;
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal((select count(*)::int from pg_trigger g where not g.tgisinternal and g.tgname like 'zz\_carnets\_%'), 0, 'CH-31 : plus aucun déclencheur sur les tables existantes');
  perform pg_temp.egal((select count(*)::int from pg_trigger g where not g.tgisinternal and g.tgname in ('ba_carnets_hausses_garde', 'ba_carnets_hausses_lignes_garde', 'ab_negociations_references_garde')), 0,
                       'CH-31 : plus de cadenas sur les tables neuves');
  perform pg_temp.egal((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and c.relname like 'v\_carnets\_%'), 0, 'CH-31 : plus aucune vue');
  perform pg_temp.egal((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
                         and (p.proname like 'carnets\_%' or p.proname in ('refaire_carnets_article', 'regler_reference_negociation', 'negociations_references_garde'))), 0,
                       'CH-31 : plus aucune fonction ni procédure de 137');
  perform pg_temp.egal(to_regclass('public.carnets_hausses') is not null and to_regclass('public.carnets_hausses_lignes') is not null and to_regclass('public.negociations_references') is not null,
                       true, 'CH-31 : les trois tables restent');
  perform pg_temp.egal((select count(*) || '/' || count(*) filter (where archive_le is not null) || '/' || coalesce(max(refait_le)::text, '-') from public.carnets_hausses)
      || ' ' || (select count(*) || '/' || count(*) filter (where archive_le is not null) from public.carnets_hausses_lignes)
      || ' ' || (select count(*) from public.negociations_references), (select r from avant31), 'CH-31 : leurs lignes restent, intactes');
  perform pg_temp.egal(has_table_privilege('porte', 'public.carnets_hausses', 'SELECT'), false, 'CH-31 : « à ne pas lire » : la porte ne lit plus les carnets jusqu''au rejeu de 137');
end $$;
-- Pendant que 137 n'est pas là : des achats et une négociation (aucun carnet ne se crée), le jeu de vitesse (200 factures de 30 lignes) et un espace de plus de 2 000 articles.
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select pg_temp.un('A', 'EX31', pg_temp.jd(-1, 3, 3), 1, 100), pg_temp.un('A', 'EX31', pg_temp.j(), 2, 220), pg_temp.art('A', 'EX31');
select pg_temp.un('A', 'EX24', pg_temp.jd(-1, 3, 1), 1, 100), pg_temp.un('A', 'EX24', pg_temp.jd(-1, 6, 1), 10, 1100), pg_temp.art('A', 'EX24'), pg_temp.negocier('EX24');
select pg_temp.four('V', 'Fournisseur inventé V', '7137018');
select count(pg_temp.achat('V', 'V-' || k, pg_temp.j() - (201 - k),
         (select jsonb_agg(pg_temp.lg('V' || lpad(i::text, 2, '0'), 'Article V' || lpad(i::text, 2, '0'), 1, 10 + k * 0.01)) from generate_series(1, 30) i))) as factures_de_vitesse
  from generate_series(1, 200) k;
select pg_temp.attente('V', 'V-201', pg_temp.j(), (select jsonb_agg(pg_temp.lg('V' || lpad(i::text, 2, '0'), 'Article V' || lpad(i::text, 2, '0'), 1, 13)) from generate_series(1, 30) i));
select pg_temp.entrer('espace-gros', 'achats-gros@exemple.test');
select pg_temp.chantier();
select pg_temp.four('G', 'Fournisseur inventé G', '7137020');
select pg_temp.achat('G', 'G-1', pg_temp.j(), (select jsonb_agg(pg_temp.lg('G' || i, 'Article G' || i, 1, 10)) from generate_series(1, 2001) i));
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
reset role;
analyze;   -- après un gros chargement, comme le fait le ramasse-miettes d'une vraie base (sans cela, les vues existantes lisent 8 000 lignes neuves avec un plan aveugle)
do $$
begin
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.article_fournisseur_id in (pg_temp.id('EX31'), pg_temp.id('EX24'))), 0,
                       'CH-31 : sans les déclencheurs, aucun carnet ne se crée (les carnets vieillissent)');
end $$;
-- CH-22 : les comptages de toutes les tables de données, AVANT la migration et la reprise.
select pg_temp.entrer('espace-a', 'migration');
create temp table c22 as select e as espace, (select pg_temp.compter() from pg_temp.entrer(e, 'migration')) as avant from unnest(array['espace-a', 'espace-b', 'espace-gros']) e;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc
\ir ../scripts/137-reprise.sql
do $$
declare r record;
begin
  for r in select * from c22 loop
    perform pg_temp.entrer(r.espace, 'migration');
    perform pg_temp.egal(pg_temp.changes(r.avant, pg_temp.compter()), '', 'CH-22 : ' || r.espace || ' : mêmes comptages avant et après la migration et la reprise (journal compris)');
    perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-31 : ' || r.espace || ' : après 137 puis la reprise, la vue de contrôle est vide');
  end loop;
  -- CH-21 : au-delà de 2 000 articles, tout refaire d'un coup est refusé (la reprise par lots vient de le faire, par lots de 200).
  perform pg_temp.entrer('espace-gros', 'migration');
  -- 146 : l'espace est écrit dans la condition (le compte de la séance peut passer outre la sécurité par ligne : mode normal du testeur).
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.espace_id = 'espace-gros'), 4002, 'CH-21 : la reprise par lots a fait les carnets des 2 001 articles');
  perform pg_temp.egal(pg_temp.detail_de('select public.carnets_refaire_tout()'), 'trop_d_articles', 'CH-21 : carnets_refaire_tout() refuse au-delà de 2 000 articles');
  perform pg_temp.entrer('espace-a', 'migration');
end $$;
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
do $$
declare v_t0 timestamptz; v_ms numeric; c public.carnets_hausses;
begin
  perform pg_temp.egal((pg_temp.ca('EX31')).total_euros, 20.00, 'CH-31 : la reprise a fait le carnet de l''article acheté pendant l''absence de 137');
  perform pg_temp.egal(has_table_privilege('porte', 'public.carnets_hausses', 'SELECT'), true, 'CH-31 : 137 rejouée rend la lecture à la porte');
  -- CH-24 : la négociation ouverte avant la machine n'a pas de carnet.
  perform pg_temp.egal((pg_temp.cn('EX24')).id is null, true, 'CH-24 : négociation d''avant la machine : aucun carnet créé par la reprise');
  perform pg_temp.egal((select etat from public.v_carnets_negociations where decision_id = pg_temp.id('D/EX24')), 'sans_carnet', 'CH-24 : la vue la rend sans_carnet');
  perform pg_temp.egal((select count(*)::int from public.negociations_references where decision_id = pg_temp.id('D/EX24')), 0, 'CH-24 : aucun réglage n''est inventé');
  perform pg_temp.egal((pg_temp.ca('EX24', -1)).total_euros, 100.00, 'CH-24 : ses carnets permanents, eux, existent');
  -- CH-32 : accepter une facture de 30 lignes sur 30 articles de 200 achats chacun.
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c2 join public.articles_fournisseur a on a.id = c2.article_fournisseur_id
                         where a.fournisseur_id = pg_temp.id('FO_V') and c2.archive_le is null and c2.nb_achats = 200 and c2.date_depart = pg_temp.jd(-1, 1, 1)), 30,
                       'CH-32 : 30 articles de 200 achats chacun');
  v_t0 := clock_timestamp();
  perform pg_temp.accepter('V', pg_temp.id('V-201'));
  v_ms := round(extract(epoch from clock_timestamp() - v_t0) * 1000);
  raise notice 'CH-32 : acceptation d''une facture de 30 lignes (30 articles de 200 achats) : % ms', v_ms;
  perform pg_temp.egal(v_ms < 5000, true, 'CH-32 : accepter une facture de 30 lignes prend moins de 5 s (mesuré : ' || v_ms || ' ms)');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c2 join public.articles_fournisseur a on a.id = c2.article_fournisseur_id
                         where a.fournisseur_id = pg_temp.id('FO_V') and c2.archive_le is null and c2.nb_achats = 201 and c2.date_depart = pg_temp.jd(-1, 1, 1)), 30,
                       'CH-32 : les 30 carnets ont pris le 201e achat');
  perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : à la fin, la vue de contrôle de l''espace A est vide');
end $$;

-- ------------------------------------------------------------------ CH-21 : la reprise est rejouable (aucune ligne ajoutée ni archivée au second passage)
reset role;
select pg_temp.entrer('espace-a', 'migration');
create temp table avant21 as select e as espace, (select pg_temp.rangees() from pg_temp.entrer(e, 'migration')) as r from unnest(array['espace-a', 'espace-b', 'espace-gros']) e;
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(public.carnets_refaire_tout(), 0, 'CH-21 : carnets_refaire_tout() : tout est déjà juste, rien n''est refait');
select pg_temp.egal(public.carnets_refaire_tout(), 0, 'CH-21 : carnets_refaire_tout() une seconde fois : rien non plus');
call public.carnets_reprendre(5);
call public.carnets_reprendre(5);
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir aides.inc
do $$
declare r record;
begin
  for r in select * from avant21 loop
    perform pg_temp.entrer(r.espace, 'migration');
    perform pg_temp.egal(pg_temp.rangees(), r.r, 'CH-21 : ' || r.espace || ' : la reprise rejouée (tout refaire deux fois, par lots de 5 deux fois, 137 rejouée) n''ajoute ni n''archive aucune ligne');
    perform pg_temp.egal(pg_temp.ecarts(), 0, 'CH-23 : ' || r.espace || ' : la vue de contrôle est vide à la fin');
  end loop;
end $$;

-- ------------------------------------------------------------------ Compléments de la relecture du 22/12/2026 : plancher de T3, pourcentage borné, date future gardée
-- T3-plancher : une facture mal datée (cent ans trop tôt) ne crée aucun carnet permanent avant le plancher ; la vue de contrôle la montre (date_trop_ancienne).
-- POURCENTAGE-borne : un prix de référence minuscule ne fait pas déborder le pourcentage et n'empêche pas d'accepter la facture.
-- Ces factures restent dans le jeu jusqu'à la fin (CH-23 bis les lit), avec une facture acceptée datée dans le futur (EX23F).
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
do $$
declare v_f uuid; v_r jsonb; v_avant text; v_c public.carnets_hausses;
begin
  perform pg_temp.egal(public.carnets_annee_plancher(), pg_temp.an(-10), 'T3-plancher : le plancher est l''année en cours moins 10');
  perform pg_temp.egal(public.carnets_premiere_annee(pg_temp.an(-100)), pg_temp.an(-10), 'T3-plancher : la première année ne descend jamais sous le plancher');
  perform pg_temp.egal(public.carnets_premiere_annee(pg_temp.an(-3)), pg_temp.an(-3), 'T3-plancher : au-dessus du plancher, T3 ne change pas');
  -- EXPL : un achat daté cent ans trop tôt, puis un achat d'aujourd'hui.
  perform pg_temp.un('A', 'EXPL', pg_temp.jd(-100, 3, 3), 1, 100);
  perform pg_temp.art('A', 'EXPL');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id('EXPL')), 0,
                       'T3-plancher : un seul achat, daté avant le plancher : aucun carnet n''est créé (sans le plancher : 101 carnets permanents)');
  perform pg_temp.un('A', 'EXPL', pg_temp.j(), 1, 110);
  perform pg_temp.egal((select string_agg(extract(year from c.date_depart)::int::text, ',' order by c.date_depart) from public.carnets_hausses c
                         where c.article_fournisseur_id = pg_temp.id('EXPL') and c.sorte = 'annuel' and c.archive_le is null),
                       pg_temp.an(-1) || ',' || pg_temp.an(), 'T3-plancher : avec un achat d''aujourd''hui : deux carnets permanents (A-1 et A), pas cent');
  perform pg_temp.egal((select string_agg(e.sens, ',') from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id = pg_temp.id('EXPL')), 'date_trop_ancienne',
                       'T3-plancher : la vue de contrôle montre l''achat mal daté, une fois, sous le sens date_trop_ancienne');
  perform pg_temp.egal((select e.date_achat from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id = pg_temp.id('EXPL')), pg_temp.jd(-100, 3, 3),
                       'T3-plancher : avec sa date');
  v_avant := pg_temp.rangees();
  v_r := public.carnets_passage_du_jour();
  perform pg_temp.egal(v_r, '{"traites": 0, "refaits": 0, "restants": 0}'::jsonb, 'T3-plancher : le passage du jour ne tourne pas en rond sur cet achat (rien à refaire : c''est la date qu''il faut corriger)');
  perform pg_temp.egal(pg_temp.rangees(), v_avant, 'T3-plancher : et il n''écrit rien');
  -- EXPB : un achat daté dans l'année du plancher : les carnets partent du plancher (11 carnets), sans signalement.
  perform pg_temp.un('A', 'EXPB', pg_temp.jd(-10, 6, 6), 1, 100);
  perform pg_temp.art('A', 'EXPB');
  perform pg_temp.egal((select count(*)::int from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id('EXPB') and c.sorte = 'annuel' and c.archive_le is null), 11,
                       'T3-plancher : un achat dans l''année du plancher : un carnet par 1er janvier depuis le plancher (11)');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts e where e.article_fournisseur_id = pg_temp.id('EXPB')), 0, 'T3-plancher : et aucun signalement');

  -- POURCENTAGE-borne : 100 000 unités pour 0,01 € (quantité mal lue), puis un achat normal à 100 €.
  perform pg_temp.egal(public.carnets_pourcentage(110, 100), 10.00, 'POURCENTAGE-borne : 100 € puis 110 € : 10,00 %');
  perform pg_temp.egal(public.carnets_pourcentage(1000100, 100), 1000000.00, 'POURCENTAGE-borne : 1 000 000 % exactement : encore rendu');
  perform pg_temp.egal(public.carnets_pourcentage(1000101, 100) is null, true, 'POURCENTAGE-borne : au-delà de 1 000 000 % : vide');
  perform pg_temp.egal(public.carnets_pourcentage(100, 0.0000001) is null, true, 'POURCENTAGE-borne : prix de référence minuscule : vide, sans erreur');
  perform pg_temp.egal(100 * (100 - 0.0000001) / 0.0000001 > 9999999999.99, true, 'POURCENTAGE-borne : (témoin : sans la borne, ce pourcentage déborde numeric(12,2))');
  perform pg_temp.un('A', 'EXPC', pg_temp.jd(-1, 3, 3), 100000, 0.01);
  perform pg_temp.art('A', 'EXPC');
  v_f := pg_temp.un('A', 'EXPC', pg_temp.j(), 1, 100);
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'POURCENTAGE-borne : la facture qui suit un prix de référence minuscule est acceptée (pas de carnet_non_refait)');
  v_c := pg_temp.ca('EXPC');
  perform pg_temp.egal(v_c.etat, 'calcule', 'POURCENTAGE-borne : son carnet est calculé');
  perform pg_temp.egal(v_c.total_euros, 100.00, 'POURCENTAGE-borne : son total est juste (100,00 €)');
  perform pg_temp.egal(v_c.pourcentage is null, true, 'POURCENTAGE-borne : son pourcentage est vide');
  perform pg_temp.egal(public.refaire_carnets_article(pg_temp.id('EXPC')), 'inchange', 'POURCENTAGE-borne : refait une seconde fois : inchangé');

  -- EX23F : une facture acceptée datée dans le futur, gardée jusqu'à la fin pour CH-23 bis (condition « pas de date future » de la lecture de repli).
  perform pg_temp.un('A', 'EX23F', pg_temp.jd(-1, 3, 3), 1, 100);
  perform pg_temp.art('A', 'EX23F');
  v_avant := pg_temp.photo('EX23F');
  v_f := pg_temp.garder('EX23F-FUTUR', pg_temp.un('A', 'EX23F', pg_temp.j() + 30, 1, 150));
  perform pg_temp.egal(public.statut_de_facture(v_f), 'acceptee', 'CH-23 bis : la facture datée dans le futur est acceptée');
  perform pg_temp.egal(pg_temp.photo('EX23F'), v_avant, 'CH-23 bis : elle n''entre dans aucun carnet');
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses_ecarts e where e.sens <> 'date_trop_ancienne'), 0,
                       'CH-23 : après ces compléments, la vue de contrôle ne montre que l''achat mal daté');
end $$;

-- ------------------------------------------------------------------ CH-23 bis : la lecture de repli (carnets_achats_article) = v_td_prix_lignes, sur tout le jeu d'essai
-- Le repli (calcul compliqué annoncé C3) recopie cinq conditions de v_td_prix_lignes (045) : ce test échoue le jour où la vue change sans lui.
do $$
declare r record; v_e text; v_n integer; v_lus integer;
begin
  foreach v_e in array array['espace-a', 'espace-b', 'espace-gros'] loop
    perform pg_temp.entrer(v_e, 'migration');
    create temp table repli137 on commit drop as
      select a.id as article_fournisseur_id, (x ->> 'ligne_id')::uuid as ligne_id, (x ->> 'facture_id')::uuid as facture_id, (x ->> 'date_achat')::date as date_achat,
             (x ->> 'quantite')::numeric as quantite, (x ->> 'montant_ht')::numeric as montant_ht, x ->> 'unite' as unite_normalisee
        from public.articles_fournisseur a cross join lateral jsonb_array_elements(public.carnets_achats_article(a.id)) x
       where a.espace_id = v_e;   -- 146 : l'espace écrit dans la condition (mode normal du testeur : le compte passe outre la sécurité par ligne)
    create temp table vue137 on commit drop as
      select v.article_fournisseur_id, v.ligne_id, v.facture_id, v.date_prix as date_achat, v.quantite, v.montant_ht, v.unite_normalisee
        from public.v_td_prix_lignes v where v.article_fournisseur_id is not null
         and exists (select 1 from public.articles_fournisseur a where a.id = v.article_fournisseur_id and a.espace_id = v_e);   -- 146 : idem
    select count(*) into v_lus from vue137;
    select count(*) into v_n from ((select * from repli137 except all select * from vue137) union all (select * from vue137 except all select * from repli137)) d;
    perform pg_temp.egal(v_lus > 0, true, 'CH-23 bis : ' || v_e || ' : la vue rend des achats (le test ne passe pas à vide)');
    perform pg_temp.egal(v_n, 0, 'CH-23 bis : ' || v_e || ' : la lecture de repli et v_td_prix_lignes rendent exactement les mêmes lignes (' || v_lus || ' achats)');
    if v_e = 'espace-a' then
      perform pg_temp.egal((select count(*)::int from public.factures f where f.id = pg_temp.id('EX23F-FUTUR') and f.statut = 'acceptee' and f.date_facture > pg_temp.j()), 1,
                           'CH-23 bis : le jeu contient bien une facture acceptée datée dans le futur (le test de la date future ne passe pas à vide)');
      perform pg_temp.egal((select count(*)::int from repli137 r2 where r2.facture_id = pg_temp.id('EX23F-FUTUR')), 0, 'CH-23 bis : la lecture de repli ne rend pas la facture datée dans le futur');
      perform pg_temp.egal((select count(*)::int from repli137 r2 where r2.article_fournisseur_id = pg_temp.id('EX23F')), 1, 'CH-23 bis : elle rend l''autre achat du même article');
    end if;
    drop table repli137; drop table vue137;
  end loop;
end $$;
