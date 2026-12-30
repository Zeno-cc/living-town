# 素材登记表

`public/assets/` 下的每个文件都必须在本表登记一行，否则 `node tools/check-assets.mjs`
（CI 的一部分）会失败。登记了但磁盘上不存在的文件同样会让 CI 失败。

- 禁止使用星露谷物语（Stardew Valley）素材。来源只用 §3.4 列出的合法来源。
- 路径必须写成 `public/assets/<相对路径>`。
- 许可栏写 SPDX 标识或明确许可名，例如 `CC0-1.0`、`CC-BY-4.0`。
- 授权与署名信息同步写进 `CREDITS.md`。

| 路径 | 来源 | 许可 | 用途 |
| --- | --- | --- | --- |
