/**
 * EduPlan AI — Cloudflare Worker Proxy (Serverless Edge Gateway)
 * ============================================================
 * สถาปัตยกรรม Tiered AI Architecture & Zero-Wait Multi-Key Failover
 * + Cloudflare KV Centralized Model Management & Admin Control
 * 
 * คุณสมบัติ:
 * 1. Cloudflare KV Global Control: อ่าน/บันทึก SYSTEM_TIER_MODELS ผ่าน env.CONFIG_KV
 * 2. Tiered Routing: จัดการลำดับโมเดลตาม mode ('kpa' | 'fast' | 'precision')
 * 3. Zero-Wait Failover: หาก Key ติด HTTP 429 จะข้ามไป Key ถัดไปทันที (0ms wait)
 * 4. Smart Skip: หากติด 404/400 ข้ามไปโมเดลถัดไปทันที
 * 5. Fallback Model Safety Net: การันตีโมเดล gemini-2.0-flash / gemini-1.5-flash
 *    เป็น Fallback สุดท้ายเสมอเพื่อป้องกัน 404
 * 6. Admin API: จัดการอัปเดตโมเดลระบบสากลผ่าน SHA-256 Auth Token
 * ============================================================
 */

const TIER_MODELS = {
  kpa: [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
  ],
  fast: [
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
  ],
  precision: [
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-1.5-flash',
  ],
};

const DEFAULT_MODEL_CASCADE = TIER_MODELS.fast;
const GUARANTEED_FALLBACKS = ['gemini-2.0-flash', 'gemini-1.5-flash'];
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ADMIN_HASH = 'a2cb7058a9807fa56a6ec1ec1c05d76ad72a382e70c2a2b0d061ad1845423f66';
const ADMIN_HASH_ALT = 'b88a654795e69623cdbecbf44950edf90ef247410a5555417d4cb94d1b09fea5';
const ADMIN_HASHES = [ADMIN_HASH, ADMIN_HASH_ALT];

// Google OAuth Stateless Refresh Whitelists (EduPlan Class)
const ALLOWED_ORIGINS = [
  'https://thianrawit.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

const ALLOWED_REDIRECT_URIS = [
  'https://thianrawit.github.io/EDUPlan/classroom.html',
  'http://localhost:5173/classroom.html',
  'http://127.0.0.1:5173/classroom.html',
];

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_OAUTH_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GOOGLE_OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

/**
 * สุ่มสลับลำดับ Array (Fisher-Yates Shuffle)
 */
function shuffleArray(arr) {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/**
 * สร้าง CORS Headers
 */
function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, Authorization, X-Admin-Token',
    'Access-Control-Expose-Headers': 'X-Resolved-Model, Retry-After',
    'Access-Control-Max-Age': '86400',
  };
}

/**
 * ตรวจสอบความถูกต้องของ Admin Token
 */
function isAuthorizedAdmin(request, body) {
  const tokenHeader = request.headers.get('X-Admin-Token');
  if (tokenHeader && ADMIN_HASHES.includes(tokenHeader.trim())) return true;
  if (body && (ADMIN_HASHES.includes(body.adminToken) || ADMIN_HASHES.includes(body.hash))) return true;
  return false;
}

/**
 * สร้าง CORS Headers เฉพาะ Route Google OAuth (จำกัดตาม ALLOWED_ORIGINS)
 */
function isAllowedOrigin(origin) {
  return typeof origin === 'string' && ALLOWED_ORIGINS.includes(origin);
}

