// A2-3 (15/12/2026) : « IBAN reconnu : L'ÉCRAN ». Sur la ligne « IBAN » de « Nos contrôles » : l'avertissement orange, le détail (IBAN de la facture et IBAN habituel, masqués) et UN bouton
// « Je reconnais ce nouvel IBAN » ; après le clic, la ligne passe au vert « IBAN reconnu le JJ/MM/AAAA par … » avec un lien « Ne plus reconnaître cet IBAN ». Ordinateur seulement (pas de téléphone).
// Critères A23.1 à A23.10 : un test chacun, une capture claire ET sombre dans captures/achatsfactures-iban-reconnu/ (900 px de large, rognées ; seul ce dossier est commité).
// Faux réseau copié de achatsfactures-examiner.spec.js (non modifié) + v_ibans_reconnus et les deux portes reconnaitre_iban / retirer_iban_reconnu. Données inventées (tests/_donnees-achatsfactures.js), aucun IBAN réel.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, estTelephone, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { listeComplete, IBAN_D, IBAN_E } from '../_donnees-achatsfactures.js';
import { PRENOMS } from '../_prenoms-communs.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures-iban-reconnu/', import.meta.url));
async function capturer(page, info, nom) {
  await page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const https = (hote, chemin = '') => `${['https', ''].join(':')}//${hote}${chemin}`;
const FICHE = (adresseBase = https('base.exemple.test')) => ({ adresseBase, clePublique: 'cle-publique-fictive', espace: 'espace-essai',
  webhooks: { actions: https('hooks.exemple.test', '/actions'), validation: https('hooks.exemple.test', '/validation'), ajoutFacture: https('hooks.exemple.test', '/ajout'), suggestions: https('hooks.exemple.test', '/suggestions') } });

/** Un petit PDF fabriqué ici (décalages calculés) : `pages` feuilles A4, chacune avec un cadre gris, des lignes et son numéro. */
function pdfFictif(pages = 1) {
  const police = 3 + pages * 2;
  const objets = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i += 1) {
    const flux = `0.9 g 30 30 535 782 re f 0 g BT /F1 28 Tf 60 760 Td (FACTURE FICTIVE - feuille ${i + 1}) Tj ET ${[690, 640, 590, 540, 490].map((y) => `60 ${y} 475 2 re f`).join(' ')} BT /F1 22 Tf 60 60 Td (Bas de la feuille ${i + 1}) Tj ET`;
    objets.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${4 + i * 2} 0 R /Resources << /Font << /F1 ${police} 0 R >> >> >>`, `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`);
  }
  objets.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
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
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, courriel, lignesA1, lectureEnPanne, refusValidation, listesEnPanne, reponseAjout, porteAjout, retardEcriture, refusChangement, marquageTest, ibansFaux, fauxApresClic, ibansFauxEnPanne, reprises, repriseEnPanne, remplacements, ajouts, ibansReconnus, refusReconnaissance, retardReconnaissance }) => {
    const faux = { ibansReconnus: ibansReconnus ? structuredClone(ibansReconnus) : null, refusReconnaissance, retardReconnaissance, reprises, repriseEnPanne, factures: structuredClone([...factures, ...(ajouts ?? [])]), chantiers: structuredClone(chantiers), agences: structuredClone(agences), fournisseurs, refusValidation, lectureEnPanne, listesEnPanne, retardEcriture, refusChangement, ibansFaux, fauxApresClic, ibansFauxEnPanne };
    // `remplacements` : champs changés dans des factures du jeu de départ ({ id: { champ: valeur } }).
    for (const [id, champs] of Object.entries(remplacements ?? {})) Object.assign(faux.factures.find((x) => x.id === id), champs);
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
      // 12/12/2026 : l'IBAN n'est plus qu'une information : tout appel aux endpoints retirés répond par une ERREUR et est compté (les tests exigent zéro).
      if (/ibans_confirmes|ibans_faux|ibans_saisis|v_ibans_saisis_etat|v_factures_ibans_arrivee|\/action\/(iban_|saisir_iban)/.test(u.pathname)) { (window.__appelsRetires ??= []).push(u.pathname); return rep({ message: 'endpoint retiré (12/12/2026)' }, 500); }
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
        // A21 : nombre « Factures en cours » du menu (identifiants des factures à valider non archivées)
        if (select === 'id' && u.searchParams.get('statut') === 'eq.a_valider') return liste(faux.factures.filter((f) => f.statut === 'a_valider' && !f.archivee_le).map((f) => ({ id: f.id })));
        return liste(filtre(faux.factures, u, ['id', 'fournisseur_siren', 'iban_normalise']).map(({ extraction, ...r }) => (select.includes('extraction') ? { extraction, ...r } : r)));
      }
      if (u.pathname === '/rest/v1/chantiers') return faux.listesEnPanne ? rep({ message: 'panne' }, 500) : liste(filtre(faux.chantiers, u, ['id']));
      if (u.pathname === '/rest/v1/etablissements_fournisseur') return faux.listesEnPanne ? rep({ message: 'panne' }, 500) : liste(faux.agences);
      if (u.pathname === '/rest/v1/fournisseurs') return liste(faux.fournisseurs);
      // 068 : la vue des reprises (agence et chantier d'avant la dernière réouverture) ; `repriseEnPanne` : lecture en échec (ou base sans 068).
      if (u.pathname === '/rest/v1/v_reprise_reouverture') {
        if (faux.repriseEnPanne) return rep({ code: 'lecture_refusee', message: 'panne' }, faux.repriseEnPanne === 403 ? 403 : 500);
        const r = faux.reprises?.[(u.searchParams.get('facture_id') ?? '').slice(3)];
        return liste(r ? [r] : []);
      }
      if (u.pathname === '/rest/v1/courriels_recus') return liste(filtre([courriel], u, ['id']));
      // LF-a (16/12/2026) : `window.__naturesE2E` = { nature, origine, raison } de l'article de la ligne 2 ; la vue rend les TROIS articles (aucun filtre sur la nature), les lignes
      // reçoivent un identifiant et un article ; la case « Article » du crayon écrit le choix d'une personne. `__naturesE2E === null` : lignes reliées, vue illisible.
      if (u.pathname === '/rest/v1/v_articles_nature') return window.__naturesE2E ? liste([{ article_fournisseur_id: 'art1', nature: 'article', origine: null, raison: null }, { article_fournisseur_id: 'art2', ...window.__naturesE2E },
        { article_fournisseur_id: 'art3', nature: 'article', origine: null, raison: null }]) : rep({ message: 'introuvable' }, 404);
      if (u.pathname === '/action/suggestions_articles' && init.method === 'POST') { const c = JSON.parse(init.body); window.__appels.push({ action: `suggestions_articles:${c.etape}`, ...c }); if (c.etape === 'choisir_nature') window.__naturesE2E = { nature: c.nature, origine: 'personne', raison: null }; return rep({ ok: true, article_id: c.article_id, nature: c.nature, inchange: false }); }
      if (u.pathname === '/rest/v1/lignes_facture') return liste(u.searchParams.get('facture_id') === 'eq.a1' ? lignesA1.map((l) => (window.__naturesE2E !== undefined ? { ...l, id: `l${l.position}`, article_fournisseur_id: `art${l.position}` } : l)) : []);
      // A2-3 : la vue des IBAN reconnus (093 ; absente = base sans 093) et les deux portes (la base écrit qui a reconnu, et par où : l'écran).
      if (u.pathname === '/rest/v1/v_ibans_reconnus') return faux.ibansReconnus ? liste(filtre(faux.ibansReconnus, u, ['fournisseur_siren'])) : rep({ code: 'relation_inconnue', message: 'Table ou vue inconnue.' }, 404);
      if (u.pathname === '/action/reconnaitre_iban' && init.method === 'POST') {
        if (faux.retardReconnaissance) await new Promise((r) => { setTimeout(r, faux.retardReconnaissance); });
        if (faux.refusReconnaissance) return rep({ code: faux.refusReconnaissance.code, message: faux.refusReconnaissance.message ?? 'Refusé.' }, faux.refusReconnaissance.statut ?? 409);
        const fc = faux.factures.find((x) => x.id === corps.facture_id);
        if (!fc) return rep({ code: 'facture_introuvable', message: 'Facture introuvable.' }, 404);
        faux.ibansReconnus ??= [];
        faux.ibansReconnus.push({ id: `00000000-0000-4000-8000-00000000000${faux.ibansReconnus.length + 1}`, fournisseur_siren: fc.fournisseur_siren, fournisseur_tva_ue: null, iban_normalise: fc.iban_normalise, facture_id: fc.id, cree_le: '2026-12-15T10:00:00Z', cree_par: 'test@exemple.example', par_ou: 'ecran' });
        return rep({ ok: true, iban_reconnu_id: faux.ibansReconnus.at(-1).id, deja_reconnu: false });
      }
      if (u.pathname === '/action/retirer_iban_reconnu' && init.method === 'POST') {
        if (faux.refusReconnaissance) return rep({ code: faux.refusReconnaissance.code, message: faux.refusReconnaissance.message ?? 'Refusé.' }, faux.refusReconnaissance.statut ?? 409);
        faux.ibansReconnus = (faux.ibansReconnus ?? []).filter((x) => x.id !== corps.id);
        return rep({ ok: true, iban_reconnu_id: corps.id });
      }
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
      if (u.pathname === '/actions') {
        if (corps.action === 'rouvrir') { (faux.reprises ??= {})[f.id] = { facture_id: f.id, chantier_id: f.chantier_id, etablissement_id: f.etablissement_id }; ecrire(() => Object.assign(f, { statut: 'a_valider', date_decision: null, decide_par: null, chantier_id: null, etablissement_id: null })); return rep({ ok: true }); }
        if (corps.action === 'relier_chantier') { ecrire(() => { f.chantier_id = corps.chantier_id; }); return rep({ ok: true }); }
        if (corps.action === 'creer_chantier' && faux.refusCreationChantier) return rep({ ok: false, erreur: faux.refusCreationChantier }, 400);
        if (corps.action === 'creer_chantier') { faux.chantiers.push({ id: 'ch-neuf', nom: corps.nom, client: corps.client ?? null, adresse: corps.adresse ?? null, statut: corps.statut ?? 'en_preparation', code: corps.code ?? 'CH-9', archive: false }); return rep({ ok: true, chantier_id: 'ch-neuf' }); }
        if (corps.action === 'creer_agence') { faux.agences.push({ id: 'ag-neuve', fournisseur_id: 'fo1', siret: corps.siret ?? null, nom_agence: corps.nom_agence ?? null, ville: corps.ville ?? null, actif: true, fusionne_dans: null }); return rep({ ok: true, agence_id: 'ag-neuve', fournisseur_id: 'fo1', existait: false }); }
      }
      // A64 : marquer une facture de test (porte, 036). `marquageTest` : 'ok' (la base sait le faire) ; absent = action inconnue (base sans 036).
      if (u.pathname === '/action/marquer_test_facture' && init.method === 'POST') return marquageTest === 'ok' ? rep({ ok: true }) : rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
      // 07/12/2026 : « + Facture » passe d'abord par la porte ; sans réglage (`porteAjout`), l'espace garde n8n (webhook ci-dessous).
      if (u.pathname === '/action/achats_ajouter_facture') return rep(porteAjout ?? { ok: true, moteur: 'n8n' });
      if (u.pathname === '/ajout') return reponseAjout ? rep(reponseAjout.corps, reponseAjout.statut) : rep({ ok: true, facture_id: 'nouvelle', lecture: 'reussie', lignes_ecrites: true });
      return rep({ message: 'inconnu' }, 404);
    };
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai', email: 'test@exemple.example' } };
  }, { factures: lignesTable(), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, courriel: COURRIEL, lignesA1: LIGNES_A1, lectureEnPanne: false, refusValidation: '', listesEnPanne: false, reponseAjout: null, porteAjout: null, retardEcriture: 0, refusChangement: null, marquageTest: null, ibansFaux: null, fauxApresClic: null, ibansFauxEnPanne: false, ajouts: [], ibansReconnus: null, refusReconnaissance: null, retardReconnaissance: 0, ...options });
  // Le PDF fictif (ou un contenu illisible) est servi comme le ferait le stockage signé ; l'en-tête CORS laisse le lecteur le lire.
  await page.route('**/storage/v1/object/sign/**', (route) => route.fulfill({ status: 200, contentType: 'application/pdf',
    headers: { 'access-control-allow-origin': '*' }, body: options.pdfIllisible ? Buffer.from('ceci n’est pas un PDF') : pdfFictif(options.pagesPdf) }));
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
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
const surTelephone = (page) => estTelephone(page);
async function versVerifications(page) { if (surTelephone(page)) await page.locator('[data-onglet="verifications"]').click(); }

// ---------------------------------------------------------------- jeu de données de A2-3 (tout inventé)

const IBAN_NEUF = IBAN_E; // l'IBAN « nouveau » de la facture ; IBAN_D est l'IBAN habituel du fournisseur
const ligne = (id) => structuredClone(lignesTable().find((x) => x.id === id));
/** Une facture ajoutée au jeu : copie d'une facture du jeu, avec son identifiant, son numéro (normalisé) et ce qu'on change. */
const copie = (modele, id, numero, o = {}) => ({ ...ligne(modele), id, numero, numero_normalise: numero, ...o });
const IBAN_HABITUEL_6 = [1, 2, 3, 4, 5].map((i) => copie('h9', `hp${i}`, `FA-2026-02${i}`, { iban_normalise: IBAN_D, montant_ttc: 100 + i, date_facture: `2026-10-0${i}` }));
/** Point Q Matériaux : 6 factures acceptées au même IBAN habituel (h9 + 5), a1 porte un IBAN NOUVEAU, a1b (autre facture à valider du même fournisseur) le même IBAN nouveau. */
const NOUVEL_IBAN = () => ({
  remplacements: { a1: { iban_normalise: IBAN_NEUF }, h9: { iban_normalise: IBAN_D } },
  ajouts: [...IBAN_HABITUEL_6, copie('a1', 'a1b', 'FA-2026-0413', { iban_normalise: IBAN_NEUF, date_facture: '2026-11-22', lignes_etat: 'non_lues' })],
  ibansReconnus: [],
});
const ouvrirA1 = (page, o = {}) => ouvrirExaminer(page, 'a1', { ...NOUVEL_IBAN(), ...o });
const ligneIban = (page) => bloc(page, 'controles').locator('li.controle[data-controle="iban"]');
const aller = async (page, id) => {
  await page.evaluate((x) => { location.hash = `#/achatsfactures/examiner/${x}`; }, id);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`achatsfactures/examiner/${id}$`));
};
const appelsIban = (page) => page.evaluate(() => window.__appels.filter((a) => /^\/action\/(reconnaitre|retirer)_iban/.test(a.chemin)).map((a) => ({ nom: a.chemin.slice('/action/'.length), corps: a.corps })));
/** Capture du bloc « Nos contrôles », en mode sombre PUIS clair (le dessin existe dans les deux). */
async function deuxCaptures(page, nom, cible = null) {
  const zone = cible ?? bloc(page, 'controles');
  await zone.scrollIntoViewIfNeeded();
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await zone.screenshot({ path: `${DOSSIER}${nom}-${theme}.png`, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
}
/** Contraste (WCAG) d'un texte contre le fond effectif qui le porte. */
const contraste = (page, selecteur) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`élément absent : ${sel}`);
  const rgb = (c) => (c.match(/[\d.]+/g) ?? [0, 0, 0, 1]).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let fond = [255, 255, 255];
  for (let n = el; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] > 0.5) { fond = c.slice(0, 3); break; } }
  const t = lum(rgb(getComputedStyle(el).color)); const f = lum(fond);
  return (Math.max(t, f) + 0.05) / (Math.min(t, f) + 0.05);
}, selecteur);
/** Où est la ligne IBAN dans la fenêtre (haut) et de combien le document est défilé : la page ne doit pas repartir en haut. */
const position = (page) => page.evaluate(() => ({ hauteurPage: document.documentElement.scrollHeight, defile: Math.round(window.scrollY), haut: Math.round(document.querySelector('li.controle[data-controle="iban"]').getBoundingClientRect().top), fenetre: window.innerHeight }));

