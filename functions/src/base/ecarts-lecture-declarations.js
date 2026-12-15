// Ce que chaque TYPE DE LECTURE déclare pour la mesure des écarts de l'IA (PR R-A, migration 091). Le socle ne connaît aucun écran ni aucun module : un nouveau type s'ajoute ICI (et dans les
// listes fermées de la migration), sans toucher au code du service.
//  - historique : 'pont' = le type a DÉJÀ son historique de corrections (les factures d'achat : v_corrections_facture, migrations 074 et 075) ; la vue le lit sans le copier, et l'enregistrement
//    d'un écart de ce type est refusé (`type_a_son_historique`). 'propre' = le type écrit ses écarts dans ecarts_lecture (aucun type réel en R-A : seulement les tests).
//  - champs, libelles_champs : les champs mesurés (liste fermée, la même que la migration) et leur nom court affiché ; une ligne par champ DÉCLARÉ dans le taux, même à zéro écart.
//  - ouvrir : comment ouvrir l'objet (la ROUTE réelle de l'écran du module, à laquelle la porte ajoute « /<objet_id> », + le champ à mettre en évidence) ; l'écran (R-C) la lit.
//  - lus : les requêtes de DÉNOMINATEUR (combien de lectures). Les champs `ligne_*` comptent des lignes, les autres des factures. Un type sans `lus` : « Pas de total de lectures ».
// Les trois textes SQL du dénominateur et du numérateur « par champ » sont ceux que rejoue le test SQL outils/base/tests/91_ecarts_lecture.sql (un test JS compare les textes).

export const CHAMPS_FACTURE_ENTETE = Object.freeze(['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'siren']);
export const CHAMPS_FACTURE_LIGNE = Object.freeze(['ligne_reference', 'ligne_designation', 'ligne_quantite', 'ligne_unite', 'ligne_prix_unitaire_ht', 'ligne_remise_pct', 'ligne_montant_ht', 'ligne_taux_tva']);

// DECL-SQL-DEBUT numerateur
export const SQL_NUMERATEUR = `select v.champ, count(*)::integer as nb_ecarts from public.v_ecarts_lecture v
 where v.type_lecture = $1 and v.compte_dans_taux and v.lu_le >= $2 and v.lu_le < $3
 group by v.champ`;
// DECL-SQL-FIN numerateur
export const SQL_NUMERATEUR_PAR_ENTITE = `select v.entite_id, v.champ, count(*)::integer as nb_ecarts from public.v_ecarts_lecture v
 where v.type_lecture = $1 and v.compte_dans_taux and v.lu_le >= $2 and v.lu_le < $3
 group by v.entite_id, v.champ`;

// DECL-SQL-DEBUT lus_entete
export const SQL_LUS_ENTETE = `select count(distinct s.facture_id)::integer as nb_lus from public.factures_scans s
 where s.facture_id is not null and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
   and s.cree_le >= $1 and s.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = s.facture_id)`;
// DECL-SQL-FIN lus_entete
// Par fournisseur : la même expression que la vue (le fournisseur de la fiche, sinon celui du SIREN).
export const SQL_LUS_ENTETE_PAR_ENTITE = `select coalesce(i.fournisseur_id, (select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren limit 1))::text as entite_id,
       count(distinct s.facture_id)::integer as nb_lus
  from public.factures_scans s join public.factures_identite i on i.id = s.facture_id
 where s.facture_id is not null and s.extraction is not null and s.extraction_erreur is null and coalesce(s.source_nom, '') <> 'courriel:courrier'
   and s.cree_le >= $1 and s.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = s.facture_id)
 group by 1`;
// DECL-SQL-DEBUT lus_lignes
export const SQL_LUS_LIGNES = `select count(*)::integer as nb_lus from public.lignes_facture_lues l
 where l.archive_le is null and l.cree_le >= $1 and l.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = l.facture_id)`;
// DECL-SQL-FIN lus_lignes
export const SQL_LUS_LIGNES_PAR_ENTITE = `select coalesce(i.fournisseur_id, (select f.id from public.fournisseurs f where f.siren = i.fournisseur_siren limit 1))::text as entite_id,
       count(*)::integer as nb_lus
  from public.lignes_facture_lues l join public.factures_identite i on i.id = l.facture_id
 where l.archive_le is null and l.cree_le >= $1 and l.cree_le < $2 and not exists (select 1 from public.v_factures_test t where t.facture_id = l.facture_id)
 group by 1`;

// Le nom COURT du fournisseur pour la ligne « par fournisseur » (même règle que la migration 074 : nom court, sinon le nom).
export const SQL_NOMS_FOURNISSEURS = 'select id::text as entite_id, coalesce(nullif(btrim(nom_court), \'\'), nom) as libelle from public.fournisseurs';

export const DECLARATIONS = Object.freeze({
  facture_achat: Object.freeze({
    historique: 'pont',
    objet_type: 'facture',
    champs: Object.freeze([...CHAMPS_FACTURE_ENTETE, ...CHAMPS_FACTURE_LIGNE]),
    libelles_champs: Object.freeze({
      fournisseur: 'Fournisseur', numero: 'Numéro', date_facture: 'Date', montant_ht: 'Montant HT', montant_tva: 'TVA', montant_ttc: 'Montant TTC', type_document: 'Type de document', siren: 'SIREN',
      ligne_reference: 'Article : référence', ligne_designation: 'Article : désignation', ligne_quantite: 'Article : quantité', ligne_unite: 'Article : unité',
      ligne_prix_unitaire_ht: 'Article : prix unitaire HT', ligne_remise_pct: 'Article : remise', ligne_montant_ht: 'Article : montant HT', ligne_taux_tva: 'Article : taux de TVA',
    }),
    noms_entites: SQL_NOMS_FOURNISSEURS,
    ouvrir: Object.freeze({ route: 'achatsfactures/examiner', parametre: 'facture', mise_en_evidence: 'champ' }),   // la vraie route d'une facture (js/modules/achatsfactures/ecrans.js) : « <route>/<id> »
    lus: Object.freeze({
      entete: Object.freeze({ sql: SQL_LUS_ENTETE, sqlParEntite: SQL_LUS_ENTETE_PAR_ENTITE }),
      lignes: Object.freeze({ sql: SQL_LUS_LIGNES, sqlParEntite: SQL_LUS_LIGNES_PAR_ENTITE }),
      /** Un champ « ligne_* » compte des lignes lues ; les autres des factures lues. */
      de: (champ) => (champ.startsWith('ligne_') ? 'lignes' : 'entete'),
    }),
  }),
});
