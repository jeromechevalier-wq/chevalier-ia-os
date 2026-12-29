// Pour les essais seulement (node --import) : inscrit dans la liste des maisons préparées l'empreinte du projet inventé `maison-essai`, sans toucher au fichier.
import { register } from 'node:module';
import { createHash } from 'node:crypto';

const empreinte = createHash('sha256').update('maison-essai').digest('hex');
const crochet = `export async function load(url, contexte, suivant) {
  const r = await suivant(url, contexte);
  if (!url.endsWith('/sauvegarde-client/maisons-preparees.js')) return r;
  const repere = 'MAISONS_PREPAREES = Object.freeze([';
  const source = String(r.source);
  if (!source.includes(repere)) throw new Error('liste des maisons préparées introuvable');
  return { ...r, source: source.replace(repere, repere + "'${empreinte}',") };
}`;
register(`data:text/javascript,${encodeURIComponent(crochet)}`);
