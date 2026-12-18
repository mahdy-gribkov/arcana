/** The one object guard for parsed JSON or YAML: a plain key-value mapping, not null and not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const VALID_SLUG = /^[a-zA-Z0-9]([a-zA-Z0-9._-]*[a-zA-Z0-9])?$/;
const MAX_SLUG_LENGTH = 128;

export function validateSlug(value: string, label: string): void {
  if (value.length > MAX_SLUG_LENGTH) {
    throw new Error(
      `Invalid ${label}: "${value.slice(0, 20)}..." exceeds max length of ${MAX_SLUG_LENGTH} characters.`,
    );
  }
  if (!VALID_SLUG.test(value)) {
    throw new Error(`Invalid ${label}: "${value}". Only letters, numbers, hyphens, dots, underscores allowed.`);
  }
}

/** owner/repo (e.g. "mahdy-gribkov/arcana"), each part held to the validateSlug rule. */
export function isRepoSlug(value: string): boolean {
  const parts = value.split("/");
  return parts.length === 2 && parts.every((part) => part.length <= MAX_SLUG_LENGTH && VALID_SLUG.test(part));
}
