const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { test, before, after, beforeEach } = require("node:test");
const fs = require("node:fs");

let testEnv;
const PROJECT_ID = process.env.GCP_PROJECT || "demo-no-project";
const OWNER_UID = "owner_haras_1";
const TRATADOR_UID = "tratador_peao_2";
const OUTSIDER_UID = "outsider_user_3";
const ORG_ID = "org_haras_vale_verde";

const [emulatorHost, emulatorPortStr] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
const emulatorPort = parseInt(emulatorPortStr, 10);

before(async () => {
  const rules = fs.readFileSync("./firestore.rules", "utf8");
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: emulatorHost,
      port: emulatorPort,
    },
  });
});

after(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  if (testEnv) {
    await testEnv.clearFirestore();
  }
});

async function seedOrgWithMember() {
  const past = new Date(Date.now() - 10000);
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection("organizacoes").doc(ORG_ID).set({
      ownerId: OWNER_UID,
      name: "Haras Vale Verde",
      type: "HARAS",
      city: "Curvelo - MG",
      memberUids: [OWNER_UID, TRATADOR_UID],
      financeViewerUids: [OWNER_UID],
      createdAt: past,
      updatedAt: past,
    });
  });
}

test("Unauthenticated user cannot read or write organizacoes, usuarios, or cavalos", async () => {
  await seedOrgWithMember();
  const unauth = testEnv.unauthenticatedContext().firestore();
  await assertFails(unauth.collection("organizacoes").where("memberUids", "array-contains", OWNER_UID).get());
  await assertFails(unauth.collection("usuarios").doc(OWNER_UID).get());
  await assertFails(
    unauth.collection("organizacoes").doc(ORG_ID).collection("cavalos").doc("c1").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID],
      name: "Relâmpago",
    })
  );
});

