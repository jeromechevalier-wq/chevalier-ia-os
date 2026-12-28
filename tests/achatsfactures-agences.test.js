// Port du test « agences.test.ts » de l'appli BTP (41 cas, mêmes règles, mêmes assertions). Données entièrement fictives : numéros dérivés de IDENT (valides, clé de Luhn), noms et villes inventés.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { expect } from './_expect-achatsfactures.js'
import { IDENT } from './_donnees-achatsfactures.js'
import { agenceEffective, champsAgenceDepuis, chantierAcceptable, corpsCreationAgence, filtrerOptions, optionsAgences, optionsChantiers, phraseChantierFerme, preselectionAgence, verifierChampsAgence, villeDeAdresse, villeChantier, libelleChantier, decouperSurligne, libelleAgence, repriseProposable } from '../js/modules/achatsfactures/agences.js'
import * as AD3 from '../js/modules/achatsfactures/agences.js'
import { luhnValide, siretValide, PREFIXE_SIRET_EXCEPTION } from '../js/modules/achatsfactures/controles.js'

// Numéros fictifs : le SIREN et le SIRET de IDENT sont valides ; les autres en sont déduits (jamais écrits en toutes lettres : un test du dépôt interdit les numéros de 9 ou 14 chiffres).
const SIREN = IDENT.siren
const SIRET = IDENT.siret
/** Un SIRET fictif à la clé JUSTE : les 13 premiers chiffres (SIREN + 4), puis le dernier chiffre trouvé par la clé. `siretFaux` : le même, dernier chiffre décalé (numéro impossible). */
const siretJuste = (siren, quatre) => [...'0123456789'].map((c) => siren + quatre + c).find(luhnValide)
const siretFaux = (siren, quatre) => { const s = siretJuste(siren, quatre); return s.slice(0, 13) + String((+s[13] + 1) % 10) }
const SIRET_DEUX = siretJuste(SIREN, '0002')
const SIRET_INCONNU = siretJuste(SIREN, '0003')
const SIRET_AUTRE_AGENCE = siretJuste(SIREN, '0009')
const SIRET_IMPOSSIBLE = siretFaux(SIREN, '0003') // AG1a : mal lu, clé fausse, mais les 9 premiers chiffres font le bon SIREN
const cleLuhn = (base8) => { let s = 0; for (let i = 0; i < 8; i++) { let d = +base8[7 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9 } s += d } return String((10 - (s % 10)) % 10) }
const sirenValide = (base8) => base8 + cleLuhn(base8)
const SIREN_AUTRE = sirenValide('12345670')
const SIREN_TIERS = sirenValide('45678900')
const SIREN_INVALIDE = SIREN.slice(0, 8) + String((+SIREN[8] + 1) % 10)
const SIRET_DU_TIERS = SIREN_TIERS + '00011'

const F = { id: 'f1', siren: SIREN, nom: 'Matériaux Exemple', statut: 'verifie' }
const ag = (id, extra = {}) => ({ id, fournisseur_id: 'f1', siret: null, nom_agence: id, ville: null, actif: true, fusionne_dans: null, fournisseur: F, ...extra })
const extr = (f) => ({
  fournisseur: { nom: 'Exemple SA', siret: null, siren: null, adresse: null, ...f },
  destinataire: { nom: null, siret: null, siren: null, adresse: null },
  numero: 'X', date_facture: null, montant_ht: 1, montant_tva: 0, montant_ttc: 1, devise: 'EUR', annuaire: { interroge: false },
})
const liee = (id, etablissement_id, date_decision, statut = 'acceptee') => ({ id, statut, numero: id, numero_normalise: id, montant_ttc: 1, date_facture: null, etablissement_id, date_decision })

describe('preselectionAgence : les cinq règles', () => {
  const vinon = ag('vinon', { siret: SIRET, ville: 'Val-des-Essais' })
  const manosque = ag('manosque', { siret: SIRET_DEUX, ville: 'Port-Exemple' })

  test('1. le SIRET lu désigne l’agence', () => {
    expect(preselectionAgence(extr({ siret: SIRET }), [manosque, vinon])).toBe('vinon')
  })
  test('1 bis. une agence fusionnée est remplacée par sa cible', () => {
    const fusionnee = ag('doublon', { siret: SIRET, fusionne_dans: 'manosque' })
    expect(preselectionAgence(extr({ siret: SIRET }), [fusionnee, manosque])).toBe('manosque')
  })
  test('1 ter. une agence désactivée n’est jamais proposée', () => {
    const fermee = ag('fermee', { siret: SIRET, actif: false })
    expect(preselectionAgence(extr({ siret: SIRET }), [fermee])).toBeNull()
  })
  test('2. même SIREN, la ville de l’adresse lue départage', () => {
    const x = extr({ siren: SIREN, adresse: '12 rue des Lilas, 99100 Port-Exemple' })
    expect(preselectionAgence(x, [vinon, manosque])).toBe('manosque')
  })
  test('2 bis. deux agences dans la même ville : on ne devine pas', () => {
    const x = extr({ siren: SIREN, adresse: '1 rue A, 99100 Port-Exemple' })
    expect(preselectionAgence(x, [manosque, ag('manosque2', { ville: 'Port-Exemple' }), vinon])).toBeNull()
  })
  test('3. une seule agence connue pour ce SIREN', () => {
    expect(preselectionAgence(extr({ siren: SIREN }), [vinon, ag('autre', { fournisseur: { ...F, siren: SIREN_AUTRE }, fournisseur_id: 'f2' })])).toBe('vinon')
  })
  test('4. la dernière agence utilisée (facture acceptée la plus récente)', () => {
    const x = extr({ siren: SIREN })
    const histo = [liee('a', 'vinon', '2026-10-01T10:00:00Z'), liee('b', 'manosque', '2026-11-05T10:00:00Z'), liee('c', 'vinon', '2026-11-20T10:00:00Z', 'refusee')]
    expect(preselectionAgence(x, [vinon, manosque], histo)).toBe('manosque')
  })
  test('4 bis. historique illisible (null) ou vide : jamais de devinette', () => {
    const x = extr({ siren: SIREN })
    expect(preselectionAgence(x, [vinon, manosque], null)).toBeNull()
    expect(preselectionAgence(x, [vinon, manosque], [])).toBeNull()
    expect(preselectionAgence(x, [vinon, manosque])).toBeNull()
  })
  test('5. rien de lu sur la facture : vide', () => {
    expect(preselectionAgence(null, [vinon])).toBeNull()
    expect(preselectionAgence(extr({}), [vinon])).toBeNull()
  })
  test('I1. SIRET lu (14 chiffres) inconnu : jamais une agence au SIRET différent, seulement une sans SIRET', () => {
    const inconnu = extr({ siret: SIRET_INCONNU })
    expect(preselectionAgence(inconnu, [vinon])).toBeNull() // règle 3 : une seule agence, mais son SIRET diffère
    expect(preselectionAgence(inconnu, [vinon, manosque], [liee('a', 'vinon', '2026-11-05T10:00:00Z')])).toBeNull() // règle 4
    const sansSiret = ag('nord', { ville: 'Bellevue' })
    expect(preselectionAgence(inconnu, [vinon, sansSiret])).toBe('nord')
  })
  test('I2. la ville se compare à celle qui suit le code postal, pas à toute l’adresse', () => {
    const autre = ag('hautbourg', { ville: 'Hautbourg' })
    const x = extr({ siren: SIREN, adresse: '12 rue de Hautbourg, 99100 Port-Exemple' })
    expect(preselectionAgence(x, [autre, manosque])).toBe('manosque')
    // Sans code postal : toute l'adresse sert encore
    expect(preselectionAgence(extr({ siren: SIREN, adresse: 'Zone industrielle de Port-Exemple' }), [vinon, manosque])).toBe('manosque')
  })
  test('agenceEffective suit la fusion', () => {
    expect(agenceEffective(ag('x', { fusionne_dans: 'manosque' }), [manosque]).id).toBe('manosque')
  })
})

