# Installateur - Activer Google Drive direct

Ce document explique comment activer l'upload direct Google Drive dans MediSmart.

Quand MediSmart affiche :

```text
Google Drive non configure.
L'upload direct Google Drive n'est pas encore active dans cette installation.
```

cela veut dire que l'application n'a pas encore son client OAuth Google. Le medecin ne doit pas configurer cela lui-meme. Cette configuration se fait une seule fois par l'editeur, le developpeur ou l'installateur.

## Resultat attendu pour le medecin

Une fois cette configuration faite :

1. le medecin clique sur **Save to Drive** ;
2. Google ouvre l'ecran officiel de consentement ;
3. le medecin autorise MediSmart ;
4. MediSmart envoie automatiquement la sauvegarde dans Google Drive ;
5. les sauvegardes suivantes ne redemandent pas l'autorisation, sauf si le compte Google retire l'acces.

## 1. Creer le client OAuth Google

Dans Google Cloud Console :

1. creer ou choisir un projet pour MediSmart ;
2. activer **Google Drive API** ;
3. configurer l'ecran de consentement OAuth ;
4. creer un client OAuth de type **Desktop app** ;
5. copier le **Client ID**.

MediSmart utilise le flux desktop avec PKCE. Le Client Secret est optionnel pour ce flux.

## 2. Creer le fichier `google_drive_oauth.json`

Dans le dossier racine de MediSmart, creer un fichier :

```text
google_drive_oauth.json
```

Contenu minimal :

```json
{
  "installed": {
    "client_id": "VOTRE_CLIENT_ID.apps.googleusercontent.com"
  }
}
```

MediSmart sait aussi lire le fichier depuis :

```text
data\google_drive_oauth.json
backend\google_drive_oauth.json
_up_\google_drive_oauth.json
```

Vous pouvez aussi l'importer directement depuis MediSmart :

1. ouvrir **Configuration > Parametres > Sauvegarde Google Drive** ;
2. cliquer sur **Choisir OAuth JSON** ;
3. selectionner le fichier OAuth Google ;
4. cliquer sur **Activer Google Drive**.

## 3. Option avec variables d'environnement

Au lieu du fichier JSON, vous pouvez configurer :

```text
GOOGLE_DRIVE_CLIENT_ID=VOTRE_CLIENT_ID.apps.googleusercontent.com
GOOGLE_DRIVE_REDIRECT_URI=http://127.0.0.1:8000/api/google-drive/oauth2/callback
```

`GOOGLE_DRIVE_CLIENT_SECRET` est accepte si vous utilisez un ancien client web, mais n'est pas requis pour un client **Desktop app** avec PKCE.

## 4. Verifier dans MediSmart

1. redemarrer le backend MediSmart ;
2. ouvrir **Configuration > Parametres** ;
3. aller dans **Sauvegarde Google Drive** ;
4. le message "upload direct pas active" ne doit plus apparaitre ;
5. saisir le Gmail du cabinet ;
6. cliquer sur **Save to Drive** ;
7. autoriser dans Google ;
8. revenir dans MediSmart et recliquer **Save to Drive** si necessaire.

## 5. Test technique

L'endpoint de statut doit indiquer que l'application est configuree :

```text
GET http://127.0.0.1:8000/api/google-drive/status
```

Valeur attendue :

```json
{
  "credentials_configured": true,
  "app_configured": true
}
```

Apres consentement Google, les valeurs attendues deviennent :

```json
{
  "connected": true,
  "direct_upload_ready": true
}
```

## 6. Securite et scopes

MediSmart demande le scope Drive limite :

```text
https://www.googleapis.com/auth/drive.file
```

Ce scope permet a l'application de creer et gerer les fichiers qu'elle cree dans Google Drive. Il evite de demander un acces complet a tout le Drive du medecin.

Le refresh token est stocke localement dans la base MediSmart avec le meme mecanisme de chiffrement que les autres secrets de l'application.

## 7. Erreur 403 access_denied en mode test

Si Google affiche :

```text
medismart has not completed the Google verification process.
The app is currently being tested, and can only be accessed by developer-approved testers.
Error 403: access_denied
```

le compte Gmail utilise n'est pas autorise comme testeur OAuth.

Correction :

1. ouvrir Google Cloud Console ;
2. aller dans **OAuth consent screen** ou **Google Auth Platform** ;
3. ouvrir **Audience** ;
4. dans **Test users**, cliquer sur **Add users** ;
5. ajouter exactement le Gmail utilise pour autoriser MediSmart ;
6. sauvegarder ;
7. attendre quelques minutes ;
8. relancer **Save to Drive** dans MediSmart.

En mode **Testing**, seuls les testeurs ajoutes peuvent autoriser l'application. Pour une distribution chez plusieurs medecins, passer l'application en **Production** et completer la verification Google si Google la demande.
