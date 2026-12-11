# Deploying for testers

The app runs in two places:

| Part | Where | Address |
|---|---|---|
| Frontend (React) | **Vercel** (free) | `https://<project>.vercel.app` |
| Backend, Keycloak, MySQL | **one small Linux server**, in Docker | `https://<server>/api`, `https://<server>/auth` |

On the server, [Caddy](https://caddyserver.com) sits in front of the backend and Keycloak. It gets and renews a free HTTPS certificate on its own.

The server needs **about 1.3 GB of memory**, measured on a full local run. A 2 GB server is enough with the 2 GB swap file that `server-setup.sh` adds.

The steps below use **Azure for Students**: $100 of credit, no credit card, sign up with a university email. Any Ubuntu server with a public IP works the same way from step 3 on.

---

## 1. Create the server (Azure portal)

1. Sign up at <https://azure.microsoft.com/free/students> with your university email.
2. In <https://portal.azure.com>: **Create a resource → Virtual machine**.
   - **Region:** Southeast Asia (closest to Thailand)
   - **Image:** Ubuntu Server 24.04 LTS (x64)
   - **Size:** **B1ms** (1 vCPU, 2 GB). Roughly US$15–20/month including the disk, so the credit lasts around 5 months. Check the price the portal shows.
   - **Authentication:** SSH public key, username `azureuser`, "Generate new key pair". Download the `.pem` file when asked and keep it safe: it's the only way in.
   - **Inbound ports:** allow **SSH (22), HTTP (80), HTTPS (443)**.
3. When it's created: open the VM → **Overview → DNS name → Configure**. Enter a label such as `aitcg-demo` and save. The server's address is now
   `aitcg-demo.southeastasia.cloudapp.azure.com`. This is **SERVER_HOST**.

To save credit when nobody is testing, **Stop** the VM in the portal: a stopped VM costs only its disk. Start it again before a test session. Everything comes back up by itself, though Keycloak takes a few minutes.

## 2. Put the frontend on Vercel

From `frontend/`, with your SERVER_HOST:

```bash
npx vercel login                     # once; opens the browser
npx vercel link                      # create the project, e.g. "ai-test-case-generator"
npx vercel env add VITE_API_URL production        # https://SERVER_HOST
npx vercel env add VITE_KEYCLOAK_URL production   # https://SERVER_HOST/auth
npx vercel --prod                    # build and publish
```

The last command prints the address, e.g. `https://ai-test-case-generator.vercel.app`. This is **FRONTEND_URL**.

`frontend/vercel.json` sends every path to the app, so refreshing a page such as `/projects/3` works.

## 3. Copy the project to the server

From the project folder on Windows (PowerShell). `tar` and `scp` are built into Windows:

```powershell
tar --exclude=node_modules --exclude=.env --exclude=dist --exclude=uploads -czf $env:TEMP\app.tgz .
scp -i C:\path\to\key.pem $env:TEMP\app.tgz azureuser@SERVER_HOST:~
ssh -i C:\path\to\key.pem azureuser@SERVER_HOST "mkdir -p app && tar -xzf app.tgz -C app"
```

## 4. Start it on the server

```bash
ssh -i C:\path\to\key.pem azureuser@SERVER_HOST
cd app
sudo bash deploy/server-setup.sh     # once: Docker + swap
exit                                 # log out and back in so docker works without sudo
```

Back on the server:

```bash
cd app
cp deploy/.env.example deploy/.env
nano deploy/.env                     # fill in; passwords from: openssl rand -hex 16
bash deploy/start.sh
```

`start.sh` builds and starts everything, then sets Keycloak to accept logins from FRONTEND_URL. Keycloak's first start takes a few minutes. When it prints **Done**, open FRONTEND_URL and register an account.

Keep `deploy/.env` private: it holds the database and Keycloak admin passwords and the AI keys.

## Updating after a code change

- **Frontend:** `npx vercel --prod` from `frontend/`.
- **Backend:** repeat step 3, then on the server `bash deploy/start.sh`. Database migrations run automatically when the backend starts.
- **Server address or Vercel address changed:** update `deploy/.env` (and the Vercel variables if SERVER_HOST changed, then `npx vercel --prod`), then `bash deploy/start.sh`.

## Good to know

- **AI limits:** a free OpenRouter key allows about **50 AI requests a day for everyone together**. For a group of testers, also set `GEMINI_API_KEY` (free) or add $10 of OpenRouter credits (1,000 a day). See [docs/ai-providers.md](../docs/ai-providers.md). Free models may log prompts: tell testers not to paste confidential requirements.
- **"Continue with Google"** needs a Google OAuth client (Google Cloud Console → Google Auth Platform → Clients, type "Web application") with this authorized redirect URI: `https://SERVER_HOST/auth/realms/ai-test-case-generator/broker/google/endpoint`. Put its secret in `GOOGLE_CLIENT_SECRET` in `deploy/.env`. If it isn't the team's client from `keycloak/realm/`, also put its ID in `GOOGLE_CLIENT_ID`. Then run `bash deploy/start.sh`. While the Google app is in "Testing" mode, only accounts listed under **Audience → Test users** can log in; **Publish app** opens it to everyone. Email + password registration works without any of this.
- **Keycloak admin console:** `https://SERVER_HOST/auth/admin`, user `admin`, password `KC_ADMIN_PASSWORD`. That password is only used on Keycloak's first start; to change it later, use the console.
- **Logs:** on the server, `cd app/deploy && docker compose logs -f backend`, or `keycloak`, `caddy`, `mysql`.
- **Data** (database, uploaded screenshots, certificates) lives in Docker volumes and survives restarts and updates. `docker compose down -v` deletes it.
