# 素材登记表

`public/assets/` 下的每个文件都必须在本表登记一行，否则 `node tools/check-assets.mjs`
（CI 的一部分）会失败。登记了但磁盘上不存在的文件同样会让 CI 失败。

- 禁止使用星露谷物语（Stardew Valley）素材。来源只用 §3.4 列出的合法来源。
- 路径必须写成 `public/assets/<相对路径>`。
- 许可栏写 SPDX 标识或明确许可名，例如 `CC0-1.0`、`CC-BY-4.0`。
- 授权与署名信息同步写进 `CREDITS.md`。
- 素材由 `node tools/ingest-assets.mjs --src <下载目录>` 生成并自动登记下表，不要手改自动区。

| 路径 | 来源 | 许可 | 用途 |
| --- | --- | --- | --- |
<!-- ingest:assets:start -->
| public/assets/tiles.png | Kenney Tiny Town 1.1 + Tiny Farm 1.0（挑选 tile 合成的 16×16 图集） | CC0-1.0 | 地面、建筑、作物四阶段、树石、装饰 tile |
| public/assets/characters.png | Kenney Tiny Farm（tile_0108 改绘：换衣色、补背/侧视图与 4 帧行走） | CC0-1.0 | 玩家与 12 位居民像素小人（4 方向 × 4 帧，16×24） |
| public/assets/atlas.json | 本项目生成（tiles.png / characters.png 帧索引） | CC0-1.0 | 图集帧名与行列映射 |
| public/assets/audio/hoe.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/water.ogg | Kenney Interface Sounds（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/harvest.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/chop.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/footstep-0.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/footstep-1.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/footstep-2.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/page.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/stamp.ogg | Kenney RPG Audio（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/dialog.ogg | Kenney Interface Sounds（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/whisper.ogg | Kenney Interface Sounds（重命名） | CC0-1.0 | 音效 |
| public/assets/audio/bell.ogg | Kenney Interface Sounds（重命名） | CC0-1.0 | 音效 |
<!-- ingest:assets:end -->
