-- AF5a : LE CHANTIER LU SUR LE BON EST PROPOSÉ, ET LES ÉCRITURES RETENUES (migration 136). Données INVENTÉES seulement (espaces espace-a et espace-b, personnes
-- alice@exemple.test et bob@exemple.test, Fournisseur A, chantiers « Chantier X… »). Exemples à 100 €. Chaque message d'erreur commence par le numéro du critère du brief (C1 à C10).
-- Ces tests ne font PAS partie de la coche GitHub « Tests » : « node outils/base/tester.js » puis « --comme-cloudsql ».
\ir aides.inc
set lock_timeout = '20s';
reset role;
\ir interrupteur-eteint.inc
set statement_timeout = '180s';

-- Le test COMMENCE par rejouer 007 (qui redonne des droits à tous les rôles), puis 136 une seconde fois et 158 derrière (C10 : rejouable, et ses « revoke » reprennent ce que 007 redonne).
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
-- 177 (la mémoire commune et ses compteurs, qui retient aussi un nom exact) est retirée ici : ce fichier prouve l'état d'avant 177 ; 177 a son propre test, 177_memoire_choix_ia.sql.
\ir ../scripts/177-revenir.sql
-- 166 (« Toute la facture » retient aussi) est retirée ici : ce fichier prouve 136 et 158 seules (C4b compris) ; 166 a son propre test, 166_nom_chantier_toute_la_facture.sql.
\ir ../scripts/166-revenir.sql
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
create temp table p136 (nom text primary key, id uuid);
grant select, insert, update on p136 to public;
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from p136 where nom = current_setting('app.espace_id') || '/' || p $$;
create or replace function pg_temp.garder(p text, v uuid) returns uuid language sql as $$
  insert into p136 values (current_setting('app.espace_id') || '/' || p, v) on conflict (nom) do update set id = excluded.id returning id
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
-- fa(nom, textes des chantiers lus) : une facture « à valider » d'autant de lignes à 100 € que de bons ; le bon i (« BL-i ») couvre la ligne i et porte le texte i (null = pas de mention).
create or replace function pg_temp.fa(p_nom text, p_textes text[]) returns uuid language plpgsql as $$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_voie text := current_setting('app.par_ou', true); v_l jsonb; v_b jsonb; n int := array_length(p_textes, 1);
begin
  select jsonb_agg(pg_temp.lg('Article ' || i) order by i),
         jsonb_agg(jsonb_strip_nulls(jsonb_build_object('numero', 'BL-' || i, 'premiere_ligne', i, 'derniere_ligne', i, 'chantier', p_textes[i])) order by i)
    into v_l, v_b from generate_series(1, n) i;
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', p_nom, current_date - 3, 100 * n, 0, 100 * n, 'facture',
          jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren(case current_setting('app.espace_id') when 'espace-a' then '7100001' else '7100002' end)),
                             'lignes_lues', (select jsonb_agg(100) from generate_series(1, n)), 'bons', v_b))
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
  select coalesce(v.source, '-') || ':' || coalesce((select split_part(p.nom, '/', 2) from p136 p where p.id = v.chantier_propose_id), v.raison)
    from public.v_chantiers_lus_bons v where v.facture_id = p_f and v.bon_numero = p_bon
$$;
create or replace function pg_temp.n() returns integer language sql as $$ select count(*)::integer from public.noms_chantiers_lus $$;
create or replace function pg_temp.hors(p_sql text) returns void language plpgsql as $$
declare v_role text := current_user;
begin
  reset role;
  alter table public.chantiers disable trigger user;
  execute p_sql;
  alter table public.chantiers enable trigger user;
  if v_role <> session_user then execute format('set role %I', v_role); end if;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

