-- 173 : LE PRIX DE RÉFÉRENCE = LE PRIX NÉGOCIÉ, SINON LE PRIX AU 1er JANVIER DE L'ANNÉE PRÉCÉDENTE. Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (PN-n). « node outils/base/tester.js --seul 173 », et avec --comme-cloudsql.
-- PN-1 le prix au 1er janvier, de la liste jusqu'à l'avoir ; PN-2 un prix plus bas entre-temps ne compte pas ; PN-3 article nouveau ; PN-4 un seul 1er janvier : une vieille hausse jamais réglée est oubliée ;
-- PN-5 sous le prix du 1er janvier : pas une hausse ; PN-6 hausse acceptée ; PN-7 prix convenu ; PN-8 la main de la personne ; PN-9 la vue et la fonction disent pareil, et comme les carnets ;
-- PN-10 ce qui ne change pas (coûts, négociations d'avant) ; PN-11 droits, autre espace, rejeu, retour arrière ;
-- PN-12 négociation refusée ; PN-13 facture pas encore acceptée, bruit d'arrondi ; PN-14 une facture PLUS CHÈRE choisie à la main l'emporte sur le 1er janvier et sur le prix négocié.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p173 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p173 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p173 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p173 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p173 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p173 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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
create or replace function pg_temp.en(p_ref text) returns public.v_enjeux_hausses language sql as $$ select v.* from public.v_enjeux_hausses v where v.article_fournisseur_id = pg_temp.id(p_ref) $$;
create or replace function pg_temp.a_traiter(p_ref text) returns boolean language sql as $$ select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id(p_ref) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

-- prop(référence, facture, date) : la proposition ; ouvrir(référence) : la fenêtre, puis « Ouvrir » tel qu'affiché (facture et date, jamais le prix).
create or replace function pg_temp.prop(p_ref text, p_facture uuid default null, p_date date default null) returns jsonb language sql as $$ select public.suggerer_negociation(pg_temp.id(p_ref), p_facture, p_date) $$;
create or replace function pg_temp.dit(p jsonb) returns text language sql as $$
  select concat_ws('|', p ->> 'origine_reference', round((p ->> 'prix_reference')::numeric, 2), p ->> 'reference_date', p ->> 'date_reference', p ->> 'facture_date') $$;
create or replace function pg_temp.ouvrir(p_ref text) returns jsonb language plpgsql as $$
declare s jsonb := pg_temp.prop(p_ref); e record; r jsonb;
begin
  select v.date_dernier, v.prix_dernier into e from public.v_hausses_etat v where v.article_fournisseur_id = pg_temp.id(p_ref);
  r := public.ouvrir_negociation(pg_temp.id(p_ref), e.date_dernier, e.prix_dernier, null, null, (s ->> 'facture_id')::uuid, (s ->> 'date_reference')::date, null, null, current_setting('app.utilisateur'));
  perform pg_temp.garder('D/' || p_ref, (r ->> 'decision_id')::uuid);
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 4) || '|' || (r ->> 'total_euros'), round((s ->> 'prix_reference')::numeric, 4) || '|' || (s ->> 'total_euros'), p_ref || ' : ce qui est ouvert = ce qui est affiché');
  return r;
end $$;
-- av(référence) : « prix d'avant | sa date | à décider ».
create or replace function pg_temp.av(p_ref text) returns text language sql as $$
  select concat_ws('|', round(p.prix_avant, 2), p.date_avant, e.a_traiter::text) from public.v_hausses_passage p join public.v_hausses_etat e using (article_fournisseur_id) where p.article_fournisseur_id = pg_temp.id(p_ref) $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop execute format('grant execute on function %s to public', f.sig); end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7172011');
select pg_temp.un('A', 'JANVIER', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'JANVIER', pg_temp.jd(-1, 3, 1), 10, 1020), pg_temp.un('A', 'JANVIER', pg_temp.jd(-1, 9, 1), 10, 1040),
       pg_temp.un('A', 'JANVIER', pg_temp.j(), 10, 1040), pg_temp.art('A', 'JANVIER');
