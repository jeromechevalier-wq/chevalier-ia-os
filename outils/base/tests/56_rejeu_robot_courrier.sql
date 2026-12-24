-- 56 : le REJEU des migrations sur une base qui a déjà des lignes « robot:courrier » (migration 054, module Courrier V1, PR 1). Données INVENTÉES.
-- Chaque message d'erreur commence par le numéro du critère de la PR 1 qu'il prouve :
--   1.8     rejeu complet jusqu'à la dernière migration, sur une base neuve puis sur une base qui a déjà des lignes « robot:courrier » : les contraintes
--           …_par_ou_liste, …_cree_par_liste (et toutes les « …_liste ») sont VALIDÉES ; l'empreinte du schéma (empreinte-schema.sql) est celle de la base neuve ;
--           les droits du rôle robot_courrier n'ont pas bougé. (Les droits de porte, robot_reflets et indicateurs sur les TABLES de Courrier ne se testent
--           qu'à partir de la PR 2, qui crée ces tables : critère 2.17. Ici, on vérifie qu'aucune table courrier_… n'existe encore.)
--   1.8 bis 010 rejouée AVEC et SANS la variable email_jerome ne réécrit aucune ligne « robot:courrier » (ni « qui », ni « par où »). Le rejeu complet se fait
--           SANS email_jerome (procédure de 054 et REGLES.md) : avec elle, 010, jouée entre 009 (ancienne liste) et 054, réécrirait ces lignes en « n8n » ;
--           054 le REFUSE alors (garde-fou), et la transaction annule tout : aucune ligne changée.
-- La liste des migrations rejouées ci-dessous est à compléter à chaque nouvelle migration (vérifié par tests/base-espace-partout.test.js, E-7 bis).
\ir aides.inc

-- ------------------------------------------------------------------ 1.8 : base neuve (migrations jouées deux fois par tester.js)
create or replace function pg_temp.listes_non_validees() returns text language sql as $$
  select string_agg(c.relname || '.' || k.conname, ', ' order by 1) from pg_constraint k join pg_class c on c.oid = k.conrelid
   where c.relnamespace = 'public'::regnamespace and k.contype = 'c' and k.conname like '%\_liste' and not k.convalidated
$$;
-- Les droits du robot (tables, colonnes, fonctions), pour les comparer avant / après le rejeu.
create or replace function pg_temp.droits_robot() returns text language sql as $$
  select coalesce(string_agg(x, '|' order by x), '') from (
    select 'table:' || c.relname || ':' || p.p as x
      from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('robot_courrier', c.oid, p.p)
    union all
    select 'fonction:' || p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('robot_courrier', p.oid, 'execute')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')
    union all
    select 'schema:usage' where has_schema_privilege('robot_courrier', 'public', 'usage')) s
$$;
do $$
begin
  if pg_temp.listes_non_validees() is not null then
    raise exception '1.8 : base neuve : contraintes de liste fermée non validées : %', pg_temp.listes_non_validees();
  end if;
  -- PR 2 (055) : les tables Courrier existent : leurs droits après le rejeu de 007 sont prouvés plus bas (2.17), sur la base rejouée.
  if (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'courrier\_%') <> 12 then
    raise exception '2.17 : les douze tables courrier_… de 055, 056, 057 et 067 sont attendues dans la base neuve';
  end if;
end $$;
-- Les droits de robot_lecture (058, PR 7b : tables, colonnes, fonctions), pour les comparer avant / après le rejeu complet (007 redonne tout à porte et robot_reflets, jamais à robot_lecture).
create or replace function pg_temp.droits_lecture() returns text language sql as $$
  select coalesce(string_agg(x, '|' order by x), '') from (
    select 'table:' || c.relname || ':' || p.p as x
      from pg_class c cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege('robot_lecture', c.oid, p.p)
    union all
    select 'colonne:' || c.relname || '.' || a.attname || ':' || x.privilege_type
      from pg_attribute a join pg_class c on c.oid = a.attrelid, lateral aclexplode(a.attacl) x
     where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped and a.attacl is not null and x.grantee = 'robot_lecture'::regrole
    union all
    select 'fonction:' || p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('robot_lecture', p.oid, 'execute')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.classid = 'pg_proc'::regclass and d.deptype = 'e')) s
$$;
create temp table droits_avant_56 as select pg_temp.droits_robot() as d, pg_temp.droits_lecture() as l;
-- 2.17 : les droits des quatre rôles sur les tables ET les vues Courrier (rôle, table, droit), à comparer à ceux de la spec (§3 « Droits », §2.4 « Badge »).
create or replace function pg_temp.droits_courrier() returns text language sql as $$
  select coalesce(string_agg(x, '|' order by x), '') from (
    select r.r || ':' || c.relname || ':' || p.p as x
      from pg_class c cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier')) r(r)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(p)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and (c.relname like 'courrier\_%' or c.relname like 'v\_courrier%')
       and has_table_privilege(r.r, c.oid, p.p)) s
