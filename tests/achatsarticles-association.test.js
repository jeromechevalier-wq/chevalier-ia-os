// Module Articles : logique de la fenêtre « Association », convertie du dépôt d'origine SANS changer les cas ni les valeurs.
import { describe, it } from 'node:test'
import { expect } from './fixtures/achats/attendre.js'
import { TEXTE_NOM_DEJA_PRIS, construireListe, } from '../js/modules/achatsarticles/logique.js'
import {
  estLienValide, etatAssociation, MESSAGE_ASSOCIATION_ENREGISTREE, messageAnnulationPartielle, messageFinal, messageSortieInterrompue, nomPropose, planEnregistrement, renommerSiBesoin, TEXTE_COCHE_DEUX, TEXTE_CORRECTION_PRIX_PLURIEL, saisiesDepart, texteConfirmationEnregistrement,
  resumeDejaFait, texteReferenceExistante, TEXTE_RIEN_A_ENREGISTRER, retirerDesBandeaux, uniteDeCreation, villesParArticle, memeUnite, uniteComparable,
  effetsDesCases, texteResultatEnregistrement, TEXTE_ARTICLE_LIBRE_SEUL, estSansEquivalentDefait, TEXTE_SANS_EQUIVALENT_DEFAIT, BOUTON_SANS_EQUIVALENT_DEFAIT,
  comparerPrix, bandeEcartForte, surcoutDuGroupe, texteSurcoutGroupe, phraseEnregistrement, bilanSurcoutGroupe, calculsDuGroupe, RAISONS_GROUPE,
} from '../js/modules/achatsarticles/association.js'
import * as ecarts from '../js/modules/achatscommun/ecarts.js'
import * as prixTableau from '../js/modules/tableauachats/prix.js'
import * as haussesTableau from '../js/modules/tableauachats/hausses-logique.js'

const art = (id, designation, f = 'ALPHA', unite = 'sac') => ({ id, fournisseur_id: `f-${f}`, reference: `R-${id}`, designation, unite, fournisseurs: { nom: f } })
const ref = (id, nom) => ({ id, nom, unite_reference: 'sac', actif: true })
const rap = (af, ar, k, valide) => ({ article_fournisseur_id: af, article_reference_id: ar, coefficient: k, valide_le: valide ? '2026-11-20' : null, suggere_par_ia: !valide })

// Association de 3 suggérée (s1 s2 s3), association de 2 validée (v1 v2), association mixte (m1 validé, m2 suggéré), deux libres (l1 l2).
const articles = [art('w1', 'Mur 1'), art('w2', 'Mur 2', 'BETA'), art('w3', 'Mur 3', 'GAMMA'), art('o1', 'Seul validé'), art('s1', 'Sable 0/4'), art('s2', 'Sable lavé', 'BETA'), art('s3', 'Sable fin', 'GAMMA'), art('v1', 'Colle carrelage'), art('v2', 'Colle C2', 'BETA'),
  art('m1', 'Fer HA10'), art('m2', 'Fer HA 10 barre', 'BETA'), art('l1', 'Parpaing 20', 'ALPHA', 'u'), art('l2', 'Parpaing 20 cm', 'BETA', 'u')]
const refs = [ref('R-mur', 'Mur'), ref('R-seul', 'Seul'), ref('R-sable', 'Sable'), ref('R-colle', 'Colle'), ref('R-fer', 'Fer')]
const raps = [rap('w1', 'R-mur', 1, true), rap('w2', 'R-mur', 1, true), rap('w3', 'R-mur', 1, true), rap('o1', 'R-seul', 1, true), rap('s1', 'R-sable', 1, false), rap('s2', 'R-sable', 2, false), rap('s3', 'R-sable', 1, false), rap('v1', 'R-colle', 1, true), rap('v2', 'R-colle', 0.5, true), rap('m1', 'R-fer', 1, true), rap('m2', 'R-fer', 1, false)]
const liste = construireListe(articles, raps, refs, new Map())
const de = (...ids) => ids.map((id) => liste.find((x) => x.article.id === id))
const decoche = (s, ...ids) => ({ ...s, ...Object.fromEntries(ids.map((id) => [id, { ...s[id], coche: false }])) })

describe('A1 : ouverture, tout est coché, rien à sortir', () => {
  it('A1 : toutes les cases sont cochées au départ, rien n’est décoché, le message est vide, aucun article ne sort et « Enregistrer » est possible', () => {
    const xs = de('s1', 's2', 's3')
    const e = etatAssociation(xs, saisiesDepart(xs))
    expect(e.nbCoches).toBe(3)
    expect(e.decochees).toEqual([])
    expect(e.message).toBe('')
    expect(e.sortants).toEqual([])
    expect(e.enregistrerPossible).toBe(true)
  })
  it('A1 : les coefficients de départ sont ceux des liens ; un article libre est vide (on ne devine jamais)', () => {
    expect(saisiesDepart(de('s2', 'l1'))).toEqual({ s2: { coche: true, coefficient: '2' }, l1: { coche: true, coefficient: '' } })
  })
})

describe('A2 : décocher un article lié = une sortie, faite par « Enregistrer »', () => {
  it('A2 : dès qu’un article lié est décoché, « Enregistrer » est actif (il fait aussi la sortie) : un article sort', () => {
    const xs = de('s1', 's2', 's3')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 's3'))
    expect(e.sortants).toHaveLength(1)
    expect(e.enregistrerPossible).toBe(true)
  })
  it('A2 : un article LIBRE décoché n’est simplement pas ajouté : aucune sortie, « Enregistrer » reste possible', () => {
    const xs = de('v1', 'v2', 'l1')
    const s = decoche({ ...saisiesDepart(xs), l1: { coche: true, coefficient: '1' } }, 'l1')
    const e2 = etatAssociation(xs, s)
    expect(e2.sortants).toEqual([])
    expect(e2.enregistrerPossible).toBe(true)
  })
})

describe('A3 : association de 3, décocher un article', () => {
  it('A3 : il sort et il en reste 2 ; seul cet article est refusé (suggestion) ; le message le dit', () => {
    const xs = de('s1', 's2', 's3')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 's2'))
    expect(e.defaite).toBe(false)
    expect(e.sortants.map((s) => [s.x.article.id, s.action])).toEqual([['s2', 'refuser']])
    expect(e.message).toContain('Les articles fournisseurs décochés sortent de l’article interne. Il reste 2 articles fournisseurs.')
    expect(e.message).toContain('suggestions de l’IA')
  })
  it('A3 : un lien VALIDÉ qui sort est dissocié (association validée de 3, le message ne parle pas de suggestion)', () => {
    const xs = de('w1', 'w2', 'w3')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 'w2'))
    expect(e.sortants.map((s) => [s.x.article.id, s.action])).toEqual([['w2', 'dissocier']])
    expect(e.message).toBe('Les articles fournisseurs décochés sortent de l’article interne. Il reste 2 articles fournisseurs.')
  })
  it('A3 : on compte les articles DÉJÀ LIÉS qui restent, pas les libres : association validée de 2 + 1 libre coché, décocher un validé = association DÉFAITE (les deux sortent)', () => {
    const xs = [...de('v1', 'v2'), ...de('l1')]
    const base = { ...saisiesDepart(xs), l1: { coche: true, coefficient: '1' } }
    const e = etatAssociation(xs, decoche(base, 'v1'))
    expect(e.defaite).toBe(true)
    expect(e.message).toBe('') // A45 : un seul texte, celui de l'encadré de confirmation
    expect(e.sortants.map((s) => s.x.article.id).sort()).toEqual(['v1', 'v2'])
  })
  it('A3 : association validée de 3 + 1 libre, décocher un validé : il reste 2 liés, un seul sort ; le libre compte dans « Il reste 3 articles »', () => {
    const xs = [...de('w1', 'w2', 'w3'), ...de('l1')]
    const e = etatAssociation(xs, decoche({ ...saisiesDepart(xs), l1: { coche: true, coefficient: '1' } }, 'w3'))
    expect(e.defaite).toBe(false)
    expect(e.sortants.map((s) => s.x.article.id)).toEqual(['w3'])
    expect(e.message).toContain('Les articles fournisseurs décochés sortent de l’article interne. Il reste 3 articles fournisseurs.')
  })
})

