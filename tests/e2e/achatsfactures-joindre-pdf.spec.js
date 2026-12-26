// R13 (194, « Joindre le PDF ») : la fiche d'une facture saisie à la main sans PDF. Faux réseau : _faux-reseau-factures-onglets.js, plus ici la vue « à réclamer » et le geste de la porte.
// Données INVENTÉES (dépôt public). Ordinateur seulement. Captures (claires et sombres) écrites seulement si CAPTURES_R13 est donné (dossier hors du dépôt).
import { test, expect, connecter, ecrireDocument } from './outils.js';
import { FICHE, poserFauxReseau } from './_faux-reseau-factures-onglets.js';

const IDENTITE = { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' };
const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 0x20), Buffer.from('\n%%EOF\n')]);
const UUID_AUTRE = '00000000-0000-4000-8000-000000000002';

async function ouvrir(page, { comptee = true, sansSaisie = false, lecteur = false, lu = null, autre = null } = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE());
  await ecrireDocument('reglages_maison/identite', IDENTITE);
  await poserFauxReseau(page, { toutesAValider: true });
  await page.addInitScript((o) => {
    const faux = window.__faux;
    const a1 = faux.factures.find((y) => y.id === 'a1');
    Object.assign(a1, { fournisseur: 'Fournisseur A', fournisseur_siren: null, numero: null, numero_normalise: null, date_facture: '2026-11-18', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: null, extraction_erreur: null, fichier_path: null, etablissement_id: null, iban_normalise: null });
    if (o.comptee) a1.statut = 'acceptee';
    // La saisie APRÈS la lecture de son PDF joint : ce que la vue « factures » rend (la saisie garde ses montants, prend le n° et l'analyse du PDF).
    if (o.lu) Object.assign(a1, { fichier_path: 'courrier/essai/essai' }, o.lu);
    if (o.autre) faux.factures.push({ ...a1, id: 'autre-r13', fichier_path: 'courrier/autre/autre', statut: 'acceptee', ...o.autre });
    window.__geste = { envois: [], refus: null, reseau: false, lent: null };
    const base = window.__accesBase.fetchImpl;
    const rep = (l, statut = 200) => new Response(JSON.stringify(l), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': Array.isArray(l) && l.length ? `0-${l.length - 1}/${l.length}` : '*/0' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/action/achats_ajouter_pdf_a_facture') {
        const corps = JSON.parse(init.body);
        const g = window.__geste;
        g.envois.push(Object.keys(corps).sort().join(','));
        if (g.reseau) throw new TypeError('Failed to fetch');
        if (g.refus) return rep({ ok: false, ...g.refus.corps }, g.refus.statut);
        if (!corps.contenu) return rep({ ok: true, moteur: 'notre_code' });
        if (g.lent) await new Promise((r) => { g.lent = r; });
        Object.assign(a1, { fichier_path: 'courrier/essai/essai', extraction_erreur: 'lecture non branchée' });
        return rep({ ok: true, facture_id: 'a1', lecture: 'en_attente', compte: o.comptee });
      }
      if (u.pathname === '/rest/v1/lignes_facture' && !o.sansSaisie && u.searchParams.get('facture_id') === 'eq.a1') return rep([]);
      // Le serveur dit que la saisie est dans la file de lecture tant que son PDF joint n'est pas lu (scan_du_oui_a_lire).
      if (u.pathname === '/action/achats_lancer_lecture_courrier') return rep({ ok: true, en_attente: a1.fichier_path ? ['a1'] : [], limite_atteinte: false });
      if (u.pathname === '/rest/v1/v_factures_a_reclamer' && !o.sansSaisie) {
        // Le rôle du compte est noté par l'écran en s'affichant ; on le passe à « lecteur » pendant le chargement de la fiche.
        if (o.lecteur) (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' });
        const l = [{ facture_id: 'a1', a_reclamer: !a1.fichier_path }];
        return rep(l.filter((x) => (u.searchParams.get('a_reclamer') === 'eq.true' ? x.a_reclamer : true) && (!u.searchParams.get('facture_id') || u.searchParams.get('facture_id') === `eq.${x.facture_id}`)));
      }
      return base(url, init);
    };
  }, { comptee, sansSaisie, lecteur, lu, autre });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/a1' });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="panneau-verifications"]')).toBeVisible();
}

