// Gabarit « document → étiquettes » (PR G, spec Courrier V1, 03/12/2026) : rendu dans un vrai navigateur, monté avec un FAUX lecteur (un texte simple) sur une page vide
// qui charge les feuilles communes de l'appli (thème sombre, comme l'appli par défaut). Le gabarit n'est branché sur aucun module : le test G.12 ouvre la vraie appli
// et vérifie qu'il n'y apparaît nulle part. Un test par critère (G.1 à G.13), une capture par critère dans tests/e2e/captures/document-etiquettes/ (jamais commitées).
// Exemples inventés : adresses en exemple-bleu.test, facture FA-2026-118, « d'après la règle n° 3 ».
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, attendreCalme } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/document-etiquettes/', import.meta.url));
const capturer = (cible, nom) => cible.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

const ETIQUETTES = [{ id: 'facture', libelle: 'Facture' }, { id: 'bl', libelle: 'BL' }, { id: 'sans_suite', libelle: 'Sans suite' }];
const TEXTE_EMAIL = [
  'L’e-mail',
  'De : compta@exemple-bleu.test',
  'À : assistant@exemple-espace.test',
  'Reçu le : 01/12/2026 à 09:12',
  'Objet : Facture FA-2026-118',
  'Pièce jointe : FA-2026-118.pdf · PDF · 84 Ko',
  '',
  'Bonjour,',
  'Veuillez trouver ci-joint notre facture FA-2026-118 d’un montant de 100,00 € HT.',
  'Cordialement',
].join('\n');
const BASE = {
  titre: 'Facture FA-2026-118', etat: { libelle: 'À valider' }, retour: { href: '#/liste', libelle: 'Retour à la liste' }, nomDocument: 'FA-2026-118.pdf',
  texte: TEXTE_EMAIL, proposition: { etiquette: 'facture', raison: 'd’après la règle n° 3' }, etiquettes: ETIQUETTES,
  navigation: { position: 1, total: 7 }, resultat: { texte: 'Rangé dans Factures › À valider', lien: { libelle: 'Voir la facture', href: '#/factures/f1' } },
};

/** Une page vide servie par le serveur de test, avec les feuilles communes de l'appli et une zone de 1100 px (la largeur des dessins). */
async function pageVide(page) {
  await page.goto('/robots.txt');
  await page.setContent(`<!doctype html><html lang="fr" data-theme="sombre"><head><meta charset="utf-8">
    <link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/os.css"><link rel="stylesheet" href="/css/crm.css"></head>
    <body><main id="zone" style="max-width:1100px;padding:24px"></main></body></html>`);
}

/**
 * Monte le gabarit. `cfg` (sérialisable) décrit le faux lecteur et les faux rappels : `texte` (rendu du lecteur), `lecteur: 'attente' | 'erreur' | 'absent'`,
 * `erreurValider` (message d'échec du rappel « Valider »), `resultat` (ce qu'il rend), `attenteValider` (ms), `sansValider` (aucun rappel donné),
 * `navigation` ({ position, total, sansPrecedent }), `rangement` (pièce déjà rangée).
 * Les appels des rappels sont notés dans window.__appels (valider, precedent, suivant) et window.__journal.
 */
async function monter(page, cfg = {}) {
  await pageVide(page);
  await page.evaluate(async (c) => {
    const { monterDocumentEtiquettes } = await import('/js/modules/achatscommun/document-etiquettes.js');
    window.__appels = { valider: [], precedent: 0, suivant: 0 };
    window.__journal = [];
    let essais = 0;
    const lecteur = c.lecteur === 'absent' ? undefined : async () => {
      essais += 1;
      if (c.lecteur === 'attente') return new Promise(() => {});
      if (c.lecteur === 'erreur' && essais === 1) throw new Error('lecteur en panne');
      return c.texte;
    };
    const navigation = c.navigation ? {
      position: c.navigation.position, total: c.navigation.total,
      precedent: c.navigation.sansPrecedent ? undefined : () => { window.__appels.precedent += 1; },
      suivant: () => { window.__appels.suivant += 1; },
    } : undefined;
    window.__gabarit = monterDocumentEtiquettes(document.getElementById('zone'), {
      ...c, lecteur, navigation,
      valider: c.sansValider ? undefined : async (...recus) => {
        window.__appels.valider.push(recus.length === 1 ? recus[0] : recus);
        await new Promise((r) => { setTimeout(r, c.attenteValider ?? 150); });
        if (c.erreurValider) throw new Error(c.erreurValider);
        return c.resultat;
      },
      journaliser: (e) => { window.__journal.push(e); },
    });
  }, cfg);
  if (cfg.lecteur !== 'attente') await page.waitForFunction(() => !document.querySelector('[data-etat="chargement"]'));
  await page.waitForFunction(() => [...document.styleSheets].some((s) => (s.href || '').endsWith('/css/document-etiquettes.css')));
}

