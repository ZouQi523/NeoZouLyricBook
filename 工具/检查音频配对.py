#!/usr/bin/env python3
"""检查每首歌的音频版本命名及 MP3/分析文档配对。"""

from collections import defaultdict
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[1]
SONGS = ROOT / "歌词"
VERSION_NAME = re.compile(r"v(\d{3})-[A-Za-z0-9_\u4e00-\u9fff-]+")


def check_audio_dir(audio_dir: Path) -> tuple[list[str], int]:
    issues: list[str] = []
    mp3s = {path.stem: path for path in audio_dir.iterdir() if path.suffix.lower() == ".mp3"}
    docs = {path.stem: path for path in audio_dir.iterdir() if path.suffix.lower() == ".md"}
    versions: dict[str, list[str]] = defaultdict(list)

    for stem, mp3 in sorted(mp3s.items()):
        match = VERSION_NAME.fullmatch(stem)
        if not match or match.group(1) == "000" or mp3.suffix != ".mp3":
            issues.append(f"{mp3}: 文件名应为 vNNN-简短标签.mp3，版本号从 001 开始")
        else:
            versions[match.group(1)].append(stem)
        if stem not in docs:
            issues.append(f"{mp3}: 缺少同名分析文档 {stem}.md")

    for stem, doc in sorted(docs.items()):
        if stem not in mp3s:
            issues.append(f"{doc}: 没有对应的 MP3")
        if not VERSION_NAME.fullmatch(stem) or doc.suffix != ".md":
            issues.append(f"{doc}: 文件名应为 vNNN-简短标签.md")

    for number, stems in sorted(versions.items()):
        if len(stems) > 1:
            issues.append(f"{audio_dir}: v{number} 被多个版本使用：{', '.join(stems)}")

    return issues, len(mp3s)


def main() -> int:
    issues: list[str] = []
    count = 0
    for song_dir in sorted(SONGS.iterdir()):
        audio_dir = song_dir / "音频"
        if song_dir.is_dir() and audio_dir.is_dir():
            found, amount = check_audio_dir(audio_dir)
            issues.extend(found)
            count += amount

    if issues:
        print("音频版本检查未通过：", file=sys.stderr)
        for issue in issues:
            print(f"- {issue}", file=sys.stderr)
        return 1

    print(f"音频版本检查通过：{count} 个 MP3 均有同名分析文档，命名和版本号无冲突。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
