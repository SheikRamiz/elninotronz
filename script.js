// State Management
let currentMainRole = "user";
let currentSubRole = "agriculture";
let loggedInIdentifier = "";
let currentScenario = "normal";
let currentPage = "home";
let currentWeatherDemo = "balanced";
let currentAnalyticsPeriod = "daily";
let currentAlertFilter = "all";
let lastVoiceAlertTime = 0;
let currentLang = "en"; // "en" or "ta"
let telemetryChart = null;
let analyticsComparisonChart = null;

// Gemini Agent, Chat & Live Voice state
let isAgentRunning = false;
let lastFirebaseSnapshotJson = null;
let lastAgentDecision = null;
let lastAgentTamilVoiceLine = "";
let currentTamilAudio = null;
let chatHistory = [];
let liveWs = null;
let liveInputAudioCtx = null;
let liveOutputAudioCtx = null;
let liveMediaStream = null;
let liveProcessor = null;
let liveNextStartTime = 0;
let liveActiveSources = [];

function isStartingServerResponse(status, contentType, rawText) {
  if (![200, 502, 503].includes(Number(status))) return false;
  if (contentType.includes("application/json")) return false;
  return /starting\s+server/i.test(rawText);
}

async function parseJsonResponse(res, retryContext = null) {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const rawText = await res.text();

  if (isStartingServerResponse(res.status, contentType, rawText)) {
    const retriesLeft = retryContext && typeof retryContext.retriesLeft === "number" ? retryContext.retriesLeft : 2;
    const retryUrl = retryContext?.url || res.url;
    if (retriesLeft > 0 && retryUrl) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const nextRes = await fetch(retryUrl, retryContext?.options);
      return parseJsonResponse(nextRes, {
        url: retryUrl,
        options: retryContext?.options,
        retriesLeft: retriesLeft - 1,
        onFinalRes: retryContext?.onFinalRes,
      });
    }
  }

  if (retryContext && typeof retryContext.onFinalRes === "function") {
    retryContext.onFinalRes(res);
  }

  if (!contentType.includes("application/json")) {
    const cleanSnippet = rawText.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
    throw new Error(
      `Server returned non-JSON response (HTTP ${res.status}${contentType ? `, ${contentType}` : ""})${cleanSnippet ? `: ${cleanSnippet}` : ""}`
    );
  }
  try {
    return rawText ? JSON.parse(rawText) : {};
  } catch (err) {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status}): ${err.message}`);
  }
}

async function fetchJsonWithRetry(url, options = {}, maxRetries = 2) {
  let finalRes = await fetch(url, options);
  const data = await parseJsonResponse(finalRes, {
    url,
    options,
    retriesLeft: maxRetries,
    onFinalRes: (r) => {
      finalRes = r;
    },
  });
  return { res: finalRes, data };
}

// Farmer Profile State
let farmerProfile = {
  name: "Aravind Kumar",
  phone: "+919597268190",
  landSize: 4.5,
  landUnit: "acres",
  totalWaterLiters: 18500,
  tankSizeLiters: 25000,
};

// Water Accountability State
let waterAccountability = {
  todayUsed: 1450,
  weeklyUsed: 9800,
  monthlyUsed: 39400,
  waterSaved: 3200,
};

// Valve & Sharing State
let valveStates = {
  mainIntakeValve: "OPEN_NOMINAL",
  sugarcaneValve: "OPEN_NOMINAL",
  paddyValve: "OPEN_NOMINAL",
  wheatValve: "OPEN_NOMINAL",
};

let clusterFarmers = [
  {
    farmerId: "_919597268190",
    name: "Aravind Kumar (You)",
    phone: "+919597268190",
    zone: "Zone 1 · Paddy / Sugarcane",
    landSize: 4.5,
    landUnit: "acres",
    totalWaterLiters: 18500,
    tankSizeLiters: 25000,
    delta: "+300 L Pool",
    status: "Balanced",
  },
  {
    farmerId: "_919840112345",
    name: "Murugan K.",
    phone: "+919840112345",
    zone: "Zone 2 · Cauvery Paddy",
    landSize: 3.0,
    landUnit: "acres",
    totalWaterLiters: 9200,
    tankSizeLiters: 20000,
    delta: "+250 L Needed",
    status: "Receiving Priority",
  },
  {
    farmerId: "_919710288391",
    name: "Selvi R.",
    phone: "+919710288391",
    zone: "Zone 3 · Millet / Pulses",
    landSize: 3.5,
    landUnit: "acres",
    totalWaterLiters: 21400,
    tankSizeLiters: 26000,
    delta: "+400 L Surplus",
    status: "Sharing Surplus",
  },
];

let sharingCluster = clusterFarmers.map((f) => ({
  name: f.name,
  zone: f.zone,
  reserve: `${Number(f.totalWaterLiters).toLocaleString()} L (${Math.round((f.totalWaterLiters / f.tankSizeLiters) * 100)}%)`,
  delta: f.delta,
  status: f.status,
}));

let latestAiBudget = null;

// Unified Alerts Feed
let alertsFeed = [
  {
    id: 1,
    category: "irregular",
    severity: "WARNING",
    title: "Irregular Rainfall Pattern · Cauvery Delta",
    detail: "Super El Niño 2026–27 Pacific Niño 3.4 anomaly indicates delayed onset and erratic convective bursts over Tamil Nadu.",
    time: "10 mins ago",
  },
  {
    id: 2,
    category: "sharing",
    severity: "INFO",
    title: "Multi-Farmer Water Sharing Active",
    detail: "Selvi R. (Zone 3) allocated +400 L surplus toward Zone 2 Paddy nursery buffer.",
    time: "32 mins ago",
  },
  {
    id: 3,
    category: "drought",
    severity: "WATCH",
    title: "Salinity Policy Gate Armed (≤ 1.50 dS/m)",
    detail: "Automated intake valve lockout armed if borewell EC exceeds 1.50 dS/m.",
    time: "1 hr ago",
  },
];

// Telemetry State
let currentData = {
  stressScore: 28,
  daysRemaining: 8.5,
  tankLevel: 74,
  borewellLevel: 65,
  temp: 29.2,
  humidity: 62,
  soilMoisture: 45,
  pipelinePressure: 2.4,
  tds: 320,
  salinity: 0.5,
  rain: 0,
  leakStatus: "NO LEAK",
  usage: 180,
};

// Registered Crops Database
let cropsData = [
  {
    id: "sugarcane",
    nameEn: "Sugarcane (Zone A)",
    nameTa: "கரும்பு (மண்டலம் A)",
    icon: "🌾",
    targetRequiredLiters: 1200,
    deliveredLiters: 850,
  },
  {
    id: "paddy",
    nameEn: "Paddy Rice (Zone B)",
    nameTa: "நெல் பயிர் (மண்டலம் B)",
    icon: "🌱",
    targetRequiredLiters: 950,
    deliveredLiters: 950,
  },
  {
    id: "wheat",
    nameEn: "Wheat Crop (Zone C)",
    nameTa: "கோடை கோதுமை (மண்டலம் C)",
    icon: "🌽",
    targetRequiredLiters: 600,
    deliveredLiters: 220,
  },
];

// Bilingual Dictionary
const i18n = {
  en: {
    systemNormal: "SYSTEM NORMAL",
    criticalStress: "CRITICAL WATER STRESS",
    signOut: "🔒 Sign Out / Switch Farmer",
    navHome: "Home",
    navFarmer: "Farmer Dashboard",
    navClimate: "Climate Monitor",
    navSoil: "Soil Health",
    navWater: "Water Management",
    navIrrigation: "Smart Irrigation",
    navAdvisor: "AI Farm Advisor",
    navAnalytics: "Analytics",
    navAlerts: "Alerts",
    authType: "I am signing in as:",
    citizen: "FARMER / CITIZEN",
    officer: "PUBLIC OFFICER",
    sectorProfile: "Select User Sector Profile",
    mobilePhone: "Mobile / Farmer ID",
    jurisdiction: "Select Administrative Jurisdiction",
    badgeId: "Officer Mobile / Badge ID",
    back: "← Back",
    accessDash: "ACCESS DASHBOARD",
    enterCommand: "ENTER COMMAND CENTER",
    waterStressScore: "Water Stress Score",
    farmReserves: "Estimated Farm Reserves",
    farmReservesSub: "based on crop soil evapotranspiration",
    houseAutonomy: "Household Water Autonomy",
    houseAutonomySub: "based on daily family usage patterns",
    storageSump: "Storage Sump Reservoir",
    ohtLevel: "Overhead Tank (OHT) Level",
    borewellLevel: "Borewell Level",
    supplyPressure: "Supply Line Pressure",
    safeAquifer: "↑ Safe Operating Aquifer",
    depletionWarn: "↓ Aquifer Depletion Warning",
    lowPressWarn: "⚠️ Low Pressure Warning",
    optPress: "✓ Optimal Pipe Pressure",
    liveAgriTel: "Live Agricultural Telemetry",
    liveHouseTel: "Live Household Plumbing & Tank Telemetry",
    modeAgri: "MODE: AGRICULTURE",
    modeHouse: "MODE: HOUSEHOLD / DOMESTIC",
    temp: "🌡️ Temp",
    humidity: "💧 Air Humidity",
    soilMoisture: "🌱 Soil Moisture",
    pipePressure: "💧 Pipe Pressure",
    waterTds: "🧂 Water TDS",
    salinity: "🌊 Salinity Level",
    rainfall: "🌧️ Rainfall",
    leakStatus: "🔎 Leak Status",
    waterFlow: "🚰 Water Flow",
    dailyUsage: "🚰 Daily House Usage",
    safeFresh: "SAFE / FRESH",
    highSalinity: "⚠️ HIGH SALINITY",
    cropMonitorSub: "Precision Crop Hydration Monitor",
    cropMonitorTitle: "🌾 Plant Water Requirements & Deficit Analytics",
    weatherSub: "Meteorological Radar",
    weatherTitle: "🌧️ Live Regional Weather & Precipitation Map",
    aiAgriEngine: "AI Crop & Aquifer Engine",
    aiHouseEngine: "AI Domestic Resource Allocator",
    optAllocation: "🟢 OPTIMAL WATER ALLOCATION",
    optHouse: "🟢 DOMESTIC SUPPLY NOMINAL",
    critDrought: "🔴 CRITICAL DROUGHT: CROP RATIONING",
    critHouse: "🔴 HOUSEHOLD CONSERVATION MODE",
    liveOpt: "Autonomous Gemini Agent",
    triggerBreakdown: "Trigger Breakdown",
    actionsRecs: "Automated Actions & Recommendations",
    stressCtrl: "Environment Stress Controller",
    stressSim: "Stress Mode Simulator",
    stressDesc:
      "Toggle drought conditions to launch the Gemini AI Agent with Google Search Grounding, strict <= 1.50 dS/m salinity lockout, Firebase valve sync, and Telegram/Tamil alerts.",
    normalCond: "NORMAL CONDITIONS",
    droughtCond: "EL NIÑO DROUGHT MODE",
    callInfo:
      "🤖 Drought stress runs the Gemini Agent loop, dispatches bilingual Telegram alerts with inline approval buttons, and speaks the Tamil warning aloud.",
    graphTitleAgri: "Real-Time Aquifer & Soil Moisture Trends",
    graphTitleHouse: "Overhead Tank Level & Supply Pressure Trends",
    irrigationNeeded: "IRRIGATION NEEDED",
    fullyHydrated: "FULLY HYDRATED",
    waterReqPlant: "Water Required by Plant:",
    waterDelivered: "Current Water Delivered:",
    waterNeeded: "Water Needed (Deficit):",
    totalVolUsed: "Total Volume Going to be Used:",
    hydrationProg: "Hydration Progress",
    litersDay: "Liters/day",
    liters: "Liters",
    villageSub: "Rural Groundwater Authority Command Center",
    villageTitle: "🌾 Village Regional Water Resource Grid",
    clusterStress: "Cluster Stress Score",
    avgBorewell: "Avg Aquifer Drawdown",
    avgTds: "Avg Irrigation TDS",
    avgSal: "Avg Soil Salinity",
    activePumps: "Active Sub-Pumps",
    citySub: "Municipal Water Supply Grid Command Center",
    cityTitle: "🏙️ Metropolitan Water Grid Overview",
    urbanStress: "Urban Stress Index",
    avgOht: "Avg OHT Reservoir",
    avgPress: "Avg Pipe Pressure",
    citySal: "Tap Water Salinity",
    cityBooster: "Main Booster Pumps",
    thPhone: "User Phone / ID",
    thZone: "Crop Zone",
    thMoist: "Soil Moisture",
    thBorewell: "Borewell Level",
    thSalinity: "Salinity (dS/m)",
    thFlow: "Flow Rate",
    thStatus: "Status",
    thWard: "Ward Sector",
    thTank: "Tank Level",
    thPress: "Supply Pressure",
    thUsage: "Daily Usage",
  },
  ta: {
    systemNormal: "அமைப்பு இயல்பானது",
    criticalStress: "கடுமையான நீர் தட்டுப்பாடு",
    signOut: "🔒 வெளியேறு / விவசாயி மாற்று",
    navHome: "முகப்பு",
    navFarmer: "விவசாயி டாஷ்போர்டு",
    navClimate: "காலநிலை கண்காணிப்பு",
    navSoil: "மண் வளம்",
    navWater: "நீர் மேலாண்மை",
    navIrrigation: "ஸ்மார்ட் பாசனம்",
    navAdvisor: "AI பண்ணை ஆலோசகர்",
    navAnalytics: "பகுப்பாய்வு",
    navAlerts: "எச்சரிக்கைகள்",
    authType: "உள்நுழைவு வகையைத் தேர்ந்தெடுக்கவும்:",
    citizen: "விவசாயி / குடிமகன்",
    officer: "அரசு அதிகாரி",
    sectorProfile: "பயனர் துறை சுயவிவரத்தைத் தேர்ந்தெடுக்கவும்",
    mobilePhone: "கைபேசி / விவசாயி எண்",
    jurisdiction: "நிர்வாக வரம்பைத் தேர்ந்தெடுக்கவும்",
    badgeId: "அதிகாரி அடையாள எண்",
    back: "← பின்செல்",
    accessDash: "டாஷ்போர்டை அணுகவும்",
    enterCommand: "கட்டளை மையத்தில் நுழைக",
    waterStressScore: "நீர் அழுத்தக் குறியீடு",
    farmReserves: "மதிப்பிடப்பட்ட பண்ணை நீர் இருப்பு",
    farmReservesSub: "பயிர்களின் மண் நீராவியாதல் அடிப்படையில்",
    houseAutonomy: "வீட்டு நீர் தன்னாட்சி இருப்பு",
    houseAutonomySub: "தினசரி குடும்ப பயன்பாட்டின் அடிப்படையில்",
    storageSump: "சேமிப்புத் தொட்டி இருப்பு",
    ohtLevel: "மேல்நிலைத் தொட்டி (OHT) நிலை",
    borewellLevel: "ஆழ்துளை கிணறு நீர்மட்டம்",
    supplyPressure: "விநியோக குழாய் அழுத்தம்",
    safeAquifer: "↑ பாதுகாப்பான நிலத்தடி நீர் நிலை",
    depletionWarn: "↓ நிலத்தடி நீர் குறைவு எச்சரிக்கை",
    lowPressWarn: "⚠️ குறைந்த அழுத்த எச்சரிக்கை",
    optPress: "✓ சிறப்பான குழாய் அழுத்தம்",
    liveAgriTel: "நேரடி விவசாய தொலைநிலைக் கண்காணிப்பு",
    liveHouseTel: "நேரடி வீட்டு நீர் மற்றும் தொட்டி கண்காணிப்பு",
    modeAgri: "முறை: விவசாயம்",
    modeHouse: "முறை: வீட்டு உபயோகம்",
    temp: "🌡️ வெப்பநிலை",
    humidity: "💧 காற்று ஈரப்பதம்",
    soilMoisture: "🌱 மண் ஈரப்பதம்",
    pipePressure: "💧 குழாய் அழுத்தம்",
    waterTds: "🧂 நீர் TDS அளவு",
    salinity: "🌊 உவர்ப்புத் தன்மை (உப்பு)",
    rainfall: "🌧️ மழைப்பொழிவு",
    leakStatus: "🔎 கசிவு நிலை",
    waterFlow: "🚰 நீர் பாய்ச்சல் வேகம்",
    dailyUsage: "🚰 தினசரி வீட்டுப் பயன்பாடு",
    safeFresh: "பாதுகாப்பானது / நன்னீர்",
    highSalinity: "⚠️ அதிக உவர்ப்புத் தன்மை",
    cropMonitorSub: "துல்லிய பயிர் நீரேற்றக் கண்காணிப்பு",
    cropMonitorTitle: "🌾 பயிர் நீர் தேவைகள் மற்றும் பற்றாக்குறை பகுப்பாய்வு",
    weatherSub: "வானிலை ரேடார்",
    weatherTitle: "🌧️ மண்டல வானிலை மற்றும் மழைப்பொழிவு வரைபடம்",
    aiAgriEngine: "AI பயிர் மற்றும் நிலத்தடி நீர் எஞ்சின்",
    aiHouseEngine: "AI வீட்டு வள ஒதுக்கீட்டான்",
    optAllocation: "🟢 உகந்த நீர் ஒதுக்கீடு",
    optHouse: "🟢 வீட்டு நீர் விநியோகம் இயல்பானது",
    critDrought: "🔴 கடுமையான வறட்சி: பயிர் நீர் பங்கீடு",
    critHouse: "🔴 வீட்டு நீர் சேமிப்பு முறை",
    liveOpt: "தானியங்கி ஜெமினி AI முகவர்",
    triggerBreakdown: "காரணங்களின் விவரம்",
    actionsRecs: "தானியங்கி நடவடிக்கைகள் & பரிந்துரைகள்",
    stressCtrl: "சுற்றுச்சூழல் அழுத்தக் கட்டுப்படுத்தி",
    stressSim: "அழுத்த முறை மாதிரி",
    stressDesc:
      "ஜெமினி AI முகவர், கூகுள் தேடல் வானிலை, <= 1.50 dS/m உப்புத் தடை, Firebase வால்வு கட்டுப்பாடு மற்றும் Telegram/தமிழ் குரல் எச்சரிக்கையை இயக்கவும்.",
    normalCond: "இயல்பு நிலை",
    droughtCond: "எல் நினோ வறட்சி முறை",
    callInfo:
      "🤖 வறட்சி நிலை ஜெமினி AI முகவரை இயக்கி, Telegram எச்சரிக்கைகளையும் தமிழ் குரல் எச்சரிக்கையையும் வழங்கும்.",
    graphTitleAgri: "நிலத்தடி நீர் மற்றும் மண் ஈரப்பதம் போக்குகள்",
    graphTitleHouse: "மேல்நிலைத் தொட்டி மற்றும் விநியோக அழுத்தப் போக்குகள்",
    irrigationNeeded: "பாசனம் தேவைப்படுகிறது",
    fullyHydrated: "முழுமையாக நீரேற்றம் அடைந்தது",
    waterReqPlant: "பயிரின் மொத்த நீர் தேவை:",
    waterDelivered: "தற்போது வழங்கப்பட்ட நீர்:",
    waterNeeded: "தேவைப்படும் மேலதிக நீர் (பற்றாக்குறை):",
    totalVolUsed: "பயன்படுத்தப்படவுள்ள மொத்த நீர்:",
    hydrationProg: "நீரேற்ற முன்னேற்றம்",
    litersDay: "லிட்டர்/நாள்",
    liters: "லிட்டர்",
    villageSub: "கிராமப்புற நிலத்தடி நீர் அதிகார மைய கட்டளை அறை",
    villageTitle: "🌾 கிராமப்புற நீர் வள கட்டமைப்பு",
    clusterStress: "வட்டார நீர் அழுத்தக் குறியீடு",
    avgBorewell: "சராசரி கிணற்று நீர்மட்டம்",
    avgTds: "சராசரி பாசன TDS",
    avgSal: "சராசரி மண் உவர்ப்பு",
    activePumps: "இயங்கும் மோட்டார்கள்",
    citySub: "மாநகராட்சி நீர் விநியோக கட்டளை மையம்",
    cityTitle: "🏙️ மாநகர நீர் விநியோகக் கட்டமைப்பு",
    urbanStress: "நகர்ப்புற நீர் அழுத்தக் குறியீடு",
    avgOht: "சராசரி தொட்டி நீர்மட்டம்",
    avgPress: "சராசரி குழாய் அழுத்தம்",
    citySal: "குடிநீர் உவர்ப்புத் தன்மை",
    cityBooster: "முக்கிய பூஸ்டர் பம்புகள்",
    thPhone: "பயனர் கைபேசி / ID",
    thZone: "பயிர் மண்டலம்",
    thMoist: "மண் ஈரப்பதம்",
    thBorewell: "கிணற்று நீர்மட்டம்",
    thSalinity: "உவர்ப்புத் தன்மை (dS/m)",
    thFlow: "நீரோட்ட வேகம்",
    thStatus: "தற்போதைய நிலை",
    thWard: "வார்டு பகுதி",
    thTank: "தொட்டி நீர்மட்டம்",
    thPress: "விநியோக அழுத்தம்",
    thUsage: "தினசரி பயன்பாடு",
  },
};

document.addEventListener("DOMContentLoaded", () => {
  loadSavedFarmerProfile();
  initChart();
  initAnalyticsComparisonChart();
  initFirebase();
  applyLanguageUI();
  renderAllPages();
});

function loadSavedFarmerProfile() {
  try {
    const raw = localStorage.getItem("aquanexus_farmer_profile");
    if (raw) {
      const parsed = JSON.parse(raw);
      farmerProfile = { ...farmerProfile, ...parsed };
      syncProfileInputs();
    }
  } catch {
    // ignore storage errors
  }
}

function syncProfileInputs() {
  const map = {
    loginFarmerName: farmerProfile.name,
    userPhoneInput: farmerProfile.phone,
    loginLandSize: farmerProfile.landSize,
    loginLandUnit: farmerProfile.landUnit,
    loginWaterAvail: farmerProfile.totalWaterLiters,
    loginTankSize: farmerProfile.tankSizeLiters,
    profFarmerName: farmerProfile.name,
    profFarmerPhone: farmerProfile.phone,
    profLandSize: farmerProfile.landSize,
    profLandUnit: farmerProfile.landUnit,
    profWaterAvail: farmerProfile.totalWaterLiters,
    profTankSize: farmerProfile.tankSizeLiters,
  };
  for (const [id, val] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }
}

// ---------------------------------------------------------------------------
// 9-Page Navigation Controller
// ---------------------------------------------------------------------------
function toggleMobileSidebar(open) {
  const sidebar = document.getElementById("appSidebar");
  const backdrop = document.getElementById("sidebarBackdrop");
  if (!sidebar || !backdrop) return;
  if (open) {
    sidebar.classList.remove("-translate-x-full");
    backdrop.classList.remove("hidden");
  } else {
    sidebar.classList.add("-translate-x-full");
    backdrop.classList.add("hidden");
  }
}

function navigateTo(pageKey) {
  currentPage = pageKey;
  const pageIds = {
    home: "pageHome",
    farmer: "pageFarmer",
    climate: "pageClimate",
    soil: "pageSoil",
    water: "pageWater",
    irrigation: "pageIrrigation",
    advisor: "pageAdvisor",
    analytics: "pageAnalytics",
    alerts: "pageAlerts",
  };

  Object.values(pageIds).forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.add("hidden");
  });

  const activeEl = document.getElementById(pageIds[pageKey] || "pageHome");
  if (activeEl) activeEl.classList.remove("hidden");

  document.querySelectorAll(".nav-item").forEach((btn) => {
    const isCurrent = btn.getAttribute("data-nav") === pageKey;
    btn.className = isCurrent
      ? "nav-item w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-extrabold text-left transition-colors bg-[#0284c7] text-white whitespace-nowrap shadow-sm"
      : "nav-item w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold text-left transition-colors text-slate-300 hover:bg-white/10 hover:text-white whitespace-nowrap";
  });

  const t = i18n[currentLang];
  const titleMap = {
    home: t.navHome,
    farmer: t.navFarmer,
    climate: t.navClimate,
    soil: t.navSoil,
    water: t.navWater,
    irrigation: t.navIrrigation,
    advisor: t.navAdvisor,
    analytics: t.navAnalytics,
    alerts: t.navAlerts,
  };
  const headerTitle = document.getElementById("headerPageTitle");
  if (headerTitle) headerTitle.innerText = titleMap[pageKey] || "Home";

  if (pageKey === "analytics") {
    if (analyticsComparisonChart) analyticsComparisonChart.resize();
    if (telemetryChart) telemetryChart.resize();
  }
  if (pageKey === "advisor") {
    runCropCalculator();
  }

  toggleMobileSidebar(false);
}

// ---------------------------------------------------------------------------
// Language Switcher (English / தமிழ்)
// ---------------------------------------------------------------------------
function switchLanguage(lang) {
  currentLang = lang;
  const btnEN = document.getElementById("btnLangEN");
  const btnTA = document.getElementById("btnLangTA");

  if (lang === "ta") {
    btnTA.className =
      "px-2.5 py-1 rounded-md text-xs font-bold bg-[#0284c7] text-white whitespace-nowrap shrink-0 font-['Mukta_Malar']";
    btnEN.className =
      "px-2.5 py-1 rounded-md text-xs font-bold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0";
  } else {
    btnEN.className =
      "px-2.5 py-1 rounded-md text-xs font-bold bg-[#0284c7] text-white whitespace-nowrap shrink-0";
    btnTA.className =
      "px-2.5 py-1 rounded-md text-xs font-bold text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 font-['Mukta_Malar']";
  }

  applyLanguageUI();
  renderAllPages();
}

function applyLanguageUI() {
  const t = i18n[currentLang];
  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };

  setT("navHome", t.navHome);
  setT("navFarmer", t.navFarmer);
  setT("navClimate", t.navClimate);
  setT("navSoil", t.navSoil);
  setT("navWater", t.navWater);
  setT("navIrrigation", t.navIrrigation);
  setT("navAdvisor", t.navAdvisor);
  setT("navAnalytics", t.navAnalytics);
  setT("navAlerts", t.navAlerts);

  setT("lblAuthType", t.authType);
  setT("btnCitizenLabel", t.citizen);
  setT("btnOfficerLabel", t.officer);
  setT("lblSectorProfile", t.sectorProfile);
  setT("lblMobilePhone", t.mobilePhone);
  setT("lblJurisdiction", t.jurisdiction);
  setT("lblBadgeId", t.badgeId);
  setT("btnBackUser", t.back);
  setT("btnBackOfficer", t.back);
  setT("btnAccessDash", t.accessDash);
  setT("btnEnterCommand", t.enterCommand);
  setT("btnSignOut", t.signOut);

  setT("card1Label", t.waterStressScore);
  setT("lblTemp", t.temp);
  setT("lblHumidity", t.humidity);
  setT("lblSalinity", t.salinity);
  setT("cropMonitorSub", t.cropMonitorSub);
  setT("cropMonitorTitle", t.cropMonitorTitle);
  setT("weatherSub", t.weatherSub);
  setT("weatherTitle", t.weatherTitle);

  setT("lblLiveOpt", t.liveOpt);
  setT("lblTriggerBreakdown", t.triggerBreakdown);
  setT("lblActions", t.actionsRecs);
  setT("lblStressCtrl", t.stressCtrl);
  setT("lblStressSim", t.stressSim);
  setT("lblStressDesc", t.stressDesc);
  setT("txtNormalCond", t.normalCond);
  setT("txtDroughtCond", t.droughtCond);
  setT("lblCallInfo", t.callInfo);

  setT("villageSub", t.villageSub);
  setT("villageTitle", t.villageTitle);
  setT("lblClusterStress", t.clusterStress);
  setT("lblAvgBorewell", t.avgBorewell);
  setT("lblAvgTds", t.avgTds);
  setT("lblAvgSal", t.avgSal);
  setT("lblActivePumps", t.activePumps);

  setT("thAgriPhone", t.thPhone);
  setT("thAgriZone", t.thZone);
  setT("thAgriMoist", t.thMoist);
  setT("thAgriBore", t.thBorewell);
  setT("thAgriSal", t.thSalinity);
  setT("thAgriFlow", t.thFlow);
  setT("thAgriStatus", t.thStatus);

  setT("citySub", t.citySub);
  setT("cityTitle", t.cityTitle);
  setT("lblUrbanStress", t.urbanStress);
  setT("lblAvgOht", t.avgOht);
  setT("lblAvgPress", t.avgPress);
  setT("lblCitySal", t.citySal);
  setT("lblCityBooster", t.cityBooster);

  setT("thCityPhone", t.thPhone);
  setT("thCityWard", t.thWard);
  setT("thCityTank", t.thTank);
  setT("thCityPress", t.thPress);
  setT("thCitySal", t.thSalinity);
  setT("thCityUsage", t.thUsage);
  setT("thCityStatus", t.thStatus);

  const headerTitle = document.getElementById("headerPageTitle");
  const titleMap = {
    home: t.navHome,
    farmer: t.navFarmer,
    climate: t.navClimate,
    soil: t.navSoil,
    water: t.navWater,
    irrigation: t.navIrrigation,
    advisor: t.navAdvisor,
    analytics: t.navAnalytics,
    alerts: t.navAlerts,
  };
  if (headerTitle) headerTitle.innerText = titleMap[currentPage] || t.navHome;
}

// ---------------------------------------------------------------------------
// Firebase Realtime Database Sync
// ---------------------------------------------------------------------------
async function initFirebase() {
  try {
    const { res, data } = await fetchJsonWithRetry("/api/config");
    if (!res.ok) return;
    const { firebaseConfig } = data;

    if (typeof firebase !== "undefined" && firebaseConfig && firebaseConfig.databaseURL) {
      if (!firebase.apps.length) {
        firebase.initializeApp(firebaseConfig);
      }
      const database = firebase.database();
      const telemetryRef = database.ref("telemetry/live");

      telemetryRef.on("value", (snapshot) => {
        const liveData = snapshot.val();
        if (liveData) {
          lastFirebaseSnapshotJson = JSON.stringify(liveData);

          currentData.temp = liveData.temp !== undefined ? liveData.temp : currentData.temp;
          currentData.humidity = liveData.humidity !== undefined ? liveData.humidity : currentData.humidity;
          currentData.soilMoisture = liveData.soilMoisture !== undefined ? liveData.soilMoisture : currentData.soilMoisture;
          currentData.borewellLevel = liveData.borewellLevel !== undefined ? liveData.borewellLevel : currentData.borewellLevel;
          currentData.tankLevel = liveData.tankLevel !== undefined ? liveData.tankLevel : currentData.tankLevel;
          currentData.pipelinePressure =
            liveData.pipelinePressure !== undefined ? liveData.pipelinePressure : currentData.pipelinePressure;
          currentData.tds = liveData.tds !== undefined ? liveData.tds : currentData.tds;
          currentData.salinity = liveData.salinity !== undefined ? liveData.salinity : currentData.salinity;
          currentData.rain = liveData.rain !== undefined ? liveData.rain : currentData.rain;
          currentData.usage = liveData.usage !== undefined ? liveData.usage : currentData.usage;
          currentData.leakStatus = liveData.leakStatus || currentData.leakStatus;

          const calculatedStress = Math.min(
            100,
            Math.max(
              0,
              Math.round(
                (100 - currentData.soilMoisture) * 0.4 +
                  (currentData.temp > 35 ? 30 : 10) +
                  (currentData.salinity > 1.2 ? 30 : 0)
              )
            )
          );
          currentData.stressScore = liveData.stressScore !== undefined ? liveData.stressScore : calculatedStress;

          if (currentData.salinity > 1.5 || currentData.stressScore > 70) {
            currentScenario = "elnino";
          }

          renderAllPages();
        }
      });
    }
  } catch (e) {
    console.warn("Firebase live sync skipped or unavailable:", e);
  }
}

// ---------------------------------------------------------------------------
// Multi-Step Login + Farmer Profile & Automatic Spoken Summary
// ---------------------------------------------------------------------------
function goToStep2(mainRole) {
  currentMainRole = mainRole;
  document.getElementById("loginStep1").classList.add("hidden");

  if (mainRole === "user") {
    currentSubRole = "agriculture";
    document.getElementById("loginStep2User").classList.remove("hidden");
    document.getElementById("loginSubtitle").innerText = "Configure farmer profile & water storage capacity";
  } else {
    currentSubRole = "village";
    document.getElementById("loginStep2Officer").classList.remove("hidden");
    document.getElementById("loginSubtitle").innerText = "Enter officer credentials and jurisdiction";
  }
}

function backToStep1() {
  document.getElementById("loginStep1").classList.remove("hidden");
  document.getElementById("loginStep2User").classList.add("hidden");
  document.getElementById("loginStep2Officer").classList.add("hidden");
  document.getElementById("loginSubtitle").innerText = "Select your account authorization type";
}

function setSubRole(mainRole, subRole) {
  currentSubRole = subRole;

  if (mainRole === "user") {
    document.getElementById("btnSubAgri").className =
      subRole === "agriculture"
        ? "py-2.5 px-3 rounded-xl font-extrabold text-xs border border-[#0284c7] bg-sky-50 text-[#0284c7]"
        : "py-2.5 px-3 rounded-xl font-extrabold text-xs border border-slate-200 bg-slate-100 text-slate-600";

    document.getElementById("btnSubHouse").className =
      subRole === "house"
        ? "py-2.5 px-3 rounded-xl font-extrabold text-xs border border-[#0284c7] bg-sky-50 text-[#0284c7]"
        : "py-2.5 px-3 rounded-xl font-extrabold text-xs border border-slate-200 bg-slate-100 text-slate-600";
  } else {
    document.getElementById("btnSubVillage").className =
      subRole === "village"
        ? "py-3 px-4 rounded-xl font-extrabold text-xs border border-emerald-600 bg-emerald-50 text-emerald-800"
        : "py-3 px-4 rounded-xl font-extrabold text-xs border border-slate-200 bg-slate-100 text-slate-600";

    document.getElementById("btnSubCity").className =
      subRole === "city"
        ? "py-3 px-4 rounded-xl font-extrabold text-xs border border-indigo-600 bg-indigo-50 text-indigo-800"
        : "py-3 px-4 rounded-xl font-extrabold text-xs border border-slate-200 bg-slate-100 text-slate-600";
  }
}

function handleFinalLogin(event, mainRole) {
  if (event) event.preventDefault();

  if (mainRole === "user") {
    const name = document.getElementById("loginFarmerName").value.trim() || "Farmer";
    const phone = document.getElementById("userPhoneInput").value.trim();
    if (!phone) return;

    const landSize = parseFloat(document.getElementById("loginLandSize").value) || 4.5;
    const landUnit = document.getElementById("loginLandUnit").value || "acres";
    const totalWaterLiters = parseFloat(document.getElementById("loginWaterAvail").value) || 18500;
    const tankSizeLiters = Math.max(500, parseFloat(document.getElementById("loginTankSize").value) || 25000);

    farmerProfile = { name, phone, landSize, landUnit, totalWaterLiters, tankSizeLiters };
    localStorage.setItem("aquanexus_farmer_profile", JSON.stringify(farmerProfile));
    syncProfileInputs();
    currentData.tankLevel = Math.min(100, Math.round((totalWaterLiters / tankSizeLiters) * 100));
    loggedInIdentifier = phone;

    persistFarmerProfileToServer(farmerProfile);
  } else {
    const officerId = document.getElementById("officerIdInput").value.trim();
    if (!officerId) return;
    loggedInIdentifier = officerId;
  }

  const modal = document.getElementById("loginModal");
  if (modal) {
    modal.classList.add("hidden");
    modal.style.display = "none";
  }

  const sidebarName = document.getElementById("sidebarUserName");
  const sessionBadge = document.getElementById("userSessionBadge");
  if (sidebarName) {
    sidebarName.innerText = mainRole === "user" ? farmerProfile.name : `Officer ${loggedInIdentifier}`;
  }
  if (sessionBadge) {
    sessionBadge.innerText = `${loggedInIdentifier} (${currentSubRole.toUpperCase()})`;
  }

  applyViewAndTheme();
  renderAllPages();

  if (mainRole === "user") {
    navigateTo("farmer");
    speakFarmerLoginSummary();
  } else {
    navigateTo("home");
  }
}

function logout() {
  const modal = document.getElementById("loginModal");
  if (modal) {
    modal.classList.remove("hidden");
    modal.style.display = "flex";
  }
  backToStep1();
}

function applyViewAndTheme() {
  const pageVillage = document.getElementById("pageVillage");
  const pageCity = document.getElementById("pageCity");
  const body = document.getElementById("mainBody");

  if (pageVillage) pageVillage.classList.add("hidden");
  if (pageCity) pageCity.classList.add("hidden");

  if (currentMainRole === "user") {
    body.className =
      currentSubRole === "agriculture"
        ? "font-['Sora'] min-h-screen text-slate-800 bg-cover bg-center bg-fixed transition-all duration-700 bg-agri-full"
        : "font-['Sora'] min-h-screen text-slate-800 bg-cover bg-center bg-fixed transition-all duration-700 bg-house-full";
  } else {
    if (currentSubRole === "village") {
      if (pageVillage) pageVillage.classList.remove("hidden");
      body.className =
        "font-['Sora'] min-h-screen text-slate-800 bg-cover bg-center bg-fixed transition-all duration-700 bg-agri-full";
    } else {
      if (pageCity) pageCity.classList.remove("hidden");
      body.className =
        "font-['Sora'] min-h-screen text-slate-800 bg-cover bg-center bg-fixed transition-all duration-700 bg-house-full";
    }
  }
}

async function persistFarmerProfileToServer(profile) {
  const key = String(profile.farmerId || profile.phone || "default_farmer").replace(/[^a-zA-Z0-9_-]/g, "_");
  const matchIdx = clusterFarmers.findIndex(
    (f) => f.farmerId === key || f.phone === profile.phone || f.name.replace(" (You)", "") === profile.name
  );
  const targetIdx = matchIdx >= 0 ? matchIdx : 0;
  clusterFarmers[targetIdx] = {
    ...clusterFarmers[targetIdx],
    farmerId: key,
    name: `${profile.name} (You)`,
    phone: profile.phone,
    landSize: profile.landSize,
    landUnit: profile.landUnit,
    totalWaterLiters: profile.totalWaterLiters,
    tankSizeLiters: profile.tankSizeLiters,
  };
  syncSharingClusterFromFarmers();

  try {
    if (typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
      firebase
        .database()
        .ref(`farmers/${key}`)
        .set({ ...profile, farmerId: key, updatedAt: new Date().toISOString() })
        .catch(() => {});
    }
  } catch {
    // ignore client SDK rule errors
  }

  try {
    await fetchJsonWithRetry("/api/farmer/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(profile),
    });
  } catch {
    // ignore background sync failures
  }
}

function syncSharingClusterFromFarmers() {
  sharingCluster = clusterFarmers.map((f) => {
    const pct = Math.round((Number(f.totalWaterLiters || 0) / Math.max(500, Number(f.tankSizeLiters || 25000))) * 100);
    return {
      name: f.name,
      zone: f.zone,
      reserve: `${Math.round(Number(f.totalWaterLiters || 0)).toLocaleString()} L (${pct}%)`,
      delta: f.delta || (pct < 20 ? "Critical Deficit" : pct > 60 ? "Surplus Pool" : "Nominal"),
      status: f.status || (pct < 20 ? "CRITICAL DEFICIT" : pct > 60 ? "Surplus Ready" : "Balanced"),
    };
  });
}

function saveFarmerProfile(event) {
  if (event) event.preventDefault();
  const name = document.getElementById("profFarmerName").value.trim() || "Farmer";
  const phone = document.getElementById("profFarmerPhone").value.trim() || loggedInIdentifier || "+919597268190";
  const landSize = parseFloat(document.getElementById("profLandSize").value) || 4.5;
  const landUnit = document.getElementById("profLandUnit").value || "acres";
  const totalWaterLiters = parseFloat(document.getElementById("profWaterAvail").value) || 18500;
  const tankSizeLiters = Math.max(500, parseFloat(document.getElementById("profTankSize").value) || 25000);

  farmerProfile = { name, phone, landSize, landUnit, totalWaterLiters, tankSizeLiters };
  loggedInIdentifier = phone;
  localStorage.setItem("aquanexus_farmer_profile", JSON.stringify(farmerProfile));
  syncProfileInputs();

  currentData.tankLevel = Math.min(100, Math.round((totalWaterLiters / tankSizeLiters) * 100));

  const sidebarName = document.getElementById("sidebarUserName");
  const sessionBadge = document.getElementById("userSessionBadge");
  if (sidebarName) sidebarName.innerText = farmerProfile.name;
  if (sessionBadge) sessionBadge.innerText = `${loggedInIdentifier} (${currentSubRole.toUpperCase()})`;

  persistFarmerProfileToServer(farmerProfile);
  renderAllPages();

  const note = document.getElementById("profileSaveNote");
  if (note) {
    note.classList.remove("hidden");
    setTimeout(() => note.classList.add("hidden"), 3500);
  }

  if (currentData.tankLevel < 20) {
    runWaterArbitrationAgent("profile_tank_below_20pct");
  }
}

// ---------------------------------------------------------------------------
// Crop Survival Countdown & Automatic Spoken Login Summary
// ---------------------------------------------------------------------------
function computeClimateRiskTier() {
  const s = currentData.stressScore;
  const sal = currentData.salinity;
  const rain = currentData.rain;
  if (s >= 80 || sal > 1.5 || rain >= 45 || currentWeatherDemo === "overrain") {
    return { key: "severe", label: "Severe Risk", color: "text-red-700" };
  }
  if (s >= 65 || currentData.temp >= 36 || currentWeatherDemo === "overheat") {
    return { key: "high", label: "High Risk", color: "text-orange-700" };
  }
  if (s >= 40) {
    return { key: "moderate", label: "Moderate Risk", color: "text-amber-700" };
  }
  return { key: "normal", label: "Normal", color: "text-emerald-700" };
}

function recalculateSurvivalCountdown() {
  const totalCropNeed = cropsData.reduce((acc, c) => acc + c.targetRequiredLiters, 0) || 2200;
  const landAcres = farmerProfile.landUnit === "hectares" ? farmerProfile.landSize * 2.471 : farmerProfile.landSize;
  const tempPenalty = Math.max(0.75, 1 + (currentData.temp - 28) * 0.035);
  const moistureFactor = 0.6 + (currentData.soilMoisture / 100) * 0.7;
  const salinityPenalty = currentData.salinity > 1.5 ? 0.65 : 1.0;
  const risk = computeClimateRiskTier();
  const elNinoPenalty = risk.key === "severe" ? 0.7 : risk.key === "high" ? 0.82 : risk.key === "moderate" ? 0.92 : 1.0;

  let baseDays =
    (farmerProfile.totalWaterLiters / Math.max(800, totalCropNeed * Math.max(0.7, landAcres / 4))) *
    moistureFactor *
    (1 / tempPenalty) *
    salinityPenalty *
    elNinoPenalty;

  let bonusDays = 0;
  if (document.getElementById("chkMulching")?.checked) bonusDays += 1.8;
  if (document.getElementById("chkDripSched")?.checked) bonusDays += 2.4;
  if (document.getElementById("chkShadeNets")?.checked) bonusDays += 1.2;

  const finalDays = Math.max(0.5, Number((baseDays + bonusDays).toFixed(1)));
  currentData.daysRemaining = finalDays;

  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };

  setT("countdownExactDays", `${finalDays} ${currentLang === "ta" ? "நாட்கள்" : "Days"}`);
  setT("summarySurvivalDays", `${finalDays} ${currentLang === "ta" ? "நாட்கள்" : "Days"}`);
  setT("cdSoilMoist", `${currentData.soilMoisture}%`);
  setT("cdTankVol", `${Math.round(farmerProfile.totalWaterLiters).toLocaleString()} L`);
  setT("cdTemp", `${currentData.temp} °C`);
  setT("cdSalinity", `${Number(currentData.salinity).toFixed(2)} dS/m`);

  const cdRisk = document.getElementById("cdRiskTier");
  if (cdRisk) {
    cdRisk.innerText = risk.label;
    cdRisk.className = risk.color;
  }

  // Render Phase-by-Phase Recovery Timeline
  const timelineEl = document.getElementById("recoveryTimelineGrid");
  if (timelineEl) {
    const phases = [
      {
        phase: "Phase 1 · 0–24 Hours",
        title: currentData.salinity > 1.5 ? "Salinity Valve Lockout & Mulch" : "Evaporation Seal & Soil Mulch",
        detail:
          currentData.salinity > 1.5
            ? "Lock intake > 1.50 dS/m, shift Sugarcane quota to Paddy Rice, spread 5cm organic straw mulch."
            : "Apply dry straw mulch around root zones to cut soil moisture evaporation by 28%.",
        tone: "bg-red-50 border-red-200 text-red-900",
      },
      {
        phase: "Phase 2 · 24–72 Hours",
        title: "Night Micro-Drip & Shade Nets",
        detail: "Run 05:30 AM / 06:00 PM drip cycles and deploy 50% shade nets over vulnerable seedlings.",
        tone: "bg-amber-50 border-amber-200 text-amber-900",
      },
      {
        phase: "Phase 3 · Day 4–7",
        title: "Aquifer Recharge & Rain Capture",
        detail: `Hold ${Math.round(farmerProfile.totalWaterLiters * 0.4).toLocaleString()} L strategic reserve and open rainwater recharge pits.`,
        tone: "bg-emerald-50 border-emerald-200 text-emerald-900",
      },
    ];
    timelineEl.innerHTML = phases
      .map(
        (p) => `
      <div class="p-3.5 rounded-2xl border ${p.tone} space-y-1">
        <span class="text-[10px] font-extrabold uppercase opacity-75">${p.phase}</span>
        <p class="font-extrabold text-xs">${p.title}</p>
        <p class="text-[11px] leading-relaxed opacity-90">${p.detail}</p>
      </div>
    `
      )
      .join("");
  }

  // Update Summary Card fields
  setT("summaryFarmerHeading", currentLang === "ta" ? `நல்வரவு, ${farmerProfile.name}` : `Welcome, ${farmerProfile.name}`);
  setT(
    "summaryLandSize",
    `${farmerProfile.landSize} ${farmerProfile.landUnit === "hectares" ? "Hectares" : "Acres"}`
  );
  setT(
    "summaryTankLevel",
    `${currentData.tankLevel}% (${Math.round(farmerProfile.totalWaterLiters).toLocaleString()} L)`
  );
  const activeCropNames = cropsData.map((c) => (currentLang === "ta" ? c.nameTa.split(" ")[0] : c.nameEn.split(" ")[0])).join(", ");
  setT("summaryActiveCrops", activeCropNames);

  return finalDays;
}

function speakFarmerLoginSummary() {
  const days = recalculateSurvivalCountdown();
  const cropList = cropsData.map((c) => (currentLang === "ta" ? c.nameTa.split(" ")[0] : c.nameEn.split(" ")[0])).join(", ");
  const unitLabel = farmerProfile.landUnit === "hectares" ? "hectares" : "acres";

  if (!("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const message =
      currentLang === "ta"
        ? `வணக்கம் ${farmerProfile.name}. உங்கள் நிலம் ${farmerProfile.landSize} ஏக்கர். தொட்டி நீர்மட்டம் ${currentData.tankLevel} சதவீதம். பயிர்கள் ${cropList}. நீர் இருப்பு ${days} நாட்கள் நீடிக்கும்.`
        : `Welcome ${farmerProfile.name}. Your farm covers ${farmerProfile.landSize} ${unitLabel}. Your tank level is ${currentData.tankLevel} percent. Active crops are ${cropList}. Estimated water survival is ${days} days.`;

    const utt = new SpeechSynthesisUtterance(message);
    utt.lang = currentLang === "ta" ? "ta-IN" : "en-IN";
    window.speechSynthesis.speak(utt);
  } catch (err) {
    console.warn("Web Speech synthesis unavailable:", err);
  }
}

// ---------------------------------------------------------------------------
// Climate Monitor: 4-Tier Risk + Animated Cartoon Weather Visualizer
// ---------------------------------------------------------------------------
function updateClimateTierCards() {
  const risk = computeClimateRiskTier();
  const tierEl = document.getElementById("climateActiveTierText");
  const homeTier = document.getElementById("homeClimateTier");
  if (tierEl) {
    tierEl.innerText = `Active Tier: ${risk.label}`;
    tierEl.className = `text-xs font-extrabold ${risk.color}`;
  }
  if (homeTier) {
    homeTier.innerText = risk.label;
    homeTier.className = `font-extrabold ${
      risk.key === "severe"
        ? "text-red-300"
        : risk.key === "high"
        ? "text-orange-300"
        : risk.key === "moderate"
        ? "text-amber-300"
        : "text-emerald-300"
    }`;
  }

  document.querySelectorAll(".tier-card").forEach((card) => {
    const key = card.getAttribute("data-tier");
    if (key === risk.key) {
      card.classList.remove("opacity-75");
      card.classList.add("ring-2", "ring-offset-1", "ring-slate-900", "shadow-md");
    } else {
      card.classList.add("opacity-75");
      card.classList.remove("ring-2", "ring-offset-1", "ring-slate-900", "shadow-md");
    }
  });
}

function setWeatherDemoState(state, options = {}) {
  currentWeatherDemo = state;
  const skyRect = document.getElementById("svgSkyRect");
  const sceneBalanced = document.getElementById("svgSceneBalanced");
  const sceneOverheat = document.getElementById("svgSceneOverheat");
  const sceneOverrain = document.getElementById("svgSceneOverrain");
  const caption = document.getElementById("cartoonStatusCaption");

  [sceneBalanced, sceneOverheat, sceneOverrain].forEach((g) => g && g.classList.add("hidden"));

  if (state === "overheat") {
    if (skyRect) skyRect.setAttribute("fill", "url(#skyOverheat)");
    if (sceneOverheat) sceneOverheat.classList.remove("hidden");
    currentData.temp = 41.2;
    currentData.rain = 0;
    currentData.soilMoisture = 19;
    currentData.tankLevel = 22;
    currentData.salinity = 2.15;
    currentData.stressScore = 86;
    currentScenario = "elnino";
    if (caption) {
      caption.className = "p-4 rounded-2xl bg-orange-50 border border-orange-300 text-xs font-bold text-orange-950";
      caption.innerText =
        "☀️ Overheat / Drought State: Blazing sun, heat shimmer, sweating crop & farmer, cracked dry soil, and critical 22% tank meter (Salinity Lockout > 1.50 dS/m active).";
    }
    if (!options.skipAlert) {
      pushAlert({
        category: "overheat",
        severity: "CRITICAL",
        title: "Extreme Overheat & Drought Stress (41.2 °C)",
        detail: "Cartoon climate state switched to Overheat; salinity reached 2.15 dS/m (> 1.50 dS/m lockout).",
      });
    }
  } else if (state === "overrain") {
    if (skyRect) skyRect.setAttribute("fill", "url(#skyStorm)");
    if (sceneOverrain) sceneOverrain.classList.remove("hidden");
    currentData.temp = 24.5;
    currentData.rain = 64;
    currentData.soilMoisture = 94;
    currentData.tankLevel = 100;
    currentData.salinity = 0.35;
    currentData.stressScore = 82;
    currentScenario = "normal";
    if (caption) {
      caption.className = "p-4 rounded-2xl bg-indigo-50 border border-indigo-300 text-xs font-bold text-indigo-950";
      caption.innerText =
        "⛈️ Over-Rainfall / Flood State: Storm clouds, heavy rain streaks (64 mm/hr), overflowing 100% water tank, and emergency Drainage Alert active!";
    }
    if (!options.skipAlert) {
      pushAlert({
        category: "overrain",
        severity: "CRITICAL",
        title: "Over-Rainfall & Tank Overflow Alert (64 mm/hr)",
        detail: "Drainage gates opened automatically to prevent Paddy root waterlogging.",
      });
    }
  } else {
    if (skyRect) skyRect.setAttribute("fill", "url(#skyBalanced)");
    if (sceneBalanced) sceneBalanced.classList.remove("hidden");
    currentData.temp = 29.2;
    currentData.rain = 0;
    currentData.soilMoisture = 45;
    currentData.tankLevel = 78;
    currentData.salinity = 0.5;
    currentData.stressScore = 28;
    currentScenario = "normal";
    if (caption) {
      caption.className = "p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900";
      caption.innerText =
        "🌤️ Balanced Weather State: Steady sunlight, happy swaying green crops, and 78% healthy tank reserve.";
    }
  }

  renderAllPages();
}

function buildHybridPolicyBannerHtml() {
  return `<div class="p-2.5 rounded-xl bg-emerald-500/20 border border-cyan-300/40 text-emerald-100 text-[11px] font-bold flex items-center justify-between gap-2"><span>✓ Deterministic Firebase &amp; Telegram Policy Executed</span><span class="px-2.5 py-0.5 rounded-full bg-cyan-400/25 border border-cyan-300/50 text-cyan-100 text-[10px] font-extrabold whitespace-nowrap">Hybrid Policy Engine Active ✓</span></div>`;
}

function applyHybridStatusBadge(el, normalText, isFallback, defaultClass = "text-[11px] font-bold text-cyan-200") {
  if (!el) return;
  if (isFallback) {
    el.innerText = "Hybrid Policy Engine Active ✓";
    el.className = "px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-cyan-300/40 text-[11px] font-extrabold text-emerald-200";
  } else {
    el.innerText = normalText;
    el.className = defaultClass;
  }
}

// ---------------------------------------------------------------------------
// Unified Tamil Web Speech Controller (Browser speechSynthesis ta-IN primary)
// ---------------------------------------------------------------------------
const aquaReportSpeechTexts = {};
const aquaTamilSpeech = {
  supported: typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined",
  voices: [],
  tamilVoice: null,
  activeReportId: null,
  state: "idle", // 'idle' | 'playing' | 'paused'
  currentUtterance: null,
};

function isTamilAutoSpeakEnabled() {
  try {
    return localStorage.getItem("aquanexus_auto_speak_tamil") === "true";
  } catch {
    return false;
  }
}

function setTamilAutoSpeakEnabled(enabled) {
  try {
    localStorage.setItem("aquanexus_auto_speak_tamil", enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
  document.querySelectorAll(".aqua-auto-speak-toggle").forEach((chk) => {
    chk.checked = Boolean(enabled);
  });
}

function refreshTamilVoiceSelection() {
  if (!aquaTamilSpeech.supported) return null;
  try {
    const voices = window.speechSynthesis.getVoices() || [];
    aquaTamilSpeech.voices = voices;
    const exact = voices.find((v) => String(v.lang || "").toLowerCase() === "ta-in");
    const prefix = voices.find((v) => String(v.lang || "").toLowerCase().startsWith("ta"));
    const named = voices.find((v) => /tamil|தமிழ்/i.test(String(v.name || "")));
    aquaTamilSpeech.tamilVoice = exact || prefix || named || null;
  } catch {
    aquaTamilSpeech.tamilVoice = null;
  }
  return aquaTamilSpeech.tamilVoice;
}

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  refreshTamilVoiceSelection();
  if (typeof window.speechSynthesis.addEventListener === "function") {
    window.speechSynthesis.addEventListener("voiceschanged", () => {
      refreshTamilVoiceSelection();
      updateAllTamilSpeechControlsUI();
    });
  } else {
    window.speechSynthesis.onvoiceschanged = () => {
      refreshTamilVoiceSelection();
      updateAllTamilSpeechControlsUI();
    };
  }
}

function getTamilVoiceStatusInfo() {
  if (!aquaTamilSpeech.supported) {
    return {
      ok: false,
      message:
        "Voice playback is not supported in this browser. You can read the complete Tamil guidance above. / இந்த உலாவியில் குரல் வாசிப்பு ஆதரிக்கப்படவில்லை; மேலே உள்ள தமிழ் விளக்கத்தைப் படிக்கவும்.",
    };
  }
  const voice = refreshTamilVoiceSelection();
  if (!voice) {
    return {
      ok: false,
      message:
        "No Tamil (ta-IN) voice is installed on this device or browser yet. Pressing Play will try system speech; install a Tamil language voice in your OS/browser settings for clear pronunciation. / உங்கள் சாதனத்தில் தமிழ் (ta-IN) குரல் நிறுவப்படவில்லை; தெளிவான உச்சரிப்புக்கு சாதன அமைப்புகளில் தமிழ் குரலைச் சேர்க்கவும்.",
    };
  }
  return {
    ok: true,
    message: `Tamil Voice Ready (${voice.name} · ${voice.lang}) — 100% browser voice, zero API quota used.`,
  };
}

function updateAllTamilSpeechControlsUI() {
  const voiceInfo = getTamilVoiceStatusInfo();
  document.querySelectorAll("[data-speech-report-id]").forEach((bar) => {
    const rid = bar.getAttribute("data-speech-report-id");
    const isActive = aquaTamilSpeech.activeReportId === rid && aquaTamilSpeech.state !== "idle";
    const isPaused = isActive && aquaTamilSpeech.state === "paused";
    const playBtn = bar.querySelector("[data-speech-btn='play']");
    const pauseBtn = bar.querySelector("[data-speech-btn='pause']");
    const stopBtn = bar.querySelector("[data-speech-btn='stop']");
    const stateLabel = bar.querySelector("[data-speech-state]");
    const noticeEl = bar.querySelector("[data-speech-voice-notice]");

    if (playBtn) {
      playBtn.innerHTML = isPaused ? "▶ Resume Tamil" : isActive ? "🔊 Speaking..." : "▶ Play Tamil";
      playBtn.disabled = !aquaTamilSpeech.supported || (isActive && !isPaused);
    }
    if (pauseBtn) {
      pauseBtn.innerHTML = isPaused ? "▶ Resume" : "⏸ Pause";
      pauseBtn.disabled = !aquaTamilSpeech.supported || !isActive;
    }
    if (stopBtn) {
      stopBtn.disabled = !aquaTamilSpeech.supported || !isActive;
    }
    if (stateLabel) {
      stateLabel.innerText = isPaused ? "Paused" : isActive ? "Speaking Tamil (ta-IN)..." : "Ready";
    }
    if (noticeEl) {
      noticeEl.innerText = voiceInfo.message;
      noticeEl.className = voiceInfo.ok
        ? "text-[11px] font-medium text-emerald-800"
        : "text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2";
    }
  });
}

function stopTamilReportSpeech() {
  if (currentTamilAudio) {
    try {
      currentTamilAudio.pause();
    } catch {
      // ignore
    }
    currentTamilAudio = null;
  }
  if (aquaTamilSpeech.supported) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  aquaTamilSpeech.activeReportId = null;
  aquaTamilSpeech.state = "idle";
  aquaTamilSpeech.currentUtterance = null;
  updateAllTamilSpeechControlsUI();
}

function playTamilReportSpeech(reportId) {
  const fullText = aquaReportSpeechTexts[reportId];
  if (!fullText) return;

  if (aquaTamilSpeech.activeReportId === reportId && aquaTamilSpeech.state === "paused" && aquaTamilSpeech.supported) {
    try {
      window.speechSynthesis.resume();
      aquaTamilSpeech.state = "playing";
      updateAllTamilSpeechControlsUI();
      return;
    } catch {
      // fall through to fresh utterance
    }
  }

  if (!aquaTamilSpeech.supported) {
    updateAllTamilSpeechControlsUI();
    return;
  }

  stopTamilReportSpeech();
  const voice = refreshTamilVoiceSelection();
  try {
    const utt = new SpeechSynthesisUtterance(fullText);
    utt.lang = voice?.lang || "ta-IN";
    if (voice) utt.voice = voice;
    utt.rate = 0.96;
    utt.pitch = 1.0;

    utt.onstart = () => {
      aquaTamilSpeech.activeReportId = reportId;
      aquaTamilSpeech.state = "playing";
      updateAllTamilSpeechControlsUI();
    };
    utt.onpause = () => {
      if (aquaTamilSpeech.activeReportId === reportId) {
        aquaTamilSpeech.state = "paused";
        updateAllTamilSpeechControlsUI();
      }
    };
    utt.onresume = () => {
      if (aquaTamilSpeech.activeReportId === reportId) {
        aquaTamilSpeech.state = "playing";
        updateAllTamilSpeechControlsUI();
      }
    };
    utt.onend = () => {
      if (aquaTamilSpeech.activeReportId === reportId) {
        aquaTamilSpeech.activeReportId = null;
        aquaTamilSpeech.state = "idle";
        aquaTamilSpeech.currentUtterance = null;
        updateAllTamilSpeechControlsUI();
      }
    };
    utt.onerror = () => {
      if (aquaTamilSpeech.activeReportId === reportId) {
        aquaTamilSpeech.activeReportId = null;
        aquaTamilSpeech.state = "idle";
        aquaTamilSpeech.currentUtterance = null;
        updateAllTamilSpeechControlsUI();
      }
    };

    aquaTamilSpeech.activeReportId = reportId;
    aquaTamilSpeech.state = "playing";
    aquaTamilSpeech.currentUtterance = utt;
    updateAllTamilSpeechControlsUI();
    window.speechSynthesis.speak(utt);
  } catch (err) {
    console.warn("Web Speech Tamil error:", err);
    aquaTamilSpeech.activeReportId = null;
    aquaTamilSpeech.state = "idle";
    updateAllTamilSpeechControlsUI();
  }
}

function togglePauseTamilReportSpeech(reportId) {
  if (!aquaTamilSpeech.supported || aquaTamilSpeech.activeReportId !== reportId) return;
  try {
    if (aquaTamilSpeech.state === "paused") {
      window.speechSynthesis.resume();
      aquaTamilSpeech.state = "playing";
    } else if (aquaTamilSpeech.state === "playing") {
      window.speechSynthesis.pause();
      aquaTamilSpeech.state = "paused";
    }
  } catch (err) {
    console.warn("Web Speech pause/resume error:", err);
  }
  updateAllTamilSpeechControlsUI();
}

function buildCompleteTamilSpeechText(tamilObj = {}) {
  const parts = [];
  if (tamilObj.heading) parts.push(tamilObj.heading);
  if (tamilObj.situation) parts.push(tamilObj.situation);
  if (tamilObj.metricsSummary) parts.push(tamilObj.metricsSummary);
  if (Array.isArray(tamilObj.warnings) && tamilObj.warnings.length) {
    parts.push("முக்கிய எச்சரிக்கைகள்: " + tamilObj.warnings.join(". "));
  }
  if (Array.isArray(tamilObj.actions) && tamilObj.actions.length) {
    parts.push("பரிந்துரைக்கப்படும் நடவடிக்கைகள்: " + tamilObj.actions.join(". "));
  }
  if (tamilObj.conclusion) parts.push(tamilObj.conclusion);
  return parts.join(". ").replace(/\s+/g, " ").trim();
}

function renderFarmerAgentReport(containerId, report, options = {}) {
  const container = document.getElementById(containerId);
  if (!container || !report) return;

  const reportId = options.reportId || containerId;
  const eng = report.english || {};
  const ta = report.tamil || {};
  const integrity = report.dataIntegrity || {};

  const fullTamilText = buildCompleteTamilSpeechText(ta);
  aquaReportSpeechTexts[reportId] = fullTamilText;

  const sev = String(report.severity || "normal").toLowerCase();
  const headerTone =
    sev === "critical"
      ? "border-red-300 bg-gradient-to-r from-red-50 to-amber-50"
      : sev === "warning"
      ? "border-amber-300 bg-gradient-to-r from-amber-50 to-sky-50"
      : sev === "watch"
      ? "border-sky-300 bg-gradient-to-r from-sky-50 to-cyan-50"
      : "border-emerald-300 bg-gradient-to-r from-emerald-50 to-sky-50";

  const sevBadge =
    sev === "critical"
      ? `<span class="px-3 py-1 rounded-full bg-red-600 text-white text-xs font-extrabold">⚠️ Urgent Action Needed</span>`
      : sev === "warning"
      ? `<span class="px-3 py-1 rounded-full bg-amber-500 text-slate-950 text-xs font-extrabold">⚡ Attention Advisory</span>`
      : `<span class="px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-extrabold">✓ Safe &amp; Healthy</span>`;

  const engineBadge = integrity.fallbackUsed
    ? `<span class="px-2.5 py-1 rounded-full bg-emerald-100 border border-cyan-300 text-emerald-900 text-[11px] font-extrabold">Hybrid Policy Engine Active ✓</span>`
    : `<span class="px-2.5 py-1 rounded-full bg-sky-100 border border-sky-300 text-sky-900 text-[11px] font-extrabold">AI Advisor (${escapeHtmlClient(integrity.model || "gemini-3.8-flash")})</span>`;

  const syncBadge = integrity.firebaseSynced
    ? `<span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-[11px] font-bold">☁️ Farm Record Saved</span>`
    : `<span class="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold">💾 Local Session Only</span>`;

  const tgBadge =
    report.agentKey === "climate-warning" || report.agentKey === "water-arbitration" || report.agentKey === "crop-engine"
      ? integrity.telegramSent
        ? `<span class="px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-900 text-[11px] font-bold">📲 Telegram Alert Sent ✓</span>`
        : `<span class="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 text-[11px] font-bold">📲 Telegram Not Sent</span>`
      : "";

  const toneMap = {
    sky: { card: "bg-sky-50 border-sky-200", bar: "bg-[#0284c7]", text: "text-sky-950" },
    emerald: { card: "bg-emerald-50 border-emerald-200", bar: "bg-emerald-600", text: "text-emerald-950" },
    amber: { card: "bg-amber-50 border-amber-200", bar: "bg-amber-500", text: "text-amber-950" },
    red: { card: "bg-red-50 border-red-200", bar: "bg-red-600", text: "text-red-950" },
    indigo: { card: "bg-indigo-50 border-indigo-200", bar: "bg-indigo-600", text: "text-indigo-950" },
  };

  const metricsHtml = Array.isArray(report.metrics)
    ? report.metrics
        .map((m) => {
          const st = toneMap[m.tone] || toneMap.sky;
          const pct = typeof m.progressPct === "number" ? Math.max(0, Math.min(100, Math.round(m.progressPct))) : null;
          const tagCls =
            m.sourceTag === "Measured"
              ? "bg-white text-emerald-800 border-emerald-200"
              : m.sourceTag === "External Forecast"
              ? "bg-white text-indigo-800 border-indigo-200"
              : "bg-white text-slate-700 border-slate-200";
          return `
            <div class="p-4 rounded-2xl border ${st.card} ${st.text} flex flex-col justify-between gap-2.5 shadow-sm">
              <div class="flex items-start justify-between gap-2">
                <span class="text-xs font-extrabold uppercase tracking-wide opacity-80">${escapeHtmlClient(m.icon || "📊")} ${escapeHtmlClient(m.label)}</span>
                ${m.sourceTag ? `<span class="px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${tagCls}">${escapeHtmlClient(m.sourceTag)}</span>` : ""}
              </div>
              <p class="text-xl md:text-2xl font-extrabold tabular-nums leading-tight">${escapeHtmlClient(m.value)}</p>
              ${
                pct !== null
                  ? `<div class="w-full bg-white/80 rounded-full h-2 border border-black/5 overflow-hidden"><div class="${st.bar} h-2 rounded-full transition-all duration-500" style="width: ${pct}%"></div></div>`
                  : ""
              }
              <p class="text-xs font-semibold opacity-85 leading-snug">${escapeHtmlClient(m.subtext || "")}</p>
            </div>
          `;
        })
        .join("")
    : "";

  const enWarningsHtml =
    Array.isArray(eng.warnings) && eng.warnings.length
      ? `
      <div class="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-1.5">
        <p class="text-xs font-extrabold text-amber-900 uppercase tracking-wide">⚠️ Important Warnings</p>
        <ul class="space-y-1.5 text-sm font-semibold text-amber-950 list-disc pl-5">
          ${eng.warnings.map((w) => `<li>${escapeHtmlClient(w)}</li>`).join("")}
        </ul>
      </div>
    `
      : "";

  const enActionsHtml =
    Array.isArray(eng.actions) && eng.actions.length
      ? `
      <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
        <p class="text-xs font-extrabold text-[#0284c7] uppercase tracking-wide">✅ Recommended Steps</p>
        <ul class="space-y-2 text-sm font-semibold text-slate-800">
          ${eng.actions.map((a) => `<li class="flex items-start gap-2"><span class="text-emerald-600 font-extrabold">•</span><span>${escapeHtmlClient(a)}</span></li>`).join("")}
        </ul>
      </div>
    `
      : "";

  const taWarningsHtml =
    Array.isArray(ta.warnings) && ta.warnings.length
      ? `
      <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-1.5">
        <p class="text-xs font-extrabold text-amber-900">⚠️ முக்கிய எச்சரிக்கைகள்</p>
        <ul class="space-y-1.5 text-sm font-semibold text-amber-950 list-disc pl-5">
          ${ta.warnings.map((w) => `<li>${escapeHtmlClient(w)}</li>`).join("")}
        </ul>
      </div>
    `
      : "";

  const taActionsHtml =
    Array.isArray(ta.actions) && ta.actions.length
      ? `
      <div class="p-3.5 rounded-2xl bg-white border border-sky-200 space-y-1.5">
        <p class="text-xs font-extrabold text-[#0284c7]">✅ பரிந்துரைக்கப்படும் நடவடிக்கைகள்</p>
        <ul class="space-y-2 text-sm font-semibold text-slate-800">
          ${ta.actions.map((a) => `<li class="flex items-start gap-2"><span class="text-emerald-600 font-extrabold">•</span><span>${escapeHtmlClient(a)}</span></li>`).join("")}
        </ul>
      </div>
    `
      : "";

  const voiceInfo = getTamilVoiceStatusInfo();
  const autoSpeakChecked = isTamilAutoSpeakEnabled() ? "checked" : "";

  container.innerHTML = `
    <div class="rounded-3xl bg-white text-slate-900 border border-slate-200 shadow-lg overflow-hidden">
      <!-- Report Heading -->
      <div class="p-5 md:p-6 border-b ${headerTone} flex flex-wrap justify-between items-start gap-3">
        <div class="space-y-1.5">
          <p class="text-xs font-extrabold text-[#0284c7] uppercase tracking-wider">👨‍🌾 Farmer Advisory Report · English &amp; தமிழ்</p>
          <h3 class="text-lg md:text-xl font-extrabold text-slate-900 leading-snug">${escapeHtmlClient(eng.heading || "Farm Water Report")}</h3>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${sevBadge}
          ${engineBadge}
          ${syncBadge}
          ${tgBadge}
        </div>
      </div>

      <div class="p-5 md:p-6 space-y-5">
        <!-- English First: Situation -->
        <div class="space-y-2">
          <p class="text-xs font-extrabold text-slate-500 uppercase tracking-wider">Current Situation (English)</p>
          <p class="text-sm md:text-base font-medium text-slate-800 leading-relaxed">${escapeHtmlClient(eng.situation || "")}</p>
        </div>

        <!-- Large Visual Water Stat Cards -->
        ${metricsHtml ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">${metricsHtml}</div>` : ""}

        ${enWarningsHtml}
        ${enActionsHtml}

        <!-- English Conclusion -->
        ${
          eng.conclusion
            ? `<div class="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-sm font-bold text-sky-950 leading-relaxed">👉 ${escapeHtmlClient(eng.conclusion)}</div>`
            : ""
        }

        <!-- Tamil Translation & Voice Section Immediately Below -->
        <div class="rounded-2xl bg-gradient-to-br from-sky-50/90 to-emerald-50/70 border-2 border-sky-200 p-4 md:p-5 space-y-4 font-['Mukta_Malar']" data-speech-report-id="${escapeHtmlClient(reportId)}">
          <div class="flex flex-wrap justify-between items-center gap-3 border-b border-sky-200/80 pb-3">
            <div class="flex items-center gap-2.5">
              <span class="text-2xl" role="img" aria-label="Tamil voice speaker">🔊</span>
              <div>
                <p class="text-xs font-extrabold text-[#0369a1]">தமிழ் விளக்கம் மற்றும் குரல் வழிகாட்டி (Tamil Guidance &amp; Voice)</p>
                <h4 class="text-base md:text-lg font-extrabold text-slate-900 leading-snug">${escapeHtmlClient(ta.heading || "")}</h4>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 font-['Sora']">
              <button type="button" data-speech-btn="play" onclick="playTamilReportSpeech('${escapeHtmlClient(reportId)}')" class="px-3.5 py-2 rounded-xl bg-[#0284c7] hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-extrabold shadow-sm transition-colors">
                ▶ Play Tamil
              </button>
              <button type="button" data-speech-btn="pause" onclick="togglePauseTamilReportSpeech('${escapeHtmlClient(reportId)}')" disabled class="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-45 border border-slate-300 text-slate-800 text-xs font-extrabold transition-colors">
                ⏸ Pause
              </button>
              <button type="button" data-speech-btn="stop" onclick="stopTamilReportSpeech()" disabled class="px-3 py-2 rounded-xl bg-white hover:bg-red-50 disabled:opacity-45 border border-slate-300 text-red-700 text-xs font-extrabold transition-colors">
                ⏹ Stop
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-['Sora']">
            <label class="inline-flex items-center gap-2 cursor-pointer select-none font-bold text-slate-700 bg-white px-3 py-1.5 rounded-xl border border-slate-200">
              <input type="checkbox" class="aqua-auto-speak-toggle accent-[#0284c7]" ${autoSpeakChecked} onchange="setTamilAutoSpeakEnabled(this.checked)" />
              <span>Auto-Speak Tamil Report (Opt-in)</span>
            </label>
            <span data-speech-state class="text-xs font-extrabold text-[#0369a1]">Ready</span>
          </div>

          <div data-speech-voice-notice class="${voiceInfo.ok ? "text-[11px] font-medium text-emerald-800" : "text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"} font-['Sora']">
            ${escapeHtmlClient(voiceInfo.message)}
          </div>

          <p class="text-sm md:text-base font-semibold text-slate-800 leading-relaxed">${escapeHtmlClient(ta.situation || "")}</p>
          ${ta.metricsSummary ? `<p class="text-sm font-bold text-sky-950 bg-white/80 rounded-xl p-3 border border-sky-200 leading-relaxed">💧 ${escapeHtmlClient(ta.metricsSummary)}</p>` : ""}

          ${taWarningsHtml}
          ${taActionsHtml}

          ${
            ta.conclusion
              ? `<div class="p-3.5 rounded-2xl bg-emerald-100/80 border border-emerald-300 text-sm font-bold text-emerald-950 leading-relaxed">👉 ${escapeHtmlClient(ta.conclusion)}</div>`
              : ""
          }
        </div>
      </div>
    </div>
  `;

  updateAllTamilSpeechControlsUI();

  if (options.allowAutoSpeak !== false && isTamilAutoSpeakEnabled() && fullTamilText) {
    playTamilReportSpeech(reportId);
  }
}

function renderFarmerReportError(containerId, heading, message) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = `
    <div class="rounded-2xl bg-amber-50 border border-amber-300 p-4 md:p-5 text-slate-900 space-y-2">
      <p class="text-sm font-extrabold text-amber-900">⚠️ ${escapeHtmlClient(heading)}</p>
      <p class="text-sm font-medium text-slate-800">${escapeHtmlClient(message)}</p>
      <p class="text-sm font-semibold text-amber-950 font-['Mukta_Malar']">தகவலைப் பெறுவதில் தற்காலிக சிக்கல் ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும் அல்லது கீழே உள்ள தொழில்நுட்ப விவரங்களைப் பார்க்கவும்.</p>
    </div>
  `;
}

async function runClimateWarningAgent() {
  const box = document.getElementById("climateAgentTraceBox");
  const statusEl = document.getElementById("climateAgentStatus");
  const stepsEl = document.getElementById("climateAgentSteps");
  const sourcesEl = document.getElementById("climateAgentSources");
  const reportEl = document.getElementById("climateFarmerReport");
  const btn = document.getElementById("btnRunClimateAgent");
  const homeBadge = document.getElementById("homeElNinoBadge");

  if (box) box.classList.remove("hidden");
  applyHybridStatusBadge(statusEl, "Searching Niño 3.4 & TN Rain...", false, "text-[11px] font-bold text-amber-300");
  if (btn) btn.disabled = true;
  if (reportEl) {
    reportEl.innerHTML = `<div class="rounded-2xl bg-sky-50 border border-sky-200 p-5 text-sm font-bold text-sky-900">🛰️ Checking regional rainfall &amp; heat risk for your farm... / உங்கள் பகுதி வானிலை மற்றும் மழை நிலவரத்தை ஆய்வு செய்கிறது...</div>`;
  }
  if (stepsEl) {
    stepsEl.innerHTML = `<div class="p-2.5 rounded-xl bg-white/10 text-cyan-100">Running Gemini <code>gemini-3.8-flash</code> + Search Grounding for Pacific Niño 3.4 &amp; Tamil Nadu rainfall...</div>`;
  }
  if (sourcesEl) sourcesEl.innerHTML = "";

  try {
    const { res, data } = await fetchJsonWithRetry("/api/agents/climate-warning", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        telemetry: currentData,
        farmerProfile,
        region: "Tamil Nadu & Cauvery Delta",
        lang: currentLang,
      }),
    });
    if (!res.ok || !data.success) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const cs = data.climateState || {};
    if (homeBadge && cs.riskTier) {
      homeBadge.innerText = `Niño 3.4 · ${cs.riskTier.toUpperCase()}`;
    }

    if (cs.visualizerState) {
      setWeatherDemoState(cs.visualizerState, { skipAgent: true, skipAlert: true });
    }
    if (cs.telemetryAdjustment) {
      if (cs.telemetryAdjustment.temp !== undefined) currentData.temp = Number(cs.telemetryAdjustment.temp);
      if (cs.telemetryAdjustment.rain !== undefined) currentData.rain = Number(cs.telemetryAdjustment.rain);
      if (cs.telemetryAdjustment.soilMoisture !== undefined) currentData.soilMoisture = Number(cs.telemetryAdjustment.soilMoisture);
      if (cs.telemetryAdjustment.stressScore !== undefined) currentData.stressScore = Number(cs.telemetryAdjustment.stressScore);
    }

    if (data.telegramResult?.alert) {
      pushAlert({
        category: data.telegramResult.alert.category || "irregular",
        severity: data.telegramResult.alert.severity || "WARNING",
        title: data.telegramResult.alert.title || "Irregular Rainfall & Climate Warning",
        detail: `${data.telegramResult.alert.detail || ""} (${data.telegramResult.telegramNote || ""})`,
      });
    }

    if (data.farmerReport) {
      renderFarmerAgentReport("climateFarmerReport", data.farmerReport, { reportId: "climate_report" });
    }

    if (stepsEl && Array.isArray(data.toolTrace)) {
      const noticeHtml = data.fallbackUsed ? buildHybridPolicyBannerHtml() : "";
      stepsEl.innerHTML =
        noticeHtml +
        data.toolTrace
          .map(
            (t) => `
        <div class="p-2.5 rounded-xl bg-white/10 border border-white/15">
          <div class="flex justify-between">
            <strong class="text-cyan-200">Step ${t.step}: <code>${escapeHtmlClient(t.toolName)}</code></strong>
            <span class="text-white/60">${t.durationMs || 0} ms</span>
          </div>
          <p class="text-[11px] text-white/90 mt-1">${escapeHtmlClient(
            t.result?.nino34IndexSummary || t.result?.irregularRainfallSummary || t.result?.telegramNote || "Executed"
          )}</p>
        </div>
      `
          )
          .join("");
    }

    if (sourcesEl && Array.isArray(data.weatherSources)) {
      sourcesEl.innerHTML = data.weatherSources
        .map(
          (s) =>
            `<a href="${escapeHtmlClient(s.uri)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[10px] font-semibold text-white">🔗 ${escapeHtmlClient(s.title)}</a>`
        )
        .join("");
    }

    applyHybridStatusBadge(
      statusEl,
      data.telegramResult?.telegramSent ? "Synced & Telegram Sent ✓" : `Tier: ${(cs.riskTier || "updated").toUpperCase()}`,
      Boolean(data.fallbackUsed),
      "text-[11px] font-bold text-amber-300"
    );

    renderAllPages();
  } catch (err) {
    renderFarmerReportError("climateFarmerReport", "Unable to Complete Climate Check", err.message);
    if (statusEl) statusEl.innerText = "Error";
    if (stepsEl) {
      stepsEl.innerHTML = `<div class="p-2.5 rounded-xl bg-red-500/25 border border-red-300/40 text-red-100">${escapeHtmlClient(err.message)}</div>`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function fetchLiveWindyWeather() {
  const resultDiv = document.getElementById("windyForecastResults");
  if (resultDiv) {
    resultDiv.innerHTML = `<div class="p-4 rounded-xl bg-sky-50 border border-sky-200 text-xs font-bold text-sky-900">🛰️ Connecting to Official Windy Point Forecast API v2 (GFS Model)...</div>`;
  }
  try {
    const { res, data } = await fetchJsonWithRetry("/api/weather/windy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lat: 10.7905,
        lon: 78.7047,
        model: "gfs"
      }),
    });
    if (!res.ok || !data.success) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    const forecast = data.forecast || {};
    const temp = forecast.temp || [];
    const rh = forecast.rh || [];
    const precip = forecast.precip || forecast.past3hprecip || [];
    const wind = forecast.wind || [];
    const pressure = forecast.pressure || [];
    const dewpoint = forecast.dewpoint || [];

    const curTemp = temp[0] !== undefined ? (temp[0] > 100 ? (temp[0] - 273.15).toFixed(1) : temp[0].toFixed(1)) : "29.2";
    const curRh = rh[0] !== undefined ? Math.round(rh[0]) : "62";
    const curRain = precip[0] !== undefined ? Number(precip[0]).toFixed(1) : "0.0";
    const curPress = pressure[0] !== undefined ? Math.round(pressure[0]) : "1012";

    if (resultDiv) {
      resultDiv.innerHTML = `
        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900">
            <span>🟢 Official Windy API Connected (${data.model.toUpperCase()} Model)</span>
            <span class="text-[11px] text-emerald-700">Retrieved: ${new Date(data.retrievedAt).toLocaleTimeString()} · Cache: ${data.cached ? 'Yes' : 'Live'}</span>
          </div>
          <div class="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-500 font-bold block">Temperature</span>
              <p class="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">${curTemp} °C</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-500 font-bold block">Relative Humidity</span>
              <p class="text-xl font-extrabold text-[#0284c7] mt-1 tabular-nums">${curRh} %</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-500 font-bold block">Precipitation (Rain)</span>
              <p class="text-xl font-extrabold text-indigo-700 mt-1 tabular-nums">${curRain} mm</p>
            </div>
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-slate-500 font-bold block">Atmospheric Pressure</span>
              <p class="text-xl font-extrabold text-slate-900 mt-1 tabular-nums">${curPress} hPa</p>
            </div>
          </div>
          <div class="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 space-y-1">
            <p><strong>Coordinates:</strong> ${data.lat}, ${data.lon} (Cauvery Delta Farm Region)</p>
            <p><strong>Model Data Note:</strong> Official Windy GFS Point Forecast provides numerical weather prediction model data (not guaranteed real-time weather-station observations).</p>
          </div>
        </div>
      `;
    }
  } catch (err) {
    if (resultDiv) {
      resultDiv.innerHTML = `
        <div class="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
          <strong>Windy API Notice:</strong> ${escapeHtmlClient(err.message)}
          <p class="text-[11px] text-amber-800">To query live weather from Windy's Point Forecast API v2, configure a valid <code>WINDY_API_KEY</code> in Settings &gt; Secrets.</p>
        </div>
      `;
    }
  }
}

// ---------------------------------------------------------------------------
// Soil Health Page
// ---------------------------------------------------------------------------
function renderSoilHealth() {
  const sal = Number(currentData.salinity);
  const locked = sal > 1.5;
  const estPh = locked ? "8.2 pH" : "6.8 pH";
  const condText = locked
    ? "Alkaline / Saline Stress (> 1.50 dS/m)"
    : currentData.soilMoisture > 80
    ? "Waterlogged · Open Drains"
    : "Loamy · Neutral Optimal";

  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };
  setT("soilPageMoisture", `${currentData.soilMoisture}%`);
  setT("soilPageSalinity", `${sal.toFixed(2)} dS/m`);
  setT("soilPageTds", `${currentData.tds} PPM`);
  setT("soilPagePh", estPh);
  setT("soilPageCondition", condText);

  const lockEl = document.getElementById("soilPageLockBadge");
  const salEl = document.getElementById("soilPageSalinity");
  if (lockEl && salEl) {
    if (locked) {
      lockEl.innerText = "🔒 LOCKED (> 1.50 dS/m Breach)";
      lockEl.className = "text-xs font-extrabold text-red-600 mt-2";
      salEl.className = "text-3xl font-extrabold text-red-600 mt-1";
    } else {
      lockEl.innerText = "✓ SAFE (≤ 1.50 dS/m)";
      lockEl.className = "text-xs font-extrabold text-emerald-700 mt-2";
      salEl.className = "text-3xl font-extrabold text-emerald-600 mt-1";
    }
  }

  const grid = document.getElementById("soilRecommendationsGrid");
  if (grid) {
    const recs = [
      {
        crop: "🌾 Sugarcane (Zone A)",
        ecLimit: "Max Safe EC: 1.50 dS/m",
        advice: locked
          ? "Intake valve LOCKED due to high salinity. Apply gypsum soil amendment and trash mulching until EC drops below 1.50 dS/m."
          : "Maintain 50–60% moisture with trash mulching; shift to micro-drip during high heat.",
        tone: locked ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-200",
      },
      {
        crop: "🌱 Paddy Rice (Zone B)",
        ecLimit: "Priority Food Crop · EC ≤ 1.50 dS/m",
        advice:
          currentData.rain > 35
            ? "Over-rainfall detected: open field bund drainage outlets to keep standing water at 3–5 cm."
            : "Alternate Wetting and Drying (AWD) saves 25% water while sustaining grain fill.",
        tone: "bg-emerald-50 border-emerald-200",
      },
      {
        crop: "🌽 Wheat Crop (Zone C)",
        ecLimit: "Moderate Tolerance · Loamy Bed",
        advice: "Use micro-drip pulses at dawn; avoid midday irrigation when air temperature exceeds 35 °C.",
        tone: "bg-sky-50 border-sky-200",
      },
    ];
    grid.innerHTML = recs
      .map(
        (r) => `
      <div class="p-4 rounded-2xl border ${r.tone} space-y-2">
        <p class="font-extrabold text-sm text-slate-900">${r.crop}</p>
        <p class="text-[11px] font-bold text-[#0284c7]">${r.ecLimit}</p>
        <p class="text-slate-700 leading-relaxed">${r.advice}</p>
      </div>
    `
      )
      .join("");
  }
}

// ---------------------------------------------------------------------------
// Water Management & Accountability
// ---------------------------------------------------------------------------
function logWaterUsage() {
  const input = document.getElementById("logUsageInput");
  const amt = Math.max(10, parseFloat(input?.value) || 250);
  waterAccountability.todayUsed += amt;
  waterAccountability.weeklyUsed += amt;
  waterAccountability.monthlyUsed += amt;
  farmerProfile.totalWaterLiters = Math.max(0, farmerProfile.totalWaterLiters - amt);
  currentData.tankLevel = Math.min(
    100,
    Math.round((farmerProfile.totalWaterLiters / Math.max(500, farmerProfile.tankSizeLiters)) * 100)
  );
  localStorage.setItem("aquanexus_farmer_profile", JSON.stringify(farmerProfile));
  syncProfileInputs();
  persistFarmerProfileToServer(farmerProfile);
  renderAllPages();

  if (currentData.tankLevel < 20) {
    runWaterArbitrationAgent("usage_dropped_below_20pct");
  }
}

function renderWaterManagement() {
  const catchment = Math.max(20, parseFloat(document.getElementById("wmCatchmentArea")?.value) || 250);
  const effectiveRainMm = currentData.rain > 0 ? currentData.rain : 8.6;
  const rainwaterHarvested = latestAiBudget?.rainwaterHarvestedLiters ?? Math.round(catchment * effectiveRainMm * 0.85);
  const gwRecharge = latestAiBudget?.groundwaterRechargeLitersDay ?? (currentData.rain > 10 ? Math.round(catchment * 4.5) : 680);
  const daysUntilNextRain =
    latestAiBudget?.daysUntilNextRain ??
    (currentScenario === "elnino" || currentData.temp > 36 ? 12 : currentData.rain > 0 ? 0 : 4);

  const storeReserve = latestAiBudget?.reserveTargetLiters ?? Math.round(farmerProfile.totalWaterLiters * 0.4);
  const usableBudget = Math.max(0, farmerProfile.totalWaterLiters - storeReserve);
  const dailyAllowed = latestAiBudget?.dailyAllowedLiters ?? Math.round(usableBudget / Math.max(1, daysUntilNextRain + 2));

  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };

  setT("wmTodayUsed", `${waterAccountability.todayUsed.toLocaleString()} L`);
  setT("wmWeeklyUsed", `${waterAccountability.weeklyUsed.toLocaleString()} L`);
  setT("wmMonthlyUsed", `${waterAccountability.monthlyUsed.toLocaleString()} L`);
  setT("wmWaterSaved", `${waterAccountability.waterSaved.toLocaleString()} L`);
  setT("wmRemaining", `${Math.round(farmerProfile.totalWaterLiters).toLocaleString()} L`);

  setT("wmRainHarvested", `${rainwaterHarvested.toLocaleString()} L`);
  setT("wmGwRecharge", `+${gwRecharge.toLocaleString()} L/day`);
  setT("wmDaysNextRain", daysUntilNextRain === 0 ? "Raining Now" : `${daysUntilNextRain} Days`);
  setT("wmDailyAllowed", `${dailyAllowed.toLocaleString()} L/day`);
  setT("wmStoreReserve", `${storeReserve.toLocaleString()} L`);
}

async function runWaterBudgetAgent() {
  const box = document.getElementById("waterBudgetAgentBox");
  const statusEl = document.getElementById("waterBudgetAgentStatus");
  const stepsEl = document.getElementById("waterBudgetAgentSteps");
  const sourcesEl = document.getElementById("waterBudgetAgentSources");
  const reportEl = document.getElementById("waterBudgetFarmerReport");
  const btn = document.getElementById("btnRunWaterBudgetAgent");
  const catchmentAreaM2 = Math.max(20, parseFloat(document.getElementById("wmCatchmentArea")?.value) || 250);

  if (box) box.classList.remove("hidden");
  applyHybridStatusBadge(statusEl, "Calculating Tank Budget...", false, "text-[11px] font-bold text-cyan-200");
  if (btn) btn.disabled = true;
  if (reportEl) {
    reportEl.innerHTML = `<div class="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 text-sm font-bold text-emerald-900">💧 Calculating your daily water allowance and protected tank reserve... / உங்கள் தினசரி நீர் அளவு மற்றும் பாதுகாப்பு இருப்பைக் கணக்கிடுகிறது...</div>`;
  }
  if (stepsEl) {
    stepsEl.innerHTML = `<div class="p-2.5 rounded-xl bg-white/10 text-emerald-100">Running Water Budget Agent (Firebase reserve inspect + safe daily allowance commit)...</div>`;
  }
  if (sourcesEl) sourcesEl.innerHTML = "";

  try {
    const { res, data } = await fetchJsonWithRetry("/api/agents/water-budget", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        farmerProfile,
        telemetry: currentData,
        waterAccountability,
        catchmentAreaM2,
        lang: currentLang,
      }),
    });
    if (!res.ok || !data.success) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    if (data.budgetResult) {
      latestAiBudget = data.budgetResult;
      if (data.budgetResult.accountability) {
        waterAccountability = { ...waterAccountability, ...data.budgetResult.accountability };
      }
    }

    if (data.farmerReport) {
      renderFarmerAgentReport("waterBudgetFarmerReport", data.farmerReport, { reportId: "water_budget_report" });
    }

    if (stepsEl && Array.isArray(data.toolTrace)) {
      const noticeHtml = data.fallbackUsed ? buildHybridPolicyBannerHtml() : "";
      stepsEl.innerHTML =
        noticeHtml +
        data.toolTrace
          .map(
            (t) => `
        <div class="p-2.5 rounded-xl bg-white/10 border border-white/15">
          <div class="flex justify-between">
            <strong class="text-emerald-300">Step ${t.step}: <code>${escapeHtmlClient(t.toolName)}</code></strong>
            <span class="text-white/60">${t.durationMs || 0} ms</span>
          </div>
          <p class="text-[11px] text-white/90 mt-1">${escapeHtmlClient(
            t.result?.budgetRationale ||
              (t.result?.totalWaterLiters !== undefined
                ? `Read Tank Reserve: ${t.result.totalWaterLiters.toLocaleString()} L / ${t.result.tankSizeLiters.toLocaleString()} L`
                : "Executed")
          )}</p>
        </div>
      `
          )
          .join("");
    }

    if (sourcesEl && Array.isArray(data.weatherSources)) {
      sourcesEl.innerHTML = data.weatherSources
        .map(
          (s) =>
            `<a href="${escapeHtmlClient(s.uri)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[10px] font-semibold text-white">🔗 ${escapeHtmlClient(s.title)}</a>`
        )
        .join("");
    }

    applyHybridStatusBadge(
      statusEl,
      data.budgetResult
        ? `Allowance: ${data.budgetResult.dailyAllowedLiters.toLocaleString()} L/day · Reserve: ${data.budgetResult.reserveTargetLiters.toLocaleString()} L`
        : "Budget Updated ✓",
      Boolean(data.fallbackUsed),
      "text-[11px] font-bold text-cyan-200"
    );

    renderAllPages();
  } catch (err) {
    renderFarmerReportError("waterBudgetFarmerReport", "Unable to Update Water Budget", err.message);
    if (statusEl) statusEl.innerText = "Error";
    if (stepsEl) {
      stepsEl.innerHTML = `<div class="p-2.5 rounded-xl bg-red-500/25 border border-red-300/40 text-red-100">${escapeHtmlClient(err.message)}</div>`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Smart Irrigation: Pumps, Valves, Drip Schedule, Multi-Farmer Water Sharing
// ---------------------------------------------------------------------------
function renderIrrigationControls() {
  const lockedBySalinity = Number(currentData.salinity) > 1.5;
  const listEl = document.getElementById("valveControlsList");

  const valvesMeta = [
    { key: "mainIntakeValve", label: "Main Borewell Intake Pump", lockable: true },
    { key: "sugarcaneValve", label: "Zone A · Sugarcane Valve", lockable: true },
    { key: "paddyValve", label: "Zone B · Paddy Rice Priority Valve", lockable: false },
    { key: "wheatValve", label: "Zone C · Wheat Micro-Drip Valve", lockable: false },
  ];

  if (listEl) {
    listEl.innerHTML = valvesMeta
      .map((v) => {
        const status = valveStates[v.key] || "OPEN_NOMINAL";
        const isLocked = status.includes("LOCKED") || (lockedBySalinity && v.lockable);
        const badgeText = isLocked ? "🔒 LOCKED (Salinity/Quota)" : status;
        return `
        <div class="flex items-center justify-between p-3 rounded-xl border ${
          isLocked ? "bg-red-50 border-red-200" : "bg-slate-50 border-slate-200"
        }">
          <div>
            <p class="font-extrabold text-slate-900">${v.label}</p>
            <p class="text-[11px] font-bold ${isLocked ? "text-red-700" : "text-emerald-700"}">${badgeText}</p>
          </div>
          <button type="button" onclick="toggleValve('${v.key}')" class="px-3 py-1.5 rounded-lg text-xs font-extrabold ${
          isLocked
            ? "bg-red-600 text-white hover:bg-red-700"
            : "bg-emerald-600 text-white hover:bg-emerald-700"
        }">
            ${isLocked ? "Unlock / Check" : "Open · Toggle"}
          </button>
        </div>
      `;
      })
      .join("");
  }

  const shareBody = document.getElementById("waterSharingTableBody");
  if (shareBody) {
    shareBody.innerHTML = sharingCluster
      .map(
        (row) => `
      <tr>
        <td class="p-3 font-bold text-slate-900">${escapeHtmlClient(row.name)}</td>
        <td class="p-3">${escapeHtmlClient(row.zone)}</td>
        <td class="p-3 font-bold">${escapeHtmlClient(row.reserve)}</td>
        <td class="p-3 text-[#0284c7] font-bold">${escapeHtmlClient(row.delta)}</td>
        <td class="p-3 font-extrabold ${
          row.status.includes("DEFICIT") || row.status.includes("Receiving") || row.status.includes("Awaiting")
            ? "text-red-700"
            : "text-emerald-700"
        }">${escapeHtmlClient(row.status)}</td>
      </tr>
    `
      )
      .join("");
  }

  const demoListEl = document.getElementById("farmerDemoNetworkList");
  if (demoListEl) {
    demoListEl.innerHTML = clusterFarmers
      .map((f) => {
        const cap = Math.max(500, Number(f.tankSizeLiters || 25000));
        const avail = Math.max(0, Number(f.totalWaterLiters || 0));
        const pct = Math.round((avail / cap) * 100);
        const isDeficit = pct < 20;
        const isSurplus = pct > 60;
        const cardTone = isDeficit
          ? "bg-red-50 border-red-200 text-red-900"
          : isSurplus
          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
          : "bg-slate-50 border-slate-200 text-slate-800";
        const badgeTone = isDeficit
          ? "bg-red-600 text-white"
          : isSurplus
          ? "bg-emerald-600 text-white"
          : "bg-slate-600 text-white";
        const badgeLabel = isDeficit ? "DEFICIT (<20%)" : isSurplus ? "SURPLUS (>60%)" : "BALANCED";
        return `
        <div class="p-4 rounded-2xl border ${cardTone} space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <p class="font-extrabold text-sm">${escapeHtmlClient(f.name)}</p>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeTone}">${badgeLabel}</span>
          </div>
          <p class="text-[11px] font-semibold opacity-80">${escapeHtmlClient(f.zone || "Cluster Node")}</p>
          <p class="text-xs font-extrabold tabular-nums">Reserve: ${pct}% (${Math.round(avail).toLocaleString()} / ${Math.round(cap).toLocaleString()} L)</p>
          <p class="text-[11px] font-bold">${escapeHtmlClient(f.status || badgeLabel)}</p>
        </div>
      `;
      })
      .join("");
  }
}

async function toggleValve(key) {
  if (Number(currentData.salinity) > 1.5 && (key === "mainIntakeValve" || key === "sugarcaneValve")) {
    pushAlert({
      category: "drought",
      severity: "CRITICAL",
      title: "Salinity Lockout Enforced (> 1.50 dS/m)",
      detail: `Manual unlock blocked on ${key}: current salinity ${currentData.salinity} dS/m exceeds 1.50 dS/m limit.`,
    });
    renderIrrigationControls();
    return;
  }
  valveStates[key] = valveStates[key] === "OPEN_NOMINAL" ? "THROTTLED_50PCT" : "OPEN_NOMINAL";
  renderIrrigationControls();

  const statusEl = document.getElementById("valveSyncStatus");
  try {
    const { data } = await fetchJsonWithRetry("/api/valves/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ valves: valveStates, salinityDsM: currentData.salinity }),
    });
    if (statusEl) statusEl.innerText = data.firebaseSynced ? "Synced to RTDB ✓" : "Updated Locally";
  } catch {
    if (statusEl) statusEl.innerText = "Updated Locally";
  }
}

function saveDripSchedule() {
  const msg = document.getElementById("dripSaveMsg");
  if (msg) {
    msg.classList.remove("hidden");
    setTimeout(() => msg.classList.add("hidden"), 3000);
  }
}

async function seedDemoMultiFarmerNetwork() {
  const btnFarmer = document.getElementById("btnSeedDemoFarmer");
  const btnIrrig = document.getElementById("btnSeedDemoIrrigation");
  const farmerStatus = document.getElementById("farmerDemoSeedStatus");
  const irrigStatus = document.getElementById("irrigationDemoSeedStatus");

  const demoFarmers = [
    {
      farmerId: "farmer_ramiz",
      name: "Farmer Ramiz",
      phone: "+919597268190",
      zone: "Zone 1 · Paddy Field (Deficit / Needs Water)",
      waterSource: "Farm Tank Reserve",
      landSize: 4.5,
      landUnit: "acres",
      totalWaterLiters: 2800,
      tankSizeLiters: 20000,
      crops: ["Paddy Rice", "Vegetables"],
      delta: "Needs +4,500 L",
      status: "CRITICAL DEFICIT (14%)",
    },
    {
      farmerId: "farmer_murugan",
      name: "Farmer Murugan",
      phone: "+919840112345",
      zone: "Zone 2 · Surplus Water Tank (85%)",
      waterSource: "Community Tank (85% Full)",
      landSize: 3.0,
      landUnit: "acres",
      totalWaterLiters: 21250,
      tankSizeLiters: 25000,
      crops: ["Paddy Rice"],
      delta: "+8,750 L Surplus",
      status: "Surplus Tank (85%)",
    },
    {
      farmerId: "farmer_kavitha",
      name: "Farmer Kavitha",
      phone: "+919710288391",
      zone: "Zone 3 · Surplus Borewell (75%)",
      waterSource: "Deep Borewell (75% Yield)",
      landSize: 3.5,
      landUnit: "acres",
      totalWaterLiters: 18000,
      tankSizeLiters: 24000,
      crops: ["Finger Millet", "Pulses"],
      delta: "+6,000 L Surplus",
      status: "Surplus Borewell (75%)",
    },
  ];

  if (btnFarmer) btnFarmer.disabled = true;
  if (btnIrrig) btnIrrig.disabled = true;
  if (farmerStatus) farmerStatus.innerText = "Seeding 3 demo farmer profiles to Firebase RTDB...";
  if (irrigStatus) {
    irrigStatus.classList.remove("hidden");
    irrigStatus.innerText = "Seeding 3 demo farmer profiles to Firebase RTDB...";
  }

  clusterFarmers = demoFarmers.map((f) => ({ ...f }));
  farmerProfile = {
    farmerId: "farmer_ramiz",
    name: "Farmer Ramiz",
    phone: "+919597268190",
    landSize: 4.5,
    landUnit: "acres",
    totalWaterLiters: 2800,
    tankSizeLiters: 20000,
  };
  loggedInIdentifier = farmerProfile.phone;
  currentData.tankLevel = 14;
  localStorage.setItem("aquanexus_farmer_profile", JSON.stringify(farmerProfile));
  syncProfileInputs();

  const sidebarName = document.getElementById("sidebarUserName");
  const sessionBadge = document.getElementById("userSessionBadge");
  if (sidebarName) sidebarName.innerText = farmerProfile.name;
  if (sessionBadge) sessionBadge.innerText = `${loggedInIdentifier} (${currentSubRole.toUpperCase()})`;

  syncSharingClusterFromFarmers();
  renderAllPages();

  // Attempt direct Firebase SDK write as well as server-side seed endpoint
  const farmersMap = {};
  demoFarmers.forEach((f) => {
    farmersMap[f.farmerId] = { ...f, updatedAt: new Date().toISOString() };
  });
  try {
    if (typeof firebase !== "undefined" && firebase.apps && firebase.apps.length) {
      firebase.database().ref("farmers").set(farmersMap).catch(() => {});
    }
  } catch {
    // ignore client SDK rule restrictions
  }

  try {
    const { data } = await fetchJsonWithRetry("/api/farmers/seed-demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ farmers: demoFarmers }),
    });
    const syncLabel = data.firebaseSynced ? "Firebase RTDB synced ✓" : "Cluster registry ready (Firebase rule mirror active)";
    const msg = `✓ Seeded 3 farmers (${syncLabel}): Farmer Ramiz (14% Deficit · Needs Water), Farmer Murugan (85% Tank Surplus), Farmer Kavitha (75% Borewell Surplus). Click "Run Multi-Farmer Water Check" to trigger Telegram sharing.`;
    if (farmerStatus) {
      farmerStatus.innerText = msg;
      farmerStatus.className = "text-xs font-bold text-emerald-700";
    }
    if (irrigStatus) {
      irrigStatus.innerText = msg;
      irrigStatus.className = "text-xs font-bold text-emerald-700";
    }
    pushAlert({
      category: "sharing",
      severity: "INFO",
      title: "Demo Multi-Farmer Network Seeded (3 Profiles)",
      detail: "Farmer Ramiz (14% Deficit), Farmer Murugan (85% Tank Surplus), and Farmer Kavitha (75% Borewell Surplus) populated for water arbitration.",
    });
    renderAllPages();
  } catch (err) {
    const errMsg = `Seeded locally in UI; server sync notice: ${err.message}`;
    if (farmerStatus) farmerStatus.innerText = errMsg;
    if (irrigStatus) irrigStatus.innerText = errMsg;
  } finally {
    if (btnFarmer) btnFarmer.disabled = false;
    if (btnIrrig) btnIrrig.disabled = false;
  }
}

function triggerWaterShareAction() {
  clusterFarmers[0].delta = "-300 L Shared";
  clusterFarmers[0].status = "Sharing Surplus";
  clusterFarmers[1].delta = "Fulfilled +300 L";
  clusterFarmers[1].status = "Hydrated via Pool";
  syncSharingClusterFromFarmers();
  waterAccountability.waterSaved += 300;
  pushAlert({
    category: "sharing",
    severity: "INFO",
    title: "Multi-Farmer Water Share Completed (+300 L)",
    detail: `${farmerProfile.name} transferred 300 L from tank surplus to ${clusterFarmers[1].name}.`,
  });
  renderAllPages();
}

function simulateFarmerCriticalDeficit() {
  // Drop Farmer #2 below 20% tank reserve (3,200 L / 20,000 L = 16%) while neighbor remains > 60%
  clusterFarmers[1].totalWaterLiters = 3200;
  clusterFarmers[1].tankSizeLiters = 20000;
  clusterFarmers[1].delta = "Needs +2,500 L";
  clusterFarmers[1].status = "CRITICAL DEFICIT (<20%)";
  syncSharingClusterFromFarmers();
  renderAllPages();
  runWaterArbitrationAgent("simulated_critical_deficit_below_20pct");
}

async function runWaterArbitrationAgent(triggerReason = "manual_arbitration") {
  const traceContainers = [
    {
      box: document.getElementById("arbitrationAgentTraceBox"),
      reportId: "arbitrationFarmerReport",
      speechKey: "arbitration_irrigation_report",
      status: document.getElementById("arbitrationAgentStatus"),
      steps: document.getElementById("arbitrationAgentSteps"),
    },
    {
      box: document.getElementById("farmerArbitrationTraceBox"),
      reportId: "farmerArbitrationFarmerReport",
      speechKey: "arbitration_farmer_report",
      status: document.getElementById("farmerArbitrationStatus"),
      steps: document.getElementById("farmerArbitrationSteps"),
    },
  ];
  const btns = [document.getElementById("btnRunArbitrationAgent"), document.getElementById("btnRunArbitrationFarmer")];

  traceContainers.forEach((c) => {
    if (c.box) c.box.classList.remove("hidden");
    const rEl = document.getElementById(c.reportId);
    if (rEl) {
      rEl.innerHTML = `<div class="rounded-2xl bg-indigo-50 border border-indigo-200 p-5 text-sm font-bold text-indigo-950">⚖️ Checking water tanks across neighboring farmers... / அண்டை விவசாயிகளின் தொட்டி நீர் அளவுகளைச் சரிபார்க்கிறது...</div>`;
    }
    applyHybridStatusBadge(c.status, "Scanning Firebase Farmer Reserves...", false, "text-[11px] font-bold text-cyan-200");
    if (c.steps) {
      c.steps.innerHTML = `<div class="p-2 rounded-xl bg-white/10 text-indigo-200">Analyzing all <code>farmers/{farmerId}</code> reserves in Firebase &amp; preparing Telegram sharing alert...</div>`;
    }
  });
  btns.forEach((b) => {
    if (b) b.disabled = true;
  });

  const risk = computeClimateRiskTier();

  try {
    const { res, data } = await fetchJsonWithRetry("/api/agents/water-arbitration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        farmers: clusterFarmers,
        telemetry: currentData,
        riskTier: risk.key,
        lang: currentLang,
        triggerReason,
        replaceRegistry: true,
      }),
    });
    if (!res.ok || !data.success) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    if (Array.isArray(data.scanResult?.allProfiles)) {
      data.scanResult.allProfiles.forEach((p) => {
        const idx = clusterFarmers.findIndex((f) => f.farmerId === p.farmerId || f.phone === p.phone);
        if (idx >= 0) {
          clusterFarmers[idx].totalWaterLiters = p.totalWaterLiters;
          clusterFarmers[idx].tankSizeLiters = p.tankSizeLiters;
          clusterFarmers[idx].status =
            p.tankPct < 20 ? `CRITICAL DEFICIT (${p.tankPct}%)` : p.tankPct > 60 ? `Surplus Ready (${p.tankPct}%)` : "Balanced";
        }
      });
    }

    if (data.arbitrationResult) {
      const arb = data.arbitrationResult;
      const deficitIdx = clusterFarmers.findIndex(
        (f) => f.name.toLowerCase().includes(arb.deficitFarmerName.toLowerCase()) || f.phone === arb.deficitFarmerPhone
      );
      if (deficitIdx >= 0) {
        clusterFarmers[deficitIdx].delta = `Requested +${arb.neededLiters.toLocaleString()} L`;
        clusterFarmers[deficitIdx].status = "Awaiting Telegram Share";
      }
      pushAlert({
        category: "sharing",
        severity: "CRITICAL",
        title: `Water Arbitration: ${arb.deficitFarmerName} Needs ${arb.neededLiters.toLocaleString()} L`,
        detail: `Matched Surplus Neighbor: ${arb.donorFarmerName}. ${arb.telegramNote} Buttons: [Approve Water Share] [Decline].`,
      });
    }

    syncSharingClusterFromFarmers();
    renderAllPages();

    if (data.farmerReport) {
      traceContainers.forEach((c, idx) => {
        renderFarmerAgentReport(c.reportId, data.farmerReport, {
          reportId: c.speechKey,
          allowAutoSpeak: idx === 0,
        });
      });
    }

    const noticeHtml = data.fallbackUsed ? buildHybridPolicyBannerHtml() : "";
    const traceHtml =
      noticeHtml +
      (Array.isArray(data.toolTrace)
        ? data.toolTrace
            .map(
              (t) => `
        <div class="p-2.5 rounded-xl bg-white/10 border border-white/15">
          <div class="flex justify-between">
            <strong class="text-indigo-300">Step ${t.step}: <code>${escapeHtmlClient(t.toolName)}</code></strong>
            <span class="text-white/60">${t.durationMs || 0} ms</span>
          </div>
          <p class="text-[11px] text-white/90 mt-1">${escapeHtmlClient(
            t.toolName === "scanAllFirebaseFarmerReserves"
              ? `Scanned ${t.result?.totalFarmersScanned || 0} farmers · Deficit (<20%): ${t.result?.deficitFarmers?.length || 0} · Surplus (>60%): ${t.result?.surplusFarmers?.length || 0}`
              : t.result?.telegramNote || "Arbitration proposal dispatched"
          )}</p>
        </div>
      `
            )
            .join("")
        : "");

    const statusLabel = data.arbitrationResult?.telegramSent
      ? `Telegram Sent (#${data.arbitrationResult.telegramMessageId}) ✓`
      : data.arbitrationResult
      ? "Arbitration Logged ✓"
      : "All Farmers Nominal";

    traceContainers.forEach((c) => {
      if (c.steps && traceHtml) c.steps.innerHTML = traceHtml;
      applyHybridStatusBadge(c.status, statusLabel, Boolean(data.fallbackUsed), "text-[11px] font-bold text-cyan-200");
    });
  } catch (err) {
    traceContainers.forEach((c) => {
      renderFarmerReportError(c.reportId, "Unable to Check Community Water Network", err.message);
      if (c.status) c.status.innerText = "Error";
      if (c.steps) {
        c.steps.innerHTML = `<div class="p-2.5 rounded-xl bg-red-500/25 border border-red-300/40 text-red-100">${escapeHtmlClient(err.message)}</div>`;
      }
    });
  } finally {
    btns.forEach((b) => {
      if (b) b.disabled = false;
    });
  }
}

