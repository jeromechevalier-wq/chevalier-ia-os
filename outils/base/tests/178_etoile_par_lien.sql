-- 178 : L'ÉTOILE D'UN LIEN ET SA SUITE DE VALIDATIONS (suite de 177). Données INVENTÉES seulement, exemples à 100 €. Critères EL-B1 à EL-B9. Les aides sont celles du test 177.
-- Chaque geste est un ordre séparé quand la date du lien compte (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Rejeu, dans l'ordre écrit : 007, 136, 158, 166, 175, 177 puis 178 (deux fois : rejouable).
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir aides.inc

create or replace function pg_temp.devant(p_espace text, p_qui text, p_par_ou text default 'ecran') returns void language plpgsql as $$
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', coalesce(p_par_ou, ''), false);
end $$;
create or replace function pg_temp.detail_de(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_d = pg_exception_detail;
    return coalesce(nullif(v_d, ''), 'sqlstate:' || sqlstate);
  end;
  return 'ok';
end $$;
create temp table p178 (nom text primary key, id uuid);
grant select, insert, update on p178 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p178 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p178 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
create or replace function pg_temp.lg(p_des text) returns jsonb language sql as $$
  select jsonb_build_object('reference_fournisseur', 'R-' || p_des, 'designation', p_des, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)
$$;
-- s(lettre) : le SIREN inventé du Fournisseur A ou B dans l'espace courant.
create or replace function pg_temp.s(p text) returns text language sql as $$
  select pg_temp.siren('74' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || case p when 'A' then '1' else '2' end)
$$;
-- fa(nom, fournisseur, textes) : une facture « à valider » du Fournisseur A ou B (par son SIREN lu ; null = aucun SIREN lu), un bon « BL-i » à 100 € par texte de chantier.
create or replace function pg_temp.fa(p_nom text, p_f text, p_textes text[]) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_textes, 1);
  v_siren text := case when p_f is not null then pg_temp.s(p_f) end;
begin
  select jsonb_agg(pg_temp.lg('Article ' || i) order by i),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', 'BL-' || i, 'premiere_ligne', i, 'derniere_ligne', i, 'chantier', p_textes[i])) order by i)
    into v_l, v_b from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, current_date - 3, 100 * n, 0, 100 * n, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', v_siren), 'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, v_l, 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
create or replace function pg_temp.ordre(p_f uuid, p_niveau text, p_bon text) returns bigint language sql as $$
  select e.ordre from public.v_affectation_endroits e where e.facture_id = p_f and e.question = 'ou' and e.niveau = p_niveau and e.bon_numero is not distinct from p_bon and e.ligne_id is null
$$;
-- aff(facture, niveau, bon, réponse, chantier) : affecter comme l'écran, au nom de la personne de la session.
create or replace function pg_temp.aff(p_f uuid, p_niveau text, p_bon text, p_reponse text, p_ch uuid default null) returns jsonb language sql as $$
  select public.affecter_facture(p_f, 'ou', p_niveau, p_bon, null, null, p_reponse, p_ch, null, null, pg_temp.ordre(p_f, p_niveau, p_bon),
                                 (select i.chantier_id from public.factures_identite i where i.id = p_f), current_setting('app.utilisateur'))
$$;
-- prop(facture, bon) : « source:chantier » (le chantier par son nom de test) ou « -:raison ».
create or replace function pg_temp.prop(p_f uuid, p_bon text) returns text language sql as $$
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_bons v where v.facture_id = p_f and v.bon_numero = p_bon
$$;
create or replace function pg_temp.n() returns integer language sql as $$ select count(*)::integer from public.noms_chantiers_lus $$;
-- hors(table, sql) : une écriture directe, gardes éteints le temps de l'ordre (préparer un état d'avant).
create or replace function pg_temp.hors(p_table text, p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  execute format('alter table public.%I disable trigger user', p_table);
  execute p_sql;
  execute format('alter table public.%I enable trigger user', p_table);
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
-- ft(nom, fournisseur, texte de tête, bons) : une facture d'une ligne à 100 €, avec le nom de chantier de tête (null : aucun) et l'analyse des bons donnée telle quelle (null : aucun bon).
create or replace function pg_temp.ft(p_nom text, p_f text, p_tete text, p_bons jsonb default null, p_plus jsonb default '{}') returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, current_date - 3, 100, 0, 100, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', '[100]'::jsonb,
                                               'adresse_travaux', p_tete, 'bons', p_bons)) || p_plus)
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(pg_temp.lg('Article 1')), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- propf(facture) : la proposition sur « Toute la facture », comme prop pour un bon ; vide : la facture n'est pas dans la vue.
create or replace function pg_temp.propf(p_f uuid) returns text language sql as $$
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_factures v where v.facture_id = p_f
$$;
-- ret(texte) : les écritures en vigueur de ce nom, « fournisseur>chantier ».
create or replace function pg_temp.ret(p_texte text) returns text language sql as $$
  select string_agg((select split_part(p.nom, '/', 2) from p178 p where p.id = n.fournisseur_id) || '>' || (select split_part(p.nom, '/', 2) from p178 p where p.id = n.chantier_id), ' ' order by n.cree_le, n.id)
    from public.noms_chantiers_lus n where n.cle = public.norme_nom_chantier(p_texte) and n.archive_le is null
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ Deux espaces : Fournisseurs A et B (une agence chacun), chantiers X et Y en cours, T terminé, D1 et D2 de même nom
reset role;
set role porte;
do $$
declare e text; f text; x record; c text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    foreach f in array array['A', 'B'] loop
      select y.agence_id, y.entreprise_id into x
        from public.creer_agence_et_fournisseur(pg_temp.siret(pg_temp.s(f)), null, 'Fournisseur ' || f, 'Agence ' || f, 'Ville', current_setting('app.utilisateur')) y;
      perform pg_temp.garder('F' || f, x.entreprise_id);
      perform pg_temp.garder('AG' || f, x.agence_id);
    end loop;
    foreach c in array array['X', 'Y'] loop
      perform pg_temp.garder(c, public.creer_chantier('Essai178 ' || c, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Essai178 T', null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D1', public.creer_chantier('Essai178 Double', null, 'Client 1', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D2', public.creer_chantier('essai178 double', null, 'Client 2', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- cpt(texte) : « case choix validés/autres étoile » d'un lien en vigueur, comme la table des Réglages.
create or replace function pg_temp.cpt(p_texte text) returns text language sql as $$
  select string_agg(v.case_code || ' ' || coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = v.choix_id), '?') || ' ' || v.nb_valides || '/' || v.nb_autres || ' ' || v.mode_ia, ' ; ' order by v.fournisseur_nom, v.case_code)
    from public.v_choix_ia_retenus v where public.norme_nom_chantier(v.ecrit) = public.norme_nom_chantier(p_texte)
$$;
-- fd(nom, fournisseur, dépôt, siret) : une facture qui imprime un dépôt (null : aucun) et un SIRET.
create or replace function pg_temp.fd(p_nom text, p_f text, p_depot jsonb, p_siret text default null) returns uuid language sql as $$
  select pg_temp.ft(p_nom, p_f, null, null, jsonb_strip_nulls(jsonb_build_object('depot', p_depot, 'fournisseur', jsonb_build_object('siren', pg_temp.s(p_f), 'siret', p_siret))))
$$;
-- ag(facture, agence, proposée) : choisir l'agence comme l'écran, qui dit ce qu'il proposait (« aucune », un nom de test, ou null : pas dit).
create or replace function pg_temp.ag(p_f uuid, p_ag text, p_prop text default 'aucune') returns text language sql as $$
  select public.poser_agence_facture_proposee(p_f, (select i.etablissement_id from public.factures_identite i where i.id = p_f), pg_temp.id(p_ag),
           case when p_prop = 'aucune' then p_prop else pg_temp.id(p_prop)::text end, current_setting('app.utilisateur')) ->> 'ok'
$$;
create or replace function pg_temp.propa(p_f uuid) returns text language sql as $$
  select v.endroit || ' ' || coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = v.agence_proposee_id), '-') || ':' || coalesce(v.raison, '') from public.v_agences_lues_factures v where v.facture_id = p_f
