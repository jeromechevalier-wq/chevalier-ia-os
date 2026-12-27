// Étape « 2 · Bons de livraison » de la fiche facture, lot 1 (23/12/2026). Un test par critère. Aucun réseau réel : le faux réseau de l'étape « Chantiers », plus les vues et les portes
// du rapprochement (petite règle du jeu d'essai seulement). Données inventées (dépôt public). Captures : seulement si CAPTURES_BL donne un dossier (jamais dans le dépôt).
import { test, expect, ecrireDocument, connecter, attendreCalme } from './outils.js';
import { factures, FICHE, poserFauxReseau, ronds, ouvrirFiche, B, CHANTIERS } from './_faux-affectation.js';

const ID = (n) => `0000000${n}-0000-4000-8000-0000000000b1`;
/** Le jeu d'essai de « af1 » : 8812 validé, 8813 et 8817 retrouvés, 8820 fournisseur différent, 8824 pas reçu ; un BL sans facture au numéro mal lu (8842). */
const jeu = () => ({
  bls: [[1, '8812'], [2, '8813'], [3, '8817'], [4, '8820', 'Fournisseur B'], [5, '8842']].map(([n, numero, fournisseur = 'Fournisseur A']) => ({ bl_recu_id: ID(n), numero, fournisseur, date_bon: '2026-12-01', recu_le: '2026-12-03T08:00:00Z',
    nom_fichier: n === 3 ? 'photo.jpg' : 'bl.pdf', type_mime: n === 3 ? 'image/jpeg' : 'application/pdf', fichier_path: `espace-essai/bl-${n}.pdf`, ordre_vu: 1, raison_texte: null })),
  bons: ['8812', '8813', '8817', '8820', '8824'], gestes: { [`8812|${ID(1)}`]: { geste: 'valide', ordre: 10 } }, ordre: 20, refuser: [], alertes: [], panne: false, types: {}, points: [], ecritures: null /* T57 : null = base sans la migration 180 */,
});
async function ouvrir(page, modifier = (x) => x, options = undefined, facture = 'af1') {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE);
  await poserFauxReseau(page, options);
  await page.addInitScript((bl) => {
    window.__bl = bl;
    const dessous = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...(Array.isArray(corps) ? { 'Content-Range': `0-${Math.max(0, corps.length - 1)}/${corps.length}` } : {}) } });
    const eq = (u, k) => { const v = u.searchParams.get(k); return v?.startsWith('eq.') ? v.slice(3) : null; };
    const rangees = () => {
      const pris = new Set();
      const cites = bl.bons.map((numero) => {
        const base = { facture_id: 'af1', bon_numero: numero, bon_cite: true, ordre_vu: null, geste_vu: null, raison: null, raison_texte: null, alerte: null };
        const candidats = bl.bls.filter((b) => b.numero === numero);
        const de = (b) => { const g = bl.gestes[`${numero}|${b.bl_recu_id}`]; pris.add(b.bl_recu_id); return { ...base, bl_recu_id: b.bl_recu_id, numero_bl: b.numero, fournisseur_bl: b.fournisseur, date_bon: b.date_bon, ordre_vu: g?.ordre ?? null, geste_vu: g?.geste ?? null }; };
        const b = candidats[0];
        const attendu = { raison: 'pas_encore_recu', raison_texte: 'Ce bon est cité sur la facture mais aucun BL scanné ne porte ce numéro.' };
        if (!b) return { ...base, sens: 'cite_sans_recu', bl_recu_id: null, numero_bl: null, ...attendu };
        const r = de(b);
        const alerte = bl.alertes.includes(numero) ? { alerte: 'deja_lie', alerte_texte: 'Ce bon de livraison est déjà sur la facture F-090 : facturé deux fois ?', autre_facture_id: 'af2', autre_facture_numero: 'F-090' } : {};
        if (r.geste_vu === 'valide') return { ...r, sens: 'lie', ...alerte };
        if (r.geste_vu === 'refuse') return { ...r, sens: 'cite_sans_recu', ...attendu };
        if (b.fournisseur !== 'Fournisseur A') return { ...r, sens: 'cite_sans_recu', raison: 'fournisseur_different', raison_texte: 'Même numéro, mais le fournisseur du BL n\'est pas celui de la facture.' };
        return { ...r, sens: 'propose', ...alerte };
      });
      const seuls = bl.bls.filter((b) => !pris.has(b.bl_recu_id)).map((b) => ({ sens: 'recu_sans_cite', bl_recu_id: b.bl_recu_id, numero_bl: b.numero, fournisseur_bl: b.fournisseur, date_bon: b.date_bon, recu_le: b.recu_le, raison: null, raison_texte: null }));
      return { cites, seuls };
    };
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const nom = u.pathname.split('/').pop();
      const corps = init.body ? JSON.parse(init.body) : null;
      if (nom === 'v_bl_facture') {
        if (bl.panne) return rep({ message: 'panne' }, 500);
        if (eq(u, 'facture_id') === 'af4') return rep([]); // rejetée : la vue ne la rend pas
        const { cites } = rangees();
        return rep(eq(u, 'facture_id') === 'af1' ? [{ facture_id: 'af1', cites: cites.length, recus: cites.filter((r) => r.sens === 'lie').length, raison: null, raison_texte: null }]
          : [{ facture_id: eq(u, 'facture_id'), cites: 0, recus: 0, raison: 'aucun_bl_cite', raison_texte: 'Cette facture ne cite aucun bon de livraison.' }]);
      }
      if (nom === 'v_bl_rapprochement') { const r = rangees(); return rep(eq(u, 'sens') ? r.seuls : eq(u, 'facture_id') === 'af1' ? r.cites : []); }
      if (nom === 'v_bl_ecritures_main') {
        const ids = (u.searchParams.get('bl_recu_id') ?? '').replace(/^in\.\(|^eq\.|\)$/g, '').replace(/"/g, '').split(',');
        return bl.ecritures ? rep(bl.ecritures.filter((e) => ids.includes(e.bl_recu_id))) : rep({ code: 'PGRST205', message: 'vue absente' }, 404);
      }
      // Lot 2 (179) : le type des scans, les bons déjà sur une autre facture (les bons validés de `alertes`), et les points acquittés.
      if (nom === 'v_bl_types') { const ids = u.searchParams.get('bl_recu_id') ?? ''; return rep(bl.bls.filter((b) => ids.includes(b.bl_recu_id)).map((b) => ({ bl_recu_id: b.bl_recu_id, type_bon: bl.types[b.numero] ?? null }))); }
      if (nom === 'v_bons_deja_factures') return rep(eq(u, 'facture_id') === 'af1' ? rangees().cites.filter((r) => r.sens === 'lie' && r.alerte).map((r) => ({ facture_id: 'af1', bon_numero: r.bon_numero, bl_recu_id: r.bl_recu_id, autre_facture_id: 'af2', autre_facture_numero: 'F-090' })) : []);
      if (nom === 'v_factures_points_acquittes') return rep(bl.points.filter((x) => x.facture_id === eq(u, 'facture_id')));
      if (nom === 'acquitter_point_facture' || nom === 'annuler_acquittement_point') {
        (window.__points ??= []).push([nom, corps]);
        bl.points = nom === 'acquitter_point_facture' ? [{ id: 'p1', ...corps, cree_le: '2026-12-23T09:00:00Z', cree_par: 'a@exemple.test', par_ou: 'ecran' }] : [];
        return rep({ ok: true, deja: false });
      }
      if (nom === 'v_bl_recus') return rep(bl.bls.filter((b) => b.bl_recu_id === eq(u, 'bl_recu_id')));
      if (/_lien_bl$|^corriger_numero_bl$/.test(nom)) {
        window.__appels.push({ chemin: u.pathname, corps });
        if (nom === 'corriger_numero_bl') { const b = bl.bls.find((x) => x.bl_recu_id === corps.bl_recu_id); b.numero = corps.numero; b.ordre_vu += 1; return rep({ ok: true, resultat: 'ecrit', ordre: b.ordre_vu }); }
        if (bl.refuser.includes(corps.bon_numero)) return rep({ code: 'a_change', message: 'Ce rapprochement vient de changer : recharge la page.' }, 409);
        const cle = `${corps.bon_numero}|${corps.bl_recu_id}`;
        if ((bl.gestes[cle]?.ordre ?? null) !== (corps.ordre_vu ?? null)) return rep({ code: 'a_change', message: 'Ce rapprochement vient de changer : recharge la page.' }, 409);
        const b = bl.bls.find((x) => x.bl_recu_id === corps.bl_recu_id);
        if (nom === 'valider_lien_bl' && b.fournisseur !== 'Fournisseur A' && !corps.force) return rep({ code: 'fournisseur_different', message: 'Même numéro, mais le fournisseur du BL n\'est pas celui de la facture.' }, 409);
        bl.ordre += 1;
        bl.gestes[cle] = { geste: { valider_lien_bl: 'valide', refuser_lien_bl: 'refuse', reprendre_lien_bl: 'reprendre', defaire_lien_bl: 'defait' }[nom], ordre: bl.ordre };
        return rep({ ok: true, resultat: 'ecrit', ordre: bl.ordre });
      }
      return dessous(url, init);
    };
  }, modifier(jeu()));
  await connecter(page, undefined, { route: `achatsfactures/examiner/${facture}` });
  await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
}
const rondBons = (page) => ronds(page).locator('[data-rond="bons"]');
const bloc = (page) => page.locator('[data-bloc="etape-bons"]');
// 27/12/2026 (tableau unique) : plus de groupes de bons. Chaque bon est SA ligne « BL n° … » du tableau « Les lignes », à sa place du PDF, et dit son état (`data-groupe`).
const groupe = (page, nom) => bloc(page).locator(`[data-bl="bon"][data-groupe="${nom}"]`);
const bonDans = (page, nom, n) => bloc(page).locator(`[data-bl="bon"][data-groupe="${nom}"][data-bon="${n}"]`);
const bon = (page, n) => bloc(page).locator(`[data-bl="bon"][data-bon="${n}"]`);
const gestes = (page) => page.evaluate(() => window.__appels.filter((a) => /_bl$/.test(a.chemin)).map((a) => [a.chemin.split('/').pop(), a.corps.bon_numero ?? a.corps.numero]));
async function ouvrirEtapeBons(page) { await rondBons(page).click(); await expect(bloc(page)).toBeVisible(); }
async function photo(page, nom) {
  if (!process.env.CAPTURES_BL) return;
  await attendreCalme(page, 400, 4000);
  await page.screenshot({ path: `${process.env.CAPTURES_BL}/${nom}.png`, animations: 'disabled' });
}

