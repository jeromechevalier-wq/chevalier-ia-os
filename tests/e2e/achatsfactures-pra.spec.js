// PR A d'Achats (Courrier V1, 03/12/2026) : l'écran d'une facture et la liste Factures APRÈS le retrait du contrôle « Adresse d'envoi », du score sur 100, de « Envoyée par » et du message d'e-mail.
// Critères A.2, A.4, A.5, A.8 et A.9 de la spec (décisions D25 = B, D35, D36, D37, D38) : un test par critère, le nom commence par son numéro. Même faux réseau et mêmes données que achatsfactures-examiner.spec.js.
// Captures « après » : tests/e2e/captures/achatsfactures-pra/apres-*.png ; les « avant » (prises sur main) y sont nommées avant-*.png.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone } from './outils.js';
import { listeComplete } from '../_donnees-achatsfactures.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-pra/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}apres-${nom}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai',
  webhooks: { actions: https('hooks.exemple.test', '/actions'), validation: https('hooks.exemple.test', '/validation'), ajoutFacture: https('hooks.exemple.test', '/ajout'), suggestions: https('hooks.exemple.test', '/suggestions') } });

/** Un petit PDF d'une page, fabriqué ici (décalages calculés) : « Facture fictive ». */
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
const AGENCE_PP = { id: 'ag1', fournisseur_id: 'fo1', siret: SIRET_PP, nom_agence: 'Agence Nord', ville: 'Valmoran', actif: true, fusionne_dans: null };
const FOURNISSEURS = [{ id: 'fo1', siren: SIRET_PP.slice(0, 9), nom: 'Point Q Matériaux', statut: 'actif' }, { id: 'fo2', siren: '500000013', nom: 'Loxbel Location', statut: 'actif' }];
const AGENCES = [AGENCE_PP, { id: 'ag2', fournisseur_id: 'fo2', siret: '50000001300002', nom_agence: 'Agence Centre', ville: 'Orvaleine', actif: true, fusionne_dans: null }];
const CHANTIERS = [{ id: 'c1', nom: 'Villa Orvaline', client: 'Client fictif', adresse: '1 rue des essais 75000 Valmoran', statut: 'en_cours', code: 'CH-1', archive: false },
  { id: 'c2', nom: 'Atelier Lorvan', client: null, adresse: null, statut: 'termine', code: 'CH-2', archive: false }];
const COURRIEL = { id: 'm1', recu_le: '2026-11-20T08:00:00Z', date_courriel: '2026-11-20T07:59:00Z', expediteur: 'compta@pointq.example', sujet: 'Votre facture FA-2026-0412', corps_texte: 'Bonjour,\n\nVeuillez trouver ci-joint la facture du mois.\n\n<b>Cordialement</b>', pieces_jointes: [{ nom: 'facture.pdf', type: 'application/pdf', taille: 2048 }], boite: 'factures', destinataire: 'factures@espace.example', resultat: 'cree' };
const LIGNES_A1 = [1, 2, 3].map((p) => ({ position: p, reference_fournisseur: `REF-${p}`, designation: `Article fictif ${p}`, quantite: p, unite: 'u', prix_unitaire_ht: 100, remise_pct: 0, montant_ht: 100 * p, taux_tva: 20 }));

const lignesTable = () => listeComplete().map((f) => { const { chantiers, etablissements_fournisseur, ...r } = f;
  return { ...r, chantier_id: null, etablissement_id: null, fichier_path: `espace-essai/${f.id}.pdf`, courriel_id: f.id === 'a1' ? 'm1' : null, email_message_id: f.id === 'a1' ? 'm1@exemple.example' : null, alertes_a_la_decision: null, motif_acceptation: null, archivee_par: null }; });

