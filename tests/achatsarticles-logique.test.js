// Module Articles : logique des rapprochements (états, prix, coefficient, filtres, tri, messages), convertie du dépôt d'origine SANS changer les cas ni les valeurs (filet du portage).
// Seules différences : imports vers le module, ErreurAction (js/os/actions-metier.js) à la place de l'ancienne erreur, et le test « lecture par tranches », remplacé par achatsarticles-donnees.test.js.
import { describe, it } from 'node:test'
import { expect, vi } from './fixtures/achats/attendre.js'
import {
  avertissementAvantValidation, AVERTISSEMENT_CORRECTION, coefficientDepuisAide, coefficientFr, construireListe, corpsCreationReference, corpsRefus, corpsValidation,
  CRITERES_ARTICLES_VIDES, etatArticle, filtrerArticles, fournisseursDe, lireNombre, messageErreur, MESSAGE_GENERIQUE, pastillesArticles, peutRefuser,
  grouperSuggestions, phraseApercu, phraseErreurSuggestions, phraseSuggestions, resultatClic, prixRamene, retirerPastille, statistiquesLignes, TEXTE_ERREUR_LECTURE, TEXTE_VIDE, trierArticles,
  verifierCoefficient, verifierNouvelleReference, normaliserUnite, parUnite, arrondirCoefficient,
  corpsAnnulationRefus, corpsDissociation, corpsDefaireGroupe, planDefaireGroupe, estDefaireGroupeIndisponible, TEXTE_CONFIRMATION_DISSOCIATION, TEXTE_DISSOCIE_ANNULABLE, messageDissociationImpossible, messageAnnulationDissociationImpossible, CODES_A_RELIRE, DUREE_ANNULATION_MS, ETATS, libelleEtat, texteAucunResultat, texteCompteur, TEXTE_REFUS_ANNULABLE,
  LIBELLES_FILTRE, nombreFiltresArticles, vueAssociationsActive, criteresPropres, etatsConnus, texteRefusAnnulable, messageAnnulationGroupe, TEXTE_RETROUVER_REFUSEES,
  lignesAssociations, colonneFiltreeArticle, triApresClicColonneArticle, CRITERES_TRI_ARTICLES,
  texteAchete, texteAcheteAssociation, TRI_ARTICLES_ACHETE, TRI_ARTICLES_DEFAUT, corpsSansEquivalent, poidsAssociation,
  corpsOubliRefus, prenomDe, texteRefusePar, refusParArticle, ligneRefus, TEXTE_REFUS_OUBLIE, LIBELLE_OUBLIER_REFUS,
} from '../js/modules/achatsarticles/logique.js'
import { ErreurAction as ErreurDecision, messageServeur } from '../js/os/actions-metier.js'
import { euros } from '../js/modules/achatsarticles/formats.js'


const sansEspaces = (s) => s.replace(/[\s  ]/g, ' ')
const art = (id, designation, fournisseur, o = {}) =>
  ({ id, fournisseur_id: 'f-' + (fournisseur ?? 'x'), reference: null, designation, unite: 'sac', fournisseurs: fournisseur ? { nom: fournisseur } : null, ...o })
const REF_CIMENT = { id: 'r1', nom: 'Sac de ciment 25 kg', unite_reference: 'sac', actif: true }
const REF_VIS = { id: 'r2', nom: 'Vis à bois 5x50', unite_reference: 'u', actif: true }
const REF_SABLE_INACTIVE = { id: 'r3', nom: 'Sable 0/4', unite_reference: 't', actif: false }
const rap = (af, ar, coefficient, valide, ia = true) =>
  ({ article_fournisseur_id: af, article_reference_id: ar, coefficient, valide_le: valide ? '2026-11-23T10:00:00Z' : null, valide_par: valide ? 'd@x.fr' : null, suggere_par_ia: ia })
const ligne = (id, af, quantite, montant, o = {}) =>
  ({ id, article_fournisseur_id: af, quantite, montant_ht: montant, factures: { statut: 'acceptee', type_document: 'facture', date_facture: '2026-11-01', created_at: '2026-11-01T08:00:00Z', ...o } })

describe('critère 1 : état d’un article', () => {
  it('1 : validé > suggéré > à rapprocher ; un validé issu d’une suggestion reste « Validé »', () => {
    expect(etatArticle(null)).toBe('a_rapprocher')
    expect(etatArticle(undefined)).toBe('a_rapprocher')
    expect(etatArticle(rap('a', 'r1', 1, false))).toBe('suggere')
    expect(etatArticle(rap('a', 'r1', 1, true, false))).toBe('valide')
    expect(etatArticle(rap('a', 'r1', 1, true, true))).toBe('valide') // suggere_par_ia gardé après validation
    const l = construireListe([art('a1', 'Ciment', 'ALPHA'), art('a2', 'Vis boîte de 200', 'ALPHA', { unite: 'boîte' }), art('a3', 'Sable', null)], [rap('a1', 'r1', 0.714286, true), rap('a2', 'r2', 0.005, false), rap('zz', 'r2', 1, true)], [REF_CIMENT, REF_VIS], new Map()) // « zz » : un autre article déjà rapproché à « Vis » : la suggestion de a2 n'est pas seule
    expect(l.map((x) => x.etat)).toEqual(['valide', 'suggere', 'a_rapprocher'])
    expect(l[0].reference?.nom).toBe('Sac de ciment 25 kg')
    expect(l[2].fournisseur).toBe('Fournisseur inconnu')
    expect(l[2].stats).toEqual({ nbLignes: 0, dernierPrix: null, derniereDate: null })
  })
  it('1 : nombre de lignes et dernier prix comme Metabase (acceptées, type facture, quantité > 0, prix net = montant / quantité)', () => {
    const s = statistiquesLignes([
      ligne('l1', 'a1', 4, 400, { date_facture: '2026-10-01' }), // 100 € l'unité
      ligne('l2', 'a1', 2, 150, { date_facture: '2026-11-05' }), // 75 € : le plus récent
      ligne('l3', 'a1', 1, 999, { statut: 'a_valider', date_facture: '2026-12-01' }),
      ligne('l4', 'a1', 1, 999, { type_document: 'avoir', date_facture: '2026-12-01' }),
      ligne('l5', 'a1', 0, 0, { date_facture: '2026-12-01' }),
      ligne('l6', 'a1', -1, -50, { date_facture: '2026-12-01' }),
      ligne('l7', 'a1', 3, null, { date_facture: '2026-12-01' }),
      { id: 'l8', article_fournisseur_id: 'a1', quantite: 1, montant_ht: 1, factures: null },
      ligne('l9', 'a2', 10, 100, { date_facture: null, created_at: '2026-11-20T23:30:00Z' }), // 21/11 à Paris
])
    expect(s.get('a1')).toEqual({ nbLignes: 2, dernierPrix: 75, derniereDate: '2026-11-05' })
    expect(s.get('a2')).toEqual({ nbLignes: 1, dernierPrix: 10, derniereDate: '2026-11-21' })
    expect(s.get('a3')).toBeUndefined()
  })
  it('1 : même date : la ligne au plus grand identifiant est la dernière (comme la vue)', () => {
    const s = statistiquesLignes([ligne('b', 'a1', 1, 20), ligne('a', 'a1', 1, 10)])
    expect(s.get('a1')?.dernierPrix).toBe(20)
  })
})

