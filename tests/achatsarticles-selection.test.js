// Module Articles : liste unique, filtres en un clic, analyse de la sélection, envoi des coefficients, convertis du dépôt d'origine SANS changer les cas ni les valeurs.
import { describe, it } from 'node:test'
import { expect } from './fixtures/achats/attendre.js'
import { estLienValide, estMembre, etatAssociation, planEnregistrement, saisiesDepart } from '../js/modules/achatsarticles/association.js'
import { badgePastilleAssociation, construireListe, CRITERES_ARTICLES_VIDES, STATS_VIDES, filtrerArticles, libelleEtatFiltre, lignesAssociations, texteCompteur, textePastilleAssociation, TRI_ARTICLES_DEFAUT } from '../js/modules/achatsarticles/logique.js'
import {
  FILTRES_RAPIDES, analyserSelection, appliquerFiltreRapide, articlesChanges, comptesFiltres, dejaValidesDeReference, filtreRapideActif, lignesDeRegroupement, modifieUnGroupeValide, pastilleLigne, phraseSelection,
  preparerEnvoi, relectureApresEchec, saisiesDeDepart, taillesAvecSuggestions, taillesGroupes, estEnGroupe, aUnRapprochement, TEXTE_COCHE_UN_AUTRE, TEXTE_COCHE_UN_LIBRE_SEUL, TEXTE_DEUX_GROUPES, TEXTE_SEUL, BADGE_SEUL,
  pastillesLigne, pastillesReference, TEXTE_AIDE_SANS_EQUIVALENT, pastilleRefus, BADGE_REFUS,
} from '../js/modules/achatsarticles/selection.js'
import { refusParArticle } from '../js/modules/achatsarticles/logique.js'

const art = (id, designation, f = 'ALPHA') => ({ id, fournisseur_id: `f-${f}`, reference: null, designation, unite: 'u', fournisseurs: { nom: f } })
const ref = (id, nom) => ({ id, nom, unite_reference: 'sac', actif: true })
const rap = (af, ar, k, valide) => ({ article_fournisseur_id: af, article_reference_id: ar, coefficient: k, valide_le: valide ? '2026-11-20' : null, suggere_par_ia: !valide })

// Groupe VALIDÉ « Ciment » (c1, c2), groupe SUGGÉRÉ « Sable » (s1, s2, s3), groupe VALIDÉ « Colle » (k1, k2), trois libres (l1, l2, l3).
const articles = [art('c1', 'Ciment 25 kg'), art('c2', 'Ciment gris 25kg', 'BETA'), art('s1', 'Sable 0/4'), art('s2', 'Sable lavé', 'BETA'), art('s3', 'Sable fin', 'GAMMA'),
  art('k1', 'Colle carrelage'), art('k2', 'Colle C2', 'BETA'), art('l1', 'Parpaing 20'), art('l2', 'Parpaing 20 cm', 'BETA'), art('l3', 'Gravier', 'GAMMA')]
const refs = [ref('R-ciment', 'Ciment'), ref('R-sable', 'Sable'), ref('R-colle', 'Colle')]
const raps = [rap('c1', 'R-ciment', 1, true), rap('c2', 'R-ciment', 0.8, true), rap('s1', 'R-sable', 1, false), rap('s2', 'R-sable', 1, false), rap('s3', 'R-sable', 1, false),
  rap('k1', 'R-colle', 1, true), rap('k2', 'R-colle', 1, true)]
const liste = construireListe(articles, raps, refs, new Map())
const de = (id) => liste.find((x) => x.article.id === id)

describe('1 : une seule liste plate, pastille de rapprochement, filtres en un clic', () => {
  it('1 : tous les articles sont dans la liste (aucun regroupé en carte), la pastille dit À rapprocher / ✦ À valider · groupe de N / Article interne « nom » · N', () => {
    expect(liste).toHaveLength(10)
    expect(filtrerArticles(liste, CRITERES_ARTICLES_VIDES)).toHaveLength(10)
    const t = taillesGroupes(liste), ts = taillesAvecSuggestions(liste)
    expect(pastilleLigne(de('l1'), t).texte).toBe('À rapprocher')
    expect(pastilleLigne(de('s1'), t, ts).texte).toBe('À valider · article interne de 3')
    expect(pastilleLigne(de('c1'), t).texte).toBe('Article interne « Ciment » · 2')
    expect(pastilleLigne(de('s1'), t, ts).etincelle).toBe(true)
    expect(pastilleLigne(de('c1'), t).etincelle).toBe(false)
    // Un groupe rapproché qui avait été proposé par l'IA : infobulle avec le nom de la personne.
    const ia = construireListe(articles, [{ ...rap('c1', 'R-ciment', 1, true), valide_par: 'Claire', suggere_par_ia: true }, rap('c2', 'R-ciment', 1, true)], refs, new Map())
    expect(pastilleLigne(ia[0], taillesGroupes(ia)).infobulle).toBe('proposé par l’IA, validé par Claire')
    expect(pastilleLigne(ia[1], taillesGroupes(ia)).infobulle).toBeUndefined()
    // Mêmes couleurs que les états existants.
    expect(pastilleLigne(de('s1'), t, ts).badge).toBe('badge-attention')
    expect(pastilleLigne(de('c1'), t).badge).toBe('badge-succes')
  })
  it('1 : filtres « À rapprocher | ✦ Suggestions IA à valider | Rapprochés » (pas de « Tous ») avec leur nombre, activables et désactivables en un clic', () => {
    expect(FILTRES_RAPIDES.map((f) => f.libelle)).toEqual(['À rapprocher', 'Suggestions IA à valider', 'Rapprochés'])
    expect(FILTRES_RAPIDES.map((f) => f.etincelle)).toEqual([false, true, false])
    expect(comptesFiltres(liste)).toEqual({ a_rapprocher: 3, suggere: 3, valide: 4 })
    let c = appliquerFiltreRapide(CRITERES_ARTICLES_VIDES, 'suggere')
    expect(filtreRapideActif(c)).toBe('suggere')
    expect(filtrerArticles(liste, c).map((x) => x.article.id)).toEqual(['s1', 's2', 's3'])
    c = appliquerFiltreRapide(c, 'valide')
    expect(filtrerArticles(liste, c)).toHaveLength(4)
    // Un second clic sur le filtre allumé l'éteint : tous les articles.
    c = appliquerFiltreRapide(c, 'valide')
    expect(filtreRapideActif(c)).toBeNull()
    expect(filtrerArticles(liste, c)).toHaveLength(10)
    // La recherche se combine avec le filtre.
    expect(filtrerArticles(liste, { ...appliquerFiltreRapide(CRITERES_ARTICLES_VIDES, 'a_rapprocher'), recherche: 'gravier' }).map((x) => x.article.id)).toEqual(['l3'])
    // A57 : plus de filtre « Refusés » ; « Rapprochés » à la place de « Validé ».
    expect(libelleEtatFiltre('refusee')).toBeUndefined()
    expect(libelleEtatFiltre('valide')).toBe('Rapprochés')
    expect(filtreRapideActif({ ...CRITERES_ARTICLES_VIDES, etats: ['valide', 'suggere'] })).toBeNull()
  })
  it('1 : en-tête : les nombres s’additionnent (même comptage que la liste)', () => {
    expect(texteCompteur(liste)).toBe('10 articles · 3 à rapprocher · 3 suggestions IA à valider · 4 rapprochés')
  })
})

