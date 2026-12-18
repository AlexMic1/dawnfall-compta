// Réglages publics de l'app. Rien de secret ici.
window.CONFIG = {
  SCRIPT_URL: 'A_REMPLIR', // adresse du déploiement Apps Script (se termine par /exec)
  DISCORD_CLIENT_ID: 'A_REMPLIR', // identifiant de l'application Discord
  REDIRECT_URI: location.origin + location.pathname, // doit être déclarée dans le portail Discord
  RAFRAICHIR_MS: 30000,
};
