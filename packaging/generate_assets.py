#!/usr/bin/env python3
"""
Deterministic, offline asset generator for Portfolio Studio (studio.portfolio.creative).
Generates desktop icons (PNG, ICO, ICNS, Store logos), Android mipmaps & adaptive layers,
Apple AppIcon.appiconset & LaunchLogo, and macOS/Windows installer artwork.
"""

from pathlib import Path
import struct
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent

# Brand palette
WARM_PAPER = (244, 240, 232, 255)
WARM_PAPER_LIGHT = (247, 244, 237, 255)
WARM_PAPER_DARK = (231, 224, 211, 255)
SAND_BORDER = (216, 208, 194, 255)
BACK_FOLIO = (220, 212, 198, 255)
CHARCOAL = (30, 29, 27, 255)
MUTED_STONE = (140, 133, 123, 255)
TERRACOTTA = (184, 90, 58, 255)
TRANSPARENT = (0, 0, 0, 0)


def draw_folio_emblem(draw: ImageDraw.ImageDraw, size: int, offset_x: float = 0, offset_y: float = 0, scale: float = 1.0, monochrome: bool = False) -> None:
    """Draw the Portfolio Studio folio mark at arbitrary scale."""
    def sx(v: float) -> float:
        return offset_x + (v / 1024.0) * size * scale

    def sy(v: float) -> float:
        return offset_y + (v / 1024.0) * size * scale

    def sr(v: float) -> float:
        return max(1.0, (v / 1024.0) * size * scale)

    fg_main = (0, 0, 0, 255) if monochrome else CHARCOAL
    fg_accent = (0, 0, 0, 255) if monochrome else TERRACOTTA
    fg_paper = (0, 0, 0, 0) if monochrome else WARM_PAPER
    fg_muted = (0, 0, 0, 255) if monochrome else MUTED_STONE

    if not monochrome:
        # Back folio sheet
        draw.rounded_rectangle(
            [sx(244), sy(196), sx(780), sy(828)],
            radius=sr(48),
            fill=BACK_FOLIO,
        )

    # Primary charcoal folio
    draw.rounded_rectangle(
        [sx(212), sy(228), sx(748), sy(828)],
        radius=sr(48),
        fill=fg_main,
    )

    if not monochrome:
        # Inner showcase mat
        draw.rounded_rectangle(
            [sx(276), sy(292), sx(684), sy(624)],
            radius=sr(28),
            fill=fg_paper,
        )
        # Sun / creative plate dot
        cx, cy, r = sx(372), sy(392), sr(44)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fg_accent)
        # Landscape ridge
        draw.polygon(
            [(sx(300), sy(596)), (sx(432), sy(456)), (sx(532), sy(544)), (sx(596), sy(488)), (sx(660), sy(596))],
            fill=fg_main,
        )
        # Editorial caption lines
        draw.rounded_rectangle([sx(276), sy(668), sx(524), sy(696)], radius=sr(14), fill=fg_paper)
        draw.rounded_rectangle([sx(276), sy(720), sx(440), sy(742)], radius=sr(11), fill=fg_muted)
        # Audio spine / accent block
        draw.rounded_rectangle([sx(576), sy(668), sx(684), sy(742)], radius=sr(18), fill=fg_accent)
        # Bookmark ribbon
        draw.polygon(
            [(sx(748), sy(296)), (sx(812), sy(296)), (sx(812), sy(428)), (sx(780), sy(398)), (sx(748), sy(428))],
            fill=fg_accent,
        )
    else:
        # Cutout mat for monochrome themed icon
        draw.rounded_rectangle(
            [sx(276), sy(292), sx(684), sy(624)],
            radius=sr(28),
            fill=TRANSPARENT,
        )
        cx, cy, r = sx(372), sy(392), sr(44)
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fg_main)
        draw.polygon(
            [(sx(300), sy(596)), (sx(432), sy(456)), (sx(532), sy(544)), (sx(596), sy(488)), (sx(660), sy(596))],
            fill=fg_main,
        )


