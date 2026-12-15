// Fiche « Lecture en cours » (08/12/2026) : le suivi regarde toutes les 10 s, 5 minutes au plus, et ne laisse aucun minuteur. Fausse horloge donnée à la fonction, aucun navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerSuiviLecture, INTERVALLE_SUIVI_MS, DUREE_SUIVI_MS } from '../js/modules/achatsfactures/suivi-lecture.js';
import { TEXTES_LECTURE_DIFFEREE, MARQUE_LECTURE_DIFFEREE, lecturePasFinie, marquerAttenteLecture, texteBandeauLimite } from '../js/modules/achatsfactures/logique.js';

function horloge() {
  const minuteurs = new Map();
  let t = 0;
  let n = 0;
  return {
    minuteurs, maintenant: () => t,
    poser: (f, ms) => { n += 1; minuteurs.set(n, { f, a: t + ms }); return n; },
    retirer: (m) => { minuteurs.delete(m); },
    async avancer(ms) {
      const fin = t + ms;
      for (;;) {
        const [id, m] = [...minuteurs].sort((a, b) => a[1].a - b[1].a)[0] ?? [];
        if (!m || m.a > fin) break;
        minuteurs.delete(id); t = m.a; await m.f();
      }
      t = fin;
    },
  };
}

test('1 toutes les 10 s, un seul minuteur, 5 minutes au plus puis le constat', async () => {
  const h = horloge();
  let vues = 0;
  let depasse = 0;
  const s = creerSuiviLecture({ verifier: async () => { vues += 1; }, surDelaiDepasse: () => { depasse += 1; }, ...h });
  assert.deepEqual([INTERVALLE_SUIVI_MS, DUREE_SUIVI_MS], [10_000, 300_000]);
  s.demarrer(); s.demarrer(); // un second dessin de la page ne double rien
  assert.equal(h.minuteurs.size, 1);
  await h.avancer(30_000);
  assert.equal(vues, 3);
  await h.avancer(600_000);
  assert.deepEqual([vues, depasse, h.minuteurs.size, s.enMarche()], [30, 1, 0, false]);
});

test('1 quitter l’écran, même pendant une vérification, ne laisse aucun minuteur ; une panne ne l’arrête pas', async () => {
  const h = horloge();
  let s;
  s = creerSuiviLecture({ verifier: async () => { s.arreter(); }, surDelaiDepasse: () => assert.fail('arrêté'), ...h });
  s.demarrer();
  await h.avancer(600_000);
  assert.equal(h.minuteurs.size, 0);
  let vues = 0;
  const panne = creerSuiviLecture({ verifier: async () => { vues += 1; throw new Error('réseau'); }, surDelaiDepasse: () => {}, ...h });
  panne.demarrer();
  await h.avancer(20_000);
  assert.equal(vues, 2);
  panne.arreter();
  assert.equal(h.minuteurs.size, 0);
});

test('1 le texte ne demande plus de recharger la page', () => {
  assert.doesNotMatch(`${TEXTES_LECTURE_DIFFEREE.bulleEnCours} ${TEXTES_LECTURE_DIFFEREE.phraseEnCours}`, /[Rr]echarge/);
});

test('limite du jour (11/12) : la facture en attente dit pourquoi ; dans la file, jamais « Pas lue » ; le serveur n’est interrogé que s’il y a des factures à lire', async () => {
  const maintenant = Date.parse('2026-12-11T18:00:00Z');
  const f = { id: 'f1', statut: 'a_valider', extraction_erreur: MARQUE_LECTURE_DIFFEREE, created_at: '2026-12-10T08:00:00Z' };
  assert.equal(lecturePasFinie(f, maintenant).etat, 'pas_lue');
  const actions = (limite_atteinte) => ({ etatLecture: async () => ({ limite: 200, limite_atteinte, en_attente: ['f1'] }) });
  const bloque = await marquerAttenteLecture([f, { id: 'f2', statut: 'acceptee' }], actions(true));
  assert.deepEqual(bloque.limite, { limite: 200, nombre: 1 });
  const l = lecturePasFinie(bloque.liste[0], maintenant);
  assert.deepEqual([l.etat, l.libelle], ['en_attente', 'En attente']);
  assert.match(l.bulle, /limite du jour.*200.*demain/);
  assert.match(texteBandeauLimite(200, 12), /12 factures attendent/);
  const file = await marquerAttenteLecture([f], actions(false));
  assert.equal(file.limite, null);
  assert.equal(lecturePasFinie(file.liste[0], maintenant).etat, 'en_cours');
  const rien = { etatLecture: async () => assert.fail('rien à lire : aucun appel') };
  await marquerAttenteLecture([{ id: 'f3', statut: 'a_valider' }], rien);
  for (const a of [{}, { etatLecture: async () => null }, { etatLecture: async () => { throw new Error('panne'); } }]) assert.deepEqual((await marquerAttenteLecture([f], a)).liste, [f]);
});
