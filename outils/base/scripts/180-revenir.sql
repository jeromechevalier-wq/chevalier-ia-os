-- 180-revenir : RETOUR ARRIÈRE de la migration 180. Pas une migration ; joué par le test 180. Compte propriétaire, en une transaction. Rejouable.
-- Il remet l'interrupteur ÉTEINT, comme 145 le crée. Il ne touche aucune facture : une facture comptée le reste.
-- ATTENTION : l'écran n'a plus de bouton « Accepter ». Éteint, plus aucune facture ne peut compter dans cette base. À jouer SEULEMENT avec l'ancien code en ligne.
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
do $$ begin
  if to_regprocedure('public.sans_validation_actif()') is not null then
    execute 'create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select false $f$';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
