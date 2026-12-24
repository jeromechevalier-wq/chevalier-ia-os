// Module Achats « Factures » (25/11/2026, PR 8b) : la page EXAMINER et « + Facture ». Un test par critère (le nom commence par son numéro). Aucun réseau réel : la base, le stockage et les webhooks sont un faux réseau
// posé par le crochet de test `window.__accesBase` (émulateurs seulement), plus une route qui sert un PDF fictif fabriqué ici. Fausses données : tests/_donnees-achatsfactures.js (aucune vraie identité).
//  E1 ouverture depuis la liste : PDF, champs, lignes, contrôles (PR A d'Achats : plus de score ni de message d'e-mail) ; E2 « Nos contrôles anti-arnaque » ; E3 accepter (agence proposée par le SIRET) ; E4 refuser un doublon, le refus du
//  serveur garde la fenêtre ouverte ; E5 accepter malgré une alerte exige un motif ; E6 relier et rouvrir une facture décidée ; E7 cas vides et cas d'erreur (introuvable, lecture en panne, PDF illisible, sans courriel) ;
//  E8 « + Facture » ; 2a/2b facture déjà ajoutée (message daté, lien vers la fiche existante, rien en double) ; 2c nouveau scan d'une facture « à valider » (succès « déjà connue », liste rechargée) ; E9 téléphone (une page à la fois) et thème sombre, sans défilement horizontal ; E10 séparateur au clavier.
// Captures dans tests/e2e/captures/achatsfactures/ (non commitées), une par état, nommée avec le projet : ordinateur ou telephone.
import { fileURLToPath } from 'node:url';
import { writeFile } from 'node:fs/promises';
import { test, expect, connecter, ecrireDocument, estTelephone, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { listeComplete, IBAN_D, IBAN_E } from '../_donnees-achatsfactures.js';
import { rejeter } from './_rejet.js';

const DOSSIER = fileURLToPath(new URL('./captures/achatsfactures/', import.meta.url));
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
  await page.addInitScript(({ factures, chantiers, agences, fournisseurs, courriel, lignesA1, lectureEnPanne, refusValidation, listesEnPanne, reponseAjout, porteAjout, retardEcriture, refusChangement, marquageTest, ibansFaux, fauxApresClic, ibansFauxEnPanne, reprises, repriseEnPanne, remplacements }) => {
    const faux = { reprises, repriseEnPanne, factures: structuredClone(factures), chantiers: structuredClone(chantiers), agences: structuredClone(agences), fournisseurs, refusValidation, lectureEnPanne, listesEnPanne, retardEcriture, refusChangement, ibansFaux, fauxApresClic, ibansFauxEnPanne };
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
      if (u.pathname === '/rest/v1/factures' && u.searchParams.get('id')?.startsWith('eq.')) window.__lecturesFiche = (window.__lecturesFiche ?? 0) + 1; // la fiche seule (pas les nombres du menu)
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
        if (faux.latenceAction) await new Promise((r) => { setTimeout(r, faux.latenceAction); }); // AM2 : un faux réseau lent, réglé après le chargement (`window.__faux.latenceAction`, en ms)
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
    window.__accesBase = { fetchImpl, jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' } };
  }, { factures: lignesTable(), chantiers: CHANTIERS, agences: AGENCES, fournisseurs: FOURNISSEURS, courriel: COURRIEL, lignesA1: LIGNES_A1, lectureEnPanne: false, refusValidation: '', listesEnPanne: false, reponseAjout: null, porteAjout: null, retardEcriture: 0, refusChangement: null, marquageTest: null, ibansFaux: null, fauxApresClic: null, ibansFauxEnPanne: false, ...options });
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
  await page.evaluate((x) => { location.hash = `#/achatsfactures/examiner/${x}`; }, id); // le clic d'une ligne ouvre l'onglet du fournisseur (factures-onglets.spec.js) ; ici, la fiche seule
  await expect(page).toHaveURL(new RegExp(`achatsfactures/examiner/${id}$`));
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
}
const bloc = (page, nom) => page.locator(`[data-bloc="${nom}"]`);
/** Photo de « Nos contrôles ». La page est redessinée une fois quand les flèches « précédente / suivante » arrivent (voulu) : si le bloc est remplacé pendant la photo, elle est reprise sur le nouveau. */
const photoControles = (page, options) => expect(async () => { await bloc(page, 'controles').screenshot({ ...options, timeout: 5000 }); }).toPass({ timeout: 20000 });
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
/** LF-a : mots de stockage jamais montrés (mots ENTIERS, lettres accentuées comprises : « Chargement » ne compte pas). */
const MOTS_CACHES = /(?<!\p{L})(frais|charges?)(?!\p{L})/iu;
test('SIA-6 (LF-a A-1) les lignes d\'article portent l\'étiquette grise « Article » ; la ligne qui n\'en est pas un n\'a rien (ni « Frais », ni ⓘ, ni bouton) et compte toujours dans la facture', async ({ page }, info) => {
  await page.addInitScript(() => { window.__naturesE2E = { nature: 'frais', origine: 'regle', raison: 'libellé de frais : « port »' }; });
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  const lignes = bloc(page, 'lignes');
  await expect(lignes.locator('tbody tr')).toHaveCount(3); // la ligne reste sur sa facture, comptée dans le total
  await expect(lignes.locator('[data-role="etiquette-article"]')).toHaveCount(2);
  await expect(lignes.locator('tbody tr[data-ligne="1"] [data-role="etiquette-article"]')).toHaveText('Article');
  await expect(lignes.locator('tbody tr[data-ligne="3"] [data-role="etiquette-article"]')).toHaveText('Article');
  await expect(lignes.locator('tbody tr[data-ligne="2"] [data-role="etiquette-article"]')).toHaveCount(0);
  await expect(lignes.locator('[data-role="nature-ligne"], [data-action="cest-un-article"], [data-role="etat-etiquettes"]')).toHaveCount(0);
  expect(await lignes.innerText()).not.toMatch(MOTS_CACHES);
  await capturer(page, info, 'SIA-6-etiquette-article');
});

test('SIA-7 (LF-a A-2) lignes reliées à aucun article, ou vue des étiquettes illisible : aucune étiquette ET la ligne « Étiquette « Article » : – ⓘ » avec sa bulle', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  const lignes = bloc(page, 'lignes');
  await expect(lignes.locator('tbody tr')).toHaveCount(3);
  await expect(lignes.locator('[data-role="etiquette-article"], [data-role="nature-ligne"]')).toHaveCount(0);
  await expect(lignes.locator('[data-role="etat-etiquettes"] [role="tooltip"]')).toHaveText('Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.');
  await page.evaluate(() => { window.__naturesE2E = null; location.hash = '#/achatsfactures/liste'; });
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; });
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(bloc(page, 'lignes').locator('[data-role="etat-etiquettes"] [role="tooltip"]')).toHaveText('Les étiquettes n’ont pas pu être lues : recharge la page.');
  await expect(bloc(page, 'lignes').locator('[data-role="etiquette-article"]')).toHaveCount(0);
});

test('E1 un clic sur une carte ouvre l\'Examiner : PDF dessiné, champs, trois lignes et contrôles (ni score, ni message d\'e-mail)', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1');
  await expect(page.getByRole('heading', { name: 'Point Q Matériaux', level: 1 })).toBeVisible();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  await capturer(page, info, 'E1-examiner-pdf');
  await versVerifications(page);
  await expect(bloc(page, 'champs').locator('[data-champ="numero"]')).toContainText('FA-2026-0412');
  await expect(bloc(page, 'champs').locator('[data-champ="ttc"]')).toContainText(/1\s?541,40/);
  await expect(bloc(page, 'lignes').locator('tbody tr')).toHaveCount(3);
  // B9 (règle du 02/12/2026) : plus aucun « — » dans les champs ni dans les lignes. PR A d'Achats (A.5) : plus de ligne « Envoyée par » ; le « – ⓘ » d'une case vide est vu sur une facture sans numéro (test B9 ci-dessous).
  await expect(bloc(page, 'champs').locator('[data-champ="expediteur"]')).toHaveCount(0);
  expect(await bloc(page, 'champs').innerText()).not.toMatch(/Envoyée par|—/);
  // Facture sans aucune remise : pas de colonne « Remise » (décision du 07/12/2026), donc aucun ⓘ par ligne non plus.
  await expect(bloc(page, 'lignes').locator('td[data-libelle="Remise"]')).toHaveCount(0);
  // LF-a : les cases du tableau n'ont aucun « – ⓘ » ; le seul est celui de la ligne « Étiquette « Article » » (lignes de ce faux reliées à aucun article).
  await expect(bloc(page, 'lignes').locator('table [data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(bloc(page, 'lignes').locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(bloc(page, 'lignes').locator('[data-role="etat-etiquettes"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await bloc(page, 'lignes').scrollIntoViewIfNeeded();
  await capturer(page, info, 'B9-facture-champs');
  // A.4 / A.9 (PR A d'Achats) : ni barre « Score de confiance », ni bloc « Message de l'expéditeur », même pour une facture arrivée par e-mail.
  await expect(page.locator('.score-barre')).toHaveCount(0);
  await expect(page.getByText(/Score de confiance|\/ 100/)).toHaveCount(0);
  await expect(bloc(page, 'message')).toHaveCount(0);
  await expect(page.getByText('Message de l’expéditeur')).toHaveCount(0);
  await expect(bloc(page, 'controles').locator('li.controle[data-etat]')).toHaveCount(9); // B1a : + « Agence du fournisseur » ; 22/12/2026 (Contrôles 1) : + « Numéro et date » ; 13/12/2026 : + « Doublon probable (même contenu) » ; PR A d'Achats : « Adresse d'envoi » retiré ; 12/12/2026 : un seul contrôle d'IBAN (plus d'« IBAN partagé »)
  await expect(bloc(page, 'controles').locator('li.controle-bientot')).toHaveCount(0);
  await expect(page.getByText(/aide, pas une garantie|Compte bancaire :|Bientôt/)).toHaveCount(0); // 07/12/2026 : retirés
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'E1-examiner-verifications');
  // L'adresse du PDF vient de la base (lien signé) : aucune adresse écrite dans la page.
  expect((await appelsVers(page, '/storage/v1/object/sign/factures/espace-essai/a1.pdf')).length).toBeGreaterThan(0);
});

// 07/12/2026 : facture venue du Courrier pas encore lue, ouverte : le haut de la page dit « Lecture en cours » (neutre, pas une alerte rouge) ou « Pas lue » (rouge), les cases vides expliquent.
const VIDE_COURRIER = { fournisseur: null, numero: null, numero_normalise: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, extraction: null, extraction_erreur: 'lecture non branchée' };
test('LC-examiner-1 en cours : le haut de la page dit « Lecture en cours » (ton neutre) et chaque case vide explique pourquoi', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a3', { remplacements: { a3: { ...VIDE_COURRIER, created_at: new Date(Date.now() - 2 * 60 * 1000).toISOString() } } });
  await versVerifications(page);
  const mot = page.locator('[data-role="probleme-lecture"]');
  await expect(mot).toContainText('Lecture en cours');
  await expect(mot).not.toHaveClass(/erreur/);
  await expect(mot).toHaveClass(/aide/);
  await attendreTiretInfo(bloc(page, 'champs').locator('[data-champ="numero"]'), 'Lecture en cours : le contenu de cette facture arrive en une à deux minutes (un peu plus si beaucoup de factures arrivent ensemble).');
  await capturer(page, info, 'LC-examiner-1-lecture-en-cours');
});

test('LC-examiner-2 pas lue : au bout du délai, « Cette facture n’a pas été lue » en rouge, avec quoi faire', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a3', { remplacements: { a3: { ...VIDE_COURRIER, created_at: new Date(Date.now() - 9 * 60 * 60 * 1000).toISOString() } } });
  await versVerifications(page);
  const mot = page.locator('[data-role="probleme-lecture"]');
  await expect(mot).toContainText('Cette facture n’a pas été lue');
  await expect(mot).toHaveClass(/erreur/);
  await expect(mot).toContainText('complète-la à la main');
  await attendreTiretInfo(bloc(page, 'champs').locator('[data-champ="numero"]'), 'Pas lue : la lecture automatique de cette facture n’a pas abouti. Regarde le PDF et complète-la à la main.');
  await capturer(page, info, 'LC-examiner-2-pas-lue');
});

// 08/12/2026 : la fiche « Lecture en cours » se met à jour toute seule. Horloge du navigateur avancée à la main (page.clock) ; captures de 900 px hors du dépôt si CAPTURES_LECTURE est donné.
const photo = async (page, nom) => { if (process.env.CAPTURES_LECTURE) await page.screenshot({ path: `${process.env.CAPTURES_LECTURE}/${nom}.png`, clip: { x: 540, y: 0, width: 900, height: 620 }, animations: 'disabled' }); };
const enLecture = () => ({ a2: { extraction_erreur: 'lecture non branchée', created_at: new Date().toISOString() } });
const finirLecture = (page) => page.evaluate(() => Object.assign(window.__faux.factures.find((x) => x.id === 'a2'), { extraction_erreur: null, numero: 'FA-LUE-0001' }));

test('1 lecture en cours : un rond qui tourne, la fiche se met à jour toute seule sans perdre le chantier ni l’agence choisis', async ({ page }) => {
  await page.clock.install();
  await ouvrirExaminer(page, 'a2', { remplacements: enLecture() });
  await page.evaluate(() => { window.__marqueLecture = 'meme-page'; });
  const mot = page.locator('[data-role="probleme-lecture"]');
  await expect(mot).toContainText('Lecture en cours');
  await expect(mot).not.toContainText(/[Rr]echarge/);
  await expect(mot.locator('[data-role="rond-lecture"]')).toHaveCSS('animation-name', 'rond-lecture');
  const decision = bloc(page, 'decision');
  const numero = bloc(page, 'champs').locator('[data-champ="numero"]');
  await decision.getByRole('combobox', { name: /Chantier/ }).click();
  await page.getByRole('option', { name: /Villa Orvaline/ }).click();
  const agence = await bloc(page, 'champs').locator('[data-role="case-agence"]').innerText();
  await photo(page, '1-lecture-en-cours');
  await decision.getByRole('combobox', { name: /Chantier/ }).focus();
  await finirLecture(page);
  await page.clock.fastForward(11_000); // le curseur est dans un champ : la page n'est pas redessinée sous les doigts
  await expect(mot).toContainText('Lecture en cours');
  await page.locator('h1').click();
  await page.clock.fastForward(11_000);
  await expect(numero).toContainText('FA-LUE-0001');
  await expect(mot).toHaveCount(0);
  await expect(decision.getByRole('combobox', { name: /Chantier/ })).toHaveValue(/Villa Orvaline/);
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"]')).toContainText(agence);
  expect(await page.evaluate(() => window.__marqueLecture)).toBe('meme-page');
  await photo(page, '2-lecture-finie');
});

test('1 lecture longue : après 5 minutes « La lecture prend plus de temps que prévu » et « Vérifier » ; plus de lecture de la fiche ensuite', async ({ page }) => {
  await page.clock.install();
  await ouvrirExaminer(page, 'a2', { remplacements: enLecture() });
  const mot = page.locator('[data-role="probleme-lecture"]');
  await expect(mot).toContainText('Lecture en cours');
  const lectures = () => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/rest/v1/factures').length);
  // Un tour = la fiche est relue, puis suivi-lecture.js repose son minuteur (ou les 5 minutes sont passées) : on attend CE signal avant d'avancer l'horloge, jamais un délai réel (sur une machine lente, un tour était perdu).
  // L'horloge est arrêtée pendant ces tours : laissée en marche, elle peut revenir en arrière juste après une avance (vu le 22/12/2026 : 10 s perdues, donc un tour).
  const debut = await page.evaluate(() => {
    const poser = window.setTimeout;
    window.__toursLecture = 0;
    window.setTimeout = (f, ms, ...reste) => { if (new Error().stack.includes('/suivi-lecture.js')) window.__toursLecture += 1; return poser(f, ms, ...reste); };
    return Date.now();
  });
  const etat = () => page.evaluate(() => ({ tours: window.__toursLecture, lectures: window.__lecturesFiche ?? 0,
    longue: document.querySelector('[data-role="probleme-lecture"]')?.textContent.includes('La lecture prend plus de temps que prévu') ?? false }));
  await page.clock.pauseAt(debut + 5000);
  let longue = false;
  for (let i = 0; i < 30 && !longue; i += 1) {
    const avant = await etat();
    await page.clock.fastForward(10_000);
    await expect.poll(async () => { const e = await etat(); longue = e.longue; return e.lectures > avant.lectures && (e.longue || e.tours > avant.tours); }, { message: `tour ${i + 1} : la fiche est relue` }).toBe(true);
  }
  expect(await page.evaluate(() => Date.now()) - debut).toBeGreaterThan(4.5 * 60_000); // jamais avant 5 minutes de lecture (le suivi a commencé un peu avant `debut`)
  await expect(mot).toContainText('La lecture prend plus de temps que prévu');
  await expect(mot.locator('[data-role="rond-lecture"]')).toHaveCount(0);
  await photo(page, '3-lecture-longue');
  const arret = await lectures();
  await page.clock.fastForward(60_000);
  await page.waitForTimeout(300);
  expect(await lectures() - arret).toBeLessThanOrEqual(1); // seul le nombre du menu est encore relu
  await page.clock.resume();
  await finirLecture(page);
  await mot.locator('[data-action="verifier-lecture"]').click();
  await expect(bloc(page, 'champs').locator('[data-champ="numero"]')).toContainText('FA-LUE-0001');
});

test('2 le nombre « Factures en cours » du menu suit la base toutes les minutes', async ({ page }) => {
  await page.clock.install();
  await ouvrirExaminer(page, 'a1');
  const entree = page.locator('a.menu-entree', { has: page.locator('[data-cle="achats.factures-a-examiner"]') });
  await expect(entree).toHaveAttribute('data-compteur', /^\d+$/);
  const avant = Number(await entree.getAttribute('data-compteur'));
  await page.evaluate(() => { const f = window.__faux.factures; f.push({ ...f.find((x) => x.id === 'a1'), id: 'neuve', archivee_le: null }); });
  await page.clock.fastForward(61_000);
  await expect(entree).toHaveAttribute('data-compteur', String(avant + 1));
});

test('E2 « Nos contrôles anti-arnaque » (10 contrôles depuis « Bons de livraison », 179 ; plus d\'adresse d\'envoi) ; aucun bouton « Voir le courriel complet » (PR A d\'Achats, A.9)', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  await expect(page.getByRole('button', { name: 'Voir le courriel complet' })).toHaveCount(0);
  await bloc(page, 'controles').getByRole('button', { name: 'Nos contrôles anti-arnaque' }).click();
  await expect(page.getByRole('dialog')).toContainText('Orange ou rouge : à regarder. Rien n’est bloqué.'); // Contrôles 1 (22/12/2026) : l'en-tête ne parle plus de motif
  await expect(page.getByRole('dialog')).toContainText('Obligatoire : numéro et date, total de la facture, SIREN du fournisseur, destinataire, agence du fournisseur, lignes.');
  await expect(page.getByRole('dialog').locator('[data-controle="bons_deja_factures"]')).toHaveCount(1); // lot 2 des bons de livraison (179) : + « Bons de livraison »
  await expect(page.getByRole('dialog').locator('[data-controle]')).toHaveCount(10);
  await expect(page.getByRole('dialog')).not.toContainText('Adresse d’envoi');
  await capturer(page, info, 'E2-nos-controles');
  await page.getByRole('dialog').locator('.dialogue-pied').getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('B9 facture sans numéro : la case vide montre « – » + ⓘ avec sa bulle (règle du 02/12/2026), toujours aucun « Envoyée par »', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a3');
  await versVerifications(page);
  await attendreTiretInfo(bloc(page, 'champs').locator('[data-champ="numero"]'), 'Non lu sur la facture.');
  await expect(bloc(page, 'champs').locator('[data-champ="expediteur"]')).toHaveCount(0);
  await bloc(page, 'champs').locator('[data-champ="numero"] button[data-role="info"]').hover();
  await capturer(page, info, 'B9-facture-champs-tiret-info');
});

