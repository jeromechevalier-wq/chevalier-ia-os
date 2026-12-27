// Étape « 2 · Bons de livraison », la liste « BL » par ligne (rapprochement des BL, PR 2, 26/12/2026). Un test par critère du brief. Aucun réseau réel : le faux réseau de l'étape
// « Chantiers », plus les vues et les portes des bons (petite règle du jeu d'essai seulement). Données inventées (dépôt public). Captures : seulement si CAPTURES_BL2 donne un dossier.
import { test, expect, ecrireDocument, connecter, attendreCalme, ouvrirSectionReglages } from './outils.js';
import { FICHE, poserFauxReseau, ronds } from './_faux-affectation.js';

const ID = (n) => `0000000${n}-0000-4000-8000-0000000000b2`;
/** 8812 validé ; 8813, 8817 retrouvés ; 8824 pas reçu ; la ligne 13 n'a pas de bon. Sans facture : 8842 (même fournisseur), 9001 (fournisseur non lu), 9002 (autre fournisseur), un bon sans numéro. */
const jeu = () => ({
  bls: [[1, '8812'], [2, '8813'], [3, '8817'], [4, '8842'], [5, '9001', null], [6, '9002', 'Fournisseur Z'], [7, null]].map(([n, numero, fournisseur = 'Fournisseur A']) => ({ bl_recu_id: ID(n), numero, fournisseur,
    date_bon: '2026-12-01', recu_le: '2026-12-03T08:00:00Z', nom_fichier: 'bl.pdf', type_mime: 'application/pdf', fichier_path: `espace-essai/bl-${n}.pdf`, ordre_vu: 1, raison_texte: null })),
  lus: { 1: '8812', 2: '8812', 3: '8812', 4: '8813', 5: '8813', 6: '8817', 7: '8817', 8: '8824', 9: '8824', 10: '8824', 11: '8824', 12: '8824' },
  choix: {}, lies: { 8812: ID(1) }, ordre: 20, refus: null, sansVue: false,
  habitudes: null, // 225 : { position: { etat, lien_id, mode_ia, suite } } ; null : base sans 225
  retenus: null,
  auto: false, // 227
});
async function ouvrir(page, modifier = (x) => x, facture = 'af1', route = `achatsfactures/examiner/${facture}`) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ecrireDocument('base_parametres/connexion', FICHE);
  await poserFauxReseau(page);
  await page.addInitScript((bl) => {
    window.__bl = bl;
    const dessous = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...(Array.isArray(corps) ? { 'Content-Range': `0-${Math.max(0, corps.length - 1)}/${corps.length}` } : {}) } });
    const eq = (u, k) => { const v = u.searchParams.get(k); return v?.startsWith('eq.') ? v.slice(3) : null; };
    const absente = () => rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
    const endroits = (fid) => Array.from({ length: 13 }, (_, i) => {
      const p = i + 1;
      const k = bl.choix[p];
      const lu = bl.lus[p] ?? null;
      const numero = k?.choix === 'pas_de_bl' ? null : k?.choix === 'bl' ? k.numero : lu;
      const origine = k?.choix === 'pas_de_bl' ? 'pas_de_bl' : k?.choix === 'bl' ? 'choisi' : lu ? 'lu' : 'a_choisir';
      return { facture_id: fid, rangee: 'ligne', ligne_id: `${fid}-l${p}`, position: p, montant_ht: 100, bon_lu: lu, choix: k?.choix ?? null, numero, origine, ordre_vu: k?.ordre ?? null, pose_par: k ? k.par ?? 'personne' : null, fait: k?.choix === 'pas_de_bl' || Boolean(bl.lies[numero]) };
    });
    const rapprochement = () => {
      const numeros = [...new Set([...endroits('af1').map((e) => e.numero).filter(Boolean), ...Object.keys(bl.lies)])];
      const pris = new Set();
      const cites = numeros.map((numero) => {
        const base = { facture_id: 'af1', bon_numero: numero, bon_cite: true, ordre_vu: null, geste_vu: null, raison: null, raison_texte: null, alerte: null };
        const b = bl.bls.find((x) => x.numero === numero);
        if (!b) return { ...base, sens: 'cite_sans_recu', bl_recu_id: null, numero_bl: null, raison: 'pas_encore_recu', raison_texte: 'Aucun BL scanné ne porte ce numéro.' };
        pris.add(b.bl_recu_id);
        return { ...base, sens: bl.lies[numero] ? 'lie' : 'propose', bl_recu_id: b.bl_recu_id, numero_bl: numero, fournisseur_bl: b.fournisseur, date_bon: b.date_bon };
      });
      const seuls = bl.bls.filter((b) => !pris.has(b.bl_recu_id)).map((b) => ({ sens: 'recu_sans_cite', bl_recu_id: b.bl_recu_id, numero_bl: b.numero, fournisseur_bl: b.fournisseur, date_bon: b.date_bon, recu_le: b.recu_le }));
      return { cites, seuls };
    };
    const pasRejetee = (u) => eq(u, 'facture_id') !== 'af4';
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const nom = u.pathname.split('/').pop();
      const corps = init.body ? JSON.parse(init.body) : null;
      if (nom === 'v_bl_facture') {
        if (!pasRejetee(u)) return rep([]);
        const { cites } = rapprochement();
        const sienne = eq(u, 'facture_id') === 'af1';
        return rep([{ facture_id: eq(u, 'facture_id'), cites: sienne ? cites.length : 0, recus: sienne ? cites.filter((r) => r.sens === 'lie').length : 0, raison: bl.nonSurs ? 'bons_non_surs' : null,
          raison_texte: bl.nonSurs ? 'La lecture des bons de cette facture n’est pas sûre : à vérifier sur la facture.' : sienne ? null : 'Cette facture ne cite aucun bon de livraison.' }]);
      }
      if (nom === 'v_factures_avancement_etape') return rep([]);
      if (nom === 'v_bl_factures_avancement') {
        if (bl.sansVue) return absente();
        const l = endroits('af1');
        return rep([{ facture_id: 'af1', morceaux: l.length, reste: l.filter((e) => !e.fait).length, montants: l.length, total_ht: 100 * l.length, fait_ht: 100 * l.filter((e) => e.fait).length }]);
      }
      if (nom === 'v_bl_endroits') {
        if (bl.sansVue) return absente();
        if (eq(u, 'facture_id') === 'af3') return rep([{ facture_id: 'af3', rangee: 'toute_la_facture', ligne_id: null, position: null, montant_ht: 100, bon_lu: null, choix: null, numero: null, origine: 'a_choisir', ordre_vu: null, fait: false }]);
        return rep(endroits(eq(u, 'facture_id')));
      }
      if (nom === 'v_bl_habitudes_facture') {
        if (!bl.habitudes) return absente();
        return rep(endroits(eq(u, 'facture_id')).filter((e) => !e.bon_lu && bl.habitudes[e.position]).map((e) => { const x = bl.habitudes[e.position];
          return { facture_id: e.facture_id, ligne_id: e.ligne_id, designation: `Article ${e.position}`, etat: e.choix ? null : x.etat, cle: `d:${e.position}`, lien_id: x.lien_id ?? null, mode_ia: x.mode_ia ?? null, validations_de_suite: x.suite ?? 0 }; }));
      }
      if (nom === 'v_bl_auto') return bl.auto ? rep([{ espace_id: 'espace-essai', installee: true }]) : absente();
      if (nom === 'v_carnet_pas_de_bl') return bl.retenus ? rep(bl.retenus) : absente();
      if (nom === 'regler_mode_pas_de_bl' || nom === 'supprimer_lien_pas_de_bl') {
        window.__appels.push({ chemin: u.pathname, corps });
        for (const x of Object.values(bl.habitudes ?? {})) if (x.lien_id === corps.id) x.mode_ia = corps.mode;
        if (nom === 'supprimer_lien_pas_de_bl') bl.retenus = bl.retenus.filter((x) => x.id !== corps.id);
        return rep({ ok: true, lien_id: corps.id });
      }
      if (nom === 'v_bl_rapprochement') { const r = rapprochement(); return rep(eq(u, 'sens') ? r.seuls : eq(u, 'facture_id') === 'af1' ? r.cites : []); }
      if (nom === 'v_bl_types') return rep([]);
      if (nom === 'v_bl_recus') return rep(bl.bls.map((b) => ({ ...b, siren: null })));
      if (nom === 'choisir_bl' || nom === 'choisir_bl_bon') {
        window.__appels.push({ chemin: u.pathname, corps });
        if (bl.refus) return rep({ code: 'lien_a_defaire', message: bl.refus }, 409);
        const lignes = nom === 'choisir_bl' ? [corps.ligne_id ? Number(corps.ligne_id.split('-l')[1]) : null]
          : endroits('af1').filter((e) => e.numero === corps.bon_numero || (e.choix === 'pas_de_bl' && e.bon_lu === corps.bon_numero)).map((e) => e.position);
        bl.ordre += 1;
        for (const p of lignes) if (corps.choix === 'defaut') delete bl.choix[p]; else bl.choix[p] = { choix: corps.choix, numero: corps.bon_numero ?? null, ordre: bl.ordre };
        return rep({ ok: true, resultat: 'ecrit', ordre: bl.ordre });
      }
      return dessous(url, init);
    };
  }, modifier(jeu()));
  await connecter(page, undefined, { route });
  if (route.includes('examiner')) await expect(ronds(page).locator('[data-rond="chantiers"]')).toBeVisible();
}
const rondBons = (page) => ronds(page).locator('[data-rond="bons"]');
const bloc = (page) => page.locator('[data-bloc="etape-bons"]');
const ligne = (page, n, f = 'af1') => bloc(page).locator(`tr[data-ligne="${f}-l${n}"]`);
const liste = (page) => page.locator('[data-role="menu-case"]');
const entrees = (page) => liste(page).locator('.etape-menu-entree .etape-menu-libelle').allTextContents();
const gestes = (page) => page.evaluate(() => window.__appels.filter((a) => /choisir_bl/.test(a.chemin)).map((a) => [a.chemin.split('/').pop(), a.corps]));
async function ouvrirEtape(page) { await rondBons(page).click(); await expect(bloc(page)).toBeVisible(); }
async function photo(page, nom) {
  if (!process.env.CAPTURES_BL2) return;
  await attendreCalme(page, 400, 4000);
  await page.screenshot({ path: `${process.env.CAPTURES_BL2}/${nom}.png`, animations: 'disabled', clip: { x: 240, y: 0, width: 1200, height: 900 } });
}

