import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { OsmService } from "./osm";

const way = {
  type: "way",
  geometry: [
    { lon: 6.5, lat: 46.1 },
    { lon: 6.6, lat: 46.2 },
  ],
};
const line = {
  type: "LineString",
  coordinates: [
    [6.5, 46.1],
    [6.6, 46.2],
  ],
};
const response = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });

describe("OsmService.findWaysInBbox", () => {
  const fetchMock = jest.fn<typeof fetch>();
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
  });
  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = realFetch;
  });

  it("réessaie quand Overpass est saturé ou renvoie un résultat interrompu", async () => {
    fetchMock
      .mockResolvedValueOnce(response(504))
      .mockResolvedValueOnce(
        response(200, { elements: [], remark: "runtime error: timed out" }),
      )
      .mockResolvedValueOnce(response(200, { elements: [way] }));

    const result = OsmService.findWaysInBbox([6, 46, 7, 47]);
    await jest.runAllTimersAsync();

    expect(await result).toEqual([line]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("échoue si Overpass reste indisponible", async () => {
    fetchMock.mockImplementation(async () => response(502));

    const result = expect(
      OsmService.findWaysInBbox([6, 46, 7, 47]),
    ).rejects.toThrow("502");
    await jest.runAllTimersAsync();

    await result;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
