import { describe, expect, it } from "vitest"
import { charts, homeReleased, chartFilter, chartPath, chartWindow, decades, type ChartItem } from "@/lib/tmdb-charts"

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
      expect(await chartWindow(chart, {}, today, 0, load(rows), async () => true)).toEqual([rows[4]])
    }
  })
  it("filters within the chart while preserving order and eliminating duplicates", async () => {
    const a = {id:8,title:"A",release_date:"1984-01-01",genre_ids:[18]}
    const b = {...a,id:1}
    expect(await chartWindow(movie, {genre:18,decade:1980}, today, 0, load([
      a,a,{...b,id:3,genre_ids:[]},{...b,id:4,release_date:"1979-01-01"},b,
    ]), async () => true)).toEqual([a,b])
  })
  it("only accepts dated digital or physical releases", () => {
    const check = (type: number, date = today) =>
      homeReleased([{release_dates:[{type,release_date:date}]}], today)
    expect([1,2,3,4,5,6].map(t => check(t))).toEqual([false,false,false,true,true,false])
    expect(check(4, today + "T00:00:00.000Z")).toBe(true)
    expect(check(5, "2026-06-08")).toBe(false)
    expect(check(4, "2026-02-30")).toBe(false)
    expect(homeReleased([], today)).toBe(false)
  })
  it("fills 50 in source order after checking availability, then applies skip", async () => {
    const page = async (p:number) => ({total_pages:100,results:Array.from({length:20},
      (_,i)=>({id:(p-1)*20+i+1,title:"Sample",release_date:today}))})
    const run = (skip:number) => chartWindow(movie, {}, today, skip, page, async id => id%2 === 0)
    expect((await run(0)).map(r=>r.id)).toEqual(Array.from({length:50},(_,i)=>2*i+2))
    expect((await run(49)).map(r=>r.id)).toEqual([100])
    expect(await run(50)).toEqual([])
  })
})