test('BL-1 le bouton dit le pourcentage, « Reste » compte à part ; l’étape montre les bons dans l’ordre du PDF, chacun avec son état', async ({ page }) => {
  await ouvrir(page);
  await expect(rondBons(page)).toContainText('2 · Bons de livraison 20 %');
  await expect(ronds(page).locator('[data-role="reste-bons"]')).toHaveText('Reste : 3 bons à valider ou à regarder · 1 pas reçu');
  await photo(page, '1-bouton');
  await ouvrirEtapeBons(page);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await expect(bloc(page)).toHaveAttribute('data-gabarit', 'lignes');
  expect(await bloc(page).locator('tr[data-bl="bon"]').evaluateAll((l) => l.map((x) => [x.dataset.bon, x.dataset.groupe]))).toEqual([['8812', 'valides'], ['8813', 'valider'], ['8817', 'valider'], ['8820', 'regarder'], ['8824', 'attendus']]);
  await expect(bon(page, '8813').locator('[data-role="montant-bon"]')).toContainText('200,00');
  await expect(bon(page, '8813').locator('[data-role="etat-bon"]')).toHaveText('à valider');
  await expect(bon(page, '8812').locator('[data-role="etat-bon"]')).toHaveText('validé'); // un bon validé reste à sa place, sans rien à déplier
  await expect(bon(page, '8820').locator('[data-role="etat-bon"]')).toHaveText('à regarder');
  await expect(bon(page, '8824').locator('[data-role="pas-recu"]')).toHaveText('pas reçu');
  await photo(page, '2-etape');
});

