/**
 * Fenêtre « Association » (écran Articles) : toute la logique pure, sans écran ni réseau, pour être testée.
 * Une association relie AU MOINS DEUX articles de fournisseurs qui sont « à peu près la même chose » ; elle porte un article interne (`articles_reference`).
 * Écritures : uniquement les actions n8n existantes (valider_rapprochement, dissocier_rapprochement, refuser_suggestion, renommer_reference, creer_article_reference).
 */
import { codeDansListe } from '../achatscommun/unite-achat.js'
import { coefficientFr, decimalesPrix, estNomDejaPris, eurosPrix, messageReferenceRenommee, normaliserUnite, nomPropre, parUnite, pourcentFr, prixRamene, SEUIL_EGALITE_POURCENT, verifierCoefficient, LIMITES_REFERENCE } from './logique.js'
import { arrondiSurcout, ecartFort } from '../achatscommun/ecarts.js'
import { formater } from '../achatscommun/formats-prix.js'
import { TEXTE_SURCOUT_LECTURE } from '../achatscommun/calcul-surcout.js'

/**
 * Vrai si l'article a déjà un lien (validé ou suggéré par l'IA) dans l'association ouverte.
 * A58 : `refId` = l'article interne de la fenêtre (null pour un nouveau groupe). Une suggestion qui vise UN AUTRE article interne
 * n'est pas membre : l'article est libre ici (le rapprocher remplace la suggestion). Sans `refId` (undefined) : tout lien compte, comme avant.
 */
export const estMembre = (x, refId) => !!x.rapprochement && (refId === undefined || x.rapprochement.article_reference_id === refId)
/** Vrai si le lien est VALIDÉ (colonne `valide_le` de la base : jamais l'état affiché), vers l'article interne `refId` quand il est donné. */
export const estLienValide = (x, refId) => !!x.rapprochement?.valide_le && estMembre(x, refId)

/** A44 : unité ramenée à une forme comparable : sans « par » devant, sans espaces ni casse, avec la normalisation de la base (« par u » = « u », « Sacs » = « sac »). */
export const uniteComparable = (t) => normaliserUnite(String(t ?? '').trim().replace(/^par(\s+|$)/i, ''))
/** A44 : vrai si l'unité de l'article du fournisseur est la même que celle de l'article interne (une unité vide n'est jamais « la même »). */
export const memeUnite = (a, b) => { const x = uniteComparable(a); return x !== '' && x === uniteComparable(b) }

/**
 * Départ : tout est coché. Coefficient pré-rempli (A44, demande de Jérôme du 29/11/2026), dans cet ordre :
 * 1. article déjà rapproché : le coefficient enregistré sur son rapprochement ;
 * 2. sinon, même unité que l'article interne (`uniteReference`) : 1 ;
 * 3. sinon vide (le message rouge « Indique le coefficient » reste). Le champ reste modifiable.
 */
export const saisiesDepart = (xs, uniteReference = '', refId) =>
  Object.fromEntries(xs.map((x) => [x.article.id, {
    coche: true,
    // A58 : le coefficient d'une suggestion vers un AUTRE article interne (autre unité possible) n'est pas repris.
    coefficient: estMembre(x, refId) ? coefficientFr(x.rapprochement.coefficient) : memeUnite(x.article.unite, uniteReference) ? '1' : '',
  }]))

/** Nom proposé à la création : la désignation du premier article (rangée, 120 caractères au plus). */
export const nomPropose = (xs) => nomPropre(xs[0]?.article.designation ?? '').slice(0, LIMITES_REFERENCE.nom).trim()

/** Unité de l'article interne à la création : celle du premier article ; `commune` = tous les articles ont la même (sinon la personne la saisit). */
export function uniteDeCreation(xs) {
  const premiere = xs[0]?.article.unite?.trim() ?? ''
  const commune = premiere !== '' && xs.every((x) => normaliserUnite(x.article.unite) === normaliserUnite(premiere))
  return { unite: premiere, commune }
}

/**
 * C2 (15/12/2026) : le champ « Unité de l'article interne » à la création (`{ unite, commune }` de uniteDeCreation), selon la liste des unités de la base. `unites` : undefined (en cours de lecture),
 * null (illisible : repli), ou la liste. Rend { menu: true | false | 'repli', valeur } :
 *   - liste lue, unité commune ET connue après normalisation (« PCE » partout) : pas de champ (comme avant), mais c'est le CODE qui part (« u », jamais « PCE ») ;
 *   - liste lue, sinon : le menu, sur le code de l'unité lue si elle est dans la liste (« Sacs » → sac), sinon rien de choisi (« MTR ») ;
 *   - liste illisible : le champ texte d'avant (toujours montré, même pour une unité commune : rien n'est bloqué), sur l'unité lue telle quelle ;
 *   - en cours de lecture : pas encore de champ, rien qui parte.
 */
