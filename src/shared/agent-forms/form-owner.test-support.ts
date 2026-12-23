import type { PastIdClaims } from './form-owner';
import type {
  AgentFormOwnerRef,
  AgentFormStore,
  SavedAgentForm,
} from './form-store';

export const NO_CLAIMS: PastIdClaims = { isHeldBy: () => false };

export function claimsOf(rowId: string, hostSessionId: string): PastIdClaims {
  return {
    isHeldBy: (heldByRow, heldId) =>
      heldByRow === rowId && heldId === hostSessionId,
  };
}

function idsOf(...found: readonly (SavedAgentForm | null)[]): string[] {
  return found.flatMap((form) => (form === null ? [] : [form.id]));
}

export interface OwnerQueryCase {
  query: string;
  isFinished: boolean;
  findIds: (
    store: AgentFormStore,
    owner: AgentFormOwnerRef,
    form: SavedAgentForm,
    claims: PastIdClaims,
  ) => string[];
}

export const OWNER_QUERIES: readonly OwnerQueryCase[] = [
  {
    query: 'newestOwnedFor',
    isFinished: false,
    findIds: (store, owner, form, claims) =>
      idsOf(store.newestOwnedFor(owner, form.fingerprint, claims)),
  },
  {
    query: 'unreturnedFinished',
    isFinished: true,
    findIds: (store, owner, _form, claims) =>
      idsOf(...store.unreturnedFinished(owner, new Set(), claims)),
  },
  {
    query: 'ownedForm',
    isFinished: false,
    findIds: (store, owner, form, claims) =>
      idsOf(store.ownedForm(owner, form.id, claims)),
  },
  {
    query: 'openOwned',
    isFinished: false,
    findIds: (store, owner, _form, claims) =>
      idsOf(...store.openOwned(owner, claims)),
  },
];
