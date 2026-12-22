// Banc d'essai de la lecture des factures (outils/banc-lecture-factures.mjs) : aucun appel réseau, PDF et valeurs INVENTÉS.
// Prouve : (1) le cas déclencheur (nom du client pris pour le fournisseur, SIRET du vendeur, IBAN / bons de livraison / remise non lus, destinataire muet) est signalé dans FAILLES POSSIBLES ;
// (2) le banc n'écrit nulle part et ne lit aucune clé hors de la variable d'environnement ; (3) le banc et la production appellent la MÊME fonction d'entrée du moteur.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pdf } from './_pdf-essai.js';
import * as banc from '../outils/banc-lecture-factures.mjs';
import { lireFacture, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';
import { creerServiceLecture } from '../functions/src/base/lecture-courrier.js';
import { controlerFacture } from '../js/modules/achatsfactures/controles.js';

const ESPACE = { noms: ['Atelier Fictif'], siren: '123456782', siret: '12345678200010' };
const IBAN = 'FR76 3000 6000 0112 3456 7890 189';
const OCTETS = pdf({ image: true, rangees: [[
  'ATELIER FICTIF | FACTURE N° F2026-001 | Date : 12/11/2026', 'SIRET 12345678200010', 'Vendeur SIRET 55210055400013 | RCS Exemple',
  'Tube cuivre | 10 | 10,00 | 100,00', 'Bon de livraison N° BL123456', 'Remise 30 %', 'Total HT | 100,00', 'Total TVA | 20,00', 'Total TTC | 120,00', `IBAN ${IBAN}`]] });
// (Le bon est cité APRÈS la ligne : aucun bloc ne la porte, donc le bon reste non lu ; un bon cité en tête de bloc est lu par le code, voir lecture-factures-remise-bl.test.js.)
// Le cas déclencheur : l'IA lit le nom du CLIENT comme fournisseur, avec le SIRET du vendeur ; ni destinataire, ni IBAN, ni remise.
const REPONSE_DECLENCHEUR = { fournisseur: 'Atelier Fictif', siret: '55210055400013', numero: 'F2026-001', date: '2026-11-12', iban: null, total_ht: 100, total_tva: 20, total_ttc: 120,
  destinataire: null, lignes: [{ designation: 'Tube cuivre', reference: null, quantite: 10, unite: null, prix_unitaire_ht: 10, total_ht: 100 }] };
const codes = (r) => r.failles.map((f) => f.code);
const dossierVide = () => mkdtempSync(join(tmpdir(), 'banc-'));

describe('banc d\'essai de la lecture des factures', () => {
  test('1. cas déclencheur : la section FAILLES POSSIBLES le signale', async () => {
    const r = await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client: banc.clientRejoue([REPONSE_DECLENCHEUR, REPONSE_DECLENCHEUR]) });
    const c = codes(r);
    for (const attendu of ['fournisseur_nom_du_client', 'destinataire_vide', 'iban_non_lu', 'bl_non_lus', 'remise_non_lue']) assert.ok(c.includes(attendu), `faille manquante : ${attendu} (vues : ${c})`);
    // Contrôles 1 (22/12/2026) : le destinataire non lu allume désormais un point orange « obligatoire » : le contrôle n'est plus muet, la faille ne doit plus être signalée.
    assert.ok(!c.includes('controle_destinataire_muet'), `le contrôle « Destinataire » n'est plus muet (vues : ${c})`);
    assert.equal(r.failles.find((f) => f.code === 'fournisseur_nom_du_client').gravite, 'grave');
    assert.equal(r.lecture.scan.extraction.fournisseur_ecarte.nom, 'Atelier Fictif');
    const texte = banc.rendreTexte(r);
    assert.match(texte, /FAILLES POSSIBLES/); assert.match(texte, /GRAVE/); assert.match(texte, /bon de livraison/);
    assert.ok(r.ia.nombre_appels >= 1 && r.ia.appels[0].reponse_brute.includes('Atelier Fictif'));
  });
  test('2. une lecture juste ne lève aucune faille grave', async () => {
    const bonne = { ...REPONSE_DECLENCHEUR, fournisseur: 'Tubes Exemple', iban: IBAN, destinataire: { nom: 'Atelier Fictif', siren: '123456782' },
      lignes: [{ designation: 'Tube cuivre BL123456', quantite: 10, prix_unitaire_ht: 7, total_ht: 70 }, { designation: 'Remise 30 %', total_ht: -0, quantite: null }, { designation: 'Autre', quantite: 1, prix_unitaire_ht: 30, total_ht: 30 }] };
    const r = await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client: banc.clientRejoue([bonne, bonne]) });
    assert.deepEqual(r.failles.filter((f) => f.gravite === 'grave').map((f) => f.code), []);
  });
  test('3. --sans-ia : aucun appel, le texte est observé', async () => {
    const r = await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client: null, sansIa: true });
    assert.equal(r.ia.nombre_appels, 0);
    assert.deepEqual(r.observations_texte.bons_de_livraison, ['BL123456']);
    assert.deepEqual(r.observations_texte.remises_pct, [30]);
    assert.equal(r.observations_texte.ibans.length, 1);
    assert.ok(codes(r).includes('lecture_non_faite'));
  });
  test('4. sans clé et sans --sans-ia : message clair, code 2, aucun appel', async () => {
    const dossier = dossierVide(); writeFileSync(join(dossier, 'a.pdf'), OCTETS);
    const sorties = []; let appels = 0;
    const code = await banc.main([join(dossier, 'a.pdf')], { env: {}, fetchImpl: async () => { appels++; throw new Error('réseau'); }, sortie: (t) => sorties.push(t), erreur: (t) => sorties.push(t) });
    assert.equal(code, 2); assert.equal(appels, 0);
    assert.match(sorties.join('\n'), /OPENROUTER_API_KEY/); assert.match(sorties.join('\n'), /--sans-ia/);
  });
  test('5. la clé n\'est jamais affichée, et le banc n\'écrit aucun fichier', async () => {
    const dossier = dossierVide(); writeFileSync(join(dossier, 'a.pdf'), OCTETS); writeFileSync(join(dossier, 'b.pdf'), OCTETS);
    const avant = readdirSync(dossier).sort(); const CLE = 'sk-or-v1-CLE-FAUSSE-POUR-LE-TEST';
    const vus = [];
    const fetchImpl = async (url, opts) => { vus.push(opts.headers.Authorization); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(REPONSE_DECLENCHEUR) } }], usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.01 }, model: 'm' }) }; };
    for (const options of [[], ['--json']]) {
      const sorties = [];
      const code = await banc.main([dossier, '--espace-nom', 'Atelier Fictif', '--espace-siren', '123456782', ...options], { env: { OPENROUTER_API_KEY: CLE }, fetchImpl, sortie: (t) => sorties.push(t), erreur: (t) => sorties.push(t) });
      assert.equal(code, 0);
      assert.ok(!sorties.join('\n').includes(CLE), 'la clé ne doit jamais apparaître dans la sortie');
      if (!options.length) assert.match(sorties.join('\n'), /RÉCAPITULATIF/);
    }
    assert.ok(vus.length > 0 && vus.every((v) => v === `Bearer ${CLE}`));
    assert.deepEqual(readdirSync(dossier).sort(), avant);
  });
  test('6. le code du banc : aucune écriture, aucune lecture de clé hors de la variable d\'environnement', () => {
    const src = readFileSync(new URL('../outils/banc-lecture-factures.mjs', import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.doesNotMatch(src, /writeFile|appendFile|createWriteStream|mkdir|unlink|rmSync|copyFile|rename\(|process\.stdout\.write\(.*JSON/);
    assert.doesNotMatch(src, /firebase|firestore|pg['"]|Pool\(|Storage\(|gcloud|dotenv|\.env['"`]/i);
    const lectures = [...src.matchAll(/readFileSync\(([^)]*)\)/g)].map((m) => m[1]);
    assert.ok(lectures.every((l) => /chemin|rejoue/.test(l)), `lecture de fichier inattendue : ${lectures}`);
    const lecturesCle = [...src.matchAll(/(\S+)\.OPENROUTER_API_KEY/g)].map((m) => m[1]);
    assert.ok(lecturesCle.length >= 1 && lecturesCle.every((x) => /env$/.test(x)), `la clé est lue ailleurs que dans une variable d'environnement : ${lecturesCle}`);
  });
  test('7. même code que le logiciel : le banc et la production appellent la même fonction d\'entrée', () => {
    assert.strictEqual(banc.POINT_ENTREE_LECTURE, lireFacture);
    const prod = readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8');
    assert.match(prod, /import \{[^}]*\blireFacture\b[^}]*\} from '\.\/lecture-factures\/moteur\.js'/);
    assert.match(prod, /await lireFacture\(/);
    const bancSrc = readFileSync(new URL('../outils/banc-lecture-factures.mjs', import.meta.url), 'utf8');
    assert.match(bancSrc, /import \{[^}]*\blireFacture\b[^}]*\} from '\.\.\/functions\/src\/base\/lecture-factures\/moteur\.js'/);
    assert.match(bancSrc, /import \{[^}]*\bcontrolerFacture\b[^}]*\} from '\.\.\/js\/modules\/achatsfactures\/controles\.js'/);
    const ecran = readdirSync(new URL('../js/modules/achatsfactures/', import.meta.url)).filter((n) => n.endsWith('.js') && n !== 'controles.js')
      .map((n) => readFileSync(new URL(`../js/modules/achatsfactures/${n}`, import.meta.url), 'utf8')).join('\n');
    assert.match(ecran, /controlerFacture/); assert.match(ecran, /from '\.\/controles\.js'/);
    assert.equal(typeof controlerFacture, 'function');
  });
  test('8. arguments : option inconnue, valeur manquante, plusieurs noms d\'espace', () => {
    assert.match(banc.lireArguments(['--zut']).erreur, /inconnue/);
    assert.match(banc.lireArguments(['a.pdf', '--espace-siren']).erreur, /attend une valeur/);
    assert.deepEqual(banc.lireArguments(['a.pdf', '--espace-nom', 'A', '--espace-nom', 'B']).espace.noms, ['A', 'B']);
    assert.equal(banc.lireArguments(['a.pdf']).espace, null);
  });
  test('9. une clé à plusieurs lignes n\'apparaît dans aucune sortie (message d\'erreur, écran, --json)', async () => {
    const dossier = dossierVide(); writeFileSync(join(dossier, 'a.pdf'), OCTETS);
    const CLE = 'sk-or-LIGNE-UN-SECRETE\nLIGNE-DEUX-SECRETE';
    const fetchImpl = async () => { throw new Error(`échec avec ${CLE} dedans`); };
    for (const options of [[], ['--json']]) {
      const sorties = [];
      await banc.main([join(dossier, 'a.pdf'), ...options], { env: { OPENROUTER_API_KEY: CLE }, fetchImpl, sortie: (x) => sorties.push(x), erreur: (x) => sorties.push(x) });
      const tout = sorties.join('\n');
      assert.ok(!tout.includes('LIGNE-UN-SECRETE') && !tout.includes('LIGNE-DEUX-SECRETE'), 'une ligne de la clé est apparue');
      assert.ok(tout.includes('***'));
    }
  });
  test('10. détections : IBAN suivi de BIC, TVA n\'est pas une remise, date après « B.L. » n\'est pas un bon', () => {
    const o = banc.observerTexte(`IBAN ${IBAN} BIC AGRIFRPP\nTVA 20 %\nRemise TVA 20 %\nB.L. 12/11/2026\nBon de livraison N° BL998877\nRemise 15,5 %`);
    assert.equal(o.ibans.length, 1);
    assert.deepEqual(o.remises_pct, [15.5]);
    assert.deepEqual(o.bons_de_livraison, ['BL998877']);
  });
  test('11. l\'étape d\'un appel est rapprochée par identifiant, le coût vient de conversion.js', async () => {
    const bonne = { ...REPONSE_DECLENCHEUR, fournisseur: 'Tubes Exemple', iban: IBAN, destinataire: { nom: 'Atelier Fictif', siren: '123456782' } };
    const client = { n: 0, async completer(d) { if (this.n++ === 0) throw Object.assign(new Error('panne'), { statut: 500 }); return { texte: JSON.stringify(bonne), cout_dollars: 0.5, jetons_entree: 1, jetons_sortie: 1, id: 'g-secours', modele: d.modele, duree_ms: 1 }; } };
    const r = await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client });
    assert.equal(r.ia.nombre_appels, 2);
    assert.equal(r.ia.appels[0].etape, null); assert.equal(r.ia.appels[0].erreur, 'panne');
    assert.equal(r.ia.appels[1].etape, 'lecture_secours');
    assert.equal(r.ia.cout_eur, 0.45);
    assert.match(banc.rendreTexte(r), /environ 0,4500 €/);
    const faible = await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client: { async completer(d) { return { texte: JSON.stringify(bonne), cout_dollars: 0.00000001, id: 'x', modele: d.modele }; } } });
    assert.doesNotMatch(banc.rendreTexte(faible), /0,0000 €/);
  });
  test('12. la production (service de lecture du Courrier) envoie au client IA la consigne du moteur que le banc rejoue', async () => {
    const ecrits = []; const vus = [];
    const client = { async completer(d) { vus.push(d.messages[0].content[0].text); return { texte: JSON.stringify(REPONSE_DECLENCHEUR), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `p${vus.length}`, modele: d.modele }; } };
    const cx = { interroger: async (sql, v) => {
      if (/pg_try_advisory/.test(sql)) return { rows: [{ pris: true }] };
      if (/as lue/.test(sql)) return { rows: [{ lue: false }] };
      if (/statut_de_facture\(\$1\)/.test(sql)) return { rows: [{ statut: 'a_valider' }] };
      if (/insert into public\.factures_scans/.test(sql)) ecrits.push(v);
      return { rows: [] };
    }, liberer() {} };
    const service = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: Buffer.from(OCTETS) }) }, lireSecret: async () => 'x', chercherEntreprise: async () => ({ disponible: false }) });
    await service.traiter({ espace: 'esp-a', bucket: 'b' }, { id: 's1', facture_id: 'f1', fichier_path: 'courrier/x', piece_jointe: 'x' }, client, 'planifie');
    const banque = []; await banc.essayerFacture({ nom: 'f.pdf', octets: OCTETS, espace: ESPACE, client: { async completer(d) { banque.push(d.messages[0].content[0].text); return { texte: JSON.stringify(REPONSE_DECLENCHEUR), id: 'b', modele: d.modele }; } } });
    assert.ok(vus.length >= 1 && banque.length >= 1);
    assert.equal(vus[0], CONSIGNE_LECTURE); assert.equal(banque[0], vus[0]);
  });
});
