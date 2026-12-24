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

/** A13 : le haut du tableau amené juste sous les onglets collés ; ils sont bien collés en haut et la première ligne est sous leur bas, non recouverte. */
export async function premiereLigneSousLesOnglets(page, table, ecran) {
  await expect(table.locator('tbody tr').first()).toBeAttached();
  // Le tableau de la fiche est remplacé sur place à l'arrivée des états et de l'unité : un élément détaché entre sa recherche et la mesure donnerait 0 partout. On reprend alors le tableau affiché.
  let m = null;
  await expect(async () => {
    m = await table.evaluate((t) => {
      if (!t.isConnected) return null;
      const barres = document.querySelector('.barres-collantes');
      window.scrollTo(0, window.scrollY + t.getBoundingClientRect().top - barres.getBoundingClientRect().height);
      const td = t.querySelector('tbody tr td:nth-child(2)');
      const r = td.getBoundingClientRect();
      const b = barres.getBoundingClientRect();
      return { y: window.scrollY, haut: b.top, h: b.height, bas: b.bottom, table: t.getBoundingClientRect().top, ligne: r.top, visible: td.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    });
    expect(m, `${ecran} : tableau remplacé pendant la mesure`).not.toBeNull();
  }).toPass({ timeout: 5000 });
  expect(m.y, `${ecran} : la page n’a pas défilé`).toBeGreaterThan(0);
  expect(m.h, `${ecran} : aucun onglet`).toBeGreaterThan(0);
  expect(Math.abs(m.haut), `${ecran} : onglets non collés`).toBeLessThanOrEqual(1);
  expect(Math.abs(m.table - m.bas), `${ecran} : le haut du tableau n’est pas sous les onglets`).toBeLessThanOrEqual(1);
  expect(m.ligne, `${ecran} : première ligne sous les onglets`).toBeGreaterThanOrEqual(m.bas);
  expect(m.visible, `${ecran} : première ligne recouverte`).toBe(true);
}
