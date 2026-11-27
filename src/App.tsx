import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  Award,
  ClipboardList,
  CloudUpload,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Shield,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { AuthLoginScreen, OrgOnboardingScreen } from './components/AuthAndOrgGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  NotificationControls,
  ToastContainer,
  useAlertNotifications,
} from './components/NotificationCenter';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { BackupsView } from './components/sections/BackupsView';
import { ClientesPensaoView } from './components/sections/ClientesPensaoView';
import { DashboardView } from './components/sections/DashboardView';
import { EquipeAuditoriaView } from './components/sections/EquipeAuditoriaView';
import { EstoqueTratoView } from './components/sections/EstoqueTratoView';
import { FinanceiroView } from './components/sections/FinanceiroView';
import { OcorrenciasManutencaoView } from './components/sections/OcorrenciasManutencaoView';
import { PlantelView } from './components/sections/PlantelView';
import { ReproducaoView } from './components/sections/ReproducaoView';
import { SaudeGtaView } from './components/sections/SaudeGtaView';
import { TreinosView } from './components/sections/TreinosView';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { computeMostRecentSlotMillis, runCloudBackupToStorage } from './services/backupService';
import { ensureUserProfile, getOfflineIncidents, removeOfflineIncidentItem, saveIncident } from './services/firestoreService';
import { dispatchWhatsAppReminder } from './services/whatsappService';
import type {
  AppAlert,
  AppSection,
  AuditLogEntry,
  BackupRecord,
  BackupSchedule,
  BoardingClient,
  DietPlan,
  FeedItem,
  FeedLog,
  FinancialEntry,
  HealthRecord,
  Horse,
  HorseMovement,
  MaintenanceTask,
  Organization,
  ReproductionRecord,
  StableIncident,
  TeamMember,
  TrainingRecord,
  TrainingScheduleConfig,
  UserProfile,
  WhatsAppReminder,
} from './types';
import { daysUntil, formatCurrency, formatDate, ORG_TYPE_LABELS, ROLE_LABELS } from './utils/format';

