-- 158 : UNE ÉCRITURE DE CHANTIER RETENUE VAUT POUR SON FOURNISSEUR. Données INVENTÉES seulement (espaces espace-a et espace-b, alice@exemple.test et bob@exemple.test, Fournisseurs A et B,
-- chantiers « Essai158 X… », « Villa des Pins »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (NF-1 à NF-10).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007 (qui redonne des droits à tous les rôles), puis 136 puis 158 : l'ordre écrit dans l'en-tête de 158 (NF-8, NF-10).
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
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
create temp table p158 (nom text primary key, id uuid);
grant select, insert, update on p158 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p158 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p158 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p158 p where p.id = v.chantier_propose_id), v.raison)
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
      perform pg_temp.garder(c, public.creer_chantier('Essai158 ' || c, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Essai158 T', null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D1', public.creer_chantier('Essai158 Double', null, 'Client 1', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D2', public.creer_chantier('essai158 double', null, 'Client 2', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- ------------------------------------------------------------------ NF-1 : retenue chez A, proposée chez A, inconnue chez B
do $$ begin
  perform pg_temp.fa('A1', 'A', array['Villa des Pins']);
  perform pg_temp.fa('A2', 'A', array['VILLA  des pins !']);
  perform pg_temp.fa('B1', 'B', array['Villa des Pins']);
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A1'), 'BL-1'), '-:inconnu', 'NF-1 : encore inconnue');
end $$;
select pg_temp.aff(pg_temp.id('A1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
do $$ begin
  perform pg_temp.egal((select n.ecrit || '|' || (n.fournisseur_id = pg_temp.id('FA'))::text from public.noms_chantiers_lus n), 'Villa des Pins|true', 'NF-1 : retenue avec le fournisseur de la facture');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1'), 'ecriture:X', 'NF-1 : proposée sur une autre facture de A');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('B1'), 'BL-1'), '-:inconnu', 'NF-1 : inconnue sur une facture de B');
end $$;

-- ------------------------------------------------------------------ NF-2 : la même écriture vers Y chez B ; NF-9 : la table des Réglages
select pg_temp.aff(pg_temp.id('B1'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n where n.cle = 'villa des pins' and n.archive_le is null), 2, 'NF-2 : deux écritures en vigueur');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('B1'), 'BL-1'), 'ecriture:X ecriture:Y', 'NF-2 : chacun son chantier, jamais « ambigu »');
  perform pg_temp.egal((select string_agg(v.fournisseur_nom || '|' || v.ecrit || '|' || v.chantier_nom || '|' || v.nb_proposes || '|' || v.chantier_ferme, ' ; ' order by v.fournisseur_nom) from public.v_noms_chantiers_lus_fournisseurs v),
                       'Fournisseur A|Villa des Pins|Essai158 X|2|false ; Fournisseur B|Villa des Pins|Essai158 Y|1|false', 'NF-9 : le bon fournisseur, et « Proposé » compté chez lui');
  perform pg_temp.egal((select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a where a.attrelid = 'public.v_noms_chantiers_lus'::regclass and a.attnum > 0),
                       'espace_id,id,ecrit,chantier_id,chantier_nom,chantier_ferme,retenu_le,nb_proposes', 'NF-9 : l''ancienne vue garde ses colonnes');
end $$;

-- ------------------------------------------------------------------ NF-3 : le nom exact, « dépôt », deux chantiers de même nom, chantier fermé : comme avant, pour tous. NF-4 : sans fournisseur
do $$
declare f text; v_f uuid;
begin
  foreach f in array array['A', 'B', null] loop
    v_f := pg_temp.fa('N' || coalesce(f, '0'), f, array['ESSAI158 x.', 'Dépôt', 'Essai158 double', 'Essai158 T', 'Villa des Pins', 'Mas du Soleil']);
    perform pg_temp.egal(concat_ws(' ', pg_temp.prop(v_f, 'BL-1'), pg_temp.prop(v_f, 'BL-2'), pg_temp.prop(v_f, 'BL-3'), pg_temp.prop(v_f, 'BL-4')), 'nom:X -:depot -:ambigu -:ferme',
                         'NF-3 : comme avant, fournisseur ' || coalesce(f, 'inconnu'));
  end loop;
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-5'), '-:inconnu', 'NF-4 : sans fournisseur, aucune écriture n''est proposée');
  perform pg_temp.egal((select p.source from public.proposition_chantier_lu('essai158 X') p), 'nom', 'NF-3 : l''ancienne fonction à un argument rend le nom exact');
  perform pg_temp.egal((select p.raison from public.proposition_chantier_lu('Villa des Pins') p), 'inconnu', 'NF-3 : et jamais une écriture retenue');
end $$;
select pg_temp.aff(pg_temp.id('N0'), 'bon', 'BL-6', 'chantier', pg_temp.id('X'));
do $$ begin
  perform pg_temp.egal((select v.chantier_id = pg_temp.id('X') from public.v_affectation_lignes v where v.facture_id = pg_temp.id('N0') and v.position = 6), true, 'NF-4 : l''affectation réussit');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n where n.cle = 'mas du soleil'), 0, 'NF-4 : rien n''est retenu');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('N0'), 'BL-6'), '-:inconnu', 'NF-4 : rien n''est proposé');
