# Online multiplayer

Open the game and tap Play. Public servers shows Free for All and Team Mode with occupied seats and capacity. Tap either mode to enter. Private rooms support all four modes. Choose Create room. The waiting lobby displays a copyable invite code and the roster. Friends enter the code on the web or Android. The host chooses the mode and capacity in the lobby. The match starts after every player has been ready for five seconds. Changing settings clears readiness. Once started, the room accepts reconnecting participants only.

Leave match releases the seat immediately. A dropped connection reserves the tank for 45 seconds. Other players can stay after the creator leaves. Empty private arenas are reclaimed. A service restart clears all tanks, codes and matches.

## Deploy to the VPS

For first-time setup on Windows and Ubuntu, follow [the step-by-step VPS guide](VPS-SETUP.md).

The supplied Docker Compose configuration targets a Linux VPS running Docker Engine with the Compose plugin. Extract dist/Tank-Arena-vps.tar.gz to a dedicated directory on the VPS. The archive contains the server and web client sources, required assets and deployment configuration. Allow incoming TCP 80 and 8080, keeping your existing SSH access. Run these commands from the project directory:

```sh
docker compose up -d --build
docker compose logs --tail=80 proxy game
curl --fail http://45.94.214.40:8080/api/info
```

The proxy serves the website and APK at http://45.94.214.40/ and forwards HTTP and WebSocket traffic on port 8080 to the game service. To use your own domain, point your game and site hostnames at the VPS, allow TCP 443 for HTTPS, set GAME_DOMAIN and SITE_DOMAIN for Compose, update the Play links in website/index.html and HOME in Android MainActivity.java, and rebuild the APK.

The default is 64 seats per public arena, a maximum of 16 private rooms and a 45-second reconnect window. The configured seat limit is an admission limit. Measure CPU, bandwidth and tick latency under representative load before increasing it.

## Local development

Use Node.js 22+, npm ci and npm start. Open http://localhost:3000 in a browser. Run npm test and npm run typecheck before deployment.