// ---------------------------------------------------------------------------
// AI Farm Advisor: Crop Calculator + Farmer AI Advisor Agent (Page 7)
// ---------------------------------------------------------------------------
function runCropCalculator() {
  const crop = document.getElementById("calcCrop")?.value || "paddy";
  const acres = Math.max(0.5, parseFloat(document.getElementById("calcAcres")?.value) || 2.5);
  const method = document.getElementById("calcMethod")?.value || "drip";

  const basePerAcre = { paddy: 720, sugarcane: 980, wheat: 480, millet: 310 }[crop] || 600;
  const methodFactor = { drip: 0.55, sprinkler: 0.75, flood: 1.0 }[method] || 1.0;
  const savingsPct = Math.round((1 - methodFactor) * 100);

  const dailyLiters = Math.round(basePerAcre * acres * methodFactor);
  const seasonLiters = dailyLiters * 120;
  const autonomyDays = Math.max(0.5, Number((farmerProfile.totalWaterLiters / Math.max(1, dailyLiters)).toFixed(1)));

  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };
  setT("calcDailyOut", `${dailyLiters.toLocaleString()} L/day`);
  setT("calcSeasonOut", `${seasonLiters.toLocaleString()} L`);
  setT("calcSavingsOut", savingsPct > 0 ? `${savingsPct}% Saved` : "0% (Baseline)");
  setT("calcDaysOut", `${autonomyDays} Days`);
}

