// La seconde adresse « /assistant » : jeton OAuth de CETTE adresse seulement, puis protocole MCP « Streamable HTTP » sans session, sur un contexte FERMÉ.
// Lecture seule, tenue deux fois : le catalogue (actions.js) ne contient que des lectures, et son jeton ne sert nulle part ailleurs (oauth/magasin.js).
// Elle n'utilise pas le contexte de servirMcp : ni données, ni écriture, ni stockage, ni e-mail, ni Achats. Tout ce qu'elle lit lui est injecté.
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { extraireBearer } from '../../securite/jetons.js';
import { journaliser } from '../../securite/journaux.js';
import { ErreurLimite, limitesDuJeton } from '../../securite/limites.js';
import { FORMATS } from '../../oauth/magasin.js';
import { VERSION_SERVEUR } from '../../version.js';
import { voieDeLAssistant } from '../voie-assistant.js';
import { ACTIONS, ANNOTATIONS, actionsPermises } from './actions.js';
import { ErreurAssistant, MESSAGE_ERREUR_INCONNUE } from './erreurs.js';
import { nomDeLEspace } from './espace.js';
import { INSTRUCTIONS } from './instructions.js';
import { reponse } from './reponses.js';

export const NOM_SERVEUR = 'Chevalier IA OS';

const refuser = (res, statut, erreur, entetes = {}) => {
  res.writeHead(statut, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...entetes });
  res.end(JSON.stringify({ error: erreur }));
};

/** Schéma strict : un paramètre inconnu est refusé, avec une phrase en français. */
const schema = (parametres) => z.strictObject(parametres, {
  error: (i) => (i.code === 'unrecognized_keys' ? `Paramètre inconnu : ${i.keys.join(', ').slice(0, 80)}. Retire-le et recommence.` : undefined),
});

/**
 * `oauth` : le routeur de CETTE adresse (verifierAcces n'accepte que ses jetons, et revérifie les comptes) ;
 * `lecteurs` : { modules() → { etat: 'present' | 'indisponible', actifs: [] }, pour l'appelant donné ; identite() → fiche Identité légale ; repliEspace() → texte } ;
 * `lire` : fonction qui rend le service de lecture (base/assistant-lecture.js) ; `adresseApplication` : () → https://…
 */
export function creerPorteAssistant({ oauth, limiteur = null, lecteurs, lire, adresseApplication, urlMetadonnees, actions = ACTIONS, journal = journaliser, maintenant = () => Date.now() }) {
  async function servir(req, res, infos) {
    if (req.method !== 'POST') { infos.code = 'methode'; return refuser(res, 405, 'methode_refusee', { Allow: 'POST' }); }
    const defi = { 'WWW-Authenticate': `Bearer resource_metadata="${urlMetadonnees()}"` };
    const bearer = extraireBearer(req.headers.authorization);
    // Un porteur qui n'a pas la forme d'un jeton d'accès OAuth (dont les jetons fixes « cia_… ») est refusé avant toute lecture ; leur secret n'est jamais lu ici.
    if (typeof bearer !== 'string' || !FORMATS.acces.test(bearer)) { infos.code = 'jeton'; return refuser(res, 401, 'non_autorise', defi); }
    let jeton;
    try { jeton = await oauth.verifierAcces(bearer); } catch { infos.code = 'oauth_illisible'; return refuser(res, 503, 'indisponible'); }
    if (!jeton) { infos.code = 'jeton'; return refuser(res, 401, 'non_autorise', defi); }
    Object.assign(infos, { jeton: jeton.jeton, acteur: jeton.acteur, profil: jeton.profil });
    try {
      limiteur?.requete(jeton.jeton, limitesDuJeton(jeton)); // le même compteur que /mcp pour la même personne
    } catch (e) {
      if (!(e instanceof ErreurLimite)) throw e;
      infos.code = 'limite_requetes';
      return refuser(res, 429, 'limite_depassee', { 'Retry-After': String(e.reessayerDansS) });
    }
    const etat = await lecteurs.modules(jeton.email);
    if (etat.etat === 'indisponible') { infos.code = 'modules_illisibles'; return refuser(res, 503, 'indisponible'); }
    if (etat.trace) journal({ adresse: 'assistant', ...etat.trace });
    const modules = Object.freeze([...etat.actifs]);
    const permises = actionsPermises(actions, modules);
    const message = Array.isArray(req.body) ? req.body[0] : req.body;
    if (typeof message?.method === 'string' && /^[a-z/_]{1,40}$/.test(message.method)) infos.methodeMcp = message.method;
    if (message?.method === 'tools/call') infos.outil = permises.some((a) => a.nom === message.params?.name) ? message.params.name : 'inconnu';

    const espace = await nomDeLEspace(lecteurs.identite, lecteurs.repliEspace);
    const serveur = new McpServer({ name: `${NOM_SERVEUR} - ${espace}`, version: VERSION_SERVEUR }, { instructions: INSTRUCTIONS });
    for (const action of permises) {
      serveur.registerTool(action.nom, { description: action.description, annotations: ANNOTATIONS, inputSchema: schema(action.parametres) }, async (args) => {
        // Contexte FERMÉ : exactement ces champs (un test le vérifie).
        const contexte = Object.freeze({
          args, email: jeton.email, acteur: jeton.acteur, voie: voieDeLAssistant(jeton.acteur), maintenant: new Date(maintenant()), espace, modules,
          lire: lire(), baseLien: adresseApplication(),
        });
        try {
          const resultat = reponse({ espace, ...(await action.executer(contexte)) }, { actions: permises.map((a) => a.nom) });
          return { content: [{ type: 'text', text: JSON.stringify(resultat) }], structuredContent: resultat };
        } catch (e) {
          if (e instanceof ErreurAssistant) { infos.code = e.code; return { isError: true, content: [{ type: 'text', text: e.message }] }; }
          infos.code = 'erreur_outil';
          process.stderr.write(`${JSON.stringify({ severity: 'ERROR', action: 'assistant_erreur', outil: action.nom, nom: String(e?.name ?? typeof e).slice(0, 80) })}\n`);
          return { isError: true, content: [{ type: 'text', text: MESSAGE_ERREUR_INCONNUE }] };
        }
      });
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); serveur.close(); });
    try {
      await serveur.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      infos.code = 'erreur_interne';
      if (!res.headersSent) refuser(res, 500, 'erreur_interne');
    }
  }

  return { oauth, servir };
}
