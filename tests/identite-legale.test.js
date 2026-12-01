// Identité légale de l'espace (30/11/2026, A7) : règles pures (js/os/identite-legale.js) et contrôles statiques, sans navigateur ni émulateur.
// Un test par critère (le nom commence par son numéro) : A7-5 règles pures et bornes communes avec les règles Firestore ; A7-12 rien ne fuit (plateforme, portail devis, MCP).
// Règles : tests/regles.test.js (A7-1 à A7-4). Parcours : tests/e2e/identite-legale.spec.js (A7-6 à A7-11). Restauration : tests/ecriture.test.js (A7-12). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHAMPS_IDENTITE_LEGALE, BORNES_IDENTITE_LEGALE, CHIFFRES_SIREN, CHIFFRES_CODE_POSTAL, MESSAGES_IDENTITE_LEGALE,
  identiteLegaleVisible, sirenValide, rangerIdentiteLegale, identiteLegaleVide, verifierIdentiteLegale, planIdentiteLegale,
} from '../js/os/identite-legale.js';
import { JOURS_COPIE_JOURNAL } from '../js/os/identite-maison.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8');
const SIREN_ESSAI = '123456782'; // inventé, clé juste
const PLEIN = { raison_sociale: 'Menuiserie Exemple', siren: SIREN_ESSAI, adresse_ligne1: '1 rue de l’Exemple', adresse_ligne2: '', code_postal: '04000', ville: 'Ville Exemple' };
const VIDE = Object.fromEntries(CHAMPS_IDENTITE_LEGALE.map((c) => [c, '']));

test('A7-5 SIREN : 9 chiffres et clé de Luhn juste ; clé fausse, 8 chiffres, lettres ou autre chose qu’un texte : non', () => {
  assert.equal(sirenValide(SIREN_ESSAI), true);
  assert.equal(sirenValide('111111118'), true, 'un autre SIREN à clé juste (inventé)');
  assert.equal(sirenValide('123456789'), false, 'clé fausse');
  assert.equal(sirenValide('12345678'), false, '8 chiffres');
  assert.equal(sirenValide('1234567820'), false, '10 chiffres');
  assert.equal(sirenValide('12345678A'), false, 'une lettre');
  assert.equal(sirenValide('123 456 782'), false, 'non rangé');
  assert.equal(sirenValide(123456782), false, 'un nombre, pas un texte');
  assert.equal(sirenValide(''), false);
});