const gabarit = (page) => page.locator('[data-role="document-etiquettes"]');
const cadre = (page) => page.locator('[data-role="de-proposition"]');
const boutonValider = (page) => page.locator('[data-action="valider"]');
const boutonCorriger = (page) => page.locator('[data-action="corriger"]');
const choisirDansCorriger = async (page, libelle) => { await boutonCorriger(page).click(); await page.locator('.menu-pop').getByRole('menuitem', { name: libelle, exact: true }).click(); };

test('G.1 monté avec un faux lecteur : document à gauche, proposition, « Valider » et « Corriger » à droite (à comparer au dessin v7-3)', async ({ page }) => {
  await monter(page, BASE);
  const doc = page.locator('[data-role="de-document"]');
  await expect(doc).toContainText('De : compta@exemple-bleu.test');
  await expect(doc).toContainText('Cordialement');
  await expect(page.locator('[data-role="de-titre"]')).toHaveText('Facture FA-2026-118');
  await expect(page.locator('[data-role="de-etat"]')).toHaveText('À valider');
  await expect(cadre(page).locator('[data-role="de-nom"]')).toHaveText('FA-2026-118.pdf');
  await expect(boutonValider(page)).toBeVisible();
  await expect(boutonCorriger(page)).toBeVisible();
  const g = await doc.boundingBox(); const d = await cadre(page).boundingBox();
  expect(d.x).toBeGreaterThan(g.x + g.width - 1);
  await capturer(gabarit(page), 'G1-une-piece-avec-proposition');
  // Thème clair : mêmes variables de couleur, tout reste lisible.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(gabarit(page), 'G1-une-piece-avec-proposition-theme-clair');
});

test('G.2 « Proposé : » + pastille + raison ; sans proposition : « Proposé : Pas de proposition » + la raison ; raison absente : « – » et ⓘ', async ({ page }) => {
  await monter(page, BASE);
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Proposé : Facture');
  await expect(cadre(page).locator('[data-role="de-etiquette"]')).toHaveText('Facture');
  await expect(cadre(page).locator('[data-role="de-raison"]')).toHaveText('d’après la règle n° 3');
  await capturer(cadre(page), 'G2-proposition');
  await monter(page, { ...BASE, titre: 'Document', nomDocument: 'document.pdf', navigation: { position: 5, total: 7 }, proposition: { etiquette: null, raison: 'aucune règle ne correspond à l’objet' } });
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Proposé : Pas de proposition');
  await expect(cadre(page).locator('[data-role="de-raison"]')).toHaveText('aucune règle ne correspond à l’objet');
  await capturer(gabarit(page), 'G2-pas-de-proposition');
  await monter(page, { ...BASE, proposition: null });
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Proposé : Pas de proposition');
  const manque = cadre(page).locator('[data-role="de-raison"] [data-role="donnee-manquante"]');
  await expect(manque).toContainText('–');
  await manque.locator('[data-role="info"]').hover();
  await expect(manque.locator('.bulle-info')).toHaveText('Aucune raison n’a été donnée : choisis une étiquette dans « Corriger ».');
  await capturer(page.locator('#zone'), 'G2-raison-absente-tiret-info');
});

test('G.3 une option « score » ou « confiance » passée au composant est ignorée : rien ne s’affiche', async ({ page }) => {
  await monter(page, { ...BASE, score: 87, confiance: 0.87, noteConfiance: '87 / 100' });
  const texte = await gabarit(page).innerText();
  expect(texte).not.toMatch(/score|confiance|87|%/i);
  await capturer(gabarit(page), 'G3-sans-note');
});

