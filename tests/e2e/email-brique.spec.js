// Brique « e-mail » du socle (gabarit « fenêtre e-mail », PR E1) : rendue dans un vrai navigateur, montée SEULE sur une page vide avec un FAUX serveur
// (l'option `donnees` : aucun réseau, aucune base, aucun e-mail ne part). La brique n'est branchée sur aucun module dans cette PR.
// Un test par critère de la spec (§ 14, critères 1 à 13) ; captures dans tests/e2e/captures/email-brique/ (jamais commitées).
// Exemples inventés : adresses en « .test », MATERIAUX EXEMPLE, montants à partir de 100 €.
import { fileURLToPath } from 'node:url';
import { test, expect } from './outils.js';

const DOSSIER = fileURLToPath(new URL('./captures/email-brique/', import.meta.url));
const capturer = (page, nom) => page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' });

const BOITE = { ok: true, branche: true, de: 'achats@entreprise-exemple.test', restant_aujourd_hui: 50 };
const MESSAGE = ['Bonjour,', 'Nous avons relevé une hausse sur cet article.', 'CIMENT GRIS SAC 35 KG (réf. CIM-35)', 'Prix de référence : 9,80 € le sac, facture FA-2026-0031 du 12/03/26', 'Avoir demandé : 116,00 € HT'].join('\n');
const PIECES = [
  { id: 'f1', nom: 'FA-2026-0031 du 12/03/26', taille: 410 * 1024 },
  { id: 'f2', nom: 'FA-2026-0088 du 03/07/26', taille: 380 * 1024 },
  { id: 'f3', nom: 'FA-2026-0142 du 31/10/26', taille: 420 * 1024 },
];
const BASE = {
  depart: { a: ['commercial@exemple.test'], cc: [], objet: 'Hausse de prix : demande d’avoir de 116,00 € HT', message: MESSAGE },
  pieces: PIECES,
  reponses: [{ etat: 'parti', refusees: [], metier: 'fait' }],
};
const Mo = 1024 * 1024;
const fichier = (name, octets, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.alloc(Math.round(octets), 7) });

/** Une page vide servie par le serveur de test, avec les feuilles communes de l'appli (thème sombre, comme l'appli par défaut) et une zone de 660 px (la largeur d'une fenêtre). */
async function pageVide(page) {
  await page.goto('/robots.txt');
  await page.setContent(`<!doctype html><html lang="fr" data-theme="sombre"><head><meta charset="utf-8">
    <link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/os.css"><link rel="stylesheet" href="/css/crm.css"></head>
    <body><main id="zone" style="max-width:660px;padding:24px"></main></body></html>`);
}

/**
 * Monte la brique avec le faux serveur. `cfg` (sérialisable) :
 *  - etat : la réponse de `courriel_etat` (défaut : boîte branchée) ; 'panne' : le premier appel échoue
 *  - reponses : la file des réponses de `courriel_envoyer` (la dernière se répète) : { etat: 'parti' | … } ou { refus: '<code fermé>' } ou { coupure: true } (erreur sans code)
 *  - attente : durée d'un envoi (ms) ; depart, pieces (`sansVoir` : pas de « voir »), connues (adresses déjà en contact), agence, empechement, lienBrancher
 *  - fenetre : la brique seule dans sa fenêtre (sinon posée dans la page)
 * Les appels sont notés dans window.__appels ; window.__depart et window.__empechement se changent pendant le test.
 */
async function monter(page, cfg = {}) {
  await pageVide(page);
  await page.evaluate(async (c) => {
    const { creerBriqueEmail, ouvrirFenetreEmail } = await import('/js/os/email-brique.js');
    const appels = { etat: 0, envoyer: [], copier: [], apresEnvoi: [], garder: [], voir: [], telecharger: [], fermer: 0 };
    window.__appels = appels;
    window.__depart = c.depart;
    window.__empechement = c.empechement ?? null;
    const reponses = [...(c.reponses ?? [])];
    const options = {
      usage: 'essai',
      cible: { sujet: 'sujet-1' },
      depart: () => window.__depart,
      suggestions: () => ['commercial@exemple.test', 'compta@exemple.test'],
      piecesProposees: () => (c.pieces ?? []).map((p) => ({ ...p, voir: c.sansVoir ? undefined : () => { appels.voir.push(p.id); }, telecharger: () => { appels.telecharger.push(p.id); } })),
      empechement: () => window.__empechement,
      copier: (valeurs) => { appels.copier.push(valeurs); },
      apresEnvoi: (r) => { appels.apresEnvoi.push(r); },
      proposerContact: c.sansContacts ? undefined : (adresse) => ((c.connues ?? ['commercial@exemple.test']).includes(adresse) ? null
        : { nom: 'MATERIAUX EXEMPLE', agence: c.agence ?? null, garder: async (a) => { appels.garder.push(a); if (c.garderEnPanne && appels.garder.length === 1) throw new Error('panne'); } }),
      aideAdresse: 'Tape l’adresse du fournisseur.',
      lienBrancher: c.lienBrancher ? { href: '#/reglages' } : null,
      donnees: {
        etat: async () => {
          appels.etat += 1;
          if (c.etat === 'panne' && appels.etat === 1) throw new Error('panne');
          return c.etat && c.etat !== 'panne' ? c.etat : { ok: true, branche: true, de: 'achats@entreprise-exemple.test', restant_aujourd_hui: 50 };
        },
        envoyer: async (demande) => {
          appels.envoyer.push(demande);
          await new Promise((r) => { setTimeout(r, c.attente ?? 120); });
          const r = reponses.length > 1 ? reponses.shift() : reponses[0];
          if (r.refus) throw Object.assign(new Error('Refus du faux serveur'), { codeServeur: r.refus });
          if (r.coupure) throw new Error('Coupure du faux réseau');
          return { ok: true, ...r, ...(r.etat === 'parti' || r.etat === 'deja_parti' ? { parti_le: r.parti_le ?? new Date().toISOString() } : {}) };
        },
      },
    };
    if (c.fenetre) { window.__fenetre = 'ouverte'; ouvrirFenetreEmail({ ...options, titre: 'Préparer l’e-mail' }).then((r) => { window.__fenetre = r; }); }
    else {
      const el = creerBriqueEmail({ ...options, fermer: () => { appels.fermer += 1; } });
      document.getElementById('zone').append(el);
      window.__brique = el.brique;
    }
  }, cfg);
  await page.waitForFunction(() => [...document.styleSheets].some((s) => (s.href || '').endsWith('/css/email.css')));
  await expect(brique(page)).not.toHaveAttribute('data-etat', 'chargement');
}

