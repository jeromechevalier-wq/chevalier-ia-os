// LE SEUL fichier du dépôt qui parle à un serveur de messagerie en lecture (Courrier PR 5, 07/12/2026 ; verrouillé par tests/courrier-releve.test.js).
// LECTURE SEULE : la boîte est ouverte en `readOnly` (EXAMINE) et les contenus sont lus sans rien marquer « lu » (BODY.PEEK, fait par la bibliothèque).
// Aucune commande qui change la boîte (drapeaux, copie, déplacement, suppression, ajout, création de dossier) et aucun envoi. Journal de la bibliothèque coupé.
import { ImapFlow } from 'imapflow';

export const DELAI_CONNEXION_MS = 15_000;
export const DELAI_INACTIVITE_MS = 60_000;
const UN_JOUR = 24 * 3600 * 1000;

/** `reglage` : { hote, port, utilisateur, mot_de_passe }. Rend { uidvalidity, lister(depuis), source(uid), entetes(uid), fermer() }. */
export async function ouvrirBoite(reglage, { Client = ImapFlow } = {}) {
  const client = new Client({
    host: reglage.hote, port: reglage.port, secure: true, tls: { rejectUnauthorized: true },
    auth: { user: reglage.utilisateur, pass: reglage.mot_de_passe },
    logger: false, emitLogs: false, disableAutoIdle: true,
    connectionTimeout: DELAI_CONNEXION_MS, greetingTimeout: DELAI_CONNEXION_MS, socketTimeout: DELAI_INACTIVITE_MS,
  });
  // Sans écouteur, une coupure ferait tomber le processus. L'erreur n'est jamais journalisée (elle peut contenir l'hôte ou l'utilisateur) : la commande en cours échoue.
  client.on('error', () => {});
  const fermer = async () => { try { await client.logout(); } catch { try { client.close(); } catch { /* déjà fermée */ } } };
  let boite;
  try {
    await client.connect();
    boite = await client.mailboxOpen('INBOX', { readOnly: true });
  } catch (e) {
    try { client.close(); } catch { /* déjà fermée */ }
    throw e;
  }
  const un = async (uid, quoi) => {
    const m = await client.fetchOne(String(uid), quoi, { uid: true });
    if (!m) throw new Error('message_introuvable');
    return m;
  };
  return {
    uidvalidity: Number(boite.uidValidity),
    /** Les e-mails reçus depuis `depuis` (date INTERNE du serveur) : [{ uid, date, taille }], les plus anciens d'abord. « SINCE » ne compare que des jours : tri fin ici. */
    async lister(depuis) {
      const uids = await client.search({ since: new Date(depuis.getTime() - UN_JOUR) }, { uid: true });
      // La bibliothèque rend `false` (sans lever) quand le serveur refuse la recherche : sans ceci, la tournée dirait « reussie » avec aucun e-mail, et la panne resterait muette.
      if (!Array.isArray(uids)) throw new Error('recherche_refusee');
      if (!uids.length) return [];
      const liste = [];
      for await (const m of client.fetch(uids, { uid: true, internalDate: true, size: true }, { uid: true })) {
        const date = new Date(m.internalDate);
        if (date.getTime() >= depuis.getTime()) liste.push({ uid: Number(m.uid), date, taille: Number(m.size) });
      }
      return liste.sort((a, b) => a.uid - b.uid);
    },
    async source(uid) { return (await un(uid, { source: true })).source; },
    async entetes(uid) { return (await un(uid, { headers: true })).headers; },
    fermer,
  };
}