end $$;

-- ------------------------------------------------------------------ NF-5 : le fournisseur suit fournisseur_facture_ia : agence, sinon fiche, sinon SIREN
do $$ begin
  perform pg_temp.fa('S', 'A', array['Villa des Pins', 'Clos Neuf']);
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('S'), 'BL-1'), 'ecriture:X', 'NF-5 : le SIREN lu donne A');
end $$;
select pg_temp.aff(pg_temp.id('S'), 'bon', 'BL-2', 'chantier', pg_temp.id('X'));
select pg_temp.hors('factures_identite', format('update public.factures_identite set fournisseur_id = %L where id = %L', pg_temp.id('FB'), pg_temp.id('S')));
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('S'), 'BL-1'), 'ecriture:Y', 'NF-5 : la fiche (B) passe avant le SIREN (A)');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('S'), 'BL-2'), '-:inconnu', 'NF-5 : la facture passée chez B ne reçoit plus l''écriture apprise chez A');
  perform pg_temp.egal((select n.fournisseur_id = pg_temp.id('FA') from public.noms_chantiers_lus n where n.cle = 'clos neuf'), true, 'NF-5 : l''écriture déjà retenue ne bouge pas');
end $$;
select pg_temp.hors('factures_identite', format('update public.factures_identite set etablissement_id = %L where id = %L', pg_temp.id('AGA'), pg_temp.id('S')));
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('S'), 'BL-1'), 'ecriture:X', 'NF-5 : l''agence (A) passe avant la fiche (B)');
end $$;

