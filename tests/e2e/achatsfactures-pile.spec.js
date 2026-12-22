// Module Achats « Factures » : vue « Valider à la suite » (route achatsfactures/pile, 26/11/2026). Un test par critère (le nom commence par son numéro).
// DÉBRANCHÉE le 30/11/2026 à la demande de Jérôme (un seul type d'affichage) : le code est gardé ; ses tests P1 à P10 la joignent par le crochet de test window.__pileFactures
// (émulateurs seulement, ouvrirPile). P6 et les tests D vérifient le débranchement : plus de bouton dans la liste, l'adresse de la pile ouvre la liste.
// Aucun réseau réel : même faux réseau que la page Examiner (crochet de test `window.__accesBase`, émulateurs seulement) et un PDF fictif fabriqué ici. Fausses données : tests/_donnees-achatsfactures.js.
//  P1 une facture à la fois, la plus ancienne d'abord, avec la page Examiner complète ; « Passer » la remet en fin de pile sans rien écrire ;
//  P2 après une acceptation réussie, la suivante s'affiche toute seule (même adresse, compteur à jour) ; P3 refus du serveur : on reste sur la même facture avec le message ;
//  P4 plus rien à valider : « Toutes les factures sont traitées » et le bouton vers la liste ; P5 cas vide à l'ouverture ; P6 accès depuis la liste, menu inchangé ; P7 téléphone.
//  Corrections de la relecture (27/11/2026) : P8 « Passer » désactivé pendant une décision ; P9 facture déjà traitée ailleurs ou archivée : toast puis liste relue ;
//  P10 focus clavier sur le titre de la facture suivante, puis sur « Voir la liste des factures ».
// Captures dans tests/e2e/captures/achatsfactures-pile/ (non commitées), nommées avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';
import { rejeter } from './_rejet.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-pile/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai',
  webhooks: { actions: https('hooks.exemple.test', '/actions'), validation: https('hooks.exemple.test', '/validation'), ajoutFacture: https('hooks.exemple.test', '/ajout'), suggestions: https('hooks.exemple.test', '/suggestions') } });

/** Un petit PDF d'une page, fabriqué ici (décalages calculés). */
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

const SIRET_PP = '50000000500008';
const AGENCES = [{ id: 'ag1', fournisseur_id: 'fo1', siret: SIRET_PP, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null }];
const FOURNISSEURS = [{ id: 'fo1', siren: SIRET_PP.slice(0, 9), nom: 'Point Q Matériaux', statut: 'actif' }];
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline', client: 'Client fictif', adresse: '1 rue des essais 75000 Valmoran', statut: 'en_cours', code: 'CH-1', archive: false }];
const LIGNES_A1 = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: `REF-${p}`, designation: `Article fictif ${p}`, quantite: p, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100 * p, taux_tva: 20 }));

/** Trois factures à valider (a1 la plus ancienne, puis a14, puis a12), plus des factures déjà décidées (dont h9, dont a14 est le doublon). */
const ARRIVEES = { a1: '2026-11-18T08:00:00Z', a14: '2026-11-19T08:00:00Z', a12: '2026-11-20T08:00:00Z' };
const lignesTable = ({ sansAValider = false, fantome = null } = {}) => listeComplete()
  .filter((f) => (f.statut === 'a_valider' ? !sansAValider && f.id in ARRIVEES : true))
  .map((f) => { const { chantiers, etablissements_fournisseur, ...r } = f;
    return { ...r, created_at: f.id === fantome ? '2026-11-01T08:00:00Z' : ARRIVEES[f.id] ?? r.created_at, chantier_id: null, etablissement_id: null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: null, email_message_id: null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null }; });

