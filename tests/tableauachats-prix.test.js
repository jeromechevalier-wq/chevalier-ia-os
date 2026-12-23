import { describe, it } from 'node:test'
import { expect } from './_expect-tableauachats.js'
import { FILTRES_PAR_ONGLET, appliquerChangement, memoireParDefaut, reinitialiser } from '../js/modules/tableauachats/filtrage.js'
import { chiffresCourbe, chiffresPrix } from '../js/modules/achatscommun/courbe-prix.js'
import { chiffresCarte, FILTRES_ETAT, SEUIL_ECART_FORT, ecartFort, classeArticle, classeLigne, comparerDerniersPrix, comptesEtats, etatArticle } from '../js/modules/tableauachats/prix.js'
import { ORDRE_PRIX_LIGNES, SEUIL_AFFICHAGE_ZERO, enBase100, enHausse, fenetre12Mois, filtrerGroupes, groupesPrix, lettreArticle, seriesGroupe, trierGroupes, variationNulle } from '../js/modules/tableauachats/prix.js'
import { achatsDe, agenceDe, chantierDe, correspond, evolutionArticles, filtrerArticles, filtrerLignesPrix, memeReference, pontDe, seriePrix, trierArticles,                                                  } from '../js/modules/tableauachats/prix.js'
import * as O from '../js/modules/achatscommun/courbe-prix.js' // 23/12/2026 : options.js (graphiques de l'ancien tableau de bord) est rangé ; la courbe d'un groupe vit ici
import { formater } from '../js/modules/tableauachats/formats.js'

let n = 0
const L = (o                    )            => ({ ligne_id: `l${++n}`, facture_id: 'f1', numero: 'F-1', date_prix: '2026-06-01', fournisseur: 'Aciers du Sud', etablissement_id: 'e1', nom_agence: 'Agence Nord', ville: 'Ville A',
  chantier_id: 'c1', chantier: 'Maison', article_fournisseur_id: 'a1', reference_fournisseur: 'HA10', designation: 'Acier HA 10 barre 6 m', unite: 'kg', unite_normalisee: 'kg', quantite: 1, montant_ht: 100, prix_net: 100,
  article_reference_id: null, libelle_reference: null, unite_reference: null, coefficient: null, prix_unite_reference: null, rapproche: false, origine_rapprochement: null, ...o })
const A = (o                           )                   => ({ article_fournisseur_id: 'a1', fournisseur: 'Aciers du Sud', reference_fournisseur: 'HA10', designation: 'Acier HA 10 barre 6 m', unite: 'kg',
  article_reference_id: null, libelle_reference: null, unite_reference: null, coefficient: null, rapproche: false, origine_rapprochement: null, ...o })
const COULEURS             = { panneau: '#222', texte: '#fff', texte2: '#aaa', bordure: '#333', accent: '#ec0', serie: '#6af', bon: '#6d9', attention: '#fb6', mauvais: '#f88', neutre: '#aaa', palette: ['#1', '#2', '#3'] }

