// L'autovacuum est éteint le temps d'un REJEU COMPLET des migrations en une transaction, puis rallumé.
// Pourquoi : le rejeu fait des « grant » (007) puis des « alter table » (009) sur les mêmes tables. Entre les deux, l'ANALYZE automatique de
// PostgreSQL 17 peut prendre le verrou d'une table puis attendre cette transaction pour écrire dans pg_class : « deadlock detected » au hasard
// (009, ligne 197, nuit du 27 au 28/12/2026). Il reste allumé pour tout le reste : les tests à gros volume comptent sur ses statistiques
// (137 dépasse sa limite de temps sans lui).
'use strict';

const fs = require('node:fs');

// Vrai pour un test qui joue « \i :toutes_migrations » et pour un fichier pilote (« begin; » puis « \i …/migrations/… »). Les tests qui
// rejouent quelques migrations isolées (« \ir ») ne sont pas concernés.
function rejoueTout(fichier) {
  const texte = fs.readFileSync(fichier, 'utf8');
  return /^\\i :toutes_migrations/m.test(texte) || (/^begin;/m.test(texte) && /^\\i [^\n]*[\\/]migrations[\\/]/m.test(texte));
}

// sqlSuper(requête) : joue une requête en superutilisateur sur la base jetable et rend sa sortie (lève si elle échoue).
function sansAutovacuum(sqlSuper, fichier, jouer) {
  if (!fichier || !rejoueTout(fichier)) return jouer();
  const regler = (ordre) => { sqlSuper(ordre); sqlSuper('select pg_reload_conf()'); };
  regler('alter system set autovacuum = off');
  try {
    // Le rechargement est pris en compte aussitôt après, et un ANALYZE déjà parti doit finir avant que la transaction commence.
    const fin = Date.now() + 120000;
    do {
      if (Date.now() > fin) throw new Error('Un autovacuum tourne encore après 2 minutes sur la base jetable.');
      sqlSuper('select pg_sleep(0.2)');
    } while (sqlSuper("select count(*) from pg_stat_activity where backend_type = 'autovacuum worker'").trim() !== '0');
    return jouer();
  } finally {
    regler('alter system reset autovacuum');
  }
}

module.exports = { rejoueTout, sansAutovacuum };
