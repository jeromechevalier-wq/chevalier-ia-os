// Tout bouton « … » annonce son contenu (28/12/2026) : le nom accessible vient de la même fonction d'entrées que le menu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { libelleDuMenu } from '../js/os/ui.js';

const RACINE = fileURLToPath(new URL('../js', import.meta.url));

test('MA-1 le nom commence par le libellé d’avant, puis les entrées ; grisées dites, lignes d’information et séparateurs ignorés', () => {
  const items = [{ libelle: 'Modifier' }, { separateur: true }, { texte: 'Info' }, { libelle: 'Monter', desactive: true }, { libelle: '✓ Ville' }, { noeud: { textContent: ' Mode test ' } }];
  assert.equal(libelleDuMenu('Autres actions', items), 'Autres actions : Modifier, Monter (grisé), Ville, Mode test');
  assert.equal(libelleDuMenu('Actions : M. Durand', [{ libelle: 'Supprimer' }]), 'Actions : M. Durand — Supprimer');
  assert.equal(libelleDuMenu('Plus d’actions', []), 'Plus d’actions');
});

test('MA-2 chaque bouton à l’icône « … » passe par annoncerMenu (hors Visites)', () => {
  const fautifs = [];
  for (const nom of readdirSync(RACINE, { recursive: true })) {
    if (!nom.endsWith('.js') || nom.startsWith(join('modules', 'visites'))) continue;
    const texte = readFileSync(join(RACINE, nom), 'utf8');
    const boutons = texte.split("icone('ellipsis'").length - 1;
    const annonces = [...texte.matchAll(/(?<!function )annoncerMenu\(/g)].length;
    if (boutons > annonces) fautifs.push(`${nom} : ${boutons} « … », ${annonces} annoncerMenu`);
  }
  assert.deepEqual(fautifs, []);
});
