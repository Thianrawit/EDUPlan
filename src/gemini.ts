/**
 * EduPlan AI — Gemini API Client
 * ============================================================
 * Client สำหรับยิงคำขอไปยัง Cloudflare Worker หรือ Google Gemini REST API (BYOK)
 * - รองรับ Tiered AI Architecture (kpa | fast | precision)
 * - Single-Attempt (ตัด Client Retry 100% รวดเร็วฉับไว)
 * - BYOK (Bring Your Own Key) พร้อม Auto-Fallback สู่ Worker เมื่อติด 429
 * - Dynamic Quota Tracking & BYOK Model Inspector
 * - Central Admin System Management (Cloudflare KV)
 * - JSON Sanitizer ป้องกัน JSON แตก
 * ============================================================
 */

import { getWorkerEndpoint, STORAGE_KEYS, ADMIN_PASS_HASH, FAST_MODELS, KPA_MODELS, PRECISION_MODELS } from './config';
import type { ByokModelItem, SystemTierModels } from './types';

export interface GeminiMessage {
  role: 'user' | 'model';
  parts: { text: string }[];
}

export interface GeminiRequest {
  contents: GeminiMessage[];
  systemInstruction?: {
    parts: { text: string }[];
  };
  generationConfig?: {
    temperature?: number;
    topP?: number;
    topK?: number;
    maxOutputTokens?: number;
  };
  mode?: 'kpa' | 'fast' | 'precision';
  prompt?: string;
}

export interface GeminiResponse {
  candidates?: {
    content: {
      parts: { text: string }[];
    };
  }[];
  error?: string;
  _resolvedModel?: string;
  _totalAttempts?: number;
  _generationMode?: string;
  retryAfterSeconds?: number;
}

/** ผลลัพธ์จาก callGemini */
export interface GeminiResult {
  text: string;
  resolvedModel: string;
  totalAttempts: number;
  keyType: 'system_shared' | 'user_byok';
  generationMode: 'kpa' | 'fast' | 'precision';
}

/**
 * คำนวณ SHA-256 Hash ด้วย Web Crypto API
 */
export async function sha256(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text.trim());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Canonical LocalStorage Keys สำหรับ BYOK (Single Source of Truth) */
export const BYOK_STORAGE_KEYS = {
  ENABLED: 'EDUPLAN_BYOK_ENABLED',
  API_KEY: 'EDUPLAN_BYOK_API_KEY',
  VERIFIED: 'EDUPLAN_BYOK_VERIFIED',
} as const;

const LEGACY_BYOK_API_KEY_NAMES = [
  'eduplan_user_api_key',
  'byok_api_key',
  'gemini_api_key',
  'eduplan_api_key',
] as const;

const LEGACY_BYOK_ENABLED_NAMES = [
  'eduplan_use_byok',
  'byok_enabled',
  'use_byok',
] as const;

const LEGACY_BYOK_VERIFIED_NAMES = [
  'eduplan_byok_verified',
  'byok_verified',
] as const;

export interface ByokConfig {
  enabled: boolean;
  apiKey: string;
  verified: boolean;
}

/**
 * ศูนย์กลางอ่านค่า BYOK จาก LocalStorage พร้อม Auto-Migration จาก Key รุ่นเก่าทุกตัว
 */
