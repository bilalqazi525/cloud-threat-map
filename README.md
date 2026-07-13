# Cloud Threat Map

An interactive site mapping real AWS and Azure privilege-escalation attack paths,
a curated MITRE ATT&CK Cloud Matrix, and a **live** feed of cloud-relevant
entries from the CISA Known Exploited Vulnerabilities (KEV) catalog.

- `frontend/` — static HTML/CSS/JS (no build step required)
- `backend/` — small Express server that fetches CISA KEV server-side (avoids
  browser CORS) and serves the attack-path/MITRE data as an API
- `data/` — the attack-path and MITRE technique data, as JSON
- `terraform/` — optional IaC for AWS static hosting (S3 + CloudFront, OAC-secured)

The frontend works two ways: attack paths + MITRE matrix always work (static
JSON in `frontend/data/`), the live feed needs either the local Express
server or the deployed Lambda function pointed to in `frontend/config.js`.

## Run it locally (quick check before deploying)

```bash
cd backend
npm install
npm start
# open http://localhost:8787
```

This runs the Express version of the feed fetcher, useful for local
testing. Production deployment uses the Lambda version instead
(`backend/lambda/feed-handler.js`, same logic, no server to manage).

## Deploy for real — see DEPLOY.md

**DEPLOY.md has the full, copy-pasteable AWS CLI walkthrough**: Lambda
Function URL for the live feed, plus S3/CloudFront (via the included
Terraform) for the static site. Start there.

## Deploy on Azure

**Frontend + backend together (simplest):** Azure Static Web Apps supports a
paired Azure Functions backend automatically.

```bash
az staticwebapp create \
  --name cloud-threat-map \
  --resource-group <your-rg> \
  --source . \
  --location "eastus2" \
  --branch main \
  --app-location "frontend" \
  --api-location "backend" \
  --output-location "frontend"
```

Static Web Apps expects the backend as Azure Functions rather than a
long-running Express server — wrap `fetchFeed()` in an HTTP-triggered
function (`api/feed/index.js`) following the [Azure Functions Node.js
guide](https://learn.microsoft.com/azure/azure-functions/functions-reference-node).

## Extending this project

Good next steps if you want to keep building on this for interviews:
- Swap the in-memory cache for DynamoDB/Cosmos DB so the feed survives cold starts
- Add an NVD API integration (`nvd.nist.gov/developers/vulnerabilities`) for CVEs not yet in KEV
- Add a GCP tab to the attack-path/MITRE data for full multi-cloud coverage
- Wire up CloudWatch/Azure Monitor dashboards on your own deployment and screenshot them for your portfolio write-up — deploying this *securely* on real cloud infra is itself worth describing in an interview
