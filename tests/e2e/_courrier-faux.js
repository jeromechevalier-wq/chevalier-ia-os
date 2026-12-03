// Faux réseau du module Courrier pour les essais dans le navigateur (PR 8, 03/12/2026) : les VUES de la base (v_courrier, v_courrier_compteurs, v_courrier_etiquettes, v_courrier_bandeau),
// la porte (courrier_trier, courrier_reessayer_rangement) et la lecture simulée d'Achats (achats_lancer_lecture_courrier), posés par le crochet de test `window.__accesBase`
// (émulateurs seulement). Aucune vraie base, aucune vraie identité : adresses en « exemple-…test », noms inventés. Les réponses ont la forme que la PR 4 (rangements) donne ;
// la PR 4 n'étant pas encore sur main, le rangement est SIMULÉ ici (c'est ce que prévoit la spec).
// Lancé par un test : `await poserFauxCourrier(page, options)` AVANT `connecter`. `window.__appels` garde les appels d'écriture (chemin, corps) ; `window.__faux` l'état (lignes, options).
import { ecrireDocument } from './outils.js';

export const ADRESSE_BOITE = 'assistant@exemple-espace.test';
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });

const CORPS_FACTURE = 'Bonjour,\nVeuillez trouver ci-joint notre facture FA-2026-118\nd’un montant de 100,00 € HT.\nCordialement';
export const base = (id, courriel, x) => ({
  piece_id: id, courriel_id: courriel, boite_id: 'b1', rang: 1, canal: 'courriel', nom_fichier: null, type_mime: 'application/pdf', taille_octets: null, fichier_path: `courrier/${courriel}/${id}`, raison_non_gardee: null,
  recu_le: '2026-12-01T08:12:00Z', date_courriel: '2026-12-01T08:11:00Z', expediteur_brut: null, expediteur_nom: null, authentification: 'reussie', objet: null, corps_texte: 'Bonjour.', corps_coupe: false,
  illisible: false, trop_lourd: false, proposition: null, proposition_regle_numero: null, tri_id: null, tri_etiquette: null, tri_par: null, tri_le: null, tri_juste: null, tri_etiquette_proposee: null,
  rangement_cible_module: null, rangement_cible_id: null, rangement_texte: null, rangement_texte_court: null, rangement_lien_libelle: null, rangement_lien_cible: null, rangement_erreur: null, ...x,
});
export const bleu = { expediteur_brut: 'Matériaux Bleu <compta@exemple-bleu.test>', expediteur_nom: 'Matériaux Bleu' };
export const beton = { expediteur_brut: 'Béton Sud <ventes@exemple-beton.test>', expediteur_nom: 'Béton Sud' };
const rangeFacture = { tri_id: 'tri-rf', tri_etiquette: 'facture', tri_par: 'compte-essai@exemple.test', tri_le: '2026-12-02T10:00:00Z', tri_juste: true, tri_etiquette_proposee: 'facture', proposition: 'facture',
  rangement_cible_module: 'achats', rangement_cible_id: 'f-rg', rangement_texte: 'Rangé dans Factures › À valider', rangement_texte_court: 'Rangé dans Factures', rangement_lien_libelle: 'Voir la facture →', rangement_lien_cible: 'achatsfactures/examiner/f-rg' };