test("User profile isolation in top-level usuarios collection", async () => {
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const outsiderDb = testEnv.authenticatedContext(OUTSIDER_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  await assertSucceeds(
    ownerDb.collection("usuarios").doc(OWNER_UID).set({
      userId: OWNER_UID,
      displayName: "Guilherme",
      email: "guilherme@haras.com.br",
      activeOrgId: ORG_ID,
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertFails(outsiderDb.collection("usuarios").doc(OWNER_UID).get());
  await assertFails(
    outsiderDb.collection("usuarios").doc(OWNER_UID).update({
      displayName: "Hacked",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Owner creates organizacao, usuario membro, cavalo; outsider is blocked", async () => {
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const outsiderDb = testEnv.authenticatedContext(OUTSIDER_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).set({
      ownerId: OWNER_UID,
      name: "Haras Vale Verde",
      type: "HARAS",
      city: "Curvelo - MG",
      memberUids: [OWNER_UID, TRATADOR_UID],
      financeViewerUids: [OWNER_UID],
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("usuarios").doc(OWNER_UID).set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUid: OWNER_UID,
      displayName: "Guilherme",
      email: "guilherme@haras.com.br",
      role: "ADMIN",
      memberUids: [OWNER_UID, TRATADOR_UID],
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").doc("cav_1").set({
      orgId: ORG_ID,
      organization_id: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      name: "Imperador da Serra",
      registrationNumber: "ABCCMM-142580",
      microchip: "985112004829104",
      coat: "Castanha",
      sex: "GARANHAO",
      birthDate: "2020-09-14",
      breed: "Mangalarga Marchador",
      category: "REPRODUTOR",
      location: "Baia 01",
      status: "ATIVO",
      sireName: "Favacho Estanho",
      damName: "Serra Dourada",
      paternalGrandsire: "Favacho Único",
      paternalGranddam: "Favacho Flor",
      maternalGrandsire: "Herdade Capricho",
      maternalGranddam: "Serra Branca",
      notes: "Reprodutor chefe",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Reject @DocumentId `id` field
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").doc("cav_bad").set({
      id: "cav_bad",
      orgId: ORG_ID,
      organization_id: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID],
      name: "Ghost",
      registrationNumber: "",
      microchip: "",
      coat: "Alazã",
      sex: "EGUA",
      birthDate: "",
      breed: "QM",
      category: "MATRIZ",
      location: "Piquete 1",
      status: "ATIVO",
      sireName: "",
      damName: "",
      paternalGrandsire: "",
      paternalGranddam: "",
      maternalGrandsire: "",
      maternalGranddam: "",
      notes: "",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Outsider blocked
  await assertFails(outsiderDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").doc("cav_1").get());
  await assertFails(
    outsiderDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").where("memberUids", "array-contains", OWNER_UID).get()
  );

  // Filtered query succeeds, unfiltered fails
  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").where("memberUids", "array-contains", OWNER_UID).get()
  );
  await assertFails(ownerDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").get());
});

test("RBAC isolation: Tratador can log trato in registros_trato, but CANNOT list/read movimentacoes_financeiras", async () => {
  await seedOrgWithMember();
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const tratadorDb = testEnv.authenticatedContext(TRATADOR_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_financeiras").doc("fin_1").set({
      orgId: ORG_ID,
      organization_id: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      financeViewerUids: [OWNER_UID],
      entryType: "DESPESA",
      category: "RACAO",
      description: "Compra 10 sacos Ração Atleta",
      totalAmount: 1450.0,
      status: "PAGO",
      paymentMethod: "PIX",
      allocationType: "GRUPO_CAVALOS",
      horseIds: ["cav_1"],
      horseNamesSummary: "Imperador da Serra",
      monthKey: "2026-11",
      dateMillis: Date.now() - 5000,
      notes: "NF 4512",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_financeiras")
      .where("financeViewerUids", "array-contains", OWNER_UID).get()
  );

  await assertFails(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_financeiras").doc("fin_1").get()
  );
  await assertFails(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_financeiras")
      .where("financeViewerUids", "array-contains", TRATADOR_UID).get()
  );

  await assertSucceeds(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("registros_trato").doc("log_1").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      horseId: "cav_1",
      horseName: "Imperador da Serra",
      feedItemId: "feed_1",
      feedItemName: "Ração Performance 14%",
      period: "MANHA",
      quantity: 2.5,
      unit: "kg",
      calculatedCost: 9.06,
      confirmedBy: "José (Tratador)",
      logDateStr: "2026-11-24",
      createdAt: ts,
      updatedAt: ts,
    })
  );
});

test("Invite code redemption joins memberUids without escalating financeViewerUids for Tratador", async () => {
  await seedOrgWithMember();
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const outsiderDb = testEnv.authenticatedContext(OUTSIDER_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  await assertSucceeds(
    ownerDb.collection("convites").doc("VALE-2026").set({
      orgId: ORG_ID,
      orgName: "Haras Vale Verde",
      ownerId: OWNER_UID,
      role: "TRATADOR",
      active: true,
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Outsider cannot list convites, only get exact code
  await assertFails(outsiderDb.collection("convites").get());
  await assertSucceeds(outsiderDb.collection("convites").doc("VALE-2026").get());

  // Outsider cannot escalate financeViewerUids using TRATADOR invite
  await assertFails(
    outsiderDb.collection("organizacoes").doc(ORG_ID).update({
      memberUids: [OWNER_UID, TRATADOR_UID, OUTSIDER_UID],
      financeViewerUids: [OWNER_UID, OUTSIDER_UID],
      lastInviteCode: "VALE-2026",
      updatedAt: new Date(Date.now() - 1000),
    })
  );

  // Outsider joins memberUids safely
  await assertSucceeds(
    outsiderDb.collection("organizacoes").doc(ORG_ID).update({
      memberUids: [OWNER_UID, TRATADOR_UID, OUTSIDER_UID],
      financeViewerUids: [OWNER_UID],
      lastInviteCode: "VALE-2026",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
});

test("Multi-tenant organization_id enforcement on cavalos and movimentacoes_financeiras", async () => {
  await seedOrgWithMember();
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  // Missing organization_id on cavalos must fail
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("cavalos").doc("cav_no_tenant").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID],
      name: "Sem Tenant",
      registrationNumber: "",
      microchip: "",
      coat: "Castanha",
      sex: "EGUA",
      birthDate: "",
      breed: "MM",
      category: "MATRIZ",
      location: "Baia 02",
      status: "ATIVO",
      sireName: "",
      damName: "",
      paternalGrandsire: "",
      paternalGranddam: "",
      maternalGrandsire: "",
      maternalGranddam: "",
      notes: "",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Mismatched organization_id on movimentacoes_financeiras must fail
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_financeiras").doc("fin_mismatch").set({
      orgId: ORG_ID,
      organization_id: "other_org",
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID],
      financeViewerUids: [OWNER_UID],
      entryType: "DESPESA",
      category: "RACAO",
      description: "Teste",
      totalAmount: 100.0,
      status: "PAGO",
      paymentMethod: "PIX",
      allocationType: "CUSTO_GERAL",
      horseIds: [],
      horseNamesSummary: "",
      monthKey: "2026-11",
      dateMillis: Date.now() - 5000,
      notes: "",
      createdAt: ts,
      updatedAt: ts,
    })
  );
});

test("Maintenance tasks, horse movements, immutable auditoria, and safe trato reversal", async () => {
  await seedOrgWithMember();
  const ownerDb = testEnv.authenticatedContext(OWNER_UID).firestore();
  const tratadorDb = testEnv.authenticatedContext(TRATADOR_UID).firestore();
  const outsiderDb = testEnv.authenticatedContext(OUTSIDER_UID).firestore();
  const ts = new Date(Date.now() - 5000);

  // Tratador can report facility maintenance
  await assertSucceeds(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("manutencao").doc("task_1").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      title: "Bebedouro Piquete 2 vazando",
      area: "BEBEDOURO",
      priority: "ALTA",
      status: "ABERTO",
      description: "Boia travada",
      reportedBy: "José",
      assignedTo: "Equipe Manutenção",
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Outsider blocked from reading maintenance
  await assertFails(outsiderDb.collection("organizacoes").doc(ORG_ID).collection("manutencao").doc("task_1").get());

  // Audit log creation must match auth uid and cannot be updated/deleted
  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("auditoria").doc("aud_1").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      actionType: "ESTORNO_FINANCEIRO",
      entityLabel: "Financeiro",
      summary: "Estorno de lançamento teste",
      actorName: "Guilherme",
      actorUid: OWNER_UID,
      reason: "Lançamento duplicado",
      eventDateMillis: Date.now() - 2000,
      createdAt: ts,
      updatedAt: ts,
    })
  );
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("auditoria").doc("aud_1").update({
      reason: "Alterado",
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("auditoria").doc("aud_1").delete()
  );

  // Horse movement log
  await assertSucceeds(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("movimentacoes_cavalos").doc("mov_1").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      horseId: "cav_1",
      horseName: "Imperador",
      movementType: "BAIA_PIQUETE",
      fromLocation: "Baia 01",
      toLocation: "Piquete 03",
      statusLabel: "Ativo",
      responsibleName: "José",
      reason: "Soltura matinal",
      movementDateMillis: Date.now() - 2000,
      createdAt: ts,
      updatedAt: ts,
    })
  );

  // Feed log safe reversal (allowed once)
  await assertSucceeds(
    tratadorDb.collection("organizacoes").doc(ORG_ID).collection("registros_trato").doc("log_rev").set({
      orgId: ORG_ID,
      ownerId: OWNER_UID,
      memberUids: [OWNER_UID, TRATADOR_UID],
      horseId: "cav_1",
      horseName: "Imperador",
      feedItemId: "feed_1",
      feedItemName: "Ração 14%",
      period: "MANHA",
      quantity: 2.0,
      unit: "kg",
      calculatedCost: 8.0,
      confirmedBy: "José",
      logDateStr: "2026-11-24",
      reversed: false,
      reversalReason: "",
      reversedBy: "",
      createdAt: ts,
      updatedAt: ts,
    })
  );
  await assertSucceeds(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("registros_trato").doc("log_rev").update({
      reversed: true,
      reversalReason: "Baixa lançada no animal errado",
      reversedBy: "Guilherme",
      reversedAtMillis: Date.now() - 1000,
      updatedAt: new Date(Date.now() - 1000),
    })
  );
  // Cannot un-reverse
  await assertFails(
    ownerDb.collection("organizacoes").doc(ORG_ID).collection("registros_trato").doc("log_rev").update({
      reversed: false,
      updatedAt: new Date(Date.now() - 500),
    })
  );
});

