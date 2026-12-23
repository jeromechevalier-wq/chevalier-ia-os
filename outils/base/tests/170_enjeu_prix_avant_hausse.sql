-- 170 : L'ENJEU PAR AN PART DU PRIX D'AVANT LA HAUSSE, PLUS DU 1er JANVIER (migration 170). Données INVENTÉES seulement (espaces espace-a et espace-b, adresses @exemple.test).
-- Chaque message d'erreur commence par le numéro du critère (EA-n). « node outils/base/tester.js --seul 170 », et avec --comme-cloudsql.
-- EA-1 l'exemple à 300 € et sa facture d'avant ; EA-2 le passage du 1er janvier ne change rien ; EA-3 prix redescendu, un seul prix, aucun achat depuis 12 mois, aucun achat ; EA-4 une autre
-- unité ne compte pas ; EA-5 prix obtenu puis dépassé ; EA-6 acceptée, puis nouvelle hausse ; EA-7 même jour que v_hausses_passage (132), article par article, sur le banc de 165 ; EA-8 droits,
-- autre espace ; EA-9 rejeu, retour arrière, base sans 162 ; EA-10 la négociation et le coût depuis le 1er janvier ne bougent pas. Les aides sont celles du test 162.
\ir aides.inc
-- 173 (prix de référence = prix négocié, sinon prix au 1er janvier) change la règle que ce fichier prouve : 173-revenir d'abord, comme 131 dans le test 45. La règle neuve est prouvée par le test 173.
\ir ../scripts/173-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '300s';
reset role;
select set_config('app.par_ou', 'ecran', false);
create temp table jour as select (now() at time zone 'Europe/Paris')::date as j, extract(year from (now() at time zone 'Europe/Paris'))::integer as a;
create temp table p170 (nom text primary key, id uuid, txt text);
grant select on jour to public;
grant select, insert, update on p170 to public;

create or replace function pg_temp.j() returns date language sql as $$ select j from jour $$;
create or replace function pg_temp.an(p_decalage integer default 0) returns integer language sql as $$ select a + p_decalage from jour $$;
-- jd(décalage d'année, mois, jour) : une date de l'année A + décalage.
create or replace function pg_temp.jd(p_decalage integer, p_mois integer, p_jour integer) returns date language sql as $$ select make_date((select a from jour) + p_decalage, p_mois, p_jour) $$;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p170 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid, t text default null) returns uuid language sql as $$
  insert into p170 values (current_setting('app.espace_id') || '/' || p, v, t) on conflict (nom) do update set id = excluded.id, txt = excluded.txt returning id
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
  v_nom text := (select txt from p170 where nom = current_setting('app.espace_id') || '/NOM_' || p_cle);
  v_siren text := (select txt from p170 where nom = current_setting('app.espace_id') || '/FO_' || p_cle);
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