const brique = (page) => page.locator('[data-role="brique-email"]');
const envoyer = (page) => page.locator('[data-action="envoyer-email"]');
const copier = (page) => page.locator('[data-action="copier-email"]');
const champA = (page) => page.locator('[data-champ="destinataire-email"]');
const objet = (page) => page.locator('[data-champ="objet-email"]');
const message = (page) => page.locator('[data-champ="message-email"]');
const raison = (page) => page.locator('[data-zone="raison-email"]');
const resultat = (page) => page.locator('[data-zone="resultat-email"]');
const pieces = (page) => page.locator('[data-zone="pieces-email"]');
const titrePieces = (page) => page.locator('[data-valeur="titre-pieces-email"]');
const puces = (page) => page.locator('[data-zone="destinataires-email"] .puce-adresse');
const appels = (page) => page.evaluate(() => window.__appels);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Le bouton est jaune plein (la couleur d'action de la charte), pas en contour. */
const estJaune = async (bouton) => expect(bouton).toHaveClass(/bouton-principal/);

test('1 la brique montre, dans l’ordre : « De : », « À », « Cc », la case de copie, « Objet », le message, « Pièces jointes », « Envoyer » et « Copier » (à comparer au dessin)', async ({ page }) => {
  await monter(page, BASE);
  await expect(page.locator('[data-zone="de-email"]')).toHaveText('De :achats@entreprise-exemple.test');
  await expect(puces(page)).toHaveText(['commercial@exemple.test']);
  await expect(page.locator('[data-zone="copie-a-moi-email"]')).toHaveText('M’envoyer une copie (achats@entreprise-exemple.test)');
  await expect(page.locator('[data-champ="copie-a-moi-email"]')).toBeChecked();
  await expect(objet(page)).toHaveValue('Hausse de prix : demande d’avoir de 116,00 € HT');
  await expect(message(page)).toHaveValue(MESSAGE);
  await expect(titrePieces(page)).toHaveText('Pièces jointes (3) · total 1,2 Mo');
  await expect(page.locator('[data-valeur="maximum-pieces-email"]')).toHaveText('10 Mo au plus');
  await expect(pieces(page).locator('li')).toHaveText(['FA-2026-0031 du 12/03/26 · 410 Kovoir', 'FA-2026-0088 du 03/07/26 · 380 Kovoir', 'FA-2026-0142 du 31/10/26 · 420 Kovoir']);
  // L'ordre à l'écran, de haut en bas ; « Cc » est sur la ligne de « À », à droite ; « Copier » à droite de « Envoyer ».
  const boites = {};
  for (const [nom, cible] of Object.entries({
    de: page.locator('[data-zone="de-email"]'), a: champA(page), cc: page.locator('[data-action="ajouter-copie-email"]'), copie: page.locator('[data-zone="copie-a-moi-email"]'),
    objet: objet(page), message: message(page), pieces: pieces(page), envoyer: envoyer(page), copier: copier(page),
  })) boites[nom] = await cible.boundingBox();
  const ordre = ['de', 'a', 'copie', 'objet', 'message', 'pieces', 'envoyer'];
  for (let i = 1; i < ordre.length; i++) expect(boites[ordre[i]].y, `${ordre[i]} sous ${ordre[i - 1]}`).toBeGreaterThan(boites[ordre[i - 1]].y);
  expect(Math.abs(boites.cc.y - boites.a.y)).toBeLessThan(20);
  expect(boites.cc.x).toBeGreaterThan(boites.a.x);
  expect(Math.abs(boites.copier.y - boites.envoyer.y)).toBeLessThan(4);
  expect(boites.copier.x).toBeGreaterThan(boites.envoyer.x + boites.envoyer.width - 1);
  // Un seul bouton jaune : « Envoyer » ; « Copier » en contour ; aucune raison écrite quand tout est prêt.
  await expect(envoyer(page)).toBeEnabled();
  await estJaune(envoyer(page));
  await expect(copier(page)).toHaveClass(/bouton-secondaire/);
  await expect(brique(page).locator('.bouton-principal:visible')).toHaveCount(1);
  await expect(raison(page)).toBeHidden();
  await expect(page.locator('[data-action="fermer-email"]')).toBeHidden();
  await page.mouse.move(0, 0);
  await capturer(page, '01-pret');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, '01-pret-theme-clair');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  // « Cc » ouvre la ligne Copie ; une adresse déjà dans « À » y est refusée.
  await page.locator('[data-action="ajouter-copie-email"]').click();
  const champCc = page.locator('[data-champ="copie-email"]');
  await champCc.fill('commercial@exemple.test');
  await champCc.press('Enter');
  await expect(page.locator('[data-erreur="copie-email"]')).toHaveText('Cette adresse est déjà dans « À ».');
  await champCc.fill('compta@exemple.test');
  await champCc.press('Enter');
  await expect(page.locator('[data-zone="copie-email"] .puce-adresse')).toHaveText(['compta@exemple.test']);
});

test('2 « À » vide : champ ouvert, « Envoyer » gris avec « Ajoute au moins une adresse. » ; une adresse tapée l’allume', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: [] } });
  await expect(puces(page)).toHaveCount(0);
  await expect(champA(page)).toBeVisible();
  await expect(champA(page)).toBeEditable();
  await expect(page.locator('[data-zone="aide-adresse-email"]')).toHaveText('Tape l’adresse du fournisseur.');
  await expect(envoyer(page)).toBeDisabled();
  await expect(raison(page)).toHaveText('Ajoute au moins une adresse.');
  await capturer(page, '02-a-vide');
  // « Copier » marche sans adresse.
  await copier(page).click();
  await expect.poll(async () => (await appels(page)).copier.length).toBe(1);
  expect((await appels(page)).copier[0].message).toBe(MESSAGE);
  // Dès qu'une adresse est tapée, « Envoyer » s'allume ; Entrée en fait une puce.
  await champA(page).pressSequentially('achats@exemple.test');
  await expect(envoyer(page)).toBeEnabled();
  await expect(raison(page)).toBeHidden();
  await champA(page).press('Enter');
  await expect(puces(page)).toHaveText(['achats@exemple.test']);
  await expect(page.locator('[data-zone="aide-adresse-email"]')).toBeHidden();
  await expect(envoyer(page)).toBeEnabled();
  // La puce retirée : de nouveau gris, avec sa raison. La raison de l'appelant passe d'abord.
  await page.locator('[data-action="retirer-destinataire-email"]').click();
  await expect(envoyer(page)).toBeDisabled();
  await expect(raison(page)).toHaveText('Ajoute au moins une adresse.');
  await page.evaluate(() => { window.__empechement = 'Coche au moins un article.'; window.__brique.rafraichir(); });
  await expect(raison(page)).toHaveText('Coche au moins un article.');
  expect((await appels(page)).envoyer).toEqual([]);
});

test('2 une adresse tapée sans Entrée part quand même : le clic sur « Envoyer » l’ajoute', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: [] } });
  await champA(page).pressSequentially('achats@exemple.test');
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé à achats@exemple.test');
  expect((await appels(page)).envoyer[0].a).toEqual(['achats@exemple.test']);
});