/** Faux réseau posé AVANT le chargement : lectures filtrées comme le ferait la base, stockage, tickets et webhooks. `options` : { lectureEnPanne, refusValidation, pdfIllisible, listesEnPanne }. */
async function poserFauxReseau(page, options = {}) {
  await page.addInitScript(() => { window.__facturesAncienne = true; }); // ce fichier teste l'ANCIENNE page Factures (Kanban, code gardé en sommeil) : la liste livrée est la page à vues
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, courriel, lignesA1, lectureEnPanne, refusValidation, listesEnPanne, reponseAjout, retardEcriture, refusChangement, marquageTest, ibansFaux, fauxApresClic, ibansFauxEnPanne }) => {
    const faux = { factures: structuredClone(factures), chantiers, agences, fournisseurs, refusValidation, lectureEnPanne, listesEnPanne, retardEcriture, refusChangement, ibansFaux, fauxApresClic, ibansFauxEnPanne };
    // A30 : `retardEcriture` (ms) = le service répond « ok » tout de suite, mais la base ne montre le changement qu'après ce délai (une relecture immédiate voit l'ancienne facture).
    const ecrire = (changer) => { if (faux.retardEcriture) setTimeout(changer, faux.retardEcriture); else changer(); };
    window.__faux = faux;
    window.__appels = [];
    const rep = (corps, statut = 200, entetes = {}) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', ...entetes } });
    const liste = (lignes) => rep(lignes, 200, { 'Content-Range': `0-${Math.max(0, lignes.length - 1)}/${lignes.length}` });
    const filtre = (lignes, u, cles) => lignes.filter((l) => cles.every((k) => {
      const v = u.searchParams.get(k);
      if (!v) return true;
      if (v.startsWith('eq.')) return String(l[k]) === v.slice(3);
      if (v.startsWith('neq.')) return String(l[k]) !== v.slice(4);
      return true;
    }));
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      const envoi = typeof FormData !== 'undefined' && init.body instanceof FormData ? init.body : null;
      const corps = envoi ? { champs: [...envoi.keys()], fichier: { nom: envoi.get('fichier')?.name, type: envoi.get('fichier')?.type, taille: envoi.get('fichier')?.size }, contentType: Object.keys(init.headers ?? {}).filter((k) => k.toLowerCase() === 'content-type') }
        : init.body ? JSON.parse(init.body) : null;
      if (!init.interne) window.__appels.push({ methode: init.method, chemin: u.pathname, corps, auth: init.headers?.Authorization ?? null });
      // PR A1 (29/11/2026) : les gestes des Achats passent par la porte (POST /action/<nom>, sans ticket ni webhook). Le faux réseau leur applique la règle de
      // l'ancien webhook (appel interne, jamais noté dans __appels) et rend un refus sous la forme de la porte ({ code, message }).
      // A80 (041) : la règle de la base. `fauxApresClic` = une déclaration « faux » faite par quelqu'un d'autre entre l'affichage et le clic : elle arrive au 1er
      // « accepter », puis la base refuse toute acceptation sans l'alerte « iban-partage » rouge (iban_faux_ailleurs_non_confirme).
      if (u.pathname === '/action/accepter_facture' && init.method === 'POST' && !init.interne && faux.ibansFaux) {
        if (faux.fauxApresClic) { faux.ibansFaux.push(faux.fauxApresClic); faux.fauxApresClic = null; }
        const fc = faux.factures.find((x) => x.id === corps.facture_id);
        const exige = fc && fc.iban_normalise && faux.ibansFaux.some((d) => d.iban === fc.iban_normalise && (!fc.fournisseur_siren || d.siren !== fc.fournisseur_siren));
        if (exige && !(corps.alertes ?? []).some((a) => a.code === 'iban-partage' && a.niveau === 'rouge')) {
          return rep({ code: 'iban_faux_ailleurs_non_confirme', message: 'Cet IBAN a été déclaré faux pour un autre fournisseur : relis la facture, lis son avertissement et réponds-y avant d’accepter.' }, 409);
        }
      }
      const geste = /^\/action\/(accepter_facture|refuser_facture|rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.exec(u.pathname);
      if (geste && init.method === 'POST' && !init.interne) {
        const decision = { accepter_facture: 'accepter', refuser_facture: 'refuser' }[geste[1]];
        const ancien = decision ? ['/validation', { ...corps, decision }] : ['/actions', { ...corps, action: geste[1] === 'rouvrir_facture' ? 'rouvrir' : geste[1] }];
        const r = await fetchImpl(`${u.origin}${ancien[0]}`, { method: 'POST', body: JSON.stringify(ancien[1]), interne: true });
        if (r.ok) return r;
        const j = await r.json().catch(() => ({}));
        return rep({ code: j.code ?? 'refus_essai', message: j.erreur ?? j.message ?? (j.code === 'deja_traitee' ? 'Cette facture a déjà été traitée.' : 'Refusé.') }, r.status);
      }
      // A32 : changer le chantier d'une facture déjà reliée (porte seulement) : la règle de la base (026), refus sous la forme de la porte ({ code, message }).
      if (u.pathname === '/action/changer_chantier' && init.method === 'POST') {
        const fc = faux.factures.find((x) => x.id === corps.facture_id);
        const ch = faux.chantiers.find((x) => x.id === corps.chantier_id);
        const refus = (code, message) => rep({ code, message }, 409);
        if (faux.refusChangement) return refus(faux.refusChangement.code, faux.refusChangement.message);
        if (!fc) return rep({ code: 'facture_introuvable', message: 'Facture introuvable.' }, 404);
        if (!fc.chantier_id) return refus('facture_sans_chantier', 'Cette facture n’a pas encore de chantier : relie-la d’abord à un chantier.');
        // A66 (034) : l'ancien chantier lu par l'écran doit être celui de la base.
        if (fc.chantier_id !== corps.ancien_chantier_id) return refus('chantier_a_change', 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.');
        if (fc.chantier_id === corps.chantier_id) return refus('meme_chantier', 'C’est déjà le chantier de cette facture : choisis-en un autre.');
        if (!ch) return refus('chantier_introuvable', 'Ce chantier est introuvable.');
        ecrire(() => { fc.chantier_id = corps.chantier_id; });
        return rep({ ok: true });
      }
      if (u.pathname === '/rest/v1/factures') {
        if (faux.lectureEnPanne) return rep({ message: 'panne' }, 500);
        const select = u.searchParams.get('select') ?? '';
        if (select === 'id,extraction') return liste(faux.factures.filter((f) => f.statut === 'a_valider').map((f) => ({ id: f.id, extraction: f.extraction })));
        // A21 : nombre « Nouvelles factures » du menu (identifiants des factures à valider non archivées)
        if (select === 'id' && u.searchParams.get('statut') === 'eq.a_valider') return liste(faux.factures.filter((f) => f.statut === 'a_valider' && !f.archivee_le).map((f) => ({ id: f.id })));
        return liste(filtre(faux.factures, u, ['id', 'fournisseur_siren', 'iban_normalise']).map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (u.pathname === '/rest/v1/chantiers') return faux.listesEnPanne ? rep({ message: 'panne' }, 500) : liste(filtre(faux.chantiers, u, ['id']));
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return faux.listesEnPanne ? rep({ message: 'panne' }, 500) : liste(faux.agences);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(faux.fournisseurs);
      if (u.pathname === '/rest/v1/courriels_recus') return liste(filtre([courriel], u, ['id']));
      if (u.pathname === '/rest/v1/lignes_facture') return liste(u.searchParams.get('facture_id') === 'eq.a1' ? lignesA1 : []);
      if (u.pathname === '/rest/v1/ibans_confirmes') return liste([]);
      if (u.pathname === '/rest/v1/ibans_faux' && faux.ibansFauxEnPanne) return rep({ message: 'panne' }, 500); // A80 N3 : lecture en panne
      if (u.pathname === '/rest/v1/ibans_faux' && faux.ibansFaux) return liste(filtre(faux.ibansFaux, u, ['iban']));
      if (u.pathname === '/rest/v1/rpc/lister_favoris_os') return rep([]);
      if (u.pathname === '/rest/v1/rpc/demander_ticket_n8n') return rep('ticket-essai');
      if (u.pathname.startsWith('/storage/v1/object/sign/')) return rep({ signedURL: `/object/sign/factures/fichier.pdf?token=essai` });
      const f = corps ? faux.factures.find((x) => x.id === corps.facture_id) : null;
      if (u.pathname === '/validation') {
        if (faux.refusValidation) return rep({ ok: false, erreur: faux.refusValidation }, 400);
        if (corps.decision === 'accepter') ecrire(() => Object.assign(f, { statut: 'acceptee', chantier_id: corps.chantier_id, etablissement_id: corps.etablissement_id, date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example', acceptee_malgre_alerte: !!corps.alertes, motif_acceptation: corps.motif ?? null }));
        else ecrire(() => Object.assign(f, { statut: 'refusee', motif_refus: corps.motif, date_decision: '2026-11-25T10:00:00Z', decide_par: 'test@exemple.example' }));
        return rep({ ok: true });
      }
      // Porte de la base (PR A6) : archiver et désarchiver partent vers POST /action/<nom>, sans ticket ni webhook.
      const porte = /^\/action\/((?:des)?archiver_facture)$/.exec(u.pathname);
      if (porte && init.method === 'POST') {
        const fa = faux.factures.find((x) => x.id === corps.facture_id);
        if (!fa) return rep({ code: 'facture_introuvable', message: 'Facture introuvable.' }, 404);
        fa.archivee_le = porte[1] === 'archiver_facture' ? '2026-11-25T09:00:00Z' : null;
        return rep({ ok: true });
      }
      if (u.pathname === '/actions') {
        if (corps.action === 'rouvrir') { ecrire(() => Object.assign(f, { statut: 'a_valider', date_decision: null, decide_par: null, chantier_id: null })); return rep({ ok: true }); }
        if (corps.action === 'relier_chantier') { ecrire(() => { f.chantier_id = corps.chantier_id; }); return rep({ ok: true }); }
        if (corps.action === 'creer_agence') { faux.agences.push({ id: 'ag-neuve', fournisseur_id: 'fo1', siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null }); return rep({ ok: true, agence_id: 'ag-neuve', fournisseur_id: 'fo1', existait: false }); }
      }
      // A64 : marquer une facture de test (porte, 036). `marquageTest` : 'ok' (la base sait le faire) ; absent = action inconnue (base sans 036).
      if (u.pathname === '/action/marquer_test_facture' && init.method === 'POST') return marquageTest === 'ok' ? rep({ ok: true }) : rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
      if (u.pathname === '/ajout') return reponseAjout ? rep(reponseAjout.corps, reponseAjout.statut) : rep({ ok: true, facture_id: 'nouvelle', lecture: 'reussie', lignes_ecrites: true });
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: lignesTable(), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, courriel: COURRIEL, lignesA1: LIGNES_A1, lectureEnPanne: false, refusValidation: '', listesEnPanne: false, reponseAjout: null, retardEcriture: 0, refusChangement: null, marquageTest: null, ibansFaux: null, fauxApresClic: null, ibansFauxEnPanne: false, ...options });
  // Le PDF fictif (ou un contenu illisible) est servi comme le ferait le stockage signé ; l'en-tête CORS laisse le lecteur le lire.
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf',
    headers: { 'access-control-allow-origin': '*' }, body: options.pdfIllisible ? Buffer.from('ceci n’est pas un PDF') : pdfFictif() }));
}
const appelsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.corps), chemin);
/** PR A1 : les gestes partis par la porte (POST /action/<nom>), remis sous la forme de l'ancien webhook (`decision` ou `action` ajouté) pour comparer aux corps d'avant. */
const decisionsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(accepter|refuser)_facture$/.test(a.chemin)).map((a) => ({ ...a.corps, decision: a.chemin.includes('accepter') ? 'accepter' : 'refuser' })));
const gestesPorte = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(rouvrir_facture|relier_chantier|creer_agence|creer_chantier|modifier_chantier|valider_rapprochement|refuser_suggestion|reprendre_suggestion|dissocier_rapprochement)$/.test(a.chemin))
  .map((a) => ({ ...a.corps, action: a.chemin === '/action/rouvrir_facture' ? 'rouvrir' : a.chemin.slice('/action/'.length) })));

