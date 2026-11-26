import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, FileText, RotateCcw } from 'lucide-react';
import { markFinancialPaid, reverseFinancialEntry, saveFinancialEntry } from '../../services/firestoreService';
import type {
  AllocationType,
  BoardingClient,
  EntryType,
  FinancialCategory,
  FinancialEntry,
  FinancialStatus,
  Horse,
  Organization,
} from '../../types';
import { exportMonthlyFinancialSummaryPdf, exportTableToPdf, exportToCsv } from '../../utils/export';
import {
  ALLOCATION_TYPE_LABELS,
  currentMonthKey,
  ENTRY_TYPE_LABELS,
  FINANCIAL_CATEGORY_LABELS,
  FINANCIAL_STATUS_LABELS,
  formatCurrency,
  formatDate,
  fromInputDate,
  toInputDate,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

export function FinanceiroView({
  org,
  user,
  horses,
  clients,
  entries,
}: {
  org: Organization;
  user: User;
  horses: Horse[];
  clients: BoardingClient[];
  entries: FinancialEntry[];
}) {
  const [monthFilter, setMonthFilter] = useState(currentMonthKey());
  const [typeFilter, setTypeFilter] = useState<'TODOS' | EntryType>('TODOS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | FinancialStatus>('TODOS');

  const [formOpen, setFormOpen] = useState(false);
  const [entryType, setEntryType] = useState<EntryType>('DESPESA');
  const [category, setCategory] = useState<FinancialCategory>('RACAO');
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [status, setStatus] = useState<FinancialStatus>('PAGO');
  const [paymentMethod, setPaymentMethod] = useState('PIX');
  const [allocationType, setAllocationType] = useState<AllocationType>('CUSTO_GERAL');
  const [selectedHorseIds, setSelectedHorseIds] = useState<string[]>([]);
  const [clientId, setClientId] = useState('');
  const [dateStr, setDateStr] = useState(toInputDate());
  const [notes, setNotes] = useState('');

  const [reverseTarget, setReverseTarget] = useState<FinancialEntry | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (monthFilter && e.monthKey !== monthFilter) return false;
      if (typeFilter !== 'TODOS' && e.entryType !== typeFilter) return false;
      if (statusFilter !== 'TODOS' && e.status !== statusFilter) return false;
      return true;
    });
  }, [entries, monthFilter, typeFilter, statusFilter]);

  const activeEntries = useMemo(() => filtered.filter((e) => !e.reversed), [filtered]);
  const totalRevenue = useMemo(
    () => activeEntries.filter((e) => e.entryType === 'RECEITA').reduce((s, e) => s + e.totalAmount, 0),
    [activeEntries],
  );
  const totalExpense = useMemo(
    () => activeEntries.filter((e) => e.entryType === 'DESPESA').reduce((s, e) => s + e.totalAmount, 0),
    [activeEntries],
  );
  const pendingTotal = useMemo(
    () =>
      activeEntries
        .filter((e) => e.status === 'PENDENTE' || e.status === 'ATRASADO')
        .reduce((s, e) => s + e.totalAmount, 0),
    [activeEntries],
  );

  // Cost allocation breakdown per horse for the filtered month
  const costPerHorse = useMemo(() => {
    const map = new Map<string, { name: string; expense: number; revenue: number }>();
    horses.forEach((h) => map.set(h.id, { name: h.name, expense: 0, revenue: 0 }));

    activeEntries.forEach((e) => {
      if (e.horseIds.length > 0) {
        const share = e.totalAmount / e.horseIds.length;
        e.horseIds.forEach((hid) => {
          const item = map.get(hid);
          if (item) {
            if (e.entryType === 'DESPESA') item.expense += share;
            else item.revenue += share;
          }
        });
      }
    });

    return Array.from(map.values()).filter((x) => x.expense > 0 || x.revenue > 0);
  }, [activeEntries, horses]);

  function openNew() {
    setEntryType('DESPESA');
    setCategory('RACAO');
    setDescription('');
    setTotalAmount('');
    setStatus('PAGO');
    setPaymentMethod('PIX');
    setAllocationType('CUSTO_GERAL');
    setSelectedHorseIds([]);
    setClientId('');
    setDateStr(toInputDate());
    setNotes('');
    setFormOpen(true);
  }

  function toggleHorseSelection(id: string) {
    if (allocationType === 'CAVALO_UNICO') {
      setSelectedHorseIds([id]);
    } else {
      setSelectedHorseIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!description.trim()) return;
    setSaving(true);
    const linkedClient = clients.find((c) => c.id === clientId);
    const horseIds = allocationType === 'CUSTO_GERAL' ? [] : selectedHorseIds;
    const horseNamesSummary =
      allocationType === 'CUSTO_GERAL'
        ? 'Custo Geral da Propriedade'
        : horses
            .filter((h) => horseIds.includes(h.id))
            .map((h) => h.name)
            .join(', ') || 'Sem animal selecionado';

    const dateMillis = fromInputDate(dateStr);
    try {
      await saveFinancialEntry(org, user, {
        entryType,
        category,
        description,
        totalAmount: Number(totalAmount) || 0,
        status,
        paymentMethod,
        allocationType,
        horseIds,
        horseNamesSummary,
        clientId: linkedClient ? linkedClient.id : undefined,
        clientName: linkedClient ? linkedClient.name : undefined,
        monthKey: dateStr.slice(0, 7) || currentMonthKey(),
        dateMillis,
        notes,
      });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleReverse(e: React.FormEvent) {
    e.preventDefault();
    if (!reverseTarget || !reverseReason.trim()) return;
    setSaving(true);
    try {
      await reverseFinancialEntry(org, user, reverseTarget, reverseReason);
      setReverseTarget(null);
      setReverseReason('');
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      `financeiro_${monthFilter || 'geral'}_equigestao`,
      ['Data', 'Tipo', 'Categoria', 'Descrição', 'Rateio', 'Animais', 'Status', 'Forma Pgto', 'Valor', 'Estornado'],
      filtered.map((f) => [
        formatDate(f.dateMillis),
        ENTRY_TYPE_LABELS[f.entryType],
        FINANCIAL_CATEGORY_LABELS[f.category],
        f.description,
        ALLOCATION_TYPE_LABELS[f.allocationType],
        f.horseNamesSummary,
        FINANCIAL_STATUS_LABELS[f.status],
        f.paymentMethod,
        f.totalAmount.toFixed(2),
        f.reversed ? `Sim (${f.reversalReason || ''})` : 'Não',
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: `demonstrativo_financeiro_${monthFilter || 'geral'}`,
      title: `Demonstrativo Financeiro — ${monthFilter || 'Todo o Período'}`,
      subtitle: `${activeEntries.length} lançamentos válidos`,
      orgName: org.name,
      landscape: true,
      summaryLines: [
        `Receitas: ${formatCurrency(totalRevenue)}   |   Despesas: ${formatCurrency(totalExpense)}   |   Saldo Líquido: ${formatCurrency(totalRevenue - totalExpense)}`,
      ],
      headers: ['Data', 'Tipo', 'Categoria', 'Descrição', 'Rateio / Animais', 'Status', 'Valor'],
      rows: filtered.map((f) => [
        formatDate(f.dateMillis),
        ENTRY_TYPE_LABELS[f.entryType],
        FINANCIAL_CATEGORY_LABELS[f.category],
        f.description,
        f.horseNamesSummary || ALLOCATION_TYPE_LABELS[f.allocationType],
        f.reversed ? 'Estornado' : FINANCIAL_STATUS_LABELS[f.status],
        formatCurrency(f.totalAmount),
      ]),
    });
  }

  const summaryTargetMonth = monthFilter || currentMonthKey();

  function handleExportMonthlySummaryPdf() {
    exportMonthlyFinancialSummaryPdf({
      orgName: org.name,
      monthKey: summaryTargetMonth,
      entries,
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Financeiro & Rateio por Animal"
        subtitle="Fluxo de caixa, despesas por categoria, receitas de pensão, estorno auditado e exportação PDF/CSV"
        onAdd={openNew}
        addLabel="Novo Lançamento"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        extraActions={
          <button
            type="button"
            onClick={handleExportMonthlySummaryPdf}
            title={`Gerar relatório mensal resumido em PDF para ${summaryTargetMonth}`}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#14532D] bg-emerald-50/70 border border-emerald-200 rounded-lg hover:bg-emerald-100/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#14532D]" />
            Resumo Mensal ({summaryTargetMonth}) PDF
          </button>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Receitas ({monthFilter || 'Total'})</p>
          <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {formatCurrency(totalRevenue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Despesas ({monthFilter || 'Total'})</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrency(totalExpense)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Saldo Líquido</p>
          <p
            className={`text-xl font-bold font-mono tabular-nums mt-1 ${
              totalRevenue - totalExpense >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatCurrency(totalRevenue - totalExpense)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Em Aberto / Atrasado</p>
          <p className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {formatCurrency(pendingTotal)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div>
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className={inputClass}
          />
        </div>
        {monthFilter && (
          <button
            type="button"
            onClick={() => setMonthFilter('')}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 px-2.5 py-2 border border-slate-200 rounded-lg cursor-pointer"
          >
            Ver Todos os Meses
          </button>
        )}
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'TODOS' | EntryType)}
          className={`${inputClass} w-40`}
        >
          <option value="TODOS">Receitas e Despesas</option>
          <option value="RECEITA">Somente Receitas</option>
          <option value="DESPESA">Somente Despesas</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'TODOS' | FinancialStatus)}
          className={`${inputClass} w-40`}
        >
          <option value="TODOS">Todos os Status</option>
          {(Object.keys(FINANCIAL_STATUS_LABELS) as FinancialStatus[]).map((s) => (
            <option key={s} value={s}>
              {FINANCIAL_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      {/* Cost per horse */}
      {costPerHorse.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Rateio Alocado por Animal ({monthFilter || 'Geral'})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {costPerHorse.map((item) => (
              <div key={item.name} className="p-3 border border-slate-200 rounded-lg text-xs space-y-1">
                <p className="font-semibold text-slate-900">{item.name}</p>
                <p className="text-slate-600 font-mono tabular-nums">
                  Custo: <span className="text-slate-900 font-medium">{formatCurrency(item.expense)}</span>
                </p>
                {item.revenue > 0 && (
                  <p className="text-emerald-700 font-mono tabular-nums">
                    Receita: {formatCurrency(item.revenue)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ledger */}
      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum lançamento neste período"
          description="Registre despesas de ração, veterinário, ferrageamento ou receitas de pensão."
          actionLabel="Novo Lançamento"
          onAction={openNew}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Descrição / Categoria</th>
                  <th className="py-3 px-4">Rateio / Animais</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((f) => (
                  <tr key={f.id} className={f.reversed ? 'opacity-60 bg-slate-50' : 'hover:bg-slate-50/70'}>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums">{formatDate(f.dateMillis)}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{f.description}</p>
                      <p className="text-xs text-slate-500">
                        {ENTRY_TYPE_LABELS[f.entryType]} · {FINANCIAL_CATEGORY_LABELS[f.category]} · {f.paymentMethod}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p>{f.horseNamesSummary || ALLOCATION_TYPE_LABELS[f.allocationType]}</p>
                      {f.clientName && <p className="text-slate-500">{f.clientName}</p>}
                    </td>
                    <td className="py-3 px-4">
                      {f.reversed ? (
                        <StatusIndicator tone="danger" label={`Estornado (${f.reversalReason || '—'})`} />
                      ) : (
                        <StatusIndicator
                          tone={f.status === 'PAGO' ? 'ok' : f.status === 'ATRASADO' ? 'danger' : 'warn'}
                          label={FINANCIAL_STATUS_LABELS[f.status]}
                        />
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        f.entryType === 'RECEITA' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {f.entryType === 'RECEITA' ? '+' : '-'} {formatCurrency(f.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!f.reversed && (
                        <div className="inline-flex items-center gap-1.5">
                          {f.status !== 'PAGO' && (
                            <button
                              type="button"
                              onClick={() => void markFinancialPaid(org, f, user)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-50 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Quitar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setReverseTarget(f);
                              setReverseReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Estornar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Novo Lançamento */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="Novo Lançamento Financeiro" maxWidth="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Tipo *</label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as EntryType)}
                className={inputClass}
              >
                <option value="DESPESA">Despesa</option>
                <option value="RECEITA">Receita</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Categoria *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FinancialCategory)}
                className={inputClass}
              >
                {(Object.keys(FINANCIAL_CATEGORY_LABELS) as FinancialCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {FINANCIAL_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Descrição *</label>
              <input
                type="text"
                required
                maxLength={150}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Valor Total (R$) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                className={`${inputClass} font-mono`}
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
              <label className={labelClass}>Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as FinancialStatus)}
                className={inputClass}
              >
                {(Object.keys(FINANCIAL_STATUS_LABELS) as FinancialStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {FINANCIAL_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Forma de Pagamento</label>
              <input
                type="text"
                maxLength={50}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Tipo de Rateio</label>
              <select
                value={allocationType}
                onChange={(e) => {
                  const val = e.target.value as AllocationType;
                  setAllocationType(val);
                  if (val === 'CAVALO_UNICO' && selectedHorseIds.length > 1) {
                    setSelectedHorseIds(selectedHorseIds.slice(0, 1));
                  }
                }}
                className={inputClass}
              >
                {(Object.keys(ALLOCATION_TYPE_LABELS) as AllocationType[]).map((a) => (
                  <option key={a} value={a}>
                    {ALLOCATION_TYPE_LABELS[a]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Cliente Pensionista (opcional)</label>
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputClass}>
                <option value="">Nenhum</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {allocationType !== 'CUSTO_GERAL' && horses.length > 0 && (
            <div>
              <label className={labelClass}>
                Selecionar Animais para Rateio ({selectedHorseIds.length} selecionado(s))
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto p-3 border border-slate-200 rounded-lg">
                {horses.map((h) => (
                  <label key={h.id} className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedHorseIds.includes(h.id)}
                      onChange={() => toggleHorseSelection(h.id)}
                      className="rounded border-slate-300"
                    />
                    <span className="truncate">{h.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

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
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Lançamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Estorno */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Estornar Lançamento Financeiro"
        subtitle="O lançamento será marcado como estornado e registrado na Auditoria imutável"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReverse} className="space-y-4">
          <p className="text-xs text-slate-600">
            <strong>{reverseTarget?.description}</strong> · {formatCurrency(reverseTarget?.totalAmount || 0)}
          </p>
          <div>
            <label className={labelClass}>Motivo do Estorno *</label>
            <input
              type="text"
              required
              maxLength={200}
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