test('3 une adresse mal formée est refusée dans le champ, avec sa phrase ; la 11ᵉ adresse aussi', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: [] } });
  await champA(page).pressSequentially('pas-une-adresse');
  await champA(page).press('Enter');
  await expect(page.locator('[data-erreur="destinataire-email"]')).toHaveText('« pas-une-adresse » n’est pas une adresse e-mail valide.');
  await expect(champA(page)).toHaveValue('pas-une-adresse');
  await expect(puces(page)).toHaveCount(0);
  // « Envoyer » avec cette adresse refusée dans le champ : rien ne part, la phrase reste.
  await envoyer(page).click({ force: true });
  expect((await appels(page)).envoyer).toEqual([]);
  await expect(page.locator('[data-erreur="destinataire-email"]')).toBeVisible();
  await capturer(page, '03-adresse-refusee');
  // Une adresse avec un retour à la ligne ou un en-tête glissé n'entre jamais telle quelle.
  await champA(page).fill('');
  // Onze adresses collées d'un coup : dix puces, la onzième est refusée avec la phrase du maximum.
  await champA(page).fill(Array.from({ length: 11 }, (_, i) => `a${i + 1}@exemple.test`).join(', '));
  await expect(puces(page)).toHaveCount(10);
  await expect(page.locator('[data-erreur="destinataire-email"]')).toHaveText('10 adresses : c’est le maximum.');
  await expect(page.locator('[data-valeur="plafond-destinataire-email"]')).toHaveText('10 adresses : c’est le maximum.');
  await expect(champA(page)).toBeHidden();
  await capturer(page, '03-onzieme-adresse');
});

test('4 objet et message retouchés partent tels quels dans la demande ; un objet retouché n’est pas écrasé par `depart()`', async ({ page }) => {
  await monter(page, BASE);
  // Pas retouché : l'objet suit l'appelant (une case cochée change le total).
  await page.evaluate(() => { window.__depart = { ...window.__depart, objet: 'Hausse de prix : demande d’avoir de 232,00 € HT' }; window.__brique.rafraichir(); });
  await expect(objet(page)).toHaveValue('Hausse de prix : demande d’avoir de 232,00 € HT');
  // Retouché : il n'est plus écrasé.
  await objet(page).fill('Hausse sur le ciment : merci de corriger');
  await message(page).fill('Bonjour,\n\nPeux-tu regarder cette hausse ?\n\nMerci');
  await page.evaluate(() => { window.__depart = { ...window.__depart, objet: 'Hausse de prix', message: 'Texte refait par l’appli' }; window.__brique.rafraichir(); });
  await expect(objet(page)).toHaveValue('Hausse sur le ciment : merci de corriger');
  await expect(message(page)).toHaveValue('Bonjour,\n\nPeux-tu regarder cette hausse ?\n\nMerci');
  // Vide : « Envoyer » gris avec sa phrase ; l'objet tient sur une ligne (un retour à la ligne collé devient un espace) et sur 200 caractères.
  await objet(page).fill('');
  await expect(envoyer(page)).toBeDisabled();
  await expect(raison(page)).toHaveText('Écris un objet.');
  await objet(page).fill('Hausse sur le ciment : merci de corriger');
  await message(page).fill('   ');
  await expect(raison(page)).toHaveText('Écris un message.');
  await message(page).fill('Bonjour,\n\nPeux-tu regarder cette hausse ?\n\nMerci');
  await expect(objet(page)).toHaveAttribute('maxlength', '200');
  await expect(message(page)).toHaveAttribute('maxlength', '20000');
  await page.locator('[data-champ="copie-a-moi-email"]').uncheck();
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé à commercial@exemple.test');
  const { envoyer: demandes } = await appels(page);
  expect(demandes).toHaveLength(1);
  expect(demandes[0]).toMatchObject({
    usage: 'essai', cible: { sujet: 'sujet-1' }, a: ['commercial@exemple.test'], cc: [], copie_a_moi: false,
    objet: 'Hausse sur le ciment : merci de corriger', message: 'Bonjour,\n\nPeux-tu regarder cette hausse ?\n\nMerci', pieces_proposees: ['f1', 'f2', 'f3'], pieces_ajoutees: [], renvoyer: false,
  });
  expect(demandes[0].demande_id).toMatch(UUID);
  expect(Object.keys(demandes[0]).sort()).toEqual(['a', 'cc', 'cible', 'copie_a_moi', 'demande_id', 'message', 'objet', 'pieces_ajoutees', 'pieces_proposees', 'renvoyer', 'usage']);
});

test('4 « Refaire le texte » de l’appelant refait l’objet et le message, même retouchés', async ({ page }) => {
  await monter(page, BASE);
  await objet(page).fill('Mon objet');
  await message(page).fill('Mon texte');
  await page.evaluate(() => { window.__depart = { ...window.__depart, objet: 'Hausse de prix', message: 'Texte refait' }; window.__brique.rafraichir({ refaire: true }); });
  await expect(objet(page)).toHaveValue('Hausse de prix');
  await expect(message(page)).toHaveValue('Texte refait');
});

test('5 retirer une pièce proposée : elle n’est plus dans la demande ; « remettre » la remet', async ({ page }) => {
  await monter(page, { ...BASE, pieces: [...PIECES, { id: 'f4', nom: 'FA-2026-0150 du 02/11/26', sansFichier: true }], reponses: [{ refus: 'boite_injoignable' }, { etat: 'parti', refusees: [], metier: 'fait' }] });
  // Facture sans fichier : la ligne le dit, sans croix ni « voir » ; elle ne sera pas jointe.
  const sansFichier = pieces(page).locator('li[data-id="f4"]');
  await expect(sansFichier).toHaveText('FA-2026-0150 du 02/11/26Pas de fichier pour cette facture');
  await expect(sansFichier.locator('button')).toHaveCount(0);
  await expect(titrePieces(page)).toHaveText('Pièces jointes (3) · total 1,2 Mo');
  // « voir » ouvre le PDF (geste de l'appelant).
  await pieces(page).locator('li[data-id="f1"] [data-action="voir-piece-email"]').click();
  expect((await appels(page)).voir).toEqual(['f1']);
  // Retirer : gris barré, « remettre », le total est recompté.
  await pieces(page).locator('li[data-id="f2"] [data-action="retirer-piece-email"]').click();
  const retiree = pieces(page).locator('li[data-id="f2"]');
  await expect(retiree).toHaveAttribute('data-etat', 'retiree');
  await expect(retiree.locator('.email-piece-nom')).toHaveCSS('text-decoration-line', 'line-through');
  await expect(retiree.locator('[data-action="remettre-piece-email"]')).toHaveText('remettre');
  await expect(titrePieces(page)).toHaveText('Pièces jointes (2) · total 830 Ko');
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('La boîte d’envoi ne répond pas.');
  expect((await appels(page)).envoyer[0].pieces_proposees).toEqual(['f1', 'f3']);
  // Après l'échec la pièce est toujours retirée (rien n'a bougé) ; « remettre » la remet dans la demande suivante.
  await expect(retiree).toHaveAttribute('data-etat', 'retiree');
  await retiree.locator('[data-action="remettre-piece-email"]').click();
  await expect(pieces(page).locator('li[data-id="f2"]')).toHaveAttribute('data-etat', 'jointe');
  await expect(titrePieces(page)).toHaveText('Pièces jointes (3) · total 1,2 Mo');
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé');
  expect((await appels(page)).envoyer[1].pieces_proposees).toEqual(['f1', 'f2', 'f3']);
});

