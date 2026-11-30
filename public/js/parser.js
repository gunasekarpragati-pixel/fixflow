/* ------------------------------------------------------------------ *
 *  FixCall – rule-based request parser                                *
 *  Handles English / Tamil / Hindi / Tanglish keywords               *
 * ------------------------------------------------------------------ */

const TRADE_KEYWORDS = {
  'AC mechanic':   ['ac', 'a.c', 'cooling', 'aagala', 'air condition', 'aircon',
                    'cold', 'chill', 'heat', 'ac mechanic', 'ac repair', 'ac not',
                    'aagathu', 'kuruchikala'],
  'Electrician':   ['கரண்ட் இல்லை', 'கரண்ட்', 'இல்லை',
                    'current ella', 'current ilaa', 'karant illa', 'karant',
                    'current', 'power', 'light', 'fan', 'switch', 'bulb', 'socket',
                    'wire', 'electric', 'short circuit', 'tripping', 'trip',
                    'fuse', 'voltage', 'shock', 'wireman'],
  'Plumber':       ['தண்ணி', 'தண்ணீர்',
                    'thanni', 'water', 'leak', 'tap', 'pipe', 'paani', 'drain',
                    'flush', 'toilet', 'bathroom', 'shower', 'pump', 'water leak',
                    'clog', 'blocked', 'overflow', 'pipeline', 'geyser'],
  'Carpenter':     ['door', 'cupboard', 'furniture', 'window', 'almirah', 'shelf',
                    'rack', 'wood', 'lock', 'hinge', 'wardrobe', 'table', 'chair',
                    'cot', 'bed', 'carpenter'],
  'Housekeeping':  ['cleaning', 'clean', 'sweep', 'room ready', 'mop', 'dust',
                    'dirty', 'garbage', 'trash', 'housekeeping', 'bathroom clean',
                    'swachh', 'tidy', 'sanitise', 'sanitize'],
  'Security':      ['wifi', 'wi-fi', 'internet', 'cctv', 'camera', 'router',
                    'network', 'broadband', 'connection', 'signal', 'net down',
                    'camera not working', 'cctv down']
};

// Human-readable issue description keyed by matched keyword
const ISSUE_DESCRIPTIONS = {
  'AC mechanic': {
    default: 'AC not working',
    cooling: 'AC not cooling', aagala: 'AC not cooling', 'ac not': 'AC not working',
    'air condition': 'AC not cooling', aircon: 'AC not cooling',
    heat: 'AC overheating', cold: 'AC not cooling', chill: 'AC not cooling',
    aagathu: 'AC not working', kuruchikala: 'AC not cooling'
  },
  'Electrician': {
    default: 'Electrical issue',
    'கரண்ட் இல்லை': 'No power / current issue', 'கரண்ட்': 'No power / current issue',
    'இல்லை': 'No power / current issue',
    'current ella': 'No power / current issue', 'current ilaa': 'No power / current issue',
    'karant illa': 'No power / current issue', karant: 'No power / current issue',
    current: 'No power / current issue', power: 'Power not working',
    light: 'Light not working', fan: 'Fan not working', switch: 'Switch problem',
    bulb: 'Bulb needs replacing', socket: 'Socket not working',
    trip: 'Circuit tripping', tripping: 'Circuit tripping',
    'short circuit': 'Short circuit', fuse: 'Fuse blown', shock: 'Electrical shock'
  },
  'Plumber': {
    default: 'Plumbing issue',
    'தண்ணி': 'No water supply', 'தண்ணீர்': 'No water supply',
    thanni: 'No water supply', water: 'Water issue', leak: 'Water leaking',
    tap: 'Tap problem', pipe: 'Pipe issue', paani: 'No water supply',
    drain: 'Drain blocked', flush: 'Flush not working', toilet: 'Toilet blocked',
    shower: 'Shower not working', pump: 'Pump not working', geyser: 'Geyser issue',
    overflow: 'Water overflowing', clog: 'Drain clogged', blocked: 'Drain blocked'
  },
  'Carpenter': {
    default: 'Carpentry issue',
    door: 'Door not closing / broken', cupboard: 'Cupboard issue',
    window: 'Window broken', lock: 'Lock broken', hinge: 'Hinge broken',
    furniture: 'Furniture needs repair', wardrobe: 'Wardrobe issue',
    shelf: 'Shelf broken', almirah: 'Almirah issue'
  },
  'Housekeeping': {
    default: 'Room needs cleaning',
    cleaning: 'Room needs cleaning', clean: 'Room needs cleaning',
    sweep: 'Floor needs sweeping', 'room ready': 'Room needs to be made ready',
    mop: 'Floor needs mopping', dust: 'Needs dusting',
    dirty: 'Room is dirty', garbage: 'Garbage removal', trash: 'Trash removal'
  },
  'Security': {
    default: 'Security / network issue',
    wifi: 'Wi-Fi not working', 'wi-fi': 'Wi-Fi not working',
    internet: 'Internet down', cctv: 'CCTV not working', camera: 'Camera not working',
    router: 'Router issue', network: 'Network down', broadband: 'Broadband down',
    signal: 'Poor signal', 'net down': 'Internet down'
  }
};