const cadre = (page) => page.locator('[data-role="joindre-pdf"]');
const etiquette = (page) => page.locator('[data-role="facture-a-reclamer"]');
const choisir = async (page, fichiers = [{ name: 'facture.pdf', mimeType: 'application/pdf', buffer: PDF }]) => page.locator('[data-role="choix-pdf-joint"]').setInputFiles(fichiers);
const deposer = (page, type, noms) => page.evaluate(([evenement, liste, octets]) => {
  const dt = new DataTransfer();
  for (const nom of liste) dt.items.add(new File([new Uint8Array(octets)], nom, { type: 'application/pdf' }));
  document.querySelector('[data-role="joindre-pdf"]').dispatchEvent(new DragEvent(evenement, { bubbles: true, cancelable: true, dataTransfer: dt }));
}, [type, noms, [...PDF]]);
async function capturer(page, nom) {
  if (!process.env.CAPTURES_R13) return;
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${process.env.CAPTURES_R13}/${nom}-${theme}.png`, animations: 'disabled' });
  }
}

test('R13-E1 la fiche à réclamer : le cadre à la place du PDF, le bouton, l\'étiquette', async ({ page }) => {
  await ouvrir(page);
  await expect(cadre(page)).toContainText('Pas encore de PDF. Glisse ici le PDF ou la photo de la facture, ou');
  await expect(cadre(page).getByRole('button', { name: 'Joindre un PDF ou une photo' })).toBeVisible();
  await expect(etiquette(page)).toHaveText('Facture à réclamer');
  await expect(page.getByText('Aucun PDF pour cette facture.')).toHaveCount(0);
  await capturer(page, '1-cadre-vide');
  await deposer(page, 'dragover', ['a.pdf']);
  await expect(cadre(page)).toHaveAttribute('data-survol', '');
  await capturer(page, '2-survol');
});

for (const [voie, comptee] of [['bouton', true], ['glisser-déposer', false]]) {
  test(`R13-E2 joindre par ${voie}, saisie ${comptee ? 'qui compte' : 'à traiter'} : envoi en cours, puis le PDF et « Lecture en cours… »`, async ({ page }) => {
    await ouvrir(page, { comptee });
    await page.evaluate(() => { window.__geste.lent = true; });
    if (voie === 'bouton') await choisir(page); else await deposer(page, 'drop', ['facture.pdf']);
    await expect(cadre(page).getByRole('button', { name: 'Envoi en cours…' })).toBeDisabled();
    await expect.poll(() => page.evaluate(() => window.__geste.envois.length)).toBe(2);
    await deposer(page, 'drop', ['encore.pdf']);   // un second dépôt est ignoré
    await capturer(page, `3-envoi-${comptee ? 'compte' : 'a-traiter'}`);
    await page.evaluate(() => window.__geste.lent());
    await expect(cadre(page)).toHaveCount(0);
    await expect(etiquette(page)).toHaveCount(0);
    await expect(page.locator('[data-role="zone-pdf"]')).toHaveCount(1);
    await expect(page.locator('[data-role="probleme-lecture"]')).toContainText('Lecture en cours');
    expect(await page.evaluate(() => window.__geste.envois)).toEqual(['empreinte,facture_id,taille', 'contenu,facture_id,nom']);
    await capturer(page, `4-pdf-lecture-${comptee ? 'compte' : 'a-traiter'}`);
  });
}

test('R13-E5 « Joindre » avec des photos HEIC : les deux photos deviennent les pages d’une facture ; PDF et photo mélangés : refusés', async ({ page }) => {
  await ouvrir(page);
  const { readFile } = await import('node:fs/promises');
  const heic = async (nom) => ({ name: nom, mimeType: 'image/heic', buffer: await readFile(new URL(`../photos-essai/${nom}`, import.meta.url)) });
  await choisir(page, [await heic('IMG_2041.heic'), { name: 'facture.pdf', mimeType: 'application/pdf', buffer: PDF }]);
  await expect(cadre(page).locator('[data-role="refus-pdf-joint"]')).toHaveText('Un seul PDF, ou des photos de cette facture.');
  await choisir(page, [await heic('IMG_2042.heic'), await heic('IMG_2041.heic')]);
  await expect.poll(() => page.evaluate(() => window.__geste.envois.length), { timeout: 20000 }).toBe(2);
});

test('R13-E3 les refus s\'écrivent dans le cadre, qui reste', async ({ page }) => {
  await ouvrir(page);
  const refus = cadre(page).locator('[data-role="refus-pdf-joint"]');
  await deposer(page, 'drop', ['a.pdf', 'b.pdf']);
  await expect(refus).toHaveText('Un seul PDF, ou des photos de cette facture.');
  await choisir(page, [{ name: 'faux.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(500, 0x41) }]);
  await expect(refus).toContainText('n’est pas un vrai PDF');
  await page.evaluate(() => { window.__geste.reseau = true; });
  await choisir(page);
  await expect(refus).toContainText('Réessaie');
  await page.evaluate((id) => { Object.assign(window.__geste, { reseau: false, refus: { statut: 409, corps: { code: 'pdf_deja_connu', message: 'Ce PDF est déjà dans tes factures.', details: id } } }); }, UUID_AUTRE);
  await choisir(page);
  await expect(refus).toContainText('Ce PDF est déjà dans tes factures.');
  await expect(refus.locator('[data-action="voir-facture-du-pdf"]')).toHaveAttribute('href', new RegExp(UUID_AUTRE));
  await capturer(page, '5-refus');
  await page.evaluate(() => { window.__geste.refus = { statut: 409, corps: { code: 'meme_facture_a_trancher', message: 'Réponds d’abord à la question "C’est la même facture ?".' } }; });
  await choisir(page);
  await expect(refus).toHaveText('Réponds d’abord à la question "C’est la même facture ?".');
  await page.evaluate(() => { window.__geste.refus = { statut: 409, corps: { code: 'lecture_n8n', message: 'Cette maison ne lit pas encore ses factures elle-même : le PDF ne peut pas être joint ici.' } }; });
  await choisir(page);
  await expect(cadre(page)).toContainText('ne lit pas encore ses factures elle-même'); // 26/12/2026 : un refus comme un autre, le cadre garde son bouton
});

test('R13-U2 un PDF de plusieurs factures : la phrase sous le bouton, et un autre PDF se joint aussitôt', async ({ page }) => {
  await ouvrir(page);
  const phrase = 'Ce PDF contient plusieurs factures. Joins le PDF de cette facture seule.';
  await page.evaluate((message) => { window.__geste.refus = { statut: 422, corps: { code: 'plusieurs_factures', message } }; }, phrase);
  await choisir(page);
  await expect(cadre(page).locator('[data-role="refus-pdf-joint"]')).toHaveText(phrase);
  await expect(etiquette(page)).toHaveText('Facture à réclamer');
  await expect(cadre(page).getByRole('button', { name: 'Joindre un PDF ou une photo' })).toBeEnabled();
  await capturer(page, '9-plusieurs-factures');
  await page.evaluate(() => { window.__geste.refus = null; });
  await choisir(page);
  await expect(cadre(page)).toHaveCount(0);
  await expect(page.locator('[data-role="zone-pdf"]')).toHaveCount(1);
});

test('R13-E4 compte lecteur : « Pas encore de PDF. », sans bouton ni dépôt', async ({ page }) => {
  await ouvrir(page, { lecteur: true });
  await deposer(page, 'drop', ['a.pdf']);
  expect(await page.evaluate(() => window.__geste.envois.length)).toBe(0);
  await expect(cadre(page).getByRole('button')).toHaveCount(0);
  await expect(cadre(page)).toContainText('Pas encore de PDF.');
  await capturer(page, '6-lecteur');
});

test('R13-E5 une facture arrivée sans fichier garde « Aucun PDF pour cette facture. »', async ({ page }) => {
  await ouvrir(page, { sansSaisie: true });
  await expect(page.getByText('Aucun PDF pour cette facture.')).toBeVisible();
  await expect(cadre(page)).toHaveCount(0);
  await expect(etiquette(page)).toHaveCount(0);
});

// La saisie relue : `sirenPdf` = le SIREN imprimé sur le PDF joint. Compte, elle garde son SIREN ; « à traiter », la fiche prend celui du PDF.
const relue = ({ sirenPdf, numero, comptee, iban = null }) => ({
  fournisseur_siren: comptee ? '719000101' : sirenPdf, numero, numero_normalise: numero.replace(/\W/g, ''), iban_normalise: iban,
  extraction: { numero, montant_ht: 100, montant_tva: 20, montant_ttc: 120, iban, fournisseur: { nom: 'Fournisseur lu', siren: sirenPdf }, destinataire: { nom: 'Entreprise Exemple', siren: '987654324' } },
});

for (const comptee of [true, false]) {
  test(`R13-E6 le PDF porte le SIREN et le n° d'une facture déjà comptée, saisie ${comptee ? 'qui compte' : 'à traiter'} : l'alerte « Doublon » se voit`, async ({ page }) => {
    await ouvrir(page, { comptee, lu: relue({ sirenPdf: '719000101', numero: 'FA-DEJA', comptee }), autre: { fournisseur_siren: '719000101', numero: 'FA-DEJA', numero_normalise: 'FADEJA', montant_ttc: 99, date_facture: '2026-11-01' } });
    await expect(page.locator('[data-role="panneau-verifications"]')).toContainText(/N° FA-?DEJA déjà porté par une facture qui compte/);
    await capturer(page, `7-doublon-${comptee ? 'compte' : 'a-traiter'}`);
  });
}

// R13-C3, LIMITE écrite dans la PR : un PDF d'un AUTRE fournisseur, mêmes montants et même date. Aucun contrôle existant ne compare le fournisseur saisi à celui du PDF.
test('R13-E7 le PDF d\'un autre fournisseur sur une saisie qui compte : le SIREN lu s\'affiche, aucun contrôle ne le signale (limite)', async ({ page }) => {
  await ouvrir(page, { lu: relue({ sirenPdf: '719000309', numero: 'AUTRE-9', comptee: true }) });
  const panneau = page.locator('[data-role="panneau-verifications"]');
  await capturer(page, '8-autre-fournisseur');
  await expect(panneau).toContainText('719000309');
  // Le seul point ici vient du faux réseau (aucune ligne lue) : rien sur le fournisseur, le SIRET, le destinataire ni le doublon.
  for (const point of ['SIRET du fournisseur', 'Doublon', 'Destinataire']) await expect(panneau).toContainText(point);
  await expect(panneau.locator('[data-etat="anomalie"]')).toHaveCount(0);
  await expect(panneau.locator('[data-etat="alerte"]')).toHaveCount(1);
  await expect(panneau.locator('[data-etat="alerte"]')).toContainText('Lignes de la facture');
});

test('R13-E1 lecture en échec d\'un PDF joint, saisie « à traiter » : les contrôles gris disent l\'échec, ils ne bloquent pas', async ({ page }) => {
  await ouvrir(page, { comptee: false, lu: { extraction_erreur: 'erreur de lecture' } });
  const panneau = page.locator('[data-role="panneau-verifications"]');
  await expect(page.locator('[data-role="probleme-lecture"]')).toContainText('Lecture automatique en échec');
  await expect(panneau).toContainText('Lignes de la facture');
  await expect(panneau).not.toContainText('Pas de PDF');
  await expect(panneau).not.toContainText('pas encore lue');
  await expect(page.locator('[data-role="zone-pdf"]')).toHaveCount(1);
  await capturer(page, '10-lecture-en-echec');
});

// « L'humain a le dernier mot » : le PDF joint ne ressemble pas à une facture, la saisie n'est pas bloquée, un bandeau jaune le dit.
for (const [cas, erreur, motif] of [['un relevé', 'Relevé de factures, pas une facture : rien à saisir.', 'Relevé de factures, pas une facture.'], ['trop gros', 'pdf_trop_gros', 'PDF trop gros : non lu.']]) {
  for (const comptee of [true, false]) {
    test(`R13-AV1 PDF joint ${cas}, saisie ${comptee ? 'qui compte' : 'à traiter'} : avertissement jaune (jamais rouge), rien de bloqué`, async ({ page }) => {
      await ouvrir(page, { comptee, lu: { extraction_erreur: erreur } });
      const bandeau = page.locator('[data-role="probleme-lecture"]');
      await expect(bandeau).toHaveClass(/bandeau-meme-a-defaire/);
      await expect(bandeau).not.toHaveClass(/erreur/);
      await expect(bandeau).toContainText(motif);
      await expect(bandeau).toContainText(comptee ? 'compte avec ce que tu as tapé' : 'Elle n’est pas bloquée');
      await expect(page.locator('[data-role="zone-pdf"]')).toHaveCount(1);
      await capturer(page, `11-avertissement-${cas === 'trop gros' ? 'trop-gros' : 'releve'}-${comptee ? 'compte' : 'a-traiter'}`);
    });
  }
}

test('R13-AV2 une facture arrivée avec son PDF (pas une saisie) garde son message d\'avant, sans bandeau', async ({ page }) => {
  await ouvrir(page, { sansSaisie: true, lu: { extraction_erreur: 'pdf_trop_gros' } });
  await expect(page.locator('[data-role="probleme-lecture"]')).toContainText('PDF trop gros : non lu');
  await expect(page.locator('.bandeau-meme')).toHaveCount(0);
});