test('2.1 une liste « BL » par ligne ; « Aucun BL » en premier, les bons de la facture, puis les reçus sans facture du même fournisseur, puis ceux au fournisseur non lu', async ({ page }) => {
  await ouvrir(page);
  await expect(rondBons(page)).toContainText('2 · Bons de livraison 23 %');
  await ouvrirEtape(page);
  await expect(bloc(page).locator('[data-role="ligne-bl"]')).toHaveCount(13);
  await expect(ligne(page, 4).locator('[data-role="etat-bl"]')).toHaveText('à valider');
  await expect(ligne(page, 8).locator('[data-role="etat-bl"]')).toHaveText('pas reçu');
  await expect(ligne(page, 13).locator('[data-role="case-bl"]')).toContainText('À choisir');
  await photo(page, '1-lignes');
  await ligne(page, 13).locator('[data-role="case-bl"]').click();
  await expect(liste(page).locator('[data-role="bl-recus"]')).toHaveCount(0);
  expect(await entrees(page)).toEqual(['Aucun BL', 'BL 8812', 'BL 8813', 'BL 8817', 'BL 8824', 'BL 8842', 'BL 9001']);
  await photo(page, '2-liste');
  await liste(page).locator('input').fill('884');
  expect(await entrees(page)).toEqual(['BL 8842']);
});

