// Une saisie en cours (texte d'une activité, note, adresse) n'est ni coupée ni perdue quand des données arrivent entre-temps.
import { test, expect, attendreCalme, connecter, creerActivite, creerAffaire, creerOrganisation, ecrireDocument, lireDocument, jour, JEROME } from './outils.js';

async function note(id, texte, valeurs = {}) {
  await ecrireDocument(`crm_notes/${id}`, { texte, personneId: null, organisationId: null, affaireId: 'a1', auteur: JEROME, creeLe: new Date(), modifieLe: new Date(), ...valeurs });
}
async function ouvrir(page, hash = '#/crm/affaires/a1') { await page.evaluate((h) => { location.hash = h; }, hash); await attendreCalme(page); }

for (const [nom, hash] of [['fiche', '#/crm/affaires/a1'], ['Accueil', '#/crm/accueil']]) {
  test(`S1 (${nom}) le texte d'une activité en cours de frappe n'est ni coupé ni enregistré à moitié quand une autre donnée arrive`, async ({ page }) => {
    await creerAffaire('a1', { titre: 'Audit des Lilas' });
    await creerActivite('ac1', { titre: 'Appeler', affaireId: 'a1', date: jour(0) });
    await connecter(page);
    await ouvrir(page, hash);
    await page.locator('.activite[data-activite="ac1"] .activite-titre-modifiable').click();
    const champ = page.getByLabel('Modifier le texte de l’activité');
    await champ.fill('Appeler le');
    await creerActivite('ac2', { titre: 'Arrivée entre-temps', affaireId: 'a1', date: jour(0) });
    await attendreCalme(page);
    await expect(champ).toHaveValue('Appeler le');
    await expect(champ).toBeFocused();
    expect((await lireDocument('crm_activites/ac1')).titre).toBe('Appeler');
    await champ.pressSequentially(' client');
    await champ.press('Enter');
    await expect.poll(async () => (await lireDocument('crm_activites/ac1')).titre).toBe('Appeler le client');
    await expect(page.locator('.activite[data-activite="ac1"] .activite-titre-modifiable')).toHaveText('Appeler le client');
    await expect(page.locator('.activite[data-activite="ac2"]')).toBeVisible();
  });
}

test('S2 la modification d’une note du fil est gardée après un clic ailleurs, même si une donnée arrive', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Audit des Lilas' });
  await note('n1', 'Ancien texte');
  await connecter(page);
  await ouvrir(page);
  const carte = page.locator('.fil-note[data-note="n1"]');
  await carte.locator('[data-action="modifier-note"]').click();
  await carte.getByLabel('Modifier la note').fill('Long texte retravaillé');
  await page.getByRole('heading', { name: 'Historique' }).click();
  await note('n2', 'Arrivée entre-temps');
  await expect(page.locator('.fil-note[data-note="n2"]')).toBeVisible();
  await expect(carte.getByLabel('Modifier la note')).toHaveValue('Long texte retravaillé');
  await carte.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await lireDocument('crm_notes/n1')).texte).toBe('Long texte retravaillé');
  await expect(carte.getByLabel('Modifier la note')).toHaveCount(0);
  await expect(carte.locator('.note-texte')).toHaveText('Long texte retravaillé');
});

test('S3 pendant la modification d’une note épinglée, « À faire » continue de suivre : une activité faite disparaît', async ({ page }) => {
  await creerAffaire('a1', { titre: 'Audit des Lilas' });
  await creerActivite('ac1', { titre: 'Appeler', affaireId: 'a1' });
  await creerActivite('ac2', { titre: 'Envoyer le devis', affaireId: 'a1' });
  await note('n1', 'Épinglée', { epinglee: true });
  await connecter(page);
  await ouvrir(page);
  const carte = page.locator('.notes-epinglees-zone .note-epinglee');
  await carte.locator('[data-action="modifier-note-epinglee"]').click();
  await carte.getByLabel('Modifier la note').fill('En cours');
  await page.locator('.points-cles .activite[data-activite="ac1"] .case-fait').click();
  await expect.poll(async () => (await lireDocument('crm_activites/ac1')).fait).toBe(true);
  await expect(page.locator('.points-cles .activite[data-activite="ac1"]')).toHaveCount(0);
  await expect(carte.getByLabel('Modifier la note')).toHaveValue('En cours');
});

test('S4 une adresse en cours de saisie reste là quand on coche « par défaut » et qu’une donnée arrive', async ({ page }) => {
  await creerOrganisation('o1', { nom: 'Menuiserie Test' });
  await creerAffaire('a1', { titre: 'Audit des Lilas', organisationId: 'o1' });
  await connecter(page);
  await ouvrir(page, '#/crm/organisations/o1');
  await page.getByRole('button', { name: 'Ajouter : adresse' }).click();
  await page.getByLabel('Nouvelle adresse').fill('12 rue des Lilas');
  await page.getByLabel('Adresse par défaut').check();
  await creerAffaire('a2', { titre: 'Arrivée entre-temps', organisationId: 'o1' });
  await attendreCalme(page);
  await expect(page.getByLabel('Nouvelle adresse')).toHaveValue('12 rue des Lilas');
  expect((await lireDocument('crm_organisations/o1')).adresses ?? []).toHaveLength(0);
});