-- ------------------------------------------------------------------ C1 : la clé de comparaison et « dépôt »
do $$
begin
  perform pg_temp.egal(public.norme_nom_chantier('  Résidence  des  LILAS -- (Bât. B) '), 'residence des lilas bat b', 'C1 : sans casse, accents, ponctuation ni espaces multiples');
  perform pg_temp.egal(public.norme_nom_chantier('RESIDENCE DES LILAS, BAT B'), public.norme_nom_chantier('résidence des lilas ; bât. b'), 'C1 : deux écritures du même nom ont la même clé');
  perform pg_temp.egal(public.norme_nom_chantier(' .. - '), null, 'C1 : un texte sans lettre ni chiffre n''a pas de clé');
  perform pg_temp.egal(public.norme_nom_chantier('Cœur de ville'), 'coeur de ville', 'C1 : « œ » se lit « oe »');
  perform pg_temp.egal((select bool_and(public.nom_chantier_est_depot(public.norme_nom_chantier(t))) from unnest(array['Dépôt', 'DEPOT', 'dépot.', 'Dépôts', 'Au dépôt', 'DEPOT NORD', 'notre dépôt']) t), true,
                       'C1 : « Dépôt » et ses variantes sont reconnus');
  perform pg_temp.egal((select bool_or(public.nom_chantier_est_depot(public.norme_nom_chantier(t))) from unnest(array['Chantier X', 'Rénovation du dépôt Nord', 'Depotoir']) t), false,
                       'C1 : un vrai nom de chantier n''est pas « dépôt »');
end $$;

-- ------------------------------------------------------------------ Deux espaces : fournisseur, agence, chantiers (X, Y en cours ; T terminé ; D1 et D2 de même nom ; R archivé)
reset role;
set role porte;
do $$
declare e text; v_s text; x record; c text;
begin
  foreach e in array array['espace-a', 'espace-b'] loop
    perform pg_temp.devant(e, case e when 'espace-a' then 'alice@exemple.test' else 'bob@exemple.test' end);
    v_s := pg_temp.siren(case e when 'espace-a' then '7100001' else '7100002' end);
    select y.agence_id, y.entreprise_id into x
      from public.creer_agence_et_fournisseur(pg_temp.siret(v_s), null, 'Fournisseur A', 'Agence A', 'Ville', current_setting('app.utilisateur')) y;
    foreach c in array array['X', 'Y', 'R'] loop
      perform pg_temp.garder(c, public.creer_chantier('Chantier ' || c, null, 'Client', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    end loop;
    perform pg_temp.garder('T', public.creer_chantier('Chantier T', null, 'Client', 'Adresse', 1000, 'termine', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D1', public.creer_chantier('Chantier Double', null, 'Client 1', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
    perform pg_temp.garder('D2', public.creer_chantier('chantier double', null, 'Client 2', 'Adresse', 1000, 'en_cours', null, null, current_setting('app.utilisateur')));
  end loop;
end $$;
select pg_temp.devant('espace-a', 'alice@exemple.test');
select pg_temp.hors(format('update public.chantiers set archive = true where id in (select id from p136 where nom = %L)', 'espace-a/R'));
select pg_temp.devant('espace-a', 'alice@exemple.test');

-- La facture F : 7 bons. 1 « CHANTIER  x. » (nom exact de X, autre écriture) ; 2 « Villa des Pins » (inconnu) ; 3 « Dépôt » ; 4 « Chantier double » (deux chantiers) ;
-- 5 « Chantier T » (terminé) ; 6 sans mention ; 7 « Chantier R » (archivé : comme inconnu).
do $$
begin
  perform pg_temp.fa('F', array['CHANTIER  x.', 'Villa des Pins', 'Dépôt', 'Chantier double', 'Chantier T', null, 'Chantier R']);
  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(pg_temp.id('F'))), 7, 'préparation : la facture F a sept bons');
end $$;

-- ------------------------------------------------------------------ C2 : la proposition (nom exact, inconnu, dépôt, ambigu, fermé) ; C3 : rien n'est enregistré
do $$
declare v_f uuid := pg_temp.id('F');
begin
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-1'), 'nom:X', 'C2 : le nom exact d''un chantier (autre casse, espaces, ponctuation) est proposé');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-2'), '-:inconnu', 'C2 : un texte inconnu n''est pas proposé');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-3'), '-:depot', 'C2 : « Dépôt » n''est jamais proposé');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-4'), '-:ambigu', 'C2 : un texte qui vise deux chantiers n''est pas proposé');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-5'), '-:ferme', 'C2 : un chantier fermé n''est pas proposé');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-6'), null, 'C2 : un bon sans mention n''a pas de ligne');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-7'), '-:inconnu', 'C2 : le nom d''un chantier archivé est un texte inconnu');
  perform pg_temp.egal((select count(*)::int from public.affectations_achats), 0, 'C3 : lire les propositions n''écrit aucune affectation');
  perform pg_temp.egal(pg_temp.n(), 0, 'C3 : lire les propositions ne retient aucune écriture');
  perform pg_temp.egal((select count(*)::int from public.v_affectation_lignes v where v.facture_id = v_f and v.ou <> 'a_choisir'), 0,
                       'C3 : une proposition ne compte pas : toutes les lignes restent « à choisir »');