function askAdvisorAboutPlan() {
  const crop = document.getElementById("calcCrop")?.value || "paddy";
  const acres = document.getElementById("calcAcres")?.value || "2.5";
  const method = document.getElementById("calcMethod")?.value || "drip";
  const daily = document.getElementById("calcDailyOut")?.innerText || "";
  const input = document.getElementById("advisorChatInput");
  if (input) {
    input.value = `I want to plant ${acres} acres of ${crop} using ${method} irrigation (${daily}). Check my Firebase land size and tank reserve.`;
    sendAdvisorPageChat();
  }
}

function quickAdvisorPrompt(text) {
  const input = document.getElementById("advisorChatInput");
  if (input) {
    input.value = text;
    sendAdvisorPageChat();
  }
}

function syncFastChatToggle(checked) {
  const chkFloat = document.getElementById("chkFastChat");
  if (chkFloat) chkFloat.checked = checked;
  updateChatModelLabel();
}

function renderAdvisorPlanCard(data) {
  const card = document.getElementById("advisorAgentPlanCard");
  if (!card) return;
  card.classList.remove("hidden");

  const plan = data.structuredPlan || {};
  const prof = data.farmerProfile || farmerProfile;
  const setT = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.innerText = text;
  };

  setT("advPlanTitle", `${plan.cropName || "Crop"} Allocation & Cultivation Blueprint`);
  setT("advPlanArea", plan.allocatedLandArea || `${prof.landSize} ${prof.landUnit}`);
  setT(
    "advPlanCycleWater",
    plan.totalCycleWaterLiters ? `${Number(plan.totalCycleWaterLiters).toLocaleString()} L (${plan.cycleDays || 95}d)` : "—"
  );
  setT("advPlanDailyWater", plan.dailyWaterLiters ? `${Number(plan.dailyWaterLiters).toLocaleString()} L/day` : "—");
  setT(
    "advPlanReserve",
    `${Math.round(Number(prof.totalWaterLiters || 0)).toLocaleString()} L / ${Math.round(Number(prof.tankSizeLiters || 25000)).toLocaleString()} L`
  );

  const badge = document.getElementById("advPlanSufficiencyBadge");
  const sufBox = document.getElementById("advPlanSufficiencyBox");
  const isSuf = Boolean(plan.reserveSufficient);
  if (badge) {
    badge.innerText = isSuf ? "✓ Tank Reserve Sufficient" : "⚠️ Reserve Deficit Warning";
    badge.className = isSuf ? "text-xs font-extrabold text-emerald-700" : "text-xs font-extrabold text-red-700";
  }
  if (sufBox) {
    sufBox.className = isSuf
      ? "p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-950"
      : "p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-950";
    sufBox.innerText = plan.sufficiencySummary || "Tank reserve evaluation complete.";
  }

  const m = plan.cultivationMethods || {};
  setT("advMethodDrip", m.dripIrrigation || "Inline drip 4 LPH at dawn/dusk.");
  setT("advMethodMulch", m.mulching || "5cm straw or silver-black mulch.");
  setT("advMethodSpacing", m.spacing || "60 cm x 45 cm raised beds.");
  setT("advMethodFertilizer", m.fertilizerSchedule || "Basal FYM + weekly drip fertigation.");

  const warnBox = document.getElementById("advElNinoWarningBox");
  if (warnBox) {
    warnBox.innerText = `🌦️ El Niño Risk Advisory: ${plan.elNinoWarning || "Monitor Niño 3.4 alerts and keep 40% tank buffer."}`;
  }

  if (data.farmerReport) {
    renderFarmerAgentReport("advisorFarmerReport", data.farmerReport, { reportId: "advisor_farmer_report" });
  }

  const stepsEl = document.getElementById("advisorAgentSteps");
  if (stepsEl && Array.isArray(data.toolTrace)) {
    const noticeHtml = data.fallbackUsed ? buildHybridPolicyBannerHtml() : "";
    stepsEl.innerHTML =
      noticeHtml +
      data.toolTrace
        .map(
          (t) => `
      <div class="p-2.5 rounded-xl bg-white/10 border border-white/15">
        <div class="flex justify-between">
          <strong class="text-cyan-200">Step ${t.step}: <code>${escapeHtmlClient(t.toolName)}</code></strong>
          <span class="text-white/60">${t.durationMs || 0} ms</span>
        </div>
        <p class="text-[11px] text-white/90 mt-1">${escapeHtmlClient(
          t.toolName === "getFarmerFirebaseProfile"
            ? `Firebase Profile: ${t.result?.landSize} ${t.result?.landUnit}, ${Number(t.result?.totalWaterLiters || 0).toLocaleString()} L / ${Number(t.result?.tankSizeLiters || 0).toLocaleString()} L tank`
            : t.result?.sufficiencySummary || "Allocation saved"
        )}</p>
      </div>
    `
        )
        .join("");
  }

  const srcEl = document.getElementById("advisorAgentSources");
  if (srcEl && Array.isArray(data.weatherSources)) {
    srcEl.innerHTML = data.weatherSources
      .map(
        (s) =>
          `<a href="${escapeHtmlClient(s.uri)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[10px] font-semibold text-white">🔗 ${escapeHtmlClient(s.title)}</a>`
      )
      .join("");
  }
}

