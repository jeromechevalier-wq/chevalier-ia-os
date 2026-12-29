-- 208 : LE MODE AUTONOME, CÔTÉ BASE : taux horaires, heures de la semaine, main-d'œuvre et marge. Critères L2-A1 à L2-A22. Données INVENTÉES seulement, montants à partir de 100 €.
\ir aides.inc
-- L2-A13 range une facture sur un chantier avant ses contrôles (comme le test 187) : base éteinte.
reset role;
\ir interrupteur-eteint.inc
-- 210 (parts et statut) donne à n8n des colonnes que les rejeux de 187 et 207 reprennent : on l'enlève d'abord, les photos de L2-A19 comparent la base de 208.
\ir ../scripts/210-revenir.sql
-- 212 (reçu gardé après un retour en autonome) a son propre test : ici on prouve la base de 208.
\ir ../scripts/212-revenir.sql
-- 219 (créer un chantier chez le logiciel) a son propre test : ici on prouve la base d'avant (207-revenir la retirerait sans que le rejeu la remette).
\ir ../scripts/219-revenir.sql
-- 209 (envois) perd des droits au rejeu de 187 et 207 (« rejouer 209 ») : même raison, on l'enlève d'abord ; 209 a son propre test de rejeu.
\ir ../scripts/209-revenir.sql
-- 208 compare le texte des règles après rejeu : se teste sans 240 (le test 240 prouve ce qu'elle ajoute).
\ir ../scripts/240-revenir.sql
set lock_timeout = '20s';
set statement_timeout = '180s';

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create temp table p208 (nom text primary key, id uuid);
grant select, insert, update on p208 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p208 where nom = p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p208 values (p, v) on conflict (nom) do update set id = excluded.id returning id
$$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return case when sqlstate = 'P0001' then coalesce(nullif(v_d, ''), 'sans detail') else 'sqlstate:' || sqlstate end;
  end;
  return 'ok';
end $$;
create or replace function pg_temp.aujourdhui() returns date language sql as $$ select (now() at time zone 'Europe/Paris')::date $$;
create or replace function pg_temp.lundi() returns date language sql as $$ select date_trunc('week', pg_temp.aujourdhui())::date $$;
-- c(personne, chantier, jour de la semaine (0 = lundi), heures) : une case ; sem(cases...) : l'envoi de la semaine en cours, « écrites/inchangées ».
create or replace function pg_temp.c(p_p text, p_ch text, p_j int, p_h numeric) returns jsonb language sql as $$
  select jsonb_build_object('personne_id', pg_temp.id(p_p), 'chantier_id', pg_temp.id(p_ch), 'jour', pg_temp.lundi() + p_j, 'heures', p_h)
$$;
create or replace function pg_temp.sem(variadic p jsonb[]) returns text language sql as $$
  select (r ->> 'ecrites') || '/' || (r ->> 'inchangees') from public.enregistrer_heures_semaine(pg_temp.lundi(), to_jsonb(p), current_setting('app.utilisateur')) r
$$;
create or replace function pg_temp.sql_sem(p_cases jsonb, p_lundi date default null) returns text language sql as $$
  select format('select public.enregistrer_heures_semaine(%L::date, %L::jsonb, %L)', coalesce(p_lundi, pg_temp.lundi()), p_cases, current_setting('app.utilisateur'))
$$;
create or replace function pg_temp.refus_case(p_case jsonb) returns text language sql as $$ select pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(p_case))) $$;
create or replace function pg_temp.taux(p_p text, p_t numeric) returns text language sql as $$
  select public.poser_taux_personne(pg_temp.id(p_p), p_t, current_setting('app.utilisateur'))
$$;
-- cout(personne, chantier, jour) : « heures/taux/coût » de la case en vigueur, ou « - ».
create or replace function pg_temp.cout(p_p text, p_ch text, p_j int) returns text language sql as $$
  select coalesce((select v.heures || '/' || v.taux_ht || '/' || v.cout_ht from public.v_heures_saisies v
                    where v.personne_id = pg_temp.id(p_p) and v.chantier_id = pg_temp.id(p_ch) and v.jour = pg_temp.lundi() + p_j), '-')
$$;
create or replace function pg_temp.renta(p_ch text) returns text language sql as $$
  select concat_ws('|', coalesce(r.vendu_ht::text, '-'), r.achats_ht, r.main_oeuvre_ht, r.heures, coalesce(r.marge_ht::text, '-'), coalesce(r.marge_pct::text, '-'), r.marge_etat)
    from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id(p_ch)