/**
 * Faux réseau posé AVANT le chargement : lectures filtrées comme le ferait la base, stockage, tickets et webhooks.
 * `options` : { sansAValider, refusValidation, lectureEnPanne, dejaTraitee (le serveur répond « déjà traitée » et la facture devient acceptée),
 *   fantome (id d'une facture déjà décidée que la liste donne encore « à valider » tant qu'elle n'est pas archivée) }. `window.__faux.retarder = true` : la décision attend `window.__faux.liberer()`.
 */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; }); // ce fichier teste l'ANCIENNE page Factures (Kanban, code gardé en sommeil) : la liste livrée est la page à vues
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, lignesA1, refusValidation, lectureEnPanne, dejaTraitee, fantome }) => {
    const faux = { factures: structuredClone(factures), chantiers, agences, fournisseurs, refusValidation, lectureEnPanne, dejaTraitee, fantome, retarder: false, liberer: null };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    // Une facture « fantôme » est donnée « à valider » par la lecture de la pile (celle qui filtre sur le statut « à valider »).
    const valeurDe = (l, k, u) => (k === 'statut' && l.id === faux.fantome && u.searchParams.get('statut') === 'eq.a_valider' ? 'a_valider' : l[k]);
    const filtre = (lignes, u, cles) => lignes.filter((l) => cles.every((k) => {
      const v = u.searchParams.get(k);
      if (!v) return true;
      if (v === 'is.null') return l[k] == null;
      if (v.startsWith('eq.')) return String(valeurDe(l, k, u)) === v.slice(3);
      if (v.startsWith('neq.')) return String(l[k]) !== v.slice(4);
      return true;
    }));
    const trier = (lignes, u) => (u.searchParams.get('order')?.startsWith('created_at.asc') ? [...lignes].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) : lignes);
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const corps = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      // PR A1 (29/11/2026) : les gestes des Achats passent par la porte (POST /action/<nom>, sans ticket ni webhook). Le faux réseau leur applique la règle de
      // l'ancien webhook (appel interne, jamais noté dans __appels) et rend un refus sous la forme de la porte ({ code, message }).
      const geste = /^\/action\/(accepter_facture|refuser_facture|rejeter_facture|annuler_rejet_facture|rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.exec(u.pathname);
      if (geste && init.method === 'POST' && !init.interne) {
        const decision = { accepter_facture: 'accepter', refuser_facture: 'refuser', rejeter_facture: 'refuser' }[geste[1]]; // spec 10 (PR 10c) : le rejet joue l'ancien refus ; son annulation, la réouverture
        const ancien = decision ? ['/validation', geste[1] === 'rejeter_facture' ? { facture_id: corps.facture_id, decision, motif: corps.phrase || corps.motif_type } : { ...corps, decision }]
          : ['/actions', geste[1] === 'annuler_rejet_facture' ? { facture_id: corps.facture_id, motif: corps.phrase, action: 'rouvrir' } : { ...corps, action: geste[1] === 'rouvrir_facture' ? 'rouvrir' : geste[1] }];
        const r = await fetchImpl(`${u.origin}${ancien[0]}`, { method: 'POST', body: JSON.stringify(ancien[1]), interne: true });
        if (r.ok) return r;
        const j = await r.json().catch(() => ({}));
        return rep({ code: j.code ?? 'refus_essai', message: j.erreur ?? j.message ?? (j.code === 'deja_traitee' ? 'Cette facture a déjà été traitée.' : 'Refusé.') }, r.status);
      }
      if (u.pathname === '/rest/v1/factures') {
        if (faux.lectureEnPanne) return rep({ message: 'panne' }, 500);
        const select = u.searchParams.get('select') ?? '';
        if (select === 'id,extraction') return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        return liste(trier(filtre(faux.factures, u, ['id', 'statut', 'fournisseur_siren', 'iban_normalise', 'archivee_le']), u).map(({ extraction, ...r }) => ({ ...(select.includes('extraction') ? { extraction } : {}), ...r, statut: valeurDe(r, 'statut', u) })));
      }
      if (u.pathname === '/rest/v1/chantiers') return liste(filtre(faux.chantiers, u, ['id']));
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return liste(faux.agences);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(faux.fournisseurs);
      // 068 : la vue des reprises (agence et chantier d'avant la dernière réouverture) ; `repriseEnPanne` : lecture en échec (ou base sans 068).
      if (u.pathname === '/rest/v1/v_reprise_reouverture') {
        if (faux.repriseEnPanne) return rep({ message: 'panne' }, 500);
        const r = faux.reprises?.[(u.searchParams.get('facture_id') ?? '').slice(3)];
        return liste(r ? [r] : []);
      }
      if (u.pathname === '/rest/v1/courriels_recus') return liste([]);
      if (u.pathname === '/rest/v1/lignes_facture') return liste(u.searchParams.get('facture_id') === 'eq.a1' ? lignesA1 : []);
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste([]);
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
      const f = corps ? faux.factures.find((x) => x.id === corps.facture_id) : null;
      if (u.pathname === '/actions' && corps.action === 'rouvrir') {
        (faux.reprises ??= {})[f.id] = { facture_id: f.id, chantier_id: f.chantier_id, etablissement_id: f.etablissement_id }; Object.assign(f, { statut: 'a_valider', date_decision: null, decide_par: null, chantier_id: null, etablissement_id: null });
        return rep({ ok: true });
      }
      if (u.pathname === '/validation') {
        if (faux.retarder) await new Promise((r) => { faux.liberer = r; });
        if (faux.refusValidation) return rep({ ok: false, erreur: faux.refusValidation }, 400);
        if (faux.dejaTraitee) { Object.assign(f, { statut: 'acceptee', date_decision: '2026-11-25T09:00:00Z', decide_par: 'autre@exemple.example' }); return rep({ ok: false, code: 'deja_traitee' }, 409); }
        if (corps.decision === 'accepter') Object.assign(f, { statut: 'acceptee', chantier_id: corps.chantier_id, etablissement_id: corps.etablissement_id, date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example' });
        else Object.assign(f, { statut: 'refusee', motif_refus: corps.motif, date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example' });
        return rep({ ok: true });
      }
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: lignesTable(options), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, lignesA1: LIGNES_A1, refusValidation: '', lectureEnPanne: false, dejaTraitee: false, fantome: null, ...options });
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}
const appelsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
/** PR A1 : les gestes partis par la porte (POST /action/<nom>), remis sous la forme de l'ancien webhook (`decision` ou `action` ajouté) pour comparer aux corps d'avant. */
const decisionsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(accepter|refuser|rejeter)_facture$/.test(a.chemin)).map((a) => ({ ...a.corps, decision: a.chemin.includes('accepter') ? 'accepter' : 'refuser' })));
const gestesPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.test(a.chemin))
  .map((a) => ({ ...a.corps, action: a.chemin === '/action/rouvrir_facture' ? 'rouvrir' : a.chemin.slice('/action/'.length) })));