export function champUniteCreation({ unite = '', commune = false }, unites) {
  if (unites === undefined) return { menu: false, valeur: '' }
  if (!Array.isArray(unites)) return { menu: 'repli', valeur: String(unite ?? '').trim() }
  const code = codeDansListe(unite, unites)
  if (commune && code) return { menu: false, valeur: code }
  return { menu: true, valeur: code }
}

export const TEXTE_SUGGESTIONS_REFUSEES = ' Les suggestions de l’IA décochées sont refusées.'
export const messageDecoches = (reste) => `Les articles fournisseurs décochés sortent de l’article interne. Il reste ${reste} articles fournisseurs.`
export const TEXTE_COCHE_DEUX = 'Coche au moins deux articles fournisseurs pour faire un article interne.'
/** A36 (29/11/2026) : fiche d'un article libre ouverte au clic sur sa ligne (lui seul dans la fenêtre) : comment le rapprocher. */
// 30/11/2026 (Jérôme) : texte court (20 mots au plus).
export const TEXTE_ARTICLE_LIBRE_SEUL = 'Seul pour l’instant : coche-le avec un autre article dans la liste, ou marque-le « Sans équivalent ».'
/** A45 (29/11/2026) : phrase dite SOUS le bouton « Enregistrer » grisé quand il n'y a rien à écrire (association inchangée, ou articles déjà rapprochés entre-temps). */
export const TEXTE_RIEN_A_ENREGISTRER = 'Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer.'
export const TEXTE_ACTION_EN_COURS = 'Un instant : l’action précédente se termine. Réessaie dans quelques secondes.'
/** Confirmation d'un simple ajout à une association déjà validée (vocabulaire de la fenêtre : association, article interne). */
export const TEXTE_AJOUT_A_ASSOCIATION_VALIDEE = 'Cet article interne est déjà validé : y ajouter des articles le modifie. Les prix de l’historique des articles ajoutés seront ramenés à l’unité de l’article interne.'
export const TEXTE_CORRECTION_PRIX = 'Ça change les prix de tout l’historique de cet article.'
export const TEXTE_CORRECTION_PRIX_PLURIEL = 'Ça change les prix de tout l’historique de ces articles.'
export const TEXTE_REFERENCE_ENREGISTREE_RELECTURE = 'L’article interne est enregistré, mais la liste n’a pas pu être relue. Vérifie ta connexion, puis réessaie.'

/**
 * L'état de la fenêtre à partir des cases et des coefficients.
 * `vus` : l'état RELU des articles (après une panne en route) ; `dejaFaits` : articles déjà validés pendant cette ouverture (traités comme liés ET validés).
 * Règle : décocher un article d'une association de 3 le fait sortir (il en reste 2) ; décocher un ou deux articles d'une association de 2
 * la défait (les deux sortent : un seul bout ne reste jamais). On compte les articles DÉJÀ LIÉS qui restent cochés (jamais les articles libres à ajouter).
 * Un article libre décoché n'est simplement pas ajouté. « Enregistrer » fait tout : valider les articles cochés puis, en dernier, faire sortir les articles liés décochés.
 * Association défaite (moins de 2 articles liés cochés) : seule la sortie se fait, on ne valide jamais ce qui va être dissocié.
 * Exception (décision prise seul) : une association qui n'a qu'UN article lié et aucune autre ligne reste renommable et corrigible avec une seule case cochée.
 * Sortie après une panne : si un seul article lié reste coché après des écritures déjà faites, « Enregistrer » le fait sortir.
 * C3-2a : `aRevalider` (ids) : liens validés AVANT le dernier changement d'unité de l'article interne ; restés cochés, ils sont renvoyés même sans changement de coefficient
 * (la base remet alors leur date de validation : le badge « Coefficient d'avant le changement d'unité » de la fiche disparaît).
 */