-- ------------------------------------------------------------------ NF-6 : supprimer l'écriture de A ne touche pas celle de B ; réapprise chez A
do $$ begin
  perform public.retirer_nom_chantier_lu((select n.id from public.noms_chantiers_lus n where n.cle = 'villa des pins' and n.fournisseur_id = pg_temp.id('FA') and n.archive_le is null));
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('B1'), 'BL-1'), '-:inconnu ecriture:Y', 'NF-6 : A n''a plus de proposition, B garde la sienne');
end $$;
select pg_temp.aff(pg_temp.id('A2'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A1'), 'BL-1'), 'ecriture:Y', 'NF-6 : réapprise chez A, vers le nouveau choix');
end $$;

-- ------------------------------------------------------------------ NF-8 : le cadenas et les droits
do $$
declare v_id uuid := (select n.id from public.noms_chantiers_lus n where n.cle = 'clos neuf'); v_r text;
begin
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.noms_chantiers_lus (ecrit, chantier_id) values (''Autre'', %L)', pg_temp.id('Y'))), 'nom_par_bouton', 'NF-8 : la marque reste le premier contrôle');
  perform pg_temp.egal(pg_temp.detail_de(format('select set_config(''app.noms_chantiers_lus_porte'', ''1'', true); insert into public.noms_chantiers_lus (ecrit, chantier_id) values (''Autre'', %L)', pg_temp.id('Y'))), 'fournisseur_inconnu', 'NF-8 : un ajout sans fournisseur est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.noms_chantiers_lus set fournisseur_id = %L where id = %L', pg_temp.id('FB'), v_id)), 'sqlstate:42501', 'NF-8 : la porte n''a pas le droit de modifier la colonne');
  perform pg_temp.egal(has_column_privilege('porte', 'public.noms_chantiers_lus', 'fournisseur_id', 'update'), false, 'NF-8 : aucun droit de modifier la colonne');
  for v_r in select r.rolname from pg_roles r where r.rolname in ('robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture') loop
    perform pg_temp.egal(has_table_privilege(v_r, 'public.noms_chantiers_lus', 'select') or has_table_privilege(v_r, 'public.v_chantiers_lus_bons', 'select')
                         or has_table_privilege(v_r, 'public.v_noms_chantiers_lus', 'select') or has_table_privilege(v_r, 'public.v_noms_chantiers_lus_fournisseurs', 'select')
                         or has_function_privilege(v_r, 'public.proposition_chantier_lu(text, uuid)', 'execute') or has_function_privilege(v_r, 'public.proposition_chantier_lu(text)', 'execute'), false,
                         'NF-8 : ' || v_r || ' n''a aucun droit (même après 007, 136 puis 158)');
  end loop;
end $$;
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.detail_de(format('select set_config(''app.noms_chantiers_lus_porte'', ''1'', true); update public.noms_chantiers_lus set fournisseur_id = %L where cle = ''clos neuf'' and espace_id = ''espace-a''', pg_temp.id('FB'))),
                       'cle_metier_figee', 'NF-8 : le fournisseur est figé, même pour le propriétaire avec la marque');
  perform pg_temp.egal(pg_temp.detail_de('select set_config(''app.noms_chantiers_lus_porte'', ''1'', true); update public.noms_chantiers_lus set fournisseur_id = null where cle = ''clos neuf'' and espace_id = ''espace-a'''),
                       'cle_metier_figee', 'NF-8 : et ne se vide pas');
end $$;

-- ------------------------------------------------------------------ NF-7 : le rattrapage. On remet les écritures comme avant 158 (sans fournisseur), dans les deux espaces
-- espace-a : « clos neuf » (en vigueur, A) ; « villa des pins » archivée (née de A1 : A), en vigueur (née de A2 : A), et celle de B (née de B1) ; « deux d'un coup » : deux affectations
-- de deux fournisseurs dans la même transaction (non retrouvable). espace-b : « villa des pins » (B).
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.fa('M1', 'A', array['Deux d''un coup']);
  perform pg_temp.fa('M2', 'B', array['Essai158 X']);
