// M16 écran (11/12/2026) : corriger à la main ce qui a été lu sur une facture. Un test par critère du brief (le nom commence par son numéro).
// Aucun réseau réel : un faux réseau (window.__accesBase) imite les vues de 074 / 075 et les gestes de la porte. Données inventées, dépôt public. Ordinateur seulement.
// Captures de recette (900 px, sans le menu) écrites seulement si CAPTURES_M16 est donné, hors du dépôt.
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: { actions: https('hooks.exemple.test', '/actions') } });
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline', client: 'Client fictif', adresse: null, statut: 'en_cours', code: 'CH-1', archive: false }];
const FOURNISSEURS = [{ id: 'fo1', siren: '500000005', nom: 'Point Q Matériaux', statut: 'actif' }];
const AGENCES = [{ id: 'ag1', fournisseur_id: 'fo1', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null },
  { id: 'ag2', fournisseur_id: 'fo1', siret: '50000001300002', nom_agence: 'Agence Centre', ville: 'Orvaleine', actif: true, fusionne_dans: null }];

const ligne = (n, o) => ({ id: `li${n}`, facture_id: 'a1', position: n, reference_fournisseur: null, designation: null, designation_normalisee: null, quantite: 1, unite: 'u', unite_normalisee: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100, taux_tva: 20,
  article_fournisseur_id: null, ajoutee_a_la_main: false, champs_corriges: [], ligne_vide: false, ...o });
/** Six lignes qui font 600 € : les quatre premières portent le même code. */
const LIGNES = () => [
  ligne(1, { reference_fournisseur: 'CI-25', designation: 'CIMNT 25KG' }), ligne(2, { reference_fournisseur: 'CI-25', designation: 'CIMNT 25KG' }),
  ligne(3, { reference_fournisseur: 'CI-25', designation: 'CIMNT 25KG' }), ligne(4, { reference_fournisseur: 'CI-25', designation: 'CIMNT 25KG' }),
  ligne(5, { reference_fournisseur: 'SA-10', designation: 'Sable fin 25 kg' }), ligne(6, { designation: 'Transport' }),
];
const factures = (surA1) => listeComplete().map((f) => {
  const { chantiers, etablissements_fournisseur, ...r } = f;
  const base = { ...r, chantier_id: null, etablissement_id: null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: null, email_message_id: null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null };
  if (f.id !== 'a1') return base;
  const montants = { montant_ht: 600, montant_tva: 120, montant_ttc: 720 };
  return { ...base, ...montants, lignes_somme_ht: 600, lignes_etat: 'lues', extraction: { ...base.extraction, ...montants }, ...surA1 };
});

