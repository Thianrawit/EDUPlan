/// <reference types="vite/client" />
// ============================================================
// EDUPLAN Classroom — Google OAuth 2.0 Authorization Code Flow
// + AES-256-GCM Stateless Refresh Token ผ่าน Cloudflare Worker
// ล็อกอินครั้งเดียวค้างถาวร ต่ออายุ Token อัตโนมัติแบบไร้รอยต่อ
// ============================================================
import { WORKER_ENDPOINT, getWorkerEndpoint } from '../config';

export interface GoogleProfile {
  name: string;
  email: string;
  picture: string;
}

export interface AuthState {
  configured: boolean;
  signedIn: boolean;
  profile: GoogleProfile | null;
  tokenValid: boolean;
  needsReconnect: boolean;
  busy: boolean;
}

export interface OAuthCallbackResult {
  handled: boolean;
  ok: boolean;
  profile?: GoogleProfile;
  error?: string;
}

declare global {
  interface Window {
    google?: { picker?: any };
    gapi?: any;
  }
}

export const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
];

export const NOT_CONFIGURED_MESSAGE = 'ยังไม่ได้ตั้งค่า Google Client ID (ใช้งานโหมดในเครื่องได้ปกติ)';

// Persistent localStorage keys (ห้ามเก็บ plaintext refresh_token หรือ client_secret เด็ดขาด)
const ACCESS_TOKEN_KEY = 'eduplan_classroom_access_token';
const EXPIRES_AT_KEY = 'eduplan_classroom_expires_at';
const ENCRYPTED_REFRESH_TOKEN_KEY = 'eduplan_classroom_encrypted_refresh_token';
const USER_KEY = 'eduplan_classroom_user';

// Legacy GIS storage keys (สำหรับล้างข้อมูลเก่าและรองรับการแจ้งให้เชื่อมต่อใหม่ 1 ครั้ง)
const LEGACY_PROFILE_KEY = 'eduplan_classroom_google_profile';
const LEGACY_TOKEN_KEY = 'eduplan_classroom_google_token';

// Session-scoped CSRF state & return route
const OAUTH_STATE_KEY = 'eduplan_classroom_oauth_state';
const OAUTH_RETURN_HASH_KEY = 'eduplan_classroom_oauth_return_hash';

const SESSION_EXPIRED_MESSAGE = 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';

const RAW_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
const RAW_API_KEY = String(import.meta.env.VITE_GOOGLE_API_KEY ?? '').trim();

function looksLikePlaceholder(v: string): boolean {
  return !v || /your|xxx|placeholder|example|changeme|<|>/i.test(v);
}

const CLIENT_ID_VALID = !looksLikePlaceholder(RAW_CLIENT_ID) && RAW_CLIENT_ID.endsWith('.apps.googleusercontent.com');
const API_KEY_VALID = !looksLikePlaceholder(RAW_API_KEY);

export function isConfigured(): boolean {
  return CLIENT_ID_VALID;
}
export function getApiKey(): string | null {
  return API_KEY_VALID ? RAW_API_KEY : null;
}
/** Project number (ใช้กับ Google Picker setAppId) */
export function getAppId(): string {
  return RAW_CLIENT_ID.split('-')[0] ?? '';
}

function getAuthWorkerBase(): string {
  const endpoint = getWorkerEndpoint() || WORKER_ENDPOINT;
  return endpoint.replace(/\/+$/, '');
}

function getRedirectUri(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// ---------------- script loader (สำหรับ Google Picker / gapi) ----------------
const scriptCache = new Map<string, Promise<void>>();
export function loadScript(src: string): Promise<void> {
  const cached = scriptCache.get(src);
  if (cached) return cached;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.defer = true;
    el.onload = () => resolve();
    el.onerror = () => {
      scriptCache.delete(src);
      reject(new Error(`โหลดสคริปต์ไม่สำเร็จ: ${src} (ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต)`));
    };
    document.head.appendChild(el);
  });
  scriptCache.set(src, p);
  return p;
}

// ---------------- state ----------------
let accessToken: string | null = null;
let expiresAt = 0;
let encryptedRefreshToken: string | null = null;
let refreshPromise: Promise<string> | null = null;
let refreshTimer: number | undefined;
let lastExpiredNotifiedAt = 0;

const state: AuthState = {
  configured: CLIENT_ID_VALID,
  signedIn: false,
  profile: null,
  tokenValid: false,
  needsReconnect: false,
  busy: false,
};

