import type { Tenant } from './entities/tenant.entity';

function filled(value?: string | null): boolean {
  return Boolean(value && value.trim().length > 0);
}

/** Placeholder firm names created by Login with Google before the owner edits details. */
export function isPlaceholderFirmName(firmName?: string | null): boolean {
  const name = (firmName || '').trim().toLowerCase();
  if (!name) return true;
  if (name === 'my firm') return true;
  // e.g. "Jane's firm" from Google signup
  if (/'s firm$/.test(name)) return true;
  return false;
}

/**
 * Firm profile is complete when core contact + address fields are filled
 * and the firm name is no longer a Google signup placeholder.
 */
export function isFirmDetailsComplete(
  tenant: Pick<
    Tenant,
    'firmName' | 'contactName' | 'contactEmail' | 'phone' | 'address' | 'postcode'
  >,
): boolean {
  return (
    filled(tenant.firmName) &&
    !isPlaceholderFirmName(tenant.firmName) &&
    filled(tenant.contactName) &&
    filled(tenant.contactEmail) &&
    filled(tenant.phone) &&
    filled(tenant.address) &&
    filled(tenant.postcode)
  );
}

export function needsFirmDetails(tenant: Tenant | null | undefined): boolean {
  if (!tenant) return false;
  return !isFirmDetailsComplete(tenant);
}
