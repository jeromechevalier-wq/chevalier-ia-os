// Lecture des factures : l'en-tête du fournisseur est parfois une IMAGE. Un PDF texte sans SIRET ni SIREN du fournisseur (et avec une image) est relu par le modèle qui lit les images,
// pour l'identité du fournisseur SEULEMENT. Aucun appel réseau : faux client IA, PDF inventés, valeurs inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { creerServiceLecture, DELAIS_IA_ECRAN, ANNUAIRE_ECRAN } from '../functions/src/base/lecture-courrier.js';
import { lireFacture, CONSIGNE_IDENTITE, MODELE_SECOURS_FACTURES } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf, DELAI_LECTURE_PDF_MS } from '../functions/src/base/lecture-factures/pdf.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const SIRET_FOURNISSEUR = '55210055400013';   // clé juste, inventé
const ESPACE = { siren: '123456782', siret: '12345678200010', noms: ['Atelier Fictif'] };
const TEXTE = 'Facture exemple '.repeat(5);
/** Faux client : un tableau de réponses (objet = JSON, Error = échec, fonction = appel libre). `vus` garde chaque appel. */
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => {
    const r = reponses[vus.push(d) - 1];
    assert.ok(r !== undefined, 'appel IA de trop');
    if (r instanceof Error) throw r;
    return { texte: r === 'texte' ? 'pas du json' : JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele };
  } };
};
const lire = (client, { image = true, espace = ESPACE } = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: TEXTE, image }) }, client, espace });
const identite = (fournisseur) => ({ fournisseur });

const lireParLaRoutine = async (client, chercherEntreprise, journal) => {
  const ecrits = [];
  const cx = { interroger: async (sql, v) => {
    if (/pg_try_advisory/.test(sql)) return { rows: [{ pris: true }] };
    if (/as lue/.test(sql)) return { rows: [{ lue: false }] };
    if (/statut_de_facture\(\$1\)/.test(sql)) return { rows: [{ statut: 'a_valider' }] };
    if (/insert into public\.factures_scans/.test(sql)) ecrits.push(v);
    return { rows: [] };
  }, liberer() {} };
  const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: Buffer.from(pdf({ texte: TEXTE, image: true })) }) }, lireSecret: async () => 'x', chercherEntreprise, ...(journal ? { journal } : {}) });
  const r = await s.traiter({ espace: 'esp-a', bucket: 'b' }, { id: 's1', facture_id: 'f1', fichier_path: 'courrier/x', piece_jointe: 'x' }, client, 'planifie');
  return { r, extraction: JSON.parse(ecrits.at(-1)[11]) };
};

describe('1. Détecter l\'image sans rien payer', () => {
  test('1.1 le lecteur de PDF dit si la première page porte une image', async () => {
    assert.equal((await lirePdf(pdf({ texte: TEXTE }))).images, false);
    assert.equal((await lirePdf(pdf({ texte: TEXTE, image: true }))).images, true);
  });
  test('1.2 sans image : AUCUN appel de plus, même sans SIRET', async () => {
    const c = faux({ ...BASE });
    const lu = await lire(c, { image: false });
    assert.deepEqual([lu.ok, c.vus.length, lu.scan.extraction.fournisseur.siret], [true, 1, null]);
  });
});

describe('2. Le second regard complète l\'identité du fournisseur', () => {
  test('2.1 SIRET trouvé dans l\'image : gardé, SIREN déduit, montants et lignes du texte inchangés, coût compté', async () => {
    const c = faux({ ...BASE }, identite({ nom: 'FOURNISSEUR EXEMPLE SAS', siret: SIRET_FOURNISSEUR, siren: null, adresse: '1 rue du Dépôt 00000 Ville' }));
    const lu = await lire(c);
    assert.equal(c.vus.length, 2);
    assert.equal(c.vus[1].modele, MODELE_SECOURS_FACTURES);
    assert.deepEqual(c.vus[1].moteurPdf, 'native');
    assert.equal(c.vus[1].messages[0].content[0].text.startsWith(CONSIGNE_IDENTITE), true);
    const x = lu.scan.extraction;
    assert.deepEqual(x.fournisseur, { nom: 'Fournisseur Exemple', siret: SIRET_FOURNISSEUR, siren: SIRET_FOURNISSEUR.slice(0, 9), adresse: '1 rue du Dépôt 00000 Ville' }, 'le nom déjà lu n\'est pas remplacé');
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_ttc, lu.lignes.length], ['A1', '2026-11-15', 100, 120, 1]);
    assert.deepEqual(lu.appels.map((a) => a.etape), ['lecture', 'identite_secours']);
    assert.equal(lu.appels[1].cout_eur > 0, true, 'le coût du second appel est compté comme les autres');
    assert.ok(lu.avertissements.includes('identite_completee_par_image'));
    assert.equal(lu.secours, false);
  });
  test('2.2 l\'adresse absente du texte est prise dans l\'image, celle du texte n\'est jamais remplacée', async () => {
    const sans = await lire(faux({ ...BASE }, identite({ siret: SIRET_FOURNISSEUR, adresse: '2 rue de l\'Entrepôt 00000 Ville' })));
    assert.equal(sans.scan.extraction.fournisseur.adresse, '2 rue de l\'Entrepôt 00000 Ville');
    const avec = await lire(faux({ ...BASE, adresse_fournisseur: '1 rue du Texte' }, identite({ siret: SIRET_FOURNISSEUR, adresse: '2 rue de l\'Image' })));
    assert.equal(avec.scan.extraction.fournisseur.adresse, '1 rue du Texte');
  });
  test('2.3 SIREN seul (9 chiffres, clé juste) : gardé sans SIRET', async () => {
    const lu = await lire(faux({ ...BASE }, identite({ siren: '552 100 554' })));
    assert.deepEqual([lu.scan.extraction.fournisseur.siret, lu.scan.extraction.fournisseur.siren], [null, '552100554']);
  });
  test('2.4 le texte a déjà un SIRET (ou un SIREN) : pas de second appel', async () => {
    for (const lu of [{ ...BASE, siret: SIRET_FOURNISSEUR }]) {
      const c = faux(lu);
      assert.equal((await lire(c)).scan.extraction.fournisseur.siret, SIRET_FOURNISSEUR);
      assert.equal(c.vus.length, 1);
    }
  });
});

