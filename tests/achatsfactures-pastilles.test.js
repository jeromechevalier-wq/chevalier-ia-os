// Module Achats « Factures » (25/11/2026, PR 8a) : tests de la pastille des contrôles (couleur, texte, jamais vert à tort) (le score de confiance est retiré, PR A d'Achats).
// Les cas sont ceux de l'appli d'origine (mêmes noms, mêmes valeurs) ; seules les fausses données changent (tests/_donnees-achatsfactures.js : aucune vraie identité, dépôt public).
import { test, describe } from 'node:test';
import { expect } from './_expect-achatsfactures.js';
import { calculerPastilles as calculerBrut, niveauPastille, PASTILLE_INCONNUE } from '../js/modules/achatsfactures/pastilles.js';
import { controleSiret, controlerFacture, alertesAffichees, sirenDe, PHRASE_IBAN_RIEN_A_COMPARER } from '../js/modules/achatsfactures/controles.js';
import assert from 'node:assert/strict';
import { IDENT, IBAN_D, IBAN_E, listeComplete, listeCompleteIbanConnu, nombreLignes } from './_donnees-achatsfactures.js';

const calculer = (toutes, lignes, complete, analyses) => calculerBrut(toutes, lignes, complete, analyses, IDENT);
const c = (etat, o = {}) => ({ id: `x${Math.random()}`, titre: 'T', etat, phrase: 'phrase', ...o });
const six = (etat = 'ok') => Array.from({ length: 6 }, () => c(etat));
const AV = { statut: 'a_valider', extraction: {}, extraction_erreur: null };

describe('niveau de la pastille', () => {
  test('6 contrôles verts : vert (12/12/2026 : un seul contrôle de l’IBAN)', () => expect(niveauPastille(six(), AV).niveau).toBe('ok'))
  test('une anomalie : danger rouge', () => {
    const p = niveauPastille([...six().slice(1), c('anomalie', { titre: 'Doublon', phrase: 'Doublon : déjà acceptée.' })], AV)
    expect(p.niveau).toBe('danger'); expect(p.rouge).toBe(true); expect(p.texte).toContain('Anomalie : ')
  })
  test('seulement une alerte : danger orange (un doublon possible par exemple)', () => {
    const p = niveauPastille([...six().slice(1), c('alerte')], AV)
    expect(p.niveau).toBe('danger'); expect(p.rouge).toBe(false)
  })
  // Contrôles 1 (22/12/2026) : le gris « à confirmer » n'existe plus. Une information obligatoire qui manque est un orange (danger) ; un contrôle non fait, un gris jamais vert ;
  // un gris sans marque (pas obligatoire) ou « même cause » n'empêche pas le vert.
  test('une information obligatoire qui manque (manque) : danger orange, jamais vert', () => {
    const p = niveauPastille([...six().slice(1), c('alerte', { manque: true })], AV)
    expect(p.niveau).toBe('danger'); expect(p.rouge).toBe(false)
  })
  test('un contrôle non fait (panne, réglage, pas lue) : jamais vert, gris avec son texte et sa marque', () => {
    const panne = niveauPastille([...six().slice(1), c('indisponible', { nonFait: 'panne' })], AV)
    expect(panne).toMatchObject({ niveau: 'neutre', nonFait: 'panne', texte: 'Contrôle non fait : recharge la page' })
    const reglage = niveauPastille([...six().slice(1), c('indisponible', { nonFait: 'reglage', phrase: 'SIREN à renseigner : Réglages > Mon espace > Identité légale' })], AV)
    expect(reglage).toMatchObject({ niveau: 'neutre', nonFait: 'reglage', texte: 'SIREN à renseigner : Réglages > Mon espace > Identité légale' })
    // Relecture Fable : « Facture pas encore lue » est réservé à la lecture différée ; sinon la phrase du problème (ici, celle portée par le contrôle).
    expect(niveauPastille([...six().slice(1), c('indisponible', { nonFait: 'pas_lue' })], AV)).toMatchObject({ niveau: 'neutre', nonFait: 'pas_lue', texte: 'phrase' })
  })
  test('un gris sans marque (information pas obligatoire) ou « même cause » : la pastille reste verte ; « Rien de spécial » n’existe plus', () => {
    expect(niveauPastille([...six().slice(1), c('indisponible')], AV)).toMatchObject({ niveau: 'ok', texte: 'Contrôles automatiques : tout va bien' })
    expect(niveauPastille([...six().slice(1), c('indisponible', { suit: 'siret' })], AV).niveau).toBe('ok')
  })
  test('l’infobulle cite 2 points au plus', () => {
    const p = niveauPastille([c('anomalie', { phrase: 'T : un' }), c('anomalie', { phrase: 'T : deux' }), c('alerte', { phrase: 'T : trois' }), ...six().slice(3)], AV)
    expect(p.texte).toContain('un'); expect(p.texte).toContain('deux'); expect(p.texte).not.toContain('trois'); expect(p.texte).toContain('1 autre')
  })
  test('facture illisible (pas lue) : gris avec la phrase du problème, « PDF trop gros : non lu » (Contrôles 1, ligne 14 ; relecture Fable)', () => {
    const f = { statut: 'a_valider', extraction: null, extraction_erreur: 'pdf_trop_gros', lignes_etat: 'non_lues' }
    expect(niveauPastille(controlerFacture(f, [], [], IDENT), f)).toMatchObject({ niveau: 'neutre', nonFait: 'pas_lue', texte: 'PDF trop gros : non lu' })
    expect(niveauPastille(six('indisponible'), f)).toMatchObject({ niveau: 'neutre', nonFait: 'pas_lue', texte: 'PDF trop gros : non lu' }) // garde : jamais vert pour une facture pas lue
  })
  test('facture décidée : toujours gris', () => {
    const p = niveauPastille([c('anomalie')], { ...AV, statut: 'acceptee' })
    expect(p.niveau).toBe('neutre')
  })
})

