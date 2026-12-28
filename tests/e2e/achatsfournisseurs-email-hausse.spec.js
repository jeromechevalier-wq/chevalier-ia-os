// Gabarit « fenêtre e-mail », PR E5 (27/12/2026) : le bouton « Envoyer » dans la fenêtre « Contacter » d'un fournisseur (hausses de prix). Un test par critère : 30, 33, 34, 34b, 35, 36, 37
// (et 32 côté écran). Réseau SIMULÉ (window.__accesBase) : AUCUN e-mail ne part, la porte `courriel_envoyer` est jouée par tests/e2e/_faux-reseau-fiche-negociation.js.
// Données inventées : fournisseur, agences, contacts (adresses en « .test »), factures et montants (un avoir de 116,00 € : 20 × 3 € + 14 × 4 €). Ordinateur seulement.
// Captures : tests/e2e/captures/achatsfournisseurs-email-hausse/ (jamais commitées).
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, jour } from './outils.js';
import { neg, jeu, poserBase, ouvrirFiche, discussion, etatHausse, NOM_A } from './_faux-reseau-fiche-negociation.js';
import { poserFauxCarnets } from './_faux-carnets.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfournisseurs-email-hausse/', import.meta.url));
mkdirSync(DOSSIER, { recursive: true });
const esp = (s) => String(s).replace(/[\u202f\u00a0]/g, ' ');
const capturer = async (page, nom) => { await page.waitForTimeout(400); await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled' }); };

const BOITE = { ok: true, branche: true, de: 'contact@entreprise-exemple.test', restant_aujourd_hui: 50 };
/** L'enduit : 40 à 100 € (la référence), puis 20 à 103 € et 14 à 104 € = 116,00 € d'avoir ; trois factures citées. Le panneau n'a pas de carnet (« ⚠ à vérifier »). */
const ACHATS_ENDUIT = [
  { facture_id: 'fc-h0', numero: 'FA-2026-0488', date: '2026-05-05', prix: 100, quantite: 40 }, { facture_id: 'fc-h1', numero: 'FA-2026-0811', date: '2026-06-12', prix: 103, quantite: 20 },
  { facture_id: 'fc-h2', numero: 'FA-2026-1190', date: '2026-11-14', prix: 104, quantite: 14 },
];
const ARTICLES = { enduit: ['Enduit de façade gris 25 kg', 'EF-2504', 100, 104], panneau: ['Panneau isolant 120 × 40', 'PI-120', 100, 112] };
const AGENCES = [{ id: 'ag-1', fournisseur_id: 'f-a', nom_agence: 'Agence du Centre', ville: 'Villeneuve', actif: true }, { id: 'ag-2', fournisseur_id: 'f-a', nom_agence: 'Agence du Port', ville: 'Port-Vieux', actif: true }];
const contact = (id, nom, x = {}) => ({ id, fournisseur_id: 'f-a', nom, telephone: '04 00 00 00 02', email: `${id}@exemple.test`, principal: false, cree_le: `${jour(-20)}T09:00:00Z`, ...x });
/** Le siège (principal, sans agence), le port (autre agence), le centre (l'agence des trois factures citées). */
const CONTACTS = () => [contact('siege', 'Contact Siège', { principal: true }), contact('port', 'Contact Port', { etablissement_id: 'ag-2', cree_le: `${jour(-19)}T09:00:00Z` }), contact('centre', 'Contact Centre', { etablissement_id: 'ag-1', cree_le: `${jour(-18)}T09:00:00Z` })];

function jeuEmail(cles = ['enduit'], plus = {}) {
  const sans = { surcout_an: null, surcout_an_moyen: null, en_jeu_an: null, en_jeu_an_moyen: null };
  return {
    ...jeu(), totaux: [], journal: [], aDecider: [], articlesFournisseur: [], prixLignes: [{ date_prix: jour(-700) }], calculs: [],
    negociations: cles.map((k) => neg({ decision_id: `d-${k}`, article_fournisseur_id: k, designation: ARTICLES[k][0], reference_fournisseur: ARTICLES[k][1], unite_prix: 'u', depuis: jour(-1), jours_depuis: 1, prix_avant: ARTICLES[k][3], date_avant: '2026-11-14', ...sans })),
    discussions: cles.map((k) => discussion({ decision_id: `d-${k}`, article_fournisseur_id: k, etat: 'a_negocier', contacte_le: null, contacte_par: null, decide_le: `${jour(-1)}T09:00:00Z`, prix_decision: ARTICLES[k][3] })),
    haussesEtat: cles.map((k) => etatHausse(k, { prix_premier: ARTICLES[k][2], prix_dernier: ARTICLES[k][3], variation_pct: ARTICLES[k][3] - 100, a_traiter: false, decision: 'a_negocier' })),
    cartes: cles.map((k) => ({ article_fournisseur_id: k, quantite_periode: 100 })),
    contacts: CONTACTS(), agences: AGENCES, agencesFactures: { 'fc-h0': 'ag-1', 'fc-h1': 'ag-1', 'fc-h2': 'ag-1' },
    ...plus,
  };
}
const carnets = (cles = ['enduit']) => ({
  achats: { enduit: ACHATS_ENDUIT, panneau: [] },
  decisions: Object.fromEntries(cles.map((k) => [`d-${k}`, k === 'enduit' ? { article: 'enduit', date: '2026-06-12', facture_id: 'fc-h1' } : { article: k, sans: true }])),
  annuels: {}, chemins: { 'fc-h0': 'x/h0.pdf', 'fc-h1': 'x/h1.pdf', 'fc-h2': 'x/h2.pdf' },
});
const fen = (page) => page.locator('.nf-dialogue');
const brique = (page) => fen(page).locator('[data-role="brique-email"]');
const liste = (page) => page.locator('[data-role="negociation-fiche"]');
const puces = (page) => brique(page).locator('[data-zone="destinataires-email"] .puce-adresse');
const adresses = async (page) => puces(page).evaluateAll((l) => l.map((x) => x.dataset.adresse));
const actions = (page) => page.evaluate(() => window.__actions.map((a) => a.action));
const corpsDe = (page, nom) => page.evaluate((n) => window.__actions.filter((a) => a.action === n).map((a) => a.corps), nom);
const lecturesBoite = (page) => page.evaluate(() => (window.__courriel?.lectures ?? []).map((l) => l.action));
const deplier = async (page, cle) => { const d = fen(page).locator(`[data-role="repli-${cle}"]`); if (!(await d.evaluate((x) => x.open))) await d.locator('> summary').click(); };

/** Ouvre l'écran des négociations du fournisseur puis la fenêtre « Contacter ». `boite` : la réponse de `courriel_etat` (null : le faux réseau répond « pas branchée »). */
async function ouvrir(page, { donnees = jeuEmail(), c = carnets(), boite = BOITE, taille = { width: 1440, height: 900 }, contacter = true, lecteur = false } = {}) {
  await page.setViewportSize(taille);
  await page.addInitScript((b) => { window.__courriel = b ? { etat: b } : {}; }, boite);
  await poserFauxCarnets(page, c);
  await poserBase(page, donnees);
  await ouvrirFiche(page, NOM_A);
  await expect(liste(page).locator('[data-role="ecran-negociation"]')).toBeVisible();
  if (lecteur) await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  if (!contacter) return;
  await liste(page).locator('[data-action="contacter-groupe"]').click();
  await expect(fen(page).locator('[data-role="articles-contactes"]')).toBeVisible();
  if (boite?.branche) await expect(brique(page)).toHaveAttribute('data-etat', 'pret');
}
const envoyer = async (page) => {
  await brique(page).locator('[data-action="envoyer-email"]').click();
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
};

test('30 boîte branchée : la brique e-mail est DANS la fenêtre « Contacter », sous les cases ; « À », objet avec l’avoir, message et trois factures prêts ; « Envoyer » (seul bouton jaune) envoie et note le contact', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('.dialogue')).toHaveCount(1); // pas de deuxième fenêtre
  // De haut en bas : les cases, puis la brique (À, objet, message, pièces, boutons), puis les deux blocs repliés.
  const y = await Promise.all(['[data-role="articles-contactes"]', '[data-role="brique-email"]', '[data-role="repli-pour-toi"]', '[data-role="repli-contacts"]'].map(async (s) => (await fen(page).locator(s).boundingBox()).y));
  expect([...y].sort((a, b) => a - b)).toEqual(y);
  await expect(fen(page).locator('[data-role="destinataire"], [data-role="texte-contact"], [data-action="copier-texte"], [data-role="factures-citees"]')).toHaveCount(0); // la brique les remplace
  await expect(brique(page).locator('[data-valeur="de-email"]')).toHaveText(BOITE.de);
  expect(await adresses(page)).toEqual(['centre@exemple.test']);
  const objet = brique(page).locator('[data-champ="objet-email"]');
  expect(esp(await objet.inputValue())).toBe('Hausse de prix : demande d’avoir de 116,00 € HT');
  const message = brique(page).locator('[data-champ="message-email"]');
  expect(esp(await message.inputValue())).toContain('Avoir demandé : 116,00 € HT');
  // Les pièces : les trois factures citées, taille inconnue acceptée.
  const pieces = brique(page).locator('[data-zone="pieces-email"] [data-piece="proposee"]');
  await expect(pieces).toHaveCount(3);
  await expect(brique(page).locator('[data-valeur="titre-pieces-email"]')).toContainText('Pièces jointes (3)');
  expect((await pieces.locator('.email-piece-nom').allInnerTexts()).map(esp)).toEqual(['FA-2026-0488 du 05/05/26', 'FA-2026-0811 du 12/06/26', 'FA-2026-1190 du 14/11/26']);
  // Un seul bouton jaune dans la fenêtre : « Envoyer » ; « Copier » en contour.
  await expect(fen(page).locator('.bouton-principal:visible')).toHaveCount(1);
  await expect(brique(page).locator('[data-action="envoyer-email"]')).toHaveClass(/bouton-principal/);
  await expect(brique(page).locator('[data-action="copier-email"]')).toHaveClass(/bouton-secondaire/);
  await capturer(page, '30-prete-a-envoyer');
  // Aucune case cochée : « Envoyer » est gris et dit pourquoi ; l'objet suit les cases tant qu'il n'est pas retouché.
  const coche = fen(page).locator('[data-role="case-article"]');
  await coche.uncheck();
  await expect(brique(page).locator('[data-action="envoyer-email"]')).toBeDisabled();
  await expect(brique(page).locator('[data-zone="raison-email"]')).toHaveText('Coche au moins un article.');
  await expect(objet).toHaveValue('Hausse de prix');
  await expect(pieces).toHaveCount(0);
  await coche.check();
  await expect(brique(page).locator('[data-action="envoyer-email"]')).toBeEnabled();
  expect(esp(await objet.inputValue())).toBe('Hausse de prix : demande d’avoir de 116,00 € HT');
  await objet.fill('Hausse de prix sur l’enduit');
  await coche.uncheck(); await coche.check();
  await expect(objet).toHaveValue('Hausse de prix sur l’enduit'); // retouché : il ne suit plus
  expect(await actions(page)).toEqual([]); // rien n'est écrit ni envoyé avant le clic
  await envoyer(page);
  // UNE demande : l'usage, le sujet (fournisseur et négociations cochées), les trois factures par leur identifiant, jamais un chemin.
  expect(await actions(page)).toEqual(['courriel_envoyer']);
  const [demande] = await corpsDe(page, 'courriel_envoyer');
  expect(demande).toMatchObject({ usage: 'hausse_fournisseur', cible: { fournisseur_id: 'f-a', decision_ids: ['d-enduit'] }, a: ['centre@exemple.test'], objet: 'Hausse de prix sur l’enduit', pieces_proposees: ['fc-h0', 'fc-h1', 'fc-h2'] });
  expect(JSON.stringify(demande)).not.toMatch(/x\/h\d\.pdf|fichier_path/);
  await expect(brique(page).locator('[data-zone="resultat-email"]')).toContainText('centre@exemple.test');
  // La ligne de l'article est passée à « Réponse attendue » (le contact est noté par le serveur, avec l'envoi).
  await brique(page).locator('[data-action="fermer-email"]').click();
  await expect(fen(page)).toHaveCount(0);
  await expect(liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"]')).toContainText('Réponse attendue');
});

