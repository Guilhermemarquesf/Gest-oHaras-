import type {
  AllocationType,
  EntryType,
  FeedCategory,
  FeedPeriod,
  FinancialCategory,
  FinancialStatus,
  HealthRecordType,
  HorseCategory,
  HorseSex,
  HorseStatus,
  IncidentType,
  MaintenanceArea,
  MaintenancePriority,
  MaintenanceStatus,
  MovementType,
  OrgType,
  ReproductionEventType,
  TrainingRecordKind,
  UserRole,
} from '../types';

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDate(millis?: number): string {
  if (!millis) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(millis));
}

export function formatDateTime(millis?: number): string {
  if (!millis) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(millis));
}

export function toInputDate(millis?: number): string {
  const date = millis ? new Date(millis) : new Date();
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function fromInputDate(value: string): number {
  if (!value) return Date.now();
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return Date.now();
  return new Date(y, m - 1, d, 12, 0, 0).getTime();
}

export function currentMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function currentDateStr(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysUntil(targetMillis?: number): number | null {
  if (!targetMillis) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(targetMillis);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function makeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'doc';
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${cleanPrefix}_${ts}_${rand}`;
}

export function clampStr(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

export const ORG_TYPE_LABELS: Record<OrgType, string> = {
  HARAS: 'Haras',
  CTE: 'CTE (Centro de Treinamento)',
  HIPICA: 'Hípica',
  PROPRIETARIO: 'Proprietário Particular',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  VETERINARIO: 'Veterinário',
  TREINADOR: 'Treinador',
  TRATADOR: 'Tratador / Peão',
};

export const HORSE_SEX_LABELS: Record<HorseSex, string> = {
  GARANHAO: 'Garanhão',
  EGUA: 'Égua',
  CASTRADO: 'Castrado',
};

export const HORSE_CATEGORY_LABELS: Record<HorseCategory, string> = {
  POTRO: 'Potro',
  MATRIZ: 'Matriz',
  REPRODUTOR: 'Reprodutor',
  PISTA: 'Pista / Competição',
  PASSEIO: 'Passeio',
  PENSIONISTA: 'Pensionista',
};

export const HORSE_STATUS_LABELS: Record<HorseStatus, string> = {
  ATIVO: 'Ativo',
  TRATAMENTO: 'Em Tratamento',
  DESCANSO: 'Descanso',
  INATIVO: 'Inativo',
};

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  DESPESA: 'Despesa',
  RECEITA: 'Receita',
};

export const FINANCIAL_CATEGORY_LABELS: Record<FinancialCategory, string> = {
  RACAO: 'Ração & Volumoso',
  VETERINARIO: 'Veterinário & Exames',
  FERRAGEAMENTO: 'Ferrageamento',
  SUPLEMENTOS: 'Suplementos',
  PENSAO: 'Pensão & Mensalidade',
  PROVA_FRETE: 'Provas & Frete',
  MANUTENCAO: 'Manutenção',
  OUTROS: 'Outros',
};

export const FINANCIAL_STATUS_LABELS: Record<FinancialStatus, string> = {
  PAGO: 'Pago',
  PENDENTE: 'Pendente',
  ATRASADO: 'Atrasado',
};

export const ALLOCATION_TYPE_LABELS: Record<AllocationType, string> = {
  CAVALO_UNICO: 'Cavalo Único',
  GRUPO_CAVALOS: 'Grupo de Cavalos',
  CUSTO_GERAL: 'Custo Geral',
};

export const HEALTH_TYPE_LABELS: Record<HealthRecordType, string> = {
  VACINA: 'Vacina',
  VERMIFUGO: 'Vermífugo',
  EXAME_AIE: 'Exame AIE (GTA)',
  EXAME_MORMO: 'Exame Mormo (GTA)',
  FERRAGEAMENTO: 'Ferrageamento',
  CONSULTA: 'Consulta Veterinária',
  TRATAMENTO: 'Tratamento Clínico',
};

export const FEED_CATEGORY_LABELS: Record<FeedCategory, string> = {
  RACAO: 'Ração',
  FENO: 'Feno / Volumoso',
  SUPLEMENTO: 'Suplemento',
  MEDICAMENTO: 'Medicamento',
  COCHEIRA: 'Cocheira / Cama',
};

export const FEED_PERIOD_LABELS: Record<FeedPeriod, string> = {
  MANHA: 'Manhã',
  TARDE: 'Tarde',
  NOITE: 'Noite',
};

export const REPRO_EVENT_LABELS: Record<ReproductionEventType, string> = {
  CIO: 'Observação de Cio',
  INSEMINACAO: 'Inseminação / Cobertura',
  TRANSFERENCIA_EMBRIAO: 'Transferência de Embrião (TE)',
  ULTRASSOM: 'Ultrassom / Diagnóstico',
  PARTO: 'Parto',
};

export const TRAINING_KIND_LABELS: Record<TrainingRecordKind, string> = {
  TREINO: 'Treino Diário',
  COMPETICAO: 'Competição / Prova',
};

export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  MANQUEIRA: 'Manqueira / Claudicação',
  RECUSA_TRATO: 'Recusa de Trato',
  MOVIMENTACAO_BAIA: 'Movimentação de Baia',
  OBSERVACAO: 'Observação Geral',
};

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  ENTRADA: 'Entrada no Haras/CTE',
  SAIDA: 'Saída Temporária / Prova',
  BAIA_PIQUETE: 'Troca de Baia / Piquete',
  VENDA: 'Venda / Transferência',
  ATUALIZACAO_STATUS: 'Atualização de Status',
};

export const MAINTENANCE_AREA_LABELS: Record<MaintenanceArea, string> = {
  CERCA: 'Cerca',
  BEBEDOURO: 'Bebedouro',
  BAIA: 'Baia',
  PISTA: 'Pista',
  PASTO: 'Pasto / Piquete',
  EQUIPAMENTO: 'Equipamento',
  OUTROS: 'Outros',
};

export const MAINTENANCE_PRIORITY_LABELS: Record<MaintenancePriority, string> = {
  BAIXA: 'Baixa',
  MEDIA: 'Média',
  ALTA: 'Alta',
  URGENTE: 'Urgente',
};

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  ABERTO: 'Aberto',
  EM_ANDAMENTO: 'Em Andamento',
  RESOLVIDO: 'Resolvido',
};
