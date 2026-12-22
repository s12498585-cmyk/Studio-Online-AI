# Studio Online · Android

1. Deploy **one** server using README.md. If it is already running for your PC, use that same URL. The phone does not need Python, Docker or model downloads.
2. Open your private HTTPS address in Android Chrome. Enter the private key generated during setup. Use the browser menu to add a home screen shortcut if desired. Do not open public/index.html directly.
3. Try Chat → Mini → “Why is the sky blue?” to test your connection. Select Qwen for general chat. In Create, enter an English scene description and tap Generate image. Keep the tab open.
4. In Edit photo, choose a photo, enter a style such as “watercolour illustration with warm light” and tap Restyle on server. Review the upload prompt before proceeding. The model can alter the subject.

## Optional native test build

The browser version needs no APK. To build a debug APK, push the **contents** of the extracted Android folder to your GitHub repository. Include the hidden .github directory and package.json at the repository root. Under Actions, run Android APK. After a successful run, download Studio-Online-Android under Artifacts and extract app-debug.apk. Use your own trusted build for testing. A release build needs a maintained signing key. No APK is included here.

The native client uses the same server. Enter its full HTTPS root URL and the same private key. The app remembers the server address but not the key. Use keyboard dictation on Android. Image exports use the share sheet. Browser and app history are separate. For a local build use Node 22, JDK 21 and Android SDK 35, then npm ci, npm test, npm run android and npx cap open android. Run npx cap sync android after web changes.
