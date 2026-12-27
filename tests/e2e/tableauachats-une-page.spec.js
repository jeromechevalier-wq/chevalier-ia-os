// Tableau de bord des achats « une page » (23/12/2026, dessin « maquette de Fable ») : il remplace l'ancien tableau de bord à six onglets. Un test par point du brief :
//  P1 une page, cinq cases, chaque période écrite, ni onglets ni filtre ; P2 les chiffres (toutes les factures non rejetées, « dont à contrôler », « arrêté au 10 », un an avant) ;
//  P3 les graphiques sont ceux d'ECharts, aucun rouge ; P4 chaque case se creuse au clic, avec un chemin pour remonter ; P5 le dernier clic ouvre l'écran existant déjà filtré ;
//  P6 les négociations en cours dans la case des hausses ; P7 un chiffre incalculable est « bientôt » ou « – », jamais inventé ; P8 cas vide ; P9 cas d'erreur ; P10 accès non réglé ;
//  P11 l'ancien tableau de bord n'existe plus, « Prix et hausses » garde ses adresses, sans onglets.
// Relecture de la PR 1453 : P12 le dernier clic par fournisseur envoie le nom sur lequel l'écran d'arrivée filtre (nom court pour les Factures, nom de la fiche pour les prix) ;
//  P13 un an avant à 0 € n'est pas « pas d'historique » ; P14 « Factures rangées » : pourcentages en gros, trois taux alignés, la raison écrite quand « – ».
// Le réseau est SIMULÉ par le crochet d'émulateurs (window.__accesBase) : aucun appel réseau réel. Données fictives, calculées à partir d'aujourd'hui (exemples à partir de 100 €).
// Captures dans tests/e2e/captures/tableauachats-une-page/ (non commitées).
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, attendreCalme } from './outils.js';

// Les dates du jeu, recalculées ici (un fichier de test du navigateur n'importe pas le code de l'appli) : mêmes règles que js/modules/tableauachats/une-page-logique.js.
const NOMS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const jourDe = (iso) => String(iso).slice(0, 10);
const decalerMois = (mois, n) => { const d = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 10); };
const dernierMoisComplet = (jour) => { const debut = `${jour.slice(0, 7)}-01`; const mois = decalerMois(debut, Number(jour.slice(8, 10)) >= 10 ? -1 : -2); return { mois, arreteAu: `${decalerMois(mois, 1).slice(0, 8)}10` }; };
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const nomMois = (mois, { majuscule: maj = false, annee = true } = {}) => { const t = `${NOMS[Number(mois.slice(5, 7)) - 1]}${annee ? ` ${mois.slice(0, 4)}` : ''}`; return maj ? majuscule(t) : t; };
const jourEnClair = (jour, { annee = false } = {}) => { const j = Number(jour.slice(8, 10)); return `${j === 1 ? '1er' : j} ${NOMS[Number(jour.slice(5, 7)) - 1]}${annee ? ` ${jour.slice(0, 4)}` : ''}`; };
const finDeMois = (mois) => new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 0)).toISOString().slice(0, 10);

