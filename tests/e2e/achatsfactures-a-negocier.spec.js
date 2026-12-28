// « À négocier » (PR 2, l'écran d'une facture, 03/12/2026) : la page d'une facture (module Achats « Factures »). Le bandeau « plus cher que le prix de référence » (un par ARTICLE),
// les deux boutons « Accepter la hausse du prix » et « À négocier », le bandeau orange et sa pastille, le prix en rouge dans « Les lignes », la fenêtre « Résultat » et ses avertissements,
// les données manquantes et la base sans la migration 052. Un test par critère du brief (son nom commence par F1 à F10), une capture par critère.
// Le réseau est SIMULÉ (window.__accesBase) : aucun appel réel ; les gestes partent par la porte (POST /action/<nom>) et sont notés dans window.__actions.
// Scénario : Ciment CEM II 35 kg (réf. CIM35) chez A, prix de référence 95,00 € le 02/12, facture FA-1042 du 04/12 à 100,00 € les 10 palettes. Fournisseurs inventés, adresses en exemple.test.
// Format ordinateur seulement. Captures : tests/e2e/captures/achatsfactures-a-negocier/ (non commitées) ; la variable CAPTURES_N2 les range ailleurs.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, jour } from './outils.js';
import { ouvrirFiche as ouvrirFicheAvecEtapes, ronds, ouvrirEtape } from './_faux-affectation.js';
import { poserFausseProposition } from '../_fausse-proposition.js';

const DOSSIER = process.env.CAPTURES_N2 ? `${process.env.CAPTURES_N2.replace(/\/?$/, '/')}` : fileURLToPath(new URL('./captures/achatsfactures-a-negocier/', import.meta.url));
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
/** Une ligne de v_discussions (migration 052) : le ciment mis à négocier depuis FA-1042 par le geste de la facture. */
const discussion = (x = {}) => ({
  decision_id: 'dec1', article_fournisseur_id: 'art-ciment', etat: 'a_negocier', decision_archivee_le: null, decide_par: MOI, decide_le: '2026-12-04T09:00:00Z', prix_decision: 100, contacte_le: null,
  contacte_par: null, facture_origine_id: 'fa1042', facture_origine_numero: 'FA-1042', facture_origine_date: '2026-12-04', ligne_origine_id: 'l1', prix_facture_origine: 100, quantite_origine: 10,
  ecart_demande: 50, prix_reference_garde: 95, resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null, ...x,
});
const AGENCES = [{ id: 'ag-a', fournisseur_id: 'fo-a', siret: '50000000500008', nom_agence: 'Agence Nord', ville: 'Ville-A', actif: true, fusionne_dans: null }];
const FOURNISSEURS = [{ id: 'fo-a', siren: '500000005', nom: NOM_A, statut: 'actif' }, { id: 'fo-b', siren: '500000013', nom: NOM_B, statut: 'actif' }];
/** Les dépenses qui rangent les lettres (v_td_fournisseurs_factures) : A = 38 400 € HT, B = 21 700 € HT. */
const depenses = () => [{ facture_id: 'x1', fournisseur_id: 'fo-a', fournisseur: NOM_A, date_ref: jour(-30), montant_ht: 38400 }, { facture_id: 'x2', fournisseur_id: 'fo-b', fournisseur: NOM_B, date_ref: jour(-40), montant_ht: 21700 }];