test('A23.1 avant le clic : l’avertissement orange, les deux IBAN masqués (jamais en entier), le nombre de factures et UN bouton « Je reconnais ce nouvel IBAN » (dessin bloc 2)', async ({ page }) => {
  await ouvrirA1(page);
  const iban = ligneIban(page);
  await expect(iban).toHaveAttribute('data-etat', 'alerte');
  await expect(iban).toContainText('IBAN différent de celui que ce fournisseur utilisait'); // la phrase d'avant, inchangée
  await expect(iban.locator('[data-role="iban-facture"]')).toHaveText('Sur cette facture : FR14 •••• •••• •••• 2606');
  await expect(iban.locator('[data-role="iban-habituel"]')).toHaveText('Habituel : FR76 •••• •••• •••• 0189, sur 6 factures qui comptent'); // Contrôles 1 (dessin page 10) : « qui comptent »
  const bouton = iban.locator('[data-action="reconnaitre-iban"]');
  await expect(bouton).toHaveCount(1);
  await expect(bouton).toHaveText('Je reconnais ce nouvel IBAN');
  const texte = await bloc(page, 'controles').innerText();
  expect(texte).not.toContain(IBAN_D); expect(texte).not.toContain(IBAN_NEUF); expect(texte).not.toMatch(/1234567890|0500013M/);
  await expect(iban.locator('[data-action="ne-plus-reconnaitre-iban"]')).toHaveCount(0);
  await deuxCaptures(page, 'A23-1-avant-le-clic');
});

