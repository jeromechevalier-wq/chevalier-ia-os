// Module Prévisionnel, PR 5 : les requêtes SQL de la porte (base/previsionnel-base.js, base/previsionnel-gestes.js). Colonnes NOMMÉES, jamais `*`. Valeurs toujours en paramètres.
// Montants lus en TEXTE (`::text`) : jamais un nombre à virgule ; la base les garde en EUROS (numeric(14,2), migration 081), la porte rend des CENTIMES entiers (voir `centimes`).
// Un seul fichier les liste : les essais (tests/_previsionnel-fausse-base.js) reconnaissent chaque requête par son texte exact.
export const SQL = Object.freeze({
  installe: "select to_regclass('public.previsionnel_changements') is not null as installe",
  annee_courante: 'select max(annee)::int as annee from public.previsionnel_fichiers',
  annees_fichiers: 'select distinct annee::int as annee from public.previsionnel_fichiers order by annee desc',
  fichiers_annee: 'select id::text as id, annee::int as annee, nom, sha256, chemin, taille_octets::text as taille, cases_changees_client::int as cases_changees, cree_le::text as cree_le '
    + 'from public.previsionnel_fichiers where annee = $1::int order by cree_le desc, id desc',
  rubriques: 'select id::text as id, cle, titre, role, ordre::int as ordre from public.previsionnel_rubriques where annee = $1::int and archive_le is null order by ordre, cle',
  lignes: 'select id::text as id, annee::int as annee, cle, rubrique_id::text as rubrique_id, libelle, compte, calculee, etat, ordre::int as ordre '
    + 'from public.previsionnel_lignes where annee = $1::int and archive_le is null order by ordre, cle',
  ligne_une: 'select id::text as id, annee::int as annee, etat, calculee from public.previsionnel_lignes where id = $1::uuid and archive_le is null',
  cases_connues: 'select ligne_id::text as ligne_id, mois::int as mois, montant::text as montant, origine, valeur_lue::text as valeur_lue, nb_changements::int as nb_changements, question_ouverte, '
    + '(select v.document_id::text from public.previsionnel_valeurs_lues v where v.id = valeur_lue_id) as valeur_lue_document_id, '
    + '(select v.document_precedent_id::text from public.previsionnel_valeurs_lues v where v.id = valeur_lue_id) as valeur_lue_document_precedent_id '
    + 'from public.v_previsionnel_cases where annee = $1::int and connue',
  // PR 8 : la valeur lue qui donne une case (documents d'où elle vient, comptes additionnés) : le panneau à droite écrit le calcul avec les soldes de ces deux documents.
  valeur_lue_une: 'select v.id::text as id, v.document_id::text as document_id, v.document_precedent_id::text as document_precedent_id, v.montant::text as montant, v.comptes as comptes from public.previsionnel_valeurs_lues v '
    + 'where v.id = (select c.valeur_lue_id from public.v_previsionnel_cases c where c.ligne_id = $1::uuid and c.mois = $2::int)',
  mois_etat_verrou: 'select mois::int as mois, etat from public.previsionnel_mois where annee = $1::int and mois = $2::int for update',
  verrou_annee: "select pg_advisory_xact_lock(hashtextextended('previsionnel:' || current_setting('app.espace_id') || ':' || $1::text, 0))",
  changement_un: 'select c.id::text as id, c.ligne_id::text as ligne_id, c.mois::int as mois, l.annee::int as annee, c.genre from public.previsionnel_changements c join public.previsionnel_lignes l on l.id = c.ligne_id where c.id = $1::uuid',
  mois_etats: 'select mois::int as mois, etat, valide_le::text as valide_le, valide_par, modifie_apres_validation from public.previsionnel_mois where annee = $1::int',
  questions: 'select id::text as id, genre, objet, texte, ligne_id::text as ligne_id, mois::int as mois, etat, reponse, repondu_le::text as repondu_le from public.previsionnel_questions '
    + 'where archive_le is null order by cree_le, id limit 5000',
  // `lue` : une balance dont les soldes sont rangés, ou un bulletin dont au moins une valeur est lue (PR 10). `matricule_lu` : le matricule lu sur un bulletin (jamais un nom).
  documents_annee: 'select id::text as id, genre, nom, empreinte, chemin, mime, etat, periode::text as periode, matricule_lu, retire_le::text as retire_le, cree_le::text as cree_le, '
    + '(exists (select 1 from public.previsionnel_soldes s where s.espace_id = d.espace_id and s.document_id = d.id) '
    + 'or exists (select 1 from public.previsionnel_valeurs_lues v where v.espace_id = d.espace_id and v.document_id = d.id)) as lue '
    + "from public.previsionnel_documents d where archive_le is null and periode >= make_date($1::int, 1, 1) and periode < make_date($1::int + 1, 1, 1) order by periode, cree_le, id",
  document_un: 'select id::text as id, genre, nom, empreinte, chemin, mime, etat, periode::text as periode, matricule_lu from public.previsionnel_documents where id = $1::uuid and archive_le is null',
  document_meme_empreinte: 'select id::text as id, etat from public.previsionnel_documents where empreinte = $1 and archive_le is null',
  document_changer_etat: 'update public.previsionnel_documents set etat = $2 where id = $1::uuid',
  soldes: 'select compte, debit::text as debit, credit::text as credit from public.previsionnel_soldes where document_id = $1::uuid order by compte',
  correspondances: 'select id::text as id, genre, cle, ligne_id::text as ligne_id, annee_debut::int as annee_debut from public.previsionnel_correspondances '
    + 'where archive_le is null and annee_debut <= $1::int order by cree_le, id',
  changements_case: 'select id::text as id, ancienne::text as ancienne, nouvelle::text as nouvelle, genre, origine, cree_le::text as cree_le, cree_par, par_ou, document_id::text as document_id, fichier_id::text as fichier_id '
    + 'from public.previsionnel_changements where ligne_id = $1::uuid and mois = $2::int order by ordre desc limit 500',
  changements_mois: 'select c.id::text as id, c.ligne_id::text as ligne_id, l.libelle, c.mois::int as mois, c.ancienne::text as ancienne, c.nouvelle::text as nouvelle, c.genre, c.origine, c.cree_le::text as cree_le, c.cree_par, c.par_ou, c.document_id::text as document_id '
    + 'from public.previsionnel_changements c join public.previsionnel_lignes l on l.espace_id = c.espace_id and l.id = c.ligne_id '
    + 'where l.annee = $1::int and c.mois = $2::int order by c.ordre desc limit 500',
  recapitulatif: 'select c.id::text as changement_id, c.ligne_id::text as ligne_id, c.mois::int as mois, c.ancienne::text as ancienne, c.nouvelle::text as nouvelle '
    + 'from public.previsionnel_changements c join public.previsionnel_lignes l on l.espace_id = c.espace_id and l.id = c.ligne_id '
    + "where l.annee = $1::int and c.genre = 'fichier_client' and not exists (select 1 from public.previsionnel_confirmations k where k.espace_id = c.espace_id and k.changement_id = c.id) "
    + 'order by c.ordre limit 2000',
  // Les fonctions de la base (migration 081) : chacune rend { ok, avertissements, … }.
  f_ajouter_fichier: 'select public.previsionnel_ajouter_fichier($1::int, $2, $3, $4, $5::bigint, $6::int) as r',
  f_ajouter_rubrique: 'select public.previsionnel_ajouter_rubrique($1::int, $2, $3, $4, $5::int) as r',
  f_ajouter_ligne: 'select public.previsionnel_ajouter_ligne($1::int, $2, $3, $4, $5, $6::boolean, $7::int) as r',
  f_changer_etat_ligne: 'select public.previsionnel_changer_etat_ligne($1::uuid, $2) as r',
  f_ajouter_document: 'select public.previsionnel_ajouter_document($1, $2, $3, $4, $5, $6::date, $7, $8) as r',
  f_retirer_document: 'select public.previsionnel_retirer_document($1::uuid) as r',
  f_ajouter_solde: 'select public.previsionnel_ajouter_solde($1::uuid, $2, $3::numeric, $4::numeric) as r',
  f_ajouter_valeur_lue: 'select public.previsionnel_ajouter_valeur_lue($1::uuid, $2::int, $3::numeric, $4::uuid, $5, $6, $7::int, $8::int, $9::uuid, $10::uuid, $11::uuid, $12::text[]) as r',
  f_changer_montant: 'select public.previsionnel_changer_montant($1::uuid, $2::int, $3::numeric, $4, $5::numeric, $6::numeric, $7::uuid, $8::uuid) as r',
  f_revenir_valeur_lue: 'select public.previsionnel_revenir_valeur_lue($1::uuid, $2::int) as r',
  f_confirmer_fichier: 'select public.previsionnel_confirmer_fichier($1::uuid, $2) as r',
  f_valider_mois: 'select public.previsionnel_valider_mois($1::int, $2::int) as r',
  f_rouvrir_mois: 'select public.previsionnel_rouvrir_mois($1::int, $2::int) as r',
  f_archiver_correspondance: 'select public.previsionnel_archiver_correspondance($1::uuid) as r',
  f_ajouter_correspondance: 'select public.previsionnel_ajouter_correspondance($1, $2, $3::uuid, $4::int) as r',
  f_poser_question: 'select public.previsionnel_poser_question($1, $2, $3, $4::uuid, $5::int) as r',
  f_repondre_question: 'select public.previsionnel_repondre_question($1::uuid, $2, $3::jsonb) as r',
  // PR 11 (migration 086) : l'origine de la lecture d'une balance PDF (les comptes que le CODE n'a pas su lire et qu'une IA a lus, et le modèle), posée une fois au dépôt du document.
  balance_pdf_installe: "select (to_regclass('public.previsionnel_documents') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'previsionnel_documents' and column_name = 'comptes_lus_par_ia')) as installe",
  document_noter_lecture: 'update public.previsionnel_documents set comptes_lus_par_ia = $2::text[], modele_lecture = $3, comptes_non_lus = $4::text[] where id = $1::uuid',
  documents_lecteurs: 'select id::text as id, comptes_lus_par_ia, comptes_non_lus, modele_lecture from public.previsionnel_documents where id = any($1::uuid[])',
  // PR 11 : le coût de chaque appel à une IA, rangé avec le document concerné (workflow « previsionnel »). Écrit sous le rôle `robot_lecture` (le seul qui écrit cette table), après la transaction du geste.
  cout_ia: "insert into public.couts_ia (courriel_id, cle_fiche, piece_jointe, workflow, etape, declencheur, nb_elements, modele, jetons_entree, jetons_sortie, cle_openrouter, cout_eur, taux_usd_eur, date_taux, source_nom, source_ref) "
    + "values (null, null, $1, 'previsionnel', $2, 'manuel', $3, $4, $5, $6, $7, $8, $9, $10, 'openrouter', $11)",
  // PR 12b (migration 125) : les repères du surlignage, notés à la lecture du PDF et lus au clic. Le code marche SANS la migration : la présence de la table est demandée avant chaque écriture ou lecture (jamais gardée).
  reperes_installee: "select to_regclass('public.previsionnel_reperes') is not null as installe",
  reperes_point_reprise: 'savepoint reperes',
  reperes_liberer_point: 'release savepoint reperes',
  reperes_retour_point: 'rollback to savepoint reperes',
  f_noter_reperes: 'select public.previsionnel_noter_reperes($1::uuid, $2::jsonb, $3::boolean) as r',
  reperes_lire: 'select r.nature, r.page::int as page, r.x::text as x, r.y::text as y, r.largeur::text as largeur, r.hauteur::text as hauteur from public.previsionnel_reperes r '
    + "join public.previsionnel_documents d on d.espace_id = r.espace_id and d.id = r.document_id where r.document_id = $1::uuid and r.archive_le is null and d.etat = 'actif' "
    + 'and (r.valeur_lue_id = $2::uuid or (r.valeur_lue_id is null and r.cle = any($3::text[]))) order by r.page, r.y, r.x',
  // Le rattrapage : les valeurs lues d'un document (la plus récente de chaque ligne et de chaque mois d'abord).
  valeurs_lues_document: 'select v.id::text as id, v.ligne_id::text as ligne_id, v.mois::int as mois, v.montant::text as montant, v.lecteur from public.previsionnel_valeurs_lues v where v.document_id = $1::uuid order by v.ordre desc',
  // L'export : tout, sans le contenu des fichiers.
  export_fichiers: 'select id::text as id, annee::int as annee, nom, sha256, taille_octets::text as taille, cases_changees_client::int as cases_changees, cree_le::text as cree_le, cree_par from public.previsionnel_fichiers order by annee, cree_le',
  export_rubriques: 'select id::text as id, annee::int as annee, cle, titre, role, ordre::int as ordre, archive_le::text as archive_le from public.previsionnel_rubriques order by annee, ordre, cle',
  export_lignes: 'select id::text as id, annee::int as annee, cle, rubrique_id::text as rubrique_id, libelle, compte, calculee, etat, ordre::int as ordre, archive_le::text as archive_le from public.previsionnel_lignes order by annee, ordre, cle',
  export_cases: 'select ligne_id::text as ligne_id, annee::int as annee, mois::int as mois, montant::text as montant, origine, valeur_lue::text as valeur_lue, nb_changements::int as nb_changements from public.v_previsionnel_cases where connue order by annee, ligne_id, mois',
  export_changements: 'select id::text as id, ligne_id::text as ligne_id, mois::int as mois, ancienne::text as ancienne, nouvelle::text as nouvelle, genre, origine, origine_avant, document_id::text as document_id, fichier_id::text as fichier_id, cree_le::text as cree_le, cree_par, par_ou from public.previsionnel_changements order by ordre',
  export_confirmations: 'select id::text as id, changement_id::text as changement_id, reponse, cree_le::text as cree_le, cree_par, par_ou from public.previsionnel_confirmations order by cree_le, id',
  export_valeurs_lues: 'select id::text as id, ligne_id::text as ligne_id, mois::int as mois, montant::text as montant, lecteur, modele, document_id::text as document_id, document_precedent_id::text as document_precedent_id, comptes, cree_le::text as cree_le from public.previsionnel_valeurs_lues order by ordre',
  export_documents: 'select id::text as id, genre, nom, empreinte, chemin, mime, etat, periode::text as periode, matricule_lu, retire_le::text as retire_le, retire_par, cree_le::text as cree_le, cree_par from public.previsionnel_documents order by periode, cree_le',
  export_mois: 'select annee::int as annee, mois::int as mois, etat, valide_le::text as valide_le, valide_par, modifie_apres_validation from public.previsionnel_mois order by annee, mois',
  export_gestes: 'select annee::int as annee, mois::int as mois, geste, cree_le::text as cree_le, cree_par, par_ou from public.previsionnel_gestes_mois order by cree_le, id',
  // La table des questions n'a pas de colonne par_ou : « ecran » est le seul cas possible, la base n'autorise que l'écran (migration 081, politique restrictive
  // previsionnel_ecran_seulement : using et with check « current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') = 'ecran' »). Sans réponse : null.
  export_questions: 'select id::text as id, genre, objet, texte, ligne_id::text as ligne_id, mois::int as mois, etat, repondu_le::text as repondu_le, repondu_par, case when repondu_le is null then null else \'ecran\' end as par_ou from public.previsionnel_questions order by cree_le, id',
  export_correspondances: 'select id::text as id, genre, cle, ligne_id::text as ligne_id, annee_debut::int as annee_debut, archive_le::text as archive_le from public.previsionnel_correspondances order by cree_le, id',
});
