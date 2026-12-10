export function createVoiceCache<T extends Pick<AudioBuffer, 'length' | 'numberOfChannels'>>(
  loader: (key: string) => Promise<T | null>,
  options: { maxBytes: number; maxEntries: number },
): { load(key: string): Promise<T | null> };
