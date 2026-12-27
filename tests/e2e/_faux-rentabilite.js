// Faux réseau de la fiche « Rentabilité » d'un chantier (24/12/2026) : les trois vues, la fonction des factures et l'action `changer_vendu_chantier`, posés par le crochet de test `window.__accesBase`
// (émulateurs seulement). Aucune vraie base ; données inventées. À poser AVANT `connecter`. `window.__appels` garde les appels reçus ; `window.__faux` l'état (les options se changent en cours de test).
import { ecrireDocument } from './outils.js';

export { CHANTIERS, idDe, ligne, OUVRIERS, SEMAINE, ouvrier, saisie, idPersonne } from './_faux-rentabilite-donnees.js';

export const ID = '00000000-0000-4000-8000-000000000001';
const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });

export const CHANTIER = { chantier_id: ID, code: 'CH-0012', chantier: 'Chantier A', client: 'Client 1', statut: 'en_cours', statut_fr: 'En cours', archive: false, mode: 'autonome' };
export const facture = (n, x = {}) => ({
  facture_id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`, numero: `F-2612-${n}`, fournisseur_affiche: `Fournisseur ${n}`, date_facture: `2026-12-${String(n).padStart(2, '0')}`, date_ref: `2026-12-${String(n).padStart(2, '0')}`,
  type_document: 'facture', montant_ht: 100, compte: true, categories: ['materiaux'], sous_traitance_ht: 0, ...x,
});
/** Le cas C1 : deux factures qui comptent (300,00 € dont 100,00 € de sous-traitance), la plus récente d'abord comme la base les rend. */
export const FACTURES = () => [facture(9, { montant_ht: 200 }), facture(5, { categories: ['sous_traitants'], sous_traitance_ht: 100 })];
export const venduLe = (ordre, montant_ht, depuis_le = '2026-12-01', origine = 'saisie') => ({ ordre, montant_ht, depuis_le, origine });

/**
 * `options` : { chantier (champs changés, ou null = introuvable), factures, vendus (le plus ancien d'abord), chiffres (valeurs imposées, pour prouver que l'écran ne recalcule rien),
 *   panne: ['chiffres' | 'factures' | 'historique'], sansMigration, refus: { statut, code, message },
 *   mode ('autonome' | 'relie' ; `panne: ['mode']`), refusLecture: { statut, code } (la lecture du mode refusée), refusMode: { statut, code, message } (Réglages),
 *   chantiers (la LISTE : des rangées de la vue, voir `ligne` ; sans elle, la liste rend le seul chantier ci-dessus), refusCreation, tronque (la liste n'est jamais finie), sansAcces,
 *   L2 (heures saisies) : ouvriers (`v_ouvriers`), heures (les cases en vigueur), refusTaux, refusHeures, attenteHeures (ms) ; panne 'ouvriers' | 'heures' ; sansHeures (base sans la migration 208),
 *   L3 (logiciel de chantier) : tiers { cle_posee, connexion, echanges, heures, aRelier, relies, refusMaj, panne } (sans lui : aucune clé, comme un espace non relié). }.
 */
/** Sert la logique des Réglages avec le changement de mode rallumé (fermé dans l'appli depuis le 26/12/2026) : la fenêtre reste essayée à l'écran. */
export async function rallumerChangementDeMode(page) {
  await page.route('**/js/modules/rentabilite/reglages-logique.js*', async (route) => {
    const reponse = await route.fetch();
    const source = await reponse.text();
    const rallume = source.replace('CHANGEMENT_DE_MODE_OUVERT = false', 'CHANGEMENT_DE_MODE_OUVERT = true');
    if (rallume === source) throw new Error('constante CHANGEMENT_DE_MODE_OUVERT introuvable');
    await route.fulfill({ response: reponse, body: rallume });
  });
}

export async function poserFauxRentabilite(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(({ o, ID }) => {
    window.__faux = o;
    window.__appels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...(Array.isArray(corps) ? { 'Content-Range': `0-${Math.max(0, corps.length - 1)}/${corps.length}` } : {}) } });
    const enCours = () => o.vendus.at(-1) ?? null;
    const vendu = () => enCours()?.montant_ht || null;
    // La même règle que la vue de la base.
    const chiffres = () => {
      const comptees = o.factures.filter((f) => f.compte);
      const achats = comptees.reduce((s, f) => s + f.montant_ht, 0);
      const v = vendu();
      return { ...o.chantier, vendu_ht: v, achats_ht: achats, nb_factures_comptees: comptees.length, main_oeuvre_ht: 0, heures: 0, marge_ht: v === null ? null : v - achats, marge_pct: v === null ? null : Math.round(((v - achats) / v) * 1000) / 10,
        marge_etat: v === null ? 'vendu_absent' : achats === 0 ? 'aucun_cout' : 'ok', ...o.chiffres };
    };
    const panne = (quoi) => o.panne.includes(quoi);
    const trouver = (id) => o.chantiers?.find((c) => c.chantier_id === id);
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, requete: u.search, corps });
      const vue = /^\/rest\/v1\/(?:rpc\/)?(v_rentabilite_chantiers|v_chantiers_vendu|v_chantiers_vendus_historique|rentabilite_factures_chantier)$/.exec(u.pathname)?.[1];
      if (vue && o.sansMigration) return rep({ code: 'relation_inconnue', message: 'Relation inconnue.' }, 404);
      // Les Réglages : le mode en service (fonction sans argument) et le geste de l'administrateur.
      if (u.pathname === '/rest/v1/rpc/rentabilite_mode') {
        if (o.sansMigration) return rep({ code: 'fonction_inconnue', message: 'Fonction inconnue.' }, 404);
        if (o.refusLecture) return rep({ code: o.refusLecture.code, message: 'Refusé.' }, o.refusLecture.statut);
        return panne('mode') ? rep({ message: 'panne' }, 500) : rep(o.mode);
      }
      if (u.pathname === '/action/regler_mode_rentabilite') {
        if (o.refusMode) return rep({ code: o.refusMode.code, message: o.refusMode.message }, o.refusMode.statut);
        if (o.modeInchange) return rep({ ok: true, inchange: true });
        if (corps.depuis_le <= new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())) o.mode = corps.mode;
        return rep({ ok: true, id: ID });
      }
      const demande = u.searchParams.get('chantier_id')?.replace(/^eq\./, '') ?? null;
      // L3 : les actions `tiers_` (mêmes réponses que la porte : toujours `ok: true`) et les trois vues de 207.
      const t = o.tiers ?? {};
      // Pas encore en ligne (`absent`, code des actions) ou pas installé (`vues`, code des trois lectures de 207).
      // Créer un chantier chez le logiciel de chantier : sans option `creation`, « pas possible » (les écrans ne changent pas).
      if (u.pathname.startsWith('/action/creations_')) {
        const c = o.creation ?? {};
        const nom = u.pathname.slice('/action/'.length);
        if (nom === 'creations_etat') return rep({ ok: true, possible: c.possible === true, nom_logiciel: c.logiciel ?? null, demandes: c.demandes ?? [] });
        if (nom === 'creations_homonymes') return rep({ ok: true, homonymes: c.homonymes ?? [] });
        if (nom === 'creations_envoyer') return c.envoi === 'coupure' ? rep({ code: 'base', message: 'panne' }, 500) : rep({ ok: true, issue: c.envoi ?? 'accepte', demande: null });
        if (nom === 'creations_verifier') return rep({ ok: true, issue: c.verification ?? 'cree', demande: { chantier: ID, code: 'CH-0042' } });
        return rep({ ok: true, issue: nom === 'creations_fermer' ? 'ferme' : 'abandonne', demande: null });
      }
      if (u.pathname.startsWith('/action/tiers_') && t.absent) return rep({ code: t.absent, message: 'Pas disponible.' }, t.absent === 'pas_installe' ? 503 : 404);
      if (/^\/rest\/v1\/(v_rentabilite_heures|v_chantiers_a_relier|v_chantiers_tiers)$/.test(u.pathname) && t.vues) return rep({ code: t.vues, message: 'Pas disponible.' }, t.vues === 'lecture_refusee' ? 403 : 404);
      if (u.pathname === '/rest/v1/v_chantiers_a_relier' && t.aRelierEnPanne) return rep({ code: 'base', message: 'La base a un souci.' }, 500);
      if (u.pathname.startsWith('/action/tiers_')) {
        const nom = u.pathname.slice('/action/'.length);
        if (t.panne) return rep({ code: 'base', message: 'La base a un souci, réessaie dans un instant.' }, 500);
        if (nom === 'tiers_etat') return rep({ ok: true, cle_posee: t.cle_posee === true, connecteur: t.cle_posee ? 'factice' : null, reglage_illisible: false, connexion: t.connexion ?? { etat: 'jamais' } });
        if (nom === 'tiers_historique') {
          const lignes = (t.echanges ?? []).filter((l) => !corps.problemes || l.resultat === 'echec' || l.resultat === 'partiel').filter((l) => corps.avant === undefined || l.ordre < corps.avant);
          return rep({ ok: true, lignes: lignes.slice(0, 50) });
        }
        if (nom === 'tiers_tester_connexion') {
          t.echanges = [{ echange_id: 'test-1', ordre: 100, quand: new Date().toISOString(), genre: 'connexion', lance_par: 'personne', qui: 'essai@exemple.test', resultat: 'reussi', duree_ms: 800, nb_lus: null, detail: {} }, ...(t.echanges ?? [])];
          return rep({ ok: true, reussi: true, raison: null, phrase: null });
        }
        if (nom === 'tiers_mettre_a_jour') {
          if (t.refusMaj) return rep({ code: 'copie_en_cours', message: 'Une copie est déjà en cours.' }, 409);
          await new Promise((r) => setTimeout(r, t.attente ?? 0));
          t.connexion = { ...t.connexion, etat: 'a_jour', derniere_copie_le: new Date().toISOString(), dernier_echange_resultat: 'reussi' };
          return rep({ ok: true, resultat: 'reussi', raison: null, phrase: null });
        }
        if (nom === 'tiers_relier_chantier' || nom === 'tiers_delier_chantier') {
          if (nom === 'tiers_relier_chantier') t.aRelier = t.aRelier.filter((l) => l.chantier_ref !== corps.ref && (corps.creer || l.chantier_id !== corps.chantier_id));
          else t.relies = t.relies.filter((l) => l.chantier_ref !== corps.ref);
          return rep({ ok: true, resultat: 'relie' });
        }
      }
      if (u.pathname === '/rest/v1/v_rentabilite_depuis') return o.depuisLe ? rep([{ mode: o.mode, depuis_le: o.depuisLe }]) : rep({ code: 'relation_inconnue', message: 'Relation inconnue.' }, 404);
      // 224 : la source des achats en vigueur et les achats reçus (sans `t.achats` : aucun, comme avant).
      if (u.pathname === '/rest/v1/v_achats_chantier_en_vigueur') return rep(t.achats?.vigueur ?? []);
      if (u.pathname === '/rest/v1/v_achats_tiers_chantier') return rep(t.achats?.lignes ?? []);
      if (u.pathname === '/rest/v1/v_rentabilite_heures') return rep((t.heures ?? []).filter((x) => !u.searchParams.get('chantier_id') || u.searchParams.get('chantier_id') === `eq.${x.chantier_id}`));
      if (u.pathname === '/rest/v1/v_chantiers_a_relier') return rep(t.aRelier ?? []);
      if (u.pathname === '/rest/v1/v_chantiers_tiers') return rep(t.relies ?? []);
      // L2 (migration 208) : les trois vues et les deux gestes, avec les règles de la base (coût figé à la saisie, case à 0 = vidée).
      const nom208 = /^\/rest\/v1\/(v_ouvriers|v_heures_saisies|v_heures_saisies_personnes)$/.exec(u.pathname)?.[1];
      if (nom208) {
        if (o.sansHeures || o.sansMigration) return rep({ code: 'relation_inconnue', message: 'Relation inconnue.' }, 404);
        if (nom208 === 'v_ouvriers') return panne('ouvriers') ? rep({ message: 'panne' }, 500) : rep(o.ouvriers);
        if (panne('heures')) return rep({ message: 'panne' }, 500);
        const filtre = (l) => [...u.searchParams].every(([col, v]) => {
          const m = /^(eq|gte|lte)\.(.*)$/.exec(v);
          if (!m || !(col in l)) return true;
          return m[1] === 'eq' ? String(l[col]) === m[2] : m[1] === 'gte' ? l[col] >= m[2] : l[col] <= m[2];
        });
        const cases = o.heures.filter((l) => l.heures > 0);
        if (nom208 === 'v_heures_saisies') {
          const desc = /jour\.desc/.test(u.searchParams.get('order') ?? '');
          return rep(cases.filter(filtre).sort((a, b) => (desc ? -1 : 1) * a.jour.localeCompare(b.jour)));
        }
        const sommes = new Map();
        for (const l of cases.filter((x) => x.compte)) {
          const k = `${l.chantier_id}|${l.personne_id}`;
          const s = sommes.get(k) ?? { chantier_id: l.chantier_id, personne_id: l.personne_id, personne: l.personne, heures: 0, cout_ht: 0, premier_jour: l.jour, dernier_jour: l.jour };
          s.heures += l.heures; s.cout_ht += l.cout_ht; sommes.set(k, s);
        }
        return rep([...sommes.values()].filter(filtre).sort((a, b) => a.personne.localeCompare(b.personne)));
      }
      const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
      if (u.pathname === '/action/poser_taux_personne') {
        if (o.refusTaux) return rep({ code: o.refusTaux.code, message: o.refusTaux.message }, o.refusTaux.statut);
        const p = o.ouvriers.find((x) => x.personne_id === corps.personne_id);
        if (p.taux_ht === corps.taux_ht) return rep({ ok: true, inchange: true });
        const hier = new Date(`${aujourdhui}T00:00:00Z`); hier.setUTCDate(hier.getUTCDate() - 1);
        Object.assign(p, { taux_avant_ht: p.taux_ht, taux_avant_jusqu_au: p.taux_ht === null ? null : hier.toISOString().slice(0, 10), taux_ht: corps.taux_ht, taux_depuis_le: aujourdhui, nb_taux: p.nb_taux + 1 });
        return rep({ ok: true, id: ID });
      }
      if (u.pathname === '/action/enregistrer_heures_semaine') {
        await new Promise((r) => setTimeout(r, o.attenteHeures ?? 0));
        if (o.refusHeures) return rep({ code: o.refusHeures.code, message: o.refusHeures.message }, o.refusHeures.statut);
        for (const c of corps.cases) {
          const p = o.ouvriers.find((x) => x.personne_id === c.personne_id);
          const i = o.heures.findIndex((x) => x.personne_id === c.personne_id && x.chantier_id === c.chantier_id && x.jour === c.jour);
          const ligne = { ...c, personne: p.nom, taux_ht: p.taux_ht, cout_ht: Math.round(c.heures * p.taux_ht * 100) / 100, compte: true };
          if (i === -1) o.heures.push(ligne); else o.heures[i] = ligne;
        }
        return rep({ ok: true, ecrites: corps.cases.length, inchangees: 0 });
      }
      // La LISTE : la vue des chiffres sans filtre.
      if (vue === 'v_rentabilite_chantiers' && demande === null) {
        if (panne('chiffres')) return rep({ message: 'panne' }, 500);
        const tous = o.chantiers ?? (o.chantier ? [chiffres()] : []);
        const debut = Number(u.searchParams.get('offset') ?? 0);
        // Jamais finie : une ligne par page sur un total annoncé de 100, jusqu'au plafond de pages du client.
        if (o.tronque) return new Response(JSON.stringify([{ ...tous[0], chantier_id: `${tous[0].chantier_id.slice(0, -2)}${String(debut / 1000 + 40).padStart(2, '0')}` }]), { headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/100' } });
        return rep(debut ? [] : tous);
      }
      // La fiche d'un chantier de la liste (ou tout juste créé).
      const deLaListe = trouver(demande ?? corps?.p_chantier);
      if (vue && deLaListe) {
        if (vue === 'v_rentabilite_chantiers') return rep([deLaListe]);
        if (vue === 'v_chantiers_vendu') return rep([{ chantier_id: deLaListe.chantier_id, vendu_ht: deLaListe.vendu_ht, vendu_depuis_le: null, vendu_origine: null }]);
        return rep([]);
      }
      if (vue && vue !== 'rentabilite_factures_chantier' && demande !== ID) return rep([]);
      if (u.pathname === '/action/creer_chantier') {
        if (o.refusCreation) return rep({ code: o.refusCreation.code, message: o.refusCreation.message }, o.refusCreation.statut);
        const id = '00000000-0000-4000-8000-000000000299';
        o.chantiers ??= [];
        o.chantiers.push({ chantier_id: id, code: corps.code ?? 'CH-0099', chantier: corps.nom, client: corps.client ?? null, statut: corps.statut, statut_fr: 'En préparation', archive: false, mode: 'autonome',
          vendu_ht: null, achats_ht: 0, nb_factures_comptees: 0, main_oeuvre_ht: 0, heures: 0, marge_ht: null, marge_pct: null, marge_etat: 'vendu_absent' });
        return rep({ ok: true, chantier_id: id });
      }
      if (vue === 'v_rentabilite_chantiers') return panne('chiffres') ? rep({ message: 'panne' }, 500) : rep(o.chantier ? [chiffres()] : []);
      if (vue === 'v_chantiers_vendu') return rep(o.chantier ? [{ chantier_id: ID, vendu_ht: vendu(), vendu_depuis_le: enCours()?.depuis_le ?? null, vendu_origine: o.tiers?.origine ?? enCours()?.origine ?? null }] : []);
      if (vue === 'v_chantiers_vendus_historique') return panne('historique') ? rep({ message: 'panne' }, 500) : rep([...o.vendus].reverse().map((v, i) => ({ ...v, en_cours: i === 0 })));
      if (vue === 'rentabilite_factures_chantier') return panne('factures') ? rep({ message: 'panne' }, 500) : rep(corps.p_chantier === ID ? o.factures : []);
      if (u.pathname === '/action/changer_vendu_chantier') {
        if (o.refus) return rep({ code: o.refus.code, message: o.refus.message }, o.refus.statut);
        if (typeof corps.montant_ht !== 'number') return rep({ code: 'vendu_invalide', message: 'Le vendu doit être un nombre positif ou nul.' }, 400);
        if (corps.montant_ht === (enCours()?.montant_ht ?? 0)) return rep({ ok: true, inchange: true });
        o.vendus.push({ ordre: o.vendus.length + 1, montant_ht: corps.montant_ht, depuis_le: '2026-12-24', origine: 'saisie' });
        return rep({ ok: true, id: ID });
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: o.sansAcces ? {} : { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { ID, o: { factures: FACTURES(), vendus: [venduLe(1, 1000)], chiffres: {}, panne: [], sansMigration: false, refus: null, mode: 'autonome', refusMode: null, modeInchange: false, ouvriers: [], heures: [], ...options, chantier: options.chantier === null ? null : { ...CHANTIER, ...options.chantier } } });
}

/** La couleur réelle d'une variable du thème affiché (ex. `--retard`), au format « rgb(…) » des styles calculés. */
export const couleurTheme = (page, variable) => page.evaluate((v) => {
  const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.append(e);
  const c = getComputedStyle(e).color; e.remove(); return c;
}, variable);
