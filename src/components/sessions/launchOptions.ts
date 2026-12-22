function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// A machine summary may predate a pick. Use the created draft's launch evidence,
// including an explicitly unknown model. Older computers return just the pin.
export function createdLaunchOptions(result: Record<string, unknown> | null): unknown {
  const launch = record(result?.launchPresentation);
  if (launch) return launch.selectedOptions;
  const pin = record(record(record(result?.session)?.runtimeSettings)?.agentModelPin);
  if (typeof pin?.model !== 'string' || !pin.model.trim()) return undefined;
  const choice = (value: string) => ({ value, label: value, source: 'launch' });
  return {
    model: choice(pin.model),
    ...(typeof pin.effort === 'string' && pin.effort ? { effort: choice(pin.effort) } : {}),
  };
}