end $$;
do $$ begin   -- UNE transaction, deux fournisseurs, le même chantier
  perform pg_temp.aff(pg_temp.id('M1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
  perform pg_temp.aff(pg_temp.id('M2'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
end $$;
select pg_temp.devant('espace-b', 'bob@exemple.test');
select pg_temp.fa('EB', 'B', array['Villa des Pins']);
select pg_temp.aff(pg_temp.id('EB'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
reset role;
create temp table avant158 (e text, id uuid, fournisseur_id uuid);
select pg_temp.entrer('espace-b', 'migration');
insert into avant158 select n.espace_id, n.id, n.fournisseur_id from public.noms_chantiers_lus n where n.espace_id = 'espace-b';
select pg_temp.hors('noms_chantiers_lus', 'update public.noms_chantiers_lus set fournisseur_id = null where espace_id = ''espace-b''');
select pg_temp.entrer('espace-a', 'migration');
insert into avant158 select n.espace_id, n.id, n.fournisseur_id from public.noms_chantiers_lus n where n.espace_id = 'espace-a';
-- Avant 158, une seule écriture en vigueur par clé : celle de B (née de B1) est archivée.
select pg_temp.hors('noms_chantiers_lus', format('update public.noms_chantiers_lus set archive_le = now(), archive_par = ''alice@exemple.test'' where espace_id = ''espace-a'' and fournisseur_id = %L', pg_temp.id('FB')));
select pg_temp.hors('noms_chantiers_lus', 'update public.noms_chantiers_lus set fournisseur_id = null where espace_id = ''espace-a''');
-- Le comportement d'avant 158 (propositions communes), pour que l'essai du comptage compare vraiment 136 et 158 : 9 bons proposés par une écriture avant, 4 perdent leur proposition, 5 après.
\ir ../scripts/180-revenir.sql
\ir ../scripts/158-revenir.sql
set role porte;   -- la sécurité par ligne s'applique : un superutilisateur verrait aussi les écritures de l'espace B
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_lus_bons v where v.espace_id = 'espace-a' and v.source = 'ecriture'), 9, 'NF-7 : avant 158, neuf bons proposés par une écriture');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/158-comptage.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/158-comptage.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.v_chantiers_lus_bons v where v.espace_id = 'espace-a' and v.source = 'ecriture'), 5, 'NF-7 : après 158, cinq (quatre venaient d''un autre fournisseur ou d''une écriture non reliée)');
  perform pg_temp.egal((select count(*)::int from avant158 a where a.e = 'espace-a'), 5, 'NF-7 : cinq écritures à reprendre');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n join avant158 a on a.id = n.id where n.espace_id = 'espace-a' and n.cle <> 'deux d un coup' and n.fournisseur_id = a.fournisseur_id), 4,
                       'NF-7 : reliées au bon fournisseur, en vigueur et archivées');
  perform pg_temp.egal((select (n.fournisseur_id is null)::text || '|' || (n.archive_le is null)::text from public.noms_chantiers_lus n where n.espace_id = 'espace-a' and n.cle = 'deux d un coup'), 'true|true', 'NF-7 : deux fournisseurs possibles : vide, gardée, en vigueur');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('M1'), 'BL-1'), '-:inconnu', 'NF-7 : non retrouvée, elle n''est plus proposée');
  perform pg_temp.egal((select coalesce(v.fournisseur_nom, '-') || '|' || v.nb_proposes from public.v_noms_chantiers_lus_fournisseurs v where v.espace_id = 'espace-a' and v.ecrit = 'Deux d''un coup'), '-|0', 'NF-7 : elle reste dans les Réglages, sans fournisseur');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.espace_id = 'espace-a' and j.table_nom = 'noms_chantiers_lus' and j.qui = 'migration' and j.apres ->> 'fournisseur_id' is not null and j.avant ->> 'fournisseur_id' is null), 4,
                       'NF-7 : chaque reprise est au journal, au nom de la migration');
end $$;
create temp table n158 as select count(*)::int as n from public.journal_modifications j where j.table_nom = 'noms_chantiers_lus' and j.espace_id = 'espace-a';
select pg_temp.entrer('espace-b', 'bob@exemple.test');
do $$ begin
  perform pg_temp.egal((select n.fournisseur_id = pg_temp.id('FB') from public.noms_chantiers_lus n where n.espace_id = 'espace-b'), true, 'NF-7 : l''espace B a sa seule écriture, reliée à SON Fournisseur B');
end $$;
-- Un second passage n'écrit rien.
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'noms_chantiers_lus' and j.espace_id = 'espace-a'), (select n from n158), 'NF-7 : un second passage ne change rien');
end $$;
-- Le prochain choix sur un bon retient l'écriture pour le bon fournisseur ; l'ancienne, sans fournisseur, se supprime.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.fa('M3', 'A', array['Deux d''un coup']);
select pg_temp.aff(pg_temp.id('M3'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('M1'), 'BL-1'), 'ecriture:Y', 'NF-7 : le prochain choix retient l''écriture pour le bon fournisseur, à côté de l''ancienne');
  perform public.retirer_nom_chantier_lu((select n.id from public.noms_chantiers_lus n where n.cle = 'deux d un coup' and n.fournisseur_id is null));
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('M1'), 'BL-1'), 'ecriture:Y', 'NF-7 : l''ancienne se supprime sans toucher la nouvelle');
end $$;

