# Google Cloud Run Deployment Guide (SignalBridge)

> **Important:** This guide documents the production deployment architecture and exact manual commands. No GCP resources have been provisioned or billed.

## 1. Recommended Minimal Cloud Run Architecture

Based on the actual Phase 1–3 implementation, SignalBridge requires **2 Cloud Run services** and **1 external MongoDB database**:

| Component                          | Cloud Run Service?          | Rationale                                                                                                         |
| ---------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Express API (`apps/api`)**       | Yes (`signalbridge-api`)    | Serves `/api/v1/*`, `/health/live`, `/health/ready`, Google OIDC callbacks, and event ingestion                   |
| **React Frontend (`apps/web`)**    | Yes (`signalbridge-web`)    | Static Vite bundle served by `nginxinc/nginx-unprivileged` on `${PORT}`                                           |
| **External MongoDB (e.g., Atlas)** | External (not in Cloud Run) | Stateful database; Cloud Run containers are ephemeral                                                             |
| **Worker (`apps/worker`)**         | **No (not needed yet)**     | Currently a Phase 1 boundary with zero registered queue processors                                                |
| **Redis / GCP Pub/Sub**            | **No (not needed yet)**     | `REDIS_URL` is optional in `apps/api`; `LocalInProcessEventPublisher` handles Phase 3 event processing in-process |

## 2. Container Readiness Summary

- **API (`apps/api/Dockerfile`):** Multi-stage `node:22-alpine` build; honors Cloud Run's injected `PORT` (fallback `API_PORT`), binds `API_HOST=0.0.0.0`, runs as non-root `node` user, handles `SIGINT`/`SIGTERM` graceful shutdown.
- **Web (`apps/web/Dockerfile` + `apps/web/nginx.conf.template`):** Multi-stage build using `nginxinc/nginx-unprivileged:1.27-alpine` (non-root UID `101`), listens on `${PORT}`, serves SPA fallback (`try_files $uri $uri/ /index.html`) and `/healthz`.
- **Hygiene:** `.dockerignore` and `.gcloudignore` exclude `.env`, `.env.*`, `node_modules`, `.git`, `dist`, and `coverage`.

## 3. Cost & Resource Safety

- **Cloud Run (`min-instances=0`):** Scales to zero when idle. Requests are billed per vCPU-second, GiB-second, and request count beyond the monthly Cloud Run free tier.
- **Recommended initial limits:**
  - `signalbridge-api`: `1 vCPU`, `512 MiB` memory, `min-instances=0`, `max-instances=3`, `concurrency=80`.
  - `signalbridge-web`: `1 vCPU`, `256 MiB` memory, `min-instances=0`, `max-instances=2`, `concurrency=80`.
- **Artifact Registry & Cloud Build:** Storage above `0.5 GB` and build minutes beyond the daily free tier incur small usage charges.
- **Secret Manager:** Billed per active secret version and access operations beyond the free tier.
- **MongoDB Atlas:** M0 free tier works for initial staging/demo; production workloads should use a dedicated tier with IP/VPC peering and backups.
- **Set a GCP Budget Alert** in Cloud Billing before deploying.

## 4. Service Accounts & Least-Privilege IAM

Create a dedicated runtime service account for the API instead of using the default Compute Engine service account:

```bash
export PROJECT_ID="<your-gcp-project-id>"
export REGION="us-central1"

gcloud iam service-accounts create signalbridge-api-sa \
  --project="${PROJECT_ID}" \
  --display-name="SignalBridge API Runtime"
```

Grant **only** `roles/secretmanager.secretAccessor` on the specific secrets needed by `signalbridge-api` (do **not** grant project-wide `Editor`/`Owner` or `secretmanager.admin`).

## 5. Secrets & Environment Variables

### Store in Google Secret Manager (Never in Plain Env Vars or Git)

