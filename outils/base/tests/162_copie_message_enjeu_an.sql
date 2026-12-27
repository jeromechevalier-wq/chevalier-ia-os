-- 162 : LE MONTANT GARDÉ À LA COPIE DU MESSAGE, ET L'ENJEU PAR AN (migration 162). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (4B-n). « node outils/base/tester.js --seul 162 », et avec --comme-cloudsql.
-- 4B-1 une ligne par négociation copiée ; 4B-2 deuxième copie du même jour ; 4B-3 et 4B-13 « Annuler » ; 4B-4 le total change, pas la copie ; 4B-5 l'exemple à 660 € ;
-- 4B-6 les bornes des 12 mois et l'unité ; 4B-7 inconnu = vide ; 4B-8 droits, rejeu, retour arrière, base sans 161 ; 4B-9 colonnes d'avant ; 4B-10 facture pas encore comptée ;
-- 4B-11 jamais négatif, année passée, négociation terminée ; 4B-12 sans les colonnes, aucun calcul. Les aides sont celles du test 161 (mêmes chemins que l'écran).
-- Chaque copie est jouée dans sa propre instruction : copie_le est l'heure de la transaction.
\ir aides.inc
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p162 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p162 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p162 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p162 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p162 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p162 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

create or replace function pg_temp.vn(p_ref text) returns public.v_carnets_negociations language sql as $$ select v.* from public.v_carnets_negociations v where v.article_fournisseur_id = pg_temp.id(p_ref) $$;
create or replace function pg_temp.va(p_ref text, p_decalage integer default 0) returns public.v_carnets_hausses language sql as $$
  select v.* from public.v_carnets_hausses v where v.article_fournisseur_id = pg_temp.id(p_ref) and v.sorte = 'annuel' and v.date_depart = pg_temp.jd(p_decalage, 1, 1)
$$;
-- copier(nom, références) : « message copié » pour ces articles ; l'appel_id rendu est gardé sous ce nom. annuler(nom ou vide, références).
create or replace function pg_temp.copier(p_nom text, p_refs text[]) returns uuid language sql as $$
  select pg_temp.garder(p_nom, public.noter_contacts_groupes((select array_agg(pg_temp.id('D/' || r)) from unnest(p_refs) r), current_setting('app.utilisateur')))
$$;
create or replace function pg_temp.annuler(p_nom text, p_refs text[]) returns void language sql as $$
  select public.annuler_contacts_groupes((select array_agg(pg_temp.id('D/' || r)) from unnest(p_refs) r), current_setting('app.utilisateur'), p_appel_id => pg_temp.id(p_nom))
$$;
-- copies(référence) : les copies d'une négociation, de la plus ancienne à la plus récente : « total:contact écrit ou non:archivée ou non ».
create or replace function pg_temp.copies(p_ref text) returns text language sql as $$
  select coalesce(string_agg(coalesce(k.total_euros::text, 'vide') || ':' || case when k.appel_id is null then 'sans' else 'appel' end || ':' || case when k.archive_le is null then 'vit' else 'archivee' end,
                             ' ' order by k.copie_le, k.id), '') from public.negociations_copies k where k.decision_id = pg_temp.id('D/' || p_ref)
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
select pg_temp.four('A', 'Fournisseur inventé A', '7162011');
-- ENDUIT : 100 €, puis 100 et 65 unités à 104 €. BORD : 100 €, puis 110 € aux bornes des 12 mois, et 50 sacs (autre unité). BAISSE : 100 €, 104 €, puis 95 €.
select pg_temp.un('A', 'ENDUIT', pg_temp.j() - 400, 1, 100), pg_temp.un('A', 'ENDUIT', pg_temp.j() - 200, 100, 10400), pg_temp.un('A', 'ENDUIT', pg_temp.j() - 100, 65, 6760), pg_temp.art('A', 'ENDUIT');
select pg_temp.un('A', 'BORD', pg_temp.j() - 400, 1, 100), pg_temp.un('A', 'BORD', (pg_temp.j() - interval '12 months')::date, 7, 770),
       pg_temp.un('A', 'BORD', (pg_temp.j() - interval '12 months')::date + 1, 3, 330), pg_temp.un('A', 'BORD', pg_temp.j() - 10, 50, 500, 'sac'), pg_temp.un('A', 'BORD', pg_temp.j(), 2, 220), pg_temp.art('A', 'BORD');
select pg_temp.un('A', 'BAISSE', pg_temp.j() - 400, 1, 100), pg_temp.un('A', 'BAISSE', pg_temp.j() - 60, 10, 1040), pg_temp.un('A', 'BAISSE', pg_temp.j() - 30, 10, 950), pg_temp.art('A', 'BAISSE');
select pg_temp.un('A', 'SANS', pg_temp.j() - 90, 1, 100), pg_temp.un('A', 'SANS', pg_temp.j() - 20, 2, 220), pg_temp.art('A', 'SANS');
select pg_temp.un('A', 'SANSPRIX', pg_temp.j() - 20, 2, 220), pg_temp.art('A', 'SANSPRIX');
select pg_temp.un('A', 'VIEUX', pg_temp.j() - 500, 2, 200), pg_temp.un('A', 'VIEUX', pg_temp.j() - 420, 2, 220), pg_temp.art('A', 'VIEUX');
select pg_temp.negocier(r) from unnest(array['ENDUIT', 'BORD', 'BAISSE', 'SANS', 'SANSPRIX', 'VIEUX']) r;
select pg_temp.regler('ENDUIT', null, pg_temp.j() - 200), pg_temp.regler('BORD', null, (pg_temp.j() - interval '12 months')::date), pg_temp.regler('BAISSE', null, pg_temp.j() - 60),
       pg_temp.regler('SANSPRIX', null, pg_temp.j() - 20), pg_temp.regler('VIEUX', null, pg_temp.j() - 420);

-- ------------------------------------------------------------------ L'enjeu par an
do $$
declare v public.v_carnets_negociations; a public.v_carnets_hausses; r text; v_h text := to_char(pg_temp.j(), 'YYYY-MM-DD');
begin
  v := pg_temp.vn('ENDUIT');
  perform pg_temp.egal(v.prix_reference || '|' || v.dernier_prix, '100.0000|104.0000', '4B-5 (témoin) : 100 € puis 104 €');
  perform pg_temp.egal(v.quantite_12_mois, 165::numeric, '4B-5 : 165 unités sur 12 mois');
  perform pg_temp.egal(v.enjeu_an, 660.00, '4B-5 : (104 − 100) × 165 = 660 €');
  perform pg_temp.egal((select x.quantite_12_mois || '|' || x.enjeu_an from public.v_carnets_hausses x where x.decision_id = v.decision_id), v.quantite_12_mois || '|' || v.enjeu_an, '4B-5 : la même valeur dans les deux vues');
  v := pg_temp.vn('BORD');
  perform pg_temp.egal(v.quantite_12_mois || '|' || v.enjeu_an, '5|50.00', '4B-6 : 3 (le lendemain) + 2 (aujourd''hui) ; ni les 7 d''il y a 12 mois jour pour jour, ni les 50 sacs');
  perform pg_temp.egal(public.carnets_quantite_12_mois(jsonb_build_array(jsonb_build_object('date_achat', v_h, 'quantite', 3, 'unite', null), jsonb_build_object('date_achat', v_h, 'quantite', 4, 'unite', 'sac'),
                         jsonb_build_object('date_achat', pg_temp.j() + 1, 'quantite', 8, 'unite', null)), null), 3::numeric, '4B-6 : une unité vide est égale à une unité vide ; le futur ne compte pas');
  -- Inconnu = vide.
  v := pg_temp.vn('SANS');
  perform pg_temp.egal(v.etat || '|' || (v.quantite_12_mois is null) || '|' || (v.enjeu_an is null), 'sans_carnet|true|true', '4B-7 : pas de carnet : vide');
  v := pg_temp.vn('SANSPRIX');
  perform pg_temp.egal(v.etat || '|' || (v.quantite_12_mois is null) || '|' || (v.enjeu_an is null), 'sans_prix|true|true', '4B-7 : pas de prix de référence : vide');
  v := pg_temp.vn('VIEUX');
  perform pg_temp.egal((v.dernier_prix is not null) || '|' || (v.quantite_12_mois is null) || '|' || (v.enjeu_an is null), 'true|true|true', '4B-7 : aucun achat sur 12 mois : vide, pas 0');
  perform pg_temp.egal((public.carnets_quantite_12_mois('[]', 'sac') is null) || '|' || (public.carnets_quantite_12_mois(null, 'sac') is null) || '|' || (public.carnets_enjeu_an(null, 100, 104) is null) || '|'
                       || (public.carnets_enjeu_an(5, null, 104) is null) || '|' || (public.carnets_enjeu_an(5, 100, null) is null), 'true|true|true|true|true', '4B-7 : les deux fonctions rendent vide');
  -- Jamais négatif.
  v := pg_temp.vn('BAISSE');
  perform pg_temp.egal(v.quantite_12_mois || '|' || v.enjeu_an, '20|0.00', '4B-11 : dernier prix sous la référence : 0 €');
  perform pg_temp.egal(public.carnets_enjeu_an(5, 100, 100), 0.00, '4B-11 : dernier prix égal à la référence : 0 €');
  -- Carnets permanents : l'année en cours seulement ; le nombre est celui des factures relues.
  foreach r in array array['ENDUIT', 'BORD', 'BAISSE', 'SANS', 'SANSPRIX', 'VIEUX'] loop
    a := pg_temp.va(r);
    perform pg_temp.egal(a.carnet_id is not null, true, '4B-10 (témoin) : un carnet de l''année pour ' || r);
    perform pg_temp.egal(a.quantite_12_mois, public.carnets_quantite_12_mois(public.carnets_achats_article(pg_temp.id(r)), a.unite_normalisee), '4B-10 : même quantité qu''en relisant les factures : ' || r);
    perform pg_temp.egal(a.enjeu_an, public.carnets_enjeu_an(a.quantite_12_mois, a.prix_reference, a.dernier_prix), '4B-10 : le même calcul : ' || r);
  end loop;
  perform pg_temp.egal((pg_temp.va('ENDUIT')).quantite_12_mois, 165::numeric, '4B-10 : carnet de l''année : 165 unités aussi');
  a := pg_temp.va('VIEUX', -1);
  perform pg_temp.egal((select count(*)::int from public.v_carnets_hausses x where x.sorte = 'annuel' and x.date_depart < pg_temp.jd(0, 1, 1) and (x.quantite_12_mois is not null or x.enjeu_an is not null)), 0, '4B-11 : carnets d''une année passée : vide');
  perform pg_temp.egal((select count(*) > 0 from public.v_carnets_hausses x where x.sorte = 'annuel' and x.date_depart < pg_temp.jd(0, 1, 1)), true, '4B-11 (témoin) : il y en a');
end $$;

-- ------------------------------------------------------------------ La copie du message
select pg_temp.copier('C1', array['ENDUIT', 'SANS']);
do $$ begin
  perform pg_temp.egal(pg_temp.id('C1') is not null, true, '4B-1 : l''identifiant d''appel est rendu comme avant');
  perform pg_temp.egal(pg_temp.copies('ENDUIT') || ' / ' || pg_temp.copies('SANS'), '660.00:appel:vit / vide:appel:vit', '4B-1 : une ligne par négociation ; sans carnet : total vide');
  perform pg_temp.egal((select k.prix_reference || '|' || k.date_reference || '|' || k.copie_par || '|' || k.par_ou || '|' || (k.appel_id = pg_temp.id('C1')) from public.negociations_copies k where k.decision_id = pg_temp.id('D/ENDUIT')),
                       '100.0000|' || (pg_temp.j() - 200) || '|achats-marqa@exemple.test|ecran|true', '4B-1 : le réglage du moment, la personne et l''appel');
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).copie_total_euros, 660.00, '4B-1 : la vue rend la copie');
  perform pg_temp.egal((pg_temp.vn('SANS')).copie_le is not null and (pg_temp.vn('SANS')).copie_total_euros is null, true, '4B-1 : sans carnet : copiée, montant vide');
  perform pg_temp.egal((pg_temp.vn('BORD')).copie_le is null, true, '4B-1 : jamais copiée : vide');