describe('A4 : association de 2, décocher un article', () => {
  it('A4 : l’association est défaite : les deux sortent (un seul bout ne reste jamais) ; seul l’encadré de confirmation le dit (A45-3)', () => {
    const xs = de('v1', 'v2')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 'v1'))
    expect(e.defaite).toBe(true)
    expect(e.message).toBe('')
    expect(texteConfirmationEnregistrement(e.sortants, e.defaite)).toBe('L’article interne sera défait : 2 articles redeviennent à rapprocher.')
    expect(e.sortants.map((s) => s.x.article.id).sort()).toEqual(['v1', 'v2'])
    expect(e.sortants.every((s) => s.action === 'dissocier')).toBe(true)
  })
  it('A4 : décocher les deux = même résultat ; confirmation écrite au pluriel', () => {
    const xs = de('v1', 'v2')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 'v1', 'v2'))
    expect(e.defaite).toBe(true)
    expect(e.sortants).toHaveLength(2)
    expect(texteConfirmationEnregistrement(e.sortants, e.defaite)).toBe('L’article interne sera défait : 2 articles redeviennent à rapprocher.')
  })
})

describe('A5 : « Enregistrer » grisé avec moins de 2 articles cochés', () => {
  it('A5 : deux articles libres cochés = possible ; un seul coché = grisé ; coefficient vide ou faux = grisé', () => {
    const xs = de('l1', 'l2')
    const s = { l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } }
    expect(etatAssociation(xs, s).enregistrerPossible).toBe(true)
    expect(etatAssociation(xs, decoche(s, 'l2')).enregistrerPossible).toBe(false)
    expect(etatAssociation(xs, { ...s, l2: { coche: true, coefficient: '' } }).enregistrerPossible).toBe(false)
    const faux = etatAssociation(xs, { ...s, l2: { coche: true, coefficient: '-3' } })
    expect(faux.enregistrerPossible).toBe(false)
    expect(faux.erreurs.l2).toMatch(/plus grand que zéro/)
  })
  it('A5 : à la création le coefficient des articles libres est VIDE : « Enregistrer » est grisé tant qu’il n’est pas saisi', () => {
    const xs = de('l1', 'l2')
    expect(etatAssociation(xs, saisiesDepart(xs)).enregistrerPossible).toBe(false)
  })
})

describe('A6 : nom pris et nom proposé', () => {
  it('A6 : le nom proposé à la création est la désignation du premier article ; l’unité est celle du premier (commune ou à saisir)', () => {
    expect(nomPropose(de('l1', 'l2'))).toBe('Parpaing 20')
    expect(uniteDeCreation(de('l1', 'l2'))).toEqual({ unite: 'u', commune: true })
    expect(uniteDeCreation([...de('l1'), ...de('s1')]).commune).toBe(false)
  })
})

describe('A7 : association qui mélange liens validés et suggestions de l’IA', () => {
  it('A7 : tout est coché à l’ouverture ; « Enregistrer » écrit la suggestion cochée (validée par la personne) et ne renvoie pas le lien déjà validé et inchangé', () => {
    const xs = de('m1', 'm2')
    expect(estLienValide(xs[0])).toBe(true)
    expect(estLienValide(xs[1])).toBe(false)
    const e = etatAssociation(xs, saisiesDepart(xs))
    expect(e.nbCoches).toBe(2)
    expect(e.aEnvoyer.map((l) => l.id)).toEqual(['m2'])
    expect(e.coefficientsChanges).toEqual([])
    expect(e.enregistrerPossible).toBe(true)
  })
  it('A7 : un coefficient changé sur un lien VALIDÉ demande confirmation et est renvoyé ; un article déjà écrit n’est jamais renvoyé', () => {
    const xs = de('m1', 'm2')
    const s = { ...saisiesDepart(xs), m1: { coche: true, coefficient: '2' } }
    const e = etatAssociation(xs, s)
    expect(e.coefficientsChanges.map((x) => x.article.id)).toEqual(['m1'])
    expect(e.aEnvoyer.map((l) => l.id).sort()).toEqual(['m1', 'm2'])
    expect(etatAssociation(xs, s, ['m2']).aEnvoyer.map((l) => l.id)).toEqual(['m1'])
  })
  it('A7 : décocher une suggestion = « refuser » (réversible), décocher un lien validé = « dissocier »', () => {
    // Association de 2 (m1 validé, m2 suggéré) : décocher l'un défait tout, chaque lien reçoit SON action.
    const xs = de('m1', 'm2')
    expect(etatAssociation(xs, decoche(saisiesDepart(xs), 'm2')).sortants.map((s) => [s.x.article.id, s.action])).toEqual([['m1', 'dissocier'], ['m2', 'refuser']])
    // Association de 3 suggérée : décocher un = refuser.
    const ys = de('s1', 's2', 's3')
    expect(etatAssociation(ys, decoche(saisiesDepart(ys), 's1')).sortants.map((s) => s.action)).toEqual(['refuser'])
  })
})

describe('villes et prix, messages', () => {
  it('villes : le nom de l’agence s’il existe, sinon la ville ; valeurs distinctes ; lignes vides ignorées', () => {
    const v = villesParArticle([
      { article_fournisseur_id: 'a', nom_agence: null, ville: 'Manosque' }, { article_fournisseur_id: 'a', nom_agence: null, ville: 'manosque' },
      { article_fournisseur_id: 'a', nom_agence: 'Agence Nord', ville: 'Digne' }, { article_fournisseur_id: 'b', nom_agence: ' ', ville: null }, { article_fournisseur_id: null, nom_agence: 'X', ville: 'Y' },
])
    expect(v).toEqual({ a: ['Agence Nord', 'Manosque'] })
  })
  it('messages : enregistrée, sortie interrompue (ce qui est fait est dit)', () => {
    expect(MESSAGE_ASSOCIATION_ENREGISTREE).toBe('Article interne enregistré.')
    expect(messageSortieInterrompue(1, 3, 'Sable', 'Connexion impossible, réessaie.')).toBe('1 article sur 3 est sorti de l’article interne. « Sable » n’a pas pu sortir (Connexion impossible, réessaie). Regarde la liste à jour : un article peut être resté seul dans l’article interne, puis réessaie.')
    expect(messageAnnulationPartielle(1, 2, 'Panne.')).toBe('1 article est revenu sur 2, les autres non (Panne). Regarde la liste à jour : un article peut être resté seul.')
    expect(messageSortieInterrompue(0, 2, 'Sable', 'Panne.')).toMatch(/^Rien n’a été fait\./)
  })
})

