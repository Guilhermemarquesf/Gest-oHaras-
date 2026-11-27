import type { User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BoardingClient,
  DietPlan,
  FeedItem,
  FeedLog,
  FeedPeriod,
  FinancialEntry,
  HealthRecord,
  Horse,
  HorseMovement,
  MaintenanceStatus,
  MaintenanceTask,
  MovementType,
  OrgInvite,
  OrgType,
  Organization,
  ReproductionRecord,
  StableIncident,
  TeamMember,
  TrainingRecord,
  TrainingScheduleConfig,
  UserRole,
  WhatsAppReminder,
  WhatsAppReminderStatus,
} from '../types';
import { clampStr, currentDateStr, currentMonthKey, makeId } from '../utils/format';

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `usuarios/${user.uid}`;
  try {
    const ref = doc(db, 'usuarios', user.uid);
    const snap = await getDoc(ref);
    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Usuário', 100);
    const email = clampStr(user.email || '', 150);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: user.uid,
        displayName,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        email,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setUserActiveOrg(userId: string, orgId: string): Promise<void> {
  const path = `usuarios/${userId}`;
  try {
    await updateDoc(doc(db, 'usuarios', userId), {
      activeOrgId: clampStr(orgId, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOrganization(
  user: User,
  input: { name: string; type: OrgType; city: string },
): Promise<string> {
  const orgId = makeId('org');
  const orgPath = `organizacoes/${orgId}`;
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Administrador', 100);
  const email = clampStr(user.email || '', 150);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizacoes', orgId), {
      ownerId: user.uid,
      name: clampStr(input.name, 100),
      type: input.type,
      city: clampStr(input.city, 80),
      memberUids: [user.uid],
      financeViewerUids: [user.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'organizacoes', orgId, 'usuarios', user.uid), {
      orgId,
      ownerId: user.uid,
      memberUid: user.uid,
      displayName,
      email,
      role: 'ADMIN',
      memberUids: [user.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'usuarios', user.uid), {
      activeOrgId: orgId,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return orgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, orgPath);
  }
}

export async function redeemInviteCode(user: User, rawCode: string): Promise<string> {
  const code = clampStr(rawCode.toUpperCase().replace(/[^A-Z0-9_-]/g, ''), 128);
  if (!code) throw new Error('Informe um código de convite válido.');

  const invitePath = `convites/${code}`;
  let inviteData: OrgInvite;
  try {
    const inviteSnap = await getDoc(doc(db, 'convites', code));
    if (!inviteSnap.exists()) {
      throw new Error('Código de convite não encontrado ou inativo.');
    }
    inviteData = { id: inviteSnap.id, ...inviteSnap.data() } as OrgInvite;
    if (!inviteData.active) {
      throw new Error('Este código de convite foi desativado pelo proprietário.');
    }
  } catch (error) {
    if (error instanceof Error && (error.message.includes('encontrado') || error.message.includes('desativado'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, invitePath);
  }

  const orgPath = `organizacoes/${inviteData.orgId}`;
  try {
    const updatePayload: Record<string, unknown> = {
      memberUids: arrayUnion(user.uid),
      lastInviteCode: code,
      updatedAt: serverTimestamp(),
    };
    if (inviteData.role === 'ADMIN') {
      updatePayload.financeViewerUids = arrayUnion(user.uid);
    }
    await updateDoc(doc(db, 'organizacoes', inviteData.orgId), updatePayload);

    const orgSnap = await getDoc(doc(db, 'organizacoes', inviteData.orgId));
    const orgData = orgSnap.data() as Organization | undefined;
    const memberUids = orgData?.memberUids || [inviteData.ownerId, user.uid];

    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Membro', 100);
    const email = clampStr(user.email || '', 150);

    await setDoc(doc(db, 'organizacoes', inviteData.orgId, 'usuarios', user.uid), {
      orgId: inviteData.orgId,
      ownerId: inviteData.ownerId,
      memberUid: user.uid,
      displayName,
      email,
      role: inviteData.role,
      memberUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setUserActiveOrg(user.uid, inviteData.orgId);
    return inviteData.orgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orgPath);
  }
}

export async function createInviteCode(
  org: Organization,
  role: UserRole,
  customCode?: string,
): Promise<string> {
  const cleanCode = clampStr(
    (customCode || `EQUI-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${new Date().getFullYear()}`)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, ''),
    64,
  );
  const path = `convites/${cleanCode}`;
  try {
    await setDoc(doc(db, 'convites', cleanCode), {
      orgId: org.id,
      orgName: clampStr(org.name, 100),
      ownerId: org.ownerId,
      role,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMemberRole(
  org: Organization,
  member: TeamMember,
  newRole: UserRole,
  actorUser?: User,
): Promise<void> {
  const path = `organizacoes/${org.id}/usuarios/${member.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizacoes', org.id, 'usuarios', member.id), {
      role: newRole,
      updatedAt: serverTimestamp(),
    });

    const currentFinance = new Set(org.financeViewerUids);
    if (newRole === 'ADMIN') {
      currentFinance.add(member.memberUid);
    } else if (member.memberUid !== org.ownerId) {
      currentFinance.delete(member.memberUid);
    }

    batch.update(doc(db, 'organizacoes', org.id), {
      financeViewerUids: Array.from(currentFinance),
      updatedAt: serverTimestamp(),
    });

    if (actorUser && member.role !== newRole) {
      const audId = makeId('aud');
      const actorName = clampStr(actorUser.displayName || actorUser.email || 'Admin', 100);
      batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        actionType: 'ALTERACAO_PERFIL_RBAC',
        entityLabel: 'Equipe & RBAC',
        summary: clampStr(`${member.displayName} (${member.email}): ${member.role} -> ${newRole}`, 240),
        actorName,
        actorUid: actorUser.uid,
        reason: 'Alteração de perfil de acesso',
        eventDateMillis: Math.trunc(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveHorse(
  org: Organization,
  data: Omit<Horse, 'id' | 'orgId' | 'organization_id' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const horseId = existingId || makeId('cav');
  const path = `organizacoes/${org.id}/cavalos/${horseId}`;
  const payload: Record<string, unknown> = {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: clampStr(data.name, 80),
    registrationNumber: clampStr(data.registrationNumber, 60),
    microchip: clampStr(data.microchip, 60),
    coat: clampStr(data.coat, 50),
    sex: data.sex,
    birthDate: clampStr(data.birthDate, 20),
    breed: clampStr(data.breed, 60),
    category: data.category,
    location: clampStr(data.location, 80),
    status: data.status,
    sireName: clampStr(data.sireName, 80),
    damName: clampStr(data.damName, 80),
    paternalGrandsire: clampStr(data.paternalGrandsire, 80),
    paternalGranddam: clampStr(data.paternalGranddam, 80),
    maternalGrandsire: clampStr(data.maternalGrandsire, 80),
    maternalGranddam: clampStr(data.maternalGranddam, 80),
    notes: clampStr(data.notes, 500),
    updatedAt: serverTimestamp(),
  };
  if (data.clientId) payload.clientId = clampStr(data.clientId, 128);
  if (data.clientName) payload.clientName = clampStr(data.clientName, 100);
  if (data.photoUri) payload.photoUri = clampStr(data.photoUri, 500);

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'cavalos', horseId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'cavalos', horseId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return horseId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function registerHorseMovement(
  org: Organization,
  user: User,
  horse: Horse,
  input: {
    movementType: MovementType;
    toLocation: string;
    newStatus: Horse['status'];
    reason: string;
  },
): Promise<void> {
  const movId = makeId('mov');
  const path = `organizacoes/${org.id}/movimentacoes_cavalos/${movId}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_cavalos', movId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      horseId: horse.id,
      horseName: clampStr(horse.name, 80),
      movementType: input.movementType,
      fromLocation: clampStr(horse.location, 80),
      toLocation: clampStr(input.toLocation, 80),
      statusLabel: clampStr(input.newStatus, 40),
      responsibleName: actorName,
      reason: clampStr(input.reason, 300),
      movementDateMillis: Math.trunc(Date.now()),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'organizacoes', org.id, 'cavalos', horse.id), {
      location: clampStr(input.toLocation, 80),
      status: input.newStatus,
      updatedAt: serverTimestamp(),
    });

    if (input.movementType === 'VENDA' || input.movementType === 'SAIDA') {
      const audId = makeId('aud');
      batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        actionType: `MOVIMENTACAO_${input.movementType}`,
        entityLabel: 'Plantel',
        summary: `${horse.name}: ${horse.location || '—'} -> ${input.toLocation || '—'} (${input.newStatus})`,
        actorName,
        actorUid: user.uid,
        reason: clampStr(input.reason, 200),
        eventDateMillis: Math.trunc(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveHealthRecord(
  org: Organization,
  user: User,
  data: Omit<HealthRecord, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  options?: { existingId?: string; createFinancialEntry?: boolean },
): Promise<string> {
  const recId = options?.existingId || makeId('sau');
  const path = `organizacoes/${org.id}/registros_saude/${recId}`;
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: data.horseId,
    horseName: clampStr(data.horseName, 80),
    recordType: data.recordType,
    title: clampStr(data.title, 120),
    productOrDetail: clampStr(data.productOrDetail, 120),
    batch: clampStr(data.batch, 60),
    dose: clampStr(data.dose, 60),
    professional: clampStr(data.professional, 80),
    appliedDateMillis: Math.trunc(data.appliedDateMillis),
    cost: Number(data.cost) || 0,
    completed: Boolean(data.completed),
    notes: clampStr(data.notes, 500),
    updatedAt: serverTimestamp(),
  };
  if (data.batchExpiryMillis && data.batchExpiryMillis > 0) {
    payload.batchExpiryMillis = Math.trunc(data.batchExpiryMillis);
  }
  if (data.invoiceRef) payload.invoiceRef = clampStr(data.invoiceRef, 60);
  if (data.supplier) payload.supplier = clampStr(data.supplier, 100);
  if (data.nextDueDateMillis && data.nextDueDateMillis > 0) {
    payload.nextDueDateMillis = Math.trunc(data.nextDueDateMillis);
  }

  try {
    const batch = writeBatch(db);
    if (options?.existingId) {
      batch.update(doc(db, 'organizacoes', org.id, 'registros_saude', recId), payload);
    } else {
      batch.set(doc(db, 'organizacoes', org.id, 'registros_saude', recId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    if (options?.createFinancialEntry && !options.existingId && (Number(data.cost) || 0) > 0) {
      const finId = makeId('fin');
      const finCategory = data.recordType === 'FERRAGEAMENTO' ? 'FERRAGEAMENTO' : 'VETERINARIO';
      const dateMillis = Math.trunc(data.appliedDateMillis);
      batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', finId), {
        orgId: org.id,
        organization_id: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        financeViewerUids: org.financeViewerUids,
        entryType: 'DESPESA',
        category: finCategory,
        description: clampStr(`${data.title} — ${data.horseName}`, 150),
        totalAmount: Number(data.cost),
        status: 'PAGO',
        paymentMethod: 'PIX',
        allocationType: 'CAVALO_UNICO',
        horseIds: [data.horseId],
        horseNamesSummary: clampStr(data.horseName, 200),
        monthKey: currentMonthKey(new Date(dateMillis)),
        dateMillis,
        notes: clampStr(data.notes || `Profissional: ${data.professional}`, 400),
        createdBy: clampStr(user.displayName || user.email || 'Equipe', 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return recId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleHealthRecordCompleted(org: Organization, record: HealthRecord): Promise<void> {
  const path = `organizacoes/${org.id}/registros_saude/${record.id}`;
  try {
    await updateDoc(doc(db, 'organizacoes', org.id, 'registros_saude', record.id), {
      completed: !record.completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHealthRecord(
  org: Organization,
  user: User,
  record: HealthRecord,
  reason: string,
): Promise<void> {
  const path = `organizacoes/${org.id}/registros_saude/${record.id}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);
  const nowMillis = Math.trunc(Date.now());

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'organizacoes', org.id, 'registros_saude', record.id));

    const audId = makeId('aud');
    batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      actionType: 'EXCLUSAO_SAUDE',
      entityLabel: 'Saúde & GTA',
      summary: clampStr(`Exclusão sanitária (${record.recordType}): ${record.horseName} — ${record.title}`, 240),
      actorName,
      actorUid: user.uid,
      reason: clampStr(reason || 'Exclusão de registro sanitário', 200),
      eventDateMillis: nowMillis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveFeedItem(
  org: Organization,
  data: Omit<FeedItem, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const itemId = existingId || makeId('ins');
  const path = `organizacoes/${org.id}/estoque_insumos/${itemId}`;
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: clampStr(data.name, 100),
    category: data.category,
    subType: clampStr(data.subType, 60),
    unit: clampStr(data.unit, 20),
    stockQty: Math.max(0, Number(data.stockQty) || 0),
    minStockQty: Math.max(0, Number(data.minStockQty) || 0),
    avgUnitPrice: Math.max(0, Number(data.avgUnitPrice) || 0),
    lastSupplier: clampStr(data.lastSupplier, 100),
    lastInvoice: clampStr(data.lastInvoice, 60),
    updatedAt: serverTimestamp(),
  };
  if (data.batchNumber) payload.batchNumber = clampStr(data.batchNumber, 60);
  if (data.expiryDateMillis && data.expiryDateMillis > 0) {
    payload.expiryDateMillis = Math.trunc(data.expiryDateMillis);
  }

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'estoque_insumos', itemId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'estoque_insumos', itemId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return itemId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function restockFeedItem(
  org: Organization,
  user: User,
  item: FeedItem,
  input: {
    addedQty: number;
    unitPrice: number;
    supplier: string;
    invoice: string;
    createExpense: boolean;
  },
): Promise<void> {
  const path = `organizacoes/${org.id}/estoque_insumos/${item.id}`;
  const newStock = Number((item.stockQty + input.addedQty).toFixed(2));
  const totalOldVal = item.stockQty * item.avgUnitPrice;
  const totalNewVal = input.addedQty * input.unitPrice;
  const weightedAvg = newStock > 0 ? Number(((totalOldVal + totalNewVal) / newStock).toFixed(2)) : input.unitPrice;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizacoes', org.id, 'estoque_insumos', item.id), {
      stockQty: newStock,
      avgUnitPrice: weightedAvg,
      lastSupplier: clampStr(input.supplier, 100),
      lastInvoice: clampStr(input.invoice, 60),
      updatedAt: serverTimestamp(),
    });

    if (input.createExpense && totalNewVal > 0) {
      const finId = makeId('fin');
      const dateMillis = Math.trunc(Date.now());
      const category =
        item.category === 'SUPLEMENTO'
          ? 'SUPLEMENTOS'
          : item.category === 'MEDICAMENTO'
            ? 'VETERINARIO'
            : 'RACAO';

      batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', finId), {
        orgId: org.id,
        organization_id: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        financeViewerUids: org.financeViewerUids,
        entryType: 'DESPESA',
        category,
        description: clampStr(`Compra ${input.addedQty} ${item.unit} de ${item.name}`, 150),
        totalAmount: Number(totalNewVal.toFixed(2)),
        status: 'PAGO',
        paymentMethod: 'PIX',
        allocationType: 'CUSTO_GERAL',
        horseIds: [],
        horseNamesSummary: 'Estoque Geral',
        monthKey: currentMonthKey(new Date(dateMillis)),
        dateMillis,
        notes: clampStr(`Fornecedor: ${input.supplier || '—'} · NF: ${input.invoice || '—'}`, 400),
        createdBy: clampStr(user.displayName || user.email || 'Equipe', 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveDietPlan(
  org: Organization,
  data: Omit<DietPlan, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const dietId = existingId || makeId('die');
  const path = `organizacoes/${org.id}/dietas/${dietId}`;
  const payload = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: data.horseId,
    horseName: clampStr(data.horseName, 80),
    feedItemId: data.feedItemId,
    feedItemName: clampStr(data.feedItemName, 100),
    unit: clampStr(data.unit, 20),
    morningQty: Math.max(0, Number(data.morningQty) || 0),
    afternoonQty: Math.max(0, Number(data.afternoonQty) || 0),
    nightQty: Math.max(0, Number(data.nightQty) || 0),
    active: Boolean(data.active),
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'dietas', dietId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'dietas', dietId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return dietId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function confirmFeeding(
  org: Organization,
  user: User,
  input: {
    horse: Horse;
    feedItem: FeedItem;
    period: FeedPeriod;
    quantity: number;
    logDateStr?: string;
  },
): Promise<void> {
  if (input.quantity <= 0) throw new Error('Quantidade de trato deve ser maior que zero.');
  if (input.feedItem.stockQty < input.quantity) {
    throw new Error(`Estoque insuficiente de ${input.feedItem.name} (disponível: ${input.feedItem.stockQty} ${input.feedItem.unit}).`);
  }

  const logId = makeId('trato');
  const path = `organizacoes/${org.id}/registros_trato/${logId}`;
  const calculatedCost = Number((input.quantity * input.feedItem.avgUnitPrice).toFixed(2));
  const nextStock = Math.max(0, Number((input.feedItem.stockQty - input.quantity).toFixed(2)));
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizacoes', org.id, 'registros_trato', logId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      horseId: input.horse.id,
      horseName: clampStr(input.horse.name, 80),
      feedItemId: input.feedItem.id,
      feedItemName: clampStr(input.feedItem.name, 100),
      period: input.period,
      quantity: Number(input.quantity),
      unit: clampStr(input.feedItem.unit, 20),
      calculatedCost,
      confirmedBy: actorName,
      logDateStr: clampStr(input.logDateStr || currentDateStr(), 20),
      reversed: false,
      reversalReason: '',
      reversedBy: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'organizacoes', org.id, 'estoque_insumos', input.feedItem.id), {
      stockQty: nextStock,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function reverseFeedLog(
  org: Organization,
  user: User,
  log: FeedLog,
  feedItem: FeedItem | undefined,
  reason: string,
): Promise<void> {
  const path = `organizacoes/${org.id}/registros_trato/${log.id}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);
  const nowMillis = Math.trunc(Date.now());

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizacoes', org.id, 'registros_trato', log.id), {
      reversed: true,
      reversalReason: clampStr(reason, 200),
      reversedBy: actorName,
      reversedAtMillis: nowMillis,
      updatedAt: serverTimestamp(),
    });

    if (feedItem) {
      batch.update(doc(db, 'organizacoes', org.id, 'estoque_insumos', feedItem.id), {
        stockQty: Number((feedItem.stockQty + log.quantity).toFixed(2)),
        updatedAt: serverTimestamp(),
      });
    }

    const audId = makeId('aud');
    batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      actionType: 'ESTORNO_TRATO',
      entityLabel: 'Estoque & Trato',
      summary: clampStr(`Estorno trato ${log.horseName}: ${log.quantity} ${log.unit} de ${log.feedItemName}`, 240),
      actorName,
      actorUid: user.uid,
      reason: clampStr(reason, 200),
      eventDateMillis: nowMillis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveFinancialEntry(
  org: Organization,
  user: User,
  data: Omit<
    FinancialEntry,
    'id' | 'orgId' | 'organization_id' | 'ownerId' | 'memberUids' | 'financeViewerUids' | 'createdAt' | 'updatedAt'
  >,
  existingId?: string,
): Promise<string> {
  const finId = existingId || makeId('fin');
  const path = `organizacoes/${org.id}/movimentacoes_financeiras/${finId}`;
  const payload: Record<string, unknown> = {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    entryType: data.entryType,
    category: data.category,
    description: clampStr(data.description, 150),
    totalAmount: Math.max(0, Number(data.totalAmount) || 0),
    status: data.status,
    paymentMethod: clampStr(data.paymentMethod, 50),
    allocationType: data.allocationType,
    horseIds: data.horseIds.slice(0, 100),
    horseNamesSummary: clampStr(data.horseNamesSummary, 200),
    monthKey: clampStr(data.monthKey, 10),
    dateMillis: Math.trunc(data.dateMillis),
    notes: clampStr(data.notes, 400),
    updatedAt: serverTimestamp(),
  };
  if (data.clientId) payload.clientId = clampStr(data.clientId, 128);
  if (data.clientName) payload.clientName = clampStr(data.clientName, 100);

  try {
    if (existingId) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', finId), payload);
      const audId = makeId('aud');
      const actorName = clampStr(user.displayName || user.email || 'Admin', 100);
      batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        actionType: 'ALTERACAO_SALDO_FINANCEIRO',
        entityLabel: 'Financeiro',
        summary: clampStr(
          `Edição ${data.entryType}: ${data.description} — R$ ${(Number(data.totalAmount) || 0).toFixed(2)} (${data.status})`,
          240,
        ),
        actorName,
        actorUid: user.uid,
        reason: 'Alteração de lançamento financeiro',
        eventDateMillis: Math.trunc(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', finId), {
        ...payload,
        createdBy: clampStr(user.displayName || user.email || 'Admin', 100),
        createdAt: serverTimestamp(),
      });
    }
    return finId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function markFinancialPaid(
  org: Organization,
  entry: FinancialEntry,
  user?: User,
): Promise<void> {
  const path = `organizacoes/${org.id}/movimentacoes_financeiras/${entry.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', entry.id), {
      status: 'PAGO',
      updatedAt: serverTimestamp(),
    });

    if (user && entry.status !== 'PAGO') {
      const audId = makeId('aud');
      const actorName = clampStr(user.displayName || user.email || 'Admin', 100);
      batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        actionType: 'ALTERACAO_SALDO_FINANCEIRO',
        entityLabel: 'Financeiro',
        summary: clampStr(
          `Liquidação ${entry.entryType}: ${entry.description} — R$ ${entry.totalAmount.toFixed(2)} (${entry.status} -> PAGO)`,
          240,
        ),
        actorName,
        actorUid: user.uid,
        reason: 'Baixa / alteração de status financeiro',
        eventDateMillis: Math.trunc(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reverseFinancialEntry(
  org: Organization,
  user: User,
  entry: FinancialEntry,
  reason: string,
): Promise<void> {
  const path = `organizacoes/${org.id}/movimentacoes_financeiras/${entry.id}`;
  const actorName = clampStr(user.displayName || user.email || 'Admin', 100);
  const nowMillis = Math.trunc(Date.now());

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', entry.id), {
      reversed: true,
      reversalReason: clampStr(reason, 200),
      reversedBy: actorName,
      reversedAtMillis: nowMillis,
      updatedAt: serverTimestamp(),
    });

    const audId = makeId('aud');
    batch.set(doc(db, 'organizacoes', org.id, 'auditoria', audId), {
      orgId: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      actionType: 'ESTORNO_FINANCEIRO',
      entityLabel: 'Financeiro',
      summary: clampStr(`Estorno: ${entry.description} (R$ ${entry.totalAmount.toFixed(2)})`, 240),
      actorName,
      actorUid: user.uid,
      reason: clampStr(reason, 200),
      eventDateMillis: nowMillis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveBoardingClient(
  org: Organization,
  data: Omit<BoardingClient, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'financeViewerUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const cliId = existingId || makeId('cli');
  const path = `organizacoes/${org.id}/clientes_pensao/${cliId}`;
  const payload = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    name: clampStr(data.name, 100),
    phone: clampStr(data.phone, 30),
    email: clampStr(data.email, 120),
    monthlyBoardingFee: Math.max(0, Number(data.monthlyBoardingFee) || 0),
    monthlyTrainingFee: Math.max(0, Number(data.monthlyTrainingFee) || 0),
    dueDay: Math.min(31, Math.max(1, Math.trunc(data.dueDay || 10))),
    active: Boolean(data.active),
    notes: clampStr(data.notes, 400),
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'clientes_pensao', cliId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'clientes_pensao', cliId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return cliId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function generateMonthlyBoardingCharge(
  org: Organization,
  user: User,
  client: BoardingClient,
  linkedHorses: Horse[],
  monthKey: string,
): Promise<void> {
  const total = Number((client.monthlyBoardingFee + client.monthlyTrainingFee).toFixed(2));
  const finId = makeId('fin');
  const path = `organizacoes/${org.id}/movimentacoes_financeiras/${finId}`;
  const horseIds = linkedHorses.map((h) => h.id);
  const horseSummary =
    linkedHorses.length > 0 ? linkedHorses.map((h) => h.name).join(', ') : `Cliente ${client.name}`;

  try {
    await setDoc(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', finId), {
      orgId: org.id,
      organization_id: org.id,
      ownerId: org.ownerId,
      memberUids: org.memberUids,
      financeViewerUids: org.financeViewerUids,
      entryType: 'RECEITA',
      category: 'PENSAO',
      description: clampStr(`Pensão/Treino ${monthKey} — ${client.name}`, 150),
      totalAmount: total,
      status: 'PENDENTE',
      paymentMethod: 'BOLETO / PIX',
      allocationType: horseIds.length === 1 ? 'CAVALO_UNICO' : horseIds.length > 1 ? 'GRUPO_CAVALOS' : 'CUSTO_GERAL',
      horseIds,
      horseNamesSummary: clampStr(horseSummary, 200),
      clientId: client.id,
      clientName: clampStr(client.name, 100),
      monthKey,
      dateMillis: Math.trunc(Date.now()),
      notes: clampStr(`Vencimento dia ${client.dueDay}. Pensão: R$ ${client.monthlyBoardingFee.toFixed(2)} + Treino: R$ ${client.monthlyTrainingFee.toFixed(2)}`, 400),
      createdBy: clampStr(user.displayName || user.email || 'Admin', 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveReproductionRecord(
  org: Organization,
  data: Omit<ReproductionRecord, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const recId = existingId || makeId('rep');
  const path = `organizacoes/${org.id}/reproducao/${recId}`;
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    mareId: data.mareId,
    mareName: clampStr(data.mareName, 80),
    stallionName: clampStr(data.stallionName, 80),
    eventType: data.eventType,
    eventDateMillis: Math.trunc(data.eventDateMillis),
    result: clampStr(data.result, 80),
    veterinarian: clampStr(data.veterinarian, 80),
    notes: clampStr(data.notes, 400),
    updatedAt: serverTimestamp(),
  };
  if (data.expectedFoalingMillis && data.expectedFoalingMillis > 0) {
    payload.expectedFoalingMillis = Math.trunc(data.expectedFoalingMillis);
  }

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'reproducao', recId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'reproducao', recId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return recId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveTrainingRecord(
  org: Organization,
  data: Omit<TrainingRecord, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const recId = existingId || makeId('trn');
  const path = `organizacoes/${org.id}/treinos/${recId}`;
  const payload = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: data.horseId,
    horseName: clampStr(data.horseName, 80),
    recordKind: data.recordKind,
    modality: clampStr(data.modality, 60),
    intensity: clampStr(data.intensity, 30),
    durationMinutes: Math.max(0, Math.trunc(data.durationMinutes || 0)),
    eventName: clampStr(data.eventName, 120),
    placement: clampStr(data.placement, 60),
    prizeAmount: Math.max(0, Number(data.prizeAmount) || 0),
    entryCost: Math.max(0, Number(data.entryCost) || 0),
    trainerName: clampStr(data.trainerName, 80),
    dateMillis: Math.trunc(data.dateMillis),
    notes: clampStr(data.notes, 400),
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'treinos', recId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'treinos', recId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return recId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export interface OfflineIncidentItem {
  localId: string;
  horse: Horse;
  incidentType: StableIncident['incidentType'];
  description: string;
  newLocation?: string;
  createdAtMillis: number;
}

export function getOfflineIncidents(orgId: string): OfflineIncidentItem[] {
  try {
    const raw = localStorage.getItem(`equigestao_offline_incidents_${orgId}`);
    if (!raw) return [];
    return JSON.parse(raw) as OfflineIncidentItem[];
  } catch {
    return [];
  }
}

export function saveOfflineIncidentItem(orgId: string, item: Omit<OfflineIncidentItem, 'localId' | 'createdAtMillis'>): string {
  const list = getOfflineIncidents(orgId);
  const localId = makeId('off_oco');
  list.push({
    ...item,
    localId,
    createdAtMillis: Date.now(),
  });
  try {
    localStorage.setItem(`equigestao_offline_incidents_${orgId}`, JSON.stringify(list));
  } catch (err) {
    console.warn('[Offline] Failed to save incident to localStorage:', err);
  }
  return localId;
}

export function removeOfflineIncidentItem(orgId: string, localId: string): void {
  const list = getOfflineIncidents(orgId).filter((i) => i.localId !== localId);
  try {
    localStorage.setItem(`equigestao_offline_incidents_${orgId}`, JSON.stringify(list));
  } catch (err) {
    console.warn('[Offline] Failed to update localStorage:', err);
  }
}

export async function saveIncident(
  org: Organization,
  user: User,
  data: {
    horse: Horse;
    incidentType: StableIncident['incidentType'];
    description: string;
    newLocation?: string;
  },
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return saveOfflineIncidentItem(org.id, data);
  }

  const incId = makeId('oco');
  const path = `organizacoes/${org.id}/ocorrencias/${incId}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: data.horse.id,
    horseName: clampStr(data.horse.name, 80),
    incidentType: data.incidentType,
    description: clampStr(data.description, 300),
    reportedBy: actorName,
    resolved: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (data.newLocation) {
    payload.newLocation = clampStr(data.newLocation, 80);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizacoes', org.id, 'ocorrencias', incId), payload);

    if (data.incidentType === 'MOVIMENTACAO_BAIA' && data.newLocation) {
      batch.update(doc(db, 'organizacoes', org.id, 'cavalos', data.horse.id), {
        location: clampStr(data.newLocation, 80),
        updatedAt: serverTimestamp(),
      });
      const movId = makeId('mov');
      batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_cavalos', movId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        horseId: data.horse.id,
        horseName: clampStr(data.horse.name, 80),
        movementType: 'BAIA_PIQUETE',
        fromLocation: clampStr(data.horse.location, 80),
        toLocation: clampStr(data.newLocation, 80),
        statusLabel: data.horse.status,
        responsibleName: actorName,
        reason: clampStr(data.description, 300),
        movementDateMillis: Math.trunc(Date.now()),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return incId;
  } catch (error) {
    const errStr = error instanceof Error ? error.message : String(error);
    if (errStr.includes('offline') || errStr.includes('network') || errStr.includes('unavailable') || !navigator.onLine) {
      return saveOfflineIncidentItem(org.id, data);
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleIncidentResolved(org: Organization, inc: StableIncident): Promise<void> {
  const path = `organizacoes/${org.id}/ocorrencias/${inc.id}`;
  try {
    await updateDoc(doc(db, 'organizacoes', org.id, 'ocorrencias', inc.id), {
      resolved: !inc.resolved,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveMaintenanceTask(
  org: Organization,
  user: User,
  data: Omit<MaintenanceTask, 'id' | 'orgId' | 'ownerId' | 'memberUids' | 'reportedBy' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
): Promise<string> {
  const taskId = existingId || makeId('mnt');
  const path = `organizacoes/${org.id}/manutencao/${taskId}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    title: clampStr(data.title, 120),
    area: data.area,
    priority: data.priority,
    status: data.status,
    description: clampStr(data.description, 400),
    assignedTo: clampStr(data.assignedTo, 100),
    updatedAt: serverTimestamp(),
  };
  if (data.status === 'RESOLVIDO') {
    payload.resolvedAtMillis = Math.trunc(data.resolvedAtMillis || Date.now());
  }

  try {
    if (existingId) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'manutencao', taskId), payload);
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'manutencao', taskId), {
        ...payload,
        reportedBy: actorName,
        createdAt: serverTimestamp(),
      });
    }
    return taskId;
  } catch (error) {
    handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateMaintenanceStatus(
  org: Organization,
  task: MaintenanceTask,
  nextStatus: MaintenanceStatus,
): Promise<void> {
  const path = `organizacoes/${org.id}/manutencao/${task.id}`;
  const payload: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  };
  if (nextStatus === 'RESOLVIDO') {
    payload.resolvedAtMillis = Math.trunc(Date.now());
  }
  try {
    await updateDoc(doc(db, 'organizacoes', org.id, 'manutencao', task.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function seedDemoData(org: Organization, user: User): Promise<void> {
  const batch = writeBatch(db);
  const now = Date.now();
  const day = 86_400_000;
  const actorName = clampStr(user.displayName || user.email || 'Administrador', 100);
  const monthKey = currentMonthKey();

  const cli1Id = makeId('cli');
  const cli2Id = makeId('cli');

  batch.set(doc(db, 'organizacoes', org.id, 'clientes_pensao', cli1Id), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    name: 'Fazenda Santa Clara',
    phone: '(31) 99842-1120',
    email: 'contato@santaclara.com.br',
    monthlyBoardingFee: 2400,
    monthlyTrainingFee: 1200,
    dueDay: 10,
    active: true,
    notes: '2 animais em baia coberta e treino de marcha.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'clientes_pensao', cli2Id), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    name: 'Haras Ouro Fino',
    phone: '(19) 99104-5588',
    email: 'haras@ourofino.agr.br',
    monthlyBoardingFee: 1950,
    monthlyTrainingFee: 1500,
    dueDay: 15,
    active: true,
    notes: 'Preparação para prova nacional de três tambores.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const h1 = makeId('cav');
  const h2 = makeId('cav');
  const h3 = makeId('cav');
  const h4 = makeId('cav');

  batch.set(doc(db, 'organizacoes', org.id, 'cavalos', h1), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Imperador da Serra',
    registrationNumber: 'ABCCMM-142580',
    microchip: '985112004829104',
    coat: 'Castanha',
    sex: 'GARANHAO',
    birthDate: '2020-09-14',
    breed: 'Mangalarga Marchador',
    category: 'REPRODUTOR',
    location: 'Baia 01',
    status: 'ATIVO',
    sireName: 'Favacho Estanho',
    damName: 'Serra Dourada',
    paternalGrandsire: 'Favacho Único',
    paternalGranddam: 'Favacho Flor',
    maternalGrandsire: 'Herdade Capricho',
    maternalGranddam: 'Serra Branca',
    notes: 'Reprodutor chefe do plantel. Coberturas programadas terça e quinta.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'cavalos', h2), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Estrela do Campo',
    registrationNumber: 'ABCCMM-188412',
    microchip: '985112009912340',
    coat: 'Alazã',
    sex: 'EGUA',
    birthDate: '2019-11-02',
    breed: 'Mangalarga Marchador',
    category: 'MATRIZ',
    location: 'Piquete Maternidade 02',
    status: 'ATIVO',
    sireName: 'Traituba Aviso',
    damName: 'Lua Nova do Campo',
    paternalGrandsire: 'Traituba Zorro',
    paternalGranddam: 'Traituba Flor',
    maternalGrandsire: 'Ouro Fino',
    maternalGranddam: 'Brisa do Campo',
    notes: 'Matriz doadora de embriões.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'cavalos', h3), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Trovão Quarter',
    registrationNumber: 'ABQM-P312094',
    microchip: '985112007741220',
    coat: 'Tordilha',
    sex: 'CASTRADO',
    birthDate: '2021-04-19',
    breed: 'Quarto de Milha',
    category: 'PENSIONISTA',
    location: 'Baia 04',
    status: 'ATIVO',
    sireName: 'Apollo VM',
    damName: 'Lady Roxa',
    paternalGrandsire: 'Jet Toro',
    paternalGranddam: 'For Tears',
    maternalGrandsire: 'Shady Leo',
    maternalGranddam: 'Roxa Star',
    clientId: cli2Id,
    clientName: 'Haras Ouro Fino',
    notes: 'Animal em treinamento intensivo de Três Tambores.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'cavalos', h4), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Baronesa Clara',
    registrationNumber: 'ABCCMM-201955',
    microchip: '985112003344551',
    coat: 'Pampa de Preto',
    sex: 'EGUA',
    birthDate: '2022-01-25',
    breed: 'Mangalarga Marchador',
    category: 'PENSIONISTA',
    location: 'Baia 07',
    status: 'TRATAMENTO',
    sireName: 'Elvis da Serra',
    damName: 'Clara Bela',
    paternalGrandsire: 'Favacho Estanho',
    paternalGranddam: 'Serra Dourada',
    maternalGrandsire: 'Tigre Real',
    maternalGranddam: 'Bela Vista',
    clientId: cli1Id,
    clientName: 'Fazenda Santa Clara',
    notes: 'Em recuperação de lesão leve no boleto anterior direito.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Estoque de insumos (inclui item abaixo do mínimo para acionar alerta)
  const f1 = makeId('ins');
  const f2 = makeId('ins');
  const f3 = makeId('ins');

  batch.set(doc(db, 'organizacoes', org.id, 'estoque_insumos', f1), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Ração Performance 14% PB',
    category: 'RACAO',
    subType: 'Concentrado Peletizado',
    unit: 'kg',
    stockQty: 680,
    minStockQty: 250,
    avgUnitPrice: 3.65,
    lastSupplier: 'NutriEqui Minas',
    lastInvoice: 'NF-4512',
    batchNumber: 'LT-2611',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'estoque_insumos', f2), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Feno Coast-Cross Fardo',
    category: 'FENO',
    subType: 'Volumoso Seco',
    unit: 'fardo',
    stockQty: 18,
    minStockQty: 30,
    avgUnitPrice: 28.5,
    lastSupplier: 'Fazenda Boa Vista',
    lastInvoice: 'NF-1098',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'estoque_insumos', f3), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    name: 'Suplemento Eletrolítico Pro',
    category: 'SUPLEMENTO',
    subType: 'Hidratação & Recuperação',
    unit: 'g',
    stockQty: 4500,
    minStockQty: 2000,
    avgUnitPrice: 0.12,
    lastSupplier: 'VetPrime Distribuidora',
    lastInvoice: 'NF-8821',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Dietas
  batch.set(doc(db, 'organizacoes', org.id, 'dietas', makeId('die')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h1,
    horseName: 'Imperador da Serra',
    feedItemId: f1,
    feedItemName: 'Ração Performance 14% PB',
    unit: 'kg',
    morningQty: 2.5,
    afternoonQty: 2.0,
    nightQty: 2.5,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'dietas', makeId('die')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h3,
    horseName: 'Trovão Quarter',
    feedItemId: f1,
    feedItemName: 'Ração Performance 14% PB',
    unit: 'kg',
    morningQty: 3.0,
    afternoonQty: 2.0,
    nightQty: 3.0,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Registros de Saúde e GTA (AIE/Mormo com um exame próximo ao vencimento e outro vencido)
  batch.set(doc(db, 'organizacoes', org.id, 'registros_saude', makeId('sau')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h1,
    horseName: 'Imperador da Serra',
    recordType: 'EXAME_AIE',
    title: 'Exame AIE (Anemia Infecciosa Equina)',
    productOrDetail: 'Laudo Negativo MAPA',
    batch: 'LAB-2026-81',
    dose: 'Sorologia',
    professional: 'Dr. Marcos Andrade (CRMV-MG 11420)',
    appliedDateMillis: Math.trunc(now - 50 * day),
    nextDueDateMillis: Math.trunc(now + 10 * day),
    cost: 180,
    completed: true,
    notes: 'Vence em 10 dias — agendar recoleta para GTA.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'registros_saude', makeId('sau')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h3,
    horseName: 'Trovão Quarter',
    recordType: 'EXAME_MORMO',
    title: 'Exame Mormo (Fixação de Complemento)',
    productOrDetail: 'Laudo Oficial IMA/MAPA',
    batch: 'LAB-2026-14',
    dose: 'Sorologia',
    professional: 'Dr. Marcos Andrade (CRMV-MG 11420)',
    appliedDateMillis: Math.trunc(now - 68 * day),
    nextDueDateMillis: Math.trunc(now - 8 * day),
    cost: 210,
    completed: true,
    notes: 'Exame vencido para emissão de GTA de prova!',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'registros_saude', makeId('sau')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h2,
    horseName: 'Estrela do Campo',
    recordType: 'VACINA',
    title: 'Vacina Influenza + Encefalomielite + Tétano',
    productOrDetail: 'Lexington-8 (Dose Anual)',
    batch: 'LX-9940A',
    dose: '2 ml IM',
    professional: 'Dra. Camila Lopes',
    appliedDateMillis: Math.trunc(now - 20 * day),
    nextDueDateMillis: Math.trunc(now + 160 * day),
    cost: 145,
    completed: true,
    notes: 'Sem reações adversas.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Reprodução
  batch.set(doc(db, 'organizacoes', org.id, 'reproducao', makeId('rep')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    mareId: h2,
    mareName: 'Estrela do Campo',
    stallionName: 'Imperador da Serra',
    eventType: 'ULTRASSOM',
    eventDateMillis: Math.trunc(now - 15 * day),
    expectedFoalingMillis: Math.trunc(now + 295 * day),
    result: 'Prenhe Confirmada (45 dias)',
    veterinarian: 'Dr. Marcos Andrade',
    notes: 'Vesícula embrionária bem posicionada.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Treinos & Provas
  batch.set(doc(db, 'organizacoes', org.id, 'treinos', makeId('trn')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h3,
    horseName: 'Trovão Quarter',
    recordKind: 'COMPETICAO',
    modality: 'Três Tambores',
    intensity: 'Alta',
    durationMinutes: 45,
    eventName: 'Copa Regional do Cavalo Atleta',
    placement: '2º Lugar Aberta',
    prizeAmount: 3500,
    entryCost: 650,
    trainerName: 'Rafael Costa',
    dateMillis: Math.trunc(now - 12 * day),
    notes: 'Tempo final 17.412s na pista oficial.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Ocorrências e Manutenção
  batch.set(doc(db, 'organizacoes', org.id, 'ocorrencias', makeId('oco')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: h4,
    horseName: 'Baronesa Clara',
    incidentType: 'MANQUEIRA',
    description: 'Leve sensibilidade ao trote no membro anterior direito após soltura.',
    reportedBy: actorName,
    resolved: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'manutencao', makeId('mnt')), {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    title: 'Troca de boia do bebedouro — Piquete 02',
    area: 'BEBEDOURO',
    priority: 'URGENTE',
    status: 'ABERTO',
    description: 'Vazamento contínuo na válvula de nível.',
    reportedBy: actorName,
    assignedTo: 'Equipe Manutenção',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Financeiro
  batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', makeId('fin')), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    entryType: 'DESPESA',
    category: 'RACAO',
    description: 'Compra 20 sacos Ração Performance 14%',
    totalAmount: 2920,
    status: 'PAGO',
    paymentMethod: 'PIX',
    allocationType: 'GRUPO_CAVALOS',
    horseIds: [h1, h2, h3, h4],
    horseNamesSummary: 'Imperador da Serra, Estrela do Campo, Trovão Quarter, Baronesa Clara',
    monthKey,
    dateMillis: Math.trunc(now - 5 * day),
    notes: 'NF-4512 NutriEqui Minas.',
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', makeId('fin')), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    entryType: 'RECEITA',
    category: 'PENSAO',
    description: `Mensalidade Pensão & Treino — Haras Ouro Fino`,
    totalAmount: 3450,
    status: 'PAGO',
    paymentMethod: 'TED',
    allocationType: 'CAVALO_UNICO',
    horseIds: [h3],
    horseNamesSummary: 'Trovão Quarter',
    clientId: cli2Id,
    clientName: 'Haras Ouro Fino',
    monthKey,
    dateMillis: Math.trunc(now - 3 * day),
    notes: 'Recebimento pontual.',
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizacoes', org.id, 'movimentacoes_financeiras', makeId('fin')), {
    orgId: org.id,
    organization_id: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    financeViewerUids: org.financeViewerUids,
    entryType: 'RECEITA',
    category: 'PENSAO',
    description: `Mensalidade Pensão — Fazenda Santa Clara`,
    totalAmount: 3600,
    status: 'ATRASADO',
    paymentMethod: 'BOLETO',
    allocationType: 'CAVALO_UNICO',
    horseIds: [h4],
    horseNamesSummary: 'Baronesa Clara',
    clientId: cli1Id,
    clientName: 'Fazenda Santa Clara',
    monthKey,
    dateMillis: Math.trunc(now - 7 * day),
    notes: 'Aguardando compensação do boleto.',
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizacoes/${org.id}/seed`);
  }
}

export async function saveWhatsAppReminder(
  org: Organization,
  user: User,
  data: Omit<
    WhatsAppReminder,
    'id' | 'orgId' | 'ownerId' | 'memberUids' | 'status' | 'lastError' | 'createdBy' | 'createdAt' | 'updatedAt'
  >,
): Promise<string> {
  const remId = makeId('wpp');
  const path = `organizacoes/${org.id}/lembretes_whatsapp/${remId}`;
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);
  const payload: Record<string, unknown> = {
    orgId: org.id,
    ownerId: org.ownerId,
    memberUids: org.memberUids,
    horseId: clampStr(data.horseId, 128),
    horseName: clampStr(data.horseName, 80),
    procedureType: data.procedureType,
    title: clampStr(data.title, 120),
    recipientName: clampStr(data.recipientName, 100),
    recipientPhone: clampStr(data.recipientPhone, 25),
    scheduledAtMillis: Math.max(0, Math.trunc(data.scheduledAtMillis)),
    advanceDays: Math.min(90, Math.max(0, Math.trunc(data.advanceDays))),
    dueDateMillis: Math.max(0, Math.trunc(data.dueDateMillis)),
    message: clampStr(data.message, 1000),
    status: 'AGENDADO',
    lastError: '',
    createdBy: actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (data.healthRecordId) {
    payload.healthRecordId = clampStr(data.healthRecordId, 128);
  }

  try {
    await setDoc(doc(db, 'organizacoes', org.id, 'lembretes_whatsapp', remId), payload);
    return remId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWhatsAppReminderStatus(
  org: Organization,
  reminderId: string,
  input: {
    status: WhatsAppReminderStatus;
    sentAtMillis?: number;
    providerMessageId?: string;
    lastError?: string;
  },
): Promise<void> {
  const path = `organizacoes/${org.id}/lembretes_whatsapp/${reminderId}`;
  const payload: Record<string, unknown> = {
    status: input.status,
    lastError: clampStr(input.lastError || '', 300),
    updatedAt: serverTimestamp(),
  };
  if (input.sentAtMillis && input.sentAtMillis > 0) {
    payload.sentAtMillis = Math.trunc(input.sentAtMillis);
  }
  if (input.providerMessageId) {
    payload.providerMessageId = clampStr(input.providerMessageId, 128);
  }

  try {
    await updateDoc(doc(db, 'organizacoes', org.id, 'lembretes_whatsapp', reminderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelWhatsAppReminder(org: Organization, reminderId: string): Promise<void> {
  await updateWhatsAppReminderStatus(org, reminderId, {
    status: 'CANCELADO',
    lastError: '',
  });
}

export async function saveTrainingScheduleConfig(
  org: Organization,
  user: User,
  trainingDays: number[],
  existingConfig?: TrainingScheduleConfig | null,
): Promise<void> {
  const docId = existingConfig?.id || 'padrao';
  const path = `organizacoes/${org.id}/configuracoes_treino/${docId}`;
  const cleanDays = Array.from(
    new Set(trainingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
  ).sort((a, b) => a - b);
  const actorName = clampStr(user.displayName || user.email || 'Equipe', 100);

  try {
    if (existingConfig) {
      await updateDoc(doc(db, 'organizacoes', org.id, 'configuracoes_treino', docId), {
        trainingDays: cleanDays,
        memberUids: org.memberUids,
        updatedBy: actorName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'organizacoes', org.id, 'configuracoes_treino', docId), {
        orgId: org.id,
        ownerId: org.ownerId,
        memberUids: org.memberUids,
        trainingDays: cleanDays,
        updatedBy: actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existingConfig ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}
