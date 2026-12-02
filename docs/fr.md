# DD-WRT

Suivez votre routeur ou point d'accès [DD-WRT](https://dd-wrt.com) depuis
Gladys, sur votre réseau local : qui est à la maison (les téléphones connectés
au Wi-Fi), le signal Wi-Fi et l'adresse IP de chaque appareil suivi, l'état et
les débits du lien internet, le temps de fonctionnement et la charge du
routeur. Pas de cloud, pas de compte.

L'intégration lit les pages d'état de l'interface web de DD-WRT
(`Status_Lan.live.asp`, `Status_Wireless.live.asp`,
`Status_Internet.live.asp`), celles que votre navigateur rafraîchit dans
**Statut**, avec l'identifiant du routeur. Elle **ne modifie jamais rien** sur
le routeur.

> **Développée sans le matériel : vos retours sont les bienvenus.**
> L'intégration est construite et testée avec des pages écrites comme le
> serveur web de DD-WRT les écrit (lu dans son code source), pas avec un vrai
> routeur. Dites-nous ce qui marche et ce qui ne marche pas dans les
> [issues](https://github.com/guim31/gladys-ddwrt/issues).

Ce projet n'est pas affilié au projet DD-WRT. DD-WRT est une marque de son
propriétaire.

## Ce qu'il faut

- Gladys Assistant **5.1.0** ou plus récent.
- Un routeur ou point d'accès sous **DD-WRT** (une version des dix dernières
  années), joignable depuis Gladys.
- L'identifiant de son interface web (`root` par défaut, avec le mot de passe
  choisi au premier démarrage).

## Mise en place

### La configuration

Dans Gladys, **Intégrations → DD-WRT → Configuration** :

- **Adresse du routeur** : l'adresse IP ou le nom du routeur, ex.
  `192.168.1.1`, avec `:port` si son interface web n'utilise pas le port par
  défaut. Une adresse copiée du navigateur (`https://192.168.1.1/`) convient
  aussi.
- **Utiliser HTTPS** : chiffre le mot de passe sur votre réseau. Activez
  d'abord HTTPS sur le routeur, dans **Administration → Gestion → Accès web**.
- **Accepter un certificat auto-signé** : DD-WRT sert HTTPS avec un certificat
  créé sur le routeur. Ne cochez que pour votre propre routeur.
- **Nom d'utilisateur** et **Mot de passe** : l'identifiant de l'interface web.
- **Intervalle de rafraîchissement** : de 10 s à 1 min (30 s par défaut). Les
  débits sont des moyennes sur cet intervalle.
- **Interface WAN** : l'interface dont les compteurs donnent les débits WAN.
  Laissez vide : l'intégration la lit sur la page **Statut → Bande passante**,
  où le graphique s'appelle par exemple `WAN (eth1)`. Si les débits restent
  vides, saisissez le nom affiché (`eth1`, `vlan2`, `ppp0`…).
- **Délai de départ (minutes)** : un appareil qui n'est plus vu ne compte
  comme absent qu'après ce délai (5 min par défaut) : un téléphone en veille
  quitte le Wi-Fi quelques minutes.
- **Compter la table ARP comme présent** (désactivé par défaut) : voit les
  appareils filaires, mais Linux peut garder une entrée ARP longtemps après le
  départ. À réserver aux appareils toujours branchés (NAS, télé), pas aux
  téléphones.
- **Compter un bail DHCP comme présent** (désactivé par défaut) : un bail dure
  jusqu'à son expiration (un jour par défaut), bien après le départ.
- **Langue des noms** : la langue des noms d'appareils et de fonctionnalités,
  fixés quand un appareil est ajouté à Gladys (français par défaut).

Puis **Tester la connexion** : le rapport dit ce que le routeur montre
(clients Wi-Fi, entrées ARP, baux, WAN, débits). Un échec s'affiche en rouge
avec sa raison (adresse, mot de passe, certificat).

### Ajouter les appareils

L'onglet **Découverte** liste le routeur et les appareils qu'il voit (clients
Wi-Fi, baux DHCP, table ARP), nommés d'après leur nom d'hôte DHCP. Ajoutez le
routeur, et chaque appareil à suivre.

## Les appareils

### Le routeur

- **Temps de fonctionnement** (heures).
- **Charge système (1 min)** : la charge moyenne, en pourcentage d'un cœur.
- **Clients Wi-Fi** : les appareils associés à tous ses points d'accès.
- **Lien WAN** : 1 tant que le WAN a une adresse, 0 quand il l'a perdue (un
  routeur sans WAN, en point d'accès, n'a pas de fonctionnalité WAN).
