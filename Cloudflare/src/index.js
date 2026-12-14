
var __defProp = Object.defineProperty;
var __name = (target, value) =>
  __defProp(target, "name", { value, configurable: true });

// src/index.js

var SOURCES = {
  movistar: "https://hayahora.futbol/estado/blocked-movistar.txt",
  digi: "https://hayahora.futbol/estado/blocked-digi.txt",
  vodafone: "https://hayahora.futbol/estado/blocked-vodafone.txt",
  orange: "https://hayahora.futbol/estado/blocked-orange.txt",
  masmovil: "https://hayahora.futbol/estado/blocked-masmovil.txt",
  any: "https://hayahora.futbol/estado/blocked-any.txt"
};

var OPERATORS = [
  "movistar",
  "digi",
  "vodafone",
  "orange",
  "masmovil"
];

var CF_V4 = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22"
];

var CF_V6 = [
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32"
];

function v4(s) {
  const p = s.split(".");
  if (p.length !== 4) return null;

  let n = 0n;

  for (const x of p) {
    if (!/^\d{1,3}$/.test(x) || +x > 255) return null;
    n = (n << 8n) | BigInt(+x);
  }

  return n;
}
__name(v4, "v4");

function v6(s) {
  if (
    !/^[0-9a-f:]+$/i.test(s) ||
    (s.match(/::/g) || []).length > 1
  ) return null;

  const [h, t] = s.split("::");
  const head = h ? h.split(":") : [];
  const tail = t ? t.split(":") : [];
  const miss = 8 - head.length - tail.length;

  if (s.includes("::") ? miss < 1 : miss !== 0) return null;

  const g = [
    ...head,
    ...Array(s.includes("::") ? miss : 0).fill("0"),
    ...tail
  ];

  let n = 0n;

  for (const x of g) {
    if (!/^[0-9a-f]{1,4}$/i.test(x)) return null;
    n = (n << 16n) | BigInt(parseInt(x, 16));
  }

  return n;
}
__name(v6, "v6");

function parseIp(s) {
  if (s.includes(":")) {
    const n = v6(s);
    return n === null ? null : { v: 6, n };
  }

  const n = v4(s);
  return n === null ? null : { v: 4, n };
}
__name(parseIp, "parseIp");

function buildNets(list, v) {
  const total = v === 4 ? 32n : 128n;

  return list.map((c) => {
    const [ip, bits] = c.split("/");
    const base = v === 4 ? v4(ip) : v6(ip);
    const shift = total - BigInt(bits);

    return {
      v,
      prefix: base >> shift,
      shift
    };
  });
}
__name(buildNets, "buildNets");

var NETS = [
  ...buildNets(CF_V4, 4),
  ...buildNets(CF_V6, 6)
];

var isCloudflare = __name(
  ({ v, n }) =>
    NETS.some(
      (x) => x.v === v && (n >> x.shift) === x.prefix
    ),
  "isCloudflare"
);

async function fetchList(url) {
  const r = await fetch(url, {
    cf: { cacheTtl: 0 }
  });

  if (!r.ok) {
    throw new Error(`Fallo ${url}: ${r.status}`);
  }

  const lm = r.headers.get("last-modified");
  const text = await r.text();
  const set = new Map();

  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();

    if (!l || l.startsWith("#")) continue;

    const ip = parseIp(l);

    if (ip) {
      set.set(`${ip.v}:${ip.n}`, ip);
    }
  }

  return {
    ips: set,
    lastModified: lm ? Date.parse(lm) : null,
    text
  };
}
__name(fetchList, "fetchList");

var GH = __name(
  (env) =>
    `https://api.github.com/repos/${env.GH_OWNER}/${env.GH_REPO}/contents/`,
  "GH"
);

var ghHeaders = __name(
  (env) => ({
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    "User-Agent": "cf-worker-laliga-status",
    Accept: "application/vnd.github+json"
  }),
  "ghHeaders"
);

async function getFile(env, path) {
  const r = await fetch(GH(env) + path, {
    headers: ghHeaders(env)
  });

  if (r.status === 404) return null;

  if (!r.ok) {
    throw new Error(`GitHub GET ${path}: ${r.status}`);
  }

  const j = await r.json();

  const bytes = Uint8Array.from(
    atob(j.content.replace(/\n/g, "")),
    (c) => c.charCodeAt(0)
  );

  return {
    sha: j.sha,
    text: new TextDecoder().decode(bytes)
  };
}
__name(getFile, "getFile");

function toB64(str) {
  const b = new TextEncoder().encode(str);
  let s = "";

  for (let i = 0; i < b.length; i += 32768) {
    s += String.fromCharCode(...b.subarray(i, i + 32768));
  }

  return btoa(s);
}
__name(toB64, "toB64");

