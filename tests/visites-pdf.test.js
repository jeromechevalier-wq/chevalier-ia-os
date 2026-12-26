// Module « Visites », PR B : le PDF du compte rendu (service réel de la base avec un faux PostgreSQL, faux stockage, faux Chromium). Un test nommé par le numéro du critère. Données inventées.
// Le rendu par un vrai Chromium n'est pas joué ici (voir la PR). Ce que la base garantit (élément retiré, visite archivée) est prouvé par outils/base/tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { creerVisitesBase, creerVisitesOuvertes, SQL_VISITES, ACTION_PDF, ACTIONS_VISITES } from '../functions/src/base/visites-base.js';
import { creerVisitesPdf, creerLecteurEnteteVisites, reduirePhoto, cheminPdfVisite, PDF_PHOTOS_MAX, COTE_PHOTO_PDF } from '../functions/src/base/visites-pdf.js';
import { compteRenduHtml, nomFichierCompteRendu, blocsDuCompteRendu, piedDuCompteRendu } from '../functions/src/base/visites-pdf-document.js';
import { viderCacheConfigurationMaison } from '../functions/src/coeur/config.js';
import { convertirHtmlEnPdf } from '../functions/src/devis/chromium.js';
import { creerAppelVisitesBase } from '../functions/src/visitesbase-appel.js';
import { jetonLienValide, DOSSIERS_SERVIS_PAR_LIEN } from '../functions/src/base/porte-base.js';
import { cheminObjet } from '../functions/src/base/porte-requetes.js';
import { blocsDe } from '../js/modules/visites/logique.js';

const V = '11111111-1111-4111-8111-111111111111';
const ECRAN = { voie: 'navigateur', email: 'alice@exemple.test', mentions: { role: 'authenticated', espace_base: 'essai' } };
const CLE = 'c'.repeat(32);
const VISITE = { visite_id: V, jour: '2026-12-25', numero: 2, faite_par: 'alice@exemple.test', client_genre: 'organisation', client_id: V, client_nom: 'Société Exemple', adresse: '12 rue des Lilas' };
const ELEMENTS = [
  { element_id: 'p1', genre: 'photo', texte: null, chemin: 'visites/essai/v/p1.jpg' },
  { element_id: 't1', genre: 'texte', texte: 'Mur <humide>\nà traiter.', chemin: null },
  { element_id: 'p2', genre: 'photo', texte: null, chemin: 'visites/essai/v/p2.jpg' },
];
const code = (c) => (e) => e.code === c;

function monter({ elements = ELEMENTS, client = { adresse: '3 rue du Test', code_postal: '75000', ville: 'Paris' }, visite = VISITE, moduleAllume = async () => true, photo = () => ({ contenu: Buffer.from('jpeg') }), convertir = null, reduire = async (c) => c } = {}) {
  const touche = []; const ecrits = []; const lus = []; const htmls = []; const journal = [];
  const service = creerVisitesBase({
    lireConfiguration: async () => { touche.push('configuration'); return { espace: 'essai', bucket: 'reserve-essai', cle_liens: CLE }; },
    ouvrirConnexion: async () => ({
      interroger: async (sql) => {
        touche.push(sql);
        if (sql === SQL_VISITES.visite) return { rows: visite ? [visite] : [] };
        if (sql === SQL_VISITES.elements_pdf) return { rows: elements };
        if (sql === SQL_VISITES.adresse_organisation) return { rows: client ? [client] : [] };
        return { rows: [] };
      },
      liberer: () => {},
    }),
    moduleAllume, actions: [ACTION_PDF],
  });
  const pdf = creerVisitesPdf({
    service,
    lireConfiguration: async () => ({ espace: 'essai', bucket: 'reserve-essai', cle_liens: CLE }),
    lireConnexion: async () => ({ adresseBase: 'https://base.exemple.test' }),
    stockage: {
      lire: async (b, n) => { lus.push(n); return photo(n); },
      ecrire: async (bucket, nom, contenu, options) => { ecrits.push({ bucket, nom, contenu, options }); },
    },
    lireEntete: async () => ({ emetteur: { nom: 'Entreprise Exemple', adresse: ['1 rue de l’Essai'], logo: null }, faitePar: 'Alice' }),
    convertir: convertir ?? (async (html, options) => { htmls.push({ html, options }); return { pdf: Buffer.from('%PDF-essai') }; }),
    reduire, journal: (e) => journal.push(e), maintenant: () => 1_000_000_000_000,
  });
  return { pdf, service, touche, ecrits, lus, htmls, journal, faire: (appelant = ECRAN, demande = { visite_id: V }) => pdf.executer(appelant, demande) };
}