$$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() and p.proname in ('cpt', 'fd', 'ag', 'propa') loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ declare n int; v text; begin   -- une deuxième agence du Fournisseur A
  for n in 50..99 loop v := pg_temp.s('A') || '000' || n; exit when public.luhn_valide(v); end loop;
  perform pg_temp.garder('AG2', (select a.agence_id from public.creer_agence_et_fournisseur(v, pg_temp.s('A'), 'Fournisseur A', 'Agence Deux', 'Ville', 'alice@exemple.test') a));
end $$;
-- li(facture, case, endroit) : « lien|sans choix étoile suite retenable » de la vue de la fiche ; vide : aucun texte lu à cet endroit.
create or replace function pg_temp.li(p_f uuid, p_case text, p_endroit text) returns text language sql as $$
  select coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = v.choix_id), 'sans') || ' ' || coalesce(v.mode_ia, '-') || ' ' || v.validations_de_suite || ' ' || v.retenable
    from public.v_liens_ia_facture v where v.facture_id = p_f and v.case_code = p_case and v.endroit = p_endroit
$$;
create or replace function pg_temp.lien(p_f uuid, p_case text, p_endroit text) returns uuid language sql as $$
  select v.lien_id from public.v_liens_ia_facture v where v.facture_id = p_f and v.case_code = p_case and v.endroit = p_endroit
