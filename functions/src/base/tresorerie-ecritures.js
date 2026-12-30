// Module Trésorerie, PR 4 : les ÉCRITURES de la porte (une action = une fonction de la base de la PR 1, migration 082/083). Ce fichier ne contient AUCUNE règle métier : la règle (signe, échéance
// remplacée, délégation, doublon, avertissement) est derrière la fonction de la base, écrite une seule fois, avec son historique « qui, quand, par où, avant ». Ici seulement : valider la FORME
// de la demande (UUID, dates réelles, centimes entiers, listes fermées, textes bornés) AVANT d'ouvrir la base, puis appeler la fonction avec des paramètres (jamais une valeur dans le texte SQL).
// Les montants que la porte reçoit sont des CENTIMES entiers ; ils deviennent un texte « 123.45 » (sans virgule flottante) pour la base.
// Le service (tresorerie-base.js) contrôle le droit de la personne, ouvre UNE transaction et appelle `executer` ; les refus de la base sont traduits là-bas par leur code `detail`.

import { ErreurPorte } from './porte-requetes.js';
import { SQL_ECRITURE as SQL_FICHES, REFUS_CRMSQL, traduireRefusCrmsql, GENRE_DU_TYPE } from './crmsql-base.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MOYENS_PERMIS = Object.freeze(['virement', 'prelevement', 'cb', 'cheque', 'traite']);
export const FAMILLES_PERMISES = Object.freeze(['normal', 'cotisations', 'tva']);
export const PERIODICITES_PERMISES = Object.freeze(['mois', 'trimestre', 'annee']);
export const CENTIMES_MAX = 999_999_999_999;   // la base refuse 10 000 000 000 € et plus
export const PARTS_MAX = 36;

export class DemandeInvalide extends Error {
  constructor(code) { super('demande invalide'); this.name = 'DemandeInvalide'; if (code) this.code = code; }
}
const non = () => { throw new DemandeInvalide(); };
/** La « Note » d'une ligne (migration 252) : 300 caractères au plus, comptés en caractères (un signe « large » compte pour un). */
export const NOTE_MAX = 300;
/** Une note d'UNE ligne : sauts de ligne et caractères de contrôle deviennent des espaces, espaces retirés autour ; vide = null ; trop longue = refus « note_trop_longue ». */
function noteOuNull(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return non();
  const t = v.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
  if ([...t].length > NOTE_MAX) throw new DemandeInvalide('note_trop_longue');
  return t === '' ? null : t;
}

const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const uuid = (v) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : non());
const uuidOuNull = (v) => (v === undefined || v === null ? null : uuid(v));
function date(v) {
  if (typeof v !== 'string') return non();
  const m = DATE.exec(v);
  if (!m) return non();
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? v : non();
}
const dateOuNull = (v) => (v === undefined || v === null || v === '' ? null : date(v));
const booleen = (v) => (typeof v === 'boolean' ? v : non());
const booleenOuDefaut = (v, defaut) => (v === undefined ? defaut : booleen(v));
/** Centimes entiers, positifs (un montant de pièce ou de part). */
const centimes = (v) => (Number.isSafeInteger(v) && v >= 0 && v <= CENTIMES_MAX ? v : non());
const centimesPositifs = (v) => (Number.isSafeInteger(v) && v > 0 && v <= CENTIMES_MAX ? v : non());
const dans = (liste, v) => (typeof v === 'string' && liste.includes(v) ? v : non());
const moyenOuNull = (v) => (v === undefined || v === null || v === '' ? null : dans(MOYENS_PERMIS, v));
function texte(v, max) {
  if (typeof v !== 'string') return non();
  const t = v.trim();
  return t.length >= 1 && t.length <= max ? t : non();
}
const texteOuNull = (v, max) => (v === undefined || v === null || (typeof v === 'string' && v.trim() === '') ? null : texte(v, max));
const clesPermises = (d, permises) => { if (!objet(d) || Object.keys(d).some((k) => k !== 'action' && !permises.includes(k))) non(); };

/** 12345 → « 123.45 » (texte de la base), sans aucun calcul en virgule flottante. */
export function centimesEnTexte(c) {
  const n = Math.abs(c);
  return `${c < 0 ? '-' : ''}${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`;
}
/** Le nombre JSON d'un montant de part (la fonction de la base l'arrondit au centime) : 12345 → 123.45. */
const nombreDeCentimes = (c) => Number(centimesEnTexte(c));


