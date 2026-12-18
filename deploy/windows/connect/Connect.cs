using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;

namespace Daycenter {
    static class Connect {
        internal const int Port = 18300;
        internal const string Site = "http://127.0.0.1:18300/";
        static readonly string Ssh = Path.Combine(Environment.SystemDirectory, "OpenSSH", "ssh.exe");
        static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DaycenterLab");
        static readonly string AddressFile = Path.Combine(Folder, "address.txt");

        internal static bool PrivateAddress(string value) {
            IPAddress ip;
            if (!IPAddress.TryParse(value, out ip) || ip.ToString() != value) return false;
            byte[] b = ip.GetAddressBytes();
            return b.Length == 4 && (b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168));
        }
        internal static string Arguments(string ip) {
            if (!PrivateAddress(ip)) throw new ArgumentException();
            return "-N -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -o ConnectTimeout=10 " +
                "-o ServerAliveInterval=20 -o ServerAliveCountMax=3 -L 127.0.0.1:18300:127.0.0.1:18300 dayadmin@" + ip;
        }
        // Check the PID of this exact IPv4 loopback listener before probing the login page.
        [DllImport("iphlpapi.dll")]
        static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool sort, int family, int kind, uint reserved);
        static bool IsSsh(int? expectedPid) {
            int size = 0;
            if (GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0)!=122 || size<4) return false;
            IntPtr table = Marshal.AllocHGlobal(size);
            try {
                if (GetExtendedTcpTable(table,ref size,false,2,3,0)!=0) return false;
                int rows = Marshal.ReadInt32(table);
                // MIB_TCPROW_OWNER_PID has six DWORDs, port is in network byte order.
                if (rows < 0 || rows > (size-4)/24) return false;
                for(int i=0;i<rows;i++){
                    int start = 4+i*24;
                    var address = new IPAddress((uint)Marshal.ReadInt32(table,start+4));
                    int port = 256*Marshal.ReadByte(table,start+8)+Marshal.ReadByte(table,start+9);
                    if(port!=Port || !address.Equals(IPAddress.Loopback)) continue;
                    int pid=Marshal.ReadInt32(table,start+20);
                    if(expectedPid.HasValue && pid!=expectedPid.Value) return false;
                    using(var p=Process.GetProcessById(pid))
                        return String.Equals(p.MainModule.FileName,Ssh,StringComparison.OrdinalIgnoreCase);
                }
                return false;
            } catch (Exception) { return false; }
            finally { Marshal.FreeHGlobal(table); }
        }

        internal static bool Matches(string path, int status, string content) {
            if(path=="") return status==200 && content.Contains("<title>일터 · 인력 관리</title>") && content.Contains("src=\"/web.js\"");
            return path=="admin/state" && status==401 && content.Contains("로그인이 필요합니다.");
        }
        static bool Probe(string path) {
            var req=(HttpWebRequest)WebRequest.Create(Site+path);
            req.Proxy=null;
            req.AllowAutoRedirect=false;
            req.Timeout=req.ReadWriteTimeout=2500;
            req.KeepAlive=false;
            HttpWebResponse response;
            try { response=(HttpWebResponse)req.GetResponse(); }
            catch(WebException e) { response=e.Response as HttpWebResponse; }
            if(response==null) return false;
            using(response)
            using(var reader=new StreamReader(response.GetResponseStream(),Encoding.UTF8)){
                char[] buf=new char[4096];
                int n=reader.ReadBlock(buf,0,buf.Length);
                return Matches(path,(int)response.StatusCode,new string(buf,0,n));
            }
        }
        internal static bool Ready() {
            try { return Probe("") && Probe("admin/state"); }
            catch (IOException) { return false; }
            catch (WebException) { return false; }
        }
        static void Open() {
            Process.Start(new ProcessStartInfo(Site) { UseShellExecute=true });
        }
        static void Notice(string text) {
            Console.WriteLine(text);
            Console.WriteLine("Enter를 누르면 이 창을 닫습니다.");
            Console.ReadLine();
        }
        static void Run() {
            Console.WriteLine("일터  |  내부 시험 서버 연결");
            if(IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(e=>e.Port==Port &&
                (e.Address.Equals(IPAddress.Loopback)||e.Address.Equals(IPAddress.Any)))) {
                if(IsSsh(null) && Ready()) Open();
                else Notice("18300 포트에서 일터 SSH 연결을 확인하지 못했습니다. 기존 연결을 확인하세요. 다른 프로그램은 종료하지 않았습니다.");
                return;
            }
            if(!File.Exists(Ssh)) {
                Notice("Windows 기본 OpenSSH 클라이언트를 확인하세요."); return;
            }
            string ip=File.Exists(AddressFile)?File.ReadAllText(AddressFile).Trim():"";
            if(!PrivateAddress(ip)){
                Console.Write("Ubuntu 내부 IPv4 주소 (hostname -I 결과 중 한 개) > ");
                ip=(Console.ReadLine()??"").Trim();
            }
            if(!PrivateAddress(ip)) { Notice("사설 IPv4 주소를 숫자와 점으로 입력하세요."); return; }
            Console.WriteLine("Ubuntu 연결 · " + ip + " · dayadmin 계정의 Ubuntu 비밀번호를 입력하세요.");
            Console.WriteLine("접속한 동안 이 창을 유지하세요. 웹 로그아웃 후 창을 닫으면 연결이 종료됩니다.");
            using(var child=Process.Start(new ProcessStartInfo(Ssh,Arguments(ip)){
                UseShellExecute=false, WorkingDirectory=Environment.SystemDirectory
            })) {
                bool opened=false;
                var elapsed=Stopwatch.StartNew();
                bool warned=false;
                while(!child.WaitForExit(500)){
                    if(opened) continue;
                    if(!IsSsh(child.Id) || !Ready()) {
                        if(!warned && elapsed.Elapsed.TotalSeconds>45){
                            Console.WriteLine("연결 대기 중 · Ubuntu 암호를 입력했는데도 열리지 않으면 서버에서 systemctl --user status daycenter-lab 을 확인하세요.");
                            warned=true;
                        }
                        continue;
                    }
                    try {
                        Directory.CreateDirectory(Folder);
                        File.WriteAllText(AddressFile,ip);
                    } catch(Exception) { Console.WriteLine("주소 저장을 생략합니다."); }
                    Console.WriteLine("연결 완료 · " + Site);
                    try { Open(); } catch(Exception) { Console.WriteLine("브라우저에서 위 주소를 여세요."); }
                    opened=true;
                }
                if(!opened) {
                    Console.WriteLine("연결 실패. Ubuntu 실행 상태와 주소를 확인하세요. 호스트 키 경고가 있으면 중단하고 지문을 대조하세요.");
                    Console.WriteLine("저장한 주소 변경은 %LOCALAPPDATA%\\DaycenterLab\\address.txt 파일에서 가능합니다.");
                    Notice("SSH에서 표시한 오류를 확인하세요.");
                }
            }
        }
        static void Main() {
            Console.OutputEncoding=new UTF8Encoding(false);
            Console.Title="일터 · 서버 연결";
            try { Run(); } catch (Exception) { Notice("연결 상태와 Windows 기본 브라우저를 확인하세요. " + Site); }
        }
    }
}