const TIME_TOKENS = {
  today:    ['today', 'inniki', 'aaj', 'ippo', 'now', 'right now', 'immediately'],
  tomorrow: ['நாளைக்கு', 'நாளை',
             'tomorrow', 'naalaiku', 'nalaiku', 'nalaiki', 'kal', 'next day',
             'naale', 'nale'],
  morning:  ['morning', 'subah', 'kalai', 'காலை', 'صبح'],
  evening:  ['evening', 'maalai', 'shaam', 'maalai', 'afternoon', 'sanje']
};

const URGENCY_TOKENS = [
  'உடனே', 'உடனடியாக',
  'urgent', 'emergency', 'udane', 'jaldi', 'immediately', 'asap',
  'right now', 'now only', 'ipovey', 'ipove'
];

function detectBuilding(lower) {
  // 1. Exact match
  for (const b of DATA.buildings) {
    if (lower.includes(b.toLowerCase())) return { building: b, fuzzy: false };
  }
  // 2. Alias map
  for (const [alias, building] of Object.entries(DATA.buildingAliases)) {
    if (lower.includes(alias)) return { building, fuzzy: false };
  }
  // 3. Levenshtein-based fuzzy (up to distance 2 on 5+ char tokens)
  const words = lower.split(/\s+/);
  let best = null, bestDist = 3;
  for (const word of words) {
    if (word.length < 4) continue;
    for (const b of DATA.buildings) {
      const dist = levenshtein(word, b.toLowerCase());
      if (dist < bestDist) { bestDist = dist; best = b; }
    }
  }
  if (best) return { building: best, fuzzy: true };
  return { building: null, fuzzy: false };
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0)
  );
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
  return dp[m][n];
}

function detectRoom(lower) {
  const m = lower.match(/room\s*no?\.?\s*(\d+)|#\s*(\d+)|room\s*(\d+)|(\d+)\s*(?:number|num|no)\s*room/i)
         || lower.match(/\b(\d{1,4})\b/);
  if (!m) return null;
  return m[1] || m[2] || m[3] || m[4];
}

function detectTrade(lower) {
  for (const [trade, keywords] of Object.entries(TRADE_KEYWORDS)) {
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        const descs = ISSUE_DESCRIPTIONS[trade] || {};
        const issueDesc = descs[kw] || descs.default || trade;
        return { trade, issueDesc };
      }
    }
  }
  return { trade: null, issueDesc: null };
}

function detectTime(lower) {
  // Combined time token: tomorrow morning, etc.
  let when = null, part = null;
  for (const [slot, tokens] of Object.entries(TIME_TOKENS)) {
    for (const t of tokens) {
      if (lower.includes(t)) {
        if (slot === 'today' || slot === 'tomorrow') when = slot;
        else part = slot;
      }
    }
  }
  if (when && part) return `${when} ${part}`;
  if (when) return when;
  if (part) return `today ${part}`;
  return null;
}

function detectUrgency(lower) {
  return URGENCY_TOKENS.some(k => lower.includes(k));
}

function parseRequest(transcript) {
  const lower = transcript.toLowerCase();

  const { building, fuzzy: buildingFuzzy } = detectBuilding(lower);
  const room                               = detectRoom(lower);
  const { trade, issueDesc }               = detectTrade(lower);
  const time                               = detectTime(lower);
  const urgency                            = detectUrgency(lower);

  return { building, buildingFuzzy, room, trade, issueDesc, time, urgency };
}