test('30 (repli) boîte pas branchée, ou état illisible : la fenêtre d’avant, « Copier » en jaune, les factures à télécharger, une phrase et, pour le titulaire, le lien « Brancher la boîte d’envoi »', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, { boite: null });
  await expect(brique(page)).toHaveCount(0);
  await expect(fen(page).locator('[data-role="destinataire"]')).toBeVisible();
  await expect(fen(page).locator('[data-role="texte-contact"]')).toBeVisible();
  await expect(fen(page).locator('[data-action="copier-texte"]')).toHaveClass(/bouton-principal/);
  await expect(fen(page).locator('[data-action="telecharger-facture"]')).toHaveCount(3);
  const phrase = fen(page).locator('[data-role="envoi-indisponible"]');
  await expect(phrase).toContainText('L’envoi depuis l’appli n’est pas branché dans cet espace.');
  await expect(phrase.locator('[data-action="brancher-boite-email"]')).toHaveText('Brancher la boîte d’envoi');
  expect(await phrase.locator('[data-action="brancher-boite-email"]').getAttribute('href')).toContain('reglages/espace/reglages-boite-envoi');
  await capturer(page, '30-pas-branchee');
  // Tout le parcours d'avant marche : « Copier » note le contact.
  await fen(page).locator('[data-action="copier-texte"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toBeVisible();
  expect(await actions(page)).toEqual(['noter_contacts_groupes']);
  expect(esp(await page.evaluate(() => navigator.clipboard.readText()))).toContain('Avoir demandé : 116,00 € HT');
  // État de la boîte en panne : la même fenêtre, une autre phrase, pas de lien.
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__courriel.etat = 'panne'; });
  await liste(page).locator('[data-action="contacter-groupe"]').click();
  await expect(fen(page).locator('[data-role="envoi-indisponible"]')).toContainText('n’est pas disponible pour l’instant');
  await expect(fen(page).locator('[data-action="brancher-boite-email"]')).toHaveCount(0);
  await expect(fen(page).locator('[data-action="copier-texte"]')).toBeVisible();
  // Serveur sans cette porte : la fenêtre d'avant, sans un mot de plus.
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__courriel.etat = 'absente'; });
  await liste(page).locator('[data-action="contacter-groupe"]').click();
  await expect(fen(page).locator('[data-action="copier-texte"]')).toBeVisible();
  await expect(fen(page).locator('[data-role="envoi-indisponible"]')).toHaveCount(0);
});