end $$;
-- Une facture change le total après la copie.
select pg_temp.un('A', 'ENDUIT', pg_temp.j() - 5, 10, 1040);
do $$ begin
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).total_euros || '|' || (pg_temp.vn('ENDUIT')).copie_total_euros, '700.00|660.00', '4B-4 : le total suit la facture, la copie garde le sien');
end $$;
-- Deuxième copie du même jour : ENDUIT n'écrit aucun contact, BORD en écrit un.
select pg_temp.copier('C2', array['ENDUIT', 'BORD']);
do $$ begin
  perform pg_temp.egal(pg_temp.copies('ENDUIT'), '660.00:appel:vit 700.00:sans:vit', '4B-2 : une nouvelle ligne quand même, sans appel');
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).copie_total_euros, 700.00, '4B-2 : la vue rend la dernière');
  perform pg_temp.egal(split_part(pg_temp.copies('BORD'), ':', 2), 'appel', '4B-13 : la négociation contactée par ce clic porte l''appel');
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).copie_le = (pg_temp.vn('BORD')).copie_le, true, '4B-13 : la même heure pour tout le clic');
end $$;
select pg_temp.copier('C3', array['ENDUIT']);
do $$ begin
  perform pg_temp.egal(pg_temp.id('C3') is null, true, '4B-2 : aucun contact écrit : la réponse reste vide, comme avant');
  perform pg_temp.egal(pg_temp.copies('ENDUIT'), '660.00:appel:vit 700.00:sans:vit 700.00:sans:vit', '4B-2 : et la copie est gardée');
