-- RETOUR ARRIÈRE de 073 (pas une migration). Compte propriétaire, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1), avec l'accord du propriétaire et
-- une sauvegarde avant. Prouvé par le test 73.
--   1. chaque code écarté revient : l'ancien article reprend sa référence, les lignes de ce code reviennent chez lui (y compris celles arrivées depuis) ;
--   2. la règle redevient celle d'avant : toute référence compte.
-- Rien n'est effacé : les colonnes, le journal et les articles créés entre-temps (vides) restent. Une ligne dont l'article a reçu une décision depuis
-- l'installation reste où elle est (comptée au journal, « lignes_laissees »). Rejouer 073 remet la règle, sans ré-écarter les codes revenus.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); r record;
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    for r in select a.fournisseur_id, a.code_fourre_tout as code from public.articles_fournisseur a where a.espace_id = v_e and a.code_fourre_tout is not null
              order by a.fournisseur_id, a.code_fourre_tout loop
      perform public.declarer_vraie_reference(r.fournisseur_id, r.code, 'migration');
    end loop;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

create or replace function public.reference_utile(p_four uuid, p_ref text, p_designation_normalisee text) returns text
language sql stable parallel safe
set search_path = public, pg_temp as $$ select public.normaliser_reference(p_ref) $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
