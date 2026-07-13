/**
 * Cloud Threat Map — backend
 *
 * Serves:
 *   GET /api/attack-paths      -> AWS/Azure privilege-escalation chain data
 *   GET /api/mitre-cloud       -> MITRE ATT&CK Cloud Matrix subset
 *   GET /api/feed              -> live, cloud-filtered feed merged from CISA KEV + NVD
 *
 * The live feed fetch happens server-side specifically to avoid the CORS
 * restrictions you'd hit calling these APIs directly from a browser, and to
 * let us cache results so we're not hammering upstream on every page load.
 *
 * Deploy this as a small Node server, or port the fetchFeed() logic directly
 * into an AWS Lambda / Azure Function handler — see README.md.
 */

const express = require("express");
const path = require("path");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 8787;

app.use(cors());
app.use(express.static(path.join(__dirname, "..", "frontend")));

const attackPaths = require("../data/attack-paths.json");
const mitreCloud = require("../data/mitre-cloud.json");

app.get("/api/attack-paths", (req, res) => res.json(attackPaths));
app.get("/api/mitre-cloud", (req, res) => res.json(mitreCloud));

// ---- Live feed -------------------------------------------------------

const CISA_KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

// Vendor/product substrings that indicate cloud relevance (AWS/Azure/identity
// infra/common cloud-workload software). Extend this list as needed.
const CLOUD_KEYWORDS = [
  "amazon", "aws", "microsoft azure", "azure", "microsoft entra",
  "active directory", "microsoft exchange", "vmware", "citrix",
  "cisco", "fortinet", "okta", "identity", "vpn", "sd-wan",
];

let cache = { timestamp: 0, data: [] };
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

async function fetchFeed() {
  const now = Date.now();
  if (now - cache.timestamp < CACHE_TTL_MS && cache.data.length) {
    return cache.data;
  }

  const resp = await fetch(CISA_KEV_URL);
  if (!resp.ok) throw new Error(`CISA KEV fetch failed: ${resp.status}`);
  const kev = await resp.json();

  const vulnerabilities = (kev.vulnerabilities || [])
    .filter((v) => {
      const hay = `${v.vendorProject} ${v.product} ${v.shortDescription}`.toLowerCase();
      return CLOUD_KEYWORDS.some((kw) => hay.includes(kw));
    })
    .sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded))
    .slice(0, 25)
    .map((v) => ({
      cveID: v.cveID,
      vendor: v.vendorProject,
      product: v.product,
      name: v.vulnerabilityName,
      description: v.shortDescription,
      dateAdded: v.dateAdded,
      dueDate: v.dueDate,
      knownRansomware: v.knownRansomwareCampaignUse,
      source: "CISA KEV",
      link: `https://nvd.nist.gov/vuln/detail/${v.cveID}`,
    }));

  cache = { timestamp: now, data: vulnerabilities };
  return vulnerabilities;
}

app.get("/api/feed", async (req, res) => {
  try {
    const data = await fetchFeed();
    res.json({ updated: new Date(cache.timestamp).toISOString(), count: data.length, items: data });
  } catch (err) {
    console.error(err);
    res.status(502).json({ error: "Failed to fetch live feed", detail: String(err.message || err) });
  }
});

app.listen(PORT, () => {
  console.log(`Cloud Threat Map backend running on http://localhost:${PORT}`);
});