export function etatAssociation(xs, saisies, dejaFaits = [], vus = [], refId, aRevalider = []) {
  const frais = new Map(vus.map((v) => [v.article.id, v]))
  const vue = (x) => frais.get(x.article.id) ?? x
  const membre = (x) => estMembre(vue(x), refId) || dejaFaits.includes(x.article.id)
  const valide = (x) => estLienValide(vue(x), refId) || dejaFaits.includes(x.article.id)
  const coche = (x) => saisies[x.article.id]?.coche ?? true
  const coches = xs.filter(coche)
  const membresCoches = coches.filter(membre)
  const decochees = xs.filter((x) => membre(x) && !coche(x))
  const defaite = membresCoches.length < 2 && (decochees.length > 0 || (dejaFaits.length > 0 && membresCoches.length > 0 && coches.length < 2))
  const sortants = (defaite ? xs.filter(membre) : decochees).map((x) => ({ x: vue(x), action: valide(x) ? 'dissocier' : 'refuser' }))
  const erreurs = {}
  const aEnvoyer = []
  const coefficientsChanges = []
  // Association défaite : rien n'est validé, les coefficients n'ont plus d'importance.
  for (const x of defaite ? [] : coches) {
    const id = x.article.id
    const v = verifierCoefficient(saisies[id]?.coefficient ?? '')
    if (v.erreur !== undefined) { erreurs[id] = v.erreur; continue }
    const r = vue(x).rapprochement
    const change = !!r && Math.abs(Number(r.coefficient) - v.valeur) >= 1e-12
    if (estLienValide(vue(x), refId) && change) coefficientsChanges.push(x)
    if (dejaFaits.includes(id)) continue
    // Un lien validé qui ne change pas n'est pas renvoyé ; un article libre ou une suggestion cochée est écrit (validé par la personne).
    if (!estLienValide(vue(x), refId) || change || aRevalider.includes(id)) aEnvoyer.push({ id, coefficient: v.valeur, designation: x.article.designation, suggestion: membre(x) && !valide(x) })
  }
  // Association défaite : AUCUN message sous la liste (A45, 29/11/2026) : le seul texte est celui de l'encadré de confirmation (texteConfirmationEnregistrement).
  let message = ''
  if (decochees.length > 0 && !defaite) {
    const avecRefus = sortants.some((s) => s.action === 'refuser')
    message = messageDecoches(coches.length) + (avecRefus ? TEXTE_SUGGESTIONS_REFUSEES : '')
  }
  const seul = xs.length === 1 && membre(xs[0])
  const assezDeCoches = coches.length >= 2 || (seul && coches.length === 1)
  // Pourquoi « Enregistrer » est grisé (texte court sous la liste) : pas assez d'articles cochés.
  const libreSeul = xs.length === 1 && !membre(xs[0])
  const aide = decochees.length === 0 && !defaite && !assezDeCoches ? (libreSeul ? TEXTE_ARTICLE_LIBRE_SEUL : TEXTE_COCHE_DEUX) : ''
  return {
    nbCoches: coches.length, decochees, defaite, sortants, aEnvoyer, erreurs, coefficientsChanges, message, aide,
    enregistrerPossible: defaite ? sortants.length > 0 : assezDeCoches && Object.keys(erreurs).length === 0,
  }
}

/**
 * Plan d'écriture de « Enregistrer ». `renommage` : l'article interne existe et son nom a changé.
 * Association défaite : renommage et validations sont SAUTÉS, seule la sortie de tous les articles liés a lieu.
 * Le choix dissocier / refuser suit l'état relu (`vus`) et `dejaFaits`, jamais la photo d'ouverture.
 */
export function planEnregistrement(xs, saisies, dejaFaits, vus, renommage, refId, aRevalider = []) {
  const e = etatAssociation(xs, saisies, dejaFaits, vus, refId, aRevalider)
  const valider = e.defaite ? [] : e.aEnvoyer
  const etapes = []
  if (renommage && !e.defaite) etapes.push('renommer')
  if (valider.length > 0) etapes.push('valider')
  if (e.sortants.length > 0) etapes.push('sortir')
  return { etapes, defaite: e.defaite, valider, sortir: e.sortants }
}

/** 30/11/2026 (Jérôme) : texte et bouton quand on décoche l'article seul d'une association « Sans équivalent ». */
export const TEXTE_SANS_EQUIVALENT_DEFAIT = 'Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher.'
export const BOUTON_SANS_EQUIVALENT_DEFAIT = 'Oui, le remettre à rapprocher'
/** Vrai quand l'association défaite était un « Sans équivalent » : un seul article sortant, un lien validé (pas une suggestion de l'IA) — même règle que la pastille (un seul article validé). */
export const estSansEquivalentDefait = (sortants, defaite) => !!defaite && (sortants ?? []).length === 1 && sortants[0].action === 'dissocier'

/**
 * Phrases de confirmation de « Enregistrer » quand des articles sortent : ce qui va se passer, court (l'écran ajoute « Tu confirmes ? »).
 * Les liens validés qui sortent « redeviennent libres », les suggestions de l'IA sont « refusées » (jamais « libres »).
 * `suggestionsValidees` : suggestions restées cochées, validées du même clic.
 * Règle de Jérôme (A45, 29/11/2026) : aucun texte ne parle du bouton ni du bandeau « Annuler » (le bandeau de 8 secondes reste, on n'en parle pas).
 */
