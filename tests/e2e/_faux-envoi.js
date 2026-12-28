// Faux réseau des actions `envois_` (écran « Envoyer les achats »), posé par-dessus _faux-rentabilite.js. Données inventées ; aucune base, aucun logiciel tiers.
// `window.__envoi` : l'état (modifiable en cours de test) ; `etats` est une suite de réponses de `envois_etat`, la dernière se répète.
import { poserFauxRentabilite } from './_faux-rentabilite.js';

export const uid = (n) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
export const part = (f, cle, cible, montant_ht, x = {}) => ({ objet_id: uid(f), cle, cible_id: uid(cible), cible_nom: `Chantier ${cible === 90 ? 'A' : 'B'}`, cible_code: `CH-00${cible}`, numero: `F-2612-${f}`, numero_envoye: `F-2612-${f}`,
  fournisseur_nom: `Fournisseur ${f}`, date_objet: '2026-12-11', montant_ht, quantite: 2, designation: `Article ${cle}`, categorie: 'materiaux', bon: null, nb_deja: 0, ...x });
export const PARTS = () => [part(1, 'a', 90, 1520, { bon: 'BL-1' }), part(1, 'b', 90, 420, { bon: 'BL-1' }), part(2, 'c', 90, 620), part(3, 'd', 91, 1870)];
export const envoi = (f, etat, montant_ht, x = {}) => ({ envoi_id: uid(40 + f), lot_id: uid(30), quand: '2026-12-24T09:00:00Z', qui: 'jerome@exemple.test', voie: 'clic', objet_id: uid(f), fournisseur: `Fournisseur ${f}`,
  numero_envoye: `F-2612-${f}`, etat, parti: etat !== 'refuse', montant_ht, verifie_le: etat === 'envoye_verifie' ? '2026-12-24T09:01:00Z' : null, message: null, ecart: null, sans_reponse: false, introuvable: false, reessayable: false,
  reste_lignes: 0, reste_ht: 0, parts: [{ cle: `p${f}`, cible_nom: 'Chantier A', montant_ht }], ...x });

export async function poserFauxEnvoi(page, options = {}) {
  await poserFauxRentabilite(page, { mode: 'relie' });
  await page.addInitScript((o) => {
    window.__envoi = o;
    const avant = window.__accesBase.fetchImpl;
    const rep = (corps, statut = 200) => new Response(JSON.stringify(corps), { status: statut, headers: { 'Content-Type': 'application/json' } });
    window.__accesBase.fetchImpl = async (url, init = {}) => {
      const action = /\/action\/(envois_\w+)$/.exec(new URL(url).pathname)?.[1];
      if (!action) return avant(url, init);
      const corps = init.body ? JSON.parse(init.body) : {};
      window.__appels.push({ methode: init.method, chemin: `/action/${action}`, corps });
      if (o.panne.includes(action)) return rep({ code: 'base', erreur: 'panne' }, 500);
      if (action === 'envois_lire') return rep({ ok: true, ...o.lu });
      if (action === 'envois_recapitulatif') {
        const parts = o.lu.parts.filter((p) => (corps.parts ?? []).some((c) => c.objet_id === p.objet_id && c.cle === p.cle));
        const ids = [...new Set(parts.map((p) => p.objet_id))];
        return rep({ ok: true, empreinte: 'e1', mots: `Oui, envoyer ces ${parts.length} lignes`, nb_lignes: parts.length, total_ht: parts.reduce((s, p) => s + p.montant_ht, 0),
          factures: ids.map((id) => { const s = parts.filter((p) => p.objet_id === id); return { objet_id: id, fournisseur: s[0].fournisseur_nom, numero: s[0].numero_envoye, date: s[0].date_objet, parts: s }; }) });
      }
      if (action === 'envois_lancer') { o.lance = true; return rep({ ok: true, lot_id: o.etats.at(-1).lot_id }); }
      if (action === 'envois_etat') return rep({ ok: true, ...(o.etats.length > 1 ? o.etats.shift() : o.etats[0]) });
      if (action === 'envois_historique') return rep({ ok: true, envois: o.historique });
      if (action === 'envois_verifier') return rep({ ok: true, envoi: null });
      if (action === 'envois_regler_depart') { o.lu.depart = corps.depuis_le; return rep({ ok: true, resultat: 'ok' }); }
      return rep({ code: 'action_inconnue' }, 404);
    };
  }, { panne: [], historique: [], etats: [{ lot_id: null, envois: [], termine: true }], ...options,
    lu: { mode: 'relie', depart: '2026-12-01', peut_regler: true, branche: true, limites: { factures: 50 }, parts: PARTS(), pas_proposees: [], a_verifier: [], dernier_lot: null, ...options.lu } });
}
