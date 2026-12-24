// T57 (23/12/2026, migration 180) : l'écriture à la main lue sur les BL, indice de chantier. SANS base ni réseau : la photo posée dans un PDF, le tri des textes rendus par l'IA, leur
// rangement par le service (même appel que le numéro), et leur place sur les lignes du bon à l'écran. La base elle-même : outils/base/tests/180_bl_ecritures_main.sql. Exemples inventés.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { creerServiceLectureBl, analyserSansIa, ecrituresARanger, ligneDeJournalLectureBl, CONSIGNE_BL, SQL_ECRITURES, ECRITURES_MAX_BL } from '../functions/src/base/lecture-bl.js';
import { createRequire } from 'node:module';
import { lireJpeg, pdfDePhoto, pdfPourEnvoi, COTE_MAX_PHOTO } from '../functions/src/base/lecture-factures/photo-en-pdf.js';
import { verifierPdf } from '../functions/src/base/ajout-facture.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { rangerEcritures, devantLigne } from '../js/modules/achatsfactures/bl-logique.js';
import { creerDonneesBl } from '../js/modules/achatsfactures/bl-donnees.js';

/** Une petite photo inventée (8 × 12 points gris). */
const PHOTO = Buffer.from('/9j/4AAQSkZJRgABAQAASABIAAD/4QCARXhpZgAATU0AKgAAAAgABAEaAAUAAAABAAAAPgEbAAUAAAABAAAARgEoAAMAAAABAAIAAIdpAAQAAAABAAAATgAAAAAAAABIAAAAAQAAAEgAAAABAAOgAQADAAAAAQABAACgAgAEAAAAAQAAAAigAwAEAAAAAQAAAAwAAAAA/+0AOFBob3Rvc2hvcCAzLjAAOEJJTQQEAAAAAAAAOEJJTQQlAAAAAAAQ1B2M2Y8AsgTpgAmY7PhCfv/AABEIAAwACAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2wBDABsbGxsbGy8bGy9CLy8vQllCQkJCWXBZWVlZWXCIcHBwcHBwiIiIiIiIiIijo6Ojo6O+vr6+vtXV1dXV1dXV1dX/2wBDASEjIzYyNl0yMl3fl3yX39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39/f39//3QAEAAH/2gAMAwEAAhEDEQA/ANWiiigD/9k=', 'base64');
/** La même, avec le sens de prise de vue `sens` écrit dans l'en-tête EXIF (petit-boutiste ou gros-boutiste). */
function photoTournee(sens, petit = true) {
  const t = Buffer.alloc(26);
  t.write(petit ? 'II' : 'MM', 0, 'latin1');
  const u16 = (v, p) => (petit ? t.writeUInt16LE(v, p) : t.writeUInt16BE(v, p));
  const u32 = (v, p) => (petit ? t.writeUInt32LE(v, p) : t.writeUInt32BE(v, p));
  u16(42, 2); u32(8, 4); u16(1, 8); u16(0x0112, 10); u16(3, 12); u32(1, 14); u16(sens, 18);
  const corps = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const tete = Buffer.from([0xff, 0xe1, 0, 0]);
  tete.writeUInt16BE(corps.length + 2, 2);
  return Buffer.concat([PHOTO.subarray(0, 2), tete, corps, PHOTO.subarray(2)]);
}
const lu = (ecrit_a_la_main, autre = {}) => ({ lisible: true, bons: [{ numero: 'BL 4521', date: '2026-12-01' }], numero_sur: true, fournisseur: { nom: 'Négoce Exemple', siren: '123456782' }, ecrit_a_la_main, ...autre });