async function ouvrirPile(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page, options);
  await page.addInitScript(() => { window.__pileFactures = true; }); // pile débranchée le 30/11/2026 : crochet de test (émulateurs seulement), le code gardé reste testé
  await connecter(page, undefined, { route: 'achatsfactures/pile' });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
const numero = (page) => page.locator('.page-examiner .compteur-liste');
const restantes = (page) => page.locator('[data-role="pile-restantes"]');
async function versVerifications(page) { if (estTelephone(page)) await page.locator('[data-onglet="verifications"]').click(); }
/** Attend que la facture `num` soit affichée et lue (plus de chargement). */
async function attendreFacture(page, num) {
  await expect(numero(page)).toContainText(num);
  await expect(page.locator('[data-role="pile"] [data-etat="chargement"]')).toHaveCount(0);
}
async function refuser(page, motif = 'Facture refusée pour essai') { // spec 10 (PR 10c) : le refus passe par « ✕ Rejeter » et sa fenêtre
  await versVerifications(page);
  await rejeter(page, { zone: bloc(page, 'decision'), motif: 'erreur', phrase: motif });
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('P1 une facture à la fois, la plus ancienne d\'abord, avec PDF, montants et décision ; « Passer » la met en fin de pile sans rien écrire', async ({ page }, info) => {
  await ouvrirPile(page);
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  await attendreFacture(page, 'FA-2026-0412'); // a1, arrivée la première
  await expect(page.getByRole('heading', { name: 'Point Q Matériaux', level: 1 })).toBeVisible();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  await expect(restantes(page)).toHaveText('3 restantes');
  await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  await capturer(page, info, 'P1-pile-premiere');
  await versVerifications(page);
  await expect(bloc(page, 'champs').locator('[data-champ="ttc"]')).toContainText(/1\s?541,40/);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toBeEnabled();
  await expect(bloc(page, 'controles')).toBeVisible();
  await page.locator('[data-action="passer"]').click();
  await attendreFacture(page, 'FA-2026-0300'); // a14
  await expect(restantes(page)).toHaveText('3 restantes');
  await page.locator('[data-action="passer"]').click();
  await attendreFacture(page, 'FQ-100'); // a12
  await page.locator('[data-action="passer"]').click();
  await attendreFacture(page, 'FA-2026-0412'); // retour à a1 : la pile tourne
  await capturer(page, info, 'P1-apres-passer');
  expect(await decisionsPorte(page)).toHaveLength(0);
  expect(await gestesPorte(page)).toHaveLength(0);
});

test('A1-11 P2 après « Accepter » (par la porte), la facture suivante s\'affiche toute seule dans le même écran, compteur à jour', async ({ page }, info) => {
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300'); // a14, sans aucun clic
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  await expect(restantes(page)).toHaveText('2 restantes');
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  await expect(page.locator('.toast')).toContainText('Facture acceptée');
  expect(await decisionsPorte(page)).toEqual([{ facture_id: 'a1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1' }]);
  expect([...await appelsVers(page, '/validation'), ...await appelsVers(page, '/actions')], 'A1-11 : zéro webhook').toEqual([]);
  await capturer(page, info, 'P2-suivante-automatique');
});

test('A21-3 après une décision dans la pile, le nombre « Factures en cours » du menu suit (3 puis 2 puis 1)', async ({ page }) => {
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  const entreeMenu = page.locator('.menu .menu-entree[data-chemin="achatsfactures/liste/a-examiner"]');
  await expect(entreeMenu).toHaveAttribute('data-compteur', '3');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300');
  await expect(entreeMenu).toHaveAttribute('data-compteur', '2');
  await refuser(page);
  await expect(entreeMenu).toHaveAttribute('data-compteur', '1');
});

test('A1-13 P3 si le serveur refuse la décision, on reste sur la même facture avec le message, sans avancer', async ({ page }, info) => {
  await ouvrirPile(page, { refusValidation: 'Cette facture a déjà été traitée par une autre personne.' });
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(bloc(page, 'decision').locator('[data-erreur="decision"]')).toContainText('déjà été traitée par une autre personne');
  await expect(numero(page)).toContainText('FA-2026-0412');
  await expect(restantes(page)).toHaveText('3 restantes');
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  // Le refus aussi : la fenêtre garde le message, la facture ne change pas.
  const fenetre = await rejeter(page, { zone: bloc(page, 'decision'), motif: 'erreur', phrase: 'Essai de refus' });
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('déjà été traitée par une autre personne');
  await capturer(page, info, 'P3-erreur-reste');
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(numero(page)).toContainText('FA-2026-0412');
  await expect(restantes(page)).toHaveText('3 restantes');
});

test('P4 quand il n\'en reste plus : « Toutes les factures sont traitées » et un bouton vers la liste', async ({ page }, info) => {
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300');
  await refuser(page, 'Doublon d’une facture déjà reçue.');
  await attendreFacture(page, 'FQ-100');
  await expect(restantes(page)).toHaveText('1 restante');
  await refuser(page);
  const fin = page.locator('[data-role="pile-finie"]');
  await expect(fin).toContainText('Toutes les factures sont traitées');
  await expect(page).toHaveURL(/achatsfactures\/pile$/);
  expect((await decisionsPorte(page)).map((c) => [c.facture_id, c.decision])).toEqual([['a1', 'accepter'], ['a14', 'refuser'], ['a12', 'refuser']]);
  await capturer(page, info, 'P4-toutes-traitees');
  await fin.locator('[data-action="vers-liste"]').click();
  await expect(page).toHaveURL(/achatsfactures\/liste$/);
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
});

test('P5 cas vide : aucune facture à valider à l\'ouverture, même message de fin ; cas d\'erreur : lecture en panne puis « Réessayer »', async ({ page }, info) => {
  await ouvrirPile(page, { sansAValider: true, lectureEnPanne: true });
  await expect(page.locator('[data-role="pile"] [data-etat="erreur"]')).toContainText('Impossible de lire les factures à valider');
  await capturer(page, info, 'P5-cas-erreur');
  await page.evaluate(() => { window.__faux.lectureEnPanne = false; });
  await page.locator('[data-role="pile"] [data-action="reessayer"]').click();
  await expect(page.locator('[data-role="pile-finie"]')).toContainText('Toutes les factures sont traitées');
  await expect(page.locator('[data-role="pile-finie"] [data-action="vers-liste"]')).toBeVisible();
  await expect(page.locator('[data-action="passer"]')).toHaveCount(0);
  await capturer(page, info, 'P5-cas-vide');
});

const erreursPage = (page) => { const e = []; page.on('pageerror', (x) => e.push(String(x))); return e; };
async function ouvrirListe(page, route = 'achatsfactures/liste') {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page);
  await connecter(page, undefined, { route });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}