test('BL-2 TU-25 « Valider les 2 retrouvés » est au-dessus du tableau, une seule fois, et ne prend pas le bon à regarder ; « Annuler » défait les mêmes', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  await expect(bloc(page).locator('[data-action="valider-tous-bl"]')).toHaveCount(1);
  expect((await bloc(page).locator('[data-action="valider-tous-bl"]').boundingBox()).y).toBeLessThan((await bloc(page).locator('table.tableau-lignes').boundingBox()).y);
  await bloc(page).locator('[data-action="valider-tous-bl"]').click();
  await expect(rondBons(page)).toContainText('60 %');
  expect(await gestes(page)).toEqual([['valider_lien_bl', '8813'], ['valider_lien_bl', '8817']]);
  await expect(groupe(page, 'regarder')).toBeVisible();
  await photo(page, '3-apres-validation');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(rondBons(page)).toContainText('20 %');
  expect((await gestes(page)).slice(2)).toEqual([['defaire_lien_bl', '8813'], ['defaire_lien_bl', '8817']]);
});

test('BL-3 un refus arrête la validation de groupe et le dit ; ce qui est validé le reste', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, refuser: ['8817'] }));
  await ouvrirEtapeBons(page);
  await bloc(page).locator('[data-action="valider-tous-bl"]').click();
  await expect(bloc(page).locator('[data-role="erreur-bl"]')).toContainText('1 bon validé sur 2, puis un refus : BL 8817 : Ce rapprochement vient de changer');
  await expect(rondBons(page)).toContainText('40 %');
});