test('A1-11 E3 accepter (par la porte, zéro webhook) : l\'agence est proposée d\'après le SIRET, le corps envoyé n\'a ni identité ni champ en trop', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"]')).toContainText(/Point Q Matériaux/);
  await capturer(page, info, 'E3-decision');
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  const corps = await decisionsPorte(page);
  expect(corps).toHaveLength(1);
  expect(corps[0]).toEqual({ facture_id: 'a1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1' });
  expect([...await appelsVers(page, '/validation'), ...await appelsVers(page, '/actions')], 'A1-11 : zéro webhook').toEqual([]);
  await expect(bloc(page, 'decision').locator('[data-role=\"decision-prise\"]')).toHaveCount(0); // A4 : la carte « Décision » est retirée
});

test('A21-3 après une décision dans l\'Examiner, le nombre jaune « Factures en cours » du menu baisse tout de suite', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  const entreeMenu = page.locator('.menu .menu-entree[data-chemin="achatsfactures/liste/a-examiner"]');
  await expect(entreeMenu).not.toHaveAttribute('data-compteur', '');
  const avant = Number(await entreeMenu.getAttribute('data-compteur'));
  expect(avant).toBeGreaterThan(0);
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(entreeMenu).toHaveAttribute('data-compteur', String(avant - 1));
});

test('A1-13 E4 rejeter un doublon (spec 10, PR 10c) : si le serveur refuse, la fenêtre reste ouverte avec son message et la saisie', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a14', { refusValidation: 'Cette facture a déjà été traitée par une autre personne.' });
  await versVerifications(page);
  const fenetre = await rejeter(page, { zone: bloc(page, 'decision'), motif: 'doublon', phrase: '' });
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('Le rejet n’a pas pu être enregistré. Réessaie.');
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('déjà été traitée par une autre personne');
  await expect(fenetre).toBeVisible(); // la fenêtre reste ouverte, le motif est gardé
  await expect(fenetre.locator('input[data-motif="doublon"]')).toBeChecked();
  await capturer(page, info, 'E4-refus-serveur');
  await page.evaluate(() => { window.__faux.refusValidation = ''; });
  await fenetre.getByRole('button', { name: 'Rejeter la facture' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a14').statut)).toBe('refusee');
  const corps = (await appelsPorte(page)).filter((a) => a.chemin === '/action/rejeter_facture').map((a) => a.corps);
  expect(corps.at(-1)).toMatchObject({ facture_id: 'a14', motif_type: 'doublon', phrase: null, ancien_statut_vu: 'a_valider' });
  await expect(page).not.toHaveURL(/examiner\/a14$/); // la facture suivante (ou la liste) s'ouvre
});

/** a2 avec un numéro relu sur l'image de la facture : seule alerte « orange » qui reste côté SIRET depuis que l'annuaire n'est plus consulté (12/12/2026). */
const A2_RELU_SUR_IMAGE = () => ({ ...listeComplete().find((f) => f.id === 'a2').extraction, avertissements: ['identite_completee_par_image'] });

test('E5 accepter malgré une alerte : le bouton attend un motif d\'au moins 3 caractères, qui part avec les alertes', async ({ page }) => {
  await ouvrirExaminer(page, 'a2', { remplacements: { a2: { extraction: A2_RELU_SUR_IMAGE() } } }); // numéro relu sur l'image : alerte orange (12/12/2026 : l'annuaire n'en donne plus)
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-role="alertes-decision"]')).toBeVisible();
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"]')).toContainText(/Loxbel Location/); // proposée d'après le SIRET
  await expect(decision.locator('[data-action="accepter"]')).toBeDisabled();
  await decision.locator('[data-champ="motif-acceptation"]').fill('ok');
  await expect(decision.locator('[data-action="accepter"]')).toBeDisabled();
  await decision.locator('[data-champ="motif-acceptation"]').fill('Vérifié avec le fournisseur par téléphone');
  await expect(decision.locator('[data-action="accepter"]')).toBeEnabled();
  await decision.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  const corps = (await decisionsPorte(page))[0];
  expect(corps.etablissement_id).toBe('ag2');
  expect(corps.motif).toBe('Vérifié avec le fournisseur par téléphone');
  expect(corps.alertes.length).toBeGreaterThan(0);
});

test('C2-1 IBAN différent de celui des factures acceptées : UNE ligne orange, « Accepter » simple (pas « malgré les alertes »), aucun champ motif, l’envoi ne porte ni alerte IBAN ni motif', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: { iban_normalise: IBAN_E }, h9: { iban_normalise: IBAN_D } } }); // la facture h9, acceptée, du même fournisseur porte un autre IBAN
  await versVerifications(page);
  const controle = bloc(page, 'controles').locator('li.controle', { hasText: 'IBAN' }).first();
  await expect(controle).toBeVisible();
  await expect(controle).toHaveAttribute('data-etat', 'alerte');
  await expect(controle).toContainText('IBAN différent de celui que ce fournisseur utilisait');
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).toContainText('1 point à vérifier'); // Contrôles 1 (22/12/2026) : plus de partie « avertissement » à part, l'IBAN compte comme un point (toujours sans motif)
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-action="accepter"]')).toHaveText(/^\s*Accepter\s*$/);
  await expect(decision.locator('[data-champ="motif-acceptation"]')).toHaveCount(0);
  await expect(decision.locator('[data-action="accepter"]')).toBeEnabled();
  await bloc(page, 'controles').scrollIntoViewIfNeeded();
  await photoControles(page, { path: `${DOSSIER}C2-1-iban-different-${info.project.name}.png` });
  await decision.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  const corps = (await decisionsPorte(page))[0];
  expect(corps.motif ?? null).toBeNull();
  expect((corps.alertes ?? []).some((a) => /iban/i.test(a.code ?? ''))).toBe(false);
  expect(await page.evaluate(() => window.__appelsRetires ?? [])).toEqual([]); // plus rien n'appelle les endpoints IBAN retirés
});

test('C2-3 clé de contrôle incorrecte (clé fausse, souvent mal lu) : UNE ligne orange en information, « Accepter » simple, aucun champ motif, l’envoi ne porte ni alerte IBAN ni motif (décision du 12/12/2026)', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: { iban_normalise: 'FR7630006000011234567890188' }, h9: { iban_normalise: IBAN_D } } });
  await versVerifications(page);
  const controle = bloc(page, 'controles').locator('li.controle', { hasText: 'IBAN' }).first();
  await expect(controle).toBeVisible();
  await expect(controle).toHaveAttribute('data-etat', 'alerte');
  await expect(controle).toContainText('Clé de contrôle de l’IBAN incorrecte : comparer avec le PDF');
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).toContainText('1 point à vérifier'); // Contrôles 1 (22/12/2026) : plus de partie « avertissement » à part, l'IBAN compte comme un point (toujours sans motif)
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-action="accepter"]')).toHaveText(/^\s*Accepter\s*$/);
  await expect(decision.locator('[data-champ="motif-acceptation"]')).toHaveCount(0);
  await bloc(page, 'controles').scrollIntoViewIfNeeded();
  await photoControles(page, { path: `${DOSSIER}C2-3-iban-invalide-${info.project.name}.png` });
  await decision.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  const corps = (await decisionsPorte(page))[0];
  expect(corps.motif ?? null).toBeNull();
  expect((corps.alertes ?? []).some((a) => /iban/i.test(a.code ?? ''))).toBe(false);
});

test('C2-2 premier IBAN d’un fournisseur (aucune facture acceptée avec IBAN) : ligne grise « rien à comparer », aucun avertissement, aucun motif', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a13');
  await versVerifications(page);
  const controle = bloc(page, 'controles').locator('li.controle', { hasText: 'IBAN' }).first();
  await expect(controle).toHaveAttribute('data-etat', 'indisponible');
  await expect(controle).toContainText('Aucun IBAN sur ses factures qui comptent : rien à comparer'); // Contrôles 1 : « qui comptent »
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).not.toContainText('avertissement');
  // Contrôles 1 (décision prise seul n° 12) : a13 a ses lignes non lues, qui demandent désormais un motif ; l'IBAN, lui, n'en demande toujours aucun.
  const motifs = bloc(page, 'decision').locator('[data-role="alertes-decision"]');
  await expect(motifs).toContainText('Lignes non lues : obligatoire');
  await expect(motifs).not.toContainText('IBAN');
  await bloc(page, 'controles').scrollIntoViewIfNeeded();
  await photoControles(page, { path: `${DOSSIER}C2-2-premier-iban-${info.project.name}.png` });
});

test('A1-11 E6 FS-7 facture décidée (par la porte) : relier à un chantier ; plus de « Rouvrir la facture »', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1');
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-role=\"decision-prise\"]')).toHaveCount(0); // A4 : la carte « Décision » est retirée
  await decision.locator('[data-action="relier"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('button', { name: 'Relier', exact: true })).toBeDisabled();
  await fenetre.getByRole('combobox', { name: 'Chantier' }).click();
  await fenetre.getByRole('option', { name: /Atelier Lorvan/ }).click(); // chantier terminé : refusé avec sa phrase
  await expect(fenetre).toContainText('terminé');
  await expect(fenetre.getByRole('button', { name: 'Relier', exact: true })).toBeDisabled();
  await fenetre.getByRole('combobox', { name: 'Chantier' }).click();
  await fenetre.getByRole('option', { name: /Villa Orvaline/ }).click();
  await fenetre.getByRole('button', { name: 'Relier', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Facture reliée au chantier');
  expect((await gestesPorte(page)).at(-1)).toEqual({ facture_id: 'h1', chantier_id: 'c1', action: 'relier_chantier' });
  await expect(decision.locator('[data-action="relier"]')).toHaveCount(0);
  // A4 « fiche sans Rouvrir » (FS-7) : plus de bouton « Rouvrir la facture » ; la réouverture d'une facture qui compte n'est plus un geste de la fiche.
  await expect(page.locator('[data-action="rouvrir"]')).toHaveCount(0);
  expect([...await appelsVers(page, '/validation'), ...await appelsVers(page, '/actions')], 'A1-11 : zéro webhook').toEqual([]);
  await capturer(page, info, 'E6-rouverte');
});

test('E7 cas vides et cas d\'erreur : facture introuvable, lecture en panne puis « Réessayer », PDF illisible, sans courriel, listes illisibles', async ({ page }, info) => {
  await ecrireDocument('base_parametres/connexion', FICHE());
  await poserFauxReseau(page);
  await connecter(page, undefined, { route: 'achatsfactures/examiner/inexistante' });
  await expect(page.locator('[data-etat="vide"]')).toContainText('introuvable');
  await expect(page.locator('[data-etat="vide"]').getByRole('link', { name: 'Retour aux factures' })).toBeVisible();
  await capturer(page, info, 'E7-introuvable');
});

test('E7a lecture en panne : message clair, puis « Réessayer » une fois la panne finie', async ({ page }, info) => {
  await ouvrirListe(page);
  await page.evaluate(() => { window.__faux.lectureEnPanne = true; });
  await page.locator('tr[data-facture="a1"], tr[data-facture="a1"]').first().click();
  await expect(page.locator('[data-role="examiner"] [data-etat="erreur"]')).toContainText('Impossible de charger cette facture');
  await capturer(page, info, 'E7-erreur');
  await page.evaluate(() => { window.__faux.lectureEnPanne = false; });
  await page.locator('[data-role="examiner"] [data-action="reessayer"]').click();
  await expect(page.getByRole('heading', { name: 'Point Q Matériaux', level: 1 })).toBeVisible();
});

test('E7b PDF illisible : message clair et « Réessayer » (le reste de la page marche) ; facture sans e-mail d\'origine : même écran', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a4', { pdfIllisible: true });
  await expect(page.locator('[data-etat="pdf-indisponible"]')).toContainText('Le PDF n’a pas pu être lu', { timeout: 15000 });
  await expect(page.locator('[data-action="reessayer-pdf"]')).toBeVisible();
  await capturer(page, info, 'E7b-pdf-illisible');
  await versVerifications(page);
  await expect(bloc(page, 'message')).toHaveCount(0); // A.9 : plus de bloc « message » ; l'écran est le même avec ou sans e-mail d'origine
  await expect(page.locator('[data-role="probleme-lecture"]')).toContainText('Facture non analysée');
  await expect(bloc(page, 'lignes').locator('[data-etat="lignes-vides"]')).toBeVisible();
});

test('E7c chantiers et agences illisibles : refuser reste possible, accepter non, « Réessayer » relit', async ({ page }) => {
  await ouvrirListe(page);
  await page.evaluate(() => { window.__faux.listesEnPanne = true; });
  await page.locator('tr[data-facture="a1"], tr[data-facture="a1"]').first().click();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-etat="listes-illisibles"]')).toBeVisible();
  await expect(decision.locator('[data-action="accepter"]')).toBeDisabled();
  await expect(decision.locator('[data-action="rejeter"]')).toBeEnabled();
});

test('E8 « + Facture » : un fichier qui n\'est pas un PDF est refusé avant l\'envoi ; un PDF part en multipart (champ « fichier ») par les actions', async ({ page }, info) => {
  await ouvrirListe(page);
  await page.locator('[data-action="ajouter-facture"]').click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await fenetre.locator('[data-champ="fichier-facture"]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour bonjour') });
  await expect(fenetre.locator('[data-erreur="fichier"]')).toContainText('pas un PDF');
  await expect(fenetre.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await capturer(page, info, 'E8-ajout-refuse');
  // T58 : plus de 10 Mo, dit en gris (une limite n'est jamais en rouge), rien n'est envoyé.
  await fenetre.locator('[data-champ="fichier-facture"]').setInputFiles({ name: 'gros-scan.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(14 * 1024 * 1024) });
  await expect(fenetre.locator('[data-erreur="fichier"]')).toHaveText('Ce PDF fait 14 Mo : c’est trop gros (maximum 10 Mo). Réduis-le ou scanne-le en moins haute qualité.');
  await expect(fenetre.locator('[data-erreur="fichier"]')).toHaveClass('aide');
  await expect(fenetre.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  await capturer(page, info, 'T58-ajout-trop-gros');
  await fenetre.locator('[data-champ="fichier-facture"]').setInputFiles({ name: 'facture.pdf', mimeType: 'application/pdf', buffer: pdfFictif() });
  await expect(fenetre.getByRole('button', { name: 'Envoyer' })).toBeEnabled();
  await fenetre.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.locator('.toast')).toContainText('Facture ajoutée');
  const corps = await appelsVers(page, '/ajout');
  expect(corps).toHaveLength(1);
  // Multipart : un seul champ « fichier », aucun Content-Type posé à la main (le navigateur met la frontière), aucun base64.
  expect(corps[0].champs).toEqual(['fichier']);
  expect(corps[0].contentType).toEqual([]);
  expect(corps[0].fichier).toMatchObject({ nom: 'facture.pdf', type: 'application/pdf' });
  expect(corps[0].fichier.taille).toBeGreaterThan(100);
});

// Point 2 (27/11/2026) : un PDF déjà ajouté ne donne plus d'erreur obscure. Une fiche déjà décidée, à identifiant de base (uuid), sert de « facture existante ».
const ID_EXISTANTE = '0b6f3c1e-2a4d-4c8e-9f10-1234567890ab';
const avecExistante = () => { const t = lignesTable(); const modele = t.find((f) => f.statut === 'acceptee') ?? t[0];
  return [...t, { ...modele, id: ID_EXISTANTE, statut: 'acceptee', created_at: '2026-11-26T13:32:00Z', archivee_le: null }]; };
async function envoyerPdf(page) {
  await page.locator('[data-action="ajouter-facture"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="fichier-facture"]').setInputFiles({ name: 'facture.pdf', mimeType: 'application/pdf', buffer: pdfFictif() });
  await fenetre.getByRole('button', { name: 'Envoyer' }).click();
  return fenetre;
}

test('2a même PDF envoyé deux fois (refus 409) : « déjà ajoutée le … », lien vers la fiche existante, la fenêtre reste ouverte', async ({ page }, info) => {
  await ouvrirListe(page, { factures: avecExistante(), reponseAjout: { statut: 409, corps: { ok: false, code: 'doublon', facture_id: ID_EXISTANTE, erreur: 'Cette facture a déjà été ajoutée.' } } });
  const avant = await page.evaluate(() => window.__faux.factures.length);
  const fenetre = await envoyerPdf(page);
  const message = fenetre.locator('[data-erreur="fenetre"]');
  await expect(message).toContainText('Cette facture a déjà été ajoutée le 26/11/2026 à 14:32. Rien n’a été créé en double.');
  const lien = message.locator('[data-role="facture-existante"]');
  await expect(lien).toHaveText('Ouvrir la facture existante');
  await expect(lien).toHaveAttribute('href', `#/achatsfactures/examiner/${ID_EXISTANTE}`);
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(await page.evaluate(() => window.__faux.factures.length)).toBe(avant);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, '2a-deja-ajoutee');
  await lien.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`achatsfactures/examiner/${ID_EXISTANTE}$`));
});

