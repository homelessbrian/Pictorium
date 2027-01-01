import type { NextRequest } from "next/server"
import { charts, decades } from "@/lib/tmdb-charts"
import { chartLabels } from "@/lib/tmdb-chart-labels"
import { getServerDefaultsChecked } from "@/lib/server-defaults"
import { getGenreList, resolveRouteApiKey } from "@/lib/tmdb"
import { pickSavedUiLang } from "@/lib/regions"
import { rateLimit, rateLimitKey, rateLimitResponse } from "@/lib/rate-limit"

export async function GET(req: NextRequest) {
  const limit = await rateLimit(rateLimitKey(req), "catalog")
  if (!limit.ok) return rateLimitResponse(limit.retAfter)
  const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" }
  try {
    const lang = pickSavedUiLang((await getServerDefaultsChecked()).lang) ?? "en"
    const labels = chartLabels[lang.split("-")[0]] ?? chartLabels.en
    const key = await resolveRouteApiKey(req)
    const [movie, series] = await Promise.all([getGenreList("movie", lang, key), getGenreList("tv", lang, key)])
    const genres = { movie, series }
    const catalogs = charts.map(({ id, type, ranking, group }) => {
      const kind = type === "movie" ? 0 : 1
      const title = ranking === "day" ? labels[kind]
        : labels[ranking === "week" ? 2 : 3] + " · " + labels[6 + kind]
      const name = group ? labels[group === "genre" ? 4 : 5] + " · " + title : title
      const options = group === "genre" ? genres[type].genres.map(g => g.name)
        : decades(type, new Date().getUTCFullYear())
      const extra = group ? [{ name: "genre", isRequired: true, options }] : []
      return { id, name, type, showInHome: !group && ranking === "day",
        extra: [...extra, { name: "skip", isRequired: false }] }
    })
    return Response.json({
      id: "org.pictorium.tmdb.charts", version: "1.0.0", name: "Pictorium · TMDB",
      types: ["movie", "series"], resources: ["catalog", { name: "meta", types: ["movie","series"], idPrefixes: ["tmdb:"] }],
      catalogs,
    }, { headers })
  } catch {
    return Response.json({ error: "TMDB" }, { status: 503, headers })
  }
}