describe('critère 2 : filtres, recherche, tri', () => {
  const liste = construireListe([
    art('a1', 'Ciment gris sac 35 kg', 'ALPHA Matériaux', { reference: 'C-35' }),
    art('a2', 'Vis inox boîte de 200', 'BÊTA', { unite: 'boîte' }),
    art('a3', 'Électrode', 'ALPHA Matériaux'),
    art('a4', 'Sable', 'BÊTA'),
], [rap('a1', 'r1', 0.714286, true), rap('a2', 'r2', 0.005, false), rap('zz', 'r2', 1, true)], [REF_CIMENT, REF_VIS], // boîte de 200 vis vers « u » : 1 vis = 1/200 boîte = 0,005
  statistiquesLignes([ligne('l1', 'a3', 1, 50), ligne('l2', 'a3', 1, 60), ligne('l3', 'a4', 1, 5)]))
  it('2 : recherche sans accents ni casse, mot par mot (désignation, référence, fournisseur, article de référence)', () => {
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'electrode' }).map((x) => x.article.id)).toEqual(['a3'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'ÉLECTRODE' }).map((x) => x.article.id)).toEqual(['a3'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'beta vis' }).map((x) => x.article.id)).toEqual(['a2'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'c-35' }).map((x) => x.article.id)).toEqual(['a1'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'sac de ciment 25' }).map((x) => x.article.id)).toEqual(['a1'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: '   ' })).toHaveLength(4)
  })
  it('2 : espace au début / à la fin de la saisie = début / fin de mot (« ␣ha␣ » = mot entier)', () => {
    const l = construireListe([
      art('h1', 'Acier HA 10 mm', 'ALPHA Matériaux'), art('h2', 'Chape fluide', 'BÊTA'), art('h3', 'Béton chaînage', 'BÊTA'),
      art('h4', 'Treillis ha-10 soudé', 'BÊTA'), art('h5', 'Barre HA10', 'BÊTA'), art('h6', 'Hache', 'BÊTA'),
], [], [], new Map())
    const ids = (r) => filtrerArticles(l, { ...CRITERES_ARTICLES_VIDES, recherche: r }).map((x) => x.article.id).sort()
    expect(ids('ha')).toEqual(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
    expect(ids(' ha ')).toEqual(['h1', 'h4'])
    expect(ids(' HA ')).toEqual(['h1', 'h4'])
    expect(ids(' ha')).toEqual(['h1', 'h4', 'h5', 'h6'])
    expect(ids('ha ')).toEqual(['h1', 'h4'])
    expect(ids('cha ')).toEqual([])
    expect(ids(' chape')).toEqual(['h2'])
    expect(ids(' béton ')).toEqual(['h3'])
    expect(ids(' acier ha 10 ')).toEqual(['h1'])
    expect(ids(' mm ha')).toEqual(['h1'])
    expect(ids(' ha-10 ')).toEqual(['h1', 'h4'])
    expect(ids('  ')).toHaveLength(6)
  })
  it('2 : filtres par état et par fournisseur (« ou » dans un groupe, « et » entre groupes), pastilles retirables', () => {
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, etats: ['a_rapprocher'] }).map((x) => x.article.id).sort()).toEqual(['a3', 'a4'])
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, etats: ['valide', 'suggere'] }).map((x) => x.article.id).sort()).toEqual(['a1', 'a2'])
    const c = { ...CRITERES_ARTICLES_VIDES, etats: ['a_rapprocher'], fournisseurs: ['BÊTA'] }
    expect(filtrerArticles(liste, c).map((x) => x.article.id)).toEqual(['a4'])
    const p = pastillesArticles(c)
    expect(p.map((x) => x.libelle)).toEqual(['À rapprocher', 'BÊTA'])
    expect(retirerPastille(c, p[1])).toEqual({ ...c, fournisseurs: [] })
    expect(fournisseursDe(liste)).toEqual(['ALPHA Matériaux', 'BÊTA'])
  })
  it('2 : tri par défaut : « Validé » d’abord, puis « À rapprocher » puis « Suggéré » ; autres critères ; prix absent en dernier', () => {
    expect(trierArticles(liste, { critere: 'etat', sens: 'asc' }).map((x) => x.etat)).toEqual(['valide', 'a_rapprocher', 'a_rapprocher', 'suggere'])
    expect(trierArticles(liste, { critere: 'designation', sens: 'asc' }).map((x) => x.article.id)).toEqual(['a1', 'a3', 'a4', 'a2'])
    expect(trierArticles(liste, { critere: 'lignes', sens: 'desc' })[0].article.id).toBe('a3')
    const prix = trierArticles(liste, { critere: 'prix', sens: 'desc' }).map((x) => x.article.id)
    expect(prix.slice(0, 2)).toEqual(['a3', 'a4'])
    expect(trierArticles(liste, { critere: 'prix', sens: 'asc' }).map((x) => x.article.id).slice(0, 2)).toEqual(['a4', 'a3'])
    expect(trierArticles(liste, { critere: 'fournisseur', sens: 'desc' })[0].fournisseur).toBe('BÊTA')
  })
})

describe('critère 3 : prix ramené et coefficient', () => {
  it('3 : prix ramené = dernier prix × coefficient, arrondi seulement à l’affichage', () => {
    expect(prixRamene(100, 0.714286)).toBeCloseTo(71.4286, 6)
    expect(prixRamene(100, 1)).toBe(100)
    expect(prixRamene(null, 1)).toBeNull()
    expect(prixRamene(100, null)).toBeNull()
    expect(sansEspaces(phraseApercu(100, 0.714286, 'sac'))).toBe(sansEspaces(`Au dernier prix de ${euros(100)} HT, ça fait ${euros(71.4286)} HT par unité de référence (sac).`))
    expect(sansEspaces(euros(71.4286))).toBe('71,43 €')
  })
  it('3 : coefficient vide, nul, négatif ou non numérique refusé en français ; virgule acceptée', () => {
    expect(verifierCoefficient('').erreur).toMatch(/Indique le coefficient/)
    expect(verifierCoefficient('   ').erreur).toMatch(/Indique le coefficient/)
    expect(verifierCoefficient('0').erreur).toMatch(/plus grand que zéro/)
    expect(verifierCoefficient('0,0').erreur).toMatch(/plus grand que zéro/)
    expect(verifierCoefficient('-1').erreur).toMatch(/plus grand que zéro/)
    expect(verifierCoefficient('-0,5').erreur).toMatch(/plus grand que zéro/)
    expect(verifierCoefficient('-abc').erreur).toMatch(/un nombre/)
    expect(verifierCoefficient('abc').erreur).toMatch(/un nombre/)
    expect(verifierCoefficient('1,2,3').erreur).toMatch(/un nombre/)
    expect(verifierCoefficient('2000000').erreur).toMatch(/compris entre/)
    expect(verifierCoefficient('0,714').valeur).toBe(0.714)
    expect(verifierCoefficient('0.714').valeur).toBe(0.714)
    expect(verifierCoefficient(' 1 000 ').valeur).toBe(1000)
    expect(verifierCoefficient('1').valeur).toBe(1)
    expect(lireNombre('')).toBeNull()
    expect(lireNombre('25/35')).toBeNaN()
    expect(lireNombre('25/35', true)).toBeCloseTo(0.7142857, 6)
    expect(lireNombre('1/0', true)).toBeNaN()
  })
  it('3 : aucun prix (article sans ligne, par exemple après une réouverture) : phrase claire, pas de chiffre inventé', () => {
    expect(phraseApercu(null, 0.714286, 'sac')).toMatch(/Pas encore de prix/)
    expect(phraseApercu(null, 0.714286, 'sac')).not.toMatch(/€/)
  })
})

