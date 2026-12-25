# 👛 M’Y Budget

Application de **budget mensuel**, simple et rapide, en français et en euros.
Elle s'installe sur l'écran d'accueil du téléphone comme une vraie app, **fonctionne hors ligne** et garde
**toutes les données sur l'appareil** (pas de compte, pas de serveur).

| Dépenses fixes | Ajout rapide | Épargne | Évolution | Mode sombre |
|---|---|---|---|---|
| ![](docs/depenses-fixes.png) | ![](docs/ajout-rapide.png) | ![](docs/epargne.png) | ![](docs/evolution.png) | ![](docs/mode-sombre.png) |

## ✨ Fonctionnalités

- **5 rubriques** en bas de l'écran, avec l'action principale juste au-dessus, sous le pouce.
- **Sélecteur de mois** (touchez le mois pour revenir au mois actuel, ou glissez l'en-tête à gauche/droite)
  et **reste disponible** : montant, somme par jour jusqu'à la fin du mois, et une réglette d'un trait par jour.
  Traits blancs = part des revenus déjà utilisée, repère doré = aujourd'hui.
- **Revenus / fixes / épargne** : récurrents chaque mois (par défaut) ou ponctuels.
- **Dépenses fixes** : case « Payée » propre à chaque mois, dépenses « À payer » puis « Payées », retard signalé.
  Le trombone sur chaque dépense joint les factures du mois (photo, image ou PDF), rangées sur
  l'appareil (IndexedDB) et incluses dans l'export.
- **Dépenses variables** : enveloppes avec leur reste, montant saisi en premier, liste groupée par jour.
- **Épargne** : versements par compte/objectif, total du mois, cumul, progression vers un montant visé.
- **Évolution** sur 6 ou 12 mois : barres empilées (fixes, variables, épargne) face aux revenus, courbe du reste, tableau récapitulatif.
- **Annuler** : chaque suppression peut être annulée pendant 8 secondes.
- **Téléphone et iPad** : une colonne sur téléphone, deux colonnes sur iPad, en portrait comme en paysage.
- **Mode clair / sombre / auto**, données d'exemple désactivables, **export / import** d'un fichier de sauvegarde (Réglages).

## 🧮 Règles de calcul

- **Reste disponible = revenus − dépenses fixes − dépenses variables − épargne.**
- Un élément récurrent est enregistré **une seule fois** ; ses mois sont calculés à la volée (aucune duplication).
- Modifier ou supprimer un élément récurrent propose **« Ce mois seulement »** ou **« Ce mois et les suivants »** :
  les mois précédents ne bougent jamais.
- Un mois passé est **protégé** : toute modification demande une confirmation (« Mois passé »).
  Cocher « Payée » reste possible à tout moment.

## ▶️ Lancer l'app sur l'ordinateur

L'app est faite de fichiers statiques (HTML/CSS/JS, sans étape de compilation). Il suffit de la servir avec
n'importe quel petit serveur web, depuis ce dossier :

```bash
# Option 1 — Python (déjà installé sur Mac/Linux)
python3 -m http.server 8080

# Option 2 — Node.js
npm start        # équivaut à : npx serve -l 8080 .
```

Ouvrez ensuite <http://localhost:8080>. Pour la voir en taille téléphone dans Chrome : `F12` → icône 📱.

> ⚠️ Ouvrir `index.html` en double-cliquant (adresse `file://`) ne fonctionne pas : il faut un serveur.

## 📱 L'installer sur son téléphone

Pour être installable et fonctionner hors ligne, l'app doit être servie en **HTTPS**. Le plus simple
est de la mettre en ligne gratuitement (les données, elles, restent sur votre téléphone) :

1. **Mettre l'app en ligne** (au choix) :
   - **Netlify Drop** : allez sur <https://app.netlify.com/drop> et glissez-déposez le dossier `budget-app`. Vous obtenez une adresse `https://…netlify.app`.
   - **GitHub Pages** : publiez ce dossier dans un dépôt GitHub, puis *Settings → Pages → Deploy from branch*.
   - Ou tout autre hébergeur de fichiers statiques (Vercel, Cloudflare Pages…).
2. **Ouvrir l'adresse sur le téléphone**, puis :
   - **iPhone (Safari)** : bouton **Partager** ⬆️ → **Sur l'écran d'accueil** → **Ajouter**.
   - **Android (Chrome)** : menu **⋮** → **Installer l'application** (ou « Ajouter à l'écran d'accueil »).
3. L'icône **M’Y Budget** apparaît sur l'écran d'accueil. L'app s'ouvre en plein écran et marche **sans connexion**.

> 💡 Test rapide sur le Wi-Fi de la maison : lancez le serveur sur l'ordinateur puis ouvrez
> `http://<adresse-IP-de-l-ordinateur>:8080` sur le téléphone. L'app s'affiche, mais sans HTTPS le mode hors ligne
> et l'installation complète ne sont pas garantis.

## 💾 Sauvegarder ses données

Les données sont stockées dans le navigateur du téléphone (`localStorage`). Si vous effacez les données de
Safari/Chrome ou changez de téléphone, elles sont perdues : pensez à faire **Réglages → Exporter**
de temps en temps. **Importer** restaure un fichier exporté (il remplace les données actuelles).

Au premier lancement, des **données d'exemple** sont affichées. Désactivez-les dans **Réglages → Données d'exemple**
avant de saisir vos vraies données (seules les données d'exemple sont retirées).

## 🗂️ Organisation du code

```
index.html              Coquille de l'app (en-tête, vue, barre d'onglets)
manifest.webmanifest    Nom, icônes, couleurs pour l'installation
sw.js                   Service worker : cache hors ligne
css/styles.css          Styles, thèmes clair/sombre, animations
vendor/chart.umd.min.js Chart.js 4 (inclus localement pour le hors ligne)
icons/                  Icônes de l'app
fonts/                  Police des titres, Schibsted Grotesk (licence OFL)
js/
  app.js                Démarrage, navigation, en-tête + synthèse, réglages, export/import
  store.js              Données, persistance, récurrences, calculs (le cœur métier)
  utils.js              Dates, format €, saisie des montants
  ui.js                 Feuilles modales, choix « ce mois / les suivants », messages, annulation, erreurs, sélecteurs
  icons.js              Icônes au trait (Lucide, licence ISC)
  charts.js             Petite enveloppe autour de Chart.js
  sample.js             Données d'exemple
  views/
    series.js           Onglets Revenus, Dépenses fixes, Épargne
    variable.js         Onglet Dépenses variables
    evolution.js        Onglet Évolution
    goals.js            Objectifs d'épargne
    categories.js       Gestion des catégories
```

**Modèle de données** (`store.js`) : une *série* (revenu, dépense fixe, versement d'épargne) a un mois de début,
un mois de fin éventuel et des *exceptions* par mois. « Ce mois et les suivants » coupe la série en deux ;
« Ce mois seulement » ajoute une exception. Le statut « Payée » est stocké par série **et** par mois.

**Mettre à jour l'app installée** : après avoir modifié des fichiers, changez `VERSION` dans `sw.js`
puis republiez ; le téléphone récupère la nouvelle version à la prochaine ouverture avec connexion.