export function texteConfirmationEnregistrement(sortants, defaite, suggestionsValidees = 0) {
  const refus = sortants.filter((s) => s.action === 'refuser').length
  const libres = sortants.length - refus
  const phraseLibres = (n) => (n > 1 ? `${n} articles redeviennent à rapprocher` : '1 article redevient à rapprocher')
  const phraseRefus = (n) => (n > 1 ? `${n} suggestions de l’IA sont refusées` : '1 suggestion de l’IA est refusée')
  const phraseSorties = (n) => (n > 1 ? `${n} articles fournisseurs sortent de l’article interne` : '1 article fournisseur sort de l’article interne')
  let t
  // 30/11/2026 (Jérôme) : un article « Sans équivalent » (association d'UN seul article validé, sans suggestion) n'est pas « un groupe » : on dit ce qu'il devient.
  if (estSansEquivalentDefait(sortants, defaite)) t = TEXTE_SANS_EQUIVALENT_DEFAIT
  // A45 : « Le groupe sera défait : 2 articles redeviennent à rapprocher. » (avec le vrai nombre ; 30/11/2026 : « à rapprocher » au lieu de « libres »).
  else if (defaite && refus === 0) t = `L’article interne sera défait : ${phraseLibres(libres)}.`
  else if (defaite && libres === 0) t = `L’article interne sera défait : ${refus > 1 ? `les ${refus} suggestions de l’IA sont refusées` : '1 suggestion de l’IA est refusée'}.`
  else if (defaite) t = `L’article interne sera défait : ${phraseLibres(libres)}, ${phraseRefus(refus)}.`
  else t = `${[libres > 0 ? phraseSorties(libres) : '', refus > 0 ? (refus > 1 ? `${refus} suggestions de l’IA décochées sont refusées` : '1 suggestion de l’IA décochée est refusée') : ''].filter(Boolean).join(' ; ')}.`.replace(/^./, (c) => c.toUpperCase())
  if (suggestionsValidees > 0) t += suggestionsValidees > 1 ? ` ${suggestionsValidees} suggestions cochées sont validées.` : ' 1 suggestion cochée est validée.'
  return t
}

/**
 * A75 (point 7, oui de Jérôme du 30/11) : la PREMIÈRE phrase de l'encadré de confirmation dit où on arrive, avant le détail (texteConfirmationEnregistrement, inchangé) :
 * « Après « Enregistrer » : groupe de N. » (N = articles cochés : ceux qui restent liés, les suggestions validées et les articles libres ajoutés du même clic),
 * ou rien quand l'association est défaite (30/11/2026 : la phrase « Le groupe sera défait : … » suffit). Règle A45 : aucun mot sur « Annuler ».
 */
export function texteResultatEnregistrement(etat) {
  // 30/11/2026 (Jérôme) : association défaite : plus de « l’association est défaite. » devant « Le groupe sera défait : … » (ça se répétait) ; la phrase de confirmation suffit.
  if (etat.defaite) return ''
  return `Après « Enregistrer » : article interne de ${etat.nbCoches} articles fournisseurs.`
}

/** A75 (point 6) : étiquettes d'effet, lues dans le résultat de etatAssociation (aucune règle nouvelle). */
export const EFFETS_CASES = Object.freeze({ libre: 'redevient à rapprocher', refusee: 'sera refusée', validee: 'sera validé' })
/**
 * A75 (point 6, oui de Jérôme du 30/11) : l'effet de chaque case, dit sur sa ligne AVANT « Enregistrer ». Map(id d'article → { sorte, texte }) :
 *  - sortant `dissocier` (lien validé décoché, ou tout lien validé d'une association défaite) → « redevient à rapprocher » (30/11/2026, au lieu de « va redevenir libre ») ;
 *  - sortant `refuser` (suggestion de l'IA décochée, ou toute suggestion d'une association défaite) → « sera refusée » ;
 *  - suggestion de l'IA restée cochée (dans `aEnvoyer`, association non défaite) → « sera validé » ;
 *  - sinon rien (lien validé inchangé, article déjà « Enregistré », article libre coché ou décoché).
 */
export function effetsDesCases(etat) {
  const effets = new Map()
  for (const s of etat.sortants ?? []) {
    const sorte = s.action === 'dissocier' ? 'libre' : 'refusee'
    effets.set(s.x.article.id, { sorte, texte: EFFETS_CASES[sorte] })
  }
  if (!etat.defaite) {
    for (const a of etat.aEnvoyer ?? []) if (a.suggestion === true && !effets.has(a.id)) effets.set(a.id, { sorte: 'validee', texte: EFFETS_CASES.validee })
  }
  return effets
}

/** Ce qui a déjà été écrit pendant « Enregistrer » (renommage, validations) : dit quand la sortie échoue ensuite, pour ne jamais prétendre que rien n'a été fait. */
export function resumeDejaFait(renomme, nbValides, nom) {
  const parts = []
  if (renomme) parts.push(messageReferenceRenommee(nom))
  if (nbValides > 0) parts.push(nbValides > 1 ? `${nbValides} articles fournisseurs sont validés.` : '1 article fournisseur est validé.')
  return parts.join(' ')
}

