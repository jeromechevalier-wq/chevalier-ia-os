// Négociations, PR 2a : les gestes de la fiche du fournisseur passent par les portes existantes et les helpers communs ; aucun import croisé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { creerGestesNegociation, lireNomEntreprise } from '../js/modules/achatscommun/negociation-fournisseur-gestes.js';

const dossier = new URL('../js/modules/achatscommun/', import.meta.url);
const lire = (f) => readFileSync(new URL(f, dossier), 'utf8');

test('N15-gestes : trois portes existantes, aucune autre ; le corps est transmis tel quel', async () => {
  const appels = [];
  const g = creerGestesNegociation({ actions: () => ({ appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } }) });
  await g.contacter({ decision_id: 'd' });
  await g.noterResultat({ decision_id: 'd', resultat: 'refuse' });
  await g.noterSuivi({ decision_id: 'd', note: 'n' });
  assert.deepEqual(appels.map((a) => a[0]), ['noter_contact_decision', 'noter_resultat_decision', 'noter_suivi_decision']);
  assert.deepEqual(appels[2][1], { decision_id: 'd', note: 'n' });
});

test('N15-nom-entreprise : illisible ou vide rend une chaîne vide, sans erreur', async () => {
  assert.equal(await lireNomEntreprise(async () => { throw new Error('panne'); }), '');
  assert.equal(await lireNomEntreprise(async () => ({ raison_sociale: '  Entreprise de test  ' })), 'Entreprise de test');
});

test('N15-statique : achatscommun n’importe jamais tableauachats ; le cadre n’appelle aucune porte lui-même', () => {
  for (const f of readdirSync(dossier).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(lire(f), /from '\.\.\/tableauachats\//, f);
  for (const f of ['negociation-fournisseur-vue.js', 'negociation-fournisseur-suivi.js', 'negociation-fournisseur-gestes.js']) assert.doesNotMatch(lire(f), /\/achatsfactures\//, f);
  for (const f of ['negociation-fournisseur-vue.js', 'negociation-fournisseur-suivi.js']) assert.doesNotMatch(lire(f), /appelerActionMetier|'noter_[a-z_]+_decision'/, f);
});

test('N23-texte : un seul article garde le texte d’aujourd’hui ; plusieurs : un seul texte qui les reprend tous, une seule question et une seule signature', async () => {
  const { texteContactGroupe } = await import('../js/modules/achatscommun/negociation-fournisseur-contact.js');
  const { texteContact } = await import('../js/modules/achatscommun/a-negocier.js');
  const l = (designation) => ({ designation, unite_prix: 'palette', prix_avant: 100, facture_origine_id: null, prix_reference_garde: null });
  assert.equal(texteContactGroupe([{ ligne: l('Article un') }], { entreprise: 'Maison Test' }), texteContact(l('Article un'), { entreprise: 'Maison Test' }));
  const t = texteContactGroupe([{ ligne: l('Article un') }, { ligne: l('Article deux') }], { entreprise: 'Maison Test' });
  assert.match(t, /Article un[\s\S]*Article deux/);
  for (const motif of [/Bonjour,/g, /Pouvons-nous en parler/g, /Cordialement,/g, /Maison Test/g]) assert.equal(t.match(motif).length, 1);
});

test('N24-bilan : le résultat est dit article par article', async () => {
  const { bilanEnvois } = await import('../js/modules/achatscommun/negociation-fournisseur-contact.js');
  assert.equal(bilanEnvois(4, [{ nom: 'Sable', raison: 'déjà noté' }]), '3 sur 4 enregistrés, 1 non enregistré : Sable : déjà noté');
  assert.equal(bilanEnvois(2, []), '2 sur 2 enregistrés.');
});