test('5 taille inconnue : « total : au moins … », jamais un chiffre inventé ; aucune pièce proposée : « Pièces jointes (0) » et « + Ajouter un fichier » seuls', async ({ page }) => {
  await monter(page, { ...BASE, pieces: [PIECES[0], { id: 'f2', nom: 'FA-2026-0088 du 03/07/26', taille: null }] });
  await expect(titrePieces(page)).toHaveText('Pièces jointes (2) · total : au moins 410 Ko');
  await expect(pieces(page).locator('li[data-id="f2"] .email-piece-nom')).toHaveText('FA-2026-0088 du 03/07/26');
  await monter(page, { ...BASE, pieces: [] });
  await expect(titrePieces(page)).toHaveText('Pièces jointes (0)');
  await expect(pieces(page).locator('li')).toHaveCount(0);
  await expect(page.locator('[data-action="ajouter-fichier-email"]')).toHaveText('+ Ajouter un fichier');
  await capturer(page, '05-aucune-piece');
});

test('6 ajouter deux fichiers permis : deux lignes, le total est recompté ; un fichier `.zip` est refusé avec sa phrase', async ({ page }) => {
  await monter(page, BASE);
  const photo = fichier('photo-bon-de-livraison.jpg', 1.3 * Mo, 'image/jpeg');
  const tableau = { name: 'releve.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('contenu du tableau à 100,00 €') };
  // Le choix de fichiers s'ouvre par le bouton ; il accepte plusieurs fichiers et seulement les types permis.
  const choix = page.waitForEvent('filechooser');
  await page.locator('[data-action="ajouter-fichier-email"]').click();
  const selecteur = await choix;
  expect(selecteur.isMultiple()).toBe(true);
  await expect(page.locator('[data-champ="fichiers-email"]')).toHaveAttribute('accept', '.pdf,.jpg,.jpeg,.png,.xlsx,.docx,.csv,.txt');
  await selecteur.setFiles([photo, tableau]);
  const ajoutees = pieces(page).locator('li[data-piece="ajoutee"]');
  await expect(ajoutees).toHaveCount(2);
  await expect(ajoutees.nth(0)).toHaveText('photo-bon-de-livraison.jpg · 1,3 Moajoutée');
  await expect(ajoutees.nth(1)).toContainText('releve.xlsx · 1 Ko');
  await expect(ajoutees.nth(0).locator('[data-action="voir-piece-email"]')).toHaveCount(0); // pas de « voir » : le fichier est sur l'ordinateur
  await expect(titrePieces(page)).toHaveText('Pièces jointes (5) · total 2,5 Mo');
  // Un .zip : refusé tout de suite, rien n'est ajouté.
  await page.locator('[data-champ="fichiers-email"]').setInputFiles(fichier('archive.zip', 2000, 'application/zip'));
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveText('Ce type de fichier ne peut pas être joint.');
  await expect(ajoutees).toHaveCount(2);
  // Un fichier vide : refusé.
  await page.locator('[data-champ="fichiers-email"]').setInputFiles({ name: 'vide.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveText('Ce fichier est vide.');
  await expect(ajoutees).toHaveCount(2);
  // Glisser un fichier sur le bloc l'ajoute aussi.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Bon de livraison du 12/03/26'], 'note.txt', { type: 'text/plain' }));
    document.querySelector('[data-zone="pieces-email"]').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(ajoutees).toHaveCount(3);
  await expect(page.locator('[data-erreur="pieces-email"]')).toBeHidden();
  // Une pièce proposée retirée et une pièce ajoutée : la capture du dessin « on retire, on ajoute ».
  await ajoutees.nth(2).locator('[data-action="retirer-ajoutee-email"]').click();
  await ajoutees.nth(1).locator('[data-action="retirer-ajoutee-email"]').click();
  await pieces(page).locator('li[data-id="f2"] [data-action="retirer-piece-email"]').click();
  await page.mouse.move(0, 0);
  await capturer(page, '06-pieces-une-retiree-une-ajoutee');
  // Les pièces ajoutées partent dans la demande, en base64 ; les proposées par leur identifiant seulement.
  await page.locator('[data-champ="fichiers-email"]').setInputFiles(tableau);
  await expect(ajoutees).toHaveCount(2);
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé');
  const d = (await appels(page)).envoyer[0];
  expect(d.pieces_proposees).toEqual(['f1', 'f3']);
  expect(d.pieces_ajoutees.map((p) => p.nom)).toEqual(['photo-bon-de-livraison.jpg', 'releve.xlsx']);
  expect(d.pieces_ajoutees[1].contenu).toBe(tableau.buffer.toString('base64'));
  expect(d.pieces_ajoutees[0].contenu.length).toBe(photo.buffer.toString('base64').length);
});

test('6 dix pièces au plus : la onzième est refusée avec « 10 pièces : c’est le maximum. »', async ({ page }) => {
  await monter(page, BASE);
  await page.locator('[data-champ="fichiers-email"]').setInputFiles(Array.from({ length: 8 }, (_, i) => fichier(`photo-${i + 1}.png`, 2000, 'image/png')));
  await expect(pieces(page).locator('li[data-piece="ajoutee"]')).toHaveCount(7);
  await expect(titrePieces(page)).toContainText('Pièces jointes (10)');
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveText('10 pièces : c’est le maximum.');
  await expect(envoyer(page)).toBeEnabled();
});

test('7 total au-delà de 10 Mo : « Envoyer » gris, phrase avec le poids ; retirer une pièce le rallume', async ({ page }) => {
  await monter(page, { ...BASE, pieces: [] });
  await page.locator('[data-champ="fichiers-email"]').setInputFiles([fichier('plans-1.pdf', 6.2 * Mo, 'application/pdf'), fichier('plans-2.pdf', 6.2 * Mo, 'application/pdf')]);
  const ajoutees = pieces(page).locator('li[data-piece="ajoutee"]');
  await expect(ajoutees).toHaveCount(2);
  await expect(envoyer(page)).toBeDisabled();
  await expect(raison(page)).toHaveText('Trop lourd : 12,4 Mo, 10 Mo au plus. Retire une pièce.');
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveText('Trop lourd : 12,4 Mo, 10 Mo au plus. Retire une pièce.');
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveClass(/email-limite/); // une limite : en gris avec « i », pas en rouge
  await capturer(page, '07-trop-lourd');
  await envoyer(page).click({ force: true });
  expect((await appels(page)).envoyer).toEqual([]);
  await ajoutees.nth(0).locator('[data-action="retirer-ajoutee-email"]').click();
  await expect(envoyer(page)).toBeEnabled();
  await expect(raison(page)).toBeHidden();
  await expect(titrePieces(page)).toHaveText('Pièces jointes (1) · total 6,2 Mo');
  // Un seul fichier de plus de 10 Mo n'est même pas lu.
  await page.locator('[data-champ="fichiers-email"]').setInputFiles(fichier('enorme.pdf', 10.5 * Mo, 'application/pdf'));
  await expect(page.locator('[data-erreur="pieces-email"]')).toHaveText('Trop lourd : 10,5 Mo, 10 Mo au plus.');
  await expect(ajoutees).toHaveCount(1);
});

test('8 double clic sur « Envoyer » : une seule demande ; deux demandes portent le même numéro tant qu’aucun échec certain n’est revenu', async ({ page }) => {
  await monter(page, { ...BASE, attente: 500, reponses: [{ coupure: true }, { refus: 'boite_injoignable' }, { etat: 'parti', refusees: [], metier: 'fait' }] });
  await envoyer(page).dblclick();
  // Pendant l'envoi : tout est grisé, « Envoi en cours… », un clic de plus ne fait rien.
  await expect(page.locator('[data-zone="en-cours-email"]')).toHaveText('Envoi en cours…');
  await expect(envoyer(page)).toBeDisabled();
  await expect(copier(page)).toBeDisabled();
  await expect(objet(page)).not.toBeEditable();
  await expect(message(page)).not.toBeEditable();
  await expect(champA(page)).toBeDisabled();
  await expect(page.locator('[data-action="ajouter-fichier-email"]')).toBeDisabled();
  await page.evaluate(() => { document.querySelector('[data-action="envoyer-email"]').click(); });
  await expect(resultat(page)).toContainText('On ne sait pas si l’e-mail est parti.');
  let demandes = (await appels(page)).envoyer;
  expect(demandes).toHaveLength(1);
  // Coupure sans code : on ne sait pas si la demande est arrivée. La suivante porte le MÊME numéro (le serveur ne l'accepte qu'une fois).
  await expect(envoyer(page)).toBeEnabled();
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('La boîte d’envoi ne répond pas.');
  demandes = (await appels(page)).envoyer;
  expect(demandes).toHaveLength(2);
  expect(demandes[0].demande_id).toMatch(UUID);
  expect(demandes[1].demande_id).toBe(demandes[0].demande_id);
  // Échec certain (« rien n'est parti ») : le numéro change.
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé');
  demandes = (await appels(page)).envoyer;
  expect(demandes).toHaveLength(3);
  expect(demandes[2].demande_id).toMatch(UUID);
  expect(demandes[2].demande_id).not.toBe(demandes[0].demande_id);
  expect(demandes.map((d) => d.renvoyer)).toEqual([false, false, false]);
});

test('8 réponse perdue : « on ne sait pas », même numéro de demande à l’essai suivant, qui apprend que l’e-mail est déjà parti', async ({ page }) => {
  await monter(page, { ...BASE, reponses: [{ coupure: true }, { etat: 'deja_parti' }] });
  await envoyer(page).click();
  await expect(resultat(page).locator('[data-ton="attention"]')).toHaveText('On ne sait pas si l’e-mail est parti. Réessaie sans fermer cette fenêtre : il ne partira pas deux fois.');
  await expect(resultat(page)).not.toContainText('n’a pas pu partir');
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('Cet e-mail est déjà parti');
  await expect(envoyer(page)).toBeHidden();
  const demandes = (await appels(page)).envoyer;
  expect(demandes).toHaveLength(2);
  expect(demandes[1].demande_id).toBe(demandes[0].demande_id);
  expect(demandes[1].renvoyer).toBe(false);
});

test('8 même e-mail dans les 10 minutes : « Renvoyer quand même ? » ; « Renvoyer » repart avec l’accord, « Ne pas renvoyer » n’envoie rien', async ({ page }) => {
  await monter(page, { ...BASE, reponses: [{ etat: 'a_confirmer', minutes: 3 }, { etat: 'a_confirmer', minutes: 3 }, { etat: 'parti', refusees: [], metier: 'fait' }] });
  await envoyer(page).click();
  await expect(resultat(page)).toHaveText('Un e-mail est déjà parti à cette adresse il y a 3 minutes. Renvoyer quand même ?');
  await expect(resultat(page).locator('[data-ton="attention"]')).toBeVisible();
  await expect(envoyer(page)).toBeDisabled(); // la réponse se donne par les deux boutons de la question
  await expect(brique(page).locator('.bouton-principal:visible')).toHaveCount(1);
  await capturer(page, '08-renvoyer-quand-meme');
  await page.locator('[data-action="ne-pas-renvoyer-email"]').click();
  await expect(resultat(page)).toBeHidden();
  await expect(envoyer(page)).toBeEnabled();
  expect((await appels(page)).envoyer).toHaveLength(1);
  await envoyer(page).click();
  await expect(page.locator('[data-action="renvoyer-email"]')).toBeVisible();
  await page.locator('[data-action="renvoyer-email"]').click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé à commercial@exemple.test');
  const demandes = (await appels(page)).envoyer;
  expect(demandes.map((d) => d.renvoyer)).toEqual([false, false, true]);
  await expect(page.locator('[data-zone="question-email"]')).toBeHidden();
});

test('8 « incertain » : « Envoyer » demande une confirmation avant de renvoyer ; refusée, rien ne part', async ({ page }) => {
  await monter(page, { ...BASE, reponses: [{ etat: 'incertain' }, { etat: 'parti', refusees: [], metier: 'fait' }] });
  await envoyer(page).click();
  await expect(resultat(page).locator('[data-ton="attention"]')).toHaveText('On ne sait pas si l’e-mail est parti. Regarde dans ta boîte si tu as reçu la copie avant de renvoyer.');
  await expect(resultat(page).locator('[data-ton="attention"]')).toHaveCSS('color', await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--attention)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }));
  await expect(objet(page)).toHaveValue(BASE.depart.objet); // tout est gardé
  await capturer(page, '08-incertain');
  await envoyer(page).click();
  const confirmation = page.locator('.dialogue').filter({ hasText: 'Renvoyer l’e-mail ?' });
  await expect(confirmation).toContainText('Si tu as reçu la copie dans ta boîte, il est parti : ne le renvoie pas.');
  await confirmation.getByRole('button', { name: 'Annuler' }).click();
  await expect(confirmation).toHaveCount(0);
  expect((await appels(page)).envoyer).toHaveLength(1);
  await expect(envoyer(page)).toBeEnabled();
  await envoyer(page).click();
  await page.locator('.dialogue').getByRole('button', { name: 'Renvoyer' }).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé');
  const demandes = (await appels(page)).envoyer;
  expect(demandes).toHaveLength(2);
  expect(demandes[1].renvoyer).toBe(true);
  expect(demandes[1].demande_id).not.toBe(demandes[0].demande_id);
});