test('A23.2 le clic envoie la facture seule ; la ligne passe au vert SANS remonter la page ; le bouton est remplacé par « Ne plus reconnaître cet IBAN » (dessin bloc 3)', async ({ page }) => {
  await ouvrirA1(page);
  await bloc(page, 'controles').scrollIntoViewIfNeeded();
  // A4 (FS-2) : avec un point à vérifier, la carte s'ouvre d'office sous la barre, en haut de la page : on fait défiler pour que la ligne IBAN monte près du haut.
  await page.evaluate(() => window.scrollBy(0, Math.max(0, document.querySelector('li.controle[data-controle="iban"]').getBoundingClientRect().top - 500))); // assez pour défiler, sans aller tout en bas de la page
  const avant = await position(page);
  expect(avant.defile).toBeGreaterThan(0);
  await ligneIban(page).locator('[data-action="reconnaitre-iban"]').click();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  expect(await appelsIban(page)).toEqual([{ nom: 'reconnaitre_iban', corps: { facture_id: 'a1' } }]); // aucun IBAN dans le corps
  await expect(ligneIban(page)).toContainText('IBAN reconnu le 15/12/2026 par toi');
  await expect(ligneIban(page).locator('[data-action="reconnaitre-iban"]')).toHaveCount(0);
  const lienInverse = ligneIban(page).locator('[data-action="ne-plus-reconnaitre-iban"]');
  await expect(lienInverse).toHaveText('Ne plus reconnaître cet IBAN');
  const apres = await position(page);
  expect(apres.defile).toBeGreaterThan(0); // la page ne repart pas en haut
  // Seule la hauteur du détail disparu peut se perdre (page défilée tout en bas) : 120 px, ou ce que la page a perdu en hauteur (A4 : la carte est en haut de page, la page est plus courte).
  expect(Math.abs(apres.defile - avant.defile)).toBeLessThanOrEqual(Math.max(120, avant.hauteurPage - apres.hauteurPage));
  expect(apres.haut).toBeGreaterThanOrEqual(0); expect(apres.haut).toBeLessThan(apres.fenetre); // la ligne reste sous les yeux
  await deuxCaptures(page, 'A23-2-apres-le-clic');
});

