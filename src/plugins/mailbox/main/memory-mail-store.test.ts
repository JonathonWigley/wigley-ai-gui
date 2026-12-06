import { beforeEach, describe } from 'vitest';
import type { MailStore } from './mail-store';
import { describeMailStoreContract } from './mail-store.test-support';
import { createMemoryMailStore } from './memory-mail-store';

let store: MailStore;

beforeEach(() => {
  store = createMemoryMailStore();
});

// The memory store holds no files, so the next run's store is the same one.
describe('createMemoryMailStore', () => {
  describeMailStoreContract({ current: () => store, reopened: () => store });
});