describe('critère 4 : aide au calcul dans le BON sens', () => {
  it('4 : fournisseur sac de 35 kg à 100 €, référence sac de 25 kg → coefficient 0,714 → 71,43 €, jamais 140 €', () => {
    // « 1 sac de référence (25 kg) = 25/35 sac du fournisseur » : le bon sens, direct.
    const direct = coefficientDepuisAide('reference_en_fournisseur', '25/35')
    expect(direct.valeur).toBeCloseTo(0.714, 3)
    expect(coefficientFr(direct.valeur)).toBe('0,714285714')
    const prix = prixRamene(100, direct.valeur)
    expect(sansEspaces(euros(prix))).toBe('71,43 €')
    expect(prix).not.toBeCloseTo(140, 0)
    // L'autre sens : « 1 sac du fournisseur (35 kg) = 1,4 sac de référence » → coefficient = 1 / 1,4.
    const inverse = coefficientDepuisAide('fournisseur_en_reference', '1,4')
    expect(inverse.valeur).toBeCloseTo(0.714286, 6)
    expect(sansEspaces(euros(prixRamene(100, inverse.valeur)))).toBe('71,43 €')
    expect(coefficientDepuisAide('fournisseur_en_reference', '35/25').valeur).toBeCloseTo(0.714286, 6)
  })
  it('4 : l’autre sens donne 1/Y ; saisie vide, nulle ou absurde refusée', () => {
    expect(coefficientDepuisAide('fournisseur_en_reference', '4').valeur).toBe(0.25)
    expect(coefficientDepuisAide('reference_en_fournisseur', '4').valeur).toBe(4)
    expect(coefficientDepuisAide('reference_en_fournisseur', '').erreur).toBeTruthy()
    expect(coefficientDepuisAide('reference_en_fournisseur', '0').erreur).toMatch(/plus grand que zéro/)
    expect(coefficientDepuisAide('fournisseur_en_reference', 'x').erreur).toMatch(/nombre/)
    expect(coefficientDepuisAide('fournisseur_en_reference', '0,0000001').erreur).toMatch(/limites/)
  })
})

describe('critère 5 : valider', () => {
  it('5 : le corps de valider_rapprochement n’a que les 3 champs, coefficient en NOMBRE, sans identité', () => {
    const c = corpsValidation('af1', 'r1', 0.714286)
    expect(c).toEqual({ article_fournisseur_id: 'af1', article_reference_id: 'r1', coefficient: 0.714286 })
    expect(typeof c.coefficient).toBe('number')
    expect(Object.keys(c).sort()).toEqual(['article_fournisseur_id', 'article_reference_id', 'coefficient'])
    expect(JSON.stringify(c)).not.toMatch(/qui|email|valide_par|valide_le/)
    expect(corpsRefus('af1')).toEqual({ article_fournisseur_id: 'af1' })
  })
})

describe('critère 6 : créer un article de référence', () => {
  const refs = [REF_CIMENT, REF_VIS, REF_SABLE_INACTIVE]
  it('6 : nom vide refusé ; unité vide refusée ; nom et unité rognés', () => {
    expect(verifierNouvelleReference('', 'sac', refs).erreur).toMatch(/nom .*obligatoire/)
    expect(verifierNouvelleReference('  --  ', 'sac', refs).erreur).toMatch(/nom .*obligatoire/)
    expect(verifierNouvelleReference('Mortier 25 kg', ' ', refs).erreur).toMatch(/unité/)
    expect(verifierNouvelleReference('x'.repeat(121), 'sac', refs).erreur).toMatch(/trop long/)
    expect(verifierNouvelleReference('  Mortier   25 kg ', ' sac ', refs).ok).toEqual({ nom: 'Mortier 25 kg', unite_reference: 'sac' })
    expect(corpsCreationReference('  Mortier   25 kg ', ' sac ')).toEqual({ nom: 'Mortier 25 kg', unite_reference: 'sac' })
  })
  it('6 : un nom qui existe déjà (même nom normalisé) est refusé et l’existant est proposé avec son unité, même inactif', () => {
    const r = verifierNouvelleReference('SAC DE CIMENT  25 KG', 'kg', refs)
    expect(r.existante).toEqual(REF_CIMENT)
    expect(r.ok).toBeUndefined()
    expect(verifierNouvelleReference('vis a bois 5x50', 'u', refs).existante?.id).toBe('r2')
    const inactive = verifierNouvelleReference('Sable 0-4', 't', refs)
    expect(inactive.existante?.id).toBe('r3')
  })
})

