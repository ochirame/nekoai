import { blockRepo, settingsRepo, adminRepo, userRepo } from '../database';
import { config } from '../config';
import { toBareJid, sameJid } from '../utils/validation';

/** LIDs that are known to belong to the owner. Seeded from OWNER_LID (optional). */
const knownOwnerLids = new Set<string>();
if (config.ownerLid) {
  knownOwnerLids.add(toBareJid(config.ownerLid));
}

/** True when the JID is a LID already known to belong to the owner. */
export function isKnownOwnerLid(jid: string): boolean {
  return knownOwnerLids.has(toBareJid(jid));
}

/** Add a LID->PN mapping for owner recognition */
export function registerOwnerLid(lid: string, pn: string): void {
  const barePn = toBareJid(pn);
  const bareLid = toBareJid(lid);
  if (sameJid(barePn, config.ownerJid)) {
    knownOwnerLids.add(bareLid);
    console.log(`[OwnerLID] Registered ${bareLid} -> ${barePn}`);
  }
}

export async function isBlocked(jid: string): Promise<boolean> {
  return blockRepo.isBlocked(jid);
}

export async function isMaintenanceMode(): Promise<boolean> {
  return (await settingsRepo.get('maintenance_mode')) === 'true';
}

export function isOwner(jid: string): boolean {
  const bareJid = toBareJid(jid);
  // Check PN (standard)
  if (sameJid(bareJid, config.ownerJid)) return true;
  // Check known LID that resolved to owner
  if (knownOwnerLids.has(bareJid)) return true;
  return false;
}

export async function isAdmin(jid: string): Promise<boolean> {
  return isOwner(jid) || adminRepo.isAdmin(jid);
}

/**
 * Returns true when the sender is allowed to interact with the bot while in
 * maintenance mode (only the owner is allowed).
 */
export async function canBypassMaintenance(jid: string): Promise<boolean> {
  if (!(await isMaintenanceMode())) return true;
  return isOwner(jid);
}
