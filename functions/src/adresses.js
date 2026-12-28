// Les deux adresses de la fonction `mcp`, FERMÉ PAR DÉFAUT (26/12/2026). « /mcp » et « / » (adresse directe du service) : le serveur d'avant, sans rien y changer
// (mcp/gestionnaire.js) ; « /assistant » : le catalogue en lecture seule (mcp/assistant/) ; les routes de connexion de chacune ; TOUT AUTRE chemin : 404.
// La comparaison porte sur le chemin BRUT : ni `..`, ni `%xx`, ni majuscules ne sont interprétés.
import { originesAutorisees } from './oauth/config.js';
import { journaliser } from './securite/journaux.js';

export const CHEMINS_MCP = Object.freeze(['/', '/mcp', '/mcp/']);
export const CHEMINS_ASSISTANT = Object.freeze(['/assistant', '/assistant/']);
/** Les routes de connexion de « /mcp » (sans la barre finale). */
export const ROUTES_CONNEXION_MCP = Object.freeze([
  '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp',
  '/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp',
  '/oauth/register', '/oauth/authorize', '/oauth/approve', '/oauth/token',
]);
export const cheminBrut = (req) => String(req.url || '/').split(/[?#]/)[0];

const refuser = (res, statut, erreur) => {
  res.writeHead(statut, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: erreur }));
};

/** `mcp` : le gestionnaire de « /mcp » ; `assistant` : la porte de « /assistant » ({ oauth, servir }), ou null = fermée (404). */
export function avecSecondeAdresse(mcp, assistant, { journal = journaliser, maintenant = () => Date.now() } = {}) {
  return async function adresses(req, res) {
    const chemin = cheminBrut(req);
    if (CHEMINS_MCP.includes(chemin) || ROUTES_CONNEXION_MCP.includes(chemin.replace(/(?<=.)\/+$/, ''))) return mcp(req, res);
    const debut = maintenant();
    const infos = { adresse: 'assistant' };
    res.on('finish', () => journal({ ...infos, dureeMs: maintenant() - debut, statut: res.statusCode }));
    const origine = req.headers.origin;
    if (origine !== undefined && !originesAutorisees().includes(origine)) { infos.code = 'origine'; return refuser(res, 403, 'origine_refusee'); }
    // Seulement ses propres adresses, comparées telles quelles : un chemin détourné n'atteint ni le routeur de connexion ni le catalogue.
    const nu = chemin.replace(/(?<=.)\/+$/, '');
    const connexion = /^\/oauth\/assistant\/(register|authorize|approve|token)$/.test(nu) || /^\/\.well-known\/oauth-(protected-resource|authorization-server)\/assistant$/.test(nu);
    if (assistant && connexion && await assistant.oauth.traiter(req, res, infos)) return undefined;
    if (assistant && CHEMINS_ASSISTANT.includes(chemin)) return assistant.servir(req, res, infos);
    delete infos.adresse;
    infos.code = 'chemin';
    return refuser(res, 404, 'introuvable');
  };
}
