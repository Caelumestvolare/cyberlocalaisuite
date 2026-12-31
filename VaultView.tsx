import { useRef, useState } from "react";
import {
  Download,
  KeyRound,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from "lucide-react";
import type { EncryptedEnvelope, SuiteData, VaultMeta } from "../types/suite";
import { exportEncryptedBackup } from "../lib/storage";
import { isWebCryptoAvailable } from "../lib/crypto";

interface VaultViewProps {
  vaultMeta: VaultMeta;
  hasActiveSession: boolean;
  suiteData: SuiteData;
  onEnableEncryption: (passphrase: string) => Promise<void>;
  onDisableEncryption: () => Promise<void>;
  onLockVault: () => void;
  onImportBackup: (envelope: EncryptedEnvelope, passphrase: string) => Promise<void>;
  onWipeVault: () => Promise<void>;
}

export function VaultView({
  vaultMeta,
  hasActiveSession,
  suiteData,
  onEnableEncryption,
  onDisableEncryption,
  onLockVault,
  onImportBackup,
  onWipeVault,
}: VaultViewProps) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [exportPass, setExportPass] = useState("");
  const [importPass, setImportPass] = useState("");
  const [pendingEnvelope, setPendingEnvelope] = useState<EncryptedEnvelope | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(
    null
  );
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [busy, setBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const webCryptoOk = isWebCryptoAvailable();

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passphrase.length < 8) {
      setFeedback({ ok: false, msg: "Use a passphrase of at least 8 characters." });
      return;
    }
    if (passphrase !== confirmPass) {
      setFeedback({ ok: false, msg: "Passphrases do not match." });
      return;
    }
    setBusy(true);
    try {
      await onEnableEncryption(passphrase);
      setPassphrase("");
      setConfirmPass("");
      setFeedback({
        ok: true,
        msg: "All local chats, files, prompts, plugins, and paper trades are now encrypted with AES-256-GCM.",
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : "Failed to encrypt vault.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (exportPass.length < 6) {
      setFeedback({
        ok: false,
        msg: "Enter a backup passphrase (minimum 6 characters).",
      });
      return;
    }
    setBusy(true);
    try {
      const env = await exportEncryptedBackup(suiteData, exportPass);
      const blob = new Blob([JSON.stringify(env, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cipherlocal-backup-${new Date().toISOString().slice(0, 10)}.vault.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportPass("");
      setFeedback({ ok: true, msg: "Encrypted backup exported successfully." });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : "Export failed.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBackupFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as EncryptedEnvelope;
      if (parsed.algorithm !== "AES-GCM" || !parsed.ciphertext) {
        throw new Error("File is not a valid AES-256-GCM vault backup.");
      }
      setPendingEnvelope(parsed);
      setFeedback({
        ok: true,
        msg: `Loaded backup (${parsed.fingerprint}). Enter its passphrase to decrypt and restore.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : "Could not read backup file.",
      });
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEnvelope) return;
    setBusy(true);
    try {
      await onImportBackup(pendingEnvelope, importPass);
      setPendingEnvelope(null);
      setImportPass("");
      setFeedback({
        ok: true,
        msg: "Backup decrypted and restored into your encrypted local vault.",
      });
    } catch {
      setFeedback({
        ok: false,
        msg: "Incorrect passphrase or corrupted backup ciphertext.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Status Summary */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`mt-0.5 flex h-10 w-10 items-center justify-center rounded-lg border ${
                  vaultMeta.encrypted
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                }`}
              >
                {vaultMeta.encrypted ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <KeyRound className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#F3F6FA]">
                  {vaultMeta.encrypted
                    ? "End-to-End Encryption Enabled"
                    : "Local Storage Unencrypted"}
                </h2>
                <p className="mt-1 text-xs text-[#98A2B3]">
                  Uses browser Web Crypto API (AES-256-GCM + PBKDF2-SHA256 with
                  250,000 iterations). Keys exist only in volatile memory while
                  unlocked and never leave your device.
                </p>
              </div>
            </div>
            {vaultMeta.encrypted && hasActiveSession && (
              <button
                type="button"
                onClick={onLockVault}
                className="flex items-center gap-1.5 rounded-md border border-white/[0.12] px-3.5 py-2 text-xs font-medium text-[#F3F6FA] hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Lock Vault Now</span>
              </button>
            )}
          </div>

          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/[0.08] pt-4 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[#667085]">Web Crypto</div>
              <div className="mt-0.5 font-medium text-emerald-400">
                {webCryptoOk ? "Available" : "Unavailable"}
              </div>
            </div>
            <div>
              <div className="text-[#667085]">Cipher</div>
              <div className="mt-0.5 font-mono text-[#E6E9EF]">AES-256-GCM</div>
            </div>
            <div>
              <div className="text-[#667085]">KDF Iterations</div>
              <div className="mt-0.5 font-mono tabular-nums text-[#E6E9EF]">
                {(vaultMeta.iterations ?? 250000).toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[#667085]">Key Fingerprint</div>
              <div className="mt-0.5 font-mono text-[#E6E9EF]">
                {vaultMeta.fingerprint ?? "Not set"}
              </div>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs ${
              feedback.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/30 bg-red-500/10 text-red-200"
            }`}
          >
            {feedback.msg}
          </div>
        )}

        {/* Configure / Rotate Passphrase */}
        <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-6">
          <h3 className="text-sm font-semibold text-[#F3F6FA]">
            {vaultMeta.encrypted
              ? "Rotate Vault Passphrase"
              : "Enable Vault Passphrase Encryption"}
          </h3>
          <p className="mt-1 text-xs text-[#98A2B3]">
            Encrypts every chat transcript, attached workspace file, custom system
            prompt, connector URL, plugin handler, and paper portfolio record in
            IndexedDB.
          </p>

          <form onSubmit={handleEnable} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="New passphrase (8+ chars)"
              className="rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-xs text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
            <input
              type="password"
              value={confirmPass}
              onChange={(e) => setConfirmPass(e.target.value)}
              placeholder="Confirm passphrase"
              className="rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-xs text-[#F3F6FA] outline-none focus:border-emerald-500/60"
            />
            <button
              type="submit"
              disabled={busy || !webCryptoOk}
              className="rounded-md bg-emerald-500 px-4 py-2 text-xs font-semibold text-[#062118] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              {vaultMeta.encrypted ? "Re-Encrypt Vault" : "Encrypt Vault"}
            </button>
          </form>

          {vaultMeta.encrypted && (
            <button
              type="button"
              onClick={async () => {
                await onDisableEncryption();
                setFeedback({
                  ok: true,
                  msg: "Encryption disabled. Workspace reverted to unencrypted local IndexedDB.",
                });
              }}
              className="mt-4 inline-flex items-center gap-1.5 text-xs text-[#98A2B3] hover:text-amber-300 cursor-pointer"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>Disable encryption on this device</span>
            </button>
          )}
        </div>

        {/* Encrypted Backup Export / Import */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
            <h3 className="text-sm font-semibold text-[#F3F6FA]">
              Export Encrypted Backup
            </h3>
            <p className="mt-1 text-xs text-[#98A2B3]">
              Downloads a portable AES-256-GCM `.vault.json` archive encrypted with
              your chosen passphrase.
            </p>
            <form onSubmit={handleExport} className="mt-4 flex gap-2">
              <input
                type="password"
                value={exportPass}
                onChange={(e) => setExportPass(e.target.value)}
                placeholder="Backup passphrase"
                className="flex-1 rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-xs text-[#F3F6FA] outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex items-center gap-1.5 rounded-md bg-[#1D2330] px-3.5 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#273041] whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export</span>
              </button>
            </form>
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-[#11141B] p-5">
            <h3 className="text-sm font-semibold text-[#F3F6FA]">
              Restore Encrypted Backup
            </h3>
            <p className="mt-1 text-xs text-[#98A2B3]">
              Decrypt and import a `.vault.json` file entirely offline inside your
              browser.
            </p>
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-md border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-[#CBD2DF] hover:bg-white/[0.05] cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {pendingEnvelope ? "Change Backup File" : "Choose .vault.json"}
                </span>
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  handleSelectBackupFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {pendingEnvelope && (
                <form onSubmit={handleImportSubmit} className="flex gap-2">
                  <input
                    type="password"
                    value={importPass}
                    onChange={(e) => setImportPass(e.target.value)}
                    placeholder="Passphrase for backup"
                    className="flex-1 rounded-md border border-white/[0.1] bg-[#0B0D11] px-3 py-2 text-xs text-[#F3F6FA] outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#062118] hover:bg-emerald-400 cursor-pointer"
                  >
                    Decrypt
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Danger Zone */}
        <div className="rounded-lg border border-red-500/20 bg-red-500/[0.04] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-red-200">
                Wipe Local Vault
              </h3>
              <p className="text-xs text-red-200/70">
                Deletes all encrypted records from IndexedDB on this browser and
                resets to default starter workspace.
              </p>
            </div>
            {!confirmWipe ? (
              <button
                type="button"
                onClick={() => setConfirmWipe(true)}
                className="flex items-center gap-1.5 rounded-md border border-red-500/40 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Wipe Storage</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="px-3 py-1.5 text-xs text-[#98A2B3] hover:text-[#E6E9EF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onWipeVault();
                    setConfirmWipe(false);
                    setFeedback({
                      ok: true,
                      msg: "Local IndexedDB cleared and reset to fresh defaults.",
                    });
                  }}
                  className="rounded-md bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
                >
                  Confirm Wipe
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