export function getByokConfig(): ByokConfig {
  try {
    let apiKey = localStorage.getItem(BYOK_STORAGE_KEYS.API_KEY);
    let enabledRaw = localStorage.getItem(BYOK_STORAGE_KEYS.ENABLED);
    let verifiedRaw = localStorage.getItem(BYOK_STORAGE_KEYS.VERIFIED);

    let migratedKey = false;
    let migratedEnabled = false;

    // 1. Auto-Migrate API Key จาก Key เก่าหาก Canonical Key ยังไม่มีค่า
    if (apiKey === null || !apiKey.trim()) {
      for (const legacyKey of LEGACY_BYOK_API_KEY_NAMES) {
        const val = localStorage.getItem(legacyKey);
        if (val && val.trim()) {
          apiKey = val.trim();
          localStorage.setItem(BYOK_STORAGE_KEYS.API_KEY, apiKey);
          migratedKey = true;
          break;
        }
      }
    } else {
      apiKey = apiKey.trim();
    }

    // 2. Auto-Migrate สถานะเปิด/ปิด BYOK จาก Key เก่าหาก Canonical Key ยังไม่มีค่า
    if (enabledRaw === null) {
      for (const legacyEnabled of LEGACY_BYOK_ENABLED_NAMES) {
        const val = localStorage.getItem(legacyEnabled);
        if (val !== null) {
          const normalized = val === 'true' || val === '1' ? 'true' : 'false';
          enabledRaw = normalized;
          localStorage.setItem(BYOK_STORAGE_KEYS.ENABLED, normalized);
          migratedEnabled = true;
          break;
        }
      }
    }

    // 3. Auto-Migrate สถานะ Verified จาก Key เก่า (หรืออนุมานจากคีย์เก่าที่เคยเปิดใช้งานอยู่)
    if (verifiedRaw === null) {
      for (const legacyVer of LEGACY_BYOK_VERIFIED_NAMES) {
        const val = localStorage.getItem(legacyVer);
        if (val !== null) {
          verifiedRaw = val === 'true' || val === '1' ? 'true' : 'false';
          localStorage.setItem(BYOK_STORAGE_KEYS.VERIFIED, verifiedRaw);
          break;
        }
      }
      if (verifiedRaw === null && Boolean(apiKey) && enabledRaw === 'true') {
        verifiedRaw = 'true';
        localStorage.setItem(BYOK_STORAGE_KEYS.VERIFIED, 'true');
      }
    }

    // ล้าง Key เก่าทิ้งหลังย้ายเสร็จ เพื่อไม่ให้คืนชีพกลับมาหลังผู้ใช้กดล้างคีย์
    if (migratedKey || migratedEnabled) {
      for (const k of [...LEGACY_BYOK_API_KEY_NAMES, ...LEGACY_BYOK_ENABLED_NAMES, ...LEGACY_BYOK_VERIFIED_NAMES]) {
        localStorage.removeItem(k);
      }
    }

    return {
      enabled: enabledRaw === 'true',
      apiKey: (apiKey || '').trim(),
      verified: verifiedRaw === 'true',
    };
  } catch {
    return { enabled: false, apiKey: '', verified: false };
  }
}

/**
 * บันทึกค่า BYOK ลง Canonical LocalStorage Keys แบบ Partial (ไม่อัปเดตทับฟิลด์ที่ไม่ได้ส่งมา)
 */