describe('A2b : association à un seul article lié (décision prise seul : renommer et corriger restent possibles)', () => {
  it('A2b : une ligne, une case cochée : « Enregistrer » possible ; le coefficient changé est envoyé et demande confirmation ; rien ne se valide d’autre', () => {
    const xs = de('o1')
    const e = etatAssociation(xs, saisiesDepart(xs))
    expect(e.enregistrerPossible).toBe(true)
    expect(e.aEnvoyer).toEqual([])
    const e2 = etatAssociation(xs, { o1: { coche: true, coefficient: '2' } })
    expect(e2.enregistrerPossible).toBe(true)
    expect(e2.aEnvoyer.map((l) => l.id)).toEqual(['o1'])
    expect(e2.coefficientsChanges).toHaveLength(1)
  })
  it('A2b : dans tous les autres cas la règle « 2 cochés au moins » reste (deux lignes libres dont une décochée : pas assez d’articles pour une association)', () => {
    const xs = de('l1', 'l2')
    expect(etatAssociation(xs, decoche({ l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } }, 'l2')).enregistrerPossible).toBe(false)
  })
  it('A5b : moins de 2 cochés en création : un message général dit pourquoi', () => {
    const xs = de('l1', 'l2')
    const e = etatAssociation(xs, decoche({ l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } }, 'l2'))
    expect(e.aide).toBe(TEXTE_COCHE_DEUX)
    expect(e.enregistrerPossible).toBe(false)
  })
})

describe('A3b : après une panne en route, l’action suit l’état RELU et les articles déjà écrits', () => {
  it('A3b : une suggestion validée pendant la session (dans `faits`) est dissociée, jamais refusée', () => {
    const xs = de('s1', 's2')
    const s = decoche(saisiesDepart(xs), 's2')
    expect(etatAssociation(xs, s).sortants.map((x) => x.action)).toEqual(['refuser', 'refuser'])
    expect(etatAssociation(xs, s, ['s1']).sortants.map((x) => [x.x.article.id, x.action])).toEqual([['s1', 'dissocier'], ['s2', 'refuser']])
  })
  it('A3b : l’état relu fait foi (la suggestion est devenue un lien validé en base)', () => {
    const xs = de('s1', 's2')
    const relus = construireListe(articles, raps.map((r) => (r.article_fournisseur_id === 's1' ? { ...r, valide_le: '2026-11-24' } : r)), refs, new Map()).filter((x) => ['s1', 's2'].includes(x.article.id))
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 's2'), [], relus)
    expect(e.sortants.map((x) => [x.x.article.id, x.action])).toEqual([['s1', 'dissocier'], ['s2', 'refuser']])
  })
  it('A3b : création, 1 article écrit et 1 en échec, le restant décoché : une sortie existe (« Enregistrer » fait sortir l’article déjà écrit), le bouton n’est pas grisé', () => {
    const xs = de('l1', 'l2')
    const s = decoche({ l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } }, 'l2')
    const e = etatAssociation(xs, s, ['l1'])
    expect(e.enregistrerPossible).toBe(true)
    expect(e.defaite).toBe(true)
    expect(e.sortants.map((x) => [x.x.article.id, x.action])).toEqual([['l1', 'dissocier']])
  })
  it('A3b : création, 1 article écrit, 1 en échec, tout coché : « Enregistrer » réessaie seulement le restant', () => {
    const xs = de('l1', 'l2')
    const e = etatAssociation(xs, { l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } }, ['l1'])
    expect(e.enregistrerPossible).toBe(true)
    expect(e.aEnvoyer.map((l) => l.id)).toEqual(['l2'])
  })
})

describe('A6 : nom pris (logique exécutée)', () => {
  const pris = Object.assign(new Error('Ce nom existe déjà. Choisis un autre nom.'), { code: 'nom_deja_pris' })
  it('A6 : le serveur refuse le renommage : résultat « nom_pris », le message est « Ce nom existe déjà. Choisis un autre nom. »', async () => {
    const appels = []
    const r = await renommerSiBesoin(async (id, nom) => { appels.push(`${id}:${nom}`); throw pris }, 'R1', '  Sable  fin ', 'Sable')
    expect(r).toBe('nom_pris')
    expect(appels).toEqual(['R1:Sable fin'])
    expect(TEXTE_NOM_DEJA_PRIS).toBe('Ce nom existe déjà. Choisis un autre nom.')
  })
  it('A6 : nom inchangé = aucun appel ; renommage réussi = « renomme » ; une autre erreur remonte', async () => {
    let n = 0
    expect(await renommerSiBesoin(async () => { n++ }, 'R1', ' Sable ', 'Sable')).toBe('inchange')
    expect(n).toBe(0)
    expect(await renommerSiBesoin(async () => { n++ }, 'R1', 'Sable fin', 'Sable')).toBe('renomme')
    expect(n).toBe(1)
    await expect(renommerSiBesoin(async () => { throw new Error('Panne') }, 'R1', 'Autre', 'Sable')).rejects.toThrow('Panne')
  })
})

describe('textes de la fenêtre : vocabulaire, confirmation, message final', () => {
  it('A9 : la confirmation du coefficient est au pluriel pour plusieurs articles', () => {
    expect(TEXTE_CORRECTION_PRIX_PLURIEL).toMatch(/ces articles/)
    const xs = de('w1', 'w2')
    expect(etatAssociation(xs, { w1: { coche: true, coefficient: '2' }, w2: { coche: true, coefficient: '3' } }).coefficientsChanges).toHaveLength(2)
  })
  it('message final : le renommage réussi reste mentionné, même après un second essai', () => {
    expect(messageFinal(false, 'X', 2)).toBe('Article interne enregistré.')
    expect(messageFinal(true, 'Sable fin', 0)).toBe('Renommé en « Sable fin ».')
    expect(messageFinal(true, 'Sable fin', 1)).toBe('Renommé en « Sable fin ». Article interne enregistré.')
    // A45-1 : avec le nombre d'articles de l'association : « 2 articles rapprochés. »
    expect(messageFinal(false, 'X', 2, 2)).toBe('2 articles rapprochés.')
    expect(messageFinal(false, 'X', 1, 3)).toBe('3 articles rapprochés.')
    expect(messageFinal(true, 'Sable fin', 2, 2)).toBe('Renommé en « Sable fin ». 2 articles rapprochés.')
    expect(messageFinal(false, 'X', 1, 1)).toBe('1 article rapproché.')
  })
})