test('32 (écran) le fil de l’article dit « (e-mail envoyé à …) » après un envoi, « (message copié) » après « Copier »', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, { donnees: jeuEmail(['enduit', 'panneau']), c: carnets(['enduit', 'panneau']) });
  // L'enduit part par e-mail ; le panneau est décoché.
  await fen(page).locator('li[data-decision="d-panneau"] [data-role="case-article"]').uncheck();
  await envoyer(page);
  await brique(page).locator('[data-action="fermer-email"]').click();
  // Le panneau : « Copier » (dans une fenêtre neuve).
  await liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-panneau"] [data-action="contacter-ligne"]').click();
  await expect(brique(page)).toHaveAttribute('data-etat', 'pret');
  await brique(page).locator('[data-action="copier-email"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fen(page)).toHaveCount(0);
  const fil = page.locator('[data-role="volet-article"] [data-role="volet-fil"]');
  await liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"] [data-action="ouvrir-fiche-article"]').click();
  await expect(fil).toContainText('(e-mail envoyé à centre@exemple.test)');
  await expect(fil).not.toContainText('message copié');
  await capturer(page, '32-fil-email-envoye');
  await liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-panneau"] [data-action="ouvrir-fiche-article"]').click();
  await expect(fil).toContainText('(message copié)');
  await expect(fil).not.toContainText('e-mail envoyé');
  expect(await lecturesBoite(page)).toContain('courriel_suivi');
});

