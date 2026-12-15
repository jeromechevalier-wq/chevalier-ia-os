// Logique pure de l'écran « Articles » : états, prix, coefficient (et son SENS), création d'une référence, filtres, tri.
// Aucun appel réseau : tout est testé dans tests/achatsarticles-logique.test.js. Les écritures passent par les actions métier (js/os/actions-metier.js).
//
// SENS DU COEFFICIENT (migration 010, lignes 81 à 87) :
//   prix par unité de référence = prix par unité du fournisseur × coefficient
//   donc coefficient = nombre d'unités DU FOURNISSEUR contenues dans UNE unité de référence.
//   Exemple : référence « sac de 25 kg », fournisseur « sac de 35 kg » : coefficient = 25/35 ≈ 0,714 (et NON 1,4). À 100 € le sac de 35 kg : 71,43 €.
import { normaliser, dateFr, euros, nombreFr } from './formats.js'
import { libelleAchete } from '../achatscommun/periode.js'

// ------------------------------------------------------------------ données lues (lecture seule)
// Formes des lignes lues dans la base (les types du code d'origine, gardés ici en commentaire) :
//  ArticleFournisseur : { id, fournisseur_id, reference, designation, unite, created_at?, fournisseurs?: { nom } | null }
//  ArticleReference   : { id, nom, unite_reference, actif }
//  Rapprochement      : { article_fournisseur_id, article_reference_id, coefficient, valide_le, valide_par?, suggere_par_ia }
//  RefusEnCours       : { article_fournisseur_id, article_reference_id, refuse_par, refuse_le, par_ou } (vue v_refus_rapprochements, migration 040 : la base retient la
//                       PAIRE refusée ; l'article reste libre, « À rapprocher », et l'IA ne repropose plus cette paire). Lecture de secours : [] sans la vue.
//  LignePrix          : une ligne de facture avec sa facture (pour ne garder que les factures acceptées) : { id, article_fournisseur_id, quantite, montant_ht, factures: { statut, type_document, date_facture, created_at } | null }

// ------------------------------------------------------------------ état

export const ETATS = [
  { id: 'a_rapprocher', libelle: 'À rapprocher', badge: '' },
  { id: 'suggere', libelle: 'Suggéré par l’IA', badge: 'badge-attention' },
  { id: 'valide', libelle: 'Validé', badge: 'badge-succes' },
]
export const libelleEtat = (e) => ETATS.find((x) => x.id === e)?.libelle ?? e
/** Vocabulaire des filtres de l'écran Articles (validé le 24/11/2026) : boutons, fenêtre « Filtres » et pastilles de filtre. */
export const LIBELLES_FILTRE = { a_rapprocher: 'À rapprocher', suggere: 'Suggestions IA à valider', valide: 'Rapprochés' }
export const libelleEtatFiltre = (e) => LIBELLES_FILTRE[e]
/**
 * A57 (29/11/2026) : seuls les états de ETATS comptent dans des critères. Un état inconnu (par exemple l'ancien « Refusés », s'il revenait d'un filtre
 * enregistré ou d'une adresse) est ignoré sans erreur : un filtre fait seulement de lui revient à « tout afficher ».
 */
export const etatsConnus = (etats) => (Array.isArray(etats) ? etats : []).filter((e) => ETATS.some((x) => x.id === e))
export const criteresPropres = (c) => ({ ...c, etats: etatsConnus(c.etats) })

/**
 * Priorité : validé (valide_le non nul, même s'il venait de l'IA) > suggéré (une ligne existe) > à rapprocher.
 * A57 (décision de Jérôme du 29/11/2026) : plus d'état « Refusée » ; un article dont la suggestion a été refusée est libre, « À rapprocher ».
 */
export function etatArticle(r) {
  if (r) return r.valide_le ? 'valide' : 'suggere'
  return 'a_rapprocher'
}
/** On ne refuse qu'une suggestion, jamais un rapprochement validé. */
export const peutRefuser = (e) => e === 'suggere'
/** Durée du bandeau « Suggestion refusée : l'IA ne la proposera plus. [Annuler] » (décision du 23/11/2026). */
export const DUREE_ANNULATION_MS = 8000
/** La bulle après un refus. Elle dit ce qui est vrai et ne parle pas du bouton qui est à côté. 040 (oui de Jérôme du 30/11/2026) : la base retient la paire refusée. */
export const TEXTE_REFUS_ANNULABLE = 'Suggestion refusée : l’IA ne la proposera plus.'
/** A57 : même bulle sur la base Supabase de Jérôme, où le refus reste en base (voir texteRefusAnnulable). */
export const TEXTE_REFUS_GARDE_ANNULABLE = 'Suggestion refusée.'
export const AVERTISSEMENT_CORRECTION = 'Ça change les prix de tout l’historique de cet article.'
/** Avertissement à montrer avant de valider : seulement quand on corrige un rapprochement déjà validé. */
export const avertissementAvantValidation = (e) => (e === 'valide' ? AVERTISSEMENT_CORRECTION : null)

// ------------------------------------------------------------------ lignes et prix (définitions de Metabase, 010:416 et 424)

/** Horodatage → date de Paris AAAA-MM-JJ (par dateFr de types.ts, seul endroit qui formate les dates). Une date sans heure reste telle quelle. */
export function dateParis(valeur) {
  if (!valeur) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return valeur
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateFr(valeur))
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null
}

export const STATS_VIDES = { nbLignes: 0, dernierPrix: null, derniereDate: null }

/** Ligne comptée : facture ACCEPTÉE, type « facture » (pas un avoir), quantité > 0, montant HT connu. Prix = montant_ht / quantite (prix net). */
export function ligneComptee(l) {
  const f = l.factures
  return !!f && f.statut === 'acceptee' && f.type_document === 'facture' && typeof l.quantite === 'number' && Number.isFinite(l.quantite) && l.quantite > 0
    && typeof l.montant_ht === 'number' && Number.isFinite(l.montant_ht) && !!l.article_fournisseur_id
}

/** Nombre de lignes et dernier prix par article fournisseur. « Dernier » = date de la facture (sinon date de réception, heure de Paris), puis identifiant de la ligne, comme v_comparaison_fournisseurs. */
export function statistiquesLignes(lignes) {
  const res = new Map()
  for (const l of lignes) {
    if (!ligneComptee(l)) continue
    const id = l.article_fournisseur_id
    const date = l.factures?.date_facture ?? dateParis(l.factures?.created_at) ?? ''
    const cle = `${date}|${l.id}`
    const prix = (l.montant_ht) / (l.quantite)
    const s = res.get(id)
    if (!s) res.set(id, { nbLignes: 1, dernierPrix: prix, derniereDate: date || null, cle })
    else {
      s.nbLignes += 1
      if (cle > s.cle) { s.cle = cle; s.dernierPrix = prix; s.derniereDate = date || null }
    }
  }
  return new Map([...res].map(([k, v]) => [k, { nbLignes: v.nbLignes, dernierPrix: v.dernierPrix, derniereDate: v.derniereDate }]))
}

// ------------------------------------------------------------------ nombres et coefficient

export const COEFFICIENT_MIN = 0.000001
export const COEFFICIENT_MAX = 1000000
/** 9 chiffres significatifs (et non 6 décimales : 1/35000 = 0,0000285714… doit survivre), comme le workflow 05. */
export const arrondirCoefficient = (n) => Number(n.toPrecision(9))

/** Nombre saisi : « 0,714 », « 0.714 », « 1 000 » ; avec `fraction`, aussi « 25/35 ». null = vide ; NaN = pas un nombre. */
export function lireNombre(texte, fraction = false) {
  const t = texte.replace(/[\s  ]/g, '').replace(/,/g, '.')
  if (t === '') return null
  const simple = /^\d+(\.\d+)?$|^\.\d+$/
  if (fraction && t.includes('/')) {
    const [a, b, ...reste] = t.split('/')
    if (reste.length || !simple.test(a) || !simple.test(b)) return NaN
    const d = Number(b)
    return d === 0 ? NaN : Number(a) / d
  }
  if (!simple.test(t)) return NaN
  return Number(t)
}

/** Contrôle du coefficient (champ « Coefficient ») : { valeur } ou { erreur } en français. Virgule acceptée. */
export function verifierCoefficient(texte) {
  const n = lireNombre(texte, true)
  if (n === null) return { erreur: 'Indique le coefficient (par exemple 1 si c’est la même unité).' }
  // Un nombre précédé d'un signe moins : c'est bien un nombre, mais négatif.
  const sansSigne = texte.trim().replace(/^[-−]\s*/, '')
  if (sansSigne !== texte.trim()) { const m = lireNombre(sansSigne, true); if (m !== null && !Number.isNaN(m)) return { erreur: 'Le coefficient doit être plus grand que zéro.' } }
  if (Number.isNaN(n) || !Number.isFinite(n)) return { erreur: 'Le coefficient doit être un nombre (par exemple 0,714 ou 1).' }
  if (n <= 0) return { erreur: 'Le coefficient doit être plus grand que zéro.' }
  const v = arrondirCoefficient(n)
  if (v < COEFFICIENT_MIN || v > COEFFICIENT_MAX) return { erreur: 'Le coefficient doit être compris entre 0,000001 et 1 000 000.' }
  return { valeur: v }
}

/** Les deux façons d'écrire le rapport entre les unités dans l'aide au calcul. */

/**
 * Aide au calcul. `reference_en_fournisseur` : « 1 unité de référence = Y unités du fournisseur » → coefficient = Y (le bon sens, direct).
 * `fournisseur_en_reference` : « 1 unité du fournisseur = Y unités de référence » → coefficient = 1 / Y. Y peut s'écrire « 25/35 ».
 */
export function coefficientDepuisAide(sens, texte) {
  const y = lireNombre(texte, true)
  if (y === null) return { erreur: 'Écris combien d’unités cela fait.' }
  if (Number.isNaN(y) || !Number.isFinite(y) || y <= 0) return { erreur: 'Écris un nombre plus grand que zéro (par exemple 0,714 ou 25/35).' }
  const k = arrondirCoefficient(sens === 'reference_en_fournisseur' ? y : 1 / y)
  if (k < COEFFICIENT_MIN || k > COEFFICIENT_MAX) return { erreur: 'Le coefficient obtenu sort des limites (de 0,000001 à 1 000 000).' }
  return { valeur: k }
}

/** Prix ramené à l'unité de référence = dernier prix × coefficient (pas d'arrondi : on arrondit seulement à l'affichage). */
export const prixRamene = (dernierPrix, coefficient) =>
  dernierPrix === null || coefficient === null || !Number.isFinite(dernierPrix) || !Number.isFinite(coefficient) ? null : dernierPrix * coefficient

