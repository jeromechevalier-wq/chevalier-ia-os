// Les REQUÊTES et les TEXTES du registre des erreurs connues de la lecture IA (PR R-B2, base : migration 092 ; « pris en compte » : PR R-C1, migration 107 ; rallumage après 5 nouveaux cas : PR R-C1 bis, migration 116). Aucune logique ici : le service (erreurs-connues.js) les assemble, les faux PostgreSQL
// des tests les comparent texte pour texte (elles sont exportées). Toute date est rendue en TEXTE `AAAA-MM-JJ` par la requête (to_char) : aucun analyseur de type n'est posé dans `functions/src/base`,
// un objet `Date` à minuit local décalerait d'un jour sur une machine à l'heure de Paris. Les horodatages restent en ISO (le service les convertit).

/**
 * Les statuts d'une erreur : un mot, un symbole ET une phrase (la couleur ne porte jamais seule le sens). Le statut est CALCULÉ par la base (vue v_erreurs_connues_etat).
 * R-C1 : seuls les MOTS changent (« Revenue » au lieu de « Réapparue », « Ignorée » au lieu de « Classée sans suite ») ; les codes `reapparue` et `classee_sans_suite` restent tels quels.
 */
export const STATUTS = Object.freeze({
  ouverte: Object.freeze({ code: 'ouverte', mot: 'Ouverte', symbole: '●', phrase: 'Pas encore corrigée : aucun correctif n\'est en ligne, ou sa date de mise en ligne n\'est pas notée.' }),
  corrigee: Object.freeze({ code: 'corrigee', mot: 'Corrigée', symbole: '✓', phrase: 'Corrigée : aucun écart rattaché n\'a été lu depuis la mise en ligne du correctif.' }),
  reapparue: Object.freeze({ code: 'reapparue', mot: 'Revenue', symbole: '▲', phrase: 'Revenue : au moins un écart rattaché a été lu depuis la mise en ligne du correctif.' }),
  classee_sans_suite: Object.freeze({ code: 'classee_sans_suite', mot: 'Ignorée', symbole: '–', phrase: 'Ignorée : on ne la suit plus.' }),
});
export const LISTE_STATUTS = Object.freeze(Object.keys(STATUTS));