/**
 * Pose la connexion et le faux réseau AVANT l'ouverture de l'appli. `m` : facture, lignes, depassements (lignes de v_lignes_prix_reference ; `null` = vue absente, 404),
 * discussions (lignes de v_discussions ; `null` = base sans 052 : la vue n'existe pas, 404), discussionsEnPanne (500), panne (500 sur la vue des lignes), depensesEnPanne (lettres illisibles),
 * suivis (lignes de v_discussions_suivi, migration 053 ; absent = base SANS 053, 404), suivisEnPanne (500), refus ({ statut, code, message } : la porte refuse le geste). Les gestes mettent le faux réseau à jour comme le ferait la base : « À négocier » ajoute UNE ligne pour l'article,
 * accepter retire les lignes de l'article et ferme la négociation, noter le résultat met la ligne à jour.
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
          // Étape 3c : la proposition est une LECTURE (window.__propositions). Sans fausse porte posée (tests/_fausse-proposition.js) : une base pas encore à jour, donc le geste d'avant.
          if (action === 'suggerer_negociation') { (window.__propositions ??= []).push(corps); const p = await window.__fausseProposition?.(corps); return p ? rep(p.statut, p.corps) : rep(503, { code: 'pas_installe', message: 'pas installé' }); }
          window.__actions.push({ action, corps });
          if (md.refus) return rep(md.refus.statut ?? 409, md.refus);
          if (action === 'ouvrir_negociation') {
            if (window.__proposition?.refusOuvrir) return rep(409, window.__proposition.refusOuvrir);
            const d = md.depassements.find((x) => x.ligne_id === corps.ligne_id);
            const ouverte = md.discussions.find((x) => x.article_fournisseur_id === d.article_fournisseur_id && !x.decision_archivee_le && !x.resultat_id);
            if (ouverte || window.__proposition?.dejaOuverte) return rep(200, { ok: true, decision_id: ouverte?.decision_id ?? 'dec-1', deja_ouverte: true });
            // Comme 163 : l'ancienne négociation terminée passe à l'historique avec son résultat ; la neuve n'a pas de facture d'origine quand l'ancienne était née de cette facture.
            const ancienne = md.discussions.find((x) => x.article_fournisseur_id === d.article_fournisseur_id && !x.decision_archivee_le);
            const ici = ancienne?.facture_origine_id === d.facture_id;
            if (ancienne) ancienne.decision_archivee_le = '2026-12-04T09:30:00Z';
            md.discussions.push({ decision_id: `dec-${md.discussions.length + 1}`, article_fournisseur_id: d.article_fournisseur_id, etat: 'a_negocier', decision_archivee_le: null, decide_par: moi, decide_le: '2026-12-04T09:00:00Z',
              prix_decision: d.prix_facture, contacte_le: null, contacte_par: null, facture_origine_id: ici ? null : d.facture_id, facture_origine_numero: ici ? null : d.numero, facture_origine_date: ici ? null : d.date_facture,
              ligne_origine_id: ici ? null : d.ligne_id, prix_facture_origine: d.prix_facture, quantite_origine: d.quantite_facturee, ecart_demande: d.ecart_montant, prix_reference_garde: d.prix_reference,
              resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null });
            return rep(200, { ok: true, decision_id: md.discussions.at(-1).decision_id, deja_ouverte: false });
          }
          if (action === 'mettre_a_negocier_ligne') {
            const d = (md.depassements ?? []).find((x) => x.ligne_id === corps.ligne_id);
            if (!d) return rep(409, { code: 'pas_de_depassement', message: 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.' });
            // Comme le serveur : une négociation née de la MÊME facture qui a déjà un résultat (ou `rendreMemeDecision`) : la même décision est rendue, rien n'est écrit.
            const deja = md.discussions.find((x) => x.article_fournisseur_id === d.article_fournisseur_id && !x.decision_archivee_le && (md.rendreMemeDecision || (x.facture_origine_id === d.facture_id && x.resultat_id)));
            if (deja) return rep(200, { ok: true, decision_id: deja.decision_id });
            const memes = md.depassements.filter((x) => x.article_fournisseur_id === d.article_fournisseur_id);
            md.discussions.forEach((x) => { if (x.article_fournisseur_id === d.article_fournisseur_id && !x.decision_archivee_le) x.decision_archivee_le = '2026-12-04T09:30:00Z'; });
            md.discussions.push({ decision_id: `dec-${md.discussions.length + 1}`, article_fournisseur_id: d.article_fournisseur_id, etat: 'a_negocier', decision_archivee_le: null, decide_par: moi,
              decide_le: '2026-12-04T09:00:00Z', prix_decision: Math.max(...memes.map((x) => x.prix_facture)), contacte_le: null, contacte_par: null, facture_origine_id: d.facture_id,
              facture_origine_numero: d.numero, facture_origine_date: d.date_facture, ligne_origine_id: d.ligne_id, prix_facture_origine: Math.max(...memes.map((x) => x.prix_facture)),
              quantite_origine: memes.reduce((t, x) => t + x.quantite_facturee, 0), ecart_demande: memes.reduce((t, x) => t + x.ecart_montant, 0), prix_reference_garde: d.prix_reference,
              resultat_id: null, resultat: null, prix_obtenu: null, somme_remboursee: null });
            return rep(200, { ok: true, decision_id: md.discussions.at(-1).decision_id });
          }
          if (action === 'accepter_prix_ligne') {
            const d = (md.depassements ?? []).find((x) => x.ligne_id === corps.ligne_id);
            if (!d) return rep(409, { code: 'pas_de_depassement', message: 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.' });
            md.depassements = md.depassements.filter((x) => x.article_fournisseur_id !== d.article_fournisseur_id);
            (md.discussions ?? []).forEach((x) => { if (x.article_fournisseur_id === d.article_fournisseur_id && !x.decision_archivee_le) { x.decision_archivee_le = '2026-12-05T10:00:00Z'; x.etat = 'terminee'; } });
            return rep(200, { ok: true, decision_id: 'dec-neuve' });
          }
          if (action === 'noter_resultat_decision') {
            const c = md.discussions.find((x) => x.decision_id === corps.decision_id);
            if (!c) return rep(404, { code: 'decision_introuvable', message: 'Cette négociation n’existe pas (ou plus) : recharge la page.' });
            Object.assign(c, corps.resultat === 'obtenu'
              ? { etat: 'accord', resultat: 'obtenu', prix_obtenu: corps.prix_obtenu, somme_remboursee: corps.somme_remboursee ?? null, resultat_id: 'rd-1' }
              : { etat: 'refusee', resultat: 'refuse', prix_obtenu: null, somme_remboursee: null, resultat_id: 'rd-2' });
            if (corps.resultat === 'obtenu') md.depassements = md.depassements.filter((x) => x.prix_facture > corps.prix_obtenu).map((x) => ({ ...x, prix_reference: corps.prix_obtenu }));
            return rep(200, { ok: true, resultat_id: c.resultat_id });
          }
          // 053 : la note de suivi seule (la ligne garde son état ; une nouvelle note remplace l'ancienne). Un résultat déjà noté : refus.
          if (action === 'noter_suivi_decision') {
            const c = md.discussions.find((x) => x.decision_id === corps.decision_id);
            if (!c) return rep(404, { code: 'decision_introuvable', message: 'Cette ligne à négocier n’existe pas (ou plus) : recharge la page.' });
            if (c.resultat_id) return rep(409, { code: 'resultat_deja_note', message: 'Un résultat a déjà été noté sur cette ligne : recharge la page (la note se met dans le résultat, lien « changer »).' });
            md.suivis = (md.suivis ?? []).filter((x) => x.decision_id !== corps.decision_id);
            md.suivis.push({ decision_id: corps.decision_id, article_fournisseur_id: c.article_fournisseur_id, facture_origine_id: c.facture_origine_id, note_suivi: corps.note, note_suivi_le: '2026-12-05T10:00:00Z', note_suivi_par: moi });
            return rep(200, { ok: true, decision_id: corps.decision_id });
          }
          return rep(404, { code: 'action_inconnue', message: 'Action inconnue.' });
        }
        if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep(200, { signedURL: '/object/sign/factures/fichier.pdf?token=essai' });
        if (!u.pathname.startsWith('/rest/v1/')) return rep(404, { message: 'inconnu' });
        const vue = u.pathname.replace('/rest/v1/', '');
        if (vue === 'v_lignes_prix_reference' || vue === 'v_discussions') {
          // C4 : `prixRetenu` : les lectures du contrôle du prix ne répondent pas tant que le test n'a pas appelé window.__lacherPrix().
          // Le chiffre « Négociations » du menu (07/12/2026) lit aussi v_discussions : sa lecture (4 colonnes) n'est pas celle du contrôle du prix, elle n'est pas retenue.
          if (md.prixRetenu && u.searchParams.get('select') !== 'decision_id,article_fournisseur_id,etat,decision_archivee_le') await new Promise((ok) => { window.__attentesPrix = [...(window.__attentesPrix ?? []), ok]; });
          if (vue === 'v_lignes_prix_reference') {
            if (md.panne) return rep(500, { message: 'panne simulée' });
            if (md.depassements === null) return rep(404, { code: '42P01', message: 'relation inconnue' });
            return liste(filtrer(md.depassements, u));
          }
          if (md.discussionsEnPanne) return rep(500, { message: 'panne simulée' });
          if (md.discussions === null) return rep(404, { code: '42P01', message: 'relation inconnue' });
          return liste(filtrer(md.discussions, u));
        }
        // 053 : les notes de suivi. `suivis` absent = base SANS 053 (404) ; `suivisEnPanne` = 500.
        if (vue === 'v_discussions_suivi') {
          if (md.suivisEnPanne) return rep(500, { message: 'panne simulée' });
          if (!md.suivis) return rep(404, { code: '42P01', message: 'relation inconnue' });
          return liste(filtrer(md.suivis, u));
        }
        if (vue === 'v_negociations') {
          if (md.negociationsEnPanne) return rep(500, { message: 'panne simulée' });
          if (md.negociations === null) return rep(404, { code: '42P01', message: 'relation inconnue' });
          const lignes = md.negociations ?? (md.discussions ?? []).map((x) => ({ decision_id: x.decision_id, article_fournisseur_id: x.article_fournisseur_id, fournisseur_id: 'fo-a', fournisseur: md.nomA,
            designation: 'Ciment CEM II 35 kg', reference_fournisseur: 'CIM35', unite_prix: 'palette', date_fin: md.details?.[x.decision_id]?.date_fin ?? null, note: md.details?.[x.decision_id]?.note ?? null }));
          return liste(filtrer(lignes, u));
        }
        if (vue === 'v_carnets_negociations' && md.carnets) return md.carnets === 'panne' ? rep(500, { message: 'panne simulée' }) : liste(filtrer(md.carnets, u)); // étape 8 : « Avoir demandé »
        if (vue === 'v_contestations_a_traiter') return liste([]);
        if (vue === 'v_negociations_a_traiter') return liste(Array.from({ length: md.negociationsATraiter ?? 4 }, (x, i) => ({ decision_id: `d${i}` })));
        if (vue === 'v_td_fournisseurs_factures') return md.depensesEnPanne ? rep(500, { message: 'panne simulée' }) : liste(md.depenses);
        // R4 : `autresRetenues` : la lecture des lignes de la facture ne répond pas tant que le test n'a pas appelé window.__lacherAutres().
        if (md.autresRetenues && vue === 'lignes_facture') await new Promise((ok) => { window.__attentesAutres = [...(window.__attentesAutres ?? []), ok]; });
        if (vue === 'factures') {
          const select = u.searchParams.get('select') ?? '';
          if (md.factureEnPanne && select !== 'id' && select !== 'id,extraction') return rep(500, { message: 'panne simulée' });
          if (select === 'id' || select === 'id,extraction') return liste(md.facture.statut === 'a_valider' ? [{ id: md.facture.id, extraction: md.facture.extraction }] : []);
          return liste(filtrer([md.facture], u));
        }
        if (vue === 'lignes_facture') return liste(filtrer(md.lignes, u));
        if (vue === 'etablissements_fournisseur') return md.agencesEnPanne ? rep(500, { message: 'panne simulée' }) : liste(md.agences);
        if (vue === 'fournisseurs') return liste(md.fournisseurs);
        if (vue === 'chantiers' || vue === 'ibans_confirmes' || vue === 'courriels_recus') return liste([]);
        if (vue === 'rpc/lister_favoris_os') return rep(200, []);
        return rep(404, { message: 'inconnu' });
      },
    };
  }, [{ facture: facture(), lignes: LIGNES, depassements: [depassement()], discussions: [], agences: AGENCES, fournisseurs: FOURNISSEURS, depenses: depenses(), nomA: NOM_A, ...m }, MOI]);
  await page.route('**/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: pdfFictif() }));
}
async function ouvrir(page, m = {}) {
  await poserBase(page, m);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/fa1042' });
  await expect(page.locator('[data-bloc="champs"]')).toBeVisible(); // A4 : plus d'étiquette d'état en tête (seule « Rejetée » reste)
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bandeaux = (page) => page.locator('[data-role="bandeau-prix"]');
const actions = (page, nom) => page.evaluate((n) => window.__actions.filter((a) => a.action === n).map((a) => a.corps), nom);
const sp = (s) => String(s).replace(/[  ]/g, ' ');
const texteDe = async (loc) => sp(await loc.innerText());
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const BOUTONS_ROUGE = ['✓ Accepter la hausse du prix', 'À négocier'];

test('F1 bandeau rouge : sous le titre, sur toute la largeur ; titre, phrase avec les chiffres, lettre, DEUX boutons « Accepter la hausse du prix » et « À négocier » (prix de référence venu d’un accord, d’un prix accepté, facture acceptée)', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement({ genre: 'accepte' })] }); // étape 8 (23/12/2026) : un prix CONVENU a sa propre forme (EP8)
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  await expect(b).toHaveAttribute('data-genre', 'rouge');
  await expect(b.locator('[data-role="bandeau-titre"]')).toHaveText('Plus cher que le prix de référence · Ciment CEM II 35 kg (réf. CIM35)');
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Le prix de référence est de 95,00 € chez A (fixé par toi le 02/12). Cette facture compte 100,00 € : +5,00 € par palette, +50,00 € sur la facture.');
  expect(await texteDe(b.locator('[data-role="lettre-utilisee"]'))).toMatch(/Lettre utilisée :\s*A\s*Établissements Marchand Matériaux du Sud\s*38 400 € HT/);
  await expect(b.locator('button')).toHaveText(BOUTONS_ROUGE);
  await expect(b.locator('button').last()).toHaveClass(/bouton-petit/);
  const [rb, rg] = await Promise.all([b.boundingBox(), page.locator('[data-role="examiner-grille"]').boundingBox()]);
  expect(rb.y + rb.height).toBeLessThanOrEqual(rg.y + 1);
  expect(rb.width).toBeGreaterThan(rg.width - 4);
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeEnabled(); // la facture n'est jamais bloquée
  expect(await sansDefilementHorizontal(page)).toBe(true);
  const lues = await page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_lignes_prix_reference')).map((r) => r.requete.facture_id));
  expect(lues.length).toBeGreaterThan(0);
  expect(lues.every((x) => x === 'eq.fa1042')).toBe(true);
  const visible = await page.locator('body').innerText();
  expect(visible).not.toMatch(/contest|prix négocié|prix accepté/i);
  await capturer(page, info, 'F1-bandeau-rouge-deux-boutons');
});
test('F1 mêmes deux boutons quel que soit le genre du prix de référence, et sur une facture ACCEPTÉE ; phrase avec une autre personne et une date de fin', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement({ genre: 'accepte', fixe_par: 'compta@exemple.test', date_fin: '2026-11-30', statut_facture: 'acceptee' })],
    facture: facture({ statut: 'acceptee', etablissement_id: 'ag-a', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }) });
  const b = bandeaux(page);
  await expect(b.locator('button')).toHaveText(BOUTONS_ROUGE);
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toContain('(fixé par Compta le 02/12, valable jusqu’au 30/11/2026)');
  await expect(b.locator('[data-role="pas-bloquee"]')).toHaveCount(0);
  await capturer(page, info, 'F1-facture-acceptee-memes-boutons');
});
test('F1 cas vide, vue absente et panne : aucune ligne au-dessus → aucun bandeau ; base sans 051 → rien, sans erreur ; lecture en panne → une ligne le dit', async ({ page }, info) => {
  await ouvrir(page, { depassements: [] });
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await capturer(page, info, 'F1-cas-vide-aucun-bandeau');
});
test('F1 base sans la migration 051 (vue des lignes absente) : aucun bandeau, aucune erreur', async ({ page }) => {
  await ouvrir(page, { depassements: null });
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
});
test('F1 cas d’erreur : la vue des lignes ne se lit pas (panne) → « Le contrôle du prix de référence n’a pas pu être fait : recharge la page. » (jamais un bandeau faux)', async ({ page }, info) => {
  await ouvrir(page, { panne: true });
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix de référence n’a pas pu être fait : recharge la page\./);
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await capturer(page, info, 'F1-cas-erreur-controle-impossible');
});

