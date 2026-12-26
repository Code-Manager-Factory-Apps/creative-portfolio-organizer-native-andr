// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { suggestLayout } from "../../src/designer/layoutSuggestion";
import { renderShowcase, type PublicSnapshot } from "../../src/showcase";

const snapshot: PublicSnapshot = {
  snapshotVersion: 1,
  portfolio: {
    title: "Three Small Works",
    about: "A mixed selection made for offline review.",
    layout: "minimal-list",
    colorMode: "light",
    accent: "#a84f38",
  },
  collections: [{
    id: "collection",
    title: "Selected work",
    description: "A few recent pieces.",
    pieces: [
      { id: "image", title: "Cedar Study", kind: "image", description: "A square study in green ink.", position: 0, assets: ["image-asset"] },
      { id: "poem", title: "Night Ferry", kind: "text", description: "Four lines about the last crossing.", position: 1, assets: ["poem-asset"] },
      { id: "audio", title: "Rain on Tin", kind: "audio", description: "A 1:14 field recording.", position: 2, assets: ["audio-asset"] },
    ],
  }],
};

describe("combined release acceptance smoke", () => {
  it("suggests a usable mixed-work layout and renders each portfolio layout from local data", async () => {
    expect(suggestLayout(snapshot.collections[0].pieces).layout).toBe("minimal-list");
    const host = document.createElement("main");
    const controller = renderShowcase(host, { snapshot, resolveAsset: () => null });
    for (const layout of ["editorial", "gallery-grid", "minimal-list", "cinematic"] as const) {
      controller.setLayout(layout);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(host.querySelector(".sc-root")?.getAttribute("data-layout")).toBe(layout);
      expect(host.textContent).toContain("Three Small Works");
      expect(host.textContent).toContain("Rain on Tin");
    }
    controller.unmount();
  });
});
