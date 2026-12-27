// Faux réseau du module témoin : les actions `temoin_*` de la porte, en mémoire, posé par le crochet de test `window.__accesBase` (émulateurs seulement).
// Aucune vraie base ; données inventées. À poser AVANT `connecter`. `window.__appels` garde les appels reçus ; `window.__faux` l'état (les options se changent en cours de test).
import { ecrireDocument } from './outils.js';

const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
export const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const fiche = (n, x = {}) => ({ id: uid(n), nom: `Fiche ${n}`, jour: '2026-12-01', montant: 100, etat: 'a_faire', retiree: false, ...x });
export const FICHES = () => [
  fiche(1, { nom: 'Atelier du bois', jour: '2026-12-03', montant: 1250.5 }),
  fiche(2, { nom: 'Bureau X.Y.Z. Négoce', jour: '2026-12-20', montant: 480, etat: 'fait' }),
  fiche(3, { nom: 'Chantier de la gare', jour: '2026-11-15', montant: 100 }),
  fiche(4, { nom: 'Dépôt nord', jour: '2026-12-10', montant: 3200, etat: 'fait' }),
];

/**
 * `options` : { fiches, panne: ['lire_liste', …] (la porte répond 500), refus: { '<action>': { statut, code, message } }, lent: ['<action>'] }.
 */
export async function poserFauxTemoin(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(({ o }) => {
    window.__faux = o;
    window.__appels = [];
    let suite = 900;
    const neuf = () => `00000000-0000-4000-8000-${String(suite++).padStart(12, '0')}`;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const refus = (statut, code, message) => rep({ code, message }, statut);
    const vue = ({ id, nom, jour, montant, etat }) => ({ id, nom, jour, montant, etat });
    const vivantes = () => o.fiches.filter((f) => !f.retiree);
    const actions = {
      lire_liste: () => ({ fiches: vivantes().map(vue) }),
      exporter: () => ({ fiches: vivantes().map(vue) }),
      lire_fiche: (c) => {
        const f = vivantes().find((x) => x.id === c.fiche_id);
        return f ? { fiche: vue(f) } : refus(404, 'fiche_introuvable', 'Fiche introuvable.');
      },
      ajouter: (c) => {
        if (c.confirme !== true) return refus(400, 'confirmation_manquante', 'Rien n’est écrit sans confirmation.');
        if (!c.nom || !/^\d{4}-\d{2}-\d{2}$/.test(c.jour) || typeof c.montant !== 'number') return refus(400, 'saisie_invalide', 'Saisie invalide.');
        const f = { id: neuf(), nom: c.nom, jour: c.jour, montant: c.montant, etat: 'a_faire', retiree: false };
        o.fiches.push(f);
        return { ecrit: true, id: f.id };
      },
      retirer: (c) => {
        if (c.confirme !== true) return refus(400, 'confirmation_manquante', 'Rien n’est écrit sans confirmation.');
        const f = vivantes().find((x) => x.id === c.fiche_id);
        if (!f) return refus(404, 'fiche_introuvable', 'Fiche introuvable.');
        f.retiree = true; // jamais de vraie suppression
        return { ecrit: true };
      },
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      const nom = /^\/action\/temoin_(\w+)$/.exec(u.pathname)?.[1];
      if (!nom) return rep({ message: 'inconnu' }, 404);
      if (o.lent.includes(nom)) await new Promise((f) => { setTimeout(f, 600); });
      if (o.panne.includes(nom)) return refus(500, 'panne', 'Panne.');
      if (o.refus[nom]) return refus(o.refus[nom].statut, o.refus[nom].code, o.refus[nom].message);
      if (!actions[nom]) return refus(404, 'action_inconnue', 'Action inconnue.');
      const r = actions[nom](corps ?? {});
      return r instanceof Response ? r : rep({ ok: true, ...r });
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { o: { fiches: FICHES(), panne: [], refus: {}, lent: [], ...options } });
}

/** Les appels reçus par la porte pour l'action `temoin_<action>` (toutes les actions témoin sans argument). */
export const appels = (page, action = null) => page.evaluate((a) => (window.__appels ?? []).filter((x) => (a ? x.chemin === `/action/temoin_${a}` : x.chemin.startsWith('/action/temoin_'))).map((x) => x.corps), action);