describe('liste déroulante filtrable', () => {
  const agences = [
    ag('a', { nom_agence: 'Exemple Val-des-Essais', ville: 'Val-des-Essais', siret: SIRET }),
    ag('b', { nom_agence: 'Exemple Port-Exemple', ville: 'Port-Exemple' }),
    ag('c', { nom_agence: 'Location Montmirail', ville: 'Montmirail-Test', fournisseur: { ...F, nom: 'Loue-Tout Location', siren: SIREN_TIERS }, fusionne_dans: 'a' }),
    ag('d', { nom_agence: 'Location Fermée', ville: 'Clairefontaine', actif: false }),
  ]
  const options = optionsAgences(agences)
  test('seules les agences actives et non fusionnées sont proposées', () => expect(options.map((o) => o.id).sort()).toEqual(['a', 'b']))
  test('moins de 3 lettres : toute la liste', () => expect(filtrerOptions(options, 'ma').options).toHaveLength(2))
  test('3 lettres : filtre sur nom d’agence, ville, SIRET, entreprise (sans accents ni casse)', () => {
    expect(filtrerOptions(options, 'PORT').options.map((o) => o.id)).toEqual(['b'])
    expect(filtrerOptions(options, 'val-des').options.map((o) => o.id)).toEqual(['a'])
    expect(filtrerOptions(options, SIRET.slice(0, 10)).options.map((o) => o.id)).toEqual(['a'])
    expect(filtrerOptions(options, 'materiaux exemple').options).toHaveLength(2)
    expect(filtrerOptions(options, 'zzz').options).toEqual([])
  })
  test('cleFavori d’une agence = le SIREN de son entreprise (agences de la même entreprise : même clé ; sans SIRET : SIREN de la fiche)', () => {
    const deux = optionsAgences([
      ag('p', { nom_agence: 'Pt P', ville: 'Val-des-Essais', siret: SIRET }),
      ag('q', { nom_agence: 'Pt Q', ville: 'Port-Exemple', siret: SIRET_AUTRE_AGENCE }),
      ag('r', { nom_agence: 'Pt R', ville: 'Clairefontaine' }),
    ])
    expect(deux.find((o) => o.id === 'p')?.cleFavori).toBe(SIRET.slice(0, 9))
    expect(deux.find((o) => o.id === 'q')?.cleFavori).toBe(SIRET.slice(0, 9))
    expect(deux.find((o) => o.id === 'r')?.cleFavori).toBe(F.siren)
  })
  test('la liste est bornée à 50 et le dit', () => {
    const beaucoup = Array.from({ length: 80 }, (_, i) => ({ id: `o${i}`, libelle: `Option ${i}` }))
    const r = filtrerOptions(beaucoup, '')
    expect(r.options).toHaveLength(50)
    expect(r.tronque).toBe(true)
  })
})

describe('chantiers : seuls les chantiers ouverts se choisissent', () => {
  const ch = (id, statut, extra = {}) => ({ id, nom: `Chantier ${id}`, statut, ...extra })
  test('en préparation et en cours : acceptables ; terminé, suspendu, archivé : non', () => {
    expect(chantierAcceptable(ch('a', 'en_preparation'))).toBe(true)
    expect(chantierAcceptable(ch('b', 'en_cours'))).toBe(true)
    expect(chantierAcceptable(ch('c', 'termine'))).toBe(false)
    expect(chantierAcceptable(ch('d', 'suspendu'))).toBe(false)
    expect(chantierAcceptable(ch('e', 'en_cours', { archive: true }))).toBe(false)
  })
  test('colonne archive absente (migration 011 pas encore appliquée) = non archivé', () => {
    expect(chantierAcceptable(ch('a', 'en_cours', { archive: undefined }))).toBe(true)
  })
  test('un chantier fermé est grisé avec sa raison', () => {
    const o = optionsChantiers([ch('a', 'en_cours'), ch('b', 'termine'), ch('c', 'suspendu'), ch('d', 'en_preparation', { archive: true })])
    expect(Object.fromEntries(o.map((x) => [x.id, x.grise ?? null]))).toEqual({ a: null, b: 'terminé', c: 'suspendu', d: 'archivé' })
  })
  test('phrase d’explication', () => {
    expect(phraseChantierFerme(ch('b', 'termine'))).toBe('Ce chantier est terminé : choisis un autre chantier.')
    expect(phraseChantierFerme(ch('a', 'en_cours'))).toBeNull()
  })
  test('filtre sur le nom, le code et le client', () => {
    const o = optionsChantiers([ch('a', 'en_cours', { nom: 'Maison Orvaline', code: 'CH-001', client: 'Famille Brevin' }), ch('b', 'en_cours', { nom: 'Garage', code: 'CH-002', client: 'Lorvan SARL' })])
    expect(filtrerOptions(o, 'orvali').options.map((x) => x.id)).toEqual(['a'])
    expect(filtrerOptions(o, 'ch-002').options.map((x) => x.id)).toEqual(['b'])
    expect(filtrerOptions(o, 'lorvan').options.map((x) => x.id)).toEqual(['b'])
  })
})