describe('Prix et hausses : calculs', () => {
  it('1 : la série de prix a un point par jour ; le même jour, moyenne pondérée par les quantités', () => {
    const s = seriePrix([L({ date_prix: '2026-06-02', quantite: 1, montant_ht: 100 }), L({ date_prix: '2026-06-02', quantite: 3, montant_ht: 360 }), L({ date_prix: '2026-05-01', quantite: 2, montant_ht: 200 })])
    expect(s.map((p) => p.date)).toEqual(['2026-05-01', '2026-06-02'])
    expect(s[1].prix).toBeCloseTo(115) // (100 + 360) / (1 + 3), pas la moyenne simple de 100 et 120
    expect(s[1].nb_lignes).toBe(2); expect(s[1].quantite).toBe(4)
  })
  it('2 : variation entre le premier et le dernier jour ; non calculable avec une seule date', () => {
    const [a] = evolutionArticles([L({ date_prix: '2026-01-10', montant_ht: 100 }), L({ date_prix: '2026-03-10', montant_ht: 110 }), L({ date_prix: '2026-06-10', montant_ht: 125 })], [A({})])
    expect(a.prix_premier).toBe(100); expect(a.prix_dernier).toBe(125); expect(a.variation_pct).toBe(25)
    expect(a.date_premier).toBe('2026-01-10'); expect(a.date_dernier).toBe('2026-06-10'); expect(a.nb_achats).toBe(3); expect(a.nb_dates).toBe(3)
    expect(a.prix_min).toBe(100); expect(a.prix_max).toBe(125); expect(a.depense).toBe(335)
    const [b] = evolutionArticles([L({ date_prix: '2026-01-10' }), L({ date_prix: '2026-01-10', montant_ht: 300, quantite: 2 })], [])
    expect(b.nb_dates).toBe(1); expect(b.variation_pct).toBeNull()
  })
  it('3 : le filtre du haut (Période, Chantier) s’applique aux lignes, et les chiffres sont RECALCULÉS sur la sélection', () => {
    const lignes = [L({ date_prix: '2025-01-10', montant_ht: 100 }), L({ date_prix: '2026-02-10', montant_ht: 200, chantier: 'Garage', chantier_id: 'c2' }), L({ date_prix: '2026-06-10', montant_ht: 220 }), L({ date_prix: '2026-07-10', montant_ht: 231, chantier: null, chantier_id: null })]
    const tout = evolutionArticles(lignes, [])[0]
    expect(tout.variation_pct).toBe(131); expect(tout.nb_achats).toBe(4); expect(tout.depense).toBe(751)
    const per = filtrerLignesPrix(lignes, { periode: { type: 'periode', libelle: 'x', du: '2026-01-01', au: '2026-12-31' } })
    const a = evolutionArticles(per, [])[0]
    expect(a.nb_achats).toBe(3); expect(a.prix_premier).toBe(200); expect(a.variation_pct).toBe(15.5); expect(a.depense).toBe(651)
    expect(filtrerLignesPrix(lignes, { chantier: { type: 'liste', choix: ['Garage'] } }).map((l) => l.date_prix)).toEqual(['2026-02-10'])
    expect(filtrerLignesPrix(lignes, { chantier: { type: 'liste', choix: ['Sans chantier'] } }).map((l) => l.date_prix)).toEqual(['2026-07-10'])
    expect(chantierDe({ chantier: '' })).toBe('Sans chantier')
    expect(filtrerLignesPrix(lignes, { periode: { type: 'periode', libelle: 'x', du: '2030-01-01', au: null } })).toEqual([])
  })
  it('4 : filtre Fournisseur par nom (sans casse ni accents) et filtre Agence', () => {
    const lignes = [L({}), L({ fournisseur: 'BÉTON  Exemple', article_fournisseur_id: 'a2' }), L({ etablissement_id: 'e2', nom_agence: 'Agence Sud', ville: 'Ville B' }), L({ etablissement_id: null, nom_agence: null, ville: null })]
    expect(filtrerLignesPrix(lignes, {}, { fournisseurs: ['béton exemple'] }).length).toBe(1)
    expect(filtrerLignesPrix(lignes, {}, { fournisseurs: [] }).length).toBe(4)
    expect(agenceDe(lignes[2])).toBe('Agence Sud (Ville B)'); expect(agenceDe(lignes[3])).toBe('Sans agence')
    expect(agenceDe({ etablissement_id: 'e', nom_agence: 'Dépôt de Ville B', ville: 'Ville B' })).toBe('Dépôt de Ville B')
    expect(filtrerLignesPrix(lignes, {}, { agences: ['Agence Sud (Ville B)'] }).length).toBe(1)
  })
  it('5 : signaux « agences différentes », « peu de données » (moins de 3 achats) et « unités différentes »', () => {
    const [a] = evolutionArticles([L({}), L({ etablissement_id: 'e2', unite_normalisee: 't' })], [])
    expect(a.agences_differentes).toBe(true); expect(a.nb_agences).toBe(2); expect(a.unites_differentes).toBe(true); expect(a.peu_de_donnees).toBe(true)
    const [b] = evolutionArticles([L({}), L({}), L({ etablissement_id: null })], [])
    expect(b.agences_differentes).toBe(false); expect(b.nb_agences).toBe(1) // une facture sans agence ne compte pas comme une agence
    expect(b.unites_differentes).toBe(false); expect(b.peu_de_donnees).toBe(false)
  })
  it('6 : tri par défaut = poids en euros (dépense décroissante) ; tri cliquable, vides à la fin', () => {
    const lignes = [L({ article_fournisseur_id: 'petit', designation: 'Vis', montant_ht: 10 }), L({ article_fournisseur_id: 'gros', designation: 'Béton', montant_ht: 900, date_prix: '2026-01-01' }), L({ article_fournisseur_id: 'gros', designation: 'Béton', montant_ht: 990, date_prix: '2026-02-01' }), L({ article_fournisseur_id: 'moyen', designation: 'Acier', montant_ht: 500 })]
    const a = evolutionArticles(lignes, [])
    expect(a.map((x) => x.article_fournisseur_id)).toEqual(['gros', 'moyen', 'petit'])
    expect(trierArticles(a, { cle: 'designation', sens: 'asc' }).map((x) => x.designation)).toEqual(['Acier', 'Béton', 'Vis'])
    expect(trierArticles(a, { cle: 'variation_pct', sens: 'asc' }).map((x) => x.article_fournisseur_id)).toEqual(['gros', 'moyen', 'petit']) // sans variation : à la fin, par dépense
    expect(trierArticles(a, { cle: 'variation_pct', sens: 'desc' })[0].article_fournisseur_id).toBe('gros')
  })
  it('7 : recherche sans accents ni casse sur désignation, référence et fournisseur (« HA10 » trouve « HA 10 »)', () => {
    const a = { designation: 'Acier HA 10 barre 6 m', reference_fournisseur: 'REF-778', fournisseur: 'Aciéries Générales' }
    expect(correspond(a, 'ha10')).toBe(true); expect(correspond(a, 'HA 10')).toBe(true); expect(correspond(a, 'acieries')).toBe(true)
    expect(correspond(a, 'ref-778')).toBe(true); expect(correspond(a, 'barre generales')).toBe(true); expect(correspond(a, '  ')).toBe(true)
    expect(correspond(a, 'ha12')).toBe(false); expect(correspond(a, 'acier ciment')).toBe(false)
  })
  it('8 : « hausses seulement » et « cacher peu de données »', () => {
    const lignes = [
      L({ article_fournisseur_id: 'hausse', date_prix: '2026-01-01', montant_ht: 100 }), L({ article_fournisseur_id: 'hausse', date_prix: '2026-02-01', montant_ht: 105 }), L({ article_fournisseur_id: 'hausse', date_prix: '2026-03-01', montant_ht: 110 }),
      L({ article_fournisseur_id: 'baisse', date_prix: '2026-01-01', montant_ht: 100 }), L({ article_fournisseur_id: 'baisse', date_prix: '2026-02-01', montant_ht: 90 }),
      L({ article_fournisseur_id: 'seul' }),
    ]
    const a = evolutionArticles(lignes, [])
    expect(filtrerArticles(a, { haussesSeulement: true }).map((x) => x.article_fournisseur_id)).toEqual(['hausse'])
    expect(filtrerArticles(a, { cacherPeuDeDonnees: true }).map((x) => x.article_fournisseur_id)).toEqual(['hausse'])
    expect(filtrerArticles(a, {}).length).toBe(3)
    expect(filtrerArticles(a, { recherche: 'introuvable' })).toEqual([])
  })
  it('9 : les lignes sans article sont exclues du tableau ; les attributs viennent de la vue, les chiffres des lignes', () => {
    const a = evolutionArticles([L({ article_fournisseur_id: null }), L({ designation: 'écrit sur la ligne', reference_fournisseur: null })], [A({ designation: 'Nom de la fiche', reference_fournisseur: 'R1' })])
    expect(a.length).toBe(1); expect(a[0].designation).toBe('Nom de la fiche'); expect(a[0].reference_fournisseur).toBe('R1'); expect(a[0].nb_achats).toBe(1)
    expect(evolutionArticles([], [A({})])).toEqual([])
  })
  it('10 : article rapproché : prix en unité de référence et comparaison avec les autres fournisseurs du même article de référence', () => {
    const lignes = [L({ article_fournisseur_id: 'a1', montant_ht: 50 }), L({ article_fournisseur_id: 'a2', fournisseur: 'Autre', montant_ht: 2 }), L({ article_fournisseur_id: 'a3', fournisseur: 'Tiers', montant_ht: 3 }), L({ article_fournisseur_id: 'a4' })]
    const attr = [A({ article_fournisseur_id: 'a1', rapproche: true, origine_rapprochement: 'valide', article_reference_id: 'r1', libelle_reference: 'Gaine', unite_reference: 'm', coefficient: 0.02 }),
      A({ article_fournisseur_id: 'a2', rapproche: true, origine_rapprochement: 'automatique', article_reference_id: 'r1', coefficient: 1 }), A({ article_fournisseur_id: 'a3', rapproche: true, origine_rapprochement: 'valide', article_reference_id: 'r2', coefficient: 1 }), A({ article_fournisseur_id: 'a4' })]
    const a = evolutionArticles(lignes, attr), a1 = a.find((x) => x.article_fournisseur_id === 'a1') , a4 = a.find((x) => x.article_fournisseur_id === 'a4') 
    expect(a1.prix_dernier_reference).toBeCloseTo(1) // une couronne de 50 m à 50 € : 1 € le mètre (coefficient 0,02)
    expect(a1.origine_rapprochement).toBe('valide'); expect(a4.rapproche).toBe(false); expect(a4.prix_dernier_reference).toBeNull()
    expect(memeReference(a, a1).map((x) => x.article_fournisseur_id)).toEqual(['a2'])
    expect(memeReference(a, a1)[0].origine_rapprochement).toBe('automatique')
    expect(memeReference(a, a4)).toEqual([])
  })
  it('11 : pont automatique d’un article (appliqué ou seulement proposé) et détail des achats du plus récent au plus ancien', () => {
    const ponts         = [{ article_source_id: 'a1', article_cible_id: 'a9', fournisseur: 'X', designation: 'D', reference_cible: 'R9', motif: 'Même fournisseur, même désignation', origine: 'automatique', cible_rapprochee: false, source_rapprochee: false, applique: false, libelle_reference: null }]
    expect(pontDe(ponts, 'a1')?.applique).toBe(false); expect(pontDe(ponts, 'a2')).toBeNull()
    const lignes = [L({ date_prix: '2026-01-01' }), L({ date_prix: '2026-03-01' }), L({ article_fournisseur_id: 'autre', date_prix: '2026-04-01' })]
    expect(achatsDe(lignes, 'a1').map((l) => l.date_prix)).toEqual(['2026-03-01', '2026-01-01'])
  })
  it('12d : la fenêtre par défaut couvre les 12 derniers mois', () => {
    expect(fenetre12Mois(new Date(2026, 10, 24))).toEqual({ du: '2025-11-24', au: '2026-11-24' })
  })
  it('12b C8-15 : un prix s’écrit avec 2 décimales (décision de Jérôme du 30/11/2026), sauf sous le demi-centime ; une quantité n’est pas arrondie à l’entier', () => {
    expect(formater(0.0185, 'prix')).toMatch(/^0,02\s€$/); expect(formater(3.534, 'prix')).toMatch(/^3,53\s€$/); expect(formater(0.002, 'prix')).toMatch(/^0,002\s€$/); expect(formater(0, 'prix')).toMatch(/^0,00\s€$/); expect(formater(1.1, 'prix')).toMatch(/^1,10\s€$/); expect(formater(118.456, 'prix')).toMatch(/^118,46\s€$/)
    expect(formater(12.5, 'decimal2')).toBe('12,5'); expect(formater(null, 'prix')).toBe('')
  })
  it('14 : lecture : les lignes les plus récentes d’abord (au plafond, ce sont les plus anciennes qui manquent) ; la lecture par pages (plafond dit, jamais en silence) est celle de la couche d’accès de l’OS, testée ailleurs', () => {
    expect(ORDRE_PRIX_LIGNES).toEqual([{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }])
  })
  it('15 : « en hausse » SANS SEUIL (131, décision de Jérôme du 19/12/2026) : au moins 2 dates et le dernier prix au-dessus du prix d\u2019avant ; « = 0 % » reste un affichage', () => {
    // L'affichage de la colonne « Var. » (premier -> dernier) garde son seuil de 0,05 % ; il ne décide plus d'une hausse.
    expect(SEUIL_AFFICHAGE_ZERO).toBe(0.05)
    expect(variationNulle(0.04)).toBe(true); expect(variationNulle(-0.04)).toBe(true); expect(variationNulle(0.05)).toBe(false); expect(variationNulle(-3)).toBe(false)
    expect(enHausse({ en_hausse: true })).toBe(true); expect(enHausse({ en_hausse: false })).toBe(false); expect(enHausse({ variation_pct: 20 })).toBe(false); expect(enHausse({})).toBe(false)
    const deux = (id, p1, p2) => [L({ article_fournisseur_id: id, date_prix: '2026-01-01', quantite: 10000, montant_ht: p1 * 10000 }), L({ article_fournisseur_id: id, date_prix: '2026-02-01', quantite: 10000, montant_ht: p2 * 10000 })]
    const lignes = [...deux('infime', 1, 1.0004), ...deux('vraie', 100, 101), ...deux('egal', 5, 5), ...deux('baisse', 8, 7),
      // 10 -> 12 -> 11 : pas en hausse (11 contre 12) ; 12 -> 10 -> 11 : en hausse (11 contre 10) ; une seule date : jamais.
      L({ article_fournisseur_id: 'zig-bas', date_prix: '2026-01-01', montant_ht: 10 }), L({ article_fournisseur_id: 'zig-bas', date_prix: '2026-02-01', montant_ht: 12 }), L({ article_fournisseur_id: 'zig-bas', date_prix: '2026-03-01', montant_ht: 11 }),
      L({ article_fournisseur_id: 'zig-haut', date_prix: '2026-01-01', montant_ht: 12 }), L({ article_fournisseur_id: 'zig-haut', date_prix: '2026-02-01', montant_ht: 10 }), L({ article_fournisseur_id: 'zig-haut', date_prix: '2026-03-01', montant_ht: 11 }),
      L({ article_fournisseur_id: 'seul', date_prix: '2026-01-01', montant_ht: 10 }),
      // 132 (la hausse reste visible tant qu'elle n'est pas décidée) : 10 -> 12 -> 12 reste en hausse (prix d'avant 10, passage au 1er achat à 12) ; 10 -> 12 -> 11 -> 11 : pas en hausse (avant 12) ;
      // 10 -> 12 -> 10 -> 12 : en hausse (avant 10 le 3e achat, passage le 4e) ; 10 -> 10 -> 10 : aucun prix différent, pas de prix d'avant.
      L({ article_fournisseur_id: 'persiste', date_prix: '2026-01-01', montant_ht: 10 }), L({ article_fournisseur_id: 'persiste', date_prix: '2026-02-01', montant_ht: 12 }), L({ article_fournisseur_id: 'persiste', date_prix: '2026-03-01', montant_ht: 12 }),
      L({ article_fournisseur_id: 'deux-a-11', date_prix: '2026-01-01', montant_ht: 10 }), L({ article_fournisseur_id: 'deux-a-11', date_prix: '2026-02-01', montant_ht: 12 }), L({ article_fournisseur_id: 'deux-a-11', date_prix: '2026-03-01', montant_ht: 11 }), L({ article_fournisseur_id: 'deux-a-11', date_prix: '2026-04-01', montant_ht: 11 }),
      L({ article_fournisseur_id: 'retour', date_prix: '2026-01-01', montant_ht: 10 }), L({ article_fournisseur_id: 'retour', date_prix: '2026-02-01', montant_ht: 12 }), L({ article_fournisseur_id: 'retour', date_prix: '2026-03-01', montant_ht: 10 }), L({ article_fournisseur_id: 'retour', date_prix: '2026-04-01', montant_ht: 12 }),
      L({ article_fournisseur_id: 'pareil', date_prix: '2026-01-01', montant_ht: 10 }), L({ article_fournisseur_id: 'pareil', date_prix: '2026-02-01', montant_ht: 10 }), L({ article_fournisseur_id: 'pareil', date_prix: '2026-03-01', montant_ht: 10 })]
    const a = evolutionArticles(lignes, [])
    const de = (id) => a.find((x) => x.article_fournisseur_id === id)
    expect(de('infime').variation_pct).toBe(0.04) // « = 0 % » à l'écran, mais bien une hausse
    expect(a.filter(enHausse).map((x) => x.article_fournisseur_id).sort()).toEqual(['infime', 'persiste', 'retour', 'vraie', 'zig-haut'])
    expect(de('zig-haut').variation_pct).toBe(-8.33) // négative : le « premier -> dernier » garde son sens
    expect(de('zig-haut').prix_avant).toBe(10); expect(de('zig-haut').date_avant).toBe('2026-02-01')
    expect(de('zig-bas').prix_avant).toBe(12); expect(de('seul').prix_avant).toBe(null); expect(de('seul').date_avant).toBe(null)
    expect(de('zig-haut').date_passage).toBe('2026-03-01')
    expect(de('persiste').prix_avant).toBe(10); expect(de('persiste').date_avant).toBe('2026-01-01'); expect(de('persiste').date_passage).toBe('2026-02-01') // le PREMIER achat à 12
    expect(de('deux-a-11').prix_avant).toBe(12); expect(de('deux-a-11').date_passage).toBe('2026-03-01')
    expect(de('retour').prix_avant).toBe(10); expect(de('retour').date_avant).toBe('2026-03-01'); expect(de('retour').date_passage).toBe('2026-04-01')
    expect(de('pareil').prix_avant).toBe(null); expect(de('pareil').date_passage).toBe(null); expect(de('pareil').en_hausse).toBe(false)
    expect(filtrerArticles(a, { haussesSeulement: true }).map((x) => x.article_fournisseur_id).sort()).toEqual(['infime', 'persiste', 'retour', 'vraie', 'zig-haut'])
  })
  it('15 ter : le bruit d\u2019arrondi ne fait pas disparaître la hausse (132, relecture B1) : même tolérance que la base, dans les deux sens', () => {
    const J = (jour, quantite, montant_ht) => L({ article_fournisseur_id: 'x', date_prix: jour, quantite, montant_ht })
    // 1,00 (10 u) puis 7 u = 10,00 € (1,4286) puis 3 u = 4,29 € (1,43) : le 2e jour ne diffère pas du dernier : avant 1,00, passage au 2e jour.
    const a = chiffresPrix([J('2026-01-01', 10, 10), J('2026-02-01', 7, 10), J('2026-03-01', 3, 4.29)])
    expect(a.prix_avant).toBe(1); expect(a.date_avant).toBe('2026-01-01'); expect(a.date_passage).toBe('2026-02-01'); expect(a.en_hausse).toBe(true)
    // Sens inverse : 1,00 puis 1,43 (3 u) puis 1,428571 (7 u).
    const b = chiffresPrix([J('2026-01-01', 10, 10), J('2026-02-01', 3, 4.29), J('2026-03-01', 7, 10)])
    expect(b.prix_avant).toBe(1); expect(b.date_passage).toBe('2026-02-01'); expect(b.en_hausse).toBe(true)
  })
  it('15 bis : deux achats le même jour comptent pour UNE date ; un groupe est en hausse dès qu\u2019un de ses articles l\u2019est', () => {
    const r = { rapproche: true, article_reference_id: 'r1', libelle_reference: 'Rond' }
    const lignes = [L({ article_fournisseur_id: 'a', date_prix: '2026-01-01', quantite: 10, montant_ht: 1000, ...r }), L({ article_fournisseur_id: 'a', date_prix: '2026-02-01', quantite: 10, montant_ht: 1000, ...r }), L({ article_fournisseur_id: 'a', date_prix: '2026-02-01', quantite: 10, montant_ht: 1200, ...r }),
      L({ article_fournisseur_id: 'b', date_prix: '2026-01-01', quantite: 10, montant_ht: 500, ...r }), L({ article_fournisseur_id: 'b', date_prix: '2026-02-01', quantite: 10, montant_ht: 400, ...r })]
    const a = evolutionArticles(lignes, [])
    expect(a.find((x) => x.article_fournisseur_id === 'a').nb_dates).toBe(2) // 110 (moyenne du jour) contre 100 : en hausse
    expect(a.find((x) => x.article_fournisseur_id === 'a').en_hausse).toBe(true)
    expect(a.find((x) => x.article_fournisseur_id === 'b').en_hausse).toBe(false)
    const g = groupesPrix(a)
    expect(g.length).toBe(1); expect(g[0].en_hausse).toBe(true); expect(g.filter(enHausse).length).toBe(1)
  })
  it('13 : l’onglet « prix » a les filtres Période et Chantier, partagés avec les autres onglets', () => {
    expect(FILTRES_PAR_ONGLET.prix).toEqual(['periode', 'chantier'])
    const m = memoireParDefaut('2026-11-23')
    expect(m.prix.periode).toEqual(m.pilotage.periode) // 12 mois glissants par défaut
    const m2 = appliquerChangement(m, 'prix', { ...m.prix, chantier: { type: 'liste', choix: ['Garage'] } })
    expect(m2.pilotage.chantier).toEqual({ type: 'liste', choix: ['Garage'] }); expect(m2.liste.chantier).toEqual({ type: 'liste', choix: ['Garage'] }); expect(m2.dirigeant.chantier).toBeUndefined()
    expect(reinitialiser(m2, 'prix', '2026-11-23').prix).toEqual(m.prix)
  })
})