test('BL-4 valider, défaire, refuser, reprendre un bon', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  await bon(page, '8813').locator('[data-action="refuser-bl"]').click();
  await expect(bonDans(page, 'attendus', '8813')).toContainText('Refusé : BL 8813');
  await bon(page, '8813').locator('[data-action="reprendre-bl"]').click();
  await expect(bonDans(page, 'valider', '8813')).toBeVisible();
  await bon(page, '8813').locator('[data-action="valider-bl"]').click();
  await expect(rondBons(page)).toContainText('40 %');
  await bon(page, '8813').locator('[data-action="defaire-bl"]').click();
  await expect(bonDans(page, 'valider', '8813')).toBeVisible();
});

test('TU-29 le titre du bloc de l’étape se lit « Les lignes · étape Bons de livraison »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  await expect(bloc(page).locator('h2')).toHaveText('Les lignes · étape Bons de livraison');
  await expect(bloc(page)).toHaveAttribute('data-gabarit', 'lignes');
});

test('TU-30 un BL est à la place de la facture : un clic sur « Autres lignes » ou sur une ligne du tableau ramène la facture', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  const colonne = page.locator('[data-role="colonne-pdf"]');
  const voir = async () => { await bon(page, '8813').locator('[data-action="voir-bl"]').click(); await expect(colonne.locator('[data-role="nom-du-bl"]')).toHaveText('BL 8813'); };
  const revenue = async () => { await expect(colonne.locator('[data-role="colonne-bl"]')).toHaveCount(0); await expect(colonne.locator('[data-role="zone-pdf"]:visible canvas').first()).toBeVisible(); };
  // Le titre « Autres lignes » : aucun cadre à montrer sur le PDF, la facture revient quand même.
  await voir();
  await bloc(page).locator('tr.ligne-bon[data-groupe="autres"] th').click({ position: { x: 20, y: 8 } });
  await revenue();
  // Une ligne sous un bon, puis la ligne hors des bons.
  for (const n of ['4', '13']) {
    await voir();
    await bloc(page).locator(`tbody tr[data-ligne="${n}"] td[data-libelle="Réf."]`).click();
    await revenue();
  }
});

test('BL-5 « Voir le BL » remplace la facture ; le retour et le clic sur une rangée la ramènent ; une photo se télécharge', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  const colonne = page.locator('[data-role="colonne-pdf"]');
  await bon(page, '8813').locator('[data-action="voir-bl"]').click();
  await expect(colonne.locator('[data-role="nom-du-bl"]')).toHaveText('BL 8813');
  await expect(colonne.locator('[data-role="zone-pdf"]:visible canvas').first()).toBeVisible();
  await expect(colonne.locator('[data-role="zone-pdf"]:visible')).toHaveCount(1);
  await expect(bloc(page).locator('[data-role="lu-sur-le-bl"]')).toContainText('Fournisseur A');
  await expect(groupe(page, 'valider')).toHaveCount(2);
  await photo(page, '4-voir-le-bl');
  await colonne.locator('[data-action="revoir-facture"]').click();
  await expect(colonne.locator('[data-role="colonne-bl"]')).toHaveCount(0);
  await expect(colonne.locator('[data-role="zone-pdf"]:visible canvas').first()).toBeVisible();
  await bon(page, '8817').locator('[data-action="voir-bl"]').click();
  await expect(colonne.locator('[data-etat="bl-pas-affichable"]')).toContainText('Ce fichier ne s’affiche pas ici.');
  await expect(colonne.locator('[data-action="telecharger-bl"]')).toBeVisible();
  await bon(page, '8817').locator('[data-role="titre-bon"]').click();
  await expect(colonne.locator('[data-role="colonne-bl"]')).toHaveCount(0);
  await expect(bon(page, '8817')).toHaveClass(/repere-actif/);
  await bon(page, '8813').locator('[data-action="voir-bl"]').click();
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(colonne.locator('[data-role="colonne-bl"]')).toHaveCount(0);
});

