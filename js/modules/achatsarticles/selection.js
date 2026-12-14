/**
 * Écran « Articles » : UNE seule liste, des cases à cocher et une barre d'action (décision du 24/11/2026).
 * Tout ce fichier est de la logique pure (sans écran, sans réseau) pour être testée : pastille de chaque ligne, filtres en un clic,
 * analyse de la sélection (quel bouton proposer), préparation de l'envoi des coefficients.
 * Les écritures passent par la porte (une action `valider_rapprochement` par article) : voir ecran-association.js.
 */
import {
  coefficientFr, ETATS, etatsConnus, ligneRefus, texteRefusePar, verifierCoefficient,
} from './logique.js'

// ------------------------------------------------------------------ pastille de chaque ligne

/**
 * A58 (règle de Jérôme du 29/11/2026 : « le code ne doit pas confondre un rapprochement suggéré d'un rapprochement validé ») :
 * un article est « en groupe » seulement si son rapprochement est VALIDÉ. Une suggestion de l'IA non validée le laisse libre
 * (on peut le rapprocher d'un autre article : la validation remplace la suggestion en base, même ligne mise à jour).
 */
export const estEnGroupe = (x) => !!x.rapprochement?.valide_le && !!x.reference
/** L'article a un rapprochement, suggéré OU validé : sert seulement à ouvrir la fenêtre de SA référence (pour y valider ou refuser une suggestion). */
export const aUnRapprochement = (x) => !!x.rapprochement && !!x.reference

const compterParReference = (liste, garder) => {
  const m = new Map()
  for (const x of liste) if (garder(x)) { const id = (x.reference).id; m.set(id, (m.get(id) ?? 0) + 1) }
  return m
}
/** Taille de chaque groupe : les articles VALIDÉS qui pointent vers la même référence (A58 : une suggestion en attente ne grossit pas un groupe validé). */
export const taillesGroupes = (liste) => compterParReference(liste, estEnGroupe)
/** Articles validés ET suggérés par référence : le « groupe de N » d'une suggestion (le groupe qu'elle formerait si on la validait), et les articles internes déjà pris. */
export const taillesAvecSuggestions = (liste) => compterParReference(liste, aUnRapprochement)

const BADGE = Object.fromEntries(ETATS.map((e) => [e.id, e.badge]))
/** Pastille d'un rapprochement validé à UN SEUL article (A43 a) : grise (la couleur de base de `.badge`), jamais présentée comme un groupe. A75 : « Seul » devient « Sans équivalent ». */
export const TEXTE_SEUL = 'Sans équivalent'
export const BADGE_SEUL = 'badge-seul'
/** A75 : texte de la 2e pastille d'une ligne validée : « 1 suggestion », « N suggestions ». */
export const texteSuggestions = (n) => `${n} suggestion${n > 1 ? 's' : ''}`

/**
 * A75 (décision de Jérôme du 30/11 : « on doit afficher pareil dans TOUS les filtres ») : la MÊME règle pour toutes les lignes de tous les onglets.
 * Rend une LISTE de pastilles { sorte, texte, badge, etincelle, infobulle } :
 *  - ligne qui est elle-même une suggestion (`estSuggestion`) : UNE pastille « À valider · groupe de N » (N = validés + suggérés), inchangée ;
 *  - ligne validée (article validé, ou ligne « Rapprochés ») : d'abord l'état validé, inchangé depuis A58 (« Groupe « nom » · N » ou « Groupe · N », N = validés SEULEMENT ;
 *    sinon « Sans équivalent », gris), puis, seulement s'il reste des suggestions en attente sur cet article interne, « ✨ N suggestions » (orange).
 * Une suggestion n'est jamais comptée comme validée (A58) : ni dans « Groupe · N », ni dans les prix, ni dans les filtres.
 */
export function pastillesReference({ nom, nbValides, nbSuggeres = 0, estSuggestion = false, avecNom = true, validation = null }) {
  if (estSuggestion) {
    const ns = nbValides + nbSuggeres
    return [{ sorte: 'a_valider', texte: ns > 1 ? `À valider · article interne de ${ns}` : 'À valider', badge: BADGE.suggere, etincelle: true, infobulle: undefined }]
  }
  const par = validation?.valide_par?.trim()
  const premiere = nbValides >= 2
    ? { sorte: 'groupe', texte: avecNom ? `Article interne « ${nom} » · ${nbValides}` : `Article interne · ${nbValides}`, badge: BADGE.valide, etincelle: false,
      infobulle: validation?.suggere_par_ia ? `proposé par l’IA, validé par ${par || 'une personne'}` : undefined }
    : { sorte: 'sans_equivalent', texte: TEXTE_SEUL, badge: BADGE_SEUL, etincelle: false, infobulle: `sans équivalent pour l’instant (article interne « ${nom} »)` }
  if (!(nbSuggeres > 0)) return [premiere]
  return [premiere, { sorte: 'suggestions', texte: texteSuggestions(nbSuggeres), badge: BADGE.suggere, etincelle: true,
    infobulle: `${nbSuggeres} suggestion${nbSuggeres > 1 ? 's' : ''} de l’IA à valider pour « ${nom} »` }]
}