const DOSSIER = fileURLToPath(new URL('./captures/tableauachats-une-page/', import.meta.url));
async function capturer(page, info, nom, entiere = true) {
  await page.waitForTimeout(700); // laisse finir l'animation des graphiques (300 ms)
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: entiere, animations: 'disabled' });
}
const https = (hote) => `${['https', ''].join(':')}//${hote}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const ROUTE = 'tableauachats/tableau';
const hash = (page) => page.evaluate(() => location.hash);
const laCase = (page, id) => page.locator(`[data-role="tdb-case"][data-case="${id}"]`);
const texteDe = (page, id) => laCase(page, id).locator('[data-role="tdb-texte"]');
const graphiquesPrets = async (page, n) => { await expect(page.locator('[data-role="graphique"][data-pret="1"]')).toHaveCount(n); };

// Le jour de PARIS, comme la page (tableauachats/filtrage.js, aujourdhui) : en UTC, le test se trompait d'un jour entre minuit et 1 h (2 h l'été), heure de Paris.
const AUJOURDHUI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const { mois: MOIS, arreteAu: ARRETE } = dernierMoisComplet(AUJOURDHUI);
const ANNEE = Number(AUJOURDHUI.slice(0, 4));
const DEPART = `${ANNEE - 1}-01-01`;

/** Le jeu de données : 14 mois de deux factures (Alpha 1 000 € + 100 € par mois, Bravo 500 €), le dernier mois complet enrichi, et trois factures à contrôler ce mois-ci. */
function jeu() {
  let n = 0;
  const facture = (mois, fournisseur, montant, statut = 'acceptee', plus = {}) => ({
    facture_id: `f${++n}`, fournisseur, fournisseur_affiche: fournisseur, numero: `N-${n}`, chantier_id: 'c1', chantier: 'Chantier Alpha', sans_chantier: false, client: null, type_document: montant < 0 ? 'avoir' : 'facture',
    statut, statut_fr: statut, montant_ht: montant, date_ref: `${mois.slice(0, 8)}15`, mois, created_at: `${mois.slice(0, 8)}16T09:00:00Z`, date_decision: null, nb_alertes: 0, acceptee_malgre_alerte: null,
    jours_attente: statut === 'a_valider' ? 1 : null, date_future: false, siret_agence: null, ...plus,
  });
  const factures = [];
  for (let k = 0; k <= 13; k += 1) {
    const m = decalerMois(MOIS, k - 13);
    factures.push(facture(m, 'Fournisseur Alpha', 1000 + 100 * k), facture(m, 'Fournisseur Bravo', 500));
  }
  const [alpha, bravo] = factures.slice(-2);
  const charlie = facture(MOIS, 'Fournisseur Charlie', 400, 'a_valider', { jours_attente: 9, created_at: `${ARRETE.slice(0, 8)}12T09:00:00Z` }); // arrivée après le 10
  const avoir = facture(MOIS, 'Fournisseur Alpha', -100);
  factures.push(charlie, avoir, facture(MOIS, 'Fournisseur Delta', 900, 'refusee'));
  const courant = decalerMois(MOIS, 1);
  const sansChantier = { chantier_id: null, chantier: 'Sans chantier', sans_chantier: true };
  factures.push(facture(courant, 'Fournisseur Alpha', 300, 'a_valider', { jours_attente: 6, ...sansChantier }), facture(courant, 'Fournisseur Alpha', 200, 'a_valider', { jours_attente: 2, ...sansChantier }),
    facture(courant, 'Fournisseur Bravo', 150, 'a_valider', { jours_attente: 1, ...sansChantier }));
  const chantier = (id, nom, statut, budget, accepte, attente) => ({ chantier_id: id, chantier: nom, client: null, statut, statut_fr: statut, archive: false, budget_ht: budget, budget_renseigne: budget > 0,
    accepte_ht: accepte, en_attente_ht: attente, reste_ht: budget > 0 ? budget - accepte : null, pct_budget_consomme: budget > 0 ? Math.round((1000 * accepte) / budget) / 10 : null, niveau: 'ok' });
  return {
    v_td_factures: factures,
    v_td_chantiers: [chantier('c1', 'Chantier Alpha', 'en_cours', 10000, 9400, 600), chantier('c2', 'Chantier Bravo', 'en_cours', 20000, 10000, 2000), chantier('c3', 'Chantier Charlie', 'en_cours', 0, 3000, 0), chantier('c4', 'Chantier Delta', 'termine', 1000, 1000, 0)],
    v_factures_avancement: [
      { facture_id: alpha.facture_id, chantiers_reste: 0, chantiers_montants: 1, chantiers_total_ht: 2300, chantiers_fait_ht: 2300 },
      { facture_id: bravo.facture_id, chantiers_reste: 1, chantiers_montants: 2, chantiers_total_ht: 500, chantiers_fait_ht: 100 },
      { facture_id: charlie.facture_id, chantiers_reste: 1, chantiers_montants: 1, chantiers_total_ht: 400, chantiers_fait_ht: 0 },
      { facture_id: avoir.facture_id, chantiers_reste: 0, chantiers_montants: 0, chantiers_total_ht: null, chantiers_fait_ht: null },
    ],
    v_comptes_comptables: [{ id: 'k1', archive: false }],
    v_comptes_montants: [
      { facture_id: alpha.facture_id, ligne_id: 'l1', montant_ht: 2300, etat_compte: 'valide', position: 1, chantier_id: null },
      { facture_id: bravo.facture_id, ligne_id: 'l2', montant_ht: 500, etat_compte: 'valide', position: 1, chantier_id: null },
      { facture_id: charlie.facture_id, ligne_id: null, montant_ht: 400, etat_compte: 'propose', position: null, chantier_id: null },
      { facture_id: avoir.facture_id, ligne_id: null, montant_ht: -100, etat_compte: 'valide', position: null, chantier_id: null },
    ],
    v_bl_factures_avancement: [ // la colonne « BL » de la liste : un morceau par ligne
      { facture_id: alpha.facture_id, morceaux: 2, reste: 0, montants: 2, total_ht: 2300, fait_ht: 2300 },
      { facture_id: bravo.facture_id, morceaux: 2, reste: 1, montants: 2, total_ht: 500, fait_ht: 100 },
    ],
    v_carnets_hausses_fournisseurs: [{ fournisseur_id: 'fa', date_depart: DEPART, total_euros: 720, pourcentage: 4, nb_articles_sans_calcul: 3 }, { fournisseur_id: 'fb', date_depart: DEPART, total_euros: 520, pourcentage: 3, nb_articles_sans_calcul: 1 }],
    v_carnets_hausses_mois: [{ fournisseur_id: 'fa', date_depart: DEPART, mois: `${ANNEE - 1}-06-01`, total_euros: 600 }, { fournisseur_id: 'fa', date_depart: DEPART, mois: `${ANNEE}-01-01`, total_euros: 120 },
      { fournisseur_id: 'fb', date_depart: DEPART, mois: `${ANNEE - 1}-03-01`, total_euros: 230 }, { fournisseur_id: 'fb', date_depart: DEPART, mois: `${ANNEE}-01-01`, total_euros: 290 }],
    v_hausses_a_traiter: [{ article_fournisseur_id: 'a1' }, { article_fournisseur_id: 'a2' }, { article_fournisseur_id: 'a3' }],
    v_negociations: [{ decision_id: 'd1', fournisseur_id: 'fa', etat: 'a_negocier', decision_archivee_le: null, jours_depuis: 12 }, { decision_id: 'd2', fournisseur_id: 'fb', etat: 'a_negocier', decision_archivee_le: null, jours_depuis: 3 },
      { decision_id: 'd3', fournisseur_id: 'fb', etat: 'negociee', decision_archivee_le: null, jours_depuis: 40 }],
    v_td_fournisseurs_fiches: [{ fournisseur_id: 'fa', fournisseur: 'Fournisseur Alpha' }, { fournisseur_id: 'fb', fournisseur: 'Fournisseur Bravo' }],
  };
}

/** Pose la connexion et le faux réseau de la base AVANT l'ouverture. `modes` : panne (tout échoue) | vide (aucune ligne) | absentes (vues qui répondent 404) | pannes (vues qui répondent 500). */
async function poserBase(page, modes = {}, changer = null) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(([donnees, m]) => {
    window.__requetes = [];
    window.__mode = { ...m };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'gestion@exemple.fr' },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        window.__requetes.push({ chemin: u.pathname, methode: init.method ?? 'GET' });
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        if (window.__mode.panne) return rep(500, { message: 'panne simulée' });
        if ((window.__mode.pannes ?? []).includes(vue)) return rep(500, { message: 'panne simulée' });
        if ((window.__mode.absentes ?? []).includes(vue)) return rep(404, { message: 'relation inconnue' });
        const lignes = window.__mode.vide ? (donnees[vue] ? [] : null) : donnees[vue];
        if (!lignes) return rep(404, { message: 'inconnu' });
        const debut = Number(u.searchParams.get('offset') || 0);
        const part = lignes.slice(debut, debut + Number(u.searchParams.get('limit') || 1000));
        return rep(200, part, { 'Content-Range': part.length ? `${debut}-${debut + part.length - 1}/${lignes.length}` : `*/${lignes.length}` });
      },
    };
  }, [changer ? changer(jeu()) : jeu(), modes]);
}
const ouvrir = async (page, route = ROUTE) => {
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
};
const MOIS_NOM = nomMois(MOIS, { majuscule: true });

test('P1 P2 une page : cinq cases, chaque période écrite en toutes lettres, ni onglets ni filtre ; les chiffres comptent toutes les factures non rejetées', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
  await graphiquesPrets(page, 7);
  // Ni onglets, ni filtre, ni export : une page qui montre et renvoie.
  await expect(page.locator('.ta-onglets, [data-onglet], .ta-fb-item, [data-action="exporter"], select')).toHaveCount(0);
  const periodes = page.locator('[data-role="tdb-page"] > [data-role="tdb-periode"]');
  await expect(periodes).toHaveCount(2);
  await expect(periodes.nth(0)).toContainText('Aujourd’hui');
  await expect(periodes.nth(0)).toContainText(jourEnClair(AUJOURDHUI, { annee: true }));
  await expect(periodes.nth(1)).toContainText(MOIS_NOM);
  await expect(periodes.nth(1)).toContainText(`dernier mois complet · arrêté au ${jourEnClair(ARRETE)}`);
  // 1. À contrôler : 4 factures sur 33 reçues (la rejetée n'est pas comptée), 1 050 €, la plus ancienne depuis 9 jours.
  await expect(laCase(page, 'a-controler').locator('[data-role="tdb-chiffre"]')).toHaveText(/^4\s+sur\s33\sfactures\s*1\s050\s€$/);
  await expect(texteDe(page, 'a-controler')).toHaveText(/4 factures reçues attendent un contrôle\. Sur 33 factures reçues en tout \(hors rejetées\)\. 1\s050\s€ HT\. La plus ancienne attend depuis 9 jours/);
  // 4. Achats HT du dernier mois complet : 2 300 + 500 + 400 (à contrôler) - 100 (avoir) = 3 100 € ; un an avant 1 600 € : + 94 %.
  await expect(laCase(page, 'achats').locator('[data-role="tdb-chiffre"]')).toHaveText(/^3\s100\s€\s*▲\s94\s%$/);
  await expect(texteDe(page, 'achats')).toContainText(`${MOIS_NOM} : 3 100 € HT`);
  await expect(texteDe(page, 'achats')).toContainText(`${nomMois(decalerMois(MOIS, -12), { majuscule: true })} : 1 600 €`);
  await expect(texteDe(page, 'achats')).toContainText('Dont 400 € encore à contrôler (hachuré)');
  await expect(texteDe(page, 'achats')).toContainText(`1 facture de ${nomMois(MOIS, { annee: false })} arrivée après le ${jourEnClair(ARRETE)}`);
  await expect(texteDe(page, 'achats')).toContainText('Toutes les factures non rejetées ; les avoirs comptent en moins');
  // 3. Budgets : 1 chantier à 90 % ou plus, 1 sans budget (jamais « 1 sur 3 ») ; le chantier terminé n'y est pas.
  await expect(laCase(page, 'budgets').locator('[data-role="tdb-chiffre"]')).toHaveText(/^1\s+à\s90\s%\sou\splus\s*1\ssans\sbudget$/);
  await expect(texteDe(page, 'budgets')).toContainText('Budget d’achats, sans la main-d’œuvre');
  await expect(texteDe(page, 'budgets')).toContainText('650 € d’achats sans chantier (3 factures)');
  await capturer(page, info, 'P1-page-sombre');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await graphiquesPrets(page, 7);
  await capturer(page, info, 'P1-page-claire');
});

test('P3 les graphiques sont dessinés par ECharts (la librairie de l’appli) et la page ne montre aucun rouge', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await graphiquesPrets(page, 7);
  await expect(page.locator('[data-role="tdb-case"] [data-role="graphique"] canvas')).toHaveCount(7); // une barre par taux dans « Factures rangées » (3), un graphique dans chacune des quatre autres cases
  await expect(page.locator('[data-role="tdb-case"] [data-role="graphique"][_echarts_instance_]')).toHaveCount(7); // la marque qu'ECharts pose sur chaque graphique qu'il dessine
  await expect(page.locator('.page-tdb svg:not(.icone), .page-tdb img')).toHaveCount(0); // aucun dessin fait à la main ni par une autre librairie
  // Aucun élément de la page n'a une couleur rouge (texte, fond, bordure) : la couleur des alertes du thème n'est utilisée nulle part.
  const rouges = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    const sonde = document.createElement('span'); document.body.append(sonde);
    const enRvb = (v) => { sonde.style.color = v; return getComputedStyle(sonde).color; };
    const interdites = ['--retard', '--corail'].map((n) => enRvb(s.getPropertyValue(n).trim()));
    sonde.remove();
    return [...document.querySelectorAll('.page-tdb, .page-tdb *')].filter((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor, c.borderTopColor].some((x) => interdites.includes(x)); }).length;
  });
  expect(rouges).toBe(0);
  // La bulle d'une case au survol : le détail qui ne charge pas la page.
  await laCase(page, 'hausses').locator('.tdb-case-titre').hover();
  await expect(page.locator('.tdb-bulle')).toBeVisible();
  await expect(page.locator('.tdb-bulle')).toContainText('hausses moins baisses');
  await capturer(page, info, 'P3-bulle-hausses', false);
});

test('P6 P7 hausses : le coût net depuis le 1er janvier de l’année d’avant, « à décider », les négociations en cours ; factures rangées : le taux des comptes', async ({ page }) => {
  await poserBase(page);
  await ouvrir(page);
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-chiffre"]')).toHaveText(/^1\s240\s€\s*3\sà\sdécider\s*2\sen\snégociation$/);
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-negociations"]')).toHaveText(/2\sen\snégociation/);
  // Relecture : la pastille « en négociation » n'est jamais seule à la ligne : elle est sur la même ligne que « à décider ».
  const hautDe = async (l) => Math.round((await l.boundingBox()).y);
  expect(await hautDe(laCase(page, 'hausses').locator('[data-role="tdb-negociations"]'))).toBe(await hautDe(laCase(page, 'hausses').locator('.tdb-pastille-accent')));
  await expect(texteDe(page, 'hausses')).toContainText(`Payé en plus depuis le 1er janvier ${ANNEE - 1} (hausses moins baisses) : 1 240 €`);
  await expect(texteDe(page, 'hausses')).toContainText(`Dont 410 € en ${ANNEE}`);
  await expect(texteDe(page, 'hausses')).toContainText('4 articles non calculés');
  await expect(texteDe(page, 'hausses')).toContainText('2 négociations en cours, la plus ancienne depuis 12 jours');
  // Factures rangées du mois, en % des EUROS : chantier 2 400 € sur 3 200 € (75 %), bons 2 400 € sur 2 800 € (85 %), compte 2 900 € sur 3 300 € (87 %).
  await expect(texteDe(page, 'rangees')).toContainText('2 factures à ranger sur un chantier : 800 €');
  await expect(texteDe(page, 'rangees')).toContainText('1 facture avec des bons de livraison à relier : 400 €');
  await expect(texteDe(page, 'rangees')).toContainText('1 facture sans compte choisi : 400 €');
  // P14 (relecture) : les pourcentages sont le chiffre de la case, en gros (nettement plus gros que le nom) ; les trois taux ont la même forme, donc les mêmes bords.
  const taux = laCase(page, 'rangees').locator('[data-role="tdb-taux"]');
  await expect(taux.locator('.tdb-taux-tete b')).toHaveText([/^75\s%$/, /^85\s%$/, /^87\s%$/]);
  await expect(taux.locator('.tdb-taux-tete span')).toHaveText(['Chantier', 'Bon de livraison', 'Compte']);
  const tailles = await taux.first().evaluate((e) => ({ gros: parseFloat(getComputedStyle(e.querySelector('b')).fontSize), nom: parseFloat(getComputedStyle(e.querySelector('span')).fontSize) }));
  expect(tailles.gros).toBeGreaterThanOrEqual(tailles.nom * 1.6);
  const bords = await taux.evaluateAll((l) => l.map((e) => { const r = e.querySelector('[data-role="graphique"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
  expect(new Set(bords.map((b) => b.join('-'))).size).toBe(1); // « Compte » est aligné avec les deux autres
  await expect(taux.locator('[data-role="tdb-taux-raison"]')).toHaveCount(0);
});

test('P4 P5 chaque case se creuse au clic (détail en barres), on remonte par le chemin ; le dernier clic ouvre l’écran existant, déjà filtré', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await graphiquesPrets(page, 7);
  // À contrôler → par fournisseur → Factures filtrées sur l'état et le fournisseur.
  await laCase(page, 'a-controler').click();
  expect(await hash(page)).toBe('#/tableauachats/tableau/detail/a-controler');
  const detail = page.locator('[data-role="tdb-detail"]');
  await expect(detail).toHaveAttribute('data-case', 'a-controler');
  await expect(detail.locator('[data-role="tdb-phrase"]').first()).toContainText('4 factures attendent un contrôle, sur 33 reçues (hors rejetées) : 1 050 € HT. La plus ancienne attend depuis 9 jours.');
  const rangees = detail.locator('a[data-role="tdb-rangee"]');
  await expect(rangees).toHaveText([/Fournisseur\sAlpha\s*:\s2\sfactures\s·\s500\s€/, /Fournisseur\sCharlie\s*:\s1\sfacture\s·\s400\s€/, /Fournisseur\sBravo\s*:\s1\sfacture\s·\s150\s€/]);
  await expect(rangees.nth(0)).toHaveAttribute('href', '#/achatsfactures/liste?tri=date&sens=desc&statut=a_valider&fournisseur=Fournisseur+Alpha');
  await expect(detail.locator('[data-action="voir-a-controler"]')).toHaveAttribute('href', '#/achatsfactures/liste?tri=date&sens=desc&statut=a_valider');
  await graphiquesPrets(page, 1);
  await capturer(page, info, 'P4-detail-a-controler');
  // On remonte par le chemin.
  await page.locator('[data-action="remonter"]').click();
  expect(await hash(page)).toBe('#/tableauachats/tableau');
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
  // Hausses → par fournisseur → « Prix en hausse » filtré ; liens « à décider » et « négociations ».
  await laCase(page, 'hausses').click();
  await expect(detail.locator('a[data-role="tdb-rangee"]')).toHaveText([/Fournisseur\sAlpha\s*:\s720\s€/, /Fournisseur\sBravo\s*:\s520\s€/]);
  await expect(detail.locator('a[data-role="tdb-rangee"]').first()).toHaveAttribute('href', '#/tableauachats/prix-en-hausse/tous?tri=depense&sens=desc&fournisseur=Fournisseur+Alpha');
  await expect(detail.locator('[data-action="voir-hausses"]')).toHaveAttribute('href', '#/tableauachats/prix-en-hausse');
  await expect(detail.locator('[data-action="voir-negociations"]')).toHaveAttribute('href', '#/achatsfournisseurs/liste/negociations');
  await graphiquesPrets(page, 1);
  await capturer(page, info, 'P4-detail-hausses');
  // Budgets → la fiche du chantier ; les chantiers triés par part du budget, le sans budget à la fin.
  await page.goBack();
  await laCase(page, 'budgets').click();
  await expect(detail.locator('a[data-role="tdb-rangee"]')).toHaveText([/Chantier\sAlpha\s*:\s94\s%\s·\s9\s400\s€\ssur\s10\s000\s€/, /Chantier\sBravo\s*:\s50\s%\s·\s10\s000\s€\ssur\s20\s000\s€/, /Chantier\sCharlie\s*:\s3\s000\s€\s·\sbudget\sà\ssaisir/]);
  await expect(detail.locator('a[data-role="tdb-rangee"]').first()).toHaveAttribute('href', '#/achatschantiers/chantier/c1');
  await graphiquesPrets(page, 1);
  await capturer(page, info, 'P4-detail-budgets');
  // Achats → cumul de l'année, puis le mois par fournisseur → Factures filtrées sur le fournisseur et le mois.
  await page.goBack();
  await laCase(page, 'achats').click();
  const du = MOIS, au = finDeMois(MOIS);
  await expect(detail.locator('a[data-role="tdb-rangee"]')).toHaveText([/Fournisseur\sAlpha\s*:\s2\s200\s€/, /Fournisseur\sBravo\s*:\s500\s€/, /Fournisseur\sCharlie\s*:\s400\s€/]);
  await expect(detail.locator('a[data-role="tdb-rangee"]').first()).toHaveAttribute('href', `#/achatsfactures/liste?tri=date&sens=desc&fournisseur=Fournisseur+Alpha&date_du=${du}&date_au=${au}`);
  await graphiquesPrets(page, 2);
  await capturer(page, info, 'P4-detail-achats');
  // Factures rangées → Factures du mois encore à ranger.
  await page.goBack();
  await laCase(page, 'rangees').click();
  await expect(detail.locator('a[data-role="tdb-rangee"]').first()).toHaveAttribute('href', `#/achatsfactures/liste?tri=date&sens=desc&date_du=${du}&date_au=${au}&chantiers_faits=a_faire`);
  await expect(detail.locator('[data-role="tdb-taux"] .tdb-taux-tete')).toHaveText([/Rangées sur un chantier\s*75\s%/, /Reliées à leurs bons de livraison\s*85\s%/, /Compte\s*87\s%/]);
  await expect(detail.locator('p.aide')).toHaveCount(0); // « Ce qui reste à faire » ne répète plus deux phrases écrites au-dessus
  await graphiquesPrets(page, 4);
  await capturer(page, info, 'P4-detail-rangees');
  // Le dernier clic : l'écran des Factures s'ouvre, avec le filtre dans son adresse.
  await detail.locator('a[data-role="tdb-rangee"]').first().click();
  await expect.poll(() => hash(page)).toContain('#/achatsfactures/liste?');
  await expect.poll(() => hash(page)).toContain('chantiers_faits=a_faire');
  await expect(page.locator('[data-role="tableau-de-bord"]')).toHaveCount(0);
});