describe('critère 7 : refuser une suggestion, corriger un validé', () => {
  it('7 : on refuse une suggestion, jamais un rapprochement validé ; avertissement avant de corriger un validé', () => {
    expect(peutRefuser('suggere')).toBe(true)
    expect(peutRefuser('valide')).toBe(false)
    expect(peutRefuser('a_rapprocher')).toBe(false)
    expect(avertissementAvantValidation('valide')).toBe(AVERTISSEMENT_CORRECTION)
    expect(AVERTISSEMENT_CORRECTION).toBe('Ça change les prix de tout l’historique de cet article.')
    expect(avertissementAvantValidation('suggere')).toBeNull()
    expect(avertissementAvantValidation('a_rapprocher')).toBeNull()
  })
  it('7 : résultat « tout est passé » : groupes, articles, articles sans jumeau qui restent à rapprocher', () => {
    expect(phraseSuggestions({ suggestions: 95, groupes: 30, ignorees: 0, articles_envoyes: 166 })).toBe('L’IA a proposé 30 articles internes (95 articles fournisseurs). 71 articles fournisseurs n’ont trouvé aucun équivalent et restent à rapprocher. Vérifie-les avant de valider.')
    expect(phraseSuggestions({ suggestions: 2, groupes: 1, articles_envoyes: 3 })).toBe('L’IA a proposé 1 article interne (2 articles fournisseurs). 1 article fournisseur n’a trouvé aucun équivalent et reste à rapprocher. Vérifie-les avant de valider.')
    expect(phraseSuggestions({ suggestions: 2, groupes: 1, articles_envoyes: 2 })).toBe('L’IA a proposé 1 article interne (2 articles fournisseurs). Vérifie-les avant de valider.')
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, articles_envoyes: 40 })).toBe('L’IA n’a trouvé aucun article interne : aucun des 40 articles fournisseurs à rapprocher n’a trouvé d’équivalent.')
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, ignorees: 0 })).toBe('Aucun nouvel article interne à rapprocher.')
  })
  it('20 : l’IA s’est arrêtée avant la fin : groupes gardés, reste approximatif, « Clique encore pour continuer »', () => {
    expect(phraseSuggestions({ suggestions: 9, groupes: 4, ignorees: 0, partiel: true, reste: 52 })).toBe('L’IA s’est arrêtée avant la fin (limite atteinte). 4 articles internes ont été proposés; il reste environ 52 articles fournisseurs à traiter. Clique encore pour continuer.')
    expect(phraseSuggestions({ suggestions: 2, groupes: 1, partiel: true, reste: 1 })).toBe('L’IA s’est arrêtée avant la fin (limite atteinte). 1 article interne a été proposé; il reste environ 1 article fournisseur à traiter. Clique encore pour continuer.')
    expect(phraseSuggestions({ suggestions: 2, groupes: 1, partiel: true, reste: 0 })).toBe('L’IA s’est arrêtée avant la fin (limite atteinte). 1 article interne a été proposé. Clique encore pour continuer.')
  })
  it('21 : arrêt de l’IA sans aucun groupe : phrase claire ; partiel absent ou faux : phrase habituelle', () => {
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, partiel: true, reste: 80 })).toBe('L’IA s’est arrêtée avant la fin (limite atteinte) sans avoir pu proposer d’article interne. Clique encore pour réessayer.')
    expect(phraseSuggestions({ suggestions: 4, groupes: 2, ignorees: 0, partiel: false })).toBe('L’IA a proposé 2 articles internes (4 articles fournisseurs). Vérifie-les avant de valider.')
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, ignorees: 0, partiel: false })).toBe('Aucun nouvel article interne à rapprocher.')
  })
  it('26 : un seul article libre : phrase au singulier, sans dire que l’IA a cherché', () => {
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, ignorees: 0, articles_envoyes: 1 })).toBe('Il ne reste qu’un article fournisseur à rapprocher : pas d’article interne possible.')
  })
  it('25 : « sans jumeau » seulement si rien n’a été écarté ; « au moins » quand le catalogue est plein (400)', () => {
    expect(phraseSuggestions({ suggestions: 4, groupes: 2, ignorees: 3, articles_envoyes: 20 })).toBe('L’IA a proposé 2 articles internes (4 articles fournisseurs). 16 articles fournisseurs restent à rapprocher (certains n’ont trouvé aucun équivalent, d’autres ont été écartés). Vérifie-les avant de valider.')
    expect(phraseSuggestions({ suggestions: 0, groupes: 0, ignorees: 0, lignes_ignorees: 2, articles_envoyes: 20 })).toBe('L’IA n’a proposé aucun article interne utilisable : une partie de sa réponse était hors format ou refusée. Les 20 articles fournisseurs restent à rapprocher.')
    expect(phraseSuggestions({ suggestions: 4, groupes: 2, partiel: true, reste: 300, articles_envoyes: 400 })).toMatch(/il reste au moins 300 articles/)
  })
  it('22 : erreur sans rien écrit (délai, pas de réponse) : phrase claire sans terme technique ; autre code : phrase habituelle', () => {
    expect(phraseErreurSuggestions('ia_delai')).toBe('L’IA a mis trop de temps à répondre : rien n’a été enregistré. Clique encore dans quelques minutes.')
    expect(phraseErreurSuggestions('ia_indisponible')).toBe('L’IA n’a pas répondu : rien n’a été enregistré. Réessaie dans quelques minutes.')
    expect(phraseErreurSuggestions('autre')).toBeNull()
    expect(phraseErreurSuggestions(null)).toBeNull()
    expect(messageServeur(503, { code: 'ia_delai', erreur: 'x' })).toBe('Une erreur est survenue, réessaie dans un instant.') // c'est le code qui choisit la phrase, pas le serveur
  })
  it('23 : jamais de fin de clic sans message : succès, vide, partiel, erreurs de toute forme et réponses bizarres donnent toujours un texte non vide', () => {
    const reponses = [
      { ok: true, suggestions: 95, groupes: 30, articles_envoyes: 166 }, { ok: true, suggestions: 0, groupes: 0 }, { ok: true, partiel: true, reste: 12, groupes: 3, suggestions: 7 },
      { ok: true, partiel: true, groupes: 0 }, {}, null, undefined, 'texte', 42, { suggestions: 'x', groupes: NaN, reste: -5, partiel: true }, { ok: true },
]
    for (const r of reponses) { const x = resultatClic(r); expect(x.erreur).toBe(false); expect(x.texte.trim().length).toBeGreaterThan(10) }
    const erreurs = [new ErreurDecision('Connexion impossible, réessaie.', 'reseau'), new ErreurDecision('x', 'ia_delai'), new ErreurDecision('x', 'ia_indisponible'), new ErreurDecision('x', null), new Error(''), 'texte', null, { code: 5 }]
    for (const e of erreurs) { const x = resultatClic(undefined, e, messageErreur(e)); expect(x.erreur).toBe(true); expect(x.texte.trim().length).toBeGreaterThan(10) }
    expect(resultatClic(undefined, new ErreurDecision('Connexion impossible, réessaie.', 'reseau'), 'Connexion impossible, réessaie.').texte).toBe('Les suggestions n’ont pas pu être demandées : Connexion impossible, réessaie.')
  })
  it('24 : en-tête de l’écran : à rapprocher + suggestions IA à valider + rapprochés (la somme tombe juste, même source que la liste)', () => {
    const mk = (etat) => ({ etat })
    const liste = [...Array(71).fill(0).map(() => mk('a_rapprocher')), ...Array(122).fill(0).map(() => mk('suggere')), ...Array(40).fill(0).map(() => mk('valide'))]
    expect(texteCompteur(liste)).toBe('233 articles · 71 à rapprocher · 122 suggestions IA à valider · 40 rapprochés')
    expect(texteCompteur([mk('suggere')])).toBe('1 article · 0 à rapprocher · 1 suggestion IA à valider')
  })
})

describe('critère 8 : cas vide et cas d’erreur', () => {
  it('8 : textes du cas vide et de l’erreur de lecture', () => {
    expect(TEXTE_VIDE).toBe('Aucun article pour l’instant : ils apparaissent quand tu acceptes des factures avec leurs lignes.')
    expect(TEXTE_ERREUR_LECTURE).toMatch(/Impossible de charger les articles/)
  })
  it('8 : 4xx = message du serveur ; 5xx = phrase générique ; erreur sans message = phrase générique', () => {
    expect(messageServeur(409, { erreur: 'Cette suggestion n’existe plus (la liste a changé entre-temps) : recharge la liste.', code: 'suggestion_introuvable' })).toMatch(/n’existe plus/)
    expect(messageServeur(400, { erreur: 'Le coefficient doit être un nombre plus grand que zéro' })).toMatch(/coefficient/)
    expect(messageServeur(500, { erreur: 'détail technique' })).toBe(MESSAGE_GENERIQUE)
    expect(messageServeur(503, { erreur: 'L’IA n’a pas répondu.' })).toBe(MESSAGE_GENERIQUE)
    expect(messageErreur(new ErreurDecision('Cet article ou cet article interne n’existe pas (ou plus) : recharge la liste puis réessaie.', 'article_introuvable'))).toMatch(/n’existe pas/)
    expect(messageErreur('pas une erreur')).toBe(MESSAGE_GENERIQUE)
    expect(messageErreur(new Error('  '))).toBe(MESSAGE_GENERIQUE)
  })
})

describe('corrections après la relecture Fable', () => {
  it('3 : coefficient gardé à 9 chiffres significatifs : 1/35000 survit à l’arrondi, à l’affichage et à la relecture du champ', () => {
    const k = 1 / 35000
    expect(arrondirCoefficient(k)).toBe(Number(k.toPrecision(9)))
    expect(arrondirCoefficient(k)).not.toBe(0.000029)
    const relu = verifierCoefficient(coefficientFr(arrondirCoefficient(k))).valeur
    expect(Math.abs(relu * 35000 - 1)).toBeLessThan(1e-8)
    expect(coefficientDepuisAide('fournisseur_en_reference', '35000').valeur).toBe(arrondirCoefficient(k))
  })
  it('6 : les unités se comparent comme dans la base (« Sacs » = « sac », « m² » = « m2 », « pièce » = « u »)', () => {
    expect(normaliserUnite('Sacs')).toBe('sac')
    expect(normaliserUnite('m²')).toBe('m2')
    expect(normaliserUnite('Pièce')).toBe('u')
    expect(normaliserUnite('Seau')).toBe('seau')
    expect(normaliserUnite('kg')).not.toBe(normaliserUnite('sac'))
  })
})

