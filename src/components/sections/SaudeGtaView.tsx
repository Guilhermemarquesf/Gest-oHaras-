import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  ExternalLink,
  FileCheck2,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  cancelWhatsAppReminder,
  deleteHealthRecord,
  saveHealthRecord,
  saveWhatsAppReminder,
  toggleHealthRecordCompleted,
} from '../../services/firestoreService';
import {
  buildWhatsAppWebUrl,
  dispatchWhatsAppReminder,
  fetchWhatsAppApiStatus,
  normalizeWhatsAppDigits,
  type WhatsAppApiStatus,
} from '../../services/whatsappService';
import type {
  HealthRecord,
  HealthRecordType,
  Horse,
  Organization,
  WhatsAppProcedureType,
  WhatsAppReminder,
} from '../../types';
import { exportTableToPdf, exportToCsv } from '../../utils/export';
import {
  daysUntil,
  formatCurrency,
  formatDate,
  formatDateTime,
  fromInputDate,
  HEALTH_TYPE_LABELS,
  toInputDate,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

function combineDateAndTimeMillis(dateStr: string, timeStr: string, offsetDays = 0): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '08:00').split(':').map(Number);
  if (!y || !m || !d) return Date.now();
  const dt = new Date(y, m - 1, d, Number.isFinite(hh) ? hh : 8, Number.isFinite(mm) ? mm : 0, 0, 0);
  if (offsetDays !== 0) {
    dt.setDate(dt.getDate() + offsetDays);
  }
  return dt.getTime();
}

function buildDefaultWhatsAppMessage(params: {
  orgName: string;
  horseName: string;
  procedureType: WhatsAppProcedureType;
  title: string;
  dueDateStr: string;
  recipientName?: string;
}): string {
  const procLabel = params.procedureType === 'VACINA' ? 'Vacinação' : 'Vermifugação';
  const greeting = params.recipientName?.trim() ? `Olá ${params.recipientName.trim()}, ` : 'Olá, ';
  const dueFormatted = params.dueDateStr ? formatDate(fromInputDate(params.dueDateStr)) : 'data a definir';
  const procTitle = params.title.trim() || procLabel;
  return `${greeting}lembrete sanitário (${params.orgName}): ${procLabel} "${procTitle}" para o animal ${params.horseName || 'do plantel'} prevista para ${dueFormatted}.`;
}

