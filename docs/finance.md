# Gestion commerciale et financière

## Données et règles de calcul

Les ventes réutilisent `Purchase`, ses snapshots commerciaux, les paiements `Payment`/`PaymentEvent`, le droit `AccessPass` et `AuditLog`. Aucun deuxième système de commande ou de paiement n'est créé. Les conditions commerciales d'une commande ne sont jamais relues depuis le forfait courant.

Les rapports financiers comptent uniquement les paiements `CONFIRMED`, non simulés et libellés `XOF`, à partir de `confirmedAt`. Les remboursements ne diminuent les totaux qu'après passage à `SUCCEEDED`, avec `completedAt` et une preuve externe enregistrée. Le montant « après remboursements » est un encaissement net de remboursements, pas un bénéfice net. Les chiffres monétaires restent des entiers.

Les données simulées sont exclues des revenus. Le dépôt ne possède pas encore de classification persistée distincte `SANDBOX`/`PRODUCTION`; les lignes CinetPay non simulées sont donc identifiées comme fournisseur non simulé, pas comme preuve d'un encaissement de production.

## Routes administrateur

Toutes les routes ci-dessous nécessitent un access token et les rôles `ADMIN` ou `SUPER_ADMIN`, sauf approbation/rejet, passage en traitement et enregistrement d'une preuve de remboursement, réservés à `SUPER_ADMIN`.

| Route | Usage |
| --- | --- |
| `GET /api/admin/sales` | Ventes paginées; recherche, dates, client, forfait, statut et tri |
| `GET /api/admin/sales/:id` | Snapshot, paiements/événements et état du droit associé |
| `GET /api/admin/payments` | Tentatives paginées; références, statut, moyen, fournisseur, dates et montant |
| `GET /api/admin/payments/:id` | Détail et événements fournisseur; données de contact masquées |
| `GET /api/admin/finance/revenue` | Revenus jour/semaine/mois/historique/période, remboursements, opérateurs, forfaits et comparaison |
| `GET /api/admin/refunds` / `POST /api/admin/refunds` | Consulter ou demander un remboursement partiel/total |
| `POST /api/admin/refunds/:id/review` | Commencer l'examen par un administrateur distinct du demandeur |
| `POST /api/admin/refunds/:id/approve` / `reject` | Décision `SUPER_ADMIN`, séparée du demandeur |
| `POST /api/admin/refunds/:id/processing` | Marquer qu'une action externe est en cours; aucun appel fournisseur |
| `POST /api/admin/refunds/:id/record-completion` | Enregistrer une référence fournisseur et une preuve de remboursement vérifiée |
| `POST /api/admin/refunds/:id/record-failure` | Enregistrer un échec externe vérifié |
| `GET /api/admin/finance/anomalies` | Détecter et consulter les anomalies |
| `POST /api/admin/finance/anomalies/:id/resolve` | Suivi, résolution ou exclusion motivée, avec audit |
| `GET /api/admin/reports/{sales,payments,anomalies}.csv` | Exports filtrables limités à 5 000 lignes |
| `GET /api/admin/finance/revenue.csv` | Export des revenus agrégés |
| `GET /api/admin/payments/:id/receipt.pdf` | Reçu admin d'un paiement confirmé |
| `GET /api/customer/me/payments/:id/receipt.pdf` | Reçu accessible uniquement au propriétaire authentifié |

Les exports CSV échappent les cellules susceptibles d'être interprétées comme une formule de tableur et ne contiennent que des numéros masqués. Les routes de reçu refusent tout paiement non confirmé; les reçus de simulation portent une mention explicite de test sans valeur de paiement. Les reçus sont rendus à la demande à partir des données immuables de la transaction; aucune pièce fiscale ou référence légale n'est inventée.

## Remboursements manuels

Le backend ne possède pas d'opération de remboursement fournisseur vérifiée pour la Côte d'Ivoire. Une demande n'est donc jamais présentée comme remboursée et aucune opération financière externe n'est envoyée. La création réserve le montant dans une transaction qui verrouille le paiement et refuse toute somme dépassant le montant confirmé restant. Les états réservés (`REQUESTED`, `UNDER_REVIEW`, `APPROVED`, `PROCESSING`, `SUCCEEDED`) empêchent les demandes concurrentes de dépasser l'encaissement.

Un autre `SUPER_ADMIN` doit approuver ou rejeter la demande. Le passage à `SUCCEEDED` exige ensuite une référence de remboursement fournisseur, une référence de preuve et une note; l'application conserve l'audit et signale une revue manuelle de l'accès associé sans révoquer automatiquement le droit ni effacer les sessions.

## Anomalies

La consultation actualise les détections idempotentes pour les doubles paiements confirmés, commandes payées sans accès, références fournisseur dupliquées, différences de montant/devise, paiements fournisseurs en attente depuis 30 minutes et événements reçus non traités depuis cinq minutes. Les anomalies sont persistées par empreinte unique; toute clôture exige une justification auditée.

La détection est déclenchée par la consultation/export, pas par un worker périodique. Les contraintes existantes (`Payment.externalReference` et `AccessPass.purchaseId` uniques, clés étrangères) empêchent certaines anomalies au lieu de les rendre détectables après coup.

## Migration et validations

La migration `20261211192000_finance_management` ajoute `Refund`, `FinancialAnomaly`, leurs statuts, références et index. Elle doit être déployée selon la procédure normale après revue; ne pas la lancer sur une base partagée ou de production sans sauvegarde et validation opérateur.

Les revenus n'ont pas encore de distinction persistée entre sandbox fournisseur et production. Les rapports PDF complets (ventes, transactions, revenus et anomalies), les envois email, l'import de relevés fournisseur, le rapprochement externe automatisé et les reçus/avoirs de remboursement restent à construire. Les seuls PDF disponibles sont les reçus de paiements confirmés.