async function sendAdvisorPageChat(event) {
  if (event) event.preventDefault();
  const input = document.getElementById("advisorChatInput");
  const btn = document.getElementById("btnAdvisorSend");
  const badge = document.getElementById("advisorAgentBadge");
  const box = document.getElementById("advisorChatMessages");
  if (!input || !box) return;

  const message = input.value.trim();
  if (!message) return;
  input.value = "";

  const userDiv = document.createElement("div");
  userDiv.className = "p-3 rounded-2xl bg-[#0284c7] text-white ml-8 whitespace-pre-wrap";
  userDiv.textContent = message;
  box.appendChild(userDiv);
  box.scrollTop = box.scrollHeight;

  if (btn) btn.disabled = true;
  applyHybridStatusBadge(badge, "Running Firebase + Gemini Agent...", false, "text-[11px] font-extrabold text-cyan-100");

  try {
    const { res, data } = await fetchJsonWithRetry("/api/agents/farmer-advisor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        history: chatHistory,
        message,
        farmerProfile,
        telemetry: currentData,
        lang: currentLang,
      }),
    });
    if (!res.ok || !data.success) throw new Error(data.error || `HTTP ${res.status}`);

    chatHistory.push({ role: "user", text: message });
    chatHistory.push({ role: "model", text: data.reply });

    const aiDiv = document.createElement("div");
    aiDiv.className = "p-3 rounded-2xl bg-white border border-slate-200 text-slate-800 mr-8 whitespace-pre-wrap";

    if (data.fallbackUsed) {
      const fbPill = document.createElement("div");
      fbPill.className = "mb-2";
      fbPill.innerHTML = `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-100 border border-cyan-300 text-[10px] font-extrabold text-emerald-800">Hybrid Policy Engine Active ✓</span>`;
      aiDiv.appendChild(fbPill);
    }

    const replyBody = document.createElement("div");
    replyBody.textContent = data.reply;
    aiDiv.appendChild(replyBody);

    if (data.farmerReport?.tamil?.situation) {
      const taBody = document.createElement("div");
      taBody.className = "mt-2.5 pt-2.5 border-t border-slate-200 font-['Mukta_Malar'] text-sky-950 font-semibold";
      taBody.textContent = `🔊 தமிழ்: ${data.farmerReport.tamil.situation}`;
      aiDiv.appendChild(taBody);
    }

    if (Array.isArray(data.weatherSources) && data.weatherSources.length) {
      const srcRow = document.createElement("div");
      srcRow.className = "mt-2 pt-2 border-t border-slate-200 flex flex-wrap gap-1.5";
      data.weatherSources.forEach((s) => {
        const a = document.createElement("a");
        a.href = s.uri;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "text-[10px] font-bold text-[#0284c7] underline";
        a.textContent = s.title;
        srcRow.appendChild(a);
      });
      aiDiv.appendChild(srcRow);
    }

    box.appendChild(aiDiv);
    box.scrollTop = box.scrollHeight;

    renderAdvisorPlanCard(data);
    applyHybridStatusBadge(
      badge,
      `Completed ${data.toolTrace?.length || 0} tool calls ✓`,
      Boolean(data.fallbackUsed),
      "text-[11px] font-extrabold text-cyan-100"
    );
  } catch (err) {
    const errDiv = document.createElement("div");
    errDiv.className = "p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 mr-8";
    errDiv.textContent = `Advisor Agent Notice: ${err.message}`;
    box.appendChild(errDiv);
    if (badge) badge.innerText = "Configuration Notice";
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Analytics Charts (Daily / Weekly / Monthly Water Used vs Saved vs Rain)
// ---------------------------------------------------------------------------
function initChart() {
  const canvas = document.getElementById("telemetryChart");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  telemetryChart = new Chart(ctx, {
    type: "line",
    data: {
      labels: ["10:00", "10:05", "10:10", "10:15", "10:20", "10:25"],
      datasets: [
        {
          label: "Primary Reservoir / Borewell Level",
          data: [68, 67, 66, 65, 65, 65],
          borderColor: "#0284c7",
          backgroundColor: "rgba(2, 132, 199, 0.08)",
          fill: true,
          tension: 0.4,
        },
        {
          label: "Soil Moisture (%) / Pipe Pressure (bar)",
          data: [50, 48, 47, 46, 45, 45],
          borderColor: "#10b981",
          tension: 0.4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "top" } },
    },
  });
}

function initAnalyticsComparisonChart() {
  const canvas = document.getElementById("analyticsComparisonChart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");

  analyticsComparisonChart = new Chart(ctx, {
    type: "bar",
    data: getAnalyticsDataset("daily"),
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "top" } },
      scales: { y: { beginAtZero: true } },
    },
  });
}