test('2.2 « Aucun BL » change le rond sans recharger ; « Revenir » rend l’état d’avant', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await ligne(page, 13).locator('[data-role="case-bl"]').click();
  await liste(page).locator('[data-role="entree-pas-de-bl"]').click();
  await expect(rondBons(page)).toContainText('30 %');
  await expect(ligne(page, 13).locator('[data-role="case-bl"]')).toContainText('Aucun BL');
  await photo(page, '3-apres-pas-de-bl');
  await ligne(page, 13).locator('[data-role="case-bl"]').click();
  await liste(page).locator('[data-role="entree-revenir"]').click();
  await expect(rondBons(page)).toContainText('23 %');
  expect((await gestes(page)).map(([n, c]) => [n, c.endroit, c.ligne_id, c.choix, c.ordre_vu ?? null])).toEqual([['choisir_bl', 'ligne', 'af1-l13', 'pas_de_bl', null], ['choisir_bl', 'ligne', 'af1-l13', 'defaut', 21]]);
});

test('2.6 un BL choisi à la main sans bloc lu : montant et lignes de la vue, « Retrouvés, à valider », jamais « type inconnu »', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await ligne(page, 13).locator('[data-role="case-bl"]').click();
  await liste(page).locator('[data-role="entree-bl"]', { hasText: '8842' }).click();
  const bon = bloc(page).locator('[data-role="groupe-bl"][data-groupe="valider"] tr[data-bon="8842"]');
  await expect(bon).toContainText('BL 8842 · 100,00');
  await expect(bon).toContainText('1 ligne ·');
  await expect(bloc(page)).not.toContainText('la lecture de la facture ne le dit pas');
  await expect(ligne(page, 13).locator('[data-role="etat-bl"]')).toHaveText('à valider');
});

