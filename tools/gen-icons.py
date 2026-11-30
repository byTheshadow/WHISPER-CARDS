# -*- coding: utf-8 -*-
"""生成低语 PWA 图标：黑底四角星（取「低语星图」标志的星标）。
运行：python tools/gen-icons.py
需要 Pillow。只写 app/icons/ 下四个文件。
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter

BLACK = (0, 0, 0)
WHITE = (255, 255, 255)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'app', 'icons')

# 星标尺寸：占画布 30%，远小于 maskable 80% 安全区
STAR_SCALE = 0.30
STAR_INNER = 0.085   # 内径/外径，越小越尖
GLOW = 0.035         # 辉光模糊半径（相对画布）


def star_mask(size, outer, inner):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    c = size / 2.0
    pts = []
    for i in range(8):
        r = outer if i % 2 == 0 else inner
        a = -math.pi / 2 + math.pi / 4 * i
        pts.append((c + r * math.cos(a), c + r * math.sin(a)))
    d.polygon(pts, fill=255)
    return m


def make_icon(size):
    im = Image.new('RGB', (size, size), BLACK)
    outer = size * STAR_SCALE
    mask = star_mask(size, outer, outer * STAR_INNER)

    glow = mask.filter(ImageFilter.GaussianBlur(size * GLOW)).point(lambda v: int(v * 0.5))
    im.paste(Image.new('RGB', (size, size), WHITE), (0, 0), glow)
    im.paste(Image.new('RGB', (size, size), WHITE), (0, 0), mask)
    return im


def main():
    os.makedirs(OUT, exist_ok=True)
    targets = [
        ('icon-192.png', 192),
        ('icon-512.png', 512),
        ('icon-maskable-512.png', 512),
        ('apple-touch-icon-180.png', 180),
    ]
    for name, size in targets:
        im = make_icon(size)
        # 全部不透明 RGB，苹果那条不允许 alpha
        im.save(os.path.join(OUT, name), optimize=True)
        print('wrote', name, size, os.path.getsize(os.path.join(OUT, name)))


if __name__ == '__main__':
    main()