test('VB-14 le PDF est rangé sous la visite et rendu par un lien signé court, jamais dans la réponse', async () => {
  const m = monter();
  const r = await m.faire();
  assert.equal(r.nom, '2026-12-25 Compte rendu de visite 2 - Société Exemple.pdf');
  const chemin = cheminPdfVisite('essai', V);
  assert.equal(chemin, `visites/essai/${V}/compte-rendu.pdf`);
  assert.doesNotMatch(decodeURIComponent(r.lien), /Soci|Exemple|Compte rendu/); // rien sur le client dans l'adresse
  assert.deepEqual(m.ecrits.map((e) => [e.nom, e.options.contentType]), [[chemin, 'application/pdf']]);
  const url = new URL(r.lien);
  assert.equal(url.origin, 'https://base.exemple.test');
  const segments = url.pathname.split('/storage/v1/object/sign/')[1].split('/');
  assert.ok(DOSSIERS_SERVIS_PAR_LIEN.includes(segments[0]));
  assert.equal(`visites/${cheminObjet(segments.slice(1))}`, chemin); // le chemin que la porte relira
  assert.equal(jetonLienValide(CLE, chemin, url.searchParams.get('token'), 1_000_000_000 + 599), true);
  assert.equal(jetonLienValide(CLE, chemin, url.searchParams.get('token'), 1_000_000_000 + 601), false);
  assert.ok(!JSON.stringify(r).includes('%PDF'));
  assert.ok(m.journal.every((e) => Object.keys(e).every((k) => ['action', 'statut', 'code', 'dureeMs'].includes(k))));
});