export function saveByokConfig(partial: Partial<ByokConfig>): void {
  try {
    if (partial.apiKey !== undefined) {
      const clean = String(partial.apiKey).trim();
      if (clean) {
        localStorage.setItem(BYOK_STORAGE_KEYS.API_KEY, clean);
      } else {
        localStorage.removeItem(BYOK_STORAGE_KEYS.API_KEY);
      }
      // ล้างคีย์เก่าเพื่อคง Single Source of Truth
      for (const legacyKey of LEGACY_BYOK_API_KEY_NAMES) {
        localStorage.removeItem(legacyKey);
      }
    }
    if (partial.enabled !== undefined) {
      localStorage.setItem(BYOK_STORAGE_KEYS.ENABLED, partial.enabled ? 'true' : 'false');
      for (const legacyEnabled of LEGACY_BYOK_ENABLED_NAMES) {
        localStorage.removeItem(legacyEnabled);
      }
    }
    if (partial.verified !== undefined) {
      localStorage.setItem(BYOK_STORAGE_KEYS.VERIFIED, partial.verified ? 'true' : 'false');
      for (const legacyVer of LEGACY_BYOK_VERIFIED_NAMES) {
        localStorage.removeItem(legacyVer);
      }
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

/**
 * ล้างค่า BYOK ทั้ง Canonical และ Legacy Keys ออกจากเครื่องโดยตั้งใจ
 */
export function clearByokConfig(): void {
  try {
    localStorage.removeItem(BYOK_STORAGE_KEYS.ENABLED);
    localStorage.removeItem(BYOK_STORAGE_KEYS.API_KEY);
    localStorage.removeItem(BYOK_STORAGE_KEYS.VERIFIED);
    for (const k of [...LEGACY_BYOK_API_KEY_NAMES, ...LEGACY_BYOK_ENABLED_NAMES, ...LEGACY_BYOK_VERIFIED_NAMES]) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

/**
 * ดึง API Key ส่วนตัวของผู้ใช้ (BYOK) จากศูนย์กลาง LocalStorage
 */
export function getStoredApiKey(): string {
  return getByokConfig().apiKey;
}

/**
 * ตรวจสอบว่าผู้ใช้เปิดใช้งาน BYOK หรือไม่จากศูนย์กลาง LocalStorage
 */
export function isByokEnabled(): boolean {
  return getByokConfig().enabled;
}

/**
 * บันทึกค่า BYOK ลง LocalStorage (Backward-Compatible Wrapper)
 */
export function setStoredApiKey(key: string, enabled: boolean): void {
  saveByokConfig({ apiKey: key, enabled });
}

/**
 * คำสำคัญของโมเดลที่ไม่เกี่ยวข้องกับงานสร้างข้อความ (Text-out) หรือการศึกษา
 * (เช่น embedding, imagen, aqa, learnlm, medlm, robotics, computer-use, realtime, audio, live เป็นต้น)
 */
const EXCLUDED_MODEL_KEYWORDS = [
  'robotics',
  'computer-use',
  'embedding',
  'embed',
  'imagen',
  'aqa',
  'realtime',
  'audio',
  'live',
  'medlm',
  'learnlm',
  'vision',
  'veo',
  'tts',
  'whisper',
  'image',
];

/**
 * ดึงและกรองเฉพาะรายชื่อโมเดล Text-out จาก Google Gemini API ด้วย API Key ส่วนตัวอย่างเข้มงวด
 */
export async function fetchTextOutModels(apiKey: string): Promise<ByokModelItem[]> {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) return [];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`
  );

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const data = await res.json();
  const models: any[] = data.models || [];

  return models
    .filter(m => {
      // 1. supportedGenerationMethods ต้องมี generateContent เท่านั้น (ตัด embedContent และอื่นๆ)
      const methods: string[] = m.supportedGenerationMethods || [];
      const hasGenerateContent = methods.some(method =>
        method.toLowerCase().includes('generatecontent')
      );
      if (!hasGenerateContent) return false;

      // 2. ชื่อโมเดลต้องขึ้นต้นด้วยหรือมีคำว่า gemini-
      const rawName: string = (m.name || '').toLowerCase();
      const cleanId: string = rawName.replace(/^models\//, '').toLowerCase();
      const isGemini = cleanId.startsWith('gemini-') || cleanId.includes('gemini-');
      if (!isGemini) return false;

      // 3. กรองโมเดลที่ไม่เกี่ยวข้องออกอย่างเข้มงวด (Exclude non-text models)
      const isExcluded = EXCLUDED_MODEL_KEYWORDS.some(kw =>
        cleanId.includes(kw) || (m.displayName || '').toLowerCase().includes(kw)
      );
      if (isExcluded) return false;

      return true;
    })
    .map(m => {
      const rawName: string = m.name || '';
      const cleanId = rawName.replace(/^models\//, '');
      return {
        id: cleanId,
        displayName: m.displayName || cleanId,
        status: 'available' as const,
      };
    });
}

/**
 * ทดสอบยิง Tiny Request เพื่อเช็คสถานะโควต้าของโมเดลที่เลือก
 */
export async function testSpecificModel(
  apiKey: string,
  modelId: string
): Promise<'available' | 'limited' | 'error'> {
  const cleanKey = (apiKey || '').trim();
  const cleanModel = (modelId || '').trim().replace(/^models\//, '');
  if (!cleanKey || !cleanModel) return 'error';

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${cleanKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
          generationConfig: { maxOutputTokens: 1 },
        }),
      }
    );

    if (res.ok) {
      return 'available';
    }
    if (res.status === 429) {
      return 'limited';
    }
    return 'error';
  } catch {
    return 'error';
  }
}

/** Dynamic Quota Tracking Subscriptions */
type QuotaLimitedListener = (modelId: string) => void;
const quotaListeners: Set<QuotaLimitedListener> = new Set();

export function onModelQuotaLimited(listener: QuotaLimitedListener): () => void {
  quotaListeners.add(listener);
  return () => quotaListeners.delete(listener);
}

export function markModelQuotaLimited(modelId: string): void {
  const cleanId = (modelId || '').replace(/^models\//, '');
  for (const listener of quotaListeners) {
    try {
      listener(cleanId);
    } catch (err) {
      console.warn('Quota listener error:', err);
    }
  }
}

/**
 * ตรวจสอบความถูกต้องและสถานะโควต้าของ Gemini API Key (BYOK)
 * แยก Error ชั่วคราว (429 / 503 / Network) ออกจากคีย์ไม่ถูกต้อง (400 / 401 / 403) ชัดเจน
 */
export async function validateGeminiApiKey(apiKey: string): Promise<{
  status: 'active' | 'quota_exceeded' | 'transient_error' | 'invalid';
  message: string;
}> {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    return { status: 'invalid', message: 'กรุณากรอก API Key' };
  }

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`
    );

    if (res.ok) {
      return { status: 'active', message: 'บันทึกคีย์ไว้ในเครื่องแล้ว • พร้อมใช้งาน' };
    }

    if (res.status === 429) {
      return {
        status: 'quota_exceeded',
        message: 'โควต้าเต็มชั่วคราว (HTTP 429) — บันทึกคีย์ไว้ในเครื่องแล้ว',
      };
    }

    if (res.status === 503 || res.status >= 500) {
      return {
        status: 'transient_error',
        message: `เซิร์ฟเวอร์ Google หนาแน่นชั่วคราว (HTTP ${res.status}) — บันทึกคีย์ไว้ในเครื่องแล้ว`,
      };
    }

    return {
      status: 'invalid',
      message: `คีย์ไม่ถูกต้องหรือถูกยกเลิก (HTTP ${res.status})`,
    };
  } catch (err: any) {
    return {
      status: 'transient_error',
      message: `ไม่สามารถเชื่อมต่อตรวจสอบได้ชั่วคราว (${err?.message || 'Network error'}) — บันทึกคีย์ไว้ในเครื่องแล้ว`,
    };
  }
}

/**
 * ทำความสะอาด String ที่ได้จาก AI ก่อนสั่ง JSON.parse()
 * ป้องกัน Markdown Backticks (```json ... ```) และตัวอักษรส่วนเกิน
 */
export function sanitizeJsonString(raw: string): string {
  if (!raw) return '{}';
  let text = raw.trim();

  // 1. ตัด markdown code block wrapper ```json ... ```
  const mdMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (mdMatch) {
    text = mdMatch[1].trim();
  } else {
    // กำจัดกรณีมี ``` เปิดหรือปิดโดดๆ
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  }

  // 2. ดึงเฉพาะก้อน JSON Object { ... } ตัวนอกสุด
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    text = text.substring(firstBrace, lastBrace + 1);
  }

  return text.trim();
}

const MODEL_DISCOVERY_TTL_MS = 10 * 60_000;
const discoveredModelsCache = new Map<string, { models: ByokModelItem[]; fetchedAt: number }>();
const dead404ModelsCache = new Map<string, Set<string>>();

const FAST_PRIORITY_ORDER = [
  'gemini-3.5-flash',
  'gemini-3-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-latest',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-2.0-flash',
  'gemini-1.5-flash',
];

function rankFastModelId(id: string): number {
  const lower = id.toLowerCase();
  const exactIdx = FAST_PRIORITY_ORDER.indexOf(lower);
  if (exactIdx !== -1) return exactIdx;
  if (lower.includes('3.5') && lower.includes('flash') && !lower.includes('lite')) return 20;
  if (lower.includes('3') && lower.includes('flash') && !lower.includes('lite')) return 25;
  if (lower.includes('2.5') && lower.includes('flash') && !lower.includes('lite')) return 30;
  if (lower.includes('flash-lite') || lower.includes('flash') && lower.includes('lite')) return 40;
  if (lower.includes('flash') && !lower.includes('exp')) return 50;
  return 60;
}

/**
 * ค้นหาและแคชรายชื่อโมเดลที่ API Key นี้รองรับจริงจาก Google Generative Language API (/v1beta/models)
 * ป้องกันการวนเรียกโมเดลที่ถูก Google ปลดระวางหรือติด HTTP 404
 */
async function discoverModelsForKey(
  userKey: string,
  mode: 'kpa' | 'fast' | 'precision'
): Promise<string[]> {
  try {
    const cached = discoveredModelsCache.get(userKey);
    let list: ByokModelItem[];
    if (cached && Date.now() - cached.fetchedAt < MODEL_DISCOVERY_TTL_MS) {
      list = cached.models;
    } else {
      list = await fetchTextOutModels(userKey);
      if (list.length > 0) {
        discoveredModelsCache.set(userKey, { models: list, fetchedAt: Date.now() });
      }
    }

    const filtered = list
      .map(m => m.id.replace(/^models\//, '').trim())
      .filter(id => {
        const lower = id.toLowerCase();
        if (lower.includes('thinking')) return false;
        if (mode === 'fast' || mode === 'kpa') {
          // โหมดด่วนต้องใช้โมเดลตระกูล flash เท่านั้น (ไม่ปน pro)
          return lower.includes('flash') && !lower.includes('pro');
        }
        return lower.includes('flash') || lower.includes('pro');
      });

    filtered.sort((a, b) => rankFastModelId(a) - rankFastModelId(b));
    return filtered;
  } catch {
    return [];
  }
}

/**
 * ส่ง Request ตรงไปยัง Google Gemini REST API โดยใช้ BYOK
 */
async function callGeminiDirectBYOK(
  userKey: string,
  prompt: string,
  systemInstruction?: string,
  maxTokens: number = 8192,
  mode: 'kpa' | 'fast' | 'precision' = 'fast',
  responseMimeType?: string
): Promise<GeminiResult> {
  const cleanKey = (userKey || '').trim();
  const candidateModels: string[] = [];

  // 1. ตรวจสอบการตั้งค่าโมเดลส่วนตัวของผู้ใช้จาก LocalStorage (eduplan_user_byok_tiers)
  try {
    const savedTiersRaw = localStorage.getItem(STORAGE_KEYS.USER_BYOK_TIERS);
    if (savedTiersRaw) {
      const savedTiers = JSON.parse(savedTiersRaw);
      if (savedTiers && Array.isArray(savedTiers[mode])) {
        for (const m of savedTiers[mode]) {
          const clean = (m || '').trim().replace(/^models\//, '');
          if (clean && !candidateModels.includes(clean)) {
            candidateModels.push(clean);
          }
        }
      }
    }
  } catch (err) {
    console.warn('Failed to parse user BYOK tiers:', err);
  }

  // Backward-compatibility: ตรวจสอบ single mapped model เผื่อไว้
  if (candidateModels.length === 0) {
    try {
      const oldMapped = mode === 'precision'
        ? localStorage.getItem(STORAGE_KEYS.BYOK_PRECISION_MODEL)
        : localStorage.getItem(STORAGE_KEYS.BYOK_FAST_MODEL);
      if (oldMapped && oldMapped.trim()) {
        candidateModels.push(oldMapped.trim().replace(/^models\//, ''));
      }
    } catch {}
  }

  // 2. ค้นหาโมเดลจริงที่ Key นี้ใช้งานได้จาก Google API (แคช 10 นาที ช่วยตัดโมเดล 404 ออก)
  const discovered = await discoverModelsForKey(cleanKey, mode);
  for (const dm of discovered) {
    if (!candidateModels.includes(dm)) {
      candidateModels.push(dm);
    }
  }

  // 3. หากยังไม่มีรายการ (เช่น ดึงรายการโมเดลไม่สำเร็จ) ให้เติม Default Candidates ตาม Tier
  if (candidateModels.length === 0) {
    const tierDefaults = mode === 'kpa' ? KPA_MODELS : mode === 'precision' ? PRECISION_MODELS : FAST_MODELS;
    const extraDefaults = [
      ...tierDefaults,
      'gemini-3.5-flash',
      'gemini-flash-latest',
      'gemini-2.5-flash-lite',
      'gemini-2.5-flash',
    ];
    for (const def of extraDefaults) {
      if (!candidateModels.includes(def)) {
        candidateModels.push(def);
      }
    }
  }

  // ข้ามโมเดลที่เคยตอบ 404 สำหรับ Key นี้ในเซสชันปัจจุบัน (ถ้าทุกตัวติด 404 ให้ล้างแคชเพื่อลองใหม่)
  let deadSet = dead404ModelsCache.get(cleanKey);
  if (!deadSet) {
    deadSet = new Set<string>();
    dead404ModelsCache.set(cleanKey, deadSet);
  }
  let activeCandidates = candidateModels.filter(m => !deadSet!.has(m));
  if (activeCandidates.length === 0) {
    deadSet.clear();
    discoveredModelsCache.delete(cleanKey);
    activeCandidates = [...candidateModels];
  }

  const generationConfig: Record<string, any> = {
    temperature: mode === 'kpa' ? 0.2 : 0.7,
    topP: 0.95,
    topK: 40,
    maxOutputTokens: maxTokens,
  };
  if (responseMimeType) {
    generationConfig.responseMimeType = responseMimeType;
  }

  const geminiPayload: any = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    generationConfig,
  };

  if (systemInstruction) {
    geminiPayload.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  let saw429 = false;
  let saw503 = false;
  let sawNetworkError = false;
  let saw404 = false;

  for (const model of activeCandidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiPayload),
      });

      if (response.ok) {
        const data: GeminiResponse = await response.json();
        if (data.candidates && data.candidates.length > 0) {
          const text = data.candidates[0].content.parts.map(p => p.text).join('');
          return {
            text,
            resolvedModel: model,
            totalAttempts: 1,
            keyType: 'user_byok',
            generationMode: mode,
          };
        }
      }

      // หากเจอ 400 หรือ 403 (Invalid Key / Bad Request) ให้หยุดทันทีและแจ้ง Error (ห้ามวนต่อ)
      if (response.status === 400 || response.status === 403) {
        const errorData = await response.json().catch(() => ({}));
        const serverMsg = (errorData as any)?.error?.message || `BYOK Error (HTTP ${response.status})`;
        const fatalErr = new Error(serverMsg);
        (fatalErr as any).isFatal = true;
        throw fatalErr;
      }

      // หากเจอ 429 ให้ mark status ใน Dynamic Quota Tracker และลองโมเดลถัดไป
      if (response.status === 429) {
        saw429 = true;
        markModelQuotaLimited(model);
        console.warn(`[BYOK] Model ${model} returned 429, trying next candidate in waterfall...`);
        continue;
      }

      // หากเจอ 503 (Server Overloaded ชั่วคราว) ให้ลองโมเดลถัดไปโดยไม่ให้ 404 มาทับสถานะ 503
      if (response.status === 503) {
        saw503 = true;
        console.warn(`[BYOK] Model ${model} returned 503 (overloaded), trying next candidate...`);
        continue;
      }

      // หากเจอ 404 ให้จำไว้ว่าโมเดลนี้ไม่มีบน Key นี้ในเซสชันนี้แล้วข้ามทันที
      if (response.status === 404) {
        saw404 = true;
        deadSet.add(model);
        continue;
      }

      // สถานะอื่นๆ ที่ไม่คาดคิด ให้หยุดทันทีและแจ้ง Error
      const otherErrJson = await response.json().catch(() => ({}));
      const otherMsg = (otherErrJson as any)?.error?.message || `BYOK Error (HTTP ${response.status})`;
      const fatalErr = new Error(otherMsg);
      (fatalErr as any).isFatal = true;
      throw fatalErr;
    } catch (err: any) {
      if ((err as any)?.isFatal) {
        throw err;
      }
      // เกิด Network Error / ERR_NAME_NOT_RESOLVED / ERR_CONNECTION_CLOSED
      sawNetworkError = true;
    }
  }

  // จัดลำดับสาเหตุที่แท้จริง (ไม่ให้ 404 ของโมเดลสำรองมาทับ 503 / 429 / Network Error)
  if (saw503) {
    const busyErr = new Error('เซิร์ฟเวอร์ Google Gemini หนาแน่นชั่วคราว (HTTP 503)');
    (busyErr as any).status = 503;
    (busyErr as any).isTransient = true;
    throw busyErr;
  }

  if (saw429) {
    const rateErr = new Error('BYOK_429');
    (rateErr as any).status = 429;
    (rateErr as any).isTransient = true;
    throw rateErr;
  }

  if (sawNetworkError) {
    const netErr = new Error('การเชื่อมต่อ Google Gemini API ขัดข้องชั่วคราว (โปรดตรวจสอบอินเทอร์เน็ต/DNS)');
    (netErr as any).isTransientNetwork = true;
    (netErr as any).isTransient = true;
    throw netErr;
  }

  if (saw404) {
    discoveredModelsCache.delete(cleanKey);
    const notFoundErr = new Error('ไม่พบโมเดลโหมดด่วนที่ใช้งานได้กับ API Key นี้ (HTTP 404)');
    (notFoundErr as any).status = 404;
    throw notFoundErr;
  }

  throw new Error('ไม่สามารถเรียกใช้งานโมเดล Google Gemini ได้ในขณะนี้');
}

/**
 * เรียกใช้ Gemini AI เฉพาะ BYOK โหมดด่วน (Fast Mode Only) โดยไม่ผ่าน Cloudflare Worker เด็ดขาด
 * ใช้สำหรับฟีเจอร์วิเคราะห์โครงสร้างรายวิชา (.docx) และสร้างแผนแบบชุด (Batch Generator)
 */
export async function callGeminiByokFastOnly(
  prompt: string,
  systemInstruction?: string,
  maxTokens: number = 8192,
  responseMimeType?: string
): Promise<GeminiResult> {
  const byok = getByokConfig();
  const userKey = byok.apiKey;
  const byokActive = byok.enabled && Boolean(userKey);
  if (!byokActive) {
    const err = new Error('ต้องเปิดใช้งาน Gemini API Key ส่วนตัว (BYOK) ก่อนใช้งานฟีเจอร์นี้');
    (err as any).code = 'BYOK_REQUIRED';
    throw err;
  }
  try {
    return await callGeminiDirectBYOK(userKey, prompt, systemInstruction, maxTokens, 'fast', responseMimeType);
  } catch (err: any) {
    // หากติดเนื่องจาก responseMimeType ไม่รองรับในบางโมเดลเก่า ให้ลองอีกครั้งโดยไม่ใส่ responseMimeType
    if (responseMimeType && err?.isFatal && /responseMimeType|mime/i.test(String(err?.message || ''))) {
      return await callGeminiDirectBYOK(userKey, prompt, systemInstruction, maxTokens, 'fast');
    }
    throw err;
  }
}

/**
 * ฟังก์ชันหลักในการเรียกใช้ Gemini AI
 * - Single-Attempt (ไม่หน่วงเวลา Client Retry)
 * - สลับอัตโนมัติระหว่าง BYOK และ Cloudflare Worker
 *
 * @param prompt ข้อความ Prompt
 * @param systemInstruction คำสั่งระบบ
 * @param maxTokens จำนวน Token สูงสุด
 * @param mode ระดับโมเดล ('kpa' | 'fast' | 'precision')
 */
export async function callGemini(
  prompt: string,
  systemInstruction?: string,
  maxTokens: number = 8192,
  mode: 'kpa' | 'fast' | 'precision' = 'fast'
): Promise<GeminiResult> {
  const byok = getByokConfig();
  const userKey = byok.apiKey;
  const byokActive = byok.enabled && Boolean(userKey);

  // 1. หากผู้ใช้เปิด BYOK ให้ยิงตรงก่อน
  if (byokActive) {
    try {
      return await callGeminiDirectBYOK(userKey, prompt, systemInstruction, maxTokens, mode);
    } catch (byokErr: any) {
      if ((byokErr as any)?.isFatal) {
        // หากเจอ 400 หรือ 403 ให้หยุดทันทีและแจ้ง Error (ห้ามวนต่อ / ไม่ต้อง fallback)
        throw byokErr;
      }
      console.warn('[Gemini Client] BYOK call failed or quota exceeded. Falling back to shared worker proxy...', byokErr);
      // Auto-fallback ไปที่ Worker กลางด้านล่าง
    }
  }

  // 2. ยิงไปยัง Cloudflare Worker ส่วนกลาง (Single-Attempt)
  const endpoint = getWorkerEndpoint();
  const requestBody: GeminiRequest = {
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    mode,
    prompt,
    generationConfig: {
      temperature: mode === 'kpa' ? 0.2 : 0.7,
      topP: 0.95,
      topK: 40,
      maxOutputTokens: maxTokens,
    },
  };

  if (systemInstruction) {
    requestBody.systemInstruction = {
      parts: [{ text: systemInstruction }],
    };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });
  } catch (netErr: any) {
    throw new Error(
      `ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ระบบได้ (${netErr?.message || 'Network Error'})\n` +
      `กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตของท่าน`
    );
  }

  if (response.status === 429) {
    const errorData = await response.json().catch(() => ({})) as GeminiResponse;
    const serverMsg = errorData.error || 'โควต้าระบบส่วนกลางกำลังถูกใช้งานพร้อมกันจำนวนมาก';
    throw new Error(serverMsg);
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const serverMsg = (errorData as { error?: string }).error;
    throw new Error(
      serverMsg || `เกิดข้อผิดพลาดจากเซิร์ฟเวอร์ (HTTP ${response.status} ${response.statusText})`
    );
  }

  const data: GeminiResponse = await response.json();

  if (data.error) {
    throw new Error(data.error);
  }

  if (!data.candidates || data.candidates.length === 0) {
    throw new Error('ไม่ได้รับการตอบกลับจาก AI กรุณาลองใหม่อีกครั้ง');
  }

  const resolvedModel =
    data._resolvedModel ||
    response.headers.get('X-Resolved-Model') ||
    'gemini-flash';

  const totalAttempts = data._totalAttempts || 1;

  return {
    text: data.candidates[0].content.parts.map(p => p.text).join(''),
    resolvedModel,
    totalAttempts,
    keyType: 'system_shared',
    generationMode: mode,
  };
}

