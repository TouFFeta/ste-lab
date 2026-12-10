<p align="center">
  <img src="assets/logo.jpg" alt="STE-Lab Logo" width="180" />
</p>

# STE-Lab — Simulateur Platine LEYBOLD STE 576 74

Simulateur interactif hors ligne de la platine d'expérimentation électronique **LEYBOLD / LD Didactic STE 576 74** (format paysage 6 × 4 blocs, Face A *24 Carrés* et Face B *24 Croix*), conçu pour fonctionner sans connexion internet dans n'importe quel navigateur moderne ainsi que sur **GitHub Pages**.

## Fonctionnalités principales

- **Platine réversible LEYBOLD 576 74** : bascule instantanée entre la Face A (*24 Carrés*, 216 douilles) et la Face B (*24 Croix*).
- **Bibliothèque complète de dipôles STE** :
  - Liaisons & commandes : cavalier blanc, interrupteur à bascule, bouton-poussoir (NO), fusible 250 mA réarmable, potentiomètres 1 kΩ et 10 kΩ.
  - Résistances 2 W (`100 Ω` à `4,7 kΩ`), 0,5 W (`22 kΩ` à `1 MΩ`) et résistance personnalisée.
  - Lampes à incandescence (`6 V` et `12 V` avec halo proportionnel à la puissance), bobines (`10 mH` et `100 mH`), photorésistance LDR réglable.
  - Condensateurs (`1 µF`, `10 µF` non polarisés, `470 µF` polarisé), diode `1N4007`, Zener `ZPD 6.2`, DEL rouge et verte.
- **Placement ergonomique & zéro superposition** : glisser-déposer ou mode *Tap-to-Place* (cases vertes sur mobile et PC), rotation 90° et inversion de polarité.
- **Analyse topologique & équipotentielle** : détection automatique *Montage en Série*, *Montage en Dérivation* ou *Montage Mixte*, et surbrillance des nœuds équipotentiels au survol.
- **Solveur MNA temps réel & instruments** :
  - Alimentation DC / GBF (`DC`, `Sinus`, `Carré`, `Triangle`, limitation 1 A).
  - Multimètre double écran : affichage **Réel (`10 MΩ`)** + **Calcul idéal (`0 Ω`)**.
  - Oscilloscope 2 voies temps réel avec base de temps et calibre réglables.
  - Mode de visibilité des cordons (`Normaux`, `Transparents`, `Fiches seules`).

## Utilisation

### En local (hors ligne)
1. Téléchargez ou clonez ce dépôt.
2. Ouvrez directement `index.html` dans votre navigateur (ou double-cliquez sur `lancer_simulateur_leybold.bat` sous Windows).

### Déploiement sur GitHub Pages
1. Poussez les fichiers à la racine de votre dépôt GitHub.
2. Dans **Settings → Pages**, sélectionnez la branche `main` et le dossier `/ (root)`.
3. Votre simulateur est immédiatement accessible en ligne.

## Structure du dépôt

```text
ste-lab/
├── index.html                    # Point d'entrée avec détection PC / Mobile
├── css/
│   ├── base.css                  # Design system Atelier Industriel partagé
│   ├── desktop.css               # Station 3 colonnes pour PC & tablette
│   └── mobile.css                # Interface tactile à onglets & plateau zoomable
├── js/
│   ├── catalog.js                # Catalogue des dipôles STE & symboles IEC 60617
│   ├── solver.js                 # Solveur MNA temps réel & analyseur topologique
│   └── app.js                    # Contrôleur platine, cordons & instruments
├── lancer_simulateur_leybold.bat # Lanceur rapide Windows hors ligne
├── assets/
│   └── logo.jpg                  # Logo du projet
├── .gitignore
├── LICENSE
└── README.md
```