describe('3. Les garde-fous de mettreEnForme', () => {
  test('3.1 clé de contrôle fausse : rien n\'est gardé', async () => {
    const lu = await lire(faux({ ...BASE }, identite({ siret: '55210055400014', siren: '552100555' })));
    assert.deepEqual([lu.scan.extraction.fournisseur.siret, lu.scan.extraction.fournisseur.siren], [null, null]);
    assert.ok(!lu.avertissements.includes('identite_completee_par_image'));
  });
  test('3.2 le numéro du client (espace ou destinataire lu) n\'est jamais gardé, ni en SIRET ni en SIREN', async () => {
    const espace = await lire(faux({ ...BASE }, identite({ siret: ESPACE.siret })));
    assert.deepEqual([espace.scan.extraction.fournisseur.siret, espace.scan.extraction.fournisseur.siren], [null, null]);
    const sirenEspace = await lire(faux({ ...BASE }, identite({ siren: '123456782' })));
    assert.equal(sirenEspace.scan.extraction.fournisseur.siren, null);
    const dest = await lire(faux({ ...BASE, destinataire: { nom: 'Client Lu', siret: SIRET_FOURNISSEUR } }, identite({ siret: SIRET_FOURNISSEUR })), { espace: null });
    assert.equal(dest.scan.extraction.fournisseur.siret, null);
  });
  test('3.3 nom du client lu dans l\'image : TOUTE la réponse est ignorée', async () => {
    const lu = await lire(faux({ ...BASE }, identite({ nom: 'Atelier Fictif', siret: SIRET_FOURNISSEUR, adresse: '3 rue du Client' })));
    assert.deepEqual(lu.scan.extraction.fournisseur, { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null });
    assert.ok(!lu.avertissements.includes('identite_completee_par_image'));
  });
  test('3.5 noms du texte et de l\'image différents (affactureur, transporteur, certificateur) : ni numéro ni adresse', async () => {
    const lu = await lire(faux({ ...BASE }, identite({ nom: 'Affactureur Inventé', siret: SIRET_FOURNISSEUR, adresse: '4 rue du Logo' })));
    assert.deepEqual(lu.scan.extraction.fournisseur, { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null });
    assert.ok(!lu.avertissements.includes('identite_completee_par_image'));
  });
  test('3.6 aucun SIREN du client connu : la concordance des noms est exigée', async () => {
    for (const [base, nom, attendu] of [[BASE, null, null], [BASE, 'Fournisseur Exemple', SIRET_FOURNISSEUR]]) {
      const lu = await lire(faux({ ...base }, identite({ nom, siret: SIRET_FOURNISSEUR })), { espace: null });
      assert.equal(lu.scan.extraction.fournisseur.siret, attendu);
    }
  });
  test('3.4 la consigne rappelle le client lu et ne demande ni montant ni ligne', async () => {
    const c = faux({ ...BASE, destinataire: { nom: 'Client Lu' } }, identite({}));
    await lire(c);
    const t = c.vus[1].messages[0].content[0].text;
    assert.match(t, /Client Lu/);
    assert.doesNotMatch(t, /total_ht|lignes/);
  });
});

