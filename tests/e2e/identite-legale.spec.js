// Identité légale de l'espace (30/11/2026, A7 ; décisions de Jérôme du 30/11) : carte « Identité légale » de Réglages > Mon espace (nom officiel, SIREN, adresse),
// document privé reglages_maison/identite, vrai émulateur Firestore AVEC les règles. Un test par critère (le nom commence par son numéro) :
//  A7-6 maison d'un client, compte non titulaire : carte sous le nom + logo, cas vide, saisie, enregistrement, rechargement, « rien ne change » sans écriture ;
//  A7-7 erreurs de saisie (SIREN, code postal) : message sous le champ, curseur dessus, rien d'écrit ;
//  A7-8 journal : le titulaire voit l'opération « identité de l'espace », avant / après ; une écriture sans sa ligne est refusée ;
//  A7-9 chez Jérôme : « Identité de l'espace » en lecture seule ET la carte modifiable ; compte qui n'écrit pas : champs désactivés, sans bouton ;
//  A7-10 pannes (fonctions de données injectées) : lecture refusée, panne puis « Réessayer », enregistrement en panne ou refusé ;
//  A7-11 téléphone : tous ces tests passent aussi en --project=telephone, sans défilement de côté ; code postal et ville côte à côte sur ordinateur, l'un sous l'autre sur téléphone.
// Règles : tests/regles.test.js (A7-1 à A7-4). Logique : tests/identite-legale.test.js (A7-5, A7-12). Captures dans tests/e2e/captures/identite-legale/ (jamais commitées).
// Données inventées (SIREN d'essai à clé juste). Comptes des parcours (outils.js) : JEROME est le titulaire ; CHARLES joue un autre compte de la maison.
import { fileURLToPath } from 'node:url';
import { test, expect, connecter, listerDocuments, ecrireDocument, estTelephone, JEROME, CHARLES, PROJET, FIRESTORE, ECRAN_PARCOURS } from './outils.js';
import { semerFicheEmulateur } from '../_fiche-emulateur.js';

const DOSSIER = fileURLToPath(new URL('./captures/identite-legale/', import.meta.url));
const capturer = (page, info, nom) => page.screenshot({ path: `${DOSSIER}${nom}-${info.project.name}.png`, fullPage: false, animations: 'disabled' });
const HOTE = new URL(FIRESTORE).host;
const semer = (document, fiche) => semerFicheEmulateur({ projet: PROJET, hote: HOTE, document, fiche });
const PLEIN = { raison_sociale: 'Menuiserie Exemple', siren: '123456782', adresse_ligne1: '1 rue de l’Exemple', adresse_ligne2: 'Bâtiment B', code_postal: '04000', ville: 'Ville Exemple' };

async function semerMaison() {
  await semer('public', { mode_crm: true, nom_espace: 'Espace exemple' });
  await semer('ecran', { ...ECRAN_PARCOURS, configuration_crm: 'neutre', modules: ['achatsfactures'] });
}
async function ouvrir(page, email, route = 'reglages') {
  await connecter(page, email, { attendreAccueil: false, route });
  await expect(page.locator('.coquille')).toBeVisible();
}
const sansDefilementHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const deconnecterTout = async (page) => {
  await page.context().clearCookies();
  await page.evaluate(() => indexedDB.databases().then((bases) => Promise.all(bases.map((b) => new Promise((r) => { const d = indexedDB.deleteDatabase(b.name); d.onsuccess = d.onerror = d.onblocked = r; })))));
  await page.goto('about:blank');
};
const lignesIdentite = async () => (await listerDocuments('crm_audit')).filter((l) => l.collection === 'reglages_maison' && l.docId === 'identite');
const documentIdentite = async () => (await listerDocuments('reglages_maison')).find((d) => d.id === 'identite');
const champ = (carte, role) => carte.locator(`[data-champ="${role}"]`);
async function remplir(carte, valeurs) {
  for (const [role, v] of Object.entries(valeurs)) await champ(carte, role).fill(v);
}
/** Ordre des cartes de « Mon espace » (identifiants des enfants directs du contenu de la page). */
const ordreCartes = (page) => page.locator('.reglages-contenu > section').evaluateAll((els) => els.map((e) => e.id));