/** Le service avec une base et une IA fausses, réduites à ce que ce fichier prouve. */
function monter({ reponse, octets = PHOTO, panneEcritures = null }) {
  const etat = { lectures: [], ecritures: [], couts: 0, ordres: [], envois: [], journal: [] };
  const interroger = async (sql, p = []) => {
    const s = sql.trim();
    etat.ordres.push(s.slice(0, 60));
    if (s.startsWith('select b.id, b.fichier_path')) return { rows: etat.lectures.length ? [] : [{ id: 'bl-1', fichier_path: 'bl-1.jpg', type_mime: 'image/jpeg' }] };
    if (s.startsWith('select exists (select 1 from public.achats_bl_lectures')) return { rows: [{ fini: etat.lectures.length > 0 }] };
    if (s.startsWith('select pg_try_advisory_xact_lock')) return { rows: [{ pris: true }] };
    if (s.startsWith('with debut as')) return { rows: [{ n: 0, deja: false }] };
    if (s.startsWith('insert into public.achats_bl_ecritures_main')) { if (panneEcritures) throw panneEcritures; etat.ecritures.push(p); return { rows: [] }; }
    if (s.startsWith('insert into public.achats_bl_lectures ')) { etat.lectures.push({ numero: p[1], etat: p[5], raison: p[6] }); return { rows: [] }; }
    if (s.startsWith('select u.x as numero')) return { rows: p[0].map((x) => ({ numero: x, cle: String(x).replace(/\D/g, '') || null })) };
    if (s.startsWith('insert into public.couts_ia')) { etat.couts += 1; return { rows: [] }; }
    return { rows: [] };
  };
  const service = creerServiceLectureBl({
    lireConfiguration: async () => ({ espace: 'espace-a', bucket: 'seau-essai' }), ouvrirConnexion: async () => ({ interroger, liberer() {} }), stockage: { lire: async () => ({ contenu: Buffer.from(octets) }) },
    lireSecret: async () => 'cle-essai', maintenant: () => Date.parse('2026-12-21T09:00:00Z'), journal: (e) => etat.journal.push(e),
    creerClient: () => ({ completer: async (demande) => { etat.envois.push(demande); return { texte: JSON.stringify(reponse), jetons_entree: 1, jetons_sortie: 1, cout_dollars: 0.002, id: 'gen-1', modele: 'exemple/modele', tronquee: false }; } }),
  });
  return { service, etat };
}

