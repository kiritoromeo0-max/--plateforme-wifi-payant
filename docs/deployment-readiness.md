# Préparation du déploiement — état au 11 décembre 2026

## Décision

**NO-GO pour une mise en production publique ou un lancement commercial. Aucun service Cloud, domaine, paiement ou équipement réseau n'a été provisionné ou modifié.**

La décision est fondée sur le dépôt et les validations connues, pas sur une configuration de production. L'application bloque volontairement le démarrage avec `NODE_ENV=production`, écoute sur `127.0.0.1` et exige `SIMULATION_MODE=true`. La CI valide les tests contre un PostgreSQL jetable; elle ne valide pas un déploiement.

## Inventaire réellement présent

| Composant | État observé |
| --- | --- |
| API, web, authentification, plans, administration et schéma PostgreSQL | Code présent; tests automatisés disponibles |
| PostgreSQL | Compose local pour développement et tests uniquement |
| Paiement | UI mock; adaptateur CinetPay serveur non validé avec un compte sandbox |
| Réseau | Fournisseur mock; aucune autorisation Internet réelle |
| MikroTik, FreeRADIUS, WireGuard | Absents |
| Images applicatives, reverse proxy, configuration TLS | Absents |
| Sauvegardes externalisées, restauration testée, supervision et alertes | Absentes |
| DNS, domaine, compte Cloud et clés de déploiement | Non fournis/non configurés |

Références : [README](../README.md), [main.ts](../apps/api/src/main.ts), [docker-compose.yml](../infrastructure/docker/docker-compose.yml), [CI](../.github/workflows/ci.yml).

## Architecture cible proposée

Ne pas ajouter plusieurs VPS tant que des mesures ne le justifient pas. Après implémentation et validation des intégrations, l'architecture minimale à instruire est :

1. **Staging privé** : un seul hôte Linux pour reverse proxy, interface statique, API et PostgreSQL privé, avec données synthétiques uniquement. Cette forme n'est pas déployable aujourd'hui : le point d'entrée de production de l'API est bloqué et aucune image applicative n'existe.
2. **Pilote commercial** : API/web exposés uniquement via HTTPS; PostgreSQL non exposé; sauvegarde PostgreSQL chiffrée hors hôte et restauration testée. Décider entre PostgreSQL privé sur le même hôte et base managée après les tests de charge, les exigences de disponibilité et le budget.
3. **Réseau** : ajouter seulement après choix/validation du matériel un chemin privé VPN vers le site. RADIUS, WireGuard et l'administration RouterOS ne doivent pas être accessibles depuis Internet. Aucun service correspondant n'est présent aujourd'hui.
4. **Paiements** : activer un fournisseur par environnement après validation de son sandbox, des montants/devise/références, de l'idempotence, des webhooks et des conditions marchandes.

Le VPS 2 vCPU / 4 Go est une hypothèse de staging, pas une capacité de production démontrée. Aucun test de charge ne permet de dimensionner la base, les workers ou le réseau.

## Comparaison de prix publiée par les fournisseurs

Instantané consulté le 11 décembre 2026. Les prix de fournisseur ne sont pas un devis et ne comprennent pas nécessairement taxes locales, domaine, stockage de sauvegarde séparé, supervision, base managée ou frais Mobile Money.

| Fournisseur/offre | Configuration publiée pertinente | Prix affiché | En XOF au taux BCEAO du 11/12/2026 | Notes |
| --- | --- | ---: | ---: | --- |
| OVHcloud VPS-1 | 2 vCores, 4 Go RAM, 40 Go NVMe, IPv4 dédiée, trafic illimité, sauvegarde hebdomadaire | 3,81 EUR HT / 4,57 EUR TTC par mois | env. 2 499 HT / 2 998 TTC | Prix du site français; disponibilité de la région à confirmer pour le compte |
| Hetzner CX23 | 2 vCPU, 4 Go RAM, 40 Go NVMe, 20 To de trafic inclus | 5,99 EUR HT par mois | env. 3 929 HT | La page indique actuellement l'offre comme indisponible; sauvegarde et région doivent être confirmées avant choix |
| Scaleway | Offre équivalente à confirmer | Non chiffrée | — | La page tarifaire officielle n'a pas pu être lue lors de cette vérification; ne pas estimer un tarif sans devis/calculateur |