$$;

-- ------------------------------------------------------------------ EL-B1 : la vue de la fiche : texte sans lien, dépôt, fournisseur inconnu, texte de tête, agence
select pg_temp.fa('E1', 'A', array['Arthur', 'DEPOT', null]);
select pg_temp.egal(pg_temp.li(pg_temp.id('E1'), 'chantier', 'bon:BL-1'), 'sans - 0 true', 'EL-B1 : texte lu sans lien, un choix peut être retenu');
select pg_temp.egal(pg_temp.li(pg_temp.id('E1'), 'chantier', 'bon:BL-2'), 'sans - 0 false', 'EL-B1 : « Dépôt » ne se retient pas');
select pg_temp.egal(pg_temp.li(pg_temp.id('E1'), 'chantier', 'bon:BL-3'), null::text, 'EL-B1 : rien de lu : aucune ligne');
select pg_temp.egal(pg_temp.li(pg_temp.fa('E1b', null, array['Arthur']), 'chantier', 'bon:BL-1'), 'sans - 0 false', 'EL-B1 : fournisseur inconnu : rien ne se retient');
select pg_temp.egal(pg_temp.li(pg_temp.ft('E1c', 'A', 'Arthur'), 'chantier', 'facture'), 'sans - 0 true', 'EL-B1 : le nom lu en tête');
select pg_temp.fd('E1d', 'A', '{"code_postal": "04100", "ville": "Valmoran"}');
select pg_temp.egal(pg_temp.li(pg_temp.id('E1d'), 'agence', 'facture'), 'sans - 0 true', 'EL-B1 : le dépôt lu pour l''agence');