describe('6. SIRET : annuaire indisponible (12/12/2026 : ne bloque plus)', () => {
  test('6 : annuaire indisponible ou non interrogé = contrôle vert, rien à confirmer, pastille jamais orange à cause de lui', () => {
    const x = { fournisseur: { nom: 'Point Q', siret: '50000000500008', siren: null, adresse: null }, annuaire: { interroge: false } }
    const siret = controleSiret(x)
    expect(siret.etat).toBe('ok'); expect(siret.aConfirmer).toBe(undefined)
    expect(controleSiret({ ...x, annuaire: { interroge: true, disponible: false } }).etat).toBe('ok')
    const p = niveauPastille([...six().slice(1), siret], AV)
    expect(p.niveau).toBe('ok'); expect(p.texte).not.toContain('Non contrôlé')
  })
})

describe('calcul pour toute la liste', () => {
  const aValider = (liste) => liste.filter((x) => x.statut === 'a_valider');
  test('un calcul qui échoue donne une pastille grise, sans casser la liste', () => {
    const mauvaise = { id: 'z', statut: 'a_valider', get extraction() { throw new Error('boum') } }
    const r = calculer([mauvaise], {}, true, true, [])
    expect(r.z.niveau).toBe('neutre'); expect(r.z.texte).toContain('Contrôles non faits')
  })
  test('lignes null : jamais vert, et aucune carte ne passe en danger à cause des lignes', () => {
    const liste = listeCompleteIbanConnu()
    const avec = calculer(liste, nombreLignes(), true, true, [])
    const sans = calculer(liste, null, true, true, [])
    expect(Object.values(sans).some((p) => p.niveau === 'ok')).toBe(false)
    for (const f of aValider(liste)) {
      // Un danger sans les lignes existe déjà avec les lignes (mêmes 5 autres contrôles) ; les lignes seules ne créent rien.
      if (sans[f.id].niveau === 'danger') expect(avec[f.id].niveau).toBe('danger')
      expect(sans[f.id].texte).not.toContain('Lignes :')
    }
    // a12 est verte avec les lignes ; sans elles, gris explicite (jamais vert, jamais orange).
    expect(avec.a12.niveau).toBe('ok')
    expect(sans.a12.niveau).toBe('neutre'); expect(sans.a12.texte).toContain('Lignes non vérifiées')
  })
  test('analyses non lues : les factures à valider restent grises, « Contrôles non faits »', () => {
    const liste = listeCompleteIbanConnu()
    const r = calculer(liste, nombreLignes(), true, false, [])
    for (const f of aValider(liste)) { expect(r[f.id].niveau).toBe('neutre'); expect(r[f.id].texte).toContain('Contrôles non faits') }
  })
  test('liste incomplète : factures liées inconnues, jamais vert', () => {
    expect(Object.values(calculer(listeCompleteIbanConnu(), nombreLignes(), false, true, [])).some((p) => p.niveau === 'ok')).toBe(false)
  })
  test('sans l’identité de l’espace (destinataire non vérifié) : jamais vert', () => {
    const r = calculerBrut(listeCompleteIbanConnu(), nombreLignes(), true, true, null)
    expect(Object.values(r).some((p) => p.niveau === 'ok')).toBe(false)
    expect(r.a12.niveau).toBe('neutre')
  })
  test('une facture décidée a toujours la pastille grise « déjà décidée »', () => {
    const r = calculer(listeCompleteIbanConnu(), nombreLignes(), true, true, [])
    expect(r.h1).toEqual({ niveau: 'neutre', rouge: false, texte: 'Facture déjà décidée : rien à contrôler' })
  })
  test('une facture inconnue de la liste a la pastille grise par défaut', () => {
    expect(PASTILLE_INCONNUE.niveau).toBe('neutre'); expect(PASTILLE_INCONNUE.texte).toContain('Contrôles non faits')
  })
})

