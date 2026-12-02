import { isNonEmptyString } from './json';

// What is wrong with `value`, a contribution's `field` that must be a non-empty string holding `placeholder` exactly
// once with text before it; empty when nothing is. Each reason leads with `<field>: `.
export function placeholderReasons(
  field: string,
  value: unknown,
  placeholder: string,
): string[] {
  if (!isNonEmptyString(value)) {
    return [`${field}: not a non-empty string`];
  }
  const parts = value.split(placeholder);
  const placeholderCount = parts.length - 1;
  const reasons =
    placeholderCount === 1
      ? []
      : [`${field}: holds ${placeholder} ${placeholderCount} times, not once`];
  const hasTextBefore = parts[0].trim() !== '';
  if (placeholderCount > 0 && !hasTextBefore) {
    reasons.push(`${field}: has no text before ${placeholder}`);
  }
  return reasons;
}
