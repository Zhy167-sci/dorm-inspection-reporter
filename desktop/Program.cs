using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.VisualBasic.ApplicationServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("宿舍查寝汇总")]
[assembly: AssemblyProduct("宿舍查寝汇总")]

internal sealed class DesktopApp : WindowsFormsApplicationBase
{
    internal DesktopApp()
    {
        IsSingleInstance = true;
        EnableVisualStyles = true;
    }

    [STAThread]
    private static void Main(string[] args)
    {
        new DesktopApp().Run(args);
    }

    protected override void OnCreateMainForm()
    {
        MainForm = new ReportWindow();
    }

    protected override void OnStartupNextInstance(StartupNextInstanceEventArgs e)
    {
        if (MainForm.WindowState == FormWindowState.Minimized)
            MainForm.WindowState = FormWindowState.Normal;
        e.BringToForeground = true;
        base.OnStartupNextInstance(e);
    }
}

internal sealed class ReportWindow : Form
{
    private const string Host = "dorm-report.example";
    private const string PageUrl = "https://" + Host + "/index.html";
    private const string RuntimeUrl = "https://developer.microsoft.com/microsoft-edge/webview2/#download-section";
    private readonly WebView2 view = new WebView2();
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    private bool saving;

    // These DWM attributes take COLORREF values and leave the native caption buttons intact.
    private const int CaptionColorAttribute = 35;
    private const int TextColorAttribute = 36;
    private const int DefaultDwmColor = -1;
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    private void ApplyCaptionColors()
    {
        bool highContrast = SystemInformation.HighContrast;
        int background = highContrast ? DefaultDwmColor : ColorTranslator.ToWin32(Color.FromArgb(22, 58, 47));
        int foreground = highContrast ? DefaultDwmColor : ColorTranslator.ToWin32(Color.FromArgb(249, 248, 237));
        // Older Windows versions ignore unsupported attributes and keep their system caption.
        DwmSetWindowAttribute(Handle, CaptionColorAttribute, ref background, sizeof(int));
        DwmSetWindowAttribute(Handle, TextColorAttribute, ref foreground, sizeof(int));
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyCaptionColors();
    }

    protected override void WndProc(ref Message message)
    {
        const int WM_SETTINGCHANGE = 0x001A, WM_THEMECHANGED = 0x031A;
        base.WndProc(ref message);
        if ((message.Msg == WM_SETTINGCHANGE || message.Msg == WM_THEMECHANGED) && IsHandleCreated)
            ApplyCaptionColors();
    }

    internal ReportWindow()
    {
        Text = "宿舍查寝汇总";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(640, 460);
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1040, area.Width), Math.Min(800, area.Height));
        view.Dock = DockStyle.Fill;
        Controls.Add(view);
        Shown += OpenReporter;
    }

    private async void OpenReporter(object sender, EventArgs args)
    {
        try
        {
            string profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                          "DormInspectionReporter", "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            var page = view.CoreWebView2;
            string content = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "web");
            if (!File.Exists(Path.Combine(content, "index.html")))
                throw new FileNotFoundException("缺少程序界面文件，请重新运行安装包。");
            page.SetVirtualHostNameToFolderMapping(Host, content, CoreWebView2HostResourceAccessKind.Deny);
            page.Settings.AreHostObjectsAllowed = false;
            page.Settings.IsWebMessageEnabled = true;
            page.Settings.IsStatusBarEnabled = false;
            page.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e) {
                e.Cancel = e.Uri != PageUrl;
            };
            page.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
            page.WebMessageReceived += ReceiveSaveRequest;
            page.Navigate(PageUrl);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (IsDisposed) return;
            if (MessageBox.Show(this, "这台电脑需要 Microsoft Edge WebView2 运行时。现在打开微软下载页？安装完成后请重新打开宿舍查寝汇总。",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(RuntimeUrl) { UseShellExecute = true });
            Close();
        }
        catch (Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "无法打开查寝汇总。\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void ReceiveSaveRequest(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != PageUrl || IsDisposed) return;
        Dictionary<string, string> request;
        try { request = json.Deserialize<Dictionary<string, string>>(e.WebMessageAsJson); }
        catch (ArgumentException) { return; }
        catch (InvalidOperationException) { return; }
        string type, id, name, base64;
        Guid guid;
        if (request == null || !request.TryGetValue("type", out type) || type != "save-excel" ||
            !request.TryGetValue("id", out id) || !Guid.TryParseExact(id, "D", out guid)) return;
        if (saving || !request.TryGetValue("name", out name) || String.IsNullOrWhiteSpace(name) ||
            name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || !IsWorkbookPath(name) ||
            !request.TryGetValue("base64", out base64) || String.IsNullOrEmpty(base64))
        {
            SendResult(id, "failed", null, saving ? "另一个文件正在保存，请稍后重试。" : "未收到完整的 Excel 文件，请重新生成。");
            return;
        }
        saving = true;
        // Return from the WebView2 event before opening a modal dialog.
        BeginInvoke(new Action(() => SaveExcel(id, name, base64)));
    }

    private static bool IsWorkbookPath(string path)
    {
        return String.Equals(Path.GetExtension(path), ".xlsx", StringComparison.OrdinalIgnoreCase);
    }

    private async void SaveExcel(string id, string name, string base64)
    {
        try
        {
            using (var dialog = new SaveFileDialog {
                Title = name.StartsWith("查寝全表_", StringComparison.Ordinal) ? "保存本周查寝全表" : "保存筛查结果", Filter = "Excel 工作簿 (*.xlsx)|*.xlsx",
                DefaultExt = "xlsx", FileName = name, RestoreDirectory = true, OverwritePrompt = true
            })
            {
                if (dialog.ShowDialog(this) != DialogResult.OK)
                {
                    SendResult(id, "cancelled", null, null);
                    return;
                }
                string target = dialog.FileName;
                if (!IsWorkbookPath(target)) throw new IOException("文件名应以 .xlsx 结尾。");
                bool replace = File.Exists(target);
                await Task.Run(() => SaveWorkbook.Write(target, Convert.FromBase64String(base64), replace));
                SendResult(id, "saved", target, null);
            }
        }
        catch (Exception ex)
        {
            SendResult(id, "failed", null, ex.Message + " 请检查文件名、目录权限或同名工作簿，再次保存。");
        }
        finally { saving = false; }
    }

    private void SendResult(string id, string status, string path, string error)
    {
        if (!IsDisposed && !Disposing && view.CoreWebView2 != null && view.CoreWebView2.Source == PageUrl)
            view.CoreWebView2.PostWebMessageAsJson(json.Serialize(new { type = "excel-saved", id, status, path, error }));
    }
}
