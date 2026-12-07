// En-têtes de tableau collants : avec un bandeau fixé en haut (serveur de test, « Prévu pour un ordinateur »), l'en-tête ne doit ni descendre ni recouvrir la première ligne.
// « Présente dans la page » ne suffit pas : au centre de sa case, c'est bien la case qui doit être au-dessus (elementFromPoint).
import { expect } from './outils.js';

export async function premiereLigneVisible(page, table, ecran) {
  await expect(table.locator('tbody tr').first()).toBeAttached();
  for (const bandeau of ['sans-bandeau', 'avec-bandeau-serveur-test', 'avec-bandeau-ordinateur']) {
    await page.evaluate((c) => { document.documentElement.classList.remove('avec-bandeau-serveur-test', 'avec-bandeau-ordinateur'); document.documentElement.classList.add(c); }, bandeau);
    const m = await table.evaluate((t) => {
      t.scrollIntoView({ block: 'center' });
      const td = t.querySelector('tbody tr td:nth-child(2)');
      const r = td.getBoundingClientRect();
      return { visible: td.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)), decalage: Math.round(t.querySelector('thead th:nth-child(2)').getBoundingClientRect().y - t.getBoundingClientRect().y) };
    });
    expect(m.visible, `${ecran} (${bandeau}) : première ligne recouverte`).toBe(true);
    expect(Math.abs(m.decalage), `${ecran} (${bandeau}) : en-tête descendu`).toBeLessThanOrEqual(1);
  }
  await page.evaluate(() => document.documentElement.classList.remove('avec-bandeau-serveur-test', 'avec-bandeau-ordinateur'));
}
