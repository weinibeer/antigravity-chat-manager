import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import {
  UPSTREAM_URL, checkUpstreamLocalization, detectAntigravityInstall,
  downloadAndVerifyPatch, readAsarPackageMeta, sha256File,
} from './localization.mjs';

const args = new Set(process.argv.slice(2));
const mode = args.has('--restore')
  ? 'restore'
  : args.has('--stage-only')
    ? 'stage'
    : args.has('--apply')
      ? 'apply'
      : 'check';

(async () => {
  const local = detectAntigravityInstall();
  if (!local.found) {
    console.log('[i18n] Local Antigravity installation not found; skipping Chinese localization.');
    process.exit(0);
  }
  console.log(`[i18n] Detected Antigravity v${local.version} (${local.asarPath})`);

  if (mode === 'restore') {
    if (!local.backupExists) {
      console.error('[i18n] No matching backup found to restore.');
      process.exit(1);
    }
    const bkMeta = readAsarPackageMeta(local.backupPath);
    if (bkMeta.version !== local.version) {
      console.error(`[i18n] Backup version (${bkMeta.version}) does not match local (${local.version}); refusing.`);
      process.exit(1);
    }
    const tmp = local.asarPath + '.acm-restore';
    copyFileSync(local.backupPath, tmp);
    renameSync(tmp, local.asarPath);
    console.log('[i18n] Restored original English app.asar cleanly.');
    process.exit(0);
  }

  const checked = await checkUpstreamLocalization(local);
  console.log(`[i18n] Upstream (${UPSTREAM_URL}) status: ${checked.status}`);
  if (mode === 'check') {
    console.log(JSON.stringify(checked, null, 2));
    process.exit(0);
  }
  if (checked.status === 'already_localized') {
    console.log(`[i18n] Already localized to v${local.version}.`);
    process.exit(0);
  }
  if (checked.status !== 'ready') {
    console.log(`[i18n] Skipping patch (status=${checked.status}; strict exact version match required).`);
    process.exit(0);
  }

  console.log(`[i18n] Downloading & verifying ${checked.releaseTag} (${checked.expectedSha256.slice(0, 12)}...)...`);
  const dl = await downloadAndVerifyPatch(checked);
  if (mode === 'stage') {
    console.log('ACM_STAGE_JSON=' + JSON.stringify({
      asarPath: local.asarPath,
      backupPath: local.backupPath,
      stagedAsar: dl.stagedAsar,
      stageDir: dl.stageDir,
      expectedSha256: checked.expectedSha256,
      version: local.version,
    }));
    process.exit(0);
  }
  try {
    if (!existsSync(local.backupPath)) {
      copyFileSync(local.asarPath, local.backupPath);
      console.log(`[i18n] Backed up original app.asar -> ${local.backupPath}`);
    }
    const tmp = local.asarPath + '.acm-new';
    copyFileSync(dl.stagedAsar, tmp);
    renameSync(tmp, local.asarPath);
    if (sha256File(local.asarPath) !== checked.expectedSha256) {
      copyFileSync(local.backupPath, local.asarPath);
      throw Error('Final checksum mismatch; rolled back.');
    }
    console.log(`[i18n] Applied Antigravity Chinese localization ${checked.releaseTag} successfully!`);
  } finally {
    rmSync(dl.stageDir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error('[i18n] Localization step skipped/failed safely:', err?.message || err);
  process.exit(1);
});
