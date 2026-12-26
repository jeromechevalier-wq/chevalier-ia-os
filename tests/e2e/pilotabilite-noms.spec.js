// Pilotabilité par un agent (26/12/2026) : ce qui ouvre quelque chose le dit, les noms répétés sont distincts, un statut de chantier inconnu reste affiché.
// Les composants communs sont essayés seuls, posés dans la page ; données inventées.
import { test, expect, connecter, JEROME } from './outils.js';

test.beforeEach(async ({ page }) => {
  await connecter(page, JEROME, { attendreAccueil: false });
  await expect(page.locator('.coquille')).toBeVisible();
});

test('PIL-1 menus, « Filtres » et « Colonnes » : aria-haspopup et aria-expanded dès l’affichage, puis mis à jour', async ({ page }) => {
  await page.evaluate(async () => {
    const { h, dialogue, ouvrirMenu } = await import('/js/os/ui.js');
    const { boutonFiltres, boutonColonnes } = await import('/js/modules/crm/barre-liste.js');
    const filtres = boutonFiltres({ auClic: () => { void dialogue({ titre: 'Filtres', contenu: 'essai' }); } });
    const colonnes = boutonColonnes({ auClic: () => { void dialogue({ titre: 'Colonnes', contenu: 'essai' }); } });
    const menu = h('button', { type: 'button', 'aria-haspopup': 'menu', onclick: (e) => { ouvrirMenu(e.currentTarget, [{ libelle: 'Une entrée' }]); } }, 'Essai menu');
    document.body.append(h('div', { id: 'essai-pil', style: { position: 'fixed', top: '90px', left: '300px', zIndex: '50' } }, filtres.element, colonnes.element, menu));
  });
  const zone = page.locator('#essai-pil');
  for (const [nom, type] of [['Filtres', 'dialog'], ['Colonnes', 'dialog'], ['Essai menu', 'menu']]) {
    const b = zone.getByRole('button', { name: nom });
    await expect(b).toHaveAttribute('aria-haspopup', type);
    await expect(b).toHaveAttribute('aria-expanded', 'false');
    await b.click();
    await expect(b).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(b).toHaveAttribute('aria-expanded', 'false');
  }
});

test('PIL-2 noms : les groupes de choix et les réponses « Oui » / « Non » disent de quoi ils parlent, le texte visible ne change pas', async ({ page }) => {
  await page.evaluate(async () => {
    const { h } = await import('/js/os/ui.js');
    const { pastilles } = await import('/js/modules/tresorerie/fenetres.js');
    const { dessinerQuestionsMois } = await import('/js/modules/previsionnel/questions-vue.js');
    const cadre = h('section', {});
    const questions = [1, 2].map((n) => ({ id: `q${n}`, type: 'meme-ligne', texte: `Question inventée ${n} ?`, mois: 1 }));
    document.body.append(h('div', { id: 'essai-pil' }, pastilles({ nom: 'essai', libelle: 'Rythme', options: [{ valeur: 'a', libelle: 'Tous les mois' }], valeur: 'a', role: 'essai', surChoix: () => {} }), cadre));
    dessinerQuestionsMois(cadre, { rep: { questions, questions_mois: questions }, deplie: true, surBascule: () => {}, occupe: false, surRepondre: () => {} });
  });
  const zone = page.locator('#essai-pil');
  await expect(zone.getByRole('radiogroup', { name: 'Rythme', includeHidden: true })).toHaveCount(1);
  for (const n of [1, 2]) {
    await expect(zone.locator(`[data-action="repondre-oui"][data-question="q${n}"]`)).toHaveAttribute('aria-label', `Oui : Question inventée ${n} ?`);
    await expect(zone.locator(`[data-action="repondre-non"][data-question="q${n}"]`)).toHaveText('Non');
  }
});

test('PIL-3 fenêtre d’un chantier : un statut inconnu reste dans la liste, sans passer pour « En préparation »', async ({ page }) => {
  await page.evaluate(async () => {
    const { fenetreChantier } = await import('/js/modules/achatscommun/fenetre-chantier.js');
    void fenetreChantier({ chantier: { nom: 'Chantier inventé', statut: 'statut_nouveau' }, sansChiffres: true, enregistrer: async () => {} });
  });
  const statut = page.getByRole('dialog', { name: 'Modifier le chantier' }).locator('[data-champ="statut"]');
  await expect(statut).toHaveValue('statut_nouveau');
  await expect(statut.locator('option:checked')).toHaveText('statut_nouveau');
});