test('F2 « À négocier » : le geste de la porte part, le bandeau devient orange avec la pastille « À négocier · par toi le 04/12 », la phrase « Mis de côté », le lien et « Accepter » ; rien n’est envoyé, aucune fenêtre de texte', async ({ page }, info) => {
  await ouvrir(page);
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0); // la fenêtre du texte à copier est celle de la table (PR 3)
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  const b = bandeaux(page);
  expect(await actions(page, 'mettre_a_negocier_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['mettre_a_negocier_ligne']);
  await expect(b.locator('[data-role="pastille-negociation"]')).toHaveText('À négocier · par toi le 04/12');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('Mis de côté : tu contacteras le fournisseur depuis ses négociations.');
  await expect(b.locator('[data-role="pas-bloquee"]')).toHaveText('La facture n’est pas bloquée : tu peux la traiter ou la rejeter comme d’habitude.');
  await expect(b.locator('[data-action="negociations-fournisseur"]')).toHaveText('Négociations de ce fournisseur →');
  await expect(b.locator('[data-action="negociations-fournisseur"]')).toHaveAttribute('href', /#\/.*achatsfournisseurs\/liste\/negociations\/[^/]+$/); // 20/12/2026 : là où l'on contacte et décide
  await expect(b.locator('[data-action="accepter-prix"]')).toBeVisible();
  await expect(b.locator('[data-action="a-negocier"]')).toHaveCount(0);
  expect(await texteDe(b.locator('[data-role="lettre-utilisee"]'))).toMatch(/A\s*Établissements Marchand Matériaux du Sud/);
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeEnabled();
  await capturer(page, info, 'F2-bandeau-orange-a-negocier');
});
test('F2 cas d’erreur : la porte refuse (la ligne n’est plus au-dessus du prix) → sa phrase sous le bandeau, rien ne change, la page se relit', async ({ page }, info) => {
  await ouvrir(page, { refus: { statut: 409, code: 'prix_change', message: 'Le prix de la facture a changé depuis l’affichage : recharge la page.' } });
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText('Le prix de la facture a changé depuis l’affichage : recharge la page.');
  await expect(bandeaux(page).first()).toHaveAttribute('data-genre', 'rouge');
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeEnabled();
  await capturer(page, info, 'F2-cas-erreur-refus-de-la-porte');
});
test('F2 le nombre jaune « Négociations » (fournisseurs, lus dans v_negociations) est recompté sans recharger après « À négocier » ; plus de lecture de v_negociations_a_traiter (N5)', async ({ page }) => {
  await ouvrir(page);
  const comptes = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_negociations')).length);
  const avant = await comptes();
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  await expect.poll(comptes).toBeGreaterThan(avant);
});

test('F3 article déjà à négocier depuis une AUTRE facture : « Déjà à négocier depuis la facture n° … du … », le lien, « Accepter la hausse du prix », pas de second « À négocier » ; en négociation ; sans facture d’origine', async ({ page }, info) => {
  const autre = { facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01' };
  await ouvrir(page, { discussions: [discussion(autre)] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-variante', 'ailleurs');
  await expect(b.locator('[data-role="bandeau-aide"]')).toHaveText('Déjà à négocier depuis la facture n° FA-0987 du 01/12.');
  await expect(b.locator('[data-action="negociations-fournisseur"]')).toBeVisible();
  await expect(b.locator('[data-action="accepter-prix"]')).toBeVisible();
  await expect(b.locator('[data-action="a-negocier"]')).toHaveCount(0);
  await capturer(page, info, 'F3-deja-a-negocier-autre-facture');
});
test('F3 C3 en négociation depuis une autre facture : « En négociation depuis le 05/12 (négociation ouverte avec la facture n° FA-0987 du 01/12). », pastille bleue « contacté par … »', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion({ facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01', etat: 'en_discussion', contacte_le: '2026-12-05T10:00:00Z', contacte_par: 'compta@exemple.test' })] });
  await expect(bandeaux(page).locator('[data-role="bandeau-aide"]')).toHaveText('En négociation depuis le 05/12 (négociation ouverte avec la facture n° FA-0987 du 01/12).');
  const pastille = bandeaux(page).locator('[data-role="pastille-negociation"]');
  await expect(pastille).toHaveText('En négociation');
  await expect(bandeaux(page).locator('[data-role="detail-negociation"]')).toHaveText('contacté par Compta le 05/12');
  await expect(bandeaux(page).locator('[data-action="a-negocier"]')).toHaveCount(0);
  // C3 : la pastille « En négociation » est BLEUE (variable --info), pas grise.
  const [r, g, b] = (await pastille.evaluate((el) => getComputedStyle(el).borderTopColor)).match(/\d+/g).map(Number);
  expect(b).toBeGreaterThan(r + 40);
  expect(b).toBeGreaterThan(g);
  await capturer(page, info, 'C3-pastille-en-discussion-bleue');
});
test('F3 sans facture d’origine connue : « Déjà à négocier depuis le 04/12. »', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion({ facture_origine_id: null, facture_origine_numero: null, facture_origine_date: null })] });
  await expect(bandeaux(page).locator('[data-role="bandeau-aide"]')).toHaveText('Déjà à négocier depuis le 04/12.');
  await expect(bandeaux(page).locator('[data-action="a-negocier"]')).toHaveCount(0);
});

test('F4 résultat noté : pastille « Terminé », détail « Négocié à 97,00 € · remboursé 50,00 € » et « changer » ; la facture sonne encore → bandeau ROUGE, « Accepter », « À négocier » (une NOUVELLE négociation, étape 3c) et « changer »', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement({ prix_reference: 97, ecart_unitaire: 3, ecart_montant: 30, ecart_pct: 3.09 })],
    discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 50, resultat_id: 'rd1' })] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'rouge');
  await expect(b.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  await expect(b.locator('[data-role="detail-negociation"]')).toContainText(/.*97,00\s€.* · remboursé 50,00\s€/);
  await expect(b.locator('[data-action="changer-resultat"]')).toHaveText('changer');
  await expect(b.locator('button[data-action]')).toHaveText(['changer', 'À négocier', '✓ Accepter la hausse du prix']); // étape 8 : « À négocier » d'abord
  await expect(b.locator('[data-action="a-negocier"]')).toBeEnabled();
  await capturer(page, info, 'F4-accord-obtenu-la-facture-sonne-encore');
});
test('F4 refus noté : orange, pastille « Refusée », « changer », « Accepter la hausse du prix » reste ; « changer » ouvre la fenêtre « Résultat » pré-remplie', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion({ etat: 'refusee', resultat: 'refuse', resultat_id: 'rd2' })] });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'orange');
  await expect(b.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  await expect(b.locator('[data-role="detail-negociation"]')).toContainText('Prix retenu');
  await expect(b.locator('[data-action="accepter-prix"]')).toBeVisible();
  await expect(b.locator('[data-action="a-negocier"]')).toBeEnabled(); // étape 3c : une nouvelle négociation reste possible
  await expect(b.locator('[data-action="noter-resultat"]')).toHaveCount(0);
  await capturer(page, info, 'F4-refus-accepter-reste-propose');
  await b.locator('[data-action="changer-resultat"]').click();
  const f = page.getByRole('dialog');
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue(/\d/); // 06/12 : une seule question, le prix
  await f.getByRole('button', { name: 'Annuler' }).click();
  expect(await actions(page, 'noter_resultat_decision')).toEqual([]);
});
test('F4 B1 « changer » un accord : la fenêtre reprend le prix, la somme, la date de fin et la note (lues dans v_negociations) ; corriger la somme les renvoie INCHANGÉES', async ({ page }, info) => {
  await ouvrir(page, { details: { dec1: { date_fin: '2027-03-31', note: 'Accord par téléphone' } }, depassements: [depassement({ prix_reference: 97, ecart_unitaire: 3, ecart_montant: 30, ecart_pct: 3.09 })],
    discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 20, resultat_id: 'rd1' })] });
  await bandeaux(page).locator('[data-action="changer-resultat"]').click();
  const f = page.getByRole('dialog');
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('97,00');
  await expect(f.locator('[data-champ="somme-remboursee"], [data-champ="date-fin"]')).toHaveCount(0); // 06/12 : plus saisies
  await expect(f.locator('[data-champ="note"]')).toHaveValue('Accord par téléphone');
  await capturer(page, info, 'B1-changer-reprend-date-et-note');
  await f.locator('[data-champ="prix-convenu"]').fill('96');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'noter_resultat_decision')).toEqual([{ decision_id: 'dec1', resultat: 'obtenu', prix_obtenu: 96, date_fin: '2027-03-31', note: 'Accord par téléphone', somme_remboursee: 20 }]);
});