test('VB-15 contenu du PDF, dessin 6 : en-tête, cadre client, visite, blocs numérotés ; textes échappés ; ni localisation ni texte d’origine', async () => {
  const m = monter();
  await m.faire();
  const { html, options } = m.htmls[0];
  for (const attendu of ['Compte rendu de visite · Société Exemple · n° 2', 'Compte rendu<br>de visite', 'Entreprise Exemple', '1 rue de l’Essai', '>Client<', '3 rue du Test', '75000 Paris', 'Visite n° : 2', 'Date : 25/12/2026', 'Adresse de la visite : 12 rue des Lilas', 'Faite par : Alice', 'Mur &lt;humide&gt;<br>à traiter.']) {
    assert.ok(html.includes(attendu), attendu);
  }
  assert.ok(!html.includes('<humide>'));
  assert.equal(html.match(/class="numero-bloc"/g).length, 2);
  assert.equal(html.match(/<img src="data:image\/jpeg;base64,/g).length, 2);
  assert.ok(options.pied.includes('2026-12-25 Compte rendu de visite 2 - Société Exemple.pdf') && options.pied.includes('sur <span class="totalPages">'));
  assert.ok(piedDuCompteRendu('<x>').includes('&lt;x&gt;'));
  // Ce que la base rend pour le PDF : ni localisation, ni texte d'origine, ni élément retiré.
  assert.match(SQL_VISITES.elements_pdf, /e\.archive_le is null and e\.genre in \('texte', 'photo'\)/);
  assert.doesNotMatch(SQL_VISITES.elements_pdf, /texte_origine|latitude/);
});

test('VB-15 les blocs du PDF sont ceux de l’écran', () => {
  const suite = ['photo', 'photo', 'localisation', 'texte', 'texte', 'photo'].map((genre, i) => ({ element_id: String(i), genre }));
  assert.deepEqual(blocsDuCompteRendu(suite), blocsDe(suite));
});

test('VB-15 le nom du fichier : caractères interdits retirés', () => {
  assert.equal(nomFichierCompteRendu({ jour: '2026-01-02', numero: 1, client_nom: ' A/B\\C:*?"<>|\n Client. ' }), '2026-01-02 Compte rendu de visite 1 - A B C Client.pdf');
});

test('VB-15 en-tête : « Mon entreprise » du Devis, sinon nom et logo de l’espace ; ce qui manque n’est pas écrit ; « Faite par » : le nom, sinon l’e-mail', async () => {
  const LOGO = 'data:image/png;base64,AAAA';
  const lire = (fiches) => { viderCacheConfigurationMaison(); return creerLecteurEnteteVisites({ donnees: { document: async (c, id) => fiches[`${c}/${id}`] ?? null } })('Alice@exemple.test'); };
  const rempli = await lire({
    'devis_parametres/reglages': { entreprise: { nom: 'SARL Exemple', adresse: { ligne1: '1 rue A', codePostal: '75000', ville: 'Paris' }, logo: LOGO } },
    'reglages_maison/public': { nom_espace: 'Espace', logo: 'data:image/png;base64,BBBB' },
    'reglages_maison/ecran': { personnes: [{ email: 'alice@exemple.test', nom: 'Alice' }] },
  });
  assert.deepEqual(rempli, { emetteur: { nom: 'SARL Exemple', adresse: ['1 rue A', '75000 Paris'], logo: LOGO }, faitePar: 'Alice' });
  const vide = await lire({ 'reglages_maison/public': { nom_espace: 'Espace', logo: LOGO } });
  assert.deepEqual(vide, { emetteur: { nom: 'Espace', adresse: [], logo: LOGO }, faitePar: 'alice@exemple.test' });
  const rien = await lire({ 'reglages_maison/public': { logo: 'https://ailleurs.test/l.png' } });
  assert.deepEqual(rien.emetteur, { nom: '', adresse: [], logo: null });
});

test('VB-16 trop lourd : refus clair avant de lire une photo, jamais un PDF amputé', async () => {
  const photos = (n) => Array.from({ length: n }, (_, i) => ({ element_id: `p${i}`, genre: 'photo', chemin: `visites/essai/v/${i}.jpg` }));
  const juste = monter({ elements: photos(PDF_PHOTOS_MAX) });
  await juste.faire();
  assert.equal(juste.htmls[0].html.match(/<img src=/g).length, PDF_PHOTOS_MAX);
  const trop = monter({ elements: photos(PDF_PHOTOS_MAX + 1) });
  await assert.rejects(trop.faire(), (e) => e.code === 'pdf_trop_lourd' && /trop de photos/.test(e.message));
  assert.deepEqual([trop.lus, trop.ecrits, trop.htmls], [[], [], []]);
});

test('VB-16 une photo illisible ou absente, ou un rendu en échec : aucun PDF rangé', async () => {
  for (const [plus, attendu] of [[{ photo: () => null }, 'pdf_photo'], [{ reduire: async () => { throw new Error('image'); } }, 'pdf_photo'], [{ convertir: async () => { throw new Error('PDF : délai'); } }, 'pdf_rendu']]) {
    const m = monter(plus);
    await assert.rejects(m.faire(), code(attendu));
    assert.deepEqual(m.ecrits, []);
  }
});

test('VB-16 en-tête illisible ou rangement en panne : même message, code distinct', async () => {
  assert.equal(PDF_PHOTOS_MAX, 40);
  const m = monter();
  const panne = (quoi) => creerVisitesPdf({
    service: m.service, lireConfiguration: async () => ({ espace: 'essai', bucket: 'b', cle_liens: CLE }), lireConnexion: async () => ({ adresseBase: 'https://base.exemple.test' }),
    stockage: { lire: async () => ({ contenu: Buffer.from('x') }), ecrire: async () => { if (quoi === 'rangement') throw new Error('panne'); } },
    lireEntete: async () => { if (quoi === 'entete') throw new Error('panne'); return { emetteur: {}, faitePar: '' }; },
    convertir: async () => ({ pdf: Buffer.from('%PDF-') }), reduire: async (c) => c,
  }).executer(ECRAN, { visite_id: V });
  for (const quoi of ['entete', 'rangement']) await assert.rejects(panne(quoi), (e) => e.code === `pdf_${quoi}` && /n'a pas pu être fabriqué/.test(e.message));
});

test('VB-16 le chargement de la page suit le délai total : inchangé pour le devis, plus long pour les visites', async () => {
  const delais = [];
  const page = { setJavaScriptEnabled: async () => {}, setRequestInterception: async () => {}, on: () => {}, setContent: async (h, o) => { delais.push(o.timeout); }, pdf: async () => Buffer.from('%PDF-') };
  const faux = { puppeteer: { launch: async () => ({ newPage: async () => page, close: async () => {} }) }, chromium: { args: [], executablePath: async () => 'x' } };
  await convertirHtmlEnPdf('<p>a</p>', faux);
  await convertirHtmlEnPdf('<p>a</p>', { ...faux, delaiMs: 150_000 });
  assert.deepEqual(delais, [20_000, 33_333]);
});

test('VB-16 la photo est réduite en JPEG et l’orientation de l’appareil est appliquée', async () => {
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { createCanvas, loadImage } = require('@napi-rs/canvas');
  const grande = createCanvas(3200, 1600).toBuffer('image/png');
  const reduite = await loadImage(await reduirePhoto(grande));
  assert.deepEqual([reduite.width, reduite.height], [COTE_PHOTO_PDF, COTE_PHOTO_PDF / 2]);
  const jpeg = createCanvas(400, 200).toBuffer('image/jpeg', 90);
  const exif = Buffer.from('ffe10022457869660000' + '4d4d002a00000008' + '0001' + '011200030000000100060000' + '00000000', 'hex'); // orientation 6 : à tourner
  const tournee = await loadImage(await reduirePhoto(Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)])));
  assert.deepEqual([tournee.width, tournee.height], [200, 400]);
});

