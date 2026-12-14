# Dorm Inspection Reporter

Dorm Inspection Reporter helps teachers turn the school's weekly inspection scores into an Excel report for the rooms they supervise. Teachers can establish their room list from a student housing roster or a previous week's report. When students move, teachers import the complete replacement roster and choose the week it takes effect. The app processes spreadsheets on the computer and works offline for everyday use.

[Download the Windows installer or the portable HTML edition](https://github.com/Zhy167-sci/dorm-inspection-reporter/releases)

## Score screening in v1.5.0

Use **本周筛查** to filter by building, room and a custom cutoff. Scores equal to the cutoff pass. A recorded zero counts, and missing scores do not enter the denominator. Select a room to see its inspections and trend in **寝室档案**. **历史统计** counts individual inspections and distinct weeks below the cutoff separately. Filters never change the full weekly workbook.

Choose **导入历史全表** to import one full Excel report per week for a single semester. Identical weeks are skipped and replacement requires confirmation. Legacy weekly averages count once per room per week. Statistics follow the room location even if occupants change. The Windows edition retains existing room lists and notes and brings in earlier weekly records with a confirmed save time. Keep the original spreadsheets to restore missing weeks. The portable edition archives when a download starts and stores results separately from the installed app.

[使用与源码说明](使用与源码说明.md)

## Getting started

The app interface is in Chinese. The steps below include the labels you will see on screen.

1. On 64-bit Windows 10 or 11, double-click the MSI installer. Open **宿舍查寝汇总** from the desktop or the Start menu. If Microsoft Edge WebView2 Runtime is missing, the app offers to open Microsoft's download page.
2. Under **建立管理范围** (Set up your room list), choose **学生住宿名单** (Student housing roster) or **上周查寝成品** (Previous week's report). Import a file covering all the rooms you supervise. A housing roster can have one row per student. Building and room numbers can occupy separate columns or a single cell such as `C16-409`. Student names, classes and bed numbers are optional. The roster does not need scores. Expand a worksheet to see sample rows from the source. If it uses unfamiliar headers, select the columns manually. The app remembers the mapping for files with the same headers. For a row that contains only a room number, you can supply the building or skip the row and record a reason.
3. Select the semester and the week the roster takes effect. Review the rooms added and removed, then select **确认并保存范围** (Confirm and save the room list). For a reassignment in Week 8, import the complete new roster for the same semester and set its effective week to 8. If you later prepare a report for Week 7, the app uses the roster in effect that week.
4. Each week, import the school's complete score sheet or the ZIP for the entire week. Under **周报结果** (Weekly report results), check the report week, the roster's effective week and the number of rows to export. Expand **全表预览** (Full report preview) to find entries by building and room number. Select **保存 Excel 全表** (Save the full Excel report). The desktop edition shows the file path after saving. In the portable edition, find the file in your browser's downloads.

You can preview a replacement roster before saving it. Canceling returns you to the loaded weekly report. Confirming matches the report again using its selected semester and week. Building and room filters apply to the preview. The saved report includes all rooms you supervise.

The report matches rooms by building and room number. A room shared by students from different classes is included in full. Each inspection of the same room in a given week appears on its own row. Rooms with no recorded inspection still appear. Missing scores are displayed as **未查到** (No record found), and a zero recorded by the school appears as `0`.

## Input files and saved data

- The app accepts `.xls` and `.xlsx` workbooks and `.zip` archives containing them. The report layout has four beds per room. The school's inspection sheets must identify the room number, the scores for beds 1 through 4 and the total room score. The building and inspection date must be identifiable from the workbook or its filename, for example `A1_20260907.xls`.
- The desktop edition stores room lists, weekly records and review notes under `%LOCALAPPDATA%\DormInspectionReporter\WebView2` for the current Windows user. Uninstalling the app leaves these records on the computer. After an upgrade from version 1.1, the previously active room list is available from Week 1 under **原管理学期** (Original semester). Use that semester name when making further reassignments in the same semester. Confirm your room list again when moving to another computer or switching from portable HTML to the desktop edition for the first time.
- The desktop edition updates the week's history after it successfully saves the Excel file. If you cancel or saving fails, you can retry immediately. The portable edition uses browser downloads. Selecting **已知悉** (Acknowledged) updates the number of items awaiting review. Notes are saved locally. The export keeps the school's original scores.
- If a recognized inspection sheet contains only headers or placeholders for rooms that were not inspected, you can export a report showing **未查到** for every room. If every scored row lacks the date or location needed for matching, the app asks you to check the input file.

## Try the demo

Download `dorm-inspection-demo.zip` from the [v1.3.0 release](https://github.com/Zhy167-sci/dorm-inspection-reporter/releases/tag/v1.3.0), or run `node examples/make-demo.cjs` to generate `dist/评选演示数据.zip` locally. Extract the ZIP, open the app and create a separate semester for the demo. The published ZIP includes the Chinese walkthrough, `演示步骤.txt`. Locally generated archives also include `Demo instructions.txt`.

1. Import `期初住宿名单.xlsx` as a student housing roster. Set its effective week to 1 and confirm the three rooms.
2. Import `学校评分明细_第7周.xlsx`. The report has four rows for three rooms. A1-101 was inspected twice, A1-102 has no inspection record, and B1-101 has its own score.
3. Import `第8周调整后住宿名单.xlsx` for the same semester, effective Week 8. Check that the preview adds C1-201 and removes A1-102, then confirm.
4. Import `学校评分明细_第8周.xlsx`. The report has three rows. C1-201 scored zero, B1-101 has no inspection record, and one roommate in A1-101 is listed by name with a missing score.
5. Import the Week 7 scores again. The app uses the room list effective from Week 1, and A1-102 reappears. Save the Excel report and check the two A1-101 room totals against the source workbook: 70 on October 12 and 88.5 on October 15.

## Local development

On Windows, use Python 3, the system's .NET Framework 4.8 compiler and Node.js 20 or later. The first desktop build downloads pinned versions of the WebView2 SDK and WiX tools from NuGet and verifies their SHA-256 hashes. Subsequent builds can reuse the local cache.

```sh
python desktop/build.py
node tests/verify.cjs
powershell -File tests/desktop-save.ps1
```

The installer and offline HTML file are written to `dist`. To build only the HTML file, run `python build.py`. Regression tests use fictional spreadsheets to cover shared rooms, identical room numbers in different buildings, missing and zero scores, repeat inspections, valid weeks with no inspections and invalid input. They also reopen exports to check the contents. Windows file-saving tests cover concurrent saves to the same filename, files in use and preservation of the original file after a failed save.

With Microsoft Edge installed and `playwright-core` available to Node.js, run `node tests/edge-workflow.cjs` and `node tests/filter-edge.cjs`. The test opens the built HTML offline in an isolated browser session. It covers roster drafts, semester and week changes, filtering and pagination, review notes, and reopening an actual downloaded report.

## License

The project code is licensed under the [MIT License](LICENSE). Browser dependencies have their own open-source licenses, listed in the [third-party notices](THIRD_PARTY_NOTICES.md).