function EquiGestaoShell() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [orgsLoaded, setOrgsLoaded] = useState(false);

  const [section, setSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Tenant collections
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [horses, setHorses] = useState<Horse[]>([]);
  const [healthRecords, setHealthRecords] = useState<HealthRecord[]>([]);
  const [feedItems, setFeedItems] = useState<FeedItem[]>([]);
  const [diets, setDiets] = useState<DietPlan[]>([]);
  const [feedLogs, setFeedLogs] = useState<FeedLog[]>([]);
  const [reproRecords, setReproRecords] = useState<ReproductionRecord[]>([]);
  const [trainingRecords, setTrainingRecords] = useState<TrainingRecord[]>([]);
  const [incidents, setIncidents] = useState<StableIncident[]>([]);
  const [movements, setMovements] = useState<HorseMovement[]>([]);
  const [maintenanceTasks, setMaintenanceTasks] = useState<MaintenanceTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [financialEntries, setFinancialEntries] = useState<FinancialEntry[]>([]);
  const [clients, setClients] = useState<BoardingClient[]>([]);
  const [backupSchedule, setBackupSchedule] = useState<BackupSchedule | null>(null);
  const [backupHistory, setBackupHistory] = useState<BackupRecord[]>([]);
  const [whatsappReminders, setWhatsappReminders] = useState<WhatsAppReminder[]>([]);
  const [trainingScheduleConfig, setTrainingScheduleConfig] = useState<TrainingScheduleConfig | null>(null);
  const [hydratedOrgId, setHydratedOrgId] = useState<string | null>(null);
  const [backupReadyOrgId, setBackupReadyOrgId] = useState<string | null>(null);
  const backupInFlightRef = useRef(false);
  const dispatchedReminderIdsRef = useRef<Set<string>>(new Set());
  const waDispatchInFlightRef = useRef(false);

  // 1. Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void ensureUserProfile(firebaseUser);
      } else {
        setProfile(null);
        setOrgs([]);
        setOrgsLoaded(false);
      }
    });
    return unsub;
  }, []);

  // 2. User profile + organizations listener
  useEffect(() => {
    if (!user) return;
    const profilePath = `usuarios/${user.uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'usuarios', user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile({ id: snap.id, ...snap.data() } as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, profilePath),
    );

    const orgsPath = 'organizacoes';
    const orgsQuery = query(collection(db, 'organizacoes'), where('memberUids', 'array-contains', user.uid));
    const unsubOrgs = onSnapshot(
      orgsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Organization));
        setOrgs(list);
        setOrgsLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, orgsPath),
    );

    return () => {
      unsubProfile();
      unsubOrgs();
    };
  }, [user]);

  const activeOrg = useMemo(() => {
    if (orgs.length === 0) return null;
    if (profile?.activeOrgId) {
      const match = orgs.find((o) => o.id === profile.activeOrgId);
      if (match) return match;
    }
    return orgs[0];
  }, [orgs, profile]);

  const canViewFinance = useMemo(() => {
    if (!user || !activeOrg) return false;
    return activeOrg.financeViewerUids.includes(user.uid);
  }, [user, activeOrg]);

  const currentMember = useMemo(() => {
    if (!user) return null;
    return members.find((m) => m.memberUid === user.uid) || null;
  }, [user, members]);

  const isAdmin = useMemo(() => {
    if (!user || !activeOrg) return false;
    return activeOrg.ownerId === user.uid || currentMember?.role === 'ADMIN';
  }, [user, activeOrg, currentMember]);

  // 3. Real-time Firestore sync for active organization collections
  useEffect(() => {
    if (!user || !activeOrg) {
      setMembers([]);
      setHorses([]);
      setHealthRecords([]);
      setFeedItems([]);
      setDiets([]);
      setFeedLogs([]);
      setReproRecords([]);
      setTrainingRecords([]);
      setIncidents([]);
      setMovements([]);
      setMaintenanceTasks([]);
      setAuditLogs([]);
      setFinancialEntries([]);
      setClients([]);
      setBackupSchedule(null);
      setBackupHistory([]);
      setWhatsappReminders([]);
      setHydratedOrgId(null);
      setBackupReadyOrgId(null);
      dispatchedReminderIdsRef.current.clear();
      return;
    }

    const orgId = activeOrg.id;
    const uid = user.uid;
    setHydratedOrgId(null);
    setBackupReadyOrgId(null);
    dispatchedReminderIdsRef.current.clear();

    const requiredCols = new Set(['cavalos', 'registros_saude', 'estoque_insumos', 'ocorrencias', 'manutencao']);
    if (canViewFinance) {
      requiredCols.add('movimentacoes_financeiras');
      requiredCols.add('configuracoes_backup');
    }
    const loadedCols = new Set<string>();
    const markLoaded = (colName: string) => {
      if (requiredCols.has(colName)) {
        loadedCols.add(colName);
        if (loadedCols.size >= requiredCols.size) {
          setHydratedOrgId(orgId);
          if (canViewFinance) {
            setBackupReadyOrgId(orgId);
          }
        }
      }
    };

    const subscribeMemberCol = <T,>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      sortFn?: (a: T, b: T) => number,
    ) => {
      const path = `organizacoes/${orgId}/${colName}`;
      const q = query(collection(db, 'organizacoes', orgId, colName), where('memberUids', 'array-contains', uid));
      return onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as T));
          if (sortFn) rows.sort(sortFn);
          setter(rows);
          markLoaded(colName);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, path),
      );
    };

    const unsubs = [
      subscribeMemberCol<TeamMember>('usuarios', setMembers, (a, b) => a.displayName.localeCompare(b.displayName)),
      subscribeMemberCol<Horse>('cavalos', setHorses, (a, b) => a.name.localeCompare(b.name)),
      subscribeMemberCol<HealthRecord>('registros_saude', setHealthRecords, (a, b) => b.appliedDateMillis - a.appliedDateMillis),
      subscribeMemberCol<FeedItem>('estoque_insumos', setFeedItems, (a, b) => a.name.localeCompare(b.name)),
      subscribeMemberCol<DietPlan>('dietas', setDiets, (a, b) => a.horseName.localeCompare(b.horseName)),
      subscribeMemberCol<FeedLog>('registros_trato', setFeedLogs, (a, b) => b.logDateStr.localeCompare(a.logDateStr)),
      subscribeMemberCol<ReproductionRecord>('reproducao', setReproRecords, (a, b) => b.eventDateMillis - a.eventDateMillis),
      subscribeMemberCol<TrainingRecord>('treinos', setTrainingRecords, (a, b) => b.dateMillis - a.dateMillis),
      subscribeMemberCol<StableIncident>('ocorrencias', setIncidents, (a, b) => Number(a.resolved) - Number(b.resolved)),
      subscribeMemberCol<HorseMovement>('movimentacoes_cavalos', setMovements, (a, b) => b.movementDateMillis - a.movementDateMillis),
      subscribeMemberCol<MaintenanceTask>('manutencao', setMaintenanceTasks),
      subscribeMemberCol<AuditLogEntry>('auditoria', setAuditLogs, (a, b) => b.eventDateMillis - a.eventDateMillis),
      subscribeMemberCol<WhatsAppReminder>('lembretes_whatsapp', setWhatsappReminders, (a, b) => b.scheduledAtMillis - a.scheduledAtMillis),
      onSnapshot(
        query(collection(db, 'organizacoes', orgId, 'configuracoes_treino'), where('memberUids', 'array-contains', uid)),
        (snap) => {
          const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TrainingScheduleConfig));
          const match = rows.find((r) => r.id === 'padrao') || rows[0] || null;
          setTrainingScheduleConfig(match);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `organizacoes/${orgId}/configuracoes_treino`),
      ),
    ];

    if (canViewFinance) {
      const finPath = `organizacoes/${orgId}/movimentacoes_financeiras`;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'organizacoes', orgId, 'movimentacoes_financeiras'),
            where('financeViewerUids', 'array-contains', uid),
          ),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as FinancialEntry));
            rows.sort((a, b) => b.dateMillis - a.dateMillis);
            setFinancialEntries(rows);
            markLoaded('movimentacoes_financeiras');
          },
          (err) => handleFirestoreError(err, OperationType.LIST, finPath),
        ),
      );

      const cliPath = `organizacoes/${orgId}/clientes_pensao`;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'organizacoes', orgId, 'clientes_pensao'),
            where('financeViewerUids', 'array-contains', uid),
          ),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as BoardingClient));
            rows.sort((a, b) => a.name.localeCompare(b.name));
            setClients(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, cliPath),
        ),
      );

      const bkpCfgPath = `organizacoes/${orgId}/configuracoes_backup`;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'organizacoes', orgId, 'configuracoes_backup'),
            where('financeViewerUids', 'array-contains', uid),
          ),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as BackupSchedule));
            const match = rows.find((r) => r.id === 'semanal') || rows[0] || null;
            setBackupSchedule(match);
            markLoaded('configuracoes_backup');
          },
          (err) => handleFirestoreError(err, OperationType.LIST, bkpCfgPath),
        ),
      );

      const bkpHistPath = `organizacoes/${orgId}/historico_backups`;
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'organizacoes', orgId, 'historico_backups'),
            where('financeViewerUids', 'array-contains', uid),
          ),
          (snap) => {
            const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() } as BackupRecord));
            rows.sort((a, b) => b.executedAtMillis - a.executedAtMillis);
            setBackupHistory(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, bkpHistPath),
        ),
      );
    } else {
      setFinancialEntries([]);
      setClients([]);
      setBackupSchedule(null);
      setBackupHistory([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, activeOrg, canViewFinance]);

  // 4. Unified operational alerts (GTA, Health, Stock, Incidents, Maintenance, Finance)
  const alerts = useMemo<AppAlert[]>(() => {
    const list: AppAlert[] = [];

    healthRecords.forEach((r) => {
      const d = daysUntil(r.nextDueDateMillis);
      if (d === null) return;
      const isGta = r.recordType === 'EXAME_AIE' || r.recordType === 'EXAME_MORMO';
      if (d < 0) {
        list.push({
          id: `health_${r.id}`,
          severity: 'CRITICO',
          category: isGta ? 'GTA' : 'SAUDE',
          title: `${r.horseName} — ${r.title} vencido`,
          detail: `Venceu há ${Math.abs(d)} dia(s). ${isGta ? 'Impede emissão de GTA.' : 'Requer aplicação.'}`,
          targetSection: 'saude',
        });
      } else if (d <= 20) {
        list.push({
          id: `health_${r.id}`,
          severity: 'ATENCAO',
          category: isGta ? 'GTA' : 'SAUDE',
          title: `${r.horseName} — ${r.title} vence em ${d}d`,
          detail: isGta ? 'Agendar coleta de sangue para renovação de GTA.' : 'Programar reforço sanitário.',
          targetSection: 'saude',
        });
      }
    });

    feedItems.forEach((i) => {
      if (i.stockQty <= i.minStockQty) {
        list.push({
          id: `stock_${i.id}`,
          severity: i.stockQty <= 0 ? 'CRITICO' : 'ATENCAO',
          category: 'ESTOQUE',
          title: `${i.name} abaixo do mínimo`,
          detail: `Saldo atual: ${i.stockQty} ${i.unit} (mínimo configurado: ${i.minStockQty} ${i.unit}).`,
          targetSection: 'estoque',
        });
      }
    });

    incidents
      .filter((i) => !i.resolved)
      .forEach((i) => {
        list.push({
          id: `inc_${i.id}`,
          severity: i.incidentType === 'MANQUEIRA' ? 'CRITICO' : 'ATENCAO',
          category: 'OCORRENCIA',
          title: `Ocorrência: ${i.horseName}`,
          detail: i.description,
          targetSection: 'ocorrencias',
        });
      });

    maintenanceTasks
      .filter((t) => t.status !== 'RESOLVIDO' && (t.priority === 'URGENTE' || t.priority === 'ALTA'))
      .forEach((t) => {
        list.push({
          id: `mnt_${t.id}`,
          severity: t.priority === 'URGENTE' ? 'CRITICO' : 'ATENCAO',
          category: 'MANUTENCAO',
          title: `Manutenção ${t.priority.toLowerCase()}: ${t.title}`,
          detail: t.description || 'Requer atenção da equipe.',
          targetSection: 'ocorrencias',
        });
      });

    // Automatic foaling alerts from active gestations
    const reproByMare = new Map<string, ReproductionRecord[]>();
    reproRecords.forEach((r) => {
      const bucket = reproByMare.get(r.mareId) || [];
      bucket.push(r);
      reproByMare.set(r.mareId, bucket);
    });
    const gestationDayMs = 86_400_000;
    const gestationTotalDays = 340;
    reproByMare.forEach((mareRecords) => {
      const chronological = [...mareRecords].sort((a, b) => a.eventDateMillis - b.eventDateMillis);
      const startCandidates = chronological.filter(
        (r) =>
          r.eventType === 'INSEMINACAO' ||
          r.eventType === 'TRANSFERENCIA_EMBRIAO' ||
          Boolean(r.expectedFoalingMillis),
      );
      if (startCandidates.length === 0) return;

      const insemOrTe = startCandidates.filter(
        (r) => r.eventType === 'INSEMINACAO' || r.eventType === 'TRANSFERENCIA_EMBRIAO',
      );
      const cycleStartRecord =
        insemOrTe.length > 0 ? insemOrTe[insemOrTe.length - 1] : startCandidates[startCandidates.length - 1];

      const conceptionMillis =
        cycleStartRecord.eventType === 'INSEMINACAO' ||
        cycleStartRecord.eventType === 'TRANSFERENCIA_EMBRIAO'
          ? cycleStartRecord.eventDateMillis
          : (cycleStartRecord.expectedFoalingMillis || cycleStartRecord.eventDateMillis) -
            gestationTotalDays * gestationDayMs;

      const cycleRecords = chronological.filter((r) => r.eventDateMillis >= conceptionMillis);
      if (cycleRecords.some((r) => r.eventType === 'PARTO')) return;

      const latestExpected = [...cycleRecords].reverse().find((r) => Boolean(r.expectedFoalingMillis));
      const expectedFoalingMillis =
        latestExpected?.expectedFoalingMillis || conceptionMillis + gestationTotalDays * gestationDayMs;

      const d = daysUntil(expectedFoalingMillis);
      if (d === null || d > 30) return;

      if (d < 0) {
        list.push({
          id: `repro_${cycleStartRecord.mareId}`,
          severity: 'CRITICO',
          category: 'REPRODUCAO',
          title: `${cycleStartRecord.mareName} — Parto previsto atrasado (${Math.abs(d)}d)`,
          detail: `Data prevista era ${formatDate(expectedFoalingMillis)}. Acompanhar matriz e registrar parto.`,
          targetSection: 'reproducao',
        });
      } else {
        list.push({
          id: `repro_${cycleStartRecord.mareId}`,
          severity: d <= 15 ? 'CRITICO' : 'ATENCAO',
          category: 'REPRODUCAO',
          title: `${cycleStartRecord.mareName} — Parto previsto em ${d}d`,
          detail: `Previsão de parto: ${formatDate(expectedFoalingMillis)}. Preparar piquete maternidade.`,
          targetSection: 'reproducao',
        });
      }
    });

    if (canViewFinance) {
      financialEntries
        .filter((f) => !f.reversed && f.status === 'ATRASADO')
        .forEach((f) => {
          list.push({
            id: `fin_${f.id}`,
            severity: 'CRITICO',
            category: 'FINANCEIRO',
            title: `Lançamento atrasado: ${f.description}`,
            detail: `Valor: ${formatCurrency(f.totalAmount)} · ${f.clientName || f.horseNamesSummary}`,
            targetSection: 'financeiro',
          });
        });
    }

    return list.sort((a, b) => {
      const rank = { CRITICO: 0, ATENCAO: 1, INFO: 2 };
      return rank[a.severity] - rank[b.severity];
    });
  }, [healthRecords, feedItems, incidents, maintenanceTasks, reproRecords, financialEntries, canViewFinance]);

  const {
    permission: pushPermission,
    pushEnabled,
    criticalCount,
    toasts,
    dismissToast,
    togglePush,
    notifyCriticalNow,
    notifyEvent,
  } = useAlertNotifications({
    orgId: activeOrg?.id ?? null,
    orgName: activeOrg?.name ?? '',
    alerts,
    dataLoaded: Boolean(activeOrg && hydratedOrgId === activeOrg.id),
    onNavigate: setSection,
  });

  // 5. Automatic weekly CSV backup scheduler (uploads to Firebase Storage when due)
  useEffect(() => {
    if (
      !user ||
      !activeOrg ||
      !canViewFinance ||
      !backupSchedule?.enabled ||
      backupReadyOrgId !== activeOrg.id
    ) {
      return;
    }

    const checkAndRunWeeklyBackup = async () => {
      if (backupInFlightRef.current) return;
      const now = Date.now();
      const mostRecentSlot = computeMostRecentSlotMillis(
        backupSchedule.dayOfWeek,
        backupSchedule.timeOfDay,
        now,
      );
      const lastRun = backupSchedule.lastRunMillis ?? 0;

      if (now >= backupSchedule.nextRunMillis && lastRun < mostRecentSlot) {
        backupInFlightRef.current = true;
        try {
          const result = await runCloudBackupToStorage({
            org: activeOrg,
            user,
            horses,
            financialEntries,
            triggerType: 'AGENDADO',
            includePlantel: backupSchedule.includePlantel,
            includeFinanceiro: backupSchedule.includeFinanceiro,
            schedule: backupSchedule,
          });
          if (result.ok) {
            notifyEvent({
              id: `auto_bkp_ok_${result.record.id}`,
              severity: 'INFO',
              category: 'FINANCEIRO',
              title: 'Backup semanal automático concluído',
              detail: `${result.record.plantelCount} animais e ${result.record.financeiroCount} lançamentos salvos em CSV no Firebase Storage.`,
              targetSection: 'backups',
            });
          } else {
            notifyEvent({
              id: `auto_bkp_err_${result.record.id}`,
              severity: 'CRITICO',
              category: 'FINANCEIRO',
              title: 'Falha no backup semanal automático',
              detail: result.errorMessage || 'Erro ao enviar arquivos CSV ao Firebase Storage.',
              targetSection: 'backups',
            });
          }
        } catch (err) {
          notifyEvent({
            id: `auto_bkp_exc_${Date.now()}`,
            severity: 'CRITICO',
            category: 'FINANCEIRO',
            title: 'Erro no agendamento de backup',
            detail: err instanceof Error ? err.message : 'Não foi possível concluir o backup semanal.',
            targetSection: 'backups',
          });
        } finally {
          backupInFlightRef.current = false;
        }
      }
    };

    void checkAndRunWeeklyBackup();
    const intervalId = window.setInterval(() => {
      void checkAndRunWeeklyBackup();
    }, 60_000);

    return () => window.clearInterval(intervalId);
  }, [
    user,
    activeOrg,
    canViewFinance,
    backupSchedule,
    backupReadyOrgId,
    horses,
    financialEntries,
    notifyEvent,
  ]);

  // 6. Automatic scheduled WhatsApp reminders dispatcher for vaccines & deworming
  useEffect(() => {
    if (!user || !activeOrg || hydratedOrgId !== activeOrg.id) return;

    const checkDueReminders = async () => {
      if (waDispatchInFlightRef.current) return;
      const now = Date.now();
      const due = whatsappReminders.filter(
        (r) =>
          r.status === 'AGENDADO' &&
          r.scheduledAtMillis <= now &&
          !dispatchedReminderIdsRef.current.has(r.id),
      );
      if (due.length === 0) return;

      waDispatchInFlightRef.current = true;
      try {
        for (const rem of due) {
          dispatchedReminderIdsRef.current.add(rem.id);
          const result = await dispatchWhatsAppReminder(activeOrg, rem);
          if (result.ok) {
            notifyEvent({
              id: `wa_ok_${rem.id}`,
              severity: 'INFO',
              category: 'SAUDE',
              title: `Lembrete WhatsApp enviado: ${rem.horseName}`,
              detail: `${rem.title} enviado para ${rem.recipientName} (${rem.recipientPhone}).`,
              targetSection: 'saude',
            });
          } else {
            notifyEvent({
              id: `wa_err_${rem.id}`,
              severity: 'ATENCAO',
              category: 'SAUDE',
              title: `Lembrete WhatsApp pendente: ${rem.horseName}`,
              detail: result.error || 'Falha no envio automático. Verifique em Saúde & GTA.',
              targetSection: 'saude',
            });
          }
        }
      } finally {
        waDispatchInFlightRef.current = false;
      }
    };

    void checkDueReminders();
    const timerId = window.setInterval(() => {
      void checkDueReminders();
    }, 60_000);

    return () => window.clearInterval(timerId);
  }, [user, activeOrg, hydratedOrgId, whatsappReminders, notifyEvent]);

  // 7. Automatic offline incidents sync with localStorage fallback
  useEffect(() => {
    if (!activeOrg || !user) return;
    const syncOfflineIncidents = async () => {
      if (!navigator.onLine) return;
      const offlineItems = getOfflineIncidents(activeOrg.id);
      if (offlineItems.length === 0) return;

      let synced = 0;
      for (const item of offlineItems) {
        try {
          await saveIncident(activeOrg, user, {
            horse: item.horse,
            incidentType: item.incidentType,
            description: item.description,
            newLocation: item.newLocation,
          });
          removeOfflineIncidentItem(activeOrg.id, item.localId);
          synced++;
        } catch (err) {
          console.warn('[OfflineSync] Failed to sync offline incident:', err);
        }
      }

      if (synced > 0) {
        notifyEvent({
          id: `sync_inc_${Date.now()}`,
          severity: 'INFO',
          category: 'ESTOQUE',
          title: 'Ocorrências offline sincronizadas',
          detail: `${synced} ocorrência(s) registrada(s) offline foram enviadas com sucesso ao Firestore.`,
          targetSection: 'ocorrencias',
        });
      }
    };

    window.addEventListener('online', syncOfflineIncidents);
    void syncOfflineIncidents();

    return () => {
      window.removeEventListener('online', syncOfflineIncidents);
    };
  }, [activeOrg, user, notifyEvent]);

  // Prevent background scroll and gesture propagation when mobile drawer is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
    } else {
      document.body.style.overflow = '';
      document.body.style.touchAction = '';
    }
    return () => {
      document.body.style.overflow = '';
      document.body.style.touchAction = '';
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <p className="text-sm text-slate-500">Carregando EquiGestão Pro...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthLoginScreen />;
  }

  if (!orgsLoaded) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <p className="text-sm text-slate-500">Sincronizando propriedades no Firestore...</p>
      </div>
    );
  }

  if (!activeOrg) {
    return <OrgOnboardingScreen user={user} onDone={() => setSection('dashboard')} />;
  }

  const navItems: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }>; hidden?: boolean }[] = [
    { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
    { id: 'plantel', label: 'Plantel & Dossiês', icon: ClipboardList },
    { id: 'saude', label: 'Saúde & GTA', icon: HeartPulse },
    { id: 'estoque', label: 'Estoque & Trato', icon: Package },
    { id: 'reproducao', label: 'Reprodução', icon: Activity },
    { id: 'treinos', label: 'Treinos & Provas', icon: Award },
    { id: 'ocorrencias', label: 'Baia & Manutenção', icon: Wrench },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet, hidden: !canViewFinance },
    { id: 'clientes', label: 'Clientes Pensão', icon: Users, hidden: !canViewFinance },
    { id: 'backups', label: 'Backup em Nuvem', icon: CloudUpload, hidden: !canViewFinance },
    { id: 'equipe', label: 'Equipe & Auditoria', icon: Shield },
  ];

  const visibleNav = navItems.filter((item) => !item.hidden);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col lg:flex-row w-full max-w-full overflow-x-hidden">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 bg-white border-b border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2.5 w-full max-w-full">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Abrir menu"
            className="p-2 text-slate-700 border border-slate-200 rounded-lg cursor-pointer shrink-0 hover:bg-slate-50"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="font-semibold text-base text-slate-900 truncate" style={{ fontFamily: 'var(--font-display)' }}>
            EquiGestão Pro
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton compact />
          <NotificationControls
            permission={pushPermission}
            pushEnabled={pushEnabled}
            criticalCount={criticalCount}
            onTogglePush={() => void togglePush()}
            onNotifyNow={notifyCriticalNow}
            compact
          />
          <button
            type="button"
            onClick={() => setSection('dashboard')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 px-2.5 py-1.5 border border-slate-200 rounded-lg cursor-pointer"
          >
            <AlertTriangle className={`w-3.5 h-3.5 ${alerts.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`} />
            <span className="font-mono tabular-nums">{alerts.length}</span>
          </button>
        </div>
      </header>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex touch-none">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white border-r border-slate-200 flex flex-col h-full z-10 overscroll-contain shadow-2xl">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <p className="text-lg font-bold text-slate-900" style={{ fontFamily: 'var(--font-display)' }}>
                  EquiGestão Pro
                </p>
                <p className="text-xs text-slate-500 truncate">{activeOrg.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#14532D] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <PWAInstallButton />
              <NotificationControls
                permission={pushPermission}
                pushEnabled={pushEnabled}
                criticalCount={criticalCount}
                onTogglePush={() => void togglePush()}
                onNotifyNow={notifyCriticalNow}
              />
              <div className="text-xs pt-1 border-t border-slate-100">
                <p className="font-semibold text-slate-900 truncate">{user.displayName || user.email}</p>
                <p className="text-slate-500">
                  {currentMember ? ROLE_LABELS[currentMember.role] : 'Administrador'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair da Conta
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="px-5 py-5 border-b border-slate-200">
          <h1 className="text-lg font-bold tracking-tight text-slate-900">EquiGestão Pro</h1>
          <p className="text-xs text-slate-500 mt-1 truncate">
            {activeOrg.name} · {ORG_TYPE_LABELS[activeOrg.type]}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#14532D] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <PWAInstallButton />
          <NotificationControls
            permission={pushPermission}
            pushEnabled={pushEnabled}
            criticalCount={criticalCount}
            onTogglePush={() => void togglePush()}
            onNotifyNow={notifyCriticalNow}
          />
          <div className="text-xs pt-1 border-t border-slate-100">
            <p className="font-semibold text-slate-900 truncate">{user.displayName || user.email}</p>
            <p className="text-slate-500">
              {currentMember ? ROLE_LABELS[currentMember.role] : 'Administrador'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-3 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto overflow-x-hidden">
        {section === 'dashboard' && (
          <DashboardView
            org={activeOrg}
            user={user}
            canViewFinance={canViewFinance}
            horses={horses}
            healthRecords={healthRecords}
            feedItems={feedItems}
            feedLogs={feedLogs}
            financialEntries={financialEntries}
            reproductionRecords={reproRecords}
            incidents={incidents}
            maintenanceTasks={maintenanceTasks}
            alerts={alerts}
            onNavigate={setSection}
          />
        )}
        {section === 'plantel' && (
          <PlantelView
            org={activeOrg}
            user={user}
            canViewFinance={canViewFinance}
            horses={horses}
            clients={clients}
            healthRecords={healthRecords}
            movements={movements}
            diets={diets}
            financialEntries={financialEntries}
          />
        )}
        {section === 'saude' && (
          <SaudeGtaView
            org={activeOrg}
            user={user}
            canViewFinance={canViewFinance}
            horses={horses}
            healthRecords={healthRecords}
            whatsappReminders={whatsappReminders}
          />
        )}
        {section === 'estoque' && (
          <EstoqueTratoView
            org={activeOrg}
            user={user}
            canViewFinance={canViewFinance}
            horses={horses}
            feedItems={feedItems}
            diets={diets}
            feedLogs={feedLogs}
          />
        )}
        {section === 'reproducao' && (
          <ReproducaoView org={activeOrg} horses={horses} records={reproRecords} />
        )}
        {section === 'treinos' && (
          <TreinosView
            org={activeOrg}
            user={user}
            horses={horses}
            records={trainingRecords}
            scheduleConfig={trainingScheduleConfig}
          />
        )}
        {section === 'ocorrencias' && (
          <OcorrenciasManutencaoView
            org={activeOrg}
            user={user}
            horses={horses}
            incidents={[
              ...(activeOrg ? getOfflineIncidents(activeOrg.id).map((off) => ({
                id: off.localId,
                orgId: activeOrg.id,
                ownerId: activeOrg.ownerId,
                memberUids: activeOrg.memberUids,
                horseId: off.horse.id,
                horseName: off.horse.name,
                incidentType: off.incidentType,
                description: `${off.description} [Offline · Pendente de Sincronização]`,
                newLocation: off.newLocation,
                reportedBy: user.displayName || user.email || 'Equipe',
                resolved: false,
                createdAt: off.createdAtMillis,
              } as StableIncident)) : []),
              ...incidents,
            ]}
            tasks={maintenanceTasks}
          />
        )}
        {section === 'financeiro' && canViewFinance && (
          <FinanceiroView
            org={activeOrg}
            user={user}
            horses={horses}
            clients={clients}
            entries={financialEntries}
          />
        )}
        {section === 'clientes' && canViewFinance && (
          <ClientesPensaoView
            org={activeOrg}
            user={user}
            clients={clients}
            horses={horses}
          />
        )}
        {section === 'backups' && canViewFinance && (
          <BackupsView
            org={activeOrg}
            user={user}
            horses={horses}
            financialEntries={financialEntries}
            schedule={backupSchedule}
            history={backupHistory}
            onNotifyEvent={notifyEvent}
          />
        )}
        {section === 'equipe' && (
          <EquipeAuditoriaView
            org={activeOrg}
            orgs={orgs}
            user={user}
            members={members}
            auditLogs={auditLogs}
            isAdmin={isAdmin}
          />
        )}
      </main>
      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} onNavigate={setSection} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <EquiGestaoShell />
    </ErrorBoundary>
  );
}