$$;
create or replace function pg_temp.photo() returns text language sql as $$
  select string_agg(to_jsonb(r)::text, E'\n' order by r.chantier_id) from public.v_rentabilite_chantiers r
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Le jeu : des salariés, une fiche d'un autre type, des chantiers
set role porte;
do $$
declare v_e text; v_n text; v_s uuid; v_c uuid;
begin
  foreach v_e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(v_e, 'alice@exemple.test');
    perform public.crmsql_poser_etiquettes_protegees();
    select e.id into v_s from public.crmsql_etiquettes e where e.code = 'salarie';
    select e.id into v_c from public.crmsql_etiquettes e where e.code = 'client_particulier';
    foreach v_n in array case when v_e = 'espace-a' then array['A', 'B', 'SANS', 'PARTI'] else array['AUTRE'] end loop
      perform pg_temp.garder(v_n, public.crmsql_creer_personne('Ouvrier ' || v_n, null, null, null, null, null, null, null, array[v_s], false, 'alice@exemple.test'));
    end loop;
    if v_e = 'espace-a' then
      perform pg_temp.garder('CLIENT', public.crmsql_creer_personne('Client essai', null, null, null, null, null, null, null, array[v_c], false, 'alice@exemple.test'));
    end if;
  end loop;
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  foreach v_n in array array['UN', 'DEUX', 'FINI', 'SUSP', 'ARCH', 'MARGE', 'VIDE'] loop
    perform pg_temp.garder(v_n, public.creer_chantier('Chantier ' || v_n, null, 'Client ' || v_n, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  end loop;
  perform pg_temp.devant('espace-b', 'alice@exemple.test');
  perform pg_temp.garder('CHB', public.creer_chantier('Chantier B', null, null, null, null, 'en_cours', null, null, 'alice@exemple.test'));
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  perform public.changer_vendu_chantier(pg_temp.id('UN'), 1000, 'alice@exemple.test');
  perform public.changer_vendu_chantier(pg_temp.id('MARGE'), 48000, 'alice@exemple.test');
end $$;

-- Une facture acceptée de 14 250 € sur « MARGE » (lue par le robot, décidée par une personne), pour L2-A13.
create or replace function pg_temp.siret(p_siren text) returns text language plpgsql as $$
declare i int; v text;
begin
  for i in 0..99 loop
    v := p_siren || '000' || lpad(i::text, 2, '0');
    if public.luhn_valide(v) then return v; end if;
  end loop;
  raise exception 'pas de SIRET';
end $$;
grant execute on function pg_temp.siret(text) to public;
do $$
declare x record; v_s text := pg_temp.siren('7100031'); v_f uuid;
begin
  select y.agence_id into x from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test') y;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('Fournisseur A', 'F-208', current_date - 3, 14250, 0, 14250, 'facture', jsonb_build_object('numero', 'F-208', 'fournisseur', jsonb_build_object('siren', v_s)))
    returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R1', 'designation', 'Article essai', 'quantite', 1, 'unite', 'sac',
    'prix_unitaire_ht', 14250, 'montant_ht', 14250, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);
  update public.factures set statut = 'acceptee', etablissement_id = x.agence_id, chantier_id = pg_temp.id('MARGE'), decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() where id = v_f;
end $$;

-- ------------------------------------------------------------------ L2-A14 : sans heure saisie, la vue rend ce que rendait 207 (autonome et relié)
select pg_temp.egal((select count(*)::int from public.v_heures_saisies), 0, 'cas vide : aucune case');
create temp table avec_208 (mode text primary key, photo text);
grant select, insert on avec_208 to public;
insert into avec_208 values ('autonome', pg_temp.photo());
select public.regler_mode_rentabilite('relie', pg_temp.aujourdhui(), 'alice@exemple.test');
insert into avec_208 values ('relie', pg_temp.photo());
reset role;
\ir ../scripts/208-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.photo(), (select photo from avec_208 where mode = 'relie'), 'L2-A14 : relié : comme 207');
select public.regler_mode_rentabilite('autonome', pg_temp.aujourdhui(), 'alice@exemple.test');
select pg_temp.egal(pg_temp.photo(), (select photo from avec_208 where mode = 'autonome'), 'L2-A14 : autonome : comme 207');
reset role;
\ir ../migrations/208_heures_saisies.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
-- La date du mode posée ci-dessus est aujourd'hui : avant elle, aucune ligne ne vaut (autonome) sauf « relie » posé à aujourd'hui puis « autonome » à aujourd'hui : les jours d'avant restent autonomes.

