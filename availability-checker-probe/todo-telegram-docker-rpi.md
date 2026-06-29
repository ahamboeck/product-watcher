# TODO: Telegram Bot + Docker on Raspberry Pi

## Overview

Deploy the PortaSplit monitor on a Raspberry Pi via Docker.
Add a Telegram bot that sends a message whenever a product status changes to available.

---

## 1. Telegram Bot Setup

- [ ] Create a bot via [@BotFather](https://t.me/BotFather) — `/newbot`, pick a name and username
- [ ] Save the bot token (`123456789:ABCdef...`)
- [ ] Start a chat with the bot, then fetch your chat ID:
  ```
  https://api.telegram.org/bot<TOKEN>/getUpdates
  ```
  The `chat.id` in the response is your recipient ID
- [ ] Test the token manually:
  ```bash
  curl -s "https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>&text=test"
  ```

---

## 2. Telegram Notification Logic (server.js)

- [ ] Add a `sendTelegram(message)` function that POSTs to the Telegram API
- [ ] Track `previousStatus` for each product in `latestState`
- [ ] In `refresh()`, after getting new results, compare statuses:
  - If any product flips `unavailable → potentially_available`: send alert
  - If any monitored store flips unavailable → available: include store name and city
- [ ] Message format example:
  ```
  ✅ BAUHAUS Midea PortaSplit ist jetzt VERFÜGBAR
  Märkte: Wien Brigittenau, Wien Kagran
  https://www.bauhaus.at/...
  ```
- [ ] Add env vars `TELEGRAM_TOKEN` and `TELEGRAM_CHAT_ID` — read from `process.env`
- [ ] Gracefully skip notification if env vars are not set (don't crash)
- [ ] Add a startup message: `Monitor gestartet auf Port 8080`
- [ ] Expose `GET /api/test-telegram` endpoint to verify the bot works without waiting for a status change

---

## 3. Dockerfile

- [ ] Create `Dockerfile` in project root
- [ ] Base image: `node:22-slim` (arm64-compatible)
- [ ] Install Playwright's Chromium system dependencies (`playwright install-deps chromium`)
- [ ] Install only production npm deps (`npm ci --omit=dev`)
- [ ] Run `npx playwright install chromium` inside the image
- [ ] Set `ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`
- [ ] `EXPOSE 8080`
- [ ] `CMD ["node", "server.js"]`
- [ ] Example skeleton:
  ```dockerfile
  FROM node:22-slim
  WORKDIR /app
  RUN apt-get update && apt-get install -y --no-install-recommends \
      libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
      libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
      libgbm1 libasound2 && rm -rf /var/lib/apt/lists/*
  COPY package*.json ./
  RUN npm ci --omit=dev
  RUN npx playwright install chromium
  COPY . .
  EXPOSE 8080
  CMD ["node", "server.js"]
  ```
- [ ] Add `.dockerignore`:
  ```
  node_modules
  .pixi
  pixi.lock
  probe_*.js
  probe_*.py
  *.md
  ```

---

## 4. Docker Compose

- [ ] Create `docker-compose.yml`
- [ ] Mount no volumes (stateless — state is in-memory)
- [ ] Pass secrets via env file, not hardcoded:
  ```yaml
  services:
    monitor:
      build: .
      restart: unless-stopped
      ports:
        - "8080:8080"
      env_file:
        - .env
  ```
- [ ] Create `.env.example`:
  ```
  PORT=8080
  CHECK_INTERVAL_MS=300000
  TELEGRAM_TOKEN=
  TELEGRAM_CHAT_ID=
  ```
- [ ] Add `.env` to `.gitignore`

---

## 5. Cross-compile / Build for arm64

The Raspberry Pi is arm64; build the image on it directly or cross-compile:

**Option A — build on the Pi (simple, slow):**
```bash
docker build -t portasplit-monitor .
```

**Option B — cross-build on a fast x86 machine and push:**
```bash
docker buildx build --platform linux/arm64 -t portasplit-monitor --load .
docker save portasplit-monitor | ssh pi@<PI_IP> 'docker load'
```

- [ ] Decide which option to use
- [ ] Verify Chromium works on arm64 inside the container:
  ```bash
  docker run --rm portasplit-monitor node -e "const {chromium}=require('playwright'); chromium.launch().then(b=>{console.log('OK');b.close()})"
  ```

---

## 6. Raspberry Pi Setup

- [ ] Install Raspberry Pi OS Lite (64-bit) — use Raspberry Pi Imager
- [ ] Enable SSH in Imager (or create `/boot/ssh` file)
- [ ] Connect via SSH: `ssh pi@<IP>`
- [ ] Update the system:
  ```bash
  sudo apt update && sudo apt upgrade -y
  ```
- [ ] Install Docker:
  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker pi
  ```
  Log out and back in so the group takes effect
- [ ] Install Docker Compose plugin:
  ```bash
  sudo apt install -y docker-compose-plugin
  ```
- [ ] Verify: `docker run --rm hello-world`

---

## 7. Deploy to Raspberry Pi

- [ ] Copy project files to the Pi (or clone from git):
  ```bash
  scp -r . pi@<PI_IP>:~/portasplit-monitor
  # or: git clone <repo> on the Pi
  ```
- [ ] Create `.env` on the Pi with real token and chat ID
- [ ] Build and start:
  ```bash
  docker compose up -d --build
  ```
- [ ] Check logs:
  ```bash
  docker compose logs -f
  ```
- [ ] Verify dashboard is reachable from local network: `http://<PI_IP>:8080`

---

## 8. Auto-start on Boot

Docker's `restart: unless-stopped` handles this automatically once the container has been started at least once. No additional systemd unit needed.

- [ ] Confirm after a Pi reboot: `docker ps` should show the container running

---

## 9. Optional Improvements

- [ ] Add a `/silent` command to the Telegram bot to suppress notifications for N hours
- [ ] Persist last-seen status to a JSON file so restarts don't re-alert on existing availability
- [ ] Add `GET /healthz` endpoint for Docker `HEALTHCHECK`
- [ ] Set up Watchtower for automatic container updates when a new image is pushed
- [ ] Expose the dashboard only on the local network (bind to `192.168.x.x:8080` instead of `0.0.0.0`)
