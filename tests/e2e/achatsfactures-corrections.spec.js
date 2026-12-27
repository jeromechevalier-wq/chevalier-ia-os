// M16 écran (11/12/2026) : corriger à la main ce qui a été lu sur une facture. Un test par critère du brief (le nom commence par son numéro).
// Aucun réseau réel : un faux réseau (window.__accesBase) imite les vues de 074 / 075 et les gestes de la porte. Données inventées, dépôt public. Ordinateur seulement.
// Captures de recette (900 px, sans le menu) écrites seulement si CAPTURES_M16 est donné, hors du dépôt.
import { readFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, attendreCalme, ouvrirSectionReglages, masquerMenu } from './outils.js';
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

/**
 * `options` : { a1 (champs de la facture), lignes, historique, sansBase (base sans la correction), ajoutAbsent, discussions, doublons, refus: { code, message, statut }, historiqueEnPanne, avecAjout (la base sait ajouter une ligne),
 * LF-a : natures ({ <article> : { nature, origine, raison } } : la vue v_articles_nature ; null = vue absente), rapprochements, references (articles internes), refusNature ({ code, message }),
 * LF-d : liens (lignes de la vue v_factures_liens_articles ; null = vue absente ; 'panne') }.
 */
async function poser(page, options = {}) {
  if (options.avecAjout) await page.addInitScript(() => { window.__ajoutDeLigne = true; });
  await page.addInitScript(({ liste: facturesDepart, chantiers, agences, fournisseurs, lignes, historique, sansBase, ajoutAbsent, discussions, doublons, refus, historiqueEnPanne, natures, rapprochements, references, refusNature, liens }) => {
    const faux = { factures: facturesDepart, lignes, historique, discussions, doublons, refus, siret: null, saisi: false, natures, rapprochements, references, refusNature, liens };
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
      // Relecture lente après une écriture (tests « relecture lente ») : chaque lecture attend `__lenteurRelecture` ms dès qu'un appel `/action/` a eu lieu (geste ou étiquette).
      if (window.__lenteurRelecture && window.__appels.some((a) => a.chemin.startsWith('/action/'))) await new Promise((r) => setTimeout(r, window.__lenteurRelecture));
      // LF-a : la case « Article » du crayon (porte `suggestions_articles`, étape `choisir_nature`) ; le choix d'une personne gagne dans la vue.
      if (u.pathname === '/action/suggestions_articles') {
        if (faux.refusNature) return rep({ code: faux.refusNature.code, message: faux.refusNature.message }, faux.refusNature.statut ?? 409);
        (faux.natures ??= {})[corps.article_id] = { nature: corps.nature, origine: 'personne', raison: null };
        return rep({ ok: true, article_id: corps.article_id, nature: corps.nature, inchange: false });
      }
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
      if (vue === 'v_articles_nature') return faux.natures ? rangs(filtre(Object.entries(faux.natures).map(([id, x]) => ({ article_fournisseur_id: id, ...x })), u)) : absente();
      if (vue === 'rapprochements_articles') return rangs(filtre(faux.rapprochements, u));
      // LF-d : la vue de 114 (une ligne par facture : lignes, reliées, non reliées, raison) ; `liens` absent = base sans 114 (vue inconnue) ; 'panne' = lecture en échec.
      if (vue === 'v_factures_liens_articles') return faux.liens === 'panne' ? rep({ message: 'panne' }, 500) : faux.liens ? rangs(filtre(faux.liens, u)) : absente();
      if (vue === 'articles_reference') return rangs(filtre(faux.references, u));
      if (vue === 'chantiers') return window.__chantiersEnPanne ? rep({ message: 'panne' }, 500) : rangs(filtre(chantiers, u)); // « Réessayer » des listes (test 3a)
      if (vue === 'etablissements_fournisseur') return rangs(agences);
      if (vue === 'fournisseurs') return rangs(fournisseurs);
      if (vue === 'ibans_confirmes') return rangs([]);
      if (vue === 'rpc/lister_favoris_os') return rep([]);
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      return absente();
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { liste: factures(options.a1), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, lignes: options.lignes ?? LIGNES(), historique: options.historique ?? [], sansBase: false, ajoutAbsent: false, discussions: [], doublons: [], refus: null, historiqueEnPanne: false,
    natures: null, rapprochements: [], references: [], refusNature: null, liens: null, ...Object.fromEntries(Object.entries(options).filter(([k]) => !['a1', 'lignes', 'historique'].includes(k))) });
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

// 22/12/2026 (plus de « Remettre » dans l'historique) : sur un champ corrigé, « Remettre cette valeur » se voit dès l'ouverture du crayon, sans vider la case (comme le Prévisionnel).
test('3 sur un champ déjà corrigé, « Remettre cette valeur » se voit dès l’ouverture du crayon et écrit le retour à la valeur lue', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  await crayonChamp(page, 'numero').click();
  await expect(saisie(page, 'numero')).toHaveValue('X-1');
  const suggestion = page.locator('[data-role="suggestion"][data-pour="numero"]');
  await expect(suggestion).toContainText('Lu sur la facture : FA-2026-0412');
  await expect(suggestion.locator('[data-action="remettre-valeur"]')).toHaveText('Remettre cette valeur');
  await capturer(page, '03b-champ-corrige-remettre-visible', champ(page, 'numero'));
  await suggestion.locator('[data-action="remettre-valeur"]').click();
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('FA-2026-0412');
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'revenir_valeur_lue', facture_id: 'a1', champ: 'numero' });
});

// 22/12/2026 : un crayon ouvert juste après « Enregistrer », pendant que la fiche est relue, montrait l'ANCIENNE valeur (et l'enregistrer annulait la correction).
// La page reste occupée (crayons grisés) jusqu'à la fin de la relecture ; le crayon rouvert montre la valeur corrigée.
test('3 relecture lente après « Enregistrer » : crayons grisés pendant la relecture, puis le crayon rouvert montre la valeur corrigée', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__lenteurRelecture = 800; });
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  await expect(crayonChamp(page, 'numero')).toBeDisabled();
  await expect(crayonChamp(page, 'numero')).toBeEnabled({ timeout: 15000 });
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('X-1');
  await crayonChamp(page, 'numero').click();
  await expect(saisie(page, 'numero')).toHaveValue('X-1');
});

// Relecture Fable de la PR 1311, a : pendant la relecture, « Réessayer » des listes est grisé (une 2e lecture arrêterait la première et rouvrirait la course) ;
// et la page n'est libérée qu'à la fin de la DERNIÈRE lecture.
test('3a relecture lente : « Réessayer » des listes grisé pendant la relecture ; ensuite le crayon rouvert montre la valeur corrigée', async ({ page }) => {
  await page.addInitScript(() => { window.__chantiersEnPanne = true; });
  await ouvrir(page);
  const reessayer = page.locator('[data-action="reessayer-listes"]');
  await expect(reessayer).toBeEnabled();
  await page.evaluate(() => { window.__lenteurRelecture = 800; });
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  await expect(reessayer).toBeDisabled();
  await expect(crayonChamp(page, 'numero')).toBeDisabled();
  await expect(crayonChamp(page, 'numero')).toBeEnabled({ timeout: 20000 });
  await expect(reessayer).toBeEnabled();
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('X-1');
  await crayonChamp(page, 'numero').click();
  await expect(saisie(page, 'numero')).toHaveValue('X-1');
});

