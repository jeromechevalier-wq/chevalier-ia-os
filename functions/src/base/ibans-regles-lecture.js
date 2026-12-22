// Les IBAN que la BASE de l'espace connaît pour un fournisseur, pour les règles de lecture reconnues par « IBAN et phrase » (règle des fournisseurs, `reconnuParIbanEtPhrase` ;
// décision du propriétaire du 22/12/2026 pour un fournisseur dont le texte n'imprime aucun numéro d'entreprise). Aucun IBAN n'est écrit dans le dépôt : il est lu ici, à l'exécution.
// Un IBAN « connu » = celui des factures ACCEPTÉES de ce SIREN (la fiche du fournisseur montre les IBAN lus sur ses factures ; une personne a accepté ces factures), à condition de n'avoir
// JAMAIS été vu sur une facture d'un autre SIREN (sinon : doute, il ne compte pas). Lecture seule, dans sa propre transaction (une erreur ne fait jamais échouer une autre requête) ;
// une erreur, une base injoignable ou une vue absente : aucun IBAN, la règle n'est pas reconnue et la lecture reste celle d'avant.
// La requête n'est lancée que si le texte d'une facture porte la phrase d'une telle règle (moteur de lecture, `ibansSiBesoin`) : rien de plus pour les autres factures.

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
 * Un appel par jeu de SIREN au plus (gardé le temps de cet objet). Toute erreur : {} (aucun IBAN connu).
 */
export function avecIbansConnus(espace, { acces, config, robot }) {
  if (!espace || typeof acces?.dansTransaction !== 'function' || !config || !robot) return espace;
  const deja = new Map();
  const ibansFournisseurs = (sirens) => {
    const cle = [...new Set(sirens ?? [])].sort().join(',');
    if (!deja.has(cle)) deja.set(cle, acces.dansTransaction(config, robot, true, (cx) => ibansConnusDesSirens(cx, sirens)).catch(() => ({})));
    return deja.get(cle);
  };
  return { ...espace, ibansFournisseurs };
}