test('A23.3 une AUTRE facture du même fournisseur au même IBAN est verte à l’ouverture ; la liste se charge et l’alerte n’y compte toujours pas comme un point', async ({ page }, info) => {
  await ouvrirA1(page);
  await ligneIban(page).locator('[data-action="reconnaitre-iban"]').click();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  await aller(page, 'a1b');
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  await expect(ligneIban(page)).toContainText('IBAN reconnu le 15/12/2026 par toi');
  await expect(ligneIban(page).locator('[data-action="ne-plus-reconnaitre-iban"]')).toHaveCount(1);
  await deuxCaptures(page, 'A23-3-autre-facture-verte');
  // La liste : relue au retour, la facture reconnue y est présente avec sa pastille (l'IBAN reconnu ne compte plus comme avertissement).
  await page.evaluate(() => { location.hash = '#/achatsfactures/liste'; });
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  const carte = page.locator('article[data-facture="a1b"], tr[data-facture="a1b"]').first();
  await expect(carte).toBeVisible();
  await expect(carte).not.toContainText(/IBAN différent/);
  await carte.scrollIntoViewIfNeeded();
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await carte.screenshot({ path: `${DOSSIER}A23-3-liste-${theme}.png`, animations: 'disabled' });
  }
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  void info;
});

test('A23.4 « Ne plus reconnaître » : retour à l’orange, depuis TOUTE facture verte par reconnaissance (pas seulement celle du clic) ; le corps porte l’identifiant de la reconnaissance', async ({ page }) => {
  await ouvrirA1(page);
  await ligneIban(page).locator('[data-action="reconnaitre-iban"]').click();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  await aller(page, 'a1b'); // verte par la reconnaissance faite sur a1
  await ligneIban(page).locator('[data-action="ne-plus-reconnaitre-iban"]').click();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'alerte');
  await expect(ligneIban(page).locator('[data-action="reconnaitre-iban"]')).toHaveCount(1);
  expect((await appelsIban(page)).at(-1)).toEqual({ nom: 'retirer_iban_reconnu', corps: { id: '00000000-0000-4000-8000-000000000001' } });
  await aller(page, 'a1');
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'alerte'); // une seule reconnaissance par fournisseur et par IBAN : retirée pour toutes
});