$$;
create or replace function pg_temp.droits_courrier_attendus() returns text language sql as $$
  select string_agg(x, '|' order by x) from (
    select 'porte:' || t || ':SELECT' as x from unnest(array['courrier_etiquettes', 'courrier_courriels', 'courrier_pieces',
      'courrier_tournees', 'v_courrier', 'v_courrier_compteurs', 'v_courrier_etiquettes', 'v_courrier_sans_piece_mois', 'v_courrier_boites_ecran',
      -- 056 : les règles, leur journal, les propositions et les tris (lecture) et leurs vues
      'courrier_regles', 'courrier_regles_journal', 'courrier_propositions', 'courrier_tris', 'v_courrier_regles_etat', 'v_courrier_bandeau',
      'courrier_rangements', 'courrier_uids',   -- 057 : les rangements ; 067 : la trace de la relève (lecture)
      'v_courrier_adresses_autorisees', 'v_courrier_expediteurs_inconnus']) t   -- 071 : les expéditeurs (lecture)
    union all select 'porte:' || t || ':INSERT' from unnest(array['courrier_regles', 'courrier_regles_journal', 'courrier_propositions', 'courrier_tris', 'courrier_rangements']) t   -- 056 et 057 : ajout seul
    union all select 'robot_courrier:' || t || ':SELECT' from unnest(array['courrier_boites', 'courrier_boites_journal', 'courrier_tournees', 'courrier_courriels',
      'v_courrier_boites', 'courrier_regles', 'courrier_regles_journal', 'courrier_etiquettes']) t   -- 056 : les trois dernières, pour proposer
    union all select 'robot_courrier:' || t || ':INSERT' from unnest(array['courrier_courriels', 'courrier_pieces', 'courrier_tournees', 'courrier_propositions']) t   -- 056 : propositions
    union all select 'robot_courrier:courrier_uids:' || p from unnest(array['SELECT', 'INSERT']) p) s   -- 067 : la trace de la relève
$$;
create temp table droits_courrier_avant_56 as select pg_temp.droits_courrier() as d;

-- L'empreinte du schéma de la base neuve, écrite dans un dossier temporaire (supprimé à la fin).
\set d56 `mktemp -d`
\o :d56/avant.txt
\ir ../empreinte-schema.sql
\o

-- ------------------------------------------------------------------ Des lignes « robot:courrier » (comme le robot les écrira)
-- Une fiche écrite avec la personne et le chemin du robot (cree_par, modifie_par, par_ou, journal automatique et journal métier), et une ligne de journal
-- ajoutée sous le rôle robot_courrier lui-même.
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
create temp table repere_56 as
  select public.creer_chantier('Chantier R (inventé)', null, 'Client R', 'Adresse R', 100, 'en_cours', null, null, 'robot:courrier') as chantier_id;
grant select on repere_56 to public;
set role robot_courrier;
insert into public.journal_modifications (table_nom, action, qui) values ('chantiers', 'insert', 'robot:courrier');
reset role;
select set_config('app.par_ou', '', false);
-- 7b.11 ter (058, PR 7b) : les mêmes lignes avec « robot:lecture » (une fiche, une ligne de journal ajoutée sous le rôle robot_lecture lui-même).
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
create temp table repere_56_lecture as
  select public.creer_chantier('Chantier L (inventé)', null, 'Client L', 'Adresse L', 100, 'en_cours', null, null, 'robot:lecture') as chantier_id;
grant select on repere_56_lecture to public;
set role robot_lecture;
insert into public.journal_modifications (table_nom, action, qui) values ('chantiers', 'insert', 'robot:lecture');
reset role;
select set_config('app.par_ou', '', false);
-- 083 (PR 2 de la Trésorerie) : les mêmes lignes avec « robot:routine » (une fiche, une ligne de journal), pour prouver qu'un rejeu complet ne les réécrit pas.
select pg_temp.entrer('espace-a', 'robot:routine');
select set_config('app.par_ou', 'robot:routine', false);
create temp table repere_56_routine as
  select public.creer_chantier('Chantier R (inventé)', null, 'Client R', 'Adresse R', 100, 'en_cours', null, null, 'robot:routine') as chantier_id;