test('2b / 5 réponse « ajoutée » qui désigne une fiche déjà décidée (même fournisseur et même numéro) : « existe déjà, ouvre-la », pas de « Facture ajoutée »', async ({ page }, info) => {
  await ouvrirListe(page, { factures: avecExistante(), reponseAjout: { statut: 200, corps: { ok: true, facture_id: ID_EXISTANTE, lecture: 'ok', lignes_ecrites: false } } });
  const fenetre = await envoyerPdf(page);
  // Point 5 : la base a reconnu le fournisseur et le numéro (pas le même fichier) : message distinct de 2a, qui invite à ouvrir la fiche.
  const message = fenetre.locator('[data-erreur="fenetre"]');
  await expect(message).toContainText('Une facture de ce fournisseur avec ce numéro existe déjà (ajoutée le 26/11/2026 à 14:32). Ouvre-la pour vérifier.');
  await expect(message).not.toContainText('Rien n’a été créé en double');
  await expect(fenetre.locator('[data-role="facture-existante"]')).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  await capturer(page, info, '2b-deja-ajoutee-fiche-decidee');
  // Cas d'erreur : « Annuler » ferme la fenêtre sans rien créer.
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

// Points 1+2 : une fiche « à valider » déjà existante, signalée par le workflow (nouveau scan voulu), est un succès distinct et la liste est rechargée ; aucune horloge.
const ID_A_VALIDER = '1c7e4d2f-3b5e-4d9f-8a21-2345678901bc';
const avecAValider = () => { const t = lignesTable(); const modele = t.find((f) => f.statut === 'a_valider') ?? t[0];
  return [...t, { ...modele, id: ID_A_VALIDER, statut: 'a_valider', created_at: '2026-11-01T08:00:00Z', archivee_le: null }]; };

test('2c / 1+2 nouveau scan d\'une facture « à valider » déjà connue : succès « déjà connue », fenêtre fermée, liste rechargée', async ({ page }, info) => {
  await ouvrirListe(page, { factures: avecAValider(), reponseAjout: { statut: 200, corps: { ok: true, facture_id: ID_A_VALIDER, lecture: 'ok', lignes_ecrites: true, deja_connue: true } } });
  const avant = await page.evaluate(() => window.__appels.length);
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture déjà connue : sa lecture a été mise à jour avec ce nouveau document.' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Rechargement : après l'envoi, la liste relit les factures (en plus de la relecture de la fiche rendue).
  await expect.poll(() => page.evaluate((n) => window.__appels.slice(n).filter((a) => a.chemin === '/rest/v1/factures').length, avant)).toBeGreaterThanOrEqual(2);
  await expect(page.locator('[data-etat="chargement"]')).toHaveCount(0);
  await capturer(page, info, '2c-deja-connue');
});

test('E9 une page à la fois sur téléphone, thème sombre, jamais de défilement horizontal', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1');
  await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 15000 });
  if (surTelephone(page)) {
    await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
    await expect(page.locator('[data-role="panneau-verifications"]')).toBeHidden();
    await page.locator('[data-onglet="verifications"]').click();
    await expect(page.locator('[data-role="panneau-verifications"]')).toBeVisible();
    await expect(page.locator('[data-role="colonne-pdf"]')).toBeHidden();
  } else {
    await expect(page.locator('[data-role="colonne-pdf"]')).toBeVisible();
    await expect(page.locator('[data-role="panneau-verifications"]')).toBeVisible(); // ordinateur : côte à côte
  }
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturer(page, info, 'E9-clair');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturer(page, info, 'E9-sombre');
  expect(await sansDefilementHorizontal(page)).toBe(true);
});

test('E10 le séparateur se déplace au clavier et reste borné (ordinateur) @sans-telephone', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  const sep = page.locator('[data-role="separateur"]');
  await sep.focus();
  const avant = Number(await sep.getAttribute('aria-valuenow'));
  await page.keyboard.press('ArrowLeft');
  expect(Number(await sep.getAttribute('aria-valuenow'))).toBeLessThan(avant);
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
  expect(Number(await sep.getAttribute('aria-valuenow'))).toBe(30);
});

test('C2-4 IBAN masqué sur le document (lu tronqué) : ligne grise « non lisible en entier », ⓘ qui explique, synthèse sans avertissement, « Accepter » simple (13/12/2026)', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: { iban_normalise: 'FR763000370866' } } });
  await versVerifications(page);
  const controle = bloc(page, 'controles').locator('li.controle', { hasText: 'IBAN' }).first();
  await expect(controle).toHaveAttribute('data-etat', 'indisponible');
  await expect(controle).toContainText('IBAN non lisible en entier (masqué sur le document)');
  await expect(bloc(page, 'controles').locator('[data-role="synthese"]')).not.toContainText('avertissement');
  const info_ = controle.locator('.bouton-info');
  await expect(info_).toHaveCount(1);
  await info_.click();
  await expect(controle.locator('.bulle-info')).toContainText('rien à comparer');
  await bloc(page, 'controles').scrollIntoViewIfNeeded();
  await photoControles(page, { path: `${DOSSIER}C2-4-iban-masque-${info.project.name}.png` });
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toHaveText(/^\s*Accepter\s*$/);
});

test('T2 facture acceptée (essai réel du 28/11/2026) : « Nos contrôles » ne dit plus « avant d\'accepter », les états restent', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a2', { remplacements: { a2: { extraction: A2_RELU_SUR_IMAGE() } } }); // alerte orange (numéro relu sur l'image) : il faut un motif pour accepter
  await versVerifications(page);
  const controles = bloc(page, 'controles');
  await expect(controles.locator('[data-role="synthese"]')).toContainText('à vérifier');
  const etatsAvant = await controles.locator('[data-controle]').evaluateAll((l) => l.map((e) => e.dataset.etat ?? ''));
  const decision = bloc(page, 'decision');
  await decision.locator('[data-champ="motif-acceptation"]').fill('Vérifié avec le fournisseur par téléphone');
  await decision.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(controles.locator('[data-role="synthese"]')).toContainText('relevé');
  await expect(controles.locator('[data-role="synthese"]')).not.toContainText('à vérifier'); // la synthèse seulement : la phrase du SIRET relu sur l'image contient « à vérifier »
  expect(await controles.locator('[data-controle]').evaluateAll((l) => l.map((e) => e.dataset.etat ?? ''))).toEqual(etatsAvant);
  await expect(async () => { await controles.scrollIntoViewIfNeeded(); }).toPass();
  await capturer(page, info, 'T2-acceptee-sans-avant-accepter');
});

// Spec 10, PR 10d (C12) : « Archiver » et « Désarchiver » sont retirés de la fiche (les factures ne s'archivent plus) ; le test garde son numéro et vérifie leur absence.
test('A6-9 Examiner : plus de « Archiver » ni de « Désarchiver » sur la fiche (spec 10, C12) ; aucun appel d\'archivage, ni ticket ni webhook', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1');
  const decision = bloc(page, 'decision');
  await versVerifications(page);
  await expect(decision.locator('[data-action="rouvrir"]')).toHaveCount(0); // A4 : plus de « Rouvrir la facture »
  await expect(decision.locator('[data-action="archiver"], [data-action="desarchiver"]')).toHaveCount(0);
  await expect(decision.getByText(/Archiver|Désarchiver|archives/)).toHaveCount(0);
  await capturer(page, info, 'A6-9-examiner-sans-archiver');
  expect(await appelsVers(page, '/action/archiver_facture')).toEqual([]);
  expect(await appelsVers(page, '/action/desarchiver_facture')).toEqual([]);
  expect((await gestesPorte(page)).filter((c) => /archiver/.test(c.action))).toEqual([]);
  expect(await appelsVers(page, '/rest/v1/rpc/demander_ticket_n8n')).toEqual([]);
});

// PR A1, critère A1-12 (correction Fable de la PR 813) : la maison de Jérôme (base Supabase, adresse .supabase.co inventée) garde les webhooks d'avant.
const SUPABASE = () => ({ adresseBase: https('abcdefghijklmnop.supabase.co') });
const appelsPorte = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin.startsWith('/action/')));
const authsVers = (page, chemin) => page.evaluate((c) => window.__appels.filter((a) => a.chemin === c).map((a) => a.auth), chemin);

test('A1-12 base Supabase : « Accepter » part par le webhook « validation » avec un ticket neuf, corps inchangé ; zéro appel à la porte /action', async ({ page }, info) => {
  await ouvrirExaminer(page, 'a1', SUPABASE());
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  expect(await appelsVers(page, '/validation')).toEqual([{ facture_id: 'a1', decision: 'accepter', chantier_id: null, etablissement_id: 'ag1' }]);
  expect(await authsVers(page, '/validation')).toEqual(['Bearer ticket-essai']);
  expect((await appelsVers(page, '/rest/v1/rpc/demander_ticket_n8n')).length).toBeGreaterThanOrEqual(1);
  expect(await appelsPorte(page), 'A1-12 : aucun appel à la porte').toEqual([]);
  await capturer(page, info, 'A1-12-supabase-acceptee');
});

test('A1-12 base Supabase : « Rejeter » (spec 10) part en ancien refus par le webhook « validation » avec un ticket, motif écrit en texte ; zéro appel à la porte /action', async ({ page }) => {
  await ouvrirExaminer(page, 'a14', SUPABASE());
  await versVerifications(page);
  await rejeter(page, { zone: bloc(page, 'decision'), motif: 'doublon', phrase: '' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a14').statut)).toBe('refusee');
  const corps = await appelsVers(page, '/validation');
  expect(corps[0].motif).toBe('Doublon');
  expect(corps).toHaveLength(1);
  expect(corps[0]).toMatchObject({ facture_id: 'a14', decision: 'refuser' });
  expect(await authsVers(page, '/validation')).toEqual(['Bearer ticket-essai']);
  expect(await appelsPorte(page), 'A1-12 : aucun appel à la porte').toEqual([]);
});

// A30 (29/11/2026, défaut vu par Jérôme) : après « Relier à un chantier », la page montrait encore « Aucun chantier » et le bouton jusqu'au rechargement.
// Le faux service répond « ok » tout de suite mais la base ne montre le changement qu'après `retardEcriture` : la page doit se mettre à jour SANS rechargement.
test('3 (relecture Fable) base Supabase : une facture dont l’agence est choisie n’a pas « ✕ Rejeter » (l’ancien refus ne vaut que pour une facture à valider)', async ({ page }) => {
  await ouvrirExaminer(page, 'h1', SUPABASE());
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-action="rouvrir"]')).toHaveCount(0); // A4 : plus de « Rouvrir la facture »
});

test('4 (relecture Fable) base Supabase : rejeter puis « Annuler » : l’ancienne réouverture par le webhook « actions », et le message dit que l’agence est à choisir de nouveau', async ({ page }) => {
  const factures = lignesTable().map((f) => (f.id === 'a14' ? { ...f, etablissement_id: 'ag1' } : f));
  await ouvrirExaminer(page, 'a14', { ...SUPABASE(), factures });
  await versVerifications(page);
  await rejeter(page, { zone: bloc(page, 'decision'), motif: 'erreur', phrase: 'Montant mal lu.' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const vignette = page.locator('.toast').filter({ hasText: 'rejetée' });
  await vignette.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Rejet annulé' })).toHaveText(/Rejet annulé\. Son agence et son chantier sont à choisir de nouveau\./); // A4 (FS-11)
  expect((await appelsVers(page, '/actions')).at(-1)).toMatchObject({ facture_id: 'a14', action: 'rouvrir', motif: 'Rejet annulé tout de suite après' });
  expect(await appelsPorte(page), 'aucun appel à la porte').toEqual([]);
  await expect.poll(() => page.evaluate(() => window.__faux.factures.find((f) => f.id === 'a14').statut)).toBe('a_valider');
});

const RETARD = { retardEcriture: 1000 };
const ligneChantier = (decision) => decision.locator('p').filter({ hasText: 'Chantier :' });
async function poserMarque(page) { await page.evaluate(() => { window.__marqueA30 = 'meme-page'; }); }
async function sansRechargement(page) { expect(await page.evaluate(() => window.__marqueA30), 'A30 : la page n’a pas été rechargée').toBe('meme-page'); }
async function relierVilla(page) {
  const decision = bloc(page, 'decision');
  await decision.locator('[data-action="relier"]').click();
  const fenetre = page.getByRole('dialog');
  await fenetre.getByRole('combobox', { name: 'Chantier' }).click();
  await fenetre.getByRole('option', { name: /Villa Orvaline/ }).click();
  await fenetre.getByRole('button', { name: 'Relier', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

for (const [mode, options] of [['porte (Cloud SQL)', RETARD], ['Supabase (webhook)', { ...RETARD, ...SUPABASE() }]]) {
  test(`A30 ${mode} : « Relier à un chantier » met la fiche à jour sans rechargement (chantier affiché, bouton parti) ; plus de « Rouvrir » (A4)`, async ({ page }, info) => {
    await ouvrirExaminer(page, 'h1', options);
    await versVerifications(page);
    await poserMarque(page);
    const decision = bloc(page, 'decision');
    await expect(ligneChantier(decision)).toContainText('Aucun chantier');
    await capturer(page, info, `A30-avant-relier-${mode.startsWith('porte') ? 'porte' : 'supabase'}`);
    await relierVilla(page);
    await expect(ligneChantier(decision)).toContainText('Villa Orvaline', { timeout: 500 }); // tout de suite : avant même que la base montre le changement
    await expect(decision.locator('[data-action="relier"]')).toHaveCount(0);
    await expect(page.locator('.toast')).toContainText('Facture reliée au chantier');
    await page.waitForTimeout(1300); // la base montre enfin le changement : l'affichage reste juste
    await expect(ligneChantier(decision)).toContainText('Villa Orvaline');
    await expect(decision.locator('[data-action="relier"]')).toHaveCount(0);
    await capturer(page, info, `A30-apres-relier-${mode.startsWith('porte') ? 'porte' : 'supabase'}`);
    // A4 « fiche sans Rouvrir » : la seconde moitié (« Rouvrir » sans rechargement) n'a plus d'objet : le bouton est retiré.
    await expect(page.locator('[data-action="rouvrir"]')).toHaveCount(0);
    await sansRechargement(page);
  });
}

test('A30 accepter (page Examiner seule, service en retard) : statut et décision à jour sans rechargement', async ({ page }) => {
  await ouvrirExaminer(page, 'a1', RETARD);
  await versVerifications(page);
  await poserMarque(page);
  const decision = bloc(page, 'decision');
  await decision.locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0, { timeout: 500 }) /* A4 : plus d'étiquette « Traitée » */;
  await expect(decision.locator('[data-role=\"decision-prise\"]')).toHaveCount(0); // A4 : la carte « Décision » est retirée
  await expect(decision.locator('[data-action="accepter"]')).toHaveCount(0);
  await expect(decision.locator('[data-action="relier"]')).toBeVisible(); // acceptée sans chantier : le bouton est proposé
  await page.waitForTimeout(1300);
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await sansRechargement(page);
});

test('A30 rejeter (spec 10, page Examiner seule, service en retard) : la facture suivante s’ouvre sans rechargement ; rouverte plus tard, elle est rejetée', async ({ page }) => {
  await ouvrirExaminer(page, 'a14', RETARD);
  await versVerifications(page);
  await poserMarque(page);
  await rejeter(page, { zone: bloc(page, 'decision'), motif: 'doublon', phrase: '' });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).not.toHaveURL(/examiner\/a14$/);
  await expect(page.locator('.toast').filter({ hasText: 'rejetée' })).toBeVisible();
  await page.waitForTimeout(1300);
  await page.evaluate(() => { location.hash = location.hash.replace(/achatsfactures\/.*$/, 'achatsfactures/examiner/a14'); });
  await expect(page.locator('[data-role="statut"]')).toHaveText('Rejetée');
  await expect(bloc(page, 'decision')).toContainText(/doublon/i);
  await sansRechargement(page);
});

// A32 (29/11/2026, demande de Jérôme) : « Changer de chantier » sur une facture déjà reliée, sans la rouvrir. La facture h1 (acceptée) est reliée à « Villa Orvaline » ;
// un 3e chantier ouvert, « Maison Brévent », est la cible. Le faux service applique la règle de la base 026 (facture sans chantier, même chantier, chantier inconnu).
const MAISON = { id: 'c3', nom: 'Maison Brévent', client: null, adresse: null, statut: 'en_cours', code: 'CH-3', archive: false };
const RELIEE = (autres = {}) => ({ chantiers: [...CHANTIERS, MAISON], factures: lignesTable().map((f) => (f.id === 'h1' ? { ...f, chantier_id: 'c1', etablissement_id: 'ag1' } : f)), ...autres });
async function choisirChantier(page, nom) {
  const fenetre = page.getByRole('dialog');
  await expect(fenetre).toContainText('Choisis le nouveau chantier de cette facture.');
  await fenetre.getByRole('combobox', { name: 'Chantier' }).click();
  await fenetre.getByRole('option', { name: nom }).click();
  return fenetre;
}
async function versConfirmation(page) {
  await bloc(page, 'decision').locator('[data-action="changer-chantier"]').click();
  await choisirChantier(page, /Maison Brévent/);
  await page.getByRole('dialog').getByRole('button', { name: 'Continuer', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Changer le chantier de cette facture ?' })).toBeVisible();
  return page.getByRole('dialog');
}

test('A32-1 une facture reliée montre « Changer de chantier » (actif), sans « Relier à un chantier »', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1', RELIEE());
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await expect(ligneChantier(decision)).toContainText('Villa Orvaline');
  await expect(decision.locator('[data-action="changer-chantier"]')).toBeVisible();
  await expect(decision.locator('[data-action="changer-chantier"]')).toBeEnabled();
  await expect(decision.locator('[data-action="changer-chantier"]')).toHaveText('Changer de chantier');
  await expect(decision.locator('[data-action="relier"]')).toHaveCount(0);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A32-1-facture-reliee');
});

test('A32-1 une facture acceptée SANS chantier garde « Relier à un chantier » et n’a pas « Changer de chantier »', async ({ page }) => {
  await ouvrirExaminer(page, 'h1');
  await versVerifications(page);
  await expect(bloc(page, 'decision').locator('[data-action="relier"]')).toBeVisible();
  await expect(bloc(page, 'decision').locator('[data-action="changer-chantier"]')).toHaveCount(0);
});

test('A32-2 « Changer de chantier » : même choix que pour relier, confirmation « Ancien / Nouveau », le chantier change et la décision reste la même, sans rechargement', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1', RELIEE());
  await versVerifications(page);
  await poserMarque(page);
  const decision = bloc(page, 'decision');
  const facturesAvant = await page.evaluate(() => JSON.stringify(window.__faux.factures.map((f) => [f.id, f.statut, f.etablissement_id])));
  await decision.locator('[data-action="changer-chantier"]').click();
  let fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Changer de chantier' })).toBeVisible();
  // Le chantier actuel ne peut pas être repris.
  await choisirChantier(page, /Villa Orvaline/);
  await expect(fenetre).toContainText('C’est déjà le chantier de cette facture : choisis-en un autre.');
  await expect(fenetre.getByRole('button', { name: 'Continuer', exact: true })).toBeDisabled();
  await choisirChantier(page, /Maison Brévent/);
  await expect(fenetre.getByRole('button', { name: 'Continuer', exact: true })).toBeEnabled();
  await capturer(page, info, 'A32-2-choix-du-chantier');
  await fenetre.getByRole('button', { name: 'Continuer', exact: true }).click();
  fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Changer le chantier de cette facture ?' })).toBeVisible();
  await expect(fenetre.locator('[data-role="ancien-chantier"]')).toHaveText('Ancien : Villa Orvaline · Valmoran.');
  await expect(fenetre.locator('[data-role="nouveau-chantier"]')).toHaveText('Nouveau : Maison Brévent.');
  await expect(fenetre.getByRole('button', { name: 'Retour', exact: true })).toBeVisible();
  await expect(fenetre).not.toContainText(/Annuler/);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A32-2-confirmation');
  await fenetre.getByRole('button', { name: 'Oui, changer de chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ligneChantier(decision)).toContainText('Maison Brévent');
  await expect(page.locator('.toast')).toContainText('Chantier de la facture changé');
  // L'état de la facture ne change pas : toujours acceptée, même décision (date, personne).
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  // A4 : plus de carte « Décision » à comparer : la décision et l'agence de la facture n'ont pas bougé dans la base ; plus de « Rouvrir la facture ».
  expect(await page.evaluate(() => JSON.stringify(window.__faux.factures.map((f) => [f.id, f.statut, f.etablissement_id])))).toBe(facturesAvant);
  await expect(decision.locator('[data-action="rouvrir"]')).toHaveCount(0);
  await expect(decision.locator('[data-action="changer-chantier"]')).toBeVisible();
  expect(await appelsVers(page, '/action/changer_chantier')).toEqual([{ facture_id: 'h1', ancien_chantier_id: 'c1', chantier_id: 'c3' }]);
  expect(await gestesPorte(page), 'A32-2 : ni rouvrir, ni relier').toEqual([]);
  expect(await decisionsPorte(page), 'A32-2 : ni accepter, ni refuser').toEqual([]);
  await sansRechargement(page);
  await capturer(page, info, 'A32-2-apres-changement');
});

test('A32-2 « Retour » dans la confirmation : rien n’est envoyé, le chantier reste le même', async ({ page }) => {
  await ouvrirExaminer(page, 'h1', RELIEE());
  await versVerifications(page);
  const fenetre = await versConfirmation(page);
  await fenetre.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ligneChantier(bloc(page, 'decision'))).toContainText('Villa Orvaline');
  expect(await appelsVers(page, '/action/changer_chantier')).toEqual([]);
});

test('A32-4 cas d’erreur : le serveur refuse (chantier suspendu entre-temps) → la confirmation reste ouverte avec son message, rien ne change', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1', RELIEE({ refusChangement: { code: 'chantier_suspendu', message: 'Ce chantier est suspendu : choisis un autre chantier ou réactive-le d’abord.' } }));
  await versVerifications(page);
  const fenetre = await versConfirmation(page);
  await fenetre.getByRole('button', { name: 'Oui, changer de chantier' }).click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toHaveText('Ce chantier est suspendu : choisis un autre chantier ou réactive-le d’abord.');
  await expect(fenetre).toBeVisible();
  await capturer(page, info, 'A32-4-refus-serveur');
  await fenetre.getByRole('button', { name: 'Retour', exact: true }).click();
  await expect(ligneChantier(bloc(page, 'decision'))).toContainText('Villa Orvaline');
});

test('A32-4 la facture n’a plus de chantier (rouverte ailleurs) → la fenêtre se ferme, le message s’affiche et la facture est relue', async ({ page }) => {
  await ouvrirExaminer(page, 'h1', RELIEE());
  await versVerifications(page);
  const fenetre = await versConfirmation(page);
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'h1').chantier_id = null; });
  await fenetre.getByRole('button', { name: 'Oui, changer de chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-erreur="decision"]')).toContainText('pas encore de chantier');
  await expect(bloc(page, 'decision').getByText('Chantier : Aucun chantier')).toBeVisible();
  await expect(bloc(page, 'decision').locator('[data-action="relier"]')).toBeVisible();
});

test('A32-1 base Supabase : « Changer de chantier » est grisé avec sa raison, rien ne part', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1', { ...SUPABASE(), ...RELIEE() });
  await versVerifications(page);
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-action="changer-chantier"]')).toBeDisabled();
  await expect(decision.locator('[data-role="raison-changement"]')).toContainText('Pas encore possible avec cette base');
  await expect(decision.locator('[data-role="raison-changement"]')).not.toContainText(/Annuler/);
  await capturer(page, info, 'A32-1-supabase-grise');
  expect(await appelsPorte(page)).toEqual([]);
});

