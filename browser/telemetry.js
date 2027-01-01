const API_ENDPOINT = 'https://api.learnalgorithms.dev/events';
const SESSION_KEY = 'learnalgorithms:telemetry-session:v1';

let currentPage = null;
let activeSince = 0;
let accumulatedMs = 0;
let hasFlushedLeave = false;
let maxScrollPct = 0;
let listenersAttached = false;
let lcpMs = null;
let clsScore = 0;
let vitalsFlushed = false;

/** The browsers of the author, where the private panel has been opened: their visits are not counted. */
const AUTHOR_KEY = 'learnalgorithms:author:v1';
export function markAuthor() {
  try { window.localStorage.setItem(AUTHOR_KEY, '1'); } catch { /* storage disabled */ }
}
function isAuthor() {
  try { return window.localStorage.getItem(AUTHOR_KEY) === '1'; } catch { return false; }
}

function isProductionHost() {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'learnalgorithms.dev';
}

function generateUuidV4() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getSessionId() {
  if (typeof window === 'undefined') return '';
  try {
    let id = window.sessionStorage.getItem(SESSION_KEY);
    if (!id) {
      id = generateUuidV4();
      window.sessionStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return generateUuidV4();
  }
}

function normalizePath(pathname) {
  if (!pathname || pathname === '/') return '/';
  if (/^\/visualizer\//.test(pathname)) return '/visualizer'; // all its pages are one: which algorithm, in `visualizer_interact`
  return pathname.replace(/\/+$/, '') || '/';
}

function viewportBucket() {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 640) return 'mobile';
  if (w < 1024) return 'tablet';
  return 'desktop';
}

function updateScrollDepth() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const doc = document.documentElement;
  const scrollTop = window.scrollY || doc.scrollTop || 0;
  const scrollable = doc.scrollHeight - window.innerHeight;
  const pct = scrollable <= 0 ? 100 : Math.min(100, Math.round((scrollTop / scrollable) * 100));
  if (pct > maxScrollPct) {
    maxScrollPct = pct;
  }
}

function sendEvents(events) {
  if (document.documentElement.hasAttribute('data-embed')) return; // in the page of somebody else, without our privacy notice, nothing is recorded
  if (!isProductionHost() || !events.length || isAuthor() || navigator.webdriver) return; // nor from a browser that a program drives
  try {
    fetch(API_ENDPOINT, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({events}),
      keepalive: true,
      mode: 'cors',
    }).catch(() => {});
  } catch {
    // Ignore network/browser errors
  }
}

/** The page "not found" is not a page of the site: the API would refuse its events. */
const notFound = () => Boolean(document.querySelector('[data-not-found]'));

export function trackEvent(eventType, meta = null, pageOverride = null) {
  if (typeof window === 'undefined' || (!pageOverride && notFound())) return;
  const page = normalizePath(pageOverride || window.location.pathname);
  const payload = {
    sessionId: getSessionId(),
    eventType,
    page,
  };
  if (meta && typeof meta === 'object') {
    payload.meta = meta;
  }
  sendEvents([payload]);
}

/** The answers to questions of /practice, of a lesson or of an exam: the type of each question and whether it was right. */
export function trackAnswers(answers, from) {
  if (typeof window === 'undefined' || notFound()) return;
  const page = normalizePath(window.location.pathname); const sessionId = getSessionId();
  for (let i = 0; i < answers.length; i += 20) {
    sendEvents(answers.slice(i, i + 20).map(([question, right]) => ({sessionId, eventType: 'practice_answer', page, meta: {topic: question.topic, type: question.type, right: Boolean(right), from}})));
  }
}

function pauseTimer() {
  if (activeSince) {
    accumulatedMs += Math.max(0, Date.now() - activeSince);
    activeSince = 0;
  }
}

function resumeTimer() {
  if (!activeSince && currentPage && !hasFlushedLeave) {
    activeSince = Date.now();
  }
}

function flushPageLeave() {
  if (!currentPage || hasFlushedLeave) return;
  hasFlushedLeave = true;
  pauseTimer();
  updateScrollDepth();
  sendEvents([
    {
      sessionId: getSessionId(),
      eventType: 'page_leave',
      page: currentPage,
      durationMs: Math.round(accumulatedMs),
      scrollPct: maxScrollPct,
    },
  ]);
}

function observeWebVitals() {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;
  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last && typeof last.startTime === 'number') {
        lcpMs = Math.round(last.startTime);
      }
    });
    lcpObserver.observe({type: 'largest-contentful-paint', buffered: true});
  } catch {
    // Unsupported browser
  }
  try {
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsScore += entry.value;
        }
      }
    });
    clsObserver.observe({type: 'layout-shift', buffered: true});
  } catch {
    // Unsupported browser
  }
}