end $$;
-- Annuler le deuxième clic : ENDUIT est sautée (son contact est du matin), BORD perd sa copie.
select pg_temp.annuler('C2', array['ENDUIT', 'BORD']);
do $$ begin
  perform pg_temp.egal(pg_temp.copies('ENDUIT'), '660.00:appel:vit 700.00:sans:vit 700.00:sans:vit', '4B-13 : une négociation sautée garde ses copies');
  perform pg_temp.egal(split_part(pg_temp.copies('BORD'), ':', 3) || '|' || ((pg_temp.vn('BORD')).copie_le is null), 'archivee|true', '4B-3 : la copie de cet appel est archivée');
end $$;
-- Annuler le contact du matin : les copies d'après, sans appel, partent avec lui.
select pg_temp.annuler('C1', array['ENDUIT']);
do $$ begin
  perform pg_temp.egal(pg_temp.copies('ENDUIT'), '660.00:appel:archivee 700.00:sans:archivee 700.00:sans:archivee', '4B-13 : les copies écrites depuis ce contact sont archivées');
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).copie_le is null and (pg_temp.vn('ENDUIT')).copie_total_euros is null, true, '4B-13 : plus de copie');
  perform pg_temp.egal(split_part(pg_temp.copies('SANS'), ':', 3), 'vit', '4B-3 : l''autre négociation du matin garde la sienne');