- **Débit descendant WAN** et **Débit montant WAN** (Mbit/s) : quand
  l'interface WAN est connue.

### Les appareils suivis

- **Présence** : 1 tant que le routeur voit l'appareil sur son Wi-Fi (et, avec
  les options, dans sa table ARP ou ses baux), 0 une fois le délai de départ
  passé. Utilisable avec les fonctions de présence de Gladys et les scènes.
- **Adresse IP**.
- **Signal Wi-Fi (dBm)** : pour un appareil vu en Wi-Fi, de -120 (aucun) à 0.
  Envoyé quand il bouge de 3 dBm ou plus.

Quand le routeur ne peut pas être lu, personne n'est déclaré absent : la
présence reste telle quelle jusqu'à ce que le routeur réponde de nouveau.

## Tableau de bord

- **Routeur DD-WRT** : la charge, les débits WAN, les clients Wi-Fi, le lien
  WAN et le temps de fonctionnement. Le réglage **Masquer** retire les blocs
  inutiles.
- **Appareils présents** : les appareils suivis sous leur nom dans Gladys, les
  présents d'abord, puis les absents avec le temps écoulé depuis qu'ils ont été
  vus. Réglage : tous, ou les présents seulement.

## Scènes

### Déclencheurs

- **Appareil suivi arrivé** : un appareil suivi est de nouveau vu. Choisissez
  l'appareil, ou laissez vide pour n'importe lequel. Variables : nom, adresse
  MAC, adresse IP.
- **Appareil suivi parti** : un appareil suivi est absent (délai de départ
  passé). Même filtre d'appareil. Variables : nom, adresse MAC.
- **Appareil inconnu connecté** : une adresse MAC jamais vue s'est connectée au
  Wi-Fi ou a obtenu un bail DHCP. La première lecture apprend le réseau tel
  qu'il est, sans déclencher. Filtre : vu par Wi-Fi ou bail DHCP. Variables :
  adresse MAC, adresse IP, nom d'hôte, interface Wi-Fi.
- **Lien WAN coupé** : le WAN a perdu son adresse.
- **Lien WAN rétabli** : le WAN a de nouveau une adresse, avec la durée de la
  coupure en minutes.

### Idées de scènes

- Envoyer un message quand un appareil inconnu rejoint le Wi-Fi invité.
- Passer le chauffage en éco au départ du dernier téléphone, en confort à
  l'arrivée du premier.
- Signaler la durée d'une coupure internet une fois terminée.

## Fréquence de lecture du routeur

L'intégration lit trois pages d'état (quatre avec les débits WAN) à
l'intervalle choisi, comme le fait une page **Statut** ouverte dans le
navigateur toutes les quelques secondes. Gladys n'interroge jamais les
appareils.

## Dépannage

- **« nom d'utilisateur ou mot de passe refusé par le routeur »** : vérifiez
  l'identifiant de l'interface web. Après un refus, l'intégration attend
  5 minutes avant de réessayer (chaque essai est une connexion refusée dans le
  journal du routeur) ; **Tester la connexion** réessaie tout de suite.
- **« certificat refusé »** : cochez **Accepter un certificat auto-signé**, ou
  passez en HTTP.
- **« pas de page d'état DD-WRT à cette adresse »** : l'adresse désigne un
  autre appareil ou un autre firmware.
- **Pas de débits WAN** : saisissez l'**Interface WAN** affichée dans
  **Statut → Bande passante**.
- **Aucun client Wi-Fi listé** : décochez **Masquer les adresses MAC** si votre
  version l'a (Administration → Gestion) : une adresse masquée ne peut pas être
  suivie.

## Limites

- Lecture seule : ni redémarrage, ni Wi-Fi à couper, ni blocage.
- Un routeur par intégration. Plusieurs points d'accès DD-WRT : suivez le
  routeur principal (ses baux nomment tous les appareils), ou celui où se
  connectent les téléphones.
- La présence Wi-Fi suit l'adresse MAC de l'appareil : un téléphone qui
  utilise une adresse privée (aléatoire) par réseau garde la même sur votre
  Wi-Fi, mais une réinitialisation la change.
- Les pages d'état de DD-WRT ne sont pas une API officielle : leur format a
  changé selon les versions. L'intégration lit le format long des versions
  récentes et le format court des anciennes ; signalez-nous si le vôtre
  diffère.
- Tomato et les autres firmwares ne sont pas pris en charge.
- Si la page Wi-Fi d'un routeur qui en avait une ne répond plus, la présence
  attend (personne n'est déclaré absent) qu'elle réponde de nouveau.