grant select on repere_56_routine to public;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'migration');
-- C2.3 (095) : un article interne en « planche » (unité ajoutée par 095) : le rejeu complet (009 remet l'ancienne liste, 095 la reprend) passe sans erreur et la contrainte reste valide.
create temp table repere_56_planche as select public.creer_article_reference('Planche de coffrage 27x200 (inventée)', 'planche', 'alice@exemple.test') as id;
grant select on repere_56_planche to public;

-- L'état des lignes « robot:courrier » (empreinte de leur contenu), à comparer après chaque rejeu.
create or replace function pg_temp.lignes_robot() returns text language sql as $$
  select (select string_agg(c.id || ':' || c.cree_par || ':' || c.modifie_par || ':' || coalesce(c.par_ou, '-'), '|' order by c.id)
            from public.chantiers c where c.cree_par in ('robot:courrier', 'robot:lecture', 'robot:routine'))
      || '#' || (select string_agg(j.id || ':' || j.qui || ':' || coalesce(j.par_ou, '-'), '|' order by j.id)
            from public.journal_modifications j where j.qui in ('robot:courrier', 'robot:lecture', 'robot:routine'))
$$;
do $$
declare v_c int; v_j int;
begin
  select count(*)::int into v_c from public.chantiers where cree_par = 'robot:courrier' and modifie_par = 'robot:courrier' and par_ou = 'robot:courrier';
  select count(*)::int into v_j from public.journal_modifications where qui = 'robot:courrier' and par_ou = 'robot:courrier';
  perform pg_temp.egal(v_c, 1, '1.8 : une fiche « robot:courrier » plantée');
  if v_j < 2 then raise exception '1.8 : au moins deux lignes de journal « robot:courrier » plantées (trouvé %)', v_j; end if;
  perform pg_temp.egal((select count(*)::int from public.chantiers where cree_par = 'robot:lecture' and modifie_par = 'robot:lecture' and par_ou = 'robot:lecture'), 1, '7b.11 ter : une fiche « robot:lecture » plantée');
  perform pg_temp.egal((select count(*)::int from public.chantiers where cree_par = 'robot:routine' and modifie_par = 'robot:routine' and par_ou = 'robot:routine'), 1, '083 : une fiche « robot:routine » plantée');
  if (select count(*) from public.journal_modifications where qui = 'robot:routine' and par_ou = 'robot:routine') < 1 then
    raise exception '083 : au moins une ligne de journal « robot:routine » plantée';
  end if;
  if (select count(*) from public.journal_modifications where qui = 'robot:lecture' and par_ou = 'robot:lecture') < 2 then
    raise exception '7b.11 ter : au moins deux lignes de journal « robot:lecture » plantées (la fiche et l''ajout sous le rôle)';
  end if;
end $$;
create temp table lignes_avant_56 as select pg_temp.lignes_robot() as l;

-- ------------------------------------------------------------------ 1.8 bis : 010 rejouée seule, AVEC puis SANS l'e-mail
\set email_jerome 'jerome@exemple.test'
\ir ../migrations/010_nettoyage_au_format.sql
\unset email_jerome
\ir ../migrations/010_nettoyage_au_format.sql
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal(pg_temp.lignes_robot(), (select l from lignes_avant_56), '1.8 bis : 010 (avec puis sans email_jerome) ne réécrit aucune ligne robot:courrier');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where action = 'mise_au_format'), 0, '1.8 bis : aucune mise au format');
  if pg_temp.listes_non_validees() is not null then
    raise exception '1.8 bis : après 010, contraintes non validées : %', pg_temp.listes_non_validees();
  end if;
end $$;