describe('3 : la barre d’action : un seul bouton, dont le nom dépend de la sélection', () => {
  it('3 : la phrase dit combien d’articles sont cochés, déjà en groupe et libres', () => {
    expect(analyserSelection(liste, ['c1', 'l1', 'l2']).phrase).toBe('3 articles cochés : 1 déjà dans un article interne, 2 libres')
    expect(phraseSelection(1, 0)).toBe('1 article coché : 1 libre')
    expect(analyserSelection(liste, []).type).toBe('aucune')
  })
  it('3a : que des articles libres (au moins 2) → « Rapprocher ces N articles », un nouveau groupe', () => {
    const a = analyserSelection(liste, ['l1', 'l2', 'l3'])
    expect(a.type).toBe('rapprocher')
    expect(a.libelle).toBe('Rapprocher ces 3 articles')
    expect(a.groupes).toHaveLength(0)
    const lignes = lignesDeRegroupement(a)
    expect(lignes.map((l) => l.x.article.id)).toEqual(['l1', 'l2', 'l3'])
    // Aucun coefficient deviné : les champs partent vides.
    expect(Object.values(saisiesDeDepart(lignes))).toEqual(['', '', ''])
  })
  it('3b : un groupe + des articles libres → « Ajouter au groupe « nom » » (le duo devient trio) ; les membres gardent leur coefficient', () => {
    const a = analyserSelection(liste, ['c1', 'l1'])
    expect(a.type).toBe('ajouter')
    expect(a.libelle).toBe('Ajouter à l’article interne « Ciment »')
    expect(a.groupes[0].membres.map((m) => m.article.id)).toEqual(['c1', 'c2'])
    // Seul l'article libre demande un coefficient ; les membres sont montrés sans changement.
    expect(lignesDeRegroupement(a).map((l) => l.x.article.id)).toEqual(['l1'])
    const prep = preparerEnvoi(lignesDeRegroupement(a), { l1: '0,5' }, 'R-ciment')
    expect(prep.aEnvoyer).toEqual([{ id: 'l1', coefficient: 0.5, designation: 'Parpaing 20' }])
    expect(a.groupes[0].valide).toBe(true)
  })
  it('3c : deux groupes cochés (avec ou sans libres) = pas de bouton, un texte d’aide (la fusion est interdite : on dissocie puis on ajoute)', () => {
    // A58 : s1 n'est qu'une suggestion de l'IA (groupe « Sable » non validé) : ce n'est plus un groupe ; deux groupes VALIDÉS restent interdits.
    for (const ids of [['c1', 'k1'], ['c1', 'k1', 'l1']]) {
      const a = analyserSelection(liste, ids)
      expect(a.type).toBe('impossible')
      expect(a.libelle).toBe('')
      expect(a.aide).toBe(TEXTE_DEUX_GROUPES)
    }
    expect(TEXTE_DEUX_GROUPES).toMatch(/décoche ses articles et clique sur « Enregistrer »/)
    expect(TEXTE_DEUX_GROUPES).toMatch(/Ajouter à l’article interne/)
    expect(TEXTE_DEUX_GROUPES).not.toMatch(/fusion/i)
  })
  it('3c : après la sortie (décocher puis « Enregistrer »), les articles redeviennent « À rapprocher » et se cochent avec l’autre groupe pour « Ajouter au groupe »', () => {
    // La dissociation supprime le rapprochement : c1 et c2 (groupe Ciment) n'ont plus de rapprochement.
    const apres = construireListe(articles, raps.filter((r) => !['c1', 'c2'].includes(r.article_fournisseur_id)), refs, new Map())
    const de2 = (id) => apres.find((x) => x.article.id === id)
    expect(de2('c1').etat).toBe('a_rapprocher')
    expect(pastilleLigne(de2('c1'), taillesGroupes(apres)).texte).toBe('À rapprocher')
    const a = analyserSelection(apres, ['c1', 'c2', 'k1'])
    expect(a.type).toBe('ajouter')
    expect(a.libelle).toBe('Ajouter à l’article interne « Colle »')
    expect(lignesDeRegroupement(a).map((l) => l.x.article.id)).toEqual(['c1', 'c2'])
  })
  it('3d : sélection impossible (un seul article en groupe, ou deux du même groupe) : pas de bouton, un texte d’aide ; A75 : un seul libre = « Sans équivalent »', () => {
    for (const ids of [['c1'], ['c1', 'c2']]) {
      const a = analyserSelection(liste, ids)
      expect(a.type).toBe('impossible')
      expect(a.libelle).toBe('')
      expect(a.aide.length).toBeGreaterThan(10)
    }
    // A75 (point 4) : un seul article libre coché : le bouton « Sans équivalent » et son aide (avant : TEXTE_COCHE_UN_AUTRE, sans bouton).
    expect(analyserSelection(liste, ['l1']).type).toBe('sans_equivalent')
    expect(analyserSelection(liste, ['l1']).aide).toBe(TEXTE_AIDE_SANS_EQUIVALENT)
    // Une suggestion cochée seule garde le texte d'avant, sans bouton (décision du 30/11).
    expect(analyserSelection(liste, ['s1']).type).toBe('impossible')
    expect(analyserSelection(liste, ['s1']).aide).toBe(TEXTE_COCHE_UN_AUTRE)
  })
  it('3 : un identifiant coché qui n’est plus dans la liste est ignoré', () => {
    const a = analyserSelection(liste, ['l1', 'disparu'])
    expect(a.coches.map((x) => x.article.id)).toEqual(['l1'])
    expect(a.type).toBe('sans_equivalent') // A75 : un seul libre coché (avant : « impossible »)
  })
})