/** 040 : badge gris discret de la pastille « Refusé par … ». */
export const BADGE_REFUS = 'badge-refus'
/**
 * 040 : la pastille d'un article LIBRE qui a au moins un refus en cours (sa paire avec un article interne) : le texte du refus le plus récent
 * (« Refusé par toi », « Refusé par <prénom> », « Refusé par l'assistant ») ; l'infobulle donne une ligne par refus, le plus récent d'abord.
 * `refus` : { parArticle: Map (refusParArticle), moi, membres, references } ; null ou aucun refus pour cet article : null.
 */
export function pastilleRefus(articleId, refus) {
  const liste = refus?.parArticle?.get(articleId) ?? []
  if (liste.length === 0) return null
  const r = liste[0]
  return { sorte: 'refus', texte: texteRefusePar({ refusePar: r.refuse_par, parOu: r.par_ou, moi: refus.moi, membres: refus.membres }), badge: BADGE_REFUS, etincelle: false,
    infobulle: liste.map((x) => ligneRefus(x, refus)).join('\n') }
}

/**
 * Pastilles d'une ligne d'article (liste complète, « À rapprocher », « Suggestions IA ») : « À rapprocher » pour un article libre, sinon `pastillesReference`.
 * `tailles` : validés par référence ; `taillesSuggestions` : validés + suggérés par référence (taillesAvecSuggestions).
 * 040 : `refus` (voir pastilleRefus) : un article libre refusé reçoit une 2e pastille grise « Refusé par … » ; jamais sur un article suggéré ou rapproché.
 */
export function pastillesLigne(x, tailles, taillesSuggestions = tailles, refus = null) {
  if (!aUnRapprochement(x)) {
    const libre = { sorte: 'a_rapprocher', texte: 'À rapprocher', badge: BADGE.a_rapprocher, etincelle: false, infobulle: undefined }
    const p = pastilleRefus(x.article?.id, refus)
    return p ? [libre, p] : [libre]
  }
  const ref = x.reference
  const nbValides = tailles.get(ref.id) ?? 0
  const nbSuggeres = Math.max(0, (taillesSuggestions.get(ref.id) ?? 0) - nbValides)
  // Suggestion : « groupe de N », N = validés + suggérés de sa référence (le groupe qu'elle formerait), compté comme avant A75.
  if (x.etat !== 'valide') return pastillesReference({ nom: ref.nom, nbValides: taillesSuggestions.get(ref.id) ?? 1, nbSuggeres: 0, estSuggestion: true })
  return pastillesReference({ nom: ref.nom, nbValides: Math.max(1, nbValides), nbSuggeres, avecNom: true, validation: x.rapprochement })
}
/**
 * Vocabulaire validé (24/11/2026) : « À rapprocher » (article libre, sans couleur forte), « ✦ À valider · groupe de N » (suggestion de l'IA),
 * « Groupe « nom » · N » (rapproché, validé ; pas d'étincelle), « Sans équivalent » (validé seul, A75). La 1re pastille de `pastillesLigne` (les appelants d'avant lisent `.texte`).
 */
export const pastilleLigne = (x, tailles, taillesSuggestions = tailles) => pastillesLigne(x, tailles, taillesSuggestions)[0]

/** Les articles DÉJÀ VALIDÉS d'une référence, hors ceux de la fenêtre « Valider le groupe » : montrés en lecture seule au-dessus des lignes à valider. */
export const dejaValidesDeReference = (liste, referenceId, idsFenetre) =>
  liste.filter((y) => y.etat === 'valide' && y.reference?.id === referenceId && !idsFenetre.includes(y.article.id))

// ------------------------------------------------------------------ filtres en un clic