async function ouvrirListe(page, options) {
  await ecrireDocument('base_parametres/connexion', FICHE(options?.adresseBase)); // `options.adresseBase` : une autre adresse de base (A1-12 : .supabase.co inventée)
  await poserFauxReseau(page, options);
  await connecter(page, undefined, { route: 'achatsfactures/liste' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
}
async function ouvrirExaminer(page, id, options) {
  await ouvrirListe(page, options);
  await page.locator(`article[data-facture="${id}"], tr[data-facture="${id}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`achatsfactures/examiner/${id}$`));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
/** Ouvre une autre facture quand on est déjà connecté (retour à la liste puis clic sur la carte). */
async function autreExaminer(page, id) {
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await page.locator(`article[data-facture="${id}"], tr[data-facture="${id}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`achatsfactures/examiner/${id}$`));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
const surTelephone = (page) => estTelephone(page);
async function versVerifications(page) { if (surTelephone(page)) await page.locator('[data-onglet="verifications"]').click(); }

// N3-B, 2e partie (règle du 02/12/2026) : une case sans valeur montre « – » suivi du ⓘ commun ; la bulle dit pourquoi (jamais de phrase ni de tiret seul dans la case).
/** La zone contient `nombre` « – ⓘ » ; chacun montre « – » (seul texte visible) et sa bulle dit `bulle`. */
async function attendreTiretInfo(zone, bulle, nombre = 1) {
  const manques = zone.locator('[data-role="donnee-manquante"]');
  await expect(manques).toHaveCount(nombre);
  for (let i = 0; i < nombre; i += 1) {
    await expect(manques.nth(i)).toHaveText('–', { useInnerText: true });
    await expect(manques.nth(i).locator('button[data-role="info"] [role="tooltip"]')).toHaveText(bulle);
  }
}

const TEXTE_ECRAN = (page) => page.locator('[data-role="examiner"]').innerText();
const blocsDe = (page) => page.locator('[data-role="examiner"] [data-bloc]').evaluateAll((l) => l.map((e) => e.dataset.bloc));

test('A.2 liste Factures : aucune carte n\'affiche de score, les pastilles ne parlent plus d\'adresse d\'envoi ; la facture a12 a 7 contrôles, sans « Adresse d\'envoi »', async ({ page }, info) => {
  await ouvrirListe(page);
  await expect(page.locator('article[data-facture="a12"], tr[data-facture="a12"]').first()).toBeVisible();
  const texte = await page.locator('main').innerText();
  expect(texte).not.toMatch(/Score de confiance|\/ 100/);
  expect(await page.locator('.score-barre').count()).toBe(0);
  await capturer(page, info, 'A2-liste-sans-score');
  await autreExaminer(page, 'a12');
  await versVerifications(page);
  await expect(bloc(page, 'controles').locator('li.controle[data-etat]')).toHaveCount(7);
  await expect(bloc(page, 'controles')).not.toContainText('Adresse d’envoi');
});

test('A.4 Examiner : ni barre « Score de confiance », ni « / 100 », ni lien « Voir le détail » ; Accepter et Refuser restent là, la décision garde son motif', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1');
  await expect(page.locator('.score-barre')).toHaveCount(0);
  expect(await TEXTE_ECRAN(page)).not.toMatch(/Score de confiance|\/ 100|Voir le détail|Calculé à partir de nos/);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeVisible();
  await expect(bloc(page, 'decision').locator('[data-action="refuser"]')).toBeVisible();
  await capturer(page, info, 'A4-examiner-a-valider-sans-score');
  // Facture déjà décidée : pas de score non plus.
  await autreExaminer(page, 'h1');
  await expect(page.locator('[data-role="statut"]')).toHaveText('Acceptée');
  expect(await TEXTE_ECRAN(page)).not.toMatch(/Score de confiance|\/ 100/);
  await capturer(page, info, 'A4-examiner-decidee-sans-score');
});

test('A.5 Examiner : aucune ligne « Envoyée par » ; « Reçue le » est gardée ; aucune adresse d\'e-mail d\'expéditeur à l\'écran', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a12'); // a12 porte une adresse d'envoi en base (colonne gardée) : elle n'apparaît nulle part
  await versVerifications(page);
  await expect(bloc(page, 'champs').locator('[data-champ="expediteur"]')).toHaveCount(0);
  await expect(bloc(page, 'champs').locator('[data-champ="recue"]')).toBeVisible();
  const texte = await TEXTE_ECRAN(page);
  expect(texte).not.toMatch(/Envoyée par|ferronnerie\.example|@/);
  await capturer(page, info, 'A5-examiner-sans-expediteur');
});

test('A.8 même écran quel que soit le canal d\'arrivée : trois provenances (source_nom) donnent les mêmes blocs, les mêmes champs et les mêmes contrôles', async ({ page }, info) => {
  const PROVENANCES = [
    { source_nom: 'courriel:courrier', source_ref: 'ex-1/pj-1', courriel_id: 'm1', email_message_id: 'm1@exemple.example' },
    { source_nom: 'depot:manuel', source_ref: null, courriel_id: null, email_message_id: null },
    { source_nom: 'mcp:assistant', source_ref: 'assistant-1', courriel_id: null, email_message_id: null },
  ];
  await ouvrirListe(page);
  const vus = [];
  for (const [i, p] of PROVENANCES.entries()) {
    await page.evaluate((prov) => { Object.assign(window.__faux.factures.find((f) => f.id === 'a1'), prov); location.hash = '#/achatsfactures/liste'; }, p);
    await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
    await page.locator('article[data-facture="a1"], tr[data-facture="a1"]').first().click();
    await expect(page).toHaveURL(/achatsfactures\/examiner\/a1$/);
    await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
    await expect(bloc(page, 'controles')).toBeVisible();
    vus.push({ blocs: await blocsDe(page), champs: await bloc(page, 'champs').innerText(), controles: await bloc(page, 'controles').innerText(), tout: await TEXTE_ECRAN(page) }); // `tout` sert au contrôle d'absence ; le lecteur de PDF (chargement) n'entre pas dans la comparaison
    expect(vus[i].tout).not.toMatch(/courriel:courrier|depot:manuel|mcp:assistant|e-mail|courriel/i);
    await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 }); // PDF affiché avant la capture
    await capturer(page, info, `A8-canal-${i + 1}-${p.source_nom.replace(/[^a-z]/g, '-')}`);
  }
  const comparable = ({ tout, ...reste }) => reste;
  expect(comparable(vus[1])).toEqual(comparable(vus[0]));
  expect(comparable(vus[2])).toEqual(comparable(vus[0]));
  expect(vus[0].blocs).toEqual(['decision', 'champs', 'lignes', 'controles', 'historique', 'historique-facture']); // M16 : l'historique des corrections, replié en bas ; brique A : l'historique de la facture (lectures de l'IA), sous lui
});

test('A.9 plus de message d\'e-mail dans Examiner : ni bloc « Message de l\'expéditeur », ni « Voir le courriel complet », ni texte « pas arrivée par courriel » ; l\'e-mail n\'est pas lu à l\'ouverture', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1'); // a1 est arrivée par e-mail (courriel_id rempli en base)
  await versVerifications(page);
  await expect(bloc(page, 'message')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /courriel complet/i })).toHaveCount(0);
  const texte = await TEXTE_ECRAN(page);
  expect(texte).not.toMatch(/Message de l|courriel complet|pas arrivée par courriel|Veuillez trouver ci-joint/);
  expect((await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/courriels_recus').length))).toBe(0);
  await capturer(page, info, 'A9-examiner-facture-par-email');
  await autreExaminer(page, 'a4'); // déposée à la main (aucun e-mail)
  await expect(bloc(page, 'message')).toHaveCount(0);
  await capturer(page, info, 'A9-examiner-facture-a-la-main');
});