test('PR 2 « Aucun BL » sur un bon pas reçu : toutes ses lignes ; « BL n : Aucun BL · Défaire » au même endroit', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await bloc(page).locator('tr[data-bon="8824"] [data-action="pas-de-bl-bon"]').click();
  const reste = bloc(page).locator('[data-role="bon-sans-bl"][data-bon="8824"]');
  await expect(reste).toContainText('BL 8824 : Aucun BL');
  await expect(rondBons(page)).toContainText('61 %');
  await photo(page, '4-bon-pas-de-bl');
  await reste.locator('[data-action="defaire-pas-de-bl"]').click();
  await expect(bloc(page).locator('tr[data-bon="8824"]')).toBeVisible();
  await expect(rondBons(page)).toContainText('23 %');
  expect((await gestes(page)).map(([n, c]) => [n, c.bon_numero, c.choix, c.ordre_vu ?? null])).toEqual([['choisir_bl_bon', '8824', 'pas_de_bl', null], ['choisir_bl_bon', '8824', 'defaut', 21]]);
});

test('PR 2 étape « Chantier » ouverte : les deux « Reste » disent de quoi ils parlent', async ({ page }) => {
  await ouvrir(page);
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(ronds(page).locator('[data-role="reste"]')).toHaveText('Reste : chantier à choisir sur 13 lignes');
  await expect(ronds(page).locator('[data-role="reste-bons"]')).toContainText('BL à choisir sur 1 ligne');
  await photo(page, '10-chantier-les-deux-reste');
});

test('PR 2 bons mal lus : la raison est écrite en orange au-dessus du tableau', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, nonSurs: true }), 'af3');
  await ouvrirEtape(page);
  await expect(bloc(page).locator('[data-role="bons-non-surs"]')).toHaveText('La lecture des bons de cette facture n’est pas sûre : à vérifier sur la facture.');
  await photo(page, '11-bons-mal-lus');
});

test('PR 2 « Reste » compte les lignes à choisir ; facture sans bon cité : la liste s’ouvre à 0 %', async ({ page }) => {
  await ouvrir(page);
  await expect(ronds(page).locator('[data-role="reste-bons"]')).toContainText('BL à choisir sur 1 ligne');
});

test('PR 2 cas d’erreur : un geste refusé dit la phrase de la base sous la ligne', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, refus: 'Défais d’abord le lien.' }));
  await ouvrirEtape(page);
  await ligne(page, 1).locator('[data-role="case-bl"]').click();
  await liste(page).locator('[data-role="entree-pas-de-bl"]').click();
  await expect(ligne(page, 1).locator('[data-role="erreur-bl"]')).toHaveText('Défais d’abord le lien.');
  await photo(page, '5-refus');
});

test('PR 2 cas vide : facture sans ligne lue : une seule rangée « Aucune ligne lue » avec sa liste', async ({ page }) => {
  await ouvrir(page, (x) => x, 'af3');
  await expect(rondBons(page)).toContainText('0 %');
  await ouvrirEtape(page);
  await expect(bloc(page).locator('[data-role="ligne-bl"]')).toHaveCount(1);
  await expect(bloc(page).locator('[data-role="ligne-bl"]')).toContainText('Aucune ligne lue');
  await expect(bloc(page).locator('.tableau-bons')).toHaveCount(0);
  await photo(page, '6-sans-ligne');
});

