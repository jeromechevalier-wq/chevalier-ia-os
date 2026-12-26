// Rapport des achats par catégorie (195) : la porte (écran et assistant, jamais n8n) et l'outil de l'assistant `rapport_categories_achat`, les mêmes chiffres que l'écran. Faux `pg`, données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, RPC_NAVIGATEUR, RPC_ASSISTANT, RPC_INTERDITES_N8N, RPC_PERMISES_N8N } from '../functions/src/base/porte-base.js';
import { rapport_categories_achat, OUTILS_ACHATS, PROFILS_LECTURE_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { construireRapport } from '../js/modules/tableauachats/rapport-logique.js';
import { service, fausseBase, FONCTIONS, EMAIL } from './_achats-essai.js';

const FONCTION = { nom: 'rapport_categories_achat', ensemble: true, composite: false, vide: false, noms: ['p_du', 'p_au', 'mois', 'ligne', 'montant_ht', 'a_controler_ht', 'factures'],
  modes: ['i', 'i', 't', 't', 't', 't', 't'], types: ['date', 'date'] };
const RANGEES = [
  { mois: '2026-11-01', ligne: 'materiaux', montant_ht: '1200.10', a_controler_ht: '200', factures: 2 },
  { mois: '2026-11-01', ligne: 'a_choisir', montant_ht: '300', a_controler_ht: '0', factures: 1 },
  { mois: '2026-10-01', ligne: 'materiaux', montant_ht: '500', a_controler_ht: '0', factures: 1 },
  { mois: '2025-03-01', ligne: 'premier_mois', montant_ht: null, a_controler_ht: null, factures: null },
];
const MAINTENANT = () => Date.parse('2026-12-24T10:00:00Z');
const monter = ({ rangees = RANGEES, panne = false, fonctions = [...FONCTIONS, FONCTION] } = {}) => {
  const appels = [];
  const base = fausseBase({ fonctions, panne: (sql, valeurs) => {
    if (!sql.includes('"rapport_categories_achat"')) return null;
    appels.push({ sql, valeurs });
    if (panne) throw new Error('texte interne de pg : ne sort jamais');
    return { rows: rangees };
  } });
  return { ...service({ base, maintenant: MAINTENANT }), appels };
};
const executer = (m, args = {}) => rapport_categories_achat.executer({ email: EMAIL, args, achats: () => m.s });

describe('R5 la porte et l’assistant', () => {
  test('R5-6 (C19) ouverte à l’écran et à l’assistant, jamais à n8n ; la table des affectations reste fermée', () => {
    assert.ok(RPC_NAVIGATEUR.includes('rapport_categories_achat'));
    assert.ok(RPC_ASSISTANT.includes('rapport_categories_achat'));
    assert.ok(!RPC_ASSISTANT.includes('demander_ticket_n8n'), '26/12/2026 : l’assistant ne demande plus de ticket n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('rapport_categories_achat'));
    assert.ok(!RPC_PERMISES_N8N.includes('rapport_categories_achat'));
    for (const l of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) assert.ok(!l.includes('affectations_achats'));
  });

  test('R5-7 (C20) l’outil : lecture seule, les mêmes chiffres que l’écran, le dernier mois complet par défaut', async () => {
    assert.ok(OUTILS_ACHATS.includes(rapport_categories_achat));
    assert.equal(rapport_categories_achat.stricte, true);
    assert.deepEqual(rapport_categories_achat.profils, [...PROFILS_LECTURE_ACHATS]);
    const m = monter();
    const rep = await executer(m);
    const ecran = construireRapport(RANGEES, '2026-11-01', '2026-12-24');
    assert.deepEqual([rep.mois, rep.moisPrecedent, rep.annee], ['2026-11', '2026-10', '2026']);
    assert.deepEqual(rep.total, { mois: ecran.total.mois, moisPrecedent: ecran.total.precedent, annee: ecran.total.annee });
    assert.deepEqual(rep.lignes.map((l) => [l.categorie, l.mois]), ecran.lignes.map((l) => [l.code, l.mois]));
    assert.equal(rep.dontAControler.mois, 200);
    assert.ok(rep.phrases.includes('Dernier mois terminé, arrêté au 10 décembre 2026.'));
    assert.deepEqual(m.appels[0].valeurs.slice(0, 2), ['2026-01-01', '2026-11-01']);
    assert.ok(m.base.transactions.every((t) => t.lectureSeule), 'lecture seule');
    const autre = monter();
    await executer(autre, { mois: '2026-03' });
    assert.deepEqual(autre.appels[0].valeurs.slice(0, 2), ['2026-01-01', '2026-03-01']);
  });

  test('R5-7 base sans 195 : la phrase, rien d’autre ; lecture en panne ou réponse illisible : la phrase, aucun chiffre', async () => {
    const sans = await executer(monter({ fonctions: FONCTIONS }));
    assert.equal(sans.message, 'Les catégories ne sont pas encore installées dans cette base.');
    assert.equal('lignes' in sans, false);
    for (const m of [monter({ panne: true }), monter({ rangees: [{ mois: '2026-11-01', ligne: 'autre_chose', montant_ht: '1' }] })]) {
      const rep = await executer(m);
      assert.equal(rep.message, 'Le rapport n’a pas pu être calculé. Réessaie dans un moment.');
      assert.equal('lignes' in rep || 'total' in rep, false);
      assert.doesNotMatch(JSON.stringify(rep), /texte interne/);
    }
  });
});
