# Ember
## Run locally (needs Node.js 20+)
    npm install
    npm start          -> http://localhost:3000

## Zip for hosting
Windows PowerShell, inside the folder:
    Compress-Archive -Path index.html,style.css,app.js,server.js,main.js,package.json,README.md -DestinationPath ../noteschat.zip -Force
macOS/Linux:
    zip -r ../noteschat.zip . -x "node_modules/*" "data/*" "dist/*"

## Host (Render or a VPS)
Render: push to GitHub, New > Web Service, build `npm install --omit=dev`, start `npm start`.
VPS: unzip, `npm install --omit=dev`, `npm start`, and put HTTPS in front (e.g. Caddy). Calls need HTTPS.
Vercel does not work: its serverless functions can't run this Socket.io server.
Data lives in ./data. Set DATA_DIR to a persistent disk, or it is lost on redeploy.

## Build the Windows .exe (on Windows)
1. Install Node.js 20+ LTS.
2. In package.json set "serverUrl" to your hosted https address, so friends share one server.
   Left empty, the app runs its own private server on that PC.
3. In PowerShell, inside the folder:
    npm install
    npm run app        (test)
    npm run dist
4. Find Ember-portable.exe and Ember-setup.exe in dist\

## Limits
Calls use STUN only; some strict networks need a TURN server (add it in app.js, iceServers).