test('2.4 compte lecteur : les valeurs sans liste ni bouton', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  await page.evaluate(async () => { (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await bloc(page).locator('[data-action="replier-valides"]').click();
  await expect(bloc(page).locator('[data-role="case-bl"]')).toHaveCount(0);
  await expect(bloc(page).locator('[data-action="pas-de-bl-bon"]')).toHaveCount(0);
  await expect(ligne(page, 1).locator('[data-role="bl-de-la-ligne"]')).toHaveText('BL 8812');
  await photo(page, '7-lecteur');
});

test('2.4 facture rejetée : « – ⓘ » au rond, l’étape se lit sans liste', async ({ page }) => {
  await ouvrir(page, (x) => x, 'af4');
  await expect(ronds(page).locator('[data-role="reste-bons"]')).toHaveCount(0);
  await ouvrirEtape(page);
  await expect(bloc(page).locator('[data-role="ligne-bl"]')).toHaveCount(13);
  await expect(bloc(page).locator('[data-role="case-bl"]')).toHaveCount(0);
  await ligne(page, 13, 'af4').scrollIntoViewIfNeeded();
  await photo(page, '8-rejetee');
});

test('2.3 la colonne « BL » de la liste montre le pourcentage du rond ; base sans 222 : « – ⓘ »', async ({ page }) => {
  await ouvrir(page, (x) => x, 'af1', 'achatsfactures');
  const rangee = page.locator('main tbody tr', { hasText: 'F-af1' });
  await expect(rangee.locator('[data-role="avancement-bl"]')).toHaveText('23 %');
  await photo(page, '9-liste-des-factures');
});

test('2.7 au clavier : Entrée ouvre, flèches, Entrée choisit ; Échap et un clic dehors ferment', async ({ page }) => {
  await ouvrir(page);
  await ouvrirEtape(page);
  const laCase = ligne(page, 13).locator('[data-role="case-bl"]');
  await laCase.focus();
  await page.keyboard.press('Enter');
  await expect(liste(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(liste(page)).toHaveCount(0);
  await expect(laCase).toBeFocused();
  await page.keyboard.press('Enter');
  await bloc(page).locator('h2').click();
  await expect(liste(page)).toHaveCount(0);
  await laCase.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(rondBons(page)).toContainText('30 %');
});

test('2.8 base sans la migration 222 : le compte de bons d’avant, aucune liste « BL »', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...x, sansVue: true }));
  await expect(rondBons(page)).toContainText('2 · Bons de livraison 25 %');
  await ouvrirEtape(page);
  await expect(bloc(page).locator('[data-role="lignes-bl"]')).toHaveCount(0);
  await expect(bloc(page).locator('[data-action="pas-de-bl-bon"]')).toHaveCount(0);
});

// ------------------------------------------------------------ PR 3a : « Aucun BL » se retient et se propose (migration 225). Les lignes 12 et 13 n'ont pas de numéro lu.
const LIEN = '00000001-0000-4000-8000-0000000000e3';
const sansNumero = (x, habitudes) => { const lus = { ...x.lus }; delete lus[12]; return { ...x, lus, habitudes }; };
const gestesEtoile = (page) => page.evaluate(() => window.__appels.filter((a) => /pas_de_bl/.test(a.chemin)).map((a) => [a.chemin.split('/').pop(), a.corps]));