select pg_temp.un('A', 'ZIGZAG', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'ZIGZAG', pg_temp.jd(-1, 2, 1), 10, 960), pg_temp.un('A', 'ZIGZAG', pg_temp.jd(-1, 6, 1), 10, 1040), pg_temp.art('A', 'ZIGZAG');
select pg_temp.un('A', 'NEUF', pg_temp.jd(-1, 4, 1), 10, 1000), pg_temp.un('A', 'NEUF', pg_temp.jd(-1, 6, 1), 10, 1040), pg_temp.art('A', 'NEUF');
select pg_temp.un('A', 'VIEILLE', pg_temp.jd(-4, 5, 1), 10, 1000), pg_temp.un('A', 'VIEILLE', pg_temp.jd(-3, 5, 1), 10, 1040), pg_temp.un('A', 'VIEILLE', pg_temp.jd(-2, 5, 1), 10, 1040),
       pg_temp.un('A', 'VIEILLE', pg_temp.j() - 1, 10, 1040), pg_temp.art('A', 'VIEILLE');
select pg_temp.un('A', 'ENTAMEE', pg_temp.jd(-3, 5, 1), 10, 1000), pg_temp.un('A', 'ENTAMEE', pg_temp.jd(-2, 5, 1), 10, 1040), pg_temp.un('A', 'ENTAMEE', pg_temp.j() - 1, 10, 1030), pg_temp.art('A', 'ENTAMEE');
select pg_temp.un('A', 'ARRETEE', pg_temp.jd(-5, 5, 1), 10, 1000), pg_temp.un('A', 'ARRETEE', pg_temp.jd(-4, 5, 1), 10, 1040), pg_temp.art('A', 'ARRETEE');
select pg_temp.un('A', 'RESTE', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'RESTE', pg_temp.jd(-1, 1, 2), 10, 1040), pg_temp.un('A', 'RESTE', pg_temp.j() - 1, 10, 1040), pg_temp.art('A', 'RESTE');
select pg_temp.un('A', 'DESSOUS', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'DESSOUS', pg_temp.jd(-1, 3, 1), 10, 900), pg_temp.un('A', 'DESSOUS', pg_temp.jd(-1, 8, 1), 10, 950), pg_temp.art('A', 'DESSOUS');
select pg_temp.un('A', 'UNITE', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'UNITE', pg_temp.jd(-1, 3, 1), 10, 50, 'sac'), pg_temp.un('A', 'UNITE', pg_temp.jd(-1, 8, 1), 10, 60, 'sac'), pg_temp.art('A', 'UNITE');