-- ------------------------------------------------------------------ 1.8 : rejeu complet (sans email_jerome), jusqu'à la DERNIÈRE migration
select pg_temp.entrer(null, '');
\ir ../migrations/001_socle.sql
\ir ../migrations/002_referentiels.sql
\ir ../migrations/003_reflets.sql
\ir ../migrations/004_factures.sql
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/006_vues.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/008_porte.sql
\ir ../migrations/009_listes_fermees.sql
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/011_derniere_information.sql
\ir ../migrations/012_cadenas_et_tracage.sql
\ir ../migrations/013_mode_d_emploi.sql
\ir ../migrations/014_catalogue_vente.sql
\ir ../migrations/015_ouvrages_composants.sql
\ir ../migrations/016_articles_vente_references.sql
\ir ../migrations/017_devis.sql
\ir ../migrations/018_noms_generiques_catalogue.sql
\ir ../migrations/019_ibans_faux.sql
\ir ../migrations/020_cles_metier.sql
\ir ../migrations/021_fournisseurs_modifiables.sql
\ir ../migrations/022_decider_facture.sql
\ir ../migrations/023_voie_n8n.sql
\ir ../migrations/024_iban_malgre_alerte.sql
\ir ../migrations/025_code_chantier_fige.sql
\ir ../migrations/026_changer_chantier_facture.sql
\ir ../migrations/027_fournisseur_essai.sql
\ir ../migrations/028_iban_saisi_et_fournisseur_cree.sql
\ir ../migrations/029_defaire_groupe.sql
\ir ../migrations/030_refus_sans_trace.sql
\ir ../migrations/031_valider_rapprochement.sql
\ir ../migrations/032_verrou_iban.sql
\ir ../migrations/033_iban_saisi_antifraude.sql
\ir ../migrations/034_ancien_chantier_attendu.sql
\ir ../migrations/035_poids_et_sans_equivalent.sql
\ir ../migrations/036_facture_test.sql
\ir ../migrations/037_iban_facture_refusee.sql
\ir ../migrations/038_suggestion_verrou_reference.sql
\ir ../migrations/039_vues_prix_rapides.sql
\ir ../migrations/040_refus_memorise.sql
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
\ir ../migrations/042_balai_suggestions_seules.sql
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/049_surcout_fournisseurs.sql
\ir ../migrations/050_espace_id_partout.sql
\ir ../migrations/051_prix_reference.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/053_note_suivi.sql
\ir ../migrations/054_voie_robot_courrier.sql
\ir ../migrations/055_tables_courrier.sql
\ir ../migrations/056_tri_regles_courrier.sql
\ir ../migrations/057_pont_achats_courrier.sql
\ir ../migrations/058_lecture_courrier.sql
\ir ../migrations/059_preferences_personnes.sql
\ir ../migrations/060_negocier_tout_article.sql
\ir ../migrations/062_nom_court.sql
\ir ../migrations/063_journal_negociation.sql
\ir ../migrations/064_journal_negociation_reprise.sql
\ir ../migrations/065_regle_etat_negociation.sql
\ir ../migrations/066_avoir_envisageable.sql
\ir ../migrations/067_courrier_uids.sql
\ir ../migrations/068_reprise_reouverture.sql
\ir ../migrations/069_lecture_plusieurs_documents.sql
\ir ../migrations/070_relecture_facture.sql
\ir ../migrations/071_courrier_tri_automatique.sql
\ir ../migrations/072_relecture_remplace_lignes.sql
\ir ../migrations/073_references_fourre_tout.sql
\ir ../migrations/074_correction_facture_entete.sql
\ir ../migrations/075_correction_facture_lignes.sql
\ir ../migrations/076_droits_fonctions_067_072.sql
\ir ../migrations/078_contacts_fournisseur.sql
\ir ../migrations/079_appel_negociation.sql
\ir ../migrations/080_ibans_arrivee.sql
\ir ../migrations/081_previsionnel.sql
\ir ../migrations/082_tresorerie.sql
\ir ../migrations/083_tresorerie_pont.sql
\ir ../migrations/084_tresorerie_societes_repetitions.sql
\ir ../migrations/085_tresorerie_copie.sql
\ir ../migrations/086_previsionnel_balance_pdf.sql
\ir ../migrations/087_tresorerie_reprise.sql
\ir ../migrations/088_reglages_ia.sql
\ir ../migrations/089_relecture_a_fond.sql
\ir ../migrations/090_suggestions_ia.sql
\ir ../migrations/091_ecarts_lecture.sql
\ir ../migrations/092_erreurs_connues.sql
\ir ../migrations/093_ibans_reconnus.sql
\ir ../migrations/095_unite_planche.sql
\ir ../migrations/097_notes_unite_reference.sql
\ir ../migrations/099_tresorerie_sauvegarde.sql
\ir ../migrations/100_affectations_achats.sql
\ir ../migrations/101_tresorerie_doublons.sql
\ir ../migrations/102_tresorerie_reprise_repetitions.sql
\ir ../migrations/103_chiffres_par_parts.sql
\ir ../migrations/104_etat_factures_ia.sql
\ir ../migrations/105_historique_facture.sql
\ir ../migrations/106_vues_legeres.sql
\ir ../migrations/107_lecture_ia_acquittements.sql
\ir ../migrations/108_repartition_rangee.sql
\ir ../migrations/109_ordre_bloc_restantes.sql
\ir ../migrations/110_vend_fournisseur.sql
\ir ../migrations/111_relecture_identite.sql
\ir ../migrations/112_ordre_bloc_assistant.sql
\ir ../migrations/113_rejet_factures.sql
\ir ../migrations/114_liens_articles_arrivee.sql
\ir ../migrations/116_erreurs_rallumage.sql
\ir ../migrations/117_fin_archivage_factures.sql
\ir ../migrations/118_accepter_hausses.sql
\ir ../migrations/119_suivi_migrations.sql
\ir ../migrations/120_crmsql.sql
\ir ../migrations/121_facture_a_la_main.sql
\ir ../migrations/122_tresorerie_modele_neuf.sql
\ir ../migrations/124_historique_index.sql
\ir ../migrations/125_previsionnel_reperes.sql
\ir ../migrations/127_factures_reperes.sql
\ir ../migrations/128_meme_facture_oui.sql
\ir ../migrations/129_types_de_fiche.sql
\ir ../migrations/130_factures_reperes_passages.sql
\ir ../migrations/131_hausse_sans_seuil.sql
\ir ../migrations/132_hausse_persistante.sql
\ir ../migrations/133_reperes_numero_facture.sql
\ir ../migrations/134_reperes_archivage_autre_voie.sql
\ir ../migrations/135_factures_avancement.sql
\ir ../migrations/136_noms_chantiers_lus.sql
\ir ../migrations/137_carnets_hausses.sql
\ir ../migrations/138_factures_controles.sql
\ir ../migrations/139_bl_lectures.sql
\ir ../migrations/140_relecture_code_toute_facture.sql
\ir ../migrations/141_relecture_code_ligne_touchee.sql
\ir ../migrations/142_points_acquittes.sql
\ir ../migrations/143_corriger_sans_rouvrir.sql
\ir ../migrations/144_corriger_ligne_sans_rouvrir.sql
\ir ../migrations/145_compter_sans_valider.sql
\ir ../migrations/146_carnets_reprise_par_espace.sql
\ir ../migrations/147_unites_imprimees.sql
\ir ../migrations/149_agence_par_le_depot.sql
\ir ../migrations/150_regroupement_suit_reference.sql
\ir ../migrations/151_relecture_depot.sql
\ir ../migrations/152_agence_depot_suite.sql
\ir ../migrations/153_reperes_bon_entier.sql
\ir ../migrations/154_reperes_champs_facture.sql
\ir ../migrations/155_rejetee_hors_prix_reference.sql
\ir ../migrations/156_negociation_porte.sql
\ir ../migrations/157_bl_liens.sql
\ir ../migrations/158_noms_chantiers_par_fournisseur.sql
\ir ../migrations/159_completer_siren_fournisseur.sql
\ir ../migrations/160_copie_rejetee_ne_compte_plus.sql
\ir ../migrations/161_negocier_facture_non_rejetee.sql
\ir ../migrations/162_copie_message_enjeu_an.sql
\ir ../migrations/163_proposition_negociation.sql
\ir ../migrations/164_copie_comptee_hors_avoir.sql
\ir ../migrations/165_vitesse_negociation.sql
\ir ../migrations/166_nom_chantier_toute_la_facture.sql
\ir ../migrations/167_chantier_suit_liste.sql
\ir ../migrations/169_plancher_sans_carnet.sql
\ir ../migrations/170_enjeu_prix_avant_hausse.sql
\ir ../migrations/173_prix_de_reference_negocie.sql
\ir ../migrations/174_favoris_articles.sql
\ir ../migrations/175_agence_enregistree_tout_de_suite.sql
\ir ../migrations/176_regroupement_unite_retiree.sql
\ir ../migrations/177_memoire_choix_ia.sql
\ir ../migrations/178_etoile_par_lien.sql
\ir ../migrations/179_bons_deja_factures.sql
\ir ../migrations/180_bl_ecritures_main.sql
\ir ../migrations/181_comptes_achats.sql
\ir ../migrations/182_controles_passes_base_neuve.sql
\ir ../migrations/183_nom_chantier_pas_une_personne.sql
\ir ../migrations/185_etiquette_calcul.sql
\ir ../migrations/186_compte_du_fournisseur.sql
\ir ../migrations/187_rentabilite_socle.sql
\ir ../migrations/188_courrier_motif_sans_suite.sql
\ir ../migrations/189_facture_main_compte.sql
\ir ../migrations/190_memoire_categories.sql
\ir ../migrations/191_facture_main_oui_comptee.sql
\ir ../migrations/192_corriger_premiere_facture.sql
\ir ../migrations/193_meme_facture_hors_taxe.sql
\ir ../migrations/195_rapport_achats_categories.sql
\ir ../migrations/196_facture_main_controles.sql
\ir ../migrations/197_automatique_categories.sql
\ir ../migrations/198_deux_factures_differentes.sql
\ir ../migrations/199_tresorerie_montant_paye_fige.sql
\ir ../migrations/200_tresorerie_reporter_paiement.sql
\ir ../migrations/201_tresorerie_assistant.sql
\ir aides.inc
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  if pg_temp.listes_non_validees() is not null then
    raise exception '1.8 : après le rejeu complet, contraintes de liste fermée non validées : %', pg_temp.listes_non_validees();
  end if;
  perform pg_temp.egal(pg_temp.lignes_robot(), (select l from lignes_avant_56), '1.8 bis : le rejeu complet (sans email_jerome) ne réécrit aucune ligne robot:courrier');
  perform pg_temp.egal(pg_temp.droits_robot(), (select d from droits_avant_56), '1.8 : les droits de robot_courrier sont les mêmes après le rejeu');
  perform pg_temp.egal(pg_temp.droits_lecture(), (select l from droits_avant_56), '7b.11 bis : les droits de robot_lecture sont les mêmes après le rejeu complet (007 ne lui rend rien)');
  perform pg_temp.egal(pg_has_role('robot_lecture', 'robot_reflets', 'usage'), false, '7b.11 bis : après le rejeu complet, robot_lecture n''hérite toujours pas de robot_reflets');
  perform pg_temp.egal(pg_has_role('robot_lecture', 'robot_reflets', 'member'), true, '7b.11 bis : après le rejeu complet, il en est toujours membre (le cadenas le laisse passer)');
  perform pg_temp.egal(public.est_par_ou_valide('robot:lecture'), true, '7b.11 ter : après le rejeu complet, robot:lecture est toujours un « par où » valide');
  perform pg_temp.egal(public.est_par_ou_valide('robot:routine'), true, '083 : après le rejeu complet, robot:routine est toujours un « par où » valide');
  perform pg_temp.egal((select unite_reference from public.articles_reference where id = (select id from repere_56_planche)), 'planche', 'C2.3 : après le rejeu complet, l''article en planche est toujours là');
  perform pg_temp.egal('planche' = any (public.liste_unites()), true, 'C2.3 : après le rejeu complet, planche est dans la liste (095 rejouée après 009)');
  perform pg_temp.egal('robot:routine' = any (public.acteurs_sans_personne()), true, '083 : après le rejeu complet, robot:routine est toujours un acteur sans personne');
  -- 2.17 (fin du 1.8) : APRÈS le rejeu complet (007 y a redonné lecture, ajout et modification à porte et robot_reflets, la lecture à indicateurs), les droits des
  -- quatre rôles sur les tables Courrier sont exactement ceux de 055 : chaque droit examiné, aucun en trop.
  perform pg_temp.egal(pg_temp.droits_courrier(), (select d from droits_courrier_avant_56),
    '2.17 : après le rejeu complet (007 comprise), les droits des quatre rôles sur les tables Courrier sont ceux de 055');
  perform pg_temp.egal(pg_temp.droits_courrier(), pg_temp.droits_courrier_attendus(), '2.17 : les droits sont EXACTEMENT ceux de la spec (porte : lecture ; robot_courrier : dépôt ; n8n et Pilotage : rien)');
