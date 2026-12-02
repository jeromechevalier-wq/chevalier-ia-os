// Négociation des hausses, partie 2 (PR 2, les écrans, 02/12/2026) : la page d'une facture (module Achats « Factures »). Le bandeau rouge « plus cher que le prix
// négocié » (un par ARTICLE), le prix en rouge dans « Les lignes », la fenêtre « Contester », le bandeau orange « ⚑ Contestée », « ✓ Accepter le nouveau prix », la fenêtre
// « Résultat de la contestation » et ses pastilles. Un test par critère du brief (son nom commence par le numéro), une capture par critère et par cas sans dessin (X1 à X4, X7).
// Le réseau est SIMULÉ (window.__accesBase) : aucun appel réel ; les gestes partent par la porte (POST /action/<nom>) et sont notés dans window.__actions.
// Scénario des dessins (fournisseurs inventés) : Ciment CEM II 35 kg (réf. CIM35) chez A, négocié 95,00 € le 02/12, facture FA-1042 du 04/12 à 100,00 € les 10 palettes.
// Format ordinateur seulement. Captures : tests/e2e/captures/achatsfactures-contestation/ (non commitées) ; la variable CAPTURES_N2 les range ailleurs.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';

const DOSSIER = process.env.CAPTURES_N2 ? `${process.env.CAPTURES_N2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/achatsfactures-contestation/', import.meta.url));
async function capturer(page, info, nom) {
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = () => ({ adresseBase: https('base.exemple.test'), clePublique: 'cle-publique-fictive', espace: 'espace-essai', webhooks: {} });
const MOI = 'achats@exemple.test';
const NOM_A = 'Établissements Marchand Matériaux du Sud';
const NOM_B = 'Comptoir Provençal des Matériaux de Construction';

/** Un petit PDF d'une page, fabriqué ici (« facture fictive »). */
function pdfFictif() {
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R /Resources << >> >>', null];
  const flux = '0.9 g 20 20 260 360 re f';
  objets[3] = `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`;
  let texte = '%PDF-1.4\n';
  const decalages = [];
  objets.forEach((o, i) => { decalages.push(texte.length); texte += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = texte.length;
  texte += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${decalages.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(texte, 'latin1');
}

const facture = (x = {}) => ({
  id: 'fa1042', chantier_id: null, fournisseur: NOM_A, numero: 'FA-1042', date_facture: '2026-12-04', montant_ht: 1212, montant_tva: 242.4, montant_ttc: 1454.4, statut: 'a_valider', motif_refus: null,
  date_decision: null, decide_par: null, fichier_path: 'espace-essai/fa1042.pdf', email_expediteur: 'factures@marchand-materiaux.example', created_at: '2026-12-04T08:00:00Z',
  extraction: { numero: 'FA-1042', fournisseur: { siret: '50000000500008' } }, extraction_erreur: null, alertes_a_la_decision: null, acceptee_malgre_alerte: false, motif_acceptation: null,
  fournisseur_siren: '500000005', numero_normalise: 'FA1042', iban_normalise: null, etablissement_id: null, type_document: 'facture', lignes_etat: 'ok', lignes_somme_ht: 1212, archivee_le: null,
  archivee_par: null, courriel_id: null, email_message_id: null, ...x,
});
const LIGNES = [
  { id: 'l1', facture_id: 'fa1042', position: 1, reference_fournisseur: 'CIM35', designation: 'Ciment CEM II 35 kg', quantite: 10, unite: 'palette', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 1000, taux_tva: 20 },
  { id: 'l2', facture_id: 'fa1042', position: 2, reference_fournisseur: 'SAB04', designation: 'Sable 0/4', quantite: 2, unite: 't', prix_unitaire_ht: 106, remise_pct: 0, montant_ht: 212, taux_tva: 20 },
];
/** Une ligne de v_lignes_prix_reference (migration 051) : le ciment de FA-1042, négocié 95,00 €, facturé 100,00 € les 10 palettes. */
const depassement = (x = {}) => ({
  ligne_id: 'l1', facture_id: 'fa1042', position: 1, numero: 'FA-1042', date_facture: '2026-12-04', statut_facture: 'a_valider', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a', fournisseur: NOM_A,
  designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', decision_id: 'd1', resultat_id: 'r1', genre: 'negocie', prix_reference: 95, fixe_le: '2026-12-02', fixe_par: MOI,
  date_fin: null, prix_facture: 100, quantite_facturee: 10, ecart_unitaire: 5, ecart_montant: 50, ecart_pct: 5.26, ...x,
});
const contestation = (x = {}) => ({
  contestation_id: 'c1', ligne_id: 'l1', facture_id: 'fa1042', numero: 'FA-1042', date_facture: '2026-12-04', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a', fournisseur: NOM_A,
  designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', prix_negocie: 95, negocie_le: '2026-12-02', prix_facture: 100, quantite: 10, ecart_unitaire: 5, ecart_pct: 5.26,
  montant_demande: 50, conteste_par: MOI, conteste_le: '2026-12-04T09:00:00Z', depuis: '2026-12-04', jours_depuis: 3, resultat_id: null, resultat: null, montant_obtenu: null, note: null, saisi_par: null,
  saisi_le: null, etat: 'contestee', ...x,
});
const AGENCES = [{ id: 'ag-a', fournisseur_id: 'fo-a', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Ville-A', actif: true, fusionne_dans: null }];
const FOURNISSEURS = [{ id: 'fo-a', siren: '500000005', nom: NOM_A, statut: 'actif' }, { id: 'fo-b', siren: '500000013', nom: NOM_B, statut: 'actif' }];
/** Les dépenses qui rangent les lettres (v_td_fournisseurs_factures) : A = 38 400 € HT, B = 21 700 € HT. */
const depenses = () => [{ facture_id: 'x1', fournisseur_id: 'fo-a', fournisseur: NOM_A, date_ref: jour(-30), montant_ht: 38400 }, { facture_id: 'x2', fournisseur_id: 'fo-b', fournisseur: NOM_B, date_ref: jour(-40), montant_ht: 21700 }];

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `m` : facture (la facture), lignes, depassements (lignes de v_lignes_prix_reference ; `null` = vue absente, 404),
 * contestations (lignes de v_contestations), panne (500 sur les deux vues de 051), depensesEnPanne (lettres illisibles), refus ({ code, message } : la porte refuse le geste).
 * Les gestes mettent le faux réseau à jour comme le ferait la base : contester ajoute UNE contestation pour l'article (somme des lignes), accepter retire les lignes de l'article
 * (le prix facturé devient la référence), noter le résultat met la contestation à jour.
 */
async function poserBase(page, m = {}) {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await page.addInitScript(([mode, moi]) => {
    window.__actions = [];
    window.__requetes = [];
    window.__mode = mode;
    window.__lacherAutres = () => { window.__mode.autresRetenues = false; (window.__attentesAutres ?? []).splice(0).forEach((ok) => ok()); };
    window.__lacherPrix = () => { window.__mode.prixRetenu = false; (window.__attentesPrix ?? []).splice(0).forEach((ok) => ok()); };
    const rep = (statut, data, entetes = {}) => new Response(JSON.stringify(data), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (l) => rep(200, l, { 'Content-Range': l.length ? `0-${l.length - 1}/${l.length}` : `*/0` });
    const filtrer = (lignes, u) => lignes.filter((l) => [...u.searchParams.entries()].every(([k, v]) => {
      if (['select', 'order', 'limit', 'offset'].includes(k)) return true;
      if (v.startsWith('eq.')) return String(l[k]) === v.slice(3);
      if (v.startsWith('neq.')) return String(l[k]) !== v.slice(4);
      if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(l[k]));
      return true;
    }));
    window.__accesBase = {
      jeton: 'jeton-fictif',
      claims: { role: 'authenticated', espace_base: 'espace-essai', email: moi },
      fetchImpl: async (url, init = {}) => {
        const u = new URL(url);
        const md = window.__mode;
        window.__requetes.push({ chemin: u.pathname, requete: Object.fromEntries(u.searchParams), methode: init.method });
        if (u.pathname.startsWith('/action/')) {
          const corps = JSON.parse(init.body || '{}');
          const action = u.pathname.slice('/action/'.length);
          window.__actions.push({ action, corps });
          if (md.refus) return rep(409, md.refus);
          if (action === 'contester_prix_ligne') {
            const d = (md.depassements ?? []).find((x) => x.ligne_id === corps.ligne_id);
            if (!d) return rep(409, { code: 'pas_de_depassement', message: 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.' });
            const memes = md.depassements.filter((x) => x.article_fournisseur_id === d.article_fournisseur_id);
            md.contestations.push({ contestation_id: `c-${md.contestations.length + 1}`, ligne_id: d.ligne_id, facture_id: d.facture_id, numero: d.numero, date_facture: d.date_facture,
              article_fournisseur_id: d.article_fournisseur_id, fournisseur_id: d.fournisseur_id, fournisseur: d.fournisseur, designation: d.designation, reference_fournisseur: d.reference_fournisseur,
              unite_prix: d.unite_prix, prix_negocie: d.prix_reference, negocie_le: d.fixe_le, prix_facture: Math.max(...memes.map((x) => x.prix_facture)), quantite: memes.reduce((t, x) => t + x.quantite_facturee, 0),
              ecart_unitaire: Math.max(...memes.map((x) => x.ecart_unitaire)), ecart_pct: Math.max(...memes.map((x) => x.ecart_pct)), montant_demande: memes.reduce((t, x) => t + x.ecart_montant, 0),
              conteste_par: moi, conteste_le: '2026-12-04T09:00:00Z', depuis: '2026-12-04', jours_depuis: 0, resultat_id: null, resultat: null, montant_obtenu: null, note: null, saisi_par: null, saisi_le: null, etat: 'contestee' });
            return rep(200, { ok: true, contestation_id: md.contestations.at(-1).contestation_id });
          }
          if (action === 'accepter_prix_ligne') {
            const d = (md.depassements ?? []).find((x) => x.ligne_id === corps.ligne_id);
            if (!d) return rep(409, { code: 'pas_de_depassement', message: 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.' });
            md.depassements = md.depassements.filter((x) => x.article_fournisseur_id !== d.article_fournisseur_id);
            return rep(200, { ok: true, decision_id: 'dec-neuve' });
          }
          if (action === 'noter_resultat_contestation') {
            const c = md.contestations.find((x) => x.contestation_id === corps.contestation_id);
            if (!c) return rep(404, { code: 'contestation_introuvable', message: 'Contestation introuvable : recharge la page.' });
            Object.assign(c, corps.resultat === 'avoir_obtenu'
              ? { etat: 'avoir_obtenu', resultat: 'avoir_obtenu', montant_obtenu: corps.montant_obtenu, note: corps.note ?? null, saisi_par: moi, saisi_le: '2026-12-09T10:00:00Z', resultat_id: 'rc-1' }
              : { etat: 'refusee', resultat: 'refuse', montant_obtenu: null, note: corps.note ?? null, saisi_par: moi, saisi_le: '2026-12-09T10:00:00Z', resultat_id: 'rc-2' });
            return rep(200, { ok: true, resultat_id: c.resultat_id });
          }
          if (action === 'accepter_facture') { md.facture.statut = 'acceptee'; md.facture.etablissement_id = corps.etablissement_id; md.facture.date_decision = '2026-12-05T10:00:00Z'; md.facture.decide_par = moi; return rep(200, { ok: true }); }
          return rep(404, { code: 'action_inconnue', message: 'Action inconnue.' });
        }
        if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep(200, { signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        if (vue === 'v_lignes_prix_reference' || vue === 'v_contestations' || vue === 'v_contestations_a_traiter') {
          // C4 : `prixRetenu` : les deux lectures du contrôle du prix ne répondent pas tant que le test n'a pas appelé window.__lacherPrix().
          if (md.prixRetenu && vue !== 'v_contestations_a_traiter') await new Promise((ok) => { window.__attentesPrix = [...(window.__attentesPrix ?? []), ok]; });
          if (md.panne) return rep(500, { message: 'panne simulée' });
          if (md.depassements === null) return rep(404, { code: '42P01', message: 'relation inconnue' });
          if (vue === 'v_lignes_prix_reference') return liste(filtrer(md.depassements, u));
          if (vue === 'v_contestations') return liste(filtrer(md.contestations, u));
          return liste(md.contestations.filter((c) => c.etat === 'contestee').map((c) => ({ contestation_id: c.contestation_id })));
        }
        if (vue === 'v_negociations_a_traiter') return liste(Array.from({ length: md.negociationsATraiter ?? 4 }, (x, i) => ({ decision_id: `d${i}` })));
        if (vue === 'v_td_fournisseurs_factures') return md.depensesEnPanne ? rep(500, { message: 'panne simulée' }) : liste(md.depenses);
        // R4 : `autresRetenues` : la lecture des lignes de la facture ne répond pas tant que le test n'a pas appelé window.__lacherAutres().
        if (md.autresRetenues && vue === 'lignes_facture') await new Promise((ok) => { window.__attentesAutres = [...(window.__attentesAutres ?? []), ok]; });
        if (vue === 'factures') {
          const select = u.searchParams.get('select') ?? '';
          // R5 : `factureEnPanne` : la (re)lecture de la facture elle-même échoue.
          if (md.factureEnPanne && select !== 'id' && select !== 'id,extraction') return rep(500, { message: 'panne simulée' });
          if (select === 'id' || select === 'id,extraction') return liste(md.facture.statut === 'a_valider' ? [{ id: md.facture.id, extraction: md.facture.extraction }] : []);
          return liste(filtrer([md.facture], u));
        }
        if (vue === 'lignes_facture') return liste(filtrer(md.lignes, u));
        if (vue === 'etablissements_fournisseur') return md.agencesEnPanne ? rep(500, { message: 'panne simulée' }) : liste(md.agences); // R5 : fait apparaître « Réessayer » (relecture silencieuse)
        if (vue === 'fournisseurs') return liste(md.fournisseurs);
        if (vue === 'chantiers' || vue === 'ibans_confirmes' || vue === 'courriels_recus') return liste([]);
        if (vue === 'rpc/lister_favoris_os') return rep(200, []);
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [{ facture: facture(), lignes: LIGNES, depassements: [depassement()], contestations: [], agences: AGENCES, fournisseurs: FOURNISSEURS, depenses: depenses(), ...m }, MOI]);
  await page.route('**/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}
async function ouvrir(page, m = {}) {
  await poserBase(page, m);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/fa1042' });
  await expect(page.locator('[data-role="statut"]')).toBeVisible();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bandeaux = (page) => page.locator('[data-role="bandeau-prix"]');
const actions = (page, nom) => page.evaluate((n) => window.__actions.filter((a) => a.action === n).map((a) => a.corps), nom);
const sp = (s) => String(s).replace(/[  ]/g, ' ');
const texteDe = async (loc) => sp(await loc.innerText());
/** Remet la page en haut (le bandeau est sous le titre) : la fenêtre et tout conteneur qui défile. */
const hautDePage = (page) => page.evaluate(() => { window.scrollTo(0, 0); document.querySelectorAll('*').forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }); });
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('E1 bandeau rouge, prix négocié : sous le titre, sur toute la largeur, au-dessus des deux colonnes ; phrase, lettre et sa légende, « Contester » et « Accepter le nouveau prix »', async ({ page }, info) => {
  await ouvrir(page);
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  await expect(b).toHaveAttribute('data-genre', 'rouge');
  await expect(b.locator('[data-role="bandeau-titre"]')).toHaveText('Plus cher que le prix négocié · Ciment CEM II 35 kg (réf. CIM35)');
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Tu avais négocié 95,00 € le 02/12 avec A. Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('On « conteste » (et non « négocie ») parce qu’un prix avait déjà été convenu avec ce fournisseur.');
  expect(await texteDe(b.locator('[data-role="lettre-utilisee"]'))).toMatch(/Lettre utilisée :\s*A\s*Établissements Marchand Matériaux du Sud\s*38 400 € HT/);
  await expect(b.locator('button')).toHaveText(['Contester', '✓ Accepter le nouveau prix']);
  await expect(b.locator('button').first()).toHaveClass(/bouton-secondaire/);
  await expect(b.locator('button').first()).toHaveClass(/bouton-petit/);
  // Sur toute la largeur de la page, au-dessus des deux colonnes (le PDF et « Ta décision »).
  const [rb, rg] = await Promise.all([b.boundingBox(), page.locator('[data-role="examiner-grille"]').boundingBox()]);
  expect(rb.y + rb.height).toBeLessThanOrEqual(rg.y + 1);
  expect(rb.width).toBeGreaterThan(rg.width - 4);
  // La facture n'est jamais bloquée : « Accepter » et « Refuser » sont là, comme avant.
  await expect(page.locator('[data-bloc="decision"] [data-action="refuser"]')).toBeEnabled();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  // La vue est lue AVEC la facture (jamais en entier).
  const lues = await page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_lignes_prix_reference')).map((r) => r.requete.facture_id));
  expect(lues.length).toBeGreaterThan(0);
  expect(lues.every((x) => x === 'eq.fa1042')).toBe(true);
  await capturer(page, info, 'E1-bandeau-rouge-prix-negocie');
});

test('E1 négocié par une autre personne (nom lu dans les données), avec une date de fin (information) ; dépenses illisibles : le nom entier, pas de lettre inventée', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement({ fixe_par: 'bruno.essai@exemple.test', date_fin: '2026-11-30' })], depensesEnPanne: true });
  const b = bandeaux(page);
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe(`Un prix de 95,00 € avait été négocié le 02/12 avec ${NOM_A} (par Bruno, prix obtenu jusqu’au 30/11/2026). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.`);
  await expect(b.locator('[data-role="lettre-utilisee"]')).toHaveCount(0);
  await expect(b.locator('button')).toHaveText(['Contester', '✓ Accepter le nouveau prix']); // après la date de fin, le bandeau est le même et « Contester » marche pareil
  await capturer(page, info, 'E1-bandeau-rouge-autre-personne-date-de-fin');
});

test('E1 cas vide, vue absente et panne : aucune ligne au-dessus → aucun bandeau ; base sans 051 → rien, sans erreur ; lecture en panne → une ligne discrète le dit', async ({ page }, info) => {
  await ouvrir(page, { depassements: [] });
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-role="prix-depasse"]')).toHaveCount(0);
  await capturer(page, info, 'E1-cas-vide-aucun-bandeau');
  // Base sans 051 (vue absente) : la page est comme aujourd'hui, sans erreur.
  await page.evaluate(() => { window.__mode.depassements = null; });
  await page.reload();
  await expect(page.locator('[data-role="statut"]')).toBeVisible();
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveCount(0);
});
test('E1 cas d’erreur : la vue ne se lit pas (panne) → « Le contrôle du prix négocié n’a pas pu être fait : recharge la page. » (jamais un bandeau faux, jamais rien du tout)', async ({ page }, info) => {
  await ouvrir(page, { panne: true });
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix négocié n’a pas pu être fait : recharge la page\./);
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await capturer(page, info, 'E1-cas-erreur-controle-impossible');
});

test('E1b (X7) bandeau rouge, prix ACCEPTÉ : « Plus cher que le prix accepté », un seul bouton « ✓ Accepter le nouveau prix », pas de « Contester »', async ({ page }, info) => {
  const enduit = { id: 'l1', facture_id: 'fa1042', position: 1, reference_fournisseur: 'END25', designation: 'Enduit de façade 25 kg', quantite: 10, unite: 'sac', prix_unitaire_ht: 106, remise_pct: 0, montant_ht: 1060, taux_tva: 20 };
  await ouvrir(page, { facture: facture({ fournisseur: NOM_B, numero: 'FB-2210', date_facture: '2026-12-05', fournisseur_siren: '500000013', extraction: { numero: 'FB-2210', fournisseur: { siret: '50000001300002' } } }), lignes: [enduit],
    depassements: [depassement({ genre: 'accepte', numero: 'FB-2210', date_facture: '2026-12-05', article_fournisseur_id: 'art-enduit', fournisseur_id: 'fo-b', fournisseur: NOM_B, designation: 'Enduit de façade 25 kg', reference_fournisseur: 'END25',
      unite_prix: 'sac', resultat_id: null, prix_reference: 104, fixe_le: '2026-11-25', prix_facture: 106, ecart_unitaire: 2, ecart_montant: 20, ecart_pct: 1.92 })] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-reference', 'accepte');
  await expect(b.locator('[data-role="bandeau-titre"]')).toHaveText('Plus cher que le prix accepté · Enduit de façade 25 kg (réf. END25)');
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Tu avais accepté 104,00 € le 25/11 chez B. Cette facture compte 106,00 € : +2,00 € par sac, +20,00 € sur la facture.');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ».'); // C9
  expect(await texteDe(b.locator('[data-role="lettre-utilisee"]'))).toMatch(/B\s*Comptoir Provençal des Matériaux de Construction\s*21 700 € HT/);
  await expect(b.locator('button')).toHaveText(['✓ Accepter le nouveau prix']);
  await expect(b.locator('[data-action="contester"]')).toHaveCount(0);
  expect(await texteDe(page.locator('[data-role="prix-mention"]'))).toBe('accepté 104,00 €');
  await capturer(page, info, 'X7-E1b-bandeau-rouge-prix-accepte');
});

test('E2 « Les lignes » : le prix unitaire de la ligne au-dessus du prix est en rouge, dessous « négocié 95,00 € » ; les 7 colonnes restent, les autres lignes ne changent pas', async ({ page }, info) => {
  await ouvrir(page);
  const lignes = page.locator('[data-bloc="lignes"]');
  await expect(lignes.locator('thead th')).toHaveText(['Réf.', 'Désignation', 'Qté', 'Prix unitaire HT', 'Remise', 'Total HT', 'TVA']);
  const ciment = lignes.locator('tr[data-ligne="1"]');
  await expect(ciment.locator('[data-role="prix-depasse"]')).toHaveCount(1);
  expect(await texteDe(ciment.locator('.ct-prix-rouge'))).toBe('100,00 €');
  expect(await texteDe(ciment.locator('[data-role="prix-mention"]'))).toBe('négocié 95,00 €');
  const couleurs = await ciment.locator('.ct-prix-rouge').evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('tr').querySelector('td')).color]);
  expect(couleurs[0]).not.toBe(couleurs[1]); // rouge, pas la couleur du texte
  await expect(lignes.locator('tr[data-ligne="2"] [data-role="prix-depasse"]')).toHaveCount(0);
  await expect(lignes.locator('tr[data-ligne="2"] td')).toHaveCount(7);
  await lignes.scrollIntoViewIfNeeded();
  await capturer(page, info, 'E2-prix-en-rouge-dans-les-lignes');
});
test('E2 avec une remise (le prix net n’est pas le prix unitaire affiché) : « net 100,00 € · négocié 95,00 € »', async ({ page }) => {
  await ouvrir(page, { lignes: [{ ...LIGNES[0], prix_unitaire_ht: 111.11, remise_pct: 10 }, LIGNES[1]] });
  expect(await texteDe(page.locator('tr[data-ligne="1"] [data-role="prix-mention"]'))).toBe('net 100,00 € · négocié 95,00 €');
  await expect(page.locator('tr[data-ligne="1"] td[data-libelle="Remise"]')).toContainText('10');
});

test('E3 la fenêtre « Contester la facture FA-1042 » : champs, « Rien n’est envoyé », texte suggéré, « Copier le texte », puis « ✓ Noter la contestation » (action contester_prix_ligne)', async ({ page, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page);
  await bandeaux(page).locator('[data-action="contester"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Contester la facture FA-1042');
  const champ = async (cle) => texteDe(f.locator(`[data-champ="${cle}"] .ct-valeur`));
  expect(await champ('fournisseur')).toBe(`A · ${NOM_A}`);
  expect(await champ('agence')).toBe('Agence Nord · Ville-A'); // l'agence proposée dans « Ta décision » (SIRET lu)
  expect(await champ('expediteur')).toBe('factures@marchand-materiaux.example');
  expect(await champ('article')).toBe('Ciment CEM II 35 kg (réf. CIM35)');
  expect(await champ('prix-negocie')).toBe('95,00 € HT le 02/12/2026');
  expect(await champ('prix-facture')).toBe('100,00 € HT');
  expect(await champ('ecart')).toBe('+5,00 € × 10 palettes = +50,00 € HT');
  await expect(f.locator('[data-role="rien-envoye"]')).toHaveText('Rien n’est envoyé : copie le texte et envoie-le toi-même.');
  const attendu = ['Bonjour,', '', 'Votre facture FA-1042 du 04/12/2026 compte le Ciment CEM II 35 kg (réf. CIM35) à 100,00 € HT la palette.', 'Le 02/12/2026, nous avions convenu d’un prix de 95,00 € HT la palette.', '',
    'L’écart est de 50,00 € HT sur cette facture (10 palettes × 5,00 €).', 'Merci de nous envoyer un avoir de 50,00 € HT ou une facture corrigée.', '', 'Cordialement,'].join('\n');
  expect(sp(await f.locator('[data-role="texte-suggere"]').inputValue())).toBe(attendu);
  await capturer(page, info, 'E3-fenetre-contester');
  await f.locator('[data-action="copier-texte"]').click();
  await expect(page.locator('.toast', { hasText: 'Texte copié' })).toBeVisible();
  expect(sp(await page.evaluate(() => navigator.clipboard.readText()))).toBe(attendu);
  expect(await actions(page, 'contester_prix_ligne')).toEqual([]); // rien n'est écrit tant qu'on n'a pas cliqué « Noter la contestation »
  await f.getByRole('button', { name: '✓ Noter la contestation' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'contester_prix_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
  // E4 : sans recharger la page, le bandeau devient orange.
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
});
test('E3 cas d’erreur : la porte refuse (la ligne n’est plus au-dessus du prix) → sa phrase dans la fenêtre, qui reste ouverte, rien d’écrit ; la page se relit à la fermeture', async ({ page }, info) => {
  await ouvrir(page, { refus: { code: 'pas_de_depassement', message: 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.' } });
  await bandeaux(page).locator('[data-action="contester"]').click();
  const f = page.getByRole('dialog');
  await f.getByRole('button', { name: '✓ Noter la contestation' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Cette ligne n’est plus au-dessus du prix négocié : recharge la page.');
  await expect(f).toBeVisible();
  expect(await page.evaluate(() => window.__mode.contestations.length)).toBe(0);
  await capturer(page, info, 'E3-cas-erreur-refus-de-la-porte');
  // À la fermeture, la page est relue : la base ne voit plus la ligne au-dessus du prix, le bandeau disparaît.
  await page.evaluate(() => { window.__mode.depassements = []; });
  await f.getByRole('button', { name: 'Annuler' }).click();
  await expect(bandeaux(page)).toHaveCount(0);
});
test('E3 donnée manquante dans la fenêtre : « – » suivi d’un ⓘ qui dit pourquoi (agence pas encore choisie, facture ajoutée à la main)', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ email_expediteur: null, extraction: { numero: 'FA-1042', fournisseur: {} } }) });
  await bandeaux(page).locator('[data-action="contester"]').click();
  const f = page.getByRole('dialog');
  for (const [cle, pourquoi] of [['agence', 'L’agence se choisit dans « Ta décision ».'], ['expediteur', 'Facture ajoutée à la main : pas d’expéditeur.']]) {
    const c = f.locator(`[data-champ="${cle}"] [data-role="donnee-manquante"]`);
    await expect(c).toContainText('–');
    await c.locator('button').click();
    await expect(c.locator('[role="tooltip"]')).toHaveText(pourquoi);
    await page.keyboard.press('Escape');
  }
  await f.locator('[data-champ="agence"] [data-role="donnee-manquante"] button').hover();
  await capturer(page, info, 'E3-donnee-manquante-tiret-info');
});

test('E4 bandeau orange « ⚑ Contestée · par toi le 04/12 » : phrase, « La facture n’est pas bloquée », lettre, deux boutons ; « Accepter » et « Refuser » la facture restent utilisables', async ({ page }, info) => {
  await ouvrir(page, { contestations: [contestation()] });
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  await expect(b).toHaveAttribute('data-genre', 'orange');
  await expect(b.locator('[data-role="pastille-contestation"]')).toHaveText('⚑ Contestée · par toi le 04/12');
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Ciment CEM II 35 kg : négocié 95,00 € avec A, facturé 100,00 € · +50,00 € sur cette facture. Résultat pas encore noté.');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('La facture n’est pas bloquée : tu peux l’accepter ou la refuser comme d’habitude.');
  expect(await texteDe(b.locator('[data-role="lettre-utilisee"]'))).toMatch(/A\s*Établissements Marchand Matériaux du Sud\s*38 400 € HT/);
  await expect(b.locator('button')).toHaveText(['Noter le résultat de la contestation', '✓ Accepter le nouveau prix']);
  await capturer(page, info, 'E4-bandeau-orange-contestee');
  // Le bouton « Accepter » de la facture n'est pas éteint par le bandeau : la facture s'accepte comme d'habitude, et le bandeau RESTE (X3).
  const accepter = page.locator('[data-bloc="decision"] [data-action="accepter"]');
  await expect(page.locator('[data-bloc="decision"] [data-action="refuser"]')).toBeEnabled();
  // (La facture d'essai a des points d'attention sans rapport avec le prix : le motif habituel est demandé, comme sans bandeau.)
  if (await page.locator('[data-champ="motif-acceptation"]').count()) await page.locator('[data-champ="motif-acceptation"]').fill('Facture d’essai : contrôles vus.');
  await expect(accepter).toBeEnabled();
  await accepter.click();
  await expect(page.locator('[data-role="statut"]')).toHaveText('Acceptée');
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  await expect(bandeaux(page).locator('[data-role="pastille-contestation"]')).toHaveText('⚑ Contestée · par toi le 04/12');
  // C5 : sur une facture déjà acceptée, plus de « La facture n'est pas bloquée : tu peux l'accepter ou la refuser… ».
  await expect(bandeaux(page).locator('[data-role="bandeau-aide"]')).toHaveCount(0);
  await expect(page.getByText('La facture n’est pas bloquée')).toHaveCount(0);
  // C10 : la capture montre le BANDEAU (le haut de la page), pas « Les lignes ».
  await hautDePage(page);
  await expect(bandeaux(page)).toBeInViewport({ ratio: 1 });
  await capturer(page, info, 'X3-bandeau-sur-une-facture-acceptee');
});
test('E4 la contestation survit à une relecture des lignes (retrouvée par facture ET article, pas par l’identifiant de la ligne)', async ({ page }) => {
  // Les lignes ont été relues : NOUVEAUX identifiants ; la contestation garde la ligne du jour du geste (l1).
  await ouvrir(page, { lignes: [{ ...LIGNES[0], id: 'l1-relue' }, { ...LIGNES[1], id: 'l2-relue' }], depassements: [depassement({ ligne_id: 'l1-relue' })], contestations: [contestation({ ligne_id: 'l1' })] });
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  await expect(page.locator('tr[data-ligne="1"] [data-role="prix-depasse"]')).toHaveCount(1);
});
test('X3 le bandeau reste sur une facture REFUSÉE (la contestation est lue par la facture) : orange, « Noter le résultat », sans « Accepter le nouveau prix »', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ statut: 'refusee', motif_refus: 'Prix non conforme au prix négocié.', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }), depassements: [], contestations: [contestation()] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'orange');
  await expect(b.locator('button')).toHaveText(['Noter le résultat de la contestation']);
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveCount(0); // C5 : facture refusée, pas de « tu peux l'accepter ou la refuser »
  await capturer(page, info, 'X3-bandeau-sur-une-facture-refusee');
});

test('E5 (X4) « ✓ Accepter le nouveau prix » : la confirmation commune dit le prix qui devient la référence ; action accepter_prix_ligne ; le bandeau disparaît ; message', async ({ page }, info) => {
  await ouvrir(page);
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Accepter le nouveau prix');
  expect(await texteDe(f.locator('p').first())).toBe('100,00 € devient le prix de référence de cet article, à la place de 95,00 €. Tu seras prévenu si une facture le dépasse.');
  await capturer(page, info, 'X4-E5-confirmation-accepter-le-nouveau-prix');
  await f.getByRole('button', { name: 'Annuler' }).click();
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([]); // « Annuler » n'envoie rien
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter le nouveau prix' }).click();
  await expect(page.locator('.toast', { hasText: 'Nouveau prix accepté : 100,00 €' })).toBeVisible();
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-role="prix-depasse"]')).toHaveCount(0);
  await expect(page.locator('[data-role="statut"]')).toHaveText('À valider'); // la facture n'est pas touchée
  await capturer(page, info, 'E5-apres-accepter-le-nouveau-prix');
});
test('E5 une contestation déjà notée reste visible en petit (sa pastille seule) après « Accepter le nouveau prix » ; refus de la porte : sa phrase, rien ne change', async ({ page }, info) => {
  await ouvrir(page, { contestations: [contestation()] });
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter le nouveau prix' }).click();
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'petit');
  await expect(b.locator('[data-role="pastille-contestation"]')).toHaveText('⚑ Contestée · par toi le 04/12');
  await expect(b.locator('[data-role="bandeau-phrase"]')).toHaveCount(0);
  await expect(b.locator('[data-action="accepter-prix"]')).toHaveCount(0);
  await capturer(page, info, 'E5-contestation-en-petit-apres-le-nouveau-prix');
});
test('E5 cas d’erreur : la porte refuse « Accepter le nouveau prix » → sa phrase sous le bandeau, rien ne change', async ({ page }, info) => {
  await ouvrir(page, { refus: { code: 'reseau', message: 'La base n’a pas répondu : réessaie dans un instant.' } });
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter le nouveau prix' }).click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText('La base n’a pas répondu : réessaie dans un instant.');
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(bandeaux(page).locator('[data-action="accepter-prix"]')).toBeEnabled();
  await capturer(page, info, 'E5-cas-erreur-refus-de-la-porte');
});

test('E6 la fenêtre « Résultat de la contestation » : en-tête, deux choix, montant proposé d’office (50,00), note facultative, contrôles ; puis la pastille verte et « changer »', async ({ page }, info) => {
  await ouvrir(page, { contestations: [contestation()] });
  await bandeaux(page).locator('[data-action="noter-resultat-contestation"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Résultat de la contestation');
  await expect(f.locator('[data-role="resultat-entete"]')).toHaveText(`Facture FA-1042 · Ciment CEM II 35 kg · ${NOM_A}`);
  expect(await texteDe(f.locator('[data-role="resultat-ligne"]'))).toBe('Contestée par toi le 04/12 · négocié 95,00 €, facturé 100,00 € · écart +50,00 € HT');
  await expect(f.locator('[data-choix]')).toHaveText(['Avoir ou facture corrigée obtenu', 'Refusé : le fournisseur maintient son prix']);
  await expect(f.locator('[data-resultat="avoir_obtenu"]')).toBeChecked();
  await expect(f.locator('[data-champ="montant-obtenu"]')).toHaveValue('50,00');
  await expect(f.locator('label[for="ct-note"] .etiquette')).toHaveText('Note (facultatif)');
  expect(await texteDe(f.locator('[data-role="resultat-principe"]'))).toBe('Le prix négocié (95,00 €) reste le même dans les deux cas. Pour le remplacer, utilise « Accepter le nouveau prix ».');
  await capturer(page, info, 'E6-fenetre-resultat-de-la-contestation');
  // Montant vide : refusé, la fenêtre reste ouverte, rien d'écrit.
  await f.locator('[data-champ="montant-obtenu"]').fill('');
  await f.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Indique le montant obtenu, ou choisis « Refusé ».');
  await f.locator('[data-champ="montant-obtenu"]').fill('0');
  await f.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('Indique le montant obtenu, ou choisis « Refusé ».');
  expect(await actions(page, 'noter_resultat_contestation')).toEqual([]);
  // Plus grand que l'écart : un avertissement, l'enregistrement reste permis.
  await f.locator('[data-champ="montant-obtenu"]').fill('60');
  expect(await texteDe(f.locator('[data-role="montant-avertissement"]'))).toBe('Plus grand que l’écart (50,00 €) : vérifie');
  await capturer(page, info, 'E6-montant-plus-grand-que-l-ecart');
  await f.locator('[data-champ="montant-obtenu"]').fill('50,00');
  await expect(f.locator('[data-role="montant-avertissement"]')).toBeHidden();
  await f.locator('[data-champ="note"]').fill('Avoir promis au téléphone.');
  await f.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'noter_resultat_contestation')).toEqual([{ contestation_id: 'c1', resultat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis au téléphone.' }]);
  // X2 : le bandeau garde la forme orange ; la pastille du résultat remplace « ⚑ Contestée » ; « changer » remplace « Noter le résultat… ».
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'orange');
  expect(await texteDe(b.locator('[data-role="pastille-contestation"]'))).toBe('🤝 Avoir obtenu : 50,00 € · par toi le 09/12');
  await expect(b.locator('[data-role="pastille-contestation"]')).toHaveClass(/ct-pastille-acceptee/);
  await expect(b.locator('[data-action="noter-resultat-contestation"]')).toHaveCount(0);
  await expect(b.locator('[data-action="changer-resultat-contestation"]')).toHaveText('changer');
  // C6 (décision du 02/12/2026) : après « Avoir obtenu », le résultat seul (pastille et « changer »), SANS « ✓ Accepter le nouveau prix ».
  await expect(b.locator('[data-action="accepter-prix"]')).toHaveCount(0);
  await expect(b.locator('button')).toHaveText(['changer']);
  await hautDePage(page);
  await capturer(page, info, 'X2-E6-bandeau-apres-le-resultat-avoir-obtenu');
  // « changer » rouvre la fenêtre pré-remplie ; « Refusé » remplace le résultat (pastille orange).
  await b.locator('[data-action="changer-resultat-contestation"]').click();
  const g = page.getByRole('dialog');
  await expect(g.locator('[data-champ="montant-obtenu"]')).toHaveValue('50,00');
  await expect(g.locator('[data-champ="note"]')).toHaveValue('Avoir promis au téléphone.');
  await g.locator('[data-resultat="refuse"]').check();
  await expect(g.locator('[data-role="bloc-montant"]')).toBeHidden();
  await g.locator('[data-champ="note"]').fill('');
  await g.getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await actions(page, 'noter_resultat_contestation')).at(-1)).toEqual({ contestation_id: 'c1', resultat: 'refuse' });
  expect(await texteDe(bandeaux(page).locator('[data-role="pastille-contestation"]'))).toBe('✗ Refusé · le fournisseur maintient 100,00 € · par toi le 09/12');
  await expect(bandeaux(page).locator('[data-role="pastille-contestation"]')).toHaveClass(/ct-pastille-negocier/);
  // C6 : après « Refusée », le bouton RESTE (il faut bien accepter le prix ou renégocier).
  await expect(bandeaux(page).locator('[data-action="accepter-prix"]')).toHaveText('✓ Accepter le nouveau prix');
  await hautDePage(page);
  await capturer(page, info, 'X2-E6-bandeau-apres-le-resultat-refuse');
});

test('E8 le nombre jaune « Négociations » est recompté sans recharger après « Noter la contestation » et après un résultat (négociations + contestations sans résultat)', async ({ page }) => {
  await ouvrir(page);
  const comptes = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_contestations_a_traiter')).length);
  const avant = await comptes();
  await bandeaux(page).locator('[data-action="contester"]').click();
  await page.getByRole('dialog').getByRole('button', { name: '✓ Noter la contestation' }).click();
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  await expect.poll(comptes).toBeGreaterThan(avant);
  const milieu = await comptes();
  await bandeaux(page).locator('[data-action="noter-resultat-contestation"]').click();
  await page.getByRole('dialog').getByRole('button', { name: '✓ Enregistrer le résultat' }).click();
  await expect(bandeaux(page).locator('[data-action="changer-resultat-contestation"]')).toBeVisible();
  await expect.poll(comptes).toBeGreaterThan(milieu);
});

test('B (X1) un bandeau par ARTICLE : le même article sur deux lignes au-dessus du prix → UN bandeau, UNE contestation, le montant est la somme ; deux prix en rouge', async ({ page }, info) => {
  const lignes = [LIGNES[0], { ...LIGNES[0], id: 'l3', position: 2, quantite: 5, prix_unitaire_ht: 102, montant_ht: 510 }, { ...LIGNES[1], position: 3 }];
  await ouvrir(page, { lignes, depassements: [depassement(), depassement({ ligne_id: 'l3', position: 2, prix_facture: 102, quantite_facturee: 5, ecart_unitaire: 7, ecart_montant: 35, ecart_pct: 7.37 })] });
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Tu avais négocié 95,00 € le 02/12 avec A. Cette facture compte jusqu’à 102,00 € sur 2 lignes : jusqu’à +7,00 € par palette, +85,00 € sur la facture.');
  await expect(page.locator('[data-bloc="lignes"] [data-role="prix-depasse"]')).toHaveCount(2);
  await capturer(page, info, 'X1-un-bandeau-par-article-plusieurs-lignes');
  await b.locator('[data-action="contester"]').click();
  const f = page.getByRole('dialog');
  expect(await texteDe(f.locator('[data-champ="ecart"] .ct-valeur'))).toBe('+85,00 € HT sur 2 lignes (15 palettes)');
  expect(sp(await f.locator('[data-role="texte-suggere"]').inputValue())).toContain('L’écart est de 85,00 € HT sur cette facture (15 palettes, 2 lignes).');
  await f.getByRole('button', { name: '✓ Noter la contestation' }).click();
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  expect(await actions(page, 'contester_prix_ligne')).toEqual([{ ligne_id: 'l3', prix_facture: 102 }]);
  expect(await page.evaluate(() => window.__mode.contestations.map((c) => [c.montant_demande, c.quantite]))).toEqual([[85, 15]]);
  expect(await texteDe(bandeaux(page).locator('[data-role="bandeau-phrase"]'))).toContain('+85,00 € sur cette facture');
  await capturer(page, info, 'X1-une-contestation-pour-l-article');
});

// ------------------------------------------------------------------ Corrections après relecture (PR 3 du chantier N2, 02/12/2026)
test('C4 le contrôle du prix ne retarde pas la page : elle s’affiche d’abord (lignes, « Ta décision »), le bandeau arrive ensuite', async ({ page }, info) => {
  await ouvrir(page, { prixRetenu: true });
  // Les deux lectures du contrôle du prix sont parties et n'ont PAS répondu : la page est déjà là, entière et utilisable, sans bandeau ni phrase d'erreur.
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-bloc="decision"] [data-action="refuser"]')).toBeEnabled();
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-role="prix-depasse"]')).toHaveCount(0);
  // R4, puis N3-A (02/12/2026) : UNE ligne discrète dit qu'un contrôle tourne ; la place d'un bandeau entier n'est plus réservée.
  const attente = page.locator('[data-role="controle-prix-en-cours"]');
  await expect(attente).toHaveText('Contrôle du prix en cours…');
  expect((await attente.boundingBox()).height).toBeLessThan(40);
  await capturer(page, info, 'C4-page-affichee-avant-le-controle-du-prix');
  // La réponse arrive : le bandeau et le prix en rouge apparaissent, sans recharger (une alarme a le droit de pousser la page : c'est le cas rare).
  await page.evaluate(() => window.__lacherPrix());
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(attente).toHaveCount(0);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(page.locator('[data-role="prix-depasse"]')).toHaveCount(1);
  await capturer(page, info, 'C4-le-bandeau-arrive-ensuite');
});
test('C4 cas d’erreur : la lecture traîne puis échoue → la page est restée affichée, puis la phrase « Le contrôle du prix négocié n’a pas pu être fait » (jamais « rien à signaler »)', async ({ page }, info) => {
  await ouvrir(page, { prixRetenu: true, panne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-bloc="decision"] [data-action="refuser"]')).toBeEnabled();
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveCount(0);
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveText('Contrôle du prix en cours…');
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix négocié n’a pas pu être fait : recharge la page\./);
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await capturer(page, info, 'C4-cas-erreur-la-lecture-echoue-apres-l-affichage');
});
test('C4 aucune ligne au-dessus du prix : la réponse tardive ne redessine pas la page (une saisie en cours n’est pas dérangée) et la page ne remonte que d’UNE ligne (plus de 184 px)', async ({ page }, info) => {
  await ouvrir(page, { prixRetenu: true, depassements: [] });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  await page.locator('[data-bloc="lignes"]').evaluate((e) => { e.dataset.temoin = 'pas-redessine'; });
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(1);
  // N3-A (02/12/2026) : la zone d'attente ne fait qu'une ligne. Sans alarme (le cas courant), la page ne remonte donc que de cette ligne quand le contrôle revient.
  const hautGrille = async () => (await page.locator('[data-role="examiner-grille"]').boundingBox()).y;
  const avant = await hautGrille();
  expect((await page.locator('[data-role="controle-prix-en-cours"]').boundingBox()).height).toBeLessThan(40);
  await capturer(page, info, 'C4-controle-en-cours-une-seule-ligne');
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0); // la ligne d'attente est retirée, sans phrase « rien à signaler »
  const remontee = avant - (await hautGrille());
  expect(remontee).toBeGreaterThanOrEqual(0);
  expect(remontee).toBeLessThan(50); // une ligne et sa marge ; avant N3-A : 184 px + la marge
  await capturer(page, info, 'C4-controle-revenu-sans-alarme');
  await expect(page.locator('[data-bloc="lignes"]')).toHaveAttribute('data-temoin', 'pas-redessine');
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
});
test('C8 bandeau rouge : une seule parenthèse « (par <nom>, prix obtenu jusqu’au …) », jamais deux à la suite', async ({ page }, info) => {
  // R6 : la date « prix obtenu jusqu'au » (31/03/2027) est APRÈS la négociation (02/12/2026).
  await ouvrir(page, { depassements: [depassement({ fixe_par: 'bruno.essai@exemple.test', date_fin: '2027-03-31' })] });
  const phrase = await texteDe(bandeaux(page).locator('[data-role="bandeau-phrase"]'));
  expect(phrase).toBe('Un prix de 95,00 € avait été négocié le 02/12 avec A (par Bruno, prix obtenu jusqu’au 31/03/2027). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  expect(phrase).not.toMatch(/\) \(/);
  await capturer(page, info, 'C8-une-seule-parenthese');
});
test('C9 prix ACCEPTÉ dépassé : « Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ». »', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement({ genre: 'accepte', resultat_id: null })] });
  await expect(bandeaux(page)).toHaveAttribute('data-reference', 'accepte');
  await expect(bandeaux(page).locator('[data-role="bandeau-aide"]')).toHaveText('Pour négocier ce prix : accepte d’abord la facture, puis va dans « Hausses de prix ».');
  await capturer(page, info, 'C9-pour-negocier-ce-prix');
});
test('C5 C6 facture déjà ACCEPTÉE, avoir obtenu : la pastille du résultat et « changer » ; ni « La facture n’est pas bloquée… », ni « ✓ Accepter le nouveau prix »', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ statut: 'acceptee', etablissement_id: 'ag-a', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }), depassements: [depassement({ statut_facture: 'acceptee' })],
    contestations: [contestation({ etat: 'avoir_obtenu', resultat: 'avoir_obtenu', montant_obtenu: 50, saisi_par: MOI, saisi_le: '2026-12-09T10:00:00Z', resultat_id: 'rc-1' })] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'orange');
  expect(await texteDe(b.locator('[data-role="pastille-contestation"]'))).toBe('🤝 Avoir obtenu : 50,00 € · par toi le 09/12');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveCount(0);
  await expect(b.locator('button')).toHaveText(['changer']);
  await expect(b.locator('[data-action="accepter-prix"]')).toHaveCount(0);
  await capturer(page, info, 'C5-C6-facture-acceptee-avoir-obtenu');
});

// ------------------------------------------------------------------ Corrections après la relecture de la PR 3 (R3, R4, R5)
test('R3 prix ACCEPTÉ dépassé sur une facture déjà ACCEPTÉE : « Pour négocier ce prix : va dans « Hausses de prix ». » (sans « accepte d’abord la facture »)', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ statut: 'acceptee', etablissement_id: 'ag-a', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }),
    depassements: [depassement({ genre: 'accepte', resultat_id: null, statut_facture: 'acceptee' })] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-reference', 'accepte');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('Pour négocier ce prix : va dans « Hausses de prix ».');
  await expect(page.getByText('accepte d’abord la facture')).toHaveCount(0);
  await expect(b.locator('button')).toHaveText(['✓ Accepter le nouveau prix']);
  await capturer(page, info, 'R3-prix-accepte-depasse-facture-deja-acceptee');
});
test('R4 le contrôle du prix part dès que la facture est lue, sans attendre les autres lectures ; pendant l’attente, « Contrôle du prix en cours… » à la place réservée du bandeau', async ({ page }, info) => {
  await poserBase(page, { autresRetenues: true, prixRetenu: true });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/fa1042' });
  // Les lignes de la facture n'ont PAS répondu (la page est encore en chargement), et pourtant les deux lectures du contrôle du prix sont déjà parties.
  await expect.poll(() => page.evaluate(() => (window.__attentesAutres ?? []).length)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  // Les autres lectures arrivent : la page s'affiche avec la ligne discrète du contrôle en cours (une seule ligne : N3-A, plus de place réservée pour un bandeau entier).
  await page.evaluate(() => window.__lacherAutres());
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  const attente = page.locator('[data-role="controle-prix-en-cours"]');
  await expect(attente).toHaveText('Contrôle du prix en cours…');
  expect((await attente.boundingBox()).height).toBeLessThan(40);
  await capturer(page, info, 'R4-controle-du-prix-en-cours');
  await page.evaluate(() => window.__lacherPrix());
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(attente).toHaveCount(0);
});
test('R4 le contrôle répond AVANT les autres lectures : la page s’affiche directement avec son bandeau (aucune ligne d’attente)', async ({ page }) => {
  await poserBase(page, { autresRetenues: true });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/fa1042' });
  await expect.poll(() => page.evaluate(() => (window.__attentesAutres ?? []).length)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_lignes_prix_reference')).length)).toBeGreaterThan(0);
  await page.evaluate(() => window.__lacherAutres());
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});
test('R5 une relecture silencieuse démarre pendant le contrôle puis échoue : le contrôle en cours n’est pas perdu (son résultat s’affiche ; s’il échoue, « Le contrôle du prix négocié n’a pas pu être fait »)', async ({ page }) => {
  await ouvrir(page, { prixRetenu: true, agencesEnPanne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  // Les agences n'ont pas pu être lues : le bouton « Réessayer » de « Ta décision » lance une relecture SILENCIEUSE ; cette fois la lecture de la facture échoue.
  await page.evaluate(() => { window.__mode.factureEnPanne = true; });
  await page.locator('[data-etat="listes-illisibles"] button').click(); // « Réessayer » : une relecture silencieuse de la page
  await expect(page.getByText('La page n’a pas pu être relue')).toBeVisible();
  // Le contrôle lancé AVANT la relecture ratée répond : son résultat est affiché (jamais une page sans bandeau ni phrase).
  await page.evaluate(() => window.__lacherPrix());
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});
test('R5 même cas, et le contrôle échoue : « Le contrôle du prix négocié n’a pas pu être fait : recharge la page. »', async ({ page }) => {
  await ouvrir(page, { prixRetenu: true, panne: true, agencesEnPanne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(2);
  await page.evaluate(() => { window.__mode.factureEnPanne = true; });
  await page.locator('[data-etat="listes-illisibles"] button').click(); // « Réessayer » : une relecture silencieuse de la page
  await expect(page.getByText('La page n’a pas pu être relue')).toBeVisible();
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix négocié n’a pas pu être fait : recharge la page\./);
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});