export function SaudeGtaView({
  org,
  user,
  canViewFinance,
  horses,
  healthRecords,
  whatsappReminders,
}: {
  org: Organization;
  user: User;
  canViewFinance: boolean;
  horses: Horse[];
  healthRecords: HealthRecord[];
  whatsappReminders: WhatsAppReminder[];
}) {
  const [typeFilter, setTypeFilter] = useState<'TODOS' | HealthRecordType>('TODOS');
  const [horseFilter, setHorseFilter] = useState<string>('TODOS');
  const [alertFilter, setAlertFilter] = useState<'TODOS' | 'VENCIDOS' | 'PROXIMOS'>('TODOS');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HealthRecord | null>(null);
  const [horseId, setHorseId] = useState('');
  const [recordType, setRecordType] = useState<HealthRecordType>('EXAME_AIE');
  const [title, setTitle] = useState('');
  const [productOrDetail, setProductOrDetail] = useState('');
  const [batch, setBatch] = useState('');
  const [dose, setDose] = useState('');
  const [professional, setProfessional] = useState('');
  const [appliedDate, setAppliedDate] = useState(toInputDate());
  const [nextDueDate, setNextDueDate] = useState('');
  const [cost, setCost] = useState('0');
  const [completed, setCompleted] = useState(true);
  const [notes, setNotes] = useState('');
  const [createExpense, setCreateExpense] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deletingRecord, setDeletingRecord] = useState<HealthRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  // WhatsApp API & reminder state
  const [apiStatus, setApiStatus] = useState<WhatsAppApiStatus>({ configured: false, mode: 'none' });
  const [waFeedback, setWaFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);

  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waHorseId, setWaHorseId] = useState('');
  const [waProcedureType, setWaProcedureType] = useState<WhatsAppProcedureType>('VACINA');
  const [waHealthRecordId, setWaHealthRecordId] = useState('');
  const [waTitle, setWaTitle] = useState('');
  const [waDueDateStr, setWaDueDateStr] = useState('');
  const [waAdvanceMode, setWaAdvanceMode] = useState<'0' | '1' | '3' | '7' | 'CUSTOM'>('3');
  const [waCustomDateStr, setWaCustomDateStr] = useState('');
  const [waSendTime, setWaSendTime] = useState('08:00');
  const [waRecipientName, setWaRecipientName] = useState('');
  const [waRecipientPhone, setWaRecipientPhone] = useState('');
  const [waMessage, setWaMessage] = useState('');
  const [waMessageEdited, setWaMessageEdited] = useState(false);
  const [waSaving, setWaSaving] = useState(false);
  const [waFormError, setWaFormError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void fetchWhatsAppApiStatus().then((status) => {
      if (mounted) setApiStatus(status);
    });
    return () => {
      mounted = false;
    };
  }, [org.id]);

  const vaccineAndDewormingRecords = useMemo(
    () => healthRecords.filter((r) => r.recordType === 'VACINA' || r.recordType === 'VERMIFUGO'),
    [healthRecords],
  );

  // GTA status per active horse (AIE + Mormo 60-day check)
  const gtaPassport = useMemo(() => {
    return horses
      .filter((h) => h.status !== 'INATIVO')
      .map((horse) => {
        const aie = healthRecords
          .filter((r) => r.horseId === horse.id && r.recordType === 'EXAME_AIE')
          .sort((a, b) => b.appliedDateMillis - a.appliedDateMillis)[0];
        const mormo = healthRecords
          .filter((r) => r.horseId === horse.id && r.recordType === 'EXAME_MORMO')
          .sort((a, b) => b.appliedDateMillis - a.appliedDateMillis)[0];

        const aieDays = aie ? daysUntil(aie.nextDueDateMillis || aie.appliedDateMillis + 60 * 86_400_000) : null;
        const mormoDays = mormo
          ? daysUntil(mormo.nextDueDateMillis || mormo.appliedDateMillis + 60 * 86_400_000)
          : null;

        const gtaReady = aieDays !== null && aieDays >= 0 && mormoDays !== null && mormoDays >= 0;
        const expiringSoon =
          gtaReady && ((aieDays !== null && aieDays <= 15) || (mormoDays !== null && mormoDays <= 15));

        return { horse, aie, mormo, aieDays, mormoDays, gtaReady, expiringSoon };
      });
  }, [horses, healthRecords]);

  const filtered = useMemo(() => {
    return healthRecords.filter((r) => {
      if (typeFilter !== 'TODOS' && r.recordType !== typeFilter) return false;
      if (horseFilter !== 'TODOS' && r.horseId !== horseFilter) return false;
      const d = daysUntil(r.nextDueDateMillis);
      if (alertFilter === 'VENCIDOS' && (d === null || d >= 0)) return false;
      if (alertFilter === 'PROXIMOS' && (d === null || d < 0 || d > 30)) return false;
      return true;
    });
  }, [healthRecords, typeFilter, horseFilter, alertFilter]);

  function openNew(presetHorseId?: string, presetType?: HealthRecordType) {
    setEditing(null);
    const targetHorseId = presetHorseId || horses[0]?.id || '';
    const rType = presetType || 'EXAME_AIE';
    setHorseId(targetHorseId);
    setRecordType(rType);
    setTitle(
      rType === 'EXAME_AIE'
        ? 'Exame AIE (Anemia Infecciosa Equina)'
        : rType === 'EXAME_MORMO'
          ? 'Exame Mormo'
          : '',
    );
    setProductOrDetail('');
    setBatch('');
    setDose('');
    setProfessional('');
    const nowStr = toInputDate();
    setAppliedDate(nowStr);
    if (rType === 'EXAME_AIE' || rType === 'EXAME_MORMO') {
      setNextDueDate(toInputDate(Date.now() + 60 * 86_400_000));
    } else {
      setNextDueDate('');
    }
    setCost('0');
    setCompleted(true);
    setNotes('');
    setCreateExpense(canViewFinance);
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const horse = horses.find((h) => h.id === horseId);
    if (!horse || !title.trim()) return;
    setSaving(true);
    try {
      await saveHealthRecord(
        org,
        user,
        {
          horseId: horse.id,
          horseName: horse.name,
          recordType,
          title,
          productOrDetail,
          batch,
          dose,
          professional,
          appliedDateMillis: fromInputDate(appliedDate),
          nextDueDateMillis: nextDueDate ? fromInputDate(nextDueDate) : undefined,
          cost: Number(cost) || 0,
          completed,
          notes,
        },
        { existingId: editing?.id, createFinancialEntry: createExpense && canViewFinance },
      );
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteHealth(e: React.FormEvent) {
    e.preventDefault();
    if (!deletingRecord || !deleteReason.trim()) return;
    setDeleting(true);
    try {
      await deleteHealthRecord(org, user, deletingRecord, deleteReason.trim());
      setDeletingRecord(null);
      setDeleteReason('');
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      'saude_gta_equigestao',
      ['Animal', 'Tipo', 'Procedimento', 'Produto/Detalhe', 'Lote', 'Profissional', 'Aplicação', 'Próx. Vencimento', 'Custo', 'Concluído'],
      filtered.map((r) => [
        r.horseName,
        HEALTH_TYPE_LABELS[r.recordType],
        r.title,
        r.productOrDetail,
        r.batch,
        r.professional,
        formatDate(r.appliedDateMillis),
        formatDate(r.nextDueDateMillis),
        r.cost.toFixed(2),
        r.completed ? 'Sim' : 'Pendente',
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: 'relatorio_saude_gta',
      title: 'Relatório Sanitário & Controle de GTA (AIE / Mormo)',
      subtitle: `${filtered.length} procedimentos listados`,
      orgName: org.name,
      landscape: true,
      headers: ['Animal', 'Tipo', 'Procedimento', 'Profissional', 'Aplicação', 'Vencimento', 'Custo'],
      rows: filtered.map((r) => [
        r.horseName,
        HEALTH_TYPE_LABELS[r.recordType],
        r.title,
        r.professional || '—',
        formatDate(r.appliedDateMillis),
        formatDate(r.nextDueDateMillis),
        formatCurrency(r.cost),
      ]),
    });
  }

  function openWhatsAppModal(presetRecord?: HealthRecord) {
    const fallbackHorse = horses[0];
    const targetHorseId = presetRecord?.horseId || fallbackHorse?.id || '';
    const targetHorseName =
      presetRecord?.horseName || horses.find((h) => h.id === targetHorseId)?.name || 'Animal';
    const targetProc: WhatsAppProcedureType =
      presetRecord?.recordType === 'VERMIFUGO' ? 'VERMIFUGO' : 'VACINA';
    const targetTitle =
      presetRecord?.title ||
      (targetProc === 'VACINA' ? 'Reforço de Vacinação' : 'Vermifugação do Plantel');
    const dueStr = presetRecord?.nextDueDateMillis
      ? toInputDate(presetRecord.nextDueDateMillis)
      : toInputDate(Date.now() + 7 * 86_400_000);

    setWaHorseId(targetHorseId);
    setWaProcedureType(targetProc);
    setWaHealthRecordId(presetRecord?.id || '');
    setWaTitle(targetTitle);
    setWaDueDateStr(dueStr);
    setWaAdvanceMode('3');
    setWaCustomDateStr(toInputDate());
    setWaSendTime('08:00');
    setWaRecipientName(presetRecord?.professional || user.displayName || '');
    setWaRecipientPhone('');
    setWaMessageEdited(false);
    setWaFormError(null);
    setWaMessage(
      buildDefaultWhatsAppMessage({
        orgName: org.name,
        horseName: targetHorseName,
        procedureType: targetProc,
        title: targetTitle,
        dueDateStr: dueStr,
        recipientName: presetRecord?.professional || user.displayName || '',
      }),
    );
    setWaModalOpen(true);
  }

  function refreshAutoMessage(overrides?: {
    horseId?: string;
    procedureType?: WhatsAppProcedureType;
    title?: string;
    dueDateStr?: string;
    recipientName?: string;
  }) {
    if (waMessageEdited) return;
    const hId = overrides?.horseId ?? waHorseId;
    const hName = horses.find((h) => h.id === hId)?.name || 'Animal';
    setWaMessage(
      buildDefaultWhatsAppMessage({
        orgName: org.name,
        horseName: hName,
        procedureType: overrides?.procedureType ?? waProcedureType,
        title: overrides?.title ?? waTitle,
        dueDateStr: overrides?.dueDateStr ?? waDueDateStr,
        recipientName: overrides?.recipientName ?? waRecipientName,
      }),
    );
  }

  async function handleSaveWhatsAppReminder(e: React.FormEvent) {
    e.preventDefault();
    setWaFormError(null);
    const horse = horses.find((h) => h.id === waHorseId);
    if (!horse) {
      setWaFormError('Selecione um animal do plantel.');
      return;
    }
    if (!waTitle.trim()) {
      setWaFormError('Informe a descrição da vacina ou vermífugo.');
      return;
    }
    const digits = normalizeWhatsAppDigits(waRecipientPhone);
    if (digits.length < 10 || digits.length > 15) {
      setWaFormError('Informe um número de WhatsApp válido com DDD (10 a 15 dígitos).');
      return;
    }
    if (!waDueDateStr) {
      setWaFormError('Informe a data prevista de aplicação/vencimento.');
      return;
    }
    if (!waMessage.trim()) {
      setWaFormError('Informe o texto da mensagem do lembrete.');
      return;
    }

    const advanceDays = waAdvanceMode === 'CUSTOM' ? 0 : Number(waAdvanceMode);
    const scheduledAtMillis =
      waAdvanceMode === 'CUSTOM'
        ? combineDateAndTimeMillis(waCustomDateStr || waDueDateStr, waSendTime, 0)
        : combineDateAndTimeMillis(waDueDateStr, waSendTime, -advanceDays);

    setWaSaving(true);
    try {
      await saveWhatsAppReminder(org, user, {
        horseId: horse.id,
        horseName: horse.name,
        healthRecordId: waHealthRecordId || undefined,
        procedureType: waProcedureType,
        title: waTitle.trim(),
        recipientName: waRecipientName.trim() || 'Responsável',
        recipientPhone: waRecipientPhone.trim(),
        scheduledAtMillis,
        advanceDays,
        dueDateMillis: fromInputDate(waDueDateStr),
        message: waMessage.trim(),
      });
      setWaModalOpen(false);
      setWaFeedback({
        tone: 'ok',
        text: `Lembrete WhatsApp agendado para ${formatDateTime(scheduledAtMillis)} (${horse.name}).`,
      });
    } catch (err) {
      setWaFormError(err instanceof Error ? err.message : 'Erro ao salvar agendamento.');
    } finally {
      setWaSaving(false);
    }
  }

  async function handleDispatchNow(reminder: WhatsAppReminder) {
    setSendingReminderId(reminder.id);
    setWaFeedback(null);
    try {
      const res = await dispatchWhatsAppReminder(org, reminder);
      if (res.ok) {
        setWaFeedback({
          tone: 'ok',
          text: `Lembrete enviado via API WhatsApp para ${reminder.recipientName} (${reminder.horseName}).`,
        });
      } else {
        setWaFeedback({
          tone: 'err',
          text: res.error || 'Falha no envio automático. Use o botão WhatsApp Web como alternativa manual.',
        });
      }
    } finally {
      setSendingReminderId(null);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Saúde, Vacinas & Passaporte GTA"
        subtitle="Monitoramento de exames AIE e Mormo (validade 60 dias), vacinação, vermifugação e ferrageamento"
        onAdd={() => openNew()}
        addLabel="Registrar Atendimento / Exame"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        extraActions={
          <button
            type="button"
            onClick={() => openWhatsAppModal()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            Agendar WhatsApp
          </button>
        }
      />

      {/* Painel Passaporte GTA */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#14532D]" />
            <h3 className="text-base font-semibold text-slate-900">Status de GTA por Animal (AIE + Mormo)</h3>
          </div>
          <span className="text-xs text-slate-500">Validade legal padrão: 60 dias</span>
        </div>
        {gtaPassport.length === 0 ? (
          <p className="p-5 text-xs text-slate-500">Cadastre animais no plantel para monitorar a aptidão de GTA.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Animal</th>
                  <th className="py-2.5 px-4">Exame AIE</th>
                  <th className="py-2.5 px-4">Exame Mormo</th>
                  <th className="py-2.5 px-4">Aptidão GTA</th>
                  <th className="py-2.5 px-4 text-right">Renovação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {gtaPassport.map(({ horse, aie, mormo, aieDays, mormoDays, gtaReady, expiringSoon }) => (
                  <tr key={horse.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-medium text-slate-900">{horse.name}</td>
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums">
                      {aie ? (
                        <span className={aieDays !== null && aieDays < 0 ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                          {aieDays !== null && aieDays < 0
                            ? `Vencido há ${Math.abs(aieDays)}d`
                            : `Vence em ${aieDays}d (${formatDate(aie.nextDueDateMillis || aie.appliedDateMillis + 60 * 86_400_000)})`}
                        </span>
                      ) : (
                        <span className="text-slate-400">Não lançado</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-mono tabular-nums">
                      {mormo ? (
                        <span className={mormoDays !== null && mormoDays < 0 ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                          {mormoDays !== null && mormoDays < 0
                            ? `Vencido há ${Math.abs(mormoDays)}d`
                            : `Vence em ${mormoDays}d (${formatDate(mormo.nextDueDateMillis || mormo.appliedDateMillis + 60 * 86_400_000)})`}
                        </span>
                      ) : (
                        <span className="text-slate-400">Não lançado</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {gtaReady ? (
                        <StatusIndicator
                          tone={expiringSoon ? 'warn' : 'ok'}
                          label={expiringSoon ? 'Apto (Renovar em breve)' : 'Apto para GTA'}
                        />
                      ) : (
                        <StatusIndicator tone="danger" label="Pendente / Vencido" />
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openNew(horse.id, !aie || (aieDays ?? -1) < 15 ? 'EXAME_AIE' : 'EXAME_MORMO')}
                        className="text-xs font-medium text-[#14532D] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Lançar Exame
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <select
          value={horseFilter}
          onChange={(e) => setHorseFilter(e.target.value)}
          className={`${inputClass} md:w-56`}
        >
          <option value="TODOS">Todos os Animais</option>
          {horses.map((h) => (
            <option key={h.id} value={h.id}>
              {h.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'TODOS' | HealthRecordType)}
          className={`${inputClass} md:w-56`}
        >
          <option value="TODOS">Todos os Procedimentos</option>
          {(Object.keys(HEALTH_TYPE_LABELS) as HealthRecordType[]).map((t) => (
            <option key={t} value={t}>
              {HEALTH_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['TODOS', 'VENCIDOS', 'PROXIMOS'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setAlertFilter(f)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                alertFilter === f ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f === 'TODOS' ? 'Todos' : f === 'VENCIDOS' ? 'Vencidos' : 'Vence em 30d'}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum registro sanitário encontrado"
          description="Lance exames de AIE/Mormo, vacinas, vermífugos ou ferrageamentos para manter o histórico em dia."
          actionLabel="Registrar Procedimento"
          onAction={() => openNew()}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Animal / Procedimento</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Profissional / Lote</th>
                  <th className="py-3 px-4">Aplicação</th>
                  <th className="py-3 px-4">Vencimento</th>
                  <th className="py-3 px-4 text-right">Custo</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((r) => {
                  const d = daysUntil(r.nextDueDateMillis);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{r.horseName}</p>
                        <p className="text-xs text-slate-600">{r.title}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">{HEALTH_TYPE_LABELS[r.recordType]}</td>
                      <td className="py-3 px-4 text-xs">
                        <p className="text-slate-800">{r.professional || '—'}</p>
                        <p className="text-slate-500 font-mono">
                          {r.batch ? `Lote ${r.batch}` : 'Sem lote'} {r.dose ? `· ${r.dose}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700">
                        {formatDate(r.appliedDateMillis)}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums">
                        {r.nextDueDateMillis ? (
                          <span
                            className={
                              d !== null && d < 0
                                ? 'text-red-700 font-semibold'
                                : d !== null && d <= 30
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-700'
                            }
                          >
                            {formatDate(r.nextDueDateMillis)}
                            {d !== null && d < 0 ? ` (${Math.abs(d)}d atrás)` : d !== null && d <= 30 ? ` (${d}d)` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatCurrency(r.cost)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {(r.recordType === 'VACINA' || r.recordType === 'VERMIFUGO') && (
                            <button
                              type="button"
                              onClick={() => openWhatsAppModal(r)}
                              title="Agendar lembrete via WhatsApp"
                              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              WhatsApp
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void toggleHealthRecordCompleted(org, r)}
                            className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {r.completed ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                                <span className="text-emerald-700">Concluído</span>
                              </>
                            ) : (
                              <>
                                <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                                <span className="text-amber-700">Pendente</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeletingRecord(r);
                              setDeleteReason('');
                            }}
                            title="Excluir registro sanitário (com auditoria)"
                            aria-label={`Excluir registro ${r.title}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 border border-slate-200 rounded-lg hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Lembretes Agendados via WhatsApp (Vacinas & Vermifugação) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#14532D]" />
              <h3 className="text-base font-semibold text-slate-900">
                Lembretes via WhatsApp (Vacinas &amp; Vermifugação)
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Agendamento automático via API de WhatsApp ou envio direto pelo WhatsApp Web
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {apiStatus.configured ? (
              <StatusIndicator
                tone="ok"
                label={
                  apiStatus.mode === 'cloud_api'
                    ? 'API WhatsApp Cloud Conectada'
                    : 'API Webhook WhatsApp Conectada'
                }
              />
            ) : (
              <StatusIndicator
                tone="warn"
                label="API aguardando Secrets no servidor (WhatsApp Web manual ativo)"
              />
            )}
            <button
              type="button"
              onClick={() => openWhatsAppModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Lembrete
            </button>
          </div>
        </div>

        {waFeedback && (
          <div
            className={`px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 text-xs ${
              waFeedback.tone === 'ok'
                ? 'bg-emerald-50 text-emerald-900'
                : 'bg-red-50 text-red-900'
            }`}
          >
            <span>{waFeedback.text}</span>
            <button
              type="button"
              onClick={() => setWaFeedback(null)}
              aria-label="Fechar aviso"
              className="p-1 rounded hover:bg-black/5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {whatsappReminders.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">Nenhum lembrete de WhatsApp agendado</p>
            <p className="text-xs text-slate-500 max-w-lg mx-auto">
              Agende alertas automáticos para vacinas e vermifugação diretamente aqui ou clicando no botão
              &ldquo;WhatsApp&rdquo; em qualquer registro sanitário acima.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Animal / Procedimento</th>
                  <th className="py-2.5 px-4">Destinatário</th>
                  <th className="py-2.5 px-4">Envio Agendado</th>
                  <th className="py-2.5 px-4">Vencimento</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {whatsappReminders.map((rem) => {
                  const isBusy = sendingReminderId === rem.id;
                  const canAction = rem.status === 'AGENDADO' || rem.status === 'ERRO';
                  return (
                    <tr key={rem.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{rem.horseName}</p>
                        <p className="text-xs text-slate-600">
                          {rem.procedureType === 'VACINA' ? 'Vacina' : 'Vermifugação'} · {rem.title}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-slate-900">{rem.recipientName}</p>
                        <p className="text-slate-500 font-mono tabular-nums">{rem.recipientPhone}</p>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700">
                        {formatDateTime(rem.scheduledAtMillis)}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-700">
                        {formatDate(rem.dueDateMillis)}
                      </td>
                      <td className="py-3 px-4">
                        {rem.status === 'ENVIADO' && (
                          <div>
                            <StatusIndicator tone="ok" label="Enviado" />
                            {rem.sentAtMillis && (
                              <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                                {formatDateTime(rem.sentAtMillis)}
                              </p>
                            )}
                          </div>
                        )}
                        {rem.status === 'AGENDADO' && (
                          <StatusIndicator
                            tone={rem.scheduledAtMillis <= Date.now() ? 'warn' : 'neutral'}
                            label={rem.scheduledAtMillis <= Date.now() ? 'Na fila de envio' : 'Agendado'}
                          />
                        )}
                        {rem.status === 'ERRO' && (
                          <div>
                            <StatusIndicator tone="danger" label="Erro no envio" />
                            {rem.lastError && (
                              <p className="text-[11px] text-red-700 mt-0.5 max-w-xs truncate" title={rem.lastError}>
                                {rem.lastError}
                              </p>
                            )}
                          </div>
                        )}
                        {rem.status === 'CANCELADO' && <StatusIndicator tone="neutral" label="Cancelado" />}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {canAction && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDispatchNow(rem)}
                              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Send className="w-3 h-3" />
                              {isBusy ? 'Enviando...' : 'Enviar Agora'}
                            </button>
                          )}
                          {rem.status !== 'CANCELADO' && (
                            <a
                              href={buildWhatsAppWebUrl(rem.recipientPhone, rem.message)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                              WhatsApp Web
                            </a>
                          )}
                          {canAction && (
                            <button
                              type="button"
                              onClick={() => void cancelWhatsAppReminder(org, rem.id)}
                              className="text-xs font-medium text-slate-500 hover:text-red-700 px-2 py-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Registrar Procedimento Sanitário / Exame GTA"
        subtitle="Vacinas, vermífugos, AIE/Mormo, ferrageamento e consultas"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Animal *</label>
              <select
                required
                value={horseId}
                onChange={(e) => setHorseId(e.target.value)}
                className={inputClass}
              >
                {horses.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Tipo *</label>
              <select
                value={recordType}
                onChange={(e) => {
                  const nextType = e.target.value as HealthRecordType;
                  setRecordType(nextType);
                  if ((nextType === 'EXAME_AIE' || nextType === 'EXAME_MORMO') && !nextDueDate) {
                    setNextDueDate(toInputDate(fromInputDate(appliedDate) + 60 * 86_400_000));
                  }
                }}
                className={inputClass}
              >
                {(Object.keys(HEALTH_TYPE_LABELS) as HealthRecordType[]).map((t) => (
                  <option key={t} value={t}>
                    {HEALTH_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Título / Descrição do Procedimento *</label>
              <input
                type="text"
                required
                maxLength={120}
                placeholder="Ex.: Exame AIE ou Vacina Raiva + Tétano"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Produto / Laboratório</label>
              <input
                type="text"
                maxLength={120}
                value={productOrDetail}
                onChange={(e) => setProductOrDetail(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Profissional / Veterinário</label>
              <input
                type="text"
                maxLength={80}
                value={professional}
                onChange={(e) => setProfessional(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Lote</label>
              <input
                type="text"
                maxLength={60}
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Dose / Protocolo</label>
              <input
                type="text"
                maxLength={60}
                value={dose}
                onChange={(e) => setDose(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Data de Aplicação *</label>
              <input
                type="date"
                required
                value={appliedDate}
                onChange={(e) => setAppliedDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Próximo Vencimento / Reforço</label>
              <input
                type="date"
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Custo (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={completed}
                  onChange={(e) => setCompleted(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Procedimento já aplicado/concluído
              </label>
            </div>
          </div>

          {canViewFinance && !editing && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={createExpense}
                onChange={(e) => setCreateExpense(e.target.checked)}
                className="rounded border-slate-300"
              />
              Lançar custo automaticamente no Financeiro (alocado a este cavalo)
            </label>
          )}

          <div>
            <label className={labelClass}>Observações</label>
            <textarea
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Registro'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Agendar Lembrete WhatsApp */}
      <Modal
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        title="Agendar Lembrete via WhatsApp"
        subtitle="Programação automática de avisos para vacinação e vermifugação do plantel"
      >
        <form onSubmit={handleSaveWhatsAppReminder} className="space-y-4">
          {waFormError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {waFormError}
            </div>
          )}

          {vaccineAndDewormingRecords.length > 0 && (
            <div>
              <label className={labelClass}>Vincular a Registro Sanitário Existente (opcional)</label>
              <select
                value={waHealthRecordId}
                onChange={(e) => {
                  const recId = e.target.value;
                  setWaHealthRecordId(recId);
                  const found = vaccineAndDewormingRecords.find((r) => r.id === recId);
                  if (found) {
                    const pType: WhatsAppProcedureType =
                      found.recordType === 'VERMIFUGO' ? 'VERMIFUGO' : 'VACINA';
                    const dueStr = found.nextDueDateMillis
                      ? toInputDate(found.nextDueDateMillis)
                      : waDueDateStr;
                    setWaHorseId(found.horseId);
                    setWaProcedureType(pType);
                    setWaTitle(found.title);
                    setWaDueDateStr(dueStr);
                    refreshAutoMessage({
                      horseId: found.horseId,
                      procedureType: pType,
                      title: found.title,
                      dueDateStr: dueStr,
                    });
                  }
                }}
                className={inputClass}
              >
                <option value="">Preenchimento manual (sem vínculo)</option>
                {vaccineAndDewormingRecords.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.horseName} — {HEALTH_TYPE_LABELS[r.recordType]}: {r.title}
                    {r.nextDueDateMillis ? ` (vence ${formatDate(r.nextDueDateMillis)})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Animal *</label>
              <select
                required
                value={waHorseId}
                onChange={(e) => {
                  setWaHorseId(e.target.value);
                  refreshAutoMessage({ horseId: e.target.value });
                }}
                className={inputClass}
              >
                {horses.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Tipo de Procedimento *</label>
              <select
                value={waProcedureType}
                onChange={(e) => {
                  const nextType = e.target.value as WhatsAppProcedureType;
                  setWaProcedureType(nextType);
                  refreshAutoMessage({ procedureType: nextType });
                }}
                className={inputClass}
              >
                <option value="VACINA">Vacina</option>
                <option value="VERMIFUGO">Vermifugação</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Descrição da Vacina / Vermífugo *</label>
              <input
                type="text"
                required
                maxLength={120}
                placeholder="Ex.: Reforço Vacina Influenza + Tétano ou Vermífugo Ivermectina"
                value={waTitle}
                onChange={(e) => {
                  setWaTitle(e.target.value);
                  refreshAutoMessage({ title: e.target.value });
                }}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Nome do Destinatário</label>
              <input
                type="text"
                maxLength={100}
                placeholder="Ex.: Dr. Marcos / Tratador João"
                value={waRecipientName}
                onChange={(e) => {
                  setWaRecipientName(e.target.value);
                  refreshAutoMessage({ recipientName: e.target.value });
                }}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>WhatsApp com DDD *</label>
              <input
                type="tel"
                required
                maxLength={25}
                placeholder="Ex.: (31) 99999-8888"
                value={waRecipientPhone}
                onChange={(e) => setWaRecipientPhone(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Data Prevista / Vencimento *</label>
              <input
                type="date"
                required
                value={waDueDateStr}
                onChange={(e) => {
                  setWaDueDateStr(e.target.value);
                  refreshAutoMessage({ dueDateStr: e.target.value });
                }}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Quando Enviar o Lembrete *</label>
              <select
                value={waAdvanceMode}
                onChange={(e) =>
                  setWaAdvanceMode(e.target.value as '0' | '1' | '3' | '7' | 'CUSTOM')
                }
                className={inputClass}
              >
                <option value="0">No dia do vencimento</option>
                <option value="1">1 dia antes do vencimento</option>
                <option value="3">3 dias antes do vencimento</option>
                <option value="7">7 dias antes do vencimento</option>
                <option value="CUSTOM">Escolher data específica</option>
              </select>
            </div>
            {waAdvanceMode === 'CUSTOM' && (
              <div>
                <label className={labelClass}>Data de Envio *</label>
                <input
                  type="date"
                  required
                  value={waCustomDateStr}
                  onChange={(e) => setWaCustomDateStr(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}
            <div>
              <label className={labelClass}>Horário de Envio</label>
              <input
                type="time"
                value={waSendTime}
                onChange={(e) => setWaSendTime(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-700">Mensagem do Lembrete *</label>
              {waMessageEdited && (
                <button
                  type="button"
                  onClick={() => {
                    setWaMessageEdited(false);
                    const hName = horses.find((h) => h.id === waHorseId)?.name || 'Animal';
                    setWaMessage(
                      buildDefaultWhatsAppMessage({
                        orgName: org.name,
                        horseName: hName,
                        procedureType: waProcedureType,
                        title: waTitle,
                        dueDateStr: waDueDateStr,
                        recipientName: waRecipientName,
                      }),
                    );
                  }}
                  className="text-[11px] font-medium text-[#14532D] hover:underline cursor-pointer"
                >
                  Restaurar modelo automático
                </button>
              )}
            </div>
            <textarea
              rows={3}
              required
              maxLength={1000}
              value={waMessage}
              onChange={(e) => {
                setWaMessageEdited(true);
                setWaMessage(e.target.value);
              }}
              className={inputClass}
            />
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
            {apiStatus.configured
              ? 'O envio automático será disparado via API WhatsApp no horário programado com o aplicativo aberto, ou manualmente pelo botão "Enviar Agora".'
              : 'A API oficial do servidor aguarda configuração dos Secrets (WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID ou WHATSAPP_WEBHOOK_URL). Enquanto isso, você pode agendar aqui e disparar com 1 clique via WhatsApp Web.'}
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setWaModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={waSaving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
            >
              {waSaving ? 'Agendando...' : 'Confirmar Agendamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Confirmar Exclusão Auditada de Registro Sanitário */}
      <Modal
        open={Boolean(deletingRecord)}
        onClose={() => setDeletingRecord(null)}
        title="Excluir Registro Sanitário"
        subtitle="A exclusão remove o registro e gera uma entrada imutável na trilha de auditoria"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmDeleteHealth} className="space-y-4">
          {deletingRecord && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">{deletingRecord.horseName}</p>
              <p>
                {HEALTH_TYPE_LABELS[deletingRecord.recordType]} · {deletingRecord.title}
              </p>
              <p className="font-mono text-slate-500">Aplicação: {formatDate(deletingRecord.appliedDateMillis)}</p>
            </div>
          )}
          <div>
            <label className={labelClass}>Motivo da Exclusão (obrigatório para auditoria) *</label>
            <input
              type="text"
              required
              maxLength={200}
              placeholder="Ex.: Lançamento duplicado ou animal incorreto"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={() => setDeletingRecord(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={deleting}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
            >
              {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