test('G.4 « Corriger » : menu des étiquettes données, sans « Autre… » ; « Choisi : BL » sans rien valider ; l’étiquette proposée ne change rien', async ({ page }) => {
  await monter(page, { ...BASE, etiquettes: [...ETIQUETTES, { id: 'technique', libelle: 'Technique' }] });
  await boutonCorriger(page).click();
  await expect(page.locator('.menu-pop [role="menuitem"]')).toHaveText(['Facture', 'BL', 'Sans suite', 'Technique']);
  await expect(page.locator('.menu-pop')).not.toContainText('Autre');
  await capturer(page.locator('#zone'), 'G4-menu-corriger');
  await page.locator('.menu-pop').getByRole('menuitem', { name: 'BL', exact: true }).click();
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Choisi : BL');
  expect(await page.evaluate(() => window.__appels.valider)).toEqual([]);
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toHaveCount(0);
  await capturer(cadre(page), 'G4-choisi-bl');
  await monter(page, BASE);
  await choisirDansCorriger(page, 'Facture');
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Proposé : Facture');
  await expect(boutonValider(page)).toBeEnabled();
});

test('G.5 « Valider » grisé sans proposition ni choix ; un clic envoie le choix, sinon la proposition, une seule fois même en double clic', async ({ page }) => {
  await monter(page, { ...BASE, proposition: { etiquette: null, raison: 'aucune règle ne correspond à l’objet' } });
  await expect(boutonValider(page)).toBeDisabled();
  await expect(boutonValider(page)).not.toHaveClass(/bouton-principal/);
  await capturer(cadre(page), 'G5-valider-grise');
  await choisirDansCorriger(page, 'Sans suite');
  await expect(boutonValider(page)).toBeEnabled();
  await expect(boutonValider(page)).toHaveClass(/bouton-principal/);
  await capturer(cadre(page), 'G5-valider-jaune-apres-choix');
  await boutonValider(page).dblclick();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toBeVisible();
  expect(await page.evaluate(() => window.__appels.valider)).toEqual(['sans_suite']);
  await monter(page, BASE);
  await boutonValider(page).click();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toBeVisible();
  expect(await page.evaluate(() => window.__appels.valider)).toEqual(['facture']);
});

test('G.6 après validation : texte et lien donnés, « Corriger » reste, « Valider » grisé jusqu’à un nouveau choix ; un échec s’affiche sous les boutons', async ({ page }) => {
  await monter(page, BASE);
  await boutonValider(page).click();
  const resultat = cadre(page).locator('[data-role="de-resultat"]');
  await expect(resultat).toHaveText('Rangé dans Factures › À valider · Voir la facture →');
  await expect(resultat.locator('a')).toHaveAttribute('href', '#/factures/f1');
  await expect(boutonValider(page)).toBeDisabled();
  await expect(boutonCorriger(page)).toBeEnabled();
  await capturer(gabarit(page), 'G6-apres-validation');
  await choisirDansCorriger(page, 'Facture');
  await expect(boutonValider(page)).toBeDisabled();
  await choisirDansCorriger(page, 'BL');
  await expect(boutonValider(page)).toBeEnabled();
  await monter(page, { ...BASE, erreurValider: 'Cette étiquette n’est plus active : choisis-en une autre.' });
  await boutonValider(page).click();
  await expect(cadre(page).locator('[data-role="de-erreur"]')).toHaveText('Cette étiquette n’est plus active : choisis-en une autre.');
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toHaveCount(0);
  await expect(boutonValider(page)).toBeEnabled();
  await capturer(cadre(page), 'G6-echec-valider');
});

