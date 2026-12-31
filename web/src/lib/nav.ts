/** Only a path on this site may be a return address, never another host. */
export function safeNext(value: string | null, fallback: string): string {
  return value && /^\/(?![/\\])/.test(value) ? value : fallback;
}