-- ------------------------------------------------------------------ L2-A1 à L2-A5 : le coût figé
do $$
begin
  perform pg_temp.egal(pg_temp.taux('A', 38) <> 'inchange', true, 'taux posé');
  perform pg_temp.egal(pg_temp.taux('A', 38), 'inchange', 'même taux : rien d''écrit');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 0, 8)), '1/0', 'L2-A1 : saisie');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 0), '8.00/38.00/304.00', 'L2-A1 : 8 h à 38 €');
  perform pg_temp.taux('A', 40);
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 0), '8.00/38.00/304.00', 'L2-A1 : la case garde son coût');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 1, 8)), '1/0', 'L2-A1 : nouvelle case');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 1), '8.00/40.00/320.00', 'L2-A1 : au nouveau taux');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 0, 8), pg_temp.c('A', 'UN', 1, 8), pg_temp.c('A', 'UN', 2, 0)), '0/3', 'L2-A2 : rien ne se réécrit');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 0), '8.00/38.00/304.00', 'L2-A2 : aucun coût ne change');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 0, 7.5)), '1/0', 'L2-A3 : correction');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 0), '7.50/40.00/300.00', 'L2-A3 : au taux en cours');
  perform pg_temp.egal((select string_agg(h.heures || '@' || h.taux_ht, ' ' order by h.ordre) from public.heures_saisies h where h.jour = pg_temp.lundi() and h.personne_id = pg_temp.id('A')),
                       '8.00@38.00 7.50@40.00', 'L2-A3 : l''ancienne ligne reste');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 0, 0)), '1/0', 'L2-A4 : vider');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 0), '-', 'L2-A4 : sort de la vue');
  perform pg_temp.egal((select p.heures || '/' || p.cout_ht from public.v_heures_saisies_personnes p where p.chantier_id = pg_temp.id('UN')), '8.00/320.00', 'L2-A4 : sort des sommes');
  perform pg_temp.egal((select count(*)::int from public.heures_saisies h where h.jour = pg_temp.lundi() and h.personne_id = pg_temp.id('A')), 3, 'L2-A4 : les lignes d''avant restent');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(pg_temp.c('A', 'UN', 3, 2), pg_temp.c('SANS', 'UN', 3, 2)))), 'personne_sans_taux', 'L2-A5 : sans taux');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 3), '-', 'L2-A5 : tout ou rien');
end $$;

-- ------------------------------------------------------------------ L2-A6 : chantier terminé, suspendu, archivé
do $$
begin
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'FINI', 4, 2), pg_temp.c('A', 'SUSP', 4, 2), pg_temp.c('A', 'ARCH', 4, 2)), '3/0', 'L2-A6 : saisie avant fermeture');
  perform public.modifier_chantier(pg_temp.id('FINI'), '{"statut": "termine"}'::jsonb, 'alice@exemple.test');
  perform public.modifier_chantier(pg_temp.id('SUSP'), '{"statut": "suspendu"}'::jsonb, 'alice@exemple.test');
  perform public.modifier_chantier(pg_temp.id('ARCH'), '{"archive": true}'::jsonb, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'FINI', 5, 1)), 'chantier_termine', 'L2-A6 : terminé');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'SUSP', 5, 1)), 'chantier_suspendu', 'L2-A6 : suspendu');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'ARCH', 5, 1)), 'chantier_archive', 'L2-A6 : archivé');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'FINI', 4, 0)), 'chantier_termine', 'L2-A6 : vider aussi est un changement');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'FINI', 4, 2), pg_temp.c('A', 'UN', 3, 1)), '1/1', 'L2-A6 : une vieille case inchangée ne bloque pas');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies_personnes p where p.chantier_id in (pg_temp.id('FINI'), pg_temp.id('SUSP'), pg_temp.id('ARCH'))), 3, 'L2-A6 : comptent toujours');
end $$;

-- ------------------------------------------------------------------ L2-A9, L2-A10 : formes et 24 heures
do $$
declare v_case jsonb := pg_temp.c('A', 'UN', 5, 1); v_h text;
begin
  foreach v_h in array array['-1', '24.25', '7.1', '"8"', '""', 'null'] loop
    perform pg_temp.egal(pg_temp.refus_case(jsonb_set(v_case, '{heures}', v_h::jsonb)), 'heures_invalides', 'L2-A9 : heures ' || v_h);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(v_case, v_case))), 'semaine_invalide', 'L2-A9 : case en double');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'UN', 7, 1)), 'semaine_invalide', 'L2-A9 : hors semaine');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(v_case), pg_temp.lundi() + 1)), 'semaine_invalide', 'L2-A9 : pas un lundi');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem('[]'::jsonb)), 'semaine_invalide', 'L2-A9 : liste vide');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem((select jsonb_agg(v_case) from generate_series(1, 701)))), 'semaine_invalide', 'L2-A9 : 701 cases');
  perform pg_temp.egal(pg_temp.refus_case(v_case || '{"x": 1}'), 'semaine_invalide', 'L2-A9 : clé en trop');
  perform pg_temp.egal(pg_temp.refus_case(jsonb_set(v_case, '{jour}', '"2026-02-31"')), 'semaine_invalide', 'L2-A9 : date qui n''existe pas');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(pg_temp.c('A', 'UN', 6, 16), pg_temp.c('A', 'DEUX', 6, 9)))), 'heures_jour_trop', 'L2-A10 : 25 h');
  perform pg_temp.egal(pg_temp.cout('A', 'UN', 6), '-', 'L2-A10 : tout ou rien');
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('A', 'UN', 6, 16), pg_temp.c('A', 'DEUX', 6, 8)), '2/0', 'L2-A10 : 24 h passent');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, %s, %L)', pg_temp.id('A'), '0', 'alice@exemple.test')), 'taux_invalide', 'taux nul');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, %s, %L)', pg_temp.id('A'), '1000', 'alice@exemple.test')), 'taux_invalide', 'taux de 1000');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, %s, %L)', pg_temp.id('A'), '38.001', 'alice@exemple.test')), 'taux_invalide', 'taux au millième');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, 40, %L)', pg_temp.id('CLIENT'), 'alice@exemple.test')), 'personne_pas_salarie', 'un client n''a pas de taux');
end $$;

