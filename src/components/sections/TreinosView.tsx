import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileDown,
  FileText,
  Plus,
  Search,
} from 'lucide-react';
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
  HORSE_SEX_LABELS,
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

function formatDateWithWeekday(millis?: number): string {
  if (!millis) return '—';
  const d = new Date(millis);
  const weekdayShort = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][d.getDay()];
  return `${formatDate(millis)} (${weekdayShort})`;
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

  const [selectedHistoryHorseId, setSelectedHistoryHorseId] = useState<string>('');
  const [expandedRecordIds, setExpandedRecordIds] = useState<Set<string>>(new Set());
  const [historyKindFilter, setHistoryKindFilter] = useState<'TODOS' | TrainingRecordKind>('TODOS');
  const [historySearch, setHistorySearch] = useState<string>('');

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

  const activeHistoryHorseId = useMemo(() => {
    if (selectedHistoryHorseId && horses.some((h) => h.id === selectedHistoryHorseId)) {
      return selectedHistoryHorseId;
    }
    if (horseFilter !== 'TODOS' && horses.some((h) => h.id === horseFilter)) {
      return horseFilter;
    }
    return horses[0]?.id || '';
  }, [selectedHistoryHorseId, horseFilter, horses]);

  const activeHistoryHorse = useMemo(
    () => horses.find((h) => h.id === activeHistoryHorseId) || null,
    [horses, activeHistoryHorseId],
  );

  const horseChronologicalRecords = useMemo(() => {
    if (!activeHistoryHorseId) return [];
    return records
      .filter((r) => r.horseId === activeHistoryHorseId)
      .sort((a, b) => (b.dateMillis || 0) - (a.dateMillis || 0));
  }, [records, activeHistoryHorseId]);

  const filteredHorseRecords = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    return horseChronologicalRecords.filter((r) => {
      if (historyKindFilter !== 'TODOS' && r.recordKind !== historyKindFilter) return false;
      if (query) {
        const matchModality = (r.modality || '').toLowerCase().includes(query);
        const matchNotes = (r.notes || '').toLowerCase().includes(query);
        const matchTrainer = (r.trainerName || '').toLowerCase().includes(query);
        const matchEvent = (r.eventName || '').toLowerCase().includes(query);
        const matchPlacement = (r.placement || '').toLowerCase().includes(query);
        const matchIntensity = (r.intensity || '').toLowerCase().includes(query);
        if (!matchModality && !matchNotes && !matchTrainer && !matchEvent && !matchPlacement && !matchIntensity) {
          return false;
        }
      }
      return true;
    });
  }, [horseChronologicalRecords, historyKindFilter, historySearch]);

  const horseHistoryStats = useMemo(() => {
    let totalMinutes = 0;
    let totalWorkload = 0;
    let notesCount = 0;
    let totalPrizes = 0;
    let totalEntries = 0;
    let competitionsCount = 0;
    let trainingsCount = 0;
    let highIntensityCount = 0;

    horseChronologicalRecords.forEach((r) => {
      const mins = Math.max(0, Number(r.durationMinutes) || 0);
      const factor = getIntensityFactor(r.intensity);
      totalMinutes += mins;
      totalWorkload += Math.round(mins * factor);
      if ((r.notes || '').trim().length > 0) {
        notesCount += 1;
      }
      if (r.recordKind === 'COMPETICAO') {
        competitionsCount += 1;
        totalPrizes += Number(r.prizeAmount) || 0;
        totalEntries += Number(r.entryCost) || 0;
      } else {
        trainingsCount += 1;
      }
      if (factor >= 2.0) {
        highIntensityCount += 1;
      }
    });

    const totalSessions = horseChronologicalRecords.length;
    const avgMinutes = totalSessions > 0 ? Math.round(totalMinutes / totalSessions) : 0;
    const avgWorkload = totalSessions > 0 ? Math.round(totalWorkload / totalSessions) : 0;

    return {
      totalSessions,
      trainingsCount,
      competitionsCount,
      totalMinutes,
      totalWorkload,
      notesCount,
      totalPrizes,
      totalEntries,
      netPrizes: totalPrizes - totalEntries,
      avgMinutes,
      avgWorkload,
      highIntensityCount,
    };
  }, [horseChronologicalRecords]);

  function toggleExpandRecord(id: string) {
    setExpandedRecordIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleExpandAllRecords() {
    setExpandedRecordIds(new Set(filteredHorseRecords.map((r) => r.id)));
  }

  function handleCollapseAllRecords() {
    setExpandedRecordIds(new Set());
  }

  function openNew(presetDateStr?: string, presetHorseId?: string) {
    setHorseId(presetHorseId || (horseFilter !== 'TODOS' ? horseFilter : horses[0]?.id || ''));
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
          <div className="border border-slate-200 rounded-lg overflow-x-auto touch-pan-x">
            <div className="min-w-[560px] lg:min-w-0">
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

      {/* Visualização Detalhada em Lista Expansível: Histórico Cronológico & Notas Técnicas por Animal */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#14532D]" />
              <h3 className="text-base font-semibold text-slate-900">
                Histórico Cronológico &amp; Pareceres Técnicos por Cavalo
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Linha do tempo expansível com notas técnicas, evolução de intensidade, pareceres de pista e resultados em competições
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="history-horse-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Cavalo Selecionado:
              </label>
              <select
                id="history-horse-select"
                value={activeHistoryHorseId}
                onChange={(e) => {
                  setSelectedHistoryHorseId(e.target.value);
                  setExpandedRecordIds(new Set());
                }}
                className={`${inputClass} sm:w-60 font-medium`}
              >
                {horses.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} {h.breed ? `(${h.breed})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {activeHistoryHorse && (
              <button
                type="button"
                onClick={() => openNew(undefined, activeHistoryHorse.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Treino para {activeHistoryHorse.name}
              </button>
            )}
          </div>
        </div>

        {/* Ficha & Indicadores do Animal */}
        {activeHistoryHorse ? (
          <div className="space-y-4">
            <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900 text-sm">{activeHistoryHorse.name}</span>
                  {activeHistoryHorse.registrationNumber && (
                    <span className="font-mono text-slate-500 text-[11px]">
                      Reg: {activeHistoryHorse.registrationNumber}
                    </span>
                  )}
                </div>
                <div className="text-slate-600 space-x-1.5">
                  <span>Raça: <strong>{activeHistoryHorse.breed || 'Não inf.'}</strong></span>
                  <span>·</span>
                  <span>Pelagem: <strong>{activeHistoryHorse.coat || 'Não inf.'}</strong></span>
                  <span>·</span>
                  <span>Categoria: <strong>{activeHistoryHorse.category || 'Geral'}</strong></span>
                  <span>·</span>
                  <span>Sexo: <strong>{HORSE_SEX_LABELS[activeHistoryHorse.sex] || activeHistoryHorse.sex}</strong></span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-slate-200">
                <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-slate-700 font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Sessões:</span> <strong>{horseHistoryStats.totalSessions}</strong>
                </div>
                <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-slate-700 font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Tempo:</span> <strong>{formatDurationCompact(horseHistoryStats.totalMinutes)}</strong>
                </div>
                <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-slate-700 font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Carga:</span> <strong className="text-[#14532D]">{horseHistoryStats.totalWorkload} pts</strong>
                </div>
                <div className="px-2.5 py-1 bg-white border border-slate-200 rounded-md text-slate-700 font-mono tabular-nums">
                  <span className="text-slate-500 font-sans">Notas:</span> <strong className="text-emerald-700">{horseHistoryStats.notesCount}</strong>
                </div>
                {horseHistoryStats.totalPrizes > 0 && (
                  <div className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-md text-emerald-800 font-mono tabular-nums">
                    <span className="text-emerald-700 font-sans">Prêmios:</span> <strong>{formatCurrency(horseHistoryStats.totalPrizes)}</strong>
                  </div>
                )}
              </div>
            </div>

            {/* Barra de Busca, Filtro de Tipo e Controles de Expansão */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-48 sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Filtrar notas, modalidade, treinador..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
                  />
                </div>

                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {(['TODOS', 'TREINO', 'COMPETICAO'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setHistoryKindFilter(k)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        historyKindFilter === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {k === 'TODOS'
                        ? `Todos (${horseChronologicalRecords.length})`
                        : k === 'TREINO'
                          ? `Treinos (${horseHistoryStats.trainingsCount})`
                          : `Provas (${horseHistoryStats.competitionsCount})`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 font-mono tabular-nums">
                  {filteredHorseRecords.length} {filteredHorseRecords.length === 1 ? 'registro' : 'registros'}
                </span>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={handleExpandAllRecords}
                  disabled={filteredHorseRecords.length === 0}
                  className="px-2 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Expandir Todos
                </button>
                <button
                  type="button"
                  onClick={handleCollapseAllRecords}
                  disabled={expandedRecordIds.size === 0}
                  className="px-2 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Recolher Todos
                </button>
              </div>
            </div>

            {/* Lista Cronológica Expansível */}
            {filteredHorseRecords.length === 0 ? (
              <div className="border border-dashed border-slate-200 rounded-lg p-8 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  {horseChronologicalRecords.length === 0
                    ? `Nenhum treino ou prova registrado para ${activeHistoryHorse.name}`
                    : 'Nenhum registro corresponde aos filtros selecionados'}
                </p>
                <p className="text-xs text-slate-500">
                  {horseChronologicalRecords.length === 0
                    ? 'Clique no botão abaixo para adicionar a primeira sessão de treino ou participação em prova com anotações técnicas.'
                    : 'Tente alterar a busca textual ou o filtro de categoria.'}
                </p>
                {horseChronologicalRecords.length === 0 && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => openNew(undefined, activeHistoryHorse.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Registrar Primeiro Treino
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredHorseRecords.map((r) => {
                  const isExpanded = expandedRecordIds.has(r.id);
                  const factor = getIntensityFactor(r.intensity);
                  const workloadPts = Math.round((Number(r.durationMinutes) || 0) * factor);
                  const hasNotes = Boolean((r.notes || '').trim());

                  return (
                    <div
                      key={r.id}
                      className={`border rounded-lg transition-colors overflow-hidden ${
                        isExpanded
                          ? 'border-[#14532D]/40 bg-white shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      {/* Linha Resumo Clicável */}
                      <button
                        type="button"
                        onClick={() => toggleExpandRecord(r.id)}
                        className="w-full p-3 text-left flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 text-xs">
                          {/* Data e Dia da Semana */}
                          <span className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatDateWithWeekday(r.dateMillis)}
                          </span>

                          <span className="text-slate-300">·</span>

                          {/* Tipo */}
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                              r.recordKind === 'COMPETICAO'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            {r.recordKind === 'COMPETICAO' ? 'Competição' : 'Treino'}
                          </span>

                          {/* Modalidade */}
                          <span className="font-semibold text-slate-800">{r.modality}</span>

                          <span className="text-slate-300">·</span>

                          {/* Duração / Intensidade ou Prova */}
                          {r.recordKind === 'COMPETICAO' ? (
                            <span className="text-slate-700">
                              {r.eventName || 'Prova'} {r.placement ? `(${r.placement})` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-600 font-mono tabular-nums">
                              {r.durationMinutes} min · {r.intensity} ({factor.toFixed(1)}x)
                            </span>
                          )}

                          {/* Treinador */}
                          {r.trainerName && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-500">
                                Treinador: <span className="text-slate-700">{r.trainerName}</span>
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center justify-between md:justify-end gap-3 text-xs shrink-0">
                          {/* Indicador de Nota Técnica */}
                          {hasNotes ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-emerald-800 bg-emerald-50/70 border border-emerald-200 rounded">
                              <FileText className="w-3 h-3 text-emerald-700" />
                              Nota Técnica
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">Sem nota</span>
                          )}

                          {/* Pts de Carga ou Premiação */}
                          <div className="font-mono tabular-nums font-semibold text-right min-w-16">
                            {r.recordKind === 'COMPETICAO' ? (
                              r.prizeAmount > 0 ? (
                                <span className="text-emerald-700">{formatCurrency(r.prizeAmount)}</span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )
                            ) : (
                              <span className="text-slate-700">{workloadPts} pts</span>
                            )}
                          </div>

                          <div className="p-1 text-slate-400 hover:text-slate-700">
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-slate-600" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-500" />
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Gaveta de Detalhes Expansível */}
                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-100 bg-slate-50/40 space-y-3.5">
                          {/* Bloco de Parecer Técnico & Notas */}
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                              <FileText className="w-3.5 h-3.5 text-[#14532D]" />
                              <span>Parecer Técnico &amp; Observações Clínico-Comportamentais</span>
                            </div>

                            {hasNotes ? (
                              <div className="bg-white border border-slate-200 rounded-lg p-3.5 text-xs text-slate-800 leading-relaxed font-sans whitespace-pre-line shadow-2xs">
                                {r.notes}
                              </div>
                            ) : (
                              <div className="bg-white border border-dashed border-slate-200 rounded-lg p-3 text-xs text-slate-500 italic">
                                Nenhuma anotação técnica ou comportamento de pista registrado para esta sessão.
                              </div>
                            )}
                          </div>

                          {/* Parâmetros Técnicos Estruturados */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Tipo de Registro</span>
                              <strong className="text-slate-900">
                                {r.recordKind === 'COMPETICAO' ? 'Prova / Competição' : 'Treino de Rotina'}
                              </strong>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Modalidade</span>
                              <strong className="text-slate-900">{r.modality}</strong>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Volume / Duração</span>
                              <strong className="font-mono tabular-nums text-slate-900">{r.durationMinutes} minutos</strong>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Intensidade / Fator</span>
                              <strong className="text-slate-900">
                                {r.intensity} ({factor.toFixed(1)}x)
                              </strong>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Carga de Trabalho</span>
                              <strong className="font-mono tabular-nums text-[#14532D]">{workloadPts} pts</strong>
                            </div>

                            <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                              <span className="text-[11px] text-slate-500 block">Treinador / Resp.</span>
                              <strong className="text-slate-900 truncate block">{r.trainerName || '—'}</strong>
                            </div>
                          </div>

                          {/* Detalhes Financeiros / Competição se aplicável */}
                          {r.recordKind === 'COMPETICAO' && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-1">
                              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                                <span className="text-[11px] text-slate-500 block">Nome do Evento</span>
                                <strong className="text-slate-900">{r.eventName || '—'}</strong>
                              </div>
                              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                                <span className="text-[11px] text-slate-500 block">Colocação</span>
                                <strong className="text-slate-900">{r.placement || 'Participação'}</strong>
                              </div>
                              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                                <span className="text-[11px] text-slate-500 block">Premiação Bruta</span>
                                <strong className="font-mono tabular-nums text-emerald-700">
                                  {formatCurrency(r.prizeAmount)}
                                </strong>
                              </div>
                              <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                                <span className="text-[11px] text-slate-500 block">Custo de Inscrição</span>
                                <strong className="font-mono tabular-nums text-slate-700">
                                  {formatCurrency(r.entryCost)}
                                </strong>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="border border-dashed border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
            Nenhum cavalo cadastrado no plantel para exibir histórico individual.
          </div>
        )}
      </div>

      {/* Tabela Consolidada de Treinos & Provas */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Tabela Consolidada de Treinos &amp; Provas
          </h3>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {filtered.length} registro(s) encontrado(s)
          </span>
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
      </div>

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