end $$;
-- 7b.11 bis (058) : APRÈS le rejeu complet de 007 (qui redonne à porte et à robot_reflets lecture, ajout et modification sur les tables), robot_lecture est toujours refusé partout
-- sauf là où 058 le laisse passer : tables de Courrier, décisions, tables du CRM (lecture ET ajout), fiche (hors ses deux colonnes de clés), lignes lues (hors archive_le).
select pg_temp.entrer('espace-a', 'robot:lecture');
select set_config('app.par_ou', 'robot:lecture', false);
set role robot_lecture;
do $$
declare v_t text;
begin
  foreach v_t in array array['courrier_courriels', 'courrier_pieces', 'courrier_tris', 'courrier_propositions', 'courrier_rangements', 'courrier_regles', 'courrier_boites', 'achats_bl_recus',
                              'ibans_confirmes', 'chantiers', 'fournisseurs', 'articles_fournisseur'] loop
    begin execute format('select 1 from public.%I limit 1', v_t); raise exception '7b.11 bis : robot_lecture a pu lire % après le rejeu', v_t; exception when insufficient_privilege then null; end;
  end loop;
  -- 089 : couts_ia n'est lisible que par deux colonnes (workflow, cout_eur) ; tout le reste lui reste refusé.
  begin perform modele from public.couts_ia limit 1; raise exception '7b.11 bis : robot_lecture a pu lire une colonne de couts_ia après le rejeu'; exception when insufficient_privilege then null; end;
  begin perform * from public.couts_ia limit 1; raise exception '7b.11 bis : robot_lecture a pu lire toute la table couts_ia après le rejeu'; exception when insufficient_privilege then null; end;
  foreach v_t in array array['courrier_courriels', 'courrier_pieces', 'courrier_tris', 'courrier_propositions', 'courrier_rangements', 'courrier_regles', 'courrier_boites', 'achats_bl_recus',
                              'factures_decisions', 'ibans_confirmes', 'chantiers', 'fournisseurs', 'articles_fournisseur', 'factures_corrections'] loop
    begin execute format('insert into public.%I default values', v_t); raise exception '7b.11 bis : robot_lecture a pu ajouter dans % après le rejeu', v_t; exception when insufficient_privilege then null; end;
  end loop;
  -- 069 : sur la fiche, il n'ajoute que ses deux clés (documents suivants d'un même fichier) ; aucune autre colonne.
  begin insert into public.factures_identite (chantier_id) values (null); raise exception '7b.11 bis : robot_lecture a pu ajouter une fiche avec un chantier après le rejeu'; exception when insufficient_privilege then null; end;
  begin update public.factures_identite set chantier_id = null; raise exception '7b.11 bis : robot_lecture a pu changer le chantier d''une fiche après le rejeu'; exception when insufficient_privilege then null; end;
  begin update public.factures_scans set numero = 'X'; raise exception '7b.11 bis : robot_lecture a pu modifier un scan après le rejeu'; exception when insufficient_privilege then null; end;
  begin update public.lignes_facture_lues set designation = 'X'; raise exception '7b.11 bis : robot_lecture a pu modifier une ligne lue après le rejeu'; exception when insufficient_privilege then null; end;
  begin delete from public.factures_scans; raise exception '7b.11 bis : robot_lecture a pu supprimer un scan après le rejeu'; exception when insufficient_privilege then null; end;
  begin insert into public.factures_scans (source_nom, source_ref) values ('n8n', 'x/1'); raise exception '7b.11 bis : robot_lecture a pu écrire un scan n8n après le rejeu';
  exception when insufficient_privilege or others then if sqlstate <> '42501' and sqlerrm not like '%reflet_robot_seulement%' and sqlerrm not like 'factures_scans : le rôle de lecture%' then raise; end if; end;
