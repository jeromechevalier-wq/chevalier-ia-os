// Module « Échéances » (E4) : l'e-mail de rappel devant une fausse base et un faux envoi (E4-1 à E4-4). La vraie base (aucun salarié rendu, un envoi par semaine)
// est jouée par outils/base/tester-echeances.mjs. Données inventées.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { principal as creerAlerte, filtreEchec, nomAlerte } from '../scripts/maison/alerte-courriel-echeances.js';
import {
  creerServiceCourrielEcheances, construireCourrielEcheances, courrielEcheancesBranche, ligneDeJournalEcheancesCourriel, nomSecretEnvoiEcheances,
} from '../functions/src/base/echeances-courriel.js';
import { nomSecretEnvoi } from '../functions/src/base/tresorerie-courriel.js';
import { estCourrielTresorerie } from '../functions/src/base/courrier-releve.js';
import { envoyerCourriel, ErreurEnvoi, PREFIXE_ID_ECHEANCES } from '../functions/src/base/tresorerie-courriel-envoi.js';

const LUNDI_7H = Date.parse('2026-12-28T06:05:00Z');
const SECRET = JSON.stringify({ hote: 'envoi.exemple.fr', port: 465, utilisateur: 'u', mot_de_passe: 'm', de: 'robot@exemple.fr' });
const LIGNE = { document: 'Contrôle technique', concerne: 'Utilitaire 1', date_fin: '2026-12-20', jours: -8 };

function monter({ actif = true, adresses = ['bureau@exemple.fr'], comptes = { a_traiter: 3, dont_salarie: 2 }, lignes = [LIGNE], modules = ['echeances'], secret = SECRET, maintenant = LUNDI_7H, envoi, panne = false } = {}) {
  const partis = [];
  const journal = [];
  const semaines = new Set();
  let enAttente = null;
  let ouvertures = 0;
  const service = creerServiceCourrielEcheances({
    lireConfiguration: async () => ({ espace: 'esp-a' }),
    ouvrirConnexion: async () => {
      ouvertures += 1;
      if (panne) throw new Error('base en panne');
      return {
        async interroger(sql, v) {
          if (sql.includes('from public.echeances_reglages')) return { rows: [{ courriel_actif: actif, courriel_adresses: adresses }] };
          if (sql.includes('echeances_compter_a_traiter')) return { rows: [{ r: comptes }] };
          if (sql.includes('echeances_lignes_courriel')) return { rows: lignes };
          if (sql.includes('echeances_noter_envoi')) {
            if (semaines.has(v[0])) throw Object.assign(new Error('refus'), { code: 'P0001', detail: 'deja_envoye' });
            enAttente = v[0];
          }
          if (sql === 'commit' && enAttente) { semaines.add(enAttente); enAttente = null; }
          if (sql === 'rollback') enAttente = null;
          return { rows: [] };
        },
        liberer() {},
      };
    },
    lireModulesActifs: async () => modules,
    lireSecret: async () => { if (secret === null) throw new Error('absent'); return secret; },
    envoyer: envoi ?? (async (x) => { partis.push(x); return { acceptes: 1, rejetes: 0 }; }),
    adresseApp: () => 'https://site.exemple.fr/#/echeances',
    maintenant: () => maintenant,
    dormir: async () => {},
    journal: (e) => journal.push(e),
  });
  return { service, partis, journal, semaines, ouvertures: () => ouvertures };
}

describe('E4-1 et E4-2 : quand l\'e-mail part', () => {
  test('interrupteur éteint : rien ne part, quel que soit le jour et l\'heure', async () => {
    for (let h = 0; h < 7 * 24; h += 1) {
      const p = monter({ actif: false, maintenant: LUNDI_7H + h * 3_600_000 });
      await p.service.passage();
      assert.equal(p.partis.length + p.semaines.size, 0);
    }
  });
  test('allumé : un e-mail aux seules adresses choisies, un seul par semaine', async () => {
    const p = monter();
    assert.equal((await p.service.passage()).motif, 'envoye');
    assert.equal((await p.service.passage()).motif, 'deja_envoye');
    assert.equal(p.partis.length, 1);
    assert.deepEqual([p.partis[0].a, p.partis[0].jour, p.partis[0].prefixeId], [['bureau@exemple.fr'], '2026-12-28', PREFIXE_ID_ECHEANCES]);
    assert.equal(p.partis[0].marque, 'esp-a');
  });
  test('autre heure, aucune adresse, rien à traiter : ni e-mail ni semaine notée', async () => {
    for (const cas of [{ maintenant: LUNDI_7H + 3_600_000 }, { adresses: [] }, { comptes: { a_traiter: 0, dont_salarie: 0 } }]) {
      const p = monter(cas);
      await p.service.passage();
      assert.equal(p.partis.length + p.semaines.size, 0, JSON.stringify(cas));
    }
  });
});