// D16 (30/11/2026) : courbe des prix d'un groupe (fenêtre « Groupe » des Articles et Statistiques > Prix et hausses). Le nom de chaque test commence par le numéro du point du brief.
describe('Courbe des prix d’un groupe (D16)', () => {
  const FEN = { du: '2025-12-01', au: '2026-11-30' }
  const art = (id, fournisseur, o = {}) => ({ article_fournisseur_id: id, fournisseur, ...o })
  it('1 groupe : prix d’un jour = moyenne pondérée par les quantités (seriePrix) du prix en unité de référence ; sans rapprochement, le prix net', () => {
    const lignes = [
      L({ article_fournisseur_id: 'c', date_prix: '2026-02-01', quantite: 1, montant_ht: 36, prix_unite_reference: 25, unite_reference: 'm²' }),
      L({ article_fournisseur_id: 'c', date_prix: '2026-02-01', quantite: 3, montant_ht: 108, prix_unite_reference: 29, unite_reference: 'm²' }),
      L({ article_fournisseur_id: 'libre', date_prix: '2026-02-01', quantite: 2, montant_ht: 30 }),
    ]
    const [c, libre] = seriesGroupe(lignes, [art('c', 'Point P'), art('libre', 'Autre', { unite: 'u' })])
    expect(c.points.map((p) => p.prix)).toEqual([28]) // (25×1 + 29×3) / 4
    expect(c.unite).toBe('m²')
    expect(libre.points.map((p) => p.prix)).toEqual([15]); expect(libre.unite).toBe('u')
  })
  it('2 groupe : une courbe par ARTICLE fournisseur (deux articles du même fournisseur = deux courbes), lettres A, B, C dans l’ordre de la liste', () => {
    const lignes = [L({ article_fournisseur_id: 'a', date_prix: '2026-01-01' }), L({ article_fournisseur_id: 'b', date_prix: '2026-01-01' }), L({ article_fournisseur_id: 'c', date_prix: '2026-01-01', fournisseur: 'Point P' })]
    const s = seriesGroupe(lignes, [art('a', 'BRICOMAN SA'), art('b', 'BRICOMAN SA'), art('c', 'Point P')])
    expect(s.map((x) => [x.id, x.lettre, x.fournisseur])).toEqual([['a', 'A', 'BRICOMAN SA'], ['b', 'B', 'BRICOMAN SA'], ['c', 'C', 'Point P']])
    expect([lettreArticle(0), lettreArticle(25), lettreArticle(26), lettreArticle(27)]).toEqual(['A', 'Z', 'AA', 'AB'])
  })
  it('3 groupe : 100 % = le moins cher des PREMIERS prix de chaque article dans les 12 mois, même si cet article commence plus tard ; chaque courbe part de son premier achat ; hors fenêtre ignoré', () => {
    const series = [
      { id: 'a', lettre: 'A', fournisseur: 'F1', unite: 'm²', points: [{ date: '2024-06-01', prix: 5 }, { date: '2025-12-10', prix: 20 }, { date: '2026-10-01', prix: 22 }] },
      { id: 'b', lettre: 'B', fournisseur: 'F2', unite: 'm²', points: [{ date: '2026-03-01', prix: 19.4 }, { date: '2026-09-01', prix: 21 }] }, // commence 9 mois plus tard, mais moins cher
    ]
    const r = enBase100(series, FEN)
    expect(r.base).toBe(19.4)
    expect(r.origine).toEqual({ id: 'b', lettre: 'B', fournisseur: 'F2', unite: 'm²', date: '2026-03-01' })
    expect(r.series.find((x) => x.id === 'a').points.map((p) => p.date)).toEqual(['2025-12-10', '2026-10-01']) // l'achat de 2024 est hors fenêtre
    expect(r.series.find((x) => x.id === 'b').points[0].indice).toBe(100)
    expect(Math.round(r.series.find((x) => x.id === 'a').points[0].indice * 10) / 10).toBe(103.1)
    expect(enBase100(series, { du: '2030-01-01', au: '2030-12-31' })).toEqual({ base: null, origine: null, series: [] })
  })
  it('9 groupe : article décoché : sa courbe disparaît et le 100 est recalculé sur les articles restants', () => {
    const series = [
      { id: 'a', lettre: 'A', fournisseur: 'F1', unite: 'm²', points: [{ date: '2026-01-01', prix: 20 }, { date: '2026-06-01', prix: 24 }] },
      { id: 'b', lettre: 'B', fournisseur: 'F2', unite: 'm²', points: [{ date: '2026-02-01', prix: 16 }] },
    ]
    expect(enBase100(series, FEN).base).toBe(16)
    const r = enBase100(series, FEN, ['b'])
    expect(r.base).toBe(20); expect(r.series.map((x) => x.lettre)).toEqual(['A'])
    expect(r.series[0].points.map((p) => p.indice)).toEqual([100, 120])
    expect(enBase100(series, FEN, ['a', 'b']).base).toBeNull()
  })
  it('3 C8-9 groupe (courbe) : ligne pleine à 100 %, lettre au bout de chaque courbe, un rond sur CHAQUE achat (8 sur le premier, 6 ensuite), axe au moins de 90 à 110 %, infobulle avec lettre, fournisseur, date, indice et vrai prix', () => {
    const b = enBase100([{ id: 'a', lettre: 'A', fournisseur: 'BRICOMAN SA', unite: 'm²', points: [{ date: '2026-01-01', prix: 19.4 }, { date: '2026-06-01', prix: 20.9 }] }], FEN)
    const o = O.courbeGroupeOption(b.series, COULEURS, { A: '#f80' }, FEN)
    expect(o.legend).toBeUndefined()
    expect(o.series[0].name).toBe('100 %'); expect(o.series[0].data.map((d) => d[1])).toEqual([100, 100]); expect(o.series[0].lineStyle.type).toBeUndefined()
    const a = o.series[1]
    expect(a.endLabel.formatter).toBe('A'); expect(a.lineStyle.color).toBe('#f80')
    expect(a.data.map((d) => d.symbolSize)).toEqual([8, 6]); expect(a.data[1].itemStyle).toBeUndefined() // plan C8 (point 6) : plus de point caché
    expect(o.yAxis.min).toBe(90); expect(o.yAxis.max).toBe(110)
    const bulle = o.tooltip.formatter({ data: a.data[1] })
    expect(bulle).toContain('<strong>A</strong> · BRICOMAN SA'); expect(bulle).toContain('20,90'); expect(bulle).toContain('/ m²'); expect(bulle).toContain('107,7 %')
    expect(o.tooltip.formatter({ data: { ...a.data[1], fournisseur: '<b>x</b>' } })).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
  it('4 groupe : les articles d’un groupe sont rangés par dépense sur la période, du plus gros au plus petit', () => {
    const lignes = [
      L({ article_fournisseur_id: 'petit', fournisseur: 'Point P', montant_ht: 100, rapproche: true, article_reference_id: 'r1', libelle_reference: 'Carrelage 60x60 gris' }),
      L({ article_fournisseur_id: 'gros', fournisseur: 'BRICOMAN SA', montant_ht: 900, rapproche: true, article_reference_id: 'r1', libelle_reference: 'Carrelage 60x60 gris' }),
      L({ article_fournisseur_id: 'moyen', fournisseur: 'BRICOMAN SA', montant_ht: 300, rapproche: true, article_reference_id: 'r1', libelle_reference: 'Carrelage 60x60 gris' }),
    ]
    const [g] = groupesPrix(evolutionArticles(lignes, []))
    expect(g.articles.map((a) => a.article_fournisseur_id)).toEqual(['gros', 'moyen', 'petit'])
  })
  it('5 groupe : sous chaque article, les chiffres de la colonne « Prix et hausses » (dépense, premier prix, dernier prix, variation)', () => {
    const lignes = [L({ date_prix: '2026-01-01', montant_ht: 100 }), L({ date_prix: '2026-05-01', montant_ht: 110 })]
    const tous = evolutionArticles(lignes, [])
    const [g] = groupesPrix(tous)
    expect(g.articles[0]).toBe(tous[0])
    expect([g.articles[0].depense, g.articles[0].prix_premier, g.articles[0].prix_dernier, g.articles[0].variation_pct]).toEqual([210, 100, 110, 10])
  })
  it('5 groupe (unités) : Premier, Dernier et Variation des cartes viennent de la courbe : même prix en unité de référence et même unité que la note du 100 ; coefficient tapé = prix net × coefficient', () => {
    const lignes = [
      L({ article_fournisseur_id: 'a', date_prix: '2026-02-03', quantite: 100, montant_ht: 500, prix_unite_reference: 3.1, unite_reference: 'kg' }),
      L({ article_fournisseur_id: 'a', date_prix: '2026-11-10', quantite: 100, montant_ht: 600, prix_unite_reference: 3.72, unite_reference: 'kg' }),
      L({ article_fournisseur_id: 'a', date_prix: '2024-01-01', quantite: 1, montant_ht: 1, prix_unite_reference: 0.62, unite_reference: 'kg' }),
    ]
    const [a] = seriesGroupe(lignes, [art('a', 'Aciers', { unite: 'barre' })])
    const ch = chiffresCourbe(a, FEN)
    expect([ch.prix_premier, ch.prix_dernier, ch.unite, ch.date_premier, ch.variation_pct]).toEqual([3.1, 3.72, 'kg', '2026-02-03', 20])
    expect(enBase100([a], FEN).origine.date).toBe(ch.date_premier) // la note du 100 et la carte parlent du même jour
    // Coefficient tapé dans la fenêtre des Articles : il remplace celui de la base, l'unité est celle de l'article interne.
    const [k] = seriesGroupe(lignes, [art('a', 'Aciers', { unite: 'barre', unite_reference: 'kg', coefficient: 0.5 })])
    const ck = chiffresCourbe(k, FEN)
    expect([ck.prix_premier, ck.prix_dernier, ck.unite]).toEqual([2.5, 3, 'kg'])
    expect(chiffresCourbe({ points: [] }, FEN)).toBe(null)
  })
  it('F3 carte : dates du premier et du dernier prix et nombre d’achats, pris sur la courbe (12 derniers mois)', () => {
    const lignes = [L({ article_fournisseur_id: 'a', date_prix: '2026-02-03', montant_ht: 100 }), L({ article_fournisseur_id: 'a', date_prix: '2026-05-01', montant_ht: 110 }), L({ article_fournisseur_id: 'a', date_prix: '2024-05-01', montant_ht: 90 })]
    const [a] = evolutionArticles(lignes, [])
    const [s] = seriesGroupe(lignes, [art('a', 'X', { unite: 'u' })])
    const c = chiffresCarte(a, s, lignes, FEN)
    expect([c.date_premier, c.date_dernier, c.nb_achats, c.prix_premier, c.prix_dernier]).toEqual(['2026-02-03', '2026-05-01', 2, 100, 110])
  })
  it('F4 carte : période choisie hors des 12 derniers mois (pas de point de courbe) : les chiffres de la ligne, avec son unité', () => {
    const lignes = [L({ article_fournisseur_id: 'a', date_prix: '2024-02-03', montant_ht: 100 }), L({ article_fournisseur_id: 'a', date_prix: '2024-05-01', montant_ht: 120 })]
    const [a] = evolutionArticles(lignes, [])
    const [s] = seriesGroupe(lignes, [art('a', 'X', { unite: 'u' })])
    const c = chiffresCarte(a, s, lignes, FEN)
    expect([c.prix_premier, c.prix_dernier, c.variation_pct, c.unite, c.date_premier, c.nb_achats]).toEqual([a.prix_premier, a.prix_dernier, 20, a.unite, '2024-02-03', 2])
  })
  it('F5 tri : les trois colonnes visibles se trient (Article interne, Dépense, Var.), dans les deux sens', () => {
    const gs = [{ cle: 'x', nom: 'Béton', depense: 300, variation_pct: -9 }, { cle: 'y', nom: 'Acier', depense: 100, variation_pct: 13 }, { cle: 'z', nom: 'Vis', depense: 200, variation_pct: null }]
    expect(trierGroupes(gs, { cle: 'nom', sens: 'asc' }).map((g) => g.nom)).toEqual(['Acier', 'Béton', 'Vis'])
    expect(trierGroupes(gs, { cle: 'nom', sens: 'desc' }).map((g) => g.nom)).toEqual(['Vis', 'Béton', 'Acier'])
    expect(trierGroupes(gs, { cle: 'depense', sens: 'asc' }).map((g) => g.cle)).toEqual(['y', 'z', 'x'])
    expect(trierGroupes(gs, { cle: 'variation_pct', sens: 'desc' }).map((g) => g.cle).slice(0, 2)).toEqual(['y', 'x'])
  })
  it('F7 résumé : les hausses se comptent sur les lignes affichées (les groupes), pas sur les articles', () => {
    const r = { rapproche: true, article_reference_id: 'r1', libelle_reference: 'Rond' }
    const tous = [{ article_fournisseur_id: 'a', designation: 'a', fournisseur: 'F', depense: 100, variation_pct: 20, en_hausse: true, nb_achats: 3, ...r }, { article_fournisseur_id: 'b', designation: 'b', fournisseur: 'F', depense: 100, variation_pct: 10, en_hausse: true, nb_achats: 3, ...r }, { article_fournisseur_id: 'c', designation: 'c', fournisseur: 'F', depense: 50, variation_pct: -5, nb_achats: 3 }]
    const g = groupesPrix(tous)
    expect(g.length).toBe(2)
    expect(g.filter(enHausse).length).toBe(1)
  })
  it('12 groupe : une ligne par article interne ; un article sans groupe garde sa ligne ; dépense = somme, variation = moyenne pondérée par la dépense ; recherche, filtres et tri sur les groupes', () => {
    const r = { rapproche: true, article_reference_id: 'r1', libelle_reference: 'Carrelage 60x60 gris', origine_rapprochement: 'valide' }
    const lignes = [
      L({ article_fournisseur_id: 'a', fournisseur: 'BRICOMAN SA', date_prix: '2026-01-01', montant_ht: 100, ...r }), L({ article_fournisseur_id: 'a', fournisseur: 'BRICOMAN SA', date_prix: '2026-03-01', montant_ht: 110, ...r }),
      L({ article_fournisseur_id: 'b', fournisseur: 'Point P', reference_fournisseur: 'PP-6060G', date_prix: '2026-01-01', montant_ht: 50, ...r }), L({ article_fournisseur_id: 'b', fournisseur: 'Point P', reference_fournisseur: 'PP-6060G', date_prix: '2026-03-01', montant_ht: 45, ...r }),
      L({ article_fournisseur_id: 'seul', designation: 'Acier HA 10 mm barre', date_prix: '2026-01-01', montant_ht: 700 }),
    ]
    const g = groupesPrix(evolutionArticles(lignes, []))
    expect(g.map((x) => [x.cle, x.nom, x.sansGroupe, x.articles.length])).toEqual([['art:seul', 'Acier HA 10 mm barre', true, 1], ['ref:r1', 'Carrelage 60x60 gris', false, 2]])
    const carrelage = g[1]
    expect(carrelage.depense).toBe(305)
    expect(carrelage.variation_pct).toBe(Math.round(((10 * 210 + -10 * 95) / 305) * 100) / 100)
    expect(filtrerGroupes(g, { recherche: 'pp-6060' }).map((x) => x.cle)).toEqual(['ref:r1']) // la référence d'un de ses articles
    expect(filtrerGroupes(g, { recherche: 'carrelage gris' }).map((x) => x.cle)).toEqual(['ref:r1'])
    expect(filtrerGroupes(g, { haussesSeulement: true }).map((x) => x.cle)).toEqual(['ref:r1'])
    expect(filtrerGroupes(g, { cacherPeuDeDonnees: true }).map((x) => x.cle)).toEqual([]) // moins de 3 achats par article partout
    expect(trierGroupes(g, { cle: 'nom', sens: 'asc' }).map((x) => x.cle)).toEqual(['art:seul', 'ref:r1'])
    expect(trierGroupes(g, { cle: 'variation_pct', sens: 'desc' }).map((x) => x.cle)).toEqual(['ref:r1', 'art:seul'])
  })
  it('14 groupe : plus de courbe par agence : un article acheté dans deux agences fait UNE seule courbe', () => {
    const lignes = [L({ date_prix: '2026-01-01' }), L({ date_prix: '2026-02-01', etablissement_id: 'e2', nom_agence: 'Agence Sud', ville: null, montant_ht: 90 })]
    const s = seriesGroupe(lignes, [art('a1', 'Aciers du Sud')])
    expect(s.length).toBe(1); expect(s[0].points.map((p) => p.prix)).toEqual([100, 90])
  })
})


describe('A87 Prix et hausses : pastilles d’Articles, badge, colonnes Moins cher / Plus cher / Écart', () => {
  // Deux articles du même article interne (un validé, un suggéré par l'IA), un article libre, un article sans groupe vendu à l'unité.
  const r = { rapproche: true, article_reference_id: 'r1', libelle_reference: 'Fer à béton HA10 barre 6 m', unite_reference: 'barre', coefficient: 1, origine_rapprochement: 'valide' }
  const lignes = [
    L({ article_fournisseur_id: 'neg', fournisseur: 'Négoce Verdon', date_prix: '2026-01-01', montant_ht: 4.35, ...r }), L({ article_fournisseur_id: 'neg', fournisseur: 'Négoce Verdon', date_prix: '2026-03-01', montant_ht: 4.35, ...r }),
    L({ article_fournisseur_id: 'bp', fournisseur: 'Béton Provence', date_prix: '2026-01-01', montant_ht: 4.10, ...r }), L({ article_fournisseur_id: 'bp', fournisseur: 'Béton Provence', date_prix: '2026-02-01', montant_ht: 4.50, ...r }), L({ article_fournisseur_id: 'bp', fournisseur: 'Béton Provence', date_prix: '2026-03-01', montant_ht: 5.05, ...r }),
    L({ article_fournisseur_id: 'libre', designation: 'Vis inox', unite: 'boîte', date_prix: '2026-01-01', montant_ht: 8 }),
  ]
  const g = groupesPrix(evolutionArticles(lignes, []))
  const fer = g.find((x) => x.cle === 'ref:r1'), vis = g.find((x) => x.cle === 'art:libre')
  const etats = new Map([['neg', 'valide'], ['bp', 'suggere']])
  it('1 pastilles d’état : mêmes mots et même ordre qu’Articles ; une ligne passe si l’un de ses articles est dans cet état ; nombres sur toutes les lignes', () => {
    expect(FILTRES_ETAT.map((f) => f.libelle)).toEqual(['À rapprocher', 'Suggestions IA à valider', 'Rapprochés'])
    expect(FILTRES_ETAT.map((f) => f.etincelle)).toEqual([false, true, false])
    expect(etatArticle(etats, 'neg')).toBe('valide'); expect(etatArticle(etats, 'libre')).toBe('a_rapprocher'); expect(etatArticle(null, 'neg')).toBe('a_rapprocher')
    expect(comptesEtats(g, etats)).toEqual({ a_rapprocher: 1, suggere: 1, valide: 1 })
    expect(filtrerGroupes(g, { etat: 'valide', etats }).map((x) => x.cle)).toEqual(['ref:r1'])
    expect(filtrerGroupes(g, { etat: 'suggere', etats }).map((x) => x.cle)).toEqual(['ref:r1'])
    expect(filtrerGroupes(g, { etat: 'a_rapprocher', etats }).map((x) => x.cle)).toEqual(['art:libre'])
    // L'export (un article par ligne) applique le même état, article par article.
    const tous = evolutionArticles(lignes, [])
    expect(filtrerArticles(tous, { etat: 'suggere', etats }).map((a) => a.article_fournisseur_id)).toEqual(['bp'])
  })
  it('1 « Poids € » : la ligne prend la classe la plus lourde de ses articles ; rien de coché = tout ; « Hausses seulement » reste combinable', () => {
    const classes = new Map([['neg', 'B'], ['bp', 'A'], ['libre', 'C']])
    expect(classeLigne(fer, classes)).toBe('A'); expect(classeLigne(vis, classes)).toBe('C'); expect(classeLigne(vis, null)).toBe(null)
    // Un article absent de la vue est C (comme Articles, POIDS_VIDE) ; poids pas lu = null.
    expect(classeArticle(new Map(), 'libre')).toBe('C'); expect(classeArticle(null, 'libre')).toBe(null)
    expect(filtrerGroupes(g, { poids: ['C'], classes: new Map([['bp', 'A']]) }).map((x) => x.cle)).toEqual(['art:libre'])
    expect(filtrerGroupes(g, { poids: ['A'], classes }).map((x) => x.cle)).toEqual(['ref:r1'])
    expect(filtrerGroupes(g, { poids: [], classes }).length).toBe(2)
    expect(filtrerGroupes(g, { poids: ['C'], classes, haussesSeulement: true }).length).toBe(0)
    expect(filtrerGroupes(g, { poids: ['A'], classes, haussesSeulement: true, etat: 'valide', etats }).map((x) => x.cle)).toEqual(['ref:r1'])
  })
  it('2 badge : « peu de données » quand tous les articles de la ligne ont moins de 3 achats (la ligne reste affichée)', () => {
    expect(vis.peu_de_donnees).toBe(true)
    expect(fer.peu_de_donnees).toBe(false) // Béton Provence a 3 achats
    expect(filtrerGroupes(g, {}).length).toBe(2)
  })
  it('3 colonnes : moins cher et plus cher sur le DERNIER prix de chaque article, écart = (plus cher − moins cher) ÷ moins cher, nombre de fournisseurs', () => {
    expect(fer.moins_cher.prix).toBeCloseTo(4.35); expect(fer.moins_cher.fournisseur).toBe('Négoce Verdon'); expect(fer.moins_cher.unite).toBe('barre')
    expect(fer.plus_cher.prix).toBeCloseTo(5.05); expect(fer.plus_cher.fournisseur).toBe('Béton Provence')
    expect(fer.ecart_pct).toBe(16.09) // (5,05 − 4,35) ÷ 4,35 = 16,1 %, comme le dessin
    expect(fer.nb_fournisseurs).toBe(2)
    // Un article seul : « Moins cher » montre son dernier prix, rien à comparer.
    expect(vis.moins_cher.prix).toBe(8); expect(vis.plus_cher).toBe(null); expect(vis.ecart_pct).toBe(null)
    expect(trierGroupes(g, { cle: 'ecart_pct', sens: 'desc' }).map((x) => x.cle)).toEqual(['ref:r1', 'art:libre']) // vide en dernier
  })
  it('3 unités : dans un groupe, comparaison en unité de l’article interne ; un article sans coefficient n’entre pas ; unités différentes sans coefficient = pas de comparaison', () => {
    const a = (id, prix, o = {}) => ({ article_fournisseur_id: id, fournisseur: `F-${id}`, prix_dernier: prix, unite: 'u', prix_dernier_reference: null, unite_reference: 'kg', ...o })
    expect(comparerDerniersPrix([a('x', 10, { prix_dernier_reference: 2 }), a('y', 3, { prix_dernier_reference: 2.5 }), a('z', 1)]).ecart_pct).toBe(25)
    expect(comparerDerniersPrix([a('x', 10, { unite: 'sac' }), a('y', 12, { unite: 'palette' })])).toEqual({ prix_min: null, prix_max: null, ecart_pct: null, moins_cher: null, plus_cher: null, raison_vide: 'unites' })
    expect(comparerDerniersPrix([a('x', 10), a('y', 12)]).ecart_pct).toBe(20)
    // Relecture Fable 5 et 7 : seuls les prix > 0 comptent ; la raison d'une case vide est dite.
    expect(comparerDerniersPrix([a('x', 10, { prix_dernier_reference: 0 }), a('y', 12, { prix_dernier_reference: 3 })]).raison_vide).toBe('coefficient')
    expect(comparerDerniersPrix([a('x', 10, { prix_dernier_reference: 2 }), a('z', 1)]).raison_vide).toBe('coefficient')
    expect(comparerDerniersPrix([a('x', 10)], true).raison_vide).toBe('seul')
    expect(comparerDerniersPrix([a('x', 10, { unite: 'sac' }), a('y', 12, { unite: 'palette' })]).raison_vide).toBe('unites')
    expect(comparerDerniersPrix([a('x', 0), a('y', -1)]).raison_vide).toBe('sans_prix')
    // Relecture Fable 6 : deux prix égaux donnent un écart de 0 (l'écran écrit « = 0 % », comme Var.).
    expect(comparerDerniersPrix([a('x', 10), a('y', 10)]).ecart_pct).toBe(0)
    // Seuil du rouge : 5 % (décision de Jérôme du 30/11) : 4,9 % pas en rouge, 5 % en rouge.
    expect(SEUIL_ECART_FORT).toBe(5)
    expect(ecartFort(4.9)).toBe(false)
    expect(ecartFort(5)).toBe(true)
    expect(ecartFort(12)).toBe(true)
    expect(ecartFort(null)).toBe(false)
  })
})