end $$;

-- ------------------------------------------------------------------ C4 : la mémoire ; C5 : une écriture déjà connue ; C6 : ce qui n'est jamais retenu
do $$
declare v_f uuid := pg_temp.id('F'); v_g uuid;
begin
  -- C6 : valider la proposition du nom exact ne retient rien (déjà connue par son nom) ; « Dépôt » n'est jamais retenu ; toute la facture non plus.
  perform pg_temp.aff(v_f, 'bon', 'BL-1', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), 0, 'C6 : valider le nom exact d''un chantier ne retient aucune écriture');
  perform pg_temp.aff(v_f, 'bon', 'BL-3', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal(pg_temp.n(), 0, 'C6 : « Dépôt » n''est jamais retenu');
  perform pg_temp.aff(v_f, 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(v_f, 'bon', 'BL-6', 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(v_f, 'bon', 'BL-2', 'stock');
  perform pg_temp.egal(pg_temp.n(), 0, 'C6 : toute la facture, un bon sans mention et « Stock » ne retiennent rien');
  -- C4b (décision prise seul, relecture Fable de la PR 1285, point 2) : le chantier choisi sur le bon est CELUI DU DESSUS (toute la facture) : affecter_facture (100) n'écrit
  -- rien pour ce bon (« même valeur qu'au-dessus ») et l'écriture n'est PAS retenue. Cas courant (une facture d'un seul chantier) : y remédier toucherait affecter_facture.
  v_g := pg_temp.fa('K', array['Mas du Soleil']);
  perform pg_temp.aff(v_g, 'facture', null, 'chantier', pg_temp.id('Y'));
  perform pg_temp.aff(v_g, 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.n(), 0, 'C4b : le chantier du dessus choisi sur le bon ne retient pas l''écriture (limite connue)');
  perform pg_temp.egal(pg_temp.prop(v_g, 'BL-1'), '-:inconnu', 'C4b : l''écriture reste inconnue');
  -- C4 : une écriture encore inconnue + un chantier choisi sur le bon : retenue toute seule.
  perform pg_temp.aff(v_f, 'bon', 'BL-2', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal((select n.ecrit || '|' || n.cle || '|' || (n.chantier_id = pg_temp.id('X'))::text || '|' || n.cree_par from public.noms_chantiers_lus n),
                       'Villa des Pins|villa des pins|true|alice@exemple.test', 'C4 : l''écriture inconnue est retenue vers le chantier choisi, au nom de la personne');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-2'), 'ecriture:X', 'C4 : l''écriture retenue est maintenant proposée');
  v_g := pg_temp.fa('G', array['VILLA DES PINS !', 'villa  dés pins', 'Villa des Pins 2']);
  perform pg_temp.egal(pg_temp.prop(v_g, 'BL-1') || ' ' || pg_temp.prop(v_g, 'BL-2') || ' ' || pg_temp.prop(v_g, 'BL-3'), 'ecriture:X ecriture:X -:inconnu',
                       'C4 : sur une autre facture, la même écriture (casse, accents, ponctuation) est proposée ; une écriture voisine ne l''est pas (aucune ressemblance floue)');
  -- C5 : écriture déjà connue, autre choix : pour cette facture seulement.
  perform pg_temp.aff(v_g, 'bon', 'BL-1', 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal(pg_temp.n(), 1, 'C5 : un choix différent sur une écriture connue n''ajoute aucune ligne');
  perform pg_temp.egal(pg_temp.prop(v_g, 'BL-2'), 'ecriture:X', 'C5 : la proposition reste celle retenue');
end $$;
do $$
begin
  perform pg_temp.egal(pg_temp.n(), 1, 'C4 : une seule écriture retenue à ce stade');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'noms_chantiers_lus'), 1, 'C8 : l''écriture retenue est au journal');
end $$;

-- ------------------------------------------------------------------ C9 : la table des Réglages
do $$
declare v record;
begin
  select * into v from public.v_noms_chantiers_lus;
  perform pg_temp.egal(v.ecrit || '|' || v.chantier_nom || '|' || v.chantier_ferme::text || '|' || v.nb_proposes::text || '|' || (v.retenu_le is not null)::text,
                       'Villa des Pins|Chantier X|false|3|true', 'C9 : écrit, chantier, ouvert, 3 bons lus portent cette écriture, date');
end $$;
select pg_temp.hors(format('update public.chantiers set statut = ''termine'' where id in (select id from p136 where nom = %L)', 'espace-a/X'));
do $$
begin
  perform pg_temp.egal((select v.chantier_ferme from public.v_noms_chantiers_lus v), true, 'C9 : le chantier terminé est dit « fermé »');
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('G'), 'BL-2'), '-:ferme', 'C2 : une écriture retenue vers un chantier fermé n''est plus proposée');
end $$;
select pg_temp.hors(format('update public.chantiers set statut = ''en_cours'' where id in (select id from p136 where nom = %L)', 'espace-a/X'));

-- ------------------------------------------------------------------ C8 : droits, voies, cloisonnement
do $$
declare v_id uuid := (select id from public.noms_chantiers_lus); v_r text;
begin
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.noms_chantiers_lus (ecrit, cle, chantier_id) values (''Autre'', ''autre'', %L)', pg_temp.id('Y'))), 'nom_par_bouton',
                       'C8 : écrire directement dans la table est refusé');
  perform pg_temp.egal(pg_temp.detail_de(format('update public.noms_chantiers_lus set archive_le = now(), archive_par = ''x'' where id = %L', v_id)), 'nom_par_bouton',
                       'C8 : archiver directement est refusé');
  perform set_config('app.par_ou', 'n8n', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_nom_chantier_lu(%L)', v_id)), 'voie_refusee', 'C8 : la voie n8n ne supprime pas');
  perform set_config('app.par_ou', 'ecran', false);
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_nom_chantier_lu(%L)', gen_random_uuid())), 'nom_introuvable', 'C8 : une écriture inconnue');
  foreach v_r in array array['robot_reflets', 'indicateurs'] loop
    perform pg_temp.egal(has_table_privilege(v_r, 'public.noms_chantiers_lus', 'select') or has_table_privilege(v_r, 'public.v_chantiers_lus_bons', 'select')
                         or has_table_privilege(v_r, 'public.v_noms_chantiers_lus', 'select') or has_function_privilege(v_r, 'public.retirer_nom_chantier_lu(uuid)', 'execute'), false,
                         'C8 : ' || v_r || ' n''a aucun droit (même après un rejeu de 007)');
  end loop;
  perform pg_temp.egal(has_table_privilege('porte', 'public.noms_chantiers_lus', 'delete') or has_column_privilege('porte', 'public.noms_chantiers_lus', 'chantier_id', 'update'), false,
                       'C8 : la porte ne peut ni effacer ni changer le chantier d''une écriture');
  perform pg_temp.devant('espace-b', 'bob@exemple.test');
  perform pg_temp.egal(pg_temp.n(), 0, 'C8 : l''espace B ne voit pas les écritures de l''espace A');
  perform pg_temp.egal(pg_temp.detail_de(format('select public.retirer_nom_chantier_lu(%L)', v_id)), 'nom_introuvable', 'C8 : l''espace B ne supprime pas une écriture de l''espace A');
  perform pg_temp.fa('H', array['Villa des Pins']);
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('H'), 'BL-1'), '-:inconnu', 'C8 : l''écriture retenue dans l''espace A n''est pas proposée dans l''espace B');
  perform pg_temp.devant('espace-a', 'alice@exemple.test');