// ————— D2a : le mouvement saisi à la main (nouveau modèle) —————
/** Les refus de la base de T1 (migration 122) pour `tresorerie_ajouter_mouvement` SEULEMENT, consultés avant `REFUS_BASE` (qui garde les phrases des autres fenêtres). */
export const REFUS_MOUVEMENT = Object.freeze({
  avec_qui_obligatoire: [400, 'Choisis un bénéficiaire (ou un payeur).'],
  avec_qui_unique: [400, 'Une seule personne en face : choisis-en une seule.'],
  fiche_introuvable: [404, 'Cette fiche n\'existe plus. Choisis-en une autre.'],
  fiche_archivee: [409, 'Cette fiche est archivée : on ne peut plus lui rattacher de mouvement.'],
  montant_invalide: [400, 'Le montant doit être supérieur à 0, avec deux décimales au plus, et inférieur à 10 milliards.'],
  date_obligatoire: [400, 'Indique l\'échéance.'],
  sens_invalide: [400, 'Une erreur s\'est produite. Réessaie.'],
});
/** Le statut d'un refus venu des fiches (`crmsql_creer_*`) : déduit du type d'erreur d'appel de la carte REFUS_CRMSQL (une seule carte, jamais recopiée). */
const STATUT_DE_APPEL = Object.freeze({ 'invalid-argument': 400, 'permission-denied': 403, 'already-exists': 409, 'not-found': 404, 'failed-precondition': 409, aborted: 409 });
export const MESSAGE_GESTE_NON_PERMIS = 'Cette action n\'est pas encore possible sur ce mouvement.';
const refusGeste = () => new ErreurPorte(409, 'geste_non_permis', MESSAGE_GESTE_NON_PERMIS);
/** Les identifiants d'une fiche déjà existante d'un refus de doublon : l'identifiant (uuid seul) vient du `hint` de la base ; aucun nom. Le garde-fou cherche dans les DEUX tables (129) : le genre est inconnu ici (null), le service le complète par une relecture. */
const detailsDoublon = (genre, hint) => ({ fiche_existante: hint ? { genre, id: hint } : null });

/**
 * Traduit une erreur de la base pour CETTE action : (1) les refus de T1 ; (2) les refus des fiches (`traduireRefusCrmsql` de crmsql-base.js, avec la fiche déjà existante d'un doublon) ;
 * sinon null (le service applique alors `REFUS_BASE`, puis le défaut). Jamais le texte brut de `pg`. `params` : ce que `valider` a rendu.
 */
export function traduireRefusMouvement(e, params = null) {
  if (e instanceof ErreurPorte) return e;
  if (e?.code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (Object.hasOwn(REFUS_MOUVEMENT, detail)) return new ErreurPorte(REFUS_MOUVEMENT[detail][0], detail, REFUS_MOUVEMENT[detail][1]);
  }
  const t = traduireRefusCrmsql(e);
  if (!Object.hasOwn(REFUS_CRMSQL, t.code)) return null;
  const statut = STATUT_DE_APPEL[REFUS_CRMSQL[t.code].appel] ?? 400;
  if (t.code === 'doublon_nom' || t.code === 'siren_en_double') {
    return new ErreurPorte(409, t.code, t.message, detailsDoublon(t.code === 'siren_en_double' ? 'organisation' : null, t.hint));
  }
  return new ErreurPorte(statut, t.code, t.message);
}

const SENS_DE_L_ECRAN = Object.freeze({ sortie: 'fournisseur', entree: 'client' });
const GENRES_EN_FACE = Object.freeze(['fournisseur', 'personne', 'organisation']);
function avecQui(v) {
  if (!objet(v) || Object.keys(v).some((k) => !['genre', 'id'].includes(k))) return non();
  return { genre: dans(GENRES_EN_FACE, v.genre), id: uuid(v.id) };
}
/** Une nouvelle fiche : son nom et son TYPE (l'étiquette). Le genre n'est plus envoyé (une clé `genre` est refusée) : il se déduit du type, côté serveur (GENRE_DU_TYPE). */
function nouvelleFiche(v) {
  if (!objet(v) || Object.keys(v).some((k) => !['nom', 'etiquette_id', 'confirmer_doublon'].includes(k))) return non();
  return { nom: texte(v.nom, 200), etiquetteId: uuid(v.etiquette_id), confirmer: booleenOuDefaut(v.confirmer_doublon, false) };
}
/** Les arguments de `crmsql_creer_*` : tous les champs non saisis à null, UNE étiquette (le type), le « qui » vérifié (jamais lu dans la demande). `genre` : déduit du type. */
function creerLaFiche(cx, f, genre, qui) {
  if (typeof qui !== 'string' || !qui.includes('@')) throw new Error('personne non vérifiée');
  return genre === 'organisation'
    ? cx.interroger(SQL_FICHES.creer_organisation, [f.nom, null, null, null, null, null, null, null, null, [f.etiquetteId], f.confirmer, qui, null])
    : cx.interroger(SQL_FICHES.creer_personne, [f.nom, null, null, null, null, null, null, null, [f.etiquetteId], f.confirmer, qui, null]);
}
/** Vrai si l'une de ces lignes est du nouveau modèle (elle porte un sens). Lu dans la transaction, AVANT d'appeler la fonction de la base. */
const estMouvementNeuf = async (cx, ids) => (await cx.interroger(SQL.lignesNeuves, [ids])).rows[0]?.nouveau === true;
/** Les champs d'une correction qui n'ont pas de sens pour un mouvement du nouveau modèle (société, avoir) : refusés par le service. Le N° et la date de facture s'y saisissent (30/12/2026). */
const CHAMPS_REFUSES_SUR_MOUVEMENT = Object.freeze(['societe_id', 'avoir']);

