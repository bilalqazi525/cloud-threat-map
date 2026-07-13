/**
 * Lambda handler for GET /  (invoked via a Lambda Function URL)
 * Fetches CISA KEV, filters for cloud/identity-relevant entries, returns JSON.
 * Deployed standalone (see ../../DEPLOY.md) — no Express, no API Gateway.
 */

const CISA_KEV_URL =
  "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

const CLOUD_KEYWORDS = [
  "amazon", "aws", "microsoft azure", "azure", "microsoft entra",
  "active directory", "microsoft exchange", "vmware", "citrix",
  "cisco", "fortinet", "okta", "identity", "vpn", "sd-wan",
];

// Lambda execution environments can be reused between invocations, so this
// cache persists across warm starts and saves us refetching every request.
let cache = { timestamp: 0, data: [] };
const CACHE_TTL_MS = 15 * 60 * 1000;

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

exports.handler = async () => {
  const corsHeaders = {
    "Content-Type": "application/json",
    // Function URL CORS config (see DEPLOY.md) handles this too, but setting
    // it here as well is a harmless belt-and-braces move.
    "Access-Control-Allow-Origin": "*",
  };

  try {
    const data = await fetchFeed();
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({
        updated: new Date(cache.timestamp).toISOString(),
        count: data.length,
        items: data,
      }),
    };
  } catch (err) {
    return {
      statusCode: 502,
      headers: corsHeaders,
      body: JSON.stringify({ error: "Failed to fetch live feed", detail: String(err.message || err) }),
    };
  }
};
