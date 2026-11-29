using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    const string AppDir  = @"C:\kien\hehe\DeepSeek-App";
    const string LogFile = AppDir + @"\server.log";
    const string ErrFile = AppDir + @"\server-error.log";
    const string Edge    = @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
    const string PS      = @"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe";
    static readonly Regex UrlRx = new Regex(
        @"http://127\.0\.0\.1:\d+/\?[A-Za-z0-9=_&%-]+", RegexOptions.Compiled);

    [STAThread]
    static void Main(string[] args)
    {
        bool check = args.Length > 0 && args[0] == "--check";

        // Always restart DSH for a fresh token
        try { File.Delete(LogFile); } catch { }
        try { File.Delete(ErrFile); } catch { }

        var psi = new ProcessStartInfo(PS,
            "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + AppDir + "\\StartServer.ps1\"")
        {
            WorkingDirectory = AppDir,
            UseShellExecute  = false,
            CreateNoWindow   = true
        };
        Process.Start(psi);

        // Wait up to 90 s for URL to appear in log
        string url = null;
        for (int i = 0; i < 180; i++)
        {
            Thread.Sleep(500);
            url = ReadUrlFromLog();
            if (url != null) break;
        }

        if (url == null)
        {
            string err = "";
            try { err = File.ReadAllText(ErrFile); } catch { }
            MessageBox.Show("DSH did not start in time.\n\n" +
                (err.Length > 0 ? err.Substring(0, Math.Min(err.Length, 800)) : "(no error log)"),
                "DeepSeek Chat", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        // Probe URL — wait up to 15 s for DSH to actually respond
        bool ready = false;
        for (int i = 0; i < 30; i++)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(url);
                req.Timeout = 2000;
                req.AllowAutoRedirect = false;
                var res = (HttpWebResponse)req.GetResponse();
                int code = (int)res.StatusCode;
                res.Close();
                if (code == 200 || code == 303 || code == 302) { ready = true; break; }
            }
            catch { }
            Thread.Sleep(500);
        }

        if (!ready)
        {
            MessageBox.Show("DSH started but is not responding.\nURL: " + url,
                "DeepSeek Chat", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        if (check)
        {
            File.WriteAllText(AppDir + @"\health.txt", "OK: " + url);
            return;
        }

        // Open Edge in app mode — no toolbar, looks native
        Process.Start(new ProcessStartInfo(Edge, "--app=" + url + " --no-first-run --disable-extensions")
        {
            UseShellExecute = false
        });
    }

    static string ReadUrlFromLog()
    {
        if (!File.Exists(LogFile)) return null;
        try
        {
            string text = File.ReadAllText(LogFile);
            var m = UrlRx.Match(text);
            return m.Success ? m.Value : null;
        }
        catch { return null; }
    }
}