do $$
declare e public.v_enjeux_hausses; s jsonb; r jsonb;
begin
  -- PN-1 : 100 € au 1er janvier de l'an dernier, puis 102 €, puis 104 €.
  perform pg_temp.egal(pg_temp.av('JANVIER'), '100.00|' || pg_temp.jd(-2, 12, 10) || '|true', 'PN-1 : la liste part du prix au 1er janvier (100 €), pas de 102 €');
  e := pg_temp.en('JANVIER');
  perform pg_temp.egal(e.prix_avant || '|' || e.origine_avant || '|' || (e.facture_avant_id = pg_temp.fa('JANVIER', pg_temp.jd(-2, 12, 10), 1000)) || '|' || (e.enjeu_an = 4 * e.quantite_12_mois), '100.0000|achat|true|true', 'PN-1 : l''enjeu par an part du même prix, facture citée');
  perform pg_temp.egal(pg_temp.dit(pg_temp.prop('JANVIER')), 'achat|100.00|' || pg_temp.jd(-2, 12, 10) || '|' || pg_temp.jd(-1, 3, 1) || '|' || pg_temp.jd(-1, 9, 1), 'PN-1 : la proposition : 100 €, à compter de la première hausse');
  r := pg_temp.ouvrir('JANVIER');
  perform pg_temp.egal((r ->> 'total_euros')::numeric, 100.00, 'PN-1 : avoir demandé = 10 × 2 + 10 × 4 + 10 × 4');
  perform pg_temp.egal((select n.reference_au || '|' || (n.prix_tape is null) from public.negociations_references n where n.decision_id = pg_temp.id('D/JANVIER') and n.archive_le is null), pg_temp.jd(-1, 1, 1) || '|true', 'PN-1 : la date du prix est gardée avec le réglage');
  -- PN-2
  perform pg_temp.egal(pg_temp.av('ZIGZAG'), '100.00|' || pg_temp.jd(-2, 12, 10) || '|true', 'PN-2 : 100 €, pas 96 €');
  r := pg_temp.ouvrir('ZIGZAG');
  perform pg_temp.egal(r ->> 'date_reference' || '|' || round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'total_euros'), pg_temp.jd(-1, 6, 1) || '|100.00|40.00', 'PN-2 : le prix ne suit pas la date (l''achat juste avant est à 96 €)');
  perform pg_temp.egal((pg_temp.cn('ZIGZAG')).reference_date, pg_temp.jd(-2, 12, 10), 'PN-2 : le carnet cite l''achat du prix de référence');
  -- Un événement (une nouvelle facture) refait le carnet : le prix de référence ne bouge pas.
  perform pg_temp.un('A', 'ZIGZAG', pg_temp.jd(-1, 7, 1), 10, 1040);
  perform pg_temp.egal((pg_temp.cn('ZIGZAG')).prix_reference || '|' || (pg_temp.cn('ZIGZAG')).total_euros, '100.0000|80.00', 'PN-2 : carnet refait, même prix de référence');
  -- PN-3
  perform pg_temp.egal(pg_temp.av('NEUF') || '|' || pg_temp.dit(pg_temp.prop('NEUF')), '100.00|' || pg_temp.jd(-1, 4, 1) || '|true|achat|100.00|' || pg_temp.jd(-1, 4, 1) || '|' || pg_temp.jd(-1, 6, 1) || '|' || pg_temp.jd(-1, 6, 1), 'PN-3 : article nouveau : son premier prix');
  -- PN-4
  perform pg_temp.egal((select concat_ws('|', h.en_hausse::text, h.a_traiter::text, coalesce(p.prix_avant::text, 'vide')) from public.v_hausses_etat h join public.v_hausses_passage p using (article_fournisseur_id)
                         where h.article_fournisseur_id = pg_temp.id('VIEILLE')), 'false|false|vide', 'PN-4 : déjà 104 € au 1er janvier de l''année précédente : hausse oubliée, même si l''article est encore acheté');
  perform pg_temp.egal(pg_temp.prop('VIEILLE') ->> 'cas', 'aucune_hausse', 'PN-4 : rien à négocier');
  perform pg_temp.egal(coalesce((pg_temp.en('VIEILLE')).enjeu_an, 0), 0::numeric, 'PN-4 : aucun enjeu');
  perform pg_temp.egal((select h.en_hausse || '|' || h.a_traiter from public.v_hausses_etat h where h.article_fournisseur_id = pg_temp.id('ENTAMEE')), 'false|false', 'PN-4 : 100, 104 puis 103 € : comparé à 104 €, jamais à 100 €');
  perform pg_temp.egal(pg_temp.av('RESTE'), '100.00|' || pg_temp.jd(-2, 12, 10) || '|true', 'PN-4 : montée juste après ce 1er janvier : toujours à décider');
  perform pg_temp.egal((select count(*) from public.v_hausses_etat v where v.article_fournisseur_id = pg_temp.id('ARRETEE'))::int, 0, 'PN-4 : article plus acheté : plus affiché');
  -- PN-5
  perform pg_temp.egal(pg_temp.av('DESSOUS') || '|' || (pg_temp.prop('DESSOUS') ->> 'cas'), '100.00|' || pg_temp.jd(-2, 12, 10) || '|false|aucune_hausse', 'PN-5 : 95 € sous les 100 € du 1er janvier : pas une hausse');
  perform pg_temp.egal((pg_temp.en('DESSOUS')).etat || '|' || (pg_temp.en('DESSOUS')).enjeu_an, case when pg_temp.jd(-1, 8, 1) >= (pg_temp.j() - interval '12 months')::date then 'pas_en_hausse|0.00' end, 'PN-5 : aucun enjeu') where (pg_temp.en('DESSOUS')).quantite_12_mois is not null;
  s := pg_temp.prop('DESSOUS', pg_temp.fa('DESSOUS', pg_temp.jd(-1, 8, 1), 950));
  perform pg_temp.egal(pg_temp.dit(s), 'achat|90.00|' || pg_temp.jd(-1, 3, 1) || '|' || pg_temp.jd(-1, 8, 1) || '|' || pg_temp.jd(-1, 8, 1), 'PN-5 : la personne choisit la facture elle-même : la suggestion d''avant');
  -- L'unité : le prix au sac ne se compare pas au prix à la palette.
  perform pg_temp.egal(pg_temp.av('UNITE'), '5.00|' || pg_temp.jd(-1, 3, 1) || '|true', 'PN-3 : une nouvelle unité a son propre premier prix');