-- ------------------------------------------------------------------ EL-B2 : la suite : apprendre ne compte pas ; trois validations = 3 ; un autre choix remet à zéro
select pg_temp.aff(pg_temp.id('E1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E1'), 'chantier', 'bon:BL-1'), 'X manuel 0 true', 'EL-B2 : appris');
select pg_temp.fa('E2', 'A', array['Arthur', 'arthur', 'ARTHUR']);
select pg_temp.aff(pg_temp.id('E2'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.aff(pg_temp.id('E2'), 'bon', 'BL-2', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E2'), 'chantier', 'bon:BL-3'), 'X manuel 2 true', 'EL-B2 : deux de suite');
select pg_temp.aff(pg_temp.id('E2'), 'bon', 'BL-3', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E2'), 'chantier', 'bon:BL-3'), 'X manuel 3 true', 'EL-B2 : trois de suite');
select pg_temp.fa('E3', 'A', array['Arthur', 'Arthur']);
select pg_temp.aff(pg_temp.id('E3'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E3'), 'chantier', 'bon:BL-1'), 'X manuel 0 true', 'EL-B2 : un autre choix : la suite repart de zéro, le lien ne bouge pas');
select pg_temp.aff(pg_temp.id('E3'), 'bon', 'BL-2', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E3'), 'chantier', 'bon:BL-1'), 'X manuel 1 true', 'EL-B2 : une de suite');

-- ------------------------------------------------------------------ EL-B3 : « Non » (redire « je valide moi-même ») remet la suite à zéro sans toucher aux compteurs
select public.regler_mode_choix_ia(pg_temp.lien(pg_temp.id('E3'), 'chantier', 'bon:BL-1'), 'manuel', 'manuel');
select pg_temp.egal(pg_temp.li(pg_temp.id('E3'), 'chantier', 'bon:BL-1'), 'X manuel 0 true', 'EL-B3 : la question ne revient pas tout de suite');
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 4/1 manuel', 'EL-B3 : les deux compteurs restent');

-- ------------------------------------------------------------------ EL-B4 : « auto » : retenu ; tant que la passe n'est pas venue, la case est proposée ; le lien ne change jamais tout seul
select public.regler_mode_choix_ia(pg_temp.lien(pg_temp.id('E3'), 'chantier', 'bon:BL-1'), 'auto', 'manuel');
select pg_temp.fa('E4', 'A', array['Arthur']);
select pg_temp.egal(pg_temp.li(pg_temp.id('E4'), 'chantier', 'bon:BL-1'), 'X auto 0 true', 'EL-B4 : l''étoile pleine est retenue');
select pg_temp.egal((select v.chantier_propose_id from public.v_chantiers_lus_bons v where v.facture_id = pg_temp.id('E4')), pg_temp.id('X'), 'EL-B4 : proposé');
select pg_temp.egal((select count(*)::int from public.affectations_achats a where a.facture_id = pg_temp.id('E4')), 0, 'EL-B4 : rien n''est écrit avant la passe');
select pg_temp.aff(pg_temp.id('E4'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.li(pg_temp.id('E4'), 'chantier', 'bon:BL-1'), 'X auto 0 true', 'EL-B4 : un autre choix ne change ni le lien ni son étoile');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', pg_temp.lien(pg_temp.id('E4'), 'chantier', 'bon:BL-1'), 'sans_ia', 'manuel')), 'a_change', 'EL-B4 : réglage vu périmé');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', pg_temp.lien(pg_temp.id('E4'), 'chantier', 'bon:BL-1'), 'toujours', 'auto')), 'mode_invalide', 'EL-B4 : réglage inconnu');
select pg_temp.devant('espace-a', 'alice@exemple.test', 'n8n');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', pg_temp.lien(pg_temp.id('E4'), 'chantier', 'bon:BL-1'), 'manuel', 'auto')), 'voie_refusee', 'EL-B4 : jamais n8n');
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ EL-B5 : l'agence : appris, puis trois validations, puis étoile éteinte
select pg_temp.ag(pg_temp.id('E1d'), 'AGA', 'aucune');
select pg_temp.egal(pg_temp.li(pg_temp.id('E1d'), 'agence', 'facture'), 'AGA manuel 0 true', 'EL-B5 : appris');
do $$ declare i int; begin
  for i in 1..3 loop
    perform pg_temp.fd('E5' || i, 'A', '{"code_postal": "04100", "ville": "Valmoran"}');
    perform pg_temp.ag(pg_temp.id('E5' || i), 'AGA', 'AGA');
  end loop;
end $$;
select pg_temp.egal(pg_temp.li(pg_temp.id('E53'), 'agence', 'facture'), 'AGA manuel 3 true', 'EL-B5 : trois de suite');
select public.regler_mode_choix_ia(pg_temp.lien(pg_temp.id('E53'), 'agence', 'facture'), 'sans_ia', 'manuel');
select pg_temp.egal(pg_temp.propa(pg_temp.fd('E6', 'A', '{"code_postal": "04100", "ville": "Valmoran"}')), 'depot -:sans_ia', 'EL-B5 : étoile éteinte : rien de proposé');
select pg_temp.egal(pg_temp.li(pg_temp.id('E6'), 'agence', 'facture'), 'AGA sans_ia 3 true', 'EL-B5 : la fiche voit l''étoile éteinte');

-- ------------------------------------------------------------------ EL-B8 : le MOTEUR
-- passe() : le passage de la routine, sous la voie et la personne du robot des règles ; rend « cases/factures/erreurs ».
create or replace function pg_temp.passe() returns text language plpgsql as $$
declare v_role text := current_user; r jsonb;
begin
  set role porte;
  perform pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
  r := public.valider_choix_auto(100);
  execute format('set role %I', v_role);
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
  return (r ->> 'cases') || '/' || (r ->> 'factures') || '/' || (r ->> 'erreurs');
end $$;
-- ou(facture, niveau, bon) : « chantier réponse auteur voie » de la réponse courante.
create or replace function pg_temp.ou(p_f uuid, p_niveau text, p_bon text) returns text language sql as $$
  select concat_ws(' ', (select split_part(p.nom, '/', 2) from p178 p where p.id = e.chantier_id), e.reponse, e.cree_par, e.par_ou) from public.v_affectation_endroits e
   where e.facture_id = p_f and e.question = 'ou' and e.niveau = p_niveau and e.bon_numero is not distinct from p_bon
$$;
create or replace function pg_temp.agence(p_f uuid) returns text language sql as $$
  select coalesce((select split_part(p.nom, '/', 2) from p178 p where p.id = i.etablissement_id and p.nom like '%/AG%'), '-') || ' ' || coalesce((select v.pose_par from public.v_agences_posees v where v.facture_id = i.id), '-')
    from public.factures_identite i where i.id = p_f
$$;
create or replace function pg_temp.cle(p_f uuid, p_case text, p_endroit text, p_mode text) returns void language sql as $$
  select public.regler_mode_choix_ia(v.lien_id, p_mode, v.mode_ia) from public.v_liens_ia_facture v where v.facture_id = p_f and v.case_code = p_case and v.endroit = p_endroit
$$;
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : E4 a déjà le choix d''une personne ; E1 à E3, arrivées avant l''étoile, ne bougent pas');
select pg_temp.egal(pg_temp.ou(pg_temp.id('E4'), 'bon', 'BL-1'), 'Y chantier alice@exemple.test ecran', 'EL-B8 : le choix d''une personne reste');
-- Un bon, puis sa trace, et rien d'appris ni de compté.
select pg_temp.fa('M1', 'A', array['Arthur', 'Inconnu', 'DEPOT']);
create temp table avant_passe as select (select count(*) from public.choix_ia_verdicts) as v, (select count(*) from public.noms_chantiers_lus) as n;
grant select on avant_passe to public;
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'EL-B8 : une seule case remplie');
select pg_temp.egal(pg_temp.ou(pg_temp.id('M1'), 'bon', 'BL-1'), 'X chantier robot:regles robot:regles', 'EL-B8 : posé sans clic, au nom de l''automatique');
select pg_temp.egal(pg_temp.ou(pg_temp.id('M1'), 'bon', 'BL-2'), null::text, 'EL-B8 : texte sans lien : rien');
select pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.facture_id = pg_temp.id('M1') and v.chantier_id = pg_temp.id('X') and v.ou_vient_de = 'bon'), 1, 'EL-B8 : la ligne du bon suit');
select pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = pg_temp.id('M1') and j.qui = 'robot:regles' and j.apres ->> 'automatique' = 'true' and j.apres ->> 'texte_lu' = 'Arthur'), 1, 'EL-B8 : au journal');
select pg_temp.egal((select a.v = (select count(*) from public.choix_ia_verdicts) and a.n = (select count(*) from public.noms_chantiers_lus) from avant_passe a), true, 'EL-B8 : rien d''appris, rien de compté');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : rejouable');
-- Défaire : la personne remet le bon « Comme au-dessus » ; l'automatique n'y revient jamais.
select pg_temp.aff(pg_temp.id('M1'), 'bon', 'BL-1', 'comme_au_dessus');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : défait par une personne : jamais reposé');
select pg_temp.egal(pg_temp.ou(pg_temp.id('M1'), 'bon', 'BL-1'), 'comme_au_dessus alice@exemple.test ecran', 'EL-B8 : le geste de la personne reste');
-- Une personne a déjà répondu : pour toute la facture (même « À choisir »), pour une ligne du bon, ou par le chantier relié. Facture rejetée, archivée.
select pg_temp.fa('M2', 'A', array['Arthur']);
select pg_temp.aff(pg_temp.id('M2'), 'facture', null, 'aucun');
select pg_temp.fa('M3', 'A', array['Arthur']);
select pg_temp.aff(pg_temp.id('M3'), 'facture', null, 'aucun');
select pg_temp.aff(pg_temp.id('M3'), 'facture', null, 'a_choisir');
select pg_temp.fa('M4', 'A', array['Arthur']);
select public.affecter_facture(pg_temp.id('M4'), 'ou', 'ligne', null, (select l.id from public.lignes_facture_detail l where l.facture_id = pg_temp.id('M4')), 1, 'stock', null, null, null, null, null, 'alice@exemple.test');
select pg_temp.fa('M5', 'A', array['Arthur']);
select public.rejeter_facture(pg_temp.id('M5'), 'erreur', 'Pièce de travers', null, 'a_valider', 'alice@exemple.test');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : choix d''une personne ou pièce rejetée : rien');
select pg_temp.egal((select count(*)::int from public.affectations_achats a where a.facture_id = pg_temp.id('M5')), 0, 'EL-B8 : rien sur une pièce rejetée');
-- Toute la facture (nom lu en tête) : la réponse, et le chantier de la facture qui suit (167 si elle est là).
select pg_temp.ft('M6', 'A', 'Arthur');
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'EL-B8 : le nom lu en tête');
select pg_temp.egal(pg_temp.ou(pg_temp.id('M6'), 'facture', null), 'X chantier robot:regles robot:regles', 'EL-B8 : toute la facture');
-- Étoile rendue « moi-même », puis chantier fermé : plus rien.
select pg_temp.cle(pg_temp.id('M6'), 'chantier', 'facture', 'manuel');
select pg_temp.fa('M7', 'A', array['Arthur']);
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : étoile « moi-même » : rien');
select pg_temp.cle(pg_temp.id('M7'), 'chantier', 'bon:BL-1', 'auto');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : M7 est arrivée avant l''étoile : elle reste proposée');
select pg_temp.fa('M8', 'A', array['Arthur']);
select pg_temp.hors('chantiers', format('update public.chantiers set statut = ''termine'' where id = %L', pg_temp.id('X')));
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B8 : chantier terminé : rien');
select pg_temp.hors('chantiers', format('update public.chantiers set statut = ''en_cours'' where id = %L', pg_temp.id('X')));
-- « Sans IA » réglé chez ce fournisseur par l'ancien cadre (088) : il repasse en « manuel » comme tout le monde ; proposé, et l'étoile du lien décide.
insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ('achatsfactures', 'chantier', 'fournisseur', pg_temp.id('FA')::text, 'sans_ia');
select pg_temp.egal(public.case_sans_ia('chantier', pg_temp.id('FA')), false, 'EL-B6 : l''étoile est portée par le lien');
select pg_temp.egal((select v.chantier_propose_id from public.v_chantiers_lus_bons v where v.facture_id = pg_temp.id('M8')), pg_temp.id('X'), 'EL-B6 : proposé malgré l''ancien réglage');
select pg_temp.egal(pg_temp.passe(), '1/1/0', 'EL-B8 : le chantier rouvert et l''étoile automatique : rempli');
-- L'étoile est UNE pour tout l'espace : un autre compte la change, et cela vaut pour tous.
select pg_temp.devant('espace-a', 'carole@exemple.test');
select pg_temp.cle(pg_temp.id('M8'), 'chantier', 'bon:BL-1', 'manuel');
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.fa('M9', 'A', array['Arthur']);
select pg_temp.egal(pg_temp.li(pg_temp.id('M9'), 'chantier', 'bon:BL-1') || ' ' || pg_temp.passe(), 'X manuel 0 true 0/0/0', 'EL-B8 : le réglage d''un autre compte vaut pour tous');