end $$;
-- La copie d'avant revient : une copie d'hier (dates vieillies par le compte propriétaire, déclencheurs coupés), puis une relance aujourd'hui.
select pg_temp.copier('C4', array['BORD']);
reset role;
alter table public.negociations_copies disable trigger user;
alter table public.journal_negociation disable trigger user;
alter table public.decisions_hausses disable trigger user;
update public.negociations_copies set copie_le = copie_le - interval '1 day', total_euros = 90 where appel_id = pg_temp.id('C4');
update public.journal_negociation set ecrit_le = ecrit_le - interval '1 day' where appel_id = pg_temp.id('C4');
update public.decisions_hausses set contacte_le = contacte_le - interval '1 day' where id = pg_temp.id('D/BORD');
alter table public.negociations_copies enable trigger user;
alter table public.journal_negociation enable trigger user;
alter table public.decisions_hausses enable trigger user;
set role porte;
select pg_temp.copier('C5', array['BORD']);
do $$ begin
  perform pg_temp.egal(pg_temp.id('C5') is not null and (pg_temp.vn('BORD')).copie_total_euros = (pg_temp.vn('BORD')).total_euros and (pg_temp.vn('BORD')).total_euros <> 90, true, '4B-3 (témoin) : la relance d''aujourd''hui est la dernière copie');