-- ------------------------------------------------------------------ L2-A11, L2-A12 : archivée, plus salariée, v_ouvriers
do $$
declare v_c uuid;
begin
  perform pg_temp.taux('PARTI', 100);
  perform pg_temp.egal(pg_temp.sem(pg_temp.c('PARTI', 'DEUX', 0, 1)), '1/0', 'saisie avant départ');
  perform public.crmsql_archiver_personne(pg_temp.id('PARTI'), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('PARTI', 'DEUX', 1, 1)), 'personne_archivee', 'L2-A11 : archivée');
  perform pg_temp.egal((select p.personne from public.v_heures_saisies_personnes p where p.personne_id = pg_temp.id('PARTI')), 'Ouvrier PARTI', 'L2-A11 : ses heures restent, avec son nom');
  perform public.crmsql_remettre_personne(pg_temp.id('PARTI'), true, 'alice@exemple.test');
  select e.id into v_c from public.crmsql_etiquettes e where e.code = 'client_particulier';
  perform public.crmsql_poser_etiquettes_personne(pg_temp.id('PARTI'), array[v_c], 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('PARTI', 'DEUX', 1, 1)), 'personne_pas_salarie', 'L2-A11 : plus salarié');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies where personne_id = pg_temp.id('PARTI')), 1, 'L2-A11 : ses heures restent');
  perform pg_temp.taux('B', 36);
  perform pg_temp.taux('B', 38);
  perform pg_temp.egal((select string_agg(v.nom || ':' || coalesce(v.taux_ht::text, '-') || ':' || coalesce(v.taux_avant_ht::text, '-') || ':' || coalesce((pg_temp.aujourdhui() - v.taux_avant_jusqu_au)::text, '-')
                                            || ':' || v.nb_taux, ' ' order by v.nom) from public.v_ouvriers v),
                       'Ouvrier A:40.00:38.00:1:2 Ouvrier B:38.00:36.00:1:2 Ouvrier SANS:-:-:-:0', 'L2-A12 : v_ouvriers (ni l''autre type, ni l''ancien salarié)');
  perform public.crmsql_archiver_personne(pg_temp.id('B'), 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_ouvriers where personne_id = pg_temp.id('B')), 0, 'L2-A12 : archivée : absente');
  perform public.crmsql_remettre_personne(pg_temp.id('B'), true, 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ L2-A13 : la marge (vendu 48 000, achats 14 250, heures 9 844 : 230 h à 42,80)
do $$
declare v_cases jsonb[] := '{}'; v_j int; v_p text;
begin
  perform pg_temp.egal(pg_temp.renta('MARGE'), '48000.00|14250.00|0.00|0.00|33750.00|70.3|ok', 'L2-A13 : sans heure');
  perform pg_temp.egal(pg_temp.renta('VIDE'), '-|0|0.00|0.00|-|-|vendu_absent', 'L2-A13 : chantier vide, comme avant');
  -- La semaine d'avant, où personne n'a d'heures.
  foreach v_p in array array['A', 'B'] loop
    perform pg_temp.taux(v_p, 42.80);
  end loop;
end $$;
select (r ->> 'ecrites') as ecrites from public.enregistrer_heures_semaine(pg_temp.lundi() - 7,
  (select jsonb_agg(jsonb_build_object('personne_id', pg_temp.id(p.p), 'chantier_id', pg_temp.id('MARGE'), 'jour', pg_temp.lundi() - 7 + j.j, 'heures', 23))
     from (values ('A'), ('B')) p(p) cross join generate_series(0, 4) j(j)), 'alice@exemple.test') r \gset
select pg_temp.egal(:'ecrites'::int, 10, 'L2-A13 : dix cases');
select pg_temp.egal(pg_temp.renta('MARGE'), '48000.00|14250.00|9844.00|230.00|23906.00|49.8|ok', 'L2-A13 : la marge');
\echo '--- L2-A13 : la requête et sa sortie'
select vendu_ht, achats_ht, main_oeuvre_ht, heures, marge_ht, marge_pct from public.v_rentabilite_chantiers where chantier_id = pg_temp.id('MARGE');
\echo '--- L2-A1 : cases en vigueur du chantier UN'
select jour, heures, taux_ht, cout_ht, compte from public.v_heures_saisies where chantier_id = pg_temp.id('UN') order by jour;

-- ------------------------------------------------------------------ L2-A7, L2-A8 : mode relié, et un jour n'a qu'une origine
do $$
declare v_avant text;
begin
  v_avant := pg_temp.renta('MARGE');
  -- Relié depuis le lundi d'avant : les jours de cette semaine-là passent en « relié ».
  perform public.regler_mode_rentabilite('relie', pg_temp.lundi() - 7, 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies where chantier_id = pg_temp.id('MARGE') and compte), 0, 'L2-A8 : compte faux');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies where chantier_id = pg_temp.id('MARGE')), 10, 'L2-A8 : rien n''est effacé');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies_personnes where chantier_id = pg_temp.id('MARGE')), 0, 'L2-A8 : sort des sommes');
  perform pg_temp.egal((select r.main_oeuvre_ht from public.v_rentabilite_chantiers r where r.chantier_id = pg_temp.id('MARGE')), 0.00, 'L2-A8 : sort de la main-d''œuvre');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'UN', 0, 1)), 'heures_mode_relie', 'L2-A7 : relié aujourd''hui : heures');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, 50, %L)', pg_temp.id('A'), 'alice@exemple.test')), 'heures_mode_relie', 'L2-A7 : relié aujourd''hui : taux');
  -- Autonome de nouveau à partir d'aujourd'hui : la semaine d'avant reste « reliée ».
  perform public.regler_mode_rentabilite('autonome', pg_temp.aujourdhui(), 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.detail_de(pg_temp.sql_sem(jsonb_build_array(jsonb_build_object('personne_id', pg_temp.id('A'), 'chantier_id', pg_temp.id('UN'), 'jour', pg_temp.lundi() - 7, 'heures', 1)), pg_temp.lundi() - 7)),
                       'heures_jour_relie', 'L2-A7 : jour d''une période reliée');
  -- Autonome depuis le lundi d'avant : la case revient.
  perform public.regler_mode_rentabilite('autonome', pg_temp.lundi() - 7, 'alice@exemple.test');
  perform pg_temp.egal(pg_temp.renta('MARGE'), v_avant, 'L2-A8 : revenir en autonome la remet');
