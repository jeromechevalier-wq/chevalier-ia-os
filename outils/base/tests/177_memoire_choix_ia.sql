-- 177 : LA MÉMOIRE COMMUNE DES PROPOSITIONS (chantiers et agences), SES DEUX COMPTEURS ET SON ÉTOILE. Données INVENTÉES seulement, exemples à 100 €. Critères MC-1 à MC-9.
-- Chaque geste est un ordre séparé quand la date du lien compte (now() est la même dans un bloc). Ces tests ne font PAS partie de la coche GitHub « Tests ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Rejeu, dans l'ordre écrit dans l'en-tête de 177 : 007, 136, 158, 166, 175 puis 177.
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
\ir ../migrations/177_memoire_choix_ia.sql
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
create temp table p177 (nom text primary key, id uuid);
grant select, insert, update on p177 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p177 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p177 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
  select pg_temp.siren('72' || case current_setting('app.espace_id') when 'espace-a' then '1' else '2' end || '000' || case p when 'A' then '1' else '2' end)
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
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p177 p where p.id = v.chantier_propose_id), v.raison)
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
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p177 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_factures v where v.facture_id = p_f
$$;
-- ret(texte) : les écritures en vigueur de ce nom, « fournisseur>chantier ».
create or replace function pg_temp.ret(p_texte text) returns text language sql as $$
  select string_agg((select split_part(p.nom, '/', 2) from p177 p where p.id = n.fournisseur_id) || '>' || (select split_part(p.nom, '/', 2) from p177 p where p.id = n.chantier_id), ' ' order by n.cree_le, n.id)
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
      perform pg_temp.garder(c, public.creer_chantier('Essai177 ' || c, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Essai177 T', null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D1', public.creer_chantier('Essai177 Double', null, 'Client 1', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D2', public.creer_chantier('essai177 double', null, 'Client 2', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- cpt(texte) : « case choix validés/autres étoile » d'un lien en vigueur, comme la table des Réglages.
create or replace function pg_temp.cpt(p_texte text) returns text language sql as $$
  select string_agg(v.case_code || ' ' || coalesce((select split_part(p.nom, '/', 2) from p177 p where p.id = v.choix_id), '?') || ' ' || v.nb_valides || '/' || v.nb_autres || ' ' || v.mode_ia, ' ; ' order by v.fournisseur_nom, v.case_code)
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
  select v.endroit || ' ' || coalesce((select split_part(p.nom, '/', 2) from p177 p where p.id = v.agence_proposee_id), '-') || ':' || coalesce(v.raison, '') from public.v_agences_lues_factures v where v.facture_id = p_f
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

-- ------------------------------------------------------------------ MC-1 : chantier d'un bon : le premier choix apprend et ne compte pas ; garder = validé ; autre chose = autre ; le lien ne bouge pas
select pg_temp.fa('C1', 'A', array['Arthur']); select pg_temp.fa('C2', 'A', array['arthur']); select pg_temp.fa('C3', 'A', array['ARTHUR']);
select pg_temp.aff(pg_temp.id('C1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 0/0 manuel', 'MC-1 : appris, rien de compté, étoile « je valide moi-même »');
select pg_temp.aff(pg_temp.id('C2'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/0 manuel', 'MC-1 : proposition gardée');
select pg_temp.aff(pg_temp.id('C3'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/1 manuel', 'MC-1 : autre choix, et le lien reste vers X');
select pg_temp.egal(pg_temp.prop(pg_temp.fa('C4', 'A', array['Arthur']), 'BL-1'), 'ecriture:X', 'MC-1 : la proposition ne change pas toute seule');
-- MC-2 : changer d'avis déplace l'endroit, « comme la facture » non choisie le retire ; jamais deux fois le même.
select pg_temp.aff(pg_temp.id('C3'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 2/0 manuel', 'MC-2 : finalement gardée');
select pg_temp.aff(pg_temp.id('C3'), 'bon', 'BL-1', 'stock');
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/1 manuel', 'MC-2 : « Stock » est un autre choix');
select pg_temp.aff(pg_temp.id('C3'), 'bon', 'BL-1', 'comme_au_dessus');
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/0 manuel', 'MC-2 : plus rien de choisi, plus compté');
select pg_temp.aff(pg_temp.id('C1'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/1 manuel', 'MC-2 : le bon qui a appris, corrigé ensuite : autre choix');
select pg_temp.aff(pg_temp.id('C1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 1/0 manuel', 'MC-2 : et remis : appris de nouveau, pas validé');

-- ------------------------------------------------------------------ MC-3 : « Toute la facture » : un compte par bon sans réponse propre ; nom en tête ; facture reliée
select pg_temp.fa('G1', 'A', array['Arthur', 'Arthur', 'Arthur']);
select pg_temp.aff(pg_temp.id('G1'), 'bon', 'BL-3', 'chantier', pg_temp.id('Y'));
select pg_temp.aff(pg_temp.id('G1'), 'facture', null, 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier X 3/1 manuel', 'MC-3 : deux bons gardés, le troisième garde sa réponse');
select pg_temp.ft('H1', 'A', 'Lot Bleu'); select pg_temp.ft('H2', 'A', 'Lot Bleu'); select pg_temp.ft('H3', 'A', 'Lot Bleu');
select pg_temp.aff(pg_temp.id('H1'), 'facture', null, 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Lot Bleu'), 'chantier Y 0/0 manuel', 'MC-3 : nom en tête : appris');
select public.decider_facture(pg_temp.id('H2'), 'accepter', pg_temp.id('AGA'), pg_temp.id('Y'), null, null, 'alice@exemple.test');
select public.decider_facture(pg_temp.id('H3'), 'accepter', pg_temp.id('AGA'), pg_temp.id('X'), null, null, 'alice@exemple.test');
select pg_temp.egal(pg_temp.cpt('Lot Bleu'), 'chantier Y 1/1 manuel', 'MC-3 : choisi en acceptant : gardée une fois, autre une fois');

-- ------------------------------------------------------------------ MC-4 : le texte lu est déjà le nom exact d'un chantier : une ligne aussi
select pg_temp.fa('E1', 'A', array['essai177 x']); select pg_temp.fa('E2', 'A', array['Essai177 X']); select pg_temp.fa('E3', 'B', array['Essai177 X']); select pg_temp.fa('E4', 'A', array['Essai177 Double']); select pg_temp.fa('E5', 'A', array['Essai177 T']);
select pg_temp.aff(pg_temp.id('E1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Essai177 X'), 'chantier X 1/0 manuel', 'MC-4 : retenu, et validé une fois');
select pg_temp.aff(pg_temp.id('E2'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Essai177 X') || ' ' || pg_temp.prop(pg_temp.id('E2'), 'BL-1'), 'chantier X 1/1 manuel nom:X', 'MC-4 : autre choix, la proposition reste');
select pg_temp.aff(pg_temp.id('E3'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Essai177 X'), 'chantier X 1/1 manuel ; chantier X 0/1 manuel', 'MC-4 : chez B, un lien à lui, vers le chantier de ce nom');
select pg_temp.aff(pg_temp.id('E4'), 'bon', 'BL-1', 'chantier', pg_temp.id('D1'));
select pg_temp.aff(pg_temp.id('E5'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
select pg_temp.egal(pg_temp.cpt('Essai177 Double') is null and pg_temp.cpt('Essai177 T') is null, true, 'MC-4 : nom ambigu ou chantier fermé : rien n''était proposé, rien de retenu');

-- ------------------------------------------------------------------ MC-5 : agence : le dépôt imprimé, sinon le SIRET ; appris, validé, autre ; jamais mêlé aux chantiers
do $$
declare d jsonb := '{"code_postal":"99001","ville":"Villessai","adresse":"1 rue du Dépôt"}'; v_s text := pg_temp.siret(pg_temp.s('A'));
begin
  perform pg_temp.fd('A1', 'A', d, v_s); perform pg_temp.fd('A2', 'A', d || '{"ville":"VILLESSAI"}', v_s); perform pg_temp.fd('A3', 'A', d); perform pg_temp.fd('A4', 'A', '{"code_postal":"99002","ville":"Autreville"}', v_s);
  perform pg_temp.fd('A5', 'A', null, v_s); perform pg_temp.fd('A6', 'A', '{"code_postal":"99","ville":"12"}'); perform pg_temp.fd('A7', 'B', d); perform pg_temp.fd('A8', 'A', d); perform pg_temp.fd('A9', 'A', null, v_s);
end $$;
select pg_temp.egal(pg_temp.propa(pg_temp.id('A1')) || ' ' || pg_temp.propa(pg_temp.id('A5')) || ' ' || coalesce(pg_temp.propa(pg_temp.id('A6')), 'rien'), 'depot -:inconnu siret -:inconnu rien', 'MC-5 : le dépôt d''abord, le SIRET ensuite, sinon rien');
select pg_temp.ag(pg_temp.id('A1'), 'AG2', 'AGA');
select pg_temp.egal(pg_temp.cpt('1 rue du Dépôt 99001 Villessai'), 'agence AG2 0/0 manuel', 'MC-5 : proposée AGA, choisie AG2 : appris');
select pg_temp.egal(pg_temp.propa(pg_temp.id('A2')) || ' ' || pg_temp.propa(pg_temp.id('A4')) || ' ' || pg_temp.propa(pg_temp.id('A7')), 'depot AG2: depot -:inconnu depot -:inconnu', 'MC-5 : même dépôt proposé ; autre dépôt au même SIRET, autre fournisseur : non');
select pg_temp.ag(pg_temp.id('A2'), 'AG2', 'AG2');
select pg_temp.ag(pg_temp.id('A3'), 'AGA', 'AG2');
select pg_temp.egal(pg_temp.cpt('1 rue du Dépôt 99001 Villessai'), 'agence AG2 1/1 manuel', 'MC-5 : validée une fois, autre une fois, le lien reste');
select public.poser_agence_facture(pg_temp.id('A3'), pg_temp.id('AGA'), null, 'alice@exemple.test');
select pg_temp.egal(pg_temp.cpt('1 rue du Dépôt 99001 Villessai'), 'agence AG2 1/0 manuel', 'MC-5 : remise « À choisir » : plus comptée');
select public.decider_facture(pg_temp.id('A8'), 'accepter', pg_temp.id('AG2'), null, null, null, 'alice@exemple.test');
select pg_temp.egal(pg_temp.cpt('1 rue du Dépôt 99001 Villessai'), 'agence AG2 2/0 manuel', 'MC-5 : choisie en acceptant : comptée aussi');
select pg_temp.ag(pg_temp.id('A5'), 'AGA', 'AGA');
select pg_temp.egal((select v.ecrit || ' ' || v.nb_valides || '/' || v.nb_autres || ' ' || v.nb_proposes from public.v_choix_ia_retenus v where v.case_code = 'agence' and v.ecrit like 'SIRET %'), 'SIRET ' || pg_temp.siret(pg_temp.s('A')) || ' 1/0 2', 'MC-5 : proposition gardée : un lien aussi, validé une fois ; « Proposé » compte deux factures');
select pg_temp.ag(pg_temp.id('A7'), 'AGA', 'aucune');
select pg_temp.egal((select count(*)::int from public.v_choix_ia_retenus v where v.case_code = 'agence'), 2, 'MC-5 : agence d''un autre fournisseur : rien de retenu');
select pg_temp.egal((select count(*)::int from public.v_noms_chantiers_lus_fournisseurs v where v.ecrit like '%Villessai'), 0, 'MC-5 : la table des chantiers d''avant ne montre pas les agences');

-- ------------------------------------------------------------------ MC-6 : l'étoile d'un lien
do $$
declare v_ch uuid := (select v.id from public.v_choix_ia_retenus v where v.ecrit = 'Arthur'); v_ag uuid := (select v.id from public.v_choix_ia_retenus v where v.ecrit like '1 rue%'); v_c text := pg_temp.cpt('Arthur');
begin
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', v_ch, 'auto', 'manuel')), 'auto_indisponible', 'MC-6 : automatique refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', v_ch, 'plus', 'manuel')), 'mode_invalide', 'MC-6 : réglage inconnu');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', v_ch, 'sans_ia', 'sans_ia')), 'a_change', 'MC-6 : changé entre-temps');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.regler_mode_choix_ia(%L, %L, %L)', gen_random_uuid(), 'sans_ia', 'manuel')), 'nom_introuvable', 'MC-6 : introuvable');
  perform public.regler_mode_choix_ia(v_ch, 'sans_ia', 'manuel'); perform public.regler_mode_choix_ia(v_ag, 'sans_ia', 'manuel');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('C4'), 'BL-1'), '-:sans_ia', 'MC-6 : sans IA : plus proposé (chantier)');
  perform pg_temp.egal(pg_temp.propa(pg_temp.id('A2')), 'depot -:sans_ia', 'MC-6 : sans IA : plus proposé (agence)');
  perform pg_temp.aff(pg_temp.id('C4'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.cpt('Arthur'), replace(v_c, 'manuel', 'sans_ia'), 'MC-6 : pas proposé, pas compté');
  perform public.regler_mode_choix_ia(v_ch, 'manuel', 'sans_ia'); perform public.regler_mode_choix_ia(v_ag, 'manuel', 'sans_ia');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('C4'), 'BL-1'), 'ecriture:X', 'MC-6 : rallumé, proposé de nouveau');
end $$;

-- ------------------------------------------------------------------ MC-7 : supprimer, réapprendre à zéro ; agence désactivée ; robot
select public.retirer_nom_chantier_lu((select v.id from public.v_choix_ia_retenus v where v.ecrit = 'Arthur'));
select public.retirer_nom_chantier_lu((select v.id from public.v_choix_ia_retenus v where v.ecrit like 'SIRET %'));
select pg_temp.egal(pg_temp.cpt('Arthur') is null and pg_temp.propa(pg_temp.id('A9')) = 'siret -:inconnu', true, 'MC-7 : supprimés, chantier comme agence');
select pg_temp.fa('C5', 'A', array['Arthur']);
select pg_temp.aff(pg_temp.id('C5'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select pg_temp.egal(pg_temp.cpt('Arthur'), 'chantier Y 0/0 manuel', 'MC-7 : réappris vers le nouveau choix, compteurs à zéro');
select public.desactiver_agence(pg_temp.id('AG2'), 'alice@exemple.test');
select pg_temp.egal(pg_temp.propa(pg_temp.id('A2')) || ' ' || (select v.choix_ferme::text from public.v_choix_ia_retenus v where v.ecrit like '1 rue%'), 'depot -:inactive true', 'MC-7 : agence désactivée : plus proposée, et la table le dit');
select pg_temp.devant('espace-a', 'n8n', '');
select pg_temp.egal(public.geste_d_une_personne(), false, 'MC-7 : un robot n''est pas une personne');
-- Un rôle de robot qui décide une facture (ancienne voie), même au nom d'une personne : sa décision passe, rien n'est retenu ni compté.
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.fa('R1', 'A', array['Texte du robot']);
create temp table avantrobot as select (select count(*) from public.noms_chantiers_lus) as liens, (select count(*) from public.choix_ia_verdicts) as verdicts;
create temp table robot177 as select pg_temp.id('R1') as f, pg_temp.id('AGA') as ag, pg_temp.id('X') as ch;
grant select on robot177 to robot_reflets;
reset role;
set role robot_reflets;
update public.factures set statut = 'acceptee', etablissement_id = r.ag, chantier_id = r.ch, decide_par = 'alice@exemple.test', decide_par_id = gen_random_uuid() from robot177 r where id = r.f;
reset role;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select f.statut::text from public.factures f where f.id = pg_temp.id('R1')), 'acceptee', 'MC-7 : la décision d''un rôle de robot n''est jamais bloquée');
select pg_temp.egal((select a.liens = (select count(*) from public.noms_chantiers_lus) and a.verdicts = (select count(*) from public.choix_ia_verdicts) from avantrobot a), true, 'MC-7 : et elle ne retient ni ne compte rien');
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ MC-8 : droits, espaces, ajout seul
do $$ declare v_id uuid := (select v.id from public.choix_ia_verdicts v limit 1); v_l uuid := (select n.id from public.noms_chantiers_lus n where n.archive_le is null and n.case_code = 'agence' limit 1); r text; begin
  perform pg_temp.egal(pg_temp.detail_de(format('update public.choix_ia_verdicts set verdict = ''valide'' where id = %L', v_id)), 'sqlstate:42501', 'MC-8 : un verdict ne se modifie pas');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.noms_chantiers_lus set mode_ia = ''auto'' where id = %L', v_l)), 'nom_par_bouton', 'MC-8 : l''étoile seulement par sa fonction');
  perform pg_temp.egal(has_column_privilege('porte', 'public.noms_chantiers_lus', 'agence_id', 'update') or has_column_privilege('porte', 'public.noms_chantiers_lus', 'case_code', 'update'), false, 'MC-8 : aucun droit de changer un lien');
  foreach r in array array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'] loop
    perform pg_temp.egal(has_table_privilege(r, 'public.v_choix_ia_retenus', 'select') or has_table_privilege(r, 'public.choix_ia_verdicts', 'insert')
                         or has_function_privilege(r, 'public.regler_mode_choix_ia(uuid, text, text)', 'execute'), false, 'MC-8 : ' || r || ' : rien');
  end loop;
  perform pg_temp.egal((select bool_or(p.prosecdef) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('choix_ia_agence_posee', 'choix_ia_compter_chantiers', 'retenir_choix_ia', 'regler_mode_choix_ia', 'poser_agence_facture_proposee')), false, 'MC-8 : aucune fonction « security definer »');
end $$;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.egal((select count(*)::int from public.v_choix_ia_retenus) + (select count(*)::int from public.choix_ia_verdicts), 0, 'MC-8 : l''autre espace ne voit rien');
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ MC-9 : 158 rejouée sans 177, retour arrière, réinstallation : aucun choix refusé, aucune ligne perdue
create temp table avant177 as select n.id, n.cle, n.chantier_id, n.agence_id, n.mode_ia, n.archive_le from public.noms_chantiers_lus n;
create temp table verd177 as select count(*) as n from public.choix_ia_verdicts;
grant select on avant177, verd177 to public;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.ag(pg_temp.id('A4'), 'AGA', 'aucune'), 'true', 'MC-9 : 158 rejouée seule : le choix passe');
select pg_temp.egal(pg_temp.propa(pg_temp.id('A4')), 'depot -:inconnu', 'MC-9 : sans être retenu');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/177-revenir.sql
\ir ../scripts/177-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(has_table_privilege('porte', 'public.v_choix_ia_retenus', 'select') or has_table_privilege('porte', 'public.v_agences_lues_factures', 'select'), false, 'MC-9 : après le retour arrière, l''écran se replie');
select pg_temp.fa('C6', 'A', array['Arthur']);
select pg_temp.aff(pg_temp.id('C6'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
select public.poser_agence_facture(pg_temp.id('A9'), null, pg_temp.id('AGA'), 'alice@exemple.test');
select pg_temp.egal((select count(*) from public.choix_ia_verdicts), (select n from verd177), 'MC-9 : plus rien de compté');
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/177_memoire_choix_ia.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal((select count(*)::int from avant177 a join public.noms_chantiers_lus n on n.id = a.id and n.cle = a.cle and n.chantier_id is not distinct from a.chantier_id and n.agence_id is not distinct from a.agence_id
                       and n.mode_ia = a.mode_ia and n.archive_le is not distinct from a.archive_le), (select count(*)::int from avant177), 'MC-9 : aucune ligne changée');
-- 136-revenir joué sans 177-revenir : le choix passe toujours.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/136-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.egal(pg_temp.aff(pg_temp.fa('C7', 'A', array['Essai177 Y']), 'bon', 'BL-1', 'chantier', pg_temp.id('Y')) ->> 'resultat', 'ecrit', 'MC-9 : 136 retirée la première : le choix passe');
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