/** Pas de bouton « Tous » : un clic sur le bouton allumé l'éteint (tout s'affiche). A57 : plus de « Refusés ». `etincelle` : l'icône du bouton « Demander des suggestions à l'IA ». */
export const FILTRES_RAPIDES = [
  { id: 'a_rapprocher', libelle: 'À rapprocher', etats: ['a_rapprocher'], etincelle: false },
  { id: 'suggere', libelle: 'Suggestions IA à valider', etats: ['suggere'], etincelle: true },
  { id: 'valide', libelle: 'Rapprochés', etats: ['valide'], etincelle: false },
]
/** Nombre d'articles de chaque filtre (sur toute la liste : la recherche et les autres filtres ne changent pas ces nombres). */
export function comptesFiltres(liste) {
  const n = (e) => liste.filter((x) => x.etat === e).length
  return { a_rapprocher: n('a_rapprocher'), suggere: n('suggere'), valide: n('valide') }
}
/** Le filtre en un clic actif (celui dont les états sont exactement ceux des critères) ; null si les critères viennent de la fenêtre « Filtres » (plusieurs états). Un état inconnu est ignoré (A57). */
export function filtreRapideActif(c) {
  const etats = etatsConnus(c.etats)
  return FILTRES_RAPIDES.find((f) => f.etats.length === etats.length && f.etats.every((e) => etats.includes(e)))?.id ?? null
}

/** Un clic allume le filtre ; un second clic sur le même filtre l'éteint (tous les articles). */
export function appliquerFiltreRapide(c, id) {
  const f = FILTRES_RAPIDES.find((x) => x.id === id)
  return { ...c, etats: !f || filtreRapideActif(c) === id ? [] : [...f.etats] }
}

// ------------------------------------------------------------------ sélection : quel bouton proposer

export const TEXTE_COCHE_UN_AUTRE = 'Coche au moins un autre article.'
export const TEXTE_MEME_GROUPE = 'Ces articles fournisseurs sont déjà dans le même article interne : coche un article fournisseur libre pour l’y ajouter.'
/** Deux groupes ou plus cochés : la fusion est interdite (décision du 24/11/2026, cas très rare) ; on dissocie puis on ajoute. */
export const TEXTE_DEUX_GROUPES = 'Tu as coché plusieurs articles internes. Pour les réunir : ouvre l’un des articles internes, décoche ses articles et clique sur « Enregistrer », puis coche-les avec l’autre article interne et clique sur « Ajouter à l’article interne ».'
export const TEXTE_COCHE_UN_LIBRE = 'Coche au moins un article fournisseur libre pour l’ajouter à cet article interne.'
export const TEXTE_COCHE_UN_LIBRE_SEUL = 'Coche au moins un article libre pour le rapprocher de cet article.'
/** A75 : UN article libre coché (aucun rapprochement, ni validé ni suggéré) : le bouton « Sans équivalent » et ce texte. */
export const LIBELLE_SANS_EQUIVALENT = 'Sans équivalent'
export const TEXTE_AIDE_SANS_EQUIVALENT = 'Coche un autre article fournisseur pour le rapprocher, ou marque celui-ci sans équivalent.'

