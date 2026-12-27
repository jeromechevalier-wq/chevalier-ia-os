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
/** PR 9 (Réglages) : les règles ACTIVES avec leur bilan (v_courrier_regles_etat) et les e-mails sans pièce jointe par mois (v_courrier_sans_piece_mois). Données inventées. */
export const REGLES = () => [
  { regle_id: '00000000-0000-4000-8000-000000000003', numero: 3, debut_objet: 'FA-', etiquette: 'facture', etiquette_nom: 'Facture', module_cible: 'achats', nb_triees: 90, nb_justes: 90 },
  { regle_id: '00000000-0000-4000-8000-000000000005', numero: 5, debut_objet: 'BL', etiquette: 'bl', etiquette_nom: 'BL', module_cible: 'achats', nb_triees: 13, nb_justes: 12 },
  { regle_id: '00000000-0000-4000-8000-000000000009', numero: 9, debut_objet: 'Promo', etiquette: 'sans_suite', etiquette_nom: 'Sans suite', module_cible: 'courrier', nb_triees: 0, nb_justes: 0 },
];
export const mois = (decalage = 0) => { // le mois de PARIS, comme la vue et l'écran
  const [an, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number);
  const d = new Date(Date.UTC(an, m - 1 + decalage, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`; };
export const SANS_PIECE = () => [{ mois: mois(0), nb_courriels: 12 }, { mois: mois(-1), nb_courriels: 4 }];
export const ETIQUETTES = [
  { code: 'facture', nom_affiche: 'Facture', module_cible: 'achats', rang: 1 },
  { code: 'bl', nom_affiche: 'BL', module_cible: 'achats', rang: 2 },
  { code: 'sans_suite', nom_affiche: 'Sans suite', module_cible: 'courrier', rang: 3 },
];
export const BOITE_OK = { boite_id: 'b1', adresse: ADRESSE_BOITE, derniere_tournee_le: '2026-12-03T10:00:00Z', derniere_reussie_le: '2026-12-03T10:00:00Z', premiere_ratee_le: null, derniere_raison: null, six_ratees: false, robot_arrete: false, bandeau: false, depuis: null };

/**
 * `options` : { pieces, bandeau (lignes de v_courrier_bandeau), sansRangement (la vue n'a pas encore les colonnes de rangement), lectureEnPanne, refusTri: { statut, code, message },
 *   examinerAchats (le faux répond aussi aux lectures de l'Examiner : fiches f-nouvelle et f-rg, vrai PDF), fichePerdue (avec examinerAchats : la lecture par id rend une liste vide), rangementEchoue (texte : Achats refuse), tardif (le serveur rend une réponse sans `action_suivante`), sansActionSuivante, boites,
 *   sansMotif (base sans la migration 188 : une lecture qui demande `tri_motif` reçoit un 400, un tri avec motif est refusé) }.
 */
export async function poserFauxCourrier(page, options = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(({ pieces, etiquettes, boites, opts, regles, sansPiece }) => {
    const faux = { pieces: structuredClone(pieces), etiquettes, boites, opts, regles: structuredClone(regles), sansPiece };
    window.__faux = faux;
    window.__appels = [];
    const ligneFacture = (id, numero, nb) => ({ id, chantier_id: null, fournisseur: 'Fournisseur Exemple', numero, date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, statut: 'a_valider', motif_refus: null, date_decision: null,
      decide_par: null, fichier_path: `espace-essai/${id}.pdf`, created_at: `2026-12-0${nb}T08:00:00Z`, extraction: { source: 'texte_openrouter', modele: 'essai', fournisseur: { nom: 'Fournisseur Exemple', siret: null, siren: null, adresse: null }, destinataire: { nom: null, siret: null, siren: null, adresse: null }, numero, date_facture: '2026-12-01', montant_ht: 100, montant_tva: 20, montant_ttc: 120, devise: 'EUR', iban: null }, extraction_erreur: null, alertes_a_la_decision: null, acceptee_malgre_alerte: false, motif_acceptation: null, fournisseur_siren: null,
      numero_normalise: numero, iban_normalise: null, etablissement_id: null, type_document: 'facture', lignes_etat: 'non_lues', lignes_somme_ht: null, archivee_le: null, archivee_par: null, courriel_id: null, email_expediteur: null });
    const FACTURES_EXAMINER = [ligneFacture('f-nouvelle', 'FA-2026-118', 3), ligneFacture('f-rg', 'FA-2026-099', 2)];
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
        if (faux.opts.sansMotif && select.includes('tri_motif')) return rep({ message: 'column v_courrier.tri_motif does not exist' }, 400);
        let lignes = faux.pieces.map(vue);
        const id = u.searchParams.get('piece_id');
        if (id?.startsWith('eq.')) lignes = lignes.filter((l) => l.piece_id === id.slice(3));
        return liste(projeter(ordonner(lignes, u.searchParams.get('order')), select));
      }
      if (u.pathname === '/rest/v1/v_courrier_compteurs') {
        const l = faux.pieces.map(vue);
        return liste([{ a_valider: l.filter((p) => p.a_valider).length, ranges: l.filter((p) => !p.a_valider).length, tous: l.length }]);
      }
      if (u.pathname === '/rest/v1/v_courrier_expediteurs_inconnus') {
        const filtre = u.searchParams.get('piece_id')?.replace(/^eq\./, '');
        return liste((faux.opts.inconnus ?? []).filter((id) => !filtre || id === filtre).map((piece_id) => ({ piece_id })));
      }
      if (u.pathname === '/rest/v1/v_courrier_etiquettes') return liste(faux.etiquettes);
      if (u.pathname === '/rest/v1/v_courrier_bandeau') return liste(faux.boites);
      if (u.pathname === '/rest/v1/v_courrier_regles_etat') {
        const reponse = liste(projeter(ordonner(faux.regles, u.searchParams.get('order')), u.searchParams.get('select') ?? ''));
        // `window.__retenirRegles` : la prochaine lecture (faite maintenant) n'arrive qu'à l'appel de `window.__lacherRegles()`
        if (window.__retenirRegles) { window.__retenirRegles = false; await new Promise((suite) => { window.__lacherRegles = suite; }); }
        return reponse;
      }
      if (u.pathname === '/rest/v1/v_courrier_sans_piece_mois') return liste(projeter(ordonner(faux.sansPiece, u.searchParams.get('order')), u.searchParams.get('select') ?? ''));
      // PR 9 : les deux portes des règles. Mêmes refus et mêmes textes que le serveur (courrier-regles.js) : trop court, trop long, déjà prise, étiquette non active ; `refusRegle` force un refus.
      if (u.pathname === '/action/courrier_ajouter_regle' && init.method === 'POST') {
        if (faux.opts.refusRegle) return refus(faux.opts.refusRegle.statut ?? 400, faux.opts.refusRegle.code, faux.opts.refusRegle.message);
        const texte = String(corps.debut_objet ?? '').trim();
        if (texte.length < 2) return refus(400, 'texte_trop_court', 'Écris au moins 2 caractères.');
        if (texte.length > 80) return refus(400, 'texte_trop_long', 'Ce texte est trop long (80 caractères au plus).');
        const e = faux.etiquettes.find((x) => x.code === corps.etiquette);
        if (!e) return refus(400, 'etiquette_non_active', 'Choisis une étiquette active.');
        if (faux.regles.some((r) => r.debut_objet.toLowerCase() === texte.toLowerCase())) return refus(409, 'regle_existe', 'Cette règle existe déjà : retire-la d’abord pour en changer l’étiquette.');
        const numero = Math.max(0, ...faux.regles.map((r) => r.numero)) + 1;
        faux.regles.push({ regle_id: `00000000-0000-4000-8000-0000000000${String(numero).padStart(2, '0')}`, numero, debut_objet: texte, etiquette: e.code, etiquette_nom: e.nom_affiche, module_cible: e.module_cible, nb_triees: 0, nb_justes: 0 });
        // `reponsePerdue` : la règle est enregistrée, mais la réponse se perd (quand le test appelle `window.__perdre`)
        if (faux.opts.reponsePerdue) { await new Promise((suite) => { window.__perdre = suite; }); throw new TypeError('Failed to fetch'); }
        return rep({ ok: true, regle_id: `r${numero}`, numero, propositions_recalculees: 0 });
      }
      if (u.pathname === '/action/courrier_retirer_regle' && init.method === 'POST') {
        if (faux.opts.refusRegle) return refus(faux.opts.refusRegle.statut ?? 400, faux.opts.refusRegle.code, faux.opts.refusRegle.message);
        const i = faux.regles.findIndex((r) => r.regle_id === corps.regle_id);
        if (i === -1) return refus(404, 'regle_introuvable', 'Cette règle est introuvable.');
        faux.regles.splice(i, 1);
        return rep({ ok: true, propositions_recalculees: 0 });
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: `/object/sign/courrier/fichier?token=essai&chemin=${encodeURIComponent(u.pathname)}` });
      // PR « Examiner » (EX, 04/12/2026) : seulement avec l'option `examinerAchats`, le faux répond aux LECTURES de l'écran Examiner d'Achats pour les fiches rendues par
      // `reponseAchats` (`f-nouvelle`) et par la pièce p7 (`f-rg`). `fichePerdue` : la lecture par identifiant rend une liste VIDE (réponse 200, jamais une panne) : la fiche a été retirée.
      // Les tables que l'écran lit à l'ouverture répondent par une liste vide (liste explicite) ; les vues d'options (v_factures_test, v_discussions…, ibans_faux) répondent 404 : « vue absente ».
      if (faux.opts.examinerAchats && u.pathname.startsWith('/rest/v1/')) {
        if (u.pathname === '/rest/v1/factures') {
          let lignes = faux.opts.fichePerdue ? [] : FACTURES_EXAMINER;
          for (const [cle, brut] of u.searchParams.entries()) {
            if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
            const m = /^(eq|neq|is|in)\.(.*)$/.exec(brut);
            if (!m) continue;
            const [, op, v] = m;
            lignes = lignes.filter((l) => {
              if (op === 'eq') return String(l[cle]) === v;
              if (op === 'neq') return String(l[cle]) !== v;
              if (op === 'is') return v === 'null' ? l[cle] == null : String(l[cle]) === v;
              return v.replace(/^\(|\)$/g, '').split(',').includes(String(l[cle]));
            });
          }
          const select = u.searchParams.get('select') ?? '';
          return liste(select ? projeter(lignes, select) : lignes);
        }
        if (['chantiers', 'etablissements_fournisseur', 'fournisseurs', 'lignes_facture', 'ibans_confirmes'].some((t) => u.pathname === `/rest/v1/${t}`)) return liste([]);
        if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
        // Le reste (v_factures_test, v_discussions…, ibans_faux) tombe sur le 404 final : « vue absente », comme une base où ces vues ne sont pas installées.
      }
      if (u.pathname === '/action/courrier_trier' && init.method === 'POST') {
        if (faux.opts.refusTri) return refus(faux.opts.refusTri.statut ?? 400, faux.opts.refusTri.code, faux.opts.refusTri.message);
        const p = faux.pieces.find((x) => x.piece_id === corps.piece_id);
        if (!p) return refus(404, 'piece_introuvable', 'Pièce introuvable.');
        if ((corps.tri_vu ?? null) !== (p.tri_id ?? null)) return refus(409, 'deja_trie', 'Cette pièce vient d’être triée par quelqu’un d’autre : recharge-la pour voir son état.');
        const e = faux.etiquettes.find((x) => x.code === corps.etiquette);
        if (!e) return refus(400, 'etiquette_non_active', 'Choisis une étiquette active.');
        if (p.raison_non_gardee && e.module_cible !== 'courrier') return refus(400, 'piece_non_gardee', 'Cette pièce n’a pas été enregistrée : seule l’étiquette « Sans suite » est possible.');
        if (corps.motif && faux.opts.sansMotif) return refus(400, 'motif_pas_installe', 'Le motif n’est pas encore disponible ici : valide sans motif.');
        if (corps.motif && e.module_cible !== 'courrier') return refus(400, 'motif_hors_sans_suite', 'Le motif ne s’écrit que pour « Sans suite ».');
        const tri = `tri-${faux.pieces.filter((x) => x.tri_id).length + 1}`;
        Object.assign(p, { tri_id: tri, tri_etiquette: corps.etiquette, tri_par: 'compte-essai@exemple.test', tri_le: '2026-12-03T10:30:00Z', tri_juste: p.proposition === corps.etiquette, tri_etiquette_proposee: p.proposition, tri_motif: corps.motif ?? null, rangement_erreur: null });
        const sortie = { ok: true, tri_id: tri, juste: p.tri_juste, ...(corps.motif ? { motif: corps.motif } : {}) };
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
  }, { pieces: options.pieces ?? PIECES(), etiquettes: options.etiquettes ?? ETIQUETTES, boites: options.boites ?? [BOITE_OK], regles: options.regles ?? REGLES(), sansPiece: options.sansPiece ?? SANS_PIECE(), opts: { ...options, pieces: undefined, etiquettes: undefined, boites: undefined, regles: undefined, sansPiece: undefined } });
  // Le fichier signé (PDF fictif) : servi sans passer par le réseau réel.
  // Un VRAI petit PDF d'une page : l'écran de tri (et l'Examiner) l'affichent dès l'arrivée. `pdfIllisible` : des octets qui ne sont pas un PDF.
  const pdf = options.pdfIllisible ? Buffer.from('ceci n’est pas un PDF') : pdfFictif();
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdf }));
}
/** Un petit PDF d'une page, fabriqué ici (copie de `pdfFictif()` de achatsfactures-examiner.spec.js, non exporté). */
function pdfFictif() {
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', null];
  const flux = '0.9 g 20 20 260 360 re f';
  objets[3] = `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`;
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}
/** Les appels d'écriture faits par l'écran, vers un chemin donné (corps seulement). */
export const appelsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