**Option provisoire à étudier pour staging uniquement : OVHcloud VPS-1**, pour sa configuration correspondant à l'hypothèse 2/4 Go, son IPv4 et sa sauvegarde hebdomadaire annoncés. Ce n'est pas un choix d'achat ni une recommandation de production. Une sauvegarde hebdomadaire hébergée dans le même centre de données ne satisfait pas, à elle seule, une cible RPO de 24 h avec copie externalisée.

Conversion : BCEAO affiche **1 EUR = 655,957 XOF** le 11 décembre 2026. Le prix réellement facturé dépend de l'adresse de facturation, des taxes, de la disponibilité et des options au moment de la commande.

Sources tarifaires officielles :

- [OVHcloud VPS France](https://www.ovhcloud.com/fr/vps/)
- [Hetzner Cloud Cost-Optimized](https://www.hetzner.com/cloud/cost-optimized/)
- [Scaleway pricing](https://www.scaleway.com/en/pricing/)
- [BCEAO — cours des devises](https://www.bceao.int/fr)

Latence vers Abidjan non mesurée; aucun fournisseur ne peut être retenu sur ce critère sans test depuis le site d'exploitation. Vérifier la localisation réelle, l'IPv4 fixe, le support, les limites de trafic et les modalités de restauration avant tout achat.

## Option demandée : Vercel

Vercel sait construire un frontend Vite statique, mais le dépôt n'a pas de configuration de déploiement Vercel ni de réécriture SPA. Surtout, le frontend utilise `/api` sur la même origine par défaut; il n'existe pas d'API publique de production à cibler. L'API NestJS bloque `NODE_ENV=production` et n'est pas adaptée aux Vercel Functions dans ce dépôt. Vercel ne fournit donc pas, à lui seul, le backend et PostgreSQL manquants.

La documentation Vercel précise qu'un premier déploiement est toujours un déploiement de production; `vercel deploy --temporary` et Vercel Drop publient également une URL de production. Une mise en ligne statique maintenant serait incomplète et pourrait être prise pour le service réel : elle n'est pas exécutée.

Tarif officiel consulté le 11 décembre 2026 : Hobby est affiché à 0 USD/mois, mais les conditions Vercel réservent ce plan à un usage personnel ou non commercial. Pro est affiché à 20 USD/mois par siège développeur. Au cours vendeur BCEAO du jour (611,250 XOF/USD), cela représente environ **12 225 XOF/mois par siège**, hors taxes, frais de change et consommation supplémentaire. Aucun compte Vercel Pro ni autorisation de dépense n'a été fourni.

Sources :

- [Vercel pricing](https://vercel.com/pricing)
- [Vercel Terms of Service — Hobby plan](https://vercel.com/legal/terms)
- [Vite on Vercel — SPA rewrites](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel environments — first deployment behavior](https://vercel.com/docs/deployments/environments)
- [Vercel temporary deployments](https://vercel.com/docs/deployments/deploy-without-logging-in)

## Domaine, TLS et secrets

Aucun domaine n'est fourni. Les noms `wifi.exemple.com`, `api.exemple.com` et `admin.exemple.com` restent des exemples, sans DNS ni certificat créés. Ne pas activer HSTS avant validation HTTPS de tous les sous-domaines et chemins concernés.

Ne pas placer de secret dans GitHub en clair, une image Docker, une URL ou un rapport. Après sélection d'un hébergeur, utiliser ses secrets d'environnement ou un coffre dédié; fournir les clés sandbox séparément des clés live. Ne pas transmettre de mot de passe, clé privée SSH ou secret marchand dans cette conversation.

## PostgreSQL, sauvegardes et reprise

- Le Compose actuel ne constitue pas une configuration de production.
- La cible initiale proposée est une sauvegarde PostgreSQL quotidienne chiffrée et copiée hors de l'hôte; conserver une rétention documentée et limiter les identités qui peuvent la lire.
- Les objectifs RPO <= 24 h et RTO <= 4 h restent des cibles non démontrées.
- Aucun script de sauvegarde/restauration ni test de restauration n'est présent. Ne déclarer les sauvegardes fiables qu'après une restauration complète dans un environnement isolé et vérification des historiques financiers et d'accès.
- Aucune migration n'a été appliquée à une base de production. Les migrations de test CI ont utilisé un service PostgreSQL éphémère.

## Paiements, réseau et conformité : prérequis GO

1. **Paiement** : ouvrir les comptes marchands appropriés; obtenir les spécifications et sandbox; valider chaque opérateur séparément. Le SDK CinetPay présent renvoie le statut et les références, mais n'expose ni le montant ni la devise dans son résultat `getStatus`. L'adaptateur représente donc ces valeurs absentes par `null`, au lieu de supposer `XOF`. Le service exige maintenant que le statut serveur fournisse et fasse correspondre le montant, la devise, la référence marchand et l'identifiant de transaction avant confirmation; toute valeur absente ou divergente laisse le paiement `UNKNOWN` et est auditée. Un succès retourné à l'initialisation seule n'est pas accepté comme paiement confirmé. **Le SDK actuel ne fournit toutefois pas les métadonnées nécessaires : CinetPay live reste bloqué tant qu'une source serveur autoritative compatible n'est pas intégrée puis validée en sandbox.** Voir [l'adaptateur](../apps/api/src/payments/cinetpay-payment-provider.ts) et [le service](../apps/api/src/payments/payments.service.ts). Aucun paiement réel n'a été tenté.
2. **Fournisseur Internet** : obtenir de MTN une confirmation écrite que l'offre souscrite autorise la revente/redistribution commerciale, ou souscrire le service professionnel adapté.
3. **ARTCI** : demander une réponse écrite sur le régime applicable à l'activité projetée et les démarches éventuelles d'autorisation/déclaration. Le site officiel présente l'ARTCI comme régulateur des communications électroniques et autorité de protection des données; cela ne suffit pas à déterminer le statut juridique de ce service particulier.
4. **Données personnelles** : faire confirmer auprès de l'ARTCI et d'un conseil local les formalités applicables aux téléphones, OTP, journaux de connexion, paiements, durées de conservation et transferts hors de Côte d'Ivoire.
5. **Matériel réseau** : identifier le modèle et la version du MikroTik, préparer une sauvegarde vérifiée et tester dans un laboratoire isolé. Pas de modification de la box Huawei/MTN ni du réseau principal.
6. **Exploitation** : créer les images de production et le proxy seulement après ajout d'un démarrage production pris en charge, configuration validée au démarrage, intégrations réelles testées, observabilité et procédure de rollback.

Source institutionnelle : [ARTCI](https://artci.ci/). Cette note n'est pas un avis juridique; aucune autorisation commerciale n'est attestée ici.

## Checklist GO / NO-GO

| Contrôle | Statut |
| --- | --- |
| Vérifications locales (42 tests API, typecheck, lint); CI antérieure (32 tests web, audit et builds) | GO pour les éléments vérifiés |
| API démarre avec profil production pris en charge | **NO-GO** — le code le refuse explicitement |
| Domaine, DNS et HTTPS vérifiés | **NO-GO** — aucun domaine fourni |
| Compte d'hébergement et budget approuvés | **NO-GO** — aucun compte/accord d'achat |
| Paiements sandbox et comptes marchands validés | **NO-GO** |
| RouterOS, RADIUS, WireGuard et coupure réelle testés | **NO-GO** — intégrations absentes |
| Sauvegarde externe et restauration testée | **NO-GO** |
| Charge, alertes et reprise après panne vérifiées | **NO-GO** |
| Contrat MTN et exigences ARTCI/données personnelles confirmés | **NO-GO** |

## Informations nécessaires pour poursuivre

- Choix staging privé ou simple poursuite des tests locaux; la production publique reste bloquée.
- Fournisseur préféré, région souhaitée et plafond mensuel autorisé (aucune souscription sans consentement explicite).
- Nom de domaine déjà détenu ou à choisir, sans partager les identifiants du registrar.
- Modèle/version RouterOS et disponibilité d'un environnement de laboratoire.
- Fournisseur de paiement visé et disponibilité d'un compte sandbox; ne pas envoyer de secrets.

**Aucun déploiement n'a été effectué et aucune dépense n'a été engagée.**
