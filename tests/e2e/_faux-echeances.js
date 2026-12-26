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
  salarie: [{ id: uid(201), nom: 'Salarié A' }], sous_traitant: [{ id: uid(202), nom: 'Sous-traitant A', sous_traitant: true }, { id: uid(203), nom: 'Sous-traitant B', sous_traitant: true }, { id: uid(204), nom: 'Fournisseur C', sous_traitant: false }],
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
    window.__refus = [];
    let suite = 900;
    const neuf = () => `00000000-0000-4000-8000-${String(suite++).padStart(12, '0')}`;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    const refus = (statut, code, message) => rep({ code, message }, statut);
    const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d); };
    const docs = () => o.catalogue.flatMap((f) => f.documents.map((d) => ({ d, f })));
    const cible = (id) => Object.values(o.cibles).flat().find((c) => c.id === id);
    // Les salariés : ceux des cibles « salarie », avec leur poste et leur dossier (rangés dans le module) ; « pas concerné » en mémoire.
    o.dossiers ??= {};
    o.nonConcernes ??= [];
    const pasConcerne = (d, p) => o.nonConcernes.includes(`${d}|${p}`);
    const docsSalarie = () => docs().filter(({ d }) => d.sorte === 'salarie');
    const enCoursDe = (documentNom, id) => o.fiches.find((x) => x.documentNom === documentNom && x.cible === id && !x.retiree && !x.remplacee);
    const salarie = (s) => {
      const attendus = docsSalarie().filter(({ d, f }) => d.attendu_pour_tous && d.actif && f.active && !pasConcerne(d.id, s.id));
      const manque = attendus.filter(({ d }) => !enCoursDe(d.nom, s.id));
      const renouveler = o.fiches.filter((x) => x.cible === s.id && !x.retiree && !x.remplacee).map(ligne).filter((x) => x.a_traiter);
      return { personne_id: s.id, nom: s.nom, poste: o.dossiers[s.id]?.poste ?? '', dossier: o.dossiers[s.id]?.dossier ?? '', nb_attendus: attendus.length,
        nb_a_jour: attendus.length - manque.length, manquants: manque.map(({ d }) => d.nom), a_renouveler: renouveler.map((x) => x.document.nom) };
    };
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
        .map(({ d, f }) => ({ document: { id: d.id, nom: d.nom }, famille: { id: f.id, nom: f.nom }, concerne: { sorte: 'entreprise', id: null, nom: null } }))
        .concat((o.cibles.salarie ?? []).flatMap((s) => docsSalarie().filter(({ d, f }) => d.attendu_pour_tous && d.actif && f.active && !pasConcerne(d.id, s.id) && !enCoursDe(d.nom, s.id))
          .map(({ d, f }) => ({ document: { id: d.id, nom: d.nom }, famille: { id: f.id, nom: f.nom }, concerne: { sorte: 'salarie', id: s.id, nom: s.nom } }))));
    };
    const trouver = (id) => o.fiches.find((x) => x.id === id);
    const jourDe = (date) => Math.round((Date.parse(date) - Date.parse(jour(0))) / 86400000);
    // Aussi strict que le serveur : liste fermée de clés et de types, mêmes refus (mêmes codes, mêmes phrases), rien n'est écrit sans « confirme ».
    const R = {
      demande_invalide: [400, 'Demande invalide.'], fiche_introuvable: [404, 'Cette échéance n’existe pas.'], document_introuvable: [404, 'Ce document n’existe pas.'],
      cible_invalide: [400, 'Ce document ne concerne pas ce que tu as choisi.'], cible_inactive: [409, 'Ce que concerne cette échéance est archivé ou désactivé : réactive-le d’abord.'],
      date_fin_obligatoire: [400, 'Donne une date de fin, ou coche « sans fin ».'], date_invalide: [400, 'Cette date n’est pas valide.'], rappel_invalide: [400, 'Le rappel doit être entre 0 et 730 jours.'],
      note_interdite: [400, 'Pas de note sur un document de santé.'], note_trop_longue: [400, 'La note est trop longue (300 caractères au plus).'],
      deja_en_cours: [409, 'Une échéance est déjà en cours pour ce document : corrige-la ou renouvelle-la.'], fiche_pas_en_cours: [409, 'Cette échéance a été remplacée : ouvre celle qui est en cours.'],
      fiche_retiree: [409, 'Cette échéance est retirée : remets-la d’abord.'], nom_obligatoire: [400, 'Donne un nom (assez court).'], famille_existe: [409, 'Une famille porte déjà ce nom : utilise-la.'],
      document_existe: [409, 'Un document porte déjà ce nom dans la famille : utilise-le.'], objet_existe: [409, 'Un élément du même type porte déjà ce nom : utilise-le.'],
      derniere_famille: [409, 'Garde au moins une famille active.'], plaque_sans_vehicule: [400, 'La plaque est réservée aux véhicules.'], fichier_refuse: [400, 'Ce fichier n’est pas un PDF lisible.'],
      adresse_invalide: [400, 'Vérifie les adresses e-mail (10 au plus).'],
    };
    class Refus extends Error { constructor(code) { super(code); this.code = code; } }
    const non = (code) => { throw new Refus(code); };
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const TYPES = {
      uuid: (v) => typeof v === 'string' && UUID.test(v), bool: (v) => typeof v === 'boolean', entier: (v) => Number.isInteger(v) && v >= 0 && v <= 100000,
      date: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v), texte: (v) => typeof v === 'string' && v.length <= 1000, champs: (v) => v && typeof v === 'object' && Object.keys(v).length >= 1,
      adresses: (v) => Array.isArray(v) && v.length <= 50 && v.every((a) => typeof a === 'string' && a.length <= 1000),
    };
    // « ! » : obligatoire.
    const FORMES = {
      lire_liste: { retirees: 'bool' }, lire_fiche: { fiche_id: 'uuid!' }, lire_catalogue: {}, chercher_cible: { sorte: 'texte!', texte: 'texte' }, lire_objets: {}, compteur: {}, exporter: {}, lire_fichier: { fichier_id: 'uuid!' }, alerte_fournisseur: { fournisseur_id: 'uuid!', avec_fiches: 'bool' },
      ajouter: { document_id: 'uuid!', cible_id: 'uuid', date_fin: 'date', sans_fin: 'bool', rappel_jours: 'entier', note: 'texte', test: 'bool' }, modifier: { fiche_id: 'uuid!', champs: 'champs!' },
      renouveler: { fiche_id: 'uuid!', date_fin: 'date', sans_fin: 'bool', rappel_jours: 'entier', note: 'texte' }, retirer: { fiche_id: 'uuid!' }, remettre: { fiche_id: 'uuid!' },
      joindre_fichier: { fiche_id: 'uuid!', nom: 'texte!', contenu: 'contenu!' }, retirer_fichier: { fichier_id: 'uuid!' }, remettre_fichier: { fichier_id: 'uuid!' }, creer_famille: { nom: 'texte!' },
      creer_document: { famille_id: 'uuid!', nom: 'texte!', sorte: 'texte!', rappel_jours: 'entier', duree_mois: 'entier', attendu_pour_tous: 'bool' }, activer: { genre: 'texte!', id: 'uuid!', actif: 'bool!' },
      lire_reglages: {}, regler_courriel: { actif: 'bool', adresses: 'adresses' },
      creer_objet: { nom: 'texte!', type: 'texte!', plaque: 'texte' }, regler_objet: { objet_id: 'uuid!', champs: 'champs!' },
      lire_salaries: {}, lire_dossier_salarie: { personne_id: 'uuid!' }, poser_non_concerne: { document_id: 'uuid!', cible_id: 'uuid!' }, remettre_concerne: { document_id: 'uuid!', cible_id: 'uuid!' },
      regler_dossier: { personne_id: 'uuid!', poste: 'texte', dossier: 'texte' },
    };
    const LECTURES = ['lire_liste', 'lire_fiche', 'lire_catalogue', 'chercher_cible', 'lire_objets', 'compteur', 'exporter', 'lire_fichier', 'lire_salaries', 'lire_dossier_salarie', 'alerte_fournisseur', 'lire_reglages'];
    const verifier = (nom, c) => {
      const forme = FORMES[nom];
      const ecrit = !LECTURES.includes(nom);
      if (Object.keys(c).some((k) => !(ecrit && k === 'confirme') && !(k in forme))) non('demande_invalide');
      for (const [cle, regle] of Object.entries(forme)) {
        const [type, obligatoire] = [regle.replace('!', ''), regle.endsWith('!')];
        const v = c[cle];
        if (v === undefined || v === null) { if (obligatoire) non('demande_invalide'); continue; }
        if (type === 'contenu' ? !(typeof v === 'string' && v.length) : !TYPES[type](v)) non('demande_invalide');
      }
      if (ecrit && c.confirme !== true) non('demande_invalide'); // l'écran confirme toujours
    };
    const propre = (t) => String(t ?? '').trim().replace(/\s+/g, ' ');
    const meme = (a, b) => propre(a).localeCompare(propre(b), 'fr', { sensitivity: 'base' }) === 0;
    const controler = (d, f, c, rappel, note) => {
      if (c.sans_fin && c.date_fin) non('date_invalide');
      if (!c.sans_fin && !c.date_fin) non('date_fin_obligatoire');
      if (!(rappel >= 0 && rappel <= 730)) non('rappel_invalide');
      if (note && f.sans_note) non('note_interdite');
      if (note && note.length > 300) non('note_trop_longue');
    };
    const enCours = (documentNom, cibleId, sauf = null) => o.fiches.some((x) => x !== sauf && x.documentNom === documentNom && (x.cible ?? null) === (cibleId ?? null) && !x.retiree && !x.remplacee);
    const agissable = (id) => {
      const x = trouver(id);
      if (!x) non('fiche_introuvable');
      return x;
    };
    const verifierObjet = (b, sauf = null) => {
      if (!propre(b.nom) || propre(b.nom).length > 120) non('nom_obligatoire');
      if (!['vehicule', 'engin', 'equipement', 'local'].includes(b.type)) non('demande_invalide');
      if (b.plaque && b.type !== 'vehicule') non('plaque_sans_vehicule');
      if (o.objets.some((x) => x !== sauf && x.type === b.type && meme(x.nom, b.nom))) non('objet_existe');
    };
    const actions = {
      lire_liste: () => ({ aucune_fiche: !o.fiches.length, fiches: o.fiches.filter((x) => !x.remplacee).map(ligne), manquants: o.fiches.length ? manquants() : [], tronque: false }),
      lire_fiche: (c) => {
        const x = trouver(c.fiche_id);
        if (!x) return refus(404, 'fiche_introuvable', 'Cette échéance n’existe pas.');
        return { ...ligne(x), note: x.note, fichiers: x.fichiers, historique: x.historique.map((h) => ({ id: h.id, date_fin: jour(h.jours), nb_fichiers: h.nb_fichiers, remplace_le: h.remplace_le })) };
      },
      lire_catalogue: () => ({ familles: o.catalogue }),
      chercher_cible: (c) => (o.panneRecherche && c.texte ? refus(503, 'souci', 'La base a un souci.') : { ...(c.sorte === 'sous_traitant' ? { archives: propre(c.texte) ? (o.archives ?? []).filter((n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(propre(c.texte).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())) : [] } : {}), cibles: (o.cibles[c.sorte] ?? []).map((x) => ({ ...x, detail: null })) }),
      lire_objets: () => ({ objets: o.objets.map((b) => {
        const l = o.fiches.filter((x) => x.cible === b.id && !x.retiree && !x.remplacee).map(ligne);
        const p = [...l].filter((x) => x.date_fin).sort((a, z) => a.date_fin.localeCompare(z.date_fin))[0];
        return { ...b, prochaine: p ? { date_fin: p.date_fin, document: p.document.nom } : null, a_traiter: l.filter((x) => x.a_traiter).map((x) => ({ document: x.document.nom, etat: x.etat })) };
      }) }),
      alerte_fournisseur: (c) => {
        const f = (o.cibles.sous_traitant ?? []).find((x) => x.id === c.fournisseur_id);
        if (!f) return refus(404, 'fournisseur_introuvable', 'Ce fournisseur n’existe pas.');
        const expires = f.sous_traitant ? o.fiches.filter((x) => x.cible === f.id && !x.retiree && !x.remplacee).map(ligne).filter((x) => x.etat === 'expire')
          .map((x) => ({ document: x.document.nom, date_fin: x.date_fin, fiche_id: x.id, jours: x.jours })) : [];
        return { sous_traitant: f.sous_traitant === true, expires, ...(c.avec_fiches ? { fiches: o.fiches.filter((x) => x.cible === f.id && !x.retiree && !x.remplacee).map(ligne) } : {}) };
      },
      compteur: () => ({ aucune_fiche: !o.fiches.length, a_traiter: o.fiches.filter((x) => !x.remplacee).map(ligne).filter((x) => x.a_traiter).length }),
      ajouter: (c) => {
        const trouve = docs().find((y) => y.d.id === c.document_id) ?? non('document_introuvable');
        const { d, f } = trouve;
        if (d.sorte === 'entreprise' ? c.cible_id : !(o.cibles[d.sorte] ?? []).some((x) => x.id === c.cible_id)) non('cible_invalide');
        if (d.sorte !== 'entreprise' && o.objets.some((b) => b.id === c.cible_id && !b.actif)) non('cible_inactive');
        const rappel = c.rappel_jours ?? d.rappel_jours;
        controler(d, f, c, rappel, propre(c.note) || null);
        if (enCours(d.nom, c.cible_id)) non('deja_en_cours');
        d.actif = true;
        f.active = true;
        const x = { id: neuf(), documentNom: d.nom, cible: c.cible_id ?? null, jours: c.date_fin ? jourDe(c.date_fin) : null, date_fin: c.date_fin ?? undefined, sans_fin: c.sans_fin, rappel_jours: rappel, test: c.test === true, note: propre(c.note) || null, fichiers: [], historique: [], retiree: false, remplacee: false };
        o.fiches.push(x);
        return { ecrit: true, id: x.id };
      },
      modifier: (c) => {
        const x = agissable(c.fiche_id);
        if (Object.keys(c.champs).some((k) => !['date_fin', 'sans_fin', 'rappel_jours', 'note'].includes(k))) non('demande_invalide');
        if (x.retiree) non('fiche_retiree');
        if (x.remplacee) non('fiche_pas_en_cours');
        const { d, f } = docs().find((y) => y.d.nom === x.documentNom);
        const apres = { sans_fin: c.champs.sans_fin ?? x.sans_fin, date_fin: 'date_fin' in c.champs ? c.champs.date_fin : (x.date_fin ?? (x.jours === null ? null : jour(x.jours))) };
        if (apres.sans_fin) apres.date_fin = null;
        controler(d, f, apres, c.champs.rappel_jours ?? x.rappel_jours, 'note' in c.champs ? c.champs.note : null);
        Object.assign(x, c.champs);
        if ('date_fin' in c.champs) { x.date_fin = c.champs.date_fin ?? undefined; x.jours = c.champs.date_fin ? jourDe(c.champs.date_fin) : null; }
        return { ecrit: true, id: x.id };
      },
      renouveler: (c) => {
        const x = agissable(c.fiche_id);
        if (x.retiree || x.remplacee) non('fiche_pas_en_cours');
        const { d, f } = docs().find((y) => y.d.nom === x.documentNom);
        const rappel = c.rappel_jours ?? x.rappel_jours;
        controler(d, f, c, rappel, propre(c.note) || null);
        x.remplacee = true;
        const y = { ...x, id: neuf(), remplacee: false, jours: c.date_fin ? jourDe(c.date_fin) : null, date_fin: c.date_fin ?? undefined, sans_fin: c.sans_fin, rappel_jours: rappel, note: propre(c.note) || null, fichiers: [],
          historique: [{ id: x.id, jours: x.jours, nb_fichiers: x.fichiers.filter((z) => !z.retire).length, remplace_le: jour(0) }, ...x.historique] };
        o.fiches.push(y);
        return { ecrit: true, id: y.id };
      },
      retirer: (c) => { agissable(c.fiche_id).retiree = true; return { ecrit: true, id: c.fiche_id }; },
      remettre: (c) => {
        const x = agissable(c.fiche_id);
        if (x.retiree && enCours(x.documentNom, x.cible, x)) non('deja_en_cours');
        x.retiree = false;
        return { ecrit: true, id: c.fiche_id };
      },
      joindre_fichier: (c) => {
        const x = agissable(c.fiche_id);
        if (!atob(c.contenu.slice(0, 8)).startsWith('%PDF-')) non('fichier_refuse');
        const f = { id: neuf(), nom: c.nom, ajoute_le: jour(0), retire: false };
        x.fichiers.push(f);
        return { ecrit: true, fichier_id: f.id };
      },
      lire_fichier: () => ({ nom: 'attestation.pdf', contenu: btoa('%PDF-1.4\n%%EOF\n') }),
      retirer_fichier: (c) => { o.fiches.flatMap((x) => x.fichiers).find((f) => f.id === c.fichier_id).retire = true; return { ecrit: true, fichier_id: c.fichier_id }; },
      remettre_fichier: (c) => { o.fiches.flatMap((x) => x.fichiers).find((f) => f.id === c.fichier_id).retire = false; return { ecrit: true, fichier_id: c.fichier_id }; },
      creer_famille: (c) => {
        if (!propre(c.nom) || propre(c.nom).length > 120) non('nom_obligatoire');
        if (o.catalogue.some((f) => meme(f.nom, c.nom))) non('famille_existe');
        const id = neuf();
        o.catalogue.push({ id, nom: propre(c.nom), active: true, fournie: false, sans_note: false, documents: [] });
        return { ecrit: true, id };
      },
      creer_document: (c) => {
        const f = o.catalogue.find((x) => x.id === c.famille_id) ?? non('demande_invalide');
        if (!propre(c.nom) || propre(c.nom).length > 200) non('nom_obligatoire');
        if (!['salarie', 'vehicule_engin', 'materiel_local', 'sous_traitant', 'entreprise'].includes(c.sorte)) non('demande_invalide');
        if (f.documents.some((d) => meme(d.nom, c.nom))) non('document_existe');
        const id = neuf();
        f.active = true;
        f.documents.push({ id, nom: propre(c.nom), sorte: c.sorte, rappel_jours: c.rappel_jours ?? 30, duree_mois: c.duree_mois, attendu_pour_tous: c.attendu_pour_tous === true, actif: true, fourni: false, nb_usages: 0 });
        return { ecrit: true, id };
      },
      activer: (c) => {
        if (!['famille', 'document'].includes(c.genre)) non('demande_invalide');
        if (c.genre === 'famille') {
          if (!c.actif && !o.catalogue.some((f) => f.active && f.id !== c.id)) non('derniere_famille');
          o.catalogue.find((f) => f.id === c.id).active = c.actif;
        } else docs().find((y) => y.d.id === c.id).d.actif = c.actif;
        return { ecrit: true, id: c.id };
      },
      creer_objet: (c) => {
        verifierObjet(c);
        const id = neuf();
        o.objets.push({ id, nom: propre(c.nom), type: c.type, plaque: c.plaque ?? null, actif: true });
        o.cibles[['vehicule', 'engin'].includes(c.type) ? 'vehicule_engin' : 'materiel_local'].push({ id, nom: propre(c.nom) });
        return { ecrit: true, id };
      },
      regler_objet: (c) => {
        const b = o.objets.find((x) => x.id === c.objet_id) ?? non('demande_invalide');
        if (Object.keys(c.champs).some((k) => !['nom', 'type', 'plaque', 'actif'].includes(k))) non('demande_invalide');
        verifierObjet({ ...b, ...c.champs }, b);
        Object.assign(b, c.champs);
        return { ecrit: true, id: c.objet_id };
      },
      lire_reglages: () => ({ ...o.courriel }),
      regler_courriel: (c) => {
        const adresses = [...new Set((c.adresses ?? []).map((a) => a.trim().toLowerCase()))];
        if (adresses.length > 10 || adresses.some((a) => !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(a))) non('adresse_invalide');
        Object.assign(o.courriel, { courriel_actif: c.actif === true, adresses });
        return { ecrit: true, id: neuf() };
      },
      exporter: () => ({ ok: true, familles: o.catalogue, echeances: o.fiches.map(ligne) }),
      lire_salaries: () => ({ salaries: (o.cibles.salarie ?? []).map(salarie) }),
      lire_dossier_salarie: (c) => {
        const s = (o.cibles.salarie ?? []).find((x) => x.id === c.personne_id);
        if (!s) return refus(404, 'personne_introuvable', 'Cette personne n’existe pas.');
        const familles = o.catalogue.map((f) => ({ id: f.id, nom: f.nom, documents: f.documents.filter((d) => d.sorte === 'salarie').flatMap((d) => {
          const x = enCoursDe(d.nom, s.id);
          const attendu = d.attendu_pour_tous && d.actif && f.active;
          if (!x && !attendu) return [];
          const l = x ? ligne(x) : null;
          return [{ id: d.id, nom: d.nom, attendu, non_concerne: pasConcerne(d.id, s.id), fiche: l ? { id: l.id, date_fin: l.date_fin, sans_fin: l.sans_fin, etat: l.etat, jours: l.jours, a_traiter: l.a_traiter, nb_fichiers: l.nb_fichiers } : null }];
        }) })).filter((f) => f.documents.length);
        return { ...salarie(s), familles };
      },
      poser_non_concerne: (c) => { o.nonConcernes.push(`${c.document_id}|${c.cible_id}`); return { ecrit: true, id: neuf() }; },
      remettre_concerne: (c) => { o.nonConcernes = o.nonConcernes.filter((x) => x !== `${c.document_id}|${c.cible_id}`); return { ecrit: true, id: neuf() }; },
      regler_dossier: (c) => {
        const avant = o.dossiers[c.personne_id] ?? { poste: '', dossier: '' };
        o.dossiers[c.personne_id] = { poste: c.poste ?? avant.poste, dossier: c.dossier ?? avant.dossier };
        return { ecrit: true, id: neuf() };
      },
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      const nom = /^\/action\/echeances_(\w+)$/.exec(u.pathname)?.[1];
      if (nom) {
        if (o.lent?.includes(nom)) await new Promise((f) => { setTimeout(f, 600); });
        if (o.sansInstall) return refus(503, 'non_installe', 'Pas installé.');
        if (o.panne.includes(nom)) return refus(500, 'panne', 'Panne.');
        if (o.refus[nom]) return refus(o.refus[nom].statut, o.refus[nom].code, o.refus[nom].message);
        if (!actions[nom]) return refus(404, 'action_inconnue', 'Action inconnue.');
        let r;
        try { verifier(nom, corps ?? {}); r = actions[nom](corps); } catch (e) {
          if (!(e instanceof Refus)) throw e;
          window.__refus.push({ action: nom, code: e.code });
          return refus(R[e.code][0], e.code, R[e.code][1]);
        }
        return r instanceof Response ? r : rep({ ok: true, ...r });
      }
      // Les favoris (étoiles) : en mémoire, avec la même forme de clé que la base (216). `panne: ['favoris']` = illisibles ; `favoriSans216` = base qui ne connaît pas ces genres.
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return o.panne.includes('favoris') ? rep({ message: 'Panne.' }, 500) : rep([...o.favoris]);
      if (u.pathname === '/rest/v1/rpc/basculer_favori_os') {
        const { p_genre: genre, p_cle: cle } = corps;
        if (o.favoriSans216) return rep({ code: 'P0001', message: 'Genre de favori inconnu.', details: 'favori_genre_inconnu' }, 400);
        const forme = genre === 'echeance' ? /^([0-9a-f]{32}){1,2}$/ : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
        if (!['echeance', 'echeance_salarie', 'echeance_objet'].includes(genre) || !forme.test(cle)) return rep({ code: 'P0001', message: 'Cette fiche n’existe pas.', details: 'favori_cle_inconnue' }, 400);
        const i = o.favoris.findIndex((x) => x.genre === genre && x.cle === cle);
        if (i >= 0) { o.favoris.splice(i, 1); return rep(false); }
        o.favoris.push({ genre, cle });
        return rep(true);
      }
      // Les deux gestes d'un fournisseur (portes des Achats) : la case « Sous-traitant » et la création.
      if (u.pathname === '/action/modifier_fournisseur') {
        const f = o.cibles.sous_traitant.find((x) => x.id === corps.id);
        if (!f || o.refus.modifier_fournisseur) return refus(403, 'sous_traitant_reserve', 'Refusé.');
        Object.assign(f, corps.champs);
        return rep({ ok: true });
      }
      if (u.pathname === '/action/chercher_entreprise') return rep({ disponible: false });
      if (u.pathname === '/action/creer_fournisseur') {
        if (o.existant) return rep({ code: 'fournisseur_existe', message: 'Un fournisseur avec ce SIREN existe déjà.', details: o.existant }, 409);
        const id = neuf();
        o.cibles.sous_traitant.push({ id, nom: corps.nom, sous_traitant: false });
        return rep({ ok: true, fournisseur_id: id });
      }
      const p = window.__fauxPreferences?.traiter(u, init);
      if (p) return p;
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai', ...(o.lecteur ? { lecture_seule: true } : {}) } };
  }, { o: { fiches: FICHES(), catalogue: CATALOGUE(), cibles: CIBLES(), objets: OBJETS(), manquants: null, sansInstall: false, panne: [], refus: {}, lecteur: false, courriel: { courriel_actif: false, adresses: [], branche: true, dernier_envoi_le: null }, favoris: [], ...options } });
}
export const appels = (page, action) => page.evaluate((a) => window.__appels.filter((x) => x.chemin === `/action/echeances_${a}`).map((x) => x.corps), action);
