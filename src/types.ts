export type OrgType = 'HARAS' | 'CTE' | 'HIPICA' | 'PROPRIETARIO';
export type UserRole = 'ADMIN' | 'VETERINARIO' | 'TREINADOR' | 'TRATADOR';

export type HorseSex = 'GARANHAO' | 'EGUA' | 'CASTRADO';
export type HorseCategory = 'POTRO' | 'MATRIZ' | 'REPRODUTOR' | 'PISTA' | 'PASSEIO' | 'PENSIONISTA';
export type HorseStatus = 'ATIVO' | 'TRATAMENTO' | 'DESCANSO' | 'INATIVO';

export type EntryType = 'DESPESA' | 'RECEITA';
export type FinancialCategory =
  | 'RACAO'
  | 'VETERINARIO'
  | 'FERRAGEAMENTO'
  | 'SUPLEMENTOS'
  | 'PENSAO'
  | 'PROVA_FRETE'
  | 'MANUTENCAO'
  | 'OUTROS';
export type FinancialStatus = 'PAGO' | 'PENDENTE' | 'ATRASADO';
export type AllocationType = 'CAVALO_UNICO' | 'GRUPO_CAVALOS' | 'CUSTO_GERAL';

export type HealthRecordType =
  | 'VACINA'
  | 'VERMIFUGO'
  | 'EXAME_AIE'
  | 'EXAME_MORMO'
  | 'FERRAGEAMENTO'
  | 'CONSULTA'
  | 'TRATAMENTO';

export type FeedCategory = 'RACAO' | 'FENO' | 'SUPLEMENTO' | 'MEDICAMENTO' | 'COCHEIRA';
export type FeedPeriod = 'MANHA' | 'TARDE' | 'NOITE';

export type ReproductionEventType =
  | 'CIO'
  | 'INSEMINACAO'
  | 'TRANSFERENCIA_EMBRIAO'
  | 'ULTRASSOM'
  | 'PARTO';

export type TrainingRecordKind = 'TREINO' | 'COMPETICAO';
export type IncidentType = 'MANQUEIRA' | 'RECUSA_TRATO' | 'MOVIMENTACAO_BAIA' | 'OBSERVACAO';
export type MovementType = 'ENTRADA' | 'SAIDA' | 'BAIA_PIQUETE' | 'VENDA' | 'ATUALIZACAO_STATUS';
export type MaintenanceArea = 'CERCA' | 'BEBEDOURO' | 'BAIA' | 'PISTA' | 'PASTO' | 'EQUIPAMENTO' | 'OUTROS';
export type MaintenancePriority = 'BAIXA' | 'MEDIA' | 'ALTA' | 'URGENTE';
export type MaintenanceStatus = 'ABERTO' | 'EM_ANDAMENTO' | 'RESOLVIDO';