-- ------------------------------------------------------------------ EL-B9 : le moteur et l'agence ; qui peut l'appeler
select pg_temp.cle(pg_temp.id('E53'), 'agence', 'facture', 'auto');
select pg_temp.egal(pg_temp.passe(), '0/0/0', 'EL-B9 : E6 est arrivée avant l''étoile');
select pg_temp.fd('N1', 'A', '{"code_postal": "04100", "ville": "Valmoran"}');
select pg_temp.fd('N2', 'A', '{"code_postal": "04100", "ville": "Valmoran"}');
select pg_temp.fd('N3', 'A', '{"code_postal": "04100", "ville": "Valmoran"}');
select public.rejeter_facture(pg_temp.id('N3'), 'erreur', 'Pièce de travers', null, 'a_valider', 'alice@exemple.test');
select pg_temp.egal(pg_temp.passe(), '2/2/0', 'EL-B9 : deux agences posées, pas celle de la pièce rejetée');
select pg_temp.egal(pg_temp.agence(pg_temp.id('N1')) || ' / ' || pg_temp.agence(pg_temp.id('N3')), 'AGA robot:regles / - -', 'EL-B9 : l''auteur est l''automatique');
select pg_temp.egal((select public.statut_de_facture(pg_temp.id('N1'))::text), 'a_valider', 'EL-B9 : la facture n''est pas validée pour autant');
select pg_temp.egal(pg_temp.li(pg_temp.id('N1'), 'agence', 'facture'), 'AGA auto 3 true', 'EL-B9 : la suite ne bouge pas');
select public.poser_agence_facture(pg_temp.id('N1'), pg_temp.id('AGA'), null, 'alice@exemple.test');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.agence(pg_temp.id('N1')), '0/0/0 - -', 'EL-B9 : retirée par une personne : jamais reposée');
select public.poser_agence_facture(pg_temp.id('N2'), pg_temp.id('AGA'), pg_temp.id('AG2'), 'alice@exemple.test');
select pg_temp.egal(pg_temp.passe() || ' ' || pg_temp.agence(pg_temp.id('N2')), '0/0/0 AG2 alice@exemple.test', 'EL-B9 : remplacée par une personne : son choix reste');
select pg_temp.egal(pg_temp.li(pg_temp.id('N2'), 'agence', 'facture'), 'AGA auto 0 true', 'EL-B9 : « autre choix » compté ; le lien et l''étoile ne bougent pas');
-- Seulement le robot des règles, par sa voie ; une écriture directe d'une réponse au nom de l'automatique reste fermée.
select pg_temp.egal(pg_temp.detail_de('select public.valider_choix_auto(10)'), 'voie_refusee', 'EL-B9 : pas une personne');
select pg_temp.egal(pg_temp.detail_de(format('select public.valider_choix_auto_facture(%L)', pg_temp.id('N1'))), 'voie_refusee', 'EL-B9 : pas une personne (une facture)');
select pg_temp.devant('espace-a', 'robot:regles', 'robot:regles');
select pg_temp.egal(pg_temp.detail_de(format('insert into public.affectations_achats (facture_id, question, niveau, reponse) values (%L, ''ou'', ''facture'', ''stock'')', pg_temp.id('N1'))), 'affectation_hors_fonction', 'EL-B9 : pas d''écriture directe');
select set_config('app.choix_auto', '1', false);
select pg_temp.egal(pg_temp.detail_de(format('insert into public.affectations_achats (facture_id, question, niveau, reponse) values (%L, ''ou'', ''facture'', ''stock'')', pg_temp.id('N1'))), 'affectation_hors_fonction', 'EL-B9 : un chantier seulement');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, ''manuel'', ''auto'')', pg_temp.lien(pg_temp.id('N1'), 'agence', 'facture'))), 'voie_refusee', 'EL-B9 : le robot ne règle aucune étoile');
select set_config('app.choix_auto', '', false);
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.cle(pg_temp.id('N1'), 'agence', 'facture', 'sans_ia');

