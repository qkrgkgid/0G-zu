using System;
using Daycenter;
class Test {
    static void Check(bool valid) { if(!valid) throw new Exception("test failure"); }
    static void Main(string[] args) {
        foreach(string ip in new[]{"172.16.0.1","172.31.1.1","192.168.1.7","10.0.1.2"}) {
            Check(Connect.PrivateAddress(ip));
            var cmd=Connect.Arguments(ip);
            Check(cmd.EndsWith("dayadmin@"+ip) && cmd.Contains("StrictHostKeyChecking=yes") && cmd.Contains("127.0.0.1:18300:127.0.0.1:18300"));
        }
        foreach(string ip in new[]{"172.32.0.1","172.15.1.1","127.0.0.1","192.168.001.2","8.8.8.8","10.0.0.1 -V","::1","","10.2.3.4\n"})
            Check(!Connect.PrivateAddress(ip));
        Check(!Connect.Matches("",200,"Wrong application"));
        Check(!Connect.Matches("admin/state",200,"로그인이 필요합니다."));
        if(args.Length==1) Check(Connect.Ready()==(args[0]=="online"));
        Console.WriteLine("OK: address, SSH options and service checks "+String.Join("",args));
    }
}
