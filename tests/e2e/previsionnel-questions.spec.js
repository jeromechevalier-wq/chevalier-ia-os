// Module Prévisionnel, PR 9 : les questions que l'application pose avant de valider le mois. Un test par critère du brief (le nom commence par 9.<n>), une capture par critère visible, en thème sombre ET clair,
// à comparer au dessin B1 (le cadre replié « N questions avant de valider le mois »). Ordinateur seulement. Aucun réseau réel : la porte est le VRAI service du serveur sur une fausse base
// (tests/e2e/_previsionnel-faux.js). Captures dans tests/e2e/captures/previsionnel/ (jamais commitées). Données inventées.
// 9.2, 9.3 et 9.9 (salarié sans bulletin, nouvelle personne, lignes de réserve) attendent la lecture des bulletins (PR 10) : voir la PR.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, JEROME, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { poserFauxPrevisionnel } from './_previsionnel-faux.js';
import { fabriquerClasseur, retoucher } from '../_previsionnel-classeur.js';
import { balance, HAUT } from '../_previsionnel-balance.js';

const DOSSIER = fileURLToPath(new URL('./captures/previsionnel/', import.meta.url));
const HOTE = new URL(FIRESTORE).host;
const tout = (page) => page.locator('[data-module="previsionnel"]');
const capturer = async (page, nom) => {
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
};
const E = 100;
const b64 = (o) => Buffer.from(o).toString('base64');
// Une balance de janvier avec UN compte (655000) qui n'a aucune ligne : une question « compte », 500 € non rangés.
const balanceJanvier = () => balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'Achats 1', 3000 * E, 200 * E], [700000, 'Produit 1', 100 * E, 8000 * E], [655000, 'Divers 1', 500 * E, 0]] });

async function ouvrir(page, { avecBalance = true, classeur = undefined } = {}) {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await semerFicheEmulateur({ projet: PROJET, hote: HOTE, document: 'ecran', fiche: { ...ECRAN_PARCOURS, modules: ['previsionnel'] } });
  const faux = await poserFauxPrevisionnel(page, { email: JEROME, ...(classeur ? { classeur } : {}) });
  if (avecBalance) await faux.appeler('previsionnel_deposer_document', { genre: 'balance', nom: 'balance-janvier.xlsx', contenu: b64(balanceJanvier()), annee: 2026, mois: 1 });
  await connecter(page, JEROME, { route: 'previsionnel/tableau' });
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  // Le fichier d'essai a des chiffres de janvier à mars : l'écran s'ouvre sur le mois à faire (avril) ; ces essais travaillent sur janvier, comme la balance déposée.
  await tout(page).locator('[data-action="ouvrir-vues"]').click();
  await page.locator('#menu-vues').getByText(/^Janvier/).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Janvier');
  return faux;
}
// PR 1119 (13/12/2026) : les rôles des rubriques se déduisent de leurs titres ; la question n'est posée que pour un titre qui parle de paie sans qu'on puisse trancher.
// Ces essais parlent de la question des rôles : le classeur d'essai a donc ses trois titres de paie et de frais rendus ambigus (aucun rôle déduit, tout en « Autre » avant la réponse).
const AMBIGUS = { 'SALAIRES BRUTS': 'SALAIRES NETS', 'CHARGES SOCIALES': 'CHARGES DU PERSONNEL', 'FRAIS GÉNÉRAUX': 'FRAIS DE PERSONNEL' };
const classeurAmbigu = () => retoucher(fabriquerClasseur().octets, (nom, texte) => (nom === 'xl/sharedStrings.xml' ? Object.entries(AMBIGUS).reduce((t, [de, vers]) => t.replace(`<t>${de}</t>`, `<t>${vers}</t>`), texte) : undefined));
const cadre = (page) => tout(page).locator('[data-role="questions-mois"]');
const resume = (page) => cadre(page).locator('.cadre-suspects-resume');
const ligne = (page, libelle) => tout(page).locator('tr.previsionnel-ligne').filter({ hasText: libelle }).first();
const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin.endsWith(a)).map((x) => x.corps), action);
const sansEspaces = (t) => t.replace(/[\s  ]/g, '');