describe('création d’une agence', () => {
  test('ville de l’adresse lue', () => {
    expect(villeDeAdresse('1141 Route du Test, 99560 Val-des-Essais')).toBe('Val-des-Essais')
    expect(villeDeAdresse(null)).toBeNull()
    expect(villeDeAdresse('sans code postal')).toBeNull()
  })
  test('la fenêtre est pré-remplie avec ce que l’IA a lu', () => {
    const espaces = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} ${SIRET.slice(9)}`
    const c = champsAgenceDepuis(extr({ nom: 'Matériaux Exemple', siret: espaces, adresse: '1 rue A, 99560 Val-des-Essais' }))
    expect(c).toEqual({ nom_fournisseur: 'Matériaux Exemple', siret: SIRET, siren: SIREN, nom_agence: '', ville: 'Val-des-Essais' })
  })
  test('contrôles avant l’envoi : SIRET, SIREN, nom seul', () => {
    const c = { nom_fournisseur: 'Exemple', siret: '', siren: '', nom_agence: '', ville: '' }
    expect(verifierChampsAgence({ ...c, siret: SIRET })).toBeNull()
    expect(verifierChampsAgence({ ...c, siren: SIREN, nom_agence: 'Agence Sud' })).toBeNull()
    expect(verifierChampsAgence({ ...c, siren: SIREN })).toMatch(/nom de l’agence/) // sans SIRET, la base exige le nom de l'agence
    expect(verifierChampsAgence({ ...c, nom_agence: 'Agence Nord', ville: 'Bellevue' })).toBeNull()
    expect(verifierChampsAgence(c)).toMatch(/SIRET/)
    expect(verifierChampsAgence({ ...c, nom_agence: 'Agence Nord' })).toMatch(/SIRET/)
    expect(verifierChampsAgence({ ...c, siret: '123' })).toMatch(/14 chiffres/)
    expect(verifierChampsAgence({ ...c, siren: '12345' })).toMatch(/9 chiffres/)
    expect(verifierChampsAgence({ ...c, siren: SIREN_INVALIDE })).toMatch(/pas valide/)
    expect(verifierChampsAgence({ ...c, siret: SIRET, siren: SIREN_AUTRE })).toMatch(/commencer par le SIREN/)
    expect(verifierChampsAgence({ ...c, nom_fournisseur: '', siret: SIRET })).toMatch(/nom de l’entreprise/)
  })
  test('corps de l’action : seulement les champs remplis, jamais d’identité', () => {
    const espaces = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} ${SIRET.slice(9)}`
    const corps = corpsCreationAgence({ nom_fournisseur: ' Exemple ', siret: espaces, siren: '', nom_agence: '', ville: ' Val ' })
    expect(corps).toEqual({ nom_fournisseur: 'Exemple', siret: SIRET, ville: 'Val' })
    expect(JSON.stringify(corps)).not.toMatch(/mail|qui|user/i)
  })
})

describe('recherche d’un chantier (nom, code, client, adresse, ville)', () => {
  const ch = (id, statut, extra = {}) => ({ id, nom: `Chantier ${id}`, statut, ...extra })
  const o = optionsChantiers([
    ch('a', 'en_cours', { nom: 'Villa Mèlinot', code: 'CH-0007', client: 'M. Mèlinot', adresse: 'Lotissement Les Essartines, 99560 Valmoran' }),
    ch('b', 'en_cours', { nom: 'Garage', code: 'CH-0002', client: 'Lorvan SARL', adresse: 'ZA Les Essarts, 99210 Brevelle' }),
    ch('c', 'en_cours', { nom: 'Sans adresse', code: 'CH-0003', client: null, adresse: null }),
  ])
  const ids = (q) => filtrerOptions(o, q).options.map((x) => x.id)
  test('par la ville, même en morceaux, sans accents ni casse', () => {
    expect(ids('Valm')).toEqual(['a']); expect(ids('VALMORAN')).toEqual(['a']); expect(ids('valm oran')).toEqual(['a']); expect(ids('brevelle')).toEqual(['b'])
  })
  test('par l’adresse, le code et le client', () => {
    expect(ids('essartines')).toEqual(['a']); expect(ids('CH-0002')).toEqual(['b']); expect(ids('lorvan')).toEqual(['b']); expect(ids('melinot')).toEqual(['a'])
  })
  test('tous les mots doivent être présents', () => {
    expect(ids('essartines brevelle')).toEqual([]); expect(ids('les essartines valmo')).toEqual(['a'])
  })
  test('aucun résultat', () => expect(ids('zzzzz')).toEqual([]))
  test('moins de 3 lettres : toute la liste', () => expect(ids('gi').sort()).toEqual(['a', 'b', 'c']))
  test('la ligne montre code · client · adresse ; sans adresse elle reste comme avant', () => {
    expect(o.find((x) => x.id === 'a').detail).toBe('CH-0007 · M. Mèlinot · Lotissement Les Essartines, 99560 Valmoran')
    expect(o.find((x) => x.id === 'c').detail).toBe('CH-0003')
  })
})

describe('ville du chantier et mise en évidence', () => {
  test('ville : après le code postal, sinon dernier segment après la virgule, sinon rien', () => {
    expect(villeChantier('Lotissement Les Essartines, 99560 Valmoran')).toBe('Valmoran')
    expect(villeChantier('Lotissement Les Essartines, Valmoran')).toBe('Valmoran')
    expect(villeChantier('12 rue des Oliviers')).toBeNull()
    expect(villeChantier('Chemin X, 12')).toBeNull()
    expect(villeChantier(null)).toBeNull()
    expect(villeChantier('')).toBeNull()
  })
  test('première ligne : « Nom · Ville » ; sans adresse, le nom seul', () => {
    expect(libelleChantier({ nom: 'Villa Mèlinot', adresse: 'Lotissement Les Essartines, Valmoran' })).toBe('Villa Mèlinot · Valmoran')
    expect(libelleChantier({ nom: 'Villa Mèlinot', adresse: null })).toBe('Villa Mèlinot')
  })
  test('mise en évidence sans accents ni casse, en morceaux, plusieurs mots', () => {
    const t = (txt, q) => decouperSurligne(txt, q).filter((s) => s.trouve).map((s) => s.texte)
    expect(t('Villa Mèlinot · Valmoran', 'valm')).toEqual(['Valm'])
    expect(t('Villa Mèlinot · Valmoran', 'VALM ran')).toEqual(['Valm', 'ran'])
    expect(t('Villa Mèlinot', 'melinot')).toEqual(['Mèlinot'])
    expect(t('Villa Mèlinot', 'xx')).toEqual([])
    expect(decouperSurligne('Villa', 'vi')).toEqual([{ texte: 'Villa', trouve: false }])
    expect(decouperSurligne('Villa', 'zzz')).toEqual([{ texte: 'Villa', trouve: false }])
    expect(decouperSurligne('Villa', 'villa').map((s) => s.texte).join('')).toBe('Villa')
  })
})