test('9 réponse « parti » : la phrase « ✓ E-mail envoyé à … », champs en lecture seule, pas de bouton « Annuler »', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: ['commercial@exemple.test', 'achats@exemple.test'] }, agence: 'Ville-Exemple' });
  await page.locator('[data-champ="fichiers-email"]').setInputFiles(fichier('photo.jpg', 3000, 'image/jpeg'));
  await expect(pieces(page).locator('li[data-piece="ajoutee"]')).toHaveCount(1);
  await envoyer(page).click();
  const ligne = resultat(page).locator('[data-ton="bon"]');
  await expect(ligne).toHaveText(/^✓ E-mail envoyé à commercial@exemple\.test, achats@exemple\.test, aujourd’hui à \d{1,2} h \d{2}\.$/);
  await expect(ligne).toHaveCSS('color', await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--succes)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }));
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
  // Lecture seule : adresses, objet, message, case, pièces.
  await expect(objet(page)).not.toBeEditable();
  await expect(message(page)).not.toBeEditable();
  await expect(champA(page)).toBeDisabled();
  await expect(page.locator('[data-action="retirer-destinataire-email"]').first()).toBeDisabled();
  await expect(page.locator('[data-champ="copie-a-moi-email"]')).toBeDisabled();
  await expect(pieces(page).locator('[data-action="retirer-piece-email"], [data-action="retirer-ajoutee-email"]')).toHaveCount(0);
  await expect(page.locator('[data-action="ajouter-fichier-email"]')).toBeHidden();
  await expect(pieces(page).locator('li')).toHaveCount(4); // ce qui est parti reste lisible
  // Le bouton devient « Fermer » : plus d'« Envoyer », plus de « Copier », jamais « Annuler ».
  await expect(envoyer(page)).toBeHidden();
  await expect(copier(page)).toBeHidden();
  await expect(page.locator('[data-action="fermer-email"]')).toHaveText('Fermer');
  await expect(brique(page).getByRole('button', { name: /Annuler/ })).toHaveCount(0);
  await expect(brique(page)).not.toContainText('Annuler');
  await expect(brique(page).locator('.bouton-principal:visible')).toHaveCount(0);
  // L'appelant est prévenu une fois ; la proposition de contact ne concerne que l'adresse inconnue de « À », avec l'agence donnée par l'appelant.
  const a = await appels(page);
  expect(a.apresEnvoi).toHaveLength(1);
  expect(a.apresEnvoi[0]).toMatchObject({ etat: 'parti', a: ['commercial@exemple.test', 'achats@exemple.test'], refusees: [], metier: 'fait' });
  const contact = page.locator('[data-zone="contacts-email"] [data-contact]');
  await expect(contact).toHaveCount(1);
  await expect(contact.locator('p').first()).toHaveText('Garder achats@exemple.test dans les contacts de MATERIAUX EXEMPLE (agence de Ville-Exemple) ?');
  await page.mouse.move(0, 0);
  await capturer(page, '09-envoye');
  expect((await appels(page)).garder).toEqual([]); // jamais ajouté tout seul
  await contact.locator('[data-action="garder-contact-email"]').click();
  await expect(contact).toHaveText('✓ achats@exemple.test est dans les contacts.');
  expect((await appels(page)).garder).toEqual(['achats@exemple.test']);
  await page.locator('[data-action="fermer-email"]').click();
  expect((await appels(page)).fermer).toBe(1);
  expect((await appels(page)).envoyer).toHaveLength(1);
});