test('9.1 cadre : il dit combien de questions restent (replié, puis ouvert) et disparaît à zéro', async ({ page }) => {
  await ouvrir(page, { classeur: classeurAmbigu() });
  await expect(resume(page)).toContainText('2 questions avant de valider le mois : voir');   // les rôles des rubriques + le compte sans ligne
  await expect(cadre(page).locator('ul.cadre-suspects-liste')).toBeHidden();
  await capturer(page, '9.1-cadre-ferme');
  await resume(page).click();
  await expect(cadre(page).locator('li.previsionnel-question')).toHaveCount(2);
  await capturer(page, '9.1-cadre-ouvert');
  await cadre(page).locator('li[data-type="roles"] label[data-rubrique] select').nth(2).selectOption('salaires_bruts');
  await cadre(page).locator('[data-action="enregistrer-roles"]').click();
  await expect(resume(page)).toContainText('1 question avant de valider le mois');   // le singulier
  await cadre(page).locator('select[data-champ="ligne-du-compte"]').selectOption({ label: 'Frais 1 (606000)' });
  await cadre(page).locator('[data-action="ranger-compte"]').click();
  await expect(cadre(page)).toBeHidden();   // zéro question : plus de cadre
  await expect(tout(page).locator('[data-role="questions-mois"] li')).toHaveCount(0);
});

test('9.1 cadre : le nombre du titre est celui de la fenêtre « Valider quand même »', async ({ page }) => {
  await ouvrir(page, { classeur: classeurAmbigu() });
  const n = await cadre(page).locator('li.previsionnel-question').count();   // ouvert ou non, la liste est dans la page
  expect(n).toBe(2);
  await expect(resume(page)).toContainText(`${n} questions avant de valider le mois`);
  await tout(page).locator('[data-action="valider-mois"]').click();
  await expect(page.getByRole('dialog')).toContainText(`${n} questions restent sans réponse`);
});

test('9.4 mois validé : la fenêtre dit le mois validé touché ; Annuler n\'écrit rien ; « Modifier quand même » écrit', async ({ page }) => {
  await ouvrir(page);
  await tout(page).locator('[data-action="valider-mois"]').click();
  await page.getByRole('dialog').getByRole('button', { name: /Valider quand même/ }).click();
  await expect(tout(page).locator('[data-role="etat"]')).toHaveAttribute('data-mois-etat', 'valide');
  await resume(page).click();
  const q = cadre(page).locator('li[data-type="compte"]');
  await q.locator('select').selectOption({ label: 'Frais 1 (606000)' });
  const choisi = await q.locator('select').inputValue();
  await q.locator('[data-action="ranger-compte"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Janvier 2026 est déjà validé');   // le mois validé touché, pas « le mois affiché »
  await capturer(page, '9.4-mois-valide');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(ligne(page, 'Frais 1').locator('td[data-mois="1"]')).not.toContainText('500');
  await expect(cadre(page).locator('li[data-type="compte"] select')).toHaveValue(choisi);   // le choix n'est pas perdu
  await cadre(page).locator('[data-action="ranger-compte"]').click();
  await page.getByRole('dialog').getByRole('button', { name: /Modifier quand même/ }).click();
  await expect(ligne(page, 'Frais 1').locator('td[data-mois="1"]')).toContainText('500');
  const envois = await appels(page, 'previsionnel_repondre_question');
  expect(envois.map((x) => !!x.confirme)).toEqual([false, false, true]);   // 1er essai, 2e essai après « Annuler » (le serveur redemande), puis la confirmation
});

test('9.4 compte : un compte sans ligne se range d\'un clic ; la case se remplit, la question disparaît', async ({ page }) => {
  await ouvrir(page);
  await resume(page).click();
  const q = cadre(page).locator('li[data-type="compte"]');
  await expect(q).toContainText('compte 655000');
  await expect(q.locator('[data-action="ranger-compte"]')).toBeDisabled();   // pas de ligne choisie : rien à ranger
  await capturer(page, '9.4-question-compte');
  await expect(ligne(page, 'Frais 1').locator('td[data-mois="1"]')).not.toContainText('500');
  await q.locator('select').selectOption({ label: 'Frais 1 (606000)' });
  await q.locator('[data-action="ranger-compte"]').click();
  await expect(ligne(page, 'Frais 1').locator('td[data-mois="1"]')).toContainText('500');
  expect((await appels(page, 'previsionnel_repondre_question')).length).toBe(1);
  await expect(cadre(page).locator('li[data-type="compte"]')).toHaveCount(0);
});