function authCorsHeaders(origin) {
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function authJsonResponse(payload, status, origin) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...authCorsHeaders(origin),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function getMissingAuthSecrets(env) {
  const missing = [];
  if (!env.GOOGLE_CLIENT_ID || !String(env.GOOGLE_CLIENT_ID).trim()) missing.push('GOOGLE_CLIENT_ID');
  if (!env.GOOGLE_CLIENT_SECRET || !String(env.GOOGLE_CLIENT_SECRET).trim()) missing.push('GOOGLE_CLIENT_SECRET');
  if (!env.AUTH_ENC_SECRET || !String(env.AUTH_ENC_SECRET).trim()) missing.push('AUTH_ENC_SECRET');
  return missing;
}

/**
 * Web Crypto API Helpers — AES-256-GCM (Key 256-bit จาก SHA-256 ของ AUTH_ENC_SECRET, Random 12-byte IV, Base64Url iv.ciphertext)
 */
function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  if (typeof str !== 'string' || !str) {
    throw new Error('Invalid Base64Url string');
  }
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAuthAesKey(secret) {
  const secretBytes = new TextEncoder().encode(String(secret));
  const hashBuffer = await crypto.subtle.digest('SHA-256', secretBytes);
  return crypto.subtle.importKey(
    'raw',
    hashBuffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptRefreshToken(plainToken, secret) {
  const key = await deriveAuthAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainToken);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipherBuffer))}`;
}

async function decryptRefreshToken(encryptedToken, secret) {
  if (typeof encryptedToken !== 'string') {
    throw new Error('Encrypted token must be a string');
  }
  const parts = encryptedToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Malformed encrypted token format');
  }
  const iv = base64UrlToBytes(parts[0]);
  if (iv.length !== 12) {
    throw new Error('Invalid AES-GCM IV length');
  }
  const cipherBytes = base64UrlToBytes(parts[1]);
  if (cipherBytes.length < 16) {
    throw new Error('Invalid AES-GCM ciphertext');
  }
  const key = await deriveAuthAesKey(secret);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    cipherBytes
  );
  return new TextDecoder().decode(plainBuffer);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const requestOrigin = request.headers.get('Origin') || '';

    // 1. จัดการ CORS Preflight
    if (request.method === 'OPTIONS') {
      if (path.startsWith('/api/auth/google/')) {
        if (!isAllowedOrigin(requestOrigin)) {
          return new Response(null, {
            status: 403,
            headers: authCorsHeaders(requestOrigin),
          });
        }
        return new Response(null, {
          status: 204,
          headers: authCorsHeaders(requestOrigin),
        });
      }
      return new Response(null, {
        status: 204,
        headers: corsHeaders(),
      });
    }

    // ============================================================
    // 2. ADMIN ENDPOINTS (Centralized Model Control via Cloudflare KV)
    // ============================================================

    // 2.1 GET /api/admin/config — ดึงคอนฟิกโมเดลระบบปัจจุบัน
    if (path === '/api/admin/config' && request.method === 'GET') {
      let effectiveTiers = { ...TIER_MODELS };
      if (env.CONFIG_KV) {
        try {
          const savedTiers = await env.CONFIG_KV.get('SYSTEM_TIER_MODELS', { type: 'json' });
          if (savedTiers && typeof savedTiers === 'object') {
            effectiveTiers = savedTiers;
          }
        } catch (err) {
          console.warn('KV read error, falling back to default:', err);
        }
      }
      return new Response(JSON.stringify({ success: true, tiers: effectiveTiers }), {
        status: 200,
        headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
      });
    }

    // 2.2 POST /api/admin/config — อัปเดตโมเดลระบบสากลลง KV
    if (path === '/api/admin/config' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
          status: 400,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        });
      }

      if (!isAuthorizedAdmin(request, body)) {
        return new Response(JSON.stringify({ error: 'Unauthorized: Invalid Admin Token' }), {
          status: 401,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        });
      }

      if (!body.newTiers || typeof body.newTiers !== 'object') {
        return new Response(JSON.stringify({ error: 'Missing or invalid newTiers object' }), {
          status: 400,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        });
      }

      if (env.CONFIG_KV) {
        try {
          await env.CONFIG_KV.put('SYSTEM_TIER_MODELS', JSON.stringify(body.newTiers));
        } catch (err) {
          return new Response(JSON.stringify({ error: `KV write error: ${err.message}` }), {
            status: 500,
            headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
          });
        }
      } else {
        console.warn('CONFIG_KV binding not configured on environment');
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'อัปเดตโมเดลระบบสากลสำเร็จ มีผลทุกเครื่องทันที',
          tiers: body.newTiers,
        }),
        {
          status: 200,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        }
      );
    }

    // 2.3 POST /api/admin/reset — คืนค่าเริ่มต้นโมเดลระบบเดิม (ลบจาก KV)
    if (path === '/api/admin/reset' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch {}

      if (!isAuthorizedAdmin(request, body)) {
        return new Response(JSON.stringify({ error: 'Unauthorized: Invalid Admin Token' }), {
          status: 401,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        });
      }

      if (env.CONFIG_KV) {
        try {
          await env.CONFIG_KV.delete('SYSTEM_TIER_MODELS');
        } catch (err) {
          console.warn('KV delete error:', err);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'คืนค่าเริ่มต้นตาม Worker เรียบร้อย',
          tiers: TIER_MODELS,
        }),
        {
          status: 200,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        }
      );
    }

    // ============================================================
    // 2.5 GOOGLE OAUTH STATELESS REFRESH ENDPOINTS (EduPlan Class)
    // ============================================================
    if (path.startsWith('/api/auth/google/')) {
      if (request.method !== 'POST') {
        return authJsonResponse({ error: 'Method not allowed' }, 405, requestOrigin);
      }

      if (!isAllowedOrigin(requestOrigin)) {
        return authJsonResponse({ error: 'Forbidden: Origin not allowed' }, 403, requestOrigin);
      }

      // Route 1: POST /api/auth/google/exchange
      if (path === '/api/auth/google/exchange') {
        let authBody;
        try {
          authBody = await request.json();
        } catch {
          return authJsonResponse({ error: 'Invalid JSON body' }, 400, requestOrigin);
        }

        const code = typeof authBody?.code === 'string' ? authBody.code.trim() : '';
        const redirectUri = typeof authBody?.redirect_uri === 'string' ? authBody.redirect_uri.trim() : '';

        if (!code) {
          return authJsonResponse({ error: 'Missing authorization code' }, 400, requestOrigin);
        }

        let redirectOrigin = '';
        try {
          redirectOrigin = new URL(redirectUri).origin;
        } catch {
          redirectOrigin = '';
        }

        if (!ALLOWED_REDIRECT_URIS.includes(redirectUri) || redirectOrigin !== requestOrigin) {
          return authJsonResponse({ error: 'Forbidden: redirect_uri not allowed' }, 403, requestOrigin);
        }

        const missingSecrets = getMissingAuthSecrets(env);
        if (missingSecrets.length > 0) {
          return authJsonResponse(
            {
              error: 'OAUTH_SERVER_MISCONFIGURED',
              message: `Worker OAuth secrets not configured: ${missingSecrets.join(', ')}`,
            },
            500,
            requestOrigin
          );
        }

        const clientId = String(env.GOOGLE_CLIENT_ID).trim();
        const clientSecret = String(env.GOOGLE_CLIENT_SECRET).trim();
        const encSecret = String(env.AUTH_ENC_SECRET).trim();

        const formParams = new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        });

        let tokenRes;
        let tokenData = {};
        try {
          tokenRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formParams.toString(),
          });
          tokenData = await tokenRes.json().catch(() => ({}));
        } catch (err) {
          return authJsonResponse(
            { error: 'TOKEN_EXCHANGE_NETWORK_ERROR', message: err?.message || 'Failed to contact Google OAuth' },
            502,
            requestOrigin
          );
        }

        if (!tokenRes.ok || !tokenData.access_token) {
          const status = tokenRes.status >= 400 && tokenRes.status < 500 ? tokenRes.status : 502;
          return authJsonResponse(
            {
              error: tokenData.error || 'TOKEN_EXCHANGE_FAILED',
              error_description: tokenData.error_description || 'Google authorization code exchange failed',
            },
            status,
            requestOrigin
          );
        }

        let profileRes;
        let profileData = {};
        try {
          profileRes = await fetch(GOOGLE_OAUTH_USERINFO_URL, {
            method: 'GET',
            headers: { Authorization: `Bearer ${tokenData.access_token}` },
          });
          profileData = await profileRes.json().catch(() => ({}));
        } catch (err) {
          return authJsonResponse(
            { error: 'USERINFO_NETWORK_ERROR', message: err?.message || 'Failed to fetch user profile' },
            502,
            requestOrigin
          );
        }

        if (!profileRes.ok || !profileData.email) {
          return authJsonResponse(
            { error: 'USERINFO_FETCH_FAILED', error_description: 'Failed to retrieve Google user profile' },
            502,
            requestOrigin
          );
        }

        let encryptedRefreshToken = null;
        if (typeof tokenData.refresh_token === 'string' && tokenData.refresh_token.trim()) {
          encryptedRefreshToken = await encryptRefreshToken(tokenData.refresh_token.trim(), encSecret);
        }

        return authJsonResponse(
          {
            access_token: tokenData.access_token,
            expires_in: Number(tokenData.expires_in) || 3600,
            encrypted_refresh_token: encryptedRefreshToken,
            scope: typeof tokenData.scope === 'string' ? tokenData.scope : '',
            user: {
              name: profileData.name || profileData.email || 'ผู้ใช้ Google',
              email: profileData.email || '',
              picture: profileData.picture || '',
            },
          },
          200,
          requestOrigin
        );
      }

      // Route 2: POST /api/auth/google/refresh
      if (path === '/api/auth/google/refresh') {
        let authBody;
        try {
          authBody = await request.json();
        } catch {
          return authJsonResponse({ error: 'Invalid JSON body' }, 400, requestOrigin);
        }

        const missingSecrets = getMissingAuthSecrets(env);
        if (missingSecrets.length > 0) {
          return authJsonResponse(
            {
              error: 'OAUTH_SERVER_MISCONFIGURED',
              message: `Worker OAuth secrets not configured: ${missingSecrets.join(', ')}`,
            },
            500,
            requestOrigin
          );
        }

        const encryptedRefreshToken =
          typeof authBody?.encrypted_refresh_token === 'string' ? authBody.encrypted_refresh_token.trim() : '';
        if (!encryptedRefreshToken) {
          return authJsonResponse(
            { error: 'REFRESH_REVOKED', error_description: 'Missing encrypted_refresh_token' },
            401,
            requestOrigin
          );
        }

        const clientId = String(env.GOOGLE_CLIENT_ID).trim();
        const clientSecret = String(env.GOOGLE_CLIENT_SECRET).trim();
        const encSecret = String(env.AUTH_ENC_SECRET).trim();

        let refreshToken;
        try {
          refreshToken = await decryptRefreshToken(encryptedRefreshToken, encSecret);
          if (!refreshToken) throw new Error('Empty refresh token');
        } catch {
          return authJsonResponse(
            { error: 'REFRESH_REVOKED', error_description: 'Invalid or corrupted encrypted refresh token' },
            401,
            requestOrigin
          );
        }

        const formParams = new URLSearchParams({
          refresh_token: refreshToken,
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'refresh_token',
        });

        let tokenRes;
        let tokenData = {};
        try {
          tokenRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: formParams.toString(),
          });
          tokenData = await tokenRes.json().catch(() => ({}));
        } catch (err) {
          return authJsonResponse(
            { error: 'TOKEN_REFRESH_NETWORK_ERROR', message: err?.message || 'Failed to contact Google OAuth' },
            502,
            requestOrigin
          );
        }

        if (!tokenRes.ok || !tokenData.access_token) {
          if (tokenData.error === 'invalid_grant') {
            return authJsonResponse({ error: 'REFRESH_REVOKED' }, 401, requestOrigin);
          }
          const status = tokenRes.status >= 400 && tokenRes.status < 500 ? tokenRes.status : 502;
          return authJsonResponse(
            {
              error: tokenData.error || 'TOKEN_REFRESH_FAILED',
              error_description: tokenData.error_description || 'Google token refresh failed',
            },
            status,
            requestOrigin
          );
        }

        const responsePayload = {
          access_token: tokenData.access_token,
          expires_in: Number(tokenData.expires_in) || 3600,
        };

        if (typeof tokenData.refresh_token === 'string' && tokenData.refresh_token.trim()) {
          responsePayload.encrypted_refresh_token = await encryptRefreshToken(
            tokenData.refresh_token.trim(),
            encSecret
          );
        }

        return authJsonResponse(responsePayload, 200, requestOrigin);
      }

      // Route 3: POST /api/auth/google/revoke
      if (path === '/api/auth/google/revoke') {
        let authBody = {};
        try {
          authBody = await request.json();
        } catch {
          authBody = {};
        }

        const encSecret = env.AUTH_ENC_SECRET ? String(env.AUTH_ENC_SECRET).trim() : '';
        const encryptedRefreshToken =
          typeof authBody?.encrypted_refresh_token === 'string' ? authBody.encrypted_refresh_token.trim() : '';
        const accessToken = typeof authBody?.access_token === 'string' ? authBody.access_token.trim() : '';

        let tokenToRevoke = '';
        if (encryptedRefreshToken && encSecret) {
          try {
            tokenToRevoke = await decryptRefreshToken(encryptedRefreshToken, encSecret);
          } catch {
            tokenToRevoke = '';
          }
        }
        if (!tokenToRevoke && accessToken) {
          tokenToRevoke = accessToken;
        }

        if (tokenToRevoke) {
          try {
            await fetch(`${GOOGLE_OAUTH_REVOKE_URL}?token=${encodeURIComponent(tokenToRevoke)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            });
          } catch (err) {
            console.warn('Google revoke warning:', err);
          }
        }

        return authJsonResponse({ ok: true }, 200, requestOrigin);
      }

      return authJsonResponse({ error: 'Not found' }, 404, requestOrigin);
    }

    // ============================================================
    // 3. GENERATION REQUESTS (POST / or Root)
    // ============================================================
    if (request.method !== 'POST') {
      return new Response(
        JSON.stringify({ error: 'Method not allowed' }),
        {
          status: 405,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON body' }),
        {
          status: 400,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        }
      );
    }

    // 4. รวบรวม API Keys จาก Environment (รองรับ GEMINI_KEY_1 ถึง GEMINI_KEY_10 และ Fallback)
    const keys = [];
    for (let i = 1; i <= 10; i++) {
      const key = env[`GEMINI_KEY_${i}`];
      if (key && key.trim()) keys.push(key.trim());
    }

    if (env.GEMINI_API_KEY && !keys.includes(env.GEMINI_API_KEY.trim())) {
      keys.push(env.GEMINI_API_KEY.trim());
    }
    if (env.GEMINI_API_KEYS) {
      env.GEMINI_API_KEYS.split(',')
        .map(k => k.trim())
        .filter(Boolean)
        .forEach(k => {
          if (!keys.includes(k)) keys.push(k);
        });
    }

    if (keys.length === 0) {
      return new Response(
        JSON.stringify({
          error: 'No API keys configured on Worker. Please set GEMINI_KEY_1, GEMINI_KEY_2, etc.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
        }
      );
    }

    // 5. อ่าน Effective Tiers จาก Cloudflare KV (Defensive Check ป้องกันแครช)
    let effectiveTiers = { ...TIER_MODELS };
    if (env.CONFIG_KV) {
      try {
        const savedTiers = await env.CONFIG_KV.get('SYSTEM_TIER_MODELS', { type: 'json' });
        if (savedTiers && typeof savedTiers === 'object') {
          effectiveTiers = {
            kpa: Array.isArray(savedTiers.kpa) && savedTiers.kpa.length > 0 ? savedTiers.kpa : TIER_MODELS.kpa,
            fast: Array.isArray(savedTiers.fast) && savedTiers.fast.length > 0 ? savedTiers.fast : TIER_MODELS.fast,
            precision: Array.isArray(savedTiers.precision) && savedTiers.precision.length > 0 ? savedTiers.precision : TIER_MODELS.precision,
          };
        }
      } catch (err) {
        console.warn('KV read error, falling back to default:', err);
      }
    }

    // 6. กำหนดลำดับโมเดลตาม Routing Mode ('kpa' | 'fast' | 'precision')
    const mode = (body.mode || '').toLowerCase().trim();
    let modelCascade;

    if (mode && effectiveTiers[mode]) {
      modelCascade = [...effectiveTiers[mode]];
    } else if (Array.isArray(body.models) && body.models.length > 0) {
      modelCascade = [...body.models];
    } else if (typeof body.model === 'string' && body.model.trim()) {
      const preferred = body.model.trim();
      const fallbackList = effectiveTiers.fast || DEFAULT_MODEL_CASCADE;
      modelCascade = [preferred, ...fallbackList.filter(m => m !== preferred)];
    } else {
      modelCascade = [...(effectiveTiers.fast || DEFAULT_MODEL_CASCADE)];
    }

    // รับประกันว่ามี Fallback Model ตัวสุดท้ายเสมอเพื่อป้องกัน HTTP 404
    for (const fb of GUARANTEED_FALLBACKS) {
      if (!modelCascade.includes(fb)) {
        modelCascade.push(fb);
      }
    }

    // 7. เตรียม Payload สำหรับ Gemini API
    let contents = body.contents;
    if (!contents && body.prompt) {
      contents = [
        {
          role: 'user',
          parts: [{ text: body.prompt }],
        },
      ];
    }

    const geminiPayload = {
      contents: contents || [],
      generationConfig: body.generationConfig || {
        temperature: mode === 'kpa' ? 0.2 : 0.7,
        topP: 0.95,
        topK: 40,
        maxOutputTokens: mode === 'kpa' ? 1024 : 8192,
      },
    };

    if (body.systemInstruction) {
      if (typeof body.systemInstruction === 'string') {
        geminiPayload.systemInstruction = {
          parts: [{ text: body.systemInstruction }],
        };
      } else {
        geminiPayload.systemInstruction = body.systemInstruction;
      }
    }

    const failureLogs = [];
    let attemptCount = 0;

    // ============================================================
    // 8. Waterfall Cascading Execution (Zero-Wait Failover)
    // วนลูปโมเดล -> ในแต่ละโมเดลวนสลับคีย์
    // หากเจอ 429 จะข้ามไปคีย์ถัดไปทันที (0ms wait)
    // ============================================================
    for (const model of modelCascade) {
      const shuffledKeys = shuffleArray(keys);
      let modelUnavailable = false;

      for (let keyIdx = 0; keyIdx < shuffledKeys.length; keyIdx++) {
        attemptCount++;
        const apiKey = shuffledKeys[keyIdx];
        const apiUrl = `${GEMINI_API_BASE}/${model}:generateContent?key=${apiKey}`;

        try {
          const response = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(geminiPayload),
          });

          // สำเร็จ (200 OK)
          if (response.ok) {
            const data = await response.json();
            data._resolvedModel = model;
            data._totalAttempts = attemptCount;
            data._generationMode = mode || 'default';

            return new Response(JSON.stringify(data), {
              status: 200,
              headers: {
                ...corsHeaders(),
                'Content-Type': 'application/json',
                'X-Resolved-Model': model,
              },
            });
          }

          // กรณี 404 (Not Found) หรือ 400 (Model not available or unsupported)
          // โมเดลนี้ไม่รองรับบน Google API -> ข้ามโมเดลนี้ทันที!
          if (response.status === 404 || response.status === 400) {
            failureLogs.push(`[${model}] HTTP ${response.status} (Model unavailable)`);
            modelUnavailable = true;
            break; // ข้ามไปโมเดลถัดไปใน Cascade ทันที
          }

          // กรณี 429 (Rate Limit / Quota Exceeded) หรือ 503
          // ZERO-WAIT FAILOVER: ข้ามไปลอง Key ถัดไปทันที 0ms wait!
          if (response.status === 429 || response.status === 503) {
            failureLogs.push(`[${model}][Key ${keyIdx + 1}] HTTP ${response.status}`);
            continue; // ไม่ sleep ข้ามไปคีย์ถัดไปทันที 0ms!
          }

          // กรณี Error อื่นๆ
          const errText = await response.text().catch(() => '');
          failureLogs.push(`[${model}][Key ${keyIdx + 1}] HTTP ${response.status}: ${errText.slice(0, 100)}`);

        } catch (fetchErr) {
          failureLogs.push(`[${model}][Key ${keyIdx + 1}] Network error: ${fetchErr?.message || fetchErr}`);
          // ข้ามไปคีย์ถัดไปทันที
          continue;
        }
      }

      if (modelUnavailable) {
        continue;
      }
    }

    // ============================================================
    // 9. ทุกโมเดลและทุกคีย์หมดโควต้า/ล้มเหลว
    // ============================================================
    return new Response(
      JSON.stringify({
        error: 'ระบบไม่สามารถประมวลผลได้ในขณะนี้ เนื่องจาก API ทุกคีย์และทุกโมเดลถูกจำกัดอัตราการใช้งาน กรุณารอสักครู่แล้วลองใหม่อีกครั้ง หรือใช้งาน Gemini API Key ส่วนตัว (BYOK) ผ่านเมนูตั้งค่า ⚙️',
        details: failureLogs,
        retryAfterSeconds: 30,
      }),
      {
        status: 429,
        headers: {
          ...corsHeaders(),
          'Content-Type': 'application/json',
          'Retry-After': '30',
        },
      }
    );
  },
};