test('VB-18 portes du PDF : compte, module, réserve (`visites` et `affaires`), autre espace, assistant, demande en trop : refus sans base ni stockage', async () => {
  const essais = [
    [{ moduleAllume: async () => false }, ECRAN, 'module_eteint'],
    ...['visites', 'affaires'].map((r) => [{ moduleAllume: creerVisitesOuvertes({ lireReglageModules: async () => ({ etat: 'present', brut: ['affaires', 'visites'], jeromeSeul: [r] }), comptesTitulaires: async () => ['titulaire@exemple.test'] }) }, ECRAN, 'module_eteint']),
    [{}, { ...ECRAN, mentions: { role: 'authenticated', espace_base: 'autre' } }, 'acces_refuse'],
    [{}, { ...ECRAN, voie: 'n8n' }, 'voie_refusee'],
    [{}, { ...ECRAN, voie: 'assistant', profil: 'complet' }, 'voie_refusee'],
  ];
  for (const [plus, appelant, attendu] of essais) {
    const m = monter(plus);
    await assert.rejects(m.faire(appelant), code(attendu), attendu);
    assert.deepEqual(m.touche.filter((t) => t !== 'configuration'), [], attendu);
    assert.deepEqual([m.lus, m.ecrits, m.htmls], [[], [], []], attendu);
  }
  const m = monter();
  await assert.rejects(m.faire(ECRAN, { visite_id: V, espace: 'autre' }), code('demande_invalide'));
  assert.deepEqual(m.touche, []);
  // Compte non autorisé de la maison : la fonction appelable (la même que `visitesBase`) refuse avant le service.
  const appel = creerAppelVisitesBase({ service: m.pdf, comptes: ['alice@exemple.test'] });
  const auth = { uid: 'u', token: { email: 'intrus@exemple.test', email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...ECRAN.mentions } };
  await assert.rejects(appel({ auth, data: { visite_id: V } }), (e) => e.code === 'permission-denied');
  assert.deepEqual(m.touche, []);
});

test('VB-18 `lire_pour_pdf` est fermée à `visitesBase` ; le service du PDF ne fait que cette lecture', async () => {
  assert.ok(!ACTIONS_VISITES.includes(ACTION_PDF));
  const ecran = creerVisitesBase({ lireConfiguration: async () => { throw new Error('jamais'); }, ouvrirConnexion: async () => { throw new Error('jamais'); }, moduleAllume: async () => true });
  await assert.rejects(ecran.executer(ECRAN, { action: ACTION_PDF, visite_id: V }), code('demande_invalide'));
  await assert.rejects(monter().service.executer(ECRAN, { action: 'marquer_relue', visite_id: V }), code('demande_invalide'));
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  assert.match(index, /service: creerVisitesBase\(\{ \.\.\.dependancesVisites, actions: \[ACTION_PDF\] \}\)/); // les mêmes contrôles, par le même code
  assert.match(index, /export const visitesPdf = onCallProduction\(/);
});

test('VB-V3 visite sans élément restant : la seule page de garde', async () => {
  const m = monter({ elements: [] });
  await m.faire();
  assert.ok(m.htmls[0].html.includes('Visite n° : 2') && !m.htmls[0].html.includes('class="bloc"'));
});

test('VB-V4 client sans adresse : aucune ligne, pas de tiret', () => {
  const html = compteRenduHtml({ visite: { ...VISITE, adresse: null }, client: { adresse: null, code_postal: null, ville: null } });
  assert.ok(html.includes('<div class="nom">Société Exemple</div></div>'));
  assert.ok(!html.includes('Adresse de la visite') && !html.includes('–'));
});

test('VB-E2 visite introuvable ou archivée : refus, rien de rangé', async () => {
  const m = monter({ visite: null });
  await assert.rejects(m.faire(), code('visite_introuvable'));
  assert.deepEqual(m.ecrits, []);
});