describe('A57 : refuser une suggestion rend l’article libre, plus d’état « Refusé » (décision de Jérôme du 29/11/2026, migration 030)', () => {
  // L'ancienne forme d'un refus lu dans suggestions_refusees : l'écran ne la lit plus ; si elle arrivait encore (5e argument d'un ancien appel), elle est ignorée.
  const refusee = (af, ar, coefficient) =>
    ({ article_fournisseur_id: af, refuse_par: 'd@x.fr', refuse_le: '2026-11-24T10:00:00Z', article_reference_id: ar, coefficient })
  const articles = [art('a1', 'Ciment gris sac 35 kg', 'ALPHA'), art('a2', 'Vis boîte de 200', 'ALPHA', { unite: 'boîte' }), art('a3', 'Sable', 'BETA'),
    art('a4', 'Mortier', 'BETA'), art('a5', 'Chaux', 'BETA')]
  // a1 et a2 : leur suggestion a été refusée (plus de rapprochement) ; a3 suggéré ; a4 validé ; a5 jamais suggéré.
  const liste = construireListe(articles, [rap('a3', 'r2', 1, false), rap('zz', 'r2', 1, true), rap('a4', 'r1', 1, true)], [REF_CIMENT, REF_VIS, REF_SABLE_INACTIVE], new Map(),
    [refusee('a1', 'r3', 0.714286), refusee('a2', null, null)])
  const de = (id) => liste.find((x) => x.article.id === id)

  it('A57-1 trois états seulement ; un article dont la suggestion a été refusée est « À rapprocher » (libre) ; priorité validé > suggéré > à rapprocher', () => {
    expect(ETATS.map((e) => e.id)).toEqual(['a_rapprocher', 'suggere', 'valide'])
    expect(libelleEtat('a_rapprocher')).toBe('À rapprocher')
    expect(etatArticle(null)).toBe('a_rapprocher')
    expect(etatArticle(rap('a', 'r1', 1, false))).toBe('suggere')
    expect(etatArticle(rap('a', 'r1', 1, true))).toBe('valide')
    expect(liste.map((x) => x.etat)).toEqual(['a_rapprocher', 'a_rapprocher', 'suggere', 'valide', 'a_rapprocher'])
    // Plus rien du refus sur la ligne : ni « refus », ni « référence refusée ».
    expect(de('a1').reference).toBeNull()
    expect(Object.hasOwn(de('a1'), 'refus')).toBe(false)
    expect(Object.hasOwn(de('a1'), 'referenceRefusee')).toBe(false)
    // La recherche ne trouve plus l'article par le nom de la référence refusée.
    expect(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, recherche: 'sable 0/4' }).map((x) => x.article.id)).toEqual([])
  })
  it('A57-2 plus de filtre « Refusés », ni de compteur, ni de « Aucune suggestion refusée » ; un ancien filtre « Refusés » est ignoré sans erreur', () => {
    expect(LIBELLES_FILTRE).toEqual({ a_rapprocher: 'À rapprocher', suggere: 'Suggestions IA à valider', valide: 'Rapprochés' })
    const ancien = { ...CRITERES_ARTICLES_VIDES, etats: ['refusee'] }
    // Un filtre fait seulement de « Refusés » revient à tout afficher ; mêlé à un autre état, seul l'autre compte.
    expect(filtrerArticles(liste, ancien).map((x) => x.article.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])
    expect(filtrerArticles(liste, { ...ancien, etats: ['refusee', 'suggere'] }).map((x) => x.article.id)).toEqual(['a3'])
    expect(pastillesArticles(ancien)).toEqual([])
    expect(nombreFiltresArticles(ancien)).toBe(0)
    expect(vueAssociationsActive({ ...ancien, etats: ['refusee', 'valide'] })).toBe(true)
    expect(criteresPropres(ancien).etats).toEqual([])
    expect(etatsConnus(undefined)).toEqual([])
    expect(texteAucunResultat(ancien)).toBe('Aucun article ne correspond à ta recherche ou à tes filtres.')
    expect(trierArticles(liste, { critere: 'etat', sens: 'asc' }).map((x) => x.etat)).toEqual(['valide', 'a_rapprocher', 'a_rapprocher', 'a_rapprocher', 'suggere'])
    expect(texteCompteur(liste)).toBe('5 articles · 3 à rapprocher · 1 suggestion IA à valider · 1 rapproché')
    expect(texteCompteur(liste)).not.toMatch(/refus/i)
  })
  it('A57-3 (texte changé par 040, réponse de Jérôme du 30/11) la bulle après un refus : « Suggestion refusée : l’IA ne la proposera plus. », sans parler du bouton ; un groupe : une seule bulle', () => {
    expect(DUREE_ANNULATION_MS).toBe(8000)
    expect(TEXTE_REFUS_ANNULABLE).toBe('Suggestion refusée : l’IA ne la proposera plus.')
    expect(texteRefusAnnulable(1)).toBe(TEXTE_REFUS_ANNULABLE)
    expect(texteRefusAnnulable(3)).toBe('3 suggestions refusées : l’IA ne les proposera plus.')
    for (const t of [TEXTE_REFUS_ANNULABLE, texteRefusAnnulable(3)]) expect(t).not.toMatch(/Annuler|bouton|Reprendre/i)
    // A57 (décision de Jérôme du 30/11) : base Supabase de Jérôme, le refus reste en base : la bulle ne dit pas que l'article est libre.
    expect(texteRefusAnnulable(1, true)).toBe('Suggestion refusée.')
    expect(texteRefusAnnulable(3, true)).toBe('3 suggestions refusées.')
    for (const t of [texteRefusAnnulable(1, true), texteRefusAnnulable(3, true)]) expect(t).not.toMatch(/libre|Annuler|bouton/i)
  })
  it('A57-4 retour en arrière : le corps renvoie la suggestion lue juste avant (article interne et coefficient en nombre), jamais d’identité ; erreurs relues', () => {
    expect(corpsAnnulationRefus('a1', 'r3', 0.714286)).toEqual({ article_fournisseur_id: 'a1', article_reference_id: 'r3', coefficient: 0.714286 })
    for (const c of ['deja_rapproche', 'reference_introuvable', 'article_introuvable']) expect(CODES_A_RELIRE).toContain(c)
    expect(messageErreur(new ErreurDecision(messageServeur(409, { code: 'deja_rapproche', erreur: 'Cet article a déjà un nouveau rapprochement (fait entre-temps) : la suggestion n’est pas revenue. Recharge la liste.' }), 'deja_rapproche')))
      .toMatch(/déjà un nouveau rapprochement/)
    // Un retour en arrière en partie raté : ce qui est revenu, ce qui reste libre ; jamais « Refusée » ni « Reprendre ».
    const r = { faits: [{ id: 'a1' }], echecs: [{ element: { id: 'a2' }, erreur: new Error('Panne.') }], nonTentes: [] }
    expect(messageAnnulationGroupe(r)).toBe('Le refus n’a pas été annulé en entier : 1 sur 2 suggestions est revenue, 1 article reste libre (Panne).')
    expect(messageAnnulationGroupe(r)).not.toMatch(/Refusée|Reprendre|Annuler/)
    expect(TEXTE_RETROUVER_REFUSEES).not.toMatch(/Refusée|Reprendre/)
  })
  it('031 : dissociation : corps sans identité, erreurs relues, textes en français simple tutoyés', () => {
    expect(corpsDissociation('a1')).toEqual({ article_fournisseur_id: 'a1' })
    for (const c of ['rapprochement_introuvable', 'rapprochement_non_valide']) expect(CODES_A_RELIRE).toContain(c)
    expect(TEXTE_CONFIRMATION_DISSOCIATION).toBe('Sortir cet article de l’article interne ? Les prix de l’historique de cet article ne seront plus ramenés à l’article interne. Il redeviendra à rapprocher.')
    expect(TEXTE_DISSOCIE_ANNULABLE).toBe('Sorti de l’article interne.')
    expect(messageDissociationImpossible(new Error('Panne.'))).toBe('La sortie de l’article interne n’a pas pu être faite : Panne.')
    expect(messageAnnulationDissociationImpossible(null)).toMatch(/pas pu être annulée/)
  })
  it('A43b-4 : défaire le groupe : un seul appel pour les liens validés d’une même référence quand le groupe est défait ; sinon la série d’avant', () => {
    expect(corpsDefaireGroupe('r1', ['a1', 'a3'])).toEqual({ article_reference_id: 'r1', article_fournisseur_ids: ['a1', 'a3'] })
    expect(CODES_A_RELIRE).toContain('groupe_un_seul_article')
    expect(CODES_A_RELIRE).toContain('groupe_a_relire')
    const s = (id, action, ref = 'r1') => ({ x: { article: { id }, rapprochement: { article_reference_id: ref } }, action })
    const tous = [s('a1', 'dissocier'), s('a2', 'refuser'), s('a3', 'dissocier')]
    const p = planDefaireGroupe(tous, true)
    expect(p.referenceId).toBe('r1')
    expect(p.dissocies.map((x) => x.x.article.id)).toEqual(['a1', 'a3'])
    expect(p.reste.map((x) => x.x.article.id)).toEqual(['a2'])
    expect(planDefaireGroupe(tous, false)).toBeNull()                                         // article interne de 3 ou plus qui perd un article : la série
    expect(planDefaireGroupe([s('a1', 'dissocier'), s('a2', 'refuser')], true)).toBeNull()      // un seul lien validé : dissocier suffit
    expect(planDefaireGroupe([s('a1', 'dissocier'), s('a2', 'dissocier', 'r2')], true)).toBeNull() // deux références : jamais un seul appel
    // Relecture Fable : une ligne sans rapprochement relu prend la référence de la fenêtre (jamais null, sinon la série d'avant et « défais tout le groupe » en boucle).
    const sansRap = (id, action, ref) => ({ x: { article: { id }, rapprochement: null, reference: { id: ref } }, action })
    expect(planDefaireGroupe([s('a1', 'dissocier'), sansRap('a2', 'dissocier', 'r1')], true).referenceId).toBe('r1')
    expect(planDefaireGroupe([sansRap('a1', 'dissocier', 'r1'), sansRap('a2', 'dissocier', 'r1')], true).dissocies).toHaveLength(2)
    expect(planDefaireGroupe([{ x: { article: { id: 'a1' } }, action: 'dissocier' }, { x: { article: { id: 'a2' } }, action: 'dissocier' }], true)).toBeNull()
    expect(estDefaireGroupeIndisponible({ code: 'non_disponible' })).toBe(true)
    expect(estDefaireGroupeIndisponible(new Error('x'))).toBe(false)
  })
})