export interface UserProfile {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  activeOrgId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  ownerId: string;
  name: string;
  type: OrgType;
  city: string;
  memberUids: string[];
  financeViewerUids: string[];
  lastInviteCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrgInvite {
  id: string;
  orgId: string;
  orgName: string;
  ownerId: string;
  role: UserRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamMember {
  id: string;
  orgId: string;
  ownerId: string;
  memberUid: string;
  displayName: string;
  email: string;
  role: UserRole;
  memberUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Horse {
  id: string;
  orgId: string;
  organization_id: string;
  ownerId: string;
  memberUids: string[];
  name: string;
  registrationNumber: string;
  microchip: string;
  coat: string;
  sex: HorseSex;
  birthDate: string;
  breed: string;
  category: HorseCategory;
  location: string;
  status: HorseStatus;
  sireName: string;
  damName: string;
  paternalGrandsire: string;
  paternalGranddam: string;
  maternalGrandsire: string;
  maternalGranddam: string;
  clientId?: string;
  clientName?: string;
  photoUri?: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FinancialEntry {
  id: string;
  orgId: string;
  organization_id: string;
  ownerId: string;
  memberUids: string[];
  financeViewerUids: string[];
  entryType: EntryType;
  category: FinancialCategory;
  description: string;
  totalAmount: number;
  status: FinancialStatus;
  paymentMethod: string;
  allocationType: AllocationType;
  horseIds: string[];
  horseNamesSummary: string;
  clientId?: string;
  clientName?: string;
  monthKey: string;
  dateMillis: number;
  notes: string;
  reversed?: boolean;
  reversalReason?: string;
  reversedBy?: string;
  reversedAtMillis?: number;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HealthRecord {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  recordType: HealthRecordType;
  title: string;
  productOrDetail: string;
  batch: string;
  batchExpiryMillis?: number;
  invoiceRef?: string;
  supplier?: string;
  dose: string;
  professional: string;
  appliedDateMillis: number;
  nextDueDateMillis?: number;
  cost: number;
  completed: boolean;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedItem {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  name: string;
  category: FeedCategory;
  subType: string;
  unit: string;
  stockQty: number;
  minStockQty: number;
  avgUnitPrice: number;
  lastSupplier: string;
  lastInvoice: string;
  batchNumber?: string;
  expiryDateMillis?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DietPlan {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  feedItemId: string;
  feedItemName: string;
  unit: string;
  morningQty: number;
  afternoonQty: number;
  nightQty: number;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedLog {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  feedItemId: string;
  feedItemName: string;
  period: FeedPeriod;
  quantity: number;
  unit: string;
  calculatedCost: number;
  confirmedBy: string;
  logDateStr: string;
  reversed?: boolean;
  reversalReason?: string;
  reversedBy?: string;
  reversedAtMillis?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BoardingClient {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  financeViewerUids: string[];
  name: string;
  phone: string;
  email: string;
  monthlyBoardingFee: number;
  monthlyTrainingFee: number;
  dueDay: number;
  active: boolean;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReproductionRecord {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  mareId: string;
  mareName: string;
  stallionName: string;
  eventType: ReproductionEventType;
  eventDateMillis: number;
  expectedFoalingMillis?: number;
  result: string;
  veterinarian: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrainingRecord {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  recordKind: TrainingRecordKind;
  modality: string;
  intensity: string;
  durationMinutes: number;
  eventName: string;
  placement: string;
  prizeAmount: number;
  entryCost: number;
  trainerName: string;
  dateMillis: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TrainingScheduleConfig {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  trainingDays: number[];
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StableIncident {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  incidentType: IncidentType;
  description: string;
  newLocation?: string;
  reportedBy: string;
  resolved: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HorseMovement {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  movementType: MovementType;
  fromLocation: string;
  toLocation: string;
  statusLabel: string;
  responsibleName: string;
  reason: string;
  movementDateMillis: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MaintenanceTask {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  title: string;
  area: MaintenanceArea;
  priority: MaintenancePriority;
  status: MaintenanceStatus;
  description: string;
  reportedBy: string;
  assignedTo: string;
  resolvedAtMillis?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  actionType: string;
  entityLabel: string;
  summary: string;
  actorName: string;
  actorUid: string;
  reason: string;
  eventDateMillis: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BackupTriggerType = 'AGENDADO' | 'MANUAL';
export type BackupRunStatus = 'SUCESSO' | 'ERRO';

export interface BackupSchedule {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  financeViewerUids: string[];
  enabled: boolean;
  dayOfWeek: number;
  timeOfDay: string;
  includePlantel: boolean;
  includeFinanceiro: boolean;
  lastRunMillis?: number;
  nextRunMillis: number;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BackupRecord {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  financeViewerUids: string[];
  triggerType: BackupTriggerType;
  status: BackupRunStatus;
  plantelCount: number;
  financeiroCount: number;
  plantelPath: string;
  financeiroPath: string;
  plantelUrl: string;
  financeiroUrl: string;
  totalBytes: number;
  executedBy: string;
  executedAtMillis: number;
  errorMessage: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WhatsAppProcedureType = 'VACINA' | 'VERMIFUGO';
export type WhatsAppReminderStatus = 'AGENDADO' | 'ENVIADO' | 'ERRO' | 'CANCELADO';

export interface WhatsAppReminder {
  id: string;
  orgId: string;
  ownerId: string;
  memberUids: string[];
  horseId: string;
  horseName: string;
  healthRecordId?: string;
  procedureType: WhatsAppProcedureType;
  title: string;
  recipientName: string;
  recipientPhone: string;
  scheduledAtMillis: number;
  advanceDays: number;
  dueDateMillis: number;
  message: string;
  status: WhatsAppReminderStatus;
  sentAtMillis?: number;
  providerMessageId?: string;
  lastError: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppSection =
  | 'dashboard'
  | 'plantel'
  | 'saude'
  | 'estoque'
  | 'reproducao'
  | 'treinos'
  | 'ocorrencias'
  | 'financeiro'
  | 'clientes'
  | 'equipe'
  | 'backups';

export interface AppAlert {
  id: string;
  severity: 'CRITICO' | 'ATENCAO' | 'INFO';
  category: 'GTA' | 'SAUDE' | 'ESTOQUE' | 'FINANCEIRO' | 'OCORRENCIA' | 'MANUTENCAO' | 'REPRODUCAO';
  title: string;
  detail: string;
  targetSection: AppSection;
}
