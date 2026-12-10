/**
 * EduPlan AI — PWA Registration & Install Prompt Controller (v6.0 Phase 3.2)
 * ============================================================
 * - ลงทะเบียน Service Worker (`./sw.js`, scope `./`) บน Production Build (GitHub Pages Relative Path)
 * - จับ Event `beforeinstallprompt` เพื่อแสดงปุ่ม "ติดตั้งแอป" บนแถบด้านบนของ index.html และ classroom.html
 * - ซ่อนปุ่มอัตโนมัติเมื่อติดตั้งแล้วหรือกำลังเปิดในโหมด standalone
 * ============================================================
 */

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let pwaInitialized = false;

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/**
 * ซิงก์การแสดงผลและ Event Click ให้ปุ่มติดตั้งแอปทั้งหมดบนหน้า (รองรับ Header ที่ re-render ไดนามิกใน Classroom)
 */
export function syncPwaInstallButtons(): void {
  if (typeof document === 'undefined') return;
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-pwa-install], #btn-pwa-install');
  const canShow = Boolean(deferredInstallPrompt) && !isRunningStandalone();

  buttons.forEach(btn => {
    if (canShow) {
      btn.classList.remove('hidden');
      btn.style.display = '';
    } else {
      btn.classList.add('hidden');
    }

    if (btn.dataset.pwaBound !== '1') {
      btn.dataset.pwaBound = '1';
      btn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        const promptEvt = deferredInstallPrompt;
        try {
          await promptEvt.prompt();
          const choice = await promptEvt.userChoice;
          if (choice.outcome === 'accepted') {
            deferredInstallPrompt = null;
            syncPwaInstallButtons();
          }
        } catch (err) {
          console.warn('[PWA] Install prompt failed:', err);
        }
      });
    }
  });
}

export function initPwaSupport(): void {
  if (typeof window === 'undefined' || pwaInitialized) {
    syncPwaInstallButtons();
    return;
  }
  pwaInitialized = true;

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    syncPwaInstallButtons();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    syncPwaInstallButtons();
  });

  syncPwaInstallButtons();

  // ลงทะเบียน Service Worker เฉพาะบน Production Build เพื่อไม่รบกวน Vite HMR ตอน Dev
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { scope: './' })
        .catch(err => {
          console.warn('[PWA] Service Worker registration failed:', err);
        });
    });
  }
}