test('33 après l’envoi : « E-mail envoyé à … » sans « Annuler » ; « Remettre à "À contacter" » demande confirmation, annule le contact, et l’historique garde l’e-mail envoyé', async ({ page }) => {
  await ouvrir(page);
  await envoyer(page);
  await expect(brique(page).locator('[data-zone="resultat-email"]')).toContainText('centre@exemple.test');
  await expect(fen(page).locator('[data-action="annuler-copie"], [data-role="copie-notee"]')).toHaveCount(0); // jamais « Annuler » à côté d'un e-mail parti
  await expect(brique(page).locator('[data-action="envoyer-email"], [data-action="copier-email"]').locator('visible=true')).toHaveCount(0);
  await expect(fen(page).locator('[data-role="case-article"]')).toBeDisabled();
  const remettre = fen(page).locator('[data-action="remettre-a-contacter"]');
  await expect(remettre).toHaveText('Remettre à « À contacter »');
  await expect(remettre).toHaveClass(/ct-lien/); // un lien discret, pas un bouton
  await capturer(page, '33-apres-envoi');
  await remettre.click();
  const question = page.locator('.dialogue').last();
  await expect(question).toContainText('L’e-mail est déjà parti, ceci ne le rattrape pas. La ligne repasse à « À contacter ».');
  await capturer(page, '33-confirmation-remettre');
  // « Annuler » de la confirmation : rien n'est écrit.
  await question.getByRole('button', { name: 'Annuler' }).click();
  expect(await actions(page)).toEqual(['courriel_envoyer']);
  await remettre.click();
  await page.locator('.dialogue').last().getByRole('button', { name: 'Remettre' }).click();
  await expect(fen(page).locator('[data-role="remis-a-contacter"]')).toBeVisible();
  await expect(remettre).toHaveCount(0);
  expect(await actions(page)).toEqual(['courriel_envoyer', 'annuler_contacts_groupes']);
  const [annulation] = await corpsDe(page, 'annuler_contacts_groupes');
  expect(annulation.decision_ids).toEqual(['d-enduit']);
  expect(annulation.appel_id).toMatch(/^ac-/); // le contact de CET envoi, par sa référence
  await brique(page).locator('[data-action="fermer-email"]').click();
  const ligne = liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"]');
  await expect(ligne.locator('[data-action="contacter-ligne"]')).toBeVisible(); // la ligne est revenue à « À contacter »
  await liste(page).locator('[data-onglet="historique"]').first().click();
  await expect(liste(page)).toContainText('E-mail envoyé à centre@exemple.test, puis ligne remise à « À contacter ».');
  await capturer(page, '33-historique-garde-l-email');
});

test('34 après l’envoi : « Garder <adresse> dans les contacts de <fournisseur> (agence de <ville>) ? » pour chaque adresse inconnue ; jamais ajoutée seule ; « Garder » la range avec l’agence des factures', async ({ page }) => {
  await ouvrir(page);
  const champ = brique(page).locator('[data-champ="destinataire-email"]');
  await champ.fill('nouveau@exemple.test'); await champ.press('Enter');
  await champ.fill('autre@exemple.test'); await champ.press('Enter');
  expect(await adresses(page)).toEqual(['centre@exemple.test', 'nouveau@exemple.test', 'autre@exemple.test']);
  await envoyer(page);
  const propositions = brique(page).locator('[data-zone="contacts-email"] [data-contact]');
  await expect(propositions).toHaveCount(2); // l'adresse déjà dans les contacts n'est pas proposée
  const p = brique(page).locator('[data-contact="nouveau@exemple.test"]');
  await expect(p).toContainText(`Garder nouveau@exemple.test dans les contacts de ${NOM_A} (agence de Villeneuve) ?`);
  expect(await actions(page)).toEqual(['courriel_envoyer']); // rien n'est ajouté tout seul
  await p.scrollIntoViewIfNeeded();
  await capturer(page, '34-garder-le-contact');
  // « Non merci » : rien n'est écrit, la proposition part.
  await brique(page).locator('[data-contact="autre@exemple.test"] [data-action="refuser-contact-email"]').click();
  await expect(propositions).toHaveCount(1);
  expect(await actions(page)).toEqual(['courriel_envoyer']);
  await p.locator('[data-action="garder-contact-email"]').click();
  await expect(p).toContainText('nouveau@exemple.test');
  await expect(p.locator('[data-action="garder-contact-email"]')).toHaveCount(0);
  expect(await corpsDe(page, 'ajouter_contact_fournisseur')).toEqual([{ fournisseur_id: 'f-a', email: 'nouveau@exemple.test', principal: false, etablissement_id: 'ag-1' }]);
  await deplier(page, 'contacts');
  const garde = fen(page).locator('[data-role="contact"]', { hasText: 'nouveau@exemple.test' });
  await expect(garde.locator('[data-role="contact-agence"]')).toHaveText('Agence du Centre (Villeneuve)');
});

