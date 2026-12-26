// Module Échéances (E2) : le SEUL fichier du module qui appelle les Personnes (« + Salarié »). Liste fermée d’actions ; le nom va dans les Personnes, le poste reste dans le module.
import { appelerCrmsql } from '../../os/crmsql-appel.js';

export const ACTIONS_REPERTOIRE = Object.freeze(['choix_avec_qui', 'creer_personne']);
export const TYPE_SALARIE = 'salarie';

async function appeler(demande) {
  if (!ACTIONS_REPERTOIRE.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  try { return await appelerCrmsql(demande); } catch (e) {
    // La fonction appelable colle le code du refus au message (« … [409] ») : jamais montré à l'écran.
    if (typeof e?.message === 'string') e.message = e.message.replace(/\s*\[\d{3}\]\s*$/, '');
    throw e;
  }
}

/** Crée la personne avec le type « Salarié ». Rend son identifiant. Le refus « même nom » remonte tel quel (`details.code` = doublon_nom). */
export async function creerSalarieAuRepertoire(nom, { confirmerDoublon = false } = {}) {
  const liste = await appeler({ action: 'choix_avec_qui', etiquette_code: TYPE_SALARIE, limite: 1 });
  const type = (liste?.etiquettes ?? []).find((e) => e.code === TYPE_SALARIE);
  if (!type) throw new Error('Le type « Salarié » n’existe pas dans les Personnes.');
  return (await appeler({ action: 'creer_personne', nom, etiquettes: [type.id], ...(confirmerDoublon ? { confirmer_doublon: true } : {}) })).id;
}
export const estDoublon = (e) => e?.details?.code === 'doublon_nom';
