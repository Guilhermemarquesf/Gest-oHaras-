import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, Wrench } from 'lucide-react';
import {
  saveIncident,
  saveMaintenanceTask,
  toggleIncidentResolved,
  updateMaintenanceStatus,
} from '../../services/firestoreService';
import type {
  Horse,
  IncidentType,
  MaintenanceArea,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTask,
  Organization,
  StableIncident,
} from '../../types';
import {
  INCIDENT_TYPE_LABELS,
  MAINTENANCE_AREA_LABELS,
  MAINTENANCE_PRIORITY_LABELS,
  MAINTENANCE_STATUS_LABELS,
} from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

export function OcorrenciasManutencaoView({
  org,
  user,
  horses,
  incidents,
  tasks,
}: {
  org: Organization;
  user: User;
  horses: Horse[];
  incidents: StableIncident[];
  tasks: MaintenanceTask[];
}) {
  const [tab, setTab] = useState<'ocorrencias' | 'manutencao'>('ocorrencias');

  // Incident form
  const [incOpen, setIncOpen] = useState(false);
  const [incHorseId, setIncHorseId] = useState('');
  const [incType, setIncType] = useState<IncidentType>('OBSERVACAO');
  const [incDesc, setIncDesc] = useState('');
  const [incLoc, setIncLoc] = useState('');

  // Maintenance form
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskArea, setTaskArea] = useState<MaintenanceArea>('CERCA');
  const [taskPriority, setTaskPriority] = useState<MaintenancePriority>('MEDIA');
  const [taskAssigned, setTaskAssigned] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSaveIncident(e: React.FormEvent) {
    e.preventDefault();
    const horse = horses.find((h) => h.id === incHorseId);
    if (!horse || !incDesc.trim()) return;
    setSaving(true);
    try {
      await saveIncident(org, user, {
        horse,
        incidentType: incType,
        description: incDesc,
        newLocation: incType === 'MOVIMENTACAO_BAIA' ? incLoc : undefined,
      });
      setIncOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setSaving(true);
    try {
      await saveMaintenanceTask(org, user, {
        title: taskTitle,
        area: taskArea,
        priority: taskPriority,
        status: 'ABERTO',
        description: taskDesc,
        assignedTo: taskAssigned,
      });
      setTaskOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Ocorrências de Baia & Manutenção"
        subtitle="Registro rápido do tratador (manqueira, recusa de trato, troca de baia) e ordens de serviço da propriedade"
        onAdd={() => {
          if (tab === 'ocorrencias') {
            setIncHorseId(horses[0]?.id || '');
            setIncType('OBSERVACAO');
            setIncDesc('');
            setIncLoc('');
            setIncOpen(true);
          } else {
            setTaskTitle('');
            setTaskArea('CERCA');
            setTaskPriority('MEDIA');
            setTaskAssigned('');
            setTaskDesc('');
            setTaskOpen(true);
          }
        }}
        addLabel={tab === 'ocorrencias' ? 'Nova Ocorrência' : 'Nova Manutenção'}
      />

      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
        <button
          type="button"
          onClick={() => setTab('ocorrencias')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'ocorrencias' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Ocorrências de Baia ({incidents.filter((i) => !i.resolved).length} abertas)
        </button>
        <button
          type="button"
          onClick={() => setTab('manutencao')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'manutencao' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Manutenção da Estrutura ({tasks.filter((t) => t.status !== 'RESOLVIDO').length} abertas)
        </button>
      </div>

      {tab === 'ocorrencias' ? (
        incidents.length === 0 ? (
          <EmptyState
            title="Nenhuma ocorrência registrada"
            description="Tratadores e veterinários podem reportar manqueiras, recusa de ração ou troca de baia."
            actionLabel="Registrar Ocorrência"
            onAction={() => {
              setIncHorseId(horses[0]?.id || '');
              setIncOpen(true);
            }}
          />
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Animal</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Descrição</th>
                    <th className="py-3 px-4">Reportado por</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{inc.horseName}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {INCIDENT_TYPE_LABELS[inc.incidentType]}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {inc.description}
                        {inc.newLocation && <span className="text-slate-500"> · Nova local.: {inc.newLocation}</span>}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{inc.reportedBy}</td>
                      <td className="py-3 px-4">
                        <StatusIndicator
                          tone={inc.resolved ? 'ok' : 'warn'}
                          label={inc.resolved ? 'Resolvida' : 'Em Aberto'}
                        />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleIncidentResolved(org, inc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {inc.resolved ? 'Reabrir' : 'Resolver'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : tasks.length === 0 ? (
        <EmptyState
          title="Nenhuma ordem de manutenção"
          description="Registre reparos de cercas, bebedouros, baias, pistas ou equipamentos."
          actionLabel="Abrir Chamado"
          onAction={() => setTaskOpen(true)}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Chamado</th>
                  <th className="py-3 px-4">Área</th>
                  <th className="py-3 px-4">Prioridade</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Atualizar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {tasks.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{t.title}</p>
                      <p className="text-xs text-slate-500">{t.description}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{MAINTENANCE_AREA_LABELS[t.area]}</td>
                    <td className="py-3 px-4">
                      <StatusIndicator
                        tone={t.priority === 'URGENTE' || t.priority === 'ALTA' ? 'danger' : t.priority === 'MEDIA' ? 'warn' : 'neutral'}
                        label={MAINTENANCE_PRIORITY_LABELS[t.priority]}
                      />
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{t.assignedTo || 'Não atribuído'}</td>
                    <td className="py-3 px-4">
                      <StatusIndicator
                        tone={t.status === 'RESOLVIDO' ? 'ok' : t.status === 'EM_ANDAMENTO' ? 'warn' : 'danger'}
                        label={MAINTENANCE_STATUS_LABELS[t.status]}
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <select
                        value={t.status}
                        onChange={(e) => void updateMaintenanceStatus(org, t, e.target.value as MaintenanceStatus)}
                        className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
                      >
                        {(Object.keys(MAINTENANCE_STATUS_LABELS) as MaintenanceStatus[]).map((s) => (
                          <option key={s} value={s}>
                            {MAINTENANCE_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={incOpen} onClose={() => setIncOpen(false)} title="Registrar Ocorrência de Baia" maxWidth="max-w-lg">
        <form onSubmit={handleSaveIncident} className="space-y-4">
          <div>
            <label className={labelClass}>Animal *</label>
            <select value={incHorseId} onChange={(e) => setIncHorseId(e.target.value)} className={inputClass}>
              {horses.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} ({h.location || 'Sem local'})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Tipo *</label>
            <select value={incType} onChange={(e) => setIncType(e.target.value as IncidentType)} className={inputClass}>
              {(Object.keys(INCIDENT_TYPE_LABELS) as IncidentType[]).map((t) => (
                <option key={t} value={t}>
                  {INCIDENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          {incType === 'MOVIMENTACAO_BAIA' && (
            <div>
              <label className={labelClass}>Nova Baia / Piquete *</label>
              <input
                type="text"
                required
                maxLength={80}
                value={incLoc}
                onChange={(e) => setIncLoc(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
          <div>
            <label className={labelClass}>Descrição *</label>
            <textarea
              rows={3}
              required
              maxLength={300}
              value={incDesc}
              onChange={(e) => setIncDesc(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setIncOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              Registrar
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={taskOpen} onClose={() => setTaskOpen(false)} title="Abrir Chamado de Manutenção" maxWidth="max-w-lg">
        <form onSubmit={handleSaveTask} className="space-y-4">
          <div>
            <label className={labelClass}>Título *</label>
            <input
              type="text"
              required
              maxLength={120}
              placeholder="Ex.: Consertar cerca piquete 03"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Área</label>
              <select value={taskArea} onChange={(e) => setTaskArea(e.target.value as MaintenanceArea)} className={inputClass}>
                {(Object.keys(MAINTENANCE_AREA_LABELS) as MaintenanceArea[]).map((a) => (
                  <option key={a} value={a}>
                    {MAINTENANCE_AREA_LABELS[a]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Prioridade</label>
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as MaintenancePriority)}
                className={inputClass}
              >
                {(Object.keys(MAINTENANCE_PRIORITY_LABELS) as MaintenancePriority[]).map((p) => (
                  <option key={p} value={p}>
                    {MAINTENANCE_PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className={labelClass}>Responsável</label>
            <input
              type="text"
              maxLength={100}
              value={taskAssigned}
              onChange={(e) => setTaskAssigned(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Detalhes</label>
            <textarea
              rows={2}
              maxLength={400}
              value={taskDesc}
              onChange={(e) => setTaskDesc(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setTaskOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-lg cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              Abrir Chamado
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