function flushWebVitals() {
  if (vitalsFlushed || !currentPage || typeof performance === 'undefined') return;
  vitalsFlushed = true;
  let ttfbMs = null;
  let transferBytes = 0;
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav) {
      if (typeof nav.responseStart === 'number') {
        ttfbMs = Math.round(nav.responseStart);
      }
      if (typeof nav.transferSize === 'number' && nav.transferSize >= 0) {
        transferBytes += nav.transferSize;
      }
    }
    const resources = performance.getEntriesByType('resource') || [];
    for (const r of resources) {
      if (typeof r.transferSize === 'number' && r.transferSize > 0) {
        transferBytes += r.transferSize;
      }
    }
  } catch {
    // Ignore
  }
  const meta = {};
  if (ttfbMs !== null) meta.ttfbMs = ttfbMs;
  if (lcpMs !== null) meta.lcpMs = lcpMs;
  meta.cls = Math.round(clsScore * 1000) / 1000;
  // Sustainable Web Design Model (SWDM): ~0.81 kWh/GB * 442 gCO2/kWh ≈ 0.35 mg CO2 per KB
  const transferKB = Math.round((transferBytes / 1024) * 10) / 10;
  meta.transferKB = transferKB;
  meta.co2Mg = Math.round(transferKB * 0.35 * 10) / 10;
  if (Object.keys(meta).length > 0) {
    trackEvent('web_vitals', meta, currentPage);
  }
}

/**
 * The first real gesture (mouse, finger or keyboard) says that there is a person, and not a robot.
 * It is sent once, without saying what was touched.
 */
const GESTURES = ['pointerdown', 'pointermove', 'touchstart', 'wheel', 'keydown', 'click'];
let pointerAt = null;
function onGesture(e) {
  if (!e.isTrusted || !currentPage) return;
  if (e.type === 'pointermove') { // browsers sometimes report a mouse that has not moved
    const here = `${e.screenX},${e.screenY}`;
    if (pointerAt === null) pointerAt = here;
    if (pointerAt === here) return;
  }
  for (const g of GESTURES) window.removeEventListener(g, onGesture, true);
  trackEvent('interaction', null, currentPage);
}

function attachGlobalListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  observeWebVitals();
  for (const g of GESTURES) window.addEventListener(g, onGesture, {passive: true, capture: true});
  window.addEventListener('scroll', updateScrollDepth, {passive: true});
  window.addEventListener('pagehide', () => {
    flushPageLeave();
    flushWebVitals();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      pauseTimer();
      flushWebVitals();
    } else if (document.visibilityState === 'visible') {
      resumeTimer();
    }
  });

  // Track opening of <details> checkpoints / exercise solutions inside lessons
  document.addEventListener(
    'toggle',
    (e) => {
      const el = e.target;
      if (!el || el.tagName !== 'DETAILS' || !el.open) return;
      if (!el.closest('main') || currentPage === '/api-docs') return;
      const summaryEl = el.querySelector('summary');
      const summary = summaryEl ? summaryEl.textContent.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
      if (summary) {
        trackEvent('details_open', {summary});
      }
    },
    true,
  );

  // Track clicks on Java companion code links and formal proof links
  document.addEventListener('click', (e) => {
    const link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!link || !link.closest('main')) return;
    const href = link.getAttribute('href') || '';
    if (href.includes('github.com/vicegd/algorithms-java')) {
      trackEvent('resource_click', {kind: 'java_code', target: href.slice(0, 120)});
    } else if (/\/proofs(#|$)/.test(href)) {
      trackEvent('resource_click', {kind: 'proof', target: href.slice(0, 120)});
    }
  });
}

/** The cookieless visit counter of all the author's websites (stats.garcia.at). It follows the changes of page by itself, and knows the browsers of the author. */
let counting = false;
function loadCounter() {
  if (counting || !isProductionHost() || navigator.webdriver) return;
  if (document.documentElement.hasAttribute('data-embed') || window.location.pathname.startsWith('/admin')) return;
  counting = true;
  const script = document.createElement('script'); script.src = 'https://stats.garcia.at/s.js'; script.async = true;
  document.head.appendChild(script);
}

export function onRouteDidUpdate({location, previousLocation}) {
  if (typeof window === 'undefined') return;
  loadCounter();
  attachGlobalListeners();

  const nextPage = normalizePath(location.pathname);
  if (previousLocation && normalizePath(previousLocation.pathname) === nextPage) {
    return;
  }

  if (previousLocation && currentPage) {
    flushPageLeave();
  }

  if (notFound()) {
    currentPage = null;
    return;
  }
  currentPage = nextPage;
  accumulatedMs = 0;
  hasFlushedLeave = false;
  activeSince = document.visibilityState === 'hidden' ? 0 : Date.now();
  maxScrollPct = 0;
  updateScrollDepth();

  const meta = {viewport: viewportBucket(), signal: 1}; // signal: this page reports the first gesture
  const event = {sessionId: getSessionId(), eventType: 'page_view', page: currentPage, meta};
  // Only the domain of an external referring site, and the primary browser language.
  const lang = (navigator.language || '').split('-')[0].toLowerCase();
  if (/^[a-z]{2,3}$/.test(lang)) event.lang = lang;
  if (previousLocation) {
    meta.from = normalizePath(previousLocation.pathname);
  } else if (document.referrer) {
    try {
      const refHost = new URL(document.referrer).hostname.replace(/^www\./, '');
      if (refHost && refHost !== window.location.hostname) {
        event.referrer = refHost;
      }
    } catch {
      // Ignore invalid referrer
    }
  }

  sendEvents([event]);
}