test('A23.5 aucun bouton (ni lien) quand il n’y a rien à reconnaître : IBAN vide, masqué, partiel, clé fausse, SIRET non lu, rien à comparer, vu une seule fois, déjà connu (2 factures acceptées)', async ({ page }) => {
  let n = 0;
  /** Un fournisseur à part (SIREN inventé) : une facture à valider portant `iban`, et ses factures déjà acceptées portant `historique` (un IBAN chacune). */
  const cas = (nom, iban, historique = [], o = {}) => {
    n += 1;
    const siren = o.sansSiren ? null : `7${String(n).padStart(8, '0')}`;
    const f = copie('a12', nom, nom.toUpperCase(), { fournisseur: `Fournisseur ${nom}`, fournisseur_siren: siren, iban_normalise: iban, montant_ttc: 500 + n,
      extraction: { ...ligne('a12').extraction, iban, fournisseur: { nom: `Fournisseur ${nom}`, siret: siren ? `${siren}00018` : null, siren, adresse: null } } });
    const acceptees = historique.map((ib, i) => copie('h9', `${nom}-h${i}`, `${nom.toUpperCase()}-H${i}`, { fournisseur: `Fournisseur ${nom}`, fournisseur_siren: siren, iban_normalise: ib, montant_ttc: 10 + i, date_facture: `2026-09-0${i + 1}` }));
    return [f, ...acceptees];
  };
  const jeux = [
    ['vide', null, [IBAN_D]], ['masque', 'FR7630006000XXXXXXXXXXX189', [IBAN_D]], ['partiel', 'FR763000370866', [IBAN_D]], ['cle', 'FR7630006000011234567890188', [IBAN_D]],
    ['sanssiret', IBAN_D, [IBAN_D], { sansSiren: true }], ['rien', IBAN_D, []], ['uneseule', IBAN_E, [IBAN_E]], ['connu', IBAN_E, [IBAN_E, IBAN_E]],
  ];
  const ajouts = jeux.flatMap(([nom, iban, hist, o]) => cas(nom, iban, hist, o));
  await ouvrirExaminer(page, 'a1', { ajouts, ibansReconnus: [] });
  const ETAT_ATTENDU = { vide: 'indisponible', masque: 'indisponible', partiel: 'indisponible', cle: 'alerte', sanssiret: 'indisponible', rien: 'indisponible', uneseule: 'indisponible', connu: 'ok' };
  for (const [nom] of jeux) {
    await aller(page, nom);
    await expect(ligneIban(page)).toBeVisible();
    await expect(ligneIban(page).locator('[data-action="reconnaitre-iban"], [data-action="ne-plus-reconnaitre-iban"], [data-role="iban-geste"]'), `cas « ${nom} »`).toHaveCount(0);
    await expect(ligneIban(page), `cas « ${nom} »`).toHaveAttribute('data-etat', ETAT_ATTENDU[nom]);
  }
  await aller(page, 'connu');
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  await expect(ligneIban(page)).toContainText('IBAN déjà utilisé sur 2 factures de ce fournisseur qui comptent'); // Contrôles 1 : « qui comptent »
});

