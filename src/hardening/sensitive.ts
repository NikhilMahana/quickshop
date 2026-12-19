const SENSITIVE_KEY = /^(api[-_]?key|private[-_]?key|pan|cvc|cvv|secret|sessionid)$/i;

export function assertNoSensitiveFields(value: unknown, path = "response"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSensitiveFields(item, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) {
      throw new Error(`Sensitive field blocked at ${path}.${key}`);
    }
    assertNoSensitiveFields(nested, `${path}.${key}`);
  }
}