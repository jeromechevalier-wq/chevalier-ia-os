-- 095 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- Base à 050 au moins (colonne espace_id sur les trois tables, liste espaces_connus()).
-- Remet la liste des unités d'AVANT 095 (celle de 009, sans « planche »). N'écrit ni ne retire aucune ligne.
-- REFUSE de tourner s'il existe, dans un espace, un article interne, un article du catalogue de vente ou une ligne de devis en « planche » : la remettre hors liste rendrait
-- ces lignes impossibles à modifier. Il faut d'abord changer leur unité à l'écran (ou garder 095).
-- Le contrôle et le remplacement de la fonction sont dans le MÊME bloc (relecture Fable de la PR 1150) : un refus ne laisse jamais la liste à moitié revenue, même joué
-- sans transaction ni ON_ERROR_STOP.
-- Pour tout remettre : migrations/095_unite_planche.sql (rejouable).
do $revenir$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n bigint := 0; v_x bigint;
begin
  perform set_config('lock_timeout', '5s', true);
  -- La sécurité par ligne est forcée, même pour le propriétaire : on compte espace par espace (comme 073-revenir.sql), en filtrant aussi sur l'espace.
  foreach v_e in array public.espaces_connus() || public.espace_modele() loop
    perform set_config('app.espace_id', v_e, true);
    select count(*) into v_x from public.articles_reference a where a.espace_id = v_e and public.normaliser_unite(a.unite_reference) = 'planche';
    v_n := v_n + v_x;
    select count(*) into v_x from public.articles_vente a where a.espace_id = v_e and a.unite = 'planche';
    v_n := v_n + v_x;
    select count(*) into v_x from public.devis_lignes l where l.espace_id = v_e and l.unite = 'planche';
    v_n := v_n + v_x;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
  if v_n > 0 then
    raise exception '095-revenir : refusé : % ligne(s) utilisent l''unité « planche » (articles internes, catalogue de vente ou devis). Change d''abord leur unité à l''écran, ou garde 095.', v_n;
  end if;

  execute $sql$
    create or replace function public.liste_unites() returns text[]
    language sql immutable parallel safe as $f$
      select array['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot',
                   'forfait', 'h', 'jour', 'ens', 'paquet', 'carton', 'plaque', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot',
                   'tube', 'paire', 'kit']::text[]
    $f$
  $sql$;
end $revenir$;