// Relecture Fable de la PR 1311, b : la page n'est jamais éteinte sans fin. Au-delà du plafond, elle est rendue avec une phrase et « Réessayer » ; la correction est enregistrée.
test('3b relecture qui dépasse son plafond : la page redevient utilisable, phrase claire et « Réessayer » ; rien de perdu', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__lenteurRelecture = 4000; window.__delaiRelectureMaxMs = 800; });
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  const avis = page.locator('[data-etat="relecture-longue"]');
  await expect(avis).toContainText('La page met trop de temps à se relire', { timeout: 8000 });
  await expect(crayonChamp(page, 'numero')).toBeEnabled();
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'corriger_champ', facture_id: 'a1', champ: 'numero', valeur: 'X-1' });
  await page.evaluate(() => { window.__lenteurRelecture = 0; });
  await avis.locator('[data-action="reessayer-relecture"]').click();
  await expect(avis).toHaveCount(0);
  await expect(champ(page, 'numero').locator('.valeur-lue')).toHaveText('X-1');
});

// Relecture Fable de la PR 1314 (constat 1) : après le plafond, la page montre encore l'ancienne facture. Un crayon ouvert alors, puis la lecture en retard qui arrive,
// puis Entrée sans rien changer : rien n'est écrit (avant : l'ancienne valeur repartait et annulait la correction).
for (const [nom, champCorrige, avant, apres, changer] of [
  ['numéro', 'numero', 'FA-2026-0412', 'X-1', (page) => saisie(page, 'numero').fill('X-1')],
  ['type (Facture / Avoir)', 'type_document', 'facture', 'avoir', (page) => saisie(page, 'type_document').selectOption('avoir')],
]) {
  test(`3c ${nom} : crayon ouvert après le plafond, lecture en retard arrivée, Entrée sans rien changer : aucune seconde écriture, la correction reste`, async ({ page }) => {
    await ouvrir(page);
    await page.evaluate(() => { window.__lenteurRelecture = 1000; window.__delaiRelectureMaxMs = 500; });
    await crayonChamp(page, champCorrige).click();
    await changer(page);
    await enregistrer(page);
    const avis = page.locator('[data-etat="relecture-longue"]');
    await expect(avis).toBeVisible({ timeout: 8000 });
    await crayonChamp(page, champCorrige).click();
    await expect(saisie(page, champCorrige)).toHaveValue(avant); // l'ancienne facture est encore affichée
    await expect(avis).toHaveCount(0, { timeout: 30000 }); // la lecture en retard est arrivée
    await saisie(page, champCorrige).press('Enter');
    await expect(saisie(page, champCorrige)).toHaveCount(0);
    expect((await gestes(page)).filter((g) => g.nom === 'corriger_champ')).toEqual([{ nom: 'corriger_champ', facture_id: 'a1', champ: champCorrige, valeur: apres }]);
    await crayonChamp(page, champCorrige).click();
    await expect(saisie(page, champCorrige)).toHaveValue(apres);
  });
}

