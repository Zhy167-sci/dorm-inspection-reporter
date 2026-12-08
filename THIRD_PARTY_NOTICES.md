# 第三方组件

浏览器直接加载以下上游发行文件。打包后的 HTML 内嵌脚本原文及许可证。项目自身代码的授权见 [LICENSE](LICENSE)。

| 浏览器文件 | 发行版本 | 项目与来源 | 许可证原文 |
|---|---|---|---|
| `vendor/exceljs.min.js` | ExcelJS 4.4.0 | [ExcelJS](https://github.com/exceljs/exceljs)，npm 包 `exceljs@4.4.0` 中的 `dist/exceljs.min.js` | [MIT](vendor/licenses/ExcelJS.txt) |
| `vendor/jszip.min.js` | JSZip 3.10.2 | [JSZip v3.10.2](https://github.com/Stuk/jszip/tree/v3.10.2)，`dist/jszip.min.js` | [MIT 或 GPL，本项目选用 MIT](vendor/licenses/JSZip.txt) |
| `vendor/xlsx.full.min.js` | SheetJS Community Edition 0.18.5 | [SheetJS](https://sheetjs.com/)，npm 包 `xlsx@0.18.5` 中的 `dist/xlsx.full.min.js` | [Apache-2.0](vendor/licenses/SheetJS.txt) |

### 浏览器文件的 SHA-256

```text
7e49da68588e250dbb8bba190d2caa8ab3787cc0284bda1d8b2f805c4df742c9  vendor/exceljs.min.js
7f839b2d4688b845c105ebf5d2f9803075f91ea0fe72bdaac176c3a04dd3d2c1  vendor/jszip.min.js
c9506197caf809a075b6dee1da0d36fb19da7158ffe8a88e7b0c96c5d8623c99  vendor/xlsx.full.min.js
```