describe('5 : un groupe validé ne se modifie qu’après confirmation ; une suggestion reste une suggestion', () => {
  it('5 : ajouter à un groupe validé demande une confirmation ; un groupe seulement suggéré ou un nouveau groupe, non', () => {
    expect(modifieUnGroupeValide(analyserSelection(liste, ['c1', 'l1']))).toBe(true)
    expect(modifieUnGroupeValide(analyserSelection(liste, ['s1', 'l1']))).toBe(false)
    expect(modifieUnGroupeValide(analyserSelection(liste, ['l1', 'l2']))).toBe(false)
  })
  it('5 : un membre suggéré du groupe gardé, qu’on ne touche pas, n’est jamais renvoyé (donc jamais validé à la place de la personne)', () => {
    const a = analyserSelection(liste, ['s1', 'l1'])
    const lignes = lignesDeRegroupement(a)
    const prep = preparerEnvoi(lignes, { l1: '2' }, 'R-sable')
    expect(prep.aEnvoyer.map((l) => l.id)).toEqual(['l1'])
  })
  it('5 : après une panne partielle, les articles déjà écrits ne sont ni renvoyés ni demandés', () => {
    const lignes = lignesDeRegroupement(analyserSelection(liste, ['l1', 'l2', 'l3']))
    const prep = preparerEnvoi(lignes, { l1: '2', l2: '3', l3: '1' }, 'R-nouveau', ['l1'])
    expect(prep.aEnvoyer.map((l) => l.id)).toEqual(['l2', 'l3'])
    expect(preparerEnvoi(lignes, { l1: '', l2: '3', l3: '1' }, 'R-nouveau', ['l1']).erreurs.l1).toBeUndefined()
  })
  it('5 : si quelqu’un a changé un article entre-temps, on le repère (rien ne doit être écrit)', () => {
    const vus = [de('l1'), de('c1')]
    expect(articlesChanges(vus, vus)).toEqual([])
    const apres = construireListe(articles, [...raps, rap('l1', 'R-colle', 1, true)], refs, new Map())
    expect(articlesChanges(vus, apres).map((x) => x.article.id)).toEqual(['l1'])
    // Un article déjà enregistré par cette fenêtre n'est plus comparé.
    expect(articlesChanges(vus, apres, ['l1'])).toEqual([])
  })
})

describe('« Valider le groupe » montre aussi les articles déjà validés de la référence', () => {
  // Article interne « Béton » : b1 déjà validé, b2 suggéré par l'IA → « À valider · groupe de 2 ».
  const arts = [art('b1', 'Béton cellulaire 60x25x20'), art('b2', 'Chausson béton cellulaire 60x25x20', 'BETA')]
  const l2 = construireListe(arts, [rap('b1', 'R-beton', 1, true), rap('b2', 'R-beton', 1, false)], [ref('R-beton', 'Béton cellulaire')], new Map())
  it('un groupe de 2 = 2 articles visibles : le suggéré à valider + le validé en lecture seule ; le « groupe de N » compte validés + suggérés', () => {
    expect(pastilleLigne(l2[1], taillesGroupes(l2), taillesAvecSuggestions(l2)).texte).toBe('À valider · article interne de 2')
    expect(dejaValidesDeReference(l2, 'R-beton', ['b2']).map((x) => x.article.id)).toEqual(['b1'])
    // Les articles de la fenêtre ne sont pas comptés deux fois ; une autre référence n'est pas mélangée.
    expect(dejaValidesDeReference(l2, 'R-beton', ['b1', 'b2'])).toEqual([])
    expect(dejaValidesDeReference(l2, 'autre', ['b2'])).toEqual([])
  })
})