test('A66-1 « Ancien chantier » périmé : quelqu’un a déplacé la facture entre-temps → message, facture relue, « Ancien » à jour, on peut refaire le geste', async ({ page }, info) => {
  await ouvrirExaminer(page, 'h1', RELIEE());
  await versVerifications(page);
  await poserMarque(page);
  const fenetre = await versConfirmation(page);
  await expect(fenetre.locator('[data-role="ancien-chantier"]')).toHaveText('Ancien : Villa Orvaline · Valmoran.');
  // Pendant que la fenêtre est ouverte, un autre onglet (ou l'assistant) déplace la facture sur Maison Brévent.
  await page.evaluate(() => { window.__faux.factures.find((f) => f.id === 'h1').chantier_id = 'c3'; });
  await fenetre.getByRole('button', { name: 'Oui, changer de chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const decision = bloc(page, 'decision');
  await expect(decision.locator('[data-erreur="decision"]')).toHaveText('⚠ Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.');   // AM2 : ⚠ devant le message d'échec
  await expect(decision.locator('[data-erreur="decision"]')).not.toContainText(/Annuler/);
  // La facture est relue : la page montre le vrai chantier, rien n'a été enregistré à la place de la personne.
  await expect(ligneChantier(decision)).toContainText('Maison Brévent');
  expect(await page.evaluate(() => window.__faux.factures.find((f) => f.id === 'h1').chantier_id)).toBe('c3');
  expect(await appelsVers(page, '/action/changer_chantier')).toEqual([{ facture_id: 'h1', ancien_chantier_id: 'c1', chantier_id: 'c3' }]);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A66-1-chantier-a-change');
  // La personne refait le geste : « Ancien » montre maintenant Maison Brévent, et le changement passe.
  await decision.locator('[data-action="changer-chantier"]').click();
  await choisirChantier(page, /Villa Orvaline/);
  await page.getByRole('dialog').getByRole('button', { name: 'Continuer', exact: true }).click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation.locator('[data-role="ancien-chantier"]')).toHaveText('Ancien : Maison Brévent.');
  await capturer(page, info, 'A66-1-ancien-a-jour');
  await confirmation.getByRole('button', { name: 'Oui, changer de chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ligneChantier(decision)).toContainText('Villa Orvaline');
  expect((await appelsVers(page, '/action/changer_chantier')).at(-1)).toEqual({ facture_id: 'h1', ancien_chantier_id: 'c3', chantier_id: 'c1' });
});

// ---------------------------------------------------------------- A64 (30/11/2026) : « + Facture » avec le Mode test allumé
// Mode test allumé (interrupteur du navigateur, js/os/mode-test.js) : une facture NOUVELLE est marquée « test » par la porte avant la relecture de la liste ;
// une facture déjà connue ne l'est jamais ; une base qui ne sait pas le faire (sans 036) le dit, sans erreur.
const CLE_MODE_TEST = 'chevalier-os.modeTest';
const allumerModeTest = (page) => page.addInitScript((c) => { try { localStorage.setItem(c, '1'); } catch { /* rien */ } }, CLE_MODE_TEST);

test('AJ1 « + Facture » avec notre moteur : rien ne part à n8n, le message dit que la lecture arrive', async ({ page }, info) => {
  await ouvrirListe(page, { porteAjout: { ok: true, moteur: 'notre_code', facture_id: 'nouvelle', lecture: 'en_attente' } });
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture ajoutée : elle est dans « À valider », sa lecture arrive dans quelques minutes' })).toBeVisible();
  expect(await appelsVers(page, '/ajout')).toEqual([]);
  const [question, corps] = await appelsVers(page, '/action/achats_ajouter_facture');
  expect(question.contenu).toBeUndefined(); // la question part sans le fichier
  expect(question.empreinte).toMatch(/^[0-9a-f]{64}$/);
  expect(corps.nom).toBe('facture.pdf');
  expect(Buffer.from(corps.contenu, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
  await capturer(page, info, 'AJ1-lecture-en-arriere-plan');
});

test('AJ2 une facture pas encore lue porte « Lecture en cours »', async ({ page }, info) => {
  await ouvrirListe(page, { remplacements: { a2: { extraction_erreur: 'lecture non branchée', extraction: null, fournisseur: null, fournisseur_siren: null, created_at: new Date().toISOString() } } });
  await expect(page.locator('[data-role="lecture-differee"]').filter({ hasText: 'Lecture en cours' }).first()).toBeVisible();
  await capturer(page, info, 'AJ2-lecture-en-cours');
});

test('A64-7 Mode test + « + Facture » : la nouvelle facture est marquée test (porte marquer_test_facture), message « Facture de test ajoutée »', async ({ page }, info) => {
  await allumerModeTest(page);
  await ouvrirListe(page, { marquageTest: 'ok' });
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture de test ajoutée : elle est dans « À valider »' })).toBeVisible();
  expect(await appelsVers(page, '/action/marquer_test_facture')).toEqual([{ facture_id: 'nouvelle' }]);
  await capturer(page, info, 'A64-7-ajout-test');
});

test('A64-7 Mode test + lecture automatique ratée : « Facture de test ajoutée : la lecture automatique est à compléter » (l’information n’est pas perdue)', async ({ page }) => {
  await allumerModeTest(page);
  await ouvrirListe(page, { marquageTest: 'ok', reponseAjout: { statut: 200, corps: { ok: true, facture_id: 'nouvelle', lecture: 'a_completer', lignes_ecrites: false } } });
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture de test ajoutée : la lecture automatique est à compléter' })).toBeVisible();
  expect(await appelsVers(page, '/action/marquer_test_facture')).toEqual([{ facture_id: 'nouvelle' }]);
});

test('A64-7 Mode test + facture déjà connue : jamais marquée (succès « déjà connue » comme avant)', async ({ page }) => {
  await allumerModeTest(page);
  await ouvrirListe(page, { marquageTest: 'ok', factures: avecAValider(), reponseAjout: { statut: 200, corps: { ok: true, facture_id: ID_A_VALIDER, lecture: 'ok', lignes_ecrites: true, deja_connue: true } } });
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture déjà connue' })).toBeVisible();
  expect(await appelsVers(page, '/action/marquer_test_facture')).toEqual([]);
});

test('A64-7 Mode test + base qui ne sait pas marquer : « Facture ajoutée, mais pas marquée test » ; Mode test éteint : aucun marquage', async ({ page }, info) => {
  await allumerModeTest(page);
  await ouvrirListe(page);
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture ajoutée, mais pas marquée test : cette base ne sait pas encore le faire.' })).toBeVisible();
  await expect(page.locator('.toast').filter({ hasText: 'Facture ajoutée, mais pas marquée test' })).not.toHaveClass(/erreur/);
  await capturer(page, info, 'A64-7-ajout-pas-marquee');
  await page.evaluate((c) => localStorage.setItem(c, '0'), CLE_MODE_TEST);
  const avant = (await appelsVers(page, '/action/marquer_test_facture')).length;
  await envoyerPdf(page);
  await expect(page.locator('.toast').filter({ hasText: 'Facture ajoutée : elle est dans « À valider »' })).toBeVisible();
  expect((await appelsVers(page, '/action/marquer_test_facture')).length).toBe(avant);
});






// Courrier V1, PR 8 (critère 8.17, décision de Jérôme du 03/12/2026) : l'Examiner reçoit le navigateur « ‹ N sur M › » (factures à valider, dans l'ordre de la liste) ; rien d'autre ne change.
test('8.17 Examiner : navigateur « N sur M » sur une facture à valider (flèches et touches ← →), absent sur une facture déjà décidée', async ({ page }, info) => {
  const aValider = lignesTable().filter((f) => f.statut === 'a_valider' && !f.archivee_le);
  expect(aValider.length).toBeGreaterThan(1);
  await ouvrirExaminer(page, 'a1');
  const nav = page.locator('[data-role="de-navigation"]');
  await expect(nav).toBeVisible();
  const texte = (await nav.locator('[data-role="de-nav-texte"]').innerText()).trim();
  expect(texte).toMatch(new RegExp(`^\\d+ sur ${aValider.length}$`));
  await capturer(page, info, '8.17-examiner-navigateur');
  // Les flèches : « suivant » (ou « précédent » sur la dernière) ouvre une autre facture à valider, et le texte change.
  const position = Number(texte.split(' ')[0]);
  const sens = position < aValider.length ? 'nav-suivant' : 'nav-precedent';
  await nav.locator(`[data-action="${sens}"]`).click();
  await expect(page).not.toHaveURL(/achatsfactures\/examiner\/a1$/);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="de-navigation"] [data-role="de-nav-texte"]')).not.toHaveText(texte);
  // Une facture déjà décidée n'a pas de navigateur.
  await page.goto(page.url().replace(/examiner\/[^/]+$/, 'examiner/h9'));
  await expect(page.locator('[data-bloc="champs"] [data-champ="agence"]')).toBeVisible(); // A4 : la facture qui compte est dessinée (case « Agence » de « La facture »)
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(page.locator('[data-role="de-navigation"]')).toHaveCount(0);
});

test('8.17 la poignée de largeur garde les flèches : ← → sur le séparateur ne changent pas de facture', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  const url = page.url();
  await page.locator('[data-role="separateur"]').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  expect(page.url()).toBe(url);
});

test('8.17 après une décision le navigateur se relit : la facture décidée n’en a plus, une autre facture à valider voit son total baisser', async ({ page }) => {
  const autre = lignesTable().find((f) => f.statut === 'a_valider' && !f.archivee_le && f.id !== 'a1').id;
  await ouvrirExaminer(page, 'a1');
  const nav = page.locator('[data-role="de-navigation"] [data-role="de-nav-texte"]');
  const total = Number((await nav.innerText()).trim().split(' ')[2]);
  await versVerifications(page);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(page.locator('[data-role="de-navigation"]')).toHaveCount(0); // décidée : plus de navigateur
  await page.evaluate((id) => { location.hash = `#/achatsfactures/examiner/${id}`; }, autre);
  await expect(page.locator('[data-role="de-navigation"] [data-role="de-nav-texte"]')).toHaveText(new RegExp(`^\\d+ sur ${total - 1}$`));
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// 05/12/2026 : « Ta décision » en trois cadres (Chantier, Agence du fournisseur, Ta décision), dessin validé par Jérôme. Un test par point du brief (5.1 à 5.8), une capture rognée chacun.
// Captures : tests/e2e/captures/achatsfactures/cadres-*.png (non commitées).
// A4 « fiche sans Rouvrir » (22/12/2026, FS-5) : le cadre « Agence du fournisseur » est devenu la case « Agence » de « La facture » (même champ, même badge, même bulle).
const cadre = (page, nom) => (nom === 'agence' ? page.locator('[data-bloc="champs"] [data-champ="agence"]') : bloc(page, 'decision').locator(`[data-cadre="${nom}"]`));
/** Capture rognée sur la zone de décision ET sur les listes ouvertes (qui dépassent du cadre) : l'union des boîtes, avec une marge. */
async function capturerCadres(page, info, nom) {
  const boites = [];
  for (const l of [bloc(page, 'decision'), cadre(page, 'agence'), page.locator('[data-bloc="decision"] .suggestions:not([hidden]), [data-role="menu-case"]'), page.locator('[data-bloc="decision"] .bouton-info.ouvert .bulle-info, [data-champ="agence"] .bouton-info.ouvert .bulle-info')]) {
    for (const el of await l.all()) { const b = await el.boundingBox(); if (b) boites.push(b); }
  }
  const x = Math.max(0, Math.min(...boites.map((b) => b.x)) - 8); const y = Math.max(0, Math.min(...boites.map((b) => b.y)) - 8);
  const x2 = Math.max(...boites.map((b) => b.x + b.width)) + 8; const y2 = Math.max(...boites.map((b) => b.y + b.height)) + 8;
  await page.screenshot({ path: `${DOSSIER}cadres-${nom}-${info.project.name}.png`, clip: { x, y, width: x2 - x, height: y2 - y }, animations: 'disabled' });
}
const motsVisibles = (zone) => zone.evaluate((el) => [el.innerText, ...[...el.querySelectorAll('[aria-label],[title],[placeholder]')].map((n) => `${n.getAttribute('aria-label') ?? ''} ${n.getAttribute('title') ?? ''} ${n.getAttribute('placeholder') ?? ''}`),
  ...[...el.querySelectorAll('[role="tooltip"]')].map((n) => n.textContent)].join(' \n '));
const couleurDe = (page, variable) => page.evaluate((v) => { const t = document.createElement('i'); t.style.color = getComputedStyle(document.documentElement).getPropertyValue(v); document.body.append(t); const c = getComputedStyle(t).color; t.remove(); return c; }, variable);
const BULLE_M1 = 'Aucun chantier relié : choisis-en un dans la liste, ou crée-le tout en bas de la liste.';
const BULLE_M2 = 'Agence non reconnue sur la facture : choisis-la dans la liste, ou crée-la tout en bas de la liste. Obligatoire pour accepter.';

test('5.1 FS-5 deux cadres, dans l’ordre Ta décision, Chantier ; l’agence est la case « Agence » de « La facture »', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement (décision de Jérôme du 01/12/2026)');
  await ouvrirExaminer(page, 'a2');
  const cadres = bloc(page, 'decision').locator('[data-cadre]');
  await expect(cadres).toHaveCount(2);
  expect(await cadres.evaluateAll((l) => l.map((e) => e.dataset.cadre))).toEqual(['decision', 'chantier']);
  expect(await cadres.evaluateAll((l) => l.map((e) => e.querySelector('h2').firstChild.textContent))).toEqual(['Ta décision', 'Chantier']);
  await expect(cadre(page, 'agence').locator('.etiquette').first()).toHaveText('Agence obligatoire');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"]')).toBeVisible();
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toHaveCount(1); // les boutons restent lus par la pile : [data-bloc="decision"] [data-action]
  await capturerCadres(page, info, '5-1-trois-cadres');
});

test('LA-1 « Ta décision » tout en haut de la colonne de droite : boutons sous le titre, puis points d’attention, puis motif ; comptée, le reste de la décision passe sous « La facture »', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a14'); // doublon : une alerte
  const panneau = page.locator('[data-role="panneau-verifications"]');
  // A4 (FS-2) : avec une alerte, la carte « Nos contrôles » s'ouvre d'office sous la barre ; « Ta décision » est le premier bloc après elle.
  const blocs = () => panneau.locator(':scope > [data-bloc]:not([data-bloc="controles"])');
  await expect(blocs().first()).toHaveAttribute('data-bloc', 'decision');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  const haut = async (s) => (await cadre(page, 'decision').locator(s).first().boundingBox()).y;
  const y = [await haut('h2'), await haut('[data-action="accepter"]'), await haut('[data-role="alertes-decision"]'), await haut('[data-champ="motif-acceptation"]')];
  expect(y).toEqual([...y].sort((a, b) => a - b));
  await expect(cadre(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
  await cadre(page, 'decision').locator('[data-champ="motif-acceptation"]').fill('Vérifié au téléphone');
  await cadre(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  // A4 (brief §3.6) : une fois la facture comptée, ce qui reste de la décision (« Chantier : », « Relier », « Changer de chantier ») passe sous « La facture ».
  await expect(blocs().first()).toHaveAttribute('data-bloc', 'champs');
  expect(await blocs().evaluateAll((l) => l.map((e) => e.dataset.bloc).slice(0, 2))).toEqual(['champs', 'decision']);
});

test('LA-1b chantier fermé : « Accepter » grisé, sa raison est dite sous les boutons dans « Ta décision »', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(cadre(page, 'decision').locator('[data-role="aide-chantier-ferme"]')).toHaveCount(0);
  await cadre(page, 'chantier').getByRole('combobox').click();
  await cadre(page, 'chantier').getByRole('option', { name: /Atelier Lorvan/ }).click(); // chantier terminé
  await expect(cadre(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
  await expect(cadre(page, 'decision').locator('[data-role="aide-chantier-ferme"]')).toHaveText('« Accepter » est grisé. Ce chantier est terminé : choisis un autre chantier.');
});

test('LA-1c agence proposée : une ligne sous les boutons la nomme ; choisie à la main, la ligne disparaît', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  const ligne = cadre(page, 'decision').locator('[data-role="agence-a-verifier"]');
  await expect(ligne).toHaveText(/^Agence proposée : Point Q Matériaux.*, vérifie-la plus bas$/);
  await cadre(page, 'agence').locator('[data-role="case-agence"]').click();
  await cadre(page, 'agence').getByRole('option', { name: /Loxbel Location/ }).click();
  await expect(ligne).toHaveCount(0);
});

test('LA-1d refus du serveur : le message est sous les boutons, avant les points d’attention', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a14');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.refusValidation = 'Refusé pour l’essai.'; });
  await cadre(page, 'decision').locator('[data-champ="motif-acceptation"]').fill('Vérifié au téléphone');
  await cadre(page, 'decision').locator('[data-action="accepter"]').click();
  const erreur = cadre(page, 'decision').locator('[data-erreur="decision"]');
  await expect(erreur).toContainText('Refusé pour l’essai.');
  const y = async (l) => (await l.boundingBox()).y;
  expect(await y(cadre(page, 'decision').locator('[data-action="accepter"]'))).toBeLessThan(await y(erreur));
  expect(await y(erreur)).toBeLessThan(await y(cadre(page, 'decision').locator('[data-role="alertes-decision"]')));
  // la phrase grise du motif tient dans le champ
  await cadre(page, 'decision').locator('[data-champ="motif-acceptation"]').fill('');
  expect(await cadre(page, 'decision').locator('[data-champ="motif-acceptation"]').evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
});

test('5.2 le cadre Chantier porte le badge « facultatif » ; on peut accepter sans chantier', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  const c = cadre(page, 'chantier');
  await expect(c.locator('[data-role="badge-cadre"]')).toHaveText('facultatif');
  await expect(c).toContainText('Tu peux accepter sans chantier et relier la facture plus tard, depuis cet écran.');
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  expect((await decisionsPorte(page))[0].chantier_id).toBeNull();
});

test('5.3 sans agence choisie, « Accepter » est éteint et la bulle explique pourquoi', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a3'); // aucune agence devinée
  const c = cadre(page, 'agence');
  await expect(c.locator('[data-role="badge-cadre"]')).toHaveText('obligatoire');
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
  // 23/12/2026 (liste de choix unique) : « À choisir » à la place de « – », le même ⓘ à côté.
  await expect(c.locator('[data-role="case-agence"]')).toContainText('À choisir');
  const bulle = c.locator('.case-agence-ligne [data-role="bulle-info"]');
  await expect(bulle).toHaveText(BULLE_M2);
  await c.locator('.case-agence-ligne button[data-role="info"]').hover();
  await expect(bulle).toBeVisible();
  await capturerCadres(page, info, '5-3-agence-obligatoire');
});

test('5.4 la dernière ligne de chaque liste ouverte est « Créer … » ; aucun bouton à côté du champ ; la création choisit aussitôt la valeur créée', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible(); // l'agence proposée arrive après l'ouverture : attendre avant d'ouvrir une liste (elle redessine les cadres)
  // aucun bouton « Chantier » ou « Agence » à côté des champs
  await expect(cadre(page, 'chantier').locator('button:not([data-role="info"]):not(.champ-intelligent-effacer)')).toHaveCount(0);
  await expect(cadre(page, 'agence').locator('button:not([data-role="info"])')).toHaveCount(2); // la case et sa coche verte (aucun bouton « Créer » à côté)
  const champCh = cadre(page, 'chantier').getByRole('combobox', { name: 'Chantier' });
  await champCh.click();
  const optionsCh = cadre(page, 'chantier').getByRole('option');
  await expect(optionsCh.last()).toHaveText('Créer un chantier');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await capturerCadres(page, info, '5-4-liste-chantier-creer-sombre');
  await optionsCh.last().click();
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Nouveau chantier' })).toBeVisible();
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click(); // nom vide : refus de forme, la fenêtre reste
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('Le nom du chantier est obligatoire.');
  await fenetre.locator('[data-champ="nom"]').fill('École des essais');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(champCh).toHaveValue(/École des essais/);
  await expect(page.locator('.toast')).toContainText('Chantier ajouté : École des essais'); // comme le « + Chantier » du volet
  expect((await gestesPorte(page)).filter((g) => g.action === 'creer_chantier')).toEqual([{ nom: 'École des essais', statut: 'en_preparation', action: 'creer_chantier' }]);
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  expect((await decisionsPorte(page))[0].chantier_id).toBe('ch-neuf'); // la valeur créée était bien choisie
});

test('5.4b agence : la dernière ligne de la liste est « Créer une agence » (texte fixe) ; elle reste seule quand la recherche ne trouve rien', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  const champ = cadre(page, 'agence').locator('[data-role="case-agence"]');
  await champ.click();
  const entrees = cadre(page, 'agence').locator('.etape-menu-entree');
  await expect(entrees.last()).toHaveText('+ Créer une agence');
  await cadre(page, 'agence').getByRole('searchbox').fill('zzzzzzzzz');
  await expect(entrees).toHaveCount(1);
  await expect(entrees.first()).toHaveText('+ Créer une agence');
  await expect(cadre(page, 'agence').locator('.etape-menu-vide')).toHaveText('Aucune agence trouvée.');
  await entrees.first().click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Créer l’agence du fournisseur' })).toBeVisible(); // la fenêtre d'avant, inchangée
});

test('5.5 la liste met la proposition en premier, avec sa marque ; le choix courant est dit ; « Créer » reste en dernier', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  const champ = cadre(page, 'agence').locator('[data-role="case-agence"]');
  await champ.click();
  const options = cadre(page, 'agence').getByRole('option');
  await expect(options).toHaveCount(3); // la proposition, « À choisir » (vide la case, comme sur « Chantiers »), l'autre agence
  await expect(options.first()).toContainText('Point Q Matériaux'); // l'agence proposée d'après le SIRET
  await expect(options.nth(1)).toHaveText('À choisir');
  await expect(options.first().locator('[data-role="marque-proposee"]')).toHaveText('(lue sur la facture)');
  await expect(cadre(page, 'agence').locator('.etape-menu-entree').last()).toHaveText('+ Créer une agence');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturerCadres(page, info, '5-5-liste-agence-clair');
  await options.last().click(); // un autre choix : il s'associe tout de suite
  await expect(champ).toContainText(/Loxbel Location/);
  await champ.click();
  await expect(options.filter({ hasText: 'Loxbel Location' }).locator('[data-role="choix-actuel"]')).toHaveText('(choix actuel)');
});

test('5.5c chercher filtre sans effacer le choix : la liste reste ouverte ; quitter sans choisir ne change rien', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  const champ = cadre(page, 'agence').locator('[data-role="case-agence"]');
  const chercher = cadre(page, 'agence').getByRole('searchbox', { name: 'Chercher une agence' });
  const options = cadre(page, 'agence').getByRole('option');
  await champ.click();
  await expect(chercher).toBeFocused();
  await chercher.pressSequentially('Lox');
  await expect(options).toHaveCount(1);
  await expect(options.first().locator('b')).toHaveText('Lox'); // ce qui est tapé ressort
  await expect(champ).toContainText('Point Q Matériaux'); // le choix n'a pas été effacé
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  await page.locator('h1').click(); // quitter la liste sans choisir
  await expect(page.locator('[data-role="menu-case"]')).toHaveCount(0);
  await expect(champ).toContainText('Point Q Matériaux');
  await champ.click();
  await chercher.fill('Lox');
  await options.first().click();
  await expect(champ).toContainText(/Loxbel Location/);
});