-- ------------------------------------------------------------------ NF-10 : 136 puis 158 rejouées avec la même écriture chez deux fournisseurs ; le retour arrière, puis 158
select pg_temp.aff(pg_temp.id('B1'), 'bon', 'BL-1', 'chantier', pg_temp.id('X'));   -- réapprise chez B (l'ancienne a été archivée plus haut), vers X ; A dit Y
reset role;
create temp table lignes158 as select n.id, n.fournisseur_id from public.noms_chantiers_lus n where n.espace_id = 'espace-a';
grant select on lignes158 to public;
select pg_temp.entrer('espace-a', 'migration');
begin;
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
commit;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('B1'), 'BL-1'), 'ecriture:Y ecriture:X', 'NF-10 : 136 puis 158 rejouées : chacun son chantier (NF-2 encore vrai)');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/158-revenir.sql
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/158-revenir.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_noms_chantiers_lus_fournisseurs', 'select') or not has_table_privilege('porte', 'public.v_noms_chantiers_lus', 'select'), false, 'NF-10 : après le retour arrière, l''écran lit l''ancienne table');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1'), '-:ambigu', 'NF-10 : après le retour arrière, deux chantiers pour une écriture : ambigu');
  perform pg_temp.fa('R1', 'B', array['Clos Neuf', 'Bastide Ronde']);
  perform pg_temp.fa('R2', null, array['Bergerie Haute']);
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('R1'), 'BL-1'), 'ecriture:X', 'NF-10 : après le retour arrière, l''écriture de A vaut aussi pour B (136)');
end $$;
select pg_temp.aff(pg_temp.id('R1'), 'bon', 'BL-2', 'chantier', pg_temp.id('Y'));
select pg_temp.aff(pg_temp.id('R2'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal((select string_agg(n.cle || '|' || coalesce((n.fournisseur_id = pg_temp.id('FB'))::text, 'vide'), ' ; ' order by n.cle) from public.noms_chantiers_lus n where n.cle in ('bastide ronde', 'bergerie haute')),
                       'bastide ronde|true ; bergerie haute|vide', 'NF-10 : après le retour arrière, affecter marche et retient, avec le fournisseur s''il est trouvé');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$ begin
  perform pg_temp.egal((select count(*)::int from lignes158 l join public.noms_chantiers_lus n on n.id = l.id and n.fournisseur_id is not distinct from l.fournisseur_id), (select count(*)::int from lignes158), 'NF-10 : aucune ligne perdue');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('A2'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('B1'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('R1'), 'BL-1') || ' ' || pg_temp.prop(pg_temp.id('R2'), 'BL-1'),
                       'ecriture:Y ecriture:X -:inconnu -:inconnu', 'NF-10 : 158 remise : chacun ses écritures');
end $$;
select pg_temp.aff(pg_temp.id('R1'), 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
do $$ begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('R1'), 'BL-1'), 'ecriture:Y', 'NF-10 : et la mémoire par fournisseur');
end $$;

-- ------------------------------------------------------------------ Le fournisseur est calculé UNE fois par facture, jamais une fois par bon
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
do $$
declare v_plan jsonb; v_bons numeric; v_f numeric; v_txt json;
begin
  execute format('explain (analyze, verbose, format json) select * from public.v_chantiers_lus_bons where facture_id = %L', pg_temp.id('N0')) into v_txt;
  v_plan := v_txt::jsonb -> 0 -> 'Plan';
  with recursive noeuds as (
    select v_plan as n union all select e.v from noeuds, lateral jsonb_array_elements(n -> 'Plans') e(v)
  )
  select max((n ->> 'Actual Loops')::numeric) filter (where (n -> 'Output')::text like '%fournisseur_facture_ia%'), max((v_plan ->> 'Actual Rows')::numeric) into v_f, v_bons from noeuds;
  perform pg_temp.egal(v_bons::int, 6, 'plan : la facture a six bons lus');
  perform pg_temp.egal(v_f::int, 1, 'plan : le fournisseur est calculé une seule fois pour la facture');
end $$;
