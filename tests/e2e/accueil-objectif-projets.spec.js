// « Objectif atteint » avec un chiffre d'affaires venu des projets (audit E-03) : la mesure de départ attend les projets. Données fictives.
import { test, expect, connecter, ecrireDocument, JEROME } from './outils.js';

const mois = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const CA = { id: 'ca_encaisse', libelle: "Chiffre d'affaires encaissé", type: 'calcule', calcul: 'ca_encaisse', cible: 1000, unite: '€', couleur: '#3fbf7f', ordre: 1, actif: true };

test('OP1 les projets arrivent après le reste : un objectif déjà atteint n’est pas fêté de nouveau', async ({ page }) => {
  await ecrireDocument('os_kpi/ca_encaisse', CA);
  await ecrireDocument('projets_projets/p1', { nom: 'Projet fictif', factures: [{ id: 'f1', montant: 1500, dateEnvoi: mois, datePaiement: mois, statut: 'payee' }] });
  await connecter(page, JEROME, { attendreAccueil: false });
  const carte = page.locator('.objectif[data-objectif="ca_encaisse"]');
  await expect(carte).toHaveAttribute('data-valeur', '1500');
  // On rejoue l'ouverture dans l'ordre défavorable : objectifs et affaires déjà là, projets pas encore arrivés.
  await page.evaluate(async () => {
    const O = await import('/js/os/objectifs.js');
    const PD = await import('/js/modules/projets/donnees.js');
    const projets = PD.etat.projets;
    Object.assign(PD.etat, { projets: [], pret: false });
    O.arreterObjectifs();
    O.demarrerObjectifs(null, []);
    await new Promise((r) => { setTimeout(r, 1500); });
    Object.assign(PD.etat, { projets, pret: true });
    O.signalerChangement();
  });
  await page.waitForTimeout(500);
  expect(await page.locator('.celebration').count()).toBe(0); // compté tout de suite : la fête s’efface seule au bout de quelques secondes
});
