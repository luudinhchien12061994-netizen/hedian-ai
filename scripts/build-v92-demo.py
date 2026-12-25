import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

import edge_tts
import imageio_ffmpeg


ROOT = Path(__file__).resolve().parents[1]
BASE_URL = os.environ.get("DEMO_BASE_URL", "http://127.0.0.1:3048").rstrip("/")
TEMP = Path(tempfile.gettempdir()) / "hedian-v92-demo"
OUTPUT = ROOT / "dist" / "合点AI-V9.2功能演示视频.mp4"
VOICE = "zh-CN-XiaoxiaoNeural"
RATE = "+5%"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()


def get_quota():
    with urllib.request.urlopen(f"{BASE_URL}/api/v1/health/quota", timeout=10) as response:
        return json.load(response)["providers"]["qianyu"]


def ffmpeg_duration(path):
    result = subprocess.run(
        [FFMPEG, "-hide_banner", "-i", str(path), "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=False,
    )
    match = re.search(r"Duration: (\d+):(\d+):([\d.]+)", result.stderr)
    if not match:
        raise RuntimeError(f"Cannot determine media duration: {path}")
    hours, minutes, seconds = match.groups()
    return round((int(hours) * 3600 + int(minutes) * 60 + float(seconds)) * 1000)


async def generate_voiceovers():
    source = (ROOT / "scripts" / "record-v92-demo.mjs").read_text(encoding="utf-8")
    caption_array = re.search(r"export const narration = (\[.*?\]);", source, re.S).group(1)
    caption_array = re.sub(r",\s*\]$", "]", caption_array)
    captions = json.loads(caption_array)

    existing = TEMP / "voiceover.json"
    if existing.exists():
        saved = json.loads(existing.read_text(encoding="utf-8"))["scenes"]
        if (
            len(saved) == len(captions)
            and all(Path(item["audio"]).exists() for item in saved)
            and [item["text"] for item in saved] == captions
        ):
            return saved
    if TEMP.exists():
        shutil.rmtree(TEMP)
    TEMP.mkdir(parents=True)
    scenes = []
    for index, text in enumerate(captions, 1):
        audio = TEMP / f"scene-{index:02}.mp3"
        await edge_tts.Communicate(text, VOICE, rate=RATE).save(str(audio))
        scenes.append({"index": index, "text": text, "audio": str(audio), "durationMs": ffmpeg_duration(audio)})
    (TEMP / "voiceover.json").write_text(json.dumps({"scenes": scenes}, ensure_ascii=False, indent=2), encoding="utf-8")
    return scenes


def record():
    registry = json.loads((ROOT / "apps" / "api" / "node_modules" / "playwright-core" / "browsers.json").read_text(encoding="utf-8"))
    revision = next(item["revision"] for item in registry["browsers"] if item["name"] == "ffmpeg")
    playwright_ffmpeg = Path(os.environ["LOCALAPPDATA"]) / "ms-playwright" / f"ffmpeg-{revision}" / "ffmpeg-win64.exe"
    if not playwright_ffmpeg.exists():
        playwright_ffmpeg.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(FFMPEG, playwright_ffmpeg)
    env = {**os.environ, "DEMO_BASE_URL": BASE_URL}
    subprocess.run(
        [os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", "node", str(ROOT / "scripts" / "record-v92-demo.mjs")],
        cwd=ROOT,
        env=env,
        check=True,
    )
    return json.loads((TEMP / "recording.json").read_text(encoding="utf-8"))


def mux(recording, scenes):
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    raw_ms = ffmpeg_duration(recording["raw"])
    wall_total_ms = max(1, recording["finalMs"] - recording["recordingStartMs"] + 1000)
    scale = raw_ms / wall_total_ms
    first_scene_ms = recording["sceneStarts"][0]["startMs"]
    trim_origin_ms = max(recording["introVisibleMs"], first_scene_ms - 400)
    trim_ms = max(0, round((trim_origin_ms - recording["recordingStartMs"]) * scale))
    starts = [max(0, round((item["startMs"] - trim_origin_ms) * scale)) for item in recording["sceneStarts"]]
    dwell = []
    for index, start in enumerate(starts):
        end = starts[index + 1] if index + 1 < len(starts) else max(start + scenes[index]["durationMs"] + 500, raw_ms - trim_ms)
        dwell.append(end - start)
    audio_starts = []
    cursor = 0
    for index, start in enumerate(starts):
        placed = max(start, cursor)
        audio_starts.append(placed)
        cursor = placed + scenes[index]["durationMs"] + 350
    video_len_ms = max(1000, raw_ms - trim_ms)
    pad_sec = max(0.8, (cursor - video_len_ms) / 1000.0 + 0.6)

    command = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{trim_ms / 1000:.3f}", "-i", recording["raw"]]
    for scene in scenes:
        command += ["-i", scene["audio"]]
    filters = [f"[0:v]tpad=stop_mode=clone:stop_duration={pad_sec:.2f},fps=25[vout]"]
    for index, start in enumerate(audio_starts):
        delay = max(0, start)
        filters.append(f"[{index + 1}:a]adelay={delay}|{delay},volume=0.95[a{index}]")
    labels = "".join(f"[a{i}]" for i in range(len(scenes)))
    filters.append(f"{labels}amix=inputs={len(scenes)}:duration=longest:dropout_transition=0:normalize=0,loudnorm=I=-18:TP=-1.5:LRA=10[aout]")
    command += [
        "-filter_complex", ";".join(filters),
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium",
        "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
        "-shortest", str(OUTPUT),
    ]
    subprocess.run(command, check=True)
    return trim_ms, audio_starts, dwell


def probe():
    result = subprocess.run([FFMPEG, "-hide_banner", "-i", str(OUTPUT), "-f", "null", "-"], capture_output=True, text=True, check=False)
    text = result.stderr
    duration = ffmpeg_duration(OUTPUT) / 1000
    video = re.search(r"Video: h264.*?(\d{3,5})x(\d{3,5})", text, re.S)
    audio = re.search(r"Audio: aac", text)
    size = OUTPUT.stat().st_size
    return {
        "durationSeconds": round(duration, 3),
        "resolution": f"{video.group(1)}x{video.group(2)}" if video else None,
        "videoCodec": "H.264" if video else None,
        "audioCodec": "AAC" if audio else None,
        "sizeBytes": size,
        "sizeMB": round(size / 1_000_000, 2),
    }


def main():
    if not (ROOT / "apps" / "web" / "src").exists():
        raise RuntimeError("Unexpected workspace")
    quota_before = get_quota()
    if quota_before["reserved"] != 0:
        raise RuntimeError(f"Unexpected reserved credits before demo build: {quota_before}")
    scenes = asyncio.run(generate_voiceovers())
    recording = record()
    trim_ms, starts, dwell = mux(recording, scenes)
    media = probe()
    quota_after = get_quota()

    report = {
        **media,
        "baseUrl": BASE_URL,
        "browserErrorCount": len(recording["errors"]),
        "browserErrors": recording["errors"],
        "blockedPaidCount": recording.get("blockedPaidCount", 0),
        "quotaBefore": quota_before,
        "quotaAfter": quota_after,
        "introTrimMs": trim_ms,
        "adjustedSceneStartMs": starts,
        "sceneDwellMs": dwell,
        "sceneAudioMs": [scene["durationMs"] for scene in scenes],
        "output": str(OUTPUT),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    problems = []
    if media["resolution"] != "1280x800" or media["videoCodec"] != "H.264" or media["audioCodec"] != "AAC":
        problems.append("unexpected media streams or resolution")
    if not 130 <= media["durationSeconds"] <= 295:
        problems.append(f"duration {media['durationSeconds']}s is outside 130-295 seconds")
    if media["sizeBytes"] >= 80_000_000:
        problems.append("MP4 exceeds 80 MB")
    if report["browserErrorCount"]:
        problems.append(f"browser reported errors: {recording['errors']}")
    if quota_after["consumed"] != quota_before["consumed"] or quota_after["reserved"] != 0:
        problems.append("Qianyu quota changed during recording")
    if problems:
        raise RuntimeError("; ".join(problems))
    shutil.rmtree(TEMP, ignore_errors=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Demo build failed: {error}", file=sys.stderr)
        sys.exit(1)