describe('ville du chantier : cas particuliers', () => {
  test('Cedex retiré ; bât, lot, zone, ZA, ZI, France refusés', () => {
    expect(villeChantier('3 rue X, 99100 Montclair-Test Cedex 03')).toBe('Montclair-Test')
    expect(villeChantier('12 rue X, Bât A')).toBeNull()
    expect(villeChantier('12 rue X, Lot 4')).toBeNull()
    expect(villeChantier('Route X, ZA Les Essarts')).toBeNull()
    expect(villeChantier('Route X, Zone industrielle')).toBeNull()
    expect(villeChantier('12 rue X, France')).toBeNull()
  })
  test('pas de ville en double quand le nom la contient', () => {
    expect(libelleChantier({ nom: 'Villa Valmoran', adresse: 'Lotissement X, 99560 Valmoran' })).toBe('Villa Valmoran')
  })
  test('œ et æ : « coeur » trouve « Cœur », « caesar » trouve « Cæsar » (filtre et surlignage)', () => {
    const o = optionsChantiers([{ id: 'a', nom: 'Cœur de village', statut: 'en_cours' }, { id: 'b', nom: 'Cæsar', statut: 'en_cours' }])
    expect(filtrerOptions(o, 'coeur').options.map((x) => x.id)).toEqual(['a'])
    expect(filtrerOptions(o, 'caesar').options.map((x) => x.id)).toEqual(['b'])
    expect(decouperSurligne('Cœur de village', 'coeur').filter((s) => s.trouve).map((s) => s.texte)).toEqual(['Cœur'])
  })
  test('mots d’une lettre ignorés au surlignage', () => {
    expect(decouperSurligne('Villa de Valmoran', 'valm d').filter((s) => s.trouve).map((s) => s.texte)).toEqual(['Valm'])
  })
  test('texte déjà décomposé (NFD) : le surlignage tient', () => {
    const t = 'Mèlinot'.normalize('NFD')
    expect(decouperSurligne(t, 'melinot').filter((s) => s.trouve).map((s) => s.texte).join('')).toBe('Mèlinot'.normalize('NFC'))
  })
})

describe('4e. présélection avec un SIREN seul', () => {
  test('une seule agence pour ce SIREN : proposée', () => {
    const x = { fournisseur: { nom: 'X', siret: null, siren: SIREN, adresse: null } }
    expect(preselectionAgence(x, [ag('a1', { fournisseur: { ...F, siren: SIREN } })])).toBe('a1')
  })
})

test('A49-5 une agence créée sans SIRET porte sa ville pour nom : la ville ne s’écrit qu’une fois', () => {
  expect(libelleAgence({ fournisseur: { nom: 'Matériaux Essai' }, nom_agence: 'Valmoran', ville: 'VALMORAN' })).toBe('Matériaux Essai · Valmoran')
  expect(libelleAgence({ fournisseur: { nom: 'Matériaux Essai' }, nom_agence: 'Agence Nord', ville: 'Valmoran' })).toBe('Matériaux Essai · Agence Nord · Valmoran')
  expect(libelleAgence({ fournisseur: { nom: 'Matériaux Essai' }, nom_agence: null, ville: 'Valmoran' })).toBe('Matériaux Essai · Valmoran')
})

// 07/12/2026 : reprise après une réouverture (068). Données inventées.
describe('reprise après réouverture (repriseProposable)', () => {
  const ag = (id, plus = {}) => ({ id, siret: null, actif: true, fusionne_dans: null, ...plus });
  const reprise = (etablissement_id) => ({ etablissement_id, chantier_id: null });

  test('agence fusionnée : sa cible est proposée ; cible inactive : rien', () => {
    const agences = [ag('vieille', { actif: false, fusionne_dans: 'cible' }), ag('cible')];
    expect(repriseProposable(reprise('vieille'), agences, []).agence?.id).toBe('cible');
    expect(repriseProposable(reprise('vieille'), [agences[0], ag('cible', { actif: false })], []).agence).toBe(null);
  });

  test('agence inactive : rien', () => {
    expect(repriseProposable(reprise('a'), [ag('a', { actif: false })], []).agence).toBe(null);
  });

  test('SIRET lu : une autre agence connue écarte la reprise ; la même (ou sa fusionnée) ou un SIRET inconnu la gardent', () => {
    const agences = [ag('a', { siret: SIRET }), ag('b', { siret: SIRET_DEUX }), ag('v', { siret: SIRET_AUTRE_AGENCE, actif: false, fusionne_dans: 'a' })];
    const lu = (siret) => repriseProposable(reprise('a'), agences, [], { fournisseur: { siret } }).agence?.id ?? null;
    expect(lu(SIRET_DEUX.replace(/(\d{3})/g, '$1 '))).toBe(null);
    expect(lu(SIRET)).toBe('a');
    expect(lu(SIRET_AUTRE_AGENCE)).toBe('a');
    expect(lu(SIRET_INCONNU)).toBe('a');
    expect(lu(SIRET_DEUX.slice(0, 7))).toBe('a');
  });
});

describe('AD2 (149) : le code postal à la création d’une agence', () => {
  const c = { nom_fournisseur: 'Fournisseur A', siret: '', siren: SIREN, nom_agence: 'Ville A', ville: 'Ville A' }
  test('AD2-4 verifierChampsAgence : code postal facultatif ; rempli, 5 chiffres (espaces acceptés)', () => {
    expect(verifierChampsAgence(c)).toBeNull()
    expect(verifierChampsAgence({ ...c, code_postal: '' })).toBeNull()
    expect(verifierChampsAgence({ ...c, code_postal: '04000' })).toBeNull()
    expect(verifierChampsAgence({ ...c, code_postal: '04 000' })).toBeNull()
    expect(verifierChampsAgence({ ...c, code_postal: '4000' })).toMatch(/code postal/)
    expect(verifierChampsAgence({ ...c, code_postal: 'CS 40099' })).toMatch(/code postal/)
  })
  test('AD2-5 corpsCreationAgence : le code postal seulement s’il est rempli et juste', () => {
    expect(corpsCreationAgence(c).code_postal).toBeUndefined()
    expect(corpsCreationAgence({ ...c, code_postal: '04 000' }).code_postal).toBe('04000')
    expect(corpsCreationAgence({ ...c, code_postal: '' }).code_postal).toBeUndefined()
  })
})