/** Code postal et ville : côte à côte sur ordinateur, l'un sous l'autre sur téléphone (positions mesurées). */
async function verifierCodePostalVille(page, carte) {
  const cp = await champ(carte, 'code-postal').boundingBox();
  const ville = await champ(carte, 'ville').boundingBox();
  if (estTelephone(page)) {
    expect(ville.y).toBeGreaterThanOrEqual(cp.y + cp.height);
  } else {
    expect(Math.abs(ville.y - cp.y)).toBeLessThan(2);
    expect(ville.x).toBeGreaterThan(cp.x + cp.width);
  }
}

/**
 * Monte une carte d'essai dans un conteneur à part (#essai-carte), avec un `ctx` et des fonctions de données choisies DANS la page (une fonction ne traverse pas
 * la frontière de page.evaluate). `scenario` : 'lecture-refusee' | 'lecture-panne-puis-ok' | 'enregistrement-panne' | 'enregistrement-refuse' | 'lecteur'.
 */
async function monterCarteEssai(page, scenario) {
  await page.evaluate(async ({ scenario, plein }) => {
    const { carteIdentiteLegale } = await import('/js/os/identite-legale-ecran.js');
    const erreur = (code) => Object.assign(new Error('essai'), { code });
    let lectures = 0;
    const lire = {
      'lecture-refusee': async () => { throw erreur('permission-denied'); },
      'lecture-panne-puis-ok': async () => { lectures += 1; if (lectures === 1) throw erreur('unavailable'); return plein; },
    }[scenario] ?? (async () => plein);
    const enregistrer = {
      'enregistrement-panne': async () => { throw erreur('unavailable'); },
      'enregistrement-refuse': async () => { throw erreur('permission-denied'); },
    }[scenario] ?? (async () => {});
    const options = scenario === 'lecteur' ? undefined : { lire, enregistrer }; // « lecteur » : les vraies fonctions de données
    document.getElementById('essai-carte')?.remove();
    const conteneur = document.createElement('div');
    conteneur.id = 'essai-carte';
    conteneur.append(carteIdentiteLegale({ editeur: scenario !== 'lecteur' }, { vivant: true }, options));
    document.querySelector('.reglages-contenu').prepend(conteneur);
  }, { scenario, plein: PLEIN });
  return page.locator('#essai-carte');
}

