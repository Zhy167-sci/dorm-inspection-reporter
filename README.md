# 宿舍查寝汇总

老师首次导入上周交付的查寝全表，确认自己的寝室范围。以后每周选择学校下发的完整评分文件，即可导出一张本周查寝全表。表格在本机处理，日常使用可以离线。

[下载 Windows 64 位安装包](https://github.com/Zhy167-sci/dorm-inspection-reporter/releases/download/v1.1.0/DormInspectionReporter-1.1.0-win-x64.msi) · [下载便携 HTML](https://github.com/Zhy167-sci/dorm-inspection-reporter/releases/latest/download/dorm-inspection-reporter.html)

## 老师怎么用

1. 在 64 位 Windows 10 或 11 上双击 MSI 安装，然后从桌面或开始菜单打开「宿舍查寝汇总」。如电脑缺少 Microsoft Edge WebView2 运行时，程序会提示打开微软下载页。
2. 首次在「我的寝室范围」选择自己的上周成品，核对楼栋和寝室数，点「确认并保存范围」。以后管理范围变化时，可在同一处重新导入。
3. 每周选择学校完整得分表或整周 ZIP，核对周次、管理寝室数、有检查记录和未查到的间数，点「导出本周全表（Excel）」，选择保存位置。

全表按楼栋和寝室号匹配，混寝整间保留。同一间寝室一周内多次检查时逐次列出，学校未查到的寝室仍列在表中。缺分显示「未查到」，学校登记的 0 分照常保留。

## 输入与使用范围

- 支持 `.xls`、`.xlsx` 和包含这些文件的 `.zip`。当前成品版式为每间四个床位。学校评分明细需能识别寝室号、床位 1 至 4 和寝室总分，楼栋与检查日期须能从表格或楼栋文件名确定，例如 `A1_20260907.xls`。
- 桌面版将寝室范围、周记录和核对说明保存在当前 Windows 用户的 `%LOCALAPPDATA%\DormInspectionReporter\WebView2`。卸载后保留这些资料。换电脑或从便携 HTML 首次切换到桌面版时，请用上周的 Excel 重新确认范围。
- 同一周再次生成时，以本次选择的完整学校资料替换该周记录。「已知悉」和原因保存在本机，导出的分数沿用学校原始记录。

## 本地开发

在 Windows 上使用 Python 3、系统的 .NET Framework 4.8 编译器和 Node.js 20 或更高版本。桌面构建首次从 NuGet 下载锁定版本的 WebView2 SDK 和 WiX 工具，并校验 SHA-256。再次构建可以复用本机缓存。

```sh
python desktop/build.py
node tests/verify.cjs
```

安装包和离线 HTML 均输出到 `dist`。仅构建 HTML 时可单独运行 `python build.py`。回归测试使用虚构表格，覆盖混寝、跨楼同号、缺分与零分、重复检查及导出回读。

## 许可证

项目代码使用 [MIT 许可证](LICENSE)。浏览器依赖使用各自的开源许可证，详见[第三方组件说明](THIRD_PARTY_NOTICES.md)。
