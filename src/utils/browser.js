// Browser interni delle app (Instagram, Facebook, WhatsApp…): chi apre il link da una chat ci finisce dentro senza saperlo,
// e lì Google rifiuta l'accesso ("Errore 403: disallowed_useragent") in una pagina sua, che l'app non può vedere.
const APPS = [
  [/Instagram/i, 'Instagram'], [/FBAN\/Messenger|MessengerForiOS|Orca-Android/i, 'Messenger'], [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook'],
  [/WhatsApp/i, 'WhatsApp'], [/Telegram/i, 'Telegram'], [/Discord/i, 'Discord'], [/BytedanceWebview|musical_ly|TikTok/i, 'TikTok'],
  [/LinkedInApp/i, 'LinkedIn'], [/Snapchat/i, 'Snapchat'], [/Twitter/i, 'X'],
];

const isAndroid = (ua) => /Android/i.test(ua);

// Nome dell'app se la pagina è aperta nel suo browser interno, "un'altra app" per le altre finestre web di Android, '' altrimenti
export function inAppBrowser(ua = navigator.userAgent) {
  for (const [re, name] of APPS) if (re.test(ua)) return name;
  return isAndroid(ua) && /; wv\)/.test(ua) ? 'un\'altra app' : '';
}

// La frase da mostrare a chi prova ad accedere da lì ('' in un browser normale)
export function inAppNote(ua = navigator.userAgent) {
  const app = inAppBrowser(ua);
  return app && `Sei nel browser interno di ${app}: da qui Google non lascia accedere. Dal menu (⋯ o ⋮) scegli `
    + `"Apri in ${isAndroid(ua) ? 'Chrome' : 'Safari'}" e accedi da lì, oppure continua come ospite.`;
}