test('P7 un chiffre qui ne se lit pas n’est jamais inventé : carnets absents, avancement et bons absents : « – » avec la raison, les autres cases restent', async ({ page }, info) => {
  await poserBase(page, { absentes: ['v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_factures_avancement', 'v_bl_factures_avancement'], pannes: ['v_negociations', 'v_hausses_a_traiter'] });
  await ouvrir(page);
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-chiffre"]')).toHaveText('–');
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-vide"]')).toHaveText('Le coût des hausses n\'est pas encore installé dans la base de cette maison.');
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-negociations"]')).toHaveCount(0);
  await expect(texteDe(page, 'rangees')).toContainText('Chantier : pas disponible pour l’instant');
  await expect(texteDe(page, 'rangees')).toContainText('Bon de livraison : pas disponible pour l’instant');
  // Relecture : « – » n'est jamais seul, la raison est écrite à l'écran (pas seulement dans la bulle).
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-taux"] .tdb-taux-tete b')).toHaveText(['–', '–', /^87\s%$/]);
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-taux-raison"]')).toHaveText(['pas disponible pour l’instant', 'pas disponible pour l’instant']);
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-taux-raison"]').first()).toBeVisible();
  await expect(laCase(page, 'a-controler').locator('[data-role="tdb-chiffre"]')).toHaveText(/^4\s+sur\s33\sfactures/);
  await expect(laCase(page, 'achats').locator('[data-role="tdb-chiffre"]')).toHaveText(/^3\s100\s€/);
  await capturer(page, info, 'P7-chiffres-indisponibles');
});