end $$;

-- ------------------------------------------------------------------ L2-A17 : la voie et la personne
do $$
declare v_voie text; v_sql text[] := array[format('select public.poser_taux_personne(%L, 50, %L)', pg_temp.id('A'), 'alice@exemple.test'),
                                          pg_temp.sql_sem(jsonb_build_array(pg_temp.c('A', 'UN', 2, 1)))]; q text;
begin
  foreach v_voie in array array['assistant', 'assistant:claude', 'n8n', 'robot:courrier', ''] loop
    perform set_config('app.par_ou', v_voie, false);
    foreach q in array v_sql loop
      perform pg_temp.egal(pg_temp.detail_de(q), 'heures_par_ecran', 'L2-A17 : voie « ' || v_voie || ' »');
    end loop;
  end loop;
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'n8n', false);
  foreach q in array v_sql loop
    perform pg_temp.egal(pg_temp.detail_de(q), 'personne_obligatoire', 'L2-A17 : sans personne');
  end loop;
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
end $$;

-- ------------------------------------------------------------------ L2-A18 : deux espaces
do $$
begin
  perform pg_temp.devant('espace-b', 'alice@exemple.test');
  perform pg_temp.egal((select count(*)::int from public.v_ouvriers), 1, 'L2-A18 : seuls ses salariés');
  perform pg_temp.egal((select count(*)::int from public.v_heures_saisies) + (select count(*)::int from public.ouvriers_taux) + (select count(*)::int from public.heures_saisies), 0, 'L2-A18 : rien de l''autre');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.poser_taux_personne(%L, 50, %L)', pg_temp.id('A'), 'alice@exemple.test')), 'personne_introuvable', 'L2-A18 : personne d''ailleurs');
  perform pg_temp.taux('AUTRE', 100);
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('AUTRE', 'UN', 2, 1)), 'chantier_introuvable', 'L2-A18 : chantier d''ailleurs');
  perform pg_temp.egal(pg_temp.refus_case(pg_temp.c('A', 'CHB', 2, 1)), 'personne_introuvable', 'L2-A18 : personne d''ailleurs (heures)');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ L2-A15 : ajout seul et cadenas
do $$
declare v_t text;
begin
  foreach v_t in array array['ouvriers_taux', 'heures_saisies'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('update public.%I set taux_ht = 1', v_t)), 'sqlstate:42501', 'L2-A15 : porte : update ' || v_t);
    perform pg_temp.egal(pg_temp.detail_de(format('delete from public.%I', v_t)), 'sqlstate:42501', 'L2-A15 : porte : delete ' || v_t);
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ouvriers_taux (personne_id, taux_ht) values (%L, 100)', pg_temp.id('A'))), 'rentabilite_par_fonction', 'L2-A15 : porte : insert direct');
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.heures_saisies (personne_id, chantier_id, jour, heures, taux_ht, cout_ht) values (%L, %L, current_date, 1, 100, 100)', pg_temp.id('A'), pg_temp.id('UN'))),
                       'rentabilite_par_fonction', 'L2-A15 : porte : insert direct des heures');
