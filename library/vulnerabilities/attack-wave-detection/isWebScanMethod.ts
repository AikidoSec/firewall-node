const methods = new Set<string>([
  "BADMETHOD",
  "BADHTTPMETHOD",
  "BADDATA",
  "BADMTHD",
  "BDMTHD",
]);

export function getWebScanMethodPattern(method: string): string | undefined {
  const upper = method.toUpperCase();
  return methods.has(upper) ? upper : undefined;
}
