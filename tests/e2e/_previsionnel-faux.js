// Faux réseau du module Prévisionnel (PR 6) pour les essais dans le navigateur : la porte `previsionnel_*`, posée par le crochet de test `window.__accesBase` (émulateurs seulement).
// Les réponses sont CALCULÉES DANS NODE par le vrai service du serveur (functions/src/base/previsionnel-base.js) sur une fausse base en mémoire et un faux stockage : l'écran reçoit exactement ce que
// le serveur rend, de bout en bout (dépôt du classeur fabriqué, rapprochement des lignes, motifs). Aucune vraie base, aucune vraie identité. Données inventées (« Salarié 1 », montants de 100 €).
import { ecrireDocument } from './outils.js';
import { creerServicePrevisionnel } from '../../functions/src/base/previsionnel-base.js';
import { validerConfiguration } from '../../functions/src/base/porte-base.js';
import { fausseBase } from '../_previsionnel-fausse-base.js';
import { fabriquerClasseur } from '../_previsionnel-classeur.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [https('app.exemple.test')] };

/**
 * `options` : { email (le compte qui appelle), comptes (liste autorisée ; défaut = [email]), classeur (octets d'un .xlsx déjà déposé, ou null = aucun fichier), refus: { statut, code, message },
 * sansConnexion, enAttente, transformer(nom, reponse) → reponse (retouche une réponse du serveur, ex. pour fabriquer un cas rare) }. À poser AVANT `connecter`. Rend { deposer(octets, nom), appeler(action, corps) } pour préparer l'état depuis le test (ex. valider un mois, redéposer).
 * `window.__appels` : tous les appels (chemin, corps) vus par le navigateur.
 */
export async function poserFauxPrevisionnel(page, options = {}) {
  if (!options.sansConnexion) await ecrireDocument('base_parametres/connexion', FICHE());
  const base = fausseBase();
  const fichiers = new Map();
  const stockage = { async ecrire(b, n, c) { fichiers.set(n, Buffer.from(c)); }, async lire(b, n) { return fichiers.has(n) ? { contenu: fichiers.get(n) } : null; } };
  const email = options.email;
  const creer = (comptes) => creerServicePrevisionnel({ lireConfiguration: async () => validerConfiguration(JSON.stringify(SECRET)), ouvrirConnexion: base.ouvrir, stockage, comptesPrevisionnel: comptes, comptesTitulaires: [] });
  const service = creer(options.comptes ?? [email]);   // le service que l'écran appelle (peut refuser le compte)
  const preparation = creer([email]);                  // le service du test (dépôt du classeur, validation d'un mois : toujours autorisé)
  const appeler = (action, corps = {}) => service.executer({ voie: 'navigateur', email }, { ...corps, action });
  const appelerTest = (action, corps = {}) => preparation.executer({ voie: 'navigateur', email }, { ...corps, action });
  const deposer = (octets, nom = options.nom ?? 'previsionnel.xlsx') => appelerTest('previsionnel_deposer_fichier', { nom, contenu: Buffer.from(octets).toString('base64') });
  if (options.classeur !== null) await deposer(options.classeur ?? fabriquerClasseur().octets, options.nom ?? 'previsionnel.xlsx');
  await page.exposeFunction('__porte', async (nom, corps) => {
    try { const brut = { ok: true, ...(await appeler(nom, corps ?? {})) }; return { statut: 200, corps: options.transformer ? options.transformer(nom, brut) : brut }; } catch (e) { return { statut: e.statut ?? 500, corps: { code: e.code ?? 'erreur_base', message: e.message } }; }
  });
  await page.addInitScript((opts) => {
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method ?? 'GET', chemin: u.pathname, corps });
      if (u.pathname.startsWith('/action/') && init.method === 'POST') {
        if (opts.refus) return rep({ code: opts.refus.code, message: opts.refus.message }, opts.refus.statut);
        if (opts.enAttente) await new Promise((suite) => { window.__liberer = suite; });
        // Relecture lente (tests « relecture lente ») : la lecture de l'état attend `__lenteurLecture` ms.
        if (window.__lenteurLecture && u.pathname.endsWith('/previsionnel_lire_etat')) await new Promise((suite) => setTimeout(suite, window.__lenteurLecture));
        // Écriture lente puis refusée, lecture en panne (tests B2).
        if (window.__refusMontant && u.pathname.endsWith('/previsionnel_changer_montant')) { await new Promise((suite) => setTimeout(suite, 1500)); return rep(window.__refusMontant, 409); }
        if (window.__panneLecture && u.pathname.endsWith('/previsionnel_lire_etat')) return rep({ code: 'interne', message: 'Panne.' }, 500);
        const r = await window.__porte(u.pathname.slice('/action/'.length), corps);
        return rep(r.corps, r.statut);
      }
      return rep({ code: 'introuvable', message: 'Introuvable.' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { refus: options.refus ?? null, enAttente: options.enAttente === true });
  return { deposer, appeler: appelerTest, fichiers, base };
}
