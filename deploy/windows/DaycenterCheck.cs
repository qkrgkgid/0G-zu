using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Management;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.ServiceProcess;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Daycenter {
    static class Reader {
        // Missing values and access restrictions are reported as unknown.
        static void TryRead(Action read) {
            try { read(); } catch (Exception) { }
        }
        static void Query(string query, Action<ManagementBaseObject> take) {
            TryRead(delegate {
                using (var search = new ManagementObjectSearcher("SELECT " + query)) {
                    search.Options.Timeout = TimeSpan.FromSeconds(8);
                    using (var results = search.Get())
                        foreach (ManagementObject row in results)
                            using (row) { take(row); }
                }
            });
        }
        public static Facts Read() {
            var f = new Facts();
            TryRead(delegate {
                using (var key = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion")) {
                    f.Edition = key.GetValue("EditionID") as string;
                    f.Build = int.Parse((string)key.GetValue("CurrentBuildNumber"));
                }
            });
            Query("TotalPhysicalMemory, HypervisorPresent FROM Win32_ComputerSystem", row => {
                if (row["TotalPhysicalMemory"] != null) f.Memory = Convert.ToDouble(row["TotalPhysicalMemory"]) / 1073741824;
                f.Hypervisor = row["HypervisorPresent"] as bool?;
            });
            Query("FreePhysicalMemory, DataExecutionPrevention_Available FROM Win32_OperatingSystem", row => {
                if (row["FreePhysicalMemory"] != null) f.Available = Convert.ToDouble(row["FreePhysicalMemory"]) / 1048576;
                f.Dep = row["DataExecutionPrevention_Available"] as bool?;
            });
            Query("Architecture, NumberOfCores, NumberOfLogicalProcessors, VirtualizationFirmwareEnabled, SecondLevelAddressTranslationExtensions, VMMonitorModeExtensions FROM Win32_Processor", row => {
                if (row["Architecture"] != null) f.X64 = Environment.Is64BitOperatingSystem && Convert.ToInt32(row["Architecture"]) == 9;
                if (row["NumberOfCores"] != null) f.Cores = (f.Cores ?? 0) + Convert.ToInt32(row["NumberOfCores"]);
                if (row["NumberOfLogicalProcessors"] != null) f.Threads = (f.Threads ?? 0) + Convert.ToInt32(row["NumberOfLogicalProcessors"]);
                f.Firmware = row["VirtualizationFirmwareEnabled"] as bool?;
                f.Slat = row["SecondLevelAddressTranslationExtensions"] as bool?;
                f.Extensions = row["VMMonitorModeExtensions"] as bool?;
            });
            TryRead(delegate {
                var disk = new DriveInfo(@"C:\");
                f.Size = disk.TotalSize / 1073741824.0;
                f.Free = disk.AvailableFreeSpace / 1073741824.0;
            });
            Query("InstallState FROM Win32_OptionalFeature WHERE Name='Microsoft-Hyper-V'", row => {
                if (row["InstallState"] != null) f.HyperV = Convert.ToInt32(row["InstallState"]);
            });
            TryRead(delegate {
                using (var service = new ServiceController("vmms"))
                    f.Vmms = service.Status == ServiceControllerStatus.Running;
            });
            TryRead(delegate {
                var active = NetworkInterface.GetAllNetworkInterfaces()
                    .Where(n => n.OperationalStatus == OperationalStatus.Up &&
                        n.NetworkInterfaceType != NetworkInterfaceType.Loopback &&
                        n.NetworkInterfaceType != NetworkInterfaceType.Tunnel &&
                        n.Supports(NetworkInterfaceComponent.IPv4))
                    .Select(n => n.GetIPProperties())
                    .Where(p => p.UnicastAddresses.Any(a => a.Address.AddressFamily == AddressFamily.InterNetwork)).ToArray();
                f.Network = active.Length > 0;
                f.Gateway = active.Any(p => p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork));
            });
            return f;
        }
    }

    class Window : Form {
        readonly Label title = new Label();
        readonly TextBox result = new TextBox();
        readonly Button copy = new Button(), again = new Button();
        public Window() {
            Text = "일터  |  Windows 서버 설치 사전진단";
            Font = new Font("Malgun Gothic", 10);
            AutoScaleMode = AutoScaleMode.Font;
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(520, 410);
            ClientSize = new Size(800, 595);
            BackColor = Color.White;
            var panel = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new Padding(18),
                RowCount = 5, ColumnCount = 1 };
            panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            for (int i=0; i<5; i++) panel.RowStyles.Add(i==2 ?
                new RowStyle(SizeType.Percent,100) : new RowStyle(SizeType.AutoSize));
            Controls.Add(panel);
            title.Font = new Font(Font.FontFamily, 16, FontStyle.Bold);
            title.AutoSize = true;
            title.ForeColor = Color.FromArgb(0, 104, 96);
            panel.Controls.Add(title,0,0);
            panel.Controls.Add(new Label { Text = "사무실 내부 시험용 · 설정 변경과 외부 전송 없이 확인합니다.",
                AutoSize = true, Padding = new Padding(0, 4, 0, 12) },0,1);
            result.Multiline = true;
            result.ReadOnly = true;
            result.Dock = DockStyle.Fill;
            result.ScrollBars = ScrollBars.Vertical;
            result.BackColor = Color.FromArgb(243,248,250);
            result.BorderStyle = BorderStyle.FixedSingle;
            panel.Controls.Add(result,0,2);
            panel.Controls.Add(new Label { AutoSize = true, Dock = DockStyle.Fill,
                Padding = new Padding(0,8,0,8), Text = "시험용 여유 공간 기준은 가상 디스크 25 GB, 설치 파일 5 GB, Windows 여유 25 GB입니다.\r\n포티넷과 공유기 설정은 그대로 두세요. 결과 복사는 클립보드에 진단 문구만 담습니다." },0,3);
            var bar = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true };
            copy.Text = "결과 복사"; copy.AutoSize = true;
            again.Text = "다시 확인"; again.AutoSize = true;
            bar.Controls.Add(copy); bar.Controls.Add(again);
            panel.Controls.Add(bar,0,4);
            copy.Click += delegate {
                try { Clipboard.SetText(result.Text); copy.Text = "복사 완료"; }
                catch (Exception) { MessageBox.Show("클립보드를 사용할 수 없습니다. 결과 화면을 확인하세요."); }
            };
            Shown += async delegate { await Run(); };
            again.Click += async delegate { await Run(); };
        }
        async Task Run() {
            copy.Enabled = again.Enabled = false;
            copy.Text = "결과 복사";
            title.Text = "PC 상태를 확인하고 있습니다";
            result.Clear();
            var facts = await Task.Run(() => Reader.Read());
            if (IsDisposed) return;
            var report = new Report(facts);
            title.Text = report.Summary;
            result.Text = report.ToString().Replace(Environment.NewLine, Environment.NewLine + Environment.NewLine);
            result.Select(0,0);
            copy.Enabled = again.Enabled = true;
        }
        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Window());
        }
    }
}