test('3 le type (Facture / Avoir) corrigé a aussi « Remettre cette valeur » ; un champ jamais corrigé n’en a pas', async ({ page }) => {
  await ouvrir(page);
  await crayonChamp(page, 'type_document').click();
  await expect(page.locator('[data-role="suggestion"][data-pour="type_document"] [data-action="remettre-valeur"]')).toHaveCount(0);
  await saisie(page, 'type_document').selectOption('avoir');
  await enregistrer(page);
  await crayonChamp(page, 'type_document').click();
  const suggestion = page.locator('[data-role="suggestion"][data-pour="type_document"]');
  await expect(suggestion).toContainText('Lu sur la facture : Facture');
  await suggestion.locator('[data-action="remettre-valeur"]').click();
  expect((await gestes(page)).at(-1)).toEqual({ nom: 'revenir_valeur_lue', facture_id: 'a1', champ: 'type_document' });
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
  await expect(rang(page, 6).locator('[data-role="ligne-ignoree"] [role="tooltip"]')).toHaveText('Cette ligne est vide : elle sera ignorée dans les prix et dans les hausses.');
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

// A4 « fiche sans Rouvrir » (22/12/2026, FS-6, dessin page 05) : sur une facture qui compte, le numéro (comme le fournisseur, le SIREN, le SIRET et le type) se corrige
// directement, avec l'avertissement dans la case ; seuls le code et l'unité d'une ligne demandent encore de rouvrir (jusqu'à B1b).
test('8 FS-6 facture qui compte : le numéro s’ouvre directement avec l’avertissement ; un prix se corrige après confirmation ; le code d’une ligne demande encore de rouvrir', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' } });
  await crayonChamp(page, 'numero').click();
  await expect(champ(page, 'numero').locator('[data-role="a-rouvrir"]')).toHaveCount(0);
  await expect(saisie(page, 'numero')).toBeEnabled();
  await expect(champ(page, 'numero').locator('[data-role="avertissement-compte"]')).toHaveText(/Cette facture compte déjà : les hausses et le suivi du chantier seront recalculés\./);
  await capturer(page, '08-acceptee-numero-direct', champ(page, 'numero'));
  await page.locator('[data-action="annuler-correction"]').click();
  await crayonLigne(page, 5).click();
  await expect(saisie(page, 'ligne_reference')).toBeDisabled();
  await expect(page.locator('[data-role="saisie-ligne"] [data-role="a-rouvrir"]')).toContainText(/rouvre d’abord la facture\./);
  await expect(page.locator('[data-role="saisie-ligne"] [data-role="avertissement-compte"]')).toHaveCount(1);
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  await enregistrer(page);
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Tu confirmes la correction ?'); // relecture Fable PR 1340 : la phrase « compte déjà » est dans la case, pas répétée ici
  await expect(fenetre).not.toContainText('Cette facture compte déjà');
  expect(await gestes(page)).toEqual([]);
  await capturer(page, '08b-acceptee-confirmation', null, 270);
  await fenetre.getByRole('button', { name: 'Oui, corriger' }).click();
  await expect(rang(page, 5)).toContainText('90,00');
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
  const agence = bloc(page, 'champs').locator('[data-role="case-agence"]'); // A4 : le champ est dans la case « Agence » de « La facture »
  await expect(agence).toContainText(/Agence Nord/);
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
  await expect(agence).toContainText(/Agence Centre/);
  await capturer(page, '10-siren-saisi', controle);
});

// 22/12/2026 (décision du propriétaire : « l'historique montre ce qui s'est passé ») : plus de « Remettre la valeur lue » ni « Annuler pour ces N lignes » dans l'historique des corrections.
// Ce test cliquait « Remettre la valeur lue » dans l'historique : il vérifie maintenant que l'historique garde toutes ses lignes (dont une correction remise à la valeur lue) sans aucun bouton.
test('11 H2 / H4 historique replié : tableau, correction annulée marquée, anciennes corrections en « – ⓘ », aucun bouton « Remettre » ni « Annuler » dans l’historique', async ({ page }) => {
  const historique = [{ correction_id: 'vieux', facture_id: 'a1', ligne_id: null, champ: 'montant_ttc', valeur_lue: null, valeur: '720', genre: 'correction', en_vigueur: false, qui: null, quand: null, par_ou: null, lot_id: null, fournisseur: null, rang: 0 },
    { correction_id: 'c-num', facture_id: 'a1', ligne_id: null, champ: 'numero', valeur_lue: 'FA-2026-0412', valeur: 'X-0', genre: 'correction', en_vigueur: false, qui: 'test@exemple.example', quand: '2026-12-01T09:00:00.000Z', par_ou: 'ecran', lot_id: null, fournisseur: null, rang: 1 },
    { correction_id: 'r-num', facture_id: 'a1', ligne_id: null, champ: 'numero', valeur_lue: 'FA-2026-0412', valeur: 'FA-2026-0412', genre: 'retour_lue', en_vigueur: false, qui: 'test@exemple.example', quand: '2026-12-02T09:00:00.000Z', par_ou: 'ecran', lot_id: null, fournisseur: null, rang: 2 }];
  await ouvrir(page, { historique });
  await crayonChamp(page, 'numero').click();
  await saisie(page, 'numero').fill('X-1');
  await enregistrer(page);
  const h = bloc(page, 'historique');
  await expect(h.locator('summary')).toHaveText('Corrections (4)');
  await h.locator('summary').click();
  await expect(h.locator('tbody tr')).toHaveCount(4);
  await expect(h.locator('tr[data-correction="vieux"] [data-role="donnee-manquante"]').first()).toBeVisible();
  await expect(h.locator('tr[data-correction="c-num"]')).toContainText('(remis à la valeur lue)');
  await expect(h.locator('tr[data-correction="r-num"]')).toContainText('remis à la valeur lue');
  await expect(h.locator('tbody tr').first()).toContainText('X-1');
  await expect(h.locator('[data-action="historique-remettre"], [data-action="historique-annuler-lot"]')).toHaveCount(0);
  await expect(h.locator('tbody').getByRole('button', { name: /Remettre|Annuler|Défaire/ })).toHaveCount(0);   // seuls les ⓘ des « – ⓘ » restent des boutons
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
  await ouvrir(page, { refus: { code: 'deja_traitee', message: 'Déjà traitée.' }, historiqueEnPanne: true });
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

// ------------------------------------------------------------------ LF-a (16/12/2026) : étiquette « Article », case « Article » du crayon ; plus jamais « Frais » ni « Charge » à l'écran.
/** Les 6 lignes de 100 € reliées à leurs articles : les quatre premières au même article (étiquette répétée), la 6e (« Transport ») n'est pas un article. */
const LIGNES_ARTICLES = () => LIGNES().map((l) => ({ ...l, article_fournisseur_id: l.position <= 4 ? 'art-ci' : l.position === 5 ? 'art-sa' : 'art-tr' }));
const NATURES = (transport = { nature: 'frais', origine: 'regle', raison: 'libellé de frais : « transport »' }) => ({
  'art-ci': { nature: 'article', origine: null, raison: null }, 'art-sa': { nature: 'article', origine: null, raison: null }, 'art-tr': transport });
const choixNature = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/suggestions_articles').map((a) => a.corps));
const etiquettes = (page) => bloc(page, 'lignes').locator('[data-role="etiquette-article"]');
/** Mots de stockage jamais montrés : mots ENTIERS (lettres accentuées comprises : « Télécharge » ou « Chargement » ne comptent pas). */
const MOTS_CACHES = /(?<!\p{L})(frais|charges?)(?!\p{L})/iu;
async function sansMotsCaches(zone) {
  const texte = await zone.evaluate((e) => [e.innerText, ...[...e.querySelectorAll('[role="tooltip"], [title], [aria-label]')].map((x) => `${x.textContent} ${x.getAttribute('title') ?? ''} ${x.getAttribute('aria-label') ?? ''}`)].join(' '));
  expect(texte).not.toMatch(MOTS_CACHES);
  expect(texte).not.toContain('C’est un article');
}
/** Captures de la recette LF-a : 900 px de large, sans le menu, hors du dépôt (seulement si CAPTURES_LFA est donné). */
async function capturerLfa(page, nom, cible) {
  if (!process.env.CAPTURES_LFA) return;
  if (cible) await cible.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.mouse.move(0, 0);
  const largeur = await page.evaluate(() => document.documentElement.clientWidth);
  await page.screenshot({ path: `${process.env.CAPTURES_LFA}/${nom}.png`, clip: { x: Math.max(0, largeur - 900), y: 0, width: Math.min(900, largeur), height: 900 }, animations: 'disabled' });
}

test('A-1 une ligne d’article porte l’étiquette grise « Article » (même répétée) ; une ligne qui n’est pas un article n’a rien (ni mot, ni ⓘ, ni bouton, ni gris) et compte dans le total', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await expect(etiquettes(page)).toHaveCount(5);
  for (const n of [1, 2, 3, 4, 5]) await expect(rang(page, n).locator('td[data-libelle="Désignation"] [data-role="etiquette-article"]')).toHaveText('Article');
  const transport = rang(page, 6);
  await expect(transport.locator('td[data-libelle="Désignation"]')).toHaveText('Transport');
  await expect(transport.locator('td[data-libelle="Désignation"]').locator('[data-role="etiquette-article"], [data-role="info"], button')).toHaveCount(0);
  await expect(transport).not.toHaveClass(/ligne-vide/);
  await expect(transport.locator('td[data-libelle="Total HT"]')).toContainText('100,00');
  await expect(bloc(page, 'lignes').locator('[data-role="etat-etiquettes"], [data-role="nature-ligne"], [data-action="cest-un-article"]')).toHaveCount(0);
  await expect(champ(page, 'ht')).toContainText('600,00');
  const pilule = await etiquettes(page).first().evaluate((e) => { const c = getComputedStyle(e); return { fond: c.backgroundColor, rayon: parseFloat(c.borderTopLeftRadius), taille: parseFloat(c.fontSize) }; });
  expect(pilule.fond).not.toBe('rgba(0, 0, 0, 0)');
  expect(pilule.rayon).toBeGreaterThan(4);
  expect(pilule.taille).toBeLessThanOrEqual(12);
  await sansMotsCaches(bloc(page, 'lignes'));
});

test('A-8 l’étiquette se lit en clair et en sombre (le mot porte le sens)', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES() });
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    const c = await etiquettes(page).first().evaluate((e) => { const s = getComputedStyle(e); return [s.color, s.backgroundColor]; });
    expect(c[0]).not.toBe(c[1]);
    await expect(etiquettes(page).first()).toBeVisible();
    await capturerLfa(page, `A8-tableau-${theme}`, bloc(page, 'lignes'));
  }
});

