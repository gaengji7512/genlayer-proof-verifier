"""Render the 512x512 ContentVerifier logo (also used as the app icon).

Design: rounded-square navy panel, a smooth violet->cyan "consensus ring"
with three validator nodes on an orbit, and a bold check inside the ring.
Everything is computed with numpy at 4x and downsampled for crisp edges.
"""

from __future__ import annotations

import math
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

S = 2048
OUT = 512
CX, CY = S / 2, S * 0.475

VIOLET = np.array([196, 181, 253], dtype=np.float32)   # #C4B5FD
CYAN = np.array([103, 232, 249], dtype=np.float32)     # #67E8F9
WHITE = np.array([255, 255, 255], dtype=np.float32)


def smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / (edge1 - edge0), 0, 1)
    return t * t * (3 - 2 * t)


def rounded_mask(size: int, inset: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle(
        [inset, inset, size - inset, size - inset], radius=radius, fill=255
    )
    return mask


def main() -> None:
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)

    # ---------------------------------------------------------------- panel
    diag = (xx + yy) / (2 * S)
    top = np.array([21, 28, 53], dtype=np.float32)
    bottom = np.array([6, 8, 16], dtype=np.float32)
    base = top * (1 - diag[..., None]) + bottom * diag[..., None]

    # soft violet core glow (radial, no hard disc edge)
    dist = np.sqrt((xx - CX) ** 2 + (yy - CY) ** 2) / (S * 0.42)
    core = np.exp(-(dist**2) * 2.4)
    base = base + core[..., None] * (VIOLET * 0.09)[None, None, :]

    # cyan haze in the lower-right
    dist2 = np.sqrt((xx - S * 0.88) ** 2 + (yy - S * 0.9) ** 2) / (S * 0.5)
    haze = np.exp(-(dist2**2) * 2.6)
    base = base + haze[..., None] * (CYAN * 0.09)[None, None, :]

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

    # inner hairline border
    border = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(border).rounded_rectangle(
        [26, 26, S - 26, S - 26], radius=224, outline=(255, 255, 255, 24), width=4
    )
    img = Image.alpha_composite(img, border)

    # ------------------------------------------------------------- geometry
    ring_r = S * 0.246
    ring_w = S * 0.049
    orbit_r = S * 0.312

    radius = np.sqrt((xx - CX) ** 2 + (yy - CY) ** 2)
    angle = (np.degrees(np.arctan2(-(yy - CY), xx - CX))) % 360  # 0=right, CCW

    # angular gradient: violet at 145deg -> cyan at 325deg
    t = (1 - np.cos(np.radians(angle - 145))) / 2
    t = t * t * (3 - 2 * t)  # ease for a richer midtone
    ring_color = VIOLET[None, None, :] * (1 - t[..., None]) + CYAN[None, None, :] * t[..., None]

    # annulus with soft edges
    outer = ring_r + ring_w / 2
    inner = ring_r - ring_w / 2
    alpha_ring = (1 - smoothstep(outer - 3, outer + 3, radius)) * smoothstep(
        inner - 3, inner + 3, radius
    )

    # glow around the ring
    glow_alpha = np.exp(-(((radius - ring_r) / (S * 0.034)) ** 2)) * 0.24
    glow_color = ring_color

    # orbit hairline
    alpha_orbit = np.exp(-(((radius - orbit_r) / 2.4) ** 2)) * 0.16

    # inner shadow just inside the ring for definition
    alpha_inner_shadow = np.exp(-(((radius - (inner - S * 0.010)) / (S * 0.011)) ** 2)) * 0.30

    # composite ring glow + ring + orbit over the panel
    arr = np.array(img, dtype=np.float32)[..., :3]

    def over(dst, src_color, src_alpha):
        a = src_alpha[..., None]
        return dst * (1 - a) + src_color * a

    arr = over(arr, glow_color, glow_alpha)
    arr = over(arr, np.array([6, 7, 16], dtype=np.float32)[None, None, :], alpha_inner_shadow)
    arr = over(arr, ring_color, alpha_ring)
    arr = over(arr, np.array([255, 255, 255], dtype=np.float32)[None, None, :], alpha_orbit)

    rgb = np.clip(arr, 0, 255).astype(np.uint8)
    img = Image.fromarray(rgb, "RGB").convert("RGBA")

    # --------------------------------------------------------- check mark
    cw = int(S * 0.063)
    pts = [
        (CX - ring_r * 0.50, CY + ring_r * 0.03),
        (CX - ring_r * 0.13, CY + ring_r * 0.37),
        (CX + ring_r * 0.55, CY - ring_r * 0.42),
    ]

    def draw_check(width_mult: float, color: tuple[int, int, int, int]) -> Image.Image:
        layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        w = int(cw * width_mult)
        draw.line(pts, fill=color, width=w, joint="curve")
        for x, y in pts:
            draw.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=color)
        return layer

    shadow = draw_check(1.05, (8, 6, 24, 110)).filter(ImageFilter.GaussianBlur(S * 0.014))
    img = Image.alpha_composite(img, shadow)
    img = Image.alpha_composite(img, draw_check(1.0, (255, 255, 255, 255)))

    # ------------------------------------------------------- validator nodes
    nodes = [(90, CYAN), (210, VIOLET), (330, WHITE)]
    for angle_deg, color in nodes:
        ang = math.radians(angle_deg)
        nx = CX + orbit_r * math.cos(ang)
        ny = CY - orbit_r * math.sin(ang)
        r = S * 0.0125

        halo = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        ImageDraw.Draw(halo).ellipse(
            [nx - r * 2.8, ny - r * 2.8, nx + r * 2.8, ny + r * 2.8],
            fill=tuple(int(c) for c in color) + (95,),
        )
        halo = halo.filter(ImageFilter.GaussianBlur(S * 0.009))
        img = Image.alpha_composite(img, halo)

        dot = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        ImageDraw.Draw(dot).ellipse(
            [nx - r, ny - r, nx + r, ny + r],
            fill=tuple(int(c) for c in color) + (255,),
        )
        img = Image.alpha_composite(img, dot)

    # --------------------------------------------------------------- output
    mask = rounded_mask(S, int(S * 0.031), int(S * 0.215))
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)

    final = out.resize((OUT, OUT), Image.LANCZOS)
    os.makedirs("public", exist_ok=True)
    final.save("public/logo.png", "PNG", optimize=True)
    out.resize((1024, 1024), Image.LANCZOS).save("public/logo-1024.png", "PNG", optimize=True)
    print("wrote public/logo.png", final.size)


if __name__ == "__main__":
    main()
