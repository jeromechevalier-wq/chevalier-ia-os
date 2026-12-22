// L11 (22/12/2026) : suite de la règle propre à un fournisseur de béton prêt à l'emploi : le cadre du NUMÉRO du bon resserré sur lui (« bl »), le cadre du BON ENTIER (« bon_entier »,
// nature neuve, migration 153 ; un par page), le cadre du CHANTIER (nom et adresse, répété sous chaque bon du chantier). La règle du fournisseur DEMANDE (`blocsDesBons`), le code commun
// (reperes.js) refait ses contrôles et pose. Aucun appel réseau ; tout est INVENTÉ (sites, chantiers, adresses, numéros, montants), de la même FORME que ses factures.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pdf } from './_pdf-essai.js';
import { mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { noterReperesFacture, SQL_REPERES, NATURES_DE_127, natureRangeable } from '../functions/src/base/factures-reperes.js';
import { NATURES_CADRES, parNature } from '../functions/src/base/factures-reperes-refaire.js';
import { NATURES_REPERES, TEXTES_REPERES, reperesLus, indexerReperes, cadresDeBon, autresLignesDuBon, cadresDeLigne } from '../js/modules/achatsfactures/reperes-facture.js';

const racine = new URL('../', import.meta.url);
const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'lafarge');
const SIREN = REGLE.sirens[0];
const ESPACE = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)}`;
const TETE = (n, t) => [`Page ${n} / ${t}`, 'FACTURE Nº 9000000001', 'du | 30/06/2026', ...(n === 1 ? ['AGENCE ESSAI', `RCS ${ESPACE} VILLETEST`, 'CLIENT ESSAI'] : []),
  'Date | Prix | Montant', 'Site expéditeur | N° Bon | Libellé | Quantité | Unité | TVA', 'livraison | eq /m3) | CO2 | GWR | unitaire | HT'];
const CHANTIER = ['Chantier: 99999 CHANTIER ESSAI', 'DU TEST', '1 Rue Inventée', '99999 Villetest', 'Commande Nº: .'];
const BON1 = ['05/06 SITE AB | 100001 BETON ESSAI C25/30 | 150 20 | - | 29 | GWR2 | 5 M3 | 100,00 | 500,00 | 1', 'Temps d\'immobilisation Camion | 10 MIN | 2,00 | 20,00 | 1',
  'Voyage Incomplet | 2 M3 | 25,00 | 50,00 | 1', 'Surcharge energie | 5 M3 | 4,00 | 20,00', 'Contribution environnementale & Carbone | 5 M3 | 9,00 | 45,00', 'Eco-participation | 5 M3 | 2,00 | 10,00'];
const BON2 = ['06/06 | SITE CD | 100002 | BETON ESSAI C25/30 | 140 30 | - | 39 | GWR3 | 10 M3 | 100,00 | 1 000,00 | 1', 'Temps d\'immobilisation Camion (15min) | 15 MIN | 1', 'Surcharge energie | 10 M3 | 4,00 | 40,00'];
const PAGE2 = ['Eco-participation | 10 M3 | 2,00 | 20,00', '06/06 SITE CD | 100002P Barbotine Pompe | 1 Pce | 30,00 | 30,00 | 1', 'FORFAIT Pompe | 10 M3 | 10,00 | 100,00 | 1',
  'SOUS TOTAL CHANTIER | 15 M3 | 1 835,00', 'frais de facturation | 12,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 15 M3 | 1 847,00'];
const TOTAUX = ['CODE | TAUX TVA | MONTANT HT | MONTANT TVA | A PAYER TTC', 'A PAYER TTC | 2 216,40 EUR', '1 | 20,00 | 1 847,00 | 369,40 | 2 216,40'];
// Deux bons sur la page 1 (le second, 100002, passe sur la page 2), puis un bon à lettre (100002P) et le sous-total du chantier.
const FACTURE = () => [[...TETE(1, 2), ...CHANTIER, ...BON1, ...BON2, 'SOUS-TOTAL HT: | 1 685,00'], [...TETE(2, 2), ...PAGE2, ...TOTAUX]];
const doc = (pages) => REGLE.lire(pages).documents[0];
const pourReperes = (d) => {
  const forme = mettreEnForme(d.lu, { parCode: true, typeAvoir: d.avoir });
  const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
  return { lignes, extraction: { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'lafarge', fournisseur: { siren: SIREN } } };
};
// La même règle SANS le point d'entrée de L11 : ce que posait le code d'avant (PR 1341).
const sansBlocs = REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, blocsDesBons: undefined } : r));
const cadresDe = async (pages, regles = REGLES_FOURNISSEURS) => {
  const p = await lirePdf(pdf({ rangees: pages }), { positions: true });
  const d = doc(pages);
  const { lignes, extraction } = pourReperes(d);
  const avec = (r) => repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: r });
  return { p, d, lignes, extraction, cadres: avec(regles), avant: avec(sansBlocs) };
};
const de = (cadres, nature) => cadres.filter((c) => c.nature === nature).sort((a, b) => a.position - b.position || a.page - b.page);
const dedans = (petit, grand) => petit.page === grand.page && petit.x >= grand.x - 1e-4 && petit.y >= grand.y - 1e-4 && petit.x + petit.largeur <= grand.x + grand.largeur + 1e-4
  && petit.y + petit.hauteur <= grand.y + grand.hauteur + 1e-4;

describe('L11.1 le cadre « bl » est le NUMÉRO du bon, resserré sur lui', () => {
  test('L11.1 même nombre de cadres « bl » qu\'avant, chacun sur la même rangée mais étroit, dans la colonne du N° ; le reste ne bouge pas', async () => {
    const { cadres, avant } = await cadresDe(FACTURE());
    const bl = de(cadres, 'bl'), blAvant = de(avant, 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 7, 11]);
    assert.deepEqual(bl.map((c) => c.position), blAvant.map((c) => c.position), 'même nombre, mêmes lignes');
    bl.forEach((c, k) => {
      const r = blAvant[k];
      assert.ok(dedans(c, r), 'dans la rangée du bon');
      assert.equal(c.y, r.y);
      assert.ok(c.largeur < r.largeur / 5, 'bien plus étroit que la rangée');
      assert.ok(c.x > r.x + 0.05, 'pas sur la date ni le site : dans la colonne du N°');
    });
    assert.ok(bl[2].largeur > bl[0].largeur, 'le N° à lettre (7 caractères) est plus large que le N° de 6 chiffres');
    // Les cadres de lignes, de numéro de facture, sont ceux d'avant.
    assert.deepEqual(de(cadres, 'ligne'), de(avant, 'ligne'));
    assert.deepEqual(de(cadres, 'facture'), de(avant, 'facture'));
  });
  test('L11.1 sans bornes fournies (règle sans `blocsDesBons`, ou qui plante) : les cadres « bl » d\'avant, strictement', async () => {
    const { avant, p, d, lignes, extraction } = await cadresDe(FACTURE());
    assert.ok(de(avant, 'bl').every((c) => c.x < 0.05), 'le code d\'avant : la rangée entière');
    const plante = REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, blocsDesBons: () => { throw new Error('panne'); } } : r));
    assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: plante }), avant);
    const fausse = REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, blocsDesBons: (x) => REGLE.blocsDesBons(x).map((b) => ({ ...b, numeroDans: { debut: 0, fin: 5 } })) } : r));
    const f = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: fausse });
    assert.deepEqual(de(f, 'bl'), de(avant, 'bl'), 'une place qui ne porte pas le N° du bon : jamais un cadre resserré ailleurs (la rangée, comme avant)');
  });
});

describe('L11.2 le cadre du BON ENTIER (« bon_entier »)', () => {
  test('L11.2 un cadre par bon et par page : le bloc de toutes ses lignes ; un bon sur deux pages : deux cadres, le second sur la première ligne du bon de la page 2', async () => {
    const { cadres, d } = await cadresDe(FACTURE());
    assert.deepEqual(d.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['100001', 1, 6], ['100002', 7, 10], ['100002P', 11, 12]]);
    const blocs = de(cadres, 'bon_entier');
    assert.deepEqual(blocs.map((c) => [c.position, c.page]), [[1, 1], [7, 1], [10, 2], [11, 2]]);
    const lignes = de(cadres, 'ligne');
    const ligne = (p) => lignes.find((c) => c.position === p);
    // 100001 : de sa rangée (ligne 1) à l'éco-participation (ligne 6, sans cadre de ligne) : plus haut que les lignes 1 à 5 réunies.
    for (const p of [1, 2, 3, 4, 5]) assert.ok(dedans(ligne(p), blocs[0]), `ligne ${p} dans le bloc du premier bon`);
    assert.ok(blocs[0].y + blocs[0].hauteur > ligne(5).y + ligne(5).hauteur + 0.005, 'la rangée de l\'éco-participation est dans le bloc');
    assert.ok(blocs[0].y + blocs[0].hauteur <= blocs[1].y + 1e-4, 'jamais sur le bon suivant');
    for (const p of [7, 8, 9]) assert.ok(dedans(ligne(p), blocs[1]), `ligne ${p} dans le bloc de 100002 (page 1)`);
    assert.equal(blocs[2].page, 2);
    assert.ok(blocs[2].y + blocs[2].hauteur <= ligne(11).y + 1e-4, 'le morceau de la page 2 s\'arrête avant le bon 100002P');
    assert.ok(dedans(ligne(11), blocs[3]) && dedans(ligne(12), blocs[3]));
    assert.ok(!blocs.some((c) => c.position === 13), 'les frais de facturation : hors de tout bon');
  });
  test('L11.2 le bon sur deux pages est MONTRÉ en entier à l\'écran : deux cadres « bon_entier » au clic sur le bon (lus comme la base les rend)', async () => {
    const { cadres, d } = await cadresDe(FACTURE());
    const ids = (p) => `ligne-${p}`;
    const brut = cadres.filter((c) => c.nature !== 'facture').map((c) => ({ ligne_id: ids(c.position), nature: c.nature, page: c.page, x: String(c.x), y: String(c.y), largeur: String(c.largeur), hauteur: String(c.hauteur) }));
    const affichees = Array.from({ length: 13 }, (_, k) => ({ id: ids(k + 1), position: k + 1, ajoutee_a_la_main: false }));
    const index = indexerReperes(reperesLus(brut), affichees);
    const bon = d.bons[1];
    assert.deepEqual(autresLignesDuBon(affichees, bon), ['ligne-8', 'ligne-9', 'ligne-10']);
    const montres = cadresDeBon(index, ids(7), autresLignesDuBon(affichees, bon));
    assert.deepEqual(montres.map((c) => [c.role, c.page]), [['bon_entier', 1], ['chantier', 1], ['bon_entier', 2]], 'le petit cadre du numéro n\'est plus montré');
    assert.equal(montres[0].libelle, 'Bon de livraison (toutes ses lignes)');
    assert.deepEqual(cadresDeBon(index, ids(7)).map((c) => c.role), ['bon_entier', 'chantier'], 'sans les autres lignes : le morceau de la première page seulement');
    // Repli : les mêmes repères sans « bon_entier » (base sans 153, facture pas refaite, autre fournisseur) : le numéro puis le chantier, comme avant.
    const sansBloc = indexerReperes(reperesLus(brut.filter((r) => r.nature !== 'bon_entier')), affichees);
    assert.deepEqual(cadresDeBon(sansBloc, ids(7), autresLignesDuBon(affichees, bon)).map((c) => [c.role, c.page]), [['bl', 1], ['chantier', 1]]);
    // Le numéro reste rangé : une ligne du bon sur la page suivante le montre toujours en appui (A9, inchangé).
    assert.ok(index.get(ids(7)).bl, 'le cadre du numéro reste dans l\'index');
    assert.deepEqual(cadresDeLigne(index, ids(10)), [], 'le cadre du bon entier rattaché à une ligne n\'est jamais le cadre de cette ligne');
    assert.deepEqual(cadresDeLigne(index, ids(7)).map((c) => c.role), ['ligne'], 'clic sur une ligne : sa rangée, inchangé');
  });
  test('L11.2 les deux cadres partent ensemble à la base (une base qui a 153) ; la preuve tient seulement si les lignes données sont celles du bon lu', async () => {
    const { cadres, p, d, lignes, extraction } = await cadresDe(FACTURE());
    const base = fausseBase(['bl', 'bon_entier', 'chantier', 'facture', 'ligne']);
    await noterReperesFacture(base.cx, 'f-1', cadres, {});
    assert.deepEqual(de(base.envoyes, 'bon_entier').map((c) => [c.position, c.page]), [[1, 1], [7, 1], [10, 2], [11, 2]]);
    // Une règle qui donnerait une ligne de trop (le bon suivant) : aucun cadre du bon entier pour ce bon.
    const trop = REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, blocsDesBons: (x) => REGLE.blocsDesBons(x).map((b, k) => (k === 0 ? { ...b, lignes: [...b.lignes, { position: 7, rangee: b.lignes.at(-1).rangee + 1 }] } : b)) } : r));
    const t = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: trop });
    assert.deepEqual(de(t, 'bon_entier').map((c) => c.position), [7, 10, 11]);
  });
});

describe('L11.3 le cadre du CHANTIER (nom et adresse), sous chaque bon du chantier', () => {
  test('L11.3 le même rectangle sous chaque bon (cible = nombre de bons ayant un chantier) ; il englobe le nom sur deux rangées, l\'adresse et la ville ; jamais la rangée d\'un bon', async () => {
    const { cadres, avant } = await cadresDe(FACTURE());
    assert.equal(de(avant, 'chantier').length, 0, 'avant L11 : aucun cadre de chantier');
    const ch = de(cadres, 'chantier');
    assert.deepEqual(ch.map((c) => c.position), [1, 7, 11]);
    assert.ok(ch.every((c) => ['page', 'x', 'y', 'largeur', 'hauteur'].every((k) => c[k] === ch[0][k])), 'le MÊME rectangle');
    const bl1 = de(cadres, 'bl')[0];
    assert.ok(ch[0].y + ch[0].hauteur <= bl1.y + 1e-4, 'au-dessus du premier bon');
    assert.ok(ch[0].hauteur > 0.03, 'quatre rangées (nom, suite du nom, adresse, ville)');
  });
  test('L11.3 deux chantiers : chaque bon reçoit le cadre de SON chantier ; chantier non donné (nom et adresse ambigus) : aucun cadre, jamais « la rangée d\'à côté »', async () => {
    const deux = [[...TETE(1, 1), 'TEXTE LIBRE DE FACTURATION', 'Chantier: CHANTIER UN', '1 Rue Une', '99999 Villeun',
      '01/06 SITE AB | 200001 BETON ESSAI | 1 M3 | 100,00 | 100,00 | 1', 'SOUS TOTAL CHANTIER | 1 M3 | 100,00',
      'Chantier: CHANTIER DEUX', '2 Rue Deux', '99998 Villedeux',
      '02/06 SITE AB | 200002 BETON ESSAI | 2 M3 | 100,00 | 200,00 | 1', 'Surcharge energie | 2 M3 | 5,00 | 10,00', 'SOUS TOTAL CHANTIER | 2 M3 | 210,00',
      'frais de facturation | 10,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 3 M3 | 320,00', 'A PAYER TTC | 384,00 EUR', '1 | 20,00 | 320,00 | 64,00 | 384,00']];
    const { cadres } = await cadresDe(deux);
    const ch = de(cadres, 'chantier');
    assert.deepEqual(ch.map((c) => c.position), [1, 2]);
    assert.ok(ch[1].y > ch[0].y + 0.02, 'deux rectangles différents');
    assert.ok(ch[1].y > de(cadres, 'bl')[0].y, 'le second chantier est sous le premier bon');
    const douteux = FACTURE().map((pg) => pg.map((r) => (r === '1 Rue Inventée' ? 'Rue Inventée' : r)));
    const x = await cadresDe(douteux);
    assert.equal(de(x.cadres, 'chantier').length, 0);
    assert.equal(de(x.cadres, 'bl').length, 3, 'les autres cadres restent');
  });
});

/** Une base fausse pour l'écriture : `natures` = la liste fermée de la base. Elle refuse TOUT l'appel si une nature lui est inconnue (comme la vraie). */
function fausseBase(natures) {
  const sqls = [];
  const sortie = { sqls, envoyes: [] };
  sortie.cx = {
    async interroger(sql, v = []) {
      sqls.push(sql);
      if (sql === SQL_REPERES.installee) return { rows: [{ installe: true }] };
      if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures }] };
      if (sql === SQL_REPERES.positions_eco) return { rows: [] };
      if (sql === SQL_REPERES.noter) {
        const liste = JSON.parse(v[1]);
        if (liste.some((c) => !natures.includes(c.nature))) throw Object.assign(new Error('Nature de repère inconnue'), { code: 'P0001' });
        sortie.envoyes = liste;
        return { rows: [{ r: { ok: true, notes: liste.length, archives: 0 } }] };
      }
      return { rows: [] };
    },
  };
  return sortie;
}

describe('L11.4 et L11.6 la nature neuve et la base sans elle', () => {
  test('L11.6 base SANS 153 : aucun cadre « bon_entier », aucune erreur, les autres rangés ; la liste de la base est lue UNE fois, dans le point de reprise', async () => {
    const { cadres } = await cadresDe(FACTURE());
    const sans = fausseBase(['bl', 'chantier', 'facture', 'ligne']);
    const r = await noterReperesFacture(sans.cx, 'f-1', cadres, {});
    assert.equal(r.erreur, undefined);
    assert.equal(r.notes, cadres.filter((c) => c.nature !== 'bon_entier').length);
    assert.ok(!sans.envoyes.some((c) => c.nature === 'bon_entier'));
    assert.deepEqual(Object.keys(parNature(sans.envoyes)).filter((k) => parNature(sans.envoyes)[k] > 0), ['ligne', 'bl', 'chantier', 'facture']);
    assert.equal(sans.sqls.filter((s) => s === SQL_REPERES.natures_connues).length, 1);
    const ordre = [SQL_REPERES.point_reprise, SQL_REPERES.natures_connues, SQL_REPERES.noter].map((s) => sans.sqls.indexOf(s));
    assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b));
    // Base sans 133 NI 153 : seulement les natures de 127 ; une nature que le code ne connaît pas non plus : retirée.
    const vieille = fausseBase(['bl', 'chantier', 'ligne']);
    await noterReperesFacture(vieille.cx, 'f-1', [...cadres, { ...cadres[0], nature: 'inconnue' }], {});
    assert.deepEqual([...new Set(vieille.envoyes.map((c) => c.nature))].sort(), ['bl', 'chantier', 'ligne']);
    // Réponse illisible : seules les natures de 127 passent.
    assert.equal(natureRangeable('bon_entier', null), false);
    assert.equal(natureRangeable('ligne', null), true);
  });
  test('L11.4 la liste des natures connues du code : « bon_entier » en plus, les quatre d\'avant gardées, puis la date et les totaux (CAD) (serveur, comparaison, écran)', () => {
    assert.deepEqual(NATURES_DE_127, ['ligne', 'bl', 'chantier']);
    assert.deepEqual(NATURES_CADRES, ['ligne', 'bl', 'bon_entier', 'chantier', 'facture', 'date', 'total_ht', 'total_tva', 'total_ttc']);
    assert.deepEqual(NATURES_REPERES, ['ligne', 'bl', 'bon_entier', 'chantier', 'facture', 'date', 'total_ht', 'total_tva', 'total_ttc']);
    const m = readFileSync(new URL('outils/base/migrations/153_reperes_bon_entier.sql', racine), 'utf8');
    assert.match(m, /select array\['bl', 'bon_entier', 'chantier', 'facture', 'ligne'\]::text\[\]/);
    assert.match(m, /PAS ENCORE INSTALLÉE/);
    assert.match(m, /APRÈS TOUT REJEU DE 127 OU DE 133, REJOUER 153/);
  });
});

describe('L11.7 l\'écran', () => {
  test('L11.7 libellés : « bon_entier » a le sien, « bl » garde « Numéro de BL » ; une nature inconnue de l\'écran est ignorée sans erreur', () => {
    assert.equal(TEXTES_REPERES.libelles.bon_entier, 'Bon de livraison (toutes ses lignes)');
    assert.equal(TEXTES_REPERES.libelles.bl, 'Numéro de BL');
    const lus = reperesLus([{ ligne_id: 'l1', nature: 'bon_entier', page: 1, x: '0.1', y: '0.2', largeur: '0.5', hauteur: '0.1' }, { ligne_id: 'l1', nature: 'autre_chose', page: 1, x: '0.1', y: '0.2', largeur: '0.5', hauteur: '0.1' }]);
    assert.deepEqual(lus.map((r) => r.nature), ['bon_entier']);
    assert.deepEqual(autresLignesDuBon(null, null), []);
    assert.deepEqual(autresLignesDuBon([{ id: 'a', position: 2, ajoutee_a_la_main: true }, { id: 'b', position: 3 }], { premiere_ligne: 1, derniere_ligne: 3 }), ['b'], 'jamais une ligne ajoutée à la main');
  });
});

describe('L11.8 la règle du fournisseur demande, le code commun exécute', () => {
  test('L11.8 aucun mot propre au fournisseur ni à sa mise en page dans reperes.js', () => {
    const code = readFileSync(new URL('functions/src/base/lecture-factures/reperes.js', racine), 'utf8');
    for (const mot of [/lafarge/i, /b[ée]ton/i, /sous total chantier/i, /GWR/, /barbotine/i, /eq \/m3/i, /Chantier ?:/]) assert.ok(!mot.test(code), String(mot));
    assert.ok(code.includes('blocsDesBons'), 'le point d\'entrée est nommé de façon générale');
  });
});

describe('L11 cas vide et cas d\'erreur', () => {
  test('L11 une rangée datée SANS N° de bon (décision 6 de la PR 1341) : sa ligne reste hors de tout bon, sans cadre « bl » ni « bon_entier » ; le bon d\'avant s\'arrête avant elle', async () => {
    const p = [[...TETE(1, 1), ...CHANTIER, BON1[0], BON1[1], 'Bétons Courants', '18/06 SITE AB | D20 XF1 CL0,40 | 10 M3 | 10,00 | 100,00 | 1',
      'SOUS TOTAL CHANTIER | 15 M3 | 620,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 15 M3 | 620,00', 'A PAYER TTC | 744,00 EUR', '1 | 20,00 | 620,00 | 124,00 | 744,00']];
    const { cadres, d } = await cadresDe(p);
    assert.deepEqual(d.bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['100001', 1, 2]]);
    assert.deepEqual(de(cadres, 'bl').map((c) => c.position), [1]);
    assert.deepEqual(de(cadres, 'bon_entier').map((c) => c.position), [1]);
    const ligne3 = de(cadres, 'ligne').find((c) => c.position === 3);
    assert.ok(ligne3, 'la ligne sans N° a son cadre de ligne');
    const bloc = de(cadres, 'bon_entier')[0];
    assert.ok(bloc.y + bloc.hauteur <= ligne3.y + 1e-4, 'le bloc du bon d\'avant ne couvre pas la livraison sans N°');
  });
  test('L11 format ancien, ou lecture par l\'IA : aucun des cadres neufs, cadres d\'avant inchangés', async () => {
    const ancien = [[`RCS ${ESPACE} VILLETEST`, 'Nº DE FACTURE | 9000000001', 'CHANTIER : CHANTIER ESSAI', '05 | SITE AB | 100001 | BETON ESSAI | 5 | M3 | 100,00 | 500,00', 'NET A PAYER | 600,00']];
    const pa = await lirePdf(pdf({ rangees: ancien }), { positions: true });
    const lignes = [{ position: 1, reference_fournisseur: '100001', designation: 'BETON ESSAI', quantite: 5, montant_ht: 500 }];
    const extraction = { numero: '9000000001', lecture: 'ia', regle_fournisseur: null, fournisseur: { siren: SIREN } };
    const bons = [{ type: 'BL', numero: '100001', date: '2026-06-05', premiere_ligne: 1, derniere_ligne: 1, chantier: 'CHANTIER ESSAI' }];
    const a = repererFacture({ pages: pa.pages_positionnees, lignes, bons, extraction, numero: '9000000001' });
    assert.deepEqual(a, repererFacture({ pages: pa.pages_positionnees, lignes, bons, extraction, numero: '9000000001', regles: sansBlocs }));
    assert.equal(de(a, 'bon_entier').length, 0);
    const { p, lignes: l2, d } = await cadresDe(FACTURE());
    const ia = { numero: d.numero, lignes_lues: l2.map((l) => l.montant_ht), bons: d.bons, lecture: 'ia', regle_fournisseur: null, fournisseur: { siren: SIREN } };
    assert.equal(de(repererFacture({ pages: p.pages_positionnees, lignes: l2, bons: d.bons, extraction: ia, numero: d.numero }), 'bon_entier').length, 0, 'bons lus par l\'IA : jamais');
  });
  test('L11 la règle ne rend rien si sa preuve des lignes ne tient pas (une ligne lue en moins) : aucun cadre neuf', async () => {
    const { p, lignes, d } = await cadresDe(FACTURE());
    assert.equal(REGLE.blocsDesBons({ rangees: [], lignes }), null);
    const moins = lignes.slice(0, -1);
    assert.equal(REGLE.blocsDesBons({ rangees: p.pages_positionnees.flatMap((pg, k) => pg.map((m) => ({ texte: m.map((x) => x.t).join(' | '), page: k + 1 }))), lignes: moins }), null);
    assert.ok(d.bons.length === 3);
  });
});