test('34 factures de deux agences, ou base sans le lien contact → agence : « Garder » range le contact pour le fournisseur seul, sans erreur visible', async ({ page }) => {
  // Deux agences parmi les factures citées : pas d'agence dans la phrase ni dans l'écriture.
  await ouvrir(page, { donnees: jeuEmail(['enduit'], { agencesFactures: { 'fc-h0': 'ag-1', 'fc-h1': 'ag-2', 'fc-h2': 'ag-1' } }) });
  expect(await adresses(page)).toEqual(['siege@exemple.test']); // agence inconnue : l'ordre d'avant (le principal)
  const champ = brique(page).locator('[data-champ="destinataire-email"]');
  await champ.fill('nouveau@exemple.test'); await champ.press('Enter');
  await envoyer(page);
  const p = brique(page).locator('[data-contact="nouveau@exemple.test"]');
  await expect(p).toContainText(`Garder nouveau@exemple.test dans les contacts de ${NOM_A} ?`);
  await p.locator('[data-action="garder-contact-email"]').click();
  await expect(p.locator('[data-action="garder-contact-email"]')).toHaveCount(0);
  expect(await corpsDe(page, 'ajouter_contact_fournisseur')).toEqual([{ fournisseur_id: 'f-a', email: 'nouveau@exemple.test', principal: false }]);
});

