# PHOTO ART STUDIO

Professional vector & photo editor that runs in the browser and as an Android app (WebView). Original code and branding; no third-party editor assets.

- **`app/`** – the application (serve it: `cd app && python3 -m http.server 8765`). Full feature list and module map: [`app/README.md`](app/README.md).
- **`tests/`** – Playwright suites (166 assertions) + studio probes. `npm i && npx playwright install chromium`, serve `app/` on :8765, then `node tests/test.mjs` (also `mobile`, `integration`, `tools`, `probe-*`).
- **`android/`** – manifest, Java WebView shell, resources and `build.sh` (needs an Android SDK). Keystore and built APKs are not committed.

## Android build
```bash
rm -rf android/assets && mkdir -p android/assets && cp -r app/* android/assets/
sed -i 's#<script src="js/engine.js">#<script>window.PAS_ANDROID=true</script>\n<script src="js/engine.js">#' android/assets/index.html   # no keyboard shortcuts in the APK
bash android/build.sh
```
