// Envoi de l'e-mail récapitulatif d'un robot (brief A4, 28/11/2026), par SMTP depuis la boîte de Charles.
// N'importe PAS nodemailer : l'appelant le lui passe (chaque robot a son propre package.json, la conformité aussi).
// Réglage SMTP : JSON { hote, port, utilisateur, mot_de_passe, de } (secret GitHub SMTP_ROBOT, masqué par secrets-tri.js).
// Toute panne devient une ErreurRobot avec un code seul (E_SMTP_REGLAGE, E_DESTINATAIRE, E_COURRIEL, E_COURRIEL_REFUSE) :
// le message de nodemailer (hôte, compte, réponse du serveur) n'est jamais repris.
import { ErreurRobot } from './journal.js';

const ADRESSE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Lit et vérifie le réglage SMTP (texte JSON ou objet). */
export function lireSmtp(brut) {
  let r;
  try { r = typeof brut === 'string' ? JSON.parse(brut) : brut; } catch { throw new ErreurRobot('E_SMTP_REGLAGE'); }
  const port = Number(r?.port);
  const textes = ['hote', 'utilisateur', 'mot_de_passe', 'de'];
  if (!r || typeof r !== 'object' || !textes.every((k) => typeof r[k] === 'string' && r[k].trim()) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ErreurRobot('E_SMTP_REGLAGE');
  }
  return { hote: r.hote.trim(), port, utilisateur: r.utilisateur.trim(), mot_de_passe: r.mot_de_passe, de: r.de.trim() };
}

/**
 * Envoie un e-mail. `piecesEnLigne` : [{ nom, contenu (Buffer), cid }] pour une image appelée par `cid:` dans le HTML.
 * Rend { acceptes } (nombre de destinataires acceptés par le serveur).
 */
export async function envoyerCourriel({ nodemailer, smtp, a, objet, html, texte, piecesEnLigne = [] }) {
  const reglage = lireSmtp(smtp);
  if (typeof a !== 'string' || !ADRESSE.test(a.trim())) throw new ErreurRobot('E_DESTINATAIRE');
  if (!nodemailer || typeof nodemailer.createTransport !== 'function') throw new ErreurRobot('E_COURRIEL');
  let transport;
  try {
    transport = nodemailer.createTransport({
      host: reglage.hote,
      port: reglage.port,
      secure: reglage.port === 465,
      requireTLS: reglage.port !== 465,
      auth: { user: reglage.utilisateur, pass: reglage.mot_de_passe },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 30_000,
      logger: false,
      debug: false,
    });
    const info = await transport.sendMail({
      from: reglage.de,
      to: a.trim(),
      subject: objet,
      text: texte,
      html,
      attachments: piecesEnLigne.map((p) => ({ filename: p.nom, content: p.contenu, cid: p.cid })),
    });
    const acceptes = Array.isArray(info?.accepted) ? info.accepted.length : 0;
    if (!acceptes) throw new ErreurRobot('E_COURRIEL_REFUSE');
    return { acceptes };
  } catch (e) {
    if (e instanceof ErreurRobot) throw e;
    throw new ErreurRobot('E_COURRIEL');
  } finally {
    try { transport?.close?.(); } catch { /* rien à dire */ }
  }
}