end $$;

-- ------------------------------------------------------------------ PN-6 et PN-7 : les prix négociés
select pg_temp.un('A', 'ACCEPTE', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'ACCEPTE', pg_temp.jd(-1, 2, 1), 10, 1040), pg_temp.art('A', 'ACCEPTE'), pg_temp.negocier('ACCEPTE', 'acceptee');
select pg_temp.un('A', 'CONVENU', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'CONVENU', pg_temp.jd(-1, 2, 1), 10, 1040), pg_temp.art('A', 'CONVENU'), pg_temp.negocier('CONVENU');
select public.noter_resultat_decision(pg_temp.id('D/CONVENU'), 'obtenu', 98, null, null, current_setting('app.utilisateur'));
reset role;
alter table public.resultats_decisions disable trigger user;
update public.resultats_decisions set saisi_le = (pg_temp.jd(-1, 4, 1) + time '12:00') at time zone 'Europe/Paris' where decision_id = pg_temp.id('D/CONVENU');
alter table public.resultats_decisions enable trigger user;
set role porte;
select pg_temp.un('A', 'ACCEPTE', pg_temp.jd(-1, 5, 1), 10, 1040), pg_temp.un('A', 'CONVENU', pg_temp.jd(-1, 5, 1), 10, 980);
do $$ begin
  perform pg_temp.egal((select e.en_hausse || '|' || e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('ACCEPTE')), 'true|false', 'PN-6 : acceptée et respectée : réglée, sa pastille reste');
  perform pg_temp.egal(pg_temp.prop('ACCEPTE') ->> 'cas', 'aucune_hausse', 'PN-6 : rien à négocier au prix accepté');
  perform pg_temp.egal((select e.a_traiter from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('CONVENU')), false, 'PN-7 : prix convenu respecté');