end $$;
create or replace function pg_temp.contenu_208() returns text language sql as $$
  select coalesce((select md5(string_agg(to_jsonb(t)::text, E'\n' order by t.ordre)) from public.ouvriers_taux t), '-') || coalesce((select md5(string_agg(to_jsonb(h)::text, E'\n' order by h.ordre)) from public.heures_saisies h), '-')
$$;
grant execute on function pg_temp.contenu_208() to public;
-- Le propriétaire : avec un compte qui passe outre la règle par ligne, le déclencheur refuse ; sans (comme Cloud SQL), la règle « porte seulement » ne lui montre aucune ligne.
-- Dans les deux cas, rien ne change (contenu lu sous porte, avant et après).
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.contenu_208() as avant_proprietaire \gset
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
create or replace function pg_temp.tente(p_sql text) returns text language plpgsql as $$
declare v_n bigint;
begin
  begin
    execute p_sql;
    get diagnostics v_n = row_count;
  exception when others then
    return 'refuse';
  end;
  return case when v_n = 0 then 'aucune ligne' else 'ECRIT' end;
end $$;
do $$
declare v_t text; v_role text; v_attendu text;
begin
  select case when r.rolsuper or r.rolbypassrls then 'refuse' else 'aucune ligne' end into v_attendu from pg_roles r where r.rolname = current_user;
  foreach v_t in array array['ouvriers_taux', 'heures_saisies'] loop
    perform pg_temp.egal(pg_temp.tente(format('update public.%I set taux_ht = 1', v_t)), v_attendu, 'L2-A15 : propriétaire : update ' || v_t);
    perform pg_temp.egal(pg_temp.tente(format('delete from public.%I', v_t)), 'refuse', 'L2-A15 : propriétaire : delete ' || v_t);
    perform pg_temp.egal(exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || v_t)::regclass and g.tgname = v_t || '_ajout_seul' and g.tgenabled = 'O'), true, 'L2-A15 : ajout seul posé sur ' || v_t);
    foreach v_role in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers'] loop
      perform pg_temp.egal(has_table_privilege(v_role, ('public.' || v_t)::regclass, 'select, insert, update, delete, truncate'), false, 'L2-A15 : ' || v_role || ' : rien sur ' || v_t);
    end loop;
  end loop;
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.ouvriers_taux (personne_id, taux_ht) values (%L, 100)', pg_temp.id('A'))), 'rentabilite_par_fonction', 'L2-A15 : propriétaire : insert direct');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.contenu_208(), :'avant_proprietaire', 'L2-A15 : propriétaire : rien n''a changé');
reset role;

-- ------------------------------------------------------------------ L2-A21 : rien dans le journal ; qui, quand, par où sur chaque ligne
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.taux('A', 777.77);
  perform pg_temp.sem(pg_temp.c('A', 'DEUX', 2, 3));
  perform pg_temp.sem(pg_temp.c('A', 'DEUX', 2, 4));
  perform pg_temp.sem(pg_temp.c('A', 'DEUX', 2, 0));
end $$;
reset role;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from pg_policy p where p.polname = 'heures_lecture_reservee' and not p.polpermissive and p.polrelid in ('public.ouvriers_taux'::regclass, 'public.heures_saisies'::regclass)), 2, 'la règle « porte seulement » est posée');
select pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom in ('ouvriers_taux', 'heures_saisies')), 0, 'L2-A21 : aucune ligne du journal');
select pg_temp.egal((select count(*)::int from public.journal_modifications j where coalesce(j.avant::text, '') || coalesce(j.apres::text, '') ~ '(777\.77|2333\.31|3111\.08)'), 0,
                    'L2-A21 : ni le taux ni les coûts nulle part');
set role porte;
select pg_temp.egal((select count(*)::int from public.heures_saisies where taux_ht = 777.77), 3, 'les trois gestes sont bien écrits');
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'zz_socle_journal' and g.tgrelid in ('public.ouvriers_taux'::regclass, 'public.heures_saisies'::regclass)), 0, 'L2-A21 : pas de déclencheur');
select pg_temp.egal((select count(*)::int from (select cree_par, cree_le, par_ou from public.ouvriers_taux union all select cree_par, cree_le, par_ou from public.heures_saisies) x
                      where x.cree_par is null or x.cree_le is null or x.par_ou <> 'ecran'), 0, 'L2-A21 : qui, quand, par où');
reset role;