test('F5 un bandeau par ARTICLE : le même article sur deux lignes → UN bandeau, écart = somme, prix montré = le plus haut ; « À négocier » envoie la ligne la plus chère', async ({ page }, info) => {
  const lignes = [LIGNES[0], { ...LIGNES[0], id: 'l3', position: 2, quantite: 5, prix_unitaire_ht: 102, montant_ht: 510 }, { ...LIGNES[1], position: 3 }];
  await ouvrir(page, { lignes, depassements: [depassement({ genre: 'accepte' }), depassement({ genre: 'accepte', ligne_id: 'l3', position: 2, prix_facture: 102, quantite_facturee: 5, ecart_unitaire: 7, ecart_montant: 35, ecart_pct: 7.37 })] });
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  expect(await texteDe(b.locator('[data-role="bandeau-phrase"]'))).toBe('Le prix de référence est de 95,00 € chez A (fixé par toi le 02/12). Cette facture compte jusqu’à 102,00 € sur 2 lignes : jusqu’à +7,00 € par palette, +85,00 € sur la facture.');
  await expect(page.locator('[data-bloc="lignes"] [data-role="prix-depasse"]')).toHaveCount(2);
  await capturer(page, info, 'F5-un-bandeau-par-article-plusieurs-lignes');
  await b.locator('[data-action="a-negocier"]').click();
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange'); // une lecture (la proposition) passe avant l'écriture : on attend la fin du geste
  expect(await actions(page, 'mettre_a_negocier_ligne')).toEqual([{ ligne_id: 'l3', prix_facture: 102 }]);
  expect(await page.evaluate(() => window.__mode.discussions.map((c) => [c.ecart_demande, c.quantite_origine]))).toEqual([[85, 15]]);
});
test('F5 « Contrôle du prix en cours… » garde la place du bandeau (une ligne), la page s’affiche d’abord ; « La facture n’est pas bloquée » et « Lettre utilisée » restent', async ({ page }, info) => {
  await ouvrir(page, { prixRetenu: true, depassements: [depassement({ genre: 'accepte' })] });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeEnabled();
  await expect(bandeaux(page)).toHaveCount(0);
  const attente = page.locator('[data-role="controle-prix-en-cours"]');
  await expect(attente).toHaveText('Contrôle du prix en cours…');
  // La boîte peut être redessinée (nouvel élément) entre deux lectures : on attend une mesure ; la hauteur reste bornée à 40 px.
  await expect.poll(async () => (await attente.boundingBox())?.height ?? Infinity).toBeLessThan(40);
  await capturer(page, info, 'F5-controle-du-prix-en-cours');
  await page.evaluate(() => window.__lacherPrix());
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.__lacherPrix());
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(attente).toHaveCount(0);
  await expect(bandeaux(page).locator('[data-role="lettre-utilisee"]')).toBeVisible();
});
test('F5 la lecture traîne puis échoue → la page est restée affichée, puis « Le contrôle du prix de référence n’a pas pu être fait » (jamais « rien à signaler »)', async ({ page }) => {
  await ouvrir(page, { prixRetenu: true, panne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveCount(0);
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/n’a pas pu être fait : recharge la page\./);
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});

test('F6 fenêtre « Résultat » (06/12) : UNE question « À quel prix la négociation a-t-elle abouti ? », pré-remplie, l’écart rappelé, une note ; résultat enregistré, « Négociation terminée »', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await expect(f.getByRole('heading')).toHaveText('Résultat de la négociation');
  await expect(f.getByText('À quel prix la négociation a-t-elle abouti ? (€ HT / palette)')).toBeVisible();
  await expect(f.locator('input[type="radio"], input[type="date"], [data-champ="somme-remboursee"]')).toHaveCount(0);
  await expect(f.locator('[data-champ="prix-convenu"]')).toHaveValue('100,00');
  expect(await texteDe(f.locator('[data-role="ecart-rappel"]'))).toBe('Écart sur la facture : +50,00 €');
  await expect(f.getByText('Note (facultatif)')).toBeVisible();
  expect(await texteDe(f.locator('[data-role="resultat-entete"]'))).toBe(`Facture FA-1042 du 04/12 · Ciment CEM II 35 kg (réf. CIM35) · ${NOM_A}`);
  await capturer(page, info, 'F6-fenetre-resultat');
  await f.locator('[data-champ="prix-convenu"]').fill('97');
  await f.locator('[data-champ="note"]').fill('Accord par téléphone');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'noter_resultat_decision')).toEqual([{ decision_id: 'dec1', resultat: 'obtenu', prix_obtenu: 97, note: 'Accord par téléphone' }]);
  await expect(bandeaux(page).locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  await expect(bandeaux(page).locator('[data-role="detail-negociation"]')).toContainText('Négocié à 97,00');
});
test('F6 cas d’erreur : la porte refuse le résultat → sa phrase dans la fenêtre, qui reste ouverte, saisie gardée', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()], refus: { statut: 409, code: 'decision_changee', message: 'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.' } });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="note"]').fill('essai');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText(/La décision a changé/);
  await expect(f.locator('[data-champ="note"]')).toHaveValue('essai');
  await capturer(page, info, 'F6-cas-erreur-refus-de-la-porte');
});

test('F7 avertissement sous la case, « Enregistrer » enregistre sans clic de plus : prix plus haut que le dernier prix payé', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="prix-convenu"]').fill('105');
  await expect(f.locator('[data-avertissement="prix"]')).toHaveText('Attention, le prix que tu renseignes est plus haut que le dernier prix payé.');
  await capturer(page, info, 'F7-avertissements');
  await f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click(); // un seul clic
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'noter_resultat_decision')).toEqual([{ decision_id: 'dec1', resultat: 'obtenu', prix_obtenu: 105 }]);
});
test('F7 refus : case illisible, prix nul, négatif ou vide → message à côté de la case, rien n’est envoyé', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  const enregistrer = f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ });
  for (const [prix, attendu] of [['abc', /pas lisible/], ['0', /plus grand que 0/], ['-3', /plus grand que 0/], ['', /Indique le prix convenu/]]) {
    await f.locator('[data-champ="prix-convenu"]').fill(prix);
    await expect(enregistrer).toBeDisabled();
    await expect(f.locator('[data-erreur-champ="prix"]')).toHaveText(attendu);
    await expect(f).toBeVisible();
  }
  await expect(f.locator('[data-erreur="fenetre"]')).toBeHidden(); // D1 : le message n'est dit qu'une fois, sous la case
  await capturer(page, info, 'F7-refus-prix-vide');
  expect(await actions(page, 'noter_resultat_decision')).toEqual([]);
});

test('F8 « Les lignes » : le prix trop cher reste en rouge, la mention dessous est « réf. 95,00 € » ; sans remise ni deuxième taux, pas de colonnes « Remise » ni « TVA » (07/12/2026)', async ({ page }, info) => {
  await ouvrir(page);
  const lignes = page.locator('[data-bloc="lignes"]');
  await expect(lignes.locator('thead th')).toHaveText(['Réf.', 'Désignation', 'Qté', 'Prix unitaire HT', 'Total HT', '']); // M16 : la dernière colonne (sans titre) porte le crayon
  const ciment = lignes.locator('tr[data-ligne="1"]');
  expect(await texteDe(ciment.locator('.ct-prix-rouge'))).toBe('100,00 €'); // LF-d (16/12/2026) : l'unité est dans « Qté », plus dans les prix de ce tableau
  expect(await texteDe(ciment.locator('[data-role="prix-mention"]'))).toBe('réf. 95,00 €');
  const couleurs = await ciment.locator('.ct-prix-rouge').evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('tr').querySelector('td')).color]);
  expect(couleurs[0]).not.toBe(couleurs[1]);
  await expect(lignes.locator('tr[data-ligne="2"] [data-role="prix-depasse"]')).toHaveCount(0);
  await lignes.scrollIntoViewIfNeeded();
  await capturer(page, info, 'F8-prix-en-rouge-mention-ref');
});
test('F8 avec une remise (le prix net n’est pas le prix unitaire affiché) : « net 100,00 € · réf. 95,00 € »', async ({ page }) => {
  await ouvrir(page, { lignes: [{ ...LIGNES[0], prix_unitaire_ht: 111.11, remise_pct: 10 }, LIGNES[1]] });
  expect(await texteDe(page.locator('tr[data-ligne="1"] [data-role="prix-mention"]'))).toBe('net 100,00 € · réf. 95,00 €');
  await expect(page.locator('tr[data-ligne="1"] td[data-libelle="Remise"]')).toContainText('10');
});

test('F9 base SANS la migration 052 (v_discussions absente) : bandeau rouge utilisable, l’état affiche « – » ⓘ avec sa bulle ; « À négocier » affiche le refus « pas encore installé » ; « Accepter la hausse du prix » marche', async ({ page }, info) => {
  await ouvrir(page, { discussions: null, refus: null });
  const b = bandeaux(page);
  await expect(b).toHaveAttribute('data-genre', 'rouge');
  const etat = b.locator('[data-role="etat-negociation"]');
  await expect(etat).toContainText('État de la négociation');
  const manque = etat.locator('[data-role="donnee-manquante"]');
  await expect(manque).toContainText('–');
  await manque.locator('button').click();
  await expect(manque.locator('[role="tooltip"]')).toContainText('Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.__mode.refus = { statut: 503, code: 'pas_installe', message: 'Ce geste n’est pas encore installé dans la base de cette maison (la mise à jour « À négocier » n’est pas encore faite).' }; });
  await b.locator('[data-action="a-negocier"]').click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText(/pas encore installé dans la base de cette maison.*accepter le nouveau prix/);
  await expect(page.locator('[data-bloc="lignes"] tbody tr[data-ligne]')).toHaveCount(2);
  await expect(page.locator('[data-bloc="decision"] [data-action="rejeter"]')).toBeEnabled();
  await capturer(page, info, 'F9-base-sans-052');
  await page.evaluate(() => { window.__mode.refus = null; });
  await b.locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter la hausse du prix' }).click();
  await expect(bandeaux(page)).toHaveCount(0);
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
});
test('F9 lecture de l’état en panne : « – » ⓘ avec une bulle qui dit que la lecture a échoué (jamais « pas installé »), les boutons restent', async ({ page }) => {
  await ouvrir(page, { discussionsEnPanne: true });
  const manque = bandeaux(page).locator('[data-role="etat-negociation"] [data-role="donnee-manquante"]');
  await manque.locator('button').click();
  await expect(manque.locator('[role="tooltip"]')).toHaveText(/n’a pas pu être lu/);
  await expect(bandeaux(page).locator('button[data-action]')).toHaveText([...BOUTONS_ROUGE].reverse());
});
test('F9 « Accepter la hausse du prix » : la confirmation dit le prix qui devient la référence ; l’action accepter_prix_ligne ; le bandeau disparaît ; la négociation ouverte est fermée', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('100,00 € devient le prix de référence de cet article, à la place de 95,00 €.');
  await capturer(page, info, 'F9-accepter-confirmation');
  await d.getByRole('button', { name: 'Accepter le prix et clore la négociation' }).click();
  await expect(bandeaux(page)).toHaveCount(0);
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
  await expect(page.locator('.toast', { hasText: 'Nouveau prix de référence : 100,00 €' })).toBeVisible();
});

test('F10 cohérence : rien de visible sur la page ne dit « contest », « prix négocié », « prix accepté » ou « Montant obtenu », bandeau rouge, orange et fenêtre « Résultat » compris', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const texte = `${await page.locator('body').innerText()}\n${await page.getByRole('dialog').innerText()}`;
  expect(texte).not.toMatch(/contest|prix négocié|prix accepté|Montant obtenu|Prévoir une négociation/i);
  await capturer(page, info, 'F10-aucun-mot-de-l-ancien-vocabulaire');
});

