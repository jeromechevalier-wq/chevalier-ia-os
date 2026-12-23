// « Nos contrôles » (07/12/2026) : textes courts (points 1 et 2) et « Destinataire » lu dans Réglages > Mon espace > Identité légale (point 3). Données inventées.
import { describe, test, afterEach } from 'node:test'
import { expect } from './_expect-achatsfactures.js'
import { IDENT } from './_donnees-achatsfactures.js'
import { EXPLICATIONS, EN_TETE } from '../js/modules/achatsfactures/explications.js'
import { controleDestinataire, controleTotaux, controleLignes, PHRASE_IDENTITE_ABSENTE, PHRASE_IDENTITE_ILLISIBLE } from '../js/modules/achatsfactures/controles.js'
import { identiteDestinataire, IDENTITE_ILLISIBLE } from '../js/modules/achatscommun/identite-destinataire.js'
import { chargerIdentiteEspace } from '../js/modules/achatscommun/identite-espace.js'
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js'

const FICHE = { raison_sociale: 'Entreprise Fiche', siren: IDENT.siren, adresse_ligne1: '2 rue des Tests', adresse_ligne2: '', code_postal: '04100', ville: 'Ville' }
const ANCIEN = { nom: 'ENTREPRISE TEST', siret: IDENT.siret, noms: ['Ancien Nom Accepté'], adresse_mots: ['Zone des Essais'] }
const fact = (d) => ({ destinataire: { nom: null, siret: null, siren: null, adresse: null, ...d } })
const etat = (d, identite) => controleDestinataire(fact(d), identite).etat

describe('1 : la fenêtre « Nos contrôles anti-arnaque » dit ce que fait le code', () => {
  test('1 : tolérance des totaux, en-tête réécrit par Contrôles 1 (rien n’est bloqué, mot « obligatoire »), aucun « Bientôt » ni « garantie »', () => {
    expect(EXPLICATIONS.totaux.quoi).toBe('Total hors taxe + TVA = total à payer (tolérance 0,02 €).')
    expect(controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: 120.02 }).etat).toBe('ok')
    expect(controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: 120.03 }).etat).toBe('anomalie')
    expect(EN_TETE[1]).toBe('Orange ou rouge : à regarder. Rien n’est bloqué.')
    expect(JSON.stringify([EN_TETE, EXPLICATIONS])).not.toMatch(/Bientôt|garantie|Compte bancaire/)
  })
})

describe('2 : phrases courtes, sans point final', () => {
  test('2 : totaux et lignes', () => {
    expect(controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: 120 }).phrase).toMatch(/^Total hors taxe 100,00\s€ \+ TVA 20,00\s€ = total à payer 120,00\s€\.$/)
    expect(controleTotaux({ montant_ht: 100, montant_tva: 20, montant_ttc: 130 }).phrase).toMatch(/= 120,00\s€, mais le total à payer écrit est 130,00\s€\. Il y a 10,00\s€ de différence/)
    expect(controleLignes({ lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100 }, [{}, {}]).phrase).toMatch(/^L’addition des lignes qu’elle a recopiées donne bien le total hors taxe écrit en bas : 100,00\s€\.$/)
  })
})

describe('3 : « Destinataire » lit la fiche Identité légale', () => {
  afterEach(() => viderComptesMaison())
  test('3 : la fiche seule suffit (SIREN conforme, autre numéro rouge, nom vert (B7), adresse seule orange)', () => {
    const i = identiteDestinataire(FICHE, null)
    expect(controleDestinataire(fact({ siret: IDENT.siret }), i).phrase).toBe(`SIREN conforme : ${IDENT.siren}`)
    expect(etat({ siren: '500000021' }, i)).toBe('anomalie')
    expect(etat({ nom: 'Entreprise Fiche' }, i)).toBe('ok') // B7 (22/12/2026) : le nom de l’entreprise suffit
    expect(etat({ adresse: '2 rue des Tests, 04100 Ville' }, i)).toBe('alerte')
    expect(etat({ adresse: '12 rue des Tests, 04100 Ville' }, i)).toBe('anomalie')
    expect(etat({ adresse: '2 rue des Tests, 13000 Ailleurs' }, i)).toBe('anomalie')
  })
  test('3 : l’ancien champ garde ses noms acceptés, ses mots d’adresse et son SIRET ; la fiche gagne sur le SIREN', () => {
    const i = identiteDestinataire(FICHE, ANCIEN)
    expect(i.siret).toBe(IDENT.siret)
    expect(etat({ nom: 'Ancien Nom Accepté' }, i)).toBe('ok') // B7 : nom accepté = vert
    expect(etat({ adresse: 'Zone des Essais' }, i)).toBe('alerte')
    const autre = identiteDestinataire({ ...FICHE, siren: '500000021' }, ANCIEN)
    expect(autre.siren).toBe('500000021')
    expect(autre.siret).toBe(null)
    expect(etat({ siret: IDENT.siret }, autre)).toBe('anomalie')
  })
  test('3 : fiche non remplie sans ancien champ : gris, dit où la remplir ; jamais de motif exigé', async () => {
    const c = controleDestinataire(fact({ nom: 'X' }), await chargerIdentiteEspace(async () => ({ siren: '' })))
    expect([c.etat, c.phrase, c.aConfirmer]).toEqual(['indisponible', PHRASE_IDENTITE_ABSENTE, undefined])
    expect(c.phrase).toBe('SIREN à renseigner : Réglages > Mon espace > Identité légale')
  })
  test('3 : lecture en échec ou trop lente : l’ancien champ sert ; sinon gris « illisible »', async () => {
    const panne = async () => { throw new Error('panne') }
    expect(await chargerIdentiteEspace(panne)).toBe(IDENTITE_ILLISIBLE)
    expect(await chargerIdentiteEspace(() => new Promise(() => {}), 10)).toBe(IDENTITE_ILLISIBLE)
    expect(controleDestinataire(fact({ nom: 'X' }), IDENTITE_ILLISIBLE).phrase).toBe(PHRASE_IDENTITE_ILLISIBLE)
    remplirComptesMaison({ personnes: [], comptes_jerome_seul: [], identite_destinataire: ANCIEN })
    expect((await chargerIdentiteEspace(panne)).siren).toBe(IDENT.siren)
  })
})

describe('3 : relecture (07/12)', () => {
  test('3 : ancien champ d’une AUTRE entreprise : ni ses noms ni ses mots d’adresse ; sans SIREN, ils servent', () => {
    const autre = identiteDestinataire({ ...FICHE, siren: '500000021' }, ANCIEN)
    expect(etat({ nom: 'Ancien Nom Accepté' }, autre)).toBe('anomalie')
    expect(etat({ adresse: 'Zone des Essais' }, autre)).toBe('anomalie')
    const sans = identiteDestinataire(FICHE, { noms: ['Ancien Nom Accepté'], adresse_mots: ['Zone des Essais'] })
    expect(etat({ nom: 'Ancien Nom Accepté' }, sans)).toBe('ok') // B7 : nom accepté = vert
    expect(etat({ adresse: 'Zone des Essais' }, sans)).toBe('alerte')
  })
  test('3 : facture sans bloc destinataire, ou à null : orange « non lu : obligatoire » (Contrôles 1) ; sans extraction : non analysée', () => {
    const i = identiteDestinataire(FICHE, null)
    for (const x of [{}, { destinataire: null }]) expect(controleDestinataire(x, i).phrase).toBe('Destinataire non lu : obligatoire')
    expect(controleDestinataire(null, i).etat).toBe('indisponible')
  })
})