-- ------------------------------------------------------------------ L2-A20 : deux personnes en même temps (dblink, si le compte des tests peut l'installer)
create temp table deux (possible boolean);
do $$ begin
  begin
    create schema essai_dblink_208;
    create extension dblink schema essai_dblink_208;
    insert into deux values (true);
  exception when others then
    insert into deux values (false);
    raise notice 'L2-A20 : deux connexions sautées : dblink ne peut pas s''installer ici (%) ; le verrou est lu plus bas', sqlerrm;
  end;
end $$;
do $$
declare v_case text; v_r text;
begin
  perform pg_temp.egal((select p.prosrc like '%pg_advisory_xact_lock%heures_saisies:%' from pg_proc p where p.proname = 'enregistrer_heures_semaine'), true, 'L2-A20 : un verrou par espace et semaine');
  if not (select possible from deux) then return; end if;
  v_case := jsonb_build_array(pg_temp.c('B', 'DEUX', 3, 5))::text;
  perform essai_dblink_208.dblink_connect('c2', format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
  perform essai_dblink_208.dblink_exec('c2', 'set app.espace_id = ''espace-a''');
  perform essai_dblink_208.dblink_exec('c2', 'set app.utilisateur = ''bob@exemple.test''');
  perform essai_dblink_208.dblink_exec('c2', 'set app.par_ou = ''ecran''');
  perform essai_dblink_208.dblink_exec('c2', 'set role porte');
  perform essai_dblink_208.dblink_exec('c2', 'set lock_timeout = ''15s''');
  perform essai_dblink_208.dblink_exec('c2', 'set statement_timeout = ''30s''');
  perform essai_dblink_208.dblink_exec('c2', 'begin');
  select t.r into v_r from essai_dblink_208.dblink('c2', format('select public.enregistrer_heures_semaine(%L::date, %L::jsonb, ''bob@exemple.test'')::text', pg_temp.lundi(), v_case)) as t(r text);
  -- La 1re n'a pas validé : la 2e envoie la même case sans attendre le résultat, puis la 1re valide.
  perform essai_dblink_208.dblink_connect('c3', format('host=%s port=%s dbname=%s user=%s', split_part(current_setting('unix_socket_directories'), ',', 1), current_setting('port'), current_database(), current_user));
  perform essai_dblink_208.dblink_exec('c3', 'set app.espace_id = ''espace-a''');
  perform essai_dblink_208.dblink_exec('c3', 'set app.utilisateur = ''carl@exemple.test''');
  perform essai_dblink_208.dblink_exec('c3', 'set app.par_ou = ''ecran''');
  perform essai_dblink_208.dblink_exec('c3', 'set role porte');
  perform essai_dblink_208.dblink_exec('c3', 'set lock_timeout = ''15s''');
  perform essai_dblink_208.dblink_send_query('c3', format('select public.enregistrer_heures_semaine(%L::date, %L::jsonb, ''carl@exemple.test'')::text', pg_temp.lundi(),
                                                          jsonb_build_array(pg_temp.c('B', 'DEUX', 3, 6))));
  perform pg_sleep(0.5);
  perform pg_temp.egal(essai_dblink_208.dblink_is_busy('c3'), 1, 'L2-A20 : la 2e attend');
  perform essai_dblink_208.dblink_exec('c2', 'commit');
  select t.r into v_r from essai_dblink_208.dblink_get_result('c3') as t(r text);
  perform pg_temp.egal(v_r::jsonb ->> 'ecrites', '1', 'L2-A20 : la 2e passe sans erreur');
  perform essai_dblink_208.dblink_disconnect('c2');
  perform essai_dblink_208.dblink_disconnect('c3');
  perform pg_temp.egal((select v.heures from public.v_heures_saisies v where v.personne_id = pg_temp.id('B') and v.chantier_id = pg_temp.id('DEUX') and v.jour = pg_temp.lundi() + 3), 6.00, 'L2-A20 : la dernière fait foi');
end $$;
do $$ begin if (select possible from deux) then drop extension dblink; drop schema essai_dblink_208; end if; end $$;

-- ------------------------------------------------------------------ L2-A22 : la voie de n8n ne lit aucun taux ni coût
set role robot_reflets;
select pg_temp.devant('espace-a', 'n8n', 'n8n');
do $$
declare v text;
begin
  foreach v in array array['ouvriers_taux', 'heures_saisies', 'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes', 'v_rentabilite_chantiers'] loop
    perform pg_temp.egal(pg_temp.detail_de(format('select * from public.%I', v)), 'sqlstate:42501', 'L2-A22 : ' || v);
  end loop;
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where table_nom in ('ouvriers_taux', 'heures_saisies')), 0, 'L2-A22 : rien de 208 au journal lisible');
end $$;
reset role;

