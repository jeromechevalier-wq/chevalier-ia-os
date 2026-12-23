-- 167-rattrapage : fait suivre le chantier des factures dont la réponse « Toute la facture » a été posée AVANT 167. MODIFIE DES DONNÉES EXISTANTES (factures_identite.chantier_id, et le
-- journal du socle) : seulement avec l'accord ÉCRIT du propriétaire, après une sauvegarde, avec les nombres de scripts/167-comptage.sql sous les yeux.
-- Compte propriétaire des tables, ESPACE PAR ESPACE (psql -X -v ON_ERROR_STOP=1 -v espace=<espace>, sans -1). Sans autre option : l'ESSAI (annulé). Avec « -v ecrire=oui » : l'écriture.
-- Rejouable : un second passage rend 0. Les factures rejetées sont laissées (figées).
\if :{?espace}
\else
do $$ begin raise exception '167-rattrapage : donne l''espace (-v espace=<espace>)'; end $$;
\endif
\if :{?ecrire}
\else
\set ecrire non
\endif
select :'ecrire' = 'oui' as ecrire_oui \gset
begin;
set local lock_timeout = '5s';
select set_config('app.espace_id', :'espace', true) as espace, set_config('app.utilisateur', 'migration', true) as qui;
with a_suivre as (
  select i.id, case when r.reponse = 'chantier' then r.chantier_id end as chantier_id
  from public.factures_identite i
  join lateral (select a.origine, a.reponse, a.chantier_id from public.affectations_achats a
                 where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'facture' order by a.ordre desc limit 1) r on r.origine = 'personne'
   where i.espace_id = :'espace' and public.statut_de_facture(i.id) <> 'refusee'
     and i.chantier_id is distinct from (case when r.reponse = 'chantier' then r.chantier_id end)
), ecrites as (
  update public.factures_identite i set chantier_id = s.chantier_id from a_suivre s where i.id = s.id and i.espace_id = :'espace' returning i.id
)
select count(*) as factures_qui_suivent from ecrites;
\if :ecrire_oui
commit;
\else
rollback;
\endif