test('A7-6 maison d’un client, compte non titulaire : la carte « Identité légale » est sous le nom + logo, vide au départ ; il la remplit, enregistre, la retrouve après rechargement ; « rien ne change » n’écrit rien', async ({ page }, info) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-identite-legale');
  await expect(carte.locator('[data-role="identite-vide"]')).toHaveText('Rien n’est encore renseigné.');
  expect(await ordreCartes(page)).toEqual(['reglages-mon-espace', 'reglages-identite-legale', 'reglages-theme', 'reglages-accueil']);
  await expect(carte.locator('h2')).toHaveText('Identité légale');
  await expect(carte.locator('[data-role="aide-privee"]')).toHaveText('Le nom officiel, le SIREN et l’adresse de ton entreprise. Seuls les comptes de cet espace les voient. Chaque changement est noté dans le journal.');
  for (const role of ['raison-sociale', 'siren', 'adresse-ligne1', 'adresse-ligne2', 'code-postal', 'ville']) await expect(champ(carte, role)).toHaveValue('');
  await expect(carte.locator('[role="alert"]:visible')).toHaveCount(0);
  await expect(carte.getByLabel('Nom officiel de l’entreprise')).toBeVisible();
  await verifierCodePostalVille(page, carte);
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A7-6-cas-vide');
  // Saisie : SIREN tapé avec des espaces, code postal avec une espace.
  await remplir(carte, { 'raison-sociale': '  Menuiserie   Exemple ', siren: '123 456 782', 'adresse-ligne1': '1 rue de l’Exemple', 'adresse-ligne2': 'Bâtiment B', 'code-postal': '04 000', ville: 'Ville Exemple' });
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  await expect(champ(carte, 'siren')).toHaveValue('123456782');
  await expect(champ(carte, 'code-postal')).toHaveValue('04000');
  await expect(champ(carte, 'raison-sociale')).toHaveValue('Menuiserie Exemple');
  await expect(carte.locator('[data-role="identite-vide"]')).toBeHidden();
  const { ligne_journal: idLigne, id, ...valeurs } = await documentIdentite();
  expect(valeurs).toEqual(PLEIN);
  expect(id).toBe('identite');
  expect(idLigne).toMatch(/^[A-Za-z0-9]{10,40}$/);
  await expect(page.locator('[data-role="mon-espace-maison"] [data-champ="nom"]')).toHaveValue('Espace exemple'); // le formulaire nom + logo est toujours là
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await carte.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-6-carte-enregistree');
  // Après rechargement : les valeurs sont toujours là.
  await page.reload();
  await expect(page.locator('.coquille')).toBeVisible();
  for (const [role, cle] of [['raison-sociale', 'raison_sociale'], ['siren', 'siren'], ['adresse-ligne1', 'adresse_ligne1'], ['adresse-ligne2', 'adresse_ligne2'], ['code-postal', 'code_postal'], ['ville', 'ville']]) {
    await expect(champ(page.locator('#reglages-identite-legale'), role)).toHaveValue(PLEIN[cle]);
  }
  // Enregistrer sans rien changer : même message, aucune nouvelle ligne de journal (le compteur est passé à 1, il ne bouge plus).
  expect((await lignesIdentite()).length).toBe(1);
  const carte2 = page.locator('#reglages-identite-legale');
  await carte2.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte2.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  expect((await lignesIdentite()).length).toBe(1);
  expect((await documentIdentite()).ligne_journal).toBe(idLigne);
});

test('A7-7 erreurs de saisie : SIREN de 8 chiffres, SIREN à clé fausse, code postal de 4 chiffres : message sous le champ, curseur dessus, rien d’écrit', async ({ page }, info) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-identite-legale');
  await expect(carte.locator('[data-role="identite-vide"]')).toBeVisible();
  await remplir(carte, { 'raison-sociale': 'Menuiserie Exemple', siren: '12345678', 'code-postal': '04000' });
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="erreur-siren"]')).toHaveText('Le SIREN fait 9 chiffres.');
  await expect(champ(carte, 'siren')).toBeFocused();
  await champ(carte, 'siren').fill('123456789');
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="erreur-siren"]')).toHaveText('Ce SIREN n’existe pas : vérifie les chiffres.');
  await expect(champ(carte, 'siren')).toBeFocused();
  await champ(carte, 'siren').fill('123456782');
  await champ(carte, 'code-postal').fill('0400');
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="erreur-code-postal"]')).toHaveText('Le code postal fait 5 chiffres.');
  await expect(carte.locator('[data-role="erreur-siren"]')).toBeHidden();
  await expect(champ(carte, 'code-postal')).toBeFocused();
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('');
  // Les deux en même temps : deux messages, le curseur sur le premier champ en erreur.
  await champ(carte, 'siren').fill('123456789');
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="erreur-siren"]')).toBeVisible();
  await expect(carte.locator('[data-role="erreur-code-postal"]')).toBeVisible();
  await expect(champ(carte, 'siren')).toBeFocused();
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await carte.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-7-messages');
  expect(await documentIdentite()).toBeUndefined();
  expect(await lignesIdentite()).toEqual([]);
  // Corrigé : l'enregistrement passe (ce qui prouve que la base pouvait recevoir).
  await champ(carte, 'siren').fill('123456782');
  await champ(carte, 'code-postal').fill('04000');
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  await expect(carte.locator('[role="alert"]:visible')).toHaveCount(0);
  await expect.poll(async () => (await lignesIdentite()).length).toBe(1);
});