test('5.9 options de champIntelligent sans effet par défaut (comportement) : ni case, ni « Créer » sans texte, libellé « Créer « texte » » conservé', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  const r = await page.evaluate(async () => {
    const { champIntelligent } = await import('/js/os/ui.js');
    const fournir = (saisie) => ({ resultats: [{ id: '1', libelle: 'Alpha', segments: [{ texte: 'Alpha', fort: false }] }], creer: saisie.length > 2 ? saisie : undefined });
    const dessiner = (options) => { const c = champIntelligent({ etiquette: 'Essai', fournir, valeur: { id: '1', libelle: 'Alpha' }, ...options }); document.body.append(c.element); return c; };
    const lire = (c, texte) => { c.entree.value = texte; c.entree.dispatchEvent(new Event('input')); const l = c.element.querySelector('.suggestions'); return { cases: l.querySelectorAll('.suggestion-case').length, creer: [...l.querySelectorAll('.suggestion-creer')].map((e) => e.textContent.trim()), fixe: l.querySelectorAll('.creer-fixe').length, effaceChoix: !c.choix() }; };
    const defaut = dessiner({ surCreation: async () => null });
    const sansTexte = lire(defaut, 'A');
    const avecTexte = lire(defaut, 'Zeta');
    const sansCreation = lire(dessiner({}), 'Zeta');
    return { sansTexte, avecTexte, sansCreation };
  });
  expect(r.sansTexte).toEqual({ cases: 0, creer: [], fixe: 0, effaceChoix: true }); // défaut : taper efface le choix (comportement des autres écrans)
  expect(r.avecTexte.creer).toEqual(['Créer « Zeta »']);
  expect(r.avecTexte.cases + r.avecTexte.fixe).toBe(0);
  expect(r.sansCreation.creer).toEqual([]);
});

test('5.10 refus du serveur à la création d’un chantier : la fenêtre reste ouverte avec le message, rien n’est choisi ni annoncé', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.refusCreationChantier = 'Création refusée : chantier en double.'; });
  await cadre(page, 'chantier').getByRole('combobox').click();
  await cadre(page, 'chantier').getByRole('option').last().click();
  const fenetre = page.getByRole('dialog');
  await fenetre.locator('[data-champ="nom"]').fill('Chantier refusé');
  await fenetre.getByRole('button', { name: 'Créer le chantier' }).click();
  await expect(fenetre.locator('[data-erreur="fenetre"]')).toContainText('Création refusée : chantier en double.');
  await expect(fenetre).toBeVisible();
  await expect(fenetre.locator('[data-champ="nom"]')).toHaveValue('Chantier refusé'); // la saisie est gardée
  await expect(page.locator('.toast')).toHaveCount(0);
  await fenetre.getByRole('button', { name: 'Annuler' }).click();
  await expect(cadre(page, 'chantier').locator('[data-role="donnee-manquante"]')).toHaveCount(1); // toujours aucun chantier
});

test('5.11 au clavier : flèches bas puis Entrée sur « Créer un chantier » ouvre la fenêtre ; clients déjà connus proposés dans « Client »', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  const champ = cadre(page, 'chantier').getByRole('combobox', { name: 'Chantier' });
  await champ.click();
  await page.keyboard.press('ArrowDown', { delay: 20 }); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); // 2 chantiers, puis la ligne « Créer »
  await expect(cadre(page, 'chantier').locator('.suggestion-creer.actif')).toHaveText('Créer un chantier');
  await page.keyboard.press('Enter');
  const fenetre = page.getByRole('dialog');
  await expect(fenetre.getByRole('heading', { name: 'Nouveau chantier' })).toBeVisible();
  await fenetre.locator('[data-champ="client"]').fill('Client fic');
  await expect(fenetre.getByRole('option', { name: 'Client fictif' })).toBeVisible(); // client d'un chantier existant
});

test('5.12 listes illisibles : les champs sont éteints, pas de « – ⓘ » trompeur, message et « Réessayer » inchangés', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirListe(page);
  await page.evaluate(() => { window.__faux.listesEnPanne = true; });
  await page.locator('tr[data-facture="a1"], tr[data-facture="a1"]').first().click();
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-etat="listes-illisibles"]')).toBeVisible();
  await expect(cadre(page, 'chantier').getByRole('combobox')).toBeDisabled();
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"]')).toHaveCount(0); // liste de choix unique : rien à ouvrir, « – ⓘ » dit pourquoi
  await expect(cadre(page, 'agence').locator('[data-role="agence-facture"] [data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(bloc(page, 'decision').locator('[data-role="donnee-manquante"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeDisabled();
});

test('5.6 avec des alertes : bloc gris à barre jaune, sans orange, « N points d’attention », jamais le mot « avertissement »', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a14'); // doublon, et lignes non lues (Contrôles 1 : « Lignes non lues : obligatoire » demande un motif) : deux alertes
  const decision = bloc(page, 'decision');
  const alertes = decision.locator('[data-role="alertes-decision"]');
  await expect(alertes).toBeVisible();
  await expect(alertes.locator('b')).toHaveText('2 points d’attention');
  await expect(cadre(page, 'agence').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await cadre(page, 'agence').locator('[data-role="case-agence"]').click(); // une autre agence : l'alerte « nom du fournisseur différent » s'ajoute
  await cadre(page, 'agence').getByRole('option', { name: /Loxbel Location/ }).click();
  await expect(alertes.locator('b')).toHaveText('3 points d’attention');
  await expect(alertes).toContainText('pour accepter quand même, explique pourquoi (au moins 3 caractères).');
  const style = await alertes.evaluate((e) => { const c = getComputedStyle(e); return { barre: c.borderLeftWidth, couleurBarre: c.borderLeftColor }; });
  expect(style.barre).toBe('3px');
  expect(style.couleurBarre).toBe(await couleurDe(page, '--accent-trait'));
  const orange = await couleurDe(page, '--attention');
  const couleursDuCadre = await decision.evaluate((e) => [e, ...e.querySelectorAll('*')].flatMap((n) => { const c = getComputedStyle(n); return [c.color, c.backgroundColor, c.borderLeftColor, c.borderTopColor]; }));
  expect(couleursDuCadre).not.toContain(orange);
  expect((await motsVisibles(decision)).toLowerCase()).not.toMatch(/avertiss|averti/);
  await capturerCadres(page, info, '5-6-points-d-attention');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
  await capturerCadres(page, info, '5-6-points-d-attention-clair');
});

test('5.7 « Refuser » n’est pas rouge ; « Accepter » éteint est gris plein et la phrase d’aide s’affiche', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a3');
  const decision = bloc(page, 'decision');
  const refuser = decision.locator('[data-action="rejeter"]'); // spec 10 (PR 10c) : « ✕ Rejeter » à la place de « Refuser »
  await expect(refuser).toHaveClass(/bouton-secondaire/);
  await expect(refuser).not.toHaveClass(/bouton-danger/);
  expect(await refuser.evaluate((e) => getComputedStyle(e).color)).not.toBe(await couleurDe(page, '--retard'));
  const accepter = decision.locator('[data-action="accepter"]');
  await expect(accepter).toBeDisabled();
  expect(await accepter.evaluate((e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.opacity]; })).toEqual([await couleurDe(page, '--gris'), '1']); // gris plein
  await expect(decision.locator('[data-role="aide-accepter"]')).toHaveText('« Accepter » est grisé tant que l’agence n’est pas choisie.');
  await capturerCadres(page, info, '5-7-boutons');
  await expect(cadre(page, 'decision').locator('[data-role="alertes-decision"]')).toHaveCount(1); // cette facture a des alertes : le bloc est dans le cadre Ta décision (pas dans les deux autres)
  await expect(cadre(page, 'chantier').locator('[data-role="alertes-decision"]')).toHaveCount(0);
});

test('5.8 sans chantier ni agence : « – ⓘ » dans les deux champs, la bulle dit pourquoi ; la ligne reste visible', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a3');
  for (const [nom, texte] of [['chantier', BULLE_M1], ['agence', BULLE_M2]]) {
    const c = cadre(page, nom);
    if (nom === 'agence') { // 23/12/2026 (liste de choix unique) : « À choisir » et son ⓘ
      await expect(c.locator('[data-role="case-agence"]')).toHaveAttribute('data-style', 'afaire');
      await expect(c.locator('.case-agence-ligne [data-role="bulle-info"]')).toHaveText(texte);
      continue;
    }
    const manque = c.locator('[data-role="donnee-manquante"]');
    await expect(manque).toHaveCount(1);
    await expect(manque.locator('[aria-hidden="true"]').first()).toHaveText('–');
    await expect(manque.locator('[data-role="bulle-info"]')).toHaveText(texte);
    await expect(c.getByRole('combobox')).toBeVisible(); // le champ reste là
  }
  await cadre(page, 'chantier').locator('button[data-role="info"]').click();
  await expect(cadre(page, 'chantier').locator('[data-role="bulle-info"]')).toBeVisible();
  await capturerCadres(page, info, '5-8-donnee-manquante');
  // un chantier choisi : plus de « – ⓘ » dans le champ
  await cadre(page, 'chantier').getByRole('combobox').click();
  await cadre(page, 'chantier').getByRole('option', { name: /Villa Orvaline/ }).click();
  await expect(cadre(page, 'chantier').locator('[data-role="donnee-manquante"]')).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------
// 07/12/2026 : après « Rouvrir la facture », l'agence et le chantier d'avant sont PROPOSÉS (vue v_reprise_reouverture, 068). Un test par critère (RP1 à RP7), ordinateur seulement.
const MENTION = 'Repris de la décision précédente : vérifie que c’est bon';
const champAgenceDe = (page) => page.locator('[data-role="case-agence"]');
const champChantierDe = (page) => page.getByRole('combobox', { name: 'Chantier' });
const mentionAgence = (page) => bloc(page, 'champs').locator('[data-role="agence-reprise"]'); // A4 : la case « Agence » de « La facture »
const mentionChantier = (page) => bloc(page, 'decision').locator('[data-role="chantier-repris"]');
const H1_ACCEPTEE = { h1: { etablissement_id: 'ag2', chantier_id: 'c1' } };
/**
 * A4 « fiche sans Rouvrir » (22/12/2026) : le bouton « Rouvrir la facture » de la carte « Décision » est retiré ; la réouverture reste une porte (assistant ; crayon du code ou
 * de l'unité d'une ligne jusqu'à B1b). Ces tests de reprise (RP) la jouent donc par la porte du faux réseau, puis rouvrent la fiche : ce qu'ils vérifient (l'agence et le
 * chantier d'avant proposés) ne change pas.
 */
async function rouvrirIci(page) {
  const id = page.url().split('/').pop();
  await page.evaluate(async (fid) => {
    await window.__accesBase.fetchImpl('https://base.exemple.test/action/rouvrir_facture', { method: 'POST', body: JSON.stringify({ facture_id: fid, motif: 'Erreur de saisie' }) });
    location.hash = '#/achatsfactures/liste';
  }, id);
  await expect(page).not.toHaveURL(/examiner/);
  await page.evaluate((fid) => { location.hash = `#/achatsfactures/examiner/${fid}`; }, id);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1);
  await expect(bloc(page, 'decision').locator('[data-cadre]')).toHaveCount(2); // A4 : « Ta décision » et « Chantier » ; l'agence est dans « La facture »
}

test('RP1 RP2 RP3 après « Rouvrir », l’agence et le chantier d’avant sont préremplis, avec la mention ; rien n’est enregistré', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'h1', { remplacements: H1_ACCEPTEE });
  await rouvrirIci(page);
  await expect(champAgenceDe(page)).toContainText(/Agence Centre/);
  await expect(champChantierDe(page)).toHaveValue(/Villa Orvaline/);
  await expect(mentionAgence(page)).toHaveText(MENTION);
  await expect(mentionChantier(page)).toHaveText(MENTION);
  expect((await gestesPorte(page)).map((g) => g.action)).toEqual(['rouvrir']);
  expect(await decisionsPorte(page)).toHaveLength(0);
  await capturerCadres(page, info, 'RP1-repris');
  // Modifiable : un autre choix retire la mention du champ changé seulement.
  await champAgenceDe(page).click();
  await page.getByRole('option', { name: /Agence Nord/ }).click();
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(mentionAgence(page)).toHaveCount(0);
  await expect(mentionChantier(page)).toHaveText(MENTION);
});

