// « Accepter » n'existe plus (décision du propriétaire, 23/12/2026) : une facture compte quand ses contrôles sont passés et que son agence est enregistrée, sur un espace où les « contrôles passés »
// sont allumés (tout espace neuf : migration 182). À poser APRÈS le faux réseau d'un parcours : il ajoute la lecture de l'interrupteur (allumé) et la porte `choisir_agence_facture`, sur `window.__faux`
// (`refusValidation` : le serveur refuse ; `retardEcriture` : la base montre le changement plus tard ; `latenceAction` : réponse lente ; `resteAVerifier` : la base trouve encore un point).
import { expect } from './outils.js';

export async function poserComptage(page) {
  await page.addInitScript(() => {
    window.__accesBase.interrupteurComptage = true;
    const avant = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const u = new URL(url);
      if (u.pathname === '/action/comptage_interrupteur') return rep({ ok: true, allume: true });
      if (u.pathname !== '/action/choisir_agence_facture') return avant(url, init);
      const faux = window.__faux;
      const corps = JSON.parse(init.body);
      window.__appels.push({ methode: init.method, chemin: u.pathname, corps });
      if (faux.latenceAction) await new Promise((r) => { setTimeout(r, faux.latenceAction); });
      if (faux.refusValidation) return rep({ code: 'refus_essai', message: faux.refusValidation }, 409);
      if (faux.resteAVerifier) return rep({ ok: true, comptee: false, raison: 'controles', message: 'D’abord les contrôles : 1 point à vérifier dans l’étape « Contrôles ».', points: [{ controle: 'essai', phrase: 'Essai' }], avertissements: [] });
      const f = faux.factures.find((x) => x.id === corps.facture_id);
      const ecrire = () => Object.assign(f, { statut: 'acceptee', etablissement_id: corps.agence_id, date_decision: new Date().toISOString(), decide_par: 'test@exemple.example' });
      if (faux.retardEcriture) setTimeout(ecrire, faux.retardEcriture); else ecrire();
      return rep({ ok: true, comptee: true, deja: false, raison: null, points: [], avertissements: [] });
    };
  });
}
/** La case « Agence » : la coche verte valide l'agence proposée ; avec `nom`, une autre agence est choisie dans la liste. */
export async function validerLAgence(page, nom = null) {
  const zone = page.locator('[data-bloc="champs"] [data-champ="agence"]');
  if (!nom) { await zone.locator('.coche-valider').click(); return; }
  await zone.locator('[data-role="case-agence"]').click();
  await page.getByRole('option', { name: nom }).first().click();
}
/** La facture compte : la case « Agence » n'est plus une proposition, et le message le dit. */
export const attendreComptee = (page, id) => expect.poll(() => page.evaluate((x) => window.__faux.factures.find((f) => f.id === x).statut, id)).toBe('acceptee');
export const agencesChoisies = (page) => page.evaluate(() => window.__appels.filter((a) => a.chemin === '/action/choisir_agence_facture').map((a) => a.corps));
/** Plus aucun bouton de validation, ni son motif, ni son bloc d'alertes. */
export const sansAccepter = (page) => expect(page.locator('[data-action="accepter"], [data-champ="motif-acceptation"], [data-role="alertes-decision"], [data-cadre="decision"], [data-cadre="chantier"]')).toHaveCount(0);