end $$;
select pg_temp.un('A', 'ACCEPTE', pg_temp.jd(-1, 7, 1), 10, 1060), pg_temp.un('A', 'CONVENU', pg_temp.jd(-1, 7, 1), 10, 990), pg_temp.un('A', 'CONVENU', pg_temp.jd(-1, 8, 1), 10, 1000);
do $$
declare e public.v_enjeux_hausses; v_p uuid; v_d uuid; r jsonb;
begin
  perform pg_temp.egal(pg_temp.av('ACCEPTE'), '104.00|' || pg_temp.jd(-1, 2, 1) || '|true', 'PN-6 : 106 € : la référence est la hausse acceptée (104 €), pas les 100 € du 1er janvier');
  e := pg_temp.en('ACCEPTE');
  perform pg_temp.egal(e.prix_avant || '|' || e.origine_avant || '|' || (e.facture_avant_id = pg_temp.fa('ACCEPTE', pg_temp.jd(-1, 2, 1), 1040)), '104.0000|achat|true', 'PN-6 : la facture acceptée est citée');
  perform pg_temp.egal(pg_temp.dit(pg_temp.prop('ACCEPTE')), 'achat|104.00|' || pg_temp.jd(-1, 2, 1) || '|' || pg_temp.jd(-1, 7, 1) || '|' || pg_temp.jd(-1, 7, 1), 'PN-6 : la négociation aussi');
  perform pg_temp.egal((pg_temp.ouvrir('ACCEPTE') ->> 'total_euros')::numeric, 20.00, 'PN-6 : 10 × (106 − 104)');
  -- PN-7 : convenu 98 €, facturé 99 € puis 100 € : le prix du 1er janvier (100 €) ne cache plus la hausse.
  perform pg_temp.egal(pg_temp.av('CONVENU'), '98.00|' || pg_temp.jd(-1, 4, 1) || '|true', 'PN-7 : au-dessus du prix convenu : à décider, même au prix du 1er janvier');
  e := pg_temp.en('CONVENU');
  perform pg_temp.egal(e.prix_avant || '|' || e.origine_avant || '|' || (e.facture_avant_id is null), '98.0000|prix_obtenu|true', 'PN-7 : l''enjeu part du prix convenu');
  perform pg_temp.egal(pg_temp.prop('CONVENU') ->> 'origine_reference' || '|' || round((pg_temp.prop('CONVENU') ->> 'prix_reference')::numeric, 2) || '|' || (pg_temp.prop('CONVENU') ->> 'total_euros') || '|' || (pg_temp.prop('CONVENU') ->> 'date_reference'),
                       'prix_convenu|98.00|30.00|' || pg_temp.jd(-1, 7, 1), 'PN-7 : 10 × 1 + 10 × 2');
  perform pg_temp.ouvrir('CONVENU');
  -- PN-8 : la main de la personne. Une date après l'accord : le prix convenu reste ; une date avant : le prix suit la date ; un prix tapé gagne toujours.
  v_d := pg_temp.id('D/CONVENU');
  r := public.regler_reference_negociation(v_d, null, pg_temp.jd(-1, 8, 1), null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'total_euros'), '98.00|20.00', 'PN-8 : autre date après l''accord : prix convenu');
  r := public.regler_reference_negociation(v_d, pg_temp.fa('CONVENU', pg_temp.jd(-1, 2, 1), 1040), pg_temp.jd(-1, 1, 15), null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'origine_reference'), '100.00|achat', 'PN-8 : date avant l''accord : le prix suit la date');
  r := public.regler_reference_negociation(v_d, null, pg_temp.jd(-1, 7, 1), 95, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'origine_reference') || '|' || (r ->> 'total_euros'), '95.00|tape|90.00', 'PN-8 : prix tapé');
  r := public.regler_reference_negociation(pg_temp.id('D/ZIGZAG'), null, pg_temp.jd(-1, 7, 1), null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2)::text, '104.00', 'PN-8 : sans prix négocié, une date choisie à la main emmène le prix avec elle (Q9)');
end $$;

-- ------------------------------------------------------------------ PN-12 : négociation REFUSÉE (aucun prix négocié) ; PN-13 : facture pas encore acceptée, et bruit d'arrondi
select pg_temp.un('A', 'REFUSEE', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'REFUSEE', pg_temp.jd(-1, 2, 1), 10, 1040), pg_temp.art('A', 'REFUSEE'), pg_temp.negocier('REFUSEE');
select public.noter_resultat_decision(pg_temp.id('D/REFUSEE'), 'refuse', null, null, null, current_setting('app.utilisateur'));
select pg_temp.un('A', 'BRUIT', pg_temp.jd(-2, 12, 10), 7, 10), pg_temp.un('A', 'BRUIT', pg_temp.jd(-1, 2, 1), 3, 4.29), pg_temp.art('A', 'BRUIT');
reset role;
alter table public.resultats_decisions disable trigger user;
update public.resultats_decisions set saisi_le = (pg_temp.jd(-1, 4, 1) + time '12:00') at time zone 'Europe/Paris' where decision_id = pg_temp.id('D/REFUSEE');
alter table public.resultats_decisions enable trigger user;
set role porte;
select pg_temp.un('A', 'REFUSEE', pg_temp.jd(-1, 5, 1), 10, 1040), pg_temp.attente('A', 'ACCEPTE-att', pg_temp.j(), jsonb_build_array(pg_temp.lg('ACCEPTE', 'Article ACCEPTE', 10, 1100)));
select set_config('app.par_ou', 'robot:routine', false);
select public.relier_lignes_en_attente(50) is not null;
select set_config('app.par_ou', 'ecran', false);
do $$ declare s jsonb; begin
  perform pg_temp.egal((select p.prix_avant from public.v_hausses_passage p where p.article_fournisseur_id = pg_temp.id('REFUSEE')), 100::numeric, 'PN-12 : refusée : la référence reste le prix au 1er janvier');
  s := pg_temp.prop('REFUSEE');
  perform pg_temp.egal(round((s ->> 'prix_reference')::numeric, 2) || '|' || (s ->> 'date_reference') || '|' || (s ->> 'total_euros'), '100.00|' || pg_temp.jd(-1, 4, 2) || '|40.00',
                       'PN-12 : une nouvelle négociation ne recompte pas les achats de l''ancienne (date plancher), au même prix de référence');
  s := pg_temp.prop('ACCEPTE', pg_temp.id('ACCEPTE-att'));
  perform pg_temp.egal(round((s ->> 'prix_reference')::numeric, 2) || '|' || round((s ->> 'facture_prix')::numeric, 2), '106.00|110.00', 'PN-14 : facture plus chère choisie à la main (à valider) : le choix l''emporte sur le prix négocié (104 €)');
  perform pg_temp.egal((select e.en_hausse from public.v_hausses_etat e where e.article_fournisseur_id = pg_temp.id('BRUIT')), false, 'PN-13 : moins d''un centime d''écart : bruit d''arrondi, pas une hausse');
  perform pg_temp.egal(pg_temp.prop('BRUIT') ->> 'cas', 'aucune_hausse', 'PN-13 : ni dans la proposition');