// ------------------------------------------------------------------ AD3 (22/12/2026) : l'agence trouvée d'après le dépôt imprimé (fonctions pures)
// La comparaison avec `villeComparable` et `codesPostauxDe` de la lecture (serveur) est dans tests/agence-depot-passe.test.js (suite des fonctions).
describe('AD3 : agence trouvée par le dépôt', () => {
  const FA = { siren: SIREN }
  const agD = (id, extra = {}) => ({ id, siret: null, ville: null, code_postal: null, actif: true, fusionne_dans: null, fournisseur: FA, ...extra })
  const depot = (code_postal, ville, adresse = null) => ({ code_postal, ville, adresse, source: 'code' })
  const ex = (d, fournisseur = {}) => ({ ...(d === undefined ? {} : { depot: d }), fournisseur: { siret: null, siren: null, adresse: null, ...fournisseur } })

  test('AD3-1 même ville', () => {
    expect(AD3.memeVille("Saint-Martin-d'Exemple", 'Saint Martin dExemple')).toBe(true)
    expect(AD3.memeVille('Villeneuve-Exemple Cedex 3', 'Villeneuve-Exemple')).toBe(true)
    expect(AD3.memeVille('BOURG SUR RIVIERE France', 'Bourg-sur-Rivière')).toBe(true)
    expect(AD3.memeVille('St Exemple', 'Saint-Exemple')).toBe(true)
    expect(AD3.memeVille('Ste Exemple', 'Sainte Exemple')).toBe(true)
    expect(AD3.memeVille('Ville A', 'Ville B')).toBe(false)
    expect(AD3.memeVille('', '')).toBe(false)
    expect(AD3.memeVille(null, null)).toBe(false)
    // Même ville, codes postaux différents quand l'agence en a un : pas au lieu du dépôt.
    expect(AD3.agenceAuDepot({ ville: 'Ville A', code_postal: '04000' }, depot('04999', 'VILLE A'))).toBe(false)
    expect(AD3.agenceAuDepot({ ville: 'Ville A', code_postal: '04000' }, depot('04000', 'VILLE A'))).toBe(true)
    expect(AD3.agenceAuDepot({ ville: 'Ville A', code_postal: null }, depot('04999', 'VILLE A'))).toBe(true)
  })

  test('AD3-2 les raisons', () => {
    const a1 = agD('a1', { ville: 'Ville A' }); const a2 = agD('a2', { ville: 'Ville A' }); const b = agD('b', { ville: 'Ville B' })
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'VILLE A', '1 rue Exemple')), [a1, b])).toEqual({ agence_id: 'a1', raison: 'depot_une_agence', preuve: { code_postal: '04000', ville: 'VILLE A', adresse: '1 rue Exemple' } })
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'Ville A')), [a1, a2, b]).raison).toBe('depot_plusieurs_agences')
    expect(AD3.agenceParLeDepot(ex(depot('04999', 'Ville E')), [a1, b])).toEqual({ agence_id: null, raison: 'depot_sans_agence', preuve: { code_postal: '04999', ville: 'Ville E', adresse: null } })
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'Ville A')), [agD('x'), agD('y')]).raison).toBe('agences_sans_ville')
    expect(AD3.agenceParLeDepot(ex(null, { siret: SIRET }), [agD('s', { siret: SIRET, ville: 'Ville B' }), b])).toEqual({ agence_id: 's', raison: 'siret_secours', preuve: { regle: 1, siret: SIRET } })
    expect(AD3.agenceParLeDepot(ex(null), [a1, b])).toEqual({ agence_id: null, raison: 'pas_de_depot_ni_siret', preuve: null })
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'Ville A')), [])).toEqual({ agence_id: null, raison: 'fournisseur_sans_agence', preuve: { code_postal: '04000', ville: 'Ville A', adresse: null } })
    expect(AD3.agenceParLeDepot(ex(null), [agD('z', { actif: false, ville: 'Ville A' })])).toEqual({ agence_id: null, raison: 'fournisseur_sans_agence', preuve: null })
    const villes = new Map([[SIRET, new Set(['ville a', 'ville b'])]])
    expect(AD3.agenceParLeDepot(ex(null, { siret: SIRET }), [agD('s', { siret: SIRET, ville: 'Ville A' })], { villesParSiret: villes })).toEqual({ agence_id: null, raison: 'siret_plusieurs_villes', preuve: { siret: SIRET } })
    // Une agence fusionnée ou désactivée n'est jamais proposée.
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'Ville A')), [agD('f', { ville: 'Ville A', fusionne_dans: 'a1' }), a1]).agence_id).toBe('a1')
    // Les 8 raisons sont la liste fermée de la migration 149.
    expect([...AD3.RAISONS_AGENCE].sort()).toEqual(['agences_sans_ville', 'depot_plusieurs_agences', 'depot_sans_agence', 'depot_une_agence', 'fournisseur_sans_agence', 'pas_de_depot_ni_siret', 'siret_plusieurs_villes', 'siret_secours'])
    for (const r of AD3.RAISONS_AGENCE) expect(AD3.phrasesAgenceTrouvee(r, { code_postal: '04000', ville: 'Ville A', regle: 2 })?.phrase.length > 0).toBe(true)
    expect(AD3.phrasesAgenceTrouvee('inconnue', null)).toBe(null)
    expect(AD3.phrasesAgenceTrouvee('depot_sans_agence', { code_postal: '04000', ville: 'Ville A' }).phrase).toBe('Aucune agence à Ville A')
    // La ville imprimée est bornée à 60 caractères dans les phrases et les bulles.
    const longue = AD3.phrasesAgenceTrouvee('depot_sans_agence', { code_postal: '04000', ville: 'V'.repeat(200) })
    expect(longue.phrase).toBe('Aucune agence à ' + 'V'.repeat(60))
    expect(longue.bulle.includes('V'.repeat(61))).toBe(false)
  })

  test('AD3-3 le dépôt avant le SIRET', () => {
    const sB = agD('b', { siret: SIRET, ville: 'Ville B' }); const a = agD('a', { ville: 'Ville A' })
    expect(AD3.agenceParLeDepot(ex(depot('04000', 'Ville A'), { siret: SIRET }), [sB, a])).toMatchObject({ agence_id: 'a', raison: 'depot_une_agence' })
    // Dépôt lu sans agence dans sa ville : abstention, jamais le secours par le SIRET.
    expect(AD3.agenceParLeDepot(ex(depot('04999', 'Ville E'), { siret: SIRET }), [sB, a])).toMatchObject({ agence_id: null, raison: 'depot_sans_agence' })
  })

  test('AD3-4 pas de dernière agence', () => {
    // La règle 4 de preselectionAgence (dernière agence utilisée chez ce fournisseur) n'est jamais un secours ; deux agences : aucune règle 1 à 3 ne tranche.
    const a = agD('a', { ville: 'Ville A' }); const b = agD('b', { ville: 'Ville B' })
    expect(preselectionAgence(extr({ siren: SIREN }), [a, b], [liee('x', 'a', '2026-01-02')])).toBe('a')
    expect(AD3.agenceParLeDepot(ex(null, { siren: SIREN }), [a, b])).toEqual({ agence_id: null, raison: 'pas_de_depot_ni_siret', preuve: null })
    // Une seule agence pour ce SIREN : règle 3 (pas une « dernière agence »).
    expect(AD3.agenceParLeDepot(ex(null, { siren: SIREN }), [a])).toEqual({ agence_id: 'a', raison: 'siret_secours', preuve: { regle: 3 } })
  })

  test('AD3-5 SIRET de plusieurs villes', () => {
    const s = agD('s', { siret: SIRET, ville: 'Ville A' })
    const deuxVilles = AD3.villesParSiretDe([{ siret: SIRET, code_postal: '04000', ville: 'Ville A' }, { siret: SIRET, code_postal: '04100', ville: 'VILLE-B' }, { siret: SIRET, code_postal: '04000', ville: 'ville a' }])
    expect(deuxVilles.get(SIRET).size).toBe(2)
    expect(AD3.agenceParLeDepot(ex(null, { siret: SIRET }), [s], { villesParSiret: deuxVilles })).toMatchObject({ agence_id: null, raison: 'siret_plusieurs_villes' })
    const uneVille = AD3.villesParSiretDe([{ siret: SIRET, code_postal: '04000', ville: 'Ville A' }, { siret: SIRET, code_postal: null, ville: 'Ville B' }, { siret: '123', code_postal: '04100', ville: 'Ville B' }])
    expect(uneVille.get(SIRET).size).toBe(1)
    expect(AD3.agenceParLeDepot(ex(null, { siret: SIRET }), [s], { villesParSiret: uneVille })).toMatchObject({ agence_id: 's', raison: 'siret_secours' })
  })

  test('AD3-6 clé depot absente ou nulle (règle pure : null et absente sont « pas de dépôt » ; la passe saute la clé absente)', () => {
    const a = agD('a', { ville: 'Ville A' })
    expect(AD3.depotLu(ex(undefined))).toBe(null)
    expect(AD3.depotLu(ex(null))).toBe(null)
    expect(AD3.depotLu(ex(depot('4000', 'Ville A')))).toBe(null)
    expect(AD3.depotLu(ex(depot('04000', '123')))).toBe(null)
    expect(AD3.depotLu(ex(depot('04 000', ' Ville\nA ')))).toEqual({ code_postal: '04000', ville: 'Ville A', adresse: null })
    expect(AD3.agenceParLeDepot(ex(null, { siren: SIREN }), [a]).raison).toBe('siret_secours')
    expect(AD3.agenceParLeDepot(ex(undefined, { siren: SIREN }), [a]).raison).toBe('siret_secours')
    // Preuve : textes nettoyés et bornés à 300 caractères.
    expect(AD3.textePreuve('a\u0000b\nc\u2028d')).toBe('a b c d')
    expect(Array.from(AD3.textePreuve('é'.repeat(400))).length).toBe(300)
    expect(AD3.textePreuve('   ')).toBe(null)
  })

  test('AD3 découpage de l’adresse : un numéro de boîte postale n’est jamais un code postal', () => {
    expect(villeDeAdresse('CS 40099 - 04999 VILLE-A Cedex')).toBe('VILLE-A Cedex')
    expect(AD3.lieuDeAdresse('CS 40099 - 04999 VILLE-A Cedex')).toEqual({ code_postal: '04999', ville: 'VILLE-A Cedex' })
    expect(AD3.lieuDeAdresse('BP 12345 04000 Ville A')).toEqual({ code_postal: '04000', ville: 'Ville A' })
    expect(AD3.lieuDeAdresse('TSA 10001, 04000 Ville A')).toEqual({ code_postal: '04000', ville: 'Ville A' })
    expect(villeDeAdresse('1 rue Exemple, 04000 Ville A')).toBe('Ville A')
    expect(villeDeAdresse(null)).toBe(null)
  })
})