test('A-2 « Étiquette « Article » : – ⓘ » quand on ne peut pas dire si une ligne est un article (aucune ligne reliée, une ligne non reliée, lecture en panne) ; jamais quand tout est lu', async ({ page }) => {
  await ouvrir(page); // lignes reliées à aucun article
  const etat = bloc(page, 'lignes').locator('[data-role="etat-etiquettes"]');
  await expect(etat).toHaveCount(1);
  await expect(etat).toContainText('Étiquette « Article » :');
  await expect(etat.locator('[data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.');
  await expect(etiquettes(page)).toHaveCount(0);
  await bloc(page, 'lignes').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await etat.locator('[data-role="donnee-manquante"] button').click();
  await capturerLfa(page, 'A2-ligne-etat-bulle', null); // déjà centré : la bulle reste au bon endroit
  await expect(bloc(page, 'lignes').locator('tbody tr')).toHaveCount(6);
});

test('A-2 une ligne non reliée sur six : la bulle le dit au singulier ; vue illisible : « recharge la page »', async ({ page }) => {
  const lignes = LIGNES_ARTICLES();
  lignes[5].article_fournisseur_id = null;
  await ouvrir(page, { lignes, natures: NATURES() });
  const etat = bloc(page, 'lignes').locator('[data-role="etat-etiquettes"]');
  await expect(etat.locator('[role="tooltip"]')).toHaveText('1 ligne de cette facture n’est reliée à aucun article : pour elle, on ne peut pas dire si c’est un article.');
  await expect(etiquettes(page)).toHaveCount(5);
  await crayonLigne(page, 6).click();
  await expect(page.locator('[data-role="rangee-etiquette"] [data-role="donnee-manquante"] [role="tooltip"]')).toHaveText('Cette ligne n’est reliée à aucun article.');
  await expect(page.locator('[data-role="saisie-etiquette"]')).toHaveCount(0);
});

test('A-2 vue des étiquettes illisible : la ligne d’état dit « recharge la page », aucune étiquette, le tableau reste', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: null });
  await expect(bloc(page, 'lignes').locator('[data-role="etat-etiquettes"] [role="tooltip"]')).toHaveText('Les étiquettes n’ont pas pu être lues : recharge la page.');
  await expect(etiquettes(page)).toHaveCount(0);
  await expect(bloc(page, 'lignes').locator('tbody tr')).toHaveCount(6);
});

test('A-3 A-4 case décochée : la raison du tri sans les mots cachés ; cocher puis « Enregistrer » : UN appel, sans confirmation, message court, l’étiquette apparaît, le total ne bouge pas', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await crayonLigne(page, 6).click();
  const rangee = page.locator('[data-role="rangee-etiquette"]');
  await expect(page.locator('[data-role="saisie-ligne"] [data-case-ligne]')).toHaveCount(8); // la fenêtre d'aujourd'hui, inchangée
  await expect(rangee).toContainText('Étiquette');
  await expect(page.locator('[data-role="saisie-etiquette"]')).not.toBeChecked();
  await expect(rangee.locator('[data-role="raison-sans-etiquette"]')).toHaveText('Pas un article d’après le tri automatique : la désignation commence par « transport ».');
  await expect(rangee.locator('[data-role="etiquette-portee"]')).toHaveText('Le choix vaut pour cette ligne sur toutes les factures de ce fournisseur.');
  expect(await rangee.innerText()).not.toMatch(/\b(null|undefined)\b/);
  await sansMotsCaches(page.locator('[data-role="saisie-ligne"]'));
  await capturerLfa(page, 'A3-crayon-case-decochee-raison', page.locator('[data-role="saisie-ligne"]'));
  await page.locator('[data-role="saisie-etiquette"]').check();
  await expect(rangee.locator('[data-role="raison-sans-etiquette"]')).toHaveCount(0);
  await enregistrer(page);
  await expect(page.getByText('Étiquette « Article » posée.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-role="saisie-ligne"]')).toHaveCount(0);
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(1);
  await expect(etiquettes(page)).toHaveCount(6);
  await expect(champ(page, 'ht')).toContainText('600,00');
  expect(await gestes(page)).toEqual([]);
  expect(await choixNature(page)).toEqual([{ etape: 'choisir_nature', article_id: 'art-tr', nature: 'article' }]);
});

test('A-3 A-4 case cochée puis décochée + Entrée : l’étiquette part de TOUTES les lignes du même article ; case inchangée : rien n’est envoyé', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await crayonLigne(page, 2).click();
  const coche = page.locator('[data-role="saisie-etiquette"]');
  await expect(coche).toBeChecked();
  await expect(page.locator('[data-role="rangee-etiquette"] .etiquette-article')).toHaveText('Article');
  await capturerLfa(page, 'A3-crayon-case-cochee', page.locator('[data-role="saisie-ligne"]'));
  await enregistrer(page); // case inchangée
  await expect(page.locator('[data-role="saisie-ligne"]')).toHaveCount(0);
  expect(await choixNature(page)).toEqual([]);
  await crayonLigne(page, 2).click();
  await coche.uncheck();
  await coche.press('Enter');
  await expect(page.getByText('Étiquette « Article » retirée : la ligne compte seulement dans le total.')).toBeVisible();
  for (const n of [1, 2, 3, 4]) await expect(rang(page, n).locator('[data-role="etiquette-article"]')).toHaveCount(0);
  await expect(rang(page, 5).locator('[data-role="etiquette-article"]')).toHaveCount(1);
  await expect(champ(page, 'ht')).toContainText('600,00');
  expect(await choixNature(page)).toEqual([{ etape: 'choisir_nature', article_id: 'art-ci', nature: 'frais' }]);
  await sansMotsCaches(bloc(page, 'lignes'));
});

test('A-4 facture acceptée : la case seule part sans « Corriger une facture acceptée » ni « Rouvrir » ; fournisseur réglé « Autre chose » : cocher marche aussi', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' }, lignes: LIGNES_ARTICLES(),
    natures: NATURES({ nature: 'frais', origine: 'regle', raison: 'le fournisseur est réglé sur « Autre chose »' }) });
  await crayonLigne(page, 6).click();
  await expect(page.locator('[data-role="raison-sans-etiquette"]')).toHaveText('Pas un article : ce fournisseur est réglé sur « Autre chose » (fiche du fournisseur).');
  await expect(page.locator('[data-role="saisie-etiquette"]')).toBeEnabled();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await enregistrer(page);
  await expect(page.getByText('Étiquette « Article » posée.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(1); // le choix d'une personne gagne sur le réglage du fournisseur
  expect(await choixNature(page)).toEqual([{ etape: 'choisir_nature', article_id: 'art-tr', nature: 'article' }]);
});

test('A-5 case ET prix unitaire changés : l’étiquette part d’abord, puis la correction avec sa confirmation habituelle ; étiquette refusée : rien d’autre n’est envoyé', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' }, lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  await enregistrer(page);
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Tu confirmes la correction ?');
  expect(await choixNature(page)).toHaveLength(1); // l'étiquette est déjà partie
  expect(await gestes(page)).toEqual([]);
  await fenetre.getByRole('button', { name: 'Oui, corriger' }).click();
  await expect(rang(page, 6)).toContainText('90,00');
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(1);
  expect((await gestes(page)).map((g) => g.champ)).toEqual(['ligne_prix_unitaire_ht']);
});