// La « Famille » d'une société n'est plus montrée (25/12/2026) : la base avertit encore à la fusion (migration 084), l'avertissement s'arrête ici.
const AVERTISSEMENTS_CACHES = new Set(['famille_differente']);
/** Une ligne de la fonction → { id, echeance_id?, avertissements } (jamais le texte brut d'une erreur). */
function lireResultat(rows) {
  const r = rows?.[0]?.r;
  if (!objet(r) || r.ok !== true) throw new Error('résultat inattendu de la base');
  const sortie = { id: typeof r.id === 'string' ? r.id : null, avertissements: Array.isArray(r.avertissements) ? r.avertissements.filter((a) => objet(a) && typeof a.code === 'string' && typeof a.message === 'string' && !AVERTISSEMENTS_CACHES.has(a.code)).map((a) => ({ code: a.code, message: a.message })) : [] };
  if (typeof r.echeance_id === 'string') sortie.echeance_id = r.echeance_id;
  for (const c of ['lignes', 'repetitions', 'creees']) if (Number.isInteger(r[c])) sortie[c] = r[c];
  if (typeof r.deja === 'boolean') sortie.deja = r.deja;   // T2 : « Ce sont deux factures » déjà notée
  if (typeof r.retiree === 'string') sortie.retiree = r.retiree;   // T2 : la ligne retirée par « relier »
  return sortie;
}
const appeler = async (cx, sql, valeurs) => lireResultat((await cx.interroger(sql, valeurs)).rows);
export const MESSAGE_NOTE_PAS_INSTALLEE = 'La note n\'est pas encore installée dans la base de cette maison.';
/** Le code part en ligne AVANT la migration 252 : sans elle, écrire une note est refusé clairement (rien n'est écrit), tout le reste marche. */
async function exigerNote(cx) {
  if ((await cx.interroger(SQL.noteInstallee)).rows[0]?.installee !== true) throw new ErreurPorte(409, 'note_pas_installee', MESSAGE_NOTE_PAS_INSTALLEE);
}
/** Ce qu'on complète sur une ligne tout juste ajoutée (note ; N° et date de facture) : la MÊME « correction » que l'écran, dans la même transaction (aucune signature de la base ne change). Rend les avertissements. */
const completer = async (cx, ligneId, champs) => (await appeler(cx, SQL.corriger, [ligneId, JSON.stringify(champs)])).avertissements;