// A43 (a) : « un groupe, c'est 2 éléments minimum » (Jérôme). Un rapprochement à un seul article dit « Sans équivalent » (A75, avant « Seul »), jamais « Article interne · 1 ». Les données ne changent pas.
describe('A43a : un rapprochement à un seul article affiche « Sans équivalent »', () => {
  const arts = [...articles, art('m1', 'Murs en agglo 20 cm'), art('m2', 'Enduit', 'BETA')]
  const rs = [...refs, ref('R-murs', 'Murs en agglo 20 cm, main-d’œuvre'), ref('R-enduit', 'Enduit')]
  const ls = construireListe(arts, [...raps, rap('m1', 'R-murs', 1, true), rap('m2', 'R-enduit', 1, false)], rs, new Map())
  const d = (id) => ls.find((x) => x.article.id === id)
  const t = taillesGroupes(ls)

  it('A43a-1 / A75-3.1 : un rapprochement validé à 1 article affiche une pastille grise « Sans équivalent », pas « Article interne · 1 » (liste, ligne d’association, barre d’action)', () => {
    const p = pastilleLigne(d('m1'), t)
    expect(p.texte).toBe(TEXTE_SEUL)
    expect(p.texte).toBe('Sans équivalent')
    expect(p.badge).toBe(BADGE_SEUL)
    expect(p.etincelle).toBe(false)
    expect(p.infobulle).not.toMatch(/groupe/i)
    // Une suggestion seule n'est pas une suggestion (règle du 24/11) : « À rapprocher » ; et si elle passait quand même, jamais « groupe de 1 ».
    expect(pastilleLigne(d('m2'), t).texte).toBe('À rapprocher')
    expect(pastilleLigne({ ...d('c1'), etat: 'suggere' }, new Map()).texte).toBe('À valider') // A75 : repli « À valider » (avant « À valider · seul »), jamais atteint
    // Vue « une ligne par association » (filtre « Rapprochés ») : « Sans équivalent », en gris.
    const lignes = lignesAssociations(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, TRI_ARTICLES_DEFAUT)
    const murs = lignes.find((l) => l.referenceId === 'R-murs')
    expect(textePastilleAssociation(murs)).toBe('Sans équivalent')
    expect(badgePastilleAssociation(murs)).toBe('badge-seul')
    // Barre d'action : un « Sans équivalent » coché n'est pas « déjà en groupe », et le bouton ne parle pas de groupe.
    expect(analyserSelection(ls, ['m1', 'l1']).phrase).toBe('2 articles cochés : 1 sans équivalent, 1 libre')
    expect(analyserSelection(ls, ['m1', 'l1']).libelle).toBe('Rapprocher de « Murs en agglo 20 cm, main-d’œuvre »')
    expect(analyserSelection(ls, ['m1']).aide).toBe(TEXTE_COCHE_UN_LIBRE_SEUL)
    for (const x of ls) expect(pastilleLigne(x, t, taillesAvecSuggestions(ls)).texte).not.toMatch(/· 1$|article interne de 1/)
  })

  it('A43a-2 : un groupe de 2 articles affiche toujours « Article interne « nom » · 2 » (vert) et « Article interne · 2 »', () => {
    expect(pastilleLigne(d('c1'), t).texte).toBe('Article interne « Ciment » · 2')
    expect(pastilleLigne(d('c1'), t).badge).toBe('badge-succes')
    const ciment = lignesAssociations(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, TRI_ARTICLES_DEFAUT).find((l) => l.referenceId === 'R-ciment')
    expect(textePastilleAssociation(ciment)).toBe('Article interne · 2')
    expect(badgePastilleAssociation(ciment)).toBe('badge-succes')
    expect(analyserSelection(ls, ['c1', 'l1']).phrase).toBe('2 articles cochés : 1 déjà dans un article interne, 1 libre')
    expect(analyserSelection(ls, ['c1', 'l1']).libelle).toBe('Ajouter à l’article interne « Ciment »')
  })

  it('A43a-3 : le filtre « Rapprochés » et le compteur restent cohérents : un « Sans équivalent » validé y reste compté comme un article rapproché (comptage inchangé)', () => {
    expect(comptesFiltres(ls).valide).toBe(comptesFiltres(liste).valide + 1)
    expect(texteCompteur(ls)).toMatch(/· 5 rapprochés/)
    expect(filtrerArticles(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }).map((x) => x.article.id)).toContain('m1')
  })
})

