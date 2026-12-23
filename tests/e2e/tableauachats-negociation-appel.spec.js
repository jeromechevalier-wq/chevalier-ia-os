// Négociation des hausses, partie 1, PR B2 (01/12/2026, dessins v2 validés par Jérôme, diapos 3, 5 et 6) : le cadre dans le détail du Tableau de bord
// et la case « Économies obtenues » de l'onglet Dirigeant. Un test par point (le nom commence par son numéro), une capture par point.
//  B4-7 le MÊME cadre dans le détail d'un fournisseur du Tableau de bord ; B6-4 un ancien lien de la fiche d'appel (retirée le 02/12/2026) tombe sur Prix et hausses ; B7-1 la case Dirigeant (deux montants, article et fournisseurs négociés) ; B7-2 ses deux ⓘ avec lettres ;
//  B7-3 cas vide ; B7-4 cas d'erreur + « Réessayer » ; B7-5 la case se lit toute seule : le reste du Dirigeant s'affiche sans l'attendre.
// Réseau SIMULÉ (window.__accesBase), aucun appel réel. Données : tests/fixtures/achats/tableauachats.js (fictives) + des lignes de v_negociations posées par le test. Ordinateur seulement (décision du 01/12/2026).
// Captures : par défaut tests/e2e/captures/tableauachats-negociation-appel/ ; la variable CAPTURES_NEGOCIATION_B2 les range ailleurs (elles ne se commitent jamais).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { poserFauxCarnets, carnetsSimples } from './_faux-carnets.js';
import { jeuTableauAchats, FOURNISSEURS } from '../fixtures/achats/tableauachats.js';