test('G.6 (I1) correction validée ou pièce déjà rangée ailleurs : « Choisi : <étiquette rangée> », plus l’ancienne proposition ni sa raison', async ({ page }) => {
  await monter(page, { ...BASE, resultat: { texte: 'Rangé dans BL', lien: { libelle: 'Voir le BL', href: '#/bl/b1' } } });
  await choisirDansCorriger(page, 'BL');
  await boutonValider(page).click();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toHaveText('Rangé dans BL · Voir le BL →');
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Choisi : BL');
  await expect(cadre(page).locator('[data-role="de-raison"]')).toHaveCount(0);
  await expect(boutonValider(page)).toBeDisabled();
  await capturer(cadre(page), 'G6-I1-correction-validee-choisi-bl');
  await monter(page, { ...BASE, rangement: { etiquette: 'sans_suite', texte: 'Rangé dans Sans suite' } });
  await expect(cadre(page).locator('[data-role="de-ligne"]')).toHaveText('Choisi : Sans suite');
  await expect(cadre(page).locator('[data-role="de-raison"]')).toHaveCount(0);
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toHaveText('Rangé dans Sans suite');
  await expect(boutonValider(page)).toBeDisabled();
  await capturer(gabarit(page), 'G6-I1-piece-deja-rangee');
});

test('G.5 sans rappel « Valider » donné : le bouton reste grisé, rien n’est affiché comme validé', async ({ page }) => {
  await monter(page, { ...BASE, sansValider: true });
  await expect(boutonValider(page)).toBeDisabled();
  await choisirDansCorriger(page, 'BL');
  await expect(boutonValider(page)).toBeDisabled();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toHaveCount(0);
});

test('G.7 navigateur « N sur M » : ‹ › et ← → appellent précédent / suivant ; flèches grisées aux bouts ; absent sans navigateur', async ({ page }) => {
  await monter(page, { ...BASE, navigation: { position: 3, total: 7 } });
  const nav = page.locator('[data-role="de-navigation"]');
  await expect(nav.locator('[data-role="de-nav-texte"]')).toHaveText('3 sur 7');
  await nav.locator('[data-action="nav-suivant"]').click();
  await nav.locator('[data-action="nav-precedent"]').click();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  expect(await page.evaluate(() => window.__appels)).toEqual({ valider: [], precedent: 2, suivant: 2 });
  await capturer(page.locator('.de-tete'), 'G7-navigateur-3-sur-7');
  await monter(page, { ...BASE, navigation: { position: 1, total: 7 } });
  await expect(nav.locator('[data-action="nav-precedent"]')).toBeDisabled();
  await page.keyboard.press('ArrowLeft');
  expect(await page.evaluate(() => window.__appels.precedent)).toBe(0);
  await capturer(page.locator('.de-tete'), 'G7-premier-precedent-grise');
  await monter(page, { ...BASE, navigation: { position: 7, total: 7 } });
  await expect(nav.locator('[data-action="nav-suivant"]')).toBeDisabled();
  await capturer(page.locator('.de-tete'), 'G7-dernier-suivant-grise');
  await monter(page, { ...BASE, navigation: null });
  await expect(page.locator('[data-role="de-navigation"]')).toHaveCount(0);
});

test('G.7 (I2) pendant un « Valider » en cours : ‹ › grisées, ← → ignorées ; elles reviennent après la réponse', async ({ page }) => {
  await monter(page, { ...BASE, navigation: { position: 3, total: 7 }, attenteValider: 1500 });
  const nav = page.locator('[data-role="de-navigation"]');
  await boutonValider(page).click();
  await expect(nav.locator('[data-action="nav-suivant"]')).toBeDisabled();
  await expect(nav.locator('[data-action="nav-precedent"]')).toBeDisabled();
  await capturer(page.locator('#zone'), 'G7-I2-valider-en-cours-fleches-grisees');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toBeVisible();
  expect(await page.evaluate(() => [window.__appels.precedent, window.__appels.suivant])).toEqual([0, 0]);
  await expect(nav.locator('[data-action="nav-suivant"]')).toBeEnabled();
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => window.__appels.suivant)).toBe(1);
});