test('A23.6 erreur de la porte : message sobre sous le bouton, bouton de nouveau actif, l’avertissement reste orange (refus connu, puis panne inconnue)', async ({ page }) => {
  await ouvrirA1(page, { refusReconnaissance: { code: 'fournisseur_non_identifie', message: 'Texte du serveur.' } });
  const iban = ligneIban(page);
  await iban.locator('[data-action="reconnaitre-iban"]').click();
  await expect(iban.locator('[data-role="iban-erreur"]')).toHaveText('Le fournisseur de cette facture n’est pas identifié : corrige son numéro avant de reconnaître l’IBAN.');
  await expect(iban).toHaveAttribute('data-etat', 'alerte');
  await expect(iban.locator('[data-action="reconnaitre-iban"]')).toBeEnabled();
  await expect(iban.locator('[data-action="reconnaitre-iban"]')).toHaveText('Je reconnais ce nouvel IBAN');
  await deuxCaptures(page, 'A23-6-erreur-refus');
  await page.evaluate(() => { window.__faux.refusReconnaissance = { code: 'panne_inconnue', statut: 500 }; });
  await iban.locator('[data-action="reconnaitre-iban"]').click();
  await expect(iban.locator('[data-role="iban-erreur"]')).toHaveText('Impossible d’enregistrer. Réessaie.');
  await expect(iban).toHaveAttribute('data-etat', 'alerte');
  await page.evaluate(() => { window.__faux.refusReconnaissance = null; });
  await iban.locator('[data-action="reconnaitre-iban"]').click(); // après l'erreur, le geste est de nouveau possible
  await expect(iban).toHaveAttribute('data-etat', 'ok');
  await expect(iban.locator('[data-role="iban-erreur"]')).toHaveCount(0);
});