// ------------------------------------------------------------------ AG1a (22/12/2026) : un SIRET lu à la clé fausse ne bloque plus le choix de l'agence
describe('AG1a : SIRET lu à la clé de contrôle fausse', () => {
  const nord = ag('nord', { siret: SIRET, ville: 'Bellevue' })
  const sud = ag('sud', { siret: SIRET_DEUX, ville: 'Port-Exemple' })
  const regle = AD3.preselectionAgenceAvecRegle
  const secours = (fournisseur, extra = {}) => ({ depot: null, fournisseur: { siret: null, siren: null, adresse: null, ...fournisseur }, ...extra })

  test('AG1a AG-1 les 9 premiers chiffres font le bon SIREN, une seule agence (au SIRET différent) : proposée, règle 3', () => {
    expect([siretValide(SIRET_IMPOSSIBLE), siretValide(SIRET_INCONNU), siretValide(SIRET_DEUX)]).toEqual([false, true, true])
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE }), [nord])).toEqual({ id: 'nord', regle: 3 })
    // Le SIRET imprimé avec des espaces : pareil.
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE.replace(/(\d{3})/g, '$1 ') }), [nord])).toEqual({ id: 'nord', regle: 3 })
  })
  test('AG1a AG-2 deux agences : la ville de l’adresse lue en désigne une seule, règle 2 ; sans ville qui départage : rien', () => {
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE, adresse: '1 rue Inventée, 99100 Port-Exemple' }), [nord, sud])).toEqual({ id: 'sud', regle: 2 })
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE }), [nord, sud])).toBeNull()
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE, adresse: '1 rue Inventée, 99200 Ailleurs' }), [nord, sud])).toBeNull()
  })
  test('AG1a AG-3 l’historique (règle 4) n’est plus écarté par ce SIRET', () => {
    const memes = [liee('x', 'nord', '2026-11-05T10:00:00Z'), liee('y', 'sud', '2026-11-20T10:00:00Z')]
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE }), [nord, sud], memes)).toEqual({ id: 'sud', regle: 4 })
  })
  test('AG1a AG-4 un vrai SIRET (clé juste) mais inconnu : la garde d’avant, aucune agence au SIRET différent', () => {
    expect(regle(extr({ siret: SIRET_INCONNU }), [nord])).toBeNull()
    expect(regle(extr({ siret: SIRET_INCONNU, adresse: '1 rue Inventée, 99100 Port-Exemple' }), [nord, sud], [liee('x', 'nord', '2026-11-05T10:00:00Z')])).toBeNull()
  })
  test('AG1a AG-5 les 9 premiers chiffres ne font pas un SIREN juste : toujours aucune agence', () => {
    const faux = siretFaux(SIREN_INVALIDE, '0003')
    expect(regle(extr({ siret: faux }), [nord], [liee('x', 'nord', '2026-11-05T10:00:00Z')])).toBeNull()
    // Un « SIRET » fait d'un SIREN précédé de zéros : pas débloqué non plus.
    const zeros = '00000' + SIREN
    expect(luhnValide(zeros.slice(0, 9))).toBe(false)
    expect(regle(extr({ siret: zeros }), [nord])).toBeNull()
  })
  test('AG1a AG-6 La Poste : son SIRET ne répond pas à la clé, il n’est jamais ignoré', () => {
    const poste = (quatre) => siretFaux(PREFIXE_SIRET_EXCEPTION, quatre)
    expect(luhnValide(poste('0004'))).toBe(false)
    const a = ag('poste', { siret: poste('0005'), fournisseur: { ...F, siren: PREFIXE_SIRET_EXCEPTION } })
    expect(AD3.siretPourAgence(extr({ siret: poste('0004') }), [a])).toBe(poste('0004'))
    expect(regle(extr({ siret: poste('0004') }), [a])).toBeNull()
  })
  test('AG1a AG-7 une agence connue porte exactement ce SIRET à la clé fausse : règle 1, et la preuve garde le siret', () => {
    const connue = ag('connue', { siret: SIRET_IMPOSSIBLE, ville: 'Bellevue' })
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE }), [connue, sud])).toEqual({ id: 'connue', regle: 1 })
    expect(AD3.agenceParLeDepot(secours({ siret: SIRET_IMPOSSIBLE }), [connue, sud])).toEqual({ agence_id: 'connue', raison: 'siret_secours', preuve: { regle: 1, siret: SIRET_IMPOSSIBLE } })
  })
  test('AG1a AG-8 secours sans dépôt lu : preuve { regle } sans siret, jamais « siret_plusieurs_villes »', () => {
    const villesParSiret = new Map([[SIRET_IMPOSSIBLE, new Set(['ville a', 'ville b'])]])
    const r = AD3.agenceParLeDepot(secours({ siret: SIRET_IMPOSSIBLE }), [nord], { villesParSiret })
    expect(r).toEqual({ agence_id: 'nord', raison: 'siret_secours', preuve: { regle: 3 } })
    expect(Object.keys(r.preuve)).toEqual(['regle'])
    expect(AD3.agenceParLeDepot(secours({ siret: SIRET_IMPOSSIBLE, adresse: '1 rue Inventée, 99100 Port-Exemple' }), [nord, sud], { villesParSiret }).preuve).toEqual({ regle: 2 })
    expect(AD3.agenceParLeDepot(secours({ siret: SIRET_IMPOSSIBLE }), [nord, sud], { villesParSiret })).toEqual({ agence_id: null, raison: 'pas_de_depot_ni_siret', preuve: null })
  })
  test('AG1a AG-9 un dépôt lu : le SIRET ne sert pas, qu’il soit juste, faux ou absent', () => {
    for (const siret of [SIRET_IMPOSSIBLE, SIRET_INCONNU, null]) {
      const x = (code_postal, ville) => secours({ siret, siren: SIREN }, { depot: { code_postal, ville, adresse: null } })
      expect(AD3.agenceParLeDepot(x('99100', 'Port-Exemple'), [nord, sud])).toEqual({ agence_id: 'sud', raison: 'depot_une_agence', preuve: { code_postal: '99100', ville: 'Port-Exemple', adresse: null } })
      expect(AD3.agenceParLeDepot(x('99200', 'Ailleurs'), [nord])).toEqual({ agence_id: null, raison: 'depot_sans_agence', preuve: { code_postal: '99200', ville: 'Ailleurs', adresse: null } })
    }
  })
  test('AG1a AG-12 « Créer l’agence » : SIRET à la clé fausse pas pré-rempli, SIREN et ville comme avant ; SIRET juste inchangé', () => {
    const adresse = '1 rue A, 99560 Val-des-Essais'
    const attendu = { nom_fournisseur: 'Exemple SA', siret: '', siren: SIREN, nom_agence: '', ville: 'Val-des-Essais' }
    expect(champsAgenceDepuis(extr({ siret: SIRET_IMPOSSIBLE, adresse }))).toEqual(attendu)
    expect(champsAgenceDepuis(extr({ siret: SIRET_INCONNU, adresse }))).toEqual({ ...attendu, siret: SIRET_INCONNU })
    // Un numéro incomplet (13 chiffres) : comme avant, la personne le complète.
    expect(champsAgenceDepuis(extr({ siret: SIRET.slice(0, 13), siren: SIREN, adresse })).siret).toBe(SIRET.slice(0, 13))
  })
  test('AG1a cas vide et donnée manquante : aucune agence, agences absentes, pas de SIRET lu : comme avant', () => {
    expect(regle(extr({ siret: SIRET_IMPOSSIBLE }), [])).toBeNull()
    expect(AD3.agenceParLeDepot(secours({ siret: SIRET_IMPOSSIBLE }), [])).toEqual({ agence_id: null, raison: 'fournisseur_sans_agence', preuve: null })
    expect(AD3.siretPourAgence(null, null)).toBe('')
    expect(AD3.siretPourAgence(extr({ siret: SIRET_IMPOSSIBLE }), null)).toBe('')
    expect(regle(extr({ siren: SIREN }), [nord])).toEqual({ id: 'nord', regle: 3 })
  })
})