/**
 * ส่งคำขอปรับปรุงแผนเดิม (Refinement)
 */
export async function refineWithGemini(
  currentPlan: string,
  instruction: string,
  systemInstruction?: string,
  mode: 'fast' | 'precision' = 'fast'
): Promise<GeminiResult> {
  const combinedPrompt = `
## แผนการจัดการเรียนรู้ปัจจุบัน:
${currentPlan}

## คำสั่งปรับปรุง:
${instruction}

กรุณาปรับปรุงแผนการจัดการเรียนรู้ตามคำสั่งข้างต้น โดยคงโครงสร้างเดิมไว้ แก้ไขเฉพาะส่วนที่ระบุ และส่งกลับแผนทั้งหมดที่ปรับปรุงแล้ว
`.trim();

  return callGemini(combinedPrompt, systemInstruction, 8192, mode);
}

// ============================================================
// ADMIN API CLIENT (Cloudflare KV Central Management)
// ============================================================

/**
 * ดึงการตั้งค่าโมเดลระบบสากลจาก Worker ผ่าน KV
 */
export async function fetchAdminConfig(endpoint?: string): Promise<{ success: boolean; tiers: SystemTierModels }> {
  const base = (endpoint || getWorkerEndpoint()).replace(/\/+$/, '');
  const url = `${base}/api/admin/config`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as any)?.error || `HTTP ${res.status}`);
  }

  return await res.json();
}

/**
 * บันทึกการตั้งค่าโมเดลระบบสากลลง Cloudflare KV
 */
export async function saveAdminConfig(
  token: string,
  newTiers: SystemTierModels,
  endpoint?: string
): Promise<{ success: boolean; message: string }> {
  const base = (endpoint || getWorkerEndpoint()).replace(/\/+$/, '');
  const url = `${base}/api/admin/config`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Token': token,
    },
    body: JSON.stringify({
      adminToken: token,
      newTiers,
    }),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as any)?.error || `HTTP ${res.status}`);
  }

  return await res.json();
}

/**
 * คืนค่าโมเดลระบบเริ่มต้นตาม Worker (ลบค่าจาก KV)
 */
export async function resetAdminConfig(
  token: string,
  endpoint?: string
): Promise<{ success: boolean; message: string; tiers: SystemTierModels }> {
  const base = (endpoint || getWorkerEndpoint()).replace(/\/+$/, '');
  const url = `${base}/api/admin/reset`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Token': token,
    },
    body: JSON.stringify({
      adminToken: token,
    }),
  });

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as any)?.error || `HTTP ${res.status}`);
  }

  return await res.json();
}