// Relecture Fable de la PR 1311, c : l'étiquette posée puis la correction abandonnée : la page se relit « occupée » aussi (« Enregistrer » grisé), la saisie reste ouverte.
test('A-5c renoncer pendant une relecture lente : « Enregistrer » grisé le temps de la relecture, puis la saisie du prix est gardée', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' }, lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await page.evaluate(() => { window.__lenteurRelecture = 800; });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  await enregistrer(page);
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  const bouton = page.locator('[data-action="enregistrer-correction"]');
  await expect(bouton).toBeDisabled();
  await expect(bouton).toBeEnabled({ timeout: 20000 });
  await expect(saisie(page, 'ligne_prix_unitaire_ht')).toHaveValue('90');
  expect(await gestes(page)).toEqual([]);
});

test('A-5 renoncer : case cochée et prix changé, puis « Annuler » dans la question : un seul choix d’étiquette, aucune correction, la pilule posée, la saisie du prix gardée', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'acceptee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', chantier_id: 'c1' }, lignes: LIGNES_ARTICLES(), natures: NATURES() });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  await enregistrer(page);
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Tu confirmes la correction ?');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(fenetre).toHaveCount(0);
  await expect(saisie(page, 'ligne_prix_unitaire_ht')).toHaveValue('90');
  expect(await choixNature(page)).toHaveLength(1);
  expect(await gestes(page)).toEqual([]);
  await page.locator('[data-action="annuler-correction"]').click(); // la fenêtre de question a pris le focus : on ferme la saisie par son bouton
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(1); // la page a été relue : l'étiquette posée se voit
  await expect(rang(page, 6)).toContainText('100,00');
});

test('A-5 (relecture Fable) étiquette écrite puis correction refusée : la page est RELUE (l’étiquette se voit), l’erreur reste sous le prix', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES(), refus: { code: 'refus_essai', message: 'Refusé.' } });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await saisie(page, 'ligne_prix_unitaire_ht').fill('90');
  const lectures = () => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_articles_nature').length);
  const avant = await lectures();
  await enregistrer(page);
  await expect(page.locator('[data-erreur="ligne_prix_unitaire_ht"]')).toHaveText('Refusé.');
  await expect.poll(lectures).toBeGreaterThan(avant);
  expect(await choixNature(page)).toHaveLength(1);
  await expect(saisie(page, 'ligne_prix_unitaire_ht')).toHaveValue('90');
  // 22/12/2026 (relecture Fable de la PR 1311) : la relecture se fait page « occupée » (saisie grisée) ; on attend qu'elle soit finie avant « Échap ».
  await expect(saisie(page, 'ligne_prix_unitaire_ht')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(1);
});

test('A-5 A-6 refus de la porte : la phrase en rouge sous la case, la fenêtre reste ouverte avec la saisie, le tableau ne change pas, aucune correction envoyée', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES(), refusNature: { code: 'personne_obligatoire', message: 'Ce choix se fait par une personne, depuis l’écran.' } });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await saisie(page, 'ligne_designation').fill('Transport sur chantier');
  await enregistrer(page);
  const erreur = page.locator('[data-role="rangee-etiquette"] [data-erreur="etiquette"]');
  await expect(erreur).toHaveText('Ce choix se fait par une personne, depuis l’écran.');
  await expect(erreur).toHaveAttribute('role', 'alert');
  await expect(page.locator('[data-role="saisie-etiquette"]')).toBeChecked();
  await expect(saisie(page, 'ligne_designation')).toHaveValue('Transport sur chantier');
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(0);
  expect(await gestes(page)).toEqual([]);
  await capturerLfa(page, 'A6-refus-en-rouge', page.locator('[data-role="saisie-ligne"]'));
});

test('A-6 refus sans phrase (panne réseau) : le repli « Le changement n’a pas pu être fait. »', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES(), refusNature: { code: 'reseau', message: 'Failed to fetch', statut: 500 } });
  await crayonLigne(page, 6).click();
  await page.locator('[data-role="saisie-etiquette"]').check();
  await enregistrer(page);
  await expect(page.locator('[data-erreur="etiquette"]')).toHaveText('Le changement n’a pas pu être fait.');
});

test('A-9 article rangé dans un article interne : case cochée grisée, avec le nom de l’article interne ; suggestion en attente sans nom lisible : la phrase générale', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES(),
    rapprochements: [{ article_fournisseur_id: 'art-ci', article_reference_id: 'ref1', valide_le: '2026-12-01T10:00:00Z' }, { article_fournisseur_id: 'art-sa', article_reference_id: 'ref-inconnu', valide_le: null, suggere_par_ia: true }],
    references: [{ id: 'ref1', nom: 'Ciment 25 kg' }] });
  await crayonLigne(page, 1).click();
  const coche = page.locator('[data-role="saisie-etiquette"]');
  await expect(coche).toBeChecked();
  await expect(coche).toBeDisabled();
  await expect(page.locator('[data-role="etiquette-rapprochee"]')).toHaveText('Cet article est rapproché de « Ciment 25 kg » : défais d’abord ce rapprochement, puis retire l’étiquette.');
  await page.keyboard.press('Escape');
  await crayonLigne(page, 5).click();
  await expect(coche).toBeDisabled();
  await expect(page.locator('[data-role="etiquette-rapprochee"]')).toHaveText('Cet article est déjà rangé dans un article interne : défais d’abord ce rapprochement, puis retire l’étiquette.');
  await enregistrer(page);
  expect(await choixNature(page)).toEqual([]);
  await crayonLigne(page, 6).click(); // case décochée : toujours cochable
  await expect(coche).toBeEnabled();
});

test('A-12 aucun mot entier « frais » ni « charge » (ni « C’est un article ») : tableau, fenêtre du crayon cochée et décochée, raison de l’IA', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES({ nature: 'frais', origine: 'ia', raison: 'éco-contribution' }) });
  await sansMotsCaches(bloc(page, 'lignes'));
  await crayonLigne(page, 6).click();
  await expect(page.locator('[data-role="raison-sans-etiquette"]')).toHaveText('Pas un article d’après l’IA : éco-contribution.');
  await sansMotsCaches(page.locator('[data-role="saisie-ligne"]'));
  await page.keyboard.press('Escape');
  await crayonLigne(page, 1).click();
  await sansMotsCaches(page.locator('[data-role="saisie-ligne"]'));
  await sansMotsCaches(page.locator('[data-role="examiner"]'));
});

test('A-12 (relecture Fable) raison de l’IA qui contient le mot « frais » : la phrase seule, sans la raison', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_ARTICLES(), natures: NATURES({ nature: 'frais', origine: 'ia', raison: 'frais de port' }) });
  await crayonLigne(page, 6).click();
  await expect(page.locator('[data-role="raison-sans-etiquette"]')).toHaveText('Pas un article d’après l’IA.');
  await sansMotsCaches(page.locator('[data-role="saisie-ligne"]'));
});