/** Renomme l'article interne si le nom a changé. `nom_pris` : le serveur refuse (autre article interne du même nom), rien d'autre n'est à envoyer ; toute autre erreur remonte. */
export async function renommerSiBesoin(renommer, id, nom, nomEnregistre) {
  if (nomPropre(nom) === nomEnregistre) return 'inchange'
  try { await renommer(id, nomPropre(nom)) } catch (e) { if (estNomDejaPris(e)) return 'nom_pris'; throw e }
  return 'renomme'
}
/** A45 (29/11/2026) : message après « Enregistrer » : « 2 articles rapprochés. » (le nombre d'articles de l'association). */
export const messageArticlesRapproches = (n) => (n > 1 ? `${n} articles rapprochés.` : '1 article rapproché.')
/** Message final : le renommage réussi (même lors d'un premier essai interrompu) reste mentionné. `nbArticles` : articles de l'association après l'enregistrement. */
export function messageFinal(renomme, nom, nbEcrits, nbArticles = 0) {
  const fait = nbArticles > 0 ? messageArticlesRapproches(nbArticles) : MESSAGE_ASSOCIATION_ENREGISTREE
  if (!renomme) return fait
  return nbEcrits === 0 ? messageReferenceRenommee(nom) : `${messageReferenceRenommee(nom)} ${fait}`
}
/** A45 : un article interne qui porte déjà ce nom. Sans aucun article relié, il sera réutilisé ; sinon on dit combien il en a. */
export const texteReferenceExistante = (existante, nbArticles) => (nbArticles > 0
  ? `« ${existante.nom} » existe déjà avec ${nbArticles > 1 ? `${nbArticles} articles` : '1 article'}.`
  : `« ${existante.nom} » existe déjà, sans article : il sera réutilisé (unité : ${existante.unite_reference}).`)
/** « Annuler » de la dissociation interrompu en route : ce qui est revenu, ce qui ne l'est pas. */
export const messageAnnulationPartielle = (faits, total, raison) =>
  `${faits === 0 ? 'La sortie de l’article interne n’a pas pu être annulée' : `${faits} article${faits > 1 ? 's sont revenus' : ' est revenu'} sur ${total}, les autres non`} (${raison.replace(/\s*\.$/, '')}). Regarde la liste à jour : un article peut être resté seul.`

/** Message quand la sortie s'arrête en route : ce qui est fait le reste. */
export function messageSortieInterrompue(faits, total, designationEnEchec, raison, dejaFait = '') {
  const sorti = `${faits} article${faits > 1 ? 's' : ''} sur ${total} ${faits > 1 ? 'sont sortis' : 'est sorti'} de l’article interne.`
  const tete = faits === 0 ? (dejaFait ? `${dejaFait} Aucun article n’est sorti de l’article interne.` : 'Rien n’a été fait.') : `${dejaFait ? `${dejaFait} ` : ''}${sorti}`
  return `${tete} « ${designationEnEchec} » n’a pas pu sortir (${raison.replace(/\s*\.$/, '')}). Regarde la liste à jour${faits > 0 ? ' : un article peut être resté seul dans l’article interne' : ''}, puis réessaie.`
}

export const MESSAGE_ASSOCIATION_ENREGISTREE = 'Article interne enregistré.'

/**
 * Retire des articles des bandeaux « Annuler » encore en mémoire (articles validés ou repris entre-temps). Deux sortes de bandeaux (défaut A37 du 29/11/2026) :
 * refus `{ ids: [id…] }` et dissociation `{ items: [{ id, referenceId, coefficient }…] }`. Avant, seul `ids` était lu : après une dissociation, le clic suivant
 * plantait (« Cannot read properties of undefined (reading 'filter') ») alors que les articles étaient déjà sortis.
 */
export function retirerDesBandeaux(bandeaux, ids) {
  for (const b of bandeaux) {
    if (Array.isArray(b.ids)) b.ids = b.ids.filter((i) => !ids.includes(i))
    if (Array.isArray(b.items)) b.items = b.items.filter((i) => !ids.includes(i.id))
  }
}
export const TEXTE_PRIX_VILLES_INDISPONIBLES = 'Villes indisponibles'

// ------------------------------------------------------------------ villes d'achat

/** Une ligne lue dans `v_td_prix_lignes` (colonnes explicites) : l'article, l'agence et la ville de la facture. */

/** Villes (ou agences) d'achat distinctes de chaque article : le nom de l'agence s'il existe, sinon la ville. */
export function villesParArticle(lignes) {
  const res = {}
  for (const l of lignes) {
    const id = l.article_fournisseur_id
    const lieu = l.nom_agence?.trim() || l.ville?.trim()
    if (!id || !lieu) continue
    const deja = res[id] ?? (res[id] = [])
    if (!deja.some((v) => v.toLowerCase() === lieu.toLowerCase())) deja.push(lieu)
  }
  for (const id of Object.keys(res)) res[id].sort((a, b) => a.localeCompare(b, 'fr'))
  return res
}