-- ------------------------------------------------------------------ Le jeu
select pg_temp.regler_periode('espace-a', 24);
set role porte;
select pg_temp.entrer('espace-a', 'achats-marqa@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select pg_temp.chantier();
select pg_temp.four('A', 'Fournisseur inventé A', '7162011');
-- CIMENT : 100 € l'an dernier, puis 102 € : 50 et 100 palettes. La hausse a plus de 300 jours : selon le jour du test, elle est d'avant ou d'après le 1er janvier ; le résultat est le même.
select pg_temp.un('A', 'CIMENT', pg_temp.j() - 380, 10, 1000), pg_temp.un('A', 'CIMENT', pg_temp.j() - 340, 50, 5100), pg_temp.un('A', 'CIMENT', pg_temp.j() - 30, 100, 10200), pg_temp.art('A', 'CIMENT');
-- DECEMBRE : la hausse date de décembre de l'an dernier ; un achat cette année ; rien d'autre. C'est le cas qui tombait à 0 € au 1er janvier.
select pg_temp.un('A', 'DECEMBRE', pg_temp.jd(-1, 11, 10), 4, 400), pg_temp.un('A', 'DECEMBRE', pg_temp.jd(-1, 12, 20), 5, 550), pg_temp.un('A', 'DECEMBRE', pg_temp.jd(0, 1, 1), 5, 550), pg_temp.art('A', 'DECEMBRE');
select pg_temp.un('A', 'BAISSE', pg_temp.j() - 90, 10, 1040), pg_temp.un('A', 'BAISSE', pg_temp.j() - 30, 10, 950), pg_temp.art('A', 'BAISSE');
select pg_temp.un('A', 'STABLE', pg_temp.j() - 90, 10, 1000), pg_temp.un('A', 'STABLE', pg_temp.j() - 30, 10, 1000), pg_temp.art('A', 'STABLE');
select pg_temp.un('A', 'VIEUX', pg_temp.j() - 500, 2, 200), pg_temp.un('A', 'VIEUX', pg_temp.j() - 420, 2, 220), pg_temp.art('A', 'VIEUX');
select pg_temp.un('A', 'ANCIEN', pg_temp.j() - 900, 2, 200), pg_temp.art('A', 'ANCIEN');
select pg_temp.un('A', 'UNITES', pg_temp.j() - 200, 10, 1000), pg_temp.un('A', 'UNITES', pg_temp.j() - 60, 80, 400, 'sac'), pg_temp.un('A', 'UNITES', pg_temp.j() - 20, 10, 1100), pg_temp.art('A', 'UNITES');

do $$
declare e public.v_enjeux_hausses;
begin
  e := pg_temp.en('CIMENT');
  perform pg_temp.egal(e.etat || '|' || e.origine_avant || '|' || e.prix_avant || '|' || e.prix_actuel, 'hausse|achat|100.0000|102.0000', 'EA-1 : 100 € avant, 102 € aujourd''hui');
  perform pg_temp.egal(e.quantite_12_mois || '|' || e.enjeu_an, '150|300.00', 'EA-1 : (102 − 100) × 150 = 300 €');
  perform pg_temp.egal(e.date_avant || '|' || e.facture_avant_numero || '|' || (e.facture_avant_id = pg_temp.fa('CIMENT', pg_temp.j() - 380, 1000)) || '|' || e.nb_factures_avant || '|' || e.unite_normalisee,
                       (pg_temp.j() - 380) || '|CIMENT/' || (pg_temp.j() - 380) || '/1000|true|1|palette', 'EA-1 : la facture d''avant est citée');
  -- EA-2 : le prix d'avant ne dépend pas de l'année civile ; le carnet de l'année, lui, part du prix de décembre (110 €) et rend 0.
  e := pg_temp.en('DECEMBRE');
  perform pg_temp.egal(e.prix_avant || '|' || e.prix_actuel || '|' || e.date_avant, '100.0000|110.0000|' || pg_temp.jd(-1, 11, 10), 'EA-2 : le prix d''avant reste celui de novembre dernier');
  perform pg_temp.egal(e.enjeu_an, round(10 * e.quantite_12_mois, 2), 'EA-2 : 10 € × la quantité, jamais 0');
  perform pg_temp.egal(e.enjeu_an > 0, true, 'EA-2 : la hausse garde son enjeu après le 1er janvier');
  perform pg_temp.egal(pg_temp.a_traiter('DECEMBRE'), true, 'EA-2 : et reste à décider');
  perform pg_temp.egal((select v.enjeu_an from public.v_carnets_hausses v where v.article_fournisseur_id = pg_temp.id('DECEMBRE') and v.sorte = 'annuel' and v.date_depart = pg_temp.jd(0, 1, 1)), 0.00, 'EA-2 (témoin) : l''ancien calcul disait 0 €');
  -- EA-3 : jamais négatif ; inconnu = vide.
  e := pg_temp.en('BAISSE');
  perform pg_temp.egal(e.etat || '|' || e.enjeu_an || '|' || pg_temp.a_traiter('BAISSE'), 'pas_en_hausse|0.00|false', 'EA-3 : prix redescendu : réglée, 0 €');
  e := pg_temp.en('STABLE');
  perform pg_temp.egal(e.etat || '|' || (e.prix_avant is null) || '|' || (e.enjeu_an is null), 'sans_prix_avant|true|true', 'EA-3 : toujours le même prix : vide');
  e := pg_temp.en('VIEUX');
  perform pg_temp.egal(e.etat || '|' || e.prix_avant || '|' || (e.quantite_12_mois is null) || '|' || (e.enjeu_an is null), 'sans_quantite|100.0000|true|true', 'EA-3 : aucun achat depuis 12 mois : vide, pas 0');
  e := pg_temp.en('ANCIEN');
  perform pg_temp.egal(e.etat || '|' || (e.prix_actuel is null) || '|' || (e.enjeu_an is null), 'sans_achat|true|true', 'EA-3 : aucun achat sur la période : vide');
  e := pg_temp.en('UNITES');
  perform pg_temp.egal(e.prix_avant || '|' || e.prix_actuel || '|' || e.quantite_12_mois || '|' || e.enjeu_an || '|' || e.unite_normalisee, '100.0000|110.0000|20|200.00|palette', 'EA-4 : les 80 sacs ne comptent ni dans le prix ni dans la quantité');
end $$;

-- ------------------------------------------------------------------ EA-5, EA-6, EA-10 : les décisions
select pg_temp.un('A', 'OBTENU', pg_temp.j() - 200, 10, 1000), pg_temp.un('A', 'OBTENU', pg_temp.j() - 100, 10, 1200), pg_temp.art('A', 'OBTENU');
select pg_temp.un('A', 'ACCEPTE', pg_temp.j() - 200, 10, 1000), pg_temp.un('A', 'ACCEPTE', pg_temp.j() - 100, 10, 1200), pg_temp.art('A', 'ACCEPTE');
select pg_temp.un('A', 'NEGO', pg_temp.j() - 200, 10, 1000), pg_temp.un('A', 'NEGO', pg_temp.j() - 100, 10, 1200), pg_temp.art('A', 'NEGO');
select pg_temp.negocier('OBTENU'), pg_temp.negocier('ACCEPTE', 'acceptee'), pg_temp.negocier('NEGO');
select pg_temp.regler('NEGO', null, pg_temp.j() - 100, 105);
select public.noter_resultat_decision(pg_temp.id('D/OBTENU'), 'obtenu', 110, null, null, current_setting('app.utilisateur'));
do $$ begin
  perform pg_temp.egal(pg_temp.a_traiter('OBTENU') or pg_temp.a_traiter('ACCEPTE') or pg_temp.a_traiter('NEGO'), false, 'EA-6 : négociée, acceptée ou en négociation : plus à décider');
  perform pg_temp.egal((pg_temp.en('OBTENU')).prix_avant, 100.0000, 'EA-5 : aucune facture depuis le résultat : le prix d''avant reste celui de la facture');
  perform pg_temp.egal((select v.prix_reference || '|' || v.enjeu_an from public.v_carnets_negociations v where v.article_fournisseur_id = pg_temp.id('NEGO')), '105.0000|300.00', 'EA-10 : une négociation part toujours de SON prix de référence (120 − 105) × 20');
end $$;
-- Le résultat date d'il y a 50 jours (l'administrateur des tests recule la date), puis le fournisseur facture 125 €.
reset role;
alter table public.resultats_decisions disable trigger user;
update public.resultats_decisions set saisi_le = now() - interval '50 days' where decision_id = pg_temp.id('D/OBTENU');
alter table public.resultats_decisions enable trigger user;
set role porte;
select pg_temp.un('A', 'OBTENU', pg_temp.j() - 5, 20, 2500), pg_temp.un('A', 'ACCEPTE', pg_temp.j() - 5, 20, 2600);
do $$ declare e public.v_enjeux_hausses; begin
  e := pg_temp.en('OBTENU');
  perform pg_temp.egal(pg_temp.a_traiter('OBTENU') || '|' || e.origine_avant || '|' || e.prix_avant || '|' || e.prix_actuel || '|' || e.enjeu_an, 'true|prix_obtenu|110.0000|125.0000|600.00', 'EA-5 : obtenu 110 €, facturé 125 € : 15 € × 40 (pas 5 €, l''écart au dernier achat)');
  perform pg_temp.egal(e.date_avant || '|' || (e.facture_avant_id is null) || '|' || (e.nb_factures_avant is null), (pg_temp.j() - 50) || '|true|true', 'EA-5 : la date de l''accord, aucune facture');
  e := pg_temp.en('ACCEPTE');
  perform pg_temp.egal(pg_temp.a_traiter('ACCEPTE') || '|' || e.origine_avant || '|' || e.prix_avant || '|' || e.enjeu_an, 'true|achat|120.0000|400.00', 'EA-6 : 120 € accepté puis 130 € : seule la nouvelle hausse compte');
