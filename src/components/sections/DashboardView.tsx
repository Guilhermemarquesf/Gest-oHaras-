import React from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  PackageCheck,
  PieChart as PieChartIcon,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { seedDemoData } from '../../services/firestoreService';
import type {
  AppAlert,
  AppSection,
  FeedItem,
  FeedLog,
  FinancialCategory,
  FinancialEntry,
  HealthRecord,
  Horse,
  MaintenanceTask,
  Organization,
  ReproductionRecord,
  StableIncident,
} from '../../types';
import {
  currentDateStr,
  currentMonthKey,
  FINANCIAL_CATEGORY_LABELS,
  formatCurrency,
  formatDate,
  formatNumber,
  HORSE_CATEGORY_LABELS,
} from '../../utils/format';
import { SectionHeader, StatusIndicator } from '../ui/Primitives';

const HERD_CHART_COLORS = ['#14532D', '#15803D', '#D97706', '#0369A1', '#7C2D12', '#475569'];
const EXPENSE_CHART_COLORS = ['#14532D', '#B91C1C', '#D97706', '#0369A1', '#7C2D12', '#15803D', '#0F766E', '#475569'];
const MONTH_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function formatMonthLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${MONTH_SHORT_PT[m - 1]}/${String(y).slice(-2)}`;
}

function getRecentMonthKeys(count = 6): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    keys.push(`${y}-${m}`);
  }
  return keys;
}

function getYearMonthKeys(year: number): string[] {
  const keys: string[] = [];
  for (let m = 1; m <= 12; m++) {
    keys.push(`${year}-${String(m).padStart(2, '0')}`);
  }
  return keys;
}

function resolveEntryMonthKey(entry: FinancialEntry): string {
  if (entry.monthKey && /^\d{4}-\d{2}$/.test(entry.monthKey)) {
    return entry.monthKey;
  }
  const d = new Date(entry.dateMillis);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getRecentDateKeys(count = 7): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    keys.push(`${y}-${m}-${day}`);
  }
  return keys;
}

function formatAxisCurrency(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1000) {
    return `${sign}R$ ${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
}

interface ChartTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  payload?: {
    monthLabel?: string;
    dateLabel?: string;
    name?: string;
    value?: number;
    pct?: number;
  };
}

function CashFlowTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1.5">
      <p className="font-semibold text-slate-900">{label}</p>
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || '#14532D' }}
            />
            {entry.name}
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {formatCurrency(Number(entry.value || 0))}
          </span>
        </div>
      ))}
    </div>
  );
}

function FeedLogTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1.5">
      <p className="font-semibold text-slate-900">{label}</p>
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || '#14532D' }}
            />
            {entry.name}
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {entry.name === 'Volume Total'
              ? formatNumber(Number(entry.value || 0), 1)
              : Number(entry.value || 0)}
          </span>
        </div>
      ))}
    </div>
  );
}

interface MonthlyComparisonRow {
  monthKey: string;
  monthLabel: string;
  receitas: number;
  despesas: number;
  saldo: number;
  acumulado: number | null;
}

function RevenueExpenseTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthlyComparisonRow }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1.5 min-w-52">
      <p className="font-semibold text-slate-900">{label}</p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <span className="w-2 h-2 rounded-xs bg-[#15803D] shrink-0" />
          Receitas
        </span>
        <span className="font-mono tabular-nums font-semibold text-emerald-700">
          {formatCurrency(row.receitas)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <span className="w-2 h-2 rounded-xs bg-[#B91C1C] shrink-0" />
          Despesas
        </span>
        <span className="font-mono tabular-nums font-semibold text-red-700">
          {formatCurrency(row.despesas)}
        </span>
      </div>
      <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-4">
        <span className="text-slate-600 font-medium">Saldo do Mês</span>
        <span
          className={`font-mono tabular-nums font-semibold ${
            row.saldo >= 0 ? 'text-emerald-700' : 'text-red-700'
          }`}
        >
          {formatCurrency(row.saldo)}
        </span>
      </div>
      {row.acumulado !== null && (
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 font-medium">Fluxo Acumulado</span>
          <span
            className={`font-mono tabular-nums font-semibold ${
              row.acumulado >= 0 ? 'text-slate-900' : 'text-red-700'
            }`}
          >
            {formatCurrency(row.acumulado)}
          </span>
        </div>
      )}
    </div>
  );
}

function HerdPieTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const pct = item.payload?.pct ?? 0;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2 text-xs space-y-0.5">
      <p className="font-semibold text-slate-900">{item.name}</p>
      <p className="font-mono tabular-nums text-slate-700">
        {item.value} {Number(item.value) === 1 ? 'animal' : 'animais'} ({pct}%)
      </p>
    </div>
  );
}

interface ExpenseCategoryChartRow {
  category: FinancialCategory;
  label: string;
  amount: number;
  count: number;
  pct: number;
  color: string;
}

function ExpenseCategoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: ExpenseCategoryChartRow }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2.5 text-xs space-y-1">
      <p className="font-semibold text-slate-900">{row.label}</p>
      <p className="font-mono tabular-nums font-semibold text-slate-900">{formatCurrency(row.amount)}</p>
      <p className="text-slate-500 font-mono tabular-nums">
        {row.count} {row.count === 1 ? 'lançamento' : 'lançamentos'} · {row.pct}% do total
      </p>
    </div>
  );
}

export function DashboardView({
  org,
  user,
  canViewFinance,
  horses,
  healthRecords,
  feedItems,
  feedLogs,
  financialEntries,
  reproductionRecords,
  incidents,
  maintenanceTasks,
  alerts,
  onNavigate,
}: {
  org: Organization;
  user: User;
  canViewFinance: boolean;
  horses: Horse[];
  healthRecords: HealthRecord[];
  feedItems: FeedItem[];
  feedLogs: FeedLog[];
  financialEntries: FinancialEntry[];
  reproductionRecords: ReproductionRecord[];
  incidents: StableIncident[];
  maintenanceTasks: MaintenanceTask[];
  alerts: AppAlert[];
  onNavigate: (section: AppSection) => void;
}) {
  const [seeding, setSeeding] = React.useState(false);
  const [herdChartMode, setHerdChartMode] = React.useState<'categoria' | 'raca'>('categoria');
  const [comparisonPeriod, setComparisonPeriod] = React.useState<'ytd' | '6m' | '12m'>('ytd');
  const currentYear = new Date().getFullYear();

  const activeHorses = horses.filter((h) => h.status !== 'INATIVO').length;
  const treatmentHorses = horses.filter((h) => h.status === 'TRATAMENTO').length;
  const lowStockCount = feedItems.filter((i) => i.stockQty <= i.minStockQty).length;
  const gtaAlertsCount = alerts.filter((a) => a.category === 'GTA' || a.category === 'SAUDE').length;

  const monthKey = currentMonthKey();
  const monthEntries = financialEntries.filter((e) => !e.reversed && e.monthKey === monthKey);
  const monthRevenue = monthEntries
    .filter((e) => e.entryType === 'RECEITA')
    .reduce((sum, e) => sum + e.totalAmount, 0);
  const monthExpense = monthEntries
    .filter((e) => e.entryType === 'DESPESA')
    .reduce((sum, e) => sum + e.totalAmount, 0);
  const monthBalance = monthRevenue - monthExpense;

  const todayStr = currentDateStr();
  const todayFeedLogs = feedLogs.filter((l) => !l.reversed && l.logDateStr === todayStr);
  const morningDone = todayFeedLogs.filter((l) => l.period === 'MANHA').length;
  const afternoonDone = todayFeedLogs.filter((l) => l.period === 'TARDE').length;
  const nightDone = todayFeedLogs.filter((l) => l.period === 'NOITE').length;

  const upcomingFoalings = reproductionRecords
    .filter((r) => r.expectedFoalingMillis && r.expectedFoalingMillis > Date.now() && r.eventType !== 'PARTO')
    .sort((a, b) => (a.expectedFoalingMillis || 0) - (b.expectedFoalingMillis || 0))
    .slice(0, 4);

  const openIncidents = incidents.filter((i) => !i.resolved).length;
  const openMaintenance = maintenanceTasks.filter((t) => t.status !== 'RESOLVIDO').length;

  const last30DaysCategoryExpenses = React.useMemo<ExpenseCategoryChartRow[]>(() => {
    if (!canViewFinance) return [];
    const thirtyDaysAgoMillis = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const grouped = new Map<FinancialCategory, { amount: number; count: number }>();
    let grandTotal = 0;

    financialEntries
      .filter((e) => !e.reversed && e.entryType === 'DESPESA' && e.dateMillis >= thirtyDaysAgoMillis)
      .forEach((e) => {
        const cur = grouped.get(e.category) || { amount: 0, count: 0 };
        cur.amount += e.totalAmount;
        cur.count += 1;
        grandTotal += e.totalAmount;
        grouped.set(e.category, cur);
      });

    return Array.from(grouped.entries())
      .sort((a, b) => b[1].amount - a[1].amount)
      .map(([cat, stats], idx) => ({
        category: cat,
        label: FINANCIAL_CATEGORY_LABELS[cat] || cat,
        amount: Math.round(stats.amount * 100) / 100,
        count: stats.count,
        pct: grandTotal > 0 ? Math.round((stats.amount / grandTotal) * 100) : 0,
        color: EXPENSE_CHART_COLORS[idx % EXPENSE_CHART_COLORS.length],
      }));
  }, [canViewFinance, financialEntries]);

  const last30DaysTotalExpense = React.useMemo(
    () => last30DaysCategoryExpenses.reduce((sum, item) => sum + item.amount, 0),
    [last30DaysCategoryExpenses],
  );

  const monthlyCashFlowData = React.useMemo(() => {
    if (!canViewFinance) return [];
    const grouped = new Map<string, { receitas: number; despesas: number }>();
    getRecentMonthKeys(6).forEach((k) => grouped.set(k, { receitas: 0, despesas: 0 }));

    financialEntries
      .filter((e) => !e.reversed && e.monthKey)
      .forEach((e) => {
        const cur = grouped.get(e.monthKey) || { receitas: 0, despesas: 0 };
        if (e.entryType === 'RECEITA') {
          cur.receitas += e.totalAmount;
        } else {
          cur.despesas += e.totalAmount;
        }
        grouped.set(e.monthKey, cur);
      });

    return Array.from(grouped.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-12)
      .map(([k, vals]) => ({
        monthKey: k,
        monthLabel: formatMonthLabel(k),
        receitas: Math.round(vals.receitas * 100) / 100,
        despesas: Math.round(vals.despesas * 100) / 100,
        saldo: Math.round((vals.receitas - vals.despesas) * 100) / 100,
      }));
  }, [canViewFinance, financialEntries]);

  const monthlyComparisonData = React.useMemo<MonthlyComparisonRow[]>(() => {
    if (!canViewFinance) return [];
    const targetKeys =
      comparisonPeriod === 'ytd'
        ? getYearMonthKeys(currentYear)
        : getRecentMonthKeys(comparisonPeriod === '6m' ? 6 : 12);

    const grouped = new Map<string, { receitas: number; despesas: number; hasEntry: boolean }>();
    targetKeys.forEach((k) => grouped.set(k, { receitas: 0, despesas: 0, hasEntry: false }));

    financialEntries
      .filter((e) => !e.reversed)
      .forEach((e) => {
        const mKey = resolveEntryMonthKey(e);
        const cur = grouped.get(mKey);
        if (!cur) return;
        cur.hasEntry = true;
        if (e.entryType === 'RECEITA') {
          cur.receitas += e.totalAmount;
        } else {
          cur.despesas += e.totalAmount;
        }
      });

    const currentMKey = currentMonthKey();
    let lastActiveKey = currentMKey;
    targetKeys.forEach((k) => {
      if (grouped.get(k)?.hasEntry && k > lastActiveKey) {
        lastActiveKey = k;
      }
    });

    let runningBalance = 0;
    return targetKeys.map((k) => {
      const vals = grouped.get(k)!;
      const receitas = Math.round(vals.receitas * 100) / 100;
      const despesas = Math.round(vals.despesas * 100) / 100;
      const saldo = Math.round((receitas - despesas) * 100) / 100;
      runningBalance = Math.round((runningBalance + saldo) * 100) / 100;
      const showCumulative = comparisonPeriod !== 'ytd' || k <= lastActiveKey;
      return {
        monthKey: k,
        monthLabel: formatMonthLabel(k),
        receitas,
        despesas,
        saldo,
        acumulado: showCumulative ? runningBalance : null,
      };
    });
  }, [canViewFinance, financialEntries, comparisonPeriod, currentYear]);

  const ytdCashFlowTotals = React.useMemo(() => {
    if (!canViewFinance) return { receitas: 0, despesas: 0, saldo: 0 };
    const prefix = `${currentYear}-`;
    return financialEntries
      .filter((e) => !e.reversed && resolveEntryMonthKey(e).startsWith(prefix))
      .reduce(
        (acc, e) => {
          if (e.entryType === 'RECEITA') acc.receitas += e.totalAmount;
          else acc.despesas += e.totalAmount;
          acc.saldo = acc.receitas - acc.despesas;
          return acc;
        },
        { receitas: 0, despesas: 0, saldo: 0 },
      );
  }, [canViewFinance, financialEntries, currentYear]);

  const comparisonTotals = React.useMemo(() => {
    return monthlyComparisonData.reduce(
      (acc, row) => {
        acc.receitas += row.receitas;
        acc.despesas += row.despesas;
        return acc;
      },
      { receitas: 0, despesas: 0 },
    );
  }, [monthlyComparisonData]);

  const feedTrendData = React.useMemo(() => {
    if (canViewFinance) return [];
    const grouped = new Map<string, { baixas: number; volume: number }>();
    getRecentDateKeys(7).forEach((d) => grouped.set(d, { baixas: 0, volume: 0 }));

    feedLogs
      .filter((l) => !l.reversed && grouped.has(l.logDateStr))
      .forEach((l) => {
        const cur = grouped.get(l.logDateStr)!;
        cur.baixas += 1;
        cur.volume += l.quantity || 0;
      });

    return Array.from(grouped.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([d, vals]) => {
        const [, m, day] = d.split('-');
        return {
          dateKey: d,
          dateLabel: `${day}/${m}`,
          baixas: vals.baixas,
          volume: Math.round(vals.volume * 10) / 10,
        };
      });
  }, [canViewFinance, feedLogs]);

  const herdDistributionData = React.useMemo(() => {
    if (horses.length === 0) return [];
    const counts = new Map<string, number>();

    horses.forEach((h) => {
      const label =
        herdChartMode === 'categoria'
          ? HORSE_CATEGORY_LABELS[h.category] || h.category
          : (h.breed || '').trim() || 'Não informada';
      counts.set(label, (counts.get(label) || 0) + 1);
    });

    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const collapsed =
      sorted.length > 6
        ? [
            ...sorted.slice(0, 5),
            ['Outras', sorted.slice(5).reduce((sum, [, c]) => sum + c, 0)] as [string, number],
          ]
        : sorted;

    return collapsed.map(([name, value], idx) => ({
      name,
      value,
      pct: Math.round((value / horses.length) * 100),
      color: HERD_CHART_COLORS[idx % HERD_CHART_COLORS.length],
    }));
  }, [horses, herdChartMode]);

  async function handleSeedDemo() {
    setSeeding(true);
    try {
      await seedDemoData(org, user);
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Visão Geral da Propriedade"
        subtitle={`${org.name} · ${org.city || 'Operação Equestre'} · Sincronizado em tempo real`}
        extraActions={
          horses.length === 0 ? (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Carregando...' : 'Carregar Dados de Demonstração'}
            </button>
          ) : undefined
        }
      />

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('plantel')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Plantel Ativo</p>
          <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1.5">{activeHorses}</p>
          <p className="text-xs text-slate-500 mt-2">
            {horses.length} cadastrados · {treatmentHorses} em tratamento
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('saude')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Alertas Sanitários & GTA</p>
          <p className={`text-2xl font-bold tabular-nums mt-1.5 ${gtaAlertsCount > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
            {gtaAlertsCount}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {healthRecords.length} registros de AIE, Mormo e vacinas
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('estoque')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500">Estoque Crítico</p>
          <p className={`text-2xl font-bold tabular-nums mt-1.5 ${lowStockCount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {lowStockCount}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {feedItems.length} insumos · {todayFeedLogs.length} tratos hoje
          </p>
        </button>

        {canViewFinance ? (
          <button
            type="button"
            onClick={() => onNavigate('financeiro')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500">Saldo do Mês ({monthKey})</p>
            <p className={`text-2xl font-bold tabular-nums mt-1.5 ${monthBalance >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
              {formatCurrency(monthBalance)}
            </p>
            <p className="text-xs text-slate-500 tabular-nums mt-2">
              Rec: {formatCurrency(monthRevenue)} · Desp: {formatCurrency(monthExpense)}
            </p>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onNavigate('ocorrencias')}
            className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
          >
            <p className="text-xs font-medium text-slate-500">Baia & Manutenção</p>
            <p className="text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
              {openIncidents + openMaintenance}
            </p>
            <p className="text-xs text-slate-500 mt-2">
              {openIncidents} ocorrências · {openMaintenance} manutenções abertas
            </p>
          </button>
        )}
      </div>

      {/* Recharts Visualizations: Cash Flow LineChart + Herd PieChart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#14532D]" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {canViewFinance ? 'Fluxo de Caixa Mensal' : 'Consumo de Trato (Últimos 7 Dias)'}
                </h3>
                <p className="text-xs text-slate-500">
                  {canViewFinance
                    ? 'Receitas, despesas e saldo mensal consolidados do plantel'
                    : 'Baixas diárias confirmadas e volume total distribuído nas cocheiras'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(canViewFinance ? 'financeiro' : 'estoque')}
              className="text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {canViewFinance ? 'Abrir financeiro' : 'Abrir estoque & trato'}
            </button>
          </div>

          <div className="h-68 w-full min-w-0">
            {canViewFinance ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthlyCashFlowData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="monthLabel"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={formatAxisCurrency}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={68}
                  />
                  <Tooltip content={<CashFlowTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  <Line
                    type="monotone"
                    dataKey="receitas"
                    name="Receitas"
                    stroke="#15803D"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#15803D', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="despesas"
                    name="Despesas"
                    stroke="#B91C1C"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#B91C1C', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="saldo"
                    name="Saldo"
                    stroke="#0F172A"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3, fill: '#0F172A', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={feedTrendData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip content={<FeedLogTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  <Line
                    type="monotone"
                    dataKey="baixas"
                    name="Baixas Confirmadas"
                    stroke="#14532D"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#14532D', strokeWidth: 0 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="volume"
                    name="Volume Total"
                    stroke="#D97706"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#D97706', strokeWidth: 0 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <PieChartIcon className="w-4 h-4 text-[#14532D] shrink-0" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">Distribuição do Plantel</h3>
                <p className="text-xs text-slate-500 tabular-nums">{horses.length} animais no plantel</p>
              </div>
            </div>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setHerdChartMode('categoria')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  herdChartMode === 'categoria'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Categorias
              </button>
              <button
                type="button"
                onClick={() => setHerdChartMode('raca')}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  herdChartMode === 'raca'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Raças
              </button>
            </div>
          </div>

          {herdDistributionData.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-medium text-slate-700">Nenhum cavalo cadastrado</p>
              <p className="text-xs text-slate-500 mt-1">
                Cadastre animais no plantel para visualizar a distribuição por categoria e raça.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-between gap-3">
              <div className="h-48 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={herdDistributionData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    >
                      {herdDistributionData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<HerdPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                {herdDistributionData.map((item) => (
                  <div key={item.name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 min-w-0 text-slate-700">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-900 shrink-0">
                      {item.value} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Central de Alertas + Trato Hoje */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <h3 className="text-base font-semibold text-slate-900">Central de Alertas Operacionais</h3>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{alerts.length} pendências</span>
          </div>

          {alerts.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-700 mx-auto" />
              <p className="text-sm font-medium text-slate-900">Nenhum alerta crítico no momento</p>
              <p className="text-xs text-slate-500">
                Exames AIE/Mormo, estoque mínimo, ocorrências e contas estão em conformidade.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {alerts.slice(0, 8).map((alert) => (
                <div
                  key={alert.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <StatusIndicator
                        tone={alert.severity === 'CRITICO' ? 'danger' : alert.severity === 'ATENCAO' ? 'warn' : 'neutral'}
                        label={alert.category}
                      />
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <p className="text-sm font-medium text-slate-900 truncate">{alert.title}</p>
                    </div>
                    <p className="text-xs text-slate-500 truncate">{alert.detail}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(alert.targetSection)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Resolver
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Trato de Hoje</h3>
              <PackageCheck className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-600">Manhã</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{morningDone} baixas</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-600">Tarde</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{afternoonDone} baixas</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-600">Noite</span>
                <span className="font-mono tabular-nums font-medium text-slate-900">{nightDone} baixas</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('estoque')}
              className="w-full py-2 px-3 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Abrir Estoque & Confirmar Trato
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Previsão de Partos</h3>
              <AlertTriangle className="w-4 h-4 text-slate-400" />
            </div>
            {upcomingFoalings.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma gestação ativa com previsão cadastrada.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {upcomingFoalings.map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-medium text-slate-900">{r.mareName}</p>
                      <p className="text-slate-500">Garanhão: {r.stallionName || '—'}</p>
                    </div>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatDate(r.expectedFoalingMillis)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {canViewFinance && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#14532D] shrink-0" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Distribuição de Despesas por Categoria (Últimos 30 Dias)
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Total nos últimos 30 dias: {formatCurrency(last30DaysTotalExpense)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('financeiro')}
              className="text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver fluxo completo
            </button>
          </div>

          {last30DaysCategoryExpenses.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm font-medium text-slate-700">Nenhuma despesa registrada nos últimos 30 dias</p>
              <p className="text-xs text-slate-500 mt-1">
                Lance despesas de veterinário, ração ou manutenção na seção Financeiro para acompanhar a distribuição.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
              <div
                className="lg:col-span-3 w-full min-w-0"
                style={{ height: Math.max(220, last30DaysCategoryExpenses.length * 42) }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={last30DaysCategoryExpenses}
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis
                      type="number"
                      tickFormatter={formatAxisCurrency}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={148}
                      tick={{ fontSize: 12, fill: '#334155', fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<ExpenseCategoryTooltip />} cursor={{ fill: '#F8FAFC' }} />
                    <Bar dataKey="amount" name="Despesas" radius={[0, 6, 6, 0]} barSize={22}>
                      {last30DaysCategoryExpenses.map((entry) => (
                        <Cell key={entry.category} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                {last30DaysCategoryExpenses.map((item) => (
                  <div
                    key={item.category}
                    className="p-3 border border-slate-200 rounded-lg flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-800 truncate">{item.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {item.count} {item.count === 1 ? 'lançamento' : 'lançamentos'} · {item.pct}%
                        </p>
                      </div>
                    </div>
                    <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 shrink-0">
                      {formatCurrency(item.amount)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {canViewFinance && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <TrendingUp className="w-4 h-4 text-[#14532D] shrink-0 mt-1" />
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Comparativo Mensal: Receitas vs. Despesas &amp; Fluxo Acumulado
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Receitas: {formatCurrency(comparisonTotals.receitas)} · Despesas:{' '}
                  {formatCurrency(comparisonTotals.despesas)} · Fluxo acumulado {currentYear}:{' '}
                  <span className={ytdCashFlowTotals.saldo >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {formatCurrency(ytdCashFlowTotals.saldo)}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setComparisonPeriod('ytd')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    comparisonPeriod === 'ytd'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ano {currentYear}
                </button>
                <button
                  type="button"
                  onClick={() => setComparisonPeriod('6m')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    comparisonPeriod === '6m'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  6 meses
                </button>
                <button
                  type="button"
                  onClick={() => setComparisonPeriod('12m')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    comparisonPeriod === '12m'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  12 meses
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('financeiro')}
                className="text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Abrir financeiro
              </button>
            </div>
          </div>

          <div className="h-76 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={monthlyComparisonData}
                margin={{ top: 8, right: 12, left: 4, bottom: 4 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatAxisCurrency}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                  width={72}
                />
                <ReferenceLine y={0} stroke="#CBD5E1" strokeDasharray="3 3" />
                <Tooltip content={<RevenueExpenseTooltip />} cursor={{ fill: '#F8FAFC' }} />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                <Bar
                  dataKey="receitas"
                  name="Receitas"
                  fill="#15803D"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="despesas"
                  name="Despesas"
                  fill="#B91C1C"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Line
                  type="monotone"
                  dataKey="acumulado"
                  name="Fluxo Acumulado"
                  stroke="#0F172A"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#0F172A', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
