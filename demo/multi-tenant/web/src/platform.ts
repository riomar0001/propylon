import type { SupportSessionRecord } from 'propylon';
import type { MyAccess, Person } from './api.ts';
import type { Workspace } from '../../server/store.ts';

export type { SupportSessionRecord, Workspace };

export interface WorkspaceList {
  readonly person: Person;
  readonly workspaces: readonly Workspace[];
}

export interface Profile extends WorkspaceList {
  /** The open workspace and the access in it. Both are `null` for a person without any workspace. */
  readonly workspace: Workspace | null;
  readonly access: MyAccess | null;
}

export interface Organization {
  readonly id: string;
  readonly name: string;
  readonly status: 'active' | 'suspended' | 'closed';
  /** `null` for staff who may not see plans. */
  readonly entitlements:
    | readonly {
        readonly id: string;
        readonly featureKey: string;
        readonly endsAt: string | null;
        readonly origin: string;
      }[]
    | null;
}

export interface Release {
  readonly key: string;
  readonly name: string;
  readonly isCore: boolean;
  readonly status: 'on' | 'internal' | 'off';
  readonly previewTenants: readonly string[];
  readonly version: number;
}
