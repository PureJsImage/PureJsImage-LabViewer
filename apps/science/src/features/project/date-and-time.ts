/** "1 Jan 2027, 05:18", in the way of the browser. */
export function dateAndTime(iso: string): string {
  const time = Date.parse(iso)
  return Number.isNaN(time)
    ? iso
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time)
}
