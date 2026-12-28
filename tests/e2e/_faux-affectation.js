// Le faux réseau de l'étape « Chantiers » de la fiche d'une facture (AF3b, AF4, AF5a), partagé par achatsfactures-affectation.spec.js et regles-ia-ecran.spec.js (A10, 22/12/2026).
// Aucun réseau réel : la base et la porte sont un faux réseau posé par le crochet de test `window.__accesBase` (émulateurs seulement). Données inventées (dépôt public).
import { expect, connecter, ecrireDocument } from './outils.js';
import { poserFauxComptes } from './_faux-comptes.js';
import { poserFauxCategories } from './_faux-categories.js';
import { listeComplete } from '../_donnees-achatsfactures.js';
import { poserComptage } from './_compter.js';


/** Un petit PDF d'une page (décalages calculés), comme celui de achatsfactures-examiner.spec.js. */
export function pdfFictif() {
  const flux = '0.9 g 30 30 535 782 re f 0 g BT /F1 28 Tf 60 760 Td (FACTURE FICTIVE) Tj ET';
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}
export const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
export const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };

export const CH = (i, nom, statut = 'en_cours') => ({ id: `0000000${i}-0000-4000-8000-00000000000c`, nom, client: null, adresse: null, statut, code: `CH-${i}`, archive: false });
export const CHANTIERS = [CH(1, 'chantier A'), CH(2, 'chantier B'), CH(3, 'chantier C'), CH(4, 'chantier D'), CH(5, 'chantier E', 'termine')];
export const [A, B] = CHANTIERS.map((c) => c.id);
export const BONS = [['8812', 1, 3, '2026-12-02'], ['8813', 4, 5, '2026-12-03'], ['8817', 6, 7, '2026-12-05'], ['8820', 8, 9, '2026-12-08'], ['8824', 10, 12, '2026-12-10']]
  .map(([numero, premiere, derniere, date]) => ({ numero, premiere_ligne: premiere, derniere_ligne: derniere, date, type: 'BL' }));
export const NOMS = ['Sac de mortier 25 kg', 'Treillis soudé', 'Parpaing 20', 'Isolant 100 mm', 'Bande adhésive', 'Vis 6×100 (boîte)', 'Chevilles 8 mm (boîte)', 'Location nacelle (jour)', 'Disque 125',
  'Plaque de plâtre BA13', 'Rail 48', 'Montant 48', 'Port'];
export const lignesDe = (id, n) => Array.from({ length: n }, (_, i) => ({ id: `${id}-l${i + 1}`, facture_id: id, position: i + 1, reference_fournisseur: `R-${i + 1}`, designation: NOMS[i] ?? `Ligne ${i + 1}`,
  quantite: i === 12 ? 1 : 10, unite: i === 12 ? null : 'u', prix_unitaire_ht: i === 12 ? 100 : 10, remise_pct: 0, montant_ht: 100, taux_tva: 20 }));

/** Les factures du jeu d'essai : af1 (5 bons, 12 lignes + 1 hors bon), af2 (sans bon lisible), af3 (sans ligne), af4 (rejetée), af5 (acceptée, cadre « Chantier » = chantier A),
 * af6 (aucun montant lu : le rond « Chantiers » dit « – ⓘ »). */
export function factures() {
  const modele = listeComplete().find((f) => f.id === 'a1');
  const { chantiers: _c, etablissements_fournisseur: _e, ...m } = modele;
  const avec = (id, o = {}, ext = {}) => ({ ...m, id, fournisseur: 'Fournisseur A', numero: `F-${id}`, numero_normalise: `F-${id.toUpperCase()}`, montant_ht: 1300, montant_tva: 260, montant_ttc: 1560,
    lignes_etat: 'lues', lignes_somme_ht: 1300, chantier_id: null, etablissement_id: null, fichier_path: `espace-essai/${id}.pdf`, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null,
    extraction: { ...m.extraction, fournisseur: { ...m.extraction.fournisseur, nom: 'Fournisseur A' }, numero: `F-${id}`, montant_ht: 1300, montant_tva: 260, montant_ttc: 1560, lignes_lues: Array(13).fill(100), bons: BONS, ...ext }, ...o });
  return [avec('af1'), avec('af2', {}, { bons: [] }), avec('af3', { montant_ht: 100, montant_tva: 20, montant_ttc: 120, lignes_somme_ht: null, lignes_etat: 'non_lues' }, { lignes_lues: [], bons: [], montant_ht: 100, montant_tva: 20, montant_ttc: 120 }),
    avec('af4', { statut: 'refusee', motif_refus: 'Doublon d’une facture déjà reçue.', date_decision: '2026-12-10T09:00:00Z', decide_par: 'personne@exemple.test' }),
    avec('af5', { statut: 'acceptee', chantier_id: A, date_decision: '2026-12-10T09:00:00Z', decide_par: 'personne@exemple.test' }),
    avec('af6', { montant_ht: null, montant_tva: null, lignes_somme_ht: null }, { bons: [], lignes_lues: [null, null], montant_ht: null, montant_tva: null })];
}
// af2 : sa dernière ligne n'a pas de quantité lue (AF3b-2 : elle ne peut pas se partager).
// af2 : sa ligne 12 a une quantité lue à 0 (« Quantité négative ou nulle »).
export const LIGNES = { af1: lignesDe('af1', 13), af2: lignesDe('af2', 13).map((l) => (l.position === 13 ? { ...l, quantite: null } : l.position === 12 ? { ...l, quantite: 0 } : l)), af3: [], af4: lignesDe('af4', 13), af5: lignesDe('af5', 13), af6: lignesDe('af6', 2).map((l) => ({ ...l, montant_ht: null })) };
// L'agence de « Fournisseur A » (SIRET lu sur le modèle) : seulement avec l'option `agences` (sinon « Accepter » reste grisé, agence à choisir).
export const AGENCE = (siret) => ({ id: 'ag1', fournisseur_id: null, siret, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null });