describe('P : plan d’écriture de « Enregistrer » (ordre unique : renommer, valider, sortir)', () => {
  const ids = (l) => l.map((x) => x.id)
  const sorts = (p) => p.sortir.map((x) => [x.x.article.id, x.action])
  it('P1 : 3 validés, décocher 1 : seul cet article sort (dissocié), les 2 autres restent, rien à valider', () => {
    const xs = de('w1', 'w2', 'w3')
    const p = planEnregistrement(xs, decoche(saisiesDepart(xs), 'w3'), [], xs, false)
    expect(p.defaite).toBe(false)
    expect(p.etapes).toEqual(['sortir'])
    expect(sorts(p)).toEqual([['w3', 'dissocier']])
    expect(p.valider).toEqual([])
  })
  it('P2 : 2 validés, décocher 1 : association défaite, sortie des 2 sans aucune validation, même avec un coefficient changé et un renommage', () => {
    const xs = de('v1', 'v2')
    const s = { ...decoche(saisiesDepart(xs), 'v1'), v2: { coche: true, coefficient: '3' } }
    const p = planEnregistrement(xs, s, [], xs, true)
    expect(p.defaite).toBe(true)
    expect(p.etapes).toEqual(['sortir'])
    expect(p.valider).toEqual([])
    expect(sorts(p)).toEqual([['v1', 'dissocier'], ['v2', 'dissocier']])
  })
  it('P3 : 2 validés + 1 libre coché, décocher un validé : défaite, le libre n’est pas ajouté', () => {
    const xs = [...de('v1', 'v2'), ...de('l1')]
    const s = decoche({ ...saisiesDepart(xs), l1: { coche: true, coefficient: '1' } }, 'v1')
    const p = planEnregistrement(xs, s, [], xs, false)
    expect(p.defaite).toBe(true)
    expect(p.valider).toEqual([])
    expect(sorts(p).map((x) => x[0]).sort()).toEqual(['v1', 'v2'])
    expect(etatAssociation(xs, s).enregistrerPossible).toBe(true)
  })
  it('P4 : renommage + sortie : l’ordre est renommer puis sortir', () => {
    const xs = de('w1', 'w2', 'w3')
    const p = planEnregistrement(xs, decoche(saisiesDepart(xs), 'w3'), [], xs, true)
    expect(p.etapes).toEqual(['renommer', 'sortir'])
  })
  it('P5 : suggestion décochée dans une association de 3 : elle est refusée (réversible)', () => {
    const xs = de('s1', 's2', 's3')
    const p = planEnregistrement(xs, decoche(saisiesDepart(xs), 's2'), [], xs, false)
    expect(sorts(p)).toEqual([['s2', 'refuser']])
    expect(texteConfirmationEnregistrement(p.sortir, p.defaite)).toBe('1 suggestion de l’IA décochée est refusée.')
  })
  it('P6 : suggestion cochée + validé décoché dans une association de 3 : valider d’abord, sortir en dernier', () => {
    // m2 est une suggestion (liée à Fer) : on la regroupe ici avec deux validés pour avoir 3 membres.
    const ys = construireListe(articles, [rap('w1', 'R-mur', 1, true), rap('w2', 'R-mur', 1, true), rap('m2', 'R-mur', 1, false)], refs, new Map())
    const zs = ['w1', 'w2', 'm2'].map((id) => ys.find((x) => x.article.id === id))
    const p = planEnregistrement(zs, decoche(saisiesDepart(zs), 'w1'), [], zs, false)
    expect(zs).toHaveLength(3)
    expect(p.defaite).toBe(false)
    expect(p.etapes).toEqual(['valider', 'sortir'])
    expect(ids(p.valider)).toEqual(['m2'])
    expect(sorts(p)).toEqual([['w1', 'dissocier']])
    expect(texteConfirmationEnregistrement(p.sortir, p.defaite, p.valider.filter((v) => v.suggestion).length)).toBe('1 article fournisseur sort de l’article interne. 1 suggestion cochée est validée.')
  })
  it('P7 : après une panne, `dejaFaits` n’est jamais renvoyé et l’action suit l’état relu (suggestion déjà validée = dissociée)', () => {
    const xs = de('s1', 's2', 's3')
    const s = decoche(saisiesDepart(xs), 's3')
    const p = planEnregistrement(xs, s, ['s1'], xs, false)
    expect(ids(p.valider)).toEqual(['s2'])
    expect(sorts(p)).toEqual([['s3', 'refuser']])
    const relus = construireListe(articles, raps.map((r) => (r.article_fournisseur_id === 's3' ? { ...r, valide_le: '2026-11-24' } : r)), refs, new Map()).filter((x) => ['s1', 's2', 's3'].includes(x.article.id))
    expect(sorts(planEnregistrement(xs, s, ['s1'], relus, false))).toEqual([['s3', 'dissocier']])
  })
  it('P8 : rien à faire = plan vide ; coefficient vide invalide = « Enregistrer » grisé', () => {
    const xs = de('w1', 'w2', 'w3')
    expect(planEnregistrement(xs, saisiesDepart(xs), [], xs, false).etapes).toEqual([])
    const l = de('l1', 'l2')
    const e = etatAssociation(l, saisiesDepart(l))
    expect(e.erreurs.l1).toBeTruthy()
    expect(e.enregistrerPossible).toBe(false)
  })
  it('P9 : textes de confirmation courts : plusieurs sorties, mélange refus et dissociation', () => {
    const xs = de('m1', 'm2')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 'm2'))
    expect(texteConfirmationEnregistrement(e.sortants, e.defaite)).toBe('L’article interne sera défait : 1 article redevient à rapprocher, 1 suggestion de l’IA est refusée.')
    const w = de('w1', 'w2', 'w3', 'o1')
    const e2 = etatAssociation(w, decoche(saisiesDepart(w), 'w2', 'w3'))
    expect(e2.defaite).toBe(false)
    expect(texteConfirmationEnregistrement(e2.sortants, e2.defaite)).toBe('2 articles fournisseurs sortent de l’article interne.')
  })
})

describe('R : corrections de la relecture (textes exécutés)', () => {
  it('R1 : sortie échouée après renommage et validations : le message dit ce qui est fait, jamais « Rien n’a été fait »', () => {
    const fait = resumeDejaFait(true, 2, 'Sable')
    expect(fait).toMatch(/Sable/)
    expect(fait).toContain('Renommé en « Sable ». 2 articles fournisseurs sont validés.')
    expect(resumeDejaFait(false, 1, 'x')).toBe('1 article fournisseur est validé.')
    expect(resumeDejaFait(false, 0, 'x')).toBe('')
    const m = messageSortieInterrompue(0, 2, 'Sable', 'Panne.', fait)
    expect(m).not.toMatch(/Rien n’a été fait/)
    expect(m).toContain('Aucun article n’est sorti de l’article interne.')
    expect(m).toContain('« Sable » n’a pas pu sortir (Panne).')
    expect(messageSortieInterrompue(1, 2, 'Sable', 'Panne.', fait)).toContain('1 article sur 2 est sorti')
    expect(messageSortieInterrompue(0, 2, 'Sable', 'Panne.')).toMatch(/^Rien n’a été fait\./)
  })
  it('R2 : défaite avec suggestions : validés « redeviennent libres », suggestions « sont refusées » (jamais libres), pluriels corrects', () => {
    const xs = de('m1', 'm2')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs), 'm2'))
    expect(e.message).toBe('')
    const ys = de('s1', 's2')
    const e2 = etatAssociation(ys, decoche(saisiesDepart(ys), 's1'))
    expect(texteConfirmationEnregistrement(e2.sortants, e2.defaite)).toBe('L’article interne sera défait : les 2 suggestions de l’IA sont refusées.')
    expect(texteConfirmationEnregistrement(e2.sortants, e2.defaite)).not.toMatch(/libre/)
    const vs = de('v1', 'v2')
    const e3 = etatAssociation(vs, decoche(saisiesDepart(vs), 'v1'))
    expect(e3.message).toBe('')
    expect(texteConfirmationEnregistrement(e3.sortants, e3.defaite)).toBe('L’article interne sera défait : 2 articles redeviennent à rapprocher.')
  })
  it('R5 : la confirmation dit les suggestions cochées validées du même clic (singulier et pluriel), sans parler d’« Annuler » (A45-3)', () => {
    const xs = de('w1', 'w2', 'w3')
    const sortants = etatAssociation(xs, decoche(saisiesDepart(xs), 'w3')).sortants
    expect(texteConfirmationEnregistrement(sortants, false, 1)).toBe('1 article fournisseur sort de l’article interne. 1 suggestion cochée est validée.')
    expect(texteConfirmationEnregistrement(sortants, false, 3)).toContain('3 suggestions cochées sont validées.')
    // Le plan sait quelles lignes envoyées sont des suggestions (et aucune quand l'association est défaite).
    const ys = de('s1', 's2', 's3')
    expect(planEnregistrement(ys, saisiesDepart(ys), [], ys, false).valider.every((v) => v.suggestion)).toBe(true)
    const vs = de('v1', 'v2')
    expect(planEnregistrement(vs, decoche(saisiesDepart(vs), 'v1'), [], vs, false).valider).toEqual([])
  })
  it('R7 : un coefficient vidé sur un article lié donne une erreur (affichée sous la ligne) et grise « Enregistrer »', () => {
    const xs = de('w1', 'w2', 'w3')
    const e = etatAssociation(xs, { ...saisiesDepart(xs), w1: { coche: true, coefficient: '' } })
    expect(e.erreurs.w1).toMatch(/Indique le coefficient/)
    expect(e.enregistrerPossible).toBe(false)
  })
})