function getAnalyticsDataset(period) {
  if (period === "weekly") {
    return {
      labels: ["Week 1", "Week 2", "Week 3", "Week 4"],
      datasets: [
        { label: "Water Used (L)", data: [10400, 9800, 9200, 8900], backgroundColor: "#0284c7" },
        { label: "Water Saved (L)", data: [2400, 3200, 3800, 4100], backgroundColor: "#10b981" },
        { label: "Rainfall Capture (L)", data: [1800, 2150, 950, 3400], backgroundColor: "#f59e0b" },
      ],
    };
  }
  if (period === "monthly") {
    return {
      labels: ["Jul", "Aug", "Sep", "Oct", "Nov"],
      datasets: [
        { label: "Water Used (L)", data: [44000, 41200, 39400, 36800, 35200], backgroundColor: "#0284c7" },
        { label: "Water Saved (L)", data: [9500, 11800, 13400, 15200, 16900], backgroundColor: "#10b981" },
        { label: "Rainfall Capture (L)", data: [6400, 8200, 12500, 18400, 9200], backgroundColor: "#f59e0b" },
      ],
    };
  }
  return {
    labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    datasets: [
      { label: "Water Used (L)", data: [1650, 1520, 1480, 1450, 1390, 1320, waterAccountability.todayUsed], backgroundColor: "#0284c7" },
      { label: "Water Saved (L)", data: [380, 420, 460, 490, 510, 540, 620], backgroundColor: "#10b981" },
      { label: "Rainfall Capture (L)", data: [0, 320, 850, 0, 120, 480, currentData.rain * 40], backgroundColor: "#f59e0b" },
    ],
  };
}