describe('un rapprochement relie au moins deux articles (décision du 24/11/2026)', () => {
  const arts = [art('a1', 'Ciment gris', 'ALPHA'), art('a2', 'Ciment gris 25 kg', 'BETA'), art('a3', 'Vis', 'ALPHA')]
  const etats = (r) => construireListe(arts, r, [REF_CIMENT, REF_VIS], new Map()).map((x) => x.etat)
  it('N1 : une suggestion seule pour sa référence n’est plus une suggestion : l’article redevient « À rapprocher » (rien n’est supprimé en base)', () => {
    expect(etats([rap('a3', 'r2', 1, false)])).toEqual(['a_rapprocher', 'a_rapprocher', 'a_rapprocher'])
    const l = construireListe(arts, [rap('a3', 'r2', 1, false)], [REF_CIMENT, REF_VIS], new Map())
    expect(l[2].rapprochement).toBeNull(); expect(l[2].reference).toBeNull()
  })
  it('N2 : deux suggestions vers la même référence = un groupe, les deux restent « Suggéré par l’IA »', () => {
    expect(etats([rap('a1', 'r1', 1, false), rap('a2', 'r1', 0.7, false)])).toEqual(['suggere', 'suggere', 'a_rapprocher'])
  })
  it('N3 : un rapprochement VALIDÉ ne bouge jamais, même seul pour sa référence ; une suggestion qui rejoint un validé reste une suggestion', () => {
    expect(etats([rap('a1', 'r1', 1, true)])).toEqual(['valide', 'a_rapprocher', 'a_rapprocher'])
    expect(etats([rap('a1', 'r1', 1, true), rap('a2', 'r1', 0.7, false)])).toEqual(['valide', 'suggere', 'a_rapprocher'])
  })
  it('N4 : la vue groupée ne montre aucune carte d’un article seul', () => {
    const l = construireListe(arts, [rap('a1', 'r1', 1, false), rap('a3', 'r2', 1, false)], [REF_CIMENT, REF_VIS], new Map())
    expect(grouperSuggestions(filtrerArticles(l, { ...CRITERES_ARTICLES_VIDES, etats: ['suggere'] })).groupes).toHaveLength(0)
    expect(filtrerArticles(l, { ...CRITERES_ARTICLES_VIDES, etats: ['suggere'] })).toHaveLength(0)
  })
})

describe('parUnite (affichage sous le prix)', () => {
  it('PAR-1 : « u », « par u », « Par u » et «  par  u » donnent « par u » ; vide donne une chaîne vide', () => {
    expect(parUnite('u')).toBe('par u')
    expect(parUnite('par u')).toBe('par u')
    expect(parUnite('Par u')).toBe('par u')
    expect(parUnite('  par  u ')).toBe('par u')
    expect(parUnite('sac')).toBe('par sac')
    expect(parUnite('')).toBe('')
    expect(parUnite('   ')).toBe('')
    expect(parUnite(null)).toBe('')
    expect(parUnite(undefined)).toBe('')
    expect(parUnite('parpaing')).toBe('par parpaing')
  })
})

