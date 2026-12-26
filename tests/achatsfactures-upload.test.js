// Port de « upload-facture.test.ts » de l'appli BTP (29 cas) : contrôle du fichier (14 cas, mêmes valeurs) et envoi (15 cas).
// 26/12/2026 : l'envoi passe par la porte seule (vraie couche des actions de l'OS, fausse porte). Les cas de l'ancien envoi à n8n (réponse du workflow) ont disparu avec ce code.
import { describe, test } from 'node:test'
import { expect, espion } from './_expect-achatsfactures.js'
import { envoyerFacture, ErreurUpload, MESSAGE_INCERTAIN, TAILLE_MAX_OCTETS, verifierContenu, verifierFichierPdf, verifierMetadonnees, messageDoublon, MESSAGE_DEJA_CONNUE } from '../js/modules/achatsfactures/upload.js'
import { creerActions, ErreurAction } from '../js/os/actions-metier.js'

const octets = (s) => new TextEncoder().encode(s)
const pdf = (taille = 300) => new File(['%PDF-1.4\n' + 'x'.repeat(taille) + '\n%%EOF\n'], 'facture.pdf', { type: 'application/pdf' })

describe('verifierMetadonnees', () => {
  test('accepte un PDF normal', () => expect(verifierMetadonnees({ name: 'a.pdf', type: 'application/pdf', size: 5000 })).toBeNull())
  test('accepte un PDF sans type déclaré mais avec le bon nom', () => expect(verifierMetadonnees({ name: 'a.PDF', type: '', size: 5000 })).toBeNull())
  test('refuse une image envoyée comme PDF (les photos sont transformées avant : photos-factures.js)', () => expect(verifierMetadonnees({ name: 'a.jpg', type: 'image/jpeg', size: 5000 })).toMatch(/n’est pas accepté/))
  test('refuse un fichier Word', () => expect(verifierMetadonnees({ name: 'a.docx', type: 'application/msword', size: 5000 })).toMatch(/n’est pas accepté/))
  test('refuse un fichier vide', () => expect(verifierMetadonnees({ name: 'a.pdf', type: 'application/pdf', size: 0 })).toMatch(/vide/))
  test('refuse un fichier minuscule', () => expect(verifierMetadonnees({ name: 'a.pdf', type: 'application/pdf', size: 20 })).toMatch(/trop petit/))
  test('refuse plus de 10 Mo', () => expect(verifierMetadonnees({ name: 'a.pdf', type: 'application/pdf', size: TAILLE_MAX_OCTETS + 1 })).toMatch(/trop gros/))
  test('accepte exactement 10 Mo', () => expect(verifierMetadonnees({ name: 'a.pdf', type: 'application/pdf', size: TAILLE_MAX_OCTETS })).toBeNull())
})

describe('verifierContenu', () => {
  test('accepte %PDF- ... %%EOF', () => expect(verifierContenu(octets('%PDF-1.7'), octets('abc\n%%EOF\n'))).toBeNull())
  test('refuse un fichier renommé en .pdf', () => expect(verifierContenu(octets('PK\u0003\u0004zip'), octets('%%EOF'))).toMatch(/pas un vrai PDF/))
  test('refuse un PDF tronqué', () => expect(verifierContenu(octets('%PDF-1.7'), octets('xxxx'))).toMatch(/abîmé/))
})

describe('verifierFichierPdf', () => {
  test('accepte un vrai PDF', async () => expect(await verifierFichierPdf(pdf())).toBeNull())
  test('refuse un faux PDF', async () => expect(await verifierFichierPdf(new File(['<html>' + 'x'.repeat(300)], 'f.pdf', { type: 'application/pdf' }))).toMatch(/pas un vrai PDF/))
  test('refuse un PDF sans fin', async () => expect(await verifierFichierPdf(new File(['%PDF-1.4' + 'x'.repeat(300)], 'f.pdf', { type: 'application/pdf' }))).toMatch(/abîmé/))
})