end $$;
reset role;
select set_config('app.par_ou', '', false);
select pg_temp.entrer('espace-a', 'migration');

-- P8.9 (059, préférences par personne) : APRÈS le rejeu complet (007 redonne select, insert, update à porte et robot_reflets, select à indicateurs, execute sur toutes les fonctions ;
-- 012 et 057 passent après ; 059 est rejouée en dernier), les droits sur la table et les fonctions sont EXACTEMENT ceux de 059 : rien en trop pour n8n, Pilotage et le robot du Courrier.
do $$
declare v_r text; v_p text; v_f text; v_col text;
begin
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'SELECT') and has_table_privilege('porte', 'public.preferences_personnes', 'INSERT'), true, 'P8.9 : après le rejeu complet, porte lit et ajoute');
  perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', 'UPDATE'), false, 'P8.9 : après le rejeu complet, porte n''a pas la mise à jour de la table entière');
  perform pg_temp.egal(has_column_privilege('porte', 'public.preferences_personnes', 'archive_le', 'UPDATE'), true, 'P8.9 : après le rejeu complet, porte met à jour archive_le');
  for v_col in select a.attname from pg_attribute a where a.attrelid = 'public.preferences_personnes'::regclass and a.attnum > 0 and not a.attisdropped and a.attname <> 'archive_le' loop
    perform pg_temp.egal(has_column_privilege('porte', 'public.preferences_personnes', v_col, 'UPDATE'), false, 'P8.9 : après le rejeu complet, porte ne met pas à jour ' || v_col);
  end loop;
  foreach v_p in array array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
    perform pg_temp.egal(has_table_privilege('porte', 'public.preferences_personnes', v_p), false, 'P8.9 : après le rejeu complet, porte n''a pas ' || v_p);
  end loop;
  foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
    foreach v_p in array array['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] loop
      perform pg_temp.egal(has_any_column_privilege(v_r, 'public.preferences_personnes', v_p), false, 'P8.9 : après le rejeu complet, ' || v_r || ' n''a aucun droit ' || v_p);
    end loop;
    foreach v_p in array array['DELETE', 'TRUNCATE', 'TRIGGER'] loop
      perform pg_temp.egal(has_table_privilege(v_r, 'public.preferences_personnes', v_p), false, 'P8.9 : après le rejeu complet, ' || v_r || ' n''a pas ' || v_p);
    end loop;
  end loop;
  foreach v_f in array array['public.lister_preferences_personnes(text)', 'public.enregistrer_preference_personne(text, text, text, jsonb)', 'public.retirer_preference_personne(text, text, text)',
                              'public.preference_personne_acces()', 'public.preference_personne_verifier(text, text, text)'] loop
    perform pg_temp.egal(has_function_privilege('porte', v_f, 'EXECUTE'), true, 'P8.9 : après le rejeu complet, porte exécute ' || v_f);
    foreach v_r in array array['robot_reflets', 'indicateurs', 'robot_courrier'] loop
      perform pg_temp.egal(has_function_privilege(v_r, v_f, 'EXECUTE'), false, 'P8.9 : après le rejeu complet (007 y avait donné execute), ' || v_r || ' n''exécute pas ' || v_f);
    end loop;
  end loop;
end $$;
-- 4.16 (d) (Courrier PR 4, 057) : APRÈS le rejeu complet (007 puis 012 retirent l'ajout à porte sur les reflets ; 057 est rejouée après eux), la porte peut encore insérer un scan
-- « courriel:courrier » et RIEN d'autre ; les lignes lues et couts_ia lui restent refusés ; robot_reflets garde ses droits.
select pg_temp.entrer('espace-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
set role porte;
do $$
declare v uuid := gen_random_uuid(); w uuid := gen_random_uuid();
begin
  insert into public.factures_scans (source_nom, source_ref, fichier_path) values ('courriel:courrier', v || '/' || w, 'courrier/' || v || '/' || w);
  perform pg_temp.egal((select count(*)::int from public.factures_scans where source_ref = v || '/' || w), 1, '4.16 (d) : après le rejeu complet, la porte insère encore un scan courriel:courrier');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref) values (%L, %L)', 'depot', gen_random_uuid()::text), 'reflet_robot_seulement');
  perform pg_temp.doit_echouer('insert into public.factures_scans (fournisseur) values (''Sans source'')', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, fichier_path, facture_id) values (%L, %L, %L, (select id from public.factures limit 1))', 'courriel:courrier', v || '/' || w, 'courrier/' || v || '/' || w), 'reflet_robot_seulement');   -- 128 : la porte a l'écriture de facture_id (le « Oui, c'est la même facture »), le cadenas refuse cette forme
  perform pg_temp.doit_echouer(format('insert into public.factures_scans (source_nom, source_ref, fichier_path, extraction, fournisseur_siren, numero) values (%L, %L, %L, ''{}''::jsonb, ''123456789'', ''F-1'')', 'courriel:courrier', gen_random_uuid()::text, 'courrier/x/y'), 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('update public.factures_scans set fournisseur = ''X''', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer('insert into public.couts_ia (workflow, etape, execution_id, declencheur, modele, cout_eur, taux_usd_eur, date_taux) values (''lecture'', ''x'', ''e'', ''courriel'', ''m'', 0.01, 0.9, date ''2026-11-01'')', 'MESSAGE:permission denied');
  perform pg_temp.doit_echouer(format('insert into public.lignes_facture_lues (facture_id, position, designation) values (%L, 1, %L)', gen_random_uuid(), 'x'), 'MESSAGE:permission denied');
end $$;
reset role;
select set_config('app.par_ou', '', false);
do $$ begin
  if not has_table_privilege('robot_reflets', 'public.factures_scans', 'INSERT') or not has_table_privilege('robot_reflets', 'public.lignes_facture_lues', 'INSERT')
     or has_table_privilege('porte', 'public.factures_scans', 'UPDATE') then
    raise exception '4.16 (d) : après le rejeu complet, robot_reflets doit garder ses droits et porte ne doit pas modifier un scan';
  end if;
end $$;
-- Après le rejeu, le robot écrit toujours (la contrainte élargie est en place).
select pg_temp.entrer('espace-a', 'robot:courrier');
select set_config('app.par_ou', 'robot:courrier', false);
set role robot_courrier;
insert into public.journal_modifications (table_nom, action, qui) values ('chantiers', 'insert', 'robot:courrier');
reset role;
select set_config('app.par_ou', '', false);

-- ------------------------------------------------------------------ 1.8 bis : rejeu complet AVEC l'e-mail = REFUSÉ par 054, tout est annulé
-- Comme la procédure réelle : une seule transaction. ON_ERROR_ROLLBACK : chaque commande a son point de reprise, pour que le refus de 054 reste
-- le DERNIER message d'erreur (aucune autre commande n'échoue) ; puis rollback de toute la transaction.
-- Photo des lignes juste avant (une ligne de journal a été ajoutée après le rejeu précédent).
select pg_temp.entrer('espace-a', 'migration');
create temp table lignes_avant_refus_56 as select pg_temp.lignes_robot() as l;
select pg_temp.entrer(null, '');
\set email_jerome 'jerome@exemple.test'
\set ON_ERROR_STOP 0
\set ON_ERROR_ROLLBACK on
begin;
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/001_socle.sql
\ir ../migrations/002_referentiels.sql
\ir ../migrations/003_reflets.sql
\ir ../migrations/004_factures.sql
\ir ../migrations/005_fonctions_metier.sql
\ir ../migrations/006_vues.sql
\ir ../migrations/007_droits_et_registre.sql
\ir ../migrations/008_porte.sql
\ir ../migrations/009_listes_fermees.sql
\ir ../migrations/010_nettoyage_au_format.sql
\ir ../migrations/011_derniere_information.sql
\ir ../migrations/012_cadenas_et_tracage.sql
\ir ../migrations/013_mode_d_emploi.sql
\ir ../migrations/014_catalogue_vente.sql
\ir ../migrations/015_ouvrages_composants.sql
\ir ../migrations/016_articles_vente_references.sql
\ir ../migrations/017_devis.sql
\ir ../migrations/018_noms_generiques_catalogue.sql
\ir ../migrations/019_ibans_faux.sql
\ir ../migrations/020_cles_metier.sql
\ir ../migrations/021_fournisseurs_modifiables.sql
\ir ../migrations/022_decider_facture.sql
\ir ../migrations/023_voie_n8n.sql
\ir ../migrations/024_iban_malgre_alerte.sql
\ir ../migrations/025_code_chantier_fige.sql
\ir ../migrations/026_changer_chantier_facture.sql
\ir ../migrations/027_fournisseur_essai.sql
\ir ../migrations/028_iban_saisi_et_fournisseur_cree.sql
\ir ../migrations/029_defaire_groupe.sql
\ir ../migrations/030_refus_sans_trace.sql
\ir ../migrations/031_valider_rapprochement.sql
\ir ../migrations/032_verrou_iban.sql
\ir ../migrations/033_iban_saisi_antifraude.sql
\ir ../migrations/034_ancien_chantier_attendu.sql
\ir ../migrations/035_poids_et_sans_equivalent.sql
\ir ../migrations/036_facture_test.sql
\ir ../migrations/037_iban_facture_refusee.sql
\ir ../migrations/038_suggestion_verrou_reference.sql
\ir ../migrations/039_vues_prix_rapides.sql
\ir ../migrations/040_refus_memorise.sql
\ir ../migrations/041_iban_faux_ailleurs_facture.sql
\ir ../migrations/042_balai_suggestions_seules.sql
\ir ../migrations/043_hausses_traitees.sql
\ir ../migrations/044_periode_achats.sql
\ir ../migrations/045_prix_lignes_rapprochements_rapides.sql
\ir ../migrations/046_surcout_mois_couverts.sql
\ir ../migrations/047_calcul_surcout.sql
\ir ../migrations/048_resultats_negociation.sql
\ir ../migrations/049_surcout_fournisseurs.sql
\ir ../migrations/050_espace_id_partout.sql
\ir ../migrations/051_prix_reference.sql
\ir ../migrations/052_a_negocier.sql
\ir ../migrations/053_note_suivi.sql
\ir ../migrations/054_voie_robot_courrier.sql
\ir ../migrations/055_tables_courrier.sql
\ir ../migrations/056_tri_regles_courrier.sql
\ir ../migrations/057_pont_achats_courrier.sql
\ir ../migrations/058_lecture_courrier.sql
\ir ../migrations/059_preferences_personnes.sql
rollback;
\set ON_ERROR_ROLLBACK off
\set ON_ERROR_STOP 1
\unset email_jerome
select (:'LAST_ERROR_MESSAGE' like '05% : rejeu avec la variable email_jerome refusé%') as rejeu_email_refuse \gset
\if :rejeu_email_refuse
\else
do $$ begin raise exception '1.8 bis : 054 aurait dû refuser le rejeu complet avec email_jerome'; end $$;
\endif
select pg_temp.entrer('espace-a', 'migration');
do $$
begin
  perform pg_temp.egal(coalesce(current_setting('nettoyage.email_jerome', true), ''), '', '1.8 bis : la variable de 010 est annulée avec la transaction');
  perform pg_temp.egal(pg_temp.lignes_robot(), (select l from lignes_avant_refus_56), '1.8 bis : rejeu avec email_jerome refusé : aucune ligne robot:courrier changée');
  perform pg_temp.egal((select count(*)::int from public.journal_modifications where action = 'mise_au_format'), 0, '1.8 bis : aucune mise au format gardée');
  if pg_temp.listes_non_validees() is not null then
    raise exception '1.8 bis : après le refus, contraintes non validées : %', pg_temp.listes_non_validees();
  end if;
end $$;

-- L'empreinte après le rejeu = celle de la base neuve (contraintes validées comprises).
select pg_temp.entrer(null, '');
\o :d56/apres.txt
\ir ../empreinte-schema.sql
\o
\set ecart56 `diff -q :d56/avant.txt :d56/apres.txt >/dev/null 2>&1 && test -s :d56/avant.txt && echo identique || echo different`
select :'ecart56' = 'identique' as empreinte56_ok \gset
\set nettoyage56 `rm -f :d56/avant.txt :d56/apres.txt && rmdir :d56 && echo ok`
\if :empreinte56_ok
\else
do $$ begin raise exception '1.8 : l''empreinte du schéma après le rejeu complet diffère de celle de la base neuve'; end $$;
\endif
select pg_temp.entrer(null, '');
