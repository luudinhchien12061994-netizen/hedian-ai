import pathlib
import shutil
import subprocess
import tempfile
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
CHARTS = ROOT / "docs" / "charts"
LILY_SRC = pathlib.Path(r"C:\Users\33571\.t3\userdata\attachments\76389aaf-893a-4743-96d1-de9508e0f406-8f61e228-8c2c-4894-a558-c776b435584b-mp4.mp4")
DIST_ORIG_COPY = ROOT / "dist" / "合点AI-V9.2功能演示视频.mp4"
DIST_HAMMER = ROOT / "dist" / "合点AI-V9.2功能演示视频-视觉锤终版.mp4"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()

W, H = 1280, 800


def get_font(size, bold=False):
    for p in ([r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\simhei.ttf"] if bold else [r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf"]):
        if pathlib.Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def frame_chart_as_slide(chart_path: pathlib.Path, kicker: str, title: str, out_path: pathlib.Path):
    """Mount a white publication chart inside a sleek 1280x800 dark-teal keynote slide."""
    bg = Image.new("RGB", (W, H), (7, 24, 34))
    d = ImageDraw.Draw(bg)
    for y in range(H):
        r = int(7 + (14 - 7) * y / H)
        g = int(24 + (48 - 24) * y / H)
        b = int(34 + (58 - 34) * y / H)
        d.line([(0, y), (W, y)], fill=(r, g, b))
    for x in range(0, W, 64):
        d.line([(x, 0), (x, H)], fill=(14, 42, 54), width=1)
    for y in range(0, H, 64):
        d.line([(0, y), (W, y)], fill=(14, 42, 54), width=1)

    # Top accent bar & header
    d.rectangle([48, 28, 56, 92], fill=(45, 212, 191))
    d.text((70, 26), kicker, font=get_font(18, True), fill=(94, 234, 212))
    d.text((70, 54), title, font=get_font(30, True), fill=(255, 255, 255))

    # Rounded white chart container
    box_x0, box_y0, box_x1, box_y1 = 44, 112, W - 44, H - 30
    d.rounded_rectangle([box_x0, box_y0, box_x1, box_y1], radius=18, fill=(255, 255, 255), outline=(45, 212, 191), width=2)

    chart = Image.open(chart_path).convert("RGB")
    avail_w = (box_x1 - box_x0) - 24
    avail_h = (box_y1 - box_y0) - 24
    scale = min(avail_w / chart.width, avail_h / chart.height)
    nw, nh = int(chart.width * scale), int(chart.height * scale)
    chart_resized = chart.resize((nw, nh), Image.Resampling.LANCZOS)
    px = box_x0 + (box_x1 - box_x0 - nw) // 2
    py = box_y0 + (box_y1 - box_y0 - nh) // 2
    bg.paste(chart_resized, (px, py))
    bg.save(out_path, optimize=True)


def make_still_clip(img_path: pathlib.Path, duration: float, out_mp4: pathlib.Path):
    fade_out_start = max(0.2, duration - 0.35)
    cmd = [
        FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-framerate", "25", "-i", str(img_path),
        "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono",
        "-t", f"{duration:.3f}",
        "-vf", f"scale={W}:{H},format=yuv420p,fade=t=in:st=0:d=0.35,fade=t=out:st={fade_out_start:.3f}:d=0.35",
        "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-r", "25",
        "-c:a", "aac", "-ar", "48000", "-ac", "1", "-b:a", "156k",
        "-shortest", str(out_mp4),
    ]
    subprocess.run(cmd, check=True)


def make_video_slice(start: float, end: float | None, out_mp4: pathlib.Path):
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}", "-i", str(LILY_SRC)]
    if end is not None:
        cmd += ["-t", f"{(end - start):.3f}"]
    cmd += [
        "-vf", f"scale={W}:{H},fps=25,format=yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-r", "25",
        "-c:a", "aac", "-ar", "48000", "-ac", "1", "-b:a", "156k",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True)


def main():
    if not LILY_SRC.exists():
        raise FileNotFoundError(f"Missing Lily source video: {LILY_SRC}")
    DIST_ORIG_COPY.parent.mkdir(parents=True, exist_ok=True)
    # Preserve untouched user-verified Lily video as primary copy too
    shutil.copy2(LILY_SRC, DIST_ORIG_COPY)

    with tempfile.TemporaryDirectory(prefix="hedian-hammer-") as td:
        tmp = pathlib.Path(td)
        slide_eval = tmp / "slide-eval.png"
        slide_t03 = tmp / "slide-t03.png"
        slide_arch = tmp / "slide-arch.png"

        frame_chart_as_slide(
            CHARTS / "chart-01-eval-fairness.png",
            "核心实证一 · 空间公平与适老关怀量化",
            "五城 15 组中点陷阱 × 公平代价 (Price of Fairness) × 长辈步行对照",
            slide_eval,
        )
        frame_chart_as_slide(
            CHARTS / "chart-04-t03-negotiation.png",
            "核心实证二 · 真实人群实地履约",
            "武汉跨区真人聚餐（T03）：最远 −5:02 vs 全组 +39:42 · 2 人本人按下接受",
            slide_t03,
        )
        frame_chart_as_slide(
            CHARTS / "chart-02-architecture.png",
            "核心实证三 · 全栈工程与边界可控",
            "四层 Monorepo × 高德 Web 12 项 + 官方 MCP + 千舆 + 3D WebGL 闭环",
            slide_arch,
        )

        # Build timeline parts cleanly at exact verified silence boundaries (87.80s, 176.19s)
        parts = []
        make_still_clip(CHARTS / "card-opening-hook.png", 6.0, tmp / "p01_open.mp4"); parts.append(tmp / "p01_open.mp4")
        make_video_slice(0.0, 87.80, tmp / "p02_s1to3.mp4"); parts.append(tmp / "p02_s1to3.mp4")
        make_still_clip(slide_eval, 3.6, tmp / "p03_eval.mp4"); parts.append(tmp / "p03_eval.mp4")
        make_video_slice(87.80, 176.19, tmp / "p04_s4to7.mp4"); parts.append(tmp / "p04_s4to7.mp4")
        make_still_clip(slide_t03, 3.6, tmp / "p05_t03.mp4"); parts.append(tmp / "p05_t03.mp4")
        make_video_slice(176.19, None, tmp / "p06_s8.mp4"); parts.append(tmp / "p06_s8.mp4")
        make_still_clip(slide_arch, 3.5, tmp / "p07_arch.mp4"); parts.append(tmp / "p07_arch.mp4")
        make_still_clip(CHARTS / "card-closing-qr.png", 5.5, tmp / "p08_close.mp4"); parts.append(tmp / "p08_close.mp4")

        concat_txt = tmp / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.as_posix()}'" for p in parts), encoding="utf-8")

        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c", "copy", "-movflags", "+faststart",
            str(DIST_HAMMER),
        ], check=True)

    # Probe final output
    probe = subprocess.run([FFMPEG, "-hide_banner", "-i", str(DIST_HAMMER), "-f", "null", "-"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace")
    print("=== HAMMER VIDEO PROBE ===")
    for ln in probe.stderr.splitlines():
        if any(k in ln for k in ("Duration:", "Stream #")):
            print(ln.strip())
    print(f"ORIG_COPY_MB={DIST_ORIG_COPY.stat().st_size / 1_000_000:.2f}")
    print(f"HAMMER_MB={DIST_HAMMER.stat().st_size / 1_000_000:.2f}")
    with open(DIST_HAMMER, "rb") as f:
        print("MOOV_FASTSTART=", b"moov" in f.read(65536))


if __name__ == "__main__":
    main()
