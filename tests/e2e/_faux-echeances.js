// Faux réseau du module « Échéances » (E1-B) : les actions `echeances_*` de la porte, en mémoire, posé par le crochet de test `window.__accesBase` (émulateurs seulement).
// Aucune vraie base ; données inventées. À poser AVANT `connecter`. `window.__appels` garde les appels reçus ; `window.__faux` l'état (les options se changent en cours de test).
import { ecrireDocument } from './outils.js';

const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
export const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const doc = (n, nom, sorte, x = {}) => ({ id: uid(100 + n), nom, sorte, rappel_jours: 30, duree_mois: 12, actif: true, fourni: true, attendu_pour_tous: false, nb_usages: 0, ...x });
export const CATALOGUE = () => [
  { id: uid(1), nom: 'Famille Entreprise', active: true, fournie: true, sans_note: false, documents: [doc(1, 'Attestation A', 'entreprise', { nb_usages: 3 }), doc(2, 'Assurance B', 'entreprise'), doc(3, 'Registre C', 'entreprise', { actif: false })] },
  { id: uid(2), nom: 'Famille Véhicules', active: true, fournie: true, sans_note: false, documents: [doc(4, 'Contrôle technique', 'vehicule_engin', { duree_mois: 24, nb_usages: 2 })] },
  { id: uid(3), nom: 'Formations', active: true, fournie: true, sans_note: true, documents: [doc(5, 'Formation D', 'salarie'), doc(6, 'Formation E', 'salarie', { actif: false })] },
  { id: uid(4), nom: 'Sous-traitance', active: true, fournie: true, sans_note: false, documents: [doc(7, 'Attestation F', 'sous_traitant', { duree_mois: 6 })] },
];
export const CIBLES = () => ({
  salarie: [{ id: uid(201), nom: 'Salarié A' }], sous_traitant: [{ id: uid(202), nom: 'Sous-traitant A' }, { id: uid(203), nom: 'Sous-traitant B' }],
  vehicule_engin: [{ id: uid(301), nom: 'Utilitaire 1' }], materiel_local: [{ id: uid(302), nom: 'Dépôt 1' }],
});
export const OBJETS = () => [
  { id: uid(301), nom: 'Utilitaire 1', type: 'vehicule', plaque: 'AA-000-AA', actif: true },
  { id: uid(302), nom: 'Dépôt 1', type: 'local', plaque: null, actif: true },
];
/** Une échéance : `jours` = dans combien de jours elle finit (l'état en découle, comme dans la vue de la base). */
export const echeance = (n, documentNom, x = {}) => ({ id: uid(400 + n), documentNom, cible: null, jours: 200, sans_fin: false, rappel_jours: 30, test: false, note: null, fichiers: [], historique: [], retiree: false, remplacee: false, ...x });
export const FICHES = () => [
  echeance(1, 'Attestation A', { jours: -12, fichiers: [{ id: uid(501), nom: 'attestation.pdf', ajoute_le: '2026-12-01', retire: false }] }),
  echeance(2, 'Contrôle technique', { jours: 9, cible: uid(301) }),
  echeance(3, 'Attestation F', { jours: 20, cible: uid(202) }),
  echeance(4, 'Assurance B', { jours: 250, historique: [{ id: uid(404 + 100), jours: -115, nb_fichiers: 1, remplace_le: '2026-08-01' }] }),
];

/**
 * `options` : { fiches, catalogue, objets, manquants (null = calculés), aucune (premier jour), sansInstall, panne: ['lire_liste', …], refus: { '<action>': { statut, code, message } }, lecteur }.
 */
