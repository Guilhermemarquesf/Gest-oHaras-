import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Plus } from 'lucide-react';
import { saveReproductionRecord } from '../../services/firestoreService';
import type { Horse, Organization, ReproductionEventType, ReproductionRecord } from '../../types';
import { exportTableToPdf, exportToCsv } from '../../utils/export';
import { daysUntil, formatDate, fromInputDate, REPRO_EVENT_LABELS, toInputDate } from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

const GESTATION_DAYS = 340;
const DAY_MS = 86_400_000;

const GESTATION_MILESTONES = [
  { day: 0, label: 'Cobertura/TE', pct: 0 },
  { day: 30, label: 'US 30d', pct: 8.8 },
  { day: 150, label: '5º Mês EHV-1', pct: 44.1 },
  { day: 210, label: '7º Mês', pct: 61.8 },
  { day: 310, label: 'Pré-parto', pct: 91.2 },
  { day: 340, label: 'Parto 340d', pct: 100 },
];

type GestationAlertLevel = 'ATRASADO' | 'IMINENTE' | 'ATENCAO' | 'NORMAL' | 'CONCLUIDO';

interface GestationTimelineItem {
  mareId: string;
  mareName: string;
  stallionName: string;
  veterinarian: string;
  conceptionMillis: number;
  expectedFoalingMillis: number;
  totalDays: number;
  daysElapsed: number;
  daysRemaining: number | null;
  progressPct: number;
  alertLevel: GestationAlertLevel;
  completedParto?: ReproductionRecord;
  cycleEvents: ReproductionRecord[];
}

