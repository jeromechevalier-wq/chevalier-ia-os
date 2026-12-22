// Les IBAN que la BASE de l'espace connaît pour un fournisseur, pour les règles de lecture reconnues par « IBAN et phrase » (règle des fournisseurs, `reconnuParIbanEtPhrase` ;
// décision du propriétaire du 22/12/2026 pour un fournisseur dont le texte n'imprime aucun numéro d'entreprise). Aucun IBAN n'est écrit dans le dépôt : il est lu ici, à l'exécution.
// Un IBAN « connu » = celui des factures qui comptent de ce SIREN (statut interne acceptee ; la fiche du fournisseur montre les IBAN lus sur ses factures), à condition de n'avoir
// JAMAIS été vu sur une facture d'un autre SIREN (sinon : doute, il ne compte pas). Lecture seule, dans sa propre transaction (une erreur ne fait jamais échouer une autre requête),
// avec un délai court propre (DELAI_MS) : une erreur, une base injoignable ou trop lente rend null (« base indisponible ») ; la règle n'est alors pas reconnue, la lecture reste
// celle d'avant et le moteur le note dans ses avertissements, sans aucune valeur.
// La requête n'est lancée que si le texte d'une facture porte la phrase d'une telle règle (moteur de lecture, `ibansSiBesoin`) : rien de plus pour les autres factures.
// La requête est jouée telle quelle par le test de la base outils/base/tests/IB1_ibans_regles_lecture.sql (même texte, vérifié par tests/lecture-factures-mycoop.test.js).
// Elle lit la vue `factures` (mêmes statut, SIREN et IBAN que la fiche du fournisseur) : mesurée de 36 à 60 ms sur la base d'un espace réel le 22/12/2026, réseau compris (un simple « select 1 » : environ 22 ms).

export const DELAI_MS = 3000;

export const SQL_IBANS_REGLES = `select f.fournisseur_siren as siren, f.iban_normalise as iban
  from public.factures f
 where f.fournisseur_siren = any($1::text[]) and f.statut = 'acceptee' and f.iban_normalise is not null
   and not exists (select 1 from public.factures g where g.iban_normalise = f.iban_normalise and g.fournisseur_siren is not null and g.fournisseur_siren <> f.fournisseur_siren)
 group by f.fournisseur_siren, f.iban_normalise
 order by 1, 2
 limit 50`;

/** Les IBAN connus par SIREN : { <siren>: [IBAN…] }. `cx` : une connexion dans une transaction en lecture seule. Seuls les SIREN de 9 chiffres sont demandés. */
export async function ibansConnusDesSirens(cx, sirens) {
  const liste = [...new Set((Array.isArray(sirens) ? sirens : []).map((s) => String(s ?? '')).filter((s) => /^\d{9}$/.test(s)))];
  if (!liste.length) return {};
  // Le délai de cette transaction seulement (« true » : local à la transaction), pour qu'une base lente ne fasse jamais attendre la lecture.
  await cx.interroger("select set_config('statement_timeout', $1, true)", [String(DELAI_MS)]);
  const { rows } = await cx.interroger(SQL_IBANS_REGLES, [liste]);
  const sortie = {};
  for (const r of rows ?? []) {
    const s = String(r.siren ?? ''); const i = String(r.iban ?? '').replace(/\s/g, '').toUpperCase();
    if (liste.includes(s) && i) (sortie[s] ??= []).push(i);
  }
  return sortie;
}

/**
 * L'identité de l'espace telle que la lecture la reçoit, avec en plus `ibansFournisseurs(sirens)` : la fonction que le moteur appelle (seulement si besoin) pour connaître ces IBAN.
 * `espace` null (identité illisible) : null, rien ne change. `acces`, `config`, `robot` : la porte de la base de l'appelant (transaction en lecture seule, rôle du robot de lecture).
 * Un appel par jeu de SIREN au plus, gardé le temps de cet objet : l'appelant crée UN objet par courrier pour que ses lectures successives réutilisent la même réponse.
 * Rend { <siren>: [IBAN…] } (vide : aucun IBAN connu) ; toute erreur : null (base indisponible).
 */
export function avecIbansConnus(espace, { acces, config, robot }) {
  if (!espace || typeof acces?.dansTransaction !== 'function' || !config || !robot) return espace;
  const deja = new Map();
  const ibansFournisseurs = (sirens) => {
    const cle = [...new Set(sirens ?? [])].sort().join(',');
    if (!deja.has(cle)) deja.set(cle, acces.dansTransaction(config, robot, true, (cx) => ibansConnusDesSirens(cx, sirens)).catch(() => null));
    return deja.get(cle);
  };
  return { ...espace, ibansFournisseurs };
}
