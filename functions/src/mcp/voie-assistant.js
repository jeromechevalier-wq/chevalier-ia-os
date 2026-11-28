// Voie d'un assistant (PR A6, 28/11/2026) : déplacée du fichier des outils du catalogue de vente (Devis 0.2.0, PR 4), réexportée là-bas (aucun import existant ne casse).
// Commune aux outils du catalogue de vente (outils `*_vente`) et aux outils Achats (mcp/outils/achats.js) : la base note « par où » (assistant:claude,
// assistant:chatgpt, assistant) d'après la voie choisie ICI, jamais d'après les arguments de l'outil.
// Ce fichier n'importe rien (le dossier mcp/ est copié chez les clients).

/** Voie du service d'après l'acteur du jeton VÉRIFIÉ (acteurDuCompte, oauth/magasin.js) : chatgpt-… → assistant_chatgpt, claude-ai-… → assistant_claude, sinon assistant. */
export function voieDeLAssistant(acteur) {
  if (typeof acteur !== 'string') return 'assistant';
  if (/^chatgpt-/.test(acteur)) return 'assistant_chatgpt';
  if (/^claude-ai-/.test(acteur)) return 'assistant_claude';
  return 'assistant';
}