// ------------------------------------------------------------------ AG-C (22/12/2026) : le dépôt lu dans une autre ville que l'agence trouvée : aucune proposition
describe('AG-C : garde-fou du dépôt sur l’agence proposée', () => {
  const regle = AD3.preselectionAgenceAvecRegle
  const lieu = (ville, code_postal = '99200') => ({ adresse: null, code_postal, ville })
  const avecDepot = (fournisseur, depot) => ({ ...extr(fournisseur), depot })
  const nord = ag('nord', { siret: SIRET, ville: 'Bellevue' })
  const sud = ag('sud', { ville: 'Port-Exemple' })

  test('AG-C1 dépôt lu dans une autre ville que la seule agence, même SIRET : rien (preselectionAgence et agenceRetenue)', () => {
    const x = avecDepot({ siret: SIRET }, lieu('Port-Exemple'))
    expect(regle(extr({ siret: SIRET }), [nord])).toEqual({ id: 'nord', regle: 1 })
    expect(regle(x, [nord])).toBeNull()
    expect(preselectionAgence(x, [nord])).toBeNull()
    expect(AD3.agenceRetenue({ etablissement_id: null, extraction: x }, [nord], [])).toBeNull()
    // Le choix d'une personne, rangé en base, n'est jamais touché.
    expect(AD3.agenceRetenue({ etablissement_id: 'nord', extraction: x }, [nord], [])).toBe('nord')
  })
  test('AG-C1 bis les règles 2, 3 et 4 : même garde-fou, et jamais la règle suivante à la place', () => {
    const ailleurs = lieu('Val-des-Essais', '99560')
    expect(regle(avecDepot({ siren: SIREN }, ailleurs), [nord])).toBeNull() // règle 3
    expect(regle(avecDepot({ siren: SIREN, adresse: '1 rue Inventée, 99100 Port-Exemple' }, ailleurs), [nord, sud])).toBeNull() // règle 2
    const memes = [liee('x', 'nord', '2026-11-05T10:00:00Z')]
    expect(regle(extr({ siren: SIREN }), [nord, sud], memes)).toEqual({ id: 'nord', regle: 4 })
    expect(regle(avecDepot({ siren: SIREN }, ailleurs), [nord, sud], memes)).toBeNull() // règle 4
    expect(regle(avecDepot({ siret: SIRET }, ailleurs), [nord], memes)).toBeNull() // règle 1 écartée : la règle 4 ne redonne pas la même agence
  })
  test('AG-C2 agence sans ville : comme avant', () => {
    for (const ville of [null, '', '  ']) expect(regle(avecDepot({ siret: SIRET }, lieu('Port-Exemple')), [ag('nord', { siret: SIRET, ville })])).toEqual({ id: 'nord', regle: 1 })
  })
  test('AG-C3 dépôt lu dans la ville de l’agence (casse, accents, tirets, cedex) : proposée', () => {
    expect(regle(avecDepot({ siret: SIRET }, lieu('BELLEVUE CEDEX 3')), [nord])).toEqual({ id: 'nord', regle: 1 })
    expect(regle(avecDepot({ siren: SIREN }, lieu('port exemple')), [sud])).toEqual({ id: 'sud', regle: 3 })
    // Une agence fusionnée : c'est la ville de sa cible qui compte.
    const ancienne = ag('ancienne', { siret: SIRET, ville: 'Bellevue', fusionne_dans: 'sud' })
    expect(regle(avecDepot({ siret: SIRET }, lieu('Port-Exemple')), [ancienne, sud])).toEqual({ id: 'sud', regle: 1 })
    expect(regle(avecDepot({ siret: SIRET }, lieu('Bellevue')), [ancienne, sud])).toBeNull()
  })
  test('AG-C4 pas de dépôt lu, ou dépôt mal formé : comme avant ; aucune agence : rien, sans erreur', () => {
    for (const d of [undefined, null, {}, [], 'Port-Exemple', { code_postal: '992', ville: 'Port-Exemple' }, { code_postal: '99200', ville: '' }]) {
      expect(regle(avecDepot({ siret: SIRET }, d), [nord])).toEqual({ id: 'nord', regle: 1 })
    }
    expect(regle(avecDepot({ siret: SIRET }, lieu('Port-Exemple')), [])).toBeNull()
  })
  test('AG-C6 la proposition du robot (agenceParLeDepot) s’abstenait déjà : même SIRET, dépôt ailleurs, aucune agence proposée', () => {
    expect(AD3.agenceParLeDepot(avecDepot({ siret: SIRET }, lieu('Port-Exemple')), [nord])).toEqual({
      agence_id: null, raison: 'depot_sans_agence', preuve: { code_postal: '99200', ville: 'Port-Exemple', adresse: null },
    })
  })
})

