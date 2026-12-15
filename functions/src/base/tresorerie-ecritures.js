// Module Trésorerie, PR 4 : les ÉCRITURES de la porte (une action = une fonction de la base de la PR 1, migration 082/083). Ce fichier ne contient AUCUNE règle métier : la règle (signe, échéance
// remplacée, délégation, doublon, avertissement) est derrière la fonction de la base, écrite une seule fois, avec son historique « qui, quand, par où, avant ». Ici seulement : valider la FORME
// de la demande (UUID, dates réelles, centimes entiers, listes fermées, textes bornés) AVANT d'ouvrir la base, puis appeler la fonction avec des paramètres (jamais une valeur dans le texte SQL).
// Les montants que la porte reçoit sont des CENTIMES entiers ; ils deviennent un texte « 123.45 » (sans virgule flottante) pour la base.
// Le service (tresorerie-base.js) contrôle le droit de la personne, ouvre UNE transaction et appelle `executer` ; les refus de la base sont traduits là-bas par leur code `detail`.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const MOYENS_PERMIS = Object.freeze(['virement', 'prelevement', 'cb', 'cheque', 'traite']);
export const FAMILLES_PERMISES = Object.freeze(['normal', 'cotisations', 'tva']);
export const PERIODICITES_PERMISES = Object.freeze(['mois', 'trimestre', 'annee']);
export const CENTIMES_MAX = 999_999_999_999;   // la base refuse 10 000 000 000 € et plus
export const PARTS_MAX = 36;

export class DemandeInvalide extends Error {
  constructor() { super('demande invalide'); this.name = 'DemandeInvalide'; }
}
const non = () => { throw new DemandeInvalide(); };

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

/** Une ligne de la fonction → { id, echeance_id?, avertissements } (jamais le texte brut d'une erreur). */
function lireResultat(rows) {
  const r = rows?.[0]?.r;
  if (!objet(r) || r.ok !== true) throw new Error('résultat inattendu de la base');
  const sortie = { id: typeof r.id === 'string' ? r.id : null, avertissements: Array.isArray(r.avertissements) ? r.avertissements.filter((a) => objet(a) && typeof a.code === 'string' && typeof a.message === 'string').map((a) => ({ code: a.code, message: a.message })) : [] };
  if (typeof r.echeance_id === 'string') sortie.echeance_id = r.echeance_id;
  for (const c of ['lignes', 'repetitions', 'creees']) if (Number.isInteger(r[c])) sortie[c] = r[c];
  if (typeof r.deja === 'boolean') sortie.deja = r.deja;   // T2 : « Ce sont deux factures » déjà notée
  if (typeof r.retiree === 'string') sortie.retiree = r.retiree;   // T2 : la ligne retirée par « relier »
  return sortie;
}
const appeler = async (cx, sql, valeurs) => lireResultat((await cx.interroger(sql, valeurs)).rows);

const SQL = Object.freeze({
  regler: 'select public.tresorerie_regler($1::uuid, $2::date, $3::text) as r',
  remettreAPayer: 'select public.tresorerie_remettre_a_payer($1::uuid) as r',
  changerDate: 'select public.tresorerie_changer_date($1::uuid, $2::date) as r',
  decouper: 'select public.tresorerie_decouper($1::uuid, $2::jsonb) as r',
  redecouper: 'select public.tresorerie_redecouper_reste($1::uuid, $2::jsonb) as r',
  urgent: 'select public.tresorerie_marquer_urgent($1::uuid, $2::boolean) as r',
  corriger: 'select public.tresorerie_corriger_ligne($1::uuid, $2::jsonb) as r',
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
  ajouterLigne: 'select public.tresorerie_ajouter_ligne($1::uuid, $2::text, $3::date, $4::numeric, $5::boolean, $6::date, $7::text, $8::boolean) as r',
  saisirSolde: 'select public.tresorerie_saisir_solde($1::numeric, $2::date) as r',
  creerRepetition: 'select public.tresorerie_creer_repetition($1::uuid, $2::text, $3::integer, $4::numeric, $5::text, $6::boolean) as r',
  relier: 'select public.tresorerie_relier($1::uuid, $2::uuid) as r',   // T2 (migration 101)
  pasDoublon: 'select public.tresorerie_pas_doublon($1::uuid, $2::uuid) as r',   // T2 (migration 101)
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
    executer: (cx, p) => appeler(cx, SQL.corriger, [p.id, JSON.stringify(p.champs)]),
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
    executer: (cx, p) => appeler(cx, SQL.relier, [p.achats, p.autre]),
  },
  // « Ce sont deux factures » : la paire n'est plus proposée (ordre indifférent, rejouable).
  tresorerie_pas_doublon: {
    cles: ['ligne_a_id', 'ligne_b_id'],
    valider: (d) => { const [a, b] = deuxLignes(d.ligne_a_id, d.ligne_b_id); return { a, b }; },
    executer: (cx, p) => appeler(cx, SQL.pasDoublon, [p.a, p.b]),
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

  // « + Facture » : société existante (`societe_id`) OU nouvelle (`societe`: { nom, sens }), famille et marque Salaires, la pièce, et si besoin la dépense qui revient. UNE transaction : tout ou rien.
  tresorerie_ajouter_ligne: {
    cles: ['societe_id', 'societe', 'famille', 'salaires', 'numero', 'date_piece', 'montant', 'avoir', 'date_echeance', 'moyen', 'urgent', 'repetition'],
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
        datePiece: dateOuNull(d.date_piece), montant: centimesPositifs(d.montant), avoir: booleenOuDefaut(d.avoir, false), dateEcheance, moyen: moyenOuNull(d.moyen), urgent: booleenOuDefaut(d.urgent, false), repetition,
        // Le cas « famille ou marque Salaires non données » ne touche pas à la fiche d'une société existante.
      };
    },
    executer: async (cx, p) => {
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