def render_app_icon(size: int, rounded: bool = True, opaque: bool = False) -> Image.Image:
    """Render the master Portfolio Studio icon at supersampled resolution."""
    ss = max(256, size * 4)
    bg = WARM_PAPER if opaque else TRANSPARENT
    img = Image.new("RGBA", (ss, ss), bg)
    draw = ImageDraw.Draw(img)

    if rounded and not opaque:
        pad = ss * (32.0 / 1024.0)
        radius = ss * (224.0 / 1024.0)
        stroke_w = max(2, int(ss * (8.0 / 1024.0)))
        draw.rounded_rectangle(
            [pad, pad, ss - pad, ss - pad],
            radius=radius,
            fill=WARM_PAPER_LIGHT,
            outline=SAND_BORDER,
            width=stroke_w,
        )
    elif rounded and opaque:
        # Opaque full-bleed warm paper for iOS AppIcon
        draw.rectangle([0, 0, ss, ss], fill=WARM_PAPER_LIGHT)

    draw_folio_emblem(draw, ss)
    out = img.resize((size, size), Image.Resampling.LANCZOS)
    return out.convert("RGB") if opaque else out


def render_round_android_icon(size: int) -> Image.Image:
    ss = max(256, size * 4)
    img = Image.new("RGBA", (ss, ss), TRANSPARENT)
    draw = ImageDraw.Draw(img)
    pad = ss * (32.0 / 1024.0)
    draw.ellipse([pad, pad, ss - pad, ss - pad], fill=WARM_PAPER_LIGHT, outline=SAND_BORDER, width=max(2, int(ss * 0.008)))
    draw_folio_emblem(draw, ss, offset_x=ss * 0.08, offset_y=ss * 0.08, scale=0.84)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def render_adaptive_foreground(size: int, monochrome: bool = False) -> Image.Image:
    ss = max(256, size * 4)
    img = Image.new("RGBA", (ss, ss), TRANSPARENT)
    draw = ImageDraw.Draw(img)
    # Safe zone is center ~62% of adaptive icon canvas
    draw_folio_emblem(draw, ss, offset_x=ss * 0.19, offset_y=ss * 0.19, scale=0.62, monochrome=monochrome)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def render_adaptive_background(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), WARM_PAPER_LIGHT)
    draw = ImageDraw.Draw(img)
    # Subtle warm paper gradient bands
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(WARM_PAPER_LIGHT[0] * (1 - t) + WARM_PAPER_DARK[0] * t)
        g = int(WARM_PAPER_LIGHT[1] * (1 - t) + WARM_PAPER_DARK[1] * t)
        b = int(WARM_PAPER_LIGHT[2] * (1 - t) + WARM_PAPER_DARK[2] * t)
        draw.line([(0, y), (size, y)], fill=(r, g, b, 255))
    return img