test('RP4 ancienne agence ou ancien chantier plus proposable : champs comme d’habitude, sans erreur', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a2', { reprises: { a2: { facture_id: 'a2', chantier_id: 'c2', etablissement_id: 'ag-disparue' } } }); // c2 est terminé
  await expect(champChantierDe(page)).toHaveValue('');
  await expect(mentionAgence(page)).toHaveCount(0);
  await expect(mentionChantier(page)).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[role="alert"]')).toHaveCount(0);
  await capturerCadres(page, info, 'RP4-plus-proposable');
});

test('RP5 facture jamais rouverte : agence proposée d’après la facture et chantier vide, comme avant', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1');
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(champChantierDe(page)).toHaveValue('');
  await expect(mentionAgence(page)).toHaveCount(0);
  await expect(mentionChantier(page)).toHaveCount(0);
  await capturerCadres(page, info, 'RP5-jamais-rouverte');
});

test('RP6 deux réouvertures : la dernière décision est reprise', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'h1', { remplacements: H1_ACCEPTEE });
  await rouvrirIci(page);
  await champAgenceDe(page).click();
  await page.getByRole('option', { name: /Agence Nord/ }).click();
  const motif = bloc(page, 'decision').locator('[data-champ="motif-acceptation"]');
  if (await motif.count()) await motif.fill('Vérifié avec le fournisseur');
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 */;
  await rouvrirIci(page);
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(champChantierDe(page)).toHaveValue(/Villa Orvaline/);
  await expect(mentionAgence(page)).toHaveText(MENTION);
  await capturerCadres(page, info, 'RP6-derniere');
});

for (const [cas, code] of [['panne', 500], ['refus 403 de la porte', 403]]) test(`RP7 lecture de la reprise en échec (${cas}) : l’écran marche comme avant, sans message d’erreur`, async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1', { repriseEnPanne: code, reprises: { a1: { facture_id: 'a1', chantier_id: 'c1', etablissement_id: 'ag2' } } });
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(champChantierDe(page)).toHaveValue('');
  await expect(mentionAgence(page)).toHaveCount(0);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeEnabled();
  await expect(bloc(page, 'decision').locator('[role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(1) /* A4 : plus d'étiquette « À traiter » */;
  await capturerCadres(page, info, `RP7-lecture-en-echec-${code}`);
});

test('RP8 facture refusée puis rouverte (ni agence ni chantier à la décision) : comme avant', async ({ page }, info) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1', { reprises: { a1: { facture_id: 'a1', chantier_id: null, etablissement_id: null } } });
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(bloc(page, 'champs').locator('[data-role="case-agence"][data-style="proposee"]')).toBeVisible();
  await expect(champChantierDe(page)).toHaveValue('');
  await expect(mentionAgence(page)).toHaveCount(0);
  await capturerCadres(page, info, 'RP8-refusee-rouverte');
});

test('RP9 un chantier repris n’éteint pas les flèches « N sur M » (rien n’a été saisi)', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1', { reprises: { a1: { facture_id: 'a1', chantier_id: 'c1', etablissement_id: 'ag1' } } });
  await expect(mentionChantier(page)).toHaveText(MENTION);
  const nav = page.locator('[data-role="de-navigation"]');
  const texte = (await nav.locator('[data-role="de-nav-texte"]').innerText()).trim();
  await page.locator('[data-role="de-navigation"] button:not([disabled])').first().click();
  await expect(nav.locator('[data-role="de-nav-texte"]')).not.toHaveText(texte);
});

test('RP11 listes illisibles à l’ouverture : la reprise est posée après « Réessayer »', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirListe(page, { reprises: { a1: { facture_id: 'a1', chantier_id: 'c1', etablissement_id: 'ag1' } } });
  await page.evaluate(() => { window.__faux.listesEnPanne = true; }); // les listes tombent à l'ouverture de la facture (la liste, elle, est déjà là)
  await page.locator('tr[data-facture="a1"], tr[data-facture="a1"]').first().click();
  await expect(bloc(page, 'decision').locator('[data-etat="listes-illisibles"]')).toBeVisible();
  await page.evaluate(() => { window.__faux.listesEnPanne = false; });
  await bloc(page, 'decision').getByRole('button', { name: 'Réessayer' }).click();
  await expect(champChantierDe(page)).toHaveValue(/Villa Orvaline/);
  await expect(mentionChantier(page)).toHaveText(MENTION);
  await expect(mentionAgence(page)).toHaveText(MENTION);
});

test('RP12 le SIRET lu désigne une autre agence connue : l’ancienne agence n’est pas reprise, le chantier si', async ({ page }) => {
  test.skip(estTelephone(page), 'ordinateur seulement');
  await ouvrirExaminer(page, 'a1', { reprises: { a1: { facture_id: 'a1', chantier_id: 'c1', etablissement_id: 'ag2' } } });
  await expect(champAgenceDe(page)).toContainText(/Agence Nord/);
  await expect(mentionAgence(page)).toHaveCount(0);
  await expect(mentionChantier(page)).toHaveText(MENTION);
});

// Factures lues par notre moteur depuis le Courrier : extraction réduite (inventée).
const REDUITE = { date: '2026-11-18', iban: null, numero: 'FA-2026-0412', echeance: null, total_ht: 100, total_ttc: 120, total_tva: 20, fournisseur: { nom: 'Point Q Matériaux', siren: SIRET_PP.slice(0, 9), siret: SIRET_PP } };

test('2 extraction réduite : la facture s’ouvre depuis la liste puis par son adresse, avec tous ses contrôles', async ({ page }) => {
  // L'identité de l'espace doit être réglée (inventée) : sans elle, le contrôle « Destinataire » sort avant la ligne qui plantait.
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: { extraction: REDUITE } } });
  await versVerifications(page);
  await expect(bloc(page, 'champs')).toBeVisible();
  await expect(page.getByText('Destinataire non lu').first()).toBeAttached();
  await page.reload(); // l'adresse examiner/<id> ouverte directement
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.getByText('Destinataire non lu').first()).toBeAttached();
});

test('S1 12/12/2026 : annuaire officiel indisponible ou muet : le SIRET du fournisseur n’est ni « non contrôlé » ni à confirmer, il reste vert', async ({ page }, info) => {
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: { extraction: { ...REDUITE, annuaire: { interroge: true, disponible: false } } } } });
  await versVerifications(page);
  const siret = bloc(page, 'controles').locator('li[data-controle="siret"]');
  await expect(siret).toHaveAttribute('data-etat', 'ok');
  await expect(siret).toContainText(`SIRET lu : ${SIRET_PP}`);
  await expect(bloc(page, 'controles')).not.toContainText('annuaire indisponible');
  await photoControles(page, { path: `${DOSSIER}S1-siret-sans-annuaire-${info.project.name}.png` });
});

test('3 une erreur au dessin affiche un message avec « Réessayer », puis la facture revient', async ({ page }) => {
  test.info().annotations.push({ type: 'erreurs-reseau-attendues', description: 'erreur de dessin provoquée, écrite dans la console' });
  await page.addInitScript(() => {
    const vrai = Number.prototype.toLocaleString;
    Number.prototype.toLocaleString = function (...a) { if (window.__casse) throw new TypeError('panne d’essai'); return vrai.apply(this, a); };
  });
  await ouvrirListe(page);
  await page.evaluate(() => { window.__casse = true; });
  await page.evaluate(() => { location.hash = '#/achatsfactures/examiner/a1'; });
  const erreur = page.locator('[data-role="examiner"] [data-etat="erreur"]');
  await expect(erreur).toContainText('Impossible d’afficher cette facture. Réessaie.');
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(page.locator('[data-role="de-navigation"]')).toBeVisible(); // le redessin qui suit garde le même message
  await expect(erreur).toContainText('Impossible d’afficher cette facture. Réessaie.');
  await page.evaluate(() => { window.__casse = false; });
  await erreur.locator('[data-action="reessayer"]').click();
  await expect(bloc(page, 'champs')).toBeVisible();
});

test('J5-1 « Nos contrôles » : « Destinataire » lit Réglages > Mon espace > Identité légale ; fenêtre courte (07/12/2026)', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 1900 });
  const destinataire = () => bloc(page, 'controles').locator('li[data-controle="destinataire"]');
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  await expect(destinataire()).toContainText('SIREN à renseigner : Réglages > Mon espace > Identité légale');
  await ecrireDocument('reglages_maison/identite', { raison_sociale: 'Entreprise Exemple', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
  await page.reload();
  await versVerifications(page);
  await expect(destinataire()).toContainText('SIREN conforme : 987654324');
  await photoControles(page, { path: `${DOSSIER}J5-1-nos-controles-${info.project.name}.png` });
  await bloc(page, 'controles').getByRole('button', { name: 'Nos contrôles anti-arnaque' }).click();
  await expect(page.getByRole('dialog').locator('[data-controle="bons_deja_factures"]')).toHaveCount(1); // lot 2 des bons de livraison (179) : + « Bons de livraison »
  await expect(page.getByRole('dialog').locator('[data-controle]')).toHaveCount(10); // Contrôles 1 : + « Numéro et date »
  await expect(page.getByRole('dialog')).not.toContainText(/Bientôt|Un exemple|garantie/);
  await page.getByRole('dialog').screenshot({ path: `${DOSSIER}J5-1-fenetre-${info.project.name}.png` });
});