test('9.5 rubrique : une rubrique renommée dans le fichier ne pose qu\'une question, Oui la règle', async ({ page }) => {
  const F = fabriquerClasseur();
  const renomme = retoucher(F.octets, (nom, texte) => (nom === 'xl/sharedStrings.xml' ? texte.replace('<t>PRODUITS</t>', '<t>PRODUITS ET VENTES</t>') : undefined));
  const faux = await ouvrir(page, { avecBalance: false });
  await faux.deposer(renomme, 'renomme.xlsx');
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await resume(page).click();
  const q = cadre(page).locator('li[data-type="rubrique-renommee"]');
  await expect(q).toHaveCount(1);
  await expect(q.locator('[data-action="repondre-oui"]')).toBeVisible();
  await capturer(page, '9.5-question-rubrique');
  await q.locator('[data-action="repondre-oui"]').click();
  await expect(cadre(page).locator('li[data-type="rubrique-renommee"]')).toHaveCount(0);
  expect((await appels(page, 'previsionnel_repondre_question'))[0].reponse).toBe('oui');
});

test('9.6 hors total : une ligne sous un total que la somme oublie est signalée, avec son nom', async ({ page }) => {
  await ouvrir(page, { avecBalance: false, classeur: fabriquerClasseur({ ligneHorsSomme: 'ACHATS ET SOUS-TRAITANCE' }).octets });
  const a = tout(page).locator('[data-role="hors-total"]');
  await expect(a).toBeVisible();
  await expect(a).toContainText('Achat 14');
  await expect(a).toContainText('Ligne ajoutée sous un total');
  await capturer(page, '9.6-hors-total');
});

test('9.6 hors total : un fichier sain ne montre aucun avertissement', async ({ page }) => {
  await ouvrir(page, { avecBalance: false });
  await expect(tout(page).locator('[data-role="hors-total"]')).toHaveCount(0);
});

test('9.7 valider quand même : la fenêtre dit les questions ouvertes et le montant non rangé, et le mois se valide', async ({ page }) => {
  await ouvrir(page, { classeur: classeurAmbigu() });
  await tout(page).locator('[data-action="valider-mois"]').click();
  const alerte = page.getByRole('dialog');
  await expect(alerte).toContainText('2 questions restent sans réponse');
  expect(sansEspaces(await alerte.innerText())).toContain(sansEspaces('1 compte de la balance n’est rangé sur aucune ligne : 500 € ne sont pas comptés.'));
  await capturer(page, '9.7-valider-quand-meme');
  await alerte.getByRole('button', { name: /Valider quand même/ }).click();
  await expect(tout(page).locator('[data-role="etat"]')).toHaveAttribute('data-mois-etat', 'valide');
});

test('9.8 rôles : la question est posée une fois, la réponse est gardée après rechargement', async ({ page }) => {
  await ouvrir(page, { avecBalance: false, classeur: classeurAmbigu() });
  await resume(page).click();
  const q = cadre(page).locator('li[data-type="roles"]');
  await expect(q.locator('select[data-champ="role-rubrique"]')).toHaveCount(7);
  await capturer(page, '9.8-question-roles');
  await q.locator('[data-action="enregistrer-roles"]').click();   // rien choisi : « Tout est en « Autre » », Annuler n'écrit rien
  await expect(page.getByRole('dialog')).toContainText('Tout est en « Autre »');
  await page.getByRole('dialog').getByRole('button', { name: 'Annuler' }).click();
  await expect(cadre(page).locator('li[data-type="roles"]')).toHaveCount(1);
  await q.locator('label[data-rubrique] select').nth(2).selectOption('salaires_bruts');
  await q.locator('[data-action="enregistrer-roles"]').click();
  await expect(cadre(page)).toBeHidden();
  const envoye = (await appels(page, 'previsionnel_repondre_question')).at(-1).reponse.roles;
  expect(Object.values(envoye).filter((r) => r === 'salaires_bruts')).toHaveLength(1);
  expect((await appels(page, 'previsionnel_repondre_question')).length).toBe(2);   // la tentative « tout en Autre » (refusée) puis la bonne
  await page.reload();
  await expect(tout(page).locator('table[data-role="feuille"]')).toBeVisible();
  await expect(cadre(page)).toBeHidden();   // jamais redemandée
});
