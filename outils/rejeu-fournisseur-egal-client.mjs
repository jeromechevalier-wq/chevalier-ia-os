// Rejeu EN LECTURE SEULE (14/12/2026) : parmi des factures déjà lues, lesquelles sont une INVERSION (le « fournisseur » lu est le client, le « destinataire » lu est le vrai vendeur) ?
// Ce script n'écrit rien nulle part et ne se connecte à aucune base : il lit sur l'entrée standard un tableau JSON exporté par la requête de lecture ci-dessous, et dit pour chaque
// facture si c'est une inversion et ce que serait le fournisseur corrigé. Il n'est PAS lancé par la PR : la session principale le lance, avec l'accord de Jérôme.
//
// 1. Requête de lecture seule à passer sur la base de l'espace (SELECT uniquement ; remplacer :siren_espace par le SIREN de l'espace, lu dans ses réglages) :
//      select s.facture_id as id, s.fournisseur, i.fournisseur_siren, s.extraction
//      from public.factures_scans s
//      left join public.factures_identite i on i.id = s.facture_id
//      where s.rang = (select max(t.rang) from public.factures_scans t where t.facture_id = s.facture_id)
//        and jsonb_typeof(s.extraction) = 'object'
//        and (s.extraction #>> '{fournisseur,siren}' = :'siren_espace'
//             or left(coalesce(s.extraction #>> '{fournisseur,siret}', ''), 9) = :'siren_espace'
//             or coalesce(s.extraction #>> '{destinataire,siren}', '') <> :'siren_espace');
//    (SELECT seulement : elle ne modifie rien. Le statut de la facture n'est pas dans ce résultat : le script le laisse vide.)
// 2. Un fichier d'identité de l'espace (JSON, hors dépôt) : { "fiche": { "raison_sociale", "siren", ... }, "ancien": { "nom", "siren", "alias": [...] } }.
// 3. node outils/rejeu-fournisseur-egal-client.mjs identite.json < factures.json
//
// Une inversion trouvée n'est JAMAIS corrigée ici : la correction se fait ensuite avec le cadenas de la relecture à fond (aucun montant TTC modifié, valeur écrite à la main jamais écrasée).
import { readFileSync } from 'node:fs';
import { detecterInversion } from '../js/modules/achatsfactures/controles.js';
import { identiteDestinataire } from '../js/modules/achatscommun/identite-destinataire.js';

const [, , chemin] = process.argv;
if (!chemin) { console.error('Usage : node outils/rejeu-fournisseur-egal-client.mjs identite.json < factures.json'); process.exit(2); }
const { fiche, ancien } = JSON.parse(readFileSync(chemin, 'utf8'));
const identite = identiteDestinataire(fiche, ancien);
const factures = JSON.parse(readFileSync(0, 'utf8'));
let nb = 0;
for (const f of factures) {
  const inv = detecterInversion(f.extraction, identite);
  if (!inv) continue;
  nb++;
  console.log(JSON.stringify({ id: f.id, statut: f.statut, inversion: true, fournisseur_actuel: f.fournisseur ?? null, fournisseur_corrige: inv.destinataire.nom, siren_corrige: String(inv.destinataire.siret ?? inv.destinataire.siren ?? '').slice(0, 9) || null  }));
}
console.error(`${nb} inversion(s) sur ${factures.length} facture(s) lue(s). Rien n'a été écrit.`);