const SQL = Object.freeze({
  regler: 'select public.tresorerie_regler($1::uuid, $2::date, $3::text) as r',
  remettreAPayer: 'select public.tresorerie_remettre_a_payer($1::uuid) as r',
  changerDate: 'select public.tresorerie_changer_date($1::uuid, $2::date) as r',
  decouper: 'select public.tresorerie_decouper($1::uuid, $2::jsonb) as r',
  redecouper: 'select public.tresorerie_redecouper_reste($1::uuid, $2::jsonb) as r',
  urgent: 'select public.tresorerie_marquer_urgent($1::uuid, $2::boolean) as r',
  corriger: 'select public.tresorerie_corriger_ligne($1::uuid, $2::jsonb) as r',
  // Installée = « Corriger » de la base connaît la note (faux aussi après 252-revenir).
  noteInstallee: "select position('note_trop_longue' in coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.tresorerie_corriger_ligne(uuid,jsonb)')), '')) > 0 as installee",
  delegation: 'select public.tresorerie_delegation($1::uuid, $2::boolean) as r',
  delegationPayee: 'select public.tresorerie_delegation_payee($1::uuid, $2::date) as r',
  retirer: 'select public.tresorerie_retirer_ligne($1::uuid, $2::text) as r',
  remettre: 'select public.tresorerie_remettre_ligne($1::uuid) as r',
  defaire: 'select public.tresorerie_defaire($1::uuid) as r',
  creerSociete: 'select public.tresorerie_creer_societe($1::text, $2::text, $3::text, $4::boolean, null) as r',
  creerSocieteAvecLien: 'select public.tresorerie_creer_societe($1::text, $2::text, $3::text, $4::boolean, $5::uuid) as r',
  fusionnerSocietes: 'select public.tresorerie_fusionner_societes($1::uuid, $2::uuid) as r',
  creerRepetitionDepuisLigne: 'select public.tresorerie_creer_repetition_depuis_ligne($1::uuid, $2::text) as r',
  modifierRepetition: 'select public.tresorerie_modifier_repetition($1::uuid, $2::jsonb) as r',
  arreterRepetition: 'select public.tresorerie_arreter_repetition($1::uuid) as r',
  genererMaintenant: 'select public.tresorerie_generer_maintenant($1::uuid) as r',
  modifierSociete: 'select public.tresorerie_modifier_societe($1::uuid, $2::jsonb) as r',
  societeDeFiche: 'select famille, salaires from public.tresorerie_societes where id = $1::uuid and archive_le is null',
  // D2a : un mouvement du nouveau modèle (migration 122) ; l'échéance créée (rang 1, la base ne la rend pas) se relit dans la MÊME transaction.
  ajouterMouvement: 'select public.tresorerie_ajouter_mouvement($1::text, $2::uuid, $3::uuid, $4::uuid, $5::numeric, $6::date) as r',
  codeDeLEtiquette: 'select e.code from public.crmsql_etiquettes e where e.espace_id = public.espace_obligatoire() and e.id = $1::uuid and e.archive_le is null',
  echeanceDeLigne: 'select e.id from public.tresorerie_echeances e where e.ligne_id = $1::uuid and e.remplacee_le is null order by e.rang limit 1',
  // Un mouvement du nouveau modèle = une ligne qui porte un sens (la 122 : sens, une seule personne en face, ni société ni facture).
  lignesNeuves: 'select exists (select 1 from public.tresorerie_lignes l where l.id = any($1::uuid[]) and l.sens is not null) as nouveau',
  ajouterLigne: 'select public.tresorerie_ajouter_ligne($1::uuid, $2::text, $3::date, $4::numeric, $5::boolean, $6::date, $7::text, $8::boolean) as r',
  saisirSolde: 'select public.tresorerie_saisir_solde($1::numeric, $2::date) as r',
  creerRepetition: 'select public.tresorerie_creer_repetition($1::uuid, $2::text, $3::integer, $4::numeric, $5::text, $6::boolean) as r',
  relier: 'select public.tresorerie_relier($1::uuid, $2::uuid) as r',   // T2 (migration 101)
  pasDoublon: 'select public.tresorerie_pas_doublon($1::uuid, $2::uuid) as r',   // T2 (migration 101)
  reporter: 'select public.tresorerie_reporter_paiement($1::uuid, $2::uuid) as r',   // migration 200
});
/** T2 : deux lignes DIFFÉRENTES (la base refuse aussi « meme_ligne »). */
function deuxLignes(a, b) {
  const x = uuid(a);
  const y = uuid(b);
  return x === y ? non() : [x, y];
}

/** Les parts d'un découpage : [{ date?, montant }] en centimes → JSON pour la base. Au moins une part, 36 au plus. */
function parts(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > PARTS_MAX) return non();
  return v.map((p) => {
    if (!objet(p) || Object.keys(p).some((k) => !['date', 'montant'].includes(k))) return non();
    const d = dateOuNull(p.date);
    return { montant: centimesPositifs(p.montant), date: d };
  });
}

/** Les champs d'une correction : seulement ceux que la base accepte ; montant en centimes. Une correction vide est refusée ici (la base la refuse aussi). */
function champsCorrection(c) {
  if (!objet(c) || Object.keys(c).length === 0) return non();
  const sortie = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'montant') sortie.montant_ttc = nombreDeCentimes(centimes(v));
    else if (k === 'date_piece') sortie.date_piece = dateOuNull(v);
    else if (k === 'date_echeance') sortie.date_echeance = date(v);   // une échéance se corrige avec une date ; « sans date » ne se pose pas ici
    else if (k === 'numero') sortie.numero = texteOuNull(v, 100);
    else if (k === 'societe_id') sortie.societe_id = uuid(v);
    else if (k === 'moyen') sortie.moyen = moyenOuNull(v);
    else if (k === 'note') sortie.note = noteOuNull(v);
    else if (k === 'avoir' || k === 'urgent' || k === 'a_confirmer') sortie[k] = booleen(v);
    else non();
  }
  return sortie;
}


/** Les champs d'une société (écran « Sociétés ») : seulement ceux que la base accepte ; `fournisseur_id` null = délier. */
function champsSociete(c) {
  if (!objet(c) || Object.keys(c).length === 0) return non();
  const sortie = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'nom') sortie.nom = texte(v, 200);
    else if (k === 'sens') sortie.sens = dans(['client', 'fournisseur'], v);
    else if (k === 'famille') sortie.famille = dans(FAMILLES_PERMISES, v);
    else if (k === 'salaires') sortie.salaires = booleen(v);
    else if (k === 'fournisseur_id') sortie.fournisseur_id = uuidOuNull(v);
    else non();
  }
  return sortie;
}

/** Les champs d'une dépense qui revient : montant en centimes ; `moyen` null = pas précisé. */
function champsRepetition(c) {
  if (!objet(c) || Object.keys(c).length === 0) return non();
  const sortie = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === 'montant') sortie.montant = nombreDeCentimes(centimesPositifs(v));
    else if (k === 'jour') sortie.jour = Number.isInteger(v) && v >= 1 && v <= 31 ? v : non();
    else if (k === 'moyen') sortie.moyen = moyenOuNull(v);
    else if (k === 'periodicite') sortie.periodicite = dans(PERIODICITES_PERMISES, v);
    else if (k === 'avoir') sortie.avoir = booleen(v);
    else non();
  }
  return sortie;
}

