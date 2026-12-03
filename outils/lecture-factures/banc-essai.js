#!/usr/bin/env node
// Banc d'essai de la lecture des factures (PR 7a). Usage :
//   node outils/lecture-factures/banc-essai.js --dossier <dossier de factures HORS DÉPÔT> --cle-fichier <fichier privé contenant la clé OpenRouter> [--seulement <id>] [--sortie <fichier.md hors dépôt>]
// Les factures et la clé ne sont jamais dans le dépôt ; la clé n'est jamais affichée. Une référence facultative `<facture>.attendu.json` à côté du PDF permet de compter les champs et lignes justes.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { creerClientIA } from '../../functions/src/base/lecture-factures/client-ia.js';
import { lancerBanc, lireDossier } from './banc.js';

const arg = (nom) => { const i = process.argv.indexOf(`--${nom}`); return i > 0 ? process.argv[i + 1] : null; };
const dossier = arg('dossier'); const fichierCle = arg('cle-fichier');
if (!dossier || !fichierCle) { console.error('Usage : node outils/lecture-factures/banc-essai.js --dossier <dossier> --cle-fichier <fichier de clé> [--seulement <id>] [--sortie <fichier.md>]'); process.exit(2); }
const cle = readFileSync(fichierCle, 'utf8').trim();
const reglage = JSON.parse(readFileSync(fileURLToPath(new URL('./candidats.json', import.meta.url)), 'utf8'));
const seulement = arg('seulement');
const candidats = reglage.candidats.filter((c) => !seulement || c.id === seulement);
const fichiers = lireDossier(dossier);
console.log(`Banc d'essai : ${fichiers.length} factures, ${candidats.length} candidat(s). Prix convertis à 0,9 € le dollar (taux fixe du 03/12/2026).\n`);
const morceaux = [];
await lancerBanc({ candidats, fichiers, client: creerClientIA({ cle }), ecrire: (t) => { console.log(`${t}\n`); morceaux.push(t); } });
if (arg('sortie')) writeFileSync(arg('sortie'), `${morceaux.join('\n\n')}\n`);