// A58 (règle de Jérôme du 29/11/2026) : « le code ne doit pas confondre un rapprochement suggéré d'un rapprochement validé ».
// Données : groupe VALIDÉ « Ciment » de 3 (c1, c2, c3) + 1 suggestion de l'IA pour ce groupe (x1) ; groupe SUGGÉRÉ « Sable » de 4 (s1 à s4) ;
// un article dont la suggestion a été refusée (z1, libre depuis A57) ; un rapprochement validé seul (m1) ; un article libre (l1).
describe('A58 : une suggestion de l’IA n’est jamais comptée comme un rapprochement validé', () => {
  const arts = [art('c1', 'Ciment 25 kg'), art('c2', 'Ciment gris', 'BETA'), art('c3', 'Ciment prompt', 'GAMMA'), art('x1', 'Ciment blanc', 'DELTA'),
    art('s1', 'Sable 0/4'), art('s2', 'Sable lavé', 'BETA'), art('s3', 'Sable fin', 'GAMMA'), art('s4', 'Sable roulé', 'DELTA'),
    art('z1', 'Tube PVC 100'), art('m1', 'Murs en agglo'), art('l1', 'Tube PVC diamètre 100', 'BETA')].map((a) => ({ ...a, unite: 'sac' }))
  const rs = [ref('R-ciment', 'Ciment'), ref('R-sable', 'Sable'), ref('R-murs', 'Murs'), ref('R-tube', 'Tube')]
  const rp = [rap('c1', 'R-ciment', 1, true), rap('c2', 'R-ciment', 1, true), rap('c3', 'R-ciment', 2, true), rap('x1', 'R-ciment', 1, false),
    rap('s1', 'R-sable', 0.5, false), rap('s2', 'R-sable', 1, false), rap('s3', 'R-sable', 1, false), rap('s4', 'R-sable', 1, false), rap('m1', 'R-murs', 1, true)]
  const prix = new Map([['c1', { ...STATS_VIDES, dernierPrix: 10 }], ['x1', { ...STATS_VIDES, dernierPrix: 1 }]])
  const ls = construireListe(arts, rp, rs, prix, [{ article_fournisseur_id: 'z1', refuse_par: 'Essai', refuse_le: '2026-11-20', article_reference_id: 'R-tube', coefficient: 1 }])
  const d = (id) => ls.find((x) => x.article.id === id)
  const t = taillesGroupes(ls), ts = taillesAvecSuggestions(ls)

  it('A58-1 : un article « À valider · groupe de 4 » + un article refusé = 2 articles libres, le bandeau propose « Rapprocher ces 2 articles »', () => {
    expect(pastilleLigne(d('s1'), t, ts).texte).toBe('À valider · article interne de 4')
    expect(pastilleLigne(d('z1'), t, ts).texte).toBe('À rapprocher') // A57 : un ancien refus (5e argument, ignoré) laisse l'article libre
    const a = analyserSelection(ls, ['z1', 's1'])
    expect(a.libres.map((x) => x.article.id)).toEqual(['s1', 'z1'])
    expect(a.enGroupe).toEqual([])
    expect(a.phrase).toBe('2 articles cochés : 2 libres')
    expect(a.type).toBe('rapprocher')
    expect(a.libelle).toBe('Rapprocher ces 2 articles')
  })
  it('A58-1 : deux suggestions du même groupe suggéré sont deux articles libres (plus « déjà dans le même groupe »)', () => {
    expect(analyserSelection(ls, ['s1', 's2']).libelle).toBe('Rapprocher ces 2 articles')
  })
  it('A58-2 : un article vraiment groupé (rapprochement validé) reste « déjà en groupe » ; la suggestion cochée avec lui est libre', () => {
    const a = analyserSelection(ls, ['c1', 's1'])
    expect(a.phrase).toBe('2 articles cochés : 1 déjà dans un article interne, 1 suggestion de l’IA')
    expect(a.libelle).toBe('Ajouter à l’article interne « Ciment »')
    // Les membres du groupe sont les 3 articles VALIDÉS (la suggestion x1 pour ce groupe n'en fait pas partie).
    expect(a.groupes[0].membres.map((m) => m.article.id)).toEqual(['c1', 'c2', 'c3'])
    // Deux groupes VALIDÉS cochés : toujours interdit.
    expect(analyserSelection(ls, ['c1', 'm1', 'l1']).aide).toBe(TEXTE_DEUX_GROUPES)
  })
  it('A58-3 : un « Sans équivalent » (rapprochement validé à un article) le reste, même coché avec une suggestion', () => {
    expect(pastilleLigne(d('m1'), t, ts).texte).toBe('Sans équivalent')
    const a = analyserSelection(ls, ['m1', 's1'])
    expect(a.phrase).toBe('2 articles cochés : 1 sans équivalent, 1 suggestion de l’IA')
    expect(a.libelle).toBe('Rapprocher de « Murs »')
  })
  it('A58-4 : estEnGroupe ne voit que le validé ; aUnRapprochement (ouvrir la fenêtre de SA référence) voit aussi la suggestion', () => {
    expect(['c1', 'x1', 's1', 'm1', 'z1', 'l1'].map((id) => estEnGroupe(d(id)))).toEqual([true, false, false, true, false, false])
    expect(['c1', 'x1', 's1', 'm1', 'z1', 'l1'].map((id) => aUnRapprochement(d(id)))).toEqual([true, true, true, true, false, false])
  })
  it('A58-5 : taille d’un groupe : groupe validé de 3 + 1 suggestion = « · 3 » (pastille de la ligne) ; la suggestion garde « À valider · groupe de 4 »', () => {
    expect(t.get('R-ciment')).toBe(3)
    expect(pastilleLigne(d('c1'), t, ts).texte).toBe('Article interne « Ciment » · 3')
    expect(pastilleLigne(d('x1'), t, ts).texte).toBe('À valider · article interne de 4')
    expect(pastilleLigne(d('x1'), t, ts).etincelle).toBe(true)
    // Un groupe seulement suggéré n'a aucun article validé.
    expect(t.has('R-sable')).toBe(false)
    // A75-2.2 : la 1re pastille reste « · 3 » (validés seulement) ; une 2e dit qu'il reste 1 suggestion. La suggestion n'a qu'UNE pastille.
    expect(pastillesLigne(d('c1'), t, ts).map((p) => [p.sorte, p.texte, p.badge, p.etincelle])).toEqual([
      ['groupe', 'Article interne « Ciment » · 3', 'badge-succes', false], ['suggestions', '1 suggestion', 'badge-attention', true]])
    expect(pastillesLigne(d('x1'), t, ts).map((p) => p.texte)).toEqual(['À valider · article interne de 4'])
  })
  it('A58-6 : les articles internes déjà pris (nom refusé à la création, « existe déjà avec N articles ») comptent toujours les suggestions', () => {
    expect(ts.get('R-ciment')).toBe(4)
    expect(ts.get('R-sable')).toBe(4)
  })
  it('A58-7 : vue « Rapprochés » (une ligne par association) : « Article interne · 3 », et le prix de la suggestion n’entre pas dans la fourchette', () => {
    const l = lignesAssociations(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, TRI_ARTICLES_DEFAUT).find((x) => x.referenceId === 'R-ciment')
    expect(l.nb).toBe(3)
    expect(l.articles.map((x) => x.article.id)).toEqual(['c1', 'c2', 'c3'])
    expect(textePastilleAssociation(l)).toBe('Article interne · 3')
    // A75-2.2 : la ligne « Rapprochés » a aussi sa 2e pastille (suggestions comptées dans toute la liste).
    expect(l.nbSuggeres).toBe(1)
    expect(pastillesReference({ nom: l.nom, nbValides: l.nb, nbSuggeres: l.nbSuggeres, avecNom: false }).map((p) => p.texte)).toEqual(['Article interne · 3', '1 suggestion'])
    expect(l.prixMin).toBe(10)
    // Les compteurs et le filtre « Rapprochés » ne comptaient déjà que les validés (état de chaque article) : inchangés.
    expect(comptesFiltres(ls)).toEqual({ a_rapprocher: 2, suggere: 5, valide: 4 }) // A57 : z1 (ancien refus) est libre
  })
  it('A58-8 : fenêtre « Rapprocher ces 2 articles » (nouvel article interne) : la suggestion vers un AUTRE groupe est un article libre ici', () => {
    const xs = [d('s1'), d('z1')]
    // Coefficient de la suggestion (autre article interne, autre unité possible) non repris : même unité → 1.
    const s = saisiesDepart(xs, 'sac', null)
    expect(s.s1.coefficient).toBe('1')
    // Les deux cochés : les deux sont envoyés (la validation remplace la suggestion), aucun n'est une « suggestion validée ».
    const e = etatAssociation(xs, s, [], [], null)
    expect(e.aEnvoyer.map((l) => [l.id, l.suggestion])).toEqual([['s1', false], ['z1', false]])
    // Décocher la suggestion : elle n'est simplement pas ajoutée (jamais refusée depuis cette fenêtre).
    const sans = { ...s, s1: { coche: false, coefficient: '1' } }
    expect(etatAssociation(xs, sans, [], [], null).sortants).toEqual([])
    expect(etatAssociation(xs, sans, [], [], null).defaite).toBe(false)
    expect(etatAssociation(xs, sans, [], [], null).enregistrerPossible).toBe(false)
    expect(planEnregistrement(xs, sans, [], [], false, null).sortir).toEqual([])
    expect(estMembre(d('s1'), null)).toBe(false)
  })
  it('A58-8 : fenêtre du groupe suggéré lui-même : la suggestion reste un membre « suggéré par l’IA » (comportement inchangé)', () => {
    expect(estMembre(d('s1'), 'R-sable')).toBe(true)
    expect(estLienValide(d('s1'), 'R-sable')).toBe(false)
    expect(saisiesDepart([d('s1')], 'sac', 'R-sable').s1.coefficient).toBe('0,5')
    const xs = [d('s1'), d('s2')]
    expect(etatAssociation(xs, saisiesDepart(xs, 'sac', 'R-sable'), [], [], 'R-sable').aEnvoyer.map((l) => l.suggestion)).toEqual([true, true])
    // Sans article interne donné : l'ancien comportement (tout lien compte).
    expect(estMembre(d('s1'))).toBe(true)
  })
  it('A58-9 : après un enregistrement interrompu, un article validé ailleurs entre-temps rend la fenêtre périmée (il ne sera pas renvoyé) ; les articles déjà écrits par la fenêtre sont ignorés', () => {
    const vus = [d('s1'), d('z1')]
    // La fenêtre a écrit z1 (nouvel article interne R-neuf), puis l'envoi de s1 a échoué.
    const ecritParLaFenetre = rap('z1', 'R-neuf', 1, true)
    const relue = (autres) => construireListe(arts, [...rp.filter((r) => !['s1', 'z1'].includes(r.article_fournisseur_id)), ecritParLaFenetre, ...autres], [...rs, ref('R-neuf', 'Neuf')], new Map())
      .filter((x) => ['s1', 'z1'].includes(x.article.id))
    // Personne d'autre n'a rien changé : la fenêtre reste utilisable (s1 sera renvoyé au prochain clic).
    const ok = relectureApresEchec(vus, relue([rap('s1', 'R-sable', 0.5, false)]), ['z1'])
    expect(ok.perime).toBe(false)
    expect(ok.message).toBeNull()
    expect(ok.vus.map((x) => x.article.id)).toEqual(['s1', 'z1'])
    // s1 a été validé ailleurs dans son groupe « Sable » : périmée, avec un message ; sans le contrôle, s1 aurait été renvoyé et serait sorti de « Sable ».
    const ko = relectureApresEchec(vus, relue([rap('s1', 'R-sable', 0.5, true)]), ['z1'])
    expect(ko.perime).toBe(true)
    expect(ko.message).toBe('Un autre article a changé entre-temps (quelqu’un d’autre l’a modifié) : ferme la fenêtre, regarde la liste à jour, puis recommence.')
    // Sans ignorer les articles déjà écrits, z1 serait compté à tort comme « changé ailleurs ».
    expect(relectureApresEchec(vus, relue([rap('s1', 'R-sable', 0.5, false)]), []).perime).toBe(true)
  })
})