test('G.7 (I3) touche → sans effet : menu « Corriger » ouvert, dernière pièce, après detruire() ; detruire() ferme le menu ouvert', async ({ page }) => {
  await monter(page, { ...BASE, navigation: { position: 3, total: 7 } });
  await boutonCorriger(page).click();
  await expect(page.locator('.menu-pop')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => window.__appels.suivant)).toBe(0);
  await page.evaluate(() => window.__gabarit.detruire());
  await expect(page.locator('.menu-pop')).toHaveCount(0);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  await page.locator('[data-action="nav-suivant"]').click();
  expect(await page.evaluate(() => window.__appels.suivant)).toBe(0);
  await monter(page, { ...BASE, navigation: { position: 7, total: 7 } });
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => window.__appels.suivant)).toBe(0);
});

test('G.8 états : chargement, vide (texte fourni), erreur du lecteur (texte fourni + « Réessayer » qui relit)', async ({ page }) => {
  await monter(page, { ...BASE, lecteur: 'attente' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveText('Chargement…');
  await capturer(gabarit(page), 'G8-chargement');
  await monter(page, { ...BASE, lecteur: 'absent', texteVide: 'Aucun courrier à valider' });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucun courrier à valider');
  await capturer(gabarit(page), 'G8-vide');
  await monter(page, { ...BASE, lecteur: 'erreur', texteErreur: 'Impossible de charger le courrier.' });
  const erreur = page.locator('[data-etat="erreur"]');
  await expect(erreur).toContainText('Impossible de charger le courrier.');
  await capturer(gabarit(page), 'G8-erreur');
  await erreur.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.locator('[data-role="de-document"]')).toContainText('Cordialement');
  // Un lecteur qui ne rend rien : le cas vide, pas un cadre blanc.
  await monter(page, { ...BASE, texte: '', texteVide: 'Aucun courrier à valider' });
  await expect(page.locator('[data-etat="vide"]')).toHaveText('Aucun courrier à valider');
  await expect(page.locator('[data-role="de-document"]')).toHaveCount(0);
});

test('G.9 journal : un événement à l’ouverture, au choix et à « Valider » ; aucune requête réseau ni écriture de stockage pendant le tri', async ({ page }) => {
  await monter(page, BASE);
  const requetes = [];
  // Les polices de l'appli se chargent à leur premier usage (fichiers statiques du navigateur) : elles ne comptent pas comme un appel du gabarit.
  page.on('request', (r) => { if (!/\/assets\/fonts\/[^/]+\.woff2$/.test(r.url())) requetes.push(r.url()); });
  const stockageAvant = await page.evaluate(() => [localStorage.length, sessionStorage.length]);
  await choisirDansCorriger(page, 'BL');
  await boutonValider(page).click();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toBeVisible();
  expect(await page.evaluate(() => window.__journal)).toEqual([{ type: 'ouverture' }, { type: 'choix', etiquette: 'bl' }, { type: 'validation', etiquette: 'bl' }]);
  expect(requetes).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual(stockageAvant);
  await capturer(cadre(page), 'G9-apres-choix-et-validation');
});

test('G.10 boutons aux classes communes ; « Valider » est le seul bouton jaune', async ({ page }) => {
  await monter(page, BASE);
  await expect(boutonValider(page)).toHaveClass('bouton bouton-petit bouton-principal');
  await expect(boutonCorriger(page)).toHaveClass('bouton bouton-petit bouton-secondaire');
  await expect(page.locator('.bouton-principal')).toHaveCount(1);
  const [hValider, hCorriger] = await Promise.all([boutonValider(page), boutonCorriger(page)].map((b) => b.evaluate((e) => e.getBoundingClientRect().height)));
  expect(Math.abs(hValider - hCorriger)).toBeLessThan(1);
  await capturer(cadre(page), 'G10-boutons');
});

test('G.11 un <script> rendu par le lecteur, le titre ou le nom s’affiche comme du texte', async ({ page }) => {
  const piege = '<script>window.__pirate = 1</script><b>gras</b>';
  await monter(page, { ...BASE, texte: piege, titre: piege, nomDocument: piege, proposition: { etiquette: 'facture', raison: piege } });
  await expect(page.locator('[data-role="de-document"]')).toHaveText(piege);
  await expect(page.locator('[data-role="de-titre"]')).toHaveText(piege);
  expect(await page.evaluate(() => [window.__pirate, document.querySelectorAll('#zone script, #zone b').length])).toEqual([undefined, 0]);
  await capturer(gabarit(page), 'G11-script-en-texte');
});

test('G.12 branché sur aucun module : la vraie appli ne charge ni n’affiche le gabarit', async ({ page }) => {
  await connecter(page);
  await attendreCalme(page);
  expect(await page.evaluate(() => [
    document.querySelectorAll('[data-role="document-etiquettes"]').length,
    document.querySelectorAll('link[data-document-etiquettes]').length,
    performance.getEntriesByType('resource').filter((r) => /document-etiquettes/.test(r.name)).length,
  ])).toEqual([0, 0, 0]);
  await capturer(page, 'G12-appli-inchangee');
});

test('G.13 textes sans vouvoiement ; fenêtre étroite : la version ordinateur rétrécit (deux colonnes), rien ne bloque', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await monter(page, BASE);
  const texte = await gabarit(page).innerText();
  expect(texte).not.toMatch(/\b(vous|votre|vos|Écrivez)\b/i);
  const g = await page.locator('[data-role="de-document"]').boundingBox(); const d = await cadre(page).boundingBox();
  expect(d.x).toBeGreaterThan(g.x);
  expect(Math.abs(d.y - g.y)).toBeLessThan(2);
  await expect(boutonValider(page)).toBeInViewport();
  await boutonValider(page).click();
  await expect(cadre(page).locator('[data-role="de-resultat"]')).toBeVisible();
  await capturer(page.locator('#zone'), 'G13-fenetre-etroite');
});

