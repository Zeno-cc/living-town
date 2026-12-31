# CREDITS

《活世界 · 春分镇》使用的第三方素材与许可。登记规则见 `ASSETS.md`。

## 图像与音频

<!-- ingest:credits:start -->
已入库素材全部来自 Kenney（https://kenney.nl），许可 CC0-1.0，可商用、无需署名。

| 文件 | 素材 | 作者 | 来源 URL | 许可 | 修改说明 |
| --- | --- | --- | --- | --- | --- |
| public/assets/tiles.png | Kenney Tiny Town 1.1 + Tiny Farm 1.0 | Kenney (kenney.nl) | https://kenney.nl/assets/tiny-town · https://kenney.nl/assets/tiny-farm | CC0-1.0 | 从 132 个 tile 中挑选 60 个，重命名为语义帧并合成 16 列图集 |
| public/assets/characters.png | Kenney Tiny Farm tile_0108 | Kenney (kenney.nl) | https://kenney.nl/assets/tiny-farm | CC0-1.0 | 保留轮廓与比例；按角色替换衣色，补背面/侧面与 2 帧行走，统一 16×24 帧 |
| public/assets/atlas.json | 本项目脚本 tools/ingest-assets.mjs 生成 | — | 仓库内 | CC0-1.0 | 由入库脚本生成 |
| public/assets/audio/hoe.ogg | RPG Audio · handleSmallLeather.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 hoe.ogg，未改内容；用途：锄地 |
| public/assets/audio/water.ogg | Interface Sounds · drop_002.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0-1.0 | 重命名为 water.ogg，未改内容；用途：浇水 |
| public/assets/audio/harvest.ogg | RPG Audio · cloth3.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 harvest.ogg，未改内容；用途：收获 |
| public/assets/audio/chop.ogg | RPG Audio · chop.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 chop.ogg，未改内容；用途：砍树 / 清石 |
| public/assets/audio/footstep-0.ogg | RPG Audio · footstep00.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 footstep-0.ogg，未改内容；用途：脚步 1 |
| public/assets/audio/footstep-1.ogg | RPG Audio · footstep01.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 footstep-1.ogg，未改内容；用途：脚步 2 |
| public/assets/audio/footstep-2.ogg | RPG Audio · footstep02.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 footstep-2.ogg，未改内容；用途：脚步 3 |
| public/assets/audio/page.ogg | RPG Audio · bookFlip1.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 page.ogg，未改内容；用途：界面翻页 |
| public/assets/audio/stamp.ogg | RPG Audio · bookPlace1.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/rpg-audio | CC0-1.0 | 重命名为 stamp.ogg，未改内容；用途：界面印章 / 确认 |
| public/assets/audio/dialog.ogg | Interface Sounds · select_002.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0-1.0 | 重命名为 dialog.ogg，未改内容；用途：对话提示 |
| public/assets/audio/whisper.ogg | Interface Sounds · scratch_002.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0-1.0 | 重命名为 whisper.ogg，未改内容；用途：流言耳语 |
| public/assets/audio/bell.ogg | Interface Sounds · bong_001.ogg | Kenney (kenney.nl) | https://kenney.nl/assets/interface-sounds | CC0-1.0 | 重命名为 bell.ogg，未改内容；用途：节日铃 |

核验过的素材包：Tiny Town 1.1（https://kenney.nl/assets/tiny-town）、Tiny Farm 1.0（https://kenney.nl/assets/tiny-farm）、RPG Audio（https://kenney.nl/assets/rpg-audio）、Interface Sounds（https://kenney.nl/assets/interface-sounds）。
已核验许可、未入库：Music Jingles（https://kenney.nl/assets/music-jingles，CC0-1.0，由现有 WebAudio 合成 BGM 替代）。
<!-- ingest:credits:end -->

## 字体

无外部字体；界面使用系统 monospace。

## 许可说明

- CC0-1.0：https://creativecommons.org/publicdomain/zero/1.0/
- CC-BY-4.0：https://creativecommons.org/licenses/by/4.0/

新增素材时，在本文件写明作者、来源 URL 与许可，并在 `ASSETS.md` 添加对应登记行。
素材由 `node tools/ingest-assets.mjs --src <下载目录>` 入库，脚本会重写自动登记区。