/** Les pièces de départ : 7 à valider (dont une au rangement en échec et une non gardée) et 3 rangées (Facture, Sans suite, BL). */
export const PIECES = () => [
  base('p1', 'm1', { ...bleu, nom_fichier: 'FA-2026-118.pdf', taille_octets: 86016, objet: 'Facture FA-2026-118', corps_texte: CORPS_FACTURE, proposition: 'facture', proposition_regle_numero: 3 }),
  base('p2', 'm2', { ...beton, nom_fichier: 'FA-2026-120.pdf', taille_octets: 93184, objet: 'Facture et BL', recu_le: '2026-12-01T07:55:00Z', rang: 1, proposition: 'facture', proposition_regle_numero: 5 }),
  base('p3', 'm2', { ...beton, nom_fichier: 'BL4530.pdf', taille_octets: 61440, objet: 'Facture et BL', recu_le: '2026-12-01T07:55:00Z', rang: 2, proposition: 'facture', proposition_regle_numero: 5 }),
  base('p4', 'm3', { ...beton, nom_fichier: 'scan-0412.pdf', taille_octets: 317440, objet: 'FACTURE scan 0412', recu_le: '2026-12-01T07:30:00Z', proposition: 'facture', proposition_regle_numero: 9 }),
  base('p5', 'm4', { ...bleu, nom_fichier: 'document.pdf', taille_octets: 122880, objet: 'Document', recu_le: '2026-11-30T10:20:00Z' }),
  base('p6', 'm5', { ...beton, nom_fichier: 'photos.zip', type_mime: 'application/zip', taille_octets: 14680064, objet: 'Photos du chantier', recu_le: '2026-11-29T15:40:00Z', fichier_path: null, raison_non_gardee: 'trop_lourde' }),
  base('p7', 'm6', { ...bleu, nom_fichier: 'FA-2026-099.pdf', taille_octets: 70000, objet: 'Facture FA-2026-099', recu_le: '2026-11-28T09:00:00Z', ...rangeFacture }),
  base('p8', 'm7', { ...beton, nom_fichier: 'pub-novembre.pdf', taille_octets: 50000, objet: 'Promotions de novembre', recu_le: '2026-11-27T09:00:00Z', tri_id: 'tri-ss', tri_etiquette: 'sans_suite', tri_par: 'compte-essai@exemple.test', tri_le: '2026-11-27T10:00:00Z', tri_juste: true, proposition: 'sans_suite', proposition_regle_numero: 2, tri_etiquette_proposee: 'sans_suite' }),
  base('p9', 'm8', { ...bleu, nom_fichier: 'BL-7788.pdf', taille_octets: 40000, objet: 'Livraison du 26', recu_le: '2026-11-26T09:00:00Z', tri_id: 'tri-bl', tri_etiquette: 'bl', tri_par: 'compte-essai@exemple.test', tri_le: '2026-11-26T10:00:00Z', tri_juste: false, tri_etiquette_proposee: 'facture', proposition: 'facture',
    rangement_cible_module: 'achats', rangement_cible_id: 'bl-1', rangement_texte: 'Rangé comme BL', rangement_texte_court: 'Rangé comme BL' }),
  base('p10', 'm9', { ...beton, nom_fichier: 'FA-2026-130.pdf', taille_octets: 80000, objet: 'Facture FA-2026-130', recu_le: '2026-11-25T09:00:00Z', proposition: 'facture', proposition_regle_numero: 3,
    tri_id: 'tri-ech', tri_etiquette: 'facture', tri_par: 'compte-essai@exemple.test', tri_le: '2026-11-25T10:00:00Z', tri_juste: true, tri_etiquette_proposee: 'facture', rangement_erreur: 'Achats n’a pas pu ranger cette pièce : réessaie.' }),
];
export const ETIQUETTES = [
  { code: 'facture', nom_affiche: 'Facture', module_cible: 'achats', rang: 1 },
  { code: 'bl', nom_affiche: 'BL', module_cible: 'achats', rang: 2 },
  { code: 'sans_suite', nom_affiche: 'Sans suite', module_cible: 'courrier', rang: 3 },
];
export const BOITE_OK = { boite_id: 'b1', adresse: ADRESSE_BOITE, derniere_tournee_le: '2026-12-03T10:00:00Z', derniere_reussie_le: '2026-12-03T10:00:00Z', premiere_ratee_le: null, derniere_raison: null, six_ratees: false, robot_arrete: false, bandeau: false, depuis: null };

/**
 * `options` : { pieces, bandeau (lignes de v_courrier_bandeau), sansRangement (la vue n'a pas encore les colonnes de rangement), lectureEnPanne, refusTri: { statut, code, message },
 *   rangementEchoue (texte : Achats refuse), tardif (le serveur rend une réponse sans `action_suivante`), sansActionSuivante, boites }.
 */
