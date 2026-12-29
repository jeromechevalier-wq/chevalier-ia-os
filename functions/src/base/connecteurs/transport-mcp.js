// Le transport d'un « connecteur d'assistant » (protocole MCP sur HTTP, JSON-RPC 2.0) : ouvrir une séance, appeler UN outil, rendre sa réponse. Aucun nom d'outil, de champ ni de logiciel ici.
// Un seul essai par demande : jamais de reprise (une écriture reprise toute seule pourrait créer deux fois). La redirection est refusée (le jeton ne part que vers l'adresse réglée).
import { ErreurAppel, TAILLE_REPONSE_MAX } from '../tiers-outils.js';

export const VERSION_PROTOCOLE = '2025-06-18';

/** La réponse JSON-RPC d'un corps « application/json » ou « text/event-stream » (le message qui porte `id`), sinon undefined. */
export function messageRpc(texte, type, id) {
  const lire = (t) => { try { return JSON.parse(t); } catch { return undefined; } };
  if (!String(type).includes('text/event-stream')) return lire(texte);
  for (const bloc of String(texte).split(/\r?\n\r?\n/)) {
    const m = lire(bloc.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n'));
    if (m && m.id === id) return m;
  }
  return undefined;
}

/**
 * `appelerOutil(nom, arguments, jeton, delaiMs)` → { erreur, donnees } : `donnees` = l'objet rendu par l'outil (structuredContent, sinon le texte JSON), `erreur` = isError.
 * Lève ErreurAppel (cle_refusee_ou_introuvable, trop_d_appels, injoignable, delai_depasse, reponse_illisible).
 */
export function creerTransportMcp({ adresse, fetchImpl = fetch }) {
  let numero = 0;
  async function poster(corps, { jeton, seance, delaiMs, appel }) {
    const echec = (raison, plus = {}) => new ErreurAppel(raison, { appel, ...plus });
    let r;
    try {
      r = await fetchImpl(adresse, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(delaiMs),
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${jeton}`, 'mcp-protocol-version': VERSION_PROTOCOLE,
          ...(seance ? { 'mcp-session-id': seance } : {}) },
        body: JSON.stringify(corps),
      });
    } catch (e) { throw echec(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'delai_depasse' : 'injoignable'); }
    if (r.status === 401 || r.status === 403) throw echec('cle_refusee_ou_introuvable', { statut: r.status });
    if (r.status === 429) throw echec('trop_d_appels', { statut: r.status });
    if (!r.ok) throw echec('injoignable', { statut: r.status });
    let texte;
    try { texte = await r.text(); } catch { throw echec('delai_depasse', { statut: r.status }); }
    if (texte.length > TAILLE_REPONSE_MAX) throw echec('reponse_illisible', { statut: r.status });
    return { texte, type: r.headers.get('content-type') ?? '', seance: r.headers.get('mcp-session-id'), statut: r.status };
  }

  async function appelerOutil(nom, args, jeton, delaiMs) {
    const debut = Date.now();
    const reste = () => Math.max(1000, delaiMs - (Date.now() - debut));
    const demander = async (method, params, seance) => {
      numero += 1;
      const id = numero;
      const r = await poster({ jsonrpc: '2.0', id, method, params }, { jeton, seance, delaiMs: reste(), appel: nom });
      const m = messageRpc(r.texte, r.type, id);
      if (!m) throw new ErreurAppel('reponse_illisible', { appel: nom, statut: r.statut });
      if (m.error) throw new ErreurAppel('refus_du_logiciel', { appel: nom, statut: r.statut, message: String(m.error.message ?? '') });
      return { resultat: m.result, seance: r.seance };
    };
    const ouverte = await demander('initialize', { protocolVersion: VERSION_PROTOCOLE, capabilities: {}, clientInfo: { name: 'envoi-des-achats', version: '1' } }, null);
    const seance = ouverte.seance;
    await poster({ jsonrpc: '2.0', method: 'notifications/initialized' }, { jeton, seance, delaiMs: reste(), appel: nom });
    const { resultat } = await demander('tools/call', { name: nom, arguments: args }, seance);
    let donnees = resultat?.structuredContent;
    const texte = (Array.isArray(resultat?.content) ? resultat.content : []).filter((c) => c?.type === 'text').map((c) => c.text).join('');
    if (!donnees) { try { donnees = JSON.parse(texte); } catch { donnees = undefined; } }
    return { erreur: resultat?.isError === true, donnees, texte };
  }

  return { appelerOutil };
}
