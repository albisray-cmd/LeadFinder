export interface AddressLike {
  fullAddress?: string | null;
  streetAddress?: string | null;
  barangayDistrict?: string | null;
  municipality?: string | null;
  city?: string | null;
  provinceState?: string | null;
  region?: string | null;
  country?: string | null;
  postalCode?: string | null;
}

const cleanPart = (value?: string | null): string =>
  (value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^[,;\s]+|[,;\s]+$/g, '')
    .trim();

const normalizeKey = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[.,;:/\\()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isPlaceholderValue = (value: string): boolean => {
  const norm = normalizeKey(value);
  return (
    !norm ||
    norm === 'n a' ||
    norm === 'na' ||
    norm === 'none' ||
    norm === 'null' ||
    norm === 'unknown' ||
    norm === 'not found' ||
    norm === 'not available'
  );
};

const stripProvinceSuffix = (norm: string): string =>
  norm.replace(/\s+province$/, '').trim();

const isDuplicatePart = (candidate: string, existingList: string[]): boolean => {
  const normCandidate = normalizeKey(candidate);
  if (!normCandidate) return true;
  const candNoProv = stripProvinceSuffix(normCandidate);

  for (const existing of existingList) {
    const normExisting = normalizeKey(existing);
    if (!normExisting) continue;
    if (normCandidate === normExisting) return true;

    const existingNoProv = stripProvinceSuffix(normExisting);
    if (
      candNoProv &&
      existingNoProv &&
      candNoProv === existingNoProv &&
      (normCandidate.endsWith(' province') || normExisting.endsWith(' province'))
    ) {
      return true;
    }

    // Avoid duplicating a standalone postal code already embedded in an existing segment
    if (/^[a-z0-9\s-]{3,12}$/i.test(candidate) && /\d/.test(candidate)) {
      const escaped = normCandidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(normExisting)) {
        return true;
      }
    }
  }

  return false;
};

const pushUnique = (target: string[], raw?: string | null, seen?: string[]): void => {
  const part = cleanPart(raw);
  if (!part || isPlaceholderValue(part)) return;
  const checkAgainst = seen ? [...seen, ...target] : target;
  if (!isDuplicatePart(part, checkAgainst)) {
    target.push(part);
  }
};

const matchesAnyField = (segment: string, fields: string[]): boolean => {
  const normSeg = normalizeKey(segment);
  if (!normSeg) return false;
  const segNoProv = stripProvinceSuffix(normSeg);
  return fields.some((field) => {
    const normField = normalizeKey(field);
    if (!normField) return false;
    if (normSeg === normField) return true;
    const fieldNoProv = stripProvinceSuffix(normField);
    return (
      Boolean(segNoProv) &&
      segNoProv === fieldNoProv &&
      (normSeg.endsWith(' province') || normField.endsWith(' province'))
    );
  });
};

/**
 * Formats available location fields into a single readable Address string,
 * ordered from most specific (street/barangay) to broadest (country),
 * removing duplicate location names and omitting unavailable values.
 */
export function formatCombinedAddress(input: AddressLike | null | undefined): string {
  if (!input) return '';

  const street = cleanPart(input.streetAddress);
  const barangay = cleanPart(input.barangayDistrict);
  const municipality = cleanPart(input.municipality);
  const city = cleanPart(input.city);
  const province = cleanPart(input.provinceState);
  const region = cleanPart(input.region);
  const postalCode = cleanPart(input.postalCode);
  const country = cleanPart(input.country);
  const fullAddress = cleanPart(input.fullAddress);

  const areaFields = [municipality, city, province, region].filter(
    (v) => v && !isPlaceholderValue(v)
  );
  const countryFields = country && !isPlaceholderValue(country) ? [country] : [];
  const postalFields = postalCode && !isPlaceholderValue(postalCode) ? [postalCode] : [];

  const localSegments: string[] = [];
  const broadExtraSegments: string[] = [];

  pushUnique(localSegments, street);
  pushUnique(localSegments, barangay);

  if (fullAddress && !isPlaceholderValue(fullAddress)) {
    const splitParts = fullAddress
      .split(',')
      .map((s) => cleanPart(s))
      .filter((s) => s && !isPlaceholderValue(s));

    let passedAreaBoundary = false;
    for (const seg of splitParts) {
      if (matchesAnyField(seg, countryFields)) {
        passedAreaBoundary = true;
        continue;
      }
      if (matchesAnyField(seg, postalFields)) {
        passedAreaBoundary = true;
        continue;
      }
      if (matchesAnyField(seg, areaFields)) {
        passedAreaBoundary = true;
        continue;
      }

      // Skip segment if it embeds a known province/city plus a postal code (e.g. "4322 Quezon")
      const segNorm = normalizeKey(seg);
      const containsAreaAndPostal =
        postalCode &&
        segNorm.includes(normalizeKey(postalCode)) &&
        areaFields.some((f) => segNorm.includes(normalizeKey(f)));

      if (containsAreaAndPostal) {
        passedAreaBoundary = true;
        continue;
      }

      if (passedAreaBoundary) {
        pushUnique(broadExtraSegments, seg, localSegments);
      } else {
        pushUnique(localSegments, seg, broadExtraSegments);
      }
    }
  }

  const result: string[] = [];
  for (const seg of localSegments) {
    pushUnique(result, seg);
  }

  pushUnique(result, municipality);
  pushUnique(result, city);
  pushUnique(result, province);
  pushUnique(result, region);

  for (const seg of broadExtraSegments) {
    pushUnique(result, seg);
  }

  pushUnique(result, postalCode);
  pushUnique(result, country);

  return result.join(', ');
}
