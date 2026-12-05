/** Label and value pairs (`[[label, value]]`) in a responsive grid; empty values are left out. */
export function DetailList({ items }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
      {items
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="grid content-start gap-1">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-medium whitespace-pre-line">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