end $$;

-- ------------------------------------------------------------------ C7 : « Supprimer » = archiver ; plus proposée ; les factures rangées ne changent pas ; réapprise
do $$
declare v_id uuid := (select id from public.noms_chantiers_lus); v_f uuid := pg_temp.id('F'); v_g uuid := pg_temp.id('G'); v_avant integer;
begin
  select count(*)::int into v_avant from public.affectations_achats;
  perform pg_temp.egal(public.retirer_nom_chantier_lu(v_id), v_id, 'C7 : supprimer rend l''identifiant');
  perform pg_temp.egal((select (n.archive_le is not null)::text || '|' || n.archive_par from public.noms_chantiers_lus n where n.id = v_id), 'true|alice@exemple.test', 'C7 : la ligne est archivée, pas effacée');
  perform pg_temp.egal(public.retirer_nom_chantier_lu(v_id), v_id, 'C7 : supprimer deux fois ne fait rien de plus');
  perform pg_temp.egal((select count(*)::int from public.v_noms_chantiers_lus), 0, 'C7 : la table des Réglages ne la montre plus');
  perform pg_temp.egal(pg_temp.prop(v_g, 'BL-2'), '-:inconnu', 'C7 : l''écriture supprimée n''est plus proposée');
  perform pg_temp.egal((select count(*)::int from public.affectations_achats), v_avant, 'C7 : les factures déjà rangées ne changent pas');
  perform pg_temp.egal((select v.chantier_id = pg_temp.id('X') from public.v_affectation_lignes v where v.facture_id = v_f and v.position = 2), true, 'C7 : le bon rangé garde son chantier');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications j where j.table_nom = 'noms_chantiers_lus'), 2, 'C8 : la suppression est au journal');
  perform pg_temp.egal(pg_temp.detail_de(format('select set_config(''app.noms_chantiers_lus_porte'', ''1'', true); update public.noms_chantiers_lus set archive_le = null, archive_par = null where id = %L', v_id)),
                       'cle_metier_figee', 'C7 : une écriture archivée le reste');
  -- Réapprise : un nouveau choix sur la même écriture la retient de nouveau (vers le chantier choisi cette fois).
  perform pg_temp.aff(v_g, 'bon', 'BL-2', 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n where n.archive_le is null and n.chantier_id = pg_temp.id('Y')), 1, 'C7 : l''écriture est réapprise');
  perform pg_temp.egal(pg_temp.prop(v_f, 'BL-2'), 'ecriture:Y', 'C7 : elle est de nouveau proposée');