/** Vraie couche des actions, fausse porte : `porte(nom, corps)` répond. Une ancienne adresse d’ajout reste dans la connexion : elle ne doit jamais être appelée. */
function monter(porte, { adresseBase = 'https://porte.invalid' } = {}) {
  const reseau = espion(() => Promise.reject(new Error('aucun appel à une adresse d’automatisation')))
  const appels = []
  const actions = creerActions({
    lireConnexion: () => ({ adresseBase, webhooks: { ajoutFacture: ['https', '://ancien.invalid/ajout'].join('') } }),
    demanderTicket: async () => 'ticket-1',
    fetchImpl: reseau,
    action: async (nom, corps) => { appels.push([nom, corps]); return porte(corps) },
  })
  return { actions, appels, reseau }
}
const refusPorte = (code, extra = {}) => () => { throw Object.assign(new Error(extra.message ?? ''), { code, ...extra }) }
const ID = '0b6f3c1e-2a4d-4c8e-9f10-1234567890ab'
/** La question (sans contenu) répond « rien de connu », l’envoi rend `envoi`. */
const puis = (envoi) => (corps) => (corps.contenu === undefined ? { ok: true, moteur: 'notre_code' } : envoi(corps))
const ajoutee = () => ({ ok: true, moteur: 'notre_code', facture_id: ID, lecture: 'en_attente' })
const echec = (p) => p.then(() => { throw new Error('devait échouer') }, (x) => x)

describe('envoyerFacture (porte seule)', () => {
  test('RN8N-5 la question (taille et empreinte) puis le fichier, tous deux par la porte ; aucun appel à une automatisation', async () => {
    const m = monter(puis(ajoutee))
    const r = await envoyerFacture(pdf(), { actions: m.actions })
    expect(r).toEqual({ factureId: ID, lectureReussie: true, lectureEnAttente: true, lignesEcrites: false, dejaConnue: false })
    expect(m.appels.map(([n]) => n)).toEqual(['achats_ajouter_facture', 'achats_ajouter_facture'])
    expect(Object.keys(m.appels[0][1]).sort()).toEqual(['empreinte', 'taille'])
    expect(Object.keys(m.appels[1][1]).sort()).toEqual(['contenu', 'nom'])
    expect(m.reseau).toHaveBeenCalledTimes(0)
  })
  test('RN8N-6 question en panne ou sans réponse : le fichier part quand même à la porte', async () => {
    for (const question of [() => { throw new Error('panne') }, () => new Promise(() => {})]) {
      const m = monter((corps) => (corps.contenu === undefined ? question() : ajoutee()))
      const r = await envoyerFacture(pdf(), { actions: m.actions, delaiQuestionMs: 20 })
      expect(r.factureId).toBe(ID)
      expect(m.reseau).toHaveBeenCalledTimes(0)
    }
  })
  test('RN8N-7 base sans la porte (Supabase) ou porte sans ce geste : « pas disponible », rien n’est envoyé ailleurs', async () => {
    for (const m of [monter(puis(ajoutee), { adresseBase: 'https://exemple.supabase.co' }), monter(refusPorte('action_inconnue'))]) {
      const e = await echec(envoyerFacture(pdf(), { actions: m.actions }))
      expect(e.message).toBe('L’ajout de facture n’est pas disponible sur cette base.')
      expect(m.reseau).toHaveBeenCalledTimes(0)
    }
  })
  test('sans couche d’actions : message clair', async () => {
    expect((await echec(envoyerFacture(pdf(), {}))).code).toBe('non_configure')
  })
  test('session perdue : message de session expirée', async () => {
    const e = await echec(envoyerFacture(pdf(), { actions: monter(refusPorte('non_autorise')).actions }))
    expect(e.code).toBe('session')
  })
  test('erreur serveur : message selon le code', async () => {
    const e = await echec(envoyerFacture(pdf(), { actions: monter(puis(refusPorte('stockage_impossible'))).actions }))
    expect(e.message).toMatch(/Rien n’a été créé/)
  })
  test('réseau coupé : message « peut-être en cours de lecture »', async () => {
    const e = await echec(envoyerFacture(pdf(), { actions: { deposerFacture: async () => { throw Object.assign(new Error('x'), { code: 'reseau' }) } } }))
    expect(e.code).toBe('reseau')
    expect(e.message).toBe(MESSAGE_INCERTAIN)
  })
  test('délai dépassé : l’attente s’arrête et le message est le même', async () => {
    const e = await echec(envoyerFacture(pdf(), { actions: { deposerFacture: () => new Promise(() => {}) }, delaiMs: 20, delaiQuestionMs: 40 }))
    expect(e.code).toBe('delai')
    expect(e.message).toBe(MESSAGE_INCERTAIN)
  })
  test('annulation par la personne : l’attente s’arrête', async () => {
    const c = new AbortController()
    const p = envoyerFacture(pdf(), { actions: { deposerFacture: () => new Promise(() => {}) }, signal: c.signal, delaiQuestionMs: 40 })
    c.abort()
    expect((await echec(p)).code).toMatch(/delai|annule/)
  })
  test('annulation AVANT le départ : rien n’est envoyé', async () => {
    const c = new AbortController(); c.abort()
    const m = monter(puis(ajoutee))
    const e = await echec(envoyerFacture(pdf(), { actions: m.actions, signal: c.signal }))
    expect(e.code).toBe('annule')
    expect(m.appels.length).toBe(0)
  })
  test('réponse vide ou sans identifiant : jamais d’erreur technique, message en français', async () => {
    for (const rep of [{}, { ok: true }, { ok: true, moteur: 'notre_code' }]) {
      const e = await echec(envoyerFacture(pdf(), { actions: monter(puis(() => rep)).actions }))
      expect(e.code).toBe('reponse_inattendue')
    }
  })
})

