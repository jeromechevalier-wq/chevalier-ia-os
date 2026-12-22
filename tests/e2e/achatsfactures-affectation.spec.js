// AF3b (16/12/2026) : l'étape « Chantiers » de la fiche d'une facture, Lot 1 (toute la facture et bon par bon) et Lot 2 (AF3b-2 : ligne par ligne, partage d'une ligne en
// quantités, bandeau « Partage retiré · Annuler »). Un test par critère (le nom commence par son numéro).
// Aucun réseau réel : la base et la porte sont un faux réseau posé par le crochet de test `window.__accesBase` (émulateurs seulement). Données inventées (dépôt public) :
// « Fournisseur A », « chantier A » à « chantier E », 100 € par ligne. Le faux réseau rend les deux vues à partir de ce qui est posé (petite règle du jeu d'essai seulement :
// la ligne, sinon son bon, sinon la facture, sinon le cadre ; un partage de ligne coupé au centime, la dernière part prend le reste), comme le ferait la vue
// v_affectation_lignes de la base.
// Captures dans tests/e2e/captures/achatsfactures-affectation/ (non commitées), 900 px de large, la barre latérale rognée.
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { test, expect, connecter, ecrireDocument, attendreCalme } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-affectation/', import.meta.url));
/** Capture de 900 px de large, à partir du bord gauche de la page (la barre latérale est rognée). */
async function capturer(page, nom, cible = null, bloc = 'start') {
  const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
  if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
  await attendreCalme(page, 300, 4000);
  if (cible) await cible.evaluate((el, b) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: b }); }, bloc);
  await attendreCalme(page, 200, 2000);
  await page.screenshot({ path: `${DOSSIER}${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
}
/** Un petit PDF d'une page (décalages calculés), comme celui de achatsfactures-examiner.spec.js. */
function pdfFictif() {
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
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = { adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } };

const CH = (i, nom, statut = 'en_cours') => ({ id: `0000000${i}-0000-4000-8000-00000000000c`, nom, client: null, adresse: null, statut, code: `CH-${i}`, archive: false });
const CHANTIERS = [CH(1, 'chantier A'), CH(2, 'chantier B'), CH(3, 'chantier C'), CH(4, 'chantier D'), CH(5, 'chantier E', 'termine')];
const [A, B] = CHANTIERS.map((c) => c.id);
const BONS = [['8812', 1, 3, '2026-12-02'], ['8813', 4, 5, '2026-12-03'], ['8817', 6, 7, '2026-12-05'], ['8820', 8, 9, '2026-12-08'], ['8824', 10, 12, '2026-12-10']]
  .map(([numero, premiere, derniere, date]) => ({ numero, premiere_ligne: premiere, derniere_ligne: derniere, date, type: 'BL' }));
const NOMS = ['Sac de mortier 25 kg', 'Treillis soudé', 'Parpaing 20', 'Isolant 100 mm', 'Bande adhésive', 'Vis 6×100 (boîte)', 'Chevilles 8 mm (boîte)', 'Location nacelle (jour)', 'Disque 125',
  'Plaque de plâtre BA13', 'Rail 48', 'Montant 48', 'Port'];
const lignesDe = (id, n) => Array.from({ length: n }, (_, i) => ({ id: `${id}-l${i + 1}`, facture_id: id, position: i + 1, reference_fournisseur: `R-${i + 1}`, designation: NOMS[i] ?? `Ligne ${i + 1}`,
  quantite: i === 12 ? 1 : 10, unite: i === 12 ? null : 'u', prix_unitaire_ht: i === 12 ? 100 : 10, remise_pct: 0, montant_ht: 100, taux_tva: 20 }));

/** Les factures du jeu d'essai : af1 (5 bons, 12 lignes + 1 hors bon), af2 (sans bon lisible), af3 (sans ligne), af4 (rejetée), af5 (acceptée, cadre « Chantier » = chantier A),
 * af6 (aucun montant lu : le rond « Chantiers » dit « – ⓘ »). */
function factures() {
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
const LIGNES = { af1: lignesDe('af1', 13), af2: lignesDe('af2', 13).map((l) => (l.position === 13 ? { ...l, quantite: null } : l.position === 12 ? { ...l, quantite: 0 } : l)), af3: [], af4: lignesDe('af4', 13), af5: lignesDe('af5', 13), af6: lignesDe('af6', 2).map((l) => ({ ...l, montant_ht: null })) };
// L'agence de « Fournisseur A » (SIRET lu sur le modèle) : seulement avec l'option `agences` (sinon « Accepter » reste grisé, agence à choisir).
const AGENCE = (siret) => ({ id: 'ag1', fournisseur_id: null, siret, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null });

/** Faux réseau posé AVANT le chargement. `options` : { vuesAbsentes, vuesEnPanne, endroits, reprises, agences, etatIa }. Pendant le test : `window.__faux.chantiersEnPanne`. */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; });
  await page.addInitScript(({ factures, chantiers, lignes, bons, vuesAbsentes, vuesEnPanne, endroits, reprises, agences, chantiersEnPanne, etatIa, reperes, propositions, comptage }) => {
    // Ce qui est posé survit à un rechargement de la page (comme dans la base).
    const garde = JSON.parse(sessionStorage.getItem('af3b-endroits') ?? 'null');
    const faux = { factures, chantiers, lignes, vuesAbsentes, vuesEnPanne, endroits: garde?.endroits ?? endroits ?? [], ordre: garde?.ordre ?? 100, reprises: reprises ?? {}, chantiersEnPanne };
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
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body ? JSON.parse(init.body) : null;
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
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
      if (u.pathname === '/rest/v1/fournisseurs') return liste([]);
      // « Créer un chantier » (fenêtre « Nouveau chantier ») et « Accepter » : la porte de la base, comme le ferait le serveur.
      if (u.pathname === '/action/creer_chantier' && init.method === 'POST') {
        const id = '00000009-0000-4000-8000-00000000000c';
        faux.chantiers.push({ id, nom: corps.nom, client: corps.client ?? null, adresse: corps.adresse ?? null, statut: corps.statut ?? 'en_preparation', code: 'CH-9', archive: false });
        return rep({ ok: true, chantier_id: id });
      }
      if (u.pathname === '/action/accepter_facture' && init.method === 'POST') {
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        Object.assign(f, { statut: 'acceptee', chantier_id: corps.chantier_id ?? null, etablissement_id: corps.etablissement_id, date_decision: '2026-12-16T10:00:00Z', decide_par: 'personne@exemple.test' });
        return rep({ ok: true });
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
      if (u.pathname === '/action/affecter_facture' && init.method === 'POST') {
        const f = faux.factures.find((x) => x.id === corps.facture_id);
        if (f.statut === 'refusee') return rep({ code: 'facture_refusee', message: 'Cette facture est rejetée : son affectation ne se change plus.' }, 409);
        const question = corps.question ?? 'ou';
        const ici = poses(f.id, question).find((e) => e.niveau === corps.niveau && (e.bon_numero ?? null) === (corps.bon_numero ?? null) && (e.ligne_id ?? null) === (corps.ligne_id ?? null));
        if ((ici?.ordre ?? null) !== (corps.ordre_vu ?? null) || (question === 'ou' && corps.niveau === 'facture' && (f.chantier_id ?? null) !== (corps.chantier_id_vu ?? null))) {
          return rep({ code: 'a_change', message: 'Cette facture vient de changer : recharge la page.' }, 409);
        }
        if (question === 'quoi') {
          // AF4 : « Comme au-dessus » sans choix propre : rien n'est écrit (comme la porte) ; sinon la réponse est rangée.
          if (corps.reponse === 'comme_au_dessus' && !(ici && ici.reponse !== 'comme_au_dessus')) return rep({ ok: true, resultat: 'comme_au_dessus', ordre: ici?.ordre ?? null, reponse: 'comme_au_dessus' });
          faux.ordre += 1;
          const e = { facture_id: f.id, question: 'quoi', niveau: corps.niveau, bon_numero: corps.bon_numero ?? null, ligne_id: corps.ligne_id ?? null, ligne_position: corps.ligne_position ?? null, ordre: faux.ordre,
            reponse: corps.reponse, chantier_id: null, categorie: corps.reponse === 'categorie' ? corps.categorie : null, parts: null, origine: 'personne' };
          faux.endroits = [...faux.endroits.filter((x) => x !== ici), e];
          sessionStorage.setItem('af3b-endroits', JSON.stringify({ endroits: faux.endroits, ordre: faux.ordre }));
          return rep({ ok: true, resultat: 'ecrit', ordre: faux.ordre, reponse: corps.reponse });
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
        faux.ordre += 1;
        const e = { facture_id: f.id, question: 'ou', niveau: corps.niveau, bon_numero: corps.bon_numero ?? null, ligne_id: corps.ligne_id ?? null, ligne_position: corps.ligne_position ?? null, ordre: faux.ordre,
          reponse: ecrit, chantier_id: ecrit === 'chantier' ? corps.chantier_id ?? null : null, parts: ecrit === 'partage' ? corps.parts : null, origine: 'personne' };
        faux.endroits = [...faux.endroits.filter((x) => x !== ici), e];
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
      // Les repères du PDF (cadres jaunes), seulement avec l'option `reperes` ({ <facture> : [repères] }) ; sinon la table est absente, comme avant.
      if (u.pathname === '/rest/v1/factures_reperes' && reperes) return liste(reperes[eq(u, 'facture_id')] ?? []);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: factures(), chantiers: CHANTIERS, lignes: LIGNES, bons: BONS, vuesAbsentes: false, vuesEnPanne: false, agences: null, chantiersEnPanne: false, etatIa: false, reperes: null, propositions: null, comptage: null, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}

async function ouvrirFiche(page, id, options) {
  await page.setViewportSize({ width: 1240, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE);
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: `achatsfactures/examiner/${id}` });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const ronds = (page) => page.locator('[data-role="etape-ronds"]');
const etape = (page) => page.locator('[data-bloc="etape-chantiers"]');
const caseFacture = (page) => etape(page).locator('[data-role="toute-la-facture"] [data-role="case-ou"]');
const caseBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="case-ou"]`);
async function ouvrirEtape(page) {
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(etape(page)).toBeVisible();
}
async function choisir(page, caseOu, texte) {
  await caseOu.click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  await menu.getByRole('option', { name: texte, exact: true }).click();
  await expect(page.locator('[data-role="case-ou"].en-cours')).toHaveCount(0);
}
const affectations = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/affecter_facture').map((a) => a.corps));
const grisDe = (page, ligneId) => etape(page).locator(`tr[data-etape-cle="ligne:${ligneId}"] .etape-ou`);

test('AF3b.1 quatre ronds sous l’en-tête ; « Chantiers » ouvre l’étape, un second clic rend le tableau des lignes d’aujourd’hui ; le PDF reste à côté', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-rond]')).toHaveCount(5); // A4 : « 1 · Contrôles » devant
  await expect(ronds(page).locator('[data-rond="bons"]')).toContainText('2 · Bons de livraison');
  await expect(ronds(page).locator('[data-rond="bons"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantiers 0 %');
  await expect(ronds(page).locator('[data-rond="categories"]')).toContainText('4 · Catégories 0 %');
  await expect(ronds(page).locator('[data-rond="comptes"]')).toContainText('Comptes plus tard');
  const avant = await page.locator('[data-bloc="lignes"] thead th').allTextContents(); // LF-d : titres en petites capitales par le CSS seulement (le texte du DOM ne change pas)
  await ouvrirEtape(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(etape(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] thead th')).toHaveText(avant);
  await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
});

// Le cadre du numéro de la facture (20/12/2026, migration 133). Décision du propriétaire du 22/12/2026 (9 h 40) : surligné PAR DÉFAUT à toutes les étapes tant que rien n'est choisi ;
// une rangée d'étape choisie le remplace (seul le choix est surligné). Test N7 de nouveau celui d'avant A9, avec ce dernier point en plus.
// Captures (900 px, barre latérale rognée) seulement si la variable CAPTURES_NUMERO donne un dossier (jamais écrites dans le dépôt).
test('N7 le cadre du numéro de la facture est affiché par défaut à TOUTES les étapes : tableau des lignes (bons de livraison), étape « Chantiers », étape « Catégories », et au retour ; une rangée choisie le remplace', async ({ page }) => {
  const NUMERO = { ligne_id: 'af1-l1', nature: 'facture', page: 1, x: '0.550000', y: '0.060000', largeur: '0.300000', hauteur: '0.035000' };
  await ouvrirFiche(page, 'af1', { reperes: { af1: [NUMERO] } });
  const cadres = page.locator('[data-role="colonne-pdf"] .pdf-repere');
  const photo = async (nom) => {
    const dossier = process.env.CAPTURES_NUMERO;
    if (!dossier) return;
    mkdirSync(dossier, { recursive: true });
    const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
    if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
    await attendreCalme(page, 300, 4000);
    await expect(cadres).toHaveCount(1);
    await page.screenshot({ path: `${dossier}/${nom}.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
  };
  // Le tableau des lignes, groupé par bon de livraison (aucune ligne choisie) : le numéro est déjà entouré.
  await expect(cadres).toHaveCount(1);
  await expect(cadres).toHaveAttribute('aria-label', 'Numéro de la facture');
  await expect(cadres).toHaveAttribute('data-role-repere', 'facture');
  await expect(page.locator('[data-role="repere-phrase"]')).toBeHidden();   // aucun message : rien n'est choisi
  await photo('1-etape-bons-de-livraison');
  // L'étape « Chantiers » : le tableau change, le cadre du numéro reste.
  await ouvrirEtape(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(cadres).toHaveCount(1);
  await expect(cadres).toHaveAttribute('aria-label', 'Numéro de la facture');
  await photo('2-etape-chantiers');
  // L'étape « Catégories », puis le retour au tableau des lignes : toujours là.
  await ronds(page).locator('[data-rond="categories"]').click();
  await expect(cadres).toHaveCount(1);
  await ronds(page).locator('[data-rond="categories"]').click();
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(1);
  await expect(cadres).toHaveCount(1);
  // Une rangée choisie à l'étape « Chantiers » : seul son cadre (ici aucun : la ligne n'en a pas), et plus celui du numéro.
  await ouvrirEtape(page);
  await etape(page).locator('tr.ligne-reperable').first().click();
  await expect(etape(page).locator('tr.ligne-reperable.repere-actif')).toHaveCount(1);
  await expect(cadres).toHaveCount(0);
});

test('AF3b.2 AF3b.3 le même tableau groupé par bon, 4 colonnes ; une case sur « Toute la facture » et sur chaque bon, les lignes en petit gris ; clair et sombre (AF3b.24)', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(etape(page).locator('thead th')).toHaveText(['Ligne', 'Qté', 'Total HT', 'Où']);
  const premier = etape(page).locator('tbody tr').first();
  await expect(premier).toContainText('Toute la facture');
  await expect(premier).toContainText('la réponse descend sur tous les bons et lignes ; ce qui est posé plus bas reste');
  await expect(etape(page).locator('tr[data-role="bon"]')).toHaveCount(5);
  await expect(etape(page).locator('tr[data-role="bon"]').first()).toContainText('BL n° 8812 · 02/12');
  await expect(etape(page).locator('tr[data-role="autres-lignes"]')).toHaveText('Autres lignes (sans bon)');
  // AF3b-2 (dessins -9a-, -9b-) : la ligne hors bon (« Autres lignes ») a toujours sa case ; les lignes des bons repliés n'en ont pas.
  await expect(etape(page).locator('[data-role="case-ou"]')).toHaveCount(7);
  await expect(etape(page).locator('tr.etape-ligne')).toHaveCount(13);
  await expect(etape(page).locator('tr.etape-ligne [data-role="case-ou"]')).toHaveCount(1);
  await expect(etape(page).locator('tr[data-etape-cle="ligne:af1-l13"] [data-role="case-ou"]')).toHaveCount(1);
  await expect(grisDe(page, 'af1-l1')).toHaveText('à choisir');
  await expect(caseFacture(page)).toHaveAttribute('data-style', 'afaire');
  await expect(caseFacture(page)).toContainText('À choisir');
  await capturer(page, 'AF3b-2-etape-depart', etape(page));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'AF3b-3-clair', etape(page));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF3b-3-sombre', etape(page));
});

test('B5 livraison sans numéro imprimé : l’étape « Chantiers » titre chaque bon « Livraison du jj/mm · Lieu : … », jamais le numéro fabriqué', async ({ page }) => {
  // Valeurs inventées : un fournisseur dont chaque rangée datée ouvre une livraison (type LIV, numéro fabriqué « jj/mm - LIEU »).
  const livraisons = BONS.map((b, k) => ({ ...b, type: 'LIV', numero: `${b.date.slice(8, 10)}/${b.date.slice(5, 7)} - LIEU ESSAI ${k + 1}`, chantier: `LIEU ESSAI ${k + 1}`, libelle_chantier: 'Lieu', commande: null }));
  await ouvrirFiche(page, 'af1', { factures: factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, regle_fournisseur: 'durance', bons: livraisons } } : f)) });
  await ouvrirEtape(page);
  await expect(etape(page).locator('tr[data-role="bon"]')).toHaveCount(5);
  await expect(etape(page).locator('tr[data-role="bon"]').first()).toContainText('Livraison du 02/12 · Lieu : LIEU ESSAI 1');
  await expect(etape(page).locator('tr[data-role="bon"]').first()).not.toContainText('BL n°');
  await capturer(page, 'B5-etape-chantiers-livraisons', etape(page));
});

test('AF3b.4 le menu d’une case : chercher, « ↺ Comme au-dessus », « Aucun chantier » en premier, « Stock », les chantiers ouverts ; « À choisir » et « Créer un chantier » sur toute la facture', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseBon(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-role="chercher-chantier"]')).toHaveAttribute('placeholder', 'Chercher un chantier');
  await expect(menu.getByRole('option')).toHaveText(['↺ Comme au-dessus : à choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E fermé']); // AF5a : un chantier fermé est listé à la fin, barré, non choisissable
  await expect(menu).not.toContainText('null'); // relecture Fable : `replaceChildren` écrivait « null » à la place des absents
  await expect(menu.locator('[data-role="creer-chantier"]')).toHaveCount(0);
  // Clavier : flèche bas depuis la recherche, puis entre les entrées ; flèche haut revient à la recherche.
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(menu.locator('[data-role="chercher-chantier"]')).toBeFocused();
  await capturer(page, 'AF3b-4-menu-bon', etape(page).locator('tr[data-bon="8812"]'));
  await menu.locator('[data-role="chercher-chantier"]').fill('b');
  await expect(menu.getByRole('option')).toHaveText(['chantier B']);
  await expect(menu).not.toContainText('null');
  await menu.locator('[data-role="chercher-chantier"]').fill('zzz');
  await expect(menu).toContainText('Aucun chantier trouvé.');
  await expect(menu).not.toContainText('null');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await caseFacture(page).click();
  await expect(page.locator('[data-role="menu-case"]').getByRole('option')).toHaveText(['À choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E fermé']);
  await expect(page.locator('[data-role="menu-case"] [data-role="creer-chantier"]')).toHaveText('+ Créer un chantier');
  await expect(page.locator('[data-role="menu-case"]')).not.toContainText('null');
  expect(await affectations(page)).toEqual([]); // ouvrir un menu n'écrit rien
});

test('AF3b.5 AF3b.8 un chantier sur « Toute la facture » : bons et lignes l’affichent « comme au-dessus » ; même affichage après rechargement ; légende des trois styles', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(ronds(page).locator('[data-role="legende"]')).toHaveText(/choisie ici · .*comme au-dessus · .*à faire/);
  await choisir(page, caseFacture(page), 'chantier A');
  expect(await affectations(page)).toEqual([{ facture_id: 'af1', question: 'ou', niveau: 'facture', reponse: 'chantier', ordre_vu: null, chantier_id: A, chantier_id_vu: null }]);
  await expect(caseFacture(page)).toHaveAttribute('data-style', 'ici');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'dessus');
  await expect(caseBon(page, '8812')).toContainText('↳ chantier A');
  // AF3b-2 : la ligne hors bon a sa case (dessins -9a-, -9b-), « comme au-dessus ».
  await expect(grisDe(page, 'af1-l13').locator('[data-role="case-ou"]')).toHaveAttribute('data-style', 'dessus');
  await expect(grisDe(page, 'af1-l13').locator('[data-role="case-ou"]')).toContainText('chantier A');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('100 % ✓');
  await page.reload();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await ouvrirEtape(page);
  await expect(caseBon(page, '8824')).toHaveAttribute('data-style', 'dessus');
  await expect(grisDe(page, 'af1-l2')).toHaveText('chantier A');
});

// A4 « fiche sans Rouvrir » (FS-4) : plus d'étiquette « À traiter » / « En cours » en tête ; l'état calculé est toujours relu après un geste (il sert ailleurs).
test('C8 FS-4 un geste de l’étape « Chantiers » relit l’état sans relire la page ; aucune étiquette d’état en tête', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { etatIa: true });
  const etiquette = page.locator('.page-examiner [data-role="statut"]');
  await expect(etiquette).toHaveCount(0);
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(etiquette).toHaveCount(0);
  // L'étape reste ouverte (pas de rechargement de la fiche) et l'état a bien été relu dans la vue.
  await expect(etape(page)).toBeVisible();
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures_etat_ia').length)).toBeGreaterThanOrEqual(2);
});

test('AF3b.6 AF3b.7 un autre chantier sur un bon : ses lignes le suivent, « 1 choix fait plus bas, gardé » le surligne ; changer la facture ne change pas ce bon ; la même valeur qu’au-dessus ne crée pas de choix', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await choisir(page, caseBon(page, '8813'), 'chantier B');
  await expect(grisDe(page, 'af1-l4')).toHaveText('chantier B');
  await expect(grisDe(page, 'af1-l1')).toHaveText('chantier A');
  const plusBas = etape(page).locator('[data-role="choix-plus-bas"]');
  await expect(plusBas).toHaveText('1 choix fait plus bas, gardé');
  await plusBas.click();
  await expect(etape(page).locator('tr[data-bon="8813"]')).toHaveClass(/etape-surligne/);
  await capturer(page, 'AF3b-6-choix-plus-bas', etape(page));
  await choisir(page, caseFacture(page), 'Stock');
  await expect(caseBon(page, '8813')).toContainText('chantier B');
  await expect(grisDe(page, 'af1-l1')).toHaveText('Stock');
  // AF3b.7 : la même valeur qu'au-dessus sur un bon : la porte rend « comme_au_dessus », la case reste « comme au-dessus ».
  await choisir(page, caseBon(page, '8812'), 'Stock');
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'dessus');
  expect(await page.evaluate(() => window.__faux.endroits.filter((e) => e.bon_numero === '8812').length)).toBe(0);
});

test('AF3b.9 AF3b.10 le rond « Chantiers » en pourcentage du montant (99 % au plus) ; « Reste : N lignes à choisir » défile jusqu’à la case qui porte la première et la surligne', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 13 lignes à choisir');
  await ouvrirEtape(page);
  await choisir(page, caseBon(page, '8812'), 'chantier B');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('23 %'); // 300 € sur 1 300 €
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 10 lignes à choisir');
  await page.evaluate(() => window.scrollTo(0, 0));
  await ronds(page).locator('[data-role="reste"]').click();
  // La première ligne à choisir (af1-l4) est dans le BL 8813 : c'est la rangée de ce bon (sa case) qui est surlignée, comme sur le dessin v2-2a.
  const bon = etape(page).locator('tr[data-bon="8813"]');
  await expect(bon).toHaveClass(/etape-surligne/);
  await expect(bon).toBeInViewport();
  await expect(etape(page).locator('tr[data-etape-cle="ligne:af1-l4"]')).not.toHaveClass(/etape-surligne/);
  await capturer(page, 'AF3b-10-reste-surligne', bon, 'center');
  for (const n of ['8813', '8817', '8820', '8824']) await choisir(page, caseBon(page, n), 'Aucun chantier');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('92 %'); // la ligne hors bon (100 €) reste à choisir
  // Elle n'a pas de bon : AF3b-2, sa case est visible (« Autres lignes ») : « Reste » surligne la ligne elle-même.
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(etape(page).locator('tr[data-etape-cle="ligne:af1-l13"]')).toHaveClass(/etape-surligne/);
  await choisir(page, caseFacture(page), 'Stock');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantiers 100 % ✓');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
});

// A4 « fiche sans Rouvrir » (brief §3.6, FS-10) : avec l'étape « Chantiers », le cadre « Chantier » du haut est retiré (la destination se lit à l'étape). Ce test garde
// la seconde moitié d'AF3b.11 : « Changer de chantier » reste tant que le chantier vient du cadre d'avant, et disparaît une fois posé à l'étape.
test('AF3b.11 FS-10 plus de cadre « Chantier » avec l’étape ; « Relier » et « Changer de chantier » seulement tant que la facture vient du cadre', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(page.locator('[data-cadre="chantier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="chantier-destination"]')).toHaveCount(0);
  await capturer(page, 'AF3b-11-sans-cadre-chantier', page.locator('[data-role="etape-ronds"]'));
  // Facture qui compte, chantier venu du cadre : « Changer de chantier » reste (sous « La facture ») ; posé à l'étape, il disparaît.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af5'; });
  await expect(page.locator('[data-action="changer-chantier"]')).toBeVisible();
  const ordre = await page.locator('[data-role="panneau-verifications"] > [data-bloc]').evaluateAll((l) => l.map((e) => e.dataset.bloc));
  expect(ordre.indexOf('champs')).toBeLessThan(ordre.indexOf('decision'));
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier B');
  expect((await affectations(page)).at(-1)).toMatchObject({ facture_id: 'af5', niveau: 'facture', chantier_id: B, chantier_id_vu: A });
  await expect(page.locator('[data-action="changer-chantier"]')).toHaveCount(0);
  await expect(page.locator('[data-action="relier"]')).toHaveCount(0);
  await expect(page.locator('[data-role="chantier-decide"]')).toHaveCount(0);
});

test('AF3b.12 cas vide : sans bon lisible, un seul groupe « Lignes de la facture » ; sans ligne, la phrase et « Toute la facture » seule', async ({ page }) => {
  await ouvrirFiche(page, 'af2');
  await ouvrirEtape(page);
  await expect(etape(page).locator('tr[data-role="lignes-facture"] th')).toHaveText('Lignes de la facture');
  await expect(etape(page).locator('[data-role="case-ou"]')).toHaveCount(1);
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 1 ligne à choisir');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-etat="lignes-vides"]')).toHaveText('Cette facture n\'a pas encore de lignes lues : l\'affectation se fait sur toute la facture.');
  await expect(etape(page).locator('tbody tr')).toHaveCount(1);
  await capturer(page, 'AF3b-12-cas-vide', etape(page));
});

test('AF3b.13 une facture rejetée : l’étape se lit, les cases sont grisées, la phrase est au-dessus du tableau', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-role="affectation-bloquee"]')).toHaveText('Cette facture est rejetée : son affectation ne se change plus.');
  for (const c of await etape(page).locator('[data-role="case-ou"]').all()) await expect(c).toBeDisabled();
  await capturer(page, 'AF3b-13-rejetee', etape(page));
});

test('AF3b.21 deux personnes sur la même facture : « Cette facture vient de changer : recharge la page. », rien n’est écrit, l’étape se relit', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  // Quelqu'un d'autre pose « Stock » sur toute la facture pendant que la page est ouverte.
  await page.evaluate(() => { window.__faux.endroits.push({ facture_id: 'af1', question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ordre: 500, reponse: 'stock', chantier_id: null, parts: null, origine: 'personne' }); });
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(etape(page).locator('[data-role="erreur-affectation"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(caseFacture(page)).toContainText('Stock'); // relue
  expect(await page.evaluate(() => window.__faux.endroits.length)).toBe(1);
});

test('AF3b.23 reprise : après une réouverture, « Avant la réouverture : chantier A · Reprendre » sous « Toute la facture » enregistre ce chantier', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { reprises: { af1: { facture_id: 'af1', chantier_id: CHANTIERS[0].id, etablissement_id: null } } });
  // A4 (brief §3.6) : le cadre « Chantier » du haut est retiré avec l'étape ; sa répétition de la reprise part avec lui (la reprise reste dans l'étape).
  const haut = page.locator('[data-role="reprise-chantier-haut"]');
  await expect(haut).toHaveCount(0);
  await ouvrirEtape(page);
  const reprise = etape(page).locator('[data-role="reprise-chantier"]');
  await expect(reprise).toHaveText('Avant la réouverture : chantier A · Reprendre');
  await capturer(page, 'AF3b-23-reprise', etape(page).locator('[data-role="toute-la-facture"]'));
  await reprise.locator('[data-action="reprendre-chantier"]').click();
  await expect(caseFacture(page)).toContainText('chantier A');
  await expect(reprise).toHaveCount(0);
  await expect(haut).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: A });
});

test('AF3b cas d’erreur et repli : lecture en panne (« Réessayer », le reste de la fiche s’affiche) ; base sans la migration 100 : la fiche d’avant, sans message', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { vuesEnPanne: true });
  await expect(ronds(page).locator('[data-etat="affectation-illisible"]')).toContainText('L\'affectation de cette facture n\'a pas pu être lue.');
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
  await capturer(page, 'AF3b-cas-erreur');
  await page.evaluate(() => { window.__faux.vuesEnPanne = false; });
  await ronds(page).locator('[data-action="relire-affectation"]').click();
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
  // Base sans 100 : aucun rond, le cadre « Chantier » d'avant (champ et phrase d'aide).
  await page.evaluate(() => { window.__faux.vuesAbsentes = true; location.hash = '#/achatsfactures/examiner/af2'; });
  await expect(page.locator('[data-cadre="chantier"] [data-role="champ-cadre"]')).toBeVisible();
  await expect(ronds(page)).toHaveCount(0);
});

test('AF3b.11b liste des chantiers illisible : le nom du chantier devient « – ⓘ » avec sa raison, jamais « Chantier inconnu »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [{ facture_id: 'af1', question: 'ou', niveau: 'facture', bon_numero: null, ligne_id: null, ordre: 3, reponse: 'chantier', chantier_id: A, parts: null, origine: 'personne' }], chantiersEnPanne: true });
  await ouvrirEtape(page);
  const manque = caseFacture(page).locator('[data-role="donnee-manquante"] [data-role="info"]');
  await expect(manque).toHaveAttribute('aria-label', /La liste des chantiers n'a pas pu être lue\./);
  await expect(etape(page)).not.toContainText('Chantier inconnu');
});

test('AF3b.2b menu de la facture sans ligne et du dernier bon : rien n’est rogné, la dernière entrée se voit', async ({ page }) => {
  await ouvrirFiche(page, 'af3');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.locator('[data-role="creer-chantier"]')).toBeInViewport({ ratio: 1 });
  await capturer(page, 'AF3b-2b-menu-sans-ligne', etape(page));
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af1'; });
  await ouvrirEtape(page);
  await caseBon(page, '8824').click();
  await expect(menu.getByRole('option').last()).toBeInViewport({ ratio: 1 });
  await capturer(page, 'AF3b-2b-menu-dernier-bon', etape(page).locator('tr[data-bon="8824"]'));
});

test('AF3b.9b sans montant lu : le « – ⓘ » est À CÔTÉ du rond (un clic donne la raison, il n’ouvre pas l’étape)', async ({ page }) => {
  await ouvrirFiche(page, 'af6');
  const bouton = ronds(page).locator('[data-rond="chantiers"]');
  await expect(bouton.locator('[data-role="info"]')).toHaveCount(0); // jamais un bouton dans un bouton
  // AF4 : le rond « Catégories » dit aussi « – ⓘ » (une fois par étape) ; ici, celui des chantiers.
  await expect(ronds(page).locator('.etape-rond-manque [data-role="info"]')).toHaveCount(2);
  const info = ronds(page).locator('.etape-rond-groupe').nth(1).locator('.etape-rond-manque [data-role="info"]'); // A4 : le premier groupe est « 1 · Contrôles »
  await expect(info).toHaveAttribute('aria-label', /Pas de montant lu sur cette facture/);
  await info.click();
  await expect(etape(page)).toHaveCount(0);
  await bouton.click();
  await expect(etape(page)).toBeVisible();
});

test('AF3b.4b « Créer un chantier » de bout en bout : la fenêtre crée le chantier, il est posé sur toute la facture', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await caseFacture(page).click();
  await page.locator('[data-role="menu-case"] [data-role="creer-chantier"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Nouveau chantier' })).toBeVisible();
  await fenetre.locator('[data-champ="nom"]').fill('chantier F');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(caseFacture(page)).toContainText('chantier F');
  const creation = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/creer_chantier').map((a) => a.corps.nom));
  expect(creation).toEqual(['chantier F']);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: '00000009-0000-4000-8000-00000000000c' });
});

test('AF3b.23b « Accepter » avec l’étape : la décision n’envoie plus de chantier ; après la décision, la destination reste celle de l’étape (plus de « Chantier : »)', async ({ page }) => {
  const siret = listeComplete().find((f) => f.id === 'a1').extraction?.fournisseur?.siret;
  await ouvrirFiche(page, 'af1', { agences: [AGENCE(String(siret ?? '').replace(/\D/g, ''))] });
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier B');
  await page.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  const corps = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/accepter_facture').map((a) => a.corps));
  expect(corps).toHaveLength(1);
  expect(corps[0].chantier_id ?? null).toBeNull();
  // A4 (FS-7) : plus de carte « Décision » ni de « Chantier : » ; la destination reste celle de l'étape.
  await expect(page.locator('[data-role="chantier-decide"]')).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'facture', reponse: 'chantier', chantier_id: B });
});

// ------------------------------------------------------------------ Lot 2 (AF3b-2) : ligne par ligne, partage d'une ligne en quantités, bandeau « Partage retiré · Annuler »
const caseLigne = (page, id) => etape(page).locator(`tr[data-etape-cle="ligne:${id}"] [data-role="case-ou"]`);
const detailler = (page, n) => etape(page).locator(`tr[data-bon="${n}"] [data-role="detailler"]`);
const posee = (o) => ({ facture_id: 'af1', question: 'ou', bon_numero: null, ligne_id: null, ligne_position: null, chantier_id: null, parts: null, origine: 'personne', ...o });
const PARTAGE_3_3_4 = [{ ou: 'chantier', chantier_id: '00000001-0000-4000-8000-00000000000c', quantite: 3 }, { ou: 'chantier', chantier_id: '00000002-0000-4000-8000-00000000000c', quantite: 3 }, { ou: 'stock', quantite: 4 }];

test('AF3b.14 « … » (Détailler par ligne) ouvre une case par ligne de CE bon ; il devient « Replier » ; replier ne perd rien', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(detailler(page, '8812')).toHaveText('…');
  await expect(detailler(page, '8812')).toHaveAttribute('title', 'Détailler par ligne');
  await expect(caseLigne(page, 'af1-l1')).toHaveCount(0);
  await detailler(page, '8812').click();
  for (const id of ['af1-l1', 'af1-l2', 'af1-l3']) await expect(caseLigne(page, id)).toHaveCount(1);
  await expect(caseLigne(page, 'af1-l4')).toHaveCount(0); // les autres bons restent repliés
  await expect(detailler(page, '8812')).toHaveText('Replier');
  await choisir(page, caseLigne(page, 'af1-l2'), 'chantier B');
  expect((await affectations(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'ou', niveau: 'ligne', reponse: 'chantier', ordre_vu: null, ligne_id: 'af1-l2', ligne_position: 2, chantier_id: B });
  await expect(caseLigne(page, 'af1-l2')).toHaveAttribute('data-style', 'ici');
  await expect(caseLigne(page, 'af1-l1')).toHaveAttribute('data-style', 'afaire');
  await capturer(page, 'AF3b-14-bon-detaille', etape(page).locator('tr[data-bon="8812"]'));
  await detailler(page, '8812').click();
  await expect(caseLigne(page, 'af1-l2')).toHaveCount(0);
  await expect(grisDe(page, 'af1-l2')).toHaveText('chantier B'); // replié : rien n'est perdu
  await expect(detailler(page, '8812')).toHaveText('…');
});

test('AF3b.15 un bon dont une ligne a son propre choix s’ouvre tout seul et dit « 1 ligne différente » ; replié, il le dit encore', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l8', ligne_position: 8, ordre: 3, reponse: 'chantier', chantier_id: A })] });
  await ouvrirEtape(page);
  const bon = etape(page).locator('tr[data-bon="8820"]');
  await expect(bon.locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  await expect(caseLigne(page, 'af1-l8')).toHaveCount(1); // ouvert tout seul
  await expect(detailler(page, '8820')).toHaveText('Replier');
  await expect(etape(page).locator('tr[data-bon="8817"] [data-role="lignes-differentes"]')).toHaveCount(0);
  await detailler(page, '8820').click();
  await expect(caseLigne(page, 'af1-l8')).toHaveCount(0);
  await expect(bon.locator('[data-role="lignes-differentes"]')).toContainText('1 ligne différente');
  await expect(grisDe(page, 'af1-l8')).toHaveText('chantier A');
  await capturer(page, 'AF3b-15-bon-replie-ligne-differente', bon);
});

test('AF3b.16 dernière entrée du menu d’une LIGNE : « Partager cette ligne en quantités… » (ou « Modifier le partage (N parts)… ») ; jamais sur un bon ni sur toute la facture ; sans quantité : grisée avec ⓘ', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l4', ligne_position: 4, ordre: 3, reponse: 'partage', parts: PARTAGE_3_3_4 })] });
  await ouvrirEtape(page);
  const menu = page.locator('[data-role="menu-case"]');
  await caseFacture(page).click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await caseBon(page, '8812').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await expect(menu.getByRole('option')).toHaveText(['↺ Comme au-dessus : à choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D', 'chantier E fermé']); // AF5a : un chantier fermé est listé à la fin, barré, non choisissable
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveText('Partager cette ligne en quantités…');
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeEnabled();
  await expect(menu).not.toContainText('null');
  await capturer(page, 'AF3b-16-menu-ligne', etape(page).locator('tr[data-etape-cle="ligne:af1-l1"]'));
  await page.keyboard.press('Escape');
  await caseLigne(page, 'af1-l4').click(); // déjà partagée (bon 8813 ouvert tout seul)
  await expect(menu.locator('[data-role="partager-ligne"]')).toHaveText('Modifier le partage (3 parts)…');
  await page.keyboard.press('Escape');
  // Une ligne sans quantité : l'entrée est grisée, le ⓘ dit pourquoi.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af2'; });
  await ouvrirEtape(page);
  await etape(page).locator('tr[data-role="lignes-facture"] [data-role="detailler"]').click();
  await caseLigne(page, 'af2-l13').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeDisabled();
  await expect(menu.locator('.etape-menu-partage [data-role="info"]')).toHaveAttribute('aria-label', /Pas de quantité : cette ligne ne peut pas se partager\./);
  await page.keyboard.press('Escape');
  // Une quantité lue à 0 : la raison est différente.
  await caseLigne(page, 'af2-l12').click();
  await expect(menu.locator('[data-role="partager-ligne"]')).toBeDisabled();
  await expect(menu.locator('.etape-menu-partage [data-role="info"]')).toHaveAttribute('aria-label', /Quantité négative ou nulle : cette ligne ne peut pas se partager\./);
  expect(await affectations(page)).toEqual([]);
});

test('AF3b.17 AF3b.18 la fenêtre de partage : 2 parts, la dernière suit le reste, 3 + 3 + 4, contrôles, ne se ferme que par ses boutons ; les parts s’affichent en retrait (30 €, 30 €, 40 €)', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await choisir(page, caseFacture(page), 'chantier A');
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog', { name: 'Partager « Sac de mortier 25 kg » en quantités' });
  await expect(fenetre).toBeVisible();
  const qte = fenetre.locator('[data-role="quantite-part"]');
  const ou = fenetre.locator('[data-role="destination-part"]');
  const valider = fenetre.locator('[data-action="valider-partage"]');
  await expect(qte).toHaveCount(2);
  await expect(qte.nth(0)).toHaveValue('5');
  await expect(qte.nth(1)).toHaveValue('5');
  await expect(ou.nth(0)).toHaveValue(`chantier:${A}`); // la destination actuelle de la ligne
  await expect(fenetre.locator('[data-role="le-reste"]').nth(1)).toHaveText('= le reste');
  await expect(valider).toBeDisabled(); // la 2e part n'a pas de destination
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Choisis où va chaque part.');
  // Le menu des parts : Aucun chantier, Stock, chantiers (pas de partage dans un partage).
  expect(await ou.nth(1).locator('option').allInnerTexts()).toEqual(['À choisir', 'Aucun chantier', 'Stock', 'chantier A', 'chantier B', 'chantier C', 'chantier D']);
  await qte.nth(0).fill('3');
  await expect(qte.nth(1)).toHaveValue('7');
  await fenetre.locator('[data-action="ajouter-part"]').click();
  await expect(qte).toHaveCount(3);
  await expect(qte.nth(1)).toHaveValue('3');
  await expect(qte.nth(2)).toHaveValue('4');
  await ou.nth(1).selectOption(`chantier:${B}`);
  await ou.nth(2).selectOption(`chantier:${B}`);
  await expect(valider).toBeDisabled();
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText(/Deux parts vont au même endroit/);
  await ou.nth(2).selectOption('stock');
  await expect(fenetre.locator('[data-role="total-partage"]')).toHaveText('Total : 10 sur 10 u ✓');
  await expect(valider).toBeEnabled();
  // Une part à 0, un total faux, une quantité à virgule.
  await qte.nth(2).fill('0');
  await expect(valider).toBeDisabled();
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Chaque part doit être plus grande que 0.');
  await qte.nth(2).fill('3,5');
  await expect(fenetre.locator('[data-role="total-partage"]')).toHaveText('Total : 9,5 sur 10 u');
  await expect(fenetre.locator('[data-role="raison-partage"]')).toHaveText('Il manque 0,5 u pour arriver à 10 u.');
  await qte.nth(2).fill('4');
  await expect(valider).toBeEnabled();
  // Ni Échap ni un clic à côté ne la ferment ; pas de croix.
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(fenetre).toBeVisible();
  await expect(fenetre.getByRole('button', { name: 'Fermer' })).toBeHidden();
  await capturer(page, 'AF3b-17-fenetre-partage');
  await valider.click();
  await expect(fenetre).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'ou', niveau: 'ligne', reponse: 'partage', ordre_vu: null, ligne_id: 'af1-l1', ligne_position: 1,
    parts: [{ ou: 'chantier', chantier_id: A, quantite: 3 }, { ou: 'chantier', chantier_id: B, quantite: 3 }, { ou: 'stock', quantite: 4 }] });
  // AF3b.18 : les parts en retrait, quantité, montant de la part (lu dans la vue), destination.
  const parts = etape(page).locator('tr[data-role="part-ligne"][data-ligne-id="af1-l1"]');
  await expect(parts).toHaveCount(3);
  await expect(parts.nth(0)).toContainText('↳ une part');
  await expect(parts.locator('td:nth-child(2)')).toHaveText(['3 u', '3 u', '4 u']);
  await expect(parts.locator('td:nth-child(3)')).toHaveText(['30,00 €', '30,00 €', '40,00 €']);
  await expect(parts.locator('td:nth-child(4)')).toHaveText(['chantier A', 'chantier B', 'Stock']);
  await expect(caseLigne(page, 'af1-l1')).toHaveText(/3 parts/);
  const retrait = await parts.nth(0).locator('.etape-part-ou').evaluate((el) => getComputedStyle(el).marginInlineStart);
  expect(retrait).toBe('28px');
  await capturer(page, 'AF3b-18-parts-en-retrait', etape(page).locator('tr[data-bon="8812"]'));
  // « Annuler » de la fenêtre ne change rien.
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  await expect(page.getByRole('dialog').locator('[data-role="quantite-part"]')).toHaveCount(3); // « Modifier » rouvre les parts posées
  const n = (await affectations(page)).length;
  await page.getByRole('dialog').locator('[data-action="annuler-partage-fenetre"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await affectations(page)).length).toBe(n);
});

test('AF3b.19 une seule valeur sur une ligne partagée retire le partage : bandeau « Partage retiré · Annuler » ; « Annuler » le remet ; il part au geste suivant et après 6 secondes', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 3, reponse: 'partage', parts: PARTAGE_3_3_4 })] });
  await ouvrirEtape(page);
  await expect(etape(page).locator('tr[data-role="part-ligne"]')).toHaveCount(3);
  await choisir(page, caseLigne(page, 'af1-l1'), 'Stock');
  const bandeau = page.locator('[data-role="bandeau-partage"]');
  await expect(bandeau).toContainText('Partage retiré · Ligne « Sac de mortier 25 kg »');
  await expect(etape(page).locator('tr[data-role="part-ligne"]')).toHaveCount(0);
  await expect(caseLigne(page, 'af1-l1')).toContainText('Stock');
  await capturer(page, 'AF3b-19-bandeau-annuler');
  await bandeau.locator('[data-action="annuler-retrait-partage"]').click();
  await expect(bandeau).toHaveCount(0);
  await expect(etape(page).locator('tr[data-role="part-ligne"]')).toHaveCount(3);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l1', reponse: 'partage', parts: PARTAGE_3_3_4 });
  // « ↺ Comme au-dessus » retire aussi le partage ; le geste suivant fait partir le bandeau (un seul niveau).
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="entree-comme_au_dessus"]').click();
  await expect(bandeau).toBeVisible();
  await choisir(page, caseBon(page, '8813'), 'chantier C');
  await expect(bandeau).toHaveCount(0);
  // Il part tout seul après 6 secondes.
  await choisir(page, caseLigne(page, 'af1-l1'), 'chantier D');
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-role="destination-part"]').nth(1).selectOption('stock');
  await fenetre.locator('[data-action="valider-partage"]').click();
  await choisir(page, caseLigne(page, 'af1-l1'), 'Aucun chantier');
  await expect(bandeau).toBeVisible();
  await page.waitForTimeout(4000);
  await expect(bandeau).toBeVisible(); // encore là après 4 secondes
  // Un menu ouvert avant l'échéance reste ouvert quand le bandeau part (pas de nouveau dessin).
  await caseBon(page, '8817').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  await expect(bandeau).toHaveCount(0, { timeout: 5000 });
  await expect(menu).toBeVisible();
});

test('AF3b.17c deux personnes : la ligne change pendant que la fenêtre de partage est ouverte ; elle reste ouverte avec la phrase de la porte, la saisie gardée ; le second clic enregistre', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  const fenetre = page.getByRole('dialog');
  const qte = fenetre.locator('[data-role="quantite-part"]');
  const ou = fenetre.locator('[data-role="destination-part"]');
  await qte.nth(0).fill('3');
  await fenetre.locator('[data-action="ajouter-part"]').click();
  await ou.nth(0).selectOption(`chantier:${A}`);
  await ou.nth(1).selectOption(`chantier:${B}`);
  await ou.nth(2).selectOption('stock');
  // Quelqu'un d'autre pose « Stock » sur cette ligne pendant que la fenêtre est ouverte.
  await page.evaluate(() => { window.__faux.endroits.push({ facture_id: 'af1', question: 'ou', niveau: 'ligne', bon_numero: null, ligne_id: 'af1-l1', ligne_position: 1, ordre: 500, reponse: 'stock', chantier_id: null, parts: null, origine: 'personne' }); });
  await fenetre.locator('[data-action="valider-partage"]').click();
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toHaveText('Cette facture vient de changer : recharge la page.');
  await expect(qte).toHaveCount(3);
  await expect(qte.nth(0)).toHaveValue('3');
  await expect(qte.nth(2)).toHaveValue('4');
  await expect(fenetre.locator('[data-action="annuler-partage-fenetre"]')).toBeEnabled();
  expect(await page.evaluate(() => window.__faux.endroits.filter((e) => e.ligne_id === 'af1-l1').map((e) => e.reponse))).toEqual(['stock']);
  // L'étape s'est relue : le second clic part avec le bon ordre et enregistre le partage.
  await fenetre.locator('[data-action="valider-partage"]').click();
  await expect(fenetre).toHaveCount(0);
  expect((await affectations(page)).at(-1)).toMatchObject({ niveau: 'ligne', ligne_id: 'af1-l1', reponse: 'partage', ordre_vu: 500 });
  await expect(etape(page).locator('tr[data-role="part-ligne"][data-ligne-id="af1-l1"]')).toHaveCount(3);
});

test('AF3b.20 un partage qui ne fait plus la quantité : « à choisir » avec « – ⓘ », compté dans « Reste »', async ({ page }) => {
  // 3 + 3 + 2 = 8 sur une ligne de 10 : la vue dit partage_a_revoir.
  const faux = PARTAGE_3_3_4.map((p, i) => (i === 2 ? { ...p, quantite: 2 } : p));
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'facture', ordre: 2, reponse: 'stock' }), posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 3, reponse: 'partage', parts: faux })] });
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 1 ligne à choisir');
  await ouvrirEtape(page);
  await expect(caseLigne(page, 'af1-l1')).toHaveAttribute('data-style', 'afaire');
  await expect(caseLigne(page, 'af1-l1')).toContainText('À choisir');
  const info = etape(page).locator('tr[data-etape-cle="ligne:af1-l1"] [data-role="donnee-manquante"] [data-role="info"]');
  await expect(info).toHaveAttribute('aria-label', /La quantité de cette ligne a changé : son partage est à refaire\./);
  await capturer(page, 'AF3b-20-partage-a-revoir', etape(page).locator('tr[data-bon="8812"]'));
  // Replié : le texte gris du Lot 1 (« à choisir » + « – ⓘ »).
  await detailler(page, '8812').click();
  await expect(grisDe(page, 'af1-l1')).toContainText('à choisir');
  await expect(grisDe(page, 'af1-l1').locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  // « Modifier le partage » rouvre les parts posées ; la dernière suit le reste (4).
  await detailler(page, '8812').click();
  await caseLigne(page, 'af1-l1').click();
  await expect(page.locator('[data-role="menu-case"] [data-role="partager-ligne"]')).toHaveText('Modifier le partage (3 parts)…');
  await page.locator('[data-role="menu-case"] [data-role="partager-ligne"]').click();
  await expect(page.getByRole('dialog').locator('[data-role="quantite-part"]').nth(2)).toHaveValue('4');
  await page.getByRole('dialog').locator('[data-action="annuler-partage-fenetre"]').click();
  // Retirer un partage déjà à refaire : le bandeau le dit, sans « Annuler » (on ne remet pas un partage faux).
  await choisir(page, caseLigne(page, 'af1-l1'), 'chantier A');
  const bandeau = page.locator('[data-role="bandeau-partage"]');
  await expect(bandeau).toContainText('Partage retiré');
  await expect(bandeau.locator('[data-action="annuler-retrait-partage"]')).toHaveCount(0);
});

// ------------------------------------------------------------ AF4 (18/12/2026) : l'étape « Catégories » (la question « Quoi ? »)
// Captures (non commitées) : C1 (Q1), C2a et C2b (Q2), C3 (Q3), C4a à C4c (Q4), C5a à C5d (Q5), dans tests/e2e/captures/achatsfactures-affectation/.
const categories = (page) => page.locator('[data-bloc="etape-categories"]');
const caseQuoi = (page, cle) => categories(page).locator(`[data-role="case-quoi"][data-cle="${cle}"]`);
const rond = (page, nom) => ronds(page).locator(`[data-rond="${nom}"]`);
async function ouvrirCategories(page) {
  await rond(page, 'categories').click();
  await expect(categories(page)).toBeVisible();
}
async function choisirQuoi(page, laCase, texte) {
  await laCase.click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  await menu.getByRole('option', { name: texte }).click();
  await expect(page.locator('[data-role="case-quoi"].en-cours')).toHaveCount(0);
}
const posees = (page) => affectations(page);
const quoiPose = (o) => posee({ question: 'quoi', chantier_id: null, ...o });
/** Le jeu de Q1 : la dernière ligne (« Port ») va sur « Aucun chantier » ; la ligne 8 est partagée entre un chantier et « Aucun chantier » ; la ligne 1 est sur un chantier. */
const DEPART_Q1 = [posee({ niveau: 'ligne', ligne_id: 'af1-l13', ligne_position: 13, ordre: 4, reponse: 'aucun' }), posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 5, reponse: 'chantier', chantier_id: A }),
  posee({ niveau: 'ligne', ligne_id: 'af1-l8', ligne_position: 8, ordre: 6, reponse: 'partage', parts: [{ ou: 'chantier', chantier_id: B, quantite: 5 }, { ou: 'aucun', quantite: 5 }] })];

test('AF4.2 AF4.3 AF4.10 Q1 : un clic sur « Catégories » remplace le tableau ; ni ✨, ni coche, ni « Valider » ; une case « À choisir » partout ; « Où : … » en petit gris ; « – ⓘ » sur la ligne « Aucun chantier » ; « Reste » défile', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: DEPART_Q1 });
  await expect(rond(page, 'categories')).toContainText('4 · Catégories 7 %'); // 100 € sur 1 300 € sont faits (« Aucun chantier » n'a pas de catégorie à choisir), arrondis en dessous : 7 %
  await expect(rond(page, 'categories').locator('b')).toHaveText(/%/);
  await expect(rond(page, 'categories')).toBeEnabled();
  await ouvrirCategories(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(etape(page)).toHaveCount(0);
  await expect(rond(page, 'categories')).toHaveAttribute('aria-pressed', 'true');
  await expect(rond(page, 'chantiers')).toHaveAttribute('aria-pressed', 'false');
  await expect(categories(page).locator('thead th')).toHaveText(['Ligne', 'Qté', 'Total HT', 'Quoi']);
  await expect(categories(page).locator('tr[data-role="toute-la-facture"]')).toContainText('la réponse descend sur les lignes');
  // Une case « À choisir » sur toute la facture, sur chaque bon (5) et sur chaque ligne (12 : « Port » n'en a pas).
  await expect(categories(page).locator('[data-role="case-quoi"]')).toHaveCount(1 + 5 + 12);
  for (const c of await categories(page).locator('[data-role="case-quoi"]').all()) { await expect(c).toHaveAttribute('data-style', 'afaire'); await expect(c).toContainText('À choisir'); }
  const corpsEtape = await categories(page).innerText();
  expect(corpsEtape).not.toMatch(/✨|✓ Valider|Valider les propositions/);
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l1"] [data-role="ou-ligne"]')).toHaveText('Où : chantier A');
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l2"] [data-role="ou-ligne"]')).toHaveText('Où : à choisir');
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l13"] [data-role="ou-ligne"]')).toHaveText('Où : Aucun chantier');
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l8"] [data-role="ou-ligne"]')).toHaveText('Où : 5 u chantier B · 5 u Aucun chantier');
  // La ligne « Aucun chantier » : « – ⓘ », aucune case (Q3).
  const port = categories(page).locator('tr[data-etape-cle="ligne:af1-l13"]');
  await expect(port.locator('[data-role="case-quoi"]')).toHaveCount(0);
  await expect(port.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  // Une ligne dont une part va sur un chantier garde sa case, unique.
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l8"] [data-role="case-quoi"]')).toHaveCount(1);
  // Capture C1 (Q1), avant le clic sur « Reste » : les ronds en haut de l'image, clair puis sombre.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, 'AF4-C1-depart', ronds(page), 'start');
  await capturer(page, 'AF4-C1b-depart-tableau', categories(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4-C1-depart-sombre', ronds(page), 'start');
  await capturer(page, 'AF4-C1b-depart-tableau-sombre', categories(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  // « Reste : 12 lignes à choisir » (12 lignes sans catégorie ; « Port » n'en a pas besoin) défile jusqu'à la première ligne concernée et la surligne.
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 12 lignes à choisir');
  await page.evaluate(() => window.scrollTo(0, 0));
  await ronds(page).locator('[data-role="reste"]').click();
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l1"]')).toHaveClass(/etape-surligne/);
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l1"]')).toBeInViewport();
  await expect(categories(page)).toBeVisible(); // « Reste » ne change pas d'étape
  // Le « – ⓘ » du « Port » dit pourquoi, mot pour mot (Q3), sans nom d'outil.
  await port.evaluate((el) => { el.style.scrollMarginTop = '300px'; el.scrollIntoView({ block: 'end' }); });
  await port.locator('[data-role="info"]').hover();
  await expect(port.locator('[data-role="bulle-info"]')).toHaveText('Sans catégorie : cette ligne va sur « Aucun chantier ». Elle n\'a pas de catégorie à choisir.');
  await capturer(page, 'AF4-C3-sans-categorie', null);
  // Un second clic sur le rond remet le tableau « Les lignes » d'aujourd'hui (AF4.14).
  await rond(page, 'categories').click();
  await expect(categories(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
});

test('AF4.4 AF4.5 AF4.6 Q2 : le menu d’une case (« Comme au-dessus » puis les huit mots, rien d’autre) ; écrire par `affecter_facture` ; « ↳ Matériaux » descend sur les lignes sans choix propre', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirCategories(page);
  // Menu d'une ligne : « ↺ Comme au-dessus : à choisir », les huit mots dans l'ordre, ni recherche ni partage ni « Aucun chantier ».
  await caseQuoi(page, 'ligne:af1-l1').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu.getByRole('option')).toHaveText(['↺ Comme au-dessus : à choisir', 'Matériaux', 'Fournitures', 'Outils', 'Équipements', 'Engins', 'Locations', 'Sous-traitants', 'Autres']);
  await expect(menu.locator('input')).toHaveCount(0);
  await expect(menu).not.toContainText('Partager');
  await expect(menu).not.toContainText('Aucun chantier');
  await expect(menu.locator('.etape-radio')).toHaveCount(8);
  await capturer(page, 'AF4-C2a-menu-ligne', caseQuoi(page, 'ligne:af1-l1'), 'start');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // Un clic ailleurs ferme aussi.
  await caseQuoi(page, 'ligne:af1-l1').click();
  await expect(menu).toBeVisible();
  await categories(page).locator('h2').click();
  await expect(menu).toHaveCount(0);
  // Toute la facture : les huit mots seuls.
  await caseQuoi(page, 'facture').click();
  await expect(menu.getByRole('option')).toHaveText(['Matériaux', 'Fournitures', 'Outils', 'Équipements', 'Engins', 'Locations', 'Sous-traitants', 'Autres']);
  await capturer(page, 'AF4-C2b-menu-facture', caseQuoi(page, 'facture'), 'start');
  await menu.getByRole('option', { name: 'Matériaux' }).click();
  await expect(page.locator('[data-role="case-quoi"].en-cours')).toHaveCount(0);
  expect((await posees(page)).at(-1)).toEqual({ facture_id: 'af1', question: 'quoi', niveau: 'facture', reponse: 'categorie', ordre_vu: null, categorie: 'materiaux' });
  // Les bons et les lignes sans choix propre l'affichent « ↳ Matériaux » (pointillé gris).
  await expect(caseQuoi(page, 'facture')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'bon:8812')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'bon:8812')).toContainText('↳ Matériaux');
  await expect(caseQuoi(page, 'ligne:af1-l1')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'ligne:af1-l1')).toContainText('↳ Matériaux');
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveAttribute('data-etat', 'retour'); // catégories finies, chantiers pas finis (Q5, état 3)
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toContainText('Catégories 100 % ✓');
  await expect(ronds(page).locator('[data-role="retour"]')).toHaveText("← Reste l'étape Chantiers");
  await capturer(page, 'AF4-C5c-retour', ronds(page), 'start');
  await expect(rond(page, 'categories')).toContainText('4 · Catégories 100 % ✓');
  // Un bon : son choix propre (niveau « bon », son numéro) ; ses lignes le suivent.
  await choisirQuoi(page, caseQuoi(page, 'bon:8812'), 'Engins');
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'bon', bon_numero: '8812', reponse: 'categorie', categorie: 'engins', ordre_vu: null });
  await expect(caseQuoi(page, 'bon:8812')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('↳ Engins');
  await expect(caseQuoi(page, 'bon:8813')).toContainText('↳ Matériaux');
  // Une ligne : son propre choix (niveau « ligne », identifiant et position), `ordre_vu` vide ; « Comme au-dessus » la remet sous le bon.
  await choisirQuoi(page, caseQuoi(page, 'ligne:af1-l2'), 'Locations');
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'ligne', ligne_id: 'af1-l2', ligne_position: 2, reponse: 'categorie', categorie: 'locations', ordre_vu: null });
  await expect(caseQuoi(page, 'ligne:af1-l2')).toHaveAttribute('data-style', 'ici');
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('Locations');
  await caseQuoi(page, 'ligne:af1-l2').click();
  await expect(menu.getByRole('option').first()).toHaveText('↺ Comme au-dessus : Engins');
  await expect(menu.getByRole('option', { name: 'Locations' }).locator('.etape-radio')).toHaveClass(/coche/);
  await menu.getByRole('option').first().click();
  await expect(page.locator('[data-role="case-quoi"].en-cours')).toHaveCount(0);
  expect((await posees(page)).at(-1)).toMatchObject({ question: 'quoi', niveau: 'ligne', ligne_id: 'af1-l2', reponse: 'comme_au_dessus', ordre_vu: expect.any(Number) });
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('↳ Engins');
  // Même après un rechargement de la page, les catégories sont celles de la vue.
  await page.reload();
  await expect(rond(page, 'categories')).toBeVisible();
  await ouvrirCategories(page);
  await expect(caseQuoi(page, 'ligne:af1-l2')).toContainText('↳ Engins');
  await expect(caseQuoi(page, 'bon:8813')).toContainText('↳ Matériaux');
});

test('AF4.7 AF4.8 Q4 : une ligne « Aucun chantier » compte comme faite ; une ligne au chantier « à choisir » garde sa case active et compte « à choisir » tant qu’elle n’a pas de catégorie', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l13', ligne_position: 13, ordre: 4, reponse: 'aucun' })] });
  await ouvrirCategories(page);
  // Exemple 2 : les quatre premiers bons ont une catégorie ; le dernier bon (3 lignes, chantier encore « à choisir ») n'en a pas ; « Port » (« – ⓘ ») ne compte pas.
  for (const n of ['8812', '8813', '8817', '8820']) await choisirQuoi(page, caseQuoi(page, `bon:${n}`), 'Matériaux');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 3 lignes à choisir');
  await expect(rond(page, 'categories')).toContainText('4 · Catégories 76 %'); // 1 000 € sur 1 300 € (les 9 premières lignes et « Port »)
  await expect(caseQuoi(page, 'ligne:af1-l10')).toBeEnabled();
  await expect(caseQuoi(page, 'ligne:af1-l10')).toHaveAttribute('data-style', 'afaire');
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l10"] [data-role="ou-ligne"]')).toHaveText('Où : à choisir');
  await capturer(page, 'AF4-C4b-reste-1', categories(page).locator('tr[data-etape-cle="ligne:af1-l10"]'), 'center');
  // Exemple 1 et 3 : une catégorie sur toute la facture : plus rien à choisir, le rond dit « 100 % ✓ » ; « Port » (« – ⓘ ») reste sans case.
  await choisirQuoi(page, caseQuoi(page, 'facture'), 'Matériaux');
  await expect(caseQuoi(page, 'ligne:af1-l10')).toHaveAttribute('data-style', 'dessus');
  await expect(caseQuoi(page, 'ligne:af1-l10')).toContainText('↳ Matériaux');
  await expect(rond(page, 'categories')).toContainText('4 · Catégories 100 % ✓');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l13"] [data-role="case-quoi"]')).toHaveCount(0);
  await expect(categories(page).locator('tr[data-etape-cle="ligne:af1-l13"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(categories(page).locator('tr[data-etape-cle^="ligne:"]')).toHaveCount(13); // aucune ligne ne disparaît
  await capturer(page, 'AF4-C4a-cent-pour-cent', ronds(page), 'start');
});

test('AF4.9 AF4.14 Q5 : les quatre états sous les ronds ; « Suite » et « Retour » passent d’une étape à l’autre ; les bons de livraison ne comptent pas', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(rond(page, 'bons')).toContainText('2 · Bons de livraison'); // rond sans pourcentage : il ne compte pas
  // État 1 : on commence (étape Chantiers ouverte, rien de fait) : « Reste ».
  await ouvrirEtape(page);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 13 lignes à choisir');
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveCount(0);
  await capturer(page, 'AF4-C5a-reste', ronds(page), 'start');
  // État 2 : chantiers finis, catégories pas finies : « Chantiers 100 % ✓ » et « Suite : Catégories → ».
  await choisir(page, caseFacture(page), 'chantier A');
  await expect(rond(page, 'chantiers')).toContainText('100 % ✓');
  const etat = ronds(page).locator('[data-role="etat-sous-ronds"]');
  await expect(etat).toHaveAttribute('data-etat', 'suite');
  await expect(etat.locator('.etape-fini')).toHaveText('Chantiers 100 % ✓');
  await expect(etat.locator('button')).toHaveText('Suite : Catégories →');
  await capturer(page, 'AF4-C5b-suite', ronds(page), 'start');
  await etat.locator('button').click();
  await expect(categories(page)).toBeVisible();
  await expect(etape(page)).toHaveCount(0);
  // Étape Catégories ouverte, pas finie : son « Reste » (même si l'autre étape est finie).
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 13 lignes à choisir');
  await expect(ronds(page).locator('[data-role="etat-sous-ronds"]')).toHaveCount(0);
  // État 4 : tout est affecté, sans bouton.
  await choisirQuoi(page, caseQuoi(page, 'facture'), 'Outils');
  const tout = ronds(page).locator('[data-role="etat-sous-ronds"]');
  await expect(tout).toHaveAttribute('data-etat', 'tout');
  await expect(tout).toHaveText('Tout est affecté ✓');
  await expect(tout.locator('button')).toHaveCount(0);
  await capturer(page, 'AF4-C5d-tout', ronds(page), 'start');
  // Ouvrir l'étape Chantiers puis l'étape Catégories puis tout refermer remet le tableau « Les lignes » tel quel.
  await rond(page, 'chantiers').click();
  await expect(etape(page)).toBeVisible();
  await expect(categories(page)).toHaveCount(0);
  await rond(page, 'categories').click();
  await expect(categories(page)).toBeVisible();
  await expect(etape(page)).toHaveCount(0);
  await rond(page, 'categories').click();
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible();
});

test('AF4.11 AF4.12 facture rejetée : cases « Quoi » grisées, aucune écriture ; sans ligne : « Toute la facture » seule ; sans montant : « – ⓘ » sur le rond, « Reste » juste', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await ouvrirCategories(page);
  await expect(categories(page).locator('[data-role="affectation-bloquee"]')).toContainText('Cette facture est rejetée : son affectation ne se change plus.');
  const cases = categories(page).locator('[data-role="case-quoi"]');
  await expect(cases).toHaveCount(1 + 5 + 13);
  for (const c of await cases.all()) await expect(c).toBeDisabled();
  expect(await posees(page)).toEqual([]);
  // Sans ligne lue : la phrase de l'étape, « Toute la facture » active.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await ouvrirCategories(page);
  await expect(categories(page).locator('[data-etat="lignes-vides"]')).toContainText('Cette facture n\'a pas encore de lignes lues');
  await expect(categories(page).locator('[data-role="case-quoi"]')).toHaveCount(1);
  await expect(caseQuoi(page, 'facture')).toBeEnabled();
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 1 ligne à choisir');
  await choisirQuoi(page, caseQuoi(page, 'facture'), 'Autres');
  // AF4c (18/12/2026) : sans ligne lue, le rond « Catégories » dit « – ⓘ » (plus « 100 % ✓ ») ; le « Reste » tombe à zéro.
  await expect(rond(page, 'categories')).not.toContainText('%');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveCount(0);
  // Aucun montant lu : « – ⓘ » À CÔTÉ du rond (un clic donne la raison, il n'ouvre pas l'étape) ; le nombre de lignes reste juste.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af6'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await expect(rond(page, 'categories')).not.toContainText('%');
  await expect(ronds(page).locator('.etape-rond-groupe').nth(2).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await ouvrirCategories(page);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 2 lignes à choisir');
});

test('AF4c.1 à 7 : sans ligne lue, le rond « Catégories » dit « – ⓘ » (jamais « 0 % »), avec ou sans montant d\u2019en-tête ; avec des lignes, le pourcentage est inchangé ; le rond reste un bouton ; facture rejetée aussi ; clair et sombre', async ({ page }) => {
  const bulle = 'Aucune ligne lue : il n\'y a pas encore de catégorie à choisir.';
  const groupe = () => ronds(page).locator('.etape-rond-groupe').nth(2); // « 4 · Catégories » (A4 : « 1 · Contrôles », puis « 3 · Chantiers »)
  // AF4c.1 : sans ligne lue, avec le montant d'en-tête.
  await ouvrirFiche(page, 'af3');
  await expect(rond(page, 'categories')).toBeVisible();
  await expect(rond(page, 'categories')).not.toContainText('%');
  await expect(rond(page, 'categories')).toContainText('4 · Catégories');
  await expect(groupe().locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(rond(page, 'chantiers')).toContainText('3 · Chantiers 0 %'); // le rond « Chantiers » ne change pas (écart voulu : la décision ne portait que sur « Catégories »)
  // AF4c.3 : le clic sur le ⓘ ouvre la bulle, mot pour mot ; AF4c.6 : le rond reste un bouton qui ouvre l'étape, « Toute la facture » garde sa case.
  const info = groupe().locator('[data-role="info"]');
  await expect(info).toHaveAttribute('aria-label', new RegExp(bulle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await info.click();
  await expect(groupe().locator('[data-role="bulle-info"]')).toHaveText(bulle);
  await capturer(page, 'AF4c-1-sans-ligne-avec-montant-clair', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4c-1-sans-ligne-avec-montant-sombre', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await expect(rond(page, 'categories')).toBeEnabled();
  await ouvrirCategories(page);
  await expect(categories(page).locator('[data-role="case-quoi"]')).toHaveCount(1);
  await expect(caseQuoi(page, 'facture')).toBeEnabled();
  // AF4c.2 : sans ligne ET sans montant d'en-tête : la même bulle « Aucune ligne lue », jamais « Pas de montant lu ».
  await page.evaluate(() => { for (const f of window.__faux.factures) if (f.id === 'af3') { f.montant_ht = null; f.montant_tva = null; f.montant_ttc = null; f.extraction = { ...f.extraction, montant_ht: null, montant_tva: null, montant_ttc: null }; } location.hash = '#/achatsfactures/examiner/af1'; });
  await expect(rond(page, 'categories')).toContainText('4 · Catégories 0 %'); // AF4c.5 : avec des lignes et des montants, le pourcentage est celui d'avant
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af3'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await expect(rond(page, 'categories')).not.toContainText('%');
  await groupe().locator('[data-role="info"]').click();
  await expect(groupe().locator('[data-role="bulle-info"]')).toHaveText(bulle);
  await capturer(page, 'AF4c-2-sans-ligne-sans-montant-clair', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4c-2-sans-ligne-sans-montant-sombre', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  // AF4c.4 : des lignes mais aucun montant lu : la bulle « Pas de montant lu » (inchangée).
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af6'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await expect(groupe().locator('[data-role="info"]')).toHaveAttribute('aria-label', /Pas de montant lu sur cette facture/);
  // AF4c.5 (capture de non-régression) : une facture avec des lignes garde son pourcentage.
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af1'; });
  await expect(rond(page, 'categories')).toContainText('%');
  await capturer(page, 'AF4c-3-avec-lignes-clair', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4c-3-avec-lignes-sombre', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
});

test('AF4c.7 facture rejetée sans ligne lue : le rond « Catégories » dit « – ⓘ » avec la même bulle, la case « Toute la facture » est grisée', async ({ page }) => {
  await ouvrirFiche(page, 'af4');
  await page.evaluate(() => { window.__faux.lignes.af4 = []; location.hash = '#/achatsfactures/examiner/af1'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/af4'; });
  await expect(rond(page, 'categories')).toBeVisible();
  await expect(rond(page, 'categories')).not.toContainText('%');
  await expect(ronds(page).locator('.etape-rond-groupe').nth(2).locator('[data-role="info"]')).toHaveAttribute('aria-label', /Aucune ligne lue : il n'y a pas encore de catégorie à choisir\./);
  await ouvrirCategories(page);
  for (const c of await categories(page).locator('[data-role="case-quoi"]').all()) await expect(c).toBeDisabled();
  await capturer(page, 'AF4c-4-rejetee-sans-ligne-clair', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, 'AF4c-4-rejetee-sans-ligne-sombre', ronds(page), 'start');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
});

test('AF4.12b liste des chantiers illisible : « Où : – ⓘ » avec sa raison', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { endroits: [posee({ niveau: 'ligne', ligne_id: 'af1-l1', ligne_position: 1, ordre: 5, reponse: 'chantier', chantier_id: A })], chantiersEnPanne: true });
  await ouvrirCategories(page);
  const ou = categories(page).locator('tr[data-etape-cle="ligne:af1-l1"] [data-role="ou-ligne"]');
  await expect(ou).toContainText('Où :');
  await expect(ou.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// AF5a (20/12/2026, migration 136) : le chantier lu sur le bon de livraison est PROPOSÉ (dessins validés : cas A, B, C). La base décide quoi proposer (vue
// v_chantiers_lus_bons, critères C1 à C10 dans outils/base/tests/AF5a_noms_chantiers_lus.sql) ; ici, ce que l'écran en montre. Captures : AF5a-*.png.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
const LUS = { af1: [
  { bon_numero: '8812', chantier_lu: 'CHANTIER A', chantier_propose_id: CHANTIERS[0].id, source: 'nom' },
  { bon_numero: '8813', chantier_lu: 'Dépôt', chantier_propose_id: null, raison: 'depot' },
  { bon_numero: '8817', chantier_lu: 'Résidence inconnue', chantier_propose_id: null, raison: 'inconnu' },
  { bon_numero: '8820', chantier_lu: 'chantier b (lot 2)', chantier_propose_id: CHANTIERS[1].id, source: 'ecriture' },
  { bon_numero: '8824', chantier_lu: 'Double', chantier_propose_id: null, raison: 'ambigu' }] };
const rangBon = (page, n) => etape(page).locator(`tr[data-bon="${n}"]`);

test('C13 cas A : le chantier lu sur le bon est proposé (« ✨ chantier A » en pointillés, « ✓ Valider », « Proposé, lu sur le bon. ») ; RIEN n’est enregistré ni compté avant « Valider » ; « dépôt », inconnu, ambigu : « À choisir »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await expect(caseBon(page, '8812')).toHaveText(/✨ chantier A/);
  await expect(caseBon(page, '8812')).toHaveAttribute('data-style', 'proposee');
  expect(await caseBon(page, '8812').evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
  await expect(rangBon(page, '8812').locator('[data-action="valider-proposition"]')).toHaveText('✓ Valider');
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur le bon.');
  // Dépôt, nom inconnu, nom qui vise deux chantiers : jamais deviné.
  for (const n of ['8813', '8817', '8824']) {
    await expect(caseBon(page, n)).not.toHaveText(/✨/);
    await expect(rangBon(page, n).locator('[data-action="valider-proposition"], [data-role="proposition-lue"], [data-role="proposition-rappel"]')).toHaveCount(0);
  }
  await expect(etape(page).locator('[data-action="valider-proposition"]')).toHaveCount(2); // 8812 et 8820
  // Rien n'est enregistré, rien n'est compté : 0 % et les 13 lignes restent à choisir.
  expect(await affectations(page)).toEqual([]);
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 13 lignes à choisir');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).not.toContainText('23 %');
  await capturer(page, 'AF5a-cas-A-propose', rangBon(page, '8812'));
  await rangBon(page, '8812').locator('[data-action="valider-proposition"]').click();
  await expect(caseBon(page, '8812')).toHaveText(/^\s*chantier A/);
  await expect(rangBon(page, '8812').locator('[data-action="valider-proposition"], [data-role="proposition-lue"]')).toHaveCount(0);
  const gestes = await affectations(page);
  expect(gestes).toHaveLength(1); // le geste ordinaire de l'étape : même porte que l'assistant
  expect(gestes[0]).toMatchObject({ facture_id: 'af1', niveau: 'bon', bon_numero: '8812', reponse: 'chantier', chantier_id: CHANTIERS[0].id });
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('23 %');
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : 10 lignes à choisir');
});

test('C14 cas B : un autre choix est fait ; la case montre ce choix et, dessous, « ✨ Proposé : chantier B · Reprendre » ; « Reprendre » pose le chantier proposé', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await choisir(page, caseBon(page, '8820'), 'chantier C');
  await expect(caseBon(page, '8820')).toHaveText(/chantier C/);
  await expect(caseBon(page, '8820')).not.toHaveAttribute('data-style', 'proposee');
  const rappel = rangBon(page, '8820').locator('[data-role="proposition-rappel"]');
  await expect(rappel).toHaveText('✨ Proposé : chantier B · Reprendre');
  await expect(rangBon(page, '8820').locator('[data-action="valider-proposition"]')).toHaveCount(0);
  await capturer(page, 'AF5a-cas-B-autre-choix', rangBon(page, '8820'), 'center');
  await rappel.locator('[data-action="reprendre-proposition"]').click();
  await expect(caseBon(page, '8820')).toHaveText(/chantier B/);
  await expect(rangBon(page, '8820').locator('[data-role="proposition-rappel"]')).toHaveCount(0);
  expect((await affectations(page)).map((g) => [g.niveau, g.bon_numero, g.reponse, g.chantier_id])).toEqual([['bon', '8820', 'chantier', CHANTIERS[2].id], ['bon', '8820', 'chantier', CHANTIERS[1].id]]);
});

test('C15 cas C : la liste ouverte ; la proposition en premier des chantiers, marquée « (lu sur le bon) » ; un chantier fermé est barré, « fermé », non choisissable', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS });
  await ouvrirEtape(page);
  await caseBon(page, '8812').click();
  const menu = page.locator('[data-role="menu-case"]');
  await expect(menu).toBeVisible();
  const proposee = menu.locator('[data-role="entree-proposee"]');
  await expect(proposee).toHaveCount(1);
  await expect(proposee).toContainText('chantier A');
  await expect(proposee.locator('[data-role="marque-lu-sur-le-bon"]')).toHaveText('(lu sur le bon)');
  const noms = await menu.getByRole('option').allTextContents();
  const rangDe = (motif) => noms.findIndex((t) => motif.test(t));
  expect(rangDe(/chantier A/)).toBeLessThan(rangDe(/chantier B/)); // la proposition avant les autres chantiers
  expect(noms.filter((t) => /chantier A/.test(t))).toHaveLength(1); // pas en double
  const fermee = menu.locator('[data-role="entree-fermee"]');
  await expect(fermee).toHaveCount(1);
  await expect(fermee).toBeDisabled();
  await expect(fermee.locator('s')).toHaveText('chantier E');
  await expect(fermee).toContainText('fermé');
  expect(rangDe(/chantier E/)).toBe(noms.length - 1); // les fermés à la fin
  await capturer(page, 'AF5a-cas-C-liste', rangBon(page, '8812'));
  await proposee.click();
  await expect(caseBon(page, '8812')).toHaveText(/^\s*chantier A/);
  // Un bon sans proposition : pas d'entrée marquée.
  await caseBon(page, '8813').click();
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-role="entree-proposee"]')).toHaveCount(0);
});

test('C16 un compte lecteur lit la proposition sans « Valider » ni « Reprendre »', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { propositions: LUS, endroits: [{ facture_id: 'af1', question: 'ou', niveau: 'bon', bon_numero: '8820', ligne_id: null, ordre: 50, reponse: 'chantier', chantier_id: CHANTIERS[2].id, origine: 'personne' }] });
  await ouvrirEtape(page);
  await expect(etape(page).locator('[data-action="valider-proposition"]')).toHaveCount(1);
  // Le compte devient lecteur (la coque le dit à l'écran par `ctx.compte.role`) ; un redessin de l'étape (« … » d'un bon) le prend en compte.
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await rangBon(page, '8813').locator('[data-role="detailler"]').click();
  await expect(caseBon(page, '8812')).toHaveText(/✨ chantier A/);
  await expect(rangBon(page, '8812').locator('[data-role="proposition-lue"]')).toHaveText('Proposé, lu sur le bon.');
  await expect(rangBon(page, '8820').locator('[data-role="proposition-rappel"]')).toHaveText('✨ Proposé : chantier B');
  await expect(etape(page).locator('[data-action="valider-proposition"], [data-action="reprendre-proposition"]')).toHaveCount(0);
  expect(await affectations(page)).toEqual([]);
});

test('C16b une base sans la migration 136 (vue absente) : l’étape d’avant, sans proposition ni erreur, et elle marche', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await ouvrirEtape(page);
  await expect(caseBon(page, '8812')).toBeVisible();
  await expect(etape(page).locator('[data-action="valider-proposition"], [data-role="proposition-lue"], [data-role="proposition-rappel"], [data-style="proposee"]')).toHaveCount(0);
  await expect(etape(page).locator('[role="alert"]:visible')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.some((a) => a.chemin === '/rest/v1/v_chantiers_lus_bons'))).toBe(true);
  await choisir(page, caseBon(page, '8812'), 'chantier B');
  await expect(caseBon(page, '8812')).toHaveText(/chantier B/);
});

// ------------------------------------------------------------------ A4 « fiche sans Rouvrir » (22/12/2026, brief FICHE-SANS-ROUVRIR, PR B1a ; dessins pages 02 à 09 validés)
// Un test par critère (FS-…), une capture de 900 px chacun. Données inventées : « Agence Nord », « Agence Sud », « ag-autre » (agence d'un autre fournisseur, refusée par la porte).
const SIRET_A = () => String(listeComplete().find((f) => f.id === 'a1').extraction?.fournisseur?.siret ?? '').replace(/\D/g, '');
const AGENCES_AB = () => [AGENCE(SIRET_A()), { ...AGENCE(SIRET_A()), id: 'ag2', nom_agence: 'Agence Sud' }, { ...AGENCE(SIRET_A()), id: 'ag-autre', nom_agence: 'Agence Ouest' }];
const avecAgence = (id = 'af5', agence = 'ag1') => factures().map((f) => (f.id === id ? { ...f, etablissement_id: agence } : f));
const boutonControles = (page) => ronds(page).locator('[data-rond="controles"]');
const carteControles = (page) => page.locator('[data-bloc="controles"]');
const caseAgence = (page) => page.locator('[data-bloc="champs"] [data-champ="agence"]');

test('FS-1 la barre : « 1 · Contrôles » devant, puis « 2 · Bons de livraison », « 3 · Chantiers », « 4 · Catégories »', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(ronds(page).locator('[data-rond="categories"]')).toBeVisible(); // la barre est dessinée
  const noms = await ronds(page).locator('[data-rond]').evaluateAll((els) => els.map((e) => e.dataset.rond));
  expect(noms.slice(0, 4)).toEqual(['controles', 'bons', 'chantiers', 'categories']);
  await expect(boutonControles(page)).toContainText('1 · Contrôles');
  await expect(ronds(page).locator('[data-rond="bons"]')).toContainText('2 · Bons de livraison');
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toContainText('3 · Chantiers');
  await expect(ronds(page).locator('[data-rond="categories"]')).toContainText('4 · Catégories');
  await capturer(page, 'FS-1-barre-controles', ronds(page));
});

// Données inventées : « af1 » avec un TTC lu faux de 10 € (HT + TVA ≠ TTC) : un point à vérifier. SIREN de l'espace inventé (sinon les contrôles ne sont pas faits).
const IDENTITE_ESSAI = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const avecTotalFaux = () => factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, montant_ttc: Number(f.extraction?.montant_ttc ?? 0) + 10 } } : f));

test('FS-2 FS-3 « N à vérifier » : la carte « Nos contrôles » s’ouvre d’office s’il reste un point, sous la barre et avant « La facture » ; un second clic la range ; un lecteur peut l’ouvrir', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1', { factures: avecTotalFaux() });
  const nombre = boutonControles(page).locator('[data-role="nombre-controles"]');
  await expect(nombre).toHaveAttribute('data-etat', 'points');
  await expect(nombre).toHaveText(/^\s*1 à vérifier$/); // l'icône triangle, puis le nombre
  await expect(nombre).toHaveClass(/a-verifier/);
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(carteControles(page)).toBeVisible();
  expect((await carteControles(page).boundingBox()).y).toBeLessThan((await page.locator('[data-bloc="champs"]').boundingBox()).y);
  await expect(page.locator('[data-bloc="lignes"]')).toBeVisible(); // « Contrôles » ne remplace pas le tableau des lignes
  await capturer(page, 'FS-2-controles-ouverts');
  // FS-3 : un second clic range la carte ; elle ne se rouvre pas d'office sur la même facture.
  await boutonControles(page).click();
  await expect(carteControles(page)).toHaveCount(0);
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'false');
  // Un lecteur ouvre l'étape (lire n'écrit rien).
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await boutonControles(page).click();
  await expect(carteControles(page)).toBeVisible();
  await expect(boutonControles(page)).toHaveAttribute('aria-pressed', 'true');
  // Ouvrir « Chantiers » range la carte (une seule étape ouverte à la fois).
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(carteControles(page)).toHaveCount(0);
  await expect(etape(page)).toBeVisible();
});

test('FS-2c tout va bien : « 0 à vérifier » en vert avec la coche, la carte reste fermée ; contrôles non faits : « – ⓘ » avec la raison', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1');
  const nombre = boutonControles(page).locator('[data-role="nombre-controles"]');
  await expect(nombre).toHaveAttribute('data-etat', 'ok');
  await expect(nombre).toHaveText('0 à vérifier');
  await expect(nombre).toHaveClass(/tout-va-bien/);
  await expect(boutonControles(page).locator('.etape-coche')).toHaveCount(1);
  await expect(carteControles(page)).toHaveCount(0);
  await capturer(page, 'FS-2c-tout-va-bien', ronds(page));
  // Sans SIREN de l'espace, les contrôles ne sont pas faits : « – ⓘ » et la raison, jamais un faux « 0 ».
  await ecrireDocument('reglages_maison/identite', { ...IDENTITE_ESSAI, siren: '' });
  await page.reload();
  await expect(boutonControles(page)).toBeVisible();
  await expect(nombre).toHaveCount(0);
  const manque = ronds(page).locator('[data-role="controles-non-faits"] [data-role="donnee-manquante"]');
  await expect(manque).toHaveCount(1);
  await expect(manque.locator('[data-role="bulle-info"]')).toHaveText('SIREN à renseigner : Réglages > Mon espace > Identité légale');
  await capturer(page, 'FS-2c-controles-non-faits', ronds(page));
});

test('FS-2b base sans l’étape (vues absentes) : pas de barre, la carte « Nos contrôles » reste à sa place d’avant', async ({ page }) => {
  await ouvrirFiche(page, 'af1', { vuesAbsentes: true });
  await expect(ronds(page)).toHaveCount(0);
  await expect(carteControles(page)).toBeVisible();
  const yCarte = (await carteControles(page).boundingBox()).y;
  const yFacture = (await page.locator('[data-bloc="champs"]').boundingBox()).y;
  expect(yCarte).toBeGreaterThan(yFacture);
});

// Relecture Fable (PR 1340) : même avec un point à vérifier, sans barre rien ne s'ouvre d'office : UNE seule carte, à sa place d'avant.
test('FS-2b avec un point à vérifier, base sans l’étape : rien ne s’ouvre d’office, une seule carte « Nos contrôles », à sa place d’avant', async ({ page }) => {
  await ecrireDocument('reglages_maison/identite', IDENTITE_ESSAI);
  await ouvrirFiche(page, 'af1', { vuesAbsentes: true, factures: avecTotalFaux() });
  await expect(carteControles(page).locator('li.controle[data-controle="totaux"]')).toHaveAttribute('data-etat', /anomalie|alerte/);
  await expect(ronds(page)).toHaveCount(0);
  await expect(carteControles(page)).toHaveCount(1);
  expect((await carteControles(page).boundingBox()).y).toBeGreaterThan((await page.locator('[data-bloc="champs"]').boundingBox()).y);
});

test('FS-4 FS-7 FS-10 facture qui compte : ni étiquette d’état dans le titre, ni carte « Décision », ni « Rouvrir la facture », ni cadre « Chantier » ; « Rejetée » reste', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  await expect(page.locator('[data-role="statut"]')).toHaveCount(0);
  await expect(page.locator('[data-role="decision-prise"], [data-role="chantier-decide"], [data-action="rouvrir"]')).toHaveCount(0);
  await expect(page.locator('[data-cadre="chantier"], [data-cadre="agence"]')).toHaveCount(0);
  await expect(page.getByText('Rouvrir la facture')).toHaveCount(0);
  await capturer(page, 'FS-4-facture-qui-compte');
  await page.goto(page.url().replace('af5', 'af4'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="statut"]')).toHaveText('Rejetée');
});

test('FS-5 la case « Agence » d’une facture qui compte : le libellé, le crayon, l’avertissement, « Enregistrer » par la porte changer_agence, « Agence changée. »', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  await expect(caseAgence(page)).toContainText('Agence');
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Nord');
  await caseAgence(page).locator('[data-action="corriger"]').click();
  await expect(caseAgence(page).locator('[data-role="avertissement-compte"]')).toHaveText(/Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés\./);
  await expect(caseAgence(page).locator('[data-action="enregistrer-agence"]')).toBeDisabled();
  await caseAgence(page).getByRole('combobox').click();
  await page.getByRole('option', { name: /Agence Sud/ }).click();
  await capturer(page, 'FS-5-agence-en-saisie', caseAgence(page), 'center');
  await caseAgence(page).locator('[data-action="enregistrer-agence"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Agence changée.' })).toBeVisible();
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Sud');
  const corps = await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/changer_agence').map((a) => a.corps));
  expect(corps).toEqual([{ facture_id: 'af5', ancienne_agence_id: 'ag1', agence_id: 'ag2' }]);
  await capturer(page, 'FS-5-agence-changee', caseAgence(page), 'center');
});

test('FS-5b refus de la porte : la phrase sous la case, rien d’écrit ; « Annuler » referme la case ; un lecteur n’a pas de crayon', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB(), factures: avecAgence() });
  await caseAgence(page).locator('[data-action="corriger"]').click();
  await caseAgence(page).getByRole('combobox').click();
  await page.getByRole('option', { name: /Agence Ouest/ }).click();
  await caseAgence(page).locator('[data-action="enregistrer-agence"]').click();
  await expect(caseAgence(page).locator('[data-erreur="agence"]')).toHaveText('Cette agence est celle d’un autre fournisseur.');
  await capturer(page, 'FS-5b-refus-porte', caseAgence(page), 'center');
  await caseAgence(page).locator('[data-action="annuler-agence"]').click();
  await expect(caseAgence(page).locator('[data-role="agence-facture"]')).toContainText('Agence Nord');
  await expect(caseAgence(page).locator('[data-action="corriger"]')).toHaveCount(1);
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await boutonControles(page).click(); // un redessin de la fiche prend le rôle en compte
  await expect(caseAgence(page).locator('[data-action="corriger"]')).toHaveCount(0);
});

test('FS-5c sans agence : « – ⓘ » « Aucune agence choisie pour ce fournisseur. » ; facture à traiter : le champ d’avant dans la case, rien d’écrit avant « Accepter »', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { agences: AGENCES_AB() });
  await expect(caseAgence(page).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await caseAgence(page).locator('[data-role="donnee-manquante"] button').click();
  await expect(page.getByText('Aucune agence choisie pour ce fournisseur.')).toBeVisible();
  await capturer(page, 'FS-5c-sans-agence', caseAgence(page), 'center');
  await page.goto(page.url().replace('af5', 'af1'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(caseAgence(page).getByRole('combobox', { name: 'Agence du fournisseur' })).toBeVisible();
  await expect(page.locator('[data-cadre="agence"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/changer_agence').length)).toBe(0);
});

test('FS-8 « compte depuis le … » : la date ; « ne compte pas encore » ; vue en panne ou absente : « Depuis le – ⓘ » et sa bulle', async ({ page }) => {
  await ouvrirFiche(page, 'af5', { comptage: { af5: { comptee: true, comptee_le: '2026-12-10T09:00:00Z' }, af1: { comptee: false, comptee_le: null } } });
  await boutonControles(page).click();
  const phrase = carteControles(page).locator('[data-role="phrase-comptage"]');
  await expect(phrase).toHaveText('Cette facture compte dans les prix et les budgets depuis le 10/12/2026.');
  await capturer(page, 'FS-8-compte-depuis', carteControles(page));
  await page.goto(page.url().replace('af5', 'af1'));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  if (!(await carteControles(page).isVisible())) await boutonControles(page).click();
  await expect(phrase).toHaveText('Cette facture ne compte pas encore dans les prix ni dans les budgets.');
});

test('FS-8b vue du comptage absente ou en panne : « Depuis le – ⓘ » et la bulle qui dit pourquoi', async ({ page }) => {
  await ouvrirFiche(page, 'af5');
  await boutonControles(page).click();
  const phrase = carteControles(page).locator('[data-role="phrase-comptage"]');
  await expect(phrase).toHaveAttribute('data-etat', 'manque');
  await phrase.locator('[data-role="donnee-manquante"] button').click();
  await expect(page.getByText('Cette information n’est pas encore installée dans la base de cette maison.')).toBeVisible();
  await capturer(page, 'FS-8b-vue-absente', carteControles(page));
  await page.evaluate(() => sessionStorage.clear());
});

// C7 (22/12/2026) : une facture SANS empreinte `lignes_lues` (ancienne facture, ou sans bons ni prix imprimés) dont chaque repère pointe une ligne lue : la rangée de l'étape « Chantiers »
// se clique comme celle du tableau « Les lignes » et pose LE MÊME cadre (même fonction d'état, examiner.js `etatReperes`). Captures seulement si CAPTURES_C7 donne un dossier.
test('C7-9 même facture sans lignes_lues : tableau « Les lignes » et étape « Chantiers » donnent la même rangée cliquable et le même cadre', async ({ page }) => {
  const sansEmpreinte = factures().map((f) => (f.id === 'af2' ? { ...f, extraction: { ...f.extraction, lignes_lues: undefined } } : f));
  const R = (n, y) => ({ ligne_id: `af2-l${n}`, nature: 'ligne', page: 1, x: '0.100000', y, largeur: '0.600000', hauteur: '0.040000' });
  await ouvrirFiche(page, 'af2', { factures: sansEmpreinte, reperes: { af2: [R(1, '0.200000'), R(2, '0.300000')] } });
  const cadres = page.locator('[data-role="colonne-pdf"] .pdf-repere');
  const position = () => cadres.first().evaluate((c) => { const b = c.closest('.pdf-page-bloc').getBoundingClientRect(); const r = c.getBoundingClientRect(); return Math.round(((r.top - b.top) / b.height) * 100) / 100; });
  await page.locator('[data-bloc="lignes"] tbody tr[data-ligne="2"]').click();
  await expect(cadres).toHaveCount(1);
  const dansLeTableau = await position();
  expect(dansLeTableau).toBe(0.3);
  await ouvrirEtape(page);
  const rangeeEtape = etape(page).locator('tr.ligne-reperable[data-ligne-id="af2-l2"]');
  await expect(rangeeEtape).toHaveCount(1);
  await rangeeEtape.click();
  await expect(cadres).toHaveCount(1);
  expect(await position()).toBe(dansLeTableau);
  await expect(page.locator('[data-role="repere-phrase"]:visible').first()).toHaveText('Ligne 2 : cadre posé sur la facture.');
  const dossier = process.env.CAPTURES_C7;
  if (dossier) {
    mkdirSync(dossier, { recursive: true });
    const x = Math.max(0, Math.round((await page.locator('.page-examiner').boundingBox()).x));
    if (page.viewportSize().width !== x + 900) await page.setViewportSize({ width: x + 900, height: 900 });
    await attendreCalme(page, 300, 4000);
    await rangeeEtape.evaluate((el) => { el.style.scrollMarginTop = '150px'; el.scrollIntoView({ block: 'start' }); });
    await attendreCalme(page, 200, 2000);
    await page.screenshot({ path: `${dossier}/6-etape-chantiers-meme-cadre.png`, animations: 'disabled', clip: { x, y: 0, width: 900, height: 900 } });
  }
});