test('BL-6 fournisseur différent : « Lier quand même » demande confirmation, puis lie', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  await expect(bon(page, '8820').locator('[data-role="avertissement-bl"]')).toContainText('Facture : Fournisseur A · BL : Fournisseur B');
  await bon(page, '8820').locator('[data-action="forcer-bl"]').click();
  expect(await gestes(page)).toEqual([]);
  await photo(page, '5-lier-quand-meme');
  await bon(page, '8820').locator('[data-action="forcer-bl-oui"]').click();
  await expect(groupe(page, 'regarder')).toHaveCount(0);
  await expect(rondBons(page)).toContainText('40 %');
});

test('BL-7 « Chercher… », « C’est lui », « Corriger et lier » : rien avant la confirmation, puis le numéro et le lien', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtapeBons(page);
  await bon(page, '8824').locator('[data-action="chercher-bl"]').click();
  await expect(bon(page, '8824').locator('[data-role="bl-sans-facture"]')).toHaveCount(1);
  await bon(page, '8824').locator('[data-action="cest-lui"]').click();
  await expect(bon(page, '8824').locator('[data-role="confirmer-correction"]')).toContainText('Le BL porte le numéro 8842, la facture 8824.');
  expect(await gestes(page)).toEqual([]);
  await photo(page, '6-chercher');
  await bon(page, '8824').locator('[data-action="corriger-et-lier"]').click();
  await expect(groupe(page, 'attendus')).toHaveCount(0);
  expect(await gestes(page)).toEqual([['corriger_numero_bl', '8824'], ['valider_lien_bl', '8824']]);
});

test('BL-8 le numéro se corrige mais le lien est refusé : l’écran le dit et le bon passe dans « À regarder »', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, bls: x.bls.map((b) => (b.numero === '8842' ? { ...b, fournisseur: 'Fournisseur B' } : b)) }));
  await ouvrirEtapeBons(page);
  await bon(page, '8824').locator('[data-action="chercher-bl"]').click();
  await bon(page, '8824').locator('[data-action="cest-lui"]').click();
  await bon(page, '8824').locator('[data-action="corriger-et-lier"]').click();
  await expect(bonDans(page, 'regarder', '8824').locator('[data-role="erreur-bl"]')).toContainText('Le numéro du BL est corrigé, mais le lien n’est pas fait.');
});

test('BL-12 un retour retrouvé est à regarder : le bouton de groupe ne le prend pas, « Valider » reste possible', async ({ page }) => {
  await ouvrir(page, (x) => x, { factures: factures().map((f) => (f.id === 'af1' ? { ...f, extraction: { ...f.extraction, bons: f.extraction.bons.map((b) => (b.numero === '8813' ? { ...b, type: 'AV' } : b)) } } : f)) });
  await ouvrirEtapeBons(page);
  await expect(bonDans(page, 'regarder', '8813')).toContainText('Retour de marchandise : vérifie');
  await expect(bloc(page).locator('[data-action="valider-tous-bl"]')).toHaveText('Valider le bon retrouvé');
  await photo(page, '7-retour');
  await bon(page, '8813').locator('[data-action="valider-bl"]').click();
  await expect(rondBons(page)).toContainText('40 %');
});

