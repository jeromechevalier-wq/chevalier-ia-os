// Sauvegarde du client (PR C2) : l'accord « Autoriser », donné une fois. Aucun écran de l'application : un LIEN signé (7 jours), fabriqué par
// scripts/maison/sauvegarde-client-lien.js, mène à la page de Google ; au retour, la fonction range l'accord dans le coffre des secrets et répond par une ligne de texte.
// Sécurité : le lien ne suffit pas. L'accord n'est gardé que s'il vient du compte écrit dans le réglage : quelqu'un d'autre qui aurait le lien ne peut pas
// faire partir la sauvegarde vers SON Drive.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { adresseAccord, echangerCode, creerDrive, PORTEE, ErreurDrive } from './drive.js';
import { nomSecretReglage, nomSecretAccord, lireReglage, lireAccord } from './branchement.js';

export const DUREE_LIEN_S = 7 * 24 * 3600;
// Le projet et l'espace sont dans la signature : un lien ne vaut que pour l'installation qui l'a fabriqué. L'espace est aussi écrit en tête du lien : cette fonction n'a besoin d'aucun autre réglage.
const signer = (cle, expiration, { projet, espace }) => createHmac('sha256', cle).update(`accord-sauvegarde\n${projet}\n${espace}\n${expiration}`).digest('base64url');

const JETON = /^([a-z0-9][a-z0-9_-]{0,39})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;

export const fabriquerJeton = (cle, maintenantS, installation, dureeS = DUREE_LIEN_S) => `${installation.espace}.${maintenantS + dureeS}.${signer(cle, maintenantS + dureeS, installation)}`;

export function jetonValide(cle, jeton, maintenantS, installation) {
  const m = JETON.exec(String(jeton ?? ''));
  if (!m || m[1] !== installation.espace) return false;
  const expiration = Number(m[2]);
  if (expiration < maintenantS || expiration > maintenantS + DUREE_LIEN_S + 60) return false;
  return timingSafeEqual(Buffer.from(signer(cle, expiration, installation)), Buffer.from(m[3]));
}

/** `requete` : { methode, query } → { statut, texte, adresse? }. Ne lève jamais ; aucun texte ne cite un compte, un code ni un jeton. */
export function creerServiceAccord({ projet, lireSecret, ecrireSecret, retour, fetch = globalThis.fetch, maintenant = Date.now, journal = () => {} }) {
  const dire = (statut, texte, motif) => {
    journal({ severity: statut >= 500 ? 'ERROR' : 'INFO', evenement: 'sauvegarde_client_accord', motif, statut });
    return { statut, texte };
  };
  return async function accord({ methode, query = {} }) {
    if (methode !== 'GET') return dire(405, 'Méthode refusée.', 'methode');
    const depart = typeof query.lien === 'string';
    const jeton = depart ? query.lien : query.state;
    const refus = () => dire(403, 'Ce lien n’est plus valable. Demandez-en un nouveau.', 'lien_refuse');
    const espace = JETON.exec(String(jeton ?? ''))?.[1];
    if (!espace) return refus();
    let reglage;
    try { reglage = lireReglage(await lireSecret(nomSecretReglage(espace))); } catch { reglage = null; }
    if (!reglage) return dire(404, 'Rien à autoriser ici.', 'pas_branchee');
    const maintenantS = Math.floor(maintenant() / 1000);
    if (!jetonValide(reglage.clientSecret, jeton, maintenantS, { projet, espace })) return refus();
    if (depart) return { statut: 302, texte: '', adresse: adresseAccord({ clientId: reglage.clientId, retour: retour(), etat: jeton, compte: reglage.compte }) };
    if (typeof query.code !== 'string' || !query.code) return dire(200, 'Rien n’a été autorisé. Vous pouvez rouvrir le lien.', 'refuse_par_la_personne');
    try {
      const r = await echangerCode({ fetch, clientId: reglage.clientId, clientSecret: reglage.clientSecret, code: query.code, retour: retour() });
      if (!String(r.scope ?? '').split(' ').includes(PORTEE) || typeof r.refresh_token !== 'string') return dire(200, 'L’accord est incomplet. Rouvrez le lien et cochez l’accès demandé.', 'incomplet');
      const { email } = await creerDrive({ fetch, jeton: r.access_token }).compte();
      if (email.toLowerCase() !== reglage.compte) return dire(403, 'Ce n’est pas le compte Google prévu pour la sauvegarde. Rouvrez le lien avec le bon compte.', 'autre_compte');
      await ecrireSecret(nomSecretAccord(espace), JSON.stringify({ refresh_token: r.refresh_token, compte: reglage.compte, le: new Date(maintenant()).toISOString() }));
      return dire(200, 'C’est autorisé. La sauvegarde partira toute seule. Vous pouvez fermer cette page.', 'accorde');
    } catch (e) {
      // Page rechargée : Google refuse un code déjà utilisé. Si l'accord a bien été rangé depuis ce lien, le dire.
      if (e instanceof ErreurDrive && e.code === 'accord_retire') {
        const deja = await lireSecret(nomSecretAccord(espace)).then(lireAccord, () => null);
        const depuis = (Number(jeton.split('.')[1]) - DUREE_LIEN_S) * 1000;
        if (deja?.compte === reglage.compte && Date.parse(deja.le) >= depuis) return dire(200, 'C’est déjà autorisé. Vous pouvez fermer cette page.', 'deja_accorde');
      }
      return dire(500, 'L’accord n’a pas pu être enregistré. Réessayez avec le même lien.', 'echec');
    }
  };
}
