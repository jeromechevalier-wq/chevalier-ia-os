// Ce que le bouton de la brique js/os/bouton-deplier.js montre, le même sur tous les écrans (BD-1).
import { expect } from './outils.js';

export async function verifierBoutonDeplier(bouton, ouvert, quoi) {
  const mot = ouvert ? 'Replier' : 'Déplier';
  await expect(bouton).toHaveClass(/\bbouton-deplier\b/);
  await expect(bouton).toHaveText(`${mot} ${ouvert ? '▴' : '▾'}`);
  await expect(bouton).toHaveAttribute('aria-expanded', String(ouvert));
  await expect(bouton).toHaveAttribute('aria-label', `${mot} : ${quoi}`);
  await expect(bouton).toHaveCSS('white-space', 'nowrap');
  const boite = await bouton.boundingBox();
  expect(Math.round(boite.width)).toBe(84);
  expect(boite.height).toBeLessThan(40); // une seule ligne de texte
}