test('A7-8 journal : le titulaire voit l’opération « identité de l’espace » au nom de l’autre compte, avec avant / après champ par champ ; une écriture directe sans sa ligne est refusée', async ({ page }, info) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-identite-legale');
  await expect(carte.locator('[data-role="identite-vide"]')).toBeVisible();
  await remplir(carte, { 'raison-sociale': 'Menuiserie Exemple', siren: '123456782', 'code-postal': '04000', ville: 'Ville Exemple' });
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  await expect.poll(async () => (await lignesIdentite()).length).toBe(1);
  const [ligne] = await lignesIdentite();
  expect(ligne.acteur).toBe(CHARLES);
  expect(ligne.outil).toBe('mon_espace_maison');
  expect(ligne.action).toBe('modifier');
  expect([...ligne.champsModifies].sort()).toEqual(['code_postal', 'raison_sociale', 'siren', 'ville']);
  const copie = (await listerDocuments('crm_audit_avant')).find((c) => c.id === ligne.id);
  expect(copie.avant).toEqual({ raison_sociale: '', siren: '', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '' });
  expect(copie.apres).toEqual({ raison_sociale: 'Menuiserie Exemple', siren: '123456782', adresse_ligne1: '', adresse_ligne2: '', code_postal: '04000', ville: 'Ville Exemple' });
  // Les règles refusent une écriture sans sa ligne de journal, même en appelant la base à la main.
  const code = await page.evaluate(async () => {
    const { doc, setDoc } = await import('https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js');
    const { db } = await import('/js/os/firebase.js');
    const six = { raison_sociale: 'Sans trace', siren: '', adresse_ligne1: '', adresse_ligne2: '', code_postal: '', ville: '' };
    try { await setDoc(doc(db, 'reglages_maison', 'identite'), { ...six, ligne_journal: 'ligneSansTrace0001' }); return 'accepté'; } catch (e) { return e.code; }
  });
  expect(code).toBe('permission-denied');
  expect((await documentIdentite()).raison_sociale).toBe('Menuiserie Exemple');
  // Le titulaire ouvre le Journal.
  await deconnecterTout(page);
  await ouvrir(page, JEROME, 'journal');
  const operation = page.locator('.tableau-journal tbody tr').filter({ hasText: 'identité de l’espace' });
  await expect(operation).toHaveCount(1);
  await expect(operation).toContainText('Charles');
  await capturer(page, info, 'A7-8-journal-liste');
  await operation.click();
  const dialogue = page.getByRole('dialog');
  await expect(dialogue.locator('.diff-apres', { hasText: 'Menuiserie Exemple' }).first()).toBeVisible();
  await expect(dialogue.locator('.diff-apres', { hasText: '123456782' }).first()).toBeVisible();
  await expect(dialogue.locator('.diff-apres', { hasText: 'Ville Exemple' }).first()).toBeVisible();
  await capturer(page, info, 'A7-8-journal-detail');
});