end $$;

-- ------------------------------------------------------------------ C8 (suite) : un robot, même avec la marque, n'écrit pas
reset role;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
grant select, insert on public.noms_chantiers_lus to robot_reflets;
set role robot_reflets;
do $$
begin
  perform set_config('app.noms_chantiers_lus_porte', '1', false);
  perform pg_temp.egal(pg_temp.detail_de(format('insert into public.noms_chantiers_lus (ecrit, cle, chantier_id) values (''Robot'', ''robot'', %L)', pg_temp.id('Y'))), 'nom_par_bouton',
                       'C8 : un robot avec la marque et le droit d''écrire est refusé par le cadenas');
  perform set_config('app.noms_chantiers_lus_porte', '', false);
end $$;
reset role;
revoke all on public.noms_chantiers_lus from robot_reflets;

-- ------------------------------------------------------------------ C10 : le retour arrière, puis la migration rejouée
select pg_temp.entrer('espace-a', 'migration');
\ir ../scripts/180-revenir.sql
\ir ../scripts/136-revenir.sql
do $$
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.v_chantiers_lus_bons', 'select') or has_table_privilege('porte', 'public.v_noms_chantiers_lus', 'select')
                       or has_function_privilege('porte', 'public.retirer_nom_chantier_lu(uuid)', 'execute'), false, 'C10 : après le retour arrière, la porte ne lit plus les vues ni la fonction');
  perform pg_temp.egal(exists (select 1 from pg_trigger t where t.tgname = 'zz_noms_chantiers_lus_retenir' and not t.tgisinternal), false, 'C10 : la mémoire est débranchée');
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus), 2, 'C10 : aucune ligne n''est retirée');
end $$;
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.aff(pg_temp.id('G'), 'bon', 'BL-3', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus), 2, 'C10 : après le retour arrière, affecter marche et ne retient plus rien');
end $$;
reset role;
select pg_temp.entrer('espace-a', 'migration');
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
begin
  perform pg_temp.egal(pg_temp.prop(pg_temp.id('F'), 'BL-2'), 'ecriture:Y', 'C10 : la migration rejouée remet les propositions');
  perform pg_temp.aff(pg_temp.id('G'), 'bon', 'BL-3', 'comme_au_dessus');
  perform pg_temp.aff(pg_temp.id('G'), 'bon', 'BL-3', 'chantier', pg_temp.id('X'));
  perform pg_temp.egal((select count(*)::int from public.noms_chantiers_lus n where n.cle = 'villa des pins 2' and n.archive_le is null), 1, 'C10 : et la mémoire');
