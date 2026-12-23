// A10 (22/12/2026) : l'étoile IA à l'écran (moteur de règles), brief specs/achats-articles/briefs/ETOILE-IA-a-l-ecran.md, variante B. Un test par critère (le nom commence
// par son numéro). Aucun réseau réel : faux réseau de l'étape « Chantiers » (_faux-affectation.js, option `reglesIa` pour les portes regles_*) et de la fiche fournisseur
// (_faux-reseau-factures-onglets.js). Données inventées (dépôt public) : « Fournisseur A », « chantier A » à « chantier E », 100 € par ligne. Ordinateur seulement.
// Captures seulement si CAPTURES_DOSSIER est donné (jamais commitées), 900 px de large, la barre latérale rognée.
import { test, expect, connecter, ecrireDocument, attendreCalme } from './outils.js';
import { factures, CHANTIERS, ouvrirFiche, ronds, etape, caseBon, ouvrirEtape, choisir, affectations } from './_faux-affectation.js';
import { FICHE, FOURNISSEURS, poserFauxReseau as poserFauxFiche } from './_faux-reseau-factures-onglets.js';

const DOSSIER = process.env.CAPTURES_DOSSIER;
async function capturer(page, nom, cible = null) {
  if (!DOSSIER) return;
  const corps = page.locator('.page-examiner, .ff-colonne').first();
  const x = (await corps.count()) ? Math.max(0, Math.round((await corps.boundingBox()).x)) : 0;
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await attendreCalme(page, 300, 4000);
  if (cible) await cible.evaluate((el) => { el.style.scrollMarginTop = '120px'; el.scrollIntoView({ block: 'start' }); });
  await attendreCalme(page, 200, 2000);
  await page.screenshot({ path: `${DOSSIER}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}

const UUID_F = '0000000a-0000-4000-8000-0000000000f1';
const SIREN = '900000001';
// La facture af1 porte un SIREN : elle se rattache à la fiche « Fournisseur A » (nom court « Fourn. A »), comme dans la liste.
const avecFiche = () => factures().map((f) => ({ ...f, fournisseur_siren: SIREN }));
const FICHES = [{ id: UUID_F, nom: 'Fournisseur A', siren: SIREN, nom_court: null, statut: 'actif' }];
const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: CHANTIERS[0].id, source: 'nom' },
  { bon_numero: '8813', chantier_lu: 'Dépôt', chantier_propose_id: null, raison: 'depot' },
  { bon_numero: '8817', chantier_lu: 'Résidence inconnue', chantier_propose_id: null, raison: 'inconnu' },
  { bon_numero: '8820', chantier_lu: 'chantier b (lot 2)', chantier_propose_id: CHANTIERS[1].id, source: 'ecriture' },
  { bon_numero: '8824', chantier_lu: 'chantier c', chantier_propose_id: CHANTIERS[2].id, source: 'nom' }] };
const ouvrir = (page, o = {}) => ouvrirFiche(page, 'af1', { factures: avecFiche(), fiches: FICHES, propositions: LUS, reglesIa: { mode: null }, ...o });
const ligneReglage = (page) => etape(page).locator('[data-role="ligne-reglage-ia"]');
const etoile = (page) => ligneReglage(page).locator('[data-role="etoile-ia"]').first();
const cadre = (page) => page.locator('[data-role="cadre-reglage"]');
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);
const boutonValider = (page) => etape(page).locator('[data-action="valider-propositions"]');
const appelsPorte = (page, nom) => page.evaluate((n) => window.__appels.filter((a) => a.chemin === `/action/${n}`).map((a) => a.corps), nom);

test('S1 trois aspects de l’étoile : pointillés par défaut (je valide moi-même), grise sans IA, pleine automatique ; la forme porte le sens', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(ligneReglage(page)).toContainText('Réglage de Fournisseur A pour : Chantier · je valide moi-même');
  // Variante B page 4 : titre en gras, réglage en petit gris, l'étoile à DROITE, puis « N bons · M propositions ».
  await expect(ligneReglage(page).locator('strong')).toHaveText('Réglage de Fournisseur A pour : Chantier');
  await expect(ligneReglage(page).locator('[data-role="resume-propositions"]')).toHaveText('5 bons · 3 propositions');
  const [boiteTexte, boiteEtoile, boiteLigne] = await Promise.all([ligneReglage(page).locator('strong').boundingBox(), etoile(page).boundingBox(), ligneReglage(page).boundingBox()]);
  expect(boiteEtoile.x).toBeGreaterThan(boiteTexte.x + boiteTexte.width);
  expect(boiteLigne.x + boiteLigne.width - (boiteEtoile.x + boiteEtoile.width)).toBeLessThan(8);
  await expect(etoile(page)).toHaveAttribute('data-aspect', 'pointilles');
  expect(await etoile(page).evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
  const lecture = { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: UUID_F };
  expect(await appelsPorte(page, 'regles_lire')).toEqual([lecture, lecture]); // une par case réglable : « Agence » (liste de choix unique, 23/12/2026) et « Chantiers »
  // Le composant dessine les trois aspects (pour les futures cases) : la forme diffère, pas seulement la couleur.
  const formes = await page.evaluate(async () => {
    const { etoileIA } = await import('/js/modules/regles/etoile.js');
    const zone = document.createElement('div');
    zone.dataset.role = 'essai-etoiles';
    document.querySelector('[data-bloc="etape-chantiers"]').prepend(zone);
    return ['auto', 'manuel', 'sans_ia'].map((m) => { const e = etoileIA(m); zone.append(e, ' '); const s = getComputedStyle(e); return [e.dataset.aspect, s.borderTopStyle, s.filter]; });
  });
  expect(formes.map((f) => f.slice(0, 2))).toEqual([['pleine', 'solid'], ['pointilles', 'dashed'], ['grise', 'solid']]);
  expect(formes[2][2]).toContain('grayscale');
  await capturer(page, 'S1-trois-etoiles', etape(page));
});

test('S2 cadre de réglage : titre « pour : le chantier », fiabilité, « Pour les prochaines factures de … : », trois choix et leur phrase, « (choix actuel) », automatique grisé ; « Enregistrer » change l’étoile tout de suite', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await etoile(page).click();
  await expect(cadre(page)).toBeVisible();
  await expect(cadre(page).locator('.reglage-ia-cadre-titre')).toHaveText('Réglage de Fournisseur A pour : le chantier');
  await expect(cadre(page).locator('[data-role="pour-prochaines"]')).toHaveText('Pour les prochaines factures de Fournisseur A :');
  await expect(cadre(page).locator('[data-role="explication-choix"]')).toHaveText(['L’IA remplit et valide seule (aujourd’hui : « chantier A »).',
    'L’IA remplit, tu valides à chaque fois (aujourd’hui : « chantier A »).', 'Tu saisis le chantier toi-même.']);
  await expect(cadre(page)).not.toContainText('Valider confirme d’un coup');
  // La fiabilité est le premier bloc du cadre, sous le titre.
  expect(await cadre(page).evaluate((c) => c.children[1].dataset.role)).toBe('fiabilite-ia');
  const choix = cadre(page).locator('[data-role="choix-reglage"]');
  await expect(choix).toHaveCount(3);
  await expect(choix.nth(0)).toContainText('Valider automatiquement ce que l’IA propose');
  await expect(choix.nth(0).locator('input')).toBeDisabled(); // Q4 : visible mais pas encore disponible
  await expect(choix.nth(0).locator('.icone-info, [data-role="info"], button')).toHaveCount(1);
  await expect(choix.nth(1).locator('[data-role="choix-actuel"]')).toHaveText('(choix actuel)');
  await expect(choix.nth(1)).toContainText('Valider moi-même ce que l’IA propose');
  await expect(choix.nth(1).locator('input')).toBeChecked();
  await capturer(page, 'S2-cadre-reglage', ligneReglage(page));
  // Cocher un choix au clavier garde le focus sur le bouton rond (rien n'est redessiné).
  await choix.nth(1).locator('input').focus();
  await page.keyboard.press('ArrowDown');
  await expect(choix.nth(2).locator('input')).toBeChecked();
  await expect(choix.nth(2).locator('input')).toBeFocused();
  await cadre(page).locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(cadre(page).locator('[data-role="message-reglage-ia"]')).toHaveText('✓ Réglage enregistré. Pour les prochaines factures de Fournisseur A, tu saisis le chantier toi-même.');
  await expect(etoile(page)).toHaveAttribute('data-aspect', 'grise');
  await expect(ligneReglage(page).locator('[data-role="reglage-court"]')).toHaveText('· sans IA');
  expect(await appelsPorte(page, 'regles_regler')).toEqual([{ module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: UUID_F, case_code: 'chantier', mode: 'sans_ia', mode_attendu: 'manuel' }]);
  // Sans IA : plus de proposition ni de bouton ; aucune écriture d'affectation.
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveCount(0);
  await expect(boutonValider(page)).toHaveCount(0);
  expect(await affectations(page)).toEqual([]);
});

test('S2 cas d’erreur : la porte refuse, le message le dit et l’étoile ne change pas', async ({ page }) => {
  await ouvrir(page, { reglesIa: { mode: null, reglerEchoue: true } });
  await ouvrirEtape(page);
  await etoile(page).click();
  await cadre(page).locator('[data-role="choix-reglage"][data-mode="sans_ia"] input').check();
  await cadre(page).locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(cadre(page).locator('[data-role="message-reglage-ia"]')).toHaveAttribute('role', 'alert');
  await expect(etoile(page)).toHaveAttribute('data-aspect', 'pointilles');
});

test('S2 « a changé » : quelqu’un d’autre a réglé entre-temps ; le message le dit et le réglage est relu', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await etoile(page).click();
  await page.evaluate(() => { window.__faux.reglesIa.mode = 'sans_ia'; }); // changé ailleurs pendant que le cadre est ouvert
  await cadre(page).locator('[data-role="choix-reglage"][data-mode="sans_ia"] input').check();
  await cadre(page).locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(cadre(page).locator('[data-role="message-reglage-ia"]')).toHaveText('Ce réglage vient de changer : recharge la page.');
  await expect(etoile(page)).toHaveAttribute('data-aspect', 'grise'); // relu
  expect((await appelsPorte(page, 'regles_lire')).length).toBe(3); // agence, chantiers, puis chantiers relu
});

test('S3 phrases de fiabilité : deux phrases (20 et 5 dernières) rendues par la porte ; aucune suggestion jugée : « – ⓘ »', async ({ page }) => {
  await ouvrir(page, { reglesIa: { mode: null, fiabilite: { validees: 7, jugees: 9, validees_5: 4, jugees_5: 5 } } });
  await ouvrirEtape(page);
  await etoile(page).click();
  await expect(cadre(page).locator('[data-role="fiabilite-phrase"]')).toHaveText(['7 suggestions IA sur les 9 dernières ont été validées', '4 suggestions IA sur les 5 dernières ont été validées']);
  expect(await appelsPorte(page, 'regles_cases_fiabilite')).toEqual([{ module: 'achatsfactures', case_code: 'chantier', fournisseur_id: UUID_F }]);
  await capturer(page, 'S3-fiabilite', ligneReglage(page));
  await page.evaluate(() => { window.__faux.reglesIa.fiabilite = { validees: 0, jugees: 0, validees_5: 0, jugees_5: 0 }; });
  await etoile(page).click(); // l'étoile ferme le cadre (dessin 03 : pas de bouton « Fermer »)
  await expect(cadre(page)).toHaveCount(0);
  await etoile(page).click();
  await expect(cadre(page).locator('[data-role="fiabilite-vide"]')).toContainText('–');
  await expect(cadre(page).locator('[data-role="fiabilite-phrase"]')).toHaveCount(0);
});

// « validée automatiquement » viendra avec R3 (la base n'accepte aujourd'hui que « personne » ou « cadre_chantier ») : l'étiquette existe dans le composant, pas encore à l'écran.
test('S4 étiquettes d’état des cases : « à valider », « validée par … », « validée par l’ancien circuit » (auteur sans adresse), en petit gris sous la case', async ({ page }) => {
  const endroits = [
    { facture_id: 'af1', question: 'ou', niveau: 'bon', bon_numero: '8820', ligne_id: null, ordre: 50, reponse: 'chantier', chantier_id: CHANTIERS[1].id, origine: 'personne', cree_par: 'robot-n8n' },
    { facture_id: 'af1', question: 'ou', niveau: 'bon', bon_numero: '8824', ligne_id: null, ordre: 51, reponse: 'chantier', chantier_id: CHANTIERS[3].id, origine: 'personne', cree_par: 'personne@exemple.test' }];
  await ouvrir(page, { endroits });
  await ouvrirEtape(page);
  await expect(rangBon(page, '8812').locator('[data-role="etiquette-etat"]')).toHaveText('à valider');
  await expect(rangBon(page, '8820').locator('[data-role="etiquette-etat"]')).toHaveText('validée par l’ancien circuit');
  await expect(rangBon(page, '8820')).not.toContainText('plus dans l’espace');
  await expect(rangBon(page, '8824').locator('[data-role="etiquette-etat"]')).toHaveText(/^validée par \S+/);
  const style = await rangBon(page, '8812').locator('[data-role="etiquette-etat"]').evaluate((e) => ({ taille: parseFloat(getComputedStyle(e).fontSize), bloc: getComputedStyle(e).display }));
  expect(style.taille).toBeLessThanOrEqual(12);
  expect(style.bloc).toBe('block');
  await capturer(page, 'S4-etiquettes', rangBon(page, '8812'));
});

test('S6 AF5a intact : ✨ en pointillés, « à valider », « Proposé, lu sur le bon : « … » », « Reprendre », chantier fermé barré ; l’étoile de réglage ne remplace pas la proposition', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(caseBon(page, '8812')).toHaveText(/✨ chantier A/);
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur le bon : « CHANTIER A »');
  await expect(rangBon(page, '8817').locator('[data-role="lu-sans-proposition"]')).toHaveText('Lu sur le bon : « Résidence inconnue » (aucun chantier de ce nom)');
  await expect(rangBon(page, '8813').locator('[data-role="lu-sans-proposition"]')).toHaveText('Lu sur le bon : « Dépôt » (pas un chantier)'); // variante B page 4
  await choisir(page, caseBon(page, '8820'), 'chantier C');
  await expect(rangBon(page, '8820').locator('[data-role="proposition-rappel"]')).toHaveText('✨ Proposé : chantier B · Reprendre');
  await caseBon(page, '8812').click();
  const fermee = page.locator('[data-role="menu-case"] [data-role="entree-fermee"]');
  await expect(fermee.locator('s')).toHaveText('chantier E');
  await page.keyboard.press('Escape');
  await capturer(page, 'S6-af5a', rangBon(page, '8812'));
});

test('S8 lecture seule : étoile + 🔒, rien ne se règle, pas de bouton « Valider les propositions »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(etoile(page)).toHaveAttribute('data-action', 'regler-ia');
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await rangBon(page, '8813').locator('[data-role="detailler"]').click(); // un redessin de l'étape
  await expect(ligneReglage(page).locator('[data-role="cadenas"]')).toHaveCount(1);
  await expect(boutonValider(page)).toHaveCount(0);
  // L'étoile ouvre le cadre pour VOIR : choix grisés, la phrase, pas d'« Enregistrer ».
  await etoile(page).click();
  await expect(cadre(page).locator('[data-role="lecture-seule"]')).toContainText('Tu peux voir ce réglage, pas le changer.');
  await expect(cadre(page).locator('[data-action="enregistrer-reglage-ia"]')).toHaveCount(0);
  for (const r of await cadre(page).locator('[data-role="choix-reglage"] input').all()) await expect(r).toBeDisabled();
  await capturer(page, 'S8-lecture-seule', etape(page));
});

test('S8 tables absentes : étoile en pointillés + 🔒 et « … tu valides toi-même. » ; les propositions et le bouton restent', async ({ page }) => {
  await ouvrir(page, { reglesIa: { installe: false } });
  await ouvrirEtape(page);
  await expect(ligneReglage(page).locator('[data-role="reglages-absents"]')).toHaveText('Les réglages de l’IA ne sont pas encore disponibles ici : tu valides toi-même.');
  await expect(ligneReglage(page).locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', 'pointilles');
  await expect(ligneReglage(page).locator('[data-role="cadenas"]')).toHaveCount(1);
  // Sans réglage lisible, on reste en « je valide moi-même » : les propositions et le bouton restent.
  await expect(boutonValider(page)).toHaveText('✓ Valider les propositions (3)');
});

test('S8b la porte n’est pas branchée (ancienne base) : la ligne le dit sans étoile à régler, rien ne casse, l’étape marche', async ({ page }) => {
  await ouvrir(page, { reglesIa: null });
  await ouvrirEtape(page);
  await expect(ligneReglage(page)).toContainText('Réglage de Fournisseur A pour : Chantier');
  await expect(ligneReglage(page).locator('button[data-action="regler-ia"]')).toHaveCount(0); // rien à régler tant que la porte ne répond pas
  await expect(etape(page).locator('[role="alert"]:visible')).toHaveCount(0);
  await expect(boutonValider(page)).toHaveText('✓ Valider les propositions (3)');
});

// 23/12/2026 (liste de choix unique, validée par le propriétaire) : la case « Agence » a maintenant SON étoile et sa coche (achatsfactures-liste-de-choix.spec.js) ; le bouton du bas reste unique.
test('S10 BL sans étoile ni bouton : hors de la case « Agence », seule l’étape « Chantiers » porte l’étoile et le bouton « Valider les propositions »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(ligneReglage(page)).toBeVisible();
  const hors = await page.evaluate(() => [...document.querySelectorAll('.etoile-ia, [data-action="valider-propositions"]')].filter((e) => !e.closest('[data-bloc="etape-chantiers"]') && !(e.matches('.etoile-ia') && e.closest('[data-champ="agence"]'))).length);
  expect(hors).toBe(0);
  await ronds(page).locator('[data-rond="categories"]').click();
  await expect(page.locator('[data-bloc="etape-categories"]')).toBeVisible();
  await expect(page.locator('[data-bloc="etape-categories"] .etoile-ia, [data-bloc="etape-categories"] [data-action="valider-propositions"]')).toHaveCount(0);
  await expect(ronds(page).locator('[data-rond="bons"] .etoile-ia')).toHaveCount(0);
});

test('S11 mots supprimés absents : ni « Validées automatiquement » en filtre, ni « Traitée », « Rouvrir », « Valider la facture » dans ce que A10 ajoute', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await etoile(page).click();
  const texte = await etape(page).innerText();
  for (const m of [/Traitée/, /Rouvrir/, /Valider la facture/, /Validées automatiquement/, /\bAccepter\b/]) expect(texte).not.toMatch(m);
  await expect(page.getByRole('button', { name: /Validées automatiquement/ })).toHaveCount(0);
});

test('S12 taille et mode sombre : l’étoile a la hauteur des petits boutons du module et se lit sur fond sombre', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await ouvrir(page);
  await ouvrirEtape(page);
  const [h1, h2] = await page.evaluate(() => {
    const e = document.querySelector('[data-role="ligne-reglage-ia"] .etoile-ia-bouton').getBoundingClientRect().height;
    const b = document.createElement('button');
    b.className = 'bouton bouton-petit';
    b.textContent = 'x';
    document.body.append(b);
    const r = b.getBoundingClientRect().height;
    b.remove();
    return [e, r];
  });
  expect(Math.abs(h1 - h2)).toBeLessThanOrEqual(4);
  await capturer(page, 'S12-sombre', etape(page));
});

test('S16 un seul bouton Valider par étape : 3 propositions, « ✓ Valider les propositions (3) » en bas ; rien avant le clic ; le clic valide les 3 ; changer un bon fait baisser n', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await expect(boutonValider(page)).toHaveCount(1);
  await expect(boutonValider(page)).toHaveText('✓ Valider les propositions (3)');
  await expect(etape(page).locator('[data-role="rien-avant-clic"]')).toHaveText('Rien d’enregistré avant ton clic');
  // 23/12/2026 (liste de choix unique, validée par le propriétaire) : une coche verte par proposition, EN PLUS du bouton unique du bas.
  await expect(etape(page).locator('tr[data-bon] [data-action="valider-case"]')).toHaveCount(3);
  await expect(etape(page).locator('tr[data-bon] [data-action="valider-propositions"]')).toHaveCount(0);
  // Le bouton est en bas de l'étape : après le tableau des bons.
  expect(await etape(page).evaluate((s) => { const t = s.querySelector('table'); const b = s.querySelector('[data-role="valider-propositions"]'); return Boolean(t.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })).toBe(true);
  expect(await affectations(page)).toEqual([]);
  await capturer(page, 'S16-un-bouton', etape(page).locator('[data-role="valider-propositions"]'));
  // Changer le chantier d'un bon dans sa liste le sort des propositions à valider.
  await choisir(page, caseBon(page, '8824'), 'chantier D');
  await expect(boutonValider(page)).toHaveText('✓ Valider les propositions (2)');
  await boutonValider(page).click();
  await expect(boutonValider(page)).toHaveCount(0);
  const gestes = (await affectations(page)).map((g) => [g.niveau, g.bon_numero, g.reponse, g.chantier_id]);
  expect(gestes).toEqual([['bon', '8824', 'chantier', CHANTIERS[3].id], ['bon', '8812', 'chantier', CHANTIERS[0].id], ['bon', '8820', 'chantier', CHANTIERS[1].id]]);
  for (const n of ['8812', '8820']) await expect(rangBon(page, n).locator('[data-role="etiquette-etat"]')).toHaveText(/^validée par \S+/);
  await capturer(page, 'S16-apres-clic', etape(page));
});

test('S16 sans aucune proposition : la ligne de réglage, aucun bouton « Valider les propositions »', async ({ page }) => {
  await ouvrir(page, { propositions: { af1: [] } });
  await ouvrirEtape(page);
  await expect(ligneReglage(page)).toBeVisible();
  await expect(boutonValider(page)).toHaveCount(0);
});

test('S16 échec partiel : le 2e geste est refusé ; le premier reste validé, le message le dit, la suite n’est pas envoyée', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await page.evaluate(() => { window.__faux.refuserBons = ['8820']; });
  await boutonValider(page).click();
  await expect(etape(page).locator('[data-role="erreur-validation"]')).toHaveText('1 proposition sur 3 validée : la suivante a été refusée. Cette facture vient de changer : recharge la page.');
  const gestes = (await affectations(page)).map((g) => g.bon_numero);
  expect(gestes).toEqual(['8812', '8820']); // le 3e (8824) n'est pas envoyé
  await expect(caseBon(page, '8812')).toHaveText(/^\s*chantier A/);
  await expect(boutonValider(page)).toHaveText('✓ Valider les propositions (2)'); // les deux restantes se revalident
  await capturer(page, 'S16-echec-partiel', etape(page).locator('[data-role="valider-propositions"]'));
});

test('S16 double clic sur « Valider les propositions » : chaque proposition n’est envoyée qu’une fois', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await boutonValider(page).dblclick();
  await expect(boutonValider(page)).toHaveCount(0);
  const gestes = (await affectations(page)).map((g) => g.bon_numero);
  expect(gestes).toEqual(['8812', '8820', '8824']);
});

// --- Fiche fournisseur (S9) -------------------------------------------------------------------------------------------------------------------------------------------
const UUID_FO = '0000000b-0000-4000-8000-0000000000f2';
async function ficheFournisseur(page, reglesIa = { mode: 'sans_ia' }) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxFiche(page, { fournisseurs: [{ ...FOURNISSEURS[0], id: UUID_FO }], agences: [{ id: 'ag1', fournisseur_id: UUID_FO, siret: `${FOURNISSEURS[0].siren}00011`, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }] });
  await page.addInitScript((r) => {
    const avant = window.__accesBase.fetchImpl;
    window.__regles = { ...r, appels: [] };
    const rep = (c, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (!u.pathname.startsWith('/action/regles_')) return avant(url, init);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__regles.appels.push([u.pathname, corps]);
      if (u.pathname === '/action/regles_lire') return rep({ ok: true, installe: true, reglages: [{ case_code: 'chantier', mode: window.__regles.mode }] });
      if (u.pathname === '/action/regles_cases_fiabilite') return rep({ ok: true, validees: 0, jugees: 0, validees_5: 0, jugees_5: 0 });
      if (u.pathname === '/action/regles_regler') { window.__regles.mode = corps.mode; return rep({ ok: true }); }
      return rep({ message: 'inconnu' }, 404);
    };
  }, reglesIa);
  await connecter(page, undefined, { route: `achatsfactures/fournisseur/${UUID_FO}` });
  await expect(page.locator('section[data-role="reglages-ia-fournisseur"]')).toBeVisible();
}

test('S9 encart de la fiche fournisseur : « Réglages de l’IA » sous « Détails », une ligne « Chantier » (étoile, réglage, « Modifier » qui ouvre le même cadre) et la phrase', async ({ page }) => {
  await ficheFournisseur(page);
  const encart = page.locator('section[data-role="reglages-ia-fournisseur"]');
  await expect(encart.locator('.bloc-repliable-titre-texte')).toHaveText('Réglages de l’IA');
  // Sous « Détails » : la première section du bas de la fiche, avant les négociations, le payé en trop et les factures.
  const roles = await page.locator('.ff-colonne > section').evaluateAll((s) => s.map((x) => x.dataset.role));
  expect(roles.indexOf('reglages-ia-fournisseur')).toBeLessThan(roles.indexOf('factures-fournisseur'));
  const ligne = encart.locator('[data-role="ligne-encart"]');
  await expect(ligne).toHaveCount(1);
  await expect(ligne).toContainText('Chantier');
  await expect(ligne.locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', 'grise');
  await expect(ligne.locator('[data-role="reglage-court"]')).toHaveText('Ne pas utiliser l’IA'); // dessin 09 : le libellé long
  // « Modifier » est un lien, à droite de la ligne.
  await expect(ligne.locator('[data-action="modifier-reglage-ia"]')).toHaveClass(/reglage-ia-modifier/);
  const [bl, bm] = await Promise.all([ligne.boundingBox(), ligne.locator('[data-action="modifier-reglage-ia"]').boundingBox()]);
  expect(bl.x + bl.width - (bm.x + bm.width)).toBeLessThan(8);
  await expect(encart.locator('[data-role="phrase-encart"]')).toHaveText(`Ces réglages valent pour les prochaines factures de ${FOURNISSEURS[0].nom}. Les anciens réglages restent dans l’historique.`);
  // Fiche LARGE (Résumé et Détails côte à côte), photographiée à 1280 px puis ramenée à 900 px hors du test.
  if (DOSSIER) { await attendreCalme(page, 300, 4000); await encart.evaluate((el) => el.scrollIntoView({ block: 'center' })); await page.screenshot({ path: `${DOSSIER}/S9-fiche-fournisseur-large.png`, animations: 'disabled' }); }
  await ligne.locator('[data-action="modifier-reglage-ia"]').click();
  await expect(encart.locator('[data-role="cadre-reglage"] .reglage-ia-cadre-titre')).toHaveText(`Réglage de ${FOURNISSEURS[0].nom} pour : le chantier`);
  await expect(encart.locator('[data-role="explication-choix"]').nth(1)).toHaveText('L’IA remplit, tu valides à chaque fois.'); // pas d'exemple du jour hors d'une facture
  await encart.locator('[data-role="choix-reglage"][data-mode="manuel"] input').check();
  await encart.locator('[data-action="enregistrer-reglage-ia"]').click();
  await expect(encart.locator('[data-role="message-reglage-ia"]')).toContainText('✓ Réglage enregistré.');
  await expect(ligne.locator('[data-role="etoile-ia"]')).toHaveAttribute('data-aspect', 'pointilles');
  expect(await page.evaluate(() => window.__regles.appels.filter((a) => a[0] === '/action/regles_regler').map((a) => a[1]))).toEqual([
    { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: '0000000b-0000-4000-8000-0000000000f2', case_code: 'chantier', mode: 'manuel', mode_attendu: 'sans_ia' }]);
});