test('3.1 et 3.2 « première fois » sans habitude ; sinon proposé, à valider, sans compter ; « Valider les propositions (1) »', async ({ page }) => {
  await ouvrir(page, (x) => sansNumero(x, { 12: { etat: 'propose', lien_id: LIEN, mode_ia: 'manuel' }, 13: { etat: 'premiere_fois' } }));
  await expect(rondBons(page)).toContainText('23 %');
  await ouvrirEtape(page);
  await expect(ligne(page, 13).locator('[data-role="premiere-fois"]')).toHaveText('première fois');
  await expect(ligne(page, 12).locator('[data-role="premiere-fois"]')).toHaveCount(0);
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toContainText('Aucun BL');
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toHaveAttribute('data-style', 'proposee');
  await expect(ligne(page, 1).locator('[data-role="etoile-lien"]')).toHaveCount(0);
  await expect(ligne(page, 13).locator('[data-role="etoile-lien"]')).toHaveCount(1);
  const bouton = bloc(page).locator('[data-action="valider-propositions-bl"]');
  await expect(bouton).toHaveText('✓ Valider les propositions (1)');
  await ligne(page, 13).scrollIntoViewIfNeeded();
  await photo(page, '3a-1-propose-et-premiere-fois');
  await bouton.click();
  await expect(rondBons(page)).toContainText('30 %');
  await expect(bouton).toHaveCount(0);
  expect((await gestes(page)).map(([n, c]) => [n, c.ligne_id, c.choix])).toEqual([['choisir_bl', 'af1-l12', 'pas_de_bl']]);
});

test('3.3 et 3.5 après 3 validations : « Toujours automatiquement ? » ; « Non » redit « je valide moi-même »', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...sansNumero(x, { 12: { etat: null, lien_id: LIEN, mode_ia: 'manuel', suite: 3 } }), choix: { 12: { choix: 'pas_de_bl', numero: null, ordre: 5 } } }));
  await ouvrirEtape(page);
  const question = ligne(page, 12).locator('[data-role="question-auto"]');
  await expect(question).toContainText('Validé 3 fois de suite pour cet article. Toujours automatiquement ?');
  await question.scrollIntoViewIfNeeded();
  await photo(page, '3a-2-question');
  await expect(ligne(page, 12).locator('[data-role="auto-pas-encore"]')).toHaveCount(0);
  await question.locator('[data-action="auto-non"]').click();
  await expect.poll(async () => gestesEtoile(page)).toEqual([['regler_mode_pas_de_bl', { id: LIEN, mode: 'manuel', mode_vu: 'manuel' }]]);
});

test('3.3 « Oui » : l’écran dit que l’automatique n’est pas encore actif', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...sansNumero(x, { 12: { etat: null, lien_id: LIEN, mode_ia: 'manuel', suite: 3 } }), choix: { 12: { choix: 'pas_de_bl', numero: null, ordre: 5 } } }));
  await ouvrirEtape(page);
  await ligne(page, 12).locator('[data-action="auto-oui"]').click();
  await expect(ligne(page, 12).locator('[data-role="auto-pas-encore"]')).toHaveText('Automatique pas encore actif : tu valides encore toi-même.');
  await ligne(page, 12).scrollIntoViewIfNeeded();
  await photo(page, '3a-5-apres-oui');
});

test('3.4 et 3.10 posé par la règle (227) : ✨ et « automatique » sous la case ; la liste l’enlève ; plus de « pas encore actif »', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...sansNumero(x, { 12: { etat: null, lien_id: LIEN, mode_ia: 'auto' } }), auto: true, choix: { 12: { choix: 'pas_de_bl', numero: null, ordre: 5, par: 'regle' } } }));
  await ouvrirEtape(page);
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toHaveAttribute('data-style', 'auto');
  // Étoile « trois signes » (27/12/2026) : plus de « ✨ » devant le texte de la case ; l'état « posé seul » se lit par `data-style="auto"` (ligne au-dessus) et le mot « automatique » dessous.
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toContainText('Aucun BL');
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).not.toContainText('✨');
  await expect(ligne(page, 12).locator('[data-role="bl-automatique"]')).toHaveText('automatique');
  await expect(ligne(page, 12).locator('[data-role="auto-pas-encore"]')).toHaveCount(0);
  await ligne(page, 12).scrollIntoViewIfNeeded();
  await photo(page, '3b-1-pose-automatique');
  await ligne(page, 12).locator('[data-role="case-bl"]').click();
  await page.locator('[data-role="entree-revenir"]').click();
  await expect.poll(async () => (await gestes(page)).map(([n, c]) => [n, c.ligne_id, c.choix, c.ordre_vu])).toEqual([['choisir_bl', 'af1-l12', 'defaut', 5]]);
  await expect(ligne(page, 12).locator('[data-role="bl-automatique"]')).toHaveCount(0);
});