describe('E4-3 : le contenu', () => {
  test('objet, résumé, lignes ; les salariés ne sont que comptés ; texte échappé', () => {
    const c = construireCourrielEcheances({ comptes: { a_traiter: 3, dont_salarie: 2 }, lignes: [{ ...LIGNE, concerne: '<b>' }], lien: 'https://site.exemple.fr/#/echeances' });
    assert.equal(c.objet, 'Échéances : 3 à traiter');
    assert.ok(c.texte.startsWith('3 échéances à traiter, dont 2 de salariés.'));
    assert.ok(c.texte.includes('Contrôle technique · <b> · 20/12/2026 · expirée'));
    assert.ok(!c.html.includes('<b>'));
  });
  test('au-delà des lignes rendues : « et N autres », sans compter les salariés', () => {
    const c = construireCourrielEcheances({ comptes: { a_traiter: 25, dont_salarie: 2 }, lignes: Array(20).fill({ ...LIGNE, jours: 1 }), lien: 'x' });
    assert.ok(c.texte.includes('dans 1 jour\n'));
    assert.ok(c.texte.includes('- et 3 autres'));
  });
});

describe('E4-4 : les pannes', () => {
  test('secret absent, module éteint, base en panne : rien ne part, aucune semaine notée', async () => {
    for (const cas of [{ secret: null }, { modules: [] }, { panne: true }]) {
      const p = monter(cas);
      await p.service.passage();
      assert.equal(p.partis.length + p.semaines.size, 0, JSON.stringify(cas));
    }
    const eteint = monter({ modules: [] });
    await eteint.service.passage();
    assert.equal(eteint.ouvertures(), 0);
  });
  test('envoi en panne : une ligne d\'erreur sans adresse ni contenu ; nouvel essai seulement si rien n\'a pu partir', async () => {
    for (const [avant, essais] of [[true, 3], [false, 1]]) {
      let n = 0;
      const p = monter({ envoi: async () => { n += 1; throw new ErreurEnvoi('smtp_injoignable', avant); } });
      assert.equal((await p.service.passage()).motif, 'echec');
      assert.equal(n, essais);
      const lignes = p.journal.map(ligneDeJournalEcheancesCourriel).join('\n');
      assert.ok(lignes.includes('"severity":"ERROR"'));
      assert.doesNotMatch(lignes, /exemple\.fr|Utilitaire|technique/);
    }
  });
  test('la trace n\'est gardée que si l\'e-mail est parti ou a pu partir', async () => {
    for (const [code, avant, gardee] of [['smtp_injoignable', true, 0], ['smtp_refuse', false, 0], ['smtp_injoignable', false, 1]]) {
      const p = monter({ envoi: async () => { throw new ErreurEnvoi(code, avant); } });
      await p.service.passage();
      assert.equal(p.semaines.size, gardee, `${code} ${avant}`);
    }
  });
  test('« branché » suit le secret de l\'espace', async () => {
    assert.equal(nomSecretEnvoiEcheances('espa'), 'ESPA_TRESORERIE_SMTP');
    assert.equal(nomSecretEnvoiEcheances('mca-etancheite'), nomSecretEnvoi('mca-etancheite'));   // E4-8 : la boîte de la Trésorerie
    const lus = [];
    await courrielEcheancesBranche({ lireSecret: async (nom) => { lus.push(nom); return SECRET; }, espace: 'espa' });
    assert.deepEqual(lus, ['ESPA_TRESORERIE_SMTP']);
    assert.equal(await courrielEcheancesBranche({ lireSecret: async () => SECRET, espace: 'espa' }), true);
    assert.equal(await courrielEcheancesBranche({ lireSecret: async () => { throw new Error('absent'); }, espace: 'espa' }), false);
  });
  test('le Courrier écarte aussi une réponse sans en-têtes, à son objet', () => {
    const { objet } = construireCourrielEcheances({ comptes: { a_traiter: 3, dont_salarie: 0 }, lignes: [], lien: 'x' });
    for (const o of [objet, `Re: ${objet}`, `TR : RE: ${objet}`]) assert.equal(estCourrielTresorerie({ objet: o }), true, o);
    for (const o of ['Échéances : à voir ensemble', 'Devis : 3 à traiter', `${objet} avant vendredi`]) assert.equal(estCourrielTresorerie({ objet: o }), false, o);
  });
  test('l\'identifiant du message porte la marque que le Courrier écarte', async () => {
    let message;
    const nodemailer = { createTransport: () => ({ sendMail: async (m) => { message = m; return { accepted: ['a'], rejected: [] }; } }) };
    await envoyerCourriel({ reglage: SECRET, a: ['bureau@exemple.fr'], objet: 'o', texte: 't', html: 'h', jour: '2026-12-28', prefixeId: PREFIXE_ID_ECHEANCES, nodemailer });
    assert.equal(message.messageId, '<echeances-semaine-2026-12-28@exemple.fr>');
    await envoyerCourriel({ reglage: SECRET, a: ['bureau@exemple.fr'], objet: 'o', texte: 't', html: 'h', jour: '2026-12-28', prefixeId: PREFIXE_ID_ECHEANCES, marque: 'esp-b', nodemailer });
    assert.equal(message.messageId, '<echeances-semaine-2026-12-28-espb@exemple.fr>');
  });
});