async function putFile(env, path, content, sha, message) {
  const r = await fetch(GH(env) + path, {
    method: "PUT",
    headers: ghHeaders(env),
    body: JSON.stringify({
      message,
      content: toB64(content),
      sha,
      branch: env.GH_BRANCH || void 0
    })
  });

  if (!r.ok) {
    throw new Error(
      `GitHub PUT ${path}: ${r.status} ${await r.text()}`
    );
  }
}
__name(putFile, "putFile");

// Sincronización de los TXT originales en GitHub

async function syncSourceFiles(env, data) {
  for (const [name, source] of Object.entries(data)) {
    const path = `blocked-${name}.txt`;

    const existing = await getFile(env, path);

    // Evitar commits innecesarios
    if (existing && existing.text === source.text) {
      continue;
    }

    await putFile(
      env,
      path,
      source.text,
      existing?.sha,
      `update ${path}`
    );
  }
}
__name(syncSourceFiles, "syncSourceFiles");

// Ejecución principal

async function run(env) {
  const threshold = +(env.CLOUDFLARE_IP_THRESHOLD ?? 10);
  const needed = +(env.CONSECUTIVE_READS ?? 3);
  const minOps = +(env.MIN_OPERATORS ?? 3);

  const names = Object.keys(SOURCES);

  const res = await Promise.all(
    names.map((n) => fetchList(SOURCES[n]))
  );

  const data = Object.fromEntries(
    names.map((n, i) => [n, res[i]])
  );

  // Sincronizar los seis TXT originales en GitHub
  await syncSourceFiles(env, data);

  const opCount = new Map();
  const cfAll = new Set();

  for (const n of names) {
    for (const [k, ip] of data[n].ips) {
      if (!isCloudflare(ip)) continue;

      cfAll.add(k);

      if (OPERATORS.includes(n)) {
        opCount.set(k, (opCount.get(k) || 0) + 1);
      }
    }
  }

  const cloudflareBlockedIps = cfAll.size;

  const widelyBlockedIps = [
    ...opCount.values()
  ].filter((c) => c >= minOps).length;

  const observedState =
    widelyBlockedIps >= threshold
      ? "blocked"
      : "unblocked";

  const stamps = res
    .map((r) => r.lastModified)
    .filter(Boolean);

  const feedMs = stamps.length
    ? Math.max(...stamps)
    : Date.now();

  const feedLastUpdate = new Date(feedMs).toISOString();

  const jsonFile = await getFile(env, "laliga_status.json");
  const txtFile = await getFile(env, "laliga_status.txt");

  const prev = jsonFile
    ? JSON.parse(jsonFile.text)
    : null;

  const nowMs = Math.floor(Date.now() / 1e3) * 1e3;

  let {
    state,
    lastChangeAt,
    lastChangeEpoch,
    pendingState,
    pendingCount
  } = prev ?? {};

  if (!prev) {
    state = observedState;
    lastChangeAt = new Date(nowMs).toISOString();
    lastChangeEpoch = nowMs / 1e3;
    pendingState = null;
    pendingCount = 0;

  } else if (observedState === state) {
    pendingState = null;
    pendingCount = 0;

  } else {
    pendingCount =
      pendingState === observedState
        ? pendingCount + 1
        : 1;

    pendingState = observedState;

    if (pendingCount >= needed) {
      state = observedState;
      lastChangeAt = new Date(nowMs).toISOString();
      lastChangeEpoch = nowMs / 1e3;
      pendingState = null;
      pendingCount = 0;
    }
  }

  const out = {
    lastChangeAt,
    lastChangeEpoch,
    isBlocked: state === "blocked",
    state,
    observedState,
    cloudflareBlockedIps,
    widelyBlockedIps,
    feedLastUpdate,
    pendingState,
    pendingCount
  };

  const outTxt = state + "\n";

  const strip = __name(
    (o) =>
      JSON.stringify({
        ...o,
        feedLastUpdate: null
      }),
    "strip"
  );

  const jsonChanged =
    !prev || strip(prev) !== strip(out);

  const txtChanged =
    !txtFile || txtFile.text !== outTxt;

  const msg =
    `laliga_status: ${state} (observed ${observedState}, ${widelyBlockedIps} IPs)`;

  if (jsonChanged) {
    await putFile(
      env,
      "laliga_status.json",
      JSON.stringify(out, null, 2) + "\n",
      jsonFile?.sha,
      msg
    );
  }

  if (txtChanged) {
    await putFile(
      env,
      "laliga_status.txt",
      outTxt,
      txtFile?.sha,
      msg
    );
  }
}
__name(run, "run");

// Cloudflare Worker

var index_default = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env));
  }
};

export {
  index_default as default
};

//# sourceMappingURL=index.js.map