function societeNouvelle(v) {
  if (!objet(v) || Object.keys(v).some((k) => !['nom', 'sens'].includes(k))) return non();
  return { nom: texte(v.nom, 200), sens: dans(['client', 'fournisseur'], v.sens) };
}

/**
 * Les actions d'écriture : { cles, valider(demande) → paramètres, executer(cx, paramètres) → résultat }. `valider` lève DemandeInvalide ; `executer` n'est appelé qu'après les contrôles du service
 * (voie, personne, droit de la base) et dans UNE transaction en écriture.
 */
/** La date d'un solde lu à la banque : valide, pas avant 2000, pas à plus de 366 jours dans le futur (une faute de frappe sur l'année ne fausserait pas toute la prévision). */
function dateDeSolde(v) {
  const d = date(v);
  const limite = new Date(Date.now() + 366 * 86_400_000).toISOString().slice(0, 10);
  if (typeof d !== 'string' || d < '2000-01-01' || d > limite) non();
  return d;
}
export const ECRITURES = Object.freeze({
  tresorerie_regler: {
    cles: ['echeance_id', 'date', 'moyen'],
    valider: (d) => ({ id: uuid(d.echeance_id), date: dateOuNull(d.date), moyen: moyenOuNull(d.moyen) }),
    executer: (cx, p) => appeler(cx, SQL.regler, [p.id, p.date, p.moyen]),
  },
  tresorerie_remettre_a_payer: {
    cles: ['echeance_id'],
    valider: (d) => ({ id: uuid(d.echeance_id) }),
    executer: (cx, p) => appeler(cx, SQL.remettreAPayer, [p.id]),
  },
  tresorerie_changer_date: {
    cles: ['echeance_id', 'date'],
    valider: (d) => ({ id: uuid(d.echeance_id), date: date(d.date) }),
    executer: (cx, p) => appeler(cx, SQL.changerDate, [p.id, p.date]),
  },
  tresorerie_decouper: {
    cles: ['ligne_id', 'parts'],
    valider: (d) => ({ id: uuid(d.ligne_id), parts: parts(d.parts) }),
    executer: (cx, p) => appeler(cx, SQL.decouper, [p.id, JSON.stringify(p.parts.map((x) => ({ date: x.date, montant: nombreDeCentimes(x.montant) })))]),
  },
  tresorerie_redecouper_reste: {
    cles: ['ligne_id', 'parts'],
    valider: (d) => ({ id: uuid(d.ligne_id), parts: parts(d.parts) }),
    executer: (cx, p) => appeler(cx, SQL.redecouper, [p.id, JSON.stringify(p.parts.map((x) => ({ date: x.date, montant: nombreDeCentimes(x.montant) })))]),
  },
  // Le solde lu à la banque (PR 6) : AJOUT SEUL (une ligne de plus à chaque saisie, les anciennes restent). Montant en centimes entiers, négatif permis (compte à découvert).
  tresorerie_saisir_solde: {
    cles: ['montant', 'date'],
    valider: (d) => ({ montant: (Number.isSafeInteger(d.montant) && Math.abs(d.montant) <= CENTIMES_MAX ? d.montant : non()), date: dateDeSolde(d.date) }),
    executer: (cx, p) => appeler(cx, SQL.saisirSolde, [centimesEnTexte(p.montant), p.date]),
  },
  tresorerie_marquer_urgent: {
    cles: ['ligne_id', 'urgent'],
    valider: (d) => ({ id: uuid(d.ligne_id), urgent: booleen(d.urgent) }),
    executer: (cx, p) => appeler(cx, SQL.urgent, [p.id, p.urgent]),
  },
  tresorerie_corriger_ligne: {
    cles: ['ligne_id', 'champs'],
    valider: (d) => ({ id: uuid(d.ligne_id), champs: champsCorrection(d.champs) }),
    executer: async (cx, p) => {
      // D2a : un mouvement du nouveau modèle n'a ni société ni « avoir » : ces corrections sont refusées ICI (le montant, l'échéance, le moyen, le N° et la date de facture sont permis).
      if (CHAMPS_REFUSES_SUR_MOUVEMENT.some((k) => Object.hasOwn(p.champs, k)) && await estMouvementNeuf(cx, [p.id])) throw refusGeste();
      if (Object.hasOwn(p.champs, 'note')) await exigerNote(cx);
      return appeler(cx, SQL.corriger, [p.id, JSON.stringify(p.champs)]);
    },
  },
  tresorerie_delegation: {
    cles: ['echeance_id', 'delegation'],
    valider: (d) => ({ id: uuid(d.echeance_id), delegation: booleen(d.delegation) }),
    executer: (cx, p) => appeler(cx, SQL.delegation, [p.id, p.delegation]),
  },
  tresorerie_delegation_payee: {
    cles: ['echeance_id', 'date'],
    valider: (d) => ({ id: uuid(d.echeance_id), date: dateOuNull(d.date) }),
    executer: (cx, p) => appeler(cx, SQL.delegationPayee, [p.id, p.date]),
  },
  tresorerie_retirer_ligne: {
    cles: ['ligne_id', 'raison'],
    valider: (d) => ({ id: uuid(d.ligne_id), raison: texte(d.raison, 500) }),
    executer: (cx, p) => appeler(cx, SQL.retirer, [p.id, p.raison]),
  },
  tresorerie_remettre_ligne: {
    cles: ['ligne_id'],
    valider: (d) => ({ id: uuid(d.ligne_id) }),
    executer: (cx, p) => appeler(cx, SQL.remettre, [p.id]),
  },
  tresorerie_defaire: {
    cles: ['historique_id'],
    valider: (d) => ({ id: uuid(d.historique_id) }),
    executer: (cx, p) => appeler(cx, SQL.defaire, [p.id]),
  },
  // ————— T2 : les doublons possibles (bandeau du tableau) —————
  // « C'est la même (relier) » : on garde la ligne des Achats, le paiement de l'autre passe sur elle, l'autre est retirée (toute la règle est dans la base, migration 101).
  tresorerie_relier: {
    cles: ['ligne_achats_id', 'ligne_autre_id'],
    valider: (d) => { const [a, b] = deuxLignes(d.ligne_achats_id, d.ligne_autre_id); return { achats: a, autre: b }; },
    executer: async (cx, p) => {
      if (await estMouvementNeuf(cx, [p.achats, p.autre])) throw refusGeste();   // D2a : « relier » ne connaît pas encore le nouveau modèle (refait par T3)
      return appeler(cx, SQL.relier, [p.achats, p.autre]);
    },
  },
  // « Ce sont deux factures » : la paire n'est plus proposée (ordre indifférent, rejouable).
  tresorerie_pas_doublon: {
    cles: ['ligne_a_id', 'ligne_b_id'],
    valider: (d) => { const [a, b] = deuxLignes(d.ligne_a_id, d.ligne_b_id); return { a, b }; },
    executer: (cx, p) => appeler(cx, SQL.pasDoublon, [p.a, p.b]),
  },
  // « Reporter le paiement ici » : la même facture sur deux lignes ; le paiement de la ligne en trop passe sur la ligne gardée, la ligne en trop est retirée (règle dans la base, migration 200).
  // Migration absente : la base répond 42883 (ou 42501 après 200-revenir), traduit comme pour tout geste.
  tresorerie_reporter_paiement: {
    cles: ['ligne_gardee_id', 'ligne_payee_id'],
    valider: (d) => { const [a, b] = deuxLignes(d.ligne_gardee_id, d.ligne_payee_id); return { gardee: a, payee: b }; },
    executer: (cx, p) => appeler(cx, SQL.reporter, [p.gardee, p.payee]),
  },
  // ————— PR 5 : l'écran « Sociétés » et les dépenses qui reviennent —————
  tresorerie_creer_societe: {
    cles: ['nom', 'sens', 'famille', 'salaires', 'fournisseur_id'],
    valider: (d) => ({ nom: texte(d.nom, 200), sens: dans(['client', 'fournisseur'], d.sens), famille: d.famille === undefined ? 'normal' : dans(FAMILLES_PERMISES, d.famille), salaires: booleenOuDefaut(d.salaires, false), fournisseurId: uuidOuNull(d.fournisseur_id) }),
    executer: (cx, p) => appeler(cx, SQL.creerSocieteAvecLien, [p.nom, p.sens, p.famille, p.salaires, p.fournisseurId]),
  },
  tresorerie_modifier_societe: {
    cles: ['societe_id', 'champs'],
    valider: (d) => ({ id: uuid(d.societe_id), champs: champsSociete(d.champs) }),
    executer: (cx, p) => appeler(cx, SQL.modifierSociete, [p.id, JSON.stringify(p.champs)]),
  },
  tresorerie_fusionner_societes: {
    cles: ['garder_id', 'absorber_id'],
    valider: (d) => {
      const garder = uuid(d.garder_id);
      const absorber = uuid(d.absorber_id);
      if (garder === absorber) non();
      return { garder, absorber };
    },
    executer: (cx, p) => appeler(cx, SQL.fusionnerSocietes, [p.garder, p.absorber]),
  },
  // Une dépense qui revient créée depuis l'écran : la fiche, puis AUSSITÔT ses lignes à venir (mois en cours et deux suivants), dans la même transaction.
  tresorerie_creer_repetition: {
    cles: ['societe_id', 'periodicite', 'jour', 'montant', 'moyen', 'avoir'],
    valider: (d) => ({ societeId: uuid(d.societe_id), periodicite: dans(PERIODICITES_PERMISES, d.periodicite), jour: Number.isInteger(d.jour) && d.jour >= 1 && d.jour <= 31 ? d.jour : non(),
      montant: centimesPositifs(d.montant), moyen: moyenOuNull(d.moyen), avoir: booleenOuDefaut(d.avoir, false) }),
    executer: async (cx, p) => {
      const r = await appeler(cx, SQL.creerRepetition, [p.societeId, p.periodicite, p.jour, centimesEnTexte(p.montant), p.moyen, p.avoir]);
      const g = await appeler(cx, SQL.genererMaintenant, [r.id]);
      return { id: r.id, creees: g.creees ?? 0, avertissements: [...r.avertissements, ...g.avertissements] };
    },
  },
  tresorerie_modifier_repetition: {
    cles: ['repetition_id', 'champs'],
    valider: (d) => ({ id: uuid(d.repetition_id), champs: champsRepetition(d.champs) }),
    executer: async (cx, p) => {
      const r = await appeler(cx, SQL.modifierRepetition, [p.id, JSON.stringify(p.champs)]);
      const g = await appeler(cx, SQL.genererMaintenant, [p.id]);
      return { id: r.id, creees: g.creees ?? 0, avertissements: [...r.avertissements, ...g.avertissements] };
    },
  },
  tresorerie_arreter_repetition: {
    cles: ['repetition_id'],
    valider: (d) => ({ id: uuid(d.repetition_id) }),
    executer: (cx, p) => appeler(cx, SQL.arreterRepetition, [p.id]),
  },

  // D2a : « Ajouter un décaissement / un encaissement » (nouveau modèle de T1). `sens` : 'sortie' (l'argent sort) | 'entree' ; la personne en face : `avec_qui` = { genre, id } (fournisseur des Achats, personne ou
  // organisation du répertoire) OU `nouvelle_fiche` = { nom, etiquette_id (le type), confirmer_doublon } (créée dans la MÊME transaction : tout ou rien) ; `montant` en centimes ; `echeance` AAAA-MM-JJ
  // (absente : la base refuse `date_obligatoire`) ; `delegation` (décaissement seulement) : posée sur l'échéance créée, dans la même transaction. `numero`, `date_piece`, `note` : facultatifs, posés ensemble par UNE correction. Rend { id, echeance_id, avertissements }.
  tresorerie_ajouter_mouvement: {
    cles: ['sens', 'avec_qui', 'nouvelle_fiche', 'montant', 'echeance', 'delegation', 'numero', 'date_piece', 'note'],
    valider: (d) => {
      const sens = dans(Object.keys(SENS_DE_L_ECRAN), d.sens);
      const present = (v) => v !== undefined && v !== null;
      if (present(d.avec_qui) === present(d.nouvelle_fiche)) non();   // l'une ou l'autre, jamais les deux ni aucune
      const delegation = booleenOuDefaut(d.delegation, false);
      if (delegation && sens !== 'sortie') non();
      return { sens, sensBase: SENS_DE_L_ECRAN[sens], avecQui: present(d.avec_qui) ? avecQui(d.avec_qui) : null, nouvelleFiche: present(d.nouvelle_fiche) ? nouvelleFiche(d.nouvelle_fiche) : null,
        montant: centimes(d.montant), echeance: dateOuNull(d.echeance), delegation, numero: texteOuNull(d.numero, 100), datePiece: dateOuNull(d.date_piece), note: noteOuNull(d.note) };
    },
    executer: async (cx, p, { qui } = {}) => {
      if (p.note !== null) await exigerNote(cx);
      let { genre, id } = p.avecQui ?? { genre: null, id: null };
      if (p.nouvelleFiche) {
        // Le genre se déduit du type (le code de l'étiquette) ; étiquette absente ou archivée : etiquette_introuvable ; étiquette sans code : type_obligatoire (rien n'est écrit).
        const etiquette = (await cx.interroger(SQL.codeDeLEtiquette, [p.nouvelleFiche.etiquetteId])).rows[0];
        if (!etiquette) throw new ErreurPorte(STATUT_DE_APPEL[REFUS_CRMSQL.etiquette_introuvable.appel], 'etiquette_introuvable', REFUS_CRMSQL.etiquette_introuvable.message);   // absente, archivée ou d'un autre espace
        const code = etiquette.code;
        genre = typeof code === 'string' && Object.hasOwn(GENRE_DU_TYPE, code) ? GENRE_DU_TYPE[code] : null;
        if (genre === null) throw new ErreurPorte(400, 'type_obligatoire', REFUS_CRMSQL.type_obligatoire.message);   // une étiquette libre (sans code) n'est pas un type
        id = (await creerLaFiche(cx, p.nouvelleFiche, genre, qui)).rows[0]?.id;
        if (typeof id !== 'string' || !UUID.test(id)) throw new Error('résultat inattendu de la base');
      }
      const m = lireResultat((await cx.interroger(SQL.ajouterMouvement, [p.sensBase, genre === 'fournisseur' ? id : null, genre === 'personne' ? id : null, genre === 'organisation' ? id : null,
        centimesEnTexte(p.montant), p.echeance])).rows);
      const echeanceId = (await cx.interroger(SQL.echeanceDeLigne, [m.id])).rows[0]?.id;
      if (typeof echeanceId !== 'string') throw new Error('résultat inattendu de la base');
      const avertissements = [...m.avertissements];
      if (p.delegation) avertissements.push(...(await appeler(cx, SQL.delegation, [echeanceId, true])).avertissements);
      const complement = Object.fromEntries([['numero', p.numero], ['date_piece', p.datePiece], ['note', p.note]].filter(([, v]) => v !== null));   // seulement les clés remplies
      if (Object.keys(complement).length) avertissements.push(...await completer(cx, m.id, complement));
      return { id: m.id, echeance_id: echeanceId, avertissements };
    },
    traduire: traduireRefusMouvement,
  },

  // « + Facture » : société existante (`societe_id`) OU nouvelle (`societe`: { nom, sens }), famille et marque Salaires, la pièce, et si besoin la dépense qui revient. UNE transaction : tout ou rien.
  tresorerie_ajouter_ligne: {
    cles: ['societe_id', 'societe', 'famille', 'salaires', 'numero', 'date_piece', 'montant', 'avoir', 'date_echeance', 'moyen', 'urgent', 'repetition', 'note'],
    valider: (d) => {
      const societeId = uuidOuNull(d.societe_id);
      const nouvelle = d.societe === undefined || d.societe === null ? null : societeNouvelle(d.societe);
      if ((societeId === null) === (nouvelle === null)) non();   // l'une ou l'autre, jamais les deux ni aucune
      const dateEcheance = dateOuNull(d.date_echeance);
      let repetition = null;
      if (d.repetition !== undefined && d.repetition !== null && d.repetition !== 'non') {
        repetition = dans(PERIODICITES_PERMISES, d.repetition);
        if (dateEcheance === null) non();   // pas de jour de répétition sans date d'échéance
      }
      return {
        societeId, nouvelle, famille: d.famille === undefined ? 'normal' : dans(FAMILLES_PERMISES, d.famille), salaires: booleenOuDefaut(d.salaires, false), familleRecue: d.famille !== undefined, salairesRecu: d.salaires !== undefined, numero: texteOuNull(d.numero, 100),
        datePiece: dateOuNull(d.date_piece), montant: centimesPositifs(d.montant), avoir: booleenOuDefaut(d.avoir, false), dateEcheance, moyen: moyenOuNull(d.moyen), urgent: booleenOuDefaut(d.urgent, false), repetition, note: noteOuNull(d.note),
        // Le cas « famille ou marque Salaires non données » ne touche pas à la fiche d'une société existante.
      };
    },
    executer: async (cx, p) => {
      if (p.note !== null) await exigerNote(cx);
      const avertissements = [];
      let societeId = p.societeId;
      if (societeId === null) {
        const s = await appeler(cx, SQL.creerSociete, [p.nouvelle.nom, p.nouvelle.sens, p.famille, p.salaires]);
        societeId = s.id;
        avertissements.push(...s.avertissements);
      } else if (p.familleRecue || p.salairesRecu) {
        // Seules les clés REÇUES sont envoyées à la base, et seulement si elles changent.
        const fiche = (await cx.interroger(SQL.societeDeFiche, [societeId])).rows[0];
        const champs = {};
        if (fiche && p.familleRecue && fiche.famille !== p.famille) champs.famille = p.famille;
        if (fiche && p.salairesRecu && fiche.salaires !== p.salaires) champs.salaires = p.salaires;
        if (Object.keys(champs).length) avertissements.push(...(await appeler(cx, SQL.modifierSociete, [societeId, JSON.stringify(champs)])).avertissements);
      }
      const l = await appeler(cx, SQL.ajouterLigne, [societeId, p.numero, p.datePiece, centimesEnTexte(p.montant), p.avoir, p.dateEcheance, p.moyen, p.urgent]);
      avertissements.push(...l.avertissements);
      if (p.note !== null) avertissements.push(...await completer(cx, l.id, { note: p.note }));
      let creees = 0;
      if (p.repetition) {
        // La ligne est déjà saisie : la dépense qui revient en part (jour, montant, moyen et avoir pris sur la ligne) et ses lignes à venir se créent aussitôt, sans doublon de la première.
        const r = await appeler(cx, SQL.creerRepetitionDepuisLigne, [l.id, p.repetition]);
        avertissements.push(...r.avertissements);
        creees = r.creees ?? 0;
      }
      return { id: l.id, echeance_id: l.echeance_id ?? null, societe_id: societeId, creees, avertissements };
    },
  },
});

export const ACTIONS_ECRITURE = Object.freeze(Object.keys(ECRITURES));
export { clesPermises, uuid, uuidOuNull, date, texteOuNull, UUID };
