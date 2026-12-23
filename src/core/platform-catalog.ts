import { defineCatalog } from './catalog.js';
import { defineOperations } from './operations.js';

/** The platform team has its own catalog. Its roles give nothing inside a tenant (07-multi-tenant.md). */
const catalog = defineCatalog({
  users: { name: 'Accounts', description: 'Accounts of all tenants' },
  'platform-staff': { name: 'Platform staff', defaultStatus: 'on' },
  tenants: { name: 'Tenants', defaultStatus: 'on' },
  entitlements: { name: 'Entitlements', defaultStatus: 'on' },
  'platform-features': { name: 'Platform features', defaultStatus: 'on' },
  'support-access': { name: 'Support access', defaultStatus: 'on' },
});

const operations = defineOperations(catalog, {
  viewStaff: { access: 'permission', require: { 'platform-staff': ['view'] } },
  createStaff: { access: 'permission', require: { 'platform-staff': ['view', 'create'] } },
  editStaff: { access: 'permission', require: { 'platform-staff': ['view', 'edit'] } },
  viewTenants: { access: 'permission', require: { tenants: ['view'] } },
  createTenant: { access: 'permission', require: { tenants: ['view', 'create'] } },
  setTenantStatus: { access: 'permission', require: { tenants: ['view', 'edit'] } },
  recoverTenantAdmin: { access: 'permission', require: { tenants: ['view', 'edit'] } },
  listEntitlements: { access: 'permission', require: { entitlements: ['view'] } },
  grantEntitlement: { access: 'permission', require: { entitlements: ['view', 'create'] } },
  revokeEntitlement: { access: 'permission', require: { entitlements: ['view', 'delete'] } },
  listPlatformFeatures: { access: 'permission', require: { 'platform-features': ['view'] } },
  updatePlatformFeature: { access: 'permission', require: { 'platform-features': ['view', 'edit'] } },
  requestSupportSession: { access: 'permission', require: { 'support-access': ['view', 'create'] } },
  endSupportSession: { access: 'permission', require: { 'support-access': ['view', 'create'] } },
  suspendAccount: { access: 'permission', require: { users: ['view', 'edit'] } },
  reactivateAccount: { access: 'permission', require: { users: ['view', 'edit'] } },
});

export const PLATFORM_REGISTRY = Object.freeze({ catalog, operations });

export type PlatformOperation = keyof typeof operations.definitions;
export type PlatformFeatureKey = (typeof catalog.featureKeys)[number];