/** Faux réseau posé AVANT le chargement. `options` : { vuesAbsentes, vuesEnPanne, endroits, reprises, agences, etatIa }. Pendant le test : `window.__faux.chantiersEnPanne`. */
export async function poserFauxReseau(page, options = {}) {
  if (options.comptes) await page.addInitScript(poserFauxComptes, options.comptes);
  if (options.categories) await page.addInitScript(poserFauxCategories, options.categories);
  await page.addInitScript(({ factures, chantiers, lignes, bons, vuesAbsentes, vuesEnPanne, endroits, reprises, agences, chantiersEnPanne, etatIa, reperes, propositions, propositionFacture, comptage, fiches, reglesIa, agencesPosees, agencesLues, liensIa, personnes, taches }) => {
    // Ce qui est posé survit à un rechargement de la page (comme dans la base).
    const garde = JSON.parse(sessionStorage.getItem('af3b-endroits') ?? 'null');
    const faux = { factures, chantiers, lignes, vuesAbsentes, vuesEnPanne, endroits: garde?.endroits ?? endroits ?? [], ordre: garde?.ordre ?? 100, agencePar: agencesPosees && typeof agencesPosees === 'object' ? agencesPosees : {}, reprises: reprises ?? {}, chantiersEnPanne };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const eq = (u, k) => { const v = u.searchParams.get(k); return v && v.startsWith('eq.') ? v.slice(3) : null; };
    // Ce qui est posé (le dernier de chaque endroit) et ce que chaque ligne reçoit : la petite règle du jeu d'essai (ligne, sinon bon, sinon facture posée par une personne, sinon cadre).
    const poses = (fid, question = 'ou') => faux.endroits.filter((e) => e.facture_id === fid && (e.question ?? 'ou') === question);
    // AF4 : « Quoi » : la catégorie de la ligne, sinon celle de son bon, sinon celle de toute la facture (même petite règle que « Où »). `utile` : faux si toutes les parts vont sur « Aucun chantier ».
    const quoiDe = (f, l, parts) => {
      const q = poses(f.id, 'quoi');
      const el = q.find((e) => e.niveau === 'ligne' && e.ligne_id === l.id && e.reponse !== 'comme_au_dessus');
      const eb = (f.extraction?.bons ?? []).length > 0 ? q.find((e) => e.niveau === 'bon' && e.bon_numero === bonDe(l.position) && e.reponse !== 'comme_au_dessus') : null;
      const ef = q.find((e) => e.niveau === 'facture' && e.reponse === 'categorie');
      const [src, vient] = el ? [el, 'ligne'] : eb ? [eb, 'bon'] : ef ? [ef, 'facture'] : [null, 'rien'];
      return { categorie: src?.categorie ?? null, categorie_vient_de: vient, categorie_utile: parts.some((x) => x.ou !== 'aucun') };
    };
    const bonDe = (pos) => bons.find((b) => pos >= b.premiere_ligne && pos <= b.derniere_ligne)?.numero ?? null;
    const valeurFacture = (f) => {
      const e = poses(f.id).find((x) => x.niveau === 'facture' && x.origine === 'personne');
      if (e) return { ou: e.reponse, chantier_id: e.chantier_id ?? null, vient: 'facture', ordre: e.ordre };
      return f.chantier_id ? { ou: 'chantier', chantier_id: f.chantier_id, vient: 'cadre_chantier', ordre: null } : { ou: 'a_choisir', chantier_id: null, vient: 'rien', ordre: null };
    };
    const lignesAffectees = (f) => {
      const vf = valeurFacture(f);
      const ls = faux.lignes[f.id] ?? [];
      const avecBons = (f.extraction?.bons ?? []).length > 0;
      const rangs = ls.flatMap((l) => {
        const el = poses(f.id).find((e) => e.niveau === 'ligne' && e.ligne_id === l.id && e.reponse !== 'comme_au_dessus');
        const eb = avecBons ? poses(f.id).find((e) => e.niveau === 'bon' && e.bon_numero === bonDe(l.position) && e.reponse !== 'comme_au_dessus') : null;
        const base = { facture_id: f.id, rangee: 'ligne', ligne_id: l.id, position: l.position, montant_ht: l.montant_ht, quantite: l.quantite, ou_ordre: null };
        if (el && el.reponse === 'partage') {
          // Partage : une rangée par part ; ne fait plus la quantité de la ligne : « à choisir », partage_a_revoir.
          const somme = el.parts.reduce((t, x) => t + Number(x.quantite), 0);
          if (!(l.quantite > 0) || Math.abs(somme - l.quantite) > 0.001) return [{ ...base, ou: 'a_choisir', chantier_id: null, part_quantite: l.quantite, part_montant_ht: l.montant_ht, ou_vient_de: 'ligne', partage_a_revoir: true }];
          let deja = 0;
          return el.parts.map((x, i) => {
            const m = l.montant_ht === null ? null : i === el.parts.length - 1 ? Math.round((l.montant_ht - deja) * 100) / 100 : Math.round(l.montant_ht * Number(x.quantite) / l.quantite * 100) / 100;
            if (m !== null) deja += m;
            return { ...base, ou: x.ou, chantier_id: x.chantier_id ?? null, part_quantite: Number(x.quantite), part_montant_ht: m, ou_vient_de: 'ligne', partage_a_revoir: false };
          });
        }
        const v = el ? { ou: el.reponse, chantier_id: el.chantier_id, vient: 'ligne' } : eb ? { ou: eb.reponse, chantier_id: eb.chantier_id, vient: 'bon' } : vf;
        return [{ ...base, ou: v.ou, chantier_id: v.chantier_id ?? null, part_quantite: l.quantite, part_montant_ht: l.montant_ht, ou_vient_de: v.vient, partage_a_revoir: false }];
      });
      const parLigne = new Map();
      for (const r of rangs) parLigne.set(r.ligne_id, [...(parLigne.get(r.ligne_id) ?? []), r]);
      for (const r of rangs) Object.assign(r, quoiDe(f, ls.find((l) => l.id === r.ligne_id), parLigne.get(r.ligne_id)));
      if (!ls.length) rangs.push({ facture_id: f.id, rangee: 'toute_la_facture', ligne_id: null, position: null, montant_ht: f.montant_ht, quantite: null, ou: vf.ou, chantier_id: vf.chantier_id, part_quantite: null, part_montant_ht: f.montant_ht, ou_vient_de: vf.vient, ou_ordre: null, partage_a_revoir: false,
        categorie: poses(f.id, 'quoi').find((e) => e.niveau === 'facture' && e.reponse === 'categorie')?.categorie ?? null, categorie_vient_de: poses(f.id, 'quoi').some((e) => e.niveau === 'facture' && e.reponse === 'categorie') ? 'facture' : 'rien', categorie_utile: vf.ou !== 'aucun' });
      return rangs;
    };
    // 177 et 178 : un choix sur un texte sans lien crée le lien (le même pour chaque bon qui porte ce texte) ; garder le choix du lien = une validation de plus ; un autre choix = la suite repart.
    const retenir = (fid, cas, endroit, choix) => {
      const l = liensIa?.[fid]?.find((x) => x.case_code === cas && x.endroit === endroit);
      if (!l || l.retenable === false) return;
      const memes = liensIa[fid].filter((x) => x.case_code === cas && x.texte_lu.toLowerCase() === l.texte_lu.toLowerCase());
      if (!l.lien_id) { for (const x of memes) Object.assign(x, { lien_id: `lien-${cas}-${endroit}`, choix_id: choix, mode_ia: 'manuel', validations_de_suite: 0 }); return; }
      const n = l.choix_id === choix ? (l.validations_de_suite ?? 0) + 1 : 0;
      for (const x of memes) x.validations_de_suite = n;
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      // 181 : les comptes, seulement avec l'option `comptes` (_faux-comptes.js) ; sinon les vues sont absentes (404).
      const rc = window.__fauxComptes?.(u, corps, faux.lignes);
      if (rc) return Array.isArray(rc.corps) ? liste(rc.corps) : rep(rc.corps, rc.statut);
      // 190 : la mémoire des catégories, seulement avec l'option `categories` (_faux-categories.js) ; sinon la vue est absente (404).
      const outils = { faux, lignesAffectees, poses, bonDe, valeurFacture };
      const rm = window.__fauxCategories?.(u, corps, outils);
      if (rm) return Array.isArray(rm.corps) ? liste(rm.corps) : rep(rm.corps, rm.statut);
      if (u.pathname === '/rest/v1/factures') {
        const id = eq(u, 'id');
        const select = u.searchParams.get('select') ?? '';
        const l = faux.factures.filter((f) => !id || f.id === id);
        if (select === 'id,extraction') return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        return liste(l.map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (u.pathname === '/rest/v1/chantiers') { if (faux.chantiersEnPanne) return rep({ message: 'panne' }, 500); const id = eq(u, 'id'); return liste(faux.chantiers.filter((c) => !id || c.id === id)); }
      if (u.pathname === '/rest/v1/lignes_facture') return liste(faux.lignes[eq(u, 'facture_id')] ?? []);
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(agences ?? []);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(fiches ?? []);
      // A10 : les portes du moteur de règles « étoile IA », seulement avec l'option `reglesIa` ({ mode, installe, fiabilite, reglerEchoue }) ; sinon la porte n'est pas branchée (404).
      if (u.pathname.startsWith('/action/regles_') && reglesIa) {
        const r = window.__faux.reglesIa ?? (window.__faux.reglesIa = { ...reglesIa });
        if (r.installe === false) return rep({ ok: true, installe: false, reglages: [] });
        if (u.pathname === '/action/regles_lire') return rep({ ok: true, installe: true, reglages: [{ case_code: 'chantier', mode: r.mode ?? 'manuel', par_defaut: !r.mode }, { case_code: 'agence', mode: r.modeAgence ?? 'manuel', par_defaut: !r.modeAgence }] });
        if (u.pathname === '/action/regles_cases_fiabilite') return rep({ ok: true, validees: 0, jugees: 0, validees_5: 0, jugees_5: 0, ...(r.fiabilite ?? {}) });
        if (u.pathname === '/action/regles_regler') {
          if (r.reglerEchoue) return rep({ code: 'echec', message: 'panne simulée' }, 500);
          const cle = corps.case_code === 'agence' ? 'modeAgence' : 'mode';
          if ((corps.mode_attendu ?? null) !== (r[cle] ?? 'manuel')) return rep({ code: 'a_change', message: 'Ce réglage vient de changer : recharge la page.' }, 409);
          r[cle] = corps.mode;
          return rep({ ok: true, mode: corps.mode });
        }
      }
      // « Créer un chantier » (fenêtre « Nouveau chantier »): la porte de la base, comme le ferait le serveur.
      if (u.pathname === '/action/creer_chantier' && init.method === 'POST') {
        if (faux.refusCreationChantier) return rep({ code: 'refus_essai', message: faux.refusCreationChantier }, 400);
        const id = '00000009-0000-4000-8000-00000000000c';
        faux.chantiers.push({ id, nom: corps.nom, client: corps.client ?? null, adresse: corps.adresse ?? null, statut: corps.statut ?? 'en_preparation', code: 'CH-9', archive: false });
        return rep({ ok: true, chantier_id: id });
      }
      if (u.pathname === '/rest/v1/v_reprise_reouverture') { const r = faux.reprises[eq(u, 'facture_id')]; return liste(r ? [r] : []); }
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/v_affectation_endroits' || u.pathname === '/rest/v1/v_affectation_lignes') {
        if (faux.vuesAbsentes) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        if (faux.vuesEnPanne) return rep({ message: 'panne' }, 500);
        const f = faux.factures.find((x) => x.id === eq(u, 'facture_id'));
        if (!f) return liste([]);
        return liste(u.pathname.endsWith('endroits') ? faux.endroits.filter((e) => e.facture_id === f.id).map((e) => ({ ...e, endroit_existe: e.endroit_existe ?? true })) : lignesAffectees(f));
      }
      // AF5a (136) : le chantier lu sur chaque bon, seulement avec l'option `propositions` ({ <facture> : [rangées] }) ; sinon la vue est absente (base sans 136 : 404).
      if (u.pathname === '/rest/v1/v_chantiers_lus_bons') {
        if (!propositions) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        return liste((propositions[eq(u, 'facture_id')] ?? []).map((x) => ({ facture_id: eq(u, 'facture_id'), source: null, raison: null, ...x })));
      }
      // 166 : le chantier lu en tête d'une facture sans bon, seulement avec l'option `propositionFacture` ({ <facture> : rangée }) ; sinon la vue est absente (base sans 166 : 404).
      if (u.pathname === '/rest/v1/v_chantiers_lus_factures') {
        if (!propositionFacture) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        const x = propositionFacture[eq(u, 'facture_id')];
        return liste(x ? [{ facture_id: eq(u, 'facture_id'), source: null, raison: null, ...x }] : []);
      }
      // 178 : les liens des textes lus et leur étoile, seulement avec l'option `liensIa` ({ <facture> : [rangées de v_liens_ia_facture] }) ; sinon la vue est absente (base sans 178 : 404).
      if (liensIa && u.pathname === '/rest/v1/v_liens_ia_facture') { const id = eq(u, 'facture_id'); return liste((liensIa[id] ?? []).filter((l) => l.case_code === eq(u, 'case_code')).map((l) => ({ facture_id: id, lien_id: null, choix_id: null, mode_ia: null, validations_de_suite: 0, retenable: true, ...l }))); }
      if (liensIa && u.pathname === '/action/regler_mode_choix_ia') {
        if (faux.refusEtoile) return rep(faux.refusEtoile, 409);
        const ls = Object.values(liensIa).flat().filter((l) => l.lien_id === corps.id);
        if (!ls.length || ls[0].mode_ia !== corps.mode_vu) return rep({ code: 'a_change', message: 'Ce réglage vient de changer : recharge la page.' }, 409);
        for (const l of ls) { l.mode_ia = corps.mode; if (corps.mode === 'manuel') l.validations_de_suite = 0; }
        return rep({ ok: true, lien_id: corps.id });
      }
      if (u.pathname === '/action/affecter_facture' && init.method === 'POST') {
        // A10 : `window.__faux.refuserBons` = numéros de bons dont le geste est refusé (« a changé »), pour l'échec partiel du bouton « Valider les propositions ».
        if ((faux.refuserBons ?? []).includes(corps.bon_numero)) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        // 24/12/2026 : `window.__faux.refusAffectation` = la phrase d'un refus de la porte, pour les deux questions (EC-E14).
        if (faux.refusAffectation) return rep({ code: 'a_change', message: faux.refusAffectation }, 409);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (f.statut === 'refusee') return rep({ code: 'facture_refusee', message: 'Cette facture est rejetée : son affectation ne se change plus.' }, 409);
        const question = corps.question ?? 'ou';
        if (question === 'quoi' && faux.refusQuoi) return rep({ code: 'a_change', message: faux.refusQuoi }, 409); // 190 : un refus sur une catégorie seulement
        const ici = poses(f.id, question).find((e) => e.niveau === corps.niveau && (e.bon_numero ?? null) === (corps.bon_numero ?? null) && (e.ligne_id ?? null) === (corps.ligne_id ?? null));
        if ((ici?.ordre ?? null) !== (corps.ordre_vu ?? null) || (question === 'ou' && corps.niveau === 'facture' && (f.chantier_id ?? null) !== (corps.chantier_id_vu ?? null))) {
          return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        }
        if (question === 'quoi') {
          // AF4 : « Comme au-dessus » sans choix propre : rien n'est écrit (comme la porte) ; sinon la réponse est rangée.
          const retenue = () => window.__fauxCategories?.apprendre(f, corps, outils);
          let ecrite = corps.reponse;
          // 190 : la même catégorie que celle d'au-dessus n'est pas une exception (comme la porte) : rien n'est écrit, ou « Comme au-dessus » si la ligne avait sa réponse.
          if (window.__fauxCategories && corps.niveau !== 'facture' && corps.reponse === 'categorie') {
            const q = poses(f.id, 'quoi');
            const bon = corps.niveau === 'ligne' ? q.find((x) => x.niveau === 'bon' && x.reponse === 'categorie' && x.bon_numero === bonDe(faux.lignes[f.id].find((l) => l.id === corps.ligne_id)?.position)) : null;
            const dessus = bon ?? q.find((x) => x.niveau === 'facture' && x.reponse === 'categorie');
            if (dessus?.categorie === corps.categorie) {
              if (!(ici && ici.reponse !== 'comme_au_dessus')) { retenue(); return rep({ ok: true, resultat: 'comme_au_dessus', ordre: ici?.ordre ?? null, reponse: 'comme_au_dessus' }); }
              ecrite = 'comme_au_dessus';
            }
          }
          if (corps.reponse === 'comme_au_dessus' && !(ici && ici.reponse !== 'comme_au_dessus')) retenue();
          if (corps.reponse === 'comme_au_dessus' && !(ici && ici.reponse !== 'comme_au_dessus')) return rep({ ok: true, resultat: 'comme_au_dessus', ordre: ici?.ordre ?? null, reponse: 'comme_au_dessus' });
          faux.ordre += 1;
          const e = { facture_id: f.id, question: 'quoi', niveau: corps.niveau, bon_numero: corps.bon_numero ?? null, ligne_id: corps.ligne_id ?? null, ligne_position: corps.ligne_position ?? null, ordre: faux.ordre,
            reponse: ecrite, chantier_id: null, categorie: ecrite === 'categorie' ? corps.categorie : null, parts: null, origine: 'personne', cree_par: 'personne@exemple.test' };
          faux.endroits = [...faux.endroits.filter((x) => x !== ici), e];
          sessionStorage.setItem('af3b-endroits', JSON.stringify({ endroits: faux.endroits, ordre: faux.ordre }));
          retenue();
          return rep({ ok: true, resultat: 'ecrit', ordre: faux.ordre, reponse: ecrite });
        }
        // « Même valeur qu'au-dessus = pas d'exception » (bon et ligne) : sans choix propre, rien n'est écrit ; avec un choix propre (un partage compris), on écrit « Comme au-dessus ».
        let ecrit = corps.reponse;
        if (corps.niveau !== 'facture' && !['comme_au_dessus', 'partage'].includes(corps.reponse)) {
          const vf = valeurFacture(f);
          const eb = corps.niveau === 'ligne' ? poses(f.id).find((e) => e.niveau === 'bon' && e.bon_numero === bonDe(faux.lignes[f.id].find((l) => l.id === corps.ligne_id)?.position) && e.reponse !== 'comme_au_dessus') : null;
          const dessus = eb ? { ou: eb.reponse, chantier_id: eb.chantier_id } : vf;
          const propre = ici && ici.reponse !== 'comme_au_dessus';
          if (dessus.ou === corps.reponse && (dessus.chantier_id ?? null) === (corps.chantier_id ?? null)) {
            if (!propre) return rep({ ok: true, resultat: 'comme_au_dessus', ordre: ici?.ordre ?? null, reponse: 'comme_au_dessus' });
            ecrit = 'comme_au_dessus';
          }
        }
        if (ecrit === 'chantier') retenir(f.id, 'chantier', corps.niveau === 'bon' ? `bon:${corps.bon_numero}` : corps.niveau, corps.chantier_id);
        faux.ordre += 1;
        const e = { facture_id: f.id, question: 'ou', niveau: corps.niveau, bon_numero: corps.bon_numero ?? null, ligne_id: corps.ligne_id ?? null, ligne_position: corps.ligne_position ?? null, ordre: faux.ordre,
          reponse: ecrit, chantier_id: ecrit === 'chantier' ? corps.chantier_id ?? null : null, parts: ecrit === 'partage' ? corps.parts : null, origine: 'personne', cree_par: 'personne@exemple.test' };
        faux.endroits = [...faux.endroits.filter((x) => x !== ici), e];
        // 167 : le chantier de la facture suit la réponse de toute la facture (vide pour Stock, Aucun chantier, « À choisir »).
        if (corps.niveau === 'facture') f.chantier_id = e.chantier_id;
        sessionStorage.setItem('af3b-endroits', JSON.stringify({ endroits: faux.endroits, ordre: faux.ordre }));
        return rep({ ok: true, resultat: 'ecrit', ordre: faux.ordre, reponse: ecrit });
      }
      // Spec 10, PR 10d (relecture Opus du 17/12, constat 2) : la vue de l'état calculé (104), seulement avec l'option `etatIa` (sinon absente : 404, le mot de repli).
      // Petite règle du jeu d'essai : une case « chantier » est décidée dès qu'une personne a posé un endroit sur la facture.
      if (u.pathname === '/rest/v1/factures_etat_ia') {
        if (!etatIa) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        const f = faux.factures.find((x) => x.id === eq(u, 'facture_id'));
        if (!f) return liste([]);
        return liste([{ facture_id: f.id, statut: f.statut, cases_attendues: 2, cases_decidees: poses(f.id).some((e) => e.origine === 'personne') ? 1 : 0, marquee_traitee: false }]);
      }
      // A4 « fiche sans Rouvrir » : la vue du comptage (145), seulement avec l'option `comptage` ({ <facture> : { comptee, comptee_le } } ou 'panne') ; sinon absente (404).
      if (u.pathname === '/rest/v1/v_factures_comptage') {
        if (!comptage) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        if (comptage === 'panne') return rep({ message: 'panne' }, 500);
        const c = comptage[eq(u, 'facture_id')];
        return liste(c ? [{ facture_id: eq(u, 'facture_id'), ...c }] : []);
      }
      // A4 : changer l'agence d'une facture qui compte (porte 143) : refusée si l'agence vue a changé, ou pour l'agence « ag-autre » (d'un autre fournisseur), comme la base.
      if (u.pathname === '/action/changer_agence' && init.method === 'POST') {
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if ((f.etablissement_id ?? null) !== (corps.ancienne_agence_id ?? null)) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        if (corps.agence_id === 'ag-autre') return rep({ code: 'agence_autre_fournisseur', message: 'Cette agence est celle d’un autre fournisseur.' }, 409);
        f.etablissement_id = corps.agence_id;
        return rep({ ok: true, ancienne_agence_id: corps.ancienne_agence_id, agence_id: corps.agence_id, fournisseur_change: false });
      }
      // 175 (liste de choix unique) : seulement avec l'option `agencesPosees` ; sinon la vue et la porte sont absentes (base sans 175 : 404, l'agence part avec la facture).
      // `window.__faux.refusAgence` = { code, message } : la porte refuse ; `faux.agencePar[<facture>]` : qui a posé l'agence (l'option peut être ce tableau : l'agence déjà posée au départ).
      // 177 : l'agence que la mémoire propose, seulement avec l'option `agencesLues` ({ <facture> : { texte_lu, agence_proposee_id, raison } }) ; sinon la vue est absente.
      if (agencesLues && u.pathname === '/rest/v1/v_agences_lues_factures') { const id = eq(u, 'facture_id'); return liste(agencesLues[id] ? [{ facture_id: id, ...agencesLues[id] }] : []); }
      if (agencesPosees && u.pathname === '/rest/v1/v_agences_posees') {
        const f = faux.factures.find((x) => x.id === eq(u, 'facture_id'));
        const par = faux.agencePar?.[f?.id];
        return liste(f?.etablissement_id && par ? [{ facture_id: f.id, etablissement_id: f.etablissement_id, pose_par: par, pose_le: '2026-12-23T10:00:00Z' }] : []);
      }
      if (agencesPosees && u.pathname === '/action/poser_agence') {
        if (faux.refusAgence) return rep(faux.refusAgence, 409);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if ((f.etablissement_id ?? null) !== (corps.agence_vue ?? null)) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        f.etablissement_id = corps.agence_id;
        retenir(f.id, 'agence', 'facture', corps.agence_id);
        faux.agencePar = { ...faux.agencePar, [f.id]: typeof agencesPosees === 'string' ? agencesPosees : 'personne@exemple.test' };
        return rep({ ok: true, agence_id: corps.agence_id, deja: false });
      }
      if (agencesPosees && u.pathname === '/action/retirer_agence') {
        if (faux.refusAgence) return rep(faux.refusAgence, 409);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (f.etablissement_id !== corps.agence_vue) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        f.etablissement_id = null;
        return rep({ ok: true, deja: false });
      }
      // Les repères du PDF (cadres jaunes), seulement avec l'option `reperes` ({ <facture> : [repères] }) ; sinon la table est absente, comme avant.
      if (u.pathname === '/rest/v1/factures_reperes' && reperes) return liste(reperes[eq(u, 'facture_id')] ?? []);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      // 220 : les personnes écrites sur les bons, seulement avec l'option `personnes` ({ lu: { <facture> : réponse }, apresDire, panne, refus }) ; sinon la porte ne connaît pas le geste (base sans 220).
      if (u.pathname === '/action/personnes_lues_facture') {
        if (!personnes) return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
        if (personnes.reserve) return rep({ code: 'personnes_reservees', message: 'Réservé.' }, 403);
        if (personnes.panne) return rep({ code: 'base_en_panne', message: 'panne' }, 500);
        const lu = (faux.personneDite ? personnes.apresDire : personnes.lu)?.[corps.facture_id];
        return rep({ ok: true, ...(lu ?? {}) });
      }
      if (personnes && u.pathname === '/action/dire_personne_lue') {
        if (personnes.refus) return rep({ code: 'a_change', message: personnes.refus }, 409);
        faux.personneDite = corps;
        return rep({ ok: true, lien_id: 'lien-personne' });
      }
      if (personnes && u.pathname === '/action/regler_mode_choix_ia') return rep({ ok: true, lien_id: corps.id });
      // 245 : la case « Tâche », seulement avec l'option `taches` ({ mode, liste, sansLien, posees, vueAbsente, refus }) ; sinon la base n'a pas la vue (aucune case).
      if (taches && u.pathname === '/rest/v1/rpc/rentabilite_mode') return rep(taches.mode ?? 'relie');
      if (taches && u.pathname === '/rest/v1/v_affectation_taches') {
        if (taches.vueAbsente) return rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
        faux.posees ??= JSON.parse(sessionStorage.getItem('f245-posees') ?? 'null') ?? taches.posees ?? [];
        return liste(faux.posees.filter((x) => x.facture_id === eq(u, 'facture_id')));
      }
      if (taches && u.pathname === '/rest/v1/v_taches_tiers') { const demandes = u.searchParams.get('chantier_id') ?? ''; return liste((taches.liste ?? []).filter((t) => demandes.includes(`"${t.chantier_id}"`))); }
      if (taches && u.pathname === '/rest/v1/v_chantiers_a_relier') return liste((taches.sansLien ?? []).map((id) => ({ cote: 'ici', chantier_id: id })));
      if (taches && u.pathname === '/action/affecter_tache') {
        if (taches.refus) return rep({ code: 'tache_autre_chantier', message: taches.refus }, 409);
        faux.posees ??= taches.posees ?? [];
        const meme = (x) => x.facture_id === corps.facture_id && x.niveau === corps.niveau && (x.bon_numero ?? null) === (corps.bon_numero ?? null) && (x.ligne_id ?? null) === (corps.ligne_id ?? null);
        const ici = faux.posees.find(meme);
        if ((ici?.ordre ?? null) !== (corps.ordre_vu ?? null)) return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        const rangee = lignesAffectees(f).find((r) => corps.niveau === 'ligne' ? r.ligne_id === corps.ligne_id : corps.niveau === 'bon' ? bonDe(r.position) === corps.bon_numero : true);
        const t = (taches.liste ?? []).find((x) => x.tache_ref === corps.tache_ref);
        faux.ordre += 1;
        const e = { facture_id: corps.facture_id, niveau: corps.niveau, bon_numero: corps.bon_numero ?? null, ligne_id: corps.ligne_id ?? null, ordre: faux.ordre, reponse: corps.reponse,
          tache_ref: corps.tache_ref ?? null, tache_nom: t?.nom ?? null, tache_chantier_id: corps.reponse === 'tache' ? (corps.niveau === 'facture' ? valeurFacture(f).chantier_id : rangee.chantier_id) : null, cree_par: 'personne@exemple.test' };
        faux.posees = [...faux.posees.filter((x) => !meme(x)), e];
        sessionStorage.setItem('f245-posees', JSON.stringify(faux.posees));
        return rep({ ok: true, resultat: 'ecrit', ordre: faux.ordre, reponse: corps.reponse });
      }
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai', ...(agencesPosees ? { email: 'personne@exemple.test' } : {}) } };
  }, { factures: factures(), chantiers: CHANTIERS, lignes: LIGNES, bons: BONS, vuesAbsentes: false, vuesEnPanne: false, agences: null, chantiersEnPanne: false, etatIa: false, reperes: null, propositions: null, propositionFacture: null, comptage: null, fiches: null, reglesIa: null, agencesPosees: false, agencesLues: null, liensIa: null, personnes: null, taches: null, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}

export async function ouvrirFiche(page, id, options) {
  await page.setViewportSize({ width: 1240, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE);
  await poserFauxReseau(page, options);
  if (options?.allume) await poserComptage(page);
  await connecter(page, undefined, { route: `achatsfactures/examiner/${id}` });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
export const ronds = (page) => page.locator('[data-role="etape-ronds"]');
export const etape = (page) => page.locator('[data-bloc="etape-chantiers"]');
export const caseFacture = (page) => etape(page).locator('[data-role="toute-la-facture"] [data-role="case-ou"]');
export const quoiFacture = (page) => etape(page).locator('[data-role="toute-la-facture"] [data-role="case-quoi"]');
export const quoiBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="case-quoi"]`);
export const caseBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="case-ou"]`);
export async function ouvrirEtape(page) {
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(etape(page)).toBeVisible();
}
export async function choisir(page, caseOu, texte) {
  await caseOu.click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  await menu.getByRole('option', { name: texte, exact: true }).click();
  await expect(page.locator('[data-role="case-ou"].en-cours, [data-role="case-quoi"].en-cours')).toHaveCount(0);
}
export const affectations = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/affecter_facture').map((a) => a.corps));
/**
 * 27/12/2026, UN seul tableau « Les lignes » : la ligne du PDF (`tr.etape-ligne`) et, sous elle, la rangée de ses cases (`tr[data-role="rang-etape"]`, même `data-etape-cle`). Une ligne qui suit son bon
 * (ou la facture) n'a PAS de rangée de cases : la ligne du bon, au-dessus, dit déjà où elle va (plus de texte « comme le bon : … » répété sur chaque ligne).
 */
export const ligneDuPdf = (page, ligneId) => etape(page).locator(`tr.etape-ligne[data-etape-cle="ligne:${ligneId}"]`);
export const casesDeLigne = (page, ligneId) => etape(page).locator(`tr[data-role="rang-etape"][data-etape-cle="ligne:${ligneId}"]`);
export const suitLeDessus = (page, ligneId) => expect(casesDeLigne(page, ligneId)).toHaveCount(0);