// 11/12/2026 : « Destinataire » compare le nom sans forme juridique (en tête ou en fin), sans espaces ni ponctuation. Noms inventés.
for (const [cas, nom, etat, phrase] of [
  ['DEST-1 forme juridique et barre oblique : nom concordant, vert sans numéro (B7, 22/12/2026)', 'Scop/Entreprise Test', 'ok', 'Nom concordant'],
  ['DEST-2 un nom vraiment différent reste une anomalie (pas de comparaison par morceau)', 'Entreprise Test Services', 'anomalie', 'Adressée à « Entreprise Test Services »'],
]) {
  test(`${cas}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 1280, height: 1900 });
    const a1 = listeComplete().find((f) => f.id === 'a1');
    const extraction = { ...a1.extraction, destinataire: { nom, siret: null, siren: null, adresse: null } };
    await ecrireDocument('reglages_maison/identite', { raison_sociale: 'SCOP ENTREPRISE TEST', siren: '987654324', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '', ligne_journal: 'ligneAdmin0000001' });
    await ouvrirExaminer(page, 'a1', { remplacements: { a1: { extraction } } });
    await versVerifications(page);
    const destinataire = bloc(page, 'controles').locator('li[data-controle="destinataire"]');
    await expect(destinataire).toHaveAttribute('data-etat', etat);
    await expect(destinataire).toContainText(phrase);
    await photoControles(page, { path: `${DOSSIER}${cas.slice(0, 6)}-destinataire-${info.project.name}.png` });
  });
}

// B7 (22/12/2026) : plus d'alerte pour un SIREN absent ; adresse seule avec un autre nom = orange + « Ajouter aux noms de l'entreprise » (porte alias_client_*, simulée ici). Noms inventés.
/** Avant l'ouverture : la porte `alias_client_*` simulée (le faux réseau de ce fichier ne la connaît pas) ; `peut` : réponse de alias_client_lire. */
// `refus` : [{ statut, code, ajoute }] rendus dans l'ordre (`ajoute` : le nom est déjà dans la liste, comme si un autre onglet l'avait accepté) ; `delai` : ms avant la réponse
// d'acceptation (double clic) ; `alias_client_retirer` : la corbeille de la carte des Réglages (relecture Fable de la PR 1309, C3).
async function porteAlias(page, { peut = true, accepte = null, refus = [], lirePanne = false, delai = 0 } = {}) {
  await page.addInitScript((o) => {
    let alias = [];
    const refus = [...o.refus];   // A1 : refus rendus dans l'ordre par alias_client_accepter (puis acceptation)
    window.__aliasAppels = [];
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    let reel;
    Object.defineProperty(window, '__accesBase', { configurable: true, get: () => reel, set: (v) => {
      const avant = v.fetchImpl;
      reel = { ...v, fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (!chemin.startsWith('/action/alias_client_')) return avant(url, init);
        const corps = JSON.parse(init.body ?? '{}');
        window.__aliasAppels.push({ chemin, corps });
        if (chemin === '/action/alias_client_lire') return o.lirePanne ? rep({ message: 'panne' }, 503) : rep({ ok: true, peut_modifier: o.peut, alias, ...(corps.details ? { retenus: [], vus: {} } : {}) });
        if (chemin === '/action/alias_client_ajouter') { alias = [...alias, corps.nom]; return rep({ ok: true, alias }); }
        if (chemin === '/action/alias_client_retirer') { alias = alias.filter((x) => x !== corps.nom); return rep({ ok: true, alias }); }
        // A1 : la vraie porte relit la facture et prend elle-même le nom ; ici, le nom que le test dit accepter (`accepte`).
        if (chemin === '/action/alias_client_accepter') {
          if (o.delai) await new Promise((f) => setTimeout(f, o.delai));
          const r = refus.shift();
          if (r?.ajoute && !alias.includes(o.accepte)) alias = [...alias, o.accepte];
          if (r) return rep({ code: r.code, message: 'refus simulé' }, r.statut);
          alias = [...alias, o.accepte]; return rep({ ok: true, alias });
        }
        return rep({ code: 'action_inconnue', message: 'Action inconnue.' }, 404);
      } };
    } });
  }, { peut, accepte, refus, lirePanne, delai });
}
const IDENTITE_ADRESSE = { raison_sociale: 'SCOP ENTREPRISE TEST', siren: '987654324', adresse_ligne1: '2 rue des Essais', adresse_ligne2: '', code_postal: '00000', ville: 'Villetest', ligne_journal: 'ligneAdmin0000001' };
async function examinerDestinataire(page, destinataire, { extraction = {}, identite = IDENTITE_ADRESSE, ...options } = {}) {
  await page.setViewportSize({ width: 1280, height: 1900 });
  const a1 = listeComplete().find((f) => f.id === 'a1');
  await ecrireDocument('reglages_maison/identite', identite);
  await ouvrirExaminer(page, 'a1', { ...options, remplacements: { a1: { extraction: { ...a1.extraction, ...extraction, destinataire: { nom: null, siret: null, siren: null, adresse: null, ...destinataire } } } } });
  await versVerifications(page);
  return bloc(page, 'controles').locator('li[data-controle="destinataire"]');
}

test('DEST-3 D2 nom de l\'entreprise seul, sans numéro ni adresse : vert « Nom concordant », aucun bouton', async ({ page }, info) => {
  await porteAlias(page);
  const ligne = await examinerDestinataire(page, { nom: 'Entreprise Test' });
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Nom concordant');
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  await photoControles(page, { path: `${DOSSIER}DEST-3-nom-seul-vert-${info.project.name}.png` });
});

test('DEST-4 D1 nom et adresse de la fiche : vert « Nom et adresse concordants »', async ({ page }, info) => {
  await porteAlias(page);
  const ligne = await examinerDestinataire(page, { nom: 'SCOP Entreprise Test', adresse: '2 rue des Essais 00000 Villetest' });
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Nom et adresse concordants');
  await photoControles(page, { path: `${DOSSIER}DEST-4-nom-et-adresse-vert-${info.project.name}.png` });
});

test('DEST-5 D5 adresse de la fiche sans nom lu : orange, texte validé, aucun bouton (rien à ajouter)', async ({ page }, info) => {
  await porteAlias(page);
  const ligne = await examinerDestinataire(page, { adresse: '2 rue des Essais 00000 Villetest' });
  await expect(ligne).toHaveAttribute('data-etat', 'alerte');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Destinataire à vérifier : l’adresse correspond, mais pas de nom lu');
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  await photoControles(page, { path: `${DOSSIER}DEST-5-adresse-sans-nom-${info.project.name}.png` });
});

// A1 « Accepter ce nom » (22/12/2026, décision du propriétaire de 3 h 01, dessin page 3 validé). Un test par critère du brief (16, 17, 19, 20, 21, 22). Noms inventés.
const NOM_LU = 'ENTREPRISE EXEMPLE BÂTIMENT';
const appelsAccepter = (page) => page.evaluate(() => window.__aliasAppels.filter((a) => a.chemin === '/action/alias_client_accepter').map((a) => a.corps));
const PHRASE_PAGE_3 = 'L’adresse lue n’est pas celle de Mon espace. Vérifie sur le PDF que la facture est bien pour l’entreprise. Ce nom sera accepté sur toutes les factures.';

test('16 [A1] DEST-6 adresse de la fiche avec un autre nom : le nom lu et « Accepter ce nom » ; un clic sans risque passe par la porte (la facture seule, pas le nom) et la ligne passe au vert sans recharger', async ({ page }, info) => {
  await porteAlias(page, { accepte: NOM_LU });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await expect(ligne).toHaveAttribute('data-etat', 'alerte');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Destinataire à vérifier : l’adresse correspond, mais le nom lu est différent');
  await expect(ligne.locator('[data-role="nom-lu-destinataire"]')).toHaveText(`Nom lu : « ${NOM_LU} »`);
  const bouton = ligne.locator('[data-action="accepter-nom"]');
  await expect(bouton).toHaveText('Accepter ce nom');
  // A2-1 (rappel obligatoire d'« Acquitter 2 ») : la bulle du titre explique les deux gestes ; base sans 142 : pas de bouton « Acquitter » sur la ligne (AE-17).
  await expect(ligne.locator('b + [data-role="info"]')).toHaveAttribute('aria-label', /Acquitter : c’est bon pour cette facture seulement\. Accepter : c’est bon pour cette facture et pour toutes les suivantes\./);
  await expect(ligne.locator('[data-action="acquitter"]')).toHaveCount(0);
  await photoControles(page, { path: `${DOSSIER}A1-16a-orange-avec-bouton-${info.project.name}.png` });
  expect(await appelsAccepter(page)).toEqual([]);
  await bouton.click();
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Adressée à l’entreprise (nom accepté)');
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  expect(await appelsAccepter(page)).toEqual([{ type: 'nom', facture_id: 'a1' }]);
  await photoControles(page, { path: `${DOSSIER}A1-16b-apres-clic-vert-${info.project.name}.png` });
});

test('17 [A1] dessin page 3 (validé) : nom risqué (adresse approchée) : le 1er clic déplie la phrase EXACTE dans la ligne, « Accepter quand même » / « Annuler » ; Annuler remet le bouton ; Accepter quand même enregistre avec l’avertissement', async ({ page }, info) => {
  await porteAlias(page, { accepte: NOM_LU });
  // Mon espace sans code postal : la rue concorde (orange), mais ce n'est pas « rue ET code postal » de la fiche : avertissement « adresse ».
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais Villetest' }, { identite: { ...IDENTITE_ADRESSE, code_postal: '' } });
  await expect(ligne).toHaveAttribute('data-etat', 'alerte');
  const bouton = ligne.locator('[data-action="accepter-nom"]');
  await expect(bouton).toHaveText('Accepter ce nom');
  await photoControles(page, { path: `${DOSSIER}A1-17a-nom-risque-bouton-${info.project.name}.png` });
  await bouton.click();
  const cadre = ligne.locator('[data-role="avertissement-nom"]');
  await expect(cadre.locator('[data-role="avertissement-nom-phrase"]')).toHaveText(PHRASE_PAGE_3);
  await expect(cadre.locator('button')).toHaveText(['Accepter quand même', 'Annuler']);
  await expect(page.locator('dialog[open], .fenetre')).toHaveCount(0);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  expect(await appelsAccepter(page)).toEqual([]);
  // Retouche du 22/12/2026 (réponse 2 du propriétaire) : aucun bouton mis en avant (la souris, restée sur place au-dessus de « Accepter quand même », ne le borde pas de jaune) ;
  // « Annuler » a le focus, sans contour après un clic de souris.
  await expect(cadre.locator('[data-action="annuler-accepter-nom"]')).toBeFocused();
  const allure = (action) => cadre.locator(`[data-action="${action}"]`).evaluate((b) => { const s = getComputedStyle(b); return [s.borderTopColor, s.backgroundColor, s.color, s.outlineStyle]; });
  expect(await allure('accepter-nom-quand-meme')).toEqual(await allure('annuler-accepter-nom'));
  await photoControles(page, { path: `${DOSSIER}A1-17b-avertissement-deplie-${info.project.name}.png` });
  // Relecture Fable C6 : le même état en thème clair ET en thème sombre.
  for (const theme of ['clair', 'sombre']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await photoControles(page, { path: `${DOSSIER}A1-17b-avertissement-deplie-${theme}-${info.project.name}.png`, animations: 'disabled' });
  }
  await cadre.locator('[data-action="annuler-accepter-nom"]').click();
  await expect(cadre).toHaveCount(0);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveText('Accepter ce nom');
  expect(await appelsAccepter(page)).toEqual([]);
  // La touche Entrée, juste après l'ouverture, annule (le focus est sur « Annuler ») : rien n'est envoyé.
  await ligne.locator('[data-action="accepter-nom"]').click();
  await expect(cadre.locator('[data-action="annuler-accepter-nom"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cadre).toHaveCount(0);
  expect(await appelsAccepter(page)).toEqual([]);
  await ligne.locator('[data-action="accepter-nom"]').click();
  await ligne.locator('[data-action="accepter-nom-quand-meme"]').click();
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Adressée à l’entreprise (nom accepté)');
  expect(await appelsAccepter(page)).toEqual([{ type: 'nom', facture_id: 'a1', avertissement: 'adresse' }]);
  await photoControles(page, { path: `${DOSSIER}A1-17c-apres-accepter-quand-meme-${info.project.name}.png` });
});

test('17 [A1] DEST-8 lecture marquée (peut-être inversée) : bouton AVEC l’avertissement « marque » (décision de 3 h 01 : plus de « – ⓘ » qui renvoie aux Réglages)', async ({ page }, info) => {
  await porteAlias(page, { accepte: NOM_LU });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' }, { extraction: { fournisseur_doute: 'fournisseur_nom_du_client' } });
  await ligne.locator('[data-action="accepter-nom"]').click();
  await expect(ligne.locator('[data-role="avertissement-nom-phrase"]')).toHaveText('La lecture a peut-être échangé le fournisseur et le destinataire. Vérifie sur le PDF. Ce nom sera accepté sur toutes les factures.');
  await expect(ligne.locator('[data-role="sans-bouton-nom"]')).toHaveCount(0);
  await photoControles(page, { path: `${DOSSIER}A1-17d-avertissement-marque-${info.project.name}.png` });
});

for (const [risque, destinataire, phrase] of [
  ['forme', { nom: 'SCI ENTREPRISE TEST', adresse: '2 rue des Essais 00000 Villetest' }, 'Même nom, mais autre forme juridique : c’est peut-être une autre société. Ce nom sera accepté sur toutes les factures.'],
  ['rouge', { nom: NOM_LU, adresse: '9 chemin Inconnu 99999 Ailleurs' }, 'Ni ce nom ni cette adresse ne sont ceux de l’entreprise : la facture est peut-être pour quelqu’un d’autre. Ce nom sera accepté sur toutes les factures.'],
]) {
  test(`17 [A1] relecture Fable C6 : la phrase « ${risque} », dépliée dans la ligne, avec sa capture`, async ({ page }, info) => {
    await porteAlias(page, { accepte: NOM_LU });
    const ligne = await examinerDestinataire(page, destinataire);
    await ligne.locator('[data-action="accepter-nom"]').click();
    const cadre = ligne.locator('[data-role="avertissement-nom"]');
    await expect(cadre).toHaveAttribute('data-risque', risque);
    await expect(cadre.locator('[data-role="avertissement-nom-phrase"]')).toHaveText(phrase);
    await photoControles(page, { path: `${DOSSIER}A1-17d-avertissement-${risque}-${info.project.name}.png` });
  });
}

test('19 [A1] nom du fournisseur de la facture, puis lecture inversée calculée : « Nom lu : « … » – ⓘ », la bulle de chaque cas, aucun bouton', async ({ page }, info) => {
  await porteAlias(page, { accepte: NOM_LU });
  const a1 = listeComplete().find((f) => f.id === 'a1');
  const ligne = await examinerDestinataire(page, { nom: 'Matériaux Exemple', adresse: '2 rue des Essais 00000 Villetest' }, { extraction: { fournisseur: { ...a1.extraction.fournisseur, nom: 'MATERIAUX EXEMPLE' } } });
  await expect(ligne.locator('[data-role="nom-lu-destinataire"]')).toHaveText('Nom lu : « Matériaux Exemple »');
  await expect(ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]')).toHaveAttribute('aria-label', /ce nom est aussi celui du fournisseur de la facture/);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  await ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]').click();
  await photoControles(page, { path: `${DOSSIER}A1-19a-vendeur-sans-bouton-${info.project.name}.png` });
});

test('19 [A1] lecture inversée calculée (le fournisseur lu est l’entreprise) : rouge « corrige le fournisseur », « – ⓘ » avec la bulle « inverse », aucun bouton', async ({ page }, info) => {
  await porteAlias(page, { accepte: NOM_LU });
  const a1 = listeComplete().find((f) => f.id === 'a1');
  const ligne = await examinerDestinataire(page, { nom: 'VENDEUR INVENTE', adresse: '9 chemin Inconnu 99999 Ailleurs' },
    { extraction: { fournisseur: { ...a1.extraction.fournisseur, nom: 'SCOP ENTREPRISE TEST', siren: '987654324', siret: null } } });
  await expect(ligne).toHaveAttribute('data-etat', 'anomalie');
  await expect(ligne.locator('.controle-phrase')).toContainText('corrige le fournisseur');
  await expect(ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]')).toHaveAttribute('aria-label', /la lecture a sans doute échangé le fournisseur et le destinataire\. Corrige le fournisseur de la facture\./);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  await ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]').click();
  await photoControles(page, { path: `${DOSSIER}A1-19b-inverse-sans-bouton-${info.project.name}.png` });
});
test('19 bis [A1] relecture Fable B1 : lecture inversée sur une ligne ORANGE (le vendeur lu est à l’adresse de Mon espace) : phrase orange inchangée, « – ⓘ » avec la bulle « inverse », aucun bouton', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU });
  const a1 = listeComplete().find((f) => f.id === 'a1');
  const ligne = await examinerDestinataire(page, { nom: 'VENDEUR INVENTE', adresse: '2 rue des Essais 00000 Villetest' },
    { extraction: { fournisseur: { ...a1.extraction.fournisseur, nom: 'SCOP ENTREPRISE TEST', siren: '987654324', siret: null } } });
  await expect(ligne).toHaveAttribute('data-etat', 'alerte');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Destinataire à vérifier : l’adresse correspond, mais le nom lu est différent');
  await expect(ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]')).toHaveAttribute('aria-label', /la lecture a sans doute échangé le fournisseur et le destinataire/);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
});

test('20 [A1] DEST-7 compte non titulaire (peut_modifier faux) : le nom lu, « – ⓘ » avec la bulle des droits, aucun bouton ; porte des droits muette : « – ⓘ Pas disponible pour l’instant »', async ({ page }, info) => {
  await porteAlias(page, { peut: false });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await expect(ligne.locator('[data-role="nom-lu-destinataire"]')).toHaveText(`Nom lu : « ${NOM_LU} »`);
  await expect(ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]')).toHaveAttribute('aria-label', /Seul le titulaire de l’espace peut accepter un nom\./);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
  await ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]').click();
  await photoControles(page, { path: `${DOSSIER}A1-20a-compte-lecteur-${info.project.name}.png` });
});

test('20 [A1] porte des droits qui ne répond pas : « – ⓘ Pas disponible pour l’instant : recharge la page dans un instant. », aucun bouton', async ({ page }) => {
  await porteAlias(page, { lirePanne: true });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await expect(ligne.locator('[data-role="sans-bouton-nom"] [data-role="info"]')).toHaveAttribute('aria-label', /Pas disponible pour l’instant : recharge la page dans un instant\./);
  await expect(ligne.locator('[data-action="accepter-nom"]')).toHaveCount(0);
});

test('21 [A1] refus de la porte : le texte du code sous le bouton, le bouton redevient cliquable (« & », panne 503) ; 409 « avertissement différent » : l’identité est relue', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU, refus: [{ statut: 400, code: 'alias_caracteres' }, { statut: 503, code: 'alias_verification_impossible' }, { statut: 409, code: 'alias_avertissement_different' }] });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  const bouton = ligne.locator('[data-action="accepter-nom"]');
  await bouton.click();
  await expect(ligne.locator('[data-role="ajout-nom-erreur"]')).toHaveText('⚠ Lettres, chiffres, espaces et ponctuation simple seulement (pas de « + », « & », lettres grecques…).');
  await expect(bouton).toBeEnabled();
  await bouton.click();
  await expect(ligne.locator('[data-role="ajout-nom-erreur"]')).toHaveText('Le nom n’a pas pu être vérifié : réessaie dans un instant.');
  await bouton.click();
  await expect(ligne.locator('[data-role="ajout-nom-erreur"]')).toHaveText('La facture a changé : relis l’avertissement avant d’accepter.');
  await expect.poll(async () => (await page.evaluate(() => window.__aliasAppels.filter((a) => a.chemin === '/action/alias_client_lire').length))).toBeGreaterThan(1);
  await bouton.click();
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  expect((await appelsAccepter(page)).length).toBe(4);
});

test('22 [A1] effet immédiat (relecture Fable C3) : accepté sur une fiche, une AUTRE fiche du même nom, ouverte depuis la liste, est verte sans recharger ; la corbeille de la carte des Réglages retire le nom, l’alerte revient', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU });
  await page.setViewportSize({ width: 1280, height: 1900 });
  await ecrireDocument('reglages_maison/identite', IDENTITE_ADRESSE);
  const remplacer = (id, adresse) => { const f = listeComplete().find((x) => x.id === id); return { extraction: { ...f.extraction, destinataire: { nom: NOM_LU, siret: null, siren: null, adresse } } }; };
  // a1 : adresse de Mon espace (orange, un clic) ; a2 : même nom, adresse ailleurs (rouge tant que le nom n'est pas accepté).
  await ouvrirExaminer(page, 'a1', { remplacements: { a1: remplacer('a1', '2 rue des Essais 00000 Villetest'), a2: remplacer('a2', '9 chemin Inconnu 99999 Ailleurs') } });
  await versVerifications(page);
  const destinataire = () => bloc(page, 'controles').locator('li[data-controle="destinataire"]');
  await destinataire().locator('[data-action="accepter-nom"]').click();
  await expect(destinataire()).toHaveAttribute('data-etat', 'ok');
  // Retour à la LISTE (sans recharger), puis l'autre fiche : verte, « (nom accepté) ».
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
  await page.locator('tr[data-facture="a2"]').first().click();
  await expect(page).toHaveURL(/achatsfactures\/fournisseur\/fo2\/a2$/);
  await versVerifications(page);
  await expect(destinataire()).toHaveAttribute('data-etat', 'ok');
  await expect(destinataire().locator('.controle-phrase')).toHaveText('Adressée à l’entreprise (nom accepté)');
  // La carte des Réglages (le vrai composant, dans la même page) montre le nom ; sa corbeille le retire de la même mémoire.
  await page.evaluate(async () => {
    const { reglagesAliasClient } = await import('/js/modules/achatscommun/alias-client-carte.js');
    const zone = document.createElement('div'); zone.id = 'zone-carte-alias'; zone.style.marginLeft = '260px'; /* à côté du menu, pas dessous */ document.body.append(zone);
    reglagesAliasClient(zone, {});
  });
  const carte = page.locator('#zone-carte-alias');
  await expect(carte.locator('[data-role="alias"] .alias-nom')).toHaveText([NOM_LU]);
  await carte.locator('[data-action="retirer-alias"]').click();
  await carte.locator('[data-action="confirmer-retrait-alias"]').click();
  await expect(carte.locator('[data-role="alias-vide"]')).toBeVisible();
  // Retour à la liste puis a2 : l'alerte revient, sans recharger.
  await page.evaluate(() => document.getElementById('zone-carte-alias')?.remove());
  await page.goBack();
  await page.locator('tr[data-facture="a2"]').first().click();
  await versVerifications(page);
  await expect(destinataire()).toHaveAttribute('data-etat', 'anomalie');
  expect((await page.evaluate(() => window.__aliasAppels.map((a) => a.chemin))).filter((c) => c !== '/action/alias_client_lire')).toEqual(['/action/alias_client_accepter', '/action/alias_client_retirer']);
});

test('C4 [A1] relecture Fable : un double clic n’envoie qu’UNE acceptation (réponse lente de la porte), puis la ligne passe au vert', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU, delai: 400 });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await ligne.locator('[data-action="accepter-nom"]').dblclick();
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  expect((await appelsAccepter(page)).length).toBe(1);
});
test('C4 [A1] deux onglets : l’autre onglet a déjà accepté ce nom ; ici, 409 « déjà accepté » : la liste est relue et la ligne passe au vert', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU, refus: [{ statut: 409, code: 'alias_rien_a_accepter', ajoute: true }] });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await ligne.locator('[data-action="accepter-nom"]').click();
  await expect(ligne).toHaveAttribute('data-etat', 'ok');
  await expect(ligne.locator('.controle-phrase')).toHaveText('Adressée à l’entreprise (nom accepté)');
  expect((await appelsAccepter(page)).length).toBe(1);
});
test('C5 [A1] relecture Fable : serveur pas encore republié (404 action inconnue) : « Pas disponible pour l’instant : recharge la page dans un instant. », jamais « Réessaie »', async ({ page }) => {
  await porteAlias(page, { accepte: NOM_LU, refus: [{ statut: 404, code: 'action_inconnue' }] });
  const ligne = await examinerDestinataire(page, { nom: NOM_LU, adresse: '2 rue des Essais 00000 Villetest' });
  await ligne.locator('[data-action="accepter-nom"]').click();
  await expect(ligne.locator('[data-role="ajout-nom-erreur"]')).toHaveText('Pas disponible pour l’instant : recharge la page dans un instant.');
  await expect(ligne).not.toContainText('Réessaie');
});

// Retouche du 07/12/2026 : le PDF de la fiche facture dans un cadre A4, la page entière, avec « Page x sur N ».
const numeroPage = (page) => page.locator('[data-role="numero-page"]');
const boutonPage = (page, sens) => page.locator(`[data-action="page-${sens}"]`);
/** Où est la feuille `n` par rapport au cadre (en pixels) : positif ou nul des quatre côtés = on la voit entière. */
const marges = (page, n) => page.evaluate((i) => {
  const c = document.querySelector('[data-role="pdf-defilement"]').getBoundingClientRect();
  const p = document.querySelector(`canvas[data-page="${i}"]`).getBoundingClientRect();
  return { haut: p.top - c.top, bas: c.bottom - p.bottom, gauche: p.left - c.left, droite: c.right - p.right, cadre: [c.width, c.height, c.bottom], page: p.height / p.width };
}, n);
async function ouvrirPdf(page, pagesPdf) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ouvrirExaminer(page, 'a1', { pagesPdf });
  await expect(numeroPage(page)).toHaveText(`Page 1 sur ${pagesPdf}`, { timeout: 15000 });
  await expect.poll(async () => Math.round((await marges(page, 1)).page * 100)).toBe(142);
}

test('PA1 cadre à la forme d\'une feuille A4 : à 100 %, la page entière se voit à l\'écran sans défiler', async ({ page }) => {
  await ouvrirPdf(page, 3);
  const m = await marges(page, 1);
  const [largeur, hauteur, bas] = m.cadre;
  expect(Math.abs(hauteur / largeur - Math.SQRT2)).toBeLessThan(0.03);
  for (const cote of ['haut', 'bas', 'gauche', 'droite']) expect(m[cote], cote).toBeGreaterThanOrEqual(0);
  expect(bas).toBeLessThanOrEqual(800);
  // presque toute la hauteur de l'écran sous l'en-tête et les barres d'onglets (16/12/2026 : la facture ouverte seule a maintenant la rangée de ses onglets principaux, « Factures » surligné)
  const barres = await page.locator('.barres-collantes').evaluate((e) => e.getBoundingClientRect().height);
  expect(barres).toBeLessThanOrEqual(40); // une seule rangée (pas de sous-onglets) : la soustraction ne peut pas cacher un cadre écrasé
  expect(hauteur).toBeGreaterThan(560 - barres);
});

test('PA2 « Page 1 sur N » et ‹ › : éteintes aux bouts, flèches du clavier, le numéro suit la molette ; une seule page : les deux éteintes', async ({ page }) => {
  await ouvrirPdf(page, 3);
  await expect(boutonPage(page, 'precedente')).toBeDisabled();
  await boutonPage(page, 'suivante').click();
  await expect(numeroPage(page)).toHaveText('Page 2 sur 3');
  expect(Math.abs((await marges(page, 2)).haut - (await marges(page, 1)).gauche)).toBeLessThan(20);
  expect((await marges(page, 2)).bas).toBeGreaterThanOrEqual(0);
  await boutonPage(page, 'suivante').click();
  await expect(numeroPage(page)).toHaveText('Page 3 sur 3');
  await expect(boutonPage(page, 'suivante')).toBeDisabled();
  const cadre = page.locator('[data-role="pdf-defilement"]');
  await cadre.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(numeroPage(page)).toHaveText('Page 2 sur 3');
  await page.keyboard.press('ArrowRight');
  await expect(numeroPage(page)).toHaveText('Page 3 sur 3');
  await page.keyboard.press('ArrowRight'); // au bout : rien, on reste sur cette facture
  await expect(page).toHaveURL(/examiner\/a1$/);
  await cadre.evaluate((e) => { e.scrollTop = 0; });
  await expect(numeroPage(page)).toHaveText('Page 1 sur 3');
});

test('PA2b une seule page : « Page 1 sur 1 », les deux flèches éteintes', async ({ page }) => {
  await ouvrirPdf(page, 1);
  await expect(boutonPage(page, 'precedente')).toBeDisabled();
  await expect(boutonPage(page, 'suivante')).toBeDisabled();
  // Une seule page : cadre en main, → passe à la facture voisine comme avant.
  await page.locator('[data-role="pdf-defilement"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).not.toHaveURL(/examiner\/a1$/);
});

test('PA3 le zoom − / % / + et « Ouvrir le PDF dans un nouvel onglet » restent ; zoomé, ← → font défiler la feuille sans changer de page', async ({ page }) => {
  await ouvrirPdf(page, 3);
  await expect(page.getByRole('link', { name: 'Ouvrir le PDF dans un nouvel onglet' })).toHaveAttribute('target', '_blank');
  const avant = (await marges(page, 1)).cadre[0];
  await page.locator('[data-action="zoom-plus"]').click();
  await page.locator('[data-action="zoom-plus"]').click();
  await expect(page.locator('[data-action="zoom-100"]')).toHaveText('150 %');
  const cadre = page.locator('[data-role="pdf-defilement"]');
  await expect.poll(() => cadre.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(50);
  await cadre.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => cadre.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  await expect(numeroPage(page)).toHaveText('Page 1 sur 3');
  await expect(page).toHaveURL(/examiner\/a1$/);
  expect((await marges(page, 1)).cadre[0]).toBe(avant); // le cadre ne change pas de taille, c'est la feuille qui grandit
  await page.locator('[data-action="zoom-100"]').click();
  await expect.poll(async () => (await marges(page, 1)).bas).toBeGreaterThanOrEqual(0);
  await page.locator('[data-action="zoom-moins"]').click();
  await expect(page.locator('[data-action="zoom-100"]')).toHaveText('75 %');
});

// ---- A13 (14/12/2026) : un document qui n'est clairement pas une facture n'a qu'UNE ligne grise dans « Nos contrôles » (avec son ⓘ), reste traitable ; la ligne de la liste le dit aussi.
const avecDocumentNonFacture = () => {
  const lignes = lignesTable();
  const modele = lignes.find((l) => l.id === 'h1') ?? lignes[0];
  lignes.push({ ...modele, id: 'nf1', numero: null, numero_normalise: null, fournisseur: null, fournisseur_siren: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, type_document: 'facture',
    lignes_etat: 'non_lues', lignes_somme_ht: null, statut: 'a_valider', extraction_erreur: null, archivee_le: null, iban_normalise: null, fichier_path: null,
    extraction: { source: 'texte_openrouter', fournisseur: { nom: null, siret: null, siren: null, adresse: null }, destinataire: { nom: null }, numero: null, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null, iban: null } });
  return lignes;
};
test('N-e2e-2 A13 l\'écran Examiner d\'un document qui n\'est pas une facture : « Nos contrôles » n\'a qu\'une ligne grise avec son ⓘ (ni SIRET, ni Totaux, ni Destinataire en alerte) ; la pastille de la liste le dit aussi (la colonne « Détail des contrôles » : N-e2e-1)', async ({ page }, info) => {
  await ouvrirListe(page, { factures: avecDocumentNonFacture() });
  const ligneNf = page.locator('tr[data-facture="nf1"]');
  await expect(ligneNf.locator('.pastille-controles')).toHaveAttribute('data-niveau', 'neutre');
  await expect(ligneNf.locator('.pastille-controles')).toHaveAttribute('title', /ne semble pas être une facture/);
  await expect(ligneNf).not.toContainText('Informations manquantes');
  await capturer(page, info, 'A13-ligne-pas-une-facture');
  await ligneNf.click({ position: { x: 5, y: 5 } }); // au bord (le centre peut tomber sur un ⓘ de donnée manquante)
  await expect(page).toHaveURL(/\/nf1$/);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await versVerifications(page);
  const controles = bloc(page, 'controles');
  await expect(controles.locator('li.controle')).toHaveCount(1);
  await expect(controles.locator('li.controle')).toHaveAttribute('data-etat', 'indisponible');
  await expect(controles.locator('li.controle')).toContainText('ne semble pas être une facture');
  await expect(controles.locator('[data-role="synthese"]')).toContainText('ne semble pas être une facture');
  await expect(controles.locator('li.controle-anomalie, li.controle-alerte')).toHaveCount(0);
  await expect(controles.locator('li.controle button, li.controle [role="button"]').first()).toBeVisible(); // le ⓘ
  await controles.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A13-examiner-pas-une-facture');
});
test('N-e2e-3 A13 le document reste traitable : aucune alerte à justifier, « Rejeter » est là', async ({ page }, info) => {
  await ouvrirListe(page, { factures: avecDocumentNonFacture() });
  await page.locator('tr[data-facture="nf1"]').click({ position: { x: 5, y: 5 } });
  await expect(page).toHaveURL(/\/nf1$/);
  await expect(page.locator('[data-role="examiner"] [data-etat="chargement"]')).toHaveCount(0);
  await expect(bloc(page, 'decision').getByRole('button', { name: 'Rejeter' })).toBeVisible();
  await capturer(page, info, 'A13-decision');
});

// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// AM2 (18/12/2026) : « bouton occupé » commun (règle de h(), css/os.css, docs/consignes-ui.md). Dessin validé : specs/console-pilotabilite/dessins/2026-12-18-bouton-occupe-AM2-*.png.
// Facture d'exemple du jeu d'essai ; faux réseau lent (`__faux.latenceAction`). Captures clair ET sombre dans tests/e2e/captures/achatsfactures-bouton-occupe/ (non commitées). Ordinateur seulement.
const DOSSIER_AM2 = fileURLToPath(new URL('./captures/achatsfactures-bouton-occupe/', import.meta.url));
async function capturerAm2(page, nom) {
  for (const theme of ['clair', 'sombre']) {
    await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.screenshot({ path: `${DOSSIER_AM2}${nom}-${theme}.png`, fullPage: false, animations: 'disabled' });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => { document.documentElement.dataset.theme = 'clair'; });
}
const zoneOccupe = (page) => page.locator('[data-role="etat-occupe"]');

test('AM2-12 « Accepter » occupé : gris, rond, même mot, même largeur, voisin grisé, aucun texte ajouté, zone invisible « … en cours… », puis boutons rallumés et « Facture acceptée »', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  const accepter = bloc(page, 'decision').locator('[data-action="accepter"]');
  const rejeter = bloc(page, 'decision').locator('[data-action="rejeter"]');
  await expect(accepter).toBeEnabled();
  const largeurRepos = (await accepter.boundingBox()).width;
  const texteRepos = (await accepter.innerText()).trim();
  await capturerAm2(page, 'AM2-a-repos');
  await page.evaluate(() => { window.__faux.latenceAction = 2500; });
  await accepter.click();
  const occupe = bloc(page, 'decision').locator('[data-action="accepter"]');
  await expect(occupe).toHaveAttribute('aria-busy', 'true');
  await expect(occupe).toHaveAttribute('data-etat', 'occupe');
  await expect(occupe).toBeDisabled();
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toBeDisabled();
  expect((await occupe.innerText()).trim()).toBe(texteRepos);   // aucun texte ajouté, le mot « Accepter » est gardé
  expect(Math.abs((await occupe.boundingBox()).width - largeurRepos), 'même largeur qu\'au repos (la place de l\'icône est réservée)').toBeLessThanOrEqual(1);
  expect(await occupe.evaluate((b) => getComputedStyle(b, '::before').animationName)).toBe('tourne');
  await expect(zoneOccupe(page)).toHaveText(/^Accepter la facture .+ : en cours…$/);
  await expect(zoneOccupe(page)).toHaveAttribute('role', 'status');
  await capturerAm2(page, 'AM2-b-occupe');
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
  await expect(zoneOccupe(page)).toHaveText('');
  await expect(page.locator('.toast').filter({ hasText: 'Facture acceptée' })).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await capturerAm2(page, 'AM2-c-termine');
  void rejeter;
});

test('AM2-13 le serveur refuse : boutons rallumés, message « ⚠ … » visible (role="alert"), on peut réessayer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  await page.evaluate(() => { window.__faux.refusValidation = 'Impossible d’accepter. Réessaie.'; window.__faux.latenceAction = 600; });
  await bloc(page, 'decision').locator('[data-action="accepter"]').click();
  const erreur = bloc(page, 'decision').locator('[data-erreur="decision"]');
  await expect(erreur).toBeVisible();
  await expect(erreur).toHaveAttribute('role', 'alert');
  await expect(erreur).toContainText('⚠ ');
  await expect(erreur).toContainText('Impossible d’accepter. Réessaie.');
  const accepter = bloc(page, 'decision').locator('[data-action="accepter"]');
  await expect(accepter).toBeEnabled();
  await expect(accepter).not.toHaveAttribute('aria-busy', 'true');
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toBeEnabled();
  await expect(zoneOccupe(page)).toHaveText('');
  await capturerAm2(page, 'AM2-d-echec');
  await page.evaluate(() => { window.__faux.refusValidation = ''; });   // on peut réessayer
  await accepter.click();
  await expect(page.locator('[data-bloc="decision"] [data-action="accepter"]')).toHaveCount(0) /* A4 : plus d'étiquette « Traitée » */;
});

test('AM2-14 les boutons de « Ta décision » portent un nom complet qui commence par leur texte visible', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toHaveAttribute('aria-label', /^Accepter la facture \S+/);
  await expect(bloc(page, 'decision').locator('[data-action="rejeter"]')).toHaveAttribute('aria-label', /^Rejeter la facture \S+/);
});

test('AM2-16 un bouton qui ouvre une fenêtre n\'est jamais gris pendant que la fenêtre est ouverte (« Rejeter »)', async ({ page }) => {
  await ouvrirExaminer(page, 'a1');
  await versVerifications(page);
  const rejeter = bloc(page, 'decision').locator('[data-action="rejeter"]');
  await rejeter.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(rejeter).not.toHaveAttribute('aria-busy', 'true');
  await expect(rejeter).not.toHaveAttribute('data-etat', 'occupe');
});

const rect = async (loc) => { const b = await loc.boundingBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };

test('AM2-17 aucun bouton ne bouge d\'un pixel (x, y, largeur, hauteur) entre repos, occupé et fin : « Accepter », « Rejeter » et un bouton frère libre', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirExaminer(page, 'a1');
  await page.evaluate(async () => {
    const { h, icone } = await import('/js/os/ui.js');
    window.__liberer = [];
    const attente = () => new Promise((ok) => { window.__liberer.push(ok); });
    const g = (id, ...boutons) => h('div', { id, class: 'groupe-boutons' }, ...boutons);
    const zone = h('div', { id: 'essai-am2', style: { position: 'fixed', top: '90px', left: '300px', zIndex: '9999', padding: '16px', background: 'var(--panneau)', border: '1px solid var(--bordure)', display: 'flex', flexDirection: 'column', gap: '12px' } },
      g('g1', h('button', { type: 'button', class: 'bouton bouton-principal', exclusifs: 'e1', dataset: { cas: 'icone' }, onclick: attente }, icone('check', { taille: 16 }), 'Accepter'), h('button', { type: 'button', class: 'bouton bouton-secondaire', exclusifs: 'e1', dataset: { cas: 'excl' } }, icone('x', { taille: 16 }), 'Rejeter'), h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { cas: 'libre' } }, 'Autre')),
      g('g2', h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { cas: 'petit-icone' }, onclick: attente }, icone('check', { taille: 14 }), 'Accepter')),
      g('g3', h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { cas: 'sans-icone' }, onclick: attente }, 'Enregistrer')),
      g('g4', h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { cas: 'petit-sans-icone' }, onclick: attente }, 'Réessayer')),
      g('g5', h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Modifier', dataset: { cas: 'icone-seule' }, onclick: attente }, icone('pencil', { taille: 18 }))));
    document.body.append(zone);
  });
  const tous = page.locator('#essai-am2 button');
  const n = await tous.count();
  const lire = async () => { const r = []; for (let i = 0; i < n; i += 1) r.push(await rect(tous.nth(i))); return r; };
  const cas = ['icone', 'petit-icone', 'sans-icone', 'petit-sans-icone', 'icone-seule'];
  const mesures = [];
  for (const c of cas) {
    const b = page.locator(`#essai-am2 [data-cas="${c}"]`);
    await b.hover();
    await page.waitForTimeout(400);   // la remontée de 1 px au survol (transition) est terminée
    const avant = await lire();
    const libelle = (await b.innerText()).trim();
    await b.click();
    await expect(b).toHaveAttribute('aria-busy', 'true');
    await page.waitForTimeout(400);
    const pendant = await lire();
    expect((await b.innerText()).trim(), `le mot du bouton reste (${c})`).toBe(libelle);
    expect(pendant, `occupé : rien ne bouge (${c})`).toEqual(avant);
    if (c === 'icone') {
      await expect(page.locator('#essai-am2 [data-cas="excl"]')).toBeDisabled();   // exclusif : grisé
      await expect(page.locator('#essai-am2 [data-cas="libre"]')).toBeEnabled();    // libre : reste cliquable
    }
    mesures.push({ c, rect: avant[(await tous.evaluateAll((l, cc) => l.findIndex((x) => x.dataset.cas === cc), c))] });
    if (c === 'sans-icone') await capturerAm2(page, 'AM2-f-sans-icone-occupe');
    await page.evaluate(() => { window.__liberer.shift()(); });
    await expect(b).not.toHaveAttribute('aria-busy', 'true');
    await page.waitForTimeout(400);
    expect(await lire(), `fin : rien ne bouge (${c})`).toEqual(avant);
  }
  // La mesure demandée par Jérôme : sur quels boutons RÉELS le rond (16 px + 4 px de marge) ne tient pas dans la marge gauche (boutons sans icône) ?
  const reels = await page.evaluate(() => [...document.querySelectorAll('.bouton, .bouton-icone')].filter((b) => !b.closest('#essai-am2') && !b.querySelector(':scope > svg.icone:first-child')).map((b) => ({ classe: b.className.replace(/\s+/g, ' '), texte: (b.textContent || '').trim().slice(0, 30), padGauche: parseFloat(getComputedStyle(b).paddingLeft) })));
  test.info().annotations.push({ type: 'boutons-reels-sans-icone', description: JSON.stringify(reels) });
  await writeFile(`${DOSSIER_AM2}boutons-reels-sans-icone.json`, JSON.stringify(reels, null, 1));
  await capturerAm2(page, 'AM2-g-tous-cas-repos');
  void mesures;
});