end $$;

-- ------------------------------------------------------------------ EA-7 : le même jour d'avant que 132, sur un jeu tiré au hasard (reproductible)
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
    with une as (   -- les articles achetés dans UNE seule unité et sans prix obtenu : la seule différence voulue avec 132
      select l.article_fournisseur_id as a from public.lignes_facture l where l.article_fournisseur_id is not null and l.article_fournisseur_id <> pg_temp.id('OBTENU') group by 1 having count(distinct coalesce(l.unite_normalisee, '')) = 1
    ), c as (
      select p.article_fournisseur_id, p.date_avant as attendu, e.date_avant as trouve, h.en_hausse, e.etat from une
        join public.v_hausses_passage p on p.article_fournisseur_id = une.a
        join public.v_hausses_etat h on h.article_fournisseur_id = une.a
        cross join lateral public.enjeu_hausse_article(une.a) e
    )
    select count(*) filter (where c.en_hausse), string_agg(c.article_fournisseur_id || ' ' || coalesce(c.attendu::text, '-') || ' ' || coalesce(c.trouve::text, '-') || ' ' || c.etat, ' ; ')
             filter (where c.attendu is distinct from c.trouve or (c.en_hausse and c.etat not in ('hausse', 'sans_quantite')))
      into v_n, v_faux from c;
    perform pg_temp.egal(v_faux, null::text, 'EA-7 : le même jour d''avant que v_hausses_passage, période ' || v_periode);
    perform pg_temp.egal(v_n >= 8, true, 'EA-7 (témoin) : des hausses dans le jeu (' || v_n || ')');
  end loop;
