// Ports de « decision.test.ts » (12 cas), « liaison-chantier.test.ts » (6 cas) et « rouverture.test.ts » (9 cas) de l'appli BTP : mêmes cas, mêmes valeurs ; noms fictifs.
// Pour « rouverture », la partie réseau passe ici par la couche des actions de l'OS (js/os/actions-metier.js) avec un faux réseau : il n'y a plus de fonction `rouvrirFacture` ni de variable d'environnement, la couche envoie un ticket neuf.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { expect } from './_expect-achatsfactures.js'
import { alertesAffichees } from '../js/modules/achatsfactures/controles.js'
import { alerteNomFournisseur, comparerNomFournisseur, construireCorps, motifValide, CODES_LIAISON_PERIMEE, corpsLiaison, offreLiaison, corpsRouverture, MESSAGE_MOTIF, motifRouverture, offreRouverture,
  offreChangementChantier, corpsChangementChantier, RAISON_CHANGEMENT_SUPABASE, PHRASE_MEME_CHANTIER, MESSAGE_CHANTIER_CHANGE, CODES_CHANGEMENT_PERIME } from '../js/modules/achatsfactures/decision.js'
import { valeursDeFiltre, SANS_CHANTIER } from '../js/modules/achatsfactures/logique.js'
import { creerActions, messageServeur } from '../js/os/actions-metier.js'

const c = (id, etat, extra = {}) => ({ id, titre: `T-${id}`, etat, phrase: 'p', ...extra })

describe('alertesAffichees', () => {
  test('garde orange et rouge, ignore ok, indisponible et grisées', () => {
    const r = alertesAffichees([c('a', 'ok'), c('b', 'alerte'), c('c', 'anomalie'), c('d', 'indisponible')])
    expect(r.map((x) => [x.code, x.niveau])).toEqual([['b', 'orange'], ['c', 'rouge']])
    expect(r[0].message).toBe('T-b : p')
    expect(alertesAffichees([{ id: 'doublon', titre: 'Doublon', etat: 'anomalie', phrase: 'Doublon : la facture n° 1 est déjà acceptée.' }])[0].message).toBe('Doublon : la facture n° 1 est déjà acceptée.')
  })
  test('borne les textes à 300 caractères et la liste à 20', () => {
    const r = alertesAffichees(Array.from({ length: 30 }, (_, i) => c(`x${i}`, 'alerte', { phrase: 'z'.repeat(900) })))
    expect(r).toHaveLength(20)
    expect(r[0].message.length).toBe(300)
  })
})

describe('construireCorps', () => {
  test('« accepter » n’existe plus (23/12/2026) : erreur claire, avec ou sans agence, chantier, alertes ou motif ; rien n’est envoyé', () => {
    for (const reste of [[], [undefined, undefined, { chantier_id: 'ch1', etablissement_id: 'ag1' }], ['Accord du client', [{ code: 'totaux', niveau: 'rouge', message: 'm' }], { chantier_id: null, etablissement_id: 'ag1' }]]) {
      expect(() => construireCorps('f1', 'accepter', ...reste)).toThrow(/seul le refus existe/)
    }
  })
  test('refus : motif obligatoire ; alertes, chantier et agence jamais envoyés, ni e-mail ni identifiant de personne', () => {
    expect(() => construireCorps('f1', 'refuser', ' ab ')).toThrow(/pourquoi/)
    expect(construireCorps('f1', 'refuser', 'Doublon', [{ code: 'totaux' }], { chantier_id: 'ch1', etablissement_id: 'ag1' })).toEqual({ facture_id: 'f1', decision: 'refuser', motif: 'Doublon' })
    expect(construireCorps('f1', 'refuser', '  Doublon ')).toEqual({ facture_id: 'f1', decision: 'refuser', motif: 'Doublon' })
    expect(JSON.stringify(construireCorps('f1', 'refuser', 'Doublon'))).not.toMatch(/mail|decide_par|user_|qui/i)
  })
})

