export type StoragePersistence = 'persisted' | 'not-persisted' | 'unsupported';

const getStorageManager = () =>
  typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persisted === 'function'
    ? navigator.storage
    : null;

export const getStoragePersistence = async (): Promise<StoragePersistence> => {
  const storage = getStorageManager();
  if (!storage) {
    return 'unsupported';
  }

  try {
    return (await storage.persisted()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
};

/**
 * Asks the browser not to evict our data under storage pressure or after a
 * period of inactivity (Safari's 7-day rule). Chrome/Safari decide silently;
 * Firefox may show a prompt, so this is only called once there is data to protect.
 */
export const requestStoragePersistence = async (): Promise<StoragePersistence> => {
  const storage = getStorageManager();
  if (!storage || typeof storage.persist !== 'function') {
    return 'unsupported';
  }

  try {
    if (await storage.persisted()) {
      return 'persisted';
    }
    return (await storage.persist()) ? 'persisted' : 'not-persisted';
  } catch {
    return 'unsupported';
  }
};