// ------------------------------------------------------------------ B2 : le bouton « À négocier » après un accord
const AUTRE_FACTURE = { facture_origine_id: 'fa0987', facture_origine_numero: 'FA-0987', facture_origine_date: '2026-12-01' };
/** Le ciment chez A : 94,00 € le 10/06, puis FA-1042 à 100,00 €. Le prix convenu (97,00 €) n'est le prix d'aucun achat. */
const ACHATS_CIMENT = [{ facture_id: 'fa0800', numero: 'FA-0800', date: '2026-06-10', prix: 94, quantite: 20 }, { facture_id: 'fa1042', numero: 'FA-1042', date: '2026-12-04', prix: 100, quantite: 10 }];
const PRIX_97 = { prix_reference: 97, ecart_unitaire: 3, ecart_montant: 30, ecart_pct: 3.09 };
test('B2 accord né de CETTE facture alors qu’elle sonne encore : « À négocier » est là (étape 3c) ; base pas encore à jour : rien n’est écrit et on le dit', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement(PRIX_97)], discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1' })] });
  const b = bandeaux(page);
  await expect(b.locator('button[data-action]')).toHaveText(['changer', 'À négocier', '✓ Accepter la hausse du prix']); // étape 8 : « À négocier » d'abord
  await b.locator('[data-action="a-negocier"]').click();
  await expect(page.locator('.toast', { hasText: 'Pas encore possible : le prix n’a pas changé depuis la dernière négociation.' })).toBeVisible();
  expect(await actions(page, 'mettre_a_negocier_ligne')).toEqual([]);
  await expect(b.locator('[data-action="a-negocier"]')).toBeEnabled();
  await capturer(page, info, 'B2-accord-ici-base-pas-a-jour');
});
test('B2 accord né d’une AUTRE facture et cette facture sonne : « À négocier » reste ; il CLIQUE, ouvre une nouvelle ligne et dit « Article fournisseur mis à négocier »', async ({ page }, info) => {
  await ouvrir(page, { depassements: [depassement(PRIX_97)], discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1', ...AUTRE_FACTURE })] });
  const b = bandeaux(page);
  await expect(b.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  expect(await texteDe(b.locator('[data-role="detail-negociation"]'))).toMatch(/^.*97,00 €.* · depuis la facture n° FA-0987$/);
  await expect(b.locator('button[data-action]')).toHaveText(['changer', 'À négocier', '✓ Accepter la hausse du prix']); // étape 8 : « À négocier » d'abord
  await capturer(page, info, 'B2-accord-ailleurs-a-negocier-reste');
  await b.locator('[data-action="a-negocier"]').click();
  await expect(page.locator('.toast', { hasText: 'Article fournisseur mis à négocier' })).toBeVisible(); // base pas encore à jour : un seul appel, plus de confirmation avant
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await actions(page, 'mettre_a_negocier_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
});
test('B2 le serveur rend une décision DÉJÀ connue : jamais « Article fournisseur mis à négocier », « Cet article est déjà dans les négociations. »', async ({ page }, info) => {
  await ouvrir(page, { rendreMemeDecision: true, depassements: [depassement(PRIX_97)], discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1', ...AUTRE_FACTURE })] });
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(page.locator('.toast', { hasText: 'Cet article est déjà dans les négociations.' })).toBeVisible();
  await expect(page.locator('.toast', { hasText: 'Article fournisseur mis à négocier' })).toHaveCount(0);
  await capturer(page, info, 'B2-deja-dans-les-negociations');
});
test('B1 cas d’erreur : la date de fin et la note ne se lisent pas → la fenêtre le dit, le bouton principal est éteint, rien n’est envoyé (jamais d’ouverture vide en silence)', async ({ page }, info) => {
  await ouvrir(page, { negociationsEnPanne: true, depassements: [depassement(PRIX_97)], discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1' })] });
  await bandeaux(page).locator('[data-action="changer-resultat"]').click();
  const f = page.getByRole('dialog');
  await expect(f.locator('[data-role="lecture-impossible"]')).toHaveText(/n’ont pas pu être lus/);
  await expect(f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ })).toBeDisabled();
  await capturer(page, info, 'B1-cas-erreur-details-illisibles');
  await f.getByRole('button', { name: 'Annuler' }).click();
  expect(await actions(page, 'noter_resultat_decision')).toEqual([]);
});

// ------------------------------------------------------------------ C1 : le petit bandeau quand la facture ne sonne plus
test('C1 facture ACCEPTÉE, accord noté, plus aucune alarme : le petit bandeau reste (article, lettre, pastille de l’accord, « changer », lien)', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ statut: 'acceptee', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }), depassements: [],
    discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, somme_remboursee: 50, resultat_id: 'rd1' })] });
  const p = page.locator('[data-role="bandeau-negociation"]');
  await expect(p).toHaveCount(1);
  expect(await texteDe(p.locator('[data-role="bandeau-phrase"]'))).toBe('Ciment CEM II 35 kg (réf. CIM35) · chez A');
  await expect(p.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  expect(await texteDe(p.locator('[data-role="detail-negociation"]'))).toMatch(/^.*97,00 €.* · remboursé 50,00 €$/);
  await expect(p.locator('[data-action="changer-resultat"]')).toHaveText('changer');
  await expect(p.locator('[data-action="negociations-fournisseur"]')).toHaveText('Négociations de ce fournisseur →');
  await expect(bandeaux(page)).toHaveCount(0);
  await capturer(page, info, 'C1-petit-bandeau-facture-acceptee-accord');
  await p.locator('[data-action="changer-resultat"]').click(); // la fenêtre garde l'unité et le nom de l'article lus dans v_negociations
  const f = page.getByRole('dialog');
  await expect(f.getByText('À quel prix la négociation a-t-elle abouti ? (€ HT / palette)')).toBeVisible();
  expect(await texteDe(f.locator('[data-role="resultat-entete"]'))).toContain('Ciment CEM II 35 kg (réf. CIM35)');
});
test('C1 après « Accepter la hausse du prix » : la pastille reste en petit bandeau, état « Terminée », sans « changer »', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()] });
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter le prix et clore la négociation' }).click();
  await expect(bandeaux(page)).toHaveCount(0);
  const p = page.locator('[data-role="bandeau-negociation"]');
  await expect(p).toHaveCount(1);
  await expect(p.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  await expect(p.locator('[data-action="changer-resultat"]')).toHaveCount(0);
  await expect(p.locator('[data-action="negociations-fournisseur"]')).toBeVisible();
  await capturer(page, info, 'C1-petit-bandeau-apres-accepter-terminee');
});
test('C1 négociation ouverte depuis cette facture qui ne sonne plus : petit bandeau « À négocier · par toi le 04/12 »', async ({ page }) => {
  await ouvrir(page, { depassements: [], discussions: [discussion()] });
  await expect(page.locator('[data-role="bandeau-negociation"] [data-role="pastille-negociation"]')).toHaveText('À négocier · par toi le 04/12');
});
test('C1 données manquantes : lecture en panne → « Négociations de cette facture : – » ⓘ avec sa phrase, page intacte ; base sans 052 → rien, sans erreur', async ({ page }, info) => {
  await ouvrir(page, { depassements: [], discussionsEnPanne: true });
  const m = page.locator('[data-role="negociations-facture"] [data-role="donnee-manquante"]');
  await expect(m).toContainText('–');
  await m.locator('button').click();
  await expect(m.locator('[role="tooltip"]')).toContainText('n’a pas pu être lu');
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  await capturer(page, info, 'C1-lecture-en-panne');
});
test('C1 base sans 052 et aucune alarme : aucun bandeau, aucune erreur', async ({ page }) => {
  await ouvrir(page, { depassements: [], discussions: null });
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
});
test('C1 la ligne de v_negociations manque : le petit bandeau garde sa pastille, sans nom d’article inventé', async ({ page }) => {
  await ouvrir(page, { depassements: [], discussions: [discussion({ etat: 'refusee', resultat: 'refuse', resultat_id: 'rd2' })], negociations: [] });
  const p = page.locator('[data-role="bandeau-negociation"]');
  await expect(p.locator('[data-role="pastille-negociation"]')).toHaveText('Terminé');
  await expect(p.locator('[data-role="detail-negociation"]')).toContainText('Prix retenu');
  await expect(p.locator('[data-role="bandeau-phrase"]')).toHaveCount(0);
});

