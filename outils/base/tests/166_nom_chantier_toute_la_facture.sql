-- 166 : CHOISIR LE CHANTIER DE « TOUTE LA FACTURE » RETIENT AUSSI LE NOM LU. Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test et bob@exemple.test, Fournisseurs A
-- et B, chantiers « Essai166 X… », « Villa des Pins »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère (TF-1 à TF-8).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007 (qui redonne des droits à tous les rôles), puis 136, 158 et 166 : l'ordre écrit dans l'en-tête de 166 (TF-7, TF-8).
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
-- 177 (la mémoire commune et ses compteurs, qui retient aussi un nom exact) est retirée ici : ce fichier prouve l'état d'avant 177 ; 177 a son propre test, 177_memoire_choix_ia.sql.
\ir ../scripts/177-revenir.sql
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
create temp table p166 (nom text primary key, id uuid);
grant select, insert, update on p166 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p166 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p166 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p166 p where p.id = v.chantier_propose_id), v.raison)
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
create or replace function pg_temp.ft(p_nom text, p_f text, p_tete text, p_bons jsonb default null) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true);
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur ' || coalesce(p_f, 'A'), p_nom, current_date - 3, 100, 0, 100, 'facture',
          jsonb_strip_nulls(jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', case when p_f is not null then pg_temp.s(p_f) end), 'lignes_lues', '[100]'::jsonb,
                                               'adresse_travaux', p_tete, 'bons', p_bons)))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(pg_temp.lg('Article 1')), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  perform set_config('app.par_ou', coalesce(v_voie, ''), false);
  return pg_temp.garder(p_nom, v_f);
end $$;
-- propf(facture) : la proposition sur « Toute la facture », comme prop pour un bon ; vide : la facture n'est pas dans la vue.
create or replace function pg_temp.propf(p_f uuid) returns text language sql as $$
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p166 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_factures v where v.facture_id = p_f
$$;
-- ret(texte) : les écritures en vigueur de ce nom, « fournisseur>chantier ».
create or replace function pg_temp.ret(p_texte text) returns text language sql as $$
  select string_agg((select split_part(p.nom, '/', 2) from p166 p where p.id = n.fournisseur_id) || '>' || (select split_part(p.nom, '/', 2) from p166 p where p.id = n.chantier_id), ' ' order by n.cree_le, n.id)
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
      perform pg_temp.garder(c, public.creer_chantier('Essai166 ' || c, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Essai166 T', null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D1', public.creer_chantier('Essai166 Double', null, 'Client 1', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D2', public.creer_chantier('essai166 double', null, 'Client 2', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ TF-1 : tous les bons portent le même nom : retenu pour ce fournisseur, proposé ensuite sur les bons
do $$ begin
  perform pg_temp.fa('A1', 'A', array['Villa des Pins', 'VILLA  des pins !', 'villa des Pins']);
  perform pg_temp.fa('A2', 'A', array['villa des pins']);
  perform pg_temp.fa('B1', 'B', array['Villa des Pins']);
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1'), '-:inconnu', 'TF-1 : encore inconnue');
end $$;
select pg_temp.aff(pg_temp.id('A1'), 'facture', null, 'chantier', pg_temp.id('X'));
do $$ begin
  perform pg_temp.egal((select string_agg(n.ecrit || '|' || n.cree_par, ';') from public.noms_chantiers_lus n), 'Villa des Pins|alice@exemple.test', 'TF-1 : une seule écriture, le texte du premier bon, au nom de la personne');
  perform pg_temp.egal(pg_temp.ret('Villa des Pins'), 'FA>X', 'TF-1 : pour le fournisseur de la facture');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('B1'), 'BL-1'), 'ecriture:X -:inconnu', 'TF-1 : proposée chez A, inconnue chez B');
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('A2')), null, 'TF-1 : une facture à bons n''a pas de proposition sur « Toute la facture » : ses bons ont la leur');
end $$;