describe('A37 bandeaux « Annuler » : refus ET dissociation (le clic après une dissociation ne plante plus)', () => {
  it('A37-1 un bandeau de dissociation (items) et un bandeau de refus (ids) : les articles revalidés sortent des deux, sans erreur', () => {
    const dissociation = { libelle: 'Mur', items: [{ id: 'w1', referenceId: 'R-mur', coefficient: 1 }, { id: 'w2', referenceId: 'R-mur', coefficient: 1 }] }
    const refus = { libelle: 'Sable', ids: ['s1', 's2'] }
    retirerDesBandeaux(new Set([dissociation, refus]), ['w1', 's2']) // avant A37 : TypeError « reading 'filter' » (le bandeau de dissociation n'a pas d'ids)
    expect(dissociation.items.map((i) => i.id)).toEqual(['w2'])
    expect(refus.ids).toEqual(['s1'])
  })
  it('A37-2 aucun article à retirer : les bandeaux restent tels quels ; un bandeau d’une autre forme est ignoré', () => {
    const dissociation = { libelle: 'Mur', items: [{ id: 'w1', referenceId: 'R-mur', coefficient: 1 }] }
    retirerDesBandeaux(new Set([dissociation, { libelle: 'autre' }]), [])
    expect(dissociation.items).toHaveLength(1)
  })
})

describe('A45 : textes de la fenêtre Association (29/11/2026)', () => {
  it('A45-2 rien à enregistrer : la phrase dite sous le bouton grisé', () => {
    expect(TEXTE_RIEN_A_ENREGISTRER).toBe('Ces articles fournisseurs sont déjà rapprochés : rien à enregistrer.')
  })
  it('A45-2 article interne du même nom : « sans article : il sera réutilisé » SEULEMENT sans aucun article relié ; sinon « existe déjà avec N articles »', () => {
    const r = { id: 'R-x', nom: 'Seuil alu', unite_reference: 'u' }
    expect(texteReferenceExistante(r, 0)).toBe('« Seuil alu » existe déjà, sans article : il sera réutilisé (unité : u).')
    expect(texteReferenceExistante(r, 1)).toBe('« Seuil alu » existe déjà avec 1 article.')
    expect(texteReferenceExistante(r, 2)).toBe('« Seuil alu » existe déjà avec 2 articles.')
  })
  it('A45-3 défaire le groupe : un seul texte (l’encadré), avec le vrai nombre ; aucun message ne parle d’« Annuler »', () => {
    const w = de('w1', 'w2', 'w3')
    const e = etatAssociation(w, decoche(saisiesDepart(w), 'w1', 'w2'))
    expect(e.defaite).toBe(true)
    expect(e.message).toBe('')
    expect(texteConfirmationEnregistrement(e.sortants, e.defaite)).toBe('L’article interne sera défait : 3 articles redeviennent à rapprocher.')
  })
  it('A45-3 aucun texte de la fenêtre ni de association.js ne parle du bouton ou du bandeau « Annuler »', async () => {
    const { readFileSync } = await import('node:fs')
    const sansComm = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
    for (const f of ['association.js', 'ecran-association.js']) {
      const code = sansComm(readFileSync(new URL(`../js/modules/achatsarticles/${f}`, import.meta.url), 'utf8'))
      // Le seul « Annuler » permis : le libellé du bouton de la fenêtre lui-même (jamais une phrase qui en parle, entre guillemets « »).
      expect(code).not.toMatch(/« ?Annuler ?»/)
    }
    // Tous les textes de confirmation possibles, exécutés.
    const cas = [[de('v1', 'v2'), ['v1']], [de('m1', 'm2'), ['m2']], [de('s1', 's2', 's3'), ['s2']], [de('w1', 'w2', 'w3'), ['w3']], [de('w1', 'w2', 'w3', 'o1'), ['w2', 'w3']]]
    for (const [xs, decoches] of cas) {
      const e = etatAssociation(xs, decoche(saisiesDepart(xs), ...decoches))
      // A75 : la phrase de résultat mise en tête de l'encadré suit la même règle.
      for (const t of [e.message, texteConfirmationEnregistrement(e.sortants, e.defaite), texteConfirmationEnregistrement(e.sortants, e.defaite, 2), texteResultatEnregistrement(e)]) expect(t).not.toMatch(/Annuler|bandeau/i)
    }
  })
})

describe('A44 : coefficient pré-rempli à l’ouverture de la fenêtre « Association »', () => {
  it('A44-1 : un article déjà rapproché reprend le coefficient enregistré sur son rapprochement, même si l’unité est la même que celle de l’article interne', () => {
    // s2 (unité « sac ») est rapproché avec le coefficient 2 : on garde 2, jamais 1.
    expect(saisiesDepart(de('s2', 'v2'), 'sac')).toEqual({ s2: { coche: true, coefficient: '2' }, v2: { coche: true, coefficient: '0,5' } })
  })
  it('A44-2 : un article libre avec la même unité que l’article interne a « 1 » ; « par u » = « u » (sans « par », espaces ni casse)', () => {
    expect(saisiesDepart(de('l1', 'l2'), 'u')).toEqual({ l1: { coche: true, coefficient: '1' }, l2: { coche: true, coefficient: '1' } })
    expect(memeUnite('par u', 'u')).toBe(true)
    expect(memeUnite('Par  U', ' u ')).toBe(true)
    expect(memeUnite('par sac', 'Sacs')).toBe(true)
    expect(memeUnite('PAR M2', 'm²')).toBe(true)
    expect(uniteComparable('par u')).toBe('u')
    const xs = [{ article: { id: 'p1', unite: 'par u' }, rapprochement: null }]
    expect(saisiesDepart(xs, 'u')).toEqual({ p1: { coche: true, coefficient: '1' } })
    // La valeur pré-remplie est bien celle envoyée au serveur si on n'y touche pas.
    const e = etatAssociation(de('l1', 'l2'), saisiesDepart(de('l1', 'l2'), 'u'))
    expect(e.erreurs).toEqual({})
    expect(e.aEnvoyer.map((a) => [a.id, a.coefficient])).toEqual([['l1', 1], ['l2', 1]])
    expect(e.enregistrerPossible).toBe(true)
  })
  it('A44-3 : unités différentes (ou inconnues) : le champ reste vide et le message rouge « Indique le coefficient » reste', () => {
    expect(saisiesDepart(de('l1', 'l2'), 'kg')).toEqual({ l1: { coche: true, coefficient: '' }, l2: { coche: true, coefficient: '' } })
    expect(saisiesDepart(de('l1'), '')).toEqual({ l1: { coche: true, coefficient: '' } })
    expect(memeUnite('', '')).toBe(false)
    expect(memeUnite('par', 'u')).toBe(false)
    expect(memeUnite('u', 'kg')).toBe(false)
    const e = etatAssociation(de('l1', 'l2'), saisiesDepart(de('l1', 'l2'), 'kg'))
    expect(e.erreurs.l1).toBe('Indique le coefficient (par exemple 1 si c’est la même unité).')
    expect(e.enregistrerPossible).toBe(false)
  })
})