describe('A39-2 vue table (29/11/2026) : un filtre par colonne du tableau affiché, tri par l’en-tête', () => {
  // b1, b2 : un groupe validé de 2 (ciment) ; b3 : un article interne validé seul (vis) ; b4 : suggestion de l'IA ; b5 : à rapprocher, sans prix.
  const liste = construireListe([
    art('b1', 'Ciment gris 35 kg', 'ALPHA', { reference: 'C-35' }), art('b2', 'Ciment CEM II', 'BÊTA'), art('b3', 'Vis inox', 'ALPHA'),
    art('b4', 'Vis bois', 'BÊTA'), art('b5', 'Sable', 'GAMMA'),
  ], [rap('b1', 'r1', 1, true), rap('b2', 'r1', 1, true), rap('b3', 'r2', 1, true), rap('b4', 'r2', 1, false)], [REF_CIMENT, REF_VIS],
  statistiquesLignes([ligne('l1', 'b1', 1, 8), ligne('l2', 'b2', 1, 12), ligne('l3', 'b3', 1, 100), ligne('l4', 'b4', 1, 3)]))
  const ids = (c) => filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, ...c }).map((x) => x.article.id).sort()
  it('A39-2-2a une ligne par article : Article fournisseur (contient), Dernier prix HT (de … à …, sans prix : ne passe pas)', () => {
    expect(ids({ article: 'ciment' })).toEqual(['b1', 'b2'])
    expect(ids({ article: 'c-35' })).toEqual(['b1']) // la référence fait partie de la colonne
    expect(ids({ prixDe: '8', prixA: '12' })).toEqual(['b1', 'b2'])
    expect(ids({ prixA: '5' })).toEqual(['b4'])
    expect(ids({ prixDe: '0' })).not.toContain('b5')
  })
  it('A39-2-2b onglet « Rapprochés » : Article interne (contient), Prix HT (prix ramenés), Rapprochement (Groupe / Sans équivalent) portent sur SES colonnes', () => {
    const tri = { critere: 'designation', sens: 'asc' }
    const noms = (c) => lignesAssociations(liste, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'], ...c }, tri).map((l) => l.nom)
    expect(noms({})).toEqual(['Sac de ciment 25 kg', 'Vis à bois 5x50'])
    expect(noms({ article: 'vis a bois' })).toEqual(['Vis à bois 5x50']) // le nom de l'article interne, pas la désignation du fournisseur
    expect(noms({ article: 'inox' })).toEqual([])
    expect(noms({ tailles: ['groupe'] })).toEqual(['Sac de ciment 25 kg'])
    expect(noms({ tailles: ['seul'] })).toEqual(['Vis à bois 5x50'])
    expect(noms({ prixDe: '10', prixA: '20' })).toEqual(['Sac de ciment 25 kg']) // 12 € est dans l’article interne
    expect(lignesAssociations(liste, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, { critere: 'etat', sens: 'desc' }).map((l) => l.nb)).toEqual([2, 1])
  })
  it('A39-2-2c compte, pastilles, retrait, entonnoir en couleur ; « Groupe / Sans équivalent » n’existe que dans l’onglet « Rapprochés »', () => {
    const c = { ...CRITERES_ARTICLES_VIDES, article: 'vis', prixDe: '1', prixA: '', tailles: ['seul'], fournisseurs: ['ALPHA'] }
    expect(nombreFiltresArticles(c)).toBe(4)
    expect(pastillesArticles(c).map((p) => sansEspaces(p.libelle))).toEqual(['ALPHA', 'Article fournisseur contient « vis »', 'Prix à partir de 1,00 €'])
    expect(pastillesArticles(c, true).map((p) => p.libelle).at(-1)).toBe('Rapprochement : Sans équivalent') // A75 : « Seul » renommé
    expect(pastillesArticles(c, true).reduce((x, p) => retirerPastille(x, p), c)).toEqual(CRITERES_ARTICLES_VIDES)
    expect(colonneFiltreeArticle(c, 'article')).toBe(true)
    expect(colonneFiltreeArticle(c, 'prix')).toBe(true)
    expect(colonneFiltreeArticle(c, 'rapprochement')).toBe(false) // une ligne par article : la colonne filtre l'état
    expect(colonneFiltreeArticle(c, 'rapprochement', true)).toBe(true)
    expect(colonneFiltreeArticle({ ...CRITERES_ARTICLES_VIDES, etats: ['suggere'] }, 'rapprochement')).toBe(true)
    expect(colonneFiltreeArticle({ ...CRITERES_ARTICLES_VIDES, etats: ['refusee'] }, 'rapprochement')).toBe(false) // A57 : un ancien « Refusés » ne colore pas l'entonnoir
    expect(nombreFiltresArticles({ recherche: '', etats: [], fournisseurs: [] })).toBe(0) // ancienne forme des critères : rien ne casse
  })
  it('A39-2-3 chaque colonne se trie ; un second clic inverse le sens ; « Rapprochement » reste hors du menu', () => {
    expect(triApresClicColonneArticle({ critere: 'designation', sens: 'asc' }, 'designation')).toEqual({ critere: 'designation', sens: 'desc' })
    expect(triApresClicColonneArticle({ critere: 'designation', sens: 'asc' }, 'prix')).toEqual({ critere: 'prix', sens: 'desc' })
    expect(CRITERES_TRI_ARTICLES.find((c) => c.id === 'etat')?.menu).toBe(false)
    expect(trierArticles(liste, { critere: 'etat', sens: 'asc' })[0].etat).toBe('valide')
  })
})