-- ------------------------------------------------------------------ TF-2 : noms différents, bon sans nom, bon sans ligne ou en double d'un autre nom, lecture qui ne colle pas : rien
do $$
declare v_n integer := pg_temp.n();
begin
  perform pg_temp.aff(pg_temp.fa('D1f', 'A', array['Clos Neuf', 'Bastide Ronde']), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : deux noms différents : rien');
  perform pg_temp.aff(pg_temp.fa('D2f', 'A', array['Clos Neuf', null]), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : un bon sans nom : rien');
  perform pg_temp.aff(pg_temp.ft('D3f', 'A', null, '[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1,"chantier":"Clos Neuf"},{"numero":"BL-2","premiere_ligne":2,"derniere_ligne":1,"chantier":"Bastide Ronde"}]'), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : un bon sans ligne porte un autre nom : rien');
  perform pg_temp.aff(pg_temp.ft('D4f', 'A', null, '[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1,"chantier":"Clos Neuf"},{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1,"chantier":"Bastide Ronde"}]'), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : un numéro de bon en double, deux noms : rien');
  perform pg_temp.aff(pg_temp.ft('D5f', 'A', 'Clos Neuf', '[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":9,"chantier":"Clos Neuf"}]'), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : des bons lus mais faux : ni le nom des bons, ni celui de la tête');
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('D5f')), null, 'TF-2 : et rien n''est proposé sur « Toute la facture »');
  perform pg_temp.aff(pg_temp.ft('D6f', 'A', null, '[{"numero":"BL-1","premiere_ligne":1,"derniere_ligne":1,"chantier":{"nom":"Clos Neuf"}}]'), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.aff(pg_temp.ft('D7f', 'A', null), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-2 : un nom qui n''est pas un texte, ou aucun nom : rien, et l''affectation réussit');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_endroits e where e.niveau = 'facture' and e.question = 'ou' and e.chantier_id = pg_temp.id('X')), 8, 'TF-2 : les huit factures sont bien affectées');
end $$;

-- ------------------------------------------------------------------ TF-3 : mêmes règles qu'avant : dépôt, Aucun chantier, Stock, nom exact, déjà connue, sans fournisseur
do $$
declare v_n integer := pg_temp.n(); v_f uuid;
begin
  perform pg_temp.aff(pg_temp.fa('R1', 'A', array['Dépôt', 'DEPOT']), 'facture', null, 'chantier', pg_temp.id('X'));
  v_f := pg_temp.fa('R2', 'A', array['Mas du Soleil']);
  perform pg_temp.aff(v_f, 'facture', null, 'aucun');
  perform pg_temp.aff(v_f, 'facture', null, 'stock');
  perform pg_temp.aff(v_f, 'facture', null, 'a_choisir');
  perform pg_temp.aff(pg_temp.fa('R3', 'A', array['ESSAI166 x.']), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(pg_temp.id('A2'), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(pg_temp.fa('R4', null, array['Mas du Soleil']), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-3 : dépôt, Aucun chantier, Stock, À choisir, nom exact d''un chantier, déjà connue, fournisseur inconnu : rien');
  perform pg_temp.egal(pg_temp.ret('Villa des Pins'), 'FA>X', 'TF-3 : une écriture déjà connue n''est pas remplacée');
  perform pg_temp.aff(pg_temp.id('B1'), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.ret('Villa des Pins'), 'FA>X FB>Y', 'TF-3 : le même nom chez B est retenu pour B');
end $$;

-- ------------------------------------------------------------------ TF-4 : aucun bon, un nom en tête : retenu, puis proposé sur « Toute la facture » des suivantes
do $$ begin
  perform pg_temp.ft('T1', 'A', 'Chantier Les Oliviers, Villessai');
  perform pg_temp.ft('T2', 'A', 'CHANTIER LES OLIVIERS  Villessai', '[]');
  perform pg_temp.ft('T3', 'B', 'Chantier Les Oliviers, Villessai');
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('T1')), '-:inconnu', 'TF-4 : encore inconnue');
end $$;
select pg_temp.aff(pg_temp.id('T1'), 'facture', null, 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal(pg_temp.ret('Chantier Les Oliviers, Villessai'), 'FA>Y', 'TF-4 : retenue');
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('T2')) || ' ' || pg_temp.propf(pg_temp.id('T3')), 'ecriture:Y -:inconnu', 'TF-4 : proposée sur « Toute la facture » chez A, pas chez B');
  perform pg_temp.egal((select v.chantier_lu from public.v_chantiers_lus_factures v where v.facture_id = pg_temp.id('T2')), 'CHANTIER LES OLIVIERS  Villessai', 'TF-4 : le texte lu, tel quel');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_endroits e where e.facture_id = pg_temp.id('T2')), 0, 'TF-4 : proposer n''enregistre rien');
  perform pg_temp.egal(concat_ws(' ', pg_temp.propf(pg_temp.ft('T4', 'A', 'essai166 X')), pg_temp.propf(pg_temp.ft('T5', 'A', 'Au dépôt')), pg_temp.propf(pg_temp.ft('T6', 'A', 'Essai166 double')),
                                 pg_temp.propf(pg_temp.ft('T7', 'A', 'Essai166 T')), pg_temp.propf(pg_temp.ft('T8', null, 'essai166 X'))), 'nom:X -:depot -:ambigu -:ferme nom:X', 'TF-4 : mêmes règles que pour un bon');
  perform pg_temp.egal(pg_temp.propf(pg_temp.ft('T9', 'A', ' .. ')), null, 'TF-4 : un texte sans lettre ni chiffre : rien');
  -- Le même nom sert dans les deux sens : appris en tête, proposé sur un bon.
  perform pg_temp.egal(pg_temp.prop(pg_temp.fa('A3', 'A', array['Chantier les oliviers Villessai']), 'BL-1'), 'ecriture:Y', 'TF-4 : appris en tête, proposé aussi sur un bon de ce fournisseur');
end $$;

-- ------------------------------------------------------------------ TF-5 : les Réglages comptent les bons ET les factures sans bon ; « Supprimer » puis réapprendre
do $$ begin
  perform pg_temp.egal((select string_agg(v.fournisseur_nom || '|' || v.ecrit || '|' || v.chantier_nom || '|' || v.nb_proposes, ' ; ' order by v.ecrit, v.fournisseur_nom) from public.v_noms_chantiers_lus_fournisseurs v),
                       'Fournisseur A|Chantier Les Oliviers, Villessai|Essai166 Y|3 ; Fournisseur A|Villa des Pins|Essai166 X|4 ; Fournisseur B|Villa des Pins|Essai166 Y|1', 'TF-5 : « Proposé » : deux factures sans bon et un bon ; quatre bons ; un bon');
  perform public.retirer_nom_chantier_lu((select n.id from public.noms_chantiers_lus n where n.cle = 'chantier les oliviers villessai' and n.archive_le is null));
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('T2')), '-:inconnu', 'TF-5 : supprimée, elle n''est plus proposée');
end $$;
select pg_temp.aff(pg_temp.id('T2'), 'facture', null, 'chantier', pg_temp.id('X'));
do $$ begin
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('T1')), 'ecriture:X', 'TF-5 : réapprise vers le nouveau choix');
end $$;

