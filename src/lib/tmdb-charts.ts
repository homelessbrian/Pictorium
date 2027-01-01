export type ChartType = "movie" | "series"
export type Ranking = "day" | "week" | "best"
export type Group = "genre" | "decade"
export interface Chart {
  type: ChartType
  ranking: Ranking
  group?: Group
  id: string
}

// Movie and TV genres have separate TMDB vocabularies.
const types = ["movie", "series"] as const
const groups = ["genre", "decade"] as const
const rankings = ["day", "week", "best"] as const
export const charts: Chart[] = []
for (const ranking of rankings) {
  if (ranking !== "best") {
    for (const type of types) charts.push({ type, ranking, id: `pictorium-tmdb-${ranking}-${type}` })
  }
  for (const group of groups) {
    for (const type of types) charts.push({ type, ranking, group, id: `pictorium-tmdb-${ranking}-${group}-${type}` })
  }
}

export function decades(type: ChartType, year: number) {
  const values: string[] = []
  for (let y = year - year % 10; y >= (type === "movie" ? 1870 : 1920); y -= 10) {
    values.push(`${y}–${y + 9}`)
  }
  return values
}

export interface ChartItem {
  id: number
  title?: string
  name?: string
  first_air_date?: string | null
  release_date?: string | null
  adult?: boolean
  genre_ids?: number[]
  overview?: string | null
  backdrop_path?: string | null
}

export interface ChartFilter {
  genre?: number
  decade?: number
}

export function chartFilter(chart: Chart, option: string | undefined,
  genres: { id: number; name: string }[], today: string): ChartFilter | null {
  if (!chart.group) return {}
  if (!option) return null
  if (chart.group === "decade") {
    return decades(chart.type, Number(today.slice(0, 4))).includes(option)
      ? { decade: Number(option.slice(0, 4)) } : null
  }
  const match = genres.find(g => g.name === option)
  return match ? { genre: match.id } : null
}

export function chartPath(chart: Chart, filter: ChartFilter, today: string, page: number, language: string) {
  const media = chart.type === "movie" ? "movie" : "tv"
  const query = new URLSearchParams({ language, page: String(page) })
  if (chart.ranking !== "best") return `/trending/${media}/${chart.ranking}?${query}`
  const date = media === "movie" ? "primary_release_date" : "first_air_date"
  query.set("sort_by", "vote_average.desc")
  query.set("vote_count.gte", "100")
  query.set("include_adult", "false")
  query.set(date + ".lte", today)
  if (filter.genre) query.set("with_genres", String(filter.genre))
  if (filter.decade) {
    query.set(date + ".gte", filter.decade + "-01-01")
    const end = (filter.decade + 9) + "-12-31"
    if (end < today) query.set(date + ".lte", end)
  }
  return `/discover/${media}?${query}`
}

export const chartLimit = 50

export function homeReleased(results: { release_dates: { type: number; release_date: string }[] }[], today: string) {
  return results.some(country => country.release_dates.some(({ type, release_date }) => {
    const date = release_date.split("T")[0]
    return (type === 4 || type === 5) && date <= today && Number.isFinite(Date.parse(release_date)) &&
      new Date(release_date).toISOString().slice(0, 10) === date
  }))
}

// Apply dates again locally. TMDB trending includes upcoming releases.
// Filter before pagination so skipped titles never leave holes or duplicate rows.
export async function chartWindow(chart: Chart, filter: ChartFilter, today: string, skip: number,
  load: (page: number) => Promise<{ results: ChartItem[]; total_pages: number }>,
  available: (id: number) => Promise<boolean>) {
  if (!Number.isInteger(skip) || skip < 0 || skip >= chartLimit) return []
  const end = chartLimit
  const rows = new Map<number, ChartItem>()
  let pages = 1
  const released = new Set<number>()
  for (let page = 1; page <= pages && rows.size < end && released.size < 500;) {
    const batch = []
    for (let i = 0; i < 4 && page <= pages; i++) batch.push(load(page++))
    for (const result of await Promise.all(batch)) {
      // Allow extra pages to replace unreleased entries. Bound the work even
      // if TMDB returns unusually sparse results or repeats the same page.
      pages = Math.min(50, result.total_pages)
      const items: ChartItem[] = []
      for (const row of result.results) {
        const date = chart.type === "movie" ? row.release_date : row.first_air_date
        if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today ||
          !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) continue
        if (row.adult || !Number.isSafeInteger(row.id) || row.id <= 0 || !(row.title || row.name)) continue
        // Every trending subgroup draws from the same first 500 released titles.
        if (released.size >= 500) break
        const seen = released.has(row.id)
        released.add(row.id)
        if (filter.genre && !row.genre_ids?.includes(filter.genre)) continue
        if (filter.decade && Math.floor(Number(date.slice(0, 4)) / 10) * 10 !== filter.decade) continue
        if (!seen) items.push(row)
      }
      for (let i = 0; i < items.length && rows.size < end; i += 6) {
        const chunk = items.slice(i, i + 6)
        const keep = await Promise.all(chunk.map(row => chart.type === "series" || available(row.id)))
        chunk.forEach((row, index) => {
          if (keep[index]) rows.set(row.id, row)
        })
      }
      if (rows.size >= end) break
      if (released.size >= 500) break
    }
  }
  return [...rows.values()].slice(skip, end)
}