type AuthListener = (s: AuthState) => void;
const listeners = new Set<AuthListener>();
export function onAuthChange(fn: AuthListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

type AuthExpiredListener = (message: string) => void;
const expiredListeners = new Set<AuthExpiredListener>();
export function onAuthExpired(fn: AuthExpiredListener): () => void {
  expiredListeners.add(fn);
  return () => expiredListeners.delete(fn);
}

function notifyAuthExpired(message = SESSION_EXPIRED_MESSAGE): void {
  const now = Date.now();
  if (now - lastExpiredNotifiedAt < 2000) return;
  lastExpiredNotifiedAt = now;
  expiredListeners.forEach((fn) => fn(message));
}

function hasValidToken(): boolean {
  return !!accessToken && Date.now() < expiresAt;
}

export function getAuthState(): AuthState {
  return { ...state, tokenValid: hasValidToken() };
}

function emit(): void {
  const snap = getAuthState();
  listeners.forEach((fn) => fn(snap));
}

// ---------------- storage helpers ----------------
function safeGetLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function safeRemoveLocal(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

function persistSession(profile: GoogleProfile | null): void {
  if (accessToken && expiresAt > 0) {
    safeSetLocal(ACCESS_TOKEN_KEY, accessToken);
    safeSetLocal(EXPIRES_AT_KEY, String(expiresAt));
  } else {
    safeRemoveLocal(ACCESS_TOKEN_KEY);
    safeRemoveLocal(EXPIRES_AT_KEY);
  }

  if (encryptedRefreshToken) {
    safeSetLocal(ENCRYPTED_REFRESH_TOKEN_KEY, encryptedRefreshToken);
  } else {
    safeRemoveLocal(ENCRYPTED_REFRESH_TOKEN_KEY);
  }

  if (profile && profile.email) {
    safeSetLocal(USER_KEY, JSON.stringify(profile));
  } else {
    safeRemoveLocal(USER_KEY);
  }

  // ล้างคีย์ GIS รุ่นเดิมทันทีเมื่อใช้ระบบใหม่แล้ว
  safeRemoveLocal(LEGACY_PROFILE_KEY);
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function clearLocalSession(): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = undefined;
  accessToken = null;
  expiresAt = 0;
  encryptedRefreshToken = null;
  state.signedIn = false;
  state.profile = null;
  state.needsReconnect = false;
  state.busy = false;

  safeRemoveLocal(ACCESS_TOKEN_KEY);
  safeRemoveLocal(EXPIRES_AT_KEY);
  safeRemoveLocal(ENCRYPTED_REFRESH_TOKEN_KEY);
  safeRemoveLocal(USER_KEY);
  safeRemoveLocal(LEGACY_PROFILE_KEY);
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_RETURN_HASH_KEY);
  } catch {
    /* ignore */
  }
}

/** ซิงก์ token จาก localStorage เผื่ออีกแท็บหนึ่งเพิ่งต่ออายุ token ให้แล้ว */
function syncTokensFromStorage(): void {
  const storedAccess = safeGetLocal(ACCESS_TOKEN_KEY);
  const storedExpires = Number(safeGetLocal(EXPIRES_AT_KEY) ?? '0');
  const storedEncRefresh = safeGetLocal(ENCRYPTED_REFRESH_TOKEN_KEY);

  if (storedAccess && Number.isFinite(storedExpires) && storedExpires > expiresAt) {
    accessToken = storedAccess;
    expiresAt = storedExpires;
  }
  if (storedEncRefresh && storedEncRefresh !== encryptedRefreshToken) {
    encryptedRefreshToken = storedEncRefresh;
  }
}

function scheduleProactiveRefresh(): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = undefined;
  if (!encryptedRefreshToken || !state.signedIn) return;
  if (!accessToken || !expiresAt) return;

  // expiresAt มี buffer -120 วินาทีอยู่แล้ว ดังนั้นตั้งเวลาให้ต่ออายุล่วงหน้าเมื่อถึง expiresAt
  const waitMs = Math.max(10_000, expiresAt - Date.now());
  // ป้องกัน 32-bit setTimeout overflow
  const clampedWait = Math.min(waitMs, 24 * 60 * 60 * 1000);
  refreshTimer = window.setTimeout(() => {
    if (!state.signedIn || !encryptedRefreshToken) return;
    getValidAccessToken().catch(() => {
      /* หากออฟไลน์ชั่วคราวจะไปต่ออายุอีกครั้งตอนมีคำขอ API รอบถัดไป */
    });
  }, clampedWait);
}

