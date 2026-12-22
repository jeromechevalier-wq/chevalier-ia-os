// 13/12/2026 : le contrôle « Destinataire » reconnaît les ALIAS du client, déclarés dans les réglages de l'espace (`identite_destinataire.alias`). Données inventées.
import { describe, test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { controleDestinataire, controlerFacture } from '../js/modules/achatsfactures/controles.js'
import { identiteDestinataire, rangerIdentite } from '../js/modules/achatscommun/identite-destinataire.js'
import { chargerIdentiteEspace } from '../js/modules/achatscommun/identite-espace.js'
import { remplirComptesMaison, viderComptesMaison } from '../js/os/comptes-maison.js'
import { lireArguments } from '../outils/banc-lecture-factures.mjs'

const SIREN = '987654324'
const SIREN_AUTRE = '500000021'
const FICHE = { raison_sociale: 'Société Exemple', siren: SIREN, adresse_ligne1: '2 rue des Tests', adresse_ligne2: '', code_postal: '04100', ville: 'Ville' }
const ANCIEN = { nom: 'Société Exemple', siren: SIREN, alias: ['MODELE', 'ETS MODELE 7', 'SARL Modele Atelier'] }
const identite = (alias = ANCIEN.alias) => identiteDestinataire(FICHE, { ...ANCIEN, alias })
const fact = (d) => ({ destinataire: { nom: null, siret: null, siren: null, adresse: null, ...d } })
const dest = (d, i = identite()) => controleDestinataire(fact(d), i)
const PHRASE = 'Adressée à l’entreprise (nom déclaré dans les réglages)' // B7, relecture du 22/12 : un seul mot, « noms de l’entreprise »

describe('1 : un alias identique est reconnu, en vert, sans adresse', () => {
  test('1 : alias identique → vert, la phrase dit « nom déclaré dans les réglages »', () => {
    const c = dest({ nom: 'MODELE' })
    assert.deepEqual([c.etat, c.phrase], ['ok', PHRASE])
    assert.equal(dest({ nom: 'ETS MODELE 7' }).phrase, PHRASE)
  })
  test('2 : accents, espaces, tirets et casse ignorés', () => {
    for (const nom of ['modele', ' Modèle ', 'ETS-MODELE-7', 'Ets  Modele7', 'e.t.s modele 7']) assert.equal(dest({ nom }).etat, 'ok', nom)
  })
})

describe('2 : les garde-fous restent', () => {
  test('3 : forme juridique contradictoire : pas vert (alias sans forme, nom avec ; ou deux formes différentes)', () => {
    assert.notEqual(dest({ nom: 'SCI MODELE' }).etat, 'ok')
    assert.notEqual(dest({ nom: 'SCOP Modele Atelier' }).etat, 'ok')
    assert.equal(dest({ nom: 'SARL Modele Atelier' }).etat, 'ok') // la même forme que l'alias déclaré
  })
  test('4 : SIREN lu différent : jamais vert (rouge comme avant) ; SIREN lu identique : « SIREN conforme »', () => {
    const c = dest({ nom: 'MODELE', siren: SIREN_AUTRE })
    assert.equal(c.etat, 'anomalie')
    assert.match(c.phrase, /^Autre numéro/)
    assert.equal(dest({ nom: 'MODELE', siren: SIREN }).phrase, `SIREN conforme : ${SIREN}`)
  })
  test('5 : un nom proche mais non identique garde le comportement actuel (rouge)', () => {
    for (const nom of ['MODELE SERVICES', 'MODELES', 'Atelier MODELE', 'ETS MODELE']) {
      const c = dest({ nom })
      assert.equal(c.etat, 'anomalie', nom)
      assert.equal(c.phrase, `Adressée à « ${nom} »`)
    }
  })
  test('6 : liste d’alias vide ou absente : exactement le comportement d’avant', () => {
    const sans = identite([])
    const avant = identiteDestinataire(FICHE, { nom: 'Société Exemple', siren: SIREN })
    assert.deepEqual(dest({ nom: 'MODELE' }, sans), dest({ nom: 'MODELE' }, avant))
    assert.equal(dest({ nom: 'MODELE' }, sans).etat, 'anomalie')
    assert.deepEqual([...avant.alias], [])
  })
  test('7 : un nom accepté (non alias) est vert « Nom concordant » (B7) ; l’alias ne le remplace pas', () => {
    const i = identiteDestinataire(FICHE, { ...ANCIEN, noms: ['Nom Accepté'] })
    assert.deepEqual([dest({ nom: 'Nom Accepté' }, i).etat, dest({ nom: 'Nom Accepté' }, i).phrase], ['ok', 'Nom concordant'])
  })
  test('8 : l’alias d’un espace ne vaut rien pour un autre espace (pas de mélange)', () => {
    const autreEspace = identiteDestinataire({ ...FICHE, siren: SIREN_AUTRE, raison_sociale: 'Autre Société' }, { nom: 'Autre Société', siren: SIREN_AUTRE, alias: ['AUTRE'] })
    assert.equal(dest({ nom: 'MODELE' }, autreEspace).etat, 'anomalie')
    assert.equal(dest({ nom: 'AUTRE' }, autreEspace).etat, 'ok')
    assert.equal(dest({ nom: 'AUTRE' }).etat, 'anomalie')
    // l'ancien champ d'une autre entreprise (autre SIREN) n'apporte pas ses alias
    assert.deepEqual([...identiteDestinataire({ ...FICHE, siren: SIREN_AUTRE }, ANCIEN).alias], [])
  })
})

describe('2 bis : seuls les alias sûrs comptent', () => {
  test('13 : trop courts ou vagues (A, 04, M., Client) et lettres hors alphabet latin ou symboles (Ωmega, A+B) : ignorés', () => {
    const i = identite(['A', '04', 'M.', 'AB', 'Ωmega', 'A+B', 'Sté', 'Atelier Modèle', "L'Atelier"])
    assert.deepEqual([...i.alias], ['Sté', 'Atelier Modèle', "L'Atelier"])
    assert.equal(dest({ nom: 'A' }, i).etat, 'anomalie')
    assert.equal(dest({ nom: 'mega' }, identite(['Ωmega'])).etat, 'anomalie')
    assert.equal(dest({ nom: 'AB' }, identite(['A+B'])).etat, 'anomalie')
  })
})

describe('3 : mêmes résultats partout, rien de deviné', () => {
  afterEach(() => viderComptesMaison())
  test('9 : l’alias est lu dans l’ancien champ de l’espace, rangé (texte, 120 caractères, 10 au plus) ; jamais déduit', async () => {
    remplirComptesMaison({ personnes: [], comptes_jerome_seul: [], identite_destinataire: { nom: 'Société Exemple', siren: SIREN, alias: ['MODELE', 12, '', null, 'x'.repeat(300)] } })
    const i = await chargerIdentiteEspace(async () => FICHE)
    assert.equal(i.alias[0], 'MODELE')
    assert.equal(i.alias.length, 2)
    assert.equal(i.alias[1].length, 120)
    assert.deepEqual([...i.noms], ['Société Exemple'])
    assert.deepEqual([...(rangerIdentite({ nom: 'X', siren: SIREN }).alias)], [])
  })
  test('10 : liste (pastilles), fiche (Examiner) et assistant : la même fonction, le même résultat', () => {
    const f = { id: 'f1', statut: 'a_valider', extraction: { destinataire: { nom: 'MODELE' }, fournisseur: {}, montant_ht: 100, montant_tva: 20, montant_ttc: 120 } }
    const c = controlerFacture(f, [], [], identite()).find((x) => x.id === 'destinataire')
    assert.deepEqual([c.etat, c.phrase], ['ok', PHRASE])
    for (const fichier of ['js/modules/achatsfactures/pastilles.js', 'js/modules/achatsfactures/examiner.js']) assert.match(readFileSync(new URL(`../${fichier}`, import.meta.url), 'utf8'), /controlerFacture/)
    const assistant = readFileSync(new URL('../functions/src/base/assistant-achats.js', import.meta.url), 'utf8')
    assert.match(assistant, /from '\.\.\/\.\.\/partage\/achats-controles\.js'/)
    assert.match(assistant, /from '\.\.\/\.\.\/partage\/achats-identite\.js'/)
    const copie = new URL('../functions/partage/achats-identite.js', import.meta.url)
    if (existsSync(copie)) assert.match(readFileSync(copie, 'utf8'), /alias/)
  })
  test('11 : le moteur de lecture reçoit les alias comme noms du client (jamais pris pour un fournisseur)', () => {
    assert.match(readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8'), /noms: \[\.\.\.\(i\.noms \?\? \[\]\), \.\.\.\(i\.alias \?\? \[\]\)\]/)
  })
  test('12 : le banc accepte --espace-alias (à répéter, alias sûrs seulement), facultatif', () => {
    const a = lireArguments(['f.pdf', '--espace-nom', 'Société Exemple', '--espace-alias', 'MODELE', '--espace-alias', 'ETS MODELE 7', '--espace-alias', 'A+B', '--espace-siren', SIREN])
    assert.deepEqual(a.espace.alias, ['MODELE', 'ETS MODELE 7'])
    assert.deepEqual(lireArguments(['f.pdf', '--espace-nom', 'X']).espace.alias, [])
  })
})