// A75 (points 6 et 7, oui de Jérôme du 30/11) : l'effet de chaque case dit sur la ligne avant « Enregistrer », et l'encadré commence par le résultat final.
// Données : « Mur » = 3 validés (w1, w2, w3) + 1 suggestion (w4) ; « Dalle » = 2 validés (d1, d2) + 1 suggestion (d3).
describe('A75 : fenêtre « Association » : effet des cases, résultat en tête de la confirmation', () => {
  const arts = [art('w1', 'Mur 1'), art('w2', 'Mur 2', 'BETA'), art('w3', 'Mur 3', 'GAMMA'), art('w4', 'Mur 4', 'DELTA'), art('d1', 'Dalle 1'), art('d2', 'Dalle 2', 'BETA'), art('d3', 'Dalle 3', 'GAMMA'), art('l9', 'Libre', 'BETA'), art('s1', 'Seul')]
  const rs = [ref('R-mur', 'Mur'), ref('R-dalle', 'Dalle'), ref('R-seul', 'Seul')]
  const rp = [rap('w1', 'R-mur', 1, true), rap('w2', 'R-mur', 1, true), rap('w3', 'R-mur', 1, true), rap('w4', 'R-mur', 1, false),
    rap('d1', 'R-dalle', 1, true), rap('d2', 'R-dalle', 1, true), rap('d3', 'R-dalle', 1, false), rap('s1', 'R-seul', 1, true)]
  const ls = construireListe(arts, rp, rs, new Map())
  const d = (...ids) => ids.map((id) => ls.find((x) => x.article.id === id))
  const effets = (e) => Object.fromEntries([...effetsDesCases(e)].map(([id, v]) => [id, v.texte]))
  const mur = d('w1', 'w2', 'w3', 'w4')
  const dalle = d('d1', 'd2', 'd3')

  it('A75-6.1 groupe de 3 validés + 1 suggestion : validé décoché « redevient à rapprocher », suggestion décochée « sera refusée », suggestion cochée « sera validé », validés inchangés sans étiquette ; recocher retire l’étiquette', () => {
    const s = saisiesDepart(mur, 'sac', 'R-mur')
    expect(effets(etatAssociation(mur, s, [], [], 'R-mur'))).toEqual({ w4: 'sera validé' })
    expect(effets(etatAssociation(mur, decoche(s, 'w1'), [], [], 'R-mur'))).toEqual({ w1: 'redevient à rapprocher', w4: 'sera validé' })
    expect(effets(etatAssociation(mur, decoche(s, 'w4'), [], [], 'R-mur'))).toEqual({ w4: 'sera refusée' })
    expect([...effetsDesCases(etatAssociation(mur, decoche(s, 'w1', 'w4'), [], [], 'R-mur')).values()].map((v) => v.sorte).sort()).toEqual(['libre', 'refusee'])
    // Recocher : retour à l'état de départ.
    expect(effets(etatAssociation(mur, { ...decoche(s, 'w1'), w1: { ...s.w1, coche: true } }, [], [], 'R-mur'))).toEqual({ w4: 'sera validé' })
    // Article déjà « Enregistré » (dejaFaits) : pas d'étiquette de validation.
    expect(effets(etatAssociation(mur, s, ['w4'], [], 'R-mur'))).toEqual({})
  })
  it('A75-6.2 association défaite (2 validés + 1 suggestion, un validé décoché) : les 2 validés « redevient à rapprocher », la suggestion « sera refusée », aucune « sera validé »', () => {
    const e = etatAssociation(dalle, decoche(saisiesDepart(dalle, 'sac', 'R-dalle'), 'd1'), [], [], 'R-dalle')
    expect(e.defaite).toBe(false) // d2 et d3 restent cochés : la suggestion compte comme membre
    const e2 = etatAssociation(dalle, decoche(saisiesDepart(dalle, 'sac', 'R-dalle'), 'd1', 'd3'), [], [], 'R-dalle')
    expect(e2.defaite).toBe(true)
    expect(effets(e2)).toEqual({ d1: 'redevient à rapprocher', d2: 'redevient à rapprocher', d3: 'sera refusée' })
    expect(Object.values(effets(e2))).not.toContain('sera validé')
  })
  it('A75-6 cas vide : fiche d’un article libre seul, ou association sans changement : aucune étiquette ; un article libre ajouté n’a pas d’étiquette', () => {
    const libre = d('l9')
    expect(effetsDesCases(etatAssociation(libre, saisiesDepart(libre), [], [], null)).size).toBe(0)
    const v = d('w1', 'w2', 'w3')
    expect(effetsDesCases(etatAssociation(v, saisiesDepart(v, 'sac', 'R-mur'), [], [], 'R-mur')).size).toBe(0)
    const ajout = d('w1', 'w2', 'w3', 'l9')
    const s = { ...saisiesDepart(ajout, 'sac', 'R-mur'), l9: { coche: true, coefficient: '1' } }
    expect(effetsDesCases(etatAssociation(ajout, s, [], [], 'R-mur')).size).toBe(0)
    expect(TEXTE_ARTICLE_LIBRE_SEUL).toBe('Seul pour l’instant : coche-le avec un autre article dans la liste, ou marque-le « Sans équivalent ».') // 30/11/2026 : texte court
    expect(TEXTE_ARTICLE_LIBRE_SEUL.split(/\s+/).filter((m) => /[\p{L}\d]/u.test(m)).length <= 20).toBe(true)
  })
  it('A75-7.1 groupe de 3 + 1 suggestion, 2 validés décochés : pas défaite ; « Après « Enregistrer » : groupe de 2. » puis le détail ; plan : valider PUIS sortir', () => {
    const s = decoche(saisiesDepart(mur, 'sac', 'R-mur'), 'w1', 'w2')
    const e = etatAssociation(mur, s, [], [], 'R-mur')
    expect(e.defaite).toBe(false)
    const texte = [texteResultatEnregistrement(e), texteConfirmationEnregistrement(e.sortants, e.defaite, e.aEnvoyer.filter((a) => a.suggestion).length)].join(' ')
    expect(texte).toBe('Après « Enregistrer » : article interne de 2 articles fournisseurs. 2 articles fournisseurs sortent de l’article interne. 1 suggestion cochée est validée.')
    const plan = planEnregistrement(mur, s, [], [], false, 'R-mur')
    expect(plan.etapes).toEqual(['valider', 'sortir'])
    expect(plan.valider.map((v) => v.id)).toEqual(['w4'])
    expect(plan.sortir.map((x) => [x.x.article.id, x.action])).toEqual([['w1', 'dissocier'], ['w2', 'dissocier']])
  })
  it('A75-7.2 même groupe, 1 validé + la suggestion décochés : « Après « Enregistrer » : groupe de 2. 1 article sort de l’association ; 1 suggestion de l’IA décochée est refusée. » ; aucune validation', () => {
    const s = decoche(saisiesDepart(mur, 'sac', 'R-mur'), 'w1', 'w4')
    const e = etatAssociation(mur, s, [], [], 'R-mur')
    const texte = [texteResultatEnregistrement(e), texteConfirmationEnregistrement(e.sortants, e.defaite, e.aEnvoyer.filter((a) => a.suggestion).length)].join(' ')
    expect(texte).toBe('Après « Enregistrer » : article interne de 2 articles fournisseurs. 1 article fournisseur sort de l’article interne ; 1 suggestion de l’IA décochée est refusée.')
    expect(planEnregistrement(mur, s, [], [], false, 'R-mur').etapes).toEqual(['sortir'])
  })
  it('A75-7.3 association défaite (groupe de 2, un décoché) : une seule phrase, « Le groupe sera défait : 2 articles redeviennent à rapprocher. » (30/11 : plus de « l’association est défaite » qui se répétait)', () => {
    const xs = d('d1', 'd2')
    const e = etatAssociation(xs, decoche(saisiesDepart(xs, 'sac', 'R-dalle'), 'd1'), [], [], 'R-dalle')
    expect(e.defaite).toBe(true)
    expect(estSansEquivalentDefait(e.sortants, e.defaite)).toBe(false)
    expect([texteResultatEnregistrement(e), texteConfirmationEnregistrement(e.sortants, e.defaite, 0)].filter(Boolean).join(' '))
      .toBe('L’article interne sera défait : 2 articles redeviennent à rapprocher.')
  })
  it('S30-1 « Sans équivalent » (un seul article validé) décoché : « Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher. », bouton « Oui, le remettre à rapprocher »', () => {
    const xs = d('s1') // « Sans équivalent » : seul article validé de R-seul
    const e = etatAssociation(xs, decoche(saisiesDepart(xs, 'sac', 'R-seul'), 's1'), [], [], 'R-seul')
    expect(e.defaite).toBe(true)
    expect(estSansEquivalentDefait(e.sortants, e.defaite)).toBe(true)
    expect([texteResultatEnregistrement(e), texteConfirmationEnregistrement(e.sortants, e.defaite, 0)].filter(Boolean).join(' '))
      .toBe('Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher.')
    expect(TEXTE_SANS_EQUIVALENT_DEFAIT).toBe('Cet article ne sera plus « Sans équivalent » : il redevient à rapprocher.')
    expect(BOUTON_SANS_EQUIVALENT_DEFAIT).toBe('Oui, le remettre à rapprocher')
    expect([...effetsDesCases(e).values()].map((x) => x.texte)).toEqual(['redevient à rapprocher'])
  })
})