// A75 (décision de Jérôme du 30/11) : « Poids € » (Pareto des achats en euros sur 12 mois) : colonne « Acheté (12 mois) », classes A / B / C, tri et filtres.
describe('A75 « Poids € » : colonne « Acheté (12 mois) », classes, tri, filtres', () => {
  // p1 (A, 1 234,56 € sur 3 factures) et p2 (A, 500 €) : groupe validé « ciment » ; p3 (B, 100 €, 1 facture) : validé seul « vis » ; p4 (C, absent de la vue) ; p5 (C, 0 €) suggestion de « vis ».
  const arts = [art('p1', 'Ciment gris', 'ALPHA'), art('p2', 'Ciment blanc', 'BETA'), art('p3', 'Vis inox', 'ALPHA'), art('p4', 'Sable', 'GAMMA'), art('p5', 'Vis bois', 'BETA')]
  const raps = [rap('p1', 'r1', 1, true), rap('p2', 'r1', 1, true), rap('p3', 'r2', 1, true), rap('p5', 'r2', 1, false)]
  const poids = new Map([['p1', { achete: 1234.56, nbFactures: 3, classe: 'A' }], ['p2', { achete: 500, nbFactures: 2, classe: 'A' }], ['p3', { achete: 100, nbFactures: 1, classe: 'B' }],
    ['p5', { achete: 0, nbFactures: 0, classe: 'C' }]])
  const liste = construireListe(arts, raps, [REF_CIMENT, REF_VIS], new Map(), poids)
  const d = (id) => liste.find((x) => x.article.id === id)
  const ids = (c, tri = TRI_ARTICLES_DEFAUT) => trierArticles(filtrerArticles(liste, { ...CRITERES_ARTICLES_VIDES, ...c }), tri).map((x) => x.article.id)

  it('A75-1.4 chaque ligne porte son poids ; un article absent de la vue : 0 €, 0 facture, C ; vue indisponible : null ; « 1 234,56 € · 3 fact. », « · 1 fact. », « 0,00 € », « — »', () => {
    expect(d('p1').poids).toEqual({ achete: 1234.56, nbFactures: 3, classe: 'A' })
    expect(d('p4').poids).toEqual({ achete: 0, nbFactures: 0, classe: 'C' })
    expect(sansEspaces(texteAchete(d('p1')))).toBe('1 234,56 € · 3 fact.')
    expect(sansEspaces(texteAchete(d('p3')))).toBe('100,00 € · 1 fact.')
    expect(sansEspaces(texteAchete(d('p4')))).toBe('0,00 €')
    const sans = construireListe(arts, raps, [REF_CIMENT, REF_VIS], new Map())
    expect(sans.every((x) => x.poids === null)).toBe(true)
    expect(texteAchete(sans[0])).toBe('—')
  })
  it('A75-1.2 tri « Acheté » du plus grand au plus petit (à égalité : désignation, fournisseur, identifiant) ; classes cochées ; rien de coché = tout', () => {
    expect(TRI_ARTICLES_ACHETE).toEqual({ critere: 'achete', sens: 'desc' })
    expect(ids({}, TRI_ARTICLES_ACHETE)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']) // p4 et p5 à 0 € : « Sable » avant « Vis bois »
    expect(ids({ poids: ['A'] }, TRI_ARTICLES_ACHETE)).toEqual(['p1', 'p2'])
    expect(ids({ poids: ['A', 'B'] }, TRI_ARTICLES_ACHETE)).toEqual(['p1', 'p2', 'p3'])
    expect(ids({ poids: [] }).length).toBe(5)
    expect(ids({}, { critere: 'achete', sens: 'asc' })).toEqual(['p4', 'p5', 'p3', 'p2', 'p1'])
    // Poids indisponible : aucun NaN dans le tri, le filtre de classes laisse tout passer.
    const sans = construireListe(arts, raps, [REF_CIMENT, REF_VIS], new Map())
    expect(trierArticles(filtrerArticles(sans, { ...CRITERES_ARTICLES_VIDES, poids: ['A'] }), TRI_ARTICLES_ACHETE).map((x) => x.article.id)).toEqual(['p2', 'p1', 'p4', 'p5', 'p3']) // tout à 0 : par désignation
  })
  it('A75-1.5 en-tête « Acheté (12 mois) » : critère du menu ; second clic = sens inverse ; filtre « de … à … » (pastilles, entonnoir, retrait) ; les classes ne comptent pas comme filtre', () => {
    expect(CRITERES_TRI_ARTICLES.find((c) => c.id === 'achete')).toEqual({ id: 'achete', libelle: 'Acheté (12 mois)', sens: 'desc' })
    expect(triApresClicColonneArticle({ critere: 'designation', sens: 'asc' }, 'achete')).toEqual({ critere: 'achete', sens: 'desc' })
    expect(triApresClicColonneArticle({ critere: 'achete', sens: 'desc' }, 'achete')).toEqual({ critere: 'achete', sens: 'asc' })
    expect(ids({ acheteDe: '100', acheteA: '600' }).sort()).toEqual(['p2', 'p3'])
    const c = { ...CRITERES_ARTICLES_VIDES, acheteDe: '100', acheteA: '600', poids: ['A'] }
    expect(nombreFiltresArticles(c)).toBe(2)
    expect(pastillesArticles(c).map((p) => sansEspaces(p.libelle))).toEqual(['Acheté à partir de 100,00 €', 'Acheté jusqu’à 600,00 €'])
    expect(colonneFiltreeArticle(c, 'achete')).toBe(true)
    expect(colonneFiltreeArticle(CRITERES_ARTICLES_VIDES, 'achete')).toBe(false)
    expect(pastillesArticles(c).reduce((x, p) => retirerPastille(x, p), c)).toEqual({ ...CRITERES_ARTICLES_VIDES, poids: ['A'] })
    // Poids indisponible : une borne posée ne laisse rien passer (on ne sait pas).
    const sans = construireListe(arts, raps, [REF_CIMENT, REF_VIS], new Map())
    expect(filtrerArticles(sans, { ...CRITERES_ARTICLES_VIDES, acheteDe: '1' })).toEqual([])
  })
  it('A75-1.6 onglet « Rapprochés » : somme des articles VALIDÉS, meilleure classe, même tri, même filtre de classes ; bornes sur la somme de la ligne', () => {
    const tab = (c, tri = TRI_ARTICLES_ACHETE) => lignesAssociations(liste, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'], ...c }, tri)
    const lignes = tab({})
    expect(lignes.map((l) => [l.referenceId, l.achete, l.classe, l.nbSuggeres])).toEqual([['r1', 1734.56, 'A', 0], ['r2', 100, 'B', 1]]) // la suggestion p5 (0 €) n'est pas comptée
    expect(sansEspaces(texteAcheteAssociation(lignes[0]))).toBe('1 734,56 €')
    expect(tab({}, { critere: 'achete', sens: 'asc' }).map((l) => l.referenceId)).toEqual(['r2', 'r1'])
    expect(tab({ poids: ['B'] }).map((l) => l.referenceId)).toEqual(['r2'])
    expect(tab({ acheteDe: '1000' }).map((l) => l.referenceId)).toEqual(['r1'])
    expect(poidsAssociation([])).toEqual({ achete: null, classe: null })
    const sans = lignesAssociations(construireListe(arts, raps, [REF_CIMENT, REF_VIS], new Map()), { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, TRI_ARTICLES_ACHETE)
    expect(sans.map((l) => [l.achete, l.classe, texteAcheteAssociation(l)])).toEqual([[null, null, '—'], [null, null, '—']])
  })
  it('A75-4.2 corps de « Sans équivalent » : l’article seul, jamais d’identité', () => {
    expect(corpsSansEquivalent('a1')).toEqual({ article_fournisseur_id: 'a1' })
  })
})

describe('040 : refus mémorisé (la paire refusée reste connue ; « Autoriser l’IA à le reproposer »)', () => {
  const mots = (t) => t.trim().split(/\s+/).length
  it('R11 texteRefusePar : toi, un membre connu, une adresse seule, l’assistant, une valeur inexploitable ; jamais plus de 4 mots', () => {
    const membres = [{ email: 'Marie.Durand@exemple.fr', nom: 'Marie Durand' }]
    const cas = [
      [{ refusePar: 'lea@exemple.fr', parOu: 'ecran', moi: 'LEA@exemple.fr' }, 'Refusé par toi'],
      [{ refusePar: 'marie.durand@exemple.fr', parOu: 'ecran', moi: 'lea@exemple.fr', membres }, 'Refusé par Marie'],
      [{ refusePar: 'paul.martin@exemple.fr', parOu: 'ecran', moi: 'lea@exemple.fr' }, 'Refusé par Paul'],
      [{ refusePar: 'lea@exemple.fr', parOu: 'assistant:claude', moi: 'lea@exemple.fr' }, 'Refusé par l’assistant'],
      [{ refusePar: 'assistant', parOu: null }, 'Refusé par l’assistant'],
      [{ refusePar: null }, 'Refusé par l’assistant'],
    ]
    for (const [entree, attendu] of cas) {
      expect(texteRefusePar(entree)).toBe(attendu)
      expect(mots(texteRefusePar(entree)) <= 4).toBe(true)
    }
  })
  it('R11 prenomDe : nom du membre (premier mot), sinon début de l’adresse en majuscule, sinon « quelqu’un »', () => {
    expect(prenomDe('marie.durand@exemple.fr', [{ email: 'marie.durand@exemple.fr', nom: 'Marie Durand' }])).toBe('Marie')
    expect(prenomDe('MARIE.DURAND@exemple.fr', [{ email: 'marie.durand@exemple.fr', nom: '  ' }])).toBe('Marie')
    expect(prenomDe('paul_martin@exemple.fr')).toBe('Paul')
    expect(prenomDe('jean-pierre@exemple.fr')).toBe('Jean')
    expect(prenomDe('zoe+achats@exemple.fr')).toBe('Zoe')
    expect(prenomDe('alex42@exemple.fr')).toBe('Alex')
    expect(prenomDe('42@exemple.fr')).toBe('quelqu’un')
    expect(prenomDe('')).toBe('quelqu’un')
    expect(prenomDe(null, null)).toBe('quelqu’un')
  })
  it('R10 refusParArticle : par article, le plus récent d’abord ; lignes incomplètes ignorées ; liste absente → vide', () => {
    const m = refusParArticle([
      { article_fournisseur_id: 'a1', article_reference_id: 'r1', refuse_le: '2026-11-20T10:00:00Z' },
      { article_fournisseur_id: 'a1', article_reference_id: 'r2', refuse_le: '2026-11-29T10:00:00Z' },
      { article_fournisseur_id: 'a2', article_reference_id: null, refuse_le: '2026-11-29T10:00:00Z' },
      { article_fournisseur_id: null, article_reference_id: 'r1' },
    ])
    expect([...m.keys()]).toEqual(['a1'])
    expect(m.get('a1').map((r) => r.article_reference_id)).toEqual(['r2', 'r1'])
    expect(refusParArticle(null).size).toBe(0)
  })
  it('R12 ligne d’explication, bouton et corps de « Autoriser l’IA à le reproposer » (jamais d’identité) ; bulle de succès', () => {
    const references = [{ id: 'r1', nom: 'Ciment 35 kg' }]
    const r = { article_fournisseur_id: 'a1', article_reference_id: 'r1', refuse_par: 'lea@exemple.fr', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' }
    expect(ligneRefus(r, { moi: 'lea@exemple.fr', references })).toBe('Refusé par toi le 30/11/2026 : « Ciment 35 kg »')
    expect(ligneRefus({ ...r, article_reference_id: 'rX' }, { moi: 'lea@exemple.fr', references })).toBe('Refusé par toi le 30/11/2026 : « article interne supprimé »')
    expect(LIBELLE_OUBLIER_REFUS).toBe('Autoriser l’IA à le reproposer')
    expect(corpsOubliRefus('a1', 'r1')).toEqual({ article_fournisseur_id: 'a1', article_reference_id: 'r1' })
    expect(Object.keys(corpsOubliRefus('a1', 'r1'))).not.toContain('p_qui')
    expect(TEXTE_REFUS_OUBLIE).toBe('Refus oublié : l’IA pourra reproposer cet article.')
  })
})