describe('motifValide', () => {
  test('motif : 3 à 500 caractères après trim', () => {
    expect(motifValide('  ab ')).toBe(false)
    expect(motifValide('abc')).toBe(true)
    expect(motifValide('a'.repeat(501))).toBe(false)
  })
})

describe('5. nom de la facture et nom de l’entreprise enregistrée', () => {
  test('5a. noms différents : alerte orange « nom-fournisseur » avec les deux noms', () => {
    const a = alerteNomFournisseur('Matériaux Exemple', 'Location Fictive')
    expect(a).toMatchObject({ code: 'nom-fournisseur', niveau: 'orange' })
    expect(a?.message).toContain('Matériaux Exemple'); expect(a?.message).toContain('Location Fictive')
  })
  test('5b. noms cohérents (forme juridique et accents ignorés) : aucune alerte', () => {
    expect(alerteNomFournisseur('MATERIAUX EXEMPLE SAS', 'Matériaux Exemple')).toBeNull()
    expect(comparerNomFournisseur('MATERIAUX EXEMPLE SAS', 'Matériaux Exemple')).toBe('coherent')
  })
  test('5c. un nom manque : rien', () => {
    expect(alerteNomFournisseur(null, 'Location Fictive')).toBeNull(); expect(alerteNomFournisseur('Location Fictive', '')).toBeNull(); expect(comparerNomFournisseur(undefined, undefined)).toBeNull()
  })
  test('5d. l’alerte est un avertissement borné à 300 caractères : la fiche la montre, plus rien ne l’envoie avec un motif', () => {
    const al = alerteNomFournisseur('A'.repeat(400), 'Location Fictive')
    expect(Object.keys(al).sort()).toEqual(['code', 'message', 'niveau'])
    expect(al.message.length).toBe(300)
  })
})

describe('3 : relier plus tard une facture acceptée à un chantier', () => {
  test('3 : le bouton n\'est offert que pour une facture acceptée et sans chantier (spec 10, PR 10d : plus d\'état « archivée »)', () => {
    expect(offreLiaison({ statut: 'acceptee', chantier_id: null })).toBe('bouton')
    expect(offreLiaison({ statut: 'acceptee', chantier_id: null, archivee_le: null })).toBe('bouton')
    expect(offreLiaison({ statut: 'acceptee', chantier_id: null, archivee_le: '2026-11-01T10:00:00Z' })).toBe('bouton') // C12 : les factures ne s'archivent plus, la date d'avant ne change rien
    expect(offreLiaison({ statut: 'acceptee', chantier_id: 'ch1' })).toBe('aucune')
    expect(offreLiaison({ statut: 'refusee', chantier_id: null })).toBe('aucune')
    expect(offreLiaison({ statut: 'a_valider', chantier_id: null })).toBe('aucune')
  })
  test('3 : le corps envoyé ne contient que la facture et le chantier (jamais d\'identité) ; sans chantier, rien n\'est envoyé', () => {
    expect(corpsLiaison('f1', 'ch1')).toEqual({ facture_id: 'f1', chantier_id: 'ch1' })
    expect(() => corpsLiaison('f1', null)).toThrow(/chantier/)
  })
  test('1 : une facture qui compte sans chantier se relie plus tard : le bouton est offert, le corps ne part qu’avec un chantier choisi', () => {
    expect(offreLiaison({ statut: 'acceptee', chantier_id: null })).toBe('bouton')
    expect(() => corpsLiaison('f1', undefined)).toThrow(/chantier/)
  })
  test('7 : le filtre « Chantier non affecté » existe dans la liste des factures dès qu\'une facture n\'a pas de chantier', () => {
    const f = (id, chantiers) => ({ id, fournisseur: 'ALPHA', chantiers })
    expect(valeursDeFiltre([f('1', null), f('2', { nom: 'Résidence' })]).chantiers).toContain(SANS_CHANTIER)
    expect(valeursDeFiltre([f('2', { nom: 'Résidence' })]).chantiers).not.toContain(SANS_CHANTIER)
  })
  test('3 : un refus « facture déjà reliée / archivée / plus acceptée / introuvable » ferme la fenêtre et relit la facture ; un chantier fermé reste dans la fenêtre', () => {
    for (const code of ['facture_deja_reliee', 'liaison_facture_non_acceptee', 'facture_introuvable']) expect(CODES_LIAISON_PERIMEE.has(code)).toBe(true)
    for (const code of ['chantier_termine', 'chantier_suspendu', 'chantier_archive', 'chantier_introuvable']) expect(CODES_LIAISON_PERIMEE.has(code)).toBe(false)
  })
})