- `signalbridge-mongodb-uri`: `mongodb+srv://<user>:<password>@<cluster-host>/signalbridge?retryWrites=true&w=majority`
- `signalbridge-jwt-access-secret`: 48+ random bytes (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`)
- `signalbridge-google-client-secret`: Google OAuth Client Secret (if enabling Sign in with Google)

### Non-Secret Environment Variables (`signalbridge-api`)

- `NODE_ENV=production`
- `API_HOST=0.0.0.0` (Cloud Run injects `PORT=8080`)
- `TRUST_PROXY=true` (required behind Cloud Run's load balancer for `express-rate-limit` and client IP)
- `CORS_ORIGIN=https://<your-web-service-url>`
- `WEB_ORIGIN=https://<your-web-service-url>`
- `API_ORIGIN=https://<your-api-service-url>`
- `COOKIE_SECURE=true`
- `COOKIE_SAME_SITE=none` _(required when `signalbridge-web` and `signalbridge-api` are on different `*.run.app` origins so `sb_refresh_token` and `sb_csrf_token` cookies are sent cross-origin; use `lax` if routed behind a single custom domain)_
- `GOOGLE_CLIENT_ID=<your-google-client-id>` (optional)
- `GOOGLE_CALLBACK_URL=https://<your-api-service-url>/api/v1/auth/google/callback` (optional)
- `EVENT_ADAPTER=local`

### Build-Time Variables (`signalbridge-web`)

- `VITE_APP_NAME=SignalBridge`
- `VITE_API_BASE_URL=https://<your-api-service-url>/api/v1`

## 6. Google OAuth Production Configuration

In Google Cloud Console (**APIs & Services → Credentials → OAuth 2.0 Client ID**):

- **Authorized JavaScript origins:** `https://<your-web-service-url>`
- **Authorized redirect URI:** `https://<your-api-service-url>/api/v1/auth/google/callback`

## 7. Exact Manual Deployment Steps

### Step 1: Enable Required APIs & Create Artifact Registry

```bash
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com --project="${PROJECT_ID}"

gcloud artifacts repositories create signalbridge \
  --repository-format=docker \
  --location="${REGION}" \
  --project="${PROJECT_ID}"
```

### Step 2: Create Secrets & Grant Least-Privilege Access

```bash
printf '%s' "<mongodb-srv-uri>" | gcloud secrets create signalbridge-mongodb-uri --data-file=- --project="${PROJECT_ID}"
printf '%s' "<jwt-access-secret>" | gcloud secrets create signalbridge-jwt-access-secret --data-file=- --project="${PROJECT_ID}"
printf '%s' "<google-client-secret>" | gcloud secrets create signalbridge-google-client-secret --data-file=- --project="${PROJECT_ID}"

for SECRET in signalbridge-mongodb-uri signalbridge-jwt-access-secret signalbridge-google-client-secret; do
  gcloud secrets add-iam-policy-binding "${SECRET}" \
    --member="serviceAccount:signalbridge-api-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
    --role="roles/secretmanager.secretAccessor" \
    --project="${PROJECT_ID}"
done
```

### Step 3: Build & Push `signalbridge-api`, then Deploy

```bash
gcloud builds submit \
  --config=cloudbuild.yaml \
  --substitutions="_REGION=${REGION},_AR_REPO=signalbridge,_VITE_API_BASE_URL=/api/v1" \
  --project="${PROJECT_ID}"

gcloud run deploy signalbridge-api \
  --image="${REGION}-docker.pkg.dev/${PROJECT_ID}/signalbridge/signalbridge-api:latest" \
  --region="${REGION}" \
  --platform=managed \
  --allow-unauthenticated \
  --service-account="signalbridge-api-sa@${PROJECT_ID}.iam.gserviceaccount.com" \
  --cpu=1 --memory=512Mi --min-instances=0 --max-instances=3 \
  --set-env-vars="NODE_ENV=production,API_HOST=0.0.0.0,TRUST_PROXY=true,COOKIE_SECURE=true,COOKIE_SAME_SITE=none,EVENT_ADAPTER=local" \
  --set-secrets="MONGODB_URI=signalbridge-mongodb-uri:latest,JWT_ACCESS_SECRET=signalbridge-jwt-access-secret:latest,GOOGLE_CLIENT_SECRET=signalbridge-google-client-secret:latest" \
  --project="${PROJECT_ID}"
```

### Step 4: Retrieve API URL, Rebuild `signalbridge-web`, and Deploy Both with Final Origins

```bash
export API_URL=$(gcloud run services describe signalbridge-api --region="${REGION}" --project="${PROJECT_ID}" --format='value(status.url)')

gcloud builds submit \
  --config=cloudbuild.yaml \
  --substitutions="_REGION=${REGION},_AR_REPO=signalbridge,_VITE_API_BASE_URL=${API_URL}/api/v1" \
  --project="${PROJECT_ID}"

gcloud run deploy signalbridge-web \
  --image="${REGION}-docker.pkg.dev/${PROJECT_ID}/signalbridge/signalbridge-web:latest" \
  --region="${REGION}" \
  --platform=managed \
  --allow-unauthenticated \
  --cpu=1 --memory=256Mi --min-instances=0 --max-instances=2 \
  --project="${PROJECT_ID}"

export WEB_URL=$(gcloud run services describe signalbridge-web --region="${REGION}" --project="${PROJECT_ID}" --format='value(status.url)')

gcloud run services update signalbridge-api \
  --region="${REGION}" \
  --update-env-vars="CORS_ORIGIN=${WEB_URL},WEB_ORIGIN=${WEB_URL},API_ORIGIN=${API_URL},GOOGLE_CLIENT_ID=<your-google-client-id>,GOOGLE_CALLBACK_URL=${API_URL}/api/v1/auth/google/callback" \
  --project="${PROJECT_ID}"
```