function revokeTokensFireAndForget(encRefresh: string | null, token: string | null): void {
  if (!encRefresh && !token) return;
  const payload: { encrypted_refresh_token?: string; access_token?: string } = {};
  if (encRefresh) payload.encrypted_refresh_token = encRefresh;
  if (token) payload.access_token = token;

  try {
    void fetch(`${getAuthWorkerBase()}/api/auth/google/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* fire-and-forget */
  }
}

// ---------------- 1. Login: OAuth 2.0 Authorization Code Redirect ----------------
/** Redirect ไปหน้าล็อกอิน Google แบบ Authorization Code Flow (access_type=offline, prompt=consent) */
export function signInWithGoogle(): void {
  if (!CLIENT_ID_VALID) throw new Error(NOT_CONFIGURED_MESSAGE);

  const oauthState = generateOAuthState();
  const redirectUri = getRedirectUri();

  try {
    sessionStorage.setItem(OAUTH_STATE_KEY, oauthState);
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      sessionStorage.setItem(OAUTH_RETURN_HASH_KEY, window.location.hash);
    } else {
      sessionStorage.removeItem(OAUTH_RETURN_HASH_KEY);
    }
  } catch {
    throw new Error('ไม่สามารถเข้าถึง sessionStorage ของเบราว์เซอร์ได้ กรุณาตรวจสอบการตั้งค่าความเป็นส่วนตัว');
  }

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', RAW_CLIENT_ID);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', SCOPES.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('prompt', 'consent');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('state', oauthState);

  state.busy = true;
  emit();
  window.location.assign(authUrl.toString());
}

/** Alias สำหรับความเข้ากันได้กับโค้ดเดิม */
export const signIn = signInWithGoogle;

// ---------------- 2. Callback Handler ตอนเด้งกลับมาที่ classroom.html ----------------
/** ตรวจสอบ URL Query Params (?code=...&state=...) และแลก Token ผ่าน Cloudflare Worker */
export async function handleOAuthCallbackIfPresent(): Promise<OAuthCallbackResult> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const oauthError = params.get('error');
  const oauthErrorDesc = params.get('error_description');

  if (!code && !oauthError) {
    return { handled: false, ok: false };
  }

  let expectedState: string | null = null;
  let savedHash: string | null = null;
  try {
    expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
    savedHash = sessionStorage.getItem(OAUTH_RETURN_HASH_KEY);
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_RETURN_HASH_KEY);
  } catch {
    /* ignore */
  }

  // ล้าง ?code=...&state=... ออกจาก URL Bar ทันทีเพื่อความปลอดภัย
  const targetHash = savedHash && savedHash.startsWith('#/') ? savedHash : window.location.hash || '';
  window.history.replaceState({}, '', `${window.location.pathname}${targetHash}`);

  if (oauthError) {
    const msg =
      oauthError === 'access_denied'
        ? 'ยกเลิกการเข้าสู่ระบบด้วย Google'
        : oauthErrorDesc || `เข้าสู่ระบบด้วย Google ไม่สำเร็จ (${oauthError})`;
    return { handled: true, ok: false, error: msg };
  }

  if (!returnedState || !expectedState || returnedState !== expectedState) {
    return {
      handled: true,
      ok: false,
      error: 'การตรวจสอบความปลอดภัย (OAuth state) ไม่ตรงกัน กรุณากดเข้าสู่ระบบด้วย Google ใหม่อีกครั้ง',
    };
  }

  state.busy = true;
  emit();

  try {
    const redirectUri = getRedirectUri();
    const res = await fetch(`${getAuthWorkerBase()}/api/auth/google/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, redirect_uri: redirectUri }),
    });

    let data: {
      access_token?: string;
      expires_in?: number;
      encrypted_refresh_token?: string | null;
      scope?: string;
      user?: GoogleProfile;
      error?: string;
      error_description?: string;
      message?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      /* non-json */
    }

    if (!res.ok || !data.access_token || !data.user?.email) {
      const detail = data.message || data.error_description || data.error || `HTTP ${res.status}`;
      return {
        handled: true,
        ok: false,
        error: `ยืนยันตัวตนกับ Google ไม่สำเร็จ: ${detail}`,
      };
    }

    // ตรวจสอบว่าผู้ใช้ติ๊กอนุญาตสิทธิ์ Drive ทั้ง 2 ตัวครบหรือไม่
    if (data.scope) {
      const granted = new Set(data.scope.split(/\s+/).filter(Boolean));
      const hasDriveFile = granted.has(SCOPES[3]);
      const hasDriveAppData = granted.has(SCOPES[4]);
      if (!hasDriveFile || !hasDriveAppData) {
        revokeTokensFireAndForget(data.encrypted_refresh_token ?? null, data.access_token);
        return {
          handled: true,
          ok: false,
          error:
            'ต้องอนุญาตสิทธิ์ Google Drive (ไฟล์ที่สร้างหรือเปิดผ่านแอป และโฟลเดอร์ตั้งค่าแอป) เพื่อบันทึกและซิงก์ห้องเรียน กรุณาเข้าสู่ระบบใหม่และติ๊กอนุญาตทุกช่อง',
        };
      }
    }

    const profile: GoogleProfile = {
      name: data.user.name || data.user.email || 'ผู้ใช้ Google',
      email: data.user.email,
      picture: data.user.picture || '',
    };

    const expiresInSec = Number(data.expires_in ?? 3600);
    accessToken = data.access_token;
    expiresAt = Date.now() + (expiresInSec - 120) * 1000;

    if (data.encrypted_refresh_token) {
      encryptedRefreshToken = data.encrypted_refresh_token;
    } else {
      // กรณีหายากที่ Google ไม่ส่ง refresh_token ใหม่กลับมา ให้คงของเดิมไว้เฉพาะเมื่อเป็นอีเมลเดียวกัน
      const prevUserRaw = safeGetLocal(USER_KEY);
      let prevEmail = '';
      if (prevUserRaw) {
        try {
          prevEmail = (JSON.parse(prevUserRaw) as Partial<GoogleProfile>).email || '';
        } catch {
          prevEmail = '';
        }
      }
      encryptedRefreshToken = prevEmail === profile.email ? safeGetLocal(ENCRYPTED_REFRESH_TOKEN_KEY) : null;
    }

    state.profile = profile;
    state.signedIn = true;
    state.needsReconnect = !encryptedRefreshToken;
    persistSession(profile);
    scheduleProactiveRefresh();

    return { handled: true, ok: true, profile };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      handled: true,
      ok: false,
      error: `ไม่สามารถเชื่อมต่อระบบยืนยันตัวตนได้: ${msg}`,
    };
  } finally {
    state.busy = false;
    emit();
  }
}