export async function poserFauxEcheances(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(({ o }) => {
    window.__faux = o;
    window.__appels = [];
    let suite = 900;
    const neuf = () => `00000000-0000-4000-8000-${String(suite++).padStart(12, '0')}`;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const refus = (statut, code, message) => rep({ code, message }, statut);
    const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d); };
    const docs = () => o.catalogue.flatMap((f) => f.documents.map((d) => ({ d, f })));
    const cible = (id) => Object.values(o.cibles).flat().find((c) => c.id === id);
    const ligne = (x) => {
      const { d, f } = docs().find((y) => y.d.nom === x.documentNom);
      const jours = x.sans_fin || x.jours === null ? null : x.jours;
      const etat = x.remplacee ? 'remplacee' : x.retiree ? 'retiree' : x.sans_fin ? 'sans_fin' : jours === null ? 'a_completer' : jours < 0 ? 'expire' : jours <= x.rappel_jours ? 'bientot' : 'a_jour';
      return { id: x.id, document: { id: d.id, nom: d.nom, duree_mois: d.duree_mois }, famille: { id: f.id, nom: f.nom }, concerne: { sorte: d.sorte, id: x.cible, nom: cible(x.cible)?.nom ?? null },
        date_fin: x.date_fin ?? (jours === null ? null : jour(jours)), sans_fin: x.sans_fin, rappel_jours: x.rappel_jours, etat, jours, a_traiter: etat === 'expire' || etat === 'bientot',
        nb_fichiers: x.fichiers.filter((y) => !y.retire).length, test: x.test };
    };
    const manquants = () => {
      if (o.manquants) return o.manquants;
      return docs().filter(({ d, f }) => f.active && d.actif && d.sorte === 'entreprise' && !o.fiches.some((x) => x.documentNom === d.nom && !x.retiree && !x.remplacee))
        .map(({ d, f }) => ({ document: { id: d.id, nom: d.nom }, famille: { id: f.id, nom: f.nom }, concerne: { sorte: 'entreprise', id: null, nom: null } }));
    };
    const trouver = (id) => o.fiches.find((x) => x.id === id);
    const jourDe = (date) => Math.round((Date.parse(date) - Date.parse(jour(0))) / 86400000);
    const actions = {
      lire_liste: () => ({ aucune_fiche: !o.fiches.length, fiches: o.fiches.filter((x) => !x.remplacee).map(ligne), manquants: o.fiches.length ? manquants() : [], tronque: false }),
      lire_fiche: (c) => {
        const x = trouver(c.fiche_id);
        if (!x) return refus(404, 'fiche_introuvable', 'Cette échéance n’existe pas.');
        return { ...ligne(x), note: x.note, fichiers: x.fichiers, historique: x.historique.map((h) => ({ id: h.id, date_fin: jour(h.jours), nb_fichiers: h.nb_fichiers, remplace_le: h.remplace_le })) };
      },
      lire_catalogue: () => ({ familles: o.catalogue }),
      chercher_cible: (c) => ({ cibles: (o.cibles[c.sorte] ?? []).map((x) => ({ ...x, detail: null })) }),
      lire_objets: () => ({ objets: o.objets.map((b) => {
        const l = o.fiches.filter((x) => x.cible === b.id && !x.retiree && !x.remplacee).map(ligne);
        const p = [...l].filter((x) => x.date_fin).sort((a, z) => a.date_fin.localeCompare(z.date_fin))[0];
        return { ...b, prochaine: p ? { date_fin: p.date_fin, document: p.document.nom } : null, a_traiter: l.filter((x) => x.a_traiter).map((x) => ({ document: x.document.nom, etat: x.etat })) };
      }) }),
      compteur: () => ({ aucune_fiche: !o.fiches.length, a_traiter: o.fiches.filter((x) => !x.remplacee).map(ligne).filter((x) => x.a_traiter).length }),
      ajouter: (c) => {
        const { d } = docs().find((y) => y.d.id === c.document_id);
        d.actif = true;
        const x = { id: neuf(), documentNom: d.nom, cible: c.cible_id, jours: c.date_fin ? jourDe(c.date_fin) : null, date_fin: c.date_fin ?? undefined, sans_fin: c.sans_fin, rappel_jours: c.rappel_jours ?? d.rappel_jours, test: c.test, note: c.note, fichiers: [], historique: [], retiree: false, remplacee: false };
        o.fiches.push(x);
        return { ecrit: true, id: x.id };
      },
      modifier: (c) => {
        const x = trouver(c.fiche_id);
        Object.assign(x, c.champs);
        if ('date_fin' in c.champs) x.jours = c.champs.date_fin ? jourDe(c.champs.date_fin) : null;
        return { ecrit: true, id: x.id };
      },
      renouveler: (c) => {
        const x = trouver(c.fiche_id);
        x.remplacee = true;
        const y = { ...x, id: neuf(), remplacee: false, jours: c.date_fin ? jourDe(c.date_fin) : null, date_fin: c.date_fin ?? undefined, sans_fin: c.sans_fin, rappel_jours: c.rappel_jours ?? x.rappel_jours, note: c.note, fichiers: [],
          historique: [{ id: x.id, jours: x.jours, nb_fichiers: x.fichiers.length, remplace_le: jour(0) }, ...x.historique] };
        o.fiches.push(y);
        return { ecrit: true, id: y.id };
      },
      retirer: (c) => { trouver(c.fiche_id).retiree = true; return { ecrit: true, id: c.fiche_id }; },
      remettre: (c) => { trouver(c.fiche_id).retiree = false; return { ecrit: true, id: c.fiche_id }; },
      joindre_fichier: (c) => { const f = { id: neuf(), nom: c.nom, ajoute_le: jour(0), retire: false }; trouver(c.fiche_id).fichiers.push(f); return { ecrit: true, fichier_id: f.id }; },
      retirer_fichier: (c) => { o.fiches.flatMap((x) => x.fichiers).find((f) => f.id === c.fichier_id).retire = true; return { ecrit: true, fichier_id: c.fichier_id }; },
      remettre_fichier: (c) => { o.fiches.flatMap((x) => x.fichiers).find((f) => f.id === c.fichier_id).retire = false; return { ecrit: true, fichier_id: c.fichier_id }; },
      creer_famille: (c) => { const id = neuf(); o.catalogue.push({ id, nom: c.nom, active: true, fournie: false, sans_note: false, documents: [] }); return { ecrit: true, id }; },
      creer_document: (c) => { const id = neuf(); const { famille_id, ...d } = c; delete d.confirme; o.catalogue.find((f) => f.id === famille_id).documents.push({ id, ...d, actif: true, fourni: false, nb_usages: 0 }); return { ecrit: true, id }; },
      activer: (c) => { if (c.genre === 'famille') o.catalogue.find((f) => f.id === c.id).active = c.actif; else docs().find((y) => y.d.id === c.id).d.actif = c.actif; return { ecrit: true, id: c.id }; },
      creer_objet: (c) => { const id = neuf(); o.objets.push({ id, nom: c.nom, type: c.type, plaque: c.plaque, actif: true }); o.cibles[['vehicule', 'engin'].includes(c.type) ? 'vehicule_engin' : 'materiel_local'].push({ id, nom: c.nom }); return { ecrit: true, id }; },
      regler_objet: (c) => { Object.assign(o.objets.find((b) => b.id === c.objet_id), c.champs); return { ecrit: true, id: c.objet_id }; },
      exporter: () => ({ ok: true, familles: o.catalogue, echeances: o.fiches.map(ligne) }),
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      const nom = /^\/action\/echeances_(\w+)$/.exec(u.pathname)?.[1];
      if (nom) {
        if (o.sansInstall) return refus(503, 'non_installe', 'Pas installé.');
        if (o.panne.includes(nom)) return refus(500, 'panne', 'Panne.');
        if (o.refus[nom]) return refus(o.refus[nom].statut, o.refus[nom].code, o.refus[nom].message);
        const r = actions[nom]?.(corps);
        if (r === undefined) return refus(404, 'action_inconnue', 'Action inconnue.');
        return r instanceof Response ? r : rep({ ok: true, ...r });
      }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      const p = window.__fauxPreferences?.traiter(u, init);
      if (p) return p;
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai', ...(o.lecteur ? { lecture_seule: true } : {}) } };
  }, { o: { fiches: FICHES(), catalogue: CATALOGUE(), cibles: CIBLES(), objets: OBJETS(), manquants: null, sansInstall: false, panne: [], refus: {}, lecteur: false, ...options } });
}
export const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin === `/action/echeances_${a}`).map((x) => x.corps), action);
