// Réglages de l'espace > « Lecture IA » (PR R-C2, 16/12/2026) : l'écran « Taux de réussite de la lecture IA ». Un test par critère (RC2-<n>), une capture chacun.
// Faux réseau posé par `window.__accesBase` (émulateurs seulement) : une fausse porte EN MÉMOIRE qui rend les réponses du serveur (mêmes formes que
// functions/src/base/ecarts-lecture.js et erreurs-connues.js). Jamais la vraie base. Données INVENTÉES : aucun nom réel, aucun prénom. Ordinateur seulement.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, ecrireDocument, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';
import { FICHE, https } from './_faux-base-articles.js';

const DOSSIER = fileURLToPath(new URL('./captures/lecture-ia/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, animations: 'disabled' });
const NOM_LONG = 'Établissements d’exemple du négoce des matériaux réunis du Sud';   // 62 caractères, inventé

/** La fausse porte : `o.mode` = 'normal' | 'vide' | 'panne' ; `o.refus` : un 403 sur les gestes. */
async function ouvrir(page, { mode = 'normal', refus = '', adresseBase, titulaire = true, route = 'reglages/lecture-ia' } = {}) {
  if (!titulaire) await semerFicheEmulateur({ projet: PROJET, hote: new URL(FIRESTORE).host, document: 'ecran', fiche: { ...ECRAN_PARCOURS, comptes_jerome_seul: [CHARLES] } });
  await ecrireDocument('base_parametres/connexion', FICHE(adresseBase));
  await page.addInitScript((o) => {
    window.__appels = [];
    window.__panne = o.mode === 'panne';
    const LIB = { fournisseur: 'Fournisseur', numero: 'Numéro', date_facture: 'Date', montant_ht: 'Montant HT', montant_tva: 'TVA', montant_ttc: 'Montant TTC', type_document: 'Type de document', siren: 'SIREN',
      ligne_reference: 'Article : référence', ligne_designation: 'Article : désignation', ligne_quantite: 'Article : quantité', ligne_unite: 'Article : unité', ligne_prix_unitaire_ht: 'Article : prix unitaire HT',
      ligne_remise_pct: 'Article : remise', ligne_montant_ht: 'Article : montant HT', ligne_taux_tva: 'Article : taux de TVA' };
    const CHAMPS = Object.keys(LIB);
    const manq = (raison, message) => ({ valeur: null, raison, message });
    const F = { f1: o.nomLong, f2: 'Dépôt d’essai' };
    const uuid = (n) => `0000000${n}-aaaa-4bbb-8ccc-00000000000${n}`;
    const E = (n, champ, entite, lu, humain, extra = {}) => ({ id: uuid(n), champ, entite, lu, humain, cause: 'ia_trompee', precision: null, geste: null, phrase: null, le: null, rattache: null, compte: true, raison: null, ...extra });
    const S = {
      ecarts: o.mode === 'vide' ? [] : [
        E(1, 'fournisseur', 'f1', 'le nom du destinataire', 'Négoce exemple'),
        E(2, 'fournisseur', 'f1', 'Client exemple', 'Négoce exemple'),
        E(3, 'siren', 'f2', '', '123456789'), E(4, 'siren', 'f2', '12345678', '123456789'), E(5, 'siren', 'f2', '1234567890', '123456789'),
        E(6, 'ligne_prix_unitaire_ht', 'f2', '100,00 €', '101,00 €', { compte: false, raison: 'non_en_vigueur' }),
      ],
      // Écarts plus anciens, déjà rattachés à E1 : seule la lecture « tous » (fiche) les rend.
      anciens: o.mode === 'vide' ? [] : [
        E(10, 'fournisseur', 'f2', 'Client exemple', 'Dépôt d’essai', { id: '00000010-aaaa-4bbb-8ccc-000000000010', rattache: 1 }),
        E(11, 'fournisseur', 'f2', 'le nom du destinataire', 'Dépôt d’essai', { id: '00000011-aaaa-4bbb-8ccc-000000000011', rattache: 1 }),
      ],
      erreurs: o.mode === 'vide' ? [] : [
        { numero: 1, libelle: 'Fournisseur lu = destinataire', champ: 'fournisseur', entite: null, statut: 'reapparue', nb_recidives: 1, detectee_le: '2026-12-02', nb_cas: 3, nb_cas_apres: 2,
          correctif: { type: 'code', ref: 'PR 1200', description: 'le nom du destinataire n’est plus pris pour le fournisseur' }, mis_en_ligne_le: '2026-12-05', prise: null,
          gestes: [{ geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', correctif_ref: 'PR 1200', description: 'le nom du destinataire n’est plus pris pour le fournisseur', mis_en_ligne_le: '2026-12-05' },
            { geste: 'reapparue', quand: '2026-12-11T08:00:00Z' }] },
        { numero: 2, libelle: 'SIREN mal découpé', champ: 'siren', entite: null, statut: 'ouverte', nb_recidives: 0, detectee_le: '2026-12-08', nb_cas: 0, nb_cas_apres: 0, correctif: null, mis_en_ligne_le: null, prise: null, gestes: [] },
      ],
    };
    window.__etatFaux = S;
    const STATUTS = { ouverte: { code: 'ouverte', mot: 'Ouverte', symbole: '●' }, corrigee: { code: 'corrigee', mot: 'Corrigée', symbole: '✓' }, reapparue: { code: 'reapparue', mot: 'Revenue', symbole: '▲' },
      classee_sans_suite: { code: 'classee_sans_suite', mot: 'Ignorée', symbole: '–' } };
    const traite = (e) => Boolean(e.rattache) || ['resolu', 'ignore', 'pris_en_compte'].includes(e.geste);
    const ligne = (e) => ({ ecart_id: e.id, source_ecart: 'factures_corrections', type_lecture: 'facture_achat', objet_type: 'facture', objet_id: `fa${e.id.slice(7, 8)}`, sous_objet_id: null, champ: e.champ,
      libelle_champ: LIB[e.champ], valeur_lue_connue: true, valeur_lue: e.lu, valeur_humaine: e.humain, entite: { id: e.entite, libelle: F[e.entite] }, lu_le: '2026-12-08T09:00:00Z', numero_lecture: 1,
      version_lecture: 'v1', mode_lecture: 'ia', corrige_par: 'personne@exemple.test', corrige_le: '2026-12-14T09:00:00Z', par_ou: 'ecran', genre: 'correction', motif_type: null, en_vigueur: e.raison !== 'non_en_vigueur',
      cause: e.cause, precision_cause: e.precision, cause_automatique: false, compte_dans_taux: e.compte && e.cause === 'ia_trompee', raison_non_comptee: e.cause !== 'ia_trompee' ? 'cause_autre' : e.raison,
      ouvrir: { route: `achatsfactures/examiner/fa${e.id.slice(7, 8)}`, champ: e.champ, sous_objet_id: null },
      suivi: { etat: traite(e) ? 'traite' : 'a_regarder', geste: e.geste, phrase: e.phrase, par: null, le: e.le, erreur_numero: e.rattache } });
    const taux = (pct, niveau) => ({ taux_reussite_pct: pct, niveau });
    const TAUX_CHAMP = { fournisseur: [2, 500, taux(99.6, 'vert')], siren: [6, 100, taux(94, 'orange')], ligne_prix_unitaire_ht: [11, 100, taux(89, 'rouge')], ligne_remise_pct: [0, 3, null] };
    const ligneTaux = (champ, extra = {}) => {
      const [nb, lus, t] = o.mode === 'vide' ? [0, 277, taux(100, 'vert')] : (TAUX_CHAMP[champ] ?? [0, 277, taux(100, 'vert')]);
      return { champ, libelle: LIB[champ], nb_ecarts: nb, nb_lus: lus, ...(t ?? { taux_reussite_pct: manq('pas_assez_de_donnees', 'Pas assez de données : moins de 5 lectures sur la période.'), niveau: 'insuffisant' }), ...extra };
    };
    const alerte = () => { const n = S.erreurs.filter((e) => e.statut === 'reapparue' && !e.prise).map((e) => e.numero); return { nombre: n.length, numeros: n, message: '' }; };
    const resume = (e) => ({ numero: e.numero, libelle: e.libelle, type_lecture: 'facture_achat', champ: e.champ, libelle_champ: LIB[e.champ], entite: null, entite_texte: 'Tous les fournisseurs', detectee_le: e.detectee_le,
      statut: STATUTS[e.statut], nb_cas: e.nb_cas, nb_cas_apres_correctif: e.nb_cas_apres, nb_recidives: e.nb_recidives, correctif: e.correctif ?? manq('correctif_non_note', 'Aucun correctif noté pour cette erreur.'),
      mis_en_ligne_le: !e.correctif ? manq('correctif_non_note', 'Aucun correctif noté pour cette erreur.') : e.mis_en_ligne_le ?? manq('mise_en_ligne_inconnue', 'Date de mise en ligne non notée : l’erreur reste ouverte tant qu’elle n’est pas connue.'),
      prise_en_compte_le: e.prise });
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/0' } });
    const AUJ = '2026-12-16T10:00:00Z';
    window.__accesBase = {
      jeton: 'jeton-fictif', claims: { role: 'authenticated', espace_base: 'espace-essai' },
      fetchImpl: async (url, init = {}) => {
        const chemin = new URL(url).pathname;
        if (!chemin.startsWith('/action/')) return rep([]);
        const c = JSON.parse(init.body || '{}');
        const nom = chemin.slice(8);
        window.__appels.push({ nom, corps: c });
        if (window.__panne && nom === 'ecarts_lire') return rep({ code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.' }, 503);
        if (o.refus && !nom.endsWith('_lire')) return rep({ code: 'voie_refusee', message: o.refus }, 403);
        const ecart = (id) => S.ecarts.find((e) => e.id === id);
        const erreur = (n) => S.erreurs.find((e) => e.numero === n);
        if (nom === 'ecarts_lire' && c.vue === 'taux') {
          const lignes = c.par === 'entite_champ'
            ? ['f1', 'f2', null].flatMap((f) => ['fournisseur', 'siren'].map((ch) => ({ entite: f ? { id: f, libelle: F[f] } : manq('entite_inconnue', 'Fournisseur non reconnu sur ce document.'), ...ligneTaux(ch) })))
            : CHAMPS.map((ch) => ligneTaux(ch));
          return rep({ ok: true, installe: true, par: c.par, taux: lignes });
        }
        if (nom === 'ecarts_lire' && c.vue === 'liste') {
          if (window.__retard?.[c.champ]) await new Promise((r) => setTimeout(r, window.__retard[c.champ]));
          const source = c.suivi === 'tous' ? [...S.ecarts, ...S.anciens] : S.ecarts;
          const garde = source.filter((e) => e.champ === c.champ && (!c.entite_id || e.entite === c.entite_id)
            && (c.pourquoi === 'toutes' || (c.pourquoi === 'ia_trompee' ? e.cause === 'ia_trompee' : e.cause !== 'ia_trompee')));
          const vus = c.suivi === 'tous' ? garde : garde.filter((e) => (c.suivi === 'traites' ? traite(e) : !traite(e)));
          return rep({ ok: true, installe: true, suivi_installe: true, suivi: c.suivi, compteurs: { a_regarder: garde.filter((e) => !traite(e)).length, traites: garde.filter(traite).length },
            ecarts: vus.map(ligne), tronquee: false, ...(vus.length ? {} : { message: 'Aucune correction sur cette période.' }) });
        }
        if (nom === 'ecarts_changer_cause') { const e = ecart(c.ecart_id); e.cause = c.cause; e.precision = c.precision ?? null; return rep({ ok: true }); }
        if (nom === 'ecarts_acquitter') {
          const e = ecart(c.ecart_id);
          if (c.geste === 'remis_a_regarder') { e.geste = null; e.phrase = null; e.le = null; } else { e.geste = c.geste; e.phrase = c.phrase ?? null; e.le = AUJ; }
          return rep({ ok: true, suivi: ligne(e).suivi });
        }
        if (nom === 'erreurs_lire' && c.vue === 'liste') return rep({ ok: true, installe: true, alerte: alerte(), erreurs: S.erreurs.map(resume), tronquee: false });
        if (nom === 'erreurs_lire' && c.vue === 'fiche') {
          const e = erreur(c.numero);
          return rep({ ok: true, installe: true, alerte: alerte(), erreur: resume(e), cycles: [{ cycle: 1, mis_en_ligne_le: e.mis_en_ligne_le ?? null, nb_cas_reapparus: e.nb_cas_apres }],
            gestes: e.gestes, ecarts: [...S.ecarts.filter((x) => x.rattache === e.numero).map((x) => ({ ecart_id: x.id, source_ecart: 'factures_corrections', objet_id: 'fa1', champ: x.champ, lu_jour: '2026-12-08' })),
              // E1 : trois cas déjà rattachés avant (hors de la liste affichée) ; le dernier n'est plus dans l'historique des corrections.
              ...(e.numero === 1 ? [['10', '2026-12-03'], ['11', '2026-12-11'], ['12', null]].map(([n, j]) => ({ ecart_id: `000000${n}-aaaa-4bbb-8ccc-0000000000${n}`, source_ecart: 'factures_corrections',
                objet_id: j ? `fa${n}` : null, champ: 'fournisseur', lu_jour: j ?? manq('ecart_introuvable', 'Cet écart n’est plus dans l’historique des corrections.') })) : [])] });
        }
        if (nom === 'erreurs_rattacher') { const e = ecart(c.ecart_id); e.rattache = c.retirer ? null : c.numero; return rep({ ok: true }); }
        if (nom === 'erreurs_prendre_en_compte') { const e = erreur(c.numero); e.prise = AUJ; e.gestes.push({ geste: 'pris_en_compte', quand: AUJ, description: c.description ?? null }); return rep({ ok: true }); }
        if (nom === 'erreurs_noter_correctif') {
          const e = erreur(c.numero);
          e.correctif = { type: c.correctif_type, ref: c.correctif_ref ?? null, description: c.description };
          e.mis_en_ligne_le = c.mis_en_ligne_le ?? null;
          e.statut = c.mis_en_ligne_le ? 'corrigee' : 'ouverte';
          e.gestes.push({ geste: 'correctif_note', quand: AUJ, correctif_ref: c.correctif_ref ?? null, description: c.description, mis_en_ligne_le: c.mis_en_ligne_le ?? null });
          return rep({ ok: true });
        }
        if (nom === 'erreurs_classer_sans_suite') { const e = erreur(c.numero); e.statut = 'classee_sans_suite'; e.gestes.push({ geste: 'classee_sans_suite', quand: AUJ }); return rep({ ok: true }); }
        if (nom === 'erreurs_creer') { S.erreurs.push({ numero: S.erreurs.length + 1, libelle: c.libelle, champ: c.champ, entite: null, statut: 'ouverte', nb_recidives: 0, detectee_le: c.detectee_le, nb_cas: 0, nb_cas_apres: 0, correctif: null, mis_en_ligne_le: null, prise: null, gestes: [] }); return rep({ ok: true }); }
        return rep({ message: 'inconnu' }, 404);
      },
    };
  }, { mode, refus, nomLong: NOM_LONG });
  await connecter(page, undefined, { route });
}
const section = (page) => page.locator('#reglages-lecture-ia');
const tableau = (page) => section(page).locator('.li-tableau');
const liste = (page) => section(page).locator('[data-role="liste-ecarts"]');
const fiche = (page) => page.locator('[data-role="fiche-erreur"]');
const appels = (page, nom) => page.evaluate((n) => window.__appels.filter((a) => a.nom === n).map((a) => a.corps), nom);

test('RC2-1 @smoke Jérôme voit « Lecture IA » (toi seul) sous « Connexion à la base » ; titre et onglet « Taux de réussite »', async ({ page }, info) => {
  await ouvrir(page);
  await expect(page.locator('.reglages-menu-liste [data-reglage="lecture-ia"]')).toBeVisible();
  const liens = page.locator('.reglages-menu-liste [data-type="espace"]');
  const ids = await liens.evaluateAll((els) => els.map((e) => e.dataset.reglage));
  expect(ids.slice(-2)).toEqual(['base', 'lecture-ia']);
  await expect(page.locator('[data-reglage="lecture-ia"] [data-role="etiquette-menu"]')).toHaveText('toi seul');
  await expect(section(page).locator('h2')).toHaveText('Taux de réussite de la lecture IA');
  await expect(section(page).locator('.onglet[aria-current="page"]')).toHaveText('Taux de réussite');
  await expect(tableau(page)).toBeVisible();
  await capturer(page, info, 'RC2-1-menu');
});

test('RC2-1 un compte non titulaire ne voit pas l’entrée ; l’adresse tapée ouvre la première section, sans aucune lecture', async ({ page }) => {
  await ouvrir(page, { titulaire: false });
  await expect(page.locator('.reglages-contenu')).toHaveAttribute('data-reglages', 'espace:espace');
  await expect(page.locator('[data-reglage="lecture-ia"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__appels.length)).toBe(0);
});

test('RC2-1 un onglet inconnu (reglages/lecture-ia/inconnu) ouvre le premier onglet', async ({ page }) => {
  // « regles » est devenu un vrai onglet (PR R-D, tests/e2e/lecture-ia-regles.spec.js) : l'adresse inconnue essayée ici est une autre.
  await ouvrir(page, { route: 'reglages/lecture-ia/inconnu' });
  await expect(section(page).locator('.onglet[aria-current="page"]')).toHaveText('Taux de réussite');
  await expect(tableau(page)).toBeVisible();
});

test('RC2-2 tableau par champ : 16 lignes, repères mot + symbole, « – ⓘ Pas assez de données »', async ({ page }, info) => {
  await ouvrir(page);
  await expect(tableau(page).locator('tbody tr')).toHaveCount(16);
  const reussite = (champ) => tableau(page).locator(`tr[data-champ="${champ}"] [data-role="reussite"]`);
  await expect(reussite('fournisseur')).toHaveText('99,6 % ✓ bon');
  await expect(reussite('siren')).toHaveText('94,0 % ● à surveiller');
  await expect(reussite('ligne_prix_unitaire_ht')).toHaveText('89,0 % ▲ trop bas');
  await expect(reussite('ligne_remise_pct').locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(reussite('ligne_remise_pct').locator('.li-pas-assez')).toHaveText('Pas assez de données');
  await reussite('ligne_remise_pct').locator('[data-role="info"]').hover();
  await expect(reussite('ligne_remise_pct').locator('.bulle-info')).toHaveText('Pas assez de données : moins de 5 lectures sur la période.');
  await expect(section(page).locator('[data-role="legende"]')).toContainText('✓ bon 95 % et plus · ● à surveiller 90 à 95 % · ▲ trop bas moins de 90 % · – ⓘ moins de 5 lectures');
  await expect(tableau(page).locator('tr[data-champ="ligne_prix_unitaire_ht"] td').first()).toHaveText('Article : prix unitaire HT');
  await capturer(page, info, 'RC2-2-tableau');
});

test('RC2-3 « Voir par : Fournisseur » : vrais noms, nom long coupé « … », complet au survol, aucune lettre A/B/C', async ({ page }, info) => {
  await ouvrir(page);
  await section(page).locator('[data-role="voir-par"] [data-choix="fournisseur"]').click();
  await expect(tableau(page)).toHaveAttribute('data-par', 'fournisseur');
  const noms = tableau(page).locator('[data-role="fournisseur"]');
  await expect(noms).toHaveCount(6);
  // Même nombre d'écarts : rangés par nom ; le fournisseur non reconnu en dernier.
  await expect(noms.nth(0)).toHaveText('Dépôt d’essai');
  const long = tableau(page).locator(`[data-role="fournisseur"][title="${NOM_LONG}"]`);
  await expect(long).toHaveCount(2);
  expect((await long.first().textContent()).endsWith('…')).toBe(true);
  await expect(noms.nth(4).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  const textes = await noms.allTextContents();
  expect(textes.some((t) => /^[A-C]$/.test(t.trim()))).toBe(false);
  expect((await appels(page, 'ecarts_lire')).at(-1)).toMatchObject({ vue: 'taux', par: 'entite_champ' });
  // Période « 12 mois » : la période envoyée au serveur change (3 mois = celle du serveur, rien d'envoyé).
  await section(page).locator('[data-role="filtre-periode"]').selectOption('12');
  await expect.poll(async () => Object.keys((await appels(page, 'ecarts_lire')).at(-1))).toContain('du');
  await capturer(page, info, 'RC2-3-par-fournisseur');
});

test('RC2-4 liste « À regarder (2) » ; « Ignoré » + phrase → « Traités (1) » avec la phrase ; « Remettre à regarder » la ramène', async ({ page }, info) => {
  await ouvrir(page);
  await tableau(page).locator('tr[data-champ="fournisseur"]').click();
  const vues = liste(page).locator('[data-role="vue-suivi"]');
  await expect(vues.locator('[data-choix="a_regarder"]')).toHaveText('À regarder (2)');
  await expect(liste(page).locator('.li-carte')).toHaveCount(2);
  const carte = liste(page).locator('.li-carte').first();
  await expect(carte.locator('[data-geste]')).toHaveText(['✓ Résolu', '– Ignoré', '◆ Pris en compte']);
  await carte.locator('[data-geste="ignore"]').click();
  await carte.locator('[data-role="phrase"]').fill('facture de démonstration');
  await capturer(page, info, 'RC2-4-acquitter');
  await carte.locator('[data-action="enregistrer-acquittement"]').click();
  await expect(vues.locator('[data-choix="a_regarder"]')).toHaveText('À regarder (1)');
  await expect(vues.locator('[data-choix="traites"]')).toHaveText('Traités (1)');
  expect((await appels(page, 'ecarts_acquitter'))[0]).toMatchObject({ geste: 'ignore', phrase: 'facture de démonstration' });
  await vues.locator('[data-choix="traites"]').click();
  const traitee = liste(page).locator('.li-carte');
  await expect(traitee).toHaveCount(1);
  await expect(traitee.locator('.li-traite')).toHaveText('– Ignoré le 16/12 · « facture de démonstration »');
  await expect(traitee.locator('[data-geste]')).toHaveCount(0);
  await traitee.locator('[data-action="remettre"]').click();
  await expect(vues.locator('[data-choix="traites"]')).toHaveText('Traités (0)');
  await expect(liste(page).locator('[data-role="liste-vide"]')).toHaveText('Aucun écart traité sur cette période.');
});

test('RC2-5 « Autre » : la carte reste en place, grisée, pour taper la précision ; à la sortie du champ, la précision part et la carte suit le filtre', async ({ page }, info) => {
  await ouvrir(page);
  await tableau(page).locator('tr[data-champ="fournisseur"]').click();
  const carte = liste(page).locator('.li-carte').first();
  await carte.locator('[data-role="pourquoi-ecart"] [data-choix="autre"]').click();
  // Filtre « L'IA s'est trompée » (par défaut) : la carte passée en « Autre » reste là, grisée, jusqu'à la sortie du champ « Précision ».
  const autre = liste(page).locator('.li-carte[data-cause="autre"]');
  await expect(autre).toHaveCount(1);
  await expect(liste(page).locator('.li-carte')).toHaveCount(2);
  await expect(autre).toHaveClass(/li-grise/);
  await expect(autre.locator('[data-role="non-compte"]')).toHaveText('ne compte pas : « Autre »');
  await expect(autre.locator('[data-role="precision"]')).toBeFocused();
  expect((await appels(page, 'ecarts_changer_cause'))[0]).toMatchObject({ cause: 'autre', cause_attendue: 'ia_trompee' });
  await autre.locator('[data-role="precision"]').fill('photo floue');
  await capturer(page, info, 'RC2-5-autre');
  await autre.locator('[data-role="precision"]').blur();
  await expect.poll(async () => (await appels(page, 'ecarts_changer_cause')).at(-1)).toMatchObject({ cause: 'autre', precision: 'photo floue', cause_attendue: 'autre' });
  await expect(liste(page).locator('.li-carte')).toHaveCount(1);
  await expect(liste(page).locator('.li-carte[data-cause="autre"]')).toHaveCount(0);
});

test('RC2-6 « Écarts semblables » (2 cochés) puis « Rattacher à E2 » : les 3 écarts passent dans « Traités », « Rattaché à E2 », sans bouton d’acquittement', async ({ page }, info) => {
  await ouvrir(page);
  await tableau(page).locator('tr[data-champ="siren"]').click();
  await expect(liste(page).locator('.li-carte')).toHaveCount(3);
  const carte = liste(page).locator('.li-carte').first();
  // E1 vise le champ Fournisseur : il n'est pas proposé pour un écart du SIREN.
  await expect(carte.locator('[data-role="rattacher"] option')).toHaveText(['Rattacher à E…', 'E2 · SIREN mal découpé']);
  await carte.locator('[data-action="semblables"]').click();
  const panneau = carte.locator('[data-role="semblables"]');
  await expect(panneau.locator('input[type="checkbox"]:checked')).toHaveCount(2);
  await capturer(page, info, 'RC2-6-semblables');
  await panneau.locator('[data-role="rattacher"]').selectOption('2');
  await expect(liste(page).locator('[data-role="vue-suivi"] [data-choix="traites"]')).toHaveText('Traités (3)');
  expect((await appels(page, 'erreurs_rattacher')).length).toBe(3);
  await liste(page).locator('[data-role="vue-suivi"] [data-choix="traites"]').click();
  await expect(liste(page).locator('.li-rattache')).toHaveText(['Rattaché à E2', 'Rattaché à E2', 'Rattaché à E2']);
  await expect(liste(page).locator('[data-geste]')).toHaveCount(0);
  await expect(liste(page).locator('[data-action="remettre"]')).toHaveCount(0);
  await liste(page).locator('[data-action="retirer"]').first().click();
  await expect(liste(page).locator('[data-role="vue-suivi"] [data-choix="traites"]')).toHaveText('Traités (2)');
});

test('RC2-7 fiche E1 revenue : frise, bandeau ; « Pris en compte » éteint le bandeau de l’onglet, statut toujours « ▲ Revenue »', async ({ page }, info) => {
  await ouvrir(page);
  const bandeau = section(page).locator('[data-role="bandeau-alerte"]');
  await expect(bandeau).toContainText('▲ E1 « Fournisseur lu = destinataire » est revenue après sa correction du 05/12 : 2 cas lus après le 05/12.');
  await expect(section(page).locator('[data-role="erreurs-connues"] h3')).toHaveText('Erreurs connues (1 ▲ revenue)');
  await bandeau.locator('[data-action="ouvrir-fiche"]').click();
  await expect(fiche(page)).toBeVisible();
  await expect(fiche(page).locator('[data-role="frise"] li')).toHaveText([
    '● Détectée le 02/12 · 3 cas',
    '✓ Corrigée, en ligne le 05/12 · PR 1200 · « le nom du destinataire n’est plus pris pour le fournisseur »',
    '▲ Revenue le 11/12 · 2 cas lus après le 05/12',
  ]);
  await expect(fiche(page).locator('[data-role="bandeau-fiche"]')).toHaveText('Cette erreur est revenue après sa correction du 05/12.');
  await expect(fiche(page).locator('[data-role="statut"]')).toHaveText('▲ Revenue (1 fois)');
  // Écarts rattachés : fournisseur · date · valeurs (lus par la fiche, hors de la liste affichée) ; l'écart sorti de l'historique : « – ⓘ ».
  const rattaches = fiche(page).locator('.li-rattaches li');
  await expect(rattaches).toHaveCount(3);
  await expect(rattaches.nth(0)).toContainText('Dépôt d’essai · 03/12 · lu « Client exemple » → « Dépôt d’essai »');
  await expect(rattaches.nth(1)).toContainText('Dépôt d’essai · 11/12 · lu « le nom du destinataire » → « Dépôt d’essai »');
  await expect(rattaches.nth(2).locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(rattaches.nth(2).locator('[data-action="voir"]')).toHaveCount(0);
  expect((await appels(page, 'ecarts_lire')).find((x) => x.suivi === 'tous')).toMatchObject({ vue: 'liste', champ: 'fournisseur', pourquoi: 'toutes' });
  await fiche(page).locator('[data-action="pris-en-compte"]').click();
  await fiche(page).locator('[data-role="phrase"]').fill('on attend la prochaine version');
  await fiche(page).locator('[data-action="enregistrer-geste"]').click();
  await expect(bandeau).toBeEmpty();
  await expect(fiche(page).locator('[data-role="frise"] li').last()).toHaveText('◆ Prise en compte le 16/12 · « on attend la prochaine version »');
  await expect(fiche(page).locator('[data-role="statut"]')).toHaveText('▲ Revenue (1 fois)');
  await expect(fiche(page).locator('[data-role="bandeau-fiche"]')).toHaveText('Cette erreur est revenue après sa correction du 05/12 · prise en compte le 16/12.');
  await expect(fiche(page).locator('[data-action="pris-en-compte"]')).toBeDisabled();
  await capturer(page, info, 'RC2-7-fiche');
});

test('RC2-8 « Résolu » : « En ligne le » VIDE ; sans date → « – ⓘ » + « Noter la date » ; avec la date → « ✓ Corrigée »', async ({ page }, info) => {
  await ouvrir(page);
  await section(page).locator('[data-erreur="2"]').click();
  await fiche(page).locator('[data-action="resolu"]').click();
  const form = fiche(page).locator('[data-role="formulaire-correctif"]');
  await expect(form.locator('[data-role="en-ligne"]')).toHaveValue('');
  await expect(form).toContainText('Le jour où le correctif tourne pour de vrai, pas le jour de la fusion.');
  await form.locator('[data-role="reference"]').fill('PR 1210');
  await form.locator('[data-role="description"]').fill('le SIREN est relu sur 9 chiffres');
  await capturer(page, info, 'RC2-8-formulaire');
  await form.locator('[data-action="enregistrer-correctif"]').click();
  const sansDate = fiche(page).locator('[data-role="frise"] li[data-geste="correctif_note"]');
  await expect(sansDate).toContainText('Correctif noté le 16/12 · PR 1210 · « le SIREN est relu sur 9 chiffres » · En ligne le : –');
  await expect(sansDate.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  expect((await appels(page, 'erreurs_noter_correctif'))[0].mis_en_ligne_le).toBeUndefined();
  await sansDate.locator('[data-action="noter-date"]').click();
  await expect(fiche(page).locator('[data-role="reference"]')).toHaveValue('PR 1210');
  await fiche(page).locator('[data-role="en-ligne"]').fill('15/12/2026');
  await fiche(page).locator('[data-action="enregistrer-correctif"]').click();
  await expect(fiche(page).locator('[data-role="statut"]')).toHaveText('✓ Corrigée');
  await expect(fiche(page).locator('[data-role="frise"] li').last()).toHaveText('✓ Corrigée, en ligne le 15/12 · PR 1210 · « le SIREN est relu sur 9 chiffres »');
});

test('RC2-9 cas vide : 16 lignes à 0 écart, « Aucune correction sur cette période. » et « Aucune erreur connue pour l’instant. »', async ({ page }, info) => {
  await ouvrir(page, { mode: 'vide' });
  await expect(tableau(page).locator('tbody tr')).toHaveCount(16);
  await expect(section(page).locator('[data-role="aucune-correction"]')).toHaveText('Aucune correction sur cette période.');
  await expect(section(page).locator('[data-role="registre-vide"]')).toHaveText('Aucune erreur connue pour l’instant.');
  await expect(section(page).locator('[data-role="bandeau-alerte"]')).toBeEmpty();
  await tableau(page).locator('tr[data-champ="fournisseur"]').click();
  await expect(liste(page).locator('[data-role="liste-vide"]')).toHaveText('Aucun écart à regarder : tout est traité.');
  await capturer(page, info, 'RC2-9-vide');
});

test('RC2-10 porte en panne : « La lecture n’a pas pu être faite. » + « Réessayer » qui relit ; base Supabase : « – ⓘ » et aucune requête', async ({ page }, info) => {
  await ouvrir(page, { mode: 'panne' });
  const echec = section(page).locator('[data-role="lecture-echec"]');
  await expect(echec).toContainText('La lecture n’a pas pu être faite.');
  await capturer(page, info, 'RC2-10-panne');
  await page.evaluate(() => { window.__panne = false; });
  await echec.locator('[data-action="reessayer"]').click();
  await expect(tableau(page).locator('tbody tr')).toHaveCount(16);
});

test('RC2-10 base Supabase : « – ⓘ » avec sa raison, aucune requête à la porte', async ({ page }) => {
  await ouvrir(page, { adresseBase: https('essai.supabase.co') });
  const sup = section(page).locator('[data-role="supabase"]');
  await expect(sup.locator('[data-role="donnee-manquante"]')).toHaveCount(1);
  await expect(sup.locator('.bulle-info')).toHaveText('Pas de mesure ici : la lecture des factures de cet espace ne passe pas par la porte de la base.');
  expect(await page.evaluate(() => window.__appels.length)).toBe(0);
});

test('RC2-11 mode sombre : tableau et fiche lisibles ; une erreur ignorée dit « – Ignorée », jamais « Classée sans suite »', async ({ page }, info) => {
  await ouvrir(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'sombre'; });
  await section(page).locator('[data-erreur="2"]').click();
  await fiche(page).locator('[data-action="ignore"]').click();
  await fiche(page).locator('[data-action="enregistrer-geste"]').click();
  await expect(fiche(page).locator('[data-role="statut"]')).toHaveText('– Ignorée');
  await expect(section(page).locator('[data-erreur="2"] [data-role="statut"]')).toHaveText('– Ignorée');
  await expect(page.locator('body')).not.toContainText('Classée sans suite');
  await expect(fiche(page).locator('[data-action="rouvrir"]')).toBeVisible();
  await expect(fiche(page).locator('[data-action="resolu"]')).toBeDisabled();
  await capturer(page, info, 'RC2-11-sombre');
});

test('RC2-12 un refus 403 du serveur dit son message (jamais « Reconnecte-toi ») ; la carte reste en place', async ({ page }) => {
  await ouvrir(page, { refus: 'Accès à la base refusé.' });
  await tableau(page).locator('tr[data-champ="fournisseur"]').click();
  const carte = liste(page).locator('.li-carte').first();
  await carte.locator('[data-geste="resolu"]').click();
  await carte.locator('[data-action="enregistrer-acquittement"]').click();
  await expect(page.locator('#toasts')).toContainText('Accès à la base refusé.');
  await expect(page.locator('#toasts')).not.toContainText('Reconnecte');
  await expect(liste(page).locator('.li-carte')).toHaveCount(2);
});

test('RC2-13 une réponse périmée est ignorée : un clic rapide sur une autre ligne garde la dernière liste ; ligne « fournisseur non reconnu » = tous les fournisseurs', async ({ page }) => {
  await ouvrir(page);
  await page.evaluate(() => { window.__retard = { fournisseur: 800 }; });
  await tableau(page).locator('tr[data-champ="fournisseur"]').click();
  await tableau(page).locator('tr[data-champ="siren"]').click();
  await expect(liste(page).locator('[data-role="titre-liste"]')).toHaveText('Les écarts · SIREN');
  await expect(liste(page).locator('.li-carte')).toHaveCount(3);
  await page.waitForTimeout(1000); // la réponse lente du « Fournisseur » arrive après : elle ne remplace rien
  await expect(liste(page).locator('[data-role="titre-liste"]')).toHaveText('Les écarts · SIREN');
  await expect(liste(page).locator('.li-carte')).toHaveCount(3);
  await page.evaluate(() => { window.__retard = null; });
  await section(page).locator('[data-role="voir-par"] [data-choix="fournisseur"]').click();
  await tableau(page).locator('tr:not([data-entite])[data-champ="siren"]').click();
  await expect(liste(page).locator('[data-role="titre-liste"]')).toHaveText('Les écarts · SIREN · tous les fournisseurs (le fournisseur n’a pas été reconnu)');
  expect((await appels(page, 'ecarts_lire')).at(-1)).not.toHaveProperty('entite_id');
});