describe('C9 fenêtre « Groupe » (dessin validé par Jérôme le 30/11/2026)', () => {
  const xs = de('w1', 'w2', 'w3')
  const s = saisiesDepart(xs, 'sac', 'R-mur')
  const nets = (a, b, c) => new Map([['w1', a], ['w2', b], ['w3', c]])
  it('C9-1 la bande est rouge à partir du MÊME seuil que Prix et hausses (5 %, achatscommun/ecarts.js), verte en dessous, verte pour des prix égaux', () => {
    expect(prixTableau.SEUIL_ECART_FORT).toBe(ecarts.SEUIL_ECART_FORT)
    expect(prixTableau.ecartFort).toBe(ecarts.ecartFort)
    expect(bandeEcartForte(comparerPrix(xs, s, nets(100, 105, 101)))).toBe(true) // 5,0 %
    expect(bandeEcartForte(comparerPrix(xs, s, nets(100, 104.9, 101)))).toBe(false) // 4,9 %
    expect(bandeEcartForte(comparerPrix(xs, s, nets(100, 104.96, 101)))).toBe(true) // 4,96 % affiché « 5,0 % » : rouge (le seuil se juge sur le chiffre affiché)
    expect(bandeEcartForte(comparerPrix(xs, s, nets(100, 104.94, 101)))).toBe(false) // affiché « 4,9 % »
    expect(bandeEcartForte(comparerPrix(xs, s, nets(100, 100, 100)))).toBe(false)
    expect(bandeEcartForte(null)).toBe(false)
  })
  it('C9-2 surcoût du GROUPE : la somme des surcoûts de la base des articles plus chers que le moins cher de la bande, si la base compare les mêmes prix (groupe validé, coché, coefficients enregistrés, même période) ; arrondi comme Prix et hausses', () => {
    expect(haussesTableau.arrondiSurcout).toBe(ecarts.arrondiSurcout)
    const c = comparerPrix(xs, s, nets(100, 110, 101))
    expect([c.idMin, c.idMax]).toEqual(['w1', 'w2'])
    const cartes = new Map([['w2', { article_fournisseur_id: 'w2', article_reference_id: 'R-mur', article_moins_cher_id: 'w1', surcout_an: 987.3 }]])
    const e = etatAssociation(xs, s, [], [], 'R-mur')
    const args = { comparaison: c, cartes, etat: e, xs, saisies: s, refId: 'R-mur' }
    expect(surcoutDuGroupe(args)).toBe(990)
    // Somme du groupe (relecture Fable) : w2 987,3 + w3 20 = 1 007,3 → ≈ 1 000 € ; une ligne dont le moins cher n'est pas celui de la bande n'entre pas dans la somme.
    const deux = new Map([...cartes, ['w3', { article_fournisseur_id: 'w3', article_reference_id: 'R-mur', article_moins_cher_id: 'w1', surcout_an: 20 }]])
    expect(surcoutDuGroupe({ ...args, cartes: deux })).toBe(1000)
    expect(surcoutDuGroupe({ ...args, cartes: new Map([...cartes, ['w3', { article_reference_id: 'R-mur', article_moins_cher_id: 'w9', surcout_an: 20 }]]) })).toBe(990)
    // Période de la base différente de celle de l'écran : rien.
    const p12 = new Map([['w2', { ...cartes.get('w2'), periode_mois: 12 }]])
    expect(surcoutDuGroupe({ ...args, cartes: p12, periode: 12 })).toBe(990)
    expect(surcoutDuGroupe({ ...args, cartes: p12, periode: 24 })).toBe(null)
    expect(texteSurcoutGroupe(15).replace(/[\s\u202f]+/g, ' ')).toBe('Surcoût sur un an au même volume : ≈ 15 €')
    // Aucun calcul dans le navigateur : sans la ligne de la base, rien.
    expect(surcoutDuGroupe({ ...args, cartes: new Map() })).toBe(null)
    expect(surcoutDuGroupe({ ...args, cartes: null })).toBe(null)
    // Le moins cher de la base n'est pas celui de la bande (par ex. un article sans achat sur la période) : rien.
    expect(surcoutDuGroupe({ ...args, cartes: new Map([['w2', { ...cartes.get('w2'), article_moins_cher_id: 'w3' }]]) })).toBe(null)
    // Un article décoché (il sortirait) ou un coefficient changé : la base ne compare plus la même chose : rien.
    const sd = decoche(s, 'w3')
    expect(surcoutDuGroupe({ ...args, saisies: sd, etat: etatAssociation(xs, sd, [], [], 'R-mur') })).toBe(null)
    const sk = { ...s, w3: { ...s.w3, coefficient: '2' } }
    expect(surcoutDuGroupe({ ...args, saisies: sk, etat: etatAssociation(xs, sk, [], [], 'R-mur') })).toBe(null)
    // Une suggestion de l'IA dans la fenêtre (groupe pas encore validé : la base ne le connaît pas) : rien.
    const ys = de('m1', 'm2'); const sy = saisiesDepart(ys, 'sac', 'R-fer')
    const cy = comparerPrix(ys, sy, new Map([['m1', 100], ['m2', 120]]))
    expect(surcoutDuGroupe({ comparaison: cy, cartes: new Map([['m2', { article_reference_id: 'R-fer', article_moins_cher_id: 'm1', surcout_an: 50 }]]), etat: etatAssociation(ys, sy, [], [], 'R-fer'), xs: ys, saisies: sy, refId: 'R-fer' })).toBe(null)
    // Un montant qui s'arrondit à 0 € : rien.
    expect(surcoutDuGroupe({ ...args, cartes: new Map([['w2', { ...cartes.get('w2'), surcout_an: 0.4 }]]) })).toBe(null)
  })
  it('C9-3 une seule phrase dit ce que fera « Enregistrer » : suggestions validées, articles qui redeviennent à rapprocher et suggestions refusées (avec leur lettre)', () => {
    const lettre = (id) => ({ a: 'A', b: 'B', c: 'C', d: 'D' })[id] ?? ''
    expect(phraseEnregistrement(new Map(), lettre)).toBe('')
    expect(phraseEnregistrement(new Map([['a', { sorte: 'validee' }], ['b', { sorte: 'validee' }]]), lettre)).toBe('En enregistrant : 2 suggestions de l’IA seront validées.')
    expect(phraseEnregistrement(new Map([['a', { sorte: 'validee' }]]), lettre)).toBe('En enregistrant : 1 suggestion de l’IA sera validée.')
    expect(phraseEnregistrement(new Map([['c', { sorte: 'libre' }], ['b', { sorte: 'libre' }], ['d', { sorte: 'refusee' }], ['a', { sorte: 'validee' }]]), lettre))
      .toBe('En enregistrant : 1 suggestion de l’IA sera validée, 2 articles redeviendront à rapprocher (B, C) et 1 suggestion de l’IA sera refusée (D).')
    // Un article déjà « Enregistré » n'est plus compté.
    expect(phraseEnregistrement(new Map([['a', { sorte: 'validee' }], ['b', { sorte: 'validee' }]]), lettre, ['a'])).toBe('En enregistrant : 1 suggestion de l’IA sera validée.')
    // Mêmes cas que les anciennes petites lignes (effetsDesCases) : groupe de 3 validés + 1 suggestion.
    const ws = de('w1', 'w2', 'w3')
    expect(phraseEnregistrement(effetsDesCases(etatAssociation(ws, decoche(saisiesDepart(ws, 'sac', 'R-mur'), 'w1'), [], [], 'R-mur')), () => 'A')).toBe('En enregistrant : 1 article redeviendra à rapprocher (A).')
  })
})

