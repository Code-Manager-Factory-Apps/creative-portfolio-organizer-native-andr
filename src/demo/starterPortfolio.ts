import type { AssetHandle, Id } from "../contracts";
import type { StudioPiece, StudioPortfolio } from "../studio/types";
import {
  createOriginalAudioDataUrl,
  DESK_POEM_TEXT,
  KILN_STUDY_ART_URL,
  RAIN_POEM_TEXT,
  SALT_MARSH_ART_URL,
} from "./assets";

export const DEMO_PORTFOLIO_ID = "demo-starter-portfolio" as Id;

const COL_VERSE = "demo-col-verse" as Id;
const COL_VISUAL = "demo-col-visual" as Id;
const COL_AUDIO = "demo-col-audio" as Id;

export function createStarterPortfolio(): StudioPortfolio {
  const marshAsset = "demo-asset-marsh" as AssetHandle;
  const kilnAsset = "demo-asset-kiln" as AssetHandle;
  const rainPoemAsset = "demo-asset-rain-poem" as AssetHandle;
  const deskPoemAsset = "demo-asset-desk-poem" as AssetHandle;
  const chimeAudioAsset = "demo-asset-chime-audio" as AssetHandle;

  const pieces: StudioPiece[] = [
    {
      id: "demo-piece-rain-poem" as Id,
      title: "Rain on the Zinc Roof",
      collectionId: COL_VERSE,
      kind: "text",
      assetHandles: [rainPoemAsset],
      description: "Three-stanza poem written during an autumn squall, preserving line breaks.",
      position: 0,
      visible: true,
      textContent: RAIN_POEM_TEXT,
    },
    {
      id: "demo-piece-salt-marsh" as Id,
      title: "Salt Marsh at Low Tide",
      collectionId: COL_VISUAL,
      kind: "image",
      assetHandles: [marshAsset],
      description: "Layered vector landscape study in ochre, slate, and marsh reed tones.",
      position: 1,
      visible: true,
    },
    {
      id: "demo-piece-kiln-study" as Id,
      title: "Kiln Study IV",
      collectionId: COL_VISUAL,
      kind: "image",
      assetHandles: [kilnAsset],
      description: "Minimalist terracotta vessel study balancing warm glaze against plaster shadow.",
      position: 2,
      visible: true,
    },
    {
      id: "demo-piece-desk-poem" as Id,
      title: "Inventory of a Quiet Desk",
      collectionId: COL_VERSE,
      kind: "text",
      assetHandles: [deskPoemAsset],
      description: "Two-stanza observation of everyday studio objects in midday light.",
      position: 3,
      visible: true,
      textContent: DESK_POEM_TEXT,
    },
    {
      id: "demo-piece-porch-chime" as Id,
      title: "Porch Chime Sketch",
      collectionId: COL_AUDIO,
      kind: "audio",
      assetHandles: [chimeAudioAsset],
      description: "Porch Chime Sketch is a 0:03 harmonic study from Field Audio.",
      position: 4,
      visible: true,
      durationSeconds: 3,
    },
  ];

  return {
    id: DEMO_PORTFOLIO_ID,
    isDemo: true,
    title: "Field & Kiln (Sample)",
    about: "A starter portfolio with original verse, visual studies, and a short recording. Remove it anytime—your own work stays separate.",
    layout: "editorial",
    colorMode: "light",
    accent: "#a84f38",
    coverAsset: marshAsset,
    collections: [
      {
        id: COL_VERSE,
        title: "Verse",
        description: "Short poems and notebook drafts.",
        pieceIds: ["demo-piece-rain-poem" as Id, "demo-piece-desk-poem" as Id],
      },
      {
        id: COL_VISUAL,
        title: "Visual Studies",
        description: "Digital studies in muted earth tones.",
        pieceIds: ["demo-piece-salt-marsh" as Id, "demo-piece-kiln-study" as Id],
      },
      {
        id: COL_AUDIO,
        title: "Field Audio",
        description: "Short sketches and harmonic tests.",
        pieceIds: ["demo-piece-porch-chime" as Id],
      },
    ],
    pieces,
    assets: {
      [marshAsset]: {
        handle: marshAsset,
        mediaType: "image/svg+xml",
        url: SALT_MARSH_ART_URL,
        alt: "Salt Marsh at Low Tide, layered landscape in ochre and sage",
      },
      [kilnAsset]: {
        handle: kilnAsset,
        mediaType: "image/svg+xml",
        url: KILN_STUDY_ART_URL,
        alt: "Kiln Study IV, terracotta vessel against warm plaster",
      },
      [rainPoemAsset]: {
        handle: rainPoemAsset,
        mediaType: "text/plain",
        url: "",
      },
      [deskPoemAsset]: {
        handle: deskPoemAsset,
        mediaType: "text/plain",
        url: "",
      },
      [chimeAudioAsset]: {
        handle: chimeAudioAsset,
        mediaType: "audio/wav",
        url: createOriginalAudioDataUrl(),
        alt: "Porch Chime Sketch audio recording",
      },
    },
  };
}