end $$;

-- ------------------------------------------------------------------ PN-14 : une facture PLUS CHÈRE choisie à la main : le dernier prix plus bas avant elle, pas le prix de la règle
select pg_temp.un('A', 'REFUSEE', pg_temp.j() - 1, 10, 1040);
do $$
declare s jsonb; r jsonb; v_f uuid := pg_temp.fa('JANVIER', pg_temp.j(), 1040);
begin
  perform pg_temp.egal(round((pg_temp.prop('JANVIER') ->> 'prix_reference')::numeric, 2), 100.00, 'PN-14 : sans choix, la règle : 100 €');
  s := pg_temp.prop('JANVIER', v_f);
  perform pg_temp.egal(pg_temp.dit(s) || '|' || (s ->> 'total_euros'), 'achat|102.00|' || pg_temp.jd(-1, 3, 1) || '|' || pg_temp.jd(-1, 9, 1) || '|' || pg_temp.j() || '|40.00',
                       'PN-14 : 104 € choisie à la main, au-dessus des 100 € du 1er janvier : référence 102 €, avoir 10 × 2 + 10 × 2');
  r := pg_temp.regler('JANVIER', v_f, (s ->> 'date_reference')::date);
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'total_euros'), '102.00|40.00', 'PN-14 : enregistré = affiché');
  r := pg_temp.regler('JANVIER', v_f, null);
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2) || '|' || (r ->> 'date_reference'), '102.00|' || pg_temp.jd(-1, 9, 1), 'PN-14 : pareil quand la date n''est pas renvoyée');
  r := pg_temp.regler('JANVIER', v_f, (s ->> 'date_reference')::date, 101);
  perform pg_temp.egal(round((r ->> 'prix_reference')::numeric, 2), 101.00, 'PN-14 : un prix tapé gagne toujours');
  -- Après une négociation terminée : les anciens achats ne sont pas recomptés, et le dernier prix plus bas (100 €, avant la date plancher) est gardé.
  s := pg_temp.prop('REFUSEE', pg_temp.fa('REFUSEE', pg_temp.j() - 1, 1040));
  perform pg_temp.egal(round((s ->> 'prix_reference')::numeric, 2) || '|' || (s ->> 'date_reference') || '|' || (s ->> 'total_euros'), '100.00|' || pg_temp.jd(-1, 4, 2) || '|80.00', 'PN-14 : date plancher respectée, prix gardé');
end $$;

