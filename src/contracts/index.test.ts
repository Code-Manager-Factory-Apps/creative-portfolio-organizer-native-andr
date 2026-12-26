import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION, type FixtureRoundTrip, type PublicSnapshot } from "./index";

const fixture: FixtureRoundTrip = {
  version: 1,
  fixture: {
    snapshotVersion: 1,
    portfolio: { title: "Field notes", about: "Selected work", layout: "editorial", colorMode: "light", accent: "#a84f38" },
    collections: [],
  },
};

describe("public bridge contract", () => {
  it("keeps fixture version aligned with contract version", () => {
    expect(fixture.version).toBe(CONTRACT_VERSION);
  });

  it("round-trips the public snapshot shape without private fields", () => {
    const snapshot: PublicSnapshot = JSON.parse(JSON.stringify(fixture.fixture)) as PublicSnapshot;
    expect(snapshot).toEqual(fixture.fixture);
    expect("deviceId" in snapshot).toBe(false);
  });
});