test('A7-5 rangement : espaces simplifiés, retours à la ligne retirés ; SIREN et code postal sans espaces, points ni tirets ; document absent ou mal formé = six textes', () => {
  const r = verifierIdentiteLegale({ raison_sociale: '  Menuiserie \n  Exemple ', siren: '123 456.782', adresse_ligne1: '1\true de l’Exemple', adresse_ligne2: '\n', code_postal: '04-000', ville: ' Ville  Exemple ' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.valeurs, { ...PLEIN, adresse_ligne1: '1 rue de l’Exemple' });
  assert.deepEqual(rangerIdentiteLegale(null), VIDE, 'document absent : six champs vides');
  assert.deepEqual(rangerIdentiteLegale({ siren: 42, ville: 'Ville Exemple', autre: 'x' }), { ...VIDE, ville: 'Ville Exemple' }, 'valeur qui n’est pas un texte : vide ; champ inconnu : ignoré');
  assert.deepEqual(Object.keys(rangerIdentiteLegale({ ...PLEIN, ligne_journal: 'ligneEssai000001' })), [...CHAMPS_IDENTITE_LEGALE], 'jamais ligne_journal');
  assert.equal(identiteLegaleVide(VIDE), true);
  assert.equal(identiteLegaleVide({ ...VIDE, ville: 'Ville Exemple' }), false);
  assert.deepEqual(verifierIdentiteLegale({}), { ok: true, valeurs: VIDE }, 'tout peut être vidé');
});

test('A7-5 vérification : les trois messages (SIREN de 8 chiffres, SIREN à clé fausse, code postal de 4 chiffres) ; un texte trop long est refusé', () => {
  assert.deepEqual(verifierIdentiteLegale({ ...PLEIN, siren: '12345678' }), { ok: false, erreurs: { siren: 'Le SIREN fait 9 chiffres.' } });
  assert.deepEqual(verifierIdentiteLegale({ ...PLEIN, siren: '12345678A' }), { ok: false, erreurs: { siren: 'Le SIREN fait 9 chiffres.' } });
  assert.deepEqual(verifierIdentiteLegale({ ...PLEIN, siren: '123456789' }), { ok: false, erreurs: { siren: 'Ce SIREN n’existe pas : vérifie les chiffres.' } });
  assert.deepEqual(verifierIdentiteLegale({ ...PLEIN, code_postal: '0400' }), { ok: false, erreurs: { code_postal: 'Le code postal fait 5 chiffres.' } });
  const deux = verifierIdentiteLegale({ ...PLEIN, siren: '1', code_postal: '1' });
  assert.deepEqual(Object.keys(deux.erreurs), ['siren', 'code_postal']);
  for (const [champ, max] of Object.entries(BORNES_IDENTITE_LEGALE)) {
    assert.equal(verifierIdentiteLegale({ ...PLEIN, [champ]: 'é'.repeat(max) }).ok, true, `${champ} : ${max} caractères acceptés`);
    assert.equal(verifierIdentiteLegale({ ...PLEIN, [champ]: 'é'.repeat(max + 1) }).ok, false, `${champ} : ${max + 1} caractères refusés`);
  }
  assert.equal(MESSAGES_IDENTITE_LEGALE.refus, 'Enregistrement refusé : ce compte ne peut pas changer l’identité de cet espace pour le moment. Préviens l’administrateur.');
  assert.equal(MESSAGES_IDENTITE_LEGALE.panne, 'Ça n’a pas abouti. Vérifie ta connexion internet, puis réessaie : ce que tu as écrit est conservé.');
});

test('A7-5 plan du journal : null si rien ne change ; sinon le document entier, la ligne (docId identite, champs modifiés exacts) et la copie de six champs avant et après, sans ligne_journal', () => {
  const base = { acteur: 'compte2@exemple.test', idLigne: 'ligneEssai000001', maintenant: new Date('2026-11-30T10:00:00Z') };
  assert.equal(planIdentiteLegale({ ...base, avant: null, valeurs: VIDE }), null, 'document absent, tout vide : aucune écriture');
  assert.equal(planIdentiteLegale({ ...base, avant: { ...PLEIN, ligne_journal: 'ancienne' }, valeurs: PLEIN }), null, 'rien ne change : aucune écriture');
  const p = planIdentiteLegale({ ...base, avant: null, valeurs: PLEIN });
  assert.deepEqual(p.donnees, { ...PLEIN, ligne_journal: 'ligneEssai000001' });
  assert.deepEqual(p.ligne, {
    operationId: 'ligneEssai000001', ordre: 1, acteur: 'compte2@exemple.test', jeton: 'ecran', via: 'ecran', outil: 'mon_espace_maison', collection: 'reglages_maison', docId: 'identite',
    action: 'modifier', statut: 'succes', champsModifies: ['raison_sociale', 'siren', 'adresse_ligne1', 'code_postal', 'ville'], parametresRecus: [],
  });
  assert.deepEqual(p.copie.avant, VIDE, 'première fois : six champs vides');
  assert.deepEqual(p.copie.apres, PLEIN);
  assert.equal(p.copie.docId, 'identite');
  assert.equal(p.copie.operationId, 'ligneEssai000001');
  assert.equal(p.copie.expireAt.getTime(), base.maintenant.getTime() + JOURS_COPIE_JOURNAL * 86_400_000);
  const m = planIdentiteLegale({ ...base, avant: { ...PLEIN, ligne_journal: 'ancienne' }, valeurs: { ...PLEIN, ville: 'Autre Ville' } });
  assert.deepEqual(m.ligne.champsModifies, ['ville']);
  assert.deepEqual(m.copie.avant, PLEIN, 'l’ancien document, sans ligne_journal');
  assert.deepEqual(m.copie.apres, { ...PLEIN, ville: 'Autre Ville' });
  const v = planIdentiteLegale({ ...base, avant: PLEIN, valeurs: VIDE });
  assert.deepEqual(v.donnees, { ...VIDE, ligne_journal: 'ligneEssai000001' }, 'tout vider : six textes vides');
});

test('A7-5 les bornes exportées sont celles écrites dans les règles Firestore (lues dans le fichier des règles, pas recopiées)', () => {
  const regles = lire('firestore.rules');
  assert.deepEqual([...CHAMPS_IDENTITE_LEGALE], ['raison_sociale', 'siren', 'adresse_ligne1', 'adresse_ligne2', 'code_postal', 'ville']);
  assert.match(regles, new RegExp(`let cles = \\[${CHAMPS_IDENTITE_LEGALE.map((c) => `'${c}'`).join(', ')}, 'ligne_journal'\\];`));
  for (const [champ, max] of Object.entries(BORNES_IDENTITE_LEGALE)) {
    assert.match(regles, new RegExp(`apres\\.${champ} is string && apres\\.${champ}\\.size\\(\\) <= ${max}\\b`), `${champ} : ${max}`);
  }
  assert.match(regles, new RegExp(`apres\\.siren is string && apres\\.siren\\.matches\\('\\^\\(\\[0-9\\]\\{${CHIFFRES_SIREN}\\}\\)\\?\\$'\\)`));
  assert.match(regles, new RegExp(`apres\\.code_postal is string && apres\\.code_postal\\.matches\\('\\^\\(\\[0-9\\]\\{${CHIFFRES_CODE_POSTAL}\\}\\)\\?\\$'\\)`));
  assert.match(regles, /allow create, update: if id == 'identite' && compteAutorise\(\) && identiteLegaleValide\(\);/);
});

test('A7-5 / A7-12 qui voit la carte : maison d’un client et maison de Jérôme, oui ; plateforme des clients et portail devis, non', () => {
  const accueil = { village: false };
  assert.equal(identiteLegaleVisible({ chezClient: false, accueil }), true, 'maison (celle de Jérôme comme celle d’un client)');
  assert.equal(identiteLegaleVisible({ chezClient: true, accueil }), false, 'plateforme des clients');
  assert.equal(identiteLegaleVisible({ chezClient: true, accueil: null }), false);
  assert.equal(identiteLegaleVisible({ chezClient: false, accueil: null }), false, 'portail devis (accueil null, js/main.js)');
  assert.equal(identiteLegaleVisible(), false);
});

test('A7-12 rien ne fuit : la carte n’est montée que derrière identiteLegaleVisible ; reglages.js ne lit aucune donnée ; aucun outil MCP ne lit ni n’écrit l’identité légale ; les fichiers de la coque n’écrivent jamais le nom des collections du journal', () => {
  const reglages = lire('js/os/reglages.js');
  assert.match(reglages, /identiteLegaleVisible\(ctx\) \? carteIdentiteLegale\(ctx, etat\) : null/);
  assert.equal((reglages.match(/carteIdentiteLegale\(/g) || []).length, 1, 'un seul endroit monte la carte');
  assert.doesNotMatch(reglages, /identite-legale-donnees/, 'reglages.js n’importe jamais le fichier de données');
  assert.match(reglages, /if \(identiteMaisonModifiable\(ctx\)\) return \[sectionMonEspaceMaison\(ctx, etat\), apparence\];/, 'les trois cas de sectionEspace ne changent pas');
  assert.match(lire('js/main.js'), /accueil: portail \? null :/, 'le portail devis passe accueil: null');
  const mcp = join(RACINE, 'functions/src/mcp');
  const fichiers = [];
  const parcourir = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) parcourir(p); else if (p.endsWith('.js')) fichiers.push(p); } };
  parcourir(mcp);
  assert.ok(fichiers.length > 0);
  for (const f of fichiers) {
    const t = readFileSync(f, 'utf8');
    assert.doesNotMatch(t, /identite-legale|identiteLegale|reglages_maison['"`]\s*,\s*['"`]identite['"`]|reglages_maison\/identite/, f);
  }
  for (const f of ['js/os/identite-legale.js', 'js/os/identite-legale-ecran.js', 'js/os/identite-legale-donnees.js']) {
    const t = lire(f);
    assert.doesNotMatch(t, /crm_audit/, `${f} : passe par journal-donnees.js`);
    assert.doesNotMatch(t, /innerHTML/, `${f} : jamais innerHTML`);
  }
  assert.doesNotMatch(lire('js/os/identite-legale.js'), /from ['"][^'"]*(firebase|ui\.js)/, 'règles pures : ni Firebase ni DOM');
  assert.doesNotMatch(lire('js/os/identite-legale-ecran.js') + lire('js/os/identite-legale.js'), /modules\//, 'la coque n’importe aucun module (Luhn écrit ici)');
});