-- ------------------------------------------------------------------ PN-9 : la vue (tous les articles) et la fonction (un article) disent pareil, et comme les carnets, sur un jeu tiré au hasard
reset role;
\ir 165_banc.inc
set role porte;
select pg_temp.lot(s, 40, 8, 14) from generate_series(1, 2) s;
select pg_temp.rapprocher();
reset role;
select public.relier_lignes_en_attente(20000) is not null;
set role porte;
do $$
declare v_periode integer; v_n integer; v_faux text;
begin
  foreach v_periode in array array[24, 12] loop
    set local role none;
    perform pg_temp.regler_periode('espace-a', v_periode);
    set local role porte;
    with une as (   -- articles achetés dans UNE unité : la vue fait la moyenne du dernier jour toutes unités mêlées (comme 132), la fonction non
      select l.article_fournisseur_id as a from public.lignes_facture l where l.article_fournisseur_id is not null group by 1 having count(distinct coalesce(l.unite_normalisee, '')) = 1
    ), c as (
      select une.a, h.hausse_janvier, h.date_prix_janvier, e.en_hausse, public.prix_reference_article(une.a, public.carnets_achats_article(une.a)) as r
        from une join public.v_hausses_prix h on h.article_fournisseur_id = une.a join public.v_hausses_etat e on e.article_fournisseur_id = une.a
    )
    select count(*) filter (where c.en_hausse), string_agg(c.a || ' ' || (c.r ->> 'origine') || ' ' || coalesce(c.date_prix_janvier::text, '-') || ' ' || c.r::text, ' ; ') filter (where
             (c.r ->> 'origine' = 'janvier' and (c.hausse_janvier <> (c.r ->> 'en_hausse')::boolean or c.date_prix_janvier <> (c.r ->> 'date_reference')::date
                or round((c.r ->> 'prix')::numeric, 4) is distinct from (select k.prix_reference from public.carnets_hausses k where k.article_fournisseur_id = c.a and k.sorte = 'annuel' and k.archive_le is null and k.date_depart = (c.r ->> 'date_prix')::date)))
             or ((c.r ->> 'en_hausse')::boolean and not c.en_hausse))
      into v_n, v_faux from c;
    perform pg_temp.egal(v_faux, null::text, 'PN-9 : même prix au 1er janvier dans la vue, la fonction et le carnet, période ' || v_periode);
    perform pg_temp.egal(v_n >= 8, true, 'PN-9 (témoin) : des hausses dans le jeu (' || v_n || ')');
  end loop;
end $$;
do $$ declare t0 timestamptz := clock_timestamp(); v_n int; begin
  select count(*) into v_n from public.v_hausses_etat where a_traiter;
  perform pg_temp.egal(clock_timestamp() - t0 < interval '1 second', true, 'PN-9 : v_hausses_etat se lit en moins d''une seconde');
end $$;
-- Toute négociation proposée s'ouvre telle qu'affichée (facture et date renvoyées, sans le prix).
do $$ declare r record; v_n int := 0; begin
  for r in select e.article_fournisseur_id as a from public.v_hausses_etat e where e.a_traiter order by 1 loop
    continue when pg_temp.id('banc/' || r.a) is not null or public.suggerer_negociation(r.a) ->> 'cas' <> 'proposition';
    perform pg_temp.garder('banc/' || r.a, r.a);
    perform pg_temp.ouvrir('banc/' || r.a);
    v_n := v_n + 1;
  end loop;
  perform pg_temp.egal(v_n >= 5, true, 'PN-9 (témoin) : des négociations ouvertes (' || v_n || ')');
end $$;

-- ------------------------------------------------------------------ PN-10 et PN-11 : ce qui ne change pas ; droits, autre espace ; rejeu et retour arrière
do $$ declare r text; f text; begin
  foreach f in array array['prix_reference_article(uuid, jsonb, uuid)', 'carnets_calculer_prix_du(jsonb, date, date, uuid, date)', 'negociation_prix_regle(uuid, jsonb, uuid, date, date, jsonb)'] loop
    foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
      perform pg_temp.egal(has_function_privilege(r, 'public.' || f, 'execute'), false, 'PN-11 : ' || r || ' ' || f);
    end loop;
    perform pg_temp.egal(has_function_privilege('porte', 'public.' || f, 'execute') and not (select p.prosecdef from pg_proc p where p.oid = ('public.' || f)::regprocedure), true, 'PN-11 : la porte, jamais « security definer » : ' || f);
  end loop;
