// Connecteur d'envoi FACTICE, pour les tests seulement : il n'appelle rien et garde en mémoire ce qu'on lui donne. Il n'est dans aucun registre de production (tiers-envoi.js, CONNECTEURS_ENVOI).
// C'est aussi le modèle de l'interface d'un connecteur d'envoi : code, libelles, limites, numeroter, fabriquer, ecrire, relire, comparer, traduireRefus.
// `scenario(numero)` choisit ce qui se passe : accepte | refuse | doublon | sans_reponse | ecrit_sans_repondre | autre_montant | autre_chantier | autre_tache | introuvable | relecture_muette | ecart_total.

export const PHRASES_REFUS = Object.freeze({
  doublon: 'Ce numéro existe déjà chez ce fournisseur dans le logiciel de chantier : rien n’a été créé.',
  chantier_termine: 'Ce chantier est terminé dans le logiciel de chantier : l’envoi est refusé.',
});

const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;
const parCible = (parts) => {
  const m = new Map();
  for (const p of parts) m.set(p.cible_ref, (m.get(p.cible_ref) ?? 0) + Math.round(Number(p.montant_ht) * 100));
  return m;
};

export function creerConnecteurFactice({ scenario = () => 'accepte', limites = {} } = {}) {
  const ecritures = [];
  const relectures = [];
  const achats = new Map();
  const panne = (raison) => Object.assign(new Error(raison), { raison });
  return {
    code: 'factice',
    libelles: Object.freeze({ logiciel: 'le logiciel de chantier' }),
    limites: Object.freeze({ facturesParLot: 50, lignesParFacture: 200, pauseMs: 0, delaiEcritureMs: 20_000, delaiRelectureMs: 20_000, ...limites }),
    ecritures,
    relectures,
    numeroter: (numero, nbDejaVerifies) => (nbDejaVerifies > 0 ? `${numero}-${nbDejaVerifies + 1}` : numero),
    fabriquer: (e) => ({ fournisseur: e.fournisseur_nom, numero: e.numero_envoye, date: e.date_objet,
      lignes: e.parts.map((p) => ({ designation: p.designation, quantite: p.quantite, montant_ht: p.montant_ht, categorie: p.categorie, chantier: p.cible_ref, ...(p.tache_ref ? { tache: p.tache_ref } : {}) })) }),
    async ecrire(charge, confirmation) {
      ecritures.push({ charge, confirmation });
      const s = scenario(charge.numero);
      if (s === 'sans_reponse') throw panne('delai_depasse');
      if (s === 'refuse') return { refus: { code: 'chantier_termine', message: 'terminé' } };
      if (s === 'doublon') return { refus: { code: 'doublon', message: 'duplicate' } };
      const id = `achat-${ecritures.length}`;
      achats.set(charge.numero, charge);
      if (s === 'ecrit_sans_repondre') throw panne('delai_depasse');
      return { ids: [id], ecart_total: s === 'ecart_total' ? 1 : 0 };
    },
    async relire({ charge }) {
      relectures.push(charge.numero);
      const s = scenario(charge.numero);
      if (s === 'relecture_muette') throw panne('injoignable');
      const cree = achats.get(charge.numero);
      if (!cree || s === 'introuvable') return { trouve: false };
      return { trouve: true, parts: cree.lignes.map((l, i) => ({
        cible_ref: s === 'autre_chantier' ? 'ailleurs' : l.chantier,
        montant_ht: s === 'autre_montant' && i === 0 ? l.montant_ht - 90 : l.montant_ht,
        tache: s === 'autre_tache' ? 'autre' : l.tache ?? null,
      })) };
    },
    /** null si tout correspond, au centime, chantier par chantier ; sinon la phrase de l'écart. */
    comparer(attendu, trouve) {
      if (!attendu.some((p) => p.tache_ref) && trouve.some((p) => p.tache)) return 'Une tâche est posée là-bas alors qu’aucune n’a été envoyée.';
      const a = parCible(attendu);
      const t = parCible(trouve);
      const total = (m) => [...m.values()].reduce((s, v) => s + v, 0) / 100;
      if (total(a) !== total(t)) return `Montant : attendu ${euros(total(a))}, trouvé ${euros(total(t))}.`;
      if (a.size !== t.size || [...a].some(([k, v]) => t.get(k) !== v)) return 'Chantier : l’achat n’est pas rangé sur le chantier attendu.';
      const taches = (parts, champ) => parts.map((p) => `${p.cible_ref}|${p[champ] ?? ''}`).sort().join();
      if (taches(attendu, 'tache_ref') !== taches(trouve, 'tache')) return 'Tâche : l’achat n’est pas rangé sur la tâche attendue.';
      return null;
    },
    traduireRefus: ({ code, message }) => PHRASES_REFUS[code] ?? String(message ?? 'Refus du logiciel de chantier.'),
  };
}