for (const [nom, facture, phrase] of [['BL-13 aucun bon cité', 'af2', 'Cette facture ne cite aucun bon de livraison.'], ['BL-14 facture rejetée', 'af4', 'Une facture rejetée, archivée ou de test ne se rapproche pas']]) {
  test(`${nom} : « – ⓘ » avec la raison, aucun clic, rien dans « Reste »`, async ({ page }) => {
    await ouvrir(page, (x) => x, undefined, facture);
    await expect(rondBons(page)).toHaveAttribute('data-etat', 'ok');
    await expect(rondBons(page).locator('[data-role="donnee-manquante"]')).toContainText(phrase);
    await expect(ronds(page).locator('button[data-rond="bons"]')).toHaveCount(0);
    await expect(ronds(page).locator('[data-role="reste-bons"]')).toHaveCount(0);
  });
}

test('BL-9 un bon validé déjà sur une autre facture : à regarder, avec le lien vers l’autre facture ; pas de coche à 100 %', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, bons: ['8812'], alertes: ['8812'] }));
  await expect(rondBons(page)).toContainText('100 %');
  await expect(rondBons(page)).not.toContainText('✓');
  await ouvrirEtapeBons(page);
  await expect(bon(page, '8812')).toContainText('facturé deux fois ?');
  await expect(bon(page, '8812').locator('[data-role="autre-facture"]')).toHaveAttribute('href', /achatsfactures\/examiner\/af2/);
});

test('BL-10 panne : « Réessayer » relit les bons', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, panne: true }));
  await expect(rondBons(page)).toHaveAttribute('data-etat', 'erreur');
  await page.evaluate(() => { window.__bl.panne = false; });
  await ronds(page).locator('[data-action="relire-bons"]').click();
  await expect(rondBons(page)).toContainText('20 %');
});

test('BL-11 base sans les vues du rapprochement : le bouton n’est pas cliquable et rien d’autre ne change', async ({ page }) => {
  await ouvrirFiche(page, 'af1');
  await expect(rondBons(page)).toHaveAttribute('data-etat', 'absente');
  await expect(ronds(page).locator('[data-role="reste-bons"]')).toHaveCount(0);
  await expect(ronds(page).locator('button[data-rond="bons"]')).toHaveCount(0);
});

const deuxFois = (page) => page.locator('[data-role="examiner"] li[data-controle="bons_deja_factures"]');

test('BL2-1 « facturé deux fois ? » : orange dans les Contrôles ; sans explication, rien n’est écrit ; avec, le point est vert et le bon revient dans « Validés »', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, alertes: ['8812'] }));
  await ouvrirEtapeBons(page);
  await expect(bonDans(page, 'regarder', '8812').locator('[data-role="a-expliquer"]')).toContainText('Contrôles');
  await photo(page, 'L2-1-a-regarder');
  await ronds(page).locator('[data-rond="controles"]').click();
  await expect(deuxFois(page)).toHaveAttribute('data-etat', 'alerte');
  await expect(deuxFois(page)).toContainText('1 bon déjà sur une autre facture, facturé deux fois ? BL 8812, aussi sur la facture F-090');
  await deuxFois(page).locator('[data-action="acquitter"]').click();
  const champ = deuxFois(page).locator('[data-champ="raison-acquittement"]');
  await expect(champ).toBeFocused();
  await deuxFois(page).locator('[data-action="enregistrer-raison"]').click();
  await expect(deuxFois(page)).toContainText('l’explication est obligatoire');
  expect(await page.evaluate(() => window.__points ?? [])).toEqual([]);
  await photo(page, 'L2-2-explication');
  await champ.fill('Livraison partagée, avoir reçu');
  await deuxFois(page).locator('[data-action="enregistrer-raison"]').click();
  await expect(deuxFois(page)).toHaveAttribute('data-etat', 'ok');
  await expect(deuxFois(page)).toContainText('Livraison partagée, avoir reçu');
  expect(await page.evaluate(() => window.__points.map(([n, c]) => [n, c.controle, c.raison]))).toEqual([['acquitter_point_facture', 'bons_deja_factures', 'Livraison partagée, avoir reçu']]);
  await photo(page, 'L2-3-explique');
  await rondBons(page).click();
  await expect(bonDans(page, 'valides', '8812')).toBeVisible();
});

