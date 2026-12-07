export type CustomModelSlot = 'hero' | 'weapon';

export interface StoredCustomModel {
  slot: CustomModelSlot;
  fileName: string;
  sizeBytes: number;
  buffer: ArrayBuffer;
  clips: string[];
  updatedAt: number;
}

export interface CustomModelSummary {
  slot: CustomModelSlot;
  fileName: string;
  sizeBytes: number;
  clips: string[];
}

const DB_NAME = 'etheria-custom-models-v1';
const STORE_NAME = 'glb_models';

function openModelsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open model store'));
  });
}

export async function saveCustomGlb(
  slot: CustomModelSlot,
  fileName: string,
  buffer: ArrayBuffer,
  clips: string[] = [],
): Promise<void> {
  const db = await openModelsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      slot,
      fileName,
      sizeBytes: buffer.byteLength,
      buffer,
      clips,
      updatedAt: Date.now(),
    } satisfies StoredCustomModel);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save GLB model'));
  });
  db.close();
}

export async function loadCustomGlb(slot: CustomModelSlot): Promise<StoredCustomModel | null> {
  try {
    const db = await openModelsDb();
    const record = await new Promise<StoredCustomModel | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(slot);
      req.onsuccess = () => resolve((req.result as StoredCustomModel | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearCustomGlb(slot: CustomModelSlot): Promise<void> {
  try {
    const db = await openModelsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}

export async function getCustomModelSummaries(): Promise<Record<CustomModelSlot, CustomModelSummary | null>> {
  const [hero, weapon] = await Promise.all([loadCustomGlb('hero'), loadCustomGlb('weapon')]);
  return {
    hero: hero
      ? { slot: 'hero', fileName: hero.fileName, sizeBytes: hero.sizeBytes, clips: hero.clips }
      : null,
    weapon: weapon
      ? { slot: 'weapon', fileName: weapon.fileName, sizeBytes: weapon.sizeBytes, clips: weapon.clips }
      : null,
  };
}