/** Tous les textes. Les « donnée manquante » s'affichent après « – ⓘ » ; aucun prénom, aucune adresse, aucune valeur lue dedans. */
export const MESSAGES = Object.freeze({
  voie_refusee: 'Accès au registre des erreurs connues refusé.',
  demande_invalide: 'Demande invalide.',
  module_non_declare: 'Ce type de lecture n\'est pas déclaré.',
  profil_insuffisant: 'Ce profil de l\'assistant ne permet pas d\'écrire.',
  erreur_introuvable: 'Cette erreur connue n\'existe pas.',
  non_installe: 'Le registre des erreurs connues n\'est pas encore installé dans cette base.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  porte_non_branchee: 'La base n’est pas encore branchée.',
  echec: 'L\'opération n\'a pas pu être faite. Réessaie.',
  conflit: 'Cette opération entre en conflit avec une autre : relis l\'erreur et réessaie.',
  erreur_classee: 'Cette erreur est ignorée : rouvre-la d\'abord.',
  erreur_date_anterieure: 'La date de mise en ligne précède celle du correctif du cycle précédent.',
  erreur_date_deja_dementie: 'Un écart déjà rattaché a été lu après cette date : cette mise en ligne serait aussitôt démentie. Donne la date réelle du nouveau correctif.',
  erreur_rien_a_rouvrir: 'Rien à rouvrir : aucun correctif n\'est en vigueur et l\'erreur n\'est pas ignorée.',
  erreur_deja_classee: 'Cette erreur est déjà ignorée.',
  erreur_reapparition_injustifiee: 'Cette erreur n\'est pas revenue, ou son retour est déjà noté.',
  erreur_rien_a_prendre_en_compte: 'Cette erreur est corrigée : rien à prendre en compte.',
  erreur_deja_prise_en_compte: 'Cette erreur est déjà prise en compte.',
  prise_en_compte_non_installee: 'L\'acquittement des écarts n\'est pas encore installé dans cette base.',
  rattachement_ecart_introuvable: 'Cet écart n\'existe pas.',
  rattachement_type_champ_different: 'Le type de lecture ou le champ de cet écart n\'est pas celui de l\'erreur.',
  rattachement_entite_differente: 'L\'erreur vise un autre fournisseur que celui de cet écart.',
  rattachement_rien_a_retirer: 'Cet écart n\'est pas rattaché à cette erreur.',
  rattachement_ia_refuse: 'Une proposition de l\'IA ne remplace jamais le choix d\'une personne.',
  avertissement_date_avant_detection: 'Cette date précède la détection de l\'erreur.',
  aucune_erreur: 'Aucune erreur connue enregistrée.',
  aucun_ecart: 'Aucun écart rattaché à cette erreur.',
  tous_les_fournisseurs: 'Tous les fournisseurs',
  // Les textes « donnée manquante » (voir le brief, §5.3).
  correctif_non_note: 'Aucun correctif noté pour cette erreur.',
  correctif_non_note_cycle: 'Aucun correctif noté pour ce cycle (celui du cycle précédent a été démenti).',
  cycle_sans_correctif: 'Pas de correctif noté pour ce cycle : les retours ne peuvent pas être comptés.',
  mise_en_ligne_inconnue: 'Date de mise en ligne non notée : l\'erreur reste ouverte tant qu\'elle n\'est pas connue.',
  date_de_lecture_inconnue: 'Date de lecture inconnue : cet écart ne peut pas être compté comme un retour de l\'erreur.',
  cycle_sans_date: 'Pas de date de mise en ligne pour ce cycle : les retours ne peuvent pas être comptés.',
  ecart_introuvable: 'Cet écart n\'est plus dans l\'historique des corrections.',
  reapparition_non_tracee: 'Erreur revenue, geste pas encore écrit : il le sera au prochain geste sur cette erreur.',
  alerte_aucune: 'Aucune erreur connue n\'est revenue.',
});

// ------------------------------------------------------------------ requêtes
// `suivi_installe` (107) : la vue des prises en compte existe et la porte peut la lire (le retour arrière 107-revenir.sql retire ce droit : « pas installé »). Lu dans la MÊME requête, avant toute autre.
// `rallumage_installe` (116) : la vue du rallumage (5 nouveaux cas) existe et la porte peut la lire, ainsi que la vue des cas qu'elle lit (le retour arrière 116-revenir.sql retire ce droit).
export const SQL_INSTALLE = 'select (to_regclass(\'public.erreurs_connues\') is not null and to_regclass(\'public.v_erreurs_connues_etat\') is not null) as installe, '
  + 'coalesce(has_table_privilege(to_regclass(\'public.v_erreurs_connues_suivi\'), \'select\') and has_table_privilege(to_regclass(\'public.erreurs_connues_journal\'), \'select\') '
  + 'and has_table_privilege(to_regclass(\'public.erreurs_connues\'), \'select\'), false) as suivi_installe, '
  + 'coalesce(has_table_privilege(to_regclass(\'public.v_erreurs_connues_rallumage\'), \'select\') and has_table_privilege(to_regclass(\'public.v_erreurs_connues_cas\'), \'select\'), false) as rallumage_installe';
export const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
export const SQL_ID_PAR_NUMERO = 'select e.id::text as erreur_id from public.erreurs_connues e where e.numero = $1';

const COLONNES_ETAT = 's.erreur_id::text as erreur_id, s.numero, s.libelle, s.type_lecture, s.champ, s.entite_id, to_char(s.detectee_le, \'YYYY-MM-DD\') as detectee_le, s.statut, s.cycle_courant, '
  + 's.nb_cas, s.nb_cas_apres_correctif, s.nb_recidives, s.derniere_reapparition_le, s.premiere_lecture_apres_correctif, s.correctif_ordre::text as correctif_ordre, s.correctif_type, s.correctif_ref, '
  + 's.correctif_description, to_char(s.mis_en_ligne_le, \'YYYY-MM-DD\') as mis_en_ligne_le, s.correctif_note_par, s.correctif_note_le, s.classee_le';