test('F1 (26/12/2026) facture à traiter : la case « Agence » ne propose que les agences de son fournisseur', () => {
  const ag = (id, nom, siren = null) => ({ id, fournisseur_id: `fo-${id}`, nom_agence: nom, ville: '', siret: null, actif: true, fusionne_dans: null, fournisseur: { id: `fo-${id}`, nom, siren } });
  const toutes = [ag('a', 'Bois Exemple', '900000001'), ag('b', 'Acier Démo'), ag('c', 'Sable Fictif', '900000002')];
  const ids = (f) => optionsAgences(toutes, f).map((o) => o.id).sort();
  const lue = (fournisseur, siren = null, plus = {}) => ({ statut: 'a_valider', fournisseur, fournisseur_siren: siren, extraction: null, etablissement_id: null, ...plus });
  assert.deepEqual(ids(lue('Peinture Inconnue', '900000009')), []); // fournisseur pas encore connu : aucune agence d'un autre
  assert.deepEqual(ids(lue('Peinture Inconnue')), []);
  assert.deepEqual(ids(lue('Nom tout autre', '900000001')), ['a']); // le SIREN
  assert.deepEqual(ids(lue('ACIER DÉMO SARL')), ['b']); // le nom, sans SIREN
  assert.deepEqual(ids(lue('Peinture Inconnue', null, { etablissement_id: 'c' })), ['c']); // l'agence déjà enregistrée reste
  assert.deepEqual(ids(lue(null)), ['a', 'b', 'c']); // rien de lu : la personne seule sait
  assert.deepEqual(ids(undefined), ['a', 'b', 'c']); // facture qui compte : « changer l'agence » reste entier
});
