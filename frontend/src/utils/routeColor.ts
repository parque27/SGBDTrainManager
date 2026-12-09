export function normalizeRouteColor(value?: string | null): string | null {
  const color = value?.trim().replace(/^#/, '') ?? ''
  return /^[\da-f]{6}$/i.test(color) ? `#${color}` : null
}