-- ------------------------------------------------------------------ L2-A16, L2-A19 : les droits et les rejeux
create or replace function pg_temp.schema_208() returns text language sql as $$
  select string_agg(x, E'\n' order by x) from (
    select format('rel|%s|%s|%s', c.relname, c.relkind, case when c.relkind = 'v' then md5(pg_get_viewdef(c.oid)) end) as x from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'i')
    union all select format('col|%s|%s|%s|%s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull) from pg_attribute a join pg_class c on c.oid = a.attrelid
     where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
    union all select format('con|%s|%s|%s', c.relname, k.conname, pg_get_constraintdef(k.oid)) from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = 'public'::regnamespace
    union all select format('dec|%s|%s', c.relname, pg_get_triggerdef(g.oid)) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal
    union all select format('regle|%s|%s|%s|%s|%s', tablename, policyname, permissive, qual, with_check) from pg_policies where schemaname = 'public'
    union all select format('fn|%s|%s', p.oid::regprocedure, md5(p.prosrc)) from pg_proc p where p.pronamespace = 'public'::regnamespace
    union all select format('droit|%s|%s|%s', c.relname, r.r, p.p) from pg_class c cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(p) where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and has_table_privilege(r.r, c.oid, p.p)
    union all select format('droitfn|%s|%s', p.oid::regprocedure, r.r) from pg_proc p cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
     where p.pronamespace = 'public'::regnamespace and has_function_privilege(r.r, p.oid, 'execute')) s
$$;
create or replace function pg_temp.droits_208() returns text language sql as $$
  select coalesce(string_agg(x, ' ' order by x), '') from (
    select r.r || ':' || c.relname || ':' || p.p as x from pg_class c
      cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relname in ('ouvriers_taux', 'heures_saisies', 'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes') and has_table_privilege(r.r, c.oid, p.p)
    union all
    select r.r || ':' || p.proname from pg_proc p cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r(r)
     where p.pronamespace = 'public'::regnamespace and p.proname in ('poser_taux_personne', 'enregistrer_heures_semaine') and has_function_privilege(r.r, p.oid, 'execute')) s
$$;
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select count(*) as nt from public.ouvriers_taux \gset
select count(*) as nh from public.heures_saisies \gset
reset role;
select pg_temp.egal(:nt > 0 and :nh > 0, true, 'des lignes à garder');
create temp table avant208 as select pg_temp.schema_208() as s, pg_temp.droits_208() as d, :nt::bigint as nt, :nh::bigint as nh;
grant select on avant208 to public;
select pg_temp.egal((select d from avant208),
  'porte:enregistrer_heures_semaine porte:heures_saisies:INSERT porte:heures_saisies:SELECT porte:ouvriers_taux:INSERT porte:ouvriers_taux:SELECT porte:poser_taux_personne porte:v_heures_saisies:SELECT porte:v_heures_saisies_personnes:SELECT porte:v_ouvriers:SELECT',
  'L2-A16 : les droits exacts');
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_208() = (select s from avant208), true, 'L2-A19 : 208 deux fois : même base');
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_208() = (select s from avant208), true, 'L2-A19 : 187, 207, 208 : même base');
\ir ../scripts/208-revenir.sql
\ir ../scripts/208-revenir.sql
select pg_temp.egal(pg_temp.droits_208(), '', 'L2-A16 : après 208-revenir : porte non plus n''a rien');
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_208() = (select s from avant208), true, 'L2-A19 : 208-revenir puis 208 : même base');
\ir ../scripts/207-revenir.sql
select pg_temp.egal(to_regclass('public.v_heures_saisies') is null and pg_temp.droits_208() = '', true, 'L2-A19 : 207-revenir joue 208-revenir');
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.schema_208() = (select s from avant208), true, 'L2-A19 : 207-revenir puis 207 puis 208 : même base');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
select pg_temp.egal(pg_temp.droits_208(), (select d from avant208), 'L2-A16 : après un rejeu de 007, 187, 207, 208');
select pg_temp.egal((select count(*)::int from pg_trigger g where g.tgname = 'zz_socle_journal' and g.tgrelid in ('public.ouvriers_taux'::regclass, 'public.heures_saisies'::regclass)), 0, 'L2-A21 : après les rejeux : pas de journal');
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*) from public.ouvriers_taux), (select nt from avant208), 'L2-A19 : les taux restent');
select pg_temp.egal((select count(*) from public.heures_saisies), (select nh from avant208), 'L2-A19 : les heures restent');
reset role;
-- Après 007 SEUL (droits larges redonnés), la règle par ligne tient : n8n lit 0 ligne des deux tables ; porte lit toujours les siennes.
\ir ../migrations/007_droits_et_registre.sql
set role robot_reflets;
select pg_temp.devant('espace-a', 'n8n', 'n8n');
select pg_temp.egal(has_table_privilege('public.heures_saisies', 'select') and has_table_privilege('public.ouvriers_taux', 'select'), true, 'après 007 seul : le droit de lire est bien redonné');
select pg_temp.egal((select count(*)::int from public.ouvriers_taux) + (select count(*)::int from public.heures_saisies), 0, 'après 007 seul : n8n lit 0 ligne');
reset role;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*) from public.heures_saisies), (select nh from avant208), 'après 007 seul : porte lit toujours');
reset role;
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/207_logiciel_chantier.sql
\ir ../migrations/208_heures_saisies.sql
\ir ../migrations/221_nom_chantier_logiciel.sql
\ir ../migrations/223_chantier_infos_logiciel.sql
\echo 208 : L2-A1 à L2-A22 : vert