/** Phrase d'aperçu sous le coefficient. */
export function phraseApercu(dernierPrix, coefficient, uniteReference) {
  if (dernierPrix === null) return 'Pas encore de prix pour cet article (aucune ligne de facture acceptée) : l’aperçu viendra avec le prochain achat.'
  const p = prixRamene(dernierPrix, coefficient)
  if (p === null) return `Dernier prix : ${euros(dernierPrix)} HT par unité du fournisseur.`
  return `Au dernier prix de ${euros(dernierPrix)} HT, ça fait ${euros(p)} HT par unité de référence${uniteReference.trim() ? ` (${uniteReference.trim()})` : ''}.`
}
export const coefficientFr = (n) => nombreFr(n, 15)

// ------------------------------------------------------------------ article de référence

/** Affichage seulement : « par u » pour « u », et aussi pour « par u », « Par u » ou «  par  u » (jamais « par par u »). Chaîne vide si l'unité est vide. */
export function parUnite(unite) {
  const u = String(unite ?? '').trim().replace(/^par\s+/i, '').trim()
  return u ? `par ${u}` : ''
}
export const LIMITES_REFERENCE = { nom: 120, unite: 30 }
/** Même normalisation que normaliser_unite de la base (010) et que le workflow 05 : « Sacs » = « sac », « m² » = « m2 », « pièce » = « u »… */
export function normaliserUnite(t) {
  const x = normaliserNom(String(t ?? '').replace(/²/g, '2').replace(/³/g, '3')).replace(/ /g, '')
  if (['u', 'un', 'unite', 'unites', 'pce', 'pces', 'piece', 'pieces', 'pc', 'pcs', 'ea'].includes(x)) return 'u'
  if (['m', 'metre', 'metres'].includes(x)) return 'm'
  if (['ml', 'metrelineaire', 'metreslineaires'].includes(x)) return 'ml'
  if (['m2', 'metrecarre', 'metrescarres'].includes(x)) return 'm2'
  if (['m3', 'metrecube', 'metrescubes'].includes(x)) return 'm3'
  if (['kg', 'kilo', 'kilos', 'kilogramme', 'kilogrammes'].includes(x)) return 'kg'
  if (['t', 'tonne', 'tonnes'].includes(x)) return 't'
  if (['l', 'litre', 'litres'].includes(x)) return 'l'
  if (['sac', 'sacs'].includes(x)) return 'sac'
  return x
}
/** Même normalisation que normaliser_texte de la base (009) : minuscules, sans accents, œ = oe, tout ce qui n'est ni lettre ni chiffre = un espace. */
export const normaliserNom = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^a-z0-9]+/g, ' ').trim()
/** Unités proposées dans le champ (texte libre permis). */
export const UNITES_PROPOSEES = ['u', 'sac', 'kg', 't', 'm', 'ml', 'm2', 'm3', 'l', 'rouleau', 'palette', 'boîte', 'paquet', 'lot']

/** Créer une référence : nom et unité obligatoires ; un nom qui existe déjà (même nom normalisé, active ou non) renvoie l'existante : on n'en crée pas d'autre. */
export function verifierNouvelleReference(nom, unite, references) {
  const n = nom.replace(/\s+/g, ' ').trim()
  const u = unite.trim()
  if (!n || normaliserNom(n) === '') return { erreur: 'Le nom de l’article interne est obligatoire.' }
  if (n.length > LIMITES_REFERENCE.nom) return { erreur: `Le nom est trop long (${LIMITES_REFERENCE.nom} caractères au maximum).` }
  const existante = references.find((r) => normaliserNom(r.nom) === normaliserNom(n))
  if (existante) return { existante }
  if (!u) return { erreur: 'Indique l’unité de référence (par exemple sac, kg, m2 ou u).' }
  if (u.length > LIMITES_REFERENCE.unite) return { erreur: `L’unité est trop longue (${LIMITES_REFERENCE.unite} caractères au maximum).` }
  return { ok: { nom: n, unite_reference: u } }
}
export const phraseReferenceExistante = (r) =>
  `« ${r.nom} » existe déjà (unité : ${r.unite_reference})${r.actif ? '' : ', mis de côté : il sera réactivé'}. Choisis-le au lieu d’en créer un autre.`

/** Corps de l'action `valider_rapprochement` : 3 champs, coefficient en NOMBRE, jamais d'identité (elle vient de la connexion). */
export const corpsValidation = (articleFournisseurId, articleReferenceId, coefficient) =>
  ({ article_fournisseur_id: articleFournisseurId, article_reference_id: articleReferenceId, coefficient })
export const corpsCreationReference = (nom, unite) => ({ nom: nom.replace(/\s+/g, ' ').trim(), unite_reference: unite.trim() })
export const corpsRefus = (articleFournisseurId) => ({ article_fournisseur_id: articleFournisseurId })
/**
 * A57 : corps de `annuler_refus_suggestion` (bouton « Annuler » juste après un refus) : la suggestion lue JUSTE AVANT le refus (même article interne,
 * même coefficient en NOMBRE) ; la base ne garde plus de refus, c'est l'écran qui la renvoie. Jamais d'identité (elle vient de la connexion).
 */
export const corpsAnnulationRefus = (articleFournisseurId, articleReferenceId, coefficient) =>
  ({ article_fournisseur_id: articleFournisseurId, article_reference_id: articleReferenceId, coefficient })
/** 040 : corps de `oublier_refus_suggestion` (« Autoriser l’IA à le reproposer ») : la paire refusée ; jamais d'identité (elle vient de la connexion). */
export const corpsOubliRefus = (articleFournisseurId, articleReferenceId) =>
  ({ article_fournisseur_id: articleFournisseurId, article_reference_id: articleReferenceId })
/** Corps de `renommer_reference` (migration 033) : la référence et son nouveau nom (espaces rangés) ; jamais d'identité (elle vient de la connexion). */
export const corpsRenommage = (articleReferenceId, nom) => ({ article_reference_id: articleReferenceId, nom: nomPropre(nom) })
/** Nom rangé : espaces du début et de la fin retirés, espaces multiples réduits à un. */
export const nomPropre = (s) => s.replace(/\s+/g, ' ').trim()
/** Deux noms qui ne diffèrent que par la casse ou les espaces : aucun renommage à faire. */
export const memeNom = (a, b) => nomPropre(a).toLowerCase() === nomPropre(b).toLowerCase()
/** Contrôle du champ « Nom de l'article de référence » de la fenêtre du groupe : message en français simple, ou null si le nom est utilisable. */
export function verifierNomReferenceGroupe(nom) {
  const n = nomPropre(nom)
  if (!n) return 'Écris un nom pour l’article interne.'
  if (normaliserNom(n) === '') return 'Le nom doit contenir au moins une lettre ou un chiffre.'
  if (n.length > LIMITES_REFERENCE.nom) return `Le nom est trop long (${LIMITES_REFERENCE.nom} caractères au maximum).`
  return null
}
export const TEXTE_NOM_DEJA_PRIS = 'Ce nom existe déjà. Choisis un autre nom.'
/** Le serveur refuse le renommage parce qu'une AUTRE référence porte déjà ce nom (code stable « nom_deja_pris »). */
export const estNomDejaPris = (e) => typeof e === 'object' && e !== null && (e).code === 'nom_deja_pris'
/** Corps de `dissocier_rapprochement` (migration 031) : l'article seul ; jamais d'identité (elle vient de la connexion). */
export const corpsDissociation = (articleFournisseurId) => ({ article_fournisseur_id: articleFournisseurId })
/** A75 : corps de `marquer_sans_equivalent` (migration 035) : l'article seul ; jamais d'identité (elle vient de la connexion). */
export const corpsSansEquivalent = (articleFournisseurId) => ({ article_fournisseur_id: articleFournisseurId })
/**
 * Corps de `defaire_groupe` (migration 029, A43 b) : la référence du groupe et les articles que la personne a VUS et confirmés (la base refuse
 * « groupe_a_relire » si les validés ne sont plus exactement ceux-là) ; jamais d'identité.
 */
export const corpsDefaireGroupe = (articleReferenceId, articleFournisseurIds) => ({ article_reference_id: articleReferenceId, article_fournisseur_ids: [...articleFournisseurIds] })
/**
 * A43 b : la sortie d'« Enregistrer » (fenêtre Association) défait-elle TOUT le groupe d'un seul appel ? Oui quand le groupe est défait (`defaite`) et qu'au moins
 * deux liens VALIDÉS d'une même référence sortent : un seul appel defaire_groupe pour eux, les suggestions de l'IA restent refusées une par une.
 * Rend { referenceId, dissocies, reste } (reste = les autres sorties, dans l'ordre), ou null : la série d'avant (un appel par article).
 */
export function planDefaireGroupe(items, defaite) {
  if (!defaite) return null
  const dissocies = items.filter((s) => s.action === 'dissocier')
  // Sans rapprochement relu sur la ligne, la référence de la fenêtre (sinon la personne tournerait en boucle sur « défais tout le groupe »).
  const refs = new Set(dissocies.map((s) => s.x?.rapprochement?.article_reference_id ?? s.x?.reference?.id ?? null))
  if (dissocies.length < 2 || refs.size !== 1 || refs.has(null)) return null
  return { referenceId: [...refs][0], dissocies, reste: items.filter((s) => s.action !== 'dissocier') }
}
/** La base ne connaît pas « défaire le groupe » (base Supabase) : on repasse par la série d'avant. */
export const estDefaireGroupeIndisponible = (e) => !!e && typeof e === 'object' && (e).code === 'non_disponible'

// ------------------------------------------------------------------ liste affichée

export const SANS_FOURNISSEUR = 'Fournisseur inconnu'

/**
 * `poids` (A75) : Map article → { achete, nbFactures, classe } lue dans `v_td_articles_poids`, ou null / absent quand la vue ne se lit pas.
 * Chaque ligne porte `poids` : { achete, nbFactures, classe } (article absent de la vue : 0 €, 0 facture, C), ou null si le poids est indisponible.
 */