test('A23.7 double clic : un seul appel (bouton éteint et occupé, libellé inchangé pendant l’appel : AM2)', async ({ page }) => {
  await ouvrirA1(page, { retardReconnaissance: 700 });
  const bouton = ligneIban(page).locator('[data-action="reconnaitre-iban"]');
  await bouton.dblclick();
  await expect(ligneIban(page).locator('[data-action="reconnaitre-iban"]')).toHaveText('Je reconnais ce nouvel IBAN');   // AM2 : le libellé ne change pas
  await expect(ligneIban(page).locator('[data-action="reconnaitre-iban"]')).toBeDisabled();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  expect((await appelsIban(page)).filter((a) => a.nom === 'reconnaitre_iban')).toHaveLength(1);
});

test('A23.8 « Accepter » reste actif avant ET après ; la synthèse ne compte plus l’IBAN ; une personne ou une date illisible devient « – ⓘ » avec sa bulle', async ({ page }) => {
  await ouvrirA1(page);
  const accepter = bloc(page, 'decision').locator('[data-action="accepter"]');
  await expect(accepter).toBeEnabled();
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).toContainText('1 point à vérifier'); // Contrôles 1 : l'IBAN différent compte comme un point (plus d'« avertissement » à part)
  await ligneIban(page).locator('[data-action="reconnaitre-iban"]').click();
  await expect(ligneIban(page)).toHaveAttribute('data-etat', 'ok');
  await expect(accepter).toBeEnabled();
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).not.toContainText('avertissement');
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).not.toContainText('à vérifier');
});

