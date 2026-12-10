import { useEffect, useId, useState } from 'react'
import { ArrowRight, Search } from 'lucide-react'
import { indangBarangays, indangBarangaySources } from '../../lib/oneindang/directory'

const linkClass = 'inline-flex min-h-11 items-center gap-2 rounded-sm font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

export function BarangayDirectory() {
  const [search, setSearch] = useState('')
  const [interactive, setInteractive] = useState(false)
  useEffect(() => setInteractive(true), [])
  const headingId = useId()
  const searchId = useId()
  const query = search.trim().replace(/\s+/g, ' ').toLowerCase()
  const barangays = indangBarangays.filter(({ name, psgc }) =>
    name.toLowerCase().includes(query) || psgc.includes(query),
  )

  return (
    <section aria-labelledby={headingId} className="space-y-5 text-foreground">
      <header className="space-y-2">
        <h2 id={headingId} className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Barangay directory
        </h2>
        <p className="max-w-[65ch] leading-relaxed">
          Browse all {indangBarangays.length} barangays in Indang, Cavite. The exercise uses Daine I and Buna Lejos I examples. It does not enroll either barangay.
        </p>
        <p className="text-sm font-semibold">Philippine Statistics Authority (PSA) and municipal confirmation pending.</p>
      </header>

      <div className="max-w-lg space-y-2">
        <label htmlFor={searchId} className="block text-sm font-semibold">
          Search by barangay name or PSGC code
        </label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-foreground" />
          <input
            id={searchId}
            type="search"
            disabled={!interactive}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-11 w-full rounded-md border border-input bg-card py-2 pr-3 pl-9 text-base text-card-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        </div>
      </div>

      <p role="status" className="text-sm text-foreground">
        {barangays.length === 0
          ? 'No matching barangays. Try a shorter name or check the PSGC code.'
          : `Showing ${barangays.length} of ${indangBarangays.length} barangays`}
      </p>

      {barangays.length > 0 && (
        <ul role="list" className="grid gap-2 sm:grid-cols-2">
          {barangays.map(({ psgc, name, exercise }) => (
            <li key={psgc} className="min-w-0 rounded-md border border-border bg-card px-4 py-3 text-card-foreground">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="font-bold">{name}</h3>
                <span className="rounded-sm bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">
                  {exercise ? 'Exercise' : 'Directory only'}
                </span>
              </div>
              <p className="mt-1 text-sm">PSGC <span className="font-mono tabular-nums">{psgc}</span></p>
              {exercise && (
                <a href="#requests" className={`mt-2 ${linkClass}`} aria-label={`View exercise requests for ${name}`}>
                  View exercise requests <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <footer className="flex flex-wrap items-center gap-x-4 border-t border-border pt-2 text-sm">
        <span>Roster sources:</span>
        <a href={indangBarangaySources.psgcMirror} className={linkClass}>PSGC mirror</a>
        <a href={indangBarangaySources.philAtlas} className={linkClass}>PhilAtlas</a>
      </footer>
    </section>
  )
}