// ------------------------------------------------------------------ LF-d (16/12/2026) : le tableau « Les lignes » plus lisible (dessin validé le 15/12) et la raison précise des lignes non reliées (vue de 114).
/** Une facture de matériaux comme le dessin : unités variées, une désignation très longue, une ligne sans unité, une éco-contribution sans quantité. Montants à 100 €. */
const DESIGNATION_LONGUE = 'SOUS STRUCTURE PIN AUTOCLAVE VERT RABOTEE 4 FACES 70X145MM 4,20M LIVREE PAR PAQUET DE DOUZE PLANCHES AVEC CALES ET FILM DE PROTECTION POUR STOCKAGE EXTERIEUR';
const LIGNES_LF = () => [
  ligne(1, { reference_fournisseur: '1107625', designation: DESIGNATION_LONGUE, quantite: 33.6, unite: 'ML', prix_unitaire_ht: 2.97619, montant_ht: 100, article_fournisseur_id: 'art-pin' }),
  ligne(2, { reference_fournisseur: '535132', designation: 'BOIS CONTRECOLLE PIN 140X140 EN 3ML', quantite: 3, unite: 'u', prix_unitaire_ht: 33.33, montant_ht: 100, article_fournisseur_id: 'art-bois' }),
  ligne(3, { reference_fournisseur: '1850663', designation: 'CHEVILLE LONGUE SACHET 10', quantite: 1, unite: 'U', prix_unitaire_ht: 100, montant_ht: 100, article_fournisseur_id: 'art-chev' }),
  ligne(4, { reference_fournisseur: '1423927', designation: 'TIREFOND ACIER BOITE 50', quantite: 1, unite: 'BT', prix_unitaire_ht: 100, montant_ht: 100, article_fournisseur_id: 'art-tire' }),
  ligne(5, { reference_fournisseur: '95454', designation: 'POUDRE A TRACER BLEU', quantite: 2, unite: null, prix_unitaire_ht: 50, montant_ht: 100, article_fournisseur_id: 'art-poudre' }),
  ligne(6, { reference_fournisseur: null, designation: 'ECO CONTRIBUTION', quantite: null, unite: null, prix_unitaire_ht: null, montant_ht: 100, article_fournisseur_id: 'art-eco' }),
];
const NATURES_LF = () => ({ 'art-pin': { nature: 'article', origine: null, raison: null }, 'art-bois': { nature: 'article', origine: null, raison: null }, 'art-chev': { nature: 'article', origine: null, raison: null },
  'art-tire': { nature: 'article', origine: null, raison: null }, 'art-poudre': { nature: 'article', origine: null, raison: null }, 'art-eco': { nature: 'frais', origine: 'regle', raison: 'ligne sans quantité ni prix unitaire' } });
/** L'extraction qui colle aux six lignes (empreinte des montants lus) : un bon de livraison sur les lignes 1 à 4, puis « Autres lignes » ; « Prix un. HT » imprimé sur la ligne 1. */
const EXTRACTION_LF = (avecPrixCatalogue = true) => ({ lignes_lues: [100, 100, 100, 100, 100, 100], bons: [{ type: 'BL', numero: '16836921-003', date: '2026-05-04', commande: null, chantier: 'dépôt', premiere_ligne: 1, derniere_ligne: 4 }],
  ...(avecPrixCatalogue ? { prix_catalogue: { 1: 3.96825 } } : {}) });
