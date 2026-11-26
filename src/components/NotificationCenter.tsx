import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AppAlert, AppSection } from '../types';

export type BrowserPushPermission = NotificationPermission | 'unsupported';

export interface ToastItem {
  uid: string;
  alertId: string;
  severity: AppAlert['severity'];
  category: AppAlert['category'];
  title: string;
  detail: string;
  targetSection: AppSection;
  createdAt: number;
}

const PUSH_PREF_KEY = 'equigestao_push_enabled';
const CRITICAL_CATEGORIES = new Set<AppAlert['category']>([
  'GTA',
  'SAUDE',
  'ESTOQUE',
  'FINANCEIRO',
  'REPRODUCAO',
]);

function getBrowserPermission(): BrowserPushPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function readStoredPushPref(permission: BrowserPushPermission): boolean {
  if (permission !== 'granted') return false;
  try {
    const raw = window.localStorage.getItem(PUSH_PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function useAlertNotifications({
  orgId,
  orgName,
  alerts,
  dataLoaded,
  onNavigate,
}: {
  orgId: string | null;
  orgName: string;
  alerts: AppAlert[];
  dataLoaded: boolean;
  onNavigate: (section: AppSection) => void;
}) {
  const [permission, setPermission] = useState<BrowserPushPermission>(() =>
    getBrowserPermission(),
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(() =>
    readStoredPushPref(getBrowserPermission()),
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const seenSignaturesRef = useRef<Set<string>>(new Set());
  const hydratedOrgRef = useRef<string | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((uid: string) => {
    const timer = timersRef.current.get(uid);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(uid);
    }
    setToasts((prev) => prev.filter((t) => t.uid !== uid));
  }, []);

  const pushToast = useCallback(
    (item: Omit<ToastItem, 'uid' | 'createdAt'>, durationMs = 7500) => {
      const uid = `${item.alertId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const full: ToastItem = { ...item, uid, createdAt: Date.now() };
      setToasts((prev) => [full, ...prev.filter((t) => t.alertId !== item.alertId)].slice(0, 4));

      const timer = window.setTimeout(() => {
        timersRef.current.delete(uid);
        setToasts((prev) => prev.filter((t) => t.uid !== uid));
      }, durationMs);
      timersRef.current.set(uid, timer);
    },
    [],
  );

  const sendBrowserNotification = useCallback(
    (title: string, body: string, tag: string, targetSection: AppSection) => {
      if (!pushEnabled || typeof window === 'undefined' || !('Notification' in window)) {
        return;
      }
      if (Notification.permission !== 'granted') return;

      try {
        const notif = new Notification(title, {
          body,
          tag,
          requireInteraction: false,
        });
        notif.onclick = () => {
          try {
            window.focus();
          } catch {
            // ignore focus restrictions inside iframes
          }
          onNavigate(targetSection);
          notif.close();
        };
      } catch {
        // Fallback silently when browser/iframe environment restricts Notification constructor
      }
    },
    [pushEnabled, onNavigate],
  );

  // Sync permission if user changes it externally in browser settings
  useEffect(() => {
    const syncPerm = () => {
      const p = getBrowserPermission();
      setPermission(p);
      if (p !== 'granted') {
        setPushEnabled(false);
      }
    };
    window.addEventListener('focus', syncPerm);
    return () => window.removeEventListener('focus', syncPerm);
  }, []);

  // Clear timers on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Reset tracking when switching organization
  useEffect(() => {
    seenSignaturesRef.current.clear();
    hydratedOrgRef.current = null;
    setToasts([]);
  }, [orgId]);

  // Watch real-time Firestore alerts and emit toast + browser push for critical/warning events
  useEffect(() => {
    if (!orgId || !dataLoaded) return;

    const trackedAlerts = alerts.filter(
      (a) => a.severity === 'CRITICO' || (a.severity === 'ATENCAO' && CRITICAL_CATEGORIES.has(a.category)),
    );

    if (hydratedOrgRef.current !== orgId) {
      hydratedOrgRef.current = orgId;
      trackedAlerts.forEach((a) => {
        seenSignaturesRef.current.add(`${orgId}:${a.id}:${a.severity}`);
      });

      const initialCritical = trackedAlerts.filter(
        (a) => a.severity === 'CRITICO' && CRITICAL_CATEGORIES.has(a.category),
      );

      if (initialCritical.length > 0) {
        const preview = initialCritical.slice(0, 2);
        preview.forEach((a) => {
          pushToast({
            alertId: a.id,
            severity: a.severity,
            category: a.category,
            title: a.title,
            detail: a.detail,
            targetSection: a.targetSection,
          });
        });

        if (initialCritical.length > 2) {
          pushToast({
            alertId: `summary_${orgId}`,
            severity: 'CRITICO',
            category: initialCritical[0].category,
            title: `${initialCritical.length} alertas críticos ativos em ${orgName}`,
            detail: 'Verifique saúde/GTA, estoque mínimo e pendências financeiras no painel.',
            targetSection: 'dashboard',
          });
        }

        if (pushEnabled && permission === 'granted') {
          const first = initialCritical[0];
          const extra =
            initialCritical.length > 1
              ? ` (+${initialCritical.length - 1} outro(s) alerta(s) crítico(s))`
              : '';
          sendBrowserNotification(
            `EquiGestão Pro · ${first.category}`,
            `${first.title}${extra}`,
            `equigestao_init_${orgId}`,
            first.targetSection,
          );
        }
      }
      return;
    }

    // Real-time delta after initial hydration
    trackedAlerts.forEach((a) => {
      const sig = `${orgId}:${a.id}:${a.severity}`;
      if (seenSignaturesRef.current.has(sig)) return;
      seenSignaturesRef.current.add(sig);

      pushToast({
        alertId: a.id,
        severity: a.severity,
        category: a.category,
        title: a.title,
        detail: a.detail,
        targetSection: a.targetSection,
      });

      sendBrowserNotification(
        `EquiGestão Pro · Alerta ${a.category}`,
        `${a.title} — ${a.detail}`,
        sig,
        a.targetSection,
      );
    });
  }, [orgId, orgName, alerts, dataLoaded, pushToast, sendBrowserNotification, pushEnabled, permission]);

  const requestPushPermission = useCallback(async () => {
    const current = getBrowserPermission();
    setPermission(current);

    if (current === 'unsupported') {
      pushToast({
        alertId: 'push_unsupported',
        severity: 'ATENCAO',
        category: 'SAUDE',
        title: 'Notificações do navegador indisponíveis',
        detail: 'Este navegador ou ambiente não suporta a API de Notificações. Alertas toast continuam ativos no app.',
        targetSection: 'dashboard',
      });
      return;
    }

    let result: BrowserPushPermission = current;
    if (current === 'default') {
      try {
        result = await Notification.requestPermission();
      } catch {
        result = getBrowserPermission();
      }
    }

    setPermission(result);

    if (result === 'granted') {
      setPushEnabled(true);
      try {
        window.localStorage.setItem(PUSH_PREF_KEY, 'true');
      } catch {
        // ignore storage restrictions
      }
      pushToast({
        alertId: 'push_enabled_ok',
        severity: 'INFO',
        category: 'SAUDE',
        title: 'Notificações push ativadas',
        detail: 'Alertas críticos de saúde/GTA, estoque e financeiro serão notificados em tempo real.',
        targetSection: 'dashboard',
      });

      const criticalTop = alerts.find((a) => a.severity === 'CRITICO');
      if (criticalTop) {
        try {
          const notif = new Notification(`EquiGestão Pro · ${criticalTop.category}`, {
            body: `${criticalTop.title} — ${criticalTop.detail}`,
            tag: `equigestao_activated_${criticalTop.id}`,
          });
          notif.onclick = () => {
            try {
              window.focus();
            } catch {
              // ignore
            }
            onNavigate(criticalTop.targetSection);
            notif.close();
          };
        } catch {
          // ignore if sandbox disallows Notification constructor
        }
      } else {
        try {
          new Notification('EquiGestão Pro', {
            body: 'Monitoramento em tempo real ativado para saúde, estoque e financeiro.',
            tag: 'equigestao_push_test',
          });
        } catch {
          // ignore
        }
      }
    } else if (result === 'denied') {
      setPushEnabled(false);
      try {
        window.localStorage.setItem(PUSH_PREF_KEY, 'false');
      } catch {
        // ignore
      }
      pushToast({
        alertId: 'push_denied',
        severity: 'ATENCAO',
        category: 'SAUDE',
        title: 'Permissão de push bloqueada no navegador',
        detail: 'Libere notificações nas configurações do site no navegador para receber alertas fora da aba.',
        targetSection: 'dashboard',
      });
    }
  }, [alerts, onNavigate, pushToast]);

  const togglePush = useCallback(async () => {
    const current = getBrowserPermission();
    setPermission(current);
    if (current !== 'granted') {
      await requestPushPermission();
      return;
    }
    const next = !pushEnabled;
    setPushEnabled(next);
    try {
      window.localStorage.setItem(PUSH_PREF_KEY, String(next));
    } catch {
      // ignore
    }
    pushToast({
      alertId: `push_toggle_${next}`,
      severity: 'INFO',
      category: 'SAUDE',
      title: next ? 'Notificações push ativadas' : 'Notificações push pausadas',
      detail: next
        ? 'Você receberá alertas do navegador para novos eventos críticos.'
        : 'Alertas continuam visíveis na Central de Alertas e nos toasts do aplicativo.',
      targetSection: 'dashboard',
    });
  }, [pushEnabled, pushToast, requestPushPermission]);

  const notifyCriticalNow = useCallback(() => {
    const relevant = alerts.filter(
      (a) => a.severity === 'CRITICO' || (a.severity === 'ATENCAO' && CRITICAL_CATEGORIES.has(a.category)),
    );

    if (relevant.length === 0) {
      pushToast({
        alertId: 'no_critical_now',
        severity: 'INFO',
        category: 'SAUDE',
        title: 'Tudo em conformidade',
        detail: 'Nenhum alerta crítico de saúde/GTA, estoque ou financeiro pendente no momento.',
        targetSection: 'dashboard',
      });
      if (pushEnabled && permission === 'granted') {
        sendBrowserNotification(
          'EquiGestão Pro · Monitoramento',
          'Nenhum evento crítico pendente em saúde/GTA, estoque ou financeiro.',
          'equigestao_ok_now',
          'dashboard',
        );
      }
      return;
    }

    relevant.slice(0, 3).forEach((a) => {
      pushToast({
        alertId: `${a.id}_manual`,
        severity: a.severity,
        category: a.category,
        title: a.title,
        detail: a.detail,
        targetSection: a.targetSection,
      });
    });

    if (pushEnabled && permission === 'granted') {
      const top = relevant[0];
      sendBrowserNotification(
        `EquiGestão Pro · ${top.category}`,
        `${top.title} — ${top.detail}`,
        `equigestao_manual_${Date.now()}`,
        top.targetSection,
      );
    }
  }, [alerts, permission, pushEnabled, pushToast, sendBrowserNotification]);

  const notifyEvent = useCallback(
    (event: {
      id: string;
      severity: AppAlert['severity'];
      category: AppAlert['category'];
      title: string;
      detail: string;
      targetSection: AppSection;
      sendPush?: boolean;
    }) => {
      pushToast({
        alertId: event.id,
        severity: event.severity,
        category: event.category,
        title: event.title,
        detail: event.detail,
        targetSection: event.targetSection,
      });
      if (event.sendPush !== false && pushEnabled && permission === 'granted') {
        sendBrowserNotification(
          `EquiGestão Pro · ${event.title}`,
          event.detail,
          event.id,
          event.targetSection,
        );
      }
    },
    [permission, pushEnabled, pushToast, sendBrowserNotification],
  );

  const criticalCount = useMemo(
    () => alerts.filter((a) => a.severity === 'CRITICO').length,
    [alerts],
  );

  return {
    permission,
    pushEnabled,
    criticalCount,
    toasts,
    dismissToast,
    togglePush,
    notifyCriticalNow,
    notifyEvent,
  };
}

export function NotificationControls({
  permission,
  pushEnabled,
  criticalCount,
  onTogglePush,
  onNotifyNow,
  compact = false,
}: {
  permission: BrowserPushPermission;
  pushEnabled: boolean;
  criticalCount: number;
  onTogglePush: () => void;
  onNotifyNow: () => void;
  compact?: boolean;
}) {
  const isActive = permission === 'granted' && pushEnabled;
  const isDenied = permission === 'denied';
  const isUnsupported = permission === 'unsupported';

  const Icon = isActive ? BellRing : isDenied || isUnsupported ? BellOff : Bell;
  const label = isActive
    ? 'Push Ativo'
    : isDenied
      ? 'Push Bloqueado'
      : isUnsupported
        ? 'Somente Toast'
        : 'Ativar Alertas Push';

  if (compact) {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onTogglePush}
          title={label}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isActive
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">{label}</span>
        </button>
        {criticalCount > 0 && (
          <button
            type="button"
            onClick={onNotifyNow}
            title="Reenviar alertas críticos"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            {criticalCount} crítico{criticalCount > 1 ? 's' : ''}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={onTogglePush}
        className={`w-full inline-flex items-center justify-between gap-2 py-2 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
          isActive
            ? 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'
            : isDenied
              ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
        }`}
      >
        <span className="inline-flex items-center gap-2 truncate">
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <span className="text-[11px] font-mono tabular-nums opacity-80">
          {isActive ? 'ON' : isDenied ? 'BLOQ' : 'OFF'}
        </span>
      </button>
      <button
        type="button"
        onClick={onNotifyNow}
        className="w-full inline-flex items-center justify-between gap-2 py-1.5 px-3 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
      >
        <span>Disparar alertas críticos</span>
        <span className={`font-mono tabular-nums font-semibold ${criticalCount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
          {criticalCount}
        </span>
      </button>
    </div>
  );
}

const CATEGORY_TITLES: Record<AppAlert['category'], string> = {
  GTA: 'GTA & Sanidade',
  SAUDE: 'Saúde Animal',
  ESTOQUE: 'Estoque Crítico',
  FINANCEIRO: 'Financeiro',
  OCORRENCIA: 'Ocorrência de Baia',
  MANUTENCAO: 'Manutenção',
  REPRODUCAO: 'Reprodução & Partos',
};

export function ToastContainer({
  toasts,
  onDismiss,
  onNavigate,
}: {
  toasts: ToastItem[];
  onDismiss: (uid: string) => void;
  onNavigate: (section: AppSection) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notificações em tempo real"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 w-[calc(100vw-2rem)] sm:w-96 pointer-events-none"
    >
      {toasts.map((toast) => {
        const isCritical = toast.severity === 'CRITICO';
        const isWarn = toast.severity === 'ATENCAO';

        const iconColor = isCritical
          ? 'text-red-700'
          : isWarn
            ? 'text-amber-700'
            : 'text-emerald-700';

        const borderTone = isCritical
          ? 'border-red-200'
          : isWarn
            ? 'border-amber-200'
            : 'border-slate-200';

        const labelColor = isCritical
          ? 'text-red-700'
          : isWarn
            ? 'text-amber-800'
            : 'text-emerald-800';

        const Icon = isCritical ? ShieldAlert : isWarn ? AlertTriangle : CheckCircle2;

        return (
          <div
            key={toast.uid}
            role="status"
            className={`pointer-events-auto bg-white border ${borderTone} rounded-xl shadow-lg p-4 transition-all`}
          >
            <div className="flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[11px] font-semibold uppercase tracking-wider ${labelColor}`}>
                    {CATEGORY_TITLES[toast.category]}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismiss(toast.uid)}
                    aria-label="Fechar notificação"
                    className="p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-sm font-semibold text-slate-900 leading-snug">{toast.title}</p>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">{toast.detail}</p>
                {toast.targetSection !== 'dashboard' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigate(toast.targetSection);
                        onDismiss(toast.uid);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D] hover:underline cursor-pointer"
                    >
                      Abrir módulo
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
