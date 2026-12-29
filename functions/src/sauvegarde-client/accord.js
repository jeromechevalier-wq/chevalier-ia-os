// Sauvegarde du client (PR C2) : l'accord « Autoriser », donné une fois. Aucun écran de l'application : un LIEN signé (7 jours), fabriqué par
// scripts/maison/sauvegarde-client-lien.js, mène à la page de Google ; au retour, la fonction range l'accord dans le coffre des secrets et répond par une ligne de texte.
// Sécurité : le lien ne suffit pas. L'accord n'est gardé que s'il vient du compte écrit dans le réglage : quelqu'un d'autre qui aurait le lien ne peut pas
// faire partir la sauvegarde vers SON Drive.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { adresseAccord, echangerCode, creerDrive, PORTEE } from './drive.js';
import { SECRET_BASE, nomSecretReglage, nomSecretAccord, lireBaseSauvegarde, lireReglage } from './branchement.js';

export const DUREE_LIEN_S = 7 * 24 * 3600;
const signer = (cle, expiration) => createHmac('sha256', cle).update(`accord-sauvegarde\n${expiration}`).digest('base64url');

export const fabriquerJeton = (cle, maintenantS, dureeS = DUREE_LIEN_S) => `${maintenantS + dureeS}.${signer(cle, maintenantS + dureeS)}`;

export function jetonValide(cle, jeton, maintenantS) {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(String(jeton ?? ''));
  if (!m) return false;
  const expiration = Number(m[1]);
  if (expiration < maintenantS || expiration > maintenantS + DUREE_LIEN_S + 60) return false;
  return timingSafeEqual(Buffer.from(signer(cle, expiration)), Buffer.from(m[2]));
}

/** `requete` : { methode, query } → { statut, texte, adresse? }. Ne lève jamais ; aucun texte ne cite un compte, un code ni un jeton. */
export function creerServiceAccord({ lireSecret, ecrireSecret, retour, fetch = globalThis.fetch, maintenant = Date.now, journal = () => {} }) {
  const dire = (statut, texte, motif) => {
    journal({ severity: statut >= 500 ? 'ERROR' : 'INFO', evenement: 'sauvegarde_client_accord', motif, statut });
    return { statut, texte };
  };
  return async function accord({ methode, query = {} }) {
    if (methode !== 'GET') return dire(405, 'Méthode refusée.', 'methode');
    let espace;
    let reglage;
    try {
      ({ espace } = lireBaseSauvegarde(await lireSecret(SECRET_BASE)));
      reglage = lireReglage(await lireSecret(nomSecretReglage(espace)));
    } catch { reglage = null; }
    if (!reglage) return dire(404, 'Rien à autoriser ici.', 'pas_branchee');
    const maintenantS = Math.floor(maintenant() / 1000);
    const depart = typeof query.lien === 'string';
    const jeton = depart ? query.lien : query.state;
    if (!jetonValide(reglage.clientSecret, jeton, maintenantS)) return dire(403, 'Ce lien n’est plus valable. Demandez-en un nouveau.', 'lien_refuse');
    if (depart) return { statut: 302, texte: '', adresse: adresseAccord({ clientId: reglage.clientId, retour: retour(), etat: jeton, compte: reglage.compte }) };
    if (typeof query.code !== 'string' || !query.code) return dire(200, 'Rien n’a été autorisé. Vous pouvez rouvrir le lien.', 'refuse_par_la_personne');
    try {
      const r = await echangerCode({ fetch, clientId: reglage.clientId, clientSecret: reglage.clientSecret, code: query.code, retour: retour() });
      if (!String(r.scope ?? '').split(' ').includes(PORTEE) || typeof r.refresh_token !== 'string') return dire(200, 'L’accord est incomplet. Rouvrez le lien et cochez l’accès demandé.', 'incomplet');
      const { email } = await creerDrive({ fetch, jeton: r.access_token }).compte();
      if (email.toLowerCase() !== reglage.compte) return dire(403, 'Ce n’est pas le compte Google prévu pour la sauvegarde. Rouvrez le lien avec le bon compte.', 'autre_compte');
      await ecrireSecret(nomSecretAccord(espace), JSON.stringify({ refresh_token: r.refresh_token, compte: reglage.compte, le: new Date(maintenant()).toISOString() }));
      return dire(200, 'C’est autorisé. La sauvegarde partira toute seule. Vous pouvez fermer cette page.', 'accorde');
    } catch {
      return dire(500, 'L’accord n’a pas pu être enregistré. Réessayez avec le même lien.', 'echec');
    }
  };
}
