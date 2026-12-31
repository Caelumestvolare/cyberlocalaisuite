import { openDB, type IDBPDatabase } from "idb";
import type { EncryptedEnvelope, SuiteData, VaultMeta } from "../types/suite";
import { decryptPayload, deriveAesKey, encryptPayload, generateSalt } from "./crypto";

const DB_NAME = "cipherlocal-suite-db";
const DB_VERSION = 1;
const STORE_NAME = "vault";
const RECORD_PLAIN = "workspace_plain";
const RECORD_ENCRYPTED = "workspace_encrypted";
const RECORD_META = "vault_meta";

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      },
    });
  }
  return dbPromise;
}

export interface VaultSession {
  key: CryptoKey;
  salt: Uint8Array;
  fingerprint: string;
}

export async function getVaultMeta(): Promise<VaultMeta> {
  const db = await getDb();
  const meta = (await db.get(STORE_NAME, RECORD_META)) as VaultMeta | undefined;
  if (meta) return meta;
  const enc = (await db.get(STORE_NAME, RECORD_ENCRYPTED)) as EncryptedEnvelope | undefined;
  if (enc) {
    return {
      encrypted: true,
      fingerprint: enc.fingerprint,
      updatedAt: enc.updatedAt,
      iterations: enc.iterations,
    };
  }
  return { encrypted: false };
}

export async function loadPlainSuiteData(): Promise<SuiteData | null> {
  const db = await getDb();
  const data = (await db.get(STORE_NAME, RECORD_PLAIN)) as SuiteData | undefined;
  return data ?? null;
}

export async function loadEncryptedEnvelope(): Promise<EncryptedEnvelope | null> {
  const db = await getDb();
  const env = (await db.get(STORE_NAME, RECORD_ENCRYPTED)) as EncryptedEnvelope | undefined;
  return env ?? null;
}

export async function saveSuiteData(
  data: SuiteData,
  session: VaultSession | null
): Promise<VaultMeta> {
  const db = await getDb();
  if (session) {
    const envelope = await encryptPayload(
      data,
      session.key,
      session.salt,
      session.fingerprint
    );
    const meta: VaultMeta = {
      encrypted: true,
      fingerprint: envelope.fingerprint,
      updatedAt: envelope.updatedAt,
      iterations: envelope.iterations,
    };
    await db.put(STORE_NAME, envelope, RECORD_ENCRYPTED);
    await db.put(STORE_NAME, meta, RECORD_META);
    await db.delete(STORE_NAME, RECORD_PLAIN);
    return meta;
  }

  const meta: VaultMeta = {
    encrypted: false,
    updatedAt: new Date().toISOString(),
  };
  await db.put(STORE_NAME, data, RECORD_PLAIN);
  await db.put(STORE_NAME, meta, RECORD_META);
  return meta;
}

export async function enableVaultEncryption(
  data: SuiteData,
  passphrase: string
): Promise<{ session: VaultSession; meta: VaultMeta }> {
  const salt = generateSalt();
  const { key, fingerprint } = await deriveAesKey(passphrase, salt);
  const session: VaultSession = { key, salt, fingerprint };
  const meta = await saveSuiteData(data, session);
  return { session, meta };
}

export async function unlockVaultWithPassphrase(
  passphrase: string
): Promise<{ data: SuiteData; session: VaultSession; meta: VaultMeta }> {
  const envelope = await loadEncryptedEnvelope();
  if (!envelope) {
    throw new Error("No encrypted vault found in local storage.");
  }
  const { data, key, salt, fingerprint } = await decryptPayload<SuiteData>(
    envelope,
    passphrase
  );
  return {
    data,
    session: { key, salt, fingerprint },
    meta: {
      encrypted: true,
      fingerprint,
      updatedAt: envelope.updatedAt,
      iterations: envelope.iterations,
    },
  };
}

export async function disableVaultEncryption(data: SuiteData): Promise<VaultMeta> {
  const db = await getDb();
  await db.delete(STORE_NAME, RECORD_ENCRYPTED);
  return saveSuiteData(data, null);
}

export async function wipeLocalVault(): Promise<void> {
  const db = await getDb();
  await db.clear(STORE_NAME);
}

export async function exportEncryptedBackup(
  data: SuiteData,
  passphrase: string
): Promise<EncryptedEnvelope> {
  const salt = generateSalt();
  const { key, fingerprint } = await deriveAesKey(passphrase, salt);
  return encryptPayload(data, key, salt, fingerprint);
}

export async function importEncryptedBackup(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<{ data: SuiteData; session: VaultSession; meta: VaultMeta }> {
  if (
    envelope.algorithm !== "AES-GCM" ||
    !envelope.ciphertext ||
    !envelope.iv ||
    !envelope.salt
  ) {
    throw new Error("Invalid encrypted backup file format.");
  }
  const { data, key, salt, fingerprint } = await decryptPayload<SuiteData>(
    envelope,
    passphrase
  );
  const session: VaultSession = { key, salt, fingerprint };
  const meta = await saveSuiteData(data, session);
  return { data, session, meta };
}