export async function poserFauxCourrier(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(({ pieces, etiquettes, boites, opts }) => {
    const faux = { pieces: structuredClone(pieces), etiquettes, boites, opts };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const aValider = (p) => !p.tri_id || Boolean(p.rangement_erreur);
    const vue = (p) => ({ ...p, a_valider: aValider(p) });
    const projeter = (lignes, select) => { const cols = select.split(',').filter(Boolean); return lignes.map((l) => Object.fromEntries(cols.map((c) => [c, l[c] ?? null]))); };
    const ordonner = (lignes, ordre) => {
      const cles = (ordre ?? '').split(',').filter(Boolean).map((x) => { const [c, s] = x.split('.'); return { c, sens: s === 'desc' ? -1 : 1 }; });
      return [...lignes].sort((a, b) => { for (const { c, sens } of cles) { if (a[c] === b[c]) continue; return (a[c] > b[c] ? 1 : -1) * sens; } return 0; });
    };
    const refus = (statut, code, message) => rep({ code, message }, statut);
    const reponseAchats = (p, etiquette) => {
      if (faux.opts.rangementEchoue) return { ok: false, erreur: faux.opts.rangementEchoue };
      if (etiquette === 'bl') return { ok: true, cible_module: 'achats', id: 'bl-neuf', fiche_id: null, texte: 'Rangé comme BL', texte_court: 'Rangé comme BL', lien_libelle: null, lien_cible: null, action_suivante: null };
      const lien = faux.opts.lienExterne ? 'https://exemple-hors-application.test/facture' : 'achatsfactures/examiner/f-nouvelle';
      return { ok: true, cible_module: 'achats', id: 'f-nouvelle', fiche_id: 'f-nouvelle', texte: 'Rangé dans Factures › À valider', texte_court: 'Rangé dans Factures', lien_libelle: 'Voir la facture →', lien_cible: lien,
        action_suivante: faux.opts.sansActionSuivante ? null : { action: 'achats_lancer_lecture_courrier', corps: {} } };
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      if (init.method === 'POST') window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      if (u.pathname.startsWith('/rest/v1/') && faux.opts.lectureEnPanne) return rep({ message: 'panne' }, 500);
      if (u.pathname === '/rest/v1/v_courrier') {
        const select = u.searchParams.get('select') ?? '';
        if (faux.opts.sansRangement && select.includes('rangement_')) return rep({ message: 'column v_courrier.rangement_cible_module does not exist' }, 400);
        let lignes = faux.pieces.map(vue);
        const id = u.searchParams.get('piece_id');
        if (id?.startsWith('eq.')) lignes = lignes.filter((l) => l.piece_id === id.slice(3));
        return liste(projeter(ordonner(lignes, u.searchParams.get('order')), select));
      }
      if (u.pathname === '/rest/v1/v_courrier_compteurs') {
        const l = faux.pieces.map(vue);
        return liste([{ a_valider: l.filter((p) => p.a_valider).length, ranges: l.filter((p) => !p.a_valider).length, tous: l.length }]);
      }
      if (u.pathname === '/rest/v1/v_courrier_etiquettes') return liste(faux.etiquettes);
      if (u.pathname === '/rest/v1/v_courrier_bandeau') return liste(faux.boites);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: `/object/sign/courrier/fichier?token=essai&chemin=${encodeURIComponent(u.pathname)}` });
      if (u.pathname === '/action/courrier_trier' && init.method === 'POST') {
        if (faux.opts.refusTri) return refus(faux.opts.refusTri.statut ?? 400, faux.opts.refusTri.code, faux.opts.refusTri.message);
        const p = faux.pieces.find((x) => x.piece_id === corps.piece_id);
        if (!p) return refus(404, 'piece_introuvable', 'Pièce introuvable.');
        if ((corps.tri_vu ?? null) !== (p.tri_id ?? null)) return refus(409, 'deja_trie', 'Cette pièce vient d’être triée par quelqu’un d’autre : recharge-la pour voir son état.');
        const e = faux.etiquettes.find((x) => x.code === corps.etiquette);
        if (!e) return refus(400, 'etiquette_non_active', 'Choisis une étiquette active.');
        if (p.raison_non_gardee && e.module_cible !== 'courrier') return refus(400, 'piece_non_gardee', 'Cette pièce n’a pas été enregistrée : seule l’étiquette « Sans suite » est possible.');
        const tri = `tri-${faux.pieces.filter((x) => x.tri_id).length + 1}`;
        Object.assign(p, { tri_id: tri, tri_etiquette: corps.etiquette, tri_par: 'compte-essai@exemple.test', tri_le: '2026-12-03T10:30:00Z', tri_juste: p.proposition === corps.etiquette, tri_etiquette_proposee: p.proposition, rangement_erreur: null });
        const sortie = { ok: true, tri_id: tri, juste: p.tri_juste };
        if (e.module_cible === 'achats') {
          sortie.rangement = reponseAchats(p, corps.etiquette);
          if (sortie.rangement.ok) Object.assign(p, { rangement_cible_module: 'achats', rangement_cible_id: sortie.rangement.id, rangement_texte: sortie.rangement.texte, rangement_texte_court: sortie.rangement.texte_court, rangement_lien_libelle: sortie.rangement.lien_libelle, rangement_lien_cible: sortie.rangement.lien_cible });
          else p.rangement_erreur = sortie.rangement.erreur;
        }
        return rep(sortie);
      }
      if (u.pathname === '/action/courrier_reessayer_rangement' && init.method === 'POST') {
        const p = faux.pieces.find((x) => x.tri_id === corps.tri_id);
        if (!p) return refus(404, 'piece_introuvable', 'Pièce introuvable.');
        const r = reponseAchats(p, p.tri_etiquette);
        if (r.ok) Object.assign(p, { rangement_erreur: null, rangement_cible_module: 'achats', rangement_cible_id: r.id, rangement_texte: r.texte, rangement_texte_court: r.texte_court, rangement_lien_libelle: r.lien_libelle, rangement_lien_cible: r.lien_cible });
        else p.rangement_erreur = r.erreur;
        return rep({ ok: true, tri_id: corps.tri_id, rangement: r });
      }
      if (u.pathname === '/action/achats_lancer_lecture_courrier' && init.method === 'POST') {
        if (faux.opts.lectureEnEchec) return refus(500, 'lecture_echec', 'La lecture a échoué.');
        return faux.opts.lectureLente ? new Promise((resolve) => { window.__lectureResolve = () => resolve(rep({ ok: true })); }) : rep({ ok: true });
      }
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { pieces: options.pieces ?? PIECES(), etiquettes: options.etiquettes ?? ETIQUETTES, boites: options.boites ?? [BOITE_OK], opts: { ...options, pieces: undefined, etiquettes: undefined, boites: undefined } });
  // Le fichier signé (PDF fictif) : servi sans passer par le réseau réel.
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('%PDF-1.4\n%%EOF') }));
}
/** Les appels d'écriture faits par l'écran, vers un chemin donné (corps seulement). */
export const appelsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
