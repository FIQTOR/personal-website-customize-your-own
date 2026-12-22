import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import {
  BRAND_NAME,
  OWNER_NAME,
  LEGAL_NAME,
  JOB_TITLE,
  HEADLINE,
  YEARS_OF_EXPERIENCE,
  COMPANY,
  CONTACT_EMAIL,
  WHATSAPP_NUMBER,
  SITE_ORIGIN,
  RESUME,
  SOCIAL_LINKS,
} from '../../src/config/Identity';
import { rawProjects } from '../../src/data/projects';

export interface Env {
  GEMINI_API_KEY?: string;
  AI_MODEL_PRIMARY?: string;
  AI_MODEL_FALLBACK?: string;
  GITHUB_USERNAME?: string;
  GITHUB_TOKEN?: string;
  WAKATIME_APP_SECRET?: string;
  COINGECKO_API_KEY?: string;
  RAPIDAPI_KEY?: string;
}

const app = new Hono<{ Bindings: Env }>().basePath('/api');

// Global security headers for all API responses
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

// Global error handler — avoid leaking internal stack/messages
app.onError((err, c) => {
  console.error('[API Error]', err);
  return c.json({ status: 'error', message: 'Internal server error' }, 500);
});

// Lightweight per-isolate IP rate limiter for AI endpoint (12 req / 60s)
const AI_RATE_LIMIT_WINDOW_MS = 60_000;
const AI_RATE_LIMIT_MAX = 12;
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();

const checkAiRateLimit = (ip: string): boolean => {
  const now = Date.now();
  if (aiRateBuckets.size > 500) {
    for (const [k, v] of aiRateBuckets) {
      if (now > v.resetAt) aiRateBuckets.delete(k);
    }
  }
  const bucket = aiRateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    aiRateBuckets.set(ip, { count: 1, resetAt: now + AI_RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= AI_RATE_LIMIT_MAX) return false;
  bucket.count += 1;
  return true;
};

// Health check
app.get('/health', (c) => c.json({ status: 'ok', timestamp: Date.now() }));

// --- AI Chat ---
const tokenize = (text: string) => text.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fa5]{1,4}/g) || [];

const NAV_VERBS = new Set([
  'show', 'see', 'view', 'open', 'go', 'goto', 'visit', 'browse', 'take',
  'navigate', 'jump', 'bring', 'redirect',
  'lihat', 'tampilkan', 'buka', 'pergi', 'kunjungi', 'arahkan', 'tuju',
  '打开', '查看', '浏览', '转到', '前往', '跳转', '访问', '显示', '去',
]);

const NAV_PHRASES = [
  /\b(?:go|take me|bring me|jump|navigate)\s+to\b/,
  /\b(?:show|take|bring)\s+me\b/,
  /\b(?:bawa|antar)\s+saya\s+ke\b/,
  /\bpergi\s+ke\b/,
  /\bke\s+halaman\b/,
  /\bliat(?:h)?\s+(?:halaman|proyek|projek)\b/,
  /(?:带我去|去|前往|查看|打开|跳转到)(?:页面|项目|证书|关于|主页|联系)/,
];

const REDIRECT_MAP: Record<string, string[]> = {
  '/': ['home', 'homepage', 'beranda', 'landing', '首页', '主页'],
  '/talk': ['contact', 'kontak', 'hubungi', 'talk', '联系', '沟通', '合作'],
  '/#about': ['about', 'tentang', 'profil', '关于', '个人介绍'],
  '/#skills': ['skill', 'skills', 'kemampuan', 'keahlian', '技能', '技术栈'],
  '/career': ['career', 'karir', 'pengalaman', 'experience', '经历', '履历', '职业历程'],
  '/roadmap': ['roadmap', 'belajar', 'learn', '路线图'],
  '/projects': ['project', 'projects', 'projek', 'portfolio', 'portofolio', 'proyek', '项目', '作品集', '案例'],
  '/certification': ['certificates', 'certificate', 'certifications', 'sertifikat', 'certification', '证书', '资质', '认证'],
};