describe('4. Un échec du second appel ne fait pas rater la lecture', () => {
  const echecs = {
    'réseau': new Error('panne'),
    'refus 402 (crédit)': Object.assign(new Error('crédit'), { statut: 402 }),
    'délai': Object.assign(new Error('délai'), { name: 'TimeoutError' }),
    'réponse illisible': null,
  };
  for (const [nom, e] of Object.entries(echecs)) {
    test(`4.${Object.keys(echecs).indexOf(nom) + 1} ${nom} : la lecture du texte est rendue telle quelle`, async () => {
      const c = e === null ? { vus: [], completer: async function f(d) { this.vus.push(d); return { texte: this.vus.length === 1 ? JSON.stringify(BASE) : 'pas du json', cout_dollars: 0, id: 'g', modele: d.modele }; } } : faux({ ...BASE }, e);
      const lu = await lire(c);
      assert.deepEqual([lu.ok, c.vus.length, lu.scan.numero, lu.lignes.length, lu.scan.extraction.fournisseur.siret], [true, 2, 'A1', 1, null]);
    });
  }
  test('4.5 un appel coupé par le délai a quand même sa ligne de coût (coût inconnu)', async () => {
    const lu = await lire(faux({ ...BASE }, Object.assign(new Error('délai'), { name: 'TimeoutError' })));
    assert.deepEqual(lu.appels.map((a) => a.etape), ['lecture', 'identite_secours']);
    assert.deepEqual([lu.appels[0].cout_eur > 0, lu.appels[1].cout_eur], [true, null]);
  });
});

describe('7. Coût, délai et journal du second appel', () => {
  test('7.1 le coût du premier appel est noté AVANT le second', async () => {
    const suite = [];
    const c = faux({ ...BASE }, identite({}));
    const client = { completer: (d) => { suite.push('appel'); return c.completer(d); } };
    await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: TEXTE, image: true }) }, client, espace: ESPACE, noterAppels: async (a) => { suite.push(`note:${a.map((x) => x.etape)}`); } });
    assert.deepEqual(suite, ['appel', 'note:lecture', 'appel']);
  });
  test('7.2 à l\'écran, le second appel a un délai court : la somme reste loin des 120 s', async () => {
    const c = faux({ ...BASE }, identite({}));
    await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: TEXTE, image: true }) }, client: c, espace: ESPACE, delais: DELAIS_IA_ECRAN });
    assert.equal(c.vus[1].delaiMs, DELAIS_IA_ECRAN.identite);
    const d = DELAIS_IA_ECRAN;
    assert.ok(d.controle + DELAI_LECTURE_PDF_MS + d.principal + d.identite + ANNUAIRE_ECRAN.delaiMs <= 90_000);
  });
  test('7.3 un échec du second appel est signalé par un code seul, sans rien de la facture', async () => {
    for (const [reponse, code] of [[Object.assign(new Error('Fournisseur Exemple'), { statut: 429 }), 'identite_echec_429'], [new Error('panne'), 'identite_echec_appel'], ['texte', 'identite_echec_reponse']]) {
      const codes = [];
      await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: TEXTE, image: true }) }, client: faux({ ...BASE }, reponse), espace: ESPACE, signaler: (x) => codes.push(x) });
      assert.deepEqual(codes, [code]);
    }
  });
  test('7.4 la routine écrit ce code au journal', async () => {
    const lignes = [];
    await lireParLaRoutine(faux({ ...BASE }, new Error('panne')), async () => assert.fail('annuaire'), (e) => lignes.push(e));
    assert.ok(lignes.some((e) => e.code === 'identite_echec_appel' && e.statut === 'erreur'));
  });
});

describe('5. Pas de doublon avec le secours', () => {
  test('5.1 si le secours a déjà lu le fichier (le principal a échoué), pas de troisième appel', async () => {
    const c = faux({ ...BASE, numero: null }, { ...BASE });
    const lu = await lire(c);
    assert.deepEqual([lu.secours, c.vus.length], [true, 2]);
  });
  test('5.2 un PDF scanné est lu par le secours seul : pas d\'appel d\'identité', async () => {
    const c = faux({ ...BASE });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '', image: true }) }, client: c, espace: ESPACE });
    assert.deepEqual([lu.ok, c.vus.length], [true, 1]);
  });
});

describe('6. L\'annuaire officiel reçoit le numéro retrouvé', () => {
  test('6.1 le SIRET lu dans l\'image est celui que l\'annuaire reçoit, et le résultat est rangé', async () => {
    const vus = [];
    const c = faux({ ...BASE }, identite({ nom: 'Fournisseur Exemple', siret: SIRET_FOURNISSEUR }));
    const { r, extraction } = await lireParLaRoutine(c, async (n) => { vus.push(n); return { disponible: true, trouve: true, actif: true, nom: 'MATERIAUX EXEMPLE' }; });
    assert.deepEqual([r.resultat, vus, c.vus.length], ['lue', [SIRET_FOURNISSEUR], 2]);
    assert.deepEqual(extraction.annuaire, { interroge: true, disponible: true, trouve: true, actif: true, denomination: 'MATERIAUX EXEMPLE' });
  });
  test('6.2 sans numéro retrouvé : l\'annuaire n\'est pas interrogé', async () => {
    const { extraction } = await lireParLaRoutine(faux({ ...BASE }, identite({})), async () => assert.fail('annuaire'));
    assert.equal(extraction.annuaire, undefined);
  });
});