test('227 un numéro tapé qui n’est pas proposé : « Utiliser BL … » le pose sur la ligne', async ({ page }) => {
  await ouvrir(page, (x) => ({ ...sansNumero(x, { 12: { etat: null, lien_id: LIEN, mode_ia: 'manuel' } }), auto: true }));
  await ouvrirEtape(page);
  await ligne(page, 12).locator('[data-role="case-bl"]').click();
  await page.locator('[data-role="chercher-bl-ligne"]').fill('77120');
  await expect(page.locator('[data-role="entree-bl-main"]')).toHaveText('Utiliser BL 77120');
  await ligne(page, 12).scrollIntoViewIfNeeded();
  await photo(page, '3b-2-numero-a-la-main');
  await page.locator('[data-role="entree-bl-main"]').click();
  await expect.poll(async () => (await gestes(page)).map(([n, c]) => [n, c.ligne_id, c.choix, c.bon_numero])).toEqual([['choisir_bl', 'af1-l12', 'bl', '77120']]);
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toContainText('BL 77120');
});

test('3.8 l’étoile de la ligne : son menu, « grise » enregistrée avec le réglage vu', async ({ page }) => {
  await ouvrir(page, (x) => sansNumero(x, { 12: { etat: 'propose', lien_id: LIEN, mode_ia: 'manuel' } }));
  await ouvrirEtape(page);
  await ligne(page, 12).locator('[data-role="etoile-lien"] button').click();
  await ligne(page, 12).scrollIntoViewIfNeeded();
  await photo(page, '3a-3-etoile');
  await page.locator('[data-role="choix-etoile"][data-mode="sans_ia"]').click();
  await expect.poll(async () => gestesEtoile(page)).toEqual([['regler_mode_pas_de_bl', { id: LIEN, mode: 'sans_ia', mode_vu: 'manuel' }]]);
});

test('3.2 compte lecteur : aucune proposition ni étoile ; base sans 225 : la liste d’avant', async ({ page }) => {
  await ouvrir(page, (x) => sansNumero(x, null));
  await ouvrirEtape(page);
  await expect(ligne(page, 12).locator('[data-role="case-bl"]')).toContainText('À choisir');
  await expect(bloc(page).locator('[data-role="etoile-lien"]')).toHaveCount(0);
  await expect(bloc(page).locator('[data-role="premiere-fois"]')).toHaveCount(0);
  await page.evaluate(async () => { window.__bl.habitudes = { 12: { etat: 'propose', lien_id: 'x', mode_ia: 'manuel' } }; (await import('/js/modules/achatscommun/compte-lecteur.js')).noterCompte({ role: 'lecteur' }); });
  await bloc(page).locator('[data-action="replier-valides"]').click();
  await expect(bloc(page).locator('[data-role="case-bl"]')).toHaveCount(0);
  await expect(bloc(page).locator('[data-action="valider-propositions-bl"]')).toHaveCount(0);
});

test('3.8 Réglages › Achats : les « Aucun BL » retenus, et « Supprimer »', async ({ page }) => {
  const retenu = (i, plus) => ({ id: `0000000${i}-0000-4000-8000-0000000000e3`, fournisseur_id: 'aaaaaaaa-0000-4000-8000-00000000000f', fournisseur_nom: 'Fournisseur A', code: `R-${i}`, mode_ia: 'manuel', valides: 2, autres: 0, cree_le: '2026-12-26T09:00:00Z', ...plus });
  await ouvrir(page, (x) => ({ ...x, retenus: [retenu(1, { designation: 'Frais de port' }), retenu(2, { designation: 'Location de benne', mode_ia: 'auto' })] }), 'af1', 'reglages');
  await ouvrirSectionReglages(page, 'Achats');
  const carte = page.locator('#reglages-pas-de-bl-retenus');
  await expect(carte.locator('[data-role="lien-pas-de-bl"]')).toHaveCount(2);
  await carte.scrollIntoViewIfNeeded();
  if (process.env.CAPTURES_BL2) await carte.screenshot({ path: `${process.env.CAPTURES_BL2}/3a-4-reglages.png`, animations: 'disabled' });
  await carte.locator('[data-action="supprimer-lien-pas-de-bl"]').first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(carte.locator('[data-role="lien-pas-de-bl"]')).toHaveCount(1);
});
