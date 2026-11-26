import type { User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { db, handleFirestoreError, OperationType, storage } from '../firebase';
import type {
  BackupRecord,
  BackupSchedule,
  BackupTriggerType,
  FinancialEntry,
  Horse,
  Organization,
} from '../types';
import { buildFinanceiroCsvBlob, buildPlantelCsvBlob } from '../utils/export';
import { clampStr, currentDateStr, makeId } from '../utils/format';

export const BACKUP_SCHEDULE_DOC_ID = 'semanal';

export const WEEKDAY_LABELS_PT: { value: number; label: string }[] = [
  { value: 0, label: 'Domingo' },
  { value: 1, label: 'Segunda-feira' },
  { value: 2, label: 'Terça-feira' },
  { value: 3, label: 'Quarta-feira' },
  { value: 4, label: 'Quinta-feira' },
  { value: 5, label: 'Sexta-feira' },
  { value: 6, label: 'Sábado' },
];

export function normalizeTimeOfDay(raw: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((raw || '').trim());
  return match ? `${match[1]}:${match[2]}` : '02:00';
}

export function computeNextWeeklyRunMillis(
  dayOfWeek: number,
  timeOfDay: string,
  fromMillis = Date.now(),
): number {
  const safeDay = Math.min(6, Math.max(0, Math.trunc(dayOfWeek)));
  const [hh, mm] = normalizeTimeOfDay(timeOfDay).split(':').map(Number);

  const candidate = new Date(fromMillis);
  candidate.setHours(hh, mm, 0, 0);

  let diffDays = (safeDay - candidate.getDay() + 7) % 7;
  if (diffDays === 0 && candidate.getTime() <= fromMillis) {
    diffDays = 7;
  }
  candidate.setDate(candidate.getDate() + diffDays);
  return Math.trunc(candidate.getTime());
}

export function computeMostRecentSlotMillis(
  dayOfWeek: number,
  timeOfDay: string,
  nowMillis = Date.now(),
): number {
  const safeDay = Math.min(6, Math.max(0, Math.trunc(dayOfWeek)));
  const [hh, mm] = normalizeTimeOfDay(timeOfDay).split(':').map(Number);

  const candidate = new Date(nowMillis);
  candidate.setHours(hh, mm, 0, 0);

  let diffDays = (candidate.getDay() - safeDay + 7) % 7;
  if (diffDays === 0 && candidate.getTime() > nowMillis) {
    diffDays = 7;
  }
  candidate.setDate(candidate.getDate() - diffDays);
  return Math.trunc(candidate.getTime());
}

export async function saveBackupSchedule(
  org: Organization,
  user: User,
  input: {
    enabled: boolean;
    dayOfWeek: number;
    timeOfDay: string;
    includePlantel: boolean;
    includeFinanceiro: boolean;
  },
  existing: BackupSchedule | null,
): Promise<void> {
  const path = `organizacoes/${org.id}/configuracoes_backup/${BACKUP_SCHEDULE_DOC_ID}`;
  const cleanTime = normalizeTimeOfDay(input.timeOfDay);
  const safeDay = Math.min(6, Math.max(0, Math.trunc(input.dayOfWeek)));
  const nextRunMillis = computeNextWeeklyRunMillis(safeDay, cleanTime, Date.now());
  const actorName = clampStr(user.displayName || user.email || 'Administrador', 100);

  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    enabled: Boolean(input.enabled),
    dayOfWeek: safeDay,
    timeOfDay: cleanTime,
    includePlantel: Boolean(input.includePlantel),
    includeFinanceiro: Boolean(input.includeFinanceiro),
    nextRunMillis,
    updatedBy: actorName,
    updatedAt: serverTimestamp(),
  };

  if (existing?.lastRunMillis !== undefined) {
    payload.lastRunMillis = Math.trunc(existing.lastRunMillis);
  }

  try {
    if (existing) {
      await updateDoc(
        doc(db, 'organizacoes', org.id, 'configuracoes_backup', BACKUP_SCHEDULE_DOC_ID),
        {
          enabled: Boolean(input.enabled),
          dayOfWeek: safeDay,
          timeOfDay: cleanTime,
          includePlantel: Boolean(input.includePlantel),
          includeFinanceiro: Boolean(input.includeFinanceiro),
          nextRunMillis,
          updatedBy: actorName,
          updatedAt: serverTimestamp(),
        },
      );
    } else {
      await setDoc(
        doc(db, 'organizacoes', org.id, 'configuracoes_backup', BACKUP_SCHEDULE_DOC_ID),
        {
          ...payload,
          createdAt: serverTimestamp(),
        },
      );
    }
  } catch (error) {
    handleFirestoreError(error, existing ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

function formatStorageErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('storage/unauthorized') || raw.includes('403')) {
    return 'Permissão negada no Firebase Storage. Publique as regras de Storage para liberar backups/{orgId}.';
  }
  if (raw.includes('storage/bucket-not-found') || raw.includes('storage/unknown')) {
    return 'Bucket do Firebase Storage indisponível ou não inicializado no projeto Firebase.';
  }
  return clampStr(raw || 'Falha ao enviar arquivos CSV para o Firebase Storage.', 300);
}

export interface RunBackupResult {
  ok: boolean;
  record: Omit<BackupRecord, 'createdAt' | 'updatedAt'>;
  errorMessage?: string;
}

export async function runCloudBackupToStorage(params: {
  org: Organization;
  user: User;
  horses: Horse[];
  financialEntries: FinancialEntry[];
  triggerType: BackupTriggerType;
  includePlantel: boolean;
  includeFinanceiro: boolean;
  schedule: BackupSchedule | null;
}): Promise<RunBackupResult> {
  const {
    org,
    user,
    horses,
    financialEntries,
    triggerType,
    includePlantel,
    includeFinanceiro,
    schedule,
  } = params;

  const runId = makeId('bkp');
  const nowMillis = Math.trunc(Date.now());
  const dateTag = currentDateStr(new Date(nowMillis));
  const actorName = clampStr(user.displayName || user.email || 'Sistema', 100);

  let plantelPath = '';
  let financeiroPath = '';
  let plantelUrl = '';
  let financeiroUrl = '';
  let totalBytes = 0;
  let errorMessage = '';
  let status: BackupRecord['status'] = 'SUCESSO';

  try {
    if (includePlantel) {
      const { blob, bytes } = buildPlantelCsvBlob(horses);
      plantelPath = clampStr(`backups/${org.id}/${runId}/plantel_${dateTag}.csv`, 300);
      const storageRef = ref(storage, plantelPath);
      await uploadBytes(storageRef, blob, {
        contentType: 'text/csv;charset=utf-8',
        customMetadata: {
          orgId: org.id,
          dataset: 'plantel',
          triggerType,
        },
      });
      plantelUrl = clampStr(await getDownloadURL(storageRef), 1000);
      totalBytes += bytes;
    }

    if (includeFinanceiro) {
      const { blob, bytes } = buildFinanceiroCsvBlob(financialEntries);
      financeiroPath = clampStr(`backups/${org.id}/${runId}/financeiro_${dateTag}.csv`, 300);
      const storageRef = ref(storage, financeiroPath);
      await uploadBytes(storageRef, blob, {
        contentType: 'text/csv;charset=utf-8',
        customMetadata: {
          orgId: org.id,
          dataset: 'financeiro',
          triggerType,
        },
      });
      financeiroUrl = clampStr(await getDownloadURL(storageRef), 1000);
      totalBytes += bytes;
    }
  } catch (err) {
    status = 'ERRO';
    errorMessage = formatStorageErrorMessage(err);
  }

  const recordPayload = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    triggerType,
    status,
    plantelCount: includePlantel ? horses.length : 0,
    financeiroCount: includeFinanceiro ? financialEntries.length : 0,
    plantelPath,
    financeiroPath,
    plantelUrl,
    financeiroUrl,
    totalBytes: Math.trunc(totalBytes),
    executedBy: actorName,
    executedAtMillis: nowMillis,
    errorMessage,
  };

  const historyPath = `organizacoes/${org.id}/historico_backups/${runId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizacoes', org.id, 'historico_backups', runId), {
      ...recordPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (schedule) {
      const nextRunMillis =
        triggerType === 'AGENDADO'
          ? status === 'SUCESSO'
            ? computeNextWeeklyRunMillis(schedule.dayOfWeek, schedule.timeOfDay, nowMillis + 60_000)
            : nowMillis + 6 * 3_600_000
          : schedule.nextRunMillis;

      batch.update(
        doc(db, 'organizacoes', org.id, 'configuracoes_backup', BACKUP_SCHEDULE_DOC_ID),
        {
          lastRunMillis: nowMillis,
          nextRunMillis,
          updatedBy: actorName,
          updatedAt: serverTimestamp(),
        },
      );
    }

    const audId = makeId('aud');
    batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      actionType: triggerType === 'AGENDADO' ? 'BACKUP_SEMANAL_AUTO' : 'BACKUP_MANUAL_STORAGE',
      entityLabel: 'Backup em Nuvem',
      summary: clampStr(
        status === 'SUCESSO'
          ? `Backup CSV salvo no Firebase Storage (${recordPayload.plantelCount} cavalos, ${recordPayload.financeiroCount} lançamentos)`
          : `Falha no backup CSV para Storage: ${errorMessage}`,
        240,
      ),
      actorName,
      actorUid: user.uid,
      reason: triggerType === 'AGENDADO' ? 'Agendamento semanal automático' : 'Disparo manual',
      eventDateMillis: nowMillis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, historyPath);
  }

  return {
    ok: status === 'SUCESSO',
    record: { id: runId, ...recordPayload },
    errorMessage: errorMessage || undefined,
  };
}
