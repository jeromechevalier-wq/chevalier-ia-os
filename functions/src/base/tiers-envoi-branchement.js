// Le branchement de l'envoi à UN espace : lit son réglage (secret `<ESPACE>_LOGICIEL_CHANTIER_ENVOI`), fabrique la connexion et le connecteur. Rien n'est propre à un client :
// pas de réglage = « pas branché ». L'accès gardé en mémoire vaut pour l'instance, par espace.
import { creerConnecteurMcp, CODE_ENVOI_MCP } from './connecteurs/envoi-mcp.js';
import { creerTransportMcp } from './connecteurs/transport-mcp.js';
import { creerConnexionLogiciel, lireReglageEnvoi, nomSecretEnvoi } from './connecteurs/envoi-mcp-connexion.js';

export const NOM_FONCTION_RETOUR = 'retourLogicielChantier';

/** `adresseRetour()` : l'adresse https de notre fonction de retour. Rend `brancher(config, sousVerrou)`. */
export function creerBranchementEnvoi({ lireSecret, ecrireSecret, adresseRetour, fetchImpl = fetch, maintenant = Date.now }) {
  const caches = new Map();
  return async function brancher(config, sousVerrou) {
    const nom = nomSecretEnvoi(config.espace);
    const lire = async () => {
      let texte;
      try { texte = await lireSecret(nom); } catch { return null; }
      return lireReglageEnvoi(texte, [CODE_ENVOI_MCP]);
    };
    const reglage = await lire();
    if (!reglage) return null;
    let cache = caches.get(nom);
    if (!cache) caches.set(nom, cache = {});
    const connexion = creerConnexionLogiciel({ lire, ecrire: (r) => ecrireSecret(nom, JSON.stringify(r)), sousVerrou, fetchImpl, maintenant, cache });
    const { appelerOutil } = creerTransportMcp({ adresse: reglage.adresse, fetchImpl });
    const client = {
      ...creerConnecteurMcp({ appelerOutil, jeton: connexion.jeton }),
      async preparer() {
        const avant = cache.expire;
        await connexion.jeton();
        return { renouvele: cache.expire !== avant };
      },
    };
    const connectee = typeof reglage.renouvellement === 'string' && reglage.renouvellement !== '';
    return {
      connecteur: connectee ? client : null, client, reglee: true, connectee,
      demarrer: async (qui) => connexion.demarrer(qui, await adresseRetour()),
      terminer: (etat, code) => connexion.terminer(etat, code),
    };
  };
}

/** La page rendue au retour : un texte fixe, rien de la demande n'est recopié. */
export const pageRetour = (ok) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connexion</title>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${ok ? 'C’est connecté' : 'La connexion n’a pas abouti'}</h1>
<p>${ok ? 'Tu peux fermer cet onglet et revenir à l’application.' : 'Ferme cet onglet, puis recommence depuis les Réglages de l’application.'}</p>`;
