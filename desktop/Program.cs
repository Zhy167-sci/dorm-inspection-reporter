using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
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
    private const string RuntimeUrl = "https://developer.microsoft.com/microsoft-edge/webview2/#download-section";
    private readonly WebView2 view = new WebView2();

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
            page.Settings.IsWebMessageEnabled = false;
            page.Settings.IsStatusBarEnabled = false;
            page.NavigationStarting += delegate(object s, CoreWebView2NavigationStartingEventArgs e) {
                e.Cancel = e.Uri != "https://" + Host + "/index.html";
            };
            page.NewWindowRequested += delegate(object s, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
            page.DownloadStarting += SaveExcel;
            page.Navigate("https://" + Host + "/index.html");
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

    private void SaveExcel(object sender, CoreWebView2DownloadStartingEventArgs e)
    {
        var deferral = e.GetDeferral();
        e.Handled = true;
        // Show modal UI after returning from the WebView2 callback.
        BeginInvoke(new Action(delegate {
            try
            {
                using (var dialog = new SaveFileDialog {
                    Title = "保存本周查寝全表", Filter = "Excel 工作簿 (*.xlsx)|*.xlsx",
                    DefaultExt = "xlsx", FileName = Path.GetFileName(e.ResultFilePath),
                    RestoreDirectory = true, OverwritePrompt = true
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK)
                    {
                        e.Cancel = true;
                        return;
                    }
                    e.ResultFilePath = dialog.FileName;
                    var download = e.DownloadOperation;
                    download.StateChanged += delegate {
                        if (!IsDisposed && download.State == CoreWebView2DownloadState.Interrupted)
                            BeginInvoke(new Action(delegate { MessageBox.Show(this, "Excel 未能保存。请检查目标文件夹或关闭已打开的同名文件后重试。",
                                Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }));
                    };
                }
            }
            finally { deferral.Complete(); }
        }));
    }
}
