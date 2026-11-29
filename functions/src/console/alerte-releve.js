// Alerte du relevé horaire de la Console (A61, 29/11/2026) : un e-mail à Jérôme quand un bâtiment DEVIENT injoignable, un e-mail quand il REDEVIENT joignable.
// Fichier SANS dépendance : importé par console/releve.js (la fonction planifiée `consoleReleve`) et par scripts/console-alerte-injoignable.js (création de l'alerte chez Google).
//
// Le moyen d'envoi est celui que le dépôt utilise déjà côté Google pour écrire à Jérôme (« alerte des refus » des maisons, scripts/maison/alerte-refus.js) :
// la fonction écrit UNE ligne de journal au changement d'état, et une alerte de Cloud Monitoring sur cette ligne envoie l'e-mail au canal e-mail du projet.
// Pourquoi pas un envoi direct depuis la fonction : le code du serveur n'envoie jamais de courrier (garantie verrouillée par tests/devis-garantie-email.test.js,
// seule exception : les robots GitHub) et il faudrait un nouveau secret (réglage SMTP) dans le projet. L'adresse de Jérôme vit dans le canal e-mail de Monitoring,
// jamais dans le dépôt.
//
// La ligne ne porte que la sorte du bâtiment (« os », « immeuble » ou « maison »), jamais la clé d'une maison, un nom ni un projet (même règle que le journal du relevé).

/** Le texte exact de la ligne de journal, un par changement : c'est sur lui que filtre l'alerte de Monitoring. */
export const MESSAGES_ALERTE_RELEVE = Object.freeze({
  injoignable: 'console releve alerte injoignable',
  joignable: 'console releve alerte joignable',
});

/** Sorte d'un bâtiment : « os » et « immeuble » gardent leur clé fixe ; toute autre clé (une maison du registre) devient « maison ». */
export const sorteDe = (cle) => (cle === 'os' || cle === 'immeuble' ? cle : 'maison');

/** La ligne de journal d'une alerte : { severity, message, sorte } ; rien d'autre. `transition` : 'injoignable' ou 'joignable'. */
export function ligneAlerteReleve({ transition, sorte } = {}) {
  const t = transition === 'joignable' ? 'joignable' : 'injoignable';
  return JSON.stringify({
    severity: t === 'injoignable' ? 'WARNING' : 'NOTICE',
    message: MESSAGES_ALERTE_RELEVE[t],
    sorte: sorte === 'os' || sorte === 'immeuble' ? sorte : 'maison',
  });
}