test('A23.8b une reconnaissance sans adresse lisible (« par … ») et sans date : « – ⓘ » et sa bulle ouverte, jamais « Invalid Date » ni un prénom inventé', async ({ page }) => {
  const reconnues = [{ id: '00000000-0000-4000-8000-0000000000a1', fournisseur_siren: '500000005', fournisseur_tva_ue: null, iban_normalise: IBAN_NEUF, facture_id: 'a1', cree_le: null, cree_par: 'inconnu', par_ou: 'ecran' }];
  await ouvrirA1(page, { ibansReconnus: reconnues });
  const iban = ligneIban(page);
  await expect(iban).toHaveAttribute('data-etat', 'ok');
  await expect(iban.locator('[data-role="donnee-manquante"]')).toHaveCount(2);
  const texte = await iban.innerText();
  expect(texte).not.toMatch(/Invalid Date|undefined|null/);
  const manque = iban.locator('[data-role="donnee-manquante"]').last();
  await manque.locator('button[data-role="info"]').click();
  await expect(manque.locator('[role="tooltip"]')).toHaveText('La personne qui a reconnu cet IBAN n’est pas connue.');
  await deuxCaptures(page, 'A23-8-bulle-adresse-absente');
});

test('A23.9 aucun prénom dans ce que montre la ligne ; textes lisibles en clair ET en sombre (contraste d’au moins 4,5)', async ({ page }) => {
  await ouvrirA1(page);
  const iban = ligneIban(page);
  await expect(iban.locator('[data-action="reconnaitre-iban"]')).toBeVisible();
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(500); // les couleurs se fondent d'un thème à l'autre
    expect(await contraste(page, '.controle-iban-ligne'), `détail, thème ${theme}`).toBeGreaterThanOrEqual(4.5);
    expect(await contraste(page, '[data-action="reconnaitre-iban"]'), `bouton, thème ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(await iban.innerText()).not.toMatch(PRENOMS);
  await iban.locator('[data-action="reconnaitre-iban"]').click();
  await expect(iban).toHaveAttribute('data-etat', 'ok');
  for (const theme of ['sombre', 'clair']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.waitForTimeout(500);
    expect(await contraste(page, '[data-action="ne-plus-reconnaitre-iban"]'), `lien, thème ${theme}`).toBeGreaterThanOrEqual(4.5);
    expect(await contraste(page, '[data-role="iban-reconnu-phrase"]'), `phrase, thème ${theme}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(await iban.innerText()).not.toMatch(PRENOMS);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
});

test('A23.10 vue des IBAN reconnus illisible (migration pas installée) ou base Supabase : aucun bouton, le contrôle reste celui d’aujourd’hui', async ({ page }) => {
  await ouvrirA1(page, { ibansReconnus: null }); // la base répond « vue inconnue »
  let iban = ligneIban(page);
  await expect(iban).toHaveAttribute('data-etat', 'alerte');
  await expect(iban).toContainText('IBAN différent de celui que ce fournisseur utilisait');
  await expect(iban.locator('[data-role="iban-geste"], [data-action="reconnaitre-iban"], [data-role="iban-facture"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  expect(await appelsIban(page)).toEqual([]);
});

test('A23.10b base Supabase : aucun bouton et aucune lecture de la vue ; le contrôle reste celui d’aujourd’hui', async ({ page }) => {
  await ouvrirA1(page, { adresseBase: https('abcdefghijklmnop.supabase.co'), ibansReconnus: [] });
  const iban = ligneIban(page);
  await expect(iban).toHaveAttribute('data-etat', 'alerte');
  await expect(iban.locator('[data-role="iban-geste"], [data-action="reconnaitre-iban"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/v_ibans_reconnus').length)).toBe(0);
});