// ---------------- 3. Seamless Auto-Silent Refresh (พร้อม Promise Lock) ----------------
async function refreshAccessTokenLocked(): Promise<string> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    syncTokensFromStorage();

    // หากอีกแท็บเพิ่งรีเฟรชให้สดๆ ร้อนๆ ให้ใช้ได้เลยไม่ต้องยิงซ้ำ
    if (hasValidToken()) {
      scheduleProactiveRefresh();
      emit();
      return accessToken!;
    }

    if (!encryptedRefreshToken) {
      state.needsReconnect = true;
      emit();
      throw new Error(SESSION_EXPIRED_MESSAGE);
    }

    const res = await fetch(`${getAuthWorkerBase()}/api/auth/google/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ encrypted_refresh_token: encryptedRefreshToken }),
    });

    let data: {
      access_token?: string;
      expires_in?: number;
      encrypted_refresh_token?: string;
      error?: string;
      error_description?: string;
      message?: string;
    } = {};
    try {
      data = (await res.json()) as typeof data;
    } catch {
      /* non-json */
    }

    if (res.status === 401 || data.error === 'REFRESH_REVOKED') {
      clearLocalSession();
      emit();
      notifyAuthExpired(SESSION_EXPIRED_MESSAGE);
      throw new Error(SESSION_EXPIRED_MESSAGE);
    }

    if (!res.ok || !data.access_token) {
      const detail = data.message || data.error_description || data.error || `HTTP ${res.status}`;
      throw new Error(`ต่ออายุสิทธิ์ Google ไม่สำเร็จ: ${detail}`);
    }

    const expiresInSec = Number(data.expires_in ?? 3600);
    accessToken = data.access_token;
    expiresAt = Date.now() + (expiresInSec - 120) * 1000;
    if (data.encrypted_refresh_token) {
      encryptedRefreshToken = data.encrypted_refresh_token;
    }

    state.needsReconnect = false;
    persistSession(state.profile);
    scheduleProactiveRefresh();
    emit();
    return accessToken;
  })().finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

/**
 * คืน access_token ที่ใช้งานได้ทันที:
 * - หาก access_token ใน localStorage ยังไม่หมดอายุ -> คืนทันที (ไม่ยิง Worker)
 * - หากหมดอายุแล้วและมี encrypted_refresh_token -> ต่ออายุอัตโนมัติเบื้องหลังผ่าน Worker (Promise Lock)
 * - หากถูกถอนสิทธิ์ (401 REFRESH_REVOKED) -> ล้าง Session และแจ้ง "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่"
 */
export async function getValidAccessToken(): Promise<string> {
  if (!CLIENT_ID_VALID) throw new Error(NOT_CONFIGURED_MESSAGE);
  if (!state.signedIn) throw new Error('กรุณาเข้าสู่ระบบด้วย Google ก่อน');

  syncTokensFromStorage();
  if (hasValidToken()) return accessToken!;

  return refreshAccessTokenLocked();
}

export const ensureValidToken = getValidAccessToken;

/** Alias เพื่อความเข้ากันได้กับโค้ดเดิม */
export async function ensureToken(_interactive = true): Promise<string> {
  return getValidAccessToken();
}

/** บังคับขอ access_token ใหม่ผ่าน Worker (ใช้เมื่อ Google API ตอบ 401) */
export async function forceRefreshToken(): Promise<string> {
  if (!CLIENT_ID_VALID) throw new Error(NOT_CONFIGURED_MESSAGE);
  if (!state.signedIn) throw new Error('กรุณาเข้าสู่ระบบด้วย Google ก่อน');

  accessToken = null;
  expiresAt = 0;
  safeRemoveLocal(ACCESS_TOKEN_KEY);
  safeRemoveLocal(EXPIRES_AT_KEY);

  return refreshAccessTokenLocked();
}

// ---------------- 4. Sign Out (Fire-and-forget Revoke + Clear Storage) ----------------
export async function signOut(): Promise<void> {
  const encRefresh = encryptedRefreshToken || safeGetLocal(ENCRYPTED_REFRESH_TOKEN_KEY);
  const currentAccess = accessToken || safeGetLocal(ACCESS_TOKEN_KEY);

  // ล้างข้อมูลในเครื่องและอัปเดต UI ทันทีโดยไม่บล็อกหน้าจอ
  clearLocalSession();
  emit();

  // ส่งคำขอยกเลิกสิทธิ์ไปที่ Cloudflare Worker แบบ Fire-and-forget
  revokeTokensFireAndForget(encRefresh, currentAccess);
}

// ---------------- 5. Bootstrap Session Restoration ----------------
/** เรียกครั้งเดียวตอนเปิดหน้า (หลัง handleOAuthCallbackIfPresent): กู้คืน Session จาก localStorage */
export function initAuth(): AuthState {
  if (!CLIENT_ID_VALID) {
    emit();
    return getAuthState();
  }

  try {
    const rawUser = safeGetLocal(USER_KEY);
    const storedAccess = safeGetLocal(ACCESS_TOKEN_KEY);
    const storedExpires = Number(safeGetLocal(EXPIRES_AT_KEY) ?? '0');
    const storedEncRefresh = safeGetLocal(ENCRYPTED_REFRESH_TOKEN_KEY);

    if (rawUser) {
      const parsed = JSON.parse(rawUser) as Partial<GoogleProfile>;
      if (parsed.email) {
        state.profile = {
          name: parsed.name || parsed.email,
          email: parsed.email,
          picture: parsed.picture || '',
        };
        state.signedIn = true;
        encryptedRefreshToken = storedEncRefresh || null;

        if (storedAccess && Number.isFinite(storedExpires) && storedExpires > Date.now()) {
          accessToken = storedAccess;
          expiresAt = storedExpires;
        } else {
          accessToken = null;
          expiresAt = 0;
        }

        // หากมี encrypted_refresh_token อยู่ ระบบจะต่ออายุเบื้องหลังอัตโนมัติโดยไม่ต้องกดเชื่อมต่อใหม่
        state.needsReconnect = !encryptedRefreshToken && !hasValidToken();
        if (encryptedRefreshToken) {
          scheduleProactiveRefresh();
        }
      }
    } else {
      // รองรับผู้ใช้เดิมที่เคยล็อกอินผ่าน GIS ก่อนอัปเกรด ให้เห็นแถบกดเชื่อมต่อใหม่ 1 ครั้ง
      const legacyRaw = safeGetLocal(LEGACY_PROFILE_KEY);
      if (legacyRaw) {
        const saved = JSON.parse(legacyRaw) as { profile?: GoogleProfile; connected?: boolean };
        if (saved.connected && saved.profile?.email) {
          state.profile = saved.profile;
          state.signedIn = true;
          state.needsReconnect = true;
        }
      }
    }
  } catch {
    /* corrupted storage -> ignore */
  }

  emit();
  return getAuthState();
}