end $$;

-- ------------------------------------------------------------------ EA-8 : droits et espaces
do $$ declare r text; begin
  foreach r in array array['robot_reflets', 'robot_lecture', 'robot_courrier', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_enjeux_hausses', 'SELECT') or has_function_privilege(r, 'public.enjeu_hausse_article(uuid)', 'execute'), false, 'EA-8 : ' || r);
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_enjeux_hausses', 'SELECT') and not (select p.prosecdef from pg_proc p where p.oid = 'public.enjeu_hausse_article(uuid)'::regprocedure), true, 'EA-8 : la porte, jamais « security definer »');
end $$;
create temp table ciment as select pg_temp.id('CIMENT') as id;
select pg_temp.entrer('espace-b', 'achats-marqb@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_enjeux_hausses v, ciment c where v.article_fournisseur_id = c.id), 0, 'EA-8 : un autre espace ne voit pas l''article');
select pg_temp.egal((select e.etat from ciment c, public.enjeu_hausse_article(c.id) e), 'sans_achat', 'EA-8 : ni ses achats');

-- ------------------------------------------------------------------ EA-9 : rejeu, retour arrière, base sans 162
reset role;
select pg_temp.entrer('espace-a', 'migration');
create or replace function pg_temp.forme() returns text language sql as $$
  select md5((select string_agg(p.oid::regprocedure::text || ':' || md5(p.prosrc) || ':' || coalesce(p.proacl::text, ''), '|' order by p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace)
      || (select string_agg(c.relname || ':' || pg_get_viewdef(c.oid) || ':' || coalesce(c.relacl::text, ''), '|' order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'))
$$;
drop function pg_temp.en(text);
create temp table avant170 as select pg_temp.forme() as f;
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
select pg_temp.egal(pg_temp.forme(), (select f from avant170), 'EA-9 : rejouée : rien ne change');
\ir ../scripts/170-revenir.sql
\ir ../scripts/170-revenir.sql
select pg_temp.egal((to_regclass('public.v_enjeux_hausses') is null) || '|' || (to_regprocedure('public.enjeu_hausse_article(uuid)') is null), 'true|true', 'EA-9 : le retour arrière retire la vue et la fonction');
create temp table sans170 as select pg_temp.forme() as f;
begin;
drop function public.carnets_enjeu_an(numeric, numeric, numeric) cascade;
\set ON_ERROR_STOP off
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
rollback;
\set ON_ERROR_STOP on
select pg_temp.egal(pg_temp.forme(), (select f from sans170), 'EA-9 : base sans 162 : refus, rien n''est installé');
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
select pg_temp.egal(pg_temp.forme(), (select f from avant170), 'EA-9 : réinstallée : comme avant');