test('M.1 option « champLibre » : entre la raison et les boutons, seulement pour ses étiquettes ; la saisie survit aux choix et à un échec, le curseur ne saute pas ; jamais dans le journal', async ({ page }) => {
  const champLibre = { etiquettes: ['sans_suite'], libelle: 'Pourquoi ?', precision: '(facultatif)' };
  const saisie = page.locator('[data-role="de-champ-libre-saisie"]');
  const choisirMenu = async (name) => { await page.locator('[data-action="corriger"]').click(); await page.getByRole('menuitem', { name, exact: true }).click(); };
  await monter(page, { ...BASE, champLibre, erreurValider: 'Refusé.' });
  await expect(saisie).toHaveCount(0);
  await choisirMenu('Sans suite');
  await saisie.pressSequentially('Un relevé');
  await expect(saisie).toBeFocused();
  await expect(saisie).toHaveAttribute('maxlength', '500');
  await expect(page.locator('[data-role="de-champ-libre-compteur"]')).toHaveText('9 sur 500');
  await choisirMenu('BL');
  await expect(saisie).toHaveCount(0);
  await choisirMenu('Sans suite');
  await expect(saisie).toHaveValue('Un relevé');
  await page.locator('[data-action="valider"]').click();
  await expect(saisie).toBeDisabled();
  await expect(page.locator('[data-role="de-erreur"]')).toHaveText('Refusé.');
  await expect(saisie).toHaveValue('Un relevé');
  expect(await page.evaluate(() => window.__appels.valider)).toEqual([['sans_suite', 'Un relevé']]);
  expect(JSON.stringify(await page.evaluate(() => window.__journal))).not.toContain('relevé');
  // Réussite : la saisie est vidée. Sans l'option : aucun champ, un seul argument.
  await monter(page, { ...BASE, champLibre });
  await choisirMenu('Sans suite');
  await saisie.fill('Un relevé');
  await page.locator('[data-action="valider"]').click();
  await expect(page.locator('[data-role="de-resultat"]')).toBeVisible();
  await choisirMenu('BL');
  await choisirMenu('Facture');
  await page.locator('[data-action="valider"]').click();
  await expect.poll(() => page.evaluate(() => window.__appels.valider)).toEqual([['sans_suite', 'Un relevé'], 'facture']);
  await expect(page.locator('[data-action="corriger"]')).toBeEnabled();
  await choisirMenu('Sans suite');
  await expect(saisie).toHaveValue('');
  await monter(page, BASE);
  await choisirMenu('Sans suite');
  await expect(saisie).toHaveCount(0);
  await page.locator('[data-action="valider"]').click();
  await expect.poll(() => page.evaluate(() => window.__appels.valider)).toEqual(['sans_suite']);
});