function switchAnalyticsPeriod(period) {
  currentAnalyticsPeriod = period;
  ["daily", "weekly", "monthly"].forEach((p) => {
    const btn = document.getElementById(`tabAnalytics${p.charAt(0).toUpperCase() + p.slice(1)}`);
    if (btn) {
      btn.className =
        p === period
          ? "px-3 py-1.5 rounded-lg text-xs font-extrabold bg-white text-[#0284c7] shadow-sm"
          : "px-3 py-1.5 rounded-lg text-xs font-extrabold text-slate-600";
    }
  });
  if (analyticsComparisonChart) {
    analyticsComparisonChart.data = getAnalyticsDataset(period);
    analyticsComparisonChart.update();
  }
}

// ---------------------------------------------------------------------------
// Unified Alerts Feed + Telegram Dispatch
// ---------------------------------------------------------------------------
function pushAlert({ category, severity, title, detail }) {
  alertsFeed.unshift({
    id: Date.now(),
    category,
    severity,
    title,
    detail,
    time: "Just now",
  });
  if (alertsFeed.length > 25) alertsFeed.pop();
  renderAlertsFeed();
}

function filterAlerts(category) {
  currentAlertFilter = category;
  document.querySelectorAll(".alert-filter-btn").forEach((btn) => {
    const active = btn.getAttribute("data-alert-filter") === category;
    btn.className = active
      ? "alert-filter-btn px-3 py-1.5 rounded-lg text-xs font-extrabold bg-white text-slate-900 shadow-sm"
      : "alert-filter-btn px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600";
  });
  renderAlertsFeed();
}