-- ------------------------------------------------------------------ TF-6 : le même choix écrit sur la facture elle-même (relier, changer de chantier, accepter avec un chantier), et par où
do $$
begin
  perform pg_temp.fa('I1', 'A', array['Bergerie Haute', 'bergerie haute']);
  perform public.decider_facture(pg_temp.id('I1'), 'accepter', pg_temp.id('AGA'), null, null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.ret('Bergerie Haute'), null, 'TF-6 : acceptée sans chantier : rien');
  perform public.relier_facture_chantier(pg_temp.id('I1'), pg_temp.id('X'), current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.ret('Bergerie Haute'), 'FA>X', 'TF-6 : relier la facture retient le nom');
  perform public.changer_chantier_facture(pg_temp.id('I1'), pg_temp.id('X'), pg_temp.id('Y'), current_setting('app.utilisateur'));
  perform pg_temp.egal((select i.chantier_id = pg_temp.id('Y') from public.factures_identite i where i.id = pg_temp.id('I1')) and pg_temp.ret('Bergerie Haute') = 'FA>X', true, 'TF-6 : changer de chantier réussit et ne remplace pas');
  perform pg_temp.ft('I2', 'B', 'Lot Bleu');
  perform public.decider_facture(pg_temp.id('I2'), 'accepter', pg_temp.id('AGB'), pg_temp.id('Y'), null, null, current_setting('app.utilisateur'));
  perform pg_temp.egal(pg_temp.ret('Lot Bleu'), 'FB>Y', 'TF-6 : accepter avec un chantier retient le nom lu en tête');
  -- Par l'assistant d'une personne : la même mémoire.
  perform pg_temp.fa('I3', 'A', array['Lot Rouge']);
  perform set_config('app.par_ou', 'assistant:claude', false);
  perform pg_temp.aff(pg_temp.id('I3'), 'facture', null, 'chantier', pg_temp.id('X'));
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.ret('Lot Rouge'), 'FA>X', 'TF-6 : par l''assistant : pareil');
end $$;
-- Une migration qui écrit le chantier : son écriture passe, rien n'est retenu.
select pg_temp.fa('I4', 'A', array['Lot Vert']);
reset role;
do $$ begin
  perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false);
  perform set_config('app.lien_chantier_facture', pg_temp.id('I4')::text, true);
  update public.factures_identite set chantier_id = pg_temp.id('X') where id = pg_temp.id('I4');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select i.chantier_id = pg_temp.id('X') from public.factures_identite i where i.id = pg_temp.id('I4')), true, 'TF-6 : l''écriture d''une migration passe');
  perform pg_temp.egal(pg_temp.ret('Lot Vert'), null, 'TF-6 : et ne retient rien');
