// 221 : le nom d'un chantier relié suit le logiciel de chantier. La base fait foi (outils/base/tests/221_nom_chantier_logiciel.sql) ; ici : ce que la porte lit, le refus, les
// lectures SQL écrites à la main et ce que l'écran grise. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyserRequete, sqlLecture, sqlCompte, construireCatalogue, relationChantiers, reponseErreur, MESSAGE_CHANTIER_NOM_RELIE } from '../functions/src/base/porte-requetes.js';
import { LECTURES_NAVIGATEUR, LECTURES_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { traduireErreurAchats } from '../functions/src/base/achats-base.js';
import { sqlHistoriquePour } from '../functions/src/base/historique-achats.js';
import { creerDonnees, avecStatutEnVigueur, VUE_NOMS_RECUS } from '../js/modules/achatscommun/chantiers-donnees.js';

const colonnes = (relation) => ['id', 'nom'].map((colonne) => ({ relation, colonne, type: colonne === 'id' ? 'uuid' : 'text' }));
const AVEC = construireCatalogue([...colonnes('chantiers'), ...colonnes('v_chantiers_en_vigueur')], []);
const SANS = construireCatalogue(colonnes('chantiers'), []);
const lire = (cat) => { const a = analyserRequete([['select', 'id,nom'], ['nom', 'eq.Maison']], cat, 'chantiers'); return [sqlLecture('chantiers', a).sql, sqlCompte('chantiers', a).sql]; };

test('221-10 la porte lit « chantiers » dans la vue en vigueur quand elle existe, sinon dans la table', () => {
  for (const sql of lire(AVEC)) assert.match(sql, /from public\."v_chantiers_en_vigueur" where/);
  for (const sql of lire(SANS)) assert.match(sql, /from public\."chantiers" where/);
});

test('221-10 les lectures écrites à la main : la même règle', async () => {
  const cx = (oui) => ({ interroger: async () => ({ rows: [{ oui }] }) });
  assert.equal(await relationChantiers(cx(true)), 'public.v_chantiers_en_vigueur');
  assert.equal(await relationChantiers(cx(false)), 'public.chantiers');
  assert.match(sqlHistoriquePour(AVEC), /left join public\.v_chantiers_en_vigueur c /);
  assert.match(sqlHistoriquePour(SANS), /left join public\.chantiers c /);
});

test('221-11 le refus : 409 et la phrase, par l’écran, les assistants et n8n', () => {
  assert.equal(MESSAGE_CHANTIER_NOM_RELIE, 'Le nom vient du logiciel de chantier : il se change là-bas.');
  const brute = () => Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: 'chantier_nom_relie' });
  const r = reponseErreur(brute());
  assert.deepEqual([r.statut, r.corps.message], [409, MESSAGE_CHANTIER_NOM_RELIE]);
  const e = traduireErreurAchats(brute(), 'modifier_chantier');
  assert.deepEqual([e.statut, e.code, e.message], [409, 'chantier_nom_relie', MESSAGE_CHANTIER_NOM_RELIE]);
  assert.ok(LECTURES_NAVIGATEUR.includes(VUE_NOMS_RECUS) && LECTURES_INTERDITES_N8N.includes(VUE_NOMS_RECUS));
});

test('221-12 l’écran : marque les chantiers au nom reçu ; sans la vue, ou si elle ne se lit pas, comme avant', async () => {
  const donnees = (noms) => creerDonnees({ actions: {}, client: { lire: async (vue) => {
    if (vue === 'v_chantiers_recus') throw { statut: 404 }; // base sans 223
    if (vue === VUE_NOMS_RECUS) return noms();
    return { lignes: [{ chantier_id: 'a', statut: 'termine', vient_de: 'logiciel' }] };
  } } });
  const chantiers = [{ id: 'a', nom: 'Maison', statut: 'en_cours' }, { id: 'b', nom: 'Atelier', statut: 'en_cours' }];
  const avec = avecStatutEnVigueur(chantiers, await donnees(() => ({ lignes: [{ chantier_id: 'a' }, { chantier_id: 'b' }] })).chargerStatuts());
  assert.deepEqual(avec.map((c) => [c.nom_de_la_bas, c.statut]), [[true, 'termine'], [true, 'en_cours']]);
  for (const panne of [{ statut: 404 }, { statut: 500 }]) {
    const sans = avecStatutEnVigueur(chantiers, await donnees(() => { throw panne; }).chargerStatuts());
    assert.deepEqual(sans.map((c) => [c.nom_de_la_bas, c.statut]), [[undefined, 'termine'], [undefined, 'en_cours']]);
  }
});