test('A7-9 chez Jérôme : « Identité de l’espace » reste en lecture seule ET la carte « Identité légale » est là, modifiable, enregistrée, relue ; compte qui n’écrit pas : valeurs visibles, champs désactivés, sans bouton', async ({ page }, info) => {
  await ouvrir(page, JEROME); // public = { mode_crm: true } (outils.js) : ni nom ni connexion neutre
  await expect(page.locator('#reglages-identite')).toBeVisible();
  await expect(page.locator('#reglages-identite input, #reglages-identite button')).toHaveCount(0);
  await expect(page.locator('[data-role="mon-espace-maison"]')).toHaveCount(0);
  expect(await ordreCartes(page)).toEqual(['reglages-identite', 'reglages-identite-legale', 'reglages-theme', 'reglages-accueil']);
  const carte = page.locator('#reglages-identite-legale');
  await expect(carte.locator('[data-role="identite-vide"]')).toBeVisible();
  await remplir(carte, { 'raison-sociale': 'Entreprise Exemple', siren: '123456782', 'adresse-ligne1': '2 avenue de l’Exemple', 'code-postal': '04100', ville: 'Ville Exemple' });
  await carte.locator('[data-action="enregistrer-identite"]').click();
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  await expect.poll(async () => (await lignesIdentite()).map((l) => l.acteur)).toEqual([JEROME]);
  await page.reload();
  await expect(champ(page.locator('#reglages-identite-legale'), 'raison-sociale')).toHaveValue('Entreprise Exemple');
  await expect(champ(page.locator('#reglages-identite-legale'), 'code-postal')).toHaveValue('04100');
  await verifierCodePostalVille(page, page.locator('#reglages-identite-legale'));
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await capturer(page, info, 'A7-9-chez-jerome');
  // Compte qui n'écrit pas (n'existe pas dans une maison) : la carte montée avec ctx.editeur faux, avec les vraies fonctions de données.
  await ecrireDocument('reglages_maison/identite', { ...PLEIN, ligne_journal: 'ligneAdmin0000001' });
  const essai = await monterCarteEssai(page, 'lecteur');
  await expect(champ(essai, 'raison-sociale')).toHaveValue('Menuiserie Exemple');
  await expect(champ(essai, 'siren')).toHaveValue('123456782');
  for (const role of ['raison-sociale', 'siren', 'adresse-ligne1', 'adresse-ligne2', 'code-postal', 'ville']) await expect(champ(essai, role)).toBeDisabled();
  await expect(essai.locator('button')).toHaveCount(0);
});

test('A7-10 pannes : lecture refusée → « pas encore disponible » sans champ ni bouton ; panne de lecture → « Réessayer » qui relit ; enregistrement en panne ou refusé → message, ce qui est tapé reste', async ({ page }, info) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  await expect(page.locator('#reglages-identite-legale [data-champ="siren"]')).toBeVisible(); // la vraie carte de la page est chargée
  // Lecture refusée (règles pas encore publiées dans la maison).
  let essai = await monterCarteEssai(page, 'lecture-refusee');
  await expect(essai.locator('[data-etat="indisponible"]')).toHaveText('L’identité légale n’est pas encore disponible dans cet espace.');
  await expect(essai.locator('input, button')).toHaveCount(0);
  await expect(page.locator('[data-role="mon-espace-maison"] [data-action="enregistrer"]')).toBeEnabled(); // le reste de la page marche
  await essai.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-10-indisponible');
  // Autre panne de lecture : « Réessayer », qui relit et affiche la carte.
  essai = await monterCarteEssai(page, 'lecture-panne-puis-ok');
  await expect(essai.locator('[data-etat="erreur"]')).toContainText('Chargement impossible, réessaie');
  await essai.locator('[data-action="reessayer"]').click();
  await expect(champ(essai, 'raison-sociale')).toHaveValue('Menuiserie Exemple');
  // Enregistrement en panne : message, les valeurs tapées restent.
  essai = await monterCarteEssai(page, 'enregistrement-panne');
  await champ(essai, 'ville').fill('Ville Tapée');
  await essai.locator('[data-action="enregistrer-identite"]').click();
  await expect(essai.locator('[data-role="message-identite"]')).toHaveText('Ça n’a pas abouti. Vérifie ta connexion internet, puis réessaie : ce que tu as écrit est conservé.');
  await expect(champ(essai, 'ville')).toHaveValue('Ville Tapée');
  await expect(essai.locator('[data-action="enregistrer-identite"]')).toBeEnabled();
  await essai.scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-10-panne-enregistrement');
  // Enregistrement refusé : message de refus.
  essai = await monterCarteEssai(page, 'enregistrement-refuse');
  await champ(essai, 'ville').fill('Ville Refusée');
  await essai.locator('[data-action="enregistrer-identite"]').click();
  await expect(essai.locator('[data-role="message-identite"]')).toHaveText('Enregistrement refusé : ce compte ne peut pas changer l’identité de cet espace pour le moment. Préviens l’administrateur.');
  await expect(champ(essai, 'ville')).toHaveValue('Ville Refusée');
  expect(await sansDefilementHorizontal(page)).toBe(true);
  expect(await documentIdentite()).toBeUndefined(); // les fausses fonctions n'ont rien écrit
});