def write_icns(master_1024: Image.Image, out_path: Path) -> None:
    """Write a valid Apple ICNS container using PNG-encoded icon chunks."""
    import io
    chunks = []
    specs = [
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
    ]
    for ostype, dim in specs:
        resized = master_1024.resize((dim, dim), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        resized.save(buf, format="PNG")
        png_bytes = buf.getvalue()
        chunk_len = 8 + len(png_bytes)
        chunks.append(ostype + struct.pack(">I", chunk_len) + png_bytes)

    body = b"".join(chunks)
    total_len = 8 + len(body)
    out_path.write_bytes(b"icns" + struct.pack(">I", total_len) + body)


def generate_desktop_icons() -> None:
    icons_dir = ROOT / "src-tauri" / "icons"
    icons_dir.mkdir(parents=True, exist_ok=True)

    master_1024 = render_app_icon(1024, rounded=True, opaque=False)
    master_1024.resize((512, 512), Image.Resampling.LANCZOS).save(icons_dir / "icon.png", "PNG")
    master_1024.resize((32, 32), Image.Resampling.LANCZOS).save(icons_dir / "32x32.png", "PNG")
    master_1024.resize((128, 128), Image.Resampling.LANCZOS).save(icons_dir / "128x128.png", "PNG")
    master_1024.resize((256, 256), Image.Resampling.LANCZOS).save(icons_dir / "128x128@2x.png", "PNG")

    # Multi-size Windows ICO
    master_1024.save(
        icons_dir / "icon.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    # Apple ICNS
    write_icns(master_1024, icons_dir / "icon.icns")

    # Windows Store / MSIX logos
    store_sizes = {
        "Square30x30Logo.png": 30,
        "Square44x44Logo.png": 44,
        "Square71x71Logo.png": 71,
        "Square89x89Logo.png": 89,
        "Square107x107Logo.png": 107,
        "Square142x142Logo.png": 142,
        "Square150x150Logo.png": 150,
        "Square284x284Logo.png": 284,
        "Square310x310Logo.png": 310,
        "StoreLogo.png": 50,
    }
    for name, dim in store_sizes.items():
        master_1024.resize((dim, dim), Image.Resampling.LANCZOS).save(icons_dir / name, "PNG")


def generate_android_icons() -> None:
    res_dir = ROOT / "src-tauri" / "gen" / "android" / "app" / "src" / "main" / "res"
    densities = {
        "mdpi": (48, 108),
        "hdpi": (72, 162),
        "xhdpi": (96, 216),
        "xxhdpi": (144, 324),
        "xxxhdpi": (192, 432),
    }
    for density, (launcher_px, adaptive_px) in densities.items():
        d_dir = res_dir / f"mipmap-{density}"
        d_dir.mkdir(parents=True, exist_ok=True)
        render_app_icon(launcher_px, rounded=True, opaque=False).save(d_dir / "ic_launcher.png", "PNG")
        render_round_android_icon(launcher_px).save(d_dir / "ic_launcher_round.png", "PNG")
        render_adaptive_foreground(adaptive_px, monochrome=False).save(d_dir / "ic_launcher_foreground.png", "PNG")
        render_adaptive_background(adaptive_px).save(d_dir / "ic_launcher_background.png", "PNG")
        render_adaptive_foreground(adaptive_px, monochrome=True).save(d_dir / "ic_launcher_monochrome.png", "PNG")

    nodpi = res_dir / "drawable-nodpi"
    nodpi.mkdir(parents=True, exist_ok=True)
    render_app_icon(512, rounded=True, opaque=False).save(nodpi / "splash_logo.png", "PNG")


def generate_apple_icons() -> None:
    xcassets = ROOT / "src-tauri" / "gen" / "apple" / "Assets.xcassets"
    appicon_dir = xcassets / "AppIcon.appiconset"
    appicon_dir.mkdir(parents=True, exist_ok=True)

    ios_sizes = [
        ("AppIcon-20x20@2x.png", 40),
        ("AppIcon-20x20@3x.png", 60),
        ("AppIcon-29x29@2x.png", 58),
        ("AppIcon-29x29@3x.png", 87),
        ("AppIcon-38x38@2x.png", 76),
        ("AppIcon-38x38@3x.png", 114),
        ("AppIcon-40x40@2x.png", 80),
        ("AppIcon-40x40@3x.png", 120),
        ("AppIcon-60x60@2x.png", 120),
        ("AppIcon-60x60@3x.png", 180),
        ("AppIcon-64x64@2x.png", 128),
        ("AppIcon-64x64@3x.png", 192),
        ("AppIcon-68x68@2x.png", 136),
        ("AppIcon-76x76@1x.png", 76),
        ("AppIcon-76x76@2x.png", 152),
        ("AppIcon-83.5x83.5@2x.png", 167),
        ("AppIcon-1024x1024.png", 1024),
    ]
    master_opaque = render_app_icon(1024, rounded=True, opaque=True)
    for filename, px in ios_sizes:
        master_opaque.resize((px, px), Image.Resampling.LANCZOS).save(appicon_dir / filename, "PNG")

    launch_dir = xcassets / "LaunchLogo.imageset"
    launch_dir.mkdir(parents=True, exist_ok=True)
    master_alpha = render_app_icon(1024, rounded=True, opaque=False)
    for suffix, px in [("", 256), ("@2x", 512), ("@3x", 768)]:
        master_alpha.resize((px, px), Image.Resampling.LANCZOS).save(launch_dir / f"LaunchLogo{suffix}.png", "PNG")


def generate_installer_art() -> None:
    mac_dir = ROOT / "packaging" / "macos"
    win_dir = ROOT / "packaging" / "windows"
    mac_dir.mkdir(parents=True, exist_ok=True)
    win_dir.mkdir(parents=True, exist_ok=True)

    font_title = ImageFont.load_default()

    # macOS DMG background (660x400 @1x and 1320x800 @2x)
    for scale, suffix in [(1, ""), (2, "@2x")]:
        w, h = 660 * scale, 400 * scale
        img = Image.new("RGB", (w, h), WARM_PAPER[:3])
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle(
            [20 * scale, 20 * scale, w - 20 * scale, h - 20 * scale],
            radius=18 * scale,
            outline=SAND_BORDER[:3],
            width=2 * scale,
        )
        # Arrow from app slot (left) to Applications slot (right)
        y_mid = 215 * scale
        draw.line([(290 * scale, y_mid), (370 * scale, y_mid)], fill=TERRACOTTA[:3], width=4 * scale)
        draw.line([(354 * scale, y_mid - 14 * scale), (370 * scale, y_mid)], fill=TERRACOTTA[:3], width=4 * scale)
        draw.line([(354 * scale, y_mid + 14 * scale), (370 * scale, y_mid)], fill=TERRACOTTA[:3], width=4 * scale)
        draw.text((255 * scale, 48 * scale), "Portfolio Studio", fill=CHARCOAL[:3], font=font_title)
        img.save(mac_dir / f"dmg-background{suffix}.png", "PNG")

    # Windows NSIS header (150x57 BMP)
    nsis_hdr = Image.new("RGB", (150, 57), WARM_PAPER[:3])
    d = ImageDraw.Draw(nsis_hdr)
    d.line([(0, 55), (150, 55)], fill=SAND_BORDER[:3], width=2)
    emblem = render_app_icon(40, rounded=True, opaque=False)
    nsis_hdr.paste(emblem, (104, 8), emblem)
    nsis_hdr.save(win_dir / "nsis-header.bmp", "BMP")

    # Windows NSIS sidebar (164x314 BMP)
    nsis_side = Image.new("RGB", (164, 314), CHARCOAL[:3])
    d = ImageDraw.Draw(nsis_side)
    d.rectangle([0, 0, 8, 314], fill=TERRACOTTA[:3])
    emblem_lg = render_app_icon(88, rounded=True, opaque=False)
    nsis_side.paste(emblem_lg, (42, 48), emblem_lg)
    nsis_side.save(win_dir / "nsis-sidebar.bmp", "BMP")

    # Windows WiX banner (493x58 BMP)
    wix_ban = Image.new("RGB", (493, 58), WARM_PAPER[:3])
    d = ImageDraw.Draw(wix_ban)
    d.line([(0, 56), (493, 56)], fill=SAND_BORDER[:3], width=2)
    emblem_wix = render_app_icon(42, rounded=True, opaque=False)
    wix_ban.paste(emblem_wix, (440, 8), emblem_wix)
    wix_ban.save(win_dir / "wix-banner.bmp", "BMP")

    # Windows WiX dialog (493x312 BMP)
    wix_dlg = Image.new("RGB", (493, 312), WARM_PAPER[:3])
    d = ImageDraw.Draw(wix_dlg)
    d.rectangle([0, 0, 164, 312], fill=CHARCOAL[:3])
    d.rectangle([156, 0, 164, 312], fill=TERRACOTTA[:3])
    emblem_dlg = render_app_icon(96, rounded=True, opaque=False)
    wix_dlg.paste(emblem_dlg, (32, 44), emblem_dlg)
    wix_dlg.save(win_dir / "wix-dialog.bmp", "BMP")


def main() -> None:
    generate_desktop_icons()
    generate_android_icons()
    generate_apple_icons()
    generate_installer_art()
    print("Generated all Portfolio Studio branding, icon, mobile, and installer assets.")


if __name__ == "__main__":
    main()