const DOSSIER = process.env.CAPTURES_NEGOCIATION_B2 ? `${process.env.CAPTURES_NEGOCIATION_B2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/tableauachats-negociation-appel/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const { aciers, beton, quinc } = FOURNISSEURS;

const neg = (x) => ({ decision_id: 'd0', article_fournisseur_id: 'art-x', fournisseur_id: aciers.id, fournisseur: aciers.nom, designation: 'Article', reference_fournisseur: null, unite_prix: 'palette', reference_decision_id: 'ref-x', decision_archivee_le: null, resultat: null,
  prix_obtenu: null, date_fin: null, note: null, saisi_le: null, etat: 'a_negocier', terminee_sans_resultat: false, fin_le: null, depuis: jour(-3), jours_depuis: 3, en_retard: false, prix_avant: 108, date_avant: jour(-14), prix_moyen_avant: 103,
  mois_couverts_avant: 12, quantite_periode: 50, mois_couverts: 12, quantite_an: 50, surcout_an: 300, surcout_an_moyen: 100, economies_an: null, economies_an_moyen: null, en_jeu_an: 300, en_jeu_an_moyen: 100, reference_decision_id: 'ref-1', ...x });
const calc = (x) => ({ fournisseur_id: aciers.id, fournisseur: aciers.nom, mois_couverts: 12, periode_mois: 12, nb_achats_periode: 3, ...x });

/** Aciers (A, la plus grosse dépense) : 2 articles à négocier (700 € et 220 €) et 1 négocié (1 200 € et 720 €) ; Béton (B) : 1 négocié (500 € et 200 €) ; Béton est le moins cher, Quincaillerie (C) pour le sable au prix moyen. */
function jeuNegociation() {
  return {
    negociations: [
      neg({ decision_id: 'd-par', article_fournisseur_id: 'art-par', designation: 'Parpaing creux 20', reference_fournisseur: 'PAR20' }),
      neg({ decision_id: 'd-sab', article_fournisseur_id: 'art-sab', designation: 'Sable 0/4', reference_fournisseur: 'SAB04', unite_prix: 'tonne', prix_avant: 106, date_avant: jour(-12), prix_moyen_avant: 102, quantite_periode: 80, quantite_an: 80,
        surcout_an: 400, surcout_an_moyen: 120, en_jeu_an: 400, en_jeu_an_moyen: 120, reference_decision_id: 'ref-2' }),
      neg({ decision_id: 'd-cim', article_fournisseur_id: 'art-cim', designation: 'Ciment CEM II 35 kg', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 95, saisi_le: `${jour(-1)}T09:00:00Z`, prix_avant: 105, date_avant: jour(-20), prix_moyen_avant: 101,
        quantite_periode: 120, quantite_an: 120, economies_an: 1200, economies_an_moyen: 720, surcout_an: null, surcout_an_moyen: null, en_jeu_an: 1200, en_jeu_an_moyen: 720 }),
      neg({ decision_id: 'd-tre', article_fournisseur_id: 'art-tre', fournisseur_id: beton.id, fournisseur: beton.nom, designation: 'Treillis soudé ST25', unite_prix: 'panneau', etat: 'negociee', resultat: 'obtenu', prix_obtenu: 98,
        saisi_le: `${jour(-1)}T10:00:00Z`, prix_avant: 103, date_avant: jour(-19), prix_moyen_avant: 100, quantite_periode: 100, quantite_an: 100, economies_an: 500, economies_an_moyen: 200, surcout_an: null, surcout_an_moyen: null,
        en_jeu_an: 500, en_jeu_an_moyen: 200 }),
    ],
    totaux: [
      { fournisseur_id: aciers.id, fournisseur: aciers.nom, total: false, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 1200, economies_an_moyen: 720, nb_sans_economies: 0 },
      { fournisseur_id: beton.id, fournisseur: beton.nom, total: false, nb_a_negocier: 0, surcout_a_negocier_an: null, surcout_a_negocier_an_moyen: null, nb_negociees: 1, nb_fournisseurs_negocies: 1, economies_an: 500, economies_an_moyen: 200, nb_sans_economies: 0 },
      { fournisseur_id: null, fournisseur: null, total: true, nb_a_negocier: 2, surcout_a_negocier_an: 700, surcout_a_negocier_an_moyen: 220, nb_negociees: 2, nb_fournisseurs_negocies: 2, economies_an: 1700, economies_an_moyen: 920, nb_sans_economies: 0 },
    ],
    calculs: [
      calc({ article_fournisseur_id: 'art-par', article_reference_id: 'g1', quantite_periode: 50, article_moins_cher_id: 'art-parB', fournisseur_moins_cher: beton.nom, prix_dernier: 108, prix_moins_cher: 102, ecart_unitaire: 6, surcout_an: 300,
        prix_moyen: 103, article_moins_cher_moyen_id: 'art-parB', fournisseur_moins_cher_moyen: beton.nom, prix_moyen_moins_cher: 101, ecart_unitaire_moyen: 2, surcout_an_moyen: 100, unite: 'palette' }),
      calc({ article_fournisseur_id: 'art-sab', article_reference_id: 'g2', quantite_periode: 80, article_moins_cher_id: 'art-sabB', fournisseur_moins_cher: beton.nom, prix_dernier: 106, prix_moins_cher: 101, ecart_unitaire: 5, surcout_an: 400,
        prix_moyen: 102, article_moins_cher_moyen_id: 'art-sabC', fournisseur_moins_cher_moyen: quinc.nom, prix_moyen_moins_cher: 100.5, ecart_unitaire_moyen: 1.5, surcout_an_moyen: 120, unite: 'tonne' }),
    ],
    agences: [{ id: 'e-nord', fournisseur_id: aciers.id, nom_agence: 'Agence Nord', ville: 'Ville-A', actif: true, fusionne_dans: null }, { id: 'e-sud', fournisseur_id: aciers.id, nom_agence: 'Agence Sud', ville: 'Ville-B', actif: true, fusionne_dans: null }],
  };
}

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `modes` (changeables ensuite dans window.__mode) : negociations | totaux | calculs | agences ('panne' ou 'absente'), vide (aucune négociation),
 * retenir (la lecture de v_negociations attend window.__liberer()).
 */
async function poserBase(page, modes = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  const jeu = jeuTableauAchats(jour);
  await page.addInitScript(([donnees, extra, m]) => {
    window.__requetes = [];
    window.__lectures = {};
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(200, lignes, { 'Content-Range': lignes.length ? `0-${lignes.length - 1}/${lignes.length}` : '*/0' });
    const selon = (mode) => (mode === 'panne' ? rep(500, { message: 'panne simulée' }) : mode === 'absente' ? rep(404, { code: 'relation_inconnue', message: 'Table ou vue inconnue.' }) : null);
    const filtrer = (lignes, u, champ) => {
      const f = u.searchParams.get(champ);
      if (!f) return lignes;
      if (f.startsWith('in.')) { const ids = JSON.parse(`[${f.slice(4, -1)}]`).map(String); return lignes.filter((x) => ids.includes(String(x[champ]))); }
      if (f.startsWith('eq.')) return lignes.filter((x) => String(x[champ]) === f.slice(3));
      return lignes;
    };
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        // Étape 4 des hausses : les carnets (posés par tests/e2e/_faux-carnets.js) ; sans eux, une base qui n'a pas la migration 137.
        const carnets = window.__lireCarnets?.(vue, u.searchParams);
        if (carnets) return Array.isArray(carnets.corps) ? liste(carnets.corps) : rep(carnets.statut, carnets.corps);
        window.__lectures[vue] = (window.__lectures[vue] ?? 0) + 1;
        const debut = Number(u.searchParams.get('offset') || 0);
        const lot = Number(u.searchParams.get('limit') || 1000);
        if (vue === 'v_negociations') {
          if (window.__mode.retenir) await new Promise((r) => { window.__liberer = r; });
          return selon(window.__mode.negociations) ?? liste(window.__mode.vide ? [] : filtrer(extra.negociations, u, 'fournisseur_id'));
        }
        if (vue === 'v_negociations_totaux') return selon(window.__mode.totaux) ?? liste(window.__mode.vide ? [] : extra.totaux);
        if (vue === 'v_hausses_calcul_surcout') return selon(window.__mode.calculs) ?? liste(filtrer(extra.calculs, u, 'article_fournisseur_id'));
        if (vue === 'fournisseurs') return liste(donnees.v_td_fournisseurs_fiches.map((f) => ({ id: f.fournisseur_id, siren: f.siren, nom: f.fournisseur })).filter((f) => !u.searchParams.get('id') || `eq.${f.id}` === u.searchParams.get('id')));
        if (vue === 'etablissements_fournisseur') return selon(window.__mode.agences) ?? liste(filtrer(extra.agences, u, 'fournisseur_id'));
        const lignes = donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        const part = lignes.slice(debut, debut + lot);
        return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, [jeu, jeuNegociation(), modes]);
}
const ouvrirDirigeant = async (page) => {
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.ta-grille[data-onglet="dirigeant"]')).toBeVisible();
};
const caseEco = (page) => page.locator('[data-role="economies-obtenues"]');

test('B4-7 le MÊME cadre « Négociations chez ce fournisseur » dans le détail d’un fournisseur du Tableau de bord, juste sous la carte du nom', async ({ page }, info) => {
  // 22/12/2026 : « Surcoût sur un an » est retiré, « Avoir demandé » vient des carnets : (108 − 102) × 50 + (106 − 101) × 80 = 700 €.
  await poserFauxCarnets(page, carnetsSimples({ par: { reference: 102, dernier: 108, avant: 10, apres: 50 }, sab: { reference: 101, dernier: 106, avant: 10, apres: 80 } }, { fournisseur: aciers.id }));
  await poserBase(page);
  await connecter(page, undefined, { route: 'tableauachats/tableau' });
  await page.locator('.ta-onglets [data-onglet="fournisseurs"]').click();
  await page.locator('tr[data-fournisseur] .ta-lien-ligne', { hasText: aciers.nom }).click();
  const detail = page.locator('[data-role="detail-fournisseur"]');
  await expect(detail).toBeVisible();
  const cadre = detail.locator('[data-role="negociation-detail"] [data-role="negociation-fiche"]');
  await expect(cadre.locator('[data-role="ligne-en-cours"]')).toHaveCount(2); // N3 : une ligne par article (plus de cartes)
  await cadre.locator('[data-action="contacter-groupe"]').click(); // l'avoir demandé est lu dans « Pour toi seulement », sous « Contacter le fournisseur »
  await expect(cadre.locator('[data-role="pour-toi-avoir"]')).toContainText(/Avoir demandé : 700,00\s*€/);
  await expect(cadre.locator('[data-role="pour-toi-surcout"]')).toHaveCount(0);
  await expect(cadre.locator('h3')).toHaveText('Négociations chez ce fournisseur');
  await expect(cadre.locator('[data-role="legende-fournisseurs"]')).toHaveCount(0); // plus de lettres : les noms
  // 22/12/2026 (4A-1, second hôte) : la bulle « détail » n'a plus ni prix moyen, ni « Moins cher ailleurs », ni « Surcoût ».
  const bulleDetail = cadre.locator('[data-role="ligne-en-cours"]').first().locator('[data-role="voir-detail-article"]');
  await bulleDetail.locator('summary').click();
  await expect(bulleDetail).toContainText('Dernier prix');
  await expect(bulleDetail).not.toContainText(/prix moyen|moins cher ailleurs|surcoût/i);
  await bulleDetail.locator('summary').click();
  // La dépense du fournisseur est dans la carte du détail.
  await expect(detail.locator('[data-ligne="depense"]')).toContainText(/Dépensé sur 12 mois : [\d\s]+€ HT/);
  // Juste sous la carte du nom : dans l'ordre du détail, le cadre vient avant le tableau des agences.
  const ordre = await detail.evaluate((d) => [...d.children].map((e) => (e.querySelector('[data-role="negociation-fiche"]') ? 'negociation' : e.querySelector('h3')?.textContent ?? '')));
  expect(ordre.indexOf('negociation')).toBe(1);
  // Un tri ou une recherche redessine le détail sans relire les négociations : le compteur ne bouge plus (l'onglet Dirigeant, ouvert d'abord, en a déjà fait une).
  const avant = await page.evaluate(() => window.__lectures.v_negociations);
  await page.getByRole('button', { name: /^SIREN/ }).first().click();
  await expect(cadre.locator('[data-role="ligne-en-cours"]')).toHaveCount(2);
  expect(await page.evaluate(() => window.__lectures.v_negociations)).toBe(avant);
  await cadre.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B4-7-cadre-detail-tableau-de-bord');
});

test('B6-4 un ancien lien tableauachats/appel/<fournisseur> (fiche d’appel retirée le 02/12/2026) tombe sur « Prix et hausses », jamais sur une page vide', async ({ page }) => {
  await poserBase(page);
  await connecter(page, undefined, { route: `tableauachats/appel/${aciers.id}` });
  await expect(page.locator('.ta-bouton[data-onglet="prix"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-role="fiche-appel"]')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => location.hash)).not.toContain('/appel/');
});

test('B7-1 la case « Économies obtenues » du Dirigeant : gros chiffre au dernier prix, second au prix moyen, « 2 articles négociés, chez 2 fournisseurs »', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirDirigeant(page);
  await expect(caseEco(page).locator('h3')).toContainText('Économies obtenues');
  await expect(caseEco(page).locator('[data-role="economies-dernier"]')).toContainText(/≈\s*1\s*700\s*€\/an/);
  await expect(caseEco(page).locator('[data-role="economies-moyen"]')).toContainText(/≈\s*920\s*€\/an/);
  await expect(caseEco(page)).toContainText('au dernier prix');
  await expect(caseEco(page)).toContainText('au prix moyen sur 12 mois');
  await expect(caseEco(page).locator('[data-role="economies-sous"]')).toHaveText('2 articles négociés, chez 2 fournisseurs');
  // Une cinquième case, seule sur sa ligne, avant le « Résumé du jour ».
  const ordre = await page.locator('.ta-grille[data-onglet="dirigeant"] > section').evaluateAll((l) => l.map((e) => e.getAttribute('data-role') || e.getAttribute('aria-label')));
  expect(ordre.indexOf('economies-obtenues')).toBe(4);
  expect(ordre[5]).toBe('Résumé du jour');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'B7-1-case-dirigeant');
});

test('B7-2 les deux ⓘ de la case écrivent la lettre du fournisseur devant chaque article (A · Ciment…, B · Treillis…) avec la légende, comme sur les autres écrans', async ({ page }, info) => {
  await poserBase(page);
  await ouvrirDirigeant(page);
  const ouvrir = async (role) => { const d = caseEco(page).locator(`[data-role="${role}"]`); await d.locator('summary').click(); await expect(d.locator('[data-role="bulle-calcul"]')).toBeVisible(); return d; };
  const dernier = await ouvrir('voir-calcul-economies-dernier');
  await expect(dernier.locator('[data-role="ligne-bulle"]').nth(0)).toContainText(/A · Ciment CEM II 35 kg : \(105,00\s*€ − 95,00\s*€\) × 120 palettes × 12 ÷ 12 = 1\s*200\s*€/);
  await expect(dernier.locator('[data-role="ligne-bulle"]').nth(1)).toContainText(/B · Treillis soudé ST25 : \(103,00\s*€ − 98,00\s*€\) × 100 panneaux × 12 ÷ 12 = 500\s*€/);
  await expect(dernier.locator('[data-role="total-bulle"]')).toContainText(/Total : 1\s*700\s*€\./);
  await expect(dernier.locator('[data-role="legende-bulle"]')).toContainText(`A = ${aciers.nom} · B = ${beton.nom}`);
  await dernier.scrollIntoViewIfNeeded();
  await capturer(page, info, 'B7-2-bulle-dirigeant-dernier');
  const moyen = await ouvrir('voir-calcul-economies-moyen');
  await expect(moyen.locator('[data-role="ligne-bulle"]').nth(0)).toContainText(/A · Ciment CEM II 35 kg : \(101,00\s*€ − 95,00\s*€\) × 120 palettes × 12 ÷ 12 = 720\s*€/);
  await expect(moyen.locator('[data-role="total-bulle"]')).toContainText(/Total : 920\s*€\./);
});

test('B7-3 B4-case cas vide : « – ⓘ » (la bulle dit pourquoi et quoi faire) et « Aucun prix convenu pour l’instant. », jamais un 0 inventé', async ({ page }, info) => {
  await poserBase(page, { vide: true });
  await ouvrirDirigeant(page);
  await expect(caseEco(page).locator('[data-role="economies-vide-chiffre"] [data-role="donnee-manquante"]')).toHaveText('–', { useInnerText: true });
  await expect(caseEco(page).locator('[data-role="economies-vide-chiffre"] [role="tooltip"]')).toHaveText('Aucun prix convenu pour l’instant : note un résultat dans l’écran « Négociations » pour voir ici ce qu’il fait gagner.');
  expect(await caseEco(page).innerText()).not.toContain('—');
  await expect(caseEco(page).locator('[data-role="economies-vide"]')).toHaveText('Aucun prix convenu pour l’instant.');
  await expect(caseEco(page)).not.toContainText('€');
  await capturer(page, info, 'B7-3-case-vide');
});

test('B7-4 cas d’erreur : la lecture échoue, la case dit « Économies illisibles pour l’instant. » avec « Réessayer » ; le reste du Dirigeant est intact ; la relecture remplit la case sur place', async ({ page }, info) => {
  await poserBase(page, { negociations: 'panne' });
  await ouvrirDirigeant(page);
  await expect(caseEco(page).locator('[data-role="economies-erreur"]')).toContainText('Économies illisibles pour l’instant.');
  await expect(page.locator('[data-role="chiffre"]').first()).toBeVisible();
  await capturer(page, info, 'B7-4-case-erreur');
  await page.evaluate(() => { window.__mode.negociations = null; });
  await caseEco(page).locator('[data-action="reessayer-economies"]').click();
  await expect(caseEco(page).locator('[data-role="economies-dernier"]')).toContainText(/≈\s*1\s*700\s*€\/an/);
});

test('B7-5 la case se lit toute seule : le reste du Dirigeant s’affiche sans l’attendre (« … » pendant la lecture), puis le chiffre arrive sur place', async ({ page }, info) => {
  await poserBase(page, { retenir: true });
  await ouvrirDirigeant(page);
  await expect(caseEco(page).locator('[data-role="economies-lecture"]')).toHaveText('…');
  await expect(page.locator('[data-role="chiffre"]').first()).toBeVisible();
  await capturer(page, info, 'B7-5-lecture-en-cours');
  await page.evaluate(() => window.__liberer());
  await expect(caseEco(page).locator('[data-role="economies-dernier"]')).toContainText(/≈\s*1\s*700\s*€\/an/);
  await expect(caseEco(page).locator('[data-role="economies-lecture"]')).toHaveCount(0);
});