const ouvrirLf = (page, options = {}) => ouvrir(page, { lignes: LIGNES_LF(), natures: NATURES_LF(), ...options, a1: { extraction: { ...EXTRACTION_LF(options.deuxPrix !== false) }, ...(options.a1 ?? {}) } });
/** La couleur que donne une variable du thème, lue sur une case témoin (clair ou sombre, selon le thème en cours). */
const couleurTheme = (page, variable) => page.evaluate((v) => { const e = document.createElement('span'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }, variable);
// La fiche se redessine juste après son premier affichage : une case trouvée puis retirée de la page a des styles VIDES. On ne lit que sur une case encore à l'écran, sinon on la reprend.
const styleDe = async (loc, props) => {
  let lu = null;
  await expect.poll(async () => (lu = await loc.evaluate((e, ps) => (e.isConnected ? Object.fromEntries(ps.map((p) => [p, getComputedStyle(e)[p]])) : null), props)) !== null).toBe(true);
  return lu;
};
/** Captures de la recette LF-d : 900 px de large, la barre latérale rognée (le panneau de la facture est à droite), hors du dépôt (seulement si CAPTURES_LFD est donné). */
async function capturerLfd(page, nom, cible, hauteur = 760) {
  if (!process.env.CAPTURES_LFD) return;
  if (cible) await cible.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await page.mouse.move(0, 0);
  const largeur = await page.evaluate(() => document.documentElement.clientWidth);
  await page.screenshot({ path: `${process.env.CAPTURES_LFD}/${nom}.png`, clip: { x: Math.max(0, largeur - 900), y: 0, width: Math.min(900, largeur), height: hauteur }, animations: 'disabled' });
}

test('LF-1 « Qté » écrit la quantité et l’unité une seule fois, traduite, sur une ligne ; code en majuscules sans « s » (« 4 PAL ») ; sans unité : le nombre puis l’ⓘ commun ; sans quantité : « – ⓘ » puis l’unité lue', async ({ page }) => {
  await ouvrir(page, { lignes: [...LIGNES_LF(), ligne(7, { designation: 'PALETTE CONSIGNEE', quantite: 4, unite: 'PAL', prix_unitaire_ht: 25, montant_ht: 100 }), ligne(8, { designation: 'BANDE ADHESIVE', quantite: null, unite: 'ML', montant_ht: 100 })], natures: NATURES_LF() });
  const qte = (n) => rang(page, n).locator('td[data-libelle="Qté"]');
  await expect(qte(1)).toHaveText('33,6 m');
  await expect(qte(2)).toHaveText('3 unités');
  await expect(qte(3)).toHaveText('1 unité');
  await expect(qte(4)).toHaveText('1 BT');
  await expect(qte(5)).toContainText('2');
  await expect(qte(5).locator('[role="tooltip"]')).toHaveText('Unité non lue sur la facture.');
  await expect(qte(6).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(qte(7)).toHaveText('4 PAL');
  await expect(qte(8).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  expect((await qte(8).innerText()).replace(/\s+/g, ' ').trim()).toMatch(/ m$/);
  for (const n of [1, 2]) expect((await styleDe(qte(n), ['whiteSpace'])).whiteSpace).toBe('nowrap');
});

test('LF-2 les cases de prix de ce tableau n’écrivent plus « / unité » : « 2,98 € » ; aucune case de prix ne contient « / »', async ({ page }) => {
  await ouvrirLf(page);
  await expect(rang(page, 1).locator('td[data-libelle="Prix net HT"]')).toHaveText(/^2,98\s€$/);
  await expect(rang(page, 1).locator('td[data-role="prix-catalogue"]')).toHaveText(/^3,97\s€$/);
  const prix = await bloc(page, 'lignes').locator('td.montant').allInnerTexts();
  expect(prix.length).toBeGreaterThan(6);
  for (const t of prix) expect(t).not.toContain('/');
  await expect(bloc(page, 'lignes').locator('[data-role="prix-unite"]')).toHaveCount(0);
});

test('LF-3 une désignation longue n’est jamais coupée (pas de « … », 3 lignes s’il le faut) ; l’étiquette « Article » la suit juste après le texte, sur sa dernière ligne', async ({ page }) => {
  await ouvrirLf(page);
  const texte = rang(page, 1).locator('[data-role="designation"]');
  await expect(texte).toContainText(DESIGNATION_LONGUE);
  const mesure = await texte.evaluate((e) => {
    const c = getComputedStyle(e);
    const r = document.createRange(); r.selectNodeContents(e.firstChild);
    const lignes = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    const p = e.querySelector('.etiquette-article').getBoundingClientRect();
    const rects = [...r.getClientRects()]; const derniere = rects[rects.length - 1];
    return { coupe: e.scrollHeight > e.clientHeight + 1 || c.webkitLineClamp !== 'none' && c.webkitLineClamp !== '', textOverflow: c.textOverflow, lignes, apresTexte: p.left >= derniere.right - 1 && Math.abs((p.top + p.bottom) / 2 - (derniere.top + derniere.bottom) / 2) < derniere.height };
  });
  expect(mesure.coupe).toBe(false);
  expect(mesure.textOverflow).not.toBe('ellipsis');
  expect(mesure.lignes).toBeGreaterThanOrEqual(3); // à cette largeur, la désignation de test tient sur 3 lignes : rien n'est caché
  expect(mesure.apresTexte).toBe(true);
  // Désignation courte : l'étiquette suit aussi le texte, sur la même ligne.
  const suitSurLaLigne = (n) => rang(page, n).locator('[data-role="designation"]').evaluate((t) => { const p = t.querySelector('.etiquette-article').getBoundingClientRect(); const r = document.createRange(); r.selectNodeContents(t.firstChild); const x = r.getBoundingClientRect(); return p.left >= x.right - 1 && Math.abs(p.top - x.top) < x.height; });
  expect(await suitSurLaLigne(3), 'menu affiché (au premier lancement)').toBe(true);
  await capturerLfd(page, 'LF3-designation-longue', bloc(page, 'lignes'));
  // Menu masqué, la colonne est plus large : la désignation de la ligne 2 tient sur une ligne avec son étiquette.
  await masquerMenu(page);
  await expect.poll(() => suitSurLaLigne(2)).toBe(true);
});

test('LF-4 texte du tableau à 13 px, 4 px en haut et en bas des cases ; le mode serré ne descend pas sous 12 px', async ({ page }) => {
  await ouvrirLf(page);
  const cas = rang(page, 2).locator('td[data-libelle="Désignation"]');
  const s = await styleDe(cas, ['fontSize', 'paddingTop', 'paddingBottom']);
  expect(s).toEqual({ fontSize: '13px', paddingTop: '4px', paddingBottom: '4px' });
  await bloc(page, 'lignes').locator('.zone-tableau').evaluate((e) => e.classList.add('tableau-serre', 'tableau-tres-serre'));
  for (const n of [1, 2, 6]) expect(parseFloat((await styleDe(rang(page, n).locator('td').nth(1), ['fontSize'])).fontSize)).toBeGreaterThanOrEqual(12);
});

test('LF-5 les titres de colonnes sont en petites capitales grises (le texte du DOM ne change pas)', async ({ page }) => {
  await ouvrirLf(page);
  const titres = bloc(page, 'lignes').locator('thead th:not(.corr-cellule)');
  expect(await titres.allTextContents()).toEqual(['Réf.', 'Désignation', 'Qté', 'Prix un. HT', 'Prix net HT', 'Total HT']);
  const s = await styleDe(titres.nth(1), ['textTransform', 'fontSize', 'color', 'letterSpacing']);
  expect(s.textTransform).toBe('uppercase');
  expect(s.fontSize).toBe('11px');
  expect(s.color).toBe(await couleurTheme(page, '--texte2'));
  expect(parseFloat(s.letterSpacing)).toBeGreaterThan(0);
});

test('LF-6 la Réf. est grise, en 12 px ; son « – ⓘ » reste', async ({ page }) => {
  await ouvrirLf(page);
  const s = await styleDe(rang(page, 1).locator('td[data-libelle="Réf."]'), ['color', 'fontSize']);
  expect(s).toEqual({ color: await couleurTheme(page, '--texte2'), fontSize: '12px' });
  await expect(rang(page, 6).locator('td[data-libelle="Réf."] [data-role="donnee-manquante"]')).toHaveCount(1);
});

test('LF-7 l’en-tête de chaque bon est une bande nette (fond, poids moyen, trait de 2 px au-dessus) ; « Autres lignes » après le dernier bon', async ({ page }) => {
  await ouvrirLf(page);
  const bons = bloc(page, 'lignes').locator('tr[data-role="bon"]');
  await expect(bons).toHaveText(['BL n° 16836921-003 · 04/05 · Chantier : dépôt', 'Autres lignes']);
  const s = await styleDe(bons.first().locator('th'), ['backgroundColor', 'borderTopWidth', 'borderTopStyle', 'fontWeight']);
  expect(s.backgroundColor).toBe(await page.evaluate(() => { const e = document.createElement('span'); e.style.backgroundColor = 'var(--survol)'; document.body.append(e); const c = getComputedStyle(e).backgroundColor; e.remove(); return c; }));
  expect([s.borderTopWidth, s.borderTopStyle, s.fontWeight]).toEqual(['2px', 'solid', '500']);
});

test('LF-8 « Prix un. HT » en gris, « Total HT » en poids moyen et couleur normale ; une seule colonne de prix : couleur normale', async ({ page }) => {
  await ouvrirLf(page);
  const texte = await couleurTheme(page, '--texte');
  expect((await styleDe(rang(page, 1).locator('td[data-role="prix-catalogue"]'), ['color'])).color).toBe(await couleurTheme(page, '--texte2'));
  expect(await styleDe(rang(page, 1).locator('td[data-libelle="Total HT"]'), ['color', 'fontWeight'])).toEqual({ color: texte, fontWeight: '500' });
  expect((await styleDe(rang(page, 1).locator('td[data-libelle="Prix net HT"]'), ['color'])).color).toBe(texte);
});

test('LF-8 une seule colonne de prix (« Prix unitaire HT ») : couleur normale', async ({ page }) => {
  await ouvrirLf(page, { deuxPrix: false });
  await expect(bloc(page, 'lignes').locator('thead th:not(.corr-cellule)')).toHaveText(['Réf.', 'Désignation', 'Qté', 'Prix unitaire HT', 'Total HT']);
  expect((await styleDe(rang(page, 2).locator('td[data-libelle="Prix unitaire HT"]'), ['color'])).color).toBe(await couleurTheme(page, '--texte'));
});

test('LF-9 rien n’est perdu : colonnes, crayon, « – ⓘ », étiquette « Article », lignes ajoutées ou ignorées, bons et « Autres lignes », tableau entier', async ({ page }) => {
  const lignes = [...LIGNES_LF(), ligne(7, { designation: 'Ligne vide lue', ligne_vide: true, montant_ht: null, quantite: null, prix_unitaire_ht: null }), ligne(8, { designation: 'Livraison saisie', ajoutee_a_la_main: true, quantite: 1, unite: null, montant_ht: 100 })];
  await ouvrir(page, { lignes, natures: NATURES_LF(), a1: { extraction: EXTRACTION_LF() } });
  await expect(bloc(page, 'lignes').locator('tbody tr[data-ligne]')).toHaveCount(8);
  await expect(bloc(page, 'lignes').locator('[data-action="corriger"]')).toHaveCount(8);
  await expect(bloc(page, 'lignes').locator('[data-role="etiquette-article"]')).toHaveCount(5);
  await expect(rang(page, 6).locator('[data-role="etiquette-article"]')).toHaveCount(0);
  await expect(rang(page, 6).locator('[data-role="donnee-manquante"]').first()).toBeVisible();
  await expect(rang(page, 7).locator('[data-role="ligne-ignoree"]')).toBeVisible();
  await expect(rang(page, 8).locator('[data-role="ligne-ajoutee"]')).toBeVisible();
  await expect(rang(page, 8).locator('td[data-libelle="Qté"] [role="tooltip"]')).toHaveCount(0); // une ligne ajoutée à la main sans unité : pas d'ⓘ par case
  expect(await bloc(page, 'lignes').locator('.zone-tableau').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test('LF-9 « Numéros de BL : – ⓘ » reste quand le fournisseur imprime des bons qui n’ont pas été relevés', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_LF(), natures: NATURES_LF(), a1: { extraction: { regle_fournisseur: 'simc' } } });
  await expect(bloc(page, 'lignes').locator('[data-role="bl-non-releve"]')).toContainText('Numéros de BL');
});

// La raison précise des lignes non reliées (vue de 114, lue en secours).
const NON_RELIEES = () => LIGNES_LF().map((l) => ({ ...l, article_fournisseur_id: null }));
const liens = (raison, n = 6) => [{ facture_id: 'a1', lignes: 6, lignes_reliees: 6 - n, lignes_non_reliees: n, raison }];
const bulleEtat = (page) => bloc(page, 'lignes').locator('[data-role="etat-etiquettes"] [role="tooltip"]');

test('LF-d raison (constat du 16/12 dans une maison) facture « à traiter » ancienne sans ligne reliée : « Étiquette « Article » : – ⓘ » avec la bulle générale, sans promesse de minutes', async ({ page }) => {
  await ouvrir(page, { lignes: NON_RELIEES(), natures: NATURES_LF(), liens: liens('en_attente'), a1: { extraction: EXTRACTION_LF(), created_at: '2026-11-20T08:00:00Z' } });
  const etat = bloc(page, 'lignes').locator('[data-role="etat-etiquettes"]');
  await expect(etat).toContainText('Étiquette « Article » :');
  await expect(etat.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(bulleEtat(page)).toHaveText('Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.');
  await expect(bloc(page, 'lignes').locator('[data-role="etiquette-article"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_factures_liens_articles').length)).toBe(1);
});

test('LF-d raison facture arrivée à l’instant : « dans quelques minutes : recharge la page »', async ({ page }) => {
  await ouvrir(page, { lignes: NON_RELIEES(), natures: NATURES_LF(), liens: liens('en_attente'), a1: { extraction: EXTRACTION_LF(), created_at: new Date().toISOString() } });
  await expect(bulleEtat(page)).toHaveText('Ces lignes vont être reliées à leurs articles dans quelques minutes : recharge la page.');
  await bloc(page, 'lignes').evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await bloc(page, 'lignes').locator('[data-role="etat-etiquettes"] [data-role="donnee-manquante"] button').click();
  await capturerLfd(page, 'LFd-bulle-raison', null, 560); // déjà en haut : la bulle reste à sa place
});

test('LF-d raison fournisseur pas encore connu', async ({ page }) => {
  await ouvrir(page, { lignes: NON_RELIEES(), natures: NATURES_LF(), liens: liens('fournisseur_inconnu') });
  await expect(bulleEtat(page)).toHaveText('Le fournisseur de cette facture n’est pas encore connu : ses lignes ne sont reliées à aucun article.');
});

test('LF-d raison ligne sans désignation (une ligne sur six) : la bulle précise remplace celle du singulier', async ({ page }) => {
  const lignes = LIGNES_LF();
  lignes[5] = { ...lignes[5], designation: null, article_fournisseur_id: null };
  await ouvrir(page, { lignes, natures: NATURES_LF(), liens: liens('ligne_sans_designation', 1) });
  await expect(bulleEtat(page)).toHaveText('Une ligne sans désignation ne peut pas être reliée à un article.');
  await expect(bloc(page, 'lignes').locator('[data-role="etiquette-article"]')).toHaveCount(5);
});

test('LF-d raison facture rejetée', async ({ page }) => {
  await ouvrir(page, { lignes: NON_RELIEES(), natures: NATURES_LF(), liens: liens('facture_rejetee') });
  await expect(bulleEtat(page)).toHaveText('Facture rejetée : ses lignes ne sont reliées à aucun article.');
  expect(await bulleEtat(page).textContent()).not.toMatch(/refus|accept/i);
});

test('LF-d raison vue absente (base sans 114) ou illisible : la bulle générale de LF-a ; tout est relié : la vue n’est pas lue', async ({ page }) => {
  await ouvrir(page, { lignes: NON_RELIEES(), natures: NATURES_LF(), liens: 'panne' });
  await expect(bulleEtat(page)).toHaveText('Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.');
  await expect(bloc(page, 'lignes').locator('tbody tr[data-ligne]')).toHaveCount(6);
});

test('LF-d raison toutes les lignes reliées : aucune ligne d’état, la vue des liens n’est pas lue', async ({ page }) => {
  await ouvrirLf(page, { liens: liens('en_attente') });
  await expect(bloc(page, 'lignes').locator('[data-role="etat-etiquettes"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_factures_liens_articles').length)).toBe(0);
});

test('LF-d captures du tableau en clair et en sombre (recette, rien d’autre)', async ({ page }) => {
  await ouvrirLf(page);
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await capturerLfd(page, `LFd-tableau-${theme}`, bloc(page, 'lignes'));
  }
});

// Relecture Fable de la PR 1231 (I2, 18/12/2026) : sur une facture REJETÉE, le crayon propose « Annuler le rejet » (jamais « Rouvrir » : l'ancienne porte vide l'agence et le chantier).
test('14 facture rejetée : le crayon du numéro dit « Annuler le rejet », la fenêtre de l’annulation s’ouvre, aucun appel à rouvrir ; l’agence et le chantier gardés ne bougent pas', async ({ page }) => {
  await ouvrir(page, { a1: { statut: 'refusee', date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', motif_refus: 'Erreur : mauvais montant.', chantier_id: 'c1', etablissement_id: 'ag1' } });
  await crayonChamp(page, 'numero').click();
  const bouton = champ(page, 'numero').locator('[data-action="rouvrir-pour-corriger"]');
  await expect(bouton).toHaveText('Annuler le rejet');
  await expect(champ(page, 'numero').locator('[data-role="a-rouvrir"]')).not.toContainText(/rouvre/i);
  await bouton.click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Annuler le rejet');
  expect(await page.evaluate(() => window.__appels.filter((a) => /rouvrir/.test(`${a.chemin} ${JSON.stringify(a.corps ?? '')}`)))).toEqual([]);
  await page.getByRole('dialog').getByRole('button', { name: 'Garder le rejet' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const f = await page.evaluate(() => window.__faux.factures.find((x) => x.id === 'a1'));
  expect([f.statut, f.etablissement_id, f.chantier_id]).toEqual(['refusee', 'ag1', 'c1']);
});