describe('E4-9 : l\'alerte e-mail quand le rappel échoue', () => {
  const ARGS = ['--projet', 'projet-essai', '--espace', 'esp-a', '--courriel', 'a@exemple.test'];
  function google({ politiques = [], canaux = [] } = {}) {
    const ecrits = [];
    const requete = async ({ methode, url, corps }) => {
      if (url.includes('/services/')) return { statut: 200, json: { state: 'ENABLED' } };
      if (methode === 'GET') return { statut: 200, json: url.includes('alertPolicies') ? { alertPolicies: politiques } : { notificationChannels: canaux } };
      ecrits.push(corps);
      return { statut: 200, json: { name: 'projects/p/notificationChannels/1' } };
    };
    return { ecrits, options: { lireJeton: () => 'j', requete, afficher: () => {} } };
  }

  test('essai à blanc sans écriture, puis un canal et UNE politique ; aucune adresse dans le dépôt', async () => {
    const g = google();
    assert.equal(await creerAlerte(ARGS, g.options), 'essai');
    assert.equal(g.ecrits.length, 0);
    assert.equal(await creerAlerte([...ARGS, '--oui'], g.options), 'ecrit');
    assert.equal(g.ecrits.length, 2);
    assert.equal(g.ecrits[0].displayName, 'espa - echeances - e-mail des alertes');
    assert.equal(g.ecrits[1].displayName, nomAlerte('esp-a'));
    assert.deepEqual(g.ecrits[1].notificationChannels, ['projects/p/notificationChannels/1']);
    assert.doesNotMatch(readFileSync(new URL('../scripts/maison/alerte-courriel-echeances.js', import.meta.url), 'utf8'), /@|chevalier-ia-os/i);
  });
  test('le filtre reconnaît la ligne que le serveur écrit vraiment en échec, et pas celle d\'un envoi réussi', async () => {
    const filtres = async (cas) => {
      const p = monter(cas);
      await p.service.passage();
      return p.journal.map((e) => `jsonPayload.message="${JSON.parse(ligneDeJournalEcheancesCourriel(e)).message}"`);
    };
    assert.ok((await filtres({ envoi: async () => { throw new ErreurEnvoi('smtp_injoignable', true); } })).includes(filtreEchec()));
    assert.ok((await filtres({ panne: true })).includes(filtreEchec()));
    assert.ok(!(await filtres({})).includes(filtreEchec()));
  });
  test('alerte déjà là : rien n\'est écrit ; canal à la même adresse : réutilisé', async () => {
    const deja = google({ politiques: [{ displayName: nomAlerte('esp-a') }] });
    assert.equal(await creerAlerte([...ARGS, '--oui'], deja.options), 'rien');
    assert.equal(deja.ecrits.length, 0);
    const canal = google({ canaux: [{ type: 'email', name: 'projects/p/notificationChannels/7', labels: { email_address: 'A@exemple.test' } }] });
    assert.equal(await creerAlerte([...ARGS, '--oui'], canal.options), 'ecrit');
    assert.equal(canal.ecrits.length, 1);
    assert.deepEqual(canal.ecrits[0].notificationChannels, ['projects/p/notificationChannels/7']);
  });
});
