import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeftRight, Eye, FileDown, FileSpreadsheet, Pencil, Search } from 'lucide-react';
import { registerHorseMovement, saveHorse } from '../../services/firestoreService';
import type {
  BoardingClient,
  DietPlan,
  FinancialEntry,
  HealthRecord,
  Horse,
  HorseCategory,
  HorseMovement,
  HorseSex,
  HorseStatus,
  MovementType,
  Organization,
} from '../../types';
import { exportHorseDossierPdf, exportPlantelToXlsx, exportTableToPdf, exportToCsv } from '../../utils/export';
import {
  formatCurrency,
  formatDate,
  HORSE_CATEGORY_LABELS,
  HORSE_SEX_LABELS,
  HORSE_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

const emptyHorseForm = {
  name: '',
  registrationNumber: '',
  microchip: '',
  coat: '',
  sex: 'GARANHAO' as HorseSex,
  birthDate: '',
  breed: 'Mangalarga Marchador',
  category: 'PISTA' as HorseCategory,
  location: '',
  status: 'ATIVO' as HorseStatus,
  sireName: '',
  damName: '',
  paternalGrandsire: '',
  paternalGranddam: '',
  maternalGrandsire: '',
  maternalGranddam: '',
  clientId: '',
  notes: '',
};

export function PlantelView({
  org,
  user,
  canViewFinance,
  horses,
  clients,
  healthRecords,
  movements,
  diets,
  financialEntries,
}: {
  org: Organization;
  user: User;
  canViewFinance: boolean;
  horses: Horse[];
  clients: BoardingClient[];
  healthRecords: HealthRecord[];
  movements: HorseMovement[];
  diets: DietPlan[];
  financialEntries: FinancialEntry[];
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | HorseStatus>('TODOS');
  const [catFilter, setCatFilter] = useState<'TODAS' | HorseCategory>('TODAS');

  const [formOpen, setFormOpen] = useState(false);
  const [editingHorse, setEditingHorse] = useState<Horse | null>(null);
  const [form, setForm] = useState(emptyHorseForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [dossierHorse, setDossierHorse] = useState<Horse | null>(null);
  const [movementHorse, setMovementHorse] = useState<Horse | null>(null);
  const [movType, setMovType] = useState<MovementType>('BAIA_PIQUETE');
  const [movLocation, setMovLocation] = useState('');
  const [movStatus, setMovStatus] = useState<HorseStatus>('ATIVO');
  const [movReason, setMovReason] = useState('');

  const filtered = useMemo(() => {
    return horses.filter((h) => {
      if (statusFilter !== 'TODOS' && h.status !== statusFilter) return false;
      if (catFilter !== 'TODAS' && h.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          h.name.toLowerCase().includes(q) ||
          h.breed.toLowerCase().includes(q) ||
          h.registrationNumber.toLowerCase().includes(q) ||
          h.location.toLowerCase().includes(q) ||
          (h.clientName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [horses, statusFilter, catFilter, search]);

  function openNew() {
    setEditingHorse(null);
    setForm(emptyHorseForm);
    setError('');
    setFormOpen(true);
  }

  function openEdit(h: Horse) {
    setEditingHorse(h);
    setForm({
      name: h.name,
      registrationNumber: h.registrationNumber,
      microchip: h.microchip,
      coat: h.coat,
      sex: h.sex,
      birthDate: h.birthDate,
      breed: h.breed,
      category: h.category,
      location: h.location,
      status: h.status,
      sireName: h.sireName,
      damName: h.damName,
      paternalGrandsire: h.paternalGrandsire,
      paternalGranddam: h.paternalGranddam,
      maternalGrandsire: h.maternalGrandsire,
      maternalGranddam: h.maternalGranddam,
      clientId: h.clientId || '',
      notes: h.notes,
    });
    setError('');
    setFormOpen(true);
  }

  async function handleSaveHorse(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Informe o nome do animal.');
      return;
    }
    setSaving(true);
    setError('');
    const linkedClient = clients.find((c) => c.id === form.clientId);
    try {
      await saveHorse(
        org,
        {
          ...form,
          clientId: linkedClient ? linkedClient.id : undefined,
          clientName: linkedClient ? linkedClient.name : undefined,
        },
        editingHorse?.id,
      );
      setFormOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar animal.');
    } finally {
      setSaving(false);
    }
  }

  function openMovement(h: Horse) {
    setMovementHorse(h);
    setMovType('BAIA_PIQUETE');
    setMovLocation(h.location);
    setMovStatus(h.status);
    setMovReason('');
  }

  async function handleConfirmMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!movementHorse) return;
    setSaving(true);
    try {
      await registerHorseMovement(org, user, movementHorse, {
        movementType: movType,
        toLocation: movLocation,
        newStatus: movStatus,
        reason: movReason,
      });
      setMovementHorse(null);
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    exportToCsv(
      'plantel_equigestao',
      ['Nome', 'Registro', 'Microchip', 'Raça', 'Pelagem', 'Sexo', 'Categoria', 'Localização', 'Status', 'Pensionista'],
      filtered.map((h) => [
        h.name,
        h.registrationNumber,
        h.microchip,
        h.breed,
        h.coat,
        HORSE_SEX_LABELS[h.sex],
        HORSE_CATEGORY_LABELS[h.category],
        h.location,
        HORSE_STATUS_LABELS[h.status],
        h.clientName || 'Próprio',
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: 'plantel_equigestao',
      title: 'Relatório do Plantel',
      subtitle: `Total de ${filtered.length} animais listados`,
      orgName: org.name,
      landscape: true,
      headers: ['Animal', 'Registro', 'Raça', 'Sexo', 'Categoria', 'Localização', 'Status', 'Pensionista'],
      rows: filtered.map((h) => [
        h.name,
        h.registrationNumber || '—',
        h.breed || '—',
        HORSE_SEX_LABELS[h.sex],
        HORSE_CATEGORY_LABELS[h.category],
        h.location || '—',
        HORSE_STATUS_LABELS[h.status],
        h.clientName || 'Próprio',
      ]),
    });
  }

  function handleExportExcel() {
    exportPlantelToXlsx({
      orgName: org.name,
      orgCity: org.city,
      horses,
    });
  }

  const dossierHealth = useMemo(
    () => (dossierHorse ? healthRecords.filter((r) => r.horseId === dossierHorse.id) : []),
    [dossierHorse, healthRecords],
  );
  const dossierMovements = useMemo(
    () => (dossierHorse ? movements.filter((m) => m.horseId === dossierHorse.id) : []),
    [dossierHorse, movements],
  );
  const dossierDiets = useMemo(
    () => (dossierHorse ? diets.filter((d) => d.horseId === dossierHorse.id && d.active) : []),
    [dossierHorse, diets],
  );
  const dossierFinancial = useMemo(
    () =>
      dossierHorse
        ? financialEntries.filter((f) => !f.reversed && f.horseIds.includes(dossierHorse.id))
        : [],
    [dossierHorse, financialEntries],
  );

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Plantel & Dossiê dos Animais"
        subtitle="Cadastro completo, genealogia, baia/piquete, movimentações e exportação individual"
        onAdd={openNew}
        addLabel="Novo Cavalo"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        extraActions={
          <button
            type="button"
            onClick={handleExportExcel}
            title="Exportar planilha Excel (.xlsx) com todos os registros do plantel"
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#14532D] bg-emerald-50/70 border border-emerald-200 rounded-lg hover:bg-emerald-100/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#14532D]" />
            Exportar Planilha
          </button>
        }
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por nome, registro, raça, baia ou cliente..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'TODOS' | HorseStatus)}
          className={`${inputClass} md:w-44`}
        >
          <option value="TODOS">Todos os Status</option>
          {(Object.keys(HORSE_STATUS_LABELS) as HorseStatus[]).map((s) => (
            <option key={s} value={s}>
              {HORSE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value as 'TODAS' | HorseCategory)}
          className={`${inputClass} md:w-48`}
        >
          <option value="TODAS">Todas as Categorias</option>
          {(Object.keys(HORSE_CATEGORY_LABELS) as HorseCategory[]).map((c) => (
            <option key={c} value={c}>
              {HORSE_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Nenhum animal encontrado"
          description="Cadastre seu primeiro cavalo ou ajuste os filtros de busca acima."
          actionLabel="Cadastrar Cavalo"
          onAction={openNew}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Animal</th>
                  <th className="py-3 px-4">Raça / Pelagem</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Localização</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filtered.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{h.name}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        {h.registrationNumber || 'Sem registro'} · {HORSE_SEX_LABELS[h.sex]}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-900">{h.breed || '—'}</p>
                      <p className="text-xs text-slate-500">{h.coat || '—'}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="text-slate-800">{HORSE_CATEGORY_LABELS[h.category]}</p>
                      {h.clientName && <p className="text-xs text-slate-500">{h.clientName}</p>}
                    </td>
                    <td className="py-3 px-4 text-slate-800">{h.location || '—'}</td>
                    <td className="py-3 px-4">
                      <StatusIndicator
                        tone={
                          h.status === 'ATIVO'
                            ? 'ok'
                            : h.status === 'TRATAMENTO'
                              ? 'warn'
                              : h.status === 'INATIVO'
                                ? 'danger'
                                : 'neutral'
                        }
                        label={HORSE_STATUS_LABELS[h.status]}
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDossierHorse(h)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Dossiê
                        </button>
                        <button
                          type="button"
                          onClick={() => openMovement(h)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          Mover
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          aria-label={`Editar ${h.name}`}
                          className="p-1.5 text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Form Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingHorse ? `Editar ${editingHorse.name}` : 'Cadastrar Novo Cavalo'}
        subtitle="Preencha identificação, localização e genealogia de 3 gerações"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSaveHorse} className="space-y-5">
          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Nome do Animal *</label>
              <input
                type="text"
                required
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Registro (ABCCMM / ABQM)</label>
              <input
                type="text"
                maxLength={60}
                value={form.registrationNumber}
                onChange={(e) => setForm({ ...form, registrationNumber: e.target.value })}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Microchip</label>
              <input
                type="text"
                maxLength={60}
                value={form.microchip}
                onChange={(e) => setForm({ ...form, microchip: e.target.value })}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Raça</label>
              <input
                type="text"
                maxLength={60}
                value={form.breed}
                onChange={(e) => setForm({ ...form, breed: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Pelagem</label>
              <input
                type="text"
                maxLength={50}
                value={form.coat}
                onChange={(e) => setForm({ ...form, coat: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Data de Nascimento</label>
              <input
                type="date"
                value={form.birthDate}
                onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Sexo</label>
              <select
                value={form.sex}
                onChange={(e) => setForm({ ...form, sex: e.target.value as HorseSex })}
                className={inputClass}
              >
                {(Object.keys(HORSE_SEX_LABELS) as HorseSex[]).map((s) => (
                  <option key={s} value={s}>
                    {HORSE_SEX_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Categoria</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as HorseCategory })}
                className={inputClass}
              >
                {(Object.keys(HORSE_CATEGORY_LABELS) as HorseCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {HORSE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Localização (Baia / Piquete)</label>
              <input
                type="text"
                maxLength={80}
                placeholder="Ex.: Baia 01 ou Piquete Sul"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as HorseStatus })}
                className={inputClass}
              >
                {(Object.keys(HORSE_STATUS_LABELS) as HorseStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {HORSE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canViewFinance && (
            <div>
              <label className={labelClass}>Cliente Pensionista (opcional)</label>
              <select
                value={form.clientId}
                onChange={(e) => setForm({ ...form, clientId: e.target.value })}
                className={inputClass}
              >
                <option value="">Animal Próprio da Propriedade</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="border-t border-slate-200 pt-4">
            <h4 className="text-sm font-semibold text-slate-900 mb-3">Genealogia (Pedigree)</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Pai (Garanhão)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.sireName}
                  onChange={(e) => setForm({ ...form, sireName: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Mãe (Matriz)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.damName}
                  onChange={(e) => setForm({ ...form, damName: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Avô Paterno</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.paternalGrandsire}
                  onChange={(e) => setForm({ ...form, paternalGrandsire: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Avó Paterna</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.paternalGranddam}
                  onChange={(e) => setForm({ ...form, paternalGranddam: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Avô Materno</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.maternalGrandsire}
                  onChange={(e) => setForm({ ...form, maternalGrandsire: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Avó Materna</label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.maternalGranddam}
                  onChange={(e) => setForm({ ...form, maternalGranddam: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <div>
            <label className={labelClass}>Observações</label>
            <textarea
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Salvando...' : editingHorse ? 'Salvar Alterações' : 'Cadastrar Cavalo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Movement Modal */}
      <Modal
        open={Boolean(movementHorse)}
        onClose={() => setMovementHorse(null)}
        title={`Movimentar ${movementHorse?.name || ''}`}
        subtitle="Atualiza localização/status e registra histórico auditável"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleConfirmMovement} className="space-y-4">
          <div>
            <label className={labelClass}>Tipo de Movimentação</label>
            <select
              value={movType}
              onChange={(e) => setMovType(e.target.value as MovementType)}
              className={inputClass}
            >
              {(Object.keys(MOVEMENT_TYPE_LABELS) as MovementType[]).map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Nova Localização (Baia / Piquete / Destino)</label>
            <input
              type="text"
              required
              maxLength={80}
              value={movLocation}
              onChange={(e) => setMovLocation(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Novo Status</label>
            <select
              value={movStatus}
              onChange={(e) => setMovStatus(e.target.value as HorseStatus)}
              className={inputClass}
            >
              {(Object.keys(HORSE_STATUS_LABELS) as HorseStatus[]).map((s) => (
                <option key={s} value={s}>
                  {HORSE_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Motivo / Observação</label>
            <input
              type="text"
              required
              maxLength={300}
              placeholder="Ex.: Soltura no piquete ou viagem para prova"
              value={movReason}
              onChange={(e) => setMovReason(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setMovementHorse(null)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] cursor-pointer"
            >
              {saving ? 'Registrando...' : 'Confirmar Movimentação'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Dossier Modal */}
      <Modal
        open={Boolean(dossierHorse)}
        onClose={() => setDossierHorse(null)}
        title={`Dossiê — ${dossierHorse?.name || ''}`}
        subtitle={
          dossierHorse
            ? `${dossierHorse.breed} · ${dossierHorse.registrationNumber || 'Sem registro'} · ${dossierHorse.location || 'Sem local'}`
            : ''
        }
        maxWidth="max-w-4xl"
      >
        {dossierHorse && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="text-xs text-slate-600 space-y-1">
                <p>
                  <span className="font-semibold text-slate-900">Microchip:</span>{' '}
                  <span className="font-mono">{dossierHorse.microchip || '—'}</span> ·{' '}
                  <span className="font-semibold text-slate-900">Nascimento:</span>{' '}
                  {dossierHorse.birthDate || '—'} ·{' '}
                  <span className="font-semibold text-slate-900">Pelagem:</span> {dossierHorse.coat || '—'}
                </p>
                <p>
                  <span className="font-semibold text-slate-900">Observações:</span> {dossierHorse.notes || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  exportHorseDossierPdf({
                    orgName: org.name,
                    horse: dossierHorse,
                    healthRecords: dossierHealth,
                    movements: dossierMovements,
                    diets: dossierDiets,
                    financialEntries: canViewFinance ? dossierFinancial : [],
                  })
                }
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] cursor-pointer shrink-0"
              >
                <FileDown className="w-4 h-4" />
                Exportar Dossiê PDF
              </button>
            </div>

            {/* Pedigree */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-3">Árvore Genealógica</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-semibold text-slate-500">Linhagem Paterna</p>
                  <p className="text-sm font-semibold text-slate-900">{dossierHorse.sireName || 'Pai não informado'}</p>
                  <p className="text-slate-600">
                    Avôs: {dossierHorse.paternalGrandsire || '—'} × {dossierHorse.paternalGranddam || '—'}
                  </p>
                </div>
                <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                  <p className="font-semibold text-slate-500">Linhagem Materna</p>
                  <p className="text-sm font-semibold text-slate-900">{dossierHorse.damName || 'Mãe não informada'}</p>
                  <p className="text-slate-600">
                    Avôs: {dossierHorse.maternalGrandsire || '—'} × {dossierHorse.maternalGranddam || '—'}
                  </p>
                </div>
              </div>
            </div>

            {/* Health History */}
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-2">
                Histórico Sanitário & GTA ({dossierHealth.length})
              </h4>
              {dossierHealth.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum exame ou vacina registrado.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Procedimento</th>
                        <th className="py-2 px-3">Aplicação</th>
                        <th className="py-2 px-3">Vencimento</th>
                        <th className="py-2 px-3">Profissional</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {dossierHealth.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 px-3 font-medium text-slate-900">{r.title}</td>
                          <td className="py-2 px-3 font-mono tabular-nums">{formatDate(r.appliedDateMillis)}</td>
                          <td className="py-2 px-3 font-mono tabular-nums">{formatDate(r.nextDueDateMillis)}</td>
                          <td className="py-2 px-3 text-slate-600">{r.professional || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Movements & Costs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Dieta Ativa ({dossierDiets.length})
                </h4>
                {dossierDiets.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma dieta vinculada.</p>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                    {dossierDiets.map((d) => (
                      <div key={d.id} className="p-2.5 flex items-center justify-between">
                        <span className="font-medium text-slate-800">{d.feedItemName}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {d.morningQty} / {d.afternoonQty} / {d.nightQty} {d.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Movimentações ({dossierMovements.length})
                </h4>
                {dossierMovements.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma movimentação registrada.</p>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                    {dossierMovements.slice(0, 5).map((m) => (
                      <div key={m.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-slate-800">
                            {m.fromLocation || '—'} → {m.toLocation || '—'}
                          </p>
                          <p className="text-slate-500">{m.reason}</p>
                        </div>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0">
                          {formatDate(m.movementDateMillis)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {canViewFinance && dossierFinancial.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">
                  Custos e Receitas Alocados ({dossierFinancial.length})
                </h4>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                  {dossierFinancial.slice(0, 6).map((f) => (
                    <div key={f.id} className="p-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-medium text-slate-800">{f.description}</span>
                        <span className="text-slate-400"> · {formatDate(f.dateMillis)}</span>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          f.entryType === 'RECEITA' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {formatCurrency(f.totalAmount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
