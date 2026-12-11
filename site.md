# GEMINI.md — Génération du prototype d'interface de pilotage (`./Appli`)

## 1. Objectif et Périmètre
Tu es un développeur front-end. Ta mission est de créer une **application web autonome (prototype d'interface graphique)** dans le dossier `./Appli` permettant de visualiser et simuler le pilotage en temps réel de l'éclairage de la façade de l'Abbaye de Cluny et de son clocher.

- **Dossier de sortie :** `./Appli/` (`index.html`, `style.css`, `app.js` — aucune dépendance lourde ou build complexe requis, ouvrable directement dans un navigateur).
- **Philosophie UX :** Interface épurée, directe et intuitive. Zéro texte explicatif superflu, zéro bouton inutile. Tout doit être compréhensible au premier coup d'œil.

## 2. Charte Graphique (Thème Clair)
- **Fond principal :** Blanc cassé / gris très clair (`#F8FAFC`).
- **Cartes et panneaux de contrôle :** Blanc pur (`#FFFFFF`) avec bordures fines (`#E2E8F0`) et ombres légères.
- **Couleur d'accentuation :** Bleu institutionnel (`#1D4ED8` / `#2563EB`) pour les sélections actives, curseurs et boutons principaux.
- **Texte :** Gris anthracite (`#0F172A`) et gris secondaire (`#64748B`), police sans-serif moderne (`Inter`, `Segoe UI` ou système).

## 3. Représentation Visuelle de la Façade (Amtrad'ss SVG)
Dessiner un **schéma architectural vectoriel (SVG) fidèle et soigné** de la façade en U de l'Abbaye de Cluny et de son clocher (inspiré de l'architecture classique de l'abbaye) :
- **Structure de la façade (42 fenêtres interactives) :**
  - **Corps central (18 fenêtres) :** 2 niveaux de 8 fenêtres + fronton central triangulaire avec 2 fenêtres.
  - **Aile gauche (12 fenêtres) :** 2 niveaux de 6 fenêtres en perspective/retour d'aile.
  - **Aile droite (12 fenêtres) :** 2 niveaux de 6 fenêtres en perspective/retour d'aile, surmontée par le **Clocher de l'Eau Bénite** en arrière-plan à droite.
- **Zone Clocher (1 zone paramétrable dédiée) :**
  - Dessin du clocher octogonal et de sa flèche avec un halo lumineux interactif (ex. : éclairage violet/couleur paramétrable comme lors des événements).
- **Rendu lumineux en temps réel sur le SVG :**
  - Chaque fenêtre (et le clocher) affiche un **halo/dégradé lumineux réaliste** reflétant instantanément sa couleur, sa luminosité et son contraste, ou s'éteint (gris sombre) lorsque la zone est coupée.

## 4. Fonctionnalités et Contrôles (Type Télécommande 2,4 GHz)

### A. Sélection directe sur le dessin
- Cliquer sur une fenêtre (ou sur le clocher) la sélectionne (contour bleu actif).
- Possibilité de sélectionner :
  - **Une fenêtre unique** (clic simple).
  - **Plusieurs fenêtres** (`Ctrl/Cmd + clic` ou bouton rapide « Tout sélectionner » / « Corps central » / « Ailes » / « Clocher »).

### B. Panneau « Télécommande 2,4 GHz » (Panneau latéral ou inférieur compact)
Affiche les commandes appliquées à la sélection en cours :
1. **Interrupteur Général / Zone (ON / OFF) :** Bascule visuelle nette pour allumer ou couper la ou les fenêtres sélectionnées (simulant l'interrupteur d'isolation).
2. **Roue / Sélecteur de couleur RGB + Blanc chaud/froid (CCT) :**
   - Roue chromatique ou palette directe + 4 raccourcis rapides (Blanc chaud patrimonial, Blanc froid, Bleu, Rouge/Ambre).
3. **Curseur Luminosité (0 % à 100 %) :** Ajuste l'intensité du halo lumineux sur le SVG.
4. **Curseur Contraste / Saturation (0 % à 100 %) :** Ajuste la vivacité et la profondeur de la teinte projetée.

### C. Animations et Import/Export
- **Animations intégrées (1 clic pour lancer/arrêter) :**
  1. *Statique* (couleur fixe par zone).
  2. *Vague horizontale* (balayage fluide de gauche à droite sur les 42 fenêtres).
  3. *Respiration* (variation douce de luminosité synchronisée).
  4. *Dégradé tricolore / Événement* (alternance dynamique de couleurs).
  - Un curseur compact **Vitesse** pour ajuster le rythme de l'animation.
- **Import / Export de scénarios (JSON) :**
  - Bouton discret **Exporter** : télécharge un fichier `.json` contenant l'état de toutes les fenêtres + clocher ou la séquence d'animation.
  - Bouton discret **Importer** : charge un fichier `.json` externe pour jouer immédiatement une configuration ou une animation personnalisée sur la façade.

## 5. Contraintes Techniques
- Code propre, modulaire et commenté (`HTML5`, `CSS3`, `JavaScript Vanilla` + `SVG`).
- Responsive : s'adapte proprement à un écran d'ordinateur portable ou une tablette.
- Prévoir dans `app.js` une fonction centralisée `sendCommandToHardware(payload)` (avec log discret ou prêt à être relié plus tard en WebSocket/HTTP à l'ESP32).