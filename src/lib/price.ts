/**
 * Helper to mask prices per default store configuration:
 *  15000 -> ₹1X,XXX
 *  45999 -> ₹4X,XXX
 *  9999  -> ₹9,XXX
 *  125000 -> ₹1,XX,XXX
 */
export function formatMaskedPrice(price: number | null | undefined): string {
  if (price === null || price === undefined || isNaN(price)) {
    return '₹XX,XXX';
  }

  const rounded = Math.round(price);
  const str = rounded.toString();

  if (str.length <= 1) {
    return `₹${str}X`;
  }

  // First digit visible, rest replaced with 'X'
  const firstDigit = str[0];
  const maskedRest = 'X'.repeat(str.length - 1);
  const rawMasked = firstDigit + maskedRest;

  return formatIndianMasked(rawMasked);
}

/**
 * Formats price respecting per-product `showFullPrice` flag:
 * - false/undefined (default): masked (e.g. ₹2X,XXX)
 * - true: full exact price (e.g. ₹24,999)
 */
export function formatDisplayPrice(
  price: number | null | undefined,
  showFullPrice?: boolean | null
): string {
  if (showFullPrice) {
    if (price === null || price === undefined || isNaN(price)) {
      return '₹0';
    }
    return `₹${Math.round(price).toLocaleString('en-IN')}`;
  }
  return formatMaskedPrice(price);
}

function formatIndianMasked(s: string): string {
  if (s.length <= 3) return `₹${s}`;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const formattedRest = rest.replace(/\B(?=([0-9X]{2})+(?![0-9X]))/g, ',');
  return `₹${formattedRest},${last3}`;
}

export function formatStorageCapacity(gb: number | null | undefined): string {
  const val = Number(gb || 0);
  if (!val) return '512GB';
  if (val >= 1024 && val % 1024 === 0) {
    return `${val / 1024}TB`;
  }
  return `${val}GB`;
}

/**
 * Compact label for Product Cards, Search, Cart & Inventory rows.
 * Supports SSD, HDD, and Both (SSD + HDD).
 */
export function formatStorageLabel(
  storageGb: number | null | undefined,
  storageType?: string | null
): string {
  const raw = (storageType || 'SSD').trim().replace(/\s+/g, ' ');
  const cap = formatStorageCapacity(storageGb);

  // Dual storage (e.g. "256GB SSD + 1TB HDD")
  if (raw.includes('+') || (/ssd/i.test(raw) && /hdd/i.test(raw))) {
    return raw;
  }

  // HDD only (extract capacity if already included in storageType, e.g. "500 GB HDD")
  if (/hdd/i.test(raw)) {
    const capMatch = raw.match(/(\d+(?:\.\d+)?)\s*(GB|TB)/i);
    if (capMatch) {
      return `${capMatch[1]}${capMatch[2].toUpperCase()} HDD`;
    }
    return `${cap} HDD`;
  }

  // SSD (default)
  return `${cap} SSD`;
}

/**
 * Detailed storage label for Product Detail specifications table.
 */
export function formatFullStorageLabel(
  storageGb: number | null | undefined,
  storageType?: string | null
): string {
  const raw = (storageType || 'SSD').trim().replace(/\s+/g, ' ');
  if (/\d+\s*(GB|TB)/i.test(raw)) {
    return raw;
  }
  return `${formatStorageCapacity(storageGb)} ${raw}`;
}