const ID = '11111111-1111-4111-8111-111111111111'

describe('offreRouverture : ce que l’écran propose', () => {
  test('à valider : rien à rouvrir', () => expect(offreRouverture({ statut: 'a_valider' })).toBe('aucune'))
  test('acceptée ou refusée, pas archivée : le bouton', () => {
    expect(offreRouverture({ statut: 'acceptee' })).toBe('bouton')
    expect(offreRouverture({ statut: 'refusee', archivee_le: null })).toBe('bouton')
  })
  test('C12 (spec 10, PR 10d) : plus d\'état « archivée » ni de phrase « sors-la des archives » : le bouton, même avec une date d\'archivage d\'avant', async () => {
    expect(offreRouverture({ statut: 'acceptee', archivee_le: '2026-11-10T08:00:00Z' })).toBe('bouton')
    expect(offreRouverture({ statut: 'refusee', archivee_le: '2026-11-10T08:00:00Z' })).toBe('bouton')
    const decision = await import('../js/modules/achatsfactures/decision.js')
    expect('PHRASE_ARCHIVEE' in decision).toBe(false)
    expect('PHRASE_LIAISON_ARCHIVEE' in decision).toBe(false)
    const examiner = readFileSync(new URL('../js/modules/achatsfactures/examiner.js', import.meta.url), 'utf8')
    for (const mot of ['ecritArchivage', 'actionArchivage', 'textesArchivage', 'Désarchiver', '\'Archiver\'', '.archiver(', '.desarchiver(', 'des archives']) expect(examiner.includes(mot)).toBe(false)
  })
})

describe('motif de réouverture : 3 à 500 caractères', () => {
  test('refuse vide, espaces, trop court, trop long, avec une phrase française', () => {
    for (const m of ['', '   ', 'ab', '  a ', 'x'.repeat(501)]) expect(() => motifRouverture(m)).toThrow(MESSAGE_MOTIF)
    expect(MESSAGE_MOTIF).toMatch(/3 à 500/)
  })
  test('accepte les bornes et rogne', () => {
    expect(motifRouverture('abc')).toBe('abc')
    expect(motifRouverture('x'.repeat(500))).toHaveLength(500)
    expect(motifRouverture('  Mauvais chantier ')).toBe('Mauvais chantier')
  })
})