end $$;
reset role;

-- ------------------------------------------------------------------ I8 (22/12/2026) : un BLOC d'une facture d'intérim (bon de type « INT », analyse de fournisseurs/interim.js) nourrit la même mémoire
-- Tout est inventé. Bloc 1 : nom et adresse ensemble ; bloc 2 : la même écriture (autre casse, autre ponctuation) ; bloc 3 : un texte de 200 caractères et un numéro de 80 (les deux limites) ;
-- bloc 4 : sans chantier lu.
set role porte;
select pg_temp.devant('espace-a', 'alice@exemple.test');
do $$
declare v_f uuid; v_id uuid; v record; v_n integer := (select count(*)::int from public.v_noms_chantiers_lus);
  v_adresse text := 'RUE DES LILAS;12 AVENUE DU PORT 13000 MARSEILLE 01';
  v_long text := rpad('RESIDENCE INVENTEE BATIMENT C ', 199, 'AVENUE DU PORT 13000 ') || '9';
  v_num text := rpad('2026.11 DUPONT', 79, 'X') || 'Z';
begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values ('Fournisseur A', 'INT-1', current_date - 3, 400, 0, 400, 'facture',
          jsonb_build_object('numero', 'INT-1', 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7100001')), 'lignes_lues', '[100,100,100,100]'::jsonb, 'bons', jsonb_build_array(
            jsonb_build_object('type', 'INT', 'numero', '2026.10 DUPONT MARTIN', 'date', null, 'commande', null, 'chantier', v_adresse, 'premiere_ligne', 1, 'derniere_ligne', 1, 'interimaire', 'DUPONT MARTIN', 'semaine', '2026.10', 'heures', 10, 'total_ht', 100),
            jsonb_build_object('type', 'INT', 'numero', '2026.11 DUPONT MARTIN', 'date', null, 'commande', null, 'chantier', 'Rue des Lilas ; 12 avenue du Port, 13000 Marseille 01', 'premiere_ligne', 2, 'derniere_ligne', 2, 'interimaire', 'DUPONT MARTIN', 'semaine', '2026.11'),
            jsonb_build_object('type', 'INT', 'numero', v_num, 'date', null, 'commande', null, 'chantier', v_long, 'premiere_ligne', 3, 'derniere_ligne', 3, 'interimaire', 'DUPONT', 'semaine', '2026.11'),
            jsonb_build_object('type', 'INT', 'numero', '2026.12 DUPONT MARTIN', 'date', null, 'commande', null, 'premiere_ligne', 4, 'derniere_ligne', 4, 'interimaire', 'DUPONT MARTIN', 'semaine', '2026.12'))))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(pg_temp.lg('H1'), pg_temp.lg('H2'), pg_temp.lg('H3'), pg_temp.lg('H4')), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform set_config('app.par_ou', 'ecran', false);

  perform pg_temp.egal((select count(*)::int from public.bons_de_facture(v_f)), 4, 'I8 : la base rend les quatre blocs');
  perform pg_temp.egal(pg_temp.prop(v_f, '2026.10 DUPONT MARTIN'), '-:inconnu', 'I8 : une adresse jamais vue n''est pas proposée : rien n''est choisi d''office');
  perform pg_temp.aff(v_f, 'bon', '2026.10 DUPONT MARTIN', 'chantier', pg_temp.id('X'));
  select * into v from public.v_noms_chantiers_lus n where n.ecrit = v_adresse;
  perform pg_temp.egal(v.chantier_nom || '|' || v.nb_proposes::text, 'Chantier X|2', 'I8 : l''écriture apprise est dans la table des Réglages, nom ET adresse entiers, avec son chantier et ses deux blocs');
  perform pg_temp.egal(pg_temp.prop(v_f, '2026.11 DUPONT MARTIN'), 'ecriture:X', 'I8 : le bloc suivant à la même adresse (casse, ponctuation) est proposé');
  v_id := v.id;

  perform pg_temp.aff(v_f, 'bon', v_num, 'chantier', pg_temp.id('Y'));
  perform pg_temp.egal((select n.ecrit = v_long from public.v_noms_chantiers_lus n where n.chantier_nom = 'Chantier Y' and n.ecrit like 'RESIDENCE INVENTEE%'), true, 'I8 : 200 caractères et un numéro de 80 : retenus en entier');
  perform pg_temp.egal(pg_temp.prop(v_f, v_num), 'ecriture:Y', 'I8 : et proposés');
  perform pg_temp.egal(pg_temp.prop(v_f, '2026.12 DUPONT MARTIN'), null, 'I8 : un bloc sans chantier lu n''a pas de proposition');

  perform pg_temp.egal(public.retirer_nom_chantier_lu(v_id), v_id, 'I8 : l''écriture d''un bloc se supprime');
  perform public.retirer_nom_chantier_lu((select n.id from public.v_noms_chantiers_lus n where n.ecrit = v_long));
  perform pg_temp.egal((select count(*)::int from public.v_noms_chantiers_lus), v_n, 'I8 : les deux écritures ont quitté la table des Réglages');
  perform pg_temp.egal(pg_temp.prop(v_f, '2026.11 DUPONT MARTIN'), '-:inconnu', 'I8 : supprimée, elle n''est plus proposée');
  perform pg_temp.egal((select a.chantier_id = pg_temp.id('X') from public.v_affectation_lignes a where a.facture_id = v_f and a.position = 1), true, 'I8 : le bloc déjà rangé garde son chantier');
end $$;
reset role;