test('9 « Non merci » n’écrit rien ; sans carnet de contacts (pas d’option), rien n’est proposé', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: ['achats@exemple.test'], cc: ['compta@exemple.test'] } });
  await envoyer(page).click();
  const contact = page.locator('[data-zone="contacts-email"] [data-contact]');
  await expect(contact).toHaveCount(1); // l'adresse de « Cc » n'est pas proposée
  await expect(contact.locator('p').first()).toHaveText('Garder achats@exemple.test dans les contacts de MATERIAUX EXEMPLE ?');
  await contact.locator('[data-action="refuser-contact-email"]').click();
  await expect(page.locator('[data-zone="contacts-email"]')).toBeHidden();
  expect((await appels(page)).garder).toEqual([]);
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: ['achats@exemple.test'] }, sansContacts: true });
  await envoyer(page).click();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé');
  await expect(page.locator('[data-zone="contacts-email"]')).toBeHidden();
});

test('9 parti sauf pour une adresse, geste métier refusé, « déjà parti » : chacun sa phrase et sa couleur', async ({ page }) => {
  await monter(page, { ...BASE, depart: { ...BASE.depart, a: ['commercial@exemple.test', 'x@exemple.test'] }, connues: [], reponses: [{ etat: 'parti', refusees: ['x@exemple.test'], metier: 'fait' }] });
  await envoyer(page).click();
  await expect(resultat(page).locator('[data-ton="attention"]')).toHaveText('✓ E-mail envoyé. Refusé par le serveur pour : x@exemple.test.');
  await expect(page.locator('[data-zone="contacts-email"] [data-contact]')).toHaveCount(1); // l'adresse refusée n'est pas proposée en contact
  await expect(page.locator('[data-contact="commercial@exemple.test"]')).toBeVisible();
  await monter(page, { ...BASE, reponses: [{ etat: 'parti', refusees: [], metier: 'refuse' }] });
  await envoyer(page).click();
  await expect(resultat(page).locator('[data-ton="attention"]')).toHaveText('✓ E-mail envoyé. Le contact n’a pas pu être noté : note-le avec « Noter un appel ».');
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
  await monter(page, { ...BASE, reponses: [{ etat: 'deja_parti' }] });
  await envoyer(page).click();
  await expect(resultat(page).locator('[data-ton="limite"]')).toHaveText(/Cet e-mail est déjà parti à \d{1,2} h \d{2}\.$/);
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
  await expect(envoyer(page)).toBeHidden();
  await expect(page.locator('[data-zone="contacts-email"]')).toBeHidden();
});