test('P8 cas vide : chaque case dit qu’il n’y a rien, sans graphique cassé ni faux zéro', async ({ page }, info) => {
  await poserBase(page, { vide: true });
  await ouvrir(page);
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
  await expect(laCase(page, 'a-controler').locator('[data-role="tdb-vide"]')).toHaveText('Aucune facture pour l’instant.');
  await expect(laCase(page, 'achats').locator('[data-role="tdb-vide"]')).toHaveText('Aucune facture pour l’instant.');
  await expect(laCase(page, 'budgets').locator('[data-role="tdb-vide"]')).toHaveText('Aucun chantier en cours.');
  await expect(laCase(page, 'hausses').locator('[data-role="tdb-vide"]')).toHaveText('Le coût des hausses n’est pas encore calculé.');
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-vide"]')).toContainText('Aucune facture en');
  await expect(page.locator('[data-role="graphique"]')).toHaveCount(0);
  await expect(page.locator('.page-tdb')).not.toContainText('Cette tuile n’a pas pu être dessinée');
  await capturer(page, info, 'P8-vide');
  await laCase(page, 'achats').click();
  await expect(page.locator('[data-role="tdb-detail"] [data-role="tdb-vide"]')).toHaveText('Aucune facture pour l’instant.');
});

test('P9 cas d’erreur : la lecture échoue : message clair et « Réessayer », qui relit', async ({ page }, info) => {
  await poserBase(page, { panne: true });
  await ouvrir(page);
  const erreur = page.locator('.page-tdb [data-etat="erreur"]');
  await expect(erreur).toContainText('Les chiffres n’ont pas pu être lus. Réessaie dans un instant.');
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(0);
  await capturer(page, info, 'P9-erreur');
  await page.evaluate(() => { window.__mode.panne = false; });
  await erreur.locator('[data-action="reessayer"]').click();
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
  // « Actualiser » relit la base ; s'il échoue, les chiffres restent, et la page le dit.
  await page.evaluate(() => { window.__mode.panne = true; });
  await page.locator('[data-action="actualiser"]').click();
  await expect(page.locator('[data-role="actualisation-ratee"]')).toBeVisible();
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
});

