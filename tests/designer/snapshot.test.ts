import { describe, expect, it } from "vitest";
import type { AssetHandle, Id } from "../../src/contracts";
import { composeCoverFallback, projectPublicSnapshot } from "../../src/snapshot";

describe("projectPublicSnapshot", () => {
  it("strips private fields, hidden pieces, and empty collections", () => {
    const colVisible = "col-1" as Id;
    const colHiddenOnly = "col-2" as Id;

    const dirtySource = {
      id: "internal-portfolio-id" as Id,
      isDemo: true,
      deviceId: "secret-device-99",
      inviteCode: "ROOM-1234",
      trustMaterial: "private-pem-key",
      localPath: "/Users/artist/private/portfolio",
      title: "  River Notes  ",
      about: "  Field recordings and ink studies.  ",
      layout: "editorial" as const,
      colorMode: "dark" as const,
      accent: "#2C5282",
      coverAsset: "asset-cover" as AssetHandle,
      collections: [
        {
          id: colVisible,
          title: "Poems",
          description: "Short verse",
          internalNotes: "do-not-export",
        },
        {
          id: colHiddenOnly,
          title: "Private Drafts",
          description: "Unpublished",
        },
      ],
      pieces: [
        {
          id: "p-2" as Id,
          title: "Second Piece",
          collectionId: colVisible,
          kind: "text" as const,
          assetHandles: ["asset-2" as AssetHandle],
          description: "Second description",
          position: 2,
          visible: true,
          localPath: "/Users/artist/secret-second.txt",
          privateNote: "sensitive-note",
          textContent: "Full raw text should not leak if not in PublicPiece",
        },
        {
          id: "p-1" as Id,
          title: "First Piece",
          collectionId: colVisible,
          kind: "image" as const,
          assetHandles: ["asset-1" as AssetHandle],
          description: "First description",
          position: 1,
          visible: true,
          sha256: "deadbeef",
        },
        {
          id: "p-hidden" as Id,
          title: "Hidden Draft",
          collectionId: colHiddenOnly,
          kind: "text" as const,
          assetHandles: ["asset-hidden" as AssetHandle],
          description: "Never public",
          position: 0,
          visible: false,
        },
      ],
    };

    const snapshot = projectPublicSnapshot(dirtySource);

    expect(snapshot.snapshotVersion).toBe(1);
    expect(snapshot.portfolio).toEqual({
      title: "River Notes",
      about: "Field recordings and ink studies.",
      layout: "editorial",
      colorMode: "dark",
      accent: "#2c5282",
      cover: "asset-cover",
    });

    // Only colVisible remains, and pieces are sorted by position
    expect(snapshot.collections).toHaveLength(1);
    expect(snapshot.collections[0].id).toBe(colVisible);
    expect(snapshot.collections[0].pieces.map((p) => p.id)).toEqual(["p-1", "p-2"]);

    const serialized = JSON.stringify(snapshot);
    for (const forbidden of [
      "deviceId",
      "secret-device-99",
      "inviteCode",
      "ROOM-1234",
      "trustMaterial",
      "private-pem-key",
      "localPath",
      "/Users/artist",
      "privateNote",
      "sensitive-note",
      "internalNotes",
      "do-not-export",
      "isDemo",
      "Hidden Draft",
      "sha256",
      "deadbeef",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("projects only explicitly selectedPieceIds when provided", () => {
    const colId = "col-a" as Id;
    const snapshot = projectPublicSnapshot(
      {
        title: "Selected Works",
        about: "Curated",
        layout: "minimal-list",
        colorMode: "light",
        accent: "#a84f38",
        collections: [{ id: colId, title: "Works", description: "" }],
        pieces: [
          {
            id: "p1" as Id,
            title: "One",
            collectionId: colId,
            kind: "text",
            assetHandles: [],
            description: "First",
            position: 0,
            visible: true,
          },
          {
            id: "p2" as Id,
            title: "Two",
            collectionId: colId,
            kind: "text",
            assetHandles: [],
            description: "Second",
            position: 1,
            visible: true,
          },
        ],
      },
      { selectedPieceIds: ["p2" as Id] },
    );

    expect(snapshot.collections[0].pieces.map((p) => p.id)).toEqual(["p2"]);
  });

  it("sanitizes unsafe accent colors and produces composed cover fallback when cover is absent", () => {
    const snapshot = projectPublicSnapshot({
      title: "Studio Echoes",
      about: "",
      layout: "cinematic",
      colorMode: "dark",
      accent: "red; background: url(evil)",
      collections: [
        { id: "c1" as Id, title: "Audio", description: "" },
      ],
      pieces: [
        {
          id: "p1" as Id,
          title: "Rain",
          collectionId: "c1" as Id,
          kind: "audio",
          assetHandles: [],
          description: "Track",
          position: 0,
          visible: true,
        },
      ],
    });

    expect(snapshot.portfolio.accent).toBe("#a84f38");
    expect(snapshot.portfolio.cover).toBeUndefined();

    const fallback = composeCoverFallback(snapshot);
    expect(fallback).toEqual({
      kind: "composed",
      monogram: "SE",
      title: "Studio Echoes",
      subtitle: "1 work across 1 collection",
      accent: "#a84f38",
      colorMode: "dark",
      layout: "cinematic",
      collectionCount: 1,
      pieceCount: 1,
    });
  });
});