test('34 base qui refuse l’agence d’un contact (« pas installé ») : le contact est gardé sans agence, sans erreur visible', async ({ page }) => {
  await ouvrir(page);
  // La porte de CETTE base ne connaît pas encore l'agence d'un contact : elle refuse l'ajout qui la porte.
  await page.evaluate(() => {
    const avant = window.__accesBase.fetchImpl;
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      if (new URL(url).pathname === '/action/ajouter_contact_fournisseur' && JSON.parse(init.body || '{}').etablissement_id) {
        window.__actions.push({ action: 'ajouter_contact_fournisseur (refusé)', corps: JSON.parse(init.body) });
        return new Response(JSON.stringify({ code: 'pas_installe', message: 'pas installé' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
      return avant(url, init);
    };
  });
  const champ = brique(page).locator('[data-champ="destinataire-email"]');
  await champ.fill('nouveau@exemple.test'); await champ.press('Enter');
  await envoyer(page);
  const p = brique(page).locator('[data-contact="nouveau@exemple.test"]');
  await p.locator('[data-action="garder-contact-email"]').click();
  await expect(p.locator('[data-action="garder-contact-email"]')).toHaveCount(0);
  await expect(p.locator('.erreur:visible')).toHaveCount(0);
  await expect(page.locator('.toast-erreur, [data-type="erreur"]')).toHaveCount(0);
  expect(await actions(page)).toEqual(['courriel_envoyer', 'ajouter_contact_fournisseur (refusé)', 'ajouter_contact_fournisseur']);
  expect((await corpsDe(page, 'ajouter_contact_fournisseur'))[0]).toEqual({ fournisseur_id: 'f-a', email: 'nouveau@exemple.test', principal: false });
});

test('34b l’ordre des contacts : l’agence des factures citées, puis le fournisseur sans agence, puis les autres agences (nom de l’agence en gris) ; « À » = le premier qui a une adresse ; l’agence se change et se retire', async ({ page }) => {
  await ouvrir(page);
  expect(await adresses(page)).toEqual(['centre@exemple.test']);
  // Les suggestions de « À » : les adresses des contacts, dans le même ordre.
  expect(await brique(page).locator('[data-zone="destinataires-email"] datalist option').evaluateAll((l) => l.map((o) => o.value))).toEqual(['siege@exemple.test', 'port@exemple.test']); // celle déjà dans « À » n'est plus proposée
  await deplier(page, 'contacts');
  const cartes = fen(page).locator('[data-role="contacts"] [data-role="contact"]');
  expect(await cartes.locator('b').allInnerTexts()).toEqual(['Contact Centre', 'Contact Siège', 'Contact Port']);
  await expect(cartes.nth(0).locator('[data-role="contact-agence"]')).toHaveText('Agence du Centre (Villeneuve)');
  await expect(cartes.nth(1).locator('[data-role="contact-agence"]')).toHaveCount(0);
  await expect(cartes.nth(2).locator('[data-role="contact-agence"]')).toHaveText('Agence du Port (Port-Vieux)');
  expect(await cartes.nth(2).locator('[data-role="contact-agence"]').evaluate((e) => getComputedStyle(e).color)).not.toBe(await cartes.nth(2).locator('b').evaluate((e) => getComputedStyle(e).color)); // en gris
  for (const geste of ['contact-modifier', 'contact-retirer']) await expect(cartes.nth(2).locator(`[data-action="${geste}"]`)).toBeVisible();
  await capturer(page, '34b-tous-les-contacts-avec-agences');
  // L'agence d'un contact se change…
  await cartes.nth(2).locator('[data-action="contact-modifier"]').click();
  const choix = fen(page).locator('[data-champ="contact-agence"]');
  await expect(choix).toHaveValue('ag-2');
  expect(await choix.locator('option').allInnerTexts()).toEqual(['Aucune agence', 'Agence du Centre (Villeneuve)', 'Agence du Port (Port-Vieux)']);
  await choix.selectOption('ag-1');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  await expect(fen(page).locator('[data-role="contact-formulaire"]')).toHaveCount(0);
  expect(await cartes.locator('b').allInnerTexts()).toEqual(['Contact Port', 'Contact Centre', 'Contact Siège']);
  // … et se retire (« Aucune agence ») : le contact redevient celui du fournisseur entier.
  await cartes.nth(0).locator('[data-action="contact-modifier"]').click();
  await choix.selectOption('');
  await fen(page).locator('[data-action="contact-enregistrer"]').click();
  await expect(fen(page).locator('[data-role="contact-formulaire"]')).toHaveCount(0);
  expect(await corpsDe(page, 'modifier_contact_fournisseur')).toEqual([{ id: 'port', champs: { etablissement_id: 'ag-1' } }, { id: 'port', champs: { etablissement_id: null } }]);
  expect(await cartes.locator('b').allInnerTexts()).toEqual(['Contact Centre', 'Contact Siège', 'Contact Port']);
  await expect(cartes.nth(2).locator('[data-role="contact-agence"]')).toHaveCount(0);
});

test('34b agence des factures inconnue (base sans le lien, ou factures sans agence) : l’ordre d’avant, le principal d’abord, aucune agence affichée', async ({ page }) => {
  await ouvrir(page, { donnees: jeuEmail(['enduit'], { agences: undefined, agencesFactures: undefined, contacts: CONTACTS().map(({ etablissement_id: _sans, ...c }) => c) }) }); // la vue d'avant ne rend pas l'agence
  expect(await adresses(page)).toEqual(['siege@exemple.test']);
  await deplier(page, 'contacts');
  const cartes = fen(page).locator('[data-role="contacts"] [data-role="contact"]');
  expect(await cartes.locator('b').allInnerTexts()).toEqual(['Contact Siège', 'Contact Port', 'Contact Centre']);
  await expect(fen(page).locator('[data-role="contact-agence"]')).toHaveCount(0);
  await cartes.nth(1).locator('[data-action="contact-modifier"]').click();
  await expect(fen(page).locator('[data-champ="contact-agence"]')).toHaveCount(0); // pas de choix d'agence sur une base qui ne la connaît pas
});

test('35 sur 1440 × 900, un article et trois factures : « Envoyer » se voit sans défiler', async ({ page }) => {
  await ouvrir(page);
  await expect(brique(page).locator('[data-zone="pieces-email"] [data-piece="proposee"]')).toHaveCount(3);
  expect(await fen(page).locator('.dialogue-corps').evaluate((e) => e.scrollTop)).toBe(0);
  await expect(brique(page).locator('[data-action="envoyer-email"]')).toBeInViewport({ ratio: 1 });
  await expect(brique(page).locator('[data-action="copier-email"]')).toBeInViewport({ ratio: 1 });
  await expect(fen(page).locator('[data-role="articles-contactes"]')).toBeInViewport({ ratio: 1 });
  await capturer(page, '35-envoyer-visible-1440x900');
  // « À » vide (aucun contact avec une adresse) : la brique le dit, « Envoyer » attend une adresse.
  await brique(page).locator('[data-action="retirer-destinataire-email"]').click();
  await expect(brique(page).locator('[data-zone="aide-adresse-email"]')).toBeVisible();
  await expect(brique(page).locator('[data-action="envoyer-email"]')).toBeDisabled();
  await capturer(page, '35-a-vide');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, '35-theme-clair');
});

test('36 compte lecteur : pas de brique e-mail, aucun appel à la boîte d’envoi, rien à envoyer', async ({ page }) => {
  await ouvrir(page, { lecteur: true, contacter: false });
  // La fenêtre du message s'ouvre (un lecteur peut le lire) : c'est celle d'avant, sans brique, sans phrase sur la boîte, et la boîte d'envoi n'est jamais interrogée.
  await liste(page).locator('[data-action="contacter-groupe"]').click();
  await expect(fen(page).locator('[data-role="texte-contact"]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('[data-action="envoyer-email"], [data-role="brique-email"], [data-role="envoi-indisponible"], [data-action="brancher-boite-email"]')).toHaveCount(0);
  await capturer(page, '36-compte-lecteur');
  expect((await lecturesBoite(page)).filter((a) => a === 'courriel_etat')).toEqual([]);
  expect(await actions(page)).toEqual([]);
});

test('37 rien de perdu avec la brique : « Copier » et son « Annuler », « Copier pour moi », « Refaire le texte », « ⚠ à vérifier », les contacts et leurs gestes, « Noter un appel », « Noter sa réponse », « Relancer », voir une facture', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page, { donnees: jeuEmail(['enduit', 'panneau']), c: carnets(['enduit', 'panneau']), taille: { width: 1440, height: 1500 } });
  // « ⚠ à vérifier » : le panneau n'a pas de montant, c'est dit au-dessus du message.
  await expect(fen(page).locator('[data-role="message-a-verifier"]')).toContainText('Panneau isolant');
  // La date et le prix de référence sous chaque case.
  await expect(fen(page).locator('[data-role="reglage-reference"]')).toHaveCount(2);
  // « Refaire le texte » : dès que le message est retouché ; il remet le texte des cases.
  const message = brique(page).locator('[data-champ="message-email"]');
  const origine = await message.inputValue();
  await expect(fen(page).locator('[data-role="texte-retouche"]')).toBeHidden();
  await message.fill('Bonjour, un texte à moi.');
  await expect(fen(page).locator('[data-role="texte-retouche"]')).toBeVisible();
  await fen(page).locator('li[data-decision="d-panneau"] [data-role="case-article"]').uncheck();
  await expect(message).toHaveValue('Bonjour, un texte à moi.'); // retouché : jamais écrasé
  await fen(page).locator('li[data-decision="d-panneau"] [data-role="case-article"]').check();
  await fen(page).locator('[data-action="recalculer-texte"]').click();
  await expect(message).toHaveValue(origine);
  await expect(fen(page).locator('[data-role="texte-retouche"]')).toBeHidden();
  // Voir une facture : le PDF s'ouvre dans un nouvel onglet (lien signé), rien n'est téléchargé. Le navigateur de test télécharge tout PDF : l'onglet est donc un faux, qui note son adresse.
  await page.evaluate(() => {
    window.__onglets = [];
    window.open = (url, cible) => { const onglet = { url, cible, opener: window, location: { href: url }, close() {} }; window.__onglets.push(onglet); return onglet; };
  });
  let telechargements = 0;
  page.on('download', () => { telechargements += 1; });
  await brique(page).locator('[data-action="voir-piece-email"]').first().click();
  await expect.poll(() => page.evaluate(() => window.__onglets.map((o) => o.location.href))).toEqual([expect.stringContaining('/storage/v1/object/sign/factures/x/h0.pdf?token=')]);
  expect(await page.evaluate(() => window.__onglets.map((o) => [o.cible, o.opener]))).toEqual([['_blank', null]]);
  expect(telechargements).toBe(0);
  // « Copier pour moi », dans « Pour toi seulement ».
  await deplier(page, 'pour-toi');
  await fen(page).locator('[data-action="copier-pour-moi"]').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toBe('');
  // Les contacts et tous leurs gestes.
  await deplier(page, 'contacts');
  const contacts = fen(page).locator('[data-role="contacts"]');
  for (const geste of ['contact-copier-email', 'contact-modifier', 'contact-rendre-principal', 'contact-retirer', 'contact-ajouter']) await expect(contacts.locator(`[data-action="${geste}"]`).first()).toBeVisible();
  // « Copier » : le message va dans le presse-papiers, le contact est noté, « C'est noté » et son « Annuler » sont là.
  await brique(page).locator('[data-action="copier-email"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(origine);
  expect(await actions(page)).toEqual(['noter_contacts_groupes']);
  expect((await corpsDe(page, 'noter_contacts_groupes'))[0].decision_ids.sort()).toEqual(['d-enduit', 'd-panneau']);
  await fen(page).locator('[data-action="annuler-copie"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toHaveCount(0);
  expect(await actions(page)).toEqual(['noter_contacts_groupes', 'annuler_contacts_groupes']);
  // Copié à nouveau puis fenêtre fermée : la ligne propose « Relancer » et « Noter sa réponse » ; « Noter un appel » est en haut.
  await brique(page).locator('[data-action="copier-email"]').click();
  await expect(fen(page).locator('[data-role="copie-notee"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fen(page)).toHaveCount(0);
  const ligne = liste(page).locator('[data-role="ligne-en-cours"][data-decision="d-enduit"]');
  await expect(ligne.locator('[data-action="relancer-ligne"]')).toBeVisible();
  await expect(ligne.locator('[data-action="noter-ligne"]')).toBeVisible();
  await expect(liste(page).locator('[data-action="noter-appel"]')).toBeVisible();
  // « Relancer » rouvre la fenêtre avec la brique, pour cet article seul.
  await ligne.locator('[data-action="relancer-ligne"]').click();
  await expect(brique(page)).toHaveAttribute('data-etat', 'pret');
  await expect(fen(page).locator('[data-role="case-article"]:checked')).toHaveCount(1);
  await page.keyboard.press('Escape');
  // « Noter sa réponse » : la fenêtre de la note s'ouvre toujours.
  await ligne.locator('[data-action="noter-ligne"]').click();
  await expect(page.locator('.nf-dialogue')).toContainText('Sa réponse');
});

/** Ouvre la fenêtre, clique « Envoyer » et laisse l'envoi « en cours » jusqu'à `window.__lacher()`. */
async function envoiRetenu(page) {
  await ouvrir(page);
  await page.evaluate(() => { window.__courriel.porte = new Promise((r) => { window.__lacher = r; }); });
  await brique(page).locator('[data-action="envoyer-email"]').click();
  await expect(brique(page).locator('[data-zone="en-cours-email"]')).toBeVisible();
}

test('4.7 pendant « Envoi en cours… », rien ne ferme la fenêtre : ni la croix, ni « Fermer », ni Échap, ni un clic à côté ; après l’envoi elle se ferme', async ({ page }) => {
  await envoiRetenu(page);
  const croix = fen(page).locator('.dialogue-tete .bouton-icone');
  const pied = fen(page).locator('.dialogue-pied .bouton');
  await expect(croix).toBeDisabled();
  await expect(pied).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(fen(page)).toBeVisible();
  await page.evaluate(() => window.__lacher());
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
  await expect(croix).toBeEnabled();
  await pied.click();
  await expect(fen(page)).toHaveCount(0);
});

test('4.7 les cases des articles sont désactivées dès le clic sur « Envoyer », avant la réponse, et le restent après', async ({ page }) => {
  await envoiRetenu(page);
  const cases = fen(page).locator('[data-role="case-article"]');
  await expect(cases.first()).toBeDisabled();
  await page.evaluate(() => window.__lacher());
  await expect(brique(page)).toHaveAttribute('data-etat', 'envoye');
  await expect(cases.first()).toBeDisabled();
});

test('17.2 « À » vide : la ligne grise dit « Tape l’adresse du fournisseur. »', async ({ page }) => {
  await ouvrir(page);
  await brique(page).locator('[data-zone="destinataires-email"] .puce-adresse button').click();
  await expect(brique(page).locator('[data-zone="aide-adresse-email"]')).toHaveText('Tape l’adresse du fournisseur.');
});

// ---------------------------------------------------------------- un envoi qui échoue dit toujours pourquoi (décision du 28/12 : « l'e-mail reste allumé, avec un message d'erreur »)
const essai = (page) => fen(page).locator('[data-role="message"] [data-action="envoyer-email"]');
const refus = (page) => fen(page).locator('[data-role="envoi-refuse"]');

test('envoi qui échoue : boîte non réglée (ou envoi pas installé) : « Envoyer » reste là, le clic affiche « L’e-mail n’est pas parti… », rien n’est demandé au serveur ni noté', async ({ page }) => {
  await ouvrir(page, { boite: null });
  await expect(refus(page)).toHaveCount(0);
  await expect(essai(page)).toBeEnabled();
  await essai(page).click();
  await expect(refus(page)).toHaveText('L’e-mail n’est pas parti. L’envoi depuis l’appli n’est pas branché dans cet espace. Copie le message et envoie-le depuis ta messagerie.');
  await expect(refus(page)).toHaveAttribute('role', 'alert');
  await expect(fen(page).locator('[data-action="copier-texte"]')).toHaveClass(/bouton-principal/);
  expect(await actions(page)).toEqual([]);
  await capturer(page, 'envoi-refuse-pas-branchee');
});

test('envoi qui échoue : état de la boîte illisible (erreur du serveur) : le clic sur « Envoyer » affiche que l’e-mail n’est pas parti', async ({ page }) => {
  await ouvrir(page, { boite: null, contacter: false });
  await page.evaluate(() => { window.__courriel.etat = 'panne'; });
  await liste(page).locator('[data-action="contacter-groupe"]').click();
  await essai(page).click();
  await expect(refus(page)).toContainText('L’e-mail n’est pas parti. L’envoi depuis l’appli n’est pas disponible pour l’instant');
  expect(await actions(page)).toEqual([]);
});

for (const [titre, panne, phrase] of [
  ['la boîte refuse le mot de passe', { code: 'boite_refusee' }, 'La boîte d’envoi refuse la connexion'],
  ['l’envoi n’est plus installé au moment du clic', { code: 'pas_branche' }, 'L’envoi depuis l’appli n’est pas branché dans cet espace.'],
  ['erreur du serveur', { statut: 500, code: 'base' }, 'On ne sait pas si l’e-mail est parti.'],
]) {
  test(`envoi qui échoue, boîte réglée : ${titre} : un message en français s’affiche, la fenêtre et le texte restent`, async ({ page }) => {
    await ouvrir(page);
    await page.evaluate((r) => { window.__courriel.refus = r; }, panne);
    await brique(page).locator('[data-action="envoyer-email"]').click();
    await expect(brique(page)).toContainText(phrase);
    await expect(brique(page)).not.toHaveAttribute('data-etat', 'envoye');
    await expect(brique(page).locator('[data-action="envoyer-email"]')).toBeVisible();
    await capturer(page, `envoi-refuse-${panne.code}`);
  });
}