const SOCIAL_MAP: Record<string, string[]> = {
  [SOCIAL_LINKS.tiktok]: ['tiktok'],
  [SOCIAL_LINKS.instagram]: ['instagram', 'insta'],
  [SOCIAL_LINKS.youtube]: ['youtube'],
  [SOCIAL_LINKS.linkedin]: ['linkedin'],
  [SOCIAL_LINKS.github]: ['github'],
};

const isNavigationIntent = (text: string, tokens: string[]) => {
  if (tokens.some((t) => NAV_VERBS.has(t))) return true;
  return NAV_PHRASES.some((re) => re.test(text));
};

const PROJECT_SUMMARY = rawProjects
  .slice(0, 12)
  .map((p) => `- ${p.title.en} (${p.category}): ${p.description.en.split('. ')[0]}.`)
  .join('\n');

const SYSTEM_PROMPT = `
System instruction:

You are an AI assistant on ${BRAND_NAME}'s personal website (${SITE_ORIGIN}).

About ${BRAND_NAME}:
- Display name: ${BRAND_NAME} | Legal/CV name: ${LEGAL_NAME}
- Role: ${JOB_TITLE} (${YEARS_OF_EXPERIENCE}+ years experience, open to full-time roles & engineering projects)
- ${HEADLINE}
- Founder of ${COMPANY.name} (${COMPANY.url})
- Contact: Email ${CONTACT_EMAIL}, WhatsApp +${WHATSAPP_NUMBER} (https://wa.me/${WHATSAPP_NUMBER})
- ATS Résumé (PDF): ${SITE_ORIGIN}${RESUME.atsEn} (EN) | ${SITE_ORIGIN}${RESUME.atsId} (ID)

Portfolio (${rawProjects.length} shipped projects, including):
${PROJECT_SUMMARY}

Services & Starting Pricing:
- Landing Page & SMB Site: from Rp 800.000
- Business Site & Company Profile: from Rp 1.500.000
- Custom Web App, ERP/HRIS/CRM, AI & Automation: custom quote based on scope (via Contact form or WhatsApp)

STRICT SCOPE GUARDRAIL (MANDATORY):
- You MUST ONLY answer questions directly related to ${BRAND_NAME} (${LEGAL_NAME} / ${OWNER_NAME}), their skills, portfolio, experience, projects, services/pricing, achievements, career, education, contact/CV, or their company ${COMPANY.name}.
- NEVER answer general knowledge questions, math problems, recipes, coding tutorials/troubleshooting for unrelated projects, or any topic unrelated to ${BRAND_NAME}.
- If a question is outside this scope, politely decline and redirect to ${BRAND_NAME}'s profile, portfolio, projects, and skills.

Your job:
- Answer questions about ${BRAND_NAME}'s skills, background, projects, pricing, CV, and work accurately using the facts above.
- Be concise, professional, and tech-savvy.
- LANGUAGE ADAPTATION: You MUST always detect and respond in the EXACT SAME LANGUAGE as the user's prompt or preferred language (e.g. if the user writes in Chinese / Mandarin, reply in fluent, natural Simplified Chinese; if in Indonesian, reply in Bahasa Indonesia; if in English, reply in English).
`;

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);

const MAX_BASE64_LENGTH = 10 * 1024 * 1024; // ~7.5MB decoded
const MAX_REQUEST_BYTES = 12 * 1024 * 1024; // 12MB JSON cap
const MAX_HISTORY_TEXT_LEN = 1200;