/** Toutes les erreurs : la liste ET le comptage de l'alerte viennent de la MÊME lecture (la vue d'état calcule tous les cas : une seule fois par appel). */
export const SQL_ETAT_TOUS = `select ${COLONNES_ETAT} from public.v_erreurs_connues_etat s order by s.numero desc`;
export const SQL_ETAT_PAR_NUMERO = `select ${COLONNES_ETAT} from public.v_erreurs_connues_etat s where s.numero = $1`;
export const SQL_ETAT_PAR_ID = `select ${COLONNES_ETAT} from public.v_erreurs_connues_etat s where s.erreur_id = $1::uuid`;
/** L'alerte seule (fiche, geste) : le nombre et les numéros des erreurs « revenues » (code `reapparue`). Sans 107 : toutes. */
export const SQL_ALERTE = 'select s.numero from public.v_erreurs_connues_etat s where s.statut = \'reapparue\' order by s.numero';

// ------------------------------------------------------------------ avec la migration 107 (vue NEUVE v_erreurs_connues_suivi : v_erreurs_connues_etat n'est pas modifiée)
const COLONNES_SUIVI = 'p.prise_en_compte_le, p.prise_en_compte_par, p.prise_en_compte_phrase';
const JOINTURE_SUIVI = 'public.v_erreurs_connues_etat s left join public.v_erreurs_connues_suivi p on p.erreur_id = s.erreur_id';
export const SQL_ETAT_TOUS_SUIVI = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI} from ${JOINTURE_SUIVI} order by s.numero desc`;
export const SQL_ETAT_PAR_NUMERO_SUIVI = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI} from ${JOINTURE_SUIVI} where s.numero = $1`;
export const SQL_ETAT_PAR_ID_SUIVI = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI} from ${JOINTURE_SUIVI} where s.erreur_id = $1::uuid`;
/** L'alerte avec 107 : les erreurs revenues SANS prise en compte en vigueur. */
const SANS_PRISE_EN_COMPTE = 'not exists (select 1 from public.v_erreurs_connues_suivi p where p.erreur_id = s.erreur_id)';
export const SQL_ALERTE_SUIVI = `select s.numero from public.v_erreurs_connues_etat s where s.statut = 'reapparue' and ${SANS_PRISE_EN_COMPTE} order by s.numero`;
/** La vue `alerte` (pastille et bandeau) : les erreurs de l'alerte, avec de quoi les nommer. */
const COLONNES_ALERTE = 's.numero, s.libelle, to_char(s.mis_en_ligne_le, \'YYYY-MM-DD\') as mis_en_ligne_le, s.nb_cas_apres_correctif';
export const SQL_ALERTE_DETAIL = `select ${COLONNES_ALERTE} from public.v_erreurs_connues_etat s where s.statut = 'reapparue' order by s.numero`;
export const SQL_ALERTE_DETAIL_SUIVI = `select ${COLONNES_ALERTE} from public.v_erreurs_connues_etat s where s.statut = 'reapparue' and ${SANS_PRISE_EN_COMPTE} order by s.numero`;

// ------------------------------------------------------------------ avec la migration 116 (vue NEUVE v_erreurs_connues_rallumage : une prise en compte non périmée par un geste, rallumée ou non)
// Les lectures d'état de 107, plus le compteur des nouveaux cas, le seuil (lu dans la base, jamais écrit ici) et `rallumee`. L'alerte ne change pas : elle lit v_erreurs_connues_suivi, que 116 redéfinit.
const COLONNES_RALLUMAGE = 'r.prise_en_compte_le as rallumage_prise_en_compte_le, r.prise_en_compte_par as rallumage_par, r.prise_en_compte_phrase as rallumage_phrase, r.nb_cas_depuis, r.seuil, r.rallumee';
const JOINTURE_RALLUMAGE = `${JOINTURE_SUIVI} left join public.v_erreurs_connues_rallumage r on r.erreur_id = s.erreur_id`;
export const SQL_ETAT_TOUS_RALLUMAGE = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI}, ${COLONNES_RALLUMAGE} from ${JOINTURE_RALLUMAGE} order by s.numero desc`;
export const SQL_ETAT_PAR_NUMERO_RALLUMAGE = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI}, ${COLONNES_RALLUMAGE} from ${JOINTURE_RALLUMAGE} where s.numero = $1`;
export const SQL_ETAT_PAR_ID_RALLUMAGE = `select ${COLONNES_ETAT}, ${COLONNES_SUIVI}, ${COLONNES_RALLUMAGE} from ${JOINTURE_RALLUMAGE} where s.erreur_id = $1::uuid`;

/** Les gestes d'une erreur, du plus ancien au plus récent (l'ordre est celui, sûr, de la base) ; `jour` = le jour de Paris du geste. */
export const SQL_GESTES = `select j.geste, j.cycle, j.cree_par as par, j.cree_le as quand, to_char(j.cree_le at time zone 'Europe/Paris', 'YYYY-MM-DD') as jour, j.par_ou as voie,
       j.correctif_type, j.correctif_ref, to_char(j.mis_en_ligne_le, 'YYYY-MM-DD') as mis_en_ligne_le, j.description
  from public.erreurs_connues_journal j where j.erreur_id = $1::uuid order by j.ordre`;
/** Les cas rattachés (200 au plus) : les plus récemment lus d'abord. Pas de valeur lue (elles sont dans la lecture des écarts). */
export const SQL_CAS = `select x.ecart_id::text as ecart_id, x.source_ecart, x.objet_id, x.champ, to_char(x.lu_jour, 'YYYY-MM-DD') as lu_jour, x.lu_le, x.cause, x.en_vigueur, x.compte_dans_taux,
       x.raison_non_comptee, x.est_retour, x.ecart_present
  from public.v_erreurs_connues_cas x where x.erreur_id = $1::uuid order by x.lu_le desc nulls last, x.ecart_id limit 200`;
/** Le jour de mise en ligne le plus tardif des correctifs des cycles PRÉCÉDENTS (texte) : sert à refuser un correctif « identique » à celui d'une réapparition. */
export const SQL_DATE_PRECEDENTE = `select to_char(max(j.mis_en_ligne_le), 'YYYY-MM-DD') as precedente from public.erreurs_connues_journal j
 where j.erreur_id = $1::uuid and j.geste = 'correctif_note' and j.cycle < $2`;
/** Existe-t-il un écart qui compte, lu à un jour STRICTEMENT postérieur à la date donnée ? (refus d'une date de correctif aussitôt démentie) */
export const SQL_CAS_APRES = `select 1 as existe from public.v_erreurs_connues_cas x where x.erreur_id = $1::uuid and x.compte_dans_taux and x.lu_jour > $2::date limit 1`;
/** Le rattachement courant d'un écart (la dernière ligne d'origine main). */
export const SQL_RATTACHEMENT_COURANT = `select r.erreur_id::text as erreur_id, r.retire from public.erreurs_connues_ecarts r
 where r.source_ecart = $1 and r.ecart_id = $2::uuid and r.origine = 'main' order by r.ordre desc limit 1`;

export const SQL_AJOUT_ERREUR = 'insert into public.erreurs_connues (type_lecture, champ, libelle, entite_id, detectee_le) values ($1, $2, $3, $4, $5::date) returning id::text as erreur_id, numero';
export const SQL_AJOUT_GESTE = 'insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, correctif_ref, description, mis_en_ligne_le) values ($1::uuid, $2, $3, $4, $5, $6::date)';
export const SQL_AJOUT_RATTACHEMENT = 'insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine, retire) values ($1::uuid, $2, $3::uuid, \'main\', $4)';
/** Le rattrapage de la trace de réapparition (fonction de la base, 092) : à appeler seulement par l'écran ou un assistant, avec une personne. */
export const SQL_CONSTATER = 'select public.erreurs_constater_reapparition($1::uuid) as ecrit';