/** Comparaison des prix dans la fenêtre : badge « Le moins cher » et bandeau d'écart (décision du 24/11/2026). */

export const TEXTE_MEME_PRIX = 'Même prix pour tous les articles.'
export const TEXTE_BADGE_MOINS_CHER = 'Le moins cher'

/**
 * Compare le prix par unité de l'article interne (dernier prix HT du fournisseur ramené par le coefficient, même formule que le message de prix : `prixRamene`).
 * `derniersNets` (D16) : Map id → dernier prix net sur 12 mois (celui de la carte) ; absent = `stats.dernierPrix`.
 * Ne comptent que les articles cochés qui ont un prix ET un coefficient valide ; moins de 2 comparables = rien (null).
 */
export function comparerPrix(xs, saisies, derniersNets = null) {
  const prix = []
  for (const x of xs) {
    const s = saisies[x.article.id]
    if (!s?.coche) continue
    const v = verifierCoefficient(s.coefficient)
    if (v.valeur === undefined || v.valeur === null) continue
    // D16 : le dernier prix de la carte (dernier jour d'achat sur 12 mois) quand il est lu, sinon le dernier prix connu de la liste.
    const net = derniersNets?.get(x.article.id) ?? x.stats.dernierPrix
    const p = prixRamene(net, v.valeur)
    if (p === null || !(p > 0)) continue
    prix.push({ id: x.article.id, p })
  }
  if (prix.length < 2) return null
  const min = Math.min(...prix.map((a) => a.p))
  const max = Math.max(...prix.map((a) => a.p))
  // Millionièmes d'euro entiers, multiplier avant de diviser : un demi exact (31,25 %) doit s'écrire « 31,3 % ».
  const base = Math.round(min * 1e6)
  const pourcent = ((Math.round(max * 1e6) - base) * 100) / base
  const egal = pourcent < SEUIL_EGALITE_POURCENT
  const moinsChers = prix.filter((a) => egal || ((a.p - min) / min) * 100 < SEUIL_EGALITE_POURCENT).map((a) => a.id)
  // C9 : l'article le moins cher et le plus cher comparés (le premier dans l'ordre de la liste à prix égal), et tous les articles comparés : pour choisir le surcoût de la base.
  return { moinsChers, egal, ecart: max - min, pourcent, decimales: decimalesPrix(min), idMin: prix.find((a) => a.p === min).id, idMax: prix.find((a) => a.p === max).id, ids: prix.map((a) => a.id) }
}

/**
 * C9 (dessin validé par Jérôme le 30/11/2026, point 1) : la bande de l'écart est rouge à partir du MÊME seuil que la colonne « Écart » de Prix et hausses
 * (SEUIL_ECART_FORT, achatscommun/ecarts.js : 5 %), sinon verte comme avant. Des prix égaux restent verts.
 */
// Relecture Fable : le seuil se juge sur le pourcentage AFFICHÉ (arrondi à 0,1 %, pourcentFr) : « 5,0 % » est toujours rouge, même pour 4,96 %.
export const bandeEcartForte = (c) => !!c && !c.egal && ecartFort(Math.round(c.pourcent * 10) / 10)

/**
 * C9 (point 2) : le surcoût sur un an au même volume, CALCULÉ PAR LA BASE (v_hausses_cartes.surcout_an = quantité de la période × (dernier prix − dernier prix
 * du moins cher du groupe) × 12 ÷ période, pour CHAQUE article plus cher que le moins cher). Relecture Fable (décision prise seul, GO NUIT du 30/11) : la ligne dit
 * le surcoût du GROUPE = la SOMME des `surcout_an` de la base des articles de la fenêtre dont le moins cher est celui de la bande (aucun calcul de prix dans le
 * navigateur : une somme de chiffres de la base), puis l'arrondi de Prix et hausses. Seulement si la base compare EXACTEMENT les mêmes prix que la bande :
 *  - tous les articles de la fenêtre sont des liens VALIDÉS vers l'article interne de la fenêtre, cochés, avec leur coefficient enregistré (rien à envoyer, personne
 *    ne sort) : la base ne connaît le groupe que par les rapprochements validés et leurs coefficients (une suggestion de l'IA ou un coefficient tapé n'y est pas encore) ;
 *  - le moins cher de la base pour l'article le plus cher est le moins cher de la bande ;
 *  - la base calcule sur la même période que l'écran (`periode` : 12 ou 24 mois ; absent = pas de contrôle).
 * Sinon (ou sans ligne de la base, ou un montant qui s'arrondit à 0 €) : null, la ligne n'est pas montrée. `cartes` : Map id d'article → ligne de v_hausses_cartes.
 */
export function surcoutDuGroupe(o) {
  const b = bilanSurcoutGroupe(o)
  return b && b.raison === null ? b.montant : null
}
/** Même texte et même format que la phrase du surcoût de Prix et hausses (phraseSurcout de tableauachats/hausses-logique.js). */
export const texteSurcoutGroupe = (montant) => `Surcoût sur un an au même volume : ≈ ${formater(montant, 'euros0')}`

