import type { NextRequest } from "next/server"
import { chartFilter, chartLimit, homeReleased, charts, chartWindow } from "@/lib/tmdb-charts"
import { getServerDefaultsChecked } from "@/lib/server-defaults"
import { getChartPage, getReleaseDates, getGenreList, resolveRouteApiKey, posterUrlOriginal } from "@/lib/tmdb"
import { getRegionDef, normalizeRegion, pickSavedUiLang } from "@/lib/regions"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"
import { catalogResponse, parseCatalogExtra } from "@/lib/catalog-handler/request"
import { buildPosterRowContext, buildPosterRowUrls } from "@/lib/catalog-handler/poster-rows"
import { withMovieCatalogHints } from "@/lib/catalog-handler/meta"

export const maxDuration = 60

type Params = { type: string; id: string; extra?: string[] }

export async function GET(req: NextRequest, { params }: { params: Promise<Params> }) {
  const limit = await rateLimit(rateLimitKey(req), "catalog")
  if (!limit.ok) return rateLimitResponse(limit.retAfter)
  const { type, id, extra } = await params
  const chart = charts.find(c => c.type === type && c.id === id.replace(/\.json$/, ""))
  if (!chart) return catalogResponse({ metas: [] }, 404)
  const { genre, skip = 0 } = parseCatalogExtra(extra, req.nextUrl.searchParams)
  if (skip >= chartLimit) return catalogResponse({ metas: [] })
  try {
    const defaults = await getServerDefaultsChecked()
    const lang = pickSavedUiLang(defaults.lang) ?? "en"
    const region = getRegionDef(normalizeRegion(defaults.region))
    const key = await resolveRouteApiKey(req)
    if (!key) return catalogResponse({ metas: [] }, 503)
    const today = new Date().toISOString().slice(0, 10)
    const { genres } = await getGenreList(type === "movie" ? "movie" : "tv", lang, key)
    const filter = chartFilter(chart, genre, genres, today)
    if (!filter) return catalogResponse({ metas: [] })
    const rows = await chartWindow(chart, filter, today, skip,
      page => getChartPage(chart, filter, today, page, lang, key),
      async id => homeReleased((await getReleaseDates("movie", id, key, undefined, 5000)).results, today))
    if (!rows.length) return catalogResponse({ metas: [] })
    const ctx = await buildPosterRowContext({
      req, effectiveDefaults: defaults, userConfig: null, configParam: null, scopedUser: null,
      userParam: null, posterLang: lang, posterRegion: region.code, catalogId: chart.id, seasonalTheme: null,
    })
    const portrait = { ...ctx, explicitShape: "poster" as const }
    const metas = await Promise.all(rows.map(async (item, index) => {
      const { poster } = await buildPosterRowUrls(portrait, chart.type, item.id, null, skip + index + 1)
      const date = type === "movie" ? item.release_date : item.first_air_date
      return {
        id: "tmdb:" + item.id, type, name: item.title || item.name || "",
        poster, posterShape: "poster", description: item.overview ?? undefined,
        releaseInfo: date?.slice(0, 4),
        background: item.backdrop_path ? posterUrlOriginal(item.backdrop_path) : undefined,
        genres: genres.filter(g => item.genre_ids?.includes(g.id)).map(g => g.name),
      }
    }))
    return catalogResponse({ metas: withMovieCatalogHints(metas, chart.type) })
  } catch {
    return catalogResponse({ metas: [] }, 503, { "Retry-After": "30" })
  }
}