test('A7-11 mise en page : code postal et ville côte à côte sur ordinateur, l’un sous l’autre sur téléphone (positions mesurées) ; aucun défilement de côté ; tous les tests de ce fichier tournent aussi en format téléphone', async ({ page }, info) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-identite-legale');
  await expect(champ(carte, 'ville')).toBeVisible();
  await verifierCodePostalVille(page, carte);
  const largeur = await page.evaluate(() => document.documentElement.clientWidth);
  for (const role of ['raison-sociale', 'siren', 'adresse-ligne1', 'adresse-ligne2', 'code-postal', 'ville']) {
    const boite = await champ(carte, role).boundingBox();
    expect(boite.x + boite.width).toBeLessThanOrEqual(largeur + 1); // aucun champ ne déborde de l'écran
  }
  expect(await sansDefilementHorizontal(page)).toBe(true);
  await champ(carte, 'code-postal').scrollIntoViewIfNeeded();
  await capturer(page, info, 'A7-11-code-postal-ville');
});

// « Enregistrer » laisse les champs ouverts pendant l'envoi : ce qui y est tapé à ce moment ne doit pas être remplacé par ce qui vient de partir.
// Le clic et la frappe sont faits dans le même passage de la page : la frappe tombe forcément pendant l'envoi.
const taperPendantLEnvoi = (page, bouton, selecteur, texte) => page.evaluate(({ bouton, selecteur, texte }) => {
  document.querySelector(bouton).click();
  document.querySelector(selecteur).value = texte;
}, { bouton, selecteur, texte });

test('saisie pendant l’envoi : « Identité légale » garde ce qui est tapé pendant l’enregistrement', async ({ page }) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-identite-legale');
  await remplir(carte, { ville: 'Ville Exemple', siren: '123 456 782' });
  await taperPendantLEnvoi(page, '[data-action="enregistrer-identite"]', '#reglages-identite-legale [data-champ="ville"]', 'Autre Ville');
  await expect(carte.locator('[data-role="message-identite"]')).toHaveText('Enregistré.');
  await expect(champ(carte, 'ville')).toHaveValue('Autre Ville');
  await expect(champ(carte, 'siren')).toHaveValue('123456782'); // un champ resté tel quel est toujours rangé
  expect((await documentIdentite()).ville).toBe('Ville Exemple');
});

test('saisie pendant l’envoi : « Mon espace » d’une maison garde le nom tapé pendant l’enregistrement', async ({ page }) => {
  await semerMaison();
  await ouvrir(page, CHARLES);
  const carte = page.locator('#reglages-mon-espace');
  await champ(carte, 'nom').fill('Nom envoyé');
  await taperPendantLEnvoi(page, '#reglages-mon-espace [data-action="enregistrer"]', '#reglages-mon-espace [data-champ="nom"]', 'Nom tapé ensuite');
  await expect(carte.locator('[data-role="message-enregistrement"]')).toContainText('Enregistré.');
  await expect(champ(carte, 'nom')).toHaveValue('Nom tapé ensuite');
});