/** `options` : { a1 (champs de la facture), lignes, historique, sansBase (base sans la correction), ajoutAbsent, discussions, doublons, refus: { code, message, statut }, historiqueEnPanne, avecAjout (la base sait ajouter une ligne) }. */
async function poser(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; });
  if (options.avecAjout) await page.addInitScript(() => { window.__ajoutDeLigne = true; });
  await page.addInitScript(({ liste: facturesDepart, chantiers, agences, fournisseurs, lignes, historique, sansBase, ajoutAbsent, discussions, doublons, refus, historiqueEnPanne }) => {
    const faux = { factures: facturesDepart, lignes, historique, discussions, doublons, refus, siret: null, saisi: false };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const rangs = (l) => rep(l, 200, { 'Content-Range': `0-${Math.max(0, l.length - 1)}/${l.length}` });
    const filtre = (l, u) => l.filter((x) => [...u.searchParams].every(([k, v]) => {
      if (['select', 'order', 'limit', 'offset'].includes(k) || !(k in x)) return true;
      if (v.startsWith('eq.')) return String(x[k]) === v.slice(3);
      if (v.startsWith('neq.')) return String(x[k]) !== v.slice(4);
      if (v.startsWith('in.')) return v.slice(4, -1).split(',').map((y) => y.replace(/"/g, '')).includes(String(x[k]));
      return true;
    }));
    const absente = () => rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
    const numeroSiren = (f) => faux.saisi ? faux.siret?.slice(0, 9) ?? null : f.fournisseur_siren ?? null;
    const etat = () => faux.factures.map((f) => ({ facture_id: f.id, fournisseur_siren_affiche: numeroSiren(f), fournisseur_siret_affiche: faux.saisi && f.id === 'a1' ? (faux.siret?.length === 14 ? faux.siret : null) : f.extraction?.fournisseur?.siret ?? null,
      siren_saisi_a_la_main: f.id === 'a1' && faux.saisi, nb_corrections_en_vigueur: faux.historique.filter((h) => h.facture_id === f.id && h.en_vigueur).length, lecture_corrigee: false }));
    let n = 0;
    const noter = (o) => {
      n += 1;
      faux.historique.push({ correction_id: `co${n}`, facture_id: 'a1', ligne_id: null, valeur_lue: null, valeur: null, genre: 'correction', en_vigueur: true, qui: 'test@exemple.example', quand: new Date(Date.UTC(2026, 11, 11, 9, n)).toISOString(), par_ou: 'ecran', lot_id: null, fournisseur: 'Point Q Matériaux', rang: n, ...o });
      return `co${n}`;
    };
    const ancienne = (champ, ligneId) => faux.historique.find((h) => h.en_vigueur && h.champ === champ && h.ligne_id === ligneId);
    const colonne = (champ) => champ.replace(/^ligne_/, '');
    const nombres = new Set(['quantite', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva', 'montant_tva', 'montant_ttc']);
    const typer = (c, v) => (v !== null && nombres.has(c) ? Number(v) : v);
    const recalculer = (l) => { l.ligne_vide = !l.designation && !Number(l.montant_ht ?? 0) && !Number(l.prix_unitaire_ht ?? 0); };
    const corrigerLigne = (l, champ, valeur, lot) => {
      const c = colonne(champ) === 'reference' ? 'reference_fournisseur' : colonne(champ);
      const avant = ancienne(champ, l.id);
      const lue = avant ? avant.valeur_lue : l.ajoutee_a_la_main ? null : l[c] === null ? null : String(l[c]);
      if (avant) avant.en_vigueur = false;
      if (!l.champs_corriges.includes(champ)) { l[`valeur_lue_${c}`] = typer(c, lue); l.champs_corriges = [...l.champs_corriges, champ]; }
      l[c] = typer(c, valeur);
      recalculer(l);
      return noter({ ligne_id: l.id, champ, valeur_lue: lue, valeur, lot_id: lot });
    };
    const revenir = (h) => {
      h.en_vigueur = false;
      if (h.ligne_id) {
        const l = faux.lignes.find((x) => x.id === h.ligne_id);
        const c = colonne(h.champ) === 'reference' ? 'reference_fournisseur' : colonne(h.champ);
        l[c] = typer(c, h.valeur_lue);
        l.champs_corriges = l.champs_corriges.filter((x) => x !== h.champ);
        recalculer(l);
      } else if (h.champ === 'siren') { faux.saisi = false; faux.siret = null; } else faux.factures.find((x) => x.id === h.facture_id)[h.champ] = typer(h.champ, h.valeur_lue);
      noter({ ligne_id: h.ligne_id, champ: h.champ, valeur_lue: h.valeur_lue, genre: 'retour_lue', en_vigueur: false });
    };
    const semblables = (l) => faux.lignes.filter((x) => x.id !== l.id && (l.reference_fournisseur ? x.reference_fournisseur === l.reference_fournisseur : !x.reference_fournisseur && x.designation === l.designation));
    // Comme la base : après chaque geste, la somme des lignes et leur état sont recalculés.
    const majSomme = () => {
      const f = faux.factures.find((x) => x.id === 'a1');
      f.lignes_somme_ht = faux.lignes.filter((l) => !l.ligne_vide).reduce((s, l) => s + Math.round(Number(l.montant_ht ?? 0) * 100), 0) / 100;
      f.lignes_etat = Math.abs(f.lignes_somme_ht - f.montant_ht) <= 0.02 ? 'lues' : 'somme_ecart';
    };
    const geste = (nom, corps) => { const r = faireGeste(nom, corps); if (nom !== 'lignes_semblables' && r.ok) majSomme(); return r; };
    const faireGeste = (nom, corps) => {
      if (nom === 'lignes_semblables') {
        const l = faux.lignes.find((x) => x.id === corps.ligne_id);
        return rep({ ok: true, critere: l.reference_fournisseur ? 'code' : 'designation_lue', cle: l.reference_fournisseur ?? l.designation, nombre: semblables(l).length });
      }
      if (faux.refus) return rep({ code: faux.refus.code, message: faux.refus.message }, faux.refus.statut ?? 409);
      const f = faux.factures.find((x) => x.id === (corps.facture_id ?? 'a1'));
      const avertissements = f.statut === 'acceptee' ? ['facture_acceptee_hausses_recalculees'] : [];
      if (nom === 'corriger_champ') {
        const champ = corps.champ === 'siret' ? 'siren' : corps.champ;
        const avant = ancienne(champ, null);
        const lue = avant ? avant.valeur_lue : champ === 'siren' ? f.extraction?.fournisseur?.siret ?? null : f[champ] === null ? null : String(f[champ]);
        if (avant) avant.en_vigueur = false;
        if (champ === 'siren') { faux.saisi = true; faux.siret = corps.valeur; } else f[champ] = typer(champ, corps.valeur);
        return rep({ ok: true, correction_id: noter({ champ, valeur_lue: lue, valeur: corps.valeur }), facture_id: f.id, champ, avertissements });
      }
      if (nom === 'corriger_ligne') {
        const l = faux.lignes.find((x) => x.id === corps.ligne_id);
        const autres = corps.appliquer_meme_code ? semblables(l) : [];
        const lot = autres.length ? 'lot1' : null;
        for (const x of [l, ...autres]) corrigerLigne(x, corps.champ, corps.valeur, lot);
        return rep({ ok: true, lot_id: lot, ligne_id: l.id, lignes_touchees: 1 + autres.length, avertissements });
      }
      if (nom === 'ajouter_ligne') {
        if (ajoutAbsent) return rep({ code: 'pas_installe', message: 'Pas encore installé.' }, 503);
        const position = faux.lignes.length + 1;
        faux.lignes.push({ ...faux.lignes[0], id: `li${position}`, position, reference_fournisseur: null, designation: null, quantite: null, unite: null, prix_unitaire_ht: null, remise_pct: null, montant_ht: null, taux_tva: null, ajoutee_a_la_main: true, champs_corriges: [], ligne_vide: true });
        noter({ ligne_id: `li${position}`, champ: 'ligne_designation', genre: 'ajout_ligne', en_vigueur: false });
        return rep({ ok: true, ligne_id: `li${position}`, avertissements });
      }
      for (const h of faux.historique.filter((x) => x.en_vigueur && (corps.lot_id ? x.lot_id === corps.lot_id : x.champ === corps.champ && x.ligne_id === (corps.ligne_id ?? null)))) revenir(h);
      return rep({ ok: true, avertissements });
    };
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      window.__appels.push({ chemin: u.pathname, corps });
      const action = /^\/action\/(corriger_champ|corriger_ligne|ajouter_ligne|revenir_valeur_lue|lignes_semblables)$/.exec(u.pathname);
      if (action) return geste(action[1], corps);
      if (u.pathname === '/action/rouvrir_facture') { Object.assign(faux.factures.find((x) => x.id === corps.facture_id), { statut: 'a_valider', date_decision: null, decide_par: null }); return rep({ ok: true }); }
      const vue = u.pathname.replace('/rest/v1/', '');
      if (['v_factures_corrections_etat', 'lignes_facture_detail', 'v_corrections_facture', 'v_lignes_corrections_en_vigueur', 'v_factures_doublons_possibles'].includes(vue)) {
        if (sansBase) return absente();
        if (vue === 'v_factures_corrections_etat') return rangs(filtre(etat(), u));
        if (vue === 'lignes_facture_detail') return rangs(filtre(faux.lignes, u));
        if (vue === 'v_corrections_facture') return historiqueEnPanne ? rep({ message: 'panne' }, 500) : rangs(filtre(faux.historique, u).sort((a, b) => b.rang - a.rang));
        if (vue === 'v_lignes_corrections_en_vigueur') return rangs(filtre(faux.historique.filter((h) => h.en_vigueur && h.ligne_id), u));
        return rangs(filtre(faux.doublons, u));
      }
      if (vue === 'factures') {
        const select = u.searchParams.get('select') ?? '';
        if (select === 'id,extraction') return rangs(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        return rangs(filtre(faux.factures, u).map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (vue === 'lignes_facture') return rangs(filtre(faux.lignes, u).filter((l) => !l.ligne_vide));
      if (vue === 'v_discussions') return rangs(filtre(faux.discussions, u));
      if (vue === 'chantiers') return rangs(filtre(chantiers, u));
      if (vue === 'etablissements_fournisseur') return rangs(agences);
      if (vue === 'fournisseurs') return rangs(fournisseurs);
      if (vue === 'ibans_confirmes') return rangs([]);
      if (vue === 'rpc/lister_favoris_os') return rep([]);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return absente();
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { liste: factures(options.a1), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, lignes: options.lignes ?? LIGNES(), historique: options.historique ?? [], sansBase: false, ajoutAbsent: false, discussions: [], doublons: [], refus: null, historiqueEnPanne: false,
    ...Object.fromEntries(Object.entries(options).filter(([k]) => !['a1', 'lignes', 'historique'].includes(k))) });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from('%PDF-1.4\n%%EOF\n') }));
}

async function ouvrir(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poser(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
const rang = (page, n) => bloc(page, 'lignes').locator(`tr[data-ligne="${n}"]`);
const champ = (page, cle) => bloc(page, 'champs').locator(`[data-champ="${cle}"]`);
const crayonChamp = (page, nom) => bloc(page, 'champs').locator(`[data-action="corriger"][data-champ-corrige="${nom}"]`);
const crayonLigne = (page, n) => bloc(page, 'lignes').locator(`[data-action="corriger"][data-ligne-corrigee="${n}"]`);
const saisie = (page, nom) => page.locator(`[data-saisie="${nom}"]`);
const enregistrer = (page) => page.locator('[data-action="enregistrer-correction"]').click();
const gestes = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(corriger_champ|corriger_ligne|ajouter_ligne|revenir_valeur_lue)$/.test(a.chemin)).map((a) => ({ nom: a.chemin.slice(8), ...a.corps })));
async function capturer(page, nom, cible, x = 540) { // `x` : où commence l'image (le panneau de la facture est à droite)
  if (!process.env.CAPTURES_M16) return;
  if (cible) await cible.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${process.env.CAPTURES_M16}/${nom}.png`, clip: { x, y: 0, width: 900, height: 900 }, animations: 'disabled' });
}

test('1 un crayon par champ et par ligne ; Entrée enregistre, Échap annule ; aucune marque « corrigé »', async ({ page }) => {
  await ouvrir(page);
  for (const nom of ['fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'siren', 'type_document']) await expect(crayonChamp(page, nom)).toBeVisible();
  await expect(bloc(page, 'lignes').locator('[data-action="corriger"]')).toHaveCount(6);
  await capturer(page, '01-crayons', bloc(page, 'champs'));
  await crayonChamp(page, 'numero').click();
  await expect(saisie(page, 'numero')).toBeFocused();
  await saisie(page, 'numero').fill('FA-NE-PAS-GARDER');
  await page.keyboard.press('Escape');
  await expect(saisie(page, 'numero')).toHaveCount(0);
  expect(await gestes(page)).toEqual([]);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('FA-2026-0413');
  await capturer(page, '01b-saisie-numero', champ(page, 'numero'));
  await page.keyboard.press('Enter');
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('FA-2026-0413');
  expect(await gestes(page)).toEqual([{ nom: 'corriger_champ', facture_id: 'a1', champ: 'numero', valeur: 'FA-2026-0413' }]);
  await expect(champ(page, 'numero').locator('[data-role="valeur-lue-sur-la-facture"]')).toContainText('Lu sur la facture : FA-2026-0412');
  await expect(page.locator('[data-role="examiner"]')).not.toContainText(/\bcorrigée?\b(?! :)/i);
});

test('2 corriger une désignation : elle s’affiche, « Corrections (1) », la valeur lue est dans l’historique', async ({ page }) => {
  await ouvrir(page);
  await expect(bloc(page, 'historique').locator('summary')).toHaveText('Corrections (0)');
  await crayonLigne(page, 5).click();
  await saisie(page, 'ligne_designation').fill('Sable fin 35 kg');
  await enregistrer(page);
  await expect(rang(page, 5).locator('td[data-libelle="Désignation"]')).toHaveText('Sable fin 35 kg');
  await expect(bloc(page, 'historique').locator('summary')).toHaveText('Corrections (1)');
  await expect(bloc(page, 'historique')).not.toHaveAttribute('open', '');
  await bloc(page, 'historique').locator('summary').click();
  await expect(bloc(page, 'historique').locator('tbody tr')).toContainText(['Sable fin 25 kg']);
  await expect(bloc(page, 'historique').locator('thead')).toContainText('Lu sur la facture');
  await capturer(page, '02-designation-corrigee-historique', bloc(page, 'historique'));
});

test('3 effacer un champ propose la valeur lue ; rien n’est écrit avant de valider ; un clic la remet', async ({ page }) => {
  await ouvrir(page);
  await crayonLigne(page, 5).click();
  await saisie(page, 'ligne_designation').fill('');
  const suggestion = page.locator('[data-role="suggestion"][data-pour="ligne_designation"]');
  await expect(suggestion).toContainText('Lu sur la facture : Sable fin 25 kg');
  expect(await gestes(page)).toEqual([]);
  await capturer(page, '03-champ-efface-suggestion', suggestion);
  await suggestion.locator('[data-action="remettre-valeur"]').click();
  await expect(saisie(page, 'ligne_designation')).toHaveValue('Sable fin 25 kg');
  expect(await gestes(page)).toEqual([]);
});

test('3 sur un champ déjà corrigé, « Remettre cette valeur » écrit le retour à la valeur lue', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('');
  await page.locator('[data-action="remettre-valeur"]').click();
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('FA-2026-0412');
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'revenir_valeur_lue', facture_id: 'a1', champ: 'numero' });
});

test('2 fournisseur corrigé alors qu’une fiche est rattachée : le nom corrigé s’affiche, la fiche en petit, le crayon ouvre la même valeur', async ({ page }) => {
  await ouvrir(page);
  const valeur = champ(page, 'fournisseur').locator('.valeur-lue');
  await expect(valeur).toContainText('Point Q Matériaux');
  await crayonChamp(page, 'fournisseur').click();
  await expect(saisie(page, 'fournisseur')).toHaveValue('Point Q Matériaux');
  await saisie(page, 'fournisseur').fill('Quincaillerie Orvaline');
  await enregistrer(page);
  await expect(valeur).toContainText('Quincaillerie Orvaline');
  await expect(valeur.locator('[data-role="fiche-rattachee"]')).toHaveText('fiche fournisseur : Point Q Matériaux');
  await capturer(page, '02b-fournisseur-corrige', champ(page, 'fournisseur'));
  await crayonChamp(page, 'fournisseur').click();
  await expect(saisie(page, 'fournisseur')).toHaveValue('Quincaillerie Orvaline');
});

test('3 dans une ligne, « Remettre cette valeur » ne ferme pas la saisie et ne perd rien de ce qui est tapé ailleurs', async ({ page }) => {
  await ouvrir(page);
  await crayonLigne(page, 5).click();
  await saisie(page, 'ligne_designation').fill('Sable fin 35 kg');
  await enregistrer(page);
  await crayonLigne(page, 5).click();
  await saisie(page, 'ligne_quantite').fill('7');
  await saisie(page, 'ligne_designation').fill('');
  await page.locator('[data-pour="ligne_designation"] [data-action="remettre-valeur"]').click();
  await expect(saisie(page, 'ligne_designation')).toHaveValue('Sable fin 25 kg');
  await expect(saisie(page, 'ligne_quantite')).toHaveValue('7');
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'revenir_valeur_lue', facture_id: 'a1', champ: 'ligne_designation', ligne_id: 'li5' });
  await enregistrer(page);
  await expect(rang(page, 5).locator('td[data-libelle="Qté"]')).toContainText('7');
  expect((await gestes(page)).at(-1)).toMatchObject({ nom: 'corriger_ligne', champ: 'ligne_quantite' });
});

test('4 la case est grisée si le code change dans la même saisie ou si la désignation est vide', async ({ page }) => {
  await ouvrir(page);
  await crayonLigne(page, 1).click();
  const coche = page.locator('[data-case-ligne="ligne_designation"] [data-role="meme-code"] input');
  await expect(coche).toBeEnabled();
  await coche.check();
  await saisie(page, 'ligne_reference').fill('CI-35');
  await expect(coche).toBeDisabled();
  await expect(coche).not.toBeChecked();
  await saisie(page, 'ligne_reference').fill('CI-25');
  await expect(coche).toBeEnabled();
  await saisie(page, 'ligne_designation').fill('');
  await expect(coche).toBeDisabled();
});

test('4 « appliquer aux autres lignes du même code » : décochée par défaut, « 4 lignes mises à jour », puis annulation du lot', async ({ page }) => {
  await ouvrir(page);
  await crayonLigne(page, 1).click();
  const memeCode = page.locator('[data-role="meme-code"]');
  await expect(memeCode).toContainText('Appliquer cette désignation aux 3 autres lignes du code CI-25');
  await expect(memeCode.locator('input')).not.toBeChecked();
  await saisie(page, 'ligne_designation').fill('Ciment 25 kg');
  await memeCode.locator('input').check();
  await capturer(page, '04-meme-code', memeCode);
  await enregistrer(page);
  const lot = page.locator('[data-role="lot"]');
  await expect(lot).toContainText('4 lignes mises à jour');
  for (const n of [1, 2, 3, 4]) await expect(rang(page, n)).toContainText('Ciment 25 kg');
  await capturer(page, '04b-lot-mis-a-jour', lot);
  await lot.getByRole('button', { name: 'Annuler pour ces 4 lignes' }).click();
  for (const n of [1, 2, 3, 4]) await expect(rang(page, n)).toContainText('CIMNT 25KG');
  await expect(page.getByText('Modification annulée sur les 4 lignes')).toBeVisible();
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'revenir_valeur_lue', facture_id: 'a1', lot_id: 'lot1' });
});

test('4 sans code : le texte parle de la désignation lue ; sans ligne semblable, pas de case', async ({ page }) => {
  const lignes = LIGNES();
  lignes.push({ ...lignes[5], id: 'li7', position: 7 });
  await ouvrir(page, { lignes, a1: { montant_ht: 700 } });
  await crayonLigne(page, 6).click();
  await expect(page.locator('[data-role="meme-code"]')).toContainText('Appliquer cette désignation à l’autre ligne qui porte la même désignation lue');
  await page.keyboard.press('Escape');
  await crayonLigne(page, 5).click();
  await expect(page.locator('[data-role="saisie-ligne"]')).toBeVisible();
  await expect(page.locator('[data-role="meme-code"] input')).toHaveCount(0);
});

test('5 effacer la désignation et mettre les montants à 0 : la ligne reste visible, grisée, « ligne ignorée » avec son ⓘ ; aucun bouton « retirer »', async ({ page }) => {
  await ouvrir(page);
  await crayonLigne(page, 6).click();
  await saisie(page, 'ligne_designation').fill('');
  await saisie(page, 'ligne_prix_unitaire_ht').fill('0');
  await saisie(page, 'ligne_montant_ht').fill('0');
  await enregistrer(page);
  await expect(rang(page, 6)).toHaveClass(/ligne-vide/);
  await expect(rang(page, 6).locator('[data-role="ligne-ignoree"]')).toContainText('ligne ignorée');
  await expect(rang(page, 6).locator('[data-role="ligne-ignoree"] [role="tooltip"]')).toHaveText('Cette ligne est vide : elle sera ignorée à l’acceptation et dans les hausses.');
  await expect(bloc(page, 'lignes').getByRole('button', { name: /retirer|supprimer/i })).toHaveCount(0);
  await expect(rang(page, 6).locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await rang(page, 6).locator('[data-role="ligne-ignoree"] button').click();
  await capturer(page, '05-ligne-ignoree', rang(page, 6));
});

test('6 tant que la base ne sait pas ajouter une ligne, le bouton « + Ajouter une ligne » n’est pas montré', async ({ page }) => {
  await ouvrir(page);
  await expect(page.locator('[data-action="corriger"]').first()).toBeVisible();
  await expect(page.locator('[data-action="ajouter-ligne"]')).toHaveCount(0);
  await capturer(page, '06c-ajout-pas-installe', bloc(page, 'lignes').locator('tbody tr').last());
});

test('6 le jour où la base le sait : la ligne s’ouvre vide, marquée une seule fois « ajoutée à la main », compte dans le total', async ({ page }) => {
  await ouvrir(page, { avecAjout: true, a1: { montant_ht: 650, montant_tva: 130, montant_ttc: 780 } });
  await page.locator('[data-action="ajouter-ligne"]').click();
  await expect(page.locator('[data-role="saisie-ligne"]')).toBeVisible();
  await expect(saisie(page, 'ligne_designation')).toHaveValue('');
  await saisie(page, 'ligne_designation').fill('Palette consignée');
  await saisie(page, 'ligne_quantite').fill('1');
  await saisie(page, 'ligne_prix_unitaire_ht').fill('50');
  await saisie(page, 'ligne_montant_ht').fill('50');
  await expect(page.locator('[data-role="saisie-ajoutee"]')).toHaveText('Ligne ajoutée à la main : rien n’a été lu sur la facture.');
  await expect(page.locator('[data-role="saisie-ligne"] [data-role="donnee-manquante"]')).toHaveCount(0);
  await capturer(page, '06-ligne-ajoutee-saisie', page.locator('[data-role="saisie-ligne"]'));
  await enregistrer(page);
  await expect(rang(page, 7).locator('[data-role="ligne-ajoutee"]')).toContainText('ajoutée à la main');
  await expect(rang(page, 7).locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  // 600 + 50 = 650 = total HT : aucun avertissement sur la somme.
  await expect(page.locator('[data-avertissement="somme_lignes_ne_fait_pas_ht"]')).toHaveCount(0);
  await capturer(page, '06b-ligne-ajoutee', rang(page, 7));
});

test('6 bouton montré mais refus « pas installé » : la phrase le dit et le bouton se grise', async ({ page }) => {
  await ouvrir(page, { avecAjout: true, ajoutAbsent: true });
  const bouton = page.locator('[data-action="ajouter-ligne"]');
  await bouton.click();
  await expect(page.locator('[data-erreur="lignes"]')).toHaveText('Ajouter une ligne à la main n’est pas encore installé dans la base de cette maison.');
  await expect(bouton).toHaveAttribute('aria-disabled', 'true');
});

test('7 les avertissements en jaune ne bloquent jamais : somme, HT + TVA, SIREN, doublon', async ({ page }) => {
  await ouvrir(page, { doublons: [{ facture_id: 'a1', autre_facture_id: 'h9' }] });
  await crayonChamp(page, 'montant_ht').click();
  await saisie(page, 'montant_ht').fill('650');
  await enregistrer(page);
  await expect(champ(page, 'ht').locator('.valeur-lue')).toContainText('650,00');
  await crayonChamp(page, 'siren').click();
  await saisie(page, 'siren').fill('123 456 789');
  await enregistrer(page);
  const attention = page.locator('[data-role="avertissements-correction"]');
  for (const code of ['somme_lignes_ne_fait_pas_ht', 'ht_tva_ttc_ecart', 'siren_invalide', 'doublon_possible']) await expect(attention.locator(`[data-avertissement="${code}"]`)).toContainText('Attention');
  await expect(attention).not.toContainText('Tu peux enregistrer');
  await expect(attention.locator('[data-role="autre-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/h9$/);
  await capturer(page, '07-avertissements', attention);
});

test('7c quantité × prix unitaire ≠ total de la ligne : avertissement jaune (bandeau et « Nos contrôles »), jamais bloquant ; avec remise, la phrase la dit', async ({ page }) => {
  await ouvrir(page);
  const attention = page.locator('[data-role="avertissements-correction"]');
  await expect(attention).toHaveCount(0); // facture lue, pas encore corrigée : rien
  await crayonLigne(page, 1).click();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('121');
  await enregistrer(page);
  await expect(rang(page, 1)).toContainText('121,00');
  const phrase = /Ligne 1 : 1 × 121,00\s€ font 121,00\s€, mais le total de la ligne est 100,00\s€\./;
  await expect(attention.locator('[data-avertissement="ligne_qte_prix_ecart-1"]')).toContainText(phrase);
  await expect(bloc(page, 'controles').locator('li[data-controle="correction-ligne_qte_prix_ecart-1"]')).toContainText(phrase);
  await expect(crayonLigne(page, 2)).toBeEnabled(); // rien n'est bloqué
  await capturer(page, '07c-ligne-qte-prix', attention);
  await capturer(page, '07c-ligne-qte-prix-nos-controles', bloc(page, 'controles').locator('li[data-controle="correction-ligne_qte_prix_ecart-1"]'));
  await crayonLigne(page, 2).click();
  await saisie(page, 'ligne_remise_pct').fill('10');
  await saisie(page, 'ligne_montant_ht').fill('80');
  await enregistrer(page);
  await expect(attention.locator('[data-avertissement="ligne_qte_prix_ecart-2"]')).toContainText(/Ligne 2 : 1 × 100,00\s€ moins 10 % de remise font 90,00\s€, mais le total de la ligne est 80,00\s€\./);
  await capturer(page, '07d-ligne-remise', attention);
});

test('7 une erreur de format est dite sous le champ et la saisie reste ; une quantité négative est acceptée', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'date_facture').click();
  await saisie(page, 'date_facture').fill('31/02/2026');
  await enregistrer(page);
  await expect(champ(page, 'date').locator('[data-erreur="correction"]')).toHaveText('Date non valable : écris JJ/MM/AAAA.');
  await expect(saisie(page, 'date_facture')).toHaveValue('31/02/2026');
  expect(await gestes(page)).toEqual([]);
  await capturer(page, '07b-erreur-format', champ(page, 'date'));
  await page.keyboard.press('Escape');
  await crayonLigne(page, 5).click();
  await saisie(page, 'ligne_quantite').fill('-2');
  await enregistrer(page);
  await expect(rang(page, 5).locator('td[data-libelle="Qté"]')).toContainText('-2');
});

test('8 facture acceptée : un prix se corrige après confirmation ; fournisseur, SIREN et numéro demandent de rouvrir', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' } });
  await crayonChamp(page, 'numero').click();
  const aRouvrir = champ(page, 'numero').locator('[data-role="a-rouvrir"]');
  await expect(aRouvrir).toContainText(/Pour changer « [^»]*(N°|Numéro)[^»]* », rouvre d’abord la facture\./i);
  await expect(aRouvrir.getByRole('button', { name: 'Rouvrir' })).toBeVisible();
  await capturer(page, '08-acceptee-rouvrir', aRouvrir);
  await crayonLigne(page, 5).click();
  await expect(saisie(page, 'ligne_reference')).toBeDisabled();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  await enregistrer(page);
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Cette facture est acceptée : les hausses et le suivi du chantier seront recalculés.');
  expect(await gestes(page)).toEqual([]);
  await capturer(page, '08b-acceptee-confirmation', null, 270);
  await fenetre.getByRole('button', { name: 'Oui, corriger' }).click();
  await expect(rang(page, 5)).toContainText('90,00');
});

test('8 facture archivée : aucun crayon, et la phrase qui dit pourquoi', async ({ page }) => {
  await ouvrir(page, { a1: { archivee_le: '2026-11-26T10:00:00Z' } });
  await expect(page.locator('[data-role="correction-archivee"]')).toHaveText('Facture archivée. Désarchive-la d’abord.');
  await expect(page.locator('[data-action="corriger"], [data-action="ajouter-ligne"]')).toHaveCount(0);
  await capturer(page, '08c-archivee', bloc(page, 'champs'));
});

test('9 ligne en négociation : prix, quantité, montant, remise, unité et code grisés avec la raison ; désignation et TVA modifiables', async ({ page }) => {
  await ouvrir(page, { discussions: [{ decision_id: 'd1', facture_origine_id: 'a1', ligne_origine_id: 'li5', article_fournisseur_id: 'art-x', etat: 'a_negocier', decision_archivee_le: null, resultat_id: null }] });
  await crayonLigne(page, 5).click();
  for (const nom of ['ligne_prix_unitaire_ht', 'ligne_quantite', 'ligne_montant_ht', 'ligne_remise_pct', 'ligne_unite', 'ligne_reference']) await expect(saisie(page, nom)).toBeDisabled();
  for (const nom of ['ligne_designation', 'ligne_taux_tva']) await expect(saisie(page, nom)).toBeEnabled();
  const info = page.locator('[data-case-ligne="ligne_prix_unitaire_ht"] [data-role="info"]');
  await expect(info.locator('[role="tooltip"]')).toHaveText('Cette ligne est en négociation : son prix ne se corrige pas.');
  await info.click();
  await capturer(page, '09-ligne-en-negociation', page.locator('[data-role="saisie-ligne"]'));
});

test('10 un SIRET retapé à l’identique, avec ou sans espaces, n’écrit rien', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'siren').click();
  await saisie(page, 'siren').fill('500 000 005 00008');
  await enregistrer(page);
  await expect(saisie(page, 'siren')).toHaveCount(0);
  expect(await gestes(page)).toEqual([]);
});

test('10 SIREN corrigé : « SIREN / SIRET saisi à la main » dans Nos contrôles, la valeur lue reste visible, l’agence proposée suit le SIRET', async ({ page }) => {
  await ouvrir(page);
  const agence = bloc(page, 'decision').getByRole('combobox', { name: 'Agence du fournisseur' });
  await expect(agence).toHaveValue(/Agence Nord/);
  await crayonChamp(page, 'siren').click();
  await saisie(page, 'siren').fill('500 000 013 00002');
  await enregistrer(page);
  await expect(champ(page, 'siret').locator('.valeur-lue')).toContainText('50000001300002');
  await expect(champ(page, 'siret').locator('[data-role="valeur-lue-sur-la-facture"]')).toContainText('50000000500008');
  const controle = bloc(page, 'controles').locator('[data-controle="siren-saisi"]');
  await expect(controle).toContainText('SIREN / SIRET saisi à la main');
  await expect(bloc(page, 'controles')).not.toContainText('Non contrôlé : numéro saisi à la main'); // 12/12/2026 : plus d'annuaire
  await expect(controle).toContainText('50000001300002');
  expect(await gestes(page)).toEqual([{ nom: 'corriger_champ', facture_id: 'a1', champ: 'siret', valeur: '50000001300002' }]);
  await expect(agence).toHaveValue(/Agence Centre/);
  await capturer(page, '10-siren-saisi', controle);
});

test('11 historique replié : tableau, « Remettre la valeur lue », correction annulée marquée, anciennes corrections en « – ⓘ »', async ({ page }) => {
  const historique = [{ correction_id: 'vieux', facture_id: 'a1', ligne_id: null, champ: 'montant_ttc', valeur_lue: null, valeur: '720', genre: 'correction', en_vigueur: false, qui: null, quand: null, par_ou: null, lot_id: null, fournisseur: null, rang: 0 }];
  await ouvrir(page, { historique });
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  const h = bloc(page, 'historique');
  await expect(h.locator('summary')).toHaveText('Corrections (2)');
  await h.locator('summary').click();
  await expect(h.locator('tr[data-correction="vieux"] [data-role="donnee-manquante"]').first()).toBeVisible();
  await h.locator('[data-action="historique-remettre"]').click();
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('FA-2026-0412');
  await expect(h).toHaveAttribute('open', '');
  await expect(h).toContainText('remis à la valeur lue');
  await capturer(page, '11-historique', h);
});

test('12 données manquantes : « – ⓘ » sur le SIREN non lu et sur une quantité non lue', async ({ page }) => {
  const lignes = LIGNES();
  lignes[4].quantite = null;
  await ouvrir(page, { lignes, a1: { fournisseur_siren: null, extraction: { ...listeComplete()[0].extraction, fournisseur: { nom: 'Point Q Matériaux' }, montant_ht: 600, montant_tva: 120, montant_ttc: 720 } } });
  await expect(champ(page, 'siret').locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Non lu sur la facture : clique ✎ pour le saisir.');
  await expect(rang(page, 5).locator('td[data-libelle="Qté"] [role="tooltip"]')).toHaveText('Cette ligne n’a pas de quantité lue : clique ✎ pour la saisir.');
  await champ(page, 'siret').locator('[data-role="donnee-manquante"] button').click();
  await capturer(page, '12-donnee-manquante', champ(page, 'siret'));
});

test('13 base sans la correction à la main : la fiche se lit, les crayons sont grisés avec la raison', async ({ page }) => {
  await ouvrir(page, { sansBase: true });
  await expect(champ(page, 'numero')).toContainText('FA-2026-0412');
  await expect(bloc(page, 'lignes').locator('tbody tr')).toHaveCount(6);
  await expect(page.locator('[data-action="corriger"]')).toHaveCount(0);
  const grises = bloc(page, 'champs').locator('[data-role="crayon-grise"]');
  await expect(grises).toHaveCount(8);
  await expect(grises.first().locator('[role="tooltip"]')).toHaveText('Pas encore possible avec cette base.');
  await expect(bloc(page, 'lignes').locator('[data-role="crayon-grise"]')).toHaveCount(6);
  await expect(page.locator('[data-action="ajouter-ligne"]')).toHaveCount(0);
  await expect(bloc(page, 'historique').locator('summary')).toHaveText('Corrections');
  await grises.nth(1).click();
  await capturer(page, '13-base-pas-a-jour', bloc(page, 'champs'));
});

test('13 refus de la porte : sa phrase sous le champ, la saisie reste ; historique en panne : la fiche reste', async ({ page }) => {
  await ouvrir(page, { refus: { code: 'facture_archivee', message: 'Facture archivée.' }, historiqueEnPanne: true });
  await expect(bloc(page, 'historique').locator('[data-etat="historique-illisible"]')).toHaveCount(1);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  await expect(champ(page, 'numero').locator('[data-erreur="correction"]')).toHaveText('Cette facture a changé : recharge la page.');
  await expect(saisie(page, 'numero')).toHaveValue('X-1');
  await capturer(page, '13b-refus', champ(page, 'numero'));
});

test('14 Réglages > Achats : « Exporter les corrections » télécharge tout l’historique', async ({ page }) => {
  const historique = [{ correction_id: 'co-a', facture_id: 'a1', ligne_id: null, champ: 'numero', valeur_lue: 'FA-2026-0412', valeur: 'FA-2026-0413', genre: 'correction', en_vigueur: true, qui: 'test@exemple.example', quand: '2026-12-11T09:00:00Z', par_ou: 'ecran', lot_id: null, fournisseur: 'Point Q Matériaux', rang: 1 }];
  await ouvrir(page, { historique });
  await page.evaluate(() => { location.hash = '#/reglages'; });
  await attendreCalme(page);
  await ouvrirSectionReglages(page, 'Achats');
  await page.locator('[data-role="sauvegardes-separees"]').click();
  const bouton = page.locator('[data-action="exporter-corrections"]');
  const [fichier] = await Promise.all([page.waitForEvent('download'), bouton.click()]);
  expect(fichier.suggestedFilename()).toMatch(/^corrections-factures-\d{4}-\d{2}-\d{2}\.csv$/);
  const texte = await readFile(await fichier.path(), 'utf8');
  for (const t of ['Lu sur la facture', 'FA-2026-0412', 'FA-2026-0413', 'écran']) expect(texte).toContain(t);
  await capturer(page, '14-export-corrections', page.locator('#reglages-export-achatsfactures'), 240);
});

test('15 après une correction la fiche est relue et la liste montre la même valeur', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('FA-2026-0999');
  await enregistrer(page);
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('FA-2026-0999');
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('[data-facture="a1"]').first()).toContainText('FA-2026-0999');
});

test('16 thème sombre : les crayons, la saisie et l’avertissement se lisent ; aucun défilement horizontal', async ({ page }) => {
  await ouvrir(page, { a1: { montant_ht: 650 } });
  await crayonChamp(page, 'montant_ht').click();
  await saisie(page, 'montant_ht').fill('660');
  await enregistrer(page);
  await expect(page.locator('[data-role="avertissements-correction"]')).toBeVisible();
  await crayonLigne(page, 1).click();
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  // La saisie d'une ligne tient dans le panneau, sans tableau coupé.
  expect(await bloc(page, 'lignes').locator('.zone-tableau').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await capturer(page, '16-sombre-saisie-ligne', page.locator('[data-role="saisie-ligne"]'));
  await capturer(page, '16b-sombre-avertissement', page.locator('[data-role="avertissements-correction"]'));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, '16c-clair-saisie-ligne', page.locator('[data-role="saisie-ligne"]'));
  await capturer(page, '16d-clair-avertissement', page.locator('[data-role="avertissements-correction"]'));
});