end $$;
select pg_temp.annuler(null, array['BORD']);   -- sans identifiant d'appel
do $$ begin
  perform pg_temp.egal((pg_temp.vn('BORD')).copie_total_euros, 90::numeric, '4B-3 : « Annuler », sans identifiant d''appel : la copie d''hier redevient la dernière');
  -- Un refus n'écrit ni n'archive rien.
  perform pg_temp.egal(pg_temp.detail_de(format('select public.noter_contacts_groupes(array[%L, %L]::uuid[], %L)', pg_temp.id('D/BAISSE'), gen_random_uuid(), 'achats-marqa@exemple.test')), 'decision_introuvable', '4B-1 : tout ou rien');
  perform pg_temp.egal(pg_temp.copies('BAISSE'), '', '4B-1 : un refus ne garde aucune copie');
end $$;

-- ------------------------------------------------------------------ 4B-10 : une facture pas encore comptée ; 4B-11 : négociation terminée
select pg_temp.attente('A', 'ENDUIT-att', pg_temp.j() - 2, jsonb_build_array(pg_temp.lg('ENDUIT', 'Article ENDUIT', 25, 2600)));
select set_config('app.par_ou', 'robot:routine', false);
select pg_temp.egal(public.relier_lignes_en_attente(50) > 0, true, '4B-10 (témoin) : la ligne est reliée');
select set_config('app.par_ou', 'ecran', false);
do $$ begin
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).quantite_12_mois || '|' || (pg_temp.vn('ENDUIT')).total_euros, '200|800.00', '4B-10 : elle compte dans la quantité de la négociation, comme dans son avoir');
  perform pg_temp.egal((pg_temp.va('ENDUIT')).quantite_12_mois, 175::numeric, '4B-10 : pas dans celle du carnet de l''année');
end $$;
select public.noter_resultat_decision(pg_temp.id('D/ENDUIT'), 'obtenu', 100, null, null, 'achats-marqa@exemple.test');
do $$ begin
  perform pg_temp.egal((pg_temp.vn('ENDUIT')).total_euros || '|' || ((pg_temp.vn('ENDUIT')).quantite_12_mois is null) || '|' || ((pg_temp.vn('ENDUIT')).enjeu_an is null), '800.00|true|true', '4B-11 : négociation terminée : avoir figé, plus d''enjeu');
end $$;