function renderAlertsFeed() {
  const countEl = document.getElementById("navAlertCount");
  if (countEl) countEl.innerText = String(alertsFeed.length);

  const listEl = document.getElementById("alertsFeedList");
  if (!listEl) return;

  const filtered =
    currentAlertFilter === "all" ? alertsFeed : alertsFeed.filter((a) => a.category === currentAlertFilter);

  if (!filtered.length) {
    listEl.innerHTML = `<div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-500">No alerts in this category.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((a) => {
      const tone =
        a.severity === "CRITICAL"
          ? "bg-red-50 border-red-200 text-red-950"
          : a.severity === "WARNING"
          ? "bg-amber-50 border-amber-200 text-amber-950"
          : "bg-sky-50 border-sky-200 text-sky-950";
      return `
      <div class="p-4 rounded-2xl border ${tone} flex flex-wrap justify-between items-start gap-2">
        <div class="space-y-1">
          <div class="flex items-center gap-2 text-[11px] font-extrabold uppercase">
            <span>${escapeHtmlClient(a.severity)}</span>
            <span>·</span>
            <span>${escapeHtmlClient(a.category)}</span>
            <span>·</span>
            <span class="opacity-70">${escapeHtmlClient(a.time)}</span>
          </div>
          <p class="text-sm font-extrabold">${escapeHtmlClient(a.title)}</p>
          <p class="text-xs opacity-90">${escapeHtmlClient(a.detail)}</p>
        </div>
      </div>
    `;
    })
    .join("");
}

async function sendActiveAlertToTelegram() {
  const btn = document.getElementById("btnDispatchTelegram");
  const note = document.getElementById("alertsTelegramNote");
  const latest = alertsFeed[0] || {
    title: "AQUA-NEXUS Status Update",
    detail: `Stress ${currentData.stressScore}/100, Salinity ${currentData.salinity} dS/m`,
    severity: "INFO",
  };
  if (btn) btn.disabled = true;

  try {
    const { data } = await fetchJsonWithRetry("/api/alerts/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        englishMessage: `${latest.title}: ${latest.detail}`,
        tamilMessage: `அக்வா நெக்சஸ் எச்சரிக்கை: ${latest.title}. உப்புத்தன்மை ${currentData.salinity} dS/m.`,
        severity: latest.severity || "ALERT",
        summary: `Farmer: ${farmerProfile.name} | Tank: ${currentData.tankLevel}%`,
      }),
    });
    if (note) {
      note.classList.remove("hidden");
      note.innerText = data.telegramSent
        ? `✓ Sent bilingual alert with inline buttons to Telegram (message #${data.telegramMessageId}).`
        : `ℹ️ ${data.telegramNote || "Telegram secrets not configured."}`;
    }
  } catch (err) {
    if (note) {
      note.classList.remove("hidden");
      note.innerText = `Telegram error: ${err.message}`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Autonomous Gemini AI Agent (3 Tools + Search Grounding) & Tamil TTS
// ---------------------------------------------------------------------------
function escapeHtmlClient(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function speakWithWebSpeechTamil(tamilMessage) {
  if (!("speechSynthesis" in window) || !tamilMessage) return false;
  try {
    stopTamilReportSpeech();
    const voice = refreshTamilVoiceSelection();
    const uttTA = new SpeechSynthesisUtterance(tamilMessage);
    uttTA.lang = voice?.lang || "ta-IN";
    if (voice) uttTA.voice = voice;
    uttTA.rate = 0.96;
    window.speechSynthesis.speak(uttTA);
    return true;
  } catch (err) {
    console.warn("Web Speech fallback error:", err);
    return false;
  }
}

async function speakTamilWarning(tamilMessage) {
  if (!tamilMessage) return;
  lastAgentTamilVoiceLine = tamilMessage;
  const replayBtn = document.getElementById("btnReplayTamil");
  if (replayBtn) replayBtn.classList.remove("hidden");

  const now = Date.now();
  if (now - lastVoiceAlertTime < 3000) return;
  lastVoiceAlertTime = now;

  // Use browser Web Speech API (ta-IN) first to avoid Gemini TTS quota consumption
  const usedWebSpeech = speakWithWebSpeechTamil(tamilMessage);
  if (usedWebSpeech) return;

  try {
    if (currentTamilAudio) {
      currentTamilAudio.pause();
      currentTamilAudio = null;
    }
    const { res, data } = await fetchJsonWithRetry("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: tamilMessage }),
    });
    if (res.ok && data.audioBase64) {
      currentTamilAudio = new Audio(`data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`);
      await currentTamilAudio.play();
    }
  } catch (e) {
    console.warn("TTS fallback error:", e);
  }
}

function replayTamilWarning() {
  lastVoiceAlertTime = 0;
  if (aquaReportSpeechTexts["crop_engine_report"]) {
    playTamilReportSpeech("crop_engine_report");
    return;
  }
  const msg =
    lastAgentTamilVoiceLine ||
    "அக்வா நெக்சஸ் எச்சரிக்கை. உப்புத்தன்மை வரம்பை மீறியதால் கரும்பு பாசனம் பூட்டப்பட்டு நெல் பயிருக்கு நீர் மாற்றப்பட்டுள்ளது.";
  speakTamilWarning(msg);
}

async function runAutonomousAgent(triggerSource = "manual") {
  if (isAgentRunning) return;
  isAgentRunning = true;

  const engineSec = document.getElementById("aiCropEngineSection");
  if (engineSec) {
    engineSec.scrollIntoView({ behavior: "smooth" });
  }

  const statusEl = document.getElementById("agentRunStatus");
  const traceEl = document.getElementById("agentToolTrace");
  const reportEl = document.getElementById("cropEngineFarmerReport");
  const btnRun = document.getElementById("btnRunAgent");
  const fbBadge = document.getElementById("agentFirebaseSyncBadge");

  applyHybridStatusBadge(statusEl, "Running Irrigation & Salinity Audit...", false, "text-[11px] font-bold text-cyan-100");
  if (btnRun) {
    btnRun.disabled = true;
    btnRun.innerText = "⏳ Running Audit...";
  }
  if (reportEl) {
    reportEl.innerHTML = `<div class="rounded-2xl bg-white/95 text-slate-900 border border-white p-5 text-sm font-bold">⚡ Checking water salinity, crop hydration, and tank safety reserve... / நீரின் உப்புத்தன்மை மற்றும் பயிர் தேவைகளைச் சரிபார்க்கிறது...</div>`;
  }
  if (traceEl) {
    traceEl.innerHTML = `
      <div class="p-3 rounded-xl bg-white/10 border border-white/20 text-cyan-100 flex items-center gap-2">
        <span>Executing <code>gemini-3.8-flash</code> agent audit (<code>enforceSalinityAndQuotaLock</code> → <code>checkLiveElNinoForecast</code> → <code>sendTelegramAndVoiceAlert</code>)...</span>
      </div>
    `;
  }

  try {
    const { res: response, data } = await fetchJsonWithRetry("/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        telemetry: currentData,
        crops: cropsData,
        subRole: currentSubRole,
        scenario: currentScenario,
        lang: currentLang,
        triggerSource,
      }),
    });

    if (!response.ok || !data.success) {
      const msg = data.error || `Agent request failed (HTTP ${response.status})`;
      console.warn("Autonomous Agent Notice:", msg);
      renderFarmerReportError("cropEngineFarmerReport", "Unable to Run Irrigation Audit", msg);
      if (statusEl) statusEl.innerText = data.code === "MISSING_GEMINI_API_KEY" ? "API Key Required" : "Error";
      if (traceEl) {
        traceEl.innerHTML = `
          <div class="p-3 rounded-xl bg-amber-500/25 border border-amber-300/40 text-amber-100">
            <strong>Notice:</strong> ${escapeHtmlClient(msg)}
          </div>
        `;
      }
      return;
    }

    lastAgentDecision = data;

    if (Array.isArray(data.updatedCrops) && data.updatedCrops.length) {
      cropsData = data.updatedCrops;
      renderCropRequirementCards();
    }
    if (data.valveResult?.valveStates) {
      valveStates = { ...valveStates, ...data.valveResult.valveStates };
      renderIrrigationControls();
    }

    if (fbBadge && data.valveResult) {
      fbBadge.innerText = data.valveResult.firebaseSynced
        ? "RTDB Valves Synced ✓"
        : `RTDB HTTP ${data.valveResult.firebaseStatus || "Pending"}`;
    }

    if (data.farmerReport) {
      renderFarmerAgentReport("cropEngineFarmerReport", data.farmerReport, { reportId: "crop_engine_report" });
    }
    if (data.decision?.tamilVoiceLine) {
      lastAgentTamilVoiceLine = data.decision.tamilVoiceLine;
      const replayBtn = document.getElementById("btnReplayTamil");
      if (replayBtn) replayBtn.classList.remove("hidden");
    }

    renderAgentTrace(data);
    applyAgentDecisionToCard(data);

    applyHybridStatusBadge(
      statusEl,
      `Completed ${data.toolTrace?.length || 0} checks ✓`,
      Boolean(data.fallbackUsed),
      "text-[11px] font-bold text-cyan-100"
    );
  } catch (err) {
    console.warn("Autonomous Agent Error:", err);
    renderFarmerReportError("cropEngineFarmerReport", "Unable to Run Irrigation Audit", err.message);
    if (statusEl) statusEl.innerText = "Error";
    if (traceEl) {
      traceEl.innerHTML = `
        <div class="p-3 rounded-xl bg-red-500/25 border border-red-300/40 text-red-100">
          <strong>Agent Error:</strong> ${escapeHtmlClient(err.message)}
        </div>
      `;
    }
  } finally {
    isAgentRunning = false;
    if (btnRun) {
      btnRun.disabled = false;
      btnRun.innerText = "⚡ Run Agent Audit";
    }
  }
}

function renderAgentTrace(data) {
  const traceEl = document.getElementById("agentToolTrace");
  const bilingualWrap = document.getElementById("agentBilingualTrace");
  const reasonEnEl = document.getElementById("agentReasonEn");
  const reasonTaEl = document.getElementById("agentReasonTa");
  const sourcesWrap = document.getElementById("agentSourcesWrap");
  const sourcesEl = document.getElementById("agentWeatherSources");

  if (traceEl && Array.isArray(data.toolTrace)) {
    const noticeHtml = data.fallbackUsed ? buildHybridPolicyBannerHtml() : "";
    traceEl.innerHTML =
      noticeHtml +
      (data.toolTrace.length
        ? data.toolTrace
            .map((t) => {
              let highlight = "";
              if (t.toolName === "checkLiveElNinoForecast") {
                const summary = t.result?.forecastSummary || "";
                highlight = `<p class="text-[11px] text-cyan-100/90 mt-1">${escapeHtmlClient(summary.slice(0, 260))}${
                  summary.length > 260 ? "..." : ""
                }</p>`;
              } else if (t.toolName === "enforceSalinityAndQuotaLock") {
                const lock = t.result?.salinityLockoutActive ? "LOCKOUT ACTIVE (>1.50 dS/m)" : "SAFE (<=1.50 dS/m)";
                highlight = `<p class="text-[11px] text-amber-200 font-bold mt-1">Salinity Gate: ${escapeHtmlClient(
                  lock
                )} | ${escapeHtmlClient(t.result?.firebaseNote || "")}</p>`;
              } else if (t.toolName === "sendTelegramAndVoiceAlert") {
                const tgStatus = t.result?.telegramSent
                  ? `Telegram Sent ✓ (msg #${t.result.telegramMessageId})`
                  : t.result?.telegramNote || "Prepared locally";
                highlight = `<p class="text-[11px] text-emerald-200 font-bold mt-1">${escapeHtmlClient(
                  tgStatus
                )} · Inline Buttons: [Approve Rationing] [Request Override]</p>`;
              }

              return `
            <div class="p-3 rounded-xl bg-white/10 border border-white/15">
              <div class="flex justify-between items-center gap-2">
                <span class="font-extrabold text-cyan-200">Step ${t.step}: <code>${escapeHtmlClient(t.toolName)}</code></span>
                <span class="text-[10px] text-white/70">${t.durationMs || 0} ms</span>
              </div>
              ${highlight}
            </div>
          `;
            })
            .join("")
        : `<div class="p-3 rounded-xl bg-white/10 text-cyan-100">Agent completed direct synthesis.</div>`);
  }

  if (bilingualWrap && data.decision) {
    bilingualWrap.classList.remove("hidden");
    if (reasonEnEl) reasonEnEl.innerText = data.decision.reasoningEn || "";
    if (reasonTaEl) reasonTaEl.innerText = data.decision.reasoningTa || "";
  }

  if (sourcesWrap && sourcesEl) {
    const sources = data.weatherSources || [];
    if (sources.length) {
      sourcesWrap.classList.remove("hidden");
      sourcesEl.innerHTML = sources
        .map(
          (s) => `
          <a href="${escapeHtmlClient(s.uri)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-[11px] font-semibold text-white">
            🔗 ${escapeHtmlClient(s.title)}
          </a>
        `
        )
        .join("");
    } else {
      sourcesWrap.classList.add("hidden");
      sourcesEl.innerHTML = "";
    }
  }
}

function applyAgentDecisionToCard(data) {
  if (!data || !data.decision) return;
  const title = document.getElementById("decisionStatusTitle");
  const reason = document.getElementById("decisionReason");
  const list = document.getElementById("recommendationList");
  const d = data.decision;

  if (title) title.innerText = currentLang === "ta" ? d.statusTitleTa || d.statusTitleEn : d.statusTitleEn;
  if (reason) reason.innerText = currentLang === "ta" ? d.reasoningTa || d.reasoningEn : d.reasoningEn;
  if (list) {
    const actions = currentLang === "ta" ? d.actionsTa || d.actionsEn || [] : d.actionsEn || [];
    if (actions.length) {
      list.innerHTML = actions.map((a) => `<li class="flex items-center gap-2">⚡ ${escapeHtmlClient(a)}</li>`).join("");
    }
  }
}

// ---------------------------------------------------------------------------
// Stress Mode Simulator (Normal / El Niño Drought Mode)
// ---------------------------------------------------------------------------
function setScenario(type) {
  currentScenario = type;
  const btnNormal = document.getElementById("btnNormal");
  const btnElNino = document.getElementById("btnElNino");

  if (type === "elnino") {
    if (btnElNino)
      btnElNino.className =
        "w-full py-3.5 px-5 rounded-xl font-bold text-sm bg-red-500 text-white shadow-md transition-all flex justify-between items-center";
    if (btnNormal)
      btnNormal.className =
        "w-full py-3.5 px-5 rounded-xl font-bold text-sm bg-slate-200 text-slate-700 hover:bg-emerald-500 hover:text-white transition-all flex justify-between items-center";

    currentData = {
      stressScore: 84,
      daysRemaining: 1.8,
      tankLevel: 32,
      borewellLevel: 28,
      temp: 38.5,
      humidity: 24,
      soilMoisture: 21,
      pipelinePressure: 0.8,
      tds: 1380,
      salinity: 2.15,
      rain: 0,
      leakStatus: "HIGH FLOW LOSS",
      usage: 420,
    };

    cropsData[0].targetRequiredLiters = 1200;
    cropsData[0].deliveredLiters = 500;
    cropsData[1].targetRequiredLiters = 950;
    cropsData[1].deliveredLiters = 400;
    cropsData[2].targetRequiredLiters = 600;
    cropsData[2].deliveredLiters = 100;

    pushAlert({
      category: "drought",
      severity: "CRITICAL",
      title: "EL NIÑO DROUGHT MODE Triggered",
      detail: "Stress 84/100, Salinity 2.15 dS/m (> 1.50 dS/m). Shifting Sugarcane quota to Paddy Rice.",
    });
  } else {
    if (btnNormal)
      btnNormal.className =
        "w-full py-3.5 px-5 rounded-xl font-bold text-sm bg-emerald-500 text-white shadow-md transition-all flex justify-between items-center";
    if (btnElNino)
      btnElNino.className =
        "w-full py-3.5 px-5 rounded-xl font-bold text-sm bg-slate-200 text-slate-700 hover:bg-red-500 hover:text-white transition-all flex justify-between items-center";

    currentData = {
      stressScore: 28,
      daysRemaining: 8.5,
      tankLevel: 78,
      borewellLevel: 65,
      temp: 29.2,
      humidity: 62,
      soilMoisture: 45,
      pipelinePressure: 2.4,
      tds: 320,
      salinity: 0.5,
      rain: 0,
      leakStatus: "NO LEAK",
      usage: 180,
    };

    cropsData[0].targetRequiredLiters = 1200;
    cropsData[0].deliveredLiters = 850;
    cropsData[1].targetRequiredLiters = 950;
    cropsData[1].deliveredLiters = 950;
    cropsData[2].targetRequiredLiters = 600;
    cropsData[2].deliveredLiters = 220;
    valveStates = {
      mainIntakeValve: "OPEN_NOMINAL",
      sugarcaneValve: "OPEN_NOMINAL",
      paddyValve: "OPEN_NOMINAL",
      wheatValve: "OPEN_NOMINAL",
    };
    lastAgentDecision = null;
  }

  renderAllPages();

  if (type === "elnino") {
    runAutonomousAgent("elnino_button");
  }
}

