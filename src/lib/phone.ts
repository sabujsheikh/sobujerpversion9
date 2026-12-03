const BENGALI_TO_ASCII_DIGITS: Record<string, string> = {
  '\u09E6': '0',
  '\u09E7': '1',
  '\u09E8': '2',
  '\u09E9': '3',
  '\u09EA': '4',
  '\u09EB': '5',
  '\u09EC': '6',
  '\u09ED': '7',
  '\u09EE': '8',
  '\u09EF': '9',
};

const BD_PHONE_CANONICAL_REGEX = /^01[3-9]\d{8}$/;

// Matches Bangladeshi mobile numbers across international (+880/880/00880/(+880)),
// redundant-zero (+880 01...), local (01X, (015)...), space/hyphen/dot-separated,
// and Bengali numeral formats (after converting Bengali digits to ASCII).
const BD_PHONE_IN_TEXT_REGEX =
  /(?<![a-zA-Z\d])(?:\(\s*(?:\+?880|00880)\s*\)|(?:\+?880|00880))[\s\-.]*0?1[3-9](?:[\s\-.]*\d){8}(?![a-zA-Z\d])|(?<![a-zA-Z\d])\(\s*01[3-9]\s*\)[\s\-.]*(?:\d[\s\-.]*){7}\d(?![a-zA-Z\d])|(?<![a-zA-Z\d])01[3-9](?:[\s\-.]*\d){8}(?![a-zA-Z\d])/;

export function convertBengaliDigits(input: string): string {
  return String(input || '').replace(
    /[\u09E6-\u09EF]/g,
    ch => BENGALI_TO_ASCII_DIGITS[ch] ?? ch
  );
}

/**
 * Strips allowed phone formatting characters (spaces, hyphens, dashes, dots,
 * parentheses, and a single leading '+'), converts Bengali digits to ASCII,
 * and normalizes +880 / 880 / 00880 / redundant-0 prefixes into local 01XXXXXXXXX.
 *
 * Returns empty string if input is blank or contains non-phone characters.
 */
export function normalizeBdPhone(raw: string): string {
  const ascii = convertBengaliDigits(raw).trim();
  if (!ascii) return '';

  // Remove invisible zero-width chars and common phone separators
  const strippedSeparators = ascii.replace(/[\s\u00A0\u200B-\u200D\uFEFF\-–—().]/g, '');
  if (!strippedSeparators) return '';

  const withoutPlus = strippedSeparators.startsWith('+')
    ? strippedSeparators.slice(1)
    : strippedSeparators;

  if (!/^\d+$/.test(withoutPlus)) {
    return '';
  }

  let digits = withoutPlus;
  if (digits.startsWith('00880')) {
    const rest = digits.slice(5);
    if (rest.startsWith('01')) {
      digits = rest;
    } else if (rest.startsWith('1')) {
      digits = `0${rest}`;
    } else {
      digits = rest;
    }
  } else if (digits.startsWith('880')) {
    const rest = digits.slice(3);
    if (rest.startsWith('01')) {
      digits = rest;
    } else if (rest.startsWith('1')) {
      digits = `0${rest}`;
    } else {
      digits = rest;
    }
  }

  return digits;
}

/**
 * Returns true strictly for a valid 11-digit Bangladeshi mobile number:
 * 01 + operator digit (3..9) + 8 subscriber digits.
 */
export function isValidBdPhone(raw: string): boolean {
  const normalized = normalizeBdPhone(raw);
  return BD_PHONE_CANONICAL_REGEX.test(normalized);
}

/**
 * Returns a user-facing validation error if invalid, or null if valid (or blank when optional).
 */
export function getBdPhoneValidationError(
  raw: string,
  options: { required?: boolean } = {}
): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return options.required ? 'Mobile number is required (11 digits, e.g. 01711-123456).' : null;
  }

  const normalized = normalizeBdPhone(trimmed);
  if (!normalized) {
    return 'Enter a valid 11-digit Bangladeshi mobile number (013–019; supports +880 & বাংলা).';
  }
  if (normalized.length !== 11) {
    return `Mobile number must be exactly 11 digits (currently ${normalized.length} digits).`;
  }
  if (!BD_PHONE_CANONICAL_REGEX.test(normalized)) {
    return 'Mobile number must start with a valid BD operator code (013–019).';
  }
  return null;
}

/**
 * Extracts and normalizes the first valid Bangladeshi mobile number found in free-form text.
 */
export function extractBdPhoneFromText(text: string): string {
  const ascii = convertBengaliDigits(text);
  const match = ascii.match(BD_PHONE_IN_TEXT_REGEX);
  if (!match) return '';
  const normalized = normalizeBdPhone(match[0]);
  return BD_PHONE_CANONICAL_REGEX.test(normalized) ? normalized : '';
}