-- ------------------------------------------------------------------ 4B-12 : les colonnes ne se calculent que si on les lit
do $$
declare v_l record; v_avec text := ''; v_sans text := '';
begin
  for v_l in execute 'explain (verbose, costs off) select v.carnet_id, v.total_euros from public.v_carnets_hausses v' loop v_sans := v_sans || v_l."QUERY PLAN"; end loop;
  for v_l in execute 'explain (verbose, costs off) select v.decision_id, v.total_euros from public.v_carnets_negociations v' loop v_sans := v_sans || v_l."QUERY PLAN"; end loop;
  for v_l in execute 'explain (verbose, costs off) select v.enjeu_an from public.v_carnets_hausses v' loop v_avec := v_avec || v_l."QUERY PLAN"; end loop;
  perform pg_temp.egal(v_sans ~ 'quantite_12_mois|enjeu_an|negociation_achats_article|carnets_achats_article|negociations_copies', false, '4B-12 : sans les colonnes, le plan n''appelle rien');
  perform pg_temp.egal(v_avec ~ 'carnets_quantite_12_mois', true, '4B-12 (témoin) : avec la colonne, il appelle la fonction');
end $$;

-- ------------------------------------------------------------------ 4B-8 : droits, cadenas, autre espace
do $$
declare v_k uuid := (select k.id from public.negociations_copies k where k.archive_le is null order by k.copie_le limit 1); f text; r text;
begin
  perform pg_temp.egal(pg_temp.detail_de(format('update public.negociations_copies set archive_le = now() where id = %L', v_k)), 'copie_par_fonction', '4B-8 : la porte n''archive pas une copie à la main');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.negociations_copies set total_euros = 1 where id = %L', v_k)) like 'sqlstate:42501:%', true, '4B-8 : ni ne change son montant');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.negociations_copies (decision_id, copie_par) values (%L, %L)', pg_temp.id('D/BAISSE'), 'achats-marqa@exemple.test')), 'copie_par_fonction', '4B-8 : ni n''en écrit une');
  perform pg_temp.egal(pg_temp.detail_de(format('delete from public.negociations_copies where id = %L', v_k)) <> 'ok', true, '4B-8 : rien ne se supprime');
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    foreach f in array array['negociations_copies', 'v_carnets_hausses', 'v_carnets_negociations'] loop
      perform pg_temp.egal(has_table_privilege(r, 'public.' || f, 'SELECT') or has_table_privilege(r, 'public.' || f, 'INSERT') or has_table_privilege(r, 'public.' || f, 'UPDATE'), false, '4B-8 : ' || r || ' : ' || f);
    end loop;
    foreach f in array array['public.carnets_quantite_12_mois(jsonb, text)', 'public.carnets_enjeu_an(numeric, numeric, numeric)', 'public.noter_contacts_groupes(uuid[], text, uuid)', 'public.annuler_contacts_groupes(uuid[], text, uuid, uuid)'] loop
      perform pg_temp.egal(has_function_privilege(r, f, 'execute'), false, '4B-8 : ' || r || ' : ' || f);
      perform pg_temp.egal(has_function_privilege('porte', f, 'execute') and not (select p.prosecdef from pg_proc p where p.oid = f::regprocedure), true, '4B-8 : la porte, jamais « security definer » : ' || f);
    end loop;
  end loop;
end $$;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal((select count(*)::int from public.negociations_copies where espace_id = 'espace-a'), 0, '4B-8 : un autre espace ne voit aucune copie');

-- ------------------------------------------------------------------ 4B-8 et 4B-9 : rejeu, retour arrière, réinstallation
reset role;
select pg_temp.entrer('espace-a', 'migration');
create or replace function pg_temp.colonnes(p_vue text) returns text language sql as $$
  select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ',' order by a.attnum) from pg_attribute a where a.attrelid = to_regclass('public.' || p_vue) and a.attnum > 0 and not a.attisdropped
$$;
create or replace function pg_temp.forme() returns text language sql as $$
  select md5((select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace)
      || (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid) || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(obj_description(c.oid), ''), '|' order by c.relname) from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'))
