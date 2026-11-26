import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Activity, CalendarDays, ChevronLeft, ChevronRight, FileDown, Plus } from 'lucide-react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { saveTrainingRecord, saveTrainingScheduleConfig } from '../../services/firestoreService';
import type { Horse, Organization, TrainingRecord, TrainingRecordKind, TrainingScheduleConfig } from '../../types';
import { exportMonthlyTrainingPdf, exportTableToPdf, exportToCsv } from '../../utils/export';
import {
  currentMonthKey,
  formatCurrency,
  formatDate,
  fromInputDate,
  toInputDate,
  TRAINING_KIND_LABELS,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader } from '../ui/Primitives';

const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MONTH_FULL_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const WEEKDAYS_PT = [
  { day: 0, short: 'Dom', label: 'Domingo' },
  { day: 1, short: 'Seg', label: 'Segunda' },
  { day: 2, short: 'Ter', label: 'Terça' },
  { day: 3, short: 'Qua', label: 'Quarta' },
  { day: 4, short: 'Qui', label: 'Quinta' },
  { day: 5, short: 'Sex', label: 'Sexta' },
  { day: 6, short: 'Sáb', label: 'Sábado' },
];
const DEFAULT_TRAINING_DAYS = [1, 2, 3, 4, 5];

function formatMonthTitlePt(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr);
  if (!yStr || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_FULL_PT[m - 1]} de ${yStr}`;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return currentMonthKey();
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatDurationCompact(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

function getRecentMonthKeys(count: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr);
  if (!yStr || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_SHORT_PT[m - 1]}/${yStr.slice(-2)}`;
}

function getIntensityFactor(intensity: string): number {
  const norm = (intensity || '').toLowerCase();
  if (norm.includes('alta')) return 2.0;
  if (norm.includes('leve')) return 1.0;
  return 1.5;
}

interface TrainingChartRow {
  monthKey: string;
  monthLabel: string;
  leveMin: number;
  moderadaMin: number;
  altaMin: number;
  totalMinutes: number;
  workload: number;
  avgWorkload: number;
  sessions: number;
}

function TrainingEvolutionTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: TrainingChartRow }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const hours = Math.floor(row.totalMinutes / 60);
  const mins = row.totalMinutes % 60;
  const durationDisplay = hours > 0 ? `${hours}h ${mins}min` : `${mins} min`;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1.5 min-w-52">
      <p className="font-semibold text-slate-900">{label}</p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Sessões registradas</span>
        <span className="font-mono tabular-nums font-semibold text-slate-900">{row.sessions}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Tempo total</span>
        <span className="font-mono tabular-nums font-semibold text-slate-900">
          {row.totalMinutes} min ({durationDisplay})
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-600">Carga ponderada</span>
        <span className="font-mono tabular-nums font-semibold text-[#14532D]">{row.workload} pts</span>
      </div>
      <div className="pt-1 border-t border-slate-100 space-y-1 text-[11px] text-slate-500 font-mono tabular-nums">
        <div className="flex justify-between gap-3">
          <span>Leve (1,0x)</span>
          <span>{row.leveMin} min</span>
        </div>
        <div className="flex justify-between gap-3">
          <span>Moderada (1,5x)</span>
          <span>{row.moderadaMin} min</span>
        </div>
        <div className="flex justify-between gap-3">
          <span>Alta (2,0x)</span>
          <span>{row.altaMin} min</span>
        </div>
      </div>
    </div>
  );
}