export function ReproducaoView({
  org,
  horses,
  records,
}: {
  org: Organization;
  horses: Horse[];
  records: ReproductionRecord[];
}) {
  const mares = useMemo(() => horses.filter((h) => h.sex === 'EGUA'), [horses]);
  const [typeFilter, setTypeFilter] = useState<'TODOS' | ReproductionEventType>('TODOS');
  const [timelineFilter, setTimelineFilter] = useState<'ATIVAS' | 'TODAS'>('ATIVAS');
  const [open, setOpen] = useState(false);

  const [mareId, setMareId] = useState('');
  const [stallionName, setStallionName] = useState('');
  const [eventType, setEventType] = useState<ReproductionEventType>('INSEMINACAO');
  const [eventDate, setEventDate] = useState(toInputDate());
  const [expectedFoaling, setExpectedFoaling] = useState('');
  const [result, setResult] = useState('');
  const [veterinarian, setVeterinarian] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () => records.filter((r) => typeFilter === 'TODOS' || r.eventType === typeFilter),
    [records, typeFilter],
  );

  const gestationTimelines = useMemo<GestationTimelineItem[]>(() => {
    const byMare = new Map<string, ReproductionRecord[]>();
    records.forEach((r) => {
      const list = byMare.get(r.mareId) || [];
      list.push(r);
      byMare.set(r.mareId, list);
    });

    const items: GestationTimelineItem[] = [];
    const now = Date.now();

    byMare.forEach((mareRecords, mId) => {
      const chronological = [...mareRecords].sort((a, b) => a.eventDateMillis - b.eventDateMillis);

      const startCandidates = chronological.filter(
        (r) =>
          r.eventType === 'INSEMINACAO' ||
          r.eventType === 'TRANSFERENCIA_EMBRIAO' ||
          Boolean(r.expectedFoalingMillis),
      );
      if (startCandidates.length === 0) return;

      // Latest insemination/TE takes priority as cycle start; otherwise latest record with expectedFoalingMillis
      const insemOrTe = startCandidates.filter(
        (r) => r.eventType === 'INSEMINACAO' || r.eventType === 'TRANSFERENCIA_EMBRIAO',
      );
      const cycleStartRecord =
        insemOrTe.length > 0
          ? insemOrTe[insemOrTe.length - 1]
          : startCandidates[startCandidates.length - 1];

      const conceptionMillis =
        cycleStartRecord.eventType === 'INSEMINACAO' ||
        cycleStartRecord.eventType === 'TRANSFERENCIA_EMBRIAO'
          ? cycleStartRecord.eventDateMillis
          : (cycleStartRecord.expectedFoalingMillis || cycleStartRecord.eventDateMillis) -
            GESTATION_DAYS * DAY_MS;

      const cycleRecords = chronological.filter((r) => r.eventDateMillis >= conceptionMillis);
      const latestExpectedRecord = [...cycleRecords]
        .reverse()
        .find((r) => Boolean(r.expectedFoalingMillis));
      const expectedFoalingMillis =
        latestExpectedRecord?.expectedFoalingMillis || conceptionMillis + GESTATION_DAYS * DAY_MS;

      const completedParto = [...cycleRecords].reverse().find((r) => r.eventType === 'PARTO');

      const totalDays = Math.max(1, Math.round((expectedFoalingMillis - conceptionMillis) / DAY_MS));
      const daysElapsed = Math.max(0, Math.round((now - conceptionMillis) / DAY_MS));
      const daysRemaining = daysUntil(expectedFoalingMillis);
      const progressPct = completedParto
        ? 100
        : Math.min(100, Math.max(0, Math.round((daysElapsed / totalDays) * 100)));

      let alertLevel: GestationAlertLevel = 'NORMAL';
      if (completedParto) {
        alertLevel = 'CONCLUIDO';
      } else if (daysRemaining !== null && daysRemaining < 0) {
        alertLevel = 'ATRASADO';
      } else if (daysRemaining !== null && daysRemaining <= 15) {
        alertLevel = 'IMINENTE';
      } else if (daysRemaining !== null && daysRemaining <= 30) {
        alertLevel = 'ATENCAO';
      }

      const stallion =
        [...cycleRecords].reverse().find((r) => r.stallionName)?.stallionName ||
        cycleStartRecord.stallionName ||
        '';
      const vet =
        [...cycleRecords].reverse().find((r) => r.veterinarian)?.veterinarian ||
        cycleStartRecord.veterinarian ||
        '';

      items.push({
        mareId: mId,
        mareName: cycleStartRecord.mareName,
        stallionName: stallion,
        veterinarian: vet,
        conceptionMillis,
        expectedFoalingMillis,
        totalDays,
        daysElapsed,
        daysRemaining,
        progressPct,
        alertLevel,
        completedParto,
        cycleEvents: cycleRecords,
      });
    });

    const priority: Record<GestationAlertLevel, number> = {
      ATRASADO: 0,
      IMINENTE: 1,
      ATENCAO: 2,
      NORMAL: 3,
      CONCLUIDO: 4,
    };

    return items.sort((a, b) => {
      if (priority[a.alertLevel] !== priority[b.alertLevel]) {
        return priority[a.alertLevel] - priority[b.alertLevel];
      }
      return a.expectedFoalingMillis - b.expectedFoalingMillis;
    });
  }, [records]);

  const activeGestations = useMemo(
    () => gestationTimelines.filter((g) => g.alertLevel !== 'CONCLUIDO'),
    [gestationTimelines],
  );

  const urgentFoalingAlerts = useMemo(
    () =>
      activeGestations.filter(
        (g) => g.alertLevel === 'ATRASADO' || g.alertLevel === 'IMINENTE' || g.alertLevel === 'ATENCAO',
      ),
    [activeGestations],
  );

  const visibleTimelines = useMemo(
    () => (timelineFilter === 'ATIVAS' ? activeGestations : gestationTimelines),
    [timelineFilter, activeGestations, gestationTimelines],
  );

  function openNew(preset?: { mareId?: string; eventType?: ReproductionEventType; stallionName?: string }) {
    const defaultMare = mares[0] || horses[0];
    const targetType = preset?.eventType || 'INSEMINACAO';
    setMareId(preset?.mareId || defaultMare?.id || '');
    setStallionName(preset?.stallionName || '');
    setEventType(targetType);
    const today = toInputDate();
    setEventDate(today);
    setExpectedFoaling(
      targetType === 'INSEMINACAO' || targetType === 'TRANSFERENCIA_EMBRIAO'
        ? toInputDate(Date.now() + GESTATION_DAYS * DAY_MS)
        : '',
    );
    setResult('');
    setVeterinarian('');
    setNotes('');
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const mare = horses.find((h) => h.id === mareId);
    if (!mare) return;
    setSaving(true);
    try {
      await saveReproductionRecord(org, {
        mareId: mare.id,
        mareName: mare.name,
        stallionName,
        eventType,
        eventDateMillis: fromInputDate(eventDate),
        expectedFoalingMillis: expectedFoaling ? fromInputDate(expectedFoaling) : undefined,
        result,
        veterinarian,
        notes,
      });
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      'reproducao_equigestao',
      ['Matriz', 'Garanhão', 'Evento', 'Data', 'Previsão Parto', 'Resultado', 'Veterinário', 'Observações'],
      filtered.map((r) => [
        r.mareName,
        r.stallionName,
        REPRO_EVENT_LABELS[r.eventType],
        formatDate(r.eventDateMillis),
        formatDate(r.expectedFoalingMillis),
        r.result,
        r.veterinarian,
        r.notes,
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: 'reproducao_estacao_monta',
      title: 'Controle Reprodutivo & Estação de Monta',
      subtitle: `${filtered.length} eventos registrados`,
      orgName: org.name,
      landscape: true,
      headers: ['Matriz', 'Garanhão', 'Evento', 'Data', 'Prev. Parto', 'Resultado', 'Veterinário'],
      rows: filtered.map((r) => [
        r.mareName,
        r.stallionName || '—',
        REPRO_EVENT_LABELS[r.eventType],
        formatDate(r.eventDateMillis),
        formatDate(r.expectedFoalingMillis),
        r.result || '—',
        r.veterinarian || '—',
      ]),
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reprodução & Estação de Monta"
        subtitle="Cio, inseminação, transferência de embrião (TE), linha do tempo gestacional e alertas de parto (340 dias)"
        onAdd={() => openNew()}
        addLabel="Novo Evento Reprodutivo"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
      />

      {/* Alertas Automáticos de Parto */}
      {urgentFoalingAlerts.length > 0 && (
        <div className="bg-white border border-amber-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900">
                Alertas Automáticos de Parto Previsto ({urgentFoalingAlerts.length})
              </h3>
            </div>
            <span className="text-xs text-slate-500">Janela de acompanhamento até 30 dias</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {urgentFoalingAlerts.map((item) => {
              const isOverdue = item.alertLevel === 'ATRASADO';
              const isImminent = item.alertLevel === 'IMINENTE';
              const absDays = Math.abs(item.daysRemaining ?? 0);
              return (
                <div
                  key={item.mareId}
                  className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 ${
                    isOverdue || isImminent
                      ? 'bg-red-50/60 border-red-200'
                      : 'bg-amber-50/60 border-amber-200'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {item.mareName}
                      {item.stallionName ? ` × ${item.stallionName}` : ''}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-700">
                      {isOverdue
                        ? `Previsão ultrapassada há ${absDays} dia(s) (${formatDate(item.expectedFoalingMillis)})`
                        : item.daysRemaining === 0
                          ? `Parto previsto para hoje (${formatDate(item.expectedFoalingMillis)})`
                          : `Faltam ${item.daysRemaining} dia(s) · Previsto ${formatDate(item.expectedFoalingMillis)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openNew({
                        mareId: item.mareId,
                        eventType: 'PARTO',
                        stallionName: item.stallionName,
                      })
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-[#14532D] bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Registrar Parto
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cronograma Visual em Linha do Tempo */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-[#14532D] shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Cronograma Visual de Gestação (Linha do Tempo)
              </h3>
              <p className="text-xs text-slate-500">
                Acompanhamento dos 340 dias de gestação, exames e janela de pré-parto por matriz
              </p>
            </div>
          </div>

          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setTimelineFilter('ATIVAS')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                timelineFilter === 'ATIVAS'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Em Gestação ({activeGestations.length})
            </button>
            <button
              type="button"
              onClick={() => setTimelineFilter('TODAS')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                timelineFilter === 'TODAS'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todas ({gestationTimelines.length})
            </button>
          </div>
        </div>

        {visibleTimelines.length === 0 ? (
          <div className="py-8 text-center space-y-2 border border-dashed border-slate-200 rounded-xl">
            <CheckCircle2 className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">
              Nenhuma matriz em acompanhamento gestacional
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Registre uma Inseminação, Transferência de Embrião ou Ultrassom com previsão de parto para acompanhar a linha do tempo.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleTimelines.map((item) => {
              const barColor =
                item.alertLevel === 'ATRASADO' || item.alertLevel === 'IMINENTE'
                  ? 'bg-red-700'
                  : item.alertLevel === 'ATENCAO'
                    ? 'bg-amber-600'
                    : 'bg-[#14532D]';

              const statusTone =
                item.alertLevel === 'ATRASADO' || item.alertLevel === 'IMINENTE'
                  ? 'danger'
                  : item.alertLevel === 'ATENCAO'
                    ? 'warn'
                    : 'ok';

              const statusLabel =
                item.alertLevel === 'CONCLUIDO'
                  ? `Parto realizado em ${formatDate(item.completedParto?.eventDateMillis)}`
                  : item.alertLevel === 'ATRASADO'
                    ? `Parto ultrapassado há ${Math.abs(item.daysRemaining ?? 0)}d`
                    : item.alertLevel === 'IMINENTE'
                      ? `Pré-parto iminente (${item.daysRemaining}d)`
                      : item.alertLevel === 'ATENCAO'
                        ? `Terço final (${item.daysRemaining}d para o parto)`
                        : `Em gestação · faltam ${item.daysRemaining ?? '—'}d`;

              return (
                <div
                  key={item.mareId}
                  className="p-4 border border-slate-200 rounded-xl space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h4 className="text-sm font-semibold text-slate-900">{item.mareName}</h4>
                        <StatusIndicator tone={statusTone} label={statusLabel} />
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Garanhão: <span className="text-slate-700 font-medium">{item.stallionName || '—'}</span>
                        {item.veterinarian ? ` · Vet: ${item.veterinarian}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-semibold text-slate-900">
                          Dia {Math.min(item.daysElapsed, item.totalDays)} / {item.totalDays} ({item.progressPct}%)
                        </p>
                        <p className="text-slate-500">
                          {formatDate(item.conceptionMillis)} → {formatDate(item.expectedFoalingMillis)}
                        </p>
                      </div>
                      {item.alertLevel !== 'CONCLUIDO' && (
                        <button
                          type="button"
                          onClick={() =>
                            openNew({
                              mareId: item.mareId,
                              eventType:
                                item.daysRemaining !== null && item.daysRemaining <= 15
                                  ? 'PARTO'
                                  : 'ULTRASSOM',
                              stallionName: item.stallionName,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {item.daysRemaining !== null && item.daysRemaining <= 15
                            ? 'Registrar Parto'
                            : 'Novo Ultrassom'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visual Horizontal Milestone Track */}
                  <div className="pt-1 pb-2 overflow-x-auto">
                    <div className="min-w-130">
                      <div className="relative h-2.5 bg-slate-100 rounded-full">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${item.progressPct}%` }}
                        />
                        {GESTATION_MILESTONES.map((ms) => {
                          const reached = item.daysElapsed >= ms.day || item.alertLevel === 'CONCLUIDO';
                          return (
                            <div
                              key={ms.day}
                              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                              style={{ left: `${ms.pct}%` }}
                              title={`${ms.label} (Dia ${ms.day})`}
                            >
                              <div
                                className={`w-3 h-3 rounded-full border-2 border-white shadow-xs ${
                                  reached ? barColor : 'bg-slate-300'
                                }`}
                              />
                            </div>
                          );
                        })}
                      </div>

                      <div className="relative h-8 mt-1.5">
                        {GESTATION_MILESTONES.map((ms, idx) => {
                          const alignClass =
                            idx === 0
                              ? 'translate-x-0 text-left'
                              : idx === GESTATION_MILESTONES.length - 1
                                ? '-translate-x-full text-right'
                                : '-translate-x-1/2 text-center';
                          const reached = item.daysElapsed >= ms.day || item.alertLevel === 'CONCLUIDO';
                          return (
                            <div
                              key={ms.day}
                              className={`absolute top-0 ${alignClass}`}
                              style={{ left: `${ms.pct}%` }}
                            >
                              <p
                                className={`text-[10px] leading-tight whitespace-nowrap ${
                                  reached ? 'font-semibold text-slate-800' : 'text-slate-400'
                                }`}
                              >
                                {ms.label}
                              </p>
                              <p className="text-[10px] font-mono tabular-nums text-slate-400">
                                {ms.day}d
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Cycle Events Log */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                    <span className="font-medium text-slate-700">Marcos do ciclo:</span>
                    {item.cycleEvents.map((ev) => (
                      <span key={ev.id} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                        <span className="font-sans font-medium text-slate-800">
                          {REPRO_EVENT_LABELS[ev.eventType]}
                        </span>
                        <span>({formatDate(ev.eventDateMillis)})</span>
                        {ev.result && <span className="font-sans text-slate-500">· {ev.result}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters + Historical Table */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'TODOS' | ReproductionEventType)}
          className={`${inputClass} max-w-xs`}
        >
          <option value="TODOS">Todos os Eventos</option>
          {(Object.keys(REPRO_EVENT_LABELS) as ReproductionEventType[]).map((t) => (
            <option key={t} value={t}>
              {REPRO_EVENT_LABELS[t]}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500 tabular-nums">{filtered.length} registros</span>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum registro reprodutivo"
          description="Controle coberturas, TEs, exames de ultrassom e partos previstos das matrizes."
          actionLabel="Registrar Evento"
          onAction={() => openNew()}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Matriz</th>
                  <th className="py-3 px-4">Garanhão</th>
                  <th className="py-3 px-4">Evento</th>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Prev. Parto</th>
                  <th className="py-3 px-4">Resultado / Vet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900">{r.mareName}</td>
                    <td className="py-3 px-4 text-slate-700">{r.stallionName || '—'}</td>
                    <td className="py-3 px-4 text-xs text-slate-700">{REPRO_EVENT_LABELS[r.eventType]}</td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums">{formatDate(r.eventDateMillis)}</td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-emerald-700 font-medium">
                      {formatDate(r.expectedFoalingMillis)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium text-slate-900">{r.result || '—'}</p>
                      <p className="text-slate-500">{r.veterinarian || '—'}</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Registrar Evento Reprodutivo"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Matriz / Égua *</label>
              <select
                required
                value={mareId}
                onChange={(e) => setMareId(e.target.value)}
                className={inputClass}
              >
                {(mares.length > 0 ? mares : horses).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Garanhão</label>
              <input
                type="text"
                maxLength={80}
                value={stallionName}
                onChange={(e) => setStallionName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Tipo de Evento *</label>
              <select
                value={eventType}
                onChange={(e) => {
                  const nextType = e.target.value as ReproductionEventType;
                  setEventType(nextType);
                  if (nextType === 'INSEMINACAO' || nextType === 'TRANSFERENCIA_EMBRIAO') {
                    setExpectedFoaling(toInputDate(fromInputDate(eventDate) + GESTATION_DAYS * DAY_MS));
                  } else if (nextType === 'PARTO' || nextType === 'CIO') {
                    setExpectedFoaling('');
                  }
                }}
                className={inputClass}
              >
                {(Object.keys(REPRO_EVENT_LABELS) as ReproductionEventType[]).map((t) => (
                  <option key={t} value={t}>
                    {REPRO_EVENT_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Data do Evento *</label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => {
                  setEventDate(e.target.value);
                  if (eventType === 'INSEMINACAO' || eventType === 'TRANSFERENCIA_EMBRIAO') {
                    setExpectedFoaling(toInputDate(fromInputDate(e.target.value) + GESTATION_DAYS * DAY_MS));
                  }
                }}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Previsão de Parto</label>
              <input
                type="date"
                value={expectedFoaling}
                onChange={(e) => setExpectedFoaling(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Veterinário Responsável</label>
              <input
                type="text"
                maxLength={80}
                value={veterinarian}
                onChange={(e) => setVeterinarian(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Resultado / Diagnóstico</label>
              <input
                type="text"
                maxLength={80}
                placeholder="Ex.: Prenhe confirmada, Folículo 38mm, Potro nascido vivo"
                value={result}
                onChange={(e) => setResult(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className={labelClass}>Observações</label>
            <textarea
              rows={2}
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