$$;
create or replace function pg_temp.rangees() returns text language sql as $$
  select (select count(*) || '/' || count(*) filter (where archive_le is not null) || '/' || coalesce(max(refait_le)::text, '-') from public.carnets_hausses) || ' '
      || (select md5(string_agg(k::text, '|' order by k.id)) from public.negociations_copies k)
$$;
-- Ces deux aides rendent une ligne de vue : elles empêcheraient le retour arrière de refaire les vues.
drop function pg_temp.vn(text), pg_temp.va(text, integer);
-- 229 d abord : elle reecrit des lecteurs de prix que ce fichier rejoue ou compare.
\ir ../scripts/229-revenir.sql
\ir ../scripts/173-revenir.sql   -- 173 d'abord : elle réécrit ce que ce fichier rejoue ou compare
\ir ../scripts/169-revenir.sql   -- 169 d'abord : elle réécrit une fonction de 163
\ir ../scripts/165-revenir.sql   -- 165 d'abord : la fin de ce fichier rejoue et compare les textes d'avant elle
create temp table avant162 as select pg_temp.forme() as f, pg_temp.rangees() as r, pg_temp.colonnes('v_carnets_hausses') as h, pg_temp.colonnes('v_carnets_negociations') as n;
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.forme(), (select f from avant162), '4B-8 : 162 rejouée, puis 137 et sa suite : rien ne change, les colonnes restent');
select pg_temp.egal(pg_temp.rangees(), (select r from avant162), '4B-8 : aucune ligne touchée');
\ir ../scripts/163-revenir.sql   -- 163 appelle les fonctions de 162 : son retour arrière d'abord
\ir ../scripts/162-revenir.sql
\ir ../scripts/162-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
create temp table retour162 as select pg_temp.forme() as f;
do $$
declare h text := pg_temp.colonnes('v_carnets_hausses'); n text := pg_temp.colonnes('v_carnets_negociations');
begin
  perform pg_temp.egal((select x.h from avant162 x), h || ',quantite_12_mois numeric,enjeu_an numeric', '4B-9 : v_carnets_hausses : les colonnes d''avant, dans l''ordre, puis les deux nouvelles');
  perform pg_temp.egal((select x.n from avant162 x), n || ',copie_le timestamp with time zone,copie_total_euros numeric,quantite_12_mois numeric,enjeu_an numeric', '4B-9 : v_carnets_negociations : de même');
  perform pg_temp.egal(pg_temp.rangees(), (select r from avant162), '4B-8 : le retour arrière garde les copies');
  perform pg_temp.egal(has_table_privilege('porte', 'public.negociations_copies', 'SELECT'), false, '4B-8 : que plus personne ne lit');
end $$;
-- Le retour arrière = 079 et 137 (et leur suite) rejouées, mot pour mot.
\ir ../migrations/079_appel_negociation.sql
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.forme(), (select f from retour162), '4B-8 : le retour arrière remet les textes et les droits de 079 et de 137');
-- Une base sans 161, puis sans 137 : refus en tête, rien n'est installé (les erreurs affichées ici sont attendues).
\ir ../scripts/161-revenir.sql
create temp table sans161 as select pg_temp.forme() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/162_copie_message_enjeu_an.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.forme(), (select f from sans161), '4B-8 : base sans 161 : refus, rien n''est installé');
\ir ../scripts/137-revenir.sql
create temp table sans137 as select pg_temp.forme() as f;
\set ON_ERROR_STOP off
begin;
\ir ../migrations/162_copie_message_enjeu_an.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.forme(), (select f from sans137), '4B-8 : base sans 137 : refus, rien n''est installé');
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
select pg_temp.entrer('espace-a', 'migration');
select pg_temp.egal(pg_temp.forme(), (select f from avant162), '4B-8 : réinstallée, comme avant');
select pg_temp.egal(pg_temp.rangees(), (select r from avant162), '4B-8 : les copies sont toujours là');
select set_config('app.par_ou', '', false);