test('P6 (pile débranchée) la liste des factures n\'a plus « Valider à la suite » ; « Exporter » et « + Facture » restent ; aucun lien vers la pile', async ({ page }, info) => {
  await ouvrirListe(page);
  await expect(page.locator('[data-action="valider-a-la-suite"]')).toHaveCount(0);
  await expect(page.getByText('Valider à la suite')).toHaveCount(0);
  await expect(page.locator('.page-actions [data-action="ajouter-facture"]')).toBeVisible();
  await expect(page.locator('.page-actions [data-action="exporter-factures"]')).toBeVisible();
  await expect(page.locator('a[href$="#/achatsfactures/pile"]')).toHaveCount(0);
  await capturer(page, info, 'P6-liste-sans-bouton');
});

test('P7 au téléphone : une facture à la fois, onglets Facture / Vérifications, enchaînement sans défilement horizontal', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'critère propre au téléphone (lancer avec --project=telephone)');
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await expect(page.locator('[data-onglet="facture"][role="tab"]')).toBeVisible();
  await expect(restantes(page)).toBeVisible();
  await expect(page.locator('[data-action="passer"]')).toBeVisible();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'P7-telephone-facture');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300');
  await expect(restantes(page)).toHaveText('2 restantes');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'P7-telephone-suivante');
});

