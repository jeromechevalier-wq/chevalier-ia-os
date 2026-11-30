// Lecture chez Google des deux secrets de la démo (brief A4, C3 et C8 du 28/11/2026), par l'identité fédérée du robot (aucune clé).
//   - le secret partagé du webhook (secret existant, créé avant la règle des noms : il n'est pas renommé) ;
//   - OS_DEMO_VOCAL_N8N_WEBHOOK : JSON { adresse, entete } (l'adresse du webhook et le NOM de l'en-tête du secret partagé).
// Chaque valeur est masquée dans le journal DÈS sa lecture, avant toute autre chose. Toute panne devient E_SECRETS, sans détail.
// Le client Google est importé à la demande (les tests n'installent rien).
import { ErreurRobot } from '../commun/journal.js';

export const SECRET_PARTAGE = 'n8n-secret-partage';
export const SECRET_WEBHOOK = 'OS_DEMO_VOCAL_N8N_WEBHOOK';
const NOM_ENTETE = /^[A-Za-z0-9-]{1,80}$/;
const PROJET = /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/;

async function clientGoogle() {
  const m = await import('@google-cloud/secret-manager');
  const Client = m.SecretManagerServiceClient ?? m.default?.SecretManagerServiceClient;
  return new Client();
}

/** Rend { secret, adresse, entete }. `client` : fonction qui rend un client { accessSecretVersion } (injectée par les tests). */
export async function lireSecretsDemo({ projet, journal, client = clientGoogle }) {
  if (typeof projet !== 'string' || !PROJET.test(projet.trim())) throw new ErreurRobot('E_SECRETS');
  const p = projet.trim();
  journal.masquer(p);
  let c;
  try { c = await client(); } catch { throw new ErreurRobot('E_SECRETS'); }
  const lire = async (nom) => {
    const [version] = await c.accessSecretVersion({ name: `projects/${p}/secrets/${nom}/versions/latest` });
    const v = version?.payload?.data;
    const t = (typeof v === 'string' ? v : Buffer.from(v ?? '').toString('utf8')).trim();
    if (!t) throw new Error('vide');
    journal.masquer(t);
    return t;
  };
  let secret, brut;
  try {
    secret = await lire(SECRET_PARTAGE);
    brut = await lire(SECRET_WEBHOOK);
  } catch { throw new ErreurRobot('E_SECRETS'); }
  let r;
  try { r = JSON.parse(brut); } catch { throw new ErreurRobot('E_SECRETS'); }
  const adresse = typeof r?.adresse === 'string' ? r.adresse.trim() : '';
  const entete = typeof r?.entete === 'string' ? r.entete.trim() : '';
  let https = false;
  try { https = new URL(adresse).protocol === 'https:'; } catch { https = false; }
  if (!https || !NOM_ENTETE.test(entete)) throw new ErreurRobot('E_SECRETS');
  journal.masquer(adresse);
  return { secret, adresse, entete };
}
