import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Copy, FileDown, KeyRound, Plus, Search, Shield } from 'lucide-react';
import {
  createInviteCode,
  createOrganization,
  redeemInviteCode,
  setUserActiveOrg,
  updateMemberRole,
} from '../../services/firestoreService';
import type {
  AuditLogEntry,
  Organization,
  OrgType,
  TeamMember,
  UserRole,
} from '../../types';
import { exportCriticalAuditAnnualPdf, exportToCsv } from '../../utils/export';
import { formatDateTime, ORG_TYPE_LABELS, ROLE_LABELS } from '../../utils/format';
import { inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

function isCriticalAuditEntry(entry: AuditLogEntry): boolean {
  const action = entry.actionType.toUpperCase();
  return (
    action.startsWith('EXCLUSAO') ||
    action.startsWith('ESTORNO') ||
    action.startsWith('ALTERACAO') ||
    action === 'MOVIMENTACAO_VENDA' ||
    action === 'MOVIMENTACAO_SAIDA'
  );
}

export function EquipeAuditoriaView({
  org,
  orgs,
  user,
  members,
  auditLogs,
  isAdmin,
}: {
  org: Organization;
  orgs: Organization[];
  user: User;
  members: TeamMember[];
  auditLogs: AuditLogEntry[];
  isAdmin: boolean;
}) {
  const currentYear = new Date().getFullYear();
  const [inviteRole, setInviteRole] = useState<UserRole>('TRATADOR');
  const [generatedCode, setGeneratedCode] = useState('');
  const [copied, setCopied] = useState(false);

  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgType, setNewOrgType] = useState<OrgType>('HARAS');
  const [newOrgCity, setNewOrgCity] = useState('');

  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');

  const [selectedYear, setSelectedYear] = useState<string>(String(currentYear));
  const [criticalOnly, setCriticalOnly] = useState<boolean>(true);
  const [moduleFilter, setModuleFilter] = useState<string>('TODOS');
  const [auditSearch, setAuditSearch] = useState<string>('');

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    auditLogs.forEach((a) => {
      if (a.eventDateMillis) {
        years.add(new Date(a.eventDateMillis).getFullYear());
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [auditLogs, currentYear]);

  const availableModules = useMemo(() => {
    const mods = new Set<string>();
    auditLogs.forEach((a) => {
      if (a.entityLabel) mods.add(a.entityLabel);
    });
    return Array.from(mods).sort((a, b) => a.localeCompare(b));
  }, [auditLogs]);

  const yearAuditLogs = useMemo(() => {
    if (selectedYear === 'TODOS') return auditLogs;
    const yr = Number(selectedYear);
    return auditLogs.filter((a) => new Date(a.eventDateMillis).getFullYear() === yr);
  }, [auditLogs, selectedYear]);

  const yearCriticalLogs = useMemo(
    () => yearAuditLogs.filter(isCriticalAuditEntry),
    [yearAuditLogs],
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return yearAuditLogs.filter((a) => {
      if (criticalOnly && !isCriticalAuditEntry(a)) return false;
      if (moduleFilter !== 'TODOS' && a.entityLabel !== moduleFilter) return false;
      if (q) {
        return (
          a.actionType.toLowerCase().includes(q) ||
          a.entityLabel.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.actorName.toLowerCase().includes(q) ||
          (a.reason || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [yearAuditLogs, criticalOnly, moduleFilter, auditSearch]);

  async function handleGenerateInvite() {
    const code = await createInviteCode(org, inviteRole);
    setGeneratedCode(code);
    setCopied(false);
  }

  async function handleCopyCode() {
    if (!generatedCode) return;
    await navigator.clipboard.writeText(generatedCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  async function handleCreateOrg(e: React.FormEvent) {
    e.preventDefault();
    if (newOrgName.trim().length < 2) return;
    await createOrganization(user, { name: newOrgName, type: newOrgType, city: newOrgCity });
    setNewOrgOpen(false);
  }

  async function handleJoinOrg(e: React.FormEvent) {
    e.preventDefault();
    setJoinError('');
    try {
      await redeemInviteCode(user, joinCode);
      setJoinOpen(false);
      setJoinCode('');
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Código inválido.');
    }
  }

  function handleExportAuditCsv() {
    exportToCsv(
      `auditoria_equigestao_${selectedYear === 'TODOS' ? 'completo' : selectedYear}`,
      ['Data/Hora', 'Classificação', 'Ação', 'Módulo', 'Resumo', 'Responsável', 'Motivo'],
      filteredAuditLogs.map((a) => [
        formatDateTime(a.eventDateMillis),
        isCriticalAuditEntry(a) ? 'Crítica' : 'Operacional',
        a.actionType,
        a.entityLabel,
        a.summary,
        a.actorName,
        a.reason,
      ]),
    );
  }

  function handleExportCriticalAnnualPdf() {
    const yearLabel = selectedYear === 'TODOS' ? 'Todos os Períodos' : `Ano ${selectedYear}`;
    const criticalEntriesForPdf = yearCriticalLogs.filter((a) => {
      if (moduleFilter !== 'TODOS' && a.entityLabel !== moduleFilter) return false;
      if (auditSearch.trim()) {
        const q = auditSearch.trim().toLowerCase();
        return (
          a.actionType.toLowerCase().includes(q) ||
          a.entityLabel.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.actorName.toLowerCase().includes(q) ||
          (a.reason || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    exportCriticalAuditAnnualPdf({
      orgName: org.name,
      yearLabel,
      scopeLabel:
        moduleFilter === 'TODOS'
          ? 'Todas as alterações críticas (exclusões sanitárias, saldo financeiro, estornos, RBAC e saídas)'
          : `Alterações críticas — Módulo ${moduleFilter}`,
      entries: criticalEntriesForPdf,
      totalYearEvents: yearAuditLogs.length,
      actorName: user.displayName || user.email || 'Administrador',
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Equipe, Permissões & Auditoria"
        subtitle={`${org.name} (${ORG_TYPE_LABELS[org.type]}) · Controle RBAC e trilha imutável de auditoria`}
        onExportCsv={handleExportAuditCsv}
        onExportPdf={handleExportCriticalAnnualPdf}
      />

      {/* Propriedades & Troca de Tenant */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Propriedade Ativa</p>
          <p className="text-base font-semibold text-slate-900">
            {org.name} · {org.city || 'Sem cidade'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {orgs.length > 1 && (
            <select
              value={org.id}
              onChange={(e) => void setUserActiveOrg(user.uid, e.target.value)}
              className={`${inputClass} w-56`}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setJoinOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Usar Convite
          </button>
          <button
            type="button"
            onClick={() => setNewOrgOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-emerald-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Nova Propriedade
          </button>
        </div>
      </div>

      {/* Convites (Somente Admin / Owner) */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#14532D]" />
            <h3 className="text-base font-semibold text-slate-900">Convidar Membro para a Equipe</h3>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-56">
              <label className={labelClass}>Perfil de Acesso (RBAC)</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as UserRole)}
                className={inputClass}
              >
                {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateInvite()}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Gerar Código de Convite
            </button>
            {generatedCode && (
              <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                <span className="font-mono text-sm font-semibold text-slate-900">{generatedCode}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'Copiado!' : 'Copiar'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Membros da Equipe */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">Membros da Equipe ({members.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nome</th>
                <th className="py-3 px-4">E-mail</th>
                <th className="py-3 px-4">Perfil Atual</th>
                <th className="py-3 px-4">Acesso Financeiro</th>
                {isAdmin && <th className="py-3 px-4 text-right">Alterar Perfil</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-semibold text-slate-900">{m.displayName}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{m.email}</td>
                  <td className="py-3 px-4 text-xs font-medium text-slate-800">{ROLE_LABELS[m.role]}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {org.financeViewerUids.includes(m.memberUid) ? 'Autorizado' : 'Restrito'}
                  </td>
                  {isAdmin && (
                    <td className="py-3 px-4 text-right">
                      {m.memberUid === org.ownerId ? (
                        <span className="text-xs text-slate-400">Proprietário</span>
                      ) : (
                        <select
                          value={m.role}
                          onChange={(e) => void updateMemberRole(org, m, e.target.value as UserRole, user)}
                          className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
                        >
                          {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Auditoria Imutável & Relatório Anual Crítico */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Trilha de Auditoria &amp; Alterações Críticas ({filteredAuditLogs.length})
            </h3>
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
              {yearCriticalLogs.length} alteração(ões) crítica(s) em{' '}
              {selectedYear === 'TODOS' ? 'todos os anos' : selectedYear} · {yearAuditLogs.length}{' '}
              registro(s) no período
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCriticalAnnualPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            Relatório Crítico PDF ({selectedYear === 'TODOS' ? 'Todos' : selectedYear})
          </button>
        </div>

        {/* Filtros por Período Anual, Escopo Crítico, Módulo e Busca */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
          <select
            aria-label="Filtrar por período anual"
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className={`${inputClass} lg:w-40 font-mono tabular-nums`}
          >
            {availableYears.map((yr) => (
              <option key={yr} value={String(yr)}>
                Ano {yr}
              </option>
            ))}
            <option value="TODOS">Todos os Anos</option>
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setCriticalOnly(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                criticalOnly ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Alterações Críticas
            </button>
            <button
              type="button"
              onClick={() => setCriticalOnly(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !criticalOnly ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Todos os Eventos
            </button>
          </div>

          <select
            aria-label="Filtrar por módulo"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className={`${inputClass} lg:w-48`}
          >
            <option value="TODOS">Todos os Módulos</option>
            {availableModules.map((mod) => (
              <option key={mod} value={mod}>
                {mod}
              </option>
            ))}
          </select>

          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Buscar por ação, responsável ou resumo..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              className={`${inputClass} pl-9`}
            />
          </div>
        </div>

        {filteredAuditLogs.length === 0 ? (
          <div className="p-6 text-center space-y-1">
            <p className="text-sm font-medium text-slate-800">
              Nenhum evento encontrado para o período selecionado
            </p>
            <p className="text-xs text-slate-500">
              {criticalOnly
                ? `Nenhuma alteração crítica registrada em ${selectedYear === 'TODOS' ? 'todo o histórico' : selectedYear}. Alterne para "Todos os Eventos" ou selecione outro ano.`
                : 'Nenhum registro de auditoria corresponde aos filtros atuais.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Data / Hora</th>
                  <th className="py-3 px-4">Classificação</th>
                  <th className="py-3 px-4">Ação / Módulo</th>
                  <th className="py-3 px-4">Resumo</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredAuditLogs.map((a) => {
                  const isCrit = isCriticalAuditEntry(a);
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDateTime(a.eventDateMillis)}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusIndicator
                          tone={isCrit ? 'danger' : 'neutral'}
                          label={isCrit ? 'Crítica' : 'Operacional'}
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-slate-900">{a.actionType}</p>
                        <p className="text-slate-500">{a.entityLabel}</p>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{a.summary}</td>
                      <td className="py-2.5 px-4 text-slate-700">{a.actorName}</td>
                      <td className="py-2.5 px-4 text-slate-500">{a.reason || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={newOrgOpen} onClose={() => setNewOrgOpen(false)} title="Criar Nova Propriedade" maxWidth="max-w-md">
        <form onSubmit={handleCreateOrg} className="space-y-4">
          <div>
            <label className={labelClass}>Nome *</label>
            <input
              type="text"
              required
              maxLength={100}
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Tipo</label>
            <select
              value={newOrgType}
              onChange={(e) => setNewOrgType(e.target.value as OrgType)}
              className={inputClass}
            >
              {(Object.keys(ORG_TYPE_LABELS) as OrgType[]).map((t) => (
                <option key={t} value={t}>
                  {ORG_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Cidade / UF</label>
            <input
              type="text"
              maxLength={80}
              value={newOrgCity}
              onChange={(e) => setNewOrgCity(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setNewOrgOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Criar Propriedade
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={joinOpen} onClose={() => setJoinOpen(false)} title="Entrar em Propriedade com Convite" maxWidth="max-w-md">
        <form onSubmit={handleJoinOrg} className="space-y-4">
          {joinError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {joinError}
            </div>
          )}
          <div>
            <label className={labelClass}>Código de Convite *</label>
            <input
              type="text"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              className={`${inputClass} font-mono uppercase`}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setJoinOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Entrar na Equipe
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
