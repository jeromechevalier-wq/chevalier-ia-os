-- 124 : INDEX de l'écran « Historique » (PR H2, 18/12/2026 : l'historique des Achats et la correction de l'historique de la Trésorerie). STRUCTURE SEULE : des index, rien d'autre.
-- PLAN : PAS ENCORE INSTALLÉE. Aucune table, aucune vue, aucune colonne, aucune fonction, aucun droit ; aucune ligne existante n'est lue ni réécrite. Rejouable (« if not exists »).
-- Le code marche SANS elle (la lecture est alors plus lente, jamais fausse) : pas d'ordre entre l'installation et la mise en ligne du code. Installation SEULE, par son fichier :
-- sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques, dans chaque espace qui a le module (Trésorerie : l'espace de la Trésorerie ; Achats : l'espace des Achats).
-- Numéro : 124 (120 à 123 sont réservés par le plan de fusion fournisseurs / clients ; aucun n'est encore sur `main`).
--
-- Ce que fait ce fichier : cinq index, un par journal que l'écran lit, pour que le filtre « une période en heure de Paris » (bornes `quand >= … and quand < …`, historique-commun.js
-- `bornesParis`) et le tri du plus récent au plus ancien passent par un index ordinaire :
--   1. tresorerie_historique_espace_ordre_idx   : tresorerie_historique (espace_id, ordre desc)         (la page se choisit par `ordre desc`) ;
--   2. tresorerie_historique_espace_quand_idx   : tresorerie_historique (espace_id, quand desc)          (le filtre par jour) ;
--   3. factures_decisions_espace_quand_idx      : factures_decisions (espace_id, decide_le desc)         (les décisions de la période) ;
--   4. factures_corrections_espace_quand_idx    : factures_corrections (espace_id, (coalesce(corrige_le, cree_le)) desc)   (MÊME expression que la lecture : sinon l'index ne sert pas) ;
--   5. affectations_achats_espace_quand_idx     : affectations_achats (espace_id, cree_le desc)          (les affectations de la période).
-- Les trois journaux des Achats sont en ajout seul : un index de plus ne change aucune règle. `espace_id` d'abord, comme tous les index de la base (la sécurité par ligne y filtre).
-- Retour arrière (aucune donnée n'est touchée) : `drop index if exists public.<nom>;` pour chacun des cinq noms ci-dessus.
-- Prouvée seulement par lecture du fichier (tests/historique-commun.test.js : noms, expressions, rien d'autre que des index) ; le plan réel (EXPLAIN sur ≥ 20 000 lignes par journal) est à relever par le testeur sur une vraie base.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.tresorerie_historique') is null or to_regclass('public.factures_decisions') is null
     or to_regclass('public.factures_corrections') is null or to_regclass('public.affectations_achats') is null then
    raise exception '124 demande 004, 082 et 100';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  create index if not exists tresorerie_historique_espace_ordre_idx on public.tresorerie_historique (espace_id, ordre desc);
  create index if not exists tresorerie_historique_espace_quand_idx on public.tresorerie_historique (espace_id, quand desc);
  create index if not exists factures_decisions_espace_quand_idx on public.factures_decisions (espace_id, decide_le desc);
  create index if not exists factures_corrections_espace_quand_idx on public.factures_corrections (espace_id, (coalesce(corrige_le, cree_le)) desc);
  create index if not exists affectations_achats_espace_quand_idx on public.affectations_achats (espace_id, cree_le desc);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
