# EquiGestão Pro — Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document in subcollections under `/organizacoes/{orgId}/*` MUST carry `orgId == orgId`, `ownerId`, and bounded `memberUids` matching the parent organization.
2. **PII Isolation**: Top-level `/usuarios/{userId}` is readable and writable exclusively by `request.auth.uid == userId`.
3. **RBAC Financial Isolation**: `movimentacoes_financeiras` and `clientes_pensao` enforce `financeViewerUids` so non-admin roles (e.g., `TRATADOR`, `TREINADOR`, `VETERINARIO` unless granted) cannot read or query financial cash flow or client billing.
4. **Immutable Audit & Movement Logs**: `auditoria` and `movimentacoes_cavalos` cannot be updated after creation; `auditoria` cannot be deleted.
5. **One-Way Reversal Lock**: `registros_trato` reversal (`reversed: true`) can only be applied once (`!('reversed' in existing()) || existing().reversed == false`).
6. **Invite Privilege Escalation Guard**: Redeeming a `convites/{inviteCode}` document only allows appending `request.auth.uid` to `memberUids` and only allows appending to `financeViewerUids` when the invite `role == 'ADMIN'`.
7. **Backup & Storage Metadata Isolation**: `configuracoes_backup` and `historico_backups` contain references to full herd + financial CSV exports and therefore strictly require `financeViewerUids` access (`isOrgFinanceViewer(orgId)`). `historico_backups` entries are immutable once logged.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read on `organizacoes/{orgId}/cavalos` -> `PERMISSION_DENIED`
2. Cross-user PII read on `usuarios/{otherUserId}` -> `PERMISSION_DENIED`
3. Shadow field injection (`id: "cav_bad"` or `isAdmin: true`) on `cavalos` create -> `PERMISSION_DENIED`
4. Missing `organization_id` or mismatched `organization_id` on `cavalos` / `movimentacoes_financeiras` -> `PERMISSION_DENIED`
5. `TRATADOR` listing or getting `movimentacoes_financeiras` -> `PERMISSION_DENIED`
6. `TRATADOR` listing or getting `clientes_pensao` -> `PERMISSION_DENIED`
7. Invite redemption privilege escalation (`TRATADOR` invite adding self to `financeViewerUids`) -> `PERMISSION_DENIED`
8. Unfiltered collection list on `cavalos` without `memberUids` constraint -> `PERMISSION_DENIED`
9. Updating or deleting immutable `auditoria` entry -> `PERMISSION_DENIED`
10. Un-reversing an already reversed `registros_trato` document -> `PERMISSION_DENIED`
11. Listing `convites` collection directly -> `PERMISSION_DENIED`
12. Creating `auditoria` with spoofed `actorUid != request.auth.uid` -> `PERMISSION_DENIED`
13. `TRATADOR` reading or writing `configuracoes_backup` / `historico_backups` -> `PERMISSION_DENIED`