describe('même résultat que l’écran Examiner (fausses données)', () => {
  test('chaque facture à valider : la pastille égale le calcul de l’Examiner', () => {
    const liste = listeCompleteIbanConnu()
    const pastilles = calculer(liste, nombreLignes(), true, true, [])
    let compte = 0
    for (const f of liste.filter((x) => x.statut === 'a_valider')) {
      const siren = f.fournisseur_siren ?? sirenDe(f.extraction)
      const memes = siren ? liste.filter((a) => a.fournisseur_siren === siren && a.id !== f.id) : []
      const lignes = Array.from({ length: nombreLignes()[f.id] ?? 0 }, (_, i) => ({ position: i + 1 }))
      const attendu = niveauPastille(controlerFacture(f, memes, lignes, IDENT), f)
      expect(pastilles[f.id]).toEqual(attendu)
      compte++
    }
    expect(compte).toBeGreaterThan(5)
  })
  test('les fausses données montrent les trois couleurs, rouge et orange comprises', () => {
    const r = Object.values(calculer(listeCompleteIbanConnu(), nombreLignes(), true, true, []))
    expect(r.some((p) => p.niveau === 'ok')).toBe(true)
    expect(r.some((p) => p.niveau === 'neutre')).toBe(true)
    expect(r.some((p) => p.niveau === 'danger' && p.rouge)).toBe(true)
    expect(r.some((p) => p.niveau === 'danger' && !p.rouge)).toBe(true)
  })
  test('le doublon d’une facture déjà acceptée est rouge, et la pastille le dit', () => {
    const p = calculer(listeCompleteIbanConnu(), nombreLignes(), true, true, []).a14
    expect(p.niveau).toBe('danger'); expect(p.rouge).toBe(true); expect(p.texte).toContain('Doublon')
  })
})

describe('facture piège (IBAN du fournisseur sur la facture d’un autre) : la pastille ne s’en occupe plus (12/12/2026)', () => {
  const piege = (statut) => {
    const liste = listeCompleteIbanConnu()
    const sain = liste.find((f) => f.id === 'a12')
    const trap = { ...sain, id: 'piege', statut, fournisseur: 'Fournisseur piège', fournisseur_siren: '500000005', iban_normalise: sain.iban_normalise, numero: 'PIEGE-9', numero_normalise: 'PIEGE-9' }
    return [...liste.filter((f) => f.id !== 'h11'), trap]
  }
  // Décision de Jérôme du 12/12/2026 : une seule alerte IBAN, comparée aux factures du MÊME fournisseur. L'ancienne alerte « IBAN partagé avec un autre fournisseur » est retirée :
  // une facture d'un autre SIREN qui porte le même IBAN ne change plus rien à la pastille de la facture saine.
  for (const statut of ['refusee', 'a_valider', 'acceptee']) {
    test(`piège ${statut} d’un autre SIREN : la facture saine du vrai titulaire reste verte`, () => {
      expect(calculer(piege(statut), nombreLignes(), true, true).a12.niveau).toBe('ok')
    })
  }
  test('fausses données : a13 (IBAN jamais vu pour ce fournisseur) n’est jamais verte, ni en danger : « rien à comparer », pastille grise', () => {
    const r = calculer(listeCompleteIbanConnu(), nombreLignes(), true, true)
    expect(r.a12.niveau).toBe('ok')
    expect(r.a13.niveau).not.toBe('ok'); expect(r.a13.rouge).toBe(false)
  })
})

