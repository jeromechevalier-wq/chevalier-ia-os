// Fausse porte des PRÉFÉRENCES PAR PERSONNE (PR P8 : bouton « Colonnes », « Enregistrer comme nouvelle vue ») pour les faux réseaux des pages à vues (Factures, Négociations, Prix et hausses).
// Les trois fonctions de la migration 059 : lister_preferences_personnes, enregistrer_preference_personne (remplace la ligne de la même clé), retirer_preference_personne (vrai si retirée).
// À poser AVANT le faux réseau de l'écran ; celui-ci commence par `const p = window.__fauxPreferences?.traiter(u, init); if (p) return p;`.
// Les lignes vivent dans sessionStorage : elles survivent à un rechargement de la page (comme la vraie base), pas d'un test à l'autre. Données inventées. Dépôt public.

/**
 * `options` : { preferences: lignes de départ [{ genre, type_liste, cle, contenu }], panne: 'lecture' | 'ecriture' | 'tout' | 'trop-gros' (la base refuse l'enregistrement : contenu trop gros) | null, lent: vrai = la lecture attend window.__libererPreferences() }.
 * Dans la page : window.__fauxPreferences.panne se change en cours de test ; window.__appelsPreferences garde les appels reçus ({ fonction, corps }).
 */
export async function poserFauxPreferences(page, options = {}) {
  await page.addInitScript(({ preferences, panne, lent }) => {
    const CLE = '__fauxPreferences';
    if (sessionStorage.getItem(CLE) === null) sessionStorage.setItem(CLE, JSON.stringify(preferences));
    const lire = () => JSON.parse(sessionStorage.getItem(CLE));
    const ecrire = (l) => sessionStorage.setItem(CLE, JSON.stringify(l));
    const rep = (statut, data) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json' } });
    window.__appelsPreferences = [];
    window.__fauxPreferences = {
      panne,
      lignes: lire,
      traiter(u, init = {}) {
        const m = /^\/rest\/v1\/rpc\/(lister_preferences_personnes|enregistrer_preference_personne|retirer_preference_personne)$/.exec(u.pathname);
        if (!m) return null;
        const corps = init.body ? JSON.parse(init.body) : {};
        window.__appelsPreferences.push({ fonction: m[1], corps });
        const enPanne = window.__fauxPreferences.panne;
        if (m[1] === 'lister_preferences_personnes') {
          if (enPanne === 'lecture' || enPanne === 'tout') return rep(500, { message: 'panne simulée' });
          const reponse = () => rep(200, lire().filter((l) => l.type_liste === corps.p_type_liste));
          return lent ? new Promise((fin) => { window.__libererPreferences = () => fin(reponse()); }) : reponse();
        }
        if (enPanne === 'ecriture' || enPanne === 'tout') return rep(500, { message: 'panne simulée' });
        if (enPanne === 'trop-gros' && m[1] === 'enregistrer_preference_personne') return rep(400, { code: 'P0001', message: 'Préférence : le contenu est trop gros (4 000 caractères au plus)', details: 'preference_contenu_trop_gros', hint: null });
        const meme = (l) => l.genre === corps.p_genre && l.type_liste === corps.p_type_liste && l.cle === corps.p_cle;
        if (m[1] === 'enregistrer_preference_personne') {
          ecrire([...lire().filter((l) => !meme(l)), { genre: corps.p_genre, type_liste: corps.p_type_liste, cle: corps.p_cle, contenu: corps.p_contenu }]);
          return rep(200, true);
        }
        const avant = lire();
        ecrire(avant.filter((l) => !meme(l)));
        return rep(200, avant.some(meme));
      },
    };
  }, { preferences: [], panne: null, lent: false, ...options });
}

export const appelsPreferences = (page) => page.evaluate(() => window.__appelsPreferences);
export const lignesPreferences = (page) => page.evaluate(() => window.__fauxPreferences.lignes());