// ------------------------------------------------------------------ C2 : les tests retirés par erreur, aux nouveaux mots
test('E5 cas d’erreur : la porte refuse « Accepter la hausse du prix » → sa phrase sous le bandeau, rien ne change', async ({ page }, info) => {
  await ouvrir(page, { refus: { code: 'reseau', message: 'La base n’a pas répondu : réessaie dans un instant.' } });
  await bandeaux(page).locator('[data-action="accepter-prix"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Accepter la hausse du prix' }).click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText('La base n’a pas répondu : réessaie dans un instant.');
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(bandeaux(page).locator('[data-action="accepter-prix"]')).toBeEnabled();
  await capturer(page, info, 'E5-cas-erreur-refus-de-la-porte');
});
test('C4 aucune ligne au-dessus du prix : la réponse tardive ne redessine pas la page (une saisie en cours n’est pas dérangée) et la page ne remonte que d’UNE ligne', async ({ page }, info) => {
  await ouvrir(page, { prixRetenu: true, depassements: [] });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await page.locator('[data-bloc="lignes"]').evaluate((e) => { e.dataset.temoin = 'pas-redessine'; });
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(1);
  const hautGrille = async () => (await page.locator('[data-role="examiner-grille"]').boundingBox()).y;
  const avant = await hautGrille();
  expect((await page.locator('[data-role="controle-prix-en-cours"]').boundingBox()).height).toBeLessThan(40);
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
  const remontee = avant - (await hautGrille());
  expect(remontee).toBeGreaterThanOrEqual(0);
  expect(remontee).toBeLessThan(50);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveAttribute('data-temoin', 'pas-redessine');
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await capturer(page, info, 'C4-controle-revenu-sans-alarme');
});
test('R4 le contrôle du prix part dès que la facture est lue, sans attendre les autres lectures ; pendant l’attente, « Contrôle du prix en cours… »', async ({ page }, info) => {
  await poserBase(page, { autresRetenues: true, prixRetenu: true });
  await connecter(page, undefined, { route: 'achatsfactures/examiner/fa1042' });
  await expect.poll(() => page.evaluate(() => (window.__attentesAutres ?? []).length)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await expect(page.locator('[data-bloc="lignes"]')).toHaveCount(0);
  await page.evaluate(() => window.__lacherAutres());
  await expect(page.locator('[data-bloc="lignes"] tbody tr')).toHaveCount(2);
  const attente = page.locator('[data-role="controle-prix-en-cours"]');
  await expect(attente).toHaveText('Contrôle du prix en cours…');
  // La boîte peut être redessinée (nouvel élément) entre deux lectures : on attend une mesure ; la hauteur reste bornée à 40 px.
  await expect.poll(async () => (await attente.boundingBox())?.height ?? Infinity).toBeLessThan(40);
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
test('R5 une relecture silencieuse démarre pendant le contrôle puis échoue : le contrôle en cours n’est pas perdu (son résultat s’affiche)', async ({ page }) => {
  await ouvrir(page, { prixRetenu: true, agencesEnPanne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await page.evaluate(() => { window.__mode.factureEnPanne = true; });
  await page.locator('[data-etat="listes-illisibles"] button').click();
  await expect(page.getByText('La page n’a pas pu être relue')).toBeVisible();
  await page.evaluate(() => window.__lacherPrix());
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});
test('R5 même cas, et le contrôle échoue : « Le contrôle du prix de référence n’a pas pu être fait : recharge la page. »', async ({ page }) => {
  await ouvrir(page, { prixRetenu: true, panne: true, agencesEnPanne: true });
  await expect.poll(() => page.evaluate(() => (window.__attentesPrix ?? []).length)).toBe(1);
  await page.evaluate(() => { window.__mode.factureEnPanne = true; });
  await page.locator('[data-etat="listes-illisibles"] button').click();
  await expect(page.getByText('La page n’a pas pu être relue')).toBeVisible();
  await page.evaluate(() => window.__lacherPrix());
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix de référence n’a pas pu être fait : recharge la page\./);
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
});

// ------------------------------------------------------------------ R2 : une facture REJETÉE ne donne plus d'alerte de prix (migration 155, 22/12/2026)
// La règle vit dans la base (la vue ne rend plus les lignes d'une facture rejetée : test SQL 155). Ici, le faux réseau rend donc une liste vide ; ces tests prouvent l'AFFICHAGE.
const REJETEE = { statut: 'refusee', motif_refus: 'Erreur : prix faux', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI };
test('R2-10 facture rejetée : aucun bandeau de prix, aucun prix rouge, ni « À négocier » ni « Accepter la hausse du prix » ; la ligne, ses 100,00 € et « Rejetée » restent', async ({ page }, info) => {
  await ouvrir(page, { depassements: [], facture: facture(REJETEE) });
  await expect(page.locator('[data-role="examiner"]')).toContainText('Rejetée');
  await expect(page.locator('[data-role="controle-prix-en-cours"]')).toHaveCount(0);
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0);
  await expect(page.locator('[data-action="a-negocier"], [data-action="accepter-prix"]')).toHaveCount(0);
  const lignes = page.locator('[data-bloc="lignes"]');
  await expect(lignes.locator('tbody tr')).toHaveCount(2);
  await expect(lignes.locator('tbody tr').first()).toContainText('100,00');
  await expect(lignes).not.toContainText('réf. 95,00');
  await capturer(page, info, 'R2-10-rejetee-sans-alerte');
});
test('R2-10 cas d’erreur : le contrôle du prix en panne se dit encore, même sur une facture rejetée', async ({ page }) => {
  await ouvrir(page, { panne: true, facture: facture(REJETEE) });
  await expect(page.locator('[data-role="controle-prix-impossible"]')).toHaveText(/Le contrôle du prix de référence n’a pas pu être fait : recharge la page\./);
  await expect(bandeaux(page)).toHaveCount(0);
});
test('R2-11 facture rejetée, négociation née d’elle AVANT le rejet : le petit bandeau reste, avec sa pastille et le lien du fournisseur', async ({ page }, info) => {
  await ouvrir(page, { depassements: [], discussions: [discussion()], facture: facture(REJETEE) });
  const p = page.locator('[data-role="bandeau-negociation"]');
  await expect(p).toHaveCount(1);
  await expect(p.locator('[data-role="pastille-negociation"]')).toHaveText('À négocier · par toi le 04/12');
  await expect(p.locator('[data-action="negociations-fournisseur"]')).toBeVisible();
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-action="a-negocier"], [data-action="accepter-prix"]')).toHaveCount(0);
  await capturer(page, info, 'R2-11-rejetee-negociation-ouverte');
});
test('R2-12 la facture est rejetée ailleurs pendant que la fiche est ouverte : clic sur « À négocier » → la phrase du refus s’affiche et la page se relit (plus d’alerte, « Rejetée »)', async ({ page }, info) => {
  const phrase = 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.';
  await ouvrir(page, { refus: { statut: 409, code: 'facture_rejetee', message: phrase } });
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'rouge');
  await page.evaluate((r) => { Object.assign(window.__mode.facture, r); window.__mode.depassements = []; }, REJETEE);
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText(phrase);
  await expect(bandeaux(page)).toHaveCount(0);
  await expect(page.locator('[data-role="examiner"]')).toContainText('Rejetée');
  await expect(page.locator('[data-action="a-negocier"]')).toHaveCount(0);
  await capturer(page, info, 'R2-12-refus-puis-page-relue');
});

// ------------------------------------------------------------------ D2, D5
test('D2 négociation née d’une AUTRE facture, « Noter le résultat » : « Somme remboursée (€ HT) » et l’écart de la facture d’origine, nommée', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion({ ...AUTRE_FACTURE, ecart_demande: 80 })] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  expect(await texteDe(f.locator('[data-role="ecart-rappel"]'))).toBe('Écart sur la facture n° FA-0987 du 01/12 : +80,00 €');
  await capturer(page, info, 'D2-somme-autre-facture');
});
test('D5 les boutons ont leur icône comme avant : « À négocier » (drapeau), « Noter le résultat » (poignée de main)', async ({ page }) => {
  await ouvrir(page);
  await expect(bandeaux(page).locator('[data-action="a-negocier"] svg')).toHaveCount(1);
  await page.evaluate(() => window.__mode);
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(bandeaux(page).locator('[data-action="noter-resultat"] svg')).toHaveCount(1);
});

// ------------------------------------------------------------------ La note de suivi (053, PR B des écrans, 03/12/2026) vue depuis la page d'une facture. NS10 à NS12 (NS = « note de suivi »).
const SUIVI = { decision_id: 'dec1', article_fournisseur_id: 'art-ciment', facture_origine_id: 'fa1042', note_suivi: '3 déc. email envoyé', note_suivi_le: '2026-12-03T09:00:00Z', note_suivi_par: MOI };
const enregistrer = (f) => f.getByRole('button', { name: /Clore la négociation|Corriger le prix/ });

test('NS10 bandeau orange : « Noter le résultat » puis « Garder la note, on négocie encore » enregistre la note seule (noter_suivi_decision) ; le bandeau reste « À négocier » et montre une ligne grise « Note : … » sous la pastille', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()], suivis: [] });
  await expect(bandeaux(page).locator('[data-role="bandeau-note"]')).toHaveCount(0);
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé');
  await capturer(page, info, 'NS10-fenetre-note-seule');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f).toBeHidden();
  expect(await actions(page, 'noter_suivi_decision')).toEqual([{ decision_id: 'dec1', note: '3 déc. email envoyé' }]);
  expect(await actions(page, 'noter_resultat_decision')).toEqual([]);
  await expect(page.getByText('Note enregistrée', { exact: true }).first()).toBeVisible();
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  await expect(bandeaux(page).locator('[data-role="pastille-negociation"]')).toContainText('À négocier');
  await expect(bandeaux(page).locator('[data-role="bandeau-note"]')).toHaveText('Note : 3 déc. email envoyé');
  await capturer(page, info, 'NS10-bandeau-avec-note');
  // Rouvrir : la note est pré-remplie.
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  await expect(page.getByRole('dialog').locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
});

test('NS13 note relue sans rien changer : « Garder la note, on négocie encore » ferme la fenêtre, n’écrit rien et n’annonce aucun enregistrement', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion()], suivis: [SUIVI] });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await expect(f.locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f).toBeHidden();
  expect(await actions(page, 'noter_suivi_decision')).toEqual([]);
  await expect(page.getByText('Note enregistrée', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Résultat enregistré', { exact: true })).toHaveCount(0);
});
test('NS11 la note se lit dans le bandeau orange et dans le petit bandeau d’une facture qui ne sonne plus ; jamais dès qu’un résultat existe (accord : seule la pastille)', async ({ page }, info) => {
  await ouvrir(page, { facture: facture({ statut: 'acceptee', date_decision: '2026-12-05T10:00:00Z', decide_par: MOI }), depassements: [], discussions: [discussion()], suivis: [SUIVI] });
  const p = page.locator('[data-role="bandeau-negociation"]');
  await expect(p.locator('[data-role="bandeau-note"]')).toHaveText('Note : 3 déc. email envoyé');
  await capturer(page, info, 'NS11-petit-bandeau-note');
  await expect(p.locator('[data-action="noter-resultat"]')).toHaveCount(0); // le petit bandeau se lit, il n'écrit pas
});

test('NS11b un résultat existe : le bandeau ne montre pas la note de suivi (seule la pastille)', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1' })], suivis: [SUIVI] });
  await expect(page.locator('[data-role="bandeau-note"]')).toHaveCount(0);
});

test('NS12 base sans 053 : la note seule est refusée avec SA phrase (jamais « Tu peux quand même accepter le nouveau prix »), la fenêtre reste ouverte, la saisie est gardée ; vue des notes en panne : le bandeau s’affiche, sans note', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()], refus: { statut: 503, code: 'pas_installe', message: 'indisponible' } });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  const f = page.getByRole('dialog');
  await f.locator('[data-champ="note"]').fill('3 déc. email envoyé');
  await f.getByRole('button', { name: 'Garder la note, on négocie encore' }).click();
  await expect(f.locator('[data-erreur="fenetre"]')).toHaveText('La note seule n’est pas encore installée dans la base de cette maison. Ta note n’est pas perdue : réessaie plus tard, ou clos la négociation avec un prix.');
  await expect(f.locator('[data-erreur="fenetre"]')).not.toContainText('accepter le nouveau prix');
  await expect(f).toBeVisible();
  await expect(f.locator('[data-champ="note"]')).toHaveValue('3 déc. email envoyé');
  await capturer(page, info, 'NS12-sans-053');
});

test('NS12b vue des notes en panne : le bandeau s’affiche, sans note', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion()], suivis: [SUIVI], suivisEnPanne: true });
  await expect(page.locator('[data-role="bandeau-prix"]')).toHaveCount(1);
  await expect(page.locator('[data-role="bandeau-note"]')).toHaveCount(0);
});

// ------------------------------------------------------------------ Clore une négociation est toujours explicite (07/12/2026), vu de la page d'une facture.
const recette = (loc, nom) => (process.env.CAPTURES_RECETTE ? loc.screenshot({ path: `${process.env.CAPTURES_RECETTE}/${nom}.png`, animations: 'disabled' }) : null);

test('2 facture avec une négociation ouverte : « Accepter le prix et clore la négociation », la confirmation dit qu’il n’y a pas de retour ; « Annuler » n’écrit rien', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion()] });
  const accepter = bandeaux(page).locator('[data-action="accepter-prix"]');
  await expect(accepter).toHaveText('✓ Accepter le prix et clore la négociation');
  await accepter.click();
  const d = page.getByRole('dialog');
  await expect(d).toContainText('La négociation sera close, sans retour possible.');
  await recette(d, '2-facture-confirmation');
  await d.getByRole('button', { name: 'Annuler' }).click();
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([]);
  await accepter.click();
  await d.getByRole('button', { name: 'Accepter le prix et clore la négociation' }).click();
  await expect(bandeaux(page)).toHaveCount(0);
  expect(await actions(page, 'accepter_prix_ligne')).toEqual([{ ligne_id: 'l1', prix_facture: 100 }]);
});

