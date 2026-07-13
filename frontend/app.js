// ---------- Tab switching ----------
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`panel-${tab.dataset.tab}`).classList.add("active");
  });
});

// ---------- Data fetch ----------
// Attack paths and MITRE data are static JSON shipped alongside the site
// (no backend needed for these — only the live feed needs a server, since
// only that call needs to dodge browser CORS on an external API).
async function fetchStatic(staticPath) {
  const r = await fetch(staticPath);
  return await r.json();
}

let attackPaths = { aws: [], azure: [] };
let currentCloud = "aws";
let selectedPathId = null;

// ---------- Attack path rendering ----------
function renderPathsList() {
  const list = document.getElementById("pathsList");
  const paths = attackPaths[currentCloud] || [];
  list.innerHTML = "";
  paths.forEach((p) => {
    const card = document.createElement("div");
    card.className = "path-card" + (p.id === selectedPathId ? " selected" : "");
    card.innerHTML = `
      <span class="severity-badge ${p.severity}">${p.severity}</span>
      <h3>${p.title}</h3>
      <p>${p.summary.slice(0, 90)}…</p>
    `;
    card.addEventListener("click", () => {
      selectedPathId = p.id;
      renderPathsList();
      renderPathDetail(p);
    });
    list.appendChild(card);
  });
}

function chainSVG(nodes, edges) {
  const boxW = 190, boxH = 46, gapY = 70, padX = 20, padY = 20;
  const positions = {};
  nodes.forEach((n, i) => {
    positions[n.id] = { x: padX, y: padY + i * gapY };
  });
  const height = padY * 2 + (nodes.length - 1) * gapY + boxH;
  const width = boxW + padX * 2;

  let svg = `<svg viewBox="0 0 ${width} ${height}" width="100%" style="max-width:520px">`;

  // edges first (behind nodes)
  edges.forEach(([fromId, toId]) => {
    const a = positions[fromId], b = positions[toId];
    const x = a.x + boxW / 2;
    const y1 = a.y + boxH;
    const y2 = b.y;
    svg += `<path class="chain-edge" d="M ${x} ${y1} L ${x} ${y2}" />`;
    svg += `<path class="chain-pulse" d="M ${x} ${y1} L ${x} ${y2}" />`;
  });

  nodes.forEach((n) => {
    const pos = positions[n.id];
    const isImpact = n.type === "impact";
    svg += `
      <g>
        <rect class="chain-node-box ${isImpact ? "impact" : ""}" x="${pos.x}" y="${pos.y}" width="${boxW}" height="${boxH}" rx="8" />
        <foreignObject x="${pos.x + 10}" y="${pos.y}" width="${boxW - 20}" height="${boxH}">
          <div xmlns="http://www.w3.org/1999/xhtml" style="display:flex;align-items:center;height:100%;font-family:'JetBrains Mono',monospace;font-size:10.5px;color:${isImpact ? "#FF4757" : "#E6EDF3"};line-height:1.3;">${n.label}</div>
        </foreignObject>
      </g>`;
  });

  svg += `</svg>`;
  return svg;
}

function renderPathDetail(p) {
  const detail = document.getElementById("pathDetail");
  detail.innerHTML = `
    <h3 class="detail-title">${p.title}</h3>
    <p class="detail-summary">${p.summary}</p>
    <div class="mitre-tags">
      ${p.mitre.map((m) => `<span class="mitre-tag">${m}</span>`).join("")}
    </div>
    <div class="chain-svg-wrap">${chainSVG(p.nodes, p.edges)}</div>
    <div class="remediation">
      <h4>Remediation</h4>
      <ul>${p.remediation.map((r) => `<li>${r}</li>`).join("")}</ul>
    </div>
  `;
}

document.querySelectorAll(".cloud-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".cloud-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    currentCloud = btn.dataset.cloud;
    selectedPathId = null;
    renderPathsList();
    document.getElementById("pathDetail").innerHTML = `<div class="empty-state">Select an attack path to trace the chain.</div>`;
  });
});

// ---------- MITRE matrix ----------
function renderMatrix(techniques) {
  const grid = document.getElementById("matrixGrid");
  grid.innerHTML = "";
  techniques.forEach((t) => {
    const card = document.createElement("div");
    card.className = "technique-card";
    card.innerHTML = `
      <div class="technique-tactic">${t.tactic}</div>
      <div class="technique-id">${t.id}</div>
      <div class="technique-name">${t.name}</div>
      <p class="technique-desc">${t.desc}</p>
      <div class="technique-clouds">
        ${t.clouds.map((c) => `<span class="cloud-chip ${c}">${c.toUpperCase()}</span>`).join("")}
      </div>
    `;
    grid.appendChild(card);
  });
}

// ---------- Live feed ----------
function severityFromDays(dateAdded) {
  const days = (Date.now() - new Date(dateAdded).getTime()) / 86400000;
  return days < 14 ? "critical" : "high";
}

async function loadFeed() {
  const statusDot = document.querySelector(".pulse-dot");
  const statusText = document.getElementById("feedStatusText");
  const list = document.getElementById("feedList");

  if (!window.FEED_URL) {
    statusText.textContent = "Live feed not configured";
    list.innerHTML = `<div class="error-state">
      Set window.FEED_URL in config.js to your deployed Lambda Function URL — see DEPLOY.md step 3.
    </div>`;
    return;
  }

  try {
    const res = await fetch(window.FEED_URL);
    if (!res.ok) throw new Error("feed api unavailable");
    const data = await res.json();
    statusDot.classList.add("ok");
    statusText.textContent = `Live · ${data.count} cloud-relevant KEV entries · updated ${new Date(data.updated).toLocaleTimeString()}`;
    if (!data.items.length) {
      list.innerHTML = `<div class="empty-state">No cloud-relevant entries in the current KEV window.</div>`;
      return;
    }
    list.innerHTML = data.items
      .map(
        (v) => `
      <div class="feed-item">
        <div>
          <div class="feed-cve">${v.cveID}</div>
          <div class="feed-date">Added ${v.dateAdded}</div>
        </div>
        <div>
          <div class="feed-vendor">${v.vendor} — ${v.product}</div>
          <div class="feed-name">${v.name}</div>
          <p class="feed-desc">${v.description}</p>
          ${v.knownRansomware && v.knownRansomware !== "Unknown" ? `<div class="ransomware-flag">⚠ Known ransomware use: ${v.knownRansomware}</div>` : ""}
        </div>
        <a class="feed-link" href="${v.link}" target="_blank" rel="noopener">NVD ↗</a>
      </div>`
      )
      .join("");
  } catch (err) {
    statusText.textContent = "Live feed unreachable";
    list.innerHTML = `<div class="error-state">
      Couldn't reach the Lambda Function URL. Check it's deployed and CORS is enabled — see DEPLOY.md.
    </div>`;
  }
}

// ---------- Init ----------
(async function init() {
  attackPaths = await fetchStatic("./data/attack-paths.json");
  renderPathsList();

  const mitre = await fetchStatic("./data/mitre-cloud.json");
  renderMatrix(mitre);

  loadFeed();
  setInterval(loadFeed, 15 * 60 * 1000);
})();