// A75 (décision de Jérôme du 30/11 : « on doit afficher pareil dans TOUS les filtres ») : deux pastilles sur une ligne validée qui a des suggestions en attente ;
// « Seul » devient « Sans équivalent » ; un article libre coché seul propose « Sans équivalent ».
// Données : « Vis » = 1 validé (v1) + 1 suggestion (v2) ; « Colle » = groupe validé de 3 (k1, k2, k3) + 2 suggestions (k4, k5) ; « Murs » = validé seul sans suggestion (m1) ; libres l1, l2.
describe('A75 : mêmes pastilles partout, « Sans équivalent »', () => {
  const arts = [art('v1', 'Vis 5x50'), art('v2', 'Vis bois 5x50', 'BETA'), art('k1', 'Colle C1'), art('k2', 'Colle C2', 'BETA'), art('k3', 'Colle C3', 'GAMMA'),
    art('k4', 'Colle C4', 'DELTA'), art('k5', 'Colle C5', 'EPSILON'), art('m1', 'Murs'), art('l1', 'Parpaing 20'), art('l2', 'Gravier', 'BETA')]
  const rs = [ref('R-vis', 'Vis'), ref('R-colle', 'Colle'), ref('R-murs', 'Murs')]
  const rp = [rap('v1', 'R-vis', 1, true), rap('v2', 'R-vis', 1, false), rap('k1', 'R-colle', 1, true), rap('k2', 'R-colle', 1, true), rap('k3', 'R-colle', 1, true),
    rap('k4', 'R-colle', 1, false), rap('k5', 'R-colle', 1, false), rap('m1', 'R-murs', 1, true)]
  const prix = new Map([['v1', { ...STATS_VIDES, dernierPrix: 10 }], ['v2', { ...STATS_VIDES, dernierPrix: 1 }]])
  const ls = construireListe(arts, rp, rs, prix)
  const d = (id) => ls.find((x) => x.article.id === id)
  const t = taillesGroupes(ls), ts = taillesAvecSuggestions(ls)
  const textes = (id) => pastillesLigne(d(id), t, ts).map((p) => p.texte)
  const rapproches = () => lignesAssociations(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'] }, TRI_ARTICLES_DEFAUT)

  it('A75-2.1 1 validé + 1 suggestion : la ligne validée dit « Sans équivalent » (gris) PUIS « ✨ 1 suggestion » (orange) ; la suggestion dit seulement « ✨ À valider · groupe de 2 » ; le prix « Rapprochés » ne compte que le validé', () => {
    const p = pastillesLigne(d('v1'), t, ts)
    expect(p.map((x) => [x.sorte, x.texte, x.badge, x.etincelle])).toEqual([['sans_equivalent', 'Sans équivalent', 'badge-seul', false], ['suggestions', '1 suggestion', 'badge-attention', true]])
    expect(p[1].infobulle).toBe('1 suggestion de l’IA à valider pour « Vis »')
    expect(p[0].infobulle).toBe('sans équivalent pour l’instant (article interne « Vis »)')
    expect(textes('v2')).toEqual(['À valider · article interne de 2'])
    expect(pastilleLigne(d('v1'), t, ts).texte).toBe('Sans équivalent') // la 1re, pour les appelants d'avant
    // Même règle avec une recherche (les tailles se calculent sur toute la liste).
    const cherche = filtrerArticles(ls, { ...CRITERES_ARTICLES_VIDES, recherche: 'vis 5x50' })
    expect(cherche.map((x) => x.article.id)).toEqual(['v1', 'v2'])
    expect(pastillesLigne(cherche[0], t, ts).map((x) => x.texte)).toEqual(['Sans équivalent', '1 suggestion'])
    const vis = rapproches().find((l) => l.referenceId === 'R-vis')
    expect([vis.nb, vis.nbSuggeres, vis.prixMin, vis.prixMax]).toEqual([1, 1, 10, 10])
    expect(pastillesReference({ nom: vis.nom, nbValides: vis.nb, nbSuggeres: vis.nbSuggeres, avecNom: false }).map((x) => x.texte)).toEqual(['Sans équivalent', '1 suggestion'])
  })
  it('A75-2.2 groupe validé de 3 + 2 suggestions : « Article interne « Colle » · 3 » PUIS « ✨ 2 suggestions » ; ligne « Rapprochés » : « Article interne · 3 » PUIS « ✨ 2 suggestions »', () => {
    for (const id of ['k1', 'k2', 'k3']) expect(textes(id)).toEqual(['Article interne « Colle » · 3', '2 suggestions'])
    for (const id of ['k4', 'k5']) expect(textes(id)).toEqual(['À valider · article interne de 5'])
    const colle = rapproches().find((l) => l.referenceId === 'R-colle')
    expect(colle.nbSuggeres).toBe(2)
    expect(pastillesReference({ nom: colle.nom, nbValides: colle.nb, nbSuggeres: colle.nbSuggeres, avecNom: false }).map((x) => x.texte)).toEqual(['Article interne · 3', '2 suggestions'])
  })
  it('A75-2.3 rien d’autre ne bouge : sans suggestion, UNE pastille ; nombres des filtres, phrase de la barre, filtre « Groupe / Sans équivalent »', () => {
    expect(textes('m1')).toEqual(['Sans équivalent'])
    expect(textes('l1')).toEqual(['À rapprocher'])
    expect(comptesFiltres(ls)).toEqual({ a_rapprocher: 2, suggere: 3, valide: 5 })
    expect(analyserSelection(ls, ['v1', 'l1']).phrase).toBe('2 articles cochés : 1 sans équivalent, 1 libre')
    const noms = (tailles) => lignesAssociations(ls, { ...CRITERES_ARTICLES_VIDES, etats: ['valide'], tailles }, TRI_ARTICLES_DEFAUT).map((l) => l.referenceId)
    expect(noms(['seul'])).toEqual(['R-murs', 'R-vis'])
    expect(noms(['groupe'])).toEqual(['R-colle'])
  })
  it('A75-3.1 le mot « Seul » n’est plus dans les textes de l’écran (pastilles, filtre, phrase de la barre)', () => {
    const tous = [...ls.flatMap((x) => pastillesLigne(x, t, ts).map((p) => p.texte)), ...rapproches().map(textePastilleAssociation), analyserSelection(ls, ['m1', 'l1']).phrase]
    for (const s of tous) expect(s).not.toMatch(/\bSeul\b|\bseul\b/)
  })
  it('A75-4.3 UN article libre coché : « Sans équivalent » ; deux cochés, ou une suggestion seule, ou un validé seul : pas ce bouton', () => {
    const a = analyserSelection(ls, ['l1'])
    expect([a.type, a.libelle, a.aide]).toEqual(['sans_equivalent', 'Sans équivalent', 'Coche un autre article fournisseur pour le rapprocher, ou marque celui-ci sans équivalent.'])
    expect(analyserSelection(ls, ['l1', 'l2']).type).toBe('rapprocher')
    expect(analyserSelection(ls, ['v2']).type).toBe('impossible')
    expect(analyserSelection(ls, ['m1']).type).toBe('impossible')
  })
  it('A75-4.3 une suggestion restée seule sur sa référence est « À rapprocher » pour l’écran : elle a le bouton', () => {
    const seule = construireListe([art('q1', 'Tuile')], [rap('q1', 'R-tuile', 1, false)], [ref('R-tuile', 'Tuile')], new Map())
    expect(seule[0].etat).toBe('a_rapprocher')
    expect(analyserSelection(seule, ['q1']).type).toBe('sans_equivalent')
  })
  it('A75-4.5 plus tard : l’article « Sans équivalent » coché avec un article libre propose « Rapprocher de « … » »', () => {
    const a = analyserSelection(ls, ['m1', 'l1'])
    expect(a.type).toBe('ajouter')
    expect(a.libelle).toBe('Rapprocher de « Murs »')
  })
})

describe('040 : pastille « Refusé par … » d’un article libre', () => {
  // s1 et s2 : suggestion de l'IA vers « Sable » (une suggestion relie au moins deux articles, sinon l'article est libre) ; v1 : rapproché.
  const arts = [art('l1', 'Parpaing 20'), art('s1', 'Sable 0/4'), art('s2', 'Sable lavé', 'BETA'), art('v1', 'Vis 5x50')]
  const rs = [ref('R-sable', 'Sable'), ref('R-vis', 'Vis'), ref('R-ciment', 'Ciment 35 kg')]
  const rp = [rap('s1', 'R-sable', 1, false), rap('s2', 'R-sable', 1, false), rap('v1', 'R-vis', 1, true)]
  const ls = construireListe(arts, rp, rs, new Map())
  const d = (id) => ls.find((x) => x.article.id === id)
  const t = taillesGroupes(ls), ts = taillesAvecSuggestions(ls)
  const lignes = [
    { article_fournisseur_id: 'l1', article_reference_id: 'R-ciment', refuse_par: 'lea@exemple.fr', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' },
    { article_fournisseur_id: 'l1', article_reference_id: 'R-sable', refuse_par: 'paul@exemple.fr', refuse_le: '2026-11-20T10:00:00Z', par_ou: 'ecran' },
    // Un article suggéré ou rapproché avec un refus en cours (autre paire) : jamais de pastille « Refusé ».
    { article_fournisseur_id: 's1', article_reference_id: 'R-ciment', refuse_par: 'lea@exemple.fr', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' },
    { article_fournisseur_id: 'v1', article_reference_id: 'R-ciment', refuse_par: 'lea@exemple.fr', refuse_le: '2026-11-30T10:00:00Z', par_ou: 'ecran' },
  ]
  const refus = { parArticle: refusParArticle(lignes), moi: 'lea@exemple.fr', membres: null, references: rs }
  it('R10 article libre refusé par toi : « À rapprocher » puis la pastille grise « Refusé par toi » ; infobulle : chaque refus avec sa date et le nom, le plus récent d’abord', () => {
    const p = pastillesLigne(d('l1'), t, ts, refus)
    expect(p.map((x) => [x.sorte, x.texte])).toEqual([['a_rapprocher', 'À rapprocher'], ['refus', 'Refusé par toi']])
    expect(p[1].badge).toBe(BADGE_REFUS)
    expect(BADGE_REFUS).toBe('badge-refus')
    expect(p[1].etincelle).toBe(false)
    expect(p[1].infobulle).toBe('Refusé par toi le 30/11/2026 : « Ciment 35 kg »\nRefusé par Paul le 20/11/2026 : « Sable »')
  })
  it('R10 jamais de pastille « Refusé » sur un article suggéré ou rapproché ; cas vide : aucun refus → une seule pastille, comme avant', () => {
    expect(pastillesLigne(d('s1'), t, ts, refus).map((x) => x.sorte)).not.toContain('refus')
    expect(pastillesLigne(d('v1'), t, ts, refus).map((x) => x.sorte)).not.toContain('refus')
    expect(pastillesLigne(d('l1'), t, ts).map((x) => x.texte)).toEqual(['À rapprocher'])
    expect(pastillesLigne(d('l1'), t, ts, { ...refus, parArticle: new Map() }).map((x) => x.texte)).toEqual(['À rapprocher'])
    expect(pastilleRefus('l1', null)).toBe(null)
    expect(pastilleLigne(d('l1'), t, ts).texte).toBe('À rapprocher')
  })
})
