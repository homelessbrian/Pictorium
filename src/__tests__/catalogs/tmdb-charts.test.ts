import { describe, expect, it } from "vitest"
import { charts, chartFilter, chartPath, chartWindow, decades, type ChartItem } from "@/lib/tmdb-charts"

const today = "2026-06-07"
const movie = charts[0]
const tv = charts[1]
const load = (results: ChartItem[]) => async () => ({ total_pages: 1, results })

describe("TMDB charts", () => {
  it("exposes both time windows and all-time filters per media type", () => {
    expect(new Set(charts.map(c => c.id)).size).toBe(16)
    expect(chartPath(movie, {}, today, 1, "en")).toContain("/trending/movie/day?")
    expect(chartPath({ ...tv, ranking: "week" }, {}, today, 2, "en")).toContain("/trending/tv/week?")
    expect(decades("movie", 2026)[0]).toBe("2020–2029")
    expect(chartFilter({ ...movie, group: "genre" }, "Drama", [{id:18,name:"Drama"}], today)).toEqual({genre:18})
    expect(chartFilter({ ...tv, group: "decade" }, "2030–2039", [], today)).toBeNull()
  })
  it("caps discovery at today and ranks by votes within the selected period", () => {
    const path = chartPath({ ...tv, ranking: "best" }, { decade: 2020 }, today, 1, "en")
    expect(path).toContain("first_air_date.lte=" + today)
    expect(path).toContain("first_air_date.gte=2020-01-01")
    expect(path).toContain("sort_by=vote_average.desc")
    expect(path).toContain("vote_count.gte=100")
  })
  it("excludes future, undated and invalid films and unaired series", async () => {
    const rows = [null, "", "2026-02-30", "2026-06-08", today].map((date,i) =>
      ({id:i+1,title:"Sample",release_date:date,first_air_date:date}))
    for (const chart of [movie,tv]) {
      expect(await chartWindow(chart, {}, today, 0, load(rows))).toEqual([rows[4]])
    }
  })
  it("filters within the chart while preserving order and eliminating duplicates", async () => {
    const a = {id:8,title:"A",release_date:"1984-01-01",genre_ids:[18]}
    const b = {...a,id:1}
    expect(await chartWindow(movie, {genre:18,decade:1980}, today, 0, load([
      a,a,{...b,genre_ids:[]},{...b,release_date:"1979-01-01"},b,
    ]))).toEqual([a,b])
  })
  it("replaces unreleased entries beyond page 25 before grouping", async () => {
    const page = async (p: number) => ({ total_pages: 40, results: Array.from({length:20}, (_,i) => ({
      id:(p-1)*20+i+1, title:"Sample", release_date:i < 5 ? "2030-01-01" : today, genre_ids:[18],
    })) })
    const rows = await chartWindow(movie, {genre:18}, today, 400, page)
    expect(rows).toHaveLength(100)
    expect(rows[99].id).toBe(670)
  })
  it("paginates after filtering and stops at 500", async () => {
    const page = async (p:number) => ({total_pages:100,results:Array.from({length:20},
      (_,i)=>({id:(p-1)*20+i+1,title:"Sample",release_date:today}))})
    expect((await chartWindow(movie, {}, today, 100, page))[0].id).toBe(101)
    expect((await chartWindow(movie, {}, today, 499, page)).map(r=>r.id)).toEqual([500])
    expect(await chartWindow(movie, {}, today, 500, page)).toEqual([])
  })
})
