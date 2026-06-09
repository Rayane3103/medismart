# Guide medecin - Sauvegarder dans Google Drive

Ce guide explique comment utiliser le bouton **Save to Drive** dans MediSmart.

Le medecin n'a pas besoin de creer un projet Google Cloud, ni de saisir un Client ID ou un Client Secret. MediSmart gere l'autorisation Google automatiquement.

## Principe

Quand vous cliquez sur **Save to Drive**, MediSmart :

1. cree d'abord une sauvegarde locale de la base actuelle ;
2. si Google Drive n'est pas encore connecte, ouvre la page officielle Google ;
3. vous choisissez votre compte Gmail et vous acceptez l'autorisation ;
4. MediSmart envoie la sauvegarde dans votre Drive ;
5. les prochaines sauvegardes se font automatiquement, sans redemander l'autorisation.

## Premiere activation

1. Ouvrir MediSmart.
2. Aller dans **Configuration**.
3. Ouvrir l'onglet **Parametres**.
4. Dans **Sauvegarde Google Drive**, saisir l'adresse Gmail du cabinet.
5. Laisser le dossier par defaut `MediSmart Backups`, ou choisir un autre nom.
6. Cliquer sur **Save to Drive**.
7. Si une page Google s'ouvre, choisir le meme compte Gmail.
8. Cliquer sur **Autoriser**.
9. MediSmart detecte l'autorisation et reprend la sauvegarde automatiquement.

La sauvegarde apparaitra dans Google Drive, dans le dossier choisi.

## Utilisation quotidienne

1. Cliquer sur **Save to Drive**.
2. Attendre le message de confirmation.
3. MediSmart cree une sauvegarde locale puis l'envoie dans Google Drive.

Le fichier porte un nom de ce type :

```text
cardio_backup_YYYYMMDD_HHMMSS.sqlite3
```

## Que fait l'autorisation Google ?

MediSmart demande uniquement l'autorisation necessaire pour creer et gerer les fichiers qu'il envoie lui-meme dans Google Drive.

Il ne demande pas le mot de passe Gmail. Le mot de passe est saisi uniquement sur la page officielle Google.

## Si Google Drive n'est pas encore active dans l'installation

Si MediSmart affiche que l'upload direct Google Drive n'est pas active, le bouton cree quand meme une sauvegarde locale.

Dans ce cas, deux solutions sont possibles :

- demander a l'installateur d'importer le fichier OAuth JSON dans **Configuration > Parametres > Sauvegarde Google Drive** ;
- ou installer **Google Drive pour ordinateur** et laisser MediSmart copier la sauvegarde dans le dossier synchronise.

## Methode de secours : Google Drive Desktop

Si l'upload direct n'est pas disponible, vous pouvez utiliser Google Drive Desktop :

1. Installer **Google Drive pour ordinateur**.
2. Se connecter avec le Gmail du cabinet.
3. Verifier qu'un dossier Google Drive existe sur le PC, par exemple :
   - `C:\Users\<nom>\Google Drive`
   - `C:\Users\<nom>\My Drive`
   - `G:\My Drive`
4. Dans MediSmart, cliquer sur **Save to Drive**.

MediSmart copiera la sauvegarde dans ce dossier. Google Drive Desktop l'enverra ensuite dans le cloud.

## Messages possibles

### Autorisation Google ouverte

La premiere autorisation Google vient d'etre lancee. Validez dans Google. MediSmart reprend normalement la sauvegarde automatiquement.

Si le navigateur bloque la communication entre les onglets, revenez dans MediSmart et recliquez sur **Save to Drive**.

### Compte connecte different de l'email attendu

Le compte Google choisi n'est pas le meme que l'adresse Gmail saisie dans MediSmart.

Solution :

1. cliquer sur **Deconnecter** ;
2. corriger l'adresse Gmail si besoin ;
3. cliquer sur **Save to Drive** ;
4. choisir le bon compte Google.

### Sauvegarde locale creee

La base a ete sauvegardee localement, mais Google Drive n'a pas ete utilise.

Solution :

- verifier la connexion Internet ;
- verifier que le compte Google a bien ete autorise ;
- demander a l'installateur de verifier l'activation Google Drive.

### Erreur Google 403 : access_denied

Si Google affiche que MediSmart est en test et que seuls les testeurs approuves peuvent l'utiliser, cela veut dire que le compte Gmail choisi n'a pas encore ete ajoute par l'installateur dans les testeurs OAuth Google.

Solution :

1. noter l'adresse Gmail utilisee dans la page Google ;
2. demander a l'installateur de l'ajouter dans **Google Cloud > OAuth consent screen > Audience > Test users** ;
3. attendre quelques minutes ;
4. relancer **Save to Drive**.

Pour une utilisation chez plusieurs medecins, l'installateur devra passer l'application Google de **Testing** a **Production** et suivre les demandes de verification Google si elles sont requises.

## Bonnes pratiques

- Utiliser un Gmail dedie au cabinet, pas un compte personnel.
- Proteger ce Gmail avec un mot de passe fort et la double authentification.
- Tester **Save to Drive** apres l'installation.
- Faire une sauvegarde avant toute mise a jour importante.
- Garder aussi une sauvegarde locale sur disque externe ou cle USB.

## Donnees sauvegardees

La sauvegarde contient la base SQLite active :

```text
data\cardiologie.sqlite3
```

Elle contient les donnees medicales du cabinet. Le compte Google utilise doit donc etre protege serieusement.

## Note installateur

Pour que le medecin n'ait aucun identifiant technique a saisir, l'installation MediSmart doit etre fournie avec un client OAuth Google deja configure par l'editeur ou l'installateur.

MediSmart sait lire cette configuration depuis :

```text
google_drive_oauth.json
```

ou depuis les variables d'environnement :

```text
GOOGLE_DRIVE_CLIENT_ID
GOOGLE_DRIVE_CLIENT_SECRET
GOOGLE_DRIVE_REDIRECT_URI
```

Pour une application desktop, le flux recommande est un client OAuth **Desktop app** avec PKCE. Le Client Secret est optionnel dans MediSmart pour ce flux.