test('P10 accès non réglé : le titre et l’état s’affichent, aucune case, aucune lecture', async ({ page }, info) => {
  await connecter(page, undefined, { route: ROUTE });
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('[data-role="achats-etat"]')).toHaveAttribute('data-etat', 'non-regle');
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(0);
  await capturer(page, info, 'P10-non-regle');
});

test('P11 l’ancien tableau de bord n’existe plus : aucune adresse n’ouvre ses onglets ; « Prix et hausses » garde ses adresses, sans onglets', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  await attendreCalme(page);
  for (const ancienne of ['tableauachats/tableau/dirigeant', 'tableauachats/tableau/pilotage', 'tableauachats/tableau/detail/zzz', 'tableauachats/ancien']) {
    await page.evaluate((r) => { location.hash = `#/${r}`; }, ancienne);
    await expect.poll(() => hash(page)).toBe('#/tableauachats/tableau');
    await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
  }
  await expect(page.locator('.ta-onglets, [data-onglet="dirigeant"], [data-onglet="pilotage"], [data-onglet="lignes"], [data-onglet="fournisseurs"]')).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#/tableauachats/tableau/prix'; });
  await expect(page.getByRole('heading', { name: 'Prix et hausses', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.ta-onglets, button[data-onglet]')).toHaveCount(0);
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(0);
  await capturer(page, info, 'P11-prix-et-hausses-sans-onglets', false);
  // Le menu ouvre toujours le tableau de bord (rubrique Pilotage).
  await page.locator('.menu a.menu-entree[data-chemin="tableauachats/tableau"]').click();
  await expect(page.locator('[data-role="tdb-case"]')).toHaveCount(5);
});

test('P12 dernier clic par fournisseur : le nom court est montré et envoyé à la liste des Factures (elle filtre dessus) ; la liste des prix reçoit le nom de la fiche', async ({ page }, info) => {
  // Le fournisseur Alpha a un nom court ; les factures de la vue portent le nom de sa fiche. Bravo n'en a pas.
  await poserBase(page, {}, (d) => ({ ...d, fournisseurs: [{ id: 'fa', siren: null, nom: 'Fournisseur Alpha', nom_court: 'Alpha' }], articles_fournisseur: [] }));
  await ouvrir(page, 'tableauachats/tableau/detail/a-controler');
  const detail = page.locator('[data-role="tdb-detail"]');
  const rangees = detail.locator('a[data-role="tdb-rangee"]');
  await expect(rangees).toHaveText([/^Alpha\s*:\s2\sfactures\s·\s500\s€/, /Fournisseur\sCharlie\s*:\s1\sfacture/, /Fournisseur\sBravo\s*:\s1\sfacture/]);
  await expect(rangees.nth(0)).toHaveAttribute('href', '#/achatsfactures/liste?tri=date&sens=desc&statut=a_valider&fournisseur=Alpha');
  await expect(rangees.nth(2)).toHaveAttribute('href', '#/achatsfactures/liste?tri=date&sens=desc&statut=a_valider&fournisseur=Fournisseur+Bravo');
  await graphiquesPrets(page, 1);
  await capturer(page, info, 'P12-nom-court-a-controler');
  // Hausses : « Alpha » à l'écran, mais la liste des prix filtre sur le nom de la fiche : c'est lui qui part dans l'adresse.
  await page.evaluate(() => { location.hash = '#/tableauachats/tableau/detail/hausses'; });
  await expect(detail).toHaveAttribute('data-case', 'hausses');
  await expect(rangees.first()).toHaveText(/^Alpha\s*:\s720\s€/);
  await expect(rangees.first()).toHaveAttribute('href', '#/tableauachats/prix-en-hausse/tous?tri=depense&sens=desc&fournisseur=Fournisseur+Alpha');
});

test('P13 un an avant à 0 € n’est pas « pas d’historique » : la case écrit « un an avant : 0 € », comme sa bulle', async ({ page }, info) => {
  // Des factures plus anciennes existent, mais aucune le même mois un an avant.
  const compare = decalerMois(MOIS, -12);
  await poserBase(page, {}, (d) => ({ ...d, v_td_factures: d.v_td_factures.filter((x) => x.mois !== compare) }));
  await ouvrir(page);
  await expect(laCase(page, 'achats').locator('[data-role="tdb-chiffre"]')).toHaveText(/^3\s100\s€\s*un\san\savant\s:\s0\s€$/);
  await expect(laCase(page, 'achats').locator('[data-role="tdb-sans-historique"]')).toHaveCount(0);
  await expect(laCase(page, 'achats')).not.toContainText('pas encore d’historique');
  await expect(laCase(page, 'achats')).not.toContainText('%'); // aucun pourcentage inventé
  await expect(texteDe(page, 'achats')).toContainText(`${nomMois(compare, { majuscule: true })} : 0 €`);
  await graphiquesPrets(page, 7);
  await capturer(page, info, 'P13-un-an-avant-zero');
});

test('T31-1 la ligne « Compte » montre son pourcentage ; le détail dit ce qui reste et ouvre les factures du mois', async ({ page }, info) => {
  await poserBase(page);
  await ouvrir(page);
  const compte = laCase(page, 'rangees').locator('[data-role="tdb-taux"]').nth(2);
  await expect(compte.locator('.tdb-taux-tete')).toHaveText(/^Compte\s*87\s%$/);
  await graphiquesPrets(page, 7);
  await capturer(page, info, 'T31-comptes');
  await laCase(page, 'rangees').click();
  const reste = page.locator('[data-role="tdb-detail"] a[data-role="tdb-rangee"]', { hasText: 'Compte à choisir' });
  await expect(reste).toContainText('1 facture · 400 €');
  await expect(reste).toHaveAttribute('href', new RegExp(`date_du=${MOIS}`));
  await capturer(page, info, 'T31-detail');
});

test('T31-2 aucune facture : la case le dit, sans ligne « Compte » ni faux chiffre', async ({ page }) => {
  await poserBase(page, { vide: true });
  await ouvrir(page);
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-vide"]')).toContainText('Aucune facture en');
  await expect(laCase(page, 'rangees').locator('[data-role="tdb-taux"]')).toHaveCount(0);
});

test('T31-3 lecture des comptes en panne : « – » et ⓘ, les deux autres taux restent', async ({ page }, info) => {
  await poserBase(page, { pannes: ['v_comptes_montants'] });
  await ouvrir(page);
  const taux = laCase(page, 'rangees').locator('[data-role="tdb-taux"]');
  await expect(taux).toHaveCount(3);
  await expect(taux.nth(0).locator('.tdb-taux-tete b')).toHaveText(/^75\s%$/);
  const manque = taux.nth(2).locator('[data-role="donnee-manquante"]');
  await expect(manque).toContainText('–');
  await manque.locator('[data-role="info"]').hover();
  await expect(page.locator('.tdb-bulle')).toBeHidden(); // la bulle de la case ne couvre pas celle du ⓘ
  await manque.locator('[data-role="info"]').click();
  await expect(manque.locator('.bulle-info')).toContainText('les comptes des factures n’ont pas pu être lus');
  const [icone, infobulle] = [await manque.locator('[data-role="info"]').boundingBox(), await manque.locator('.bulle-info').boundingBox()];
  expect(Math.abs(infobulle.y - (icone.y + icone.height))).toBeLessThan(120); // la bulle s'ouvre contre son ⓘ
  expect(infobulle.x + infobulle.width).toBeGreaterThan(icone.x);
  expect(await hash(page)).toBe('#/tableauachats/tableau'); // le ⓘ n'ouvre pas la case
  await capturer(page, info, 'T31-panne', false);
});

for (const [cas, mode, changer] of [['vue absente', { absentes: ['v_comptes_comptables'] }, null], ['aucun compte en service', {}, (j) => ({ ...j, v_comptes_comptables: [] })]]) {
  test(`T31-4 comptes éteints (${cas}) : la ligne « Compte » est masquée`, async ({ page }, info) => {
    await poserBase(page, mode, changer);
    await ouvrir(page);
    await expect(laCase(page, 'rangees').locator('[data-role="tdb-taux"]')).toHaveCount(2);
    await expect(laCase(page, 'rangees')).not.toContainText('Compte');
    await expect(texteDe(page, 'rangees')).not.toContainText('Compte');
    await capturer(page, info, `T31-eteints-${mode.absentes ? 'absente' : 'vide'}`);
  });
}
