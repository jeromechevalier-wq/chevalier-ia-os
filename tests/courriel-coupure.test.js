// « Avant le contenu » n'est dit que si c'est CERTAIN : éprouvé avec la VRAIE bibliothèque d'envoi contre un faux serveur local (_faux-smtp.js). Un faux « avant » = un e-mail envoyé deux fois.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { envoyerCourriel } from '../functions/src/base/tresorerie-courriel-envoi.js';
import { fauxSmtp, versFauxSmtp } from './_faux-smtp.js';

const REGLAGE = { hote: 'smtp.exemple.test', port: 587, utilisateur: 'essai', mot_de_passe: 'essai', de: 'boite@exemple.test' };
const essai = async (port, options, piece = null) => {
  try { await envoyerCourriel({ reglage: REGLAGE, a: ['a@exemple.test'], objet: 'Essai', texte: 'Essai', jour: '2026-12-28', piece, nodemailer: versFauxSmtp(port, options) }); return { parti: true }; } catch (e) { return { code: e.code, avant: e.avantContenu }; }
};
const jouer = async (mode, options, piece) => {
  const s = await fauxSmtp(mode);
  try { return { issue: await essai(s.port, options, piece), vu: s.vu }; } finally { await s.fermer(); }
};
const GROSSE_PIECE = { nom: 'x.bin', contenu: Buffer.alloc(12 * 1024 * 1024, 7) };

describe('coupure ou silence du serveur d’envoi, avec la vraie bibliothèque', () => {
  test('le faux serveur accepte un envoi normal', async () => {
    const { issue, vu } = await jouer('accepte');
    assert.deepEqual(issue, { parti: true });
    assert.equal(vu.complets, 1);
  });
  for (const [mode, piece, complets] of [
    ['coupure_des_354', GROSSE_PIECE, 0], ['coupure_apres_contenu', null, 1], ['silence_pendant_contenu', GROSSE_PIECE, 0], ['silence_apres_contenu', null, 1],
  ]) {
    test(`${mode} : jamais « avant le contenu »`, async () => {
      const { issue, vu } = await jouer(mode, undefined, piece);
      assert.deepEqual(issue, { code: 'smtp_injoignable', avant: false });
      assert.deepEqual([vu.connexions, vu.contenus, vu.complets], [1, 1, complets]);
    });
  }
  for (const [mode, options, code] of [
    ['muet', undefined, 'smtp_injoignable'], ['auth_refusee', undefined, 'smtp_refuse'], ['sans_starttls', { enClair: false }, 'smtp_injoignable'], ['starttls_muet', { enClair: false }, 'smtp_injoignable'],
  ]) {
    test(`${mode} : rien n’est parti, « avant le contenu »`, async () => {
      const { issue, vu } = await jouer(mode, options);
      assert.deepEqual(issue, { code, avant: true });
      assert.equal(vu.contenus, 0);
    });
  }
  test('connexion refusée (personne n’écoute) : « avant le contenu »', async () => {
    const s = await fauxSmtp('accepte');
    await s.fermer();
    assert.deepEqual(await essai(s.port), { code: 'smtp_injoignable', avant: true });
  });
});
