export type VectorPermissions = Readonly<Record<string, readonly string[]>>;

export interface VectorAssignment {
  readonly role: string;
  readonly starts?: string;
  readonly ends?: string;
  readonly revoked?: boolean;
}

export interface VectorGrant {
  readonly feature: string;
  readonly action: string;
  readonly starts?: string;
  readonly ends?: string;
}

export interface FixtureVector {
  readonly now: string;
  readonly features: Readonly<Record<string, { readonly status: string; readonly supported: readonly string[] }>>;
  readonly roles: Readonly<Record<string, { readonly system?: boolean; readonly permissions?: VectorPermissions }>>;
}

export interface DecisionVector {
  readonly id: string;
  readonly user?: string;
  readonly assignments?: readonly VectorAssignment[];
  readonly grants?: readonly VectorGrant[];
  readonly require: VectorPermissions;
  readonly missing?: VectorPermissions;
  readonly error?: string;
}

export interface DelegationVector {
  readonly id: string;
  readonly assignments?: readonly VectorAssignment[];
  readonly grants?: readonly VectorGrant[];
  readonly give: {
    readonly permissions?: VectorPermissions;
    readonly system_role?: boolean;
    readonly ends?: string;
  };
  readonly result: string;
}

export interface GateVector {
  readonly id: string;
  readonly tenant?: string;
  readonly core?: boolean;
  readonly platform: string;
  readonly preview?: readonly string[];
  readonly entitled: boolean;
  readonly tenant_status?: string;
  readonly gate: string;
}

// Copied verbatim from feature-gated-rbac/08-conformance.md. Change the specification first, then this file.

export const FIXTURE: FixtureVector = {
  now: '2030-01-15T12:00:00Z',
  features: {
    docs: { status: 'on', supported: ['view', 'create', 'edit', 'delete'] },
    mail: { status: 'on', supported: ['view', 'edit'] },
    beta: { status: 'internal', supported: ['view', 'edit'] },
    old: { status: 'off', supported: ['view'] },
  },
  roles: {
    admin: { system: true },
    reader: { permissions: { docs: ['view'] } },
    writer: { permissions: { docs: ['view', 'edit'] } },
    mailer: { permissions: { mail: ['view', 'edit', 'delete'] } },
    tester: { permissions: { beta: ['view'], old: ['view'] } },
  },
};

export const DECISION_VECTORS: readonly DecisionVector[] = [
  { id: 'D1 role allows', assignments: [{ role: 'writer' }], require: { docs: ['view', 'edit'] }, missing: {} },
  { id: 'D2 nothing held', require: { docs: ['view'] }, missing: { docs: ['view'] } },
  {
    id: 'D3 every permission is needed',
    assignments: [{ role: 'writer' }],
    require: { docs: ['view', 'delete'], mail: ['view'] },
    missing: { docs: ['delete'], mail: ['view'] },
  },
  {
    id: 'D4 roles and grants add up',
    assignments: [{ role: 'reader' }],
    grants: [{ feature: 'docs', action: 'edit' }],
    require: { docs: ['view', 'edit'] },
    missing: {},
  },
  {
    id: 'D5 a grant without view is not enough',
    grants: [{ feature: 'docs', action: 'edit' }],
    require: { docs: ['view', 'edit'] },
    missing: { docs: ['view'] },
  },
  {
    id: 'D6 internal ignores permissions',
    assignments: [{ role: 'tester' }],
    require: { beta: ['view'] },
    missing: { beta: ['view'] },
  },
  {
    id: 'D7 internal allows admins',
    assignments: [{ role: 'admin' }],
    require: { beta: ['view', 'edit'] },
    missing: {},
  },
  {
    id: 'D8 off stops admins',
    assignments: [{ role: 'admin' }],
    require: { old: ['view'] },
    missing: { old: ['view'] },
  },
  {
    id: 'D9 the end is excluded',
    assignments: [{ role: 'reader', ends: '2030-01-15T12:00:00Z' }],
    require: { docs: ['view'] },
    missing: { docs: ['view'] },
  },
  {
    id: 'D10 the start is included',
    assignments: [{ role: 'reader', starts: '2030-01-15T12:00:00Z' }],
    require: { docs: ['view'] },
    missing: {},
  },
  {
    id: 'D11 a future start gives nothing',
    assignments: [{ role: 'reader', starts: '2030-01-15T12:00:01Z' }],
    require: { docs: ['view'] },
    missing: { docs: ['view'] },
  },
  {
    id: 'D12 a revoked role gives nothing',
    assignments: [{ role: 'admin', revoked: true }],
    require: { docs: ['view'] },
    missing: { docs: ['view'] },
  },
  {
    id: 'D13 a suspended admin has nothing',
    user: 'suspended',
    assignments: [{ role: 'admin' }],
    require: { docs: ['view'] },
    error: 'ACCOUNT_SUSPENDED',
  },
  {
    id: 'D14 a bad date gives nothing',
    assignments: [{ role: 'reader', ends: 'soon' }],
    require: { docs: ['view'] },
    missing: { docs: ['view'] },
  },
  {
    id: 'D15 an unknown feature is denied to admins',
    assignments: [{ role: 'admin' }],
    require: { nope: ['view'] },
    missing: { nope: ['view'] },
  },
  {
    id: 'D16 a saved but unsupported action gives nothing',
    assignments: [{ role: 'mailer' }],
    require: { mail: ['view', 'delete'] },
    missing: { mail: ['delete'] },
  },
];