// Facture déjà ajoutée (27/11/2026) : message « déjà ajoutée le … », lien vers la fiche existante, rien en double.
describe('D. facture déjà ajoutée', () => {
  test('2-D1 message avec la date et l’heure de Paris, sans date si elle est inconnue ou fausse', () => {
    expect(messageDoublon('2026-11-26T13:32:00Z')).toBe('Cette facture a déjà été ajoutée le 26/11/2026 à 14:32. Rien n’a été créé en double.')
    expect(messageDoublon(null)).toBe('Cette facture a déjà été ajoutée. Rien n’a été créé en double.')
    expect(messageDoublon('pas une date')).toBe('Cette facture a déjà été ajoutée. Rien n’a été créé en double.')
  })
  test('2-D2 la question reconnaît le même fichier : le fichier n’est pas envoyé, identifiant et date portés par l’erreur', async () => {
    const m = monter(() => ({ ok: true, doublon: true, facture_id: ID, cree_le: '2026-11-26T13:32:00Z' }))
    const e = await echec(envoyerFacture(pdf(), { actions: m.actions }))
    expect(e.code).toBe('doublon')
    expect(e.factureId).toBe(ID)
    expect(e.message).toBe('Cette facture a déjà été ajoutée le 26/11/2026 à 14:32. Rien n’a été créé en double.')
    expect(m.appels.length).toBe(1)
  })
  test('2-D2 bis le doublon reconnu à l’envoi dit la même chose ; facture supprimée : comment la remettre, sans lien', async () => {
    const e = await echec(envoyerFacture(pdf(), { actions: monter(puis(() => ({ ok: true, doublon: true, facture_id: ID, cree_le: '2026-11-26T13:32:00Z' }))).actions }))
    expect(e.factureId).toBe(ID)
    const s = await echec(envoyerFacture(pdf(), { actions: monter(puis(() => ({ ok: true, doublon: true, facture_id: ID, supprimee: true }))).actions }))
    expect(s.factureId).toBeNull()
    expect(s.message).toMatch(/a été supprimée/)
  })
  test('2-D3 refus « doublon » sans date : la date est relue dans la fiche existante ; relecture en échec ou sans réponse = message sans date', async () => {
    const actions = { deposerFacture: async () => { throw new ErreurAction('x', 'doublon') } }
    const avecId = { deposerFacture: async () => { const e = new ErreurAction('x', 'doublon'); e.factureId = ID; throw e } }
    const lireFiche = espion(async () => ({ id: ID, statut: 'acceptee', created_at: '2026-11-20T08:05:00Z' }))
    const e = await echec(envoyerFacture(pdf(), { actions: avecId, lireFiche }))
    expect(e.message).toBe('Cette facture a déjà été ajoutée le 20/11/2026 à 09:05. Rien n’a été créé en double.')
    expect(lireFiche.appels[0]).toEqual([ID])
    for (const lire of [async () => { throw new Error('base') }, () => new Promise(() => {})]) {
      const e2 = await echec(envoyerFacture(pdf(), { actions: avecId, lireFiche: lire, delaiRelectureMs: 30 }))
      expect(e2.message).toBe('Cette facture a déjà été ajoutée. Rien n’a été créé en double.')
      expect(e2.factureId).toBe(ID)
    }
    expect((await echec(envoyerFacture(pdf(), { actions }))).factureId).toBeNull()
  })
  test('5 messageDoublon : « déjà ajoutée » pour le même fichier, « ce fournisseur avec ce numéro » sinon, sans date si elle est inconnue', () => {
    expect(messageDoublon('2026-11-26T13:32:00Z', { parNumero: true })).toBe('Une facture de ce fournisseur avec ce numéro existe déjà (ajoutée le 26/11/2026 à 14:32). Ouvre-la pour vérifier.')
    expect(messageDoublon(null, { parNumero: true })).toBe('Une facture de ce fournisseur avec ce numéro existe déjà. Ouvre-la pour vérifier.')
    expect(MESSAGE_DEJA_CONNUE).toBe('Facture déjà connue : sa lecture a été mise à jour avec ce nouveau document.')
  })
})