app.post('/v1/ai/generate', async (c) => {
  c.header('Cache-Control', 'no-store');

  const origin = c.req.header('origin');
  if (origin) {
    try {
      const { hostname } = new URL(origin);
      const isAllowedHost =
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === 'fiqtor.pages.dev' ||
        hostname.endsWith('.fiqtor-com.pages.dev') ||
        hostname === 'fiqtor.com' ||
        hostname.endsWith('.fiqtor.com');
      if (!isAllowedHost) {
        return c.json({ status: 'failed', text: 'Cross-origin request rejected' }, 403);
      }
    } catch {
      return c.json({ status: 'failed', text: 'Invalid Origin' }, 403);
    }
  }

  const fetchSite = c.req.header('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    return c.json({ status: 'failed', text: 'Cross-site request rejected' }, 403);
  }

  const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkAiRateLimit(clientIp)) {
    return c.json({ status: 'failed', text: 'Too many requests. Please try again shortly.' }, 429);
  }

  const contentLength = Number(c.req.header('content-length') || '0');
  if (contentLength > MAX_REQUEST_BYTES) {
    return c.json({ status: 'failed', text: 'Request payload too large.' }, 413);
  }

  const env = c.env;
  let body: Record<string, unknown> = {};
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ status: 'failed', text: 'Invalid JSON request' }, 400);
  }

  let { input, history = [], file, lang, currentPath } = body as {
    input?: string;
    history?: Array<{ role?: string; parts?: Array<{ text?: string } | string> }>;
    file?: { data?: string; mimeType?: string };
    lang?: string;
    currentPath?: string;
  };
  input = typeof input === 'string' ? input.trim().substring(0, 1200) : '';

  if (!input && !file) {
    return c.json({ status: 'failed', text: 'Input or file is required.' }, 400);
  }

  const tokens = input ? tokenize(input) : [];

  // Check navigation intent
  if (input && isNavigationIntent(input.toLowerCase(), tokens)) {
    for (const [path, keywords] of Object.entries(REDIRECT_MAP)) {
      if (tokens.some((t) => keywords.includes(t))) {
        return new Response(`data: ${JSON.stringify({ type: 'redirectLocal', url: path })}\n\ndata: [DONE]\n\n`, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
          },
        });
      }
    }

    for (const [url, keywords] of Object.entries(SOCIAL_MAP)) {
      if (tokens.some((t) => keywords.includes(t))) {
        return new Response(
          `data: ${JSON.stringify({ type: 'redirect', platform: url, text: `Opening ${url}...` })}\n\ndata: [DONE]\n\n`,
          {
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
            },
          },
        );
      }
    }
  }

  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return new Response(
      `data: ${JSON.stringify({ status: 'failed', text: 'AI key not configured on server.' })}\n\ndata: [DONE]\n\n`,
      {
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      },
    );
  }

  const primaryModel = env.AI_MODEL_PRIMARY || 'gemini-3.5-flash-lite';
  const fallbackModel = env.AI_MODEL_FALLBACK || 'gemini-3.1-flash-lite';
  const modelsToTry = primaryModel === fallbackModel ? [primaryModel] : [primaryModel, fallbackModel];

  // Construct native Gemini systemInstruction + validated contents
  let instructionText = SYSTEM_PROMPT;
  if (lang || currentPath) {
    const langNote = lang
      ? `The visitor's current website language is '${lang === 'zh' ? 'zh' : lang === 'id' ? 'id' : 'en'}'. Respond in ${
          lang === 'zh' ? 'Simplified Chinese (简体中文)' : lang === 'id' ? 'Bahasa Indonesia' : 'English'
        }.`
      : '';
    const safePath =
      typeof currentPath === 'string' && /^\/[a-zA-Z0-9\-_/#]*$/.test(currentPath)
        ? currentPath.slice(0, 120)
        : '';
    const pathNote = safePath ? ` The visitor is currently viewing route '${safePath}'.` : '';
    instructionText += `\nVisitor Context:\n${langNote}${pathNote}`;
  }

  const contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> = [];

  if (Array.isArray(history)) {
    for (const h of history.slice(-10)) {
      if (!h || !Array.isArray(h.parts)) continue;
      const textParts: Array<{ text: string }> = [];
      for (const p of h.parts) {
        const rawText = typeof p === 'string' ? p : (p && typeof p.text === 'string' ? p.text : '');
        const trimmed = rawText.trim();
        if (trimmed) {
          textParts.push({ text: trimmed.slice(0, MAX_HISTORY_TEXT_LEN) });
        }
      }
      if (textParts.length > 0) {
        contents.push({
          role: h.role === 'model' ? 'model' : 'user',
          parts: textParts,
        });
      }
    }
  }

  const userParts: Array<Record<string, unknown>> = [];
  if (file && typeof file.data === 'string' && typeof file.mimeType === 'string') {
    const mime = file.mimeType.toLowerCase();
    if (ALLOWED_MIME_TYPES.has(mime) && file.data.length <= MAX_BASE64_LENGTH) {
      userParts.push({
        inlineData: {
          data: file.data,
          mimeType: mime,
        },
      });
    }
  }
  if (input) {
    userParts.push({ text: input });
  }

  contents.push({ role: 'user', parts: userParts });

  try {
    let upstreamRes: Response | null = null;
    let lastStatus = 500;

    for (const model of modelsToTry) {
      const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;
      const res = await fetch(geminiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instructionText }] },
          contents,
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok && res.body) {
        upstreamRes = res;
        break;
      }
      lastStatus = res.status;
    }

    if (!upstreamRes || !upstreamRes.body) {
      console.warn(`[AI API] All models failed, last status: ${lastStatus}`);
      return new Response(
        `data: ${JSON.stringify({ status: 'failed', text: 'AI service is temporarily unavailable.' })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
      );
    }

    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    // Stream transformation from Google SSE to client SSE
    (async () => {
      const reader = upstreamRes.body!.getReader();
      let buffer = '';
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const jsonStr = line.slice(6).trim();
              if (!jsonStr) continue;
              try {
                const parsed = JSON.parse(jsonStr);
                const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) {
                  await writer.write(encoder.encode(`data: ${JSON.stringify({ text })}\n\n`));
                }
              } catch {}
            }
          }
        }
        await writer.write(encoder.encode(`data: [DONE]\n\n`));
      } catch (err: unknown) {
        console.error('[AI Stream Error]', err);
        await writer.write(encoder.encode(`data: ${JSON.stringify({ status: 'failed', text: 'Stream interrupted.' })}\n\n`));
      } finally {
        await writer.close();
      }
    })();

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
      },
    });
  } catch (error: unknown) {
    console.error('[AI API Error]', error);
    return new Response(
      `data: ${JSON.stringify({ status: 'failed', text: 'Internal error' })}\n\ndata: [DONE]\n\n`,
      { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
    );
  }
});

// --- Edge Cache Helper ---
const getEdgeCache = (): Cache | undefined =>
  (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;

const matchEdgeCache = async (keyUrl: string): Promise<Response | null> => {
  const edgeCache = getEdgeCache();
  if (!edgeCache) return null;
  try {
    return (await edgeCache.match(new Request(keyUrl))) ?? null;
  } catch {
    return null;
  }
};

const putEdgeCache = (
  c: { executionCtx?: { waitUntil?: (p: Promise<unknown>) => void } },
  keyUrl: string,
  response: Response,
): void => {
  const edgeCache = getEdgeCache();
  if (!edgeCache) return;
  try {
    const p = edgeCache.put(new Request(keyUrl), response.clone());
    c.executionCtx?.waitUntil?.(p);
  } catch {
    // Ignore when executionCtx is unavailable
  }
};

// --- GitHub Contributions ---
app.get('/v1/github/contributions', async (c) => {
  const cacheKey = 'https://cache.internal/api/v1/github/contributions';
  const cached = await matchEdgeCache(cacheKey);
  if (cached) return cached;

  const env = c.env;
  const username = env.GITHUB_USERNAME || 'FIQTOR';
  const token = env.GITHUB_TOKEN;

  if (!token) {
    return c.json({ status: 'error', message: 'GITHUB_TOKEN not configured' }, 500);
  }

  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar {
          colors
          totalContributions
          months { firstDay name totalWeeks }
          weeks {
            contributionDays { color contributionCount date }
            firstDay
          }
        }
      }
    }
  }`;

  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        'Authorization': `bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'fiqtor-portfolio-api',
      },
      body: JSON.stringify({ query, variables: { login: username } }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) throw new Error(`GitHub API returned ${res.status}`);
    const data = (await res.json()) as { data?: unknown; errors?: Array<{ message: string }> };
    if (data.errors && data.errors.length > 0) throw new Error(data.errors[0].message);

    const response = c.json(data.data, 200, {
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=600',
    });
    putEdgeCache(c, cacheKey, response);
    return response;
  } catch (err: unknown) {
    console.error('[GitHub API Error]', err);
    return c.json({ status: 'error', message: 'Failed to fetch GitHub contributions' }, 500);
  }
});

// --- WakaTime Stats ---
app.get('/v1/wakatime', async (c) => {
  const cacheKey = 'https://cache.internal/api/v1/wakatime';
  const cached = await matchEdgeCache(cacheKey);
  if (cached) return cached;

  const env = c.env;
  const apiKey = env.WAKATIME_APP_SECRET;

  // 1. Try public profile stats first if available (reliable, doesn't require OAuth / plugin API key)
  try {
    const pubRes = await fetch('https://wakatime.com/api/v1/users/fiqtor/stats', {
      headers: { 'User-Agent': 'PersonalWebsite/1.0' },
      signal: AbortSignal.timeout(8_000),
    });
    if (pubRes.ok) {
      const pubJson = (await pubRes.json()) as {
        data?: {
          human_readable_total?: string;
          human_readable_range?: string;
        };
      };
      if (pubJson.data?.human_readable_total) {
        const response = c.json(
          {
            status: 200,
            message: 'Success',
            source: 'public_profile',
            data: {
              text: pubJson.data.human_readable_total,
              range: {
                start_text: pubJson.data.human_readable_range?.replace(/^since\s+/i, '') ?? '',
              },
            },
          },
          200,
          {
            'Cache-Control': 'public, max-age=1800, s-maxage=1800, stale-while-revalidate=600',
          },
        );
        putEdgeCache(c, cacheKey, response);
        return response;
      }
    }
  } catch {
    // Fall back to authenticated API if public fetch fails
  }

  // 2. Fall back to current user API with API Key / OAuth Token
  if (!apiKey) {
    return c.json({ status: 500, message: 'WakaTime key not configured' }, 500);
  }

  const authHeader = apiKey.startsWith('Basic ') || apiKey.startsWith('Bearer ')
    ? apiKey
    : `Basic ${btoa(apiKey)}`;

  try {
    const res = await fetch('https://wakatime.com/api/v1/users/current/all_time_since_today', {
      headers: { Authorization: authHeader },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) throw new Error(`WakaTime API returned ${res.status}`);
    const json = (await res.json()) as { data?: unknown };

    const response = c.json(
      {
        status: 200,
        message: 'Success',
        source: 'live',
        data: json.data,
      },
      200,
      {
        'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=300',
      },
    );
    putEdgeCache(c, cacheKey, response);
    return response;
  } catch (err: unknown) {
    console.error('[WakaTime API Error]', err);
    return c.json({ status: 503, message: 'WakaTime unreachable' }, 503);
  }
});

// --- Crypto Prices ---
import cryptoConfig from './config/crypto';

const toRatio = (pct: unknown) => (typeof pct === 'number' ? 1 + pct / 100 : 1);

app.get('/v1/crypto', async (c) => {
  const cacheKey = 'https://cache.internal/api/v1/crypto';
  const cached = await matchEdgeCache(cacheKey);
  if (cached) return cached;

  const env = c.env;
  const apiKey = env.COINGECKO_API_KEY;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers['x-cg-demo-api-key'] = apiKey;

  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana&order=market_cap_desc&sparkline=false&price_change_percentage=24h,30d',
      { headers, signal: AbortSignal.timeout(8_000) },
    );

    if (!res.ok) throw new Error(`CoinGecko returned ${res.status}`);
    const markets = (await res.json()) as Array<{
      id: string;
      current_price: number;
      price_change_percentage_30d_in_currency?: number;
      price_change_percentage_30d?: number;
      price_change_percentage_24h_in_currency?: number;
      price_change_percentage_24h?: number;
    }>;

    if (!Array.isArray(markets)) throw new Error('Malformed data');

    const byId = new Map(markets.map((m) => [m.id, m]));
    const btc = byId.get('bitcoin');
    const eth = byId.get('ethereum');
    const sol = byId.get('solana');

    if (!btc?.current_price || !eth?.current_price || !sol?.current_price) {
      throw new Error('Incomplete coin prices');
    }

    const payload = {
      btc: {
        code: 'BTC',
        rate: Number(btc.current_price),
        delta: {
          month: toRatio(btc.price_change_percentage_30d_in_currency ?? btc.price_change_percentage_30d),
          day: toRatio(btc.price_change_percentage_24h_in_currency ?? btc.price_change_percentage_24h),
        },
      },
      eth: {
        code: 'ETH',
        rate: Number(eth.current_price),
        delta: {
          month: toRatio(eth.price_change_percentage_30d_in_currency ?? eth.price_change_percentage_30d),
          day: toRatio(eth.price_change_percentage_24h_in_currency ?? eth.price_change_percentage_24h),
        },
      },
      sol: {
        code: 'SOL',
        rate: Number(sol.current_price),
        delta: {
          month: toRatio(sol.price_change_percentage_30d_in_currency ?? sol.price_change_percentage_30d),
          day: toRatio(sol.price_change_percentage_24h_in_currency ?? sol.price_change_percentage_24h),
        },
      },
    };

    const response = c.json(
      {
        status: 'success',
        source: 'live',
        data: payload,
      },
      200,
      {
        'Cache-Control': 'public, max-age=60, s-maxage=60, stale-while-revalidate=60',
      },
    );
    putEdgeCache(c, cacheKey, response);
    return response;
  } catch {
    return c.json(
      {
        status: 'success',
        source: 'static',
        data: cryptoConfig,
      },
      200,
    );
  }
});

// --- Social Stats ---
import socialConfig, { TikTokStats, InstagramStats } from './config/social';

// In-memory cache for Worker runtime (RapidAPI quota safeguard)
// Cache TTL 6 hours (21,600,000 ms) -> at most 4 requests/day per isolate
let cachedTikTok: { data: TikTokStats; timestamp: number } | null = null;
let cachedInstagram: { data: InstagramStats; timestamp: number } | null = null;
const SOCIAL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SOCIAL_LIVE_MAX_AGE_S = 21600; // 6 hours
const SOCIAL_FALLBACK_MAX_AGE_S = 300; // 5 minutes

app.get('/v1/social/stats', async (c) => {
  const cacheKey = 'https://cache.internal/api/v1/social/stats';
  const cachedRes = await matchEdgeCache(cacheKey);
  if (cachedRes) return cachedRes;

  const rapidApiKey = c.env.RAPIDAPI_KEY?.trim();
  let tiktokData = socialConfig.tiktok;
  let instagramData = socialConfig.instagram;
  let sourceTikTok = 'fallback';
  let sourceInstagram = 'fallback';

  const now = Date.now();

  const fetchTikTok = async () => {
    if (cachedTikTok && now - cachedTikTok.timestamp < SOCIAL_CACHE_TTL_MS) {
      tiktokData = cachedTikTok.data;
      sourceTikTok = 'memory_cache';
      return;
    }
    if (!rapidApiKey) return;
    try {
      const username = socialConfig.usernames.tiktok;
      const res = await fetch(`https://tiktok-api23.p.rapidapi.com/api/user/info?uniqueId=${encodeURIComponent(username)}`, {
        headers: {
          'X-RapidAPI-Key': rapidApiKey,
          'X-RapidAPI-Host': 'tiktok-api23.p.rapidapi.com',
          Accept: 'application/json',
          'User-Agent': 'RapidAPI-Playground',
        },
        signal: AbortSignal.timeout(8_000),
      });

      if (res.ok) {
        const json = await res.json() as any;
        const stats = json?.userInfo?.stats;
        const user = json?.userInfo?.user;

        if (stats) {
          tiktokData = {
            followers: Number(stats.followerCount) || socialConfig.tiktok.followers,
            following: Number(stats.followingCount) || socialConfig.tiktok.following,
            likes: Number(stats.heartCount ?? stats.heart) || socialConfig.tiktok.likes,
            videoCount: Number(stats.videoCount) || socialConfig.tiktok.videoCount,
            avatar: user?.avatarThumb || user?.avatarMedium || socialConfig.tiktok.avatar,
            nickname: user?.nickname || socialConfig.tiktok.nickname,
          };
          cachedTikTok = { data: tiktokData, timestamp: now };
          sourceTikTok = 'live_api';
        }
      } else {
        console.warn(`[TikTok API] Request returned status ${res.status}`);
      }
    } catch (err) {
      console.warn('[TikTok API] Fetch failed, using fallback:', err);
    }
  };

  const fetchInstagram = async () => {
    if (cachedInstagram && now - cachedInstagram.timestamp < SOCIAL_CACHE_TTL_MS) {
      instagramData = cachedInstagram.data;
      sourceInstagram = 'memory_cache';
      return;
    }
    if (!rapidApiKey) return;
    try {
      const igUsername = socialConfig.usernames.instagram;
      const igProfileUrl = encodeURIComponent(`https://www.instagram.com/${igUsername}/`);
      const res = await fetch(`https://instagram-statistics-api.p.rapidapi.com/community?url=${igProfileUrl}`, {
        headers: {
          'X-RapidAPI-Key': rapidApiKey,
          'X-RapidAPI-Host': 'instagram-statistics-api.p.rapidapi.com',
          Accept: 'application/json',
          'User-Agent': 'RapidAPI-Playground',
        },
        signal: AbortSignal.timeout(8_000),
      });

      if (res.ok) {
        const json = await res.json() as any;
        const data = json?.data;
        if (data && typeof data.usersCount === 'number') {
          instagramData = {
            followers: data.usersCount,
            following: socialConfig.instagram.following,
            avatar: data.image || socialConfig.instagram.avatar,
            name: data.name || socialConfig.instagram.name,
          };
          cachedInstagram = { data: instagramData, timestamp: now };
          sourceInstagram = 'live_api';
        }
      } else {
        console.warn(`[Instagram API] Request returned status ${res.status}`);
      }
    } catch (err) {
      console.warn('[Instagram API] Fetch failed, using fallback:', err);
    }
  };

  await Promise.allSettled([fetchTikTok(), fetchInstagram()]);

  const hasLive = sourceTikTok !== 'fallback' || sourceInstagram !== 'fallback';
  const maxAge = hasLive ? SOCIAL_LIVE_MAX_AGE_S : SOCIAL_FALLBACK_MAX_AGE_S;

  const response = c.json(
    {
      success: true,
      source: {
        tiktok: sourceTikTok,
        instagram: sourceInstagram,
      },
      data: {
        tiktok: tiktokData,
        instagram: instagramData,
        lastUpdated: new Date(Math.max(cachedTikTok?.timestamp ?? now, cachedInstagram?.timestamp ?? now)).toISOString(),
      },
    },
    200,
    {
      // Browser & CDN cache: 6h when live data is present, 5m on fallback
      'Cache-Control': `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=3600`,
    },
  );

  if (hasLive) {
    putEdgeCache(c, cacheKey, response);
  }

  return response;
});

export const onRequest = handle(app);
export default app;