test('P8 « Passer » est désactivé pendant qu\'une acceptation s\'écrit, puis le message arrive et la suivante s\'affiche', async ({ page }, info) => {
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await page.evaluate(() => { window.__faux.retarder = true; });
  await expect(page.locator('[data-action="passer"]')).toBeEnabled();
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect.poll(() => page.evaluate(() => typeof window.__faux.liberer === 'function')).toBe(true);
  await expect(page.locator('[data-action="passer"]')).toBeDisabled();
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
  await capturer(page, info, 'P8-passer-desactive');
  await page.evaluate(() => { window.__faux.retarder = false; window.__faux.liberer(); });
  await expect(page.locator('.toast')).toContainText('Facture acceptée');
  await attendreFacture(page, 'FA-2026-0300');
  await expect(restantes(page)).toHaveText('2 restantes');
  await expect(page.locator('[data-action="passer"]')).toBeEnabled();
  expect((await decisionsPorte(page)).map((c) => c.facture_id)).toEqual(['a1']);
});

test('A1-13 P9 facture déjà traitée par quelqu\'un d\'autre (acceptation ou refus) : message en toast, la pile relit la liste et le compteur reste juste', async ({ page }, info) => {
  await ouvrirPile(page, { dejaTraitee: true });
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('.toast-erreur')).toContainText('déjà été traitée');
  await attendreFacture(page, 'FA-2026-0300'); // a1 n'est plus à valider : la suivante, sans clic
  await expect(restantes(page)).toHaveText('2 restantes');
  await capturer(page, info, 'P9-deja-traitee-acceptation');
  await versVerifications(page);
  await rejeter(page, { zone: bloc(page, 'decision'), motif: 'erreur', phrase: 'Essai de refus' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await attendreFacture(page, 'FQ-100');
  await expect(restantes(page)).toHaveText('1 restante');
  await capturer(page, info, 'P9-deja-traitee-refus');
});

// Spec 10, PR 10d (C12) : la fiche n'a plus « Archiver » (les factures ne s'archivent plus) ; une facture décidée entre-temps se passe avec « Passer ».
test('P9 facture décidée entre-temps : plus de bouton « Archiver » dans la pile (spec 10), « Passer » montre la suivante, aucun archivage n’est appelé', async ({ page }, info) => {
  await ouvrirPile(page, { fantome: 'h1' });
  // h1 (déjà décidée) est donnée « à valider » par la liste : elle passe en tête (date d'arrivée la plus ancienne)
  await attendreFacture(page, 'BD-55102');
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette d'état */;
  await expect(restantes(page)).toHaveText('4 restantes');
  await versVerifications(page);
  await expect(bloc(page, 'decision').locator('[data-action="archiver"], [data-action="desarchiver"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').getByText(/Archiver|Désarchiver|archives/)).toHaveCount(0);
  await capturer(page, info, 'P9-decidee-sans-archiver');
  await page.locator('[data-action="passer"]').click();
  await attendreFacture(page, 'FA-2026-0412');
  expect(await appelsVers(page, '/action/archiver_facture')).toEqual([]);
  expect(await gestesPorte(page)).toHaveLength(0);
});

test('P10 focus clavier : sur le titre de la facture suivante après chaque décision, puis sur « Voir la liste des factures »', async ({ page }, info) => {
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300');
  await expect(page.locator('[data-role="titre-facture"]')).toBeFocused();
  await expect(page.locator('[data-role="titre-facture"]')).toHaveAttribute('tabindex', '-1');
  await capturer(page, info, 'P10-focus-titre');
  await refuser(page);
  await attendreFacture(page, 'FQ-100');
  await expect(page.locator('[data-role="titre-facture"]')).toBeFocused();
  await refuser(page);
  await expect(page.locator('[data-role="pile-finie"]')).toBeVisible();
  await expect(page.locator('[data-role="pile-finie"] [data-action="vers-liste"]')).toBeFocused();
  await capturer(page, info, 'P10-focus-fin');
});

// ------------------------------------------------------------ pile débranchée (30/11/2026) : sans le crochet de test, comme chez Jérôme
test('D1 (pile débranchée le 30/11/2026) l\'adresse achatsfactures/pile ouvre la liste des factures : pas de pile, aucune erreur', async ({ page }, info) => {
  const erreurs = erreursPage(page);
  await ouvrirListe(page, 'achatsfactures/pile');
  await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
  await expect(page.locator('[data-role="pile"]')).toHaveCount(0);
  await expect(page.locator('[data-role="appli-factures"]')).toHaveCount(0);
  await expect(page.locator('.menu')).toBeVisible(); // le menu habituel est là et visible (l'appli le cachait ; relecture Fable PR 893 : toBeAttached ne prouvait rien)
  await expect(page.locator('.coquille')).not.toHaveClass(/mode-appli/);
  expect(erreurs).toEqual([]);
  await capturer(page, info, 'D1-adresse-pile-vers-liste');
});

test('D2 (pile débranchée) une facture à valider se décide une à une depuis la liste : la page Examiner a « Accepter » et « Refuser »', async ({ page }) => {
  await ouvrirListe(page);
  await page.goto(page.url().replace(/achatsfactures\/liste$/, 'achatsfactures/examiner/a1'));
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  await versVerifications(page);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toBeEnabled();
  await expect(page.locator('[data-action="passer"]')).toHaveCount(0); // « Passer » n'existait que dans la pile
});

test('D3 (pile débranchée) l\'entrée « Factures en cours » du menu compte les factures à valider et mène à la liste filtrée, jamais à la pile', async ({ page }) => {
  await ouvrirListe(page);
  const entreeMenu = page.locator('.menu .menu-entree[data-chemin="achatsfactures/liste/a-examiner"]');
  await expect(entreeMenu).toHaveAttribute('data-compteur', '3');
  await expect(entreeMenu).toHaveAttribute('href', /#\/achatsfactures\/liste\/a-examiner$/);
});

test('D4 (pile débranchée) au téléphone : la liste sans « Valider à la suite », sans défilement horizontal', async ({ page }, info) => {
  test.skip(!estTelephone(page), 'critère propre au téléphone (lancer avec --project=telephone)');
  await ouvrirListe(page);
  await expect(page.locator('[data-action="valider-a-la-suite"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'D4-telephone-liste-sans-bouton');
});

// ------------------------------------------------------------ Vues de l'appli débranchées le 01/12/2026 (Q62 et Q63 de Jérôme) : « Tableau de bord des factures (à décider) » et
// « Réglages des factures (à décider) », mises au menu le 01/12/2026 (Q1 de la PR 885), quittent le menu ; leurs adresses ouvrent la liste (VUES_APPLI_FACTURES_BRANCHEES, js/os/registre.js).
// Leur code gardé reste testé par tests/e2e/achatsfactures-appli.spec.js (crochet window.__pileFactures, émulateurs seulement).
const VUES_DEBRANCHEES = [
  { chemin: 'achatsfactures/tableau', libelle: 'Tableau de bord des factures (à décider)' },
  { chemin: 'achatsfactures/reglages', libelle: 'Réglages des factures (à décider)' },
];
/** Menu visible et élargi (« Élargir le menu » sur ordinateur). */
async function menuElargi(page) {
  if (await page.locator('.coquille[data-menu="replie"]').count()) await page.getByRole('button', { name: 'Élargir le menu' }).click();
}

test('1 (vues débranchées le 01/12/2026) les deux entrées « (à décider) » ont disparu du menu : Références = Fournisseurs, Chantiers, Articles, Factures', async ({ page }, info) => {
  const erreurs = erreursPage(page);
  await ouvrirListe(page);
  await menuElargi(page);
  const references = page.locator('.menu .menu-section[data-rubrique="Références"] .menu-entree > .menu-texte');
  await expect(references).toHaveText(['Fournisseurs', 'Chantiers', 'Articles', 'Factures']);
  for (const e of VUES_DEBRANCHEES) await expect(page.locator(`.menu .menu-entree[data-chemin="${e.chemin}"]`)).toHaveCount(0);
  await expect(page.locator('.menu')).not.toContainText('à décider');
  for (const e of VUES_DEBRANCHEES) await expect(page.locator(`a[href$="#/${e.chemin}"]`)).toHaveCount(0); // aucun lien de la page n'y mène
  await page.locator('.menu .menu-section[data-rubrique="Références"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await capturer(page, info, '1-menu-sans-a-decider');
  expect(erreurs).toEqual([]);
});

test('2 (vues débranchées) « Tableau de bord des achats » reste au menu (rubrique Pilotage) et s\'ouvre', async ({ page }, info) => {
  const erreurs = erreursPage(page);
  await ouvrirListe(page);
  await menuElargi(page);
  await expect(page.locator('.menu .menu-section[data-rubrique="Pilotage"] .menu-entree > .menu-texte')).toHaveText(['Tableau de bord des achats', 'Historique']);
  const entree = page.locator('.menu .menu-entree[data-chemin="tableauachats/tableau"]');
  await expect(entree).toBeVisible();
  await entree.click();
  await expect(page).toHaveURL(/#\/tableauachats\/tableau$/);
  await expect(page.getByRole('heading', { name: 'Tableau de bord des achats', level: 1, exact: true })).toBeVisible();
  await expect(page.locator('.menu .menu-entree[data-chemin="tableauachats/tableau"]')).toHaveAttribute('aria-current', 'page');
  await capturer(page, info, '2-tableau-de-bord-des-achats');
  expect(erreurs).toEqual([]);
});

test('3 (vues débranchées) une ancienne adresse directe d\'une des deux vues ne plante pas : elle ouvre la liste des factures, avec le menu habituel', async ({ page }, info) => {
  const erreurs = erreursPage(page);
  await ouvrirListe(page, VUES_DEBRANCHEES[0].chemin); // adresse tapée au démarrage (signet)
  for (const [i, e] of VUES_DEBRANCHEES.entries()) {
    if (i > 0) await page.evaluate((c) => { location.hash = `#/${c}`; }, e.chemin); // adresse tapée dans l'application déjà ouverte
    await expect(page).toHaveURL(/#\/achatsfactures\/liste$/);
    await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
    await expect(page.locator('[data-role="appli-factures"]')).toHaveCount(0);
    await expect(page.locator('.menu')).toBeVisible(); // le menu habituel est là et visible (l'appli le cachait ; relecture Fable PR 893 : toBeAttached ne prouvait rien)
  await expect(page.locator('.coquille')).not.toHaveClass(/mode-appli/);
    if (e.chemin.endsWith('reglages')) await capturer(page, info, '3-adresse-reglages-vers-liste');
    else await capturer(page, info, '3-adresse-tableau-vers-liste');
  }
  expect(erreurs).toEqual([]);
});

test('RP10 « Annuler » après une acceptation : la facture revient avec son agence et son chantier repris', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirPile(page);
  await attendreFacture(page, 'FA-2026-0412');
  await page.getByRole('combobox', { name: 'Chantier' }).click();
  await page.getByRole('option', { name: /Villa Orvaline/ }).click();
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await attendreFacture(page, 'FA-2026-0300');
  await page.locator('.toast').getByRole('button', { name: 'Annuler' }).click();
  await attendreFacture(page, 'FA-2026-0412');
  await expect(page.getByRole('combobox', { name: 'Chantier' })).toHaveValue(/Villa Orvaline/);
  await expect(page.getByRole('combobox', { name: 'Agence du fournisseur' })).toHaveValue(/Agence Nord/);
  await expect(bloc(page, 'decision').locator('[data-role="chantier-repris"]')).toBeVisible();
  await expect(page.locator('[data-bloc="champs"] [data-role="agence-reprise"]')).toBeVisible(); // A4 : l'agence est dans la case « Agence » de « La facture »
});