test('10 chaque code d’échec montre sa phrase ; adresses, objet, texte et pièces sont gardés', async ({ page }) => {
  const couleur = (variable) => page.evaluate((v) => { const s = document.createElement('span'); s.style.color = `var(${v})`; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, variable);
  // Les codes fermés et leurs phrases viennent de la logique de la brique (lue dans le navigateur : le lanceur de parcours ne charge pas les fichiers de js/).
  await pageVide(page);
  const refusParCode = await page.evaluate(async () => { const L = await import('/js/os/email-logique.js'); return [...L.CODES_DE_REFUS.map((c) => [c, L.lireRefus(c)]), ['coupure', L.lireRefus(undefined)]]; });
  expect(refusParCode.map(([c]) => c)).toEqual(['pas_branche', 'boite_refusee', 'boite_injoignable', 'envoi_refuse', 'plafond', 'adresse_refusee', 'piece_refusee', 'trop_lourd', 'texte_refuse', 'usage_refuse', 'autre', 'coupure']);
  for (const [code, refus] of refusParCode) {
    await monter(page, { ...BASE, reponses: [code === 'coupure' ? { coupure: true } : { refus: code }] });
    await page.locator('[data-action="ajouter-copie-email"]').click();
    await page.locator('[data-champ="copie-email"]').fill('compta@exemple.test,');
    await objet(page).fill(`Objet retouché (${code})`);
    await message(page).fill(`Texte retouché\n${code}`);
    await page.locator('[data-champ="fichiers-email"]').setInputFiles(fichier('photo.jpg', 3000, 'image/jpeg'));
    await pieces(page).locator('li[data-id="f2"] [data-action="retirer-piece-email"]').click();
    await envoyer(page).click();
    // La phrase, à sa place : sous le champ concerné, sinon dans la ligne de résultat.
    const ou = { adresses: '[data-erreur="adresses-email"]', pieces: '[data-erreur="pieces-email"]', texte: '[data-erreur="texte-email"]' }[refus.champ] ?? '[data-zone="resultat-email"] [data-ton]';
    await expect(page.locator(ou), code).toHaveText(refus.texte);
    await expect(page.locator(ou), code).toHaveCSS('color', await couleur({ limite: '--texte2', attention: '--attention' }[refus.ton] ?? '--retard'));
    await expect(resultat(page), code).toHaveAttribute('data-code', refus.code);
    if (!refus.champ) await expect(page.locator('[data-valeur="tout-est-garde-email"]'), code).toHaveText('Adresses, objet, texte et pièces sont gardés.');
    // Tout est gardé.
    await expect(puces(page), code).toHaveText(['commercial@exemple.test']);
    await expect(page.locator('[data-zone="copie-email"] .puce-adresse'), code).toHaveText(['compta@exemple.test']);
    await expect(objet(page), code).toHaveValue(`Objet retouché (${code})`);
    await expect(message(page), code).toHaveValue(`Texte retouché\n${code}`);
    await expect(pieces(page).locator('li[data-piece="ajoutee"]'), code).toHaveCount(1);
    await expect(pieces(page).locator('li[data-id="f2"]'), code).toHaveAttribute('data-etat', 'retiree');
    await expect(objet(page), code).toBeEditable();
    // « Envoyer » redevient actif ; quand l'envoi n'est pas possible d'ici, « Copier » devient le bouton jaune (un seul jaune).
    await expect(envoyer(page), code).toBeEnabled();
    await expect(brique(page).locator('.bouton-principal:visible'), code).toHaveCount(1);
    await estJaune(refus.repli ? copier(page) : envoyer(page));
    expect((await appels(page)).apresEnvoi, code).toEqual([]);
    if (code === 'boite_injoignable') { await page.mouse.move(0, 0); await capturer(page, '10-echec'); }
    if (code === 'plafond') { await page.mouse.move(0, 0); await capturer(page, '10-plafond'); }
    if (code === 'piece_refusee') { await page.mouse.move(0, 0); await capturer(page, '10-piece-refusee'); }
    // Un nouvel essai efface l'ancien message.
    await envoyer(page).click();
    await expect.poll(async () => (await appels(page)).envoyer.length, { message: code }).toBe(2);
  }
});

test('11 `courriel_etat` « pas branché » : pas de « De : », pas d’ajout de fichier, « Copier » en jaune, la phrase du § 8', async ({ page }) => {
  await monter(page, { ...BASE, etat: { ok: true, branche: false, de: null, restant_aujourd_hui: null }, pieces: [...PIECES, { id: 'f4', nom: 'FA-2026-0150 du 02/11/26', sansFichier: true }] });
  await expect(brique(page)).toHaveAttribute('data-etat', 'pas-branche');
  await expect(page.locator('[data-zone="de-email"]')).toBeHidden();
  await expect(page.locator('[data-zone="copie-a-moi-email"]')).toBeHidden();
  await expect(page.locator('[data-action="ajouter-fichier-email"]')).toBeHidden();
  await expect(envoyer(page)).toBeHidden();
  await estJaune(copier(page));
  await expect(brique(page).locator('.bouton-principal:visible')).toHaveCount(1);
  await expect(page.locator('[data-zone="etat-boite-email"]')).toHaveText('L’envoi depuis l’appli n’est pas branché dans cet espace.');
  await expect(page.locator('[data-action="brancher-boite-email"]')).toHaveCount(0); // seulement pour un titulaire (option de l'appelant)
  // « À », « Objet » et le message restent modifiables (on les recopie dans sa messagerie) ; les pièces se téléchargent une par une.
  await expect(champA(page)).toBeEditable();
  await objet(page).fill('Objet recopié');
  await expect(message(page)).toBeEditable();
  await expect(titrePieces(page)).toHaveText('Pièces à joindre (3)');
  await expect(pieces(page).locator('[data-action="telecharger-piece-email"]')).toHaveText(['↓ télécharger', '↓ télécharger', '↓ télécharger']);
  await expect(pieces(page).locator('[data-action="retirer-piece-email"]')).toHaveCount(0);
  await pieces(page).locator('li[data-id="f3"] [data-action="telecharger-piece-email"]').click();
  await copier(page).click();
  const a = await appels(page);
  expect(a.telecharger).toEqual(['f3']);
  expect(a.copier).toHaveLength(1);
  expect(a.copier[0]).toMatchObject({ a: ['commercial@exemple.test'], objet: 'Objet recopié', message: MESSAGE });
  expect(a.envoyer).toEqual([]);
  await page.mouse.move(0, 0);
  await capturer(page, '11-pas-branche');
  // Pour un titulaire : le lien vers les Réglages.
  await monter(page, { ...BASE, etat: { ok: true, branche: false, de: null, restant_aujourd_hui: null }, lienBrancher: true });
  await expect(page.locator('[data-action="brancher-boite-email"]')).toHaveText('Brancher la boîte d’envoi');
  await expect(page.locator('[data-action="brancher-boite-email"]')).toHaveAttribute('href', '#/reglages');
});

test('11 état de la boîte illisible : « Pas disponible pour l’instant. » + « Réessayer », « Copier » marche ; plafond du jour atteint : le même repli avec sa phrase', async ({ page }) => {
  await monter(page, { ...BASE, etat: 'panne' });
  await expect(brique(page)).toHaveAttribute('data-etat', 'indisponible');
  await expect(page.locator('[data-zone="etat-boite-email"]')).toHaveText('Pas disponible pour l’instant. Réessayer');
  await expect(envoyer(page)).toBeHidden();
  await copier(page).click();
  await expect.poll(async () => (await appels(page)).copier.length).toBe(1);
  await capturer(page, '11-indisponible');
  await page.locator('[data-action="reessayer-etat-email"]').click();
  await expect(brique(page)).toHaveAttribute('data-etat', 'pret');
  await expect(envoyer(page)).toBeEnabled();
  await expect(objet(page)).toHaveValue(BASE.depart.objet);
  await monter(page, { ...BASE, etat: { ...BOITE, restant_aujourd_hui: 0 } });
  await expect(page.locator('[data-zone="etat-boite-email"]')).toHaveText('Le maximum d’e-mails du jour est atteint pour cet espace. Utilise « Copier », ou réessaie demain.');
  await expect(envoyer(page)).toBeHidden();
  await estJaune(copier(page));
});

test('12 les deux habillages (posée, en fenêtre) rendent les mêmes champs', async ({ page }) => {
  /** Tout ce que la brique montre : champs, zones, boutons, avec leur texte ou leur valeur. */
  const inventaire = () => page.evaluate(() => [...document.querySelectorAll('[data-role="brique-email"] [data-champ], [data-role="brique-email"] [data-zone], [data-role="brique-email"] [data-action], [data-role="brique-email"] [data-valeur]')]
    .filter((el) => el.offsetParent !== null || el.type === 'file')
    .map((el) => `${el.tagName.toLowerCase()} ${el.dataset.champ ?? el.dataset.zone ?? el.dataset.action ?? el.dataset.valeur} | ${el.className} | ${'value' in el && el.type !== 'file' ? el.value : el.textContent.replace(/adr-\d+/g, '')}`));
  await monter(page, BASE);
  const posee = await inventaire();
  expect(posee.length).toBeGreaterThan(15);
  await monter(page, { ...BASE, fenetre: true });
  const fenetre = page.locator('.dialogue.dialogue-email');
  await expect(fenetre.locator('h2')).toHaveText('Préparer l’e-mail');
  await expect(fenetre.locator('[data-role="brique-email"]')).toBeVisible();
  expect(await inventaire()).toEqual(posee);
  // La fenêtre n'a aucun bouton à elle : ceux de la brique. Sur 1440 × 900, « Envoyer » est visible sans défiler.
  await expect(fenetre.locator('.dialogue-pied button')).toHaveCount(0);
  await expect(objet(page)).toBeFocused(); // « À » est rempli : le curseur est dans l'objet
  await expect(fenetre.locator('.bouton-principal:visible')).toHaveCount(1);
  const b = await envoyer(page).boundingBox();
  expect(b.y + b.height).toBeLessThan(900);
  await expect(envoyer(page)).toBeInViewport({ ratio: 1 });
  await page.mouse.move(0, 0);
  await capturer(page, '12-en-fenetre');
});

test('12 en fenêtre : rien ne la ferme pendant l’envoi ; après l’envoi « Fermer » la ferme et rend le résultat', async ({ page }) => {
  await monter(page, { ...BASE, fenetre: true, attente: 600 });
  const fenetre = page.locator('.dialogue.dialogue-email');
  await envoyer(page).click();
  await expect(page.locator('[data-zone="en-cours-email"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await fenetre.locator('.dialogue-tete [aria-label="Fermer"]').click({ force: true });
  await expect(fenetre).toBeVisible();
  await expect(resultat(page)).toContainText('✓ E-mail envoyé à commercial@exemple.test');
  await expect(fenetre.locator('[data-action="fermer-email"]')).toBeVisible();
  await capturer(page, '12-en-fenetre-envoye');
  await fenetre.locator('[data-action="fermer-email"]').click();
  await expect(fenetre).toHaveCount(0);
  const rendu = await page.evaluate(() => window.__fenetre);
  expect(rendu).toMatchObject({ etat: 'parti', a: ['commercial@exemple.test'] });
  expect((await appels(page)).envoyer).toHaveLength(1);
});

test('12 en fenêtre, fermée sans envoyer (Échap) : rien n’est parti, la fenêtre rend « rien »', async ({ page }) => {
  await monter(page, { ...BASE, fenetre: true });
  await page.keyboard.press('Escape');
  await expect(page.locator('.dialogue.dialogue-email')).toHaveCount(0);
  expect(await page.evaluate(() => window.__fenetre)).toBeNull();
  expect((await appels(page)).envoyer).toEqual([]);
});

test('13 la saisie d’adresses des devis, prise à son ancien chemin, garde son style sans la feuille des devis (les puces viennent de css/email.css)', async ({ page }) => {
  await pageVide(page);
  await page.evaluate(async () => {
    const { saisieAdresses } = await import('/js/modules/devis/saisie-adresses.js'); // l'ancien endroit : un renvoi d'une ligne
    const etat = { destinataires: ['client@exemple.test'], copie: [] };
    const s = saisieAdresses({ lire: (c) => etat[c], ecrire: (c, l) => { etat[c] = l; }, refus: () => null, plafond: () => ({ max: 1, texte: 'Une adresse au plus.' }) });
    document.getElementById('zone').append(s.element, Object.assign(document.createElement('textarea'), { className: 'champ champ-adresse', id: 'adresse-postale' }));
  });
  await page.waitForFunction(() => [...document.styleSheets].some((s) => (s.href || '').endsWith('/css/email.css')));
  expect(await page.evaluate(() => [...document.styleSheets].some((s) => (s.href || '').endsWith('/css/devis.css')))).toBe(false);
  expect(await page.locator('link[data-feuille-email]').count()).toBe(1);
  const puce = page.locator('.puce-adresse');
  await expect(puce).toHaveCSS('border-radius', '999px');
  await expect(puce).toHaveCSS('min-height', '32px');
  await expect(puce).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('.zone-adresses').first()).toHaveCSS('display', 'flex');
  await expect(page.locator('.zone-adresses').first()).toHaveCSS('border-top-width', '1px');
  // La phrase du plafond porte son propre gris, même sans `.texte-discret` des devis.
  const gris = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--texte2)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  await expect(page.locator('[data-valeur="plafond-destinataire"]')).toHaveText('Une adresse au plus.');
  await expect(page.locator('[data-valeur="plafond-destinataire"]')).toHaveCSS('color', gris);
  await expect(page.locator('[data-valeur="plafond-destinataire"]')).toHaveCSS('font-size', '13px');
  // Le champ d'adresse POSTALE des fiches porte le même nom de classe : la feuille ne lui retire ni son contour ni son fond.
  await expect(page.locator('#adresse-postale')).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('#adresse-postale')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});
