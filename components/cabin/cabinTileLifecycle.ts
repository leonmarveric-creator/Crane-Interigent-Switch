/** Skip work for tiles discarded while the offline cache was being read. */
export async function startCachedTile(options: {
  signal: AbortSignal;
  get: () => Promise<Blob | null>;
  start: (cached: Blob | null) => void;
  fail: (error: unknown) => void;
}): Promise<void> {
  try {
    const cached = await options.get();
    if (!options.signal.aborted) options.start(cached);
  } catch (error) {
    if (!options.signal.aborted) options.fail(error);
  }
}