// ---------------------------------------------------------------------------
// Core UI Renderers (Across All 9 Pages)
// ---------------------------------------------------------------------------
function renderCropRequirementCards() {
  const container = document.getElementById("cropCardsGrid");
  const panel = document.getElementById("cropRequirementPanel");
  if (!container) return;

  const t = i18n[currentLang];

  if (currentSubRole !== "agriculture") {
    if (panel) panel.classList.add("hidden");
    return;
  } else {
    if (panel) panel.classList.remove("hidden");
  }

  let html = "";
  cropsData.forEach((crop) => {
    const required = crop.targetRequiredLiters;
    const delivered = crop.deliveredLiters;
    const waterNeeded = Math.max(0, required - delivered);
    const progressPercent = Math.min(100, Math.round((delivered / required) * 100));
    const cropName = currentLang === "ta" ? crop.nameTa : crop.nameEn;

    const statusBadge =
      waterNeeded > 0
        ? `<span class="text-[11px] font-extrabold text-amber-700">${t.irrigationNeeded}</span>`
        : `<span class="text-[11px] font-extrabold text-emerald-700">${t.fullyHydrated}</span>`;

    const summaryMessage =
      waterNeeded > 0
        ? currentLang === "ta"
          ? `இந்த பயிர்க்கு தற்போது <strong>${delivered} லிட்டர்</strong> வழங்கப்பட்டுள்ளது, மேலும் <strong>${waterNeeded} லிட்டர்</strong> தேவைப்படுகிறது.`
          : `This crop currently has <strong>${delivered} L</strong> delivered and needs <strong>${waterNeeded} L</strong> more water.`
        : currentLang === "ta"
        ? `இந்த பயிர் அதன் இலக்கான <strong>${required} லிட்டர்</strong> நீரை அடைந்துவிட்டது.`
        : `This crop has reached its target of <strong>${required} L</strong>.`;

    html += `
      <div class="bg-slate-50 rounded-2xl p-5 border border-slate-200 space-y-3.5 tabular-nums">
        <div class="flex justify-between items-center gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xl">${crop.icon}</span>
            <h4 class="font-extrabold text-slate-800 text-sm">${cropName}</h4>
          </div>
          ${statusBadge}
        </div>

        <div class="space-y-1.5 text-xs font-semibold text-slate-600">
          <div class="flex justify-between border-b border-slate-200/70 pb-1">
            <span>${t.waterReqPlant}</span>
            <span class="font-bold text-slate-800">${required} ${t.litersDay}</span>
          </div>
          <div class="flex justify-between border-b border-slate-200/70 pb-1">
            <span>${t.waterDelivered}</span>
            <span class="font-bold text-sky-600">${delivered} ${t.liters}</span>
          </div>
          <div class="flex justify-between border-b border-slate-200/70 pb-1">
            <span>${t.waterNeeded}</span>
            <span class="font-extrabold ${waterNeeded > 0 ? "text-amber-600" : "text-emerald-600"}">${waterNeeded} ${t.liters}</span>
          </div>
        </div>

        <div>
          <div class="flex justify-between text-[11px] font-bold text-slate-500 mb-1">
            <span>${t.hydrationProg}</span>
            <span>${progressPercent}%</span>
          </div>
          <div class="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
            <div class="${waterNeeded > 0 ? "bg-amber-500" : "bg-emerald-500"} h-2 rounded-full transition-all duration-500" style="width: ${progressPercent}%"></div>
          </div>
        </div>

        <div class="p-2.5 bg-white rounded-xl text-xs text-slate-600 font-medium border border-slate-200">
          💡 ${summaryMessage}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
}

function renderUI() {
  const d = currentData;
  const isAgri = currentSubRole === "agriculture";
  const t = i18n[currentLang];

  recalculateSurvivalCountdown();

  document.getElementById("waterStressScore").innerHTML = `${d.stressScore}<span class="text-lg text-slate-400">/100</span>`;
  document.getElementById("daysRemaining").innerHTML = `${d.daysRemaining} <span class="text-lg text-slate-500 font-semibold">${
    currentLang === "ta" ? "நாட்கள்" : "Days"
  }</span>`;
  document.getElementById("tankLevel").innerText = `${d.tankLevel}%`;
  document.getElementById("tempVal").innerText = `${d.temp} °C`;
  document.getElementById("humidityVal").innerText = `${d.humidity} %`;

  document.getElementById("stressBar").style.width = `${d.stressScore}%`;
  document.getElementById("tankBar").style.width = `${d.tankLevel}%`;

  const homeRain = document.getElementById("homeRainMetric");
  const homeSal = document.getElementById("homeSalinityGate");
  if (homeRain) homeRain.innerText = `${d.rain} mm/hr`;
  if (homeSal) {
    homeSal.innerText = d.salinity > 1.5 ? `${Number(d.salinity).toFixed(2)} dS/m LOCKED` : `${Number(d.salinity).toFixed(2)} dS/m SAFE`;
    homeSal.className = d.salinity > 1.5 ? "font-extrabold text-red-300 tabular-nums" : "font-extrabold text-emerald-300 tabular-nums";
  }

  document.getElementById("salinityVal").innerText = `${d.salinity} dS/m`;
  const salinityBadge = document.getElementById("salinityBadge");
  if (d.salinity > 1.5) {
    salinityBadge.innerText = t.highSalinity;
    salinityBadge.className = "text-[10px] font-extrabold text-red-600 block mt-0.5";
  } else {
    salinityBadge.innerText = t.safeFresh;
    salinityBadge.className = "text-[10px] font-extrabold text-emerald-600 block mt-0.5";
  }

  if (isAgri) {
    document.getElementById("appModeBadge").innerText = t.modeAgri;
    document.getElementById("telemetryTitle").innerText = t.liveAgriTel;
    document.getElementById("reservesLabel").innerText = t.farmReserves;
    document.getElementById("reservesSubtext").innerText = t.farmReservesSub;
    document.getElementById("storageLabel").innerText = t.storageSump;
    document.getElementById("borewellLabel").innerText = t.borewellLevel;
    document.getElementById("borewellLevel").innerHTML = `${d.borewellLevel} <span class="text-lg text-slate-500 font-semibold">cm</span>`;
    document.getElementById("groundwaterTrend").innerText = d.stressScore > 70 ? t.depletionWarn : t.safeAquifer;

    document.getElementById("metric2Label").innerText = t.soilMoisture;
    document.getElementById("metric2Val").innerText = `${d.soilMoisture} %`;
    document.getElementById("tdsLabel").innerText = t.waterTds;
    document.getElementById("tdsVal").innerText = `${d.tds} PPM`;
    document.getElementById("metric4Label").innerText = t.rainfall;
    document.getElementById("metric4Val").innerText = `${d.rain} mm/hr`;
    document.getElementById("usageLabel").innerText = t.waterFlow;
    document.getElementById("usageVal").innerText = `${d.usage} L/hr`;
    document.getElementById("decisionContextLabel").innerText = t.aiAgriEngine;
    document.getElementById("graphTitle").innerText = t.graphTitleAgri;
  } else {
    document.getElementById("appModeBadge").innerText = t.modeHouse;
    document.getElementById("telemetryTitle").innerText = t.liveHouseTel;
    document.getElementById("reservesLabel").innerText = t.houseAutonomy;
    document.getElementById("reservesSubtext").innerText = t.houseAutonomySub;
    document.getElementById("storageLabel").innerText = t.ohtLevel;
    document.getElementById("borewellLabel").innerText = t.supplyPressure;
    document.getElementById("borewellLevel").innerHTML = `${d.pipelinePressure} <span class="text-lg text-slate-500 font-semibold">bar</span>`;
    document.getElementById("groundwaterTrend").innerText = d.pipelinePressure < 1.0 ? t.lowPressWarn : t.optPress;

    document.getElementById("metric2Label").innerText = t.pipePressure;
    document.getElementById("metric2Val").innerText = `${d.pipelinePressure} bar`;
    document.getElementById("tdsLabel").innerText = t.waterTds;
    document.getElementById("tdsVal").innerText = `${d.tds} PPM`;
    document.getElementById("metric4Label").innerText = t.leakStatus;
    document.getElementById("metric4Val").innerText = d.leakStatus;
    document.getElementById("usageLabel").innerText = t.dailyUsage;
    document.getElementById("usageVal").innerText = `${d.usage} L/day`;
    document.getElementById("decisionContextLabel").innerText = t.aiHouseEngine;
    document.getElementById("graphTitle").innerText = t.graphTitleHouse;
  }

  renderCropRequirementCards();

  const diodeLight = document.getElementById("diodeLight");
  const statusBadge = document.getElementById("statusBadge");
  const title = document.getElementById("decisionStatusTitle");
  const reason = document.getElementById("decisionReason");
  const list = document.getElementById("recommendationList");

  if (d.stressScore > 70 || d.salinity > 1.5) {
    diodeLight.className = "w-2 h-2 rounded-full bg-red-500";
    statusBadge.innerText = t.criticalStress;
    if (isAgri) {
      title.innerText = t.critDrought;
      reason.innerText =
        currentLang === "ta"
          ? "அதிக வெப்பநிலை, குறைந்த ஈரப்பதம் மற்றும் அதிக உவர்ப்புத் தன்மை கண்டறியப்பட்டுள்ளது."
          : "High field temperature, low humidity, low soil moisture, and high salinity detected.";
      list.innerHTML =
        currentLang === "ta"
          ? `<li class="flex items-center gap-2">⚠️ அவசியமற்ற பாசனம் தானாகவே பூட்டப்பட்டது.</li><li class="flex items-center gap-2">⚠️ மண்டலம் B சொட்டு நீர் பாசனத்திற்கு மாற்றப்பட்டது.</li>`
          : `<li class="flex items-center gap-2">⚠️ Non-essential irrigation locked out automatically.</li><li class="flex items-center gap-2">⚠️ Zone B switched to micro-drip rationed mode.</li>`;
    } else {
      title.innerText = t.critHouse;
      reason.innerText =
        currentLang === "ta"
          ? "தொட்டி நீர்மட்டம் குறைவாகவும் உவர்ப்புத் தன்மை அதிகமாகவும் உள்ளது."
          : "Overhead tank level low with high salinity and sustained usage.";
      list.innerHTML =
        currentLang === "ta"
          ? `<li class="flex items-center gap-2">⚠️ அவசியமற்ற வீட்டு உபயோக குழாய்கள் பூட்டப்பட்டன.</li>`
          : `<li class="flex items-center gap-2">⚠️ Non-essential domestic outlets locked out.</li>`;
    }
  } else {
    diodeLight.className = "w-2 h-2 rounded-full bg-emerald-500";
    statusBadge.innerText = t.systemNormal;
    if (isAgri) {
      title.innerText = t.optAllocation;
      reason.innerText =
        currentLang === "ta"
          ? "மிதமான வெப்பநிலை மற்றும் பாதுகாப்பான மண் ஈரப்பதம் நிலவுகிறது."
          : "Moderate temperatures, stable humidity, and safe soil moisture levels detected.";
      list.innerHTML =
        currentLang === "ta"
          ? `<li class="flex items-center gap-2">✓ வழக்கமான முறையில் பாசன பம்ப் இயங்குகிறது.</li>`
          : `<li class="flex items-center gap-2">✓ Main irrigation pump operating on standard schedule.</li>`;
    } else {
      title.innerText = t.optHouse;
      reason.innerText =
        currentLang === "ta"
          ? "நீர் தொட்டி போதுமான அளவில் நிரம்பியுள்ளது மற்றும் அழுத்தம் சீராக உள்ளது."
          : "Overhead tank adequately filled and pipe pressure stable.";
      list.innerHTML =
        currentLang === "ta"
          ? `<li class="flex items-center gap-2">✓ தொட்டி தானியங்கி நிரப்புதல் இயல்பாக உள்ளது.</li>`
          : `<li class="flex items-center gap-2">✓ Overhead tank automated auto-fill pump cycle normal.</li>`;
    }
  }

  if (lastAgentDecision) {
    applyAgentDecisionToCard(lastAgentDecision);
  }

  if (telemetryChart) {
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (telemetryChart.data.labels.length > 8) {
      telemetryChart.data.labels.shift();
      telemetryChart.data.datasets[0].data.shift();
      telemetryChart.data.datasets[1].data.shift();
    }
    telemetryChart.data.labels.push(now);
    telemetryChart.data.datasets[0].data.push(isAgri ? d.borewellLevel : d.tankLevel);
    telemetryChart.data.datasets[1].data.push(isAgri ? d.soilMoisture : d.pipelinePressure);
    telemetryChart.update();
  }
}

function renderOfficerTables() {
  const agriUsers = [
    {
      phone: loggedInIdentifier ? `${loggedInIdentifier} (Active Node)` : "+91 95972 68190",
      zone: "Zone 1 - Field A",
      moisture: `${currentData.soilMoisture}%`,
      borewell: `${currentData.borewellLevel} cm`,
      salinity: `${currentData.salinity}`,
      flow: `${currentData.usage} L/hr`,
      stress: currentData.stressScore,
    },
    { phone: "+91 98401 12345", zone: "Zone 2 - Paddy", moisture: "48%", borewell: "68 cm", salinity: "0.52", flow: "210 L/hr", stress: 24 },
    { phone: "+91 97102 88391", zone: "Zone 3 - Sugarcane", moisture: "38%", borewell: "54 cm", salinity: "0.78", flow: "190 L/hr", stress: 42 },
  ];

  let agriTableHtml = "";
  let totalAgriStress = 0;

  agriUsers.forEach((u) => {
    totalAgriStress += u.stress;
    const isDanger = u.stress > 70 || parseFloat(u.salinity) > 1.5;
    const statusBadge = isDanger
      ? `<span class="text-red-700 text-xs font-extrabold">CRITICAL</span>`
      : `<span class="text-emerald-700 text-xs font-extrabold">NORMAL</span>`;

    agriTableHtml += `
      <tr>
        <td class="p-3 font-bold">${escapeHtmlClient(u.phone)}</td>
        <td class="p-3">${escapeHtmlClient(u.zone)}</td>
        <td class="p-3">${escapeHtmlClient(u.moisture)}</td>
        <td class="p-3">${escapeHtmlClient(u.borewell)}</td>
        <td class="p-3 font-semibold">${escapeHtmlClient(u.salinity)}</td>
        <td class="p-3">${escapeHtmlClient(u.flow)}</td>
        <td class="p-3">${statusBadge}</td>
      </tr>
    `;
  });

  const bodyAgri = document.getElementById("agriUsersTableBody");
  if (bodyAgri) bodyAgri.innerHTML = agriTableHtml;

  const elemAgriStress = document.getElementById("agriAvgStress");
  if (elemAgriStress) elemAgriStress.innerText = `${Math.round(totalAgriStress / agriUsers.length)}/100`;

  const cityUsers = [
    {
      phone: loggedInIdentifier ? `${loggedInIdentifier} (Active Node)` : "+91 95972 68190",
      ward: "Ward 4 - Flat 3B",
      tank: `${currentData.tankLevel}%`,
      pressure: `${currentData.pipelinePressure} bar`,
      salinity: `${currentData.salinity}`,
      usage: `${currentData.usage} L/day`,
      stress: currentData.stressScore,
    },
    { phone: "+91 98840 99182", ward: "Ward 4 - Flat 1A", tank: "82%", pressure: "2.6 bar", salinity: "0.42", usage: "160 L/day", stress: 20 },
  ];

  let cityTableHtml = "";
  cityUsers.forEach((u) => {
    const isDanger = u.stress > 70 || parseFloat(u.salinity) > 1.5;
    const statusBadge = isDanger
      ? `<span class="text-red-700 text-xs font-extrabold">CRITICAL</span>`
      : `<span class="text-emerald-700 text-xs font-extrabold">NORMAL</span>`;

    cityTableHtml += `
      <tr>
        <td class="p-3 font-bold">${escapeHtmlClient(u.phone)}</td>
        <td class="p-3">${escapeHtmlClient(u.ward)}</td>
        <td class="p-3">${escapeHtmlClient(u.tank)}</td>
        <td class="p-3">${escapeHtmlClient(u.pressure)}</td>
        <td class="p-3 font-semibold">${escapeHtmlClient(u.salinity)}</td>
        <td class="p-3">${escapeHtmlClient(u.usage)}</td>
        <td class="p-3">${statusBadge}</td>
      </tr>
    `;
  });

  const bodyCity = document.getElementById("cityUsersTableBody");
  if (bodyCity) bodyCity.innerHTML = cityTableHtml;
}

function renderAllPages() {
  renderUI();
  renderOfficerTables();
  updateClimateTierCards();
  renderSoilHealth();
  renderWaterManagement();
  renderIrrigationControls();
  runCropCalculator();
  renderAlertsFeed();
  if (analyticsComparisonChart) {
    analyticsComparisonChart.data = getAnalyticsDataset(currentAnalyticsPeriod);
    analyticsComparisonChart.update();
  }
}

// ---------------------------------------------------------------------------
// Floating Gemini AI Advisor Drawer, Multi-Turn Chat & Live Voice (3.8 Live)
// ---------------------------------------------------------------------------
function toggleAssistantDrawer() {
  const drawer = document.getElementById("assistantDrawer");
  if (drawer) {
    drawer.classList.toggle("hidden");
  }
}

function switchAssistantTab(mode) {
  const panelChat = document.getElementById("panelChatMode");
  const panelVoice = document.getElementById("panelVoiceMode");
  const tabChat = document.getElementById("tabChatMode");
  const tabVoice = document.getElementById("tabVoiceMode");

  if (mode === "voice") {
    panelChat.classList.add("hidden");
    panelVoice.classList.remove("hidden");
    tabVoice.className = "w-1/2 py-1.5 rounded-2xl text-xs font-extrabold bg-white text-[#0284c7] shadow-sm";
    tabChat.className = "w-1/2 py-1.5 rounded-2xl text-xs font-extrabold text-slate-600";
  } else {
    panelVoice.classList.add("hidden");
    panelChat.classList.remove("hidden");
    tabChat.className = "w-1/2 py-1.5 rounded-2xl text-xs font-extrabold bg-white text-[#0284c7] shadow-sm";
    tabVoice.className = "w-1/2 py-1.5 rounded-2xl text-xs font-extrabold text-slate-600";
  }
}

function updateChatModelLabel() {
  const fast = document.getElementById("chkFastChat")?.checked;
  const label = document.getElementById("chatModelLabel");
  if (label) {
    label.innerText = fast ? "gemini-2.5-flash-lite" : "gemini-2.5-flash";
  }
}

function appendChatBubble(role, text, sources = [], fallbackUsed = false) {
  const box = document.getElementById("chatMessages");
  if (!box) return;

  const isUser = role === "user";
  const wrapper = document.createElement("div");
  wrapper.className = isUser
    ? "p-2.5 rounded-2xl bg-[#0284c7] text-white ml-6 whitespace-pre-wrap"
    : "p-2.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-800 mr-4 whitespace-pre-wrap";

  if (!isUser && fallbackUsed) {
    const badgeDiv = document.createElement("div");
    badgeDiv.className = "mb-1.5";
    badgeDiv.innerHTML = `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-100 border border-cyan-300 text-[10px] font-extrabold text-emerald-800">Hybrid Policy Engine Active ✓</span>`;
    wrapper.appendChild(badgeDiv);
  }

  const textDiv = document.createElement("div");
  textDiv.textContent = text;
  wrapper.appendChild(textDiv);

  if (!isUser && Array.isArray(sources) && sources.length) {
    const srcDiv = document.createElement("div");
    srcDiv.className = "mt-2 pt-1.5 border-t border-slate-200 flex flex-wrap gap-1";
    sources.forEach((s) => {
      const a = document.createElement("a");
      a.href = s.uri;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "text-[10px] font-bold text-[#0284c7] underline";
      a.textContent = s.title;
      srcDiv.appendChild(a);
    });
    wrapper.appendChild(srcDiv);
  }

  box.appendChild(wrapper);
  box.scrollTop = box.scrollHeight;
}

async function sendChatMessage(event) {
  if (event) event.preventDefault();
  const input = document.getElementById("chatInput");
  const btn = document.getElementById("btnSendChat");
  if (!input) return;

  const message = input.value.trim();
  if (!message) return;

  input.value = "";
  appendChatBubble("user", message);
  if (btn) btn.disabled = true;

  const fastMode = Boolean(document.getElementById("chkFastChat")?.checked);

  try {
    const { res, data } = await fetchJsonWithRetry("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        history: chatHistory,
        message,
        telemetry: currentData,
        crops: cropsData,
        subRole: currentSubRole,
        lang: currentLang,
        fastMode,
      }),
    });
    if (!res.ok || !data.success) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }

    chatHistory.push({ role: "user", text: message });
    chatHistory.push({ role: "model", text: data.reply });
    appendChatBubble("model", data.reply, data.sources || [], Boolean(data.fallbackUsed));
  } catch (err) {
    appendChatBubble("model", `Notice: ${err.message}`);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function pcmFloat32ToBase64(float32Array) {
  const int16 = new Int16Array(float32Array.length);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function playPcm24kChunk(audioCtx, base64Data) {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768.0;
  }

  const buffer = audioCtx.createBuffer(1, float32.length, 24000);
  buffer.getChannelData(0).set(float32);

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);

  const startAt = Math.max(audioCtx.currentTime, liveNextStartTime);
  source.start(startAt);
  liveNextStartTime = startAt + buffer.duration;
  liveActiveSources.push(source);
  source.onended = () => {
    liveActiveSources = liveActiveSources.filter((s) => s !== source);
  };
}

function appendLiveTranscript(speaker, text) {
  const box = document.getElementById("liveTranscriptBox");
  if (!box || !text) return;
  if (box.querySelector(".italic")) {
    box.innerHTML = "";
  }
  const p = document.createElement("p");
  p.className = speaker === "You" ? "text-[#0284c7] font-semibold" : "text-slate-800";
  p.textContent = `${speaker}: ${text}`;
  box.appendChild(p);
  box.scrollTop = box.scrollHeight;
}

async function startLiveVoiceSession() {
  const statusEl = document.getElementById("liveVoiceStatus");
  const btnStart = document.getElementById("btnStartLiveVoice");
  const btnStop = document.getElementById("btnStopLiveVoice");

  if (liveWs) return;
  if (statusEl) statusEl.innerText = "Connecting...";

  try {
    liveInputAudioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    liveOutputAudioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    liveNextStartTime = 0;

    liveMediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });

    const wsProtocol = location.protocol === "https:" ? "wss:" : "ws:";
    liveWs = new WebSocket(`${wsProtocol}//${location.host}/live`);

    liveWs.onopen = () => {
      if (statusEl) {
        statusEl.innerText = "Live 🎙️";
        statusEl.className = "text-[11px] font-bold text-emerald-700";
      }
      if (btnStart) btnStart.classList.add("hidden");
      if (btnStop) btnStop.classList.remove("hidden");

      liveWs.send(JSON.stringify({ context: { telemetry: currentData, crops: cropsData, farmerProfile } }));

      const source = liveInputAudioCtx.createMediaStreamSource(liveMediaStream);
      liveProcessor = liveInputAudioCtx.createScriptProcessor(4096, 1, 1);
      source.connect(liveProcessor);
      liveProcessor.connect(liveInputAudioCtx.destination);

      liveProcessor.onaudioprocess = (e) => {
        if (!liveWs || liveWs.readyState !== WebSocket.OPEN) return;
        const base64 = pcmFloat32ToBase64(e.inputBuffer.getChannelData(0));
        liveWs.send(JSON.stringify({ audio: base64 }));
      };
    };

    liveWs.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.error) {
        appendLiveTranscript("System", msg.error);
        stopLiveVoiceSession();
        return;
      }
      if (msg.audio && liveOutputAudioCtx) {
        playPcm24kChunk(liveOutputAudioCtx, msg.audio);
      }
      if (msg.interrupted) {
        liveActiveSources.forEach((s) => {
          try {
            s.stop();
          } catch {
            // ignore
          }
        });
        liveActiveSources = [];
        liveNextStartTime = 0;
      }
      if (msg.inputTranscript) {
        appendLiveTranscript("You", msg.inputTranscript);
      }
      if (msg.outputTranscript) {
        appendLiveTranscript("AQUA-NEXUS", msg.outputTranscript);
      }
    };

    liveWs.onerror = () => {
      appendLiveTranscript("System", "WebSocket connection error.");
      stopLiveVoiceSession();
    };

    liveWs.onclose = () => {
      stopLiveVoiceSession();
    };
  } catch (err) {
    appendLiveTranscript("System", `Microphone or Live API error: ${err.message}`);
    stopLiveVoiceSession();
  }
}

function stopLiveVoiceSession() {
  const statusEl = document.getElementById("liveVoiceStatus");
  const btnStart = document.getElementById("btnStartLiveVoice");
  const btnStop = document.getElementById("btnStopLiveVoice");

  if (liveProcessor) {
    try {
      liveProcessor.disconnect();
    } catch {
      // ignore
    }
    liveProcessor = null;
  }
  if (liveMediaStream) {
    liveMediaStream.getTracks().forEach((t) => t.stop());
    liveMediaStream = null;
  }
  if (liveInputAudioCtx) {
    liveInputAudioCtx.close().catch(() => {});
    liveInputAudioCtx = null;
  }
  if (liveOutputAudioCtx) {
    liveOutputAudioCtx.close().catch(() => {});
    liveOutputAudioCtx = null;
  }
  if (liveWs) {
    try {
      liveWs.close();
    } catch {
      // ignore
    }
    liveWs = null;
  }
  liveActiveSources = [];
  liveNextStartTime = 0;

  if (statusEl) {
    statusEl.innerText = "Idle";
    statusEl.className = "text-[11px] font-bold text-slate-600";
  }
  if (btnStart) btnStart.classList.remove("hidden");
  if (btnStop) btnStop.classList.add("hidden");
}