describe('appel du webhook « actions métier » (couche des actions de l’OS, faux réseau)', () => {
  const H = ['https', '://n8n-essai.invalid/actions'].join('')
  const monter = (statut, corps) => {
    const appels = []
    const fetchImpl = async (url, init) => { appels.push({ url, init }); return { ok: statut < 300, status: statut, json: async () => corps } }
    const a = creerActions({ lireConnexion: () => ({ webhooks: { actions: H } }), demanderTicket: async () => 'ticket-1', fetchImpl })
    // Même appel que js/modules/achatsfactures/donnees-examiner.js : appelerActionMetier('rouvrir', corpsRouverture(id, motif)).
    return { appels, rouvrir: async (id, motif) => a.appelerActionMetier('rouvrir', corpsRouverture(id, motif)) }
  }
  test('corps exact : { action, facture_id, motif }, aucune identité', async () => {
    const m = monter(200, { ok: true, facture_id: ID })
    await m.rouvrir(ID, '  Mauvais chantier ')
    expect(JSON.parse(m.appels[0].init.body)).toEqual({ action: 'rouvrir', facture_id: ID, motif: 'Mauvais chantier' })
    expect(corpsRouverture(ID, 'abc')).toEqual({ facture_id: ID, motif: 'abc' })
  })
  test('motif invalide : rien n’est envoyé', async () => {
    const m = monter(200, { ok: true })
    await assert.rejects(m.rouvrir(ID, 'ab'), { message: MESSAGE_MOTIF })
    expect(m.appels).toHaveLength(0)
  })
  test('refus du serveur : phrase française du serveur, code gardé', async () => {
    const m = monter(409, { ok: false, code: 'facture_deja_ouverte', erreur: 'Cette facture est déjà à valider.' })
    await assert.rejects(m.rouvrir(ID, 'Motif valable'), (e) => e.code === 'facture_deja_ouverte' && /à valider/.test(e.message))
  })
  test('erreur 500 : phrase générique, rien de technique', () => {
    expect(messageServeur(500, { erreur: 'détail technique' })).toMatch(/erreur est survenue/)
  })
})

// A32 (29/11/2026) : changer le chantier d'une facture déjà reliée, sans la rouvrir.
describe('A32 changer de chantier', () => {
  test('A32-1 le bouton est proposé sur une facture acceptée reliée ; grisé chez Supabase ; jamais sinon', () => {
    expect(offreChangementChantier({ statut: 'acceptee', chantier_id: 'c1', archivee_le: null })).toBe('bouton')
    expect(offreChangementChantier({ statut: 'acceptee', chantier_id: 'c1' }, { supabase: true })).toBe('grise')
    expect(offreChangementChantier({ statut: 'acceptee', chantier_id: null })).toBe('aucune')
    expect(offreChangementChantier({ statut: 'acceptee', chantier_id: 'c1', archivee_le: '2026-11-01T10:00:00Z' })).toBe('bouton') // C12 (spec 10, PR 10d) : plus d'état « archivée »
    expect(offreChangementChantier({ statut: 'refusee', chantier_id: 'c1' })).toBe('aucune')
    expect(offreChangementChantier({ statut: 'a_valider', chantier_id: 'c1' })).toBe('aucune')
    // La raison du bouton grisé ne parle jamais du bouton « Annuler » (règle de Jérôme du 29/11/2026).
    for (const t of [RAISON_CHANGEMENT_SUPABASE, PHRASE_MEME_CHANTIER, MESSAGE_CHANTIER_CHANGE]) assert.ok(!/annuler/i.test(t), t)
  })

  test('A32-2 corps de l’action : la facture et le NOUVEAU chantier seulement (jamais l’identité) ; nouveau chantier obligatoire et différent', () => {
    assert.deepEqual(corpsChangementChantier('f1', 'c1', 'c2'), { facture_id: 'f1', ancien_chantier_id: 'c1', chantier_id: 'c2' }) // A66 : l'ancien chantier affiché est envoyé
    assert.throws(() => corpsChangementChantier('f1', null, 'c2'), /Relis la facture/) // A66 : jamais sans l'ancien chantier
    assert.throws(() => corpsChangementChantier('f1', 'c1', null), /Choisis le nouveau chantier/)
    assert.throws(() => corpsChangementChantier('f1', 'c1', 'c1'), (e) => e.message === PHRASE_MEME_CHANTIER)
    // Un refus qui dit que la facture a changé : la fenêtre se ferme et la facture est relue.
    for (const c of ['facture_sans_chantier', 'liaison_facture_non_acceptee', 'facture_introuvable', 'chantier_a_change']) assert.ok(CODES_CHANGEMENT_PERIME.has(c), c)
    assert.ok(!CODES_CHANGEMENT_PERIME.has('meme_chantier'))
  })
})
