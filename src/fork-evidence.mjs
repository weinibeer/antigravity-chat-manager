export const FORK_FILE_LIMIT = 2 * 1024 * 1024;
export const RECEIPT_FILE_LIMIT = 4 * 1024;
const receiptFormat = 'antigravity-fork-receipt';
export const isId = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const isProject = (value) => typeof value === 'string' &&
  /^[A-Za-z0-9_-]{1,120}$/.test(value) && value !== 'default-cli-project';
const isCanonicalId = (value) => isId(value) && value === value.toLowerCase();

export class ForkEvidenceError extends Error {}

export function forkEvidence({ source, branch, project, journalBranch, journalState } = {}) {
  if (![source, branch, journalBranch].every(isCanonicalId) || !isProject(project) || source === branch)
    throw new ForkEvidenceError('fork_format');
  if (branch !== journalBranch) throw new ForkEvidenceError('fork_mismatch');
  if (journalState === 'pending' || journalState === 'rolled-back') throw new ForkEvidenceError('fork_uncommitted');
  if (journalState !== 'committed') throw new ForkEvidenceError('fork_format');
  return { source, branch, project, journalBranch, journalState };
}

export function parseForkFiles(manifestText, journalText) {
  let manifest, journal;
  try {
    manifest = JSON.parse(manifestText.replace(/^\uFEFF/, ''));
    journal = JSON.parse(journalText.replace(/^\uFEFF/, ''));
  } catch { throw new ForkEvidenceError('fork_format'); }
  return forkEvidence({ source: manifest?.source, branch: manifest?.branch, project: manifest?.project,
    journalBranch: journal?.branch, journalState: journal?.state });
}

export function parseForkReceipt(raw) {
  let item;
  try { item = JSON.parse(raw.replace(/^\uFEFF/, '')); }
  catch { throw new ForkEvidenceError('receipt_format'); }
  if (!item || typeof item !== 'object' || item.format !== receiptFormat)
    throw new ForkEvidenceError('receipt_format');
  if (item.version !== 1) throw new ForkEvidenceError('receipt_version');
  const keys = ['branch', 'format', 'project', 'source', 'version'];
  if (Object.keys(item).length !== keys.length || !keys.every((key) => Object.hasOwn(item, key)))
    throw new ForkEvidenceError('receipt_format');
  const { source, branch, project } = item;
  try { return forkEvidence({ source, branch, project, journalBranch: branch, journalState: 'committed' }); }
  catch { throw new ForkEvidenceError('receipt_format'); }
}