const pluriel = (n, mot, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`
export function phraseSelection(nbLibres, nbEnGroupe, nbSeuls = 0, nbSuggestions = 0) {
  const n = nbLibres + nbEnGroupe + nbSeuls + nbSuggestions
  const parts = []
  if (nbEnGroupe > 0) parts.push(`${nbEnGroupe} déjà dans un article interne`)
  // A75 : « 1 rapproché seul » devient « 1 sans équivalent » (pluriel identique).
  if (nbSeuls > 0) parts.push(`${nbSeuls} sans équivalent`)
  if (nbLibres > 0) parts.push(`${pluriel(nbLibres, 'libre')}`)
  // Une suggestion de l'IA est rangée sous son article interne : on ne la dit pas « libre ».
  if (nbSuggestions > 0) parts.push(`${pluriel(nbSuggestions, 'suggestion')} de l’IA`)
  return `${n} article${n > 1 ? 's' : ''} coché${n > 1 ? 's' : ''} : ${parts.join(', ')}`
}

/** Les articles de la liste dont l'identifiant est coché (un identifiant qui n'est plus dans la liste est ignoré). */
export const articlesCoches = (liste, ids) => {
  const s = new Set(ids)
  return liste.filter((x) => s.has(x.article.id))
}

/**
 * Le bouton dépend de la sélection : que des libres (au moins 2) → rapprocher ; un groupe + des libres → ajouter au groupe ;
 * deux groupes ou plus → PAS de bouton (la fusion est interdite : on dissocie, puis on ajoute) ; sinon sélection impossible : pas de bouton, un texte d'aide.
 * Les cases ne sont jamais grisées : on peut tout cocher, c'est cette analyse qui dit ce qui est possible.
 */
export function analyserSelection(liste, ids) {
  const coches = articlesCoches(liste, ids)
  const libres = coches.filter((x) => !estEnGroupe(x))
  const enGroupe = coches.filter(estEnGroupe)
  const parRef = new Map()
  for (const x of liste) if (estEnGroupe(x)) { const id = (x.reference).id; parRef.set(id, [...(parRef.get(id) ?? []), x]) }
  const idsCoches = new Set(coches.map((x) => x.article.id))
  const refs = new Map()
  for (const x of enGroupe) refs.set((x.reference).id, x.reference)
  const groupes = [...refs.values()].map((reference) => {
    const membres = parRef.get(reference.id) ?? []
    return { reference, membres, coches: membres.filter((m) => idsCoches.has(m.article.id)).length, valide: membres.some((m) => m.etat === 'valide') }
  })
  // A43 (a) : un article rapproché seul (sa référence n'a qu'un article validé : « Sans équivalent ») n'est pas dit « en groupe ».
  const seuls = enGroupe.filter((x) => (parRef.get((x.reference).id) ?? []).length <= 1).length
  const base = { coches, libres, enGroupe, groupes, phrase: phraseSelection(...(libres.length > 0 && libres.every((x) => x.etat === 'suggere') ? [0, enGroupe.length - seuls, seuls, libres.length] : [libres.length, enGroupe.length - seuls, seuls, 0])) }
  const nul = { libelle: '', aide: '' }
  if (coches.length === 0) return { ...base, type: 'aucune', phrase: '', ...nul }
  if (groupes.length >= 2) return { ...base, type: 'impossible', libelle: '', aide: TEXTE_DEUX_GROUPES }
  if (groupes.length === 1) {
    const seul = groupes[0].membres.length <= 1
    if (libres.length >= 1) return { ...base, type: 'ajouter', libelle: seul ? `Rapprocher de « ${groupes[0].reference.nom} »` : `Ajouter à l’article interne « ${groupes[0].reference.nom} »`, aide: '' }
    return { ...base, type: 'impossible', libelle: '', aide: coches.length >= 2 ? TEXTE_MEME_GROUPE : seul ? TEXTE_COCHE_UN_LIBRE_SEUL : TEXTE_COCHE_UN_LIBRE }
  }
  if (libres.length >= 2) return { ...base, type: 'rapprocher', libelle: `Rapprocher ces ${libres.length} articles`, aide: '' }
  // A75 : EXACTEMENT un article coché et il n'a aucun rapprochement (ni validé ni suggéré : `libres` contient aussi les suggestions, A58) → « Sans équivalent ».
  // Une suggestion cochée seule garde le texte d'avant, sans bouton (décision du 30/11 : on valide ou on refuse d'abord la suggestion).
  if (coches.length === 1 && coches[0].etat === 'a_rapprocher') return { ...base, type: 'sans_equivalent', libelle: LIBELLE_SANS_EQUIVALENT, aide: TEXTE_AIDE_SANS_EQUIVALENT }
  return { ...base, type: 'impossible', libelle: '', aide: TEXTE_COCHE_UN_AUTRE }
}

// ------------------------------------------------------------------ fenêtre de regroupement

/**
 * Les articles dont la fenêtre demande un coefficient :
 *  - rapprocher : les articles libres cochés ;
 *  - ajouter : les articles libres cochés (les membres du groupe sont montrés, sans changement) ;
 */
export function lignesDeRegroupement(a) {
  return a.libres.map((x) => ({ x, referenceId: x.reference?.id ?? null, coefficient: x.rapprochement ? x.rapprochement.coefficient : null }))
}
/** Vrai si l'action modifie un groupe qui contient au moins un article VALIDÉ : une confirmation est alors demandée (même règle que « Corriger » un rapprochement validé). */
export const modifieUnGroupeValide = (a) => a.type === 'ajouter' && a.groupes.some((g) => g.valide)

export const TEXTE_CONFIRMER_AJOUT_VALIDE = 'Cet article interne est déjà validé : ajouter des articles le modifie. Les prix de l’historique des articles ajoutés seront ramenés à l’unité de référence.'

/**
 * Prépare l'envoi : chaque article envoyé a un coefficient valide. Un article qui est DÉJÀ dans la référence gardée avec le MÊME coefficient n'est pas renvoyé
 * (on ne touche pas ce qui ne change pas : une suggestion qu'on n'a pas modifiée reste une suggestion, on ne valide jamais à la place de la personne).
 */
export function preparerEnvoi(lignes, saisies, referenceId, dejaFaits = []) {
  const aEnvoyer = []
  const erreurs = {}
  for (const l of lignes) {
    const id = l.x.article.id
    if (dejaFaits.includes(id)) continue
    const v = verifierCoefficient(saisies[id] ?? '')
    if (v.erreur !== undefined) { erreurs[id] = v.erreur; continue }
    const inchange = l.referenceId === referenceId && l.coefficient !== null && Math.abs(l.coefficient - v.valeur) < 1e-12
    if (!inchange) aEnvoyer.push({ id, coefficient: v.valeur, designation: l.x.article.designation })
  }
  return { aEnvoyer, erreurs }
}
/** Coefficients de départ : un article déjà rapproché garde le sien ; un article libre est vide (on ne devine jamais un coefficient). */
export const saisiesDeDepart = (lignes) =>
  Object.fromEntries(lignes.map((l) => [l.x.article.id, l.coefficient === null ? '' : coefficientFr(l.coefficient)]))

/** Ce que la personne a vu de chaque article (référence, coefficient, validé ou non) : sert à refuser d'écrire si quelqu'un d'autre l'a changé entre-temps. */
export const signatureArticle = (x) =>
  `${x.rapprochement ? `${x.rapprochement.article_reference_id}|${Number(x.rapprochement.coefficient)}|${x.rapprochement.valide_le ? 'v' : 's'}` : 'libre'}`
export function articlesChanges(vus, fraiches, ignorer = []) {
  const parId = new Map(fraiches.map((x) => [x.article.id, x]))
  return vus.filter((v) => { if (ignorer.includes(v.article.id)) return false; const f = parId.get(v.article.id); return !f || signatureArticle(f) !== signatureArticle(v) })
}
export const messageArticlesChanges = (n) =>
  n > 1 ? `${n} articles ont changé depuis que tu as ouvert cette fenêtre (quelqu’un d’autre les a modifiés). Rien n’a été enregistré : ferme la fenêtre, regarde la liste à jour, puis recommence.`
    : 'Un article a changé depuis que tu as ouvert cette fenêtre (quelqu’un d’autre l’a modifié). Rien n’a été enregistré : ferme la fenêtre, regarde la liste à jour, puis recommence.'
/**
 * A58 (relecture Fable) : relecture après un enregistrement interrompu. Les articles déjà écrits par cette fenêtre (`faits`) sont ignorés ;
 * si un AUTRE article a changé entre-temps (validé ailleurs, par exemple), la fenêtre devient périmée : on ne le renverra pas (il sortirait de son groupe validé).
 */
export function relectureApresEchec(vus, fraiches, faits) {
  const n = articlesChanges(vus, fraiches, faits).length
  return { vus: fraiches, perime: n > 0, message: n === 0 ? null : n > 1 ? `${n} autres articles ont changé entre-temps (quelqu’un d’autre les a modifiés) : ferme la fenêtre, regarde la liste à jour, puis recommence.`
    : 'Un autre article a changé entre-temps (quelqu’un d’autre l’a modifié) : ferme la fenêtre, regarde la liste à jour, puis recommence.' }
}
export const TEXTE_RELECTURE_IMPOSSIBLE ='La liste n’a pas pu être relue : rien n’a été enregistré. Vérifie ta connexion, puis réessaie.'
export const messageRegroupementTermine = (type, n) =>
  type === 'ajouter' ? `${pluriel(n, 'article fournisseur ajouté', 'articles fournisseurs ajoutés')} à l’article interne.` : `Rapprochement validé (${pluriel(n, 'article fournisseur', 'articles fournisseurs')}).`
/** Message quand l'enregistrement s'arrête en route : ce qui est fait le reste, ce qui reste à faire est dit. */
export function messageRegroupementInterrompu(faits, total, designationEnEchec, raison) {
  const tete = faits === 0 ? 'Rien n’a été enregistré.' : `${faits} article${faits > 1 ? 's' : ''} sur ${total} ${faits > 1 ? 'sont enregistrés, et ils le restent' : 'est enregistré, et il le reste'}.`
  return `${tete} « ${designationEnEchec} » n’a pas pu être enregistré (${raison.replace(/\s*\.$/, '')}). Corrige, puis réessaie : seuls les articles restants seront envoyés.`
}