export const DELEGATION_VECTORS: readonly DelegationVector[] = [
  {
    id: 'G1 give what you hold',
    assignments: [{ role: 'writer' }],
    give: { permissions: { docs: ['view', 'edit'] } },
    result: 'OK',
  },
  {
    id: 'G2 not more than you hold',
    assignments: [{ role: 'reader' }],
    give: { permissions: { docs: ['view', 'edit'] } },
    result: 'MISSING_PERMISSIONS',
  },
  {
    id: "G3 temporary access can't become permanent",
    assignments: [{ role: 'writer', ends: '2030-02-01T00:00:00Z' }],
    give: { permissions: { docs: ['view'] } },
    result: 'OUTLASTS_GIVER',
  },
  {
    id: 'G4 the same end is allowed',
    assignments: [{ role: 'writer', ends: '2030-02-01T00:00:00Z' }],
    give: { permissions: { docs: ['view'] }, ends: '2030-02-01T00:00:00Z' },
    result: 'OK',
  },
  {
    id: 'G5 one second longer is not',
    assignments: [{ role: 'writer', ends: '2030-02-01T00:00:00Z' }],
    give: { permissions: { docs: ['view'] }, ends: '2030-02-01T00:00:01Z' },
    result: 'OUTLASTS_GIVER',
  },
  {
    id: 'G6 joined periods count as one',
    assignments: [
      { role: 'writer', ends: '2030-02-01T00:00:00Z' },
      { role: 'reader', starts: '2030-02-01T00:00:00Z', ends: '2030-03-01T00:00:00Z' },
    ],
    give: { permissions: { docs: ['view'] }, ends: '2030-03-01T00:00:00Z' },
    result: 'OK',
  },
  {
    id: 'G7 a gap ends the hold',
    assignments: [
      { role: 'writer', ends: '2030-02-01T00:00:00Z' },
      { role: 'reader', starts: '2030-02-02T00:00:00Z' },
    ],
    give: { permissions: { docs: ['view'] }, ends: '2030-03-01T00:00:00Z' },
    result: 'OUTLASTS_GIVER',
  },
  {
    id: 'G8 the shortest hold decides',
    assignments: [{ role: 'reader' }],
    grants: [{ feature: 'docs', action: 'edit', ends: '2030-02-01T00:00:00Z' }],
    give: { permissions: { docs: ['view', 'edit'] } },
    result: 'OUTLASTS_GIVER',
  },
  {
    id: 'G9 internal features need an admin',
    assignments: [{ role: 'tester' }],
    give: { permissions: { beta: ['view'] } },
    result: 'MISSING_PERMISSIONS',
  },
  {
    id: 'G10 admins can prepare a feature that is off',
    assignments: [{ role: 'admin' }],
    give: { permissions: { old: ['view'] } },
    result: 'OK',
  },
  {
    id: 'G11 unsupported actions are refused',
    assignments: [{ role: 'admin' }],
    give: { permissions: { mail: ['view', 'delete'] } },
    result: 'INVALID_PERMISSIONS',
  },
  {
    id: 'G12 only admins give the system role',
    assignments: [{ role: 'writer' }],
    give: { system_role: true },
    result: 'SYSTEM_ROLE_RESTRICTED',
  },
  {
    id: "G13 a temporary admin can't make a permanent one",
    assignments: [{ role: 'admin', ends: '2030-02-01T00:00:00Z' }],
    give: { system_role: true },
    result: 'OUTLASTS_GIVER',
  },
];

export const GATE_VECTORS: readonly GateVector[] = [
  { id: 'T1 all levels open', platform: 'on', entitled: true, tenant_status: 'on', gate: 'on' },
  { id: 'T2 not entitled', platform: 'on', entitled: false, tenant_status: 'on', gate: 'off' },
  { id: 'T3 the tenant tests it', platform: 'on', entitled: true, tenant_status: 'internal', gate: 'internal' },
  { id: 'T4 the platform switches it off', platform: 'off', entitled: true, tenant_status: 'on', gate: 'off' },
  {
    id: 'T5 not a preview tenant',
    platform: 'internal',
    preview: [],
    entitled: true,
    tenant_status: 'on',
    gate: 'off',
  },
  { id: 'T6 a preview tenant', platform: 'internal', preview: ['t1'], entitled: true, tenant_status: 'on', gate: 'on' },
  {
    id: 'T7 preview does not replace entitlement',
    platform: 'internal',
    preview: ['t1'],
    entitled: false,
    tenant_status: 'on',
    gate: 'off',
  },
  { id: 'T8 no tenant status uses the default', platform: 'on', entitled: true, gate: 'off' },
  { id: 'T9 a core feature stays on', core: true, platform: 'on', entitled: false, tenant_status: 'off', gate: 'on' },
  {
    id: 'T10 a suspended tenant has nothing',
    tenant: 'suspended',
    core: true,
    platform: 'on',
    entitled: true,
    gate: 'off',
  },
  { id: 'T11 an unknown status is off', platform: 'maybe', entitled: true, tenant_status: 'on', gate: 'off' },
];