describe('T57 : l’écriture à la main des BL, côté lecture', () => {
  test('EM-J1 une photo JPEG devient un PDF d’une page qui s’ouvre, tournée comme la prise de vue ; un JPEG cassé ne donne rien', async () => {
    assert.deepEqual(lireJpeg(PHOTO), { largeur: 8, hauteur: 12, couleurs: 3, rotation: 0 });
    for (const [sens, rotation] of [[1, 0], [3, 180], [6, 90], [8, 270]]) for (const petit of [true, false]) assert.equal(lireJpeg(photoTournee(sens, petit)).rotation, rotation, `sens ${sens}`);
    const fait = pdfDePhoto(photoTournee(6));
    assert.equal((await lirePdf(fait)).pages, 1);
    const texte = Buffer.from(fait).toString('latin1');
    assert.match(texte, /\/Rotate 90/);
    assert.ok(Buffer.from(fait).includes(PHOTO.subarray(20)), 'la photo est recopiée telle quelle');
    for (const casse of [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]), PHOTO.subarray(0, 40), Buffer.from('pas une photo')]) assert.equal(pdfDePhoto(casse), null);
  });

  test('EM-J2 une photo JPEG part à la lecture ; PNG, HEIC et photo cassée restent « type_non_lu », un PDF reste envoyé tel quel', async () => {
    const r = await analyserSansIa({ typeMime: 'image/jpeg', octets: PHOTO });
    assert.equal(r.ia, true);
    assert.equal(Buffer.from(r.envoi).toString('latin1', 0, 5), '%PDF-');
    for (const octets of [Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]), Buffer.from('\0\0\0\x18ftypheic'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1])]) assert.deepEqual(await analyserSansIa({ typeMime: 'image/heic', octets }), { raison: 'type_non_lu' });
    assert.equal((await analyserSansIa({ typeMime: 'application/pdf', octets: pdf({ texte: 'BON' }) })).envoi, undefined);
  });

  test('EM-J3 les textes gardés : recopiés, dans l’ordre, sans doublon, ni prix ni coche ; la ligne visée ; une ligne visée mais non recopiée = incertain', () => {
    const r = ecrituresARanger(lu([{ texte: ' Les  Tilleuls ', sur: true, ligne: null }, { texte: '12,50', sur: true }, { texte: 'X' }, { texte: 'les tilleuls', ligne: null },
      { texte: 'Mairie', sur: true, ligne: { reference: 'R-1', designation: 'Sac A' } }, { texte: 'Mairie', sur: false, ligne: { reference: 'R-2', designation: null } }, { texte: 'Villa', sur: true, ligne: {} }, null]), { etat: 'lu' });
    assert.deepEqual(r.map((e) => [e.rang, e.texte, e.sur, e.ligne_reference, e.ligne_designation]), [[1, 'Les Tilleuls', true, null, null], [2, 'Mairie', true, 'R-1', 'Sac A'], [3, 'Mairie', false, 'R-2', null], [4, 'Villa', false, null, null]]);
    assert.equal(ecrituresARanger(lu(Array.from({ length: 60 }, (_, i) => ({ texte: `Lieu ${i}` }))), { etat: 'lu' }).length, ECRITURES_MAX_BL);
    assert.deepEqual(ecrituresARanger(lu('Les Tilleuls'), { etat: 'lu' }), []);
    assert.deepEqual(ecrituresARanger(lu(undefined), { etat: 'lu' }), []);
    assert.deepEqual(ecrituresARanger(lu([{ texte: 'Les Tilleuls' }]), { etat: 'illisible', raison: 'a_separer' }), [], 'plusieurs bons : on ne sait pas duquel il s’agit');
  });

  test('EM-J4 UN SEUL appel payant : la photo part en PDF, le numéro et l’écriture à la main reviennent ensemble et sont rangés dans la même transaction', async () => {
    const { service, etat } = monter({ reponse: lu([{ texte: 'Les Tilleuls', sur: true, ligne: null }]) });
    const bilan = await service.routine();
    assert.equal(bilan.lus, 1);
    assert.equal(etat.envois.length, 1);
    assert.equal(etat.couts, 1);
    assert.ok(JSON.stringify(etat.envois[0]).includes('data:application/pdf;base64,'));
    assert.match(CONSIGNE_BL, /ecrit_a_la_main/);
    assert.deepEqual(etat.ecritures.map((p) => [p[0], p[1], JSON.parse(p[2])]), [['bl-1', 'bl-1/1', [{ rang: 1, texte: 'Les Tilleuls', sur: true, ligne_reference: null, ligne_designation: null }]]]);
    const i = etat.ordres.findIndex((s) => s.startsWith('insert into public.achats_bl_ecritures_main'));
    const j = etat.ordres.findLastIndex((s) => s.startsWith('insert into public.achats_bl_lectures '));
    assert.ok(j < i && !etat.ordres.slice(j, i).some((s) => /^(begin|commit)/.test(s)), 'même transaction');
    assert.ok(!etat.journal.map(ligneDeJournalLectureBl).join('').includes('Tilleuls'), 'jamais dans le journal');
  });

  test('EM-J5 sans rien au stylo : aucune écriture ; base sans 180 ou texte refusé : le numéro payé reste rangé et le journal le dit', async () => {
    const rien = monter({ reponse: lu([]) });
    await rien.service.routine();
    assert.deepEqual([rien.etat.lectures.length, rien.etat.ecritures.length], [1, 0]);
    for (const [code, attendu] of [['42P01', 'ecriture_main_pas_installee'], ['23514', 'ecriture_main_refusee']]) {
      const { service, etat } = monter({ reponse: lu([{ texte: 'Les Tilleuls' }]), panneEcritures: Object.assign(new Error('x'), { code }) });
      assert.equal((await service.routine()).lus, 1, code);
      assert.equal(etat.lectures[0].numero, 'BL 4521');
      assert.ok(etat.journal.some((e) => e.code === attendu), attendu);
      assert.ok(etat.ordres.includes('rollback to savepoint ecritures_bl') && etat.ordres.at(-1) !== 'rollback');
    }
  });

  test('EM-J6 la requête du service est celle que joue le test SQL 180 ; la vue : à l’écran seulement, ni n8n ni assistant', () => {
    const sql = readFileSync(new URL('../outils/base/tests/180_bl_ecritures_main.sql', import.meta.url), 'utf8');
    assert.ok(sql.includes(`$q$${SQL_ECRITURES}$q$`));
    assert.ok(LECTURES_NAVIGATEUR.includes('v_bl_ecritures_main') && LECTURES_INTERDITES_N8N.includes('v_bl_ecritures_main') && !LECTURES_ASSISTANT.includes('v_bl_ecritures_main'));
  });
});