export function construireListe(articles, rapprochements, references, stats, poids = null) {
  const parArticle = new Map(rapprochements.map((r) => [r.article_fournisseur_id, r]))
  // Un rapprochement relie AU MOINS DEUX articles (décision du 24/11/2026) : une suggestion non validée dont la référence n'a pas
  // d'autre article rapproché n'est pas une suggestion (ancienne « copie 1 pour 1 » de l'IA) : l'article redevient « À rapprocher ».
  // Un rapprochement VALIDÉ ne bouge jamais, même seul pour sa référence.
  const nbParReference = new Map()
  for (const r of rapprochements) nbParReference.set(r.article_reference_id, (nbParReference.get(r.article_reference_id) ?? 0) + 1)
  const parId = new Map(references.map((r) => [r.id, r]))
  return articles.map((a) => {
    const brut = parArticle.get(a.id) ?? null
    const r = brut && !brut.valide_le && (nbParReference.get(brut.article_reference_id) ?? 0) < 2 ? null : brut
    const etat = etatArticle(r)
    return {
      article: a,
      fournisseur: a.fournisseurs?.nom?.trim() || SANS_FOURNISSEUR,
      // 062 (nom court) : ce que les tableaux AFFICHENT (nom court sinon vrai nom) ; `fournisseur` et `article.designation` restent les vrais noms (clés, envois, exports).
      fournisseurAffiche: a.fournisseurs?.nom_court?.trim() || a.fournisseurs?.nom?.trim() || SANS_FOURNISSEUR,
      designationAffichee: a.nom_court?.trim() || a.designation,
      etat,
      rapprochement: r ? { ...r, coefficient: Number(r.coefficient) } : null,
      reference: r ? parId.get(r.article_reference_id) ?? null : null,
      stats: stats.get(a.id) ?? STATS_VIDES,
      // Une autre valeur qu'une Map (ancien 5e argument des refus, A57, ignoré) = poids indisponible.
      poids: poids instanceof Map ? { ...POIDS_VIDE, ...(poids.get(a.id) ?? {}) } : null,
    }
  })
}
/**
 * Règle du 02/12/2026 (« – » suivi d'un ⓘ, docs/consignes-ui.md) : le texte de la bulle des cases sans valeur de la liste des Articles. Les fonctions de texte ci-dessous
 * rendent toujours « — » quand la valeur manque (elles servent aussi au tri et à l'export) ; c'est l'écran qui montre « – ⓘ » à la place (achatscommun/donnee-manquante.js).
 */
export const BULLES_ARTICLES = Object.freeze({
  acheteErreur: 'Pas disponible pour l’instant : le « Poids » n’a pas pu être lu.',
  prix: 'Pas encore de prix : aucune ligne de facture acceptée pour cet article.',
  prixGroupe: 'Pas encore de prix : aucune ligne de facture acceptée pour les articles fournisseurs de cet article interne.',
})
/**
 * « Acheté (12 mois) » sans montant, selon l'état du « Poids € » : { attente: true } pendant la lecture (l'écran écrit « … ») ; sinon { bulle } : sur une base où le
 * Poids n'existe pas, la MÊME raison que le filtre « Poids € » de l'écran (`raisonAbsent`, « Pas encore possible avec cette base. ») ; « n'a pas pu être lu » seulement en erreur.
 */
export function manqueAchete(etatPoids, raisonAbsent) {
  if (etatPoids === null || etatPoids === undefined || etatPoids === 'calcul') return { attente: true }
  return { attente: false, bulle: etatPoids === 'absent' ? raisonAbsent : BULLES_ARTICLES.acheteErreur }
}
/** A75 : poids d'un article absent de la vue (aucun achat sur la période). */
export const POIDS_VIDE = Object.freeze({ achete: 0, nbFactures: 0, classe: 'C' })
/** A75 : montant acheté d'une ligne pour le tri (un poids absent ou indisponible compte pour 0 : jamais de NaN). */
/** Rang d'une classe de poids pour le tri : A (« Fort ») avant B avant C ; null sans classe. */
export const rangPoids = (classe) => (classe === 'A' ? 0 : classe === 'B' ? 1 : classe === 'C' ? 2 : null)
const acheteDe = (x) => (Number.isFinite(x?.poids?.achete) ? x.poids.achete : 0)
/** A75 : cellule « Acheté (12 mois) » : « 1 234,56 € · 3 fact. », « · 1 fact. », « 0,00 € » sans achat, « — » si indisponible. */
export function texteAchete(x) {
  const p = x?.poids
  if (!p || !Number.isFinite(p.achete)) return '—'
  const montant = euros(p.achete)
  return p.nbFactures > 0 ? `${montant} · ${p.nbFactures} fact.` : montant
}

// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne du tableau affiché se filtre selon son type, dans la fenêtre « Filtres », un groupe par colonne.
//  - une ligne par article : Article du fournisseur (contient), Fournisseur (valeurs), Dernier prix HT (de … à …), Acheté (12 mois) (de … à …, A75), Rapprochement (valeurs : l'État d'avant, gardé tel quel) ;
//  - « Rapprochés » (une ligne par article interne) : Article interne (contient), Fournisseurs (valeurs), Prix HT (de … à …, sur les prix ramenés), Acheté (somme des validés), Rapprochement (Groupe / Sans équivalent).
// « article », « prix » et « achete » servent aux deux tableaux (le filtre suit quand on change d'onglet) ; « tailles » (Groupe / Sans équivalent) ne sert qu'au tableau « Rapprochés ».
// A75 : « poids » = classes cochées dans la liste « Poids € » de la barre (rien de coché = tous les articles) ; pas de pastille de filtre (la liste montre déjà son état).
// A57 (main) : seuls les états connus comptent (un ancien « Refusés » d'un filtre gardé est ignoré : etatsConnus).
export const CRITERES_ARTICLES_VIDES = { recherche: '', etats: [], fournisseurs: [], article: '', prixDe: '', prixA: '', acheteDe: '', acheteA: '', tailles: [], poids: [] }
const plein = (v) => typeof v === 'string' && v.trim() !== ''
/** Montant saisi dans un filtre « de … à … » (« 100 », « 100,50 », « 1 000 ») ou null s'il ne se lit pas. */
export function montantSaisi(texte) {
  if (!plein(texte)) return null
  const n = Number(String(texte).replace(/[\s  ]/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
/** Valeurs du filtre « Rapprochement » du tableau « Rapprochés », sur l'état VALIDÉ : un groupe (2 articles validés ou plus) ou un article « Sans équivalent » (A75 ; identifiant `seul` gardé). */
export const TAILLES_ASSOCIATION = [{ id: 'groupe', libelle: 'Article interne' }, { id: 'seul', libelle: 'Sans équivalent' }]
/** Nombre de filtres actifs de la fenêtre « Filtres » (la recherche a son propre champ). Un critère absent (ancienne forme) compte pour rien. A75 : les classes « Poids € » ne comptent pas (leur liste est dans la barre). */
export const nombreFiltresArticles = (c) => etatsConnus(c.etats).length + (c.fournisseurs?.length ?? 0) + (plein(c.article) ? 1 : 0)
  + [c.prixDe, c.prixA, c.acheteDe, c.acheteA].filter((v) => montantSaisi(v) !== null).length + (c.tailles?.length ?? 0)
/** Vrai quand `valeur` est dans les bornes saisies (comprises) ; une valeur absente ne passe pas une borne posée. */
function dansBornes(valeur, deSaisi, aSaisi) {
  const de = montantSaisi(deSaisi), a = montantSaisi(aSaisi)
  if (de === null && a === null) return true
  if (valeur === null || valeur === undefined || !Number.isFinite(valeur)) return false
  return (de === null || valeur >= de) && (a === null || valeur <= a)
}
/** Vrai quand `prix` est dans les bornes « Prix » saisies. */
const prixDansBornes = (prix, c) => dansBornes(prix, c.prixDe, c.prixA)
/** A75 : montant acheté dans les bornes « Acheté » (poids indisponible : ne passe pas une borne posée). */
const acheteDansBornes = (achete, c) => dansBornes(achete, c.acheteDe, c.acheteA)
const bornesAchete = (c) => montantSaisi(c.acheteDe) !== null || montantSaisi(c.acheteA) !== null
/** A75 : classe « Poids € » cochée ? Rien de coché = tout passe ; poids indisponible = tout passe (la liste est alors grisée). */
const passeClasse = (x, c) => !(c.poids?.length) || !x.poids || c.poids.includes(x.poids.classe)
/** Colonne du tableau affiché → vrai quand un filtre est posé sur elle (l'entonnoir de l'en-tête est alors en couleur). `parAssociation` : tableau « Rapprochés ». */
export function colonneFiltreeArticle(c, colonne, parAssociation = false) {
  switch (colonne) {
    case 'article': return plein(c.article)
    case 'fournisseur': return (c.fournisseurs?.length ?? 0) > 0
    case 'prix': return montantSaisi(c.prixDe) !== null || montantSaisi(c.prixA) !== null
    case 'achete': return bornesAchete(c)
    case 'poids': return (c.poids?.length ?? 0) > 0
    case 'rapprochement': return parAssociation ? (c.tailles?.length ?? 0) > 0 : etatsConnus(c.etats).length > 0
    default: return false
  }
}
/** Clic sur l'en-tête d'une colonne : le même critère inverse le sens ; un autre critère prend son sens de départ. */
export function triApresClicColonneArticle(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' }
  return { critere, sens: CRITERES_TRI_ARTICLES.find((c) => c.id === critere)?.sens ?? 'asc' }
}

/** Filtres combinés (« ou » dans un groupe, « et » entre groupes ; rien de coché = tout) et recherche sans accents ni casse, mot par mot. Un espace au début de la saisie force le premier mot à commencer un mot du texte, un espace à la fin force le dernier mot à finir un mot du texte (les deux = mot entier) ; la ponctuation sépare les mots. */
export function filtrerArticles(liste, criteres) {
  const c = criteresPropres(criteres)
  const mots = normaliser(c.recherche).split(/\s+/).filter(Boolean)
  const debut = /^\s/.test(c.recherche) && mots.length > 0
  const fin = /\s$/.test(c.recherche) && mots.length > 0
  const bornes = debut || fin
  const article = normaliser(c.article)
  return liste.filter((x) => {
    if (c.etats?.length && !c.etats.includes(x.etat)) return false
    if (c.fournisseurs?.length && !c.fournisseurs.includes(x.fournisseur)) return false
    // A39 : colonne « Article du fournisseur » (désignation, référence, unité) et colonne « Dernier prix HT ».
    if (article && !normaliser(`${x.article.designation} ${x.article.nom_court ?? ''} ${x.article.reference ?? ''} ${x.article.unite ?? ''}`).includes(article)) return false
    if (!prixDansBornes(x.stats.dernierPrix, c)) return false
    // A75 : classes « Poids € » et colonne « Acheté (12 mois) ».
    if (!passeClasse(x, c)) return false
    if (bornesAchete(c) && !acheteDansBornes(x.poids?.achete ?? null, c)) return false
    if (!mots.length) return true
    const texte = normaliser(`${x.fournisseur} ${x.article.fournisseurs?.nom_court ?? ''} ${x.article.designation} ${x.article.nom_court ?? ''} ${x.article.reference ?? ''} ${x.article.unite ?? ''} ${x.reference?.nom ?? ''}`)
    if (!bornes) return mots.every((m) => texte.includes(m))
    const mn = ` ${normaliserNom(texte)} `
    return mots.every((m, i) => {
      const n = normaliserNom(m)
      if (!n) return true
      return mn.includes(`${debut && i === 0 ? ' ' : ''}${n}${fin && i === mots.length - 1 ? ' ' : ''}`)
    })
  })
}
export const fournisseursDe = (liste) =>
  [...new Set(liste.map((x) => x.fournisseur))].sort((a, b) => normaliser(a).localeCompare(normaliser(b), 'fr'))

/** Pastilles des filtres actifs. `parAssociation` : tableau « Rapprochés » (la pastille « Groupe / Sans équivalent » n'existe que là, comme sa colonne). A75 : pas de pastille pour les classes « Poids € ». */
export function pastillesArticles(c, parAssociation = false) {
  const prix = (v) => eurosPrix(montantSaisi(v))
  return [
    ...etatsConnus(c.etats).map((e) => ({ cle: 'etats', valeur: e, libelle: libelleEtatFiltre(e) })),
    ...(c.fournisseurs ?? []).map((f) => ({ cle: 'fournisseurs', valeur: f, libelle: f })),
    ...(plein(c.article) ? [{ cle: 'article', valeur: c.article, libelle: `${parAssociation ? 'Article interne' : 'Article fournisseur'} contient « ${c.article.trim()} »` }] : []),
    ...(montantSaisi(c.prixDe) !== null ? [{ cle: 'prixDe', valeur: c.prixDe, libelle: `Prix à partir de ${prix(c.prixDe)}` }] : []),
    ...(montantSaisi(c.prixA) !== null ? [{ cle: 'prixA', valeur: c.prixA, libelle: `Prix jusqu’à ${prix(c.prixA)}` }] : []),
    ...(montantSaisi(c.acheteDe) !== null ? [{ cle: 'acheteDe', valeur: c.acheteDe, libelle: `Acheté à partir de ${prix(c.acheteDe)}` }] : []),
    ...(montantSaisi(c.acheteA) !== null ? [{ cle: 'acheteA', valeur: c.acheteA, libelle: `Acheté jusqu’à ${prix(c.acheteA)}` }] : []),
    ...(parAssociation ? (c.tailles ?? []).map((t) => ({ cle: 'tailles', valeur: t, libelle: `Rapprochement : ${TAILLES_ASSOCIATION.find((x) => x.id === t)?.libelle ?? t}` })) : []),
  ]
}
export function retirerPastille(c, p) {
  switch (p.cle) {
    case 'etats': return { ...c, etats: c.etats.filter((e) => e !== p.valeur) }
    case 'tailles': return { ...c, tailles: (c.tailles ?? []).filter((t) => t !== p.valeur) }
    case 'article': case 'prixDe': case 'prixA': case 'acheteDe': case 'acheteA': return { ...c, [p.cle]: '' }
    default: return { ...c, fournisseurs: c.fournisseurs.filter((f) => f !== p.valeur) }
  }
}

export const CRITERES_TRI_ARTICLES = [
  { id: 'fournisseur', libelle: 'Fournisseur', sens: 'asc' },
  { id: 'designation', libelle: 'Désignation', sens: 'asc' },
  { id: 'lignes', libelle: 'Nombre de lignes', sens: 'desc' },
  { id: 'prix', libelle: 'Dernier prix', sens: 'desc' },
  // A75 : montant acheté sur la période de l'espace (« Poids € », plan C8 : 12 ou 24 mois) ; tri de départ quand le poids se lit.
  { id: 'achete', get libelle() { return libelleAchete() }, sens: 'desc' },
  // Colonne « Poids » : critère de colonne seulement ; « Fort » d'abord.
  { id: 'poids', libelle: 'Poids', sens: 'asc', menu: false },
  // Colonne « Surcoût sur un an » : du plus grand au plus petit d'abord, les valeurs absentes toujours en dernier (surcout-liste.js).
  { id: 'surcout', libelle: 'Surcoût sur un an', sens: 'desc' },
  // A39 : critère de colonne seulement (« Rapprochement »), absent du menu « Trier par » sauf quand il est le critère courant.
  { id: 'etat', libelle: 'Rapprochement', sens: 'asc', menu: false },
]
/** Liste unique de tous les articles (décision du 24/11/2026) : plus de tri « État » dans le menu ; l'ordre de départ est alphabétique. Le critère 'etat' reste accepté par trierArticles (tests). */
export const TRI_ARTICLES_DEFAUT = { critere: 'designation', sens: 'asc' }
/** A75 (décision de Jérôme du 30/11) : tri de départ quand le « Poids € » se lit : ce qu'on achète le plus en premier. */
export const TRI_ARTICLES_ACHETE = { critere: 'achete', sens: 'desc' }
const RANG_ETAT = { valide: 0, a_rapprocher: 1, suggere: 2 }

/** Tri. Par défaut « Validé » (demande du 23/11/2026 : voir d'abord ce qui est déjà rapproché) puis « À rapprocher » puis « Suggéré » ; à égalité : fournisseur puis désignation. Un prix absent est toujours en dernier. */
export function trierArticles(liste, tri, valeurSurcout = () => null) {
  const s = tri.sens === 'asc' ? 1 : -1
  const texte = (a, b) => normaliser(a).localeCompare(normaliser(b), 'fr')
  // 062 : le tri d'une liste suit ce qu'on VOIT (nom court sinon vrai nom) ; les lettres A, B, C ne sont pas triées ici (elles restent classées sur le vrai nom, achatscommun/lettres.js).
  const four = (x) => x.fournisseurAffiche ?? x.fournisseur, desi = (x) => x.designationAffichee ?? x.article.designation
  const departage = (a, b) => texte(four(a), four(b)) || texte(desi(a), desi(b)) || a.article.id.localeCompare(b.article.id)
  return [...liste].sort((a, b) => {
    switch (tri.critere) {
      case 'etat': return s * (RANG_ETAT[a.etat] - RANG_ETAT[b.etat]) || departage(a, b)
      case 'fournisseur': return s * texte(four(a), four(b)) || texte(desi(a), desi(b))
      case 'designation': return s * texte(desi(a), desi(b)) || texte(four(a), four(b))
      case 'lignes': return s * (a.stats.nbLignes - b.stats.nbLignes) || departage(a, b)
      // A75 : à égalité, désignation puis fournisseur puis identifiant.
      case 'achete': return s * (acheteDe(a) - acheteDe(b)) || texte(desi(a), desi(b)) || texte(four(a), four(b)) || a.article.id.localeCompare(b.article.id)
      case 'poids': { // un poids pas lu est toujours en dernier ; à classe égale, ce qu'on achète le plus d'abord
        const ra = rangPoids(a.poids?.classe), rb = rangPoids(b.poids?.classe)
        if (ra === null || rb === null) return ra === rb ? departage(a, b) : ra === null ? 1 : -1
        return s * (ra - rb) || acheteDe(b) - acheteDe(a) || departage(a, b)
      }
      case 'surcout': { // un surcoût absent (pas lu, pas groupé, pas de chiffre) est toujours en dernier, dans les deux sens
        const va = valeurSurcout(a), vb = valeurSurcout(b)
        if (va === null && vb === null) return departage(a, b)
        if (va === null) return 1
        if (vb === null) return -1
        return s * (va - vb) || departage(a, b)
      }
      case 'prix': {
        const pa = a.stats.dernierPrix, pb = b.stats.dernierPrix
        if (pa === null && pb === null) return departage(a, b)
        if (pa === null) return 1
        if (pb === null) return -1
        return s * (pa - pb) || departage(a, b)
      }
    }
  })
}

/** Compteur sous le titre : « 233 articles · 71 à rapprocher · 122 suggestions IA à valider · 40 rapprochés » : les nombres viennent de la liste et s'additionnent (A57 : plus de « refusés »). */
export function texteCompteur(liste) {
  const n = liste.length
  const k = (e) => liste.filter((x) => x.etat === e).length
  const reste = k('a_rapprocher'), suggeres = k('suggere'), rapproches = k('valide')
  return `${n} article${n > 1 ? 's' : ''} · ${reste} à rapprocher${suggeres > 0 ? ` · ${suggeres} suggestion${suggeres > 1 ? 's' : ''} IA à valider` : ''}${rapproches > 0 ? ` · ${rapproches} rapproché${rapproches > 1 ? 's' : ''}` : ''}`
}
/** Liste filtrée vide : la phrase habituelle (A57 : plus de « Aucune suggestion refusée »). */
export const texteAucunResultat = () => 'Aucun article ne correspond à ta recherche ou à tes filtres.'

// ------------------------------------------------------------------ vue « une ligne par association » (filtre « Rapprochés » seul, 24/11/2026)

/** La liste devient « une ligne par association » seulement si le filtre État vaut EXACTEMENT « Rapprochés » ; tout autre filtre garde une ligne par article. */
export const vueAssociationsActive = (c) => { const e = etatsConnus(c.etats); return e.length === 1 && e[0] === 'valide' }

/** Une association (un article interne) et tous les articles de fournisseurs qui y sont rapprochés (mêmes membres que la fenêtre « Association »). */

/** Regroupe des articles par article interne (même `article_reference_id`). Les membres sont ceux de `liste` qui ont un rapprochement et une référence connue. */
export function regrouperParAssociation(liste) {
  const parReference = new Map()
  for (const x of liste) {
    if (!x.rapprochement || !x.reference) continue
    const g = parReference.get(x.reference.id)
    if (g) g.push(x); else parReference.set(x.reference.id, [x])
  }
  return [...parReference.entries()].map(([referenceId, articles]) => {
    const prix = articles.map((x) => prixRamene(x.stats.dernierPrix, x.rapprochement?.coefficient ?? null)).filter((p) => p !== null)
    return {
      referenceId,
      nom: (articles[0].reference).nom,
      references: [...new Set(articles.map((x) => x.article.reference?.trim() ?? '').filter(Boolean))],
      fournisseurs: [...new Set(articles.map((x) => x.fournisseur))].sort((a, b) => normaliser(a).localeCompare(normaliser(b), 'fr')),
      prixMin: prix.length ? Math.min(...prix) : null,
      prixMax: prix.length ? Math.max(...prix) : null,
      nb: articles.length,
      articles,
    }
  })
}

/**
 * Lignes de la vue « une ligne par association » : une association s'affiche si AU MOINS UN de ses articles passe la recherche et les filtres
 * (`filtrerArticles`, qui garde seulement les articles « Rapprochés ») ; la ligne montre ensuite TOUS ses articles. Triée par le même menu que la liste.
 */
export function lignesAssociations(liste, c, tri, valeurSurcout = () => null) {
  // A39 : « article » et « prix » portent ici sur les colonnes de CE tableau (nom de l'article interne, prix ramenés) : ils sont appliqués après le regroupement.
  const retenues = new Set(filtrerArticles(liste, { ...c, article: '', prixDe: '', prixA: '', acheteDe: '', acheteA: '' }).filter((x) => x.etat === 'valide' && x.reference).map((x) => (x.reference).id))
  // A58 : une ligne de la vue « Rapprochés » ne compte que les articles VALIDÉS (une suggestion en attente ne change ni « Groupe · N » ni les prix).
  const membres = liste.filter((x) => x.etat === 'valide' && x.reference && retenues.has(x.reference.id))
  // A75 : suggestions en attente par article interne, comptées dans TOUTE la liste (2e pastille « ✨ N suggestions »).
  const suggeres = new Map()
  for (const x of liste) if (x.etat === 'suggere' && x.reference) suggeres.set(x.reference.id, (suggeres.get(x.reference.id) ?? 0) + 1)
  const s = tri.sens === 'asc' ? 1 : -1
  const texte = (a, b) => normaliser(a).localeCompare(normaliser(b), 'fr')
  const departage = (a, b) => texte(a.nom, b.nom) || a.referenceId.localeCompare(b.referenceId)
  const lignes = (l) => l.articles.reduce((n, x) => n + x.stats.nbLignes, 0)
  const article = normaliser(c.article)
  const tailles = c.tailles ?? []
  const garder = (l) => {
    if (article && !normaliser(`${l.nom} ${l.references.join(' ')}`).includes(article)) return false
    if ((montantSaisi(c.prixDe) !== null || montantSaisi(c.prixA) !== null)
      && !l.articles.some((x) => prixDansBornes(prixRamene(x.stats.dernierPrix, x.rapprochement?.coefficient ?? null), c))) return false
    if (tailles.length && !tailles.includes(l.nb > 1 ? 'groupe' : 'seul')) return false
    if (bornesAchete(c) && !acheteDansBornes(l.achete, c)) return false
    return true
  }
  const acheteLigne = (l) => (Number.isFinite(l.achete) ? l.achete : 0)
  return regrouperParAssociation(membres).map((l) => ({ ...l, ...poidsAssociation(l.articles), nbSuggeres: suggeres.get(l.referenceId) ?? 0, valideSeul: true })).filter(garder).sort((a, b) => {
    switch (tri.critere) {
      case 'etat': return s * (a.nb - b.nb) || departage(a, b)
      case 'achete': return s * (acheteLigne(a) - acheteLigne(b)) || departage(a, b)
      case 'fournisseur': return s * texte(a.fournisseurs[0] ?? '', b.fournisseurs[0] ?? '') || departage(a, b)
      case 'lignes': return s * (lignes(a) - lignes(b)) || departage(a, b)
      case 'surcout': {
        const va = valeurSurcout(a), vb = valeurSurcout(b)
        if (va === null && vb === null) return departage(a, b)
        if (va === null) return 1
        if (vb === null) return -1
        return s * (va - vb) || departage(a, b)
      }
      case 'prix': {
        if (a.prixMin === null && b.prixMin === null) return departage(a, b)
        if (a.prixMin === null) return 1
        if (b.prixMin === null) return -1
        return s * (a.prixMin - b.prixMin) || departage(a, b)
      }
      default: return s * texte(a.nom, b.nom) || a.referenceId.localeCompare(b.referenceId)
    }
  })
}

/**
 * A75 : poids d'une ligne « Rapprochés » : `achete` = somme des articles VALIDÉS (A58), `classe` = la meilleure classe de ces articles (A avant B avant C) ;
 * poids indisponible : { achete: null, classe: null }. Pas de nombre de factures (on n'additionne pas des factures).
 */
export function poidsAssociation(articles) {
  if (!articles.length || articles.some((x) => !x.poids)) return { achete: null, classe: null }
  return {
    achete: articles.reduce((n, x) => n + (Number.isFinite(x.poids.achete) ? x.poids.achete : 0), 0),
    classe: articles.map((x) => x.poids.classe).sort()[0] ?? 'C',
  }
}
/** A75 : cellule « Acheté (12 mois) » d'une ligne « Rapprochés » : « 1 234,56 € », « — » si indisponible. */
export const texteAcheteAssociation = (l) => (Number.isFinite(l?.achete) ? euros(l.achete) : '—')

/** Colonne « Prix HT » : « 8,10 € – 8,74 € » (du moins cher au plus cher), un seul montant si les prix sont égaux, « — » sans prix. */
export function textePrixAssociation(l) {
  if (l.prixMin === null || l.prixMax === null) return '—'
  const bas = eurosPrix(l.prixMin), haut = eurosPrix(l.prixMax)
  return bas === haut ? bas : `${bas} – ${haut}`
}
/** Sous le nom : « réf. M031 · BAR » (rien si aucun article n'a de référence). */
export const texteReferencesAssociation = (l) => (l.references.length ? `réf. ${l.references.join(' · ')}` : '')
/** 1re pastille de la ligne : verte « Groupe · N » ; grise « Sans équivalent » quand l'association n'a qu'un article validé (A43 a : un groupe, c'est 2 articles au moins ; A75 : « Seul » renommé). */
export const textePastilleAssociation = (l) => (l.nb > 1 ? `Article interne · ${l.nb}` : 'Sans équivalent')
export const badgePastilleAssociation = (l) => (l.nb > 1 ? 'badge-succes' : 'badge-seul')

// ------------------------------------------------------------------ vue groupée (filtre « Suggéré par l’IA » seul)
// Décision du 23/11/2026 : comparer les prix de plusieurs fournisseurs pour une même référence.
// Écart à la base commune (le tableau devient des cartes sur ce filtre) : voir docs/ecart-vue-groupee-articles.md.

/** La vue en cartes de groupe ne s'affiche que si le filtre État vaut SEULEMENT « Suggéré par l’IA ». */
export const vueGroupeeActive = (c) => { const e = etatsConnus(c.etats); return e.length === 1 && e[0] === 'suggere' } // A57 : un ancien « refusee » ne compte pas

/** Un groupe : notre article de référence et les articles de fournisseurs (suggestions non validées) qui pointent vers lui. */

/** Une ligne peut entrer dans un groupe : suggestion non validée dont la référence est connue. */
export const estGroupable = (x, etat) => x.etat === etat && !!x.rapprochement && !!x.reference
export const estSuggestionGroupable = (x) => estGroupable(x, 'suggere')

/** Cartes des rapprochements VALIDÉS (demande du 23/11/2026) : quand le filtre État est vide ou contient « Validé », au-dessus du tableau. */
export const vueValidesActive = (c) => c.etats.length === 0 || c.etats.includes('valide')

/**
 * Regroupe les suggestions par article de référence (même `article_reference_id` = même groupe).
 * Un groupe a au moins DEUX lignes ; une ligne seule pour sa référence (ou qui n'est pas une suggestion) va dans `seuls`.
 * Groupes triés par nom de référence (sans accents ni casse, puis identifiant : ordre stable) ; dans un groupe et dans `seuls`, l'ordre reçu est gardé.
 */
export function grouperSuggestions(liste, etat = 'suggere') {
  const parReference = new Map()
  for (const x of liste) {
    if (!estGroupable(x, etat)) continue
    const ref = x.reference
    const g = parReference.get(ref.id)
    if (g) g.lignes.push(x); else parReference.set(ref.id, { reference: ref, lignes: [x] })
  }
  const groupes = [...parReference.values()].filter((g) => g.lignes.length > 1)
    .sort((a, b) => normaliser(a.reference.nom).localeCompare(normaliser(b.reference.nom), 'fr') || a.reference.id.localeCompare(b.reference.id))
  const groupees = new Set(groupes.flatMap((g) => g.lignes.map((x) => x.article.id)))
  return { groupes, seuls: liste.filter((x) => !groupees.has(x.article.id)) }
}

/** Arrondi au centime (affichage seulement : aucune comparaison ne se fait sur un prix arrondi). */
export const arrondirCentime = (n) => Math.round(n * 100) / 100
export const pourcentFr = (n) => `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n)} %`
/** Décimales d'affichage d'un prix : 2 (décision de Jérôme du 30/11/2026, mêmes prix dans tous les écrans Achats ; avant : jusqu'à 4 sous 1 €).
 * Seuls un prix non nul sous le demi-centime (il s'écrirait « 0,00 € ») et un écart dans ce cas (eurosEcart) gardent 4 décimales. */
export const decimalesPrix = (n) => (n !== null && Number.isFinite(n) && n !== 0 && Math.abs(n) < 0.005 ? 4 : 2)
/** Prix en euros avec au plus `decimales` décimales (toujours au moins 2). On n'arrondit QU'ICI, à l'affichage. */
export const eurosPrix = (n, decimales = decimalesPrix(n)) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: decimales })
/** Écart en euros : mêmes décimales que les prix du groupe ; un écart qui s'écrirait « 0,00 € » est écrit avec 4 décimales. */
const eurosEcart = (e, decimales) => eurosPrix(e, decimales === 2 && e < 0.005 ? 4 : decimales)
/** En dessous de cet écart (en %), deux prix sont dits égaux : il s'écrirait « 0,0 % ». Sert aussi à ignorer les poussières de calcul (96 × 0,02). */
export const SEUIL_EGALITE_POURCENT = 0.05

/**
 * Compare des prix ramenés (calculés, jamais inventés), SANS les arrondir : l'écart en % se calcule sur les vrais prix (0,0149 et 0,0151 : 1,3 %, pas 100 %).
 * Il faut au moins DEUX prix comparables pour désigner un moins cher. Un prix absent, nul ou négatif reste hors comparaison.
 */
export function comparerPrix(prixRamenes) {
  const prix = prixRamenes.map((p) => (p === null || p === undefined || !Number.isFinite(p) ? null : p))
  const comparable = (p) => p !== null && p > 0
  const hors = (p) => ({ prix: p, aVerifier: p !== null && p <= 0, moinsCher: false, ecartEuros: null, ecartPourcent: null })
  const connus = prix.filter(comparable)
  const min = connus.length ? Math.min(...connus) : null, max = connus.length ? Math.max(...connus) : null
  const decimales = decimalesPrix(min)
  if (connus.length < 2 || min === null || max === null) return { lignes: prix.map(hors), nbCompares: connus.length, min, max, tousEgaux: false, decimales }
  const pourcent = (p) => ((p - min) / min) * 100
  return {
    nbCompares: connus.length, min, max, decimales, tousEgaux: pourcent(max) < SEUIL_EGALITE_POURCENT,
    lignes: prix.map((p) => {
      if (!comparable(p)) return hors(p)
      const egal = pourcent(p) < SEUIL_EGALITE_POURCENT
      return { prix: p, aVerifier: false, moinsCher: egal, ecartEuros: egal ? 0 : p - min, ecartPourcent: egal ? 0 : pourcent(p) }
    }),
  }
}

/** Pastille d'écart d'une ligne : « Le moins cher », « + 0,41 € (+ 4,0 %) », ou rien (ligne non comparée). `decimales` : celles de la comparaison. */
export function texteEcart(l, decimales = 2) {
  if (l.ecartEuros === null) return null
  if (l.moinsCher) return 'Le moins cher'
  return `+ ${eurosEcart(l.ecartEuros, decimales)}${l.ecartPourcent === null ? '' : ` (+ ${pourcentFr(l.ecartPourcent)})`}`
}
export const TEXTE_PRIX_A_VERIFIER = 'prix à vérifier : pas comparé'

/** Nom d'une ligne dans une phrase : « Fournisseur (réf. X) ». */
export const nomLigneGroupe = (x) => x.fournisseur + (x.article.reference ? ` (réf. ${x.article.reference})` : '')

/** Morceau de phrase ; `fort` = à mettre en valeur (gras) à l'écran. */

export const texteMorceaux = (m) => m.map((x) => x.t).join('')

/** Phrase de comparaison d'un groupe (`noms[i]` et `c.lignes[i]` vont ensemble). Dit aussi quand rien ne peut être comparé. */
export function phraseComparaison(noms, c, uniteReference) {
  const par = parUnite(uniteReference) ? ` ${parUnite(uniteReference)}` : ''
  const sansPrix = c.lignes.filter((l) => l.prix === null).length
  const aVerifier = c.lignes.filter((l) => l.aVerifier).length
  const queue = []
  if (sansPrix > 0 && c.nbCompares > 0) queue.push({ t: ` ${sansPrix} ligne${sansPrix > 1 ? 's' : ''} sans prix connu : pas de comparaison pour ${sansPrix > 1 ? 'elles' : 'elle'}.` })
  if (aVerifier > 0) queue.push({ t: ` ${aVerifier} ligne${aVerifier > 1 ? 's' : ''} avec un prix à vérifier (zéro ou négatif) : pas de comparaison pour ${aVerifier > 1 ? 'elles' : 'elle'}.` })
  if (c.nbCompares === 0 || c.min === null || c.max === null) {
    return aVerifier > 0 ? [{ t: 'Aucun prix comparable pour l’instant : rien à comparer.' }, ...queue] : [{ t: 'Aucun prix connu pour l’instant (aucune ligne de facture acceptée) : rien à comparer.' }]
  }
  const prix = (n) => eurosPrix(n, c.decimales)
  if (c.nbCompares === 1) return [{ t: 'Un seul prix connu : ' }, { t: prix(c.min), fort: true }, { t: `${par}. Rien à comparer pour l’instant.` }, ...queue]
  if (c.tousEgaux) return [{ t: 'Même prix ramené partout : ' }, { t: prix(c.min), fort: true }, { t: `${par}.` }, ...queue]
  const gagnants = noms.filter((_, i) => c.lignes[i]?.moinsCher)
  const ecart = c.max - c.min
  return [
    { t: gagnants.length > 1 ? 'Les moins chers : ' : 'Le moins cher : ' }, { t: gagnants.join(' et '), fort: true }, { t: ', à ' }, { t: prix(c.min), fort: true },
    { t: `${par}. Écart avec le plus cher : ` }, { t: eurosEcart(ecart, c.decimales), fort: true }, { t: ` (${pourcentFr((ecart / c.min) * 100)}).` }, ...queue,
]
}

/** Prix ramené d'une ligne avec SON coefficient (chaque ligne garde le sien). */
export const prixRameneLigne = (x) => prixRamene(x.stats.dernierPrix, x.rapprochement ? x.rapprochement.coefficient : null)
export const comparerGroupe = (g) => comparerPrix(g.lignes.map(prixRameneLigne))
/** Calcul écrit d'une ligne : « 96,00 € / couronne × 0,02 » ; null si le prix n'est pas connu. */
export function texteCalculLigne(x) {
  if (x.stats.dernierPrix === null || !x.rapprochement) return null
  return `${eurosPrix(x.stats.dernierPrix)}${x.article.unite?.trim() ? ` / ${x.article.unite.trim()}` : ''} × ${coefficientFr(x.rapprochement.coefficient)}`
}
/** Texte sous le nom de la référence d'une carte. */
export const texteTeteGroupe = (g) => `unité de référence : ${g.reference.unite_reference} · ${g.lignes.length} articles fournisseurs`
/** Texte sous le nom d'un groupe VALIDÉ : « 2 fournisseurs », ou « 1 fournisseur · 2 articles » quand un seul fournisseur est dans le groupe. */
export function texteFournisseursGroupe(g) {
  const nf = new Set(g.lignes.map((x) => x.fournisseur)).size
  const f = `${nf} fournisseur${nf > 1 ? 's' : ''}`
  return nf === g.lignes.length ? f : `${f} · ${g.lignes.length} articles`
}
/** Phrase au-dessus des cartes de groupes validés : « 1 groupe déjà rapproché, 2 articles. » */
export function texteCompteurValides(v) {
  const dans = v.groupes.reduce((s, g) => s + g.lignes.length, 0)
  return `${v.groupes.length} article${v.groupes.length > 1 ? 's' : ''} interne${v.groupes.length > 1 ? 's' : ''} déjà rapproché${v.groupes.length > 1 ? 's' : ''}, ${dans} articles fournisseurs.`
}
/** Phrase sous la barre quand la vue groupée est affichée : « 9 suggestions affichées, dont 7 dans 3 groupes. » */
export function texteCompteurGroupes(v) {
  const dans = v.groupes.reduce((s, g) => s + g.lignes.length, 0)
  const n = dans + v.seuls.length
  const tete = `${n} suggestion${n > 1 ? 's' : ''} affichée${n > 1 ? 's' : ''}`
  return v.groupes.length === 0 ? `${tete}.` : `${tete}, dont ${dans} dans ${v.groupes.length} article${v.groupes.length > 1 ? 's' : ''} interne${v.groupes.length > 1 ? 's' : ''}.`
}
export const TEXTE_AIDE_GROUPES = 'Une suggestion de l’IA est toujours un article interne qui réunit au moins deux articles fournisseurs qui sont le même produit : tu compares leurs prix, puis tu valides ou tu refuses l’article interne en une fois. Un article fournisseur qui resterait seul n’est pas suggéré.'
/** Titre de la liste qui suit les cartes : suggestions dont les autres articles sont déjà validés (ou masqués par la recherche ou un filtre). */
export const TITRE_SUGGESTIONS_SANS_CARTE = 'Suggestions qui rejoignent un article interne déjà validé'

// ---- fenêtre « Valider le groupe »

/** Ce que la personne a saisi pour une ligne : gardée dans le groupe ou sortie, et le texte du coefficient. */

export const saisiesInitiales = (lignes) =>
  Object.fromEntries(lignes.map((x) => [x.article.id, { garde: true, coefficient: x.rapprochement ? coefficientFr(x.rapprochement.coefficient) : '' }]))

export const TEXTE_LIGNE_SORTIE = 'Sortie de l’article interne : cette ligne ne sera pas validée. Elle reste « Suggéré par l’IA », seule, et tu la vérifieras à part.'
export const TEXTE_LIGNE_CHANGEE = 'Cette ligne a changé entre-temps (elle n’est plus une suggestion pour cet article) : elle n’est pas touchée.'

/**
 * État de la fenêtre « Valider le groupe », recalculé à chaque frappe : coefficient vérifié comme dans la fenêtre « Rapprocher » (verifierCoefficient),
 * prix ramené par ligne, comparaison entre les lignes GARDÉES seulement. `referenceId` : la référence du groupe ; `validees` : lignes déjà validées ici.
 */
export function etatFenetreGroupe(lignes, saisies, referenceId, validees = []) {
  const brut = lignes.map((x) => {
    const id = x.article.id
    const validee = validees.includes(id)
    const changee = !validee && !(estSuggestionGroupable(x) && x.rapprochement?.article_reference_id === referenceId)
    const s = saisies[id] ?? { garde: true, coefficient: '' }
    const garde = s.garde && !validee && !changee
    const v = verifierCoefficient(s.coefficient)
    const coefficient = v.valeur ?? null
    return { id, garde, changee, validee, coefficient, erreur: garde ? v.erreur ?? null : null, prixRamene: prixRamene(x.stats.dernierPrix, coefficient) }
  })
  const gardees = brut.filter((l) => l.garde)
  const comparaison = comparerPrix(gardees.map((l) => l.prixRamene))
  const lignesEtat = brut.map((l) => ({ ...l, compare: l.garde ? comparaison.lignes[gardees.indexOf(l)] : null }))
  const n = gardees.length
  return {
    lignes: lignesEtat, comparaison,
    aValider: gardees.filter((l) => l.coefficient !== null && !l.erreur).map((l) => ({ id: l.id, coefficient: l.coefficient })),
    bloque: n === 0 || gardees.some((l) => !!l.erreur),
    libelleBouton: n > 1 ? `Valider les ${n} lignes` : n === 1 ? 'Valider la ligne' : 'Valider',
  }
}
/** Résumé sous les lignes de la fenêtre. */
export function phraseResumeFenetre(noms, e, uniteReference) {
  const gardees = e.lignes.map((l, i) => ({ l, nom: noms[i] })).filter((x) => x.l.garde)
  if (gardees.length === 0) return [{ t: 'Aucune ligne gardée : rien ne sera validé.' }]
  if (gardees.some((x) => !!x.l.erreur)) return [{ t: 'Corrige le coefficient signalé pour voir la comparaison.' }]
  if (gardees.length === 1) {
    const p = gardees[0].l.prixRamene
    return p === null ? [{ t: 'Une seule ligne gardée : rien à comparer.' }]
      : [{ t: 'Une seule ligne gardée : ' }, { t: eurosPrix(p), fort: true }, { t: ` HT${parUnite(uniteReference) ? ` ${parUnite(uniteReference)}` : ''}.` }]
  }
  return phraseComparaison(gardees.map((x) => x.nom), e.comparaison, uniteReference)
}

// ---- le groupe a-t-il changé pendant que la personne le regardait ? (un collègue ou l'IA a pu modifier une ligne)
// Le serveur remplace un rapprochement existant sans prévenir (valider_rapprochement) : c'est donc l'appli qui relit la liste
// à l'ouverture de la fenêtre et juste avant l'envoi, et qui n'envoie RIEN si une ligne n'est plus celle que la personne a vue.

/** Ce que la personne a vu d'une ligne : est-ce une suggestion de l'IA non validée, vers quelle référence, avec quel coefficient. */

export const signatureLigne = (x) => ({
  suggestion: estSuggestionGroupable(x), referenceId: x.rapprochement?.article_reference_id ?? null,
  coefficient: x.rapprochement ? Number(x.rapprochement.coefficient) : null, designation: x.article.designation,
})
export const signaturesGroupe = (lignes) => Object.fromEntries(lignes.map((x) => [x.article.id, signatureLigne(x)]))

/**
 * Compare ce que la personne a vu (`vues`) à la liste qui vient d'être relue (`fraiches`), pour les lignes `ids` qu'elle veut envoyer.
 * Une ligne est « modifiée » si elle a disparu, n'est plus une suggestion de l'IA (validée ou refusée entre-temps),
 * pointe vers une autre référence, ou a un autre coefficient. Une ligne jamais vue est modifiée aussi (on n'envoie pas à l'aveugle).
 */
export function lignesModifiees(ids, vues, fraiches) {
  const parId = new Map(fraiches.map((x) => [x.article.id, x]))
  const res = []
  for (const id of ids) {
    const vue = vues[id], x = parId.get(id)
    const designation = x?.article.designation ?? vue?.designation ?? 'Une ligne'
    if (!x) { res.push({ id, designation, raison: 'disparue' }); continue }
    const s = signatureLigne(x)
    if (!s.suggestion || !vue || !vue.suggestion) res.push({ id, designation, raison: 'plus_suggestion' })
    else if (s.referenceId !== vue.referenceId) res.push({ id, designation, raison: 'reference' })
    else if (s.coefficient !== vue.coefficient) res.push({ id, designation, raison: 'coefficient', coefficientAvant: vue.coefficient, coefficientApres: s.coefficient })
  }
  return res
}
/** Décision avant l'envoi d'un groupe : si UNE ligne a été modifiée entre-temps, on n'envoie rien (la personne relit d'abord). */
export function deciderEnvoiGroupe(aEnvoyer, vues, fraiches) {
  const modifiees = lignesModifiees(aEnvoyer.map((l) => l.id), vues, fraiches)
  return { envoyer: modifiees.length > 0 ? [] : aEnvoyer, modifiees }
}
const RAISON_MODIFICATION = (m) => {
  switch (m.raison) {
    case 'disparue': return 'elle n’est plus dans la liste'
    case 'plus_suggestion': return 'elle n’est plus une suggestion de l’IA'
    case 'reference': return 'elle pointe vers un autre article interne'
    case 'coefficient': return `son coefficient est passé de ${m.coefficientAvant === null || m.coefficientAvant === undefined ? '—' : coefficientFr(m.coefficientAvant)} à ${m.coefficientApres === null || m.coefficientApres === undefined ? '—' : coefficientFr(m.coefficientApres)}`
  }
}
/** Message quand rien n'est envoyé parce que le groupe a changé. `action` : ce que la personne voulait faire. */
export function messageLignesModifiees(m, action) {
  if (m.length === 0) return null
  const detail = m.map((x) => `« ${x.designation} » a été modifiée par quelqu’un d’autre (${RAISON_MODIFICATION(x)})`).join(' ; ')
  return `${detail} : ${m.length > 1 ? 'relis-les' : 'relis-la'} avant de ${action}. Rien n’a été ${action === 'valider' ? 'validé' : 'refusé'}.`
}
export const TEXTE_RELECTURE_GROUPE_IMPOSSIBLE = 'La liste n’a pas pu être relue : rien n’a été envoyé. Vérifie ta connexion, puis réessaie.'

// ---- actions sur plusieurs lignes (une action serveur par article : plusieurs appels successifs)

/**
 * Exécute `action` pour chaque élément, L'UN APRÈS L'AUTRE. Une erreur arrête la série (les suivants restent `nonTentes`),
 * sauf si `continuer(erreur)` dit de passer au suivant (ligne changée entre-temps, ou annulation : on essaie tout).
 */
export async function executerEnSerie(elements, action, continuer = () => false) {
  const res = { faits: [], echecs: [], nonTentes: [] }
  for (let i = 0; i < elements.length; i++) {
    try { await action(elements[i]); res.faits.push(elements[i]) } catch (erreur) {
      res.echecs.push({ element: elements[i], erreur })
      if (!continuer(erreur)) { res.nonTentes = elements.slice(i + 1); break }
    }
  }
  return res
}
/** Vrai pour une erreur du serveur qui dit « la liste a changé » (voir CODES_A_RELIRE) ; `code` est lu sans dépendre de js/os/actions-metier.js. */
export const erreurEtatChange = (e) => {
  const code = e && typeof e === 'object' ? (e).code : null
  return typeof code === 'string' && CODES_A_RELIRE.includes(code)
}
/** Raison d'une erreur, sans son point final (pour la mettre entre parenthèses). */
const raisonCourte = (e) => messageErreur(e).replace(/\s*\.$/, '')
const accord = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`
/** Bandeau d'annulation : « Suggestion refusée : l'IA ne la proposera plus. » pour une, « 3 suggestions refusées : l'IA ne les proposera plus. » pour un groupe (UN seul bandeau). */
/**
 * Bandeau d'annulation. `refusGarde` (A57, décision de Jérôme du 30/11) : sur la base Supabase de la maison de Jérôme, n8n garde encore le refus en base
 * (l'IA ne reproposera pas l'article) : la bulle ne dit donc PAS « l'article est libre », elle dit seulement que la suggestion est refusée.
 */
export const texteRefusAnnulable = (n, refusGarde = false) => (refusGarde
  ? (n > 1 ? `${n} suggestions refusées.` : TEXTE_REFUS_GARDE_ANNULABLE)
  : (n > 1 ? `${n} suggestions refusées : l’IA ne les proposera plus.` : TEXTE_REFUS_ANNULABLE))
/** A57 : un article dont la suggestion est refusée est libre (plus de filtre « Refusée » ni de bouton « Reprendre ») ; 040 : il garde la pastille « Refusé par … ». */
export const TEXTE_RETROUVER_REFUSEES = 'Les articles dont la suggestion est refusée sont libres : tu les retrouves avec le filtre « À rapprocher ».'

/** Message quand le refus d'un groupe ne va pas au bout : ce qui est fait, ce qui reste. null = tout est fait. */
export function messageRefusGroupe(r) {
  if (r.echecs.length === 0) return null
  const total = r.faits.length + r.echecs.length + r.nonTentes.length
  const changees = r.echecs.filter((x) => erreurEtatChange(x.erreur)).length
  const panne = r.echecs.find((x) => !erreurEtatChange(x.erreur))
  const reste = total - r.faits.length - changees
  const fait = r.faits.length === 0 ? `aucune des ${accord(total, 'suggestion')} n’est refusée` : `${r.faits.length} sur ${accord(total, 'suggestion')} ${r.faits.length > 1 ? 'sont refusées' : 'est refusée'}`
  const morceaux = [`L’article interne n’a pas été refusé en entier : ${fait}.`]
  if (changees > 0) morceaux.push(`${changees > 1 ? `${changees} avaient` : '1 avait'} changé entre-temps : pas touchée${changees > 1 ? 's' : ''}.`)
  if (panne) morceaux.push(`${reste > 1 ? `${reste} restent` : '1 reste'} à refuser (${raisonCourte(panne.erreur)}) : réessaie avec « ${reste > 1 ? 'Refuser l’article interne' : 'Refuser'} ».`)
  if (r.faits.length > 0) morceaux.push(TEXTE_RETROUVER_REFUSEES)
  return morceaux.join(' ')
}
/** Message quand « Annuler » (bandeau) ne remet pas toutes les suggestions. null = tout est revenu. */
export function messageAnnulationGroupe(r) {
  if (r.echecs.length === 0) return null
  const total = r.faits.length + r.echecs.length + r.nonTentes.length
  const reste = total - r.faits.length
  const raison = raisonCourte(r.echecs[0].erreur)
  if (total === 1) return `Le refus n’a pas pu être annulé : ${messageErreur(r.echecs[0].erreur)}`
  return `Le refus n’a pas été annulé en entier : ${r.faits.length} sur ${accord(total, 'suggestion')} ${r.faits.length > 1 ? 'sont revenues' : r.faits.length === 1 ? 'est revenue' : 'revenue'}, ${reste > 1 ? `${reste} articles restent libres` : '1 article reste libre'} (${raison}).`

}
/** Dissocier un rapprochement validé (fenêtre « Corriger le rapprochement »). */
export const TEXTE_CONFIRMATION_DISSOCIATION = 'Sortir cet article de l’article interne ? Les prix de l’historique de cet article ne seront plus ramenés à l’article interne. Il redeviendra à rapprocher.'
export const TEXTE_DISSOCIE_ANNULABLE = 'Sorti de l’article interne.'
export const MESSAGE_DISSOCIATION_ANNULEE = 'Sortie de l’article interne annulée : le rapprochement est revenu.'
export const messageDissociationImpossible = (e) => `La sortie de l’article interne n’a pas pu être faite : ${messageErreur(e)}`
export const messageAnnulationDissociationImpossible = (e) => `La sortie de l’article interne n’a pas pu être annulée : ${messageErreur(e)}`
export const TEXTE_ANNULATION_DISSOCIATION_CHANGE = 'La sortie de l’article interne n’a pas été annulée : cet article a déjà un nouveau rapprochement (fait entre-temps). Vérifie-le dans la liste.'
export const messageRefusAnnule = (n) => (n > 1 ? `Refus annulé : les ${n} suggestions sont revenues.` : 'Refus annulé : la suggestion est revenue.')
/** Message quand la validation d'un groupe s'arrête en route (les lignes déjà validées le restent). null = tout est validé. */
export function messageValidationGroupe(r, designationEnEchec) {
  if (r.echecs.length === 0) return null
  const total = r.faits.length + r.echecs.length + r.nonTentes.length
  const tete = r.faits.length === 0 ? 'Rien n’a été validé.' : `${r.faits.length} ligne${r.faits.length > 1 ? 's' : ''} sur ${total} ${r.faits.length > 1 ? 'sont validées, et elles le restent' : 'est validée, et elle le reste'}.`
  const suite = r.nonTentes.length > 0 ? ` ${accord(r.nonTentes.length, 'ligne')} après elle ${r.nonTentes.length > 1 ? 'n’ont pas été envoyées' : 'n’a pas été envoyée'}.` : ''
  return `${tete} « ${designationEnEchec} » n’a pas pu être validée (${raisonCourte(r.echecs[0].erreur)}).${suite} Corrige, puis valide de nouveau.`
}
/** Nombre d'articles VALIDÉS rattachés à une référence (hors `sauf`), compté depuis les rapprochements déjà chargés par l'écran. */
export const nbValidesDeReference = (rapprochements, referenceId, sauf = []) =>
  rapprochements.filter((r) => r.valide_le && r.article_reference_id === referenceId && !sauf.includes(r.article_fournisseur_id)).length
/** Texte gris sous le champ « Article de référence » de « Corriger le rapprochement » : changer le nom renomme le groupe entier. */
export const texteRenommageGroupe = (n) =>
  `Changer ce nom renomme l’article interne pour ${n > 1 ? `ses ${n} articles validés` : 'son article validé'}. L’historique des prix n’est pas touché.`
/**
 * Renommer une référence DÉJÀ validée : « invalide » (vide, sans lettre ni chiffre, trop long : bouton bloqué),
 * « identique » (nom actuel après nettoyage des espaces : rien à renommer) ou « renommer » (la casse seule compte).
 */
export function decisionRenommage(nomActuel, saisi) {
  if (verifierNomReferenceGroupe(saisi) !== null) return 'invalide'
  return nomPropre(saisi) === nomPropre(nomActuel) ? 'identique' : 'renommer'
}
export const messageReferenceRenommee = (nom) => `Renommé en « ${nomPropre(nom)} ».`
/**
 * « Corriger le rapprochement » : ce qui a vraiment changé. Le nom (renomme le groupe) et le coefficient (change les prix de l'historique de l'article)
 * sont indépendants ; la confirmation des prix ne concerne que le coefficient (comparaison numérique).
 */

export function planCorrection(nomActuel, nomSaisi, coefficientActuel, coefficientSaisi) {
  const d = decisionRenommage(nomActuel, nomSaisi)
  const erreurNom = d === 'invalide' ? verifierNomReferenceGroupe(nomSaisi) : null
  const renommer = d === 'renommer'
  const coefficient = coefficientSaisi !== null && arrondirCoefficient(coefficientSaisi) !== arrondirCoefficient(coefficientActuel)
  return { erreurNom, renommer, coefficient, rien: !erreurNom && !renommer && !coefficient }
}
/** Message final de la correction selon ce qui a changé. */
export function messageCorrectionFaite(nomRenomme, coefficient) {
  if (nomRenomme && coefficient) return `${messageReferenceRenommee(nomRenomme)} Coefficient corrigé.`
  if (nomRenomme) return messageReferenceRenommee(nomRenomme)
  return 'Rapprochement corrigé.'
}
/** Délai pendant lequel « Oui, corriger » ignore tout clic ou Entrée après l'ouverture de la confirmation : un double clic ne saute jamais la confirmation. */
export const DELAI_CONFIRMATION_MS = 400
export const confirmationPrete = (ouverteA, maintenant) => maintenant - ouverteA >= DELAI_CONFIRMATION_MS
export const messageGroupeValide = (n) => (n > 1 ? `${n} rapprochements validés.` : 'Rapprochement validé.')

// ------------------------------------------------------------------ messages

export const TEXTE_VIDE = 'Aucun article pour l’instant : ils apparaissent quand tu acceptes des factures avec leurs lignes.'
export const TEXTE_ERREUR_LECTURE = 'Impossible de charger les articles. Vérifie ta connexion, puis réessaie.'
/** Le rond qui tourne, après la vérification de l'accès (« Vérification de l’accès à la base… ») : la lecture des articles eux-mêmes. */
export const TEXTE_CHARGEMENT_ARTICLES = 'Chargement des articles…'
export const TEXTE_TRONQUE = 'La liste est trop longue pour être lue en entier : seule une partie s’affiche. Préviens le support.'
export const MESSAGE_GENERIQUE = 'Une erreur est survenue, réessaie dans un instant.'
export const TEXTE_RELECTURE_REFERENCES = 'L’article interne est enregistré, mais la liste n’a pas pu être relue. Vérifie ta connexion, puis réessaie.'

/** Message d'une erreur attrapée à l'écran : celui de l'erreur (déjà traduit par js/os/actions-metier.js : texte du serveur en 4xx, phrase générique en 5xx), sinon la phrase générique. */
export const messageErreur = (e) => (e instanceof Error && e.message.trim() ? e.message : MESSAGE_GENERIQUE)

/** Codes du serveur après lesquels la liste est relue (un autre utilisateur ou l'IA l'a changée entre-temps). */
export const CODES_A_RELIRE = ['suggestion_introuvable', 'rapprochement_deja_valide', 'article_introuvable', 'refus_introuvable', 'deja_rapproche', 'reference_introuvable', 'rapprochement_introuvable', 'rapprochement_non_valide',
  'groupe_un_seul_article', 'groupe_a_relire']

/** Résultat de « Demander des suggestions à l'IA » (réponse du workflow 05). Jamais vide. */
export function phraseSuggestions(r) {
  const n = Number(r.suggestions) || 0
  const g = Number(r.groupes) || 0
  const envoyes = Math.max(Math.round(Number(r.articles_envoyes) || 0), 0)
  const i = Math.max(Math.round(Number(r.ignorees) || 0), 0)
  // « Sans jumeau » n'est vrai que si rien n'a été écarté (hors format, unité différente, refus de la base…) ; sinon on reste neutre.
  const net = i === 0 && !(Number(r.lignes_ignorees) > 0)
  const plafond = envoyes >= 400 // le catalogue est lu 400 articles à la fois : le reste réel peut être plus grand
  const pl = (k, un, plusieurs) => (k > 1 ? plusieurs : un)
  // L'IA s'est arrêtée avant la fin (limite atteinte) : les groupes complets reçus sont gardés, le reste se fait au clic suivant.
  if (r.partiel === true) {
    const reste = Math.max(Math.round(Number(r.reste) || 0), 0)
    if (g === 0) return 'L’IA s’est arrêtée avant la fin (limite atteinte) sans avoir pu proposer d’article interne. Clique encore pour réessayer.'
    return `L’IA s’est arrêtée avant la fin (limite atteinte). ${g} article${g > 1 ? 's' : ''} interne${g > 1 ? 's ont' : ' a'} été proposé${g > 1 ? 's' : ''}${reste > 0 ? `; il reste ${plafond ? 'au moins' : 'environ'} ${reste} article${reste > 1 ? 's fournisseurs' : ' fournisseur'} à traiter` : ''}. Clique encore pour continuer.`
  }
  if (n === 0 && envoyes === 1) return 'Il ne reste qu’un article fournisseur à rapprocher : pas d’article interne possible.'
  if (n === 0) return envoyes > 0 ? (net ? `L’IA n’a trouvé aucun article interne : aucun des ${envoyes} articles fournisseurs à rapprocher n’a trouvé d’équivalent.` : `L’IA n’a proposé aucun article interne utilisable : une partie de sa réponse était hors format ou refusée. Les ${envoyes} articles fournisseurs restent à rapprocher.`) : 'Aucun nouvel article interne à rapprocher.'
  if (g === 0) return `${n} suggestion${n > 1 ? 's' : ''} IA à valider ajoutée${n > 1 ? 's' : ''}.`
  const seuls = Math.max(envoyes - n, 0)
  return `L’IA a proposé ${g} article${g > 1 ? 's' : ''} interne${g > 1 ? 's' : ''} (${n} articles fournisseurs).${seuls > 0 ? (net ? ` ${seuls} article${seuls > 1 ? 's fournisseurs n’ont' : ' fournisseur n’a'} trouvé aucun équivalent et ${pl(seuls, 'reste', 'restent')} à rapprocher.` : ` ${seuls} article${seuls > 1 ? 's fournisseurs restent' : ' fournisseur reste'} à rapprocher (certains n’ont trouvé aucun équivalent, d’autres ont été écartés).`) : ''} Vérifie-les avant de valider.`
}

/** Ce qui s'affiche à la FIN de chaque clic (jamais rien) : le texte et s'il s'agit d'une erreur. `erreur` = ce qui a été levé, `reponse` = la réponse du workflow. */
export function resultatClic(reponse, erreur, messageParDefaut = MESSAGE_GENERIQUE) {
  if (erreur !== undefined) {
    const code = typeof erreur === 'object' && erreur !== null && 'code' in erreur ? String((erreur).code) : null
    return { texte: phraseErreurSuggestions(code) ?? `Les suggestions n’ont pas pu être demandées : ${messageParDefaut}`, erreur: true }
  }
  const r = reponse && typeof reponse === 'object' ? (reponse) : {}
  return { texte: phraseSuggestions(r), erreur: false }
}

/** Phrase claire (rien de technique) quand l'IA n'a rien pu proposer : délai dépassé ou pas de réponse. Null = autre erreur (phrase habituelle). */
export function phraseErreurSuggestions(code) {
  if (code === 'ia_delai') return 'L’IA a mis trop de temps à répondre : rien n’a été enregistré. Clique encore dans quelques minutes.'
  if (code === 'ia_indisponible') return 'L’IA n’a pas répondu : rien n’a été enregistré. Réessaie dans quelques minutes.'
  return null
}

// ------------------------------------------------------------------ 040 : refus mémorisés (pastille « Refusé par … », « Autoriser l’IA à le reproposer »)

/** Toast après « Autoriser l’IA à le reproposer ». */
export const TEXTE_REFUS_OUBLIE = 'Refus oublié : l’IA pourra reproposer cet article.'
export const LIBELLE_OUBLIER_REFUS = 'Autoriser l’IA à le reproposer'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const majuscule = (t) => (t ? t.charAt(0).toLocaleUpperCase('fr') + t.slice(1) : t)

/**
 * Prénom affiché pour une adresse e-mail : (a) le nom du membre de l'espace s'il est connu (son premier mot) ; (b) sinon la partie de l'adresse avant le premier
 * « . », « _ », « - », « + » ou chiffre, première lettre en majuscule ; (c) rien d'exploitable : « quelqu'un ».
 */
export function prenomDe(email, membres = null) {
  const e = String(email ?? '').trim().toLowerCase()
  if (Array.isArray(membres)) {
    const m = membres.find((x) => String(x?.email ?? '').trim().toLowerCase() === e)
    const premier = String(m?.nom ?? '').trim().split(/\s+/)[0]
    if (premier) return premier
  }
  const local = e.includes('@') ? e.slice(0, e.indexOf('@')) : ''
  const debut = local.split(/[._\-+0-9]/)[0]
  return debut ? majuscule(debut) : 'quelqu’un'
}

/**
 * Texte de la pastille d'un refus (4 mots au plus) : « Refusé par l'assistant » (par_ou « assistant… », ou « qui » qui n'est pas une adresse, comme « n8n ») ;
 * « Refusé par toi » (l'adresse de la personne connectée, sans tenir compte des majuscules) ; sinon « Refusé par <prénom> » (prenomDe).
 */
export function texteRefusePar({ refusePar, parOu = null, moi = null, membres = null }) {
  const qui = String(refusePar ?? '').trim()
  if (String(parOu ?? '').startsWith('assistant') || !EMAIL.test(qui)) return 'Refusé par l’assistant'
  if (moi && qui.toLowerCase() === String(moi).trim().toLowerCase()) return 'Refusé par toi'
  return `Refusé par ${prenomDe(qui, membres)}`
}

/** Refus en cours rangés par article (le plus récent d'abord). Une ligne sans article ou sans article de référence est ignorée. */
export function refusParArticle(refus) {
  const m = new Map()
  for (const r of Array.isArray(refus) ? refus : []) {
    if (!r?.article_fournisseur_id || !r?.article_reference_id) continue
    if (!m.has(r.article_fournisseur_id)) m.set(r.article_fournisseur_id, [])
    m.get(r.article_fournisseur_id).push(r)
  }
  const temps = (r) => { const t = Date.parse(r.refuse_le ?? ''); return Number.isFinite(t) ? t : 0 }
  for (const l of m.values()) l.sort((a, b) => temps(b) - temps(a) || String(a.article_reference_id).localeCompare(String(b.article_reference_id)))
  return m
}

/** Une ligne d'explication d'un refus : « Refusé par toi le 30/11/2026 : « Ciment 35 kg » » (nom de l'article de référence, sinon « article interne supprimé »). */
export function ligneRefus(r, { moi = null, membres = null, references = [] } = {}) {
  const qui = texteRefusePar({ refusePar: r.refuse_par, parOu: r.par_ou, moi, membres })
  const nom = (references ?? []).find((x) => x.id === r.article_reference_id)?.nom ?? 'article interne supprimé'
  const date = r.refuse_le ? dateFr(r.refuse_le) : ''
  return `${qui}${date ? ` le ${date}` : ''} : « ${nom} »`
}