/**
 * C12 (PR 2, règle de Jérôme du 01/12/2026 « on ne cache jamais une ligne », Q8) : les cas où la ligne du surcoût du groupe était cachée ont maintenant chacun
 * leur texte (cas G1 à G5 du brief C12, section 6.6 ; textes proposés, à montrer à Jérôme avec les captures CS-25). `court` : le même cas dans une puce de la
 * boîte jaune (après « au dernier prix : »). `lecture` (décision prise seul) : pendant la lecture de la base, comme le « … » des chiffres des cartes.
 */
/** Règle du 02/12/2026 (« – » suivi d'un ⓘ) : les raisons qui disent que le surcoût du groupe MANQUE ; G1 (« se calculera après « Enregistrer » ») et G5 (« 0 € ») sont des informations. */
export const RAISONS_MANQUE_GROUPE = Object.freeze(['G2', 'G3', 'G4']);
/** Le libellé écrit devant le « – ⓘ » du surcoût du groupe (une ligne de bandeau n'a pas d'en-tête de colonne). */
export const LIBELLE_SURCOUT_GROUPE = 'Surcoût sur un an : ';
/** La lecture du surcoût a ÉCHOUÉ (ce n'est pas « pas assez de données ») : les mêmes mots que la carte de Prix et hausses. */
export const BULLE_SURCOUT_GROUPE_NON_LU = 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.';
export const RAISONS_GROUPE = Object.freeze({
  G1: Object.freeze({ code: 'G1', texte: 'Surcoût sur un an : se calculera après « Enregistrer »', court: 'se calculera après « Enregistrer »' }),
  G2: Object.freeze({ code: 'G2', texte: 'Surcoût sur un an : pas assez de données pour le calculer (prix pas encore à jour)', court: 'pas assez de données pour le calculer (prix pas encore à jour)' }),
  G3: Object.freeze({ code: 'G3', texte: 'Surcoût sur un an : pas assez de données pour le calculer (période différente)', court: 'pas assez de données pour le calculer (période différente)' }),
  G4: Object.freeze({ code: 'G4', texte: 'Surcoût sur un an : pas assez de données pour le calculer', court: 'pas assez de données pour le calculer' }),
  G5: Object.freeze({ code: 'G5', texte: 'Surcoût sur un an : 0 €', court: '0 €' }),
  G6: Object.freeze({ code: 'G6', texte: 'pas assez de données pour le calculer (moins cher hors de l’article interne)', court: 'pas assez de données pour le calculer (moins cher hors de l’article interne)' }),
  lecture: Object.freeze({ code: 'lecture', texte: TEXTE_SURCOUT_LECTURE, court: '…' }), // même texte que la carte de Prix et hausses (Q65)
})

/**
 * C12 (PR 2) : le bilan de la ligne du surcoût du groupe : { raison, texte, montant, total, retenus } ou null quand il n'y a pas de bande (pas de comparaison).
 * Mêmes conditions de calcul que C9 (voir surcoutDuGroupe) ; au lieu de null, un code de raison (RAISONS_GROUPE) :
 *  - G1 : la base ne compare pas encore la même chose que la fenêtre (groupe pas enregistré, case décochée, suggestion, coefficient changé, article qui sort, rien d'envoyé) ;
 *  - G5 : prix égaux dans la bande (décision prise seul : rien de plus cher, donc 0 €), ou total arrondi à 0 € ;
 *  - G4 : lecture de la base en échec (`cartes` null) ou aucune ligne de la base pour l'article le plus cher ; `cartes` undefined : lecture en cours (« … ») ;
 *  - G2 : le moins cher de la base n'est pas celui de la bande ; G3 : la base calcule sur une autre période.
 * `retenus` : les articles dont le surcoût entre dans la somme (leur moins cher est celui de la bande) ; `total` : la somme exacte ; `montant` : son arrondi.
 */