-- ------------------------------------------------------------------ EL-B6 : droits ; autre espace
do $$ declare r text; begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_liens_ia_facture', 'select') and has_column_privilege('porte', 'public.noms_chantiers_lus', 'suite_depuis', 'update'), true, 'EL-B6 : la porte');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_liens_ia_facture', 'select') or has_function_privilege(r, 'public.regler_mode_choix_ia(uuid, text, text)', 'execute')
      or has_function_privilege(r, 'public.valider_choix_auto(integer)', 'execute') or has_function_privilege(r, 'public.valider_choix_auto_facture(uuid)', 'execute'), false, 'EL-B6 : ' || r || ' : rien');
  end loop;
end $$;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_liens_ia_facture v where v.lien_id is not null), 0, 'EL-B6 : l''autre espace ne voit rien');
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ EL-B7 : retour arrière (deux fois) puis réinstallation : aucune ligne perdue
create temp table avant178 as select n.id, n.mode_ia, n.suite_depuis from public.noms_chantiers_lus n;
grant select on avant178 to public;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/178-revenir.sql
\ir ../scripts/178-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(has_table_privilege('porte', 'public.v_liens_ia_facture', 'select'), false, 'EL-B7 : la fiche se replie');
select pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', (select a.id from avant178 a where a.mode_ia = 'sans_ia' limit 1), 'auto', 'sans_ia')), 'auto_indisponible', 'EL-B7 : 177 seule refuse « auto »');
select pg_temp.egal(has_function_privilege('porte', 'public.valider_choix_auto(integer)', 'execute'), false, 'EL-B7 : le moteur est arrêté');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/178_etoile_par_lien.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from avant178 a join public.noms_chantiers_lus n using (id) where n.mode_ia = a.mode_ia and n.suite_depuis = a.suite_depuis), (select count(*)::int from avant178), 'EL-B7 : aucune ligne changée');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
