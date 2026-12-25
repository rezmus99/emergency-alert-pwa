# Emergency Alert PWA (Starter v1.0)

Installable web app starter for a consent-based emergency contact network.

## Features in this starter
- Email/password registration and sign-in with Firebase Authentication
- User profile with unique username
- Contact requests by username; both users must accept
- SOS alert creation through a callable Cloud Function
- Push notifications through Firebase Cloud Messaging (FCM)
- GPS location attached to an alert when permission is granted
- In-app response actions: "I'm coming" and "Call me"
- Built-in generated emergency siren for playback while the app is open
- Installable PWA shell and service worker

## Important limitations
This is a development starter, not a certified emergency-response system.
- Web push cannot force-open a PWA or bypass Do Not Disturb, silent mode, notification settings, battery restrictions, or lack of connectivity.
- Background web notifications use the operating system's notification sound. Browsers do not provide a dependable way to play an arbitrary uploaded sound from a background push.
- Custom audio is played when the app is open and the user has interacted with the page.
- FCM delivery is best-effort, not guaranteed. Do not use this as a replacement for local emergency services (Malaysia: 999).
- Do not put Firebase Admin credentials or service-account keys in `public/`.

## 1. Create Firebase project
1. Create a project at https://console.firebase.google.com/
2. Add a Web App and copy its Firebase config.
3. Enable Authentication > Email/Password.
4. Create a Firestore database.
5. Enable Cloud Messaging and configure Web Push certificates (VAPID key).
6. Enable Storage.
7. Upgrade to the Firebase plan required for Cloud Functions/Storage in your region. Check current Firebase pricing and availability.

## 2. Configure frontend
Copy `public/firebase-config.example.js` to `public/firebase-config.js` and fill in the Firebase web config and VAPID key.

Firebase web config is not an Admin secret, but secure all data with the included Firestore and Storage rules (not used in this version).

## 3. Configure backend
From the project root:

```bash
npm install -g firebase-tools
firebase login
firebase init
```

Select Firestore, Functions, Hosting (optional), and Storage as needed. Use the existing `firebase.json` and rules files as a starting point.

Install function dependencies:

```bash
cd functions
npm install
cd ..
```

Deploy:

```bash
firebase deploy --only firestore:rules,functions
```

## 4. GitHub Pages hosting
GitHub Pages can host the static PWA frontend. It cannot run the trusted backend function.
- Put the contents of `public/` in the published Pages directory, or configure Pages to publish `public/`.
- Set the Pages URL in Firebase Authentication > Settings > Authorized domains.
- Ensure the service worker path and manifest start URL match the Pages project subpath if using `https://USERNAME.github.io/REPOSITORY/`.
- Firebase Cloud Functions remain hosted by Firebase.

For a repository subpath, update `start_url`, `scope`, and service worker registration path in `public/app.js` and `public/manifest.webmanifest` as needed.

## 5. Run locally
Serve `public/` over localhost (service workers require HTTPS except localhost):

```bash
python -m http.server 8000 --directory public
```

Open http://localhost:8000.

## Data model
- `users/{uid}`: username, displayName, createdAt, customSoundPath
- `users/{uid}/tokens/{tokenId}`: FCM token, platform, updatedAt
- `users/{uid}/contacts/{otherUid}`: status `pending` or `accepted`, direction metadata
- `alerts/{alertId}`: sender, recipient IDs, message, location, status, timestamps
- `alerts/{alertId}/responses/{uid}`: `coming` or `call`

Mutual approval is enforced in the callable function: both users must have accepted contact documents.

## Before real-world use
Add abuse reporting, rate limiting, account recovery, phone verification, privacy/retention policy, contact revocation, alert cancellation, delivery receipts, monitoring, penetration testing, and end-to-end testing on real Android/iOS devices. Review legal/privacy requirements for your deployment.


## Free-first sound configuration
This version removes Firebase Storage and all audio-upload endpoints. The emergency siren is generated locally using the Web Audio API when the app is open. Background push notifications use the phone/browser notification sound and cannot reliably play a custom generated siren. No Storage bucket or Storage rules deployment is required.