export function bilanSurcoutGroupe({ comparaison, cartes, etat, xs, saisies, refId, periode }) {
  if (!comparaison) return null
  const raison = (code) => ({ raison: code, texte: RAISONS_GROUPE[code].texte, montant: null, total: null, retenus: [] })
  if (!refId || !etat) return raison('G1')
  if (etat.aEnvoyer.length > 0 || etat.sortants.length > 0 || etat.coefficientsChanges.length > 0) return raison('G1')
  if (!xs.every((x) => (saisies[x.article.id]?.coche ?? true) && estLienValide(x, refId))) return raison('G1')
  if (comparaison.egal) return { ...raison('G5'), montant: 0, total: 0 }
  if (cartes === undefined) return raison('lecture')
  if (!cartes) return raison('G4')
  const c = cartes.get(comparaison.idMax)
  if (!c) return raison('G4')
  if (c.article_moins_cher_id !== comparaison.idMin || c.article_reference_id !== refId) return raison('G2')
  if (periode !== undefined && c.periode_mois !== periode) return raison('G3')
  const plusChers = xs.map((x) => cartes.get(x.article.id)).filter((k) => k && k.article_moins_cher_id === comparaison.idMin && k.article_reference_id === refId && Number.isFinite(k.surcout_an))
  const total = Math.round(plusChers.reduce((t, k) => t + k.surcout_an * 100, 0)) / 100
  const montant = arrondiSurcout(total)
  if (!(montant > 0)) return { ...raison('G5'), montant: 0, total }
  return { raison: null, texte: texteSurcoutGroupe(montant), montant, total, retenus: plusChers.map((k) => String(k.article_fournisseur_id)) }
}

/**
 * C12 (PR 2, correction Fable I8 du brief) : les lignes de v_hausses_calcul_surcout que la boîte jaune additionne. Un article dont le moins cher (au dernier prix,
 * ou au prix moyen) n'est PAS dans la fenêtre garde sa ligne, mais sans ce montant (cas G6 : « pas assez de données pour le calculer (moins cher hors du groupe) »),
 * et n'entre pas dans le total. `calculs` : Map id → ligne brute ; `ids` : les articles de la fenêtre. Rend { lignes, horsDernier: Set, horsMoyen: Set }.
 */
export function calculsDuGroupe(calculs, ids) {
  const dans = new Set((ids ?? []).map(String))
  const horsDernier = new Set(), horsMoyen = new Set()
  const lignes = []
  for (const id of dans) {
    const r = calculs?.get(id)
    if (!r) continue
    let x = r
    if (r.article_moins_cher_id && !dans.has(String(r.article_moins_cher_id)) && r.surcout_an !== null && r.surcout_an !== undefined) {
      horsDernier.add(id); x = { ...x, ecart_unitaire: null, surcout_an: null, surcout_periode: null, prix_moins_cher: null }
    }
    if (r.article_moins_cher_moyen_id && !dans.has(String(r.article_moins_cher_moyen_id)) && r.surcout_an_moyen !== null && r.surcout_an_moyen !== undefined) {
      horsMoyen.add(id); x = { ...x, ecart_unitaire_moyen: null, surcout_an_moyen: null, surcout_periode_moyen: null, prix_moyen: null }
    }
    lignes.push(x)
  }
  return { lignes, horsDernier, horsMoyen }
}

/**
 * C9 (point 3, dessin validé) : UNE phrase au-dessus des boutons dit ce que fera « Enregistrer », à la place des petites lignes de chaque carte (« sera validé »,
 * « sera refusée », « redevient à rapprocher ») : « En enregistrant : 2 suggestions de l’IA seront validées. ». Les articles qui sortent sont nommés par leur
 * lettre (« (B) »), comme sur leur carte, grisée quand elle est décochée. `effets` : effetsDesCases ; `lettreDe(id)` : la lettre de la carte ('' = sans lettre) ;
 * `faits` : articles déjà « Enregistré » (sans effet). Rien à dire : ''.
 */
export function phraseEnregistrement(effets, lettreDe = () => '', faits = []) {
  const par = { validee: [], refusee: [], libre: [] }
  for (const [id, e] of effets) if (!faits.includes(id) && par[e.sorte]) par[e.sorte].push(id)
  const lettres = (ids) => { const l = ids.map((id) => lettreDe(id)).filter(Boolean).sort(); return l.length > 0 ? ` (${l.join(', ')})` : '' }
  const n = (k) => par[k].length
  const parts = [
    n('validee') > 0 ? (n('validee') > 1 ? `${n('validee')} suggestions de l’IA seront validées` : '1 suggestion de l’IA sera validée') : '',
    n('libre') > 0 ? `${n('libre') > 1 ? `${n('libre')} articles redeviendront à rapprocher` : '1 article redeviendra à rapprocher'}${lettres(par.libre)}` : '',
    n('refusee') > 0 ? `${n('refusee') > 1 ? `${n('refusee')} suggestions de l’IA seront refusées` : '1 suggestion de l’IA sera refusée'}${lettres(par.refusee)}` : '',
  ].filter(Boolean)
  if (parts.length === 0) return ''
  const liste = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}`
  return `En enregistrant : ${liste}.`
}

/** Texte du bandeau de synthèse sous la liste. `unite` = unité de l'article interne. */
export function texteComparaison(c, unite) {
  if (c.egal) return TEXTE_MEME_PRIX
  const e = eurosPrix(c.ecart, c.decimales === 2 && c.ecart < 0.005 ? 4 : c.decimales)
  return `Écart entre le moins cher et le plus cher : ${e} ${parUnite(unite) || 'par unité'}, soit ${pourcentFr(c.pourcent)}`
}