export function TreinosView({
  org,
  user,
  horses,
  records,
  scheduleConfig,
}: {
  org: Organization;
  user: User;
  horses: Horse[];
  records: TrainingRecord[];
  scheduleConfig: TrainingScheduleConfig | null;
}) {
  const [kindFilter, setKindFilter] = useState<'TODOS' | TrainingRecordKind>('TODOS');
  const [horseFilter, setHorseFilter] = useState<string>('TODOS');
  const [chartMetric, setChartMetric] = useState<'tempo' | 'carga'>('tempo');
  const [chartMonths, setChartMonths] = useState<6 | 12>(6);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => currentMonthKey());
  const [calendarDayFilter, setCalendarDayFilter] = useState<'TODOS' | 'UTEIS' | 'FOLGA'>('TODOS');
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  const [optimisticDays, setOptimisticDays] = useState<number[] | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [open, setOpen] = useState(false);

  const [horseId, setHorseId] = useState('');
  const [recordKind, setRecordKind] = useState<TrainingRecordKind>('TREINO');
  const [modality, setModality] = useState('Marcha');
  const [intensity, setIntensity] = useState('Moderada');
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [eventName, setEventName] = useState('');
  const [placement, setPlacement] = useState('');
  const [prizeAmount, setPrizeAmount] = useState('0');
  const [entryCost, setEntryCost] = useState('0');
  const [trainerName, setTrainerName] = useState('');
  const [dateStr, setDateStr] = useState(toInputDate());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () =>
      records.filter((r) => {
        if (kindFilter !== 'TODOS' && r.recordKind !== kindFilter) return false;
        if (horseFilter !== 'TODOS' && r.horseId !== horseFilter) return false;
        return true;
      }),
    [records, kindFilter, horseFilter],
  );

  const totalPrizes = useMemo(() => filtered.reduce((s, r) => s + r.prizeAmount, 0), [filtered]);

  const chartData = useMemo<TrainingChartRow[]>(() => {
    const keys = getRecentMonthKeys(chartMonths);
    const map = new Map<string, TrainingChartRow>();
    keys.forEach((k) => {
      map.set(k, {
        monthKey: k,
        monthLabel: formatMonthLabel(k),
        leveMin: 0,
        moderadaMin: 0,
        altaMin: 0,
        totalMinutes: 0,
        workload: 0,
        avgWorkload: 0,
        sessions: 0,
      });
    });

    filtered.forEach((r) => {
      if (!r.dateMillis) return;
      const d = new Date(r.dateMillis);
      const mKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = map.get(mKey);
      if (!bucket) return;

      const mins = Math.max(0, Number(r.durationMinutes) || 0);
      const factor = getIntensityFactor(r.intensity);
      bucket.sessions += 1;
      bucket.totalMinutes += mins;
      bucket.workload += Math.round(mins * factor);

      if (factor <= 1.0) {
        bucket.leveMin += mins;
      } else if (factor >= 2.0) {
        bucket.altaMin += mins;
      } else {
        bucket.moderadaMin += mins;
      }
    });

    return keys.map((k) => {
      const row = map.get(k)!;
      return {
        ...row,
        avgWorkload: row.sessions > 0 ? Math.round(row.workload / row.sessions) : 0,
      };
    });
  }, [filtered, chartMonths]);

  const chartTotals = useMemo(() => {
    return chartData.reduce(
      (acc, r) => {
        acc.minutes += r.totalMinutes;
        acc.workload += r.workload;
        acc.sessions += r.sessions;
        return acc;
      },
      { minutes: 0, workload: 0, sessions: 0 },
    );
  }, [chartData]);

  const activeTrainingDays = useMemo(() => {
    if (optimisticDays) return optimisticDays;
    if (scheduleConfig && Array.isArray(scheduleConfig.trainingDays)) {
      return scheduleConfig.trainingDays;
    }
    return DEFAULT_TRAINING_DAYS;
  }, [optimisticDays, scheduleConfig]);

  const trainingDaysSet = useMemo(() => new Set(activeTrainingDays), [activeTrainingDays]);

  const visibleWeekdays = useMemo(() => {
    if (calendarDayFilter === 'UTEIS') {
      return WEEKDAYS_PT.filter((w) => trainingDaysSet.has(w.day));
    }
    if (calendarDayFilter === 'FOLGA') {
      return WEEKDAYS_PT.filter((w) => !trainingDaysSet.has(w.day));
    }
    return WEEKDAYS_PT;
  }, [calendarDayFilter, trainingDaysSet]);

  const recordsByDate = useMemo(() => {
    const map = new Map<string, TrainingRecord[]>();
    filtered.forEach((r) => {
      if (!r.dateMillis) return;
      const key = toInputDate(r.dateMillis);
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    });
    return map;
  }, [filtered]);

  const calendarWeeks = useMemo(() => {
    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    if (!year || monthIdx < 0 || monthIdx > 11) return [];

    const firstDay = new Date(year, monthIdx, 1);
    const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
    const startOffset = firstDay.getDay();

    const weeks: Array<Array<{ dateStr: string; dayNum: number; weekday: number } | null>> = [];
    let currentWeek: Array<{ dateStr: string; dayNum: number; weekday: number } | null> = Array(7).fill(null);

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const slot = (startOffset + dayNum - 1) % 7;
      const dateStr = `${yStr}-${mStr}-${String(dayNum).padStart(2, '0')}`;
      currentWeek[slot] = { dateStr, dayNum, weekday: slot };
      if (slot === 6 || dayNum === daysInMonth) {
        weeks.push(currentWeek);
        currentWeek = Array(7).fill(null);
      }
    }

    return weeks.filter((week) =>
      visibleWeekdays.some((w) => week[w.day] !== null),
    );
  }, [selectedMonth, visibleWeekdays]);

  const calendarVisibleStats = useMemo(() => {
    let sessions = 0;
    let minutes = 0;
    let daysWithSessions = 0;
    calendarWeeks.forEach((week) => {
      visibleWeekdays.forEach((w) => {
        const cell = week[w.day];
        if (!cell) return;
        const dayList = recordsByDate.get(cell.dateStr) || [];
        if (dayList.length > 0) {
          daysWithSessions += 1;
          sessions += dayList.length;
          minutes += dayList.reduce((s, r) => s + (Number(r.durationMinutes) || 0), 0);
        }
      });
    });
    return { sessions, minutes, daysWithSessions };
  }, [calendarWeeks, visibleWeekdays, recordsByDate]);

  async function updateTrainingDays(nextDays: number[]) {
    const sorted = Array.from(new Set(nextDays)).sort((a, b) => a - b);
    setOptimisticDays(sorted);
    setSavingSchedule(true);
    setScheduleError('');
    try {
      await saveTrainingScheduleConfig(org, user, sorted, scheduleConfig);
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : 'Erro ao salvar configuração dos dias de treino.');
    } finally {
      setOptimisticDays(null);
      setSavingSchedule(false);
    }
  }

  function handleToggleTrainingDay(day: number) {
    const next = trainingDaysSet.has(day)
      ? activeTrainingDays.filter((d) => d !== day)
      : [...activeTrainingDays, day];
    void updateTrainingDays(next);
  }

  function openNew(presetDateStr?: string) {
    setHorseId(horseFilter !== 'TODOS' ? horseFilter : horses[0]?.id || '');
    setRecordKind('TREINO');
    setModality('Marcha');
    setIntensity('Moderada');
    setDurationMinutes('45');
    setEventName('');
    setPlacement('');
    setPrizeAmount('0');
    setEntryCost('0');
    setTrainerName('');
    setDateStr(presetDateStr || toInputDate());
    setNotes('');
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const horse = horses.find((h) => h.id === horseId);
    if (!horse) return;
    setSaving(true);
    try {
      await saveTrainingRecord(org, {
        horseId: horse.id,
        horseName: horse.name,
        recordKind,
        modality,
        intensity,
        durationMinutes: Number(durationMinutes) || 0,
        eventName,
        placement,
        prizeAmount: Number(prizeAmount) || 0,
        entryCost: Number(entryCost) || 0,
        trainerName,
        dateMillis: fromInputDate(dateStr),
        notes,
      });
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      'treinos_competicoes_equigestao',
      ['Data', 'Animal', 'Tipo', 'Modalidade', 'Duração (min)', 'Evento', 'Colocação', 'Premiação', 'Inscrição', 'Treinador'],
      filtered.map((r) => [
        formatDate(r.dateMillis),
        r.horseName,
        TRAINING_KIND_LABELS[r.recordKind],
        r.modality,
        r.durationMinutes,
        r.eventName,
        r.placement,
        r.prizeAmount.toFixed(2),
        r.entryCost.toFixed(2),
        r.trainerName,
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: 'treinos_competicoes',
      title: 'Relatório de Treinos & Competições',
      subtitle: `${filtered.length} registros · Premiações: ${formatCurrency(totalPrizes)}`,
      orgName: org.name,
      landscape: true,
      headers: ['Data', 'Animal', 'Tipo', 'Modalidade', 'Evento / Duração', 'Colocação', 'Premiação'],
      rows: filtered.map((r) => [
        formatDate(r.dateMillis),
        r.horseName,
        TRAINING_KIND_LABELS[r.recordKind],
        r.modality,
        r.recordKind === 'COMPETICAO' ? r.eventName || '—' : `${r.durationMinutes} min (${r.intensity})`,
        r.placement || '—',
        formatCurrency(r.prizeAmount),
      ]),
    });
  }

  function handleExportMonthlyPdf() {
    exportMonthlyTrainingPdf({
      orgName: org.name,
      monthKey: selectedMonth,
      horses,
      records,
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Treinos & Competições"
        subtitle="Rotina de pista, carga de trabalho, treinadores, provas oficiais e premiações"
        onAdd={() => openNew()}
        addLabel="Novo Treino / Prova"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        extraActions={
          <div className="inline-flex items-center gap-2">
            <input
              type="month"
              aria-label="Mês do relatório mensal de treinos"
              value={selectedMonth}
              onChange={(e) => {
                setSelectedMonth(e.target.value || currentMonthKey());
                setSelectedDateStr(null);
              }}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
            />
            <button
              type="button"
              onClick={handleExportMonthlyPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              Relatório Mensal PDF
            </button>
          </div>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['TODOS', 'TREINO', 'COMPETICAO'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKindFilter(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  kindFilter === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {k === 'TODOS' ? 'Todos' : TRAINING_KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <select
            aria-label="Filtrar treinos por animal"
            value={horseFilter}
            onChange={(e) => setHorseFilter(e.target.value)}
            className={`${inputClass} sm:w-56`}
          >
            <option value="TODOS">Todos os Animais</option>
            {horses.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
        <div className="text-xs text-slate-600">
          Premiações acumuladas:{' '}
          <strong className="font-mono tabular-nums text-emerald-700">{formatCurrency(totalPrizes)}</strong>
        </div>
      </div>

      {/* Gráfico de Evolução de Tempo e Carga de Trabalho */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div className="flex items-start gap-2">
            <Activity className="w-4 h-4 text-[#14532D] shrink-0 mt-1" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Evolução de Tempo &amp; Carga de Trabalho ({chartMonths} meses)
              </h3>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {chartTotals.sessions} sessões · {chartTotals.minutes} min totais · Carga acumulada:{' '}
                {chartTotals.workload} pts
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setChartMetric('tempo')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  chartMetric === 'tempo' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tempo por Intensidade
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('carga')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  chartMetric === 'carga' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Carga de Trabalho
              </button>
            </div>

            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setChartMonths(6)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  chartMonths === 6 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                6 meses
              </button>
              <button
                type="button"
                onClick={() => setChartMonths(12)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  chartMonths === 12 ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                12 meses
              </button>
            </div>
          </div>
        </div>

        {chartTotals.sessions === 0 ? (
          <div className="h-56 flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-slate-700">
              Sem dados de treino nos últimos {chartMonths} meses para o filtro atual
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Registre sessões de treino com duração e intensidade para acompanhar a curva de condicionamento.
            </p>
          </div>
        ) : (
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                  tickFormatter={(v: number) => (chartMetric === 'tempo' ? `${v}m` : `${v}`)}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  allowDecimals={false}
                />
                <Tooltip content={<TrainingEvolutionTooltip />} cursor={{ fill: '#F8FAFC' }} />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                {chartMetric === 'tempo' ? (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="leveMin"
                      stackId="mins"
                      name="Leve (min)"
                      fill="#94A3B8"
                      maxBarSize={36}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="moderadaMin"
                      stackId="mins"
                      name="Moderada (min)"
                      fill="#15803D"
                      maxBarSize={36}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="altaMin"
                      stackId="mins"
                      name="Alta (min)"
                      fill="#D97706"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="sessions"
                      name="Sessões"
                      stroke="#0F172A"
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: '#0F172A', strokeWidth: 0 }}
                    />
                  </>
                ) : (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="workload"
                      name="Carga Ponderada (pts)"
                      fill="#14532D"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="avgWorkload"
                      name="Média / Sessão (pts)"
                      stroke="#D97706"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#D97706', strokeWidth: 0 }}
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Calendário de Treinos & Configuração de Dias da Semana */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-2">
            <CalendarDays className="w-4 h-4 text-[#14532D] shrink-0 mt-1" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">
                  Calendário de Treinos — {formatMonthTitlePt(selectedMonth)}
                </h3>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Mês anterior"
                    onClick={() => {
                      setSelectedMonth((m) => shiftMonthKey(m, -1));
                      setSelectedDateStr(null);
                    }}
                    className="p-1 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Próximo mês"
                    onClick={() => {
                      setSelectedMonth((m) => shiftMonthKey(m, 1));
                      setSelectedDateStr(null);
                    }}
                    className="p-1 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {calendarVisibleStats.sessions} sessão(ões) · {formatDurationCompact(calendarVisibleStats.minutes)} em{' '}
                {calendarVisibleStats.daysWithSessions} dia(s) com atividade
              </p>
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            {[
              { id: 'TODOS', label: 'Todos os dias' },
              { id: 'UTEIS', label: 'Dias úteis (Treino)' },
              { id: 'FOLGA', label: 'Dias de folga' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setCalendarDayFilter(opt.id as 'TODOS' | 'UTEIS' | 'FOLGA');
                  setSelectedDateStr(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  calendarDayFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Configuração dos Dias da Semana */}
        <div className="pt-3 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-700">Dias da semana com treino:</span>
            <div className="inline-flex flex-wrap items-center gap-1.5">
              {WEEKDAYS_PT.map((w) => {
                const active = trainingDaysSet.has(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleTrainingDay(w.day)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#14532D] text-white border-[#14532D]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {w.short}
                  </button>
                );
              })}
            </div>
            {savingSchedule && <span className="text-xs text-slate-500">Salvando...</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => void updateTrainingDays([1, 2, 3, 4, 5])}
              className="px-2 py-1 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Padrão Seg–Sex
            </button>
            <button
              type="button"
              onClick={() => void updateTrainingDays([1, 2, 3, 4, 5, 6])}
              className="px-2 py-1 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Seg–Sáb
            </button>
            <span>
              · Folga:{' '}
              {WEEKDAYS_PT.filter((w) => !trainingDaysSet.has(w.day))
                .map((w) => w.short)
                .join(', ') || 'Nenhum dia'}
            </span>
          </div>
        </div>

        {scheduleError && (
          <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {scheduleError}
          </div>
        )}

        {/* Grade do Calendário */}
        {visibleWeekdays.length === 0 ? (
          <div className="border border-slate-200 rounded-lg p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-800">
              {calendarDayFilter === 'UTEIS'
                ? 'Nenhum dia útil de treino selecionado na semana.'
                : 'Todos os dias da semana estão marcados como treino (sem dias de folga).'}
            </p>
            <p className="text-xs text-slate-500">
              Ajuste os dias da semana acima ou altere o filtro para "Todos os dias".
            </p>
          </div>
        ) : (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div
              className="grid bg-slate-50 border-b border-slate-200"
              style={{ gridTemplateColumns: `repeat(${visibleWeekdays.length}, minmax(0, 1fr))` }}
            >
              {visibleWeekdays.map((w) => {
                const isWorkday = trainingDaysSet.has(w.day);
                return (
                  <div
                    key={w.day}
                    className="py-2 px-2.5 text-xs font-semibold text-slate-700 border-r last:border-r-0 border-slate-200 flex items-center justify-between gap-1"
                  >
                    <span>{w.short}</span>
                    <span className={`text-[11px] font-normal ${isWorkday ? 'text-[#14532D]' : 'text-slate-400'}`}>
                      {isWorkday ? 'Treino' : 'Folga'}
                    </span>
                  </div>
                );
              })}
            </div>

            {calendarWeeks.map((week, wIdx) => (
              <div
                key={wIdx}
                className="grid border-b last:border-b-0 border-slate-200"
                style={{ gridTemplateColumns: `repeat(${visibleWeekdays.length}, minmax(0, 1fr))` }}
              >
                {visibleWeekdays.map((w) => {
                  const cell = week[w.day];
                  if (!cell) {
                    return (
                      <div
                        key={w.day}
                        className="min-h-[84px] p-2 bg-slate-50/50 border-r last:border-r-0 border-slate-200"
                      />
                    );
                  }
                  const isWorkday = trainingDaysSet.has(w.day);
                  const dayRecords = recordsByDate.get(cell.dateStr) || [];
                  const isSelected = selectedDateStr === cell.dateStr;
                  const isToday = cell.dateStr === toInputDate();

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedDateStr(isSelected ? null : cell.dateStr)}
                      className={`min-h-[84px] p-2 text-left align-top border-r last:border-r-0 border-slate-200 transition-colors cursor-pointer flex flex-col justify-between gap-1.5 ${
                        isSelected
                          ? 'bg-emerald-50/70 ring-1 ring-inset ring-[#14532D]'
                          : isWorkday
                            ? 'bg-white hover:bg-slate-50/80'
                            : 'bg-slate-50/70 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            isToday ? 'text-[#14532D] underline underline-offset-2' : 'text-slate-800'
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                        {dayRecords.length > 0 && (
                          <span className="text-[11px] font-mono tabular-nums text-[#14532D] font-medium">
                            {dayRecords.length}x
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 w-full">
                        {dayRecords.slice(0, 2).map((r) => (
                          <div
                            key={r.id}
                            className="text-[11px] leading-tight truncate text-slate-700"
                          >
                            <span className="font-medium text-slate-900">{r.horseName}</span>
                            {' · '}
                            <span className="font-mono tabular-nums text-slate-500">
                              {r.recordKind === 'COMPETICAO' ? 'Prova' : `${r.durationMinutes}m`}
                            </span>
                          </div>
                        ))}
                        {dayRecords.length > 2 && (
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            +{dayRecords.length - 2} mais
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Detalhe do Dia Selecionado no Calendário */}
        {selectedDateStr && (
          <div className="pt-3 border-t border-slate-200 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-700">
                <span className="font-semibold text-slate-900 font-mono tabular-nums">
                  {selectedDateStr.split('-').reverse().join('/')}
                </span>
                {' · '}
                <span>
                  {trainingDaysSet.has(new Date(`${selectedDateStr}T12:00:00`).getDay())
                    ? 'Dia útil de treino'
                    : 'Dia de folga'}
                </span>
                {' · '}
                <span>{(recordsByDate.get(selectedDateStr) || []).length} registro(s)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNew(selectedDateStr)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Registrar neste dia
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDateStr(null)}
                  className="px-2.5 py-1 text-xs text-slate-600 border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            </div>

            {(recordsByDate.get(selectedDateStr) || []).length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma sessão ou prova registrada nesta data.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {(recordsByDate.get(selectedDateStr) || []).map((r) => (
                  <div key={r.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{r.horseName}</span>
                      {' · '}
                      <span className="text-slate-700">{r.modality}</span>
                      {' · '}
                      <span className="text-slate-500">{TRAINING_KIND_LABELS[r.recordKind]}</span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-600">
                      {r.recordKind === 'COMPETICAO'
                        ? `${r.eventName || 'Prova'}${r.placement ? ` (${r.placement})` : ''}`
                        : `${r.durationMinutes} min · ${r.intensity}`}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum treino ou prova registrado"
          description="Registre sessões de trabalho diário ou resultados em provas e exposições."
          actionLabel="Registrar Treino / Prova"
          onAction={() => openNew()}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Animal</th>
                  <th className="py-3 px-4">Tipo / Modalidade</th>
                  <th className="py-3 px-4">Detalhes / Evento</th>
                  <th className="py-3 px-4">Treinador</th>
                  <th className="py-3 px-4 text-right">Premiação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-xs font-mono tabular-nums">{formatDate(r.dateMillis)}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{r.horseName}</td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-medium text-slate-900">{r.modality}</p>
                      <p className="text-slate-500">{TRAINING_KIND_LABELS[r.recordKind]}</p>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {r.recordKind === 'COMPETICAO' ? (
                        <>
                          <p className="font-medium text-slate-900">{r.eventName || 'Prova'}</p>
                          <p className="text-slate-500">{r.placement || 'Participação'}</p>
                        </>
                      ) : (
                        <p className="text-slate-700 font-mono tabular-nums">
                          {r.durationMinutes} min · Intensidade {r.intensity}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{r.trainerName || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {r.prizeAmount > 0 ? formatCurrency(r.prizeAmount) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Registrar Treino ou Competição">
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
                value={recordKind}
                onChange={(e) => setRecordKind(e.target.value as TrainingRecordKind)}
                className={inputClass}
              >
                {(Object.keys(TRAINING_KIND_LABELS) as TrainingRecordKind[]).map((k) => (
                  <option key={k} value={k}>
                    {TRAINING_KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Modalidade *</label>
              <input
                type="text"
                required
                maxLength={60}
                value={modality}
                onChange={(e) => setModality(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Data *</label>
              <input
                type="date"
                required
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Intensidade</label>
              <select
                value={intensity}
                onChange={(e) => setIntensity(e.target.value)}
                className={inputClass}
              >
                <option value="Leve">Leve</option>
                <option value="Moderada">Moderada</option>
                <option value="Alta">Alta</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Duração (minutos)</label>
              <input
                type="number"
                min="0"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            {recordKind === 'COMPETICAO' && (
              <>
                <div>
                  <label className={labelClass}>Nome do Evento / Prova</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Colocação</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={placement}
                    onChange={(e) => setPlacement(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Premiação (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={prizeAmount}
                    onChange={(e) => setPrizeAmount(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Custo de Inscrição (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={entryCost}
                    onChange={(e) => setEntryCost(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </>
            )}
            <div className="sm:col-span-2">
              <label className={labelClass}>Treinador / Apresentador</label>
              <input
                type="text"
                maxLength={80}
                value={trainerName}
                onChange={(e) => setTrainerName(e.target.value)}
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