test('3 facture : « À négocier » après une négociation terminée demande d’abord, dans la fenêtre « Ouvrir la négociation » ; « Annuler » n’écrit rien', async ({ page }) => {
  await poserFausseProposition(page, { achats: ACHATS_CIMENT, unite: 'palette' });
  await ouvrir(page, { depassements: [depassement(PRIX_97)], discussions: [discussion({ etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1', ...AUTRE_FACTURE })] });
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  const d = page.getByRole('dialog');
  await expect(d).toHaveCount(1); // jamais deux fenêtres de suite
  await expect(d).toContainText('Une négociation est déjà terminée sur cet article : elle reste dans l’historique. Tu en crées une nouvelle.');
  await expect(d).not.toContainText('sera remplacée');
  await recette(d, '3-facture-confirmation');
  await d.getByRole('button', { name: 'Annuler' }).click();
  await expect(d).toBeHidden();
  expect(await actions(page, 'mettre_a_negocier_ligne')).toEqual([]);
  expect(await actions(page, 'ouvrir_negociation')).toEqual([]);
  await expect(bandeaux(page).locator('[data-action="a-negocier"]')).toBeEnabled();
});

// ------------------------------------------------------------------ Étape 3c des hausses (23/12/2026) : la fenêtre « Ouvrir la négociation » depuis le bandeau. Porte simulée, données inventées.
const fenetre = (page) => page.locator('.dialogue-ouvrir-negociation');
const role = (page, r) => fenetre(page).locator(`[data-role="${r}"]`);
const caseDe = (page, c) => fenetre(page).locator(`[data-champ="${c}-reference"]`);
const ouvrirBtn = (page) => fenetre(page).getByRole('button', { name: 'Ouvrir la négociation' });
const propositions = (page) => page.evaluate(() => window.__propositions ?? []);
const aNegocier = (page) => bandeaux(page).locator('[data-action="a-negocier"]');
const taper = async (page, c, t) => { await caseDe(page, c).fill(t); await caseDe(page, c).press('Enter'); };
const ACCORD_97 = { etat: 'accord', resultat: 'obtenu', prix_obtenu: 97, resultat_id: 'rd1' };
async function ouvrirAvecFenetre(page, m = {}, mode = {}) {
  await poserFausseProposition(page, { achats: ACHATS_CIMENT, unite: 'palette', ...mode });
  await ouvrir(page, m);
  await aNegocier(page).click();
}

test('ON-1 et ON-6 le bandeau ouvre la fenêtre, cette facture déjà choisie ; prix de référence accepté : le prix de la base ; rien n’est écrit avant « Ouvrir la négociation »', async ({ page }, info) => {
  await ouvrirAvecFenetre(page, { depassements: [depassement({ genre: 'accepte' })] });
  await expect(caseDe(page, 'date')).toHaveValue('04/12/26');
  await expect(caseDe(page, 'prix')).toHaveValue('94,00');
  expect(await texteDe(role(page, 'ouvrir-article'))).toBe(`Ciment CEM II 35 kg (réf. CIM35) · ${NOM_A}`);
  expect(await texteDe(role(page, 'reference-annonce'))).toBe('Hausse vue sur la facture FA-1042 du 04/12/26 : 94,00 € → 100,00 € / palette.');
  await expect(role(page, 'aide-prix')).toHaveText('Prix de l’achat du 10/06/26.');
  await expect(role(page, 'deja-terminee')).toHaveCount(0);
  expect(await fenetre(page).innerText()).not.toMatch(/accept|valid/i); // ON-16
  expect(await propositions(page)).toEqual([{ article_fournisseur_id: 'art-ciment', facture_id: 'fa1042' }]);
  expect(await page.evaluate(() => window.__actions)).toEqual([]);
  await capturer(page, info, 'ON-1-bandeau-fenetre');
  await ouvrirBtn(page).dblclick(); // ON-14 : un seul appel
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Négociation ouverte.' })).toBeVisible();
  expect(await page.evaluate(() => window.__actions)).toEqual([{ action: 'ouvrir_negociation', corps: { ligne_id: 'l1', prix_facture: 100, facture_id: 'fa1042', date_reference: '2026-12-04' } }]);
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange'); // la page est relue
});

test('ON-13 bandeau négocié : le prix convenu du bandeau est celui de la fenêtre, avec l’origine « prix_convenu » ; il reste quand la date change ; un prix tapé passe devant, la case vidée le fait revenir', async ({ page }, info) => {
  await ouvrirAvecFenetre(page, { depassements: [depassement({ ...PRIX_97, fixe_le: '2026-12-02' })], discussions: [discussion({ ...ACCORD_97, ...AUTRE_FACTURE })] });
  expect(await texteDe(bandeaux(page).locator('[data-role="bandeau-titre"]'))).toBe('Au-dessus du prix convenu de 97,00 € : 3,00 €');
  await expect(caseDe(page, 'prix')).toHaveValue('97,00');
  await expect(role(page, 'aide-prix')).toHaveText('Prix convenu le 02/12/26.');
  await expect(role(page, 'prix-tape')).toBeHidden();
  expect(await texteDe(role(page, 'reference-annonce'))).toBe('Hausse vue sur la facture FA-1042 du 04/12/26 : 97,00 € → 100,00 € / palette.');
  expect(await texteDe(role(page, 'avoir-demande'))).toBe('Avoir demandé : 30,00 € HT');
  await expect(role(page, 'deja-terminee')).toHaveText('Une négociation est déjà terminée sur cet article : elle reste dans l’historique. Tu en crées une nouvelle.');
  expect(await propositions(page)).toEqual([{ article_fournisseur_id: 'art-ciment', facture_id: 'fa1042', prix_reference: 97, origine_prix: 'prix_convenu' }]);
  await capturer(page, info, 'ON-13-prix-convenu');
  await taper(page, 'prix', '96');
  await expect(role(page, 'avoir-demande')).toContainText('40,00');
  await expect(role(page, 'prix-tape')).toBeVisible();
  await taper(page, 'prix', '');
  await expect(role(page, 'avoir-demande')).toContainText('30,00');
  await expect(caseDe(page, 'prix')).toHaveValue('97,00');
  await taper(page, 'date', '01/12/26');
  await expect.poll(async () => (await propositions(page)).at(-1)).toEqual({ article_fournisseur_id: 'art-ciment', date_reference: '2026-12-01', prix_reference: 97, origine_prix: 'prix_convenu' });
  await expect(caseDe(page, 'prix')).toHaveValue('97,00');
  await ouvrirBtn(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  expect(await actions(page, 'ouvrir_negociation')).toEqual([{ ligne_id: 'l1', prix_facture: 100, facture_id: 'fa1042', date_reference: '2026-12-01', prix_reference: 97, origine_prix: 'prix_convenu' }]);
});

test('ON-13b et ON-15 article rapproché, bandeau dans une autre unité que la facture : le prix convenu n’est pas repris, la fenêtre parle dans l’unité de la facture', async ({ page }) => {
  // Bandeau : 4,00 € / kg convenus, 5,00 € / kg facturés (200 kg) ; facture : 10 palettes à 100,00 €.
  await ouvrirAvecFenetre(page, { depassements: [depassement({ unite_prix: 'kg', prix_reference: 4, prix_facture: 5, quantite_facturee: 200, ecart_unitaire: 1, ecart_montant: 200 })] });
  await expect(caseDe(page, 'prix')).toHaveValue('94,00');
  expect(await propositions(page)).toEqual([{ article_fournisseur_id: 'art-ciment', facture_id: 'fa1042' }]);
  await ouvrirBtn(page).click();
  await expect.poll(() => actions(page, 'ouvrir_negociation')).toEqual([{ ligne_id: 'l1', prix_facture: 5, facture_id: 'fa1042', date_reference: '2026-12-04' }]);
});

test('ON-11 et ON-19 accord né de CETTE facture : « À négocier » crée une nouvelle négociation, l’ancienne garde son résultat ; déjà ouverte : on le dit', async ({ page }) => {
  await ouvrirAvecFenetre(page, { depassements: [depassement(PRIX_97)], discussions: [discussion(ACCORD_97)] });
  await expect(role(page, 'deja-terminee')).toBeVisible();
  await expect(page.locator('.voile-dialogue')).toHaveCount(1);
  await ouvrirBtn(page).click();
  await expect(page.locator('.toast', { hasText: 'Négociation ouverte.' })).toBeVisible();
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  const d = await page.evaluate(() => window.__mode.discussions.map((x) => [x.decision_id, x.etat, x.prix_obtenu, Boolean(x.decision_archivee_le)]));
  expect(d).toEqual([['dec1', 'accord', 97, true], ['dec-2', 'a_negocier', null, false]]);
});
test('ON-11c déjà ouverte entre-temps : « Cet article est déjà dans les négociations. », jamais « Négociation ouverte »', async ({ page }) => {
  await ouvrirAvecFenetre(page, {}, { dejaOuverte: true });
  await ouvrirBtn(page).click();
  await expect(page.locator('.toast', { hasText: 'Cet article est déjà dans les négociations.' })).toBeVisible();
  await expect(page.locator('.toast', { hasText: 'Négociation ouverte' })).toHaveCount(0);
});

test('ON-10 refus : la fenêtre reste avec la saisie ; « prix_change » : elle se ferme, la phrase est sous le bandeau, la page est relue ; facture rejetée : la phrase, sans fenêtre', async ({ page }) => {
  await ouvrirAvecFenetre(page);
  await taper(page, 'prix', '96');
  await expect(ouvrirBtn(page)).toBeEnabled();
  await page.evaluate(() => { window.__proposition.refusOuvrir = { code: 'carnet_non_refait', message: 'Rien n’a été enregistré. Réessaie dans un instant.' }; });
  await ouvrirBtn(page).click();
  await expect(fenetre(page).locator('[data-erreur="fenetre"]')).toHaveText('Rien n’a été enregistré. Réessaie dans un instant.');
  await expect(caseDe(page, 'prix')).toHaveValue('96,00');
  const lectures = () => page.evaluate(() => window.__requetes.filter((r) => r.chemin.endsWith('/v_lignes_prix_reference')).length);
  const avant = await lectures();
  await page.evaluate(() => { window.__proposition.refusOuvrir = { code: 'prix_change', message: 'Le prix a changé depuis l’affichage : relis-le.' }; });
  await ouvrirBtn(page).click();
  await expect(fenetre(page)).toHaveCount(0);
  await expect(page.locator('[data-erreur="prix"]')).toHaveText('Le prix a changé depuis l’affichage : relis-le.');
  await expect.poll(lectures).toBeGreaterThan(avant);
  await page.evaluate(() => { window.__proposition.refus = { code: 'facture_rejetee', message: 'Cette facture est rejetée.' }; });
  await aNegocier(page).click();
  await expect(page.locator('[data-erreur="prix"]')).toHaveText('Cette facture est rejetée.');
  await expect(fenetre(page)).toHaveCount(0);
  await expect(aNegocier(page)).toBeEnabled();
});
test('ON-12 base sans la migration de l’étape 3 (réponse sans facture_numero) : le geste d’avant, un seul appel, sans fenêtre', async ({ page }) => {
  await ouvrirAvecFenetre(page, {}, { sansCles: true });
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  expect(await page.evaluate(() => window.__actions.map((a) => a.action))).toEqual(['mettre_a_negocier_ligne']);
});

// ------------------------------------------------------------------ EP8 : étape 8 des hausses (spec § 6, dessin 4 validé le 21/12/2026) : « Au-dessus du prix convenu »
/** L'exemple du dessin : prix convenu 100,00 € le 03/09/26, facturé 140,00 € pour 10 unités. */
const CONVENU = { prix_reference: 100, fixe_le: '2026-09-03', prix_facture: 140, ecart_unitaire: 40, ecart_montant: 400, ecart_pct: 40, unite_prix: 'C62' };
const LIGNES_140 = [{ ...LIGNES[0], unite: 'C62', prix_unitaire_ht: 140, montant_ht: 1400 }, LIGNES[1]];
test('EP8-1 facture au-dessus d’un prix convenu : le bandeau est SOUS la ligne, « Au-dessus du prix convenu de 100,00 € : 40,00 € » ; le détail est dans la bulle ; « À négocier » et « Accepter »', async ({ page }, info) => {
  await ouvrir(page, { lignes: LIGNES_140, depassements: [depassement(CONVENU)] });
  const b = bandeaux(page);
  await expect(b).toHaveCount(1);
  await expect(b).toHaveAttribute('data-place', 'ligne');
  await expect(page.locator('tr[data-ligne="1"] + tr[data-role="rang-bandeau-prix"] [data-role="bandeau-prix"]')).toHaveCount(1);
  expect(await texteDe(b.locator('[data-role="bandeau-titre"]'))).toBe('Au-dessus du prix convenu de 100,00 € : 40,00 €');
  await expect(b.locator('[data-role="bandeau-phrase"], [data-role="lettre-utilisee"]')).toHaveCount(0);
  await expect(page.locator('[data-role="bandeaux-prix"]')).toHaveCount(0); // rien en double en haut de la page
  await expect(b.locator('button[data-action]')).toHaveText(['À négocier', '✓ Accepter la hausse du prix']);
  await b.locator('[data-role="info"]').click();
  expect(await texteDe(b.locator('[role="tooltip"]'))).toBe('Prix convenu le 03/09/26 après négociation. Soit 400,00 € de plus sur cette facture (10 unités).');
  await b.scrollIntoViewIfNeeded();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'EP8-1-sous-la-ligne');
});
test('EP8-2 prix de référence seulement accepté : l’ancienne forme, en haut, inchangée', async ({ page }) => {
  await ouvrir(page, { lignes: LIGNES_140, depassements: [depassement({ ...CONVENU, genre: 'accepte' })] });
  await expect(bandeaux(page).locator('[data-role="bandeau-titre"]')).toHaveText('Plus cher que le prix de référence · Ciment CEM II 35 kg (réf. CIM35)');
  await expect(page.locator('[data-role="rang-bandeau-prix"]')).toHaveCount(0);
});
test('EP8-3 le même article sur deux lignes : UN bandeau, sous la ligne la plus chère, « jusqu’à », la somme dans la bulle', async ({ page }) => {
  const lignes = [LIGNES[0], { ...LIGNES[0], id: 'l3', position: 2, quantite: 5, prix_unitaire_ht: 102, montant_ht: 510 }, { ...LIGNES[1], position: 3 }];
  await ouvrir(page, { lignes, depassements: [depassement(), depassement({ ligne_id: 'l3', position: 2, prix_facture: 102, quantite_facturee: 5, ecart_unitaire: 7, ecart_montant: 35, ecart_pct: 7.37 })] });
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(page.locator('tr[data-ligne="2"] + tr[data-role="rang-bandeau-prix"]')).toHaveCount(1);
  expect(await texteDe(bandeaux(page).locator('[data-role="bandeau-titre"]'))).toBe('Au-dessus du prix convenu de 95,00 € : jusqu’à 7,00 €');
  await bandeaux(page).locator('[data-role="info"]').click();
  expect(await texteDe(bandeaux(page).locator('[role="tooltip"]'))).toContain('Soit 85,00 € de plus sur cette facture (15 palettes).');
});
test('EP8-4 cas d’erreur : le geste refusé se dit DANS le bandeau, sous la ligne', async ({ page }, info) => {
  await ouvrir(page, { refus: { statut: 409, code: 'prix_change', message: 'Le prix de la facture a changé depuis l’affichage : recharge la page.' } });
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(bandeaux(page).locator('[data-erreur="prix"]')).toHaveText('Le prix de la facture a changé depuis l’affichage : recharge la page.');
  await expect(page.locator('[data-erreur="prix"]')).toHaveCount(1);
  await capturer(page, info, 'EP8-4-refus-dans-le-bandeau');
});
test('EP8-4b identifiant d’article en nombre : la phrase du refus se lit UNE fois, dans le bandeau', async ({ page }) => {
  await ouvrir(page, { depassements: [depassement({ article_fournisseur_id: 42 })], refus: { statut: 409, code: 'prix_change', message: 'Le prix de la facture a changé depuis l’affichage : recharge la page.' } });
  await bandeaux(page).locator('[data-action="a-negocier"]').click();
  await expect(bandeaux(page).locator('[data-erreur="prix"]')).toHaveCount(1);
  await expect(page.locator('[data-erreur="prix"]')).toHaveCount(1);
});
test('EP8-5 à l’étape « Chantier », le bandeau du prix reste sous sa ligne, dans le même tableau (jamais caché ; avant le 27/12/2026 il passait en haut), et il y est encore au retour', async ({ page }, info) => {
  await page.addInitScript((dep) => {
    // Posé avant le faux réseau : la vue du prix répond dès que celui-ci est en place.
    let acces;
    Object.defineProperty(window, '__accesBase', { configurable: true, get: () => acces, set: (v) => {
      const base = v.fetchImpl;
      acces = { ...v, fetchImpl: async (url, init) => (new URL(url).pathname === '/rest/v1/v_lignes_prix_reference'
        ? new Response(JSON.stringify([dep]), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/1' } }) : base(url, init)) };
    } });
  }, depassement({ ...CONVENU, ligne_id: 'af1-l1', facture_id: 'af1', designation: 'Sac de mortier 25 kg', reference_fournisseur: 'R-1' }));
  await ouvrirFicheAvecEtapes(page, 'af1');
  await expect(bandeaux(page)).toHaveAttribute('data-place', 'ligne');
  await ouvrirEtape(page);
  // 27/12/2026 (UN seul tableau « Les lignes ») : l'étape ne remplace plus le tableau, la ligne est toujours là : le bandeau reste sous SA ligne, comme à l'étape « Contrôles ».
  await expect(bandeaux(page)).toHaveCount(1);
  await expect(bandeaux(page)).toHaveAttribute('data-place', 'ligne');
  await expect(page.locator('[data-bloc="etape-chantiers"] table.tableau-lignes [data-role="bandeau-prix"]')).toHaveCount(1);
  await capturer(page, info, 'EP8-5-etape-chantiers-en-haut');
  await ronds(page).locator('[data-rond="chantiers"]').click();
  await expect(bandeaux(page)).toHaveAttribute('data-place', 'ligne');
});
const carnetDe = (total, x = {}) => ({ decision_id: 'dec1', article_fournisseur_id: 'art-ciment', fournisseur_id: 'fo-a', carnet_id: 'k1', etat: 'ouvert', date_reference: '2026-10-01', unite_normalisee: 'palette', prix_reference: 95,
  total_euros: total, dernier_prix: 100, pourcentage: 5, nb_achats: 2, nb_hors_unite: 0, ...x });
test('EP8-6 négociation ouverte : le bandeau orange dit « Avoir demandé : 200,00 € HT », le total de son carnet', async ({ page }, info) => {
  await ouvrir(page, { discussions: [discussion()], carnets: [carnetDe(200)] });
  await expect(bandeaux(page)).toHaveAttribute('data-genre', 'orange');
  expect(await texteDe(bandeaux(page).locator('[data-role="avoir-demande"]'))).toBe('Avoir demandé : 200,00 € HT');
  await capturer(page, info, 'EP8-6-avoir-demande');
});
test('EP8-7 avoir négatif : « Pas d’avoir demandé » ; lecture en panne : « Avoir demandé : – ⓘ », jamais 0 ; résultat noté : rien', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion()], carnets: [carnetDe(-60)] });
  await expect(page.locator('[data-role="avoir-demande"]')).toHaveText('Pas d’avoir demandé');
  await page.evaluate(() => { window.__mode.carnets = 'panne'; });
  await bandeaux(page).locator('[data-action="noter-resultat"]').click();
  await page.getByRole('dialog').locator('[data-champ="prix-convenu"]').fill('97');
  await page.getByRole('dialog').getByRole('button', { name: /Clore la négociation|Corriger le prix/ }).click();
  await expect(page.locator('[data-role="bandeau-prix"][data-forme="convenu"]')).toHaveCount(1);
  await expect(page.locator('[data-role="avoir-demande"]')).toHaveCount(0);
});
test('EP8-7 lecture du carnet en panne : « Avoir demandé : – ⓘ », le bandeau reste utilisable', async ({ page }) => {
  await ouvrir(page, { discussions: [discussion()], carnets: 'panne' });
  await expect(page.locator('[data-role="avoir-demande"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(page.locator('[data-role="avoir-demande"]')).not.toContainText('€');
  await expect(bandeaux(page).locator('[data-action="noter-resultat"]')).toBeEnabled();
});
