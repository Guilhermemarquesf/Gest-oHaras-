import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Calculator, PackagePlus, Plus, RotateCcw, Trash2, Utensils } from 'lucide-react';
import {
  confirmFeeding,
  restockFeedItem,
  reverseFeedLog,
  saveDietPlan,
  saveFeedItem,
} from '../../services/firestoreService';
import type {
  DietPlan,
  FeedCategory,
  FeedItem,
  FeedLog,
  FeedPeriod,
  Horse,
  Organization,
} from '../../types';
import { exportTableToPdf, exportToCsv } from '../../utils/export';
import {
  currentDateStr,
  FEED_CATEGORY_LABELS,
  FEED_PERIOD_LABELS,
  formatCurrency,
  formatNumber,
  HORSE_CATEGORY_LABELS,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

interface CalcInputRow {
  rowId: string;
  feedItemId: string;
  dailyQty: number;
  fallbackName?: string;
  fallbackUnit?: string;
}

interface ComputedCalcRow extends CalcInputRow {
  item: FeedItem | null;
  name: string;
  categoryLabel: string;
  unit: string;
  unitCost: number;
  dailyCost: number;
  monthlyQty: number;
  monthlyCost: number;
}

export function EstoqueTratoView({
  org,
  user,
  canViewFinance,
  horses,
  feedItems,
  diets,
  feedLogs,
}: {
  org: Organization;
  user: User;
  canViewFinance: boolean;
  horses: Horse[];
  feedItems: FeedItem[];
  diets: DietPlan[];
  feedLogs: FeedLog[];
}) {
  const [subTab, setSubTab] = useState<'estoque' | 'dietas' | 'trato' | 'calculadora'>('estoque');
  const [catFilter, setCatFilter] = useState<'TODAS' | FeedCategory>('TODAS');

  // Calculadora de Custo Mensal por Cavalo
  const [selectedHorseId, setSelectedHorseId] = useState('');
  const [daysPerMonth, setDaysPerMonth] = useState('30');
  const [customCalcRowsByHorse, setCustomCalcRowsByHorse] = useState<Record<string, CalcInputRow[]>>({});
  const [addCalcFeedId, setAddCalcFeedId] = useState('');
  const [addCalcQty, setAddCalcQty] = useState('2');

  // Item Modal
  const [itemOpen, setItemOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FeedItem | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCat, setItemCat] = useState<FeedCategory>('RACAO');
  const [itemSubType, setItemSubType] = useState('');
  const [itemUnit, setItemUnit] = useState('kg');
  const [itemQty, setItemQty] = useState('0');
  const [itemMin, setItemMin] = useState('0');
  const [itemPrice, setItemPrice] = useState('0');
  const [itemSupplier, setItemSupplier] = useState('');
  const [itemInvoice, setItemInvoice] = useState('');

  // Restock Modal
  const [restockTarget, setRestockTarget] = useState<FeedItem | null>(null);
  const [restockQty, setRestockQty] = useState('');
  const [restockPrice, setRestockPrice] = useState('');
  const [restockSupplier, setRestockSupplier] = useState('');
  const [restockInvoice, setRestockInvoice] = useState('');
  const [restockExpense, setRestockExpense] = useState(true);

  // Diet Modal
  const [dietOpen, setDietOpen] = useState(false);
  const [dietHorseId, setDietHorseId] = useState('');
  const [dietFeedId, setDietFeedId] = useState('');
  const [morningQty, setMorningQty] = useState('2');
  const [afternoonQty, setAfternoonQty] = useState('2');
  const [nightQty, setNightQty] = useState('2');

  // Quick Feed Confirm
  const [feedModalOpen, setFeedModalOpen] = useState(false);
  const [feedHorseId, setFeedHorseId] = useState('');
  const [feedItemId, setFeedItemId] = useState('');
  const [feedPeriod, setFeedPeriod] = useState<FeedPeriod>('MANHA');
  const [feedQty, setFeedQty] = useState('2');
  const [feedError, setFeedError] = useState('');

  // Reversal Modal
  const [reverseTarget, setReverseTarget] = useState<FeedLog | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredItems = useMemo(
    () => feedItems.filter((i) => catFilter === 'TODAS' || i.category === catFilter),
    [feedItems, catFilter],
  );

  const feedItemMap = useMemo(() => {
    const map = new Map<string, FeedItem>();
    feedItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [feedItems]);

  const activeHorseId = useMemo(() => {
    if (selectedHorseId && horses.some((h) => h.id === selectedHorseId)) {
      return selectedHorseId;
    }
    return horses[0]?.id || '';
  }, [horses, selectedHorseId]);

  const selectedHorse = useMemo(
    () => horses.find((h) => h.id === activeHorseId) || null,
    [horses, activeHorseId],
  );

  const activeAddFeedId = useMemo(() => {
    if (addCalcFeedId && feedItems.some((f) => f.id === addCalcFeedId)) {
      return addCalcFeedId;
    }
    return feedItems[0]?.id || '';
  }, [feedItems, addCalcFeedId]);

  const parsedDays = useMemo(() => {
    const raw = Number(daysPerMonth);
    if (!Number.isFinite(raw) || raw <= 0) return 30;
    return Math.min(31, Math.max(1, Math.round(raw)));
  }, [daysPerMonth]);

  function getBaseRowsForHorse(horseId: string): CalcInputRow[] {
    return diets
      .filter((d) => d.horseId === horseId && d.active)
      .map((d) => ({
        rowId: d.id,
        feedItemId: d.feedItemId,
        dailyQty: (Number(d.morningQty) || 0) + (Number(d.afternoonQty) || 0) + (Number(d.nightQty) || 0),
        fallbackName: d.feedItemName,
        fallbackUnit: d.unit,
      }));
  }

  function computeRows(inputRows: CalcInputRow[]): ComputedCalcRow[] {
    return inputRows.map((row) => {
      const item = feedItemMap.get(row.feedItemId) || null;
      const unitCost = item ? Number(item.avgUnitPrice) || 0 : 0;
      const dailyQty = Math.max(0, Number(row.dailyQty) || 0);
      const dailyCost = dailyQty * unitCost;
      return {
        ...row,
        item,
        name: item?.name || row.fallbackName || 'Insumo não encontrado',
        categoryLabel: item ? FEED_CATEGORY_LABELS[item.category] : 'Insumo',
        unit: item?.unit || row.fallbackUnit || 'un',
        unitCost,
        dailyQty,
        dailyCost,
        monthlyQty: dailyQty * parsedDays,
        monthlyCost: dailyCost * parsedDays,
      };
    });
  }

  const isCustomSimulation = Boolean(activeHorseId && customCalcRowsByHorse[activeHorseId]);

  const activeCalcRows = useMemo(() => {
    if (!activeHorseId) return [];
    const rawRows = customCalcRowsByHorse[activeHorseId] ?? getBaseRowsForHorse(activeHorseId);
    return computeRows(rawRows);
  }, [activeHorseId, customCalcRowsByHorse, diets, feedItemMap, parsedDays]);

  const horseDailyTotal = useMemo(
    () => activeCalcRows.reduce((sum, r) => sum + r.dailyCost, 0),
    [activeCalcRows],
  );
  const horseMonthlyTotal = useMemo(
    () => activeCalcRows.reduce((sum, r) => sum + r.monthlyCost, 0),
    [activeCalcRows],
  );
  const topCostRow = useMemo(() => {
    if (activeCalcRows.length === 0) return null;
    return activeCalcRows.reduce((best, cur) => (cur.monthlyCost > best.monthlyCost ? cur : best), activeCalcRows[0]);
  }, [activeCalcRows]);

  const plantelCostSummary = useMemo(() => {
    const rows = horses.map((horse) => {
      const hasCustom = Boolean(customCalcRowsByHorse[horse.id]);
      const inputRows = customCalcRowsByHorse[horse.id] ?? getBaseRowsForHorse(horse.id);
      const computed = computeRows(inputRows);
      const dailyCost = computed.reduce((s, r) => s + r.dailyCost, 0);
      const monthlyCost = computed.reduce((s, r) => s + r.monthlyCost, 0);
      return {
        horse,
        itemCount: computed.length,
        hasCustom,
        dailyCost,
        monthlyCost,
      };
    });
    const totalDaily = rows.reduce((s, r) => s + r.dailyCost, 0);
    const totalMonthly = rows.reduce((s, r) => s + r.monthlyCost, 0);
    const activeCount = rows.filter((r) => r.itemCount > 0).length;
    return { rows, totalDaily, totalMonthly, activeCount };
  }, [horses, customCalcRowsByHorse, diets, feedItemMap, parsedDays]);

  function updateHorseCalcRowQty(rowId: string, newQtyStr: string) {
    if (!activeHorseId) return;
    const parsed = Math.max(0, Number(newQtyStr) || 0);
    setCustomCalcRowsByHorse((prev) => {
      const current = prev[activeHorseId] ?? getBaseRowsForHorse(activeHorseId);
      return {
        ...prev,
        [activeHorseId]: current.map((r) => (r.rowId === rowId ? { ...r, dailyQty: parsed } : r)),
      };
    });
  }

  function removeHorseCalcRow(rowId: string) {
    if (!activeHorseId) return;
    setCustomCalcRowsByHorse((prev) => {
      const current = prev[activeHorseId] ?? getBaseRowsForHorse(activeHorseId);
      return {
        ...prev,
        [activeHorseId]: current.filter((r) => r.rowId !== rowId),
      };
    });
  }

  function handleAddCalcItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeHorseId || !activeAddFeedId) return;
    const feed = feedItemMap.get(activeAddFeedId);
    if (!feed) return;
    const qty = Math.max(0, Number(addCalcQty) || 0);
    if (qty <= 0) return;

    setCustomCalcRowsByHorse((prev) => {
      const current = prev[activeHorseId] ?? getBaseRowsForHorse(activeHorseId);
      const existingIdx = current.findIndex((r) => r.feedItemId === feed.id);
      if (existingIdx >= 0) {
        const updated = current.map((r, idx) =>
          idx === existingIdx ? { ...r, dailyQty: Number((r.dailyQty + qty).toFixed(3)) } : r,
        );
        return { ...prev, [activeHorseId]: updated };
      }
      const newRow: CalcInputRow = {
        rowId: `sim_${feed.id}_${Date.now()}`,
        feedItemId: feed.id,
        dailyQty: qty,
        fallbackName: feed.name,
        fallbackUnit: feed.unit,
      };
      return { ...prev, [activeHorseId]: [...current, newRow] };
    });
  }

  function resetHorseCalcToDiet() {
    if (!activeHorseId) return;
    setCustomCalcRowsByHorse((prev) => {
      const next = { ...prev };
      delete next[activeHorseId];
      return next;
    });
  }

  function openNewItem() {
    setEditingItem(null);
    setItemName('');
    setItemCat('RACAO');
    setItemSubType('');
    setItemUnit('kg');
    setItemQty('0');
    setItemMin('50');
    setItemPrice('0');
    setItemSupplier('');
    setItemInvoice('');
    setItemOpen(true);
  }

  function openEditItem(item: FeedItem) {
    setEditingItem(item);
    setItemName(item.name);
    setItemCat(item.category);
    setItemSubType(item.subType);
    setItemUnit(item.unit);
    setItemQty(String(item.stockQty));
    setItemMin(String(item.minStockQty));
    setItemPrice(String(item.avgUnitPrice));
    setItemSupplier(item.lastSupplier);
    setItemInvoice(item.lastInvoice);
    setItemOpen(true);
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await saveFeedItem(
        org,
        {
          name: itemName,
          category: itemCat,
          subType: itemSubType,
          unit: itemUnit,
          stockQty: Number(itemQty) || 0,
          minStockQty: Number(itemMin) || 0,
          avgUnitPrice: Number(itemPrice) || 0,
          lastSupplier: itemSupplier,
          lastInvoice: itemInvoice,
        },
        editingItem?.id,
      );
      setItemOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleRestock(e: React.FormEvent) {
    e.preventDefault();
    if (!restockTarget) return;
    setSaving(true);
    try {
      await restockFeedItem(org, user, restockTarget, {
        addedQty: Number(restockQty) || 0,
        unitPrice: Number(restockPrice) || restockTarget.avgUnitPrice,
        supplier: restockSupplier,
        invoice: restockInvoice,
        createExpense: restockExpense && canViewFinance,
      });
      setRestockTarget(null);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDiet(e: React.FormEvent) {
    e.preventDefault();
    const horse = horses.find((h) => h.id === dietHorseId);
    const feed = feedItems.find((i) => i.id === dietFeedId);
    if (!horse || !feed) return;
    setSaving(true);
    try {
      await saveDietPlan(org, {
        horseId: horse.id,
        horseName: horse.name,
        feedItemId: feed.id,
        feedItemName: feed.name,
        unit: feed.unit,
        morningQty: Number(morningQty) || 0,
        afternoonQty: Number(afternoonQty) || 0,
        nightQty: Number(nightQty) || 0,
        active: true,
      });
      setDietOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmFeeding(e: React.FormEvent) {
    e.preventDefault();
    const horse = horses.find((h) => h.id === feedHorseId);
    const item = feedItems.find((i) => i.id === feedItemId);
    if (!horse || !item) return;
    setSaving(true);
    setFeedError('');
    try {
      await confirmFeeding(org, user, {
        horse,
        feedItem: item,
        period: feedPeriod,
        quantity: Number(feedQty) || 0,
        logDateStr: currentDateStr(),
      });
      setFeedModalOpen(false);
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Erro ao confirmar trato.');
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickDietFeed(diet: DietPlan, period: FeedPeriod) {
    const horse = horses.find((h) => h.id === diet.horseId);
    const item = feedItems.find((i) => i.id === diet.feedItemId);
    const qty = period === 'MANHA' ? diet.morningQty : period === 'TARDE' ? diet.afternoonQty : diet.nightQty;
    if (!horse || !item || qty <= 0) return;
    setFeedError('');
    try {
      await confirmFeeding(org, user, { horse, feedItem: item, period, quantity: qty });
    } catch (err) {
      setFeedError(err instanceof Error ? err.message : 'Erro ao confirmar trato da dieta.');
    }
  }

  async function handleReverseFeed(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setSaving(true);
    try {
      const feedItem = feedItems.find((i) => i.id === reverseTarget.feedItemId);
      await reverseFeedLog(org, user, reverseTarget, feedItem, reverseReason);
      setReverseTarget(null);
      setReverseReason('');
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    if (subTab === 'calculadora') {
      const horseName = selectedHorse?.name || 'animal';
      exportToCsv(
        `custo_mensal_${horseName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        [
          'Animal',
          'Insumo',
          'Categoria',
          'Consumo Diário',
          'Unidade',
          'Custo Unitário (R$)',
          'Custo Diário (R$)',
          `Consumo Mensal (${parsedDays}d)`,
          `Custo Mensal (${parsedDays}d) (R$)`,
        ],
        activeCalcRows.map((r) => [
          horseName,
          r.name,
          r.categoryLabel,
          r.dailyQty.toFixed(2),
          r.unit,
          r.unitCost.toFixed(2),
          r.dailyCost.toFixed(2),
          r.monthlyQty.toFixed(2),
          r.monthlyCost.toFixed(2),
        ]),
      );
      return;
    }
    if (subTab === 'trato') {
      exportToCsv(
        'registros_trato_equigestao',
        ['Data', 'Período', 'Animal', 'Insumo', 'Quantidade', 'Unidade', 'Custo Calculado', 'Responsável', 'Estornado'],
        feedLogs.map((l) => [
          l.logDateStr,
          FEED_PERIOD_LABELS[l.period],
          l.horseName,
          l.feedItemName,
          l.quantity,
          l.unit,
          l.calculatedCost.toFixed(2),
          l.confirmedBy,
          l.reversed ? `Sim (${l.reversalReason})` : 'Não',
        ]),
      );
      return;
    }
    exportToCsv(
      'estoque_insumos_equigestao',
      ['Insumo', 'Categoria', 'Subtipo', 'Estoque Atual', 'Mínimo', 'Unidade', 'Preço Médio', 'Fornecedor', 'Última NF'],
      filteredItems.map((i) => [
        i.name,
        FEED_CATEGORY_LABELS[i.category],
        i.subType,
        i.stockQty,
        i.minStockQty,
        i.unit,
        i.avgUnitPrice.toFixed(2),
        i.lastSupplier,
        i.lastInvoice,
      ]),
    );
  }

  function handleExportPdf() {
    if (subTab === 'calculadora') {
      const horseName = selectedHorse?.name || 'Animal';
      exportTableToPdf({
        filename: `custo_mensal_${horseName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        title: `Calculadora de Custo Mensal — ${horseName}`,
        subtitle: `Base de ${parsedDays} dias · ${activeCalcRows.length} insumo(s) considerado(s)`,
        orgName: org.name,
        landscape: true,
        summaryLines: [
          `Custo Diário Total: ${formatCurrency(horseDailyTotal)} | Custo Mensal (${parsedDays} dias): ${formatCurrency(horseMonthlyTotal)} | Projeção Anual: ${formatCurrency(horseDailyTotal * 365)}`,
        ],
        headers: [
          'Insumo',
          'Categoria',
          'Consumo Diário',
          'Custo Unitário',
          'Custo Diário',
          `Consumo (${parsedDays}d)`,
          `Custo Mensal (${parsedDays}d)`,
        ],
        rows: activeCalcRows.map((r) => [
          r.name,
          r.categoryLabel,
          `${formatNumber(r.dailyQty, 2)} ${r.unit}`,
          `${formatCurrency(r.unitCost)}/${r.unit}`,
          formatCurrency(r.dailyCost),
          `${formatNumber(r.monthlyQty, 1)} ${r.unit}`,
          formatCurrency(r.monthlyCost),
        ]),
      });
      return;
    }
    if (subTab === 'trato') {
      exportTableToPdf({
        filename: 'historico_trato',
        title: 'Histórico de Trato Diário & Consumo',
        subtitle: `${feedLogs.length} registros`,
        orgName: org.name,
        landscape: true,
        headers: ['Data', 'Período', 'Animal', 'Insumo', 'Qtde', 'Custo', 'Confirmado por', 'Status'],
        rows: feedLogs.map((l) => [
          l.logDateStr,
          FEED_PERIOD_LABELS[l.period],
          l.horseName,
          l.feedItemName,
          `${l.quantity} ${l.unit}`,
          formatCurrency(l.calculatedCost),
          l.confirmedBy,
          l.reversed ? 'Estornado' : 'Confirmado',
        ]),
      });
      return;
    }
    exportTableToPdf({
      filename: 'estoque_insumos',
      title: 'Inventário de Estoque & Insumos',
      subtitle: `${filteredItems.length} itens cadastrados`,
      orgName: org.name,
      landscape: true,
      headers: ['Insumo', 'Categoria', 'Estoque', 'Mínimo', 'Preço Médio', 'Fornecedor', 'Situação'],
      rows: filteredItems.map((i) => [
        i.name,
        FEED_CATEGORY_LABELS[i.category],
        `${i.stockQty} ${i.unit}`,
        `${i.minStockQty} ${i.unit}`,
        formatCurrency(i.avgUnitPrice),
        i.lastSupplier || '—',
        i.stockQty <= i.minStockQty ? 'Crítico' : 'Normal',
      ]),
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Estoque de Insumos, Dietas & Trato Diário"
        subtitle="Controle de ração, feno, suplementos e medicamentos com baixa automática no trato"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        onAdd={
          subTab === 'estoque'
            ? openNewItem
            : subTab === 'dietas' || subTab === 'calculadora'
              ? () => {
                  setDietHorseId(activeHorseId || horses[0]?.id || '');
                  setDietFeedId(feedItems[0]?.id || '');
                  setDietOpen(true);
                }
              : () => {
                  setFeedHorseId(horses[0]?.id || '');
                  setFeedItemId(feedItems[0]?.id || '');
                  setFeedError('');
                  setFeedModalOpen(true);
                }
        }
        addLabel={
          subTab === 'estoque'
            ? 'Novo Insumo'
            : subTab === 'dietas'
              ? 'Nova Dieta'
              : subTab === 'calculadora'
                ? 'Configurar Dieta'
                : 'Lançar Trato Manual'
        }
      />

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'estoque', label: `Estoque (${feedItems.length})` },
            { id: 'dietas', label: `Dietas (${diets.length})` },
            { id: 'trato', label: `Histórico de Trato (${feedLogs.length})` },
            { id: 'calculadora', label: 'Calculadora de Custo' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as 'estoque' | 'dietas' | 'trato' | 'calculadora')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {subTab === 'estoque' && (
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'TODAS' | FeedCategory)}
            className={`${inputClass} w-52`}
          >
            <option value="TODAS">Todas as Categorias</option>
            {(Object.keys(FEED_CATEGORY_LABELS) as FeedCategory[]).map((c) => (
              <option key={c} value={c}>
                {FEED_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        )}
      </div>

      {feedError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {feedError}
        </div>
      )}

      {subTab === 'estoque' && (
        filteredItems.length === 0 ? (
          <EmptyState
            title="Estoque vazio"
            description="Cadastre rações, feno, suplementos ou medicamentos para controlar saldo e alertas."
            actionLabel="Cadastrar Insumo"
            onAction={openNewItem}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Insumo</th>
                    <th className="py-3 px-4">Categoria</th>
                    <th className="py-3 px-4 text-right">Saldo Atual</th>
                    <th className="py-3 px-4 text-right">Mínimo</th>
                    <th className="py-3 px-4 text-right">Preço Médio</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredItems.map((item) => {
                    const isLow = item.stockQty <= item.minStockQty;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          <p className="text-xs text-slate-500">
                            {item.lastSupplier || 'Sem fornecedor'} {item.lastInvoice ? `· ${item.lastInvoice}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {FEED_CATEGORY_LABELS[item.category]}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatNumber(item.stockQty, 1)} {item.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                          {formatNumber(item.minStockQty, 1)} {item.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {formatCurrency(item.avgUnitPrice)}
                        </td>
                        <td className="py-3 px-4">
                          <StatusIndicator
                            tone={item.stockQty <= 0 ? 'danger' : isLow ? 'warn' : 'ok'}
                            label={item.stockQty <= 0 ? 'Zerado' : isLow ? 'Abaixo do Mínimo' : 'Normal'}
                          />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setRestockTarget(item);
                                setRestockQty('');
                                setRestockPrice(String(item.avgUnitPrice));
                                setRestockSupplier(item.lastSupplier);
                                setRestockInvoice('');
                                setRestockExpense(canViewFinance);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              Entrada
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditItem(item)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              Editar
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
        )
      )}

      {subTab === 'dietas' && (
        diets.length === 0 ? (
          <EmptyState
            title="Nenhuma dieta configurada"
            description="Vincule um plano alimentar (Manhã / Tarde / Noite) aos animais para confirmar o trato com 1 clique."
            actionLabel="Configurar Dieta"
            onAction={() => {
              setDietHorseId(horses[0]?.id || '');
              setDietFeedId(feedItems[0]?.id || '');
              setDietOpen(true);
            }}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Animal</th>
                    <th className="py-3 px-4">Insumo</th>
                    <th className="py-3 px-4 text-right">Manhã</th>
                    <th className="py-3 px-4 text-right">Tarde</th>
                    <th className="py-3 px-4 text-right">Noite</th>
                    <th className="py-3 px-4 text-right">Baixa Rápida do Trato</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {diets.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{d.horseName}</td>
                      <td className="py-3 px-4 text-slate-700">{d.feedItemName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {d.morningQty} {d.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {d.afternoonQty} {d.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {d.nightQty} {d.unit}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(['MANHA', 'TARDE', 'NOITE'] as FeedPeriod[]).map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => void handleQuickDietFeed(d, p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-emerald-50 cursor-pointer whitespace-nowrap"
                            >
                              <Utensils className="w-3 h-3" />
                              {FEED_PERIOD_LABELS[p]}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {subTab === 'trato' && (
        feedLogs.length === 0 ? (
          <EmptyState
            title="Nenhum trato confirmado ainda"
            description="Confirme um trato pela aba Dietas ou lance um trato manual para acompanhar o consumo e custo."
            actionLabel="Lançar Trato Manual"
            onAction={() => {
              setFeedHorseId(horses[0]?.id || '');
              setFeedItemId(feedItems[0]?.id || '');
              setFeedModalOpen(true);
            }}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Data / Período</th>
                    <th className="py-3 px-4">Animal</th>
                    <th className="py-3 px-4">Insumo</th>
                    <th className="py-3 px-4 text-right">Qtde</th>
                    <th className="py-3 px-4 text-right">Custo Calc.</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {feedLogs.map((l) => (
                    <tr key={l.id} className={l.reversed ? 'opacity-60 bg-slate-50' : 'hover:bg-slate-50/70'}>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-mono tabular-nums text-slate-900">{l.logDateStr}</p>
                        <p className="text-slate-500">{FEED_PERIOD_LABELS[l.period]}</p>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{l.horseName}</td>
                      <td className="py-3 px-4 text-slate-700">{l.feedItemName}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {l.quantity} {l.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(l.calculatedCost)}
                      </td>
                      <td className="py-3 px-4">
                        {l.reversed ? (
                          <StatusIndicator tone="danger" label={`Estornado (${l.reversalReason || '—'})`} />
                        ) : (
                          <StatusIndicator tone="ok" label={`Confirmado por ${l.confirmedBy}`} />
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {!l.reversed && (
                          <button
                            type="button"
                            onClick={() => {
                              setReverseTarget(l);
                              setReverseReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Estornar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {subTab === 'calculadora' && (
        horses.length === 0 ? (
          <EmptyState
            title="Nenhum cavalo cadastrado no plantel"
            description="Cadastre ao menos um animal no Plantel para calcular o custo mensal de insumos por cavalo."
          />
        ) : feedItems.length === 0 ? (
          <EmptyState
            title="Nenhum insumo cadastrado no estoque"
            description="Cadastre rações, feno, suplementos e seus respectivos custos unitários para usar a calculadora."
            actionLabel="Cadastrar Insumo"
            onAction={openNewItem}
          />
        ) : (
          <div className="space-y-6">
            {/* Controles da Calculadora */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
                <div className="flex flex-col sm:flex-row sm:items-end gap-4 flex-1">
                  <div className="sm:w-72">
                    <label className={labelClass}>Cavalo Selecionado</label>
                    <select
                      value={activeHorseId}
                      onChange={(e) => setSelectedHorseId(e.target.value)}
                      className={inputClass}
                    >
                      {horses.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} · {HORSE_CATEGORY_LABELS[h.category]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:w-56">
                    <label className={labelClass}>Dias no Mês (Base de Cálculo)</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={31}
                        value={daysPerMonth}
                        onChange={(e) => setDaysPerMonth(e.target.value)}
                        className={`${inputClass} font-mono tabular-nums w-24`}
                      />
                      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        {[28, 30, 31].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setDaysPerMonth(String(d))}
                            className={`px-2 py-1 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              parsedDays === d
                                ? 'bg-white text-slate-900 font-semibold shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {d}d
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {isCustomSimulation && (
                  <button
                    type="button"
                    onClick={resetHorseCalcToDiet}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    Restaurar das Dietas
                  </button>
                )}
              </div>

              <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className={labelClass}>Adicionar Insumo ao Cálculo ({selectedHorse?.name})</label>
                  <select
                    value={activeAddFeedId}
                    onChange={(e) => setAddCalcFeedId(e.target.value)}
                    className={inputClass}
                  >
                    {feedItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {formatCurrency(item.avgUnitPrice)}/{item.unit}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:w-44">
                  <label className={labelClass}>
                    Consumo Diário ({feedItemMap.get(activeAddFeedId)?.unit || 'un'}/dia)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={addCalcQty}
                    onChange={(e) => setAddCalcQty(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddCalcItem}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer h-[38px]"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar Insumo
                </button>
              </div>
            </div>

            {/* KPIs Consolidados */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Custo Diário ({selectedHorse?.name})</p>
                <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                  {formatCurrency(horseDailyTotal)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {activeCalcRows.length} insumo(s) · {isCustomSimulation ? 'Simulação personalizada' : 'Dieta cadastrada'}
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Custo Mensal ({parsedDays} dias)</p>
                <p className="text-2xl font-semibold text-[#14532D] font-mono tabular-nums mt-1">
                  {formatCurrency(horseMonthlyTotal)}
                </p>
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  Projeção anual: {formatCurrency(horseDailyTotal * 365)}
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Insumo de Maior Impacto</p>
                <p className="text-lg font-semibold text-slate-900 truncate mt-1.5">
                  {topCostRow && topCostRow.monthlyCost > 0 ? topCostRow.name : '—'}
                </p>
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  {topCostRow && horseMonthlyTotal > 0
                    ? `${formatCurrency(topCostRow.monthlyCost)} (${formatNumber((topCostRow.monthlyCost / horseMonthlyTotal) * 100, 1)}%)`
                    : 'Sem custo calculado'}
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Total Mensal do Plantel ({parsedDays}d)</p>
                <p className="text-2xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
                  {formatCurrency(plantelCostSummary.totalMonthly)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {plantelCostSummary.activeCount} de {horses.length} cavalo(s) com insumos
                </p>
              </div>
            </div>

            {/* Tabela Detalhada de Cálculo por Insumo */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <Calculator className="w-4 h-4 text-[#14532D]" />
                    Composição de Custo Mensal — {selectedHorse?.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Custo mensal = Consumo diário × Custo unitário cadastrado × {parsedDays} dias
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  Valores puxados do preço médio cadastrado no Estoque
                </span>
              </div>

              {activeCalcRows.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800">
                    Nenhum insumo vinculado à dieta de {selectedHorse?.name}.
                  </p>
                  <p className="text-xs text-slate-500">
                    Use o seletor acima para adicionar insumos à simulação ou configure uma dieta fixa no botão "Configurar Dieta".
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">Insumo</th>
                        <th className="py-3 px-4">Consumo Diário</th>
                        <th className="py-3 px-4 text-right">Custo Unitário</th>
                        <th className="py-3 px-4 text-right">Custo Diário</th>
                        <th className="py-3 px-4 text-right">Consumo ({parsedDays}d)</th>
                        <th className="py-3 px-4 text-right">Custo Mensal ({parsedDays}d)</th>
                        <th className="py-3 px-4 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeCalcRows.map((row) => (
                        <tr key={row.rowId} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{row.name}</p>
                            <p className="text-xs text-slate-500">
                              {row.categoryLabel} · {row.unit}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <div className="inline-flex items-center gap-2">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                aria-label={`Consumo diário de ${row.name}`}
                                value={row.dailyQty}
                                onChange={(e) => updateHorseCalcRowQty(row.rowId, e.target.value)}
                                className="w-24 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
                              />
                              <span className="text-xs text-slate-500 whitespace-nowrap">{row.unit}/dia</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex flex-col items-end">
                              <span className="font-mono tabular-nums text-slate-800">
                                {formatCurrency(row.unitCost)}/{row.unit}
                              </span>
                              {row.unitCost <= 0 && row.item && (
                                <button
                                  type="button"
                                  onClick={() => openEditItem(row.item!)}
                                  className="text-xs text-amber-700 hover:underline cursor-pointer"
                                >
                                  Definir preço unitário
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                            {formatCurrency(row.dailyCost)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {formatNumber(row.monthlyQty, 1)} {row.unit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#14532D]">
                            {formatCurrency(row.monthlyCost)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => removeHorseCalcRow(row.rowId)}
                              title="Remover insumo do cálculo"
                              aria-label={`Remover ${row.name}`}
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-900">
                        <td colSpan={3} className="py-3 px-4 text-xs font-semibold text-slate-700">
                          Total consolidado — {selectedHorse?.name}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(horseDailyTotal)}
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-slate-500">—</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-base text-[#14532D]">
                          {formatCurrency(horseMonthlyTotal)}
                        </td>
                        <td className="py-3 px-4" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* Comparativo por Cavalo do Plantel */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Comparativo de Custo Mensal por Cavalo ({parsedDays} dias)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Consolidado das dietas ativas e simulações abertas para todo o plantel
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  Média por cavalo com dieta:{' '}
                  {plantelCostSummary.activeCount > 0
                    ? formatCurrency(plantelCostSummary.totalMonthly / plantelCostSummary.activeCount)
                    : formatCurrency(0)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">Animal</th>
                      <th className="py-3 px-4">Origem do Cálculo</th>
                      <th className="py-3 px-4 text-right">Insumos</th>
                      <th className="py-3 px-4 text-right">Custo Diário</th>
                      <th className="py-3 px-4 text-right">Custo Mensal ({parsedDays}d)</th>
                      <th className="py-3 px-4 text-right">% do Plantel</th>
                      <th className="py-3 px-4 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {plantelCostSummary.rows.map((entry) => {
                      const pct =
                        plantelCostSummary.totalMonthly > 0
                          ? (entry.monthlyCost / plantelCostSummary.totalMonthly) * 100
                          : 0;
                      const isSelected = entry.horse.id === activeHorseId;
                      return (
                        <tr
                          key={entry.horse.id}
                          className={isSelected ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">{entry.horse.name}</p>
                            <p className="text-xs text-slate-500">
                              {HORSE_CATEGORY_LABELS[entry.horse.category]}
                            </p>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">
                            {entry.hasCustom
                              ? 'Simulação editada'
                              : entry.itemCount > 0
                                ? 'Dieta cadastrada'
                                : 'Sem dieta cadastrada'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {entry.itemCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                            {formatCurrency(entry.dailyCost)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatCurrency(entry.monthlyCost)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            {formatNumber(pct, 1)}%
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedHorseId(entry.horse.id)}
                              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'border-[#14532D] bg-[#14532D] text-white'
                                  : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {isSelected ? 'Selecionado' : 'Calcular'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      {/* Modal Novo / Editar Insumo */}
      <Modal
        open={itemOpen}
        onClose={() => setItemOpen(false)}
        title={editingItem ? `Editar ${editingItem.name}` : 'Cadastrar Insumo no Estoque'}
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelClass}>Nome do Insumo *</label>
              <input
                type="text"
                required
                maxLength={100}
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Categoria</label>
              <select
                value={itemCat}
                onChange={(e) => setItemCat(e.target.value as FeedCategory)}
                className={inputClass}
              >
                {(Object.keys(FEED_CATEGORY_LABELS) as FeedCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {FEED_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Subtipo / Especificação</label>
              <input
                type="text"
                maxLength={60}
                value={itemSubType}
                onChange={(e) => setItemSubType(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Unidade (kg, fardo, L, g)</label>
              <input
                type="text"
                required
                maxLength={20}
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Estoque Atual</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={itemQty}
                onChange={(e) => setItemQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Estoque Mínimo (Alerta)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={itemMin}
                onChange={(e) => setItemMin(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Preço Médio Unitário (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Último Fornecedor</label>
              <input
                type="text"
                maxLength={100}
                value={itemSupplier}
                onChange={(e) => setItemSupplier(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Última Nota Fiscal</label>
              <input
                type="text"
                maxLength={60}
                value={itemInvoice}
                onChange={(e) => setItemInvoice(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setItemOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Insumo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Entrada de Estoque */}
      <Modal
        open={Boolean(restockTarget)}
        onClose={() => setRestockTarget(null)}
        title={`Entrada de Estoque — ${restockTarget?.name || ''}`}
        subtitle="Recalcula o preço médio ponderado e opcionalmente lança a despesa no Financeiro"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleRestock} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Quantidade Comprada ({restockTarget?.unit}) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={restockQty}
                onChange={(e) => setRestockQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Preço Unitário (R$) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={restockPrice}
                onChange={(e) => setRestockPrice(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Fornecedor</label>
              <input
                type="text"
                maxLength={100}
                value={restockSupplier}
                onChange={(e) => setRestockSupplier(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Nota Fiscal</label>
              <input
                type="text"
                maxLength={60}
                value={restockInvoice}
                onChange={(e) => setRestockInvoice(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          {canViewFinance && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={restockExpense}
                onChange={(e) => setRestockExpense(e.target.checked)}
                className="rounded border-slate-300"
              />
              Registrar despesa no Financeiro automaticamente
            </label>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setRestockTarget(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Confirmar Entrada
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Nova Dieta */}
      <Modal
        open={dietOpen}
        onClose={() => setDietOpen(false)}
        title="Configurar Dieta Individual"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveDiet} className="space-y-4">
          <div>
            <label className={labelClass}>Animal *</label>
            <select
              value={dietHorseId}
              onChange={(e) => setDietHorseId(e.target.value)}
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
            <label className={labelClass}>Insumo *</label>
            <select
              value={dietFeedId}
              onChange={(e) => setDietFeedId(e.target.value)}
              className={inputClass}
            >
              {feedItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Manhã</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={morningQty}
                onChange={(e) => setMorningQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Tarde</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={afternoonQty}
                onChange={(e) => setAfternoonQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Noite</label>
              <input
                type="number"
                step="0.1"
                min="0"
                value={nightQty}
                onChange={(e) => setNightQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setDietOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Salvar Dieta
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Trato Manual */}
      <Modal
        open={feedModalOpen}
        onClose={() => setFeedModalOpen(false)}
        title="Confirmar Trato Manual"
        subtitle="Deduz do estoque automaticamente e calcula o custo do trato"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleConfirmFeeding} className="space-y-4">
          <div>
            <label className={labelClass}>Animal *</label>
            <select
              value={feedHorseId}
              onChange={(e) => setFeedHorseId(e.target.value)}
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
            <label className={labelClass}>Insumo *</label>
            <select
              value={feedItemId}
              onChange={(e) => setFeedItemId(e.target.value)}
              className={inputClass}
            >
              {feedItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} (Saldo: {i.stockQty} {i.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Período</label>
              <select
                value={feedPeriod}
                onChange={(e) => setFeedPeriod(e.target.value as FeedPeriod)}
                className={inputClass}
              >
                {(Object.keys(FEED_PERIOD_LABELS) as FeedPeriod[]).map((p) => (
                  <option key={p} value={p}>
                    {FEED_PERIOD_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Quantidade *</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                required
                value={feedQty}
                onChange={(e) => setFeedQty(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setFeedModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Confirmar Baixa no Estoque
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Estorno de Trato */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Estornar Registro de Trato"
        subtitle="Devolve a quantidade ao estoque e registra entrada imutável na Auditoria"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReverseFeed} className="space-y-4">
          <p className="text-xs text-slate-600">
            Animal: <strong>{reverseTarget?.horseName}</strong> · {reverseTarget?.quantity} {reverseTarget?.unit} de{' '}
            {reverseTarget?.feedItemName}
          </p>
          <div>
            <label className={labelClass}>Motivo do Estorno *</label>
            <input
              type="text"
              required
              maxLength={200}
              placeholder="Ex.: Baixa lançada em duplicidade"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 cursor-pointer"
            >
              Confirmar Estorno
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