describe('T57 : une très grande photo est réduite avant l’envoi', () => {
  const canvas = () => createRequire(new URL('../functions/package.json', import.meta.url))('@napi-rs/canvas');
  /** Une photo unie, le quart en haut à gauche en rouge. */
  async function photo(l, h) {
    const toile = canvas().createCanvas(l, h); const d = toile.getContext('2d');
    d.fillStyle = '#fff'; d.fillRect(0, 0, l, h); d.fillStyle = '#f00'; d.fillRect(0, 0, l / 2, h / 2);
    return toile.encode('jpeg', 90);
  }
  const avecSens = (jpeg, sens) => { const t = photoTournee(sens); const fin = 4 + t.readUInt16BE(4); return Buffer.concat([jpeg.subarray(0, 2), t.subarray(2, fin), jpeg.subarray(2)]); };
  /** La photo portée par le PDF envoyé. */
  const photoDuPdf = (pdfEnvoye) => { const b = Buffer.from(pdfEnvoye); const i = b.indexOf(Buffer.from([0xff, 0xd8, 0xff])); return b.subarray(i, b.lastIndexOf('\nendstream')); };
  const envoyee = (demande) => photoDuPdf(Buffer.from(JSON.stringify(demande).match(/data:application\/pdf;base64,([^"]+)/)[1], 'base64'));

  test('EM-J9 le BL reçu par e-mail : l’IA reçoit la photo réduite, redressée ; l’original rangé chez nous n’a pas bougé', async () => {
    const original = avecSens(await photo(4000, 3000), 6); const copie = Buffer.from(original);
    const { service, etat } = monter({ reponse: lu([]), octets: original });
    assert.equal((await service.routine()).lus, 1);
    const j = lireJpeg(envoyee(etat.envois[0]));
    assert.deepEqual([j.largeur, j.hauteur, j.rotation], [COTE_MAX_PHOTO * 0.75, COTE_MAX_PHOTO, 0]);
    const image = await canvas().loadImage(envoyee(etat.envois[0])); const toile = canvas().createCanvas(j.largeur, j.hauteur); const d = toile.getContext('2d'); d.drawImage(image, 0, 0);
    const vert = (x, y) => d.getImageData(x, y, 1, 1).data[1];
    assert.ok(vert(j.largeur - 100, 100) < 60 && vert(100, 100) > 200, 'tournée d’un quart à droite : le rouge est en haut à droite');
    assert.ok(original.equals(copie), 'original intact');
  });

  test('EM-J10 à la taille limite ou en dessous : recopiée telle quelle ; le réglage est un seul nombre ; trop lourde même réduite, ou cassée : rien ne part', async () => {
    const juste = await photo(COTE_MAX_PHOTO, 1000);
    assert.ok(photoDuPdf(await pdfPourEnvoi(juste)).equals(juste));
    const grande = await photo(COTE_MAX_PHOTO + 1, 1000);
    assert.equal(lireJpeg(photoDuPdf(await pdfPourEnvoi(grande))).largeur, COTE_MAX_PHOTO);
    assert.equal(lireJpeg(photoDuPdf(await pdfPourEnvoi(grande, { coteMax: 500 }))).largeur, 500);
    assert.equal(await pdfPourEnvoi(grande, { tailleMax: 100 }), null);
    assert.equal(await pdfPourEnvoi(Buffer.from('pas une photo')), null);
  });

  test('EM-J11 les trois entrées : seul l’e-mail apporte une photo, et la lecture passe par la réduction ; « Ajouter » et l’assistant n’acceptent qu’un PDF (même contrôle)', async () => {
    assert.throws(() => verifierPdf(Buffer.concat([PHOTO, Buffer.alloc(200)])), (e) => e.code === 'pas_un_pdf');
    const lire = (f) => readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
    assert.match(lire('ajout-facture.js'), /async function ajouter\([^\n]*\n\s+verifierPdf\(octets\);/);
    assert.match(lire('assistant-achats.js'), /ajoutDirect\.ajouter\(/);
    assert.ok(lire('lecture-bl.js').includes('pdfPourEnvoi(') && !lire('lecture-bl.js').includes('pdfDePhoto('), 'jamais la photo sans passer par la réduction');
  });
});

describe('T57 : l’écriture à la main des BL, côté écran', () => {
  const lignes = [{ id: 'l1', reference_fournisseur: 'R-1', designation: 'Sac de colle' }, { id: 'l2', reference_fournisseur: 'R-2', designation: 'Plaque' }, { id: 'l3', reference_fournisseur: 'R-3', designation: 'Plaque' }];
  test('EM-J7 un texte va sur SA ligne (référence, sinon désignation, une seule qui colle) ; sinon il reste sous le bon, sans valoir pour tout le bon', () => {
    const E = (texte, ligne_reference = null, ligne_designation = null) => ({ texte, ligne_reference, ligne_designation });
    const r = rangerEcritures([E('Tout'), E('A', 'r 1'), E('B', 'R-99', 'SAC DE COLLE'), E('C', null, 'Plaque'), E('D', 'R-2', 'Plaque')], lignes);
    assert.deepEqual(r.bon.map((e) => [e.texte, Boolean(e.horsLigne)]), [['Tout', false], ['C', true]]);
    assert.deepEqual([...r.parLigne].map(([id, l]) => [id, l.map((e) => e.texte)]), [['l1', ['A', 'B']], ['l2', ['D']]]);
    assert.deepEqual([rangerEcritures(undefined, lignes).bon, rangerEcritures([], null).parLigne.size], [[], 0]);
    assert.equal(devantLigne(E('A', 'R-1', 'Sac')), 'devant R-1 · Sac');
  });
  test('EM-J8 lireBons pose les textes sur le bon BL ; vue absente ou en panne : l’étape reste celle d’avant', async () => {
    const vues = { v_bl_facture: [{ facture_id: 'f', cites: 2 }], v_bl_rapprochement: [{ bon_numero: '1', bl_recu_id: 'b1' }, { bon_numero: '2', bl_recu_id: null }], v_bl_ecritures_main: [{ bl_recu_id: 'b1', rang: 1, texte: 'Les Tilleuls' }] };
    const demandes = [];
    const donnees = (remplacer = {}) => creerDonneesBl({ client: { lire: async (vue, o) => { demandes.push([vue, o]); const v = { ...vues, ...remplacer }[vue]; if (v instanceof Error) throw v; return { lignes: v }; } }, actions: {} });
    const r = await donnees().lireBons('f');
    assert.deepEqual(r.rangees.map((x) => x.ecritures?.map((e) => e.texte) ?? null), [['Les Tilleuls'], null]);
    assert.deepEqual(demandes.find(([v]) => v === 'v_bl_ecritures_main')[1].filtres, [['bl_recu_id', 'in', ['b1']]]);
    for (const err of [Object.assign(new Error('absente'), { statut: 404, code: 'PGRST205' }), new Error('panne')]) {
      const sans = await donnees({ v_bl_ecritures_main: err }).lireBons('f');
      assert.deepEqual([sans.absente, sans.rangees], [false, [{ bon_numero: '1', bl_recu_id: 'b1', type_bl: null /* 179 : type non lu */ }, { bon_numero: '2', bl_recu_id: null }]]);
    }
  });
});