end $$;

-- ------------------------------------------------------------------ TF-7 : droits, et chaque espace chez soi
do $$
declare v_r text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_chantiers_lus_factures', 'select') and not has_table_privilege('porte', 'public.v_chantiers_lus_factures', 'insert, update, delete'), true, 'TF-7 : la porte lit la vue, et seulement');
  perform pg_temp.egal((select c.reloptions::text like '%security_invoker=true%' from pg_class c where c.oid = 'public.v_chantiers_lus_factures'::regclass), true, 'TF-7 : droits de l''appelant');
  perform pg_temp.egal((select bool_or(p.prosecdef) from pg_proc p where p.proname in ('nom_chantier_lu_facture', 'noms_chantiers_lus_retenir_facture')), false, 'TF-7 : aucune fonction « security definer »');
  perform pg_temp.egal(has_column_privilege('porte', 'public.noms_chantiers_lus', 'chantier_id', 'update'), false, 'TF-7 : aucun droit de plus sur la table');
  for v_r in select r.rolname from pg_roles r where r.rolname in ('robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture') loop
    perform pg_temp.egal(has_table_privilege(v_r, 'public.v_chantiers_lus_factures', 'select') or has_table_privilege(v_r, 'public.v_noms_chantiers_lus_fournisseurs', 'select')
                         or has_function_privilege(v_r, 'public.nom_chantier_lu_facture(uuid)', 'execute') or has_function_privilege(v_r, 'public.noms_chantiers_lus_retenir_facture()', 'execute'), false,
                         'TF-7 : ' || v_r || ' n''a aucun droit (même après 007, 136, 158 puis 166)');
  end loop;
end $$;
set role porte;
select pg_temp.devant('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_lus_factures), 0, 'TF-7 : l''espace B ne voit aucune facture de A');
  perform pg_temp.egal(pg_temp.propf(pg_temp.ft('EB', 'A', 'Chantier Les Oliviers, Villessai')), '-:inconnu', 'TF-7 : et n''hérite d''aucune écriture de A');
  perform pg_temp.aff(pg_temp.id('EB'), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus), 1, 'TF-7 : il retient la sienne');
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ TF-8 : rejeu, retour arrière, réinstallation, mauvais ordre de retour arrière
create temp table lignes166 as select n.id, n.chantier_id, n.archive_le from public.noms_chantiers_lus n;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
\ir ../scripts/166-revenir.sql
\ir ../scripts/166-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_n integer := pg_temp.n();
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_chantiers_lus_factures', 'select'), false, 'TF-8 : après le retour arrière, plus de proposition sur « Toute la facture »');
  perform pg_temp.aff(pg_temp.fa('V1', 'A', array['Lot Jaune']), 'facture', null, 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), v_n, 'TF-8 : choisir sur « Toute la facture » marche et ne retient plus rien');
  perform pg_temp.egal((select v.nb_proposes from public.v_noms_chantiers_lus_fournisseurs v where v.ecrit = 'CHANTIER LES OLIVIERS  Villessai'), 1, 'TF-8 : « Proposé » ne compte plus que les bons (158)');
  perform pg_temp.aff(pg_temp.fa('V2', 'A', array['Lot Mauve']), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.ret('Lot Mauve'), 'FA>X', 'TF-8 : la mémoire des bons (158) reste');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from lignes166 l join public.noms_chantiers_lus n on n.id = l.id and n.chantier_id = l.chantier_id and n.archive_le is not distinct from l.archive_le), (select count(*)::int from lignes166), 'TF-8 : aucune ligne changée');
  perform pg_temp.egal(pg_temp.propf(pg_temp.id('T1')), 'ecriture:X', 'TF-8 : réinstallée, la proposition revient');
  perform pg_temp.aff(pg_temp.id('V1'), 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.ret('Lot Jaune'), 'FA>Y', 'TF-8 : et la mémoire aussi');
end $$;
-- 136-revenir joué SANS 166-revenir avant : choisir un chantier ne doit jamais être refusé.
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/180-revenir.sql
\ir ../scripts/136-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.aff(pg_temp.fa('V3', 'A', array['Lot Gris']), 'facture', null, 'chantier', pg_temp.id('X')) ->> 'resultat', 'ecrit', 'TF-8 : 136 retirée la première : le choix passe');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