describe('IBAN : un seul avertissement, sans blocage (12/12/2026)', () => {
  const IBAN = IBAN_D
  const facture = {
    id: 'p1', statut: 'a_valider', fournisseur_siren: '500000021', iban_normalise: IBAN, numero: 'A1', numero_normalise: 'A1', montant_ttc: 120, date_facture: '2026-11-01', extraction_erreur: null,
    extraction: { fournisseur: { nom: 'X', siret: '50000002100005', siren: '500000021', adresse: null }, destinataire: { nom: null, siret: null, siren: null, adresse: null }, numero: 'A1', date_facture: '2026-11-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, devise: 'EUR', iban: IBAN, annuaire: { interroge: false } },
  }
  const acceptee = (iban) => ({ ...facture, id: 'p0', statut: 'acceptee', numero: 'A0', numero_normalise: 'A0', montant_ttc: 99, date_decision: '2026-10-01T10:00:00Z', iban_normalise: iban })
  test('IBAN différent de celui des factures qui comptent : triangle orange dans la liste (Contrôles 1, ligne 16), toujours sans motif demandé', () => {
    const iban = controlerFacture(facture, [acceptee(IBAN_E)], [], IDENT).find((x) => x.id === 'iban')
    const p = niveauPastille([...six().slice(1), iban], AV) // les cinq autres contrôles étant verts
    expect(p.niveau).toBe('danger'); expect(p.rouge).toBe(false)
    expect(p.texte).toBe('À vérifier : IBAN différent de celui que ce fournisseur utilisait')
    expect(iban.etat).toBe('alerte'); expect(iban.sansMotif).toBe(true)
    expect(alertesAffichees([iban])).toEqual([]) // le seul contrôle de l’IBAN ne demande jamais de motif
  })
  test('même IBAN que celui de 2 factures acceptées : vert ; sur 1 seule : gris « connu à partir de la 2e » (jamais d’alerte)', () => {
    const deux = controlerFacture(facture, [acceptee(IBAN), { ...acceptee(IBAN), id: 'p2', numero: 'A2', numero_normalise: 'A2', date_facture: '2026-09-01', montant_ttc: 77 }], [], IDENT)
    expect(deux.find((x) => x.id === 'iban')).toMatchObject({ etat: 'ok', phrase: 'IBAN déjà utilisé sur 2 factures de ce fournisseur qui comptent' })
    const un = controlerFacture(facture, [acceptee(IBAN)], [], IDENT).find((x) => x.id === 'iban')
    expect(un).toMatchObject({ etat: 'indisponible', phrase: 'IBAN vu sur 1 facture qui compte : connu à partir de la 2e' })
    expect(alertesAffichees([un])).toEqual([])
  })
  test('aucune facture acceptée de ce fournisseur : « rien à comparer », ni alerte ni vert', () => {
    const c = controlerFacture(facture, [], [], IDENT).find((x) => x.id === 'iban')
    expect(c.etat).toBe('indisponible'); expect(c.phrase).toBe(PHRASE_IBAN_RIEN_A_COMPARER)
  })
  test('factures du fournisseur illisibles (null) : jamais vert, jamais d’avertissement inventé', () => {
    const c = controlerFacture(facture, null, [], IDENT).find((x) => x.id === 'iban')
    expect(c.etat).toBe('indisponible'); expect(c.sansMotif).toBe(undefined)
  })
  test('P4 IBAN masqué par des étoiles sur le PDF (lu tronqué) : pastille de la liste neutre, jamais « danger », aucun avertissement d’IBAN, « aucun point relevé » dans la synthèse', () => {
    const tronquee = { ...facture, iban_normalise: 'FR761910614360', extraction: { ...facture.extraction, iban: 'FR7630003***70***866***' } }
    const iban = controlerFacture(tronquee, [acceptee(IBAN)], [], IDENT).find((x) => x.id === 'iban')
    expect(iban.etat).toBe('indisponible'); expect(iban.phrase).toBe('IBAN non lisible en entier (masqué sur le document)')
    const p = niveauPastille([...six().slice(1), iban], AV)
    expect(p.niveau).not.toBe('danger'); expect(p.rouge).toBe(false); expect(p.texte).not.toContain('IBAN')
  })
  test('IBAN absent ou masqué : « – », rien à comparer', () => {
    const sans = { ...facture, iban_normalise: null, extraction: { ...facture.extraction, iban: null } }
    expect(controlerFacture(sans, [acceptee(IBAN)], [], IDENT).find((x) => x.id === 'iban').etat).toBe('indisponible')
  })
})

// ---------------------------------------------------------------- score de confiance : RETIRÉ (PR A d'Achats, D35, 03/12/2026)
// Les cas du score (poids, seuils, plafonds, barre) sont retirés avec lui, par décision de Jérôme (« Ce score n'a pas de sens ») : la pastille ne dépend que des points affichés.
describe('score de confiance : retiré', () => {
  test('A.4 le fichier du score n’existe plus et la pastille garde son rôle sans lui : tout vert = vert, un point affiché = danger', async () => {
    await assert.rejects(import('../js/modules/achatsfactures/score.js'), { code: 'ERR_MODULE_NOT_FOUND' })
    expect(niveauPastille(six(), AV).niveau).toBe('ok')
    expect(niveauPastille([...six().slice(1), c('alerte')], AV).niveau).toBe('danger')
  })
})