test('BL2-2 le contrôle suit les gestes de l’étape : il apparaît quand le bon est validé, disparaît quand il est défait ; « Annuler » ferme le champ sans rien écrire', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, alertes: ['8813'] }));
  await expect(page.locator('[data-role="examiner"] li[data-controle]').first()).toBeVisible(); // les Contrôles sont ouverts à l'arrivée
  await expect(deuxFois(page)).toHaveCount(0);
  await rondBons(page).click();
  await bon(page, '8813').locator('[data-action="valider-bl"]').click();
  await expect(rondBons(page)).toContainText('40 %');
  await ronds(page).locator('[data-rond="controles"]').click();
  await expect(deuxFois(page)).toHaveAttribute('data-etat', 'alerte');
  await deuxFois(page).locator('[data-action="acquitter"]').click();
  await deuxFois(page).locator('[data-action="annuler-raison"]').click();
  await expect(deuxFois(page).locator('[data-champ="raison-acquittement"]')).toHaveCount(0);
  await rondBons(page).click();
  await bon(page, '8813').locator('[data-action="defaire-bl"]').click();
  await expect(rondBons(page)).toContainText('20 %');
  await ronds(page).locator('[data-rond="controles"]').click();
  await expect(deuxFois(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__points ?? [])).toEqual([]);
});

test('BL2-3 un scan « bon de retour » pour une livraison citée est à regarder ; le type lu se voit sur le BL ; un scan « livraison » reste dans la validation de groupe', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, types: { 8813: 'retour', 8817: 'livraison', 8842: 'retour' } }));
  await ouvrirEtapeBons(page);
  await expect(bonDans(page, 'regarder', '8813')).toContainText('La facture cite une livraison, mais le scan est un bon de retour.');
  await expect(bonDans(page, 'valider', '8817')).toBeVisible();
  await bon(page, '8813').locator('[data-action="voir-bl"]').click();
  await expect(bloc(page).locator('[data-role="lu-sur-le-bl"]')).toContainText('Bon de retour');
  await photo(page, 'L2-4-type-retour');
  await bon(page, '8824').locator('[data-action="chercher-bl"]').click();
  await expect(bon(page, '8824').locator('[data-role="bl-sans-facture"]')).toContainText('Bon de retour');
});

/** T57 : sur le BL 8812 (lié), un chantier pour tout le bon, un autre devant la ligne 2, un nom inconnu devant une ligne introuvable ; sur le BL 8813 (seulement proposé), un chantier. */
const C3 = CHANTIERS[2].id;
const ecritures = (x) => { const e = (n, rang, texte, chantier_propose_id = null, raison = null, ligne_reference = null, ligne_designation = null) => ({ bl_recu_id: ID(n), rang, texte, ligne_reference, ligne_designation, chantier_propose_id, raison });
  x.ecritures = [e(1, 1, 'Chantier essai B', B), e(1, 2, 'Chantier essai C', C3, null, 'R-2'), e(1, 3, 'Nom inconnu', null, 'inconnu', 'R-99', 'Sac'), e(2, 1, 'Chantier essai B', B)]; return x; };

test('BL-T57a étape « Bons de livraison » : ce qui est écrit au stylo est montré sous le bon et dans « lu sur le BL » ; base sans 180 : rien', async ({ page }) => {
  await ouvrir(page, ecritures);
  await ouvrirEtapeBons(page);
  await expect(bon(page, '8813').locator('[data-role="ecrit-a-la-main"]')).toHaveText('Écrit à la main : « Chantier essai B »');
  await expect(bon(page, '8812').locator('[data-role="ecrit-a-la-main"]')).toHaveCount(3);
  await expect(bon(page, '8812')).toContainText('« Chantier essai C » · devant R-2');
  await photo(page, 't57-bons');
  await bon(page, '8812').locator('[data-action="voir-bl"]').click();
  await expect(bloc(page).locator('[data-role="lu-sur-le-bl"] [data-role="ecrit-a-la-main"]')).toHaveCount(3);
  await photo(page, 't57-lu-sur-le-bl');
});