end $$;
create temp table temoin as select pg_temp.id('JANVIER') as id;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_hausses_prix v, temoin t where v.article_fournisseur_id = t.id), 0, 'PN-11 : un autre espace ne voit pas l''article');
reset role;
select pg_temp.entrer('espace-a', 'migration');
create or replace function pg_temp.forme() returns text language sql as $$
  select md5((select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace)
      || (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid) || ':' || coalesce(c.relacl::text, ''), '|' order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'))
$$;
create or replace function pg_temp.photo() returns text language sql as $$
  select md5(string_agg(concat_ws(':', c.id, c.prix_reference, c.total_euros, c.etat, c.refait_le), '|' order by c.id)) from public.carnets_hausses c $$;
create temp table avant173 as select pg_temp.forme() as f, pg_temp.photo() as p;
\ir ../migrations/173_prix_de_reference_negocie.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.forme() || pg_temp.photo(), (select f || p from avant173), 'PN-11 : rejouée : rien ne change, aucun carnet refait');
\ir ../scripts/173-revenir.sql
\ir ../scripts/173-revenir.sql
select pg_temp.egal((to_regclass('public.v_hausses_prix') is null) || '|' || (to_regprocedure('public.prix_reference_article(uuid, jsonb, uuid)') is null), 'true|true', 'PN-11 : le retour arrière retire les objets neufs');
select pg_temp.regler_periode('espace-a', 24);
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
set role porte;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.egal((select round(p.prix_avant, 2) from public.v_hausses_passage p where p.article_fournisseur_id = pg_temp.id('JANVIER')), 102.00, 'PN-11 : la règle d''avant est revenue (102 €)');
-- Une négociation réglée AVANT 173 (sans reference_au) : son prix et son avoir ne bougent pas quand 173 arrive, même après un recalcul ; les carnets permanents non plus.
select pg_temp.un('A', 'AVANT', pg_temp.jd(-2, 12, 10), 10, 1000), pg_temp.un('A', 'AVANT', pg_temp.jd(-1, 3, 1), 10, 1020), pg_temp.un('A', 'AVANT', pg_temp.jd(-1, 9, 1), 10, 1040), pg_temp.art('A', 'AVANT'), pg_temp.negocier('AVANT');
select pg_temp.regler('AVANT', null, pg_temp.jd(-1, 9, 1));
reset role;
create temp table n173 as select (pg_temp.cn('AVANT')).prix_reference || '|' || (pg_temp.cn('AVANT')).total_euros as n, (select string_agg(c.date_depart || ':' || c.prix_reference || ':' || coalesce(c.total_euros::text, '-'), ',' order by c.date_depart)
  from public.carnets_hausses c where c.article_fournisseur_id = pg_temp.id('AVANT') and c.sorte = 'annuel' and c.archive_le is null) as a;
grant select on n173 to public;
\ir ../migrations/173_prix_de_reference_negocie.sql
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
set role porte;
select public.refaire_carnets_article(pg_temp.id('AVANT'));
select pg_temp.egal((pg_temp.cn('AVANT')).prix_reference || '|' || (pg_temp.cn('AVANT')).total_euros, (select n from n173), 'PN-10 : une négociation d''avant garde son prix (102 €) et son avoir');
select pg_temp.egal((select string_agg(c.date_depart || ':' || c.prix_reference || ':' || coalesce(c.total_euros::text, '-'), ',' order by c.date_depart) from public.carnets_hausses c
  where c.article_fournisseur_id = pg_temp.id('AVANT') and c.sorte = 'annuel' and c.archive_le is null), (select a from n173), 'PN-10 : le coût des hausses depuis le 1er janvier ne change pas');
select pg_temp.egal(pg_temp.ecarts(), 0, 'PN-10 : la vue de contrôle des carnets est vide');
reset role;
select pg_temp.egal(pg_temp.forme(), (select f from avant173), 'PN-11 : réinstallée : comme avant');