test('AM2-18 six boutons RÉELS (les plus serrés : barre du lecteur PDF, « Accepter », « Rejeter ») : rien ne bouge, le mot reste lisible ; mesures et captures avant / pendant', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirExaminer(page, 'a1');
  await expect(page.locator('[data-action="zoom-plus"]')).toBeVisible();
  await expect(bloc(page, 'decision').locator('[data-action="accepter"]')).toBeVisible();
  const SEL = '[data-action^="zoom"], [data-bloc="decision"] [data-action="accepter"], [data-bloc="decision"] [data-action="rejeter"]';
  const cibles = page.locator(SEL);
  const n = await cibles.count();
  expect(n).toBeGreaterThanOrEqual(5);
  const six = Array.from({ length: Math.min(n, 6) }, (_, i) => i);
  const avant = [];
  for (const i of six) avant.push({ rect: await rect(cibles.nth(i)), texte: (await cibles.nth(i).innerText()).trim(), pad: await cibles.nth(i).evaluate((b) => getComputedStyle(b).paddingLeft) });
  await capturerAm2(page, 'AM2-h-six-boutons-reels-avant');
  await page.evaluate(async ([sel, indices]) => {
    const { signalerBoutonOccupe } = await import('/js/os/ui.js');
    const l = [...document.querySelectorAll(sel)];
    for (const i of indices) signalerBoutonOccupe(l[i]);
  }, [SEL, six]);
  await page.waitForTimeout(400);
  const mesures = [];
  for (const [k, i] of six.entries()) {
    expect(await rect(cibles.nth(i)), `bouton réel « ${avant[k].texte} » : rien ne bouge`).toEqual(avant[k].rect);
    expect((await cibles.nth(i).innerText()).trim()).toBe(avant[k].texte);
    mesures.push({ texte: avant[k].texte, largeur: avant[k].rect.w, hauteur: avant[k].rect.h, padGauche: avant[k].pad });
  }
  // Le rond doit tenir DANS le rectangle du bouton et ne masquer qu'un caractère au plus (boutons sans icône) ; avec icône il prend la place de l'icône (0 caractère masqué).
  const rond = await page.evaluate(([sel, indices]) => [...document.querySelectorAll(sel)].filter((_, i) => indices.includes(i)).map((b) => {
    const r = b.getBoundingClientRect(); const cs = getComputedStyle(b, '::before'); const bord = b.clientLeft || 0;
    const g = r.left + bord + parseFloat(cs.left); const d = g + parseFloat(cs.width); const haut = r.top + r.height / 2;
    const noeud = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); let masques = 0;
    if (noeud) { const t = noeud.textContent; const rg = document.createRange(); for (let k = 0; k < t.length; k += 1) { if (!t[k].trim()) continue; rg.setStart(noeud, k); rg.setEnd(noeud, k + 1); const c = rg.getBoundingClientRect(); if (c.left < d - 0.5 && c.right > g + 0.5) masques += 1; } }
    return { gauche: g - r.left, droite: d - r.left, largeurRond: parseFloat(cs.width), largeurBouton: r.width, dedans: g >= r.left && d <= r.right && haut > r.top && haut < r.bottom, masques, aIcone: !!b.querySelector(':scope > svg.icone:first-child') };
  }), [SEL, six]);
  for (const [k, x] of rond.entries()) {
    expect(x.dedans, `« ${avant[k].texte} » : le rond tient dans le rectangle (${JSON.stringify(x)})`).toBe(true);
    expect(x.masques, `« ${avant[k].texte} » : au plus 1 caractère masqué (${JSON.stringify(x)})`).toBeLessThanOrEqual(1);
    mesures[k].rond = x;
  }
  await writeFile(`${DOSSIER_AM2}six-boutons-reels.json`, JSON.stringify(mesures, null, 1));
  await capturerAm2(page, 'AM2-h-six-boutons-reels-pendant');
});

test('AM2-e/f captures : un petit bouton et un bouton sans icône occupés (même règle, mêmes couleurs, clair et sombre)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ouvrirExaminer(page, 'a1');
  await page.evaluate(async () => {
    const { h, icone } = await import('/js/os/ui.js');
    const jamais = () => new Promise(() => {});
    const zone = h('div', { id: 'essai-am2', style: { position: 'fixed', top: '90px', left: '300px', zIndex: '9999', padding: '16px', background: 'var(--panneau)', border: '1px solid var(--bordure)', display: 'flex', flexDirection: 'column', gap: '12px' } },
      h('div', { class: 'groupe-boutons' }, h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', onclick: jamais }, icone('check', { taille: 14 }), 'Accepter'), h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire' }, 'Refuser')),
      h('div', { class: 'groupe-boutons' }, h('button', { type: 'button', class: 'bouton bouton-secondaire', onclick: jamais }, 'Enregistrer'), h('button', { type: 'button', class: 'bouton bouton-secondaire' }, 'Annuler')));
    document.body.append(zone);
    for (const b of zone.querySelectorAll('button[class*="bouton-principal"], .groupe-boutons:nth-child(2) button:first-child')) b.click();
  });
  await expect(page.locator('#essai-am2 [aria-busy="true"]')).toHaveCount(2);
  await capturerAm2(page, 'AM2-e-f-petit-et-sans-icone-occupes');
});