describe('C12 PR 2 : la ligne du surcoût du groupe n’est plus jamais cachée (règle de Jérôme du 01/12/2026, Q8)', () => {
  const xs = de('w1', 'w2', 'w3')
  const s = saisiesDepart(xs, 'sac', 'R-mur')
  const c = comparerPrix(xs, s, new Map([['w1', 90], ['w2', 100], ['w3', 97]]))
  const carte = (id, surcout, extra = {}) => [id, { article_fournisseur_id: id, article_reference_id: 'R-mur', article_moins_cher_id: 'w1', surcout_an: surcout, periode_mois: 24, ...extra }]
  const cartes = new Map([carte('w2', 2000), carte('w3', 840)])
  const e = etatAssociation(xs, s, [], [], 'R-mur')
  const args = { comparaison: c, cartes, etat: e, xs, saisies: s, refId: 'R-mur', periode: 24 }
  it('CS-13 surcoutDuGroupe : articles retenus, total exact et arrondi ; un code de raison pour chaque cas qui rendait null', () => {
    const b = bilanSurcoutGroupe(args)
    expect(b.raison).toBe(null)
    expect(b.total).toBe(2840)
    expect(b.montant).toBe(2800) // arrondi de la bande (Q12)
    expect(b.retenus).toEqual(['w2', 'w3'])
    expect(b.texte.replace(/[\s\u202f]+/g, ' ')).toBe('Surcoût sur un an au même volume : ≈ 2 800 €')
    expect(surcoutDuGroupe(args)).toBe(2800) // l'ancienne fonction rend toujours le montant
    // Pas de bande : pas de ligne.
    expect(bilanSurcoutGroupe({ ...args, comparaison: null })).toBe(null)
    // G1 : la base ne compare pas encore la même chose (case décochée, coefficient changé, suggestion, pas d'article interne).
    const sd = decoche(s, 'w3')
    expect(bilanSurcoutGroupe({ ...args, saisies: sd, etat: etatAssociation(xs, sd, [], [], 'R-mur') }).raison).toBe('G1')
    const sk = { ...s, w3: { ...s.w3, coefficient: '2' } }
    expect(bilanSurcoutGroupe({ ...args, saisies: sk, etat: etatAssociation(xs, sk, [], [], 'R-mur') }).raison).toBe('G1')
    expect(bilanSurcoutGroupe({ ...args, refId: null }).raison).toBe('G1')
    expect(RAISONS_GROUPE.G1.texte).toBe('Surcoût sur un an : se calculera après « Enregistrer »')
    // G4 : lecture en échec, ou aucune ligne de la base ; « … » pendant la lecture.
    expect(bilanSurcoutGroupe({ ...args, cartes: null }).raison).toBe('G4')
    expect(bilanSurcoutGroupe({ ...args, cartes: new Map() }).raison).toBe('G4')
    expect(bilanSurcoutGroupe({ ...args, cartes: undefined }).raison).toBe('lecture')
    expect(RAISONS_GROUPE.G4.texte).toBe('Surcoût sur un an : pas assez de données pour le calculer')
    // G2 : le moins cher de la base n'est pas celui de la bande ; G3 : autre période.
    expect(bilanSurcoutGroupe({ ...args, cartes: new Map([carte('w2', 2000, { article_moins_cher_id: 'w3' })]) }).raison).toBe('G2')
    expect(RAISONS_GROUPE.G2.texte).toBe('Surcoût sur un an : pas assez de données pour le calculer (prix pas encore à jour)')
    expect(bilanSurcoutGroupe({ ...args, periode: 12 }).raison).toBe('G3')
    expect(RAISONS_GROUPE.G3.texte).toBe('Surcoût sur un an : pas assez de données pour le calculer (période différente)')
    // G5 : total arrondi à 0 €, ou prix égaux dans la bande.
    const g5 = bilanSurcoutGroupe({ ...args, cartes: new Map([carte('w2', 0.4)]) })
    expect([g5.raison, g5.montant, g5.texte]).toEqual(['G5', 0, 'Surcoût sur un an : 0 €'])
    const egal = comparerPrix(xs, s, new Map([['w1', 100], ['w2', 100], ['w3', 100]]))
    expect(bilanSurcoutGroupe({ ...args, comparaison: egal }).raison).toBe('G5')
  })
  it('CS-13 total (b) : seulement les articles dont le moins cher au prix moyen est dans la fenêtre (G6) ; idem au dernier prix', () => {
    const ligne = (id, x) => [id, { article_fournisseur_id: id, article_moins_cher_id: 'w1', surcout_an: 100, ecart_unitaire: 1, article_moins_cher_moyen_id: 'w1', surcout_an_moyen: 50, ecart_unitaire_moyen: 1, prix_moyen: 10, ...x }]
    const calculs = new Map([ligne('w2', {}), ligne('w3', { article_moins_cher_moyen_id: 'hors' }), ligne('hors', {})])
    const r = calculsDuGroupe(calculs, ['w1', 'w2', 'w3'])
    expect(r.lignes.map((x) => x.article_fournisseur_id)).toEqual(['w2', 'w3']) // l'article hors de la fenêtre n'est pas lu
    expect([...r.horsMoyen]).toEqual(['w3'])
    expect([...r.horsDernier]).toEqual([])
    expect(r.lignes[1].surcout_an_moyen).toBe(null)
    expect(r.lignes[1].surcout_an).toBe(100) // le montant au dernier prix reste
    expect(RAISONS_GROUPE.G6.texte).toBe('pas assez de données pour le calculer (moins cher hors de l’article interne)')
    expect(calculsDuGroupe(null, ['w1']).lignes).toEqual([])
  })
})

it('arrondi des demis : la bande d’écart de 0,16 € à 0,21 € vaut 31,25 % tout juste (« 31,3 % »)', () => {
  const xs = de('w1', 'w2', 'w3')
  const c = comparerPrix(xs, saisiesDepart(xs, 'sac', 'R-mur'), new Map([['w1', 0.16], ['w2', 0.21], ['w3', 0.17]]))
  expect(c.pourcent).toBe(31.25)
})
