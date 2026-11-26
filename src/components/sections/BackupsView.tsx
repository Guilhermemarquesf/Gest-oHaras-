import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarClock,
  CheckCircle2,
  CloudUpload,
  Download,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import {
  computeNextWeeklyRunMillis,
  runCloudBackupToStorage,
  saveBackupSchedule,
  WEEKDAY_LABELS_PT,
} from '../../services/backupService';
import type {
  AppAlert,
  AppSection,
  BackupRecord,
  BackupSchedule,
  FinancialEntry,
  Horse,
  Organization,
} from '../../types';
import { buildFinanceiroCsvBlob, buildPlantelCsvBlob } from '../../utils/export';
import { currentDateStr, formatDateTime, formatNumber } from '../../utils/format';
import { inputClass, labelClass, SectionHeader, StatusIndicator } from '../ui/Primitives';

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function BackupsView({
  org,
  user,
  horses,
  financialEntries,
  schedule,
  history,
  onNotifyEvent,
}: {
  org: Organization;
  user: User;
  horses: Horse[];
  financialEntries: FinancialEntry[];
  schedule: BackupSchedule | null;
  history: BackupRecord[];
  onNotifyEvent: (event: {
    id: string;
    severity: AppAlert['severity'];
    category: AppAlert['category'];
    title: string;
    detail: string;
    targetSection: AppSection;
    sendPush?: boolean;
  }) => void;
}) {
  const [enabled, setEnabled] = useState<boolean>(schedule?.enabled ?? true);
  const [dayOfWeek, setDayOfWeek] = useState<number>(schedule?.dayOfWeek ?? 0);
  const [timeOfDay, setTimeOfDay] = useState<string>(schedule?.timeOfDay ?? '02:00');
  const [includePlantel, setIncludePlantel] = useState<boolean>(schedule?.includePlantel ?? true);
  const [includeFinanceiro, setIncludeFinanceiro] = useState<boolean>(
    schedule?.includeFinanceiro ?? true,
  );

  const [savingSchedule, setSavingSchedule] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!schedule) return;
    setEnabled(schedule.enabled);
    setDayOfWeek(schedule.dayOfWeek);
    setTimeOfDay(schedule.timeOfDay);
    setIncludePlantel(schedule.includePlantel);
    setIncludeFinanceiro(schedule.includeFinanceiro);
  }, [schedule]);

  const previewNextMillis = computeNextWeeklyRunMillis(dayOfWeek, timeOfDay, Date.now());
  const selectedDayLabel =
    WEEKDAY_LABELS_PT.find((d) => d.value === dayOfWeek)?.label || 'Domingo';

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!includePlantel && !includeFinanceiro) {
      setFeedback({
        tone: 'error',
        text: 'Selecione ao menos um módulo (Plantel ou Financeiro) para incluir no backup.',
      });
      return;
    }

    setSavingSchedule(true);
    setFeedback(null);
    try {
      await saveBackupSchedule(
        org,
        user,
        {
          enabled,
          dayOfWeek,
          timeOfDay,
          includePlantel,
          includeFinanceiro,
        },
        schedule,
      );
      const nextStr = formatDateTime(computeNextWeeklyRunMillis(dayOfWeek, timeOfDay, Date.now()));
      setFeedback({
        tone: 'ok',
        text: enabled
          ? `Agendamento semanal salvo. Próximo backup automático: ${nextStr}.`
          : 'Agendamento semanal pausado. Você ainda pode disparar backups manuais a qualquer momento.',
      });
      onNotifyEvent({
        id: `bkp_sched_${Date.now()}`,
        severity: 'INFO',
        category: 'FINANCEIRO',
        title: enabled ? 'Backup semanal agendado' : 'Backup semanal pausado',
        detail: enabled
          ? `Programado para toda(o) ${selectedDayLabel} às ${timeOfDay} no Firebase Storage.`
          : 'O agendamento automático semanal foi desativado.',
        targetSection: 'backups',
        sendPush: false,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar agendamento de backup.',
      });
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleRunManualBackup() {
    if (!includePlantel && !includeFinanceiro) {
      setFeedback({
        tone: 'error',
        text: 'Selecione Plantel e/ou Financeiro antes de executar o backup.',
      });
      return;
    }

    setRunningBackup(true);
    setFeedback(null);
    try {
      const result = await runCloudBackupToStorage({
        org,
        user,
        horses,
        financialEntries,
        triggerType: 'MANUAL',
        includePlantel,
        includeFinanceiro,
        schedule,
      });

      if (result.ok) {
        setFeedback({
          tone: 'ok',
          text: `Backup CSV salvo no Firebase Storage (${result.record.plantelCount} animais, ${result.record.financeiroCount} lançamentos).`,
        });
        onNotifyEvent({
          id: `bkp_ok_${result.record.id}`,
          severity: 'INFO',
          category: 'FINANCEIRO',
          title: 'Backup CSV concluído no Storage',
          detail: `${result.record.plantelCount} animais e ${result.record.financeiroCount} lançamentos salvos em nuvem.`,
          targetSection: 'backups',
        });
      } else {
        setFeedback({
          tone: 'error',
          text:
            result.errorMessage ||
            'Falha ao enviar CSVs ao Firebase Storage. Verifique as regras do Storage no console Firebase.',
        });
        onNotifyEvent({
          id: `bkp_err_${result.record.id}`,
          severity: 'CRITICO',
          category: 'FINANCEIRO',
          title: 'Falha no backup para Firebase Storage',
          detail: result.errorMessage || 'Verifique as permissões do bucket no Firebase Storage.',
          targetSection: 'backups',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erro inesperado ao gerar backup.',
      });
    } finally {
      setRunningBackup(false);
    }
  }

  function handleDownloadLocalCsvs() {
    const tag = currentDateStr();
    if (includePlantel) {
      const { blob } = buildPlantelCsvBlob(horses);
      triggerBlobDownload(blob, `backup_plantel_${tag}.csv`);
    }
    if (includeFinanceiro) {
      const { blob } = buildFinanceiroCsvBlob(financialEntries);
      triggerBlobDownload(blob, `backup_financeiro_${tag}.csv`);
    }
  }

  const successCount = history.filter((h) => h.status === 'SUCESSO').length;
  const lastSuccess = history.find((h) => h.status === 'SUCESSO');

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Backup Semanal & Firebase Storage"
        subtitle="Agendamento semanal automático de arquivos CSV completos do Plantel e Financeiro no Firebase Storage"
        extraActions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadLocalCsvs}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-500" />
              Baixar CSVs Locais
            </button>
            <button
              type="button"
              disabled={runningBackup}
              onClick={() => void handleRunManualBackup()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {runningBackup ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CloudUpload className="w-4 h-4" />
              )}
              {runningBackup ? 'Enviando CSVs...' : 'Executar Backup Agora'}
            </button>
          </div>
        }
      />

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
            feedback.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{feedback.text}</p>
        </div>
      )}

      {/* 3-card status strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Agendamento Semanal</p>
          <p className={`text-lg font-bold mt-1.5 ${enabled ? 'text-emerald-700' : 'text-slate-600'}`}>
            {schedule?.enabled ? `Ativo · ${WEEKDAY_LABELS_PT[schedule.dayOfWeek]?.label}` : 'Desativado / Pendente'}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            {schedule?.enabled
              ? `Próxima execução: ${formatDateTime(schedule.nextRunMillis)}`
              : 'Configure abaixo e clique em Salvar Agendamento'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Base Pronta para Backup</p>
          <p className="text-lg font-bold text-slate-900 tabular-nums mt-1.5">
            {horses.length} cavalos · {financialEntries.length} lançamentos
          </p>
          <p className="text-xs text-slate-500 mt-1.5">
            Arquivos CSV UTF-8 salvos em <span className="font-mono">backups/{org.id}/</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Último Backup no Storage</p>
          <p className="text-lg font-bold text-slate-900 tabular-nums mt-1.5">
            {lastSuccess ? formatDateTime(lastSuccess.executedAtMillis) : 'Nenhum ainda'}
          </p>
          <p className="text-xs text-slate-500 mt-1.5 tabular-nums">
            {successCount} backup(s) concluído(s) com sucesso
          </p>
        </div>
      </div>

      {/* Config Form + Info */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSaveSchedule}
          className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#14532D]" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Configuração do Backup Automático Semanal
                </h3>
                <p className="text-xs text-slate-500">
                  Quando o horário semanal é atingido, os CSVs são enviados automaticamente para o Firebase Storage.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#14532D] rounded cursor-pointer"
              />
              Ativar automático
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Dia da Semana</label>
              <select
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                className={inputClass}
              >
                {WEEKDAY_LABELS_PT.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Horário (24h)</label>
              <input
                type="time"
                required
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value || '02:00')}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-medium text-slate-700">Módulos incluídos no pacote semanal</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={includePlantel}
                  onChange={(e) => setIncludePlantel(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#14532D] cursor-pointer"
                />
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">Plantel Completo (CSV)</p>
                  <p className="text-slate-500 mt-0.5">
                    {horses.length} animais, registro, microchip, pedigree, baia e status.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={includeFinanceiro}
                  onChange={(e) => setIncludeFinanceiro(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#14532D] cursor-pointer"
                />
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">Financeiro Completo (CSV)</p>
                  <p className="text-slate-500 mt-0.5">
                    {financialEntries.length} receitas, despesas, rateios e estornos.
                  </p>
                </div>
              </label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <p className="text-xs text-slate-500 tabular-nums">
              {enabled
                ? `Janela programada: toda(o) ${selectedDayLabel} às ${timeOfDay} (próxima: ${formatDateTime(previewNextMillis)})`
                : 'Backup automático pausado no momento.'}
            </p>
            <button
              type="submit"
              disabled={savingSchedule}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {savingSchedule ? 'Salvando...' : 'Salvar Agendamento'}
            </button>
          </div>
        </form>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#14532D]" />
            <h3 className="text-base font-semibold text-slate-900">Armazenamento Firebase</h3>
          </div>
          <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
            <p>
              Cada execução gera arquivos <span className="font-mono text-slate-800">.csv</span> compatíveis com
              Excel (separador <span className="font-mono">;</span> e codificação UTF-8 BOM) e realiza o upload direto
              para o bucket do Firebase Storage da propriedade.
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
              <p className="font-semibold text-slate-800">Destino no Storage</p>
              <p className="font-mono text-[11px] text-slate-600 break-all">
                backups/{org.id}/&lt;execucao&gt;/plantel_YYYY-MM-DD.csv
              </p>
              <p className="font-mono text-[11px] text-slate-600 break-all">
                backups/{org.id}/&lt;execucao&gt;/financeiro_YYYY-MM-DD.csv
              </p>
            </div>
            <p>
              Se o aplicativo ficar fechado durante o horário agendado, o backup pendente da semana é disparado
              automaticamente assim que um administrador abrir o sistema.
            </p>
          </div>
        </div>
      </div>

      {/* History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-[#14532D]" />
            <h3 className="text-base font-semibold text-slate-900">
              Histórico de Backups no Storage ({history.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500">Registro imutável por propriedade</span>
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-900">Nenhum backup gravado no Storage ainda</p>
            <p className="text-xs text-slate-500">
              Salve o agendamento semanal ou clique em &ldquo;Executar Backup Agora&rdquo; para gerar o primeiro snapshot CSV.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Data / Hora</th>
                  <th className="py-3 px-4">Origem</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Registros</th>
                  <th className="py-3 px-4">Tamanho</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4 text-right">Arquivos no Storage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {history.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatDateTime(item.executedAtMillis)}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {item.triggerType === 'AGENDADO' ? 'Semanal Automático' : 'Manual'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusIndicator
                        tone={item.status === 'SUCESSO' ? 'ok' : 'danger'}
                        label={item.status === 'SUCESSO' ? 'Salvo no Storage' : 'Erro no Upload'}
                      />
                      {item.errorMessage && (
                        <p className="text-[11px] text-red-700 mt-1 max-w-xs">{item.errorMessage}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {item.plantelCount} cav. · {item.financeiroCount} fin.
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.totalBytes > 0
                        ? `${formatNumber(item.totalBytes / 1024, 1)} KB`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{item.executedBy}</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {item.plantelUrl && (
                          <a
                            href={item.plantelUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#14532D] border border-slate-200 rounded-md hover:bg-emerald-50 whitespace-nowrap"
                          >
                            <Download className="w-3 h-3" />
                            Plantel.csv
                          </a>
                        )}
                        {item.financeiroUrl && (
                          <a
                            href={item.financeiroUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[#14532D] border border-slate-200 rounded-md hover:bg-emerald-50 whitespace-nowrap"
                          >
                            <Download className="w-3 h-3" />
                            Financeiro.csv
                          </a>
                        )}
                        {!item.plantelUrl && !item.financeiroUrl && (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