test('BL-T57b étape « Chantiers » : l’indice du BL lié sous le bon et sous la ligne ; jamais compté ni posé tout seul ; « Choisir » un par un ; un choix fait n’a plus de bouton', async ({ page }) => {
  await ouvrir(page, ecritures);
  await ronds(page).locator('[data-rond="chantiers"]').click();
  const etape = page.locator('[data-bloc="etape-chantiers"]');
  const rangBon = etape.locator('tr[data-role="bon"][data-bon="8812"]');
  const ligne2 = etape.locator('tr[data-role="rang-etape"][data-pour="2"]'); // 27/12/2026 : sous la ligne 2, dans le tableau unique
  await expect(rangBon.locator('[data-role="ecrit-a-la-main"]')).toHaveCount(2);
  await expect(rangBon.locator('[data-role="ecrit-a-la-main"]').first()).toContainText('Écrit à la main sur le BL : « Chantier essai B » · Proposé : ');
  await expect(rangBon.locator('[data-role="ecrit-a-la-main"]').nth(1)).toHaveText('Écrit à la main sur le BL : « Nom inconnu » · devant R-99 · Sac (aucun chantier de ce nom)');
  await expect(ligne2.locator('[data-role="ecrit-a-la-main"]')).toHaveCount(1);
  await expect(etape.locator('tr[data-role="bon"][data-bon="8813"] [data-role="ecrit-a-la-main"]')).toHaveCount(0); // BL pas encore validé
  await rangBon.scrollIntoViewIfNeeded();
  await photo(page, 't57-chantiers');
  const poses = () => page.evaluate(() => window.__appels.filter((a) => /affecter_facture$/.test(a.chemin)).map((a) => [a.corps.niveau, a.corps.bon_numero ?? null, a.corps.ligne_id ?? null, a.corps.reponse, a.corps.chantier_id]));
  expect(await poses()).toEqual([]);
  await ligne2.locator('[data-action="choisir-stylo"]').click();
  await expect(ligne2.locator('[data-action="choisir-stylo"]')).toHaveCount(0);
  expect((await poses()).map((p) => [p[0], p[3], p[4]])).toEqual([['ligne', 'chantier', C3]]);
  await rangBon.locator('[data-action="choisir-stylo"]').click();
  await expect(rangBon.locator('[data-action="choisir-stylo"]')).toHaveCount(0);
  expect((await poses()).at(-1).slice(0, 2)).toEqual(['bon', '8812']);
  await expect(rangBon.locator('[data-role="ecrit-a-la-main"]').first()).toHaveText('Écrit à la main sur le BL : « Chantier essai B »');
  await photo(page, 't57-chantiers-apres');
});

test('BL-15 TU-27 un compte lecteur voit les bons dans leurs quatre états et « Voir le BL », mais aucun bouton qui écrit', async ({ page }) => {
  // 8813 retrouvé, 8820 fournisseur différent, 8824 pas reçu, 8812 validé ; 8817 refusé, pour que « Reprendre » existe aussi.
  await ouvrir(page, (x) => ({ ...x, gestes: { ...x.gestes, [`8817|${ID(3)}`]: { geste: 'refuse', ordre: 11 } } }));
  await ouvrirEtapeBons(page);
  const ecritures = [['8813', 'valider-bl'], ['8813', 'refuser-bl'], ['8812', 'defaire-bl'], ['8817', 'reprendre-bl'], ['8820', 'forcer-bl'], ['8824', 'chercher-bl']];
  // Témoin : le même jeu, vu par un éditeur, montre chacun de ces boutons (sinon leur absence ne prouverait rien).
  for (const [n, action] of ecritures) await expect(bon(page, n).locator(`[data-action="${action}"]`)).toBeVisible();
  await expect(bloc(page).locator('[data-action="valider-tous-bl"]')).toBeVisible();
  // Le compte devient lecteur (la coque le dit par `ctx.compte.role`).
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await rondBons(page).click(); await rondBons(page).click(); // l'étape fermée puis rouverte : elle est redessinée
  for (const n of ['8812', '8813', '8817', '8820', '8824']) await expect(bon(page, n)).toBeVisible();
  for (const [n, action] of ecritures) await expect(bon(page, n).locator(`[data-action="${action}"]`)).toHaveCount(0);
  await expect(bloc(page).locator('[data-action="valider-tous-bl"]')).toHaveCount(0);
  // Il ne reste que lire : aucun autre bouton d'action dans l'étape.
  expect(await bloc(page).locator('[data-action]').evaluateAll((l) => [...new Set(l.map((x) => x.dataset.action))].sort())).toEqual(['voir-bl']);
  await bon(page, '8813').locator('[data-action="voir-bl"]').click();
  await expect(page.locator('[data-role="colonne-pdf"] [data-role="nom-du-bl"]')).toHaveText('BL 8813');
  expect(await gestes(page)).toEqual([]);
});
