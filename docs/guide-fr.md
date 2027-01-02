# Room Light Guard — Guide de configuration

[English guide](../README.md) · [Réglages](#réglages) · [Exemple](#exemple-avec-deux-pièces) · [Automatisations](#automatisations-dans-maison) · [Raccourci](#le-rôle-du-raccourci) · [Dépannage](#vérifications-et-dépannage)

Room Light Guard détermine **quand Maison peut éteindre les lumières**. Une automatisation transmet la présence au plugin. Une autre éteint les lampes sur autorisation du plugin. Les capteurs et les lampes restent associés à Maison. Tu peux conserver tes règles d’allumage.

Pour commencer, configure une pièce avec les valeurs par défaut et crée les trois automatisations de base. Si elles existent déjà, vérifie leurs conditions avant d’ajouter les options.

## Installation

- Prévois un concentrateur Apple configuré pour le domicile (HomePod ou Apple TV), les droits de modification des automatisations, un capteur qui signale la présence **et** l’absence dans chaque pièce et des lampes pilotables dans Maison. [Configurer un concentrateur](https://support.apple.com/fr-fr/102557)
- Vérifie les versions compatibles de Node.js et Homebridge dans la rubrique `engines` du [manifeste](../package.json). Active HomeKit en mode pont (HAP) dans Homebridge.
- Dans Homebridge UI, installe la bêta de `homebridge-room-light-guard`, ou exécute `npm install -g homebridge-room-light-guard@beta` sur l’hôte Homebridge. Redémarre Homebridge et associe le pont concerné au même domicile que les capteurs et les lampes. Si le plugin utilise un pont enfant, associe aussi ce pont.
- Ouvre les paramètres de **Room Light Guard**, renseigne les pièces, enregistre et redémarre Homebridge. Affecte chaque accessoire à sa pièce dans Maison. Le nom seul ne crée aucune association ni automatisation.

## Réglages

Les libellés de Homebridge restent en anglais. La colonne JSON permet de retrouver chaque réglage dans `config.json`. Si tu utilises le formulaire, tu n’as pas besoin de modifier ce fichier.

### Pour tout le domicile

En configuration manuelle, ajoute un seul bloc avec `"platform": "RoomLightGuard"` dans le tableau `platforms`. Conserve le bloc `_bridge` si Homebridge gère un pont enfant.

| Homebridge UI             | Clé JSON          | Par défaut         | Utilisation                                                                                                                                                   |
| ------------------------- | ----------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform name             | `name`            | `Room Light Guard` | Nom de la plateforme dans Homebridge. Chaque pièce a son propre nom.                                                                                          |
| Detailed logs             | `debug`           | `false`            | Affiche dans les journaux la présence, l’état de l’éclairage et l’autorisation quand une pièce change d’état. Utile pendant les essais.                       |
| Show the Away Mode switch | `awayModeEnabled` | `false`            | Ajoute l’interrupteur **Away Mode** à l’accessoire global. Cocher la case rend l’interrupteur disponible. Les deux règles de départ et de retour le pilotent. |
| Rooms                     | `rooms`           | `[]`               | Une entrée par pièce. Au redémarrage, une liste vide ou absente supprime tous les accessoires du plugin.                                                      |

### Pour chaque pièce

Saisis directement les durées en **secondes entières**, de 0 à 2 147 483. La dérogation manuelle exige au moins une seconde. En JSON, écris les nombres et les booléens sans guillemets. Un champ inconnu, un identifiant en double ou une valeur invalide suspend la coordination de toutes les pièces. Le journal de Homebridge indique le champ à corriger.

| Homebridge UI                         | Clé JSON                       | Par défaut    | Utilisation                                                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room ID (lowercase, e.g. cuisine)     | `id`                           | Obligatoire   | Identifiant unique de 1 à 64 caractères. Lettres minuscules de a à z et chiffres. Tiret et soulignement admis après le premier caractère. Garde cet identifiant en cas de renommage pour préserver les automatisations.                            |
| Accessory display name                | `name`                         | Obligatoire   | Nom non vide, par exemple `Cuisine`. Il précède le nom de chaque service, comme **Cuisine Occupancy Input**.                                                                                                                                       |
| Coordination strategy                 | `strategy`                     | `independent` | **Local vacancy and delay** utilise l’absence locale et le délai. **Also require presence in a related room** (`related-presence`) exige en plus une présence dans au moins une pièce liée.                                                        |
| Related room IDs                      | `relatedRoomIds`               | `[]`          | Laisse vide en mode indépendant. Sinon, saisis au moins un identifiant existant, un par ligne, sans doublon et sans la pièce elle-même. La liaison peut être à sens unique.                                                                        |
| Related presence window (seconds)     | `relatedPresenceWindowSeconds` | `0`           | Temps accordé pour constater une présence dans une pièce liée à partir du premier signal d’absence. Zéro laisse toute la durée de l’absence.                                                                                                       |
| Absence debounce (seconds)            | `debounceSeconds`              | `2`           | Durée pendant laquelle l’absence doit rester continue pour être confirmée. Zéro la confirme immédiatement. Un retour annule l’extinction en attente.                                                                                               |
| Absence delay (seconds)               | `absenceDelaySeconds`          | `120`         | Délai après confirmation de l’absence. Zéro supprime cette attente. Par défaut, l’autorisation arrive au plus tôt après 2 + 120 = 122 secondes.                                                                                                    |
| Use a different delay at night        | `nightDelayEnabled`            | `false`       | Active le délai nocturne pendant la plage choisie. Sinon le délai habituel s’applique toute la journée.                                                                                                                                            |
| Night starts at                       | `nightStart`                   | `22:00`       | Début inclus, au format 24 heures `HH:mm`, dans le fuseau horaire de la machine Homebridge.                                                                                                                                                        |
| Night ends at                         | `nightEnd`                     | `07:00`       | Fin exclue, au même format. La plage peut franchir minuit. Les deux horaires doivent être différents si l’option est active.                                                                                                                       |
| Night absence delay (seconds)         | `nightAbsenceDelaySeconds`     | `120`         | Remplace le délai habituel la nuit. Le temps de confirmation de l’absence s’ajoute toujours.                                                                                                                                                       |
| Priority                              | `priority`                     | `0`           | Entier de −2 147 483 648 à 2 147 483 647. Si plusieurs autorisations arrivent ensemble, le plugin publie en premier la priorité la plus élevée, puis départage par identifiant. Le concentrateur décide de l’ordre des actions.                    |
| Show the Manual Override switch       | `manualOverrideEnabled`        | `true`        | Ajoute un interrupteur pour suspendre temporairement l’extinction dans cette pièce. Nécessaire pour protéger les rallumages.                                                                                                                       |
| Manual override duration (seconds)    | `manualOverrideSeconds`        | `900`         | Durée de la dérogation, soit 15 minutes par défaut. Un nouvel ON conserve l’échéance. Passe sur OFF pour libérer la pièce, puis sur ON pour repartir sur une durée complète.                                                                       |
| Maximum occupancy input age (seconds) | `maxInputAgeSeconds`           | `0`           | Garde zéro si le capteur signale seulement les changements. Si la source renvoie périodiquement son état, choisis une valeur strictement supérieure à la confirmation plus le plus long délai activé. À expiration, le plugin bloque l’extinction. |
| Show the Lighting Feedback switch     | `lightingFeedbackEnabled`      | `false`       | Ajoute une entrée qui reçoit l’état allumé ou éteint de l’éclairage. Elle sert au diagnostic par défaut.                                                                                                                                           |
| Protect lights switched back on       | `protectRelighting`            | `false`       | Nécessite **Lighting Feedback** et **Manual Override**. Un passage de OFF à ON pendant l’absence déclenche la dérogation manuelle.                                                                                                                 |

## Exemple avec deux pièces

Ce bloc illustre une installation neuve. Pour une installation existante, reporte uniquement les options souhaitées et conserve tes identifiants. Ici, la cuisine utilise l’identifiant `living-room` pour faire référence au salon. Les deux pièces doivent transmettre leur présence au plugin.

```json
{
  "platform": "RoomLightGuard",
  "name": "Room Light Guard",
  "debug": false,
  "awayModeEnabled": true,
  "rooms": [
    { "id": "living-room", "name": "Salon" },
    {
      "id": "kitchen",
      "name": "Cuisine",
      "strategy": "related-presence",
      "relatedRoomIds": ["living-room"],
      "relatedPresenceWindowSeconds": 30,
      "absenceDelaySeconds": 90,
      "debounceSeconds": 2,
      "nightDelayEnabled": true,
      "nightStart": "22:00",
      "nightEnd": "07:00",
      "nightAbsenceDelaySeconds": 30,
      "priority": 10,
      "manualOverrideEnabled": true,
      "manualOverrideSeconds": 900,
      "maxInputAgeSeconds": 0,
      "lightingFeedbackEnabled": true,
      "protectRelighting": true
    }
  ]
}
```

Un [autre exemple à quatre pièces](../examples/four-rooms.platform.json) relie la cuisine au salon et au bureau.

### Que se passe-t-il quand tu quittes la cuisine ?

| Heure    | Événement                                                 | Effet                                                                                         |
| -------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 18:00:00 | Le capteur de cuisine signale une absence                 | La fenêtre de 30 secondes et la confirmation de 2 secondes commencent ensemble.               |
| 18:00:02 | La cuisine est toujours vide                              | Le compte à rebours de 90 secondes commence.                                                  |
| 18:00:12 | Le salon signale une présence                             | La condition est remplie pour cette absence, même si la personne quitte ensuite le salon.     |
| 18:01:32 | La cuisine est toujours vide et aucune pause n’est active | **Cuisine Lighting Permission** passe sur ON. Maison vérifie les conditions et peut éteindre. |

Une présence déjà signalée dans le salon au départ compte aussi, sauf si le salon a commencé à signaler une absence. Le plugin ne peut pas savoir qui a changé de pièce. Une première détection à 18:00:30 ou après arrive trop tard. Des signaux OFF répétés ne prolongent pas la fenêtre. Si personne ne rejoint une pièce liée, la lumière peut rester allumée.

Pour le même départ à 23:00:00, l’extinction devient possible à 23:00:32. Le plugin choisit le délai à la confirmation de l’absence ou à la fin de la dernière pause si elle intervient plus tard. Franchir 22 h ou 7 h pendant le compte à rebours ne le modifie pas.

## Automatisations dans Maison

Dans **Maison → + → Ajouter une automatisation**, choisis **Un détecteur signale quelque chose** pour les deux premières règles et **Un accessoire est sous contrôle** pour les interrupteurs ou les lampes. Sélectionne le service précis sous l’accessoire de la pièce. Laisse la minuterie d’arrêt automatique désactivée sur les entrées virtuelles. [Guide Apple des automatisations](https://support.apple.com/fr-fr/102313)

| À créer                                  | Déclencheur                              | Action                                                                              |
| ---------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Chaque pièce                             | Le capteur physique détecte une présence | Mettre **Occupancy Input** sur ON.                                                  |
| Chaque pièce                             | Le capteur physique constate une absence | Mettre **Occupancy Input** sur OFF.                                                 |
| Chaque pièce                             | **Lighting Permission** passe sur ON     | Vérifier les deux conditions ci-dessous avant d’éteindre les lampes de cette pièce. |
| Chaque pièce avec retour d’état          | La lampe ou le groupe choisi s’éteint    | Mettre **Lighting Feedback** sur OFF.                                               |
| Chaque pièce avec retour d’état          | La même lampe ou le même groupe s’allume | Mettre **Lighting Feedback** sur ON.                                                |
| Une fois pour le domicile avec Away Mode | La dernière personne quitte le domicile  | Mettre **Away Mode** sur ON.                                                        |
| Une fois pour le domicile avec Away Mode | La première personne revient             | Mettre **Away Mode** sur OFF.                                                       |

Avec l’exemple ci-dessus, compte **dix automatisations**. Six concernent la présence et l’extinction des deux pièces, deux le retour d’état de la cuisine et deux le mode absence. Les horaires, les pièces liées et l’expiration de la dérogation ne demandent aucune règle supplémentaire. Garde les règles existantes qui remplissent déjà ces fonctions.

### Le rôle du raccourci

**Lighting Permission** passe sur ON quand le plugin autorise l’extinction. Le concentrateur peut exécuter l’action un peu plus tard. Si tu reviens entre les deux, le capteur physique peut déjà te détecter alors que Maison n’a pas encore transmis ton retour au plugin. À l’inverse, la pièce peut être vide mais une dérogation peut avoir retiré l’autorisation.

Le raccourci sert à vérifier ces deux informations au dernier moment. **Seule la troisième règle est concernée.** Si une règle existante vérifie déjà les deux conditions, conserve-la.

1. Choisis l’activation de **Cuisine Lighting Permission** comme déclencheur d’une automatisation du domicile. À l’écran de sélection des actions, descends jusqu’à **Convertir en raccourci** si l’option est disponible. [Instructions Apple](https://support.apple.com/fr-fr/guide/shortcuts/apd2a290f633/ios)
2. Ajoute un premier **Si** qui relit l’état actuel de **Cuisine Lighting Permission**. Continue uniquement si l’interrupteur est sur ON.
3. À l’intérieur du premier **Si**, ajoute un second **Si** qui vérifie que le **capteur physique** de cuisine signale explicitement une absence. **Occupancy Status** reflète le calcul du plugin et ne fournit donc pas de vérification indépendante.
4. Place l’action d’extinction des lampes de la cuisine dans le second **Si**. Laisse les deux branches **Sinon** vides. Si une valeur manque ou reste inconnue, laisse les lumières en l’état.

Le plugin a déjà attendu le délai. N’ajoute aucune attente au raccourci. Si Maison ne permet pas de lire les deux états, crée dans Eve une seule règle avec le même déclencheur, les deux conditions et une scène qui éteint la pièce. Évite de conserver une extinction directe en parallèle. Une valeur en cache peut rester ancienne et le plugin ne peut pas rappeler une commande déjà envoyée.

### Protection des rallumages

Les deux règles de retour d’état doivent transmettre les changements de la même lampe ou du même groupe à **Lighting Feedback**. L’affichage OFF au démarrage ne suffit pas. Le plugin doit recevoir un vrai OFF puis un ON pendant que la pièce signale une absence, même pendant la confirmation. Il ne distingue pas un allumage manuel d’une automatisation.

- **Avant la première autorisation**, la protection active **Manual Override** pendant 15 minutes dans cet exemple. Ensuite, si la pièce est toujours vide, le délai complet repart lorsque toutes les pauses sont levées.
- **Après une autorisation**, le rallumage protégé retire l’autorisation. Le plugin accorde au plus une extinction par période d’absence continue. Il faudra un nouveau cycle de présence puis d’absence pour en obtenir une autre.

### Absence du domicile

Laisse **Global Coordination** sur ON. Sur OFF, cet interrupteur suspend les autorisations de toutes les pièces, y compris en mode absence. Dans les deux règles de localisation, choisis ton domicile et inclus tous les habitants concernés. Vérifie que chacun partage sa position depuis son appareil principal. [Réglages de localisation pour Maison](https://support.apple.com/fr-fr/102313)

**Away Mode** sur ON dispense uniquement de la présence dans une autre pièce, même après la fin de la fenêtre. Si le délai est déjà écoulé, une pièce vide peut obtenir l’autorisation immédiatement. Une présence locale, une donnée expirée ou inconnue et une dérogation continuent de bloquer l’extinction. Au retour, OFF retire les autorisations qui dépendaient encore du mode absence.

## Vérifications et dépannage

- **Pour identifier un interrupteur**, repère le nom du service, par exemple **Cuisine Lighting Feedback**. Si Maison regroupe les services, affiche-les séparément quand l’option existe ou sélectionne-les dans Eve. Le libellé générique de la valeur marche/arrêt et l’ordre des interrupteurs ne suffisent pas.

- **Après redémarrage**, le plugin restaure **Global Coordination** et les dérogations encore valides. **Away Mode** repart sur OFF. Si le domicile reste vide, vérifie-le avant de le réactiver. Le plugin attend de nouveaux relevés de présence et d’éclairage.
- **Avant de commander les lampes**, entre puis sors de chaque pièce. Vérifie que **Occupancy Input** suit le capteur et que **Occupancy Status** indique l’absence après confirmation. Au démarrage, cet indicateur est inactif sans défaut et peut encore afficher une valeur en cache. Seules les règles du capteur physique doivent écrire dans **Occupancy Input**. N’y renvoie jamais **Lighting Permission** ou **Occupancy Status**.
- **Si tu reviens avant l’échéance**, **Lighting Permission** doit rester sur OFF. Quitte ensuite la pièce et vérifie le passage à ON après le délai si les autres conditions sont réunies. Cet interrupteur est en lecture seule. ON ne confirme pas que la lampe s’est éteinte.
- **Si la lumière reste allumée**, vérifie la fenêtre de présence liée, les pauses, les journaux et le déclenchement de l’automatisation. Vérifie aussi qu’une autorisation n’a pas déjà été accordée pendant cette absence.
- **Si la lumière s’éteint trop tôt**, recherche une autre automatisation d’extinction dans Maison, Hue ou Aqara. Vérifie qu’une personne immobile reste détectée et que les deux conditions sont dans la règle d’extinction.
- **En cas de défaut**, contrôle l’âge de la dernière donnée et les erreurs dans Homebridge. Une source qui ne transmet que ses changements peut rester silencieuse longtemps. Lorsque la plateforme échoue au démarrage ou à la publication, elle bloque l’extinction et refuse les commandes. Corrige l’erreur et redémarre.
