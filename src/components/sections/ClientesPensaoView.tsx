import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Receipt } from 'lucide-react';
import { generateMonthlyBoardingCharge, saveBoardingClient } from '../../services/firestoreService';
import type { BoardingClient, Horse, Organization } from '../../types';
import { exportTableToPdf, exportToCsv } from '../../utils/export';
import { currentMonthKey, formatCurrency } from '../../utils/format';
import { EmptyState, inputClass, labelClass, Modal, SectionHeader, StatusIndicator } from '../ui/Primitives';

export function ClientesPensaoView({
  org,
  user,
  clients,
  horses,
}: {
  org: Organization;
  user: User;
  clients: BoardingClient[];
  horses: Horse[];
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BoardingClient | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [boardingFee, setBoardingFee] = useState('1800');
  const [trainingFee, setTrainingFee] = useState('0');
  const [dueDay, setDueDay] = useState('10');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  function openNew() {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setBoardingFee('1800');
    setTrainingFee('0');
    setDueDay('10');
    setActive(true);
    setNotes('');
    setOpen(true);
  }

  function openEdit(c: BoardingClient) {
    setEditing(c);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email);
    setBoardingFee(String(c.monthlyBoardingFee));
    setTrainingFee(String(c.monthlyTrainingFee));
    setDueDay(String(c.dueDay));
    setActive(c.active);
    setNotes(c.notes);
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await saveBoardingClient(
        org,
        {
          name,
          phone,
          email,
          monthlyBoardingFee: Number(boardingFee) || 0,
          monthlyTrainingFee: Number(trainingFee) || 0,
          dueDay: Number(dueDay) || 10,
          active,
          notes,
        },
        editing?.id,
      );
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleCharge(client: BoardingClient) {
    const linked = horses.filter((h) => h.clientId === client.id);
    const mk = currentMonthKey();
    await generateMonthlyBoardingCharge(org, user, client, linked, mk);
    setFeedback(`Cobrança de ${mk} gerada no Financeiro para ${client.name}.`);
    setTimeout(() => setFeedback(''), 4000);
  }

  function handleExportCsv() {
    exportToCsv(
      'clientes_pensao_equigestao',
      ['Cliente', 'Telefone', 'E-mail', 'Pensão Mensal', 'Treinamento Mensal', 'Total Mensal', 'Dia Venc.', 'Ativo'],
      clients.map((c) => [
        c.name,
        c.phone,
        c.email,
        c.monthlyBoardingFee.toFixed(2),
        c.monthlyTrainingFee.toFixed(2),
        (c.monthlyBoardingFee + c.monthlyTrainingFee).toFixed(2),
        c.dueDay,
        c.active ? 'Sim' : 'Não',
      ]),
    );
  }

  function handleExportPdf() {
    exportTableToPdf({
      filename: 'clientes_pensao',
      title: 'Clientes de Pensão & Treinamento',
      subtitle: `${clients.length} contratos cadastrados`,
      orgName: org.name,
      landscape: true,
      headers: ['Cliente', 'Contato', 'Pensão', 'Treinamento', 'Total Mensal', 'Venc.', 'Status'],
      rows: clients.map((c) => [
        c.name,
        `${c.phone || '—'} · ${c.email || '—'}`,
        formatCurrency(c.monthlyBoardingFee),
        formatCurrency(c.monthlyTrainingFee),
        formatCurrency(c.monthlyBoardingFee + c.monthlyTrainingFee),
        `Dia ${c.dueDay}`,
        c.active ? 'Ativo' : 'Inativo',
      ]),
    });
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Clientes de Pensão & Treinamento"
        subtitle="Contratos recorrentes, animais vinculados e faturamento mensal integrado ao Financeiro"
        onAdd={openNew}
        addLabel="Novo Cliente"
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
      />

      {feedback && (
        <div className="p-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
          {feedback}
        </div>
      )}

      {clients.length === 0 ? (
        <EmptyState
          title="Nenhum cliente pensionista cadastrado"
          description="Cadastre proprietários de animais alojados ou em treinamento no CTE/Haras."
          actionLabel="Cadastrar Cliente"
          onAction={openNew}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4">Animais Vinculados</th>
                  <th className="py-3 px-4 text-right">Pensão</th>
                  <th className="py-3 px-4 text-right">Treino</th>
                  <th className="py-3 px-4 text-right">Mensalidade</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {clients.map((c) => {
                  const linked = horses.filter((h) => h.clientId === c.id);
                  const total = c.monthlyBoardingFee + c.monthlyTrainingFee;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-xs text-slate-500">
                          {c.phone || '—'} · {c.email || '—'} · Venc. dia {c.dueDay}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {linked.length > 0 ? linked.map((h) => h.name).join(', ') : 'Nenhum animal vinculado'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(c.monthlyBoardingFee)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatCurrency(c.monthlyTrainingFee)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrency(total)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator tone={c.active ? 'ok' : 'neutral'} label={c.active ? 'Ativo' : 'Inativo'} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {c.active && total > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleCharge(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#14532D] border border-slate-200 rounded-lg hover:bg-emerald-50 cursor-pointer whitespace-nowrap"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              Gerar Cobrança
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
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
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Editar ${editing.name}` : 'Cadastrar Cliente Pensionista'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelClass}>Nome / Haras do Cliente *</label>
              <input
                type="text"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Telefone / WhatsApp</label>
              <input
                type="text"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>E-mail</label>
              <input
                type="email"
                maxLength={120}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Mensalidade Pensão (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={boardingFee}
                onChange={(e) => setBoardingFee(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Mensalidade Treinamento (R$)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={trainingFee}
                onChange={(e) => setTrainingFee(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Dia de Vencimento (1–31)</label>
              <input
                type="number"
                min="1"
                max="31"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Contrato ativo
              </label>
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
              {saving ? 'Salvando...' : 'Salvar Cliente'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
